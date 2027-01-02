import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

test("funding schedules persist per asset with ownership, validation and deletion safeguards", async () => {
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
    const account = (await db.query("select public.save_manual_bank_account(null,'HDFC Bank','1234',100,null) as id")).rows[0].id;
    const asset = (await db.query("select id from public.goal_assets where financial_account_id=$1", [account])).rows[0].id;
    const save = (frequency, amount, date) => db.query("select public.save_investment_funding_schedule($1,$2,$3,$4)", [asset, frequency, amount, date]);
    assert.equal((await db.query("select count(*)::int as n from public.investment_funding_schedules")).rows[0].n, 0);
    await assert.rejects(save("monthly", 0, "2027-01-05"), /positive installment/);
    await assert.rejects(save("monthly", 0.001, "2027-01-05"), /positive installment/);
    await assert.rejects(save("monthly", 100, null), /positive installment/);
    await assert.rejects(save("weekly", 100, "2027-01-05"), /frequency/);
    await save("monthly", 100, "2027-01-05");
    let row = (await db.query("select * from public.investment_funding_schedules")).rows[0];
    assert.equal(row.frequency, "monthly");
    assert.equal(Number(row.amount), 100);
    assert.equal(row.first_due_date.toISOString().slice(0, 10), "2027-01-05");
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [other]);
    await db.exec("set role authenticated");
    assert.equal((await db.query("select count(*)::int as n from public.investment_funding_schedules")).rows[0].n, 0);
    await assert.rejects(save("flexible", null, null), /investment is unavailable/);
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    await db.exec("set role authenticated");
    await save("flexible", 100, "2027-01-05");
    row = (await db.query("select * from public.investment_funding_schedules")).rows[0];
    assert.equal(row.amount, null);
    assert.equal(row.first_due_date, null);
    const goal = (await db.query("insert into public.financial_goals(user_id,name,target_amount) values ($1,'Goal',1000) returning id", [owner])).rows[0].id;
    await db.query("insert into public.asset_allocations(user_id,goal_id,goal_asset_id,allocation_percent) values ($1,$2,$3,100)", [owner, goal, asset]);
    await db.query("update public.financial_goals set status='archived' where id=$1", [goal]);
    await assert.rejects(save("yearly", 100, "2027-01-05"), /Restore the archived goal/);
    await db.query("update public.financial_goals set status='active' where id=$1", [goal]);
    await db.query("delete from public.asset_allocations where goal_id=$1", [goal]);
    await db.query("delete from public.financial_accounts where id=$1", [account]);
    assert.equal((await db.query("select count(*)::int as n from public.investment_funding_schedules")).rows[0].n, 0);
  } finally {
    await db.close();
  }
});

