export type ZerodhaMode = "mock" | "live";

export interface ZerodhaConnection {
  connected: boolean;
  mode?: ZerodhaMode;
  brokerUserId?: string;
  userName?: string;
  lastSyncedAt?: string;
}

export interface ZerodhaActionResult {
  connected?: boolean;
  mode?: ZerodhaMode;
  loginUrl?: string;
  holdingCount?: number;
  lastSyncedAt?: string;
  logoutWarning?: string;
}
