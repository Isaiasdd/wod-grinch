-- Echo Box • O Grinch — Como o Echo roubou o Natal (24/12/2026)
-- Isolated grinch_* schema inside Supabase project echo-box-murph.
-- Security model:
--   * RLS ENABLED on every table with ZERO anon/authenticated policies.
--   * All client reads/writes go exclusively through the `grinch-api` Edge Function
--     (which uses service_role and strips unrevealed secret data server-side).
--   * All concurrent state transitions run inside atomic Postgres RPC functions.

create extension if not exists pgcrypto;

-- 1. Events table (2 isolated rows: 'live' and 'rehearsal')
create table if not exists public.grinch_events (
  mode text primary key check (mode in ('live', 'rehearsal')),
  state_version bigint not null default 1,
  phase text not null default 'lobby' check (
    phase in (
      'lobby',
      'act1_open', 'act1_closed',
      'act2_open', 'act2_closed',
      'act3_open', 'act3_closed',
      'act4_revealed', 'act4_open', 'act4_closed'
    )
  ),
  conversion_group_size integer not null default 10 check (conversion_group_size > 0),
  conversion_reps_per_group integer not null default 2 check (conversion_reps_per_group > 0),
  revealed_at timestamptz null,
  revealed_group_size integer null,
  revealed_reps_per_group integer null,
  reveal_skip_tv_animation boolean not null default false,
  act1_opened_at timestamptz null,
  act1_closed_at timestamptz null,
  act2_opened_at timestamptz null,
  act2_closed_at timestamptz null,
  act3_opened_at timestamptz null,
  act3_closed_at timestamptz null,
  act4_opened_at timestamptz null,
  act4_closed_at timestamptz null,
  updated_at timestamptz not null default now()
);

insert into public.grinch_events (mode)
values ('live'), ('rehearsal')
on conflict (mode) do nothing;

