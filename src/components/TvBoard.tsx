import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  CheckCircle2,
  Clock,
  FastForward,
  Gift,
  Maximize2,
  Minimize2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  Trophy,
  X,
} from 'lucide-react';
import { useRealtimeState } from '../hooks/useRealtimeState';
import { useWakeLock } from '../hooks/useWakeLock';
import { formatDuration } from '../lib/time';
import type { EventMode, PublicTeam } from '../types/publicApi';
import { EchoLogo } from './EchoLogo';
import { LiveClock } from './LiveClock';
import { TeamBadge } from './TeamBadge';

interface TvBoardProps {
  mode: EventMode;
}

function getAthleteUrl(mode: EventMode): string {
  if (typeof window === 'undefined') return '';
  const { origin, pathname } = window.location;
  const cleanedPath = pathname.replace(/\/(tv|ranking|admin)\/?$/i, '/');
  const base = `${origin}${cleanedPath.endsWith('/') ? cleanedPath : `${cleanedPath}/`}`;
  return mode === 'rehearsal' ? `${base}?mode=rehearsal` : base;
}

export function TvBoard({ mode }: TvBoardProps) {
  useWakeLock(true);

  const { state, loading, connection, serverOffsetMs, estimatedServerNowMs, refresh } =
    useRealtimeState(mode);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);

  const prevRanksRef = useRef<Map<string, number>>(new Map());
  const [climbedIds, setClimbedIds] = useState<Set<string>>(() => new Set());

  const [introStep, setIntroStep] = useState<0 | 1 | 2>(2);
  const lastIntroKeyRef = useRef<string | null>(null);

  const athleteUrl = useMemo(() => getAthleteUrl(mode), [mode]);

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && qrOpen) setQrOpen(false);
    };
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('keydown', onKey);
    };
  }, [qrOpen]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      // Ignore
    }
  }, []);

  // Track rank climbs in the live presents ranking
  useEffect(() => {
    if (!state || state.bonusStage) return;
    const climbed = new Set<string>();
    const nextMap = new Map<string, number>();
    for (const t of state.teams) {
      const prev = prevRanksRef.current.get(t.id);
      if (prev !== undefined && t.act2Rank < prev) climbed.add(t.id);
      nextMap.set(t.id, t.act2Rank);
    }
    prevRanksRef.current = nextMap;
    if (climbed.size > 0) {
      setClimbedIds(climbed);
      const timer = window.setTimeout(() => setClimbedIds(new Set()), 900);
      return () => window.clearTimeout(timer);
    }
  }, [state]);

  // Choreographed ~5s reveal sequence when Coach releases Bonus Stage
  const bonusRevealedKey = state?.bonusStage?.revealedAt ?? null;
  const skipTvAnim = Boolean(state?.bonusStage?.skipTvAnimation);
  useEffect(() => {
    if (!bonusRevealedKey) {
      lastIntroKeyRef.current = null;
      setIntroStep(2);
      return;
    }
    const revealedAgeMs = Date.now() - Date.parse(bonusRevealedKey);
    if (skipTvAnim || state?.phase === 'bonus_closed' || revealedAgeMs > 15_000) {
      lastIntroKeyRef.current = bonusRevealedKey;
      setIntroStep(2);
      return;
    }
    if (lastIntroKeyRef.current === bonusRevealedKey) return;
    lastIntroKeyRef.current = bonusRevealedKey;

    setIntroStep(0);
    const t1 = window.setTimeout(() => setIntroStep(1), 1700);
    const t2 = window.setTimeout(() => setIntroStep(2), 5200);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [bonusRevealedKey, skipTvAnim, state?.phase]);

  const totalPages = useMemo(() => {
    if (!state) return 1;
    if (state.bonusStage) return Math.max(1, Math.ceil(state.bonusStage.teams.length / 8));
    const restCount = Math.max(0, state.teams.length - 3);
    return Math.max(1, Math.ceil(restCount / 8));
  }, [state]);

  useEffect(() => {
    setPageIndex(0);
  }, [state?.phase, totalPages]);

  useEffect(() => {
    if (totalPages <= 1) return;
    const id = window.setInterval(() => setPageIndex((p) => (p + 1) % totalPages), 7000);
    return () => window.clearInterval(id);
  }, [totalPages]);

  if (loading && !state) {
    return (
      <div className="echo-christmas-bg flex min-h-dvh items-center justify-center font-display text-4xl font-extrabold text-[#FFD130]">
        Conectando Painel TV…
      </div>
    );
  }

  if (!state) {
    return (
      <div className="echo-christmas-bg flex min-h-dvh flex-col items-center justify-center gap-4 text-white">
        <EchoLogo size="lg" />
        <p className="font-display text-3xl font-extrabold">Sem conexão com o servidor</p>
        <button
          type="button"
          onClick={() => void refresh()}
          className="rounded-xl bg-[#FFD130] px-6 py-3 font-display text-2xl font-extrabold text-[#09090B]"
        >
          Reconectar
        </button>
      </div>
    );
  }

  // Choreographed blackout reveal screen (Step 1)
  if (state.bonusStage && introStep === 1) {
    return (
      <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-[#040807] px-10 text-center text-white">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(188,54,43,0.35)_0%,rgba(4,8,7,0.96)_68%)]"
        />
        <div className="animate-dramatic relative z-10 mx-auto grid max-w-5xl grid-cols-1 items-center gap-10 md:grid-cols-[320px_1fr]">
          <div className="overflow-hidden rounded-3xl border-2 border-[#E03E32] shadow-[0_24px_60px_rgba(188,54,43,0.45)]">
            <img
              src={state.bonusStage.artUrl}
              alt={state.bonusStage.stageTitle}
              className="h-[380px] w-full object-cover object-top"
            />
          </div>
          <div className="space-y-4 text-center md:text-left">
            {state.bonusStage.revealLines.map((line, idx) => (
              <p
                key={line}
                className={
                  idx === state.bonusStage!.revealLines.length - 1
                    ? 'font-display pt-3 text-6xl leading-none font-extrabold text-[#FFD130] lg:text-7xl'
                    : 'font-display text-4xl leading-tight font-bold text-[#FFF4DB] lg:text-5xl'
                }
              >
                {line}
              </p>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIntroStep(2)}
          className="fixed right-6 bottom-6 z-20 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-xs font-bold text-white/80 hover:bg-white/20"
        >
          <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
          Pular animação
        </button>
      </div>
    );
  }

  const showingBonusBoard = Boolean(state.bonusStage) && introStep === 2;
  const podiumTeams = state.teams.slice(0, 3);
  const restTeams = state.teams.slice(3);
  const visibleRestTeams = restTeams.slice(pageIndex * 8, pageIndex * 8 + 8);
  const visibleBonusTeams = state.bonusStage
    ? state.bonusStage.teams.slice(pageIndex * 8, pageIndex * 8 + 8)
    : [];

  const headerTitle = showingBonusBoard
    ? state.bonusStage!.tvHeading
    : 'RANKING DE PRESENTES ROUBADOS';

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-[#041410] text-[#FFF4DB]">
      {/* Custom Echo Box Grinch 16:9 TV Artwork Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-cover bg-center bg-no-repeat"
        style={{ backgroundImage: 'url("./tv-bg.jpg")' }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(ellipse_at_center,rgba(4,16,13,0.44)_0%,rgba(4,16,13,0.14)_66%,rgba(4,16,13,0.22)_100%)]"
      />

      {mode === 'rehearsal' ? (
        <div className="relative z-30 bg-[#FFD130] px-4 py-1 text-center text-xs font-extrabold tracking-widest text-[#09090B] uppercase">
          MODO ENSAIO — DADOS ISOLADOS DO EVENTO REAL
        </div>
      ) : null}

      {/* Header */}
      <header className="relative z-20 border-b border-[#FFD130]/25 bg-[#04120F]/72 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-[1640px] items-center justify-between gap-4 px-6 py-3.5 lg:px-10">
          <div className="flex min-w-0 items-center gap-4">
            <EchoLogo size="lg" />
            <div className="min-w-0">
              <div className="flex items-center gap-3">
                <span className="text-xs font-extrabold tracking-[0.2em] text-[#FFD130]">
                  ECHO BOX • O GRINCH 2026
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 text-[11px] font-extrabold ${
                    connection === 'live' ? 'text-emerald-400' : 'text-amber-300'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      connection === 'live' ? 'bg-emerald-400' : 'bg-amber-400'
                    }`}
                  />
                  {connection === 'live' ? 'AO VIVO' : 'SINCRONIZANDO'}
                </span>
              </div>
              <h1 className="truncate font-display text-4xl leading-none font-extrabold tracking-tight text-white lg:text-5xl">
                {headerTitle}
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-4">
            {!showingBonusBoard ? (
              <div className="rounded-2xl border border-[#FFD130]/40 bg-[#092D26]/85 px-4 py-2 text-right tabular-nums">
                <p className="flex items-center justify-end gap-1.5 text-[11px] font-extrabold tracking-wider text-[#FFD130] uppercase">
                  <Gift className="h-3.5 w-3.5" aria-hidden="true" />
                  Total do Box
                </p>
                <p className="font-display text-4xl leading-none font-extrabold text-white">
                  {state.boxTotalPresents}
                </p>
              </div>
            ) : null}

            {totalPages > 1 ? (
              <span className="rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-extrabold text-[#FFD130] tabular-nums">
                Página {pageIndex + 1}/{totalPages}
              </span>
            ) : null}

            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-extrabold text-[#FFD130] hover:bg-white/10"
            >
              <QrCode className="h-4 w-4" aria-hidden="true" />
              <span>QR Trios</span>
            </button>

            <button
              type="button"
              onClick={() => void refresh()}
              aria-label="Atualizar painel"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/5 text-white/80 hover:bg-white/15"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-[#FFD130] px-4 text-xs font-extrabold text-[#09090B]"
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sair TV</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tela Cheia</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Active Thefts Alert Strip */}
      {!showingBonusBoard && state.activeThefts.length > 0 ? (
        <div className="relative z-20 border-b border-[#E03E32]/60 bg-[#BC362B]/40 px-6 py-2.5 backdrop-blur-sm">
          <div className="mx-auto flex max-w-[1640px] flex-wrap items-center justify-center gap-4">
            {state.activeThefts.map((th) => {
              const sec = Math.max(
                0,
                Math.ceil((Date.parse(th.expiresAt) - estimatedServerNowMs) / 1000),
              );
              return (
                <div
                  key={th.id}
                  className="animate-theft-pulse inline-flex items-center gap-3 rounded-full border border-[#FFD130]/70 bg-[#09090B]/85 px-5 py-1.5 text-base font-extrabold text-white"
                >
                  <ShieldAlert className="h-5 w-5 text-[#E03E32]" aria-hidden="true" />
                  <span>
                    <strong className="text-[#FFD130]">{th.thiefTeamName}</strong> roubou 1 atleta de{' '}
                    <strong className="text-red-300">{th.targetTeamName}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#BC362B] px-3 py-0.5 font-display text-2xl leading-none font-extrabold text-white tabular-nums">
                    <Clock className="h-4 w-4" aria-hidden="true" />
                    {sec}s
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Main TV Body */}
      <main className="relative z-10 mx-auto flex w-full max-w-[1380px] flex-1 flex-col justify-center px-6 py-5 lg:px-12">
        {state.teams.length === 0 ? (
          <section className="mx-auto grid max-w-4xl grid-cols-1 items-center gap-10 md:grid-cols-[auto_1fr]">
            <div className="mx-auto rounded-3xl bg-white p-5 shadow-2xl">
              <QRCodeSVG value={athleteUrl || 'https://echobox.example'} size={260} level="M" />
            </div>
            <div className="text-center md:text-left">
              <p className="text-sm font-extrabold tracking-[0.2em] text-[#FFD130] uppercase">
                Aguardando trios
              </p>
              <h2 className="font-display mt-2 text-6xl leading-none font-extrabold text-white drop-shadow-lg">
                Escaneie o QR Code com 1 celular por trio
              </h2>
              <p className="mt-4 text-lg text-[#FFF4DB]/90">
                Cadastre o trio, aperte o Play e acompanhe os tempos e presentes ao vivo na TV.
              </p>
            </div>
          </section>
        ) : showingBonusBoard && state.bonusStage ? (
          /* ---- BONUS STAGE SCOREBOARD ---- */
          <section className="animate-dramatic w-full space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#FFD130]/35 bg-[#061C17]/82 px-5 py-3 backdrop-blur-sm">
              <div className="flex items-center gap-3">
                <img
                  src={state.bonusStage.artUrl}
                  alt={state.bonusStage.stageTitle}
                  className="h-14 w-14 rounded-xl border border-[#FFD130]/50 object-cover object-top"
                />
                <div>
                  <p className="text-xs font-extrabold tracking-wider text-[#FFD130] uppercase">
                    {state.bonusStage.stageTitle}
                  </p>
                  <p className="font-display text-3xl leading-none font-extrabold text-white">
                    {state.bonusStage.movementName}
                  </p>
                </div>
              </div>
              <span className="rounded-full bg-[#BC362B] px-4 py-1.5 font-display text-2xl font-extrabold text-white">
                {state.phase === 'bonus_closed'
                  ? 'TREINO ENCERRADO'
                  : state.bonusStage.revealLines[state.bonusStage.revealLines.length - 1]}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {visibleBonusTeams.map((team) => {
                const isDone = team.status === 'completed';
                const isCapped = team.status === 'time_capped';
                const pct =
                  team.target > 0
                    ? Math.min(100, Math.round((team.completedReps / team.target) * 100))
                    : 100;
                return (
                  <article
                    key={team.teamId}
                    className={`rounded-2xl border p-4 backdrop-blur-sm transition-all ${
                      isDone
                        ? 'border-emerald-400/65 bg-emerald-950/75'
                        : 'border-white/15 bg-[#061C17]/82'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex min-w-0 items-center gap-3">
                        {isDone && team.finishOrder ? (
                          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-400 font-display text-3xl font-extrabold text-[#09090B] tabular-nums">
                            {team.finishOrder}º
                          </span>
                        ) : (
                          <TeamBadge color={team.color} icon={team.icon} size="lg" />
                        )}
                        <div className="min-w-0">
                          <h2 className="truncate font-display text-3xl leading-none font-extrabold text-white">
                            {team.name}
                          </h2>
                          <p className="mt-1 text-sm font-bold text-[#A8B8B2] tabular-nums">
                            🎁 {team.presents} presentes → Meta:{' '}
                            <strong className="text-[#FFD130]">{team.target}</strong>
                          </p>
                        </div>
                      </div>

                      <div className="shrink-0 text-right tabular-nums">
                        {isDone ? (
                          <div>
                            <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400/20 px-3 py-1 font-display text-2xl font-extrabold text-emerald-300">
                              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                              {team.elapsedMs !== null ? formatDuration(team.elapsedMs) : 'OK'}
                            </span>
                          </div>
                        ) : (
                          <div>
                            <p className="font-display text-5xl leading-none font-extrabold text-white">
                              {team.remaining}
                            </p>
                            <p className="text-[11px] font-bold text-[#A8B8B2] uppercase">
                              {isCapped ? 'Restaram (limite)' : 'Restantes'}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-3">
                      <div className="h-3 w-full overflow-hidden rounded-full bg-white/12">
                        <div
                          className={`h-full w-full origin-left rounded-full transition-transform duration-500 ${
                            isDone ? 'bg-emerald-400' : 'bg-[#FFD130]'
                          }`}
                          style={{ transform: `scaleX(${Math.max(0.015, pct / 100)})` }}
                        />
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        ) : (
          /* ---- LIVE PRESENTS RANKING + ACT TIMESTAMPS ---- */
          <div className="w-full space-y-5">
            <section
              aria-label="Pódio de Presentes Roubados"
              className={`mx-auto grid items-end gap-5 ${
                podiumTeams.length === 1
                  ? 'max-w-xl grid-cols-1'
                  : podiumTeams.length === 2
                    ? 'max-w-4xl grid-cols-2'
                    : 'grid-cols-3'
              }`}
            >
              {podiumTeams.map((team, idx) => (
                <PodiumCard
                  key={team.id}
                  team={team}
                  slotIndex={idx}
                  olympic={podiumTeams.length === 3}
                  climbed={climbedIds.has(team.id)}
                  serverOffsetMs={serverOffsetMs}
                  isStolen={state.activeThefts.some((th) => th.targetTeamId === team.id)}
                />
              ))}
            </section>

            {visibleRestTeams.length > 0 ? (
              <section className="grid grid-cols-1 gap-x-8 gap-y-2 lg:grid-cols-2">
                {visibleRestTeams.map((team) => {
                  const isStolen = state.activeThefts.some((th) => th.targetTeamId === team.id);
                  return (
                    <article
                      key={team.id}
                      className={`flex items-center justify-between gap-4 rounded-2xl border border-white/12 bg-[#061C17]/80 px-4 py-3 backdrop-blur-sm ${
                        climbedIds.has(team.id) ? 'animate-rank-up' : ''
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3.5">
                        <span className="w-11 shrink-0 font-display text-3xl leading-none font-extrabold text-[#FFD130] tabular-nums">
                          {team.act2Rank}º
                        </span>
                        <TeamBadge color={team.color} icon={team.icon} size="sm" />
                        <div className="min-w-0">
                          <h3 className="truncate font-display text-3xl leading-none font-extrabold text-white">
                            {team.name}
                          </h3>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                            {isStolen ? (
                              <span className="text-red-300">🚨 Atleta roubado</span>
                            ) : (
                              <>
                                <ActSplitBadge label="A1" ms={team.act1ElapsedMs} />
                                <ActSplitBadge label="A2" ms={team.act2ElapsedMs} />
                                <ActSplitBadge label="A3" ms={team.act3ElapsedMs} />
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <p className="font-display text-4xl leading-none font-extrabold text-[#FFD130]">
                          🎁 {team.act2Presents}
                        </p>
                        {team.startedAt ? (
                          <LiveClock
                            startedAt={team.startedAt}
                            running={team.act3Status !== 'completed'}
                            frozenElapsedMs={team.act3ElapsedMs ?? 0}
                            serverOffsetMs={serverOffsetMs}
                            className="text-xs font-bold text-[#A8B8B2]"
                          />
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </section>
            ) : null}
          </div>
        )}
      </main>

      {/* QR Modal */}
      {qrOpen ? (
        <div
          className="animate-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6 backdrop-blur-md"
          role="dialog"
          aria-modal="true"
          onClick={() => setQrOpen(false)}
        >
          <div
            className="animate-modal-panel relative w-full max-w-md rounded-3xl border border-[#FFD130]/35 bg-[#092D26] p-6 text-center shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setQrOpen(false)}
              aria-label="Fechar QR Code"
              className="absolute top-4 right-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
            <h2 className="font-display text-4xl font-extrabold text-[#FFD130]">
              ACESSO DOS TRIOS
            </h2>
            <div className="mx-auto mt-5 inline-block rounded-2xl bg-white p-4">
              <QRCodeSVG value={athleteUrl || 'https://echobox.example'} size={260} level="M" />
            </div>
            <p className="mt-4 font-mono text-xs font-bold text-[#FFD130] break-all">
              {athleteUrl}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ActSplitBadge({ label, ms }: { label: string; ms: number | null }) {
  if (ms === null) {
    return (
      <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-[#A8B8B2]">
        {label}
      </span>
    );
  }
  return (
    <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300 tabular-nums">
      {label} {formatDuration(ms)}
    </span>
  );
}

function PodiumCard({
  team,
  slotIndex,
  olympic,
  climbed,
  serverOffsetMs,
  isStolen,
}: {
  team: PublicTeam;
  slotIndex: number;
  olympic: boolean;
  climbed: boolean;
  serverOffsetMs: number;
  isStolen: boolean;
}) {
  const rank = team.act2Rank;
  const orderClass = olympic
    ? slotIndex === 0
      ? 'order-2 -translate-y-2'
      : slotIndex === 1
        ? 'order-1 translate-y-2'
        : 'order-3 translate-y-3'
    : '';

  const accentBorder =
    rank === 1
      ? 'border-[#FFD130] bg-[#08261F]/85 backdrop-blur-sm'
      : rank === 2
        ? 'border-zinc-300/65 bg-[#061C17]/82 backdrop-blur-sm'
        : 'border-amber-500/65 bg-[#061C17]/80 backdrop-blur-sm';

  const rankText =
    rank === 1 ? 'text-[#FFD130]' : rank === 2 ? 'text-zinc-200' : 'text-amber-400';

  return (
    <article
      className={`rounded-3xl border-2 p-5 shadow-2xl transition-transform ${accentBorder} ${orderClass} ${
        climbed ? 'animate-rank-up' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Trophy className={`h-7 w-7 ${rankText}`} aria-hidden="true" />
          <span className={`font-display text-5xl leading-none font-extrabold tabular-nums ${rankText}`}>
            {rank}º
          </span>
        </div>
        <TeamBadge color={team.color} icon={team.icon} />
      </div>

      <h2 className="mt-3.5 truncate font-display text-4xl leading-none font-extrabold text-white">
        {team.name}
      </h2>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <ActSplitBadge label="A1" ms={team.act1ElapsedMs} />
        <ActSplitBadge label="A2" ms={team.act2ElapsedMs} />
        <ActSplitBadge label="A3" ms={team.act3ElapsedMs} />
      </div>

      <div className="mt-4 flex items-baseline justify-between border-t border-white/10 pt-3">
        <div>
          {isStolen ? (
            <span className="text-xs font-extrabold text-red-300">🚨 Atleta roubado</span>
          ) : team.startedAt ? (
            <LiveClock
              startedAt={team.startedAt}
              running={team.act3Status !== 'completed'}
              frozenElapsedMs={team.act3ElapsedMs ?? 0}
              serverOffsetMs={serverOffsetMs}
              className="font-display text-3xl leading-none font-extrabold text-white"
            />
          ) : (
            <span className="text-xs font-bold text-[#A8B8B2]">Pronto</span>
          )}
        </div>
        <span className="font-display text-6xl leading-none font-extrabold text-[#FFD130] tabular-nums">
          🎁 {team.act2Presents}
        </span>
      </div>
    </article>
  );
}

export default TvBoard;
