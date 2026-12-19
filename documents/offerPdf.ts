import { createDocument, documentAmount, documentFont, verifyDocumentText, type DocumentFonts } from './typefaces';
import { compensationSummary, formatMoney, type Offer } from '../shared/domain';
import { offerValues, sectionText, type TemplateSet } from './templates';
import { drawLetterhead } from './letterhead';
import { amountTable, details, employeeDocumentReference, footer, letterOpening, page, signatureBlockHeight, signatures, signatureSpacing } from './layout';
import { renderEngagementOffer } from './engagementOfferPdf';
import { formatLongDate } from './agreementFormat';

const navy = '#102437';
const ink = '#263646';
const left = 19;
const bodyWidth = 172;

export function renderOffer(offer: Offer, logo: Uint8Array, draft: boolean, signature?: Uint8Array, fonts?: DocumentFonts, templates?: TemplateSet, stamp?: Uint8Array): ArrayBuffer {
  if (offer.engagement) return renderEngagementOffer(offer, offer.engagement, logo, draft, signature, fonts, stamp);
  const pdf = createDocument(fonts);
  // Lets the server confirm a browser-built file belongs to exactly this record.
  pdf.setProperties({ keywords: `AH-STAMP:${offer.id}:${offer.template} AH-WORDING:offer-${templates?.versions.offer ?? 0}` });
  const employee = offer.employee;
  const values = offerValues(employee);
  const wording = (id: string) => sectionText(id, templates?.overrides.offer, values);
  verifyDocumentText(pdf, [employee.name, employee.title, employee.department, employee.location, employee.manager, employee.project,
    ...Object.values(templates?.overrides.offer ?? {}).flat()]);
  const reference = 'AH / ' + offer.id.slice(0, 8).toUpperCase();
  const issueDate = formatLongDate(offer.letterDate);
  const pay = compensationSummary(employee.compensation);
  const lineHeight = 3.7;
  const paragraphGap = 2;
  let y = 0;
  let sectionTitle = '';

  pdf.setProperties({ title: 'Offer Cum Appointment Letter', author: 'A&H Solutions', subject: reference });
  pdf.setCreationDate(new Date(offer.createdAt));
  pdf.setFileId(offer.id.replaceAll('-', '').slice(0, 32));

  function frame(title: string, first = false) {
    sectionTitle = title;
    if (!first) pdf.addPage();
    drawLetterhead(pdf, logo, { department: 'Connecting Businesses. Empowering Growth.', reference: employeeDocumentReference(reference, employee.code), compactReference: true, draft });
    y = 42;
    if (first) return;
    pdf.setFont(documentFont(pdf), 'bold').setFontSize(13).setTextColor(navy);
    const titleLines = pdf.splitTextToSize(title, bodyWidth) as string[];
    pdf.text(titleLines, left, 42);
    y = 45 + titleLines.length * 5;
  }
  function paragraph(value: string) {
    pdf.setFont(documentFont(pdf), 'normal').setFontSize(9).setTextColor(ink);
    const lines = pdf.splitTextToSize(value, bodyWidth) as string[];
    for (const line of lines) {
      if (y > 266) {
        frame(sectionTitle.endsWith(' (continued)') ? sectionTitle : sectionTitle + ' (continued)');
        pdf.setFont(documentFont(pdf), 'normal').setFontSize(9).setTextColor(ink);
      }
      pdf.text(line, left, y);
      y += lineHeight;
    }
    y += paragraphGap;
  }

  const sections = ['offer.intro', 'offer.compensation', 'offer.conduct', 'offer.exit'].map(wording);
  const headings = ['Offer Cum Appointment Letter', 'Compensation & Employment Terms', 'General Employment Conditions', 'Separation & Exit Conditions'];
  for (let index = 0; index < sections.length; index++) {
    if (index === 0 || y + 40 > page.bottom) {
      frame(headings[index], index === 0);
    } else {
      sectionTitle = headings[index];
      pdf.setFont(documentFont(pdf), 'bold').setFontSize(13).setTextColor(navy);
      y += 4;
      pdf.text(sectionTitle, left, y);
      y += 7;
    }
    if (index === 0) {
      y = letterOpening(pdf, y, issueDate, employee.name, employee.location, 'Subject: Offer of Employment as ' + employee.title, `Dear ${employee.name},`);
    }
    sections[index].forEach(paragraph);
  }
  frame('Salary Annexure');
  const compensation = employee.compensation;
  if (offer.localReference && employee.project === 'JioFiber' && compensation.model === 'target') {
    y = details(pdf, y, [
      ['Employee Name', employee.name], ['Employee ID', employee.code],
      ['Designation', employee.title], ['Assigned Project', employee.project],
      ['Work Location', employee.location], ['Joining Date', values.joiningDate],
      ['Offer Issue Date', formatLongDate(offer.letterDate)],
      ['Monthly Target', `${compensation.monthlyTarget} (${pay.probationTarget} @ 80% Probation)`],
    ]);
    paragraph('Annual Cost to Company (CTC) (All Amounts in INR · Target-Based)');
    const headings = ['Component', 'Monthly', 'Annual'];
    const annexureAmount = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
    const amount = (label: string, monthly: number) => [label, annexureAmount.format(monthly / 100), annexureAmount.format(monthly * 12 / 100)];
    y = amountTable(pdf, y, headings, [
      ['EMPLOYEE EARNINGS', '', ''],
      amount('Base Salary (Full at 80%+ Target)', compensation.base),
      amount('House Rent Allowance (HRA)', 0),
      amount('Related / Special Allowance', 0),
      amount('Gross Earnings', pay.monthlyFixed),
    ]);
    frame('Salary Annexure (continued)');
    y = amountTable(pdf, y, headings, [
      ['EMPLOYEE DEDUCTIONS', '', ''],
      amount('Employee Provident Fund (PF)', 0),
      amount('Professional Tax', 0),
      amount('Employee State Insurance (ESI)', 0),
      ['Income Tax (TDS)', 'As Applicable', 'As Applicable'],
      amount('Total Deductions', 0),
      amount('Net Salary Payable', pay.monthlyFixed),
      ['EMPLOYER CONTRIBUTIONS', '', ''],
      amount('Employer Provident Fund (PF)', 0),
      amount('Employee State Insurance (ESI)', 0),
      amount('Total Employer Contribution', 0),
      ['PERFORMANCE INCENTIVE', '', ''],
      amount('Performance Incentive (Earned at 100% Target)', pay.monthlyIncentive),
      amount('TOTAL COST TO COMPANY (CTC)', pay.monthlyTotal),
    ]);
    paragraph('Notes');
    paragraph('Salary figures are subject to applicable statutory deductions and payroll requirements.');
    paragraph(`1-Month Probation Target Policy: Out of ${compensation.monthlyTarget} monthly activations, achieving 80% (${pay.probationTarget} activations) gives full base salary (INR ${formatMoney(compensation.base)}) without incentive; 100% target (${compensation.monthlyTarget} activations) gives full base salary + incentive (INR ${formatMoney(pay.monthlyTotal)}); below 80% results in proportional salary deduction.`);
    paragraph('Performance incentive is linked to applicable performance and eligibility conditions.');
    paragraph('Income Tax (TDS), where applicable, will be deducted in accordance with the applicable laws.');
    paragraph('This Salary Annexure forms an integral part of the Offer Cum Appointment Letter issued by A&H Solutions.');
    if (templates?.overrides.offer?.['offer.annexure']) wording('offer.annexure').forEach(paragraph);
  } else {
    y = details(pdf, y, [['Employee', employee.name], ['Employee ID', employee.code],
      ['Position', employee.title], ['Department', employee.department]]);
    const rows: [string, number][] = [['Base salary', employee.compensation.base]];
    if (employee.compensation.model === 'fixed') {
      rows.push(['Housing allowance', employee.compensation.housing], ['Other allowances', employee.compensation.allowances]);
    } else {
      rows.push(['Performance incentive at full target', pay.monthlyIncentive]);
    }
    rows.push(['Total cost to company', pay.monthlyTotal]);
    const annexureRows = rows.map(([name, value]) => [name, documentAmount(pdf, value), documentAmount(pdf, value * 12)]);
    const statutoryAmount = offer.localReference && employee.project === 'JioFiber'
      ? '₹0' : 'Not specified';
    annexureRows.splice(-1, 0,
      ['Employee Provident Fund (PF)', statutoryAmount, statutoryAmount],
      ['Employee State Insurance (ESI)', statutoryAmount, statutoryAmount]);
    y = amountTable(pdf, y, ['Component', 'Monthly (INR)', 'Annual (INR)'], annexureRows);
    wording('offer.annexure').forEach(paragraph);
  }

  const acceptance = wording('offer.acceptance');
  pdf.setFont(documentFont(pdf), 'normal').setFontSize(9);
  const acceptanceHeight = acceptance.reduce((total, line) =>
    total + (pdf.splitTextToSize(line, bodyWidth) as string[]).length * lineHeight + paragraphGap, 0);
  const signOffHeight = signatureBlockHeight(pdf, employee.name, undefined, !draft && Boolean(stamp));
  if (y + 12 + acceptanceHeight + signatureSpacing + signOffHeight > page.bottom) {
    frame('Acceptance & Acknowledgement');
  } else {
    sectionTitle = 'Acceptance & Acknowledgement';
    pdf.setFont(documentFont(pdf), 'bold').setFontSize(13).setTextColor(navy);
    pdf.text(sectionTitle, left, y + 4);
    y += 11;
  }
  acceptance.forEach(paragraph);
  if (y + signatureSpacing + signatureBlockHeight(pdf, employee.name, undefined, !draft && Boolean(stamp)) > page.bottom) {
    frame('Acceptance & Acknowledgement (continued)');
  }
  signatures(pdf, y + signatureSpacing, {
    employee: employee.name, image: draft ? undefined : signature, stamp: draft ? undefined : stamp, issueDate,
  });
  footer(pdf);
  return pdf.output('arraybuffer');
}