-- 2. Teams (Trios)
create table if not exists public.grinch_teams (
  id uuid primary key default gen_random_uuid(),
  mode text not null references public.grinch_events(mode) on delete cascade,
  name text not null check (char_length(trim(name)) between 2 and 60),
  members text[] not null check (array_length(members, 1) = 3),
  color text not null default '#FFD130',
  icon text not null default 'gift',
  device_token text null,
  transfer_code text not null,
  act1_status text not null default 'pending' check (act1_status in ('pending', 'completed', 'time_capped')),
  act1_completed_at timestamptz null,
  act2_wall_balls integer not null default 0 check (act2_wall_balls >= 0),
  act2_frozen_wall_balls integer null check (act2_frozen_wall_balls is null or act2_frozen_wall_balls >= 0),
  act2_status text not null default 'pending' check (act2_status in ('pending', 'completed', 'time_capped')),
  act2_completed_at timestamptz null,
  act2_steal_used boolean not null default false,
  act3_status text not null default 'pending' check (act3_status in ('pending', 'completed', 'time_capped')),
  act3_completed_at timestamptz null,
  act4_target integer null check (act4_target is null or act4_target >= 0),
  act4_remaining integer null check (act4_remaining is null or act4_remaining >= 0),
  act4_status text not null default 'pending' check (act4_status in ('pending', 'completed', 'time_capped')),
  act4_completed_at timestamptz null,
  act4_finish_order integer null check (act4_finish_order is null or act4_finish_order > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists uq_grinch_teams_mode_name
  on public.grinch_teams (mode, lower(trim(name)));

create unique index if not exists uq_grinch_teams_mode_device
  on public.grinch_teams (mode, device_token)
  where device_token is not null;

create unique index if not exists uq_grinch_teams_mode_transfer_code
  on public.grinch_teams (mode, upper(transfer_code));

create index if not exists idx_grinch_teams_mode
  on public.grinch_teams (mode, created_at);

-- 3. Thefts (60-second Act 2 athlete steal)
create table if not exists public.grinch_thefts (
  id uuid primary key default gen_random_uuid(),
  mode text not null references public.grinch_events(mode) on delete cascade,
  thief_team_id uuid not null references public.grinch_teams(id) on delete cascade,
  target_team_id uuid not null references public.grinch_teams(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'expired', 'cancelled', 'ended_by_act_close')),
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  ended_at timestamptz null,
  constraint chk_grinch_thefts_no_self check (thief_team_id <> target_team_id)
);

-- Physically guarantee no two simultaneous active thefts target the same team
create unique index if not exists uq_grinch_thefts_active_target
  on public.grinch_thefts (mode, target_team_id)
  where status = 'active';

create index if not exists idx_grinch_thefts_mode_status
  on public.grinch_thefts (mode, status, expires_at);

-- 4. Operations log (idempotency + single-step undo)
create table if not exists public.grinch_operations (
  id uuid primary key default gen_random_uuid(),
  mode text not null references public.grinch_events(mode) on delete cascade,
  team_id uuid not null references public.grinch_teams(id) on delete cascade,
  op_id text not null,
  act smallint not null check (act in (2, 4)),
  op_type text not null check (op_type in ('increment', 'decrement', 'undo')),
  requested_delta integer not null,
  applied_delta integer not null,
  value_after integer not null,
  undone_by_op_id text null,
  created_at timestamptz not null default now(),
  unique (mode, op_id)
);

create index if not exists idx_grinch_operations_team_act_created
  on public.grinch_operations (mode, team_id, act, created_at desc);

-- 5. Admin sessions (server-side coach authentication)
create table if not exists public.grinch_admin_sessions (
  token_hash text primary key,
  label text not null default 'Coach',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

-- 6. Audit logs (all admin corrections and transitions)
create table if not exists public.grinch_audit_logs (
  id uuid primary key default gen_random_uuid(),
  mode text not null references public.grinch_events(mode) on delete cascade,
  action text not null,
  team_id uuid null,
  team_name text null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_grinch_audit_logs_mode_created
  on public.grinch_audit_logs (mode, created_at desc);

-- Enable RLS on EVERY table and explicitly revoke direct public API privileges
alter table public.grinch_events enable row level security;
alter table public.grinch_teams enable row level security;
alter table public.grinch_thefts enable row level security;
alter table public.grinch_operations enable row level security;
alter table public.grinch_admin_sessions enable row level security;
alter table public.grinch_audit_logs enable row level security;

revoke all on public.grinch_events from public, anon, authenticated;
revoke all on public.grinch_teams from public, anon, authenticated;
revoke all on public.grinch_thefts from public, anon, authenticated;
revoke all on public.grinch_operations from public, anon, authenticated;
revoke all on public.grinch_admin_sessions from public, anon, authenticated;
revoke all on public.grinch_audit_logs from public, anon, authenticated;

-- ============================================================
-- Atomic RPC Functions (invoked ONLY by service_role in Edge Function)
-- ============================================================

-- Expire elapsed active thefts
create or replace function public.grinch_expire_thefts(p_mode text)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_count integer := 0;
begin
  update public.grinch_thefts
     set status = 'expired',
         ended_at = expires_at
   where mode = p_mode
     and status = 'active'
     and expires_at <= now();

  get diagnostics v_count = row_count;

  if v_count > 0 then
    update public.grinch_events
       set state_version = state_version + 1,
           updated_at = now()
     where mode = p_mode;
  end if;

  return v_count;
end;
$$;

-- Atomic Act 2 Wall Ball increment (idempotent, blocks if stolen or closed)
create or replace function public.grinch_record_act2_reps(
  p_mode text,
  p_team_id uuid,
  p_device_token text,
  p_op_id text,
  p_delta integer
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_event public.grinch_events%rowtype;
  v_team public.grinch_teams%rowtype;
  v_existing public.grinch_operations%rowtype;
  v_active_theft uuid;
  v_next_val integer;
begin
  if p_delta not in (1, 5, 10) then
    return jsonb_build_object('ok', false, 'code', 'INVALID_DELTA', 'error', 'Incremento inválido.');
  end if;

  perform public.grinch_expire_thefts(p_mode);

  select * into v_existing
    from public.grinch_operations
   where mode = p_mode and op_id = p_op_id;
  if found then
    return jsonb_build_object('ok', true, 'duplicate', true, 'valueAfter', v_existing.value_after);
  end if;

  select * into v_event from public.grinch_events where mode = p_mode for share;
  if not found or v_event.phase <> 'act2_open' then
    return jsonb_build_object('ok', false, 'code', 'ACT_CLOSED', 'error', 'O Ato 2 não está aberto para registros.');
  end if;

  select * into v_team from public.grinch_teams where mode = p_mode and id = p_team_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'TEAM_NOT_FOUND', 'error', 'Trio não encontrado.');
  end if;
  if v_team.device_token is distinct from p_device_token then
    return jsonb_build_object('ok', false, 'code', 'DEVICE_MISMATCH', 'error', 'Este celular não tem controle ativo deste trio.');
  end if;
  if v_team.act2_status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'TEAM_COMPLETED', 'error', 'Seu trio já concluiu esta etapa.');
  end if;

  select id into v_active_theft
    from public.grinch_thefts
   where mode = p_mode and target_team_id = p_team_id and status = 'active' and expires_at > now()
   limit 1;
  if found then
    return jsonb_build_object('ok', false, 'code', 'TARGET_LOCKED', 'error', 'Wall Balls suspensos enquanto seu atleta está roubado.');
  end if;

  v_next_val := v_team.act2_wall_balls + p_delta;

  update public.grinch_teams
     set act2_wall_balls = v_next_val,
         updated_at = now()
   where id = p_team_id;

  insert into public.grinch_operations (mode, team_id, op_id, act, op_type, requested_delta, applied_delta, value_after)
  values (p_mode, p_team_id, p_op_id, 2, 'increment', p_delta, p_delta, v_next_val);

  update public.grinch_events
     set state_version = state_version + 1,
         updated_at = now()
   where mode = p_mode;

  return jsonb_build_object('ok', true, 'duplicate', false, 'valueAfter', v_next_val, 'appliedDelta', p_delta);
end;
$$;

-- Atomic Act 4 Devil Press decrement (clamped at 0, idempotent)
create or replace function public.grinch_record_act4_reps(
  p_mode text,
  p_team_id uuid,
  p_device_token text,
  p_op_id text,
  p_delta integer
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_event public.grinch_events%rowtype;
  v_team public.grinch_teams%rowtype;
  v_existing public.grinch_operations%rowtype;
  v_current integer;
  v_actual_drop integer;
  v_next_val integer;
begin
  if p_delta not in (-1, -2, -5) then
    return jsonb_build_object('ok', false, 'code', 'INVALID_DELTA', 'error', 'Desconto inválido.');
  end if;

  select * into v_existing
    from public.grinch_operations
   where mode = p_mode and op_id = p_op_id;
  if found then
    return jsonb_build_object('ok', true, 'duplicate', true, 'valueAfter', v_existing.value_after);
  end if;

  select * into v_event from public.grinch_events where mode = p_mode for share;
  if not found or v_event.phase <> 'act4_open' then
    return jsonb_build_object('ok', false, 'code', 'ACT_CLOSED', 'error', 'A contagem ainda não foi liberada pelo coach.');
  end if;

  select * into v_team from public.grinch_teams where mode = p_mode and id = p_team_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'TEAM_NOT_FOUND', 'error', 'Trio não encontrado.');
  end if;
  if v_team.device_token is distinct from p_device_token then
    return jsonb_build_object('ok', false, 'code', 'DEVICE_MISMATCH', 'error', 'Este celular não tem controle ativo deste trio.');
  end if;
  if v_team.act4_status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'TEAM_COMPLETED', 'error', 'Seu trio já concluiu esta etapa.');
  end if;

  v_current := coalesce(v_team.act4_remaining, 0);
  v_actual_drop := least(v_current, abs(p_delta));
  if v_actual_drop = 0 then
    return jsonb_build_object('ok', true, 'duplicate', false, 'valueAfter', 0, 'appliedDelta', 0);
  end if;

  v_next_val := v_current - v_actual_drop;

  update public.grinch_teams
     set act4_remaining = v_next_val,
         updated_at = now()
   where id = p_team_id;

  insert into public.grinch_operations (mode, team_id, op_id, act, op_type, requested_delta, applied_delta, value_after)
  values (p_mode, p_team_id, p_op_id, 4, 'decrement', p_delta, -v_actual_drop, v_next_val);

  update public.grinch_events
     set state_version = state_version + 1,
         updated_at = now()
   where mode = p_mode;

  return jsonb_build_object('ok', true, 'duplicate', false, 'valueAfter', v_next_val, 'appliedDelta', -v_actual_drop);
end;
$$;

-- Atomic single-step Undo for Act 2 or Act 4
create or replace function public.grinch_undo_last_action(
  p_mode text,
  p_team_id uuid,
  p_device_token text,
  p_op_id text,
  p_act smallint
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_event public.grinch_events%rowtype;
  v_team public.grinch_teams%rowtype;
  v_existing public.grinch_operations%rowtype;
  v_last public.grinch_operations%rowtype;
  v_active_theft uuid;
  v_next_val integer;
begin
  perform public.grinch_expire_thefts(p_mode);

  select * into v_existing
    from public.grinch_operations
   where mode = p_mode and op_id = p_op_id;
  if found then
    return jsonb_build_object('ok', true, 'duplicate', true, 'valueAfter', v_existing.value_after);
  end if;

  select * into v_event from public.grinch_events where mode = p_mode for share;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'Evento não encontrado.');
  end if;
  if (p_act = 2 and v_event.phase <> 'act2_open') or (p_act = 4 and v_event.phase <> 'act4_open') then
    return jsonb_build_object('ok', false, 'code', 'ACT_CLOSED', 'error', 'Esta etapa está encerrada.');
  end if;

  select * into v_team from public.grinch_teams where mode = p_mode and id = p_team_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'TEAM_NOT_FOUND', 'error', 'Trio não encontrado.');
  end if;
  if v_team.device_token is distinct from p_device_token then
    return jsonb_build_object('ok', false, 'code', 'DEVICE_MISMATCH', 'error', 'Este celular não tem controle ativo deste trio.');
  end if;

  if p_act = 2 then
    if v_team.act2_status <> 'pending' then
      return jsonb_build_object('ok', false, 'code', 'TEAM_COMPLETED', 'error', 'Seu trio já concluiu o Ato 2.');
    end if;
    select id into v_active_theft
      from public.grinch_thefts
     where mode = p_mode and target_team_id = p_team_id and status = 'active' and expires_at > now()
     limit 1;
    if found then
      return jsonb_build_object('ok', false, 'code', 'TARGET_LOCKED', 'error', 'Contagem suspensa durante o roubo.');
    end if;
  else
    if v_team.act4_status <> 'pending' then
      return jsonb_build_object('ok', false, 'code', 'TEAM_COMPLETED', 'error', 'Seu trio já concluiu esta etapa.');
    end if;
  end if;

  -- Must inspect the very latest operation for this team and act (single-step undo only)
  select * into v_last
    from public.grinch_operations
   where mode = p_mode and team_id = p_team_id and act = p_act
   order by created_at desc, id desc
   limit 1;

  if not found or v_last.op_type = 'undo' or v_last.undone_by_op_id is not null then
    return jsonb_build_object('ok', false, 'code', 'NOTHING_TO_UNDO', 'error', 'Não há ação recente para desfazer.');
  end if;

  if p_act = 2 then
    v_next_val := greatest(0, v_team.act2_wall_balls - v_last.applied_delta);
    update public.grinch_teams
       set act2_wall_balls = v_next_val,
           updated_at = now()
     where id = p_team_id;
  else
    v_next_val := least(coalesce(v_team.act4_target, 0), coalesce(v_team.act4_remaining, 0) - v_last.applied_delta);
    update public.grinch_teams
       set act4_remaining = v_next_val,
           updated_at = now()
     where id = p_team_id;
  end if;

  update public.grinch_operations
     set undone_by_op_id = p_op_id
   where id = v_last.id;

  insert into public.grinch_operations (mode, team_id, op_id, act, op_type, requested_delta, applied_delta, value_after)
  values (p_mode, p_team_id, p_op_id, p_act, 'undo', -v_last.applied_delta, -v_last.applied_delta, v_next_val);

  update public.grinch_events
     set state_version = state_version + 1,
         updated_at = now()
   where mode = p_mode;

  return jsonb_build_object('ok', true, 'duplicate', false, 'valueAfter', v_next_val, 'restoredDelta', -v_last.applied_delta);
