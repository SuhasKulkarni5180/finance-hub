# Transaction Reconciliation - Implementation Guide

## Overview

This guide provides step-by-step instructions for implementing the transaction reconciliation system in Finance Hub.

## Phase 1: Database Foundation ✅ COMPLETE

### What Was Done
1. Created migration: `20261215000000_transaction_reconciliation_foundation.sql`
2. Added reconciliation columns to existing tables
3. Created new tables: `duplicate_groups`, `duplicate_entries`, `reconciliation_audit`
4. Implemented RLS policies for all tables
5. Created necessary indexes for performance

### How to Apply
```bash
npm run supabase:push
```

### Verification
```sql
-- Check new columns exist
SELECT column_name FROM information_schema.columns 
WHERE table_name = 'bank_transactions' AND column_name LIKE '%reconciliation%';

-- Should return: reconciliation_status, matched_quick_id, match_confidence, match_rule

-- Check new tables exist
SELECT table_name FROM information_schema.tables 
WHERE table_schema = 'public' AND table_name IN (
  'duplicate_groups', 'duplicate_entries', 'reconciliation_audit'
);

-- Should return all three tables
```

## Phase 2: Matching Algorithm ✅ COMPLETE

### What Was Done
1. Created `src/lib/transaction-matching.js` with:
   - **findMatchingQuickTransactions()**: Main matching algorithm
   - **determineReconciliationAction()**: Recommendation engine
   - **calculateMatchScore()**: Scoring function (0-1)
   - **validateQuickBankMatch()**: Validation logic
   - **shouldGroupAsDuplicate()**: Duplicate detection
   - Helper functions for text similarity and date comparison

### Key Functions

#### `findMatchingQuickTransactions(bankTx, unmatchedQuickTxs)`
```javascript
import { findMatchingQuickTransactions } from '../lib/transaction-matching.js';

const bankTransaction = {
  id: 'uuid',
  amount: 1000,
  transaction_date: '2026-12-23',
  description: 'UPI PAYMENT',
  direction: 'debit',
  reference: 'UPI123456'
};

const quickTransactions = [
  {
    id: 'uuid',
    amount: 1000,
    transaction_date: '2026-12-23',
    note: 'Grocery shopping',
    transaction_type: 'expense'
  }
];

const matches = findMatchingQuickTransactions(bankTransaction, quickTransactions);
// Returns: [{quick, score, details, rule, confidence}, ...]
// Sorted by score (highest first)
```

#### `determineReconciliationAction(bankTx, matches)`
```javascript
import { determineReconciliationAction } from '../lib/transaction-matching.js';

const action = determineReconciliationAction(bankTransaction, matches);
// Returns: {
//   action: 'auto_reconcile' | 'review_required' | 'no_match',
//   confidence: 0.95,
//   rule: 'rule_2_exact_match_all',
//   recommended_quick_id: 'uuid',
//   message: 'Exact match on amount, date, and type'
// }
```

### Rules Implemented
1. **Rule 1**: Strong identifier match (bank reference + consistent details) → Auto-reconcile (0.95 confidence)
2. **Rule 2**: Exact match all fields (amount + date + type) → Auto-reconcile (0.9+ confidence)
3. **Rule 3**: Unambiguous exact match (single candidate) → Auto-reconcile (0.85+ confidence)
4. **Rule 4**: Possible match (amount exact, date ±2 days) → Review required (0.6-0.84 confidence)
5. **Rule 5**: Multiple candidates or no match → Review required or No match

## Phase 3: Import Workflow Enhancement (NEXT)

### What Needs to Be Done

#### 3.1 Modify `importBankTransactions()` Service
**File**: `src/services/transactions.js`

**Changes**:
1. After deduplication, fetch actual duplicate transactions from DB with their IDs
2. For each duplicate, search matching quick transactions
3. Apply matching algorithm to find candidates
4. Classify matches by rule (auto, review, no-match)
5. Return detailed duplicate pairs

