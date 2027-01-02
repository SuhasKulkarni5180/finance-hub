# Finance Hub

A private, mobile-first personal finance PWA scaffold. The existing frontend is a vanilla JavaScript app served and bundled by Vite. Supabase provides the authentication and Postgres foundation; all personal tables are protected by row-level security (RLS).

## Project structure

```text
.
├── .github/
│   └── workflows/
│       └── ci.yml
├── index.html
├── public/
│   ├── icon-180.png
│   ├── icon-192.png
│   ├── icon-512.png
│   ├── icon.svg
│   ├── manifest.webmanifest
│   └── service-worker.js
├── src/
│   ├── app.js
│   ├── main.js
│   ├── styles.css
│   ├── lib/
│   │   ├── auth.js
│   │   ├── document-validation.js
│   │   ├── epf-passbook.js
│   │   ├── install.js
│   │   ├── pdf-file.js
│   │   ├── pdf-statement.js
│   │   ├── statement-parser.js
│   │   └── supabase.js
│   ├── models/
│   │   ├── finance.js
│   │   ├── goals.js
│   │   ├── zerodha.js
│   │   └── zerodha.d.ts
│   ├── components/
│   │   └── finance-ui.js
│   ├── modules/
│   │   ├── application-info.js
│   │   ├── dashboard.js
│   │   ├── goals.js
│   │   ├── investments.js
│   │   ├── liabilities.js
│   │   ├── protection.js
│   │   ├── retirement.js
│   │   ├── transactions.js
│   ├── routes/
│   │   ├── auth.js
│   │   ├── dashboard.js
│   │   ├── goals.js
│   │   ├── investments.js
│   │   ├── liabilities.js
│   │   ├── protection.js
│   │   ├── retirement.js
│   │   ├── transactions.js
│   │   └── zerodha.js
│   └── services/
│       ├── documents.js
│       ├── finance.js
│       ├── transactions.js
│       └── zerodha.js
├── supabase/
│   ├── config.toml
│   ├── functions/
│   │   ├── _shared/kite.ts
│   │   ├── kite/index.ts
│   │   └── kite-callback/index.ts
│   └── migrations/
│       ├── 20261211000000_initial_finance_schema.sql
│       ├── 20261211000100_zerodha_kite_integration.sql
│       ├── 20261211000200_goal_linked_assets.sql
│       ├── 20261211000300_flexible_goal_management.sql
│       ├── 20261211000400_coin_mutual_funds.sql
│       ├── 20261211000500_bank_statement_transactions.sql
│       ├── 20261211000600_finance_structure_and_emi.sql
│       ├── 20261211000700_statement_investment_contributions.sql
│       ├── 20261211000800_statement_protection_payments.sql
│       ├── 20261211000900_statement_mutual_fund_contributions.sql
│       ├── 20261212000000_statement_retirement_contributions.sql
│       ├── 20261212000100_expense_transaction_classification.sql
│       ├── 20261212000200_protection_transaction_classification.sql
│       ├── 20261212000300_income_transaction_categories.sql
│       ├── 20261212000400_protection_policy_tracking.sql
│       ├── 20261212000500_preserve_protection_coverage.sql
│       ├── 20261212000600_document_upload_validation.sql
│       └── 20261212000700_user_onboarding.sql
├── .env.example
├── .gitignore
├── package.json
├── vercel.json
└── vite.config.js
```

## Requirements

- Node.js 20.19 or newer and npm
- Docker Desktop, for the local Supabase stack
- Supabase CLI (the npm scripts run it through `npx`)

## Start the app

Investments is available in the desktop sidebar and under More on mobile. It shows recorded deposits, funds and stocks, with savings accounts at the bottom under Liquid assets and separate broker totals for Zerodha-synced holdings; EPF and NPS accounts remain in Retirement. Liquid assets also shows the combined Expenses pending amount (recorded income minus outflows) for the selected Expenses period. This is separate from individual bank balances. Savings accounts may be saved without a goal or optionally assigned to one; other non-retirement investments require a goal. The Investments page provides Zerodha Kite connect, holdings sync and disconnect, plus Coin sync after connecting. Wealth and Overview use the same underlying financial records and net-worth calculation. Wealth details show recorded accounts, holdings, retirement accounts and liabilities; an empty workspace shows an empty state rather than example records.

The Wealth net-worth ring shows net worth as a rounded percentage of total assets. When assets are zero or net worth is negative, the ring shows no percentage.

After applying `20261224170000_transaction_bank_balances.sql`, add bank accounts in Settings and set an opening date for each account. Its saved balance is the opening balance, including any salary already added. Choose a bank for new Quick Add payments and non-salary income to adjust that account; salary continues to use its existing salary account. Expenses shows the saved account name alongside the transaction source or statement label when available. In Expenses, assign older Quick Add entries or imported statement transactions individually, but only if they are not already included in the opening balance. Assign the original payment rather than an allocation for split bills. Statement imports and unassigned transactions do not automatically change bank balances. Matched entries cannot both affect a balance, and bank-assigned matches must agree on amount, direction and account. Removing an assignment or deleting an assigned entry reverses its adjustment; if a matched entry remains, assign it separately if appropriate. Changes that would make a bank balance negative are rejected. Balances reflect only recorded, assigned transactions and are not live bank balances.

To enable investment estimates, pause broker sync, deploy both the `kite` and `kite-callback` Edge Functions first, then apply `20270101180000_quick_investment_estimates.sql`. Until the migration is applied, Kite sync will be unavailable. Quick Add investments in mutual funds, SIPs and stocks can optionally select a matching broker holding linked to the selected active goal. Existing Quick Add entries can use **Add broker estimate** in Expenses. Only add an estimate when the purchase is not already included in the broker's saved values. Each estimate adds the transaction amount to both invested and market values, without changing broker units or prices; goals and net worth also reflect it. Goal achievement records use broker values, not pending estimates. Sync comparison is not automatic: after syncing, check the broker and use **Remove broker estimate** in Expenses for purchases already included, to avoid double-counting. If a holding with a pending estimate is missing from Kite, sync rejects the holdings update atomically; check the broker and remove the estimate before retrying. These estimates do not apply to manual holdings, deposits or retirement accounts.

