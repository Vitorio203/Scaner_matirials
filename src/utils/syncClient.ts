import {
  MaterialGroup,
  MaterialItem,
  SyncConfig,
  SyncPeerInfo,
} from '../types/material';
import { computeItemDimensionsDisplay, generateId } from './qrParser';

const SYNC_CONFIG_STORAGE_KEY = 'scaner_materiale_sync_config_v1';

export function getDefaultDeviceName(): string {
  const suffix = Math.floor(1000 + Math.random() * 9000);
  if (typeof navigator !== 'undefined') {
    const ua = navigator.userAgent.toLowerCase();
    if (/android/.test(ua)) return `Android-${suffix}`;
    if (/iphone|ipad|ipod/.test(ua)) return `iPhone-${suffix}`;
    if (/windows/.test(ua)) return `PC-${suffix}`;
    if (/macintosh|mac os/.test(ua)) return `Mac-${suffix}`;
  }
  return `Dispozitiv-${suffix}`;
}

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function loadSyncConfig(): SyncConfig {
  const fallback: SyncConfig = {
    serverUrl: '',
    roomId: '',
    deviceName: getDefaultDeviceName(),
    clientId: generateId(),
    paired: false,
    autoSync: true,
    lastSyncedAt: null,
  };
  try {
    const raw = localStorage.getItem(SYNC_CONFIG_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SyncConfig>;
    return {
      serverUrl: typeof parsed.serverUrl === 'string' ? parsed.serverUrl.trim() : '',
      roomId: typeof parsed.roomId === 'string' ? parsed.roomId.trim().toUpperCase() : '',
      deviceName:
        typeof parsed.deviceName === 'string' && parsed.deviceName.trim()
          ? parsed.deviceName.trim()
          : fallback.deviceName,
      clientId:
        typeof parsed.clientId === 'string' && parsed.clientId.trim()
          ? parsed.clientId.trim()
          : fallback.clientId,
      paired: Boolean(parsed.paired && parsed.roomId),
      autoSync: parsed.autoSync !== false,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
    };
  } catch {
    return fallback;
  }
}

export function saveSyncConfig(config: SyncConfig): void {
  try {
    localStorage.setItem(SYNC_CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function normalizeServerUrl(input: string): string {
  const trimmed = input.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `http://${trimmed}`;
}

export function buildApiBase(serverUrl: string): string {
  const normalized = normalizeServerUrl(serverUrl);
  return `${normalized}/api/sync`;
}

export function sanitizeRoomCode(input: string): string {
  return input.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
}

function getEntityTimestamp(primary?: string, fallback?: string): number {
  const t1 = primary ? Date.parse(primary) : NaN;
  if (Number.isFinite(t1)) return t1;
  const t2 = fallback ? Date.parse(fallback) : NaN;
  if (Number.isFinite(t2)) return t2;
  return 0;
}

export function mergeGroupsIdempotent(
  localGroups: MaterialGroup[],
  remoteGroups: MaterialGroup[]
): MaterialGroup[] {
  const byId = new Map<string, MaterialGroup>();
  for (const g of localGroups) {
    byId.set(g.id, g);
  }
  for (const rg of remoteGroups) {
    const existing = byId.get(rg.id);
    if (!existing) {
      byId.set(rg.id, rg);
    } else {
      const localTime = getEntityTimestamp(existing.updatedAt, existing.createdAt);
      const remoteTime = getEntityTimestamp(rg.updatedAt, rg.createdAt);
      if (remoteTime >= localTime) {
        // Keep local collapsed state so another user collapsing a group doesn't hide yours
        byId.set(rg.id, {
          ...existing,
          ...rg,
          collapsed: existing.collapsed,
        });
      }
    }
  }
  return Array.from(byId.values());
}

export function mergeItemsIdempotent(
  localItems: MaterialItem[],
  remoteItems: MaterialItem[],
  mergedGroups: MaterialGroup[]
): MaterialItem[] {
  const groupMap = new Map<string, MaterialGroup>();
  for (const g of mergedGroups) groupMap.set(g.id, g);

  const byId = new Map<string, MaterialItem>();
  for (const item of localItems) {
    byId.set(item.id, item);
  }
  for (const rItem of remoteItems) {
    const existing = byId.get(rItem.id);
    const parentGroup = groupMap.get(rItem.groupId);
    const display = computeItemDimensionsDisplay(
      rItem,
      Boolean(parentGroup?.preserveDimensionOrder)
    );
    const normalizedItem: MaterialItem = {
      ...rItem,
      dimensionsDisplay: display,
    };

    if (!existing) {
      byId.set(normalizedItem.id, normalizedItem);
    } else {
      const localTime = getEntityTimestamp(existing.updatedAt, existing.scannedAt);
      const remoteTime = getEntityTimestamp(normalizedItem.updatedAt, normalizedItem.scannedAt);
      if (remoteTime >= localTime) {
        byId.set(normalizedItem.id, { ...existing, ...normalizedItem });
      }
    }
  }
  return Array.from(byId.values());
}

export interface FullSyncResponse {
  ok: boolean;
  roomId: string;
  groups: MaterialGroup[];
  items: MaterialItem[];
  peers: SyncPeerInfo[];
  updatedAt: string;
}

export interface SyncInfoResponse {
  ok: boolean;
  lanAddresses: string[];
  timestamp: string;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let message = `Eroare server (${res.status})`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (errBody?.error) message = errBody.error;
    } catch {
      // ignore parse error
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export async function fetchSyncInfo(serverUrl: string): Promise<SyncInfoResponse> {
  const res = await fetch(`${buildApiBase(serverUrl)}/info`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  return parseJsonOrThrow<SyncInfoResponse>(res);
}

export async function performFullSync(
  config: SyncConfig,
  groups: MaterialGroup[],
  items: MaterialItem[]
): Promise<FullSyncResponse> {
  const res = await fetch(`${buildApiBase(config.serverUrl)}/full`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      roomId: config.roomId,
      clientId: config.clientId,
      deviceName: config.deviceName,
      groups,
      items,
      mode: 'merge',
    }),
  });
  return parseJsonOrThrow<FullSyncResponse>(res);
}

export async function pushSingleItem(
  config: SyncConfig,
  item: MaterialItem,
  group?: MaterialGroup
): Promise<{ ok: boolean; itemId: string; peers: SyncPeerInfo[]; updatedAt: string }> {
  const res = await fetch(`${buildApiBase(config.serverUrl)}/push-item`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      roomId: config.roomId,
      clientId: config.clientId,
      deviceName: config.deviceName,
      item: { ...item, updatedAt: item.updatedAt || new Date().toISOString() },
      group: group
        ? { ...group, updatedAt: group.updatedAt || group.createdAt }
        : undefined,
    }),
  });
  return parseJsonOrThrow(res);
}

