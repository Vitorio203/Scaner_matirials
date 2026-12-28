import { MaterialGroup, MaterialItem } from '../types/material';
import {
  computeItemDimensionsDisplay,
  formatDateKey,
  formatDateTimeRo,
  generateId,
  parseDateKeyToTimestamp,
  parseQrString,
  parseRoDateTimeToIso,
} from './qrParser';

export interface ExportJsonItem {
  id: string;
  groupId: string;
  rawQr: string;
  materialName: string;
  groupName: string;
  maxDimension: number | null;
  minDimension: number | null;
  scannedAt: string;
  dateKey: string;
  used: boolean;
}

export interface ExportJsonPayload {
  version: 1;
  exportedAt: string;
  items: ExportJsonItem[];
  emptyGroups: Array<{
    id: string;
    dateKey: string;
    groupName: string;
    materialPrefix: string;
    createdAt: string;
  }>;
  groups: MaterialGroup[];
}

export interface ImportResult {
  addedItems: MaterialItem[];
  addedGroups: MaterialGroup[];
  skippedLines: number;
}

function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getOrderedDateKeys(groups: MaterialGroup[], items: MaterialItem[]): string[] {
  const dateSet = new Set<string>();
  groups.forEach((g) => dateSet.add(g.dateKey));
  items.forEach((i) => dateSet.add(i.dateKey));
  return Array.from(dateSet).sort(
    (a, b) => parseDateKeyToTimestamp(b) - parseDateKeyToTimestamp(a)
  );
}

export function exportToJson(groups: MaterialGroup[], items: MaterialItem[]): void {
  const groupItemCount = new Map<string, number>();
  for (const item of items) {
    groupItemCount.set(item.groupId, (groupItemCount.get(item.groupId) ?? 0) + 1);
  }

  const emptyGroups = groups
    .filter((g) => (groupItemCount.get(g.id) ?? 0) === 0)
    .map((g) => ({
      id: g.id,
      dateKey: g.dateKey,
      groupName: g.name,
      materialPrefix: g.materialPrefix,
      createdAt: g.createdAt,
    }));

  const payload: ExportJsonPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    items: items.map((item) => ({
      id: item.id,
      groupId: item.groupId,
      rawQr: item.rawQr,
      materialName: item.materialName,
      groupName: item.groupName,
      maxDimension: item.maxDimension,
      minDimension: item.minDimension,
      scannedAt: item.scannedAt,
      dateKey: item.dateKey,
      used: item.used,
    })),
    emptyGroups,
    groups,
  };

  const dateStamp = formatDateKey(new Date()).replace(/\./g, '-');
  triggerFileDownload(
    JSON.stringify(payload, null, 2),
    `scaner-materiale-${dateStamp}.json`,
    'application/json;charset=utf-8'
  );
}

export function exportToTxt(groups: MaterialGroup[], items: MaterialItem[]): void {
  const dateKeys = getOrderedDateKeys(groups, items);
  const lines: string[] = [];

  dateKeys.forEach((dateKey, dateIndex) => {
    if (dateIndex > 0) {
      lines.push('');
      lines.push('----------------------------------------');
      lines.push('');
    }
    lines.push(dateKey);

    const groupsForDate = groups
      .filter((g) => g.dateKey === dateKey)
      .sort((a, b) => a.name.localeCompare(b.name, 'ro'));

    groupsForDate.forEach((group) => {
      lines.push('');
      lines.push(`Grup: ${group.name}`);

      const groupItems = items.filter((item) => item.groupId === group.id);
      if (groupItems.length === 0) {
        lines.push('(Grup gol)');
        return;
      }

      groupItems.forEach((item) => {
        lines.push('');
        lines.push(computeItemDimensionsDisplay(item, Boolean(group.preserveDimensionOrder)));
        lines.push(item.rawQr);
        lines.push(`Status: ${item.used ? 'Use' : 'Nou'}`);
        lines.push(`Ora: ${formatDateTimeRo(item.scannedAt)}`);
      });
    });
  });

  const dateStamp = formatDateKey(new Date()).replace(/\./g, '-');
  triggerFileDownload(
    lines.join('\n'),
    `scaner-materiale-${dateStamp}.txt`,
    'text/plain;charset=utf-8'
  );
}