After applying `20261224000300_manage_bank_accounts.sql`, Settings offers Edit and Delete for bank accounts. The balance can be edited; bank and last-four digits can be corrected until the account has statement verification or import history. Deletion is blocked for accounts linked to transactions, goals, investments or document history to avoid losing records or breaking duplicate detection.

For private-workspace testing, configure a **separate local Supabase stack or test project**, not the existing production project. This repository does not include your original `.env.local` or personal data. Review every pending migration before applying it; the WhatsApp data-deletion warning below also applies to existing databases.

```sh
npm install
npm run supabase:start
npm run supabase:status
cp .env.example .env.local
npm run dev
```

In PowerShell, copy the environment template with:

```powershell
Copy-Item .env.example .env.local
```

The local Supabase URL and public anon key are available from `npm run supabase:status` after starting Supabase. Set them in `.env.local` as `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Without an authenticated Supabase session, the app opens the sign-in screen; choose **Explore the demo** explicitly to view sample data. The demo is not automatically restored on reload. Real sign-in and database calls require these values.

Demo figures are illustrative and no real accounts are connected.

Demo forms let visitors manage sample goals, liabilities, insurance policies, investments, and EPF/NPS accounts. Added investment and retirement accounts can be linked to demo goals. Quick Add creates sample entries visible in Expenses; they do not change the illustrated totals. Sample changes are discarded when leaving or reloading the demo. The demo does not import real files, send payments, or connect financial accounts; not every private-workspace action is simulated.

The template enables `KITE_MOCK_MODE=true` with fake credentials. For local OAuth-flow testing, start the Edge Functions in another terminal:

```powershell
npx supabase functions serve --env-file .env.local
```

In mock mode, clicking **Connect / sync Zerodha** runs a simulated callback and imports clearly labeled sample holdings. It does not contact Zerodha and does not require broker credentials.

To generate a live token-encryption key in PowerShell, run:

```powershell
$bytes = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
[Convert]::ToBase64String($bytes)
```

## Local Supabase

Start Docker, then run:

```sh
npm run supabase:start
npm run supabase:status
npm run supabase:reset
```

`supabase:reset` recreates the local database and applies migrations. The local Supabase Studio is normally available at `http://localhost:54323`. Public email sign-up is disabled in the local config; create a test user from the local Studio. Invited users can select **Forgot password?** on the sign-in page and open the emailed link on the same device and browser used to request it (required by the PKCE flow). Add the app's local and production URLs to Supabase Auth's allowed redirect URLs for password recovery, and configure email delivery. Configure production redirect URLs and create/invite your private user in the Supabase project dashboard before deployment.

The initial migration creates profile, financial account, goal, investment holding, retirement account, and monthly cash-flow tables. Later migrations add Kite integration, goal-linked assets, and statement transactions. The Finance structure migration adds owner-scoped insurance and liability records, maps existing liability accounts and transaction categories forward, adds EMI-to-liability matching, monthly net-worth snapshots, and enables asset-first goal assignment. Statement contributions can link to savings, RD, FD, mutual fund, EPF, or NPS assets without counting as expenses; deposit and retirement account links update their balances, while mutual-fund links do not alter units or market values from a bank debit alone. Statement protection payments are categorized separately from expenses and appear in Protection. Token and OAuth-state tables have no client access; only Edge Functions use the service role. There is intentionally no sample personal-finance seed data.

After linking the CLI to your private Supabase project with `npx supabase link --project-ref <project-ref>`, review the migration and run `npm run supabase:push` to apply it remotely.

Goal lifecycle changes require `20261214000000_archived_goal_guards.sql` and `20261214000100_goal_achievement_dates.sql`. Goals at or above their target are shown as Achieved and excluded from active goal views. Achievement is retained if an asset's value later falls. The Goals tabs separate active, achieved and archived records, with a separate wealth-type filter; restoring an archived goal returns it to the appropriate active or achieved view. Goal cards show progress and expand to reveal linked assets, forecasts and available actions. Existing linked assets remain in net worth and retain their allocations. Archived-linked assets are muted and excluded in full from the Investment assets card, even when shared with another goal; they reappear in the total when no longer linked to an archived goal. Broker metrics and asset-class subtotals still show the full holdings. Archived-linked assets cannot receive new statement contributions while the goal is archived; new allocations to archived goals are rejected. Dates prior to lifecycle tracking are shown as unknown rather than inferred. Deletion of achieved and archived goals is unavailable: existing data does not establish which investments were created exclusively for a goal, so automatically deleting them could remove shared financial records. The remaining goal-deletion redesign must be completed before treating this feature as production-ready.

Goal wealth classification requires `20261215000000_goal_wealth_type.sql`. Existing goals retain a null value and display as Planned Wealth until changed; new goals default to planned. Overview's allocation breakdown uses goal-eligible assets and preserves each goal's wealth type, including archived goals. Unallocated shares are also uncommitted and are shown separately as available for future allocation, not as available cash. Shared assets are counted once. Goal-eligible wealth can differ from total assets because not every financial account is eligible for goal allocation. Review all pending migrations before deploying; the WhatsApp data-deletion warning below still applies.

Goal start dates require `20261215020000_goal_start_dates.sql`. Start and end dates are optional; the end date uses the existing target date. Existing goals retain their target dates and do not receive inferred start dates. When both dates are set, the end date cannot precede the start date.

**Settings → Clear financial data** requires `20261215030000_reset_financial_data.sql` and its prerequisites. After typing `DELETE`, it permanently removes the signed-in user's financial records, reconciliation and import history in one database transaction. Finish any processing statement or passbook import first. Sign-in, preferences (including remembered categories) and service connections remain; connected services may import records again when synced. The reset does not delete external service data or database backups.

