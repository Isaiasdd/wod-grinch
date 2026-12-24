import type { EventMode, QueuedCounterOp } from '../types/publicApi';

const DEVICE_TOKEN_KEY = 'echobox_grinch_2026_device_token_v1';
const LAST_TEAM_PREFIX = 'echobox_grinch_2026_last_team_';
const OUTBOX_KEY = 'echobox_grinch_2026_outbox_v1';
const ADMIN_TOKEN_KEY = 'echobox_grinch_2026_coach_token_v1';

let cachedDeviceToken: string | null = null;

export function getOrCreateDeviceToken(): string {
  if (cachedDeviceToken) return cachedDeviceToken;
  try {
    const existing = localStorage.getItem(DEVICE_TOKEN_KEY);
    if (existing && existing.length >= 16) {
      cachedDeviceToken = existing;
      return existing;
    }
    const generated =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(DEVICE_TOKEN_KEY, generated);
    cachedDeviceToken = generated;
    return generated;
  } catch {
    const fallback = `dev-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    cachedDeviceToken = fallback;
    return fallback;
  }
}

export function loadLastTeamId(mode: EventMode): string | null {
  try {
    return localStorage.getItem(`${LAST_TEAM_PREFIX}${mode}`);
  } catch {
    return null;
  }
}

export function saveLastTeamId(mode: EventMode, teamId: string | null): void {
  try {
    const key = `${LAST_TEAM_PREFIX}${mode}`;
    if (!teamId) localStorage.removeItem(key);
    else localStorage.setItem(key, teamId);
  } catch {
    // Ignore storage errors
  }
}

export function loadOutbox(): QueuedCounterOp[] {
  try {
    const raw = localStorage.getItem(OUTBOX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as QueuedCounterOp[]) : [];
  } catch {
    return [];
  }
}

export function saveOutbox(ops: QueuedCounterOp[]): void {
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(ops));
  } catch {
    // Ignore storage errors
  }
}

export function loadAdminToken(): string | null {
  try {
    return sessionStorage.getItem(ADMIN_TOKEN_KEY) || localStorage.getItem(ADMIN_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function saveAdminToken(token: string | null): void {
  try {
    if (!token) {
      sessionStorage.removeItem(ADMIN_TOKEN_KEY);
      localStorage.removeItem(ADMIN_TOKEN_KEY);
    } else {
      sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
      localStorage.setItem(ADMIN_TOKEN_KEY, token);
    }
  } catch {
    // Ignore
  }
}

export function generateOpId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return `op-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
