import { surveyDate, surveyRoles, surveyValidity, telecallerTenure, type SurveyLetterModule } from '../shared/fieldSurvey';
import type { ModuleRecord } from '../shared/modules';
import { color, drawCompanyStamp, footer, page, wideStampOverSignature } from './layout';
import { drawLetterhead } from './letterhead';
import { createDocument, documentFont, verifyDocumentText, type DocumentFonts } from './typefaces';

const stipendFormat = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

export class FieldSurveyOverflow extends Error {
  constructor() {
    super('Shorten the name, designation or address, or the survey area where applicable, to fit the engagement letter on one A4 page.');
  }
}

export function renderFieldSurvey(
  record: ModuleRecord<SurveyLetterModule>, logo: Uint8Array, draft: boolean, signature?: Uint8Array,
  fonts?: DocumentFonts, stamp?: Uint8Array,
): ArrayBuffer {
  const input = record.input;
  const field = 'area' in input ? input : undefined;
  const title = field ? 'FIELD ELECTION SURVEY / PROJECT ENGAGEMENT LETTER' : 'POLITICAL SURVEY TELECALLER - PROJECT ENGAGEMENT LETTER';
  const pdf = createDocument(fonts);
  const font = documentFont(pdf);
  const issueDate = surveyDate(input.date);
  const start = surveyDate(input.startDate);
  const validity = field ? surveyValidity(input.startDate) : telecallerTenure(input.startDate);
  const amount = stipendFormat.format(input.stipend / 100);
  const compensation = field ? `INR ${amount} (${field.paymentBasis})` : `Rs. ${amount} / Month (Fixed Salary)`;
  const clauses = field ? [
    '1. Project Duration & Area Scope: This engagement is ' + validity + ' within ' + field.area + '. It is strictly project-specific and does not create permanent employment or ongoing tenure beyond completion of the Election Survey Project.',
    '2. Field Authorization Clause (Independent Public Opinion Survey Only): You are strictly authorized to conduct an independent public opinion survey for neutral research and data collection purposes only. You are not involved in political campaigning, voter canvassing, party advocacy, or promoting/opposing any candidate or political organization while representing A&H Solutions.',
    '3. Genuine Data Collection & Confidentiality: All field interviews must be 100% genuine; fabricated, proxy, or manipulated entries result in immediate termination and zero payout. All respondent records and questionnaires are confidential property of A&H Solutions and must never be shared or disclosed to any unauthorized third party.',
    '4. Field Guidelines & Stipend / Salary Settlement: You agree to adhere to all project SOPs, assigned constituency boundaries, and respectful public conduct. Approved compensation (' + compensation + ') shall be settled upon verified milestone/project audit by A&H Solutions.',
  ] : [
    '1. Open-Ended Project Engagement: Your engagement is effective from ' + start + ' until completion of the assigned public opinion survey / review calling project (with no fixed end date). Continuation remains subject to project requirement, verified call quality, and professional conduct.',
    '2. Fixed Monthly Salary Structure: You will receive a fixed monthly compensation of ' + compensation + ', payable as per standard company payroll cycles upon verified attendance, completed call logs, and quality audit clearance.',
    '3. Genuine, Unbiased Calling & Data Accuracy: You must conduct 100% genuine, neutral public opinion survey and review calls strictly following the approved script. Influencing respondents, political campaigning, fabricating call logs, or entering inaccurate responses will result in immediate termination and forfeiture of unsettled dues.',
    '4. Strict Confidentiality & Data Security: All respondent phone numbers, call recordings, survey responses, spreadsheets, and project scripts are strictly confidential property of A&H Solutions and must never be copied, exported, shared, or used outside official duty.',
  ];
  verifyDocumentText(pdf, Object.values(input).filter((value): value is string => typeof value === 'string'));
  pdf.setProperties({ title, subject: record.id, author: 'A&H Solutions', keywords: 'AH-STAMP:' + record.id + ':' + record.template });
  pdf.setCreationDate(new Date(record.createdAt));
  drawLetterhead(pdf, logo, { department: 'Connecting Businesses. Empowering Growth.', draft });

  const { left, right, width } = page;
  let y = 42;
  function paragraph(value: string, size = 9, bold = false, gap = 2) {
    pdf.setFont(font, bold ? 'bold' : 'normal').setFontSize(size).setTextColor(color.navy);
    const lines = pdf.splitTextToSize(value, width) as string[];
    pdf.text(lines, left, y, { lineHeightFactor: 1.15 });
    y += lines.length * size * 25.4 / 72 * 1.15 + gap;
  }
  paragraph(title, 13, true, 4);
  pdf.setFont(font, 'normal').setFontSize(9).setTextColor(color.muted);
  pdf.text('Ref. No.: ' + input.reference, left, y);
  pdf.text('Issue Date: ' + issueDate, right, y, { align: 'right' });
  y += 8;
  paragraph('Dear ' + input.title + ',', 10, true);
  const introduction = 'This letter confirms your project-based engagement with A&H Solutions (Srinagar, Jammu & Kashmir) as ' + input.position;
  paragraph(introduction + (field
    ? ' for independent public opinion field survey operations in ' + field.area + '. ' + validity
    : ' for public opinion survey and review calling. Your engagement is effective from ' + start + ' until completion of the project, under a fixed monthly salary structure of ' + compensation + ', subject to the terms set forth below.'), 9.5, false, 4);
  paragraph(field ? 'TERMS, FIELD AUTHORIZATION & PROJECT ENGAGEMENT CONDITIONS' : 'TERMS & CONDITIONS OF TELECALLING ENGAGEMENT', 9, true, 1);
  clauses.forEach(clause => paragraph(clause));
  y += 3;
  paragraph(field ? 'ENGAGEMENT & FIELD AUTHORIZATION PARTICULARS' : 'ENGAGEMENT & COMPENSATION PARTICULARS', 9, true, 3);
  const particularsTop = y;
  const rows = [
    [['Full Name', input.title], ['Contact Number', input.phone]],
    ...(field ? [
      [['Email ID', input.email], ['Date of Joining', surveyDate(field.joiningDate)]],
      [['Role / Designation', input.position], ['Assigned Constituency / Area', field.area]],
      [['Start Date', start], ['Salary / Stipend', compensation]],
      [['Engagement Validity', validity]],
    ] : [
      [['Email ID', input.email], ['Start Date', start]],
      [['Role / Designation', input.position], ['Fixed Monthly Salary', compensation]],
      [['Project Engagement Tenure', validity]],
    ]),
    [['Residential Address', input.address]],
  ];
  for (const [index, row] of rows.entries()) {
    const cellWidth = width / row.length;
    const lines = row.map(([label, value]) => {
      pdf.setFont(font, 'normal').setFontSize(8);
      return pdf.splitTextToSize(label + ': ' + (value || '—'), cellWidth - 8) as string[];
    });
    const height = Math.max(...lines.map(cell => cell.length)) * 3.3 + 4;
    pdf.setFillColor(index % 2 === 0 ? color.wash : '#ffffff').rect(left, y, width, height, 'F');
    pdf.setDrawColor(color.line).setLineWidth(.2);
    if (index) pdf.line(left, y, right, y);
    if (row.length === 2) pdf.line(left + cellWidth, y, left + cellWidth, y + height);
    pdf.setTextColor(color.ink);
    lines.forEach((cell, column) => pdf.text(cell, left + column * cellWidth + 4, y + 4.4, { lineHeightFactor: 1.15 }));
    y += height;
  }
  pdf.setDrawColor(color.line).setLineWidth(.2).rect(left, particularsTop, width, y - particularsTop);
  y += 5;
  if (y + 43 > page.bottom) throw new FieldSurveyOverflow();

  paragraph('ACCEPTANCE & SIGNATURES', 9, true, 3);
  const recipientX = 113;
  const signatureImageX = left + 1;
  const signatureLineY = y + 20;
  if (!draft && stamp) {
    drawCompanyStamp(pdf, stamp,
      { x: left + 51, y: y + 2, size: 18 },
      signature ? wideStampOverSignature(signatureImageX, signatureLineY) : { x: left + 44, y: y + 5, size: 39 },
    );
  }
  pdf.setFont(font, 'bold').setFontSize(9).setTextColor(color.navy);
  pdf.text('FOR A&H SOLUTIONS', left, y);
  const signerRole = input.position === surveyRoles[0] || input.position === surveyRoles[1] ? input.position : 'Survey Team Member';
  pdf.text('EMPLOYEE / ' + (field ? signerRole.toUpperCase() : 'TELECALLER'), recipientX, y);
  pdf.setDrawColor(color.line).rect(recipientX, y + 3, right - recipientX, 17);
  if (!draft && signature) {
    const { width, height } = pdf.getImageProperties(signature);
    const scale = Math.min(46 / width, 12 / height);
    pdf.addImage(signature, 'PNG', signatureImageX, signatureLineY - height * scale, width * scale, height * scale);
  }
  pdf.setDrawColor(color.navy).line(left, signatureLineY, left + 48, signatureLineY);
  pdf.setFont(font, 'normal').setFontSize(8).setTextColor(color.muted);
  pdf.text(['Ahmad Hassan', 'Founder & Director, A&H Solutions', 'Date: ' + issueDate], left, y + 25, { lineHeightFactor: 1.25 });
  const name = pdf.splitTextToSize('Name: ' + input.title, right - recipientX) as string[];
  const role = pdf.splitTextToSize('Role: ' + input.position, right - recipientX) as string[];
  const acceptance = [...name, ...role, 'Date: ________________________'];
  if (y + 25 + (acceptance.length - 1) * 3.6 > page.bottom) throw new FieldSurveyOverflow();
  pdf.text(acceptance, recipientX, y + 25, { lineHeightFactor: 1.25 });
  footer(pdf, { contactDetails: true });
  return pdf.output('arraybuffer');
}
