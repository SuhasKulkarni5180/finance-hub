import test from "node:test";
import assert from "node:assert/strict";
import { applyDemoAction, deleteDemoQuickTransaction, getDemoActionsState, renderDemoActions, renderDemoPassbookForm, renderDemoRecordForm, resetDemoActions, saveDemoQuickTransaction, saveDemoSplit, updateDemoClassification, updateDemoPassbook, updateDemoQuickMatch, updateDemoRecord } from "../src/modules/demo-actions.js";
import { deleteDemoLiability, renderLiabilities, resetDemoLiabilities, saveDemoLiability } from "../src/modules/liabilities.js";
import { deleteDemoPolicy, renderProtection, resetDemoPolicies, saveDemoPolicy } from "../src/modules/protection.js";
import { renderGoals, resetDemoGoals, saveDemoGoal } from "../src/modules/goals.js";
import { getDemoInvestmentData, resetDemoInvestments, saveDemoInvestment } from "../src/modules/demo-investments.js";
import { renderInvestments } from "../src/modules/investments.js";
import { renderRetirement } from "../src/modules/retirement.js";

test("sample statement splitting validates allocations and marks only the sample bill irrelevant", () => {
  resetDemoActions();
  assert.throws(() => saveDemoSplit([{ kind: "expense", target: "fuel", amount: "9030" }]), /Load the sample statement/);
  applyDemoAction("statement");
  assert.equal(getDemoActionsState().transactions.length, 3);
  assert.equal(getDemoActionsState().transactions[1].transaction_classification, "irrelevant");
  assert.match(renderDemoActions("expenses"), /Irrelevant · split later/);
  assert.throws(() => applyDemoAction("statement"), /already loaded/);
  assert.throws(() => saveDemoSplit([{ kind: "expense", target: "fuel", amount: "1" }]), /displayed payment amount/);
  assert.throws(() => saveDemoSplit([{ kind: "emi", target: "sample-phone", amount: "9030" }]), /available category/);
  applyDemoAction("loan");
  saveDemoSplit([
    { kind: "expense", target: "groceries", amount: "7000" },
    { kind: "emi", target: "sample-phone", amount: "2030" }
  ]);
  assert.match(renderDemoActions("expenses"), /Irrelevant \(split\)/);
  assert.match(renderDemoActions("expenses"), /Sample phone loan EMI/);
  assert.match(renderDemoActions("overview"), /Sample expenses: ₹7,500 · EMI: ₹2,030/);
  updateDemoClassification("sample-0", "expense:ignore");
  assert.match(renderDemoActions("overview"), /Sample expenses: ₹7,000 · EMI: ₹2,030/);
  assert.throws(() => updateDemoClassification("sample-1", "expense:fuel"), /cannot be classified/);
  assert.match(renderDemoActions("liabilities"), /₹29,970 estimated outstanding/);
  updateDemoRecord("loan", { name: "Loan", outstanding: "32000", emi: "2030", interest: "12" });
  assert.match(renderDemoActions("liabilities"), /₹30,290 estimated outstanding/);
  assert.throws(() => applyDemoAction("remove-loan"), /split first/);
  applyDemoAction("clear-split");
  assert.doesNotMatch(renderDemoActions("expenses"), /Irrelevant \(split\)/);
  applyDemoAction("remove-loan");
  resetDemoActions();
  assert.equal(getDemoActionsState().transactions.length, 0);
  assert.equal(getDemoActionsState().allocations.length, 0);
});

test("sample bill splits exclude irrelevant allocations from totals", () => {
  resetDemoActions();
  applyDemoAction("statement");
  saveDemoSplit([
    { kind: "expense", target: "fuel", amount: "5000" },
    { kind: "expense", target: "eating_out", amount: "1030" },
    { kind: "irrelevant", target: "ignore", amount: "3000" }
  ]);
  assert.match(renderDemoActions("expenses"), /Irrelevant: ₹3,000/);
  assert.match(renderDemoActions("overview"), /Sample expenses: ₹6,530/);
  resetDemoActions();
});

