import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { OrderError, fail, text } from './domain.js';
import {
  normalizeIp,
  extractRequestIp,
  assertAllowedPharmacyIp,
  cairoDateParts,
  parseMonthKey,
  validateEmployeeInput,
  computeDurationMinutes,
  summarizeMonthlyAttendance,
  resolveDeviceBinding
} from './attendance.js';

function getDb() {
  return getFirestore();
}

const hrCallable = (handler) =>
  onCall(
    { enforceAppCheck: process.env.ENFORCE_ATTENDANCE_APP_CHECK === 'true' },
    async (request) => {
      try {
        if (!request.auth) fail('unauthenticated', 'سجل الدخول أولًا');
        const clientIp = extractRequestIp(request.rawRequest);
        return await handler(request, clientIp);
      } catch (e) {
        if (e instanceof OrderError) throw new HttpsError(e.code, e.message);
        if (e instanceof HttpsError) throw e;
        console.error('HR service failed', { code: e?.code || 'unknown', message: e?.message });
        throw new HttpsError('internal', 'تعذر تنفيذ العملية. أعد المحاولة.');
      }
    }
  );

function requireAdmin(request) {
  if (request.auth?.token?.admin !== true) {
    fail('permission-denied', 'هذه العملية متاحة لحساب المدير فقط');
  }
}

function serializeSession(id, data) {
  const checkInMs =
    typeof data.checkInMs === 'number'
      ? data.checkInMs
      : data.checkInAt?.toMillis?.() || null;
  const checkOutMs =
    typeof data.checkOutMs === 'number'
      ? data.checkOutMs
      : data.checkOutAt?.toMillis?.() || null;
  return {
    id,
    uid: data.uid,
    employeeName: data.employeeName || '',
    monthKey: data.monthKey || '',
    dateKey: data.dateKey || '',
    checkInIso: checkInMs ? new Date(checkInMs).toISOString() : null,
    checkOutIso: checkOutMs ? new Date(checkOutMs).toISOString() : null,
    checkInMs,
    checkOutMs,
    checkInIp: data.checkInIp || '',
    checkOutIp: data.checkOutIp || '',
    durationMinutes: Number(data.durationMinutes) || 0,
    status: data.status || 'open',
    source: data.source || 'mobile',
    note: data.note || ''
  };
}

function isIpAllowed(clientIp, hrSettings) {
  try {
    assertAllowedPharmacyIp(clientIp, hrSettings);
    return { allowed: true, reason: '' };
  } catch (e) {
    return { allowed: false, reason: e.message };
  }
}

export const hrStaffGetState = hrCallable(async (request, clientIp) => {
  const db = getDb();
  const uid = request.auth.uid;
  const monthKey = parseMonthKey(request.data?.monthKey);

  const [empSnap, hrSnap, monthSessionsSnap] = await Promise.all([
    db.doc(`employees/${uid}`).get(),
    db.doc('settings/hr').get(),
    db.collection('attendance').where('monthKey', '==', monthKey).get()
  ]);

  if (!empSnap.exists) {
    fail('permission-denied', 'هذا الحساب غير مسجل كموظف في نظام الحضور.');
  }

  const emp = { uid, ...empSnap.data() };
  if (emp.active === false) {
    fail('permission-denied', 'تم إيقاف هذا الحساب. تواصل مع مدير الصيدلية.');
  }

  let activeSession = null;
  if (emp.activeSessionId) {
    const activeSnap = await db.doc(`attendance/${emp.activeSessionId}`).get();
    if (activeSnap.exists && activeSnap.data().status === 'open') {
      activeSession = serializeSession(activeSnap.id, activeSnap.data());
    }
  }

  const sessions = monthSessionsSnap.docs
    .filter((d) => d.data().uid === uid)
    .map((d) => serializeSession(d.id, d.data()))
    .sort((a, b) => (b.checkInMs || 0) - (a.checkInMs || 0));

  const [summary] = summarizeMonthlyAttendance([emp], sessions);
  const hrSettings = hrSnap.exists ? hrSnap.data() : { ipCheckEnabled: true, deviceLockEnabled: true, allowedIps: [] };
  const ipStatus = isIpAllowed(clientIp, hrSettings);
  const deviceLockEnabled = hrSettings.deviceLockEnabled !== false;
  const deviceId = text(request.data?.deviceId, 128);
  const isBound = Boolean(emp.boundDeviceId);
  const isBoundToOther = Boolean(deviceLockEnabled && isBound && (!deviceId || emp.boundDeviceId !== deviceId));

  return {
    monthKey,
    employee: {
      uid: emp.uid,
      name: emp.name,
      email: emp.email,
      jobTitle: emp.jobTitle || 'موظف',
      monthlyTargetHours: Number(emp.monthlyTargetHours) || 208,
      hourlyRate: Number(emp.hourlyRate) || 0,
      active: emp.active !== false,
      activeSessionId: activeSession?.id || null
    },
    activeSession,
    summary,
    sessions,
    network: {
      clientIp,
      ipCheckEnabled: hrSettings.ipCheckEnabled !== false,
      isAllowedIp: ipStatus.allowed,
      message: ipStatus.reason
    },
    device: {
      deviceLockEnabled,
      isBound,
      isBoundToOther,
      boundDeviceLabel: emp.boundDeviceLabel || ''
    }
  };
});

