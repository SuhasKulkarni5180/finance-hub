import test from "node:test";
import assert from "node:assert/strict";
import { categorizeTransaction, parseCsvStatement, parseStatementDate } from "../src/lib/statement-parser.js";
import { formatTransactionDescription } from "../src/lib/transaction-description.js";
import { lockIncome, unlockIncome } from "../src/lib/income-privacy.js";
import { renderStatementPreview, renderTransactions, setTransactionsMonth, validateStatementExpenseCategories } from "../src/modules/transactions.js";

test("shortens recognizable statement narratives without discarding meaningful names or EMI numbers", () => {
  const cases = [
    ["UPI-BLINKIT-****1234@bank-123456", "BLINKIT"],
    ["FROM UPI-DONNE BIRIYANI HOUSE-****1234@bank-123456", "DONNE BIRIYANI HOUSE"],
    ["UPI-PUTTARAJU B K-****1234@bank-123456", "PUTTARAJU B K"],
    ["UPI-BISTRO-123456789", "BISTRO"],
    ["PH UPI-EKATRA CAR CARE-xxxx1234@bank", "EKATRA CAR CARE"],
    ["POLAR BEAR-****1234@bank", "POLAR BEAR"],
    ["UPI-7-ELEVEN-****1234@bank", "7-ELEVEN"],
    ["EMI 170192136 CHQ S123456", "EMI 170192136 CHQ"],
    ["UPI/123456/Swiggy, Bengaluru", "Swiggy, Bengaluru"],
    ["UPI/DR/INDB0001234/123456", "UPI/DR/INDB0001234/123456"],
    ["NEFT-123456789", "NEFT-123456789"],
    ["1234567890", "1234567890"],
    ["An unfamiliar transaction", "An unfamiliar transaction"]
  ];
  for (const [input, expected] of cases) assert.equal(formatTransactionDescription(input), expected);
  assert.equal(formatTransactionDescription("A".repeat(80)), `${"A".repeat(71)}…`);
});

test("history shows escaped short descriptions with full details, without exposing locked income", async () => {
  lockIncome();
  setTransactionsMonth("all");
  const debit = { id: "debit", transaction_date: "2026-12-01", description: "UPI-Shop <script>-****1234@bank", direction: "debit", amount: 100, category: "groceries" };
  const credit = { id: "credit", transaction_date: "2026-12-01", description: "UPI-PRIVATE PAYROLL-****1234@bank", direction: "credit", amount: 200 };
  const quick = { id: "quick", source: "quick", transaction_date: "2026-12-01", description: "UPI-Quick-****1234@bank", transaction_type: "expense", direction: "debit", amount: 20 };
  const render = () => renderTransactions({ demo: false, data: { transactions: [debit, credit, quick] } });
  try {
    let html = render();
    assert.match(html, /<strong>Shop &lt;script&gt;<\/strong>/);
    assert.match(html, /<summary>Full description<\/summary>UPI-Shop &lt;script&gt;-\*{4}1234@bank/);
    assert.doesNotMatch(html, /<script>|PRIVATE PAYROLL|\*{4}1234@bank<\/span>/);
    assert.match(html, /<strong>UPI-Quick-\*{4}1234@bank<\/strong>/);
    await unlockIncome(async () => {}, "password");
    html = render();
    assert.match(html, /data-income-value="\d+">PRIVATE PAYROLL<\/span>/);
    assert.match(html, /data-income-value="\d+">UPI-PRIVATE PAYROLL-\*{4}1234@bank<\/span>/);
    assert.equal(debit.description, "UPI-Shop <script>-****1234@bank");
  } finally {
    lockIncome();
  }
});

