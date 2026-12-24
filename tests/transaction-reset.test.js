import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { renderTransactions, setTransactionsMonth } from "../src/modules/transactions.js";

test("the reset remains available after transaction rows are already gone", () => {
  setTransactionsMonth("all");
  const html = renderTransactions({ demo: false, data: { transactions: [], accounts: [], holdings: [],
    retirementAccounts: [], liabilities: [], goals: [], transactionsAvailable: true } });
  assert.match(html, /data-action="delete-all-transactions" data-record-count="0">/);
});

test("reset atomically clears transaction history, reverses effects, and preserves other users and EPF imports", async () => {
  const db = new PGlite();
  const owner = "00000000-0000-4000-8000-000000000001";
  const other = "00000000-0000-4000-8000-000000000002";
  const account = "00000000-0000-4000-8000-000000000003";
  const retirement = "00000000-0000-4000-8000-000000000004";
  const loan = "00000000-0000-4000-8000-000000000005";
  const token = "00000000-0000-4000-8000-000000000006";
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key, raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema auth to authenticated;
      grant execute on function auth.uid() to authenticated;`);
    const migrations = (await readdir(new URL("../supabase/migrations/", import.meta.url))).filter((name) => name.endsWith(".sql")).sort();
    for (const migration of migrations) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
    }
    await db.query("insert into auth.users(id) values ($1),($2)", [owner, other]);
    await db.query("insert into public.financial_accounts(id,user_id,name,account_type,balance) values ($1,$2,'RD','rd',1000)", [account, owner]);
    await db.query("insert into public.retirement_accounts(id,user_id,name,account_type,balance) values ($1,$2,'EPF','epf',500)", [retirement, owner]);
    await db.query("insert into public.liabilities(id,user_id,name,category,original_loan_amount,outstanding_principal,emi_amount) values ($1,$2,'Loan','credit_card_emi',1000,1000,100)", [loan, owner]);
    await db.query(`insert into public.bank_transactions(user_id,account_label,transaction_date,description,direction,amount,category,transaction_classification,investment_account_id,dedupe_key)
      values ($1,'Bank','2026-12-01','RD','debit',100,null,'investment',$2,repeat('a',64))`, [owner, account]);
    await db.query(`insert into public.bank_transactions(user_id,account_label,transaction_date,description,direction,amount,category,transaction_classification,investment_retirement_account_id,dedupe_key)
      values ($1,'Bank','2026-12-01','EPF','debit',50,null,'investment',$2,repeat('b',64))`, [owner, retirement]);
    await db.query(`insert into public.bank_transactions(user_id,account_label,transaction_date,description,direction,amount,category,transaction_classification,liability_id,dedupe_key)
      values ($1,'Bank','2026-12-01','EMI','debit',100,null,'emi',$2,repeat('c',64))`, [owner, loan]);
    await db.query(`insert into public.bank_transactions(user_id,account_label,transaction_date,description,direction,amount,category,transaction_classification,dedupe_key)
      values ($1,'Bank','2026-12-01','Other','debit',100,'fuel','expense',repeat('d',64))`, [other]);
    await db.query(`insert into public.quick_transactions(user_id,transaction_date,amount,transaction_type,category,note)
      values ($1,'2026-12-01',100,'expense','fuel','Sample'),($2,'2026-12-01',100,'expense','fuel','Other')`, [owner, other]);
    await db.query(`insert into public.document_imports(user_id,file_hash,document_kind,account_key,status,claim_token)
      values ($1,repeat('a',64),'bank','bank-label:bank','completed',$3),
      ($1,repeat('b',64),'bank','bank-label:bank','processing',$3),
      ($1,repeat('c',64),'epf','epf:account','completed',$3),
      ($2,repeat('d',64),'bank','bank-label:other','processing',$3)`, [owner, other, token]);
    await db.query(`insert into public.document_account_bindings(user_id,account_key,institution,account_suffix)
      values ($1,'bank-label:bank','Bank','1234')`, [owner]);
    await db.query("insert into public.monthly_cashflow(user_id,period_start,income) values ($1,'2026-12-01',100),($2,'2026-12-01',200)", [owner, other]);
    await db.query("insert into public.monthly_net_worth_snapshots(user_id,period_start,assets_total,liabilities_total,net_worth) values ($1,'2026-12-01',100,0,100),($2,'2026-12-01',200,0,200)", [owner, other]);
    await db.query("insert into public.financial_health_snapshots(user_id,period_start,score) values ($1,'2026-12-01',30),($2,'2026-12-01',40)", [owner, other]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    await db.exec("set role authenticated");
    const splitParent = (await db.query(`insert into public.bank_transactions(user_id,account_label,transaction_date,description,direction,amount,category,transaction_classification,dedupe_key)
      values ($1,'Bank','2026-12-01','CC BillPay','debit',25,'fuel','expense',repeat('e',64)) returning id`, [owner])).rows[0].id;
    await db.query("select public.save_credit_bill_split_whole($1,$2::jsonb)", [splitParent, JSON.stringify([{ kind: "expense", target: "fuel", amount: "25" }])]);
    const reset = (user = owner) => db.query("select public.reset_user_transactions($1) as count", [user]);
    await assert.rejects(reset(other), /session changed/);
    await assert.rejects(reset(), /import is in progress/);
    assert.equal((await db.query("select count(*)::int as n from public.bank_transactions")).rows[0].n, 5);
    await db.query("update public.document_imports set status='failed' where user_id=$1 and file_hash=repeat('b',64)", [owner]);
    await db.query("update public.financial_accounts set balance=50 where id=$1", [account]);
    await assert.rejects(reset(), /balance is too low/);
    assert.equal((await db.query("select count(*)::int as n from public.bank_transactions")).rows[0].n, 5);
    await db.query("update public.financial_accounts set balance=1100 where id=$1", [account]);
    assert.equal((await reset()).rows[0].count, 6);
    assert.equal((await db.query("select count(*)::int as n from public.bank_transactions")).rows[0].n, 0);
    assert.equal((await db.query("select count(*)::int as n from public.quick_transactions")).rows[0].n, 0);
    assert.equal(Number((await db.query("select balance from public.financial_accounts where id=$1", [account])).rows[0].balance), 1000);
    assert.equal(Number((await db.query("select balance from public.retirement_accounts where id=$1", [retirement])).rows[0].balance), 500);
    assert.equal(Number((await db.query("select outstanding_principal from public.liabilities where id=$1", [loan])).rows[0].outstanding_principal), 1000);
    for (const table of ["monthly_cashflow", "monthly_net_worth_snapshots", "financial_health_snapshots"]) {
      assert.equal((await db.query(`select count(*)::int as n from public.${table}`)).rows[0].n, 0);
    }
    assert.deepEqual((await db.query("select document_kind from public.document_imports")).rows, [{ document_kind: "epf" }]);
    assert.equal((await db.query("select count(*)::int as n from public.document_account_bindings")).rows[0].n, 1);
    await db.query(`insert into public.document_imports(user_id,file_hash,document_kind,account_key,status,claim_token)
      values ($1,repeat('a',64),'bank','bank-label:bank','completed',$2)`, [owner, token]);
    assert.equal((await reset()).rows[0].count, 0);
    await db.query(`insert into public.document_imports(user_id,file_hash,document_kind,account_key,status,claim_token)
      values ($1,repeat('a',64),'bank','bank-label:bank','processing',$2)`, [owner, token]);
    await db.exec("reset role");
    for (const table of ["bank_transactions", "quick_transactions", "document_imports", "monthly_cashflow", "monthly_net_worth_snapshots", "financial_health_snapshots"]) {
      assert.equal((await db.query(`select count(*)::int as n from public.${table} where user_id=$1`, [other])).rows[0].n, 1);
    }
  } finally {
    await db.close();
  }
});
