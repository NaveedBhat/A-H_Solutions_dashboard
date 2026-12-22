import { moduleApi, visibleProjects } from '../worker/modules';
import { adminAttendanceMonthly } from '../worker/adminAttendance';
import { backupCollections } from '../shared/system';
import { attendanceCalendar, calendarSettingWrite } from '../worker/attendanceCalendar';
import { reportDayStatus, leaveStatus, type LeaveRequest, type MonthlyTeamAttendance } from '../shared/employeeLeave';
import type { EmployeePresence } from '../shared/employeePortal';
import { closeDueEmployeeShifts, employeePortal } from '../worker/employeePortal';
import { nextOfficeCheckIn, upcomingOfficeWindow } from '../shared/officeClock';
import { attendanceElapsedMinutes, calculatePay, formatWorkedHours } from '../shared/modules';
import type { Employee } from '../shared/domain';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compensationSummary, documentPrimaryAction, employeeSchema, formatMoney, nextOfferState } from '../shared/domain';

test('offer approvals and issuance require administrator access', () => {
  assert.equal(nextOfferState('draft', 'submit', 'hr'), 'review');
  assert.equal(nextOfferState('review', 'approve', 'hr'), null);
  assert.equal(nextOfferState('review', 'approve', 'admin'), 'approved');
  assert.equal(nextOfferState('draft', 'issue', 'admin'), null);
  assert.equal(nextOfferState('approved', 'issue', 'admin'), 'issuing');
  assert.equal(nextOfferState('issuing', 'issue', 'admin'), 'issuing');
  assert.equal(nextOfferState('issued', 'issue', 'admin'), 'issued');
  assert.equal(nextOfferState('issued', 'approve', 'admin'), null);
  assert.equal(nextOfferState('draft', 'submit', 'field'), null);
  assert.equal(nextOfferState('draft', 'approve-and-issue', 'admin'), 'issuing');
  assert.equal(nextOfferState('review', 'approve-and-issue', 'admin'), 'issuing');
  assert.equal(nextOfferState('issuing', 'approve-and-issue', 'admin'), 'issuing');
  assert.equal(nextOfferState('issued', 'approve-and-issue', 'admin'), 'issued');
  assert.equal(nextOfferState('draft', 'approve-and-issue', 'hr'), null);
  assert.equal(nextOfferState('draft', 'approve-and-issue', 'admin', true), null);
  assert.equal(nextOfferState('draft', 'approve', 'admin', true), 'approved');
  assert.equal(documentPrimaryAction('draft', 'admin', true), 'approve');
  assert.equal(documentPrimaryAction('draft', 'hr'), 'submit');
  assert.equal(documentPrimaryAction('review', 'hr'), null);
});

test('fixed and target-based compensation retain integer paise and separate incentives', () => {
  assert.deepEqual(compensationSummary({ model: 'fixed', base: 100_001, housing: 20_002, allowances: 3 }), {
    monthlyFixed: 120_006, monthlyIncentive: 0, monthlyTotal: 120_006,
    annualFixed: 1_440_072, annualTotal: 1_440_072, probationTarget: null,
  });
  assert.equal(compensationSummary({ model: 'target', base: 900_000, monthlyTarget: 13, incentive: 200_000 }).probationTarget, 11);
  assert.equal(formatMoney(12_345_678), '1,23,456.78');
  assert.equal(employeeSchema.shape.compensation.safeParse({ model: 'fixed', base: 100.25, housing: 0, allowances: 0 }).success, false);
});

test('payslip preserves fixed attendance proration and target thresholds', () => {
  const employee: Employee = {
    id: 'PAY-TEST', code: 'PAY-TEST', name: 'Sample employee', title: 'Associate', department: 'Operations',
    location: 'Srinagar', manager: 'Manager', project: 'Sample project', status: 'Active', joiningDate: '2026-11-01',
    compensation: { model: 'fixed', base: 2400000, housing: 600000, allowances: 100000 },
  };
  const inputs = { employeeId: employee.id, period: '2026-11', workDays: 26, presentHalfDays: 51,
    achieved: 10000, deductions: 10000, notes: 'Approved deduction', attendanceSource: 'manual' as const };
  assert.equal(calculatePay(inputs, employee).net, 3030385);
  const target: Employee = { ...employee, compensation: { model: 'target', base: 2000000, incentive: 500000, monthlyTarget: 20 } };
  const fullAttendance = { ...inputs, presentHalfDays: 52, deductions: 0 };
  assert.equal(calculatePay({ ...fullAttendance, achieved: 4000 }, target).net, 1000000);
  assert.equal(calculatePay({ ...fullAttendance, achieved: 8000 }, target).net, 2000000);
  assert.equal(calculatePay({ ...fullAttendance, achieved: 10000 }, target).net, 2500000);
});

test('a failed PDF upload can be retried without replacing the archived bytes', async () => {
  const { preservePdf, officialPdf } = await import('../worker/archive');
  const { createHash } = await import('node:crypto');
  type Entry = { bytes: ArrayBuffer; customMetadata: Record<string, string> };
  const records = new Map<string, Entry>();
  let failed = false;
  const env = {
    DOCUMENTS: {
      head: async (key: string) => records.get(key) ?? null,
      get: async (key: string) => {
        const entry = records.get(key);
        return entry && { ...entry, body: new Response(entry.bytes).body };
      },
      put: async (key: string, bytes: ArrayBuffer, options: { onlyIf: { etagDoesNotMatch: string }; customMetadata: Record<string, string> }) => {
        assert.equal(options.onlyIf.etagDoesNotMatch, '*');
        if (!failed) { failed = true; throw new Error('Temporary upload failure'); }
        if (records.has(key)) return null;
        const entry = { bytes, customMetadata: options.customMetadata };
        records.set(key, entry);
        return entry;
      },
    },
  } as unknown as import('../worker/environment').Env;
  const key = 'offers/recovery-fixture.pdf';
  const original = new TextEncoder().encode('%PDF demo');
  const alternate = new TextEncoder().encode('%PDF another version');
  await assert.rejects(preservePdf(env, key, 'offer-v1', async () => original.buffer), /Temporary upload failure/);
  assert.equal(records.size, 0);
  const [checksum, concurrentChecksum] = await Promise.all([
    preservePdf(env, key, 'offer-v1', async () => original.buffer),
    preservePdf(env, key, 'offer-v1', async () => alternate.buffer),
  ]);
  assert.equal(concurrentChecksum, checksum);
  assert.equal(records.size, 1);
  const archived = Buffer.from(await new Response(await officialPdf(env, key, checksum)).arrayBuffer());
  assert.ok(archived.equals(original) || archived.equals(alternate));
  assert.equal(createHash('sha256').update(archived).digest('hex'), checksum);

  const retriedChecksum = await preservePdf(env, key, 'offer-v1', async () => assert.fail('An archived PDF must not be rendered again'));
  assert.equal(retriedChecksum, checksum);
  assert.deepEqual(Buffer.from(await new Response(await officialPdf(env, key, checksum)).arrayBuffer()), archived);
  await assert.rejects(officialPdf(env, key, 'wrong'), /temporarily unavailable/);
});

test('official issuance requires a private company signature while drafts skip it', async () => {
  const { loadIssuanceSignature } = await import('../worker/documentBrand');
  const png = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
  const key = 'private/signatures/ahmad-hassan-v1.png';
  let reads = 0;
  const env = {
    DOCUMENTS: {
      async get(path: string) {
        assert.equal(path, key);
        reads++;
        return { size: png.length, arrayBuffer: async () => png.buffer };
      },
    },
  } as unknown as import('../worker/environment').Env;
  await assert.rejects(loadIssuanceSignature(env, false), /company signature is missing/i);
  assert.equal(await loadIssuanceSignature({ ...env, DIRECTOR_SIGNATURE_KEY: key }, true), undefined);
  assert.equal(reads, 0);
  assert.deepEqual(await loadIssuanceSignature({ ...env, DIRECTOR_SIGNATURE_KEY: key }, false), png);
  assert.equal(reads, 1);
});

