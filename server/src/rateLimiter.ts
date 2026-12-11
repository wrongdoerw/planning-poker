import { LIMITS } from '../../shared/protocol';

interface SlidingWindowConfig {
  maxRequests: number;
  windowMs: number;
}

class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly maxRequests: number;
  private readonly windowMs: number;

  constructor(config: SlidingWindowConfig) {
    this.maxRequests = config.maxRequests;
    this.windowMs = config.windowMs;
  }

  /**
   * Checks whether the key is within limits without recording a hit.
   */
  canConsume(key: string, now = Date.now()): boolean {
    const recent = this.getRecentTimestamps(key, now);
    return recent.length < this.maxRequests;
  }

  /**
   * Attempts to record one event for the given key.
   * Returns true if allowed, false if rate-limited.
   */
  consume(key: string, now = Date.now()): boolean {
    const recent = this.getRecentTimestamps(key, now);
    if (recent.length >= this.maxRequests) {
      this.hits.set(key, recent);
      return false;
    }

    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }

  delete(key: string): void {
    this.hits.delete(key);
  }

  prune(now = Date.now()): void {
    const cutoff = now - this.windowMs;
    for (const [key, timestamps] of this.hits.entries()) {
      const active = timestamps.filter((t) => t > cutoff);
      if (active.length === 0) {
        this.hits.delete(key);
      } else {
        this.hits.set(key, active);
      }
    }
  }

  private getRecentTimestamps(key: string, now: number): number[] {
    const cutoff = now - this.windowMs;
    const existing = this.hits.get(key);
    if (!existing) {
      return [];
    }
    const recent = existing.filter((t) => t > cutoff);
    if (recent.length === 0) {
      this.hits.delete(key);
    }
    return recent;
  }
}

export interface RateLimiterOptions {
  maxEventsPerWindow?: number;
  eventWindowMs?: number;
  maxRoomCreatesPerWindow?: number;
  roomCreateWindowMs?: number;
  pruneIntervalMs?: number;
}

/**
 * Lightweight in-memory rate limiter for Socket.IO events and room creation.
 */
export class SocketRateLimiter {
  private readonly eventLimiter: SlidingWindowLimiter;
  private readonly roomCreateSocketLimiter: SlidingWindowLimiter;
  private readonly roomCreateIpLimiter: SlidingWindowLimiter;
  private readonly pruneTimer: NodeJS.Timeout;

  constructor(options: RateLimiterOptions = {}) {
    this.eventLimiter = new SlidingWindowLimiter({
      maxRequests: options.maxEventsPerWindow ?? LIMITS.SOCKET_EVENTS_MAX,
      windowMs: options.eventWindowMs ?? LIMITS.SOCKET_EVENTS_WINDOW_MS,
    });

    const createConfig: SlidingWindowConfig = {
      maxRequests: options.maxRoomCreatesPerWindow ?? LIMITS.ROOM_CREATES_MAX,
      windowMs: options.roomCreateWindowMs ?? LIMITS.ROOM_CREATES_WINDOW_MS,
    };

    this.roomCreateSocketLimiter = new SlidingWindowLimiter(createConfig);
    this.roomCreateIpLimiter = new SlidingWindowLimiter(createConfig);

    const pruneInterval = options.pruneIntervalMs ?? 60_000;
    this.pruneTimer = setInterval(() => {
      this.prune();
    }, pruneInterval);
    this.pruneTimer.unref();
  }

  allowEvent(socketId: string, now = Date.now()): boolean {
    return this.eventLimiter.consume(socketId, now);
  }

  allowRoomCreate(socketId: string, clientIp: string, now = Date.now()): boolean {
    const normalizedIp = clientIp || 'unknown';
    // Check both before mutating so a rejected request doesn't unfairly burn one bucket.
    const socketOk = this.roomCreateSocketLimiter.canConsume(socketId, now);
    const ipOk = this.roomCreateIpLimiter.canConsume(normalizedIp, now);

    if (!socketOk || !ipOk) {
      return false;
    }

    this.roomCreateSocketLimiter.consume(socketId, now);
    this.roomCreateIpLimiter.consume(normalizedIp, now);
    return true;
  }

  releaseSocket(socketId: string): void {
    this.eventLimiter.delete(socketId);
    this.roomCreateSocketLimiter.delete(socketId);
  }

  prune(now = Date.now()): void {
    this.eventLimiter.prune(now);
    this.roomCreateSocketLimiter.prune(now);
    this.roomCreateIpLimiter.prune(now);
  }

  destroy(): void {
    clearInterval(this.pruneTimer);
  }
}
