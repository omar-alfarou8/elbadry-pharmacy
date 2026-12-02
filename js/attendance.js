import {app, escapeHTML} from './firebase-config.js';
import {
    initializeApp,
    getApps
} from 'https://www.gstatic.com/firebasejs/10.11.0/firebase-app.js';
import {
    getAuth,
    signInWithEmailAndPassword,
    onAuthStateChanged,
    signOut
} from 'https://www.gstatic.com/firebasejs/10.11.0/firebase-auth.js';
import {
    getFunctions,
    httpsCallable
} from 'https://www.gstatic.com/firebasejs/10.11.0/firebase-functions.js';

const attApp =
    getApps().find((a) => a.name === 'attendance-app') ||
    initializeApp(app.options, 'attendance-app');
const auth = getAuth(attApp);
const functions = getFunctions(attApp, 'us-central1');
const callHr = async (name, data = {}) => (await httpsCallable(functions, name)(data)).data;

const DEVICE_STORAGE_KEY = 'elbadry_hr_device_id';

function getOrCreateDeviceId() {
    let id = localStorage.getItem(DEVICE_STORAGE_KEY);
    if (!id || !/^[a-zA-Z0-9_-]{16,128}$/.test(id)) {
        const raw =
            typeof crypto !== 'undefined' && crypto.randomUUID
                ? crypto.randomUUID().replace(/-/g, '')
                : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;
        id = `dev_${raw}`;
        localStorage.setItem(DEVICE_STORAGE_KEY, id);
    }
    return id;
}

function getDeviceLabel() {
    const ua = navigator.userAgent || '';
    const os = /Android/i.test(ua)
        ? 'Android'
        : /iPhone|iPad|iPod/i.test(ua)
          ? 'iPhone'
          : /Windows/i.test(ua)
            ? 'Windows'
            : /Mac/i.test(ua)
              ? 'Mac'
              : 'Device';
    const browser = /Edg/i.test(ua)
        ? 'Edge'
        : /Chrome/i.test(ua)
          ? 'Chrome'
          : /Safari/i.test(ua)
            ? 'Safari'
            : /Firefox/i.test(ua)
              ? 'Firefox'
              : 'Browser';
    return `${os} / ${browser}`;
}

const loadingEl = document.getElementById('attLoading');
const loginView = document.getElementById('attLoginView');
const mainView = document.getElementById('attMainView');
const loginForm = document.getElementById('attLoginForm');
const loginBtn = document.getElementById('attLoginBtn');
const loginAlert = document.getElementById('attLoginAlert');

const empIdentityText = document.getElementById('empIdentityText');
const networkBanner = document.getElementById('networkBanner');
const networkBannerText = document.getElementById('networkBannerText');
const networkIpBadge = document.getElementById('networkIpBadge');
const presencePill = document.getElementById('presencePill');
const presenceLabel = document.getElementById('presenceLabel');
const checkInSinceText = document.getElementById('checkInSinceText');
const liveTimer = document.getElementById('liveTimer');
const punchBtn = document.getElementById('punchBtn');
const punchAlert = document.getElementById('punchAlert');

const staffMonthFilter = document.getElementById('staffMonthFilter');
const staffWorkedHours = document.getElementById('staffWorkedHours');
const staffTargetHours = document.getElementById('staffTargetHours');
const staffDiffLabel = document.getElementById('staffDiffLabel');
const staffDiffHours = document.getElementById('staffDiffHours');
const staffProgressText = document.getElementById('staffProgressText');
const staffProgressBar = document.getElementById('staffProgressBar');
const staffSessionsBody = document.getElementById('staffSessionsBody');

let currentState = null;
let timerInterval = null;

