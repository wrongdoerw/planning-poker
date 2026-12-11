import { useEffect, useState } from 'react';
import { Check, CheckCircle2, ClipboardList, Copy, History, X } from 'lucide-react';
import type { RoundHistoryEntry } from '../../../shared/protocol';
import { copyTextToClipboard } from '../lib/clipboard';

interface RoundHistoryDrawerProps {
  isOpen: boolean;
  roomCode: string;
  roundHistory: RoundHistoryEntry[];
  onClose: () => void;
  onCopyResult?: (copied: boolean) => void;
}

const numberFormatter = new Intl.NumberFormat('ru-RU', {
  maximumFractionDigits: 1,
});

function formatTime(isoString: string): string {
  try {
    return new Date(isoString).toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function formatRoundHistoryMarkdown(
  roomCode: string,
  entries: RoundHistoryEntry[],
): string {
  const lines: string[] = [`## Итоги Planning Poker (Комната ${roomCode})`, ''];

  // Chronological order (#1 -> #N) for clean pasting into Jira / Slack / Telegram
  const chronological = [...entries].sort(
    (a, b) => a.roundNumber - b.roundNumber,
  );

  for (const entry of chronological) {
    const titlePart = entry.taskTitle
      ? `Раунд #${entry.roundNumber} — ${entry.taskTitle}`
      : `Раунд #${entry.roundNumber}`;

    const avgText =
      entry.average !== null ? numberFormatter.format(entry.average) : '—';
    const minMaxText =
      entry.min !== null && entry.max !== null
        ? ` (Мин: ${entry.min}, Макс: ${entry.max})`
        : '';
    const consensusText = entry.isConsensus ? ' · Консенсус!' : '';

    const votesText =
      entry.votes.length > 0
        ? entry.votes.map((v) => `${v.nickname}: \`${v.vote}\``).join(', ')
        : 'нет оценок';

    lines.push(`- **${titlePart}**`);
    lines.push(`  Итог: **${avgText}**${minMaxText}${consensusText}`);
    lines.push(`  Голоса: ${votesText}`);
  }

  return lines.join('\n');
}

export function RoundHistoryDrawer({
  isOpen,
  roomCode,
  roundHistory,
  onClose,
  onCopyResult,
}: RoundHistoryDrawerProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setCopied(false);
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (!isOpen) {
    return null;
  }

  const newestFirst = [...roundHistory].reverse();

  const handleCopyMarkdown = async () => {
    if (roundHistory.length === 0) {
      return;
    }
    const markdown = formatRoundHistoryMarkdown(roomCode, roundHistory);
    const success = await copyTextToClipboard(markdown);
    if (success) {
      setCopied(true);
    }
    onCopyResult?.(success);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/25"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="round-history-title"
    >
      <aside
        className="flex h-full w-full max-w-md flex-col border-l border-[#E2E8F0] bg-white shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 text-[#4F46E5]">
              <History className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="round-history-title"
                className="text-base font-semibold tracking-tight text-[#0F172A]"
              >
                История раундов
              </h2>
              <p className="text-xs text-[#64748B]">
                Комната <span className="font-mono font-medium">{roomCode}</span>{' '}
                · Завершено: {roundHistory.length}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-[#64748B] transition-colors hover:bg-slate-100 hover:text-[#0F172A]"
            aria-label="Закрыть историю раундов"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain bg-[#F8FAFC] p-4 sm:p-5">
          {newestFirst.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-white p-6 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F8FAFC] text-[#94A3B8]">
                <ClipboardList className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm font-medium text-[#0F172A]">
                Пока нет завершённых раундов
              </p>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-[#64748B]">
                Как только карты будут вскрыты, результаты раунда автоматически
                сохранятся здесь.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {newestFirst.map((entry) => (
                <article
                  key={entry.roundNumber}
                  className="rounded-xl border border-[#E2E8F0] bg-white p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-xs font-medium text-[#475569]">
                        Раунд #{entry.roundNumber}
                      </span>
                      <span className="text-xs text-[#94A3B8]">
                        {formatTime(entry.revealedAt)}
                      </span>
                    </div>

                    {entry.isConsensus && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 py-0.5 text-[11px] font-semibold text-[#16A34A]">
                        <CheckCircle2 className="h-3 w-3" />
                        <span>Консенсус!</span>
                      </span>
                    )}
                  </div>

                  <h3 className="mt-2 text-sm font-semibold text-[#0F172A] break-words">
                    {entry.taskTitle || (
                      <span className="font-normal text-[#64748B]">
                        Без названия задачи
                      </span>
                    )}
                  </h3>

                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-center">
                      <div className="text-[10px] font-medium uppercase tracking-wider text-[#64748B]">
                        Среднее
                      </div>
                      <div className="mt-0.5 text-sm font-semibold text-[#0F172A]">
                        {entry.average !== null
                          ? numberFormatter.format(entry.average)
                          : '—'}
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-center">
                      <div className="text-[10px] font-medium uppercase tracking-wider text-[#64748B]">
                        Мин
                      </div>
                      <div className="mt-0.5 text-sm font-semibold text-[#0F172A]">
                        {entry.min !== null ? entry.min : '—'}
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1.5 text-center">
                      <div className="text-[10px] font-medium uppercase tracking-wider text-[#64748B]">
                        Макс
                      </div>
                      <div className="mt-0.5 text-sm font-semibold text-[#0F172A]">
                        {entry.max !== null ? entry.max : '—'}
                      </div>
                    </div>
                  </div>

                  {entry.votes.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5 border-t border-[#E2E8F0] pt-2.5">
                      {entry.votes.map((voteItem, index) => (
                        <span
                          key={`${entry.roundNumber}-${voteItem.nickname}-${index}`}
                          className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-xs text-[#475569]"
                        >
                          <span className="truncate max-w-[9rem]" title={voteItem.nickname}>
                            {voteItem.nickname}
                          </span>
                          <strong className="font-semibold text-[#4F46E5]">
                            {voteItem.vote}
                          </strong>
                        </span>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>

        {roundHistory.length > 0 && (
          <div className="border-t border-[#E2E8F0] bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={() => {
                void handleCopyMarkdown();
              }}
              className={`inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-colors ${
                copied
                  ? 'border border-[#BBF7D0] bg-[#F0FDF4] text-[#16A34A]'
                  : 'bg-[#4F46E5] text-white hover:bg-[#4338CA]'
              }`}
            >
              {copied ? (
                <>
                  <Check className="h-4 w-4" />
                  <span>Скопировано (Markdown)</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  <span>Скопировать итоги (Markdown)</span>
                </>
              )}
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