**Settings → Clear a section** requires `20261224000400_clear_financial_sections.sql` and all earlier migrations. Each action requires typing `DELETE` and runs atomically for the signed-in account. Expenses and transaction history includes all statement and Quick Add entries (including income, investments, premiums and EMIs), saved monthly cashflow, bank import and reconciliation history; linked balance effects are reversed, and bank verification remains. Investments removes holdings, deposits and brokerage accounts, while savings accounts are managed separately under Bank accounts. Retirement removes retirement accounts and EPF passbook import and verification history. Clearing Investments or Retirement also removes those assets' goal assignments; clearing Goals removes goals, contributions and assignments but keeps the assets. Protection removes policies after statement premium payments shown there have been removed or reclassified. Liabilities removes recorded liabilities. Bank accounts removes bank, savings and current accounts and their associated import and verification history. The confirmation explains shared records and links that must be removed or reclassified first; Quick Add transaction history stays when clearing other sections. All section clears remove financial health snapshots, and clearing transactions, investments, retirement, liabilities or bank accounts also removes net worth snapshots. Sign-in, preferences and service connections remain, and connected services can restore data on a later sync. Active document imports must finish first.

## Monthly bank statement uploads

Apply migration `20261212000600_document_upload_validation.sql` before using document imports. Choose the bank and upload its statement; the browser detects the account number and uses only its last four characters for account identification. Saved owner-scoped bindings are reused without changing existing records or account labels. The app asks for confirmation before associating an unverified legacy account, and stops if multiple saved accounts match.

The browser checks PDF extension, MIME type and readability, then looks for the selected institution, document type, and account number in the text. A detected institution mismatch is rejected. If the account number cannot be detected unambiguously, import stops. If the institution or document type is uncertain, the user must explicitly review and confirm it before previewing; this confirmation is combined with any unverified legacy-account confirmation. Detection is heuristic and a four-character suffix is not proof of account ownership; accounts at the same bank can share a suffix. Always review the account and transactions before saving. Scanned bank statements cannot be parsed.

Required fields are marked with a red asterisk. If a PDF fails validation, use **Remove file** to choose another without reselecting the bank. The same file controls are available for EPF passbooks.

The original PDF is not stored. A SHA-256 hash is stored in the user's RLS-protected import history. Previously imported bank statements can be scanned again after explicit confirmation; transaction-level duplicate handling still applies. EPF passbooks remain protected against repeat imports. This applies only to imports recorded in the document history; earlier files cannot be reconstructed, and a re-exported PDF with different bytes may not match. An interrupted or failed import may have partially changed data: review it before confirming a retry. Imports shown as still processing cannot be retried until 30 minutes have elapsed. SHA-256 hashes and account suffixes are not encryption.

**Delete all transactions** requires migration `20261213009000_reset_transaction_history.sql`. After confirmation it deletes bank and Quick Add transactions, bank import history, saved monthly cash-flow records, net-worth and financial-health snapshots, and remembered categories on the current browser. It reverses recorded investment contributions and EMI principal payments; if an edited balance prevents an accurate reversal, correct it before retrying. Bank account verification, EPF import history, financial accounts, goals and insurance policies are retained. The reset is available even when no transaction rows remain. Finish or retry any pending bank import first. Category memory on other browsers must be cleared separately.

Open **Expenses** in the signed-in workspace and upload a bank-generated text PDF statement of up to 12 MB. If it is password-protected, enter its PDF password; the file and password are processed locally and are not uploaded or saved. The password field is cleared when scanning starts, so re-enter it to retry. The PDF parser supports multi-line transaction headers and narration on a separate line, including the ICICI transaction-history layout; not every bank layout is supported. Select an existing bank account added in Settings; the statement's detected account number must match its last four digits. Review each parsed transaction before confirming; debit classifications are Expense, Protection, Investment, EMI Transaction, or Irrelevant, and incoming credits are Income or Irrelevant. Choose an income source for every Income credit: Salary, Bonus, Interest (Savings Account), FD Interest, RD Interest, Dividends, Mutual Fund Payouts, Business Income, Rental Income, Gift Received, Family Transfer, Refund Received, EPF Withdrawal, or Tax Refund. Protection requires selecting an insurance type, such as Term Insurance or Health Insurance, and remains separate from expense summaries while counting as cash outflow. Expense categories are Rent, Groceries, Personal Expenses, Fuel, Car Maintenance and Services, Entertainment, Eating Out, Trips, and Ignore. Expense → Ignore remains in the normal transaction history but is excluded from expense summaries, cash-flow calculations, and outflow analytics. Irrelevant transactions appear in a separate greyed-out section and are excluded from all financial reporting. The preview reports the number scanned; after saving, duplicate rows are listed individually in an import report, or a toast confirms the count when none were skipped. Existing duplicate transactions are not changed; edit their classification in Expenses if needed. The original statement file is never uploaded or stored. Confirmed rows are saved to the authenticated user's RLS-protected `bank_transactions` table.

For a scanned debit without a recognized expense category, select an expense category or another classification before saving; the app does not silently assign one.

An Investment debit can be linked to an existing savings account, RD, FD, mutual fund, stock, EPF, or NPS asset, or create a new supported asset and link it to an existing or newly created goal. For existing assets, the linked goal and contribution as a percentage of the goal target are shown automatically; no separate goal picker is needed. Deposit and retirement account contributions update their balances. Mutual-fund and stock statement links are recorded as investment cash outflow but do not change units or market values; those continue to come from holdings updates or broker sync. EMI Transaction requires selecting a saved liability; the payment stays in cash-flow totals, is excluded from expense totals, and updates estimated principal. Protection requires selecting Health, Term, Corporate Health, Car, or Bike Insurance and appears separately in Protection.

