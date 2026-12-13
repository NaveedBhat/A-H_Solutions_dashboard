import { calculatePay } from '../shared/modules';
import type { Employee } from '../shared/domain';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compensationSummary, employeeSchema, formatMoney, nextOfferState } from '../shared/domain';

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
  await assert.rejects(preservePdf(env, key, 'offer-v1', async () => original.buffer), /Temporary upload failure/);
  assert.equal(records.size, 0);
  const results = await Promise.all([
    preservePdf(env, key, 'offer-v1', async () => original.buffer),
    preservePdf(env, key, 'offer-v1', async () => new TextEncoder().encode('%PDF another version').buffer),
  ]);
  const checksum = createHash('sha256').update(original).digest('hex');
  assert.deepEqual(results, [checksum, checksum]);
  assert.equal(records.size, 1);
  assert.equal(await new Response(await officialPdf(env, key, checksum)).text(), '%PDF demo');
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

import { blockIfSoon, sectionOfRequest } from '../worker/features';
test('held sections are refused for every role, other addresses stay open', () => {
  const env = {} as never;
  assert.equal(sectionOfRequest('/api/offers/abc/action', 'POST'), 'offers');
  assert.equal(sectionOfRequest('/api/modules/payslips', 'GET'), 'payslips');
  assert.equal(sectionOfRequest('/api/payroll-runs/2026-11', 'GET'), 'payslips');
  assert.equal(sectionOfRequest('/api/employees', 'GET'), null);
  assert.equal(sectionOfRequest('/api/employees/DEMO-001', 'GET'), 'employees');
  assert.equal(sectionOfRequest('/api/overview', 'GET'), null);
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
