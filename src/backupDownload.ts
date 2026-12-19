import { backupManifestFile, type BackupSummary, type BackupSnapshot, type BackupFrame } from '../shared/system';
import { backupWorkbook } from './backupWorkbook';
import { zipWriter } from './zip';

/** Build the workbook and ZIP from one response, retaining each PDF as a Blob rather than buffering the response twice. */
export async function buildBackupZip(bundle: ReadableStream<Uint8Array>) {
  const error = () => new Error('The backup download was incomplete. Try again.');
  const reader = bundle.getReader();
  const decoder = new TextDecoder();
  const files = new Set<string>();
  const parts: BlobPart[] = [];
  let zip: ReturnType<typeof zipWriter> | undefined;
  let summary: BackupSummary | undefined;
  let pending: Uint8Array = new Uint8Array();
  async function take(length: number, allowEnd = false) {
    const bytes = new Uint8Array(length);
    let offset = 0;
    while (offset < length) {
      if (!pending.length) {
        const chunk = await reader.read();
        if (chunk.done) {
          if (allowEnd && !offset) return undefined;
          throw error();
        }
        pending = chunk.value;
      }
      const size = Math.min(pending.length, length - offset);
      bytes.set(pending.subarray(0, size), offset);
      pending = pending.subarray(size);
      offset += size;
    }
    return bytes;
  }

  try {
    for (let prefix = await take(4, true); prefix; prefix = await take(4, true)) {
      const headerSize = new DataView(prefix.buffer).getUint32(0);
      if (!headerSize || headerSize > 4096 || files.has(backupManifestFile)) throw error();
      const { name, size } = JSON.parse(decoder.decode(await take(headerSize))) as BackupFrame;
      if (!Number.isSafeInteger(size) || size <= 0 || size > 32 * 1024 * 1024 || files.has(name)) throw error();
      const data = (await take(size))!;
      if (!zip) {
        if (name !== 'backup.json') throw error();
        const snapshot = JSON.parse(decoder.decode(data)) as BackupSnapshot;
        if (snapshot.app !== 'ah-dashboard' || snapshot.format !== 2) throw error();
        zip = zipWriter(new Date(snapshot.exportedAt));
        parts.push(...zip.addBlob(name, data));
        parts.push(...zip.add({ name: 'backup.xlsx', data: backupWorkbook(snapshot) }) as BlobPart[]);
      } else {
        if (name === backupManifestFile) {
          const manifest = JSON.parse(decoder.decode(data)) as { summary?: BackupSummary };
          summary = manifest.summary;
          if (!summary || ![summary.records, summary.pdfsIncluded, summary.issues].every(value => Number.isSafeInteger(value) && value >= 0)
            || summary.pdfsIncluded !== files.size - 1) throw error();
        } else if (!/^pdfs\/\d+-[a-zA-Z0-9_-]+\.pdf$/.test(name)) throw error();
        parts.push(...zip.addBlob(name, data));
      }
      files.add(name);
    }
  } catch (failure) {
    await reader.cancel().catch(() => {});
    throw failure;
  } finally {
    reader.releaseLock();
  }
  if (!zip || !summary) throw error();
  return { archive: new Blob([...parts, ...zip.finish() as BlobPart[]], { type: 'application/zip' }), summary };
}
