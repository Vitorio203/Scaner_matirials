import { MaterialItem, ParsedQrData } from '../types/material';

function parseDimensionNumber(value: string): number | null {
  const cleaned = value.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    return null;
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

export function formatDimensionValue(value: number): string {
  if (Number.isInteger(value)) {
    return String(value);
  }
  return String(value);
}

export function extractGroupName(materialName: string): string {
  const trimmed = materialName.trim();
  if (!trimmed) {
    return 'Fără grup';
  }
  const firstUnderscore = trimmed.indexOf('_');
  if (firstUnderscore === -1) {
    return 'Fără grup';
  }
  const secondUnderscore = trimmed.indexOf('_', firstUnderscore + 1);
  if (secondUnderscore === -1) {
    const tail = trimmed.slice(firstUnderscore + 1).trim();
    return tail || 'Fără grup';
  }
  const between = trimmed.slice(firstUnderscore + 1, secondUnderscore).trim();
  return between || 'Fără grup';
}

export function parseQrString(rawInput: string, preserveOrder = false): ParsedQrData {
  const rawQr = rawInput.trim();
  const firstSlash = rawQr.indexOf('/');

  if (firstSlash === -1) {
    const materialName = rawQr;
    return {
      rawQr,
      materialName,
      groupName: extractGroupName(materialName),
      firstDimension: null,
      secondDimension: null,
      maxDimension: null,
      minDimension: null,
      dimensionsDisplay: rawQr || '—',
      isValidFormat: false,
    };
  }

  const materialName = rawQr.slice(0, firstSlash).trim();
  const afterFirstSlash = rawQr.slice(firstSlash + 1);
  const parts = afterFirstSlash.split('/');

  if (parts.length === 2) {
    const d1 = parseDimensionNumber(parts[0]);
    const d2 = parseDimensionNumber(parts[1]);

    if (d1 !== null && d2 !== null) {
      const maxDimension = Math.max(d1, d2);
      const minDimension = Math.min(d1, d2);
      const leftDim = preserveOrder ? d1 : maxDimension;
      const rightDim = preserveOrder ? d2 : minDimension;
      return {
        rawQr,
        materialName: materialName || rawQr,
        groupName: extractGroupName(materialName),
        firstDimension: d1,
        secondDimension: d2,
        maxDimension,
        minDimension,
        dimensionsDisplay: `${formatDimensionValue(leftDim)} × ${formatDimensionValue(rightDim)}`,
        isValidFormat: Boolean(materialName),
      };
    }
  }

  const fallbackDisplay = afterFirstSlash.trim() || rawQr;
  return {
    rawQr,
    materialName: materialName || rawQr,
    groupName: extractGroupName(materialName),
    firstDimension: null,
    secondDimension: null,
    maxDimension: null,
    minDimension: null,
    dimensionsDisplay: fallbackDisplay,
    isValidFormat: false,
  };
}

export function computeItemDimensionsDisplay(
  item: Pick<MaterialItem, 'rawQr' | 'firstDimension' | 'secondDimension' | 'maxDimension' | 'minDimension' | 'dimensionsDisplay'>,
  preserveOrder: boolean
): string {
  const reparsed = parseQrString(item.rawQr, preserveOrder);
  if (reparsed.firstDimension !== null && reparsed.secondDimension !== null) {
    return reparsed.dimensionsDisplay;
  }
  if (
    preserveOrder &&
    item.firstDimension !== undefined &&
    item.firstDimension !== null &&
    item.secondDimension !== undefined &&
    item.secondDimension !== null
  ) {
    return `${formatDimensionValue(item.firstDimension)} × ${formatDimensionValue(item.secondDimension)}`;
  }
  if (!preserveOrder && item.maxDimension !== null && item.minDimension !== null) {
    return `${formatDimensionValue(item.maxDimension)} × ${formatDimensionValue(item.minDimension)}`;
  }
  return item.dimensionsDisplay;
}

/**
 * Parses quick group input in format: <digits><ANYTHING_NON_DIGIT><digits>
 * Returns the two integer strings in the exact order entered.
 */
export function parseFlexibleGroupDimensions(
  input: string
): { first: string; second: string } | null {
  const match = /^\D*(\d+)\D+(\d+)\D*$/.exec(input.trim());
  if (!match) {
    return null;
  }
  return {
    first: match[1],
    second: match[2],
  };
}

export function formatDateKey(date: Date): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}.${month}.${year}`;
}

export function formatTimeOnly(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return '--:--';
  }
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export function formatDateTimeRo(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return `${formatDateKey(date)} ${formatTimeOnly(isoString)}`;
}

export function parseDateKeyToTimestamp(dateKey: string): number {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(dateKey.trim());
  if (!match) {
    return 0;
  }
  const day = Number(match[1]);
  const month = Number(match[2]) - 1;
  const year = Number(match[3]);
  return new Date(year, month, day).getTime();
}

export function parseRoDateTimeToIso(dateTimeText: string, fallbackDateKey?: string): string {
  const fullMatch = /^(\d{2})\.(\d{2})\.(\d{4})\s+(\d{2}):(\d{2})$/.exec(dateTimeText.trim());
  if (fullMatch) {
    const [, dd, mm, yyyy, hh, min] = fullMatch;
    const d = new Date(Number(yyyy), Number(mm) - 1, Number(dd), Number(hh), Number(min), 0, 0);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString();
    }
  }
  if (fallbackDateKey) {
    const ts = parseDateKeyToTimestamp(fallbackDateKey);
    if (ts > 0) {
      return new Date(ts).toISOString();
    }
  }
  return new Date().toISOString();
}

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