test('the legacy demo signature renders transparently only in the local emulator', async () => {
  const { loadIssuanceSignature } = await import('../worker/documentBrand');
  const fixture = 'iVBORw0KGgoAAAANSUhEUgAAACAAAAAICAIAAAAX52r4AAAAFklEQVR4nGMQUXCgKWIYtWDUgsFvAQCxSXQB2OwqHAAAAABJRU5ErkJggg==';
  const image = Uint8Array.from(atob(fixture), character => character.charCodeAt(0));
  const env = {
    DIRECTOR_SIGNATURE_KEY: 'private/signatures/local-test.png',
    DOCUMENTS: { async get() { return { size: image.length, arrayBuffer: async () => image.buffer }; } },
  } as unknown as import('../worker/environment').Env;
  const demo = { ...env, LOCAL_DEMO: 'true', FIREBASE_PROJECT_ID: 'demo-ah-portal', FIREBASE_AUTH_EMULATOR: 'http://127.0.0.1:9191' };
  const transparent = await loadIssuanceSignature(demo, false);
  assert.equal(transparent?.[19], 1);
  assert.equal(transparent?.[23], 1);
  assert.deepEqual(await loadIssuanceSignature(env, false), image);
});

import { blockIfSoon, sectionOfRequest } from '../worker/features';
import { comingSoon } from '../shared/release';
test('held sections are refused for every role, other addresses stay open', () => {
  const env = {} as never;
  assert.equal(sectionOfRequest('/api/offers/abc/action', 'POST'), 'offers');
  assert.equal(sectionOfRequest('/api/modules/payslips', 'GET'), 'payslips');
  assert.equal(sectionOfRequest('/api/payroll-runs/2026-11', 'GET'), 'payslips');
  assert.equal(sectionOfRequest('/api/employees', 'GET'), null);
  assert.equal(sectionOfRequest('/api/employees/DEMO-001', 'GET'), 'employees');
  assert.equal(sectionOfRequest('/api/overview', 'GET'), null);
  for (const method of ['GET', 'POST']) {
    for (const path of ['/api/modules/field-survey', '/api/modules/political-survey-telecaller', '/api/modules/deployed-employees',
      '/api/modules/deployed-employees/123', '/api/modules/performance', '/api/leave-requests', '/api/leave-policy']) {
      assert.throws(() => blockIfSoon(env, path, method, comingSoon), /coming soon/i);
    }
  }
  const held = ['political-survey-telecaller', 'credentials', 'performance', 'reports',
    'leave-requests', 'profile-corrections', 'templates', 'audit'];
  for (const path of ['/api/modules/political-survey-telecaller', '/api/modules/credentials',
    '/api/modules/performance', '/api/modules/reports', '/api/leave-requests', '/api/leave-policy',
    '/api/profile-corrections', '/api/templates', '/api/system/audit']) {
    assert.throws(() => blockIfSoon(env, path, 'GET', held), /coming soon/i);
  }
  for (const path of ['/api/templates/published', '/api/modules/field-survey', '/api/office-hours',
    '/api/break-policy', '/api/staff-access', '/api/modules/attendance']) {
    assert.doesNotThrow(() => blockIfSoon(env, path, 'GET', held));
  }
  // The agreement form reads its project list from its own options address, so holding Projects does not break it.
  assert.equal(sectionOfRequest('/api/modules/agreements/options', 'GET'), 'agreements');
  assert.doesNotThrow(() => blockIfSoon(env, '/api/modules/agreements/options', 'GET', ['projects', 'government', 'payslips', 'experience', 'credentials', 'attendance', 'performance', 'reports']));
  assert.doesNotThrow(() => blockIfSoon(env, '/api/employees', 'GET', ['projects']));
  assert.throws(() => blockIfSoon(env, '/api/offers', 'GET', ['offers']), /coming soon/i);
  assert.throws(() => blockIfSoon(env, '/api/modules/payslips', 'POST', ['payslips']), /coming soon/i);
  assert.doesNotThrow(() => blockIfSoon(env, '/api/offers', 'GET', []));
  assert.doesNotThrow(() => blockIfSoon(env, '/api/modules/attendance', 'GET', ['offers']));
});

import { bundleOf } from '../src/bundle';
test('a new release is recognised by its main script or stylesheet name', () => {
  const page = (script: string, style = 'index-AAA.css') => `<script type="module" crossorigin src="/assets/${script}"></script><link rel="stylesheet" href="/assets/${style}"><link rel="modulepreload" href="/assets/offerPdf-LAZY.js">`;
  assert.equal(bundleOf(page('index-erbkmsgX.js')), '/assets/index-AAA.css /assets/index-erbkmsgX.js');
  assert.notEqual(bundleOf(page('index-NEW12345.js')), bundleOf(page('index-erbkmsgX.js')));
  // A release that only changes the look still counts as new.
  assert.notEqual(bundleOf(page('index-erbkmsgX.js', 'index-BBB.css')), bundleOf(page('index-erbkmsgX.js')));
  // Files fetched later on demand do not make a tab look out of date.
  assert.equal(bundleOf(page('index-erbkmsgX.js') + '<link rel="modulepreload" href="/assets/typefaces-OTHER.js">'), bundleOf(page('index-erbkmsgX.js')));
  assert.equal(bundleOf('<script type="module" src="/src/main.tsx"></script>'), null);
});

import { body, HttpError } from '../worker/http';
import { changedOnly, templateSections } from '../documents/templates';
test('a draft that changes every agreement section is accepted, while ordinary forms stay capped', async () => {
  const edited = Object.fromEntries(templateSections.filter(section => section.doc === 'agreement')
    .map(section => [section.id, section.defaults.map((text, index) => index === 0 ? text + ' x' : text)]));
  const payload = JSON.stringify({ overrides: changedOnly(edited) });
  assert.ok(payload.length > 16_384, 'the case must be larger than the standard form limit');
  const send = () => new Request('https://portal.test/api/templates/agreement/draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload });
  await assert.rejects(body(send()), (error: unknown) => error instanceof HttpError && error.status === 413);
  assert.deepEqual(await body(send(), 131_072), JSON.parse(payload));
});

import { auditCutoff, describeChanges, isRoutine, keepDays } from '../worker/auditPolicy';
test('the Activity log skips routine work and names what changed', () => {
  for (const action of ['attendance:check-in', 'attendance:check-out', 'create-attendance', 'create-reports']) assert.equal(isRoutine(action), true, action);
  for (const action of ['add-employee', 'edit-employee', 'create-payslips', 'payslips:approved', 'delete-employees', 'attendance:accepted']) assert.equal(isRoutine(action), false, action);

  const before = { name: 'A', title: 'Associate', status: 'Active', phone: '111', compensation: { model: 'fixed', base: 1 }, revision: 'x' };
  const after = { name: 'A', title: 'Senior Associate', status: 'Inactive', phone: '222', compensation: { model: 'fixed', base: 2 }, revision: 'y' };
  assert.equal(describeChanges(before, after), 'title: Associate → Senior Associate; status: Active → Inactive; phone; compensation');
  assert.equal(describeChanges(before, { ...before, revision: 'z' }), '');
});

import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildBackupZip } from '../src/backupDownload';
import { system } from '../worker/system';
import { DatabaseSync } from 'node:sqlite';
import { database } from '../worker/database';
import { deleteApi, retryPendingPdfDeletions } from '../worker/deletion';
import { reviseDocument } from '../worker/documentVersions';
import { payrollRun } from '../worker/payrollRuns';
import type { Env } from '../worker/environment';
/** A small stand-in for Cloudflare D1 that runs the real migration SQL, so the clean-up can be tried on real rows. */
function stand_in(beforeBatch?: () => Promise<void>) {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of ['0001_init.sql', '0002_audit_log.sql', '0003_open_attendance_index.sql']) sqlite.exec(readFileSync(new URL('../migrations/' + file, import.meta.url), 'utf8'));
  const prepare = (sql: string) => {
    const statement = sqlite.prepare(sql);
    const make = (values: unknown[]) => ({
      all: async () => ({ results: statement.all(...(values as never[])) }),
      run: async () => ({ meta: { changes: Number(statement.run(...(values as never[])).changes) } }),
      bind: (...more: unknown[]) => make(more),
    });
    return make([]);
  };
  async function batch(statements: ReturnType<typeof prepare>[]) {
    const before = beforeBatch;
    beforeBatch = undefined;
    await before?.();
    sqlite.exec('BEGIN');
    try {
      for (const statement of statements) await statement.run();
      sqlite.exec('COMMIT');
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  }
  return { sqlite, env: {
    DB: { prepare, batch }, LOCAL_DEMO: 'true', FIREBASE_PROJECT_ID: 'demo-ah-tests',
    FIREBASE_AUTH_EMULATOR: 'http://127.0.0.1:9191',
  } as unknown as Env };
}
test('Activity log entries older than 30 days are deleted from the database, newer ones stay', async () => {
  const { sqlite, env } = stand_in();
  const now = new Date('2026-12-13T12:00:00Z');
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
  for (const [days, action] of [[400, 'delete-employees'], [45, 'add-employee'], [31, 'issued'], [29, 'edit-employee'], [1, 'delete-offers'], [0, 'void-document']] as const) {
    sqlite.prepare('INSERT INTO audit_log (at, actor, action, record_id) VALUES (?, ?, ?, ?)').run(ago(days), 'staff-1', action, 'rec-' + days);
  }
  assert.equal(keepDays, 30);
  assert.equal(auditCutoff(now), ago(30));
  const db = database(env);
  const cutoff = auditCutoff(now);
  assert.equal((await db.auditPage(null, undefined, cutoff)).items.length, 3);
  assert.equal((await db.auditSummary(cutoff)).total, 3);
  assert.equal((await db.auditSummary()).total, 6);
  assert.equal(await db.pruneAudit(auditCutoff(now)), 3);
  const left = sqlite.prepare('SELECT record_id FROM audit_log ORDER BY id').all().map(row => row.record_id);
  assert.deepEqual(left, ['rec-29', 'rec-1', 'rec-0']);
  assert.equal(await db.pruneAudit(auditCutoff(now)), 0);
  assert.equal((await db.auditPage()).items.length, 3);
  assert.deepEqual((await db.auditSummary()).total, 3);
});

