import { BarChart3, CheckCircle2 } from 'lucide-react';
import {
  CARD_DECK,
  type CardValue,
  type PublicParticipant,
  type RoomStats,
} from '../../../shared/protocol';

interface ResultsSummaryProps {
  stats: RoomStats;
  participants: PublicParticipant[];
}

const numberFormatter = new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 1,
});

function buildVoteDistribution(
  participants: PublicParticipant[],
): Array<{ card: CardValue; count: number }> {
  const counts = new Map<CardValue, number>();

  for (const participant of participants) {
    if (participant.role === 'player' && participant.vote !== null) {
      counts.set(participant.vote, (counts.get(participant.vote) ?? 0) + 1);
    }
  }

  return CARD_DECK.filter((card) => counts.has(card)).map((card) => ({
    card,
    count: counts.get(card) ?? 0,
  }));
}

export function ResultsSummary({ stats, participants }: ResultsSummaryProps) {
  const distribution = buildVoteDistribution(participants);
  const hasNumeric = stats.numericVoteCount > 0;

  return (
    <section
      aria-label="Итоги раунда"
      className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-[#4F46E5]" />
          <h2 className="text-sm font-semibold text-[#0F172A]">
            Результаты голосования
          </h2>
        </div>

        {stats.isConsensus && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-1 text-xs font-semibold text-[#16A34A]">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Консенсус!</span>
          </span>
        )}
      </div>

      <div className="mt-4 grid grid-cols-3 gap-2.5 sm:gap-4">
        <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-3 text-center">
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
            Среднее
          </div>
          <div className="mt-1 text-xl font-semibold text-[#0F172A] sm:text-2xl">
            {stats.average !== null ? numberFormatter.format(stats.average) : '—'}
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-3 text-center">
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
            Мин
          </div>
          <div className="mt-1 text-xl font-semibold text-[#0F172A] sm:text-2xl">
            {stats.min !== null ? stats.min : '—'}
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-3 text-center">
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
            Макс
          </div>
          <div className="mt-1 text-xl font-semibold text-[#0F172A] sm:text-2xl">
            {stats.max !== null ? stats.max : '—'}
          </div>
        </div>
      </div>

      {!hasNumeric && (
        <p className="mt-3 text-xs text-[#64748B]">
          Числовых оценок нет — участники выбрали только «?» или «☕».
        </p>
      )}

      {distribution.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[#E2E8F0] pt-3.5">
          <span className="text-xs text-[#64748B]">Выбранные карты:</span>
          {distribution.map(({ card, count }) => (
            <span
              key={card}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-xs font-medium text-[#0F172A]"
            >
              <span className="font-semibold text-[#4F46E5]">{card}</span>
              <span className="text-[#64748B]">× {count}</span>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
