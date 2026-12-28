import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  MoreVertical,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { MaterialGroup, MaterialItem } from '../types/material';
import { SwipeableMaterialRow } from './SwipeableMaterialRow';

interface GroupBlockProps {
  group: MaterialGroup;
  items: MaterialItem[];
  totalCount: number;
  hiddenUsedCount: number;
  selectedIds: Set<string>;
  resetSwipeSignal: number;
  showSendButton?: boolean;
  sendingItemId?: string | null;
  onToggleSelect: (id: string) => void;
  onMarkUse: (id: string) => void;
  onRequestDeleteItem: (item: MaterialItem) => void;
  onRequestDeleteGroup: (group: MaterialGroup) => void;
  onAddToGroup: (groupId: string, dimensionsInput: string) => void;
  onTogglePreserveOrder: (groupId: string) => void;
  onToggleCollapse: (groupId: string) => void;
  onExpandGroup: (groupId: string) => void;
  onCloneEmptyToday: (groupId: string) => void;
  onSendItem?: (item: MaterialItem) => void;
}

export const GroupBlock: React.FC<GroupBlockProps> = ({
  group,
  items,
  totalCount,
  hiddenUsedCount,
  selectedIds,
  resetSwipeSignal,
  showSendButton = false,
  sendingItemId = null,
  onToggleSelect,
  onMarkUse,
  onRequestDeleteItem,
  onRequestDeleteGroup,
  onAddToGroup,
  onTogglePreserveOrder,
  onToggleCollapse,
  onExpandGroup,
  onCloneEmptyToday,
  onSendItem,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [dimensionsInput, setDimensionsInput] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const isCollapsed = Boolean(group.collapsed);
  const preserveOrder = Boolean(group.preserveDimensionOrder);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [menuOpen]);

  useEffect(() => {
    if (addOpen && !isCollapsed) {
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [addOpen, isCollapsed]);

  const handleToggleAdd = () => {
    if (!addOpen && isCollapsed) {
      onExpandGroup(group.id);
      setAddOpen(true);
      return;
    }
    setAddOpen((prev) => !prev);
  };

  const handleSubmitGroupAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = dimensionsInput.trim();
    if (!trimmed) return;
    onAddToGroup(group.id, trimmed);
    setDimensionsInput('');
    setAddOpen(false);
  };

  return (
    <section className="bg-white border border-slate-200 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-visible">
      {/* Group Header */}
      <div
        className={`flex items-center justify-between gap-1.5 sm:gap-2 px-1.5 sm:px-2 py-1.5 bg-slate-50/70 ${
          isCollapsed ? 'rounded-xl' : 'border-b border-slate-200 rounded-t-xl'
        }`}
      >
        {/* Left: Vertical Three-Dots Menu */}
        <div className="relative flex items-center" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-label={`Opțiuni pentru grupul ${group.name}`}
            aria-expanded={menuOpen}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 transition-colors cursor-pointer"
          >
            <MoreVertical className="w-5 h-5" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute left-1 top-11 z-30 min-w-[245px] bg-white border border-slate-200 rounded-xl shadow-lg py-1.5"
            >
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={preserveOrder}
                onClick={() => {
                  onTogglePreserveOrder(group.id);
                  setMenuOpen(false);
                }}
                className="w-full px-3.5 py-2.5 text-left text-sm font-medium text-slate-800 hover:bg-slate-50 flex items-center justify-between gap-3 cursor-pointer"
              >
                <span>Păstrează ordinea dimensiunilor</span>
                <span
                  className={`w-5 h-5 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors ${
                    preserveOrder
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-white border-slate-400 text-transparent'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" strokeWidth={3} />
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onCloneEmptyToday(group.id);
                }}
                className="w-full px-3.5 py-2.5 text-left text-sm font-medium text-slate-800 hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
              >
                <Copy className="w-4 h-4 shrink-0 text-slate-600" />
                <span>Clonează gol (azi)</span>
              </button>

              <div className="my-1 border-t border-slate-100" />

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onRequestDeleteGroup(group);
                }}
                className="w-full px-3.5 py-2.5 text-left text-sm font-medium text-[#B0634E] hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>Șterge grupul</span>
              </button>
            </div>
          )}
        </div>

        {/* Center/Left: Large Bold Group Name (Non-editable) */}
        <div className="flex-1 min-w-0 flex items-baseline gap-2.5">
          <h3 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight truncate">
            {group.name}
          </h3>
          <span className="text-xs font-medium text-slate-500 whitespace-nowrap tabular-nums">
            {totalCount === 0
              ? 'Grup gol'
              : hiddenUsedCount > 0 && items.length === 0
              ? `${totalCount} Use (ascunse)`
              : items.length === 1
              ? '1 rând'
              : `${items.length} rânduri`}
          </span>
        </div>

        {/* Right: + Button and Collapse/Expand Toggle */}
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={handleToggleAdd}
            aria-label={`Adaugă dimensiuni în grupul ${group.name}`}
            aria-expanded={addOpen && !isCollapsed}
            className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
              addOpen && !isCollapsed
                ? 'bg-slate-900 text-white'
                : 'text-slate-700 hover:text-slate-900 hover:bg-slate-200/70'
            }`}
          >
            {addOpen && !isCollapsed ? (
              <X className="w-5 h-5" />
            ) : (
              <Plus className="w-5 h-5" strokeWidth={2.25} />
            )}
          </button>

          <button
            type="button"
            onClick={() => onToggleCollapse(group.id)}
            aria-label={
              isCollapsed
                ? `Extinde grupul ${group.name}`
                : `Restrânge grupul ${group.name}`
            }
            aria-expanded={!isCollapsed}
            title={isCollapsed ? 'Extinde grupul' : 'Restrânge grupul'}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 transition-colors cursor-pointer"
          >
            {isCollapsed ? (
              <ChevronDown className="w-5 h-5" />
            ) : (
              <ChevronUp className="w-5 h-5" />
            )}
          </button>
        </div>
      </div>

      {/* Collapsible Body */}
      {!isCollapsed && (
        <>
          {/* Inline Quick Add to Group (cifre + orice separator + cifre) */}
          {addOpen && (
            <form
              onSubmit={handleSubmitGroupAdd}
              className="p-3 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
            >
              <div className="flex-1 min-w-0">
                <label className="sr-only" htmlFor={`group-add-${group.id}`}>
                  Dimensiuni pentru grupul {group.name} (format: cifre și separator, ex: 1606.398 sau 1606,398)
                </label>
                <input
                  id={`group-add-${group.id}`}
                  ref={inputRef}
                  type="text"
                  inputMode="decimal"
                  enterKeyHint="done"
                  autoFocus
                  value={dimensionsInput}
                  onChange={(e) => setDimensionsInput(e.target.value)}
                  placeholder="1606.398 / 1606,398"
                  className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/20 focus:border-slate-900"
                />
                <p className="text-[11px] text-slate-500 mt-1 truncate font-mono">
                  Prefix: {group.materialPrefix}/…
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0 sm:self-start">
                <button
                  type="submit"
                  disabled={!dimensionsInput.trim()}
                  className="h-11 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-sm font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                >
                  <Check className="w-4 h-4" />
                  <span>Adaugă</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddOpen(false);
                    setDimensionsInput('');
                  }}
                  aria-label="Închide formularul"
                  className="h-11 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  Anulează
                </button>
              </div>
            </form>
          )}

          {/* Group Items or Empty Group State */}
          {items.length === 0 ? (
            <div className="px-4 py-5 text-center text-sm text-slate-500">
              {totalCount === 0 ? (
                <>
                  Grup gol. Apăsați{' '}
                  <span className="font-semibold text-slate-700">+</span> pentru a
                  adăuga dimensiuni.
                </>
              ) : (
                <>
                  Toate cele {totalCount}{' '}
                  {totalCount === 1 ? 'rând au' : 'rânduri au'} status{' '}
                  <span className="font-semibold text-slate-700">Use</span> (ascunse).
                </>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-200/80 rounded-b-xl overflow-hidden">
              {items.map((item) => (
                <SwipeableMaterialRow
                  key={item.id}
                  item={item}
                  selected={selectedIds.has(item.id)}
                  resetSignal={resetSwipeSignal}
                  showSendButton={showSendButton}
                  sending={sendingItemId === item.id}
                  onToggleSelect={onToggleSelect}
                  onMarkUse={onMarkUse}
                  onRequestDelete={onRequestDeleteItem}
                  onSend={onSendItem}
                />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
};
