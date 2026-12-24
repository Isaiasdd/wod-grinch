-- Migration 002: Per-team overall clock, per-act completion timestamps, and open Acts 1-3 by default.
-- Coach only needs to release Act 4 (reveal + open).

alter table public.grinch_teams
  add column if not exists started_at timestamptz null,
  add column if not exists act1_elapsed_ms bigint null,
  add column if not exists act2_elapsed_ms bigint null,
  add column if not exists act3_elapsed_ms bigint null,
  add column if not exists act4_elapsed_ms bigint null;

-- Start a team's official overall timer (after 10s countdown)
create or replace function public.grinch_start_team(
  p_mode text,
  p_team_id uuid,
  p_device_token text
)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_team public.grinch_teams%rowtype;
  v_now timestamptz := now();
begin
  select * into v_team from public.grinch_teams where mode = p_mode and id = p_team_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'TEAM_NOT_FOUND', 'error', 'Trio não encontrado.');
  end if;
  if v_team.device_token is distinct from p_device_token then
    return jsonb_build_object('ok', false, 'code', 'DEVICE_MISMATCH', 'error', 'Este celular não tem controle ativo deste trio.');
  end if;

  if v_team.started_at is not null then
    return jsonb_build_object('ok', true, 'startedAt', v_team.started_at, 'alreadyStarted', true);
  end if;

  update public.grinch_teams
     set started_at = v_now,
         updated_at = v_now
   where id = p_team_id;

  update public.grinch_events
     set state_version = state_version + 1,
         updated_at = v_now
   where mode = p_mode;

  return jsonb_build_object('ok', true, 'startedAt', v_now, 'alreadyStarted', false);
end;
$$;

-- Act 2 Wall Balls allowed anytime before Act 4 is revealed/closed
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
  v_now timestamptz := now();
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
  if not found or v_event.phase in ('act2_closed', 'act4_revealed', 'act4_open', 'act4_closed') then
    return jsonb_build_object('ok', false, 'code', 'ACT_CLOSED', 'error', 'O Ato 2 está encerrado.');
  end if;

  select * into v_team from public.grinch_teams where mode = p_mode and id = p_team_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'TEAM_NOT_FOUND', 'error', 'Trio não encontrado.');
  end if;
  if v_team.device_token is distinct from p_device_token then
    return jsonb_build_object('ok', false, 'code', 'DEVICE_MISMATCH', 'error', 'Este celular não tem controle ativo deste trio.');
  end if;
  if v_team.act2_status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'TEAM_COMPLETED', 'error', 'Seu trio já concluiu o Ato 2.');
  end if;

  select id into v_active_theft
    from public.grinch_thefts
   where mode = p_mode and target_team_id = p_team_id and status = 'active' and expires_at > v_now
   limit 1;
  if found then
    return jsonb_build_object('ok', false, 'code', 'TARGET_LOCKED', 'error', 'Wall Balls suspensos enquanto seu atleta está roubado.');
  end if;

  v_next_val := v_team.act2_wall_balls + p_delta;

  update public.grinch_teams
     set act2_wall_balls = v_next_val,
         started_at = coalesce(started_at, v_now),
         updated_at = v_now
   where id = p_team_id;

  insert into public.grinch_operations (mode, team_id, op_id, act, op_type, requested_delta, applied_delta, value_after)
  values (p_mode, p_team_id, p_op_id, 2, 'increment', p_delta, p_delta, v_next_val);

  update public.grinch_events
     set state_version = state_version + 1,
         updated_at = v_now
   where mode = p_mode;

  return jsonb_build_object('ok', true, 'duplicate', false, 'valueAfter', v_next_val, 'appliedDelta', p_delta);
end;
$$;

-- Undo allowed anytime for open Act 2 (pre-reveal) or Act 4 (act4_open)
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
  if (p_act = 2 and v_event.phase in ('act2_closed', 'act4_revealed', 'act4_open', 'act4_closed'))
     or (p_act = 4 and v_event.phase <> 'act4_open') then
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

-- Theft allowed anytime before Act 4 is revealed/closed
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
  if not found or v_event.phase in ('act2_closed', 'act4_revealed', 'act4_open', 'act4_closed') then
    return jsonb_build_object('ok', false, 'code', 'ACT_CLOSED', 'error', 'O roubo não está disponível nesta etapa.');
  end if;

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

  return jsonb_build_object('ok', true, 'theftId', v_theft_id, 'startedAt', v_now, 'expiresAt', v_expires);
end;
$$;

