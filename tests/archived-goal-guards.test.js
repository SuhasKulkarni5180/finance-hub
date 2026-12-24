import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { renderInvestmentAssetDialog, renderInvestments } from "../src/modules/investments.js";
import { renderStatementPreview } from "../src/modules/transactions.js";
import { renderGoals, setGoalFilter, setGoalWealthFilter } from "../src/modules/goals.js";
import { calculateOverviewWealthAllocation, isGoalAchieved } from "../src/models/goals.js";
import { renderDashboard } from "../src/modules/dashboard.js";
import { renderBillSplitRow } from "../src/modules/credit-bill-split.js";
import { renderRetirement } from "../src/modules/retirement.js";

test("archived goals are excluded from investment choices and linked assets are identified", () => {
  const account = { id: "deposit", name: "Archived deposit", account_type: "rd", balance_type: "asset", balance: 100 };
  const active = { id: "active", name: "Active goal", status: "active", target_amount: 200, linked_assets: [] };
  const archived = { id: "archived", name: "Archived goal", status: "archived", target_amount: 100,
    linked_assets: [{ id: "asset", financial_account_id: "deposit", allocation_percent: 100 }] };
  const data = { goals: [active, archived], accounts: [account], holdings: [], retirementAccounts: [],
    goalAssetValues: [{ id: "asset", financial_account_id: "deposit" }] };
  const form = renderInvestmentAssetDialog(data);
  assert.match(form, /value="active"/);
  assert.doesNotMatch(form, /value="archived"/);
  const page = renderInvestments({ demo: false, data });
  assert.match(page, /class="archived-goal-investment"/);
  assert.match(page, /Archived Goal<\/span>/);
  assert.match(page, /Restore goal to manage/);
  const preview = renderStatementPreview({
    rows: [{ id: "row", description: "Synthetic debit", transaction_date: "2026-12-01",
      direction: "debit", amount: 10, category: "fuel" }],
    fileName: "synthetic.pdf", accounts: [account], goals: [active, archived]
  });
  assert.doesNotMatch(preview, /data-investment-choice="account:deposit"/);
  assert.doesNotMatch(renderBillSplitRow(data), /investment_account:deposit/);
  assert.match(renderBillSplitRow(data, { investment_account_id: "deposit", amount: 10 }),
    /investment_account:deposit" selected disabled/);
});

test("archived goal assets remain muted in broker holdings and retirement", () => {
  const holding = { id: "holding", name: "Synthetic fund", symbol: "SYN", holding_type: "mutual_fund",
    quantity: 1, average_price: 10, current_price: 15, source: "zerodha" };
  const retirement = { id: "retirement", name: "Synthetic EPF", account_type: "epf", balance: 100, monthly_contribution: 10 };
  const goal = { id: "goal", name: "Archived goal", status: "archived", target_amount: 100, current_amount: 100,
    linked_assets: [
      { id: "holding-asset", investment_holding_id: "holding", allocation_percent: 100 },
      { id: "retirement-asset", retirement_account_id: "retirement", allocation_percent: 100 }
    ] };
  const data = { goals: [goal], accounts: [], holdings: [holding], retirementAccounts: [retirement],
    goalAssetValues: goal.linked_assets };
  const investments = renderInvestments({ demo: false, data });
  assert.match(investments, /SYN · Archived Goal/);
  const retirementPage = renderRetirement({ demo: false, data });
  assert.match(retirementPage, /class="archived-goal-investment"/);
  assert.match(retirementPage, /Archived Goal<\/span>/);
  assert.match(retirementPage, /Restore goal to manage/);
  assert.doesNotMatch(retirementPage, /data-record-id="retirement"/);
});

test("investment asset total excludes muted assets and restores them on unarchive", () => {
  const data = {
    accounts: [
      { id: "shared", name: "Shared deposit", account_type: "fd", balance_type: "asset", balance: 100 },
      { id: "unassigned", name: "Other deposit", account_type: "rd", balance_type: "asset", balance: 50 }
    ],
    holdings: [{ id: "holding", name: "Fund", symbol: "FUND", holding_type: "mutual_fund",
      quantity: 2, average_price: 10, current_price: 20, source: "manual" }],
    retirementAccounts: [],
    goalAssetValues: [
      { id: "shared-asset", financial_account_id: "shared" },
      { id: "holding-asset", investment_holding_id: "holding" }
    ],
    goals: [
      { id: "active", name: "Active", status: "active", target_amount: 200,
        linked_assets: [{ id: "shared-asset", financial_account_id: "shared", allocation_percent: 50 }] },
      { id: "archived", name: "Archived", status: "archived", target_amount: 100,
        linked_assets: [
          { id: "shared-asset", financial_account_id: "shared", allocation_percent: 50 },
          { id: "holding-asset", investment_holding_id: "holding", allocation_percent: 100 }
        ] }
    ]
  };
  let html = renderInvestments({ demo: false, data });
  assert.match(html, /Investment assets<\/span><strong>₹50<\/strong><small>1 included asset · archived excluded/);
  assert.match(html, /Broker holdings<\/span><strong>₹0<\/strong>/);
  assert.equal((html.match(/class="archived-goal-investment"/g) || []).length, 2);

  data.goalAssetValues.push({ id: "other-asset", financial_account_id: "unassigned" });
  data.goals[1].linked_assets.push({ id: "other-asset", financial_account_id: "unassigned", allocation_percent: 100 });
  html = renderInvestments({ demo: false, data });
  assert.match(html, /Investment assets<\/span><strong>₹0<\/strong><small>0 included assets · archived excluded/);

  data.goals[1].status = "active";
  html = renderInvestments({ demo: false, data });
  assert.match(html, /Investment assets<\/span><strong>₹190<\/strong><small>3 tracked assets/);
  assert.doesNotMatch(html, /class="archived-goal-investment"/);
});

test("goal summaries omit the allocated assets card while retaining progress", () => {
  const data = { goals: [{ id: "a", name: "Example", status: "active", target_amount: 100, current_amount: 40, linked_assets: [] }],
    goalAssetValues: [], goalContributions: [] };
  for (const [demo, progress] of [[false, "40%"], [true, "28%"]]) {
    const html = renderGoals({ demo, data });
    const metrics = html.match(/<div class="goal-metrics">([\s\S]*?)<\/div><\/div>/)?.[1];
    assert.ok(metrics);
    assert.equal((metrics.match(/class="card metric-card"/g) || []).length, 2);
    assert.match(metrics, /Active goals/);
    assert.match(metrics, new RegExp(`Overall progress</span><strong>${progress}</strong>`));
    assert.doesNotMatch(metrics, /Allocated assets|Allocated value/);
  }
});

test("goal filters separate active, achieved and read-only archived records", () => {
  const active = { id: "a", name: "Active example", status: "active", target_amount: 100, current_amount: 40,
    linked_assets: [{ asset_name: "Example fund", asset_type: "mutual_fund", allocation_percent: 50, contribution_value: 40 }] };
  const achieved = { id: "b", name: "Achieved example", status: "active", target_amount: 100, current_amount: 100, linked_assets: [] };
  const archived = { id: "c", name: "Archived example", status: "archived", target_amount: 100, current_amount: 150,
    achieved_at: "2026-12-01T00:00:00Z", archived_at: "2026-12-02T00:00:00Z", linked_assets: [] };
  const data = { goals: [active, achieved, archived], goalContributions: [], goalAssetValues: [], cashflow: [], holdings: [] };
  try {
    setGoalFilter("active");
    let html = renderGoals({ data, demo: false });
    assert.match(html, /role="tablist" aria-label="Goal status"/);
    assert.match(html, /id="goal-tab-active"[^>]*aria-selected="true" tabindex="0"/);
    assert.match(html, /role="tabpanel" aria-labelledby="goal-tab-active"/);
    assert.equal((html.match(/role="tab"/g) || []).length, 4);
    assert.match(html, /Active Example/);
    assert.match(html, /<strong>₹100<\/strong><span>Target amount<\/span>/);
    assert.match(html, /<strong>₹40<\/strong><span>Allocated<\/span>/);
    assert.match(html, /aria-label="40% complete"/);
    assert.match(html, /data-action="toggle-goal-details" data-goal-id="a"[^>]*aria-expanded="false"/);
    assert.match(html, /data-goal-details="a" hidden/);
    assert.match(html, /EXAMPLE FUND/);
    assert.match(html, /Forecast completion:/);
    assert.match(html, /data-action="edit-goal" data-goal-id="a"/);
    assert.match(html, /data-action="archive-goal" data-goal-id="a"/);
    assert.match(html, /data-action="delete-goal" data-goal-id="a"/);
    assert.match(html, /data-action="connect">Sync Zerodha/);
    assert.doesNotMatch(html, /Achieved Example|Archived Example/);
    setGoalFilter("achieved");
    html = renderGoals({ data, demo: false });
    assert.match(html, /id="goal-tab-achieved"[^>]*aria-selected="true" tabindex="0"/);
    assert.match(html, /id="goal-tab-active"[^>]*aria-selected="false" tabindex="-1"/);
    assert.match(html, /goal-summary-card goal-summary-achieved/);
    assert.match(html, /Achieved Example/);
    assert.doesNotMatch(html, /Archived Example/);
    setGoalFilter("archived");
    html = renderGoals({ data, demo: false });
    assert.match(html, /role="tabpanel" aria-labelledby="goal-tab-archived"/);
    assert.match(html, /Archived Example/);
    assert.match(html, /1 Dec 2026/);
    assert.match(html, /2 Dec 2026/);
    assert.match(html, /data-action="restore-goal" data-goal-id="c"/);
    assert.match(html, /goal-summary-card goal-summary-archived/);
    assert.match(html, /data-goal-details="c" hidden/);
    assert.doesNotMatch(html, /data-action="edit-goal"|data-action="archive-goal"|data-action="delete-goal"/);
    setGoalFilter("all");
    html = renderGoals({ data, demo: false });
    assert.match(html, /id="goal-tab-all"[^>]*aria-selected="true" tabindex="0"/);
    assert.equal((html.match(/role="tablist"/g) || []).length, 1);
    assert.match(html, /Active Example/);
    assert.match(html, /Achieved Example/);
    assert.match(html, /Archived Example/);
  } finally {
    setGoalFilter("active");
  }
});

test("wealth filter shows legacy goals as planned and preserves lifecycle views", () => {
  const data = { goals: [
    { id: "legacy", name: "Legacy", status: "active", target_amount: 100, current_amount: 10, linked_assets: [] },
    { id: "done", name: "Finished", status: "active", wealth_type: "uncommitted", target_amount: 100, current_amount: 100, linked_assets: [] },
    { id: "old", name: "Past", status: "archived", wealth_type: "uncommitted", target_amount: 100, current_amount: 50, linked_assets: [] }
  ], goalAssetValues: [], goalContributions: [] };
  try {
    setGoalFilter("all");
    setGoalWealthFilter("uncommitted");
    let html = renderGoals({ demo: false, data });
    assert.doesNotMatch(html, /data-goal-id="legacy"/);
    assert.match(html, /goal-status-achieved">Achieved/);
    assert.match(html, /aria-label="100% complete"/);
    assert.match(html, /goal-status-archived">Archived/);
    assert.equal((html.match(/id="goal-wealth-filter"/g) || []).length, 1);
    setGoalWealthFilter("planned");
    html = renderGoals({ demo: false, data });
    assert.match(html, /data-goal-id="legacy"/);
    assert.match(html, /goal-card-footer">[\s\S]*?<\/span>Planned Wealth<\/div>/);
    assert.doesNotMatch(html, /data-goal-id="done"|data-goal-id="old"/);
  } finally {
    setGoalFilter("active");
    setGoalWealthFilter("all");
  }
});

test("underfunded goals return to active despite stale achievement metadata", () => {
  const goals = [{ id: "achieved", name: "<Future>", status: "active", achieved_at: "2026-01-01",
    target_amount: 100, current_amount: 25.5, linked_assets: [] },
  { id: "completed", name: "Previously completed", status: "completed", achievement_date_unknown: true,
    target_amount: 100, current_amount: 0, linked_assets: [] }];
  try {
    setGoalFilter("achieved");
    const data = { goals, goalAssetValues: [], goalContributions: [] };
    let html = renderGoals({ demo: false, data });
    assert.doesNotMatch(html, /goal-summary-card goal-summary-achieved/);
    setGoalFilter("active");
    html = renderGoals({ demo: false, data });
    assert.match(html, /&lt;Future&gt;/);
    assert.match(html, /Previously Completed/);
    assert.match(html, /<strong>₹25\.50<\/strong><span>Allocated<\/span>/);
    assert.match(html, /aria-label="26% complete"/);
    assert.match(html, /data-action="delete-goal" data-goal-id="achieved"/);
    goals[0].current_amount = 100;
    setGoalFilter("achieved");
    html = renderGoals({ demo: false, data });
    assert.match(html, /goal-summary-card goal-summary-achieved/);
    assert.match(html, /&lt;Future&gt;/);
  } finally {
    setGoalFilter("active");
  }
});

test("achievement compares exact funding, not rounded display progress", () => {
  const goal = { status: "active", target_amount: 24000, current_amount: 23999.99, achieved_at: "2026-01-01" };
  assert.equal(isGoalAchieved(goal), false);
  assert.equal(isGoalAchieved({ ...goal, current_amount: 24000 }), true);
  assert.equal(isGoalAchieved({ ...goal, status: "archived" }), true);
});

test("overview allocation follows goal wealth types and counts shared assets once", () => {
  const accounts = [
    { id: "shared", name: "Savings", balance_type: "asset", account_type: "savings_account", balance: 1000 },
    { id: "free", name: "Free", balance_type: "asset", account_type: "fd", balance: 500 },
    { id: "broker", balance_type: "asset", account_type: "brokerage", balance: 900 }
  ];
  const holdings = [{ id: "fund", quantity: 2, average_price: 50, current_price: 100 }];
  const retirementAccounts = [{ id: "retirement", balance: 300 }];
  const goalAssetValues = [
    { id: "shared-asset", financial_account_id: "shared", asset_type: "savings_account", current_value: 1000 },
    { id: "free-asset", financial_account_id: "free", asset_type: "fd", current_value: 500 },
    { id: "fund-asset", investment_holding_id: "fund", asset_type: "mutual_fund", current_value: 200 },
    { id: "retirement-asset", retirement_account_id: "retirement", asset_type: "epf", current_value: 300 }
  ];
  const emergency = { id: "emergency", status: "active", category: "emergency_fund", target_amount: 1000, current_amount: 250,
    linked_assets: [{ id: "shared-asset", financial_account_id: "shared", asset_type: "savings_account", contribution_value: 250, allocation_percent: 25 }] };
  const goals = [emergency, { id: "goal", status: "archived", wealth_type: "uncommitted", target_amount: 100,
    linked_assets: [{ id: "shared-asset", financial_account_id: "shared", allocation_percent: 25 }, { id: "fund-asset", investment_holding_id: "fund", allocation_percent: 50 }] },
    { id: "retirement-goal", status: "active", wealth_type: "planned", target_amount: 1000, current_amount: 150,
      linked_assets: [{ id: "retirement-asset", retirement_account_id: "retirement", allocation_percent: 50, contribution_value: 150 }] }];
  const data = { accounts, holdings, goals, retirementAccounts, goalAssetValues, liabilities: [], cashflow: [] };
  assert.deepEqual(calculateOverviewWealthAllocation(data, 2000), { planned: 400, uncommitted: 1600 });
  let html = renderDashboard({ demo: false, data });
  assert.match(html, /metric-box-label">Assets<\/div>\s*<div class="metric-box-value positive-text">₹1,700/);
  assert.match(html, /Total goal-eligible wealth<\/span>\s*<strong>₹2,000/);
  assert.match(html, /<strong>₹400 \(20%\)<\/strong>/);
  assert.match(html, /<strong>₹1,600 \(80%\)<\/strong>/);
  emergency.wealth_type = "uncommitted";
  html = renderDashboard({ demo: false, data });
  assert.match(html, /metric-box-label">Assets<\/div>\s*<div class="metric-box-value positive-text">₹1,700/);
  assert.match(html, /<strong>₹150 \(8%\)<\/strong>/);
  assert.match(html, /<strong>₹1,850 \(92%\)<\/strong>/);
  goals[1].wealth_type = "planned";
  assert.deepEqual(calculateOverviewWealthAllocation(data, 2000), { planned: 500, uncommitted: 1500 });
  goals[1].linked_assets = [];
  assert.deepEqual(calculateOverviewWealthAllocation(data, 2000), { planned: 150, uncommitted: 1850 });
  assert.deepEqual(calculateOverviewWealthAllocation({}, 0), { planned: 0, uncommitted: 0 });
});

test("wealth migration preserves existing records and validates new values", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated;
      create table public.financial_goals(id integer primary key, name text, updated_at text);
      insert into public.financial_goals values (1,'Legacy','unchanged');`);
    await db.exec(await readFile(new URL("../supabase/migrations/20261215000000_goal_wealth_type.sql", import.meta.url), "utf8"));
    let rows = (await db.query("select * from public.financial_goals where id=1")).rows;
    assert.deepEqual(rows[0], { id: 1, name: "Legacy", updated_at: "unchanged", wealth_type: null });
    await db.query("insert into public.financial_goals(id,name) values (2,'New')");
    rows = (await db.query("select wealth_type from public.financial_goals where id=2")).rows;
    assert.equal(rows[0].wealth_type, "planned");
    await assert.rejects(db.query("update public.financial_goals set wealth_type='invalid' where id=1"), /check constraint/i);
    await db.query("update public.financial_goals set wealth_type='uncommitted' where id=1");
    assert.equal((await db.query("select wealth_type from public.financial_goals where id=1")).rows[0].wealth_type, "uncommitted");
  } finally {
    await db.close();
  }
});

test("database rejects new archived goal links and contributions while preserving existing records", async () => {
  const db = new PGlite();
  const owner = "00000000-0000-4000-8000-000000000001";
  const active = "00000000-0000-4000-8000-000000000002";
  const archived = "00000000-0000-4000-8000-000000000003";
  const asset = "00000000-0000-4000-8000-000000000004";
  const account = "00000000-0000-4000-8000-000000000005";
  try {
    await db.exec(`create table public.financial_goals(id uuid, user_id uuid, status text, primary key(user_id,id));
      create table public.goal_assets(id uuid, user_id uuid, financial_account_id uuid,
        investment_holding_id uuid, retirement_account_id uuid, primary key(user_id,id));
      create table public.asset_allocations(id uuid default gen_random_uuid(), user_id uuid, goal_id uuid, goal_asset_id uuid);
      create table public.goal_contributions(user_id uuid, goal_id uuid);
      create table public.quick_transactions(id uuid default gen_random_uuid(), user_id uuid, goal_id uuid);
      create table public.bank_transactions(id uuid default gen_random_uuid(), user_id uuid, amount numeric,
        transaction_date date, investment_account_id uuid, investment_holding_id uuid, investment_retirement_account_id uuid);`);
    await db.exec(await readFile(new URL("../supabase/migrations/20261214000000_archived_goal_guards.sql", import.meta.url), "utf8"));
    await db.query("insert into public.financial_goals values ($1,$3,'active'),($2,$3,'archived')", [active, archived, owner]);
    await db.query("insert into public.goal_assets(id,user_id,financial_account_id) values ($1,$2,$3)", [asset, owner, account]);
    await assert.rejects(db.query("insert into public.asset_allocations(user_id,goal_id,goal_asset_id) values ($1,$2,$3)", [owner, archived, asset]), /archived goal/i);
    await assert.rejects(db.query("insert into public.goal_contributions values ($1,$2)", [owner, archived]), /archived goal/i);
    await assert.rejects(db.query("insert into public.quick_transactions(user_id,goal_id) values ($1,$2)", [owner, archived]), /archived goal/i);
    await db.query("update public.financial_goals set status='active' where id=$1", [archived]);
    await db.query("insert into public.asset_allocations(user_id,goal_id,goal_asset_id) values ($1,$2,$3)", [owner, archived, asset]);
    await db.query("insert into public.quick_transactions(user_id,goal_id) values ($1,$2)", [owner, archived]);
    await db.query("insert into public.bank_transactions(user_id,amount,transaction_date,investment_account_id) values ($1,10,'2026-12-01',$2)", [owner, account]);
    await db.query("update public.financial_goals set status='archived' where id=$1", [archived]);
    await assert.rejects(db.query("update public.asset_allocations set goal_id=$1 where user_id=$2", [active, owner]), /archived goal/i);
    await assert.rejects(db.query("delete from public.asset_allocations where user_id=$1", [owner]), /archived goal/i);
    await db.query("update public.quick_transactions set goal_id=goal_id where user_id=$1", [owner]);
    await assert.rejects(db.query("insert into public.bank_transactions(user_id,amount,transaction_date,investment_account_id) values ($1,10,'2026-12-02',$2)", [owner, account]), /archived goal/i);
    await assert.rejects(db.query("update public.bank_transactions set amount=20 where user_id=$1", [owner]), /archived goal/i);
    await db.query("update public.financial_goals set status='active' where id=$1", [archived]);
    await db.query("insert into public.bank_transactions(user_id,amount,transaction_date,investment_account_id) values ($1,10,'2026-12-02',$2)", [owner, account]);
  } finally {
    await db.close();
  }
});

test("goal achievements and archive dates are recorded without fabricating historical dates", async () => {
  const db = new PGlite();
  const owner = "00000000-0000-4000-8000-000000000001";
  const goal = "00000000-0000-4000-8000-000000000002";
  const legacy = "00000000-0000-4000-8000-000000000003";
  const account = "00000000-0000-4000-8000-000000000004";
  const asset = "00000000-0000-4000-8000-000000000005";
  try {
    await db.exec(`create table public.financial_goals(id uuid, user_id uuid, status text, target_amount numeric, primary key(user_id,id));
      create table public.financial_accounts(id uuid, user_id uuid, balance numeric);
      create table public.investment_holdings(id uuid, user_id uuid, quantity numeric, average_price numeric, current_price numeric);
      create table public.retirement_accounts(id uuid, user_id uuid, balance numeric);
      create table public.goal_assets(id uuid, user_id uuid, financial_account_id uuid, investment_holding_id uuid, retirement_account_id uuid);
      create table public.asset_allocations(user_id uuid, goal_id uuid, goal_asset_id uuid, allocation_percent numeric);
      create view public.goal_asset_values as
        select ga.id, ga.user_id, coalesce(fa.balance, ih.quantity * coalesce(ih.current_price, ih.average_price), ra.balance, 0) as current_value
        from public.goal_assets ga left join public.financial_accounts fa on ga.user_id=fa.user_id and ga.financial_account_id=fa.id
        left join public.investment_holdings ih on ga.user_id=ih.user_id and ga.investment_holding_id=ih.id
        left join public.retirement_accounts ra on ga.user_id=ra.user_id and ga.retirement_account_id=ra.id;`);
    await db.query("insert into public.financial_goals values ($1,$3,'active',100),($2,$3,'archived',100)", [goal, legacy, owner]);
    await db.query("insert into public.financial_accounts values ($1,$2,100)", [account, owner]);
    await db.query("insert into public.goal_assets(id,user_id,financial_account_id) values ($1,$2,$3)", [asset, owner, account]);
    await db.query("insert into public.asset_allocations values ($1,$2,$3,100)", [owner, legacy, asset]);
    await db.exec(await readFile(new URL("../supabase/migrations/20261214000100_goal_achievement_dates.sql", import.meta.url), "utf8"));
    let rows = (await db.query("select * from public.financial_goals where id=$1", [legacy])).rows;
    assert.equal(rows[0].achievement_date_unknown, true);
    assert.equal(rows[0].archive_date_unknown, true);
    assert.equal(rows[0].achieved_at, null);
    await db.query("update public.financial_accounts set balance=99 where id=$1", [account]);
    await db.query("insert into public.asset_allocations values ($1,$2,$3,100)", [owner, goal, asset]);
    assert.equal((await db.query("select achieved_at from public.financial_goals where id=$1", [goal])).rows[0].achieved_at, null);
    await db.query("update public.financial_accounts set balance=101 where id=$1", [account]);
    rows = (await db.query("select achieved_at from public.financial_goals where id=$1", [goal])).rows;
    assert.ok(rows[0].achieved_at);
    const achieved = rows[0].achieved_at;
    await db.query("update public.financial_accounts set balance=50 where id=$1", [account]);
    await db.query("update public.financial_goals set status='archived' where id=$1", [goal]);
    rows = (await db.query("select achieved_at, archived_at from public.financial_goals where id=$1", [goal])).rows;
    assert.deepEqual(rows[0].achieved_at, achieved);
    assert.ok(rows[0].archived_at);
    await assert.rejects(db.query("update public.financial_goals set target_amount=999 where id=$1", [goal]), /restore the archived goal/i);
    await assert.rejects(db.query("update public.financial_goals set status='active', target_amount=999 where id=$1", [goal]), /restore the archived goal/i);
    await assert.rejects(db.query("delete from public.financial_goals where id=$1", [goal]), /ownership can be verified/i);
    await db.query("update public.financial_goals set status='active' where id=$1", [goal]);
    rows = (await db.query("select achieved_at, archived_at from public.financial_goals where id=$1", [goal])).rows;
    assert.deepEqual(rows[0].achieved_at, achieved);
    assert.equal(rows[0].archived_at, null);
    const holdingGoal = "00000000-0000-4000-8000-000000000006";
    const holding = "00000000-0000-4000-8000-000000000007";
    const holdingAsset = "00000000-0000-4000-8000-000000000008";
    const retirementGoal = "00000000-0000-4000-8000-000000000009";
    const retirement = "00000000-0000-4000-8000-000000000010";
    const retirementAsset = "00000000-0000-4000-8000-000000000011";
    await db.query("insert into public.financial_goals(id,user_id,status,target_amount) values ($1,$3,'active',100),($2,$3,'active',100)", [holdingGoal, retirementGoal, owner]);
    await db.query("insert into public.investment_holdings values ($1,$2,10,5,5)", [holding, owner]);
    await db.query("insert into public.retirement_accounts values ($1,$2,50)", [retirement, owner]);
    await db.query("insert into public.goal_assets(id,user_id,investment_holding_id) values ($1,$2,$3)", [holdingAsset, owner, holding]);
    await db.query("insert into public.goal_assets(id,user_id,retirement_account_id) values ($1,$2,$3)", [retirementAsset, owner, retirement]);
    await db.query("insert into public.asset_allocations values ($1,$2,$3,100),($1,$4,$5,100)", [owner, holdingGoal, holdingAsset, retirementGoal, retirementAsset]);
    await db.query("update public.investment_holdings set current_price=10 where id=$1", [holding]);
    await db.query("update public.retirement_accounts set balance=110 where id=$1", [retirement]);
    const achievedCount = await db.query("select count(*)::int as n from public.financial_goals where id in ($1,$2) and achieved_at is not null", [holdingGoal, retirementGoal]);
    assert.equal(achievedCount.rows[0].n, 2);
  } finally {
    await db.close();
  }
});

test("authenticated goal lifecycle works with the complete database schema", async () => {
  const db = new PGlite();
  const owner = "00000000-0000-4000-8000-000000000001";
  const goal = "00000000-0000-4000-8000-000000000002";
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
      if (migration === "20261224162700_reconcile_goal_achievement.sql") {
        await db.query("insert into auth.users(id) values ($1)", [owner]);
        await db.query(`insert into public.financial_goals(id,user_id,name,target_amount,status,achieved_at,achievement_date_unknown)
          values ($1,$3,'Underfunded',100,'completed',now(),true),
                 ($2,$3,'Archived',100,'archived',now(),false)`,
        [goal, "00000000-0000-4000-8000-000000000003", owner]);
      }
      await db.exec(await readFile(new URL(`../supabase/migrations/${migration}`, import.meta.url), "utf8"));
    }
    const restored = (await db.query("select status,achieved_at,achievement_date_unknown from public.financial_goals where id=$1", [goal])).rows[0];
    assert.deepEqual(restored, { status: "active", achieved_at: null, achievement_date_unknown: false });
    const archived = (await db.query("select status,achieved_at from public.financial_goals where name='Archived'")).rows[0];
    assert.equal(archived.status, "archived");
    assert.ok(archived.achieved_at);
    await db.query("delete from auth.users where id=$1", [owner]);
    await db.query("insert into auth.users(id) values ($1)", [owner]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    await db.exec("set role authenticated");
    await db.query("insert into public.financial_goals(id,user_id,name,target_amount) values ($1,$2,'Synthetic goal',100)", [goal, owner]);
    const liquid = JSON.stringify({ name: "Synthetic savings", current_value: 50 });
    const savings = (await db.query("select public.save_financial_asset_with_goal('savings_account',null,$1::jsonb,null,null,false) as result", [liquid])).rows[0].result;
    assert.equal(savings.goal_id, null);
    assert.equal((await db.query("select count(*)::int as n from public.asset_allocations where user_id=$1", [owner])).rows[0].n, 0);
    await db.query("select public.save_financial_asset_with_goal('savings_account',$1,$2::jsonb,$3,null,false)", [savings.asset_id, liquid, goal]);
    assert.equal((await db.query("select count(*)::int as n from public.asset_allocations where user_id=$1", [owner])).rows[0].n, 1);
    await db.query("select public.save_financial_asset_with_goal('savings_account',$1,$2::jsonb,null,null,false)", [savings.asset_id, liquid]);
    assert.equal((await db.query("select count(*)::int as n from public.asset_allocations where user_id=$1", [owner])).rows[0].n, 0);
    await db.query("delete from public.financial_accounts where id=$1", [savings.asset_id]);
    const newAsset = JSON.stringify({ name: "New goal RD", current_value: 10 });
    const newGoal = JSON.stringify({ name: "New wealth goal", target_amount: 100, wealth_type: "uncommitted" });
    const created = (await db.query("select public.save_asset_with_wealth_goal('rd',null,$1::jsonb,null,$2::jsonb,false,null) as result", [newAsset, newGoal])).rows[0].result;
    assert.equal((await db.query("select wealth_type from public.financial_goals where id=$1", [created.goal_id])).rows[0].wealth_type, "uncommitted");
    await assert.rejects(db.query("select public.save_asset_with_wealth_goal('rd',null,$1::jsonb,null,$2::jsonb,false,$3)", [newAsset, newGoal, "00000000-0000-4000-8000-000000000099"]), /session changed/i);
    await db.query("delete from public.financial_goals where id=$1", [created.goal_id]);
    await db.query("delete from public.financial_accounts where id=$1", [created.asset_id]);
    const datedGoal = JSON.stringify({ name: "Dated goal", target_amount: 100, wealth_type: "uncommitted",
      start_date: "2026-01-01", target_date: "2030-12-31" });
    const dated = (await db.query("select public.save_asset_with_goal_dates('rd',null,$1::jsonb,null,$2::jsonb,false,null) as result",
      [newAsset, datedGoal])).rows[0].result;
    const savedDates = (await db.query("select to_char(start_date,'YYYY-MM-DD') as start_date, to_char(target_date,'YYYY-MM-DD') as target_date, wealth_type from public.financial_goals where id=$1", [dated.goal_id])).rows[0];
    assert.deepEqual(savedDates, { start_date: "2026-01-01", target_date: "2030-12-31", wealth_type: "uncommitted" });
    await db.query("update public.financial_goals set start_date='2027-01-01', target_date='2027-01-01' where id=$1", [dated.goal_id]);
    await assert.rejects(db.query("update public.financial_goals set target_date='2026-01-01' where id=$1", [dated.goal_id]), /financial_goals_date_order_check/);
    const invalidGoal = JSON.stringify({ name: "Invalid dates", target_amount: 100, start_date: "2031-01-01", target_date: "2030-01-01" });
    await assert.rejects(db.query("select public.save_asset_with_goal_dates('rd',null,$1::jsonb,null,$2::jsonb,false,null) as result", [newAsset, invalidGoal]), /financial_goals_date_order_check/);
    assert.equal((await db.query("select count(*)::int as n from public.financial_goals where name='Invalid dates'")).rows[0].n, 0);
    await db.query("delete from public.financial_goals where id=$1", [dated.goal_id]);
    await db.query("delete from public.financial_accounts where id=$1", [dated.asset_id]);
    const saveAsset = (value) => db.query(
      "select public.save_financial_asset_with_goal('rd',null,$1::jsonb,$2,null,false) as result",
      [JSON.stringify({ name: "Synthetic RD", current_value: value }), goal]);
    const account = (await saveAsset(99)).rows[0].result.asset_id;
    assert.equal((await db.query("select achieved_at from public.financial_goals where id=$1", [goal])).rows[0].achieved_at, null);
    await db.query("update public.financial_accounts set balance=100 where id=$1", [account]);
    assert.ok((await db.query("select achieved_at from public.financial_goals where id=$1", [goal])).rows[0].achieved_at);
    await db.query("update public.financial_accounts set balance=99 where id=$1", [account]);
    assert.equal((await db.query("select achieved_at from public.financial_goals where id=$1", [goal])).rows[0].achieved_at, null);
    await db.query("update public.financial_accounts set balance=100 where id=$1", [account]);
    await db.query("update public.asset_allocations set allocation_percent=50 where goal_id=$1", [goal]);
    assert.equal((await db.query("select achieved_at from public.financial_goals where id=$1", [goal])).rows[0].achieved_at, null);
    await db.query("update public.asset_allocations set allocation_percent=100 where goal_id=$1", [goal]);
    await db.query("update public.financial_goals set target_amount=101 where id=$1", [goal]);
    assert.equal((await db.query("select achieved_at from public.financial_goals where id=$1", [goal])).rows[0].achieved_at, null);
    await db.query("update public.financial_goals set target_amount=100 where id=$1", [goal]);
    await db.query("delete from public.asset_allocations where goal_id=$1", [goal]);
    assert.equal((await db.query("select achieved_at from public.financial_goals where id=$1", [goal])).rows[0].achieved_at, null);
    await db.query(`insert into public.asset_allocations(user_id,goal_id,goal_asset_id,allocation_percent)
      select user_id,$1,id,100 from public.goal_assets where financial_account_id=$2`, [goal, account]);
    assert.ok((await db.query("select achieved_at from public.financial_goals where id=$1", [goal])).rows[0].achieved_at);
    const otherGoal = "00000000-0000-4000-8000-000000000003";
    await db.query("insert into public.financial_goals(id,user_id,name,target_amount) values ($1,$2,'Other goal',100)", [otherGoal, owner]);
    await db.query("update public.asset_allocations set goal_id=$1 where goal_id=$2", [otherGoal, goal]);
    assert.equal((await db.query("select achieved_at from public.financial_goals where id=$1", [goal])).rows[0].achieved_at, null);
    assert.ok((await db.query("select achieved_at from public.financial_goals where id=$1", [otherGoal])).rows[0].achieved_at);
    await db.query("update public.asset_allocations set goal_id=$1 where goal_id=$2", [goal, otherGoal]);
    const otherAsset = (await db.query("select public.save_financial_asset_with_goal('rd',null,$1::jsonb,$2,null,false) as result",
      [JSON.stringify({ name: "Other RD", current_value: 100 }), otherGoal])).rows[0].result.asset_id;
    await db.query("delete from public.financial_accounts where id=$1", [otherAsset]);
    assert.equal((await db.query("select achieved_at from public.financial_goals where id=$1", [otherGoal])).rows[0].achieved_at, null);
    await db.query("delete from public.financial_goals where id=$1", [otherGoal]);
    await db.query("update public.financial_goals set status='archived' where id=$1", [goal]);
    await assert.rejects(saveAsset(10), /archived goal/i);
    assert.equal((await db.query("select count(*)::int as n from public.financial_accounts")).rows[0].n, 1);
    await assert.rejects(db.query(`insert into public.bank_transactions(user_id,account_label,transaction_date,description,direction,amount,category,transaction_classification,investment_account_id,dedupe_key)
      values ($1,'Bank','2026-12-01','RD','debit',10,null,'investment',$2,repeat('a',64))`, [owner, account]), /archived goal/i);
    await assert.rejects(db.query("delete from public.financial_goals where id=$1", [goal]), /ownership can be verified/i);
    await db.query("update public.financial_goals set status='active' where id=$1", [goal]);
    await saveAsset(10);
    assert.equal((await db.query("select count(*)::int as n from public.financial_accounts")).rows[0].n, 2);
    await db.query("update public.financial_goals set status='archived' where id=$1", [goal]);
    await db.exec("reset role");
    await db.query("delete from auth.users where id=$1", [owner]);
    assert.equal((await db.query("select count(*)::int as n from public.financial_goals")).rows[0].n, 0);
  } finally {
    await db.close();
  }
});
