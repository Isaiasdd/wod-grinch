// Public frontend types — strictly spoiler-free.
// Any post-closing stage copy, movement names, and artwork come dynamically from the server.

export type EventMode = 'live' | 'rehearsal';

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

export interface PublicTeam {
  id: string;
  name: string;
  members: [string, string, string];
  color: string;
  icon: string;
  hasDevice: boolean;
  startedAt: string | null;
  act1Status: ActStatus;
  act1CompletedAt: string | null;
  act1ElapsedMs: number | null;
  act2Presents: number;
  act2Rank: number;
  act2Status: ActStatus;
  act2CompletedAt: string | null;
  act2ElapsedMs: number | null;
  act2StealUsed: boolean;
  act3Status: ActStatus;
  act3CompletedAt: string | null;
  act3ElapsedMs: number | null;
  canUndo: boolean;
}

export interface ActiveTheft {
  id: string;
  thiefTeamId: string;
  thiefTeamName: string;
  targetTeamId: string;
  targetTeamName: string;
  startedAt: string;
  expiresAt: string;
}

export interface ClosingCard {
  headline: string;
  body: string;
  signature: string;
}

export interface BonusTeamProgress {
  teamId: string;
  name: string;
  color: string;
  icon: string;
  presents: number;
  target: number;
  remaining: number;
  completedReps: number;
  status: ActStatus;
  finishOrder: number | null;
  completedAt: string | null;
  elapsedMs: number | null;
}

export interface BonusStagePayload {
  stageTitle: string;
  tvHeading: string;
  movementName: string;
  revealLines: string[];
  completeTitle: string;
  completeSubtitle: string;
  completeButtonLabel: string;
  waitingStartLabel: string;
  artUrl: string;
  skipTvAnimation: boolean;
  revealedAt: string | null;
  rule: {
    groupSize: number;
    repsPerGroup: number;
  };
  teams: BonusTeamProgress[];
}

export interface PublicEventState {
  mode: EventMode;
  version: number;
  serverTime: string;
  phase: PublicPhase;
  stageTitle: string;
  stageArt: string | null;
  boxTotalPresents: number;
  teams: PublicTeam[];
  activeThefts: ActiveTheft[];
  myTeamId: string | null;
  deviceTransferred: boolean;
  closingCard?: ClosingCard;
  bonusStage?: BonusStagePayload;
}

export interface QueuedCounterOp {
  opId: string;
  mode: EventMode;
  teamId: string;
  channel: 'act2' | 'bonus';
  kind: 'reps' | 'undo';
  delta?: number;
  createdAt: number;
}

export const TEAM_COLOR_CHOICES = [
  { hex: '#FFD130', label: 'Amarelo Echo' },
  { hex: '#E03E32', label: 'Vermelho Natal' },
  { hex: '#34D399', label: 'Verde Pinheiro' },
  { hex: '#60A5FA', label: 'Azul Gelo' },
  { hex: '#F59E0B', label: 'Âmbar' },
  { hex: '#EC4899', label: 'Magenta' },
  { hex: '#A78BFA', label: 'Violeta' },
  { hex: '#2DD4BF', label: 'Turquesa' },
] as const;

export const TEAM_ICON_CHOICES = [
  { id: 'gift', label: 'Presente' },
  { id: 'tree', label: 'Pinheiro' },
  { id: 'star', label: 'Estrela' },
  { id: 'snowflake', label: 'Neve' },
  { id: 'flame', label: 'Fogo' },
  { id: 'dumbbell', label: 'Halter' },
  { id: 'trophy', label: 'Troféu' },
  { id: 'zap', label: 'Raio' },
  { id: 'bell', label: 'Sino' },
  { id: 'crown', label: 'Coroa' },
] as const;

export const ACT2_MOTIVATIONAL_MESSAGES = [
  '🎁 Quanto mais presentes, melhor!',
  '😈 Não tenha piedade!',
  '🏆 O primeiro colocado terá uma recompensa especial!',
  '💚 O Grinch está orgulhoso de vocês!',
  '🎅 Cada repetição será recompensada!',
  '📈 Todo esforço será devidamente reconhecido!',
] as const;
