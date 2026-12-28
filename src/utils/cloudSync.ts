import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';
import { MaterialGroup, MaterialItem, SyncPeerInfo } from '../types/material';
import { formatDateKey } from './qrParser';
import {
  mergeGroupsIdempotent,
  mergeItemsIdempotent,
  sanitizeRoomCode,
} from './syncClient';

const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
const VALID_DATE_KEY_REGEX = /^\d{2}\.\d{2}\.\d{4}$/;

function sanitizeId(id: string): string {
  const cleaned = id.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120);
  if (cleaned && VALID_ID_REGEX.test(cleaned)) return cleaned;
  return `id-${Date.now()}`;
}

function sanitizeDateKey(val: string): string {
  const trimmed = val.trim();
  if (VALID_DATE_KEY_REGEX.test(trimmed)) return trimmed.slice(0, 32);
  return formatDateKey(new Date());
}

function clampString(val: string | undefined, fallback: string, maxLen: number): string {
  const s = (val ?? '').trim();
  if (!s) return fallback.slice(0, maxLen);
  return s.slice(0, maxLen);
}

function getEntityTimestamp(primary?: string, fallback?: string): number {
  const t1 = primary ? Date.parse(primary) : NaN;
  if (Number.isFinite(t1)) return t1;
  const t2 = fallback ? Date.parse(fallback) : NaN;
  if (Number.isFinite(t2)) return t2;
  return 0;
}

export function buildGroupCreatePayload(group: MaterialGroup, uid: string) {
  const nowIso = new Date().toISOString();
  const safeId = sanitizeId(group.id);
  return {
    id: safeId,
    dateKey: sanitizeDateKey(group.dateKey),
    name: clampString(group.name, 'Fără grup', 200),
    materialPrefix: clampString(group.materialPrefix, `MAT_${group.name}`, 250),
    createdAt: clampString(group.createdAt, nowIso, 64),
    updatedAt: clampString(group.updatedAt || group.createdAt, nowIso, 64),
    preserveDimensionOrder: Boolean(group.preserveDimensionOrder),
    updatedBy: uid,
    serverCreatedAt: serverTimestamp(),
    serverUpdatedAt: serverTimestamp(),
  };
}

export function buildGroupUpdatePayload(group: MaterialGroup, uid: string) {
  const nowIso = new Date().toISOString();
  return {
    name: clampString(group.name, 'Fără grup', 200),
    materialPrefix: clampString(group.materialPrefix, `MAT_${group.name}`, 250),
    preserveDimensionOrder: Boolean(group.preserveDimensionOrder),
    updatedAt: clampString(group.updatedAt || nowIso, nowIso, 64),
    updatedBy: uid,
    serverUpdatedAt: serverTimestamp(),
  };
}

export function buildItemCreatePayload(item: MaterialItem, uid: string) {
  const nowIso = new Date().toISOString();
  const safeId = sanitizeId(item.id);
  const safeGroupId = sanitizeId(item.groupId);
  const toNullableNum = (v: number | null | undefined): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;

  return {
    id: safeId,
    groupId: safeGroupId,
    dateKey: sanitizeDateKey(item.dateKey),
    rawQr: clampString(item.rawQr, '—', 600),
    materialName: (item.materialName ?? '').slice(0, 300),
    groupName: clampString(item.groupName, 'Fără grup', 200),
    firstDimension: toNullableNum(item.firstDimension),
    secondDimension: toNullableNum(item.secondDimension),
    maxDimension: toNullableNum(item.maxDimension),
    minDimension: toNullableNum(item.minDimension),
    dimensionsDisplay: clampString(item.dimensionsDisplay, item.rawQr || '—', 300),
    isValidFormat: Boolean(item.isValidFormat),
    scannedAt: clampString(item.scannedAt, nowIso, 64),
    updatedAt: clampString(item.updatedAt || item.scannedAt, nowIso, 64),
    used: Boolean(item.used),
    updatedBy: uid,
    serverCreatedAt: serverTimestamp(),
    serverUpdatedAt: serverTimestamp(),
  };
}

export function buildItemUpdatePayload(item: MaterialItem, uid: string) {
  const nowIso = new Date().toISOString();
  return {
    used: Boolean(item.used),
    dimensionsDisplay: clampString(item.dimensionsDisplay, item.rawQr || '—', 300),
    updatedAt: clampString(item.updatedAt || nowIso, nowIso, 64),
    updatedBy: uid,
    serverUpdatedAt: serverTimestamp(),
  };
}

