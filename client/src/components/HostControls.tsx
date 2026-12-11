import { useState } from 'react';
import { Bot, Eye, RotateCcw, Zap } from 'lucide-react';
import type { RoomStatus } from '../../../shared/protocol';

interface HostControlsProps {
  isHost: boolean;
  roomStatus: RoomStatus;
  autoReveal: boolean;
  keepTaskOnReset: boolean;
  hasBots: boolean;
  votedCount: number;
  totalPlayers: number;
  hasTaskTitle: boolean;
  disabled: boolean;
  isPending: boolean;
  onReveal: () => void;
  onReset: () => void;
  onToggleAutoReveal: (enabled: boolean) => Promise<unknown>;
  onToggleBots: (enabled: boolean) => Promise<unknown>;
}

export function HostControls({
  isHost,
  roomStatus,
  autoReveal,
  keepTaskOnReset,
  hasBots,
  votedCount,
  totalPlayers,
  hasTaskTitle,
  disabled,
  isPending,
  onReveal,
  onReset,
  onToggleAutoReveal,
  onToggleBots,
}: HostControlsProps) {
  const [isTogglingAutoReveal, setIsTogglingAutoReveal] = useState(false);
  const [isTogglingBots, setIsTogglingBots] = useState(false);

  const canReveal =
    roomStatus === 'voting' && votedCount > 0 && !disabled && !isPending;
  const canReset =
    (roomStatus === 'revealed' ||
      votedCount > 0 ||
      (!keepTaskOnReset && hasTaskTitle)) &&
    !disabled &&
    !isPending;

  const handleToggleAutoReveal = async () => {
    if (disabled || isTogglingAutoReveal) {
      return;
    }
    setIsTogglingAutoReveal(true);
    await onToggleAutoReveal(!autoReveal);
    setIsTogglingAutoReveal(false);
  };

  const handleToggleBots = async () => {
    if (disabled || isTogglingBots) {
      return;
    }
    setIsTogglingBots(true);
    await onToggleBots(!hasBots);
    setIsTogglingBots(false);
  };

  if (!isHost) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 text-xs text-[#64748B]">
        <span>
          {roomStatus === 'voting'
            ? votedCount === 0
              ? 'Идёт голосование. Выберите карту ниже.'
              : `Идёт голосование: проголосовало ${votedCount} из ${totalPlayers}.`
            : 'Карты вскрыты. Ожидаем, когда хост начнёт новый раунд.'}
        </span>

        {autoReveal && (
          <span
            className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-[#4F46E5]"
            title="Карты вскроются автоматически, как только проголосуют все онлайн-игроки"
          >
            <Zap className="h-3 w-3" />
            <span>Авто-вскрытие вкл.</span>
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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

      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            role="switch"
            aria-checked={autoReveal}
            aria-label="Авто-вскрытие, когда все проголосовали"
            disabled={disabled || isTogglingAutoReveal}
            onClick={() => {
              void handleToggleAutoReveal();
            }}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/25 disabled:cursor-not-allowed disabled:opacity-50 ${
              autoReveal
                ? 'border-[#4F46E5] bg-[#4F46E5]'
                : 'border-[#CBD5E1] bg-slate-200'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                autoReveal ? 'translate-x-4' : 'translate-x-0.5'
              }`}
            />
          </button>
          <span
            onClick={() => {
              if (!disabled && !isTogglingAutoReveal) {
                void handleToggleAutoReveal();
              }
            }}
            className="flex cursor-pointer items-center gap-1.5 text-xs text-[#475569] select-none"
          >
            <Zap
              className={`h-3.5 w-3.5 shrink-0 ${
                autoReveal ? 'text-[#4F46E5]' : 'text-[#94A3B8]'
              }`}
            />
            <span>Авто-вскрытие, когда все проголосовали</span>
          </span>
        </div>

        <button
          type="button"
          disabled={disabled || isTogglingBots}
          onClick={() => {
            void handleToggleBots();
          }}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            hasBots
              ? 'border-indigo-200 bg-indigo-50 text-[#4F46E5] hover:bg-indigo-100/70'
              : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:border-[#CBD5E1] hover:bg-slate-100 hover:text-[#0F172A]'
          }`}
        >
          <Bot className="h-3.5 w-3.5" />
          <span>{hasBots ? 'Убрать ботов' : 'Добавить демо-ботов'}</span>
        </button>
      </div>
    </div>
  );
}