test('Overview counts earlier open shifts and scopes them by project without scanning attendance history', async () => {
  const { sqlite, env } = stand_in();
  const db = database(env);
  const today = '2026-12-17';
  const records = [
    { id: 'open', projectId: 'project-a', date: '2026-12-16', open: true },
    { id: 'closed', projectId: 'project-a', date: today, open: false },
    { id: 'other', projectId: 'project-b', date: today, open: true },
  ];
  await db.commit(records.map(({ id, projectId, date, open }) => ({
    collection: 'portal_attendance', id,
    data: { id, title: id, projectId, attendanceClockOpen: open, input: { date, attendance: 'Present', checkIn: '09:00' } },
  })));
  const counts = await db.todayOperations(today, ['project-a'], undefined, true, false);
  assert.equal(counts.checkedIn, 1);
  assert.equal(counts.openShifts, 1);
  assert.equal(counts.people[0]?.name, 'open');
  assert.equal(counts.people[0]?.date, '2026-12-16');
  const plan = sqlite.prepare(`EXPLAIN QUERY PLAN SELECT COUNT(*) FROM records
    WHERE collection = 'portal_attendance' AND json_extract(snapshot, '$.attendanceClockOpen') = 1`).all();
  assert(plan.some(row => String(row.detail).includes('records_open_attendance')));
});

test('employee directory filters issued engagement pay without changing fixed salary or using historical documents', async () => {
  const { env } = stand_in();
  const db = database(env);
  const employeeCollection = 'portalEmployees';
  const payCollections = ['portal_agreements', 'portal_field-survey', 'portal_political-survey-telecaller'];
  const employee = (id: string, base = 0) => ({ id, compensation: { model: 'fixed', base, housing: 0, allowances: 0 } });
  const projection = (id: string, person: ReturnType<typeof employee>, input: object, state = 'issued', flags = {}) => ({
    id, employee: person, input, state, issuedAt: '2026-12-18T00:00:00Z', ...flags,
  });
  const retainer = employee('retainer');
  const survey = employee('survey');
  const salary = employee('salary', 2_300_000);
  const voidOnly = employee('void-only');
  const records = [
    ...[retainer, survey, salary, voidOnly].map(data => ({ collection: employeeCollection, id: data.id, data })),
    ...[
      projection('retainer-agreement', retainer, { position: 'JioFiber Telecalling Retainership', monthlyBase: 1_900_000, monthlyActivationTarget: 390 }),
      projection('retainer-draft', retainer, { position: 'JioFiber Telecalling Retainership', monthlyBase: 100_000 }, 'draft'),
    ].map(data => ({ collection: 'portal_agreements', id: data.id, data })),
    ...[
      projection('survey-current', survey, { paymentBasis: 'Fixed Stipend', stipend: 2_100_000 }),
      projection('survey-historical', survey, { paymentBasis: 'Daily Rate', stipend: 40_000 }, 'issued', { supersededAt: '2026-12-18', issuedAt: '2026-12-19' }),
      projection('void-letter', voidOnly, { paymentBasis: 'Fixed Stipend', stipend: 2_100_000 }, 'issued', { voidedAt: '2026-12-18' }),
      projection('salaried-stipend', salary, { paymentBasis: 'Fixed Stipend', stipend: 2_100_000 }),
    ].map(data => ({ collection: 'portal_field-survey', id: data.id, data })),
  ];
  await db.commit(records);
  const filtered = async (model: string, cursor: string | null = null) => db.list<import('../shared/domain').DirectoryEmployee>(
    employeeCollection, cursor, { size: 1, employeeFilters: { model, status: null, payCollections } },
  );
  const target = await filtered('target-linked');
  assert.equal(target.items[0]?.id, retainer.id);
  assert.deepEqual(target.items[0]?.engagementPay, { model: 'target-linked', amount: 1_900_000, target: 390 });
  assert.equal(target.next, null);
  const stipend = await filtered('stipend');
  assert.equal(stipend.items[0]?.id, survey.id);
  assert.equal(stipend.items[0]?.engagementPay?.amount, 2_100_000);
  assert.equal(stipend.next, null);
  const fixed = await filtered('fixed');
  const fixedEnd = await filtered('fixed', fixed.next);
  assert.deepEqual([...fixed.items, ...fixedEnd.items].map(item => item.id).sort(), [salary.id, voidOnly.id].sort());
  assert.equal([...fixed.items, ...fixedEnd.items].find(item => item.id === salary.id)?.compensation.base, 2_300_000);
  assert.equal((await filtered('daily-rate')).items.length, 0);
});

test('recent documents apply the limit after excluding voided and superseded copies', async () => {
  const { env } = stand_in();
  const db = database(env);
  const older = '2026-12-14T00:00:00Z';
  const newer = '2026-12-15T00:00:00Z';
  await db.commit([
    { collection: 'portalOffers', id: 'voided', data: { id: 'voided', state: 'issued', issuedAt: newer, voidedAt: newer, employee: { name: 'Voided' } } },
    { collection: 'portalOffers', id: 'superseded', data: { id: 'superseded', state: 'issued', issuedAt: newer, supersededAt: newer, employee: { name: 'Superseded' } } },
    { collection: 'portalOffers', id: 'visible', data: { id: 'visible', state: 'issued', issuedAt: older, voidedAt: '', supersededAt: '', employee: { name: 'Amina Dar' } } },
  ]);
  const documents = await db.recentIssued(['portalOffers'], 1);
  assert.deepEqual(documents.map(record => ({ ...record })), [{ id: 'visible', module: 'offers', title: 'Amina Dar', issuedAt: older }]);
});

