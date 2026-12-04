import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Context } from 'hono';
import { base64url, CompactSign, compactVerify, createRemoteJWKSet, jwtVerify } from 'jose';
import { z } from 'zod';
import { sha256, opaque, pkceChallenge, TOKEN_PATTERN } from './crypto';
import { stmt } from './db';
import { HttpError } from './http';
import type { Env } from './env';
import { rateLimitPublic } from './rate-limit';

export type App = { Bindings: Env; Variables: { userId: string; sessionId: string } };
type AppContext = Context<App>;
const sessionCookie = '__Host-cs-session';
const oauthCookie = '__Host-cs-oauth';
const oauthCookieType = 'cardsplit-oauth-state';
const oauthMaxAge = 300;
const oauthKeyInfo = new TextEncoder().encode('cardsplit-oauth-cookie-v1');
const cookie = { path: '/', httpOnly: true, secure: true, sameSite: 'Lax' } as const;
const jwks = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'), { timeoutDuration: 5000 });
const oauthState = z.strictObject({
  state: z.string().regex(TOKEN_PATTERN), nonce: z.string().regex(TOKEN_PATTERN),
  verifier: z.string().regex(TOKEN_PATTERN), issuedAt: z.number().int().nonnegative(),
});

async function deriveOAuthCookieKey(appKey: string) {
  const keyBytes = new Uint8Array(base64url.decode(appKey));
  const masterKey = await crypto.subtle.importKey('raw', keyBytes, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: oauthKeyInfo },
    masterKey, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign', 'verify'],
  );
}

export async function ownerSession(c: AppContext) {
  const token = getCookie(c, sessionCookie);
  if (!token || !TOKEN_PATTERN.test(token)) throw new HttpError(401, 'unauthorized');
  const row = await stmt(c.env.DB, `
    SELECT s.user_id, s.id FROM sessions s
    JOIN users u ON u.id = s.user_id AND u.google_subject = ?
    WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?
  `, c.env.GOOGLE_OWNER_SUBJECT, await sha256(token), Date.now()).first<{ user_id: string; id: string }>();
  if (!row) throw new HttpError(401, 'unauthorized');
  return row;
}

export async function startGoogle(c: AppContext) {
  const { APP_HMAC_KEY, ORIGIN, GOOGLE_CLIENT_ID } = c.env;
  if (!GOOGLE_CLIENT_ID || !c.env.GOOGLE_CLIENT_SECRET || !c.env.GOOGLE_OWNER_SUBJECT) {
    throw new HttpError(503, 'service_unconfigured');
  }
  rateLimitPublic(c.req.raw, 'oauth-start');
  const state = opaque();
  const nonce = opaque();
  const verifier = opaque();
  const signed = await new CompactSign(new TextEncoder().encode(JSON.stringify({ state, nonce, verifier, issuedAt: Date.now() })))
    .setProtectedHeader({ alg: 'HS256', typ: oauthCookieType })
    .sign(await deriveOAuthCookieKey(APP_HMAC_KEY));
  setCookie(c, oauthCookie, signed, { ...cookie, maxAge: oauthMaxAge });
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID, redirect_uri: ORIGIN + '/auth/google/callback', scope: 'openid',
    response_type: 'code', state, nonce, code_challenge: await pkceChallenge(verifier), code_challenge_method: 'S256',
  }).toString();
  return c.redirect(url.toString());
}

export async function finishGoogle(c: AppContext) {
  const { APP_HMAC_KEY, DB, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, ORIGIN, GOOGLE_OWNER_SUBJECT } = c.env;
  const state = c.req.query('state');
  const code = c.req.query('code');
  const signed = getCookie(c, oauthCookie);
  if (!state || !TOKEN_PATTERN.test(state) || !code || code.length > 2048 || !signed || signed.length > 1024) {
    throw new HttpError(401, 'login_denied');
  }
  let login: z.infer<typeof oauthState>;
  try {
    const { payload, protectedHeader } = await compactVerify(signed, await deriveOAuthCookieKey(APP_HMAC_KEY), { algorithms: ['HS256'] });
    if (protectedHeader.typ !== oauthCookieType) throw new Error('invalid cookie purpose');
    login = oauthState.parse(JSON.parse(new TextDecoder().decode(payload)));
  } catch {
    throw new HttpError(401, 'login_denied');
  }
  const age = Date.now() - login.issuedAt;
  if (login.state !== state || age < 0 || age >= oauthMaxAge * 1_000) throw new HttpError(401, 'login_denied');
  rateLimitPublic(c.req.raw, 'oauth-callback');
  deleteCookie(c, oauthCookie, cookie);
  let subject: string;
  try {
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(5000),
      body: new URLSearchParams({ code, code_verifier: login.verifier, grant_type: 'authorization_code',
        client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET, redirect_uri: ORIGIN + '/auth/google/callback' }),
    });
    if (!response.ok) throw new Error('token exchange failed');
    const { id_token } = z.object({ id_token: z.string().max(8192) }).parse(await response.json());
    const { payload } = await jwtVerify(id_token, jwks, {
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience: GOOGLE_CLIENT_ID, algorithms: ['RS256'], requiredClaims: ['exp', 'iat', 'sub', 'nonce'], maxTokenAge: '5m',
    });
    if (payload.nonce !== login.nonce ||
        !GOOGLE_OWNER_SUBJECT || payload.sub !== GOOGLE_OWNER_SUBJECT ||
        (payload.azp !== undefined && payload.azp !== GOOGLE_CLIENT_ID) ||
        (Array.isArray(payload.aud) && payload.aud.length > 1 && payload.azp !== GOOGLE_CLIENT_ID)) {
      throw new Error('invalid identity');
    }
    subject = payload.sub;
  } catch {
    throw new HttpError(401, 'login_denied');
  }
  const token = opaque();
  const now = Date.now();
  const hash = await sha256(token);
  const previous = getCookie(c, sessionCookie);
  const statements = [
    stmt(DB, 'INSERT INTO users (id, google_subject, created_at) VALUES (?, ?, ?) ON CONFLICT(google_subject) DO NOTHING',
      crypto.randomUUID(), subject, now),
  ];
  if (previous && TOKEN_PATTERN.test(previous)) {
    statements.push(stmt(DB, `UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL
      AND user_id = (SELECT id FROM users WHERE google_subject = ?)`, now, await sha256(previous), subject));
  }
  statements.push(stmt(DB, `INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at)
    SELECT ?, id, ?, ?, ? FROM users WHERE google_subject = ?`, crypto.randomUUID(), hash, now, now + 28_800_000, subject));
  await DB.batch(statements);
  setCookie(c, sessionCookie, token, { ...cookie, maxAge: 28_800 });
  return c.redirect('/');
}

export async function logout(c: AppContext) {
  await stmt(c.env.DB, 'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id = ? AND revoked_at IS NULL',
    Date.now(), c.get('userId'), c.get('sessionId')).run();
  deleteCookie(c, sessionCookie, cookie);
  return c.body(null, 204);
}
