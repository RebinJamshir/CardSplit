# CardSplit final build and security audit

## 1. Deep audit & failure modes

Severity reflects the impact of an omitted control in the blueprint. The code paths under review are the foundational Workers API and D1 ledger in this workspace.

| ID and severity | Where and failure | Implemented control and verification |
| --- | --- | --- |
| **CS-001 · Alert authenticity · High** | An authenticated device forwards a fabricated credit for ₹1,500 after a payer submits a matching UPI reference. Automatically trusting those two inputs would make the request appear paid without money arriving. | Ingestion projects untrusted candidates. A separate owner route requires a stable row identity from an independent bank statement. Matches reference only confirmed transactions. The integration test tries a candidate ID as a credit and verifies the request remains open until owner confirmation. |
| **CS-002 · Partial batch commit · High** | Two ₹1,000 allocations compete for a ₹1,500 credit or request. A zero-row predicate can leave a later write running and overstate paid balances. | The match insert fires guarded decrements on both records. The trigger checks each affected-row count and aborts on a miss. Tests race both limits, check the losing balance, and force a failure after a trigger has written ledger and audit records. [D1 batch behavior](https://developers.cloudflare.com/d1/worker-api/d1-database/#multi-write-atomic-batch) |
| **CS-003 · Ambiguous response and replay · High** | A commit succeeds and the request times out. Resubmitting as a new operation can add another ₹1,000, even when both operations satisfy amount limits. | Financial writes use unique tenant-scoped operation identity, a digest of the validated payload, and a readback to resolve uncertain commits. Tests replay after a discarded response, race duplicate keys, and submit a modified amount with the same key. [D1 retry guidance](https://developers.cloudflare.com/d1/best-practices/retry-queries/) |
| **CS-004 · Destructive migration · High** | Rebuilding a parent table with deferred foreign keys can cascade into posted children, including ledger history. | D1 enforces foreign keys, the schema sets explicit restrictions, and the migrations preserve table identity. The contract suite verifies orphan rejection and DDL rollback. Verify each future rebuild on a staged copy using row counts, reconciliation, and `foreign_key_check`. [D1 foreign keys](https://developers.cloudflare.com/d1/sql-api/foreign-keys/) |
| **CS-005 · Out-of-balance or mutable history · High** | A ₹500 credit and ₹499 debit commit separately. A later line edit can also change history without updating balances. | The posting trigger enforces balanced signed paise before a draft becomes posted. Lines and posted headers are immutable through the application schema. Corrections create exact inverse postings with an audit row. Tests reject an unbalanced draft and a forged reversal, and independently recompute balances. |
| **CS-006 · Ownership and login confusion · High** | A valid Google account other than the owner signs in, or a browser is induced to mutate records with the owner's cookie. A UUID-only child foreign key can leave a broken tenant relationship. | Google subject allowlist, signed issuer/audience validation, nonce, PKCE, signed five-minute state cookie, short session lifetime and exact-Origin checks. Google enforces single-use authorization codes. Child records use composite tenant-and-parent FKs. Tests reject the wrong subject, a bad nonce, a replayed code through the simulated provider, cross-origin writes and a cross-tenant allocation. [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect) |
| **CS-007 · Credential disclosure and stale authorization · High** | A database export exposes reusable secrets, or a revoked device continues to inject after a previous auth read. | Secrets are 256-bit random values with only SHA-256 digests persisted. Ingestion checks the live scope, expiry, revocation, credential ID and tenant in the INSERT itself. Tests revoke a credential and reject subsequent submissions. Previously authorized owner requests can finish after logout if their session lookup already completed. |
| **CS-008 · Public link leakage and abuse · High** | A QR link gets copied into analytics or security logs, or an endpoint serializes internal request objects. A leaked active link can reveal the payment description and accept claims. | The public DTO has six explicit fields. HTML escapes public text. The Worker marks responses no-store/no-referrer and checks token revocation and expiry on GET and claim writes. Claims have a per-isolate source limit and a lifetime SQL cap per token. Public GET checks token validity using a read-only path. Tests cover the response allowlist, HTML injection, rate limiting, and revoked or expired tokens. Review deployed logs for token exposure. |
| **CS-009 · Ingestion secrets and forgery · High** | SMS contains an OTP, PAN, CVV, or a spoofed sender label. Raw persistence would expose financial credentials through logs or recovery copies. | Byte bounds precede parsing. The anchored adapter persists only direction, integer amount, masked last four and keyed fingerprints. Unrecognized text is discarded. No sender text or forwarded email header authorizes confirmation. Tests inspect stored records and check oversized payload rejection. |
| **CS-010 · Refund, transfer and repayment misclassification · High** | A ₹1,500 transfer gets counted as income, a ₹1,000 refund and ₹501 refund exceed the original ₹1,500 expense, or a returned credit leaves a request marked paid. | Bank movements first go to suspense. Classification is exclusive, refunds are capped against the original eligible expense, and transfers and full chargebacks pair real bank legs. A match reversal restores capacity and reverses its journal. Tests cover direction, refund caps, paired transfers, chargebacks and exact reversal. |
| **CS-011 · Rounding and precision · Medium** | Three shares of ₹1.00 can sum to ₹0.99 if independently rounded. Large balances can cross the exact JavaScript integer range even though SQLite accepts them. | BigInt largest-remainder division conserves paise with a stable tie break. The schema bounds integer amounts and caches, and limits journal lines. Tests cover paise parsing, public formatting and the ₹0.34/₹0.33/₹0.33 split. SQLite INTEGER affinity can coerce a numerically integral value at storage. The API accepts only JSON numbers for paise. |
| **CS-012 · Exhaustion, retention and recovery · Medium** | Overlapping jobs may process the same event, unbounded reads may exhaust Worker quotas, and restoration can revive QR or session secrets. | Jobs move a bounded batch of still-queued events in an atomic update. Endpoints constrain body size, parameters, statement batches and page sizes. Recovery uses independent reconciliation and explicitly invalidates restored capabilities. Test two overlapping runs locally and perform restore and volume drills in staging. [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) · [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) |

The blueprint's original choices of integer paise, hashed high-entropy capabilities, database uniqueness, and a separate public request projection were preserved.

### Follow-up fixes and regression tests

| Finding | Fix | Verification test |
| --- | --- | --- |
| **CS-013 · Public and OAuth state or counter writes · High** | Public GET is read-only. Claim POST, OAuth start and OAuth callback use per-IP, per-isolate limits of 8, 8 and 12 per minute respectively. The OAuth cookie replaces D1 login state and uses a key derived separately with HKDF-SHA256. Only successful login creates an owner session. Invalid claims and callbacks are rejected before any D1 write. | `OAuth rejects a cookie signed with the raw app HMAC key before D1 or Google`, `OAuth starts write no D1 rows and the ninth request returns 429`, and the callback validation and replay tests |
| **CS-014 · Ingestion write budget · High** | Reject malformed bearer headers before preparing a query. After credential verification, enforce 10 attempts per minute and the **owner-approved 300 attempts per UTC day**. Both counters advance in one guarded upsert. A well-formed, unknown token can still use a D1 read. | `ingest enforces ten attempts per credential per minute without counting anonymous requests` and `the 301st ingest in a UTC day returns 429 without advancing either bucket or limiting another credential` |
| **CS-015 · Unlimited claims per token · Medium** | Migration `0005` enforces a 20-claim cap per token. A successful duplicate replay remains idempotent. Owner detail includes the total count across all tokens. | `claim cap is atomic per token and owner counts include claims beyond the page` and `upgrade preserves populated ledger history and snapshot reconciliation detects cache drift` |
| **CS-016 · Text screening missed short account-like identifiers · Low** | Screen for runs of at least nine digits, even with separators. Continue rejecting contextual secret-code patterns. This accepts plain dates and typical amounts. A date followed by a time may cross the threshold. | `label screening accepts dates and rupee amounts and rejects nine-digit identifiers and secret codes` |
| **CS-017 · Missing HTTP failure-path coverage · Low** | Simulate a committed write whose response and reconciliation read both fail. Exercise the owner route's content-type check. | `transient commit error and reconciliation failure return 503 and retry safely` and `authenticated owner writes reject a non-JSON content type with 415` |
| **CS-018 · Credential usage visibility · Low** | Migration `0006` adds nullable `last_used_at` without rebuilding the credential table. Both statements in the ingest batch share the credential predicate and acceptance timestamp, so a rejected ingest cannot update the field. | `credential last_used_at changes only after a successful ingest` and `upgrade preserves populated ledger history and snapshot reconciliation detects cache drift` |

## 2. Root-cause fixes & architecture

### Accounting and ownership

Migrations are staged in foundation order. `0000` creates the owner, security records, accounts and masked cards. `0001` adds journals and bank transactions, classification and transfers. `0002` adds ingestion and its links. `0003` adds splits, requests, capabilities, claims, allocations and their compensations. `0004` adds correction records and dependent trigger updates. `0005` adds the claim cap. `0006` adds the credential usage timestamp.

For an entry with at most 64 lines of at most 10¹² paise each, the absolute sum of any subset is at most 64 × 10¹². This fits exactly in JavaScript's safe integer range and in SQLite's signed 64-bit range. A journal commits account changes only after its signed sum is zero. The cache is capped to the exact integer range. Manual postings cannot use suspense, so an owner cannot create settlement capacity by posting a manual entry. Bank confirmation creates a suspense journal in the same write. Public claims have no path to bank transaction, journal or match creation.

Splits move other participants' shares from expense to receivables. Linked requests must use the share and the corresponding receivable account. Standalone repayments clear suspense into an explicitly selected equity account. Unallocated alerts have no account effect. An independently confirmed but unidentified credit affects the bank and suspense accounts, without affecting income.

SQLite's row checks validate types, ranges and enums. Cross-row invariants are applied by SQL triggers. Tenant-scoped uniqueness and composite FKs enforce owner containment across child links. Functions that bootstrap identity from a token or the Google subject derive the owner from that verified lookup. The app exposes no generic SQL or database admin route. Access to the D1 binding, deploy identity or control plane can change the schema and must be managed separately.

### Settlement and retries

1. The owner submits an operation UUID and a verified bank transaction ID. The SQL write inserts the match and checks that the credit has enough remaining capacity. If a claim ID is supplied, it must belong to the same request and match the confirmed reference digest.
2. In the same transaction, the trigger verifies the request is open and has sufficient unpaid balance. A failure at either constraint aborts all changes. The allocated credit, request balance, balanced repayment journal and audit event commit together.
3. A repeated UUID is reconciled against its saved validated payload. A match returns the saved operation ID. A different payload returns a conflict. A transient failure uses bounded jittered retries. When reconciliation itself is unavailable, the client receives a retryable response and must keep the original UUID.
4. A reversal consumes its own unique operation UUID and can reference one prior match only once. Its trigger restores both capacities and posts the inverse journal in the same commit. Derived request status can return from settled to partial or open.

Ingestion deduplication uses a keyed digest per owner. Confirmed bank entries additionally deduplicate by account and stable statement row key, and by bank reference when present. Alert fingerprints can intentionally coalesce equivalent alerts with the same projected fields. The independent statement identifier remains the financial identity. Raw transaction references are keyed digests, which avoid an offline search of the small reference space by a database-only reader.

## 3. Concrete implementation & invariant checks

The stateless baseline passed all 38 tests. The updated suite contains 40 tests, including the populated migration and reconciliation fixture through `0006`. It verifies that old over-cap claims and existing credential-linked events survive the upgrade. See the [change log](CHANGELOG.md) for local acceptance results.

- Exact Drizzle table checks, indexes and tenant FKs are in [src/schema.ts](src/schema.ts) and [src/schema-constraints.ts](src/schema-constraints.ts). Trigger enforcement is in [migrations](migrations/).
- Worker routes are in [src/index.ts](src/index.ts). The primary financial implementations are [src/ledger.ts](src/ledger.ts), [src/ingestion.ts](src/ingestion.ts), [src/splits.ts](src/splits.ts) and [src/payments.ts](src/payments.ts).
- [src/retry.ts](src/retry.ts) handles ambiguous outcomes. [scripts/reconcile.mjs](scripts/reconcile.mjs) opens a trusted snapshot read-only and recomputes posted balances independently using BigInt.
- [tests/application.test.mjs](tests/application.test.mjs) exercises the real migrations and HTTP routes. [tests/d1-contract.test.mjs](tests/d1-contract.test.mjs) isolates the platform guarantees. [tests/invariants.test.mjs](tests/invariants.test.mjs) checks the input and money contract.

The first Point 1.2 test run showed that result metadata did not reliably identify a fresh insert in a trigger-backed write. Using `INSERT … RETURNING` fixed the test while the in-trigger guards continued to use SQLite's `changes()`. The first Worker OAuth test also exposed an incompatible fetch redirect option. Manual redirect handling now rejects all redirect responses from the token endpoint, and the mocked Google flow passes with a signed ID token.

## 4. Open questions & pre-ship verification

### Decisions made for this build

- The supplied text is the authoritative blueprint. CardSplit uses one Google subject and one suspense account. The default public link lifetime is seven days. Issued links can be revoked. The schema also supports nullable expiry for controlled imports.
- The owner attests to rows independently retrieved from their bank portal. The initial SMS/email adapter accepts one normalized template and treats unrecognized messages as fingerprint-only. Bank-specific Shortcut transformations and statement field mappings require production samples with sensitive values removed.
- The six-field public contract excludes a UPI VPA. The authenticated owner can generate a UPI QR to share separately. The invitation QR takes the payer to the request and claim page. A deployed UPI app still needs to validate the owner-provided VPA and payment intent.
- Initial chargeback support pairs full equal-and-opposite entries. Refund reductions on split purchases are capped at the owner's retained share. Reversing an expense classification with an active refund or finalized split is blocked to preserve its dependent accounting. Partial bank chargebacks, split write-offs and liability reallocation after a refund need corresponding owner-approved policies before those flows are offered.
- The database keeps confirmed financial and audit records. The job prunes expired sessions, legacy OAuth state rows and rate buckets. New OAuth state is held in a signed cookie. Decide retention for candidates, backups, export copies and audit records before production. Protect the HMAC identity key and plan a versioned migration before replacing it. Key loss impairs historical digest-based deduplication and matching.

### Open owner decisions

- The invitation lifetime remains seven days by default. Any change to that default or to per-link expiry policy needs an owner decision.
- Deferred tables remain outside the foundational schema. The supplied project has no named deferred-table inventory. The owner can define that inventory and when to take it on.

### Residual Free-tier risks

- Anonymous traffic to `/ingest` and `/pay` still uses the Workers daily request quota on `workers.dev`. Missing or malformed ingest headers use no D1 queries, but well-formed unknown credentials can cause a read. Public GET can cause a token lookup. Check the Workers request count and D1 row metrics weekly. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- The limiter starts counting after the Worker runs and keeps counts in one isolate. Other isolates and locations have independent budgets, and an isolate restart forgets its counts. When its 1,024 route/IP buckets are full, a new owner login bucket can receive `429`. Wait for the next minute and retry. New claims write a claim row and its audit record, with at most 20 claims per token. Authenticated ingestion and successful session creation still write rows.
- At up to 300 admitted attempts per UTC day, one credential can cause 300 × 4 = 1,200 base mutations for unique ingests, including both counter writes. For duplicate ingests the estimate is 300 × 3 = 900. Indexes, scheduled work, multiple credentials and unrelated writes add to the account-wide total. Check **D1 Row Metrics weekly**. [D1 usage and billing](https://developers.cloudflare.com/d1/platform/pricing/)
- A valid signed callback cookie can still trigger an outbound request to Google. The existing 12-per-minute per-IP, per-isolate limit remains in force. A distributed surge or a transient Google failure can interrupt sign-in. Start a fresh login if the exchange fails.
- When the account reaches either daily D1 row limit, **every D1 query fails until midnight UTC (05:30 IST)**. Ingestion, confirmations and the 15-minute job are affected. Stored data remains intact. Leave the database in place and wait for the automatic reset. Cloudflare can change Free plan limits. Hosted quotas and the reset were verified against published policy, with live account behavior and live OAuth still open. [D1 Free enforcement](https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/)

### Prioritized release gate

1. Use the Free `workers.dev` setup in the README with a dedicated staging D1 binding and test Google credentials. Verify callback settings, live login and logout, Worker binding and cron. Apply the actual migrations with Wrangler. Re-run simultaneous matching, late-batch rollback, retries, token revocation, integer round trips and foreign-key checks against hosted D1. Confirm correctness if read replication or a deployment topology change is enabled.
2. Verify the operator's independent statement source and stable row identifier. Validate native bank sample mappings, known duplicate cases, UPI QR compatibility in the selected apps and the procedure for unclassified credits. Submit a mismatched receipt and demonstrate that it cannot reach the ledger through ingestion.
3. Verify rate-limit behavior on the deployed Worker and protect link-bearing paths and query strings in logs, analytics, error tracking, redirects and backups. Measure Workers request and D1 row usage under expected traffic, rate-window rollover and scheduled-job backlog. Confirm the account remains on Workers Free.
4. Restore staging from a backup, invalidate restored capabilities before serving traffic, reconcile every account and payment balance, and verify data from the bank portal. Write down retention, restore authority and audit access.

### Checkpoint status

| Point | Completion gate and evidence |
| --- | --- |
| 1.1 · Inventory | Verified the greenfield workspace and confirmed the supplied blueprint as the build baseline. |
| 1.2 · Platform contract | Verified orphan rejection, DDL and financial rollback, zero-row update behavior, and concurrent writes against the local D1 binding. |
| 1.3 · Shared invariants | Verified paise round trips, integer bounds, UUIDs, timestamps and tenant-scoped relational keys. |
| 2.1 · Owner auth | Verified exact origin, single owner, signed Google subject/nonce and state replay rejection with mocked provider endpoints. |
| 2.2 · Credentials and audit | Verified hashed bearer authentication, revocation, and append-only audit enforcement. |
| 2.3 · Accounts and cards | Verified account identity constraints and rejection of unmasked card numbers. |
| 3.1 · Journal posting | Verified balance checks, immutable posted lines and independent account reconciliation. |
| 3.2 · Transaction identity | Verified stable operation retries and database uniqueness for confirmed bank references. |
| 3.3 · Ledger corrections | Verified exact inverses, pending credits, transfer pairing, refund caps and full chargebacks. |
| 4.1 · Ingestion boundary | Verified scoped access, oversized payload rejection and absence of raw secrets in stored events. |
| 4.2 · Queue and deduplication | Verified duplicate event races and overlapping scheduled work. |
| 4.3 · Confirmation | Verified a spoofed candidate has no financial effect and incompatible evidence cannot be linked. |
| 5.1 · Splits | Verified exact share conservation, participant ownership and request amounts. |
| 5.2 · QR and claims | Verified minimal fields, HTML escaping, expiry, revocation, rate limits and claim isolation. |
| 5.3 · Settlement | Verified both concurrency caps, replay behavior and exact match reversal. |
| 6.1 · Recovery and operations | Verified a populated migration upgrade and independent detection of corrupted balance data. Hosted recovery drill remains open. |
| 6.2 · Release checks | Local release checks passed. Hosted D1 and live Google/UPI checks remain open. |
| 6.3 · Handoff | Source, setup instructions, audit findings, retry behavior and release verification steps are delivered. |

Hosted Cloudflare, live Google and physical UPI apps were unavailable in this workspace. All results in the report describe the exercised local runtime or the platform's published contract.
