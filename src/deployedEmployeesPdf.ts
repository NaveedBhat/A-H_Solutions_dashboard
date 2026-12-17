import { createDocument, documentAmount, documentFont, UnsupportedDocumentText, verifyDocumentText } from '../documents/typefaces';
import type { DeployedEmployeeFields } from '../shared/deployedEmployees';
import { documentBrand } from './pdfClient';
import { deployedReportColors, deployedReportCount, deployedReportHeaders, reportDate } from './deployedEmployeesReport';

const widths = [47, 35, 30, 39, 35, 47, 36];
const margin = 14;
const tableWidth = widths.reduce((sum, width) => sum + width, 0);
const positions = widths.map((_, index) => margin + widths.slice(0, index).reduce((sum, width) => sum + width, 0));
const padding = 3;
const lineHeight = 4.1;
const headerHeight = 9;
const bottom = 189;
const size = 9.4;
const pixelsPerMillimeter = 12;

function browserText(value: string, width: number, bold: boolean, color: string) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The browser could not render the report text.');
  const font = `${bold ? 700 : 400} ${size * 25.4 / 72 * pixelsPerMillimeter}px system-ui, sans-serif`;
  const lineWidth = Math.ceil(width * pixelsPerMillimeter);
  context.font = font;
  const lines: string[] = [];
  const clusters = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  let line = '';
  for (const word of value.split(/\s+/u)) {
    const candidate = line ? line + ' ' + word : word;
    if (context.measureText(candidate).width <= lineWidth) {
      line = candidate;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    for (const { segment } of clusters.segment(word)) {
      if (line && context.measureText(line + segment).width > lineWidth) {
        lines.push(line);
        line = '';
      }
      line += segment;
    }
  }
  if (line) lines.push(line);

  return {
    lines,
    image() {
      const height = lines.length * lineHeight + 1;
      canvas.width = lineWidth;
      canvas.height = Math.ceil(height * pixelsPerMillimeter);
      context.font = font;
      context.fillStyle = color;
      context.textAlign = 'left';
      const firstLetter = /\p{Letter}/u.exec(value)?.[0] ?? '';
      context.direction = /[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(firstLetter) ? 'rtl' : 'ltr';
      lines.forEach((text, index) => context.fillText(text, 0, (3.6 + index * lineHeight) * pixelsPerMillimeter));
      return { canvas, height };
    },
  };
}

export async function deployedEmployeesPdf(records: readonly DeployedEmployeeFields[], date: string) {
  const { logo, fonts } = await documentBrand();
  const pdf = createDocument(fonts, 'landscape');
  const font = documentFont(pdf);
  const colors = Object.fromEntries(Object.entries(deployedReportColors).map(([key, value]) => [key, '#' + value]));
  const right = margin + tableWidth;
  const image = pdf.getImageProperties(logo);
  const generated = 'Generated ' + reportDate(date);
  const count = deployedReportCount(records.length);
  const values = records.map(record => [
    record.name, record.phone, reportDate(record.joiningDate), record.department, record.location,
    record.compensationModel, documentAmount(pdf, record.salary),
  ]);
  pdf.setProperties({ title: 'Deployed Employees', author: 'A&H Solutions', subject: 'Employee deployments and compensation' });

  function startPage() {
    const logoWidth = 29;
    const headerY = 32;
    pdf.addImage(logo, 'PNG', margin, 10, logoWidth, logoWidth * image.height / image.width, 'deployment-report-logo');
    pdf.setFont(font, 'normal').setFontSize(9).setTextColor(colors.slate);
    pdf.text(generated, right, 15, { align: 'right' });
    pdf.text(count, right, 20.5, { align: 'right' });
    pdf.setDrawColor(colors.gold).setLineWidth(.45).line(margin, 26, right, 26);
    pdf.setFillColor(colors.navy).rect(margin, headerY, tableWidth, headerHeight, 'F');
    pdf.setTextColor(colors.white).setFontSize(9);
    deployedReportHeaders.forEach((label, column) => {
      const last = column === widths.length - 1;
      pdf.text(label, last ? right - padding : positions[column] + padding, headerY + 5.9, { align: last ? 'right' : 'left' });
    });
    return headerY + headerHeight;
  }

  let y = startPage();
  values.forEach((row, index) => {
    const cells = row.map((value, column) => {
      const bold = column === 0 || column === widths.length - 1;
      const width = widths[column] - padding * 2;
      try {
        verifyDocumentText(pdf, [value]);
      } catch (failure) {
        if (!(failure instanceof UnsupportedDocumentText)) throw failure;
        return browserText(value, width, bold, colors.navy);
      }
      pdf.setFont(font, bold ? 'bold' : 'normal').setFontSize(size);
      return { lines: pdf.splitTextToSize(value, width) as string[], image: undefined };
    });
    const height = Math.max(9.5, Math.max(...cells.map(cell => cell.lines.length)) * lineHeight + 4.8);
    if (y + height > bottom) {
      pdf.addPage();
      y = startPage();
    }
    pdf.setFillColor(index % 2 ? colors.alternate : colors.white).rect(margin, y, tableWidth, height, 'F');
    pdf.setDrawColor(colors.line).setLineWidth(.2).line(margin, y + height, right, y + height);
    cells.forEach((cell, column) => {
      const x = positions[column] + padding;
      if (cell.image) {
        const { canvas, height } = cell.image();
        pdf.addImage(canvas, 'PNG', x, y + 2, widths[column] - padding * 2, height);
        return;
      }
      const last = column === widths.length - 1;
      pdf.setFont(font, column === 0 || last ? 'bold' : 'normal').setFontSize(size).setTextColor(colors.navy);
      cell.lines.forEach((line, index) => pdf.text(line, last ? right - padding : x,
        y + 5.6 + index * lineHeight, { align: last ? 'right' : 'left' }));
    });
    y += height;
  });
  if (!records.length) {
    pdf.setFont(font, 'normal').setFontSize(10).setTextColor(colors.slate);
    pdf.text('No deployed employees recorded.', margin + padding, y + 8);
  }
  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    pdf.setDrawColor(colors.line).setLineWidth(.25).line(margin, 194, right, 194);
    pdf.setFont(font, 'normal').setFontSize(8).setTextColor(colors.slate);
    pdf.text('A&H Solutions', margin, 200);
    pdf.text('Page ' + page + ' of ' + pages, right, 200, { align: 'right' });
  }
  return pdf.output('blob');
}