Expense categories also include **Car Maintenance and Services**. Apply migration `20261213000000_car_maintenance_category.sql` before saving that category. Adding or editing an investment requires a goal; previously unassigned assets remain unchanged until edited. Goal and asset names may match, and transaction selectors show the asset type alongside its name.

Transaction classifications are changed using Edit and saved only when Save is selected; Cancel discards the draft. Insurance types are changed through the policy's Edit dialog. Investment names are displayed in uppercase and goal names in title case, while the original entered casing is retained in stored records and edit fields. Investment searches are case-insensitive.

### Quick Add Transaction

Use **Quick Add Transaction** on the overview, Expenses page, mobile navigation, or floating button. Enter an amount, transaction date and note, choose a type and category, and optionally add a subcategory. Investment transactions require an active goal; if none is available, add one in Goals first. Salary defaults to the next budget month; choose the current month or a custom month if needed. Cancel discards the form. Quick entries are included in cash-flow totals, but do not update investment balances, goal values, liability principal, or insurance coverage. They can be deleted, but not edited, in transaction history. Migration `20261213005000_quick_transaction_notes.sql` enforces notes for new entries. Migration `20261224000100_quick_investment_goal_required.sql` enforces goals for new investment transactions and prevents removing a goal while it is linked to one; legacy entries without a goal remain unchanged.

Quick Add includes Car Maintenance and Services and Eating Out under Expense. Saving these categories requires migration `20261213003000_quick_expense_categories.sql` and its prerequisites.

After importing and classifying a statement, use **Find match** on its row under **All accounts** to select an unmatched Quick Add entry from any month. Differences in date, amount or type are flagged; confirm only if the entries represent the same payment. Until confirmed, both count separately. A confirmed pair disappears from **To review** and appears once under its bank account, with separate **Quick Add Description** and **Quick Add Type** columns. The statement amount and classification determine the total; both underlying records remain saved. For a salary linked to income, its selected budget month remains in effect. Unlinking, deleting, or changing the date, amount, direction or classification of the statement makes the Quick Add entry count again. Transaction history uses the actual date.

Quick Add categories and amounts use distinct colors for expenses, investments, income, liabilities and protection. For matched entries, the statement's classification determines its category and amount color; the separate Quick Add Type retains its own color.

For a scanned debit containing **CC BillPay**, the default classification is **Irrelevant**, excluding the payment from totals until it is split; you can change the classification during review. After saving, find it under **Irrelevant transactions** in Expenses and use **Split** to allocate at least the displayed whole-rupee payment amount or the exact bank debit to existing expense categories, linked liabilities or investments, protection types, or **Irrelevant**. Irrelevant allocations count toward the split but are excluded from financial totals. Existing imported transactions are not automatically reclassified; edit them in Expenses if necessary. The whole-rupee minimum uses the bank debit rounded to whole rupees and compares the allocation total without its paise. Allocations can exceed the bank debit, and relevant allocations count as outflow. To allocate an EMI, first add its liability in Liabilities, then select that liability under **EMI** in the split category list. Saving marks the original payment Irrelevant, reverses its previous linked balance effect, and shows the saved allocation breakdown; relevant allocations count once on the payment date. A linked EMI updates estimated principal; deposit and retirement allocations update their account balances. Use **View split** on an allocation to find its original payment, where you can edit or remove the split. Removing a split leaves the original Irrelevant. Unchanged allocations retain their existing balance effects, and replacing an original classification or removing or changing an allocation can be blocked if a linked balance has since changed. Unlink a matched Quick Add entry before splitting; bill splits cannot be matched to Quick Add entries, so avoid recording the same card purchases separately. This is not a credit-card ledger and does not import purchases or track a card balance. Apply `20261213010000_credit_bill_split_irrelevant.sql` and its prerequisites before saving Irrelevant allocations.

The Expenses summary counts Quick Add salary in its allocated budget month, including when matched to a statement credit; transaction history remains filtered by the actual date. The Pending amount is income minus recorded outflows for the selected month. The summary breaks down recorded loan payments and linked investment contributions for the selected period. Loans without a recorded payment show ₹0; unlinked Quick Add entries are grouped by their category. Protection payments are grouped by type because transactions are not linked to individual policies.

The overview's yearly income uses the allocated budget year for salary, including matched statement credits. Other income without an allocation uses its transaction date; yearly spending uses calendar transaction dates.

Manual matching requires migration `20261224000200_manual_quick_statement_matching.sql` and its prerequisites. It never links transactions automatically; already-linked entries must be unlinked before they can be selected again. To change a statement category, open **Edit**, choose the classification and category, and select **Save** inside the editor.

Migration `20261213002000_quick_transactions.sql` permanently deletes previously stored WhatsApp captures, links, sessions and receipts. Back up and review the data, test in staging, and explicitly approve this deletion before applying the migration. `npm run supabase:push` applies all pending migrations. The older WhatsApp migration remains in migration history because it has already been applied.

Removing repository code does not remove already deployed services. After reviewing the data and migration, delete the deployed `whatsapp` and `whatsapp-connect` Edge Functions and their `WHATSAPP_*` secrets in Supabase, and remove the Meta webhook subscription. Do not remove unrelated Kite secrets or functions.

The Expenses page's **All accounts** view has horizontally scrollable bank-account tabs (for example, HDFC and ICICI) so you can view each statement account separately. After importing or adding skipped entries separately, it opens the imported account and its latest statement month. Monthly metrics remain combined for the selected month; choosing an account tab filters only the bank history table.

Similar statement rows in the selected month are marked as possible duplicates when the account, date, direction, amount and shortened description match. Compare their full descriptions and bank references; repeated payments may be legitimate. Quick Add and split rows are excluded from this warning. The warning does not change records or totals. If you confirm a duplicate, you can classify it as Irrelevant, but doing so replaces its classification and removes any linked loan or investment effects.

