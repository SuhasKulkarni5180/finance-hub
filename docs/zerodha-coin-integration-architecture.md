# Zerodha Coin Mutual Fund Integration

**Status:** Partial implementation: live Coin mutual-fund holdings sync is implemented; SIP and transaction tracking remain proposed.  
**Reviewed:** 11 December 2026

## Executive decision

Integrate Coin mutual-fund data through the existing Kite Connect authentication and Supabase Edge Function boundary. Reuse the existing encrypted Kite session, and normalize Coin holdings into the existing investment-holdings/goal-asset model so they can be displayed and assigned to goals without introducing a second goal-allocation system.

Coin support should initially be **read-only**: sync holdings, SIP schedules, orders, and fund metadata. The official Kite Connect mutual-fund documentation lists retrieval APIs only. It explicitly says mutual-fund order placement is unavailable because payment must come from the user's bank account; it also documents no SIP create, pause, or cancel endpoints. Future transaction support should therefore mean retaining and displaying transaction history, with clearly labeled manual entries where needed—not submitting orders through Kite Connect.

## Current architecture reviewed

- The frontend is a vanilla JavaScript/Vite PWA. `src/routes/` handles browser events, `src/services/` calls Supabase, and `src/modules/` renders pages.
- Zerodha OAuth and equity/Coin mutual-fund holdings sync run in Supabase Edge Functions. `src/services/zerodha.js` invokes `kite`; `supabase/functions/kite-callback/` completes the OAuth exchange; `_shared/kite.ts` centralizes authentication, encrypted-token handling, and broker API calls.
- `zerodha_connections` stores the encrypted access token and expiry. The token remains server-side and expires at 6 AM IST the next day. `kite` validates the signed-in Supabase user before broker actions.
- Equity holdings are imported into `investment_holdings` with `source = 'zerodha'`; `provider_holding_id` supports idempotent upserts. The current sync removes stale imported equity rows.
- `goal_assets` and `asset_allocations` already link investment holdings to user-defined goals. `goal_asset_values` derives current value from quantity and current price. The sync trigger classifies Zerodha-sourced holdings as `zerodha_holding`; manual mutual funds use `mutual_fund`.
- `src/modules/investments.js` currently renders one holdings list and portfolio mix. `src/services/finance.js` loads holdings and goal funding data for authenticated users. RLS scopes personal records to their owner.

This design preserves those boundaries: browser code never calls Kite directly, secrets stay in Edge Function secrets, and goal progress continues to be derived from current asset values rather than transaction totals.

## Kite Connect Coin capability and constraints

The official Coin mutual-fund endpoints documented by Kite Connect are:

| Endpoint | Documented use | Important limit |
|---|---|---|
| `GET /mf/holdings` | Current mutual-fund units held in the Demat account, with ISIN, folio, quantity, average price, latest NAV, and fund name | Snapshot of current holdings, not a transaction ledger |
| `GET /mf/sips` | Active and paused SIP records, including amount, frequency, next instalment, status, and step-up data | Read-only; no SIP create/pause/cancel endpoint is listed |
| `GET /mf/orders` | Orders over the last seven days, including order status, amount, units, timestamps, and fund | History window is limited to seven days |
| `GET /mf/orders/:order_id` | Details for a known order ID | Does not discover older orders that were never synced |
| `GET /mf/instruments` | Coin-supported fund master with ISIN, scheme/plan, eligibility, minimums, and latest NAV | Returns a gzipped CSV rather than the JSON envelope used by other endpoints |

Kite documents that its API is not CORS-enabled, so these requests must remain server-side. The existing Kite OAuth token is used for authenticated requests. If Finance Hub does not sync for more than seven days, order history may have gaps even though a fresh holdings snapshot can restore the current position. Manual statement import or manual transaction notes are the fallback for that gap.

## Target architecture and sync flow

