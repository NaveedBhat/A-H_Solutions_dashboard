import { backupManifestFile, issuedCollections, type BackupSnapshot, type BackupSummary, type BackupFrame } from '../shared/system';
import { noCache } from './http';
import type { Env } from './environment';

type DocumentRef = { collection: string; id: string; sha256?: string };
type PdfEntry = {
  objectKey: string | null;
  records: DocumentRef[];
  status: 'included' | 'missing' | 'checksum mismatch' | 'unavailable' | 'reference only';
  file?: string;
  sha256?: string;
  source?: 'primary' | 'mirror';
  customMetadata?: Record<string, string>;
};
const pdfHeader = [37, 80, 68, 70, 45]; // %PDF-
const encoder = new TextEncoder();

async function pdfKeys(bucket: R2Bucket | undefined) {
  const keys = new Set<string>();
  if (!bucket) return keys;
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ cursor });
    for (const object of page.objects) if (/\.pdf$/i.test(object.key)) keys.add(object.key);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return keys;
}

async function readPdf(bucket: R2Bucket | undefined, key: string, expected: string[]) {
  try {
    const object = await bucket?.get(key);
    if (!object) return { status: 'missing' } as const;
    const bytes = new Uint8Array(await object.arrayBuffer());
    const sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
      .map(byte => byte.toString(16).padStart(2, '0')).join('');
    const recorded = object.customMetadata?.sha256?.toLowerCase();
    if (!pdfHeader.every((byte, index) => bytes[index] === byte)
      || !expected.every(hash => hash === sha256) || (!expected.length && !recorded)
      || (recorded && recorded !== sha256)) return { status: 'checksum mismatch' } as const;
    return { status: 'included', bytes, sha256, customMetadata: { ...object.customMetadata, sha256 } } as const;
  } catch {
    return { status: 'unavailable' } as const;
  }
}

// Send size-prefixed files so the browser can assemble the ZIP without spending Worker CPU on packaging.
function frame(name: string, data: Uint8Array) {
  const info: BackupFrame = { name, size: data.length };
  const header = encoder.encode(JSON.stringify(info));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, header.length);
  return [length, header, data];
}

async function* backupParts(env: Env, snapshot: BackupSnapshot) {
  const manifest: PdfEntry[] = [];
  const documents = new Map<string, DocumentRef[]>();
  for (const collection of issuedCollections) {
    for (const record of snapshot.collections[collection] ?? []) {
      const data = record.data as { state?: string; localReference?: boolean; objectKey?: string; checksum?: string };
      if (data.state !== 'issued') continue;
      const ref = { collection, id: record.id, sha256: typeof data.checksum === 'string' ? data.checksum.toLowerCase() : undefined };
      if (!data.objectKey || typeof data.objectKey !== 'string') {
        manifest.push({ objectKey: null, records: [ref], status: data.localReference ? 'reference only' : 'missing' });
      } else {
        const refs = documents.get(data.objectKey);
        if (refs) refs.push(ref);
        else documents.set(data.objectKey, [ref]);
      }
    }
  }

  // Include retained originals even when the current register no longer has their record.
  const [primary, mirror] = await Promise.all([pdfKeys(env.DOCUMENTS), pdfKeys(env.BACKUPS)]);
  const keys = [...new Set([...documents.keys(), ...primary, ...mirror])].sort();
  yield* frame('backup.json', encoder.encode(JSON.stringify(snapshot)));

  let pdfsIncluded = 0;
  for (const objectKey of keys) {
    const records = documents.get(objectKey) ?? [];
    const expected = records.flatMap(record => record.sha256 ? [record.sha256] : []);
    // Prefer a known primary object. If the listing found only a mirror, start there.
    const fromMirror = !primary.has(objectKey) && mirror.has(objectKey);
    const first = await readPdf(fromMirror ? env.BACKUPS : env.DOCUMENTS, objectKey, expected);
    let result = first;
    let source: PdfEntry['source'] = fromMirror ? 'mirror' : 'primary';
    if (first.status !== 'included' && (fromMirror || env.BACKUPS)) {
      const fallback = await readPdf(fromMirror ? env.DOCUMENTS : env.BACKUPS, objectKey, expected);
      if (fallback.status === 'included' || first.status === 'missing') result = fallback;
      if (fallback.status === 'included') source = fromMirror ? 'primary' : 'mirror';
    }
    if (result.status === 'included') {
      const basename = objectKey.split('/').at(-1)!.replace(/\.pdf$/i, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 90);
      const file = `pdfs/${++pdfsIncluded}-${basename || 'document'}.pdf`;
      yield* frame(file, result.bytes);
      manifest.push({ objectKey, records, status: 'included', file, sha256: result.sha256, customMetadata: result.customMetadata, source });
    } else manifest.push({ objectKey, records, status: result.status });
  }
  const summary: BackupSummary = {
    records: Object.values(snapshot.collections).reduce((sum, rows) => sum + rows.length, 0),
    pdfsIncluded,
    issues: manifest.filter(({ status }) => status !== 'included' && status !== 'reference only').length,
  };
  yield* frame(backupManifestFile, encoder.encode(JSON.stringify({
    app: snapshot.app, format: 1, exportedAt: snapshot.exportedAt, summary, pdfs: manifest,
  }, null, 2)));
}

export function fullBackup(env: Env, snapshot: BackupSnapshot) {
  const parts = backupParts(env, snapshot);
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await parts.next();
      if (next.done) controller.close();
      else controller.enqueue(next.value);
    },
    async cancel() { await parts.return(undefined); },
  });
  return new Response(body, { headers: {
    ...noCache,
    'Content-Type': 'application/octet-stream',
  } });
}
