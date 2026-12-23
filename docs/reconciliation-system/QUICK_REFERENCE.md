# Transaction Reconciliation - Quick Reference

## Files Created

### 1. Database Migration
- **File**: `supabase/migrations/20261215000000_transaction_reconciliation_foundation.sql`
- **Purpose**: Adds reconciliation tracking schema
- **Status**: ✅ Ready to apply
- **Apply**: `npm run supabase:push`

### 2. Matching Algorithm Library
- **File**: `src/lib/transaction-matching.js`
- **Exports**:
  - `findMatchingQuickTransactions(bankTx, quickTxs)` - Main matching function
  - `determineReconciliationAction(bankTx, matches)` - Rule engine
  - `calculateMatchScore(bankTx, quickTx)` - Scoring (0-1)
  - `validateQuickBankMatch(bankTx, quickTx)` - Validation
  - `shouldGroupAsDuplicate(tx1, tx2, source1, source2)` - Duplicate detection
  - Helper functions: `daysBetween()`, `stringSimilarity()`, `normalizeDescription()`

### 3. Documentation
- **RECONCILIATION_ANALYSIS.md** - Full architectural analysis
- **IMPLEMENTATION_GUIDE.md** - Step-by-step implementation
- **TESTING_GUIDE.md** - Comprehensive testing scenarios

## Quick Start

### Step 1: Apply Database Migration
```bash
cd finance-hub
npm run supabase:push
# Verify: psql -d postgres -c "SELECT table_name FROM information_schema.tables WHERE table_name IN ('duplicate_groups', 'duplicate_entries', 'reconciliation_audit')"
```

### Step 2: Test Matching Algorithm
```javascript
import { 
  findMatchingQuickTransactions, 
  determineReconciliationAction 
} from '../lib/transaction-matching.js';

const bankTransaction = {
  id: 'uuid',
  amount: 1000,
  transaction_date: '2026-12-23',
  description: 'UPI PAYMENT',
  direction: 'debit'
};

const quickTransactions = [
  {
    id: 'uuid',
    amount: 1000,
    transaction_date: '2026-12-23',
    note: 'Grocery',
    transaction_type: 'expense'
  }
];

const matches = findMatchingQuickTransactions(bankTransaction, quickTransactions);
// Returns: [{quick, score: 0.9, details, rule, confidence}]

const action = determineReconciliationAction(bankTransaction, matches);
// Returns: {action: 'auto_reconcile', confidence: 0.9, rule: 'rule_2_exact_match_all', ...}
```

### Step 3: Integrate with Import Workflow
**Location**: `src/services/transactions.js` - `importBankTransactions()` function

**Key additions**:
1. Import the matching functions
2. After upsert, fetch actual duplicate transactions
3. For each duplicate, search matching quick adds
4. Apply matching algorithm
5. Return `duplicatePairs` in result

**Code snippet**:
```javascript
// At end of importBankTransactions()
const duplicatePairs = [];
if (duplicateRecords.length > 0) {
  // Fetch DB records with IDs
  // Fetch unmatched quick transactions
  // Apply matching for each duplicate
  
  for (const dupBankTx of dbDuplicates) {
    const matches = findMatchingQuickTransactions(dupBankTx, unmatchedQuick);
    const action = determineReconciliationAction(dupBankTx, matches);
    duplicatePairs.push({
      bankTransaction: dupBankTx,
      matchingQuickTransactions: matches,
      recommendedAction: action
    });
  }
}

return {
  inserted,
  duplicates: records.length - inserted,
  duplicateTransactions: duplicateRecords,
  duplicatePairs // NEW
};
```

## Matching Rules Summary

| Rule | Condition | Action | Confidence |
|------|-----------|--------|------------|
| 1 | Bank reference + consistent details | Auto-reconcile | 0.95+ |
| 2 | Exact match (amount + date + type) | Auto-reconcile | 0.90+ |
| 3 | Unambiguous exact (single candidate) | Auto-reconcile | 0.85+ |
| 4 | Possible match (amount exact, ±2 days) | Review | 0.60-0.84 |
| 5 | Multiple candidates | Review | varies |
| 6 | No match found | No action | 0.00 |

## Scoring Breakdown

```
Total Score = 1.0 (maximum)

Amount Match (40%):
  - Exact match: 0.4
  - Mismatch: 0.0

Date Match (30%):
  - Exact (0 days): 0.3
  - 1 day variance: 0.2
  - 2 days variance: 0.1
  - >2 days: 0.0

Type/Direction (20%):
  - Match: 0.2
  - Mismatch: 0.0

Description Similarity (10%):
  - Text similarity × 0.1
  - No note: 0.05 (neutral)
```

## Database Schema Overview

### New Columns on Existing Tables

**bank_transactions**:
- `reconciliation_status` TEXT - pending | auto_matched | manual_matched | review_required | unmatched | duplicate
- `matched_quick_id` UUID - Links to matched quick transaction
- `match_confidence` NUMERIC(0-1) - Confidence score
- `match_rule` TEXT - Which rule was applied

**quick_transactions**:
- `reconciliation_status` TEXT - unmatched | auto_matched | manual_matched | review_required

### New Tables

**duplicate_groups**:
- Groups related duplicate entries for user resolution
- Fields: id, user_id, created_at, resolution_status, primary_source_type, primary_id, resolved_at

