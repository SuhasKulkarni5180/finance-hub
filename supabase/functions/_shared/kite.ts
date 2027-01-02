import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2";
import { kiteConnectionNeedsLogin } from "./kite-connection.js";

const expiredKiteSessionMessage = "Your Kite session has expired. Use Sync holdings to sign in to Zerodha again, then retry Coin sync.";

export type KiteMode = "mock" | "live";

export interface KiteHolding {
  instrument_token: number;
  tradingsymbol: string;
  exchange: string;
  quantity: number;
  average_price: number;
  last_price: number;
}

export interface KiteMutualFundHolding {
  folio: string | null;
  fund: string;
  tradingsymbol: string;
  quantity: number;
  average_price: number;
  last_price: number;
  last_price_date: string | null;
}

export interface KiteActionResult {
  connected?: boolean;
  loginUrl?: string;
  mode?: KiteMode;
  holdingCount?: number;
  equityHoldingCount?: number;
  mutualFundCount?: number;
  lastSyncedAt?: string;
}

export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function redirectToApp(result: "connected" | "error"): Response {
  const appUrl = requiredEnv("KITE_APP_URL");
  const url = new URL(appUrl);
  if (
    url.protocol !== "https:"
    && url.hostname !== "localhost"
    && url.hostname !== "127.0.0.1"
  ) {
    throw new Error("KITE_APP_URL must use HTTPS outside local development.");
  }
  url.searchParams.set("kite", result);
  return Response.redirect(url, 303);
}

