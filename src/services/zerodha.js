import { getSupabaseClient } from "../lib/supabase.js";
import { parseZerodhaActionResult } from "../models/zerodha.js";

const allowedActions = new Set(["connect", "sync", "sync-coin", "disconnect"]);
const safeServerErrors = new Set([
  "Authentication is required.",
  "Your session is invalid or has expired.",
  "Could not load the Zerodha connection.",
  "Could not start a secure Kite login.",
  "Could not clean up expired Kite login states.",
  "KITE_CALLBACK_URL must point to the kite-callback Edge Function.",
  "KITE_CALLBACK_URL must use HTTPS outside local development.",
  "Connect a Zerodha account before syncing.",
  "No Kite connection found. Please connect to Zerodha first.",
  "Your Kite session has expired. Use Sync holdings to sign in to Zerodha again, then retry Coin sync.",
  "Kite denied access to Coin data. Check your Kite API app permissions and subscription."
]);

async function reportFunctionError(error) {
  const response = error?.name === "FunctionsHttpError" ? error.context : null;
  if (!(response instanceof Response)) throw error;

  let payload;
  try {
    payload = await response.clone().json();
  } catch (parseError) {
    if (!(parseError instanceof SyntaxError)) throw parseError;
  }
  const message = payload?.error;
  const missingKiteSetting = typeof message === "string"
    && /^Missing server environment variable: KITE_(API_KEY|API_SECRET|CALLBACK_URL|APP_URL|TOKEN_ENCRYPTION_KEY)$/.test(message);
  const failedCoinRequest = typeof message === "string"
    && /^Kite (Coin mutual-fund holdings|SIPs|orders) request failed \(HTTP \d{3}\)\.$/.test(message);
  if (safeServerErrors.has(message) || missingKiteSetting || failedCoinRequest) throw new Error(message, { cause: error });
  if (response.status === 401) throw new Error("Zerodha connection was not authorized. Sign in again and check the server configuration.", { cause: error });
  throw new Error(`Zerodha service failed (HTTP ${response.status}). Check the Kite Edge Function logs.`, { cause: error });
}

export async function runZerodhaAction(action) {
  if (!allowedActions.has(action)) throw new Error("Unsupported Zerodha action.");
  const { data, error } = await getSupabaseClient().functions.invoke("kite", {
    body: { action }
  });
  if (error) await reportFunctionError(error);
  return parseZerodhaActionResult(data);
}