Before deploying this feature, apply the migrations to the linked Supabase project with `npm run supabase:push`. Duplicate detection matches the linked bank account (or normalized account label), date, direction, amount, and normalized description; repeated identical transactions within one statement are retained by occurrence. The import report shows the existing bank record for each skipped entry; Quick Add suggestions do not cause the skip. If a skipped entry is actually a separate transaction, select it and confirm **Add selected separately**. This creates another transaction and affects totals and linked balances. Changed descriptions or account identity may prevent a match. If an investment row is a duplicate, selecting the option to create a new asset can still create that asset before the transaction is skipped; avoid creating assets for suspected duplicate rows. Previously verified unlinked account labels are retained for matching and duplicate detection when selecting their corresponding saved bank account. Categories are deterministic suggestions and can be changed after import. Narrations containing a clear EMI marker are preselected for liability linking and require a saved liability before import. Each classified transaction can be edited later; the Transactions section also provides a confirmed delete-all action that reports the affected record count. An interactive category chart shows monthly expense share, and the month filter applies to the chart and transaction list. Statement-review choices for expense category, income source, protection type, EMI liability, and investment asset are remembered in this browser's `localStorage` as SHA-256 merchant fingerprints, not full descriptions. Hashing is not encryption; same-origin scripts can access this data. The Expenses page provides a control to clear it. Do not treat this memory as a secure store for sensitive transaction details.

Apply the migrations before using the updated private workspace. Mutual-fund statement links require migration `20261211000900_statement_mutual_fund_contributions.sql`; EPF/NPS statement links require `20261212000000_statement_retirement_contributions.sql`; stock statement links and the distinct Expense → Ignore and Irrelevant classifications require `20261212000100_expense_transaction_classification.sql`. The primary Protection classification requires `20261212000200_protection_transaction_classification.sql`; Income subcategories require `20261212000300_income_transaction_categories.sql`. Protection, Liabilities, goal-linked assets, and monthly net-worth snapshots also depend on their corresponding migrations.

## Protection policies

Apply migrations `20261212000400_protection_policy_tracking.sql` and `20261212000500_preserve_protection_coverage.sql` before deploying this version of the frontend. A policy records a premium amount and frequency. Annual Premium Commitment multiplies monthly, quarterly, half-yearly, yearly, and one-time amounts by 12, 4, 2, 1, and 1 respectively; a one-time premium is included once, not spread across years. Older policies retain their premium amounts and can be edited without setting a frequency, but need a frequency selected before their premiums contribute to the total; until then the dashboard labels the total as incomplete.

Health coverage includes individual and corporate health policies; life coverage includes term and traditional life policy sum assured. Vehicle policies are not added to these totals. Third-party policies show statutory liability rather than a zero coverage amount. Own-damage and comprehensive policies record their insured declared value (IDV). Existing vehicle policies keep and display their previous coverage amount without assuming its type. If the owner selects own damage or comprehensive, the previously recorded amount is prefilled as IDV for verification while the original is retained.

Protection displays a card for each policy, with edit and delete actions under View details. The renewal list includes all recorded dates and can be searched or filtered; the due-soon count includes today through 30 days ahead, inclusive. An overdue date reflects the saved record, not verified coverage status. Amounts are sums of recorded policy limits; they do not account for overlaps, exclusions, deductibles, or claim eligibility.

## EPF passbook updates

The same document verification and duplicate rules described above apply to EPF passbooks, except that the first import for an EPF account still requires the last four characters of its member ID. When the institution, document type, or member ID cannot be identified, explicit manual confirmation is required; this does not prove that the passbook belongs to the account.

Open **Retirement** from the sidebar (or **More** on mobile), select **Upload your EPF**, and choose an existing EPF account, then upload an EPFO passbook PDF (up to 12 MB). If it is password-protected, enter its PDF password; the file and password are read in the browser and are not uploaded or stored. The password field is cleared when scanning starts, so re-enter it to retry. The app suggests a balance only when it can identify an unambiguous closing balance; when the PDF share columns are identifiable, it combines employee and employer EPF shares, excludes pension contributions, and displays the statement date for review. Review and confirm the amount before it updates the selected EPF record. If the file is scanned or its balance layout is ambiguous, enter the closing EPF balance manually in the review step. Monthly contributions and goal assignments are left unchanged. NPS accounts cannot be updated with an EPF passbook.

## About, onboarding and installation

The **Menu** contains About and Install App, and the footer displays the version from `package.json`. Apply migration `20261212000700_user_onboarding.sql` before deploying this frontend. Existing profiles and financial records are retained; missing profiles are created without overwriting existing ones. Existing and new users see the welcome and privacy notice once per account after this migration. Continuing stores the completion timestamp in the user's RLS-protected profile, so it remains complete across devices. The demo does not require onboarding.

The install banner uses the browser's install prompt when available and hides after installation. iPhone Safari users are directed to the manual Share → Add to Home Screen guide; iOS does not notify the original Safari tab when a shortcut is added, so the banner is hidden in the installed app rather than immediately in that tab. The menu guide remains available even when a native install prompt is unavailable.

## Authentication and data access

