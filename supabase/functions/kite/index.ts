import {
  corsHeaders,
  createOAuthState,
  currentMode,
  decryptAccessToken,
  getAdminClient,
  getAuthenticatedUser,
  isMockMode,
  jsonResponse,
  requiredEnv,
  syncHoldings,
  syncCoinHoldings,
} from "../_shared/kite.ts";
import { kiteConnectionNeedsLogin } from "../_shared/kite-connection.js";

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  try {
    const user = await getAuthenticatedUser(request);
    const admin = getAdminClient();
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ error: "Request body must be valid JSON." }, 400);
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonResponse({ error: "Request body must be a JSON object." }, 400);
    }
    const action = (body as { action?: unknown }).action;
    if (typeof action !== "string") {
      return jsonResponse({ error: "A Kite action is required." }, 400);
    }

    if (action === "connect") {
      const { data: connection, error } = await admin
        .from("zerodha_connections")
        .select("mode, token_expires_at")
        .eq("user_id", user.id)
        .maybeSingle();
      if (error) throw new Error("Could not load the Zerodha connection.");

      if (connection && connection.mode !== currentMode()) {
        throw new Error("The saved connection uses a different Kite mode. Disconnect it before changing modes.");
      }
      if (connection && !kiteConnectionNeedsLogin(connection)) {
        return jsonResponse(await syncHoldings(admin, user.id));
      }

      const { state, stateHash } = await createOAuthState();
      const { error: stateError } = await admin.from("zerodha_oauth_states").insert({
        state_hash: stateHash,
        user_id: user.id,
        expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
      });
      if (stateError) throw new Error("Could not start a secure Kite login.");
      const { error: cleanupError } = await admin
        .from("zerodha_oauth_states")
        .delete()
        .lt("expires_at", new Date().toISOString());
      if (cleanupError) throw new Error("Could not clean up expired Kite login states.");

      if (isMockMode()) {
        const callback = new URL(requiredEnv("KITE_CALLBACK_URL"));
        callback.searchParams.set("state", state);
        callback.searchParams.set("mock", "true");
        return jsonResponse({ loginUrl: callback.toString(), mode: currentMode() });
      }

      const apiKey = requiredEnv("KITE_API_KEY");
      const callbackUrl = new URL(requiredEnv("KITE_CALLBACK_URL"));
      if (!callbackUrl.pathname.endsWith("/functions/v1/kite-callback")) {
        throw new Error("KITE_CALLBACK_URL must point to the kite-callback Edge Function.");
      }
      if (callbackUrl.protocol !== "https:" && callbackUrl.hostname !== "localhost" && callbackUrl.hostname !== "127.0.0.1") {
        throw new Error("KITE_CALLBACK_URL must use HTTPS outside local development.");
      }
      const redirectParams = new URLSearchParams({ state }).toString();
      const loginUrl = new URL("https://kite.zerodha.com/connect/login");
      loginUrl.searchParams.set("v", "3");
      loginUrl.searchParams.set("api_key", apiKey);
      loginUrl.searchParams.set("redirect_params", redirectParams);
      return jsonResponse({ loginUrl: loginUrl.toString(), mode: currentMode() });
    }

    if (action === "disconnect") {
      const { data: connection, error: readError } = await admin
        .from("zerodha_connections")
        .select("mode, encrypted_access_token")
        .eq("user_id", user.id)
        .maybeSingle();
      if (readError) throw new Error("Could not load the Zerodha connection.");
      if (!connection) return jsonResponse({ connected: false });

      let logoutWarning = false;
      if (connection.mode === "live" && connection.encrypted_access_token) {
        const apiKey = requiredEnv("KITE_API_KEY");
        const accessToken = await decryptAccessToken(connection.encrypted_access_token);
        try {
          const response = await fetch("https://api.kite.trade/session/token", {
            method: "DELETE",
            headers: {
              Authorization: `token ${apiKey}:${accessToken}`,
              "X-Kite-Version": "3",
            },
          });
          logoutWarning = !response.ok;
        } catch (error) {
          console.error("Kite session invalidation failed:", error instanceof Error ? error.message : "Network error.");
          logoutWarning = true;
        }
      }

      const { error: deleteHoldingsError } = await admin
        .from("investment_holdings")
        .delete()
        .eq("user_id", user.id)
        .eq("source", "zerodha");
      if (deleteHoldingsError) throw new Error("Could not remove imported Zerodha holdings.");
      const { error: deleteAccountError } = await admin
        .from("financial_accounts")
        .delete()
        .eq("user_id", user.id)
        .eq("provider", "zerodha");
      if (deleteAccountError) throw new Error("Could not remove the Zerodha brokerage account.");
      const { error: deleteConnectionError } = await admin
        .from("zerodha_connections")
        .delete()
        .eq("user_id", user.id);
      if (deleteConnectionError) throw new Error("Could not remove the saved Zerodha connection.");
      return jsonResponse({
        connected: false,
        ...(logoutWarning ? { logoutWarning: "Kite did not confirm remote logout. Local data was removed; check your Kite session separately." } : {}),
      });
    }

    if (action === "sync") {
      return jsonResponse(await syncHoldings(admin, user.id));
    }

    if (action === "sync-coin") {
      return jsonResponse(await syncCoinHoldings(admin, user.id));
    }

    return jsonResponse({ error: "Unsupported Kite action." }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The Kite request failed.";
    const status = message.includes("Authentication") || message.includes("session is invalid") ? 401 : 400;
    return jsonResponse({ error: message }, status);
  }
});
