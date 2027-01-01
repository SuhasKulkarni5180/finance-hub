import { getCurrentUser } from "../lib/auth.js";
import { isTransactionCategory } from "../lib/statement-parser.js";
import { getSupabaseClient } from "../lib/supabase.js";
import { isIncomeCategory, isProtectionCategory } from "../models/finance.js";
import { asQuickTransaction, buildQuickTransaction } from "../models/quick-transaction.js";
import { applyLinkedSalaryBudget } from "../models/quick-statement-matching.js";
import { validateBillSplit } from "../models/credit-bill-split.js";

function isMissingColumn(error, column) {
  const message = String(error?.message || "").toLowerCase();
  return error?.code === "42703" || (error?.code === "PGRST204" && message.includes(column));
}

async function getOwnerId() {
  const user = await getCurrentUser();
  if (!user) throw new Error("You must be signed in to access transactions.");
  return user.id;
}

export async function saveCreditBillSplit(transactionId, paymentAmount, allocations, expectedUserId) {
  const ownerId = await getOwnerId();
  if (ownerId !== expectedUserId) throw new Error("Your session changed. Sign in and try again.");
  if (allocations.length) validateBillSplit(paymentAmount, allocations);
  const includesIrrelevant = allocations.some((allocation) => allocation.kind === "irrelevant");
  const { error } = await getSupabaseClient().rpc(includesIrrelevant ? "save_credit_bill_split_irrelevant" : "save_credit_bill_split_whole", {
    p_transaction_id: transactionId,
    p_allocations: allocations
  });
  if (error?.code === "PGRST202" || error?.code === "42883") {
    throw new Error(includesIrrelevant
      ? "Irrelevant credit-card bill allocations require the latest database migration."
      : "Whole-rupee credit-card bill splitting requires the latest database migration.");
  }
  if (error) throw error;
}

export async function listBankTransactions() {
  const ownerId = await getOwnerId();
  const client = getSupabaseClient();
  const pageSize = 1000;
  const transactions = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client
      .from("bank_transactions")
      .select("*")
      .eq("user_id", ownerId)
      .order("transaction_date", { ascending: false })
      .order("id", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw error;
    transactions.push(...data);
    if (data.length < pageSize) return transactions;
  }
}

async function loadQuickTransactions(ownerId) {
  const rows = [];
  for (;;) {
    const { data, error } = await getSupabaseClient().from("quick_transactions").select("*")
      .eq("user_id", ownerId).order("transaction_date", { ascending: false }).order("id").range(rows.length, rows.length + 999);
    if (error) {
      if (error.code === "42P01" || error.code === "PGRST205") return { available: false, rows: [] };
      throw error;
    }
    if (!Array.isArray(data)) throw new Error("Could not verify quick transactions.");
    rows.push(...data.map(asQuickTransaction));
    if (data.length < 1000) return { available: true, rows };
  }
}

export async function saveQuickTransaction(input, expectedUserId) {
  const ownerId = await getOwnerId();
  if (ownerId !== expectedUserId) throw new Error("Your session changed. Sign in and try again.");
  const record = buildQuickTransaction(input);
  if (record.transaction_type === "income" && record.category === "salary") {
    if (!input.salary_account_id) throw new Error("Choose a bank account for this salary.");
    record.salary_account_id = input.salary_account_id;
  } else if (input.balance_account_id) {
    record.balance_account_id = input.balance_account_id;
  }
  if (input.estimate_holding_id) {
    record.estimate_holding_id = input.estimate_holding_id;
    record.estimate_active = true;
  }
  const { error } = await getSupabaseClient().from("quick_transactions").insert({ ...record, user_id: ownerId });
  if (["42P01", "PGRST205", "42703", "PGRST204"].includes(error?.code)) {
    throw new Error("Quick Add requires the latest database migration.");
  }
  if (error) throw error;
}

export async function setQuickInvestmentEstimate(quickId, holdingId, expectedUserId) {
  const ownerId = await getOwnerId();
  if (ownerId !== expectedUserId) throw new Error("Your session changed. Sign in and try again.");
  const { error } = await getSupabaseClient().rpc("set_quick_investment_estimate", {
    p_quick_id: quickId, p_holding_id: holdingId
  });
  if (error?.code === "PGRST202" || error?.code === "42883") {
    throw new Error("Investment estimates require the latest database migration.");
  }
  if (error) throw error;
}

