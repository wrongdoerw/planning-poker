import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import type { AddressInfo } from 'net';
import { io as createClient, type Socket } from 'socket.io-client';
import type {
  ActionResult,
  ClientToServerEvents,
  RoomNotification,
  RoomStatePayload,
  ServerToClientEvents,
} from '../../shared/protocol';
import { RoomManager } from '../src/roomManager';
import { createAppServer, type AppServerOptions } from '../src/app';

type TestClient = Socket<ServerToClientEvents, ClientToServerEvents>;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function startTestServer(options: AppServerOptions = {}) {
  const instance = createAppServer({
    logConnections: false,
    clientOrigin: '*',
    ...options,
  });

  await new Promise<void>((resolve) => {
    instance.httpServer.listen(0, '127.0.0.1', () => resolve());
  });

  const address = instance.httpServer.address() as AddressInfo;
  const url = `http://127.0.0.1:${address.port}`;

  return { ...instance, url };
}

async function connectClient(url: string): Promise<TestClient> {
  const client: TestClient = createClient(url, {
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
  });

  await new Promise<void>((resolve, reject) => {
    client.once('connect', () => resolve());
    client.once('connect_error', (err) => reject(err));
  });

  return client;
}

function emitRaw<T = unknown>(
  client: TestClient,
  event: string,
  payload: unknown,
): Promise<ActionResult<T>> {
  return new Promise((resolve) => {
    (client as unknown as { emit: (...args: unknown[]) => void }).emit(
      event,
      payload,
      (res: ActionResult<T>) => resolve(res),
    );
  });
}

function waitForEvent<T>(
  client: TestClient,
  event: keyof ServerToClientEvents,
  predicate: (payload: T) => boolean = () => true,
  timeoutMs = 2000,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`Timed out waiting for event "${String(event)}"`));
    }, timeoutMs);

    const handler = (payload: T) => {
      if (predicate(payload)) {
        cleanup();
        resolve(payload);
      }
    };

    const cleanup = () => {
      clearTimeout(timer);
      client.off(event, handler as never);
    };

    client.on(event, handler as never);
  });
}

