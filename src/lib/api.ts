import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { EventMode, PublicEventState } from '../types/publicApi';
import { getOrCreateDeviceToken, loadLastTeamId } from './storage';

const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://rfxpuazdmjjlirugirym.supabase.co';
const SUPABASE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  'sb_publishable_eNlXsoprwmPzfDKDOqloqw_7daMAf8t';

const EXPLICIT_API_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim();

export function getApiBaseUrl(): string {
  if (EXPLICIT_API_BASE) return EXPLICIT_API_BASE.replace(/\/$/, '');
  return `${SUPABASE_URL}/functions/v1/grinch-api`;
}

export function isLocalDevApi(): boolean {
  const base = getApiBaseUrl();
  return base.startsWith('/api') || base.includes('127.0.0.1') || base.includes('localhost');
}

let cachedSupabase: SupabaseClient | null = null;
export function getSupabaseRealtimeClient(): SupabaseClient {
  if (cachedSupabase) return cachedSupabase;
  cachedSupabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: { params: { eventsPerSecond: 10 } },
  });
  return cachedSupabase;
}

export interface ApiResponse<T = Record<string, unknown>> {
  ok: boolean;
  status: number;
  data?: T;
  error?: string;
  code?: string;
  networkError?: boolean;
}

export async function apiRequest<T = Record<string, unknown>>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    mode: EventMode;
    body?: Record<string, unknown>;
    adminToken?: string | null;
    query?: Record<string, string | null | undefined>;
  },
): Promise<ApiResponse<T>> {
  const base = getApiBaseUrl();
  const params = new URLSearchParams({ mode: options.mode });
  if (options.query) {
    for (const [k, v] of Object.entries(options.query)) {
      if (v) params.set(k, v);
    }
  }
  const url = `${base}${path}?${params.toString()}`;
  const headers: Record<string, string> = {
    'x-device-token': getOrCreateDeviceToken(),
  };
  if (!isLocalDevApi()) {
    headers.apikey = SUPABASE_KEY;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.adminToken) {
    headers.Authorization = `Bearer ${options.adminToken}`;
  }

  try {
    const res = await fetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: 'no-store',
    });

    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        data: json as T,
        error: typeof json.error === 'string' ? json.error : `Erro HTTP ${res.status}`,
        code: typeof json.code === 'string' ? json.code : undefined,
      };
    }

    return {
      ok: true,
      status: res.status,
      data: json as T,
    };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      networkError: true,
      error: err instanceof Error ? err.message : 'Sem conexão com o servidor.',
    };
  }
}

export async function fetchPublicState(mode: EventMode): Promise<ApiResponse<PublicEventState>> {
  return apiRequest<PublicEventState>('/state', {
    method: 'GET',
    mode,
    query: { lastTeamId: loadLastTeamId(mode) },
  });
}

export async function registerTeamApi(
  mode: EventMode,
  payload: { name: string; members: [string, string, string]; color: string; icon: string },
) {
  return apiRequest<{ ok: boolean; teamId: string }>('/teams/register', {
    method: 'POST',
    mode,
    body: payload,
  });
}

export async function claimTeamApi(
  mode: EventMode,
  payload: { teamId?: string; transferCode?: string },
) {
  return apiRequest<{ ok: boolean; teamId: string }>('/teams/claim', {
    method: 'POST',
    mode,
    body: payload,
  });
}

export async function startTeamApi(mode: EventMode, teamId: string) {
  return apiRequest<{ ok: boolean; startedAt?: string }>(`/teams/${teamId}/start`, {
    method: 'POST',
    mode,
    body: {},
  });
}

export async function sendAct2RepsApi(
  mode: EventMode,
  teamId: string,
  opId: string,
  delta: 1 | 5 | 10,
) {
  return apiRequest<{ ok: boolean; duplicate?: boolean; valueAfter?: number }>(
    `/teams/${teamId}/act2/reps`,
    {
      method: 'POST',
      mode,
      body: { opId, delta },
    },
  );
}

export async function sendAct2UndoApi(mode: EventMode, teamId: string, opId: string) {
  return apiRequest<{ ok: boolean; valueAfter?: number }>(`/teams/${teamId}/act2/undo`, {
    method: 'POST',
    mode,
    body: { opId },
  });
}

export async function startTheftApi(mode: EventMode, teamId: string, targetTeamId: string) {
  return apiRequest<{ ok: boolean; theftId?: string; expiresAt?: string }>(
    `/teams/${teamId}/act2/steal`,
    {
      method: 'POST',
      mode,
      body: { targetTeamId },
    },
  );
}

export async function sendBonusRepsApi(
  mode: EventMode,
  teamId: string,
  opId: string,
  delta: -1 | -2 | -5,
) {
  return apiRequest<{ ok: boolean; duplicate?: boolean; valueAfter?: number; appliedDelta?: number }>(
    `/teams/${teamId}/bonus/reps`,
    {
      method: 'POST',
      mode,
      body: { opId, delta },
    },
  );
}

export async function sendBonusUndoApi(mode: EventMode, teamId: string, opId: string) {
  return apiRequest<{ ok: boolean; valueAfter?: number }>(`/teams/${teamId}/bonus/undo`, {
    method: 'POST',
    mode,
    body: { opId },
  });
}

export async function completeStageApi(
  mode: EventMode,
  teamId: string,
  stage: 'act1' | 'act2' | 'act3' | 'bonus',
) {
  return apiRequest<{ ok: boolean; finishOrder?: number | null }>(
    `/teams/${teamId}/complete-stage`,
    {
      method: 'POST',
      mode,
      body: { stage },
    },
  );
}
