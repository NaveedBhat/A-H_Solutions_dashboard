import { adminAttendanceMonthly, adminAttendanceToday } from './adminAttendance';
import { employeeUnpaidBreakMinutes, type EmployeeUnpaidBreak } from '../shared/employeePortal';
import type { OfficeClockWindow } from '../shared/officeClock';
import { isLocalDemo } from './environment';
import { heldSections } from './features';
import { z } from 'zod';
import { businessDate, identifier, offerActionSchema, type Employee, type ProjectAssignment, type Staff } from '../shared/domain';
import { allGovernmentProjectsId, allGovernmentProjectsLabel, governmentAgreementRole, jioFiberRetainerRole, pendingAgreementReference, agreementParticulars, agreementRoles, agreementTemplateCollection, designationTemplateSchema, calculatePay, payrollPeriod, attendanceStatuses, attendanceWorkLocations, attendanceElapsedMinutes, canCreateModule, canReadModule, isDocumentModule, isFieldLeader, isModule, milestoneSchema, moduleSchemas, type AttendanceWorkLocation, type DesignationTemplate, type ModuleInput, type ModuleKey, type ModuleRecord } from '../shared/modules';
import { fieldSurveySchema, isSurveyLetterModule, pendingSurveyReference, surveyReferencePrefix, type SurveyLetterModule } from '../shared/fieldSurvey';
import { officialPdf, readUpload } from './archive';
import { provisionFieldIdentity } from './credentials';
import { serverPdf, type Env } from './environment';
import { database, WriteConflict, type Database } from './database';
import { body, HttpError, json, noCache } from './http';
import { applyDocumentAction, modulePdf } from './moduleDocuments';
import { audit } from './offers';
import { payrollWrite } from './payrollRuns';
import { employeeCodeInUse, nextEmployeeCode } from './employees';
import { reviseDocument } from './documentVersions';

const collection = (key: ModuleKey) => 'portal_' + key;
const employeeCollection = 'portalEmployees';
const action = z.object({ action: z.enum(['accept', 'request-correction', 'reject-correction', 'deactivate', 'restore', 'reassign', 'update', 'save-milestone', 'archive-project', 'restore-project', 'remove-performance', 'remove-report', 'edit-report-count', 'remove-attendance', 'edit-attendance']), projectId: identifier.optional(), fields: z.unknown().optional() });

function ensure(condition: unknown, status: number, message: string): asserts condition {
  if (!condition) throw new HttpError(status, message);
}

async function projectById(db: Database, id: string) {
  const [standard, government] = await Promise.all([
    db.get<ModuleRecord<'projects'>>(collection('projects'), id),
    db.get<ModuleRecord<'government'>>(collection('government'), id),
  ]);
  return standard?.data ?? government?.data;
}

function inScope(staff: Staff, projectId: string | undefined, territory?: string) {
  return staff.role !== 'field' || Boolean(projectId && staff.projectIds.includes(projectId)
    && (staff.territories === undefined || (territory && staff.territories.includes(territory))));
}

export async function visibleProjects(db: Database, staff: Staff, held: readonly string[]) {
  const projects = await Promise.all(staff.projectIds.map(id => projectById(db, id)));
  return projects.filter(project => project && !held.includes(project.module) && inScope(staff, project.id, project.input.territory)).map(project => project!.id);
}

async function deterministicId(prefix: string, key: string) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)));
  return prefix + Array.from(hash.slice(0, 20), byte => byte.toString(16).padStart(2, '0')).join('');
}


async function payslipFields(db: Database, input: ModuleInput<'payslips'>, employee: Employee) {
  const attendanceIds: string[] = [];
  let details = input;
    if (details.attendanceSource === 'approved') {
      const daily = await db.query<ModuleRecord<'attendance'>>(collection('attendance'), 'attendanceOwner', [employee.id]);
      const approved = daily.filter(item => item.input.date.slice(0, 7) === details.period &&
        (item.state === 'accepted' || (item.state === 'correction' && item.correction?.previousState === 'accepted')));
      ensure(approved.length, 409, 'No approved attendance was found for this employee and pay period.');
      const presentHalfDays = approved.reduce((total, item) => {
        const status = item.input.attendance;
        return total + (status === 'Present' || status === 'Late' ? 2 : status === 'Half Day' ? 1 : 0);
      }, 0);
      ensure(presentHalfDays <= details.workDays * 2, 409, 'Approved presence exceeds the working days entered.');
      details = { ...details, presentHalfDays };
      attendanceIds.push(...approved.map(item => item.id));
    }
  return { input: details, attendanceIds, payroll: calculatePay(details, employee) };
}

function validateAgreement(details: ModuleInput<'agreements'>, project: NonNullable<Awaited<ReturnType<typeof projectById>>>) {
  ensure((details.position === 'Operation Head (Government Projects)') === (project.module === 'government'),
    400, 'Use the government agreement role for government projects.');
  if (details.position === 'Project Manager') ensure(details.baseline > 0, 400, 'Enter the project manager baseline.');
}

async function editedAgreementFields(db: Database, source: ModuleRecord<'agreements'>, fields: unknown, held: readonly string[], allowEmployeeSelection = false) {
  const input = moduleSchemas.agreements.parse(fields);
  ensure(allowEmployeeSelection || input.employeeId === source.input.employeeId, 400, 'The linked employee cannot change on this agreement.');
  if (input.projectId === allGovernmentProjectsId) {
    ensure(!held.includes('government'), 403, 'The selected project register is coming soon.');
    ensure(input.position === governmentAgreementRole, 400, 'Select a government agreement role.');
    return { input, title: input.particulars?.name ?? source.title, projectId: allGovernmentProjectsId, projectTitle: allGovernmentProjectsLabel, territory: undefined };
  }
  if (!input.projectId) return { input, title: input.particulars?.name ?? source.title,
    projectId: undefined, projectTitle: undefined, territory: undefined };
  const project = await projectById(db, input.projectId);
  ensure(project, 404, 'The selected project was not found.');
  ensure(!held.includes(project.module), 403, 'The selected project register is coming soon.');
  validateAgreement(input, project);
  return { input, title: input.particulars?.name ?? source.title,
    projectId: project.id, projectTitle: project.title, territory: project.input.territory };
}

const surveyReferenceCollections = [collection('field-survey'), collection('political-survey-telecaller')] as const;

async function nextSurveyReference(db: Database, module: SurveyLetterModule, year: string) {
  const prefix = surveyReferencePrefix(module, year);
  const next = await db.firstAvailableNumber(
    `SELECT json_extract(snapshot, '$.input.reference') AS value FROM records
     WHERE collection IN (?, ?) AND json_extract(snapshot, '$.supersededAt') IS NULL`,
    prefix, ...surveyReferenceCollections);
  return prefix + String(next).padStart(3, '0');
}

