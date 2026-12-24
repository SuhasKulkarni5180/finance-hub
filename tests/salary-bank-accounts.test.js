import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("salary balances are owner-scoped, atomic, reversible and compatible with resets", async () => {
  const db = new PGlite();
  const owner = "00000000-0000-4000-8000-000000000001";
  const other = "00000000-0000-4000-8000-000000000002";
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key, raw_user_meta_data jsonb);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema auth to authenticated;
      grant execute on function auth.uid() to authenticated;`);
    const migrations = (await readdir(new URL("../supabase/migrations/", import.meta.url))).filter((name) => name.endsWith(".sql")).sort();
    for (const migration of migrations) await db.exec(await readFile(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
    await db.query("insert into auth.users(id) values ($1),($2)", [owner, other]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    await db.exec("set role authenticated");
    const create = async (bank, suffix, balance) => (await db.query(
      "select public.save_manual_bank_account(null,$1,$2,$3,null) as id", [bank, suffix, balance]
    )).rows[0].id;
    const account = await create("HDFC Bank", "1234", 100);
    await assert.rejects(create("HDFC Bank", "1234", 200), /already exists/);
    await assert.rejects(create("HDFC Bank", "12AB", 200), /four digits/);
    const insert = (user, accountId) => db.query(`insert into public.quick_transactions
      (user_id,transaction_date,amount,transaction_type,category,budget_month,note,salary_account_id)
      values ($1,'2026-12-01',500,'income','salary','2026-12-01','Sample',$2) returning id`, [user, accountId]);
    await assert.rejects(insert(owner, null), /Choose a bank account/);
    const id = (await insert(owner, account)).rows[0].id;
    const balance = async () => Number((await db.query("select balance from public.financial_accounts where id=$1", [account])).rows[0].balance);
    assert.equal(await balance(), 600);
    await assert.rejects(db.query("select public.save_manual_bank_account($1,'ICICI Bank','5678',600,600)", [account]), /changed/);
    await assert.rejects(db.query("select public.save_manual_bank_account($1,'HDFC Bank','1234',20,100)", [account]), /changed/);
    await db.query("select public.save_manual_bank_account($1,'HDFC Bank','1234',20,600)", [account]);
    await assert.rejects(db.query("delete from public.quick_transactions where id=$1", [id]), /balance is too low/);
    assert.equal(await balance(), 20);
    assert.equal((await db.query("select count(*)::int as n from public.quick_transactions where id=$1", [id])).rows[0].n, 1);
    await db.query("select public.save_manual_bank_account($1,'HDFC Bank','1234',600,20)", [account]);
    await db.query("delete from public.quick_transactions where id=$1", [id]);
    assert.equal(await balance(), 100);
    const linkedSalary = (await insert(owner, account)).rows[0].id;
    const statement = (await db.query(`insert into public.bank_transactions
      (user_id,financial_account_id,account_label,transaction_date,description,direction,amount,transaction_classification,dedupe_key)
      values ($1,$2,'HDFC Bank - 1234','2026-12-01','Salary','credit',500,'income',repeat('a',64)) returning id`,
    [owner, account])).rows[0].id;
    await db.query("select public.link_quick_statement($1,$2)", [linkedSalary, statement]);
    assert.equal(await balance(), 600);
    assert.equal((await db.query("select public.reset_user_transactions($1) as n", [owner])).rows[0].n, 2);
    assert.equal(await balance(), 100);
    await insert(owner, account);
    await db.query("select public.save_manual_bank_account($1,'HDFC Bank','1234',0,600)", [account]);
    await db.query("select public.reset_financial_data($1)", [owner]);
    assert.equal((await db.query("select count(*)::int as n from public.financial_accounts")).rows[0].n, 0);
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [other]);
    await db.exec("set role authenticated");
    const otherAccount = await create("ICICI Bank", "5678", 10);
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    await db.exec("set role authenticated");
    await assert.rejects(insert(owner, otherAccount), /no longer available/);
    await assert.rejects(insert(other, otherAccount));
  } finally {
    await db.close();
  }
});
