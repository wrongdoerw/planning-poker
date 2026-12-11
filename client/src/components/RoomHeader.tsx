import { useEffect, useState } from 'react';
import { Check, Copy, History, Layers, LogOut, QrCode } from 'lucide-react';
import type { RoundHistoryEntry } from '../../../shared/protocol';
import type { ConnectionState } from '../hooks/useRoomConnection';
import { copyTextToClipboard } from '../lib/clipboard';
import { ConnectionBadge } from './ConnectionBadge';
import { InviteModal } from './InviteModal';
import { RoundHistoryDrawer } from './RoundHistoryDrawer';

interface RoomHeaderProps {
  roomCode: string;
  roundHistory: RoundHistoryEntry[];
  connectionState: ConnectionState;
  onLeave: () => void;
  onCopyResult?: (copied: boolean) => void;
  onMarkdownCopyResult?: (copied: boolean) => void;
}

export function RoomHeader({
  roomCode,
  roundHistory,
  connectionState,
  onLeave,
  onCopyResult,
  onMarkdownCopyResult,
}: RoomHeaderProps) {
  const [copied, setCopied] = useState(false);
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const handleCopyInvite = async () => {
    const inviteUrl = `${window.location.origin}/room/${roomCode}`;
    const success = await copyTextToClipboard(inviteUrl);
    if (success) {
      setCopied(true);
    }
    onCopyResult?.(success);
  };

  const historyCount = roundHistory.length;

  return (
    <>
      <header className="sticky top-0 z-20 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2.5 px-4 py-3 sm:gap-3 sm:px-6">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="flex items-center gap-2 shrink-0">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#4F46E5] text-white">
                <Layers className="h-4 w-4" />
              </div>
              <span className="hidden text-sm font-semibold tracking-tight text-[#0F172A] md:inline">
                Planning Poker
              </span>
            </div>

            <div className="h-5 w-px bg-[#E2E8F0] hidden md:block" />

            <div className="flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1 pl-2.5">
              <span className="font-mono text-xs font-semibold tracking-widest text-[#0F172A]">
                {roomCode}
              </span>
              <button
                type="button"
                onClick={handleCopyInvite}
                className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors sm:px-2.5 ${
                  copied
                    ? 'bg-[#F0FDF4] text-[#16A34A] border border-[#BBF7D0]'
                    : 'bg-white text-[#0F172A] border border-[#E2E8F0] hover:bg-slate-50'
                }`}
                title="Скопировать ссылку-приглашение"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Скопировано</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-[#64748B]" />
                    <span className="hidden lg:inline">Скопировать ссылку</span>
                    <span className="hidden sm:inline lg:hidden">Ссылка</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setIsInviteOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-white px-2 py-1 text-xs font-medium text-[#0F172A] transition-colors hover:bg-slate-50 sm:px-2.5"
                title="Показать QR-код приглашения"
              >
                <QrCode className="h-3.5 w-3.5 text-[#4F46E5]" />
                <span className="hidden sm:inline">Пригласить</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsHistoryOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:border-[#CBD5E1] hover:bg-slate-50"
              title="История завершённых раундов"
            >
              <History className="h-3.5 w-3.5 text-[#64748B]" />
              <span className="hidden sm:inline">История</span>
              <span
                className={`inline-flex min-w-[1.25rem] items-center justify-center rounded-full border px-1.5 py-0.2 text-[11px] font-semibold ${
                  historyCount > 0
                    ? 'border-indigo-200 bg-indigo-50 text-[#4F46E5]'
                    : 'border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]'
                }`}
              >
                {historyCount}
              </span>
            </button>

            <ConnectionBadge state={connectionState} />

            <button
              type="button"
              onClick={onLeave}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#475569] transition-colors hover:border-[#CBD5E1] hover:bg-slate-50 hover:text-[#0F172A] sm:px-3"
              title="Выйти из комнаты"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Выйти</span>
            </button>
          </div>
        </div>
      </header>

      <InviteModal
        isOpen={isInviteOpen}
        roomCode={roomCode}
        onClose={() => setIsInviteOpen(false)}
        onCopyResult={onCopyResult}
      />

      <RoundHistoryDrawer
        isOpen={isHistoryOpen}
        roomCode={roomCode}
        roundHistory={roundHistory}
        onClose={() => setIsHistoryOpen(false)}
        onCopyResult={onMarkdownCopyResult}
      />
    </>
  );
}
