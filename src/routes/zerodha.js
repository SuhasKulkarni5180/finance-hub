import { getWorkspaceData, showToast } from "../app.js";
import { runZerodhaAction } from "../services/zerodha.js";

let actionInProgress = false;

export function initializeZerodhaRoutes() {
  document.addEventListener("financehub:zerodha-connect", async () => {
    if (actionInProgress) return;
    if ((getWorkspaceData()?.holdings || []).some((holding) => Number(holding.pending_estimate) > 0)
        && !window.confirm("Pending investment estimates are not reconciled automatically. After syncing, check the broker values and remove estimates for purchases already included to avoid double-counting. Continue?")) return;
    const buttons = [...document.querySelectorAll('[data-action="connect"]')];
    actionInProgress = true;
    buttons.forEach((button) => {
      button.disabled = true;
      button.dataset.originalLabel = button.textContent;
      button.textContent = "Connecting…";
    });

    try {
      const result = await runZerodhaAction("connect");
      if (result.loginUrl) {
        window.location.assign(result.loginUrl);
        return;
      }
      document.dispatchEvent(new CustomEvent("financehub:refresh"));
      showToast(
        result.equityHoldingCount !== undefined || result.mutualFundCount !== undefined
          ? `Zerodha synced: ${result.equityHoldingCount ?? 0} equity and ${result.mutualFundCount ?? 0} Coin mutual-fund holdings.`
          : `Zerodha holdings synced: ${result.holdingCount ?? 0} holdings.`
      );
    } catch (error) {
      console.error("Zerodha connection failed:", error);
      showToast(error.message || "Couldn't connect to Zerodha. Please try again.");
    } finally {
      actionInProgress = false;
      buttons.forEach((button) => {
        button.disabled = false;
        if (button.dataset.originalLabel) button.textContent = button.dataset.originalLabel;
      });
    }
  });

  document.addEventListener("financehub:zerodha-disconnect", async () => {
    if (actionInProgress || !window.confirm("Disconnect Zerodha and remove its imported holdings from this workspace?")) return;
    actionInProgress = true;
    try {
      const result = await runZerodhaAction("disconnect");
      document.dispatchEvent(new CustomEvent("financehub:refresh"));
      showToast(result.logoutWarning || "Zerodha was disconnected and its imported holdings were removed.");
    } catch (error) {
      console.error("Zerodha disconnection failed:", error);
      showToast(error.message || "Couldn't disconnect Zerodha. Please try again.");
    } finally {
      actionInProgress = false;
    }
  });

  const result = new URL(window.location.href).searchParams.get("kite");
  if (result) {
    const url = new URL(window.location.href);
    url.searchParams.delete("kite");
    window.history.replaceState({}, "", url);
    window.setTimeout(() => {
      showToast(result === "connected"
        ? "Zerodha connected and holdings synced."
        : "Zerodha connection failed. Start again from Investments.");
    }, 0);
  }
}
