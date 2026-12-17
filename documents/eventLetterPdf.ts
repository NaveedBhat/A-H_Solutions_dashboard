import { eventLetterContent, letterDate, type EventLetter } from './eventLetter';
import { documentLogoPath, drawLetterhead } from './letterhead';
import { color, drawCompanyStamp, footer, page } from './layout';
import { createDocument, documentFont, documentFontPaths, verifyDocumentText } from './typefaces';

async function asset(path: string) {
  const response = await fetch(path);
  if (!response.ok) throw new Error('Could not load the letterhead assets.');
  return new Uint8Array(await response.arrayBuffer());
}

export class EventLetterOverflow extends Error {
  constructor() {
    super('Shorten the subject, letter body, or additional details until the A4 PDF preview returns. Print and download are unavailable while the letter exceeds one page.');
  }
}

export async function eventLetterPdf(letter: EventLetter, stamp?: Uint8Array) {
  const [logo, regular, bold] = await Promise.all([asset(documentLogoPath), ...documentFontPaths.map(asset)]);
  const pdf = createDocument([regular, bold]);
  const font = documentFont(pdf);
  const content = eventLetterContent(letter);
  verifyDocumentText(pdf, [...content.recipient, content.subject, ...content.paragraphs, letter.reference]);
  pdf.setProperties({ title: 'Event Permission Request', author: 'A&H Solutions' });
  drawLetterhead(pdf, logo, { department: 'A&H SOLUTIONS / OFFICIAL CORRESPONDENCE', reference: 'EVENT PERMISSION REQUEST', draft: false });

  pdf.setFont(font, 'normal').setFontSize(9).setTextColor(color.muted);
  pdf.text('Ref. ' + letter.reference, page.left, 40);
  pdf.text(letterDate(letter.date), page.right, 40, { align: 'right' });

  let y = 51;
  function write(value: string, style: 'normal' | 'bold' = 'normal', gap = 3) {
    pdf.setFont(font, style).setFontSize(10).setTextColor(color.navy);
    const lines = pdf.splitTextToSize(value, page.width) as string[];
    pdf.text(lines, page.left, y, { lineHeightFactor: 1.28 });
    y += lines.length * (10 * 25.4 / 72 * 1.28) + gap;
  }
  write('To', 'bold', 0);
  content.recipient.forEach(line => write(line, 'normal', 0));
  y += 5;
  write('Subject: ' + content.subject, 'bold', 5);
  write('Respected Sir / Madam,');
  content.paragraphs.forEach(paragraph => write(paragraph));
  const signatureY = Math.max(222, y + (stamp ? 24 : 12));
  if (signatureY + 10 > page.bottom) throw new EventLetterOverflow();
  if (stamp) {
    drawCompanyStamp(pdf, stamp,
      { x: 121, y: signatureY - 21, size: 21 },
      { x: 112, y: signatureY - 15, size: 39 },
    );
  }
  pdf.setDrawColor(color.gold).setLineWidth(.25)
    .line(page.left, signatureY, 89, signatureY).line(stamp ? 144 : 121, signatureY, page.right, signatureY);
  pdf.setFont(font, 'bold').setFontSize(9).setTextColor(color.navy);
  pdf.text('For the Divisional Commissioner', page.left, signatureY + 5);
  pdf.text('Yours faithfully,', page.right, signatureY - 8, { align: 'right' });
  pdf.text('For A&H Solutions', page.right, signatureY + 5, { align: 'right' });
  pdf.setFont(font, 'normal').setFontSize(8).setTextColor(color.muted);
  pdf.text('Approval signature and official seal', page.left, signatureY + 10);
  pdf.text('Ahmad Hassan / Founder & Director', page.right, signatureY + 10, { align: 'right' });
  footer(pdf, { contactDetails: true });
  return pdf.output('blob');
}
