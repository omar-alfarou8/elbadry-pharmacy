import { OrderError, fail, text } from './domain.js';

export const CAIRO_TIME_ZONE = 'Africa/Cairo';

/**
 * Normalizes a client IP string (handles x-forwarded-for lists and IPv6-mapped IPv4).
 */
export function normalizeIp(raw) {
  if (typeof raw !== 'string') return '';
  const first = raw.split(',')[0].trim();
  if (!first) return '';
  const unmapped = first.startsWith('::ffff:') ? first.slice(7) : first;
  return unmapped.trim().toLowerCase();
}

/**
 * Extracts the best-effort client IP from a Cloud Functions v2 rawRequest.
 */
export function extractRequestIp(rawRequest) {
  if (!rawRequest) return '';
  const forwarded = rawRequest.headers?.['x-forwarded-for'];
  const candidate =
    (typeof forwarded === 'string' && forwarded) ||
    rawRequest.ip ||
    rawRequest.socket?.remoteAddress ||
    '';
  return normalizeIp(candidate);
}

/**
 * Checks whether the caller IP is allowed by HR settings.
 */
export function assertAllowedPharmacyIp(clientIp, hrSettings) {
  const enabled = hrSettings?.ipCheckEnabled !== false;
  if (!enabled) return;
  const allowed = Array.isArray(hrSettings?.allowedIps)
    ? hrSettings.allowedIps.map(normalizeIp).filter(Boolean)
    : [];
  if (!allowed.length) {
    fail(
      'failed-precondition',
      'لم يتم ضبط عنوان IP الصيدلية بعد. يرجى اعتماده من لوحة المدير.'
    );
  }
  const normalizedClient = normalizeIp(clientIp);
  if (!normalizedClient || !allowed.includes(normalizedClient)) {
    fail(
      'permission-denied',
      `التسجيل مسموح فقط من شبكة الصيدلية المعتمدة (عنوانك الحالي: ${normalizedClient || 'غير معروف'}).`
    );
  }
}

/**
 * Validates a client-generated device identifier for per-employee device binding.
 */
export function validateDeviceId(raw) {
  if (typeof raw !== 'string') {
    fail('failed-precondition', 'تعذر التعرف على معرّف الجهاز؛ حدّث الصفحة وحاول مرة أخرى.');
  }
  const trimmed = raw.trim();
  if (!/^[a-zA-Z0-9_-]{16,128}$/.test(trimmed)) {
    fail('failed-precondition', 'معرّف الجهاز غير صالح؛ حدّث الصفحة وحاول مرة أخرى.');
  }
  return trimmed;
}

/**
 * Verifies device binding or signals that the employee's account should bind to this device.
 */
export function resolveDeviceBinding(emp, deviceId) {
  const validId = validateDeviceId(deviceId);
  if (emp?.boundDeviceId && emp.boundDeviceId !== validId) {
    fail(
      'permission-denied',
      'هذا الحساب مربوط بموبايل آخر ولا يمكن التسجيل من هذا الجهاز. تواصل مع المدير لفك ربط الجهاز.'
    );
  }
  return {
    deviceId: validId,
    needsBind: !emp?.boundDeviceId
  };
}

/**
 * Formats a Date or millisecond timestamp into Cairo calendar keys.
 */
export function cairoDateParts(dateInput = new Date()) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) {
    fail('invalid-argument', 'تاريخ غير صالح');
  }
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: CAIRO_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  const parts = Object.fromEntries(
    formatter.formatToParts(date).map((p) => [p.type, p.value])
  );
  const monthKey = `${parts.year}-${parts.month}`;
  const dateKey = `${parts.year}-${parts.month}-${parts.day}`;
  return { monthKey, dateKey };
}

/**
 * Validates and normalizes a YYYY-MM month key.
 */
export function parseMonthKey(raw) {
  if (!raw) return cairoDateParts(new Date()).monthKey;
  if (typeof raw !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(raw.trim())) {
    fail('invalid-argument', 'صيغة الشهر غير صالحة (المطلوب YYYY-MM)');
  }
  return raw.trim();
}

/**
 * Validates employee profile payload from the Manager dashboard.
 */
