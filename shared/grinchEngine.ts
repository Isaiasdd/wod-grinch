// Server-only authoritative domain engine for Echo Box • O Grinch.
// NEVER import this module from public frontend bundles.

export type EventMode = 'live' | 'rehearsal';

export type InternalPhase =
  | 'lobby'
  | 'act1_open'
  | 'act1_closed'
  | 'act2_open'
  | 'act2_closed'
  | 'act3_open'
  | 'act3_closed'
  | 'act4_revealed'
  | 'act4_open'
  | 'act4_closed';

export type PublicPhase =
  | 'lobby'
  | 'act1_open'
  | 'act1_closed'
  | 'act2_open'
  | 'act2_closed'
  | 'act3_open'
  | 'act3_closed'
  | 'bonus_preview'
  | 'bonus_open'
  | 'bonus_closed';

export type ActStatus = 'pending' | 'completed' | 'time_capped';
export type TheftStatus = 'active' | 'expired' | 'cancelled' | 'ended_by_act_close';

export interface EventRow {
  mode: EventMode;
  state_version: number;
  phase: InternalPhase;
  conversion_group_size: number;
  conversion_reps_per_group: number;
  revealed_at: string | null;
  revealed_group_size: number | null;
  revealed_reps_per_group: number | null;
  reveal_skip_tv_animation: boolean;
  act1_opened_at: string | null;
  act1_closed_at: string | null;
  act2_opened_at: string | null;
  act2_closed_at: string | null;
  act3_opened_at: string | null;
  act3_closed_at: string | null;
  act4_opened_at: string | null;
  act4_closed_at: string | null;
  updated_at: string;
}

export interface TeamRow {
  id: string;
  mode: EventMode;
  name: string;
  members: [string, string, string];
  color: string;
  icon: string;
  device_token: string | null;
  transfer_code: string;
  started_at: string | null;
  act1_status: ActStatus;
  act1_completed_at: string | null;
  act1_elapsed_ms: number | null;
  act2_wall_balls: number;
  act2_frozen_wall_balls: number | null;
  act2_status: ActStatus;
  act2_completed_at: string | null;
  act2_elapsed_ms: number | null;
  act2_steal_used: boolean;
  act3_status: ActStatus;
  act3_completed_at: string | null;
  act3_elapsed_ms: number | null;
  act4_target: number | null;
  act4_remaining: number | null;
  act4_status: ActStatus;
  act4_completed_at: string | null;
  act4_elapsed_ms: number | null;
  act4_finish_order: number | null;
  created_at: string;
  updated_at: string;
}

export interface TheftRow {
  id: string;
  mode: EventMode;
  thief_team_id: string;
  target_team_id: string;
  status: TheftStatus;
  started_at: string;
  expires_at: string;
  ended_at: string | null;
}

export interface OperationRow {
  id: string;
  mode: EventMode;
  team_id: string;
  op_id: string;
  act: 2 | 4;
  op_type: 'increment' | 'decrement' | 'undo';
  requested_delta: number;
  applied_delta: number;
  value_after: number;
  undone_by_op_id: string | null;
  created_at: string;
}