end;
$$;

-- Atomic 60-second athlete theft with deterministic lock ordering
create or replace function public.grinch_start_theft(
  p_mode text,
  p_thief_team_id uuid,
  p_target_team_id uuid,
  p_device_token text
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_event public.grinch_events%rowtype;
  v_thief public.grinch_teams%rowtype;
  v_target public.grinch_teams%rowtype;
  v_first_id uuid;
  v_second_id uuid;
  v_now timestamptz := now();
  v_expires timestamptz := v_now + interval '60 seconds';
  v_theft_id uuid;
begin
  if p_thief_team_id = p_target_team_id then
    return jsonb_build_object('ok', false, 'code', 'SELF_THEFT', 'error', 'Não é permitido roubar o próprio trio.');
  end if;

  perform public.grinch_expire_thefts(p_mode);

  select * into v_event from public.grinch_events where mode = p_mode for share;
  if not found or v_event.phase <> 'act2_open' then
    return jsonb_build_object('ok', false, 'code', 'ACT_CLOSED', 'error', 'O roubo só é permitido durante o Ato 2 aberto.');
  end if;

  -- Lock both team rows in deterministic UUID order to prevent deadlocks
  v_first_id := least(p_thief_team_id, p_target_team_id);
  v_second_id := greatest(p_thief_team_id, p_target_team_id);
  perform id from public.grinch_teams where mode = p_mode and id in (v_first_id, v_second_id) order by id for update;

  select * into v_thief from public.grinch_teams where mode = p_mode and id = p_thief_team_id;
  select * into v_target from public.grinch_teams where mode = p_mode and id = p_target_team_id;

  if v_thief.id is null or v_target.id is null then
    return jsonb_build_object('ok', false, 'code', 'TEAM_NOT_FOUND', 'error', 'Trio não encontrado.');
  end if;
  if v_thief.device_token is distinct from p_device_token then
    return jsonb_build_object('ok', false, 'code', 'DEVICE_MISMATCH', 'error', 'Este celular não tem controle ativo deste trio.');
  end if;
  if v_thief.act2_status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'THIEF_COMPLETED', 'error', 'Seu trio já concluiu o Ato 2.');
  end if;
  if v_thief.act2_steal_used then
    return jsonb_build_object('ok', false, 'code', 'STEAL_ALREADY_USED', 'error', 'Seu trio já utilizou o roubo de atleta no Ato 2.');
  end if;
  if v_target.act2_status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'TARGET_COMPLETED', 'error', 'Este trio já concluiu o Ato 2.');
  end if;

  if exists (
    select 1 from public.grinch_thefts
     where mode = p_mode and target_team_id = p_target_team_id and status = 'active' and expires_at > v_now
  ) then
    return jsonb_build_object('ok', false, 'code', 'TARGET_ALREADY_STOLEN', 'error', 'Este trio acabou de ser roubado por outro grupo. Seu direito de roubo foi preservado.');
  end if;

  begin
    insert into public.grinch_thefts (mode, thief_team_id, target_team_id, status, started_at, expires_at)
    values (p_mode, p_thief_team_id, p_target_team_id, 'active', v_now, v_expires)
    returning id into v_theft_id;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'TARGET_ALREADY_STOLEN', 'error', 'Este trio acabou de ser roubado por outro grupo. Seu direito de roubo foi preservado.');
  end;

  update public.grinch_teams
     set act2_steal_used = true,
         updated_at = v_now
   where id = p_thief_team_id;

  update public.grinch_events
     set state_version = state_version + 1,
         updated_at = v_now
   where mode = p_mode;

  return jsonb_build_object(
    'ok', true,
    'theftId', v_theft_id,
    'startedAt', v_now,
    'expiresAt', v_expires
  );