const occupiedSurveyReference = 'This reference number is already in use. Enter a different number.';

const surveyReferenceFilter = `collection IN (?, ?) AND upper(json_extract(snapshot, '$.input.reference')) = ?
  AND json_extract(snapshot, '$.supersededAt') IS NULL AND id <> ? AND id <> ?`;

function surveyReferenceMatch(reference: string, recordId: string, sourceId = '') {
  return [...surveyReferenceCollections, reference.toUpperCase(), recordId, sourceId] as const;
}

async function surveyReferenceInUse(db: Database, reference: string, recordId: string, sourceId?: string) {
  return Boolean(await db.statement(`SELECT 1 FROM records WHERE ${surveyReferenceFilter} LIMIT 1`,
    ...surveyReferenceMatch(reference, recordId, sourceId)).first());
}

function guardSurveyReference(db: Database, reference: string, recordId: string, sourceId?: string) {
  return db.statement(`SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM records WHERE ${surveyReferenceFilter})
    THEN 1 ELSE json('write-conflict') END`, ...surveyReferenceMatch(reference, recordId, sourceId));
}

async function saveSurveyReference(db: Database, staff: Staff, module: SurveyLetterModule, record: ModuleRecord<SurveyLetterModule>, revision?: string) {
  const automatic = record.input.reference === pendingSurveyReference;
  for (let attempt = 0; attempt < 5; attempt++) {
    const reference = automatic ? await nextSurveyReference(db, module, record.input.date.slice(0, 4)) : record.input.reference;
    const data = { ...record, input: { ...record.input, reference } };
    try {
      await db.commit([
        { collection: collection(module), id: record.id, updateTime: revision, data },
        audit(staff, revision ? 'edit-draft' : 'create-' + module, record.id),
      ], guardSurveyReference(db, reference, record.id, record.replacesId));
      return json(data, revision ? 200 : 201);
    } catch (failure) {
      if (!(failure instanceof WriteConflict)) throw failure;
      if (!automatic && await surveyReferenceInUse(db, reference, record.id, record.replacesId)) throw new HttpError(409, occupiedSurveyReference);
      if (revision && (await db.get(collection(module), record.id))?.updateTime !== revision) {
        throw new HttpError(409, 'This draft changed. Reload it before saving.');
      }
    }
  }
  throw new HttpError(409, 'The reference could not be assigned. Try saving again.');
}

const agreementReferenceFilter = `collection = ? AND upper(json_extract(snapshot, '$.input.agreementReference')) = ?
  AND json_extract(snapshot, '$.supersededAt') IS NULL AND id <> ? AND id <> ?`;

async function nextAgreementReference(db: Database, year: string) {
  const prefix = `AHS/JF/RET/${year}-`;
  const next = await db.firstAvailableNumber(
    `SELECT json_extract(snapshot, '$.input.agreementReference') AS value FROM records
     WHERE collection = ? AND json_extract(snapshot, '$.supersededAt') IS NULL`,
    prefix, collection('agreements'));
  return prefix + String(next).padStart(3, '0');
}

async function agreementReferenceInUse(db: Database, reference: string, recordId = '', sourceId = '') {
  return Boolean(await db.statement(`SELECT 1 FROM records WHERE ${agreementReferenceFilter} LIMIT 1`,
    collection('agreements'), reference.toUpperCase(), recordId, sourceId).first());
}

function guardAgreementReference(db: Database, reference: string, recordId: string, sourceId = '') {
  return db.statement(`SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM records WHERE ${agreementReferenceFilter})
    THEN 1 ELSE json('write-conflict') END`, collection('agreements'), reference.toUpperCase(), recordId, sourceId);
}

async function saveRetainerAgreement(db: Database, staff: Staff, record: ModuleRecord<'agreements'>, revision?: string) {
  const requested = record.input.agreementReference!;
  const automatic = requested === pendingAgreementReference;
  for (let attempt = 0; attempt < 5; attempt++) {
    const agreementReference = automatic ? await nextAgreementReference(db, record.input.date.slice(0, 4)) : requested;
    const data = { ...record, input: { ...record.input, agreementReference } };
    try {
      await db.commit([
        { collection: collection('agreements'), id: record.id, updateTime: revision, data },
        audit(staff, revision ? 'edit-draft' : 'create-agreements', record.id),
      ], guardAgreementReference(db, agreementReference, record.id, record.replacesId));
      return json(data, revision ? 200 : 201);
    } catch (error) {
      if (!(error instanceof WriteConflict)) throw error;
      if (!automatic && await agreementReferenceInUse(db, agreementReference, record.id, record.replacesId)) {
        throw new HttpError(409, occupiedSurveyReference);
      }
      if (revision && (await db.get(collection('agreements'), record.id))?.updateTime !== revision) {
        throw new HttpError(409, 'This draft changed. Reload it before saving.');
      }
    }
  }
  throw new HttpError(409, 'The reference could not be assigned. Try saving again.');
}

