import { documentFont } from './typefaces';
import type { jsPDF } from 'jspdf';

export const page = { left: 19, right: 191, width: 172, bottom: 265 };
export const color = { navy: '#102437', ink: '#263646', muted: '#43566a', line: '#dadddf', wash: '#f2f5f7', gold: '#b18423' };

export function footer(pdf: jsPDF, options: { singleRegistration?: boolean; contactDetails?: boolean; pageText?: (pageNumber: number) => string } = {}) {
  const count = pdf.getNumberOfPages();
  for (let index = 1; index <= count; index++) {
    pdf.setPage(index);
    pdf.setDrawColor(color.gold).setLineWidth(.25).line(page.left, 276, page.right, 276);
    pdf.setFont(documentFont(pdf), 'normal').setFontSize(8).setTextColor(color.muted);
    const registration = options.singleRegistration && index !== 1 ? '' : '  |  UDYAM-JK-21-0058875';
    const companyDetails = options.contactDetails ? '+91 9103547706  |  hr@ahsolutions.in  |  ahsolutions.in' : 'A&H Solutions  |  Srinagar';
    pdf.text(options.pageText?.(index) ?? (companyDetails + registration), page.left, 282, { maxWidth: options.pageText ? page.width - 23 : undefined });
    pdf.text(`Page ${index} of ${count}`, page.right, 282, { align: 'right' });
  }
}

export function employeeDocumentReference(reference?: string, employeeCode?: string) {
  const employeeId = 'Employee ID: ' + (employeeCode || '—');
  return reference ? 'Ref. No.: ' + reference + '   |   ' + employeeId : employeeId;
}

export function letterOpening(pdf: jsPDF, y: number, date: string, name: string, location?: string,
  subject?: string, salutation?: string) {
  const dateLine = date.replace(/^(\d{1,2}) (\S+) (\d{4})$/, (_, day: string, month: string, year: string) =>
    day.padStart(2, '0') + '-' + month + '-' + year);
  const size = 10;
  const lineHeight = size * 25.4 / 72 * 1.15;
  pdf.setFont(documentFont(pdf), 'bold').setFontSize(size).setTextColor(color.navy);
  function line(value: string) {
    const wrapped = pdf.splitTextToSize(value, page.width) as string[];
    pdf.text(wrapped, page.left, y, { lineHeightFactor: 1.15 });
    y += wrapped.length * lineHeight + 1;
  }
  line(dateLine);
  line(name);
  if (location) line(location);
  if (salutation) {
    y += 5;
    line(salutation);
  }
  if (subject) {
    y += 4;
    line(subject);
  }
  return y + 4;
}

export function documentTableRow(pdf: jsPDF, values: readonly string[], widths: readonly number[], options: {
  header?: boolean; emphasis?: boolean; centerFirst?: boolean; paddingY?: number;
} = {}) {
  const font = documentFont(pdf);
  const size = 8;
  const pad = 3;
  const leading = size * 25.4 / 72 * 1.15;
  const paddingY = options.paddingY ?? 2.1;
  const bold = options.header || options.emphasis;
  pdf.setFont(font, bold ? 'bold' : 'normal').setFontSize(size);
  const cells = values.map((value, index) => pdf.splitTextToSize(value, widths[index] - 2 * pad) as string[]);
  const height = Math.max(1, ...cells.map(cell => cell.length)) * leading + 2 * paddingY;
  return {
    height,
    draw(y: number, left = page.left) {
      pdf.setFillColor(bold ? color.wash : '#ffffff').setDrawColor('#8998a4').setLineWidth(.25);
      pdf.rect(left, y, widths.reduce((total, width) => total + width, 0), height, 'FD');
      pdf.setFont(font, bold ? 'bold' : 'normal').setFontSize(size).setTextColor(color.navy);
      let x = left;
      cells.forEach((cell, index) => {
        const width = widths[index];
        const centered = index > 0 || options.centerFirst;
        if (index) pdf.line(x, y, x, y + height);
        const baseline = y + size * 25.4 / 72 * .78 + (height - cell.length * leading) / 2;
        pdf.text(cell, centered ? x + width / 2 : x + pad, baseline,
          { align: centered ? 'center' : 'left', lineHeightFactor: 1.15 });
        x += width;
      });
    },
  };
}

