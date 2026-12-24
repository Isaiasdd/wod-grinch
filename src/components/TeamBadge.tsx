import {
  Bell,
  Crown,
  Dumbbell,
  Flame,
  Gift,
  Snowflake,
  Star,
  Trees,
  Trophy,
  Zap,
} from 'lucide-react';

export function TeamIcon({
  icon,
  className = 'h-5 w-5',
}: {
  icon: string;
  className?: string;
}) {
  switch (icon) {
    case 'tree':
      return <Trees className={className} aria-hidden="true" />;
    case 'star':
      return <Star className={className} aria-hidden="true" />;
    case 'snowflake':
      return <Snowflake className={className} aria-hidden="true" />;
    case 'flame':
      return <Flame className={className} aria-hidden="true" />;
    case 'dumbbell':
      return <Dumbbell className={className} aria-hidden="true" />;
    case 'trophy':
      return <Trophy className={className} aria-hidden="true" />;
    case 'zap':
      return <Zap className={className} aria-hidden="true" />;
    case 'bell':
      return <Bell className={className} aria-hidden="true" />;
    case 'crown':
      return <Crown className={className} aria-hidden="true" />;
    case 'gift':
    default:
      return <Gift className={className} aria-hidden="true" />;
  }
}

export function TeamBadge({
  color,
  icon,
  size = 'md',
}: {
  color: string;
  icon: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const dims =
    size === 'sm'
      ? 'h-8 w-8 rounded-lg'
      : size === 'lg'
        ? 'h-12 w-12 rounded-2xl'
        : 'h-10 w-10 rounded-xl';
  const iconSize = size === 'sm' ? 'h-4 w-4' : size === 'lg' ? 'h-6 w-6' : 'h-5 w-5';

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center border border-white/15 shadow-sm ${dims}`}
      style={{
        backgroundColor: `${color}22`,
        color,
        borderColor: `${color}66`,
      }}
    >
      <TeamIcon icon={icon} className={iconSize} />
    </span>
  );
}