export async function pushMultipleItems(
  config: SyncConfig,
  items: MaterialItem[],
  groups: MaterialGroup[]
): Promise<{ ok: boolean; count: number; peers: SyncPeerInfo[]; updatedAt: string }> {
  const now = new Date().toISOString();
  const res = await fetch(`${buildApiBase(config.serverUrl)}/push-items`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      roomId: config.roomId,
      clientId: config.clientId,
      deviceName: config.deviceName,
      items: items.map((it) => ({ ...it, updatedAt: it.updatedAt || now })),
      groups: groups.map((g) => ({ ...g, updatedAt: g.updatedAt || g.createdAt })),
    }),
  });
  return parseJsonOrThrow(res);
}

export async function pushSingleGroup(
  config: SyncConfig,
  group: MaterialGroup
): Promise<{ ok: boolean; groupId: string; peers: SyncPeerInfo[]; updatedAt: string }> {
  const res = await fetch(`${buildApiBase(config.serverUrl)}/push-group`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      roomId: config.roomId,
      clientId: config.clientId,
      deviceName: config.deviceName,
      group: { ...group, updatedAt: group.updatedAt || group.createdAt },
    }),
  });
  return parseJsonOrThrow(res);
}

export function buildPairingLink(config: SyncConfig): string {
  const origin =
    typeof window !== 'undefined' ? window.location.origin + window.location.pathname : '';
  const url = new URL(origin || 'http://localhost:3000/');
  url.searchParams.set('syncRoom', config.roomId);
  if (config.serverUrl) {
    url.searchParams.set('syncServer', normalizeServerUrl(config.serverUrl));
  }
  return url.toString();
}
