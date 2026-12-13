/**
 * One CSV cell. Text is always quoted. Text that a spreadsheet could read as a formula is prefixed so it stays text
 * (phone numbers such as +91 98765 43210 are left alone). Numbers are written as plain numbers.
 */
const cell = (value: string | number | null | undefined) => {
  if (value === null || value === undefined) return '""';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '""';
  const unsafe = /^[\s﻿]*[=+\-@]/.test(value) && !/^[\s﻿]*[+-]?[\d][\d\s().-]*$/.test(value);
  return '"' + (unsafe ? "'" : '') + value.replaceAll('"', '""') + '"';
};

/** The whole file as text: a byte-order mark (so Excel reads accents and the rupee sign correctly), then rows separated by CRLF. */
export const csvText = (rows: (string | number | null | undefined)[][]) => '﻿' + rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
