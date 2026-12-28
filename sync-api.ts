import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Request, Response, Router } from 'express';
import express from 'express';

interface SyncGroup {
  id: string;
  dateKey: string;
  name: string;
  materialPrefix: string;
  createdAt: string;
  updatedAt?: string;
  preserveDimensionOrder?: boolean;
  collapsed?: boolean;
}

interface SyncItem {
  id: string;
  groupId: string;
  dateKey: string;
  rawQr: string;
  materialName: string;
  groupName: string;
  firstDimension?: number | null;
  secondDimension?: number | null;
  maxDimension: number | null;
  minDimension: number | null;
  dimensionsDisplay: string;
  isValidFormat: boolean;
  scannedAt: string;
  updatedAt?: string;
  used: boolean;
}

interface RoomState {
  groups: SyncGroup[];
  items: SyncItem[];
  updatedAt: string;
}

interface SseClient {
  clientId: string;
  deviceName: string;
  connectedAt: string;
  res: Response;
}

const DATA_DIR = path.resolve(process.cwd(), '.sync-data');
const DATA_FILE = path.join(DATA_DIR, 'rooms.json');

const rooms = new Map<string, RoomState>();
const roomClients = new Map<string, Map<string, SseClient>>();

function sanitizeRoomId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (cleaned.length < 3 || cleaned.length > 48) return null;
  return cleaned;
}

function sanitizeString(raw: unknown, fallback = '', maxLen = 500): string {
  if (typeof raw !== 'string') return fallback;
  return raw.slice(0, maxLen);
}

function getEntityTime(isoA?: string, isoB?: string): number {
  const tA = isoA ? Date.parse(isoA) : NaN;
  if (Number.isFinite(tA)) return tA;
  const tB = isoB ? Date.parse(isoB) : NaN;
  if (Number.isFinite(tB)) return tB;
  return 0;
}

function validateGroup(raw: unknown): SyncGroup | null {
  if (!raw || typeof raw !== 'object') return null;
  const g = raw as Record<string, unknown>;
  const id = sanitizeString(g.id, '', 120).trim();
  const dateKey = sanitizeString(g.dateKey, '', 32).trim();
  const name = sanitizeString(g.name, '', 200).trim();
  if (!id || !dateKey || !name) return null;
  return {
    id,
    dateKey,
    name,
    materialPrefix: sanitizeString(g.materialPrefix, `MAT_${name}`, 250).trim(),
    createdAt: sanitizeString(g.createdAt, new Date().toISOString(), 64),
    updatedAt: sanitizeString(g.updatedAt, sanitizeString(g.createdAt, new Date().toISOString(), 64), 64),
    preserveDimensionOrder: Boolean(g.preserveDimensionOrder),
    collapsed: Boolean(g.collapsed),
  };
}

function validateItem(raw: unknown): SyncItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const it = raw as Record<string, unknown>;
  const id = sanitizeString(it.id, '', 120).trim();
  const groupId = sanitizeString(it.groupId, '', 120).trim();
  const rawQr = sanitizeString(it.rawQr, '', 600).trim();
  if (!id || !groupId || !rawQr) return null;

  const numOrNull = (val: unknown): number | null =>
    typeof val === 'number' && Number.isFinite(val) ? val : null;

  const scannedAt = sanitizeString(it.scannedAt, new Date().toISOString(), 64);

  return {
    id,
    groupId,
    dateKey: sanitizeString(it.dateKey, '', 32).trim(),
    rawQr,
    materialName: sanitizeString(it.materialName, rawQr, 300),
    groupName: sanitizeString(it.groupName, 'Fără grup', 200),
    firstDimension: numOrNull(it.firstDimension),
    secondDimension: numOrNull(it.secondDimension),
    maxDimension: numOrNull(it.maxDimension),
    minDimension: numOrNull(it.minDimension),
    dimensionsDisplay: sanitizeString(it.dimensionsDisplay, rawQr, 300),
    isValidFormat: Boolean(it.isValidFormat),
    scannedAt,
    updatedAt: sanitizeString(it.updatedAt, scannedAt, 64),
    used: Boolean(it.used),
  };
}

