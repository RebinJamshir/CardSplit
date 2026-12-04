import { isIP } from 'node:net';
import { hmac } from './crypto';
import { stmt } from './db';
import type { Env } from './env';
import { HttpError } from './http';

const publicLimits = { 'pay-claim': 8, 'oauth-start': 8, 'oauth-callback': 12 } as const;
const maxClientBuckets = 1024;
const publicCounts = new Map<string, number>();
let publicMinute = -1;

export function rateLimitPublic(request: Request, group: keyof typeof publicLimits) {
  const minute = Math.floor(Date.now() / 60_000);
  if (minute !== publicMinute) {
    publicCounts.clear();
    publicMinute = minute;
  }
  const address = request.headers.get('CF-Connecting-IP') ?? '';
  const client = isIP(address) ? address : 'unknown';
  const key = `${group}:${client}`;
  const count = publicCounts.get(key);
  if ((count ?? 0) >= publicLimits[group] || (count === undefined && publicCounts.size >= maxClientBuckets)) {
    throw new HttpError(429, 'rate_limited');
  }
  publicCounts.set(key, (count ?? 0) + 1);
}

export async function rateLimitIngest(env: Env, credentialId: string) {
  const now = Date.now();
  const minute = Math.floor(now / 60_000);
  const dayLength = 86_400_000;
  const utcDay = Math.floor(now / dayLength);
  const [minuteKey, dayKey] = await Promise.all([
    hmac(env.APP_HMAC_KEY, JSON.stringify(['ingest', minute, credentialId])),
    hmac(env.APP_HMAC_KEY, JSON.stringify(['ingest-daily', utcDay, credentialId])),
  ]);
  // Test both persisted counts before allowing either counter to advance.
  const counted = await stmt(env.DB, `
    WITH windows(bucket_key, expires_at, cap) AS (VALUES (?, ?, 10), (?, ?, 300))
    INSERT INTO pay_rate_limits (bucket_key,count,expires_at)
    SELECT bucket_key,1,expires_at FROM windows
    WHERE NOT EXISTS (
      SELECT 1 FROM windows AS guard JOIN pay_rate_limits AS current ON current.bucket_key=guard.bucket_key
      WHERE current.count>=guard.cap
    )
    ON CONFLICT(bucket_key) DO UPDATE SET count=count+1 RETURNING count
  `, minuteKey, (minute + 2) * 60_000, dayKey, (utcDay + 2) * dayLength).all();
  if (counted.results.length !== 2) throw new HttpError(429, 'rate_limited');
}