test("flags similar statement payments for review without changing transactions or confusing other rows", () => {
  setTransactionsMonth("all");
  const base = { transaction_date: "2026-12-01", account_label: "Bank", direction: "debit", amount: 100, category: "groceries" };
  const transactions = [
    { ...base, id: "one", description: "UPI-BLINKIT-****1234@bank-111111", reference: "ref <one>" },
    { ...base, id: "two", description: "UPI-BLINKIT-****1234@bank-222222", reference: "ref two" },
    { ...base, id: "other-account", account_label: "Other", description: "UPI-BLINKIT-****1234@bank-333333", reference: "other account" },
    { ...base, id: "other-date", transaction_date: "2026-12-02", description: "UPI-BLINKIT-****1234@bank-444444", reference: "other date" },
    { ...base, id: "quick", source: "quick", transaction_type: "expense", description: "BLINKIT", reference: "quick reference" },
    { ...base, id: "split-child", split_parent_id: "split-parent", description: "BLINKIT", reference: "split reference" }
  ];
  const before = structuredClone(transactions);
  const html = renderTransactions({ demo: false, data: { transactions } });
  assert.match(html, /Possible duplicates may be separate payments/);
  assert.match(html, /Possible duplicate · Reference: ref &lt;one&gt;/);
  assert.match(html, /Possible duplicate · Reference: ref two/);
  assert.doesNotMatch(html, /Reference: (other account|other date|quick reference|split reference)/);
  assert.deepEqual(transactions, before);
});

test("keeps potential duplicate income references private until unlocked", async () => {
  lockIncome();
  setTransactionsMonth("all");
  const base = { transaction_date: "2026-12-01", account_label: "Bank", direction: "credit", amount: 100 };
  const transactions = [
    { ...base, id: "one", description: "UPI-PAYROLL-****1234@bank-111111", reference: "PRIVATE-REF-1" },
    { ...base, id: "two", description: "UPI-PAYROLL-****1234@bank-222222", reference: "PRIVATE-REF-2" }
  ];
  const render = () => renderTransactions({ demo: false, data: { transactions } });
  try {
    const locked = render();
    assert.doesNotMatch(locked, /PRIVATE-REF|Possible duplicate/);
    await unlockIncome(async () => {}, "password");
    const unlocked = render();
    assert.match(unlocked, /Possible duplicate · Reference: PRIVATE-REF-1/);
    assert.match(unlocked, /Possible duplicate · Reference: PRIVATE-REF-2/);
  } finally {
    lockIncome();
  }
});

test("parses common bank CSV debit and credit columns with quoted descriptions", () => {
  const csv = [
    "Account statement for December",
    "Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance",
    '01/12/2026,"UPI/123456/Swiggy, Bengaluru",UPI123,01/12/2026,500.00,,4500.00',
    '02/12/2026,"SALARY CREDIT - ACME LTD",NEFT456,02/12/2026,,75000.00,79500.00',
    "TOTAL,,,,500.00,75000.00,79500.00"
  ].join("\r\n");

  const result = parseCsvStatement(csv);

  assert.equal(result.transactions.length, 2);
  assert.deepEqual(result.transactions[0], {
    transaction_date: "2026-12-01",
    description: "UPI/123456/Swiggy, Bengaluru",
    reference: "UPI123",
    direction: "debit",
    amount: 500,
    category: "eating_out"
  });
  assert.equal(result.transactions[1].direction, "credit");
  assert.equal(result.transactions[1].category, null);
  assert.equal(result.skippedRows, 1);
});

test("normalizes dates and defaults unclear transactions to the supported classifications", () => {
  assert.equal(parseStatementDate("2026-12-03"), "2026-12-03");
  assert.equal(parseStatementDate("3 Dec 2026"), "2026-12-03");
  assert.equal(parseStatementDate("31/02/2026"), null);
  assert.equal(categorizeTransaction("UPI/merchant 12983", "debit"), "ignore");
  assert.equal(categorizeTransaction("Unknown incoming transfer", "credit"), null);
  assert.equal(categorizeTransaction("NEFT own account transfer", "credit"), "ignore");
  assert.equal(categorizeTransaction("Indian Oil fuel station", "debit"), "fuel");
  assert.equal(categorizeTransaction("Car servicing", "debit"), "car_maintenance");
  assert.equal(categorizeTransaction("Society maintenance", "debit"), "personal_expenses");
  assert.equal(categorizeTransaction("Airline ticket", "debit"), "trips");
});

