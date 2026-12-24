import { useMemo } from 'react';

const COLORS = ['#FFD130', '#E03E32', '#34D399', '#FFF4DB', '#F59E0B'];

export function ConfettiBurst() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 42 }, (_, i) => ({
        id: i,
        left: `${(i * 23 + 7) % 98}%`,
        color: COLORS[i % COLORS.length],
        delay: `${((i * 137) % 1400) / 1000}s`,
        duration: `${2.2 + ((i * 73) % 1500) / 1000}s`,
        size: 7 + (i % 6),
        round: i % 3 === 0,
      })),
    [],
  );

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
    >
      {pieces.map((p) => (
        <span
          key={p.id}
          className="animate-confetti absolute -top-4 block"
          style={
            {
              left: p.left,
              width: `${p.size}px`,
              height: `${p.round ? p.size : p.size * 1.6}px`,
              borderRadius: p.round ? '9999px' : '2px',
              backgroundColor: p.color,
              '--fall-delay': p.delay,
              '--fall-duration': p.duration,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