test("sample classifications update relevant totals and protect linked records", () => {
  resetDemoActions();
  applyDemoAction("statement");
  assert.throws(() => updateDemoClassification("sample-0", "emi:sample-phone"), /available category/);
  applyDemoAction("loan");
  updateDemoClassification("sample-0", "emi:sample-phone");
  assert.match(renderDemoActions("overview"), /Sample expenses: ₹0 · EMI: ₹500/);
  assert.match(renderDemoActions("liabilities"), /₹31,500 estimated outstanding/);
  assert.throws(() => applyDemoAction("remove-loan"), /classifications/);
  updateDemoClassification("sample-0", "protection:health_insurance");
  assert.match(renderDemoActions("overview"), /Protection: ₹500/);
  applyDemoAction("remove-loan");
  applyDemoAction("goal");
  applyDemoAction("deposits");
  updateDemoClassification("sample-0", "investment_account:sample-rd");
  assert.match(renderDemoActions("investments"), /Sample RD ₹1,00,500/);
  assert.throws(() => applyDemoAction("remove-deposits"), /classifications/);
  updateDemoClassification("sample-0", "expense:groceries");
  applyDemoAction("remove-deposits");
  resetDemoActions();
});

test("sample statement credits can be classified as income or ignored", () => {
  resetDemoActions();
  applyDemoAction("statement");
  assert.throws(() => updateDemoClassification("sample-2", "expense:groceries"), /available category/);
  updateDemoClassification("sample-2", "income:salary");
  assert.match(renderDemoActions("expenses"), /value="income:salary" selected/);
  assert.match(renderDemoActions("overview"), /Sample income: ₹60,000/);
  updateDemoClassification("sample-2", "income:irrelevant");
  assert.match(renderDemoActions("overview"), /Sample income: ₹0/);
  updateDemoClassification("sample-2", "income:bonus");
  assert.match(renderDemoActions("overview"), /Sample income: ₹60,000/);
  resetDemoActions();
});

test("sample passbook review updates only the sample EPF balance", () => {
  resetDemoActions();
  assert.throws(() => renderDemoPassbookForm(), /Add the sample EPF/);
  applyDemoAction("epf");
  assert.match(renderDemoPassbookForm(), /value="550000"/);
  updateDemoPassbook("550000");
  assert.match(renderDemoActions("retirement"), /₹5,50,000 balance and ₹10,000 monthly/);
  assert.throws(() => updateDemoPassbook("-1"), /valid balance/);
  resetDemoActions();
});

test("broker sync simulation uses sample values and can be removed", () => {
  resetDemoActions();
  applyDemoAction("broker-sync");
  assert.match(renderDemoActions("investments"), /No broker is connected/);
  assert.match(renderDemoActions("overview"), /Sample assets: ₹50,000/);
  applyDemoAction("broker-remove");
  assert.match(renderDemoActions("overview"), /Sample assets: ₹0/);
  resetDemoActions();
});

test("demo page records can be edited and reset without changing the initial samples", () => {
  resetDemoLiabilities();
  resetDemoPolicies();
  resetDemoGoals();
  saveDemoLiability("", { name: "Sample vehicle loan", category: "car_loan", original_loan_amount: 50000, outstanding_principal: 40000, emi_amount: 5000, interest_rate: 0, remaining_tenure_months: 8 });
  assert.match(renderLiabilities({ demo: true }), /Sample vehicle loan/);
  saveDemoLiability("demo-created-liability-1", { name: "Renamed sample loan" });
  assert.match(renderLiabilities({ demo: true }), /Renamed sample loan/);
  deleteDemoLiability("demo-created-liability-1");
  assert.doesNotMatch(renderLiabilities({ demo: true }), /Renamed sample loan/);

  saveDemoPolicy("", { provider: "Sample provider", category: "health_insurance", premium_amount: 1000, premium_frequency: "yearly", coverage_amount: 100000 });
  assert.match(renderProtection({ demo: true }), /Sample provider/);
  deleteDemoPolicy("demo-created-policy-1");
  assert.doesNotMatch(renderProtection({ demo: true }), /Sample provider/);
  saveDemoGoal(null, { name: "Sample trip", category: "other", target_amount: 10000 });
  assert.match(renderGoals({ demo: true }), /Sample Trip/);
  resetDemoLiabilities();
  resetDemoPolicies();
  resetDemoGoals();
  assert.doesNotMatch(renderGoals({ demo: true }), /Sample Trip/);
});