export async function resolveQuickInvestmentEstimate(quickId, expectedUserId) {
  const ownerId = await getOwnerId();
  if (ownerId !== expectedUserId) throw new Error("Your session changed. Sign in and try again.");
  const { error } = await getSupabaseClient().rpc("resolve_quick_investment_estimate", { p_quick_id: quickId });
  if (error?.code === "PGRST202" || error?.code === "42883") {
    throw new Error("Investment estimates require the latest database migration.");
  }
  if (error) throw error;
}

export async function assignTransactionBank(kind, transactionId, accountId, expectedUserId) {
  const ownerId = await getOwnerId();
  if (ownerId !== expectedUserId) throw new Error("Your session changed. Sign in and try again.");
  const { error } = await getSupabaseClient().rpc("assign_transaction_bank", {
    p_kind: kind, p_transaction_id: transactionId, p_account_id: accountId || null
  });
  if (error?.code === "PGRST202" || error?.code === "42883") {
    throw new Error("Bank balance tracking requires the latest database migration.");
  }
  if (error) throw error;
}

export async function deleteQuickTransaction(id, expectedUserId) {
  const ownerId = await getOwnerId();
  if (ownerId !== expectedUserId) throw new Error("Your session changed. Sign in and try again.");
  const { data, error } = await getSupabaseClient().from("quick_transactions").delete()
    .eq("user_id", ownerId).eq("id", id).select("id").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Quick transaction not found.");
}

export async function deleteBankTransaction(id, expectedUserId) {
  const ownerId = await getOwnerId();
  if (ownerId !== expectedUserId) throw new Error("Your session changed. Sign in and try again.");
  const { data, error } = await getSupabaseClient().from("bank_transactions").delete()
    .eq("user_id", ownerId).eq("id", id).select("id").maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Statement transaction not found.");
}

export async function loadBankTransactions() {
  try {
    const ownerId = await getOwnerId();
    const transactions = await listBankTransactions();
    const quick = await loadQuickTransactions(ownerId);
    if (await getOwnerId() !== ownerId) throw new Error("Your session changed while loading transactions.");
    const statements = applyLinkedSalaryBudget(transactions, quick.rows);
    const client = getSupabaseClient();
    const [investmentProbe, holdingProbe, retirementProbe, protectionProbe, liabilityProbe, classificationProbe, incomeProbe, estimateProbe] = await Promise.all([
      client.from("bank_transactions").select("investment_account_id").limit(0),
      client.from("bank_transactions").select("investment_holding_id").limit(0),
      client.from("bank_transactions").select("investment_retirement_account_id").limit(0),
      client.from("bank_transactions").select("protection_category").limit(0),
      client.from("bank_transactions").select("liability_id").limit(0),
      client.from("bank_transactions").select("transaction_classification").limit(0),
      client.from("bank_transactions").select("income_category").limit(0),
      quick.available ? client.from("quick_transactions").select("estimate_holding_id,estimate_active").limit(0) : { error: null }
    ]);
    if (investmentProbe.error && !isMissingColumn(investmentProbe.error, "investment_account_id")) {
      throw investmentProbe.error;
    }
    if (holdingProbe.error && !isMissingColumn(holdingProbe.error, "investment_holding_id")) {
      throw holdingProbe.error;
    }
    if (retirementProbe.error && !isMissingColumn(retirementProbe.error, "investment_retirement_account_id")) {
      throw retirementProbe.error;
    }
    if (protectionProbe.error && !isMissingColumn(protectionProbe.error, "protection_category")) {
      throw protectionProbe.error;
    }
    if (liabilityProbe.error && !isMissingColumn(liabilityProbe.error, "liability_id")) {
      throw liabilityProbe.error;
    }
    if (classificationProbe.error && !isMissingColumn(classificationProbe.error, "transaction_classification")) {
      throw classificationProbe.error;
    }
    if (incomeProbe.error && !isMissingColumn(incomeProbe.error, "income_category")) {
      throw incomeProbe.error;
    }
    if (estimateProbe.error && !isMissingColumn(estimateProbe.error, "estimate_holding_id")
        && !isMissingColumn(estimateProbe.error, "estimate_active")) {
      throw estimateProbe.error;
    }
    return {
      transactions: [...statements, ...quick.rows].sort((a, b) => String(b.transaction_date).localeCompare(String(a.transaction_date))),
      available: true,
      quickTransactionsAvailable: quick.available,
      quickInvestmentEstimatesAvailable: quick.available && !estimateProbe.error,
      investmentContributionsAvailable: !investmentProbe.error,
      investmentHoldingsAvailable: !holdingProbe.error,
      investmentRetirementAvailable: !retirementProbe.error,
      protectionPaymentsAvailable: !protectionProbe.error,
      liabilityPaymentsAvailable: !liabilityProbe.error,
      transactionClassificationsAvailable: !classificationProbe.error,
      incomeCategoriesAvailable: !incomeProbe.error
    };
  } catch (error) {
    const message = String(error?.message || "").toLowerCase();
    const missingTransactionsTable = error?.code === "42P01"
      || (error?.code === "PGRST205" && message.includes("bank_transactions"));
    if (missingTransactionsTable) {
      return {
        transactions: [],
        available: false,
        quickTransactionsAvailable: false,
        quickInvestmentEstimatesAvailable: false,
        investmentContributionsAvailable: false,
        investmentHoldingsAvailable: false,
        investmentRetirementAvailable: false,
        protectionPaymentsAvailable: false,
        liabilityPaymentsAvailable: false,
        transactionClassificationsAvailable: false,
        incomeCategoriesAvailable: false
      };
    }
    throw error;
  }
}

