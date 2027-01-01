import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { asQuickTransaction, buildQuickTransaction, localDate, nextBudgetMonth } from "../src/models/quick-transaction.js";
import { buildMonthlyCashflow, summarizeTransactions } from "../src/models/finance.js";
import { lockIncome, unlockIncome } from "../src/lib/income-privacy.js";
import { renderTransactions, setTransactionsMonth } from "../src/modules/transactions.js";

test("Expenses defaults to the current month even without transactions and preserves manual selection", async () => {
  const now = new Date();
  const current = localDate(now).slice(0, 7);
  const previous = localDate(new Date(now.getFullYear(), now.getMonth() - 1, 15)).slice(0, 7);
  const next = localDate(new Date(now.getFullYear(), now.getMonth() + 1, 15)).slice(0, 7);
  const selected = (html, month) => assert.match(html, new RegExp(`<option value="${month}" selected>`));
  const income = (html) => html.match(/<article class="card metric-card">(?:(?!<\/article>)[^])*?<span>Income<\/span>[^]*?<\/article>/)[0];
  try {
    selected(renderTransactions({ data: { transactions: [] } }), current);
    const salary = asQuickTransaction({
      id: "salary", amount: 500, transaction_date: `${previous}-28`, transaction_type: "income",
      category: "salary", budget_month: `${current}-01`, note: "Salary"
    });
    const future = { id: "future", amount: 100, transaction_date: `${next}-15`, direction: "credit", description: "Future" };
    const data = { transactions: [salary, future] };
    await unlockIncome(async () => {}, "password");
    let html = renderTransactions({ data });
    selected(html, current);
    assert.match(income(html), /₹500/);

    setTransactionsMonth(previous);
    html = renderTransactions({ data });
    selected(html, previous);
    assert.match(income(html), /₹0/);
    selected(renderTransactions({ data }), previous);
    setTransactionsMonth("all");
    selected(renderTransactions({ data }), "all");
  } finally {
    setTransactionsMonth("current");
    lockIncome();
  }
});

test("quick entries validate structured data and allocate salary to the selected month", () => {
  const salary = buildQuickTransaction({ amount: "500.50", transaction_date: "2026-12-31",
    transaction_type: "income", category: "salary", note: " Salary ", budget_month: nextBudgetMonth("2026-12-31") });
  assert.equal(salary.budget_month, "2027-01-01");
  assert.equal(salary.transaction_date, "2026-12-31");
  assert.equal(salary.note, "Salary");
  const cashflow = buildMonthlyCashflow([asQuickTransaction(salary)]);
  assert.equal(cashflow[0].period_start, "2027-01-01");
  assert.equal(cashflow[0].income, 500.5);
  assert.throws(() => buildQuickTransaction({ ...salary, amount: "500 fuel" }), /amount/);
  assert.throws(() => buildQuickTransaction({ ...salary, amount: 0 }), /amount/);
  assert.throws(() => buildQuickTransaction({ ...salary, budget_month: "2027-13" }), /budget month/);
  assert.throws(() => buildQuickTransaction({ ...salary, budget_month: "2027-01", goal_id: "g1" }), /Goals/);
  assert.throws(() => buildQuickTransaction({ ...salary, note: " \t " }), /note/i);
  assert.throws(() => buildQuickTransaction({ ...salary, note: "" }), /note/i);
});

test("structured investment, protection and liability amounts use the correct cash-flow buckets", () => {
  const base = { amount: "100", transaction_date: "2026-12-01", note: "Synthetic note" };
  const records = [
    { ...base, transaction_type: "expense", category: "medical" },
    { ...base, transaction_type: "investment", category: "ppf", goal_id: "g1" },
    { ...base, transaction_type: "protection", category: "vehicle_insurance", subcategory: "car" },
    { ...base, transaction_type: "liability", category: "home_loan" }
  ].map((row) => asQuickTransaction(buildQuickTransaction(row)));
  assert.deepEqual(summarizeTransactions(records), { income: 0, expenses: 100, loanPayments: 100,
    investmentContributions: 100, protectionPremiums: 100, cashOutflow: 400 });
  assert.throws(() => buildQuickTransaction({ ...base, transaction_type: "expense", category: "fuel", subcategory: "bike" }), /subcategory/);
});