function findOrStageGroup(
  dateKey: string,
  groupName: string,
  materialPrefix: string,
  existingGroups: MaterialGroup[],
  stagedGroups: MaterialGroup[],
  createdAt?: string,
  preserveDimensionOrder?: boolean,
  collapsed?: boolean
): MaterialGroup {
  const foundExisting = existingGroups.find(
    (g) => g.dateKey === dateKey && g.name === groupName
  );
  if (foundExisting) {
    return foundExisting;
  }
  const foundStaged = stagedGroups.find(
    (g) => g.dateKey === dateKey && g.name === groupName
  );
  if (foundStaged) {
    return foundStaged;
  }
  const newGroup: MaterialGroup = {
    id: generateId(),
    dateKey,
    name: groupName,
    materialPrefix: materialPrefix || `MAT_${groupName}`,
    createdAt: createdAt || new Date().toISOString(),
    preserveDimensionOrder: Boolean(preserveDimensionOrder),
    collapsed: Boolean(collapsed),
  };
  stagedGroups.push(newGroup);
  return newGroup;
}

function importJsonContent(
  text: string,
  existingGroups: MaterialGroup[]
): ImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Fișierul JSON este deteriorat sau are format invalid.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Structura JSON nu este validă.');
  }

  const obj = parsed as Record<string, unknown>;
  const rawItems = Array.isArray(obj.items) ? obj.items : Array.isArray(parsed) ? parsed : null;
  const rawGroups = Array.isArray(obj.groups) ? obj.groups : [];
  const rawEmptyGroups = Array.isArray(obj.emptyGroups) ? obj.emptyGroups : [];

  if (!rawItems && rawGroups.length === 0 && rawEmptyGroups.length === 0) {
    throw new Error('Fișierul JSON nu conține date de materiale.');
  }

  const stagedGroups: MaterialGroup[] = [];
  const addedItems: MaterialItem[] = [];
  let skippedLines = 0;

  // Map old group IDs from exported JSON to active/staged groups
  const importedGroupIdMap = new Map<string, MaterialGroup>();

  for (const g of rawGroups) {
    if (!g || typeof g !== 'object') {
      skippedLines++;
      continue;
    }
    const rec = g as Record<string, unknown>;
    const dateKey =
      typeof rec.dateKey === 'string' && rec.dateKey.trim()
        ? rec.dateKey.trim()
        : formatDateKey(new Date());
    const name =
      typeof rec.name === 'string' && rec.name.trim()
        ? rec.name.trim()
        : typeof rec.groupName === 'string' && rec.groupName.trim()
        ? rec.groupName.trim()
        : 'Fără grup';
    const materialPrefix =
      typeof rec.materialPrefix === 'string' && rec.materialPrefix.trim()
        ? rec.materialPrefix.trim()
        : `MAT_${name}`;
    const createdAt =
      typeof rec.createdAt === 'string' ? rec.createdAt : new Date().toISOString();

    const targetGroup = findOrStageGroup(
      dateKey,
      name,
      materialPrefix,
      existingGroups,
      stagedGroups,
      createdAt,
      Boolean(rec.preserveDimensionOrder),
      Boolean(rec.collapsed)
    );
    if (typeof rec.id === 'string') {
      importedGroupIdMap.set(rec.id, targetGroup);
    }
  }

  for (const eg of rawEmptyGroups) {
    if (!eg || typeof eg !== 'object') {
      skippedLines++;
      continue;
    }
    const rec = eg as Record<string, unknown>;
    const dateKey =
      typeof rec.dateKey === 'string' && rec.dateKey.trim()
        ? rec.dateKey.trim()
        : formatDateKey(new Date());
    const groupName =
      typeof rec.groupName === 'string' && rec.groupName.trim()
        ? rec.groupName.trim()
        : typeof rec.name === 'string' && rec.name.trim()
        ? rec.name.trim()
        : 'Fără grup';
    const materialPrefix =
      typeof rec.materialPrefix === 'string' && rec.materialPrefix.trim()
        ? rec.materialPrefix.trim()
        : `MAT_${groupName}`;
    const createdAt =
      typeof rec.createdAt === 'string' ? rec.createdAt : new Date().toISOString();

    const targetGroup = findOrStageGroup(
      dateKey,
      groupName,
      materialPrefix,
      existingGroups,
      stagedGroups,
      createdAt
    );
    if (typeof rec.id === 'string') {
      importedGroupIdMap.set(rec.id, targetGroup);
    }
  }

  if (rawItems) {
    for (const rawItem of rawItems) {
      if (!rawItem || typeof rawItem !== 'object') {
        skippedLines++;
        continue;
      }
      const rec = rawItem as Record<string, unknown>;
      const rawQr = typeof rec.rawQr === 'string' ? rec.rawQr.trim() : '';
      if (!rawQr) {
        skippedLines++;
        continue;
      }

      const qrParsed = parseQrString(rawQr);
      const scannedAt =
        typeof rec.scannedAt === 'string' && !Number.isNaN(new Date(rec.scannedAt).getTime())
          ? rec.scannedAt
          : new Date().toISOString();
      const dateKey =
        typeof rec.dateKey === 'string' && /^\d{2}\.\d{2}\.\d{4}$/.test(rec.dateKey.trim())
          ? rec.dateKey.trim()
          : formatDateKey(new Date(scannedAt));

      const groupName =
        typeof rec.groupName === 'string' && rec.groupName.trim()
          ? rec.groupName.trim()
          : qrParsed.groupName;
      const materialName =
        typeof rec.materialName === 'string' && rec.materialName.trim()
          ? rec.materialName.trim()
          : qrParsed.materialName;

      const mappedGroup =
        typeof rec.groupId === 'string' ? importedGroupIdMap.get(rec.groupId) : undefined;
      const targetGroup =
        mappedGroup ??
        findOrStageGroup(
          dateKey,
          groupName,
          materialName,
          existingGroups,
          stagedGroups,
          scannedAt
        );

      const orderedParsed = parseQrString(rawQr, Boolean(targetGroup.preserveDimensionOrder));

      addedItems.push({
        id: generateId(),
        groupId: targetGroup.id,
        dateKey: targetGroup.dateKey,
        rawQr,
        materialName,
        groupName: targetGroup.name,
        firstDimension: orderedParsed.firstDimension,
        secondDimension: orderedParsed.secondDimension,
        maxDimension:
          typeof rec.maxDimension === 'number' ? rec.maxDimension : orderedParsed.maxDimension,
        minDimension:
          typeof rec.minDimension === 'number' ? rec.minDimension : orderedParsed.minDimension,
        dimensionsDisplay: orderedParsed.dimensionsDisplay,
        isValidFormat: orderedParsed.isValidFormat,
        scannedAt,
        used: Boolean(rec.used),
      });
    }
  }

  return {
    addedItems,
    addedGroups: stagedGroups,
    skippedLines,
  };
}

