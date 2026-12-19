import { deployedEmployeesCollection } from '../shared/deployedEmployees';
import type { DirectoryEmployee, Offer } from '../shared/domain';
import { documentModules, jioFiberRetainerRole, type ModuleInput, type ModuleRecord } from '../shared/modules';
import type { StaffPortalRole } from '../shared/staffAccess';
import { isLocalDemo, type Env } from './environment';
import { isRoutine } from './auditPolicy';

/**
 * Records live in Cloudflare D1 (see migrations/0001_init.sql). Each is a validated JSON snapshot plus a few indexed columns.
 * Writes are all-or-nothing, and an update only succeeds if nobody changed the record since it was read (the "rev" check).
 */
type Stored<T> = { data: T; updateTime: string };
export type Write = { collection: string; id: string; data: object; updateTime?: string; remove?: true };
export class WriteConflict extends Error {}
export const auditCollection = 'portalAudit';
export type AuditEntry = { actor: string; action: string; recordId: string; at: string; detail?: string };
type AuditRow = { id: number; at: string; actor: string; action: string; record_id: string; detail: string | null };

export type Field = 'archiveOwner' | 'projectScope' | 'workflowState' | 'attendanceOwner' | 'employeeOwner' | 'period' | 'previousProject';
const column: Record<Field, string> = {
  archiveOwner: 'archive_owner', projectScope: 'project_scope', workflowState: 'workflow_state', attendanceOwner: 'attendance_owner',
  employeeOwner: 'employee_owner', period: 'period', previousProject: 'previous_project',
};
const PAGE = 50;
const ALL_LIMIT = 5000;

type Row = { snapshot: string; rev: number };
const parse = <T>(row: Row) => JSON.parse(row.snapshot) as T;
const marks = (count: number) => Array.from({ length: count }, () => '?').join(',');

/** The searchable copies of a record's fields. */
export function indexed(collection: string, data: object) {
  const record = data as Partial<Offer & ModuleRecord> & { employeeId?: string; previousProjectId?: string | null; input?: { date?: string; period?: string; employeeId?: string } };
  return {
    sortAt: String((collection === 'portalProfileCorrections' ? record.createdAt : undefined) ?? record.issuedAt ?? record.updatedAt ?? record.createdAt ?? (record as { assignedAt?: string }).assignedAt ?? (record as { changedAt?: string }).changedAt ?? new Date().toISOString()),
    workflowState: record.state ?? null,
    projectScope: record.projectId ?? null,
    archiveOwner: record.state === 'issued' && record.employee?.id ? record.employee.id : null,
    employeeOwner: ['portalEmployment', 'portalAssignments', 'portalEmployeeLeave', 'portalProfileCorrections'].includes(collection) ? record.employeeId ?? null : null,
    attendanceOwner: collection === 'portal_attendance' ? record.input?.employeeId ?? null : null,
    period: collection === 'portal_payslips' ? record.input?.period ?? null : null,
    previousProject: collection === 'portalAssignments' ? record.previousProjectId ?? null : null,
    recordDate: record.input?.date ?? null,
  };
}

/** Matches a typed phrase against the name, code and title shown for a record. Wildcards typed by the user are taken literally. */
function searchClause(phrase?: string | null, collection?: string, includeEmployeeDetails = false) {
  const text = (phrase ?? '').trim().toLowerCase();
  if (text.length < 2) return { sql: '', values: [] as unknown[] };
  const part = (path: string) => `coalesce(json_extract(snapshot,'${path}'),'')`;
  const fields = ['$.title', '$.name', '$.code', '$.employee.name', '$.employee.code'];
  if (collection === 'portal_political-survey-telecaller') fields.push('$.input.reference', '$.input.position');
  if (collection === 'portal_field-survey') fields.push('$.input.reference', '$.input.area', '$.input.position');
  if (collection === 'portal_agreements') fields.push('$.input.particulars.code', '$.input.particulars.address', '$.input.customDesignation', '$.input.position');
  if (collection === 'portal_attendance') fields.push('$.attendanceEmployee.code');
  if (collection === deployedEmployeesCollection) fields.push('$.phone', '$.department', '$.location', '$.compensationModel');
  if (includeEmployeeDetails) fields.push('$.project', '$.manager');
  const haystack = fields.map(part).join("||' '||");
  return { sql: ` AND lower(${haystack}) LIKE ? ESCAPE '\\'`, values: [`%${text.replace(/[\\%_]/g, match => '\\' + match)}%`] };
}

