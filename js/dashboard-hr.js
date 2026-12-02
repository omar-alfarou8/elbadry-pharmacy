import {app, functionsRegion, escapeHTML} from './firebase-config.js';
import {
    getFunctions,
    httpsCallable
} from 'https://www.gstatic.com/firebasejs/10.11.0/firebase-functions.js';

const functions = getFunctions(app, 'us-central1');
const callHr = async (name, data = {}) => (await httpsCallable(functions, name)(data)).data;

let hrInitialized = false;
let hrData = null;

function currentCairoMonth() {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Cairo',
        year: 'numeric',
        month: '2-digit'
    }).formatToParts(new Date());
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${map.year}-${map.month}`;
}

function formatTimeCairo(iso) {
    if (!iso) return '—';
    return new Date(iso).toLocaleTimeString('ar-EG', {
        timeZone: 'Africa/Cairo',
        hour: '2-digit',
        minute: '2-digit'
    });
}

function formatDuration(minutes) {
    const total = Math.max(0, Number(minutes) || 0);
    const h = Math.floor(total / 60);
    const m = total % 60;
    return `${h} س ${m} د`;
}

function toCairoDatetimeLocal(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Cairo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    }).formatToParts(d);
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    const hour = map.hour === '24' ? '00' : map.hour;
    return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}`;
}

function getCairoOffsetMinutes(date) {
    const utcDate = new Date(date.toLocaleString('en-US', {timeZone: 'UTC'}));
    const cairoDate = new Date(date.toLocaleString('en-US', {timeZone: 'Africa/Cairo'}));
    return Math.round((cairoDate.getTime() - utcDate.getTime()) / 60000);
}

function fromCairoDatetimeLocal(val) {
    if (!val) return null;
    const [datePart, timePart] = val.split('T');
    if (!datePart || !timePart) return null;
    const [y, m, d] = datePart.split('-').map(Number);
    const [hh, mm] = timePart.split(':').map(Number);
    const approxUtc = new Date(Date.UTC(y, m - 1, d, hh, mm, 0));
    const offsetMin = getCairoOffsetMinutes(approxUtc);
    return new Date(approxUtc.getTime() - offsetMin * 60000).toISOString();
}

function csvSafeCell(val) {
    const s = String(val ?? '');
    const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
}

function setBanner(msg, type = 'success') {
    const el = document.getElementById('hrStatusAlert');
    if (!el) return;
    if (!msg) {
        el.style.display = 'none';
        return;
    }
    el.textContent = msg;
    el.style.display = 'block';
    if (type === 'error') {
        el.style.background = '#fef2f2';
        el.style.color = '#b91c1c';
        el.style.border = '1px solid #fecaca';
    } else {
        el.style.background = '#ecfdf5';
        el.style.color = '#065f46';
        el.style.border = '1px solid #a7f3d0';
    }
}