export async function importBankTransactions({ accountId, accountLabel, transactions, expectedUserId = null }) {
  const ownerId = await getOwnerId();
  if (expectedUserId && ownerId !== expectedUserId) {
    throw new Error("Your session changed during document import. Sign in and scan the PDF again.");
  }
  if (!globalThis.crypto?.subtle) {
    throw new Error("Statement import requires a secure browser connection (HTTPS or localhost).");
  }
  if (typeof accountLabel !== "string" || !accountLabel.trim() || accountLabel.trim().length > 120) {
    throw new Error("Enter a bank or account name of 1 to 120 characters.");
  }
  if (!Array.isArray(transactions) || !transactions.length || transactions.length > 2000) {
    throw new Error("A statement must contain between 1 and 2,000 transactions.");
  }

  const client = getSupabaseClient();
  const occurrences = new Map();
  const records = [];
  const includesIncomeCategories = transactions.some((transaction) => Boolean(transaction.income_category));
  if (includesIncomeCategories) {
    const incomeProbe = await client.from("bank_transactions").select("income_category").limit(0);
    if (incomeProbe.error && isMissingColumn(incomeProbe.error, "income_category")) {
      throw new Error("Apply the latest Supabase migration to enable Income subcategories, then reload.");
    }
    if (incomeProbe.error) throw incomeProbe.error;
  }
  const includesProtectionPayments = transactions.some((transaction) => Boolean(transaction.protection_category));
  const includesInvestmentContributions = transactions.some((transaction) => Boolean(transaction.investment_account_id));
  const includesInvestmentHoldings = transactions.some((transaction) => Boolean(transaction.investment_holding_id));
  const includesRetirementContributions = transactions.some((transaction) => Boolean(transaction.investment_retirement_account_id));
  const includesLiabilityPayments = transactions.some((transaction) => Boolean(transaction.liability_id));
  for (const transaction of transactions) {
    const amount = Number(transaction.amount);
    const investmentAccountId = transaction.investment_account_id || null;
    const investmentHoldingId = transaction.investment_holding_id || null;
    const retirementAccountId = transaction.investment_retirement_account_id || null;
    const protectionCategory = transaction.protection_category || null;
    const incomeCategory = transaction.income_category || null;
    const liabilityId = transaction.liability_id || null;
    const classification = transaction.transaction_classification
      || (liabilityId ? "emi"
        : investmentAccountId || investmentHoldingId || retirementAccountId ? "investment"
          : protectionCategory ? "protection"
            : transaction.category === "ignore" ? "irrelevant"
              : transaction.direction === "credit" ? "income" : "expense");
    const hasTransferTarget = Boolean(liabilityId || investmentAccountId || investmentHoldingId || retirementAccountId);
    const validClassification = classification === "income"
      ? transaction.direction === "credit" && transaction.category === null && isIncomeCategory(incomeCategory) && !hasTransferTarget && !protectionCategory
      : classification === "irrelevant"
        ? transaction.category === "ignore" && !hasTransferTarget && !protectionCategory && !incomeCategory
        : classification === "expense"
          ? transaction.direction === "debit"
            && !hasTransferTarget
            && !protectionCategory
            && !incomeCategory
            && isTransactionCategory(transaction.category)
          : classification === "protection"
            ? transaction.direction === "debit"
              && isProtectionCategory(protectionCategory)
              && transaction.category === null
              && !incomeCategory
              && !hasTransferTarget
          : classification === "emi"
            ? transaction.direction === "debit"
              && typeof liabilityId === "string" && Boolean(liabilityId)
              && !investmentAccountId && !investmentHoldingId && !retirementAccountId
              && !protectionCategory && !incomeCategory && transaction.category === null
            : classification === "investment"
              ? transaction.direction === "debit"
                && !liabilityId && !protectionCategory && !incomeCategory && transaction.category === null
                && [investmentAccountId, investmentHoldingId, retirementAccountId].filter(Boolean).length === 1
              : false;
    if (
      typeof transaction.transaction_date !== "string"
      || !/^\d{4}-\d{2}-\d{2}$/.test(transaction.transaction_date)
      || typeof transaction.description !== "string"
      || !transaction.description.trim()
      || !["debit", "credit"].includes(transaction.direction)
      || !Number.isFinite(amount)
      || amount <= 0
      || !validClassification
    ) {
      throw new Error("A transaction in this statement is invalid. Review the preview and try again.");
    }
    const canonicalBase = [
      accountId || accountLabel.trim().toLowerCase(),
      transaction.transaction_date,
      transaction.direction,
      amount.toFixed(2),
      transaction.description.trim().toLowerCase().replace(/\s+/g, " ")
    ].join("|");
    const occurrence = (occurrences.get(canonicalBase) || 0) + 1;
    occurrences.set(canonicalBase, occurrence);
    const canonical = `${canonicalBase}|${occurrence}`;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
    const dedupeKey = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    records.push({
      user_id: ownerId,
      financial_account_id: accountId || null,
      account_label: accountLabel.trim(),
      transaction_date: transaction.transaction_date,
      description: transaction.description.trim().slice(0, 500),
      reference: transaction.reference || null,
      direction: transaction.direction,
      amount: Number(amount.toFixed(2)),
      category: transaction.category,
      transaction_classification: classification,
      ...(includesIncomeCategories ? { income_category: incomeCategory } : {}),
      ...(includesProtectionPayments ? { protection_category: protectionCategory } : {}),
      ...(includesInvestmentContributions ? { investment_account_id: investmentAccountId } : {}),
      ...(includesInvestmentHoldings ? { investment_holding_id: investmentHoldingId } : {}),
      ...(includesRetirementContributions ? { investment_retirement_account_id: retirementAccountId } : {}),
      ...(includesLiabilityPayments ? { liability_id: liabilityId } : {}),
      dedupe_key: dedupeKey
    });
  }

  let inserted = 0;
  const insertedKeys = new Set();
  for (let offset = 0; offset < records.length; offset += 250) {
    const { data, error } = await client
      .from("bank_transactions")
      .upsert(records.slice(offset, offset + 250), {
        onConflict: "user_id,dedupe_key",
        ignoreDuplicates: true
      })
      .select("dedupe_key");
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error("Could not verify which transactions were imported.");
    inserted += data.length;
    for (const row of data) {
      insertedKeys.add(row.dedupe_key);
    }
  }

  const duplicateRecords = records.filter((record) => !insertedKeys.has(record.dedupe_key));
  const existingByKey = new Map();
  for (let offset = 0; offset < duplicateRecords.length; offset += 250) {
    const { data: dbDuplicates, error: dbError } = await client
      .from("bank_transactions")
      .select("dedupe_key, account_label, amount, transaction_date, description, direction")
      .eq("user_id", ownerId)
      .in("dedupe_key", duplicateRecords.slice(offset, offset + 250).map((record) => record.dedupe_key));
    if (dbError) throw dbError;
    if (!Array.isArray(dbDuplicates)) throw new Error("Could not verify existing bank transactions.");
    for (const row of dbDuplicates) existingByKey.set(row.dedupe_key, row);
  }

  if (duplicateRecords.some((record) => !existingByKey.has(record.dedupe_key))) {
    throw new Error("Could not verify all skipped bank transactions. Check existing data before retrying.");
  }
  const freshRecords = duplicateRecords.map((record) => ({
    ...record,
    dedupe_key: Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join("")
  }));
  return {
    inserted,
    duplicates: records.length - inserted,
    duplicateTransactions: duplicateRecords.map(({ dedupe_key, transaction_date, description, direction, amount }) => ({
      transaction_date, description, direction, amount, existing: existingByKey.get(dedupe_key)
    })),
    freshRecords
  };
}