1. **Reuse the existing Kite connection.** Coin does not need a second login or a browser-held token. An expired session should return an actionable reconnect state rather than a successful-looking empty portfolio.
2. **Add a Coin sync path in the `kite` Edge Function.** Preserve existing actions for compatibility; add a Coin-specific action and let the existing full sync optionally orchestrate equity plus Coin sync.
3. **Fetch and validate provider data server-side.** Coin sync reads holdings, SIPs, and recent orders. Instrument-master refresh is a separate, less frequent operation because it is a full compressed CSV. Validate fields and dates before writing.
4. **Persist idempotently.** Use provider IDs and stable source keys for upserts. Record sync timestamp and per-resource status. Do not mark the entire Coin sync successful when one required resource failed.
5. **Expose owner-scoped data to the app.** The authenticated Investments page reads persisted holdings, SIPs, and transactions through Supabase RLS. It must not depend on a live Kite call to render.
6. **Keep the goal model unchanged.** Coin holdings appear as mutual-fund assets in the existing goal-mapping flow. Goal progress is their allocated share of quantity × latest NAV. SIP instalments and transaction amounts do not become goal contributions or add to goal value a second time.

Prefer an atomic database write for each validated Coin sync batch (for example, a service-role-only RPC) so holdings, SIPs, orders, and sync status cannot be left in a misleading partial state. Sync operations must be safe to repeat.

### Connection and sync lifecycle

- OAuth callback: after successful token exchange, keep the current equity import behavior and initiate/queue the initial Coin sync.
- User action: offer **Sync Coin** and optionally a **Sync all Zerodha** action. Keep them distinct in the API so Coin failures can be reported independently.
- Token expiry: because the Kite token expires the next morning, background scheduling cannot be assumed to have a valid token. Start with user-initiated sync; prompt to reconnect when Kite rejects an expired/invalid session.
- Disconnect: remove/revoke the Kite token as today. Preserve transaction audit rows. Warn that removing provider holdings may remove their active goal links; prefer marking Coin positions inactive/zero-value rather than cascading away history.

## Database changes

The holdings subset is implemented in `20261211000400_coin_mutual_funds.sql`: it adds folio and NAV-date fields, allows the `zerodha_coin` holding source, and maps Coin holdings to mutual-fund goal assets. The additional SIP, transaction, instrument, and sync-run tables below remain proposed.

### Reuse and extend `investment_holdings`

Represent each Coin holding as a mutual-fund investment row:

- Extend the source constraint with `zerodha_coin`, distinct from existing equity `zerodha` and user-entered `manual`.
- Store `holding_type = 'mutual_fund'`, the Coin ISIN in `symbol`, fund title in `name`, units in `quantity`, average NAV in `average_price`, and latest NAV in `current_price`.
- Add `folio` and `last_price_date`/NAV date fields. Keep `as_of` as the Finance Hub sync timestamp.
- Use a stable `provider_holding_id`, such as a namespaced Coin key containing ISIN and folio, so multiple folios of one scheme remain distinct and repeated syncs update rather than duplicate rows.
- Associate rows with the existing Zerodha brokerage account where useful, but do not derive their identity from the account name.

Update the source-validation and `investment_holdings`-to-`goal_assets` sync trigger so `zerodha_coin` mutual funds create `goal_assets.asset_type = 'mutual_fund'`. Preserve the existing `zerodha` → `zerodha_holding` behavior for equities. Verify that manual mutual funds and Coin funds remain distinguishable.

### Add Coin-specific records

