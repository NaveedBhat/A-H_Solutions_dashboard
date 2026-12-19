import { type Env } from './environment';
import { HttpError } from './http';

export async function preservePdf(env: Env, key: string, template: string, render: () => Promise<ArrayBuffer>) {
  const bucket = env.DOCUMENTS;
  let object = await bucket.head(key);
  if (!object) {
    const bytes = await render();
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const sha256 = Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
    object = await bucket.put(key, bytes, {
      onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: 'application/pdf' },
      customMetadata: { sha256, template },
    });
    object ??= await bucket.head(key);
  }
  const sha256 = object?.customMetadata?.sha256;
  if (!object || !sha256 || object.customMetadata?.template !== template) {
    throw new HttpError(503, 'The archive is still pending. Retry issuance to resume.');
  }
  return sha256;
}

export async function officialPdf(env: Env, key: string | undefined, checksum: string | undefined) {
  const archive = key && await env.DOCUMENTS.get(key);
  if (!archive || !checksum || archive.customMetadata?.sha256 !== checksum) {
    throw new HttpError(503, 'The issued copy is temporarily unavailable.');
  }
  return archive.body;
}

export type UploadedPdf = { bytes: ArrayBuffer; sha256: string };
const hex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('');
const MAX_PDF = 3 * 1024 * 1024;

/** Reads a PDF the browser built, together with the checksum it computed. */
export async function readUpload(request: Request): Promise<UploadedPdf> {
  const sha256 = (request.headers.get('X-Checksum') ?? '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new HttpError(400, 'The upload is missing its checksum.');
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_PDF) throw new HttpError(413, 'The PDF is too large.');
  const bytes = await request.arrayBuffer();
  return { bytes, sha256 };
}

/** The server cannot rebuild the PDF on the free plan, so it checks the upload is intact and was built for this exact record. */
export async function checkUploadedPdf(upload: UploadedPdf, recordId: string, template: string, employeeCode?: string) {
  const bytes = new Uint8Array(upload.bytes);
  if (bytes.length < 1000 || bytes.length > MAX_PDF) throw new HttpError(413, 'The PDF is the wrong size. Retry issuance.');
  if (String.fromCharCode(...bytes.slice(0, 5)) !== '%PDF-') throw new HttpError(400, 'That file is not a PDF. Retry issuance.');
  if (hex(await crypto.subtle.digest('SHA-256', upload.bytes)) !== upload.sha256) throw new HttpError(400, 'The file was damaged on the way. Retry issuance.');
  const text = new TextDecoder('latin1').decode(bytes);
  if (!text.includes(`AH-STAMP:${recordId}:${template}`)) {
    throw new HttpError(400, 'This PDF was not built for this document. Retry issuance.');
  }
  if (employeeCode && !text.includes(` AH-EMPLOYEE:${employeeCode})`)) {
    throw new HttpError(409, 'The Employee ID changed while issuing this letter. Retry issuance.');
  }
}

/** Copies an issued PDF into the backups bucket (skipped when it is already there and matches). Never blocks issuing: the archive check reports and repairs a missing copy. */
export async function mirrorPdf(env: Env, key: string) {
  if (!env.BACKUPS) return;
  try {
    const source = await env.DOCUMENTS.get(key);
    if (!source) return;
    const copy = await env.BACKUPS.head(key);
    if (copy?.customMetadata?.sha256 && copy.customMetadata.sha256 === source.customMetadata?.sha256) return;
    await env.BACKUPS.put(key, source.body, { httpMetadata: { contentType: 'application/pdf' }, customMetadata: source.customMetadata ?? {} });
  } catch (error) { console.error('PDF backup copy failed', error instanceof Error ? error.name : 'error'); }
}

export async function checkArchivePdf(bucket: R2Bucket | undefined, key: string, checksum: string) {
  const object = await bucket?.get(key);
  if (!object) return { status: 'missing' } as const;
  const bytes = await object.arrayBuffer();
  if (hex(await crypto.subtle.digest('SHA-256', bytes)) !== checksum) return { status: 'damaged' } as const;
  return { status: object.customMetadata?.sha256 === checksum ? 'intact' : 'metadata', bytes, metadata: object.customMetadata } as const;
}

/** Repair uses a copy whose bytes match the checksum recorded at issuance. */
export async function repairPdf(env: Env, key: string, checksum: string): Promise<'ok' | 'restored-main' | 'restored-copy' | 'lost'> {
  const main = await checkArchivePdf(env.DOCUMENTS, key, checksum);
  if (main.status === 'intact' && !env.BACKUPS) return 'ok';
  const mirror = await checkArchivePdf(env.BACKUPS, key, checksum);
  if (main.status === 'intact' && mirror.status === 'intact') return 'ok';
  const source = 'bytes' in main ? main : 'bytes' in mirror ? mirror : undefined;
  if (!source?.bytes) return 'lost';
  const options = { httpMetadata: { contentType: 'application/pdf' }, customMetadata: { ...source.metadata, sha256: checksum } };
  if (main.status !== 'intact') await env.DOCUMENTS.put(key, source.bytes, options);
  if (env.BACKUPS && mirror.status !== 'intact') await env.BACKUPS.put(key, source.bytes, options);
  return main.status === 'intact' ? 'restored-copy' : 'restored-main';
}
