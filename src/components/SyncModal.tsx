import React, { useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  CloudOff,
  Link2,
  LogIn,
  LogOut,
  RefreshCw,
  Shuffle,
  Unlink,
  X,
} from 'lucide-react';
import {
  SyncConfig,
  SyncConnectionState,
  SyncPeerInfo,
} from '../types/material';
import {
  buildPairingLink,
  generateRoomCode,
  sanitizeRoomCode,
} from '../utils/syncClient';
import { formatDateTimeRo } from '../utils/qrParser';

interface SyncUserSummary {
  uid: string;
  email: string | null;
  displayName: string | null;
}

interface SyncModalProps {
  open: boolean;
  config: SyncConfig;
  authUser: SyncUserSummary | null;
  authBusy: boolean;
  connectionState: SyncConnectionState;
  peers: SyncPeerInfo[];
  syncing: boolean;
  onClose: () => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onConnectAndSync: (nextConfig: SyncConfig) => Promise<void>;
  onFullSyncNow: () => Promise<void>;
  onUpdateConfig: (partial: Partial<SyncConfig>) => void;
  onDisconnect: () => void;
}

export const SyncModal: React.FC<SyncModalProps> = ({
  open,
  config,
  authUser,
  authBusy,
  connectionState,
  peers,
  syncing,
  onClose,
  onSignIn,
  onSignOut,
  onConnectAndSync,
  onFullSyncNow,
  onUpdateConfig,
  onDisconnect,
}) => {
  const [roomInput, setRoomInput] = useState(config.roomId);
  const [deviceInput, setDeviceInput] = useState(config.deviceName);
  const [copiedLink, setCopiedLink] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setRoomInput(config.roomId || '');
    setDeviceInput(config.deviceName || '');
    setErrorMsg(null);
    setCopiedLink(false);
  }, [open, config.roomId, config.deviceName]);

  if (!open) return null;

  const formatFriendlyError = (err: unknown, fallback: string): string => {
    if (!(err instanceof Error)) return fallback;
    if (err.message.includes('popup-closed-by-user')) {
      return 'Fereastra de autentificare a fost închisă.';
    }
    if (err.message.includes('unauthorized-domain')) {
      return 'Domeniul nu este încă adăugat în Firebase Authorized Domains.';
    }
    if (err.message.includes('permission-denied') || err.message.includes('Missing or insufficient permissions')) {
      return 'Acces refuzat de regulile bazei de date. Verificați contul Google.';
    }
    if (err.message.startsWith('{')) {
      try {
        const parsed = JSON.parse(err.message) as { error?: string };
        if (parsed.error) return parsed.error;
      } catch {
        // ignore JSON parse error
      }
    }
    return err.message || fallback;
  };

  const handleSubmitConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!authUser) {
      setErrorMsg('Mai întâi conectați-vă cu contul Google.');
      return;
    }

    const cleanedRoom = sanitizeRoomCode(roomInput);
    if (cleanedRoom.length < 3) {
      setErrorMsg('Introduceți un cod de cameră de cel puțin 3 caractere (ex: MOBIL7).');
      return;
    }

    const nextConfig: SyncConfig = {
      ...config,
      roomId: cleanedRoom,
      deviceName: deviceInput.trim() || config.deviceName,
      serverUrl: '',
      paired: true,
    };

    try {
      await onConnectAndSync(nextConfig);
    } catch (err) {
      setErrorMsg(formatFriendlyError(err, 'Nu s-a putut conecta la sincronizare.'));
    }
  };

  const handleCopyPairingLink = async () => {
    const cleanedRoom = sanitizeRoomCode(roomInput || config.roomId);
    if (cleanedRoom.length < 3) return;
    const link = buildPairingLink({
      ...config,
      roomId: cleanedRoom,
      serverUrl: '',
    });
    try {
      await navigator.clipboard.writeText(link);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setErrorMsg(`Link: ${link}`);
    }
  };

  const isConnected = connectionState === 'connected' && Boolean(authUser);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-[2px] p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sync-modal-title"
    >
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                isConnected
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              {isConnected ? (
                <Cloud className="w-5 h-5" />
              ) : (
                <CloudOff className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2 id="sync-modal-title" className="text-base font-bold text-slate-900">
                Sincronizare dispozitive
              </h2>
              <p className="text-xs text-slate-500">
                {!authUser
                  ? 'Autentificați-vă cu Google'
                  : connectionState === 'connected'
                  ? `Conectat · ${peers.length} ${peers.length === 1 ? 'membru' : 'membri'}`
                  : connectionState === 'connecting'
                  ? 'Se conectează…'
                  : config.paired
                  ? 'Asociat (deconectat)'
                  : 'Gata de conectare'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Închide"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Google Account Section */}
        {!authUser ? (
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 space-y-3">
            <p className="text-xs text-slate-600 leading-relaxed">
              Sincronizarea între telefoane și PC folosește aceeași cameră comună în cloud.
              Conectați-vă cu Google pentru a proteja datele atelierului.
            </p>
            <button
              type="button"
              disabled={authBusy}
              onClick={() => {
                setErrorMsg(null);
                onSignIn().catch((err) => {
                  setErrorMsg(formatFriendlyError(err, 'Autentificarea Google a eșuat.'));
                });
              }}
              className="min-h-[44px] w-full px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <LogIn className="w-4 h-4" />
              <span>{authBusy ? 'Se deschide Google…' : 'Conectează-te cu Google'}</span>
            </button>
          </div>
        ) : (
          <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 truncate">
                {authUser.displayName || 'Cont Google'}
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                {authUser.email}
              </div>
            </div>
            <button
              type="button"
              disabled={authBusy}
              onClick={() => {
                setErrorMsg(null);
                onSignOut().catch((err) => {
                  setErrorMsg(formatFriendlyError(err, 'Deconectarea a eșuat.'));
                });
              }}
              className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-medium text-slate-700 flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Ieșire</span>
            </button>
          </div>
        )}

        {/* Active Room Members */}
        {authUser && config.paired && peers.length > 0 && (
          <div className="rounded-xl bg-emerald-50/60 border border-emerald-200/80 px-3 py-2.5 space-y-1">
            <div className="text-[11px] font-semibold text-emerald-900">
              Dispozitive în camera {config.roomId}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-emerald-950">
              {peers.map((peer) => (
                <span key={peer.clientId} className="font-medium">
                  {peer.deviceName}
                  {peer.clientId === authUser.uid ? ' (acesta)' : ''}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Room Form */}
        <form onSubmit={handleSubmitConnect} className="space-y-3">
          <div>
            <label htmlFor="sync-room-input" className="block text-xs font-semibold text-slate-700 mb-1">
              Cod cameră (același pe toate telefoanele și PC)
            </label>
            <div className="flex items-center gap-2">
              <input
                id="sync-room-input"
                type="text"
                value={roomInput}
                onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
                placeholder="ATELIER-7X4K"
                autoComplete="off"
                className="flex-1 h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono uppercase text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/20 focus:border-slate-900"
              />
              <button
                type="button"
                onClick={() => setRoomInput(generateRoomCode())}
                title="Generează cod"
                aria-label="Generează cod aleatoriu"
                className="h-11 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Shuffle className="w-4 h-4" />
                <span>Nou</span>
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="sync-device-input" className="block text-xs font-semibold text-slate-700 mb-1">
              Nume dispozitiv
            </label>
            <input
              id="sync-device-input"
              type="text"
              value={deviceInput}
              onChange={(e) => setDeviceInput(e.target.value)}
              placeholder="Telefon Atelier"
              className="w-full h-11 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900/20 focus:border-slate-900"
            />
          </div>

          {/* Auto-sync toggle */}
          <label className="flex items-center justify-between gap-3 py-1.5 cursor-pointer select-none">
            <span className="text-sm font-medium text-slate-800">
              Recepție automată în timp real
            </span>
            <input
              type="checkbox"
              checked={config.autoSync}
              onChange={(e) => onUpdateConfig({ autoSync: e.target.checked })}
              className="sr-only"
            />
            <span
              className={`w-11 h-6 rounded-full transition-colors p-0.5 flex items-center ${
                config.autoSync ? 'bg-[#5D6E79] justify-end' : 'bg-slate-300 justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-sm" />
            </span>
          </label>

          {errorMsg && (
            <div className="rounded-lg bg-[#B0634E]/10 border border-[#B0634E]/30 px-3 py-2 text-xs text-[#8B4A38] font-medium break-words">
              {errorMsg}
            </div>
          )}

          {config.lastSyncedAt && (
            <p className="text-xs text-slate-500 tabular-nums">
              Ultima sincronizare: {formatDateTimeRo(config.lastSyncedAt)}
            </p>
          )}

          {/* Primary Actions */}
          <div className="flex flex-col gap-2 pt-1">
            <button
              type="submit"
              disabled={syncing || !authUser}
              className="min-h-[44px] w-full px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 disabled:text-slate-500 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
              <span>
                {syncing
                  ? 'Se sincronizează…'
                  : config.paired
                  ? 'Salvează și sincronizează'
                  : 'Conectează și sincronizează'}
              </span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleCopyPairingLink}
                disabled={sanitizeRoomCode(roomInput || config.roomId).length < 3}
                className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-600" />
                    <span>Copiat</span>
                  </>
                ) : (
                  <>
                    <Link2 className="w-4 h-4" />
                    <span>Copiază link</span>
                  </>
                )}
              </button>

              {config.paired && authUser ? (
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg(null);
                    onFullSyncNow().catch((err) => {
                      setErrorMsg(formatFriendlyError(err, 'Eroare la sincronizare.'));
                    });
                  }}
                  disabled={syncing}
                  className="min-h-[44px] px-3 rounded-xl bg-[#5D6E79] hover:bg-[#4F5F69] disabled:opacity-50 text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                  <span>Sincronizează acum</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Închide
                </button>
              )}
            </div>

            {config.paired && (
              <button
                type="button"
                onClick={() => {
                  onDisconnect();
                  setErrorMsg(null);
                }}
                className="min-h-[40px] w-full px-3 rounded-xl text-xs font-semibold text-[#B0634E] hover:bg-[#B0634E]/10 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Unlink className="w-3.5 h-3.5" />
                <span>Deconectează camera</span>
              </button>
            )}
          </div>
        </form>

        {/* Short Help Note */}
        <p className="text-[11px] text-slate-500 leading-relaxed pt-1 border-t border-slate-100">
          După prima sincronizare, pe fiecare rând apare butonul de trimitere rapidă
          (1 apăsare) pentru a trimite doar acel material către celelalte dispozitive.
        </p>
      </div>
    </div>
  );
};