export function details(pdf: jsPDF, y: number, fields: Array<[string, string]>) {
  return amountTable(pdf, y, ['Particulars', 'Details'], fields, false);
}

export function amountTable(pdf: jsPDF, y: number, headings: string[], rows: string[][], emphasizeLast = true) {
  const first = page.width * (headings.length === 2 ? .42 : .48);
  const widths = headings.map((_, i) => i ? (page.width - first) / (headings.length - 1) : first);
  function write(values: string[], header = false, emphasis = false) {
    const row = documentTableRow(pdf, values, widths, { header, emphasis, paddingY: 1.6 });
    row.draw(y);
    y += row.height;
  }
  write(headings, true);
  rows.forEach((values, i) => write(values, false, emphasizeLast && i === rows.length - 1));
  return y + 6;
}

export const signatureSpacing = 8;
const signatureColumnWidth = 77;
const signerBaseline = 24;
const dateBaseline = 35;
const directorStampTop = dateBaseline + 4;
const directorStampHeight = 20;

function employeeNameLines(pdf: jsPDF, employee?: string): string[] {
  pdf.setFont(documentFont(pdf), 'normal').setFontSize(9);
  return employee ? pdf.splitTextToSize(employee, signatureColumnWidth) : [];
}

function retainerReferenceLines(pdf: jsPDF, reference: string) {
  pdf.setFont(documentFont(pdf), 'normal').setFontSize(9);
  return pdf.splitTextToSize('Ref. No.: ' + reference, signatureColumnWidth) as string[];
}

export function signatureBlockHeight(pdf: jsPDF, employee?: string, reference?: string, stampBelowDirector = false) {
  const names = employeeNameLines(pdf, reference === undefined ? employee : 'Name: ' + employee);
  const additionalLines = reference === undefined ? 0 : retainerReferenceLines(pdf, reference).length;
  const recipientDate = names.length ? signerBaseline + (names.length + additionalLines) * 4 + 3 : dateBaseline;
  return Math.max(dateBaseline, recipientDate, stampBelowDirector ? directorStampTop + directorStampHeight : 0) + 2;
}

type StampPosition = { x: number; y: number; size: number };

export function wideStampOverSignature(signatureImageX: number, signatureLineY: number): StampPosition {
  return { x: signatureImageX + 22, y: signatureLineY - 14, size: 39 };
}

const stampBlendDocuments = new WeakSet<jsPDF>();
function useStampBlendMode(pdf: jsPDF) {
  // Multiply keeps white paper from masking the watermark without changing the source PNG.
  // jsPDF's public GState API only accepts opacity, so register the PDF blend resource directly.
  const internal = pdf.internal as jsPDF['internal'] & { newObject(): number; write(value: string): void };
  if (!stampBlendDocuments.has(pdf)) {
    stampBlendDocuments.add(pdf);
    pdf.addGState('stamp-resources', pdf.GState({ opacity: 1 }));
    let resourceId: number;
    internal.events.subscribe('putResources', () => {
      resourceId = internal.newObject();
      internal.write('<< /Type /ExtGState /BM /Multiply >>');
      internal.write('endobj');
    });
    internal.events.subscribe('putGStateDict', () => internal.write('/AHStampMultiply ' + resourceId + ' 0 R'));
  }
  internal.write('/AHStampMultiply gs');
}

export function drawCompanyStamp(pdf: jsPDF, stamp: Uint8Array, standard: StampPosition, wide: StampPosition) {
  const { width, height } = pdf.getImageProperties(stamp);
  const { x, y, size } = width >= height * 2 ? wide : standard;
  const scale = size / Math.max(width, height);
  pdf.saveGraphicsState();
  if (width >= height * 2) useStampBlendMode(pdf);
  pdf.addImage(stamp, 'PNG', x, y, width * scale, height * scale, 'company-stamp', 'FAST');
  pdf.restoreGraphicsState();
}

