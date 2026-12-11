import { useState, type FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Eye, Layers } from 'lucide-react';
import { LIMITS, type ApiError, type UserRole } from '../../../shared/protocol';
import type { ConnectionState } from '../hooks/useRoomConnection';
import { ConnectionBadge } from './ConnectionBadge';

interface DirectJoinModalProps {
  roomCode: string;
  connectionState: ConnectionState;
  isSubmitting: boolean;
  serverError: ApiError | null;
  onClearError: () => void;
  onJoin: (nickname: string, role: UserRole) => Promise<unknown>;
  onGoHome: () => void;
}

export function DirectJoinModal({
  roomCode,
  connectionState,
  isSubmitting,
  serverError,
  onClearError,
  onJoin,
  onGoHome,
}: DirectJoinModalProps) {
  const [nickname, setNickname] = useState('');
  const [isSpectator, setIsSpectator] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const displayedError = localError ?? serverError?.message ?? null;
  const isOffline = connectionState !== 'connected';

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    onClearError();

    const trimmed = nickname.trim();
    if (trimmed.length < LIMITS.NICKNAME_MIN || trimmed.length > LIMITS.NICKNAME_MAX) {
      setLocalError(
        `Имя должно содержать от ${LIMITS.NICKNAME_MIN} до ${LIMITS.NICKNAME_MAX} символов.`,
      );
      return;
    }

    await onJoin(trimmed, isSpectator ? 'spectator' : 'player');
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-[#0F172A]">
      <header className="border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5 sm:px-6">
          <button
            type="button"
            onClick={onGoHome}
            className="flex items-center gap-2.5 text-left transition-opacity hover:opacity-80"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#4F46E5] text-white">
              <Layers className="h-4 w-4" />
            </div>
            <span className="text-base font-semibold tracking-tight text-[#0F172A]">
              Planning Poker
            </span>
          </button>

          <ConnectionBadge state={connectionState} />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-10 sm:px-6">
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-xs sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-lg font-semibold tracking-tight text-[#0F172A]">
              Вход в комнату
            </h1>
            <span className="rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 font-mono text-xs font-semibold tracking-widest text-[#0F172A]">
              {roomCode}
            </span>
          </div>

          <p className="mt-1.5 text-sm text-[#64748B]">
            Представьтесь, чтобы присоединиться к оценке задач.
          </p>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
            <div>
              <label
                htmlFor="direct-join-nickname"
                className="block text-sm font-medium text-[#0F172A]"
              >
                Ваше имя
              </label>
              <input
                id="direct-join-nickname"
                type="text"
                value={nickname}
                onChange={(e) => {
                  setNickname(e.target.value);
                  if (localError) setLocalError(null);
                  if (serverError) onClearError();
                }}
                maxLength={LIMITS.NICKNAME_MAX}
                placeholder="Например, Мария"
                autoComplete="name"
                autoFocus
                className="mt-1.5 block w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/15"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 transition-colors hover:border-[#CBD5E1]">
              <input
                type="checkbox"
                checked={isSpectator}
                onChange={(e) => setIsSpectator(e.target.checked)}
                className="h-4 w-4 rounded border-[#CBD5E1] text-[#4F46E5] focus:ring-[#4F46E5]"
              />
              <span className="inline-flex items-center gap-1.5 text-sm text-[#0F172A]">
                <Eye className="h-4 w-4 text-[#64748B]" />
                Наблюдатель
              </span>
            </label>

            {displayedError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
              >
                {displayedError}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting || isOffline}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#4F46E5] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span>{isSubmitting ? 'Подключаемся...' : 'Войти в комнату'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <button
            type="button"
            onClick={onGoHome}
            className="mt-4 inline-flex w-full items-center justify-center gap-1.5 py-1.5 text-xs font-medium text-[#64748B] transition-colors hover:text-[#0F172A]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Вернуться на главную</span>
          </button>
        </div>
      </main>
    </div>
  );
}
