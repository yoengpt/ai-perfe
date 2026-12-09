import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGoogleAuthorizeUrl,
  buildGoogleCallbackRedirectTarget,
  buildSessionCookieHeader,
  canonicalizePerfelynixOrigin,
  parseCookieHeader,
  resolveGoogleRedirectUri,
  resolvePostMessageTargetOrigin,
  sanitizeOrigin,
  serializeJsonForInlineScript,
  signHmacPayload,
  verifyHmacPayload,
  type GoogleOAuthStatePayload,
} from './google-oauth';

test('signHmacPayload and verifyHmacPayload round-trip and reject tampering', async () => {
  const secret = 'test-secret-key-32-chars-minimum';
  const token = await signHmacPayload(
    {
      uid: 'google_12345',
      email: 'user@example.com',
      displayName: 'Test User',
      provider: 'google',
      exp: Date.now() + 60_000,
    },
    secret
  );

  const verified = await verifyHmacPayload<{ uid: string; provider: string; exp: number }>(
    token,
    secret
  );
  assert.ok(verified);
  assert.equal(verified.uid, 'google_12345');
  assert.equal(verified.provider, 'google');

  const tampered = token.slice(0, -2) + 'xx';
  assert.equal(await verifyHmacPayload(tampered, secret), null);
  assert.equal(await verifyHmacPayload(token, 'wrong-secret'), null);
});

test('verifyHmacPayload rejects expired tokens', async () => {
  const secret = 'test-secret-key-32-chars-minimum';
  const expired = await signHmacPayload(
    {
      nonce: 'abc',
      redirectUri: 'https://perfelynixs.ynlx.eu.cc/auth/google/callback',
      origin: 'https://perfelynixs.ynlx.eu.cc',
      exp: Date.now() - 1000,
    } satisfies GoogleOAuthStatePayload,
    secret
  );
  assert.equal(await verifyHmacPayload(expired, secret), null);
});

test('resolveGoogleRedirectUri prefers explicit URI and canonicalizes www.perfelynix.com', () => {
  assert.equal(
    resolveGoogleRedirectUri({
      requestOrigin: 'https://perfelynixs.ynlx.eu.cc',
      appUrl: 'https://ynlx.eu.cc',
    }),
    'https://perfelynixs.ynlx.eu.cc/auth/google/callback'
  );
  assert.equal(
    resolveGoogleRedirectUri({
      requestOrigin: 'https://www.perfelynix.com',
      appUrl: 'https://perfelynix.com',
    }),
    'https://perfelynix.com/auth/google/callback'
  );
  assert.equal(
    canonicalizePerfelynixOrigin('https://www.perfelynix.com/chat'),
    'https://perfelynix.com'
  );
  assert.equal(
    resolveGoogleRedirectUri({
      requestOrigin: 'javascript:alert(1)',
      appUrl: 'https://ynlx.eu.cc',
    }),
    'https://ynlx.eu.cc/auth/google/callback'
  );
  assert.equal(
    resolveGoogleRedirectUri({
      requestOrigin: 'https://ynlx.eu.cc',
      configuredRedirectUri: 'https://perfelynixs.ynlx.eu.cc/auth/google/callback/',
    }),
    'https://perfelynixs.ynlx.eu.cc/auth/google/callback'
  );
});

test('resolvePostMessageTargetOrigin and buildGoogleCallbackRedirectTarget reject untrusted origins', () => {
  assert.equal(
    resolvePostMessageTargetOrigin('https://perfelynix.com', 'https://auth.perfelynix.com'),
    'https://perfelynix.com'
  );
  assert.equal(
    resolvePostMessageTargetOrigin('https://evil.example.com', 'https://perfelynix.com'),
    'https://perfelynix.com'
  );
  assert.equal(
    buildGoogleCallbackRedirectTarget('https://evil.example.com', 'Access denied'),
    '/?oauth_error=Access%20denied'
  );
  assert.equal(
    buildGoogleCallbackRedirectTarget('https://perfelynix.com'),
    'https://perfelynix.com/'
  );
});

test('sanitizeOrigin blocks non-https remote URLs and allows localhost http', () => {
  assert.equal(sanitizeOrigin('http://localhost:3000/foo'), 'http://localhost:3000');
  assert.equal(sanitizeOrigin('https://ynlx.eu.cc/path'), 'https://ynlx.eu.cc');
  assert.equal(sanitizeOrigin('http://evil.example.com'), null);
  assert.equal(sanitizeOrigin('javascript:alert(1)'), null);
});

test('buildGoogleAuthorizeUrl includes required OAuth parameters', () => {
  const url = new URL(
    buildGoogleAuthorizeUrl({
      clientId: '563137937370-su7i3eketd4upa8bq2enh49ka98d6sh9.apps.googleusercontent.com',
      redirectUri: 'https://perfelynix.com/auth/google/callback',
      state: 'signed.state',
    })
  );
  assert.equal(url.origin, 'https://accounts.google.com');
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://perfelynix.com/auth/google/callback');
  assert.equal(url.searchParams.get('state'), 'signed.state');
  assert.ok(url.searchParams.get('scope')?.includes('email'));
});

test('parseCookieHeader and buildSessionCookieHeader handle iframe HTTPS cookies', () => {
  const header = buildSessionCookieHeader({
    name: 'pplx_session',
    value: 'tok.123',
    maxAgeSec: 3600,
    isHttps: true,
  });
  assert.ok(header.includes('HttpOnly'));
  assert.ok(header.includes('SameSite=None; Secure; Partitioned'));

  const parsed = parseCookieHeader('foo=bar; pplx_session=tok.123');
  assert.equal(parsed.foo, 'bar');
  assert.equal(parsed.pplx_session, 'tok.123');
});

test('serializeJsonForInlineScript escapes closing script characters', () => {
  const serialized = serializeJsonForInlineScript({ name: '</script><img onerror=alert(1)>' });
  assert.ok(!serialized.includes('<'));
  assert.ok(!serialized.includes('>'));
});
