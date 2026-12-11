import { RefreshCw, Wifi, WifiOff } from 'lucide-react';
import type { ConnectionState } from '../hooks/useRoomConnection';

interface ConnectionBadgeProps {
  state: ConnectionState;
}

export function ConnectionBadge({ state }: ConnectionBadgeProps) {
  const config = {
    connected: {
      label: 'Онлайн',
      badgeClass: 'bg-[#F0FDF4] text-[#16A34A] border-[#BBF7D0]',
      dotClass: 'bg-[#16A34A]',
      Icon: Wifi,
    },
    reconnecting: {
      label: 'Переподключение...',
      badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
      dotClass: 'bg-amber-500 animate-pulse',
      Icon: RefreshCw,
    },
    disconnected: {
      label: 'Нет связи',
      badgeClass: 'bg-red-50 text-red-700 border-red-200',
      dotClass: 'bg-red-600',
      Icon: WifiOff,
    },
  }[state];

  const Icon = config.Icon;

  return (
    <div
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${config.badgeClass}`}
      aria-live="polite"
    >
      <span className={`h-1.5 w-1.5 rounded-full ${config.dotClass}`} />
      <Icon className={`h-3.5 w-3.5 ${state === 'reconnecting' ? 'animate-spin' : ''}`} />
      <span>{config.label}</span>
    </div>
  );
}
