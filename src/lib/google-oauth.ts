export const DEFAULT_GOOGLE_AUTH_URI = 'https://accounts.google.com/o/oauth2/v2/auth';
export const DEFAULT_GOOGLE_TOKEN_URI = 'https://oauth2.googleapis.com/token';
export const DEFAULT_GOOGLE_USERINFO_URI = 'https://openidconnect.googleapis.com/v1/userinfo';

export interface SessionTokenPayload {
  uid: string;
  email: string;
  displayName: string;
  provider?: 'google' | 'email';
  photoURL?: string;
  exp: number;
}

export interface GoogleOAuthStatePayload {
  nonce: string;
  redirectUri: string;
  origin: string;
  exp: number;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function utf8Encode(text: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(text);
  const out = new Uint8Array(new ArrayBuffer(encoded.byteLength));
  out.set(encoded);
  return out;
}

function utf8Decode(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    utf8Encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function signHmacPayload(payload: object, secret: string): Promise<string> {
  const dataB64 = toBase64Url(utf8Encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const sigBuf = await crypto.subtle.sign('HMAC', key, utf8Encode(dataB64));
  const sigB64 = toBase64Url(new Uint8Array(sigBuf));
  return `${dataB64}.${sigB64}`;
}

export async function verifyHmacPayload<T extends { exp?: number }>(
  token: string | undefined,
  secret: string
): Promise<T | null> {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [dataB64, sigB64] = parts;
  if (!dataB64 || !sigB64) return null;

  try {
    const key = await importHmacKey(secret);
    const expectedBuf = new Uint8Array(
      await crypto.subtle.sign('HMAC', key, utf8Encode(dataB64))
    );
    const actualBuf = fromBase64Url(sigB64);
    if (!constantTimeEqual(actualBuf, expectedBuf)) return null;

    const parsed = JSON.parse(utf8Decode(fromBase64Url(dataB64))) as T;
    if (typeof parsed.exp === 'number' && Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function sanitizeOrigin(raw: string | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (!isHttps && !isLocalHttp) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function isAllowedPerfelynixOrigin(origin: string, currentOrigin?: string): boolean {
  if (!origin) return false;
  if (currentOrigin && origin === currentOrigin) return true;
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1') {
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    }
    if (parsed.protocol !== 'https:') return false;
    return (
      host === 'perfelynix.com' ||
      host.endsWith('.perfelynix.com') ||
      host.endsWith('.ynlx.eu.cc') ||
      host.endsWith('.workers.dev') ||
      host.endsWith('.run.app')
    );
  } catch {
    return false;
  }
}

export function canonicalizePerfelynixOrigin(raw: string | undefined): string | null {
  const safe = sanitizeOrigin(raw);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    if (parsed.hostname.toLowerCase() === 'www.perfelynix.com') {
      return 'https://perfelynix.com';
    }
    return parsed.origin;
  } catch {
    return safe;
  }
}

export function resolveGoogleRedirectUri(params: {
  requestOrigin?: string;
  appUrl?: string;
  configuredRedirectUri?: string;
}): string {
  const explicit = params.configuredRedirectUri?.trim();
  if (explicit) {
    return explicit.replace(/\/+$/, '');
  }
  const safeOrigin =
    canonicalizePerfelynixOrigin(params.requestOrigin) ||
    canonicalizePerfelynixOrigin(params.appUrl) ||
    'https://perfelynix.com';
  return `${safeOrigin}/auth/google/callback`;
}

export function resolvePostMessageTargetOrigin(
  candidateOrigin: string | undefined,
  fallbackOrigin?: string
): string {
  const safeFallback = canonicalizePerfelynixOrigin(fallbackOrigin) || 'https://perfelynix.com';
  const safeCandidate = sanitizeOrigin(candidateOrigin);
  if (safeCandidate && isAllowedPerfelynixOrigin(safeCandidate, safeFallback)) {
    return safeCandidate;
  }
  return safeFallback;
}

export function buildGoogleCallbackRedirectTarget(
  candidateOrigin: string | undefined,
  errorMessage?: string
): string {
  const safeOrigin = sanitizeOrigin(candidateOrigin);
  const base =
    safeOrigin && isAllowedPerfelynixOrigin(safeOrigin) ? safeOrigin : '';
  const path = base ? `${base}/` : '/';
  if (errorMessage && errorMessage.trim()) {
    return `${path}?oauth_error=${encodeURIComponent(errorMessage.trim().slice(0, 240))}`;
  }
  return path;
}

export function buildGoogleAuthorizeUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  scope?: string;
  authUri?: string;
}): string {
  const base = params.authUri?.trim() || DEFAULT_GOOGLE_AUTH_URI;
  const search = new URLSearchParams({
    client_id: params.clientId.trim(),
    redirect_uri: params.redirectUri,
    response_type: 'code',
    scope: params.scope || 'openid email profile',
    access_type: 'offline',
    include_granted_scopes: 'true',
    prompt: 'select_account',
    state: params.state,
  });
  return `${base}?${search.toString()}`;
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

export function buildSessionCookieHeader(params: {
  name: string;
  value: string;
  maxAgeSec: number;
  isHttps: boolean;
}): string {
  const sameSiteFlags = params.isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax';
  return `${params.name}=${encodeURIComponent(params.value)}; HttpOnly; Path=/; ${sameSiteFlags}; Max-Age=${params.maxAgeSec}`;
}

export function serializeJsonForInlineScript(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
