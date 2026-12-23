create or replace function public.guard_credit_bill_split()
returns trigger language plpgsql set search_path = '' as $$
declare
  parent public.bank_transactions%rowtype;
begin
  if tg_op = 'UPDATE' and old.split_parent_id is distinct from new.split_parent_id then
    raise exception 'A split allocation cannot be moved to another payment.';
  end if;
  if new.split_parent_id is not null then
    select * into parent from public.bank_transactions
      where user_id = new.user_id and id = new.split_parent_id for update;
    if not found or parent.split_parent_id is not null or parent.direction <> 'debit'
      or parent.category is distinct from 'ignore'
      or parent.transaction_classification not in ('irrelevant', 'expense')
      or not public.is_credit_bill_description(parent.description)
      or new.direction <> 'debit' or new.transaction_date <> parent.transaction_date
      or (new.category = 'ignore' and new.transaction_classification is distinct from 'irrelevant')
      or new.transaction_classification not in ('expense', 'emi', 'investment', 'protection', 'irrelevant')
      or new.account_label <> parent.account_label
      or new.financial_account_id is distinct from parent.financial_account_id
      or exists (select 1 from public.quick_transactions quick
        where quick.user_id = parent.user_id and quick.statement_transaction_id = parent.id) then
      raise exception 'Split allocations must belong to an ignored credit-card bill payment.';
    end if;
  elsif tg_op = 'UPDATE' and exists (
    select 1 from public.bank_transactions child
    where child.user_id = old.user_id and child.split_parent_id = old.id
  ) and (new.amount is distinct from old.amount or new.transaction_date is distinct from old.transaction_date
    or new.account_label is distinct from old.account_label
    or new.financial_account_id is distinct from old.financial_account_id
    or new.description is distinct from old.description or new.direction is distinct from old.direction
    or new.category is distinct from old.category
    or (new.transaction_classification is distinct from old.transaction_classification
      and not (old.transaction_classification = 'expense' and old.category = 'ignore'
        and new.transaction_classification = 'irrelevant' and new.category = 'ignore'))) then
    raise exception 'Edit or remove the bill split before changing its original transaction.';
  end if;
  return new;
end;
$$;

create or replace function public.save_credit_bill_split(p_transaction_id uuid, p_allocations jsonb)
returns void language plpgsql set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  parent public.bank_transactions%rowtype;
  part jsonb;
  part_kind text;
  part_target text;
  part_amount numeric;
  total numeric := 0;
  liability_targets uuid[] := '{}';
  kept_ids uuid[] := '{}';
  kept_positions integer[] := '{}';
  candidate_id uuid;
  item_position integer;
  reversal record;
  available numeric;
