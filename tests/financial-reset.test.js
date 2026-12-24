import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createServer } from "vite";

test("financial reset checks the session and reports unavailable migrations", async () => {
  const originalUrl = process.env.VITE_SUPABASE_URL;
  const originalKey = process.env.VITE_SUPABASE_ANON_KEY;
  process.env.VITE_SUPABASE_URL = "https://example.invalid";
  process.env.VITE_SUPABASE_ANON_KEY = "synthetic-public-key";
  const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom" });
  try {
    const { getSupabaseClient } = await server.ssrLoadModule("/src/lib/supabase.js");
    const { clearFinancialSection, resetFinancialData } = await server.ssrLoadModule("/src/services/finance.js");
    const client = getSupabaseClient();
    client.auth.getUser = async () => ({ data: { user: { id: "owner" } }, error: null });
    const calls = [];
    let response = { error: null };
    client.rpc = async (name, args) => { calls.push({ name, args }); return response; };
    await assert.rejects(resetFinancialData("other"), /session changed/);
    assert.equal(calls.length, 0);
    await resetFinancialData("owner");
    assert.deepEqual(calls[0], { name: "reset_financial_data", args: { p_expected_user_id: "owner" } });
    response = { error: { code: "PGRST202" } };
    await assert.rejects(resetFinancialData("owner"), /latest database migration/);
    const failure = { code: "P0001", message: "An import is in progress." };
    response = { error: failure };
    await assert.rejects(resetFinancialData("owner"), (error) => error === failure);
    await assert.rejects(clearFinancialSection("retirement", "other"), /session changed/);
    response = { error: null };
    await clearFinancialSection("retirement", "owner");
    assert.deepEqual(calls.at(-1), {
      name: "clear_financial_section", args: { p_expected_user_id: "owner", p_section: "retirement" }
    });
    response = { error: { code: "PGRST202" } };
    await assert.rejects(clearFinancialSection("retirement", "owner"), /latest database migration/);
    response = { error: failure };
    await assert.rejects(clearFinancialSection("retirement", "owner"), (error) => error === failure);
  } finally {
    await server.close();
    if (originalUrl === undefined) delete process.env.VITE_SUPABASE_URL;
    else process.env.VITE_SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.VITE_SUPABASE_ANON_KEY;
    else process.env.VITE_SUPABASE_ANON_KEY = originalKey;
  }
});

