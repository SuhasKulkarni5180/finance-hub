import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import {
  parseEpfPassbookCsv,
  parseEpfPassbookText
} from "../src/lib/epf-passbook.js";
import { renderEpfPassbook, renderEpfPassbookPreview, renderRetirement } from "../src/modules/retirement.js";
import { calculateFinancialHealth } from "../src/models/financial-health.js";

test("EPF CSV closing balance sums employee and employer shares but excludes pension", () => {
  const csv = [
    "Particulars,Employee Share,Employer Share,Pension Contribution",
    "Opening Balance,100000,50000,25000",
    "Closing Balance,115000,55000,26000"
  ].join("\n");

  assert.equal(parseEpfPassbookCsv(csv), 170000);
});

test("EPF passbook parsers leave ambiguous or unreadable balances for manual entry", () => {
  assert.equal(parseEpfPassbookCsv("Name,Member ID\nExample,123"), null);
  assert.deepEqual(parseEpfPassbookText("Closing Balance: 31/03/2026 1,70,000"), {
    balance: 170000,
    asOf: "31/03/2026"
  });
  assert.deepEqual(parseEpfPassbookText("Closing Balance: ₹ 1,70,000.00"), {
    balance: 170000,
    asOf: null
  });
  assert.deepEqual(parseEpfPassbookText([
    "Employee Employer Pension",
    "Balance Balance Balance",
    "Closing Balance as on 31/03/2026 1,23,456 45,678 0"
  ].join("\n")), {
    balance: 169134,
    asOf: "31/03/2026"
  });
  assert.equal(parseEpfPassbookText("Closing Balance: 1,70,000 55,000 26,000"), null);
});

test("passbook preview requires the user to confirm the balance", () => {
  const html = renderEpfPassbookPreview({
    account: { id: "epf-1", name: "My EPF" },
    fileName: "epf-passbook.pdf",
    suggestedBalance: 170000,
    readableText: true,
    balanceAsOf: "31/03/2026"
  });

  assert.match(html, /name="balance" type="number"[^>]*required/);
  assert.match(html, /dated 31\/03\/2026/);
  assert.match(html, /monthly contribution and goal assignment will remain unchanged/);
});

test("EPF upload is on a separate page and preserves the existing file controls", () => {
  const data = { retirementAccounts: [{ id: "epf-1", account_type: "epf", name: "EPF", balance: 0 }] };
  const retirement = renderRetirement({ demo: false, data });
  assert.match(retirement, /class="primary-button" type="button" data-page="epf-passbook">Upload your EPF/);
  assert.doesNotMatch(retirement, /id="epf-passbook-form"/);
  const html = renderEpfPassbook({
    demo: false,
    data
  });
  assert.match(html, /data-page="retirement">Back to Retirement/);
  assert.match(html, /value="epf-1">EPF/);
  assert.match(html, /data-document-file required/);
  assert.match(html, /data-remove-document hidden>Remove file/);
  assert.match(html, /name="pdfPassword" type="password"/);
  assert.match(html, /id="epf-passbook-dialog"/);
  assert.match(renderEpfPassbook({ demo: false, data: {} }), /Add an EPF account first/);
  assert.doesNotMatch(renderEpfPassbook({ demo: true }), /id="epf-passbook-form"/);
});