async function createRecord(request: Request, env: Env, staff: Staff, key: ModuleKey) {
  ensure(canCreateModule(key, staff.role), 403, 'This role cannot create records in this register.');
  const input = moduleSchemas[key].parse(await body(request));
  const db = database(env);
  const now = new Date().toISOString();
  const isProject = key === 'projects' || key === 'government';
  const projectId = 'projectId' in input ? input.projectId : undefined;
  const allGovernment = key === 'agreements' && projectId === allGovernmentProjectsId;
  if (allGovernment) ensure((input as ModuleInput<'agreements'>).position === governmentAgreementRole, 400, 'Select a government agreement role.');
  const project = projectId && !allGovernment ? await projectById(db, projectId) : undefined;
  const held = heldSections(env);
  ensure(!(project && held.includes(project.module)) && !(allGovernment && held.includes('government')),
    403, 'The selected project register is coming soon.');
  ensure(inScope(staff, projectId, project?.input.territory), 403, 'Project or territory is outside your assigned scope.');
  ensure(!projectId || project || allGovernment, 404, 'The selected project was not found.');
  const employeeId = 'employeeId' in input ? input.employeeId : undefined;
  const employee = employeeId ? (await db.get<Employee>(employeeCollection, employeeId))?.data : undefined;
  if (employeeId) ensure(employee, 404, 'The selected employee was not found.');
  if (employee && project && (key === 'attendance' || key === 'performance' || key === 'reports')) {
    ensure(employee.projectId === project.id, 409, 'Assign the employee to the selected project first.');
  }
  if (key === 'experience' && employee) {
    const details = input as ModuleInput<'experience'>;
    ensure(details.endDate >= employee.joiningDate && details.date >= details.endDate, 400, 'Check the joining, relieving and issue dates.');
  }
  if (key === 'agreements' && project) validateAgreement(input as ModuleInput<'agreements'>, project);

  let id: string = crypto.randomUUID();
  if (key === 'credentials') id = await deterministicId('field-', (input as ModuleInput<'credentials'>).email);
  if (key === 'attendance') {
    const details = input as ModuleInput<'attendance'>;
    id = await deterministicId('attendance-', details.employeeId + '/' + details.date);
  }
  if (key === 'performance' || key === 'payslips') {
    const details = input as ModuleInput<'performance'> | ModuleInput<'payslips'>;
    id = await deterministicId(key + '-', details.employeeId + '/' + details.period);
  }

  const record: ModuleRecord = {
    id, module: key, input, title: 'title' in input ? input.title : ('particulars' in input ? input.particulars?.name : undefined) ?? employee?.name ?? ('activity' in input ? input.activity : key),
    createdAt: now, updatedAt: now, createdBy: staff.uid,
    state: isDocumentModule(key) ? 'draft' : (isProject || key === 'credentials' ? 'active' : 'submitted'),
    ...(isDocumentModule(key) ? { template: key + '-v2' } : {}),
    ...(allGovernment ? { projectId: allGovernmentProjectsId, projectTitle: allGovernmentProjectsLabel } : isProject ? { projectId: id } : project ? { projectId: project.id, projectTitle: project.title, territory: project.input.territory } : {}),
    ...(employee ? { employee } : {}),
  };
  // Attendance and performance registers never carry a compensation snapshot.
  if (key === 'attendance' || key === 'performance' || key === 'reports') delete record.employee;
  if (key === 'attendance' && employee) record.attendanceEmployee = { code: employee.code, manager: employee.manager ?? '' };
  if (key === 'reports' && employee) record.reportEmployeeCode = employee.code;
  if (key === 'payslips' && employee) {
    ensure(!employee.manualEngagementPay, 409, 'Payslips require a regular salary model. This employee uses engagement pay.');
    Object.assign(record, await payslipFields(db, input as ModuleInput<'payslips'>, employee));
  }

  if (key === 'credentials') {
    ensure(!await db.get('portalStaff', id), 409, 'A field account for this email already exists.');
    const fields = input as ModuleInput<'credentials'>;
    await provisionFieldIdentity(env, fields, id);
    const territory = project!.input.territory;
    const account = { uid: id, displayName: fields.title, role: 'field', projectIds: [fields.projectId], territories: [territory], active: true };
    record.territory = territory;
    record.accountUid = id;
    await db.commit([
      { collection: 'portalStaff', id, data: account },
      { collection: collection(key), id, data: record },
      audit(staff, 'provision-field-account', id),
    ]);
    return json(record, 201);
  }
  if (isSurveyLetterModule(key)) {
    const survey = record as ModuleRecord<SurveyLetterModule>;
    if (employee && survey.input.employeeCode && employee.code.toUpperCase() !== survey.input.employeeCode) {
      throw new HttpError(409, 'The Employee ID does not match the selected employee.');
    }
    if (!employee && survey.input.employeeCode) {
      ensure(!await employeeCodeInUse(db, survey.input.employeeCode), 409, 'This Employee ID is already in use. Select the existing employee or enter a different ID.');
    }
    return saveSurveyReference(db, staff, key, survey);
  }
  if (key === 'agreements' && (input as ModuleInput<'agreements'>).position === jioFiberRetainerRole) {
    return saveRetainerAgreement(db, staff, record as ModuleRecord<'agreements'>);
  }
  const guard = key === 'payslips' ? await payrollWrite(db, (input as ModuleInput<'payslips'>).period, false) : [];
  await db.commit([{ collection: collection(key), id, data: record }, ...guard, audit(staff, 'create-' + key, id)]);
  return json(record, 201);
}

export const attendanceClockCollection = 'portalAttendanceClocks';
const clockTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export type AttendanceClock = { recordId: string; endsAt?: number; unpaidBreak?: EmployeeUnpaidBreak };

async function attendanceClock(request: Request, db: Database, staff: Staff, url: URL) {
  ensure(canCreateModule('attendance', staff.role), 403, 'This role cannot record attendance.');
  const command = request.method === 'POST' ? z.object({
    employeeId: identifier, action: z.enum(['check-in', 'check-out']),
  }).parse(await body(request)) : null;
  const employeeId = command?.employeeId ?? identifier.parse(url.searchParams.get('employee'));
  const requestedDate = url.searchParams.get('date');
  if (!command && requestedDate !== null) {
    const date = z.iso.date().parse(requestedDate);
    const id = await deterministicId('attendance-', employeeId + '/' + date);
    const entry = await db.get<ModuleRecord<'attendance'>>(collection('attendance'), id);
    return json({ record: entry?.data });
  }
  return recordAttendanceClock(db, staff.uid, employeeId, command?.action);
}

