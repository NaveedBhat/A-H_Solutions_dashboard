import type { DeployedEmployeeFields } from '../shared/deployedEmployees';
import { deployedReportColors as colors, deployedReportCount, deployedReportHeaders, reportDate } from './deployedEmployeesReport';
import { buildZip } from './zip';

const contentTypes = 'http://schemas.openxmlformats.org/package/2006/content-types';
const packageRelations = 'http://schemas.openxmlformats.org/package/2006/relationships';
const officeRelations = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

const xmlEscape = (value: string) => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function dateCell(value: string) {
  const days = (Date.parse(value) - Date.UTC(1899, 11, 31)) / 86_400_000;
  // Excel's 1900 date system includes a fictitious 29 February.
  return days > 0 ? days + Number(days >= 60) : value;
}

const widths = [32, 22, 21, 29, 29, 33, 21];
const headerRow = 4;
const firstDataCell = 'A' + (headerRow + 1);
const dataStyles = { text: 4, name: 6, date: 8, salary: 10 };

function cell(value: string | number, row: number, column: number, style: number) {
  const address = 'ABCDEFG'[column] + row;
  const tag = '<c r="' + address + '" s="' + style + '"';
  return typeof value === 'number'
    ? tag + '><v>' + value + '</v></c>'
    : tag + ' t="inlineStr"><is><t xml:space="preserve">' + xmlEscape(value) + '</t></is></c>';
}

function rowXml(number: number, height: number, cells: string[]) {
  return '<row r="' + number + '" ht="' + height + '" customHeight="1">' + cells.join('') + '</row>';
}

function banner(number: number, height: number, text: string, style: number) {
  return rowXml(number, height, widths.map((_, column) => cell(column === 0 ? text : '', number, column, style)));
}

function textHeight(value: string, column: number) {
  // Excel column widths are based on a typical glyph; allow room for wide letters and cell indent.
  const capacity = Math.floor((widths[column] - 3) * .83);
  let lines = 1;
  let used = 0;
  for (const word of value.split(/\s+/u)) {
    const length = Array.from(word).reduce((total, character) => total + (
      /[MW@%&]/u.test(character) ? 1.65 : /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(character) ? 1.9 : 1
    ), 0);
    if (used && used + length + 1 > capacity) { lines++; used = 0; }
    if (length > capacity) {
      lines += Math.floor((length - 1) / capacity);
      used = (length - 1) % capacity + 1;
    } else {
      used += length + Number(used > 0);
    }
  }
  return lines * 15 + 7;
}

export function deployedEmployeesWorkbook(records: readonly DeployedEmployeeFields[], date: string) {
  const data = records.map((record, index) => {
    const number = headerRow + index + 1;
    const values = [record.name, record.phone, dateCell(record.joiningDate), record.department, record.location,
      record.compensationModel, record.salary / 100];
    const height = Math.max(23, ...values.map((value, column) => typeof value === 'string' ? textHeight(value, column) : 0));
    const band = index % 2;
    return rowXml(number, height, values.map((value, column) => cell(value, number, column, band + (
      column === 0 ? dataStyles.name : column === 2 && typeof value === 'number' ? dataStyles.date
        : column === 6 ? dataStyles.salary : dataStyles.text
    ))));
  });
  const rows = [
    banner(1, 29, 'A&H SOLUTIONS', 1),
    banner(2, 25, 'Generated ' + reportDate(date) + '   |   ' + deployedReportCount(records.length), 2),
    '<row r="3" ht="9" customHeight="1"/>',
    rowXml(headerRow, 26, deployedReportHeaders.map((title, column) => cell(title, headerRow, column, 3))),
    ...data,
  ].join('');
  const end = 'G' + (headerRow + data.length);
  const files: Record<string, string> = {
    '[Content_Types].xml': `<Types xmlns="${contentTypes}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `<Relationships xmlns="${packageRelations}"><Relationship Id="rId1" Type="${officeRelations}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<workbook xmlns="${spreadsheet}" xmlns:r="${officeRelations}"><sheets><sheet name="Deployed employees" sheetId="1" r:id="rId1"/></sheets><definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'Deployed employees'!$1:$${headerRow}</definedName></definedNames></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships xmlns="${packageRelations}"><Relationship Id="rId1" Type="${officeRelations}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${officeRelations}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': reportStyles,
    'xl/worksheets/sheet1.xml': `<worksheet xmlns="${spreadsheet}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${end}"/>
      <sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="${headerRow}" topLeftCell="${firstDataCell}" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="${firstDataCell}" sqref="${firstDataCell}"/></sheetView></sheetViews>
      <sheetFormatPr defaultRowHeight="20"/>
      <cols>${widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('')}</cols>
      <sheetData>${rows}</sheetData><autoFilter ref="A${headerRow}:${end}"/>
      <mergeCells count="2"><mergeCell ref="A1:G1"/><mergeCell ref="A2:G2"/></mergeCells>
      <pageMargins left="0.35" right="0.35" top="0.45" bottom="0.45" header="0.2" footer="0.2"/>
      <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
      <headerFooter><oddFooter>&amp;LA&amp;&amp;H Solutions&amp;RPage &amp;P of &amp;N</oddFooter></headerFooter>
    </worksheet>`,
  };
  const encoder = new TextEncoder();
  return buildZip(Object.entries(files).map(([name, value]) => ({ name, data: encoder.encode('<?xml version="1.0" encoding="UTF-8"?>' + value) })));
}

function font(size: number, color: string, bold = false) {
  return `<font>${bold ? '<b/>' : ''}<sz val="${size}"/><color rgb="FF${color}"/><name val="Calibri"/></font>`;
}

function fill(color: string) {
  return `<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`;
}

function format(fontId: number, fillId: number, borderId: number, numFmtId = 0, horizontal = 'left', wrap = false) {
  return `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="${horizontal}" vertical="center" indent="1" wrapText="${Number(wrap)}"/></xf>`;
}

const formats = [
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
  format(1, 2, 2), format(2, 3, 0), format(3, 2, 0),
  ...[0, 3].map(fillId => format(0, fillId, 1, 0, 'left', true)),
  ...[0, 3].map(fillId => format(4, fillId, 1, 0, 'left', true)),
  ...[0, 3].map(fillId => format(0, fillId, 1, 164)),
  ...[0, 3].map(fillId => format(4, fillId, 1, 4, 'right')),
];

const reportStyles = `<styleSheet xmlns="${spreadsheet}">
  <numFmts count="1"><numFmt numFmtId="164" formatCode="dd mmm yyyy"/></numFmts>
  <fonts count="5">${font(11, colors.navy)}${font(13, 'F1D18B', true)}${font(11, colors.slate)}${font(11, colors.white, true)}${font(11, colors.navy, true)}</fonts>
  <fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill(colors.navy)}${fill(colors.alternate)}</fills>
  <borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left/><right/><top/><bottom style="hair"><color rgb="FF${colors.line}"/></bottom><diagonal/></border>
    <border><left/><right/><top/><bottom style="medium"><color rgb="FF${colors.gold}"/></bottom><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="${formats.length}">${formats.join('')}</cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
