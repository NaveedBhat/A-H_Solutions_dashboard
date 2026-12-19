import { loadCompanyStamp, loadDocumentFonts, loadDocumentLogo, loadIssuanceSignature } from './documentBrand';
import { publishedTemplates } from './templates';
import { renderOperationsPdf } from '../documents/operationsPdf';
import { nextOfferState, type OfferAction, type OfferState, type Staff } from '../shared/domain';
import { type ModuleInput, type ModuleRecord } from '../shared/modules';
import { checkUploadedPdf, mirrorPdf, preservePdf, type UploadedPdf } from './archive';
import { isLocalDemo, serverPdf, type Env } from './environment';
import { database, WriteConflict } from './database';
import { HttpError } from './http';
import { audit } from './offers';
import { supersedePrevious } from './documentVersions';
import { payrollWrite, requirePayrollLock } from './payrollRuns';
import { linkIssuedEmployee } from './issuedEmployee';
import { isSurveyLetterModule } from '../shared/fieldSurvey';

export async function modulePdf(env: Env, request: Request, record: ModuleRecord, draft: boolean) {
  const [logo, signature, fonts, stamp, templates] = await Promise.all([
    loadDocumentLogo(env, request.url),
    loadIssuanceSignature(env, draft),
    loadDocumentFonts(env, request.url, record.template),
    loadCompanyStamp(env, draft, record.module === 'political-survey-telecaller'),
    publishedTemplates(database(env)),
  ]);
  return renderOperationsPdf(record, logo, draft, signature, fonts, templates, stamp);
}

export async function applyDocumentAction(env: Env, request: Request, staff: Staff, collection: string, id: string, action: OfferAction, uploaded?: UploadedPdf) {
  const db = database(env);
  let stored = await db.get<ModuleRecord>(collection, id);
  if (!stored) throw new HttpError(404, 'Document record was not found.');
  const payroll = stored.data.module === 'payslips';
  const role = payroll && staff.role === 'payroll' ? 'hr' : staff.role;
  const next = nextOfferState(stored.data.state as OfferState, action, role, payroll);
  if (!next) throw new HttpError(409, 'That action is unavailable for this role or document state.');
  if (stored.data.state === 'issued') return stored.data;
  if (stored.data.module === 'political-survey-telecaller' && stored.data.state !== 'issuing'
    && !(stored.data.input as ModuleInput<'political-survey-telecaller'>).assignedLocation?.trim()) {
    throw new HttpError(400, 'Enter the assigned State, Region or Location before sending this letter for approval or issuing it.');
  }
  const now = new Date().toISOString();
  const period = payroll ? (stored.data.input as ModuleInput<'payslips'>).period : undefined;
  const save = async (record: ModuleRecord, updateTime: string, events: string[], employee?: Awaited<ReturnType<typeof linkIssuedEmployee>>) => db.commit([
    ...(employee?.writes ?? []),
    { collection, id, updateTime, data: record }, ...events.map(event => audit(staff, record.module + ':' + event, id)),
    ...(period && next !== 'issuing' ? await payrollWrite(db, period, Boolean(record.replacesId)) : []),
    ...(record.state === 'issued' ? await supersedePrevious(db, collection, { ...record, state: 'issued' }) : []),
  ], employee?.guard, employee?.codeGuard ? [employee.codeGuard] : []);

  if (next !== 'issuing') {
    const update = {
      ...stored.data, state: next, updatedAt: now,
      ...(action === 'approve' ? { reviewedBy: staff.uid, reviewedAt: now } : {}),
    };
    await save(update, stored.updateTime, [next]);
    return update;
  }
  if (!isLocalDemo(env) && env.DOCUMENT_TEMPLATES_APPROVED !== 'true') {
    throw new HttpError(403, 'Official issuance is disabled until these templates are approved for production.');
  }
  if (period) await requirePayrollLock(db, period);
  const approving = stored.data.state === 'draft' || stored.data.state === 'review';
  const enrollsEmployee = ['agreements', 'field-survey', 'political-survey-telecaller'].includes(stored.data.module);
  // Check ambiguous details before reserving a draft so it can still be corrected.
  const enrollment = enrollsEmployee ? await linkIssuedEmployee(db, staff, stored.data) : undefined;
  if (stored.data.state !== 'issuing') {
    try {
      await save({
        ...stored.data, state: 'issuing', issuedAt: now, issuedBy: staff.uid, updatedAt: now,
        // Primary payslip IDs can be reused after deletion, so each issuance needs its own storage key.
        ...(payroll ? { objectKey: `payslips/${id}-${crypto.randomUUID()}.pdf` } : {}),
        ...(approving ? { reviewedBy: staff.uid, reviewedAt: now } : {}),
      }, stored.updateTime, approving ? ['approved', 'reserve-issuance'] : ['reserve-issuance']);
    } catch (error) { if (!(error instanceof WriteConflict)) throw error; }
    stored = await db.get<ModuleRecord>(collection, id);
    if (!stored) throw new HttpError(404, 'Document record was not found.');
  }
  if (stored.data.state === 'issued') return stored.data;
  if (stored.data.state !== 'issuing' || !stored.data.template) throw new WriteConflict();
  const record = stored.data;
  // Without the paid plan the browser builds the official copy and uploads it; the issue is reserved and waits for that upload.
  if (!serverPdf(env) && !uploaded) {
    return { ...record, employee: enrollment?.record.employee ?? record.employee };
  }
  // The archive is complete. Only this final D1 transaction may add an employee or link the issued record.
  let employee = enrollment;
  for (let attempt = 0; attempt < 2; attempt++) {
    const document = { ...record, employee: employee?.record.employee ?? record.employee,
      input: employee?.record.input ?? record.input };
    const surveyCode = isSurveyLetterModule(record.module) ? document.employee?.code : undefined;
    if (uploaded) await checkUploadedPdf(uploaded, id, record.template ?? '', surveyCode);
    // If a concurrent enrollment changes the selected code, reuse only a PDF rendered for that code.
    const objectKey = record.objectKey ?? `${record.module}/${id}${surveyCode ? '-' + surveyCode : ''}.pdf`;
    const checksum = await preservePdf(env, objectKey, record.template!, async () => uploaded ? uploaded.bytes : modulePdf(env, request, document, false));
    await mirrorPdf(env, objectKey);
    const issued = { ...document, state: 'issued' as const, objectKey, checksum, updatedAt: now };
    try {
      await save(issued, stored.updateTime, ['issued'], employee);
      return issued;
    } catch (error) {
      if (!(error instanceof WriteConflict)) throw error;
      const latest = await db.get<ModuleRecord>(collection, id);
      if (latest?.data.state === 'issued') return latest.data;
      if (!enrollsEmployee || latest?.updateTime !== stored.updateTime || attempt > 0) throw error;
      employee = await linkIssuedEmployee(db, staff, record);
    }
  }
  throw new WriteConflict();
}
