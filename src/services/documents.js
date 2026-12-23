import { getCurrentUser } from "../lib/auth.js";
import { getSupabaseClient } from "../lib/supabase.js";
import { normalizeAccountSuffix, statementAccountKey } from "../lib/document-validation.js";

export async function documentOwnerId(expectedOwner = null) {
  const user = await getCurrentUser();
  if (!user?.id) throw new Error("Sign in before importing a document.");
  if (expectedOwner && user.id !== expectedOwner) {
    throw new Error("Your session changed during document import. Sign in and scan the PDF again.");
  }
  return user.id;
}

function schemaError(error) {
  if (["42P01", "PGRST205"].includes(error?.code)) {
    return new Error("Apply the latest Supabase migration for document validation, then reload.", { cause: error });
  }
  return error;
}

export async function getDocumentBinding(accountKey, expectedOwner) {
  const owner = await documentOwnerId(expectedOwner);
  const { data, error } = await getSupabaseClient().from("document_account_bindings")
    .select("institution,account_suffix").eq("user_id", owner).eq("account_key", accountKey).maybeSingle();
  if (error) throw schemaError(error);
  return data;
}

export async function listBankDocumentBindings(expectedOwner) {
  const owner = await documentOwnerId(expectedOwner);
  const bindings = [];
  const pageSize = 1000;
  for (;;) {
    const offset = bindings.length;
    const { data, error } = await getSupabaseClient().from("document_account_bindings")
      .select("account_key,institution,account_suffix").eq("user_id", owner)
      .like("account_key", "bank-%").order("account_key").range(offset, offset + pageSize - 1);
    if (error) throw schemaError(error);
    if (!Array.isArray(data)) throw new Error("Could not load saved bank account verification.");
    if (!data.length) return bindings;
    bindings.push(...data);
  }
}

export function resolveDocumentBinding(binding, institution, enteredSuffix) {
  if (binding) {
    if (binding.institution !== institution) {
      throw new Error("This account is already linked to a different institution. Choose the correct account.");
    }
    if (enteredSuffix && normalizeAccountSuffix(enteredSuffix) !== binding.account_suffix) {
      throw new Error("The entered account suffix does not match the saved account verification.");
    }
    return binding.account_suffix;
  }
  return normalizeAccountSuffix(enteredSuffix);
}

export async function saveDocumentBinding(accountKey, institution, suffix, expectedOwner) {
  const owner = await documentOwnerId(expectedOwner);
  const { error } = await getSupabaseClient().from("document_account_bindings")
    .insert({ user_id: owner, account_key: accountKey, institution, account_suffix: suffix });
  if (error && error.code !== "23505") throw schemaError(error);
  const binding = await getDocumentBinding(accountKey, owner);
  if (!binding || binding.institution !== institution || binding.account_suffix !== suffix) {
    throw new Error("Account verification changed. Review the selected account and scan again.");
  }
}

export async function forgetDocumentBinding(accountKey) {
  const owner = await documentOwnerId();
  const { error } = await getSupabaseClient().from("document_account_bindings")
    .delete().eq("user_id", owner).eq("account_key", accountKey);
  if (error) throw schemaError(error);
}

export async function getDocumentImport(hash, expectedOwner) {
  const owner = await documentOwnerId(expectedOwner);
  const { data, error } = await getSupabaseClient().from("document_imports")
    .select("status,updated_at,claim_token,document_kind,account_key").eq("user_id", owner).eq("file_hash", hash).maybeSingle();
  if (error) throw schemaError(error);
  return data;
}

export async function canRetryCompletedBankImport(existing, accountKey, expectedOwner) {
  if (existing?.status !== "completed" || existing.document_kind !== "bank") return false;
  if (!accountKey || existing.account_key !== accountKey) {
    throw new Error("This statement was previously imported for a different account. Check the saved account verification.");
  }
  const owner = await documentOwnerId(expectedOwner);
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await getSupabaseClient().from("bank_transactions")
      .select("financial_account_id,account_label").eq("user_id", owner)
      .order("id").range(offset, offset + pageSize - 1);
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error("Could not verify existing bank transactions.");
    if (data.some((row) => statementAccountKey(row.financial_account_id, row.account_label) === accountKey)) return false;
    if (data.length < pageSize) return true;
  }
}

