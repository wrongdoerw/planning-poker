import type { Server, Socket } from 'socket.io';
import type {
  ActionResult,
  ApiError,
  ClientToServerEvents,
  ServerToClientEvents,
} from '../../shared/protocol';
import type { HostTransferEvent, RoomManager } from './roomManager';
import type { SocketRateLimiter } from './rateLimiter';
import {
  createRoomSchema,
  joinRoomSchema,
  roomActionSchema,
  toggleAutoRevealSchema,
  toggleBotsSchema,
  toggleKeepTaskSchema,
  toggleRoleSchema,
  updateTaskSchema,
  validatePayload,
  voteSchema,
} from './validation';

type TypedIO = Server<ClientToServerEvents, ServerToClientEvents>;
type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

const KNOWN_CLIENT_EVENTS = new Set<string>([
  'health:ping',
  'room:create',
  'room:join',
  'room:leave',
  'room:vote',
  'room:reveal',
  'room:reset',
  'room:update_task',
  'room:toggle_role',
  'room:toggle_auto_reveal',
  'room:toggle_bots',
  'room:toggle_keep_task',
]);

const RATE_LIMIT_EVENT_ERROR: ApiError = {
  code: 'RATE_LIMITED',
  message: 'Слишком много запросов. Подождите пару секунд.',
};

const RATE_LIMIT_CREATE_ERROR: ApiError = {
  code: 'RATE_LIMITED',
  message: 'Слишком частые попытки создания комнат. Попробуйте через минуту.',
};

function respond<T>(
  socket: TypedSocket,
  callback: unknown,
  result: ActionResult<T>,
): void {
  if (typeof callback === 'function') {
    (callback as (res: ActionResult<T>) => void)(result);
  } else if (!result.ok) {
    socket.emit('room:error', result.error);
  }
}

function resolveClientIp(socket: TypedSocket, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = socket.handshake.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
      const firstIp = forwarded.split(',')[0]?.trim();
      if (firstIp) {
        return firstIp;
      }
    }
  }
  return socket.handshake.address || 'unknown';
}

export interface SocketHandlerHelpers {
  broadcastRoomState: (roomCode: string) => void;
  notifyHostTransfer: (event: HostTransferEvent) => void;
}

export function createSocketBroadcaster(
  io: TypedIO,
  roomManager: RoomManager,
): SocketHandlerHelpers {
  const broadcastRoomState = (roomCode: string): void => {
    const targets = roomManager.getBroadcastPayloads(roomCode);
    for (const target of targets) {
      io.to(target.socketId).emit('room:state', target.payload);
    }
  };

  const notifyHostTransfer = (event: HostTransferEvent): void => {
    const socketIds = roomManager.getOnlineSocketIds(event.roomCode);
    for (const socketId of socketIds) {
      io.to(socketId).emit('room:notification', {
        type: 'host_transferred',
        message: `Новый хост комнаты: ${event.newHostNickname}`,
      });
    }
  };

  return { broadcastRoomState, notifyHostTransfer };
}

