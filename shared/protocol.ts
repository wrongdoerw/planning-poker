/**
 * Shared protocol definitions, constants, and Socket.IO event contracts
 * used by both server and client.
 */

export const CARD_DECK = ['0', '1', '2', '3', '5', '8', '13', '21', '?', '☕'] as const;

export type CardValue = (typeof CARD_DECK)[number];

export const NUMERIC_CARD_VALUES: ReadonlySet<string> = new Set([
  '0',
  '1',
  '2',
  '3',
  '5',
  '8',
  '13',
  '21',
]);

export type RoomStatus = 'voting' | 'revealed';

export type UserRole = 'player' | 'spectator';

export const LIMITS = {
  NICKNAME_MIN: 2,
  NICKNAME_MAX: 20,
  TASK_TITLE_MAX: 120,
  ROOM_CODE_LENGTH: 6,
  MAX_PARTICIPANTS_PER_ROOM: 20,
  MAX_ACTIVE_ROOMS: 500,
  DISCONNECT_GRACE_MS: 10_000,
  EMPTY_ROOM_TTL_MS: 5 * 60 * 1_000,
  SOCKET_EVENTS_MAX: 10,
  SOCKET_EVENTS_WINDOW_MS: 2_000,
  ROOM_CREATES_MAX: 3,
  ROOM_CREATES_WINDOW_MS: 60_000,
  MAX_ROUND_HISTORY: 50,
} as const;

export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'MAX_ROOMS_REACHED'
  | 'FORBIDDEN'
  | 'SPECTATOR_CANNOT_VOTE'
  | 'RATE_LIMITED'
  | 'INVALID_STATE'
  | 'INTERNAL_ERROR';

export interface ApiError {
  code: ErrorCode;
  message: string;
}

export type ActionResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; error: ApiError };

export interface PublicParticipant {
  /**
   * Public participant identifier (distinct from the client's private sessionId
   * so other clients can never hijack a session by inspecting WS traffic).
   */
  id: string;
  nickname: string;
  role: UserRole;
  isHost: boolean;
  isOnline: boolean;
  isBot?: boolean;
  hasVoted: boolean;
  /**
   * SECURITY INVARIANT:
   * Must ALWAYS be null while room.status === 'voting'.
   * Populated with the actual vote ONLY when room.status === 'revealed'.
   */
  vote: CardValue | null;
}

export interface RoomStats {
  average: number | null;
  min: number | null;
  max: number | null;
  isConsensus: boolean;
  numericVoteCount: number;
}

export interface RoundHistoryVote {
  nickname: string;
  vote: CardValue;
}

export interface RoundHistoryEntry {
  roundNumber: number;
  taskTitle: string;
  average: number | null;
  min: number | null;
  max: number | null;
  isConsensus: boolean;
  revealedAt: string;
  votes: RoundHistoryVote[];
}

export interface PublicRoomState {
  code: string;
  status: RoomStatus;
  roundNumber: number;
  taskTitle: string;
  autoReveal: boolean;
  keepTaskOnReset: boolean;
  /** Public participant ID of the current host. */
  hostId: string;
  participants: PublicParticipant[];
  /** Populated ONLY when status === 'revealed'. */
  stats: RoomStats | null;
  /** Frozen snapshots of completed rounds (capped at LIMITS.MAX_ROUND_HISTORY). */
  roundHistory: RoundHistoryEntry[];
}

/**
 * Tailored payload sent to a specific participant so they can see
 * their own selected vote during 'voting' without exposing anyone else's vote.
 */
export interface RoomStatePayload {
  room: PublicRoomState;
  myParticipantId: string;
  myVote: CardValue | null;
}

export interface HealthPongPayload {
  status: 'ok';
  serverTime: string;
  socketId: string;
  uptimeSeconds: number;
}

export interface RoomNotification {
  type: 'host_transferred' | 'info';
  message: string;
}

export interface CreateRoomInput {
  sessionId: string;
  nickname: string;
  role?: UserRole;
}

export interface JoinRoomInput {
  roomCode: string;
  sessionId: string;
  nickname: string;
  role?: UserRole;
}

export interface VoteInput {
  roomCode: string;
  sessionId: string;
  card: CardValue | null;
}

export interface RoomActionInput {
  roomCode: string;
  sessionId: string;
}

export interface UpdateTaskInput {
  roomCode: string;
  sessionId: string;
  taskTitle: string;
}

export interface ToggleRoleInput {
  roomCode: string;
  sessionId: string;
  role: UserRole;
}

export interface ToggleAutoRevealInput {
  roomCode: string;
  sessionId: string;
  enabled: boolean;
}

export interface ToggleBotsInput {
  roomCode: string;
  sessionId: string;
  enabled: boolean;
}

export interface ToggleKeepTaskInput {
  roomCode: string;
  sessionId: string;
  enabled: boolean;
}

export interface ClientToServerEvents {
  'health:ping': (callback: (res: ActionResult<HealthPongPayload>) => void) => void;
  'room:create': (
    payload: CreateRoomInput,
    callback: (res: ActionResult<RoomStatePayload>) => void,
  ) => void;
  'room:join': (
    payload: JoinRoomInput,
    callback: (res: ActionResult<RoomStatePayload>) => void,
  ) => void;
  'room:leave': (
    payload: RoomActionInput,
    callback: (res: ActionResult) => void,
  ) => void;
  'room:vote': (
    payload: VoteInput,
    callback: (res: ActionResult) => void,
  ) => void;
  'room:reveal': (
    payload: RoomActionInput,
    callback: (res: ActionResult) => void,
  ) => void;
  'room:reset': (
    payload: RoomActionInput,
    callback: (res: ActionResult) => void,
  ) => void;
  'room:update_task': (
    payload: UpdateTaskInput,
    callback: (res: ActionResult) => void,
  ) => void;
  'room:toggle_role': (
    payload: ToggleRoleInput,
    callback: (res: ActionResult) => void,
  ) => void;
  'room:toggle_auto_reveal': (
    payload: ToggleAutoRevealInput,
    callback: (res: ActionResult) => void,
  ) => void;
  'room:toggle_bots': (
    payload: ToggleBotsInput,
    callback: (res: ActionResult) => void,
  ) => void;
  'room:toggle_keep_task': (
    payload: ToggleKeepTaskInput,
    callback: (res: ActionResult) => void,
  ) => void;
}

export interface ServerToClientEvents {
  'room:state': (payload: RoomStatePayload) => void;
  'room:notification': (payload: RoomNotification) => void;
  'room:error': (error: ApiError) => void;
}
