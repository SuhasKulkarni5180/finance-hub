/**
 * @param {{ mode: string, token_expires_at: string | null } | null} connection
 * @param {number} now
 */
export function kiteConnectionNeedsLogin(connection, now = Date.now()) {
  if (!connection || connection.mode !== "live") return false;
  const expiresAt = connection.token_expires_at ? Date.parse(connection.token_expires_at) : NaN;
  return !Number.isFinite(expiresAt) || expiresAt <= now;
}
