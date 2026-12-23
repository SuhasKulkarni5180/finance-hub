export function parseCoinSyncResult(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The Coin sync service returned an invalid response.");
  }

  if (typeof value.connected !== "boolean") {
    throw new Error("The Coin sync service returned an invalid connection status.");
  }

  if (value.holdingsCount !== undefined && (!Number.isInteger(value.holdingsCount) || value.holdingsCount < 0)) {
    throw new Error("The Coin sync service returned an invalid holdings count.");
  }

  if (value.sipCount !== undefined && (!Number.isInteger(value.sipCount) || value.sipCount < 0)) {
    throw new Error("The Coin sync service returned an invalid SIP count.");
  }

  if (value.ordersCount !== undefined && (!Number.isInteger(value.ordersCount) || value.ordersCount < 0)) {
    throw new Error("The Coin sync service returned an invalid orders count.");
  }

  if (value.syncedAt !== undefined && typeof value.syncedAt !== "string") {
    throw new Error("The Coin sync service returned an invalid sync timestamp.");
  }

  if (value.ordersWindowDays !== undefined && (!Number.isInteger(value.ordersWindowDays) || value.ordersWindowDays <= 0)) {
    throw new Error("The Coin sync service returned an invalid orders window.");
  }

  if (value.warnings !== undefined && !Array.isArray(value.warnings)) {
    throw new Error("The Coin sync service returned invalid warnings.");
  }

  return {
    connected: Boolean(value.connected),
    ...(value.holdingsCount !== undefined ? { holdingsCount: value.holdingsCount } : {}),
    ...(value.sipCount !== undefined ? { sipCount: value.sipCount } : {}),
    ...(value.ordersCount !== undefined ? { ordersCount: value.ordersCount } : {}),
    ...(value.syncedAt ? { syncedAt: value.syncedAt } : {}),
    ...(value.ordersWindowDays !== undefined ? { ordersWindowDays: value.ordersWindowDays } : {}),
    ...(value.warnings && value.warnings.length > 0 ? { warnings: value.warnings } : {})
  };
}