export function registerSocketHandlers(
  io: TypedIO,
  roomManager: RoomManager,
  rateLimiter: SocketRateLimiter,
  broadcaster: SocketHandlerHelpers,
  options: { trustProxy?: boolean; logConnections?: boolean } = {},
): void {
  const trustProxy = options.trustProxy ?? false;
  const logConnections = options.logConnections ?? true;

  io.on('connection', (socket) => {
    if (logConnections) {
      console.log(`[socket] connected: ${socket.id}`);
    }

    // Protect against flooding arbitrary unknown event names.
    socket.use((packet, next) => {
      const eventName = packet[0];
      if (typeof eventName !== 'string' || !KNOWN_CLIENT_EVENTS.has(eventName)) {
        if (!rateLimiter.allowEvent(socket.id)) {
          socket.emit('room:error', RATE_LIMIT_EVENT_ERROR);
          socket.disconnect(true);
          return;
        }
        return;
      }
      next();
    });

    const checkEventRate = (callback: unknown): boolean => {
      if (!rateLimiter.allowEvent(socket.id)) {
        respond(socket, callback, { ok: false, error: RATE_LIMIT_EVENT_ERROR });
        return false;
      }
      return true;
    };

    socket.on('health:ping', (callback) => {
      if (!checkEventRate(callback)) {
        return;
      }
      respond(socket, callback, {
        ok: true,
        data: {
          status: 'ok',
          serverTime: new Date().toISOString(),
          socketId: socket.id,
          uptimeSeconds: Math.floor(process.uptime()),
        },
      });
    });

    socket.on('room:create', (rawPayload, callback) => {
      if (!checkEventRate(callback)) {
        return;
      }

      const validation = validatePayload(createRoomSchema, rawPayload);
      if (!validation.ok) {
        respond(socket, callback, validation);
        return;
      }

      const clientIp = resolveClientIp(socket, trustProxy);
      if (!rateLimiter.allowRoomCreate(socket.id, clientIp)) {
        respond(socket, callback, { ok: false, error: RATE_LIMIT_CREATE_ERROR });
        return;
      }

      const result = roomManager.createRoom(socket.id, validation.data);
      respond(socket, callback, result);
      if (result.ok) {
        broadcaster.broadcastRoomState(result.data.room.code);
      }
    });

    socket.on('room:join', (rawPayload, callback) => {
      if (!checkEventRate(callback)) {
        return;
      }

      const validation = validatePayload(joinRoomSchema, rawPayload);
      if (!validation.ok) {
        respond(socket, callback, validation);
        return;
      }

      const result = roomManager.joinRoom(socket.id, validation.data);
      respond(socket, callback, result);
      if (result.ok) {
        broadcaster.broadcastRoomState(result.data.room.code);
      }
    });

    socket.on('room:leave', (rawPayload, callback) => {
      if (!checkEventRate(callback)) {
        return;
      }

      const validation = validatePayload(roomActionSchema, rawPayload);
      if (!validation.ok) {
        respond(socket, callback, validation);
        return;
      }

      const result = roomManager.leaveRoom(socket.id, validation.data);
      if (!result.ok) {
        respond(socket, callback, result);
        return;
      }

      respond(socket, callback, { ok: true, data: undefined });
      if (result.data.hostTransfer) {
        broadcaster.notifyHostTransfer(result.data.hostTransfer);
      }
      if (result.data.changed) {
        broadcaster.broadcastRoomState(validation.data.roomCode);
      }
    });

    socket.on('room:vote', (rawPayload, callback) => {
      if (!checkEventRate(callback)) {
        return;
      }

      const validation = validatePayload(voteSchema, rawPayload);
      if (!validation.ok) {
        respond(socket, callback, validation);
        return;
      }

      const result = roomManager.submitVote(socket.id, validation.data);
      if (!result.ok) {
        respond(socket, callback, result);
        return;
      }

      respond(socket, callback, { ok: true, data: undefined });
      if (result.data.changed) {
        broadcaster.broadcastRoomState(validation.data.roomCode);
      }
    });

    socket.on('room:reveal', (rawPayload, callback) => {
      if (!checkEventRate(callback)) {
        return;
      }

      const validation = validatePayload(roomActionSchema, rawPayload);
      if (!validation.ok) {
        respond(socket, callback, validation);
        return;
      }

      const result = roomManager.revealCards(socket.id, validation.data);
      if (!result.ok) {
        respond(socket, callback, result);
        return;
      }

      respond(socket, callback, { ok: true, data: undefined });
      if (result.data.changed) {
        broadcaster.broadcastRoomState(validation.data.roomCode);
      }
    });

    socket.on('room:reset', (rawPayload, callback) => {
      if (!checkEventRate(callback)) {
        return;
      }

      const validation = validatePayload(roomActionSchema, rawPayload);
      if (!validation.ok) {
        respond(socket, callback, validation);
        return;
      }

      const result = roomManager.resetRound(socket.id, validation.data);
      if (!result.ok) {
        respond(socket, callback, result);
        return;
      }

      respond(socket, callback, { ok: true, data: undefined });
      if (result.data.changed) {
        broadcaster.broadcastRoomState(validation.data.roomCode);
      }
    });

    socket.on('room:update_task', (rawPayload, callback) => {
      if (!checkEventRate(callback)) {
        return;
      }

      const validation = validatePayload(updateTaskSchema, rawPayload);
      if (!validation.ok) {
        respond(socket, callback, validation);
        return;
      }

      const result = roomManager.updateTask(socket.id, validation.data);
      if (!result.ok) {
        respond(socket, callback, result);
        return;
      }

      respond(socket, callback, { ok: true, data: undefined });
      if (result.data.changed) {
        broadcaster.broadcastRoomState(validation.data.roomCode);
      }
    });

    socket.on('room:toggle_role', (rawPayload, callback) => {
      if (!checkEventRate(callback)) {
        return;
      }

      const validation = validatePayload(toggleRoleSchema, rawPayload);
      if (!validation.ok) {
        respond(socket, callback, validation);
        return;
      }

      const result = roomManager.toggleRole(socket.id, validation.data);
      if (!result.ok) {
        respond(socket, callback, result);
        return;
      }

      respond(socket, callback, { ok: true, data: undefined });
      if (result.data.changed) {
        broadcaster.broadcastRoomState(validation.data.roomCode);
      }
    });

    socket.on('room:toggle_auto_reveal', (rawPayload, callback) => {
      if (!checkEventRate(callback)) {
        return;
      }

      const validation = validatePayload(toggleAutoRevealSchema, rawPayload);
      if (!validation.ok) {
        respond(socket, callback, validation);
        return;
      }

      const result = roomManager.toggleAutoReveal(socket.id, validation.data);
      if (!result.ok) {
        respond(socket, callback, result);
        return;
      }

      respond(socket, callback, { ok: true, data: undefined });
      if (result.data.changed) {
        broadcaster.broadcastRoomState(validation.data.roomCode);
      }
    });

    socket.on('room:toggle_bots', (rawPayload, callback) => {
      if (!checkEventRate(callback)) {
        return;
      }

      const validation = validatePayload(toggleBotsSchema, rawPayload);
      if (!validation.ok) {
        respond(socket, callback, validation);
        return;
      }

      const result = roomManager.toggleBots(socket.id, validation.data);
      if (!result.ok) {
        respond(socket, callback, result);
        return;
      }

      respond(socket, callback, { ok: true, data: undefined });
      if (result.data.changed) {
        broadcaster.broadcastRoomState(validation.data.roomCode);
      }
    });

    socket.on('room:toggle_keep_task', (rawPayload, callback) => {
      if (!checkEventRate(callback)) {
        return;
      }

      const validation = validatePayload(toggleKeepTaskSchema, rawPayload);
      if (!validation.ok) {
        respond(socket, callback, validation);
        return;
      }

      const result = roomManager.toggleKeepTask(socket.id, validation.data);
      if (!result.ok) {
        respond(socket, callback, result);
        return;
      }

      respond(socket, callback, { ok: true, data: undefined });
      if (result.data.changed) {
        broadcaster.broadcastRoomState(validation.data.roomCode);
      }
    });

    socket.on('disconnect', (reason) => {
      if (logConnections) {
        console.log(`[socket] disconnected: ${socket.id} (${reason})`);
      }

      rateLimiter.releaseSocket(socket.id);
      const affectedRoomCode = roomManager.handleDisconnect(socket.id);
      if (affectedRoomCode) {
        broadcaster.broadcastRoomState(affectedRoomCode);
      }
    });
  });
}
