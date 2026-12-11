import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ActionResult,
  ApiError,
  CardValue,
  RoomNotification,
  RoomStatePayload,
  UserRole,
} from '../../../shared/protocol';
import { socket } from '../lib/socket';
import {
  getOrCreateSessionId,
  getSavedProfile,
  saveProfile,
  type StoredProfile,
} from '../lib/session';
import type { AppRoute } from '../lib/router';
import type { ToastVariant } from './useToasts';

export type ConnectionState = 'connected' | 'reconnecting' | 'disconnected';

const EMIT_TIMEOUT_MS = 5000;
const HOST_ACTION_COOLDOWN_MS = 350;

interface UseRoomConnectionParams {
  route: AppRoute;
  navigate: (path: string, replace?: boolean) => void;
  onToast?: (variant: ToastVariant, message: string) => void;
}

function toastVariantForError(error: ApiError): ToastVariant {
  return error.code === 'RATE_LIMITED' ? 'warning' : 'error';
}

export function useRoomConnection({
  route,
  navigate,
  onToast,
}: UseRoomConnectionParams) {
  const [sessionId] = useState<string>(() => getOrCreateSessionId());
  const [profile, setProfile] = useState<StoredProfile | null>(() =>
    getSavedProfile(),
  );
  const [connectionState, setConnectionState] = useState<ConnectionState>(
    socket.connected ? 'connected' : 'reconnecting',
  );
  const [roomState, setRoomState] = useState<RoomStatePayload | null>(null);
  const [isAutoJoining, setIsAutoJoining] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isVotePending, setIsVotePending] = useState(false);
  const [isHostActionPending, setIsHostActionPending] = useState(false);
  const [actionError, setActionError] = useState<ApiError | null>(null);

  const routeRef = useRef(route);
  routeRef.current = route;

  const profileRef = useRef(profile);
  profileRef.current = profile;

  const roomStateRef = useRef(roomState);
  roomStateRef.current = roomState;

  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  const voteInFlightRef = useRef(false);
  const hostActionLockRef = useRef(false);
  const hostCooldownTimerRef = useRef<number | null>(null);
  const autoJoinAttemptedForRef = useRef<string | null>(null);

  const notify = useCallback((variant: ToastVariant, message: string) => {
    onToastRef.current?.(variant, message);
  }, []);

  const clearError = useCallback(() => {
    setActionError(null);
  }, []);

  useEffect(() => {
    return () => {
      if (hostCooldownTimerRef.current !== null) {
        window.clearTimeout(hostCooldownTimerRef.current);
      }
    };
  }, []);

  const performJoin = useCallback(
    (
      roomCode: string,
      nickname: string,
      role?: UserRole,
      options?: { isAutoReconnect?: boolean },
    ): Promise<ActionResult<RoomStatePayload>> => {
      return new Promise((resolve) => {
        if (!socket.connected) {
          const error: ApiError = {
            code: 'INTERNAL_ERROR',
            message: 'Нет соединения с сервером. Дождитесь переподключения.',
          };
          setActionError(error);
          notify('warning', error.message);
          resolve({ ok: false, error });
          return;
        }

        const normalizedCode = roomCode.trim().toUpperCase();
        const trimmedName = nickname.trim();

        if (options?.isAutoReconnect) {
          setIsAutoJoining(true);
        } else {
          setIsSubmitting(true);
        }
        setActionError(null);

        socket.timeout(EMIT_TIMEOUT_MS).emit(
          'room:join',
          {
            roomCode: normalizedCode,
            sessionId,
            nickname: trimmedName,
            ...(role ? { role } : {}),
          },
          (err, response) => {
            setIsAutoJoining(false);
            setIsSubmitting(false);

            if (err) {
              const timeoutError: ApiError = {
                code: 'INTERNAL_ERROR',
                message: 'Сервер не ответил вовремя. Попробуйте ещё раз.',
              };
              setActionError(timeoutError);
              notify('error', timeoutError.message);
              resolve({ ok: false, error: timeoutError });
              return;
            }

            if (!response.ok) {
              setActionError(response.error);
              if (response.error.code === 'ROOM_NOT_FOUND') {
                setRoomState(null);
              }
              if (response.error.code === 'RATE_LIMITED') {
                notify('warning', response.error.message);
              }
              resolve(response);
              return;
            }

            const me = response.data.room.participants.find(
              (p) => p.id === response.data.myParticipantId,
            );
            const nextProfile: StoredProfile = {
              nickname: me?.nickname ?? trimmedName,
              role: me?.role ?? role ?? 'player',
            };
            saveProfile(nextProfile);
            setProfile(nextProfile);
            setRoomState(response.data);
            setActionError(null);
            resolve(response);
          },
        );
      });
    },
    [notify, sessionId],
  );

  // Socket lifecycle & server-pushed events
  useEffect(() => {
    const handleConnect = () => {
      setConnectionState('connected');

      const currentRoute = routeRef.current;
      const currentProfile = profileRef.current;
      if (currentRoute.page === 'room' && currentProfile) {
        if (/^[A-Z0-9]{6}$/.test(currentRoute.roomCode)) {
          autoJoinAttemptedForRef.current = currentRoute.roomCode;
          void performJoin(currentRoute.roomCode, currentProfile.nickname, undefined, {
            isAutoReconnect: true,
          });
        }
      }
    };

    const handleDisconnect = () => {
      setConnectionState('disconnected');
    };

    const handleReconnecting = () => {
      setConnectionState('reconnecting');
    };

    const handleRoomState = (payload: RoomStatePayload) => {
      setRoomState(payload);
      const me = payload.room.participants.find(
        (p) => p.id === payload.myParticipantId,
      );
      if (me) {
        const syncedProfile: StoredProfile = {
          nickname: me.nickname,
          role: me.role,
        };
        saveProfile(syncedProfile);
        setProfile(syncedProfile);
      }
    };

    const handleNotification = (payload: RoomNotification) => {
      notify('info', payload.message);
    };

    const handleRoomError = (error: ApiError) => {
      setActionError(error);
      notify(toastVariantForError(error), error.message);
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('connect_error', handleReconnecting);
    socket.io.on('reconnect_attempt', handleReconnecting);
    socket.on('room:state', handleRoomState);
    socket.on('room:notification', handleNotification);
    socket.on('room:error', handleRoomError);

    if (socket.connected) {
      setConnectionState('connected');
    }

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('connect_error', handleReconnecting);
      socket.io.off('reconnect_attempt', handleReconnecting);
      socket.off('room:state', handleRoomState);
      socket.off('room:notification', handleNotification);
      socket.off('room:error', handleRoomError);
    };
  }, [notify, performJoin]);

  // Auto-join when landing on /room/:code with an existing tab profile (e.g. F5 refresh)
  useEffect(() => {
    if (route.page !== 'room') {
      autoJoinAttemptedForRef.current = null;
      const activeRoom = roomStateRef.current;
      if (activeRoom) {
        if (socket.connected) {
          socket.emit(
            'room:leave',
            {
              roomCode: activeRoom.room.code,
              sessionId,
            },
            () => {},
          );
        }
        setRoomState(null);
      }
      return;
    }

    if (roomState && roomState.room.code === route.roomCode) {
      return;
    }

    if (roomState && roomState.room.code !== route.roomCode) {
      setRoomState(null);
      autoJoinAttemptedForRef.current = null;
    }

    if (!/^[A-Z0-9]{6}$/.test(route.roomCode)) {
      return;
    }

    if (
      connectionState === 'connected' &&
      profile &&
      autoJoinAttemptedForRef.current !== route.roomCode
    ) {
      autoJoinAttemptedForRef.current = route.roomCode;
      void performJoin(route.roomCode, profile.nickname, undefined, {
        isAutoReconnect: true,
      });
    }
  }, [route, roomState, connectionState, profile, performJoin, sessionId]);

  const createRoom = useCallback(
    (nickname: string, role: UserRole): Promise<ActionResult<RoomStatePayload>> => {
      return new Promise((resolve) => {
        if (!socket.connected) {
          const error: ApiError = {
            code: 'INTERNAL_ERROR',
            message: 'Нет соединения с сервером. Дождитесь переподключения.',
          };
          setActionError(error);
          notify('warning', error.message);
          resolve({ ok: false, error });
          return;
        }

        setIsSubmitting(true);
        setActionError(null);

        socket.timeout(EMIT_TIMEOUT_MS).emit(
          'room:create',
          {
            sessionId,
            nickname: nickname.trim(),
            role,
          },
          (err, response) => {
            setIsSubmitting(false);

            if (err) {
              const timeoutError: ApiError = {
                code: 'INTERNAL_ERROR',
                message: 'Сервер не ответил вовремя. Попробуйте ещё раз.',
              };
              setActionError(timeoutError);
              notify('error', timeoutError.message);
              resolve({ ok: false, error: timeoutError });
              return;
            }

            if (!response.ok) {
              setActionError(response.error);
              if (response.error.code === 'RATE_LIMITED') {
                notify('warning', response.error.message);
              }
              resolve(response);
              return;
            }

            const me = response.data.room.participants.find(
              (p) => p.id === response.data.myParticipantId,
            );
            const nextProfile: StoredProfile = {
              nickname: me?.nickname ?? nickname.trim(),
              role: me?.role ?? role,
            };
            saveProfile(nextProfile);
            setProfile(nextProfile);
            setRoomState(response.data);
            autoJoinAttemptedForRef.current = response.data.room.code;
            navigate(`/room/${response.data.room.code}`);
            resolve(response);
          },
        );
      });
    },
    [navigate, notify, sessionId],
  );

  const joinRoom = useCallback(
    async (
      roomCode: string,
      nickname: string,
      role: UserRole,
    ): Promise<ActionResult<RoomStatePayload>> => {
      const normalizedCode = roomCode.trim().toUpperCase();
      const result = await performJoin(normalizedCode, nickname, role);
      if (result.ok) {
        autoJoinAttemptedForRef.current = result.data.room.code;
        navigate(`/room/${result.data.room.code}`);
      }
      return result;
    },
    [navigate, performJoin],
  );

  const leaveRoom = useCallback((): Promise<void> => {
    return new Promise((resolve) => {
      const active = roomStateRef.current;
      autoJoinAttemptedForRef.current = null;
      setRoomState(null);
      setActionError(null);
      navigate('/');

      if (!active || !socket.connected) {
        resolve();
        return;
      }

      socket.timeout(EMIT_TIMEOUT_MS).emit(
        'room:leave',
        {
          roomCode: active.room.code,
          sessionId,
        },
        () => resolve(),
      );
    });
  }, [navigate, sessionId]);

  const submitVote = useCallback(
    (card: CardValue | null): Promise<ActionResult> => {
      return new Promise((resolve) => {
        const active = roomStateRef.current;
        if (!active || !socket.connected) {
          const error: ApiError = {
            code: 'INTERNAL_ERROR',
            message: 'Нет соединения с сервером.',
          };
          notify('warning', error.message);
          resolve({ ok: false, error });
          return;
        }

        if (voteInFlightRef.current) {
          resolve({ ok: true, data: undefined });
          return;
        }

        voteInFlightRef.current = true;
        setIsVotePending(true);

        socket.timeout(EMIT_TIMEOUT_MS).emit(
          'room:vote',
          {
            roomCode: active.room.code,
            sessionId,
            card,
          },
          (err, response) => {
            voteInFlightRef.current = false;
            setIsVotePending(false);

            if (err) {
              const timeoutError: ApiError = {
                code: 'INTERNAL_ERROR',
                message: 'Не удалось отправить голос. Попробуйте ещё раз.',
              };
              notify('error', timeoutError.message);
              resolve({ ok: false, error: timeoutError });
              return;
            }

            if (!response.ok) {
              notify(toastVariantForError(response.error), response.error.message);
            }
            resolve(response);
          },
        );
      });
    },
    [notify, sessionId],
  );

  const runHostRoundAction = useCallback(
    (event: 'room:reveal' | 'room:reset'): Promise<ActionResult> => {
      return new Promise((resolve) => {
        const active = roomStateRef.current;
        if (!active || !socket.connected) {
          const error: ApiError = {
            code: 'INTERNAL_ERROR',
            message: 'Нет соединения с сервером.',
          };
          notify('warning', error.message);
          resolve({ ok: false, error });
          return;
        }

        if (hostActionLockRef.current) {
          resolve({ ok: true, data: undefined });
          return;
        }

        hostActionLockRef.current = true;
        setIsHostActionPending(true);

        socket.timeout(EMIT_TIMEOUT_MS).emit(
          event,
          {
            roomCode: active.room.code,
            sessionId,
          },
          (err, response) => {
            const releaseLock = () => {
              hostActionLockRef.current = false;
              setIsHostActionPending(false);
            };

            if (err) {
              releaseLock();
              const timeoutError: ApiError = {
                code: 'INTERNAL_ERROR',
                message: 'Сервер не ответил вовремя. Попробуйте ещё раз.',
              };
              notify('error', timeoutError.message);
              resolve({ ok: false, error: timeoutError });
              return;
            }

            if (!response.ok) {
              releaseLock();
              notify(toastVariantForError(response.error), response.error.message);
              resolve(response);
              return;
            }

            // Brief cooldown prevents accidental double-click from firing twice
            hostCooldownTimerRef.current = window.setTimeout(() => {
              hostCooldownTimerRef.current = null;
              releaseLock();
            }, HOST_ACTION_COOLDOWN_MS);

            resolve(response);
          },
        );
      });
    },
    [notify, sessionId],
  );

  const revealCards = useCallback(
    () => runHostRoundAction('room:reveal'),
    [runHostRoundAction],
  );

  const resetRound = useCallback(
    () => runHostRoundAction('room:reset'),
    [runHostRoundAction],
  );

  const updateTask = useCallback(
    (taskTitle: string): Promise<ActionResult> => {
      return new Promise((resolve) => {
        const active = roomStateRef.current;
        if (!active || !socket.connected) {
          const error: ApiError = {
            code: 'INTERNAL_ERROR',
            message: 'Нет соединения с сервером.',
          };
          notify('warning', error.message);
          resolve({ ok: false, error });
          return;
        }

        socket.timeout(EMIT_TIMEOUT_MS).emit(
          'room:update_task',
          {
            roomCode: active.room.code,
            sessionId,
            taskTitle,
          },
          (err, response) => {
            if (err) {
              const timeoutError: ApiError = {
                code: 'INTERNAL_ERROR',
                message: 'Не удалось обновить задачу. Попробуйте ещё раз.',
              };
              notify('error', timeoutError.message);
              resolve({ ok: false, error: timeoutError });
              return;
            }
            if (!response.ok) {
              notify(toastVariantForError(response.error), response.error.message);
            }
            resolve(response);
          },
        );
      });
    },
    [notify, sessionId],
  );

  const toggleRole = useCallback(
    (nextRole: UserRole): Promise<ActionResult> => {
      return new Promise((resolve) => {
        const active = roomStateRef.current;
        if (!active || !socket.connected) {
          const error: ApiError = {
            code: 'INTERNAL_ERROR',
            message: 'Нет соединения с сервером.',
          };
          notify('warning', error.message);
          resolve({ ok: false, error });
          return;
        }

        socket.timeout(EMIT_TIMEOUT_MS).emit(
          'room:toggle_role',
          {
            roomCode: active.room.code,
            sessionId,
            role: nextRole,
          },
          (err, response) => {
            if (err) {
              const timeoutError: ApiError = {
                code: 'INTERNAL_ERROR',
                message: 'Не удалось сменить роль. Попробуйте ещё раз.',
              };
              notify('error', timeoutError.message);
              resolve({ ok: false, error: timeoutError });
              return;
            }
            if (!response.ok) {
              notify(toastVariantForError(response.error), response.error.message);
            }
            resolve(response);
          },
        );
      });
    },
    [notify, sessionId],
  );

  const toggleAutoReveal = useCallback(
    (enabled: boolean): Promise<ActionResult> => {
      return new Promise((resolve) => {
        const active = roomStateRef.current;
        if (!active || !socket.connected) {
          const error: ApiError = {
            code: 'INTERNAL_ERROR',
            message: 'Нет соединения с сервером.',
          };
          notify('warning', error.message);
          resolve({ ok: false, error });
          return;
        }

        socket.timeout(EMIT_TIMEOUT_MS).emit(
          'room:toggle_auto_reveal',
          {
            roomCode: active.room.code,
            sessionId,
            enabled,
          },
          (err, response) => {
            if (err) {
              const timeoutError: ApiError = {
                code: 'INTERNAL_ERROR',
                message: 'Не удалось изменить авто-вскрытие. Попробуйте ещё раз.',
              };
              notify('error', timeoutError.message);
              resolve({ ok: false, error: timeoutError });
              return;
            }
            if (!response.ok) {
              notify(toastVariantForError(response.error), response.error.message);
            }
            resolve(response);
          },
        );
      });
    },
    [notify, sessionId],
  );

  const toggleBots = useCallback(
    (enabled: boolean): Promise<ActionResult> => {
      return new Promise((resolve) => {
        const active = roomStateRef.current;
        if (!active || !socket.connected) {
          const error: ApiError = {
            code: 'INTERNAL_ERROR',
            message: 'Нет соединения с сервером.',
          };
          notify('warning', error.message);
          resolve({ ok: false, error });
          return;
        }

        socket.timeout(EMIT_TIMEOUT_MS).emit(
          'room:toggle_bots',
          {
            roomCode: active.room.code,
            sessionId,
            enabled,
          },
          (err, response) => {
            if (err) {
              const timeoutError: ApiError = {
                code: 'INTERNAL_ERROR',
                message: 'Не удалось переключить демо-ботов. Попробуйте ещё раз.',
              };
              notify('error', timeoutError.message);
              resolve({ ok: false, error: timeoutError });
              return;
            }
            if (!response.ok) {
              notify(toastVariantForError(response.error), response.error.message);
            }
            resolve(response);
          },
        );
      });
    },
    [notify, sessionId],
  );

  const toggleKeepTask = useCallback(
    (enabled: boolean): Promise<ActionResult> => {
      return new Promise((resolve) => {
        const active = roomStateRef.current;
        if (!active || !socket.connected) {
          const error: ApiError = {
            code: 'INTERNAL_ERROR',
            message: 'Нет соединения с сервером.',
          };
          notify('warning', error.message);
          resolve({ ok: false, error });
          return;
        }

        socket.timeout(EMIT_TIMEOUT_MS).emit(
          'room:toggle_keep_task',
          {
            roomCode: active.room.code,
            sessionId,
            enabled,
          },
          (err, response) => {
            if (err) {
              const timeoutError: ApiError = {
                code: 'INTERNAL_ERROR',
                message: 'Не удалось обновить настройку задачи. Попробуйте ещё раз.',
              };
              notify('error', timeoutError.message);
              resolve({ ok: false, error: timeoutError });
              return;
            }
            if (!response.ok) {
              notify(toastVariantForError(response.error), response.error.message);
            }
            resolve(response);
          },
        );
      });
    },
    [notify, sessionId],
  );

  return {
    sessionId,
    profile,
    connectionState,
    roomState,
    isAutoJoining,
    isSubmitting,
    isVotePending,
    isHostActionPending,
    actionError,
    clearError,
    createRoom,
    joinRoom,
    leaveRoom,
    submitVote,
    revealCards,
    resetRound,
    updateTask,
    toggleRole,
    toggleAutoReveal,
    toggleBots,
    toggleKeepTask,
  };
}
