# CardSplit daily ingest limit and OAuth key separation

The deliverable is a copy of `cardsplit-stateless/`.

| Step | Files | Change, verification and owner decision |
| --- | --- | --- |
| 0 · Baseline | Source copy only | Before editing, ran `npm ci --ignore-scripts`, all 38 tests, TypeScript, the Drizzle check, the Wrangler dry run and full npm audit. All passed. |
| 1 · Daily ingest limit | `src/rate-limit.ts`, `tests/application.test.mjs`, `README.md`, `AUDIT.md` | The owner approved **300 attempts per UTC day per credential**, in addition to **10 per minute**. The Worker uses the existing rate-bucket table and a single guarded upsert so both counters advance together. An attempt counts once it passes both limits, even if later processing rejects or deduplicates its payload. Tests cover the last daily slot under concurrent requests, 429 on the 301st attempt, no counter changes on denial, and a second credential retaining its own budget. |
| 2 · OAuth cookie key | `src/auth.ts`, `tests/application.test.mjs`, `README.md`, `AUDIT.md` | The Worker derives a 256-bit HMAC key with HKDF-SHA256 using an empty salt and the UTF-8 label `cardsplit-oauth-cookie-v1`. It uses the derived key for both HS256 operations. Other HMAC call sites retain their prior keys and inputs. Tests reject a cookie signed with the raw root key, accept a fresh login through the simulated provider, and retain the tampering, expiry and replay checks. |
| 3 · Documentation | `README.md`, `AUDIT.md`, `CHANGELOG.md` | Explained the daily cutoff, write estimates, cookie rotation, and residual dependency on Google's token endpoint. Rotating the root key invalidates in-progress OAuth cookies on rollout. Stored rows stay intact, and a shared-key rotation still needs a plan for matching and deduplication digests. |
| 4 · Verification | `CHANGELOG.md` | Ran the full clean-install sequence again. All 40 tests, TypeScript, Drizzle and the Wrangler dry run passed. The populated upgrade fixture and all fresh local D1 migrations passed through `0006`. Full npm audit reported zero known vulnerabilities. |

## Write-budget arithmetic

Before this change, one credential could reach 14,400 attempts per day at 10 per minute. Unique accepted ingests could drive 14,400 × 3 = **43,200** base mutations across the minute counter, new event and credential timestamp.

With the daily cap, one credential can reach at most 300 admitted attempts per UTC day. A new event adds four base mutations including the added daily counter, so 300 × 4 = **1,200** for unique accepted ingests. A duplicate adds no new event, giving 300 × 3 = **900** for 300 duplicates. These estimates exclude index maintenance, scheduled work and activity elsewhere in the account.

## Hosted checks still open

- Live Google OAuth and callback behavior on the deployed hostname.
- Hosted D1 row accounting, actual quota enforcement and reset at midnight UTC.
- The deployed Worker's request count and Workers Free quota behavior.

The original copy and its archive were compared byte-for-byte. Migrations `0000`–`0006`, financial triggers, Wrangler placeholders, and the seven-day QR default were verified against that baseline.
