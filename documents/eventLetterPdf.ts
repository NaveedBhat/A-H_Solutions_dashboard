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
  drawLetterhead(pdf, logo, { department: 'A&H SOLUTIONS / OFFICIAL CORRESPONDENCE',
    reference: 'Ref. No.: ' + letter.reference, compactReference: true, draft: false });

  let y = 42;
  function write(value: string, style: 'normal' | 'bold' = 'normal', gap = 3) {
    pdf.setFont(font, style).setFontSize(style === 'bold' ? 10 : 9).setTextColor(color.navy);
    const lines = pdf.splitTextToSize(value, page.width) as string[];
    pdf.text(lines, page.left, y, { lineHeightFactor: 1.15 });
    y += lines.length * ((style === 'bold' ? 10 : 9) * 25.4 / 72 * 1.15) + gap;
  }
  write(letterDate(letter.date), 'bold', 1);
  content.recipient.forEach(line => write(line, 'bold', .5));
  y += 5;
  write('Respected Sir / Madam,');
  write('Subject: ' + content.subject, 'bold', 5);
  content.paragraphs.forEach(paragraph => write(paragraph));
  const signatureY = Math.max(209, y + 7);
  const stampTop = signatureY + 34;
  if (stampTop + (stamp ? 20 : 0) > page.bottom) throw new EventLetterOverflow();
  pdf.setFont(font, 'bold').setFontSize(9).setTextColor(color.navy);
  pdf.text('FOR A&H SOLUTIONS', page.left, signatureY);
  pdf.text('For the Divisional Commissioner', 113, signatureY);
  pdf.setFont(font, 'normal').setFontSize(8).setTextColor(color.muted);
  pdf.text(['Ahmad Hassan', 'Founder & Director, A&H Solutions', 'Date: ' + letterDate(letter.date)], page.left, signatureY + 22);
  pdf.text('Approval signature and official seal', 113, signatureY + 22);
  if (stamp) drawCompanyStamp(pdf, stamp, { x: page.left, y: stampTop, size: 20 }, { x: page.left, y: stampTop, size: 40 });
  footer(pdf, { contactDetails: true });
  return pdf.output('blob');
}