**Code Template**:
```javascript
export async function importBankTransactions({ accountId, accountLabel, transactions, expectedUserId = null }) {
  // ... existing validation ...
  
  // After upsert, get actual duplicate transactions
  const duplicateRecords = records.filter((record) => !insertedKeys.has(record.dedupe_key));
  
  if (duplicateRecords.length > 0) {
    // Fetch the actual DB records with IDs
    const { data: dbDuplicates } = await client
      .from("bank_transactions")
      .select("id, dedupe_key, amount, transaction_date, description, direction, reference")
      .eq("user_id", ownerId)
      .in("dedupe_key", duplicateRecords.map((r) => r.dedupe_key));
    
    // Fetch unmatched quick transactions
    const { data: unmatchedQuick } = await client
      .from("quick_transactions")
      .select("*")
      .eq("user_id", ownerId)
      .is("statement_transaction_id", null);
    
    // Apply matching algorithm
    const duplicatePairs = [];
    for (const dupBankTx of dbDuplicates) {
      const matches = findMatchingQuickTransactions(dupBankTx, unmatchedQuick || []);
      const action = determineReconciliationAction(dupBankTx, matches);
      
      duplicatePairs.push({
        bankTransaction: dupBankTx,
        matchingQuickTransactions: matches,
        recommendedAction: action
      });
    }
    
    return {
      inserted,
      duplicates: records.length - inserted,
      duplicateTransactions: duplicateRecords,
      duplicatePairs // NEW
    };
  }
  
  return {
    inserted,
    duplicates: 0,
    duplicateTransactions: [],
    duplicatePairs: []
  };
}
```

#### 3.2 Update Import Result UI
**File**: `src/modules/transactions.js`

**Function**: `renderStatementImportResult()`

**Changes**:
1. Show duplicate pairs side-by-side
2. Display bank statement entry on left
3. Display matched quick add entry(ies) on right
4. Add radio buttons to select which is primary
5. Display match confidence score
6. Show matching rule applied

**Code Template**:
```javascript
export function renderStatementImportResult({ 
  scanned, inserted, duplicates, 
  duplicateTransactions = [], 
  duplicatePairs = [], 
  reviewQuickMatches = false 
}) {
  if (!duplicatePairs || duplicatePairs.length === 0) {
    // Existing behavior for simple duplicates
    // ...
  }
  
  const pairsHtml = duplicatePairs.map((pair, idx) => {
    const bankTx = pair.bankTransaction;
    const topMatch = pair.matchingQuickTransactions?.[0];
    const confidence = topMatch ? Math.round(topMatch.confidence * 100) : 0;
    
    return `
      <div class="duplicate-pair" data-pair-id="${idx}">
        <div class="pair-header">
          <h4>${bankTx.description}</h4>
          <span class="confidence-badge">${confidence}% Match</span>
        </div>
        
        <div class="pair-entries">
          <div class="entry bank-entry">
            <div class="entry-header">Bank Statement</div>
            <p><strong>Date:</strong> ${bankTx.transaction_date}</p>
            <p><strong>Amount:</strong> ${bankTx.direction === 'credit' ? '+' : '−'}${formatMoney(bankTx.amount)}</p>
            <p><strong>Description:</strong> ${escapeHtml(bankTx.description)}</p>
            <label>
              <input type="radio" name="pair-${idx}-source" value="bank" class="pair-selector" checked />
              Keep this entry
            </label>
          </div>
          
          ${topMatch ? `
            <div class="entry quick-entry">
              <div class="entry-header">Quick Add</div>
              <p><strong>Date:</strong> ${topMatch.quick.transaction_date}</p>
              <p><strong>Amount:</strong> ${formatMoney(topMatch.quick.amount)}</p>
              <p><strong>Note:</strong> ${escapeHtml(topMatch.quick.note || '(no note)')}</p>
              <label>
                <input type="radio" name="pair-${idx}-source" value="quick" class="pair-selector" data-quick-id="${topMatch.quick.id}" />
                Keep this entry
              </label>
            </div>
          ` : '<div class="entry no-match">No matching Quick Add found</div>'}
        </div>
      </div>
    `;
  }).join('');
  
  return `<div class="statement-preview-form">
    <div class="statement-preview-header">
      <div>
        <p class="eyebrow">Import complete</p>
        <h2>${duplicates > 0 ? "Review duplicates" : "Statement imported"}</h2>
      </div>
      <button class="goal-wizard-close" type="button" aria-label="Close import report" data-statement-action="close">×</button>
    </div>
    
    <p class="statement-preview-meta">Scanned ${scanned}; added ${inserted}; found ${duplicates} duplicate(s).</p>
    
    ${duplicates > 0 ? `
      <div class="duplicate-pairs-section">
        <h3>Duplicate Transactions</h3>
        <p class="section-info">Select which entry to keep as the primary record. The unselected duplicate will be marked for review.</p>
        ${pairsHtml}
      </div>
    ` : ''}
    
    <div class="statement-preview-footer">
      <button class="primary-button" type="button" data-statement-action="${duplicates > 0 ? 'confirm-duplicate-resolution' : 'close'}">
        ${duplicates > 0 ? 'Confirm Resolution' : 'Done'}
      </button>
    </div>
  </div>`;
}
```

#### 3.3 Add Duplicate Resolution Handler
**File**: `src/routes/transactions.js`

