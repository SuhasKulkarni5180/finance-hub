/**
 * Transaction Matching Algorithm
 * 
 * Implements deterministic rules for matching bank statement transactions
 * with Quick Add entries to prevent duplicate financial records.
 */

/**
 * Calculate number of days between two dates
 * @param {Date|string} date1 - First date
 * @param {Date|string} date2 - Second date
 * @returns {number} Number of days (absolute)
 */
function daysBetween(date1, date2) {
  const d1 = typeof date1 === 'string' ? new Date(date1) : date1;
  const d2 = typeof date2 === 'string' ? new Date(date2) : date2;
  const diffTime = Math.abs(d2 - d1);
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
}

/**
 * Calculate text similarity between two strings (Levenshtein distance)
 * @param {string} str1 - First string
 * @param {string} str2 - Second string
 * @returns {number} Similarity score 0-1
 */
function stringSimilarity(str1, str2) {
  if (!str1 || !str2) return 0;
  
  const s1 = str1.toLowerCase().trim();
  const s2 = str2.toLowerCase().trim();
  
  if (s1 === s2) return 1;
  
  const longer = s1.length > s2.length ? s1 : s2;
  const shorter = s1.length > s2.length ? s2 : s1;
  
  const editDistance = getLevenshteinDistance(longer, shorter);
  return (longer.length - editDistance) / longer.length;
}

/**
 * Calculate Levenshtein distance (minimum edits to transform one string to another)
 * @param {string} s1 - First string
 * @param {string} s2 - Second string
 * @returns {number} Edit distance
 */
function getLevenshteinDistance(s1, s2) {
  const costs = [];
  
  for (let i = 0; i <= s1.length; i++) {
    let lastValue = i;
    for (let j = 0; j <= s2.length; j++) {
      if (i === 0) {
        costs[j] = j;
      } else if (j > 0) {
        let newValue = costs[j - 1];
        if (s1.charAt(i - 1) !== s2.charAt(j - 1)) {
          newValue = Math.min(Math.min(newValue, lastValue), costs[j]) + 1;
        }
        costs[j - 1] = lastValue;
        lastValue = newValue;
      }
    }
    if (i > 0) costs[s2.length] = lastValue;
  }
  
  return costs[s2.length];
}

/**
 * Normalize merchant/description text for comparison
 * @param {string} text - Description text
 * @returns {string} Normalized text
 */
function normalizeDescription(text) {
  if (!text) return '';
  
  return text
    .toLowerCase()
    .trim()
    // Remove common prefixes/suffixes
    .replace(/^(upi|transfer|payment|debit|credit|inward|outward)\s+/i, '')
    .replace(/\s+(upi|transfer|payment|debit|credit|inward|outward)$/i, '')
    // Normalize whitespace
    .replace(/\s+/g, ' ')
    // Remove common special characters
    .replace(/[^a-z0-9\s]/g, '');
}

/**
 * Calculate match score between bank transaction and quick add
 * 
 * Scoring breakdown:
 * - Amount match: 40%
 * - Date match: 30%
 * - Type/Direction: 20%
 * - Description similarity: 10%
 * 
 * @param {Object} bankTx - Bank transaction
 * @param {Object} quickTx - Quick Add transaction
 * @returns {Object} {score, details}
 */
function calculateMatchScore(bankTx, quickTx) {
  const details = {
    amountScore: 0,
    dateScore: 0,
    typeScore: 0,
    descriptionScore: 0
  };
  
  // Amount match (40%) - must be exact
  if (bankTx.amount === quickTx.amount) {
    details.amountScore = 0.4;
  }
  
  // Date match (30%)
  const dateDiff = daysBetween(bankTx.transaction_date, quickTx.transaction_date);
  if (dateDiff === 0) {
    details.dateScore = 0.3; // exact match
  } else if (dateDiff === 1) {
    details.dateScore = 0.2; // one day variance (posting vs transaction date)
  } else if (dateDiff <= 2) {
    details.dateScore = 0.1; // two day variance
  }
  
  // Type/Direction match (20%)
  const expectedDirection = quickTx.transaction_type === 'income' ? 'credit' : 'debit';
  if (bankTx.direction === expectedDirection) {
    details.typeScore = 0.2;
  } else if (
    // Handle special case: credit card EMI shows as debit but is liability payment
    quickTx.transaction_type === 'liability' && 
    bankTx.direction === 'debit' &&
    bankTx.transaction_classification === 'emi'
  ) {
    details.typeScore = 0.2;
  }
  
  // Description similarity (10%)
  const bankDesc = normalizeDescription(bankTx.description);
  const quickDesc = normalizeDescription(quickTx.note || '');
  
  if (bankDesc && quickDesc) {
    const similarity = stringSimilarity(bankDesc, quickDesc);
    details.descriptionScore = similarity * 0.1;
  } else if (!quickDesc) {
    // No quick note provided, can't score negatively
    details.descriptionScore = 0.05; // neutral score
  }
  
  const score = 
    details.amountScore + 
    details.dateScore + 
    details.typeScore + 
    details.descriptionScore;
  
  return { score, details };
}

