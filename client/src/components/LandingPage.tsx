import { useState, type FormEvent } from 'react';
import { ArrowRight, Eye, Layers, Plus, Users } from 'lucide-react';
import { LIMITS, type ApiError, type UserRole } from '../../../shared/protocol';
import type { ConnectionState } from '../hooks/useRoomConnection';
import { ConnectionBadge } from './ConnectionBadge';

interface LandingPageProps {
  connectionState: ConnectionState;
  initialNickname: string;
  initialRole: UserRole;
  isSubmitting: boolean;
  serverError: ApiError | null;
  onClearError: () => void;
  onCreateRoom: (nickname: string, role: UserRole) => Promise<unknown>;
  onJoinRoom: (roomCode: string, nickname: string, role: UserRole) => Promise<unknown>;
}

type LandingTab = 'create' | 'join';

function extractRoomCode(raw: string): string {
  const trimmed = raw.trim();
  const urlMatch = trimmed.match(/\/room\/([a-z0-9]{6})/i);
  if (urlMatch && urlMatch[1]) {
    return urlMatch[1].toUpperCase();
  }
  return trimmed
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, LIMITS.ROOM_CODE_LENGTH);
}

export function LandingPage({
  connectionState,
  initialNickname,
  initialRole,
  isSubmitting,
  serverError,
  onClearError,
  onCreateRoom,
  onJoinRoom,
}: LandingPageProps) {
  const [activeTab, setActiveTab] = useState<LandingTab>('create');
  const [nickname, setNickname] = useState(initialNickname);
  const [roomCode, setRoomCode] = useState('');
  const [isSpectator, setIsSpectator] = useState(initialRole === 'spectator');
  const [localError, setLocalError] = useState<string | null>(null);

  const displayedError = localError ?? serverError?.message ?? null;
  const isOffline = connectionState !== 'connected';

  const handleTabChange = (tab: LandingTab) => {
    setActiveTab(tab);
    setLocalError(null);
    onClearError();
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    onClearError();

    const trimmedName = nickname.trim();
    if (
      trimmedName.length < LIMITS.NICKNAME_MIN ||
      trimmedName.length > LIMITS.NICKNAME_MAX
    ) {
      setLocalError(
        `Имя должно содержать от ${LIMITS.NICKNAME_MIN} до ${LIMITS.NICKNAME_MAX} символов.`,
      );
      return;
    }

    const role: UserRole = isSpectator ? 'spectator' : 'player';

    if (activeTab === 'create') {
      await onCreateRoom(trimmedName, role);
      return;
    }

    const cleanedCode = extractRoomCode(roomCode);
    if (!/^[A-Z0-9]{6}$/.test(cleanedCode)) {
      setLocalError(
        `Введите корректный код комнаты из ${LIMITS.ROOM_CODE_LENGTH} латинских букв или цифр.`,
      );
      return;
    }

    await onJoinRoom(cleanedCode, trimmedName, role);
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-[#0F172A]">
      <header className="border-b border-[#E2E8F0] bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#4F46E5] text-white">
              <Layers className="h-4 w-4" />
            </div>
            <span className="text-base font-semibold tracking-tight text-[#0F172A]">
              Planning Poker
            </span>
          </div>

          <ConnectionBadge state={connectionState} />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-10 sm:px-6">
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A]">
            Оценка задач без лишнего шума
          </h1>
          <p className="mt-2 text-sm text-[#64748B]">
            Создайте комнату за секунду или присоединитесь к команде по коду
            приглашения.
          </p>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-xs sm:p-6">
          <div
            className="grid grid-cols-2 rounded-lg bg-[#F8FAFC] p-1 border border-[#E2E8F0]"
            role="tablist"
            aria-label="Выбор действия"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'create'}
              onClick={() => handleTabChange('create')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                activeTab === 'create'
                  ? 'bg-white text-[#0F172A] shadow-xs border border-[#E2E8F0]'
                  : 'text-[#64748B] hover:text-[#0F172A] border border-transparent'
              }`}
            >
              <Plus className="h-4 w-4" />
              <span>Создать</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'join'}
              onClick={() => handleTabChange('join')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                activeTab === 'join'
                  ? 'bg-white text-[#0F172A] shadow-xs border border-[#E2E8F0]'
                  : 'text-[#64748B] hover:text-[#0F172A] border border-transparent'
              }`}
            >
              <Users className="h-4 w-4" />
              <span>Войти по коду</span>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
            <div>
              <label
                htmlFor="landing-nickname"
                className="block text-sm font-medium text-[#0F172A]"
              >
                Ваше имя
              </label>
              <input
                id="landing-nickname"
                type="text"
                value={nickname}
                onChange={(e) => {
                  setNickname(e.target.value);
                  if (localError) setLocalError(null);
                  if (serverError) onClearError();
                }}
                maxLength={LIMITS.NICKNAME_MAX}
                placeholder="Например, Алексей"
                autoComplete="name"
                autoFocus
                className="mt-1.5 block w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/15"
              />
              <p className="mt-1 text-xs text-[#64748B]">
                От {LIMITS.NICKNAME_MIN} до {LIMITS.NICKNAME_MAX} символов
              </p>
            </div>

            {activeTab === 'join' && (
              <div>
                <label
                  htmlFor="landing-room-code"
                  className="block text-sm font-medium text-[#0F172A]"
                >
                  Код комнаты
                </label>
                <input
                  id="landing-room-code"
                  type="text"
                  value={roomCode}
                  onChange={(e) => {
                    setRoomCode(extractRoomCode(e.target.value));
                    if (localError) setLocalError(null);
                    if (serverError) onClearError();
                  }}
                  placeholder="K7P2MX"
                  autoCapitalize="characters"
                  spellCheck={false}
                  className="mt-1.5 block w-full rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 font-mono text-sm uppercase tracking-widest text-[#0F172A] placeholder:font-sans placeholder:tracking-normal placeholder:text-[#94A3B8] focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/15"
                />
                <p className="mt-1 text-xs text-[#64748B]">
                  6 символов или вставьте полную ссылку-приглашение
                </p>
              </div>
            )}

            <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2.5 transition-colors hover:border-[#CBD5E1]">
              <input
                type="checkbox"
                checked={isSpectator}
                onChange={(e) => setIsSpectator(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-[#CBD5E1] text-[#4F46E5] focus:ring-[#4F46E5]"
              />
              <span className="text-xs leading-relaxed text-[#475569]">
                <span className="inline-flex items-center gap-1 font-medium text-[#0F172A]">
                  <Eye className="h-3.5 w-3.5 text-[#64748B]" />
                  Войти как наблюдатель
                </span>
                <span className="block text-[#64748B]">
                  Смотрите за ходом оценки без выбора карт (роль можно сменить позже)
                </span>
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
              <span>
                {isSubmitting
                  ? activeTab === 'create'
                    ? 'Создаём комнату...'
                    : 'Подключаемся...'
                  : activeTab === 'create'
                    ? 'Создать комнату'
                    : 'Войти в комнату'}
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>

        <p className="mt-5 text-center text-xs text-[#64748B]">
          Регистрация не требуется · До {LIMITS.MAX_PARTICIPANTS_PER_ROOM} участников в комнате
        </p>
      </main>
    </div>
  );
}
