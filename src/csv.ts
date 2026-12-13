import type { User } from 'firebase/auth';
import { api, type PageResult } from './client';

export { csvText } from './csvFormat';
import { csvText } from './csvFormat';

export function saveFile(name: string, file: Blob) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url; link.download = name; link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCsv(name: string, rows: (string | number | null | undefined)[][]) {
  saveFile(name, new Blob([csvText(rows)], { type: 'text/csv;charset=utf-8' }));
}

/** Every page of a register, not only the part on screen. */
export async function fetchAll<T>(user: User, path: string) {
  const items: T[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 400; page++) {
    const separator = path.includes('?') ? '&' : '?';
    const result: PageResult<T> = await api(user, cursor ? `${path}${separator}cursor=${encodeURIComponent(cursor)}` : path);
    items.push(...result.items);
    cursor = result.next;
    if (!cursor) break;
  }
  return items;
}

export const fileDate = () => new Date().toISOString().slice(0, 10);

/** Reads CSV text, including quoted cells with commas, quotes and line breaks. */
export function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [], value = '', quoted = false;
  const input = text.replace(/^﻿/, '');
  for (let at = 0; at < input.length; at++) {
    const char = input[at];
    if (quoted) {
      if (char === '"' && input[at + 1] === '"') { value += '"'; at++; }
      else if (char === '"') quoted = false;
      else value += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') { row.push(value); value = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[at + 1] === '\n') at++;
      row.push(value); value = '';
      if (row.some(item => item.trim())) rows.push(row);
      row = [];
    } else value += char;
  }
  row.push(value);
  if (row.some(item => item.trim())) rows.push(row);
  return rows;
}
