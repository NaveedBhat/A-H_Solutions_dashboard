import type { Staff } from '../shared/domain';
import { payrollPeriod, type ModuleRecord, type PayrollRun } from '../shared/modules';
import type { Env } from './environment';
import { database, type Database } from './database';
import { HttpError, json } from './http';
import { audit } from './offers';

const collection = 'portalPayrollRuns';
type DB = Database;

export async function payrollWrite(db: DB, period: string, correction: boolean) {
  const stored = await db.get<PayrollRun>(collection, period);
  if (stored?.data.state === 'locked') {
    if (correction) return [];
    throw new HttpError(409, 'This payroll period is locked. Use a linked correction for an issued payslip.');
  }
  return [{
    collection, id: period, updateTime: stored?.updateTime,
    data: { id: period, state: 'open', revision: crypto.randomUUID() } satisfies PayrollRun,
  }];
}

export async function requirePayrollLock(db: DB, period: string) {
  if ((await db.get<PayrollRun>(collection, period))?.data.state !== 'locked') {
    throw new HttpError(409, 'Lock the payroll period before issuing payslips.');
  }
}

export async function payrollRun(request: Request, env: Env, staff: Staff, rawPeriod: string) {
  if (staff.role !== 'admin' && staff.role !== 'payroll') throw new HttpError(403, 'Payroll access required.');
  const period = payrollPeriod.parse(rawPeriod);
  const db = database(env);
  const stored = await db.get<PayrollRun>(collection, period);
  const current = (await db.query<ModuleRecord<'payslips'>>('portal_payslips', 'period', [period]))
    .filter(record => !record.localReference && !record.voidedAt);
  const records = current.filter(record => !record.replacesId);
  const pending = records.filter(record => !['approved', 'issuing', 'issued'].includes(record.state)).length;
  const summary = { period, state: stored?.data.state ?? 'open', count: stored?.data.count ?? records.length, pending, lockedAt: stored?.data.lockedAt,
    net: stored?.data.net ?? records.reduce((total, record) => total + (record.payroll?.net ?? 0), 0) };
  if (request.method === 'GET') return json({
    ...summary,
    issued: current.filter(record => record.state === 'issued' && !record.supersededAt).length,
  });
  if (request.method !== 'POST') throw new HttpError(405, 'Method is unavailable.');
  if (staff.role !== 'admin') throw new HttpError(403, 'Only administrators can lock payroll.');
  if (stored?.data.state === 'locked') return json(summary);
  if (!records.length || pending) throw new HttpError(409, 'Approve every payslip for this period before locking it.');
  const lockedAt = new Date().toISOString();
  const data: PayrollRun = { id: period, state: 'locked', revision: crypto.randomUUID(), lockedAt, lockedBy: staff.uid, count: records.length, net: summary.net };
  await db.commit([{ collection, id: period, updateTime: stored?.updateTime, data }, audit(staff, 'lock-payroll-period', period)]);
  return json({ ...summary, state: 'locked', lockedAt });
}
