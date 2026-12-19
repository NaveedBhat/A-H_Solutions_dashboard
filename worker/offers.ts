import { employeeRecordId } from './employees';
import { loadCompanyStamp, loadDocumentFonts, loadDocumentLogo, loadIssuanceSignature } from './documentBrand';
import { checkUploadedPdf, mirrorPdf, preservePdf, type UploadedPdf } from './archive';
import { HttpError } from './http';
import { renderOffer } from '../documents/offerPdf';
import { nextOfferState, type Offer, type OfferAction, type Staff } from '../shared/domain';
import { database, WriteConflict } from './database';
import { publishedTemplates } from './templates';
import { supersedePrevious } from './documentVersions';
import { isLocalDemo, serverPdf, type Env } from './environment';
import { matchIssuedEmployee, newEmployeeWrites } from './issuedEmployee';

export const offersCollection = 'portalOffers';
/** An Activity log entry, saved together with the change it describes. `detail` is a short note: what changed, or what was deleted. */
export function audit(actor: Pick<Staff, 'uid'>, action: string, recordId: string, detail?: string) {
  return {
    collection: 'portalAudit', id: crypto.randomUUID(),
    data: { actor: actor.uid, action, recordId, at: new Date().toISOString(), ...(detail ? { detail: detail.slice(0, 400) } : {}) },
  };
}

export async function offerBytes(env: Env, req: Request, offer: Offer, draft: boolean) {
  const [logo, signature, fonts, stamp, templates] = await Promise.all([
    loadDocumentLogo(env, req.url),
    loadIssuanceSignature(env, draft),
    loadDocumentFonts(env, req.url, offer.template),
    loadCompanyStamp(env, draft),
    publishedTemplates(database(env)),
  ]);
  return renderOffer(offer, logo, draft, signature, fonts, templates, stamp);
}

export async function applyOfferAction(env: Env, req: Request, staff: Staff, id: string, action: OfferAction, uploaded?: UploadedPdf) {
  const db = database(env);
  let stored = await db.get<Offer>(offersCollection, id);
  if (!stored) throw new HttpError(404, 'Offer letter was not found.');
  const next = nextOfferState(stored.data.state, action, staff.role);
  if (!next) throw new HttpError(409, 'That action is unavailable for this role or document state.');
  if (stored.data.state === 'issued') return stored.data;
  const now = new Date().toISOString();

  if (next !== 'issuing') {
    const offer = { ...stored.data, state: next, updatedAt: now, ...(action === 'approve' ? { approvedBy: staff.uid } : {}) };
    await db.commit([
      { collection: offersCollection, id, updateTime: stored.updateTime, data: offer },
      audit(staff, next, id),
    ]);
    return offer;
  }

  if (!isLocalDemo(env) && env.OFFER_ISSUANCE_ENABLED !== 'true') {
    throw new HttpError(403, 'Official issuance is disabled until the offer template is approved for production.');
  }

  let enrollment = stored.data.employeePending ? await matchIssuedEmployee(db, stored.data.employee) : undefined;
  if (enrollment?.employee && enrollment.employee.status !== 'Active') throw new HttpError(409, 'This employee is not active.');
  const approving = stored.data.state === 'draft' || stored.data.state === 'review';
  if (stored.data.state !== 'issuing') {
    const reservation = {
      ...stored.data,
      ...(enrollment?.employee ? { employee: { ...stored.data.employee, code: enrollment.employee.code } } : {}),
      state: 'issuing', issuedAt: now, issuedBy: staff.uid, updatedAt: now,
      ...(approving ? { approvedBy: staff.uid } : {}),
    };
    try {
      await db.commit([
        { collection: offersCollection, id, updateTime: stored.updateTime, data: reservation },
        ...(approving ? [audit(staff, 'approved', id)] : []),
        audit(staff, 'reserve-issuance', id),
      ]);
    } catch (error) {
      if (!(error instanceof WriteConflict)) throw error;
    }
    stored = await db.get<Offer>(offersCollection, id);
    if (!stored) throw new HttpError(404, 'Offer letter was not found.');
  }
  if (stored.data.state === 'issued') return stored.data;
  if (stored.data.state !== 'issuing') throw new WriteConflict();

  // Without the paid plan the browser builds the official copy and uploads it; the issue is reserved and waits for that upload.
  if (!serverPdf(env) && !uploaded) return stored.data;
  if (uploaded) await checkUploadedPdf(uploaded, id, stored.data.template);
  const key = `offers/${id}.pdf`;
  const sha256 = await preservePdf(env, key, stored.data.template, async () => uploaded ? uploaded.bytes : offerBytes(env, req, stored.data, false));
  await mirrorPdf(env, key);
  const { employeePending, ...reserved } = stored.data;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (enrollment?.employee && enrollment.employee.status !== 'Active') throw new HttpError(409, 'This employee is not active.');
    const engagement = reserved.engagement;
    const person = enrollment && !enrollment.employee
      ? { ...reserved.employee, id: await employeeRecordId(db, reserved.employee.code), revision: crypto.randomUUID(),
          ...(engagement ? { manualEngagementPay: engagement.model === 'retainer'
            ? { model: 'retainer' as const, amount: engagement.amount, target: engagement.monthlyTarget }
            : { model: engagement.model, amount: engagement.amount } } : {}) }
      : undefined;
    const offer: Offer = {
      ...reserved, employee: { ...reserved.employee, id: enrollment?.employee?.id ?? person?.id ?? reserved.employee.id },
      state: 'issued', objectKey: key, checksum: sha256, updatedAt: now,
    };
    try {
      await db.commit([
        ...(person ? newEmployeeWrites(staff, person) : []),
        { collection: offersCollection, id, updateTime: stored.updateTime, data: offer },
        ...await supersedePrevious(db, offersCollection, offer),
        audit(staff, 'issued', id),
      ], enrollment?.guard);
      return offer;
    } catch (error) {
      if (!(error instanceof WriteConflict)) throw error;
      const latest = await db.get<Offer>(offersCollection, id);
      if (latest?.data.state === 'issued' && latest.data.checksum === sha256) return latest.data;
      if (!employeePending || latest?.updateTime !== stored.updateTime || attempt > 0) throw error;
      enrollment = await matchIssuedEmployee(db, stored.data.employee);
    }
  }
  throw new WriteConflict();
}