describe('RoomManager unit invariants', () => {
  it('enforces grace-period reconnect, automatic host transfer, and empty room GC', async () => {
    const hostTransfers: string[] = [];
    const deletedRooms: string[] = [];

    const manager = new RoomManager({
      disconnectGraceMs: 80,
      emptyRoomTtlMs: 90,
      events: {
        onHostTransferred: (ev) => hostTransfers.push(ev.newHostNickname),
        onRoomDeleted: (code) => deletedRooms.push(code),
      },
    });

    try {
      const hostSession = crypto.randomUUID();
      const player2Session = crypto.randomUUID();

      const created = manager.createRoom('sock-host-1', {
        sessionId: hostSession,
        nickname: 'Алексей',
        role: 'player',
      });
      assert.equal(created.ok, true);
      if (!created.ok) return;
      const roomCode = created.data.room.code;

      const joined = manager.joinRoom('sock-p2-1', {
        roomCode,
        sessionId: player2Session,
        nickname: 'Мария',
        role: 'player',
      });
      assert.equal(joined.ok, true);

      // Host votes and disconnects briefly -> reconnects within grace period
      const voteRes = manager.submitVote('sock-host-1', {
        roomCode,
        sessionId: hostSession,
        card: '8',
      });
      assert.equal(voteRes.ok, true);

      manager.handleDisconnect('sock-host-1');
      await delay(30);

      // Reconnect before 80ms grace period expires
      const reconnected = manager.joinRoom('sock-host-2', {
        roomCode,
        sessionId: hostSession,
        nickname: 'Алексей',
      });
      assert.equal(reconnected.ok, true);
      if (!reconnected.ok) return;
      assert.equal(reconnected.data.myVote, '8');
      assert.equal(reconnected.data.room.hostId, reconnected.data.myParticipantId);

      // Wait past original grace window to prove timer was cancelled
      await delay(90);
      assert.equal(hostTransfers.length, 0);

      // Now host disconnects permanently -> host transfers to Мария after grace period
      manager.handleDisconnect('sock-host-2');
      await delay(120);

      assert.deepEqual(hostTransfers, ['Мария']);
      const afterTransfer = manager.getPublicRoomState(roomCode);
      assert.ok(afterTransfer);
      assert.equal(afterTransfer.participants.length, 1);
      assert.equal(afterTransfer.participants[0]?.nickname, 'Мария');
      assert.equal(afterTransfer.participants[0]?.isHost, true);

      // Last user leaves -> room stays temporarily, then gets garbage collected
      manager.leaveRoom('sock-p2-1', { roomCode, sessionId: player2Session });
      assert.equal(manager.hasRoom(roomCode), true);

      await delay(130);
      assert.equal(manager.hasRoom(roomCode), false);
      assert.deepEqual(deletedRooms, [roomCode]);
    } finally {
      manager.destroy();
    }
  });

  it('allows duplicate nicknames and enforces participant/room caps while allowing reconnects', () => {
    const manager = new RoomManager({ maxRooms: 2, maxParticipantsPerRoom: 2 });
    try {
      const s1 = crypto.randomUUID();
      const s2 = crypto.randomUUID();
      const s3 = crypto.randomUUID();

      const r1 = manager.createRoom('s1', {
        sessionId: s1,
        nickname: 'Иван',
        role: 'player',
      });
      assert.equal(r1.ok, true);
      if (!r1.ok) return;
      const code1 = r1.data.room.code;

      const joinDup = manager.joinRoom('s2', {
        roomCode: code1,
        sessionId: s2,
        nickname: 'Иван',
        role: 'player',
      });
      assert.equal(joinDup.ok, true);
      if (!joinDup.ok) return;
      assert.notEqual(joinDup.data.myParticipantId, r1.data.myParticipantId);

      // Third new participant exceeds cap (2)
      const joinFull = manager.joinRoom('s3', {
        roomCode: code1,
        sessionId: s3,
        nickname: 'Олег',
        role: 'player',
      });
      assert.equal(joinFull.ok, false);
      if (!joinFull.ok) {
        assert.equal(joinFull.error.code, 'ROOM_FULL');
      }

      // Existing participant s2 can still reconnect even when room is at capacity
      const reconnectAtCap = manager.joinRoom('s2-new', {
        roomCode: code1,
        sessionId: s2,
        nickname: 'Иван',
      });
      assert.equal(reconnectAtCap.ok, true);

      // Room cap (max 2 rooms)
      const r2 = manager.createRoom('s4', {
        sessionId: crypto.randomUUID(),
        nickname: 'Анна',
        role: 'player',
      });
      assert.equal(r2.ok, true);

      const r3 = manager.createRoom('s5', {
        sessionId: crypto.randomUUID(),
        nickname: 'Дима',
        role: 'player',
      });
      assert.equal(r3.ok, false);
      if (!r3.ok) {
        assert.equal(r3.error.code, 'MAX_ROOMS_REACHED');
      }
    } finally {
      manager.destroy();
    }
  });

  it('computes stats properly, detects consensus, and makes reveal/reset idempotent', () => {
    const manager = new RoomManager();
    try {
      const sHost = crypto.randomUUID();
      const sP2 = crypto.randomUUID();
      const sP3 = crypto.randomUUID();
      const sSpec = crypto.randomUUID();

      const created = manager.createRoom('sock1', {
        sessionId: sHost,
        nickname: 'Host',
        role: 'player',
      });
      assert.equal(created.ok, true);
      if (!created.ok) return;
      const roomCode = created.data.room.code;

      manager.joinRoom('sock2', { roomCode, sessionId: sP2, nickname: 'Dev2', role: 'player' });
      manager.joinRoom('sock3', { roomCode, sessionId: sP3, nickname: 'Dev3', role: 'player' });
      manager.joinRoom('sock4', { roomCode, sessionId: sSpec, nickname: 'PM', role: 'spectator' });

      // Cannot reveal before any vote
      const earlyReveal = manager.revealCards('sock1', { roomCode, sessionId: sHost });
      assert.equal(earlyReveal.ok, false);
      if (!earlyReveal.ok) assert.equal(earlyReveal.error.code, 'INVALID_STATE');

      manager.submitVote('sock1', { roomCode, sessionId: sHost, card: '5' });
      manager.submitVote('sock2', { roomCode, sessionId: sP2, card: '5' });
      manager.submitVote('sock3', { roomCode, sessionId: sP3, card: '☕' });

      const reveal1 = manager.revealCards('sock1', { roomCode, sessionId: sHost });
      assert.equal(reveal1.ok, true);
      if (reveal1.ok) assert.equal(reveal1.data.changed, true);

      // Idempotent double reveal
      const reveal2 = manager.revealCards('sock1', { roomCode, sessionId: sHost });
      assert.equal(reveal2.ok, true);
      if (reveal2.ok) assert.equal(reveal2.data.changed, false);

      const revealedState = manager.getPublicRoomState(roomCode);
      assert.ok(revealedState?.stats);
      assert.deepEqual(revealedState.stats, {
        average: 5,
        min: 5,
        max: 5,
        isConsensus: true,
        numericVoteCount: 2,
      });

      // Double reset only advances roundNumber from 1 -> 2
      const reset1 = manager.resetRound('sock1', { roomCode, sessionId: sHost });
      assert.equal(reset1.ok, true);
      if (reset1.ok) assert.equal(reset1.data.changed, true);

      const reset2 = manager.resetRound('sock1', { roomCode, sessionId: sHost });
      assert.equal(reset2.ok, true);
      if (reset2.ok) assert.equal(reset2.data.changed, false);

      const afterReset = manager.getPublicRoomState(roomCode);
      assert.equal(afterReset?.roundNumber, 2);
      assert.equal(afterReset?.status, 'voting');
      assert.equal(afterReset?.stats, null);
    } finally {
      manager.destroy();
    }
  });
});