export async function recordAttendanceClock(db: Database, uid: string, employeeId: string,
  action?: 'check-in' | 'check-out', guard?: D1PreparedStatement, workLocation?: AttendanceWorkLocation,
  officeWindow?: OfficeClockWindow & { date: string; opensAt: number }, onlyIfDue = false) {
  const shift = await db.get<AttendanceClock>(attendanceClockCollection, employeeId);
  const now = new Date();
  const timestamp = now.toISOString();
  if (onlyIfDue && (shift?.data.endsAt === undefined || now.getTime() < shift.data.endsAt)) return json({ skipped: true });
  const date = businessDate(now);
  const time = clockTime.format(now);
  const shiftDate = officeWindow?.date ?? date;
  const todayId = await deterministicId('attendance-', employeeId + '/' + shiftDate);
  if (!action) {
    if (shift) return json('open');
    return json(await db.get(collection('attendance'), todayId) ? 'recorded' : 'ready');
  }

  try {
    if (action === 'check-out') {
      ensure(shift, 409, 'This employee has no open check-in.');
      const existing = await db.get<ModuleRecord<'attendance'>>(collection('attendance'), shift.data.recordId);
      ensure(existing?.data.attendanceClockOpen && existing.data.input.employeeId === employeeId, 409, 'The check-in is no longer open.');
      const end = existing.data.input.officeWindow?.endsAt;
      if (onlyIfDue && (end === undefined || now.getTime() < end)) return json({ skipped: true });
      const automatic = end !== undefined && now.getTime() >= end;
      const out = automatic ? new Date(end) : now;
      const input = { ...existing.data.input, checkOut: clockTime.format(out), checkOutDate: businessDate(out) };
      if (shift.data.unpaidBreak) {
        const minutes = employeeUnpaidBreakMinutes({ unpaidBreak: shift.data.unpaidBreak, unpaidBreakMinutes: input.unpaidBreakMinutes }, out.getTime());
        input.unpaidBreakMinutes = Math.min(minutes, Math.floor(attendanceElapsedMinutes(input) ?? 0), 1439);
      }
      const record = { ...existing.data, updatedAt: timestamp, input: moduleSchemas.attendance.parse(input) };
      delete record.attendanceClockOpen;
      await db.commit([
        { collection: collection('attendance'), id: record.id, updateTime: existing.updateTime, data: record },
        { collection: attendanceClockCollection, id: employeeId, data: {}, remove: true, updateTime: shift.updateTime },
        audit({ uid: automatic ? 'system' : uid }, automatic ? 'attendance:auto-check-out' : 'attendance:check-out', record.id),
      ], guard);
      return json(record);
    }

    if (officeWindow) ensure(now.getTime() >= officeWindow.opensAt && now.getTime() < officeWindow.endsAt,
      409, 'Check-in is outside the scheduled window.');
    ensure(!shift, 409, 'This employee is already checked in.');
    const employee = (await db.get<Employee>(employeeCollection, employeeId))?.data;
    ensure(employee?.projectId, 409, 'Assign the employee to a project before checking in.');
    const project = await projectById(db, employee.projectId);
    ensure(project, 404, 'The assigned project was not found.');
    const id = todayId;
    const record: ModuleRecord<'attendance'> = {
      id, module: 'attendance', title: employee.name, state: 'submitted',
      createdAt: timestamp, updatedAt: timestamp, createdBy: uid,
      projectId: project.id, projectTitle: project.title, territory: project.input.territory,
      attendanceEmployee: { code: employee.code, manager: employee.manager ?? '' }, attendanceClockOpen: true,
      input: { employeeId, projectId: project.id, date: shiftDate, checkIn: time, attendance: officeWindow && now.getTime() >= officeWindow.startsAt + 60_000 ? 'Late' : 'Present', notes: '',
        ...(shiftDate !== date ? { checkInDate: date } : {}), ...(workLocation ? { workLocation } : {}),
        ...(officeWindow ? { officeWindow: { startsAt: officeWindow.startsAt, endsAt: officeWindow.endsAt } } : {}) },
    };
    await db.commit([
      { collection: collection('attendance'), id, data: record },
      { collection: attendanceClockCollection, id: employeeId, data: { recordId: id, ...(officeWindow ? { endsAt: officeWindow.endsAt } : {}) } satisfies AttendanceClock },
      audit({ uid }, 'attendance:check-in', id),
    ], guard);
    return json(record, 201);
  } catch (error) {
    if (error instanceof WriteConflict) throw new HttpError(409,
      'Attendance changed or already exists for this employee today. Reload the attendance log.');
    throw error;
  }
}

