/** Crypto helpers: HMAC tokens, PBKDF2 password hashes, constant-time compare, IP hashing. */
const enc = new TextEncoder();

export function b64url(buf: ArrayBuffer | Uint8Array): string {
  const b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64url(s: string): Uint8Array<ArrayBuffer> {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

export function safeEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const len = Math.max(a.length, b.length);
  let r = a.length ^ b.length;
  for (let i = 0; i < len; i++) r |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return r === 0;
}

async function hmacKey(secret: string) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}

export async function hmac(secret: string, data: string): Promise<string> {
  return b64url(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(data)));
}

/** Signed token "payload.sig" where payload is base64url JSON. */
export async function signToken(secret: string, payload: Record<string, unknown>): Promise<string> {
  const p = b64url(enc.encode(JSON.stringify(payload)));
  return `${p}.${await hmac(secret, p)}`;
}

export async function verifyToken<T = Record<string, unknown>>(secret: string, token: string | null | undefined): Promise<T | null> {
  if (!token || typeof token !== 'string' || token.length > 2000) return null;
  const [p, sig] = token.split('.');
  if (!p || !sig) return null;
  if (!safeEqual(sig, await hmac(secret, p))) return null;
  try {
    const obj = JSON.parse(new TextDecoder().decode(fromB64url(p)));
    if (typeof obj.exp === 'number' && obj.exp < Date.now() / 1000) return null;
    return obj as T;
  } catch {
    return null;
  }
}

const ITER = 100_000; // Workers' PBKDF2 maximum.

export async function hashPassword(pw: string, saltBytes?: Uint8Array<ArrayBuffer>): Promise<string> {
  const salt = saltBytes || crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER }, key, 256);
  return `pbkdf2$${ITER}$${b64url(salt)}$${b64url(bits)}`;
}

export async function verifyPassword(pw: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  const [alg, iter, salt, hash] = stored.split('$');
  if (alg !== 'pbkdf2' || Number(iter) !== ITER || !salt || !hash) return false;
  const again = await hashPassword(pw, fromB64url(salt));
  return safeEqual(again, stored);
}

export async function ipHash(ip: string, secret: string): Promise<string> {
  return ip ? (await hmac(secret, `ip:${ip}`)).slice(0, 22) : '';
}