export function requiredEnv(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Missing server environment variable: ${name}`);
  return value;
}

export function isMockMode(): boolean {
  return Deno.env.get("KITE_MOCK_MODE")?.trim().toLowerCase() === "true";
}

export function getAdminClient(): SupabaseClient {
  return createClient(requiredEnv("SUPABASE_URL"), requiredEnv("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export async function getAuthenticatedUser(request: Request): Promise<User> {
  const authorization = request.headers.get("Authorization");
  const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) throw new Error("Authentication is required.");

  const client = createClient(requiredEnv("SUPABASE_URL"), requiredEnv("SUPABASE_ANON_KEY"), {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new Error("Your session is invalid or has expired.");
  return data.user;
}

export function currentMode(): KiteMode {
  return isMockMode() ? "mock" : "live";
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function createOAuthState(): Promise<{ state: string; stateHash: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const state = bytesToHex(bytes);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(state));
  return { state, stateHash: bytesToHex(new Uint8Array(digest)) };
}

export async function hashOAuthState(state: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(state));
  return bytesToHex(new Uint8Array(digest));
}

export function createMockHoldings(): KiteHolding[] {
  return [
    { instrument_token: 408065, tradingsymbol: "INFY", exchange: "NSE", quantity: 12, average_price: 1450, last_price: 1512.4 },
    { instrument_token: 738561, tradingsymbol: "RELIANCE", exchange: "NSE", quantity: 5, average_price: 2810, last_price: 2942.8 },
    { instrument_token: 779521, tradingsymbol: "SBIN", exchange: "NSE", quantity: 20, average_price: 590, last_price: 612.5 },
  ];
}

export function getTokenExpiry(): string {
  const now = new Date();
  const indiaNow = new Date(now.getTime() + 330 * 60_000);
  const expiryIndiaUtc = Date.UTC(
    indiaNow.getUTCFullYear(),
    indiaNow.getUTCMonth(),
    indiaNow.getUTCDate(),
    6,
  );
  let expiry = expiryIndiaUtc - 330 * 60_000;
  if (expiry <= now.getTime()) expiry += 24 * 60 * 60_000;
  return new Date(expiry).toISOString();
}

function encryptionKeyBytes(): Uint8Array {
  const encoded = requiredEnv("KITE_TOKEN_ENCRYPTION_KEY");
  let decoded: string;
  try {
    decoded = atob(encoded);
  } catch {
    throw new Error("KITE_TOKEN_ENCRYPTION_KEY must be valid base64.");
  }
  const bytes = Uint8Array.from(decoded, (character) => character.charCodeAt(0));
  if (bytes.length !== 32) throw new Error("KITE_TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes.");
  return bytes;
}

async function getEncryptionKey(): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", encryptionKeyBytes(), "AES-GCM", false, ["encrypt", "decrypt"]);
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function decodeBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

export async function encryptAccessToken(token: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await getEncryptionKey(),
    new TextEncoder().encode(token),
  );
  return `v1.${encodeBase64(iv)}.${encodeBase64(new Uint8Array(encrypted))}`;
}

export async function decryptAccessToken(value: string): Promise<string> {
  const [version, encodedIv, encodedPayload] = value.split(".");
  if (version !== "v1" || !encodedIv || !encodedPayload) {
    throw new Error("Stored Kite token has an unsupported format.");
  }
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: decodeBase64(encodedIv) },
    await getEncryptionKey(),
    decodeBase64(encodedPayload),
  );
  return new TextDecoder().decode(decrypted);
}

export async function consumeOAuthState(
  admin: SupabaseClient,
  state: string,
): Promise<string | null> {
  const stateHash = await hashOAuthState(state);
  const { data, error } = await admin
    .from("zerodha_oauth_states")
    .delete()
    .eq("state_hash", stateHash)
    .gt("expires_at", new Date().toISOString())
    .select("user_id")
    .maybeSingle();
  if (error) throw new Error("Could not validate the Kite login state.");
  return data?.user_id ?? null;
}

export async function importHoldings(
  admin: SupabaseClient,
  userId: string,
  mode: KiteMode,
  holdings: KiteHolding[],
  mutualFundHoldings: KiteMutualFundHolding[],
): Promise<{
  holdingCount: number;
  equityHoldingCount: number;
  mutualFundCount: number;
  lastSyncedAt: string;
}> {
  const { data: account, error: accountReadError } = await admin
    .from("financial_accounts")
    .select("id")
    .eq("user_id", userId)
    .eq("provider", "zerodha")
    .maybeSingle();
  if (accountReadError) throw new Error("Could not load the Zerodha brokerage account.");

  const syncedAt = new Date().toISOString();
  let accountId = account?.id;

  if (!accountId) {
    const { data, error } = await admin
      .from("financial_accounts")
      .insert({
        user_id: userId,
        name: mode === "mock" ? "Zerodha Kite (Mock)" : "Zerodha Kite",
        account_type: "brokerage",
        balance: 0,
        currency: "INR",
        provider: "zerodha",
        last_synced_at: syncedAt,
      })
      .select("id")
      .single();
    if (error || !data) throw new Error("Could not create the Zerodha brokerage account.");
    accountId = data.id;
  }

  const equityRows = holdings.map((holding) => ({
    user_id: userId,
    financial_account_id: accountId,
    provider_holding_id: String(holding.instrument_token),
    symbol: holding.tradingsymbol,
    name: holding.tradingsymbol,
    exchange: holding.exchange,
    quantity: holding.quantity,
    average_price: holding.average_price,
    current_price: holding.last_price,
    folio: null,
    last_price_date: null,
    holding_type: "equity",
    currency: "INR",
    source: "zerodha",
    as_of: syncedAt,
  }));
  const mutualFundRows = mutualFundHoldings.map((holding) => ({
    user_id: userId,
    financial_account_id: accountId,
    provider_holding_id: `coin:${holding.tradingsymbol}:${holding.folio ?? "unknown"}`,
    symbol: holding.tradingsymbol,
    name: holding.fund,
    exchange: null,
    quantity: holding.quantity,
    average_price: holding.average_price,
    current_price: holding.last_price,
    folio: holding.folio,
    last_price_date: holding.last_price_date,
    holding_type: "mutual_fund",
    currency: "INR",
    source: "zerodha_coin",
    as_of: syncedAt,
  }));
  const rows = [...equityRows, ...mutualFundRows];
  if (new Set(mutualFundRows.map((row) => row.provider_holding_id)).size !== mutualFundRows.length) {
    throw new Error("Kite returned mutual-fund holdings without distinct folio identifiers.");
  }

  const { error: holdingsError } = await admin.rpc("replace_synced_kite_holdings", {
    p_user_id: userId,
    p_rows: rows,
  });
  if (holdingsError) {
    if (holdingsError.message.includes("Resolve pending investment estimates")) {
      throw new Error("A holding missing from the broker has a pending estimate. Check your broker and remove the estimate in Expenses before syncing.");
    }
    console.error("Could not import Zerodha holdings:", holdingsError);
    throw new Error("Could not import Zerodha holdings. No holdings were changed.");
  }

  const totalValue = rows.reduce((sum, row) => sum + row.quantity * row.current_price, 0);
  const { error: accountUpdateError } = await admin
    .from("financial_accounts")
    .update({ balance: totalValue, last_synced_at: syncedAt })
    .eq("id", accountId)
    .eq("user_id", userId);
  if (accountUpdateError) throw new Error("Holdings were imported, but the Zerodha account balance could not be updated.");

  const { error: connectionError } = await admin
    .from("zerodha_connections")
    .update({ last_synced_at: syncedAt })
    .eq("user_id", userId);
  if (connectionError) throw new Error("Holdings were imported, but sync status could not be updated.");

  return {
    holdingCount: rows.length,
    equityHoldingCount: equityRows.length,
    mutualFundCount: mutualFundRows.length,
    lastSyncedAt: syncedAt,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function fetchKiteArray(path: string, accessToken: string, resource: string): Promise<unknown[]> {
  const apiKey = requiredEnv("KITE_API_KEY");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`https://api.kite.trade/${path}`, {
      headers: {
        Authorization: `token ${apiKey}:${accessToken}`,
        "X-Kite-Version": "3",
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      let failure: unknown;
      try {
        failure = await response.json();
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
      }
      if (response.status === 401 || (isRecord(failure) && failure.error_type === "TokenException")) {
        throw new Error(expiredKiteSessionMessage);
      }
      if (isRecord(failure) && failure.error_type === "PermissionException") {
        throw new Error("Kite denied access to Coin data. Check your Kite API app permissions and subscription.");
      }
      throw new Error(`Kite ${resource} request failed (HTTP ${response.status}).`);
    }
    const payload: unknown = await response.json();
    if (!isRecord(payload) || payload.status !== "success" || !Array.isArray(payload.data)) {
      throw new Error(`Kite returned an invalid ${resource} response.`);
    }
    return payload.data;
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchLiveHoldings(accessToken: string): Promise<KiteHolding[]> {
  const holdings = await fetchKiteArray("portfolio/holdings", accessToken, "holdings");
  return holdings.map((item) => {
    if (!isRecord(item)) throw new Error("Kite returned an invalid holding.");
    const holding = {
      instrument_token: Number(item.instrument_token),
      tradingsymbol: String(item.tradingsymbol ?? ""),
      exchange: String(item.exchange ?? ""),
      quantity: Number(item.quantity),
      average_price: Number(item.average_price),
      last_price: Number(item.last_price),
    };
    if (
      !Number.isSafeInteger(holding.instrument_token)
      || !holding.tradingsymbol
      || !holding.exchange
      || !Number.isFinite(holding.quantity)
      || holding.quantity < 0
      || !Number.isFinite(holding.average_price)
      || holding.average_price < 0
      || !Number.isFinite(holding.last_price)
      || holding.last_price < 0
    ) {
      throw new Error("Kite returned an invalid holding.");
    }
    return holding;
  });
}

export async function fetchLiveMutualFundHoldings(accessToken: string): Promise<KiteMutualFundHolding[]> {
  const holdings = await fetchKiteArray("mf/holdings", accessToken, "Coin mutual-fund holdings");
  return holdings.map((item) => {
    if (!isRecord(item)) throw new Error("Kite returned an invalid mutual-fund holding.");
    const folioValue = item.folio;
    const folio = folioValue == null || folioValue === ""
      ? null
      : typeof folioValue === "string" && folioValue.trim()
        ? folioValue.trim()
        : null;
    const rawLastPriceDate = item.last_price_date;
    const lastPriceDate = rawLastPriceDate == null || rawLastPriceDate === ""
      ? null
      : typeof rawLastPriceDate === "string"
        && /^\d{4}-\d{2}-\d{2}$/.test(rawLastPriceDate)
        && !Number.isNaN(Date.parse(`${rawLastPriceDate}T00:00:00Z`))
        ? rawLastPriceDate
        : null;
    if (folioValue != null && folioValue !== "" && folio === null) {
      throw new Error("Kite returned an invalid mutual-fund folio.");
    }
    if (rawLastPriceDate != null && rawLastPriceDate !== "" && lastPriceDate === null) {
      throw new Error("Kite returned an invalid mutual-fund NAV date.");
    }

    const holding = {
      folio,
      fund: typeof item.fund === "string" ? item.fund.trim() : "",
      tradingsymbol: typeof item.tradingsymbol === "string" ? item.tradingsymbol.trim() : "",
      quantity: Number(item.quantity),
      average_price: Number(item.average_price),
      last_price: Number(item.last_price),
      last_price_date: lastPriceDate,
    };
    if (
      !holding.fund
      || !holding.tradingsymbol
      || item.quantity == null
      || item.average_price == null
      || item.last_price == null
      || !Number.isFinite(holding.quantity)
      || holding.quantity < 0
      || !Number.isFinite(holding.average_price)
      || holding.average_price < 0
      || !Number.isFinite(holding.last_price)
      || holding.last_price < 0
    ) {
      throw new Error("Kite returned an invalid mutual-fund holding.");
    }
    return holding;
  });
}

export async function syncHoldings(
  admin: SupabaseClient,
  userId: string,
): Promise<KiteActionResult> {
  const { data: connection, error } = await admin
    .from("zerodha_connections")
    .select("mode, encrypted_access_token")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error("Could not load the Zerodha connection.");
  if (!connection) throw new Error("Connect a Zerodha account before syncing.");

  const configuredMode = currentMode();
  if (connection.mode !== configuredMode) {
    throw new Error("The saved connection uses a different Kite mode. Disconnect it before changing modes.");
  }

  let holdings: KiteHolding[];
  let mutualFundHoldings: KiteMutualFundHolding[] = [];
  if (connection.mode === "mock") {
    holdings = createMockHoldings();
  } else {
    const accessToken = await decryptAccessToken(connection.encrypted_access_token);
    [holdings, mutualFundHoldings] = await Promise.all([
      fetchLiveHoldings(accessToken),
      fetchLiveMutualFundHoldings(accessToken),
    ]);
  }
  const result = await importHoldings(admin, userId, connection.mode, holdings, mutualFundHoldings);
  return { connected: true, mode: connection.mode, ...result };
}

export interface CoinSyncResult {
  connected: boolean;
  holdingsCount: number;
  sipCount: number;
  ordersCount: number;
  ordersWindowDays: number;
  syncedAt: string;
  warnings?: string[];
}

export async function syncCoinHoldings(admin: SupabaseClient, userId: string): Promise<CoinSyncResult> {
  const { data: connection, error: connectionError } = await admin
    .from("zerodha_connections")
    .select("mode, encrypted_access_token, token_expires_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (connectionError) throw new Error("Could not load the Zerodha connection.");
  if (!connection) throw new Error("No Kite connection found. Please connect to Zerodha first.");
  if (connection.mode !== currentMode()) throw new Error("The saved connection uses a different Kite mode. Disconnect it before changing modes.");
  if (kiteConnectionNeedsLogin(connection)) throw new Error(expiredKiteSessionMessage);

  const warnings: string[] = [];
  const syncedAt = new Date().toISOString();
  let mutualFundHoldings: KiteMutualFundHolding[] = [];
  let sipCount = 0;
  let ordersCount = 0;
  const ordersWindowDays = 7;

  if (connection.mode === "mock") {
    mutualFundHoldings = [
      {
        folio: "12345ABC",
        fund: "Parag Parikh Flexi Cap",
        tradingsymbol: "PPFAS",
        quantity: 412.5,
        average_price: 402.42,
        last_price: 447.59,
        last_price_date: new Date().toISOString().split("T")[0],
      },
    ];
    sipCount = 1;
    ordersCount = 2;
  } else {
    const accessToken = await decryptAccessToken(connection.encrypted_access_token);
    mutualFundHoldings = await fetchLiveMutualFundHoldings(accessToken);

    try {
      const sips = await fetchKiteArray("mf/sips", accessToken, "SIPs");
      sipCount = sips.length;
    } catch (error) {
      if (error instanceof Error && error.message === expiredKiteSessionMessage) throw error;
      const errorMsg = error instanceof Error ? error.message : "Failed to fetch SIPs";
      console.error("Coin SIP sync failed:", errorMsg);
      warnings.push(`SIP sync failed: ${errorMsg}`);
    }

    try {
      const orders = await fetchKiteArray("mf/orders", accessToken, "orders");
      ordersCount = orders.length;
    } catch (error) {
      if (error instanceof Error && error.message === expiredKiteSessionMessage) throw error;
      const errorMsg = error instanceof Error ? error.message : "Failed to fetch orders";
      console.error("Coin orders sync failed:", errorMsg);
      warnings.push(`Orders sync failed: ${errorMsg}`);
    }
  }

  if (mutualFundHoldings.length) {
    const { data: account, error: accountError } = await admin
      .from("financial_accounts")
      .select("id")
      .eq("user_id", userId)
      .eq("provider", "zerodha")
      .maybeSingle();
    if (accountError) throw new Error("Could not load the Zerodha brokerage account.");

    let accountId = account?.id;
    if (!accountId) {
      const { data, error } = await admin
        .from("financial_accounts")
        .insert({
          user_id: userId,
          name: connection.mode === "mock" ? "Zerodha Kite (Mock)" : "Zerodha Kite",
          account_type: "brokerage",
          balance: 0,
          currency: "INR",
          provider: "zerodha",
          last_synced_at: syncedAt,
        })
        .select("id")
        .single();
      if (error || !data) throw new Error("Could not create the Zerodha brokerage account.");
      accountId = data.id;
    }

    const coinRows = mutualFundHoldings.map((holding) => ({
      user_id: userId,
      financial_account_id: accountId,
      provider_holding_id: `coin:${holding.tradingsymbol}:${holding.folio ?? "unknown"}`,
      symbol: holding.tradingsymbol,
      name: holding.fund,
      exchange: null,
      quantity: holding.quantity,
      average_price: holding.average_price,
      current_price: holding.last_price,
      folio: holding.folio,
      last_price_date: holding.last_price_date,
      holding_type: "mutual_fund",
      currency: "INR",
      source: "zerodha_coin",
      as_of: syncedAt,
    }));

    if (coinRows.length) {
      const { error } = await admin
        .from("investment_holdings")
        .upsert(coinRows, { onConflict: "user_id,provider_holding_id" });
      if (error) throw new Error("Could not import Coin holdings.");
    }
  }

  const { error: connectionUpdateError } = await admin
    .from("zerodha_connections")
    .update({ last_synced_at: syncedAt })
    .eq("user_id", userId);
  if (connectionUpdateError) throw new Error("Coin sync completed, but status could not be updated.");

  return {
    connected: true,
    holdingsCount: mutualFundHoldings.length,
    sipCount,
    ordersCount,
    ordersWindowDays,
    syncedAt,
    ...(warnings.length > 0 ? { warnings } : {}),
  };
}