test("broker estimates are owner-scoped, validated and reversible without changing broker data or bank balance", async () => {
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
    const bank = (await db.query("select public.save_manual_bank_account(null,'HDFC Bank','1234',20000,null) as id")).rows[0].id;
    await db.query("select public.start_bank_balance_tracking($1,'2026-01-01',20000)", [bank]);
    const goal = (await db.query("insert into public.financial_goals(user_id,name,target_amount) values ($1,'Goal',100000) returning id", [owner])).rows[0].id;
    const holding = (await db.query(`insert into public.investment_holdings
      (user_id,symbol,name,holding_type,quantity,average_price,current_price,source)
      values ($1,'FUND','Fund','mutual_fund',1,158996,161092,'zerodha_coin') returning id`, [owner])).rows[0].id;
    await db.query(`insert into public.asset_allocations(user_id,goal_id,goal_asset_id,allocation_percent)
      select $1,$2,id,100 from public.goal_assets where investment_holding_id=$3`, [owner, goal, holding]);
    const insert = (category, estimate) => db.query(`insert into public.quick_transactions
      (user_id,transaction_date,amount,transaction_type,category,goal_id,balance_account_id,estimate_holding_id,estimate_active,note)
      values ($1,'2026-12-01',10000,'investment',$2,$3,$4,$5,$6,'Fund purchase') returning id`,
    [owner, category, goal, bank, estimate ? holding : null, Boolean(estimate)]);
    await assert.rejects(insert("stock", true), /matching broker holding/);
    const newQuick = (await insert("mutual_fund", true)).rows[0].id;
    await db.query("delete from public.quick_transactions where id=$1", [newQuick]);
    const quick = (await insert("mutual_fund", false)).rows[0].id;
    const balance = async () => Number((await db.query("select balance from public.financial_accounts where id=$1", [bank])).rows[0].balance);
    assert.equal(await balance(), 10000);
    await db.query("select public.set_quick_investment_estimate($1,$2)", [quick, holding]);
    assert.equal(await balance(), 10000);
    await assert.rejects(db.query("select public.set_quick_investment_estimate($1,$2)", [quick, holding]), /already assigned/);
    await assert.rejects(db.query("delete from public.investment_holdings where id=$1", [holding]), /Resolve pending/);
    const broker = (await db.query("select quantity,average_price,current_price from public.investment_holdings where id=$1", [holding])).rows[0];
    assert.deepEqual([Number(broker.quantity), Number(broker.average_price), Number(broker.current_price)], [1, 158996, 161092]);
    const retained = (await db.query(`insert into public.investment_holdings
      (user_id,symbol,name,holding_type,quantity,average_price,current_price,source,provider_holding_id)
      values ($1,'KEEP','Keep','equity',1,100,100,'zerodha','keep') returning id`, [owner])).rows[0].id;
    const syncRows = JSON.stringify([{ provider_holding_id: "keep", symbol: "KEEP", name: "Keep",
      quantity: 1, average_price: 100, current_price: 150, holding_type: "equity", currency: "INR", source: "zerodha" }]);
    const sync = () => db.query("select public.replace_synced_kite_holdings($1,$2::jsonb)", [owner, syncRows]);
    await assert.rejects(sync(), /permission denied/);
    await db.exec("reset role; set role service_role");
    await assert.rejects(sync(), /Resolve pending/);
    await db.exec("reset role; set role authenticated");
    assert.equal(Number((await db.query("select current_price from public.investment_holdings where id=$1", [retained])).rows[0].current_price), 100);
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [other]);
    await db.exec("set role authenticated");
    await assert.rejects(db.query("select public.resolve_quick_investment_estimate($1)", [quick]), /no longer available/);
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    await db.exec("set role authenticated");
    await db.query("select public.resolve_quick_investment_estimate($1)", [quick]);
    assert.equal(await balance(), 10000);
    await db.exec("reset role; set role service_role");
    await sync();
    await db.exec("reset role; set role authenticated");
    assert.equal(Number((await db.query("select current_price from public.investment_holdings where id=$1", [retained])).rows[0].current_price), 150);
    await db.query("delete from public.quick_transactions where id=$1", [quick]);
    assert.equal(await balance(), 20000);
    assert.equal((await db.query("select count(*)::int as n from public.investment_holdings where id=$1", [holding])).rows[0].n, 0);
  } finally {
    await db.close();
  }
});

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
    const editable = await create("ICICI Bank", "5555", 50);
    const updateAccount = (id, bank, suffix, amount, oldAmount, oldName) => db.query(
      "select public.update_manual_bank_account($1,$2,$3,$4,$5,$6)",
      [id, bank, suffix, amount, oldAmount, oldName]);
    const deleteAccount = (id, name, amount) => db.query(
      "select public.delete_manual_bank_account($1,$2,$3)", [id, name, amount]);
    await assert.rejects(updateAccount(editable, "HDFC Bank", "1234", 50, 50, "ICICI Bank - 5555"), /already exists/);
    await assert.rejects(updateAccount(editable, "ICICI Bank", "5556", 70, 49, "ICICI Bank - 5555"), /changed/);
    await updateAccount(editable, "ICICI Bank", "5556", 70, 50, "ICICI Bank - 5555");
    await assert.rejects(deleteAccount(editable, "ICICI Bank - 5555", 70), /changed/);
    await deleteAccount(editable, "ICICI Bank - 5556", 70);
    assert.equal((await db.query("select count(*)::int as n from public.financial_accounts where id=$1", [editable])).rows[0].n, 0);
    await assert.rejects(db.query(`insert into public.document_account_bindings(user_id,account_key,institution,account_suffix)
      values ($1,$2,'ICICI Bank','5556')`, [owner, `bank-id:${editable}`]), /no longer available/);
    const goalAccount = await create("ICICI Bank", "9999", 10);
    const goal = (await db.query("insert into public.financial_goals(user_id,name,target_amount) values ($1,'Sample goal',100) returning id", [owner])).rows[0].id;
    await db.query(`insert into public.asset_allocations(user_id,goal_id,goal_asset_id,allocation_percent)
      select $1,$2,id,100 from public.goal_assets where financial_account_id=$3`, [owner, goal, goalAccount]);
    await assert.rejects(deleteAccount(goalAccount, "ICICI Bank - 9999", 10), /linked to transactions/);
    await db.query("delete from public.asset_allocations where user_id=$1 and goal_id=$2", [owner, goal]);
    await deleteAccount(goalAccount, "ICICI Bank - 9999", 10);
    const verified = await create("ICICI Bank", "7777", 10);
    await db.query(`insert into public.document_imports(user_id,file_hash,document_kind,account_key,status,claim_token)
      values ($1,repeat('c',64),'bank',$2,'processing',gen_random_uuid())`, [owner, `bank-id:${verified}`]);
    await assert.rejects(deleteAccount(verified, "ICICI Bank - 7777", 10), /document history/);
    await assert.rejects(updateAccount(verified, "ICICI Bank", "7778", 10, 10, "ICICI Bank - 7777"), /cannot be changed/);
    await assert.rejects(db.query(`insert into public.document_account_bindings(user_id,account_key,institution,account_suffix)
      values ($1,$2,'ICICI Bank','7778')`, [owner, `bank-id:${verified}`]), /changed/);
    await db.query(`insert into public.document_account_bindings(user_id,account_key,institution,account_suffix)
      values ($1,$2,'ICICI Bank','7777')`, [owner, `bank-id:${verified}`]);
    await db.query("update public.document_imports set status='completed' where user_id=$1 and account_key=$2",
      [owner, `bank-id:${verified}`]);
    const legacy = await create("HDFC Bank", "8888", 10);
    await db.query("update public.financial_accounts set provider=null where id=$1", [legacy]);
    await db.query(`insert into public.document_account_bindings(user_id,account_key,institution,account_suffix)
      values ($1,'bank-label:hdfc bank','HDFC Bank','8888')`, [owner]);
    await assert.rejects(updateAccount(legacy, "ICICI Bank", "8888", 10, 10, "HDFC Bank - 8888"), /cannot be changed/);
    await updateAccount(legacy, "HDFC Bank", "8888", 20, 10, "HDFC Bank - 8888");
    await assert.rejects(deleteAccount(legacy, "HDFC Bank - 8888", 20), /document history/);
    const insert = (user, accountId) => db.query(`insert into public.quick_transactions
      (user_id,transaction_date,amount,transaction_type,category,budget_month,note,salary_account_id)
      values ($1,'2026-12-01',500,'income','salary','2026-12-01','Sample',$2) returning id`, [user, accountId]);
    await assert.rejects(insert(owner, null), /Choose a bank account/);
    const id = (await insert(owner, account)).rows[0].id;
    const balance = async () => Number((await db.query("select balance from public.financial_accounts where id=$1", [account])).rows[0].balance);
    assert.equal(await balance(), 600);
    await assert.rejects(deleteAccount(account, "HDFC Bank - 1234", 600), /linked to transactions/);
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
    await assert.rejects(updateAccount(account, "ICICI Bank", "1234", 600, 600, "HDFC Bank - 1234"), /cannot be changed/);
    await updateAccount(account, "HDFC Bank", "1234", 600, 600, "HDFC Bank - 1234");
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
    await assert.rejects(deleteAccount(otherAccount, "ICICI Bank - 5678", 10), /changed/);
    await assert.rejects(updateAccount(otherAccount, "ICICI Bank", "5678", 10, 10, "ICICI Bank - 5678"), /changed/);
    await assert.rejects(insert(owner, otherAccount), /no longer available/);
    await assert.rejects(insert(other, otherAccount));
  } finally {
    await db.close();
  }
});

