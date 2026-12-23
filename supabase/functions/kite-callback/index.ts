import {
  consumeOAuthState,
  encryptAccessToken,
  getAdminClient,
  getTokenExpiry,
  importHoldings,
  isMockMode,
  redirectToApp,
  requiredEnv,
  createMockHoldings,
  fetchLiveHoldings,
  fetchLiveMutualFundHoldings,
  type KiteHolding,
  type KiteMutualFundHolding,
} from "../_shared/kite.ts";

async function exchangeRequestToken(requestToken: string): Promise<Record<string, unknown>> {
  const apiKey = requiredEnv("KITE_API_KEY");
  const apiSecret = requiredEnv("KITE_API_SECRET");
  const input = new TextEncoder().encode(`${apiKey}${requestToken}${apiSecret}`);
  const digest = await crypto.subtle.digest("SHA-256", input);
  const checksum = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");

  const response = await fetch("https://api.kite.trade/session/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "X-Kite-Version": "3",
    },
    body: new URLSearchParams({ api_key: apiKey, request_token: requestToken, checksum }),
  });
  if (!response.ok) throw new Error("Kite token exchange failed.");
  const payload = await response.json();
  if (payload?.status !== "success" || !payload.data?.access_token || !payload.data?.user_id) {
    throw new Error("Kite returned an invalid token response.");
  }
  return payload.data;
}

Deno.serve(async (request: Request) => {
  if (request.method !== "GET") return new Response("Method not allowed.", { status: 405 });
  let userId: string | null = null;
  try {
    const url = new URL(request.url);
    const state = url.searchParams.get("state");
    if (!state || state.length !== 64) throw new Error("Invalid Kite login state.");

    const admin = getAdminClient();
    userId = await consumeOAuthState(admin, state);
    if (!userId) throw new Error("Kite login state is invalid or expired.");

    const isMockCallback = url.searchParams.get("mock") === "true";
    if (isMockCallback && !isMockMode()) throw new Error("Mock login is disabled.");
    if (!isMockCallback && isMockMode()) throw new Error("Live Kite login is disabled in mock mode.");
    if (!isMockCallback && url.searchParams.get("status") !== "success") {
      throw new Error("Kite login was not completed.");
    }

    let mode: "mock" | "live" = "live";
    let profile: Record<string, unknown>;
    let holdings: KiteHolding[];
    let mutualFundHoldings: KiteMutualFundHolding[] = [];
    if (isMockCallback) {
      mode = "mock";
      profile = { user_id: "MOCKUSER", user_name: "Mock Zerodha User", email: null };
      holdings = createMockHoldings();
    } else {
      const requestToken = url.searchParams.get("request_token");
      if (!requestToken || requestToken.length > 512) throw new Error("Kite did not provide a valid request token.");
      const tokenData = await exchangeRequestToken(requestToken);
      const encryptedAccessToken = await encryptAccessToken(String(tokenData.access_token));
      profile = tokenData;
      const accessToken = String(tokenData.access_token);
      [holdings, mutualFundHoldings] = await Promise.all([
        fetchLiveHoldings(accessToken),
        fetchLiveMutualFundHoldings(accessToken),
      ]);

      const { error } = await admin.from("zerodha_connections").upsert({
        user_id: userId,
        mode: "live",
        broker_user_id: String(tokenData.user_id),
        user_name: typeof tokenData.user_name === "string" ? tokenData.user_name : null,
        email: typeof tokenData.email === "string" ? tokenData.email : null,
        encrypted_access_token: encryptedAccessToken,
        token_expires_at: getTokenExpiry(),
      }, { onConflict: "user_id" });
      if (error) throw new Error("Could not securely save the Kite connection.");
    }

    if (isMockCallback) {
      const { error } = await admin.from("zerodha_connections").upsert({
        user_id: userId,
        mode: "mock",
        broker_user_id: String(profile.user_id),
        user_name: String(profile.user_name),
        email: null,
        encrypted_access_token: null,
        token_expires_at: null,
      }, { onConflict: "user_id" });
      if (error) throw new Error("Could not save the mock Kite connection.");
    }

    await importHoldings(admin, userId, mode, holdings, mutualFundHoldings);
    return redirectToApp("connected");
  } catch (error) {
    console.error("Kite callback failed:", error instanceof Error ? error.message : "Unknown callback error.");
    try {
      return redirectToApp("error");
    } catch {
      return new Response("Kite connection could not be completed. Return to Finance Hub and try again.", { status: 400 });
    }
  }
});