test('document history is excluded before pagination and preserved in full exports', async () => {
  const { env } = stand_in();
  const db = database(env);
  for (const collection of ['portalOffers', 'portal_agreements', 'portal_experience', 'portal_payslips', 'portal_field-survey', 'portal_political-survey-telecaller']) {
    const records = [
      { id: 'current', state: 'draft', updatedAt: '2026-12-15T00:00:00Z', replacesId: 'prior' },
      { id: 'prior', state: 'issued', updatedAt: '2026-12-16T00:00:00Z', replacementId: 'current' },
      { id: 'previous', state: 'issued', updatedAt: '2026-12-17T00:00:00Z', supersededAt: '2026-12-17T00:00:00Z' },
      { id: 'void', state: 'issued', updatedAt: '2026-12-18T00:00:00Z', voidedAt: '2026-12-18T00:00:00Z' },
    ];
    await db.commit(records.map(data => ({ collection, id: data.id, data })));
    const current = await db.list<{ id: string }>(collection, null, { documentHistory: false, size: 1 });
    assert.deepEqual(current.items.map(record => record.id), ['current']);
    assert.equal(current.next, null);
    const historical = await db.find<{ id: string }>(collection, { documentHistory: true, states: ['issued'] });
    assert.deepEqual(historical.map(record => record.id), ['void', 'previous', 'prior']);
    assert.equal((await db.list(collection)).items.length, 4);
  }
});

const admin = { uid: 'admin', displayName: 'Admin', role: 'admin' as const, active: true, projectIds: [] };

test('the admin backup reads one snapshot and preserves original PDFs, mirror copies and missing-file reports', async () => {
  const { env, sqlite } = stand_in();
  const bytes = new TextEncoder().encode('%PDF-1.7\nOriginal issued bytes');
  const checksum = createHash('sha256').update(bytes).digest('hex');
  const good = { arrayBuffer: async () => bytes.buffer, customMetadata: { sha256: checksum } };
  const bad = { arrayBuffer: async () => new TextEncoder().encode('%PDF-1.7\nChanged bytes').buffer,
    customMetadata: { sha256: checksum } };
  const reads: string[] = [];
  const bucket = (name: string, files: Record<string, typeof good>) => ({
    list: async () => ({ truncated: false, objects: Object.keys(files).map(key => ({ key })) }),
    get: async (key: string) => { reads.push(name + ':' + key); return files[key] ?? null; },
  }) as unknown as R2Bucket;
  env.DOCUMENTS = bucket('primary', { 'offers/one.pdf': good, 'archive/retained.pdf': good, 'offers/mirror.pdf': bad });
  env.BACKUPS = bucket('mirror', { 'offers/one.pdf': good, 'offers/mirror.pdf': good });
  await database(env).commit([
    ...['one', 'mirror', 'missing'].map(id => ({
      collection: 'portalOffers', id, data: { id, state: 'issued', objectKey: 'offers/' + id + '.pdf', checksum },
    })),
    { collection: 'portal_agreements', id: 'reference', data: { state: 'issued', localReference: true } },
    { collection: 'portalEmployees', id: 'EMP-1', data: { name: '=1+1', compensation: { base: 123 } } },
  ]);
  const statements: string[] = [];
  const prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql: string) => { statements.push(sql); return prepare(sql); };
  const request = new Request('https://portal.test/api/system/backup?format=bundle');
  const response = await system(request, env, admin, 'backup');
  const { archive, summary } = await buildBackupZip(response.body!);
  assert.equal(archive.type, 'application/zip');
  assert.deepEqual(summary, { records: 5, pdfsIncluded: 3, issues: 1 });
  assert.equal(statements.length, 1);
  assert.match(statements[0], /WITH backup AS/);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM audit_log').get()?.count, 0);

  const zip = Buffer.from(await archive.arrayBuffer());
  const files = storedZipFiles(zip);
  const snapshot = JSON.parse(files.get('backup.json')!.toString());
  assert.equal(snapshot.format, 2);
  assert.equal(snapshot.collections.portalEmployees[0].data.compensation.base, 123);
  const manifest = JSON.parse(files.get('manifest.json')!.toString());
  const byKey = Object.fromEntries(manifest.pdfs.map((item: { objectKey: string }) => [item.objectKey, item]));
  assert.equal(byKey['offers/one.pdf'].source, 'primary');
  assert.equal(byKey['offers/mirror.pdf'].source, 'mirror');
  assert.equal(byKey['offers/missing.pdf'].status, 'missing');
  assert.equal(byKey['archive/retained.pdf'].records.length, 0);
  assert.equal(byKey.null.status, 'reference only');
  for (const key of ['offers/one.pdf', 'offers/mirror.pdf', 'archive/retained.pdf']) {
    assert.deepEqual(files.get(byKey[key].file), Buffer.from(bytes));
  }
  assert(!reads.includes('mirror:offers/one.pdf'));

  const workbook = storedZipFiles(files.get('backup.xlsx')!);
  const employeeSheet = [...workbook.values()].map(part => part.toString()).find(part => part.includes('compensation/base'))!;
  assert.match(employeeSheet, /t="inlineStr"[^>]*><is><t[^>]*>=1\+1<\/t>/);
  assert.match(employeeSheet, /<v>123<\/v>/);
  assert.doesNotMatch(employeeSheet, /<f>/);
});

function storedZipFiles(archive: Buffer) {
  const end = archive.length - 22;
  assert.equal(archive.readUInt32LE(end), 0x06054b50);
  const count = archive.readUInt16LE(end + 10);
  let entry = archive.readUInt32LE(end + 16);
  const results = new Map<string, Buffer>();
  for (let index = 0; index < count; index++) {
    assert.equal(archive.readUInt32LE(entry), 0x02014b50);
    const nameLength = archive.readUInt16LE(entry + 28);
    const local = archive.readUInt32LE(entry + 42);
    const size = archive.readUInt32LE(entry + 24);
    const name = archive.toString('utf8', entry + 46, entry + 46 + nameLength);
    const dataStart = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
    results.set(name, archive.subarray(dataStart, dataStart + size));
    entry += 46 + nameLength + archive.readUInt16LE(entry + 30) + archive.readUInt16LE(entry + 32);
  }
  return results;
}

const removeRecord = (env: Env, type: string, id: string, discardDraft?: true) => deleteApi(new Request('https://portal.test/api/delete', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, id, discardDraft }),
}), env, admin);

for (const [type, collection] of [['experience', 'portal_experience'], ['agreements', 'portal_agreements']]) {
  test(`deleting an intermediate ${type} version keeps the surviving links and removes both PDF copies`, async () => {
    const { env } = stand_in();
    const db = database(env);
    const deleted: [string, string | string[]][] = [];
    const attempts: string[] = [];
    const bucket = (name: string) => ({
      async delete(keys: string | string[]) {
        const firstAttempt = !attempts.includes(name);
        attempts.push(name);
        if (name === 'mirror' && firstAttempt) throw new Error('Temporary storage failure');
        deleted.push([name, keys]);
      },
    }) as R2Bucket;
    env.DOCUMENTS = bucket('original');
    env.BACKUPS = bucket('mirror');
    const timestamp = '2026-12-18T00:00:00Z';
    const versions = [
      { id: 'first', version: 1, replacementId: 'middle', supersededAt: timestamp },
      { id: 'middle', version: 2, replacesId: 'first', replacementId: 'last', supersededAt: timestamp,
        voidedAt: type === 'agreements' ? timestamp : undefined },
      { id: 'last', version: 3, replacesId: 'middle' },
    ];
    await db.commit(versions.map(version => ({
      collection, id: version.id,
      data: { ...version, state: 'issued', updatedAt: timestamp, objectKey: `${type}/${version.id}.pdf` },
    })));

    const response = type === 'experience' ? await removeRecord(env, type, 'middle') :
      await reviseDocument(new Request('https://portal.test/revision', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete-voided', reason: 'Remove the voided copy' }),
      }), env, admin, collection, 'middle', () => { throw new Error('Deletion must not create a draft'); });

    assert.equal(response.status, 200);
    assert.equal(await db.get(collection, 'middle'), null);
    const current = await db.list<{ id: string }>(collection, null, { documentHistory: false });
    assert.deepEqual(current.items.map(item => item.id), ['last']);
    const first = await db.get<{ replacementId: string; objectKey: string }>(collection, 'first');
    const last = await db.get<{ replacesId: string; version: number; objectKey: string }>(collection, 'last');
    assert.equal(last?.data.version, 3);
    assert.equal(first?.data.objectKey, `${type}/first.pdf`);
    assert.equal(last?.data.objectKey, `${type}/last.pdf`);
    assert.deepEqual(deleted, [['original', [`${type}/middle.pdf`]], ['mirror', [`${type}/middle.pdf`]]]);
    assert.deepEqual(attempts, ['original', 'mirror', 'mirror']);
    assert.equal(first?.data.replacementId, 'last');
    assert.equal(last?.data.replacesId, 'first');
  });
}

