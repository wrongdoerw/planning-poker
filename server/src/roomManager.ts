import crypto from 'crypto';
import {
  LIMITS,
  NUMERIC_CARD_VALUES,
  type ActionResult,
  type CardValue,
  type PublicParticipant,
  type PublicRoomState,
  type RoomStatePayload,
  type RoomStats,
  type RoomStatus,
  type RoundHistoryEntry,
  type RoundHistoryVote,
  type UserRole,
} from '../../shared/protocol';

/** Unambiguous uppercase alphanumeric alphabet (excludes 0/O, 1/I/L). */
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const DEMO_BOT_NAMES = ['Алекс (Бот)', 'Мария (Бот)', 'Дмитрий (Бот)'] as const;
const BOT_PLAUSIBLE_CARDS: readonly CardValue[] = ['2', '3', '5', '8', '13'];
const DEFAULT_BOT_VOTE_MIN_DELAY_MS = 1_200;
const DEFAULT_BOT_VOTE_MAX_DELAY_MS = 3_500;

interface InternalParticipant {
  /** Public ID broadcast to room members (safe to expose). */
  id: string;
  /** Private reconnect credential stored in client sessionStorage (never broadcast). */
  sessionId: string;
  nickname: string;
  role: UserRole;
  vote: CardValue | null;
  socketId: string | null;
  isOnline: boolean;
  isBot: boolean;
  joinedAt: number;
  disconnectTimer: NodeJS.Timeout | null;
  botVoteTimer: NodeJS.Timeout | null;
}

interface InternalRoom {
  code: string;
  status: RoomStatus;
  roundNumber: number;
  taskTitle: string;
  autoReveal: boolean;
  keepTaskOnReset: boolean;
  hostSessionId: string | null;
  participants: Map<string, InternalParticipant>;
  roundHistory: RoundHistoryEntry[];
  emptyCleanupTimer: NodeJS.Timeout | null;
}

interface SocketBinding {
  roomCode: string;
  sessionId: string;
}

export interface HostTransferEvent {
  roomCode: string;
  newHostId: string;
  newHostNickname: string;
}

export interface RoomManagerEvents {
  onRoomUpdated?: (roomCode: string) => void;
  onHostTransferred?: (event: HostTransferEvent) => void;
  onRoomDeleted?: (roomCode: string) => void;
}

export interface RoomManagerOptions {
  disconnectGraceMs?: number;
  emptyRoomTtlMs?: number;
  maxRooms?: number;
  maxParticipantsPerRoom?: number;
  maxRoundHistory?: number;
  botVoteMinDelayMs?: number;
  botVoteMaxDelayMs?: number;
  events?: RoomManagerEvents;
}

export interface BroadcastTarget {
  socketId: string;
  payload: RoomStatePayload;
}

export interface MutationOutcome {
  changed: boolean;
  hostTransfer?: HostTransferEvent;
}

/**
 * Pure in-memory room state engine with zero dependency on Socket.IO or Express.
 * Enforces zero vote leakage, socket-to-session ownership, grace-period reconnects,
 * automatic host transfer, round history snapshots, demo bots, and empty-room GC.
 */
export class RoomManager {
  private readonly rooms = new Map<string, InternalRoom>();
  private readonly socketIndex = new Map<string, SocketBinding>();
  private readonly disconnectGraceMs: number;
  private readonly emptyRoomTtlMs: number;
  private readonly maxRooms: number;
  private readonly maxParticipantsPerRoom: number;
  private readonly maxRoundHistory: number;
  private readonly botVoteMinDelayMs: number;
  private readonly botVoteMaxDelayMs: number;
  private readonly events: RoomManagerEvents;
  private joinSequence = 0;

