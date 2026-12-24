import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { isCreditBill, markCreditBillForImport, validateBillSplit } from "../src/models/credit-bill-split.js";
import { suggestQuickStatementMatches } from "../src/models/quick-statement-matching.js";
import { summarizeTransactions } from "../src/models/finance.js";
import { calculateFinancialHealth } from "../src/models/financial-health.js";
import { renderStatementPreview, renderTransactions, setTransactionsMonth } from "../src/modules/transactions.js";
import { renderBillSplitDialog } from "../src/modules/credit-bill-split.js";
import { parseCsvStatement } from "../src/lib/statement-parser.js";
import { applyRememberedStatementCategories, rememberStatementClassification } from "../src/lib/statement-category-memory.js";

test("scanned credit-card debits default to irrelevant and can be split after saving", async () => {
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const values = new Map();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (key) => values.get(key) || null, setItem: (key, value) => values.set(key, value) }
  });
  try {
    const { transactions } = parseCsvStatement([
      "Date,Description,Debit,Credit",
      "01/12/2026,CC BillPay EMI Fuel,100,",
      "02/12/2026,CC BillPay refund,,50",
      "03/12/2026,Fuel station,20,"
    ].join("\n"));
    const [bill, credit, expense] = transactions;
    await rememberStatementClassification(bill.description, { type: "protection", value: "health_insurance" });
    assert.equal(markCreditBillForImport(bill), true);
    assert.equal(markCreditBillForImport(credit), false);
    assert.equal(markCreditBillForImport(expense), false);
    await applyRememberedStatementCategories(transactions);
    assert.equal(bill.category, "ignore");
    assert.equal(bill.transaction_classification, "irrelevant");
    assert.equal(bill.protection_category, undefined);
    assert.equal(expense.category, "fuel");
    assert.equal(summarizeTransactions([bill, expense]).cashOutflow, 20);
    const preview = renderStatementPreview({ rows: transactions, fileName: "sample.pdf", accountLabel: "Bank" });
    assert.match(preview, /value="irrelevant" selected>Irrelevant<\/option>/);
    assert.match(preview, /After saving, use Split under Irrelevant transactions to allocate it later/);
    assert.equal((preview.match(/Credit-card bill detected/g) || []).length, 1);
    setTransactionsMonth("all");
    const history = renderTransactions({ data: { transactions: [{ ...bill, id: "bill", account_label: "Bank" }] } });
    assert.match(history, /Irrelevant transactions/);
    assert.match(history, /data-bill-split="bill">Split/);
    assert.match(history, /Excluded from totals\. Use Split to allocate this bill later/);
  } finally {
    if (previousStorage) Object.defineProperty(globalThis, "localStorage", previousStorage);
    else delete globalThis.localStorage;
  }
});

test("credit-card split uses the displayed whole-rupee minimum and identifies bill keywords", () => {
  assert.equal(isCreditBill({ direction: "debit", description: "BIL/cc billpay-7014" }), true);
  assert.equal(isCreditBill({ direction: "credit", description: "CC BillPay" }), false);
  assert.equal(isCreditBill({ direction: "debit", description: "CC BillPay", split_parent_id: "p" }), false);
  const rows = [{ kind: "expense", target: "fuel", amount: "2030" }, { kind: "expense", target: "groceries", amount: "7000" }];
  assert.equal(validateBillSplit("9030.49", rows), rows);
  assert.equal(validateBillSplit("9029.50", rows), rows);
  assert.throws(() => validateBillSplit("9030.50", rows), /displayed payment/);
  assert.doesNotThrow(() => validateBillSplit("9030.50", [{ ...rows[0], amount: "9030.50" }]));
  assert.throws(() => validateBillSplit("9030.49", [{ ...rows[0], amount: "2029.99" }, rows[1]]), /displayed payment/);
  assert.doesNotThrow(() => validateBillSplit("9030.49", [{ ...rows[0], amount: "10000" }]));
  assert.throws(() => validateBillSplit("9030", [{ ...rows[0], amount: "9030.001" }]), /valid amount/);
  assert.throws(() => validateBillSplit("1", [{ kind: "emi", target: "loan", amount: "0.50" },
    { kind: "emi", target: "loan", amount: "0.50" }]), /same liability/);
});