export const hrStaffCheckIn = hrCallable(async (request, clientIp) => {
  const db = getDb();
  const uid = request.auth.uid;
  const nowMs = Date.now();
  const { monthKey, dateKey } = cairoDateParts(nowMs);

  return db.runTransaction(async (tx) => {
    const empRef = db.doc(`employees/${uid}`);
    const [empSnap, hrSnap] = await Promise.all([
      tx.get(empRef),
      tx.get(db.doc('settings/hr'))
    ]);

    if (!empSnap.exists) {
      fail('permission-denied', 'هذا الحساب غير مسجل كموظف في نظام الحضور.');
    }
    const emp = empSnap.data();
    if (emp.active === false) {
      fail('permission-denied', 'تم إيقاف هذا الحساب. تواصل مع مدير الصيدلية.');
    }

    const hrSettings = hrSnap.exists ? hrSnap.data() : { ipCheckEnabled: true, deviceLockEnabled: true, allowedIps: [] };
    assertAllowedPharmacyIp(clientIp, hrSettings);
    const deviceLockEnabled = hrSettings.deviceLockEnabled !== false;
    const binding = deviceLockEnabled ? resolveDeviceBinding(emp, request.data?.deviceId) : { needsBind: false };
    const deviceLabel = text(request.data?.deviceLabel, 100);

    if (emp.activeSessionId) {
      const openSnap = await tx.get(db.doc(`attendance/${emp.activeSessionId}`));
      if (openSnap.exists && openSnap.data().status === 'open') {
        fail('failed-precondition', 'أنت مسجل حضور بالفعل؛ يجب تسجيل الانصراف أولًا.');
      }
    }

    const sessionRef = db.collection('attendance').doc();
    const serverNow = Timestamp.fromMillis(nowMs);
    tx.set(sessionRef, {
      uid,
      employeeName: emp.name || emp.email || '',
      monthKey,
      dateKey,
      checkInAt: serverNow,
      checkInMs: nowMs,
      checkInIp: clientIp,
      checkOutAt: null,
      checkOutMs: null,
      checkOutIp: null,
      durationMinutes: 0,
      status: 'open',
      source: 'mobile',
      note: '',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
    const empPatch = {
      activeSessionId: sessionRef.id,
      updatedAt: FieldValue.serverTimestamp()
    };
    if (binding.needsBind) {
      empPatch.boundDeviceId = binding.deviceId;
      empPatch.boundDeviceLabel = deviceLabel;
      empPatch.boundAt = FieldValue.serverTimestamp();
    }
    tx.update(empRef, empPatch);

    return {
      sessionId: sessionRef.id,
      checkInIso: new Date(nowMs).toISOString(),
      monthKey,
      dateKey,
      clientIp
    };
  });
});

export const hrStaffCheckOut = hrCallable(async (request, clientIp) => {
  const db = getDb();
  const uid = request.auth.uid;
  const nowMs = Date.now();

  return db.runTransaction(async (tx) => {
    const empRef = db.doc(`employees/${uid}`);
    const [empSnap, hrSnap] = await Promise.all([
      tx.get(empRef),
      tx.get(db.doc('settings/hr'))
    ]);

    if (!empSnap.exists) {
      fail('permission-denied', 'هذا الحساب غير مسجل كموظف في نظام الحضور.');
    }
    const emp = empSnap.data();
    if (emp.active === false) {
      fail('permission-denied', 'تم إيقاف هذا الحساب. تواصل مع مدير الصيدلية.');
    }

    const hrSettings = hrSnap.exists ? hrSnap.data() : { ipCheckEnabled: true, deviceLockEnabled: true, allowedIps: [] };
    assertAllowedPharmacyIp(clientIp, hrSettings);
    const deviceLockEnabled = hrSettings.deviceLockEnabled !== false;
    const binding = deviceLockEnabled ? resolveDeviceBinding(emp, request.data?.deviceId) : { needsBind: false };
    const deviceLabel = text(request.data?.deviceLabel, 100);

    if (!emp.activeSessionId) {
      fail('failed-precondition', 'لا توجد جلسة حضور مفتوحة حاليًا.');
    }
    const sessionRef = db.doc(`attendance/${emp.activeSessionId}`);
    const sessionSnap = await tx.get(sessionRef);
    if (!sessionSnap.exists || sessionSnap.data().status !== 'open') {
      tx.update(empRef, { activeSessionId: null, updatedAt: FieldValue.serverTimestamp() });
      fail('failed-precondition', 'لا توجد جلسة حضور مفتوحة حاليًا.');
    }

    const sessionData = sessionSnap.data();
    const checkInMs =
      typeof sessionData.checkInMs === 'number'
        ? sessionData.checkInMs
        : sessionData.checkInAt?.toMillis?.();
    const durationMinutes = computeDurationMinutes(checkInMs, nowMs);

    tx.update(sessionRef, {
      checkOutAt: Timestamp.fromMillis(nowMs),
      checkOutMs: nowMs,
      checkOutIp: clientIp,
      durationMinutes,
      status: 'closed',
      updatedAt: FieldValue.serverTimestamp()
    });
    const empPatch = {
      activeSessionId: null,
      updatedAt: FieldValue.serverTimestamp()
    };
    if (binding.needsBind) {
      empPatch.boundDeviceId = binding.deviceId;
      empPatch.boundDeviceLabel = deviceLabel;
      empPatch.boundAt = FieldValue.serverTimestamp();
    }
    tx.update(empRef, empPatch);

    return {
      sessionId: sessionRef.id,
      checkOutIso: new Date(nowMs).toISOString(),
      durationMinutes,
      clientIp
    };
  });
});

export const hrAdminGetData = hrCallable(async (request, clientIp) => {
  requireAdmin(request);
  const db = getDb();
  const monthKey = parseMonthKey(request.data?.monthKey);

  const [empSnap, hrSnap, monthSessionsSnap] = await Promise.all([
    db.collection('employees').get(),
    db.doc('settings/hr').get(),
    db.collection('attendance').where('monthKey', '==', monthKey).get()
  ]);

  const employees = empSnap.docs
    .map((d) => ({ uid: d.id, ...d.data() }))
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ar'));

  const sessionsMap = new Map();
  for (const d of monthSessionsSnap.docs) {
    sessionsMap.set(d.id, serializeSession(d.id, d.data()));
  }

  // Include active open sessions from previous month so live status is accurate
  const missingOpenIds = employees
    .map((e) => e.activeSessionId)
    .filter((id) => id && !sessionsMap.has(id));
  if (missingOpenIds.length) {
    const openSnaps = await db.getAll(...missingOpenIds.map((id) => db.doc(`attendance/${id}`)));
    for (const s of openSnaps) {
      if (s.exists) sessionsMap.set(s.id, serializeSession(s.id, s.data()));
    }
  }

  const allSessions = Array.from(sessionsMap.values()).sort(
    (a, b) => (b.checkInMs || 0) - (a.checkInMs || 0)
  );
  const monthOnlySessions = allSessions.filter((s) => s.monthKey === monthKey);
  const summaries = summarizeMonthlyAttendance(employees, monthOnlySessions);

  const hrRaw = hrSnap.exists ? hrSnap.data() : {};
  return {
    monthKey,
    clientIp,
    hrSettings: {
      allowedIps: Array.isArray(hrRaw.allowedIps) ? hrRaw.allowedIps : [],
      ipCheckEnabled: hrRaw.ipCheckEnabled !== false,
      deviceLockEnabled: hrRaw.deviceLockEnabled !== false,
      updatedBy: hrRaw.updatedBy || '',
      updatedAtIso: hrRaw.updatedAt?.toDate?.()?.toISOString?.() || null
    },
    employees: summaries,
    sessions: allSessions
  };
});

export const hrAdminCreateEmployee = hrCallable(async (request) => {
  requireAdmin(request);
  const db = getDb();
  const authApi = getAuth();
  const clean = validateEmployeeInput(request.data, { requirePassword: true });

  if (clean.email === (request.auth.token.email || '').toLowerCase()) {
    fail('invalid-argument', 'لا يمكن إضافة حساب المدير كموظف.');
  }

  let userRecord;
  try {
    userRecord = await authApi.createUser({
      email: clean.email,
      password: clean.password,
      displayName: clean.name,
      emailVerified: true
    });
  } catch (e) {
    if (e?.code === 'auth/email-already-exists') {
      fail('already-exists', 'هذا البريد الإلكتروني مستخدم بالفعل لحساب آخر.');
    }
    throw e;
  }

  try {
    await authApi.setCustomUserClaims(userRecord.uid, { role: 'staff' });
    await db.doc(`employees/${userRecord.uid}`).set({
      uid: userRecord.uid,
      name: clean.name,
      email: clean.email,
      jobTitle: clean.jobTitle,
      monthlyTargetHours: clean.monthlyTargetHours,
      hourlyRate: clean.hourlyRate,
      active: true,
      role: 'staff',
      activeSessionId: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      createdBy: request.auth.token.email || request.auth.uid
    });
  } catch (e) {
    await authApi.deleteUser(userRecord.uid).catch(() => { });
    throw e;
  }

  return {
    uid: userRecord.uid,
    name: clean.name,
    email: clean.email,
    jobTitle: clean.jobTitle,
    monthlyTargetHours: clean.monthlyTargetHours,
    hourlyRate: clean.hourlyRate
  };
});

export const hrAdminUpdateEmployee = hrCallable(async (request) => {
  requireAdmin(request);
  const db = getDb();
  const authApi = getAuth();
  const uid = text(request.data?.uid, 128);
  if (!uid || uid.includes('/')) fail('invalid-argument', 'معرّف الموظف غير صالح');
  if (uid === request.auth.uid) fail('permission-denied', 'لا يمكن تعديل حساب المدير من هنا');

  const empRef = db.doc(`employees/${uid}`);
  const empSnap = await empRef.get();
  if (!empSnap.exists) fail('not-found', 'الموظف غير موجود');

  if (request.data?.unbindDevice === true) {
    await empRef.update({
      boundDeviceId: null,
      boundDeviceLabel: null,
      boundAt: null,
      updatedAt: FieldValue.serverTimestamp()
    });
    return { uid, unbound: true };
  }

  const existing = empSnap.data();
  const active =
    typeof request.data?.active === 'boolean' ? request.data.active : existing.active !== false;
  const clean = validateEmployeeInput(
    {
      name: request.data?.name ?? existing.name,
      email: existing.email,
      jobTitle: request.data?.jobTitle ?? existing.jobTitle,
      monthlyTargetHours: request.data?.monthlyTargetHours ?? existing.monthlyTargetHours,
      hourlyRate: request.data?.hourlyRate ?? existing.hourlyRate,
      password: request.data?.password || ''
    },
    { requirePassword: false }
  );

  const authPatch = {
    displayName: clean.name,
    disabled: !active
  };
  if (clean.password) authPatch.password = clean.password;

  await authApi.updateUser(uid, authPatch);
  await authApi.setCustomUserClaims(uid, { role: 'staff' });
  await empRef.update({
    name: clean.name,
    jobTitle: clean.jobTitle,
    monthlyTargetHours: clean.monthlyTargetHours,
    hourlyRate: clean.hourlyRate,
    active,
    updatedAt: FieldValue.serverTimestamp()
  });

  return { uid, active, name: clean.name, monthlyTargetHours: clean.monthlyTargetHours, hourlyRate: clean.hourlyRate };
});

export const hrAdminUpdateIpSettings = hrCallable(async (request, clientIp) => {
  requireAdmin(request);
  const db = getDb();
  const action = text(request.data?.action, 40);
  const hrRef = db.doc('settings/hr');

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(hrRef);
    const current = snap.exists ? snap.data() : { allowedIps: [], ipCheckEnabled: true, deviceLockEnabled: true };
    let allowedIps = Array.isArray(current.allowedIps)
      ? current.allowedIps.map(normalizeIp).filter(Boolean)
      : [];
    let ipCheckEnabled = current.ipCheckEnabled !== false;
    let deviceLockEnabled = current.deviceLockEnabled !== false;

    if (action === 'set_current') {
      if (!clientIp) fail('failed-precondition', 'تعذر قراءة عنوان IP الحالي للطلب');
      allowedIps = [clientIp];
    } else if (action === 'add_current') {
      if (!clientIp) fail('failed-precondition', 'تعذر قراءة عنوان IP الحالي للطلب');
      if (!allowedIps.includes(clientIp)) {
        if (allowedIps.length >= 5) fail('failed-precondition', 'الحد الأقصى 5 عناوين IP مسموحة');
        allowedIps.push(clientIp);
      }
    } else if (action === 'remove_ip') {
      const target = normalizeIp(request.data?.ip);
      allowedIps = allowedIps.filter((x) => x !== target);
    } else if (action === 'set_manual') {
      const manual = normalizeIp(request.data?.ip);
      if (!manual || manual.length > 64 || /\s/.test(manual)) {
        fail('invalid-argument', 'عنوان الـ IP غير صالح');
      }
      allowedIps = [manual];
    } else if (action === 'toggle_check') {
      ipCheckEnabled = request.data?.enabled === true;
    } else if (action === 'toggle_device_lock') {
      deviceLockEnabled = request.data?.enabled === true;
    } else {
      fail('invalid-argument', 'إجراء غير مدعوم');
    }

    tx.set(
      hrRef,
      {
        allowedIps,
        ipCheckEnabled,
        deviceLockEnabled,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: request.auth.token.email || request.auth.uid
      },
      { merge: true }
    );

    return { allowedIps, ipCheckEnabled, deviceLockEnabled, clientIp };
  });
});