  constructor(options: RoomManagerOptions = {}) {
    this.disconnectGraceMs = options.disconnectGraceMs ?? LIMITS.DISCONNECT_GRACE_MS;
    this.emptyRoomTtlMs = options.emptyRoomTtlMs ?? LIMITS.EMPTY_ROOM_TTL_MS;
    this.maxRooms = options.maxRooms ?? LIMITS.MAX_ACTIVE_ROOMS;
    this.maxParticipantsPerRoom =
      options.maxParticipantsPerRoom ?? LIMITS.MAX_PARTICIPANTS_PER_ROOM;
    this.maxRoundHistory = options.maxRoundHistory ?? LIMITS.MAX_ROUND_HISTORY;
    this.botVoteMinDelayMs =
      options.botVoteMinDelayMs ?? DEFAULT_BOT_VOTE_MIN_DELAY_MS;
    this.botVoteMaxDelayMs = Math.max(
      this.botVoteMinDelayMs,
      options.botVoteMaxDelayMs ?? DEFAULT_BOT_VOTE_MAX_DELAY_MS,
    );
    this.events = options.events ?? {};
  }

  createRoom(
    socketId: string,
    input: { sessionId: string; nickname: string; role: UserRole },
  ): ActionResult<RoomStatePayload> {
    if (this.rooms.size >= this.maxRooms) {
      return {
        ok: false,
        error: {
          code: 'MAX_ROOMS_REACHED',
          message: 'Достигнут лимит активных комнат на сервере. Попробуйте чуть позже.',
        },
      };
    }

    // Ensure a socket is never attached to two rooms simultaneously.
    this.detachSocketFromCurrentRoom(socketId);

    const code = this.generateUniqueRoomCode();
    if (!code) {
      return {
        ok: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Не удалось сгенерировать код комнаты. Попробуйте ещё раз.',
        },
      };
    }

    const participant: InternalParticipant = {
      id: crypto.randomUUID(),
      sessionId: input.sessionId,
      nickname: input.nickname,
      role: input.role,
      vote: null,
      socketId,
      isOnline: true,
      isBot: false,
      joinedAt: ++this.joinSequence,
      disconnectTimer: null,
      botVoteTimer: null,
    };

    const room: InternalRoom = {
      code,
      status: 'voting',
      roundNumber: 1,
      taskTitle: '',
      autoReveal: false,
      keepTaskOnReset: false,
      hostSessionId: participant.sessionId,
      participants: new Map([[participant.sessionId, participant]]),
      roundHistory: [],
      emptyCleanupTimer: null,
    };

    this.rooms.set(code, room);
    this.socketIndex.set(socketId, { roomCode: code, sessionId: participant.sessionId });