test("split selector offers existing liabilities for EMI and explains when none are available", () => {
  const payment = { amount: 100 };
  const available = renderBillSplitDialog(payment, [], { liabilities: [{ id: "loan", name: "<Phone>" }] });
  assert.match(available, /<optgroup label="EMI · existing liability"><option value="emi:loan">&lt;Phone&gt;<\/option>/);
  assert.match(available, /choose its existing liability under EMI/);
  assert.match(available, /value="irrelevant:ignore">Irrelevant<\/option>/);
  assert.match(available, /Irrelevant allocations count toward the split but are excluded from financial totals/);
  assert.match(renderBillSplitDialog(payment, [{ amount: 100, category: "ignore", transaction_classification: "irrelevant" }], {}),
    /value="irrelevant:ignore" selected/);
  const empty = renderBillSplitDialog(payment, [], { liabilities: [] });
  assert.match(empty, /<optgroup label="EMI · existing liability"><option disabled>No liability available<\/option>/);
  assert.match(empty, /first add its liability in Liabilities/);
  const unavailable = renderBillSplitDialog(payment, [], { liabilityPaymentsAvailable: false, liabilities: [{ id: "loan", name: "Phone" }] });
  assert.match(unavailable, /EMI allocations require the latest database migration/);
  assert.doesNotMatch(unavailable, /value="emi:loan"/);
  assert.match(renderBillSplitDialog(payment, [], {}), /Liabilities could not be loaded/);
});