export function database(env: Env) {
  const db = env.DB;
  const run = <T>(sql: string, ...values: unknown[]) => db.prepare(sql).bind(...values).all<T>().then(result => result.results);

  // The local workflow test issues real test PDFs for "Sample <suffix>" under "MSME program <suffix>".
  // Keep those fixtures available to the test and out of the Agreements register.
  const agreementRegisterFilter = (collection: string) => collection === 'portal_agreements' && isLocalDemo(env)
    ? ` AND NOT (
      COALESCE(substr(json_extract(snapshot, '$.input.employeeId'), 1, 5), '') = 'TEST-'
      AND length(json_extract(snapshot, '$.input.employeeId')) = 13
      AND trim(substr(json_extract(snapshot, '$.input.employeeId'), 6), '0123456789ABCDEF') = ''
      AND COALESCE(json_extract(snapshot, '$.title'), '') = 'Sample ' || lower(substr(json_extract(snapshot, '$.input.employeeId'), 6))
      AND COALESCE(json_extract(snapshot, '$.projectTitle'), '') = 'MSME program ' || lower(substr(json_extract(snapshot, '$.input.employeeId'), 6))
      AND COALESCE(json_extract(snapshot, '$.input.position'), '') = 'Operation Head (Government Projects)'
    )` : '';

  async function get<T>(collection: string, id: string): Promise<Stored<T> | null> {
    const [row] = await run<Row>('SELECT snapshot, rev FROM records WHERE collection = ? AND id = ?', collection, id);
    return row ? { data: parse<T>(row), updateTime: String(row.rev) } : null;
  }

  /** Newest first, 50 at a time. The cursor is opaque to callers. */
  const projectRegisterFilter = (collection: string, includeArchived = false) => collection === 'portal_projects'
    ? `${includeArchived ? '' : " AND COALESCE(workflow_state, 'active') != 'inactive'"}${isLocalDemo(env) ? ` AND NOT (
      COALESCE(json_extract(snapshot, '$.input.client'), '') = 'Sample client'
      AND COALESCE(json_extract(snapshot, '$.input.manager'), '') = 'Sample manager'
      AND COALESCE(substr(json_extract(snapshot, '$.title'), 1, 15), '') = 'Merchant pilot '
      AND length(json_extract(snapshot, '$.title')) = 23
      AND trim(substr(json_extract(snapshot, '$.title'), 16), '0123456789abcdef') = ''
    )` : ''}` : '';

  const employeeDemoFilter = (collection: string) => collection === 'portalEmployees' && isLocalDemo(env)
    ? " AND COALESCE(json_extract(snapshot, '$.localDemoArchived'), 0) = 0" : '';

  const offerDemoFilter = (collection: string) => collection === 'portalOffers' && isLocalDemo(env)
    ? ` AND NOT (
      COALESCE(json_extract(snapshot, '$.employee.code'), '') || ':' ||
      COALESCE(json_extract(snapshot, '$.employee.name'), '') IN (
        'DEMO-001:Amina Dar', 'MR-20260:Mirror Test', 'BULK-010:Bulk Person 10'
      )
    )` : '';

  const experienceDemoFilter = (collection: string) => collection === 'portal_experience' && isLocalDemo(env)
    ? ` AND id != '5637aa52-35ea-43d2-913c-c3ce20b289cf'
      AND NOT (
        COALESCE(json_extract(snapshot, '$.employee.code'), '') LIKE 'TEST-%'
        AND COALESCE(json_extract(snapshot, '$.employee.name'), '') = 'Sample ' || lower(substr(json_extract(snapshot, '$.employee.code'), 6))
      )` : '';

  const payslipDemoFilter = (collection: string) => collection === 'portal_payslips' && isLocalDemo(env)
    ? ` AND NOT (
      (COALESCE(json_extract(snapshot, '$.employee.code'), '') LIKE 'TEST-%'
      AND COALESCE(json_extract(snapshot, '$.employee.name'), '') = 'Sample ' || lower(substr(json_extract(snapshot, '$.employee.code'), 6)))
      OR (COALESCE(json_extract(snapshot, '$.employee.code'), '') LIKE 'BULK-%'
      AND COALESCE(json_extract(snapshot, '$.employee.name'), '') LIKE 'Bulk Person %')
    )` : '';

  const performanceDemoFilter = (collection: string) => collection === 'portal_performance' && isLocalDemo(env)
    ? ` AND NOT (
      COALESCE(json_extract(snapshot, '$.input.employeeId'), '') LIKE 'TEST-%'
      AND COALESCE(json_extract(snapshot, '$.title'), '') = 'Sample ' || lower(substr(json_extract(snapshot, '$.input.employeeId'), 6))
    )` : '';

  const voidedCondition = (voided: boolean) => "json_extract(snapshot, '$.voidedAt') IS " + (voided ? 'NOT NULL' : 'NULL');

  const documentHistoryCondition = (history: boolean) => (history ? '' : 'NOT ') + `(
    COALESCE(json_extract(snapshot, '$.voidedAt'), '') <> ''
    OR COALESCE(json_extract(snapshot, '$.supersededAt'), '') <> ''
    OR COALESCE(json_extract(snapshot, '$.replacementId'), '') <> ''
  )`;

  // Only profiles without fixed monthly pay need an archive lookup. The archive owner index
  // limits the lookup to each employee's issued records.
  const employeeEngagementPay = `CASE WHEN json_extract(records.snapshot, '$.compensation.model') = 'fixed'
    AND COALESCE(json_extract(records.snapshot, '$.compensation.base'), 0)
      + COALESCE(json_extract(records.snapshot, '$.compensation.housing'), 0)
      + COALESCE(json_extract(records.snapshot, '$.compensation.allowances'), 0) = 0
    THEN (
      SELECT json_object(
        'model', CASE
          WHEN document.collection = 'portal_agreements' THEN 'target-linked'
          WHEN document.collection = 'portal_political-survey-telecaller' THEN 'monthly-salary'
          ELSE CASE json_extract(document.snapshot, '$.input.paymentBasis')
            WHEN 'Fixed Stipend' THEN 'stipend' WHEN 'Monthly Salary' THEN 'monthly-salary'
            WHEN 'Daily Rate' THEN 'daily-rate' WHEN 'Per Survey' THEN 'per-survey' END
        END,
        'amount', CASE WHEN document.collection = 'portal_agreements' THEN json_extract(document.snapshot, '$.input.monthlyBase')
          ELSE json_extract(document.snapshot, '$.input.stipend') END,
        'target', json_extract(document.snapshot, '$.input.monthlyActivationTarget')
      )
      FROM records AS document
      WHERE document.collection IN (SELECT value FROM json_each(?))
        AND document.archive_owner = records.id AND document.workflow_state = 'issued'
        AND COALESCE(json_extract(document.snapshot, '$.voidedAt'), '') = ''
        AND COALESCE(json_extract(document.snapshot, '$.supersededAt'), '') = ''
        AND COALESCE(json_extract(document.snapshot, '$.localReference'), 0) = 0
        AND ((document.collection = 'portal_agreements' AND json_extract(document.snapshot, '$.input.position') = ?
          AND json_extract(document.snapshot, '$.input.monthlyBase') > 0)
          OR (document.collection = 'portal_field-survey' AND json_extract(document.snapshot, '$.input.stipend') > 0
            AND json_extract(document.snapshot, '$.input.paymentBasis') IN ('Fixed Stipend', 'Monthly Salary', 'Daily Rate', 'Per Survey'))
          OR (document.collection = 'portal_political-survey-telecaller' AND json_extract(document.snapshot, '$.input.stipend') > 0))
      ORDER BY document.sort_at DESC, document.id DESC LIMIT 1
    ) ELSE NULL END`;

  async function list<T>(collection: string, cursor: string | null = null, options: { state?: string; position?: string; excludePosition?: string; salaryOffersOnly?: boolean; size?: number; staffRoles?: readonly StaffPortalRole[]; search?: string | null; voided?: boolean; documentHistory?: boolean; employeeFilters?: { model: string | null; status: string | null; payCollections?: string[] } } = {}) {
    const size = options.size ?? PAGE;
    const [at, after] = cursor ? cursor.split('|') : [];
    const state = options.state ? ' AND workflow_state = ?' : '';
    const keyset = cursor && at !== undefined && after !== undefined ? ' AND (sort_at < ? OR (sort_at = ? AND id < ?))' : '';
    const match = searchClause(options.search, collection, options.employeeFilters !== undefined);
    const position = options.position ? " AND json_extract(snapshot, '$.input.position') = ?" : '';
    const excludePosition = options.excludePosition ? " AND json_extract(snapshot, '$.input.position') IS NOT ?" : '';
    const staffRoles = options.staffRoles?.length
      ? ` AND json_extract(snapshot, '$.role') IN (${options.staffRoles.map(() => '?').join(', ')})` : '';
    const voidedFilter = options.voided === undefined ? '' : ' AND ' + voidedCondition(options.voided);
    const salaryOffers = options.salaryOffersOnly
      ? " AND json_extract(snapshot, '$.engagement') IS NULL AND json_extract(snapshot, '$.employee.compensation.model') IN ('fixed', 'target')" : '';
    const historyFilter = options.documentHistory === undefined ? '' : ' AND ' + documentHistoryCondition(options.documentHistory);
    const { model, status, payCollections } = options.employeeFilters ?? {};
    const payProjection = payCollections?.length ? `, COALESCE(json_extract(snapshot, '$.manualEngagementPay'), ${employeeEngagementPay}) AS engagement_pay` : '';
    const fixedModel = "json_extract(snapshot, '$.compensation.model')";
    const payModel = `COALESCE(${payProjection ? "json_extract(engagement_pay, '$.model')" : "json_extract(snapshot, '$.manualEngagementPay.model')"}, ${fixedModel})`;
    const employeeFilter = (model ? ' AND ' + payModel + ' = ?' : '')
      + (status ? " AND json_extract(snapshot, '$.status') = ?" : '');
    const values: unknown[] = [...(payProjection ? [JSON.stringify(payCollections), jioFiberRetainerRole] : []), collection, ...(options.state ? [options.state] : []), ...(keyset ? [at, at, after] : []), ...match.values, ...(options.position ? [options.position] : []), ...(options.excludePosition ? [options.excludePosition] : []), ...(options.staffRoles ?? []), ...(model ? [model] : []), ...(status ? [status] : []), size + 1];
    const rows = await run<Row & { sort_at: string; id: string; engagement_pay?: string | null }>(
      `SELECT snapshot, rev, sort_at, id${payProjection} FROM records WHERE collection = ?${state}${keyset}${match.sql}${position}${excludePosition}${staffRoles}${voidedFilter}${historyFilter}${salaryOffers}${employeeFilter}${employeeDemoFilter(collection)}${offerDemoFilter(collection)}${experienceDemoFilter(collection)}${payslipDemoFilter(collection)}${performanceDemoFilter(collection)}${agreementRegisterFilter(collection)}${projectRegisterFilter(collection)} ORDER BY sort_at DESC, id DESC LIMIT ?`, ...values);
    const page = rows.slice(0, size);
    const last = page.at(-1);
    return {
      items: page.map(row => {
        const item = parse<T>(row);
        return row.engagement_pay ? { ...item, engagementPay: JSON.parse(row.engagement_pay) as DirectoryEmployee['engagementPay'] } : item;
      }),
      next: rows.length > size && last ? `${last.sort_at}|${last.id}` : null,
    };
  }

  /** Full-fidelity export page: each record with its id and ordering time, which cannot be rebuilt from the record alone. */
  async function dump(collection: string, cursor: string | null = null, size = 200, state?: string) {
    if (collection === auditCollection) return dumpAudit(cursor, size);
    const [at, after] = cursor ? cursor.split('|') : [];
    const keyset = cursor && at !== undefined && after !== undefined ? ' AND (sort_at < ? OR (sort_at = ? AND id < ?))' : '';
    const stateFilter = state ? ' AND workflow_state = ?' : '';
    const rows = await run<Row & { sort_at: string; id: string }>(
      `SELECT snapshot, rev, sort_at, id FROM records WHERE collection = ?${stateFilter}${keyset} ORDER BY sort_at DESC, id DESC LIMIT ?`,
      collection, ...(state ? [state] : []), ...(keyset ? [at, at, after] : []), size + 1);
    const page = rows.slice(0, size);
    const last = page.at(-1);
    return { items: page.map(row => ({ id: row.id, sortAt: row.sort_at, data: parse<object>(row) })), next: rows.length > size && last ? `${last.sort_at}|${last.id}` : null };
  }

  async function backupSnapshot(collections: readonly string[]) {
    // One SQLite statement gives records and activity entries the same read snapshot.
    const maxBytes = 12 * 1024 * 1024;
    const rows = await run<{ collection: string; id: string; sort_at: string; snapshot: string; total_bytes: number }>(
      `WITH backup AS (
        SELECT collection, id, sort_at, snapshot FROM records WHERE collection IN (${marks(collections.length)})
        UNION ALL
        SELECT 'portalAudit', CAST(id AS TEXT), at,
          json_object('at', at, 'actor', actor, 'action', action, 'recordId', record_id, 'detail', detail)
        FROM audit_log
      ), sized AS (
        SELECT *, SUM(length(CAST(snapshot AS BLOB)) + length(id) + length(sort_at) + 128) OVER () AS total_bytes FROM backup
      )
      SELECT collection, id, sort_at, CASE WHEN total_bytes <= ? THEN snapshot ELSE '' END AS snapshot, total_bytes
      FROM sized WHERE total_bytes <= ? OR (collection, id) = (SELECT collection, id FROM backup LIMIT 1)`,
      ...collections, maxBytes, maxBytes);
    if (rows.length && !rows[0].snapshot) return null;
    const result: Record<string, { id: string; sortAt: string; data: object }[]> =
      Object.fromEntries(collections.map(collection => [collection, []]));
    for (const row of rows) result[row.collection].push({ id: row.id, sortAt: row.sort_at, data: JSON.parse(row.snapshot) });
    return result;
  }

  /** Row counts per collection, for the system panel. */
  async function counts() {
    const [rows, audit] = await Promise.all([
      run<{ collection: string; total: number }>('SELECT collection, COUNT(*) AS total FROM records GROUP BY collection ORDER BY collection'),
      run<{ total: number }>('SELECT COUNT(*) AS total FROM audit_log'),
    ]);
    return [...rows, { collection: auditCollection, total: Number(audit[0]?.total ?? 0) }].sort((a, b) => a.collection.localeCompare(b.collection));
  }
  async function ping() { await run('SELECT 1'); }

  /** Every record in a small collection (people, projects). Capped so one request can never scan without limit. */
  async function all<T>(collection: string) {
    return (await run<Row>('SELECT snapshot, rev FROM records WHERE collection = ? ORDER BY sort_at DESC, id DESC LIMIT ?', collection, ALL_LIMIT)).map(row => parse<T>(row));
  }

  /** Employee dropdown entries without parsing every full snapshot, so large teams stay inside the free CPU limit. */
  async function employeeChoices(collection: string, details?: 'experience' | 'payslips' | 'performance' | 'attendance' | 'offers') {
    const offerEligible = details === 'offers' ? " AND json_extract(snapshot, '$.status') = 'Active'" : '';
    const rows = await run<{ id: string; name: string; code: string; projectId: string | null; model: string; title?: string; joiningDate?: string; project?: string; compensation?: string; manager?: string }>(
      `SELECT id, json_extract(snapshot,'$.name') AS name, json_extract(snapshot,'$.code') AS code, json_extract(snapshot,'$.projectId') AS projectId, json_extract(snapshot,'$.compensation.model') AS model${details === 'experience' ? ", json_extract(snapshot,'$.title') AS title, json_extract(snapshot,'$.joiningDate') AS joiningDate, json_extract(snapshot,'$.project') AS project" : details === 'payslips' ? ", json_extract(snapshot,'$.compensation') AS compensation" : (details === 'performance' || details === 'attendance') ? ", json_extract(snapshot,'$.manager') AS manager" : ''} FROM records WHERE collection = ?${employeeDemoFilter(collection)}${offerEligible} ORDER BY name LIMIT ?`, collection, ALL_LIMIT);
    return rows.map(row => ({ id: row.id, label: `${row.name} · ${row.code}`, projectId: row.projectId ?? undefined, model: row.model, ...(details === 'experience' ? { title: row.title, joiningDate: row.joiningDate, project: row.project } : {}),
      ...((details === 'performance' || details === 'attendance') ? { manager: row.manager } : {}),
      ...(row.compensation ? { compensation: JSON.parse(row.compensation) } : {}) }));
  }

  async function query<T>(collection: string, field: Field, values: string[]) {
    if (!values.length) return [];
    const result: T[] = [];
    for (let offset = 0; offset < values.length; offset += 50) {
      const batch = values.slice(offset, offset + 50);
      const rows = await run<Row>(`SELECT snapshot, rev FROM records WHERE collection = ? AND ${column[field]} IN (${marks(batch.length)}) ORDER BY sort_at DESC, id DESC`, collection, ...batch);
      result.push(...rows.map(row => parse<T>(row)));
    }
    return result;
  }

  /** Register search by state, project and date range, done by the database instead of in memory. */
  async function find<T>(collection: string, filter: { voided?: boolean; documentHistory?: boolean; states?: string[]; position?: string; excludePosition?: string; project?: string | null; from?: string | null; to?: string | null; search?: string | null; attendance?: string | null; workLocation?: string | null; closed?: boolean; leaveDate?: string; leaveMonth?: string; limit?: number }) {
    const where = ['collection = ?'];
    const values: unknown[] = [collection];
    if (filter.states?.length) { where.push(`workflow_state IN (${marks(filter.states.length)})`); values.push(...filter.states); }
    if (filter.voided !== undefined) where.push(voidedCondition(filter.voided));
    if (filter.documentHistory !== undefined) where.push(documentHistoryCondition(filter.documentHistory));
    if (filter.project) { where.push('project_scope = ?'); values.push(filter.project); }
    if (filter.from) { where.push('record_date >= ?'); values.push(filter.from); }
    if (filter.to) { where.push('record_date <= ?'); values.push(filter.to); }
    if (filter.position) { where.push("json_extract(snapshot, '$.input.position') = ?"); values.push(filter.position); }
    if (filter.excludePosition) { where.push("json_extract(snapshot, '$.input.position') IS NOT ?"); values.push(filter.excludePosition); }
    if (filter.attendance) { where.push("json_extract(snapshot, '$.input.attendance') = ?"); values.push(filter.attendance); }
    if (filter.workLocation) { where.push("json_extract(snapshot, '$.input.workLocation') = ?"); values.push(filter.workLocation); }
    if (filter.closed) where.push("COALESCE(json_extract(snapshot, '$.attendanceClockOpen'), 0) = 0");
    if (filter.leaveDate) { where.push("json_extract(snapshot, '$.date') = ?"); values.push(filter.leaveDate); }
    if (filter.leaveMonth) { where.push("substr(json_extract(snapshot, '$.date'), 1, 7) = ?"); values.push(filter.leaveMonth); }
    const match = searchClause(filter.search, collection);
    return (await run<Row>(`SELECT snapshot, rev FROM records WHERE ${where.join(' AND ')}${match.sql}${performanceDemoFilter(collection)}${agreementRegisterFilter(collection)}${projectRegisterFilter(collection, Boolean(filter.states?.includes('inactive')))} ORDER BY sort_at DESC, id DESC LIMIT ?`, ...values, ...match.values, filter.limit ?? ALL_LIMIT)).map(row => parse<T>(row));
  }

  async function todayOperations(date: string, projectIds: string[] | null, territories: string[] | undefined, attendance: boolean, reports: boolean) {
    if (projectIds?.length === 0 || territories?.length === 0) {
      return { checkedIn: 0, openShifts: 0, people: [], activations: 0, visits: 0 };
    }
    const scope = projectIds ? ' AND project_scope IN (SELECT value FROM json_each(?))' +
      (territories ? " AND (json_extract(snapshot, '$.territory') IS NULL OR json_extract(snapshot, '$.territory') IN (SELECT value FROM json_each(?)))" : '') : '';
    const scopeValues = projectIds ? [JSON.stringify(projectIds), ...(territories ? [JSON.stringify(territories)] : [])] : [];
    const checkedIn = "record_date = ? AND json_extract(snapshot, '$.input.checkIn') IS NOT NULL AND json_extract(snapshot, '$.input.attendance') IN ('Present','Late','Half Day')";
    const open = "json_extract(snapshot, '$.attendanceClockOpen') = 1";
    const [attendanceCounts, people, reportCounts] = await Promise.all([
      attendance ? run<{ checkedIn: number; openShifts: number }>(
        `SELECT
         (SELECT COUNT(*) FROM records WHERE collection = 'portal_attendance' AND ${checkedIn}${scope}) AS checkedIn,
         (SELECT COUNT(*) FROM records WHERE collection = 'portal_attendance' AND ${open}${scope}) AS openShifts`,
        date, ...scopeValues, ...scopeValues) : [],
      attendance ? run<{ name: string; time: string; date: string; project: string }>(
        `SELECT json_extract(snapshot, '$.title') AS name, json_extract(snapshot, '$.input.checkIn') AS time,
         record_date AS date, json_extract(snapshot, '$.projectTitle') AS project
         FROM records WHERE collection = 'portal_attendance' AND ${open}${scope} ORDER BY record_date DESC, time DESC, id LIMIT 4`, ...scopeValues) : [],
      reports ? run<{ activations: number; visits: number }>(
        `SELECT COALESCE(SUM(CASE WHEN json_extract(snapshot, '$.input.activity') = 'JioFiber activations' THEN json_extract(snapshot, '$.input.completed') END), 0) AS activations,
         COALESCE(SUM(CASE WHEN json_extract(snapshot, '$.input.activity') = 'GPay merchant revisits' THEN json_extract(snapshot, '$.input.completed') END), 0) AS visits
         FROM records WHERE collection = 'portal_reports' AND record_date = ?${scope}`, date, ...scopeValues) : [],
    ]);
    return { ...(attendanceCounts[0] ?? { checkedIn: 0, openShifts: 0 }), ...(reportCounts[0] ?? { activations: 0, visits: 0 }), people };
  }

  async function total(collection: string) {
    const [row] = await run<{ total: number }>('SELECT COUNT(*) AS total FROM records WHERE collection = ?', collection);
    return Number(row?.total ?? 0);
  }

  async function issuedSince(collections: string[], since: string) {
    if (!collections.length) return 0;
    const [row] = await run<{ total: number }>(
      `SELECT COUNT(*) AS total FROM records WHERE collection IN (${marks(collections.length)}) AND workflow_state = 'issued' AND sort_at >= ?`,
      ...collections, since);
    return Number(row?.total ?? 0);
  }

  async function countByState(collection: string, states: string[], position?: string, excludePosition?: string, activity?: ModuleInput<'reports'>['activity']) {
    const included = position ? " AND json_extract(snapshot, '$.input.position') = ?" : '';
    const excluded = excludePosition ? " AND json_extract(snapshot, '$.input.position') IS NOT ?" : '';
    const reportActivity = activity ? " AND json_extract(snapshot, '$.input.activity') = ?" : '';
    const [row] = await run<{ total: number }>(
      `SELECT COUNT(*) AS total FROM records WHERE collection = ? AND workflow_state IN (${marks(states.length)})${included}${excluded}${reportActivity}`,
      collection, ...states, ...(position ? [position] : []), ...(excludePosition ? [excludePosition] : []), ...(activity ? [activity] : []));
    return Number(row?.total ?? 0);
  }

  /** Read just the visible rows and fields needed for a recent-document entry. */
  async function recentIssued(collections: string[], limit: number) {
    const rows = await Promise.all(collections.map(collection => run<{
      id: string; module: 'offers' | ModuleRecord['module']; title: string; issuedAt: string | null;
    }>(`SELECT id, COALESCE(json_extract(snapshot, '$.module'), 'offers') AS module,
        COALESCE(json_extract(snapshot, '$.title'), json_extract(snapshot, '$.employee.name')) AS title,
        json_extract(snapshot, '$.issuedAt') AS issuedAt
      FROM records WHERE collection = ? AND workflow_state = 'issued'
        AND COALESCE(json_extract(snapshot, '$.voidedAt'), '') = ''
        AND COALESCE(json_extract(snapshot, '$.supersededAt'), '') = ''
      ORDER BY sort_at DESC, id DESC LIMIT ?`, collection, limit)));
    return rows.flat().sort((a, b) => (b.issuedAt ?? '').localeCompare(a.issuedAt ?? '')).slice(0, limit);
  }

  async function issuedDocuments(employeeId: string) {
    const [offers, ...documents] = await Promise.all([
      query<Offer>('portalOffers', 'archiveOwner', [employeeId]),
      ...documentModules.map(module => query<ModuleRecord>('portal_' + module, 'archiveOwner', [employeeId])),
    ]);
    return {
      items: offers.sort((a, b) => (b.issuedAt ?? '').localeCompare(a.issuedAt ?? '')),
      documents: documents.flat().sort((a, b) => (b.issuedAt ?? '').localeCompare(a.issuedAt ?? '')),
    };
  }

  /**
   * Saves several records together, or none. A write without an updateTime creates a new record and fails if it exists;
   * a write with one updates only if the record is still at that revision. Either failure raises WriteConflict.
   */
  async function commit(writes: Write[], guard?: D1PreparedStatement, after: D1PreparedStatement[] = []) {
    const statements = writes.flatMap(({ collection, id, data, updateTime, remove }) => {
      if (collection === auditCollection && !remove) {
        // Activity log entries go to their own small table, in the same all-or-nothing save as the change they describe.
        const entry = data as AuditEntry;
        if (isRoutine(entry.action)) return [];
        return [db.prepare('INSERT INTO audit_log (at, actor, action, record_id, detail) VALUES (?, ?, ?, ?, ?)')
          .bind(entry.at, entry.actor, entry.action, entry.recordId, entry.detail ?? null)];
      }
      if (remove) {
        // A removal only succeeds if nobody changed the record since it was read; otherwise the whole batch is rolled back.
        return [
          db.prepare('DELETE FROM records WHERE collection = ? AND id = ? AND rev = ?').bind(collection, id, Number(updateTime)),
          db.prepare("SELECT CASE WHEN changes() = 0 THEN json('write-conflict') ELSE 1 END"),
        ];
      }
      const copy = indexed(collection, data);
      const fields = [JSON.stringify(data), copy.sortAt, copy.workflowState, copy.projectScope, copy.archiveOwner, copy.employeeOwner,
        copy.attendanceOwner, copy.period, copy.previousProject, copy.recordDate];
      if (updateTime === undefined) {
        return [db.prepare(`INSERT INTO records (snapshot, sort_at, workflow_state, project_scope, archive_owner, employee_owner, attendance_owner, period, previous_project, record_date, collection, id)
          VALUES (${marks(12)})`).bind(...fields, collection, id)];
      }
      return [
        db.prepare(`UPDATE records SET snapshot = ?, sort_at = ?, workflow_state = ?, project_scope = ?, archive_owner = ?, employee_owner = ?,
          attendance_owner = ?, period = ?, previous_project = ?, record_date = ?, rev = rev + 1 WHERE collection = ? AND id = ? AND rev = ?`)
          .bind(...fields, collection, id, Number(updateTime)),
        // Nothing changed means the record moved on (or is gone): this deliberately errors so the whole batch is rolled back.
        db.prepare("SELECT CASE WHEN changes() = 0 THEN json('write-conflict') ELSE 1 END"),
      ];
    });
    try {
      await db.batch([...(guard ? [guard] : []), ...statements, ...after]);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (/UNIQUE|PRIMARY KEY|malformed JSON/i.test(message)) throw new WriteConflict();
      throw new Error('Could not save the records.');
    }
  }

  /** A raw statement for callers that need to delete in bulk inside the same all-or-nothing save. */
  const statement = (sql: string, ...values: unknown[]) => db.prepare(sql).bind(...values);

  async function firstAvailableNumber(source: string, prefix: string, ...values: string[]) {
    const offset = prefix.length + 1;
    const result = await statement(`WITH occupied AS MATERIALIZED (
      SELECT DISTINCT CAST(substr(upper(value), ?) AS INTEGER) AS number
      FROM (${source})
      WHERE upper(value) LIKE ? AND length(value) BETWEEN ? AND ?
        AND substr(value, ?) NOT GLOB '*[^0-9]*'
    )
    SELECT MIN(candidate) AS number
    FROM (SELECT 1 AS candidate UNION ALL SELECT number + 1 FROM occupied WHERE number > 0)
    WHERE candidate NOT IN (SELECT number FROM occupied)`,
    offset, ...values, prefix + '%', offset, prefix.length + 12, offset).first<{ number: number }>();
    return result?.number ?? 1;
  }

  const employeeCollections = ['portalOffers', 'portal_agreements', 'portal_payslips', 'portal_experience', 'portal_field-survey', 'portal_political-survey-telecaller', 'portal_performance', 'portal_attendance', 'portal_reports'];
  const employeeMatch = `(collection IN (${marks(employeeCollections.length)}) AND (json_extract(snapshot, '$.employee.id') = ? OR json_extract(snapshot, '$.input.employeeId') = ?))
    OR (collection IN ('portalEmployment', 'portalAssignments', 'portalEmployeeLeave', 'portalProfileCorrections') AND employee_owner = ?)`;
  /** The statement that removes every record belonging to an employee, and the same records as a list (so their PDFs can be removed too). */
  const employeeScope = (employeeId: string) => ({ sql: employeeMatch, values: [...employeeCollections, employeeId, employeeId, employeeId] });
  async function employeeLinks(employeeId: string) {
    const scope = employeeScope(employeeId);
    return run<{ collection: string; id: string; objectKey: string | null; period: string | null; voidedAt: string | null; replacesId: string | null }>(
      `SELECT collection, id, json_extract(snapshot, '$.objectKey') AS objectKey, json_extract(snapshot, '$.input.period') AS period,
        json_extract(snapshot, '$.voidedAt') AS voidedAt, json_extract(snapshot, '$.replacesId') AS replacesId FROM records WHERE ${scope.sql}`, ...scope.values);
  }
  const removeEmployeeLinks = (employeeId: string) => { const scope = employeeScope(employeeId); return statement(`DELETE FROM records WHERE ${scope.sql}`, ...scope.values); };

  const noMatches = (query: string, ...values: unknown[]) =>
    statement(`SELECT CASE WHEN EXISTS (${query}) THEN json('write-conflict') ELSE 1 END`, ...values);

  function guardEmployeeDeletion(employeeId: string, periods: string[], pdfKeys: string[]) {
    const scope = employeeScope(employeeId);
    // Catch documents that started issuing or acquired a PDF since the deletion read the employee's records.
    return noMatches(`SELECT 1 FROM records WHERE (${scope.sql}) AND (
      workflow_state = 'issuing'
      OR (json_extract(snapshot, '$.objectKey') IS NOT NULL
        AND json_extract(snapshot, '$.objectKey') NOT IN (SELECT value FROM json_each(?)))
      OR (collection = 'portal_payslips'
        AND json_extract(snapshot, '$.voidedAt') IS NULL AND json_extract(snapshot, '$.replacesId') IS NULL
        AND json_extract(snapshot, '$.input.period') NOT IN (SELECT value FROM json_each(?)))
    )`, ...scope.values, JSON.stringify(pdfKeys), JSON.stringify(periods));
  }

  const projectEmployees = "collection = 'portalEmployees' AND json_extract(snapshot, '$.projectId') = ?";
  const projectAccounts = "collection = 'portalStaff' AND EXISTS (SELECT 1 FROM json_each(snapshot, '$.projectIds') WHERE value = ?)";
  const projectHistory = `collection NOT IN ('portal_projects', 'portal_government', 'portalEmployees', 'portalStaff')
    AND (project_scope = ? OR previous_project = ? OR json_extract(snapshot, '$.input.projectId') = ?
      OR json_extract(snapshot, '$.employee.projectId') = ? OR json_extract(snapshot, '$.before.projectId') = ?
      OR json_extract(snapshot, '$.after.projectId') = ?)`;

  const projectHistoryValues = (projectId: string) => Array<string>(6).fill(projectId);

  /** Current assignments and historical records can both depend on a project. */
  async function projectUsage(projectId: string) {
    const counts = await Promise.all([
      run<{ total: number }>(`SELECT COUNT(*) AS total FROM records WHERE ${projectEmployees}`, projectId),
      run<{ total: number }>(`SELECT COUNT(*) AS total FROM records WHERE ${projectAccounts}`, projectId),
      run<{ total: number }>(`SELECT COUNT(*) AS total FROM records WHERE ${projectHistory}`, ...projectHistoryValues(projectId)),
    ]);
    const [employees, accounts, history] = counts.map(rows => Number(rows[0]?.total ?? 0));
    return { employees, accounts, history };
  }

  const guardProjectDeletion = (projectId: string) => noMatches(
    `SELECT 1 FROM records WHERE (${projectHistory}) OR (${projectEmployees}) OR (${projectAccounts})`,
    ...projectHistoryValues(projectId), projectId, projectId);

  const auditItem = (row: AuditRow) => ({ id: String(row.id), actor: row.actor, action: row.action, recordId: row.record_id, at: row.at, ...(row.detail ? { detail: row.detail } : {}) });

  /** The Activity log, newest first, 50 at a time. The cursor is the row number of the last entry seen. */
  async function auditPage(cursor: string | null = null, size = PAGE, since?: string) {
    const before = /^\d+$/.test(cursor ?? '') ? Number(cursor) : null;
    const where = [before === null ? '' : 'entry.id < ?', since ? 'entry.at >= ?' : ''].filter(Boolean);
    const rows = await run<AuditRow>(`
      SELECT entry.id, entry.at, COALESCE(json_extract(staff.snapshot, '$.displayName'), entry.actor) AS actor,
        entry.action, entry.record_id, entry.detail
      FROM audit_log AS entry LEFT JOIN records AS staff
        ON staff.collection = 'portalStaff' AND staff.id = entry.actor
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY entry.id DESC LIMIT ?`, ...(before === null ? [] : [before]), ...(since ? [since] : []), size + 1);
    const page = rows.slice(0, size);
    return { items: page.map(auditItem), next: rows.length > size && page.length ? String(page.at(-1)!.id) : null };
  }

  async function auditSummary(since?: string) {
    const [row] = await run<{ total: number; oldest: string | null }>(
      'SELECT COUNT(*) AS total, MIN(at) AS oldest FROM audit_log' + (since ? ' WHERE at >= ?' : ''), ...(since ? [since] : []));
    return { total: Number(row?.total ?? 0), oldest: row?.oldest ?? null };
  }

  /** Full-fidelity export of the Activity log in the same shape as every other collection, so backups and restores treat it alike. */
  async function dumpAudit(cursor: string | null, size: number) {
    const before = /^\d+$/.test(cursor ?? '') ? Number(cursor) : null;
    const rows = await run<AuditRow>(`SELECT id, at, actor, action, record_id, detail FROM audit_log${before === null ? '' : ' WHERE id < ?'} ORDER BY id DESC LIMIT ?`,
      ...(before === null ? [] : [before]), size + 1);
    const page = rows.slice(0, size);
    return { items: page.map(row => ({ id: String(row.id), sortAt: row.at, data: auditItem(row) as object })),
      next: rows.length > size && page.length ? String(page.at(-1)!.id) : null };
  }

  /** Deletes Activity log entries older than the given time, from the database for good. Returns how many went. */
  async function pruneAudit(before: string) {
    const result = await db.prepare('DELETE FROM audit_log WHERE at < ?').bind(before).run();
    return Number(result.meta.changes ?? 0);
  }

  return { firstAvailableNumber, auditPage, auditSummary, pruneAudit, statement, employeeLinks, removeEmployeeLinks, guardEmployeeDeletion, projectUsage, guardProjectDeletion, employeeChoices, todayOperations, total, issuedSince, get, list, all, query, find, countByState, recentIssued, issuedDocuments, commit, counts, ping, dump, backupSnapshot };
}
export type Database = ReturnType<typeof database>;
