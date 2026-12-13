export const noCache = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex' };
export const json = (data: unknown, status = 200) => Response.json(data, { status, headers: noCache });
export class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
export async function body(request: Request, limit = 16_384): Promise<unknown> {
  if (!request.headers.get('Content-Type')?.startsWith('application/json')) throw new HttpError(415, 'Expected JSON.');
  const raw = await request.text();
  if (raw.length > limit) throw new HttpError(413, 'Request is too large.');
  try { return JSON.parse(raw); } catch { throw new HttpError(400, 'Invalid JSON.'); }
}