**New Event Handler**:
```javascript
// In the click event listener
if (event.target.closest('[data-statement-action="confirm-duplicate-resolution"]')) {
  const dialog = event.target.closest("dialog");
  const resolutions = new Map();
  
  // Collect user selections
  document.querySelectorAll('.pair-selector:checked').forEach((radio) => {
    const pairId = radio.name.match(/pair-(\d+)/)[1];
    resolutions.set(pairId, {
      selectedSource: radio.value,
      selectedQuickId: radio.dataset.quickId || null
    });
  });
  
  // Store resolutions for later processing
  dialog.dataset.duplicateResolutions = JSON.stringify(Array.from(resolutions.entries()));
  dialog.close();
  
  // Persist resolutions to database
  void persistDuplicateResolutions(resolutions, pendingImport);
}
```

## Phase 4: Quick Add Integration (LATER)

### What Needs to Be Done

#### 4.1 Duplicate Warning on Quick Add
**File**: `src/routes/transactions.js`

**Changes**:
1. When user submits Quick Add form
2. Search for matching bank transactions
3. If matches found with confidence > 0.75, show warning
4. Offer option to link immediately

#### 4.2 Transaction Display Updates
**File**: `src/modules/transactions.js`

**Changes**:
1. Show reconciliation status as badge
2. For auto-matched: green "Matched" badge
3. For review-required: yellow "Review needed" badge
4. For duplicates: red "Duplicate" badge
5. Click to show linked entry details

## Testing Checklist

### Unit Tests
- [ ] `calculateMatchScore()` with various date/amount/type combinations
- [ ] `stringSimilarity()` with merchant names
- [ ] `determineReconciliationAction()` for each rule
- [ ] `validateQuickBankMatch()` with valid/invalid inputs

### Integration Tests
- [ ] Import PDF → Detect duplicate → Show pairs → Resolve
- [ ] Quick Add → Check for bank matches → Show warning
- [ ] Link Quick Add to bank transaction
- [ ] Unlink previously linked transactions
- [ ] Re-import same PDF → Correctly detect as duplicate

### Manual Testing
- [ ] Upload statement with new transactions ✅
- [ ] Upload same statement again ✅
- [ ] Add quick add, then upload matching statement
- [ ] Add quick add after uploading matching statement
- [ ] Multiple identical transactions in statement
- [ ] Partial date variance
- [ ] Different merchants, same amount

## Database Queries for Verification

```sql
-- View reconciliation status of all transactions
SELECT 
  user_id,
  COUNT(*) as total,
  COUNT(CASE WHEN reconciliation_status = 'auto_matched' THEN 1 END) as auto_matched,
  COUNT(CASE WHEN reconciliation_status = 'manual_matched' THEN 1 END) as manual_matched,
  COUNT(CASE WHEN reconciliation_status = 'review_required' THEN 1 END) as review_required,
  COUNT(CASE WHEN reconciliation_status = 'duplicate' THEN 1 END) as duplicates
FROM bank_transactions
GROUP BY user_id;

-- View duplicate groups waiting for resolution
SELECT 
  dg.id,
  dg.user_id,
  COUNT(de.id) as entries,
  dg.resolution_status,
  dg.created_at
FROM duplicate_groups dg
LEFT JOIN duplicate_entries de ON de.duplicate_group_id = dg.id
WHERE dg.resolution_status = 'pending'
GROUP BY dg.id, dg.user_id, dg.resolution_status, dg.created_at
ORDER BY dg.created_at DESC;

-- View reconciliation audit trail
SELECT 
  action,
  COUNT(*) as count,
  MAX(timestamp) as last_at
FROM reconciliation_audit
WHERE timestamp > NOW() - INTERVAL '7 days'
GROUP BY action
ORDER BY last_at DESC;
```

## Rollback Plan

If issues arise:

1. **Stop deployments**: Don't promote to production
2. **Revert migration**: 
   ```bash
   # In supabase/migrations, rename the new migration to start with a Z
   # This prevents it from running on next deployment
   mv 20261215000000_transaction_reconciliation_foundation.sql \
      Z_20261215000000_transaction_reconciliation_foundation.sql
   npm run supabase:reset
   ```
3. **Code rollback**: Git revert the matching algorithm and UI changes

## Success Indicators

✅ All new tables created successfully
✅ RLS policies working (can't access other users' data)
✅ Matching algorithm produces sensible results
✅ Import workflow shows duplicate pairs
✅ Users can select primary entry
✅ Duplicates marked in database
✅ No duplicate counts in financial calculations
✅ All test scenarios pass
✅ No performance degradation

## Next Steps

1. Apply Phase 1 database migration
2. Test matching algorithm with sample data
3. Implement Phase 3 import workflow
4. Add Phase 4 quick add integration
5. Run full test suite
6. Deploy to staging
7. User acceptance testing
8. Deploy to production
