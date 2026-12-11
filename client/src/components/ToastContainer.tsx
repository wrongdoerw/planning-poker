import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import type { ToastItem, ToastVariant } from '../hooks/useToasts';

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

const VARIANT_STYLES: Record<
  ToastVariant,
  { container: string; iconClass: string; Icon: typeof Info }
> = {
  success: {
    container: 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]',
    iconClass: 'text-[#16A34A]',
    Icon: CheckCircle2,
  },
  info: {
    container: 'border-indigo-200 bg-white text-[#0F172A]',
    iconClass: 'text-[#4F46E5]',
    Icon: Info,
  },
  warning: {
    container: 'border-amber-200 bg-amber-50 text-amber-900',
    iconClass: 'text-amber-600',
    Icon: AlertTriangle,
  },
  error: {
    container: 'border-red-200 bg-red-50 text-red-800',
    iconClass: 'text-red-600',
    Icon: AlertCircle,
  },
};

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) {
    return null;
  }

  return (
    <div
      className="pointer-events-none fixed left-4 right-4 top-16 z-50 flex flex-col items-end gap-2 sm:left-auto sm:right-5 sm:top-18 sm:w-96"
      aria-live="polite"
      aria-atomic="false"
    >
      {toasts.map((toast) => {
        const style = VARIANT_STYLES[toast.variant];
        const Icon = style.Icon;

        return (
          <div
            key={toast.id}
            role={toast.variant === 'error' || toast.variant === 'warning' ? 'alert' : 'status'}
            className={`pointer-events-auto flex w-full items-start justify-between gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs font-medium shadow-sm transition-all ${style.container}`}
          >
            <div className="flex items-start gap-2 min-w-0">
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${style.iconClass}`} />
              <span className="leading-relaxed break-words">{toast.message}</span>
            </div>

            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="shrink-0 rounded p-0.5 opacity-60 transition-opacity hover:opacity-100"
              aria-label="Закрыть уведомление"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