- Income privacy masks credit transaction details, income totals, Expenses pending amounts, and income-derived savings insights by default. Verify the current account's password using an eye icon to reveal them across app sections and browser tabs for that account; select an eye again to hide them. Visibility survives a page refresh but is cleared on sign-out or account change. Closing all tabs ends the tab-scoped visibility state. The password is sent directly to Supabase Auth and is not stored.
- Privacy settings can disable hiding income on sign-in or disable password verification when revealing income. Both protections are enabled by default; turning either off requires the current account password. Turning either back on immediately hides income. Preferences are saved per account in this browser, not synced to other devices, and clearing browser storage resets them to the safer defaults. With hiding on sign-in disabled, income is visible automatically on subsequent sign-ins.
- Overview's Yearly Income totals recorded income transactions by their transaction date in the current calendar year. Spending totals recorded expenses and EMIs for the same year, excluding investments, protection premiums and ignored transactions. Matched Quick Add and statement entries count once. These cards require both transaction sources; they show a dash when either is unavailable. Spending remains visible when income is hidden.
- This is a screen-privacy feature, not a second authorization boundary: the signed-in browser still receives the user's financial data, which can be accessed with browser developer tools or compromised scripts. Other balances and user-entered names can indirectly reveal financial information. There are currently no income-chart or CSV/Excel export features; any future implementation must apply the same masking and require an active verified session before export.
- `src/routes/auth.js` restores Supabase sessions, handles password sign-in/out and password recovery, and routes authenticated sessions to the private workspace. Public registration is disabled; create or invite the private user through Supabase.
- `src/routes/retirement.js` handles local EPF passbook review and updates an existing EPF balance only after confirmation; `src/lib/epf-passbook.js` extracts supported PDF closing balances without retaining the file.
- `src/routes/dashboard.js` loads the signed-in user's workspace and displays an explicit error if loading fails. It never substitutes demo balances for private data.
- `src/routes/transactions.js`, `src/lib/statement-parser.js`, and `src/lib/pdf-statement.js` parse statement files locally, present an editable import preview, and save only confirmed transactions. Categorization uses transparent merchant-description rules; it does not call an AI or send statement files to a third party.
- `src/services/transactions.js` performs owner-scoped transaction reads/imports/category and classification updates. `bank_transactions` is protected by RLS and the migration's owner policy.
- `src/routes/goals.js` implements goal creation/editing, archiving/restoring, and confirmed deletion of non-achieved active goals. Investment goal assignment is part of adding or editing an asset in Investments.
- `src/modules/` contains separate dashboard, expenses, protection, investments, retirement, liabilities, and goals page renderers. Each supports an explicitly labeled demo view and a private-data view.
- Overview groups financial position, protection, and cash-flow cards above financial health, wealth allocation, goal progress, and the review queue. Financial breakdowns can be expanded. Health Cover uses health policy coverage; Life Cover shows term insurance coverage, while Protection's total life coverage also includes other life policies. Investments groups deposits and market investments separately from liquid savings.
- The Broker holdings table shows invested value as the current units multiplied by the recorded average purchase price, alongside market value and unrealized profit or loss.
- The main sections are Expenses, Protection, Investments, Retirement, and Liabilities, alongside Overview and Goals. The Retirement section manages EPF and NPS accounts, whose balances contribute to net worth and goal progress. Protection policies are not treated as expenses or investments. Liabilities reduce net worth as outstanding principal; matching a statement debit to a liability keeps the EMI out of expense totals while retaining it in cash flow.
- `src/components/finance-ui.js` provides shared formatting, progress, metric, table, and page-heading components used by the modules.
- `src/services/finance.js` exposes owner-scoped operations for accounts, goals, holdings, retirement accounts, protection policies, liabilities, monthly cash flow, and profiles. It gets the owner ID from Supabase Auth, filters reads and mutations by that ID, and relies on database RLS as the final authorization boundary.
- Goal progress is not stored on `financial_goals`: `goal_asset_values` is a security-invoker view over account, holding, and retirement balances; allocations multiply each live asset value by its goal percentage. Source-asset changes and deletions therefore update or remove goal value on the next read. Allocation totals are capped at 100% in the database.
- New assets assigned to a goal receive a 100% allocation by default. Investment editing can preserve current goal links or replace them with one goal; savings and retirement accounts may also be unassigned. Existing allocations and progress remain live-linked to asset values.
- Goal names are user-defined and editable; goal IDs, not names, link allocations and contribution history. Archived goals retain their funding links and history and must be restored before editing.
- Goals can link savings accounts, RDs, FDs, mutual funds, stocks, EPF, and NPS. Existing Zerodha holdings can be assigned to goals, but broker-synced prices remain read-only.
- Overview's Assets and Net Worth use saved balances without subtracting historical expenses again. Bank balances may not yet reflect all recorded transactions and need to be checked and updated. The Liabilities card breaks down outstanding principal by liability. Net worth includes retirement and emergency funds minus outstanding liabilities; Overview's Assets card excludes retirement. Emergency allocations are linked non-retirement assets of active goals categorized as emergency fund or named Emergency fund/reserve. A monthly snapshot is refreshed when the private workspace loads; month-over-month history starts from the first saved snapshot and is not backfilled.
- Emergency coverage divides assets allocated to active emergency-fund goals, excluding EPF and NPS, by the average of up to three most recent months with recorded salary transactions; at least one such month is required, and a current month may be incomplete. The emergency score is proportional to the six-month target, capped at 30. Goals shows the corresponding suggested total across active emergency goals without changing their saved targets; the amount follows income privacy. Insurance awards 8 points each for recorded health and term policies, and 2 points each for life and vehicle policies, regardless of cover amounts. Debt requires recorded salary this month and scores the proportion of due EMI amounts paid, capped per liability so an overpayment cannot cover another loan; a future next due date is not treated as missing, and liabilities without a due date are included. Proportional component scores are rounded down to one decimal place. These are recorded-data estimates, not financial advice. Missing inputs contribute zero with an explanation; the total is labelled as based on available data when incomplete.
- Investment discipline uses per-investment funding schedules. Apply `20270102120000_investment_funding_schedules.sql`, then open **Investments → Funding schedules → Set up schedule**. Choose monthly, quarterly, yearly, or flexible; scheduled plans require an installment amount and first due date. Existing investments require explicit setup, with no assumed amounts or dates. Shared investments use one schedule and count once across active, under-target goals. Flexible investments and completed goals are excluded.
- The scoring window is the current and previous two calendar months. Only installments due through today count. Payments after the previous due date through the current due date fund that installment, capped at 100%; overpayments cannot cover other installments. Dates beyond a month's end use its last day. Editing a schedule recalculates this window. Points = 25 × average installment completion. Statement investment links identify the asset; Quick Add entries use their selected broker holding, or a goal with exactly one non-retirement asset. Matched entries count once using the statement amount and classification; ambiguous goal-only payments must be linked to an asset in Expenses.
- EPF/NPS still use the latest saved balance increase, not monthly contributions; each account comparison counts as one completion. Migration `20261224180000_retirement_balance_comparisons.sql` enables comparisons; earlier history is not backfilled. Missing schedules, invalid goal values or unavailable required data show N/A. Nothing due shows **No scheduled contributions due**, not automatic full points. Manual cashflow does not establish investment payments.
- The financial-health scores remain visible when income privacy is locked; they can indirectly reveal information about income. Actual income values remain masked. Net worth percentage change is unavailable when the previous calendar month's snapshot is missing or nonpositive. Apply `20261212000900_life_insurance_category.sql` to add traditional life insurance to Protection and statement classifications. Previously saved financial-health settings and snapshots remain in Supabase but are no longer used.
- The overall financial-health score uses dark red for 0–9, red for 10–29, yellow for 30–49, light green for 50–69, and dark green for 70–100.
- Protection offers an insurance-type dropdown for each policy, including personal and corporate cover, vehicle and other individual policy types. The selection drives the health score and coverage totals without changing the existing policy category or coverage details. Apply `20261212001000_insurance_types.sql` before saving these selections; existing policies keep their original categories until a type is selected.
- Goal contributions are a separate history for forecasting and do not change goal progress. Statement-linked deposit payments update the linked asset's current value and goal progress, but are not added to contribution-pace history. A forecast requires logged contributions in at least two calendar months, uses the observed average contribution pace, and assumes zero investment growth. Ahead/behind schedule and concentration insights are transparent calculations, not AI-generated investment advice.
- `src/services/zerodha.js` calls the authenticated `kite` Edge Function; `src/routes/zerodha.js` handles connect/sync and disconnect UI actions. `src/models/zerodha.js` validates service responses and `src/models/zerodha.d.ts` describes the response model.
- `supabase/functions/kite` validates the signed-in Supabase user and starts Kite OAuth or syncs holdings. `supabase/functions/kite-callback` validates and consumes one-time OAuth state, exchanges the request token, encrypts the access token with AES-GCM, then imports the holdings. Only long-term holdings are imported; positions and trading actions are not implemented.
- `src/lib/supabase.js` creates the frontend Supabase client from the public URL and anon/publishable key for Auth and RLS-protected PostgREST operations. Kite credentials and token operations are confined to Edge Functions.
- Supabase browser auth persists a session that is readable by same-origin JavaScript. Keep the frontend free of XSS and third-party scripts. A stronger `HttpOnly`, `Secure`, `SameSite` session requires server-mediated authentication; this static frontend cannot provide that cookie boundary by itself.
- `.github/workflows/ci.yml` runs tests and a build without deploying. Keep privileged API credentials and encryption keys in Supabase Edge Function secrets; any `VITE_*` value included in a frontend build is public to site visitors.

