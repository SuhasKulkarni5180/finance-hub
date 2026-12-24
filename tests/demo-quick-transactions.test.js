import test from "node:test";
import assert from "node:assert/strict";
import { deleteDemoQuickTransaction, getDemoQuickTransactions, resetDemoQuickTransactions, saveDemoQuickTransaction } from "../src/modules/demo-quick-transactions.js";
import { renderTransactions } from "../src/modules/transactions.js";

test("demo Quick Add saves, displays, deletes and resets sample entries", () => {
  resetDemoQuickTransactions();
  try {
    saveDemoQuickTransaction({ amount: "12.50", transaction_date: "2026-12-24", transaction_type: "expense",
      category: "groceries", note: "<sample>", subcategory: "", goal_id: "" });
    const [transaction] = getDemoQuickTransactions();
    assert.equal(transaction.amount, 12.5);
    const html = renderTransactions({ demo: true });
    assert.match(html, /Sample Quick Add transactions/);
    assert.match(html, /₹12\.50/);
    assert.match(html, /&lt;sample&gt;/);
    assert.doesNotMatch(html, /<sample>/);
    deleteDemoQuickTransaction(transaction.id);
    assert.equal(getDemoQuickTransactions().length, 0);
    assert.doesNotMatch(renderTransactions({ demo: true }), /Sample Quick Add transactions/);
    assert.throws(() => deleteDemoQuickTransaction(transaction.id), /not found/);
    saveDemoQuickTransaction({ amount: "1", transaction_date: "2026-12-24", transaction_type: "income",
      category: "bonus", note: "Sample" });
    resetDemoQuickTransactions();
    assert.equal(getDemoQuickTransactions().length, 0);
  } finally {
    resetDemoQuickTransactions();
  }
});

test("demo Quick Add rejects invalid values and unavailable goals", () => {
  resetDemoQuickTransactions();
  const input = { amount: "20", transaction_date: "2026-12-24", transaction_type: "investment",
    category: "sip", note: "Sample", goal_id: "missing" };
  assert.throws(() => saveDemoQuickTransaction(input), /available sample goal/);
  assert.throws(() => saveDemoQuickTransaction({ ...input, goal_id: "", amount: "-1" }), /valid positive amount/);
  assert.equal(getDemoQuickTransactions().length, 0);
});