for (const retry of ['manual retry', 'maintenance']) {
  test(`a permanent PDF deletion can finish after R2 recovers by ${retry}`, async () => {
    const { env } = stand_in();
    const db = database(env);
    const id = 'temporary-storage-outage';
    const collection = 'portal_experience';
    const objectKey = `experience/${id}.pdf`;
    const originals = new Set([objectKey]);
    const mirrors = new Set([objectKey]);
    let available = false;
    env.DOCUMENTS = { async delete(keys: string[]) { for (const key of keys) originals.delete(key); } } as R2Bucket;
    env.BACKUPS = { async delete(keys: string[]) {
      if (!available) throw new Error('Simulated R2 outage');
      for (const key of keys) mirrors.delete(key);
    } } as R2Bucket;
    await db.commit([{ collection, id, data: { id, state: 'issued', objectKey } }]);

    await assert.rejects(removeRecord(env, 'experience', id), { status: 503 });
    assert.equal(await db.get(collection, id), null);
    assert.equal(originals.has(objectKey), false);
    assert.equal(mirrors.has(objectKey), true);

    available = true;
    if (retry === 'maintenance') await retryPendingPdfDeletions(env);
    else assert.equal((await removeRecord(env, 'experience', id)).status, 200);
    await assert.rejects(removeRecord(env, 'experience', id), { status: 404 });
    assert.equal(mirrors.has(objectKey), false);
    assert.equal(await db.get(collection, id), null);
    assert.equal((await db.auditPage()).items.filter(item => item.recordId === id).length, 1);
  });
}

test('manual offer issuance waits for the browser PDF archive before adding an employee', async () => {
  const { applyOfferAction, offersCollection } = await import('../worker/offers');
  const { env } = stand_in();
  env.LOCAL_DEMO = 'false';
  env.FIREBASE_PROJECT_ID = 'demo-ah-portal';
  env.OFFER_ISSUANCE_ENABLED = 'true';
  const db = database(env);
  const id = 'manual-offer-archive';
  const code = 'AH-EMP-PDF-TEST';
  const timestamp = new Date().toISOString();
  const employee = {
    code, id: 'pending-offer-person', name: 'Offer Archive Test', status: 'Active',
    title: 'Associate', department: 'Operations', location: 'Srinagar', manager: 'Sample Manager',
    project: 'Unassigned', joiningDate: '2026-12-20', compensation: { model: 'fixed', base: 1000000, housing: 0, allowances: 0 },
  };
  await db.commit([{ collection: offersCollection, id, data: {
    id, employee, employeePending: true, letterDate: '2026-12-18', state: 'draft',
    template: 'offer-v2', createdAt: timestamp, updatedAt: timestamp, createdBy: admin.uid,
  } }]);
  let available = false;
  env.DOCUMENTS = {
    async head() { return null; },
    async put(_key: string, _bytes: ArrayBuffer, options: { customMetadata: Record<string, string> }) {
      if (!available) throw new Error('Temporary archive outage');
      return { customMetadata: options.customMetadata };
    },
  } as unknown as R2Bucket;
  const request = new Request('https://portal.test/api/offers/' + id + '/action');
  const reserved = await applyOfferAction(env, request, admin, id, 'approve-and-issue');
  assert.equal(reserved.state, 'issuing');
  assert.equal(await db.get('portalEmployees', code), null);
  const bytes = new TextEncoder().encode(`%PDF-1.7\nAH-STAMP:${id}:offer-v2\n`.padEnd(1024, ' '));
  const upload = { bytes: bytes.buffer, sha256: createHash('sha256').update(bytes).digest('hex') };
  await assert.rejects(applyOfferAction(env, request, admin, id, 'issue', upload), /Temporary archive outage/);
  assert.equal(await db.get('portalEmployees', code), null);
  available = true;
  const issued = await applyOfferAction(env, request, admin, id, 'issue', upload);
  assert.equal(issued.state, 'issued');
  assert.equal(issued.employee.id, code);
  assert.equal(issued.employeePending, undefined);
  assert.equal((await db.issuedDocuments(code)).items[0]?.id, id);
});

test('employee deletion rolls back when payroll locks immediately before it commits', async () => {
  const period = '2026-12';
  const { env } = stand_in(async () => {
    assert.equal((await payrollRun(new Request('https://portal.test', { method: 'POST' }), env, admin, period)).status, 200);
  });
  const db = database(env);
  for (const [collection, id, data, payPeriod] of [
    ['portalEmployees', 'employee', { id: 'employee', name: 'Employee' }, null],
    ['portal_payslips', 'slip', { id: 'slip', state: 'approved', input: { period, employeeId: 'employee' }, payroll: { net: 10000 } }, period],
  ] as const) {
    await env.DB.prepare('INSERT INTO records (collection, id, snapshot, sort_at, period) VALUES (?, ?, ?, ?, ?)')
      .bind(collection, id, JSON.stringify(data), '2026-12-13', payPeriod).run();
  }
  await assert.rejects(removeRecord(env, 'employees', 'employee'), { status: 409 });
  assert.ok(await db.get('portalEmployees', 'employee'));
  assert.ok(await db.get('portal_payslips', 'slip'));
  const run = (await db.get<{ state: string; count: number; net: number }>('portalPayrollRuns', period))?.data;
  assert.equal(run?.state, 'locked');
  assert.equal(run?.count, 1);
  assert.equal(run?.net, 10000);
});

test('permanent document deletion requires a void and a project with agreement history is protected', async () => {
  const { env } = stand_in();
  const db = database(env);
  const record = { id: 'document', state: 'issued' };
  await db.commit([
    { collection: 'portal_projects', id: 'project', data: { id: 'project', state: 'inactive' } },
    { collection: 'portal_projects', id: 'unused', data: { id: 'unused', state: 'inactive' } },
    { collection: 'portalOffers', id: 'document', data: record },
    { collection: 'portal_agreements', id: 'document', data: { ...record, projectId: 'project' } },
    { collection: 'portalOffers', id: 'voided', data: { ...record, id: 'voided', voidedAt: '2026-12-13' } },
  ]);
  for (const type of ['offers', 'agreements']) await assert.rejects(removeRecord(env, type, 'document'), { status: 409 });
  await assert.rejects(removeRecord(env, 'projects', 'project'), { status: 409 });
  assert.ok(await db.get('portal_agreements', 'document'));
  assert.equal((await removeRecord(env, 'projects', 'unused')).status, 200);
  assert.equal((await removeRecord(env, 'offers', 'voided')).status, 200);
  assert.equal(await db.get('portalOffers', 'voided'), null);
});

test('permanent draft discard removes the row without making a discarded copy', async () => {
  const { env, sqlite } = stand_in();
  const db = database(env);
  await db.commit([
    { collection: 'portalOffers', id: 'draft', data: { id: 'draft', state: 'draft' } },
    { collection: 'portalOffers', id: 'review', data: { id: 'review', state: 'review' } },
  ]);
  await assert.rejects(removeRecord(env, 'offers', 'review', true), { status: 409 });
  assert.equal((await removeRecord(env, 'offers', 'draft', true)).status, 200);
  assert.equal(await db.get('portalOffers', 'draft'), null);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS total FROM records WHERE collection = 'portalDiscarded'").get()?.total, 0);
  assert.equal((await db.auditPage()).items[0]?.recordId, 'draft');
});

