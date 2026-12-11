import type { ReactNode } from 'react';
import { AlertCircle, ArrowLeft, Layers, Loader2 } from 'lucide-react';
import { useAppRouter } from './lib/router';
import { useToasts } from './hooks/useToasts';
import { useRoomConnection } from './hooks/useRoomConnection';
import { LandingPage } from './components/LandingPage';
import { DirectJoinModal } from './components/DirectJoinModal';
import { RoomPage } from './components/RoomPage';
import { ConnectionBadge } from './components/ConnectionBadge';
import { ToastContainer } from './components/ToastContainer';

export function App() {
  const { route, navigate } = useAppRouter();
  const { toasts, pushToast, dismissToast } = useToasts();
  const {
    profile,
    connectionState,
    roomState,
    isAutoJoining,
    isSubmitting,
    isVotePending,
    isHostActionPending,
    actionError,
    clearError,
    createRoom,
    joinRoom,
    leaveRoom,
    submitVote,
    revealCards,
    resetRound,
    updateTask,
    toggleRole,
    toggleAutoReveal,
    toggleBots,
    toggleKeepTask,
  } = useRoomConnection({ route, navigate, onToast: pushToast });

  const goHome = () => {
    clearError();
    navigate('/');
  };

  let content: ReactNode;

  if (route.page === 'landing') {
    content = (
      <LandingPage
        connectionState={connectionState}
        initialNickname={profile?.nickname ?? ''}
        initialRole={profile?.role ?? 'player'}
        isSubmitting={isSubmitting}
        serverError={actionError}
        onClearError={clearError}
        onCreateRoom={createRoom}
        onJoinRoom={joinRoom}
      />
    );
  } else if (!/^[A-Z0-9]{6}$/.test(route.roomCode)) {
    content = (
      <RoomStatusScreen
        connectionState={connectionState}
        title="Некорректный код комнаты"
        description="Код комнаты должен состоять из 6 латинских букв или цифр, например K7P2MX."
        onGoHome={goHome}
      />
    );
  } else if (roomState && roomState.room.code === route.roomCode) {
    content = (
      <RoomPage
        roomState={roomState}
        connectionState={connectionState}
        isVotePending={isVotePending}
        isHostActionPending={isHostActionPending}
        onToast={pushToast}
        onLeave={() => {
          void leaveRoom();
        }}
        onVote={submitVote}
        onReveal={revealCards}
        onReset={resetRound}
        onUpdateTask={updateTask}
        onToggleRole={toggleRole}
        onToggleAutoReveal={toggleAutoReveal}
        onToggleBots={toggleBots}
        onToggleKeepTask={toggleKeepTask}
      />
    );
  } else if (!profile) {
    content = (
      <DirectJoinModal
        roomCode={route.roomCode}
        connectionState={connectionState}
        isSubmitting={isSubmitting}
        serverError={actionError}
        onClearError={clearError}
        onJoin={(nickname, role) => joinRoom(route.roomCode, nickname, role)}
        onGoHome={goHome}
      />
    );
  } else if (!isAutoJoining && actionError) {
    content = (
      <RoomStatusScreen
        connectionState={connectionState}
        title="Не удалось войти в комнату"
        description={actionError.message}
        onGoHome={goHome}
      />
    );
  } else {
    content = (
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

        <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-4 py-12 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-[#4F46E5]" />
          <p className="mt-3 text-sm font-medium text-[#0F172A]">
            Подключаемся к комнате{' '}
            <span className="font-mono tracking-wider">{route.roomCode}</span>...
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            Восстанавливаем вашу сессию
          </p>
        </main>
      </div>
    );
  }

  return (
    <>
      {content}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}

function RoomStatusScreen({
  connectionState,
  title,
  description,
  onGoHome,
}: {
  connectionState: 'connected' | 'reconnecting' | 'disconnected';
  title: string;
  description: string;
  onGoHome: () => void;
}) {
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
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-6 text-center shadow-xs">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-red-50 text-red-600">
            <AlertCircle className="h-5 w-5" />
          </div>
          <h1 className="mt-3 text-base font-semibold text-[#0F172A]">
            {title}
          </h1>
          <p className="mt-1.5 text-sm text-[#64748B]">{description}</p>
          <button
            type="button"
            onClick={onGoHome}
            className="mt-5 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#4F46E5] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#4338CA]"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Вернуться на главную</span>
          </button>
        </div>
      </main>
    </div>
  );
}