export async function addSkippedBankTransactions(records, expectedUserId) {
  const ownerId = await getOwnerId();
  if (ownerId !== expectedUserId) throw new Error("Your session changed. Sign in and scan the statement again.");
  if (!Array.isArray(records) || !records.length || records.length > 2000
    || records.some((record) => record.user_id !== ownerId || !/^[0-9a-f]{64}$/.test(record.dedupe_key))) {
    throw new Error("Choose valid statement entries to add.");
  }
  for (let offset = 0; offset < records.length; offset += 250) {
    const { data, error } = await getSupabaseClient().from("bank_transactions")
      .upsert(records.slice(offset, offset + 250), { onConflict: "user_id,dedupe_key", ignoreDuplicates: true })
      .select("dedupe_key");
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error("Could not verify the saved entries. Retry this selection.");
  }
}

export async function updateBankTransactionCategory(id, category, classification = null) {
  if (typeof id !== "string" || !id || (category !== null && !isTransactionCategory(category))) {
    throw new Error("Choose a valid transaction category.");
  }
  const ownerId = await getOwnerId();
  const client = getSupabaseClient();
  const retirementProbe = await client.from("bank_transactions").select("investment_retirement_account_id").limit(0);
  if (retirementProbe.error && !isMissingColumn(retirementProbe.error, "investment_retirement_account_id")) throw retirementProbe.error;
  const { data: transaction, error: readError } = await client
    .from("bank_transactions")
    .select(`direction, liability_id, investment_account_id, protection_category${retirementProbe.error ? "" : ", investment_retirement_account_id"}`)
    .eq("id", id)
    .eq("user_id", ownerId)
    .maybeSingle();
  if (readError) throw readError;
  if (!transaction) throw new Error("Transaction was not found for this account.");
  const { data: holdingLink, error: holdingError } = await client
    .from("bank_transactions")
    .select("investment_holding_id")
    .eq("id", id)
    .eq("user_id", ownerId)
    .maybeSingle();
  if (holdingError && !isMissingColumn(holdingError, "investment_holding_id")) throw holdingError;
  if (transaction.liability_id) {
    throw new Error("Unlink this EMI from its liability before changing its expense category.");
  }
  if (transaction.investment_account_id || holdingLink?.investment_holding_id) {
    throw new Error("Unlink this investment contribution before changing its expense category.");
  }
  if (transaction.investment_retirement_account_id) {
    throw new Error("Unlink this retirement contribution before changing its expense category.");
  }
  if (transaction.direction === "debit" && category === null) {
    throw new Error("Choose an expense category or Ignore for this debit.");
  }
  if (transaction.direction === "credit" && category !== null && category !== "ignore") {
    throw new Error("Incoming transfers can only be marked as Ignore or Income.");
  }
  const resolvedClassification = classification || (transaction.direction === "credit"
    ? category === "ignore" ? "irrelevant" : "income"
    : "expense");
  if (
    (resolvedClassification === "expense" && transaction.direction !== "debit")
    || (resolvedClassification === "income" && (transaction.direction !== "credit" || category !== null))
    || (resolvedClassification === "irrelevant" && category !== "ignore")
    || !["expense", "income", "irrelevant"].includes(resolvedClassification)
  ) {
    throw new Error("Choose a valid transaction classification and category.");
  }
  const { data: saved, error } = await client
    .from("bank_transactions")
    .update({
      category,
      transaction_classification: resolvedClassification,
      ...(transaction.protection_category ? { protection_category: null } : {})
    })
    .eq("id", id)
    .eq("user_id", ownerId)
    .select("id, category, transaction_classification")
    .maybeSingle();
  if (error) throw error;
  if (!saved || saved.category !== category || saved.transaction_classification !== resolvedClassification) {
    throw new Error("Could not verify the saved transaction category. Reload and try again.");
  }
}