test("financial reset is atomic, owner-scoped, and keeps settings and connections", async () => {
  const db = new PGlite();
  const owner = "00000000-0000-4000-8000-000000000001";
  const other = "00000000-0000-4000-8000-000000000002";
  const account = "00000000-0000-4000-8000-000000000003";
  const goal = "00000000-0000-4000-8000-000000000004";
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key, raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema auth to authenticated;
      grant execute on function auth.uid() to authenticated;`);
    const migrations = (await readdir(new URL("../supabase/migrations/", import.meta.url)))
      .filter((name) => name.endsWith(".sql")).sort();
    for (const migration of migrations) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
    }
    await db.query("insert into auth.users(id) values ($1),($2)", [owner, other]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    await db.query("insert into public.financial_accounts(id,user_id,name,account_type,balance) values ($1,$2,'Test RD','rd',100)", [account, owner]);
    await db.query("insert into public.financial_goals(id,user_id,name,target_amount) values ($1,$2,'Test goal',50)", [goal, owner]);
    await db.query(`insert into public.asset_allocations(user_id,goal_id,goal_asset_id,allocation_percent)
      select $1,$2,id,100 from public.goal_assets where financial_account_id=$3`, [owner, goal, account]);
    await db.query("insert into public.goal_contributions(user_id,goal_id,amount) values ($1,$2,10)", [owner, goal]);
    await db.query("update public.financial_goals set status='archived' where id=$1", [goal]);
    await db.query("insert into public.financial_goals(user_id,name,target_amount) values ($1,'Other goal',100)", [other]);
    await db.query("insert into public.retirement_accounts(user_id,account_type,name,balance) values ($1,'epf','Test EPF',100)", [owner]);
    await db.query("insert into public.investment_holdings(user_id,symbol,name) values ($1,'TEST','Test holding')", [owner]);
    await db.query("insert into public.liabilities(user_id,category,name,original_loan_amount,outstanding_principal) values ($1,'other_loans','Test loan',100,50)", [owner]);
    await db.query("insert into public.protection_policies(user_id,category,provider,premium_amount,coverage_amount) values ($1,'health_insurance','Test',10,100)", [owner]);
    await db.query("insert into public.monthly_cashflow(user_id,period_start,income) values ($1,'2026-01-01',100)", [owner]);
    await db.query("insert into public.monthly_net_worth_snapshots(user_id,period_start,assets_total,liabilities_total,net_worth) values ($1,'2026-01-01',100,50,50)", [owner]);
    await db.query("insert into public.financial_health_snapshots(user_id,period_start,score) values ($1,'2026-01-01',50)", [owner]);
    await db.query("insert into public.document_account_bindings(user_id,account_key,institution,account_suffix) values ($1,'test','Test','1234')", [owner]);
    await db.query(`insert into public.bank_transactions(user_id,account_label,transaction_date,description,direction,amount,category,dedupe_key)
      values ($1,'Test','2026-01-01','Test','debit',10,'groceries',repeat('a',64)),
             ($2,'Other','2026-01-01','Test','debit',10,'groceries',repeat('b',64))`, [owner, other]);
    await db.query(`insert into public.quick_transactions(user_id,transaction_date,amount,transaction_type,category,note)
      values ($1,'2026-01-01',10,'expense','groceries','Test')`, [owner]);
    await db.query("insert into public.duplicate_groups(user_id) values ($1)", [owner]);
    await db.query(`insert into public.reconciliation_audit(user_id,action,metadata)
      values ($1,'auto_match','{"synthetic":true}'::jsonb)`, [owner]);
    await db.query("insert into public.financial_health_settings(user_id,owns_car) values ($1,true)", [owner]);
    await db.query("insert into public.zerodha_connections(user_id,mode) values ($1,'mock')", [owner]);
    await db.query(`insert into public.document_imports(user_id,file_hash,document_kind,account_key,status,claim_token)
      values ($1,repeat('c',64),'epf','test','processing',gen_random_uuid())`, [owner]);
    await db.exec("set role authenticated");
    await assert.rejects(db.query("select public.reset_financial_data($1)", [other]), /session changed/i);
    await assert.rejects(db.query("select public.reset_financial_data($1)", [owner]), /import is in progress/i);
    assert.equal((await db.query("select count(*)::int as n from public.bank_transactions where user_id=$1", [owner])).rows[0].n, 1);
    await db.query("update public.document_imports set status='completed' where user_id=$1", [owner]);
    await db.exec("reset role");
    const otherGroup = (await db.query("insert into public.duplicate_groups(user_id) values ($1) returning id", [other])).rows[0].id;
    await db.query(`insert into public.duplicate_entries(duplicate_group_id,bank_transaction_id,source_type)
      select $1,id,'bank' from public.bank_transactions where user_id=$2`, [otherGroup, owner]);
    await db.exec("set role authenticated");
    await assert.rejects(db.query("select public.reset_financial_data($1)", [owner]), /linked across accounts/);
    await db.exec("reset role");
    await db.query("delete from public.duplicate_groups where id=$1", [otherGroup]);
    await db.exec(`create function public.reject_test_reset() returns trigger language plpgsql as $$
      begin raise exception 'Synthetic late failure'; end $$;
      create trigger reject_test_reset before delete on public.protection_policies
      for each row execute function public.reject_test_reset();`);
    await db.exec("set role authenticated");
    await assert.rejects(db.query("select public.reset_financial_data($1)", [owner]), /Synthetic late failure/);
    assert.equal((await db.query("select count(*)::int as n from public.bank_transactions where user_id=$1", [owner])).rows[0].n, 1);
    assert.equal((await db.query("select status from public.financial_goals where id=$1", [goal])).rows[0].status, "archived");
    await db.exec("reset role; drop trigger reject_test_reset on public.protection_policies; drop function public.reject_test_reset(); set role authenticated;");
    await db.query("select public.reset_financial_data($1)", [owner]);
    await db.query("select public.reset_financial_data($1)", [owner]);
    await db.exec("reset role");
    for (const table of ["financial_accounts", "financial_goals", "asset_allocations", "goal_assets", "goal_contributions",
      "bank_transactions", "quick_transactions", "document_imports", "document_account_bindings",
      "retirement_accounts", "investment_holdings", "liabilities", "protection_policies", "monthly_cashflow",
      "monthly_net_worth_snapshots", "financial_health_snapshots", "duplicate_groups", "reconciliation_audit"]) {
      assert.equal((await db.query(`select count(*)::int as n from public.${table} where user_id=$1`, [owner])).rows[0].n, 0, table);
    }
    for (const table of ["financial_health_settings", "zerodha_connections"]) {
      assert.equal((await db.query(`select count(*)::int as n from public.${table} where user_id=$1`, [owner])).rows[0].n, 1, table);
    }
    assert.equal((await db.query("select count(*)::int as n from public.financial_goals where user_id=$1", [other])).rows[0].n, 1);
    assert.equal((await db.query("select count(*)::int as n from public.bank_transactions where user_id=$1", [other])).rows[0].n, 1);
  } finally {
    await db.close();
  }
});

test("section resets preserve other users and unrelated records", async (t) => {
  const db = new PGlite();
  const owner = "00000000-0000-4000-8000-000000000001";
  const other = "00000000-0000-4000-8000-000000000002";
  const bank = "00000000-0000-4000-8000-000000000003";
  const rd = "00000000-0000-4000-8000-000000000004";
  const retirement = "00000000-0000-4000-8000-000000000005";
  const goal = "00000000-0000-4000-8000-000000000006";
  const loan = "00000000-0000-4000-8000-000000000007";
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key, raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema auth to authenticated;
      grant execute on function auth.uid() to authenticated;`);
    const migrations = (await readdir(new URL("../supabase/migrations/", import.meta.url)))
      .filter((name) => name.endsWith(".sql")).sort();
    for (const migration of migrations) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
    }
    await db.query("insert into auth.users(id) values ($1),($2)", [owner, other]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    await db.query(`insert into public.financial_accounts(id,user_id,name,account_type,balance,provider)
      values ($1,$3,'Test Bank - 1234','savings_account',100,'Test Bank'),
             ($2,$3,'Test RD','rd',100,null)`, [bank, rd, owner]);
    await db.query("insert into public.financial_accounts(user_id,name,account_type,balance) values ($1,'Other RD','rd',100)", [other]);
    await db.query("insert into public.retirement_accounts(id,user_id,account_type,name,balance) values ($1,$2,'epf','EPF',100)", [retirement, owner]);
    await db.query("insert into public.retirement_accounts(user_id,account_type,name,balance) values ($1,'epf','Other',100)", [other]);
    await db.query("insert into public.investment_holdings(user_id,symbol,name) values ($1,'TEST','Test'),($2,'OTHER','Other')", [owner, other]);
    await db.query("insert into public.liabilities(id,user_id,category,name,original_loan_amount,outstanding_principal,emi_amount) values ($1,$2,'other_loans','Loan',100,100,10)", [loan, owner]);
    await db.query("insert into public.liabilities(user_id,category,name,original_loan_amount,outstanding_principal) values ($1,'other_loans','Other',100,100)", [other]);
    await db.query("insert into public.protection_policies(user_id,category,provider,premium_amount,coverage_amount) values ($1,'health_insurance','Test',10,100),($2,'health_insurance','Other',10,100)", [owner, other]);
    await db.query("insert into public.financial_goals(id,user_id,name,target_amount) values ($1,$2,'Goal',1000)", [goal, owner]);
    await db.query("insert into public.financial_goals(user_id,name,target_amount) values ($1,'Other goal',1000)", [other]);
    await db.query(`insert into public.asset_allocations(user_id,goal_id,goal_asset_id,allocation_percent)
      select $1,$2,id,100 from public.goal_assets where financial_account_id=$3 or retirement_account_id=$4`, [owner, goal, rd, retirement]);
    await db.query("insert into public.goal_contributions(user_id,goal_id,amount) values ($1,$2,10)", [owner, goal]);
    await db.query("update public.financial_goals set status='archived' where id=$1", [goal]);
    await db.query(`insert into public.bank_transactions(user_id,account_label,transaction_date,description,direction,amount,category,dedupe_key)
      values ($1,'Unrelated','2026-01-01','Test','debit',10,'groceries',repeat('a',64)),
             ($2,'Other','2026-01-01','Other','debit',10,'groceries',repeat('b',64))`, [owner, other]);
    await db.query(`insert into public.quick_transactions(user_id,transaction_date,amount,transaction_type,category,note)
      values ($1,'2026-01-01',10,'expense','groceries','Test'),($2,'2026-01-01',10,'expense','groceries','Other')`, [owner, other]);
    await db.query(`insert into public.document_account_bindings(user_id,account_key,institution,account_suffix)
      values ($1,'bank-id:' || $2::text,'Test Bank','1234'),($1,'epf:' || $3::text,'EPFO','1234')`, [owner, bank, retirement]);
    await db.query(`insert into public.document_imports(user_id,file_hash,document_kind,account_key,status,claim_token)
      values ($1,repeat('c',64),'bank','bank-id:' || $2::text,'completed',gen_random_uuid()),
             ($1,repeat('d',64),'epf','epf:' || $3::text,'completed',gen_random_uuid())`, [owner, bank, retirement]);
    await db.query("insert into public.monthly_net_worth_snapshots(user_id,period_start,assets_total,liabilities_total,net_worth) values ($1,'2026-01-01',100,0,100),($2,'2026-01-01',200,0,200)", [owner, other]);
    await db.query("insert into public.financial_health_snapshots(user_id,period_start,score) values ($1,'2026-01-01',50),($2,'2026-01-01',60)", [owner, other]);
    await db.query("insert into public.zerodha_connections(user_id,mode) values ($1,'mock')", [owner]);

    const count = async (table, user = owner) => (await db.query(`select count(*)::int as n from public.${table} where user_id=$1`, [user])).rows[0].n;
    const clear = async (section, user = owner) => {
      await db.exec("savepoint rpc_call; set local role authenticated");
      try {
        await db.query("select public.clear_financial_section($1,$2)", [user, section]);
        await db.exec("reset role; release savepoint rpc_call");
      } catch (error) {
        await db.exec("rollback to savepoint rpc_call; release savepoint rpc_call");
        throw error;
      }
    };
    const isolated = async (name, fn) => t.test(name, async () => {
      await db.exec("begin");
      try { await fn(); } finally { await db.exec("rollback"); }
    });

    await isolated("investment assets and allocations, but not savings or goals", async () => {
      await clear("investments");
      assert.equal(await count("investment_holdings"), 0);
      assert.equal(await count("financial_accounts"), 1);
      assert.equal(await count("asset_allocations"), 1);
      assert.equal((await db.query("select status from public.financial_goals where id=$1", [goal])).rows[0].status, "archived");
      assert.equal(await count("investment_holdings", other), 1);
      assert.equal(await count("zerodha_connections"), 1);
      assert.equal(await count("bank_transactions"), 1);
      assert.equal(await count("monthly_net_worth_snapshots"), 0);
      assert.equal(await count("monthly_net_worth_snapshots", other), 1);
    });
    await isolated("retirement accounts, allocations and passbook history", async () => {
      await clear("retirement");
      assert.equal(await count("retirement_accounts"), 0);
      assert.equal(await count("retirement_accounts", other), 1);
      assert.equal(await count("asset_allocations"), 1);
      assert.equal(await count("financial_goals"), 1);
      assert.equal(await count("document_imports"), 1);
      assert.equal(await count("document_account_bindings"), 1);
    });
    await isolated("protection policies without other records", async () => {
      await clear("protection");
      assert.equal(await count("protection_policies"), 0);
      assert.equal(await count("protection_policies", other), 1);
      assert.equal(await count("bank_transactions"), 1);
      assert.equal(await count("monthly_net_worth_snapshots"), 1);
      assert.equal(await count("financial_health_snapshots"), 0);
    });
    await isolated("archived goals and their assignments without assets", async () => {
      await clear("goals");
      assert.equal(await count("financial_goals"), 0);
      assert.equal(await count("financial_goals", other), 1);
      assert.equal(await count("goal_contributions"), 0);
      assert.equal(await count("asset_allocations"), 0);
      assert.equal(await count("financial_accounts"), 2);
      assert.equal(await count("retirement_accounts"), 1);
    });
    await isolated("liabilities without transaction history", async () => {
      await clear("liabilities");
      assert.equal(await count("liabilities"), 0);
      assert.equal(await count("liabilities", other), 1);
      assert.equal(await count("bank_transactions"), 1);
    });
    await isolated("bank accounts and their verification, without unrelated records", async () => {
      await clear("bank_accounts");
      assert.equal(await count("financial_accounts"), 1);
      assert.equal(await count("financial_accounts", other), 1);
      assert.equal(await count("document_account_bindings"), 1);
      assert.equal(await count("document_imports"), 1);
      assert.equal(await count("bank_transactions"), 1);
      assert.equal(await count("retirement_accounts"), 1);
    });
    await isolated("transaction history reverses salary and keeps assets and EPF history", async () => {
      await db.query(`insert into public.quick_transactions(user_id,transaction_date,budget_month,amount,transaction_type,category,salary_account_id,note)
        values ($1,'2026-01-01','2026-01-01',50,'income','salary',$2,'Test')`, [owner, bank]);
      await clear("transactions");
      assert.equal(await count("bank_transactions"), 0);
      assert.equal(await count("quick_transactions"), 0);
      assert.equal(await count("bank_transactions", other), 1);
      assert.equal(Number((await db.query("select balance from public.financial_accounts where id=$1", [bank])).rows[0].balance), 100);
      assert.equal(await count("document_imports"), 1);
      assert.equal(await count("document_account_bindings"), 2);
      assert.equal(await count("financial_goals"), 1);
    });

    await isolated("session, section and active import validation", async () => {
      await db.exec("savepoint invalid");
      await assert.rejects(clear("goals", other), /session changed/);
      await db.exec("rollback to savepoint invalid");
      await assert.rejects(clear(null), /valid section/);
      await db.exec("rollback to savepoint invalid");
      await db.query("update public.document_imports set status='processing' where user_id=$1 and document_kind='epf'", [owner]);
      await assert.rejects(clear("protection"), /import is in progress/);
      await db.exec("rollback to savepoint invalid");
      assert.equal(await count("protection_policies"), 1);
    });
    await isolated("linked records block their section without partial deletion", async () => {
      await db.query("update public.financial_goals set status='active' where id=$1", [goal]);
      await db.query(`insert into public.bank_transactions(user_id,account_label,transaction_date,description,direction,amount,category,transaction_classification,investment_account_id,dedupe_key)
        values ($1,'Unrelated','2026-01-01','RD','debit',10,null,'investment',$2,repeat('e',64))`, [owner, rd]);
      await db.query(`insert into public.bank_transactions(user_id,account_label,transaction_date,description,direction,amount,category,transaction_classification,investment_retirement_account_id,dedupe_key)
        values ($1,'Unrelated','2026-01-01','EPF','debit',10,null,'investment',$2,repeat('f',64))`, [owner, retirement]);
      await db.query(`insert into public.bank_transactions(user_id,account_label,transaction_date,description,direction,amount,category,transaction_classification,liability_id,dedupe_key)
        values ($1,'Unrelated','2026-01-01','EMI','debit',10,null,'emi',$2,repeat('1',64))`, [owner, loan]);
      await db.query(`insert into public.bank_transactions(user_id,account_label,transaction_date,description,direction,amount,protection_category,dedupe_key)
        values ($1,'Unrelated','2026-01-01','Premium','debit',10,'health_insurance',repeat('2',64))`, [owner]);
      await db.query(`insert into public.quick_transactions(user_id,transaction_date,amount,transaction_type,category,goal_id,note)
        values ($1,'2026-01-01',10,'investment','mutual_fund',$2,'Test')`, [owner, goal]);
      await db.query(`insert into public.quick_transactions(user_id,transaction_date,budget_month,amount,transaction_type,category,salary_account_id,note)
        values ($1,'2026-01-01','2026-01-01',10,'income','salary',$2,'Test')`, [owner, bank]);
      await db.exec("savepoint linked");
      for (const section of ["investments", "retirement", "liabilities", "protection", "goals", "bank_accounts"]) {
        await assert.rejects(clear(section), /linked|premium transactions/i, section);
        await db.exec("rollback to savepoint linked");
      }
      assert.equal(await count("financial_goals"), 1);
      assert.equal(await count("investment_holdings"), 1);
      assert.equal(await count("protection_policies"), 1);
      assert.equal(await count("financial_health_snapshots"), 1);
    });
    await isolated("bank statements associated through a verified alias block bank clearance", async () => {
      await db.query(`insert into public.document_account_bindings(user_id,account_key,institution,account_suffix)
        values ($1,'bank-label:unrelated','Test Bank','1234')`, [owner]);
      await assert.rejects(clear("bank_accounts"), /linked to transactions/);
      assert.equal(await count("financial_accounts"), 2);
      assert.equal(await count("document_account_bindings"), 3);
    });
    await isolated("transaction reset rejects cross-account reconciliation links", async () => {
      const group = (await db.query("insert into public.duplicate_groups(user_id) values ($1) returning id", [other])).rows[0].id;
      await db.query(`insert into public.duplicate_entries(duplicate_group_id,bank_transaction_id,source_type)
        select $1,id,'bank' from public.bank_transactions where user_id=$2`, [group, owner]);
      await assert.rejects(clear("transactions"), /linked across accounts/);
      assert.equal(await count("bank_transactions"), 1);
      assert.equal(await count("bank_transactions", other), 1);
    });
    await isolated("a failed salary reversal keeps transaction and reconciliation history", async () => {
      await db.query(`insert into public.quick_transactions(user_id,transaction_date,budget_month,amount,transaction_type,category,salary_account_id,note)
        values ($1,'2026-01-01','2026-01-01',50,'income','salary',$2,'Test')`, [owner, bank]);
      await db.query("update public.financial_accounts set balance=10 where id=$1", [bank]);
      await db.query("insert into public.duplicate_groups(user_id) values ($1)", [owner]);
      await db.query("insert into public.reconciliation_audit(user_id,action) values ($1,'auto_match')", [owner]);
      await assert.rejects(clear("transactions"), /balance is too low/);
      assert.equal(await count("bank_transactions"), 1);
      assert.equal(await count("quick_transactions"), 2);
      assert.equal(await count("duplicate_groups"), 1);
      assert.equal(await count("reconciliation_audit"), 1);
    });
    await isolated("a late database error rolls back section deletion", async () => {
      await db.exec(`create function public.reject_section_test() returns trigger language plpgsql as $$
        begin raise exception 'Synthetic deletion failure'; end $$;
        create trigger reject_section_test before delete on public.retirement_accounts
        for each row execute function public.reject_section_test();`);
      await assert.rejects(clear("retirement"), /Synthetic deletion failure/);
      assert.equal(await count("retirement_accounts"), 1);
      assert.equal(await count("document_imports"), 2);
      assert.equal(await count("document_account_bindings"), 2);
      assert.equal(await count("asset_allocations"), 2);
    });
  } finally {
    await db.close();
  }
});