**duplicate_entries**:
- Individual entries in a duplicate group
- Fields: id, duplicate_group_id, bank_transaction_id, quick_transaction_id, source_type, is_primary, created_at

**reconciliation_audit**:
- Audit trail for all reconciliation operations
- Fields: id, user_id, action, bank_transaction_id, quick_transaction_id, duplicate_group_id, rule_applied, confidence, metadata, timestamp

## Critical Success Indicators

✅ **Accuracy**: Matches are correct >95% of the time
✅ **Performance**: Import 1000 transactions in <10 seconds
✅ **Data Integrity**: No duplicate counts in calculations
✅ **User Experience**: Clear duplicate resolution UI
✅ **Safety**: Reversible operations with full audit trail
✅ **Privacy**: RLS policies enforce user isolation

## Common Issues & Solutions

### Issue: Too Many False Positives
**Solution**: Increase confidence thresholds in `determineReconciliationAction()`

### Issue: Slow Matching Performance
**Solution**: Add indexes on (user_id, amount, transaction_date) in quick_transactions

### Issue: Missing Matches
**Solution**: Improve description normalization in `normalizeDescription()` function

### Issue: RLS Access Denied
**Solution**: Verify auth.uid() is set, check RLS policies on duplicate_groups/entries/audit

## Development Workflow

```bash
# 1. Make code changes
edit src/lib/transaction-matching.js

# 2. Run unit tests
npm test -- transaction-matching.test.js

# 3. Test locally
npm run dev
# Manual testing at http://localhost:5178/?page=expenses

# 4. Run integration tests
npm test -- import-workflow.test.js

# 5. Commit
git add .
git commit -m "feat: implement transaction reconciliation phase X"

# 6. Push
git push origin feature/reconciliation

# 7. Create PR for review
# PR should include:
# - Description of changes
# - Test results
# - Any DB migrations
# - Migration rollback plan
```

## Useful SQL Queries

```sql
-- View reconciliation status summary
SELECT 
  reconciliation_status,
  COUNT(*) as count
FROM bank_transactions
WHERE user_id = 'USER_ID'
GROUP BY reconciliation_status;

-- Find unmatched transactions
SELECT id, description, amount, transaction_date
FROM bank_transactions
WHERE user_id = 'USER_ID' 
  AND reconciliation_status IN ('pending', 'review_required')
ORDER BY transaction_date DESC;

-- View matching pairs
SELECT 
  b.id as bank_id,
  b.description,
  b.amount,
  q.id as quick_id,
  q.note,
  b.match_confidence
FROM bank_transactions b
LEFT JOIN quick_transactions q ON q.id = b.matched_quick_id
WHERE b.user_id = 'USER_ID'
  AND b.matched_quick_id IS NOT NULL
ORDER BY b.transaction_date DESC;

-- View duplicate groups waiting resolution
SELECT 
  dg.id,
  COUNT(de.id) as entries,
  dg.resolution_status,
  dg.created_at
FROM duplicate_groups dg
LEFT JOIN duplicate_entries de ON de.duplicate_group_id = dg.id
WHERE dg.user_id = 'USER_ID'
  AND dg.resolution_status = 'pending'
GROUP BY dg.id, dg.resolution_status, dg.created_at
ORDER BY dg.created_at DESC;

-- View reconciliation audit trail
SELECT 
  action,
  rule_applied,
  confidence,
  timestamp
FROM reconciliation_audit
WHERE user_id = 'USER_ID'
ORDER BY timestamp DESC
LIMIT 50;
```

## Migration & Rollback

### Forward Migration
```bash
# Apply all pending migrations
npm run supabase:push

# Verify tables created
supabase db pull

# Check in git
git diff supabase/migrations/
```

### Rollback (if needed)
```bash
# Rename the problematic migration file to prevent execution
mv supabase/migrations/20261215000000_transaction_reconciliation_foundation.sql \
   supabase/migrations/Z_20261215000000_transaction_reconciliation_foundation.sql

# Reset local database
supabase db reset

# Or reset production Supabase
# (requires running migrations in reverse order)
```

## Implementation Timeline

- **Week 1**: 
  - ✅ Database foundation (Phase 1)
  - ✅ Matching algorithm (Phase 2)
  
- **Week 2**:
  - Import workflow enhancement (Phase 3)
  - Duplicate pair UI
  - Resolution persistence

- **Week 3**:
  - Quick Add integration (Phase 4)
  - Duplicate warnings
  - Transaction display updates
  - Full test suite
  - Performance optimization

- **Week 4**:
  - User acceptance testing
  - Bug fixes
  - Documentation review
  - Production deployment

## Support & Questions

For questions about:
- **Matching logic**: See `src/lib/transaction-matching.js` comments and TESTING_GUIDE.md
- **Database schema**: See migration file and RECONCILIATION_ANALYSIS.md section 2
- **Implementation steps**: See IMPLEMENTATION_GUIDE.md
- **Testing scenarios**: See TESTING_GUIDE.md

## Key Contacts

- **Architecture**: Review RECONCILIATION_ANALYSIS.md
- **Code**: Check inline comments in transaction-matching.js
- **Database**: Check migration SQL file for constraints and policies
- **UI/UX**: IMPLEMENTATION_GUIDE.md section 2.3

---

**Version**: 1.0
**Last Updated**: 2026-12-23
**Status**: ✅ Ready for Phase 1 implementation
