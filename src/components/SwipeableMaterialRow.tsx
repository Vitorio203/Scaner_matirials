import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Send, Trash2 } from 'lucide-react';
import { MaterialItem } from '../types/material';
import { formatTimeOnly } from '../utils/qrParser';

interface SwipeableMaterialRowProps {
  item: MaterialItem;
  selected: boolean;
  resetSignal: number;
  showSendButton?: boolean;
  sending?: boolean;
  onToggleSelect: (id: string) => void;
  onMarkUse: (id: string) => void;
  onRequestDelete: (item: MaterialItem) => void;
  onSend?: (item: MaterialItem) => void;
}

export const SwipeableMaterialRow: React.FC<SwipeableMaterialRowProps> = ({
  item,
  selected,
  resetSignal,
  showSendButton = false,
  sending = false,
  onToggleSelect,
  onMarkUse,
  onRequestDelete,
  onSend,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [offsetX, setOffsetX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [transitionMs, setTransitionMs] = useState(220);

  const dragRef = useRef<{
    active: boolean;
    lockedAxis: 'none' | 'horizontal' | 'vertical';
    startX: number;
    startY: number;
    startOffset: number;
    pointerId: number | null;
    moved: boolean;
  }>({
    active: false,
    lockedAxis: 'none',
    startX: 0,
    startY: 0,
    startOffset: 0,
    pointerId: null,
    moved: false,
  });

  useEffect(() => {
    setTransitionMs(250);
    setOffsetX(0);
  }, [resetSignal]);

  const getWidth = (): number => {
    return containerRef.current?.offsetWidth || window.innerWidth || 360;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('input') || target.closest('label')) {
      return;
    }

    dragRef.current = {
      active: true,
      lockedAxis: 'none',
      startX: e.clientX,
      startY: e.clientY,
      startOffset: offsetX,
      pointerId: e.pointerId,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;

    if (drag.lockedAxis === 'none') {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) {
        return;
      }
      if (Math.abs(dy) > Math.abs(dx)) {
        drag.lockedAxis = 'vertical';
        drag.active = false;
        return;
      }
      drag.lockedAxis = 'horizontal';
      drag.moved = true;
      setIsDragging(true);
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unsupported
      }
    }

    if (drag.lockedAxis === 'horizontal') {
      const width = getWidth();
      const maxLeft = -0.55 * width;
      const maxRight = drag.startOffset < -10 ? 0 : 0.35 * width;
      const next = Math.max(maxLeft, Math.min(maxRight, drag.startOffset + dx));
      setOffsetX(next);
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active || drag.pointerId !== e.pointerId) return;

    drag.active = false;
    setIsDragging(false);

    if (drag.lockedAxis === 'horizontal') {
      const width = getWidth();
      const snapOpenX = -0.51 * width;
      const leftThreshold = -0.18 * width;
      const rightDeleteThreshold = Math.min(80, 0.18 * width);
      setTransitionMs(220);

      if (offsetX > rightDeleteThreshold) {
        setOffsetX(0);
        onRequestDelete(item);
      } else if (offsetX < leftThreshold) {
        setOffsetX(snapOpenX);
      } else {
        setOffsetX(0);
      }
    }

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }
  };

  const handleUseAction = () => {
    onMarkUse(item.id);
    // Smooth 1.5s return to original position after Use
    setTransitionMs(1500);
    setOffsetX(0);
  };

  const handleSwipeDeleteAction = () => {
    onRequestDelete(item);
  };

  const rowBgClass = item.used
    ? 'bg-[#9DB3C5] border-[#839CB0]'
    : 'bg-white border-slate-200';

  return (
    <div
      ref={containerRef}
      className="relative w-full overflow-hidden border-b border-slate-200/80 last:border-b-0 select-none"
    >
      {/* Revealed Left-Side Delete Feedback on Right Swipe */}
      {offsetX > 0 && (
        <div
          className="absolute inset-y-0 left-0 w-full bg-[#B0634E] text-white flex items-center justify-start pl-5"
          aria-hidden="true"
        >
          <Trash2 className="w-6 h-6" strokeWidth={2.2} />
        </div>
      )}

      {/* Revealed Right-Side Action Buttons (each 25% width, 2dp radius) */}
      <div
        className={`absolute inset-y-0 right-0 w-full flex items-stretch justify-end gap-[2px] bg-slate-100 pr-0 ${
          offsetX > 0 ? 'invisible pointer-events-none' : ''
        }`}
        aria-hidden={offsetX >= 0}
      >
        <button
          type="button"
          onClick={handleUseAction}
          aria-label={item.used ? 'Elimină statusul Use' : 'Marchează ca Use'}
          title="Use"
          className="w-[25%] min-h-[44px] bg-[#5D6E79] hover:bg-[#4F5F69] active:bg-[#43525B] text-white rounded-[2px] flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-white cursor-pointer"
        >
          <Check className="w-6 h-6" strokeWidth={2.5} />
        </button>
        <button
          type="button"
          onClick={handleSwipeDeleteAction}
          aria-label="Șterge rândul"
          title="Șterge"
          className="w-[25%] min-h-[44px] bg-[#B0634E] hover:bg-[#9D5541] active:bg-[#8B4A38] text-white rounded-[2px] flex items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-white cursor-pointer"
        >
          <Trash2 className="w-6 h-6" strokeWidth={2.2} />
        </button>
      </div>

      {/* Foreground Sliding Row */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        style={{
          transform: `translate3d(${offsetX}px, 0, 0)`,
          transition: isDragging
            ? 'none'
            : `transform ${transitionMs}ms cubic-bezier(0.22, 1, 0.36, 1), background-color 180ms ease`,
          touchAction: 'pan-y',
        }}
        className={`relative z-10 flex items-center gap-2 sm:gap-3 px-2 sm:px-3 py-2.5 ${rowBgClass}`}
      >
        {/* Left Checkbox */}
        <label className="min-h-[44px] min-w-[44px] flex items-center justify-center cursor-pointer shrink-0 -ml-1">
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggleSelect(item.id)}
            aria-label={`Selectează ${item.dimensionsDisplay}`}
            className="sr-only"
          />
          <span
            className={`w-5 h-5 rounded-[3px] border flex items-center justify-center transition-colors ${
              selected
                ? 'bg-slate-900 border-slate-900 text-white'
                : item.used
                ? 'bg-white/80 border-slate-600 text-transparent'
                : 'bg-white border-slate-400 text-transparent hover:border-slate-600'
            }`}
          >
            <Check className="w-3.5 h-3.5" strokeWidth={3} />
          </span>
        </label>

        {/* Center Info */}
        <div className="min-w-0 flex-1 py-0.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 tabular-nums leading-snug break-words">
              {item.dimensionsDisplay}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-slate-600 shrink-0 whitespace-nowrap">
              {item.used ? 'Use · ' : ''}
              {formatTimeOnly(item.scannedAt)}
            </span>
          </div>
          <p className="text-xs sm:text-[13px] font-mono text-slate-700/90 break-all leading-tight mt-0.5">
            {item.rawQr}
          </p>
        </div>

        {/* Right Action Icons (optional 1-tap Send + Delete) */}
        <div className="flex items-center gap-0.5 shrink-0">
          {showSendButton && onSend && (
            <button
              type="button"
              onClick={() => onSend(item)}
              disabled={sending}
              aria-label={`Trimite ${item.dimensionsDisplay} în rețea`}
              title="Trimite acest material"
              className={`min-h-[42px] min-w-[40px] flex items-center justify-center rounded-lg transition-colors cursor-pointer disabled:opacity-60 ${
                item.used
                  ? 'text-slate-800 hover:text-slate-950 hover:bg-white/40'
                  : 'text-[#5D6E79] hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              {sending ? (
                <Loader2 className="w-4 h-4 animate-spin" strokeWidth={2.2} />
              ) : (
                <Send className="w-[18px] h-[18px]" strokeWidth={2} />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => onRequestDelete(item)}
            aria-label={`Șterge ${item.rawQr}`}
            title="Șterge"
            className={`min-h-[42px] min-w-[40px] flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
              item.used
                ? 'text-slate-700 hover:text-[#B0634E] hover:bg-white/40'
                : 'text-slate-400 hover:text-[#B0634E] hover:bg-slate-100'
            }`}
          >
            <Trash2 className="w-5 h-5" strokeWidth={2} />
          </button>
        </div>
      </div>
    </div>
  );
};
