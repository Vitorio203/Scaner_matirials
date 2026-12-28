import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  ChevronsDownUp,
  ChevronsUpDown,
  Eye,
  EyeOff,
  FileJson,
  FileText,
  MoreVertical,
  Plus,
  QrCode,
  Search,
  Send,
  Sun,
  Trash2,
  Undo2,
  Upload,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  DeleteModalState,
  MaterialGroup,
  MaterialItem,
  SyncConfig,
  SyncConnectionState,
  SyncPeerInfo,
  ToastMessage,
} from './types/material';
import {
  computeItemDimensionsDisplay,
  formatDateKey,
  generateId,
  parseDateKeyToTimestamp,
  parseFlexibleGroupDimensions,
  parseQrString,
} from './utils/qrParser';
import { loadAppState, saveAppState } from './utils/storage';
import { exportToJson, exportToTxt, importFromFile } from './utils/exportImport';
import {
  buildApiBase,
  loadSyncConfig,
  mergeGroupsIdempotent,
  mergeItemsIdempotent,
  normalizeServerUrl,
  performFullSync,
  pushMultipleItems,
  pushSingleGroup,
  pushSingleItem,
  sanitizeRoomCode,
  saveSyncConfig,
} from './utils/syncClient';
import { GroupBlock } from './components/GroupBlock';
import { ConfirmDialog } from './components/ConfirmDialog';
import { QrScannerModal } from './components/QrScannerModal';
import { SyncModal } from './components/SyncModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { useWakeLock } from './hooks/useWakeLock';

type SortOrder = 'desc' | 'asc';

interface UndoState {
  id: string;
  label: string;
  groups: MaterialGroup[];
  items: MaterialItem[];
}

const SORT_STORAGE_KEY = 'scaner_materiale_sort_v1';

function loadInitialSortOrder(): SortOrder {
  try {
    return localStorage.getItem(SORT_STORAGE_KEY) === 'asc' ? 'asc' : 'desc';
  } catch {
    return 'desc';
  }
}

function vibrateDevice(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore vibration restrictions
  }
}