function docToMaterialGroup(data: Record<string, unknown>): MaterialGroup {
  return {
    id: String(data.id ?? ''),
    dateKey: String(data.dateKey ?? ''),
    name: String(data.name ?? 'Fără grup'),
    materialPrefix: String(data.materialPrefix ?? ''),
    createdAt: String(data.createdAt ?? new Date().toISOString()),
    updatedAt: String(data.updatedAt ?? data.createdAt ?? new Date().toISOString()),
    preserveDimensionOrder: Boolean(data.preserveDimensionOrder),
    collapsed: false,
  };
}

function docToMaterialItem(data: Record<string, unknown>): MaterialItem {
  const numOrNull = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;
  return {
    id: String(data.id ?? ''),
    groupId: String(data.groupId ?? ''),
    dateKey: String(data.dateKey ?? ''),
    rawQr: String(data.rawQr ?? ''),
    materialName: String(data.materialName ?? ''),
    groupName: String(data.groupName ?? 'Fără grup'),
    firstDimension: numOrNull(data.firstDimension),
    secondDimension: numOrNull(data.secondDimension),
    maxDimension: numOrNull(data.maxDimension),
    minDimension: numOrNull(data.minDimension),
    dimensionsDisplay: String(data.dimensionsDisplay ?? data.rawQr ?? '—'),
    isValidFormat: Boolean(data.isValidFormat),
    scannedAt: String(data.scannedAt ?? new Date().toISOString()),
    updatedAt: String(data.updatedAt ?? data.scannedAt ?? new Date().toISOString()),
    used: Boolean(data.used),
  };
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutGoogle(): Promise<void> {
  await signOut(auth);
}

export function normalizeCloudRoomId(raw: string): string {
  const cleaned = sanitizeRoomCode(raw).slice(0, 48);
  if (cleaned.length < 3) {
    throw new Error('Codul camerei trebuie să aibă cel puțin 3 caractere (A-Z, 0-9, -, _).');
  }
  return cleaned;
}

export async function ensureRoomMembership(
  rawRoomId: string,
  deviceName: string
): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Autentificați-vă cu Google înainte de sincronizare.');
  }
  const roomId = normalizeCloudRoomId(rawRoomId);
  const safeDeviceName = clampString(deviceName, 'Dispozitiv', 60);
  const roomPath = `rooms/${roomId}`;
  const roomRef = doc(db, 'rooms', roomId);
  const memberPath = `rooms/${roomId}/members/${user.uid}`;
  const memberRef = doc(db, 'rooms', roomId, 'members', user.uid);

  let roomExists = false;
  try {
    const roomSnap = await getDoc(roomRef);
    roomExists = roomSnap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, roomPath);
  }

  if (!roomExists) {
    try {
      const batch = writeBatch(db);
      batch.set(roomRef, {
        id: roomId,
        joinCode: roomId,
        name: `Camera ${roomId}`,
        ownerId: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(memberRef, {
        userId: user.uid,
        deviceName: safeDeviceName,
        role: 'owner',
        joinedAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      });
      await batch.commit();
      return roomId;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, roomPath);
    }
  }

  let memberExists = false;
  try {
    const memberSnap = await getDoc(memberRef);
    memberExists = memberSnap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, memberPath);
  }

  if (!memberExists) {
    try {
      await setDoc(memberRef, {
        userId: user.uid,
        deviceName: safeDeviceName,
        role: 'member',
        joinedAt: serverTimestamp(),
        lastSeenAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, memberPath);
    }
  } else {
    try {
      await updateDoc(memberRef, {
        deviceName: safeDeviceName,
        lastSeenAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, memberPath);
    }
  }

  return roomId;
}

export async function pushCloudGroup(
  rawRoomId: string,
  group: MaterialGroup
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Autentificați-vă cu Google.');
  const roomId = normalizeCloudRoomId(rawRoomId);
  const safeGroupId = sanitizeId(group.id);
  const groupPath = `rooms/${roomId}/groups/${safeGroupId}`;
  const groupRef = doc(db, 'rooms', roomId, 'groups', safeGroupId);

  try {
    const snap = await getDoc(groupRef);
    if (snap.exists()) {
      await updateDoc(groupRef, buildGroupUpdatePayload(group, user.uid));
    } else {
      await setDoc(groupRef, buildGroupCreatePayload(group, user.uid));
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, groupPath);
  }
}

export async function pushCloudSingleItem(
  rawRoomId: string,
  item: MaterialItem,
  parentGroup?: MaterialGroup
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Autentificați-vă cu Google.');
  const roomId = normalizeCloudRoomId(rawRoomId);
  const safeItemId = sanitizeId(item.id);
  const safeGroupId = sanitizeId(parentGroup?.id || item.groupId);

  const itemRef = doc(db, 'rooms', roomId, 'items', safeItemId);
  const groupRef = doc(db, 'rooms', roomId, 'groups', safeGroupId);

  try {
    const [itemSnap, groupSnap] = await Promise.all([
      getDoc(itemRef),
      getDoc(groupRef),
    ]);

    const batch = writeBatch(db);
    if (!groupSnap.exists() && parentGroup) {
      batch.set(groupRef, buildGroupCreatePayload(parentGroup, user.uid));
    } else if (groupSnap.exists() && parentGroup) {
      const remoteData = groupSnap.data();
      const localT = getEntityTimestamp(parentGroup.updatedAt, parentGroup.createdAt);
      const remoteT = getEntityTimestamp(
        String(remoteData.updatedAt ?? ''),
        String(remoteData.createdAt ?? '')
      );
      if (localT > remoteT) {
        batch.update(groupRef, buildGroupUpdatePayload(parentGroup, user.uid));
      }
    }

    if (itemSnap.exists()) {
      batch.update(itemRef, buildItemUpdatePayload(item, user.uid));
    } else {
      batch.set(itemRef, buildItemCreatePayload(item, user.uid));
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `rooms/${roomId}/items/${safeItemId}`);
  }
}

export async function pushCloudMultipleItems(
  rawRoomId: string,
  itemsToSend: MaterialItem[],
  groupsToSend: MaterialGroup[]
): Promise<void> {
  const user = auth.currentUser;
  if (!user) throw new Error('Autentificați-vă cu Google.');
  const roomId = normalizeCloudRoomId(rawRoomId);
  const groupsPath = `rooms/${roomId}/groups`;
  const itemsPath = `rooms/${roomId}/items`;

  // Fetch current remote IDs in bounded queries to decide create vs update accurately
  const [remoteGroupsSnap, remoteItemsSnap] = await Promise.all([
    getDocs(query(collection(db, groupsPath), limit(300))).catch((err) =>
      handleFirestoreError(err, OperationType.LIST, groupsPath)
    ),
    getDocs(query(collection(db, itemsPath), limit(1000))).catch((err) =>
      handleFirestoreError(err, OperationType.LIST, itemsPath)
    ),
  ]);

  const remoteGroupMap = new Map<string, Record<string, unknown>>();
  remoteGroupsSnap.forEach((d) => remoteGroupMap.set(d.id, d.data()));
  const remoteItemMap = new Map<string, Record<string, unknown>>();
  remoteItemsSnap.forEach((d) => remoteItemMap.set(d.id, d.data()));

  const groupOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
  const itemOps: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

  for (const g of groupsToSend) {
    const safeId = sanitizeId(g.id);
    const ref = doc(db, 'rooms', roomId, 'groups', safeId);
    const existing = remoteGroupMap.get(safeId);
    if (!existing) {
      groupOps.push((batch) => batch.set(ref, buildGroupCreatePayload(g, user.uid)));
    } else {
      const localT = getEntityTimestamp(g.updatedAt, g.createdAt);
      const remoteT = getEntityTimestamp(
        String(existing.updatedAt ?? ''),
        String(existing.createdAt ?? '')
      );
      if (localT > remoteT) {
        groupOps.push((batch) => batch.update(ref, buildGroupUpdatePayload(g, user.uid)));
      }
    }
  }

  for (const it of itemsToSend) {
    const safeId = sanitizeId(it.id);
    const ref = doc(db, 'rooms', roomId, 'items', safeId);
    const existing = remoteItemMap.get(safeId);
    if (!existing) {
      itemOps.push((batch) => batch.set(ref, buildItemCreatePayload(it, user.uid)));
    } else {
      const localT = getEntityTimestamp(it.updatedAt, it.scannedAt);
      const remoteT = getEntityTimestamp(
        String(existing.updatedAt ?? ''),
        String(existing.scannedAt ?? '')
      );
      if (localT > remoteT) {
        itemOps.push((batch) => batch.update(ref, buildItemUpdatePayload(it, user.uid)));
      }
    }
  }

  // Commit groups first so exists() passes cleanly on all subsequent item batches
  const commitChunks = async (
    ops: Array<(batch: ReturnType<typeof writeBatch>) => void>,
    errPath: string
  ) => {
    const CHUNK = 400;
    for (let i = 0; i < ops.length; i += CHUNK) {
      const slice = ops.slice(i, i + CHUNK);
      const batch = writeBatch(db);
      for (const apply of slice) apply(batch);
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, errPath);
      }
    }
  };

  if (groupOps.length > 0) await commitChunks(groupOps, groupsPath);
  if (itemOps.length > 0) await commitChunks(itemOps, itemsPath);
}

