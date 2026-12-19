import { employeeSchema, type Employee, type Staff } from '../shared/domain';
import { governmentAgreementRole, jioFiberRetainerRole, type ModuleInput, type ModuleRecord } from '../shared/modules';
import type { Database, Write } from './database';
import { employeeCollection, employeeRecordId, employmentEntry, guardEmployeeCode, nextEmployeeCode } from './employees';
import { HttpError } from './http';
import { audit } from './offers';

function particulars(record: ModuleRecord) {
  switch (record.module) {
    case 'agreements': {
      const input = record.input as ModuleInput<'agreements'>;
      const person = input.particulars;
      if (!person) return;
      const salaried = input.position === 'Full Stack Web Developer';
      const retainer = input.position === governmentAgreementRole;
      return {
        ...person, input, title: input.customDesignation || person.designation || input.position,
        location: record.territory || person.address,
        base: salaried ? (input.basicSalary ?? input.monthlyBase) : retainer ? input.monthlyBase : 0,
        housing: salaried ? (input.hraAmount ?? 0) : 0,
        allowances: salaried ? (input.specialAllowance ?? 0) : 0,
        emergencyContact: person.emergencyContactNumber,
      };
    }
    case 'field-survey': {
      const input = record.input as ModuleInput<'field-survey'>;
      return { input, code: input.employeeCode, name: input.title, title: input.position, joiningDate: input.joiningDate,
        phone: input.phone, email: input.email, dateOfBirth: input.dateOfBirth, department: 'Field Surveys', location: input.area,
        base: input.paymentBasis === 'Monthly Salary' ? input.stipend : 0, housing: 0, allowances: 0 };
    }
    case 'political-survey-telecaller': {
      const input = record.input as ModuleInput<'political-survey-telecaller'>;
      return { input, code: input.employeeCode, name: input.title, title: input.position, joiningDate: input.startDate,
        phone: input.phone, email: input.email, department: 'Survey Operations', location: input.address,
        base: input.stipend, housing: 0, allowances: 0 };
    }
  }
}

const folded = (value?: string) => (value ?? '').trim().replace(/[A-Z]/g, character => character.toLowerCase());
const phoneKey = (value?: string) => (value ?? '').replace(/[+ .()-]/g, '').replace(/^(?:91|0)(?=[0-9]{10}$)/, '');

function employeeExists(db: Database, id: string) {
  return db.statement("SELECT CASE WHEN EXISTS (SELECT 1 FROM records WHERE collection = ? AND id = ?) THEN 1 ELSE json('write-conflict') END", employeeCollection, id);
}

export async function matchIssuedEmployee(db: Database, person: { code?: string; name: string; email?: string; phone?: string }) {
  const code = person.code?.toUpperCase() ?? '';
  const email = folded(person.email);
  const phone = phoneKey(person.phone);
  const name = folded(person.name);
  const rawPhone = ['+', ' ', '.', '(', ')', '-'].reduce((sql, char) => `replace(${sql}, '${char}', '')`, "coalesce(json_extract(snapshot, '$.phone'), '')");
  const normalizedPhone = `CASE WHEN (length(${rawPhone}) = 12 AND substr(${rawPhone}, 1, 2) = '91')
    OR (length(${rawPhone}) = 11 AND substr(${rawPhone}, 1, 1) = '0') THEN substr(${rawPhone}, -10) ELSE ${rawPhone} END`;
  const storedEmail = "lower(trim(coalesce(json_extract(snapshot, '$.email'), '')))";
  const strong = `((? <> '' AND upper(json_extract(snapshot, '$.code')) = ?)
    OR (? <> '' AND ${storedEmail} = ?) OR (? <> '' AND (${normalizedPhone}) = ?))`;
  const strongValues = [code, code, email, email, phone, phone];
  // Names alone are not identifiers. A same-name record without comparable contacts must be resolved explicitly.
  const possible = `(${strong} OR (lower(trim(json_extract(snapshot, '$.name'))) = ?
    AND (? = '' OR ${storedEmail} = '')
    AND (? = '' OR (${normalizedPhone}) = '')))`;
  const values = [...strongValues, name, email, phone];
  const { results } = await db.statement(`SELECT snapshot, ${strong} AS matched FROM records
    WHERE collection = ? AND ${possible} ORDER BY matched DESC LIMIT 2`, ...strongValues, employeeCollection, ...values)
    .all<{ snapshot: string; matched: number }>();
  if ((results.length && !results[0].matched) || results[1]?.matched) {
    throw new HttpError(409, 'These details could match more than one person or an existing employee without matching contact details. Select the employee from the directory or check their ID, email and phone.');
  }
  if (results.length) {
    const employee = JSON.parse(results[0].snapshot) as Employee;
    if (folded(employee.name) !== name) {
      throw new HttpError(409, 'This ID or contact belongs to another name in Employees. Select the correct employee or check the contact details.');
    }
    return { employee, guard: employeeExists(db, employee.id) };
  }
  return {
    guard: db.statement(`SELECT CASE WHEN EXISTS (SELECT 1 FROM records WHERE collection = ? AND ${possible})
      THEN json('write-conflict') ELSE 1 END`, employeeCollection, ...values),
  };
}