function renderHrDashboard() {
    if (!hrData) return;
    const {clientIp, hrSettings, employees, sessions} = hrData;

    const currentIpEl = document.getElementById('hrCurrentClientIp');
    if (currentIpEl) currentIpEl.textContent = clientIp || 'غير معروف';

    const allowedListEl = document.getElementById('hrAllowedIpsList');
    if (allowedListEl) {
        if (!hrSettings.allowedIps?.length) {
            allowedListEl.innerHTML = '<span style="color:#b91c1c;font-weight:700;">لا يوجد IP معتمد بعد</span>';
        } else {
            allowedListEl.innerHTML = hrSettings.allowedIps
                .map(
                    (ip) => `
                    <span style="display:inline-flex;align-items:center;gap:6px;background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0;padding:4px 10px;border-radius:999px;font-weight:700;font-size:12.5px;direction:ltr;">
                        ${escapeHTML(ip)}
                        <button type="button" class="hr-remove-ip-btn" data-ip="${escapeHTML(ip)}" title="إزالة" style="border:none;background:none;color:#b91c1c;cursor:pointer;font-weight:900;padding:0 2px;">×</button>
                    </span>
                `
                )
                .join('');
        }
    }

    const ipToggleEl = document.getElementById('hrIpCheckToggle');
    if (ipToggleEl) ipToggleEl.checked = hrSettings.ipCheckEnabled !== false;

    const deviceLockToggleEl = document.getElementById('hrDeviceLockToggle');
    if (deviceLockToggleEl) deviceLockToggleEl.checked = hrSettings.deviceLockEnabled !== false;

    const ipMetaEl = document.getElementById('hrIpUpdatedMeta');
    if (ipMetaEl) {
        ipMetaEl.textContent = hrSettings.updatedAtIso
            ? `آخر تحديث: ${new Date(hrSettings.updatedAtIso).toLocaleString('ar-EG', {timeZone: 'Africa/Cairo'})} (${hrSettings.updatedBy || ''})`
            : '';
    }

    const activeEmployees = employees.filter((e) => e.active);
    const checkedInCount = employees.filter((e) => e.isCheckedIn).length;
    const totalMinutesAll = employees.reduce((acc, e) => acc + (Number(e.totalMinutes) || 0), 0);

    document.getElementById('hrTotalActiveEmployees').textContent = activeEmployees.length;
    document.getElementById('hrCheckedInNowCount').textContent = checkedInCount;
    document.getElementById('hrTotalMonthHours').textContent = formatDuration(totalMinutesAll);

    // Populate employee filters
    const filterSelect = document.getElementById('hrSessionEmployeeFilter');
    const sessionEmpSelect = document.getElementById('hrSessionEmployeeUid');
    const prevFilter = filterSelect.value;
    filterSelect.innerHTML = '<option value="">كل الموظفين</option>';
    sessionEmpSelect.innerHTML = '';
    employees.forEach((emp) => {
        const opt = document.createElement('option');
        opt.value = emp.uid;
        opt.textContent = emp.name;
        filterSelect.appendChild(opt);
        sessionEmpSelect.appendChild(opt.cloneNode(true));
    });
    if (prevFilter && employees.some((e) => e.uid === prevFilter)) {
        filterSelect.value = prevFilter;
    }

    // Employees Table
    const empBody = document.querySelector('#hrEmployeesTable tbody');
    if (!employees.length) {
        empBody.innerHTML =
            '<tr><td colspan="7" style="text-align:center;color:var(--text-gray);">لم تتم إضافة موظفين بعد.</td></tr>';
    } else {
        empBody.innerHTML = employees
            .map((emp) => {
                let statusBadge = '<span style="background:#f1f5f9;color:#475569;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;">غير متواجد</span>';
                if (!emp.active) {
                    statusBadge = '<span style="background:#fef2f2;color:#b91c1c;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;">حساب موقوف</span>';
                } else if (emp.isCheckedIn) {
                    statusBadge = '<span style="background:#dcfce7;color:#166534;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700;">حاضر الآن</span>';
                }

                const hourlyRate = Number(emp.hourlyRate) || 0;
                const estimatedPay = Number(emp.estimatedPay) || 0;
                const deviceInfo = emp.isDeviceBound
                    ? `<div style="font-size:11px;color:#0b807a;margin-top:2px;"><i class="fa-solid fa-mobile-screen-button"></i> مربوط (${escapeHTML(emp.boundDeviceLabel || 'موبايل')})</div>`
                    : '<div style="font-size:11px;color:var(--text-gray);margin-top:2px;">غير مربوط بجهاز بعد</div>';
                const unbindBtn = emp.isDeviceBound
                    ? `<button type="button" class="btn-outline hr-unbind-emp-btn" data-uid="${escapeHTML(emp.uid)}" style="padding:5px 10px;font-size:12px;color:#b45309;border-color:#fde68a;">فك ربط الجهاز</button>`
                    : '';

                return `
                    <tr>
                        <td>
                            <div style="font-weight:800;color:var(--secondary-color);">${escapeHTML(emp.name)}</div>
                            <div style="font-size:12px;color:var(--text-gray);">${escapeHTML(emp.jobTitle)} — ${escapeHTML(emp.email)}</div>
                            ${deviceInfo}
                        </td>
                        <td>${statusBadge}</td>
                        <td>${emp.daysCount} يوم (${emp.completedSessions} شيفت)</td>
                        <td style="font-weight:800;color:var(--primary-color);">${escapeHTML(formatDuration(emp.totalMinutes))}</td>
                        <td>${hourlyRate} ج.م</td>
                        <td style="font-weight:800;color:#059669;">${estimatedPay.toLocaleString('ar-EG', {maximumFractionDigits: 2})} ج.م</td>
                        <td>
                            <div style="display:flex;gap:6px;flex-wrap:wrap;">
                                <button type="button" class="btn-outline hr-edit-emp-btn" data-uid="${escapeHTML(emp.uid)}" style="padding:5px 10px;font-size:12px;">تعديل</button>
                                <button type="button" class="btn-outline hr-filter-emp-btn" data-uid="${escapeHTML(emp.uid)}" style="padding:5px 10px;font-size:12px;">السجل</button>
                                ${unbindBtn}
                            </div>
                        </td>
                    </tr>
                `;
            })
            .join('');
    }

    renderSessionsTable();
}