test('agreement history is separate from current agreements and supports permanent removal', async () => {
  const { env, sqlite } = stand_in();
  const db = database(env);
  const collection = 'portal_agreements';
  await db.commit([
    { collection, id: 'draft', data: { id: 'draft', state: 'draft' } },
    { collection, id: 'issued', data: { id: 'issued', state: 'issued' } },
    { collection, id: 'voided', data: { id: 'voided', state: 'issued', voidedAt: '2026-12-13' } },
  ]);
  assert.equal((await db.list(collection, null, { voided: false })).items.length, 2);
  assert.deepEqual((await db.list<{ id: string }>(collection, null, { voided: true })).items.map(item => item.id), ['voided']);
  await assert.rejects(removeRecord(env, 'agreements', 'issued', true), { status: 409 });
  await assert.rejects(removeRecord(env, 'agreements', 'issued'), { status: 409 });
  assert.equal((await removeRecord(env, 'agreements', 'draft', true)).status, 200);
  assert.equal((await removeRecord(env, 'agreements', 'voided')).status, 200);
  assert.equal(await db.get(collection, 'draft'), null);
  assert.equal(await db.get(collection, 'voided'), null);
  assert.ok(await db.get(collection, 'issued'));
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS total FROM records WHERE collection = 'portalDiscarded'").get()?.total, 0);
});

test('offer history and the current register are filtered before pagination and search', async () => {
  const { env } = stand_in();
  const db = database(env);
  await db.commit(['current-one', 'current-two', 'voided'].map((id, index) => ({
    collection: 'portalOffers', id,
    data: {
      id, state: 'issued', employee: { name: 'Example Employee' }, updatedAt: `2026-12-1${index}T00:00:00Z`,
      ...(id === 'voided' ? { voidedAt: '2026-12-13T00:00:00Z' } : {}),
    },
  })));
  const first = await db.list<{ id: string }>('portalOffers', null, { voided: false, size: 1, search: 'Example' });
  assert.deepEqual(first.items.map(offer => offer.id), ['current-two']);
  assert.ok(first.next);
  const second = await db.list<{ id: string }>('portalOffers', first.next, { voided: false, size: 1 });
  assert.deepEqual(second.items.map(offer => offer.id), ['current-one']);
  const history = await db.list<{ id: string }>('portalOffers', null, { voided: true, search: 'Example' });
  assert.deepEqual(history.items.map(offer => offer.id), ['voided']);
});

import { crc32 as nodeCrc32 } from 'node:zlib';
import { csvText } from '../src/csvFormat';
import { buildZip, crc32 } from '../src/zip';
test('a CSV report is clean: BOM, CRLF, safe quoting, plain numbers, and no spreadsheet formulas', () => {
  const text = csvText([['Name', 'Net pay (INR)', 'Note'], ['Asha "A" Khan, Jr.', '14500.00', 'line one\nline two'], ['=HYPERLINK("http://x")', 7, '@SUM(A1)'], ['+91 98765 43210', null, '-cmd|calc'], ['Ünïcode ₹', 0.5, '']]);
  assert.equal(text.charCodeAt(0), 0xfeff);
  const lines = text.slice(1).split('\r\n');
  assert.equal(lines[0], '"Name","Net pay (INR)","Note"');
  assert.equal(lines[1], '"Asha ""A"" Khan, Jr.","14500.00","line one\nline two"');   // the line break stays inside the quoted cell
  assert.equal(lines[2], `"'=HYPERLINK(""http://x"")",7,"'@SUM(A1)"`);   // formulas become text; numbers stay numbers
  assert.equal(lines[3], '"+91 98765 43210","","\'-cmd|calc"');            // phone numbers stay as written
  assert.equal(lines[4], '"Ünïcode ₹",0.5,""');
  assert.equal(text.endsWith('\r\n'), true);
});

test('the full-report ZIP is a valid archive with every file intact', () => {
  const files = [{ name: '00-README.txt', data: new TextEncoder().encode('Hello\r\nWorld ₹') }, { name: '01-Employees.csv', data: new TextEncoder().encode(csvText([['a', 'b'], ['1', '2']])) },
    { name: '02-Empty.csv', data: new Uint8Array() }];
  const zip = buildZip(files, new Date('2026-12-13T10:00:00'));
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50);
  assert.equal(view.getUint16(end + 10, true), 3);
  let at = view.getUint32(end + 16, true);
  for (const file of files) {
    assert.equal(view.getUint32(at, true), 0x02014b50);
    const crc = view.getUint32(at + 16, true), size = view.getUint32(at + 24, true), nameLength = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true);
    assert.equal(new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength)), file.name);
    assert.equal(size, file.data.length);
    assert.equal(crc, crc32(file.data));
    assert.equal(crc, nodeCrc32(file.data) >>> 0);                          // the checksum matches Node's own
    assert.equal(view.getUint32(local, true), 0x04034b50);
    const start = local + 30 + view.getUint16(local + 26, true);
    assert.deepEqual(zip.subarray(start, start + size), file.data);
    at += 46 + nameLength;
  }
});


test('employee work time is clipped to scheduled hours and subtracts recorded unpaid breaks', () => {
  const date = '2026-12-14';
  const officeWindow = { startsAt: Date.parse(date + 'T09:00:00+05:30'), endsAt: Date.parse(date + 'T17:00:00+05:30') };
  assert.equal(attendanceElapsedMinutes({ date, checkIn: '08:30', checkOut: '18:00', officeWindow }), 480);
  assert.equal(formatWorkedHours({ date, checkIn: '10:00', checkOut: '18:00', officeWindow, unpaidBreakMinutes: 30 }), '6h 30m');
  assert.equal(attendanceElapsedMinutes({ date, checkIn: '08:30', checkOut: '08:45', officeWindow }), 0);
  assert.equal(attendanceElapsedMinutes({ date, checkIn: '08:30', checkOut: '18:00' }), 570);
});

test('next employee check-in opens 30 minutes early and skips unscheduled days', () => {
  const schedule = { start: '09:00', end: '17:00', weekdays: [1, 2, 3, 4, 5, 6] };
  const now = (date: string, time: string) => Date.parse(date + 'T' + time + ':00+05:30');
  assert.equal(nextOfficeCheckIn(schedule, '2026-12-12'), now('2026-12-14', '08:30'));
  assert.equal(upcomingOfficeWindow(schedule, now('2026-12-14', '08:29'))?.opensAt, now('2026-12-14', '08:30'));
  assert.equal(upcomingOfficeWindow(schedule, now('2026-12-14', '17:00'))?.date, '2026-12-15');
  assert.equal(upcomingOfficeWindow({ ...schedule, start: '00:00' }, now('2026-12-13', '23:30'))?.opensAt, now('2026-12-13', '23:30'));
});


test('scheduled checkout saves the office cutoff once and clears the active clock', async () => {
  const { env } = stand_in();
  env.EMPLOYEE_PORTAL_ENABLED = 'true';
  const db = database(env);
  const date = '2026-12-12';
  const employeeId = 'employee-1';
  const id = 'attendance-cutoff';
  const officeWindow = {
    startsAt: Date.parse(date + 'T09:00:00+05:30'),
    endsAt: Date.parse(date + 'T17:00:00+05:30'),
  };
  await db.commit([
    { collection: 'portal_attendance', id, data: { id, attendanceClockOpen: true, input: {
      employeeId, projectId: 'project-1', date, attendance: 'Present', checkIn: '08:30', notes: '', officeWindow,
    } } },
    { collection: 'portalAttendanceClocks', id: employeeId, data: { recordId: id, endsAt: officeWindow.endsAt } },
  ]);
  await closeDueEmployeeShifts(env);
  const closed = await db.get<{ attendanceClockOpen?: boolean; input: Parameters<typeof attendanceElapsedMinutes>[0] }>('portal_attendance', id);
  assert.equal(closed?.data.input.checkOut, '17:00');
  assert.equal(closed?.data.input.checkOutDate, date);
  assert.equal(closed?.data.attendanceClockOpen, undefined);
  assert.equal(attendanceElapsedMinutes(closed!.data.input), 480);
  assert.equal(await db.get('portalAttendanceClocks', employeeId), null);
  await closeDueEmployeeShifts(env);
  assert.deepEqual(await db.get('portal_attendance', id), closed);
});