| Table | Purpose and key fields |
|---|---|
| `coin_sips` | Owner-scoped current SIP snapshot. Unique `(user_id, sip_id)`; ISIN, fund name, status, frequency, instalment amount/day, next/last instalment, completed/pending instalments, step-up details, and `synced_at`. |
| `coin_mf_transactions` | Owner-scoped normalized order/transaction ledger. Unique `(user_id, provider_order_id)` for imported orders; ISIN, optional folio, transaction type, purchase type, status, amount, units, NAV/price, order/exchange timestamps, settlement ID, variety, status message, source (`kite_sync` or `manual`), and sync timestamp. Keep provider IDs and event data after a holding disappears. |
| `coin_instruments` | Shared fund master keyed by ISIN: AMC, name, scheme type, plan, dividend type, purchase/redemption flags, minimums/multiples, settlement type, NAV/date, and catalogue sync time. Writes are service-role-only; authenticated users may read it if fund search needs it. |
| `provider_sync_runs` (recommended) | Per-user/provider/resource sync state, start/end time, counts, outcome, and sanitized error summary. Avoid storing tokens or unrestricted raw API payloads in logs. |

Do not use a cascading foreign key from transaction history to a live holding row: a sale or a later holdings snapshot must not erase the order history. Where transactions need to be displayed under a holding, associate by owner + ISIN + folio, with a nullable/non-cascading holding reference if one is added.

### Security and integrity

- Enable RLS on all owner-scoped Coin tables. Users may read only their own rows. Restrict provider-managed inserts/updates/deletes to the Edge Function/service role; allow a separate, validated user path only for explicitly manual transaction notes.
- Keep the instrument master global and read-only to authenticated clients; never put the service-role key or Kite credentials in frontend environment variables.
- Keep source and provider IDs immutable from ordinary client updates. Preserve unique constraints for idempotent import and ensure allocations cannot exceed 100% as enforced today.
- Retain sanitized sync metadata, not access tokens, request tokens, checksums, or full secret-bearing headers.

## API design

### Finance Hub → Supabase Edge Functions

All calls use the authenticated Supabase session. Derive `user_id` from the bearer token; never accept an arbitrary owner ID from the browser.

| Route / action | Request | Result |
|---|---|---|
| `POST /functions/v1/kite` — `connect` | Existing action; no provider credentials in body | Starts Kite OAuth or returns the existing connection state |
| `POST /functions/v1/kite` — `sync-coin` | `{ action: "sync-coin" }` | Syncs Coin holdings, SIPs, recent orders, and reports counts, `syncedAt`, order-window coverage, and any resource warnings |
| `POST /functions/v1/kite` — `sync` | Existing action | Recommended to sync existing equities plus Coin, while preserving the explicit Coin-only action |
| `POST /functions/v1/kite` — `disconnect` | Existing action | Invalidates the Kite session where possible and applies the documented data-retention behavior |

Suggested `sync-coin` response fields: `connected`, `mode`, `syncedAt`, `holdingsCount`, `sipCount`, `ordersCount`, `ordersWindowDays: 7`, and sanitized `warnings`. Return an authentication/expired-session error distinctly from provider validation, rate-limit, or persistence failures.

### Finance Hub → Supabase data API

- Read Coin rows from `investment_holdings` filtered to `source = 'zerodha_coin'` and `holding_type = 'mutual_fund'`, and read `coin_sips` and `coin_mf_transactions` under owner RLS.
- Read goal links through the existing `goal_assets`, `asset_allocations`, and `goal_asset_values` model.
- Read `coin_instruments` for fund search and scheme metadata.
- For manual transaction history, expose a separately validated insert path and mark rows as manual/unverified. Do not label it as a broker-confirmed order.

### Kite Connect calls made by the server

Use the documented `GET /mf/holdings`, `GET /mf/sips`, `GET /mf/orders`, `GET /mf/orders/:order_id`, and `GET /mf/instruments` endpoints with the existing server-side `Authorization: token api_key:access_token` and `X-Kite-Version: 3` headers.

**Do not design or expose a Coin order-placement API.** The current Kite Connect mutual-fund docs provide no order-placement endpoint and explicitly state that mutual-fund order placement cannot be done through these APIs. SIP creation and management endpoints are also not listed. Until Zerodha officially documents such capabilities, initiating a transaction must remain in Coin; Finance Hub may record, import, and reconcile its history only.