/**
 * Find matching Quick Add transactions for a bank transaction
 * 
 * @param {Object} bankTx - Bank transaction from statement
 * @param {Array<Object>} unmatchedQuickTxs - Array of unmatched quick transactions
 * @returns {Array<Object>} Array of {quick, score, rule, confidence} sorted by score DESC
 */
export function findMatchingQuickTransactions(bankTx, unmatchedQuickTxs) {
  if (!Array.isArray(unmatchedQuickTxs) || unmatchedQuickTxs.length === 0) {
    return [];
  }
  
  const candidates = unmatchedQuickTxs
    .map((quick) => {
      const { score, details } = calculateMatchScore(bankTx, quick);
      return {
        quick,
        score,
        details,
        rule: null,
        confidence: null
      };
    })
    .filter((m) => m.score > 0) // at least some match
    .sort((a, b) => b.score - a.score);
  
  // Classify matches into rules
  return candidates.map((match) => {
    const { score, details } = match;
    
    if (score >= 0.9 && details.amountScore >= 0.4 && details.dateScore >= 0.3) {
      // Rule 2: Exact match all fields
      match.rule = 'exact_match_all';
      match.confidence = 0.9;
    } else if (score >= 0.85 && details.amountScore >= 0.4 && details.dateScore >= 0.2) {
      // Rule 3: Unambiguous exact match
      match.rule = 'unambiguous_exact';
      match.confidence = 0.85;
    } else if (score >= 0.6 && details.amountScore >= 0.4 && details.dateScore >= 0.1) {
      // Rule 4: Possible match (amount exact, date close, possible merchant)
      match.rule = 'possible_match';
      match.confidence = 0.6 + (0.2 * details.descriptionScore / 0.1); // boost by description match
    } else if (score > 0.5) {
      // Weak candidate
      match.rule = 'weak_candidate';
      match.confidence = score;
    } else {
      match.rule = 'no_match';
      match.confidence = 0;
    }
    
    return match;
  });
}

/**
 * Determine reconciliation recommendation based on matches
 * 
 * @param {Object} bankTx - Bank transaction
 * @param {Array<Object>} matches - Array of matches from findMatchingQuickTransactions
 * @returns {Object} {action, confidence, rule, recommended_quick_id}
 */
