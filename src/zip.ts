/**
 * A small ZIP writer for the full report. Files are stored as they are (no compression: CSV files are small), with names in UTF-8
 * and the correct checksums, so every unzip tool opens the result.
 */
const table = (() => {
  const values: number[] = [];
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; values.push(c >>> 0); }
  return values;
})();
export function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = table[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export type ZipFile = { name: string; data: Uint8Array };

export function buildZip(files: ZipFile[], now = new Date()): Uint8Array {
  const text = new TextEncoder();
  const time = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff;
  const day = (((Math.max(now.getFullYear(), 1980) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  const push = (bytes: Uint8Array) => { parts.push(bytes); offset += bytes.length; };
  const header = (size: number) => { const bytes = new Uint8Array(size); return { bytes, view: new DataView(bytes.buffer) }; };

  for (const file of files) {
    const name = text.encode(file.name);
    const crc = crc32(file.data);
    const local = header(30 + name.length);
    local.view.setUint32(0, 0x04034b50, true); local.view.setUint16(4, 20, true); local.view.setUint16(6, 0x0800, true);
    local.view.setUint16(8, 0, true); local.view.setUint16(10, time, true); local.view.setUint16(12, day, true);
    local.view.setUint32(14, crc, true); local.view.setUint32(18, file.data.length, true); local.view.setUint32(22, file.data.length, true);
    local.view.setUint16(26, name.length, true); local.view.setUint16(28, 0, true); local.bytes.set(name, 30);

    const entry = header(46 + name.length);
    entry.view.setUint32(0, 0x02014b50, true); entry.view.setUint16(4, 20, true); entry.view.setUint16(6, 20, true); entry.view.setUint16(8, 0x0800, true);
    entry.view.setUint16(10, 0, true); entry.view.setUint16(12, time, true); entry.view.setUint16(14, day, true);
    entry.view.setUint32(16, crc, true); entry.view.setUint32(20, file.data.length, true); entry.view.setUint32(24, file.data.length, true);
    entry.view.setUint16(28, name.length, true); entry.view.setUint32(42, offset, true); entry.bytes.set(name, 46);
    directory.push(entry.bytes);

    push(local.bytes); push(file.data);
  }
  const start = offset;
  for (const entry of directory) push(entry);
  const end = header(22);
  end.view.setUint32(0, 0x06054b50, true); end.view.setUint16(8, files.length, true); end.view.setUint16(10, files.length, true);
  end.view.setUint32(12, offset - start, true); end.view.setUint32(16, start, true);
  push(end.bytes);

  const out = new Uint8Array(offset);
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}
