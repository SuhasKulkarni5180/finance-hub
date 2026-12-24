import { asQuickTransaction, buildQuickTransaction } from "../models/quick-transaction.js";
import { listDemoGoals } from "./goals.js";

let transactions = [];
let nextId = 1;

export function resetDemoQuickTransactions() {
  transactions = [];
  nextId = 1;
}

export function getDemoQuickTransactions() {
  return structuredClone(transactions);
}

export function saveDemoQuickTransaction(input) {
  const record = buildQuickTransaction(input);
  if (record.goal_id && !listDemoGoals().some((goal) => goal.id === record.goal_id && goal.status === "active")) {
    throw new Error("Choose an available sample goal.");
  }
  transactions.push(asQuickTransaction({ ...record, id: `demo-quick-${nextId++}` }));
}

export function deleteDemoQuickTransaction(id) {
  const index = transactions.findIndex((transaction) => transaction.id === id);
  if (index < 0) throw new Error("Sample transaction not found.");
  transactions.splice(index, 1);
}
