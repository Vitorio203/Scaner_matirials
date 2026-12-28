import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, Flashlight, FlashlightOff, ImagePlus, QrCode, X } from 'lucide-react';

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onScanSuccess: (rawQr: string) => void;
}

interface NativeBarcodeDetector {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
}

function playScanBeep(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1040, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
  } catch {
    // Ignore audio context restriction errors
  }
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  open,
  onClose,
  onScanSuccess,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const detectedLockRef = useRef(false);

  // Keep latest callbacks in refs so camera stream never restarts on parent re-renders
  const onScanSuccessRef = useRef(onScanSuccess);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onScanSuccessRef.current = onScanSuccess;
  }, [onScanSuccess]);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualFallback, setManualFallback] = useState('');
  const [imageError, setImageError] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchSupported(false);
    setTorchOn(false);
  }, []);

  const completeScan = useCallback(
    (code: string) => {
      const cleaned = code.trim();
      if (!cleaned || detectedLockRef.current) return;

      detectedLockRef.current = true;
      stopCamera();
      playScanBeep();
      onScanSuccessRef.current(cleaned);
      onCloseRef.current();
    },
    [stopCamera]
  );

  useEffect(() => {
    if (!open) {
      stopCamera();
      detectedLockRef.current = false;
      setImageError(null);
      return;
    }

    let cancelled = false;
    detectedLockRef.current = false;
    setCameraError(null);

    const DetectorCtor = (
      window as unknown as {
        BarcodeDetector?: new (opts: { formats: string[] }) => NativeBarcodeDetector;
      }
    ).BarcodeDetector;
    let nativeDetector: NativeBarcodeDetector | null = null;
    if (DetectorCtor) {
      try {
        nativeDetector = new DetectorCtor({ formats: ['qr_code'] });
      } catch {
        nativeDetector = null;
      }
    }

    const startCamera = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Camera nu este disponibilă în acest browser.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;

        // Detect torch capability on the active video track
        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
          try {
            const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & {
              torch?: boolean;
            };
            setTorchSupported(Boolean(caps.torch));
          } catch {
            setTorchSupported(false);
          }
        } else {
          setTorchSupported(false);
        }

        const video = videoRef.current;
        if (!video) return;

        video.srcObject = stream;
        await video.play();

        let busy = false;

        const scanFrame = async () => {
          if (cancelled || detectedLockRef.current) return;

          const v = videoRef.current;
          const canvas = canvasRef.current;

          if (
            !busy &&
            v &&
            canvas &&
            v.readyState >= v.HAVE_CURRENT_DATA &&
            v.videoWidth > 0 &&
            v.videoHeight > 0
          ) {
            busy = true;
            try {
              // Try hardware-accelerated BarcodeDetector first when available
              if (nativeDetector) {
                try {
                  const barcodes = await nativeDetector.detect(v);
                  const found = barcodes.find((b) => b.rawValue && b.rawValue.trim());
                  if (found?.rawValue && !cancelled && !detectedLockRef.current) {
                    completeScan(found.rawValue);
                    return;
                  }
                } catch {
                  // Fall through to jsQR
                }
              }

              // Downscale large streams for fast jsQR decoding
              const maxDim = 800;
              const scale = Math.min(1, maxDim / Math.max(v.videoWidth, v.videoHeight));
              const w = Math.max(1, Math.round(v.videoWidth * scale));
              const h = Math.max(1, Math.round(v.videoHeight * scale));
              canvas.width = w;
              canvas.height = h;

              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(v, 0, 0, w, h);
                const imageData = ctx.getImageData(0, 0, w, h);
                const qr = jsQR(imageData.data, imageData.width, imageData.height, {
                  inversionAttempts: 'attemptBoth',
                });
                if (qr && qr.data && !cancelled && !detectedLockRef.current) {
                  completeScan(qr.data);
                  return;
                }
              }
            } finally {
              busy = false;
            }
          }

          if (!cancelled && !detectedLockRef.current) {
            rafRef.current = requestAnimationFrame(scanFrame);
          }
        };

        rafRef.current = requestAnimationFrame(scanFrame);
      } catch {
        if (!cancelled) {
          setCameraError(
            'Nu s-a putut accesa camera. Puteți încărca o imagine cu cod QR sau introduce codul manual.'
          );
        }
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, completeScan, stopCamera]);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImageError(null);

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setImageError('Eroare la procesarea imaginii.');
          return;
        }
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const qr = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'attemptBoth',
        });
        if (qr && qr.data) {
          completeScan(qr.data);
        } else {
          setImageError('Nu a fost detectat niciun cod QR valid în imagine.');
        }
      };
      img.onerror = () => setImageError('Fișierul imagine nu a putut fi citit.');
      if (typeof reader.result === 'string') {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  };

  const handleManualScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualFallback.trim()) return;
    completeScan(manualFallback);
    setManualFallback('');
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // Ignore if device refuses torch constraint
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex flex-col justify-between p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Scanare cod QR"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3 max-w-xl w-full mx-auto">
        <div className="flex items-center gap-2 text-white">
          <QrCode className="w-5 h-5" />
          <h2 className="text-base font-bold">Scanare cod QR</h2>
        </div>

        <div className="flex items-center gap-2">
          {torchSupported && !cameraError && (
            <button
              type="button"
              onClick={toggleTorch}
              aria-label={torchOn ? 'Oprește lanterna' : 'Pornește lanterna'}
              aria-pressed={torchOn}
              title={torchOn ? 'Oprește lanterna' : 'Pornește lanterna'}
              className={`min-h-[44px] min-w-[44px] px-3 flex items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                torchOn
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
            >
              {torchOn ? (
                <FlashlightOff className="w-5 h-5" />
              ) : (
                <Flashlight className="w-5 h-5" />
              )}
              <span className="hidden sm:inline">Lanternă</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Închide scannerul"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-white/15 hover:bg-white/25 text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Camera Viewport */}
      <div className="flex-1 flex flex-col items-center justify-center my-4 max-w-xl w-full mx-auto">
        <div className="relative w-full aspect-square max-h-[380px] rounded-2xl overflow-hidden bg-slate-900 border border-white/15 flex items-center justify-center">
          {!cameraError ? (
            <>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              {/* Scan Target Reticle */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-56 h-56 sm:w-64 sm:h-64 border-2 border-white/85 rounded-2xl shadow-[0_0_0_9999px_rgba(2,6,23,0.45)]" />
              </div>
              <div className="pointer-events-none absolute bottom-3 inset-x-3 text-center">
                <span className="inline-block px-3 py-1 rounded-md bg-slate-950/75 text-white text-xs font-medium">
                  Îndreptați camera către codul QR — scanare automată
                </span>
              </div>
            </>
          ) : (
            <div className="p-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-xl bg-white/10 text-white/80 flex items-center justify-center mx-auto">
                <Camera className="w-6 h-6" />
              </div>
              <p className="text-sm text-slate-200 leading-relaxed">{cameraError}</p>
            </div>
          )}
          <canvas ref={canvasRef} className="hidden" />
        </div>

        {imageError && (
          <div className="mt-3 w-full px-3 py-2 rounded-lg bg-[#B0634E] text-white text-xs text-center">
            {imageError}
          </div>
        )}
      </div>

      {/* Bottom Controls inside Scanner */}
      <div className="max-w-xl w-full mx-auto space-y-2.5">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleImageUpload}
          className="hidden"
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="w-full min-h-[44px] px-4 rounded-xl bg-white/15 hover:bg-white/25 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
        >
          <ImagePlus className="w-4 h-4" />
          <span>Scanează din fotografie</span>
        </button>

        <form onSubmit={handleManualScanSubmit} className="flex items-center gap-2">
          <input
            type="text"
            value={manualFallback}
            onChange={(e) => setManualFallback(e.target.value)}
            placeholder="MDF_ST-01_Alb_mat/1606/398"
            className="flex-1 h-11 px-3 rounded-xl bg-white text-slate-900 text-sm font-mono placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!manualFallback.trim()}
            className="h-11 px-4 rounded-xl bg-[#5D6E79] hover:bg-[#4F5F69] disabled:opacity-40 text-white text-sm font-semibold cursor-pointer whitespace-nowrap"
          >
            Adaugă
          </button>
        </form>
      </div>
    </div>
  );
};
