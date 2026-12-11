import { io, type Socket } from 'socket.io-client';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from '../../../shared/protocol';

export type TypedSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/**
 * Connects to the same origin by default.
 * In development, Vite proxies /socket.io to the Express server on port 3001.
 * In production, Express serves both the static client and Socket.IO on one port.
 */
export const socket: TypedSocket = io({
  autoConnect: true,
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
});
