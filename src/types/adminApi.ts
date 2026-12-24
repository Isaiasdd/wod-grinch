import type { ActStatus, ActiveTheft, EventMode } from './publicApi';

export type AdminPhase =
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

export interface AdminTeamRow {
  id: string;
  name: string;
  members: [string, string, string];
  color: string;
  icon: string;
  hasDevice: boolean;
  transferCode: string;
  startedAt: string | null;
  act1Status: ActStatus;
  act1ElapsedMs: number | null;
  act2WallBalls: number;
  act2FrozenWallBalls: number | null;
  act2EffectivePresents: number;
  act2Rank: number;
  act2Status: ActStatus;
  act2ElapsedMs: number | null;
  act2StealUsed: boolean;
  act3Status: ActStatus;
  act3ElapsedMs: number | null;
  act4PreviewTarget: number;
  act4Target: number | null;
  act4Remaining: number | null;
  act4Status: ActStatus;
  act4ElapsedMs: number | null;
  act4FinishOrder: number | null;
}

export interface AdminAuditLog {
  id: string;
  action: string;
  teamId: string | null;
  teamName: string | null;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface AdminEventState {
  mode: EventMode;
  version: number;
  serverTime: string;
  phase: AdminPhase;
  revealed: boolean;
  revealedAt: string | null;
  revealSkipTvAnimation: boolean;
  conversion: {
    groupSize: number;
    repsPerGroup: number;
    appliedGroupSize: number | null;
    appliedRepsPerGroup: number | null;
  };
  boxTotalPresents: number;
  teams: AdminTeamRow[];
  activeThefts: ActiveTheft[];
  auditLogs: AdminAuditLog[];
}
