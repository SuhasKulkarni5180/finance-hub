alter table public.bank_transactions
  drop constraint bank_transactions_category_check,
  add constraint bank_transactions_category_check
    check (
      (
        direction = 'credit'
        and protection_category is null
        and liability_id is null
        and investment_account_id is null
        and investment_holding_id is null
        and investment_retirement_account_id is null
        and (category is null or category = 'ignore')
      )
      or (
        direction = 'debit'
        and (
          (
            protection_category is not null
            and category is null
            and liability_id is null
            and investment_account_id is null
            and investment_holding_id is null
            and investment_retirement_account_id is null
          )
          or (
            protection_category is null
            and (
              category in (
                'rent', 'groceries', 'personal_expenses', 'fuel', 'car_maintenance',
                'entertainment', 'eating_out', 'trips', 'ignore'
              )
              or (
                category is null
                and (
                  liability_id is not null
                  or investment_account_id is not null
                  or investment_holding_id is not null
                  or investment_retirement_account_id is not null
                )
              )
            )
          )
        )
      )
    ),
  drop constraint bank_transactions_transaction_classification_check,
  add constraint bank_transactions_transaction_classification_check
    check (
      (
        transaction_classification = 'income'
        and direction = 'credit'
        and category is null
        and protection_category is null
        and num_nonnulls(
          liability_id,
          investment_account_id,
          investment_holding_id,
          investment_retirement_account_id
        ) = 0
      )
      or (
        transaction_classification = 'irrelevant'
        and category = 'ignore'
        and protection_category is null
        and income_category is null
        and num_nonnulls(
          liability_id,
          investment_account_id,
          investment_holding_id,
          investment_retirement_account_id
        ) = 0
      )
      or (
        transaction_classification = 'expense'
        and direction = 'debit'
        and protection_category is null
        and income_category is null
        and num_nonnulls(
          liability_id,
          investment_account_id,
          investment_holding_id,
          investment_retirement_account_id
        ) = 0
        and category in (
          'rent', 'groceries', 'personal_expenses', 'fuel', 'car_maintenance',
          'entertainment', 'eating_out', 'trips', 'ignore'
        )
      )
      or (
        transaction_classification = 'protection'
        and direction = 'debit'
        and category is null
        and protection_category is not null
        and income_category is null
        and num_nonnulls(
          liability_id,
          investment_account_id,
          investment_holding_id,
          investment_retirement_account_id
        ) = 0
      )
      or (
        transaction_classification = 'emi'
        and direction = 'debit'
        and category is null
        and protection_category is null
        and income_category is null
        and liability_id is not null
        and num_nonnulls(
          investment_account_id,
          investment_holding_id,
          investment_retirement_account_id
        ) = 0
      )
      or (
        transaction_classification = 'investment'
        and direction = 'debit'
        and category is null
        and protection_category is null
        and income_category is null
        and liability_id is null
        and num_nonnulls(
          investment_account_id,
          investment_holding_id,
          investment_retirement_account_id
        ) = 1
      )
    );
