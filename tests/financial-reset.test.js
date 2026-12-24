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
    const { resetFinancialData } = await server.ssrLoadModule("/src/services/finance.js");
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
