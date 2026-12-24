import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Edit3,
  ExternalLink,
  FastForward,
  FlaskConical,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatDuration } from '../lib/time';
import type { AdminEventState, AdminTeamRow } from '../types/adminApi';
import { TEAM_COLOR_CHOICES, TEAM_ICON_CHOICES, type EventMode } from '../types/publicApi';
import { EchoLogo } from './EchoLogo';
import { TeamBadge } from './TeamBadge';

interface AdminPanelProps {
  initialMode: EventMode;
  onModeChange: (mode: EventMode) => void;
}

export function AdminPanel({ initialMode, onModeChange }: AdminPanelProps) {
  const [mode, setMode] = useState<EventMode>(initialMode);
  const [state, setState] = useState<AdminEventState | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [serverOffsetMs, setServerOffsetMs] = useState(0);

  const [groupSizeInput, setGroupSizeInput] = useState('10');
  const [repsPerGroupInput, setRepsPerGroupInput] = useState('2');
  const [revealModalOpen, setRevealModalOpen] = useState(false);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<AdminTeamRow | null>(null);
  const [teamFormModal, setTeamFormModal] = useState<{
    open: boolean;
    editing: AdminTeamRow | null;
    name: string;
    m1: string;
    m2: string;
    m3: string;
    color: string;
    icon: string;
  }>({
    open: false,
    editing: null,
    name: '',
    m1: '',
    m2: '',
    m3: '',
    color: TEAM_COLOR_CHOICES[0].hex,
    icon: TEAM_ICON_CHOICES[0].id,
  });
  const [correctModal, setCorrectModal] = useState<{
    team: AdminTeamRow;
    act: 2 | 4;
    value: string;
    reason: string;
  } | null>(null);

  const flashNotice = useCallback((msg: string) => setNotice(msg), []);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(t);
  }, [notice]);

  const fetchAdminState = useCallback(async () => {
    const res = await apiRequest<AdminEventState>('/admin/state', { method: 'GET', mode });
    if (res.ok && res.data) {
      const serverMs = Date.parse(res.data.serverTime);
      if (!Number.isNaN(serverMs)) setServerOffsetMs(serverMs - Date.now());
      setState(res.data);
      setGroupSizeInput(String(res.data.conversion.groupSize));
      setRepsPerGroupInput(String(res.data.conversion.repsPerGroup));
    } else if (res.error) {
      setNotice(`Erro de conexão: ${res.error}`);
    }
  }, [mode]);

  useEffect(() => {
    void fetchAdminState();
    const id = window.setInterval(() => void fetchAdminState(), 2500);
    return () => window.clearInterval(id);
  }, [fetchAdminState]);

  useEffect(() => {
    if (!state || state.activeThefts.length === 0) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [state]);

  const runAdminAction = async (
    path: string,
    options: { method?: 'POST' | 'PATCH' | 'DELETE'; body?: Record<string, unknown> },
    successMsg?: string,
  ) => {
    setBusy(true);
    const res = await apiRequest(path, {
      method: options.method ?? 'POST',
      mode,
      body: options.body,
    });
    setBusy(false);
    if (!res.ok) {
      flashNotice(`Erro: ${res.error ?? 'Falha na operação.'}`);
      return false;
    }
    if (successMsg) flashNotice(successMsg);
    await fetchAdminState();
    return true;
  };

  const switchMode = (nextMode: EventMode) => {
    setMode(nextMode);
    onModeChange(nextMode);
  };

  const phase = state?.phase ?? 'lobby';
  const modeQuery = mode === 'rehearsal' ? '?mode=rehearsal' : '';

  return (
    <div className="echo-christmas-bg min-h-dvh pb-16 text-[#FFF4DB]">
      {mode === 'rehearsal' ? (
        <div className="bg-[#FFD130] px-4 py-1.5 text-center text-xs font-extrabold tracking-widest text-[#09090B] uppercase">
          MODO ENSAIO — DADOS ISOLADOS DO EVENTO REAL
        </div>
      ) : null}

      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#04100D]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <EchoLogo size="md" />
            <div>
              <p className="text-[11px] font-extrabold tracking-[0.2em] text-[#FFD130]">
                PAINEL DO COACH • ECHO BOX
              </p>
              <h1 className="font-display text-3xl leading-none font-extrabold text-white">
                {state?.revealed
                  ? phase === 'act4_closed'
                    ? 'Treino Finalizado'
                    : '😈 Ato 4 Liberado'
                  : 'Atos 1, 2 e 3 Liberados'}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-xl border border-white/15 bg-black/40 p-1">
              <button
                type="button"
                onClick={() => switchMode('live')}
                className={`rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors ${
                  mode === 'live'
                    ? 'bg-emerald-400 text-[#09090B]'
                    : 'text-[#A8B8B2] hover:text-white'
                }`}
              >
                Evento Real
              </button>
              <button
                type="button"
                onClick={() => switchMode('rehearsal')}
                className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-extrabold transition-colors ${
                  mode === 'rehearsal'
                    ? 'bg-[#FFD130] text-[#09090B]'
                    : 'text-[#A8B8B2] hover:text-white'
                }`}
              >
                <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                Ensaio
              </button>
            </div>

            <a
              href={`#/tv${modeQuery}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-bold text-[#FFD130] hover:bg-white/10"
            >
              <span>Abrir TV</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>

            <a
              href={`#/${modeQuery}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-bold text-white hover:bg-white/10"
            >
              <span>Abrir Atletas</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>

            <button
              type="button"
              onClick={() => void fetchAdminState()}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/5 text-white hover:bg-white/15"
              title="Atualizar"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {notice ? (
        <div role="status" className="mx-auto mt-4 max-w-6xl px-5">
          <div className="rounded-xl border border-[#FFD130]/50 bg-[#092D26] px-4 py-2.5 text-sm font-bold text-white">
            {notice}
          </div>
        </div>
      ) : null}

      <main className="mx-auto max-w-6xl space-y-6 px-5 pt-6">
        {/* SINGLE ULTRA-SIMPLE HERO CONTROL: LIBERAR ATO 4 */}
        <section className="rounded-3xl border-2 border-[#E03E32]/70 bg-[#1B0E0E]/85 p-6 shadow-2xl">
          <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
            <div className="max-w-xl">
              <span
                className={`inline-block rounded-full px-3 py-1 text-[11px] font-extrabold uppercase ${
                  state?.revealed ? 'bg-[#BC362B] text-white' : 'bg-white/10 text-[#FFD130]'
                }`}
              >
                {state?.revealed ? 'ATO 4 ATIVO' : 'SEGREDO OCULTO NA TV E CELULARES'}
              </span>
              <h2 className="font-display mt-2 text-4xl leading-none font-extrabold text-[#FFD130]">
                😈 LIBERAR ATO 4 — DEVOLVENDO O NATAL
              </h2>
              <p className="mt-2 text-sm text-[#FFF4DB]/85">
                Atos 1, 2 e 3 já começam liberados para todos os trios. Clique abaixo somente na hora da revelação para converter os Wall Balls em <strong>Double DB Devil Press</strong> na TV e nos celulares.
              </p>

              {/* Inline conversion rule */}
              <div className="mt-4 inline-flex flex-wrap items-center gap-2 rounded-2xl border border-white/10 bg-black/35 px-3.5 py-2 text-xs">
                <span className="font-bold text-[#A8B8B2]">Regra:</span>
                <input
                  type="number"
                  min={1}
                  disabled={Boolean(state?.revealed)}
                  value={groupSizeInput}
                  onChange={(e) => setGroupSizeInput(e.target.value)}
                  aria-label="Grupo Wall Balls"
                  className="h-8 w-16 rounded-lg border border-white/15 bg-black/60 px-2 text-center font-extrabold text-white disabled:opacity-50"
                />
                <span className="font-bold text-[#A8B8B2]">Wall Balls =</span>
                <input
                  type="number"
                  min={1}
                  disabled={Boolean(state?.revealed)}
                  value={repsPerGroupInput}
                  onChange={(e) => setRepsPerGroupInput(e.target.value)}
                  aria-label="Devil Press por grupo"
                  className="h-8 w-16 rounded-lg border border-white/15 bg-black/60 px-2 text-center font-extrabold text-white disabled:opacity-50"
                />
                <span className="font-bold text-[#A8B8B2]">Devil Press</span>
                {!state?.revealed ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void runAdminAction(
                        '/admin/conversion',
                        { body: { groupSize: Number(groupSizeInput), repsPerGroup: Number(repsPerGroupInput) } },
                        'Regra atualizada!',
                      )
                    }
                    className="rounded-lg bg-white/10 px-2.5 py-1.5 font-extrabold text-[#FFD130] hover:bg-white/20"
                  >
                    Salvar
                  </button>
                ) : null}
              </div>
            </div>

            <div className="flex w-full flex-col gap-2.5 md:w-80">
              {!state?.revealed || phase === 'act4_revealed' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setRevealModalOpen(true)}
                  className="flex h-20 w-full items-center justify-center gap-3 rounded-2xl bg-[#BC362B] px-6 font-display text-4xl font-extrabold tracking-wide text-white shadow-[0_14px_36px_rgba(188,54,43,0.5)] transition-transform hover:bg-[#E03E32] active:scale-[0.97] disabled:opacity-45"
                >
                  <Sparkles className="h-7 w-7" aria-hidden="true" />
                  <span>LIBERAR ATO 4</span>
                </button>
              ) : phase === 'act4_open' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAdminAction('/admin/phase', { body: { action: 'close_act4' } }, 'Ato 4 encerrado!')
                  }
                  className="flex h-16 w-full items-center justify-center gap-2.5 rounded-2xl bg-amber-400 px-5 font-display text-3xl font-extrabold text-[#09090B]"
                >
                  <Square className="h-6 w-6 fill-current" aria-hidden="true" />
                  <span>ENCERRAR ATO 4</span>
                </button>
              ) : (
                <div className="rounded-2xl bg-emerald-500/20 py-4 text-center font-display text-3xl font-extrabold text-emerald-300">
                  ✓ TREINO FINALIZADO
                </div>
              )}

              {state?.revealed ? (
                <button
                  type="button"
                  onClick={() =>
                    void runAdminAction(
                      '/admin/reveal/skip-animation',
                      { body: { skip: !state.revealSkipTvAnimation } },
                      state.revealSkipTvAnimation ? 'Animação reativada na TV.' : 'Animação pulada na TV!',
                    )
                  }
                  className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-white/10 text-xs font-extrabold text-[#FFD130] hover:bg-white/15"
                >
                  <FastForward className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{state.revealSkipTvAnimation ? 'Reativar animação TV' : 'Pular animação na TV'}</span>
                </button>
              ) : null}
            </div>
          </div>
        </section>

        {/* Active Thefts Monitor */}
        {state && state.activeThefts.length > 0 ? (
          <section className="rounded-3xl border-2 border-[#E03E32]/70 bg-[#BC362B]/20 p-4">
            <h2 className="flex items-center gap-2 font-display text-2xl font-extrabold text-[#FFD130]">
              <ShieldAlert className="h-5 w-5 text-[#E03E32]" aria-hidden="true" />
              ROUBOS ATIVOS ({state.activeThefts.length})
            </h2>
            <div className="mt-2.5 grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {state.activeThefts.map((th) => {
                const sec = Math.max(
                  0,
                  Math.ceil((Date.parse(th.expiresAt) - (nowMs + serverOffsetMs)) / 1000),
                );
                return (
                  <div
                    key={th.id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-white/15 bg-black/45 px-4 py-3"
                  >
                    <div>
                      <p className="text-sm font-extrabold text-white">
                        <span className="text-[#FFD130]">{th.thiefTeamName}</span> →{' '}
                        <span className="text-red-300">{th.targetTeamName}</span>
                      </p>
                      <p className="inline-flex items-center gap-1 text-xs font-bold text-[#FFD130] tabular-nums">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        {sec}s
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void runAdminAction(
                          `/admin/thefts/${th.id}/cancel`,
                          { body: { refundSteal: true } },
                          'Roubo cancelado!',
                        )
                      }
                      className="rounded-xl bg-[#BC362B] px-3 py-1.5 text-xs font-extrabold text-white"
                    >
                      Cancelar roubo
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* Trios & Secret Preview */}
        <section className="rounded-3xl border border-white/12 bg-[#092D26]/70 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-3xl font-extrabold text-[#FFD130]">
                TRIOS ({state?.teams.length ?? 0}) • TOTAL DO BOX: {state?.boxTotalPresents ?? 0} 🎁
              </h2>
              <p className="text-xs text-[#A8B8B2]">
                Tempos de conclusão por ato e prévia secreta das metas de Devil Press.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {mode === 'rehearsal' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runAdminAction('/admin/rehearsal/seed', {}, '4 trios fictícios criados!')
                  }
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#FFD130]/50 bg-[#FFD130]/15 px-3.5 text-xs font-extrabold text-[#FFD130]"
                >
                  <FlaskConical className="h-4 w-4" aria-hidden="true" />
                  <span>Popular 4 trios</span>
                </button>
              ) : null}

              <button
                type="button"
                onClick={() =>
                  setTeamFormModal({
                    open: true,
                    editing: null,
                    name: '',
                    m1: '',
                    m2: '',
                    m3: '',
                    color: TEAM_COLOR_CHOICES[(state?.teams.length ?? 0) % TEAM_COLOR_CHOICES.length].hex,
                    icon: TEAM_ICON_CHOICES[(state?.teams.length ?? 0) % TEAM_ICON_CHOICES.length].id,
                  })
                }
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#FFD130] px-4 text-xs font-extrabold text-[#09090B]"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Novo Trio</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setResetConfirmText('');
                  setResetModalOpen(true);
                }}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-red-600/25 px-3.5 text-xs font-extrabold text-red-200 hover:bg-red-600/40"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reiniciar</span>
              </button>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[860px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-white/12 text-[11px] font-extrabold tracking-wider text-[#A8B8B2] uppercase">
                  <th className="py-2 pr-3">Pos / Trio</th>
                  <th className="px-3 py-2">Celular / Código</th>
                  <th className="px-3 py-2">Tempos por Ato</th>
                  <th className="px-3 py-2">Wall Balls</th>
                  <th className="px-3 py-2 text-[#FFD130]">Devil Press</th>
                  <th className="py-2 pl-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.07]">
                {(state?.teams ?? []).map((team) => (
                  <tr key={team.id} className="hover:bg-white/[0.03]">
                    <td className="py-3 pr-3">
                      <div className="flex items-center gap-2.5">
                        <span className="w-7 font-display text-2xl font-extrabold text-[#FFD130] tabular-nums">
                          {team.act2Rank}º
                        </span>
                        <TeamBadge color={team.color} icon={team.icon} size="sm" />
                        <div>
                          <p className="font-bold text-white">{team.name}</p>
                          <p className="text-xs text-[#A8B8B2]">{team.members.join(' · ')}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-xs">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-extrabold ${
                          team.hasDevice
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-white/10 text-[#A8B8B2]'
                        }`}
                      >
                        <Smartphone className="h-3 w-3" aria-hidden="true" />
                        {team.hasDevice ? 'Vinculado' : 'Livre'}
                      </span>
                      <p className="mt-1 font-mono text-[11px] font-bold text-[#FFD130]">
                        {team.transferCode}
                      </p>
                    </td>
                    <td className="px-3 py-3 text-xs font-bold tabular-nums">
                      <div className="flex flex-wrap gap-1.5">
                        <TimeChip label="A1" ms={team.act1ElapsedMs} done={team.act1Status === 'completed'} />
                        <TimeChip label="A2" ms={team.act2ElapsedMs} done={team.act2Status === 'completed'} />
                        <TimeChip label="A3" ms={team.act3ElapsedMs} done={team.act3Status === 'completed'} />
                        {state?.revealed ? (
                          <TimeChip label="A4" ms={team.act4ElapsedMs} done={team.act4Status === 'completed'} />
                        ) : null}
                      </div>
                    </td>
                    <td className="px-3 py-3 font-display text-3xl font-extrabold text-white tabular-nums">
                      {team.act2EffectivePresents}
                    </td>
                    <td className="px-3 py-3 tabular-nums">
                      <span className="font-display text-3xl font-extrabold text-[#FFD130]">
                        {state?.revealed ? team.act4Target : team.act4PreviewTarget}
                      </span>
                      {state?.revealed ? (
                        <span className="ml-2 text-xs font-bold text-[#A8B8B2]">
                          (restam {team.act4Remaining ?? 0}
                          {team.act4FinishOrder ? ` · #${team.act4FinishOrder}` : ''})
                        </span>
                      ) : null}
                    </td>
                    <td className="py-3 pl-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setCorrectModal({
                              team,
                              act: state?.revealed ? 4 : 2,
                              value: String(
                                state?.revealed
                                  ? (team.act4Remaining ?? 0)
                                  : team.act2EffectivePresents,
                              ),
                              reason: '',
                            })
                          }
                          className="rounded-lg bg-white/10 px-2.5 py-1.5 text-[11px] font-extrabold text-[#FFD130]"
                        >
                          Corrigir
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void runAdminAction(
                              `/admin/teams/${team.id}/transfer`,
                              {},
                              `Celular liberado para ${team.name}!`,
                            )
                          }
                          className="rounded-lg bg-white/10 px-2.5 py-1.5 text-[11px] font-extrabold text-white"
                        >
                          Transferir
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setTeamFormModal({
                              open: true,
                              editing: team,
                              name: team.name,
                              m1: team.members[0],
                              m2: team.members[1],
                              m3: team.members[2],
                              color: team.color,
                              icon: team.icon,
                            })
                          }
                          aria-label={`Editar ${team.name}`}
                          className="rounded-lg bg-white/10 p-1.5 text-white"
                        >
                          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(team)}
                          aria-label={`Excluir ${team.name}`}
                          className="rounded-lg bg-red-500/20 p-1.5 text-red-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      {/* Confirm Reveal & Start Act 4 */}
      {revealModalOpen ? (
        <ModalShell title="😈 Liberar Ato 4 agora?" onClose={() => setRevealModalOpen(false)}>
          <p className="text-sm text-[#FFF4DB]/90">
            Isso vai congelar os presentes de todos os trios, revelar a surpresa na TV e nos celulares e liberar a contagem de{' '}
            <strong>Double DB Devil Press</strong> ({groupSizeInput} WB → {repsPerGroupInput} DP).
          </p>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setRevealModalOpen(false)}
              className="h-12 rounded-xl bg-white/10 text-sm font-bold text-white"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                const ok = await runAdminAction(
                  '/admin/reveal',
                  { body: { confirm: true, startImmediately: true } },
                  '😈 ATO 4 LIBERADO NA TV E NOS CELULARES!',
                );
                if (ok) setRevealModalOpen(false);
              }}
              className="h-12 rounded-xl bg-[#BC362B] font-display text-2xl font-extrabold text-white"
            >
              LIBERAR AGORA
            </button>
          </div>
        </ModalShell>
      ) : null}

      {/* Create / Edit Trio */}
      {teamFormModal.open ? (
        <ModalShell
          title={teamFormModal.editing ? 'Editar Trio' : 'Criar Novo Trio'}
          onClose={() => setTeamFormModal((p) => ({ ...p, open: false }))}
        >
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const payload = {
                name: teamFormModal.name.trim(),
                members: [teamFormModal.m1.trim(), teamFormModal.m2.trim(), teamFormModal.m3.trim()],
                color: teamFormModal.color,
                icon: teamFormModal.icon,
              };
              const ok = teamFormModal.editing
                ? await runAdminAction(
                    `/admin/teams/${teamFormModal.editing.id}`,
                    { method: 'PATCH', body: payload },
                    'Trio atualizado!',
                  )
                : await runAdminAction('/admin/teams', { method: 'POST', body: payload }, 'Trio criado!');
              if (ok) setTeamFormModal((p) => ({ ...p, open: false }));
            }}
          >
            <input
              type="text"
              required
              placeholder="Nome do trio"
              value={teamFormModal.name}
              onChange={(e) => setTeamFormModal((p) => ({ ...p, name: e.target.value }))}
              className="h-11 w-full rounded-xl border border-white/15 bg-black/40 px-3 text-sm font-bold text-white"
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                required
                placeholder="Atleta 1"
                value={teamFormModal.m1}
                onChange={(e) => setTeamFormModal((p) => ({ ...p, m1: e.target.value }))}
                className="h-10 rounded-xl border border-white/15 bg-black/40 px-2.5 text-xs font-bold text-white"
              />
              <input
                type="text"
                required
                placeholder="Atleta 2"
                value={teamFormModal.m2}
                onChange={(e) => setTeamFormModal((p) => ({ ...p, m2: e.target.value }))}
                className="h-10 rounded-xl border border-white/15 bg-black/40 px-2.5 text-xs font-bold text-white"
              />
              <input
                type="text"
                required
                placeholder="Atleta 3"
                value={teamFormModal.m3}
                onChange={(e) => setTeamFormModal((p) => ({ ...p, m3: e.target.value }))}
                className="h-10 rounded-xl border border-white/15 bg-black/40 px-2.5 text-xs font-bold text-white"
              />
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              {TEAM_COLOR_CHOICES.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  onClick={() => setTeamFormModal((p) => ({ ...p, color: c.hex }))}
                  className={`h-7 w-7 rounded-full border-2 ${
                    teamFormModal.color === c.hex ? 'border-white' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-3">
              <button
                type="button"
                onClick={() => setTeamFormModal((p) => ({ ...p, open: false }))}
                className="h-11 rounded-xl bg-white/10 px-4 text-xs font-bold text-white"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-11 rounded-xl bg-[#FFD130] px-5 text-xs font-extrabold text-[#09090B]"
              >
                Salvar Trio
              </button>
            </div>
          </form>
        </ModalShell>
      ) : null}

      {/* Correct Count */}
      {correctModal ? (
        <ModalShell
          title={`Corrigir — ${correctModal.team.name}`}
          onClose={() => setCorrectModal(null)}
        >
          <form
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await runAdminAction(
                `/admin/teams/${correctModal.team.id}/correct`,
                {
                  body: {
                    act: correctModal.act,
                    value: Number(correctModal.value),
                    reason: correctModal.reason,
                  },
                },
                'Contagem corrigida!',
              );
              if (ok) setCorrectModal(null);
            }}
          >
            <p className="text-xs text-[#A8B8B2]">
              {correctModal.act === 2
                ? 'Novo total de Wall Balls:'
                : `Novo saldo restante de Devil Press (máx ${correctModal.team.act4Target ?? 0}):`}
            </p>
            <input
              type="number"
              min={0}
              required
              value={correctModal.value}
              onChange={(e) => setCorrectModal((p) => (p ? { ...p, value: e.target.value } : null))}
              className="h-12 w-full rounded-xl border border-white/15 bg-black/40 px-4 font-display text-3xl font-extrabold text-white"
            />
            <input
              type="text"
              placeholder="Motivo (opcional)"
              value={correctModal.reason}
              onChange={(e) => setCorrectModal((p) => (p ? { ...p, reason: e.target.value } : null))}
              className="h-11 w-full rounded-xl border border-white/15 bg-black/40 px-3 text-sm text-white"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCorrectModal(null)}
                className="h-11 rounded-xl bg-white/10 px-4 text-xs font-bold text-white"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-11 rounded-xl bg-[#FFD130] px-5 text-xs font-extrabold text-[#09090B]"
              >
                Salvar
              </button>
            </div>
          </form>
        </ModalShell>
      ) : null}

      {/* Delete Trio */}
      {deleteTarget ? (
        <ModalShell title="Excluir Trio?" onClose={() => setDeleteTarget(null)}>
          <p className="text-sm text-[#FFF4DB]/90">
            Deseja excluir <strong>{deleteTarget.name}</strong>?
          </p>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="h-11 rounded-xl bg-white/10 text-xs font-bold text-white"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                const ok = await runAdminAction(
                  `/admin/teams/${deleteTarget.id}`,
                  { method: 'DELETE' },
                  'Trio excluído.',
                );
                if (ok) setDeleteTarget(null);
              }}
              className="h-11 rounded-xl bg-red-600 text-xs font-extrabold text-white"
            >
              Excluir
            </button>
          </div>
        </ModalShell>
      ) : null}

      {/* Reset Event */}
      {resetModalOpen ? (
        <ModalShell
          title={`Reiniciar ${mode === 'rehearsal' ? 'Modo Ensaio' : 'Evento Real'}?`}
          onClose={() => setResetModalOpen(false)}
        >
          <div className="flex items-start gap-2 rounded-xl bg-red-500/20 p-3 text-xs text-red-200">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Digite <strong>REINICIAR</strong> para apagar todos os dados do modo{' '}
              <strong>{mode === 'rehearsal' ? 'Ensaio' : 'Evento Real'}</strong>.
            </span>
          </div>
          <input
            type="text"
            value={resetConfirmText}
            onChange={(e) => setResetConfirmText(e.target.value)}
            placeholder="REINICIAR"
            className="mt-3 h-11 w-full rounded-xl border border-white/15 bg-black/45 px-3 font-mono text-sm font-extrabold text-white uppercase"
          />
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setResetModalOpen(false)}
              className="h-11 rounded-xl bg-white/10 text-xs font-bold text-white"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy || resetConfirmText.trim().toUpperCase() !== 'REINICIAR'}
              onClick={async () => {
                const ok = await runAdminAction(
                  '/admin/reset',
                  { body: { confirmText: resetConfirmText } },
                  'Evento reiniciado!',
                );
                if (ok) setResetModalOpen(false);
              }}
              className="h-11 rounded-xl bg-red-600 text-xs font-extrabold text-white disabled:opacity-35"
            >
              Confirmar Reset
            </button>
          </div>
        </ModalShell>
      ) : null}
    </div>
  );
}

function TimeChip({ label, ms, done }: { label: string; ms: number | null; done: boolean }) {
  return (
    <span
      className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
        done ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-[#A8B8B2]'
      }`}
    >
      {label} {done && ms !== null ? formatDuration(ms) : '—'}
    </span>
  );
}

function ModalShell({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className="animate-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="animate-modal-panel w-full max-w-md rounded-3xl border border-white/15 bg-[#092D26] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h3 className="font-display text-3xl leading-none font-extrabold text-[#FFD130]">
            {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export default AdminPanel;
