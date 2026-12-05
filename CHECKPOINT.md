# CardSplit build checkpoint

Draft pull request [#1](https://github.com/RebinJamshir/CardSplit/pull/1) targets main from `codex/owner-dashboard`. Its base was `d5fc94176253f0159951ca1e43e35dcb590777fe`.

| Area | State | Evidence |
| --- | --- | --- |
| Owner dashboard | Implemented | `src/index.ts` serves the browser UI on the Worker origin and retains the JSON root response for API clients. `src/owner-ui.ts` reads the existing session-protected endpoints and posts account and balanced journal operations. |
| Synthetic design preview | Verified in browser | The [Vercel deployment](https://vercel.com/rebinjamshirs-projects/cardsplit-owner-preview/9WjqLsits4pEeJ7oyZUJuVA4Ltqk) rendered fictional INR balances. Switching to light theme, masking amounts and visiting Activity worked. The preview contains no finance credentials or owner records. |
| Gates 1.1 and 1.2 | Verified for the account relationship | The [CI run](https://github.com/RebinJamshir/CardSplit/actions/runs/47492985660) applied the seven repository migrations through the isolated Miniflare D1 binding. It verified valid ownership, rejected an orphan and malformed account IDs, and confirmed readback. The same seven migrations were applied via the Cloudflare API to `cardsplit-owner-dashboard-dev`. Hosted D1 accepted one linked synthetic account, rejected an orphan and a malformed UUID, and retained exactly the one valid row. The hosted check used the D1 API. |
| Gate 1.3 | Verified in CI | A journal stores one paise exactly and rejects fractional, zero, and above-limit line amounts. A balanced journal crossing the safe-integer account limit rolls back both account balances and the journal insert. [CI run](https://github.com/RebinJamshir/CardSplit/actions/runs/47493298750). |
| Gate 1.4 | Verified for journal creation timestamps in CI | D1 preserved integer UTC epoch milliseconds for an input instant with a UTC+05:30 offset. It rejected negative, fractional, out-of-range, and date-string values without storing a journal. [CI run](https://github.com/RebinJamshir/CardSplit/actions/runs/47493471050). |
| Gates 1.5 and 1.6 | Verified for the account cases | Isolated D1 rejected invalid account kinds, empty and missing names, and duplicate owner suspense accounts. [CI run](https://github.com/RebinJamshir/CardSplit/actions/runs/47493635784). |
| Full repository checks | Passed in CI | `npm ci`, type checking, `npm test`, Drizzle migration check and the Wrangler deployment dry run succeeded in [CI](https://github.com/RebinJamshir/CardSplit/actions/runs/47492985660). |
| Hosted staging | Worker and ledger verified | The [staging Worker](https://cardsplit-owner-staging.kingoftheseabebin.workers.dev) uses `cardsplit-owner-dashboard-dev`. Browser sign-in screen and hosted synthetic session checks passed. Live Google OAuth requires a staging OAuth client and a verified test-user subject. |
| Neon and Firebase | Pending | No matching Neon project was found. The current ledger uses D1 and its database triggers, and owner access uses the current Worker OAuth session. Any provider transition requires an isolated migration and identity verification before live use. |

The preview's account and journal forms are disabled. To run the owner UI with real API calls, use the README's local setup, sign in through the configured Google OAuth app, and visit the Worker origin in a browser. Use the roadmap below to continue the open release checks. The hosted ledger smoke test is complete; verify the live Google flow with staging credentials before release. The engineering roadmap contains 80 items. Friend-level collection UI, budgets, reporting, and live Gmail/iPhone capture remain open.

## 80-point verification inventory

44 checkpoints have passing evidence for the scoped behavior listed below, 26 are partial and 10 are open. This is an evidence inventory. A passing isolated check does not establish hosted release readiness or broader flows outside the described case.

Evidence comes from the [integration and migration CI](https://github.com/RebinJamshir/CardSplit/actions/runs/47493635784), the [implementation audit](AUDIT.md), and the isolated hosted and browser checks recorded above. No production financial records were used.

| Checkpoint | State | Evidence or outstanding work |
| --- | --- | --- |
| 1.1 D1 foreign-key enforcement | Verified locally or in CI, scoped as described | Orphan rejected in migrated D1 and isolated hosted D1 |
| 1.2 UUID integrity | Verified locally or in CI, scoped as described | Malformed account UUIDs rejected |
| 1.3 Integer paise and overflow protection | Verified locally or in CI, scoped as described | Integer paise and atomic overflow rollback |
| 1.4 UTC timestamps | Verified locally or in CI, scoped as described | Journal UTC millisecond round trip |
| 1.5 CHECK constraints, enums and nullability | Verified locally or in CI, scoped as described | Account enum, required name and label constraints |
| 1.6 Unique indexes and duplicate prevention | Verified locally or in CI, scoped as described | Duplicate suspense rejected; CI also exercises bank uniqueness |
| 1.7 Tenant-scoped composite foreign keys | Verified locally or in CI, scoped as described | Cross-tenant allocation rejected by D1 suite |
| 1.8 Migration safety | Verified locally or in CI, scoped as described | Populated local D1 upgrade and schema rollback exercised |
| 2.1 Single-owner Google OAuth | Partial | Mocked Google sign-in verifies owner and nonce; live callback pending |
| 2.2 State, nonce and PKCE | Partial | Mocked state, nonce and replay tests passed; PKCE implementation documented in audit |
| 2.3 Session generation and storage | Verified locally or in CI, scoped as described | Owner session path exercised; hashed storage in repository audit |
| 2.4 Session expiry and revocation | Partial | Owner session lifecycle implemented; live logout and expiry exercise pending |
| 2.5 Cookies and CSRF | Verified locally or in CI, scoped as described | Signed OAuth cookie and exact-Origin owner-write checks in integration suite |
| 2.6 API tokens and hashing | Verified locally or in CI, scoped as described | Hashed scoped credential verified |
| 2.7 Credential scopes and rotation | Partial | Revocation and usage tracking tested; operational rotation rehearsal pending |
| 2.8 BOLA and IDOR prevention | Verified locally or in CI, scoped as described | Scoped test for wrong-tenant allocation and owner-only finance routes |
| 2.9 Append-only audit logs | Verified locally or in CI, scoped as described | Append-only audit tested |
| 3.1 Account identity and masking | Verified locally or in CI, scoped as described | Masked card data and account identity tested |
| 3.2 Ledger mapping | Verified locally or in CI, scoped as described | Posted journal and cache reconciliation checks |
| 3.3 Opening balances | Partial | Owner journal UI supports opening-balance equity; dedicated onboarding evidence pending |
| 3.4 Debit card relationships | Open | Separate debit-card ownership and UI flow needs completion |
| 3.5 Credit limits | Open | Credit-limit management and validation need completion |
| 3.6 Statements and billing | Open | Full statement billing cycle and due-date flow pending |
| 3.7 Balance snapshots | Partial | Reconciliation detects snapshot/cache drift; recurring snapshot operation pending |
| 3.8 Reconciliation | Verified locally or in CI, scoped as described | Independent balance reconciliation exercised |
| 4.1 Accounting account types | Verified locally or in CI, scoped as described | Account kind schema and posting integration |
| 4.2 Journal lifecycle | Verified locally or in CI, scoped as described | Draft, balanced post and linked reversal exercised |
| 4.3 Journal line constraints | Verified locally or in CI, scoped as described | Amount and line constraints exercised in D1 |
| 4.4 Balance guarantees | Verified locally or in CI, scoped as described | Unbalanced journal rejected |
| 4.5 Atomic posting | Verified locally or in CI, scoped as described | D1 rollback and journal posting exercised |
| 4.6 Immutability and reversals | Verified locally or in CI, scoped as described | Exact inverse reversal and append-only history exercised |
| 4.7 Refunds, transfers and repayments | Verified locally or in CI, scoped as described | Refund caps, transfer pairing and reversal exercised |
| 4.8 Loans and receivables | Partial | Receivable path exists; full lending and write-off workflows open |
| 4.9 Split expense rounding | Verified locally or in CI, scoped as described | Largest-remainder rounding test |
| 4.10 Ledger invariant testing | Verified locally or in CI, scoped as described | Independent ledger recomputation in CI |
| 5.1 Source trust boundaries | Verified locally or in CI, scoped as described | Candidate alert cannot finance a payment without confirmation |
| 5.2 Validation and sanitisation | Verified locally or in CI, scoped as described | Bounds, label screening and credential masking tested |
| 5.3 Deterministic fingerprints | Partial | Fingerprinting implemented and ingestion tested; per-source normalization parity pending |
| 5.4 Bank parsers | Open | Live bank-specific parsers and Gmail/iPhone setup pending |
| 5.5 Replay and spoofing protection | Verified locally or in CI, scoped as described | Duplicate ingestion and untrusted alert paths covered |
| 5.6 Cross-source deduplication | Partial | Normalized duplicates covered; live cross-channel parity unverified |
| 5.7 Unclassified credits | Verified locally or in CI, scoped as described | Confirmed credit held in suspense until classified |
| 5.8 Out-of-order events | Partial | Late evidence can be reviewed; ordered regression across live channels pending |
| 5.9 Scheduled-job concurrency | Verified locally or in CI, scoped as described | Overlapping queue executions tested |
| 5.10 Failed ingestion and recovery | Partial | Input rejection and financial retry covered; operator recovery and dead-letter flow pending |
| 6.1 Contacts and ownership | Partial | Participant ownership tested; complete contacts UI pending |
| 6.2 Shared expense invariants | Verified locally or in CI, scoped as described | Linked request cannot change participant share |
| 6.3 Split allocation | Verified locally or in CI, scoped as described | Shares conserve all paise |
| 6.4 Receivable calculations | Partial | Receivable records tested; contact-level rollup journeys pending |
| 6.5 Partial repayments | Verified locally or in CI, scoped as described | Partial allocation caps exercised |
| 6.6 Allocation constraints | Verified locally or in CI, scoped as described | Both credit and request caps tested |
| 6.7 Concurrent settlement protection | Verified locally or in CI, scoped as described | Parallel settlement exercises both caps |
| 6.8 Reversals and overpayments | Partial | Exact reversal and allocation cap verified; broader refund/write-off policies open |
| 7.1 Payment request state machine | Verified locally or in CI, scoped as described | Request lifecycle covered by public and owner integration |
| 7.2 Cryptographically secure token generation | Partial | Opaque token generation implemented; no independent entropy review |
| 7.3 Token hashing | Partial | Hashed token storage documented; deeper issue/rotation rehearsal pending |
| 7.4 Public response allowlist | Verified locally or in CI, scoped as described | Minimal escaped public response exercised |
| 7.5 Expiry and revocation | Partial | Expiry/revocation tested; required default lifetime and policy need reconciliation |
| 7.6 UPI payment intents | Partial | Owner UPI QR described; real payment-app validation pending |
| 7.7 Untrusted payment claims and UTR validation | Verified locally or in CI, scoped as described | Claims cannot independently post; UTR checks exercised |
| 7.8 Bank credit matching | Verified locally or in CI, scoped as described | Independent statement confirmation and matching tested |
| 7.9 Atomic payment allocation | Verified locally or in CI, scoped as described | Both allocation caps and rollback tested |
| 7.10 Rate limiting | Partial | Per-isolate tests pass; distributed deployment behavior pending |
| 8.1 API contracts | Partial | Existing contracts and validation tests pass; hosted contract smoke pending |
| 8.2 Ownership enforcement | Verified locally or in CI, scoped as described | Owner and composite-ownership tests passed |
| 8.3 Idempotency | Verified locally or in CI, scoped as described | Retry replay, changed payload and concurrent reuse exercised |
| 8.4 Injection prevention | Partial | Bound statements and markup escaping in tested paths; complete coverage review pending |
| 8.5 Error redaction | Partial | Error handling tests cover invalid claims and transient commits; hosted log review pending |
| 8.6 Request limits and atomic boundaries | Verified locally or in CI, scoped as described | Number, payload and atomic batch limits exercised |
| 8.7 Caching and public endpoint security | Partial | Public response protections exercised; deployed cache/header inspection pending |
| 9.1 Dashboard calculations | Partial | Dashboard uses exact integer aggregation; complete analytics, preview refresh and reconciliation pending |
| 9.2 Budgets and subscriptions | Open | Budgets, categories, subscriptions and notifications pending |
| 9.3 Reminders and notifications | Open | Reminder delivery infrastructure pending |
| 9.4 Backup and restore | Open | Hosted restore and integrity rehearsal pending |
| 9.5 Data export and deletion | Open | Owner export and policy-approved data deletion pending |
| 10.1 Runtime limits | Partial | Local size/rate bounds exercised; live performance measurement pending |
| 10.2 Free-tier capacity | Open | Account-specific load and quota verification pending |
| 10.3 Adversarial and concurrency testing | Verified locally or in CI, scoped as described | CI exercises synthetic concurrent allocations, retries and rollback |
| 10.4 Migration and disaster recovery testing | Partial | Populated local migration and drift detection tested; hosted disaster recovery open |
| 10.5 Observability and secret management | Open | Hosted log redaction, alerting, retention and secret rotation rehearsal pending |

## Hosted staging smoke test

- The deployed Worker was built from commit `285d8b67c34ef44dc2ed1b97175599bc67de9fef` in [CI](https://github.com/RebinJamshir/CardSplit/actions/runs/47493882186) and uses only the isolated staging D1 binding. Production was outside this deployment.
- The browser rendered the signed-out CardSplit screen. The authenticated accounts route returned 401 before session creation and 200 with a short-lived synthetic session.
- Hosted API calls created two synthetic accounts, posted a balanced 12,345-paise journal, and replayed the same operation. Readback showed the debit and credit exactly once. The Worker rejected an unbalanced entry (400), returned the posted journal (200), and returned 401 after logout (204).
- The temporary checker route was disabled and the synthetic session was revoked. The app remains available on its staging URL.
- The live Google entry point returned 503 because staging lacks `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Configure a staging Google web client with redirect URI `https://cardsplit-owner-staging.kingoftheseabebin.workers.dev/auth/google/callback` and a verified test-user subject. The existing synthetic owner identity must be replaced with the verified test identity, or a fresh isolated D1 environment used, before the real callback can create a session.