export async function performCloudFullSync(
  rawRoomId: string,
  deviceName: string,
  localGroups: MaterialGroup[],
  localItems: MaterialItem[]
): Promise<{
  roomId: string;
  groups: MaterialGroup[];
  items: MaterialItem[];
  peers: SyncPeerInfo[];
  updatedAt: string;
}> {
  const roomId = await ensureRoomMembership(rawRoomId, deviceName);
  const groupsPath = `rooms/${roomId}/groups`;
  const itemsPath = `rooms/${roomId}/items`;
  const membersPath = `rooms/${roomId}/members`;

  const [remoteGroupsSnap, remoteItemsSnap, membersSnap] = await Promise.all([
    getDocs(query(collection(db, groupsPath), limit(300))).catch((err) =>
      handleFirestoreError(err, OperationType.LIST, groupsPath)
    ),
    getDocs(query(collection(db, itemsPath), limit(1000))).catch((err) =>
      handleFirestoreError(err, OperationType.LIST, itemsPath)
    ),
    getDocs(query(collection(db, membersPath), limit(50))).catch((err) =>
      handleFirestoreError(err, OperationType.LIST, membersPath)
    ),
  ]);

  const remoteGroups: MaterialGroup[] = [];
  remoteGroupsSnap.forEach((d) => remoteGroups.push(docToMaterialGroup(d.data())));

  const remoteItems: MaterialItem[] = [];
  remoteItemsSnap.forEach((d) => remoteItems.push(docToMaterialItem(d.data())));

  const peers: SyncPeerInfo[] = [];
  membersSnap.forEach((d) => {
    const m = d.data();
    peers.push({
      clientId: String(m.userId ?? d.id),
      deviceName: String(m.deviceName ?? 'Dispozitiv'),
      connectedAt: new Date().toISOString(),
    });
  });

  // Push local additions/newer updates up to Firestore
  await pushCloudMultipleItems(roomId, localItems, localGroups);

  // Merge remote into local (preserving local collapsed state)
  const mergedGroups = mergeGroupsIdempotent(localGroups, remoteGroups);
  const mergedItems = mergeItemsIdempotent(localItems, remoteItems, mergedGroups);

  return {
    roomId,
    groups: mergedGroups,
    items: mergedItems,
    peers,
    updatedAt: new Date().toISOString(),
  };
}