export default function App() {
  const isOnline = useOnlineStatus();
  const wakeLock = useWakeLock();
  const initialState = useMemo(() => loadAppState(), []);
  const [groups, setGroups] = useState<MaterialGroup[]>(initialState.groups);
  const [items, setItems] = useState<MaterialItem[]>(initialState.items);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [resetSwipeSignal, setResetSwipeSignal] = useState(0);

  // Search, hide Use filter & scan-time sort
  const [searchQuery, setSearchQuery] = useState('');
  const [hideUsed, setHideUsed] = useState(false);
  const [sortOrder, setSortOrder] = useState<SortOrder>(loadInitialSortOrder);

  // 5-second Undo state
  const [undoState, setUndoState] = useState<UndoState | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  // Top manual input state (hidden by default)
  const [manualEntryOpen, setManualEntryOpen] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const manualInputRef = useRef<HTMLInputElement>(null);

  // QR scanner modal state
  const [scannerOpen, setScannerOpen] = useState(false);

  // Export menu & import file input
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  // Delete confirmation dialog state
  const [deleteModal, setDeleteModal] = useState<DeleteModalState>({ type: 'none' });

  // LAN sync state
  const [syncConfig, setSyncConfig] = useState<SyncConfig>(() => loadSyncConfig());
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncConnectionState, setSyncConnectionState] =
    useState<SyncConnectionState>('disconnected');
  const [syncPeers, setSyncPeers] = useState<SyncPeerInfo[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [sendingItemId, setSendingItemId] = useState<string | null>(null);
  const syncConfigRef = useRef<SyncConfig>(syncConfig);

  // Toast feedback
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = (kind: ToastMessage['kind'], text: string) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ id: generateId(), kind, text });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 4000);
  };

  // Persist groups and items across restarts
  useEffect(() => {
    saveAppState({ groups, items });
  }, [groups, items]);

  // Persist LAN sync configuration
  useEffect(() => {
    syncConfigRef.current = syncConfig;
    saveSyncConfig(syncConfig);
  }, [syncConfig]);

  // Focus manual input when opened
  useEffect(() => {
    if (manualEntryOpen) {
      setTimeout(() => manualInputRef.current?.focus(), 40);
    }
  }, [manualEntryOpen]);

  // Close export popover when clicking outside
  useEffect(() => {
    if (!exportMenuOpen) return;
    const onOutsideClick = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, [exportMenuOpen]);

  // Persist sort preference
  useEffect(() => {
    try {
      localStorage.setItem(SORT_STORAGE_KEY, sortOrder);
    } catch {
      // Ignore storage errors
    }
  }, [sortOrder]);

  const pushUndo = (
    label: string,
    snapshotGroups: MaterialGroup[],
    snapshotItems: MaterialItem[]
  ) => {
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
    }
    setUndoState({
      id: generateId(),
      label,
      groups: snapshotGroups,
      items: snapshotItems,
    });
    undoTimerRef.current = window.setTimeout(() => {
      setUndoState(null);
      undoTimerRef.current = null;
    }, 5000);
  };

  const handleUndo = () => {
    if (!undoState) return;
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    groupsRef.current = undoState.groups;
    itemsRef.current = undoState.items;
    setGroups(undoState.groups);
    setItems(undoState.items);
    setSelectedIds(new Set());
    setResetSwipeSignal((s) => s + 1);
    setUndoState(null);
  };

  const groupsRef = useRef<MaterialGroup[]>(groups);
  useEffect(() => {
    groupsRef.current = groups;
  }, [groups]);

  const itemsRef = useRef<MaterialItem[]>(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const applyRemoteMerge = (
    remoteGroups: MaterialGroup[],
    remoteItems: MaterialItem[]
  ) => {
    const mergedGroups = mergeGroupsIdempotent(groupsRef.current, remoteGroups);
    const mergedItems = mergeItemsIdempotent(
      itemsRef.current,
      remoteItems,
      mergedGroups
    );
    groupsRef.current = mergedGroups;
    itemsRef.current = mergedItems;
    setGroups(mergedGroups);
    setItems(mergedItems);
  };

  const executeFullSyncWithConfig = async (
    targetConfig: SyncConfig,
    silent = false
  ) => {
    setIsSyncing(true);
    try {
      const response = await performFullSync(
        targetConfig,
        groupsRef.current,
        itemsRef.current
      );
      applyRemoteMerge(response.groups, response.items);
      setSyncPeers(response.peers || []);
      const syncedConfig: SyncConfig = {
        ...targetConfig,
        paired: true,
        lastSyncedAt: response.updatedAt || new Date().toISOString(),
      };
      syncConfigRef.current = syncedConfig;
      setSyncConfig(syncedConfig);
      if (!silent) {
        showToast('success', `Sincronizat cu camera ${targetConfig.roomId}.`);
      }
    } finally {
      setIsSyncing(false);
    }
  };

  // Support instant pairing via URL query parameters (?syncRoom=...&syncServer=...)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('syncRoom');
    if (!roomParam) return;
    const cleanedRoom = sanitizeRoomCode(roomParam);
    if (cleanedRoom.length < 3) return;
    const serverParam = params.get('syncServer') || '';

    params.delete('syncRoom');
    params.delete('syncServer');
    const qs = params.toString();
    const cleanUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);

    const pairedConfig: SyncConfig = {
      ...syncConfigRef.current,
      roomId: cleanedRoom,
      serverUrl: normalizeServerUrl(serverParam),
      paired: true,
    };
    syncConfigRef.current = pairedConfig;
    setSyncConfig(pairedConfig);

    executeFullSyncWithConfig(pairedConfig, false).catch(() => {
      showToast(
        'error',
        `Asociat cu camera ${cleanedRoom}, dar serverul nu a răspuns încă.`
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live SSE stream subscription when paired and auto-sync is enabled
  useEffect(() => {
    if (!syncConfig.paired || !syncConfig.roomId || !syncConfig.autoSync || !isOnline) {
      setSyncConnectionState('disconnected');
      setSyncPeers([]);
      return;
    }

    const base = buildApiBase(syncConfig.serverUrl);
    const params = new URLSearchParams({
      room: syncConfig.roomId,
      clientId: syncConfig.clientId,
      deviceName: syncConfig.deviceName,
    });
    const streamUrl = `${base}/stream?${params.toString()}`;

    setSyncConnectionState('connecting');
    const source = new EventSource(streamUrl);

    source.onopen = () => {
      setSyncConnectionState('connected');
    };

    source.onerror = () => {
      setSyncConnectionState('disconnected');
    };

    source.addEventListener('sync:presence', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as {
          peers?: SyncPeerInfo[];
        };
        if (Array.isArray(data.peers)) {
          setSyncPeers(data.peers);
        }
      } catch {
        // Ignore malformed event
      }
    });

    source.addEventListener('sync:full-updated', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as {
          groups?: MaterialGroup[];
          items?: MaterialItem[];
          fromClientId?: string;
          fromDeviceName?: string;
          updatedAt?: string;
        };
        if (data.fromClientId === syncConfigRef.current.clientId) return;
        applyRemoteMerge(data.groups || [], data.items || []);
        setSyncConfig((prev) => ({
          ...prev,
          lastSyncedAt: data.updatedAt || new Date().toISOString(),
        }));
        vibrateDevice(40);
        showToast(
          'info',
          `Sincronizare primită de la ${data.fromDeviceName || 'alt dispozitiv'}.`
        );
      } catch {
        // Ignore malformed event
      }
    });

    source.addEventListener('sync:item-pushed', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as {
          item?: MaterialItem;
          group?: MaterialGroup | null;
          fromClientId?: string;
          fromDeviceName?: string;
          updatedAt?: string;
        };
        if (data.fromClientId === syncConfigRef.current.clientId) return;
        if (!data.item) return;
        applyRemoteMerge(data.group ? [data.group] : [], [data.item]);
        setSyncConfig((prev) => ({
          ...prev,
          lastSyncedAt: data.updatedAt || new Date().toISOString(),
        }));
        vibrateDevice([40, 30, 40]);
        showToast(
          'success',
          `Primit ${data.item.dimensionsDisplay} (${data.fromDeviceName || 'LAN'})`
        );
      } catch {
        // Ignore malformed event
      }
    });

    source.addEventListener('sync:items-pushed', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as {
          items?: MaterialItem[];
          groups?: MaterialGroup[];
          fromClientId?: string;
          fromDeviceName?: string;
          updatedAt?: string;
        };
        if (data.fromClientId === syncConfigRef.current.clientId) return;
        if (!Array.isArray(data.items) || data.items.length === 0) return;
        applyRemoteMerge(data.groups || [], data.items);
        setSyncConfig((prev) => ({
          ...prev,
          lastSyncedAt: data.updatedAt || new Date().toISOString(),
        }));
        vibrateDevice([40, 30, 40]);
        showToast(
          'success',
          `Primite ${data.items.length} materiale (${data.fromDeviceName || 'LAN'})`
        );
      } catch {
        // Ignore malformed event
      }
    });

    source.addEventListener('sync:group-pushed', (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data) as {
          group?: MaterialGroup;
          fromClientId?: string;
          fromDeviceName?: string;
          updatedAt?: string;
        };
        if (data.fromClientId === syncConfigRef.current.clientId) return;
        if (!data.group) return;
        applyRemoteMerge([data.group], []);
        setSyncConfig((prev) => ({
          ...prev,
          lastSyncedAt: data.updatedAt || new Date().toISOString(),
        }));
        showToast(
          'info',
          `Grup nou „${data.group.name}” (${data.fromDeviceName || 'LAN'})`
        );
      } catch {
        // Ignore malformed event
      }
    });

    return () => {
      source.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    syncConfig.paired,
    syncConfig.roomId,
    syncConfig.serverUrl,
    syncConfig.clientId,
    syncConfig.deviceName,
    syncConfig.autoSync,
    isOnline,
  ]);

  // Add new record from QR scan or top manual entry
  const addNewRecordFromRawQr = (rawInput: string) => {
    const trimmed = rawInput.trim();
    if (!trimmed) return;

    const now = new Date();
    const dateKey = formatDateKey(now);
    const scannedAt = now.toISOString();
    const initialParsed = parseQrString(trimmed, false);

    const existing = groupsRef.current.find(
      (g) => g.dateKey === dateKey && g.name === initialParsed.groupName
    );

    const preserveOrder = Boolean(existing?.preserveDimensionOrder);
    const parsed = parseQrString(trimmed, preserveOrder);

    let groupId: string;
    if (existing) {
      groupId = existing.id;
      if (existing.materialPrefix.startsWith('MAT_') && parsed.materialName) {
        const updatedGroup = {
          ...existing,
          materialPrefix: parsed.materialName,
          updatedAt: scannedAt,
        };
        groupsRef.current = groupsRef.current.map((g) =>
          g.id === existing.id ? updatedGroup : g
        );
        setGroups((prev) =>
          prev.map((g) => (g.id === existing.id ? updatedGroup : g))
        );
      }
    } else {
      const newGroup: MaterialGroup = {
        id: generateId(),
        dateKey,
        name: parsed.groupName,
        materialPrefix: parsed.materialName || `MAT_${parsed.groupName}`,
        createdAt: scannedAt,
        updatedAt: scannedAt,
        preserveDimensionOrder: false,
        collapsed: false,
      };
      groupId = newGroup.id;
      groupsRef.current = [newGroup, ...groupsRef.current];
      setGroups((prev) => [newGroup, ...prev]);
    }

    const duplicateCount = itemsRef.current.filter(
      (i) => i.rawQr === parsed.rawQr
    ).length;

    const newItem: MaterialItem = {
      id: generateId(),
      groupId,
      dateKey,
      rawQr: parsed.rawQr,
      materialName: parsed.materialName,
      groupName: parsed.groupName,
      firstDimension: parsed.firstDimension,
      secondDimension: parsed.secondDimension,
      maxDimension: parsed.maxDimension,
      minDimension: parsed.minDimension,
      dimensionsDisplay: parsed.dimensionsDisplay,
      isValidFormat: parsed.isValidFormat,
      scannedAt,
      updatedAt: scannedAt,
      used: false,
    };

    itemsRef.current = [newItem, ...itemsRef.current];
    setItems((prevItems) => [newItem, ...prevItems]);

    if (duplicateCount > 0) {
      vibrateDevice([70, 50, 70]);
      showToast(
        'info',
        `Cod duplicat! Există deja ${duplicateCount} buc. (adăugat #${duplicateCount + 1})`
      );
    } else {
      vibrateDevice(50);
    }
  };

  // Add record directly into an existing group (flexible format: digits + anything + digits)
  const handleAddToGroup = (groupId: string, dimensionsInput: string) => {
    const targetGroup = groupsRef.current.find((g) => g.id === groupId);
    if (!targetGroup) return;

    const cleanDimInput = dimensionsInput.trim();
    if (!cleanDimInput) return;

    const flexDims = parseFlexibleGroupDimensions(cleanDimInput);
    const rawQr = flexDims
      ? `${targetGroup.materialPrefix}/${flexDims.first}/${flexDims.second}`
      : `${targetGroup.materialPrefix}/${cleanDimInput}`;

    const parsed = parseQrString(rawQr, Boolean(targetGroup.preserveDimensionOrder));
    const nowIso = new Date().toISOString();

    const newItem: MaterialItem = {
      id: generateId(),
      groupId: targetGroup.id,
      dateKey: targetGroup.dateKey,
      rawQr: parsed.rawQr,
      materialName: targetGroup.materialPrefix,
      groupName: targetGroup.name,
      firstDimension: parsed.firstDimension,
      secondDimension: parsed.secondDimension,
      maxDimension: parsed.maxDimension,
      minDimension: parsed.minDimension,
      dimensionsDisplay: parsed.dimensionsDisplay,
      isValidFormat: parsed.isValidFormat,
      scannedAt: nowIso,
      updatedAt: nowIso,
      used: false,
    };

    itemsRef.current = [newItem, ...itemsRef.current];
    setItems((prev) => [newItem, ...prev]);

    if (targetGroup.collapsed) {
      setGroups((prev) =>
        prev.map((g) => (g.id === groupId ? { ...g, collapsed: false } : g))
      );
    }
  };

  const handleTogglePreserveOrder = (groupId: string) => {
    const targetGroup = groupsRef.current.find((g) => g.id === groupId);
    if (!targetGroup) return;
    const nextPreserveOrder = !Boolean(targetGroup.preserveDimensionOrder);

    const nowIso = new Date().toISOString();
    setGroups((prev) =>
      prev.map((g) =>
        g.id === groupId
          ? { ...g, preserveDimensionOrder: nextPreserveOrder, updatedAt: nowIso }
          : g
      )
    );

    setItems((prev) =>
      prev.map((item) =>
        item.groupId === groupId
          ? {
              ...item,
              dimensionsDisplay: computeItemDimensionsDisplay(
                item,
                nextPreserveOrder
              ),
              updatedAt: nowIso,
            }
          : item
      )
    );
  };

  const handleToggleCollapseGroup = (groupId: string) => {
    setGroups((prev) =>
      prev.map((g) =>
        g.id === groupId ? { ...g, collapsed: !Boolean(g.collapsed) } : g
      )
    );
  };

  const handleExpandGroup = (groupId: string) => {
    setGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, collapsed: false } : g))
    );
  };

  const handleToggleCollapseAllGroups = () => {
    if (groups.length === 0) return;
    const anyExpanded = groups.some((g) => !g.collapsed);
    setGroups((prev) => prev.map((g) => ({ ...g, collapsed: anyExpanded })));
  };

  const handleCloneGroupEmptyToday = (groupId: string) => {
    const source = groupsRef.current.find((g) => g.id === groupId);
    if (!source) return;

    const todayKey = formatDateKey(new Date());
    const existingToday = groupsRef.current.find(
      (g) => g.dateKey === todayKey && g.name === source.name
    );

    if (existingToday) {
      if (existingToday.collapsed) {
        setGroups((prev) =>
          prev.map((g) =>
            g.id === existingToday.id ? { ...g, collapsed: false } : g
          )
        );
      }
      showToast(
        'info',
        `Grupul „${source.name}” există deja pentru azi (${todayKey}).`
      );
      return;
    }

    const nowIso = new Date().toISOString();
    const clonedGroup: MaterialGroup = {
      id: generateId(),
      dateKey: todayKey,
      name: source.name,
      materialPrefix: source.materialPrefix,
      createdAt: nowIso,
      updatedAt: nowIso,
      preserveDimensionOrder: Boolean(source.preserveDimensionOrder),
      collapsed: false,
    };

    groupsRef.current = [clonedGroup, ...groupsRef.current];
    setGroups((prev) => [clonedGroup, ...prev]);
    vibrateDevice(40);
    showToast(
      'success',
      `Grupul „${clonedGroup.name}” a fost clonat gol pentru azi (${todayKey}).`
    );

    if (syncConfigRef.current.paired && syncConnectionState === 'connected') {
      pushSingleGroup(syncConfigRef.current, clonedGroup).catch(() => {
        // Ignore silent push error; user can sync manually later
      });
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    addNewRecordFromRawQr(manualInput);
    setManualInput('');
    setManualEntryOpen(false);
    showToast('success', 'Material adăugat în listă.');
  };

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleMarkUse = (id: string) => {
    pushUndo('Status Use actualizat', groups, items);
    const nowIso = new Date().toISOString();
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, used: !item.used, updatedAt: nowIso } : item
      )
    );
  };

  const handleBulkUse = () => {
    if (selectedIds.size === 0) return;
    pushUndo(
      `Status Use modificat (${selectedIds.size})`,
      groups,
      items
    );
    const nowIso = new Date().toISOString();
    setItems((prev) =>
      prev.map((item) =>
        selectedIds.has(item.id)
          ? { ...item, used: !item.used, updatedAt: nowIso }
          : item
      )
    );
    setSelectedIds(new Set());
    setResetSwipeSignal((s) => s + 1);
  };

  const handleSendSingleItem = async (item: MaterialItem) => {
    const cfg = syncConfigRef.current;
    if (!cfg.paired || !cfg.roomId) {
      setSyncModalOpen(true);
      return;
    }

    setSendingItemId(item.id);
    try {
      const parentGroup = groupsRef.current.find((g) => g.id === item.groupId);
      const res = await pushSingleItem(cfg, item, parentGroup);
      setSyncPeers(res.peers || []);
      setSyncConfig((prev) => ({
        ...prev,
        lastSyncedAt: res.updatedAt || new Date().toISOString(),
      }));
      vibrateDevice(35);
      showToast('success', `Trimis ${item.dimensionsDisplay} în camera ${cfg.roomId}.`);
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Eroare la trimiterea materialului.'
      );
    } finally {
      setSendingItemId(null);
    }
  };

  const handleBulkSend = async () => {
    const cfg = syncConfigRef.current;
    if (!cfg.paired || !cfg.roomId) {
      setSyncModalOpen(true);
      return;
    }
    const itemsToSend = itemsRef.current.filter((it) => selectedIds.has(it.id));
    if (itemsToSend.length === 0) return;

    const neededGroupIds = new Set(itemsToSend.map((it) => it.groupId));
    const groupsToSend = groupsRef.current.filter((g) => neededGroupIds.has(g.id));

    setIsSyncing(true);
    try {
      const res = await pushMultipleItems(cfg, itemsToSend, groupsToSend);
      setSyncPeers(res.peers || []);
      setSyncConfig((prev) => ({
        ...prev,
        lastSyncedAt: res.updatedAt || new Date().toISOString(),
      }));
      setSelectedIds(new Set());
      vibrateDevice(35);
      showToast(
        'success',
        itemsToSend.length === 1
          ? `1 material trimis în camera ${cfg.roomId}.`
          : `${itemsToSend.length} materiale trimise în camera ${cfg.roomId}.`
      );
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Eroare la trimiterea materialelor.'
      );
    } finally {
      setIsSyncing(false);
    }
  };

  const handleConnectAndSync = async (nextConfig: SyncConfig) => {
    await executeFullSyncWithConfig(nextConfig, false);
  };

  const handleFullSyncNow = async () => {
    await executeFullSyncWithConfig(syncConfigRef.current, false);
  };

  const handleUpdateSyncConfig = (partial: Partial<SyncConfig>) => {
    setSyncConfig((prev) => ({ ...prev, ...partial }));
  };

  const handleDisconnectSync = () => {
    setSyncConfig((prev) => ({ ...prev, paired: false }));
    setSyncConnectionState('disconnected');
    setSyncPeers([]);
    showToast('info', 'Asocierea pentru sincronizare a fost deconectată.');
  };

  const handleRequestDeleteItem = (item: MaterialItem) => {
    const countInGroup = items.filter((i) => i.groupId === item.groupId).length;
    setDeleteModal({
      type: 'single-item',
      item,
      isLastInGroup: countInGroup <= 1,
      groupName: item.groupName,
    });
  };

  const handleRequestDeleteGroup = (group: MaterialGroup) => {
    const itemCount = items.filter((i) => i.groupId === group.id).length;
    setDeleteModal({
      type: 'group',
      group,
      itemCount,
    });
  };

  const handleRequestBulkDelete = () => {
    if (selectedIds.size === 0) return;
    const selectedArray = Array.from(selectedIds);

    // Determine which groups will become empty
    const emptiedGroups = groups.filter((group) => {
      const groupItems = items.filter((i) => i.groupId === group.id);
      if (groupItems.length === 0) return false;
      return groupItems.every((i) => selectedIds.has(i.id));
    });

    setDeleteModal({
      type: 'bulk',
      itemIds: selectedArray,
      emptiedGroups,
    });
  };

  const handleRequestDeleteUsed = () => {
    const usedItems = items.filter((i) => i.used);
    if (usedItems.length === 0) return;

    const usedIdSet = new Set(usedItems.map((i) => i.id));
    const emptiedGroups = groups.filter((group) => {
      const groupItems = items.filter((i) => i.groupId === group.id);
      if (groupItems.length === 0) return false;
      return groupItems.every((i) => usedIdSet.has(i.id));
    });

    setDeleteModal({
      type: 'bulk',
      itemIds: Array.from(usedIdSet),
      emptiedGroups,
      isUsedCleanup: true,
    });
  };

  const handleConfirmSingleKeepGroup = (itemId: string) => {
    pushUndo('Rând șters', groups, items);
    setItems((prev) => prev.filter((i) => i.id !== itemId));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(itemId);
      return next;
    });
    setDeleteModal({ type: 'none' });
  };

  const handleConfirmSingleDeleteGroup = (itemId: string, groupId: string) => {
    pushUndo('Rând și grup șterse', groups, items);
    setItems((prev) => prev.filter((i) => i.id !== itemId && i.groupId !== groupId));
    setGroups((prev) => prev.filter((g) => g.id !== groupId));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(itemId);
      return next;
    });
    setDeleteModal({ type: 'none' });
  };

  const handleConfirmGroupDelete = (groupId: string) => {
    const targetGroup = groups.find((g) => g.id === groupId);
    pushUndo(
      targetGroup ? `Grupul «${targetGroup.name}» șters` : 'Grup șters',
      groups,
      items
    );
    const removedIds = new Set(
      items.filter((i) => i.groupId === groupId).map((i) => i.id)
    );
    setItems((prev) => prev.filter((i) => i.groupId !== groupId));
    setGroups((prev) => prev.filter((g) => g.id !== groupId));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      removedIds.forEach((id) => next.delete(id));
      return next;
    });
    setDeleteModal({ type: 'none' });
  };

  const handleConfirmBulkDelete = (
    itemIds: string[],
    deleteEmptiedGroups: boolean
  ) => {
    pushUndo(
      itemIds.length === 1
        ? '1 rând șters'
        : `${itemIds.length} rânduri șterse`,
      groups,
      items
    );
    const idsToDelete = new Set(itemIds);
    const remainingItems = items.filter((i) => !idsToDelete.has(i.id));

    if (deleteEmptiedGroups) {
      const affectedGroupIds = new Set(
        items.filter((i) => idsToDelete.has(i.id)).map((i) => i.groupId)
      );
      setGroups((prev) =>
        prev.filter((g) => {
          if (!affectedGroupIds.has(g.id)) return true;
          return remainingItems.some((item) => item.groupId === g.id);
        })
      );
    }

    setItems(remainingItems);
    setSelectedIds(new Set());
    setDeleteModal({ type: 'none' });
  };

  const handleExportJson = () => {
    setExportMenuOpen(false);
    exportToJson(groups, items);
    showToast('success', 'Fișierul JSON a fost exportat.');
  };

  const handleExportTxt = () => {
    setExportMenuOpen(false);
    exportToTxt(groups, items);
    showToast('success', 'Fișierul TXT a fost exportat.');
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const result = await importFromFile(file, groups);
      if (result.addedGroups.length > 0) {
        setGroups((prev) => [...result.addedGroups, ...prev]);
      }
      if (result.addedItems.length > 0) {
        setItems((prev) => [...result.addedItems, ...prev]);
      }

      const summaryParts: string[] = [];
      if (result.addedItems.length > 0) {
        summaryParts.push(`${result.addedItems.length} rânduri`);
      }
      if (result.addedGroups.length > 0) {
        summaryParts.push(`${result.addedGroups.length} grupuri`);
      }
      const baseMsg =
        summaryParts.length > 0
          ? `Import reușit: ${summaryParts.join(', ')}.`
          : 'Fișier importat fără înregistrări noi.';
      const warnMsg =
        result.skippedLines > 0
          ? ` (${result.skippedLines} linii ignorate)`
          : '';
      showToast('success', `${baseMsg}${warnMsg}`);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Eroare la importul fișierului. Verificați formatul.';
      showToast('error', msg);
    }
  };

  // Organize records by Date (newest first) -> Group -> Items (sorted by scan time, filtered by search & hideUsed)
  const dateSections = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    const itemsByGroup = new Map<string, MaterialItem[]>();
    for (const item of items) {
      const list = itemsByGroup.get(item.groupId);
      if (list) {
        list.push(item);
      } else {
        itemsByGroup.set(item.groupId, [item]);
      }
    }

    const groupsByDate = new Map<string, MaterialGroup[]>();
    for (const group of groups) {
      const list = groupsByDate.get(group.dateKey);
      if (list) {
        list.push(group);
      } else {
        groupsByDate.set(group.dateKey, [group]);
      }
    }

    const sortedDates = Array.from(groupsByDate.keys()).sort(
      (a, b) => parseDateKeyToTimestamp(b) - parseDateKeyToTimestamp(a)
    );

    const sections = sortedDates.map((dateKey) => {
      const dateGroups = (groupsByDate.get(dateKey) ?? [])
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name, 'ro'));

      const mappedGroups = dateGroups
        .map((group) => {
          const allGroupItems = (itemsByGroup.get(group.id) ?? []).slice().sort((a, b) => {
            const ta = new Date(a.scannedAt).getTime();
            const tb = new Date(b.scannedAt).getTime();
            return sortOrder === 'desc' ? tb - ta : ta - tb;
          });

          const totalCount = allGroupItems.length;
          const hiddenUsedCount = hideUsed
            ? allGroupItems.filter((i) => i.used).length
            : 0;

          const visibleItems = allGroupItems.filter((item) => {
            if (hideUsed && item.used) return false;
            if (!query) return true;
            return (
              item.dimensionsDisplay.toLowerCase().includes(query) ||
              item.rawQr.toLowerCase().includes(query) ||
              item.materialName.toLowerCase().includes(query) ||
              item.groupName.toLowerCase().includes(query)
            );
          });

          const groupMatchesQuery =
            !query ||
            group.name.toLowerCase().includes(query) ||
            group.materialPrefix.toLowerCase().includes(query) ||
            visibleItems.length > 0;

          if (query && !groupMatchesQuery) {
            return null;
          }

          return {
            group,
            items: visibleItems,
            totalCount,
            hiddenUsedCount,
          };
        })
        .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

      return {
        dateKey,
        groups: mappedGroups,
      };
    });

    return query ? sections.filter((s) => s.groups.length > 0) : sections;
  }, [groups, items, hideUsed, searchQuery, sortOrder]);

  const hasSelection = selectedIds.size > 0;
  const hasAnyData = groups.length > 0 || items.length > 0;
  const hasAnyExpandedGroup = useMemo(() => groups.some((g) => !g.collapsed), [groups]);
  const usedCountTotal = useMemo(() => items.filter((i) => i.used).length, [items]);

  return (
    <div className="min-h-screen bg-[#F4F5F7] text-slate-900 flex flex-col">
      {/* Compact Sticky Top App Bar */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200 px-3 sm:px-6">
        <div className="max-w-4xl mx-auto h-full flex items-center justify-between gap-2 sm:gap-4">
          <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap truncate">
            Scaner materiale
          </h1>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {hasSelection && (
              <span className="text-xs font-semibold text-slate-600 tabular-nums whitespace-nowrap">
                {selectedIds.size}{' '}
                {selectedIds.size === 1 ? 'selectat' : 'selectate'}
              </span>
            )}
            {!isOnline && (
              <span className="text-xs font-medium text-amber-700 whitespace-nowrap">
                Offline
              </span>
            )}
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setSyncModalOpen(true)}
              aria-label="Sincronizare rețea locală"
              title={
                syncConnectionState === 'connected'
                  ? `Sincronizat (${syncConfig.roomId})`
                  : syncConfig.paired
                  ? `Asociat (${syncConfig.roomId})`
                  : 'Sincronizare rețea locală'
              }
              className={`relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
                syncConnectionState === 'connected'
                  ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                  : syncConfig.paired
                  ? 'text-[#5D6E79] hover:bg-slate-100'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              {syncConfig.paired && syncConnectionState !== 'connected' ? (
                <WifiOff className="w-5 h-5" />
              ) : (
                <Wifi className="w-5 h-5" />
              )}
              {syncConnectionState === 'connected' && (
                <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-emerald-500" />
              )}
            </button>
            {groups.length > 0 && (
              <button
                type="button"
                onClick={handleToggleCollapseAllGroups}
                aria-label={
                  hasAnyExpandedGroup
                    ? 'Restrânge toate grupurile'
                    : 'Extinde toate grupurile'
                }
                title={
                  hasAnyExpandedGroup
                    ? 'Restrânge toate grupurile'
                    : 'Extinde toate grupurile'
                }
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer"
              >
                {hasAnyExpandedGroup ? (
                  <ChevronsDownUp className="w-5 h-5" />
                ) : (
                  <ChevronsUpDown className="w-5 h-5" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (!wakeLock.isSupported) {
                  showToast('info', 'Blocarea ecranului nu este suportată în acest browser.');
                  return;
                }
                const next = !wakeLock.enabled;
                wakeLock.toggle();
                showToast(
                  'info',
                  next
                    ? 'Ecran activ: telefonul nu se va stinge.'
                    : 'Ecran activ dezactivat.'
                );
              }}
              aria-label={
                wakeLock.enabled
                  ? 'Dezactivează menținerea ecranului aprins'
                  : 'Menține ecranul aprins'
              }
              aria-pressed={wakeLock.enabled}
              title="Menține ecranul aprins"
              className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
                wakeLock.enabled
                  ? 'bg-amber-100 text-amber-900 border border-amber-300'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Sun className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => setManualEntryOpen((prev) => !prev)}
              aria-label={
                manualEntryOpen
                  ? 'Închide introducerea manuală'
                  : 'Adaugă material manual'
              }
              aria-expanded={manualEntryOpen}
              className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
                manualEntryOpen
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-800 hover:bg-slate-100'
              }`}
            >
              {manualEntryOpen ? (
                <X className="w-5 h-5" />
              ) : (
                <Plus className="w-6 h-6" strokeWidth={2.25} />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Collapsible Top Manual Entry Panel (hidden when closed) */}
      {manualEntryOpen && (
        <div className="sticky top-14 z-20 bg-white border-b border-slate-200 shadow-sm px-3 sm:px-6 py-3">
          <form
            onSubmit={handleManualSubmit}
            className="max-w-4xl mx-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
          >
            <div className="flex-1 min-w-0">
              <label htmlFor="manual-qr-input" className="sr-only">
                Cod material manual (format: nume/dimensiune/dimensiune)
              </label>
              <input
                id="manual-qr-input"
                ref={manualInputRef}
                type="text"
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="MDF_ST-01_Alb_mat/1606/398"
                className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-slate-50 focus:bg-white text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/20 focus:border-slate-900"
              />
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="submit"
                disabled={!manualInput.trim()}
                className="h-11 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
              >
                <Check className="w-4 h-4" />
                <span>Adaugă</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setManualEntryOpen(false);
                  setManualInput('');
                }}
                className="h-11 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                Închide
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Toast Notification Banner */}
      {toast && (
        <div className="fixed top-16 inset-x-0 z-40 px-3 sm:px-6 pointer-events-none">
          <div
            role="status"
            className={`max-w-md mx-auto px-4 py-2.5 rounded-xl shadow-lg text-sm font-medium flex items-center justify-between gap-3 pointer-events-auto ${
              toast.kind === 'error'
                ? 'bg-[#B0634E] text-white'
                : 'bg-slate-900 text-white'
            }`}
          >
            <span className="min-w-0 break-words">{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Închide notificarea"
              className="p-1 rounded hover:bg-white/15 shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 w-full max-w-4xl mx-auto px-3 sm:px-6 pt-3 pb-36">
        {/* Search, Hide Use Filter & Scan-Time Sort Toolbar */}
        {hasAnyData && (
          <div className="mb-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Caută dimensiune sau material (ex: 1606, ST-01)..."
                aria-label="Caută dimensiune sau material"
                className="w-full h-11 pl-9 pr-9 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/15 focus:border-slate-900"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Șterge căutarea"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center absolute right-0.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setHideUsed((prev) => !prev)}
                aria-pressed={hideUsed}
                className={`h-11 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  hideUsed
                    ? 'bg-[#5D6E79] border-[#5D6E79] text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {hideUsed ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
                <span>
                  {hideUsed
                    ? `Use ascunse (${usedCountTotal})`
                    : 'Ascunde Use'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleRequestDeleteUsed}
                disabled={usedCountTotal === 0}
                aria-label="Șterge toate materialele marcate ca Use"
                title="Șterge materialele Use"
                className="h-11 px-3 rounded-xl border border-[#B0634E]/40 bg-white hover:bg-[#B0634E]/10 disabled:border-slate-200 disabled:text-slate-300 disabled:hover:bg-white text-xs font-semibold text-[#B0634E] flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
              >
                <Trash2 className="w-4 h-4" />
                <span>
                  {usedCountTotal > 0 ? `Șterge Use (${usedCountTotal})` : 'Șterge Use'}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))
                }
                aria-label="Schimbă ordinea după ora scanării"
                title="Sortare după ora scanării"
                className="h-11 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <ArrowUpDown className="w-4 h-4" />
                <span>{sortOrder === 'desc' ? 'Nou → Vechi' : 'Vechi → Nou'}</span>
              </button>
            </div>
          </div>
        )}

        {!hasAnyData ? (
          <div className="mt-10 sm:mt-16 bg-white border border-slate-200 rounded-2xl p-6 sm:p-10 text-center max-w-lg mx-auto">
            <div className="w-14 h-14 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center mx-auto mb-4">
              <QrCode className="w-7 h-7" />
            </div>
            <h2 className="text-lg font-bold text-slate-900">
              Niciun material scanat încă
            </h2>
            <p className="text-sm text-slate-600 mt-2 leading-relaxed">
              Apăsați butonul <span className="font-semibold text-slate-900">QR</span> din colțul dreapta jos pentru a scana o etichetă sau apăsați{' '}
              <span className="font-semibold text-slate-900">+</span> în partea de sus pentru introducere manuală.
            </p>
          </div>
        ) : dateSections.length === 0 ? (
          <div className="mt-8 bg-white border border-slate-200 rounded-2xl p-6 text-center max-w-lg mx-auto space-y-3">
            <p className="text-sm font-medium text-slate-700">
              Niciun material nu corespunde căutării „{searchQuery}”.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setHideUsed(false);
              }}
              className="min-h-[44px] px-4 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 cursor-pointer"
            >
              Resetează filtrele
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            {dateSections.map((section) => (
              <section key={section.dateKey} className="space-y-3">
                {/* Date Header */}
                <div className="flex items-baseline justify-between px-1">
                  <h2 className="text-sm font-bold text-slate-600 tabular-nums tracking-wide">
                    {section.dateKey}
                  </h2>
                  <span className="text-xs text-slate-500 tabular-nums">
                    {section.groups.length}{' '}
                    {section.groups.length === 1 ? 'grup' : 'grupuri'}
                  </span>
                </div>

                {/* Groups Grid/List: 1 column on mobile, responsive 2 columns on large screens when multiple groups exist */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-4 items-start">
                  {section.groups.map(({ group, items: groupItems, totalCount, hiddenUsedCount }) => (
                    <GroupBlock
                      key={group.id}
                      group={group}
                      items={groupItems}
                      totalCount={totalCount}
                      hiddenUsedCount={hiddenUsedCount}
                      selectedIds={selectedIds}
                      resetSwipeSignal={resetSwipeSignal}
                      showSendButton={syncConfig.paired}
                      sendingItemId={sendingItemId}
                      onToggleSelect={handleToggleSelect}
                      onMarkUse={handleMarkUse}
                      onRequestDeleteItem={handleRequestDeleteItem}
                      onRequestDeleteGroup={handleRequestDeleteGroup}
                      onAddToGroup={handleAddToGroup}
                      onTogglePreserveOrder={handleTogglePreserveOrder}
                      onToggleCollapse={handleToggleCollapseGroup}
                      onExpandGroup={handleExpandGroup}
                      onCloneEmptyToday={handleCloneGroupEmptyToday}
                      onSendItem={handleSendSingleItem}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </main>

      {/* 5-Second Floating Undo Bar */}
      {undoState && (
        <div className="fixed bottom-24 inset-x-0 z-30 pointer-events-none px-3 sm:px-6">
          <div
            role="status"
            className="max-w-md mx-auto bg-slate-900 text-white rounded-xl shadow-xl px-3.5 py-2 flex items-center justify-between gap-3 pointer-events-auto"
          >
            <span className="text-sm font-medium truncate">{undoState.label}</span>
            <button
              type="button"
              onClick={handleUndo}
              className="min-h-[40px] px-3 rounded-lg bg-[#9DB3C5] hover:bg-[#8BA5BA] text-slate-950 text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
            >
              <Undo2 className="w-4 h-4" />
              <span>Anulează</span>
            </button>
          </div>
        </div>
      )}

      {/* Hidden File Input for Import (JSON / TXT) */}
      <input
        ref={importInputRef}
        type="file"
        accept=".json,.txt,application/json,text/plain"
        onChange={handleImportFileChange}
        className="hidden"
      />

      {/* Fixed Bottom Controls (positioned cleanly above signature) */}
      <div className="fixed bottom-6 inset-x-0 z-30 pointer-events-none px-3 sm:px-6">
        <div className="max-w-4xl mx-auto">
          {hasSelection ? (
            /* Bulk Action Panel: equal rectangular buttons with 2dp radius */
            <div className="pointer-events-auto flex items-stretch gap-1 bg-white/95 backdrop-blur-md p-1 rounded-[4px] border border-slate-200 shadow-xl">
              {syncConfig.paired && (
                <button
                  type="button"
                  onClick={handleBulkSend}
                  disabled={isSyncing}
                  className="flex-1 min-h-[48px] bg-slate-900 hover:bg-slate-800 disabled:bg-slate-500 text-white rounded-[2px] font-semibold text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Send className="w-4 h-4" strokeWidth={2.2} />
                  <span>Trimite</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleBulkUse}
                className="flex-1 min-h-[48px] bg-[#5D6E79] hover:bg-[#4F5F69] active:bg-[#43525B] text-white rounded-[2px] font-semibold text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Check className="w-5 h-5" strokeWidth={2.5} />
                <span>Use</span>
              </button>
              <button
                type="button"
                onClick={handleRequestBulkDelete}
                className="flex-1 min-h-[48px] bg-[#B0634E] hover:bg-[#9D5541] active:bg-[#8B4A38] text-white rounded-[2px] font-semibold text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Trash2 className="w-5 h-5" strokeWidth={2.2} />
                <span>Șterge</span>
              </button>
            </div>
          ) : (
            /* Normal Bottom Row: Export + Import on bottom-left, Large QR Scan on bottom-right */
            <div className="flex items-end justify-between gap-4">
              {/* Bottom-Left: Vertical Three-Dots Menu (Export & Import) */}
              <div
                ref={exportMenuRef}
                className="relative pointer-events-auto bg-white/95 backdrop-blur-md p-1 rounded-2xl border border-slate-200 shadow-lg"
              >
                {exportMenuOpen && (
                  <div
                    role="menu"
                    className="absolute left-0 bottom-14 min-w-[195px] bg-white border border-slate-200 rounded-xl shadow-xl py-1.5 z-40"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleExportJson}
                      className="w-full px-3.5 py-2.5 text-left text-sm font-medium text-slate-800 hover:bg-slate-100 flex items-center gap-2.5 cursor-pointer"
                    >
                      <FileJson className="w-4 h-4 text-slate-600" />
                      <span>Export JSON</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleExportTxt}
                      className="w-full px-3.5 py-2.5 text-left text-sm font-medium text-slate-800 hover:bg-slate-100 flex items-center gap-2.5 cursor-pointer"
                    >
                      <FileText className="w-4 h-4 text-slate-600" />
                      <span>Export TXT</span>
                    </button>
                    <div className="my-1 border-t border-slate-200" />
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setExportMenuOpen(false);
                        importInputRef.current?.click();
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-sm font-medium text-slate-800 hover:bg-slate-100 flex items-center gap-2.5 cursor-pointer"
                    >
                      <Upload className="w-4 h-4 text-slate-600" />
                      <span>Import (JSON / TXT)</span>
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setExportMenuOpen((prev) => !prev)}
                  aria-label="Meniu export și import"
                  aria-expanded={exportMenuOpen}
                  title="Export / Import"
                  className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                    exportMenuOpen
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <MoreVertical className="w-5 h-5" />
                </button>
              </div>

              {/* Bottom-Right: Prominent QR Scan Button */}
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                aria-label="Scanează cod QR"
                title="Scanează QR"
                className="pointer-events-auto w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-slate-900 hover:bg-slate-800 active:scale-95 text-white shadow-xl flex items-center justify-center transition-all cursor-pointer"
              >
                <QrCode className="w-7 h-7 sm:w-8 sm:h-8" strokeWidth={2} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Fixed Bottom-Left Signature (~30% opacity, never scrolls, never blocks controls) */}
      <footer className="fixed bottom-1 left-3 z-20 pointer-events-none select-none">
        <span className="text-[11px] font-medium text-slate-900 opacity-30 tracking-tight">
          created by Victor Galchin
        </span>
      </footer>

      {/* QR Camera / Image Scanner Modal */}
      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanSuccess={addNewRecordFromRawQr}
      />

      {/* LAN Sync Configuration & Pairing Modal */}
      <SyncModal
        open={syncModalOpen}
        config={syncConfig}
        connectionState={syncConnectionState}
        peers={syncPeers}
        syncing={isSyncing}
        onClose={() => setSyncModalOpen(false)}
        onConnectAndSync={handleConnectAndSync}
        onFullSyncNow={handleFullSyncNow}
        onUpdateConfig={handleUpdateSyncConfig}
        onDisconnect={handleDisconnectSync}
      />

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        state={deleteModal}
        onCancel={() => setDeleteModal({ type: 'none' })}
        onConfirmSingleKeepGroup={handleConfirmSingleKeepGroup}
        onConfirmSingleDeleteGroup={handleConfirmSingleDeleteGroup}
        onConfirmGroupDelete={handleConfirmGroupDelete}
        onConfirmBulkDelete={handleConfirmBulkDelete}
      />
    </div>
  );
}
