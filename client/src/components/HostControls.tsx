import { Eye, RotateCcw } from 'lucide-react';
import type { RoomStatus } from '../../../shared/protocol';

interface HostControlsProps {
  isHost: boolean;
  roomStatus: RoomStatus;
  votedCount: number;
  totalPlayers: number;
  hasTaskTitle: boolean;
  disabled: boolean;
  isPending: boolean;
  onReveal: () => void;
  onReset: () => void;
}

export function HostControls({
  isHost,
  roomStatus,
  votedCount,
  totalPlayers,
  hasTaskTitle,
  disabled,
  isPending,
  onReveal,
  onReset,
}: HostControlsProps) {
  const canReveal =
    roomStatus === 'voting' && votedCount > 0 && !disabled && !isPending;
  const canReset =
    (roomStatus === 'revealed' || votedCount > 0 || hasTaskTitle) &&
    !disabled &&
    !isPending;

  if (!isHost) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 text-xs text-[#64748B]">
        <span>
          {roomStatus === 'voting'
            ? votedCount === 0
              ? 'Идёт голосование. Выберите карту ниже.'
              : `Идёт голосование: проголосовало ${votedCount} из ${totalPlayers}.`
            : 'Карты вскрыты. Ожидаем, когда хост начнёт новый раунд.'}
        </span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-[#E2E8F0] bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="text-xs text-[#64748B]">
        {roomStatus === 'voting' ? (
          votedCount === 0 ? (
            <span>
              Кнопка вскрытия станет активной после первого голоса.
            </span>
          ) : (
            <span>
              Готово к вскрытию:{' '}
              <strong className="font-semibold text-[#0F172A]">
                {votedCount} из {totalPlayers}
              </strong>{' '}
              игроков проголосовали.
            </span>
          )
        ) : (
          <span>
            Обсудите оценки и нажмите «Новый раунд», чтобы перейти к следующей
            задаче.
          </span>
        )}
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {roomStatus === 'voting' ? (
          <>
            <button
              type="button"
              onClick={onReveal}
              disabled={!canReveal}
              className="inline-flex flex-1 sm:flex-initial items-center justify-center gap-2 rounded-lg bg-[#4F46E5] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Eye className="h-4 w-4" />
              <span>Вскрыть карты</span>
            </button>

            <button
              type="button"
              onClick={onReset}
              disabled={!canReset}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-2.5 text-sm font-medium text-[#475569] transition-colors hover:border-[#CBD5E1] hover:bg-slate-50 hover:text-[#0F172A] disabled:cursor-not-allowed disabled:opacity-45"
              title="Сбросить голоса и начать новый раунд"
            >
              <RotateCcw className="h-4 w-4" />
              <span className="hidden xs:inline sm:inline">Новый раунд</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onReset}
            disabled={!canReset}
            className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-[#4F46E5] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#4338CA] disabled:cursor-not-allowed disabled:opacity-45"
          >
            <RotateCcw className="h-4 w-4" />
            <span>Новый раунд</span>
          </button>
        )}
      </div>
    </div>
  );
}
