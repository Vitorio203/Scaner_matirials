import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { DeleteModalState } from '../types/material';

interface ConfirmDialogProps {
  state: DeleteModalState;
  onCancel: () => void;
  onConfirmSingleKeepGroup: (itemId: string) => void;
  onConfirmSingleDeleteGroup: (itemId: string, groupId: string) => void;
  onConfirmGroupDelete: (groupId: string) => void;
  onConfirmBulkDelete: (itemIds: string[], deleteEmptiedGroups: boolean) => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  state,
  onCancel,
  onConfirmSingleKeepGroup,
  onConfirmSingleDeleteGroup,
  onConfirmGroupDelete,
  onConfirmBulkDelete,
}) => {
  if (state.type === 'none') {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#B0634E]/15 text-[#B0634E] flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            {state.type === 'single-item' && !state.isLastInGroup && (
              <>
                <h2 id="confirm-dialog-title" className="text-base font-bold text-slate-900">
                  Ștergeți acest rând?
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Urmează să fie șters materialul:
                </p>
                <div className="mt-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-sm font-bold text-slate-900 tabular-nums">
                    {state.item.dimensionsDisplay}
                  </div>
                  <div className="text-xs font-mono text-slate-600 break-all mt-0.5">
                    {state.item.rawQr}
                  </div>
                </div>
              </>
            )}

            {state.type === 'single-item' && state.isLastInGroup && (
              <>
                <h2 id="confirm-dialog-title" className="text-base font-bold text-slate-900">
                  Ultimul rând din grupul „{state.groupName}”
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Acesta este ultimul rând din grup. Alegeți dacă păstrați grupul gol sau îl ștergeți complet:
                </p>
                <div className="mt-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-sm font-bold text-slate-900 tabular-nums">
                    {state.item.dimensionsDisplay}
                  </div>
                  <div className="text-xs font-mono text-slate-600 break-all mt-0.5">
                    {state.item.rawQr}
                  </div>
                </div>
              </>
            )}

            {state.type === 'group' && (
              <>
                <h2 id="confirm-dialog-title" className="text-base font-bold text-slate-900">
                  Ștergeți grupul „{state.group.name}”?
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  {state.itemCount === 0
                    ? `Grupul gol „${state.group.name}” (${state.group.dateKey}) va fi șters definitiv.`
                    : `Vor fi șterse grupul „${state.group.name}” (${state.group.dateKey}) și toate cele ${state.itemCount} ${
                        state.itemCount === 1 ? 'rând' : 'rânduri'
                      } din el.`}
                </p>
              </>
            )}

            {state.type === 'bulk' && (
              <>
                <h2 id="confirm-dialog-title" className="text-base font-bold text-slate-900">
                  {state.isUsedCleanup
                    ? `Ștergeți ${state.itemIds.length} ${
                        state.itemIds.length === 1 ? 'rând marcat ca Use' : 'rânduri marcate ca Use'
                      }?`
                    : `Ștergeți ${state.itemIds.length} ${
                        state.itemIds.length === 1 ? 'rând selectat' : 'rânduri selectate'
                      }?`}
                </h2>
                {state.emptiedGroups.length > 0 ? (
                  <p className="text-sm text-slate-600 mt-1">
                    După ștergere, {state.emptiedGroups.length === 1 ? 'grupul' : 'grupurile'}{' '}
                    <span className="font-semibold text-slate-800">
                      {state.emptiedGroups.map((g) => g.name).join(', ')}
                    </span>{' '}
                    {state.emptiedGroups.length === 1 ? 'va rămâne gol' : 'vor rămâne goale'}. Ce doriți să faceți?
                  </p>
                ) : (
                  <p className="text-sm text-slate-600 mt-1">
                    Vor fi șterse {state.itemIds.length}{' '}
                    {state.itemIds.length === 1
                      ? state.isUsedCleanup
                        ? 'înregistrare marcată ca Use'
                        : 'înregistrare selectată'
                      : state.isUsedCleanup
                      ? 'înregistrări marcate ca Use'
                      : 'înregistrări selectate'}
                    . Puteți anula timp de 5 secunde.
                  </p>
                )}
              </>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-col gap-2 pt-1">
          {state.type === 'single-item' && !state.isLastInGroup && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onCancel}
                className="min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 cursor-pointer"
              >
                Anulează
              </button>
              <button
                type="button"
                onClick={() => onConfirmSingleKeepGroup(state.item.id)}
                className="min-h-[44px] px-4 rounded-lg bg-[#B0634E] hover:bg-[#9D5541] text-sm font-semibold text-white cursor-pointer"
              >
                Șterge
              </button>
            </div>
          )}

          {state.type === 'single-item' && state.isLastInGroup && (
            <>
              <button
                type="button"
                onClick={() => onConfirmSingleKeepGroup(state.item.id)}
                className="min-h-[44px] w-full px-4 rounded-lg bg-[#5D6E79] hover:bg-[#4F5F69] text-sm font-semibold text-white cursor-pointer text-center"
              >
                Șterge doar rândul (păstrează grupul gol)
              </button>
              <button
                type="button"
                onClick={() => onConfirmSingleDeleteGroup(state.item.id, state.item.groupId)}
                className="min-h-[44px] w-full px-4 rounded-lg bg-[#B0634E] hover:bg-[#9D5541] text-sm font-semibold text-white cursor-pointer text-center"
              >
                Șterge rândul și grupul
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="min-h-[44px] w-full px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 cursor-pointer"
              >
                Anulează
              </button>
            </>
          )}

          {state.type === 'group' && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onCancel}
                className="min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 cursor-pointer"
              >
                Anulează
              </button>
              <button
                type="button"
                onClick={() => onConfirmGroupDelete(state.group.id)}
                className="min-h-[44px] px-4 rounded-lg bg-[#B0634E] hover:bg-[#9D5541] text-sm font-semibold text-white cursor-pointer"
              >
                Șterge grupul
              </button>
            </div>
          )}

          {state.type === 'bulk' && state.emptiedGroups.length === 0 && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onCancel}
                className="min-h-[44px] px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 cursor-pointer"
              >
                Anulează
              </button>
              <button
                type="button"
                onClick={() => onConfirmBulkDelete(state.itemIds, false)}
                className="min-h-[44px] px-4 rounded-lg bg-[#B0634E] hover:bg-[#9D5541] text-sm font-semibold text-white cursor-pointer"
              >
                Șterge ({state.itemIds.length})
              </button>
            </div>
          )}

          {state.type === 'bulk' && state.emptiedGroups.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => onConfirmBulkDelete(state.itemIds, false)}
                className="min-h-[44px] w-full px-4 rounded-lg bg-[#5D6E79] hover:bg-[#4F5F69] text-sm font-semibold text-white cursor-pointer"
              >
                Șterge rândurile (păstrează grupurile goale)
              </button>
              <button
                type="button"
                onClick={() => onConfirmBulkDelete(state.itemIds, true)}
                className="min-h-[44px] w-full px-4 rounded-lg bg-[#B0634E] hover:bg-[#9D5541] text-sm font-semibold text-white cursor-pointer"
              >
                Șterge rândurile și grupurile goale
              </button>
              <button
                type="button"
                onClick={onCancel}
                className="min-h-[44px] w-full px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 cursor-pointer"
              >
                Anulează
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
