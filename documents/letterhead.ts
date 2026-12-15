import { documentFont } from './typefaces';
import type { jsPDF } from 'jspdf';

export const documentLogoPath = '/brand/document-logo.png';

export function drawLetterhead(pdf: jsPDF, logo: Uint8Array, details: {
  department: string;
  reference?: string;
  draft: boolean;
  draftLabel?: string;
}) {
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 19;
  const right = pageWidth - margin;
  const { width, height } = pdf.getImageProperties(logo);
  const logoRatio = height / width;
  const alias = 'ah-document-logo';

  // Draw first so text and table fills remain above the watermark.
  const watermarkWidth = 128;
  const watermarkHeight = watermarkWidth * logoRatio;
  pdf.saveGraphicsState();
  pdf.setGState(pdf.GState({ opacity: 0.075 }));
  pdf.addImage(logo, 'PNG', (pageWidth - watermarkWidth) / 2,
    (pageHeight - watermarkHeight) / 2, watermarkWidth, watermarkHeight, alias);
  pdf.restoreGraphicsState();

  const headerWidth = 35;
  pdf.addImage(logo, 'PNG', margin, 8.5, headerWidth, headerWidth * logoRatio, alias);
  pdf.setFont(documentFont(pdf), 'bold').setFontSize(9).setTextColor('#102437');
  pdf.text(details.department, right, 17.5, { align: 'right' });

  if (details.reference) {
    pdf.setFont(documentFont(pdf), 'normal').setFontSize(8).setTextColor('#43566a');
    const reference = pdf.splitTextToSize(details.reference, 118) as string[];
    pdf.text(reference, right, 22.4, { align: 'right', lineHeightFactor: 1.1 });
  }
  if (details.draft) {
    pdf.setFont(documentFont(pdf), 'bold').setFontSize(8).setTextColor('#985028');
    pdf.text(details.draftLabel ?? 'DRAFT', right, 29, { align: 'right' });
  }

  pdf.setDrawColor('#b18423').setLineWidth(0.55).line(margin, 32.5, right, 32.5);
}
