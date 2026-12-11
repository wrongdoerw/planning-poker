import { useState } from 'react';
import { Eye, UserCheck, Users } from 'lucide-react';
import type {
  CardValue,
  RoomStatePayload,
  UserRole,
} from '../../../shared/protocol';
import type { ConnectionState } from '../hooks/useRoomConnection';
import type { ToastVariant } from '../hooks/useToasts';
import { RoomHeader } from './RoomHeader';
import { TaskBanner } from './TaskBanner';
import { ResultsSummary } from './ResultsSummary';
import { HostControls } from './HostControls';
import { ParticipantsGrid } from './ParticipantsGrid';
import { VotingDeck } from './VotingDeck';

interface RoomPageProps {
  roomState: RoomStatePayload;
  connectionState: ConnectionState;
  isVotePending: boolean;
  isHostActionPending: boolean;
  onToast: (variant: ToastVariant, message: string) => void;
  onLeave: () => void;
  onVote: (card: CardValue | null) => Promise<unknown>;
  onReveal: () => Promise<unknown>;
  onReset: () => Promise<unknown>;
  onUpdateTask: (taskTitle: string) => Promise<unknown>;
  onToggleRole: (nextRole: UserRole) => Promise<unknown>;
}

export function RoomPage({
  roomState,
  connectionState,
  isVotePending,
  isHostActionPending,
  onToast,
  onLeave,
  onVote,
  onReveal,
  onReset,
  onUpdateTask,
  onToggleRole,
}: RoomPageProps) {
  const [isTogglingRole, setIsTogglingRole] = useState(false);
  const { room, myParticipantId, myVote } = roomState;

  const me = room.participants.find((p) => p.id === myParticipantId);
  const isHost = room.hostId === myParticipantId;
  const myRole: UserRole = me?.role ?? 'player';
  const isOffline = connectionState !== 'connected';

  const activePlayers = room.participants.filter((p) => p.role === 'player');
  const votedCount = activePlayers.filter((p) => p.hasVoted).length;

  const handleToggleRole = async (nextRole: UserRole) => {
    if (nextRole === myRole || isTogglingRole || isOffline) {
      return;
    }
    setIsTogglingRole(true);
    await onToggleRole(nextRole);
    setIsTogglingRole(false);
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-[#0F172A]">
      <RoomHeader
        roomCode={room.code}
        connectionState={connectionState}
        onLeave={onLeave}
        onCopyResult={(copied) => {
          if (copied) {
            onToast('success', 'Ссылка-приглашение скопирована');
          } else {
            onToast(
              'warning',
              'Не удалось скопировать автоматически. Скопируйте адрес из браузера.',
            );
          }
        }}
      />

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 px-4 py-5 sm:gap-5 sm:px-6 sm:py-6">
        <TaskBanner
          roundNumber={room.roundNumber}
          taskTitle={room.taskTitle}
          isHost={isHost}
          disabled={isOffline}
          onUpdateTask={onUpdateTask}
        />

        {room.status === 'revealed' && room.stats && (
          <ResultsSummary
            stats={room.stats}
            participants={room.participants}
          />
        )}

        <HostControls
          isHost={isHost}
          roomStatus={room.status}
          votedCount={votedCount}
          totalPlayers={activePlayers.length}
          hasTaskTitle={room.taskTitle.length > 0}
          disabled={isOffline}
          isPending={isHostActionPending}
          onReveal={() => {
            void onReveal();
          }}
          onReset={() => {
            void onReset();
          }}
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm text-[#64748B]">
            <Users className="h-4 w-4" />
            <span>
              Участники:{' '}
              <strong className="font-semibold text-[#0F172A]">
                {room.participants.length}
              </strong>
            </span>
            <span className="text-[#CBD5E1]">·</span>
            <span>
              Проголосовали:{' '}
              <strong className="font-semibold text-[#0F172A]">
                {votedCount} / {activePlayers.length}
              </strong>
            </span>
          </div>

          <div
            className="inline-flex rounded-lg border border-[#E2E8F0] bg-white p-0.5"
            role="group"
            aria-label="Ваша роль в комнате"
          >
            <button
              type="button"
              onClick={() => handleToggleRole('player')}
              disabled={isTogglingRole || isOffline}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                myRole === 'player'
                  ? 'bg-[#4F46E5] text-white'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              } disabled:cursor-not-allowed disabled:opacity-60`}
            >
              <UserCheck className="h-3.5 w-3.5" />
              <span>Игрок</span>
            </button>
            <button
              type="button"
              onClick={() => handleToggleRole('spectator')}
              disabled={isTogglingRole || isOffline}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                myRole === 'spectator'
                  ? 'bg-[#0F172A] text-white'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              } disabled:cursor-not-allowed disabled:opacity-60`}
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Наблюдатель</span>
            </button>
          </div>
        </div>

        <ParticipantsGrid
          participants={room.participants}
          myParticipantId={myParticipantId}
          roomStatus={room.status}
        />
      </main>

      <VotingDeck
        role={myRole}
        roomStatus={room.status}
        myVote={myVote}
        disabled={isOffline}
        isPending={isVotePending}
        onSelectCard={(card) => {
          void onVote(card);
        }}
      />
    </div>
  );
}
