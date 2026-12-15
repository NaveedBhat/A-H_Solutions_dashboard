// Local demo data: Auth emulator accounts, matching D1 staff and a synthetic signing image.
//   firebase emulators:start --only auth --project demo-ah-portal      (in one terminal)
//   npm run db:migrate:local && node scripts/seed-local.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';

import { tmpdir } from 'node:os';
import { join } from 'node:path';

const auth = 'http://127.0.0.1:9191/identitytoolkit.googleapis.com/v1';
const password = 'LocalPreview26!';
const accounts = [
  ['admin@example.test', 'Portal Admin', 'admin'],
  ['hr@example.test', 'HR Reviewer', 'hr'],
  ['payroll@example.test', 'Payroll Staff', 'payroll'],
  ['field@example.test', 'Field Staff', 'field'],
];
const post = (url, data) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
const q = value => "'" + String(value).replaceAll("'", "''") + "'";
const insert = (collection, id, data, extra = {}) => {
  const now = new Date().toISOString();
  return `INSERT OR REPLACE INTO records (collection, id, snapshot, sort_at, rev${Object.keys(extra).map(key => ', ' + key).join('')}) VALUES (${q(collection)}, ${q(id)}, ${q(JSON.stringify(data))}, ${q(now)}, 1${Object.values(extra).map(value => ', ' + q(value)).join('')});`;
};

const sql = [];
for (const [email, displayName, role] of accounts) {
  let response = await post(`${auth}/accounts:signUp?key=local-emulator`, { email, password, returnSecureToken: true });
  if (response.status === 400) response = await post(`${auth}/accounts:signInWithPassword?key=local-emulator`, { email, password, returnSecureToken: true });
  if (!response.ok) throw new Error(`Could not seed local auth (${response.status}). Is the Auth emulator running?`);
  const { localId } = await response.json();
  sql.push(insert('portalStaff', localId, { uid: localId, displayName, role, projectIds: [], active: true }));
}
const dir = mkdtempSync(join(tmpdir(), 'ah-local-seed-'));
const sqlFile = join(dir, 'seed.sql');
const pngFile = join(dir, 'test-signature.png');
const stampFile = join(dir, 'existing-stamp.png');
const persistence = process.argv[2] ? ['--persist-to', process.argv[2]] : [];
const local = ['--local', '--env', 'local', ...persistence];
try {
  writeFileSync(sqlFile, sql.join('\n'));
  execFileSync('node_modules/.bin/wrangler', ['d1', 'execute', 'ah-dashboard-local', ...local, '--file', sqlFile], { stdio: 'inherit' });
  // A synthetic image in a dedicated local object. Company signatures use a separate object.
  writeFileSync(pngFile, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAICAIAAAAX52r4AAAAFklEQVR4nGMQUXCgKWIYtWDUgsFvAQCxSXQB2OwqHAAAAABJRU5ErkJggg==', 'base64'));
  execFileSync('node_modules/.bin/wrangler', ['r2', 'object', 'put', 'ah-dashboard-local/private/signatures/local-test.png', ...local, '--file', pngFile], { stdio: 'inherit' });
  const stampObject = 'ah-dashboard-local/private/stamps/company-v1.png';
  try {
    execFileSync('node_modules/.bin/wrangler', ['r2', 'object', 'get', stampObject, ...local, '--file', stampFile], { stdio: 'pipe' });
  } catch {
    execFileSync('node_modules/.bin/wrangler', ['r2', 'object', 'put', stampObject, ...local, '--file', pngFile], { stdio: 'inherit' });
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
console.info('Local accounts and synthetic signing image are ready.');
