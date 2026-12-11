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

      // Last human leaves -> room is deleted immediately
      manager.leaveRoom('sock-p2-1', { roomCode, sessionId: player2Session });
      assert.equal(manager.hasRoom(roomCode), false);
      assert.deepEqual(deletedRooms, [roomCode]);
      const rejoinAfterDelete = manager.joinRoom('sock-p2-2', {
        roomCode,
        sessionId: player2Session,
        nickname: 'Мария',
      });
      assert.equal(rejoinAfterDelete.ok, false);
      if (!rejoinAfterDelete.ok) {
        assert.equal(rejoinAfterDelete.error.code, 'ROOM_NOT_FOUND');
      }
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

  it('triggers auto-reveal across vote, toggleRole, leaveRoom, grace expiry, and toggleAutoReveal', async () => {
    let autoRevealUpdates = 0;
    const manager = new RoomManager({
      disconnectGraceMs: 60,
      events: {
        onRoomUpdated: () => {
          autoRevealUpdates += 1;
        },
      },
    });

    try {
      const sHost = crypto.randomUUID();
      const sP2 = crypto.randomUUID();
      const sP3 = crypto.randomUUID();

      const created = manager.createRoom('h1', {
        sessionId: sHost,
        nickname: 'Host',
        role: 'player',
      });
      assert.equal(created.ok, true);
      if (!created.ok) return;
      const roomCode = created.data.room.code;
      assert.equal(created.data.room.autoReveal, false);

      manager.joinRoom('p2', { roomCode, sessionId: sP2, nickname: 'Dev2', role: 'player' });

      // 1. Both vote while autoReveal is OFF -> stays voting; enabling autoReveal triggers immediate reveal
      manager.submitVote('h1', { roomCode, sessionId: sHost, card: '3' });
      manager.submitVote('p2', { roomCode, sessionId: sP2, card: '8' });
      assert.equal(manager.getPublicRoomState(roomCode)?.status, 'voting');

      const enabledRes = manager.toggleAutoReveal('h1', {
        roomCode,
        sessionId: sHost,
        enabled: true,
      });
      assert.equal(enabledRes.ok, true);
      assert.equal(manager.getPublicRoomState(roomCode)?.status, 'revealed');
      assert.equal(manager.getPublicRoomState(roomCode)?.autoReveal, true);

      // 2. Reset preserves autoReveal=true; switching the only unvoted player to spectator auto-reveals
      manager.resetRound('h1', { roomCode, sessionId: sHost });
      assert.equal(manager.getPublicRoomState(roomCode)?.autoReveal, true);
      assert.equal(manager.getPublicRoomState(roomCode)?.status, 'voting');

      manager.submitVote('h1', { roomCode, sessionId: sHost, card: '5' });
      assert.equal(manager.getPublicRoomState(roomCode)?.status, 'voting');

      manager.toggleRole('p2', { roomCode, sessionId: sP2, role: 'spectator' });
      assert.equal(manager.getPublicRoomState(roomCode)?.status, 'revealed');

      // 3. Reset with only spectators -> must NOT auto-reveal (0 active players)
      manager.resetRound('h1', { roomCode, sessionId: sHost });
      manager.toggleRole('h1', { roomCode, sessionId: sHost, role: 'spectator' });
      assert.equal(manager.getPublicRoomState(roomCode)?.status, 'voting');

      // Restore Host and Dev2 as players, add Dev3
      manager.toggleRole('h1', { roomCode, sessionId: sHost, role: 'player' });
      manager.toggleRole('p2', { roomCode, sessionId: sP2, role: 'player' });
      manager.joinRoom('p3', { roomCode, sessionId: sP3, nickname: 'Dev3', role: 'player' });

      // 4. Dev3 leaves explicitly while Host and Dev2 already voted -> auto-reveals
      manager.submitVote('h1', { roomCode, sessionId: sHost, card: '2' });
      manager.submitVote('p2', { roomCode, sessionId: sP2, card: '13' });
      assert.equal(manager.getPublicRoomState(roomCode)?.status, 'voting');

      manager.leaveRoom('p3', { roomCode, sessionId: sP3 });
      assert.equal(manager.getPublicRoomState(roomCode)?.status, 'revealed');

      // 5. Disconnect grace-period expiry of unvoted player auto-reveals
      manager.resetRound('h1', { roomCode, sessionId: sHost });
      manager.submitVote('h1', { roomCode, sessionId: sHost, card: '5' });
      assert.equal(manager.getPublicRoomState(roomCode)?.status, 'voting');

      manager.handleDisconnect('p2');
      // Immediately on disconnect (before grace expiry), still voting
      assert.equal(manager.getPublicRoomState(roomCode)?.status, 'voting');

      await delay(90);
      assert.equal(manager.getPublicRoomState(roomCode)?.status, 'revealed');
      assert.ok(autoRevealUpdates >= 1);
    } finally {
      manager.destroy();
    }
  });

  it('records frozen roundHistory snapshots on manual/auto reveal without duplicates and caps at 50', () => {
    const manager = new RoomManager({ maxRoundHistory: 3 });
    try {
      const sHost = crypto.randomUUID();
      const sP2 = crypto.randomUUID();

      const created = manager.createRoom('h1', {
        sessionId: sHost,
        nickname: 'Алексей',
        role: 'player',
      });
      assert.equal(created.ok, true);
      if (!created.ok) return;
      const roomCode = created.data.room.code;

      manager.joinRoom('p2', { roomCode, sessionId: sP2, nickname: 'Мария', role: 'player' });

      // Round 1: manual reveal + double-reveal duplicate guard + post-reveal task edit isolation
      manager.updateTask('h1', { roomCode, sessionId: sHost, taskTitle: 'PROJ-1: Login' });
      manager.submitVote('h1', { roomCode, sessionId: sHost, card: '5' });
      manager.submitVote('p2', { roomCode, sessionId: sP2, card: '5' });
      manager.revealCards('h1', { roomCode, sessionId: sHost });
      manager.revealCards('h1', { roomCode, sessionId: sHost });
      // Mutate taskTitle after reveal -> snapshot must stay frozen as PROJ-1: Login
      manager.updateTask('h1', { roomCode, sessionId: sHost, taskTitle: 'Mutated After Reveal' });

      const stateAfterR1 = manager.getPublicRoomState(roomCode);
      assert.equal(stateAfterR1?.roundHistory.length, 1);
      const r1Entry = stateAfterR1?.roundHistory[0];
      assert.ok(r1Entry);
      assert.equal(r1Entry.roundNumber, 1);
      assert.equal(r1Entry.taskTitle, 'PROJ-1: Login');
      assert.equal(r1Entry.average, 5);
      assert.equal(r1Entry.min, 5);
      assert.equal(r1Entry.max, 5);
      assert.equal(r1Entry.isConsensus, true);
      assert.deepEqual(r1Entry.votes, [
        { nickname: 'Алексей', vote: '5' },
        { nickname: 'Мария', vote: '5' },
      ]);

      // Rounds 2..4 via auto-reveal -> maxRoundHistory=3 keeps only rounds 2, 3, 4
      manager.toggleAutoReveal('h1', { roomCode, sessionId: sHost, enabled: true });
      for (const roundIdx of [2, 3, 4]) {
        manager.resetRound('h1', { roomCode, sessionId: sHost });
        manager.updateTask('h1', {
          roomCode,
          sessionId: sHost,
          taskTitle: `PROJ-${roundIdx}`,
        });
        manager.submitVote('h1', { roomCode, sessionId: sHost, card: '3' });
        manager.submitVote('p2', { roomCode, sessionId: sP2, card: '8' });
      }

      const cappedHistory = manager.getPublicRoomState(roomCode)?.roundHistory ?? [];
      assert.equal(cappedHistory.length, 3);
      assert.deepEqual(
        cappedHistory.map((e) => e.roundNumber),
        [2, 3, 4],
      );
    } finally {
      manager.destroy();
    }
  });

  it('isolates demo bots from host transfer, human cap, and empty-room GC, and clears bot timers safely', async () => {
    const hostTransfers: string[] = [];
    const deletedRooms: string[] = [];

    const manager = new RoomManager({
      maxParticipantsPerRoom: 2,
      botVoteMinDelayMs: 20,
      botVoteMaxDelayMs: 35,
      emptyRoomTtlMs: 70,
      events: {
        onHostTransferred: (ev) => hostTransfers.push(ev.newHostNickname),
        onRoomDeleted: (code) => deletedRooms.push(code),
      },
    });

    try {
      const sHost = crypto.randomUUID();
      const sHuman2 = crypto.randomUUID();
      const sHuman3 = crypto.randomUUID();

      const created = manager.createRoom('h1', {
        sessionId: sHost,
        nickname: 'HostHuman',
        role: 'player',
      });
      assert.equal(created.ok, true);
      if (!created.ok) return;
      const roomCode = created.data.room.code;

      // Spawn 3 bots -> humans can still join up to maxParticipantsPerRoom (2)
      const botsOn = manager.toggleBots('h1', {
        roomCode,
        sessionId: sHost,
        enabled: true,
      });
      assert.equal(botsOn.ok, true);
      assert.equal(manager.getPublicRoomState(roomCode)?.participants.length, 4);

      const joinHuman2 = manager.joinRoom('h2', {
        roomCode,
        sessionId: sHuman2,
        nickname: 'SecondHuman',
        role: 'player',
      });
      assert.equal(joinHuman2.ok, true);
      assert.equal(manager.getPublicRoomState(roomCode)?.participants.length, 5);

      // 3rd human still hits ROOM_FULL
      const joinHuman3 = manager.joinRoom('h3', {
        roomCode,
        sessionId: sHuman3,
        nickname: 'ThirdHuman',
        role: 'player',
      });
      assert.equal(joinHuman3.ok, false);
      if (!joinHuman3.ok) assert.equal(joinHuman3.error.code, 'ROOM_FULL');

      // Wait for bots to vote while status is still 'voting' -> votes stay hidden (null)
      await delay(60);
      const midVoting = manager.getPublicRoomState(roomCode);
      assert.equal(midVoting?.status, 'voting');
      const botsMidVoting = midVoting?.participants.filter((p) => p.isBot) ?? [];
      assert.equal(botsMidVoting.length, 3);
      for (const bot of botsMidVoting) {
        assert.equal(bot.hasVoted, true);
        assert.equal(bot.vote, null, 'Bot vote must remain null before reveal');
      }

      // Reset round -> bots clear votes and schedule fresh timers; early manual reveal cancels pending bot timers
      manager.resetRound('h1', { roomCode, sessionId: sHost });
      manager.submitVote('h1', { roomCode, sessionId: sHost, card: '5' });
      manager.revealCards('h1', { roomCode, sessionId: sHost });
      // Wait past bot delay window -> bots must NOT mutate votes after reveal
      await delay(60);
      const afterEarlyReveal = manager.getPublicRoomState(roomCode);
      const botsAfterEarlyReveal =
        afterEarlyReveal?.participants.filter((p) => p.isBot) ?? [];
      for (const bot of botsAfterEarlyReveal) {
        assert.equal(bot.vote, null, 'Cancelled bot timer must not fire after reveal');
      }

      // Host leaves -> host role transfers strictly to SecondHuman (never a bot)
      const hostLeaveRes = manager.leaveRoom('h1', { roomCode, sessionId: sHost });
      assert.equal(hostLeaveRes.ok, true);
      if (hostLeaveRes.ok) {
        assert.equal(hostLeaveRes.data.hostTransfer?.newHostNickname, 'SecondHuman');
      }
      const afterHostLeave = manager.getPublicRoomState(roomCode);
      const newHost = afterHostLeave?.participants.find((p) => p.isHost);
      assert.equal(newHost?.nickname, 'SecondHuman');
      assert.equal(Boolean(newHost?.isBot), false);
      assert.equal(hostTransfers.length, 0);

      // Last human leaves while 3 bots remain -> bots and room are deleted immediately
      manager.leaveRoom('h2', { roomCode, sessionId: sHuman2 });
      assert.equal(manager.hasRoom(roomCode), false);
      assert.equal(manager.getPublicRoomState(roomCode), null);
      assert.deepEqual(deletedRooms, [roomCode]);

      const joinDeleted = manager.joinRoom('h2-again', {
        roomCode,
        sessionId: sHuman2,
        nickname: 'SecondHuman',
      });
      assert.equal(joinDeleted.ok, false);
      if (!joinDeleted.ok) {
        assert.equal(joinDeleted.error.code, 'ROOM_NOT_FOUND');
      }
    } finally {
      manager.destroy();
    }
  });

  it('preserves taskTitle across resets when keepTaskOnReset is enabled and preserves room/history during F5 grace reconnect', async () => {
    const deletedRooms: string[] = [];
    const manager = new RoomManager({
      disconnectGraceMs: 80,
      botVoteMinDelayMs: 15,
      botVoteMaxDelayMs: 25,
      events: {
        onRoomDeleted: (code) => deletedRooms.push(code),
      },
    });

    try {
      const sHost = crypto.randomUUID();
      const created = manager.createRoom('h1', {
        sessionId: sHost,
        nickname: 'Алексей',
        role: 'player',
      });
      assert.equal(created.ok, true);
      if (!created.ok) return;
      const roomCode = created.data.room.code;
      assert.equal(created.data.room.keepTaskOnReset, false);

      // Enable keepTaskOnReset, set task, add demo bots, complete round 1
      const keepOn = manager.toggleKeepTask('h1', {
        roomCode,
        sessionId: sHost,
        enabled: true,
      });
      assert.equal(keepOn.ok, true);
      assert.equal(manager.getPublicRoomState(roomCode)?.keepTaskOnReset, true);

      manager.updateTask('h1', {
        roomCode,
        sessionId: sHost,
        taskTitle: 'CORE-99: Payment Retry Flow',
      });
      manager.toggleBots('h1', { roomCode, sessionId: sHost, enabled: true });
      manager.submitVote('h1', { roomCode, sessionId: sHost, card: '5' });
      manager.revealCards('h1', { roomCode, sessionId: sHost });
      assert.equal(manager.getPublicRoomState(roomCode)?.roundHistory.length, 1);

      // Reset round -> taskTitle is preserved; double reset is still idempotent
      const reset1 = manager.resetRound('h1', { roomCode, sessionId: sHost });
      assert.equal(reset1.ok, true);
      if (reset1.ok) assert.equal(reset1.data.changed, true);

      const stateR2 = manager.getPublicRoomState(roomCode);
      assert.equal(stateR2?.roundNumber, 2);
      assert.equal(stateR2?.taskTitle, 'CORE-99: Payment Retry Flow');

      // Immediate double-click reset (before any votes in round 2) must no-op
      const reset2 = manager.resetRound('h1', { roomCode, sessionId: sHost });
      assert.equal(reset2.ok, true);
      if (reset2.ok) assert.equal(reset2.data.changed, false);
      assert.equal(manager.getPublicRoomState(roomCode)?.roundNumber, 2);

      // Solo host simulates F5 refresh within 80ms grace period -> room, bots, and roundHistory survive
      manager.handleDisconnect('h1');
      assert.equal(manager.hasRoom(roomCode), true);
      await delay(30);

      const f5Reconnected = manager.joinRoom('h1-reloaded', {
        roomCode,
        sessionId: sHost,
        nickname: 'Алексей',
      });
      assert.equal(f5Reconnected.ok, true);
      if (!f5Reconnected.ok) return;
      assert.equal(f5Reconnected.data.room.roundHistory.length, 1);
      assert.equal(f5Reconnected.data.room.taskTitle, 'CORE-99: Payment Retry Flow');
      assert.equal(f5Reconnected.data.room.keepTaskOnReset, true);
      assert.equal(
        f5Reconnected.data.room.participants.filter((p) => p.isBot).length,
        3,
      );

      // Wait past original grace window to confirm room was NOT deleted
      await delay(90);
      assert.equal(manager.hasRoom(roomCode), true);
      assert.equal(deletedRooms.length, 0);

      // Now disconnect permanently -> once grace expires (0 humans remain), bots & room are deleted immediately
      manager.handleDisconnect('h1-reloaded');
      await delay(110);
      assert.equal(manager.hasRoom(roomCode), false);
      assert.deepEqual(deletedRooms, [roomCode]);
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

      // 5. Malformed percent-encoded URLs safely redirect to '/' (and return 400 JSON on /api/*)
      const malformedRoomRes = await fetch(`${server.url}/room/%E0%A4%A`, {
        redirect: 'manual',
      });
      assert.equal(malformedRoomRes.status, 302);
      assert.equal(malformedRoomRes.headers.get('location'), '/');

      const malformedApiRes = await fetch(`${server.url}/api/%E0%A4%A`);
      assert.equal(malformedApiRes.status, 400);
    } finally {
      hostClient.disconnect();
      devClient.disconnect();
      await server.close();
    }
  });

  it('enforces host-only Zod validation on room:toggle_auto_reveal and preserves zero vote leakage until final vote', async () => {
    const server = await startTestServer();
    const hostClient = await connectClient(server.url);
    const playerClient = await connectClient(server.url);

    try {
      const hostSession = crypto.randomUUID();
      const playerSession = crypto.randomUUID();

      const created = await emitRaw<RoomStatePayload>(hostClient, 'room:create', {
        sessionId: hostSession,
        nickname: 'Хост',
      });
      assert.equal(created.ok, true);
      if (!created.ok) return;
      const roomCode = created.data.room.code;

      await emitRaw(playerClient, 'room:join', {
        roomCode,
        sessionId: playerSession,
        nickname: 'Игрок',
      });

      // Invalid payload rejected by Zod
      const invalidToggle = await emitRaw(hostClient, 'room:toggle_auto_reveal', {
        roomCode,
        sessionId: hostSession,
        enabled: 'yes',
      });
      assert.equal(invalidToggle.ok, false);
      if (!invalidToggle.ok) {
        assert.equal(invalidToggle.error.code, 'VALIDATION_ERROR');
      }

      // Non-host cannot toggle auto-reveal
      const nonHostToggle = await emitRaw(playerClient, 'room:toggle_auto_reveal', {
        roomCode,
        sessionId: playerSession,
        enabled: true,
      });
      assert.equal(nonHostToggle.ok, false);
      if (!nonHostToggle.ok) {
        assert.equal(nonHostToggle.error.code, 'FORBIDDEN');
      }

      // Host enables auto-reveal
      const enabledRes = await emitRaw(hostClient, 'room:toggle_auto_reveal', {
        roomCode,
        sessionId: hostSession,
        enabled: true,
      });
      assert.equal(enabledRes.ok, true);

      // Host votes '3': player must NOT receive host's vote value before voting completes
      const playerSeesHostVoted = waitForEvent<RoomStatePayload>(
        playerClient,
        'room:state',
        (p) => p.room.participants.some((u) => u.nickname === 'Хост' && u.hasVoted),
      );

      await emitRaw(hostClient, 'room:vote', {
        roomCode,
        sessionId: hostSession,
        card: '3',
      });

      const midVotingState = await playerSeesHostVoted;
      assert.equal(midVotingState.room.status, 'voting');
      assert.equal(midVotingState.room.stats, null);
      for (const participant of midVotingState.room.participants) {
        assert.equal(participant.vote, null);
      }
      assert.equal(JSON.stringify(midVotingState).includes('"3"'), false);

      // Player casts final vote '13' -> triggers automatic reveal for everyone
      const hostAutoRevealed = waitForEvent<RoomStatePayload>(
        hostClient,
        'room:state',
        (p) => p.room.status === 'revealed',
      );
      const playerAutoRevealed = waitForEvent<RoomStatePayload>(
        playerClient,
        'room:state',
        (p) => p.room.status === 'revealed',
      );

      await emitRaw(playerClient, 'room:vote', {
        roomCode,
        sessionId: playerSession,
        card: '13',
      });

      const [hostRevealed, playerRevealed] = await Promise.all([
        hostAutoRevealed,
        playerAutoRevealed,
      ]);

      assert.equal(hostRevealed.room.status, 'revealed');
      assert.equal(playerRevealed.room.status, 'revealed');
      assert.deepEqual(playerRevealed.room.stats, {
        average: 8,
        min: 3,
        max: 13,
        isConsensus: false,
        numericVoteCount: 2,
      });
    } finally {
      hostClient.disconnect();
      playerClient.disconnect();
      await server.close();
    }
  });

  it('validates room:toggle_bots, hides bot votes over WS during voting, auto-reveals, and populates roundHistory', async () => {
    const server = await startTestServer({
      rateLimiter: { maxEventsPerWindow: 30, eventWindowMs: 2000 },
      roomManager: {
        botVoteMinDelayMs: 20,
        botVoteMaxDelayMs: 40,
      },
    });
    const hostClient = await connectClient(server.url);
    const guestClient = await connectClient(server.url);

    try {
      const hostSession = crypto.randomUUID();
      const guestSession = crypto.randomUUID();

      const created = await emitRaw<RoomStatePayload>(hostClient, 'room:create', {
        sessionId: hostSession,
        nickname: 'Хост',
      });
      assert.equal(created.ok, true);
      if (!created.ok) return;
      const roomCode = created.data.room.code;

      await emitRaw(guestClient, 'room:join', {
        roomCode,
        sessionId: guestSession,
        nickname: 'Гость',
        role: 'spectator',
      });

      // Zod validation & non-host rejection for room:toggle_bots
      const badBotsPayload = await emitRaw(hostClient, 'room:toggle_bots', {
        roomCode,
        sessionId: hostSession,
        enabled: 'true',
      });
      assert.equal(badBotsPayload.ok, false);
      if (!badBotsPayload.ok) assert.equal(badBotsPayload.error.code, 'VALIDATION_ERROR');

      const nonHostBots = await emitRaw(guestClient, 'room:toggle_bots', {
        roomCode,
        sessionId: guestSession,
        enabled: true,
      });
      assert.equal(nonHostBots.ok, false);
      if (!nonHostBots.ok) assert.equal(nonHostBots.error.code, 'FORBIDDEN');

      // Enable auto-reveal, set task title, and spawn demo bots (while host hasn't voted yet)
      await emitRaw(hostClient, 'room:toggle_auto_reveal', {
        roomCode,
        sessionId: hostSession,
        enabled: true,
      });
      await emitRaw(hostClient, 'room:update_task', {
        roomCode,
        sessionId: hostSession,
        taskTitle: 'DEMO-7: Bot Estimation',
      });

      const allBotsVotedStillHidden = waitForEvent<RoomStatePayload>(
        guestClient,
        'room:state',
        (p) =>
          p.room.status === 'voting' &&
          p.room.participants.filter((u) => u.isBot && u.hasVoted).length === 3,
      );

      const botsRes = await emitRaw(hostClient, 'room:toggle_bots', {
        roomCode,
        sessionId: hostSession,
        enabled: true,
      });
      assert.equal(botsRes.ok, true);

      const hiddenPayload = await allBotsVotedStillHidden;
      for (const participant of hiddenPayload.room.participants) {
        assert.equal(participant.vote, null, 'WS payload must not leak bot votes while voting');
      }

      // Now host casts final vote -> auto-reveals and records snapshot in roundHistory
      const revealedPromise = waitForEvent<RoomStatePayload>(
        guestClient,
        'room:state',
        (p) => p.room.status === 'revealed',
      );

      await emitRaw(hostClient, 'room:vote', {
        roomCode,
        sessionId: hostSession,
        card: '5',
      });

      const revealed = await revealedPromise;
      assert.equal(revealed.room.roundHistory.length, 1);
      const snapshot = revealed.room.roundHistory[0];
      assert.ok(snapshot);
      assert.equal(snapshot.taskTitle, 'DEMO-7: Bot Estimation');
      assert.equal(snapshot.votes.length, 4);

      // Validate room:toggle_keep_task (Zod + host-only) and verify task survives room:reset
      const badKeepTask = await emitRaw(hostClient, 'room:toggle_keep_task', {
        roomCode,
        sessionId: hostSession,
        enabled: 'yes',
      });
      assert.equal(badKeepTask.ok, false);
      if (!badKeepTask.ok) assert.equal(badKeepTask.error.code, 'VALIDATION_ERROR');

      const nonHostKeepTask = await emitRaw(guestClient, 'room:toggle_keep_task', {
        roomCode,
        sessionId: guestSession,
        enabled: true,
      });
      assert.equal(nonHostKeepTask.ok, false);
      if (!nonHostKeepTask.ok) assert.equal(nonHostKeepTask.error.code, 'FORBIDDEN');

      const hostKeepOn = await emitRaw(hostClient, 'room:toggle_keep_task', {
        roomCode,
        sessionId: hostSession,
        enabled: true,
      });
      assert.equal(hostKeepOn.ok, true);

      const afterResetPromise = waitForEvent<RoomStatePayload>(
        hostClient,
        'room:state',
        (p) => p.room.roundNumber === 2,
      );
      await emitRaw(hostClient, 'room:reset', { roomCode, sessionId: hostSession });
      const afterReset = await afterResetPromise;
      assert.equal(afterReset.room.taskTitle, 'DEMO-7: Bot Estimation');

      // Both humans leave while 3 bots are still active -> room is deleted immediately (ROOM_NOT_FOUND)
      await emitRaw(guestClient, 'room:leave', { roomCode, sessionId: guestSession });
      await emitRaw(hostClient, 'room:leave', { roomCode, sessionId: hostSession });

      const rejoinDeleted = await emitRaw(hostClient, 'room:join', {
        roomCode,
        sessionId: hostSession,
        nickname: 'Хост',
      });
      assert.equal(rejoinDeleted.ok, false);
      if (!rejoinDeleted.ok) {
        assert.equal(rejoinDeleted.error.code, 'ROOM_NOT_FOUND');
      }
    } finally {
      hostClient.disconnect();
      guestClient.disconnect();
      await server.close();
    }
  });
});