-- Complete Acts 1, 2, 3 (open by default!) or Act 4 (when act4_open), stamping exact elapsed_ms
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
  v_started timestamptz;
  v_elapsed bigint;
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

  v_started := coalesce(v_team.started_at, v_now);
  v_elapsed := greatest(0, floor(extract(epoch from (v_now - v_started)) * 1000)::bigint);

  if p_act = 1 then
    if v_event.phase in ('act4_revealed', 'act4_open', 'act4_closed') then
      return jsonb_build_object('ok', false, 'code', 'ACT_CLOSED', 'error', 'O Ato 1 já foi encerrado.');
    end if;
    if v_team.act1_status = 'completed' then
      return jsonb_build_object('ok', true, 'alreadyCompleted', true, 'elapsedMs', v_team.act1_elapsed_ms);
    end if;
    update public.grinch_teams
       set started_at = v_started,
           act1_status = 'completed',
           act1_completed_at = v_now,
           act1_elapsed_ms = v_elapsed,
           updated_at = v_now
     where id = p_team_id;
  elsif p_act = 2 then
    if v_event.phase in ('act2_closed', 'act4_revealed', 'act4_open', 'act4_closed') then
      return jsonb_build_object('ok', false, 'code', 'ACT_CLOSED', 'error', 'O Ato 2 já foi encerrado.');
    end if;
    if v_team.act2_status = 'completed' then
      return jsonb_build_object('ok', true, 'alreadyCompleted', true, 'elapsedMs', v_team.act2_elapsed_ms);
    end if;
    update public.grinch_thefts
       set status = 'ended_by_act_close', ended_at = v_now
     where mode = p_mode and status = 'active' and (target_team_id = p_team_id or thief_team_id = p_team_id);
    update public.grinch_teams
       set started_at = v_started,
           act2_status = 'completed',
           act2_completed_at = v_now,
           act2_elapsed_ms = v_elapsed,
           act2_frozen_wall_balls = act2_wall_balls,
           updated_at = v_now
     where id = p_team_id;
  elsif p_act = 3 then
    if v_event.phase in ('act4_revealed', 'act4_open', 'act4_closed') then
      return jsonb_build_object('ok', false, 'code', 'ACT_CLOSED', 'error', 'O Ato 3 já foi encerrado.');
    end if;
    if v_team.act3_status = 'completed' then
      return jsonb_build_object('ok', true, 'alreadyCompleted', true, 'elapsedMs', v_team.act3_elapsed_ms);
    end if;
    update public.grinch_teams
       set started_at = v_started,
           act3_status = 'completed',
           act3_completed_at = v_now,
           act3_elapsed_ms = v_elapsed,
           updated_at = v_now
     where id = p_team_id;
  elsif p_act = 4 then
    if v_event.phase <> 'act4_open' then
      return jsonb_build_object('ok', false, 'code', 'ACT_CLOSED', 'error', 'Esta etapa ainda não foi iniciada pelo coach.');
    end if;
    if v_team.act4_status = 'completed' then
      return jsonb_build_object('ok', true, 'alreadyCompleted', true, 'finishOrder', v_team.act4_finish_order, 'elapsedMs', v_team.act4_elapsed_ms);
    end if;
    if coalesce(v_team.act4_remaining, 0) > 0 then
      return jsonb_build_object('ok', false, 'code', 'REMAINING_NOT_ZERO', 'error', 'Zere as repetições restantes antes de concluir.');
    end if;
    select coalesce(max(act4_finish_order), 0) + 1 into v_next_order
      from public.grinch_teams
     where mode = p_mode;
    update public.grinch_teams
       set started_at = v_started,
           act4_status = 'completed',
           act4_completed_at = v_now,
           act4_elapsed_ms = v_elapsed,
           act4_finish_order = v_next_order,
           updated_at = v_now
     where id = p_team_id;
  else
    return jsonb_build_object('ok', false, 'code', 'INVALID_ACT', 'error', 'Ato inválido.');
  end if;

  update public.grinch_events set state_version = state_version + 1, updated_at = v_now where mode = p_mode;
  return jsonb_build_object('ok', true, 'finishOrder', v_next_order, 'elapsedMs', v_elapsed);
end;
$$;

revoke execute on function public.grinch_start_team(text, uuid, text) from public, anon, authenticated;
revoke execute on function public.grinch_record_act2_reps(text, uuid, text, text, integer) from public, anon, authenticated;
revoke execute on function public.grinch_undo_last_action(text, uuid, text, text, smallint) from public, anon, authenticated;
revoke execute on function public.grinch_start_theft(text, uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public.grinch_complete_act(text, uuid, text, smallint) from public, anon, authenticated;