export function validateEmployeeInput(input, { requirePassword = false } = {}) {
  const name = text(input?.name, 100);
  const email = text(input?.email, 150).toLowerCase();
  const jobTitle = text(input?.jobTitle, 80) || 'موظف';
  const password = typeof input?.password === 'string' ? input.password : '';
  const targetRaw =
    input?.monthlyTargetHours === undefined || input?.monthlyTargetHours === null || input?.monthlyTargetHours === ''
      ? 208
      : Number(input.monthlyTargetHours);
  const rateRaw =
    input?.hourlyRate === undefined || input?.hourlyRate === null || input?.hourlyRate === ''
      ? 0
      : Number(input.hourlyRate);

  if (name.length < 2) {
    fail('invalid-argument', 'اكتب اسم الموظف (حرفين على الأقل)');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fail('invalid-argument', 'البريد الإلكتروني غير صالح');
  }
  if (requirePassword && password.length < 6) {
    fail('invalid-argument', 'كلمة المرور يجب أن تكون 6 أحرف على الأقل');
  }
  if (!requirePassword && password && password.length < 6) {
    fail('invalid-argument', 'كلمة المرور الجديدة يجب أن تكون 6 أحرف على الأقل');
  }
  if (!Number.isFinite(targetRaw) || targetRaw < 1 || targetRaw > 744) {
    fail('invalid-argument', 'الساعات الشهرية المطلوبة يجب أن تكون بين 1 و 744 ساعة');
  }
  if (!Number.isFinite(rateRaw) || rateRaw < 0 || rateRaw > 100000) {
    fail('invalid-argument', 'سعر الساعة يجب أن يكون رقمًا صحيحًا أكبر من أو يساوي 0');
  }
  return {
    name,
    email,
    jobTitle,
    password,
    monthlyTargetHours: Math.round(targetRaw * 100) / 100,
    hourlyRate: Math.round(rateRaw * 100) / 100
  };
}

/**
 * Computes closed session duration in whole minutes (non-negative).
 */
export function computeDurationMinutes(checkInMs, checkOutMs) {
  if (!Number.isFinite(checkInMs) || !Number.isFinite(checkOutMs)) {
    fail('invalid-argument', 'توقيت الحضور أو الانصراف غير صالح');
  }
  if (checkOutMs < checkInMs) {
    fail('invalid-argument', 'وقت الانصراف لا يمكن أن يكون قبل وقت الحضور');
  }
  const minutes = Math.round((checkOutMs - checkInMs) / 60000);
  if (minutes > 48 * 60) {
    fail('invalid-argument', 'مدة الجلسة الواحدة لا يمكن أن تتجاوز 48 ساعة');
  }
  return minutes;
}

/**
 * Aggregates monthly attendance sessions per employee.
 */
export function summarizeMonthlyAttendance(employees, sessions) {
  const byEmployee = new Map();
  for (const emp of employees) {
    byEmployee.set(emp.uid, {
      uid: emp.uid,
      name: emp.name || emp.email,
      email: emp.email || '',
      jobTitle: emp.jobTitle || 'موظف',
      active: emp.active !== false,
      activeSessionId: emp.activeSessionId || null,
      monthlyTargetHours: Number(emp.monthlyTargetHours) || 208,
      hourlyRate: Number(emp.hourlyRate) || 0,
      isDeviceBound: Boolean(emp.boundDeviceId),
      boundDeviceLabel: emp.boundDeviceLabel || '',
      totalMinutes: 0,
      completedSessions: 0,
      openSessions: 0,
      distinctDays: new Set()
    });
  }

  for (const s of sessions) {
    let entry = byEmployee.get(s.uid);
    if (!entry) {
      entry = {
        uid: s.uid,
        name: s.employeeName || s.uid,
        email: '',
        jobTitle: 'موظف',
        active: true,
        activeSessionId: null,
        monthlyTargetHours: 208,
        totalMinutes: 0,
        completedSessions: 0,
        openSessions: 0,
        distinctDays: new Set()
      };
      byEmployee.set(s.uid, entry);
    }
    if (s.dateKey) entry.distinctDays.add(s.dateKey);
    if (s.status === 'closed') {
      entry.completedSessions += 1;
      entry.totalMinutes += Math.max(0, Number(s.durationMinutes) || 0);
    } else if (s.status === 'open') {
      entry.openSessions += 1;
    }
  }

  return Array.from(byEmployee.values()).map((entry) => {
    const workedHours = Math.round((entry.totalMinutes / 60) * 100) / 100;
    const targetHours = entry.monthlyTargetHours;
    const hourlyRate = entry.hourlyRate || 0;
    const estimatedPay = Math.round((entry.totalMinutes / 60) * hourlyRate * 100) / 100;
    const diffHours = Math.round((workedHours - targetHours) * 100) / 100;
    const progressPercent = targetHours > 0 ? Math.min(200, Math.round((workedHours / targetHours) * 100)) : 0;
    return {
      uid: entry.uid,
      name: entry.name,
      email: entry.email,
      jobTitle: entry.jobTitle,
      active: entry.active,
      isCheckedIn: Boolean(entry.activeSessionId),
      isDeviceBound: Boolean(entry.isDeviceBound),
      boundDeviceLabel: entry.boundDeviceLabel || '',
      monthlyTargetHours: targetHours,
      hourlyRate,
      estimatedPay,
      totalMinutes: entry.totalMinutes,
      workedHours,
      diffHours,
      progressPercent,
      completedSessions: entry.completedSessions,
      openSessions: entry.openSessions,
      daysCount: entry.distinctDays.size
    };
  });
}

export { OrderError };