export const hrAdminManageSession = hrCallable(async (request) => {
  requireAdmin(request);
  const db = getDb();
  const action = text(request.data?.action, 30);
  const note = text(request.data?.note, 300);

  if (action === 'create') {
    const uid = text(request.data?.uid, 128);
    const checkInMs = Date.parse(request.data?.checkInIso || '');
    const checkOutMs = Date.parse(request.data?.checkOutIso || '');
    const durationMinutes = computeDurationMinutes(checkInMs, checkOutMs);
    const { monthKey, dateKey } = cairoDateParts(checkInMs);

    const empSnap = await db.doc(`employees/${uid}`).get();
    if (!empSnap.exists) fail('not-found', 'الموظف غير موجود');

    const ref = db.collection('attendance').doc();
    await ref.set({
      uid,
      employeeName: empSnap.data().name || empSnap.data().email || '',
      monthKey,
      dateKey,
      checkInAt: Timestamp.fromMillis(checkInMs),
      checkInMs,
      checkInIp: 'manual-admin',
      checkOutAt: Timestamp.fromMillis(checkOutMs),
      checkOutMs,
      checkOutIp: 'manual-admin',
      durationMinutes,
      status: 'closed',
      source: 'manual_admin',
      note: note || 'إضافة يدوية من المدير',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
    return { id: ref.id, durationMinutes };
  }

  const sessionId = text(request.data?.sessionId, 128);
  if (!sessionId || sessionId.includes('/')) fail('invalid-argument', 'معرف الجلسة غير صالح');
  const sessionRef = db.doc(`attendance/${sessionId}`);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(sessionRef);
    if (!snap.exists) fail('not-found', 'سجل الحضور غير موجود');
    const data = snap.data();
    const empRef = db.doc(`employees/${data.uid}`);
    const empSnap = await tx.get(empRef);

    if (action === 'delete') {
      tx.delete(sessionRef);
      if (empSnap.exists && empSnap.data().activeSessionId === sessionId) {
        tx.update(empRef, { activeSessionId: null, updatedAt: FieldValue.serverTimestamp() });
      }
      return { deleted: true };
    }

    if (action === 'update') {
      const checkInMs = request.data?.checkInIso
        ? Date.parse(request.data.checkInIso)
        : data.checkInMs;
      const checkOutMs = request.data?.checkOutIso
        ? Date.parse(request.data.checkOutIso)
        : data.checkOutMs;
      const durationMinutes = computeDurationMinutes(checkInMs, checkOutMs);
      const { monthKey, dateKey } = cairoDateParts(checkInMs);

      tx.update(sessionRef, {
        monthKey,
        dateKey,
        checkInAt: Timestamp.fromMillis(checkInMs),
        checkInMs,
        checkOutAt: Timestamp.fromMillis(checkOutMs),
        checkOutMs,
        checkOutIp: data.checkOutIp || 'manual-admin',
        durationMinutes,
        status: 'closed',
        source: 'manual_admin',
        note: note || data.note || 'تعديل من المدير',
        updatedAt: FieldValue.serverTimestamp()
      });
      if (empSnap.exists && empSnap.data().activeSessionId === sessionId) {
        tx.update(empRef, { activeSessionId: null, updatedAt: FieldValue.serverTimestamp() });
      }
      return { id: sessionId, durationMinutes };
    }

    fail('invalid-argument', 'إجراء غير مدعوم');
  });
});
