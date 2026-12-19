import { documentFontPaths, type DocumentFonts } from '../documents/typefaces';
import { documentLogoPath } from '../documents/letterhead';
import { isLocalDemo, type Env } from './environment';
import { HttpError } from './http';

export async function loadDocumentLogo(env: Env, url: string): Promise<Uint8Array> {
  const asset = await env.ASSETS.fetch(new Request(new URL(documentLogoPath, url)));
  if (!asset.ok || !asset.headers.get('Content-Type')?.startsWith('image/png')) {
    throw new Error('Document logo unavailable.');
  }
  return new Uint8Array(await asset.arrayBuffer());
}

// Existing local test stores contain this solid PNG. Keep the signature line blank in demo PDFs.
const demoSignatureFixture = atob('iVBORw0KGgoAAAANSUhEUgAAACAAAAAICAIAAAAX52r4AAAAFklEQVR4nGMQUXCgKWIYtWDUgsFvAQCxSXQB2OwqHAAAAABJRU5ErkJggg==');
const transparentSignature = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=';

export async function loadIssuanceSignature(env: Env, draft: boolean): Promise<Uint8Array | undefined> {
  if (draft) return undefined;
  const key = env.DIRECTOR_SIGNATURE_KEY;
  if (!key) throw new HttpError(503, 'The company signature is missing. Ask an administrator to configure it, then retry issuance.');

  if (!/^private\/signatures\/[a-z0-9-]+\.png$/.test(key)) {
    throw new HttpError(503, 'The company signature is misconfigured. Ask an administrator to check it, then retry issuance.');
  }
  const object = await env.DOCUMENTS.get(key);
  if (!object || object.size > 256 * 1024) {
    throw new HttpError(503, 'The company signature is unavailable. Ask an administrator to restore it, then retry issuance.');
  }
  const signature = new Uint8Array(await object.arrayBuffer());
  const pngHeader = [137, 80, 78, 71, 13, 10, 26, 10];
  if (!pngHeader.every((value, index) => signature[index] === value)) {
    throw new HttpError(503, 'The company signature is invalid. Ask an administrator to restore the PNG, then retry issuance.');
  }
  if (isLocalDemo(env) && signature.length === demoSignatureFixture.length &&
      signature.every((byte, index) => byte === demoSignatureFixture.charCodeAt(index))) {
    return Uint8Array.from(atob(transparentSignature), character => character.charCodeAt(0));
  }
  return signature;
}

export async function loadCompanyStamp(env: Env, draft = false, telecaller = false): Promise<Uint8Array | undefined> {
  if (draft) return undefined;
  const key = env.COMPANY_STAMP_KEY || 'private/stamps/company-v1.png';
  if (!/^private\/stamps\/[a-z0-9-]+\.png$/.test(key)) {
    throw new HttpError(503, 'The company stamp is misconfigured. Ask an administrator to check it, then retry.');
  }
  const override = telecaller ? await env.DOCUMENTS.get('private/stamps/political-survey-telecaller.png') : null;
  const object = override ?? await env.DOCUMENTS.get(key);
  if (!object || object.size > 2 * 1024 * 1024) {
    throw new HttpError(503, 'The company stamp is unavailable. Ask an administrator to restore it, then retry.');
  }
  const stamp = new Uint8Array(await object.arrayBuffer());
  const pngHeader = [137, 80, 78, 71, 13, 10, 26, 10];
  if (!pngHeader.every((value, index) => stamp[index] === value)) {
    throw new HttpError(503, 'The company stamp is invalid. Ask an administrator to restore the PNG, then retry.');
  }
  return stamp;
}

export async function loadDocumentFonts(env: Env, url: string, template?: string): Promise<DocumentFonts | undefined> {
  if (!template?.endsWith('-v2')) return undefined;
  async function read(path: string) {
    const asset = await env.ASSETS.fetch(new Request(new URL(path, url)));
    if (!asset.ok || asset.headers.get('Content-Type')?.startsWith('text/')) throw new Error('Document typeface unavailable.');
    return new Uint8Array(await asset.arrayBuffer());
  }
  return Promise.all([read(documentFontPaths[0]), read(documentFontPaths[1])]);
}