async function updateRecord(request: Request, env: Env, staff: Staff, key: ModuleKey, id: string) {
  const db = database(env);
  if (staff.role === 'field') throw new HttpError(403, 'Field staff cannot change submitted reports.');
  const existing = await db.get<ModuleRecord>(collection(key), id);
  ensure(existing, 404, 'Record was not found.');
  const update = action.parse(await body(request));
  const now = new Date().toISOString();
  const record = { ...existing.data, updatedAt: now };
  if (key === 'attendance' && record.attendanceClockOpen) {
    ensure(update.action === 'remove-attendance', 409, 'Check out before editing or approving this attendance entry.');
  }

  if (key === 'credentials') {
    ensure(staff.role === 'admin' && record.accountUid, 403, 'Administrator access required.');
    const account = await db.get<Staff>('portalStaff', record.accountUid);
    ensure(account, 404, 'Field account was not found.');
    let next = account.data;
    if (update.action === 'deactivate' || update.action === 'restore') {
      const active = update.action === 'restore';
      next = { ...next, active };
      record.state = active ? 'active' : 'inactive';
    } else if (update.action === 'reassign') {
      const project = update.projectId && await projectById(db, update.projectId);
      ensure(project, 404, 'The selected project was not found.');
      next = { ...next, projectIds: [project.id], territories: [project.input.territory] };
      record.territory = project.input.territory;
      record.projectId = project.id;
      record.projectTitle = project.title;
      record.input = { ...(record.input as ModuleInput<'credentials'>), projectId: project.id };
    } else throw new HttpError(400, 'Unknown field-account action.');
    await db.commit([
      { collection: 'portalStaff', id: record.accountUid, updateTime: account.updateTime, data: next },
      { collection: collection(key), id, updateTime: existing.updateTime, data: record },
      audit(staff, update.action + '-field-account', id),
    ]);
    return json(record);
  }
  if (key === 'government' && update.action === 'save-milestone') {
    ensure(staff.role === 'admin', 403, 'Only administrators can manage milestones.');
    const fields = milestoneSchema.extend({ id: identifier.optional() }).parse(update.fields);
    const milestones = record.milestones ?? [];
    if (fields.id) ensure(milestones.some(item => item.id === fields.id), 404, 'Milestone was not found.');
    else ensure(milestones.length < 50, 409, 'This project already has 50 milestones.');
    const milestone = { ...fields, id: fields.id ?? crypto.randomUUID() };
    record.milestones = fields.id ? milestones.map(item => item.id === fields.id ? milestone : item) : [...milestones, milestone];
  } else if (key === 'projects' && update.action === 'archive-project') {
    ensure(staff.role === 'admin', 403, 'Only administrators can archive projects.');
    record.state = 'inactive';
  } else if (key === 'projects' && update.action === 'restore-project') {
    ensure(staff.role === 'admin', 403, 'Only administrators can restore projects.');
    ensure(record.state === 'inactive', 409, 'This project is not archived.');
    record.state = 'active';
  } else if (key === 'projects' || key === 'government') {
    ensure(staff.role === 'admin' && update.action === 'update', 403, 'Only administrators can update projects.');
    const fields = moduleSchemas[key].parse(update.fields);
    record.title = fields.title;
    record.input = fields;
  } else if (key === 'reports' && update.action === 'edit-report-count') {
    ensure(staff.role === 'admin', 403, 'Administrator access required.');
    const fields = z.object({
      completed: moduleSchemas.reports.shape.completed,
      updatedAt: z.iso.datetime(),
    }).parse(update.fields);
    ensure(existing.data.updatedAt === fields.updatedAt, 409, 'This report has changed. Reload and try again.');
    record.input = { ...(existing.data.input as ModuleInput<'reports'>), completed: fields.completed };
  } else if (key === 'reports' && update.action === 'remove-report') {
    ensure(staff.role === 'admin', 403, 'Administrator access required.');
    const fields = z.object({ updatedAt: z.string() }).parse(update.fields);
    ensure(existing.data.updatedAt === fields.updatedAt, 409, 'This report has changed. Reload and try again.');
    await db.commit([
      { collection: collection(key), id, data: {}, remove: true, updateTime: existing.updateTime },
      audit(staff, 'remove-report', id),
    ]);
    return json({ removed: true });
  } else if (key === 'performance' && update.action === 'remove-performance') {
    ensure(staff.role === 'admin', 403, 'Only administrators can remove performance entries.');
    const fields = z.object({ updatedAt: z.string() }).parse(update.fields);
    ensure(existing.data.updatedAt === fields.updatedAt, 409, 'This benchmark has changed. Reopen it and try again.');
    await db.commit([
      { collection: collection(key), id, data: {}, remove: true, updateTime: existing.updateTime },
      audit(staff, 'remove-performance', id),
    ]);
    return json({ removed: true });
  } else if (key === 'performance' && update.action === 'update') {
    ensure(canCreateModule(key, staff.role), 403, 'HR or administrator access required.');
    const fields = moduleSchemas.performance.pick({ target: true, completed: true }).extend({ updatedAt: z.string() }).parse(update.fields);
    ensure(existing.data.updatedAt === fields.updatedAt, 409, 'This benchmark has changed. Reopen it and try again.');
    record.input = { ...(existing.data.input as ModuleInput<'performance'>), target: fields.target, completed: fields.completed };
  } else if (key === 'attendance' && update.action === 'remove-attendance') {
    ensure(staff.role === 'admin', 403, 'Administrator access required.');
    const fields = z.object({ updatedAt: z.iso.datetime() }).parse(update.fields);
    ensure(record.state === 'submitted', 409, 'Only attendance awaiting approval can be removed.');
    ensure(existing.data.updatedAt === fields.updatedAt, 409, 'This attendance entry has changed. Reload and try again.');
    const employeeId = (record.input as ModuleInput<'attendance'>).employeeId;
    const shift = record.attendanceClockOpen ? await db.get<AttendanceClock>(attendanceClockCollection, employeeId) : null;
    ensure(!record.attendanceClockOpen || shift?.data.recordId === id, 409, 'The check-in changed. Reload and try again.');
    await db.commit([
      { collection: collection(key), id, data: {}, remove: true, updateTime: existing.updateTime },
      ...(shift ? [{ collection: attendanceClockCollection, id: employeeId, data: {}, remove: true as const, updateTime: shift.updateTime }] : []),
      audit(staff, 'remove-attendance', id),
    ]);
    return json({ removed: true });
  } else if (key === 'attendance' && update.action === 'edit-attendance') {
    ensure(staff.role === 'admin', 403, 'Administrator access required.');
    ensure(record.state === 'submitted', 409, 'Request a correction for approved attendance.');
    const fields = z.object({
      checkIn: moduleSchemas.attendance.shape.checkIn, checkOut: moduleSchemas.attendance.shape.checkOut,
      checkOutDate: moduleSchemas.attendance.shape.checkOutDate, unpaidBreakMinutes: moduleSchemas.attendance.shape.unpaidBreakMinutes,
      attendance: moduleSchemas.attendance.shape.attendance, updatedAt: z.iso.datetime(),
    }).parse(update.fields);
    ensure(existing.data.updatedAt === fields.updatedAt, 409, 'This attendance entry has changed. Reload and try again.');
    record.input = moduleSchemas.attendance.parse({
      ...existing.data.input, checkIn: fields.checkIn, checkOut: fields.checkOut, checkOutDate: fields.checkOutDate, unpaidBreakMinutes: fields.unpaidBreakMinutes, attendance: fields.attendance,
    });
  } else if (key === 'attendance' && update.action === 'request-correction') {
    ensure(staff.role === 'hr' || staff.role === 'admin', 403, 'HR or administrator access required.');
    ensure(record.state === 'submitted' || record.state === 'accepted', 409, 'A correction is already awaiting review.');
    const original = record.input as ModuleInput<'attendance'>;
    const fields = moduleSchemas.attendance.parse({
      ...z.object({}).passthrough().parse(update.fields), checkInDate: original.checkInDate, officeWindow: original.officeWindow,
    });
    ensure(fields.employeeId === original.employeeId && fields.date === original.date && fields.projectId === original.projectId,
      400, 'A correction cannot change the employee, project or date.');
    ensure(fields.notes, 400, 'Enter a reason for the correction.');
    record.correction = { input: { ...fields, workLocation: original.workLocation }, requestedBy: staff.uid, requestedAt: now, previousState: record.state };
    record.state = 'correction';
  } else {
    ensure(staff.role === 'admin', 403, 'Administrator access required.');
    ensure(['attendance', 'performance', 'reports'].includes(key), 400, 'Review is unavailable for this record.');
    if (update.action === 'reject-correction') {
      ensure(record.state === 'correction' && record.correction, 409, 'There is no pending correction.');
      record.state = record.correction.previousState;
      delete record.correction;
    } else {
      ensure(update.action === 'accept' && ['submitted', 'correction'].includes(record.state), 409, 'There is no review pending.');
      if (record.correction) {
        record.input = record.correction.input;
        delete record.correction;
      }
      record.state = 'accepted';
    }
    record.reviewedBy = staff.uid;
    record.reviewedAt = now;
  }
  await db.commit([
    { collection: collection(key), id, updateTime: existing.updateTime, data: record },
    audit(staff, key + ':' + update.action, id),
  ]);
  return json(record);
}

