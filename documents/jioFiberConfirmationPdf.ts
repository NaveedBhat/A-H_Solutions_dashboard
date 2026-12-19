import { agreementParticulars, jioFiberRetainerDesignation, jioFiberTeamLeadDesignation, jioFiberRetainerMonthlyPaise, minimumVerifiedActivations, type ModuleRecord } from '../shared/modules';
import { formatMoney } from '../shared/domain';
import { formatLongDate } from './agreementFormat';
import { jioFiberConfirmationTerms } from './jioFiberConfirmationTerms';
import { drawLetterhead } from './letterhead';
import { color, documentTableRow, footer, page, signatureBlockHeight, signatures } from './layout';
import { createDocument, documentFont, verifyDocumentText, type DocumentFonts } from './typefaces';

export const extraActivationPaise = 3_000;
export const confirmationTitle = 'JioFiber Telecalling Confirmation Letter';

export function verifiedActivationPayout(activations: number, target: number, targetPaise: number): number {
  if (activations < minimumVerifiedActivations) return 0;
  if (activations >= target) return targetPaise + (activations - target) * extraActivationPaise;
  return Math.round(targetPaise * activations / target);
}

export function renderJioFiberConfirmation(record: ModuleRecord<'agreements'>, logo: Uint8Array, draft: boolean,
  signature?: Uint8Array, fonts?: DocumentFonts, stamp?: Uint8Array, wordingVersion = 0): ArrayBuffer {
  const { input } = record;
  if (!input.particulars && !record.employee) throw new Error('Agreement is missing its employee particulars.');
  const candidate = input.particulars ?? agreementParticulars(record.employee);
  const target = input.monthlyActivationTarget || 390;
  const full = input.monthlyBase || jioFiberRetainerMonthlyPaise;
  const designation = input.customDesignation || jioFiberRetainerDesignation;
  const teamLead = designation.toLowerCase() === jioFiberTeamLeadDesignation.toLowerCase();
  const terms = jioFiberConfirmationTerms.map(([kind, text, teamLeadText]) =>
    [kind, teamLead && teamLeadText ? teamLeadText : text] as const);
  const issueDate = formatLongDate(input.date);
  const reference = input.agreementReference ?? '—';
  const employeeCode = record.employee?.code || candidate.code || '—';
  const pdf = createDocument(fonts);
  const font = documentFont(pdf);
  const currency = font === 'helvetica' ? 'INR ' : '₹';
  const money = (paise: number) => currency + formatMoney(paise).replace(/\.00$/, '');
  const count = (n: number) => n.toLocaleString('en-IN');
  const values = { designation, target: count(target), full: money(full), annual: money(full * 12), rate: money(Math.round(full / target)) };
  const fill = (text: string) => text.replace(/\{(designation|target|full|annual|rate)\}/g,
    (_, key: keyof typeof values) => values[key]).replace(/₹/g, currency);

  pdf.setProperties({ title: teamLead ? 'Team Lead Confirmation Letter' : confirmationTitle, author: 'A&H Solutions', subject: record.id,
    keywords: 'AH-STAMP:' + record.id + ':' + record.template + ' AH-WORDING:agreement-' + wordingVersion });
  pdf.setCreationDate(new Date(record.createdAt));
  verifyDocumentText(pdf, [...Object.values(candidate), reference, employeeCode, designation, input.payoutNotes,
    ...terms.map(([, text]) => fill(text))]);

  let y = 42;
  let section = teamLead ? 'TEAM LEAD CONFIRMATION LETTER' : 'CONFIRMATION LETTER';
  function header(newPage = false) {
    if (newPage) pdf.addPage();
    drawLetterhead(pdf, logo, { department: 'Connecting Businesses. Empowering Growth.',
      reference: 'Ref. No.: ' + reference + '   |   Employee ID: ' + employeeCode, compactReference: true, hideHeaderRule: true, draft });
    pdf.setFont(font, 'bold').setFontSize(13).setTextColor(color.navy);
    pdf.text(section, page.left, 42);
    y = 49;
  }
  function paragraph(text: string, bold = false, size = 9) {
    const setFont = () => pdf.setFont(font, bold ? 'bold' : 'normal').setFontSize(size).setTextColor(color.navy);
    setFont();
    const lines = pdf.splitTextToSize(text, page.width) as string[];
    const lineHeight = size * 25.4 / 72 * 1.15;
    if (y + lineHeight * (lines.length + (bold ? 2 : 0)) > page.bottom) {
      header(true);
      setFont();
    }
    pdf.text(lines, page.left, y, { lineHeightFactor: 1.15 });
    y += lines.length * lineHeight + (bold ? 1.6 : 1.25);
  }
  function examples(kind: string) {
    const incentive = kind === 'incentive';
    const row = (n: number) => [count(n), money(verifiedActivationPayout(n, target, full))];
    const rows = incentive
      ? [0, 10, 20, 30, 40, 50, 60, 110].map(extra => row(target + extra))
      : [[`0–${minimumVerifiedActivations - 1}`, money(0) + ' – No Payment'],
        ...[10, 20, 30, 50, 75, 100, 150, 200, 250, 300, 350].filter(n => n < target).map(row),
        [count(target) + ' – 100% Target', money(verifiedActivationPayout(target, target, full))]];
    const activations = teamLead ? 'Verified Team Activations' : 'Verified Activations';
    const headings = incentive ? ['Total ' + activations, 'Total Payout'] : [activations, 'Payout Amount'];
    const table = [headings, ...rows].map((row, index) => documentTableRow(pdf, row, [page.width * .52, page.width * .48],
      { header: index === 0, centerFirst: true, paddingY: 1.18 }));
    if (y + table.reduce((sum, row) => sum + row.height, 0) > page.bottom) header(true);
    for (const row of table) {
      row.draw(y);
      y += row.height;
    }
    y += 5;
  }

  header();
  paragraph(teamLead ? 'Work From Home – Telecalling Operations' : 'Jio Fiber / Jio AirFiber – Work From Home Telecalling Project', true, 10);
  paragraph(issueDate, true);
  paragraph(candidate.name, true);
  if (candidate.address) paragraph(candidate.address, true);
  y += 3;
  paragraph('Dear ' + candidate.name + ',', true);
  paragraph('Subject: Confirmation Letter for Engagement as ' + designation, true);
  paragraph('Confirmed joining date: ' + formatLongDate(candidate.joiningDate));

  for (const [kind, text] of terms) {
    if (kind === 'page') {
      section = text;
      if (text !== 'ANNEXURE A' && y + 38 <= page.bottom) {
        y += 4;
        paragraph(text, true, 11);
      } else {
        header(true);
      }
    } else if (kind === 'table') {
      examples(text);
    } else {
      paragraph(fill(text), kind === 'heading');
    }
  }
  if (input.payoutNotes?.trim()) paragraph('Additional approved notes: ' + input.payoutNotes.trim());
  const signatureHeight = signatureBlockHeight(pdf, candidate.name, reference, Boolean(stamp));
  if (y + signatureHeight + 26 > page.bottom) header(true);
  paragraph('Candidate Acceptance', true);
  paragraph('Mobile Number: ' + (candidate.phone || '_______________________'));
  paragraph('Email Address: ' + (candidate.email || '_______________________'));
  y += 4;
  signatures(pdf, y, { employee: candidate.name, hideSignatureRules: true, image: draft ? undefined : signature,
    stamp, stampBelowDirector: true, retainer: { reference, issueDate } });
  footer(pdf, { contactDetails: true });
  return pdf.output('arraybuffer');
}