function importTxtContent(text: string, existingGroups: MaterialGroup[]): ImportResult {
  if (/[\x00-\x08\x0E-\x1F]/.test(text)) {
    throw new Error('Fișierul TXT pare deteriorat sau conține date binare.');
  }

  const lines = text.split(/\r?\n/);
  const stagedGroups: MaterialGroup[] = [];
  const addedItems: MaterialItem[] = [];
  let skippedLines = 0;

  let currentDateKey = formatDateKey(new Date());
  let currentGroup: MaterialGroup | null = null;
  let pendingRawQr: string | null = null;
  let pendingUsed = false;
  let pendingScannedAt: string | null = null;

  const flushPendingItem = () => {
    if (!pendingRawQr) {
      return;
    }
    const parsed = parseQrString(pendingRawQr);
    const scannedAt = pendingScannedAt || parseRoDateTimeToIso('', currentDateKey);
    const targetGroup =
      currentGroup ??
      findOrStageGroup(
        currentDateKey,
        parsed.groupName,
        parsed.materialName,
        existingGroups,
        stagedGroups,
        scannedAt
      );

    if (targetGroup.materialPrefix.startsWith('MAT_') && parsed.materialName) {
      targetGroup.materialPrefix = parsed.materialName;
    }

    const orderedParsed = parseQrString(
      pendingRawQr,
      Boolean(targetGroup.preserveDimensionOrder)
    );

    addedItems.push({
      id: generateId(),
      groupId: targetGroup.id,
      dateKey: targetGroup.dateKey,
      rawQr: orderedParsed.rawQr,
      materialName: orderedParsed.materialName,
      groupName: targetGroup.name,
      firstDimension: orderedParsed.firstDimension,
      secondDimension: orderedParsed.secondDimension,
      maxDimension: orderedParsed.maxDimension,
      minDimension: orderedParsed.minDimension,
      dimensionsDisplay: orderedParsed.dimensionsDisplay,
      isValidFormat: orderedParsed.isValidFormat,
      scannedAt,
      used: pendingUsed,
    });

    pendingRawQr = null;
    pendingUsed = false;
    pendingScannedAt = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line) {
      flushPendingItem();
      continue;
    }

    if (/^-{5,}$/.test(line)) {
      flushPendingItem();
      continue;
    }

    if (/^\d{2}\.\d{2}\.\d{4}$/.test(line)) {
      flushPendingItem();
      currentDateKey = line;
      currentGroup = null;
      continue;
    }

    const groupMatch = /^(?:Grup|Group|Группа)\s*:\s*(.+)$/i.exec(line);
    if (groupMatch) {
      flushPendingItem();
      const groupName = groupMatch[1].trim() || 'Fără grup';
      currentGroup = findOrStageGroup(
        currentDateKey,
        groupName,
        `MAT_${groupName}`,
        existingGroups,
        stagedGroups
      );
      continue;
    }

    if (/^\((?:Grup gol|Empty group|Пустая группа)\)$/i.test(line)) {
      continue;
    }

    const statusMatch = /^(?:Status|Stare|Статус)\s*:\s*(.+)$/i.exec(line);
    if (statusMatch) {
      if (pendingRawQr) {
        pendingUsed = /^use$/i.test(statusMatch[1].trim());
      } else {
        skippedLines++;
      }
      continue;
    }

    const timeMatch = /^(?:Ora|Timp|Time|Время)\s*:\s*(.+)$/i.exec(line);
    if (timeMatch) {
      if (pendingRawQr) {
        pendingScannedAt = parseRoDateTimeToIso(timeMatch[1].trim(), currentDateKey);
      } else {
        skippedLines++;
      }
      continue;
    }

    // Ignore pure dimension display lines like "1606 × 398" right before the raw QR line
    if (/^\d+(?:[.,]\d+)?\s*[×x]\s*\d+(?:[.,]\d+)?$/i.test(line) && !line.includes('/')) {
      continue;
    }

    // Otherwise treat as raw QR / material entry line
    if (pendingRawQr) {
      flushPendingItem();
    }
    pendingRawQr = line;
  }

  flushPendingItem();

  if (addedItems.length === 0 && stagedGroups.length === 0) {
    throw new Error('Nu s-au găsit înregistrări valide în fișierul TXT.');
  }

  return {
    addedItems,
    addedGroups: stagedGroups,
    skippedLines,
  };
}

export async function importFromFile(
  file: File,
  existingGroups: MaterialGroup[]
): Promise<ImportResult> {
  if (file.size === 0) {
    throw new Error('Fișierul selectat este gol.');
  }

  const text = await file.text();
  if (!text.trim()) {
    throw new Error('Fișierul selectat nu conține text.');
  }

  const lowerName = file.name.toLowerCase();
  const looksLikeJson = lowerName.endsWith('.json') || text.trim().startsWith('{') || text.trim().startsWith('[');

  if (looksLikeJson) {
    return importJsonContent(text, existingGroups);
  }
  return importTxtContent(text, existingGroups);
}
