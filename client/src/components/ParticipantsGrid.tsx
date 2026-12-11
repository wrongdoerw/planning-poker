import { Check, Clock, Crown, Eye, WifiOff } from 'lucide-react';
import type { PublicParticipant, RoomStatus } from '../../../shared/protocol';

interface ParticipantsGridProps {
  participants: PublicParticipant[];
  myParticipantId: string;
  roomStatus: RoomStatus;
}

export function ParticipantsGrid({
  participants,
  myParticipantId,
  roomStatus,
}: ParticipantsGridProps) {
  return (
    <section aria-label="Участники комнаты">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {participants.map((participant) => {
          const isMe = participant.id === myParticipantId;
          const isSpectator = participant.role === 'spectator';

          return (
            <article
              key={participant.id}
              className={`flex items-center justify-between gap-3 rounded-xl border bg-white p-4 transition-colors ${
                isMe
                  ? 'border-[#4F46E5]/40 ring-1 ring-[#4F46E5]/10'
                  : 'border-[#E2E8F0]'
              } ${!participant.isOnline ? 'opacity-65' : ''}`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="truncate text-sm font-medium text-[#0F172A]"
                    title={participant.nickname}
                  >
                    {participant.nickname}
                  </span>
                  {isMe && (
                    <span className="shrink-0 text-xs font-normal text-[#64748B]">
                      (вы)
                    </span>
                  )}
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {participant.isHost && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-[#4F46E5]">
                      <Crown className="h-3 w-3" />
                      Хост
                    </span>
                  )}

                  {isSpectator && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 text-[11px] font-medium text-[#64748B]">
                      <Eye className="h-3 w-3" />
                      Наблюдатель
                    </span>
                  )}

                  {!participant.isOnline ? (
                    <span className="inline-flex items-center gap-1 rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">
                      <WifiOff className="h-3 w-3" />
                      Не в сети
                    </span>
                  ) : !isSpectator ? (
                    <span className="text-xs text-[#64748B]">
                      {roomStatus === 'revealed'
                        ? participant.vote !== null
                          ? 'Карта открыта'
                          : 'Не голосовал'
                        : participant.hasVoted
                          ? 'Проголосовал'
                          : 'Думает...'}
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="shrink-0">
                <VoteStatusCard
                  participant={participant}
                  roomStatus={roomStatus}
                />
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function VoteStatusCard({
  participant,
  roomStatus,
}: {
  participant: PublicParticipant;
  roomStatus: RoomStatus;
}) {
  if (participant.role === 'spectator') {
    return (
      <div
        className="flex h-12 w-10 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#94A3B8]"
        title="Наблюдатель"
      >
        <Eye className="h-4 w-4" />
      </div>
    );
  }

  if (roomStatus === 'revealed') {
    const hasCard = participant.vote !== null;
    return (
      <div
        className={`flex h-12 w-10 items-center justify-center rounded-lg border text-sm font-semibold transition-all duration-200 ${
          hasCard
            ? 'scale-100 border-[#4F46E5] bg-indigo-50 text-[#4F46E5]'
            : 'border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-[#94A3B8]'
        }`}
        title={hasCard ? `Оценка: ${participant.vote}` : 'Не голосовал'}
      >
        {participant.vote ?? '—'}
      </div>
    );
  }

  // Voting in progress: face-down card vs pending state (NEVER shows card value)
  if (participant.hasVoted) {
    return (
      <div
        className="flex h-12 w-10 items-center justify-center rounded-lg border border-[#4F46E5] bg-[#4F46E5] text-white transition-all duration-200"
        title="Проголосовал"
      >
        <Check className="h-4 w-4" />
      </div>
    );
  }

  return (
    <div
      className="flex h-12 w-10 items-center justify-center rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-[#94A3B8] transition-all duration-200"
      title="Ожидается выбор"
    >
      <Clock className="h-4 w-4" />
    </div>
  );
}
