import { closeSync, fstatSync, openSync, readFileSync, readSync } from 'node:fs';
import { test, expect, type APIRequestContext } from '@playwright/test';

const password = 'LocalPreview26!';
async function token(request: APIRequestContext, account: string) {
  const response = await request.post('http://127.0.0.1:9191/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=local-emulator',
    { data: { email: account + '@example.test', password, returnSecureToken: true } });
  return { Authorization: 'Bearer ' + (await response.json()).idToken };
}

test('search covers the whole register, the activity log is admin-only, and backup age is tracked', async ({ request }) => {
  const admin = await token(request, 'admin'), hr = await token(request, 'hr');
  const hit = await (await request.get('/api/employees?q=amina', { headers: hr })).json();
  expect(hit.items.map((item: { code: string }) => item.code)).toContain('DEMO-001');
  // Wildcards typed by a person are literal text, so they cannot match everything.
  const wild = await (await request.get('/api/employees?q=' + encodeURIComponent('%%'), { headers: hr })).json();
  expect(wild.items).toHaveLength(0);
  expect((await request.get('/api/system/audit', { headers: hr })).status()).toBe(403);
  const log = await (await request.get('/api/system/audit', { headers: admin })).json();
  expect(log.items.length).toBeGreaterThan(0);
  expect(typeof log.items[0].actor).toBe('string');
  expect((await request.get('/api/system/backup?format=bundle', { headers: hr })).status()).toBe(403);
  expect((await request.post('/api/system/backup-done', { headers: hr, data: {} })).status()).toBe(403);
  expect((await request.post('/api/system/backup-done', { headers: admin, data: {} })).ok()).toBe(true);
  expect((await (await request.get('/api/system/status', { headers: admin })).json()).lastBackup.by).toBeTruthy();
});

test('employees can be exported and imported from a spreadsheet', async ({ page }) => {
  await page.goto('/#employees');
  await page.getByRole('tab', { name: 'HR', exact: true }).click();
  await page.getByLabel('Work email').fill('hr@example.test');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByText('CSV tools', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Export CSV' })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  const exported = readFileSync(await (await download).path()!, 'utf8');
  expect(exported).toContain('DEMO-001');

  const code = 'IMP-' + Date.now().toString(36).toUpperCase();
  const csv = [exported.split('\r\n')[0],
    `${code},Imported ${code},Associate,Operations,Srinagar,Manager,Project,2026-02-01,Active,fixed,20000,5000,3000,,`,
    `BAD-1,,Associate,Operations,Srinagar,Manager,Project,2026-02-01,Active,fixed,20000,0,0,,`,
    `DEMO-001,Duplicate,Associate,Operations,Srinagar,Manager,Project,2026-02-01,Active,fixed,20000,0,0,,`].join('\n');
  await page.locator('.file-button input').setInputFiles({ name: 'import.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.getByText('2 ready to add')).toBeVisible();
  await expect(page.getByText('1 with problems')).toBeVisible();
  await page.getByRole('button', { name: 'Add 2 employees' }).click();
  await expect(page.getByText('1 employee added.')).toBeVisible();
  await expect(page.getByText('Employee ID DEMO-001 is already in use')).toBeVisible();
  await page.getByLabel('Search employees').fill('Imported ' + code);
  await expect(page.getByRole('button', { name: 'Imported ' + code, exact: true })).toBeVisible();
});


test('the existing backup button downloads one ZIP from one snapshot', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/#overview');
  await page.getByLabel('Work email').fill('admin@example.test');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByText('System administration', { exact: true }).click();
  const requests: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname === '/api/system/backup') requests.push(url.pathname + url.search);
  });
  const downloaded = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download full backup' }).click();
  const file = await downloaded;
  expect(file.suggestedFilename()).toMatch(/^ah-dashboard-backup-\d{4}-\d{2}-\d{2}\.zip$/);
  const zip = openSync((await file.path())!, 'r');
  try {
    const end = Buffer.alloc(22);
    readSync(zip, end, 0, end.length, fstatSync(zip).size - end.length);
    expect(end.readUInt32LE(0)).toBe(0x06054b50);
    const directory = Buffer.alloc(end.readUInt32LE(12));
    readSync(zip, directory, 0, directory.length, end.readUInt32LE(16));
    for (const name of ['backup.json', 'backup.xlsx', 'manifest.json']) expect(directory.includes(name)).toBe(true);
  } finally {
    closeSync(zip);
  }
  await expect(page.getByRole('status').filter({ hasText: 'Backup downloaded' })).toContainText(/\d+ records and \d+ PDFs/);
  expect(requests).toEqual(['/api/system/backup?format=bundle']);
});
