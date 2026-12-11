import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Check, Pencil, Pin, X } from 'lucide-react';
import { LIMITS } from '../../../shared/protocol';

interface TaskBannerProps {
  roundNumber: number;
  taskTitle: string;
  keepTaskOnReset: boolean;
  isHost: boolean;
  disabled: boolean;
  onUpdateTask: (nextTitle: string) => Promise<unknown>;
  onToggleKeepTask: (enabled: boolean) => Promise<unknown>;
}

export function TaskBanner({
  roundNumber,
  taskTitle,
  keepTaskOnReset,
  isHost,
  disabled,
  onUpdateTask,
  onToggleKeepTask,
}: TaskBannerProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(taskTitle);
  const [isSaving, setIsSaving] = useState(false);
  const [isTogglingKeep, setIsTogglingKeep] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isEditing) {
      setDraft(taskTitle);
    }
  }, [taskTitle, isEditing]);

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isEditing]);

  // Exit edit mode if host role was lost or round was reset
  useEffect(() => {
    if (!isHost && isEditing) {
      setIsEditing(false);
    }
  }, [isHost, isEditing]);

  useEffect(() => {
    setIsEditing(false);
  }, [roundNumber]);

  const startEditing = () => {
    if (!isHost || disabled) return;
    setDraft(taskTitle);
    setIsEditing(true);
  };

  const cancelEditing = () => {
    setDraft(taskTitle);
    setIsEditing(false);
  };

  const saveTask = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!isHost || isSaving) return;

    const trimmed = draft.trim().slice(0, LIMITS.TASK_TITLE_MAX);
    if (trimmed === taskTitle) {
      setIsEditing(false);
      return;
    }

    setIsSaving(true);
    await onUpdateTask(trimmed);
    setIsSaving(false);
    setIsEditing(false);
  };

  const handleToggleKeepTask = async () => {
    if (!isHost || disabled || isTogglingKeep) {
      return;
    }
    setIsTogglingKeep(true);
    await onToggleKeepTask(!keepTaskOnReset);
    setIsTogglingKeep(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      cancelEditing();
    }
  };

  const hasCustomTitle = taskTitle.length > 0;

  return (
    <section className="rounded-xl border border-[#E2E8F0] bg-white p-4 sm:p-5">
      {isEditing ? (
        <div>
          <span className="inline-flex items-center rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-xs font-medium text-[#64748B]">
            Раунд #{roundNumber}
          </span>

          <form
            onSubmit={saveTask}
            className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center"
          >
            <div className="relative flex-1 min-w-0">
              <input
                ref={inputRef}
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleKeyDown}
                maxLength={LIMITS.TASK_TITLE_MAX}
                placeholder="Например, PROJ-142: Авторизация через OAuth"
                className="block w-full rounded-lg border border-[#4F46E5] bg-white px-3 py-2 pr-14 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20"
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-[#94A3B8]">
                {draft.length}/{LIMITS.TASK_TITLE_MAX}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="submit"
                disabled={isSaving || disabled}
                className="inline-flex flex-1 sm:flex-initial items-center justify-center gap-1.5 rounded-lg bg-[#4F46E5] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#4338CA] disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" />
                <span>{isSaving ? 'Сохранение...' : 'Сохранить'}</span>
              </button>
              <button
                type="button"
                onClick={cancelEditing}
                disabled={isSaving}
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-medium text-[#64748B] transition-colors hover:bg-slate-50 hover:text-[#0F172A]"
              >
                <X className="h-3.5 w-3.5" />
                <span>Отмена</span>
              </button>
            </div>
          </form>
        </div>
      ) : hasCustomTitle ? (
        <div>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-xs font-medium text-[#64748B]">
              Раунд #{roundNumber}
            </span>

            {isHost && (
              <button
                type="button"
                onClick={startEditing}
                disabled={disabled}
                className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-[#4F46E5] transition-colors hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>Изменить задачу</span>
              </button>
            )}
          </div>

          <h1
            className={`mt-2 min-w-0 text-lg font-semibold tracking-tight text-[#0F172A] break-words sm:text-xl ${
              isHost && !disabled
                ? 'cursor-pointer transition-colors hover:text-[#4F46E5]'
                : ''
            }`}
            onClick={isHost && !disabled ? startEditing : undefined}
            title={isHost ? 'Нажмите, чтобы изменить название задачи' : undefined}
          >
            {taskTitle}
          </h1>
        </div>
      ) : (
        <div>
          <div className="flex items-center justify-between gap-3">
            <h1
              className={`min-w-0 text-lg font-semibold tracking-tight text-[#0F172A] sm:text-xl ${
                isHost && !disabled
                  ? 'cursor-pointer transition-colors hover:text-[#4F46E5]'
                  : ''
              }`}
              onClick={isHost && !disabled ? startEditing : undefined}
              title={isHost ? 'Нажмите, чтобы указать название задачи' : undefined}
            >
              Раунд #{roundNumber}
            </h1>

            {isHost && (
              <button
                type="button"
                onClick={startEditing}
                disabled={disabled}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-[#4F46E5] transition-colors hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>Указать задачу</span>
              </button>
            )}
          </div>

          {isHost && (
            <p className="mt-1 text-xs text-[#64748B]">
              Нажмите «Указать задачу», чтобы добавить название тикета для этого раунда.
            </p>
          )}
        </div>
      )}

      {isHost && (
        <div className="mt-3.5 flex items-center justify-between gap-3 border-t border-[#E2E8F0] pt-3">
          <div
            onClick={() => {
              if (!disabled && !isTogglingKeep) {
                void handleToggleKeepTask();
              }
            }}
            className="flex cursor-pointer items-center gap-1.5 text-xs text-[#475569] select-none"
          >
            <Pin
              className={`h-3.5 w-3.5 shrink-0 ${
                keepTaskOnReset ? 'text-[#4F46E5]' : 'text-[#94A3B8]'
              }`}
            />
            <span>Сохранять задачу в новых раундах</span>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={keepTaskOnReset}
            aria-label="Сохранять задачу в новых раундах"
            disabled={disabled || isTogglingKeep}
            onClick={() => {
              void handleToggleKeepTask();
            }}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/25 disabled:cursor-not-allowed disabled:opacity-50 ${
              keepTaskOnReset
                ? 'border-[#4F46E5] bg-[#4F46E5]'
                : 'border-[#CBD5E1] bg-slate-200'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                keepTaskOnReset ? 'translate-x-4' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>
      )}
    </section>
  );
}