test("investment choices distinguish assets sharing a goal name by type", () => {
  const assets = [
    { id: "rd-1", name: "House", account_type: "rd", balance_type: "asset" },
    { id: "fd-1", name: "House", account_type: "fd", balance_type: "asset" }
  ];
  const row = { transaction_date: "2026-12-01", description: "Contribution", direction: "debit",
    amount: 100, category: null, investmentContribution: true, investment_account_id: "rd-1" };
  const goals = [{ id: "goal-1", name: "House", status: "active", target_amount: 1000,
    linked_assets: [{ financial_account_id: "rd-1" }, { financial_account_id: "fd-1" }] }];
  const preview = renderStatementPreview({ rows: [row], fileName: "test.pdf", accountLabel: "Bank",
    skippedRows: 0, accounts: assets, goals });
  assert.match(preview, /value="HOUSE · Recurring Deposit \(RD\)" data-investment-choice="account:rd-1"/);
  assert.match(preview, /value="HOUSE · Fixed Deposit \(FD\)" data-investment-choice="account:fd-1"/);
  assert.match(preview, /Linked goal: House/);
  const history = renderTransactions({ demo: false, data: { transactions: [{ ...row, id: "transaction-1" }], accounts: assets, goals } });
  assert.match(history, /value="HOUSE · Fixed Deposit \(FD\)" data-investment-choice="account:fd-1"/);

  const duplicateNames = renderStatementPreview({ rows: [row], fileName: "test.pdf", accountLabel: "Bank",
    skippedRows: 0, accounts: [...assets, { ...assets[0], id: "rd-2", name: "house" }], goals });
  assert.match(duplicateNames, /value="HOUSE · Recurring Deposit \(RD\) · account:rd-1"/);
  assert.match(duplicateNames, /value="HOUSE · Recurring Deposit \(RD\) · account:rd-2"/);
});

test("does not guess credit or debit when a single amount column has no direction", () => {
  const csv = [
    "Transaction Date,Description,Amount",
    "03-12-2026,UPI merchant,250.00"
  ].join("\n");
  assert.throws(() => parseCsvStatement(csv), /No transactions could be read/);
});

test("keeps statement uploads in the private workspace rather than the demo", () => {
  const privatePage = renderTransactions({ demo: false, data: { accounts: [], transactions: [] } });
  const demoPage = renderTransactions({ demo: true });
  const migrationPage = renderTransactions({ demo: false, data: { accounts: [], transactions: [], transactionsAvailable: false } });

  assert.match(privatePage, /id="statement-upload-form"/);
  assert.match(privatePage, /data-document-file required/);
  assert.match(privatePage, /data-remove-document hidden>Remove file/);
  assert.match(privatePage, /name="pdfPassword" type="password"/);
  assert.match(privatePage, /<select name="accountId" id="statement-bank" required>/);
  assert.match(privatePage, /Add a bank account in Settings first/);
  assert.doesNotMatch(privatePage, /<option value="other">|data-custom-bank-field/);
  assert.doesNotMatch(privatePage, /name="accountLabel"|name="accountSuffix"|Statement institution/);
  assert.match(privatePage, /id="statement-preview"/);
  assert.match(privatePage, /Files are processed on this device and are never saved/);
  assert.doesNotMatch(demoPage, /id="statement-upload-form"/);
  assert.match(demoPage, /read-only illustration/);
  assert.match(demoPage, /Credit-card bill split/);
  assert.match(demoPage, /CC BillPay/);
  assert.match(demoPage, /original payment becomes Irrelevant/);
  assert.match(demoPage, /EMI tracking/);
  assert.doesNotMatch(demoPage, /<form\b|<input\b/);
  assert.match(migrationPage, /npm run supabase:push/);
  assert.doesNotMatch(migrationPage, /id="statement-upload-form"/);
});

