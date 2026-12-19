import type { jsPDF } from 'jspdf';
import { drawLetterhead } from './letterhead';
import { color, documentTableRow, employeeDocumentReference, footer, page, signatureBlockHeight, signatures } from './layout';
import { documentFont } from './typefaces';

type Field = [label: string, value: string];
type Clause = { heading: string; lines: string[] };

export type AgreementPages = {
  retainership?: { reference: string; issueDate: string; notes?: string };
  name: string;
  employeeCode?: string;
  issueDate?: string;
  address?: string;
  subtitle: string;
  salutation?: string;
  opening: string;
  summary: Field[];
  roleTerms: Clause[];
  policy: Clause[];
  particulars: Field[];
  fullWidthParticulars: Field[];
  table?: { title: string; columns: string[]; rows: string[][]; note?: string };
  settlement: Clause[];
  acceptance: string;
};

type Item = { height: number; draw: (y: number) => void };
const sectionStart = 42;
const sectionBottom = page.bottom + 2;

export function drawAgreement(pdf: jsPDF, logo: Uint8Array, title: string, data: AgreementPages, id: string, draft: boolean, signature?: Uint8Array, stamp?: Uint8Array) {
  const font = documentFont(pdf);
  const retainer = data.retainership;
  const acceptanceTitle = retainer ? 'PARTICULARS, COMPENSATION & SIGNATURES' : data.table ? 'Particulars, compensation & acceptance' : 'Particulars, payout & acceptance';
  let y = sectionStart;
  const sample = id.startsWith('sample-');

  function start(first: boolean) {
    if (!first) pdf.addPage();
    drawLetterhead(pdf, logo, { department: 'Connecting Businesses. Empowering Growth.',
      reference: employeeDocumentReference(retainer?.reference || ('AH / ' + (sample ? id.slice(7) : id).slice(0, 12).toUpperCase()), data.employeeCode),
      compactReference: true, draft,
      draftLabel: sample ? 'SAMPLE / DRAFT' : undefined });
    y = sectionStart;
  }

  function fontStyle(size: number, bold: boolean, ink: string) {
    pdf.setFont(font, bold ? 'bold' : 'normal').setFontSize(size).setTextColor(ink);
  }

  function text(value: string, size: number, bold: boolean, after = 1.5, ink = bold ? color.navy : color.ink): Item[] {
    fontStyle(size, bold, ink);
    const lines = pdf.splitTextToSize(value, page.width) as string[];
    const lineHeight = size * .4;
    return lines.map((line, index) => ({
      height: lineHeight + (index === lines.length - 1 ? after : 0),
      draw: top => { fontStyle(size, bold, ink); pdf.text(line, page.left, top + size * .31); },
    }));
  }

  function keep(items: Item[]): Item {
    return {
      height: items.reduce((total, item) => total + item.height, 0),
      draw(top) {
        for (const item of items) {
          item.draw(top);
          top += item.height;
        }
      },
    };
  }

  function paragraph(clause: Clause, size: number): Item[] {
    const heading = text(clause.heading, size + .35, true, .3);
    const body = clause.lines.flatMap(line => text(line, size, false));
    return [...heading.slice(0, -1), keep([...heading.slice(-1), ...body.slice(0, 1)]), ...body.slice(1)];
  }

  function row(values: string[], widths: number[], header = false, emphasis = false): Item {
    const measured = documentTableRow(pdf, values, widths, { header, emphasis, paddingY: 1 });
    return { height: measured.height, draw: top => measured.draw(top) };
  }

  function grid(entries: Field[]): Item[] {
    const widths = [page.width * .42, page.width * .58];
    const head = row(['Particulars', 'Details'], widths, true);
    const rows = entries.map(field => row(field, widths));
    if (!rows.length) return [];
    const before: Item = { height: 2.5, draw() {} };
    const after: Item = { height: 4, draw() {} };
    return rows.length === 1
      ? [keep([before, head, rows[0], after])]
      : [keep([before, head, rows[0]]), ...rows.slice(1, -1), keep([rows.at(-1)!, after])];
  }

  function tableItems(table: NonNullable<AgreementPages['table']>, size: number): Item[] {
    const leftWidth = page.width * .37;
    const widths = table.columns.map((_, index) => index ? (page.width - leftWidth) / (table.columns.length - 1) : leftWidth);
    return [
      keep([...text(table.title, 10, true), row(table.columns, widths, true),
        ...table.rows.map((values, index) => row(values, widths, false, index === table.rows.length - 1))]),
      { height: 4, draw() {} },
      ...(table.note ? text(table.note, size, true) : []),
    ];
  }

  function terms(size: number) {
    return [
      ...(data.issueDate ? text(data.issueDate, 10, true, .5) : []),
      ...text(data.name, 10, true, .5),
      ...(data.address ? text(data.address, 10, true, 4) : []),
      ...(data.salutation ? text(data.salutation, 10, true, 3) : []),
      ...text('Subject: ' + title, 10, true, 2),
      ...text(data.subtitle, 9, true, 2.5, color.muted),
      ...text(data.opening, size, false, 2.3),
      ...(!retainer ? grid(data.summary) : []),
      ...data.roleTerms.flatMap(clause => paragraph(clause, size)),
      ...text(retainer ? 'COMPANY POLICY:' : 'Company policy', size + 2, true),
      ...data.policy.flatMap(clause => paragraph(clause, size)),
    ];
  }

  function acceptance(size: number) {
    const signatureItem: Item = {
      height: signatureBlockHeight(pdf, data.name, retainer?.reference, !draft && Boolean(stamp)) + 4,
      draw(top) { signatures(pdf, top + 3, { employee: data.name, image: draft ? undefined : signature, stamp: draft ? undefined : stamp, issueDate: data.issueDate, retainer }); },
    };
    const settlementItems = data.settlement.flatMap(clause => paragraph(clause, size));
    const engagementNotes = retainer?.notes?.trim();
    const declaration = text(data.acceptance, size, false, 2.5);
    return [
      ...text(acceptanceTitle, 13, true, 2.5),
      ...(retainer ? text('RETAINER PARTICULARS & ENGAGEMENT DETAILS', size + 1.6, true) : []),
      ...grid(data.particulars),
      ...data.fullWidthParticulars.flatMap(([label, value]) => paragraph({ heading: label, lines: [value] }, size)),
      ...(retainer ? [
        ...settlementItems,
        ...text('COMPENSATION / RETAINERSHIP SALARY STRUCTURE', size + 1.6, true),
        ...grid(data.summary),
        ...text('Verification Note: Any personal sheet/report maintained by the employee/retainer is solely for self-maintenance and is NOT valid for actual or payable activation count.', size, false),
        ...(engagementNotes ? paragraph({ heading: 'Additional Engagement Notes', lines: [engagementNotes] }, size) : []),
        ...declaration.slice(0, -1),
        keep([...declaration.slice(-1), ...text('ACCEPTANCE & SIGN-OFF', size + 1.6, true), signatureItem]),
      ] : [
        ...(data.table ? tableItems(data.table, size) : grid(data.summary)),
        ...settlementItems,
        ...text('Acceptance', size + 1.6, true),
        ...declaration.slice(0, -1),
        keep([...declaration.slice(-1), signatureItem]),
      ]),
    ];
  }

  function drawPart(first: boolean, layout: (size: number) => Item[], continuation: string) {
    if (first || y + 38 > sectionBottom) start(first);
    else y += 6;
    const items = layout(9);
    for (const item of items) {
      if (y + item.height > sectionBottom) {
        start(false);
        for (const heading of text(continuation, 12, true, 2.5)) {
          heading.draw(y);
          y += heading.height;
        }
      }
      item.draw(y);
      y += item.height;
    }
  }

  drawPart(true, terms, title + ' · continued');
  drawPart(false, acceptance, 'Particulars and acceptance · continued');
  footer(pdf, { singleRegistration: true, pageText: retainer ? pageNumber => pageNumber === pdf.getNumberOfPages()
    ? 'Address: Srinagar, Jammu&Kashmir India 190018 | +91 9103547706 | hr@ahsolutions.in | ahsolutions.in | UDYAM-JK-21-0058875'
    : 'A&H Solutions · Confidential Agreement Document' : undefined });
}