test("quick investments require a goal without affecting other transaction types", () => {
  const investment = { amount: "100", transaction_date: "2026-12-01",
    transaction_type: "investment", category: "rd", note: "Synthetic note" };
  assert.throws(() => buildQuickTransaction(investment), /Choose a goal/);
  assert.throws(() => buildQuickTransaction({ ...investment, goal_id: " " }), /Choose a goal/);
  assert.equal(buildQuickTransaction({ ...investment, goal_id: "goal-1" }).goal_id, "goal-1");
  assert.equal(buildQuickTransaction({ ...investment, transaction_type: "expense", category: "rent" }).goal_id, null);
});

test("database requires goals for new quick investments and preserves legacy records", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table public.financial_goals(id uuid primary key);
      create table public.quick_transactions(
        id integer primary key, transaction_type text not null, note text,
        goal_id uuid references public.financial_goals(id) on delete set null
      );
      insert into public.financial_goals values ('00000000-0000-4000-8000-000000000001');
      insert into public.quick_transactions values (1, 'investment', 'legacy', null);`);
    await db.exec(await readFile(new URL("../supabase/migrations/20261224000100_quick_investment_goal_required.sql", import.meta.url), "utf8"));
    await db.exec("update public.quick_transactions set note = 'unchanged goal' where id = 1");
    await assert.rejects(db.exec("insert into public.quick_transactions values (2, 'investment', 'new', null)"), /Choose a goal/);
    await db.exec("insert into public.quick_transactions values (2, 'investment', 'new', '00000000-0000-4000-8000-000000000001')");
    await db.exec("insert into public.quick_transactions values (3, 'expense', 'new', null)");
    await assert.rejects(db.exec("update public.quick_transactions set goal_id = null where id = 2"), /Cannot remove the goal/);
    await assert.rejects(db.exec("delete from public.financial_goals"), /Cannot remove the goal/);
    await db.exec("delete from public.quick_transactions where id = 2; delete from public.financial_goals");
  } finally {
    await db.close();
  }
});

test("quick expenses accept car maintenance and eating out", () => {
  for (const [category, label] of [["car_maintenance", "Car Maintenance and Services"], ["eating_out", "Eating Out"]]) {
    const record = buildQuickTransaction({ amount: "100", transaction_date: "2026-12-01",
      transaction_type: "expense", category, note: "Synthetic note" });
    assert.equal(asQuickTransaction(record).description, label);
  }
});

test("quick history escapes notes and masks income details", () => {
  lockIncome();
  setTransactionsMonth("all");
  const rows = [
    { id: "q1", ...buildQuickTransaction({ amount: "200", transaction_date: "2026-12-01",
      transaction_type: "expense", category: "medical", note: "<synthetic>" }) },
    { id: "q2", ...buildQuickTransaction({ amount: "12345", transaction_date: "2026-12-01",
      transaction_type: "income", category: "salary", budget_month: "2027-01", note: "Private salary note" }) }
  ].map(asQuickTransaction);
  const html = renderTransactions({ demo: false, data: { transactions: rows, accounts: [], holdings: [],
    retirementAccounts: [], liabilities: [], goals: [], transactionsAvailable: true } });
  assert.match(html, /&lt;synthetic&gt;/);
  assert.match(html, /data-quick-delete="q1"/);
  assert.doesNotMatch(html, /<synthetic>|Private salary note|12,345/);
});

test("quick entries enforce ownership, valid categories and salary months in PostgreSQL", async () => {
  const db = new PGlite();
  const owner = "00000000-0000-4000-8000-000000000001";
  const other = "00000000-0000-4000-8000-000000000002";
  const goal = "00000000-0000-4000-8000-000000000003";
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls; create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema auth to authenticated;
      grant execute on function auth.uid() to authenticated;
      create table public.financial_goals(id uuid, user_id uuid, unique(user_id,id));
      create table public.bank_transactions(id uuid, user_id uuid, transaction_date date,
        amount numeric, direction text, transaction_classification text);
      grant select, update, delete on public.bank_transactions to authenticated;`);
    await db.exec(await readFile(new URL("../supabase/migrations/20261213001000_whatsapp_capture.sql", import.meta.url), "utf8"));
    await db.query("insert into auth.users values ($1),($2)", [owner, other]);
    await db.query("insert into public.whatsapp_captures(user_id,amount,transaction_type,category,capture_datetime) values ($1,500,'expense','fuel',now())", [owner]);
    await db.exec(await readFile(new URL("../supabase/migrations/20261213002000_quick_transactions.sql", import.meta.url), "utf8"));
    await db.exec(await readFile(new URL("../supabase/migrations/20261213003000_quick_expense_categories.sql", import.meta.url), "utf8"));
    await db.exec(await readFile(new URL("../supabase/migrations/20261213004000_quick_statement_matching.sql", import.meta.url), "utf8"));
    assert.equal((await db.query("select to_regclass('public.whatsapp_captures') as name")).rows[0].name, null);
    await db.query("insert into public.financial_goals values ($1,$2)", [goal, other]);
    const bankId = "00000000-0000-4000-8000-000000000004";
    const otherBankId = "00000000-0000-4000-8000-000000000005";
    await db.query("insert into public.bank_transactions values ($1,$2,'2026-12-31',500,'credit','income'),($3,$4,'2026-12-31',500,'credit','income')", [bankId, owner, otherBankId, other]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    await db.exec("set role authenticated");
    const insert = (user, type, category, budget, goalId, note = null) => db.query(
      "insert into public.quick_transactions(user_id,transaction_date,amount,transaction_type,category,budget_month,goal_id,note) values ($1,'2026-12-31',500,$2,$3,$4,$5,$6)",
      [user, type, category, budget, goalId, note]);
    await insert(owner, "income", "salary", "2027-01-01", null);
    await insert(owner, "expense", "car_maintenance", null, null);
    await insert(owner, "expense", "eating_out", null, null);
    await db.exec("reset role");
    await db.exec(await readFile(new URL("../supabase/migrations/20261213005000_quick_transaction_notes.sql", import.meta.url), "utf8"));
    await db.exec("set role authenticated");
    await assert.rejects(insert(owner, "expense", "fuel", null, null), /note/i);
    await assert.rejects(insert(owner, "expense", "fuel", null, null, " \t "), /note/i);
    const salaryId = (await db.query("select id from public.quick_transactions where category='salary'")).rows[0].id;
    await assert.rejects(db.query("select public.link_quick_statement($1,$2)", [salaryId, otherBankId]));
    await assert.rejects(db.query("insert into public.quick_transactions(user_id,transaction_date,amount,transaction_type,category,note,statement_transaction_id) values ($1,'2026-12-31',500,'expense','fuel','Synthetic note',$2)", [owner, bankId]));
    await db.query("update public.bank_transactions set amount=501 where id=$1", [bankId]);
    await assert.rejects(db.query("select public.link_quick_statement($1,$2)", [salaryId, bankId]));
    await db.query("update public.bank_transactions set amount=500, transaction_date='2027-01-01' where id=$1", [bankId]);
    await assert.rejects(db.query("select public.link_quick_statement($1,$2)", [salaryId, bankId]));
    await db.query("update public.bank_transactions set transaction_date='2026-12-31' where id=$1", [bankId]);
    await db.query("select public.link_quick_statement($1,$2)", [salaryId, bankId]);
    await assert.rejects(db.query("select public.link_quick_statement($1,$2)", [salaryId, bankId]));
    await insert(owner, "income", "salary", "2027-01-01", null, "Synthetic salary");
    const secondSalaryId = (await db.query("select id from public.quick_transactions where category='salary' and id<>$1", [salaryId])).rows[0].id;
    await assert.rejects(db.query("select public.link_quick_statement($1,$2)", [secondSalaryId, bankId]));
    await db.query("delete from public.quick_transactions where id=$1", [secondSalaryId]);
    const expenseId = (await db.query("select id from public.quick_transactions where category='car_maintenance'")).rows[0].id;
    await assert.rejects(db.query("select public.link_quick_statement($1,$2)", [expenseId, bankId]));
    await assert.rejects(insert(other, "expense", "fuel", null, null, "Synthetic note"));
    await assert.rejects(insert(owner, "investment", "ppf", null, goal, "Synthetic note"));
    await assert.rejects(insert(owner, "income", "salary", null, null, "Synthetic note"));
    await assert.rejects(insert(owner, "expense", "invalid", null, null, "Synthetic note"));
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [other]);
    await db.exec("set role authenticated");
    assert.equal((await db.query("select count(*)::int as n from public.quick_transactions")).rows[0].n, 0);
    await assert.rejects(db.query("select public.unlink_quick_statement($1)", [salaryId]));
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    await db.exec("set role authenticated");
    await db.query("select public.unlink_quick_statement($1)", [salaryId]);
    await db.query("select public.link_quick_statement($1,$2)", [salaryId, bankId]);
    await db.query("update public.bank_transactions set transaction_classification='irrelevant' where id=$1", [bankId]);
    assert.equal((await db.query("select statement_transaction_id from public.quick_transactions where id=$1", [salaryId])).rows[0].statement_transaction_id, null);
    await db.query("update public.bank_transactions set transaction_classification='income' where id=$1", [bankId]);
    await db.query("select public.link_quick_statement($1,$2)", [salaryId, bankId]);
    await db.query("select public.unlink_quick_statement($1)", [salaryId]);
    await db.exec("reset role");
    await db.exec(await readFile(new URL("../supabase/migrations/20261224000200_manual_quick_statement_matching.sql", import.meta.url), "utf8"));
    await db.exec("set role authenticated");
    await db.query("update public.bank_transactions set transaction_date='2027-01-01', amount=501 where id=$1", [bankId]);
    await assert.rejects(db.query("select public.link_quick_statement($1,$2)", [salaryId, otherBankId]));
    await db.query("select public.link_quick_statement($1,$2)", [salaryId, bankId]);
    await assert.rejects(db.query("select public.link_quick_statement($1,$2)", [expenseId, bankId]));
    await db.query("update public.bank_transactions set amount=501 where id=$1", [bankId]);
    assert.equal((await db.query("select statement_transaction_id from public.quick_transactions where id=$1", [salaryId])).rows[0].statement_transaction_id, bankId);
    await db.query("update public.bank_transactions set amount=502 where id=$1", [bankId]);
    assert.equal((await db.query("select statement_transaction_id from public.quick_transactions where id=$1", [salaryId])).rows[0].statement_transaction_id, null);
    await db.query("select public.link_quick_statement($1,$2)", [expenseId, bankId]);
    await db.query("select public.unlink_quick_statement($1)", [expenseId]);
    await db.query("select public.link_quick_statement($1,$2)", [salaryId, bankId]);
    await db.query("delete from public.bank_transactions where id=$1", [bankId]);
    assert.equal((await db.query("select statement_transaction_id from public.quick_transactions where id=$1", [salaryId])).rows[0].statement_transaction_id, null);
    assert.equal((await db.query("select public.delete_all_user_transactions() as n")).rows[0].n, 3);
  } finally {
    await db.close();
  }
});