export function newEmployeeWrites(staff: Staff, employee: Employee): Write[] {
  return [
    { collection: employeeCollection, id: employee.id, data: employee },
    employmentEntry(staff, employee),
    audit(staff, 'add-employee', employee.id),
  ];
}

export async function linkIssuedEmployee(db: Database, staff: Staff, record: ModuleRecord) {
  const person = particulars(record);
  const retainership = record.module === 'agreements' &&
    (record.input as ModuleInput<'agreements'>).position === jioFiberRetainerRole;
  if (!person && !record.employee) return { record, writes: [] };

  const explicitId = record.employee?.id ?? person?.input.employeeId;
  if (explicitId) {
    const existing = await db.get<Employee>(employeeCollection, explicitId);
    if (!existing) throw new HttpError(409, 'The linked employee no longer exists. Select a current employee before issuing.');
    return {
      record: { ...record, employee: record.employee ?? existing.data },
      writes: [],
      guard: employeeExists(db, explicitId),
    };
  }
  if (!person) return { record, writes: [] };

  const code = ('code' in person ? person.code : '')?.toUpperCase() ?? '';
  const match = await matchIssuedEmployee(db, { ...person, code });
  if (match.employee) {
    if ((retainership || 'employeeCode' in person.input) && code && match.employee.code.toUpperCase() !== code) {
      throw new HttpError(409, 'This person already has an Employee ID. Use that ID or select their employee profile.');
    }
    return {
      record: { ...record, employee: match.employee, input: { ...record.input, employeeId: match.employee.id } },
      writes: [], guard: match.guard,
    };
  }

  const employeeCode = code || await nextEmployeeCode(db);
  const id = await employeeRecordId(db, employeeCode);
  const project = record.module === 'agreements' && record.projectId
    ? (await db.get<ModuleRecord<'projects'>>('portal_projects', record.projectId))?.data : undefined;
  const fields = employeeSchema.parse({
    code: employeeCode, name: person.name, title: person.title, department: person.department || 'Not recorded',
    location: person.location.slice(0, 120) || 'Not recorded', manager: project?.input.manager || 'Unassigned',
    project: record.projectTitle || 'Unassigned', projectId: project?.id, joiningDate: person.joiningDate, status: 'Active',
    phone: person.phone, email: person.email, dateOfBirth: 'dateOfBirth' in person ? person.dateOfBirth : undefined,
    emergencyContact: 'emergencyContact' in person ? person.emergencyContact : undefined,
    compensation: { model: 'fixed', base: person.base, housing: person.housing, allowances: person.allowances },
  });
  const employee: Employee = { ...fields, id, revision: crypto.randomUUID() };
  const writes = newEmployeeWrites(staff, employee);
  if (project) {
    const assignmentId = crypto.randomUUID();
    writes.push({ collection: 'portalAssignments', id: assignmentId, data: {
      id: assignmentId, employeeId: id, employeeName: employee.name, projectId: project.id, projectTitle: project.title,
      previousProjectId: null, assignedAt: record.updatedAt, assignedBy: staff.uid,
    } });
  }
  return {
    record: { ...record, employee, input: { ...record.input, employeeId: id } },
    writes,
    guard: match.guard, codeGuard: guardEmployeeCode(db, employeeCode, id),
  };
}
