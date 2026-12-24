import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildAdminState,
  buildPublicState,
  computeDevilPressTarget,
  generateTransferCode,
  isRevealedPhase,
  normalizeMembers,
  TEAM_COLORS,
  TEAM_ICONS,
  type AuditLogRow,
  type EventMode,
  type EventRow,
  type InternalPhase,
  type OperationRow,
  type TeamRow,
  type TheftRow,
} from '../shared/grinchEngine.ts';

interface AdminSessionRow {
  token_hash: string;
  label: string;
  created_at: string;
  expires_at: string;
}

interface StoreSnapshot {
  events: Record<EventMode, EventRow>;
  teams: TeamRow[];
  thefts: TheftRow[];
  operations: OperationRow[];
  adminSessions: AdminSessionRow[];
  auditLogs: AuditLogRow[];
}

export interface ApiResult<T = Record<string, unknown>> {
  status: number;
  body: T;
  mutatedMode?: EventMode;
}

function makeDefaultEvent(mode: EventMode, nowIso: string): EventRow {
  return {
    mode,
    state_version: 1,
    phase: 'lobby',
    conversion_group_size: 10,
    conversion_reps_per_group: 2,
    revealed_at: null,
    revealed_group_size: null,
    revealed_reps_per_group: null,
    reveal_skip_tv_animation: false,
    act1_opened_at: null,
    act1_closed_at: null,
    act2_opened_at: null,
    act2_closed_at: null,
    act3_opened_at: null,
    act3_closed_at: null,
    act4_opened_at: null,
    act4_closed_at: null,
    updated_at: nowIso,
  };
}