The sign-in screen is connected when `.env.local` is configured. **Explore the demo** remains available and intentionally uses illustrative data; it does not persist to Supabase. The authenticated workspace shows only the database rows returned for the signed-in user.

## Build and preview

```sh
npm test
npm run build
npm run preview
```

Deploy the contents of `dist/` at the site root over HTTPS. The production service worker caches only the static app shell for offline access. Builds automatically change its cache version when shell content changes; Vercel is configured to revalidate the service worker. Browser storage and offline caches are not an encrypted financial-data store.

## Security and integration boundaries

- Demo mode still displays illustrative data. The authenticated workspace uses Supabase-backed records and does not fall back to demo values.
- Use only the Supabase anon/publishable key in `VITE_SUPABASE_ANON_KEY`; it is designed for browser use with RLS. Never place a service-role key, provider secret, or other privileged credential in a `VITE_*` variable.
- RLS protects access through Supabase's API. Keep RLS enabled on every user-data table and test policies with real authenticated and unauthenticated sessions before storing personal data.
- EPF/NPS provider connections and AI processing are not implemented. Zerodha integration runs only in trusted Supabase Edge Functions; the Kite API secret and access token are never sent to the browser. Kite access tokens are encrypted at rest using `KITE_TOKEN_ENCRYPTION_KEY` and expire at 6 AM IST the next day, so reconnect when Kite requires a fresh login.
- When a saved Kite token has expired or its expiry is unknown, Connect / Sync starts Kite login again instead of attempting a sync with the stale token. Existing imported holdings are retained until the new login and sync complete.
- Coin sync requires a successful holdings fetch. If holdings fail, it reports an error without changing saved holdings or sync time; optional SIP/order failures are labeled as partial success, not zero records. Expired Kite sessions prompt using **Sync holdings** to sign in again before retrying Coin; permission failures prompt checking the Kite API app. Deploy the updated `kite` and `kite-callback` functions to enable this server-side handling.
- For production, set `KITE_MOCK_MODE=false` and provide `KITE_API_KEY`, `KITE_API_SECRET`, `KITE_CALLBACK_URL`, `KITE_APP_URL`, and a 32-byte base64 `KITE_TOKEN_ENCRYPTION_KEY` as Supabase function secrets—not `VITE_*` variables. Keep the existing encryption key when moving the frontend; changing it makes existing encrypted tokens unreadable. Register the exact HTTPS callback URL in the Kite developer console, then deploy `kite` and `kite-callback` functions. The callback has JWT verification disabled only because Kite redirects the browser to it; it accepts only a short-lived, single-use state issued to an authenticated Finance Hub user.
- Apply the database migration and deploy the functions with `npm run supabase:push`, `npx supabase secrets set --env-file .env.production`, `npx supabase functions deploy kite`, and `npx supabase functions deploy kite-callback`. Keep `.env.production` outside source control; it should contain only the server-side Kite values.
- Disconnecting invalidates the Kite session and deletes the brokerage account and holdings imported from Zerodha. Mock data is local test data, not a Zerodha sandbox or live portfolio.
- Before real use, validate the migration and RLS policies in local Supabase, test with separate authenticated users, configure recovery redirect URLs, and deploy with HTTPS and a private user-invitation policy.

