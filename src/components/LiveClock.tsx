import { memo, useEffect, useState } from 'react';
import { formatDuration } from '../lib/time';

interface LiveClockProps {
  startedAt: string;
  running: boolean;
  frozenElapsedMs?: number;
  serverOffsetMs?: number;
  includeTenths?: boolean;
  className?: string;
}

export const LiveClock = memo(function LiveClock({
  startedAt,
  running,
  frozenElapsedMs = 0,
  serverOffsetMs = 0,
  includeTenths = false,
  className = '',
}: LiveClockProps) {
  const compute = () =>
    running
      ? Math.max(0, Date.now() + serverOffsetMs - Date.parse(startedAt))
      : frozenElapsedMs;

  const [elapsedMs, setElapsedMs] = useState<number>(compute);

  useEffect(() => {
    if (!running) {
      setElapsedMs(frozenElapsedMs);
      return;
    }

    const startEpoch = Date.parse(startedAt);
    const update = () => {
      setElapsedMs(Math.max(0, Date.now() + serverOffsetMs - startEpoch));
    };

    update();
    const interval = window.setInterval(update, includeTenths ? 200 : 1000);
    return () => window.clearInterval(interval);
  }, [startedAt, running, frozenElapsedMs, serverOffsetMs, includeTenths]);

  return (
    <span className={`tabular-nums ${className}`} aria-live="off">
      {formatDuration(elapsedMs, includeTenths)}
    </span>
  );
});