test("statement upload lists only saved bank asset accounts", () => {
  const html = renderTransactions({ demo: false, data: { transactions: [], accounts: [
    { id: "bank-1", name: "HDFC Bank - 1234", account_type: "savings_account", balance_type: "asset" },
    { id: "bank-2", name: "HDFC Bank - 5678", account_type: "current_account", balance_type: "asset" },
    { id: "other", name: "Other investment", account_type: "fd", balance_type: "asset" },
    { id: "loan", name: "Bank loan", account_type: "bank", balance_type: "liability" }
  ] } });
  const select = html.match(/<select name="accountId" id="statement-bank" required>([\s\S]*?)<\/select>/)?.[1];
  assert.ok(select);
  assert.match(select, /value="bank-1">HDFC Bank - 1234/);
  assert.match(select, /value="bank-2">HDFC Bank - 5678/);
  assert.doesNotMatch(select, /other|loan|ICICI/i);
});

test("statement upload prompts the user to add a bank account when none exist", () => {
  const html = renderTransactions({ demo: false, data: { transactions: [], accounts: [] } });
  assert.match(html, /<select name="accountId" id="statement-bank" required><option value="">Choose a bank account<\/option><\/select>/);
  assert.match(html, /Add a bank account in Settings first/);
});

test("renders extracted transactions as an editable review table", () => {
  const html = renderStatementPreview({
    rows: [{
      transaction_date: "2026-12-01",
      description: "UPI grocery shop",
      reference: null,
      direction: "debit",
      amount: 125,
      category: "groceries"
    }],
    fileName: "statement.pdf",
    skippedRows: 0,
    accountLabel: "Savings"
  });

  assert.match(html, /Review before saving/);
  assert.match(html, /UPI grocery shop/);
  assert.match(html, /data-preview-category="0"/);
  assert.match(html, /Save 1 transactions/);
});

test("statement review renders credit and debit entries without missing category options", () => {
  const rows = [
    { transaction_date: "2026-12-01", description: "Synthetic salary", direction: "credit", amount: 1000, category: null },
    { transaction_date: "2026-12-02", description: "Synthetic refund", direction: "credit", amount: 100, category: "ignore" },
    { transaction_date: "2026-12-03", description: "Synthetic groceries", direction: "debit", amount: 50, category: "groceries" }
  ];
  const html = renderStatementPreview({ rows, fileName: "synthetic.pdf", skippedRows: 0, accountLabel: "Bank" });
  assert.match(html, /Save 3 transactions/);
  assert.match(html, /data-preview-income-category="0"/);
  assert.match(html, /value="irrelevant" selected>Irrelevant/);
  assert.match(html, /data-preview-category="2"/);
});

test("statement review asks for a category on unrecognized expense debits", () => {
  const rows = [
    { transaction_date: "2026-12-01", description: "Unknown merchant", direction: "debit", amount: 100, category: null, transaction_classification: "expense" },
    { transaction_date: "2026-12-02", description: "Known merchant", direction: "debit", amount: 200, category: "groceries", transaction_classification: "expense" }
  ];
  const html = renderStatementPreview({ rows, fileName: "synthetic.pdf", skippedRows: 0, accountLabel: "Bank" });
  assert.match(html, /data-preview-category="0"[^>]*><option value="" selected disabled>Choose a category<\/option>/);
  assert.match(html, /data-preview-category="1"[^>]*>[\s\S]*?<option value="groceries" selected>Groceries<\/option>/);
});

test("statement import requires a valid category only for expense rows", () => {
  const expense = { direction: "debit", transaction_classification: "expense", category: null };
  const otherRows = [
    { direction: "credit", transaction_classification: "income", category: null },
    { direction: "debit", transaction_classification: "irrelevant", category: "ignore" },
    { direction: "debit", transaction_classification: "emi", liabilityPaymentSuggested: true, category: null }
  ];
  assert.throws(() => validateStatementExpenseCategories([...otherRows, expense]), /Choose an expense category/);
  expense.category = "ignore";
  assert.throws(() => validateStatementExpenseCategories([expense]), /Choose an expense category/);
  expense.category = "groceries";
  assert.doesNotThrow(() => validateStatementExpenseCategories([...otherRows, expense]));
});
