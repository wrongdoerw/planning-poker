import { Eye } from 'lucide-react';
import {
  CARD_DECK,
  type CardValue,
  type RoomStatus,
  type UserRole,
} from '../../../shared/protocol';

interface VotingDeckProps {
  role: UserRole;
  roomStatus: RoomStatus;
  myVote: CardValue | null;
  disabled: boolean;
  isPending: boolean;
  onSelectCard: (card: CardValue | null) => void;
}

export function VotingDeck({
  role,
  roomStatus,
  myVote,
  disabled,
  isPending,
  onSelectCard,
}: VotingDeckProps) {
  const isRevealed = roomStatus === 'revealed';

  return (
    <div className="sticky bottom-0 z-20 mt-auto border-t border-[#E2E8F0] bg-white/95 backdrop-blur-xs">
      <div className="mx-auto max-w-5xl px-4 py-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-4">
        {role === 'spectator' ? (
          <div className="flex items-center justify-center gap-2 py-2 text-xs font-medium text-[#64748B]">
            <Eye className="h-4 w-4 shrink-0" />
            <span>
              Вы в режиме наблюдателя. Переключите роль на «Игрок», чтобы
              выбирать карты.
            </span>
          </div>
        ) : (
          <div>
            <div className="mb-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-[#0F172A]">
                {isRevealed ? 'Карты вскрыты' : 'Выберите оценку'}
              </span>
              <span className="text-[#64748B]">
                {myVote !== null ? (
                  <>
                    Ваш выбор:{' '}
                    <strong className="font-semibold text-[#4F46E5]">
                      {myVote}
                    </strong>
                    {!isRevealed && (
                      <span className="hidden sm:inline">
                        {' '}
                        · нажмите повторно, чтобы снять
                      </span>
                    )}
                  </>
                ) : isRevealed ? (
                  'Вы не голосовали в этом раунде'
                ) : (
                  'Можно менять выбор до вскрытия'
                )}
              </span>
            </div>

            <div
              className="grid grid-cols-5 gap-2 sm:grid-cols-10 sm:gap-2.5"
              role="group"
              aria-label="Колода карт Фибоначчи"
            >
              {CARD_DECK.map((card) => {
                const isSelected = myVote === card;
                const isCardDisabled = disabled || isRevealed || isPending;

                return (
                  <button
                    key={card}
                    type="button"
                    aria-pressed={isSelected}
                    disabled={isCardDisabled}
                    onClick={() => {
                      if (isCardDisabled) return;
                      onSelectCard(isSelected ? null : card);
                    }}
                    className={`flex h-13 sm:h-15 items-center justify-center rounded-lg border text-base font-semibold transition-all select-none focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/30 ${
                      isSelected
                        ? '-translate-y-0.5 border-[#4F46E5] bg-[#4F46E5] text-white shadow-xs'
                        : isRevealed
                          ? 'border-[#E2E8F0] bg-[#F8FAFC] text-[#94A3B8]'
                          : 'border-[#E2E8F0] bg-white text-[#0F172A] hover:border-[#4F46E5]/60 hover:bg-indigo-50/40 active:scale-95'
                    } disabled:cursor-not-allowed ${
                      !isSelected && !isRevealed && isCardDisabled
                        ? 'opacity-60'
                        : ''
                    }`}
                  >
                    {card}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
