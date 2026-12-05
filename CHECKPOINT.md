# CardSplit build checkpoint

Draft pull request [#1](https://github.com/RebinJamshir/CardSplit/pull/1) targets main from `codex/owner-dashboard`. Its base was `d5fc94176253f0159951ca1e43e35dcb590777fe`.

| Area | State | Evidence |
| --- | --- | --- |
| Owner dashboard | Implemented | `src/index.ts` serves the browser UI on the Worker origin and retains the JSON root response for API clients. `src/owner-ui.ts` reads the existing session-protected endpoints and posts account and balanced journal operations. |
| Synthetic design preview | Verified in browser | The [Vercel deployment](https://vercel.com/rebinjamshirs-projects/cardsplit-owner-preview/9WjqLsits4pEeJ7oyZUJuVA4Ltqk) rendered fictional INR balances. Switching to light theme, masking amounts and visiting Activity worked. The preview contains no finance credentials or owner records. |
| Gate 1.1 | Test implemented, execution pending | `tests/d1-migrations.test.mjs` loads the actual SQL migrations into a disposable Miniflare D1 binding and checks successful owner-account linkage, orphan rejection and readback. `npm test` runs it. |
| Full repository checks | CI configured | Local Git and npm could not resolve their upstream hosts. Run the pull request verification workflow and record observed results before marking any integration gate verified. |
| Hosted finance release | Blocked | The Cloudflare connection rejected creation of an isolated D1 database for missing access scopes. Reconnect with D1 write access and use a separate preview binding. Test the existing Google owner OAuth flow against the preview origin. |
| Neon and Firebase | Pending | No matching Neon project was found. The current ledger uses D1 and its database triggers, and owner access uses the current Worker OAuth session. Any provider transition requires an isolated migration and identity verification before live use. |

The preview's account and journal forms are disabled. To run the owner UI with real API calls, use the README's local setup, sign in through the configured Google OAuth app, and visit the Worker origin in a browser. Continue with migration verification, then rehearse deployed sign-in and accounting on synthetic data before releasing. Friend-level collection UI, budgets, reporting, and live Gmail/iPhone capture remain open.