export function checkDocumentImport(existing, confirm, { allowCompletedBankRetry = false } = {}) {
  if (!existing) return false;
  if (existing.status === "completed") {
    if (existing.document_kind !== "bank" || !allowCompletedBankRetry) {
      throw new Error(existing.document_kind === "bank"
        ? "This PDF has already been imported. Reimport is available only when no transactions remain for this bank account."
        : "This PDF has already been imported.");
    }
    if (!confirm("This statement was imported before, but no transactions remain for this bank account. Import it again?")) {
      throw new Error("Import retry cancelled. No data was changed.");
    }
    return true;
  }
  const stale = existing.status === "processing"
    && Date.now() - Date.parse(existing.updated_at) >= 30 * 60 * 1000;
  if (existing.status === "processing" && !stale) {
    throw new Error("This PDF is already being imported. Wait for it to finish.");
  }
  if (existing.status !== "failed" && !stale) {
    throw new Error("The previous import status is invalid. Refresh and try again.");
  }
  if (!confirm("A previous import may have partially completed. Check your existing data before retrying. If another import is still running, do not retry. Continue?")) {
    throw new Error("Import retry cancelled. No data was changed.");
  }
  return true;
}

export async function claimDocumentImport({ hash, kind, accountKey, retry, owner: expectedOwner }) {
  const owner = await documentOwnerId(expectedOwner);
  const client = getSupabaseClient();
  const token = crypto.randomUUID();
  if (!retry) {
    const { error } = await client.from("document_imports").insert({
      user_id: owner, file_hash: hash, document_kind: kind,
      account_key: accountKey, status: "processing", claim_token: token
    });
    if (error?.code === "23505") throw new Error("This PDF was already imported or is being imported. Scan again to check.");
    if (error) throw schemaError(error);
    return { owner, hash, token };
  }
  const existing = await getDocumentImport(hash, owner);
  if (!existing) throw new Error("The import status changed. Scan this PDF again.");
  if (existing.status === "completed" && (kind !== "bank" || !await canRetryCompletedBankImport(existing, accountKey, owner))) {
    throw new Error("The import status or existing transactions changed. Scan this PDF again.");
  }
  if (existing.status === "processing"
    && Date.now() - Date.parse(existing.updated_at) < 30 * 60 * 1000) {
    throw new Error("This PDF is already being imported. Wait for it to finish.");
  }
  const { data, error } = await client.from("document_imports")
    .update({ status: "processing", claim_token: token, document_kind: kind, account_key: accountKey })
    .eq("user_id", owner).eq("file_hash", hash)
    .eq("status", existing.status).eq("claim_token", existing.claim_token)
    .select("file_hash").maybeSingle();
  if (error) throw schemaError(error);
  if (!data) throw new Error("This PDF is already being imported. Scan it again.");
  return { owner, hash, token };
}

export async function finishDocumentImport(claim, status) {
  const owner = await documentOwnerId(claim.owner);
  const { data, error } = await getSupabaseClient().from("document_imports")
    .update({ status }).eq("user_id", owner).eq("file_hash", claim.hash)
    .eq("claim_token", claim.token).eq("status", "processing")
    .select("file_hash").maybeSingle();
  if (error) throw schemaError(error);
  if (!data) throw new Error("The import status changed. Check your data before retrying.");
}

export async function reportFailedDocumentImport(claim, originalError) {
  if (!claim) return originalError;
  try {
    await finishDocumentImport(claim, "failed");
    return originalError;
  } catch (statusError) {
    console.error("Could not record the failed document import:", statusError);
    return new Error(`${originalError.message || "Import failed."} Import status could not be updated; check your data before retrying.`, { cause: originalError });
  }
}