function currentCairoMonth() {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Cairo',
        year: 'numeric',
        month: '2-digit'
    }).formatToParts(new Date());
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${map.year}-${map.month}`;
}

staffMonthFilter.value = currentCairoMonth();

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

function formatHoursDecimal(hours) {
    return `${Number(hours || 0).toFixed(1)} ساعة`;
}

function showAlert(el, message, type = 'error') {
    el.textContent = message;
    el.className = `alert-box ${type}`;
    el.classList.remove('hidden');
}

function hideAlert(el) {
    el.classList.add('hidden');
}

function stopTimer() {
    if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
    }
}

function startTimer(checkInMs) {
    stopTimer();
    const tick = () => {
        const elapsed = Math.max(0, Math.floor((Date.now() - checkInMs) / 1000));
        const h = String(Math.floor(elapsed / 3600)).padStart(2, '0');
        const m = String(Math.floor((elapsed % 3600) / 60)).padStart(2, '0');
        const s = String(elapsed % 60).padStart(2, '0');
        liveTimer.textContent = `${h}:${m}:${s}`;
    };
    tick();
    timerInterval = setInterval(tick, 1000);
}

function renderState(data) {
    currentState = data;
    const {employee, activeSession, summary, sessions, network, device} = data;

    empIdentityText.textContent = `${employee.name} (${employee.jobTitle || 'موظف'})`;

    if (device?.isBoundToOther) {
        networkBanner.className = 'network-banner blocked';
        networkBannerText.textContent =
            'هذا الحساب مربوط بموبايل آخر ولا يمكن التسجيل من هذا الجهاز. تواصل مع المدير لفك الربط.';
    } else if (!network.ipCheckEnabled) {
        networkBanner.className = 'network-banner ok';
        networkBannerText.textContent = 'فحص الشبكة معطل حاليًا من الإدارة — يمكنك التسجيل';
    } else if (network.isAllowedIp) {
        networkBanner.className = 'network-banner ok';
        networkBannerText.textContent = 'متصل بشبكة الصيدلية المعتمدة — جاهز للتسجيل';
    } else {
        networkBanner.className = 'network-banner blocked';
        networkBannerText.textContent = network.message || 'أنت خارج شبكة الصيدلية المعتمدة';
    }
    networkIpBadge.textContent = network.clientIp ? `IP: ${network.clientIp}` : '';

    if (activeSession) {
        presencePill.className = 'status-pill in';
        presenceLabel.textContent = 'حاضر الآن';
        checkInSinceText.textContent = `تم تسجيل الحضور: ${activeSession.dateKey} الساعة ${formatTimeCairo(activeSession.checkInIso)}`;
        startTimer(activeSession.checkInMs || Date.parse(activeSession.checkInIso));
        punchBtn.className = 'btn-punch checkout';
        punchBtn.innerHTML = '<i class="fa-solid fa-right-from-bracket"></i> <span>تسجيل انصراف</span>';
    } else {
        stopTimer();
        presencePill.className = 'status-pill out';
        presenceLabel.textContent = 'غير مسجل حضور حاليًا';
        checkInSinceText.textContent = '';
        liveTimer.textContent = '00:00:00';
        punchBtn.className = 'btn-punch checkin';
        punchBtn.innerHTML = '<i class="fa-solid fa-fingerprint"></i> <span>تسجيل حضور</span>';
    }

    punchBtn.disabled = Boolean(device?.isBoundToOther) || (network.ipCheckEnabled && !network.isAllowedIp);

    staffWorkedHours.textContent = formatDuration(summary.totalMinutes);
    const rate = Number(summary.hourlyRate || employee.hourlyRate || 0);
    const pay = Number(summary.estimatedPay || 0);
    staffTargetHours.textContent = rate > 0 ? `${rate} ج.م` : 'غير محدد';
    staffDiffLabel.textContent = 'المستحق للشهر';
    staffDiffHours.textContent = `${pay.toLocaleString('ar-EG', {maximumFractionDigits: 2})} ج.م`;
    staffDiffHours.style.color = 'var(--success-color)';

    const pct = Math.min(100, Math.max(0, summary.progressPercent || 0));
    staffProgressText.textContent = `${summary.daysCount} يوم عمل`;
    staffProgressBar.style.width = `${pct}%`;

    if (!sessions.length) {
        staffSessionsBody.innerHTML =
            '<tr><td colspan="5" style="text-align: center; color: var(--text-gray);">لا توجد حركات مسجلة في هذا الشهر</td></tr>';
        return;
    }

    staffSessionsBody.innerHTML = sessions
        .map((s) => {
            const statusText =
                s.status === 'open'
                    ? '<span style="color:#166534;font-weight:700;">مفتوحة</span>'
                    : escapeHTML(formatDuration(s.durationMinutes));
            return `
                <tr>
                    <td>${escapeHTML(s.dateKey)}</td>
                    <td>${escapeHTML(formatTimeCairo(s.checkInIso))}</td>
                    <td>${s.checkOutIso ? escapeHTML(formatTimeCairo(s.checkOutIso)) : '—'}</td>
                    <td>${statusText}</td>
                    <td style="color: var(--text-gray);">${escapeHTML(s.note || (s.source === 'manual_admin' ? 'تعديل إداري' : ''))}</td>
                </tr>
            `;
        })
        .join('');
}

async function loadState() {
    hideAlert(punchAlert);
    const data = await callHr('hrStaffGetState', {
        monthKey: staffMonthFilter.value,
        deviceId: getOrCreateDeviceId()
    });
    renderState(data);
}

onAuthStateChanged(auth, async (user) => {
    loadingEl.classList.add('hidden');
    if (!user || user.isAnonymous || !user.email) {
        stopTimer();
        mainView.classList.add('hidden');
        loginView.classList.remove('hidden');
        return;
    }

    try {
        loginView.classList.add('hidden');
        mainView.classList.remove('hidden');
        await loadState();
    } catch (e) {
        mainView.classList.add('hidden');
        loginView.classList.remove('hidden');
        showAlert(loginAlert, e?.message || 'هذا الحساب غير مخصص لنظام حضور الموظفين.');
        await signOut(auth).catch(() => {});
    }
});

loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    hideAlert(loginAlert);
    loginBtn.disabled = true;
    const orig = loginBtn.innerHTML;
    loginBtn.textContent = 'جاري الدخول...';
    try {
        const email = document.getElementById('attEmail').value.trim();
        const password = document.getElementById('attPassword').value;
        await signInWithEmailAndPassword(auth, email, password);
    } catch (e) {
        let msg = 'تعذر تسجيل الدخول.';
        if (
            e.code === 'auth/invalid-credential' ||
            e.code === 'auth/wrong-password' ||
            e.code === 'auth/user-not-found'
        ) {
            msg = 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
        } else if (e.code === 'auth/user-disabled') {
            msg = 'تم إيقاف هذا الحساب. تواصل مع المدير.';
        }
        showAlert(loginAlert, msg);
    } finally {
        loginBtn.disabled = false;
        loginBtn.innerHTML = orig;
    }
});

punchBtn.addEventListener('click', async () => {
    if (!currentState) return;
    hideAlert(punchAlert);
    punchBtn.disabled = true;
    const isOut = Boolean(currentState.activeSession);
    try {
        const devicePayload = {
            deviceId: getOrCreateDeviceId(),
            deviceLabel: getDeviceLabel()
        };
        if (isOut) {
            const res = await callHr('hrStaffCheckOut', devicePayload);
            showAlert(
                punchAlert,
                `تم تسجيل الانصراف بنجاح — مدة الجلسة: ${formatDuration(res.durationMinutes)}`,
                'success'
            );
        } else {
            await callHr('hrStaffCheckIn', devicePayload);
            showAlert(punchAlert, 'تم تسجيل الحضور بنجاح', 'success');
        }
        await loadState();
    } catch (e) {
        showAlert(punchAlert, e?.message || 'تعذر تنفيذ العملية', 'error');
        punchBtn.disabled = false;
    }
});

staffMonthFilter.addEventListener('change', () => {
    loadState().catch((e) => showAlert(punchAlert, e?.message || 'تعذر تحميل الشهر'));
});

document.getElementById('attRefreshBtn').addEventListener('click', () => {
    loadState().catch((e) => showAlert(punchAlert, e?.message || 'تعذر التحديث'));
});

document.getElementById('attLogoutBtn').addEventListener('click', async () => {
    stopTimer();
    await signOut(auth);
});
