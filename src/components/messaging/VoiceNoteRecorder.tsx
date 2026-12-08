import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Trash2, RotateCcw, Send } from 'lucide-react';

export type VoiceDraft = {
  dataUrl: string;
  mimeType: string;
  fileName: string;
  durationMs: number;
  sizeBytes: number;
};

interface Props {
  disabled?: boolean;
  onRecordingChange?: (active: boolean) => void;
  onSend: (draft: VoiceDraft) => Promise<void>;
}

function pickMimeType(): string {
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ];
  if (typeof MediaRecorder === 'undefined') return '';
  return candidates.find((t) => MediaRecorder.isTypeSupported(t)) || '';
}

function formatMs(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Lecture audio impossible.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Explicit mic permission + MediaRecorder with preview before send.
 * Never auto-sends on stop.
 */
export const VoiceNoteRecorder: React.FC<Props> = ({ disabled, onRecordingChange, onSend }) => {
  const [phase, setPhase] = useState<'idle' | 'recording' | 'preview'>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [level, setLevel] = useState(0);
  const [draft, setDraft] = useState<VoiceDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const startedAtRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const cleanupStream = (opts?: { notifyIdle?: boolean }) => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    void audioCtxRef.current?.close().catch(() => undefined);
    audioCtxRef.current = null;
    analyserRef.current = null;
    mediaRecorderRef.current = null;
    if (opts?.notifyIdle) onRecordingChange?.(false);
  };

  useEffect(() => {
    return () => {
      cleanupStream();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startMeter = (stream: MediaStream) => {
    try {
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyserRef.current = analyser;
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) sum += data[i]!;
        setLevel(Math.min(1, sum / (data.length * 180)));
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      /* meter optional */
    }
  };

  const startRecording = async () => {
    setError(null);
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError('Enregistrement audio non supporté sur cet appareil.');
      return;
    }
    const mimeType = pickMimeType();
    if (!mimeType) {
      setError('Aucun format audio compatible trouvé.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        void (async () => {
          const blob = new Blob(chunksRef.current, { type: mimeType.split(';')[0] });
          cleanupStream({ notifyIdle: false });
          if (blob.size === 0) {
            setError('Enregistrement vide.');
            setPhase('idle');
            onRecordingChange?.(false);
            return;
          }
          if (blob.size > 5 * 1024 * 1024) {
            setError('Note vocale trop volumineuse (max 5 Mo).');
            setPhase('idle');
            onRecordingChange?.(false);
            return;
          }
          const dataUrl = await blobToDataUrl(blob);
          const duration = Date.now() - startedAtRef.current;
          const url = URL.createObjectURL(blob);
          if (previewUrl) URL.revokeObjectURL(previewUrl);
          setPreviewUrl(url);
          setDraft({
            dataUrl,
            mimeType: blob.type || mimeType.split(';')[0]!,
            fileName: `note-vocale-${Date.now()}.${blob.type.includes('mp4') ? 'm4a' : 'webm'}`,
            durationMs: duration,
            sizeBytes: blob.size,
          });
          setPhase('preview');
          onRecordingChange?.(true);
        })();
      };
      startedAtRef.current = Date.now();
      setElapsedMs(0);
      timerRef.current = window.setInterval(() => {
        setElapsedMs(Date.now() - startedAtRef.current);
      }, 200);
      startMeter(stream);
      recorder.start(250);
      setPhase('recording');
      onRecordingChange?.(true);
    } catch (err) {
      cleanupStream({ notifyIdle: true });
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setError(
          'Microphone bloqué. Autorisez le micro pour ce site dans le navigateur, puis réessayez.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setError('Aucun microphone détecté sur cet appareil.');
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        setError('Microphone occupé par une autre application. Fermez-la puis réessayez.');
      } else if (!window.isSecureContext) {
        setError('Le microphone nécessite HTTPS ou localhost.');
      } else {
        setError('Autorisation microphone refusée ou indisponible.');
      }
      setPhase('idle');
    }
  };

  const stopRecording = () => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') rec.stop();
  };

  const cancelAll = () => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.onstop = () => cleanupStream({ notifyIdle: true });
      rec.stop();
    } else {
      cleanupStream({ notifyIdle: true });
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setDraft(null);
    setPhase('idle');
    setElapsedMs(0);
    setLevel(0);
    onRecordingChange?.(false);
  };

  const send = async () => {
    if (!draft) return;
    setSending(true);
    setError(null);
    try {
      await onSend(draft);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      setDraft(null);
      setPhase('idle');
      onRecordingChange?.(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Envoi impossible.');
    } finally {
      setSending(false);
    }
  };

  if (phase === 'recording') {
    return (
      <div className="flex items-center gap-2 w-full rounded-md border border-rose-500/40 bg-rose-500/10 px-2 py-2">
        <span className="relative flex h-2.5 w-2.5">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-70" />
          <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
        </span>
        <div className="flex-1 min-w-0">
          <div className="flex gap-0.5 items-end h-6">
            {Array.from({ length: 16 }).map((_, i) => (
              <span
                key={i}
                className="w-1 rounded-sm bg-rose-500/80"
                style={{
                  height: `${Math.max(15, level * 100 * (0.4 + ((i * 17) % 10) / 10))}%`,
                }}
              />
            ))}
          </div>
          <p className="text-[10px] tabular-nums text-rose-700 dark:text-rose-300 mt-0.5">
            Enregistrement… {formatMs(elapsedMs)}
          </p>
        </div>
        <button
          type="button"
          className="ui-btn-secondary !min-h-[40px] !min-w-[40px] !px-0 justify-center"
          aria-label="Arrêter l’enregistrement"
          onClick={stopRecording}
        >
          <Square className="w-3.5 h-3.5 fill-current" />
        </button>
        <button
          type="button"
          className="ui-btn-secondary !min-h-[40px] !min-w-[40px] !px-0 justify-center"
          aria-label="Annuler l’enregistrement"
          onClick={cancelAll}
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  if (phase === 'preview' && draft) {
    return (
      <div className="w-full space-y-2 rounded-md border border-app-border bg-app-muted/50 p-2">
        {previewUrl ? (
          <audio controls src={previewUrl} preload="metadata" className="w-full h-10" />
        ) : null}
        <div className="flex items-center justify-between gap-2">
          <p className="text-[11px] text-app-muted-fg tabular-nums">
            Aperçu · {formatMs(draft.durationMs)} · {(draft.sizeBytes / 1024).toFixed(0)} Ko
          </p>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="ui-btn-secondary text-xs !min-h-[36px]"
              onClick={cancelAll}
              aria-label="Supprimer la note vocale"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              className="ui-btn-secondary text-xs !min-h-[36px]"
              onClick={() => {
                cancelAll();
                void startRecording();
              }}
              aria-label="Réenregistrer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              className="ui-btn-primary text-xs !min-h-[36px] inline-flex items-center gap-1"
              disabled={sending}
              onClick={() => void send()}
            >
              <Send className="w-3.5 h-3.5" />
              Envoyer
            </button>
          </div>
        </div>
        {error ? (
          <p className="text-xs text-app-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="shrink-0 relative">
      <button
        type="button"
        className="ui-btn-secondary !min-h-[44px] !min-w-[44px] !px-0 justify-center"
        aria-label="Enregistrer une note vocale"
        disabled={disabled}
        title={error || 'Enregistrer une note vocale'}
        onClick={() => void startRecording()}
      >
        <Mic className="w-4 h-4" />
      </button>
      {error ? (
        <p className="absolute left-0 bottom-full mb-1 w-56 text-[10px] text-app-error bg-app-card border border-app-border rounded px-2 py-1 shadow-sm z-10" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
};
