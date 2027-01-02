import { getWorkspaceData, showToast } from "../app.js";
import { runZerodhaAction } from "../services/zerodha.js";

let syncInProgress = false;

export function initializeCoinRoutes() {
  document.addEventListener("financehub:coin-sync", async () => {
    if (syncInProgress) return;
    if ((getWorkspaceData()?.holdings || []).some((holding) => Number(holding.pending_estimate) > 0)
        && !window.confirm("Pending investment estimates are not reconciled automatically. After syncing, check the broker values and remove estimates for purchases already included to avoid double-counting. Continue?")) return;
    const buttons = [...document.querySelectorAll('[data-action="sync-coin"]')];
    syncInProgress = true;
    buttons.forEach((button) => {
      button.disabled = true;
      button.dataset.originalLabel = button.textContent;
      button.textContent = "Syncing…";
    });

    try {
      const result = await runZerodhaAction("sync-coin");
      if (result.warnings?.some((warning) => warning.startsWith("Holdings sync failed:"))) {
        throw new Error("Coin holdings could not be synced. Use Sync holdings to renew your Kite login, then retry Coin sync.");
      }
      document.dispatchEvent(new CustomEvent("financehub:refresh"));
      const message = result.warnings?.length > 0
        ? `Coin holdings synced: ${result.holdingsCount ?? 0} mutual fund holdings. Some Coin data could not be synced.`
        : `Coin synced: ${result.holdingsCount ?? 0} mutual fund holdings, ${result.sipCount ?? 0} SIPs.`;
      const warnings = result.warnings?.length > 0 ? ` Warnings: ${result.warnings.join("; ")}` : "";
      showToast(message + warnings);
    } catch (error) {
      console.error("Coin sync failed:", error);
      showToast(error.message || "Couldn't sync Coin data. Please try again.");
    } finally {
      syncInProgress = false;
      buttons.forEach((button) => {
        button.disabled = false;
        if (button.dataset.originalLabel) button.textContent = button.dataset.originalLabel;
      });
    }
  });
}
