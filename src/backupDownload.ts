import { backupManifestFile, type BackupSummary, type BackupSnapshot, type BackupFrame } from '../shared/system';
import { backupWorkbook } from './backupWorkbook';
import { zipWriter } from './zip';

/** Build the workbook and ZIP locally from one authenticated backup response. */
export async function buildBackupZip(bundle: Blob) {
  const error = () => new Error('The backup download was incomplete. Try again.');
  const files = new Set<string>();
  const parts: BlobPart[] = [];
  let zip: ReturnType<typeof zipWriter> | undefined;
  let summary: BackupSummary | undefined;
  let offset = 0;
  while (offset < bundle.size) {
    if (offset + 4 > bundle.size || files.has(backupManifestFile)) throw error();
    const headerSize = new DataView(await bundle.slice(offset, offset + 4).arrayBuffer()).getUint32(0);
    offset += 4;
    if (!headerSize || headerSize > bundle.size - offset) throw error();
    const { name, size } = JSON.parse(await bundle.slice(offset, offset + headerSize).text()) as BackupFrame;
    offset += headerSize;
    if (!Number.isSafeInteger(size) || size <= 0 || size > bundle.size - offset || files.has(name)) throw error();
    const file = bundle.slice(offset, offset + size);
    offset += size;
    if (!zip) {
      if (name !== 'backup.json') throw error();
      const snapshot = JSON.parse(await file.text()) as BackupSnapshot;
      if (snapshot.app !== 'ah-dashboard' || snapshot.format !== 2) throw error();
      zip = zipWriter(new Date(snapshot.exportedAt));
      parts.push(...zip.add({ name, data: new Uint8Array(await file.arrayBuffer()) }) as BlobPart[]);
      parts.push(...zip.add({ name: 'backup.xlsx', data: backupWorkbook(snapshot) }) as BlobPart[]);
    } else {
      if (name === backupManifestFile) {
        const manifest = JSON.parse(await file.text()) as { summary?: BackupSummary };
        summary = manifest.summary;
        if (!summary || ![summary.records, summary.pdfsIncluded, summary.issues].every(value => Number.isSafeInteger(value) && value >= 0)
          || summary.pdfsIncluded !== files.size - 1) throw error();
      } else if (!/^pdfs\/\d+-[a-zA-Z0-9_-]+\.pdf$/.test(name)) throw error();
      parts.push(...zip.add({ name, data: new Uint8Array(await file.arrayBuffer()) }) as BlobPart[]);
    }
    files.add(name);
  }
  if (!zip || !summary) throw error();
  return { archive: new Blob([...parts, ...zip.finish() as BlobPart[]], { type: 'application/zip' }), summary };
}