function renderSessionsTable() {
    if (!hrData) return;
    const filterUid = document.getElementById('hrSessionEmployeeFilter').value;
    const list = filterUid
        ? hrData.sessions.filter((s) => s.uid === filterUid)
        : hrData.sessions;

    const body = document.querySelector('#hrSessionsTable tbody');
    if (!list.length) {
        body.innerHTML =
            '<tr><td colspan="8" style="text-align:center;color:var(--text-gray);">لا توجد حركات مسجلة</td></tr>';
        return;
    }

    body.innerHTML = list
        .map((s) => {
            const durText =
                s.status === 'open'
                    ? '<span style="color:#166534;font-weight:800;">مفتوحة الآن</span>'
                    : escapeHTML(formatDuration(s.durationMinutes));
            const ipText = escapeHTML(s.checkInIp || '—');
            const noteText = escapeHTML(s.note || (s.source === 'manual_admin' ? 'إداري' : 'موبايل'));
            return `
                <tr>
                    <td style="font-weight:700;">${escapeHTML(s.employeeName)}</td>
                    <td>${escapeHTML(s.dateKey)}</td>
                    <td>${escapeHTML(formatTimeCairo(s.checkInIso))}</td>
                    <td>${s.checkOutIso ? escapeHTML(formatTimeCairo(s.checkOutIso)) : '—'}</td>
                    <td>${durText}</td>
                    <td style="direction:ltr;text-align:right;font-size:12px;">${ipText}</td>
                    <td style="font-size:12px;color:var(--text-gray);">${noteText}</td>
                    <td>
                        <div style="display:flex;gap:6px;">
                            <button type="button" class="btn-outline hr-edit-session-btn" data-id="${escapeHTML(s.id)}" style="padding:4px 9px;font-size:12px;">${s.status === 'open' ? 'إغلاق / تعديل' : 'تعديل'}</button>
                            <button type="button" class="btn-outline hr-del-session-btn" data-id="${escapeHTML(s.id)}" style="padding:4px 9px;font-size:12px;color:#dc2626;border-color:#fecaca;">حذف</button>
                        </div>
                    </td>
                </tr>
            `;
        })
        .join('');
}

export async function refreshHrData() {
    const monthInput = document.getElementById('hrMonthFilter');
    const monthKey = monthInput?.value || currentCairoMonth();
    hrData = await callHr('hrAdminGetData', {monthKey});
    renderHrDashboard();
}

function openEmployeeModal(emp = null) {
    const modal = document.getElementById('hrEmployeeModal');
    const form = document.getElementById('hrEmployeeForm');
    form.reset();
    document.getElementById('hrEmpUid').value = emp ? emp.uid : '';
    document.getElementById('hrEmpModalTitle').textContent = emp ? 'تعديل بيانات الموظف' : 'إضافة موظف جديد';
    const emailInput = document.getElementById('hrEmpEmail');
    const passInput = document.getElementById('hrEmpPassword');
    const passLabel = document.getElementById('hrEmpPasswordLabel');
    const activeWrap = document.getElementById('hrEmpActiveWrap');

    if (emp) {
        document.getElementById('hrEmpName').value = emp.name || '';
        emailInput.value = emp.email || '';
        emailInput.disabled = true;
        document.getElementById('hrEmpJobTitle').value = emp.jobTitle || 'صيدلي';
        document.getElementById('hrEmpHourlyRate').value = emp.hourlyRate ?? 0;
        document.getElementById('hrEmpActive').checked = emp.active !== false;
        passInput.required = false;
        passInput.placeholder = 'اتركه فارغًا لعدم تغيير كلمة المرور';
        passLabel.textContent = 'كلمة مرور جديدة (اختياري)';
        activeWrap.style.display = 'flex';
    } else {
        emailInput.disabled = false;
        document.getElementById('hrEmpHourlyRate').value = 100;
        document.getElementById('hrEmpActive').checked = true;
        passInput.required = true;
        passInput.placeholder = '6 أحرف على الأقل';
        passLabel.textContent = 'كلمة المرور المبدئية *';
        activeWrap.style.display = 'none';
    }
    modal.classList.add('active');
}