export interface AuditLogRow {
  id: string;
  mode: EventMode;
  action: string;
  team_id: string | null;
  team_name: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export const TEAM_COLORS = [
  '#FFD130',
  '#E03E32',
  '#34D399',
  '#60A5FA',
  '#F59E0B',
  '#EC4899',
  '#A78BFA',
  '#2DD4BF',
] as const;

export const TEAM_ICONS = [
  'gift',
  'tree',
  'star',
  'snowflake',
  'flame',
  'dumbbell',
  'trophy',
  'zap',
  'bell',
  'crown',
] as const;

export const CLOSING_CARD = {
  headline: '🎄 FELIZ NATAL!',
  body: 'Obrigado por participar do nosso treino especial.',
  signature: 'Família Echo Box 💛',
} as const;

export const REVEAL_PAYLOAD_COPY = {
  stageTitle: 'Ato 4 • Devolvendo o Natal',
  tvHeading: 'HORA DE DEVOLVER OS PRESENTES',
  movementName: 'Double DB Devil Press',
  revealLines: [
    'O Grinch se arrependeu...',
    'E agora vocês também vão se arrepender.',
    'DEVOLVAM OS PRESENTES!',
  ],
  completeTitle: 'MISSÃO CUMPRIDA!',
  completeSubtitle: 'Você salvou o Natal! 🎄',
  completeButtonLabel: 'CONCLUIR ATO 4',
  waitingStartLabel: 'Aguardando o coach liberar o início...',
} as const;

export function isRevealedPhase(phase: InternalPhase): boolean {
  return phase === 'act4_revealed' || phase === 'act4_open' || phase === 'act4_closed';
}

export function computeDevilPressTarget(
  wallBalls: number,
  groupSize = 10,
  repsPerGroup = 2,
): number {
  const safeWb = Math.max(0, Math.floor(wallBalls));
  const safeGroup = Math.max(1, Math.floor(groupSize));
  const safeReps = Math.max(1, Math.floor(repsPerGroup));
  if (safeWb === 0) return 0;
  return Math.ceil(safeWb / safeGroup) * safeReps;
}

export function getEffectiveAct2Presents(team: TeamRow, phase: InternalPhase): number {
  if (
    phase === 'act2_closed' ||
    phase === 'act3_open' ||
    phase === 'act3_closed' ||
    isRevealedPhase(phase)
  ) {
    return team.act2_frozen_wall_balls ?? team.act2_wall_balls;
  }
  return team.act2_wall_balls;
}

export interface RankedTeamEntry {
  team: TeamRow;
  presents: number;
  rank: number;
}

/**
 * Competition ranking for Act 2 Stolen Presents:
 * - Descending presents
 * - Equal presents share the exact same rank (1, 1, 3...)
 * - Ties sorted alphabetically (pt-BR)
 * Used identically by TV and Athlete phone.
 */
export function rankTeamsByPresents(teams: TeamRow[], phase: InternalPhase): RankedTeamEntry[] {
  const withPresents = teams.map((team) => ({
    team,
    presents: getEffectiveAct2Presents(team, phase),
  }));

  withPresents.sort((a, b) => {
    if (b.presents !== a.presents) return b.presents - a.presents;
    return a.team.name.localeCompare(b.team.name, 'pt-BR', { sensitivity: 'base' });
  });

  const ranked: RankedTeamEntry[] = [];
  let prevPresents: number | null = null;
  let currentRank = 0;

  for (let i = 0; i < withPresents.length; i++) {
    const item = withPresents[i];
    if (prevPresents === null || item.presents !== prevPresents) {
      currentRank = i + 1;
      prevPresents = item.presents;
    }
    ranked.push({
      team: item.team,
      presents: item.presents,
      rank: currentRank,
    });
  }

  return ranked;
}

export function toPublicPhase(phase: InternalPhase): PublicPhase {
  switch (phase) {
    case 'act4_revealed':
      return 'bonus_preview';
    case 'act4_open':
      return 'bonus_open';
    case 'act4_closed':
      return 'bonus_closed';
    default:
      return phase;
  }
}

export function getPublicStageMeta(phase: InternalPhase): {
  title: string;
  art: string | null;
} {
  switch (phase) {
    case 'lobby':
      return { title: 'O Grinch — Como o Echo roubou o Natal', art: './art-a.jpg' };
    case 'act1_open':
    case 'act1_closed':
      return { title: 'Ato 1 • Sozinho na Montanha', art: './art-a.jpg' };
    case 'act2_open':
    case 'act2_closed':
      return { title: 'Ato 2 • Roubando o Natal', art: './art-b.jpg' };
    case 'act3_open':
    case 'act3_closed':
      return { title: 'Ato 3 • O Coração Cresceu', art: './art-c.jpg' };
    case 'act4_revealed':
    case 'act4_open':
    case 'act4_closed':
      return { title: REVEAL_PAYLOAD_COPY.stageTitle, art: null };
  }
}

export function canTeamUndo(
  operations: OperationRow[],
  teamId: string,
  act: 2 | 4,
): boolean {
  let latest: OperationRow | null = null;
  for (const op of operations) {
    if (op.team_id !== teamId || op.act !== act) continue;
    if (!latest || op.created_at > latest.created_at || (op.created_at === latest.created_at && op.id > latest.id)) {
      latest = op;
    }
  }
  if (!latest) return false;
  return latest.op_type !== 'undo' && latest.undone_by_op_id === null;
}

export function buildPublicState(params: {
  event: EventRow;
  teams: TeamRow[];
  thefts: TheftRow[];
  operations: OperationRow[];
  deviceToken: string | null;
  claimedTeamId: string | null;
  apiBasePath: string;
  nowIso: string;
}): Record<string, unknown> {
  const { event, teams, thefts, operations, deviceToken, claimedTeamId, apiBasePath, nowIso } = params;
  const nowMs = Date.parse(nowIso);
  const revealed = isRevealedPhase(event.phase);

  const ranked = rankTeamsByPresents(teams, event.phase);
  const rankMap = new Map<string, { rank: number; presents: number }>();
  let boxTotalPresents = 0;
  for (const r of ranked) {
    rankMap.set(r.team.id, { rank: r.rank, presents: r.presents });
    boxTotalPresents += r.presents;
  }

  const teamNameMap = new Map<string, string>();
  for (const t of teams) teamNameMap.set(t.id, t.name);

  const activeThefts = thefts
    .filter((th) => th.status === 'active' && Date.parse(th.expires_at) > nowMs)
    .map((th) => ({
      id: th.id,
      thiefTeamId: th.thief_team_id,
      thiefTeamName: teamNameMap.get(th.thief_team_id) ?? 'Trio',
      targetTeamId: th.target_team_id,
      targetTeamName: teamNameMap.get(th.target_team_id) ?? 'Trio',
      startedAt: th.started_at,
      expiresAt: th.expires_at,
    }));

  const myTeam = deviceToken
    ? teams.find((t) => t.device_token === deviceToken) ?? null
    : null;

  let deviceTransferred = false;
  if (!myTeam && claimedTeamId) {
    const previouslyClaimed = teams.find((t) => t.id === claimedTeamId);
    if (previouslyClaimed && previouslyClaimed.device_token !== deviceToken) {
      deviceTransferred = true;
    }
  }

  const activeActForUndo: 2 | 4 | null =
    event.phase === 'act4_open'
      ? 4
      : !revealed && event.phase !== 'act2_closed'
        ? 2
        : null;

  const publicTeams = ranked.map(({ team, presents, rank }) => ({
    id: team.id,
    name: team.name,
    members: team.members,
    color: team.color,
    icon: team.icon,
    hasDevice: Boolean(team.device_token),
    startedAt: team.started_at,
    act1Status: team.act1_status,
    act1CompletedAt: team.act1_completed_at,
    act1ElapsedMs: team.act1_elapsed_ms,
    act2Presents: presents,
    act2Rank: rank,
    act2Status: team.act2_status,
    act2CompletedAt: team.act2_completed_at,
    act2ElapsedMs: team.act2_elapsed_ms,
    act2StealUsed: team.act2_steal_used,
    act3Status: team.act3_status,
    act3CompletedAt: team.act3_completed_at,
    act3ElapsedMs: team.act3_elapsed_ms,
    canUndo:
      myTeam?.id === team.id && activeActForUndo !== null
        ? canTeamUndo(operations, team.id, activeActForUndo)
        : false,
  }));

  const stageMeta = getPublicStageMeta(event.phase);

  const basePayload: Record<string, unknown> = {
    mode: event.mode,
    version: event.state_version,
    serverTime: nowIso,
    phase: toPublicPhase(event.phase),
    stageTitle: stageMeta.title,
    stageArt: stageMeta.art,
    boxTotalPresents,
    teams: publicTeams,
    activeThefts,
    myTeamId: myTeam?.id ?? null,
    deviceTransferred,
  };

  // Show warm final-looking closing card once a trio finishes Act 3 (before Act 4 is released)
  if (!revealed) {
    basePayload.closingCard = CLOSING_CARD;
  }

  // STRICT ANTI-SPOILER GATE:
  // Attach bonusStage ONLY when the coach has explicitly revealed Act 4.
  if (revealed) {
    const bonusTeams = [...teams]
      .sort((a, b) => {
        // Completed teams first by finish order; then by lowest remaining reps; then alphabetical
        const aDone = a.act4_status === 'completed';
        const bDone = b.act4_status === 'completed';
        if (aDone && !bDone) return -1;
        if (!aDone && bDone) return 1;
        if (aDone && bDone) {
          return (a.act4_finish_order ?? 999) - (b.act4_finish_order ?? 999);
        }
        const aPct = (a.act4_target ?? 0) > 0
          ? ((a.act4_target ?? 0) - (a.act4_remaining ?? 0)) / (a.act4_target ?? 1)
          : 1;
        const bPct = (b.act4_target ?? 0) > 0
          ? ((b.act4_target ?? 0) - (b.act4_remaining ?? 0)) / (b.act4_target ?? 1)
          : 1;
        if (bPct !== aPct) return bPct - aPct;
        const aRem = a.act4_remaining ?? 0;
        const bRem = b.act4_remaining ?? 0;
        if (aRem !== bRem) return aRem - bRem;
        return a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' });
      })
      .map((team) => {
        const presents = getEffectiveAct2Presents(team, event.phase);
        const target = team.act4_target ?? 0;
        const remaining = team.act4_remaining ?? 0;
        const completedReps = Math.max(0, target - remaining);
        return {
          teamId: team.id,
          name: team.name,
          color: team.color,
          icon: team.icon,
          presents,
          target,
          remaining,
          completedReps,
          status: team.act4_status,
          finishOrder: team.act4_finish_order,
          completedAt: team.act4_completed_at,
          elapsedMs: team.act4_elapsed_ms,
        };
      });

    const artVersion = encodeURIComponent(event.revealed_at ?? String(event.state_version));
    basePayload.bonusStage = {
      stageTitle: REVEAL_PAYLOAD_COPY.stageTitle,
      tvHeading: REVEAL_PAYLOAD_COPY.tvHeading,
      movementName: REVEAL_PAYLOAD_COPY.movementName,
      revealLines: REVEAL_PAYLOAD_COPY.revealLines,
      completeTitle: REVEAL_PAYLOAD_COPY.completeTitle,
      completeSubtitle: REVEAL_PAYLOAD_COPY.completeSubtitle,
      completeButtonLabel: REVEAL_PAYLOAD_COPY.completeButtonLabel,
      waitingStartLabel: REVEAL_PAYLOAD_COPY.waitingStartLabel,
      artUrl: `${apiBasePath}/media/stage-art?mode=${event.mode}&v=${artVersion}`,
      skipTvAnimation: event.reveal_skip_tv_animation,
      revealedAt: event.revealed_at,
      rule: {
        groupSize: event.revealed_group_size ?? event.conversion_group_size,
        repsPerGroup: event.revealed_reps_per_group ?? event.conversion_reps_per_group,
      },
      teams: bonusTeams,
    };
  }

  return basePayload;
}

export function buildAdminState(params: {
  event: EventRow;
  teams: TeamRow[];
  thefts: TheftRow[];
  auditLogs: AuditLogRow[];
  nowIso: string;
}): Record<string, unknown> {
  const { event, teams, thefts, auditLogs, nowIso } = params;
  const nowMs = Date.parse(nowIso);
  const ranked = rankTeamsByPresents(teams, event.phase);
  const teamNameMap = new Map<string, string>();
  for (const t of teams) teamNameMap.set(t.id, t.name);

  const activeThefts = thefts
    .filter((th) => th.status === 'active' && Date.parse(th.expires_at) > nowMs)
    .map((th) => ({
      id: th.id,
      thiefTeamId: th.thief_team_id,
      thiefTeamName: teamNameMap.get(th.thief_team_id) ?? 'Trio',
      targetTeamId: th.target_team_id,
      targetTeamName: teamNameMap.get(th.target_team_id) ?? 'Trio',
      startedAt: th.started_at,
      expiresAt: th.expires_at,
    }));

  const teamRows = ranked.map(({ team, presents, rank }) => {
    const previewTarget = isRevealedPhase(event.phase)
      ? (team.act4_target ?? 0)
      : computeDevilPressTarget(
          presents,
          event.conversion_group_size,
          event.conversion_reps_per_group,
        );
    return {
      id: team.id,
      name: team.name,
      members: team.members,
      color: team.color,
      icon: team.icon,
      hasDevice: Boolean(team.device_token),
      transferCode: team.transfer_code,
      startedAt: team.started_at,
      act1Status: team.act1_status,
      act1ElapsedMs: team.act1_elapsed_ms,
      act2WallBalls: team.act2_wall_balls,
      act2FrozenWallBalls: team.act2_frozen_wall_balls,
      act2EffectivePresents: presents,
      act2Rank: rank,
      act2Status: team.act2_status,
      act2ElapsedMs: team.act2_elapsed_ms,
      act2StealUsed: team.act2_steal_used,
      act3Status: team.act3_status,
      act3ElapsedMs: team.act3_elapsed_ms,
      act4PreviewTarget: previewTarget,
      act4Target: team.act4_target,
      act4Remaining: team.act4_remaining,
      act4Status: team.act4_status,
      act4ElapsedMs: team.act4_elapsed_ms,
      act4FinishOrder: team.act4_finish_order,
    };
  });

  const boxTotalPresents = teamRows.reduce((sum, t) => sum + t.act2EffectivePresents, 0);

  return {
    mode: event.mode,
    version: event.state_version,
    serverTime: nowIso,
    phase: event.phase,
    revealed: isRevealedPhase(event.phase),
    revealedAt: event.revealed_at,
    revealSkipTvAnimation: event.reveal_skip_tv_animation,
    conversion: {
      groupSize: event.conversion_group_size,
      repsPerGroup: event.conversion_reps_per_group,
      appliedGroupSize: event.revealed_group_size,
      appliedRepsPerGroup: event.revealed_reps_per_group,
    },
    boxTotalPresents,
    teams: teamRows,
    activeThefts,
    auditLogs: auditLogs.slice(0, 60).map((log) => ({
      id: log.id,
      action: log.action,
      teamId: log.team_id,
      teamName: log.team_name,
      details: log.details,
      createdAt: log.created_at,
    })),
  };
}

export function generateTransferCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

export function normalizeMembers(raw: unknown): [string, string, string] | null {
  if (!Array.isArray(raw) || raw.length !== 3) return null;
  const cleaned = raw.map((m) => (typeof m === 'string' ? m.trim() : ''));
  if (cleaned.some((m) => m.length < 1 || m.length > 50)) return null;
  return [cleaned[0], cleaned[1], cleaned[2]];
}
