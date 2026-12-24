import "./styles.css";
import { showToast, showWelcome } from "./app.js";
import { initializeAuth } from "./routes/auth.js";
import { initializeGoalRoutes } from "./routes/goals.js";
import { initializeInvestmentRoutes } from "./routes/investments.js";
import { initializeIncomePrivacy } from "./routes/income-privacy.js";
import { initializeLiabilityRoutes } from "./routes/liabilities.js";
import { initializeProtectionRoutes } from "./routes/protection.js";
import { initializeRetirementRoutes } from "./routes/retirement.js";
import { initializeTransactionRoutes } from "./routes/transactions.js";
import { initializeCreditBillSplitRoutes } from "./routes/credit-bill-split.js";
import { initializeZerodhaRoutes } from "./routes/zerodha.js";
import { initializeCoinRoutes } from "./routes/coin.js";
import { initializeQuickAddRoutes } from "./routes/quick-add.js";
import { initializeSettingsRoutes } from "./routes/settings.js";
import { initializeInstall } from "./lib/install.js";
import { initializeDocumentUploadControls } from "./lib/document-upload-controls.js";

initializeInstall();
initializeDocumentUploadControls();
initializeGoalRoutes();
initializeIncomePrivacy();
initializeInvestmentRoutes();
initializeLiabilityRoutes();
initializeProtectionRoutes();
initializeRetirementRoutes();
initializeTransactionRoutes();
initializeCreditBillSplitRoutes();
initializeZerodhaRoutes();
initializeCoinRoutes();
initializeQuickAddRoutes();
initializeSettingsRoutes();
initializeAuth().catch((error) => {
  console.error("Authentication initialization failed:", error);
  showWelcome();
  showToast("Authentication could not be initialized. Check the Supabase configuration.");
});

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    const serviceWorkerUrl = new URL(`${import.meta.env.BASE_URL}service-worker.js`, window.location.origin);
    navigator.serviceWorker.register(serviceWorkerUrl).catch((error) => {
      console.error("Service worker registration failed:", error);
    });
  });
}
