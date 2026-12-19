import { offerEngagementLabels, type Offer, type OfferEngagement } from '../shared/domain';
import { formatLongDate } from './agreementFormat';
import { drawLetterhead } from './letterhead';
import { color, details, employeeDocumentReference, footer, letterOpening, page, signatureBlockHeight, signatures, signatureSpacing } from './layout';
import { createDocument, documentAmount, documentFont, verifyDocumentText, type DocumentFonts } from './typefaces';

const paymentWording: Record<OfferEngagement['model'], string> = {
  retainer: 'The monthly retainer covers the services agreed for this engagement.',
  stipend: 'The stated stipend is the total amount for the engagement.',
  'daily-rate': 'Compensation is calculated at the stated rate for each approved day worked.',
  'per-survey': 'Compensation is calculated at the stated rate for each completed and approved survey.',
};

export function renderEngagementOffer(
  offer: Offer, engagement: OfferEngagement, logo: Uint8Array, draft: boolean,
  signature?: Uint8Array, fonts?: DocumentFonts, stamp?: Uint8Array,
): ArrayBuffer {
  const pdf = createDocument(fonts);
  const employee = offer.employee;
  const terms = offerEngagementLabels[engagement.model];
  const reference = 'AH / ' + offer.id.slice(0, 8).toUpperCase();
  const issueDate = formatLongDate(offer.letterDate);
  const font = documentFont(pdf);
  verifyDocumentText(pdf, [employee.name, employee.title, employee.department, employee.location, employee.manager, employee.project,
    engagement.scope, engagement.paymentSchedule, engagement.paymentCondition, engagement.approver, engagement.belowTarget, engagement.partialDay]
    .filter((text): text is string => Boolean(text)));
  pdf.setProperties({ title: terms.title, author: 'A&H Solutions', subject: reference, keywords: `AH-STAMP:${offer.id}:${offer.template}` });
  pdf.setCreationDate(new Date(offer.createdAt));
  pdf.setFileId(offer.id.replaceAll('-', '').slice(0, 32));

  let y = 0;
  function frame(title: string, first = false) {
    if (!first) pdf.addPage();
    drawLetterhead(pdf, logo, { department: 'Connecting Businesses. Empowering Growth.', reference: employeeDocumentReference(reference, employee.code), compactReference: true, draft });
    y = 42;
    if (first) return;
    pdf.setFont(font, 'bold').setFontSize(13).setTextColor(color.navy);
    pdf.text(title, page.left, 44);
    y = 52;
  }
  function paragraph(text: string) {
    pdf.setFont(font, 'normal').setFontSize(9).setTextColor(color.ink);
    for (const line of pdf.splitTextToSize(text, page.width) as string[]) {
      if (y > page.bottom - 6) {
        frame('Engagement Terms');
        pdf.setFont(font, 'normal').setFontSize(9).setTextColor(color.ink);
      }
      pdf.text(line, page.left, y);
      y += 3.7;
    }
    y += 3;
  }
  function heading(title: string) {
    if (y > page.bottom - 18) frame('Engagement Terms');
    pdf.setFont(font, 'bold').setFontSize(10).setTextColor(color.navy);
    pdf.text(title, page.left, y);
    y += 7;
  }

  frame(terms.title, true);
  y = letterOpening(pdf, y, issueDate, employee.name, employee.location,
    'Subject: ' + terms.title + ' for ' + employee.title, `Dear ${employee.name},`);
  paragraph(`A&H Solutions is pleased to offer you an engagement as ${employee.title}. The details below set out your assignment, the basis for payment and the terms you are accepting.`);
  paragraph('Please review the scope and payment terms before signing. Contact the HR team if you need clarification about the assignment or the joining arrangements.');
  y = details(pdf, y, [
    ['Employee ID', employee.code],
    ['Start date', formatLongDate(employee.joiningDate)],
    ['Project', employee.project],
    ['Location', employee.location],
    ['Reporting manager', employee.manager],
    ['Department', employee.department],
  ]);
  if (engagement.endsOn === 'completion') paragraph('Engagement ends on project completion.');
  else if (engagement.endDate) paragraph(`Engagement end date: ${formatLongDate(engagement.endDate)}`);
  heading('Compensation');
  const amount = documentAmount(pdf, engagement.amount);
  if (engagement.model === 'retainer' && engagement.retainerBasis === 'target') {
    paragraph(`${amount} per month at the agreed target of ${engagement.monthlyTarget} verified units.`);
    if (engagement.paymentCondition) paragraph(`Target criteria: ${engagement.paymentCondition}`);
    if (engagement.belowTarget) paragraph(`Payment below target: ${engagement.belowTarget}`);
  } else {
    paragraph(`${amount} · ${terms.unit}`);
    paragraph(paymentWording[engagement.model]);
    if (engagement.model !== 'retainer' && engagement.paymentCondition) {
      const label = engagement.model === 'stipend' ? 'Payment trigger'
        : engagement.model === 'daily-rate' ? 'Payable day' : 'Accepted survey';
      paragraph(`${label}: ${engagement.paymentCondition}`);
    }
  }
  if (engagement.approver) paragraph(`${engagement.model === 'retainer' ? 'Verified by' : 'Approved by'}: ${engagement.approver}`);
  if (engagement.model === 'daily-rate' && engagement.partialDay) paragraph(`Partial-day rule: ${engagement.partialDay}`);
  if (engagement.model === 'per-survey' && engagement.surveyCap) paragraph(`Survey cap: ${engagement.surveyCap}`);
  if (engagement.paymentSchedule) paragraph(`Payment schedule: ${engagement.paymentSchedule}`);
  if (engagement.scope) {
    heading('Scope of work');
    paragraph(engagement.scope);
  }

  if (y + 25 + signatureSpacing + signatureBlockHeight(pdf, employee.name, undefined, !draft && Boolean(stamp)) > page.bottom) frame('Acceptance');
  else heading('Acceptance');
  paragraph('Please sign below to accept the terms of this offer.');
  signatures(pdf, y + signatureSpacing, {
    employee: employee.name, image: draft ? undefined : signature, stamp: draft ? undefined : stamp, issueDate,
  });
  footer(pdf);
  return pdf.output('arraybuffer');
}
