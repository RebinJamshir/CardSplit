# CardSplit

CardSplit is a personal finance backend for one owner. Record bank and card activity in a double-entry ledger, split an expense with friends, and track what they still owe. Friends can open a payment link and submit a UPI transaction reference without an account. They pay through their UPI app. CardSplit records repayments after the owner verifies the bank credit.

[See a repayment example](#try-a-repayment-scenario) · [Follow the data](#how-cardsplit-works) · [Run locally](#local-setup) · [Deploy on Cloudflare](#deploy-on-workers-free-using-workersdev) · [Explore the API](#api)

| Who | What you can do |
| --- | --- |
| **Owner** | Sign in with one configured Google account. Confirm statement rows, record journals, split expenses, and match repayments. |
| **Friend** | Open the invitation QR or link, see the amount due, and submit a UPI reference after paying. |
| **Ingest device** | Send normalized SMS or email alerts using a scoped credential. Review and confirmation stay with the owner. |

This release includes the API and a public payment-request page. The owner dashboard and bank-specific Shortcut mappings are outside this release. Hosted checks are tracked in the [release gate](AUDIT.md#4-open-questions--pre-ship-verification).

## Try a repayment scenario

You pay **₹1,200** for dinner and split it equally with two friends. Each person's share is **₹400**. You create a ₹400 payment request for each friend. Expand the steps to see what happens to one request.

<details open>
<summary><strong>1. Book the expense and share the invitation</strong></summary>

Confirm the ₹1,200 bank debit from your statement and classify it as an expense. The split moves the friends' combined ₹800 into receivables, leaving your ₹400 share in expenses. Send each friend their own invitation link or QR. The invitation opens the request page. The optional owner-only UPI QR is a separate code you can share for payment.

</details>

<details>
<summary><strong>2. A friend submits a reference for ₹250. How much is still due?</strong></summary>

**₹400 is still due.** The submitted UPI reference is a claim. It gives the owner something to check against the bank statement. Submitting it records no repayment and creates no ledger posting.

</details>

<details>
<summary><strong>3. Verify the ₹250 credit and match it. What changes?</strong></summary>

Confirm the credit from the bank statement, then match ₹250 to that friend's request. CardSplit posts a balanced repayment journal and reduces the amount due to **₹150**. The request displays `partial`. A later verified match for the remaining ₹150 moves it to `settled`. The other friend's request still shows ₹400 due.

</details>

<details>
<summary><strong>4. The match timed out. Can you safely retry?</strong></summary>

Retry the financial operation with the **same UUID and request body**. If the first write committed, CardSplit returns the recorded outcome without allocating the credit again. If the outcome cannot be confirmed, it returns `503 outcome_unknown_retry_same_id`. A changed body under the same UUID returns a conflict. See the [API retry example](#api).

</details>

## How CardSplit works

```mermaid
flowchart TD
    Device["Phone or email adapter"] -->|"Scoped ingest credential"| Event["Queued bank alert"]
    Event -->|"Scheduled review queue"| Candidate["Candidate for owner review"]
    Statement["Independent bank statement"] --> Confirm["Owner confirms a statement row"]
    Candidate -.->|"Optional alert link"| Confirm
    Confirm --> Suspense["Confirmed bank entry in suspense"]
    Suspense --> Review["Classify income, expense, refund or transfer"]
    Suspense --> Match["Allocate a confirmed credit"]
    Friend["Friend opens an invitation"] --> Claim["Optional UPI reference claim"]
    Claim -.->|"Reference to check"| Match
    Match --> Settled["Balanced journal and updated amount due"]
```

An alert becomes a candidate for review. A statement confirmation creates the bank posting, with **suspense** holding its value until the owner classifies it or allocates it. A payer claim can help link a credit to a request. It has no authority to settle the request.

<details>
<summary><strong>Read the ledger rules</strong></summary>

- **One rupee is 100 paise.** The API sends amounts as integers. For example, ₹250.00 is `25000` and ₹1,200.00 is `120000`. Weighted splits assign whole paise and distribute the remainder so the shares add up to the original amount.
- **Each posted journal balances.** Debits and credits sum to the same amount. Accounts show debits minus credits, so credit-normal accounts such as income, liability and equity usually have negative balances.
- **Allocations respect both limits.** The database reduces the bank credit's unallocated amount and the request's remaining amount in the same write. If either guard fails, the match and its journal roll back.
- **Corrections preserve the history.** Supported reversals write an offsetting journal. A match reversal restores the original allocated amount and records an audit event.

The [audit](AUDIT.md#2-root-cause-fixes--architecture) covers the accounting and concurrency checks in detail.

</details>

<details>
<summary><strong>See what each access boundary protects</strong></summary>

| Surface | Access and data |
| --- | --- |
| Owner API | One configured Google subject, a signed-in session, and a matching origin on writes. Owner queries scope records by owner ID. |
| Ingest | Revocable bearer credentials scoped to ingestion. CardSplit stores a keyed fingerprint and the recognized fields, such as amount and masked account digits. The original message text stays out of storage. |
| Invitation page | A revocable token that expires after seven days by default. The page shows the payee display name, requested amount, remaining balance, description, reference code, and status. |
| UPI QR | The signed-in owner can generate a separate QR for the unpaid balance when a UPI ID is configured. |

Device credentials and payment tokens are stored as hashes. The scheduled job runs every 15 minutes to mark queued alerts as candidates or unrecognized and to clean up expired state. Per-route and per-credential limits are listed under [Security and operating limits](#security-and-operating-limits).

</details>

<details>
<summary><strong>Find the implementation</strong></summary>

| Area | Start here |
| --- | --- |
| Worker routing and cron | [src/index.ts](src/index.ts) |
| Google sign-in and owner security routes | [src/auth.ts](src/auth.ts), [src/security-routes.ts](src/security-routes.ts) |
| Bank alert intake and review | [src/ingestion.ts](src/ingestion.ts) |
| Journal posting, splits, and payment requests | [src/ledger.ts](src/ledger.ts), [src/splits.ts](src/splits.ts), [src/payments.ts](src/payments.ts) |
| TypeScript schema and SQLite triggers | [src/schema.ts](src/schema.ts), [migrations](migrations/) |
| Verification and release notes | [tests](tests/), [AUDIT.md](AUDIT.md), [CHANGELOG.md](CHANGELOG.md) |

**Stack** · TypeScript and Hono on Cloudflare Workers, with D1 (SQLite), Drizzle ORM, Wrangler, and Miniflare for local tests.

</details>

## Local setup

Use Node.js **22.13 or newer** and npm. From the repository root, install dependencies and run the checks.

```sh
npm ci
npm run typecheck
npm test
npx drizzle-kit check
npm run build:check
```

<details>
<summary><strong>Configure local credentials, migrate the database, and start the Worker</strong></summary>

Copy `.dev.vars.example` to `.dev.vars`. Keep that file private. Set the registered web OAuth client ID and secret, and the Google subject of the sole authorized account. Obtain the subject from an independently verified Google ID token issued for your OAuth client. See the Google setup steps under [Deploy on Workers Free](#deploy-on-workers-free-using-workersdev).

Generate a stable 32-byte base64url HMAC key and store it as `APP_HMAC_KEY` in `.dev.vars`.

```sh
node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64url'))"
```

Set `UPI_VPA` only if you need to test the authenticated owner QR route. Then run the local SQLite migrations and start the Worker.

```sh
npm run db:migrate:local
npm run dev
```

The configured local origin is `https://localhost:8787`. Open it on the computer running Wrangler. With `APP_HMAC_KEY` configured, the root endpoint returns `{"service":"CardSplit"}`. For local sign-in, register `https://localhost:8787/auth/google/callback` with an OAuth client that accepts that exact origin and callback, then open `/auth/google`.

</details>

## Deploy on Workers Free using `workers.dev`

You need a Cloudflare account, a D1 database, and a Google web OAuth client. Start with a dedicated staging database for the hosted checks.

<details>
<summary><strong>Show the Cloudflare and Google deployment steps</strong></summary>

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

</details>

## API

Amounts are integer paise. Request bodies are strict JSON. Browser owner writes require the exact configured `Origin` and an authenticated session. Use a fresh UUIDv4 per logical financial operation and reuse it with the same body on retries. The owner login starts at `GET /auth/google`.

<details>
<summary><strong>Accounts, credentials, and audit</strong></summary>

| Route | Purpose |
| --- | --- |
| `GET /api/accounts`, `POST /api/accounts`, `POST /api/cards` | Create accounts and card records. Cards store only the last four digits. Create one suspense account per owner. |
| `POST /api/credentials`, `GET /api/credentials`, `DELETE /api/credentials/:id` | Issue and revoke scoped device credentials. Save the one-time token on the device. The owner list shows `last_used_at` as UTC epoch milliseconds or `null` for unused credentials. |
| `GET /api/audit`, `POST /api/logout` | Inspect recent audit events and revoke the current session. |

</details>

<details>
<summary><strong>Ingestion, bank review, and journals</strong></summary>

| Route | Purpose |
| --- | --- |
| `POST /ingest` | Accept `{channel,text}` with an ingest bearer credential. The initial adapter accepts `INR 1500.00 CREDIT A/C X1234 UTR 123456789012` and the corresponding debit format. Unknown text is discarded after fingerprinting. |
| `GET /api/events`, `POST /api/bank/confirm`, `POST /api/bank/statement-rows` | Review events and attest to independent statement rows. The bulk endpoint takes `{rows:[...]}` with up to eight rows and reports each outcome. |
| `GET /api/bank`, `POST /api/bank/:id/classification`, `POST /api/bank/classifications/:id/reversal` | Review suspense, classify income, expense or refunds, and reverse a classification. |
| `POST /api/bank/transfers`, `POST /api/bank/chargebacks` | Link two confirmed equal-and-opposite legs. A transfer uses different accounts. A full chargeback uses the same account and a later debit. Reverse prior matches/classifications first. |
| `GET /api/journals`, `GET /api/journals/:id`, `POST /api/journals`, `POST /api/journals/:id/reversal` | View postings, post a manual balanced journal, or reverse a manual posting. |

</details>

<details>
<summary><strong>Splits, payment links, claims, and matches</strong></summary>

| Route | Purpose |
| --- | --- |
| `POST /api/splits`, `GET /api/splits/:id` | Split a confirmed, classified expense across the owner and other participants. |
| `POST /api/payment-requests`, `GET /api/payment-requests/:id`, `POST /api/payment-requests/:id/cancel` | Manage standalone requests against equity or split requests against receivables. The detail route returns `claimCount` across all tokens and up to 100 claim rows. Unfunded standalone requests may be cancelled. |
| `POST /api/payment-requests/:id/tokens`, `DELETE /api/payment-requests/:id/tokens/:tokenId` | Issue or revoke an invitation. Issuance returns a URL and SVG QR. The default lifetime is seven days. |
| `GET /api/payment-requests/:id/upi-qr` | Download an owner-only UPI QR for the unpaid balance. Share it separately from the invitation when a payer needs it. |
| `GET /pay/:token`, `POST /pay/:token` | View the six public fields as JSON or HTML. Submit a 12-digit UPI reference as JSON or a browser form. Each token can accept up to 20 distinct claims. |
| `POST /api/payment-requests/:id/matches`, `POST /api/matches/:id/reversal` | Allocate confirmed credits and reverse exact allocations. A supplied claim must correspond to the bank reference hash. |

</details>

<details>
<summary><strong>Statement fields, pagination, and safe retries</strong></summary>

The owner supplies `accountId`, `suspenseId`, `statementKey`, optional `bankReference`, `direction`, `amount`, and `occurredAt` when confirming a statement row. Provide the institution's stable row key and normalize its references consistently across exports. If a bank cannot provide reliable row identity, review duplicates manually before confirming. The optional `eventId` links a candidate with matching direction, amount and reference when one is available. A matching alert alone is never evidence of settlement.

For example, a ₹1,500 bank credit uses `amount: 150000`. If an allocation of ₹1,000 times out, retry with the original `id` and `amount: 100000`. A retry can return the same success. A different amount with that ID is a conflict. A `503 outcome_unknown_retry_same_id` means the server could not confirm the result. Rate-limited callers receive `Retry-After`. Back off and retain their operation ID through transient failures. After issuing a one-time credential or token, a client that lost the response should revoke any unknown issuance before replacing it.

Admin lists using an `after` parameter accept the last returned UUID and return up to 100 records. Account balances use debits minus credits. Credit-normal accounts such as income, liability and equity normally have negative balances.

</details>

## Security and operating limits

Each ingest credential can use **10 attempts per minute** and **300 attempts per UTC day**. An invitation can record up to **20 claims**. Expand the sections for details on quotas, sign-in, and recovery.

<details>
<summary><strong>Payment claims, login limits, and signing keys</strong></summary>

A successful new claim writes the claim and its audit record. Each payment token can accept up to 20 claims, and submissions above the cap return HTTP `409` with `{"error":"claim_limit_reached"}`. The same UPI reference can still be replayed on a valid payable request, subject to request rate limits. SQL enforces the cap after a successful insert, including when concurrent submissions compete for the final slot. Migration `0005` keeps historical claims, including any token already above the limit, and blocks additional claims on those tokens.

Public claim POST, OAuth start and OAuth callback use a bounded in-isolate limiter in fixed one-minute windows. Each route counts the source IP separately. Claim POST and OAuth start allow eight requests per minute, and callback allows twelve. The limiter forgets counts when its isolate is recycled. Different isolates and locations have independent budgets. At 1,024 distinct route/IP buckets, the isolate returns `429` to new buckets, including a new owner login from a source that has no OAuth-start bucket. Wait until the next minute, up to 60 seconds, and retry.

Public GET only reads D1 for a token lookup. Claim POST checks the token and request before counting. OAuth sends state, nonce and the PKCE verifier in a signed, five-minute `__Host-` cookie. The Worker derives its HS256 cookie key from `APP_HMAC_KEY` using HKDF-SHA256. OAuth start and callback validation use no D1 state or rate-counter rows. The callback verifies the cookie and the returned nonce, clears the cookie when taking an exchange attempt, and relies on Google's single-use authorization code to reject replay. Successful sign-in creates an owner session in D1. Start a fresh sign-in if a login was already in progress at upgrade.

Rotating `APP_HMAC_KEY` invalidates in-progress login cookies as soon as the new key is active. Those cookies otherwise expire after five minutes. Rotation leaves stored rows intact, but existing ingest fingerprints, reference digests and rate-bucket lookups depend on the original key. Plan a versioned digest migration before rotating it. Valid callback requests can still reach Google's token endpoint at up to 12 per IP per isolate per minute. If Google is temporarily unavailable, start a fresh sign-in when it recovers.

</details>

<details>
<summary><strong>Ingestion writes, Free plan quotas, and text screening</strong></summary>

An ingest request with a missing or malformed credential is rejected before D1 access. A well-formed unknown token can use a credential-lookup read. Each authenticated credential can consume up to **10 attempts per minute and 300 per UTC day**. The Worker advances both counters only if both have capacity. An admitted attempt counts toward both limits even if its payload is later rejected or deduplicated. A daily-cap `429` persists until midnight UTC (05:30 IST). Accepted ingestion records `last_used_at` in the event batch, including acknowledgement of a duplicate event. Rejected ingestion leaves that timestamp alone.

At the daily cap, 300 unique accepted ingests can cause **1,200 base table row mutations** from one credential. Each uses two counter writes, one event write and one credential timestamp write. At 300 accepted duplicate ingests, the same arithmetic gives 900 base mutations because the duplicates add no event rows. Index maintenance, scheduled work, other credentials and other app actions contribute separately to the account total. Use D1 Row Metrics to measure hosted usage.

Anonymous traffic to `/ingest` and `/pay` still counts against the Workers daily request quota on `workers.dev`, including requests rejected by code. The application can apply its limits only once the Worker starts. Check Workers request counts and **D1 Row Metrics weekly** in the Cloudflare dashboard. Cloudflare can change Free limits. The published limits are 100,000 Workers requests, 5 million D1 row reads, and 100,000 D1 row writes per day. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [D1 metrics and limits](https://developers.cloudflare.com/d1/platform/pricing/)

**D1 daily quota exhaustion.** When the account reaches its daily D1 row-read or row-write limit, **every D1 query fails until midnight UTC (05:30 IST)**. This includes ingestion, confirmations and the 15-minute job. Stored data remains intact. Leave the database in place and wait for Cloudflare's automatic reset. [D1 Free enforcement](https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/)

Labels reject runs containing nine or more digits separated only by punctuation or whitespace, and reject contextual OTP, CVV and PIN patterns. `Trip 2026-12-04` passes. `2026-12-04 10:30` is refused because the date and time form one long digit run.

</details>

## Recovery and migrations

<details>
<summary><strong>Migration history and backup restoration</strong></summary>

The SQL in `migrations/` is authoritative for triggers. Keep every statement breakpoint around a whole trigger. Drizzle generation covers the table shapes. Add and review trigger changes in SQL migrations, and exercise them through Wrangler and the test suite.

Run `node scripts/reconcile.mjs /path/to/trusted-snapshot.sqlite owner-uuid` locally against a protected SQLite snapshot. It checks foreign keys, posted journals, account balances, credit allocations, and request balances. The script emits counts and opens the snapshot read-only. For a D1 SQL export, load a trusted export into an isolated SQLite file before running the check. Store exports encrypted, restrict access, and keep them out of the repository and application logs. In a restore, disable traffic, reconcile, invalidate restored sessions and bearer tokens, and reissue credentials before reopening. Retain the HMAC identity key with protected recovery material. Replacing it requires a migration strategy for historical fingerprints.

</details>

Before using real financial data, complete the [hosted release gate](AUDIT.md#prioritized-release-gate). It covers live OAuth and D1, bank statement mapping, UPI QR checks, quotas, and a restore drill.
