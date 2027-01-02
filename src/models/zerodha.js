export function parseZerodhaActionResult(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The Kite service returned an invalid response.");
  }
  if (typeof value.connected !== "boolean" && typeof value.loginUrl !== "string") {
    throw new Error("The Kite service returned an invalid response.");
  }
  if (value.mode !== undefined && value.mode !== "mock" && value.mode !== "live") {
    throw new Error("The Kite service returned an invalid connection mode.");
  }
  if (value.holdingCount !== undefined && (!Number.isInteger(value.holdingCount) || value.holdingCount < 0)) {
    throw new Error("The Kite service returned an invalid holdings count.");
  }
  for (const countName of ["equityHoldingCount", "mutualFundCount", "holdingsCount", "sipCount", "ordersCount"]) {
    const count = value[countName];
    if (count !== undefined && (!Number.isInteger(count) || count < 0)) {
      throw new Error("The Kite service returned an invalid holdings count.");
    }
  }
  if (value.lastSyncedAt !== undefined && typeof value.lastSyncedAt !== "string") {
    throw new Error("The Kite service returned an invalid sync time.");
  }
  if (value.syncedAt !== undefined && typeof value.syncedAt !== "string") {
    throw new Error("The Kite service returned an invalid sync time.");
  }
  if (value.logoutWarning !== undefined && typeof value.logoutWarning !== "string") {
    throw new Error("The Kite service returned an invalid disconnect status.");
  }
  if (value.ordersWindowDays !== undefined && (!Number.isInteger(value.ordersWindowDays) || value.ordersWindowDays <= 0)) {
    throw new Error("The Kite service returned an invalid orders window.");
  }
  if (value.warnings !== undefined && (!Array.isArray(value.warnings) || value.warnings.some((warning) => typeof warning !== "string"))) {
    throw new Error("The Kite service returned invalid warnings.");
  }

  if (value.loginUrl !== undefined) {
    let url;
    try {
      url = new URL(value.loginUrl);
    } catch {
      throw new Error("The Kite service returned an invalid login URL.");
    }
    const configuredSupabaseUrl = import.meta.env?.VITE_SUPABASE_URL;
    const supabaseOrigin = configuredSupabaseUrl ? new URL(configuredSupabaseUrl).origin : "";
    const isKiteLogin = url.origin === "https://kite.zerodha.com"
      && url.pathname === "/connect/login";
    const isSupabaseCallback = url.origin === supabaseOrigin
      && url.pathname.endsWith("/functions/v1/kite-callback");
    if (!isKiteLogin && !isSupabaseCallback) {
      throw new Error("The Kite service returned an untrusted login URL.");
    }
  }

  return {
    connected: Boolean(value.connected),
    ...(value.loginUrl ? { loginUrl: value.loginUrl } : {}),
    ...(value.mode ? { mode: value.mode } : {}),
    ...(value.holdingCount !== undefined ? { holdingCount: value.holdingCount } : {}),
    ...(value.equityHoldingCount !== undefined ? { equityHoldingCount: value.equityHoldingCount } : {}),
    ...(value.mutualFundCount !== undefined ? { mutualFundCount: value.mutualFundCount } : {}),
    ...(value.lastSyncedAt ? { lastSyncedAt: value.lastSyncedAt } : {}),
    ...(value.holdingsCount !== undefined ? { holdingsCount: value.holdingsCount } : {}),
    ...(value.sipCount !== undefined ? { sipCount: value.sipCount } : {}),
    ...(value.ordersCount !== undefined ? { ordersCount: value.ordersCount } : {}),
    ...(value.syncedAt ? { syncedAt: value.syncedAt } : {}),
    ...(value.ordersWindowDays !== undefined ? { ordersWindowDays: value.ordersWindowDays } : {}),
    ...(value.warnings && value.warnings.length > 0 ? { warnings: value.warnings } : {}),
    ...(value.logoutWarning ? { logoutWarning: value.logoutWarning } : {})
  };
}
