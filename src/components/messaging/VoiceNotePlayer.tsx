import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

const SPEEDS = [1, 1.5, 2] as const;
type Speed = (typeof SPEEDS)[number];
const SPEED_STORAGE_KEY = 'bceco.voicePlaybackRate';

function readStoredSpeed(): Speed {
  try {
    const raw = Number(localStorage.getItem(SPEED_STORAGE_KEY));
    if (raw === 1 || raw === 1.5 || raw === 2) return raw;
  } catch {
    /* ignore */
  }
  return 1;
}

function formatMs(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface Props {
  url: string;
  token: string | null;
  durationMs?: number | null;
  mine?: boolean;
  fileName?: string;
}

export const VoiceNotePlayer: React.FC<Props> = ({
  url,
  token,
  durationMs,
  mine,
  fileName = 'Note vocale',
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(durationMs ? durationMs / 1000 : 0);
  const [error, setError] = useState<string | null>(null);
  const [speed, setSpeed] = useState<Speed>(() => readStoredSpeed());

  useEffect(() => {
    let cancelled = false;
    let created: string | null = null;
    void (async () => {
      try {
        if (url.startsWith('data:') || url.startsWith('blob:')) {
          setObjectUrl(url);
          return;
        }
        if (!token) return;
        const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
        if (!res.ok) throw new Error('Lecture audio impossible.');
        const blob = await res.blob();
        if (cancelled) return;
        created = URL.createObjectURL(blob);
        setObjectUrl(created);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Audio indisponible.');
      }
    })();
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [url, token]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = speed;
  }, [speed, objectUrl]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onTime = () => {
      setProgress(audio.currentTime);
      if (audio.duration && Number.isFinite(audio.duration)) setDuration(audio.duration);
    };
    const onEnded = () => setPlaying(false);
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('loadedmetadata', onTime);
    return () => {
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('loadedmetadata', onTime);
    };
  }, [objectUrl]);

  const cycleSpeed = () => {
    const idx = SPEEDS.indexOf(speed);
    const next = SPEEDS[(idx + 1) % SPEEDS.length]!;
    setSpeed(next);
    try {
      localStorage.setItem(SPEED_STORAGE_KEY, String(next));
    } catch {
      /* ignore */
    }
    const audio = audioRef.current;
    if (audio) audio.playbackRate = next;
  };

  const toggle = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
      return;
    }
    try {
      audio.playbackRate = speed;
      await audio.play();
      setPlaying(true);
    } catch {
      setError('Lecture impossible sur cet appareil.');
    }
  };

  const pct = duration > 0 ? Math.min(100, (progress / duration) * 100) : 0;
  const speedLabel = speed === 1 ? '1×' : speed === 1.5 ? '1,5×' : '2×';

  return (
    <div className="flex items-center gap-2 min-w-[200px] max-w-full">
      <button
        type="button"
        className={`shrink-0 w-10 h-10 rounded-full inline-flex items-center justify-center ${
          mine ? 'bg-white/15 text-white' : 'bg-app-muted text-app-primary'
        }`}
        aria-label={playing ? `Pause ${fileName}` : `Lecture ${fileName}`}
        onClick={() => void toggle()}
        disabled={!objectUrl}
      >
        {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
      </button>
      <div className="flex-1 min-w-0 space-y-1">
        <div
          className={`h-1.5 rounded-full overflow-hidden ${mine ? 'bg-white/25' : 'bg-app-border'}`}
          role="progressbar"
          aria-valuenow={Math.round(pct)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className={`h-full rounded-full ${mine ? 'bg-white' : 'bg-[var(--brand-primary)]'}`}
            style={{ width: `${pct}%` }}
          />
        </div>
        <p className={`text-[10px] tabular-nums ${mine ? 'text-blue-100' : 'text-app-muted-fg'}`}>
          {formatMs(progress * 1000)} / {formatMs((duration || 0) * 1000)}
        </p>
        {error ? <p className="text-[10px] text-amber-200">{error}</p> : null}
      </div>
      <button
        type="button"
        className={`shrink-0 min-h-[32px] min-w-[40px] px-1.5 rounded-md text-[11px] font-semibold tabular-nums border ${
          mine
            ? 'border-white/30 text-white bg-white/10 hover:bg-white/20'
            : 'border-app-border text-app-primary bg-app-muted hover:bg-app-card'
        }`}
        aria-label={`Vitesse de lecture ${speedLabel}. Appuyer pour changer.`}
        title="Changer la vitesse de lecture"
        onClick={cycleSpeed}
      >
        {speedLabel}
      </button>
      {objectUrl ? (
        <audio ref={audioRef} src={objectUrl} preload="metadata" className="hidden" />
      ) : null}
    </div>
  );
};
