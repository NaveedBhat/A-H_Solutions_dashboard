import { assignedSurveyLocationLabel, defaultSurveyEngagementType, pendingSurveyReference, surveyDate, type SurveyLetterModule, type TelecallerInput } from '../shared/fieldSurvey';
import { fieldElectionSurveyTerms } from './fieldElectionSurveyTerms';
import { telecallerOfferTerms } from './telecallerOfferTerms';
import type { ModuleRecord } from '../shared/modules';
import { color, drawCompanyStamp, employeeDocumentReference, footer, page } from './layout';
import { drawLetterhead } from './letterhead';
import { createDocument, documentFont, verifyDocumentText, type DocumentFonts } from './typefaces';

const companyStampSize = 40;
const stipendFormat = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

export class FieldSurveyOverflow extends Error {
  constructor() {
    super('Shorten the name or designation to fit the signature block on the A4 letter.');
  }
}

export function renderFieldSurvey(
  record: ModuleRecord<SurveyLetterModule>, logo: Uint8Array, draft: boolean, signature?: Uint8Array,
  fonts?: DocumentFonts, stamp?: Uint8Array,
): ArrayBuffer {
  const input = record.input;
  const field = 'area' in input ? input : undefined;
  const title = field ? 'FIELD ELECTION SURVEY - OFFER OF ENGAGEMENT' : 'POLITICAL SURVEY TELECALLER - OFFER OF ENGAGEMENT';
  const pdf = createDocument(fonts);
  const font = documentFont(pdf);
  const issueDate = surveyDate(input.date);
  const start = surveyDate(input.startDate);
  const engagementType = input.engagementType || defaultSurveyEngagementType(record.module);
  const amount = stipendFormat.format(input.stipend / 100);
  const compensation = field?.paymentBasis === 'Monthly Salary' ? `Rs. ${amount} / Month (Fixed Salary)`
    : `INR ${amount} (${field?.paymentBasis ?? 'Monthly Salary'})`;
  verifyDocumentText(pdf, Object.values(input).filter((value): value is string => typeof value === 'string'));
  const employeeCode = record.employee?.code ?? input.employeeCode;
  const keywords = 'AH-STAMP:' + record.id + ':' + record.template + (employeeCode ? ' AH-EMPLOYEE:' + employeeCode : '');
  pdf.setProperties({ title, subject: record.id, author: 'A&H Solutions', keywords });
  pdf.setCreationDate(new Date(record.createdAt));
  const reference = input.reference === pendingSurveyReference ? '—' : input.reference;
  const letterhead = {
    department: 'Connecting Businesses. Empowering Growth.',
    draft,
    compactReference: true,
    reference: employeeDocumentReference(reference, employeeCode),
  };
  drawLetterhead(pdf, logo, letterhead);

  const { left, right, width } = page;
  let y = 42;
  function paragraph(value: string, size = 9, bold = false, gap = 2, indent = 0) {
    pdf.setFont(font, bold ? 'bold' : 'normal').setFontSize(size).setTextColor(color.navy);
    const lines = pdf.splitTextToSize(value, width - indent) as string[];
    pdf.text(lines, left + indent, y, { lineHeightFactor: 1.15 });
    y += lines.length * size * 25.4 / 72 * 1.15 + gap;
  }
  function letterTitle() {
    paragraph(title, 13, true, 4);
  }
  renderOffer();
  footer(pdf, { contactDetails: true });
  return pdf.output('arraybuffer');

  function drawSignatures(heading: string) {
    paragraph(heading, 9, true, 3);
    const recipientX = 113;
    const signatureImageX = left + 1;
    const signatureLineY = y + 20;
    pdf.setFont(font, 'bold').setFontSize(9).setTextColor(color.navy);
    pdf.text('FOR A&H SOLUTIONS', left, y);
    pdf.text(field ? 'CANDIDATE ACKNOWLEDGEMENT' : 'EMPLOYEE / TELECALLER', recipientX, y);
    pdf.setDrawColor(color.line).rect(recipientX, y + 3, right - recipientX, 17);
    if (!draft && signature) {
      const { width, height } = pdf.getImageProperties(signature);
      const scale = Math.min(46 / width, 12 / height);
      pdf.addImage(signature, 'PNG', signatureImageX, signatureLineY - height * scale, width * scale, height * scale);
    }
    pdf.setFont(font, 'normal').setFontSize(8).setTextColor(color.muted);
    pdf.text(['Ahmad Hassan', 'Founder & Director, A&H Solutions', 'Date: ' + issueDate], left, y + 25, { lineHeightFactor: 1.25 });
    if (stamp && (!field || !draft)) {
      const position = { x: left, y: y + 35, size: companyStampSize };
      drawCompanyStamp(pdf, stamp, { ...position, size: 20 }, position);
    }
    const name = pdf.splitTextToSize('Name: ' + input.title, right - recipientX) as string[];
    const role = pdf.splitTextToSize('Role: ' + input.position, right - recipientX) as string[];
    const acceptance = [...name, ...role, 'Date: ________________________', 'Place: ________________________'];
    if (y + 25 + (acceptance.length - 1) * 3.6 > page.bottom) throw new FieldSurveyOverflow();
    pdf.text(acceptance, recipientX, y + 25, { lineHeightFactor: 1.25 });
  }

  function renderOffer() {
    const telecaller = field ? undefined : input as TelecallerInput;
    const residentialLocality = field
      ? [field.residentialCity, field.residentialState, field.residentialPin].filter(Boolean).join(', ')
      : telecaller?.residentialLocality;
    const values = new Map([
      ['Full Name', input.title],
      ['Father’s / Guardian’s Name', input.guardianName],
      ['Date of Birth', input.dateOfBirth && surveyDate(input.dateOfBirth)],
      ['Mobile Number', input.phone],
      ['Email Address', input.email],
      ['Complete Residential Address', input.address],
      ['City / District, State, PIN Code', residentialLocality],
    ]);
    const termsFields = {
      designation: input.position,
      onboardingDate: start,
      assignedLocation: telecaller?.assignedLocation || assignedSurveyLocationLabel,
      projectStartDate: telecaller?.projectStartDate ? surveyDate(telecaller.projectStartDate) : '—',
      engagementType,
      salary: 'Rs. ' + amount + '/-',
    };
    const fill = (text: string) => text.replace(/\{(designation|onboardingDate|assignedLocation|projectStartDate|engagementType|salary)\}/g,
      (_, key: keyof typeof termsFields) => termsFields[key]);
    const terms = field
      ? fieldElectionSurveyTerms(field, compensation, engagementType, surveyDate(field.joiningDate), start)
      : telecallerOfferTerms;
    verifyDocumentText(pdf, terms.flat().map(fill));
    function nextPage() {
      pdf.addPage();
      drawLetterhead(pdf, logo, letterhead);
      y = 42;
      letterTitle();
    }
    const blank = '______________________________';
    function drawTable(header: readonly [string, string], rows: Array<readonly [string, string]>) {
      const labelWidth = width * .42;
      const padding = 4;
      const fontSize = 8;
      const lineHeight = fontSize * 25.4 / 72 * 1.15;

      function measure([label, value]: readonly [string, string], heading: boolean) {
        pdf.setFont(font, heading ? 'bold' : 'normal').setFontSize(fontSize);
        const labels = pdf.splitTextToSize(label, labelWidth - 2 * padding) as string[];
        const details = pdf.splitTextToSize(value, width - labelWidth - 2 * padding) as string[];
        return { labels, details, height: Math.max(labels.length, details.length) * lineHeight + 4.2 };
      }
      const top = measure(header, true);
      const body = rows.map(row => measure(row, false));

      function drawRow(row: typeof top, heading: boolean) {
        pdf.setFillColor(heading ? color.wash : '#ffffff').rect(left, y, width, row.height, 'F');
        pdf.setDrawColor('#8998a4').setLineWidth(.25);
        pdf.rect(left, y, width, row.height);
        pdf.line(left + labelWidth, y, left + labelWidth, y + row.height);
        pdf.setFont(font, heading ? 'bold' : 'normal').setFontSize(fontSize).setTextColor(heading ? color.navy : color.ink);
        const baseline = (lines: string[]) => y + 2.1 + fontSize * 25.4 / 72 * .78
          + (row.height - 4.2 - lines.length * lineHeight) / 2;
        pdf.text(row.labels, left + padding, baseline(row.labels), { lineHeightFactor: 1.15 });
        pdf.text(row.details, left + labelWidth + (width - labelWidth) / 2, baseline(row.details),
          { lineHeightFactor: 1.15, align: 'center' });
        y += row.height;
      }

      const firstRows = body.slice(0, 2).reduce((height, row) => height + row.height, 0);
      y += 1;
      if (y + top.height + firstRows > page.bottom) nextPage();
      drawRow(top, true);
      for (const [index, row] of body.entries()) {
        const lastPair = index === body.length - 2;
        const requiredHeight = row.height + (lastPair ? body[index + 1].height : 0);
        if (y + requiredHeight > page.bottom) {
          nextPage();
          drawRow(top, true);
        }
        drawRow(row, false);
      }
      y += 5;
    }

    const [day, month, year] = issueDate.split(' ');
    paragraph(day.padStart(2, '0') + '-' + month + '-' + year, 10, true, 1);
    paragraph(input.title, 10, true, 1);
    if (input.address) paragraph(input.address, 10, true, 1);
    if (residentialLocality) paragraph(residentialLocality, 10, true, 1);
    y += 7;
    paragraph('Dear ' + input.title + ',', 10, true, 7);
    paragraph('Subject: Offer of Engagement as ' + input.position, 10, true, 3);
    paragraph('MANAGEMENT & OPERATIONS DIVISION', 9, true);

    let listNumber = 0;
    for (let index = 0; index < terms.length; index++) {
      const [kind, label, detail] = terms[index];
      if (kind === 'list-item') {
        const heading = `${++listNumber}. ${label}`;
        const description = fill(detail);
        const size = 9;
        const indent = 5;
        const lineHeight = size * 25.4 / 72 * 1.15;
        pdf.setFont(font, 'bold').setFontSize(size);
        const headingLines = pdf.splitTextToSize(heading, width).length;
        pdf.setFont(font, 'normal');
        const descriptionLines = pdf.splitTextToSize(description, width - indent).length;
        if (y + (headingLines + descriptionLines) * lineHeight + 2.5 > page.bottom) nextPage();
        paragraph(heading, size, true, .5);
        paragraph(description, size, false, 2, indent);
        continue;
      }
      listNumber = 0;
      if (kind === 'table') {
        const rows: Array<readonly [string, string]> = [];
        for (let next = terms[index + 1]; next?.[0] === 'row'; next = terms[index + 1]) {
          const [, rowLabel, value] = next;
          rows.push([rowLabel, values.get(rowLabel) || fill(value)]);
          index++;
        }
        drawTable([label, detail], rows);
        continue;
      }
      const heading = kind === 'heading';
      const text = fill(label);
      const size = text.startsWith('A&H Solutions is pleased') ? 9.5 : 9;
      pdf.setFont(font, heading ? 'bold' : 'normal').setFontSize(size);
      const lines = pdf.splitTextToSize(text, width) as string[];
      const nextKind = terms[index + 1]?.[0];
      const startsSectionWithSubheading = field && heading && nextKind === 'heading';
      const continuationSpace = startsSectionWithSubheading ? 36 : nextKind === 'table' ? 30 : heading ? 22 : 5;
      if (y + lines.length * 3.9 + continuationSpace > page.bottom) nextPage();
      if (label.startsWith('11. CANDIDATE') && y + (stamp ? 102 + companyStampSize : 115) > page.bottom && y > 54) nextPage();
      if (heading) y += 3;
      paragraph(text, size, heading);
    }

    // Keep the entire signature block together after the candidate declaration.
    if (y + (stamp ? 50 + companyStampSize : 59) > page.bottom) nextPage();
    paragraph('Candidate Employee ID: ' + (employeeCode || blank), 8, false, 4);
    drawSignatures((field ? '12. ' : '') + 'AUTHORIZED APPROVAL & ACKNOWLEDGEMENT');
  }
}