test('employee unpaid breaks deduct actual time, while meal and short breaks remain paid', async t => {
  const { env } = stand_in();
  env.EMPLOYEE_PORTAL_ENABLED = 'true';
  env.LOCAL_DEMO = 'true';
  env.FIREBASE_PROJECT_ID = 'demo-employee-break';
  env.FIREBASE_AUTH_EMULATOR = 'http://127.0.0.1:9191';
  const uid = 'employee-break-user';
  const employeeId = 'employee-1';
  const id = 'attendance-break';
  const date = '2026-12-14';
  const at = (time: string) => Date.parse(date + 'T' + time + ':00+05:30');
  const officeWindow = { startsAt: at('09:00'), endsAt: at('17:00') };
  t.mock.timers.enable({ apis: ['Date'], now: at('12:00') });
  t.mock.method(globalThis, 'fetch', async () => Response.json({ users: [{ localId: uid }] }));

  const url = new URL('https://portal.test/api/employee-portal/presence');
  async function presence(command?: { mode: string; minutes?: number }) {
    const response = await employeePortal(new Request(url, {
      method: command ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer employee-test', 'Content-Type': 'application/json' },
      body: command ? JSON.stringify(command) : undefined,
    }), env, url);
    return await response.json() as EmployeePresence;
  }
  const db = database(env);
  await db.commit([
    { collection: 'portalEmployees', id: employeeId, data: { id: employeeId, status: 'Active', email: 'employee@example.test' } },
    { collection: 'portalEmployeeAccess', id: uid, data: { employeeId, state: 'active', email: 'employee@example.test' } },
  ]);
  const breakCommands = [{ mode: 'meal' }, { mode: 'break', minutes: 15 }, { mode: 'unpaid', minutes: 30 }];
  for (const command of breakCommands) await assert.rejects(presence(command), { status: 409 });
  await db.commit([
    { collection: 'portal_attendance', id, data: { id, attendanceClockOpen: true, input: {
      employeeId, projectId: 'project-1', date, attendance: 'Present', checkIn: '08:45', notes: '', officeWindow,
    } } },
    { collection: 'portalAttendanceClocks', id: employeeId, data: { recordId: id, endsAt: officeWindow.endsAt } },
  ]);

  assert.equal((await presence({ mode: 'unpaid', minutes: 90 })).endsAt, new Date(at('13:30')).toISOString());
  assert.equal((await presence()).mode, 'unpaid');
  await assert.rejects(presence({ mode: 'unpaid', minutes: 30 }), { status: 409 });
  t.mock.timers.setTime(at('12:20'));
  assert.deepEqual(await presence({ mode: 'available' }), { mode: 'available', breakPolicy: { mealMinutes: 60, shortMinutes: 15 } });
  assert.equal((await presence({ mode: 'meal' })).endsAt, new Date(at('13:20')).toISOString());
  t.mock.timers.setTime(at('12:35'));
  assert.equal((await presence({ mode: 'available' })).mode, 'available');
  assert.equal((await presence({ mode: 'break', minutes: 15 })).endsAt, new Date(at('12:50')).toISOString());
  t.mock.timers.setTime(at('12:40'));
  assert.equal((await presence({ mode: 'available' })).mode, 'available');
  t.mock.timers.setTime(at('16:50'));
  assert.equal((await presence({ mode: 'unpaid', minutes: 120 })).endsAt, new Date(at('17:00')).toISOString());
  t.mock.timers.setTime(at('17:05'));
  await closeDueEmployeeShifts(env);

  const closed = await db.get<{ input: Parameters<typeof formatWorkedHours>[0] }>('portal_attendance', id);
  assert.equal(closed?.data.input.unpaidBreakMinutes, 30);
  assert.equal(formatWorkedHours(closed!.data.input), '7h 30m');
  assert.equal((await presence()).mode, 'available');
  assert.equal(await db.get('portalAttendanceClocks', employeeId), null);
  for (const command of breakCommands) await assert.rejects(presence(command), { status: 409 });
});


test('leave decisions preserve actual attendance and distinguish absence from auto-approved leave', () => {
  const request: LeaveRequest = { id: 'r1', employeeId: 'e1', employeeName: 'Employee', date: '2026-12-14',
    type: 'Paid', reason: 'Personal', state: 'pending', updatedAt: '2026-12-14T05:00:00Z' };
  const day = { date: request.date, today: '2026-12-15', joiningDate: '2026-12-01', workdays: [1, 2, 3, 4, 5], holidays: [] };
  assert.equal(leaveStatus(request, day.today), 'Auto-approved');
  assert.equal(reportDayStatus({ ...day, request }), 'On Leave');
  assert.equal(reportDayStatus({ ...day, today: request.date, request }), 'Pending');
  assert.equal(reportDayStatus({ ...day, request: { ...request, state: 'rejected' } }), 'Absent');
  assert.equal(reportDayStatus({ ...day, recorded: 'Late', request }), 'Late');
  assert.equal(reportDayStatus({ ...day, holidays: [day.date], request }), 'Holiday');
  assert.equal(reportDayStatus({ ...day, date: '2026-12-13' }), 'Day Off');
});

test('office and holiday changes preserve historical attendance classifications', async () => {
  const { env } = stand_in();
  const db = database(env);
  const oldHours = { start: '09:00', end: '17:00', weekdays: [1, 2, 3, 4, 5] };
  const newHours = { start: '10:00', end: '18:00', weekdays: [2, 3, 4, 5, 6] };
  const oldLeave = { paid: 12, sick: 6, holidays: ['2026-12-07'] };
  const newLeave = { ...oldLeave, holidays: ['2026-12-08', '2026-12-19'] };
  const effective = '2026-12-14';
  await db.commit([
    await calendarSettingWrite(db, 'employee-office-hours', oldHours, newHours, effective),
    await calendarSettingWrite(db, 'employee-leave-policy', oldLeave, newLeave, effective),
  ]);
  const dates = ['2026-12-07', '2026-12-08', '2026-12-12', '2026-12-14', '2026-12-15', '2026-12-19'];
  const calendar = await attendanceCalendar(db, dates, newHours, newLeave.holidays);
  assert.deepEqual(dates.map(date => reportDayStatus({
    date, today: '2026-12-20', joiningDate: '2026-12-01', holidays: newLeave.holidays, calendarDay: calendar[date],
  })), ['Holiday', 'Absent', 'Day Off', 'Day Off', 'Absent', 'Holiday']);

  const revisedHours = { ...newHours, weekdays: [1, 2, 3, 4, 5, 6] };
  await db.commit([await calendarSettingWrite(db, 'employee-office-hours', newHours, revisedHours, effective)]);
  const revised = await attendanceCalendar(db, dates, revisedHours, newLeave.holidays);
  assert.deepEqual(revised['2026-12-12'], calendar['2026-12-12']);
  assert.equal(revised[effective].scheduled, true);
});

test('monthly attendance retains past absences and holidays after an employment status change', async () => {
  const db = database(stand_in().env);
  const active = { id: 'history', code: 'HISTORY', name: 'History test', project: 'Test', status: 'Active', joiningDate: '2026-11-01' };
  const inactive = { ...active, status: 'Inactive' };
  await db.commit([
    { collection: 'portalEmployees', id: active.id, data: active },
    { collection: 'portalMeta', id: 'employee-office-hours', data: { start: '09:00', end: '17:00', weekdays: [1, 2, 3, 4, 5] } },
    { collection: 'portalMeta', id: 'employee-leave-policy', data: { paid: 12, sick: 6, holidays: ['2026-11-02'] } },
  ]);
  const before = await (await adminAttendanceMonthly(db, '2026-11')).json() as MonthlyTeamAttendance;
  assert.ok(before.employees[0].counts.Absent > 0);
  assert.equal(before.employees[0].counts.Holiday, 1);
  const stored = await db.get('portalEmployees', active.id);
  await db.commit([
    { collection: 'portalEmployees', id: active.id, updateTime: stored?.updateTime, data: inactive },
    { collection: 'portalEmployment', id: 'change', data: {
      employeeId: active.id, before: active, after: inactive, changedAt: '2026-12-01T09:00:00Z',
    } },
  ]);
  assert.deepEqual(await (await adminAttendanceMonthly(db, '2026-11')).json(), before);
  assert.deepEqual((await (await adminAttendanceMonthly(db, '2026-12')).json() as MonthlyTeamAttendance).employees, []);
});