## Vercel deployment

The private GitHub repository can be connected to Vercel without making its source public. The deployed website and its JavaScript are publicly reachable: Supabase authentication and correctly configured RLS, not repository privacy or a secret URL, protect user data. This is a vanilla Vite SPA, not a React app. Vercel hosts the static frontend; Supabase hosts Auth, Postgres and the Kite Edge Functions. There are no Vercel server functions.

1. **Prepare Supabase.** Back up the production database, review the migrations, and test them in staging. Check the linked project's migration history with `npx supabase migration list`. In particular, migration `20261212000700_user_onboarding.sql` must be applied before this frontend; otherwise the workspace may fail to load. After verifying the target, `npm run supabase:push` applies **all pending** migrations, not just onboarding. Do not reset the production database. Ensure public sign-up is disabled in the hosted Supabase Auth settings, invite intended users, and test RLS with separate users.
2. **Connect the repository.** Commit and push these hosting changes, then import the private repository in Vercel using a GitHub account with permission to connect it. Select the Vite framework, repository root, Node.js 22, install command `npm ci`, build command `npm run build`, and output directory `dist`. The `main` production branch receives a stable Vercel-assigned HTTPS domain, typically `https://<project>.vercel.app/`; use the actual domain shown in Vercel. Other deployments can have separate preview URLs. The CI workflow tests and builds without deploying.
3. **Configure Vercel environment variables.** In the project's Environment Variables settings, set `VITE_SUPABASE_URL` to the remote project's HTTPS URL and `VITE_SUPABASE_ANON_KEY` to its public anon/publishable key. Select Production and only the preview environments you intend to use. Vercel builds fail if either value is missing. These are browser-visible values, not secrets; never use the service-role key here. Do not set `VITE_BASE_PATH`: this app is deployed at the domain root. Redeploy after changing variables. Use a separate Supabase project for previews if they must not access production data.
4. **Configure Supabase URLs and functions.** In Supabase Auth URL Configuration, set the Site URL to the stable production Vercel URL and add its exact root URL (including trailing slash) to Redirect URLs. Add local or preview URLs only when needed and trusted. Password recovery redirects to the current origin's root. For Zerodha, keep `KITE_API_KEY`, `KITE_API_SECRET`, `KITE_TOKEN_ENCRYPTION_KEY`, `KITE_MOCK_MODE=false`, `KITE_CALLBACK_URL` and `KITE_APP_URL` in Supabase Edge Function secrets, not Vercel. `KITE_APP_URL` must be the stable Vercel app URL; it is the return destination even for a preview. `KITE_CALLBACK_URL` remains the Supabase HTTPS `/functions/v1/kite-callback` URL registered with Zerodha, not the Vercel URL. The API key is also included in the browser's Zerodha login URL; it is an identifier, not the API secret. Supabase supplies `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` to its Edge Functions; never expose the service-role key in the browser. Preserve the existing token-encryption key and data during this move. Deploy or verify both `kite` and `kite-callback` on Supabase; Vercel does not deploy them.
5. **Deploy and validate.** Deploy in Vercel, verify the actual HTTPS domain, and sign in with invited test accounts. Test password recovery, workspace loading, cross-user RLS isolation, income re-authentication, and the Zerodha connect/return/sync flow without exposing real credentials or financial records. Check that the PWA manifest, icons and service worker load, then confirm an updated build replaces the cached shell. Preview authentication and live Edge Functions require their own correctly configured environment and must be tested separately. The app uses in-page navigation and root callback URLs, so no SPA deep-link rewrite is required. Do not interpret a successful static build as proof that remote Auth, RLS or functions are correctly configured.
6. **Install on iPhone.** Open the Vercel URL in Safari, tap **Share**, select **Add to Home Screen**, then **Add**. Open the new Finance Hub icon and sign in.
7. **Install on Android.** Open the Vercel URL in Chrome, tap the three-dot menu, select **Install App** or **Add to Home Screen**, and confirm. Open the new icon and sign in.

Moving to a new origin does not move browser sessions, installed shortcuts, theme preferences or browser-local statement classification memory. Users must sign in and install the app again; Supabase records remain in the existing project. After validating the new deployment, disable any previously published Pages site in GitHub settings and remove obsolete Auth redirect URLs when no longer needed. Removing the workflow alone does not unpublish an existing site or remove old browser caches.

To change the app address, add an available domain in the Vercel project's **Settings → Domains** and assign it to production. Verify that it belongs to your project, then update Supabase Auth's Site URL and allowed redirect URL and the Supabase Edge Function secret `KITE_APP_URL`. The Kite callback remains the Supabase Edge Function URL. Test sign-in, password recovery, and broker return before removing or redirecting the previous domain.

To disable the old Pages site without deleting the private repository:

1. In GitHub, open **Settings → Pages**. If the site is live, use the menu next to its URL and select **Unpublish site**.
2. Under **Build and deployment**, select **Deploy from a branch**, select **None** as the branch, and save. This prevents branch-based publishing. Do not restore or rerun a Pages deployment workflow; the remaining CI workflow only tests and builds.
3. If you also want to remove historical Pages deployment records, inspect the `github-pages` environment and use GitHub's [deployment API](https://docs.github.com/en/rest/deployments/deployments) to delete only the appropriate inactive records. Do not delete Vercel deployment records. Deleting a GitHub environment also deletes its secrets and protection rules; it is not required to unpublish the site.

References: [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite), [Vercel GitHub integration](https://vercel.com/docs/git/vercel-for-github), [Supabase redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls), and [Supabase Edge Function secrets](https://supabase.com/docs/guides/functions/secrets).
