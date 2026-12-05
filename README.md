# CardSplit

CardSplit is a private INR ledger hosted on Vercel with Supabase Auth and Postgres. Supabase in Mumbai is the live data path. The Neon project contains synthetic Postgres verification data and has no role in live requests.

## Open the app

Use the Vercel deployment for the new app. Choose **Try sample workspace** to try the dashboard, account creation and journal posting with fictional data stored in your current browser. Live accounts and journal entries are stored separately in Supabase.

## Set up the first private user

In the new Supabase CardSplit project, open **Authentication → Users → Add user** and create the owner's user with an email address and a password you control. Where appropriate, disable new-user signup in the Authentication sign-in settings for a private deployment. Sign in from the CardSplit app. The app uses email and password through Supabase Auth. The repository includes only the public browser key.

Create a bank and opening equity account, then open **Accounts** and post an opening balance by debiting the bank and crediting equity. A journal records exactly one debit and one credit for a fixed amount of paise. Journal rows are immutable, and balances are derived from those rows. Owner access is enforced in Postgres by row-level security and composite foreign keys.

## Deployment and verification

- Deploy this directory as a static Vercel project. For another Supabase project, replace the URL and publishable key in `assets/config.js` and the allowed Supabase origin in `vercel.json`.
- The migration in `supabase/migrations` is applied to the CardSplit Supabase project. The database also passed synthetic regional-hosted smoke checks for precise debit/credit totals, inability to edit a journal, and isolation between two owners. The synthetic Supabase checks ran in a transaction rolled back after assertions. The same checks ran on a separate Neon project with an Auth contract fixture.
- Vercel protection may require signing in to Vercel or opening the temporary preview link. CardSplit itself also requires the owner credentials to access the live ledger.
- The interface includes Overview, Activity, Accounts, People receivables and UPI requests, and a Review placeholder for future imports. Automatic iPhone/Gmail capture, automatic receipt matching, obligation-level splits, budgets, and legacy financial-data migration remain open. The first real Supabase login requires owner setup.
- The replacement branch contains only the new stack. The previous system remains in Git history for recovery and comparison.

## Collect a personal UPI repayment

Open **People → Request repayment**. Select a receivable account with a positive balance and enter the friend's name, payee display name, receiving UPI ID and amount. The request has no default expiry. Share the public link or download the QR. The public page exposes the payee, amount, short reference and payment action while the request is active.

Check the credit in your bank before selecting **Confirm bank receipt**. Enter the receiving bank account, verified amount and bank reference. The database atomically debits the receiving bank and credits the receivable. Partial receipts reduce the remaining amount. Duplication and overpayments are rejected. Revocation disables the shared page's payment actions. It cannot invalidate a previously saved personal UPI QR outside CardSplit.

Sample mode uses a demonstration QR and never initiates a payment. Verified automatic matching and real UPI app compatibility still require live bank and device setup.