## UI wireframe recommendations

### Investments page

Use mobile-first tabs or segmented navigation:

**Portfolio overview | Stocks | Coin mutual funds**

The Coin view should show:

- Connection/sync status, last successful sync, **Sync Coin**, and a reconnect action when needed.
- Summary cards for market value, cost basis, total unrealized P/L, and number of schemes.
- Sub-tabs: **Holdings**, **SIPs**, **Transactions**.

**Holdings** (mobile cards; desktop table): fund and plan, ISIN, folio, units, average NAV, latest NAV/date, market value, P/L, and linked goal(s). Make each row open a detail view rather than squeezing all fields onto a phone screen.

**SIPs**: fund, instalment amount, frequency/day, next instalment, status, completed/pending instalments, and step-up details. Clearly label this as a Coin-sourced schedule snapshot; do not imply Finance Hub can pause or cancel it.

**Transactions**: date, fund, BUY/SELL, amount, allotted/sold units, NAV, folio, order status, and provider order ID. State that Kite's list covers the last seven days and show the last sync time. Mark manual entries as unverified. Do not show a misleading “Buy” or “Redeem” action; link users to Coin for execution if an outbound link is appropriate.

### Goal management

List Coin holdings in the existing **Select existing assets** control as “Mutual Fund · Zerodha Coin.” Keep allocations attached to stable goal and asset IDs. Show latest NAV date and value in linked-asset detail; do not make a SIP amount appear as current goal funding.

## Folder structure updates

Keep the existing Edge Function and frontend layering; add focused Coin modules rather than introducing a separate server or client SDK:

```text
src/
  models/
    coin.js
    coin.d.ts
  routes/
    coin.js
  services/
    coin.js
    zerodha.js                 # existing Kite connection/equity service
  modules/
    investments.js             # add Coin tabs and responsive views
supabase/
  functions/
    _shared/
      coin.ts                  # Coin API client, validation, CSV parsing
      kite.ts                  # existing auth/token helpers
    kite/
      index.ts                 # add sync-coin action/orchestration
    kite-callback/
      index.ts                 # initial sync orchestration
  migrations/
    20261211000400_coin_mutual_funds.sql
docs/
  zerodha-coin-integration-architecture.md
```

`src/services/coin.js` should call the authenticated Edge Function for synchronization and use the existing Supabase client for owner-scoped persisted reads. `src/routes/coin.js` should dispatch sync and error states; `src/modules/investments.js` should remain the rendering layer. Add Coin-specific response validation in `src/models/coin.js`. Keep parsing and token-dependent HTTP calls inside Supabase Edge Functions.

## Delivery sequence and acceptance checks

1. Confirm the desired transaction-history fallback for orders older than the seven-day API window (manual entry, statement import, or both).
2. Add the migration, ownership policies, Coin-source goal-asset trigger behavior, and sync-run tracking.
3. Add validated Coin API fetchers and idempotent persistence; test empty portfolios, multiple folios per ISIN, partial API failures, repeated sync, and expired tokens.
4. Add authenticated data loading and Investments tabs. Verify mobile layout and clear API coverage/sync timestamps.
5. Verify goal allocations remain attached through Coin sync, holdings value uses the latest NAV, and transactions never double-count as goal contributions.

## Official references

- [Kite Connect v3 — Mutual funds](https://kite.trade/docs/connect/v3/mutual-funds/) — endpoints, fields, seven-day order list, instrument CSV, and order-placement limitation.
- [Kite Connect v3 — User/login flow](https://kite.trade/docs/connect/v3/user/) — token exchange, server-side secret handling, and access-token lifetime.
- [Kite Connect v3 — Portfolio](https://kite.trade/docs/connect/v3/portfolio/) — distinction between equity holdings and other portfolio APIs.
- [Kite Connect v3 — Introduction](https://kite.trade/docs/connect/v3/) — API requests are not CORS-enabled and require a remote backend.
