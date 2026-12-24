import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { FastForward, Volume2, VolumeX, X } from 'lucide-react';
import { useWakeLock } from '../hooks/useWakeLock';
import { playCountdownBeep, playStartGoBeep } from '../lib/audio';
import { triggerHaptic } from '../lib/time';
import { EchoLogo } from './EchoLogo';

interface CountdownScreenProps {
  teamName: string;
  members: string[];
  durationSeconds?: number;
  onComplete: () => void;
  onCancel: () => void;
}

const RING_RADIUS = 122;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function CountdownScreen({
  teamName,
  members,
  durationSeconds = 10,
  onComplete,
  onCancel,
}: CountdownScreenProps) {
  useWakeLock(true);

  const [displaySeconds, setDisplaySeconds] = useState<number>(durationSeconds);
  const [muted, setMuted] = useState(false);
  const [goPhase, setGoPhase] = useState(false);

  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const completedRef = useRef(false);
  const lastSecondRef = useRef<number>(durationSeconds);
  const lastBeepSecondRef = useRef<number>(durationSeconds + 1);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const totalMs = durationSeconds * 1000;
    const endAt = Date.now() + totalMs;

    const interval = window.setInterval(() => {
      const left = Math.max(0, endAt - Date.now());
      const sec = Math.ceil(left / 1000);

      if (sec !== lastSecondRef.current && sec >= 1) {
        lastSecondRef.current = sec;
        setDisplaySeconds(sec);
      }

      if (sec <= 3 && sec >= 1 && sec < lastBeepSecondRef.current) {
        lastBeepSecondRef.current = sec;
        triggerHaptic(25);
        if (!mutedRef.current) playCountdownBeep();
      }

      if (left === 0 && !completedRef.current) {
        completedRef.current = true;
        window.clearInterval(interval);
        setGoPhase(true);
        triggerHaptic([60, 40, 90]);
        if (!mutedRef.current) playStartGoBeep();
        window.setTimeout(() => {
          onCompleteRef.current();
        }, 420);
      }
    }, 80);

    return () => window.clearInterval(interval);
  }, [durationSeconds]);

  const isFinalThree = !goPhase && displaySeconds <= 3 && displaySeconds >= 1;

  const ringStyle = {
    '--ring-circumference': `${RING_CIRCUMFERENCE}`,
    '--countdown-duration': `${durationSeconds}s`,
  } as CSSProperties;

  const handleSkip = () => {
    if (completedRef.current) return;
    completedRef.current = true;
    triggerHaptic([40, 40, 60]);
    if (!mutedRef.current) playStartGoBeep();
    onCompleteRef.current();
  };

  return (
    <div className="echo-christmas-bg animate-plate-enter pt-safe flex min-h-dvh flex-col justify-between px-4 pb-6 text-[#FFF4DB]">
      <header className="mx-auto flex w-full max-w-md items-center justify-between gap-3 pt-2">
        <div className="flex min-w-0 items-center gap-3">
          <EchoLogo size="sm" />
          <div className="min-w-0">
            <p className="truncate font-display text-2xl leading-none font-extrabold text-white">
              {teamName}
            </p>
            <p className="truncate text-xs font-semibold text-[#FFD130]">
              {members.join(' · ')}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setMuted((m) => !m)}
          aria-label={muted ? 'Ativar som da contagem' : 'Silenciar contagem'}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#092D26]/80 text-[#FFF4DB]"
        >
          {muted ? (
            <VolumeX className="h-5 w-5 text-[#A8B8B2]" aria-hidden="true" />
          ) : (
            <Volume2 className="h-5 w-5 text-[#FFD130]" aria-hidden="true" />
          )}
        </button>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-col items-center justify-center py-6 text-center">
        <p className="text-xs font-extrabold tracking-[0.22em] text-[#FFD130]">
          {goPhase ? 'VALENDO!' : 'PREPARE-SE PARA A LARGADA'}
        </p>

        <div className="relative mt-6 flex h-72 w-72 items-center justify-center sm:h-80 sm:w-80">
          <svg
            viewBox="0 0 280 280"
            className="h-full w-full -rotate-90"
            aria-hidden="true"
            style={ringStyle}
          >
            <circle
              cx="140"
              cy="140"
              r={RING_RADIUS}
              fill="rgba(9, 45, 38, 0.72)"
              stroke="rgba(255,255,255,0.12)"
              strokeWidth="12"
            />
            <circle
              cx="140"
              cy="140"
              r={RING_RADIUS}
              fill="none"
              stroke={goPhase ? '#34D399' : isFinalThree ? '#FFE169' : '#FFD130'}
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={goPhase ? 0 : undefined}
              className={`transition-[stroke] duration-150 ${
                goPhase ? '' : 'animate-countdown-ring'
              }`}
            />
          </svg>

          <div
            className="absolute inset-0 flex flex-col items-center justify-center"
            aria-live="assertive"
          >
            <span
              key={goPhase ? 'go' : displaySeconds}
              className={`font-display leading-none font-extrabold tabular-nums ${
                goPhase
                  ? 'animate-go-burst text-8xl text-emerald-400 sm:text-9xl'
                  : isFinalThree
                    ? 'animate-countdown-tick text-[9.5rem] text-[#FFE169]'
                    : 'animate-countdown-tick text-[9.5rem] text-[#FFD130]'
              }`}
            >
              {goPhase ? 'GO!' : displaySeconds}
            </span>
            {!goPhase ? (
              <span className="mt-1 text-xs font-bold text-[#A8B8B2]">segundos</span>
            ) : null}
          </div>
        </div>

        <p className="mt-6 max-w-xs text-sm font-medium text-[#A8B8B2]">
          {goPhase
            ? 'Cronômetro oficial iniciado!'
            : 'O cronômetro geral começa automaticamente quando a contagem zerar.'}
        </p>
      </main>

      <footer className="pb-safe mx-auto grid w-full max-w-md grid-cols-2 gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="flex h-14 items-center justify-center gap-2 rounded-2xl border border-white/15 bg-black/35 px-4 text-sm font-bold text-[#FFF4DB]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
          <span>Cancelar</span>
        </button>

        <button
          type="button"
          onClick={handleSkip}
          className="flex h-14 items-center justify-center gap-2 rounded-2xl border border-[#FFD130]/50 bg-[#FFD130]/15 px-4 text-sm font-extrabold text-[#FFD130]"
        >
          <FastForward className="h-4 w-4" aria-hidden="true" />
          <span>Iniciar agora</span>
        </button>
      </footer>
    </div>
  );
}
