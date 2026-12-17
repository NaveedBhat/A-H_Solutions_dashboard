import { jsPDF } from 'jspdf';
import { formatMoney } from '../shared/domain';
import { documentFontPaths } from './assetPaths';

export { documentFontPaths } from './assetPaths';

/** Base64 that works in the browser, in Workers and in Node alike (no Node-only Buffer). */
function toBase64(bytes: Uint8Array) {
  let text = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) text += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(text);
}
export type DocumentFonts = readonly [Uint8Array, Uint8Array];
const fontName = 'A&H Document Sans';
const styles = ['normal', 'bold'] as const;

export function createDocument(fonts?: DocumentFonts, orientation: 'portrait' | 'landscape' = 'portrait') {
  const pdf = new jsPDF({ orientation, unit: 'mm', format: 'a4', putOnlyUsedFonts: true, compress: true });
  fonts?.forEach((font, index) => {
    const filename = documentFontPaths[index].split('/').at(-1)!;
    pdf.addFileToVFS(filename, toBase64(font));
    pdf.addFont(filename, fontName, styles[index]);
  });
  return pdf;
}

export function documentFont(pdf: jsPDF) {
  return pdf.getFontList()[fontName] ? fontName : 'helvetica';
}

export function documentAmount(pdf: jsPDF, amount: number) {
  return (documentFont(pdf) === fontName ? '₹' : '') + formatMoney(amount);
}

export class UnsupportedDocumentText extends Error {
  constructor() {
    super('The PDF typeface cannot render one or more characters in this record. Use the approved document spelling for those fields.');
  }
}

export function verifyDocumentText(pdf: jsPDF, values: Array<string | undefined>) {
  if (documentFont(pdf) !== fontName) return;
  pdf.setFont(fontName, 'normal');
  const font = pdf.getFont().metadata as { characterToGlyph(code: number): number };
  for (const value of values) {
    for (const char of value ?? '') {
      if (!/\s/u.test(char) && !font.characterToGlyph(char.codePointAt(0)!)) throw new UnsupportedDocumentText();
    }
  }
}
