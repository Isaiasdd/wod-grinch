import { useState, type FormEvent } from 'react';
import { ArrowRight, KeyRound, Plus, Smartphone, Users } from 'lucide-react';
import { claimTeamApi, registerTeamApi } from '../lib/api';
import { saveLastTeamId } from '../lib/storage';
import {
  TEAM_COLOR_CHOICES,
  TEAM_ICON_CHOICES,
  type EventMode,
  type PublicEventState,
} from '../types/publicApi';
import { EchoLogo } from './EchoLogo';
import { TeamBadge, TeamIcon } from './TeamBadge';

interface TrioOnboardingProps {
  mode: EventMode;
  state: PublicEventState;
  onBound: () => Promise<void>;
}

export function TrioOnboarding({ mode, state, onBound }: TrioOnboardingProps) {
  const unassignedTeams = state.teams.filter((t) => !t.hasDevice);
  const [tab, setTab] = useState<'create' | 'join'>(() =>
    state.deviceTransferred || unassignedTeams.length > 0 ? 'join' : 'create',
  );

  const [name, setName] = useState('');
  const [m1, setM1] = useState('');
  const [m2, setM2] = useState('');
  const [m3, setM3] = useState('');
  const [color, setColor] = useState<string>(TEAM_COLOR_CHOICES[0].hex);
  const [icon, setIcon] = useState<string>(TEAM_ICON_CHOICES[0].id);
  const [transferCode, setTransferCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const members: [string, string, string] = [m1.trim(), m2.trim(), m3.trim()];
    if (trimmedName.length < 2) {
      setErrorMsg('Digite o nome do trio (mínimo 2 caracteres).');
      return;
    }
    if (members.some((m) => m.length === 0)) {
      setErrorMsg('Preencha o nome dos 3 integrantes do trio.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    const res = await registerTeamApi(mode, {
      name: trimmedName,
      members,
      color,
      icon,
    });
    setSubmitting(false);

    if (!res.ok || !res.data?.teamId) {
      setErrorMsg(res.error ?? 'Não foi possível cadastrar o trio.');
      return;
    }
    saveLastTeamId(mode, res.data.teamId);
    await onBound();
  };

  const handleJoinTeam = async (teamId: string) => {
    setSubmitting(true);
    setErrorMsg(null);
    const res = await claimTeamApi(mode, { teamId });
    setSubmitting(false);
    if (!res.ok || !res.data?.teamId) {
      setErrorMsg(res.error ?? 'Não foi possível vincular este trio.');
      return;
    }
    saveLastTeamId(mode, res.data.teamId);
    await onBound();
  };

  const handleJoinCode = async (e: FormEvent) => {
    e.preventDefault();
    const clean = transferCode.trim().toUpperCase();
    if (clean.length < 4) {
      setErrorMsg('Informe o código de transferência fornecido pelo coach.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    const res = await claimTeamApi(mode, { transferCode: clean });
    setSubmitting(false);
    if (!res.ok || !res.data?.teamId) {
      setErrorMsg(res.error ?? 'Código inválido.');
      return;
    }
    saveLastTeamId(mode, res.data.teamId);
    await onBound();
  };

  return (
    <div className="echo-christmas-bg flex min-h-dvh flex-col text-[#FFF4DB]">
      {mode === 'rehearsal' ? (
        <div className="bg-[#FFD130] px-4 py-1.5 text-center text-xs font-extrabold tracking-widest text-[#09090B] uppercase">
          MODO ENSAIO — DADOS ISOLADOS DO EVENTO REAL
        </div>
      ) : null}

      <header className="pt-safe px-5 pb-3">
        <div className="mx-auto flex w-full max-w-md items-center gap-3.5 pt-3">
          <EchoLogo size="md" />
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold tracking-[0.2em] text-[#FFD130]">
              ECHO BOX • NATAL 2026
            </p>
            <h1 className="font-display mt-0.5 text-4xl leading-[0.95] font-extrabold tracking-tight text-white">
              O GRINCH
            </h1>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pt-2 pb-10">
        {state.deviceTransferred ? (
          <div
            role="alert"
            className="mb-4 rounded-2xl border border-[#FFD130]/50 bg-[#FFD130]/12 p-4 text-sm text-[#FFF4DB]"
          >
            <p className="font-extrabold text-[#FFD130]">Controle transferido para outro celular</p>
            <p className="mt-1 text-xs text-[#FFF4DB]/85">
              O coach liberou o vínculo anterior deste aparelho sem perder a contagem. Use o código de transferência abaixo se precisar reassumir o trio.
            </p>
          </div>
        ) : null}

        {/* Mode Tabs */}
        <div
          role="tablist"
          aria-label="Forma de entrada do trio"
          className="mb-5 grid grid-cols-2 gap-2 rounded-2xl border border-white/10 bg-[#092D26]/65 p-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'create'}
            onClick={() => {
              setTab('create');
              setErrorMsg(null);
            }}
            className={`flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-extrabold transition-colors ${
              tab === 'create'
                ? 'bg-[#FFD130] text-[#09090B]'
                : 'text-[#FFF4DB]/75 hover:text-white'
            }`}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Criar trio</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'join'}
            onClick={() => {
              setTab('join');
              setErrorMsg(null);
            }}
            className={`flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-extrabold transition-colors ${
              tab === 'join'
                ? 'bg-[#FFD130] text-[#09090B]'
                : 'text-[#FFF4DB]/75 hover:text-white'
            }`}
          >
            <Smartphone className="h-4 w-4" aria-hidden="true" />
            <span>Entrar em trio</span>
          </button>
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-[#E03E32]/60 bg-[#BC362B]/25 px-4 py-3 text-sm font-semibold text-white"
          >
            {errorMsg}
          </div>
        ) : null}

        {tab === 'create' ? (
          <form onSubmit={handleCreate} className="space-y-5">
            <div>
              <label
                htmlFor="trio-name"
                className="mb-1.5 block text-xs font-bold tracking-wider text-[#FFF4DB]/75 uppercase"
              >
                Nome do trio
              </label>
              <input
                id="trio-name"
                type="text"
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Os Ladrões do Natal"
                className="h-13 w-full rounded-2xl border border-white/15 bg-[#092D26]/65 px-4 text-base font-semibold text-white placeholder-[#A8B8B2]/60 outline-none focus:border-[#FFD130]"
              />
            </div>

            <div className="space-y-2.5">
              <p className="flex items-center gap-1.5 text-xs font-bold tracking-wider text-[#FFF4DB]/75 uppercase">
                <Users className="h-3.5 w-3.5 text-[#FFD130]" aria-hidden="true" />
                <span>Os 3 integrantes</span>
              </p>
              <input
                type="text"
                maxLength={50}
                value={m1}
                onChange={(e) => setM1(e.target.value)}
                placeholder="Integrante 1"
                aria-label="Integrante 1"
                className="h-12 w-full rounded-xl border border-white/12 bg-[#092D26]/55 px-4 text-sm font-semibold text-white placeholder-[#A8B8B2]/60 outline-none focus:border-[#FFD130]"
              />
              <input
                type="text"
                maxLength={50}
                value={m2}
                onChange={(e) => setM2(e.target.value)}
                placeholder="Integrante 2"
                aria-label="Integrante 2"
                className="h-12 w-full rounded-xl border border-white/12 bg-[#092D26]/55 px-4 text-sm font-semibold text-white placeholder-[#A8B8B2]/60 outline-none focus:border-[#FFD130]"
              />
              <input
                type="text"
                maxLength={50}
                value={m3}
                onChange={(e) => setM3(e.target.value)}
                placeholder="Integrante 3"
                aria-label="Integrante 3"
                className="h-12 w-full rounded-xl border border-white/12 bg-[#092D26]/55 px-4 text-sm font-semibold text-white placeholder-[#A8B8B2]/60 outline-none focus:border-[#FFD130]"
              />
            </div>

            {/* Visual Identity Picker */}
            <div className="rounded-2xl border border-white/10 bg-[#092D26]/45 p-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-bold tracking-wider text-[#FFF4DB]/75 uppercase">
                  Identificação visual
                </span>
                <div className="flex items-center gap-2">
                  <TeamBadge color={color} icon={icon} size="sm" />
                  <span className="text-xs font-bold text-white">{name.trim() || 'Seu Trio'}</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {TEAM_COLOR_CHOICES.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => setColor(c.hex)}
                    aria-label={c.label}
                    className={`h-9 w-9 rounded-full border-2 transition-transform ${
                      color === c.hex ? 'scale-110 border-white' : 'border-transparent opacity-80'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
              </div>

              <div className="mt-3 grid grid-cols-5 gap-2">
                {TEAM_ICON_CHOICES.map((ic) => (
                  <button
                    key={ic.id}
                    type="button"
                    onClick={() => setIcon(ic.id)}
                    aria-label={ic.label}
                    className={`flex h-11 items-center justify-center rounded-xl border transition-colors ${
                      icon === ic.id
                        ? 'border-[#FFD130] bg-[#FFD130]/20 text-[#FFD130]'
                        : 'border-white/10 bg-black/25 text-[#FFF4DB]/70 hover:text-white'
                    }`}
                  >
                    <TeamIcon icon={ic.id} className="h-5 w-5" />
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#FFD130] font-display text-2xl font-extrabold tracking-wide text-[#09090B] shadow-[0_10px_28px_rgba(255,209,48,0.25)] transition-transform active:scale-[0.97] disabled:opacity-60"
            >
              <span>{submitting ? 'VINCULANDO...' : 'CADASTRAR E ENTRAR'}</span>
              <ArrowRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </form>
        ) : (
          <div className="space-y-6">
            {/* Transfer code input */}
            <form
              onSubmit={handleJoinCode}
              className="rounded-2xl border border-white/10 bg-[#092D26]/55 p-4"
            >
              <label
                htmlFor="transfer-code"
                className="flex items-center gap-1.5 text-xs font-bold tracking-wider text-[#FFD130] uppercase"
              >
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Código de transferência do coach</span>
              </label>
              <p className="mt-1 text-xs text-[#FFF4DB]/75">
                Use para assumir um trio em outro celular sem perder a contagem.
              </p>
              <div className="mt-3 flex gap-2">
                <input
                  id="transfer-code"
                  type="text"
                  maxLength={8}
                  value={transferCode}
                  onChange={(e) => setTransferCode(e.target.value.toUpperCase())}
                  placeholder="EX.: A7K9P2"
                  className="h-12 flex-1 rounded-xl border border-white/15 bg-black/35 px-3.5 font-mono text-base font-extrabold tracking-widest text-white uppercase outline-none focus:border-[#FFD130]"
                />
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-12 rounded-xl bg-[#FFD130] px-4 font-display text-xl font-extrabold text-[#09090B] active:scale-[0.96] disabled:opacity-60"
                >
                  ENTRAR
                </button>
              </div>
            </form>

            {/* Unassigned pre-created trios */}
            <section>
              <h2 className="mb-2.5 text-xs font-bold tracking-wider text-[#FFF4DB]/75 uppercase">
                Trios disponíveis para vincular ({unassignedTeams.length})
              </h2>
              {unassignedTeams.length === 0 ? (
                <div className="rounded-2xl border border-white/10 bg-black/25 p-5 text-center text-sm text-[#A8B8B2]">
                  Nenhum trio livre no momento. Crie um novo trio na aba ao lado ou use o código do coach.
                </div>
              ) : (
                <ul className="space-y-2.5">
                  {unassignedTeams.map((team) => (
                    <li
                      key={team.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#092D26]/60 p-3.5"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <TeamBadge color={team.color} icon={team.icon} />
                        <div className="min-w-0">
                          <p className="truncate font-display text-2xl leading-none font-extrabold text-white">
                            {team.name}
                          </p>
                          <p className="mt-1 truncate text-xs text-[#A8B8B2]">
                            {team.members.join(' · ')}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => void handleJoinTeam(team.id)}
                        className="h-11 shrink-0 rounded-xl bg-[#FFD130] px-3.5 text-xs font-extrabold text-[#09090B] active:scale-[0.95] disabled:opacity-60"
                      >
                        Vincular
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