test("demo investments and retirement accounts link to sample goals and reset", () => {
  resetDemoGoals();
  resetDemoInvestments();
  saveDemoInvestment({ assetType: "rd", asset: { name: "Sample deposit", current_value: 250000 }, goalId: "home" });
  assert.match(renderInvestments({ demo: true }), /SAMPLE DEPOSIT/);
  assert.match(renderGoals({ demo: true }), /SAMPLE DEPOSIT/);
  saveDemoInvestment({ assetType: "rd", assetId: "demo-created-asset-1",
    asset: { name: "Updated deposit", current_value: 300000 }, goalId: "education" });
  assert.match(renderInvestments({ demo: true }), /UPDATED DEPOSIT/);
  assert.equal(getDemoInvestmentData().accounts[0].balance, 300000);
  const goals = getDemoInvestmentData().goals;
  assert.ok(goals.find((goal) => goal.id === "education").linked_assets.some((asset) => asset.asset_name === "Updated deposit"));
  assert.ok(!goals.find((goal) => goal.id === "home").linked_assets.some((asset) => asset.asset_name === "Updated deposit"));
  saveDemoInvestment({ assetType: "nps", asset: { name: "Sample NPS", current_value: 120000, monthly_contribution: 1000 } });
  assert.match(renderRetirement({ demo: true }), /SAMPLE NPS/);
  assert.match(renderRetirement({ demo: true }), /₹13,60,000/);
  assert.match(renderRetirement({ demo: true }), /₹11,000/);
  assert.throws(() => saveDemoInvestment({ assetType: "fd", asset: { name: "No goal", current_value: 100 } }), /sample goal/);
  resetDemoInvestments();
  resetDemoGoals();
  assert.equal(getDemoInvestmentData().accounts.length, 0);
  assert.doesNotMatch(renderGoals({ demo: true }), /UPDATED DEPOSIT/);
});

test("demo investments preserve goal assignments and reject invalid goal creation atomically", () => {
  resetDemoGoals();
  resetDemoInvestments();
  const startingGoals = getDemoInvestmentData().goals.length;
  assert.throws(() => saveDemoInvestment({ assetType: "fd", asset: { name: "Sample FD", current_value: 200 },
    newGoal: { name: "", target_amount: 1000 } }), /valid sample goal/);
  assert.equal(getDemoInvestmentData().goals.length, startingGoals);
  assert.equal(getDemoInvestmentData().accounts.length, 0);
  saveDemoInvestment({ assetType: "fd", asset: { name: "Sample FD", current_value: 200 },
    newGoal: { name: "Future goal", target_amount: 1000 } });
  saveDemoInvestment({ assetType: "fd", assetId: "demo-created-asset-1",
    asset: { name: "Sample FD", current_value: 300 }, keepGoalAllocations: true });
  const goal = getDemoInvestmentData().goals.find((item) => item.name === "Future goal");
  assert.equal(goal.linked_assets[0].contribution_value, 300);
  resetDemoInvestments();
  resetDemoGoals();
});

