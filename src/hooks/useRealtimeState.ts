import { useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchPublicState,
  getApiBaseUrl,
  getSupabaseRealtimeClient,
  isLocalDevApi,
} from '../lib/api';
import { saveLastTeamId } from '../lib/storage';
import type { EventMode, PublicEventState } from '../types/publicApi';

export type ConnectionHealth = 'connecting' | 'live' | 'reconnecting' | 'offline';

export function useRealtimeState(mode: EventMode) {
  const [state, setState] = useState<PublicEventState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connection, setConnection] = useState<ConnectionHealth>('connecting');
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const inFlightRef = useRef(false);
  const queuedRefreshRef = useRef(false);
  const writeEpochRef = useRef(0);

  const applyConfirmedValue = useCallback(
    (teamId: string, channel: 'act2' | 'bonus', valueAfter: number, canUndo: boolean) => {
      writeEpochRef.current += 1;
      setState((prev) => {
        if (!prev) return prev;
        if (channel === 'act2') {
          let boxTotal = 0;
          const nextTeams = prev.teams.map((t) => {
            const nextPresents = t.id === teamId ? valueAfter : t.act2Presents;
            boxTotal += nextPresents;
            return t.id === teamId
              ? { ...t, act2Presents: nextPresents, canUndo }
              : t;
          });
          return { ...prev, boxTotalPresents: boxTotal, teams: nextTeams };
        }

        const nextTeams = prev.teams.map((t) =>
          t.id === teamId ? { ...t, canUndo } : t,
        );
        const nextBonus = prev.bonusStage
          ? {
              ...prev.bonusStage,
              teams: prev.bonusStage.teams.map((bt) =>
                bt.teamId === teamId
                  ? {
                      ...bt,
                      remaining: valueAfter,
                      completedReps: Math.max(0, bt.target - valueAfter),
                    }
                  : bt,
              ),
            }
          : undefined;
        return { ...prev, teams: nextTeams, bonusStage: nextBonus };
      });
    },
    [],
  );

  const refresh = useCallback(async () => {
    if (inFlightRef.current) {
      queuedRefreshRef.current = true;
      return;
    }
    inFlightRef.current = true;
    try {
      do {
        queuedRefreshRef.current = false;
        const startEpoch = writeEpochRef.current;
        const res = await fetchPublicState(mode);
        if (res.ok && res.data) {
          // If a newer confirmed write completed while this GET was in flight,
          // discard the stale snapshot and fetch once more so counters never flash backwards.
          if (writeEpochRef.current !== startEpoch) {
            queuedRefreshRef.current = true;
            continue;
          }
          const serverMs = Date.parse(res.data.serverTime);
          if (!Number.isNaN(serverMs)) {
            setServerOffsetMs(serverMs - Date.now());
          }
          if (res.data.myTeamId) {
            saveLastTeamId(mode, res.data.myTeamId);
          }
          setState(res.data);
          setError(null);
          setConnection((prev) => (prev === 'offline' ? 'live' : prev));
        } else {
          setError(res.error ?? 'Falha ao sincronizar com o servidor.');
          if (res.networkError || (typeof navigator !== 'undefined' && !navigator.onLine)) {
            setConnection('offline');
          } else {
            setConnection('reconnecting');
          }
        }
      } while (queuedRefreshRef.current);
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    setLoading(true);
    void refresh();

    const onOnline = () => {
      setConnection('reconnecting');
      void refresh();
    };
    const onOffline = () => setConnection('offline');
    const onVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisible);

    let cleanupRealtime = () => {};

    if (isLocalDevApi()) {
      const es = new EventSource(`${getApiBaseUrl()}/events?mode=${mode}`);
      es.onopen = () => setConnection('live');
      es.onmessage = () => {
        void refresh();
      };
      es.onerror = () => {
        setConnection(navigator.onLine ? 'reconnecting' : 'offline');
      };
      cleanupRealtime = () => es.close();
    } else {
      const sb = getSupabaseRealtimeClient();
      const channel = sb
        .channel(`grinch-sync-${mode}`)
        .on('broadcast', { event: 'sync' }, () => {
          void refresh();
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') setConnection('live');
          else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            setConnection(navigator.onLine ? 'reconnecting' : 'offline');
          }
        });
      cleanupRealtime = () => {
        void sb.removeChannel(channel);
      };
    }

    // Safety periodic resync (every 6 seconds) for wall TVs & unstable gym Wi-Fi
    const resyncId = window.setInterval(() => {
      void refresh();
    }, 6000);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(resyncId);
      cleanupRealtime();
    };
  }, [mode, refresh]);

  // 250ms ticker ONLY while an active 60-second theft is running so countdown is exact & smooth
  const hasActiveThefts = Boolean(state && state.activeThefts.length > 0);
  useEffect(() => {
    if (!hasActiveThefts) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      // If any theft just expired locally, immediately fetch authoritative server state
      if (state) {
        const estimatedServerNow = current + serverOffsetMs;
        const justExpired = state.activeThefts.some(
          (th) => Date.parse(th.expiresAt) <= estimatedServerNow + 150,
        );
        if (justExpired) {
          void refresh();
        }
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [hasActiveThefts, refresh, serverOffsetMs, state]);

  const estimatedServerNowMs = nowMs + serverOffsetMs;

  return {
    state,
    loading,
    error,
    connection,
    serverOffsetMs,
    estimatedServerNowMs,
    applyConfirmedValue,
    refresh,
  };
}