    return {
      ok: true,
      data: this.buildStatePayload(room, participant),
    };
  }

  joinRoom(
    socketId: string,
    input: {
      roomCode: string;
      sessionId: string;
      nickname: string;
      role?: UserRole;
    },
  ): ActionResult<RoomStatePayload> {
    const room = this.rooms.get(input.roomCode);
    if (!room) {
      return {
        ok: false,
        error: {
          code: 'ROOM_NOT_FOUND',
          message: 'Комната не найдена. Проверьте код или создайте новую.',
        },
      };
    }

    const existingBinding = this.socketIndex.get(socketId);
    if (
      existingBinding &&
      (existingBinding.roomCode !== input.roomCode ||
        existingBinding.sessionId !== input.sessionId)
    ) {
      this.detachSocketFromCurrentRoom(socketId);
    }

    this.cancelEmptyCleanup(room);

    const existingParticipant = room.participants.get(input.sessionId);
    if (existingParticipant && !existingParticipant.isBot) {
      // Seamless reconnect (e.g. F5 refresh or brief network drop)
      if (existingParticipant.disconnectTimer) {
        clearTimeout(existingParticipant.disconnectTimer);
        existingParticipant.disconnectTimer = null;
      }

      if (existingParticipant.socketId && existingParticipant.socketId !== socketId) {
        this.socketIndex.delete(existingParticipant.socketId);
      }

      existingParticipant.socketId = socketId;
      existingParticipant.isOnline = true;
      existingParticipant.nickname = input.nickname;

      if (input.role && input.role !== existingParticipant.role) {
        existingParticipant.role = input.role;
        if (input.role === 'spectator') {
          existingParticipant.vote = null;
        }
      }

      if (!room.hostSessionId) {
        room.hostSessionId = existingParticipant.sessionId;
      }

      this.socketIndex.set(socketId, {
        roomCode: room.code,
        sessionId: existingParticipant.sessionId,
      });

      return {
        ok: true,
        data: this.buildStatePayload(room, existingParticipant),
      };
    }

    // Bots do not count against MAX_PARTICIPANTS_PER_ROOM for real human participants.
    if (this.getHumanParticipantCount(room) >= this.maxParticipantsPerRoom) {
      return {
        ok: false,
        error: {
          code: 'ROOM_FULL',
          message: `В комнате достигнут максимум участников (${this.maxParticipantsPerRoom}).`,
        },
      };
    }

    const participant: InternalParticipant = {
      id: crypto.randomUUID(),
      sessionId: input.sessionId,
      nickname: input.nickname,
      role: input.role ?? 'player',
      vote: null,
      socketId,
      isOnline: true,
      isBot: false,
      joinedAt: ++this.joinSequence,
      disconnectTimer: null,
      botVoteTimer: null,
    };

    room.participants.set(participant.sessionId, participant);
    if (!room.hostSessionId) {
      room.hostSessionId = participant.sessionId;
    }

    this.socketIndex.set(socketId, {
      roomCode: room.code,
      sessionId: participant.sessionId,
    });

    return {
      ok: true,
      data: this.buildStatePayload(room, participant),
    };
  }

  leaveRoom(
    socketId: string,
    input: { roomCode: string; sessionId: string },
  ): ActionResult<MutationOutcome> {
    const binding = this.socketIndex.get(socketId);
    if (!binding) {
      // Idempotent double-click leave
      return { ok: true, data: { changed: false } };
    }

    if (binding.roomCode !== input.roomCode || binding.sessionId !== input.sessionId) {
      return {
        ok: false,
        error: {
          code: 'FORBIDDEN',
          message: 'Нет прав на выполнение этого действия.',
        },
      };
    }

    this.socketIndex.delete(socketId);
    const outcome = this.removeParticipantPermanently(input.roomCode, input.sessionId);
    return { ok: true, data: outcome };
  }

  /**
   * Marks participant offline and schedules permanent removal after disconnectGraceMs.
   * Returns the affected roomCode if room state changed.
   */
  handleDisconnect(socketId: string): string | null {
    const binding = this.socketIndex.get(socketId);
    if (!binding) {
      return null;
    }

    this.socketIndex.delete(socketId);

    const room = this.rooms.get(binding.roomCode);
    if (!room) {
      return null;
    }

    const participant = room.participants.get(binding.sessionId);
    if (!participant || participant.isBot) {
      return null;
    }

    // Race protection: user already reconnected on a newer socket during F5 refresh.
    if (participant.socketId !== socketId) {
      return null;
    }

    participant.socketId = null;
    participant.isOnline = false;

    if (participant.disconnectTimer) {
      clearTimeout(participant.disconnectTimer);
    }

    participant.disconnectTimer = setTimeout(() => {
      participant.disconnectTimer = null;
      const currentRoom = this.rooms.get(binding.roomCode);
      const currentParticipant = currentRoom?.participants.get(binding.sessionId);
      if (!currentRoom || !currentParticipant || currentParticipant.isOnline) {
        return;
      }

      const outcome = this.removeParticipantPermanently(
        binding.roomCode,
        binding.sessionId,
      );

      if (outcome.hostTransfer) {
        this.events.onHostTransferred?.(outcome.hostTransfer);
      }
      if (outcome.changed) {
        this.events.onRoomUpdated?.(binding.roomCode);
      }
    }, this.disconnectGraceMs);

    return room.code;
  }

  submitVote(
    socketId: string,
    input: { roomCode: string; sessionId: string; card: CardValue | null },
  ): ActionResult<MutationOutcome> {
    const auth = this.authorizeParticipant(socketId, input.roomCode, input.sessionId);
    if (!auth.ok) {
      return auth;
    }

    const { room, participant } = auth.data;

    if (participant.role === 'spectator') {
      return {
        ok: false,
        error: {
          code: 'SPECTATOR_CANNOT_VOTE',
          message: 'Наблюдатели не могут голосовать.',
        },
      };
    }

    if (room.status !== 'voting') {
      return {
        ok: false,
        error: {
          code: 'INVALID_STATE',
          message: 'Карты уже вскрыты. Дождитесь начала нового раунда.',
        },
      };
    }

    if (participant.vote === input.card) {
      return { ok: true, data: { changed: false } };
    }

    participant.vote = input.card;
    if (input.card !== null) {
      this.maybeAutoReveal(room);
    }
    return { ok: true, data: { changed: true } };
  }

  revealCards(
    socketId: string,
    input: { roomCode: string; sessionId: string },
  ): ActionResult<MutationOutcome> {
    const auth = this.authorizeHost(socketId, input.roomCode, input.sessionId);
    if (!auth.ok) {
      return auth;
    }

    const { room } = auth.data;

    // Idempotent against rapid double-click
    if (room.status === 'revealed') {
      return { ok: true, data: { changed: false } };
    }

    if (!this.hasAnyVote(room)) {
      return {
        ok: false,
        error: {
          code: 'INVALID_STATE',
          message: 'Нельзя вскрыть карты: пока никто не проголосовал.',
        },
      };
    }

    this.transitionToRevealed(room);
    return { ok: true, data: { changed: true } };
  }

  resetRound(
    socketId: string,
    input: { roomCode: string; sessionId: string },
  ): ActionResult<MutationOutcome> {
    const auth = this.authorizeHost(socketId, input.roomCode, input.sessionId);
    if (!auth.ok) {
      return auth;
    }

    const { room } = auth.data;

    // Idempotent guard so double-clicking "Новый раунд" does not skip round numbers.
    if (
      room.status === 'voting' &&
      !this.hasAnyVote(room) &&
      (room.keepTaskOnReset || room.taskTitle === '')
    ) {
      return { ok: true, data: { changed: false } };
    }

    this.clearBotVoteTimers(room);

    room.status = 'voting';
    room.roundNumber += 1;
    if (!room.keepTaskOnReset) {
      room.taskTitle = '';
    }

    for (const participant of room.participants.values()) {
      participant.vote = null;
    }

    if (this.hasActiveBots(room)) {
      this.scheduleBotVotes(room);
    }

    return { ok: true, data: { changed: true } };
  }

  updateTask(
    socketId: string,
    input: { roomCode: string; sessionId: string; taskTitle: string },
  ): ActionResult<MutationOutcome> {
    const auth = this.authorizeHost(socketId, input.roomCode, input.sessionId);
    if (!auth.ok) {
      return auth;
    }

    const { room } = auth.data;
    if (room.taskTitle === input.taskTitle) {
      return { ok: true, data: { changed: false } };
    }

    room.taskTitle = input.taskTitle;
    return { ok: true, data: { changed: true } };
  }

  toggleRole(
    socketId: string,
    input: { roomCode: string; sessionId: string; role: UserRole },
  ): ActionResult<MutationOutcome> {
    const auth = this.authorizeParticipant(socketId, input.roomCode, input.sessionId);
    if (!auth.ok) {
      return auth;
    }

    const { room, participant } = auth.data;
    if (participant.role === input.role) {
      return { ok: true, data: { changed: false } };
    }

    participant.role = input.role;
    if (input.role === 'spectator') {
      participant.vote = null;
    }

    this.maybeAutoReveal(room);
    return { ok: true, data: { changed: true } };
  }

  toggleAutoReveal(
    socketId: string,
    input: { roomCode: string; sessionId: string; enabled: boolean },
  ): ActionResult<MutationOutcome> {
    const auth = this.authorizeHost(socketId, input.roomCode, input.sessionId);
    if (!auth.ok) {
      return auth;
    }

    const { room } = auth.data;
    if (room.autoReveal === input.enabled) {
      const revealed = input.enabled ? this.maybeAutoReveal(room) : false;
      return { ok: true, data: { changed: revealed } };
    }

    room.autoReveal = input.enabled;
    if (input.enabled) {
      this.maybeAutoReveal(room);
    }

    return { ok: true, data: { changed: true } };
  }

  toggleKeepTask(
    socketId: string,
    input: { roomCode: string; sessionId: string; enabled: boolean },
  ): ActionResult<MutationOutcome> {
    const auth = this.authorizeHost(socketId, input.roomCode, input.sessionId);
    if (!auth.ok) {
      return auth;
    }

    const { room } = auth.data;
    if (room.keepTaskOnReset === input.enabled) {
      return { ok: true, data: { changed: false } };
    }

    room.keepTaskOnReset = input.enabled;
    return { ok: true, data: { changed: true } };
  }

  toggleBots(
    socketId: string,
    input: { roomCode: string; sessionId: string; enabled: boolean },
  ): ActionResult<MutationOutcome> {
    const auth = this.authorizeHost(socketId, input.roomCode, input.sessionId);
    if (!auth.ok) {
      return auth;
    }

    const { room } = auth.data;
    const currentlyHasBots = this.hasActiveBots(room);

    if (input.enabled === currentlyHasBots) {
      return { ok: true, data: { changed: false } };
    }

    if (input.enabled) {
      for (const botName of DEMO_BOT_NAMES) {
        const botSessionId = `bot:${room.code}:${crypto.randomUUID()}`;
        const botParticipant: InternalParticipant = {
          id: crypto.randomUUID(),
          sessionId: botSessionId,
          nickname: botName,
          role: 'player',
          vote: null,
          socketId: null,
          isOnline: true,
          isBot: true,
          joinedAt: ++this.joinSequence,
          disconnectTimer: null,
          botVoteTimer: null,
        };
        room.participants.set(botSessionId, botParticipant);
      }

      if (room.status === 'voting') {
        this.scheduleBotVotes(room);
      }
    } else {
      this.removeBotsFromRoom(room);
      this.maybeAutoReveal(room);
    }

    return { ok: true, data: { changed: true } };
  }

  /**
   * Zero-leak public room serializer.
   * Strips every participant's vote and hides stats while room.status === 'voting'.
   */
  getPublicRoomState(roomCode: string): PublicRoomState | null {
    const room = this.rooms.get(roomCode);
    if (!room) {
      return null;
    }
    return this.buildPublicRoomState(room);
  }

  /**
   * Builds per-socket state payloads so each connected participant sees
   * the zero-leak public room plus their own selected vote only.
   */
  getBroadcastPayloads(roomCode: string): BroadcastTarget[] {
    const room = this.rooms.get(roomCode);
    if (!room) {
      return [];
    }

    const publicRoom = this.buildPublicRoomState(room);
    const targets: BroadcastTarget[] = [];

    for (const participant of room.participants.values()) {
      if (participant.isBot || !participant.isOnline || !participant.socketId) {
        continue;
      }

      targets.push({
        socketId: participant.socketId,
        payload: {
          room: publicRoom,
          myParticipantId: participant.id,
          myVote: participant.role === 'player' ? participant.vote : null,
        },
      });
    }

    return targets;
  }

  getOnlineSocketIds(roomCode: string): string[] {
    const room = this.rooms.get(roomCode);
    if (!room) {
      return [];
    }

    const socketIds: string[] = [];
    for (const participant of room.participants.values()) {
      if (!participant.isBot && participant.isOnline && participant.socketId) {
        socketIds.push(participant.socketId);
      }
    }
    return socketIds;
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  hasRoom(roomCode: string): boolean {
    return this.rooms.has(roomCode);
  }

  /**
   * Clears all timers and state (used for clean shutdown and tests).
   */
  destroy(): void {
    for (const room of this.rooms.values()) {
      this.cancelEmptyCleanup(room);
      this.clearBotVoteTimers(room);
      for (const participant of room.participants.values()) {
        if (participant.disconnectTimer) {
          clearTimeout(participant.disconnectTimer);
          participant.disconnectTimer = null;
        }
      }
    }
    this.rooms.clear();
    this.socketIndex.clear();
  }

  private authorizeParticipant(
    socketId: string,
    roomCode: string,
    sessionId: string,
  ): ActionResult<{ room: InternalRoom; participant: InternalParticipant }> {
    const binding = this.socketIndex.get(socketId);
    if (!binding || binding.roomCode !== roomCode || binding.sessionId !== sessionId) {
      return {
        ok: false,
        error: {
          code: 'FORBIDDEN',
          message: 'Сессия не соответствует текущей комнате. Обновите страницу.',
        },
      };
    }

    const room = this.rooms.get(roomCode);
    if (!room) {
      return {
        ok: false,
        error: {
          code: 'ROOM_NOT_FOUND',
          message: 'Комната не найдена.',
        },
      };
    }

    const participant = room.participants.get(sessionId);
    if (!participant || participant.isBot) {
      return {
        ok: false,
        error: {
          code: 'FORBIDDEN',
          message: 'Вы не являетесь участником этой комнаты.',
        },
      };
    }

    return { ok: true, data: { room, participant } };
  }

  private authorizeHost(
    socketId: string,
    roomCode: string,
    sessionId: string,
  ): ActionResult<{ room: InternalRoom; participant: InternalParticipant }> {
    const auth = this.authorizeParticipant(socketId, roomCode, sessionId);
    if (!auth.ok) {
      return auth;
    }

    if (auth.data.room.hostSessionId !== sessionId) {
      return {
        ok: false,
        error: {
          code: 'FORBIDDEN',
          message: 'Это действие доступно только хосту комнаты.',
        },
      };
    }

    return auth;
  }

  private detachSocketFromCurrentRoom(socketId: string): void {
    const binding = this.socketIndex.get(socketId);
    if (!binding) {
      return;
    }

    this.socketIndex.delete(socketId);
    const outcome = this.removeParticipantPermanently(
      binding.roomCode,
      binding.sessionId,
    );

    if (outcome.hostTransfer) {
      this.events.onHostTransferred?.(outcome.hostTransfer);
    }
    if (outcome.changed) {
      this.events.onRoomUpdated?.(binding.roomCode);
    }
  }

  private removeParticipantPermanently(
    roomCode: string,
    sessionId: string,
  ): MutationOutcome {
    const room = this.rooms.get(roomCode);
    if (!room) {
      return { changed: false };
    }

    const participant = room.participants.get(sessionId);
    if (!participant) {
      return { changed: false };
    }

    if (participant.disconnectTimer) {
      clearTimeout(participant.disconnectTimer);
      participant.disconnectTimer = null;
    }

    if (participant.botVoteTimer) {
      clearTimeout(participant.botVoteTimer);
      participant.botVoteTimer = null;
    }

    if (participant.socketId) {
      const bound = this.socketIndex.get(participant.socketId);
      if (bound?.roomCode === roomCode && bound.sessionId === sessionId) {
        this.socketIndex.delete(participant.socketId);
      }
    }

    room.participants.delete(sessionId);

    let hostTransfer: HostTransferEvent | undefined;
    const remainingHumans = this.getHumanParticipantCount(room);

    if (remainingHumans === 0) {
      // Immediately purge bots, timers, and the room itself once 0 humans remain.
      this.removeBotsFromRoom(room);
      this.cancelEmptyCleanup(room);
      room.hostSessionId = null;
      this.rooms.delete(room.code);
      this.events.onRoomDeleted?.(room.code);
      return { changed: true };
    } else if (room.hostSessionId === sessionId) {
      const nextHost = this.selectNextHost(room);
      if (nextHost) {
        room.hostSessionId = nextHost.sessionId;
        hostTransfer = {
          roomCode: room.code,
          newHostId: nextHost.id,
          newHostNickname: nextHost.nickname,
        };
      } else {
        room.hostSessionId = null;
      }
    }

    if (remainingHumans > 0) {
      this.maybeAutoReveal(room);
    }

    return { changed: true, hostTransfer };
  }

  private selectNextHost(room: InternalRoom): InternalParticipant | null {
    // Bots must never inherit host privileges.
    const remainingHumans = Array.from(room.participants.values()).filter(
      (p) => !p.isBot,
    );
    if (remainingHumans.length === 0) {
      return null;
    }

    // Prefer online human participants first, then earliest joined.
    remainingHumans.sort((a, b) => {
      if (a.isOnline !== b.isOnline) {
        return a.isOnline ? -1 : 1;
      }
      return a.joinedAt - b.joinedAt;
    });

    return remainingHumans[0] ?? null;
  }

  private scheduleEmptyCleanup(room: InternalRoom): void {
    this.cancelEmptyCleanup(room);
    room.emptyCleanupTimer = setTimeout(() => {
      room.emptyCleanupTimer = null;
      const current = this.rooms.get(room.code);
      if (current && this.getHumanParticipantCount(current) === 0) {
        this.clearBotVoteTimers(current);
        this.rooms.delete(room.code);
        this.events.onRoomDeleted?.(room.code);
      }
    }, this.emptyRoomTtlMs);
  }

  private cancelEmptyCleanup(room: InternalRoom): void {
    if (room.emptyCleanupTimer) {
      clearTimeout(room.emptyCleanupTimer);
      room.emptyCleanupTimer = null;
    }
  }

  private getHumanParticipantCount(room: InternalRoom): number {
    let count = 0;
    for (const participant of room.participants.values()) {
      if (!participant.isBot) {
        count += 1;
      }
    }
    return count;
  }

  private hasActiveBots(room: InternalRoom): boolean {
    for (const participant of room.participants.values()) {
      if (participant.isBot) {
        return true;
      }
    }
    return false;
  }

  private scheduleBotVotes(room: InternalRoom): void {
    this.clearBotVoteTimers(room);

    if (room.status !== 'voting') {
      return;
    }

    for (const participant of room.participants.values()) {
      if (!participant.isBot || participant.role !== 'player' || participant.vote !== null) {
        continue;
      }

      const delayRange = this.botVoteMaxDelayMs - this.botVoteMinDelayMs;
      const delayMs =
        delayRange > 0
          ? this.botVoteMinDelayMs + crypto.randomInt(delayRange + 1)
          : this.botVoteMinDelayMs;

      const botSessionId = participant.sessionId;
      participant.botVoteTimer = setTimeout(() => {
        participant.botVoteTimer = null;
        const currentRoom = this.rooms.get(room.code);
        if (!currentRoom || currentRoom.status !== 'voting') {
          return;
        }
        const currentBot = currentRoom.participants.get(botSessionId);
        if (!currentBot || !currentBot.isBot || currentBot.role !== 'player') {
          return;
        }

        const randomCard =
          BOT_PLAUSIBLE_CARDS[crypto.randomInt(BOT_PLAUSIBLE_CARDS.length)] ?? '5';
        currentBot.vote = randomCard;

        this.maybeAutoReveal(currentRoom);
        this.events.onRoomUpdated?.(currentRoom.code);
      }, delayMs);
    }
  }

  private clearBotVoteTimers(room: InternalRoom): void {
    for (const participant of room.participants.values()) {
      if (participant.botVoteTimer) {
        clearTimeout(participant.botVoteTimer);
        participant.botVoteTimer = null;
      }
    }
  }

  private removeBotsFromRoom(room: InternalRoom): void {
    for (const [sessionId, participant] of room.participants.entries()) {
      if (participant.isBot) {
        if (participant.botVoteTimer) {
          clearTimeout(participant.botVoteTimer);
          participant.botVoteTimer = null;
        }
        room.participants.delete(sessionId);
      }
    }
  }

  private hasAnyVote(room: InternalRoom): boolean {
    for (const participant of room.participants.values()) {
      if (participant.role === 'player' && participant.vote !== null) {
        return true;
      }
    }
    return false;
  }

  /**
   * Transitions room to 'revealed' when autoReveal is enabled and every active
   * online player has cast a vote (requires at least 1 online human in the room
   * and at least 1 active online player).
   */
  private maybeAutoReveal(room: InternalRoom): boolean {
    if (!room.autoReveal || room.status !== 'voting') {
      return false;
    }

    let hasOnlineHuman = false;
    let onlinePlayers = 0;

    for (const participant of room.participants.values()) {
      if (!participant.isBot && participant.isOnline) {
        hasOnlineHuman = true;
      }
      if (participant.role === 'player' && participant.isOnline) {
        onlinePlayers += 1;
        if (participant.vote === null) {
          return false;
        }
      }
    }

    if (!hasOnlineHuman || onlinePlayers === 0) {
      return false;
    }

    this.transitionToRevealed(room);
    return true;
  }

  /**
   * Central transition from 'voting' -> 'revealed':
   * stops any pending bot timers and records a frozen snapshot in roundHistory.
   */
  private transitionToRevealed(room: InternalRoom): void {
    this.clearBotVoteTimers(room);
    if (room.status === 'revealed') {
      return;
    }
    room.status = 'revealed';
    this.recordRoundSnapshot(room);
  }

  private recordRoundSnapshot(room: InternalRoom): void {
    if (room.roundHistory.some((entry) => entry.roundNumber === room.roundNumber)) {
      return;
    }

    const stats = this.calculateStats(room);
    const sorted = Array.from(room.participants.values()).sort(
      (a, b) => a.joinedAt - b.joinedAt,
    );

    const votes: RoundHistoryVote[] = [];
    for (const participant of sorted) {
      if (participant.role === 'player' && participant.vote !== null) {
        votes.push({
          nickname: participant.nickname,
          vote: participant.vote,
        });
      }
    }

    const snapshot: RoundHistoryEntry = {
      roundNumber: room.roundNumber,
      taskTitle: room.taskTitle,
      average: stats.average,
      min: stats.min,
      max: stats.max,
      isConsensus: stats.isConsensus,
      revealedAt: new Date().toISOString(),
      votes,
    };

    room.roundHistory.push(snapshot);
    if (room.roundHistory.length > this.maxRoundHistory) {
      room.roundHistory.splice(0, room.roundHistory.length - this.maxRoundHistory);
    }
  }

  private buildPublicRoomState(room: InternalRoom): PublicRoomState {
    const isVoting = room.status === 'voting';
    const sorted = Array.from(room.participants.values()).sort(
      (a, b) => a.joinedAt - b.joinedAt,
    );

    const hostParticipant = room.hostSessionId
      ? room.participants.get(room.hostSessionId)
      : undefined;

    const participants: PublicParticipant[] = sorted.map((p) => {
      const isPlayer = p.role === 'player';
      return {
        id: p.id,
        nickname: p.nickname,
        role: p.role,
        isHost: p.sessionId === room.hostSessionId,
        isOnline: p.isOnline,
        ...(p.isBot ? { isBot: true } : {}),
        hasVoted: isPlayer && p.vote !== null,
        // SECURITY INVARIANT: never expose vote values while status === 'voting'.
        vote: isVoting ? null : isPlayer ? p.vote : null,
      };
    });

    return {
      code: room.code,
      status: room.status,
      roundNumber: room.roundNumber,
      taskTitle: room.taskTitle,
      autoReveal: room.autoReveal,
      keepTaskOnReset: room.keepTaskOnReset,
      hostId: hostParticipant?.id ?? '',
      participants,
      stats: isVoting ? null : this.calculateStats(room),
      roundHistory: [...room.roundHistory],
    };
  }

  private buildStatePayload(
    room: InternalRoom,
    participant: InternalParticipant,
  ): RoomStatePayload {
    return {
      room: this.buildPublicRoomState(room),
      myParticipantId: participant.id,
      myVote: participant.role === 'player' ? participant.vote : null,
    };
  }

  private calculateStats(room: InternalRoom): RoomStats {
    const numericVotes: number[] = [];

    for (const participant of room.participants.values()) {
      if (
        participant.role === 'player' &&
        participant.vote !== null &&
        NUMERIC_CARD_VALUES.has(participant.vote)
      ) {
        numericVotes.push(Number(participant.vote));
      }
    }

    if (numericVotes.length === 0) {
      return {
        average: null,
        min: null,
        max: null,
        isConsensus: false,
        numericVoteCount: 0,
      };
    }

    const sum = numericVotes.reduce((acc, value) => acc + value, 0);
    const min = Math.min(...numericVotes);
    const max = Math.max(...numericVotes);
    const average = Math.round((sum / numericVotes.length) * 10) / 10;

    return {
      average,
      min,
      max,
      isConsensus: numericVotes.length >= 2 && min === max,
      numericVoteCount: numericVotes.length,
    };
  }

  private generateUniqueRoomCode(): string | null {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      let code = '';
      for (let i = 0; i < LIMITS.ROOM_CODE_LENGTH; i += 1) {
        code += ROOM_CODE_ALPHABET[crypto.randomInt(ROOM_CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) {
        return code;
      }
    }
    return null;
  }
}
