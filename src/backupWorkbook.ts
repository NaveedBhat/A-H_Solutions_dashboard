import type { BackupSnapshot } from '../shared/system';
import { buildZip } from './zip';

const contentTypes = 'http://schemas.openxmlformats.org/package/2006/content-types';
const packageRelations = 'http://schemas.openxmlformats.org/package/2006/relationships';
const officeRelations = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const title = (key: string) => key.replace(/^portal_?/, '').replace(/([a-z])([A-Z])/g, '$1 $2')
  .replace(/[-_]/g, ' ').replace(/^./, letter => letter.toUpperCase());
const xml = (value: string) => value.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '\ufffd').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

type Cell = string | number | boolean;
function flatten(data: object, prefix = '', fields: Record<string, Cell> = Object.create(null)) {
  for (const [key, value] of Object.entries(data)) {
    const field = prefix + key.replace(/~/g, '~0').replace(/\//g, '~1');
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) flatten(value, field + '/', fields);
    else if (value !== null) fields[field] = Array.isArray(value) ? JSON.stringify(value) : value;
  }
  return fields;
}

function columnName(index: number) {
  let label = '';
  for (let number = index + 1; number > 0; number = Math.floor((number - 1) / 26)) {
    label = String.fromCharCode(65 + (number - 1) % 26) + label;
  }
  return label;
}

function cell(value: Cell, address: string, header = false) {
  if (typeof value === 'number' && (Number.isSafeInteger(value) ? Math.abs(value) < 1e15 : !Number.isInteger(value))) {
    return `<c r="${address}"><v>${value}</v></c>`;
  }
  if (typeof value === 'boolean') return `<c r="${address}" t="b"><v>${Number(value)}</v></c>`;
  const text = String(value);
  const displayed = text.length > 32_767 ? text.slice(0, 32_740) + '… See backup.json' : text;
  return `<c r="${address}"${header ? ' s="1"' : ''} t="inlineStr"><is><t xml:space="preserve">${xml(displayed)}</t></is></c>`;
}

function worksheet(headers: string[], rows: Record<string, Cell>[], fields: string[]) {
  const columns = fields.map((_, index) => columnName(index));
  const positions = new Map(fields.map((key, index) => [key, index]));
  const last = columns.at(-1)! + (rows.length + 1);
  const header = headers.map((name, index) => cell(name, columns[index] + '1', true)).join('');
  const data = rows.map((row, index) => {
    const number = index + 2;
    const values = Object.entries(row).flatMap(([key, value]) => {
      const index = positions.get(key);
      return index === undefined ? [] : [{ index, value }];
    }).sort((a, b) => a.index - b.index);
    return `<row r="${number}">${values.map(({ index, value }) => cell(value, columns[index] + number)).join('')}</row>`;
  }).join('');
  return `<worksheet xmlns="${spreadsheet}"><dimension ref="A1:${last}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
    <cols><col min="1" max="${fields.length}" width="26" customWidth="1"/></cols><sheetData><row r="1">${header}</row>${data}</sheetData><autoFilter ref="A1:${last}"/></worksheet>`;
}

export function backupWorkbook(snapshot: BackupSnapshot) {
  const entries = Object.entries(snapshot.collections);
  const sheets = [{
    name: 'Backup index',
    xml: worksheet(['Collection', 'Records', 'Snapshot (UTC)'],
      entries.map(([collection, records]) => ({ collection, records: records.length, exportedAt: snapshot.exportedAt })),
      ['collection', 'records', 'exportedAt']),
  }];
  for (const [collection, records] of entries) {
    if (!records.length) continue;
    const rows = records.map(entry => ({ ...flatten(entry.data), '/id': entry.id, '/sortAt': entry.sortAt }));
    const fields = [...new Set(rows.flatMap(row => Object.keys(row)))].filter(key => !key.startsWith('/')).sort();
    // Excel has 16,384 columns. The JSON remains the complete source for restoring records.
    fields.length = Math.min(fields.length, 16_382);
    let name = title(collection).slice(0, 31);
    if (sheets.some(sheet => sheet.name.toLowerCase() === name.toLowerCase())) name = name.slice(0, 25) + ' ' + sheets.length;
    sheets.push({ name, xml: worksheet(['Record ID', 'Sort timestamp', ...fields], rows, ['/id', '/sortAt', ...fields]) });
  }
  const worksheetParts = sheets.map((sheet, index) => ({ ...sheet, id: index + 1 }));
  const parts: [string, string][] = [
    ['[Content_Types].xml', `<Types xmlns="${contentTypes}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
      ${worksheetParts.map(({ id }) => `<Override PartName="/xl/worksheets/sheet${id}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `<Relationships xmlns="${packageRelations}"><Relationship Id="rId1" Type="${officeRelations}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<workbook xmlns="${spreadsheet}" xmlns:r="${officeRelations}"><sheets>${worksheetParts.map(({ id, name }) => `<sheet name="${xml(name)}" sheetId="${id}" r:id="rId${id}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<Relationships xmlns="${packageRelations}">${worksheetParts.map(({ id }) => `<Relationship Id="rId${id}" Type="${officeRelations}/worksheet" Target="worksheets/sheet${id}.xml"/>`).join('')}
      <Relationship Id="rIdStyles" Type="${officeRelations}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `<styleSheet xmlns="${spreadsheet}">
      <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts>
      <fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF153049"/><bgColor indexed="64"/></patternFill></fill></fills>
      <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ...worksheetParts.map(({ id, xml }): [string, string] => [`xl/worksheets/sheet${id}.xml`, xml]),
  ];
  const encoder = new TextEncoder();
  return buildZip(parts.map(([name, data]) => ({ name, data: encoder.encode('<?xml version="1.0" encoding="UTF-8"?>' + data) })), new Date(snapshot.exportedAt));
}
