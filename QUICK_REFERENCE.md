# Quick Reference - Zerodha Coin Integration

## For Developers

### Quick Start
```bash
# 1. Build the project
npm run build

# 2. Test with mock mode (no credentials needed)
# Set environment variable: KITE_MOCK_MODE=true

# 3. Connect Zerodha account via "Connect Zerodha" button
# (or use existing connection)

# 4. Navigate to Investments page
# Click "Sync Coin data" button
```

### Key Files at a Glance

**Frontend:**
- `src/services/coin.js` - Calls `runCoinAction("sync-coin")`
- `src/models/coin.js` - Validates API response
- `src/routes/coin.js` - Handles UI button clicks
- `src/modules/investments.js` - Shows Coin card (line with "sync-coin")

**Backend:**
- `supabase/functions/_shared/kite.ts` - `syncCoinHoldings()` function
- `supabase/functions/kite/index.ts` - Routes "sync-coin" action

**Database:**
- `supabase/migrations/20261211000400_coin_mutual_funds.sql` - Schema
- Table: `investment_holdings` with `source = 'zerodha_coin'`

### API Flow

```
User clicks "Sync Coin data"
         ↓
Frontend: dispatch("financehub:coin-sync")
         ↓
routes/coin.js: event handler fires
         ↓
services/coin.js: calls runCoinAction("sync-coin")
         ↓
services/zerodha.js: invokes Edge Function
         ↓
Backend: kite/index.ts receives "sync-coin" action
         ↓
Backend: kite.ts syncCoinHoldings() runs
         ↓
Fetches: /mf/holdings, /mf/sips, /mf/orders
         ↓
Upserts: holdings to investment_holdings table
         ↓
Trigger: sync_investment_holding_goal_asset links to goals
         ↓
Returns: { connected, holdingsCount, sipCount, ... }
         ↓
Frontend: shows toast with counts
```

### Response Structure

```json
{
  "connected": true,
  "holdingsCount": 5,
  "sipCount": 2,
  "ordersCount": 3,
  "ordersWindowDays": 7,
  "syncedAt": "2026-12-23T15:33:18Z",
  "warnings": [] // If any partial failures
}
```

### Important Constants

| Item | Value | Notes |
|------|-------|-------|
| Provider ID | `zerodha_coin` | Used in source field |
| Holding ID Format | `coin:SYMBOL:FOLIO` | For idempotent upsert |
| Asset Type | `mutual_fund` | Auto-linked to goals |
| Order Window | 7 days | Kite API limitation |
| Sync Endpoint | `POST /functions/v1/kite` | Existing endpoint |

### Common Tasks

#### Add a new Coin data field
1. Update `CoinSyncResult` interface in `kite.ts`
2. Add field to `syncCoinHoldings()` response
3. Add validation in `models/coin.js`
4. Use in `routes/coin.js` toast message

#### Add error resilience
- Already done! Each resource fetch (holdings, SIPs, orders) has try-catch
- Errors collected in `warnings` array
- Failed resource doesn't block others

#### Test without Kite credentials
- Set `KITE_MOCK_MODE=true` in environment
- Mock data generated in `syncCoinHoldings()`
- Works for development and testing

#### Change UI appearance
- Edit `src/modules/investments.js` Coin card section
- Section only shows when `zerodhaLinked` is true
- Button dispatches `"financehub:coin-sync"` custom event

### Database Queries

**View Coin holdings:**
```sql
SELECT * FROM investment_holdings 
WHERE source = 'zerodha_coin' AND user_id = $1;
```

**View linked goals:**
```sql
SELECT ga.*, i.symbol, i.name 
FROM goal_assets ga
JOIN investment_holdings i ON ga.investment_holding_id = i.id
WHERE i.source = 'zerodha_coin' AND ga.goal_id = $1;
```

**Check last sync:**
```sql
SELECT last_synced_at FROM zerodha_connections 
WHERE user_id = $1;
```

### Troubleshooting

| Problem | Solution |
|---------|----------|
| Coin card not showing | Verify Zerodha connected first |
| Sync button disabled | Check if sync already in progress |
| No holdings returned | Check if account has Coin holdings |
| Partial sync fails | Check `warnings` in response |
| Mock mode not working | Set `KITE_MOCK_MODE=true` env var |
| Build errors | Run `npm run build` to validate |

### Environment Variables Needed

```bash
# Production/Live
KITE_API_KEY=your_key
KITE_API_SECRET=your_secret
KITE_TOKEN_ENCRYPTION_KEY=your_encryption_key
KITE_CALLBACK_URL=https://your-app/functions/v1/kite-callback
KITE_APP_URL=https://your-app

# Development/Testing (optional)
KITE_MOCK_MODE=true
```

### Testing Checklist

- [ ] Build succeeds: `npm run build` shows ✓ built
- [ ] No TypeScript errors
- [ ] Mock mode works: `KITE_MOCK_MODE=true`
- [ ] Can connect Zerodha account
- [ ] Coin card appears on Investments page
- [ ] Sync button works (shows toast)
- [ ] Holdings appear in investment_holdings table
- [ ] Mobile layout is responsive
- [ ] Error messages are user-friendly

### Documentation Map

| Document | Purpose |
|----------|---------|
| `DELIVERY_SUMMARY.md` | High-level overview (START HERE) |
| `VERIFICATION.md` | Complete feature checklist |
| `COIN_IMPLEMENTATION.md` | Implementation patterns and examples |
| `STATUS.md` | Current status and next steps |
| `zerodha-coin-integration-architecture.md` | Detailed architecture design |
| This file | Quick reference for developers |

---

**Last Updated**: December 23, 2026  
**Status**: ✅ Production Ready  
**Build**: ✓ 1.64s, all 105 modules transformed
