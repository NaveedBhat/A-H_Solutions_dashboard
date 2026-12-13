import { request, type FullConfig } from '@playwright/test';

export default async function setup(config: FullConfig) {
  const baseURL = config.projects[0].use.baseURL;
  if (!baseURL || new URL(baseURL).hostname !== '127.0.0.1') throw new Error('Browser fixtures require a local dashboard.');
  const client = await request.newContext({ baseURL });
  try {
    const auth = await client.post('http://127.0.0.1:9191/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=local-emulator', {
      data: { email: 'admin@example.test', password: 'LocalPreview26!', returnSecureToken: true },
    });
    if (!auth.ok()) throw new Error('Seed the local Auth emulator with scripts/seed-local.mjs before running browser tests.');
    const { idToken } = await auth.json();
    const headers = { Authorization: 'Bearer ' + idToken };
    const existing = await client.get('/api/employees/DEMO-001', { headers });
    if (existing.ok()) return;
    if (existing.status() !== 404) throw new Error('Cannot check the local employee fixture: ' + existing.status());
    const response = await client.post('/api/employees', { headers, data: {
      code: 'DEMO-001', name: 'Amina Dar', title: 'Operations Associate', department: 'Operations',
      manager: 'Demo manager', location: 'Srinagar', project: 'Unassigned', joiningDate: '2026-01-05', status: 'Active',
      compensation: { model: 'fixed', base: 2400000, housing: 600000, allowances: 100000 },
    } });
    if (!response.ok()) throw new Error('Cannot create the local employee fixture: ' + await response.text());
  } finally {
    await client.dispose();
  }
}
