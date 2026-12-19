import type { User } from 'firebase/auth';
import type { Offer, Staff } from '../shared/domain';
import type { ModuleRecord } from '../shared/modules';
import type { TemplateSet } from '../documents/templates';
import { documentFontPaths, documentLogoPath } from '../documents/assetPaths';
import { request } from './client';

/**
 * PDFs are built here, in the staff member's browser, so they never run into the hosting plan's per-request time limit.
 * The server only checks permissions and the upload, stores the file privately and records its checksum.
 */
export type PdfDocument = { kind: 'offers'; record: Offer } | { kind: 'module'; record: ModuleRecord };
const basePath = (doc: PdfDocument) => doc.kind === 'offers' ? `/offers/${doc.record.id}` : `/modules/${doc.record.module}/${doc.record.id}`;

async function fetchAsset(path: string) {
  const response = await fetch(path);
  if (!response.ok || response.headers.get('Content-Type')?.startsWith('text/')) {
    throw new Error('A document file could not be loaded. Check your connection and retry.');
  }
  return new Uint8Array(await response.arrayBuffer());
}

const assets = new Map<string, Promise<Uint8Array>>();
function asset(path: string) {
  const cached = assets.get(path);
  if (cached) return cached;
  const pending = fetchAsset(path).catch(error => {
    assets.delete(path);
    throw error;
  });
  assets.set(path, pending);
  return pending;
}

export async function documentBrand() {
  const [logo, regular, bold] = await Promise.all([asset(documentLogoPath), ...documentFontPaths.map(asset)]);
  return { logo, fonts: [regular, bold] as const };
}

export async function companyStamp(user: User, telecaller = false): Promise<Uint8Array> {
  const path = telecaller ? '/brand/stamp?module=political-survey-telecaller' : '/brand/stamp';
  return new Uint8Array(await (await request(user, path)).arrayBuffer());
}

/** The published wording of every document. Never skipped: an official copy must always use the wording that is currently approved. */
export async function publishedWording(user: User): Promise<TemplateSet> {
  return (await request(user, '/templates/published')).json() as Promise<TemplateSet>;
}

export async function buildPdf(doc: PdfDocument, draft: boolean, signature?: Uint8Array, templates?: TemplateSet | Promise<TemplateSet>, stamp?: Uint8Array): Promise<ArrayBuffer> {
  const [logo, fonts, wording, renderer] = await Promise.all([
    asset(documentLogoPath),
    doc.record.template?.endsWith('-v2') ? Promise.all(documentFontPaths.map(asset)) as Promise<[Uint8Array, Uint8Array]> : undefined,
    templates,
    doc.kind === 'offers' ? import('../documents/offerPdf') : import('../documents/operationsPdf'),
  ]);
  if (doc.kind === 'offers' && 'renderOffer' in renderer) return renderer.renderOffer(doc.record, logo, draft, signature, fonts, wording, stamp);
  if (doc.kind === 'module' && 'renderOperationsPdf' in renderer) return renderer.renderOperationsPdf(doc.record, logo, draft, signature, fonts, wording, stamp);
  throw new Error('The document renderer could not be loaded.');
}

/** What the viewer shows: the stored official copy once issued, otherwise a draft built here (or by the server when it is able to). */
export async function pdfBlob(user: User, staff: Staff, doc: PdfDocument | { kind: 'module-demo'; record: ModuleRecord }): Promise<Blob> {
  if (doc.kind === 'module-demo') {
    return new Blob([await buildPdf({ kind: 'module', record: doc.record }, true, undefined, publishedWording(user))], { type: 'application/pdf' });
  }
  if (doc.kind === 'offers' && doc.record.localReference) {
    return new Blob([await buildPdf(doc, true, undefined, publishedWording(user))], { type: 'application/pdf' });
  }
  if (doc.record.state === 'issued' || staff.pdfMode === 'server') return (await request(user, basePath(doc) + '/pdf')).blob();
  return new Blob([await buildPdf(doc, true, undefined, publishedWording(user))], { type: 'application/pdf' });
}

const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');

/**
 * Second half of issuing. The server has reserved the issue (state "issuing"); the official copy, with the company signature,
 * is built here and uploaded. Safe to repeat: a retry resumes the same reservation and never issues the document twice.
 */
export async function finishIssue<T extends Offer | ModuleRecord>(user: User, doc: PdfDocument): Promise<T> {
  const [signature, stamp, wording] = await Promise.all([
    request(user, '/brand/signature').then(async response => new Uint8Array(await response.arrayBuffer())),
    companyStamp(user, doc.kind === 'module' && doc.record.module === 'political-survey-telecaller'),
    publishedWording(user),
  ]);
  const bytes = await buildPdf(doc, false, signature, wording, stamp);
  const checksum = hex(await crypto.subtle.digest('SHA-256', bytes));
  const response = await fetch('/api' + basePath(doc) + '/file', {
    method: 'POST',
    headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/pdf', 'X-Checksum': checksum },
    body: bytes,
  });
  if (!response.ok) {
    const result = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(result.error ?? 'The PDF could not be saved. Retry issuance.');
  }
  return response.json() as Promise<T>;
}
