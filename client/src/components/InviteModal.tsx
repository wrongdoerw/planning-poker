import { useEffect, useState } from 'react';
import { Check, Copy, QrCode, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { copyTextToClipboard } from '../lib/clipboard';

interface InviteModalProps {
  isOpen: boolean;
  roomCode: string;
  onClose: () => void;
  onCopyResult?: (copied: boolean) => void;
}

export function InviteModal({
  isOpen,
  roomCode,
  onClose,
  onCopyResult,
}: InviteModalProps) {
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

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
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

  const canonicalUrl = `${window.location.origin}/room/${roomCode}`;

  const handleCopy = async () => {
    const success = await copyTextToClipboard(canonicalUrl);
    if (success) {
      setCopied(true);
    }
    onCopyResult?.(success);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="invite-modal-title"
    >
      <div
        className="w-full max-w-sm rounded-xl border border-[#E2E8F0] bg-white p-5 shadow-lg sm:p-6"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 text-[#4F46E5]">
              <QrCode className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="invite-modal-title"
                className="text-base font-semibold tracking-tight text-[#0F172A]"
              >
                Пригласить в комнату
              </h2>
              <p className="text-xs text-[#64748B]">
                Отсканируйте QR-код или отправьте ссылку
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-[#64748B] transition-colors hover:bg-slate-100 hover:text-[#0F172A]"
            aria-label="Закрыть окно приглашения"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 flex flex-col items-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5">
          <div className="rounded-lg border border-[#E2E8F0] bg-white p-3">
            <QRCodeSVG
              value={canonicalUrl}
              size={184}
              bgColor="#FFFFFF"
              fgColor="#0F172A"
              level="M"
              includeMargin={false}
            />
          </div>

          <div className="mt-4 flex items-center gap-2">
            <span className="text-xs text-[#64748B]">Код комнаты:</span>
            <span className="rounded-md border border-[#E2E8F0] bg-white px-2.5 py-0.5 font-mono text-sm font-semibold tracking-widest text-[#0F172A]">
              {roomCode}
            </span>
          </div>
        </div>

        <div className="mt-4">
          <div
            className="truncate rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-xs text-[#475569]"
            title={canonicalUrl}
          >
            {canonicalUrl}
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className={`mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-medium transition-colors ${
              copied
                ? 'border border-[#BBF7D0] bg-[#F0FDF4] text-[#16A34A]'
                : 'bg-[#4F46E5] text-white hover:bg-[#4338CA]'
            }`}
          >
            {copied ? (
              <>
                <Check className="h-4 w-4" />
                <span>Скопировано</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" />
                <span>Скопировать ссылку</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
