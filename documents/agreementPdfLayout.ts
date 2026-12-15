import type { jsPDF } from 'jspdf';
import { drawLetterhead } from './letterhead';
import { color, footer, page, signatureBlockHeight, signatures } from './layout';
import { documentFont } from './typefaces';

type Field = [label: string, value: string];
type Clause = { heading: string; lines: string[] };

export type AgreementPages = {
  retainership?: { reference: string; issueDate: string; notes?: string };
  name: string;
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
const gap = 6;
const sectionStart = 37.5;
const sectionBottom = page.bottom + 2;

export function drawAgreement(pdf: jsPDF, logo: Uint8Array, title: string, data: AgreementPages, id: string, draft: boolean, signature?: Uint8Array, stamp?: Uint8Array) {
  const font = documentFont(pdf);
  const retainer = data.retainership;
  const acceptanceTitle = retainer ? 'PARTICULARS, COMPENSATION & SIGNATURES' : data.table ? 'Particulars, compensation & acceptance' : 'Particulars, payout & acceptance';
  let y = sectionStart;
  const sample = id.startsWith('sample-');

  function start(first: boolean) {
    if (!first) pdf.addPage();
    drawLetterhead(pdf, logo, { department: retainer ? 'Connecting Businesses. Empowering Growth.' : 'HUMAN RESOURCES / AGREEMENTS', reference: retainer ? '' : sample ? id.slice(7).toUpperCase() : 'AH / ' + id.slice(0, 12).toUpperCase(), draft,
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

  function fields(row: Field[], size: number, shaded: boolean): Item {
    const width = (page.width - gap * (row.length - 1)) / row.length;
    fontStyle(size, true, color.ink);
    const lines = row.map(([, value]) => pdf.splitTextToSize(value, width - 6) as string[]);
    const labelHeight = 3.2;
    const lineHeight = size * .41;
    const height = labelHeight + Math.max(...lines.map(value => value.length)) * lineHeight + 3;
    return {
      height: height + .7,
      draw(top) {
        row.forEach(([label], index) => {
          const x = page.left + (width + gap) * index;
          if (shaded) {
            pdf.setFillColor(color.wash).rect(x, top, width, height, 'F');
          } else {
            pdf.setDrawColor(color.line).setLineWidth(.15).line(x, top + height, x + width, top + height);
          }
          fontStyle(size - 1, true, color.muted);
          pdf.text(retainer ? label : label.toUpperCase(), x + 3, top + labelHeight);
          fontStyle(size, true, color.ink);
          lines[index].forEach((line, lineIndex) => pdf.text(line, x + 3, top + labelHeight + lineHeight * (lineIndex + 1)));
        });
      },
    };
  }

  function grid(entries: Field[], size: number, shaded: boolean) {
    const rows: Item[] = [];
    for (let index = 0; index < entries.length; index += 2) rows.push(fields(entries.slice(index, index + 2), size, shaded));
    return rows;
  }

  function tableItems(table: NonNullable<AgreementPages['table']>, size: number): Item[] {
    const titleItems = text(table.title, size + 2, true);
    const labelWidth = 59;
    const otherWidth = (page.width - labelWidth) / (table.columns.length - 1);
    function row(values: string[], header: boolean, total: boolean): Item {
      const widths = values.map((_, index) => index === 0 ? labelWidth : otherWidth);
      fontStyle(size, header || total, color.ink);
      const lines = values.map((value, index) => pdf.splitTextToSize(value, widths[index] - gap) as string[]);
      const lineHeight = size * .4;
      const height = Math.max(...lines.map(value => value.length)) * lineHeight + 2.6;
      return {
        height,
        draw(top) {
          pdf.setFillColor(header ? color.navy : total ? color.wash : '#ffffff').rect(page.left, top, page.width, height, 'F');
          fontStyle(size, header || total, header ? '#ffffff' : color.ink);
          let x = page.left;
          lines.forEach((cell, index) => {
            const align = index ? 'right' : 'left';
            cell.forEach((line, lineIndex) => pdf.text(line, index ? x + widths[index] - 3 : x + 3,
              top + 1 + lineHeight * (lineIndex + 1), { align }));
            x += widths[index];
          });
          pdf.setDrawColor(color.line).setLineWidth(.15).line(page.left, top + height, page.right, top + height);
        },
      };
    }
    const first = row(table.rows[0], false, table.rows.length === 1);
    return [keep([...titleItems, row(table.columns, true, false), first]),
      ...table.rows.slice(1).map((values, index) => row(values, false, index === table.rows.length - 2)),
      ...(table.note ? text(table.note, size, true) : [])];
  }

  function terms(size: number) {
    return [
      ...text(title, 18, true, 1.6),
      ...text(data.subtitle, size + .05, true, 2.5, color.muted),
      ...(data.salutation ? text(data.salutation, size, true, 1.6) : []),
      ...text(data.opening, size, false, 2.3),
      ...(!retainer ? grid(data.summary, size, true) : []),
      ...data.roleTerms.flatMap(clause => paragraph(clause, size)),
      ...text(retainer ? 'COMPANY POLICY:' : 'Company policy', size + 2, true),
      ...data.policy.flatMap(clause => paragraph(clause, size)),
    ];
  }

  function acceptance(size: number) {
    const signatureItem: Item = {
      height: signatureBlockHeight(pdf, data.name, retainer?.reference) + 4,
      draw(top) { signatures(pdf, top + 3, { employee: data.name, image: draft ? undefined : signature, stamp: draft ? undefined : stamp, retainer }); },
    };
    const settlementItems = data.settlement.flatMap(clause => paragraph(clause, size));
    const engagementNotes = retainer?.notes?.trim();
    const declaration = text(data.acceptance, size, false, 2.5);
    return [
      ...text(acceptanceTitle, 17, true, 2.5),
      ...(retainer ? text('RETAINER PARTICULARS & ENGAGEMENT DETAILS', size + 1.6, true) : []),
      ...grid(data.particulars, size, false),
      ...data.fullWidthParticulars.flatMap(([label, value]) => paragraph({ heading: label, lines: [value] }, size)),
      ...(retainer ? [
        ...settlementItems,
        ...text('COMPENSATION / RETAINERSHIP SALARY STRUCTURE', size + 1.6, true),
        ...grid(data.summary, size, true),
        ...text('Verification Note: Any personal sheet/report maintained by the employee/retainer is solely for self-maintenance and is NOT valid for actual or payable activation count.', size, false),
        ...(engagementNotes ? paragraph({ heading: 'Additional Engagement Notes', lines: [engagementNotes] }, size) : []),
        ...declaration.slice(0, -1),
        keep([...declaration.slice(-1), ...text('ACCEPTANCE & SIGN-OFF', size + 1.6, true), signatureItem]),
      ] : [
        ...(data.table ? tableItems(data.table, size) : grid(data.summary, size, true)),
        ...settlementItems,
        ...text('Acceptance', size + 1.6, true),
        ...declaration.slice(0, -1),
        keep([...declaration.slice(-1), signatureItem]),
      ]),
    ];
  }

  function drawPart(first: boolean, layout: (size: number) => Item[], continuation: string) {
    start(first);
    let items: Item[] = [];
    for (const size of [9.5, 9.15, 8.8, 8.45]) {
      items = layout(size);
      if (y + items.reduce((total, item) => total + item.height, 0) <= sectionBottom) break;
    }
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
