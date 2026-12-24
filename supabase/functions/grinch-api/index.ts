import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.49.4";
import {
  buildAdminState,
  buildPublicState,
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
} from "./engine.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-device-token, apikey",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Cache-Control": "no-store",
};

function getServiceClient(): SupabaseClient {
  return createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function parseMode(url: URL): EventMode {
  return url.searchParams.get("mode") === "rehearsal" ? "rehearsal" : "live";
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

async function broadcastSync(mode: EventMode): Promise<void> {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return;
  try {
    await fetch(`${SUPABASE_URL}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SERVICE_ROLE_KEY,
        Authorization: `Bearer ${SERVICE_ROLE_KEY}`,
      },
      body: JSON.stringify({
        messages: [
          {
            topic: `grinch-sync-${mode}`,
            event: "sync",
            payload: { mode, ts: Date.now() },
          },
        ],
      }),
    });
  } catch {
    // Non-fatal: clients also have safety resync polling
  }
}

async function readBody(req: Request): Promise<Record<string, unknown>> {
  try {
    return (await req.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function loadModeSnapshot(sb: SupabaseClient, mode: EventMode, includeAudit: boolean) {
  await sb.rpc("grinch_expire_thefts", { p_mode: mode });
  const [evRes, teamsRes, theftsRes, opsRes, auditRes] = await Promise.all([
    sb.from("grinch_events").select("*").eq("mode", mode).single(),
    sb.from("grinch_teams").select("*").eq("mode", mode).order("created_at", { ascending: true }),
    sb.from("grinch_thefts").select("*").eq("mode", mode).eq("status", "active"),
    sb.from("grinch_operations").select("*").eq("mode", mode).order("created_at", { ascending: true }),
    includeAudit
      ? sb
          .from("grinch_audit_logs")
          .select("*")
          .eq("mode", mode)
          .order("created_at", { ascending: false })
          .limit(60)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (evRes.error || !evRes.data) {
    throw new Error(evRes.error?.message ?? "Evento não inicializado no banco.");
  }
  return {
    event: evRes.data as EventRow,
    teams: (teamsRes.data ?? []) as TeamRow[],
    thefts: (theftsRes.data ?? []) as TheftRow[],
    operations: (opsRes.data ?? []) as OperationRow[],
    auditLogs: (auditRes.data ?? []) as AuditLogRow[],
  };
}

async function bumpEventVersion(sb: SupabaseClient, mode: EventMode) {
  const { data } = await sb
    .from("grinch_events")
    .select("state_version")
    .eq("mode", mode)
    .single();
  const next = Number(data?.state_version ?? 1) + 1;
  await sb
    .from("grinch_events")
    .update({ state_version: next, updated_at: new Date().toISOString() })
    .eq("mode", mode);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(req.url);
  let route = url.pathname;
  const idx = route.indexOf("/grinch-api");
  if (idx !== -1) {
    route = route.slice(idx + "/grinch-api".length) || "/";
  }
  const mode = parseMode(url);
  const deviceToken = req.headers.get("x-device-token");
  const sb = getServiceClient();
  const apiBasePath = `${SUPABASE_URL}/functions/v1/grinch-api`;

  try {
    // 1. Server-gated Act 4 artwork (404 before reveal, served from private Storage bucket after reveal)
    if (req.method === "GET" && route === "/media/stage-art") {
      const { data: ev } = await sb
        .from("grinch_events")
        .select("phase")
        .eq("mode", mode)
        .maybeSingle();
      if (!ev || !isRevealedPhase(ev.phase as InternalPhase)) {
        return jsonResponse({ error: "Not found" }, 404);
      }
      const { data: fileBlob, error: dlErr } = await sb.storage
        .from("grinch-private")
        .download("secret-art.jpg");
      if (dlErr || !fileBlob) {
        return jsonResponse({ error: "Art not uploaded yet" }, 404);
      }
      return new Response(fileBlob, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          "Content-Type": "image/jpeg",
        },
      });
    }

    // One-time setup upload of secret art into private Storage bucket
    if (req.method === "PUT" && route === "/admin/secret-art") {
      const bytes = new Uint8Array(await req.arrayBuffer());
      if (bytes.byteLength < 1000) {
        return jsonResponse({ ok: false, error: "Imagem inválida." }, 400);
      }
      const { error } = await sb.storage
        .from("grinch-private")
        .upload("secret-art.jpg", bytes, {
          contentType: "image/jpeg",
          upsert: true,
        });
      if (error) return jsonResponse({ ok: false, error: error.message }, 500);
      return jsonResponse({ ok: true, size: bytes.byteLength });
    }

    // 2. Public state snapshot
    if (req.method === "GET" && route === "/state") {
      const snap = await loadModeSnapshot(sb, mode, false);
      const claimedTeamId = url.searchParams.get("lastTeamId");
      return jsonResponse(
        buildPublicState({
          event: snap.event,
          teams: snap.teams,
          thefts: snap.thefts,
          operations: snap.operations,
          deviceToken,
          claimedTeamId,
          apiBasePath,
          nowIso: new Date().toISOString(),
        }),
      );
    }

    // 3. Register new trio
    if (req.method === "POST" && route === "/teams/register") {
      const body = await readBody(req);
      const { data: ev } = await sb.from("grinch_events").select("phase").eq("mode", mode).single();
      if (ev && isRevealedPhase(ev.phase as InternalPhase)) {
        return jsonResponse({ ok: false, error: "Novos cadastros encerrados nesta etapa." }, 403);
      }
      if (!deviceToken || deviceToken.length < 12) {
        return jsonResponse({ ok: false, error: "Token de dispositivo inválido." }, 400);
      }
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const members = normalizeMembers(body.members);
      if (name.length < 2 || name.length > 60 || !members) {
        return jsonResponse({ ok: false, error: "Informe o nome do trio e os 3 integrantes." }, 400);
      }
      const color =
        typeof body.color === "string" && /^#[0-9A-Fa-f]{6}$/.test(body.color)
          ? body.color
          : TEAM_COLORS[0];
      const icon =
        typeof body.icon === "string" && (TEAM_ICONS as readonly string[]).includes(body.icon)
          ? body.icon
          : TEAM_ICONS[0];

      await sb
        .from("grinch_teams")
        .update({ device_token: null })
        .eq("mode", mode)
        .eq("device_token", deviceToken);

      const { data: created, error } = await sb
        .from("grinch_teams")
        .insert({
          mode,
          name,
          members,
          color,
          icon,
          device_token: deviceToken,
          transfer_code: generateTransferCode(),
        })
        .select("id")
        .single();

      if (error) {
        const isDup = error.code === "23505";
        return jsonResponse(
          { ok: false, error: isDup ? "Já existe um trio com este nome." : error.message },
          isDup ? 409 : 400,
        );
      }
      await bumpEventVersion(sb, mode);
      await broadcastSync(mode);
      return jsonResponse({ ok: true, teamId: created.id }, 201);
    }

    // 4. Claim existing trio
    if (req.method === "POST" && route === "/teams/claim") {
      if (!deviceToken || deviceToken.length < 12) {
        return jsonResponse({ ok: false, error: "Token de dispositivo inválido." }, 400);
      }
      const body = await readBody(req);
      const code =
        typeof body.transferCode === "string" ? body.transferCode.trim().toUpperCase() : "";
      const teamId = typeof body.teamId === "string" ? body.teamId.trim() : "";

      let target: TeamRow | null = null;
      if (code) {
        const { data } = await sb
          .from("grinch_teams")
          .select("*")
          .eq("mode", mode)
          .ilike("transfer_code", code)
          .maybeSingle();
        target = data as TeamRow | null;
        if (!target) {
          return jsonResponse({ ok: false, error: "Código de transferência não encontrado." }, 404);
        }
      } else if (teamId) {
        const { data } = await sb
          .from("grinch_teams")
          .select("*")
          .eq("mode", mode)
          .eq("id", teamId)
          .maybeSingle();
        target = data as TeamRow | null;
        if (!target) {
          return jsonResponse({ ok: false, error: "Trio não encontrado." }, 404);
        }
        if (target.device_token && target.device_token !== deviceToken) {
          return jsonResponse(
            {
              ok: false,
              error:
                "Este trio já está vinculado a outro celular. Peça ao coach para transferir o controle.",
            },
            409,
          );
        }
      } else {
        return jsonResponse(
          { ok: false, error: "Selecione um trio ou informe o código de transferência." },
          400,
        );
      }

      await sb
        .from("grinch_teams")
        .update({ device_token: null })
        .eq("mode", mode)
        .eq("device_token", deviceToken)
        .neq("id", target.id);

      const updates: Record<string, unknown> = {
        device_token: deviceToken,
        updated_at: new Date().toISOString(),
      };
      if (code) updates.transfer_code = generateTransferCode();

      const { error } = await sb.from("grinch_teams").update(updates).eq("id", target.id);
      if (error) return jsonResponse({ ok: false, error: error.message }, 400);

      await bumpEventVersion(sb, mode);
      await broadcastSync(mode);
      return jsonResponse({ ok: true, teamId: target.id });
    }

    // 5. Athlete RPC actions
    const startTeamMatch = route.match(/^\/teams\/([^/]+)\/start$/);
    if (req.method === "POST" && startTeamMatch) {
      const { data, error } = await sb.rpc("grinch_start_team", {
        p_mode: mode,
        p_team_id: startTeamMatch[1],
        p_device_token: deviceToken ?? "",
      });
      if (error) return jsonResponse({ ok: false, error: error.message }, 400);
      const res = data as Record<string, unknown>;
      if (res.ok && !res.alreadyStarted) await broadcastSync(mode);
      return jsonResponse(res, res.ok ? 200 : 403);
    }

    const act2Reps = route.match(/^\/teams\/([^/]+)\/act2\/reps$/);
    if (req.method === "POST" && act2Reps) {
      const body = await readBody(req);
      const { data, error } = await sb.rpc("grinch_record_act2_reps", {
        p_mode: mode,
        p_team_id: act2Reps[1],
        p_device_token: deviceToken ?? "",
        p_op_id: String(body.opId ?? ""),
        p_delta: Number(body.delta),
      });
      if (error) return jsonResponse({ ok: false, error: error.message }, 400);
      const res = data as Record<string, unknown>;
      if (res.ok && !res.duplicate) await broadcastSync(mode);
      return jsonResponse(res, res.ok ? 200 : res.code === "TARGET_LOCKED" ? 423 : 409);
    }

    const act2Undo = route.match(/^\/teams\/([^/]+)\/act2\/undo$/);
    if (req.method === "POST" && act2Undo) {
      const body = await readBody(req);
      const { data, error } = await sb.rpc("grinch_undo_last_action", {
        p_mode: mode,
        p_team_id: act2Undo[1],
        p_device_token: deviceToken ?? "",
        p_op_id: String(body.opId ?? ""),
        p_act: 2,
      });
      if (error) return jsonResponse({ ok: false, error: error.message }, 400);
      const res = data as Record<string, unknown>;
      if (res.ok && !res.duplicate) await broadcastSync(mode);
      return jsonResponse(res, res.ok ? 200 : 409);
    }

    const act2Steal = route.match(/^\/teams\/([^/]+)\/act2\/steal$/);
    if (req.method === "POST" && act2Steal) {
      const body = await readBody(req);
      const { data, error } = await sb.rpc("grinch_start_theft", {
        p_mode: mode,
        p_thief_team_id: act2Steal[1],
        p_target_team_id: String(body.targetTeamId ?? ""),
        p_device_token: deviceToken ?? "",
      });
      if (error) return jsonResponse({ ok: false, error: error.message }, 400);
      const res = data as Record<string, unknown>;
      if (res.ok) await broadcastSync(mode);
      return jsonResponse(res, res.ok ? 200 : 409);
    }

    const bonusReps = route.match(/^\/teams\/([^/]+)\/bonus\/reps$/);
    if (req.method === "POST" && bonusReps) {
      const body = await readBody(req);
      const { data, error } = await sb.rpc("grinch_record_act4_reps", {
        p_mode: mode,
        p_team_id: bonusReps[1],
        p_device_token: deviceToken ?? "",
        p_op_id: String(body.opId ?? ""),
        p_delta: Number(body.delta),
      });
      if (error) return jsonResponse({ ok: false, error: error.message }, 400);
      const res = data as Record<string, unknown>;
      if (res.ok && !res.duplicate) await broadcastSync(mode);
      return jsonResponse(res, res.ok ? 200 : 409);
    }

    const bonusUndo = route.match(/^\/teams\/([^/]+)\/bonus\/undo$/);
    if (req.method === "POST" && bonusUndo) {
      const body = await readBody(req);
      const { data, error } = await sb.rpc("grinch_undo_last_action", {
        p_mode: mode,
        p_team_id: bonusUndo[1],
        p_device_token: deviceToken ?? "",
        p_op_id: String(body.opId ?? ""),
        p_act: 4,
      });
      if (error) return jsonResponse({ ok: false, error: error.message }, 400);
      const res = data as Record<string, unknown>;
      if (res.ok && !res.duplicate) await broadcastSync(mode);
      return jsonResponse(res, res.ok ? 200 : 409);
    }

    const completeMatch = route.match(/^\/teams\/([^/]+)\/complete-stage$/);
    if (req.method === "POST" && completeMatch) {
      const body = await readBody(req);
      const stageMap: Record<string, number> = { act1: 1, act2: 2, act3: 3, bonus: 4 };
      const actNum = stageMap[String(body.stage ?? "")];
      if (!actNum) return jsonResponse({ ok: false, error: "Etapa inválida." }, 400);
      const { data, error } = await sb.rpc("grinch_complete_act", {
        p_mode: mode,
        p_team_id: completeMatch[1],
        p_device_token: deviceToken ?? "",
        p_act: actNum,
      });
      if (error) return jsonResponse({ ok: false, error: error.message }, 400);
      const res = data as Record<string, unknown>;
      if (res.ok) await broadcastSync(mode);
      return jsonResponse(res, res.ok ? 200 : 409);
    }

    // 6. Simplified Coach Admin Routes (direct access, no password required)
    if (route.startsWith("/admin/")) {
      if (req.method === "GET" && route === "/admin/state") {
        const snap = await loadModeSnapshot(sb, mode, true);
        return jsonResponse(
          buildAdminState({
            event: snap.event,
            teams: snap.teams,
            thefts: snap.thefts,
            auditLogs: snap.auditLogs,
            nowIso: new Date().toISOString(),
          }),
        );
      }

      if (req.method === "POST" && route === "/admin/phase") {
        const body = await readBody(req);
        const action = String(body.action ?? "");
        const nowIso = new Date().toISOString();
        const { data: ev } = await sb.from("grinch_events").select("*").eq("mode", mode).single();
        if (!ev) return jsonResponse({ ok: false, error: "Evento não encontrado." }, 404);

        const phaseMap: Record<string, InternalPhase> = {
          open_act1: "act1_open",
          close_act1: "act1_closed",
          open_act2: "act2_open",
          close_act2: "act2_closed",
          open_act3: "act3_open",
          close_act3: "act3_closed",
          start_act4: "act4_open",
          close_act4: "act4_closed",
        };
        const nextPhase = phaseMap[action];
        if (!nextPhase) return jsonResponse({ ok: false, error: "Ação inválida." }, 400);
        if (action === "start_act4" && !isRevealedPhase(ev.phase as InternalPhase)) {
          return jsonResponse(
            { ok: false, error: "Revele o Ato Secreto antes de iniciar o Ato 4." },
            409,
          );
        }

        if (action === "close_act1" || action === "open_act2") {
          await sb
            .from("grinch_teams")
            .update({ act1_status: "time_capped", updated_at: nowIso })
            .eq("mode", mode)
            .eq("act1_status", "pending");
        }
        if (action === "close_act2" || action === "open_act3") {
          await sb
            .from("grinch_thefts")
            .update({ status: "ended_by_act_close", ended_at: nowIso })
            .eq("mode", mode)
            .eq("status", "active");
          const { data: teams } = await sb
            .from("grinch_teams")
            .select("id, act2_wall_balls, act2_status")
            .eq("mode", mode);
          for (const t of teams ?? []) {
            await sb
              .from("grinch_teams")
              .update({
                act2_status: t.act2_status === "pending" ? "time_capped" : t.act2_status,
                act2_frozen_wall_balls: t.act2_wall_balls,
                updated_at: nowIso,
              })
              .eq("id", t.id);
          }
        }
        if (action === "close_act3") {
          await sb
            .from("grinch_teams")
            .update({ act3_status: "time_capped", updated_at: nowIso })
            .eq("mode", mode)
            .eq("act3_status", "pending");
        }
        if (action === "close_act4") {
          await sb
            .from("grinch_teams")
            .update({ act4_status: "time_capped", updated_at: nowIso })
            .eq("mode", mode)
            .eq("act4_status", "pending");
        }

        await sb
          .from("grinch_events")
          .update({
            phase: nextPhase,
            state_version: Number(ev.state_version) + 1,
            updated_at: nowIso,
          })
          .eq("mode", mode);

        await sb
          .from("grinch_audit_logs")
          .insert({ mode, action: `phase_${action}`, details: { phase: nextPhase } });

        await broadcastSync(mode);
        return jsonResponse({ ok: true, phase: nextPhase });
      }

      if (req.method === "POST" && route === "/admin/conversion") {
        const body = await readBody(req);
        const groupSize = Number(body.groupSize);
        const repsPerGroup = Number(body.repsPerGroup);
        if (
          !Number.isInteger(groupSize) ||
          groupSize <= 0 ||
          !Number.isInteger(repsPerGroup) ||
          repsPerGroup <= 0
        ) {
          return jsonResponse(
            { ok: false, error: "Grupo e repetições devem ser inteiros positivos." },
            400,
          );
        }
        const { data: ev } = await sb
          .from("grinch_events")
          .select("revealed_at, state_version")
          .eq("mode", mode)
          .single();
        if (ev?.revealed_at) {
          return jsonResponse(
            { ok: false, error: "A regra não pode ser alterada após a revelação." },
            409,
          );
        }
        await sb
          .from("grinch_events")
          .update({
            conversion_group_size: groupSize,
            conversion_reps_per_group: repsPerGroup,
            state_version: Number(ev?.state_version ?? 1) + 1,
            updated_at: new Date().toISOString(),
          })
          .eq("mode", mode);
        await sb.from("grinch_audit_logs").insert({
          mode,
          action: "update_conversion_rule",
          details: { groupSize, repsPerGroup },
        });
        await broadcastSync(mode);
        return jsonResponse({ ok: true, groupSize, repsPerGroup });
      }

      if (req.method === "POST" && route === "/admin/reveal") {
        const body = await readBody(req);
        if (body.confirm !== true) {
          return jsonResponse({ ok: false, error: "Confirmação obrigatória." }, 400);
        }
        const startImmediately = body.startImmediately !== false;
        const { data, error } = await sb.rpc("grinch_reveal_secret", {
          p_mode: mode,
          p_start_immediately: startImmediately,
        });
        if (error) return jsonResponse({ ok: false, error: error.message }, 400);
        await broadcastSync(mode);
        return jsonResponse(data);
      }

      if (req.method === "POST" && route === "/admin/reveal/skip-animation") {
        const body = await readBody(req);
        await sb
          .from("grinch_events")
          .update({ reveal_skip_tv_animation: Boolean(body.skip) })
          .eq("mode", mode);
        await bumpEventVersion(sb, mode);
        await broadcastSync(mode);
        return jsonResponse({ ok: true, skip: Boolean(body.skip) });
      }

      if (req.method === "POST" && route === "/admin/teams") {
        const body = await readBody(req);
        const name = typeof body.name === "string" ? body.name.trim() : "";
        const members = normalizeMembers(body.members);
        if (name.length < 2 || name.length > 60 || !members) {
          return jsonResponse({ ok: false, error: "Informe o nome e os 3 integrantes." }, 400);
        }
        const color =
          typeof body.color === "string" && /^#[0-9A-Fa-f]{6}$/.test(body.color)
            ? body.color
            : TEAM_COLORS[0];
        const icon =
          typeof body.icon === "string" && (TEAM_ICONS as readonly string[]).includes(body.icon)
            ? body.icon
            : TEAM_ICONS[0];
        const transferCode = generateTransferCode();
        const { data: created, error } = await sb
          .from("grinch_teams")
          .insert({ mode, name, members, color, icon, transfer_code: transferCode })
          .select("id, name, transfer_code")
          .single();
        if (error) {
          return jsonResponse(
            { ok: false, error: error.code === "23505" ? "Trio já existe." : error.message },
            error.code === "23505" ? 409 : 400,
          );
        }
        await sb.from("grinch_audit_logs").insert({
          mode,
          action: "create_team",
          team_id: created.id,
          team_name: created.name,
          details: { members, color, icon },
        });
        await bumpEventVersion(sb, mode);
        await broadcastSync(mode);
        return jsonResponse({ ok: true, teamId: created.id, transferCode: created.transfer_code }, 201);
      }

      const teamEdit = route.match(/^\/admin\/teams\/([^/]+)$/);
      if (teamEdit) {
        if (req.method === "PATCH") {
          const body = await readBody(req);
          const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
          if (typeof body.name === "string") updates.name = body.name.trim();
          if (body.members !== undefined) {
            const m = normalizeMembers(body.members);
            if (!m) return jsonResponse({ ok: false, error: "Informe os 3 integrantes." }, 400);
            updates.members = m;
          }
          if (typeof body.color === "string") updates.color = body.color;
          if (typeof body.icon === "string") updates.icon = body.icon;
          const { error } = await sb
            .from("grinch_teams")
            .update(updates)
            .eq("mode", mode)
            .eq("id", teamEdit[1]);
          if (error) return jsonResponse({ ok: false, error: error.message }, 400);
          await sb.from("grinch_audit_logs").insert({
            mode,
            action: "edit_team",
            team_id: teamEdit[1],
            details: updates,
          });
          await bumpEventVersion(sb, mode);
          await broadcastSync(mode);
          return jsonResponse({ ok: true });
        }
        if (req.method === "DELETE") {
          const { data: prev } = await sb
            .from("grinch_teams")
            .select("name")
            .eq("mode", mode)
            .eq("id", teamEdit[1])
            .maybeSingle();
          await sb.from("grinch_teams").delete().eq("mode", mode).eq("id", teamEdit[1]);
          await sb.from("grinch_audit_logs").insert({
            mode,
            action: "delete_team",
            team_id: teamEdit[1],
            team_name: prev?.name ?? null,
            details: {},
          });
          await bumpEventVersion(sb, mode);
          await broadcastSync(mode);
          return jsonResponse({ ok: true });
        }
      }

      const transferMatch = route.match(/^\/admin\/teams\/([^/]+)\/transfer$/);
      if (req.method === "POST" && transferMatch) {
        const newCode = generateTransferCode();
        const { data: team } = await sb
          .from("grinch_teams")
          .update({ device_token: null, transfer_code: newCode, updated_at: new Date().toISOString() })
          .eq("mode", mode)
          .eq("id", transferMatch[1])
          .select("name")
          .single();
        await sb.from("grinch_audit_logs").insert({
          mode,
          action: "transfer_device_release",
          team_id: transferMatch[1],
          team_name: team?.name ?? null,
          details: { newCode },
        });
        await bumpEventVersion(sb, mode);
        await broadcastSync(mode);
        return jsonResponse({ ok: true, transferCode: newCode });
      }

      const reopenMatch = route.match(/^\/admin\/teams\/([^/]+)\/reopen$/);
      if (req.method === "POST" && reopenMatch) {
        const body = await readBody(req);
        const act = Number(body.act);
        const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
        if (act === 1) {
          updates.act1_status = "pending";
          updates.act1_completed_at = null;
        } else if (act === 2) {
          updates.act2_status = "pending";
          updates.act2_completed_at = null;
          updates.act2_frozen_wall_balls = null;
        } else if (act === 3) {
          updates.act3_status = "pending";
          updates.act3_completed_at = null;
        } else if (act === 4) {
          updates.act4_status = "pending";
          updates.act4_completed_at = null;
          updates.act4_finish_order = null;
        } else {
          return jsonResponse({ ok: false, error: "Ato inválido." }, 400);
        }
        const { data: team } = await sb
          .from("grinch_teams")
          .update(updates)
          .eq("mode", mode)
          .eq("id", reopenMatch[1])
          .select("name")
          .single();
        await sb.from("grinch_audit_logs").insert({
          mode,
          action: "reopen_team",
          team_id: reopenMatch[1],
          team_name: team?.name ?? null,
          details: { act },
        });
        await bumpEventVersion(sb, mode);
        await broadcastSync(mode);
        return jsonResponse({ ok: true });
      }

      const correctMatch = route.match(/^\/admin\/teams\/([^/]+)\/correct$/);
      if (req.method === "POST" && correctMatch) {
        const body = await readBody(req);
        const act = Number(body.act);
        const value = Number(body.value);
        const reason = String(body.reason ?? "").trim() || "Correção administrativa";
        if (!Number.isInteger(value) || value < 0) {
          return jsonResponse({ ok: false, error: "Valor inválido." }, 400);
        }
        const { data: ev } = await sb.from("grinch_events").select("*").eq("mode", mode).single();
        const { data: team } = await sb
          .from("grinch_teams")
          .select("*")
          .eq("mode", mode)
          .eq("id", correctMatch[1])
          .single();
        if (!ev || !team) return jsonResponse({ ok: false, error: "Trio não encontrado." }, 404);

        if (act === 2) {
          if (ev.revealed_at) {
            return jsonResponse(
              { ok: false, error: "Presentes do Ato 2 não podem ser alterados após a revelação." },
              409,
            );
          }
          const updates: Record<string, unknown> = {
            act2_wall_balls: value,
            updated_at: new Date().toISOString(),
          };
          if (team.act2_frozen_wall_balls !== null || ev.phase !== "act2_open") {
            updates.act2_frozen_wall_balls = value;
          }
          await sb.from("grinch_teams").update(updates).eq("id", team.id);
          await sb.from("grinch_audit_logs").insert({
            mode,
            action: "correct_act2_count",
            team_id: team.id,
            team_name: team.name,
            details: { previous: team.act2_frozen_wall_balls ?? team.act2_wall_balls, next: value, reason },
          });
        } else if (act === 4) {
          if (!ev.revealed_at) {
            return jsonResponse({ ok: false, error: "Ato 4 ainda não foi revelado." }, 409);
          }
          const clamped = Math.min(team.act4_target ?? 0, Math.max(0, value));
          await sb
            .from("grinch_teams")
            .update({ act4_remaining: clamped, updated_at: new Date().toISOString() })
            .eq("id", team.id);
          await sb.from("grinch_audit_logs").insert({
            mode,
            action: "correct_act4_remaining",
            team_id: team.id,
            team_name: team.name,
            details: { previous: team.act4_remaining ?? 0, next: clamped, reason },
          });
        } else {
          return jsonResponse({ ok: false, error: "Ato inválido." }, 400);
        }

        await bumpEventVersion(sb, mode);
        await broadcastSync(mode);
        return jsonResponse({ ok: true });
      }

      const cancelTheft = route.match(/^\/admin\/thefts\/([^/]+)\/cancel$/);
      if (req.method === "POST" && cancelTheft) {
        const body = await readBody(req);
        const refundSteal = Boolean(body.refundSteal);
        const { data: th } = await sb
          .from("grinch_thefts")
          .select("*")
          .eq("mode", mode)
          .eq("id", cancelTheft[1])
          .eq("status", "active")
          .maybeSingle();
        if (!th) return jsonResponse({ ok: false, error: "Roubo ativo não encontrado." }, 404);
        await sb
          .from("grinch_thefts")
          .update({ status: "cancelled", ended_at: new Date().toISOString() })
          .eq("id", th.id);
        if (refundSteal) {
          await sb
            .from("grinch_teams")
            .update({ act2_steal_used: false })
            .eq("id", th.thief_team_id);
        }
        await sb.from("grinch_audit_logs").insert({
          mode,
          action: "cancel_theft",
          team_id: th.target_team_id,
          details: { theftId: th.id, refundSteal },
        });
        await bumpEventVersion(sb, mode);
        await broadcastSync(mode);
        return jsonResponse({ ok: true });
      }

      if (req.method === "POST" && route === "/admin/rehearsal/seed") {
        if (mode !== "rehearsal") {
          return jsonResponse({ ok: false, error: "Disponível apenas no modo ensaio." }, 400);
        }
        const samples = [
          { name: "Trio Montanha", members: ["Ana", "Bruno", "Carla"], color: "#FFD130", icon: "tree" },
          { name: "Ladrões de Wall Ball", members: ["Diego", "Eva", "Felipe"], color: "#E03E32", icon: "gift" },
          { name: "Trenó Turbo", members: ["Gabi", "Henrique", "Igor"], color: "#34D399", icon: "zap" },
          { name: "Bode Noel Squad", members: ["Júlia", "Lucas", "Marina"], color: "#60A5FA", icon: "star" },
        ];
        for (const s of samples) {
          await sb.from("grinch_teams").insert({
            mode: "rehearsal",
            ...s,
            transfer_code: generateTransferCode(),
          });
        }
        await bumpEventVersion(sb, "rehearsal");
        await broadcastSync("rehearsal");
        return jsonResponse({ ok: true });
      }

      if (req.method === "POST" && route === "/admin/reset") {
        const body = await readBody(req);
        if (String(body.confirmText ?? "").trim().toUpperCase() !== "REINICIAR") {
          return jsonResponse({ ok: false, error: "Digite REINICIAR para confirmar." }, 400);
        }
        await sb.from("grinch_thefts").delete().eq("mode", mode);
        await sb.from("grinch_operations").delete().eq("mode", mode);
        await sb.from("grinch_teams").delete().eq("mode", mode);
        await sb.from("grinch_audit_logs").delete().eq("mode", mode);
        await sb
          .from("grinch_events")
          .update({
            phase: "lobby",
            state_version: 1,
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
            updated_at: new Date().toISOString(),
          })
          .eq("mode", mode);
        await broadcastSync(mode);
        return jsonResponse({ ok: true });
      }
    }

    return jsonResponse({ ok: false, error: "Rota não encontrada." }, 404);
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : "Erro interno no servidor." },
      500,
    );
  }
});
