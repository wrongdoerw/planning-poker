import { useCallback, useEffect, useRef, useState } from 'react';

export type ToastVariant = 'success' | 'info' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  message: string;
}

const MAX_TOASTS = 4;
const DEDUP_WINDOW_MS = 1500;
const DEFAULT_DURATION_MS = 4000;

export function useToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());
  const lastShownRef = useRef<{ key: string; at: number } | null>(null);

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const push = useCallback(
    (variant: ToastVariant, message: string, durationMs = DEFAULT_DURATION_MS) => {
      const trimmed = message.trim();
      if (!trimmed) return;

      const dedupKey = `${variant}:${trimmed}`;
      const now = Date.now();
      if (
        lastShownRef.current &&
        lastShownRef.current.key === dedupKey &&
        now - lastShownRef.current.at < DEDUP_WINDOW_MS
      ) {
        return;
      }
      lastShownRef.current = { key: dedupKey, at: now };

      const id = `${now}-${Math.random().toString(36).slice(2, 8)}`;

      setToasts((prev) => {
        const next = [...prev, { id, variant, message: trimmed }];
        if (next.length > MAX_TOASTS) {
          const evicted = next.shift();
          if (evicted) {
            const evictedTimer = timersRef.current.get(evicted.id);
            if (evictedTimer !== undefined) {
              window.clearTimeout(evictedTimer);
              timersRef.current.delete(evicted.id);
            }
          }
        }
        return next;
      });

      const timer = window.setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, durationMs);

      timersRef.current.set(id, timer);
    },
    [],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  return {
    toasts,
    pushToast: push,
    dismissToast: dismiss,
  };
}