begin
  if owner_id is null then raise exception 'Authentication is required.'; end if;
  select * into parent from public.bank_transactions
    where user_id = owner_id and id = p_transaction_id for update;
  if not found or parent.split_parent_id is not null or parent.direction <> 'debit'
    or parent.category is distinct from 'ignore'
    or parent.transaction_classification not in ('irrelevant', 'expense')
    or not public.is_credit_bill_description(parent.description) then
    raise exception 'Choose an ignored credit-card bill payment.';
  end if;
  if exists (select 1 from public.quick_transactions
    where user_id = owner_id and statement_transaction_id = parent.id) then
    raise exception 'Unlink the Quick Add match before splitting this payment.';
  end if;
  if jsonb_typeof(p_allocations) is distinct from 'array' then
    raise exception 'Enter at least one split allocation.';
  end if;
  if jsonb_array_length(p_allocations) > 50 then
    raise exception 'Enter no more than 50 split allocations.';
  end if;
  for part in select value from jsonb_array_elements(p_allocations) loop
    part_kind := part->>'kind';
    part_target := part->>'target';
    if jsonb_typeof(part) <> 'object' or coalesce(part->>'amount', '') !~ '^[0-9]+(\.[0-9]{1,2})?$'
      or coalesce(part_target, '') = '' then
      raise exception 'Enter a valid amount and category for every allocation.';
    end if;
    part_amount := (part->>'amount')::numeric;
    if part_amount <= 0 then
      raise exception 'Each allocation must be positive.';
    end if;
    if part_kind = 'expense' then
      if part_target not in ('rent', 'groceries', 'personal_expenses', 'fuel', 'car_maintenance',
        'entertainment', 'eating_out', 'trips') then
        raise exception 'Choose a valid expense category.';
      end if;
    elsif part_kind = 'irrelevant' then
      if part_target <> 'ignore' then
        raise exception 'Choose a valid irrelevant allocation.';
      end if;
    elsif part_kind = 'protection' then
      if part_target not in ('health_insurance', 'term_insurance', 'life_insurance',
        'corporate_health_insurance', 'car_insurance', 'bike_insurance') then
        raise exception 'Choose a valid protection category.';
      end if;
    elsif part_kind in ('emi', 'investment_account', 'investment_holding', 'investment_retirement') then
      if part_target !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
        raise exception 'Choose a valid linked liability or investment.';
      end if;
      if part_kind = 'emi' then
        if part_target::uuid = any(liability_targets) then
          raise exception 'Combine allocations for the same liability into one EMI.';
        end if;
        liability_targets := array_append(liability_targets, part_target::uuid);
      end if;
    else
      raise exception 'Choose a valid allocation type.';
    end if;
    total := total + part_amount;
  end loop;
  if jsonb_array_length(p_allocations) > 0 and total < parent.amount and trunc(total) < round(parent.amount) then
    raise exception 'Split allocations must reach the displayed payment amount in whole rupees.';
  end if;
  for part, item_position in select value, ordinality::integer from jsonb_array_elements(p_allocations) with ordinality loop
    part_kind := part->>'kind';
    part_target := part->>'target';
    select id into candidate_id from public.bank_transactions child
      where child.user_id = owner_id and child.split_parent_id = parent.id
        and not (child.id = any(kept_ids)) and child.amount = (part->>'amount')::numeric
        and child.transaction_classification = case when part_kind like 'investment_%' then 'investment' else part_kind end
        and coalesce(child.category, child.protection_category, child.liability_id::text,
          child.investment_account_id::text, child.investment_holding_id::text,
          child.investment_retirement_account_id::text) = part_target
      order by child.id limit 1;
    if found then
      kept_ids := array_append(kept_ids, candidate_id);
      kept_positions := array_append(kept_positions, item_position);
    end if;
  end loop;
  for reversal in select investment_account_id as id, sum(amount) as amount from public.bank_transactions
    where user_id = owner_id and split_parent_id = parent.id and not (id = any(kept_ids))
      and investment_account_id is not null group by investment_account_id order by investment_account_id loop
    select balance into available from public.financial_accounts where user_id = owner_id and id = reversal.id for update;
    if not found or available < reversal.amount then
      raise exception 'Cannot reverse an investment allocation because its account balance is too low. Review the account first.';
    end if;
  end loop;
  for reversal in select investment_retirement_account_id as id, sum(amount) as amount from public.bank_transactions
    where user_id = owner_id and split_parent_id = parent.id and not (id = any(kept_ids))
      and investment_retirement_account_id is not null group by investment_retirement_account_id order by investment_retirement_account_id loop
    select balance into available from public.retirement_accounts where user_id = owner_id and id = reversal.id for update;
    if not found or available < reversal.amount then
      raise exception 'Cannot reverse a retirement allocation because its account balance is too low. Review the account first.';
    end if;
  end loop;
  for reversal in select liability_id as id, sum(principal_repaid) as amount from public.bank_transactions
    where user_id = owner_id and split_parent_id = parent.id and not (id = any(kept_ids))
      and liability_id is not null group by liability_id order by liability_id loop
    select original_loan_amount - outstanding_principal into available from public.liabilities
      where user_id = owner_id and id = reversal.id for update;
    if not found or available < reversal.amount then
      raise exception 'Cannot reverse this EMI because the liability balance was changed. Review the liability first.';
    end if;
  end loop;
  delete from public.bank_transactions where user_id = owner_id and split_parent_id = parent.id
    and not (id = any(kept_ids));
  for part, item_position in select value, ordinality::integer from jsonb_array_elements(p_allocations) with ordinality loop
    if item_position = any(kept_positions) then continue; end if;
    part_kind := part->>'kind';
    part_target := part->>'target';
    insert into public.bank_transactions (
      user_id, financial_account_id, account_label, transaction_date, description, reference,
      direction, amount, category, transaction_classification, protection_category,
      liability_id, investment_account_id, investment_holding_id, investment_retirement_account_id,
      dedupe_key, split_parent_id
    ) values (
      owner_id, parent.financial_account_id, parent.account_label, parent.transaction_date,
      parent.description, parent.reference, 'debit', (part->>'amount')::numeric,
      case when part_kind in ('expense', 'irrelevant') then part_target else null end,
      case when part_kind like 'investment_%' then 'investment' else part_kind end,
      case when part_kind = 'protection' then part_target else null end,
      case when part_kind = 'emi' then part_target::uuid else null end,
      case when part_kind = 'investment_account' then part_target::uuid else null end,
      case when part_kind = 'investment_holding' then part_target::uuid else null end,
      case when part_kind = 'investment_retirement' then part_target::uuid else null end,
      md5(gen_random_uuid()::text) || md5(gen_random_uuid()::text), parent.id
    );
  end loop;
end;
$$;

create function public.save_credit_bill_split_irrelevant(p_transaction_id uuid, p_allocations jsonb)
returns void language plpgsql set search_path = '' as $$
begin
  perform public.save_credit_bill_split_auto(p_transaction_id, p_allocations);
end;
$$;

revoke all on function public.save_credit_bill_split_irrelevant(uuid, jsonb) from public, anon;
grant execute on function public.save_credit_bill_split_irrelevant(uuid, jsonb) to authenticated;
