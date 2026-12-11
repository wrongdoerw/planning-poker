import fs from 'fs';
import http from 'http';
import path from 'path';
import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import {
  CARD_DECK,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '../../shared/protocol';
import { RoomManager, type RoomManagerOptions } from './roomManager';
import { SocketRateLimiter, type RateLimiterOptions } from './rateLimiter';
import {
  createSocketBroadcaster,
  registerSocketHandlers,
} from './socketHandlers';

export interface AppServerOptions {
  /** Comma-separated list of explicitly allowed origins, or '*' for tests. */
  clientOrigin?: string;
  trustProxy?: boolean;
  logConnections?: boolean;
  /** Override static client build directory; set false to disable static serving. */
  clientDistDir?: string | false;
  roomManager?: Omit<RoomManagerOptions, 'events'>;
  rateLimiter?: RateLimiterOptions;
}

export interface AppServerInstance {
  app: Express;
  httpServer: http.Server;
  io: Server<ClientToServerEvents, ServerToClientEvents>;
  roomManager: RoomManager;
  rateLimiter: SocketRateLimiter;
  clientDistDir: string | null;
  close: () => Promise<void>;
}

const MAX_SOCKET_BUFFER_BYTES = 16 * 1024;

function parseAllowedOrigins(rawOrigin?: string): { allowAll: boolean; list: Set<string> } {
  const list = new Set<string>();
  const source = rawOrigin ?? process.env.CLIENT_ORIGIN;

  if (source === '*') {
    return { allowAll: true, list };
  }

  if (source) {
    for (const entry of source.split(',')) {
      const trimmed = entry.trim();
      if (trimmed.length > 0) {
        list.add(trimmed);
      }
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    list.add('http://localhost:5173');
    list.add('http://127.0.0.1:5173');
  }

  return { allowAll: false, list };
}

function isOriginAllowed(
  origin: string | undefined,
  hostHeader: string | undefined,
  allowed: { allowAll: boolean; list: Set<string> },
): boolean {
  // Non-browser clients / same-origin navigations without Origin header
  if (!origin) {
    return true;
  }

  if (allowed.allowAll || allowed.list.has(origin)) {
    return true;
  }

  // Always allow same-origin requests (single-server production on Render/Railway)
  if (hostHeader) {
    try {
      const parsed = new URL(origin);
      if (parsed.host === hostHeader) {
        return true;
      }
    } catch {
      return false;
    }
  }

  return false;
}

function resolveClientDistDir(override?: string | false): string | null {
  if (override === false) {
    return null;
  }

  const candidates = [
    override,
    process.env.CLIENT_DIST_DIR,
    // Compiled dist path: server/dist/server/src -> client/dist
    path.resolve(__dirname, '../../../../client/dist'),
    // Source tsx path: server/src -> client/dist
    path.resolve(__dirname, '../../client/dist'),
    path.resolve(process.cwd(), 'client/dist'),
    path.resolve(process.cwd(), '../client/dist'),
  ].filter((candidate): candidate is string => Boolean(candidate));

  for (const dir of candidates) {
    const indexPath = path.join(dir, 'index.html');
    if (fs.existsSync(indexPath)) {
      return dir;
    }
  }

  return null;
}

function detectTrustProxy(explicit?: boolean): boolean {
  if (typeof explicit === 'boolean') {
    return explicit;
  }
  if (process.env.TRUST_PROXY === 'true') {
    return true;
  }
  if (process.env.TRUST_PROXY === 'false') {
    return false;
  }
  // Automatically trust reverse proxy on Render or Railway
  return Boolean(process.env.RENDER || process.env.RAILWAY_ENVIRONMENT);
}

export function createAppServer(options: AppServerOptions = {}): AppServerInstance {
  const allowedOrigins = parseAllowedOrigins(options.clientOrigin);
  const trustProxy = detectTrustProxy(options.trustProxy);
  const clientDistDir = resolveClientDistDir(options.clientDistDir);

  const app = express();
  app.disable('x-powered-by');
  if (trustProxy) {
    app.set('trust proxy', 1);
  }

  // Lightweight security headers (prevents MIME sniffing, clickjacking, and invite URL referrer leaks)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  app.use(
    cors((req, callback) => {
      const origin = req.headers.origin;
      const host = req.headers.host;
      if (isOriginAllowed(origin, host, allowedOrigins)) {
        callback(null, { origin: true });
      } else {
        callback(null, { origin: false });
      }
    }),
  );

  // Guard against malformed percent-encoded URLs (e.g. /room/%E0%A4%A) before static/route handlers
  app.use((req, res, next) => {
    try {
      decodeURIComponent(req.path);
    } catch {
      if (req.path.startsWith('/api/')) {
        res.status(400).json({ error: 'Malformed URI' });
        return;
      }
      if (req.method === 'GET') {
        res.redirect(302, '/');
        return;
      }
      res.status(400).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '16kb' }));

  const httpServer = http.createServer(app);
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    maxHttpBufferSize: MAX_SOCKET_BUFFER_BYTES,
    cors: {
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.allowAll || allowedOrigins.list.has(origin)) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      methods: ['GET', 'POST'],
    },
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      const host = req.headers.host;
      if (isOriginAllowed(origin, host, allowedOrigins)) {
        callback(null, true);
      } else {
        callback('Origin not allowed', false);
      }
    },
  });

  // Late-bound broadcaster reference so RoomManager async timers (grace expiry, etc.)
  // can push state updates and host transfer notifications through Socket.IO.
  let broadcaster: ReturnType<typeof createSocketBroadcaster> | null = null;

  const roomManager = new RoomManager({
    ...options.roomManager,
    events: {
      onRoomUpdated: (roomCode) => {
        broadcaster?.broadcastRoomState(roomCode);
      },
      onHostTransferred: (event) => {
        broadcaster?.notifyHostTransfer(event);
      },
    },
  });

  const rateLimiter = new SocketRateLimiter(options.rateLimiter);
  broadcaster = createSocketBroadcaster(io, roomManager);

  registerSocketHandlers(io, roomManager, rateLimiter, broadcaster, {
    trustProxy,
    logConnections: options.logConnections ?? true,
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      activeConnections: io.engine.clientsCount,
      activeRooms: roomManager.getRoomCount(),
      deckSize: CARD_DECK.length,
    });
  });

  // Unknown API routes return JSON 404 rather than SPA HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Single-server production mode: serve compiled client/dist + SPA fallback for /room/:code
  if (clientDistDir) {
    const indexHtmlPath = path.join(clientDistDir, 'index.html');
    app.use(
      express.static(clientDistDir, {
        index: false,
        maxAge: '7d',
        setHeaders: (res, filePath) => {
          // Never cache index.html aggressively so new builds take effect immediately
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );

    app.use((req, res, next) => {
      if (
        req.method !== 'GET' ||
        req.path.startsWith('/api/') ||
        req.path.startsWith('/socket.io/')
      ) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexHtmlPath);
    });
  }

  // Fallback error handler: never leak raw Express stack traces on URIError / bad JSON
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof URIError) {
      if (req.path.startsWith('/api/')) {
        res.status(400).json({ error: 'Malformed URI' });
      } else if (req.method === 'GET') {
        res.redirect(302, '/');
      } else {
        res.status(400).end();
      }
      return;
    }

    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Invalid JSON payload' });
      return;
    }

    res.status(500).json({ error: 'Internal server error' });
  });

  const close = async (): Promise<void> => {
    roomManager.destroy();
    rateLimiter.destroy();
    await new Promise<void>((resolve) => {
      io.close(() => {
        if (httpServer.listening) {
          httpServer.close(() => resolve());
        } else {
          resolve();
        }
      });
    });
  };

  return { app, httpServer, io, roomManager, rateLimiter, clientDistDir, close };
}