export async function updateBankTransactionProtection(id, protectionCategory) {
  if (typeof id !== "string" || !id || !isProtectionCategory(protectionCategory)) {
    throw new Error("Choose a valid protection type.");
  }
  const ownerId = await getOwnerId();
  const client = getSupabaseClient();
  const { data: transaction, error: readError } = await client
    .from("bank_transactions")
    .select("direction")
    .eq("id", id)
    .eq("user_id", ownerId)
    .maybeSingle();
  if (readError) throw readError;
  if (!transaction) throw new Error("Transaction was not found for this account.");
  if (transaction.direction !== "debit") {
    throw new Error("Only debit transactions can be classified as protection.");
  }
  const { error } = await client
    .from("bank_transactions")
    .update({
      category: null,
      transaction_classification: "protection",
      protection_category: protectionCategory,
      liability_id: null,
      investment_account_id: null,
      investment_holding_id: null,
      investment_retirement_account_id: null
    })
    .eq("id", id)
    .eq("user_id", ownerId);
  if (error) throw error;
}

export async function updateBankTransactionIncome(id, incomeCategory) {
  if (typeof id !== "string" || !id || !isIncomeCategory(incomeCategory)) {
    throw new Error("Choose a valid income source.");
  }
  const ownerId = await getOwnerId();
  const client = getSupabaseClient();
  const { data: transaction, error: readError } = await client
    .from("bank_transactions")
    .select("direction")
    .eq("id", id)
    .eq("user_id", ownerId)
    .maybeSingle();
  if (readError) throw readError;
  if (!transaction) throw new Error("Transaction was not found for this account.");
  if (transaction.direction !== "credit") {
    throw new Error("Only credit transactions can be classified as income.");
  }
  const { error } = await client
    .from("bank_transactions")
    .update({
      category: null,
      transaction_classification: "income",
      income_category: incomeCategory,
      protection_category: null,
      liability_id: null,
      investment_account_id: null,
      investment_holding_id: null,
      investment_retirement_account_id: null
    })
    .eq("id", id)
    .eq("user_id", ownerId);
  if (error) throw error;
}