test("sample quick entries validate and coexist with an independently removable statement", () => {
  resetDemoActions();
  const entry = { amount: "150", transaction_date: "2026-12-01", transaction_type: "expense", category: "fuel", note: "Sample fuel" };
  assert.throws(() => saveDemoQuickTransaction({ ...entry, amount: "-1" }), /valid positive amount/);
  saveDemoQuickTransaction(entry);
  applyDemoAction("statement");
  assert.equal(getDemoActionsState().transactions.length, 4);
  applyDemoAction("clear-statement");
  const [quick] = getDemoActionsState().transactions;
  assert.equal(quick.description, "Fuel");
  assert.match(renderDemoActions("expenses"), /Quick Add · expense/);
  deleteDemoQuickTransaction(quick.id);
  assert.equal(getDemoActionsState().transactions.length, 0);
  assert.throws(() => deleteDemoQuickTransaction(quick.id), /not found/);
  resetDemoActions();
});

test("sample quick entries can be matched, unlinked and retained after removing a statement", () => {
  resetDemoActions();
  applyDemoAction("statement");
  saveDemoQuickTransaction({ amount: "500", transaction_date: "2026-12-01",
    transaction_type: "expense", category: "groceries", note: "Sample note" });
  const quickId = getDemoActionsState().transactions.find((item) => item.source === "quick").id;
  assert.match(renderDemoActions("expenses"), /Possible sample Quick Add matches/);
  assert.match(renderDemoActions("overview"), /Sample expenses: ₹1,000/);
  assert.throws(() => updateDemoQuickMatch(quickId, "sample-1"), /no longer available/);
  updateDemoQuickMatch(quickId, "sample-0");
  assert.match(renderDemoActions("overview"), /Sample expenses: ₹500/);
  assert.match(renderDemoActions("expenses"), /Quick Add · expense · matched/);
  assert.throws(() => updateDemoClassification("sample-0", "expense:fuel"), /Unlink/);
  updateDemoQuickMatch(quickId, "sample-0", true);
  assert.match(renderDemoActions("overview"), /Sample expenses: ₹1,000/);
  updateDemoQuickMatch(quickId, "sample-0");
  applyDemoAction("clear-statement");
  assert.equal(getDemoActionsState().transactions[0].statement_transaction_id, null);
  assert.match(renderDemoActions("overview"), /Sample expenses: ₹500/);
  resetDemoActions();
});

test("sample deposits require a goal and reflect a split allocation without affecting private data", () => {
  resetDemoActions();
  assert.throws(() => applyDemoAction("deposits"), /goal first/);
  applyDemoAction("goal");
  applyDemoAction("deposits");
  applyDemoAction("statement");
  saveDemoSplit([{ kind: "investment_account", target: "sample-rd", amount: "9030" }]);
  assert.match(renderDemoActions("investments"), /Sample RD ₹1,09,030/);
  assert.match(renderDemoActions("goals"), /₹3,09,030/);
  assert.match(renderDemoActions("overview"), /Investments: ₹9,030/);
  assert.throws(() => saveDemoSplit([{ kind: "investment_account", target: "other", amount: "9030" }]), /available category/);
  assert.equal(getDemoActionsState().allocations[0].target, "sample-rd");
  assert.throws(() => applyDemoAction("remove-goal"), /linked sample deposits/);
  assert.throws(() => applyDemoAction("remove-deposits"), /split first/);
  updateDemoRecord("goal", { name: "Travel <goal>", target: "2000000" });
  assert.match(renderDemoActions("goals"), /Travel &lt;goal&gt;/);
  assert.match(renderDemoActions("investments"), /Travel &lt;goal&gt;/);
  assert.match(renderDemoRecordForm("goal"), /value="Travel &lt;goal&gt;"/);
  assert.throws(() => updateDemoRecord("goal", { name: "Invalid", target: "-1" }), /valid target/);
  assert.equal(getDemoActionsState().goal.name, "Travel <goal>");
  applyDemoAction("clear-statement");
  applyDemoAction("remove-deposits");
  applyDemoAction("remove-goal");
  resetDemoActions();
});