function loadRoomsFromDisk(): void {
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    const raw = fs.readFileSync(DATA_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Record<string, RoomState>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [roomId, state] of Object.entries(parsed)) {
      const validId = sanitizeRoomId(roomId);
      if (!validId || !state || typeof state !== 'object') continue;
      const groups = Array.isArray(state.groups)
        ? state.groups.map(validateGroup).filter((g): g is SyncGroup => g !== null)
        : [];
      const items = Array.isArray(state.items)
        ? state.items.map(validateItem).filter((i): i is SyncItem => i !== null)
        : [];
      rooms.set(validId, {
        groups,
        items,
        updatedAt: typeof state.updatedAt === 'string' ? state.updatedAt : new Date().toISOString(),
      });
    }
  } catch {
    // Ignore corrupted cache file gracefully
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleSaveRooms(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const obj: Record<string, RoomState> = {};
      for (const [roomId, state] of rooms.entries()) {
        obj[roomId] = state;
      }
      fs.writeFileSync(DATA_FILE, JSON.stringify(obj), 'utf-8');
    } catch {
      // Ignore write failures in read-only environments
    }
  }, 400);
}

function getOrCreateRoom(roomId: string): RoomState {
  let state = rooms.get(roomId);
  if (!state) {
    state = {
      groups: [],
      items: [],
      updatedAt: new Date().toISOString(),
    };
    rooms.set(roomId, state);
  }
  return state;
}

function mergeGroupList(existing: SyncGroup[], incoming: SyncGroup[]): SyncGroup[] {
  const byId = new Map<string, SyncGroup>();
  for (const g of existing) byId.set(g.id, g);
  for (const g of incoming) {
    const prev = byId.get(g.id);
    if (!prev) {
      byId.set(g.id, g);
    } else {
      const prevTime = getEntityTime(prev.updatedAt, prev.createdAt);
      const nextTime = getEntityTime(g.updatedAt, g.createdAt);
      if (nextTime >= prevTime) {
        byId.set(g.id, { ...prev, ...g });
      }
    }
  }
  return Array.from(byId.values());
}

function mergeItemList(existing: SyncItem[], incoming: SyncItem[]): SyncItem[] {
  const byId = new Map<string, SyncItem>();
  for (const it of existing) byId.set(it.id, it);
  for (const it of incoming) {
    const prev = byId.get(it.id);
    if (!prev) {
      byId.set(it.id, it);
    } else {
      const prevTime = getEntityTime(prev.updatedAt, prev.scannedAt);
      const nextTime = getEntityTime(it.updatedAt, it.scannedAt);
      if (nextTime >= prevTime) {
        byId.set(it.id, { ...prev, ...it });
      }
    }
  }
  return Array.from(byId.values());
}

function getRoomPeers(roomId: string) {
  const clients = roomClients.get(roomId);
  if (!clients) return [];
  return Array.from(clients.values()).map((c) => ({
    clientId: c.clientId,
    deviceName: c.deviceName,
    connectedAt: c.connectedAt,
  }));
}

function broadcast(
  roomId: string,
  eventName: string,
  payload: unknown,
  excludeClientId?: string
): void {
  const clients = roomClients.get(roomId);
  if (!clients || clients.size === 0) return;
  const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const [id, client] of clients.entries()) {
    if (excludeClientId && id === excludeClientId) continue;
    try {
      client.res.write(serialized);
    } catch {
      clients.delete(id);
    }
  }
}

export function getLanAddresses(): string[] {
  const results: string[] = [];
  const nets = os.networkInterfaces();
  for (const ifaceList of Object.values(nets)) {
    if (!ifaceList) continue;
    for (const iface of ifaceList) {
      if (iface.family === 'IPv4' && !iface.internal) {
        results.push(iface.address);
      }
    }
  }
  return results;
}

