import { getSupabaseClient } from "../lib/supabase.js";
import { parseCoinSyncResult } from "../models/coin.js";

const allowedActions = new Set(["sync-coin"]);

export async function runCoinAction(action) {
  if (!allowedActions.has(action)) throw new Error("Unsupported Coin action.");
  const { data, error } = await getSupabaseClient().functions.invoke("kite", {
    body: { action }
  });
  if (error) throw error;
  return parseCoinSyncResult(data);
}

export async function getCoinHoldings() {
  const { data, error } = await getSupabaseClient()
    .from("investment_holdings")
    .select("*")
    .eq("source", "zerodha_coin");
  
  if (error) throw error;
  return data || [];
}

export async function getCoinSips() {
  const { data, error } = await getSupabaseClient()
    .from("coin_sips")
    .select("*");
  
  if (error) throw error;
  return data || [];
}

export async function getCoinTransactions() {
  const { data, error } = await getSupabaseClient()
    .from("coin_mf_transactions")
    .select("*")
    .order("timestamp", { ascending: false });
  
  if (error) throw error;
  return data || [];
}
