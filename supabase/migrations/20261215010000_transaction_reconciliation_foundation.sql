-- Transaction Reconciliation Foundation Migration
-- Adds schema for tracking duplicate detection, matching, and reconciliation workflows

-- Add reconciliation status to bank transactions
ALTER TABLE public.bank_transactions
  ADD COLUMN reconciliation_status TEXT DEFAULT 'pending' CHECK (
    reconciliation_status IN (
      'pending',         -- Waiting for reconciliation
      'auto_matched',    -- Automatically matched with Quick Add
      'manual_matched',  -- User manually matched with Quick Add
      'review_required', -- Needs user review (multiple candidates or uncertain match)
      'unmatched',       -- No matching Quick Add found
      'duplicate'        -- Duplicate of another bank transaction
    )
  ),
  ADD COLUMN matched_quick_id UUID UNIQUE,
  ADD COLUMN match_confidence NUMERIC CHECK (match_confidence >= 0 AND match_confidence <= 1),
  ADD COLUMN match_rule TEXT;

-- Foreign key for matched_quick_id (simple foreign key without composite)
ALTER TABLE public.bank_transactions
  ADD CONSTRAINT bank_transactions_matched_quick_fkey
    FOREIGN KEY (matched_quick_id)
    REFERENCES public.quick_transactions (id)
    ON DELETE SET NULL;

-- Add reconciliation status to quick transactions
ALTER TABLE public.quick_transactions
  ADD COLUMN reconciliation_status TEXT DEFAULT 'unmatched' CHECK (
    reconciliation_status IN (
      'unmatched',       -- No matching bank transaction linked
      'auto_matched',    -- Automatically matched during import
      'manual_matched',  -- User manually linked to bank transaction
      'review_required'  -- Needs user review
    )
  );

-- Create duplicate groups table (groups related duplicate entries)
CREATE TABLE public.duplicate_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolution_status TEXT NOT NULL DEFAULT 'pending' CHECK (
    resolution_status IN ('pending', 'resolved', 'split')
  ),
  primary_source_type TEXT CHECK (primary_source_type IS NULL OR primary_source_type IN ('bank', 'quick')),
  primary_id UUID,
  resolved_at TIMESTAMPTZ
);

CREATE INDEX duplicate_groups_user_created_idx ON public.duplicate_groups (user_id, created_at DESC);
CREATE INDEX duplicate_groups_resolution_idx ON public.duplicate_groups (user_id, resolution_status);

-- Create duplicate entries table (tracks entries in a duplicate group)
CREATE TABLE public.duplicate_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  duplicate_group_id UUID NOT NULL REFERENCES public.duplicate_groups (id) ON DELETE CASCADE,
  bank_transaction_id UUID REFERENCES public.bank_transactions (id) ON DELETE CASCADE,
  quick_transaction_id UUID REFERENCES public.quick_transactions (id) ON DELETE CASCADE,
  source_type TEXT NOT NULL CHECK (source_type IN ('bank', 'quick')),
  is_primary BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (source_type = 'bank' AND bank_transaction_id IS NOT NULL AND quick_transaction_id IS NULL)
    OR (source_type = 'quick' AND quick_transaction_id IS NOT NULL AND bank_transaction_id IS NULL)
  )
);

CREATE INDEX duplicate_entries_group_idx ON public.duplicate_entries (duplicate_group_id);
CREATE INDEX duplicate_entries_bank_idx ON public.duplicate_entries (bank_transaction_id);
CREATE INDEX duplicate_entries_quick_idx ON public.duplicate_entries (quick_transaction_id);

-- Create reconciliation audit trail table
CREATE TABLE public.reconciliation_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK (
    action IN (
      'auto_match',          -- Automatic matching during import
      'manual_match',        -- User manually matched
      'unlink',              -- User unlinked entries
      'duplicate_resolved',  -- User resolved duplicate group
      'duplicate_rejected',  -- User rejected suggested duplicate
      'match_confidence_updated'
    )
  ),
  bank_transaction_id UUID REFERENCES public.bank_transactions (id) ON DELETE SET NULL,
  quick_transaction_id UUID REFERENCES public.quick_transactions (id) ON DELETE SET NULL,
  duplicate_group_id UUID REFERENCES public.duplicate_groups (id) ON DELETE SET NULL,
  rule_applied TEXT,
  confidence NUMERIC CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  metadata JSONB,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX reconciliation_audit_user_timestamp_idx 
  ON public.reconciliation_audit (user_id, timestamp DESC);
CREATE INDEX reconciliation_audit_action_idx ON public.reconciliation_audit (action);
CREATE INDEX reconciliation_audit_bank_idx ON public.reconciliation_audit (bank_transaction_id);
CREATE INDEX reconciliation_audit_quick_idx ON public.reconciliation_audit (quick_transaction_id);

-- Enable RLS on new tables
ALTER TABLE public.duplicate_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.duplicate_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reconciliation_audit ENABLE ROW LEVEL SECURITY;

-- RLS policies for duplicate_groups
CREATE POLICY "Users can view their own duplicate groups"
  ON public.duplicate_groups FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can update their own duplicate groups"
  ON public.duplicate_groups FOR UPDATE
  TO authenticated
  USING (user_id = (SELECT auth.uid()))
  WITH CHECK (user_id = (SELECT auth.uid()));

-- RLS policies for duplicate_entries
CREATE POLICY "Users can view their own duplicate entries"
  ON public.duplicate_entries FOR SELECT
  TO authenticated
  USING (
    duplicate_group_id IN (
      SELECT id FROM public.duplicate_groups
      WHERE user_id = (SELECT auth.uid())
    )
  );

-- RLS policies for reconciliation_audit
CREATE POLICY "Users can view their own audit trail"
  ON public.reconciliation_audit FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- Grant permissions
REVOKE ALL ON public.duplicate_groups FROM anon, public;
REVOKE ALL ON public.duplicate_entries FROM anon, public;
REVOKE ALL ON public.reconciliation_audit FROM anon, public;

GRANT SELECT, INSERT, UPDATE ON public.duplicate_groups TO authenticated;
GRANT SELECT, INSERT ON public.duplicate_entries TO authenticated;
GRANT SELECT, INSERT ON public.reconciliation_audit TO authenticated;

-- Add helpful comment to explain reconciliation_status field
COMMENT ON COLUMN public.bank_transactions.reconciliation_status IS
  'Tracks whether this bank transaction has been reconciled with Quick Add or needs review. Values: pending (needs review), auto_matched (auto-matched with Quick Add), manual_matched (user-matched), review_required (uncertain match), unmatched (no match found), duplicate (duplicate of another transaction)';

COMMENT ON COLUMN public.bank_transactions.matched_quick_id IS
  'ID of the Quick Add transaction this bank transaction is matched with, if any. NULL if unmatched.';

COMMENT ON COLUMN public.bank_transactions.match_confidence IS
  'Confidence score (0-1) of the match between this bank transaction and its matched Quick Add. NULL if unmatched.';

COMMENT ON COLUMN public.bank_transactions.match_rule IS
  'The matching rule that was applied for reconciliation. Examples: exact_match_all, strong_identifier, possible_match, etc.';

COMMENT ON TABLE public.duplicate_groups IS
  'Groups related duplicate entries (bank transaction + quick add) that need resolution by the user.';

COMMENT ON TABLE public.duplicate_entries IS
  'Individual entries within a duplicate group. Each group contains entries from different sources (bank or quick add).';

COMMENT ON TABLE public.reconciliation_audit IS
  'Audit trail for all reconciliation operations, including auto-matches, manual links, and resolutions.';