loadRoomsFromDisk();

export function createSyncRouter(): Router {
  const router = express.Router();

  // CORS middleware for LAN PWA clients connecting from another origin
  router.use((req: Request, res: Response, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  router.use(express.json({ limit: '5mb' }));

  // Server info (LAN IPs for easy phone pairing)
  router.get('/info', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      lanAddresses: getLanAddresses(),
      timestamp: new Date().toISOString(),
    });
  });

  // Live SSE stream for a room
  router.get('/stream', (req: Request, res: Response) => {
    const roomId = sanitizeRoomId(req.query.room);
    if (!roomId) {
      res.status(400).json({ error: 'Cod cameră invalid (3-48 caractere).' });
      return;
    }
    const clientId = sanitizeString(req.query.clientId, `c-${Date.now()}`, 80).trim();
    const deviceName = sanitizeString(req.query.deviceName, 'Dispozitiv', 60).trim() || 'Dispozitiv';

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let clients = roomClients.get(roomId);
    if (!clients) {
      clients = new Map<string, SseClient>();
      roomClients.set(roomId, clients);
    }

    const client: SseClient = {
      clientId,
      deviceName,
      connectedAt: new Date().toISOString(),
      res,
    };
    clients.set(clientId, client);

    // Send initial connection ack + peers
    res.write(
      `event: sync:presence\ndata: ${JSON.stringify({ peers: getRoomPeers(roomId) })}\n\n`
    );
    broadcast(roomId, 'sync:presence', { peers: getRoomPeers(roomId) }, clientId);

    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(heartbeat);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(heartbeat);
      const currentMap = roomClients.get(roomId);
      if (currentMap && currentMap.get(clientId) === client) {
        currentMap.delete(clientId);
        broadcast(roomId, 'sync:presence', { peers: getRoomPeers(roomId) });
        if (currentMap.size === 0) {
          roomClients.delete(roomId);
        }
      }
    });
  });

  // Full bidirectional idempotent sync
  router.post('/full', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const roomId = sanitizeRoomId(body?.roomId);
    if (!roomId) {
      res.status(400).json({ error: 'Cod cameră invalid (3-48 caractere).' });
      return;
    }

    const clientId = sanitizeString(body.clientId, '', 80).trim();
    const deviceName = sanitizeString(body.deviceName, 'Dispozitiv', 60).trim() || 'Dispozitiv';
    const mode = body.mode === 'replace' ? 'replace' : 'merge';

    const incomingGroups = Array.isArray(body.groups)
      ? body.groups.map(validateGroup).filter((g): g is SyncGroup => g !== null)
      : [];
    const incomingItems = Array.isArray(body.items)
      ? body.items.map(validateItem).filter((i): i is SyncItem => i !== null)
      : [];

    const room = getOrCreateRoom(roomId);
    if (mode === 'replace') {
      room.groups = incomingGroups;
      room.items = incomingItems;
    } else {
      room.groups = mergeGroupList(room.groups, incomingGroups);
      room.items = mergeItemList(room.items, incomingItems);
    }
    room.updatedAt = new Date().toISOString();
    scheduleSaveRooms();

    broadcast(
      roomId,
      'sync:full-updated',
      {
        roomId,
        groups: room.groups,
        items: room.items,
        fromClientId: clientId,
        fromDeviceName: deviceName,
        updatedAt: room.updatedAt,
      },
      clientId
    );

    res.json({
      ok: true,
      roomId,
      groups: room.groups,
      items: room.items,
      peers: getRoomPeers(roomId),
      updatedAt: room.updatedAt,
    });
  });

  // Push a single material item (+ its parent group metadata) in 1 tap
  router.post('/push-item', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const roomId = sanitizeRoomId(body?.roomId);
    if (!roomId) {
      res.status(400).json({ error: 'Cod cameră invalid.' });
      return;
    }

    const clientId = sanitizeString(body.clientId, '', 80).trim();
    const deviceName = sanitizeString(body.deviceName, 'Dispozitiv', 60).trim() || 'Dispozitiv';
    const item = validateItem(body.item);
    const group = validateGroup(body.group);

    if (!item) {
      res.status(400).json({ error: 'Datele materialului lipsesc sau sunt invalide.' });
      return;
    }

    const room = getOrCreateRoom(roomId);
    if (group) {
      room.groups = mergeGroupList(room.groups, [group]);
    }
    room.items = mergeItemList(room.items, [item]);
    room.updatedAt = new Date().toISOString();
    scheduleSaveRooms();

    broadcast(
      roomId,
      'sync:item-pushed',
      {
        roomId,
        item,
        group,
        fromClientId: clientId,
        fromDeviceName: deviceName,
        updatedAt: room.updatedAt,
      },
      clientId
    );

    res.json({
      ok: true,
      roomId,
      itemId: item.id,
      peers: getRoomPeers(roomId),
      updatedAt: room.updatedAt,
    });
  });

  // Push multiple items (e.g. from bulk selection)
  router.post('/push-items', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const roomId = sanitizeRoomId(body?.roomId);
    if (!roomId) {
      res.status(400).json({ error: 'Cod cameră invalid.' });
      return;
    }

    const clientId = sanitizeString(body.clientId, '', 80).trim();
    const deviceName = sanitizeString(body.deviceName, 'Dispozitiv', 60).trim() || 'Dispozitiv';
    const incomingItems = Array.isArray(body.items)
      ? body.items.map(validateItem).filter((i): i is SyncItem => i !== null)
      : [];
    const incomingGroups = Array.isArray(body.groups)
      ? body.groups.map(validateGroup).filter((g): g is SyncGroup => g !== null)
      : [];

    if (incomingItems.length === 0) {
      res.status(400).json({ error: 'Nu au fost trimise materiale valide.' });
      return;
    }

    const room = getOrCreateRoom(roomId);
    if (incomingGroups.length > 0) {
      room.groups = mergeGroupList(room.groups, incomingGroups);
    }
    room.items = mergeItemList(room.items, incomingItems);
    room.updatedAt = new Date().toISOString();
    scheduleSaveRooms();

    broadcast(
      roomId,
      'sync:items-pushed',
      {
        roomId,
        items: incomingItems,
        groups: incomingGroups,
        fromClientId: clientId,
        fromDeviceName: deviceName,
        updatedAt: room.updatedAt,
      },
      clientId
    );

    res.json({
      ok: true,
      roomId,
      count: incomingItems.length,
      peers: getRoomPeers(roomId),
      updatedAt: room.updatedAt,
    });
  });

  // Push a single group (e.g., cloned empty group)
  router.post('/push-group', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const roomId = sanitizeRoomId(body?.roomId);
    if (!roomId) {
      res.status(400).json({ error: 'Cod cameră invalid.' });
      return;
    }

    const clientId = sanitizeString(body.clientId, '', 80).trim();
    const deviceName = sanitizeString(body.deviceName, 'Dispozitiv', 60).trim() || 'Dispozitiv';
    const group = validateGroup(body.group);

    if (!group) {
      res.status(400).json({ error: 'Datele grupului lipsesc sau sunt invalide.' });
      return;
    }

    const room = getOrCreateRoom(roomId);
    room.groups = mergeGroupList(room.groups, [group]);
    room.updatedAt = new Date().toISOString();
    scheduleSaveRooms();

    broadcast(
      roomId,
      'sync:group-pushed',
      {
        roomId,
        group,
        fromClientId: clientId,
        fromDeviceName: deviceName,
        updatedAt: room.updatedAt,
      },
      clientId
    );

    res.json({
      ok: true,
      roomId,
      groupId: group.id,
      peers: getRoomPeers(roomId),
      updatedAt: room.updatedAt,
    });
  });

  return router;
}