function openSessionModal(session = null) {
    const modal = document.getElementById('hrSessionModal');
    const form = document.getElementById('hrSessionForm');
    form.reset();
    const empSelect = document.getElementById('hrSessionEmployeeUid');
    document.getElementById('hrSessionId').value = session ? session.id : '';
    document.getElementById('hrSessionModalTitle').textContent = session ? 'تعديل / إغلاق حركة حضور' : 'إضافة حركة حضور يدوية';

    if (session) {
        empSelect.value = session.uid;
        empSelect.disabled = true;
        document.getElementById('hrSessionCheckIn').value = toCairoDatetimeLocal(session.checkInIso);
        document.getElementById('hrSessionCheckOut').value = session.checkOutIso
            ? toCairoDatetimeLocal(session.checkOutIso)
            : toCairoDatetimeLocal(new Date().toISOString());
        document.getElementById('hrSessionNote').value = session.note || '';
    } else {
        empSelect.disabled = false;
        const nowLocal = toCairoDatetimeLocal(new Date().toISOString());
        document.getElementById('hrSessionCheckIn').value = nowLocal;
        document.getElementById('hrSessionCheckOut').value = nowLocal;
    }
    modal.classList.add('active');
}

export function initManagerHrTab() {
    if (hrInitialized) return;
    hrInitialized = true;

    const monthInput = document.getElementById('hrMonthFilter');
    if (monthInput) monthInput.value = currentCairoMonth();

    // Load when Manager clicks the HR tab
    const hrLink = document.querySelector('.sidebar-menu a[data-target="hr-attendance"]');
    if (hrLink) {
        hrLink.addEventListener('click', () => {
            refreshHrData().catch((e) => setBanner(e?.message || 'تعذر تحميل بيانات الحضور', 'error'));
        });
    }

    monthInput?.addEventListener('change', () => {
        refreshHrData().catch((e) => setBanner(e?.message || 'تعذر تحميل الشهر', 'error'));
    });

    document.getElementById('hrRefreshBtn')?.addEventListener('click', () => {
        setBanner('');
        refreshHrData().catch((e) => setBanner(e?.message || 'تعذر التحديث', 'error'));
    });

    document.getElementById('hrSessionEmployeeFilter')?.addEventListener('change', renderSessionsTable);

    // IP actions
    document.getElementById('hrSetCurrentIpBtn')?.addEventListener('click', async () => {
        try {
            const res = await callHr('hrAdminUpdateIpSettings', {action: 'set_current'});
            setBanner(`تم اعتماد IP الصيدلية بنجاح: ${res.allowedIps.join(', ')}`, 'success');
            await refreshHrData();
        } catch (e) {
            setBanner(e?.message || 'تعذر تحديث الـ IP', 'error');
        }
    });

    document.getElementById('hrAddCurrentIpBtn')?.addEventListener('click', async () => {
        try {
            const res = await callHr('hrAdminUpdateIpSettings', {action: 'add_current'});
            setBanner(`تمت إضافة الـ IP للقائمة المعتمدة: ${res.allowedIps.join(', ')}`, 'success');
            await refreshHrData();
        } catch (e) {
            setBanner(e?.message || 'تعذر إضافة الـ IP', 'error');
        }
    });

    document.getElementById('hrSetManualIpBtn')?.addEventListener('click', async () => {
        const ip = document.getElementById('hrManualIpInput')?.value?.trim();
        if (!ip) return setBanner('اكتب عنوان IP أولًا', 'error');
        try {
            await callHr('hrAdminUpdateIpSettings', {action: 'set_manual', ip});
            document.getElementById('hrManualIpInput').value = '';
            setBanner(`تم حفظ الـ IP المعتمد: ${ip}`, 'success');
            await refreshHrData();
        } catch (e) {
            setBanner(e?.message || 'تعذر حفظ الـ IP', 'error');
        }
    });

    document.getElementById('hrIpCheckToggle')?.addEventListener('change', async (e) => {
        try {
            await callHr('hrAdminUpdateIpSettings', {
                action: 'toggle_check',
                enabled: e.target.checked
            });
            setBanner(
                e.target.checked ? 'تم تفعيل قيد شبكة الصيدلية' : 'تم إيقاف قيد الشبكة مؤقتًا',
                'success'
            );
            await refreshHrData();
        } catch (err) {
            setBanner(err?.message || 'تعذر تغيير الإعداد', 'error');
        }
    });

    document.getElementById('hrDeviceLockToggle')?.addEventListener('change', async (e) => {
        try {
            await callHr('hrAdminUpdateIpSettings', {
                action: 'toggle_device_lock',
                enabled: e.target.checked
            });
            setBanner(
                e.target.checked ? 'تم تفعيل ربط كل موظف بجهاز واحد' : 'تم إيقاف ربط الجهاز مؤقتًا',
                'success'
            );
            await refreshHrData();
        } catch (err) {
            setBanner(err?.message || 'تعذر تغيير الإعداد', 'error');
        }
    });

    document.getElementById('hrAllowedIpsList')?.addEventListener('click', async (e) => {
        const btn = e.target.closest('.hr-remove-ip-btn');
        if (!btn) return;
        const ip = btn.getAttribute('data-ip');
        try {
            await callHr('hrAdminUpdateIpSettings', {action: 'remove_ip', ip});
            setBanner(`تم حذف ${ip} من القائمة`, 'success');
            await refreshHrData();
        } catch (err) {
            setBanner(err?.message || 'تعذر الحذف', 'error');
        }
    });

    // Modals open/close
    document.getElementById('hrOpenAddEmployeeBtn')?.addEventListener('click', () => openEmployeeModal(null));
    document.getElementById('hrCloseEmployeeModal')?.addEventListener('click', () => {
        document.getElementById('hrEmployeeModal').classList.remove('active');
    });

    document.getElementById('hrOpenAddSessionBtn')?.addEventListener('click', () => {
        if (!hrData?.employees?.length) {
            return setBanner('أضف موظفًا واحدًا على الأقل أولًا', 'error');
        }
        openSessionModal(null);
    });
    document.getElementById('hrCloseSessionModal')?.addEventListener('click', () => {
        document.getElementById('hrSessionModal').classList.remove('active');
    });

    // Employee Form Submit
    document.getElementById('hrEmployeeForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = document.getElementById('hrEmpSubmitBtn');
        btn.disabled = true;
        try {
            const uid = document.getElementById('hrEmpUid').value;
            const payload = {
                name: document.getElementById('hrEmpName').value.trim(),
                email: document.getElementById('hrEmpEmail').value.trim(),
                password: document.getElementById('hrEmpPassword').value,
                jobTitle: document.getElementById('hrEmpJobTitle').value.trim(),
                hourlyRate: Number(document.getElementById('hrEmpHourlyRate').value),
                active: document.getElementById('hrEmpActive').checked
            };
            if (uid) {
                await callHr('hrAdminUpdateEmployee', {uid, ...payload});
                setBanner('تم تحديث بيانات الموظف بنجاح', 'success');
            } else {
                await callHr('hrAdminCreateEmployee', payload);
                setBanner('تم إنشاء حساب الموظف بنجاح', 'success');
            }
            document.getElementById('hrEmployeeModal').classList.remove('active');
            await refreshHrData();
        } catch (err) {
            setBanner(err?.message || 'تعذر حفظ بيانات الموظف', 'error');
        } finally {
            btn.disabled = false;
        }
    });

    // Session Form Submit
    document.getElementById('hrSessionForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = document.getElementById('hrSessionSubmitBtn');
        btn.disabled = true;
        try {
            const sessionId = document.getElementById('hrSessionId').value;
            const checkInIso = fromCairoDatetimeLocal(document.getElementById('hrSessionCheckIn').value);
            const checkOutIso = fromCairoDatetimeLocal(document.getElementById('hrSessionCheckOut').value);
            const note = document.getElementById('hrSessionNote').value.trim();

            if (sessionId) {
                await callHr('hrAdminManageSession', {
                    action: 'update',
                    sessionId,
                    checkInIso,
                    checkOutIso,
                    note
                });
                setBanner('تم تحديث سجل الحضور بنجاح', 'success');
            } else {
                await callHr('hrAdminManageSession', {
                    action: 'create',
                    uid: document.getElementById('hrSessionEmployeeUid').value,
                    checkInIso,
                    checkOutIso,
                    note
                });
                setBanner('تمت إضافة حركة الحضور يدويًا', 'success');
            }
            document.getElementById('hrSessionModal').classList.remove('active');
            await refreshHrData();
        } catch (err) {
            setBanner(err?.message || 'تعذر حفظ الحركة', 'error');
        } finally {
            btn.disabled = false;
        }
    });

    // Table action delegation
    document.querySelector('#hrEmployeesTable tbody')?.addEventListener('click', async (e) => {
        const unbindBtn = e.target.closest('.hr-unbind-emp-btn');
        if (unbindBtn) {
            const uid = unbindBtn.getAttribute('data-uid');
            const emp = hrData?.employees?.find((x) => x.uid === uid);
            if (!confirm(`هل تريد فك ربط الجهاز عن حساب "${emp?.name || 'الموظف'}" ليتمكن من التسجيل من موبايل جديد؟`)) return;
            try {
                await callHr('hrAdminUpdateEmployee', {uid, unbindDevice: true});
                setBanner('تم فك ربط الجهاز بنجاح — سيتم ربط الجهاز الجديد عند أول حضور.', 'success');
                await refreshHrData();
            } catch (err) {
                setBanner(err?.message || 'تعذر فك ربط الجهاز', 'error');
            }
            return;
        }
        const editBtn = e.target.closest('.hr-edit-emp-btn');
        if (editBtn) {
            const uid = editBtn.getAttribute('data-uid');
            const emp = hrData?.employees?.find((x) => x.uid === uid);
            if (emp) openEmployeeModal(emp);
            return;
        }
        const filterBtn = e.target.closest('.hr-filter-emp-btn');
        if (filterBtn) {
            const uid = filterBtn.getAttribute('data-uid');
            const sel = document.getElementById('hrSessionEmployeeFilter');
            sel.value = uid;
            renderSessionsTable();
            document.getElementById('hrSessionsTable')?.scrollIntoView({behavior: 'smooth'});
        }
    });

    document.querySelector('#hrSessionsTable tbody')?.addEventListener('click', async (e) => {
        const editBtn = e.target.closest('.hr-edit-session-btn');
        if (editBtn) {
            const id = editBtn.getAttribute('data-id');
            const session = hrData?.sessions?.find((x) => x.id === id);
            if (session) openSessionModal(session);
            return;
        }
        const delBtn = e.target.closest('.hr-del-session-btn');
        if (delBtn) {
            const id = delBtn.getAttribute('data-id');
            if (!confirm('هل أنت متأكد من حذف هذا السجل نهائيًا؟')) return;
            try {
                await callHr('hrAdminManageSession', {action: 'delete', sessionId: id});
                setBanner('تم حذف السجل', 'success');
                await refreshHrData();
            } catch (err) {
                setBanner(err?.message || 'تعذر الحذف', 'error');
            }
        }
    });

    // Export CSV
    document.getElementById('hrExportCsvBtn')?.addEventListener('click', () => {
        if (!hrData) return;
        const headers = [
            'الموظف',
            'الوظيفة',
            'البريد الإلكتروني',
            'أيام الحضور',
            'عدد الشيفتات',
            'الساعات المسجلة',
            'سعر الساعة (ج.م)',
            'المستحق للشهر (ج.م)'
        ];
        const rows = hrData.employees.map((e) => [
            e.name,
            e.jobTitle,
            e.email,
            e.daysCount,
            e.completedSessions,
            e.workedHours.toFixed(2),
            e.hourlyRate || 0,
            (e.estimatedPay || 0).toFixed(2)
        ]);
        const csv =
            '\uFEFF' +
            [headers, ...rows].map((r) => r.map(csvSafeCell).join(',')).join('\r\n');
        const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `attendance-summary-${hrData.monthKey}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    });
}
