import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeIp,
  extractRequestIp,
  assertAllowedPharmacyIp,
  cairoDateParts,
  parseMonthKey,
  validateEmployeeInput,
  computeDurationMinutes,
  summarizeMonthlyAttendance,
  validateDeviceId,
  resolveDeviceBinding
} from '../src/attendance.js';

test('normalizeIp and extractRequestIp handle forwarded lists and IPv6-mapped IPv4', () => {
  assert.equal(normalizeIp('::ffff:41.45.10.20, 10.0.0.1'), '41.45.10.20');
  assert.equal(
    extractRequestIp({headers: {'x-forwarded-for': ' 197.50.1.2 , 35.190.0.1 '}, ip: '::ffff:127.0.0.1'}),
    '197.50.1.2'
  );
  assert.equal(extractRequestIp({ip: '::ffff:156.200.5.6'}), '156.200.5.6');
});

test('assertAllowedPharmacyIp enforces configured IP unless disabled', () => {
  assert.throws(() => assertAllowedPharmacyIp('41.45.1.1', {ipCheckEnabled: true, allowedIps: []}));
  assert.throws(() =>
    assertAllowedPharmacyIp('41.45.1.2', {ipCheckEnabled: true, allowedIps: ['41.45.1.1']})
  );
  assertAllowedPharmacyIp('::ffff:41.45.1.1', {ipCheckEnabled: true, allowedIps: ['41.45.1.1']});
  assertAllowedPharmacyIp('1.2.3.4', {ipCheckEnabled: false, allowedIps: ['41.45.1.1']});
});

test('cairoDateParts and parseMonthKey produce valid Cairo calendar keys', () => {
  const parts = cairoDateParts(new Date('2026-11-30T22:30:00.000Z')); // 2026-12-01 00:30 Cairo
  assert.equal(parts.monthKey, '2026-12');
  assert.equal(parts.dateKey, '2026-12-01');
  assert.equal(parseMonthKey('2026-11'), '2026-11');
  assert.throws(() => parseMonthKey('2026-13'));
  assert.throws(() => parseMonthKey('bad'));
});

test('validateEmployeeInput validates fields and defaults monthly hours', () => {
  const emp = validateEmployeeInput(
    {name: 'أحمد محمد', email: ' Ahmed@Elbadry.com ', password: 'secret12', monthlyTargetHours: ''},
    {requirePassword: true}
  );
  assert.equal(emp.email, 'ahmed@elbadry.com');
  assert.equal(emp.monthlyTargetHours, 208);
  assert.throws(() => validateEmployeeInput({name: 'أ', email: 'a@b.com', password: 'secret12'}, {requirePassword: true}));
  assert.throws(() => validateEmployeeInput({name: 'أحمد', email: 'bad', password: 'secret12'}, {requirePassword: true}));
  assert.throws(() => validateEmployeeInput({name: 'أحمد', email: 'a@b.com', password: '123'}, {requirePassword: true}));
});

test('computeDurationMinutes rejects invalid ranges and computes whole minutes', () => {
  const start = Date.parse('2026-11-30T08:00:00Z');
  const end = Date.parse('2026-11-30T16:30:00Z');
  assert.equal(computeDurationMinutes(start, end), 510);
  assert.throws(() => computeDurationMinutes(end, start));
  assert.throws(() => computeDurationMinutes(start, start + 49 * 3600 * 1000));
});

test('summarizeMonthlyAttendance totals hours and target variance per employee', () => {
  const employees = [
    {uid: 'u1', name: 'د. سارة', email: 'sara@elbadry.com', monthlyTargetHours: 160, active: true, activeSessionId: 's2'},
    {uid: 'u2', name: 'د. كريم', email: 'karim@elbadry.com', monthlyTargetHours: 200, active: true, activeSessionId: null}
  ];
  const sessions = [
    {uid: 'u1', dateKey: '2026-11-01', status: 'closed', durationMinutes: 480},
    {uid: 'u1', dateKey: '2026-11-02', status: 'closed', durationMinutes: 510},
    {uid: 'u1', dateKey: '2026-11-03', status: 'open', durationMinutes: 0},
    {uid: 'u2', dateKey: '2026-11-01', status: 'closed', durationMinutes: 600}
  ];
  const summary = summarizeMonthlyAttendance(employees, sessions);
  assert.equal(summary[0].workedHours, 16.5);
  assert.equal(summary[0].diffHours, -143.5);
  assert.equal(summary[0].daysCount, 3);
  assert.equal(summary[0].isCheckedIn, true);
  assert.equal(summary[1].workedHours, 10);
  assert.equal(summary[1].completedSessions, 1);
});

test('validateDeviceId and resolveDeviceBinding enforce single bound device per employee', () => {
  const dev1 = 'device_1234567890abcdef';
  const dev2 = 'device_fedcba0987654321';
  assert.throws(() => validateDeviceId('short'));
  assert.throws(() => validateDeviceId('bad spaces !@#$%^&*()'));
  assert.deepEqual(resolveDeviceBinding({}, dev1), {deviceId: dev1, needsBind: true});
  assert.deepEqual(resolveDeviceBinding({boundDeviceId: dev1}, dev1), {deviceId: dev1, needsBind: false});
  assert.throws(() => resolveDeviceBinding({boundDeviceId: dev1}, dev2));
});
