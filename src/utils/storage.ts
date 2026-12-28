import { MaterialGroup, MaterialItem } from '../types/material';

const STORAGE_KEY = 'scaner_materiale_app_state_v1';

export interface PersistedAppState {
  groups: MaterialGroup[];
  items: MaterialItem[];
}

export function loadAppState(): PersistedAppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { groups: [], items: [] };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedAppState>;
    const groups = Array.isArray(parsed.groups) ? parsed.groups : [];
    const items = Array.isArray(parsed.items) ? parsed.items : [];
    return {
      groups: groups.filter(
        (g): g is MaterialGroup =>
          Boolean(g && typeof g.id === 'string' && typeof g.dateKey === 'string' && typeof g.name === 'string')
      ),
      items: items.filter(
        (item): item is MaterialItem =>
          Boolean(
            item &&
              typeof item.id === 'string' &&
              typeof item.groupId === 'string' &&
              typeof item.rawQr === 'string'
          )
      ),
    };
  } catch {
    return { groups: [], items: [] };
  }
}

export function saveAppState(state: PersistedAppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors gracefully
  }
}
