import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Gift,
  Lock,
  Play,
  ShieldAlert,
  Sparkles,
  Undo2,
  UserMinus,
  WifiOff,
  X,
} from 'lucide-react';
import { useCounterOutbox } from '../hooks/useCounterOutbox';
import { useRealtimeState } from '../hooks/useRealtimeState';
import { useWakeLock } from '../hooks/useWakeLock';
import { completeStageApi, startTeamApi, startTheftApi } from '../lib/api';
import {
  playCelebrationChime,
  playTapFeedback,
  playTheftAlertSound,
  unlockTimerAudio,
} from '../lib/audio';
import { formatDuration, triggerHaptic } from '../lib/time';
import {
  ACT2_MOTIVATIONAL_MESSAGES,
  type EventMode,
  type PublicTeam,
} from '../types/publicApi';
import { ConfettiBurst } from './ConfettiBurst';
import { CountdownScreen } from './CountdownScreen';
import { EchoLogo } from './EchoLogo';
import { LiveClock } from './LiveClock';
import { TeamBadge } from './TeamBadge';
import { TrioOnboarding } from './TrioOnboarding';

interface AthleteAppProps {
  mode: EventMode;
}

export function AthleteApp({ mode }: AthleteAppProps) {
  useWakeLock(true);

  const {
    state,
    loading,
    error,
    connection,
    serverOffsetMs,
    estimatedServerNowMs,
    applyConfirmedValue,
    refresh,
  } = useRealtimeState(mode);

  const [toast, setToast] = useState<string | null>(null);
  const [countdownOpen, setCountdownOpen] = useState(false);
  const [act2Expanded, setAct2Expanded] = useState(false);
  const [bonusExpanded, setBonusExpanded] = useState(true);
  const [confirmStage, setConfirmStage] = useState<'act1' | 'act2' | 'act3' | 'bonus' | null>(null);
  const [stealModalOpen, setStealModalOpen] = useState(false);
  const [selectedTarget, setSelectedTarget] = useState<PublicTeam | null>(null);
  const [submittingAction, setSubmittingAction] = useState(false);
  const [giftBurst, setGiftBurst] = useState<{ key: number; label: string } | null>(null);
  const [motivationIndex, setMotivationIndex] = useState(0);

  const prevTargetedRef = useRef(false);
  const autoExpandedAct2Ref = useRef(false);
  const autoExpandedBonusRef = useRef(false);

  const showToast = useCallback((msg: string) => setToast(msg), []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const myTeam = useMemo(() => {
    if (!state || !state.myTeamId) return null;
    return state.teams.find((t) => t.id === state.myTeamId) ?? null;
  }, [state]);

  const bonusStage = state?.bonusStage;
  const myBonus = bonusStage?.teams.find((t) => t.teamId === myTeam?.id) ?? null;

  const { pendingOps, pendingCount, enqueueOp } = useCounterOutbox({
    mode,
    teamId: myTeam?.id ?? null,
    onValueConfirmed: applyConfirmedValue,
    onSynced: refresh,
    onErrorNotice: showToast,
  });

  // Auto-expand Act 2 Wall Ball counter once Act 1 is completed
  useEffect(() => {
    if (!myTeam) return;
    if (
      myTeam.act1Status === 'completed' &&
      myTeam.act2Status === 'pending' &&
      !autoExpandedAct2Ref.current
    ) {
      autoExpandedAct2Ref.current = true;
      setAct2Expanded(true);
    }
    if (myTeam.act2Status !== 'pending' && act2Expanded) {
      setAct2Expanded(false);
    }
  }, [act2Expanded, myTeam]);

  // Auto-expand bonus stage card the moment coach releases it
  useEffect(() => {
    if (bonusStage && !autoExpandedBonusRef.current) {
      autoExpandedBonusRef.current = true;
      setBonusExpanded(true);
      setAct2Expanded(false);
    }
  }, [bonusStage]);

  // Rotate non-blocking motivational messages while Act 2 counter is expanded
  useEffect(() => {
    if (!act2Expanded) return;
    const id = window.setInterval(() => {
      setMotivationIndex((i) => (i + 1) % ACT2_MOTIVATIONAL_MESSAGES.length);
    }, 14000);
    return () => window.clearInterval(id);
  }, [act2Expanded]);

  const theftAsTarget = useMemo(() => {
    if (!state || !myTeam) return null;
    return state.activeThefts.find((th) => th.targetTeamId === myTeam.id) ?? null;
  }, [myTeam, state]);

  const theftAsThief = useMemo(() => {
    if (!state || !myTeam) return null;
    return state.activeThefts.find((th) => th.thiefTeamId === myTeam.id) ?? null;
  }, [myTeam, state]);

  useEffect(() => {
    const targeted = Boolean(theftAsTarget);
    if (targeted && !prevTargetedRef.current) {
      playTheftAlertSound();
      triggerHaptic([80, 40, 80]);
    }
    prevTargetedRef.current = targeted;
  }, [theftAsTarget]);

  const targetRemainingSec = theftAsTarget
    ? Math.max(0, Math.ceil((Date.parse(theftAsTarget.expiresAt) - estimatedServerNowMs) / 1000))
    : 0;
  const thiefRemainingSec = theftAsThief
    ? Math.max(0, Math.ceil((Date.parse(theftAsThief.expiresAt) - estimatedServerNowMs) / 1000))
    : 0;

  const act2PendingDelta = useMemo(() => {
    let sum = 0;
    for (const op of pendingOps) {
      if (op.channel === 'act2' && op.kind === 'reps') sum += op.delta ?? 0;
    }
    return sum;
  }, [pendingOps]);

  const bonusPendingDelta = useMemo(() => {
    let sum = 0;
    for (const op of pendingOps) {
      if (op.channel === 'bonus' && op.kind === 'reps') sum += op.delta ?? 0;
    }
    return sum;
  }, [pendingOps]);

  const eligibleStealTargets = useMemo(() => {
    if (!state || !myTeam) return [];
    const activeTargetIds = new Set(state.activeThefts.map((th) => th.targetTeamId));
    return state.teams
      .filter(
        (t) =>
          t.id !== myTeam.id &&
          t.act2Status === 'pending' &&
          !activeTargetIds.has(t.id),
      )
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
  }, [myTeam, state]);

  const handleStartCountdown = () => {
    unlockTimerAudio();
    setCountdownOpen(true);
  };

  const handleCountdownComplete = useCallback(async () => {
    setCountdownOpen(false);
    if (!myTeam) return;
    const res = await startTeamApi(mode, myTeam.id);
    if (!res.ok) {
      showToast(res.error ?? 'Erro ao iniciar cronômetro.');
    }
    await refresh();
  }, [mode, myTeam, refresh, showToast]);

  const handleAct2Add = (delta: 1 | 5 | 10) => {
    if (!myTeam || theftAsTarget || myTeam.act2Status !== 'pending' || Boolean(bonusStage)) return;
    playTapFeedback();
    triggerHaptic(12);
    setGiftBurst({ key: Date.now() + Math.random(), label: `+${delta}` });
    enqueueOp({ mode, teamId: myTeam.id, channel: 'act2', kind: 'reps', delta });
  };

  const handleAct2Undo = () => {
    if (!myTeam || theftAsTarget || myTeam.act2Status !== 'pending' || Boolean(bonusStage)) return;
    playTapFeedback();
    enqueueOp({ mode, teamId: myTeam.id, channel: 'act2', kind: 'undo' });
  };

  const handleBonusDrop = (delta: -1 | -2 | -5) => {
    if (!myTeam) return;
    playTapFeedback();
    triggerHaptic(12);
    enqueueOp({ mode, teamId: myTeam.id, channel: 'bonus', kind: 'reps', delta });
  };

  const handleBonusUndo = () => {
    if (!myTeam) return;
    playTapFeedback();
    enqueueOp({ mode, teamId: myTeam.id, channel: 'bonus', kind: 'undo' });
  };

  const handleConfirmSteal = async () => {
    if (!myTeam || !selectedTarget) return;
    setSubmittingAction(true);
    const res = await startTheftApi(mode, myTeam.id, selectedTarget.id);
    setSubmittingAction(false);
    if (!res.ok) {
      showToast(res.error ?? 'Não foi possível realizar o roubo.');
      setSelectedTarget(null);
      await refresh();
      return;
    }
    playTheftAlertSound();
    setStealModalOpen(false);
    setSelectedTarget(null);
    await refresh();
  };

  const handleConfirmCompleteStage = async () => {
    if (!myTeam || !confirmStage) return;
    setSubmittingAction(true);
    const stageToComplete = confirmStage;
    const res = await completeStageApi(mode, myTeam.id, stageToComplete);
    setSubmittingAction(false);
    setConfirmStage(null);
    if (!res.ok) {
      showToast(res.error ?? 'Não foi possível concluir agora.');
      await refresh();
      return;
    }
    if (stageToComplete === 'bonus') {
      playCelebrationChime();
    } else {
      playTapFeedback();
      if (stageToComplete === 'act1') setAct2Expanded(true);
      if (stageToComplete === 'act2') setAct2Expanded(false);
    }
    await refresh();
  };

  if (loading && !state) {
    return (
      <div className="echo-christmas-bg flex min-h-dvh flex-col items-center justify-center gap-3 text-[#FFD130]">
        <EchoLogo size="lg" />
        <p className="font-display text-2xl font-extrabold tracking-wide">Conectando ao Echo Box...</p>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="echo-christmas-bg flex min-h-dvh flex-col items-center justify-center px-6 text-center text-[#FFF4DB]">
        <EchoLogo size="lg" />
        <h1 className="font-display mt-4 text-3xl font-extrabold text-white">Sem conexão</h1>
        <p className="mt-2 max-w-xs text-sm text-[#A8B8B2]">{error ?? 'Verifique o Wi-Fi do box.'}</p>
        <button
          type="button"
          onClick={() => void refresh()}
          className="mt-5 h-12 rounded-xl bg-[#FFD130] px-6 font-display text-xl font-extrabold text-[#09090B]"
        >
          Tentar novamente
        </button>
      </div>
    );
  }

  if (!myTeam) {
    return <TrioOnboarding mode={mode} state={state} onBound={refresh} />;
  }

  // 10-second Countdown Screen before clock starts
  if (countdownOpen) {
    return (
      <CountdownScreen
        teamName={myTeam.name}
        members={myTeam.members}
        durationSeconds={10}
        onComplete={() => void handleCountdownComplete()}
        onCancel={() => setCountdownOpen(false)}
      />
    );
  }

  // Ready Screen before the trio hits Play (starts 10s countdown -> unlocks clock & acts!)
  if (!myTeam.startedAt && !bonusStage) {
    return (
      <div className="echo-christmas-bg flex min-h-dvh flex-col text-[#FFF4DB]">
        {mode === 'rehearsal' ? (
          <div className="bg-[#FFD130] px-4 py-1 text-center text-[11px] font-extrabold tracking-widest text-[#09090B] uppercase">
            MODO ENSAIO
          </div>
        ) : null}

        <header className="pt-safe px-5 pb-2">
          <div className="mx-auto flex max-w-md items-center justify-between gap-3 pt-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <TeamBadge color={myTeam.color} icon={myTeam.icon} />
              <div className="min-w-0">
                <p className="truncate font-display text-2xl leading-none font-extrabold text-white">
                  {myTeam.name}
                </p>
                <p className="truncate text-xs text-[#A8B8B2]">{myTeam.members.join(' · ')}</p>
              </div>
            </div>
            <EchoLogo size="sm" />
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-5 pb-10">
          <div className="animate-plate-enter overflow-hidden rounded-3xl border border-[#FFD130]/35 bg-[#092D26]/75 shadow-2xl">
            <img
              src="./art-a.jpg"
              alt="Bode Noel"
              className="h-56 w-full object-cover object-top"
            />
            <div className="p-6 text-center">
              <p className="text-xs font-extrabold tracking-[0.2em] text-[#FFD130] uppercase">
                Echo Box • Treinão de Natal
              </p>
              <h1 className="font-display mt-1 text-4xl leading-none font-extrabold text-white">
                O GRINCH
              </h1>
              <p className="mt-3 text-sm text-[#FFF4DB]/85">
                Quando der o play, inicia a contagem regressiva de <strong>10 segundos</strong> e o cronômetro geral do trio.
              </p>

              <button
                type="button"
                onClick={handleStartCountdown}
                className="mt-6 flex h-16 w-full items-center justify-center gap-3 rounded-2xl bg-[#FFD130] font-display text-3xl font-extrabold tracking-wide text-[#09090B] shadow-[0_12px_32px_rgba(255,209,48,0.28)] active:scale-[0.97]"
              >
                <Play className="h-7 w-7 fill-current" aria-hidden="true" />
                <span>DAR PLAY NO TREINO</span>
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const displayAct2Presents = Math.max(0, myTeam.act2Presents + act2PendingDelta);
  const displayBonusRemaining = myBonus
    ? Math.max(0, myBonus.remaining + bonusPendingDelta)
    : 0;
  const bonusProgressPct =
    myBonus && myBonus.target > 0
      ? Math.min(100, Math.round(((myBonus.target - displayBonusRemaining) / myBonus.target) * 100))
      : 100;

  const isBonusFinished = Boolean(myBonus && myBonus.status === 'completed');
  const clockRunning =
    Boolean(myTeam.startedAt) &&
    !isBonusFinished &&
    state.phase !== 'bonus_closed' &&
    !(myTeam.act3Status === 'completed' && !bonusStage);

  const frozenClockMs = isBonusFinished
    ? (myBonus?.elapsedMs ?? 0)
    : myTeam.act3Status === 'completed' && !bonusStage
      ? (myTeam.act3ElapsedMs ?? 0)
      : myTeam.startedAt
        ? Math.max(0, estimatedServerNowMs - Date.parse(myTeam.startedAt))
        : 0;

  const act2Unlocked = myTeam.act1Status === 'completed';
  const act3Unlocked = myTeam.act2Status === 'completed';

  const act2Locked =
    !act2Unlocked ||
    myTeam.act2Status !== 'pending' ||
    Boolean(bonusStage) ||
    state.phase === 'act2_closed';

  return (
    <div className="echo-christmas-bg flex min-h-dvh flex-col text-[#FFF4DB]">
      {isBonusFinished ? <ConfettiBurst /> : null}

      {mode === 'rehearsal' ? (
        <div className="bg-[#FFD130] px-4 py-1 text-center text-[11px] font-extrabold tracking-widest text-[#09090B] uppercase">
          MODO ENSAIO — DADOS ISOLADOS
        </div>
      ) : null}

      {/* Sticky Header with Trio Identity + Overall Live Clock */}
      <header className="pt-safe sticky top-0 z-30 border-b border-white/10 bg-[#061310]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-md items-center justify-between gap-3 px-4 pb-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <TeamBadge color={myTeam.color} icon={myTeam.icon} size="sm" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="truncate font-display text-2xl leading-none font-extrabold text-white">
                  {myTeam.name}
                </p>
                {connection === 'offline' ? (
                  <WifiOff className="h-3.5 w-3.5 shrink-0 text-red-400" aria-label="Offline" />
                ) : (
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      pendingCount > 0 ? 'animate-pulse bg-[#FFD130]' : 'bg-emerald-400'
                    }`}
                  />
                )}
              </div>
              <p className="truncate text-[11px] font-semibold text-[#A8B8B2]">
                {myTeam.members.join(' · ')}
              </p>
            </div>
          </div>

          <div className="shrink-0 text-right">
            {myTeam.startedAt ? (
              <LiveClock
                startedAt={myTeam.startedAt}
                running={clockRunning}
                frozenElapsedMs={frozenClockMs}
                serverOffsetMs={serverOffsetMs}
                includeTenths
                className="font-display text-4xl leading-none font-extrabold text-[#FFD130]"
              />
            ) : (
              <span className="font-display text-4xl leading-none font-extrabold text-[#FFD130] tabular-nums">
                00:00.0
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Offline / Pending Notice */}
      {connection === 'offline' || pendingCount > 0 ? (
        <div
          role="status"
          aria-live="polite"
          className={`px-4 py-1.5 text-center text-xs font-bold ${
            connection === 'offline'
              ? 'bg-[#BC362B]/90 text-white'
              : 'bg-[#FFD130]/15 text-[#FFD130]'
          }`}
        >
          {connection === 'offline'
            ? `Sem conexão — ${pendingCount} ação(ões) aguardando reconexão.`
            : `Sincronizando ${pendingCount} ação(ões)...`}
        </div>
      ) : null}

      {toast ? (
        <div
          role="alert"
          className="fixed inset-x-4 top-20 z-50 mx-auto max-w-md rounded-2xl border border-[#FFD130]/50 bg-[#092D26] px-4 py-3 text-sm font-bold text-white shadow-2xl"
        >
          {toast}
        </div>
      ) : null}

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-3.5 px-4 pt-4 pb-10">
        {/* Active Theft Alert: TARGET */}
        {theftAsTarget && targetRemainingSec > 0 ? (
          <div
            role="alert"
            className="animate-theft-pulse rounded-2xl border-2 border-[#E03E32] bg-[#BC362B]/30 p-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-red-100">
                <ShieldAlert className="h-6 w-6 shrink-0 text-[#FFD130]" aria-hidden="true" />
                <span className="font-display text-2xl leading-none font-extrabold">
                  ATLETA ROUBADO!
                </span>
              </div>
              <span className="inline-flex items-center gap-1 rounded-xl bg-black/50 px-3 py-1 font-display text-3xl leading-none font-extrabold text-[#FFD130] tabular-nums">
                <Clock className="h-4 w-4" aria-hidden="true" />
                {targetRemainingSec}s
              </span>
            </div>
            <p className="mt-1.5 text-sm font-semibold text-white">
              <strong>{theftAsTarget.thiefTeamName}</strong> roubou 1 atleta de vocês! Wall Balls pausados por 60s.
            </p>
          </div>
        ) : null}

        {/* Active Theft Alert: THIEF */}
        {theftAsThief && thiefRemainingSec > 0 ? (
          <div role="status" className="rounded-2xl border-2 border-[#FFD130] bg-[#FFD130]/15 p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[#FFD130]">
                <UserMinus className="h-6 w-6 shrink-0" aria-hidden="true" />
                <span className="font-display text-2xl leading-none font-extrabold">
                  ROUBO ATIVO!
                </span>
              </div>
              <span className="inline-flex items-center gap-1 rounded-xl bg-black/50 px-3 py-1 font-display text-3xl leading-none font-extrabold text-[#FFD130] tabular-nums">
                <Clock className="h-4 w-4" aria-hidden="true" />
                {thiefRemainingSec}s
              </span>
            </div>
            <p className="mt-1.5 text-sm font-semibold text-white">
              1 atleta de <strong>{theftAsThief.targetTeamName}</strong> está ajudando vocês! Registrem os Wall Balls dos dois aqui.
            </p>
          </div>
        ) : null}

        {/* ---- FINAL CELEBRATION WHEN BONUS STAGE COMPLETED ---- */}
        {bonusStage && myBonus && myBonus.status === 'completed' ? (
          <section className="animate-dramatic my-auto space-y-4 text-center">
            <div className="overflow-hidden rounded-3xl border-2 border-[#FFD130] bg-[#092D26]/85 p-6 shadow-[0_20px_60px_rgba(255,209,48,0.2)]">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFD130] px-4 py-1 font-display text-2xl font-extrabold text-[#09090B]">
                <Sparkles className="h-5 w-5" aria-hidden="true" />
                {myBonus.finishOrder ? `${myBonus.finishOrder}º A CONCLUIR` : 'CONCLUÍDO'}
              </span>
              <h1 className="font-display mt-5 text-5xl leading-none font-extrabold text-[#FFD130]">
                {bonusStage.completeTitle}
              </h1>
              <p className="mt-2 text-xl font-bold text-white">{bonusStage.completeSubtitle}</p>

              <div className="mt-5 grid grid-cols-2 gap-2.5 rounded-2xl bg-black/35 p-4 text-center tabular-nums">
                <div>
                  <p className="text-[11px] font-bold text-[#A8B8B2] uppercase">Tempo Final</p>
                  <p className="font-display text-4xl font-extrabold text-[#FFD130]">
                    {myBonus.elapsedMs !== null ? formatDuration(myBonus.elapsedMs, true) : '--:--'}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-bold text-[#A8B8B2] uppercase">
                    {bonusStage.movementName}
                  </p>
                  <p className="font-display text-4xl font-extrabold text-emerald-400">
                    {myBonus.target}/{myBonus.target}
                  </p>
                </div>
              </div>

              <SplitTimesBar
                act1={myTeam.act1ElapsedMs}
                act2={myTeam.act2ElapsedMs}
                act3={myTeam.act3ElapsedMs}
                bonusLabel={bonusStage.stageTitle.split('•')[0].trim()}
                bonusMs={myBonus.elapsedMs}
              />
            </div>
          </section>
        ) : (
          <>
            {/* ---- SERVER-DRIVEN BONUS STAGE CARD (Appears at top when released by Coach!) ---- */}
            {bonusStage && myBonus ? (
              <section className="animate-dramatic overflow-hidden rounded-3xl border-2 border-[#E03E32] bg-[#160D0D]/90 shadow-[0_18px_50px_rgba(188,54,43,0.35)]">
                {/* Dramatic Reveal Header */}
                <div className="relative">
                  <img
                    src={bonusStage.artUrl}
                    alt={bonusStage.stageTitle}
                    className="h-44 w-full object-cover object-top"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#160D0D] via-[#160D0D]/55 to-transparent" />
                  <div className="absolute inset-x-0 bottom-0 px-4 pb-3">
                    <p className="text-xs font-extrabold tracking-wider text-[#FFD130] uppercase">
                      {bonusStage.stageTitle}
                    </p>
                    <p className="font-display text-3xl leading-none font-extrabold text-white">
                      {bonusStage.revealLines[bonusStage.revealLines.length - 1]}
                    </p>
                  </div>
                </div>

                {/* Expandable Header */}
                <button
                  type="button"
                  onClick={() => setBonusExpanded((v) => !v)}
                  aria-expanded={bonusExpanded}
                  className="flex w-full items-center justify-between gap-3 border-t border-white/10 px-4 py-3.5 text-left"
                >
                  <div>
                    <p className="text-sm font-extrabold text-white">{bonusStage.movementName}</p>
                    <p className="text-xs font-bold text-[#A8B8B2] tabular-nums">
                      🎁 {myBonus.presents} presentes → Meta: <strong className="text-[#FFD130]">{myBonus.target}</strong>
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="font-display text-4xl leading-none font-extrabold text-[#FFD130] tabular-nums">
                      {displayBonusRemaining}
                    </span>
                    <ChevronDown
                      className={`h-5 w-5 text-[#FFD130] transition-transform ${
                        bonusExpanded ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                </button>

                {bonusExpanded ? (
                  <div className="space-y-4 border-t border-white/10 px-4 pt-4 pb-5">
                    <div className="text-center">
                      <p className="text-[11px] font-extrabold tracking-[0.18em] text-[#FFD130] uppercase">
                        Repetições restantes
                      </p>
                      <p
                        key={displayBonusRemaining}
                        className={`animate-rep-bump font-display mt-1 text-[5.5rem] leading-none font-extrabold tabular-nums ${
                          displayBonusRemaining === 0 ? 'text-emerald-400' : 'text-white'
                        }`}
                      >
                        {displayBonusRemaining}
                      </p>
                      <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-white/12">
                        <div
                          className={`h-full w-full origin-left rounded-full transition-transform duration-300 ${
                            displayBonusRemaining === 0 ? 'bg-emerald-400' : 'bg-[#FFD130]'
                          }`}
                          style={{ transform: `scaleX(${Math.max(0.01, bonusProgressPct / 100)})` }}
                        />
                      </div>
                    </div>

                    {state.phase === 'bonus_preview' ? (
                      <div className="flex items-center justify-center gap-2 rounded-xl bg-white/10 py-3 text-xs font-extrabold text-[#FFD130]">
                        <Lock className="h-4 w-4" aria-hidden="true" />
                        <span>{bonusStage.waitingStartLabel}</span>
                      </div>
                    ) : state.phase === 'bonus_open' ? (
                      <>
                        <div className="grid grid-cols-3 gap-2">
                          {([-1, -2, -5] as const).map((step) => (
                            <button
                              key={step}
                              type="button"
                              disabled={displayBonusRemaining <= 0}
                              onClick={() => handleBonusDrop(step)}
                              className="flex h-16 items-center justify-center rounded-2xl border border-[#FFD130]/35 bg-[#114237] font-display text-4xl font-extrabold text-[#FFD130] tabular-nums active:scale-[0.94] disabled:opacity-30"
                            >
                              {step}
                            </button>
                          ))}
                        </div>

                        <button
                          type="button"
                          disabled={!myTeam.canUndo && bonusPendingDelta === 0}
                          onClick={handleBonusUndo}
                          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.06] text-xs font-extrabold text-[#FFF4DB] active:scale-[0.97] disabled:opacity-35"
                        >
                          <Undo2 className="h-4 w-4" aria-hidden="true" />
                          <span>Desfazer última ação</span>
                        </button>

                        <button
                          type="button"
                          disabled={displayBonusRemaining > 0 || pendingCount > 0}
                          onClick={() => setConfirmStage('bonus')}
                          className={`flex h-15 w-full items-center justify-center gap-2 rounded-2xl font-display text-3xl font-extrabold tracking-wide active:scale-[0.97] ${
                            displayBonusRemaining === 0 && pendingCount === 0
                              ? 'bg-emerald-400 text-[#09090B]'
                              : 'cursor-not-allowed bg-white/10 text-[#A8B8B2] opacity-50'
                          }`}
                        >
                          <Check className="h-6 w-6 stroke-[3]" aria-hidden="true" />
                          <span>{bonusStage.completeButtonLabel}</span>
                        </button>
                      </>
                    ) : (
                      <div className="rounded-xl bg-amber-500/15 p-3 text-center text-sm font-bold text-[#FFD130]">
                        Tempo encerrado — restaram {myBonus.remaining} de {myBonus.target}.
                      </div>
                    )}
                  </div>
                ) : null}
              </section>
            ) : null}

            {/* ---- FALSE ENDING CARD (Shown when Act 3 is done and Coach hasn't released Act 4) ---- */}
            {!bonusStage && myTeam.act3Status === 'completed' && state.closingCard ? (
              <section className="animate-plate-enter overflow-hidden rounded-3xl border border-[#FFD130]/45 bg-[#092D26]/85 text-center shadow-2xl">
                <img
                  src="./art-c.jpg"
                  alt="Bode Noel"
                  className="h-48 w-full object-cover object-top"
                />
                <div className="px-5 py-6">
                  <h2 className="font-display text-5xl leading-none font-extrabold text-[#FFD130]">
                    {state.closingCard.headline}
                  </h2>
                  <p className="mt-3 text-base font-medium text-[#FFF4DB]">
                    {state.closingCard.body}
                  </p>
                  <p className="mt-3 font-display text-2xl font-extrabold text-white">
                    {state.closingCard.signature}
                  </p>
                  <SplitTimesBar
                    act1={myTeam.act1ElapsedMs}
                    act2={myTeam.act2ElapsedMs}
                    act3={myTeam.act3ElapsedMs}
                  />
                </div>
              </section>
            ) : null}

            {/* ---- ATO 1: COMPACT CARD (No expansion, tap to complete & stamp time) ---- */}
            <article
              className={`rounded-2xl border p-4 transition-colors ${
                myTeam.act1Status === 'completed'
                  ? 'border-emerald-400/40 bg-emerald-950/35'
                  : 'border-white/12 bg-[#092D26]/75'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-[11px] font-extrabold tracking-wider text-[#FFD130] uppercase">
                    Ato 1 • 3 Rounds For Time
                  </span>
                  <h2 className="font-display text-3xl leading-none font-extrabold text-white">
                    Sozinho na Montanha
                  </h2>
                  <p className="mt-1 text-xs text-[#A8B8B2]">
                    24 Box Jump Overs · 18 Pull-Ups · 12 Power Cleans
                  </p>
                </div>

                {myTeam.act1Status === 'completed' ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-emerald-400/20 px-3 py-1.5 font-display text-2xl leading-none font-extrabold text-emerald-300 tabular-nums">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    {myTeam.act1ElapsedMs !== null ? formatDuration(myTeam.act1ElapsedMs) : 'OK'}
                  </span>
                ) : null}
              </div>

              {myTeam.act1Status === 'pending' && !bonusStage ? (
                <button
                  type="button"
                  onClick={() => setConfirmStage('act1')}
                  className="mt-4 flex h-13 w-full items-center justify-center gap-2 rounded-xl bg-[#FFD130] font-display text-2xl font-extrabold text-[#09090B] active:scale-[0.97]"
                >
                  <Check className="h-5 w-5 stroke-[3]" aria-hidden="true" />
                  <span>CONCLUIR ATO 1</span>
                </button>
              ) : null}
            </article>

            {/* ---- ATO 2: EXPANDABLE CARD FOR WALL BALLS COUNTING + STEAL (Locked until Act 1 done) ---- */}
            <article
              aria-disabled={!act2Unlocked}
              className={`overflow-hidden rounded-2xl border transition-colors ${
                !act2Unlocked
                  ? 'border-white/10 bg-[#092D26]/35 opacity-55'
                  : myTeam.act2Status === 'completed'
                    ? 'border-emerald-400/40 bg-emerald-950/35'
                    : act2Expanded
                      ? 'border-[#FFD130]/60 bg-[#092D26]/85 shadow-[0_14px_36px_rgba(0,0,0,0.45)]'
                      : 'border-white/12 bg-[#092D26]/75'
              }`}
            >
              <button
                type="button"
                disabled={!act2Unlocked}
                onClick={() => {
                  if (act2Unlocked) setAct2Expanded((v) => !v);
                }}
                aria-expanded={act2Unlocked ? act2Expanded : false}
                className="flex w-full items-center justify-between gap-3 p-4 text-left disabled:cursor-not-allowed"
              >
                <div className="min-w-0">
                  <span className="text-[11px] font-extrabold tracking-wider text-[#FFD130] uppercase">
                    Ato 2 • AMRAP · Contar Wall Balls
                  </span>
                  <h2 className="font-display text-3xl leading-none font-extrabold text-white">
                    Roubando o Natal
                  </h2>
                  <p className="mt-1 text-xs text-[#A8B8B2]">
                    {act2Unlocked
                      ? '12 DB Snatches · 40m Farmer Carry · MAX Wall Balls'
                      : 'Conclua o Ato 1 para liberar'}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2.5">
                  {!act2Unlocked ? (
                    <span className="inline-flex items-center gap-1 rounded-xl bg-black/40 px-2.5 py-1.5 text-xs font-extrabold text-[#A8B8B2]">
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      Bloqueado
                    </span>
                  ) : (
                    <>
                      <div className="text-right tabular-nums">
                        <p className="font-display text-3xl leading-none font-extrabold text-[#FFD130]">
                          🎁 {displayAct2Presents}
                        </p>
                        <p className="mt-0.5 text-[11px] font-bold text-[#A8B8B2]">
                          {myTeam.act2Status === 'completed' && myTeam.act2ElapsedMs !== null
                            ? `✓ ${formatDuration(myTeam.act2ElapsedMs)}`
                            : `${myTeam.act2Rank}º lugar`}
                        </p>
                      </div>
                      <ChevronDown
                        className={`h-5 w-5 text-[#FFD130] transition-transform ${
                          act2Expanded ? 'rotate-180' : ''
                        }`}
                        aria-hidden="true"
                      />
                    </>
                  )}
                </div>
              </button>

              {act2Unlocked && act2Expanded ? (
                <div className="space-y-3.5 border-t border-white/10 px-4 pt-4 pb-5">
                  {/* Counter Display */}
                  <div className="relative rounded-2xl border border-[#FFD130]/30 bg-black/30 px-4 py-5 text-center">
                    {giftBurst ? (
                      <span
                        key={giftBurst.key}
                        aria-hidden="true"
                        className="animate-gift-float pointer-events-none absolute -top-3 left-1/2 z-10 inline-flex items-center gap-1 rounded-full bg-[#FFD130] px-3 py-1 font-display text-2xl font-extrabold text-[#09090B] shadow-lg"
                      >
                        🎁 {giftBurst.label}
                      </span>
                    ) : null}

                    <div className="flex items-center justify-center gap-1.5 text-xs font-extrabold tracking-wider text-[#FFD130] uppercase">
                      <Gift className="h-4 w-4" aria-hidden="true" />
                      <span>Presentes Roubados (Wall Balls)</span>
                    </div>
                    <p
                      key={displayAct2Presents}
                      className="animate-rep-bump font-display mt-1 text-[5.5rem] leading-none font-extrabold text-white tabular-nums"
                    >
                      {displayAct2Presents}
                    </p>
                    {!act2Locked ? (
                      <p className="mt-2 inline-block rounded-full bg-white/5 px-3 py-1 text-xs font-bold text-[#FFF4DB]/90">
                        {ACT2_MOTIVATIONAL_MESSAGES[motivationIndex]}
                      </p>
                    ) : null}
                  </div>

                  {!act2Locked ? (
                    <>
                      <div className="grid grid-cols-3 gap-2">
                        {([1, 5, 10] as const).map((step) => (
                          <button
                            key={step}
                            type="button"
                            disabled={Boolean(theftAsTarget)}
                            onClick={() => handleAct2Add(step)}
                            className="flex h-17 items-center justify-center rounded-2xl border border-[#FFD130]/35 bg-[#114237] font-display text-4xl font-extrabold text-[#FFD130] tabular-nums active:scale-[0.94] disabled:opacity-35"
                          >
                            +{step}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={Boolean(theftAsTarget) || (!myTeam.canUndo && act2PendingDelta === 0)}
                          onClick={handleAct2Undo}
                          className="flex h-12 items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.06] text-xs font-extrabold text-[#FFF4DB] active:scale-[0.96] disabled:opacity-35"
                        >
                          <Undo2 className="h-4 w-4" aria-hidden="true" />
                          <span>Desfazer última</span>
                        </button>

                        <button
                          type="button"
                          disabled={myTeam.act2StealUsed}
                          onClick={() => {
                            setSelectedTarget(null);
                            setStealModalOpen(true);
                          }}
                          className={`flex h-12 items-center justify-center gap-1.5 rounded-xl font-display text-xl font-extrabold active:scale-[0.96] ${
                            myTeam.act2StealUsed
                              ? 'bg-white/[0.05] text-[#A8B8B2] opacity-55'
                              : 'bg-[#BC362B] text-white'
                          }`}
                        >
                          <UserMinus className="h-4 w-4" aria-hidden="true" />
                          <span>{myTeam.act2StealUsed ? 'ROUBO USADO' : 'ROUBAR ATLETA'}</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => setConfirmStage('act2')}
                        className="flex h-13 w-full items-center justify-center gap-2 rounded-xl bg-[#FFD130] font-display text-2xl font-extrabold text-[#09090B] active:scale-[0.97]"
                      >
                        <Check className="h-5 w-5 stroke-[3]" aria-hidden="true" />
                        <span>CONCLUIR ATO 2</span>
                      </button>
                    </>
                  ) : (
                    <p className="text-center text-xs font-bold text-emerald-300">
                      Placar congelado em {myTeam.act2Presents} presentes
                      {myTeam.act2ElapsedMs !== null ? ` (${formatDuration(myTeam.act2ElapsedMs)})` : ''}.
                    </p>
                  )}
                </div>
              ) : null}
            </article>

            {/* ---- ATO 3: COMPACT CARD (Locked until Act 2 done) ---- */}
            <article
              aria-disabled={!act3Unlocked}
              className={`rounded-2xl border p-4 transition-colors ${
                !act3Unlocked
                  ? 'border-white/10 bg-[#092D26]/35 opacity-55'
                  : myTeam.act3Status === 'completed'
                    ? 'border-emerald-400/40 bg-emerald-950/35'
                    : 'border-white/12 bg-[#092D26]/75'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-[11px] font-extrabold tracking-wider text-[#FFD130] uppercase">
                    Ato 3 • 3 Rounds For Time
                  </span>
                  <h2 className="font-display text-3xl leading-none font-extrabold text-white">
                    O Coração Cresceu
                  </h2>
                  <p className="mt-1 text-xs text-[#A8B8B2]">
                    {act3Unlocked
                      ? '24 KB Swings · 18 Front Squats · 12 S2OH · 6 Burpees Over Bar'
                      : 'Conclua o Ato 2 para liberar'}
                  </p>
                </div>

                {!act3Unlocked ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-black/40 px-2.5 py-1.5 text-xs font-extrabold text-[#A8B8B2]">
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    Bloqueado
                  </span>
                ) : myTeam.act3Status === 'completed' ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-emerald-400/20 px-3 py-1.5 font-display text-2xl leading-none font-extrabold text-emerald-300 tabular-nums">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    {myTeam.act3ElapsedMs !== null ? formatDuration(myTeam.act3ElapsedMs) : 'OK'}
                  </span>
                ) : null}
              </div>

              {act3Unlocked && myTeam.act3Status === 'pending' && !bonusStage ? (
                <button
                  type="button"
                  onClick={() => setConfirmStage('act3')}
                  className="mt-4 flex h-13 w-full items-center justify-center gap-2 rounded-xl bg-[#FFD130] font-display text-2xl font-extrabold text-[#09090B] active:scale-[0.97]"
                >
                  <Check className="h-5 w-5 stroke-[3]" aria-hidden="true" />
                  <span>CONCLUIR ATO 3</span>
                </button>
              ) : null}
            </article>

            {/* ---- ATO 4: MYSTERIOUS LOCKED CARD (Only unlocked by Coach!) ---- */}
            {!bonusStage ? (
              <article
                aria-disabled="true"
                className="relative overflow-hidden rounded-2xl border border-[#E03E32]/40 bg-gradient-to-br from-[#190B0C]/90 via-[#100D0E]/90 to-[#081512]/90 p-4 select-none"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="text-[11px] font-extrabold tracking-[0.2em] text-[#E03E32] uppercase">
                      Ato 4 • ???
                    </span>
                    <h2 className="font-display mt-0.5 text-3xl leading-none font-extrabold text-[#FFF4DB]/90">
                      Mistério de Natal
                    </h2>
                    <p className="mt-1.5 text-xs font-medium text-[#A8B8B2]">
                      A história ainda não acabou… Liberação exclusiva pelo Coach.
                    </p>
                  </div>

                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#E03E32]/40 bg-[#BC362B]/20 px-3 py-1.5 text-xs font-extrabold text-[#FFD130]">
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    Bloqueado
                  </span>
                </div>
              </article>
            ) : null}
          </>
        )}
      </main>

      {/* Steal Athlete Modal */}
      {stealModalOpen ? (
        <div
          className="animate-modal-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-4 backdrop-blur-sm sm:items-center"
          role="dialog"
          aria-modal="true"
          onClick={() => setStealModalOpen(false)}
        >
          <div
            className="animate-modal-panel max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-3xl border border-white/15 bg-[#092D26] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-3xl font-extrabold text-[#FFD130]">
                ROUBAR ATLETA (60s)
              </h2>
              <button
                type="button"
                onClick={() => setStealModalOpen(false)}
                aria-label="Fechar"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {!selectedTarget ? (
              <>
                <p className="mt-2 text-xs text-[#FFF4DB]/80">
                  Escolha um trio adversário ativo. Você só pode usar o roubo <strong>1 vez</strong>.
                </p>
                {eligibleStealTargets.length === 0 ? (
                  <p className="mt-5 rounded-2xl bg-black/30 p-4 text-center text-sm text-[#A8B8B2]">
                    Nenhum trio adversário elegível no momento.
                  </p>
                ) : (
                  <ul className="mt-4 space-y-2">
                    {eligibleStealTargets.map((target) => (
                      <li key={target.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedTarget(target)}
                          className="flex w-full items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/30 p-3.5 text-left hover:border-[#FFD130]"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <TeamBadge color={target.color} icon={target.icon} size="sm" />
                            <div className="min-w-0">
                              <p className="truncate font-display text-2xl leading-none font-extrabold text-white">
                                {target.name}
                              </p>
                              <p className="mt-0.5 text-xs text-[#A8B8B2] tabular-nums">
                                {target.act2Rank}º lugar · {target.act2Presents} presentes
                              </p>
                            </div>
                          </div>
                          <span className="rounded-lg bg-[#BC362B] px-3 py-1.5 text-xs font-extrabold text-white">
                            Escolher
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <div className="mt-4 space-y-4">
                <div className="rounded-2xl border border-[#E03E32]/60 bg-[#BC362B]/20 p-4">
                  <div className="flex items-center gap-2 text-[#FFD130]">
                    <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                    <p className="text-sm font-extrabold">Confirmar roubo de atleta?</p>
                  </div>
                  <p className="mt-2 text-sm text-white">
                    Alvo: <strong>{selectedTarget.name}</strong> ({selectedTarget.act2Presents} presentes)
                  </p>
                  <p className="mt-1 text-xs text-[#FFF4DB]/80">
                    Por 60s, 1 atleta deles ajuda vocês e a contagem de Wall Balls deles fica suspensa.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedTarget(null)}
                    className="h-12 rounded-xl bg-white/10 text-sm font-bold text-white"
                  >
                    Voltar
                  </button>
                  <button
                    type="button"
                    disabled={submittingAction}
                    onClick={() => void handleConfirmSteal()}
                    className="h-12 rounded-xl bg-[#BC362B] font-display text-xl font-extrabold text-white disabled:opacity-60"
                  >
                    {submittingAction ? 'ROUBANDO...' : 'CONFIRMAR ROUBO'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Confirm Stage Completion Modal */}
      {confirmStage ? (
        <div
          className="animate-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setConfirmStage(null)}
        >
          <div
            className="animate-modal-panel w-full max-w-sm rounded-3xl border border-white/15 bg-[#092D26] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="font-display text-3xl font-extrabold text-[#FFD130]">
              Confirmar conclusão?
            </h2>
            <p className="mt-2 text-sm text-[#FFF4DB]/85">
              O tempo oficial do trio <strong>{myTeam.name}</strong> será registrado nesta etapa.
            </p>
            <div className="mt-5 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setConfirmStage(null)}
                className="h-12 rounded-xl bg-white/10 text-sm font-bold text-white"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={submittingAction}
                onClick={() => void handleConfirmCompleteStage()}
                className="h-12 rounded-xl bg-[#FFD130] font-display text-xl font-extrabold text-[#09090B] disabled:opacity-60"
              >
                {submittingAction ? 'SALVANDO...' : 'CONFIRMAR'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function SplitTimesBar({
  act1,
  act2,
  act3,
  bonusLabel,
  bonusMs,
}: {
  act1: number | null;
  act2: number | null;
  act3: number | null;
  bonusLabel?: string;
  bonusMs?: number | null;
}) {
  const items = [
    { label: 'Ato 1', ms: act1 },
    { label: 'Ato 2', ms: act2 },
    { label: 'Ato 3', ms: act3 },
    ...(bonusLabel !== undefined ? [{ label: bonusLabel, ms: bonusMs ?? null }] : []),
  ];
  return (
    <div className={`mt-4 grid gap-2 ${items.length === 4 ? 'grid-cols-4' : 'grid-cols-3'}`}>
      {items.map((it) => (
        <div key={it.label} className="rounded-xl bg-black/30 px-2 py-2 text-center tabular-nums">
          <p className="text-[10px] font-bold text-[#A8B8B2] uppercase">{it.label}</p>
          <p className="font-display text-xl font-extrabold text-white">
            {it.ms !== null ? formatDuration(it.ms) : '--:--'}
          </p>
        </div>
      ))}
    </div>
  );
}