export function subscribeToCloudRoom(
  rawRoomId: string,
  callbacks: {
    onGroups: (groups: MaterialGroup[], isInitial: boolean) => void;
    onItems: (items: MaterialItem[], changedCount: number, isInitial: boolean) => void;
    onPeers: (peers: SyncPeerInfo[]) => void;
    onError: (err: unknown) => void;
  }
): Unsubscribe {
  const roomId = normalizeCloudRoomId(rawRoomId);
  const groupsPath = `rooms/${roomId}/groups`;
  const itemsPath = `rooms/${roomId}/items`;
  const membersPath = `rooms/${roomId}/members`;

  let groupsInitial = true;
  let itemsInitial = true;

  const unsubGroups = onSnapshot(
    query(collection(db, groupsPath), limit(300)),
    (snapshot) => {
      const list: MaterialGroup[] = [];
      snapshot.forEach((d) => list.push(docToMaterialGroup(d.data())));
      callbacks.onGroups(list, groupsInitial);
      groupsInitial = false;
    },
    (error) => {
      callbacks.onError(error);
      handleFirestoreError(error, OperationType.LIST, groupsPath);
    }
  );

  const unsubItems = onSnapshot(
    query(collection(db, itemsPath), limit(1000)),
    (snapshot) => {
      const list: MaterialItem[] = [];
      snapshot.forEach((d) => list.push(docToMaterialItem(d.data())));
      const changedCount = snapshot
        .docChanges()
        .filter((c) => c.type === 'added' || c.type === 'modified').length;
      callbacks.onItems(list, changedCount, itemsInitial);
      itemsInitial = false;
    },
    (error) => {
      callbacks.onError(error);
      handleFirestoreError(error, OperationType.LIST, itemsPath);
    }
  );

  const unsubMembers = onSnapshot(
    query(collection(db, membersPath), limit(50)),
    (snapshot) => {
      const peers: SyncPeerInfo[] = [];
      snapshot.forEach((d) => {
        const m = d.data();
        peers.push({
          clientId: String(m.userId ?? d.id),
          deviceName: String(m.deviceName ?? 'Dispozitiv'),
          connectedAt: new Date().toISOString(),
        });
      });
      callbacks.onPeers(peers);
    },
    (error) => {
      callbacks.onError(error);
      handleFirestoreError(error, OperationType.LIST, membersPath);
    }
  );

  return () => {
    unsubGroups();
    unsubItems();
    unsubMembers();
  };
}
