# CardSplit build checkpoint

Draft pull request [#1](https://github.com/RebinJamshir/CardSplit/pull/1) targets main from `codex/owner-dashboard`. Its base was `d5fc94176253f0159951ca1e43e35dcb590777fe`.

| Area | State | Evidence |
| --- | --- | --- |
| Owner dashboard | Implemented | `src/index.ts` serves the browser UI on the Worker origin and retains the JSON root response for API clients. `src/owner-ui.ts` reads the existing session-protected endpoints and posts account and balanced journal operations. |
| Synthetic design preview | Verified in browser | The [Vercel deployment](https://vercel.com/rebinjamshirs-projects/cardsplit-owner-preview/9WjqLsits4pEeJ7oyZUJuVA4Ltqk) rendered fictional INR balances. Switching to light theme, masking amounts and visiting Activity worked. The preview contains no finance credentials or owner records. |
| Gates 1.1 and 1.2 | Verified for the account relationship | The [CI run](https://github.com/RebinJamshir/CardSplit/actions/runs/47492985660) applied the seven repository migrations through the isolated Miniflare D1 binding. It verified valid ownership, rejected an orphan and malformed account IDs, and confirmed readback. The same seven migrations were applied via the Cloudflare API to `cardsplit-owner-dashboard-dev`. Hosted D1 accepted one linked synthetic account, rejected an orphan and a malformed UUID, and retained exactly the one valid row. The hosted check used the D1 API. |
| Gate 1.3 | Verified in CI | A journal stores one paise exactly and rejects fractional, zero, and above-limit line amounts. A balanced journal crossing the safe-integer account limit rolls back both account balances and the journal insert. [CI run](https://github.com/RebinJamshir/CardSplit/actions/runs/47493298750). |
| Full repository checks | Passed in CI | `npm ci`, type checking, `npm test`, Drizzle migration check and the Wrangler deployment dry run succeeded in [CI](https://github.com/RebinJamshir/CardSplit/actions/runs/47492985660). |
| Hosted finance release | Pending | The isolated Cloudflare D1 database is ready to bind. The hosted Worker and Google OAuth preview sign-in still require environment setup and verification. |
| Neon and Firebase | Pending | No matching Neon project was found. The current ledger uses D1 and its database triggers, and owner access uses the current Worker OAuth session. Any provider transition requires an isolated migration and identity verification before live use. |

The preview's account and journal forms are disabled. To run the owner UI with real API calls, use the README's local setup, sign in through the configured Google OAuth app, and visit the Worker origin in a browser. Continue at gate 1.4 (UTC timestamps), then rehearse deployed sign-in and accounting on synthetic data before releasing. The engineering roadmap contains 80 items. Friend-level collection UI, budgets, reporting, and live Gmail/iPhone capture remain open.