test('database backup captures audit, attendance metadata and empty collections in the same read', async () => {
  const { sqlite, env } = stand_in();
  const db = database(env);
  const history = [{ from: '', value: null }];
  await db.commit([{ collection: 'portalMeta', id: 'employee-office-hours-history', data: history }]);
  sqlite.exec("INSERT INTO audit_log (at, actor, action, record_id) VALUES ('2026-11-10', 'admin', 'test', 'audit-id')");
  const snapshot = await db.backupSnapshot(backupCollections);
  assert.ok(snapshot);
  assert.deepEqual(snapshot.portalMeta[0].data, history);
  assert.deepEqual(snapshot.portalEmployees, []);
  assert.deepEqual(snapshot.portalAudit[0].data, { at: '2026-11-10', actor: 'admin', action: 'test', recordId: 'audit-id', detail: null });
  const insert = sqlite.prepare("INSERT INTO records (collection,id,snapshot,sort_at) VALUES ('portalMeta',?,?,'2026-11-10')");
  const payload = JSON.stringify('a'.repeat(1024 * 1024));
  for (let index = 0; index < 6; index++) insert.run('backup-fixture-' + index, payload);
  assert.equal((await db.backupSnapshot(backupCollections))?.portalMeta.length, 7);
  for (let index = 6; index < 12; index++) insert.run('backup-fixture-' + index, payload);
  assert.equal(await db.backupSnapshot(backupCollections), null);
});

test('released government projects appear in project selectors and held projects are excluded from Field scope', async () => {
  const { env } = stand_in();
  const db = database(env);
  const admin = { uid: 'admin', displayName: 'Admin', role: 'admin' as const, projectIds: [], active: true };
  const field = { ...admin, uid: 'field-test', role: 'field' as const, projectIds: ['released', 'held'] };
  await db.commit([
    { collection: 'portal_projects', id: 'released', data: { id: 'released', module: 'projects', projectId: 'released', title: 'Released project', state: 'active', input: { territory: 'Srinagar' } } },
    { collection: 'portal_government', id: 'held', data: { id: 'held', module: 'government', projectId: 'held', title: 'Held project', state: 'active', input: { territory: 'Srinagar' } } },
  ]);
  for (const staff of [admin, field]) {
    const response = await moduleApi(new Request('https://example.test/api/modules/projects/options'), env, staff);
    const result = await response.json() as { projects: { id: string }[] };
    assert.deepEqual(result.projects.map(project => project.id), ['released', 'held']);
  }
  assert.deepEqual(await visibleProjects(db, field, ['government']), ['released']);
});


test('the JioFiber retainership requires a reference and a positive target and renders the saved terms', async () => {
  const { jioFiberRetainerRole, moduleSchemas } = await import('../shared/modules');
  const { sampleAgreement } = await import('../documents/templateSamples');
  const { documentContent } = await import('../documents/operationsPdf');
  const record = sampleAgreement(jioFiberRetainerRole);
  const input = { ...record.input, monthlyActivationTarget: 290, monthlyBase: 1_250_000 };
  assert.equal(moduleSchemas.agreements.safeParse(input).success, true);
  const manual = { ...input, particulars: { ...input.particulars!, code: '' } };
  assert.equal(moduleSchemas.agreements.safeParse(manual).success, false);
  assert.equal(moduleSchemas.agreements.safeParse({ ...manual, employeeId: 'linked-employee' }).success, true);
  assert.equal(moduleSchemas.agreements.safeParse({ ...manual, position: 'Sales Manager' }).success, false);
  for (const invalid of [{ agreementReference: undefined }, { monthlyActivationTarget: 0 }, { monthlyActivationTarget: 9 }, { monthlyActivationTarget: 10.5 }, { monthlyBase: 0 }]) {
    assert.equal(moduleSchemas.agreements.safeParse({ ...input, ...invalid }).success, false);
  }
  const { agreementSection } = await import('../documents/templates');
  const document = documentContent({ ...record, input }, {
    [agreementSection(jioFiberRetainerRole, 'opening')]: ['Changed wording'],
    'agreement.extra': ['Extra clause\nChanged wording'],
  });
  assert.equal(document.title, 'RETAINERSHIP AGREEMENT — JIOFIBER TELECALLING');
  const pdf = document.agreement;
  assert.ok(pdf);
  assert.match(pdf.roleTerms[0].lines[0], /12,500/);
  assert.match(pdf.roleTerms[0].lines[0], /290/);
  assert.match(pdf.roleTerms[1].lines[0], /official backend report received from the client\/backend/);
  assert.match(pdf.roleTerms[2].lines[0], /1,00,000/);
  assert.ok(pdf.particulars.some(([label, value]) => label === 'Agreement Ref. No.' && value === input.agreementReference));
  assert.equal(pdf.policy.length, 6);
  assert.match(pdf.opening, /^This Retainership Agreement/);
  assert.match(pdf.acceptance, /^Retainer Acceptance Declaration:/);
  assert.equal(pdf.settlement.length, 1);
  assert.equal(moduleSchemas.agreements.safeParse(sampleAgreement('HR / Talent Acquisition').input).success, true);
});


test('JioFiber recognizes both current and legacy Team Lead designations', async () => {
  const { isJioFiberTeamLead } = await import('../shared/modules');
  assert.equal(isJioFiberTeamLead('Team Lead'), true);
  assert.equal(isJioFiberTeamLead(' Team Leader '), true);
  assert.equal(isJioFiberTeamLead('Telecalling Executive'), false);
});

test('JioFiber confirmation payouts use the eligibility floor, precise proration and above-target incentive', async () => {
  const { verifiedActivationPayout } = await import('../documents/jioFiberConfirmationPdf');
  const examples = [[0, 0], [9, 0], [10, 25_641], [250, 641_026], [390, 1_000_000], [391, 1_003_000], [500, 1_330_000]];
  for (const [activations, expected] of examples) {
    assert.equal(verifiedActivationPayout(activations, 390, 1_000_000), expected);
  }
  assert.equal(verifiedActivationPayout(10, 290, 1_250_000), 43_103);
  assert.equal(verifiedActivationPayout(300, 290, 1_250_000), 1_280_000);
});

test('archive verification detects damaged bytes and repairs from an intact mirror', async () => {
  const { checkArchivePdf, repairPdf } = await import('../worker/archive');
  const intact = new TextEncoder().encode('%PDF- test copy');
  const damaged = new TextEncoder().encode('%PDF- damaged copy');
  const checksum = Buffer.from(await crypto.subtle.digest('SHA-256', intact)).toString('hex');
  const bucket = (initial: Uint8Array<ArrayBuffer>) => {
    let bytes = initial;
    return {
      get: async () => ({ arrayBuffer: async () => bytes.buffer, customMetadata: { sha256: checksum, template: 'fixture' } }),
      put: async (_key: string, data: ArrayBuffer) => { bytes = new Uint8Array(data); },
    } as unknown as R2Bucket;
  };
  const env = { DOCUMENTS: bucket(damaged), BACKUPS: bucket(intact) } as Env;
  assert.equal((await checkArchivePdf(env.DOCUMENTS, 'fixture.pdf', checksum)).status, 'damaged');
  assert.equal(await repairPdf(env, 'fixture.pdf', checksum), 'restored-main');
  assert.equal((await checkArchivePdf(env.DOCUMENTS, 'fixture.pdf', checksum)).status, 'intact');
  assert.equal(await repairPdf(env, 'fixture.pdf', checksum), 'ok');
});
