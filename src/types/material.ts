export interface MaterialGroup {
  id: string;
  dateKey: string; // Format: DD.MM.YYYY
  name: string; // Extracted between 1st and 2nd '_'
  materialPrefix: string; // e.g. MDF_ST-01_Alb_mat
  createdAt: string; // ISO timestamp
  updatedAt?: string; // ISO timestamp for sync conflict resolution
  preserveDimensionOrder?: boolean;
  collapsed?: boolean;
}

export interface MaterialItem {
  id: string;
  groupId: string;
  dateKey: string; // Format: DD.MM.YYYY
  rawQr: string;
  materialName: string;
  groupName: string;
  firstDimension?: number | null;
  secondDimension?: number | null;
  maxDimension: number | null;
  minDimension: number | null;
  dimensionsDisplay: string;
  isValidFormat: boolean;
  scannedAt: string; // ISO timestamp
  updatedAt?: string; // ISO timestamp for sync conflict resolution
  used: boolean;
}

export interface ParsedQrData {
  rawQr: string;
  materialName: string;
  groupName: string;
  firstDimension: number | null;
  secondDimension: number | null;
  maxDimension: number | null;
  minDimension: number | null;
  dimensionsDisplay: string;
  isValidFormat: boolean;
}

export type DeleteModalState =
  | { type: 'none' }
  | { type: 'single-item'; item: MaterialItem; isLastInGroup: boolean; groupName: string }
  | { type: 'group'; group: MaterialGroup; itemCount: number }
  | {
      type: 'bulk';
      itemIds: string[];
      emptiedGroups: MaterialGroup[];
      isUsedCleanup?: boolean;
    };

export interface ToastMessage {
  id: string;
  kind: 'success' | 'error' | 'info';
  text: string;
}

export interface SyncConfig {
  serverUrl: string; // Empty string means same origin
  roomId: string;
  deviceName: string;
  clientId: string;
  paired: boolean;
  autoSync: boolean;
  lastSyncedAt: string | null;
}

export interface SyncPeerInfo {
  clientId: string;
  deviceName: string;
  connectedAt: string;
}

export type SyncConnectionState = 'unpaired' | 'connecting' | 'connected' | 'disconnected';
