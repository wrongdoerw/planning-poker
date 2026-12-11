import { useEffect, useState } from 'react';
import { Check, Copy, Layers, LogOut } from 'lucide-react';
import type { ConnectionState } from '../hooks/useRoomConnection';
import { ConnectionBadge } from './ConnectionBadge';

interface RoomHeaderProps {
  roomCode: string;
  connectionState: ConnectionState;
  onLeave: () => void;
  onCopyResult?: (copied: boolean) => void;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy fallback
    }
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

export function RoomHeader({
  roomCode,
  connectionState,
  onLeave,
  onCopyResult,
}: RoomHeaderProps) {
  const [copied, setCopied] = useState(false);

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

  return (
    <header className="sticky top-0 z-20 border-b border-[#E2E8F0] bg-white/95 backdrop-blur-xs">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#4F46E5] text-white">
              <Layers className="h-4 w-4" />
            </div>
            <span className="hidden text-sm font-semibold tracking-tight text-[#0F172A] sm:inline">
              Planning Poker
            </span>
          </div>

          <div className="h-5 w-px bg-[#E2E8F0] hidden sm:block" />

          <div className="flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1 pl-2.5">
            <span className="font-mono text-xs font-semibold tracking-widest text-[#0F172A]">
              {roomCode}
            </span>
            <button
              type="button"
              onClick={handleCopyInvite}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                copied
                  ? 'bg-[#F0FDF4] text-[#16A34A] border border-[#BBF7D0]'
                  : 'bg-white text-[#0F172A] border border-[#E2E8F0] hover:bg-slate-50'
              }`}
              title="Скопировать ссылку-приглашение"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Скопировано</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-[#64748B]" />
                  <span className="hidden xs:inline sm:inline">
                    Скопировать ссылку
                  </span>
                  <span className="sm:hidden">Ссылка</span>
                </>
              )}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <ConnectionBadge state={connectionState} />

          <button
            type="button"
            onClick={onLeave}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-xs font-medium text-[#475569] transition-colors hover:border-[#CBD5E1] hover:bg-slate-50 hover:text-[#0F172A]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Выйти</span>
          </button>
        </div>
      </div>
    </header>
  );
}