export function determineReconciliationAction(bankTx, matches) {
  if (!matches || matches.length === 0) {
    return {
      action: 'no_match',
      confidence: 0,
      rule: 'rule_5_no_match',
      message: 'No matching Quick Add found'
    };
  }
  
  const topMatch = matches[0];
  
  // Rule 1: Strong identifier match
  if (bankTx.reference && topMatch.score >= 0.95) {
    return {
      action: 'auto_reconcile',
      confidence: 0.95,
      rule: 'rule_1_strong_identifier',
      recommended_quick_id: topMatch.quick.id,
      message: 'Strong match based on transaction reference'
    };
  }
  
  // Rule 2: Exact match all fields (but only if unambiguous)
  if (matches.length === 1 && topMatch.rule === 'exact_match_all') {
    return {
      action: 'auto_reconcile',
      confidence: topMatch.confidence,
      rule: 'rule_2_exact_match_all',
      recommended_quick_id: topMatch.quick.id,
      message: 'Exact match on amount, date, and type'
    };
  }
  
  // Rule 3: Unambiguous exact match
  if (matches.length === 1 && topMatch.rule === 'unambiguous_exact') {
    return {
      action: 'auto_reconcile',
      confidence: topMatch.confidence,
      rule: 'rule_3_unambiguous_exact',
      recommended_quick_id: topMatch.quick.id,
      message: 'Unambiguous match - only one candidate'
    };
  }
  
  // Rule 4: Possible match (but needs review if multiple candidates)
  if (matches.length === 1 && topMatch.rule === 'possible_match' && topMatch.confidence >= 0.75) {
    return {
      action: 'auto_reconcile',
      confidence: topMatch.confidence,
      rule: 'rule_4_possible_single',
      recommended_quick_id: topMatch.quick.id,
      message: 'Likely match - within posting date variance'
    };
  }
  
  // Rule 4: Possible match with high confidence but multiple candidates
  if (matches.length > 1 && topMatch.confidence >= 0.8) {
    return {
      action: 'review_required',
      confidence: topMatch.confidence,
      rule: 'rule_4_multiple_candidates_high_confidence',
      candidate_quick_ids: matches.slice(0, 3).map((m) => ({
        id: m.quick.id,
        confidence: m.confidence,
        date: m.quick.transaction_date,
        amount: m.quick.amount,
        note: m.quick.note
      })),
      message: `Multiple possible matches found (confidence: ${(topMatch.confidence * 100).toFixed(0)}%)`
    };
  }
  
  // Rule 5: Multiple possible matches (low confidence)
  if (matches.length > 1) {
    return {
      action: 'review_required',
      confidence: topMatch.confidence,
      rule: 'rule_5_multiple_matches',
      candidate_quick_ids: matches.slice(0, 3).map((m) => ({
        id: m.quick.id,
        confidence: m.confidence,
        date: m.quick.transaction_date,
        amount: m.quick.amount,
        note: m.quick.note
      })),
      message: 'Multiple possible matches - please review'
    };
  }
  
  // Single weak match - review required
  if (topMatch.confidence >= 0.6) {
    return {
      action: 'review_required',
      confidence: topMatch.confidence,
      rule: 'rule_4_single_possible_match',
      recommended_quick_id: topMatch.quick.id,
      message: 'Possible match within tolerance - please confirm'
    };
  }
  
  // No good matches
  return {
    action: 'no_match',
    confidence: 0,
    rule: 'rule_5_no_match',
    message: 'No credible Quick Add match found'
  };
}

/**
 * Validate that a quick add and bank transaction are compatible for linking
 * This is the same validation as in link_quick_statement() database function
 * 
 * @param {Object} bankTx - Bank transaction
 * @param {Object} quickTx - Quick Add transaction
 * @returns {Object} {valid, errors}
 */
export function validateQuickBankMatch(bankTx, quickTx) {
  const errors = [];
  
  // Amount must match exactly
  if (bankTx.amount !== quickTx.amount) {
    errors.push('Amount mismatch');
  }
  
  // Date must match exactly
  if (bankTx.transaction_date !== quickTx.transaction_date) {
    errors.push('Transaction date mismatch');
  }
  
  // Direction must correspond to type
  const expectedDirection = quickTx.transaction_type === 'income' ? 'credit' : 'debit';
  if (bankTx.direction !== expectedDirection) {
    errors.push('Transaction direction mismatch');
  }
  
  // Classification must match type
  const expectedClassification = quickTx.transaction_type === 'liability' 
    ? 'emi' 
    : quickTx.transaction_type;
  
  if (bankTx.transaction_classification !== expectedClassification) {
    errors.push('Transaction classification mismatch');
  }
  
  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Calculate if two transactions form a potential duplicate group
 * 
 * @param {Object} tx1 - First transaction (bank or quick)
 * @param {Object} tx2 - Second transaction (bank or quick)
 * @param {string} source1 - Source of tx1: 'bank' or 'quick'
 * @param {string} source2 - Source of tx2: 'bank' or 'quick'
 * @returns {boolean} Whether they should be in a duplicate group
 */
export function shouldGroupAsDuplicate(tx1, tx2, source1, source2) {
  // Can't have duplicate of same type
  if (source1 === source2) return false;
  
  // Amount must match exactly
  if (tx1.amount !== tx2.amount) return false;
  
  // Date must match or be within 2 days
  const dateDiff = daysBetween(tx1.transaction_date, tx2.transaction_date);
  if (dateDiff > 2) return false;
  
  // Direction/type must match
  const tx1Dir = tx1.direction || (tx1.transaction_type === 'income' ? 'credit' : 'debit');
  const tx2Dir = tx2.direction || (tx2.transaction_type === 'income' ? 'credit' : 'debit');
  if (tx1Dir !== tx2Dir) return false;
  
  return true;
}

export {
  daysBetween,
  stringSimilarity,
  normalizeDescription,
  calculateMatchScore
};
