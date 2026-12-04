# CardSplit

CardSplit is a single-owner finance backend on Cloudflare Workers and D1. The owner confirms bank activity, posts journals, splits booked expenses, and manages public payment links. Payers can view a request and submit a UPI transaction reference. The Worker does not initiate payments or access a bank account.

## Local setup

Use Node 22.13 or newer. Install with `npm ci`. Run `npm run typecheck`, `npm test`, `npm run db:migrate:local`, and `npm run build:check`. Start the Worker with `npm run dev`. The local origin in `wrangler.toml` is HTTPS. Use a browser and OAuth client whose callback setup supports that origin.

Copy `.dev.vars.example` to `.dev.vars` for local development. Set the registered web OAuth client ID and secret, and the Google subject of the sole authorized account. Register the exact callback path `/auth/google/callback`. Provision the subject from an independently verified Google ID token issued for your client. Generate a stable 32-byte base64url HMAC key with `node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url'))"`. Store the key and credentials in local or deployed secrets. The optional UPI VPA is used by the authenticated owner QR route.

## Deploy on Workers Free using `workers.dev`

1. Create a Cloudflare account on Workers Free and set up its `workers.dev` subdomain. Authenticate Wrangler with `npx wrangler login`. [Cloudflare subdomain setup](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)
2. Run `npx wrangler d1 create cardsplit` and paste its `database_id` into the `[[d1_databases]]` entry of your deployment copy of `wrangler.toml`. Keep the binding named `DB`.
3. Set `workers_dev = true` in that copy. Keep preview URLs disabled so there is one intended public origin.
4. Set `[vars].ORIGIN` to the exact HTTPS origin shown in Cloudflare, such as `https://cardsplit.<your-subdomain>.workers.dev`. Use the origin without a trailing slash. To provision `ORIGIN` as a secret instead, remove the plain variable and use `npx wrangler secret put ORIGIN`.
5. In a free Google Cloud project, configure the consent screen for an **External** audience in **Testing** mode. Add your Google account as a test user. Create a **Web application** OAuth client and add the exact `<ORIGIN>/auth/google/callback` to its authorized redirect URIs. [Google OpenID Connect setup](https://developers.google.com/identity/openid-connect/openid-connect)
6. Obtain your Google `sub` once through Google's OAuth Playground. Enable **Use your own OAuth credentials**, temporarily add `https://developers.google.com/oauthplayground` to that client's authorized redirect URIs, request the `openid` scope, and exchange the authorization code for tokens. Verify the returned ID token against Google's signing keys, expected issuer, and your client ID as the audience. Store its `sub` as `GOOGLE_OWNER_SUBJECT`. Remove the Playground redirect URI when finished. Keep the ID token and client secret out of command history and shared logs. [Google OAuth Playground](https://developers.google.com/oauthplayground/)
7. Run `npx wrangler secret put GOOGLE_CLIENT_ID`, `npx wrangler secret put GOOGLE_CLIENT_SECRET`, `npx wrangler secret put GOOGLE_OWNER_SUBJECT`, and `npx wrangler secret put APP_HMAC_KEY`. Paste the freshly generated HMAC key from the local setup instructions. Wrangler may offer to create the Worker when setting its first secret. Set `UPI_VPA` as a secret if you need the owner-only UPI QR route.
8. Run `npx wrangler d1 migrations apply DB --remote` and verify the database target before applying the migration.
9. Run `npx wrangler deploy` and confirm that the printed URL equals your configured `ORIGIN`.
10. Open `<ORIGIN>/auth/google`, sign in as the configured owner, and navigate in the same browser to `<ORIGIN>/api/accounts`. A `200` JSON list confirms login and the D1 binding. An unauthenticated browser session should receive `401` on that endpoint. Follow the [release gate](AUDIT.md#4-open-questions--pre-ship-verification) for hosted financial and recovery checks.

The distributed config uses local placeholders. Apply the account-specific values in your deployment copy. A zone rule is an option only if you already own and manage a domain. The `workers.dev` setup above uses application controls and has no zone dependency.

## API

Amounts are integer paise. Request bodies are strict JSON. Browser owner writes require the exact configured `Origin` and an authenticated session. Use a fresh UUIDv4 per logical financial operation and reuse it with the same body on retries. The owner login starts at `GET /auth/google`.

| Route | Purpose |
| --- | --- |
| `GET /api/accounts`, `POST /api/accounts`, `POST /api/cards` | Create accounts and card records. Cards store only the last four digits. Create one suspense account per owner. |
| `POST /api/credentials`, `GET /api/credentials`, `DELETE /api/credentials/:id` | Issue and revoke scoped device credentials. Save the one-time token on the device. The owner list shows `last_used_at` as UTC epoch milliseconds or `null` for unused credentials. |
| `POST /ingest` | Accept `{channel,text}` with an ingest bearer credential. The initial adapter accepts `INR 1500.00 CREDIT A/C X1234 UTR 123456789012` and the corresponding debit format. Unknown text is discarded after fingerprinting. |
| `GET /api/events`, `POST /api/bank/confirm`, `POST /api/bank/statement-rows` | Review events and attest to independent statement rows. The bulk endpoint takes `{rows:[...]}` with up to eight rows and reports each outcome. |
| `GET /api/bank`, `POST /api/bank/:id/classification`, `POST /api/bank/classifications/:id/reversal` | Review suspense, classify income, expense or refunds, and reverse a classification. |
| `POST /api/bank/transfers`, `POST /api/bank/chargebacks` | Link two confirmed equal-and-opposite legs. A transfer uses different accounts. A full chargeback uses the same account and a later debit. Reverse prior matches/classifications first. |
| `GET /api/journals`, `GET /api/journals/:id`, `POST /api/journals`, `POST /api/journals/:id/reversal` | View postings, post a manual balanced journal, or reverse a manual posting. |
| `POST /api/splits`, `GET /api/splits/:id` | Split a confirmed, classified expense across the owner and other participants. |
| `POST /api/payment-requests`, `GET /api/payment-requests/:id`, `POST /api/payment-requests/:id/cancel` | Manage standalone requests against equity or split requests against receivables. The detail route returns `claimCount` across all tokens and up to 100 claim rows. Unfunded standalone requests may be cancelled. |
| `POST /api/payment-requests/:id/tokens`, `DELETE /api/payment-requests/:id/tokens/:tokenId` | Issue or revoke an invitation. Issuance returns a URL and SVG QR. The default lifetime is seven days. |
| `GET /api/payment-requests/:id/upi-qr` | Download an owner-only UPI QR for the unpaid balance. Share it separately from the invitation when a payer needs it. |
| `GET /pay/:token`, `POST /pay/:token` | View the six public fields as JSON or HTML. Submit a 12-digit UPI reference as JSON or a browser form. Each token can accept up to 20 distinct claims. |
| `POST /api/payment-requests/:id/matches`, `POST /api/matches/:id/reversal` | Allocate confirmed credits and reverse exact allocations. A supplied claim must correspond to the bank reference hash. |
| `GET /api/audit`, `POST /api/logout` | Inspect recent audit events and revoke the current session. |

The owner supplies `accountId`, `suspenseId`, `statementKey`, optional `bankReference`, `direction`, `amount`, and `occurredAt` when confirming a statement row. Provide the institution's stable row key and normalize its references consistently across exports. If a bank cannot provide reliable row identity, review duplicates manually before confirming. The optional `eventId` links a candidate with matching direction, amount and reference when one is available. A matching alert alone is never evidence of settlement.

For example, a ₹1,500 bank credit uses `amount: 150000`. If an allocation of ₹1,000 times out, retry with the original `id` and `amount: 100000`. A retry can return the same success. A different amount with that ID is a conflict. Rate-limited callers receive `Retry-After`. Back off and retain their operation ID through transient failures. After issuing a one-time credential or token, a client that lost the response should revoke any unknown issuance before replacing it.

Admin lists using an `after` parameter accept the last returned UUID and return up to 100 records. Account balances use debits minus credits. Credit-normal accounts such as income, liability and equity normally have negative balances.

### Public claims, authentication and Free quotas

A successful new claim writes the claim and its audit record. Each payment token can accept up to 20 claims, and submissions above the cap return HTTP `409` with `{"error":"claim_limit_reached"}`. The same UPI reference can still be replayed on a valid payable request, subject to request rate limits. SQL enforces the cap after a successful insert, including when concurrent submissions compete for the final slot. Migration `0005` keeps historical claims, including any token already above the limit, and blocks additional claims on those tokens.

Public claim POST, OAuth start and OAuth callback use a bounded in-isolate limiter in fixed one-minute windows. Each route counts the source IP separately. Claim POST and OAuth start allow eight requests per minute, and callback allows twelve. The limiter forgets counts when its isolate is recycled. Different isolates and locations have independent budgets. At 1,024 distinct route/IP buckets, the isolate returns `429` to new buckets, including a new owner login from a source that has no OAuth-start bucket. Wait until the next minute, up to 60 seconds, and retry.

Public GET only reads D1 for a token lookup. Claim POST checks the token and request before counting. OAuth sends state, nonce and the PKCE verifier in a signed, five-minute `__Host-` cookie. The Worker derives its HS256 cookie key from `APP_HMAC_KEY` using HKDF-SHA256. OAuth start and callback validation use no D1 state or rate-counter rows. The callback verifies the cookie and the returned nonce, clears the cookie when taking an exchange attempt, and relies on Google's single-use authorization code to reject replay. Successful sign-in creates an owner session in D1. Start a fresh sign-in if a login was already in progress at upgrade.

Rotating `APP_HMAC_KEY` invalidates in-progress login cookies as soon as the new key is active. Those cookies otherwise expire after five minutes. Rotation leaves stored rows intact, but existing ingest fingerprints, reference digests and rate-bucket lookups depend on the original key. Plan a versioned digest migration before rotating it. Valid callback requests can still reach Google's token endpoint at up to 12 per IP per isolate per minute. If Google is temporarily unavailable, start a fresh sign-in when it recovers.

An ingest request with a missing or malformed credential is rejected before D1 access. A well-formed unknown token can use a credential-lookup read. Each authenticated credential can consume up to **10 attempts per minute and 300 per UTC day**. The Worker advances both counters only if both have capacity. An admitted attempt counts toward both limits even if its payload is later rejected or deduplicated. A daily-cap `429` persists until midnight UTC (05:30 IST). Accepted ingestion records `last_used_at` in the event batch, including acknowledgement of a duplicate event. Rejected ingestion leaves that timestamp alone.

At the daily cap, 300 unique accepted ingests can cause **1,200 base table row mutations** from one credential. Each uses two counter writes, one event write and one credential timestamp write. At 300 accepted duplicate ingests, the same arithmetic gives 900 base mutations because the duplicates add no event rows. Index maintenance, scheduled work, other credentials and other app actions contribute separately to the account total. Use D1 Row Metrics to measure hosted usage.

Anonymous traffic to `/ingest` and `/pay` still counts against the Workers daily request quota on `workers.dev`, including requests rejected by code. The application can apply its limits only once the Worker starts. Check Workers request counts and **D1 Row Metrics weekly** in the Cloudflare dashboard. Cloudflare can change Free limits. The published limits are 100,000 Workers requests, 5 million D1 row reads, and 100,000 D1 row writes per day. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [D1 metrics and limits](https://developers.cloudflare.com/d1/platform/pricing/)

**D1 daily quota exhaustion.** When the account reaches its daily D1 row-read or row-write limit, **every D1 query fails until midnight UTC (05:30 IST)**. This includes ingestion, confirmations and the 15-minute job. Stored data remains intact. Leave the database in place and wait for Cloudflare's automatic reset. [D1 Free enforcement](https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/)

Labels reject runs containing nine or more digits separated only by punctuation or whitespace, and reject contextual OTP, CVV and PIN patterns. `Trip 2026-12-04` passes. `2026-12-04 10:30` is refused because the date and time form one long digit run.

## Recovery and migrations

The SQL in `migrations/` is authoritative for triggers. Keep every statement breakpoint around a whole trigger. Drizzle generation covers the table shapes. Add and review trigger changes in SQL migrations, and exercise them through Wrangler and the test suite.

Run `node scripts/reconcile.mjs /path/to/trusted-snapshot.sqlite owner-uuid` locally against a protected SQLite snapshot. It checks foreign keys, posted journals, account balances, credit allocations, and request balances. The script emits counts and opens the snapshot read-only. For a D1 SQL export, load a trusted export into an isolated SQLite file before running the check. Store exports encrypted, restrict access, and keep them out of the repository and application logs. In a restore, disable traffic, reconcile, invalidate restored sessions and bearer tokens, and reissue credentials before reopening. Retain the HMAC identity key with protected recovery material. Replacing it requires a migration strategy for historical fingerprints.
