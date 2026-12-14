import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const section = (start, end) => {
  const from = source.indexOf(start), to = source.indexOf(end, from);
  assert.ok(from >= 0 && to > from);
  return source.slice(from, to);
};

test('Game discovery, creation, joining and room operations advertise protocol 2', async () => {
  const requests = [];
  const context = {
    current: { token: 'private-room-token' },
    AbortController, setTimeout, clearTimeout,
    fetch: async (path, options) => {
      requests.push({ path, options });
      return { ok: true, json: async () => ({ ok: true }) };
    },
  };
  vm.runInNewContext(section('async function api(', 'async function action('), context);
  await context.api('/api/rooms', 'POST', { name: 'Test player' }, null);
  assert.equal(requests[0].options.headers['X-IH-Protocol'], '2');
  assert.equal(requests[0].options.headers.authorization, undefined);
  assert.deepEqual(JSON.parse(requests[0].options.body), { name: 'Test player' });
  for (const [path, method] of [
    ['/api/rooms', 'GET'], ['/api/room/ABC234', 'GET'],
    ['/api/room/ABC234/join', 'POST'], ['/api/room/ABC234/action', 'POST'],
    ['/api/room/ABC234/chat', 'POST'], ['/api/room/ABC234/leave', 'POST'],
  ]) await context.api(path, method, method === 'POST' ? {} : null);
  for (const request of requests.slice(1)) {
    assert.equal(request.options.headers['X-IH-Protocol'], '2', request.path);
    assert.equal(request.options.headers.authorization, 'Bearer private-room-token');
  }
});

function socketFixture(protocol = 'https:') {
  const sockets = [], timers = [], statuses = [], notices = [], exits = [];
  class Socket {
    constructor(url) { this.url = url; this.sent = []; sockets.push(this); }
    send(value) { this.sent.push(JSON.parse(value)); }
    close() { this.closed = true; }
  }
  const context = {
    current: { code: 'ABC234', token: 'secret-token-one' },
    socket: null, socketRetry: null, socketVerified: false,
    pingStartedAt: 0, pingRoundTrip: null, lastPingAt: 0, reconnectFailures: 0,
    location: { protocol, host: 'game.example' }, WebSocket: Socket,
    status: value => statuses.push(value), clearTimeout() {},
    notify: value => notices.push(value),
    loadRooms() {},
    exitLocally() { exits.push(context.current?.code); context.current = null; },
    setTimeout: (callback, ms) => { timers.push({ callback, ms }); return timers.length; },
  };
  vm.runInNewContext(section('function disconnect()', 'async function loadRoom('), context);
  return { context, sockets, timers, statuses, notices, exits };
}

test('The socket routes by encoded room code and authenticates with its token only in the auth message', () => {
  const { context, sockets } = socketFixture();
  context.current.code = 'A B&?';
  context.connect();
  const url = new URL(sockets[0].url);
  assert.equal(url.protocol, 'wss:');
  assert.equal(url.pathname, '/api/ws');
  assert.equal(url.searchParams.get('room'), 'A B&?');
  assert.equal([...url.searchParams].length, 1);
  assert.equal(sockets[0].url.includes(context.current.token), false);
  sockets[0].onopen();
  assert.deepEqual(sockets[0].sent, [{ type: 'auth', code: 'A B&?', token: 'secret-token-one' }]);
});

test('Socket recovery selects the current room and credentials rather than the failed socket room', () => {
  const { context, sockets, timers } = socketFixture('http:');
  context.connect();
  sockets[0].onopen();
  sockets[0].onclose();
  assert.equal(timers.length, 1);
  context.current = { code: 'NEW789', token: 'secret-token-two' };
  timers[0].callback();
  assert.equal(sockets[0].closed, true);
  assert.equal(sockets[1].url, 'ws://game.example/api/ws?room=NEW789');
  assert.equal(sockets[1].url.includes('secret-token-two'), false);
  sockets[1].onopen();
  assert.deepEqual(sockets[1].sent, [{ type: 'auth', code: 'NEW789', token: 'secret-token-two' }]);
});

test('A delayed socket open cannot send the replacement room token to the old room shard', () => {
  const { context, sockets } = socketFixture();
  context.connect();
  context.current = { code: 'NEW789', token: 'secret-token-two' };
  sockets[0].onopen();
  assert.deepEqual(sockets[0].sent, []);
  assert.equal(sockets[0].closed, true);
  assert.equal(context.socket, null);
});

for (const payload of [{ type: 'room-closed' }, { type: 'left' }, { type: 'replaced' }, { type: 'error', terminal: true, error: 'Expired old room' }]) {
test(`An old ${payload.type} event cannot exit the newer room while its HTTP load is pending`, () => {
  const { context, sockets, exits, notices, statuses } = socketFixture();
  context.connect();
  context.current = { code: 'NEW789', token: 'secret-token-two' };
  sockets[0].onmessage({ data: JSON.stringify(payload) });
  assert.equal(context.current?.code, 'NEW789');
  assert.deepEqual(exits, []);
  assert.deepEqual(notices, []);
  assert.deepEqual(statuses, ['Bağlanıyor…']);
});
}

test('An old socket error or close cannot change status or schedule a reconnect for the newer pending room', () => {
  const { context, sockets, timers, statuses } = socketFixture();
  context.connect();
  context.current = { code: 'NEW789', token: 'secret-token-two' };
  sockets[0].onerror();
  sockets[0].onclose();
  assert.deepEqual(statuses, ['Bağlanıyor…']);
  assert.deepEqual(timers, []);
});

test('Callbacks from a replaced socket cannot close or change the active socket in the same room', () => {
  const { context, sockets, timers, statuses, exits } = socketFixture();
  context.connect();
  const old = sockets[0], callbacks = { open: old.onopen, close: old.onclose, error: old.onerror, message: old.onmessage };
  context.connect();
  callbacks.open(); callbacks.error(); callbacks.close(); callbacks.message({ data: JSON.stringify({ type: 'room-closed' }) });
  assert.equal(context.socket, sockets[1]);
  assert.equal(sockets[1].closed, undefined);
  assert.deepEqual(sockets[1].sent, []);
  assert.deepEqual(timers, []);
  assert.deepEqual(exits, []);
  assert.deepEqual(statuses, ['Bağlanıyor…', 'Bağlanıyor…']);
});