export async function moduleApi(request: Request, env: Env, staff: Staff) {
  const url = new URL(request.url);
  const [key, id, operation, extra] = url.pathname.split('/').slice(3);
  ensure(key && isModule(key) && extra === undefined, 404, 'Module was not found.');
  ensure(canReadModule(key, staff.role, staff.uid), 403, 'This register is restricted.');
  ensure(!isFieldLeader(staff) || request.method === 'GET', 403, 'Field leader access is read-only.');
  const db = database(env);
  if (key === 'agreements' && id === 'next-reference' && !operation && request.method === 'GET') {
    ensure(canCreateModule(key, staff.role), 403, 'This role cannot create records in this register.');
    const year = z.string().regex(/^[0-9]{4}$/).parse(url.searchParams.get('year'));
    return json({ reference: await nextAgreementReference(db, year) });
  }
  if (key === 'agreements' && id === 'reference-availability' && !operation && request.method === 'GET') {
    ensure(canCreateModule(key, staff.role), 403, 'This role cannot create records in this register.');
    const reference = moduleSchemas.agreements.shape.agreementReference.unwrap().parse(url.searchParams.get('reference'));
    const exclude = identifier.nullable().parse(url.searchParams.get('exclude')) ?? '';
    const source = identifier.nullable().parse(url.searchParams.get('source')) ?? '';
    return json({ occupied: await agreementReferenceInUse(db, reference, exclude, source) });
  }
  if (isSurveyLetterModule(key) && id === 'next-reference' && !operation && request.method === 'GET') {
    ensure(canCreateModule(key, staff.role), 403, 'This role cannot create records in this register.');
    const year = z.string().regex(/^[0-9]{4}$/).nullable().parse(url.searchParams.get('year'));
    const [reference, employeeCode] = await Promise.all([
      year ? nextSurveyReference(db, key, year) : undefined,
      nextEmployeeCode(db),
    ]);
    return json({ reference, employeeCode });
  }
  if (isSurveyLetterModule(key) && id === 'reference-availability' && !operation && request.method === 'GET') {
    ensure(canCreateModule(key, staff.role), 403, 'This role cannot create records in this register.');
    const reference = fieldSurveySchema.shape.reference.parse(url.searchParams.get('reference'));
    const exclude = identifier.nullable().parse(url.searchParams.get('exclude')) ?? '';
    const source = identifier.nullable().parse(url.searchParams.get('source')) ?? undefined;
    return json({ occupied: await surveyReferenceInUse(db, reference, exclude, source) });
  }
  if (isSurveyLetterModule(key) && id === 'employee-code-availability' && !operation && request.method === 'GET') {
    ensure(canCreateModule(key, staff.role), 403, 'This role cannot create records in this register.');
    const code = identifier.parse(url.searchParams.get('code')).toUpperCase();
    return json({ occupied: await employeeCodeInUse(db, code) });
  }
  if (key === 'attendance' && id === 'monthly' && !operation && request.method === 'GET') {
    ensure(staff.role === 'admin', 403, 'Only administrators can view monthly team attendance.');
    const month = payrollPeriod.parse(url.searchParams.get('month') ?? businessDate().slice(0, 7));
    ensure(month <= businessDate().slice(0, 7), 400, 'Choose the current month or an earlier month.');
    return adminAttendanceMonthly(db, month);
  }
  if (key === 'attendance' && id === 'today' && !operation && request.method === 'GET') {
    ensure(staff.role === 'admin', 403, 'Only administrators can view today’s attendance summary.');
    return adminAttendanceToday(db);
  }
  if (key === 'attendance' && id === 'clock' && !operation && ['GET', 'POST'].includes(request.method)) {
    return attendanceClock(request, db, staff, url);
  }
  if (!id) {
    if (request.method === 'POST') return createRecord(request, env, staff, key);
    if (request.method === 'GET') {
      const rawStates = url.searchParams.get('states');
      const states = rawStates ? z.array(z.enum(['draft', 'review', 'approved', 'issuing', 'issued', 'active', 'inactive', 'submitted', 'accepted', 'correction']))
        .max(10).parse([...new Set(rawStates.split(','))]) : [];
      const filters = z.object({ project: identifier.nullable(), from: z.iso.date().nullable(), to: z.iso.date().nullable() })
        .parse({ project: url.searchParams.get('project'), from: url.searchParams.get('from'), to: url.searchParams.get('to') });
      if (filters.from && filters.to) ensure(filters.from <= filters.to, 400, 'The start date must precede the end date.');
      const attendance = key === 'attendance' ? z.enum(attendanceStatuses).nullable().parse(url.searchParams.get('attendance')) : null;
      const workLocation = key === 'attendance' ? z.enum(attendanceWorkLocations).nullable().parse(url.searchParams.get('workLocation')) : null;
      const closed = key === 'attendance' && url.searchParams.get('review') === 'closed';
      const scoped = staff.role === 'field';
      const position = key === 'agreements' ? z.enum(agreementRoles).optional().parse(url.searchParams.get('position') ?? undefined) : undefined;
      const excludePosition = key === 'agreements' ? z.enum(agreementRoles).optional().parse(url.searchParams.get('excludePosition') ?? undefined) : undefined;
      const view = url.searchParams.get('view');
      const voided = key === 'agreements' && view === 'voided' ? true : undefined;
      const documentHistory = isDocumentModule(key) && (view === 'history' || view === 'current') ? view === 'history' : undefined;
      const phrase = (url.searchParams.get('q') ?? '').trim().slice(0, 60).toLowerCase();
      if (!scoped && !states.length && !filters.project && !filters.from && !filters.to && !attendance && !workLocation && !closed) {
        return json(await db.list<ModuleRecord>(collection(key), url.searchParams.get('cursor'), { search: phrase, position, excludePosition, voided, documentHistory }));
      }
      const items = scoped ? await db.query<ModuleRecord>(collection(key), 'projectScope', await visibleProjects(db, staff, heldSections(env)))
        : await db.find<ModuleRecord>(collection(key), { states, project: filters.project, from: filters.from, to: filters.to, search: phrase, position, excludePosition, voided, documentHistory, attendance, workLocation, closed });
      return json({ next: null, items: items.filter(record => {
        if (key === 'attendance') {
          const entry = record as ModuleRecord<'attendance'>;
          if ((attendance && entry.input.attendance !== attendance) || (workLocation && entry.input.workLocation !== workLocation)
            || (closed && entry.attendanceClockOpen)) return false;
        }
        if (key === 'projects' && record.state === 'inactive' && !states.includes('inactive')) return false;
        if (scoped && phrase.length >= 2 && ![record.title, record.employee?.name, record.employee?.code].join(' ').toLowerCase().includes(phrase)) return false;
        const date = 'date' in record.input ? record.input.date : undefined;
        return (!scoped || isFieldLeader(staff) || !record.territory || inScope(staff, record.projectId, record.territory))
          && (!states.length || states.includes(record.state)) && (!filters.project || record.projectId === filters.project)
          && (!filters.from || (date && date >= filters.from)) && (!filters.to || (date && date <= filters.to));
      }) });
    }
  }
  if (key === 'agreements' && id === 'designation-templates' && !operation && request.method === 'POST') {
    ensure(canCreateModule(key, staff.role), 403, 'This role cannot add designation templates.');
    const input = designationTemplateSchema.parse(await body(request));
    const nameKey = input.name.normalize('NFKC').replace(/\s+/g, ' ').toLowerCase();
    ensure(!agreementRoles.some(role => role.toLowerCase() === nameKey), 409, 'A role with this name already exists.');
    const template: DesignationTemplate = {
      ...input, id: await deterministicId('designation-', nameKey), createdAt: new Date().toISOString(), createdBy: staff.uid,
    };
    try {
      await db.commit([{ collection: agreementTemplateCollection, id: template.id, data: template },
        audit(staff, 'add-agreement-designation', template.id)]);
    } catch (error) {
      if (error instanceof WriteConflict) throw new HttpError(409, 'A designation with this name already exists.');
      throw error;
    }
    return json(template, 201);
  }
  if (key === 'performance' && id === 'benchmark' && !operation && request.method === 'GET') {
    const employeeId = identifier.parse(url.searchParams.get('employee'));
    const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).parse(url.searchParams.get('period'));
    const recordId = await deterministicId('performance-', employeeId + '/' + period);
    const saved = await db.get<ModuleRecord<'performance'>>(collection(key), recordId);
    const reference = !saved && isLocalDemo(env) && period === '2026-12'
      ? await db.get<ModuleRecord<'performance'>>(collection(key), 'reference-performance-dec2026-' + employeeId)
      : null;
    const input = (saved ?? reference)?.data.input;
    return json(input ? { target: input.target, completed: input.completed, notes: input.notes } : null);
  }
  if (id === 'options' && request.method === 'GET') {
    if (operation) {
      ensure((key === 'agreements' || key === 'field-survey' || key === 'political-survey-telecaller') && canCreateModule(key, staff.role), 404, 'Employee autofill is unavailable.');
      const employee = await db.get<Employee>(employeeCollection, identifier.parse(operation));
      ensure(employee, 404, 'The selected employee was not found.');
      return json({ particulars: agreementParticulars(employee.data), projectId: employee.data.projectId });
    }
    if (staff.role === 'tl' && key === 'performance') {
      const employees = await db.employeeChoices(employeeCollection, 'performance');
      return json({ projects: [], employees: employees.map(({ id, label, manager }) => ({ id, label, manager })) });
    }
    const needEmployees = staff.role !== 'tl' && !isFieldLeader(staff) && (['reports', 'attendance', 'performance', 'agreements', 'payslips', 'experience', 'field-survey', 'political-survey-telecaller'].includes(key) ||
      (staff.role === 'admin' && (key === 'projects' || key === 'government')));
    const held = heldSections(env);
    const scope = staff.role === 'field' ? await visibleProjects(db, staff, held) : null;
    const [projects, government, employees, designations] = await Promise.all([
      held.includes('projects') ? [] : scope ? db.query<ModuleRecord<'projects'>>(collection('projects'), 'projectScope', scope) : db.all<ModuleRecord<'projects'>>(collection('projects')),
      held.includes('government') ? [] : scope ? db.query<ModuleRecord<'government'>>(collection('government'), 'projectScope', scope) : db.all<ModuleRecord<'government'>>(collection('government')),
      needEmployees ? db.employeeChoices(employeeCollection, key === 'experience' || key === 'payslips' || key === 'performance' || key === 'attendance' ? key : undefined) : [],
      key === 'agreements' ? db.all<DesignationTemplate>(agreementTemplateCollection) : undefined,
    ]);
    return json({
      projects: [...projects, ...government].map(project => ({ id: project.id, label: project.title, module: project.module, territory: project.input.territory, code: 'code' in project.input ? project.input.code : undefined })),
      employees: key === 'reports' ? employees.filter(employee => employee.projectId && (!scope || scope.includes(employee.projectId)))
        .map(({ id, label, projectId }) => ({ id, label, projectId })) : employees,
      ...(designations ? { designations } : {}),
    });
  }
  if (id && operation === 'assignments' && request.method === 'GET' && (key === 'projects' || key === 'government')) {
    ensure(staff.role === 'admin' || staff.role === 'hr', 403, 'HR or administrator access required.');
    identifier.parse(id);
    const [into, from] = await Promise.all([
      db.query<ProjectAssignment>('portalAssignments', 'projectScope', [id]),
      db.query<ProjectAssignment>('portalAssignments', 'previousProject', [id]),
    ]);
    return json([...new Map([...into, ...from].map(item => [item.id, item])).values()].sort((a, b) => b.assignedAt.localeCompare(a.assignedAt)));
  }
  if (id && operation === 'assign' && request.method === 'POST' && (key === 'projects' || key === 'government')) {
    ensure(staff.role === 'admin', 403, 'Only administrators can assign employees.');
    const { employeeId } = z.object({ employeeId: identifier }).parse(await body(request));
    const project = await db.get<ModuleRecord>(collection(key), identifier.parse(id));
    const employee = await db.get<Employee>(employeeCollection, employeeId);
    ensure(project && employee, 404, 'Project or employee was not found.');
    if (employee.data.projectId === id) return json({ saved: true });
    const now = new Date().toISOString();
    const updated = { ...employee.data, projectId: id, project: project.data.title, revision: crypto.randomUUID() };
    const entryId = crypto.randomUUID();
    await db.commit([
      { collection: employeeCollection, id: employeeId, updateTime: employee.updateTime, data: updated },
      { collection: 'portalAssignments', id: entryId, data: { id: entryId, employeeId, employeeName: employee.data.name, projectId: id, projectTitle: project.data.title, previousProjectId: employee.data.projectId ?? null, assignedAt: now, assignedBy: staff.uid } },
      audit(staff, 'assign-employee', employeeId),
    ]);
    return json({ saved: true });
  }
  if (id && isDocumentModule(key) && operation === 'revision' && request.method === 'POST') {
    let referenceGuard: D1PreparedStatement | undefined;
    return reviseDocument<ModuleRecord>(request, env, staff, collection(key), identifier.parse(id), async (source, draft, fields) => {
      const replacement: ModuleRecord = {
        ...draft, module: key, title: source.title, employee: source.employee, input: { ...source.input,
          ...('date' in source.input ? { date: businessDate() } : {}) }, template: key + '-v2',
        ...(source.projectId ? { projectId: source.projectId, projectTitle: source.projectTitle, territory: source.territory } : {}),
        ...(source.payroll ? { payroll: source.payroll, attendanceIds: source.attendanceIds ?? [] } : {}),
      };
      if (fields === undefined) return replacement;
      if (key === 'agreements') {
        const edited = await editedAgreementFields(db, source as ModuleRecord<'agreements'>, fields, heldSections(env));
        const reference = edited.input.agreementReference;
        if (edited.input.position === jioFiberRetainerRole && reference) {
          ensure(reference !== pendingAgreementReference, 400, 'Enter an agreement reference.');
          const original = (source.input as ModuleInput<'agreements'>).agreementReference;
          if (reference.toUpperCase() !== original?.toUpperCase()) {
            ensure(!await agreementReferenceInUse(db, reference, draft.id, source.id), 409, occupiedSurveyReference);
            referenceGuard = guardAgreementReference(db, reference, draft.id, source.id);
          }
        }
        return { ...replacement, ...edited };
      }
      if (key === 'field-survey' || key === 'political-survey-telecaller') {
        const input = moduleSchemas[key].parse(fields);
        ensure(input.employeeId === ('employeeId' in source.input ? source.input.employeeId : undefined), 400, 'The employee cannot change on this letter.');
        ensure(!source.employee || !input.employeeCode || source.employee.code.toUpperCase() === input.employeeCode, 409, 'The Employee ID does not match the linked employee.');
        ensure(input.reference !== pendingSurveyReference, 400, 'Enter a reference number.');
        if (input.reference.toUpperCase() !== (source.input as ModuleInput<SurveyLetterModule>).reference.toUpperCase()) {
          ensure(!await surveyReferenceInUse(db, input.reference, draft.id, source.id), 409, occupiedSurveyReference);
          referenceGuard = guardSurveyReference(db, input.reference, draft.id, source.id);
        }
        return { ...replacement, input, title: input.title };
      }
      throw new HttpError(400, 'This document cannot be edited after issuance.');
    }, key === 'agreements' || isSurveyLetterModule(key), () => referenceGuard);
  }
  if (id && isDocumentModule(key) && operation === 'edit' && request.method === 'POST') {
    ensure(canCreateModule(key, staff.role), 403, 'This role cannot edit these drafts.');
    const recordId = identifier.parse(id);
    const stored = await db.get<ModuleRecord>(collection(key), recordId);
    ensure(stored, 404, 'Document was not found.');
    ensure(stored.data.state === 'draft', 409, 'Only draft documents can be edited.');
    const command = z.object({ updatedAt: z.iso.datetime(), fields: z.unknown() }).parse(await body(request));
    ensure(command.updatedAt === stored.data.updatedAt, 409, 'This draft changed. Reload it before saving.');
    const input = moduleSchemas[key].parse(command.fields);
    const originalEmployeeId = 'employeeId' in stored.data.input ? stored.data.input.employeeId : undefined;
    const allowEmployeeSelection = !originalEmployeeId && !stored.data.replacesId
      && (key === 'agreements' || key === 'field-survey' || key === 'political-survey-telecaller');
    ensure(allowEmployeeSelection || input.employeeId === originalEmployeeId, 400, 'The employee cannot change on this draft.');
    const data: ModuleRecord = { ...stored.data, input, updatedAt: new Date().toISOString() };
    if (allowEmployeeSelection && input.employeeId) {
      const employee = await db.get<Employee>(employeeCollection, input.employeeId);
      ensure(employee, 404, 'The selected employee was not found.');
      data.employee = employee.data;
    }
    const guard = [];
    if (key === 'agreements') {
      const edited = await editedAgreementFields(db, stored.data as ModuleRecord<'agreements'>, input, heldSections(env), allowEmployeeSelection);
      Object.assign(data, edited);
      const original = (stored.data.input as ModuleInput<'agreements'>).agreementReference;
      if (edited.input.position === jioFiberRetainerRole && edited.input.agreementReference !== original) {
        return saveRetainerAgreement(db, staff, data as ModuleRecord<'agreements'>, stored.updateTime);
      }
    } else if (key === 'payslips') {
      const payslip = moduleSchemas.payslips.parse(input);
      ensure(payslip.period === (stored.data.input as ModuleInput<'payslips'>).period, 400, 'The payroll period cannot change on this draft.');
      Object.assign(data, await payslipFields(db, payslip, stored.data.employee!));
      guard.push(...await payrollWrite(db, payslip.period, Boolean(data.replacesId)));
    } else if (key === 'field-survey' || key === 'political-survey-telecaller') {
      const survey = moduleSchemas[key].parse(input);
      ensure(!data.employee || !survey.employeeCode || data.employee.code.toUpperCase() === survey.employeeCode, 409, 'The Employee ID does not match the linked employee.');
      if (!data.employee && survey.employeeCode) {
        ensure(!await employeeCodeInUse(db, survey.employeeCode), 409, 'This Employee ID is already in use. Select the existing employee or enter a different ID.');
      }
      const originalReference = (stored.data.input as ModuleInput<SurveyLetterModule>).reference;
      data.title = survey.title;
      if (survey.reference !== originalReference) {
        data.input = survey;
        return saveSurveyReference(db, staff, key, data as ModuleRecord<SurveyLetterModule>, stored.updateTime);
      }
      data.input = { ...survey, reference: originalReference };
    } else {
      const experience = moduleSchemas.experience.parse(input);
      ensure(experience.endDate >= stored.data.employee!.joiningDate && experience.date >= experience.endDate, 400, 'Check the joining, relieving and issue dates.');
    }
    await db.commit([{ collection: collection(key), id: recordId, updateTime: stored.updateTime, data }, ...guard, audit(staff, 'edit-draft', recordId)]);
    return json(data);
  }
  if (id && isDocumentModule(key) && (operation === 'pdf' || operation === 'record') && request.method === 'GET') {
    const stored = await db.get<ModuleRecord>(collection(key), identifier.parse(id));
    ensure(stored, 404, 'Document was not found.');
    const record = stored.data;
    if (operation === 'record') return json(record);
    if (record.state !== 'issued' && !serverPdf(env)) throw new HttpError(409, 'Drafts are previewed in your browser.');
    const pdf = record.state === 'issued'
      ? await officialPdf(env, record.objectKey, record.checksum)
      : await modulePdf(env, request, record, true);
    return new Response(pdf, { headers: { ...noCache, 'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="AH-${key}-${id}.pdf"` } });
  }
  if (id && isDocumentModule(key) && operation === 'file' && request.method === 'POST') {
    identifier.parse(id);
    return json(await applyDocumentAction(env, request, staff, collection(key), id, 'issue', await readUpload(request)));
  }
  if (id && operation === 'action' && request.method === 'POST') {
    identifier.parse(id);
    if (isDocumentModule(key)) {
      const parsed = offerActionSchema.parse(await body(request));
      return json(await applyDocumentAction(env, request, staff, collection(key), id, parsed.action));
    }
    return updateRecord(request, env, staff, key, id);
  }
  return json({ error: 'Module action was not found.' }, 404);
}