test("bill allocations appear once and are not offered for Quick Add matching", () => {
  setTransactionsMonth("all");
  const parent = { id: "p", direction: "debit", description: "CC BillPay", account_label: "Bank",
    category: "ignore", transaction_classification: "irrelevant", transaction_date: "2026-12-01", amount: 100 };
  const expense = { ...parent, id: "child", split_parent_id: "p", category: "fuel", transaction_classification: "expense", amount: 40 };
  const emi = { ...expense, id: "emi", category: null, transaction_classification: "emi", liability_id: "loan", amount: 60 };
  const quick = { id: "q", source: "quick", direction: "debit", transaction_type: "expense", transaction_date: "2026-12-01", amount: 40 };
  assert.equal(suggestQuickStatementMatches([parent, expense, emi, quick]).length, 0);
  assert.deepEqual(summarizeTransactions([parent, expense, emi]), {
    income: 0, expenses: 40, loanPayments: 60, investmentContributions: 0, protectionPremiums: 0, cashOutflow: 100
  });
  assert.equal(calculateFinancialHealth({ transactions: [parent, expense, emi],
    liabilities: [{ id: "loan", name: "Phone", emi_amount: 60 }] }, new Date(2026, 11, 12)).parts[2].score, 25);
  const data = { transactions: [parent, expense, emi], liabilities: [{ id: "loan", name: "Phone" }],
    accounts: [], holdings: [], retirementAccounts: [], goals: [], transactionsAvailable: true };
  const html = renderTransactions({ demo: false, data });
  assert.match(html, /data-bill-split="p">Edit split/);
  assert.equal((html.match(/data-view-bill-split="p">View split/g) || []).length, 2);
  assert.equal((html.match(/data-bill-split="p">Edit split/g) || []).length, 1);
  assert.match(html, /data-bill-split-original="p"/);
  assert.match(html, /Bill split allocation/);
  assert.match(renderBillSplitDialog(parent, [expense, emi], data), /emi:loan" selected/);
  const unsplitExpense = { ...parent, category: "fuel", transaction_classification: "expense" };
  assert.match(renderTransactions({ demo: false, data: { ...data, transactions: [unsplitExpense] } }), /data-bill-split="p">Split/);
});

test("the original payment shows only its saved allocation breakdown with precise amounts", () => {
  setTransactionsMonth("all");
  const parent = { id: "p", direction: "debit", description: "CC BillPay", account_label: "Bank",
    category: "ignore", transaction_classification: "irrelevant", transaction_date: "2026-12-01", amount: 100 };
  const allocation = (id, fields) => ({ ...parent, id, split_parent_id: "p", category: null, ...fields });
  const rows = [
    parent,
    allocation("one", { category: "fuel", transaction_classification: "expense", amount: 10.25 }),
    allocation("two", { liability_id: "loan", transaction_classification: "emi", amount: 20 }),
    allocation("three", { investment_account_id: "asset", transaction_classification: "investment", amount: 30 }),
    allocation("four", { protection_category: "health_insurance", transaction_classification: "protection", amount: 29.75 }),
    allocation("five", { category: "ignore", transaction_classification: "irrelevant", amount: 10 }),
    { ...parent, id: "other", description: "CC BillPay second" },
    allocation("other-child", { split_parent_id: "other", category: "trips", transaction_classification: "expense", amount: 100 })
  ];
  const data = { transactions: rows, liabilities: [{ id: "loan", name: "<Phone>" }],
    accounts: [{ id: "asset", name: "Deposit", account_type: "rd", balance_type: "asset" }],
    holdings: [], retirementAccounts: [], goals: [], transactionsAvailable: true };
  const html = renderTransactions({ demo: false, data });
  const parentRow = html.match(/<tr[^>]*>[\s\S]*?<\/tr>/g).find((row) => row.includes("CC BillPay</strong>") && row.includes("Split payment"));
  assert.match(parentRow, /Expense · Fuel<\/span><strong>₹10\.25/);
  assert.match(parentRow, /EMI · &lt;Phone&gt;<\/span><strong>₹20/);
  assert.match(parentRow, /Investment · DEPOSIT · Recurring Deposit \(RD\)<\/span><strong>₹30/);
  assert.match(parentRow, /Protection · Health Insurance<\/span><strong>₹29\.75/);
  assert.match(parentRow, /Irrelevant<\/span><strong>₹10/);
  assert.doesNotMatch(parentRow, /Trips|<Phone>/);
  assert.match(html, /data-view-bill-split="other">View split/);
  assert.match(html, /data-bill-split-original="other"/);
  data.transactions = [parent];
  assert.doesNotMatch(renderTransactions({ demo: false, data }), /Bill split breakdown/);
});

test("PostgreSQL saves, replaces and removes bill splits atomically with ownership and balance protection", async () => {
  const db = new PGlite();
  const owner = "00000000-0000-4000-8000-000000000001";
  const other = "00000000-0000-4000-8000-000000000002";
  const parent = "00000000-0000-4000-8000-000000000003";
  const loan = "00000000-0000-4000-8000-000000000004";
  const asset = "00000000-0000-4000-8000-000000000005";
  const foreignAsset = "00000000-0000-4000-8000-000000000006";
  const allocations = [
    { kind: "expense", target: "fuel", amount: "200.00" },
    { kind: "emi", target: loan, amount: "300.00" },
    { kind: "investment_account", target: asset, amount: "400.00" },
    { kind: "protection", target: "health_insurance", amount: "100.00" }
  ];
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
    await db.query(`insert into public.liabilities(id,user_id,category,name,original_loan_amount,outstanding_principal,emi_amount)
      values ($1,$2,'credit_card_emi','Phone',3000,3000,300)`, [loan, owner]);
    await db.query(`insert into public.financial_accounts(id,user_id,name,account_type,balance)
      values ($1,$2,'Deposit','rd',1000),($3,$4,'Other','rd',1000)`, [asset, owner, foreignAsset, other]);
    await db.query(`insert into public.bank_transactions(id,user_id,account_label,transaction_date,description,direction,amount,category,transaction_classification,dedupe_key)
      values ($1,$2,'Bank','2026-12-01','CC BillPay','debit',1000,'fuel','expense',repeat('a',64))`, [parent, owner]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    await db.exec("set role authenticated");
    const saveFor = (id, items) => db.query("select public.save_credit_bill_split_whole($1,$2::jsonb)", [id, JSON.stringify(items)]);
    const save = (items) => saveFor(parent, items);
    const balances = async () => ({
      loan: Number((await db.query("select outstanding_principal from public.liabilities where id=$1", [loan])).rows[0].outstanding_principal),
      asset: Number((await db.query("select balance from public.financial_accounts where id=$1", [asset])).rows[0].balance)
    });
    await assert.rejects(save(allocations.slice(1)), /displayed payment/);
    assert.deepEqual((await db.query("select category, transaction_classification from public.bank_transactions where id=$1", [parent])).rows[0],
      { category: "fuel", transaction_classification: "expense" });
    await assert.rejects(save(allocations.map((x, i) => i === 2 ? { ...x, target: foreignAsset } : x)));
    assert.deepEqual((await db.query("select category, transaction_classification from public.bank_transactions where id=$1", [parent])).rows[0],
      { category: "fuel", transaction_classification: "expense" });
    await save(allocations);
    assert.deepEqual((await db.query("select category, transaction_classification from public.bank_transactions where id=$1", [parent])).rows[0],
      { category: "ignore", transaction_classification: "irrelevant" });
    assert.deepEqual(await balances(), { loan: 2700, asset: 1400 });
    const children = (await db.query("select * from public.bank_transactions where split_parent_id=$1", [parent])).rows;
    assert.equal(children.length, 4);
    assert.deepEqual(summarizeTransactions(children), { income: 0, expenses: 200, loanPayments: 300,
      investmentContributions: 400, protectionPremiums: 100, cashOutflow: 1000 });
    const mixed = [
      { kind: "expense", target: "fuel", amount: "500" },
      { kind: "expense", target: "eating_out", amount: "200" },
      { kind: "irrelevant", target: "ignore", amount: "300" }
    ];
    const mixedParent = "00000000-0000-4000-8000-000000000014";
    await db.query(`insert into public.bank_transactions(id,user_id,account_label,transaction_date,description,direction,amount,category,transaction_classification,dedupe_key)
      values ($1,$2,'Bank','2026-12-01','CC BillPay mixed','debit',1000,'ignore','irrelevant',repeat('1',64))`, [mixedParent, owner]);
    const saveMixed = (items) => db.query("select public.save_credit_bill_split_irrelevant($1,$2::jsonb)", [mixedParent, JSON.stringify(items)]);
    await saveMixed(mixed);
    let mixedChildren = (await db.query("select * from public.bank_transactions where split_parent_id=$1", [mixedParent])).rows;
    assert.equal(mixedChildren.length, 3);
    const ignored = mixedChildren.find((item) => item.transaction_classification === "irrelevant");
    assert.equal(ignored.category, "ignore");
    assert.equal(Number(ignored.amount), 300);
    assert.deepEqual(summarizeTransactions(mixedChildren), { income: 0, expenses: 700, loanPayments: 0,
      investmentContributions: 0, protectionPremiums: 0, cashOutflow: 700 });
    await saveMixed(mixed);
    mixedChildren = (await db.query("select * from public.bank_transactions where split_parent_id=$1", [mixedParent])).rows;
    assert.equal(mixedChildren.find((item) => item.transaction_classification === "irrelevant").id, ignored.id);
    await assert.rejects(saveMixed([mixed[0], mixed[1], { ...mixed[2], target: "fuel" }]), /valid irrelevant/);
    await assert.rejects(saveMixed(mixed.slice(0, 2)), /displayed payment/);
    await saveMixed([mixed[0], mixed[1], { kind: "expense", target: "groceries", amount: "300" }]);
    assert.equal(summarizeTransactions((await db.query("select * from public.bank_transactions where split_parent_id=$1", [mixedParent])).rows).expenses, 1000);
    await saveMixed([]);
    assert.equal((await db.query("select * from public.bank_transactions where split_parent_id=$1", [mixedParent])).rows.length, 0);
    assert.deepEqual(await balances(), { loan: 2700, asset: 1400 });
    await assert.rejects(save(allocations.slice(1)), /displayed payment/);
    await assert.rejects(save(allocations.map((item, index) => index ? item : { ...item, amount: "200.001" })), /valid amount/);
    await assert.rejects(save(allocations.map((item, index) => index ? item : { ...item, target: "ignore" })), /valid expense/);
    await assert.rejects(save(allocations.map((x, i) => i === 2 ? { ...x, target: foreignAsset } : x)));
    await assert.rejects(save([{ kind: "emi", target: loan, amount: "500" },
      { kind: "emi", target: loan, amount: "500" }]), /same liability/);
    await assert.rejects(db.query("delete from public.bank_transactions where id=$1", [children[0].id]), /displayed payment/);
    await assert.rejects(db.query("update public.bank_transactions set category='fuel', transaction_classification='expense' where id=$1", [parent]), /Edit or remove/);
    const expense = children.find((item) => item.category === "fuel");
    const quick = await db.query(`insert into public.quick_transactions(user_id,transaction_date,amount,transaction_type,category,note)
      values ($1,'2026-12-01',200,'expense','fuel','Synthetic note') returning id`, [owner]);
    await assert.rejects(db.query("select public.link_quick_statement($1,$2)", [quick.rows[0].id, expense.id]), /Bill splits/);
    assert.deepEqual(await balances(), { loan: 2700, asset: 1400 });
    await db.query("update public.liabilities set interest_rate=12 where id=$1", [loan]);
    await save(allocations);
    assert.deepEqual(await balances(), { loan: 2700, asset: 1400 });
    assert.deepEqual((await db.query("select id from public.bank_transactions where split_parent_id=$1 order by id", [parent])).rows.map((x) => x.id),
      children.map((x) => x.id).sort());
    await db.query("update public.financial_accounts set balance=100 where id=$1", [asset]);
    await assert.rejects(save([]), /balance is too low/);
    assert.deepEqual(await balances(), { loan: 2700, asset: 100 });
    await db.query("update public.financial_accounts set balance=1400 where id=$1", [asset]);
    const revised = allocations.map((item, index) => index === 0 ? { ...item, amount: "250" }
      : index === 2 ? { ...item, amount: "350" } : item);
    await save(revised);
    assert.deepEqual(await balances(), { loan: 2700, asset: 1350 });
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [other]);
    await db.exec("set role authenticated");
    await assert.rejects(save(allocations), /Choose a credit-card/);
    await assert.rejects(saveMixed(mixed), /Choose a credit-card/);
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    await db.exec("set role authenticated");
    await save([]);
    assert.deepEqual(await balances(), { loan: 3000, asset: 1000 });
    assert.equal(Number((await db.query("select count(*) as n from public.bank_transactions where split_parent_id=$1", [parent])).rows[0].n), 0);
    assert.equal((await db.query("select transaction_classification from public.bank_transactions where id=$1", [parent])).rows[0].transaction_classification, "irrelevant");
    await save(allocations);
    assert.deepEqual(await balances(), { loan: 2730, asset: 1400 });
    await db.query("delete from public.bank_transactions where id=$1", [parent]);
    assert.deepEqual(await balances(), { loan: 3000, asset: 1000 });
    const previousSplit = "00000000-0000-4000-8000-000000000007";
    await db.query(`insert into public.bank_transactions(id,user_id,account_label,transaction_date,description,direction,amount,category,transaction_classification,dedupe_key)
      values ($1,$2,'Bank','2026-12-01','CC BillPay prior','debit',100,'ignore','expense',repeat('b',64))`, [previousSplit, owner]);
    const fullExpense = [{ kind: "expense", target: "fuel", amount: "100" }];
    await db.query("select public.save_credit_bill_split($1,$2::jsonb)", [previousSplit, JSON.stringify(fullExpense)]);
    await saveFor(previousSplit, fullExpense);
    assert.deepEqual((await db.query("select category,transaction_classification from public.bank_transactions where id=$1", [previousSplit])).rows[0],
      { category: "ignore", transaction_classification: "irrelevant" });
    const previousInvestment = "00000000-0000-4000-8000-000000000008";
    await db.query(`insert into public.bank_transactions(id,user_id,account_label,transaction_date,description,direction,amount,category,transaction_classification,investment_account_id,dedupe_key)
      values ($1,$2,'Bank','2026-12-01','CC BillPay investment','debit',100,null,'investment',$3,repeat('c',64))`, [previousInvestment, owner, asset]);
    assert.deepEqual(await balances(), { loan: 3000, asset: 1100 });
    await assert.rejects(saveFor(previousInvestment, [{ kind: "investment_account", target: foreignAsset, amount: "100" }]));
    assert.deepEqual(await balances(), { loan: 3000, asset: 1100 });
    assert.equal((await db.query("select investment_account_id from public.bank_transactions where id=$1", [previousInvestment])).rows[0].investment_account_id, asset);
    await db.query("update public.financial_accounts set balance=50 where id=$1", [asset]);
    await assert.rejects(saveFor(previousInvestment, fullExpense), /balance is too low/);
    assert.equal((await db.query("select transaction_classification from public.bank_transactions where id=$1", [previousInvestment])).rows[0].transaction_classification, "investment");
    await db.query("update public.financial_accounts set balance=1100 where id=$1", [asset]);
    await saveFor(previousInvestment, fullExpense);
    assert.deepEqual(await balances(), { loan: 3000, asset: 1000 });
    const previousEmi = "00000000-0000-4000-8000-000000000009";
    await db.query(`insert into public.bank_transactions(id,user_id,account_label,transaction_date,description,direction,amount,category,transaction_classification,liability_id,dedupe_key)
      values ($1,$2,'Bank','2026-12-01','CC BillPay EMI','debit',300,null,'emi',$3,repeat('d',64))`, [previousEmi, owner, loan]);
    assert.deepEqual(await balances(), { loan: 2730, asset: 1000 });
    await saveFor(previousEmi, [{ kind: "emi", target: loan, amount: "300" }]);
    assert.deepEqual(await balances(), { loan: 2730, asset: 1000 });
    assert.equal((await db.query("select transaction_classification from public.bank_transactions where id=$1", [previousEmi])).rows[0].transaction_classification, "irrelevant");
    const linkedParent = "00000000-0000-4000-8000-000000000010";
    await db.query(`insert into public.bank_transactions(id,user_id,account_label,transaction_date,description,direction,amount,category,transaction_classification,dedupe_key)
      values ($1,$2,'Bank','2026-12-01','CC BillPay matched','debit',200,'fuel','expense',repeat('e',64))`, [linkedParent, owner]);
    await db.query("select public.link_quick_statement($1,$2)", [quick.rows[0].id, linkedParent]);
    await assert.rejects(saveFor(linkedParent, [{ kind: "expense", target: "fuel", amount: "200" }]), /Unlink the Quick Add/);
    assert.equal((await db.query("select statement_transaction_id from public.quick_transactions where id=$1", [quick.rows[0].id])).rows[0].statement_transaction_id, linkedParent);
    assert.equal((await db.query("select transaction_classification from public.bank_transactions where id=$1", [linkedParent])).rows[0].transaction_classification, "expense");
    const roundedParent = "00000000-0000-4000-8000-000000000011";
    const roundedLoan = "00000000-0000-4000-8000-000000000012";
    await db.query(`insert into public.liabilities(id,user_id,category,name,original_loan_amount,outstanding_principal,emi_amount)
      values ($1,$2,'credit_card_emi','Synthetic phone',15000,15000,7000)`, [roundedLoan, owner]);
    await db.query(`insert into public.bank_transactions(id,user_id,account_label,transaction_date,description,direction,amount,category,transaction_classification,dedupe_key)
      values ($1,$2,'Bank','2026-12-01','CC BillPay rounded','debit',9030.49,'fuel','expense',repeat('f',64))`, [roundedParent, owner]);
    const roundedParts = [{ kind: "expense", target: "fuel", amount: "2030" },
      { kind: "emi", target: roundedLoan, amount: "7000" }];
    await assert.rejects(saveFor(roundedParent, [{ ...roundedParts[0], amount: "2029.99" }, roundedParts[1]]), /displayed payment/);
    await saveFor(roundedParent, roundedParts);
    assert.equal(Number((await db.query("select outstanding_principal from public.liabilities where id=$1", [roundedLoan])).rows[0].outstanding_principal), 8000);
    await saveFor(roundedParent, [{ ...roundedParts[0], amount: "3000" }, roundedParts[1]]);
    const roundedRows = (await db.query("select * from public.bank_transactions where id=$1 or split_parent_id=$1", [roundedParent])).rows;
    assert.equal(summarizeTransactions(roundedRows).cashOutflow, 10000);
    const fuel = roundedRows.find((row) => row.category === "fuel");
    await assert.rejects(db.query("update public.bank_transactions set amount=2029.99 where id=$1", [fuel.id]), /displayed payment/);
    await saveFor(roundedParent, [{ kind: "expense", target: "fuel", amount: "10000" }]);
    assert.equal(Number((await db.query("select outstanding_principal from public.liabilities where id=$1", [roundedLoan])).rows[0].outstanding_principal), 15000);
    const roundedUpParent = "00000000-0000-4000-8000-000000000013";
    await db.query(`insert into public.bank_transactions(id,user_id,account_label,transaction_date,description,direction,amount,category,transaction_classification,dedupe_key)
      values ($1,$2,'Bank','2026-12-01','CC BillPay rounded up','debit',9030.50,'ignore','irrelevant',repeat('0',64))`, [roundedUpParent, owner]);
    await assert.rejects(saveFor(roundedUpParent, [{ kind: "expense", target: "fuel", amount: "9030" }]), /displayed payment/);
    await saveFor(roundedUpParent, [{ kind: "expense", target: "fuel", amount: "9030.50" }]);
    await saveFor(roundedUpParent, [{ kind: "expense", target: "fuel", amount: "9031" }]);
  } finally {
    await db.close();
  }
});
