import { useState, type FormEvent } from 'react';
import { ArrowRight, Users } from 'lucide-react';
import { registerTeamApi } from '../lib/api';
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

export function TrioOnboarding({ mode, onBound }: TrioOnboardingProps) {
  const [name, setName] = useState('');
  const [m1, setM1] = useState('');
  const [m2, setM2] = useState('');
  const [m3, setM3] = useState('');
  const [color, setColor] = useState<string>(TEAM_COLOR_CHOICES[0].hex);
  const [icon, setIcon] = useState<string>(TEAM_ICON_CHOICES[0].id);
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
            <p className="mt-0.5 text-xs font-medium text-[#A8B8B2]">
              Cadastre seu trio (1 celular por trio)
            </p>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-5 pt-3 pb-10">
        {errorMsg ? (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-[#E03E32]/60 bg-[#BC362B]/25 px-4 py-3 text-sm font-semibold text-white"
          >
            {errorMsg}
          </div>
        ) : null}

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
            <span>{submitting ? 'CADASTRANDO...' : 'CRIAR TRIO E ENTRAR'}</span>
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </button>
        </form>
      </main>
    </div>
  );
}
