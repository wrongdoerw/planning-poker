import { Bot, Check, Clock, Crown, Eye, WifiOff } from 'lucide-react';
import {
  NUMERIC_CARD_VALUES,
  type PublicParticipant,
  type RoomStats,
  type RoomStatus,
} from '../../../shared/protocol';

interface ParticipantsGridProps {
  participants: PublicParticipant[];
  myParticipantId: string;
  roomStatus: RoomStatus;
  stats: RoomStats | null;
}

type ExtremeTag = 'min' | 'max' | null;

export function ParticipantsGrid({
  participants,
  myParticipantId,
  roomStatus,
  stats,
}: ParticipantsGridProps) {
  const shouldHighlightExtremes =
    roomStatus === 'revealed' &&
    stats !== null &&
    stats.numericVoteCount >= 2 &&
    stats.min !== null &&
    stats.max !== null &&
    stats.min !== stats.max;

  return (
    <section aria-label="Участники комнаты">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {participants.map((participant) => {
          const isMe = participant.id === myParticipantId;
          const isSpectator = participant.role === 'spectator';

          let extremeTag: ExtremeTag = null;
          if (
            shouldHighlightExtremes &&
            !isSpectator &&
            participant.vote !== null &&
            NUMERIC_CARD_VALUES.has(participant.vote)
          ) {
            const numericValue = Number(participant.vote);
            if (numericValue === stats.min) {
              extremeTag = 'min';
            } else if (numericValue === stats.max) {
              extremeTag = 'max';
            }
          }

          const cardBorderClass =
            extremeTag === 'min'
              ? 'border-amber-300 ring-1 ring-amber-200/70'
              : extremeTag === 'max'
                ? 'border-indigo-300 ring-1 ring-indigo-200/70'
                : isMe
                  ? 'border-[#4F46E5]/40 ring-1 ring-[#4F46E5]/10'
                  : 'border-[#E2E8F0]';

          return (
            <article
              key={participant.id}
              className={`flex items-center justify-between gap-3 rounded-xl border bg-white p-4 transition-colors ${cardBorderClass} ${
                !participant.isOnline ? 'opacity-65' : ''
              }`}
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

                  {participant.isBot && (
                    <span
                      className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 text-[11px] font-medium text-[#64748B]"
                      title="Виртуальный демо-участник"
                    >
                      <Bot className="h-3 w-3" />
                      Бот
                    </span>
                  )}

                  {isSpectator && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 text-[11px] font-medium text-[#64748B]">
                      <Eye className="h-3 w-3" />
                      Наблюдатель
                    </span>
                  )}

                  {extremeTag === 'min' && (
                    <span
                      className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700"
                      title="Минимальная оценка"
                    >
                      Мин
                    </span>
                  )}

                  {extremeTag === 'max' && (
                    <span
                      className="inline-flex items-center rounded-md border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-[#4F46E5]"
                      title="Максимальная оценка"
                    >
                      Макс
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
                  extremeTag={extremeTag}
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
  extremeTag,
}: {
  participant: PublicParticipant;
  roomStatus: RoomStatus;
  extremeTag: ExtremeTag;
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
    const revealedStyle = !hasCard
      ? 'border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-[#94A3B8]'
      : extremeTag === 'min'
        ? 'scale-100 border-amber-400 bg-amber-50 text-amber-800'
        : extremeTag === 'max'
          ? 'scale-100 border-[#4F46E5] bg-indigo-50 text-[#4F46E5]'
          : 'scale-100 border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A]';

    const titleText = !hasCard
      ? 'Не голосовал'
      : extremeTag === 'min'
        ? `Минимальная оценка: ${participant.vote}`
        : extremeTag === 'max'
          ? `Максимальная оценка: ${participant.vote}`
          : `Оценка: ${participant.vote}`;

    return (
      <div
        className={`flex h-12 w-10 items-center justify-center rounded-lg border text-sm font-semibold transition-all duration-200 ${revealedStyle}`}
        title={titleText}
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