export async function updateBankTransactionLiability(transactionId, liabilityId) {
  if (typeof transactionId !== "string" || !transactionId) {
    throw new Error("Choose a valid transaction.");
  }
  if (liabilityId !== null && (typeof liabilityId !== "string" || !liabilityId)) {
    throw new Error("Choose a valid liability.");
  }
  await getOwnerId();
  const { error } = await getSupabaseClient().rpc("assign_bank_transaction_liability", {
    p_transaction_id: transactionId,
    p_liability_id: liabilityId
  });
  if (error) throw error;
}

export async function updateBankTransactionInvestment(transactionId, investmentAccountId) {
  if (typeof transactionId !== "string" || !transactionId) {
    throw new Error("Choose a valid transaction.");
  }
  if (investmentAccountId !== null && (typeof investmentAccountId !== "string" || !investmentAccountId)) {
    throw new Error("Choose a valid investment asset.");
  }
  const ownerId = await getOwnerId();
  const client = getSupabaseClient();
  const [holdingProbe, retirementProbe, protectionProbe] = await Promise.all([
    client.from("bank_transactions").select("investment_holding_id").limit(0),
    client.from("bank_transactions").select("investment_retirement_account_id").limit(0),
    client.from("bank_transactions").select("protection_category").limit(0)
  ]);
  if (holdingProbe.error && !isMissingColumn(holdingProbe.error, "investment_holding_id")) throw holdingProbe.error;
  if (retirementProbe.error && !isMissingColumn(retirementProbe.error, "investment_retirement_account_id")) throw retirementProbe.error;
  if (protectionProbe.error && !isMissingColumn(protectionProbe.error, "protection_category")) throw protectionProbe.error;
  const { data, error } = await client
    .from("bank_transactions")
    .update({
      investment_account_id: investmentAccountId,
      ...(!holdingProbe.error ? { investment_holding_id: null } : {}),
      ...(!retirementProbe.error ? { investment_retirement_account_id: null } : {}),
      ...(!protectionProbe.error ? { protection_category: null } : {}),
      liability_id: null,
      category: investmentAccountId ? null : "ignore",
      transaction_classification: investmentAccountId ? "investment" : "irrelevant"
    })
    .eq("id", transactionId)
    .eq("user_id", ownerId)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Transaction was not found for this account.");
}