export function signatures(pdf: jsPDF, y: number, options: { employee?: string; image?: Uint8Array; stamp?: Uint8Array; overlapStamp?: boolean; hideSignatureRules?: boolean; stampBelowDirector?: boolean; issueDate?: string; retainer?: { issueDate: string; reference: string } }) {
  const x = page.left;
  const lineY = y + 17;
  const unruled = options.hideSignatureRules ?? true;
  const stampBelow = options.stampBelowDirector ?? true;
  const signatureX = unruled ? x : x + 17;
  const signatureImageX = signatureX + 1;
  const font = documentFont(pdf);
  const { retainer, stamp } = options;
  const overlapStamp = options.overlapStamp && options.image;
  const names = employeeNameLines(pdf, retainer ? 'Name: ' + options.employee : options.employee);
  const recipientDetails = retainer ? [...names, ...retainerReferenceLines(pdf, retainer.reference)] : names;

  // Paint the seal first so an opaque scan cannot cover the signature or its rule.
  if (stamp && stampBelow) {
    drawCompanyStamp(pdf, stamp,
      { x, y: y + directorStampTop, size: directorStampHeight },
      { x, y: y + directorStampTop, size: directorStampHeight * 2 },
    );
  } else if (stamp) {
    drawCompanyStamp(pdf, stamp,
      overlapStamp ? { x: x + 44, y: y - 5, size: 23 } : { x: x + 63, y: y + 2, size: 20 },
      options.image ? wideStampOverSignature(signatureImageX, lineY + 1) : { x: x + 49, y: y + 4, size: 39 },
    );
  }

  pdf.setFont(font, 'bold').setFontSize(9).setTextColor(color.navy);
  pdf.text('FOR A&H SOLUTIONS', x, y);
  pdf.text('Ahmad Hassan', x, y + signerBaseline);
  pdf.setFont(font, 'normal').setFontSize(9).setTextColor(color.muted);
  if (!unruled && !retainer) pdf.text('Signature:', x, lineY);
  pdf.text(retainer ? 'Founder & Director, A&H Solutions' : 'Founder & Director / Authorised Signatory', x, y + 29);
  const date = retainer?.issueDate ?? options.issueDate;
  pdf.text(date ? 'Date: ' + date : 'Date:', x, y + dateBaseline);
  pdf.setDrawColor(color.navy).setLineWidth(.25);
  if (!unruled) pdf.line(signatureX, lineY + 1, x + (stamp ? 62 : signatureColumnWidth), lineY + 1);
  if (!date) {
    const companyDateY = y + dateBaseline + 1;
    pdf.line(x + 10, companyDateY, x + 56, companyDateY);
  }

  if (options.image) {
    const { width, height } = pdf.getImageProperties(options.image);
    const scale = Math.min(44 / width, 12 / height);
    const drawnHeight = height * scale;
    pdf.addImage(options.image, 'PNG', signatureImageX, lineY + 1 - drawnHeight, width * scale, drawnHeight);
  }

  if (!names.length) return;
  const employeeX = 113;
  if (!unruled) pdf.line(employeeX, lineY + 1, employeeX + signatureColumnWidth, lineY + 1);
  pdf.setFont(font, 'bold').setFontSize(9).setTextColor(color.navy);
  pdf.text(retainer ? 'RETAINER / EMPLOYEE SIGNATURE' : 'Employee acceptance', employeeX, y);
  pdf.setFont(font, 'normal').setFontSize(9).setTextColor(color.muted);
  recipientDetails.forEach((detail, index) => pdf.text(detail, employeeX, y + signerBaseline + index * 4));
  const employeeDateY = y + Math.max(dateBaseline, signerBaseline + recipientDetails.length * 4 + 3);
  pdf.text('Date:', employeeX, employeeDateY);
  pdf.line(employeeX + 10, employeeDateY + 1, employeeX + 56, employeeDateY + 1);
}