test("assigned transactions adjust the selected bank once and can be reconciled or reversed", async () => {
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
    const first = await create("HDFC Bank", "1234", 1000);
    const second = await create("ICICI Bank", "5678", 500);
    const balance = async (id) => Number((await db.query("select balance from public.financial_accounts where id=$1", [id])).rows[0].balance);
    const start = (id, value) => db.query("select public.start_bank_balance_tracking($1,'2020-01-01',$2)", [id, value]);
    await assert.rejects(start(first, 999), /changed/);
    await start(first, 1000);
    await start(second, 500);
    await assert.rejects(start(first, 1000), /already enabled/);
    const insertQuick = (kind, category, amount, account, date = "2020-01-10") => db.query(`insert into public.quick_transactions
      (user_id,transaction_date,amount,transaction_type,category,note,balance_account_id)
      values ($1,$2,$3,$4,$5,'Synthetic',$6) returning id`, [owner, date, amount, kind, category, account]);
    const assign = (kind, id, account) => db.query("select public.assign_transaction_bank($1,$2,$3)", [kind, id, account]);
    await assert.rejects(insertQuick("expense", "fuel", 1, first, "2019-12-31"), /before this account/);
    await assert.rejects(insertQuick("expense", "fuel", 5000, first), /insufficient balance/);
    const expense = (await insertQuick("expense", "fuel", 200, first)).rows[0].id;
    assert.equal(await balance(first), 800);
    await assign("quick", expense, second);
    assert.equal(await balance(first), 1000);
    assert.equal(await balance(second), 300);
    await assign("quick", expense, null);
    assert.equal(await balance(second), 500);
    await assign("quick", expense, second);
    const income = (await insertQuick("income", "bonus", 50, first)).rows[0].id;
    assert.equal(await balance(first), 1050);
    await db.query("delete from public.quick_transactions where id=$1", [income]);
    assert.equal(await balance(first), 1000);
    const statement = (await db.query(`insert into public.bank_transactions
      (user_id,financial_account_id,account_label,transaction_date,description,direction,amount,transaction_classification,category,dedupe_key)
      values ($1,$2,'ICICI Bank - 5678','2020-01-10','Fuel','debit',200,'expense','fuel',repeat('a',64)) returning id`,
    [owner, second])).rows[0].id;
    await db.query("select public.link_quick_statement($1,$2)", [expense, statement]);
    assert.equal(await balance(second), 300);
    await assert.rejects(assign("statement", statement, second), /already affects/);
    await assign("quick", expense, null);
    await assign("statement", statement, second);
    assert.equal(await balance(second), 300);
    await assert.rejects(assign("quick", expense, first), /Both entries affect/);
    await db.query("delete from public.quick_transactions where id=$1", [expense]);
    assert.equal(await balance(second), 300);
    await db.query("delete from public.bank_transactions where id=$1", [statement]);
    assert.equal(await balance(second), 500);
    const untracked = (await insertQuick("expense", "fuel", 100, null)).rows[0].id;
    await assign("quick", untracked, first);
    assert.equal(await balance(first), 900);
    await db.query("delete from public.quick_transactions where id=$1", [untracked]);
    assert.equal(await balance(first), 1000);
    await assert.rejects(db.query("select public.assign_transaction_bank('quick',$1,$2)", [untracked, first]), /not found/);
    const salary = (await db.query(`insert into public.quick_transactions
      (user_id,transaction_date,amount,transaction_type,category,budget_month,note,salary_account_id)
      values ($1,'2020-01-10',100,'income','salary','2020-01-01','Salary',$2) returning id`, [owner, first])).rows[0].id;
    const salaryStatement = (await db.query(`insert into public.bank_transactions
      (user_id,financial_account_id,account_label,transaction_date,description,direction,amount,transaction_classification,dedupe_key)
      values ($1,$2,'HDFC Bank - 1234','2020-01-10','Salary','credit',100,'income',repeat('b',64)) returning id`,
    [owner, first])).rows[0].id;
    await db.query("select public.link_quick_statement($1,$2)", [salary, salaryStatement]);
    await assert.rejects(assign("statement", salaryStatement, first), /already affects/);
    assert.equal(await balance(first), 1100);
    await db.query("delete from public.quick_transactions where id=$1", [salary]);
    await db.query("delete from public.bank_transactions where id=$1", [salaryStatement]);
    assert.equal(await balance(first), 1000);
    const wrongAccount = (await insertQuick("expense", "fuel", 20, first)).rows[0].id;
    const otherStatement = (await db.query(`insert into public.bank_transactions
      (user_id,financial_account_id,account_label,transaction_date,description,direction,amount,transaction_classification,category,dedupe_key)
      values ($1,$2,'ICICI Bank - 5678','2020-01-10','Fuel','debit',20,'expense','fuel',repeat('c',64)) returning id`,
    [owner, second])).rows[0].id;
    await assert.rejects(db.query("select public.link_quick_statement($1,$2)", [wrongAccount, otherStatement]), /different bank accounts/);
    await assert.rejects(assign("statement", otherStatement, first), /imported bank account/);
    await db.query("delete from public.quick_transactions where id=$1", [wrongAccount]);
    await db.query("delete from public.bank_transactions where id=$1", [otherStatement]);
    const ownerExpense = (await insertQuick("expense", "fuel", 20, null)).rows[0].id;
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [other]);
    await db.exec("set role authenticated");
    const otherOwnerAccount = await create("ICICI Bank", "9999", 100);
    await start(otherOwnerAccount, 100);
    await assert.rejects(assign("quick", ownerExpense, otherOwnerAccount), /not found/);
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    await db.exec("set role authenticated");
    await assert.rejects(insertQuick("expense", "fuel", 20, otherOwnerAccount), /opening date/);
    await db.query("delete from public.quick_transactions where id=$1", [ownerExpense]);
    const empty = await create("Axis Bank", "4444", 0);
    await start(empty, 0);
    await insertQuick("income", "bonus", 1000, empty);
    await insertQuick("expense", "fuel", 1000, empty);
    assert.equal(await balance(empty), 0);
    assert.equal((await db.query("select public.reset_user_transactions($1) as n", [owner])).rows[0].n, 2);
    assert.equal(await balance(empty), 0);
    await insertQuick("income", "bonus", 100, first);
    await db.query("select public.update_manual_bank_account($1,'HDFC Bank','1234',0,1100,'HDFC Bank - 1234')", [first]);
    await db.query("select public.reset_financial_data($1)", [owner]);
    assert.equal((await db.query("select count(*)::int as n from public.financial_accounts")).rows[0].n, 0);
  } finally {
    await db.close();
  }
});