end;
$$;

-- Atomic team act completion
create or replace function public.grinch_complete_act(
  p_mode text,
  p_team_id uuid,
  p_device_token text,
  p_act smallint
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_event public.grinch_events%rowtype;
  v_team public.grinch_teams%rowtype;
  v_next_order integer;
  v_now timestamptz := now();
begin
  perform public.grinch_expire_thefts(p_mode);

  select * into v_event from public.grinch_events where mode = p_mode for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND', 'error', 'Evento não encontrado.');
  end if;

  select * into v_team from public.grinch_teams where mode = p_mode and id = p_team_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'TEAM_NOT_FOUND', 'error', 'Trio não encontrado.');
  end if;
  if v_team.device_token is distinct from p_device_token then
    return jsonb_build_object('ok', false, 'code', 'DEVICE_MISMATCH', 'error', 'Este celular não tem controle ativo deste trio.');
  end if;

  if p_act = 1 then
    if v_event.phase <> 'act1_open' then
      return jsonb_build_object('ok', false, 'code', 'ACT_CLOSED', 'error', 'O Ato 1 não está aberto.');
    end if;
    if v_team.act1_status = 'completed' then
      return jsonb_build_object('ok', true, 'alreadyCompleted', true);
    end if;
    update public.grinch_teams set act1_status = 'completed', act1_completed_at = v_now, updated_at = v_now where id = p_team_id;
  elsif p_act = 2 then
    if v_event.phase <> 'act2_open' then
      return jsonb_build_object('ok', false, 'code', 'ACT_CLOSED', 'error', 'O Ato 2 não está aberto.');
    end if;
    if v_team.act2_status = 'completed' then
      return jsonb_build_object('ok', true, 'alreadyCompleted', true);
    end if;
    update public.grinch_thefts
       set status = 'ended_by_act_close', ended_at = v_now
     where mode = p_mode and status = 'active' and (target_team_id = p_team_id or thief_team_id = p_team_id);
    update public.grinch_teams
       set act2_status = 'completed',
           act2_completed_at = v_now,
           act2_frozen_wall_balls = act2_wall_balls,
           updated_at = v_now
     where id = p_team_id;
  elsif p_act = 3 then
    if v_event.phase <> 'act3_open' then
      return jsonb_build_object('ok', false, 'code', 'ACT_CLOSED', 'error', 'O Ato 3 não está aberto.');
    end if;
    if v_team.act3_status = 'completed' then
      return jsonb_build_object('ok', true, 'alreadyCompleted', true);
    end if;
    update public.grinch_teams set act3_status = 'completed', act3_completed_at = v_now, updated_at = v_now where id = p_team_id;
  elsif p_act = 4 then
    if v_event.phase <> 'act4_open' then
      return jsonb_build_object('ok', false, 'code', 'ACT_CLOSED', 'error', 'Esta etapa ainda não foi iniciada pelo coach.');
    end if;
    if v_team.act4_status = 'completed' then
      return jsonb_build_object('ok', true, 'alreadyCompleted', true, 'finishOrder', v_team.act4_finish_order);
    end if;
    if coalesce(v_team.act4_remaining, 0) > 0 then
      return jsonb_build_object('ok', false, 'code', 'REMAINING_NOT_ZERO', 'error', 'Zere as repetições restantes antes de concluir.');
    end if;
    select coalesce(max(act4_finish_order), 0) + 1 into v_next_order
      from public.grinch_teams
     where mode = p_mode;
    update public.grinch_teams
       set act4_status = 'completed',
           act4_completed_at = v_now,
           act4_finish_order = v_next_order,
           updated_at = v_now
     where id = p_team_id;
  else
    return jsonb_build_object('ok', false, 'code', 'INVALID_ACT', 'error', 'Ato inválido.');
  end if;

  update public.grinch_events set state_version = state_version + 1, updated_at = v_now where mode = p_mode;
  return jsonb_build_object('ok', true, 'finishOrder', v_next_order);