export async function updateBankTransactionHoldingInvestment(transactionId, holdingId) {
  if (typeof transactionId !== "string" || !transactionId) {
    throw new Error("Choose a valid transaction.");
  }
  if (holdingId !== null && (typeof holdingId !== "string" || !holdingId)) {
    throw new Error("Choose a valid investment holding.");
  }
  const ownerId = await getOwnerId();
  const client = getSupabaseClient();
  const retirementProbe = await client.from("bank_transactions").select("investment_retirement_account_id").limit(0);
  if (retirementProbe.error && !isMissingColumn(retirementProbe.error, "investment_retirement_account_id")) throw retirementProbe.error;
  const { data, error } = await client
    .from("bank_transactions")
    .update({
      investment_holding_id: holdingId,
      investment_account_id: null,
      ...(retirementProbe.error ? {} : { investment_retirement_account_id: null }),
      liability_id: null,
      protection_category: null,
      category: holdingId ? null : "ignore",
      transaction_classification: holdingId ? "investment" : "irrelevant"
    })
    .eq("id", transactionId)
    .eq("user_id", ownerId)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Transaction was not found for this account.");
}

export async function updateBankTransactionRetirementInvestment(transactionId, retirementAccountId) {
  if (typeof transactionId !== "string" || !transactionId) {
    throw new Error("Choose a valid transaction.");
  }
  if (retirementAccountId !== null && (typeof retirementAccountId !== "string" || !retirementAccountId)) {
    throw new Error("Choose a valid retirement account.");
  }
  const ownerId = await getOwnerId();
  const { data, error } = await getSupabaseClient()
    .from("bank_transactions")
    .update({
      investment_retirement_account_id: retirementAccountId,
      investment_account_id: null,
      investment_holding_id: null,
      liability_id: null,
      protection_category: null,
      category: retirementAccountId ? null : "ignore",
      transaction_classification: retirementAccountId ? "investment" : "irrelevant"
    })
    .eq("id", transactionId)
    .eq("user_id", ownerId)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Transaction was not found for this account.");
}

export async function deleteAllBankTransactions() {
  const ownerId = await getOwnerId();
  const client = getSupabaseClient();
  const { data, error } = await client.rpc("reset_user_transactions", { p_expected_user_id: ownerId });
  if (error?.code === "PGRST202" || error?.code === "42883") {
    throw new Error("Apply the latest transaction reset migration before deleting transactions.");
  }
  if (error) throw error;
  if (!Number.isInteger(data)) throw new Error("Could not verify the number of deleted transactions.");
  return data;
}

export async function changeQuickStatementLink(action, quickId, statementId, expectedUserId) {
  const ownerId = await getOwnerId();
  if (ownerId !== expectedUserId) throw new Error("Your session changed. Sign in and try again.");
  if (!["link", "unlink"].includes(action)) throw new Error("Choose a valid matching action.");
  const args = action === "link" ? { p_quick_id: quickId, p_statement_id: statementId } : { p_quick_id: quickId };
  const { error } = await getSupabaseClient().rpc(`${action}_quick_statement`, args);
  if (error?.code === "PGRST202" || error?.code === "42883") throw new Error("Apply the latest Quick Add matching migration before confirming matches.");
  if (error) throw error;
  const result = await getSupabaseClient().from("quick_transactions")
    .select("statement_transaction_id").eq("user_id", ownerId).eq("id", quickId).maybeSingle();
  if (result.error) throw new Error("Could not verify the saved match. Reload the page before trying again.", { cause: result.error });
  if (!result.data || result.data.statement_transaction_id !== (action === "link" ? statementId : null)) {
    throw new Error("Could not verify the saved match. Reload the page before trying again.");
  }
}