describe('Socket.IO integration: zero vote leakage, Zod validation, authz, rate limits', () => {
  it('NEVER leaks other players votes or private sessionIds over WebSocket before reveal', async () => {
    const server = await startTestServer();
    const hostClient = await connectClient(server.url);
    const playerClient = await connectClient(server.url);
    const spectatorClient = await connectClient(server.url);

    try {
      const hostSession = crypto.randomUUID();
      const playerSession = crypto.randomUUID();
      const spectatorSession = crypto.randomUUID();

      const created = await emitRaw<RoomStatePayload>(hostClient, 'room:create', {
        sessionId: hostSession,
        nickname: '  Алиса  ',
      });
      assert.equal(created.ok, true);
      if (!created.ok) return;
      assert.equal(created.data.room.participants[0]?.nickname, 'Алиса');
      const roomCode = created.data.room.code;

      const joinedPlayer = await emitRaw<RoomStatePayload>(playerClient, 'room:join', {
        roomCode,
        sessionId: playerSession,
        nickname: 'Боб',
      });
      assert.equal(joinedPlayer.ok, true);

      const joinedSpec = await emitRaw<RoomStatePayload>(spectatorClient, 'room:join', {
        roomCode,
        sessionId: spectatorSession,
        nickname: 'Чарли',
        role: 'spectator',
      });
      assert.equal(joinedSpec.ok, true);

      // Host votes '13': inspect the exact WS payload received by Bob and Charlie
      const bobReceivesHostVote = waitForEvent<RoomStatePayload>(
        playerClient,
        'room:state',
        (p) => p.room.participants.some((u) => u.nickname === 'Алиса' && u.hasVoted),
      );
      const charlieReceivesHostVote = waitForEvent<RoomStatePayload>(
        spectatorClient,
        'room:state',
        (p) => p.room.participants.some((u) => u.nickname === 'Алиса' && u.hasVoted),
      );

      const voteAlice = await emitRaw(hostClient, 'room:vote', {
        roomCode,
        sessionId: hostSession,
        card: '13',
      });
      assert.equal(voteAlice.ok, true);

      const [bobPayload, charliePayload] = await Promise.all([
        bobReceivesHostVote,
        charlieReceivesHostVote,
      ]);

      // Assert zero leakage for Bob
      assert.equal(bobPayload.room.status, 'voting');
      assert.equal(bobPayload.room.stats, null);
      assert.equal(bobPayload.myVote, null);
      for (const participant of bobPayload.room.participants) {
        assert.equal(participant.vote, null, 'No vote value may be sent while voting');
      }
      const bobSerialized = JSON.stringify(bobPayload);
      assert.equal(bobSerialized.includes('"13"'), false, 'Other player vote leaked in WS payload');
      assert.equal(
        bobSerialized.includes(hostSession),
        false,
        'Private sessionId must never be broadcast',
      );

      // Assert zero leakage for Spectator Charlie
      assert.equal(charliePayload.myVote, null);
      assert.equal(JSON.stringify(charliePayload).includes('"13"'), false);

      // Bob votes '5'
      const bobOwnUpdate = waitForEvent<RoomStatePayload>(
        playerClient,
        'room:state',
        (p) => p.myVote === '5',
      );
      const aliceSeesBobVoted = waitForEvent<RoomStatePayload>(
        hostClient,
        'room:state',
        (p) => p.room.participants.some((u) => u.nickname === 'Боб' && u.hasVoted),
      );

      const voteBob = await emitRaw(playerClient, 'room:vote', {
        roomCode,
        sessionId: playerSession,
        card: '5',
      });
      assert.equal(voteBob.ok, true);

      const [bobAfterOwnVote, aliceAfterBobVote] = await Promise.all([
        bobOwnUpdate,
        aliceSeesBobVoted,
      ]);

      assert.equal(bobAfterOwnVote.myVote, '5');
      assert.equal(aliceAfterBobVote.myVote, '13');
      for (const participant of aliceAfterBobVote.room.participants) {
        assert.equal(participant.vote, null);
      }
      assert.equal(JSON.stringify(aliceAfterBobVote).includes('"5"'), false);

      // Host reveals -> now actual votes and stats appear for everyone
      const bobRevealed = waitForEvent<RoomStatePayload>(
        playerClient,
        'room:state',
        (p) => p.room.status === 'revealed',
      );
      const revealRes = await emitRaw(hostClient, 'room:reveal', {
        roomCode,
        sessionId: hostSession,
      });
      assert.equal(revealRes.ok, true);

      const revealedPayload = await bobRevealed;
      assert.equal(revealedPayload.room.status, 'revealed');
      assert.deepEqual(revealedPayload.room.stats, {
        average: 9,
        min: 5,
        max: 13,
        isConsensus: false,
        numericVoteCount: 2,
      });

      const alicePublic = revealedPayload.room.participants.find((u) => u.nickname === 'Алиса');
      const bobPublic = revealedPayload.room.participants.find((u) => u.nickname === 'Боб');
      const charliePublic = revealedPayload.room.participants.find((u) => u.nickname === 'Чарли');
      assert.equal(alicePublic?.vote, '13');
      assert.equal(bobPublic?.vote, '5');
      assert.equal(charliePublic?.vote, null);
    } finally {
      hostClient.disconnect();
      playerClient.disconnect();
      spectatorClient.disconnect();
      await server.close();
    }
  });

  it('rejects invalid payloads, unauthorized host actions, spectator votes, and session spoofing', async () => {
    const server = await startTestServer({
      // Generous event budget for this multi-assertion test
      rateLimiter: { maxEventsPerWindow: 50, eventWindowMs: 2000 },
    });
    const hostClient = await connectClient(server.url);
    const playerClient = await connectClient(server.url);
    const spectatorClient = await connectClient(server.url);

    try {
      const hostSession = crypto.randomUUID();
      const playerSession = crypto.randomUUID();
      const spectatorSession = crypto.randomUUID();

      // Invalid createRoom payloads
      const badPayloads: unknown[] = [
        null,
        { sessionId: hostSession, nickname: 'A' },
        { sessionId: hostSession, nickname: '     ' },
        { sessionId: hostSession, nickname: 'X'.repeat(21) },
        { sessionId: 'not-a-uuid', nickname: 'ValidName' },
        { sessionId: hostSession, nickname: 12345 },
      ];

      for (const bad of badPayloads) {
        const res = await emitRaw(hostClient, 'room:create', bad);
        assert.equal(res.ok, false);
        if (!res.ok) assert.equal(res.error.code, 'VALIDATION_ERROR');
      }

      // Create valid room
      const created = await emitRaw<RoomStatePayload>(hostClient, 'room:create', {
        sessionId: hostSession,
        nickname: 'Хост',
      });
      assert.equal(created.ok, true);
      if (!created.ok) return;
      const roomCode = created.data.room.code;

      // Invalid room codes
      for (const badCode of ['abc123', 'SHORT', 'TOO_LONG', 'AB-123']) {
        const res = await emitRaw(playerClient, 'room:join', {
          roomCode: badCode,
          sessionId: playerSession,
          nickname: 'Игрок',
        });
        assert.equal(res.ok, false);
        if (!res.ok) assert.equal(res.error.code, 'VALIDATION_ERROR');
      }

      // Valid joins
      await emitRaw(playerClient, 'room:join', {
        roomCode,
        sessionId: playerSession,
        nickname: 'Игрок',
      });
      await emitRaw(spectatorClient, 'room:join', {
        roomCode,
        sessionId: spectatorSession,
        nickname: 'Наблюдатель',
        role: 'spectator',
      });

      // Invalid vote cards
      for (const badCard of ['99', '4', 5, 'hack', '']) {
        const res = await emitRaw(playerClient, 'room:vote', {
          roomCode,
          sessionId: playerSession,
          card: badCard,
        });
        assert.equal(res.ok, false);
        if (!res.ok) assert.equal(res.error.code, 'VALIDATION_ERROR');
      }

      // Spectator cannot vote
      const specVote = await emitRaw(spectatorClient, 'room:vote', {
        roomCode,
        sessionId: spectatorSession,
        card: '5',
      });
      assert.equal(specVote.ok, false);
      if (!specVote.ok) assert.equal(specVote.error.code, 'SPECTATOR_CANNOT_VOTE');

      // Non-host cannot reveal, reset, or update task
      await emitRaw(playerClient, 'room:vote', {
        roomCode,
        sessionId: playerSession,
        card: '3',
      });

      const nonHostReveal = await emitRaw(playerClient, 'room:reveal', {
        roomCode,
        sessionId: playerSession,
      });
      assert.equal(nonHostReveal.ok, false);
      if (!nonHostReveal.ok) assert.equal(nonHostReveal.error.code, 'FORBIDDEN');

      const nonHostReset = await emitRaw(playerClient, 'room:reset', {
        roomCode,
        sessionId: playerSession,
      });
      assert.equal(nonHostReset.ok, false);
      if (!nonHostReset.ok) assert.equal(nonHostReset.error.code, 'FORBIDDEN');

      const nonHostTask = await emitRaw(playerClient, 'room:update_task', {
        roomCode,
        sessionId: playerSession,
        taskTitle: 'Подмена задачи',
      });
      assert.equal(nonHostTask.ok, false);
      if (!nonHostTask.ok) assert.equal(nonHostTask.error.code, 'FORBIDDEN');

      // Session spoofing: player socket sends hostSession -> rejected!
      const spoofedReveal = await emitRaw(playerClient, 'room:reveal', {
        roomCode,
        sessionId: hostSession,
      });
      assert.equal(spoofedReveal.ok, false);
      if (!spoofedReveal.ok) assert.equal(spoofedReveal.error.code, 'FORBIDDEN');

      // Task title length limit (> 120 chars rejected)
      const longTask = await emitRaw(hostClient, 'room:update_task', {
        roomCode,
        sessionId: hostSession,
        taskTitle: 'T'.repeat(121),
      });
      assert.equal(longTask.ok, false);
      if (!longTask.ok) assert.equal(longTask.error.code, 'VALIDATION_ERROR');

      // Host leaves explicitly -> player receives host_transferred notification
      const transferNotifPromise = waitForEvent<RoomNotification>(
        playerClient,
        'room:notification',
        (n) => n.type === 'host_transferred',
      );
      const leaveRes = await emitRaw(hostClient, 'room:leave', {
        roomCode,
        sessionId: hostSession,
      });
      assert.equal(leaveRes.ok, true);

      const notif = await transferNotifPromise;
      assert.match(notif.message, /Игрок/);
    } finally {
      hostClient.disconnect();
      playerClient.disconnect();
      spectatorClient.disconnect();
      await server.close();
    }
  });

  it('enforces per-socket event rate limit and room creation rate limit', async () => {
    const server = await startTestServer({
      rateLimiter: {
        maxEventsPerWindow: 10,
        eventWindowMs: 2000,
        maxRoomCreatesPerWindow: 3,
        roomCreateWindowMs: 60_000,
      },
    });
    const spamClient = await connectClient(server.url);
    const createClientSocket = await connectClient(server.url);

    try {
      // Burst 12 health:ping events -> first 10 pass, 11th+ hit RATE_LIMITED
      const results = await Promise.all(
        Array.from({ length: 12 }, () =>
          new Promise<ActionResult<unknown>>((resolve) => {
            spamClient.emit('health:ping', (res) => resolve(res));
          }),
        ),
      );
      const okCount = results.filter((r) => r.ok).length;
      const limitedCount = results.filter(
        (r) => !r.ok && r.error.code === 'RATE_LIMITED',
      ).length;
      assert.equal(okCount, 10);
      assert.equal(limitedCount, 2);

      // Room creation cap: 3 per minute allowed, 4th rejected
      for (let i = 0; i < 3; i += 1) {
        const res = await emitRaw<RoomStatePayload>(createClientSocket, 'room:create', {
          sessionId: crypto.randomUUID(),
          nickname: `Host${i + 1}`,
        });
        assert.equal(res.ok, true);
      }

      const fourthRoom = await emitRaw<RoomStatePayload>(createClientSocket, 'room:create', {
        sessionId: crypto.randomUUID(),
        nickname: 'Host4',
      });
      assert.equal(fourthRoom.ok, false);
      if (!fourthRoom.ok) {
        assert.equal(fourthRoom.error.code, 'RATE_LIMITED');
      }
    } finally {
      spamClient.disconnect();
      createClientSocket.disconnect();
      await server.close();
    }
  });

  it('supports host-as-spectator flow, blocks cross-origin WS, and serves SPA + security headers', async () => {
    const server = await startTestServer({
      clientOrigin: '',
      // Let server discover compiled client/dist if present
    });
    const hostClient = await connectClient(server.url);
    const devClient = await connectClient(server.url);

    try {
      // 1. Host as spectator can manage rounds & tasks, but cannot vote
      const hostSession = crypto.randomUUID();
      const devSession = crypto.randomUUID();

      const created = await emitRaw<RoomStatePayload>(hostClient, 'room:create', {
        sessionId: hostSession,
        nickname: 'ScrumMaster',
        role: 'spectator',
      });
      assert.equal(created.ok, true);
      if (!created.ok) return;
      const roomCode = created.data.room.code;

      const hostVoteAttempt = await emitRaw(hostClient, 'room:vote', {
        roomCode,
        sessionId: hostSession,
        card: '5',
      });
      assert.equal(hostVoteAttempt.ok, false);
      if (!hostVoteAttempt.ok) {
        assert.equal(hostVoteAttempt.error.code, 'SPECTATOR_CANNOT_VOTE');
      }

      const taskUpdate = await emitRaw(hostClient, 'room:update_task', {
        roomCode,
        sessionId: hostSession,
        taskTitle: 'API-42: Webhooks',
      });
      assert.equal(taskUpdate.ok, true);

      await emitRaw(devClient, 'room:join', {
        roomCode,
        sessionId: devSession,
        nickname: 'Developer',
      });
      await emitRaw(devClient, 'room:vote', {
        roomCode,
        sessionId: devSession,
        card: '8',
      });

      const reveal = await emitRaw(hostClient, 'room:reveal', {
        roomCode,
        sessionId: hostSession,
      });
      assert.equal(reveal.ok, true);

      // 2. Oversized nickname string rejected before regex abuse
      const hugeName = await emitRaw(devClient, 'room:create', {
        sessionId: crypto.randomUUID(),
        nickname: ' '.repeat(300) + 'AB',
      });
      assert.equal(hugeName.ok, false);
      if (!hugeName.ok) {
        assert.equal(hugeName.error.code, 'VALIDATION_ERROR');
      }

      // 3. Rejects unauthorized cross-origin WebSocket handshake
      const evilRejected = await new Promise<boolean>((resolve) => {
        const evilSocket = createClient(server.url, {
          transports: ['websocket'],
          reconnection: false,
          forceNew: true,
          extraHeaders: { Origin: 'https://evil.example' },
        });
        evilSocket.once('connect', () => {
          evilSocket.disconnect();
          resolve(false);
        });
        evilSocket.once('connect_error', () => {
          evilSocket.disconnect();
          resolve(true);
        });
      });
      assert.equal(evilRejected, true, 'Cross-origin WebSocket from evil.example must be rejected');

      // 4. Security headers, /api/health, /api/missing 404, and SPA fallback
      const healthRes = await fetch(`${server.url}/api/health`);
      assert.equal(healthRes.status, 200);
      assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
      assert.equal(healthRes.headers.get('referrer-policy'), 'no-referrer');
      assert.equal(healthRes.headers.get('x-powered-by'), null);

      const notFoundApi = await fetch(`${server.url}/api/does-not-exist`);
      assert.equal(notFoundApi.status, 404);

      if (server.clientDistDir) {
        const spaRes = await fetch(`${server.url}/room/${roomCode}`);
        assert.equal(spaRes.status, 200);
        const html = await spaRes.text();
        assert.match(html, /<div id="root"><\/div>/);
      }
    } finally {
      hostClient.disconnect();
      devClient.disconnect();
      await server.close();
    }
  });
});