end;
$$;

-- Atomic idempotent Reveal Secret Act 4 (never duplicates target or resets progress)
create or replace function public.grinch_reveal_secret(
  p_mode text,
  p_start_immediately boolean default true
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_event public.grinch_events%rowtype;
  v_now timestamptz := now();
  v_next_phase text;
begin
  select * into v_event from public.grinch_events where mode = p_mode for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Evento não encontrado.');
  end if;

  v_next_phase := case when p_start_immediately then 'act4_open' else 'act4_revealed' end;

  -- Idempotent: if already revealed, never recalculate or wipe Act 4 progress
  if v_event.revealed_at is not null then
    if p_start_immediately and v_event.phase = 'act4_revealed' then
      update public.grinch_events
         set phase = 'act4_open',
             act4_opened_at = coalesce(act4_opened_at, v_now),
             state_version = state_version + 1,
             updated_at = v_now
       where mode = p_mode;
      return jsonb_build_object('ok', true, 'alreadyRevealed', true, 'phase', 'act4_open');
    end if;
    return jsonb_build_object('ok', true, 'alreadyRevealed', true, 'phase', v_event.phase);
  end if;

  -- Close any lingering active thefts
  update public.grinch_thefts
     set status = 'ended_by_act_close', ended_at = v_now
   where mode = p_mode and status = 'active';

  -- Freeze any unfrozen Act 2 totals and close any pending Act 3 trios
  update public.grinch_teams
     set act2_status = case when act2_status = 'pending' then 'time_capped' else act2_status end,
         act2_frozen_wall_balls = coalesce(act2_frozen_wall_balls, act2_wall_balls),
         act3_status = case when act3_status = 'pending' then 'time_capped' else act3_status end,
         act4_target = case
           when coalesce(act2_frozen_wall_balls, act2_wall_balls) <= 0 then 0
           else ceil(coalesce(act2_frozen_wall_balls, act2_wall_balls)::numeric / v_event.conversion_group_size)::integer * v_event.conversion_reps_per_group
         end,
         act4_remaining = case
           when coalesce(act2_frozen_wall_balls, act2_wall_balls) <= 0 then 0
           else ceil(coalesce(act2_frozen_wall_balls, act2_wall_balls)::numeric / v_event.conversion_group_size)::integer * v_event.conversion_reps_per_group
         end,
         act4_status = 'pending',
         act4_completed_at = null,
         act4_finish_order = null,
         updated_at = v_now
   where mode = p_mode;

  update public.grinch_events
     set phase = v_next_phase,
         revealed_at = v_now,
         revealed_group_size = conversion_group_size,
         revealed_reps_per_group = conversion_reps_per_group,
         act3_closed_at = coalesce(act3_closed_at, v_now),
         act4_opened_at = case when p_start_immediately then v_now else act4_opened_at end,
         state_version = state_version + 1,
         updated_at = v_now
   where mode = p_mode;

  insert into public.grinch_audit_logs (mode, action, details)
  values (
    p_mode,
    'reveal_secret_act',
    jsonb_build_object(
      'groupSize', v_event.conversion_group_size,
      'repsPerGroup', v_event.conversion_reps_per_group,
      'startImmediately', p_start_immediately
    )
  );

  return jsonb_build_object('ok', true, 'alreadyRevealed', false, 'phase', v_next_phase);
end;
$$;

-- Private storage bucket for server-gated Act 4 mascot art (never publicly accessible)
insert into storage.buckets (id, name, public)
values ('grinch-private', 'grinch-private', false)
on conflict (id) do nothing;

-- Revoke RPC execution from PUBLIC, anon, authenticated (service_role only!)
revoke execute on function public.grinch_expire_thefts(text) from public, anon, authenticated;
revoke execute on function public.grinch_record_act2_reps(text, uuid, text, text, integer) from public, anon, authenticated;
revoke execute on function public.grinch_record_act4_reps(text, uuid, text, text, integer) from public, anon, authenticated;
revoke execute on function public.grinch_undo_last_action(text, uuid, text, text, smallint) from public, anon, authenticated;
revoke execute on function public.grinch_start_theft(text, uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.grinch_complete_act(text, uuid, text, smallint) from public, anon, authenticated;
revoke execute on function public.grinch_reveal_secret(text, boolean) from public, anon, authenticated;