test("retirement balance comparisons persist the latest update and remain owner-scoped", async () => {
  const db = new PGlite();
  const owner = "00000000-0000-4000-8000-000000000001";
  const other = "00000000-0000-4000-8000-000000000002";
  const epf = "00000000-0000-4000-8000-000000000003";
  const nps = "00000000-0000-4000-8000-000000000004";
  try {
    await db.exec(`create role anon; create role authenticated; create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema auth to authenticated;
      grant execute on function auth.uid() to authenticated;
      create table public.retirement_accounts (
        user_id uuid not null references auth.users(id), id uuid primary key,
        account_type text not null, name text not null, balance numeric(18,2) not null,
        unique(user_id,id)
      );
      alter table public.retirement_accounts enable row level security;
      create policy owners on public.retirement_accounts for all to authenticated
        using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
      grant select, insert, update, delete on public.retirement_accounts to authenticated;`);
    await db.exec(await readFile(new URL("../supabase/migrations/20261224180000_retirement_balance_comparisons.sql", import.meta.url), "utf8"));
    await db.query("insert into auth.users values ($1),($2)", [owner, other]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    await db.exec("set role authenticated");
    await db.query(`insert into public.retirement_accounts(user_id,id,account_type,name,balance)
      values ($1,$2,'epf','EPF',100),($1,$3,'nps','NPS',400)`, [owner, epf, nps]);
    assert.equal((await db.query("select count(*)::int as n from public.retirement_balance_comparisons")).rows[0].n, 0);
    await db.query("update public.retirement_accounts set balance=150 where id=$1", [epf]);
    await db.query("update public.retirement_accounts set balance=350 where id=$1", [nps]);
    const comparison = async (id) => (await db.query(
      "select previous_balance,current_balance from public.retirement_balance_comparisons where retirement_account_id=$1", [id]
    )).rows[0];
    assert.deepEqual(await comparison(epf), { previous_balance: "100.00", current_balance: "150.00" });
    assert.deepEqual(await comparison(nps), { previous_balance: "400.00", current_balance: "350.00" });
    await db.query("update public.retirement_accounts set name='Updated EPF' where id=$1", [epf]);
    assert.deepEqual(await comparison(epf), { previous_balance: "100.00", current_balance: "150.00" });
    await db.query("update public.retirement_accounts set balance=150 where id=$1", [epf]);
    assert.deepEqual(await comparison(epf), { previous_balance: "150.00", current_balance: "150.00" });
    await assert.rejects(db.query("delete from public.retirement_balance_comparisons where retirement_account_id=$1", [epf]), /permission denied/);
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [other]);
    await db.exec("set role authenticated");
    assert.equal((await db.query("select count(*)::int as n from public.retirement_balance_comparisons")).rows[0].n, 0);
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    await db.exec("set role authenticated");
    await db.query("delete from public.retirement_accounts where id=$1", [epf]);
    assert.equal(await comparison(epf), undefined);
  } finally {
    await db.close();
  }
});

test("the EPF passbook save path records growth without changing its goal allocation", async () => {
  const db = new PGlite();
  const owner = "00000000-0000-4000-8000-000000000001";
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
    await db.query("insert into auth.users(id) values ($1)", [owner]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    await db.exec("set role authenticated");
    const account = (await db.query(`insert into public.retirement_accounts(user_id,account_type,name,balance,monthly_contribution)
      values ($1,'epf','Synthetic EPF',100,10) returning id`, [owner])).rows[0].id;
    const goal = (await db.query(`insert into public.financial_goals(user_id,name,target_amount)
      values ($1,'Retirement',1000) returning id`, [owner])).rows[0].id;
    await db.query(`insert into public.asset_allocations(user_id,goal_id,goal_asset_id,allocation_percent)
      select $1,$2,id,100 from public.goal_assets where retirement_account_id=$3`, [owner, goal, account]);
    const save = (balance) => db.query(
      "select public.save_document_asset_with_goal($1,'epf',$2,$3::jsonb,null,null,true)",
      [owner, account, JSON.stringify({ name: "Synthetic EPF", current_value: balance, monthly_contribution: 10 })]
    );
    const score = async () => {
      const retirementAccounts = (await db.query("select * from public.retirement_accounts where id=$1", [account])).rows;
      const retirementBalanceComparisons = (await db.query("select * from public.retirement_balance_comparisons")).rows;
      return calculateFinancialHealth({ retirementAccounts, retirementBalanceComparisons,
        goals: [{ id: goal, name: "Retirement", status: "active", target_amount: 1000, current_amount: 100,
          linked_assets: [{ retirement_account_id: account }] }] }).parts[3].score;
    };
    assert.equal(await score(), null);
    await save(150);
    assert.equal(await score(), 25);
    assert.equal((await db.query("select count(*)::int as n from public.asset_allocations where goal_id=$1", [goal])).rows[0].n, 1);
    await save(140);
    assert.equal(await score(), 0);
  } finally {
    await db.close();
  }
});