function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export class GrinchLocalStore {
  private data: StoreSnapshot;
  private persistPath: string | null;
  private coachPin: string;
  private nowFn: () => number;

  constructor(options?: {
    persistPath?: string | null;
    coachPin?: string;
    nowFn?: () => number;
  }) {
    this.persistPath = options?.persistPath ?? null;
    this.coachPin = options?.coachPin ?? process.env.GRINCH_COACH_PIN ?? 'ECHO2026';
    this.nowFn = options?.nowFn ?? (() => Date.now());

    const nowIso = this.nowIso();
    this.data = {
      events: {
        live: makeDefaultEvent('live', nowIso),
        rehearsal: makeDefaultEvent('rehearsal', nowIso),
      },
      teams: [],
      thefts: [],
      operations: [],
      adminSessions: [],
      auditLogs: [],
    };

    if (this.persistPath && fs.existsSync(this.persistPath)) {
      try {
        const raw = fs.readFileSync(this.persistPath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<StoreSnapshot>;
        if (parsed.events?.live && parsed.events?.rehearsal) {
          this.data = {
            events: parsed.events,
            teams: parsed.teams ?? [],
            thefts: parsed.thefts ?? [],
            operations: parsed.operations ?? [],
            adminSessions: parsed.adminSessions ?? [],
            auditLogs: parsed.auditLogs ?? [],
          };
        }
      } catch {
        // Start clean if persisted file is corrupt
      }
    }
  }

  private nowMs(): number {
    return this.nowFn();
  }

  private nowIso(): string {
    return new Date(this.nowMs()).toISOString();
  }

  private persist(): void {
    if (!this.persistPath) return;
    try {
      fs.mkdirSync(path.dirname(this.persistPath), { recursive: true });
      fs.writeFileSync(this.persistPath, JSON.stringify(this.data, null, 2), 'utf8');
    } catch {
      // Non-fatal in dev
    }
  }

  private bumpVersion(mode: EventMode): void {
    const ev = this.data.events[mode];
    ev.state_version += 1;
    ev.updated_at = this.nowIso();
  }

  private addAudit(
    mode: EventMode,
    action: string,
    details: Record<string, unknown> = {},
    team?: Pick<TeamRow, 'id' | 'name'> | null,
  ): void {
    this.data.auditLogs.unshift({
      id: crypto.randomUUID(),
      mode,
      action,
      team_id: team?.id ?? null,
      team_name: team?.name ?? null,
      details,
      created_at: this.nowIso(),
    });
    if (this.data.auditLogs.length > 300) {
      this.data.auditLogs = this.data.auditLogs.slice(0, 300);
    }
  }

  public expireThefts(mode: EventMode): number {
    const now = this.nowMs();
    let count = 0;
    for (const th of this.data.thefts) {
      if (th.mode === mode && th.status === 'active' && Date.parse(th.expires_at) <= now) {
        th.status = 'expired';
        th.ended_at = th.expires_at;
        count++;
      }
    }
    if (count > 0) {
      this.bumpVersion(mode);
      this.persist();
    }
    return count;
  }

  public isRevealed(mode: EventMode): boolean {
    return isRevealedPhase(this.data.events[mode].phase);
  }

  // ---- Auth ----
  public adminLogin(pin: string): ApiResult {
    const clean = typeof pin === 'string' ? pin.trim() : '';
    if (!clean || !safeEqual(clean, this.coachPin)) {
      return { status: 401, body: { ok: false, error: 'PIN do coach inválido.' } };
    }
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = sha256(rawToken);
    const now = this.nowMs();
    this.data.adminSessions = this.data.adminSessions.filter(
      (s) => Date.parse(s.expires_at) > now,
    );
    this.data.adminSessions.push({
      token_hash: tokenHash,
      label: 'Coach',
      created_at: new Date(now).toISOString(),
      expires_at: new Date(now + 16 * 60 * 60 * 1000).toISOString(),
    });
    this.persist();
    return { status: 200, body: { ok: true, token: rawToken } };
  }

  public verifyAdminToken(token: string | null): boolean {
    if (!token) return false;
    const hash = sha256(token);
    const now = this.nowMs();
    return this.data.adminSessions.some(
      (s) => s.token_hash === hash && Date.parse(s.expires_at) > now,
    );
  }

  public adminLogout(token: string | null): ApiResult {
    if (token) {
      const hash = sha256(token);
      this.data.adminSessions = this.data.adminSessions.filter((s) => s.token_hash !== hash);
      this.persist();
    }
    return { status: 200, body: { ok: true } };
  }

  // ---- Public Reads ----
  public getPublicState(
    mode: EventMode,
    deviceToken: string | null,
    claimedTeamId: string | null,
    apiBasePath: string,
  ): ApiResult {
    this.expireThefts(mode);
    const event = this.data.events[mode];
    const teams = this.data.teams.filter((t) => t.mode === mode);
    const thefts = this.data.thefts.filter((th) => th.mode === mode);
    const operations = this.data.operations.filter((op) => op.mode === mode);
    const payload = buildPublicState({
      event,
      teams,
      thefts,
      operations,
      deviceToken,
      claimedTeamId,
      apiBasePath,
      nowIso: this.nowIso(),
    });
    return { status: 200, body: payload };
  }

  public getAdminState(mode: EventMode): ApiResult {
    this.expireThefts(mode);
    const event = this.data.events[mode];
    const teams = this.data.teams.filter((t) => t.mode === mode);
    const thefts = this.data.thefts.filter((th) => th.mode === mode);
    const auditLogs = this.data.auditLogs.filter((l) => l.mode === mode);
    return {
      status: 200,
      body: buildAdminState({
        event,
        teams,
        thefts,
        auditLogs,
        nowIso: this.nowIso(),
      }),
    };
  }

  // ---- Team Registration & Device Binding ----
  public registerTeam(
    mode: EventMode,
    deviceToken: string | null,
    input: { name?: unknown; members?: unknown; color?: unknown; icon?: unknown },
    isAdmin = false,
  ): ApiResult {
    const event = this.data.events[mode];
    if (!isAdmin && isRevealedPhase(event.phase)) {
      return {
        status: 403,
        body: { ok: false, error: 'Novos cadastros encerrados nesta etapa.' },
      };
    }

    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (name.length < 2 || name.length > 60) {
      return {
        status: 400,
        body: { ok: false, error: 'Nome do trio deve ter entre 2 e 60 caracteres.' },
      };
    }

    const members = normalizeMembers(input.members);
    if (!members) {
      return {
        status: 400,
        body: { ok: false, error: 'Informe os 3 integrantes do trio.' },
      };
    }

    const duplicate = this.data.teams.some(
      (t) => t.mode === mode && t.name.toLowerCase() === name.toLowerCase(),
    );
    if (duplicate) {
      return { status: 409, body: { ok: false, error: 'Já existe um trio com este nome.' } };
    }

    const color =
      typeof input.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(input.color)
        ? input.color
        : TEAM_COLORS[this.data.teams.length % TEAM_COLORS.length];
    const icon =
      typeof input.icon === 'string' && (TEAM_ICONS as readonly string[]).includes(input.icon)
        ? input.icon
        : TEAM_ICONS[this.data.teams.length % TEAM_ICONS.length];

    if (!isAdmin) {
      if (!deviceToken || deviceToken.length < 12) {
        return { status: 400, body: { ok: false, error: 'Token de dispositivo inválido.' } };
      }
      // Unbind this device from any previous team in this mode
      for (const t of this.data.teams) {
        if (t.mode === mode && t.device_token === deviceToken) {
          t.device_token = null;
        }
      }
    }

    let transferCode = generateTransferCode();
    while (
      this.data.teams.some(
        (t) => t.mode === mode && t.transfer_code.toUpperCase() === transferCode,
      )
    ) {
      transferCode = generateTransferCode();
    }

    const nowIso = this.nowIso();
    const team: TeamRow = {
      id: crypto.randomUUID(),
      mode,
      name,
      members,
      color,
      icon,
      device_token: isAdmin ? null : deviceToken,
      transfer_code: transferCode,
      started_at: null,
      act1_status: 'pending',
      act1_completed_at: null,
      act1_elapsed_ms: null,
      act2_wall_balls: 0,
      act2_frozen_wall_balls: null,
      act2_status: 'pending',
      act2_completed_at: null,
      act2_elapsed_ms: null,
      act2_steal_used: false,
      act3_status: 'pending',
      act3_completed_at: null,
      act3_elapsed_ms: null,
      act4_target: isRevealedPhase(event.phase) ? 0 : null,
      act4_remaining: isRevealedPhase(event.phase) ? 0 : null,
      act4_status: 'pending',
      act4_completed_at: null,
      act4_elapsed_ms: null,
      act4_finish_order: null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    this.data.teams.push(team);
    if (isAdmin) {
      this.addAudit(mode, 'create_team', { members, color, icon }, team);
    }
    this.bumpVersion(mode);
    this.persist();

    return {
      status: 201,
      body: { ok: true, teamId: team.id, transferCode: isAdmin ? team.transfer_code : undefined },
      mutatedMode: mode,
    };
  }

  public claimTeam(
    mode: EventMode,
    deviceToken: string | null,
    input: { teamId?: unknown; transferCode?: unknown },
  ): ApiResult {
    if (!deviceToken || deviceToken.length < 12) {
      return { status: 400, body: { ok: false, error: 'Token de dispositivo inválido.' } };
    }

    const code =
      typeof input.transferCode === 'string' ? input.transferCode.trim().toUpperCase() : '';
    const teamId = typeof input.teamId === 'string' ? input.teamId.trim() : '';

    let target: TeamRow | undefined;
    if (code) {
      target = this.data.teams.find(
        (t) => t.mode === mode && t.transfer_code.toUpperCase() === code,
      );
      if (!target) {
        return {
          status: 404,
          body: { ok: false, error: 'Código de transferência não encontrado.' },
        };
      }
      // If using coach's transfer code, rotate code after claim so it cannot be reused unexpectedly
      if (target.device_token && target.device_token !== deviceToken) {
        // Allow transfer via code!
      }
      target.transfer_code = generateTransferCode();
    } else if (teamId) {
      target = this.data.teams.find((t) => t.mode === mode && t.id === teamId);
      if (!target) {
        return { status: 404, body: { ok: false, error: 'Trio não encontrado.' } };
      }
      if (target.device_token && target.device_token !== deviceToken) {
        return {
          status: 409,
          body: {
            ok: false,
            error:
              'Este trio já está vinculado a outro celular. Peça ao coach para transferir o controle.',
          },
        };
      }
    } else {
      return {
        status: 400,
        body: { ok: false, error: 'Selecione um trio ou informe o código de transferência.' },
      };
    }

    // Release any previous team bound to this device in this mode
    for (const t of this.data.teams) {
      if (t.mode === mode && t.device_token === deviceToken && t.id !== target.id) {
        t.device_token = null;
      }
    }

    target.device_token = deviceToken;
    target.updated_at = this.nowIso();
    this.bumpVersion(mode);
    this.persist();

    return { status: 200, body: { ok: true, teamId: target.id }, mutatedMode: mode };
  }

  // ---- Athlete Act Actions ----
  public startTeam(mode: EventMode, teamId: string, deviceToken: string | null): ApiResult {
    const team = this.data.teams.find((t) => t.mode === mode && t.id === teamId);
    if (!team) {
      return { status: 404, body: { ok: false, code: 'TEAM_NOT_FOUND', error: 'Trio não encontrado.' } };
    }
    if (!deviceToken || team.device_token !== deviceToken) {
      return {
        status: 403,
        body: { ok: false, code: 'DEVICE_MISMATCH', error: 'Este celular não tem controle ativo deste trio.' },
      };
    }
    if (team.started_at) {
      return { status: 200, body: { ok: true, startedAt: team.started_at, alreadyStarted: true } };
    }
    const nowIso = this.nowIso();
    team.started_at = nowIso;
    team.updated_at = nowIso;
    this.bumpVersion(mode);
    this.persist();
    return { status: 200, body: { ok: true, startedAt: nowIso, alreadyStarted: false }, mutatedMode: mode };
  }

  public recordAct2Reps(
    mode: EventMode,
    teamId: string,
    deviceToken: string | null,
    opId: string,
    delta: number,
  ): ApiResult {
    this.expireThefts(mode);

    if (delta !== 1 && delta !== 5 && delta !== 10) {
      return { status: 400, body: { ok: false, code: 'INVALID_DELTA', error: 'Incremento inválido.' } };
    }
    if (!opId || opId.length < 4) {
      return { status: 400, body: { ok: false, code: 'INVALID_OP', error: 'opId obrigatório.' } };
    }

    const existing = this.data.operations.find((o) => o.mode === mode && o.op_id === opId);
    if (existing) {
      return { status: 200, body: { ok: true, duplicate: true, valueAfter: existing.value_after } };
    }

    const event = this.data.events[mode];
    if (event.phase === 'act2_closed' || isRevealedPhase(event.phase)) {
      return {
        status: 409,
        body: { ok: false, code: 'ACT_CLOSED', error: 'O Ato 2 está encerrado.' },
      };
    }

    const team = this.data.teams.find((t) => t.mode === mode && t.id === teamId);
    if (!team) {
      return { status: 404, body: { ok: false, code: 'TEAM_NOT_FOUND', error: 'Trio não encontrado.' } };
    }
    if (!deviceToken || team.device_token !== deviceToken) {
      return {
        status: 403,
        body: { ok: false, code: 'DEVICE_MISMATCH', error: 'Este celular não tem controle ativo deste trio.' },
      };
    }
    if (team.act2_status !== 'pending') {
      return {
        status: 409,
        body: { ok: false, code: 'TEAM_COMPLETED', error: 'Seu trio já concluiu o Ato 2.' },
      };
    }

    const nowMs = this.nowMs();
    const isStolen = this.data.thefts.some(
      (th) =>
        th.mode === mode &&
        th.target_team_id === teamId &&
        th.status === 'active' &&
        Date.parse(th.expires_at) > nowMs,
    );
    if (isStolen) {
      return {
        status: 423,
        body: {
          ok: false,
          code: 'TARGET_LOCKED',
          error: 'Wall Balls suspensos enquanto seu atleta está roubado.',
        },
      };
    }

    team.act2_wall_balls += delta;
    if (!team.started_at) team.started_at = this.nowIso();
    team.updated_at = this.nowIso();

    this.data.operations.push({
      id: crypto.randomUUID(),
      mode,
      team_id: teamId,
      op_id: opId,
      act: 2,
      op_type: 'increment',
      requested_delta: delta,
      applied_delta: delta,
      value_after: team.act2_wall_balls,
      undone_by_op_id: null,
      created_at: this.nowIso(),
    });

    this.bumpVersion(mode);
    this.persist();

    return {
      status: 200,
      body: { ok: true, duplicate: false, valueAfter: team.act2_wall_balls, appliedDelta: delta },
      mutatedMode: mode,
    };
  }

  public recordAct4Reps(
    mode: EventMode,
    teamId: string,
    deviceToken: string | null,
    opId: string,
    delta: number,
  ): ApiResult {
    if (delta !== -1 && delta !== -2 && delta !== -5) {
      return { status: 400, body: { ok: false, code: 'INVALID_DELTA', error: 'Desconto inválido.' } };
    }
    if (!opId || opId.length < 4) {
      return { status: 400, body: { ok: false, code: 'INVALID_OP', error: 'opId obrigatório.' } };
    }

    const existing = this.data.operations.find((o) => o.mode === mode && o.op_id === opId);
    if (existing) {
      return { status: 200, body: { ok: true, duplicate: true, valueAfter: existing.value_after } };
    }

    const event = this.data.events[mode];
    if (event.phase !== 'act4_open') {
      return {
        status: 409,
        body: { ok: false, code: 'ACT_CLOSED', error: 'A contagem ainda não foi liberada pelo coach.' },
      };
    }

    const team = this.data.teams.find((t) => t.mode === mode && t.id === teamId);
    if (!team) {
      return { status: 404, body: { ok: false, code: 'TEAM_NOT_FOUND', error: 'Trio não encontrado.' } };
    }
    if (!deviceToken || team.device_token !== deviceToken) {
      return {
        status: 403,
        body: { ok: false, code: 'DEVICE_MISMATCH', error: 'Este celular não tem controle ativo deste trio.' },
      };
    }
    if (team.act4_status !== 'pending') {
      return {
        status: 409,
        body: { ok: false, code: 'TEAM_COMPLETED', error: 'Seu trio já concluiu esta etapa.' },
      };
    }

    const current = team.act4_remaining ?? 0;
    const drop = Math.min(current, Math.abs(delta));
    if (drop === 0) {
      return { status: 200, body: { ok: true, duplicate: false, valueAfter: 0, appliedDelta: 0 } };
    }

    team.act4_remaining = current - drop;
    team.updated_at = this.nowIso();

    this.data.operations.push({
      id: crypto.randomUUID(),
      mode,
      team_id: teamId,
      op_id: opId,
      act: 4,
      op_type: 'decrement',
      requested_delta: delta,
      applied_delta: -drop,
      value_after: team.act4_remaining,
      undone_by_op_id: null,
      created_at: this.nowIso(),
    });

    this.bumpVersion(mode);
    this.persist();

    return {
      status: 200,
      body: { ok: true, duplicate: false, valueAfter: team.act4_remaining, appliedDelta: -drop },
      mutatedMode: mode,
    };
  }

  public undoLastAction(
    mode: EventMode,
    teamId: string,
    deviceToken: string | null,
    opId: string,
    act: 2 | 4,
  ): ApiResult {
    this.expireThefts(mode);
    if (!opId || opId.length < 4) {
      return { status: 400, body: { ok: false, code: 'INVALID_OP', error: 'opId obrigatório.' } };
    }

    const existing = this.data.operations.find((o) => o.mode === mode && o.op_id === opId);
    if (existing) {
      return { status: 200, body: { ok: true, duplicate: true, valueAfter: existing.value_after } };
    }

    const event = this.data.events[mode];
    if (
      (act === 2 && (event.phase === 'act2_closed' || isRevealedPhase(event.phase))) ||
      (act === 4 && event.phase !== 'act4_open')
    ) {
      return { status: 409, body: { ok: false, code: 'ACT_CLOSED', error: 'Esta etapa está encerrada.' } };
    }

    const team = this.data.teams.find((t) => t.mode === mode && t.id === teamId);
    if (!team) {
      return { status: 404, body: { ok: false, code: 'TEAM_NOT_FOUND', error: 'Trio não encontrado.' } };
    }
    if (!deviceToken || team.device_token !== deviceToken) {
      return {
        status: 403,
        body: { ok: false, code: 'DEVICE_MISMATCH', error: 'Este celular não tem controle ativo deste trio.' },
      };
    }

    if (act === 2) {
      if (team.act2_status !== 'pending') {
        return { status: 409, body: { ok: false, code: 'TEAM_COMPLETED', error: 'Seu trio já concluiu o Ato 2.' } };
      }
      const nowMs = this.nowMs();
      const isStolen = this.data.thefts.some(
        (th) =>
          th.mode === mode &&
          th.target_team_id === teamId &&
          th.status === 'active' &&
          Date.parse(th.expires_at) > nowMs,
      );
      if (isStolen) {
        return { status: 423, body: { ok: false, code: 'TARGET_LOCKED', error: 'Contagem suspensa durante o roubo.' } };
      }
    } else if (team.act4_status !== 'pending') {
      return { status: 409, body: { ok: false, code: 'TEAM_COMPLETED', error: 'Seu trio já concluiu esta etapa.' } };
    }

    const teamActOps = this.data.operations.filter(
      (o) => o.mode === mode && o.team_id === teamId && o.act === act,
    );
    const last = teamActOps[teamActOps.length - 1];
    if (!last || last.op_type === 'undo' || last.undone_by_op_id !== null) {
      return {
        status: 409,
        body: { ok: false, code: 'NOTHING_TO_UNDO', error: 'Não há ação recente para desfazer.' },
      };
    }

    let nextVal = 0;
    if (act === 2) {
      nextVal = Math.max(0, team.act2_wall_balls - last.applied_delta);
      team.act2_wall_balls = nextVal;
    } else {
      nextVal = Math.min(team.act4_target ?? 0, (team.act4_remaining ?? 0) - last.applied_delta);
      team.act4_remaining = nextVal;
    }
    team.updated_at = this.nowIso();
    last.undone_by_op_id = opId;

    this.data.operations.push({
      id: crypto.randomUUID(),
      mode,
      team_id: teamId,
      op_id: opId,
      act,
      op_type: 'undo',
      requested_delta: -last.applied_delta,
      applied_delta: -last.applied_delta,
      value_after: nextVal,
      undone_by_op_id: null,
      created_at: this.nowIso(),
    });

    this.bumpVersion(mode);
    this.persist();

    return {
      status: 200,
      body: { ok: true, duplicate: false, valueAfter: nextVal, restoredDelta: -last.applied_delta },
      mutatedMode: mode,
    };
  }

  public startTheft(
    mode: EventMode,
    thiefTeamId: string,
    targetTeamId: string,
    deviceToken: string | null,
  ): ApiResult {
    this.expireThefts(mode);
    if (thiefTeamId === targetTeamId) {
      return { status: 400, body: { ok: false, code: 'SELF_THEFT', error: 'Não é permitido roubar o próprio trio.' } };
    }

    const event = this.data.events[mode];
    if (event.phase === 'act2_closed' || isRevealedPhase(event.phase)) {
      return { status: 409, body: { ok: false, code: 'ACT_CLOSED', error: 'O roubo não está disponível nesta etapa.' } };
    }

    const thief = this.data.teams.find((t) => t.mode === mode && t.id === thiefTeamId);
    const target = this.data.teams.find((t) => t.mode === mode && t.id === targetTeamId);
    if (!thief || !target) {
      return { status: 404, body: { ok: false, code: 'TEAM_NOT_FOUND', error: 'Trio não encontrado.' } };
    }
    if (!deviceToken || thief.device_token !== deviceToken) {
      return {
        status: 403,
        body: { ok: false, code: 'DEVICE_MISMATCH', error: 'Este celular não tem controle ativo deste trio.' },
      };
    }
    if (thief.act2_status !== 'pending') {
      return { status: 409, body: { ok: false, code: 'THIEF_COMPLETED', error: 'Seu trio já concluiu o Ato 2.' } };
    }
    if (thief.act2_steal_used) {
      return {
        status: 409,
        body: { ok: false, code: 'STEAL_ALREADY_USED', error: 'Seu trio já utilizou o roubo de atleta no Ato 2.' },
      };
    }
    if (target.act2_status !== 'pending') {
      return { status: 409, body: { ok: false, code: 'TARGET_COMPLETED', error: 'Este trio já concluiu o Ato 2.' } };
    }

    const nowMs = this.nowMs();
    const targetBusy = this.data.thefts.some(
      (th) =>
        th.mode === mode &&
        th.target_team_id === targetTeamId &&
        th.status === 'active' &&
        Date.parse(th.expires_at) > nowMs,
    );
    if (targetBusy) {
      return {
        status: 409,
        body: {
          ok: false,
          code: 'TARGET_ALREADY_STOLEN',
          error: 'Este trio acabou de ser roubado por outro grupo. Seu direito de roubo foi preservado.',
        },
      };
    }

    const startedAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + 60_000).toISOString();
    const theft: TheftRow = {
      id: crypto.randomUUID(),
      mode,
      thief_team_id: thiefTeamId,
      target_team_id: targetTeamId,
      status: 'active',
      started_at: startedAt,
      expires_at: expiresAt,
      ended_at: null,
    };

    this.data.thefts.push(theft);
    thief.act2_steal_used = true;
    thief.updated_at = startedAt;
    this.bumpVersion(mode);
    this.persist();

    return {
      status: 200,
      body: { ok: true, theftId: theft.id, startedAt, expiresAt },
      mutatedMode: mode,
    };
  }

  public completeStage(
    mode: EventMode,
    teamId: string,
    deviceToken: string | null,
    stage: 'act1' | 'act2' | 'act3' | 'bonus',
  ): ApiResult {
    this.expireThefts(mode);
    const event = this.data.events[mode];
    const team = this.data.teams.find((t) => t.mode === mode && t.id === teamId);
    if (!team) {
      return { status: 404, body: { ok: false, code: 'TEAM_NOT_FOUND', error: 'Trio não encontrado.' } };
    }
    if (!deviceToken || team.device_token !== deviceToken) {
      return {
        status: 403,
        body: { ok: false, code: 'DEVICE_MISMATCH', error: 'Este celular não tem controle ativo deste trio.' },
      };
    }

    const nowIso = this.nowIso();
    const startedMs = team.started_at ? Date.parse(team.started_at) : this.nowMs();
    if (!team.started_at) team.started_at = nowIso;
    const elapsedMs = Math.max(0, this.nowMs() - startedMs);
    let finishOrder: number | null = null;

    if (stage === 'act1') {
      if (isRevealedPhase(event.phase)) {
        return { status: 409, body: { ok: false, code: 'ACT_CLOSED', error: 'O Ato 1 já foi encerrado.' } };
      }
      if (team.act1_status === 'completed') {
        return { status: 200, body: { ok: true, alreadyCompleted: true, elapsedMs: team.act1_elapsed_ms } };
      }
      team.act1_status = 'completed';
      team.act1_completed_at = nowIso;
      team.act1_elapsed_ms = elapsedMs;
    } else if (stage === 'act2') {
      if (event.phase === 'act2_closed' || isRevealedPhase(event.phase)) {
        return { status: 409, body: { ok: false, code: 'ACT_CLOSED', error: 'O Ato 2 já foi encerrado.' } };
      }
      if (team.act2_status === 'completed') {
        return { status: 200, body: { ok: true, alreadyCompleted: true, elapsedMs: team.act2_elapsed_ms } };
      }
      for (const th of this.data.thefts) {
        if (
          th.mode === mode &&
          th.status === 'active' &&
          (th.target_team_id === teamId || th.thief_team_id === teamId)
        ) {
          th.status = 'ended_by_act_close';
          th.ended_at = nowIso;
        }
      }
      team.act2_status = 'completed';
      team.act2_completed_at = nowIso;
      team.act2_elapsed_ms = elapsedMs;
      team.act2_frozen_wall_balls = team.act2_wall_balls;
    } else if (stage === 'act3') {
      if (isRevealedPhase(event.phase)) {
        return { status: 409, body: { ok: false, code: 'ACT_CLOSED', error: 'O Ato 3 já foi encerrado.' } };
      }
      if (team.act3_status === 'completed') {
        return { status: 200, body: { ok: true, alreadyCompleted: true, elapsedMs: team.act3_elapsed_ms } };
      }
      team.act3_status = 'completed';
      team.act3_completed_at = nowIso;
      team.act3_elapsed_ms = elapsedMs;
    } else if (stage === 'bonus') {
      if (event.phase !== 'act4_open') {
        return {
          status: 409,
          body: { ok: false, code: 'ACT_CLOSED', error: 'Esta etapa ainda não foi iniciada pelo coach.' },
        };
      }
      if (team.act4_status === 'completed') {
        return {
          status: 200,
          body: {
            ok: true,
            alreadyCompleted: true,
            finishOrder: team.act4_finish_order,
            elapsedMs: team.act4_elapsed_ms,
          },
        };
      }
      if ((team.act4_remaining ?? 0) > 0) {
        return {
          status: 409,
          body: { ok: false, code: 'REMAINING_NOT_ZERO', error: 'Zere as repetições restantes antes de concluir.' },
        };
      }
      const maxOrder = this.data.teams
        .filter((t) => t.mode === mode)
        .reduce((max, t) => Math.max(max, t.act4_finish_order ?? 0), 0);
      finishOrder = maxOrder + 1;
      team.act4_status = 'completed';
      team.act4_completed_at = nowIso;
      team.act4_elapsed_ms = elapsedMs;
      team.act4_finish_order = finishOrder;
    } else {
      return { status: 400, body: { ok: false, error: 'Etapa inválida.' } };
    }

    team.updated_at = nowIso;
    this.bumpVersion(mode);
    this.persist();
    return { status: 200, body: { ok: true, finishOrder, elapsedMs }, mutatedMode: mode };
  }

  // ---- Admin Controls ----
  public adminPhaseTransition(
    mode: EventMode,
    action:
      | 'open_act1'
      | 'close_act1'
      | 'open_act2'
      | 'close_act2'
      | 'open_act3'
      | 'close_act3'
      | 'start_act4'
      | 'close_act4',
  ): ApiResult {
    this.expireThefts(mode);
    const event = this.data.events[mode];
    const nowIso = this.nowIso();
    const modeTeams = this.data.teams.filter((t) => t.mode === mode);

    const nextPhaseMap: Record<typeof action, InternalPhase> = {
      open_act1: 'act1_open',
      close_act1: 'act1_closed',
      open_act2: 'act2_open',
      close_act2: 'act2_closed',
      open_act3: 'act3_open',
      close_act3: 'act3_closed',
      start_act4: 'act4_open',
      close_act4: 'act4_closed',
    };

    if (action === 'start_act4' && !isRevealedPhase(event.phase)) {
      return {
        status: 409,
        body: { ok: false, error: 'Revele o Ato Secreto antes de iniciar a contagem do Ato 4.' },
      };
    }
    if (action === 'close_act4' && event.phase !== 'act4_open') {
      return { status: 409, body: { ok: false, error: 'O Ato 4 não está aberto.' } };
    }

    if (action === 'close_act1') {
      for (const t of modeTeams) {
        if (t.act1_status === 'pending') t.act1_status = 'time_capped';
      }
      event.act1_closed_at = nowIso;
    } else if (action === 'open_act1') {
      event.act1_opened_at = event.act1_opened_at ?? nowIso;
    } else if (action === 'open_act2') {
      for (const t of modeTeams) {
        if (t.act1_status === 'pending') t.act1_status = 'time_capped';
      }
      event.act1_closed_at = event.act1_closed_at ?? nowIso;
      event.act2_opened_at = event.act2_opened_at ?? nowIso;
    } else if (action === 'close_act2') {
      for (const th of this.data.thefts) {
        if (th.mode === mode && th.status === 'active') {
          th.status = 'ended_by_act_close';
          th.ended_at = nowIso;
        }
      }
      for (const t of modeTeams) {
        if (t.act2_status === 'pending') t.act2_status = 'time_capped';
        t.act2_frozen_wall_balls = t.act2_wall_balls;
      }
      event.act2_closed_at = nowIso;
    } else if (action === 'open_act3') {
      for (const th of this.data.thefts) {
        if (th.mode === mode && th.status === 'active') {
          th.status = 'ended_by_act_close';
          th.ended_at = nowIso;
        }
      }
      for (const t of modeTeams) {
        if (t.act2_status === 'pending') t.act2_status = 'time_capped';
        if (t.act2_frozen_wall_balls === null) t.act2_frozen_wall_balls = t.act2_wall_balls;
      }
      event.act2_closed_at = event.act2_closed_at ?? nowIso;
      event.act3_opened_at = event.act3_opened_at ?? nowIso;
    } else if (action === 'close_act3') {
      for (const t of modeTeams) {
        if (t.act3_status === 'pending') t.act3_status = 'time_capped';
      }
      event.act3_closed_at = nowIso;
    } else if (action === 'start_act4') {
      event.act4_opened_at = event.act4_opened_at ?? nowIso;
    } else if (action === 'close_act4') {
      for (const t of modeTeams) {
        if (t.act4_status === 'pending') t.act4_status = 'time_capped';
      }
      event.act4_closed_at = nowIso;
    }

    event.phase = nextPhaseMap[action];
    this.addAudit(mode, `phase_${action}`, { phase: event.phase });
    this.bumpVersion(mode);
    this.persist();
    return { status: 200, body: { ok: true, phase: event.phase }, mutatedMode: mode };
  }

  public adminUpdateConversion(
    mode: EventMode,
    groupSize: number,
    repsPerGroup: number,
  ): ApiResult {
    const event = this.data.events[mode];
    if (event.revealed_at !== null) {
      return {
        status: 409,
        body: { ok: false, error: 'A regra de conversão não pode ser alterada após a revelação.' },
      };
    }
    if (
      !Number.isInteger(groupSize) ||
      groupSize <= 0 ||
      !Number.isInteger(repsPerGroup) ||
      repsPerGroup <= 0
    ) {
      return {
        status: 400,
        body: { ok: false, error: 'Tamanho do grupo e repetições por grupo devem ser inteiros positivos.' },
      };
    }

    event.conversion_group_size = groupSize;
    event.conversion_reps_per_group = repsPerGroup;
    this.addAudit(mode, 'update_conversion_rule', { groupSize, repsPerGroup });
    this.bumpVersion(mode);
    this.persist();
    return { status: 200, body: { ok: true, groupSize, repsPerGroup }, mutatedMode: mode };
  }

  public adminRevealSecret(mode: EventMode, startImmediately = true): ApiResult {
    const event = this.data.events[mode];
    const nowIso = this.nowIso();
    const nextPhase: InternalPhase = startImmediately ? 'act4_open' : 'act4_revealed';

    if (event.revealed_at !== null) {
      if (startImmediately && event.phase === 'act4_revealed') {
        event.phase = 'act4_open';
        event.act4_opened_at = event.act4_opened_at ?? nowIso;
        this.bumpVersion(mode);
        this.persist();
        return { status: 200, body: { ok: true, alreadyRevealed: true, phase: 'act4_open' }, mutatedMode: mode };
      }
      return { status: 200, body: { ok: true, alreadyRevealed: true, phase: event.phase } };
    }

    for (const th of this.data.thefts) {
      if (th.mode === mode && th.status === 'active') {
        th.status = 'ended_by_act_close';
        th.ended_at = nowIso;
      }
    }

    const modeTeams = this.data.teams.filter((t) => t.mode === mode);
    for (const t of modeTeams) {
      if (t.act2_status === 'pending') t.act2_status = 'time_capped';
      if (t.act2_frozen_wall_balls === null) t.act2_frozen_wall_balls = t.act2_wall_balls;
      if (t.act3_status === 'pending') t.act3_status = 'time_capped';
      const target = computeDevilPressTarget(
        t.act2_frozen_wall_balls,
        event.conversion_group_size,
        event.conversion_reps_per_group,
      );
      t.act4_target = target;
      t.act4_remaining = target;
      t.act4_status = 'pending';
      t.act4_completed_at = null;
      t.act4_finish_order = null;
      t.updated_at = nowIso;
    }

    event.phase = nextPhase;
    event.revealed_at = nowIso;
    event.revealed_group_size = event.conversion_group_size;
    event.revealed_reps_per_group = event.conversion_reps_per_group;
    event.act3_closed_at = event.act3_closed_at ?? nowIso;
    if (startImmediately) event.act4_opened_at = nowIso;

    this.addAudit(mode, 'reveal_secret_act', {
      groupSize: event.conversion_group_size,
      repsPerGroup: event.conversion_reps_per_group,
      startImmediately,
    });
    this.bumpVersion(mode);
    this.persist();

    return { status: 200, body: { ok: true, alreadyRevealed: false, phase: event.phase }, mutatedMode: mode };
  }

  public adminSetSkipTvAnimation(mode: EventMode, skip: boolean): ApiResult {
    const event = this.data.events[mode];
    event.reveal_skip_tv_animation = Boolean(skip);
    this.bumpVersion(mode);
    this.persist();
    return { status: 200, body: { ok: true, skip: event.reveal_skip_tv_animation }, mutatedMode: mode };
  }

  public adminEditTeam(
    mode: EventMode,
    teamId: string,
    input: { name?: unknown; members?: unknown; color?: unknown; icon?: unknown },
  ): ApiResult {
    const team = this.data.teams.find((t) => t.mode === mode && t.id === teamId);
    if (!team) return { status: 404, body: { ok: false, error: 'Trio não encontrado.' } };

    const before = { name: team.name, members: team.members, color: team.color, icon: team.icon };

    if (typeof input.name === 'string') {
      const clean = input.name.trim();
      if (clean.length < 2 || clean.length > 60) {
        return { status: 400, body: { ok: false, error: 'Nome inválido.' } };
      }
      const dup = this.data.teams.some(
        (t) => t.mode === mode && t.id !== teamId && t.name.toLowerCase() === clean.toLowerCase(),
      );
      if (dup) return { status: 409, body: { ok: false, error: 'Já existe um trio com este nome.' } };
      team.name = clean;
    }

    if (input.members !== undefined) {
      const m = normalizeMembers(input.members);
      if (!m) return { status: 400, body: { ok: false, error: 'Informe os 3 integrantes.' } };
      team.members = m;
    }

    if (typeof input.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(input.color)) {
      team.color = input.color;
    }
    if (typeof input.icon === 'string' && (TEAM_ICONS as readonly string[]).includes(input.icon)) {
      team.icon = input.icon;
    }

    team.updated_at = this.nowIso();
    this.addAudit(mode, 'edit_team', { before, after: { name: team.name, members: team.members } }, team);
    this.bumpVersion(mode);
    this.persist();
    return { status: 200, body: { ok: true }, mutatedMode: mode };
  }

  public adminDeleteTeam(mode: EventMode, teamId: string): ApiResult {
    const idx = this.data.teams.findIndex((t) => t.mode === mode && t.id === teamId);
    if (idx === -1) return { status: 404, body: { ok: false, error: 'Trio não encontrado.' } };
    const [removed] = this.data.teams.splice(idx, 1);
    this.data.thefts = this.data.thefts.filter(
      (th) => th.mode !== mode || (th.thief_team_id !== teamId && th.target_team_id !== teamId),
    );
    this.data.operations = this.data.operations.filter(
      (op) => op.mode !== mode || op.team_id !== teamId,
    );
    this.addAudit(mode, 'delete_team', { name: removed.name }, removed);
    this.bumpVersion(mode);
    this.persist();
    return { status: 200, body: { ok: true }, mutatedMode: mode };
  }

  public adminTransferDevice(mode: EventMode, teamId: string): ApiResult {
    const team = this.data.teams.find((t) => t.mode === mode && t.id === teamId);
    if (!team) return { status: 404, body: { ok: false, error: 'Trio não encontrado.' } };
    let newCode = generateTransferCode();
    while (this.data.teams.some((t) => t.mode === mode && t.transfer_code === newCode)) {
      newCode = generateTransferCode();
    }
    team.device_token = null;
    team.transfer_code = newCode;
    team.updated_at = this.nowIso();
    this.addAudit(mode, 'transfer_device_release', { newCode }, team);
    this.bumpVersion(mode);
    this.persist();
    return { status: 200, body: { ok: true, transferCode: newCode }, mutatedMode: mode };
  }

  public adminReopenTeam(mode: EventMode, teamId: string, act: 1 | 2 | 3 | 4): ApiResult {
    const team = this.data.teams.find((t) => t.mode === mode && t.id === teamId);
    if (!team) return { status: 404, body: { ok: false, error: 'Trio não encontrado.' } };
    if (act === 1) {
      team.act1_status = 'pending';
      team.act1_completed_at = null;
    } else if (act === 2) {
      team.act2_status = 'pending';
      team.act2_completed_at = null;
      team.act2_frozen_wall_balls = null;
    } else if (act === 3) {
      team.act3_status = 'pending';
      team.act3_completed_at = null;
    } else if (act === 4) {
      team.act4_status = 'pending';
      team.act4_completed_at = null;
      team.act4_finish_order = null;
    }
    team.updated_at = this.nowIso();
    this.addAudit(mode, 'reopen_team', { act }, team);
    this.bumpVersion(mode);
    this.persist();
    return { status: 200, body: { ok: true }, mutatedMode: mode };
  }

  public adminCorrectCount(
    mode: EventMode,
    teamId: string,
    act: 2 | 4,
    value: number,
    reason: string,
  ): ApiResult {
    const event = this.data.events[mode];
    const team = this.data.teams.find((t) => t.mode === mode && t.id === teamId);
    if (!team) return { status: 404, body: { ok: false, error: 'Trio não encontrado.' } };

    if (!Number.isInteger(value) || value < 0) {
      return { status: 400, body: { ok: false, error: 'Valor deve ser inteiro não-negativo.' } };
    }
    const cleanReason = (reason ?? '').trim() || 'Correção administrativa';

    if (act === 2) {
      if (event.revealed_at !== null) {
        return {
          status: 409,
          body: { ok: false, error: 'Presentes do Ato 2 não podem ser alterados após a revelação.' },
        };
      }
      const prev = team.act2_frozen_wall_balls ?? team.act2_wall_balls;
      team.act2_wall_balls = value;
      if (team.act2_frozen_wall_balls !== null || event.phase !== 'act2_open') {
        team.act2_frozen_wall_balls = value;
      }
      this.addAudit(mode, 'correct_act2_count', { previous: prev, next: value, reason: cleanReason }, team);
    } else {
      if (event.revealed_at === null) {
        return { status: 409, body: { ok: false, error: 'Ato 4 ainda não foi revelado.' } };
      }
      const maxTarget = team.act4_target ?? 0;
      const clamped = Math.min(maxTarget, Math.max(0, value));
      const prev = team.act4_remaining ?? 0;
      team.act4_remaining = clamped;
      this.addAudit(mode, 'correct_act4_remaining', { previous: prev, next: clamped, reason: cleanReason }, team);
    }

    team.updated_at = this.nowIso();
    this.bumpVersion(mode);
    this.persist();
    return { status: 200, body: { ok: true }, mutatedMode: mode };
  }

  public adminCancelTheft(mode: EventMode, theftId: string, refundSteal = false): ApiResult {
    const theft = this.data.thefts.find((th) => th.mode === mode && th.id === theftId);
    if (!theft || theft.status !== 'active') {
      return { status: 404, body: { ok: false, error: 'Roubo ativo não encontrado.' } };
    }
    theft.status = 'cancelled';
    theft.ended_at = this.nowIso();

    const thief = this.data.teams.find((t) => t.id === theft.thief_team_id);
    const target = this.data.teams.find((t) => t.id === theft.target_team_id);
    if (refundSteal && thief) {
      thief.act2_steal_used = false;
      thief.updated_at = this.nowIso();
    }

    this.addAudit(
      mode,
      'cancel_theft',
      { thief: thief?.name, target: target?.name, refundSteal },
      target ?? null,
    );
    this.bumpVersion(mode);
    this.persist();
    return { status: 200, body: { ok: true }, mutatedMode: mode };
  }

  public adminSeedRehearsal(): ApiResult {
    const mode: EventMode = 'rehearsal';
    const samples: Array<{ name: string; members: [string, string, string]; color: string; icon: string }> = [
      { name: 'Trio Montanha', members: ['Ana', 'Bruno', 'Carla'], color: '#FFD130', icon: 'tree' },
      { name: 'Ladrões de Wall Ball', members: ['Diego', 'Eva', 'Felipe'], color: '#E03E32', icon: 'gift' },
      { name: 'Trenó Turbo', members: ['Gabi', 'Henrique', 'Igor'], color: '#34D399', icon: 'zap' },
      { name: 'Bode Noel Squad', members: ['Júlia', 'Lucas', 'Marina'], color: '#60A5FA', icon: 'star' },
    ];
    let created = 0;
    for (const s of samples) {
      const exists = this.data.teams.some(
        (t) => t.mode === mode && t.name.toLowerCase() === s.name.toLowerCase(),
      );
      if (!exists) {
        this.registerTeam(mode, null, s, true);
        created++;
      }
    }
    return { status: 200, body: { ok: true, created }, mutatedMode: mode };
  }

  public adminResetEvent(mode: EventMode, confirmText: string): ApiResult {
    if (confirmText.trim().toUpperCase() !== 'REINICIAR') {
      return {
        status: 400,
        body: { ok: false, error: 'Digite REINICIAR para confirmar o reset do evento.' },
      };
    }
    const nowIso = this.nowIso();
    this.data.events[mode] = makeDefaultEvent(mode, nowIso);
    this.data.teams = this.data.teams.filter((t) => t.mode !== mode);
    this.data.thefts = this.data.thefts.filter((th) => th.mode !== mode);
    this.data.operations = this.data.operations.filter((op) => op.mode !== mode);
    this.data.auditLogs = this.data.auditLogs.filter((l) => l.mode !== mode);
    this.addAudit(mode, 'reset_event', { mode });
    this.persist();
    return { status: 200, body: { ok: true }, mutatedMode: mode };
  }
}
