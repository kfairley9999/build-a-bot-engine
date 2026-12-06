export const SEC_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

export function json(obj: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SEC_HEADERS, ...extra } });
}

export function corsHeaders(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

export function originAllowed(origin: string, allowed: string[], devLocalhost: boolean): boolean {
  if (!origin) return false;
  if (allowed.includes(origin)) return true;
  return devLocalhost && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

export async function readJson(req: Request, max = 8_000): Promise<any> {
  const len = Number(req.headers.get('Content-Length') || 0);
  if (len > max) throw new Error('too large');
  const t = await req.text();
  if (t.length > max) throw new Error('too large');
  return JSON.parse(t);
}
