import { getSupabaseClient } from "../lib/supabase.js";
import { parseZerodhaActionResult } from "../models/zerodha.js";

const allowedActions = new Set(["connect", "sync", "sync-coin", "disconnect"]);

export async function runZerodhaAction(action) {
  if (!allowedActions.has(action)) throw new Error("Unsupported Zerodha action.");
  const { data, error } = await getSupabaseClient().functions.invoke("kite", {
    body: { action }
  });
  if (error) throw error;
  return parseZerodhaActionResult(data);
}
