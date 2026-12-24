import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  sendAct2RepsApi,
  sendAct2UndoApi,
  sendBonusRepsApi,
  sendBonusUndoApi,
} from '../lib/api';
import { generateOpId, loadOutbox, saveOutbox } from '../lib/storage';
import type { EventMode, QueuedCounterOp } from '../types/publicApi';

export function useCounterOutbox(params: {
  mode: EventMode;
  teamId: string | null;
  onValueConfirmed: (
    teamId: string,
    channel: 'act2' | 'bonus',
    valueAfter: number,
    canUndo: boolean,
  ) => void;
  onSynced: () => Promise<void>;
  onErrorNotice: (msg: string) => void;
}) {
  const { mode, teamId, onValueConfirmed, onSynced, onErrorNotice } = params;
  const [queue, setQueue] = useState<QueuedCounterOp[]>(() => loadOutbox());
  const [flushing, setFlushing] = useState(false);
  const flushingRef = useRef(false);
  const queueRef = useRef(queue);
  queueRef.current = queue;

  const updateQueue = useCallback((updater: (prev: QueuedCounterOp[]) => QueuedCounterOp[]) => {
    setQueue((prev) => {
      const next = updater(prev);
      saveOutbox(next);
      queueRef.current = next;
      return next;
    });
  }, []);

  const flush = useCallback(async () => {
    if (flushingRef.current) return;
    if (queueRef.current.length === 0) return;

    flushingRef.current = true;
    setFlushing(true);

    try {
      while (queueRef.current.length > 0) {
        const op = queueRef.current[0];
        let res;
        if (op.channel === 'act2') {
          res =
            op.kind === 'reps'
              ? await sendAct2RepsApi(op.mode, op.teamId, op.opId, (op.delta ?? 1) as 1 | 5 | 10)
              : await sendAct2UndoApi(op.mode, op.teamId, op.opId);
        } else {
          res =
            op.kind === 'reps'
              ? await sendBonusRepsApi(op.mode, op.teamId, op.opId, (op.delta ?? -1) as -1 | -2 | -5)
              : await sendBonusUndoApi(op.mode, op.teamId, op.opId);
        }

        if (res.networkError) {
          // Stop flushing and keep op queued until connectivity returns
          break;
        }

        // Apply confirmed server value AND dequeue the op in the same React render batch
        // so the number NEVER snaps back to the old value before refresh() finishes.
        if (res.ok && typeof res.data?.valueAfter === 'number') {
          onValueConfirmed(op.teamId, op.channel, res.data.valueAfter, op.kind !== 'undo');
        }
        updateQueue((prev) => prev.filter((item) => item.opId !== op.opId));

        if (!res.ok) {
          onErrorNotice(res.error ?? 'Ação não aceita pelo servidor.');
          await onSynced();
        }
      }

      // Sync rankings/other teams once the burst of taps settles
      if (queueRef.current.length === 0) {
        void onSynced();
      }
    } finally {
      flushingRef.current = false;
      setFlushing(false);
    }
  }, [onErrorNotice, onSynced, onValueConfirmed, updateQueue]);

  useEffect(() => {
    if (queue.length > 0) {
      void flush();
    }
  }, [queue.length, flush]);

  useEffect(() => {
    const onOnline = () => void flush();
    window.addEventListener('online', onOnline);
    const retryTimer = window.setInterval(() => {
      if (queueRef.current.length > 0) void flush();
    }, 2500);
    return () => {
      window.removeEventListener('online', onOnline);
      window.clearInterval(retryTimer);
    };
  }, [flush]);

  const enqueueOp = useCallback(
    (input: Omit<QueuedCounterOp, 'opId' | 'createdAt'>) => {
      const op: QueuedCounterOp = {
        ...input,
        opId: generateOpId(),
        createdAt: Date.now(),
      };
      updateQueue((prev) => [...prev, op]);
      return op.opId;
    },
    [updateQueue],
  );

  const pendingForTeam = useMemo(
    () => queue.filter((op) => op.mode === mode && op.teamId === teamId),
    [mode, queue, teamId],
  );

  return {
    pendingOps: pendingForTeam,
    pendingCount: pendingForTeam.length,
    flushing,
    enqueueOp,
    flush,
  };
}
