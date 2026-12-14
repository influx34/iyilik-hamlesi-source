import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const part = (start, end, optional = false) => {
  const from = source.indexOf(start), to = source.indexOf(end, from);
  if (optional && from < 0) return '';
  assert.ok(from >= 0 && to > from, start);
  return source.slice(from, to);
};
const pending = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const tick = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const snapshot = (code = 'ROOM01', revision = 1) => ({ code, revision, players: [], targets: [], chat: [], status: 'playing' });
const response = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });

function fixture(fetcher) {
  const calls = [], buttons = [], notices = [], timers = new Map(), stored = new Map(); let timerId = 0;
  const context = {
    current: { code: 'ROOM01', id: 'p0', token: 'token-one' }, room: snapshot(), viewCode: 'ROOM01', busy: false, gameActionTicket: 0,
    chatDraft: '', communicationsOpen: false, chatSeenRoom: '', seenChatIds: new Set(), unreadChatCount: 0, offerDraft: {},
    AbortController, document: { activeElement: null }, $: () => null,
    window: {
      IHTable: { syncButtons: (room, current, busy) => buttons.push({ code: current?.code, busy }), transition() {}, cancelMotion() {} },
      ihStorage: { local: { getItem: key => stored.get(key) || null, setItem: (key, value) => stored.set(key, value), removeItem: key => stored.delete(key) } },
    },
    history: { replaceState() {} }, key: code => `room:${code}`,
    session: code => ({ code, id: 'p0', token: code === 'ROOM01' ? 'token-one' : 'token-two' }),
    disconnect() {}, connect() {}, forgetSession() {}, status() {}, render() {}, trackChat() {}, syncClock() {},
    loadRooms: async () => {}, notify: message => notices.push(message),
    setTimeout(callback, ms) { const id = ++timerId; timers.set(id, { callback, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    async fetch(path, options) { const call = { path, options }; calls.push(call); return fetcher(call, context); },
  };
  const script = part('function invalidateGameAction()', 'function saveSession(', true) +
    part('function saveSession(', 'function session(') +
    part('async function api(', 'function syncChatOnly(') +
    part('function setRoom(', 'function disconnect()') +
    part('async function loadRoom(', 'async function loadRooms()') +
    part('function exitLocally()', 'async function menuHome()');
  vm.runInNewContext(script, context);
  return { context, calls, buttons, notices, timers,
    fireDeadline() { for (const [id, timer] of [...timers]) if (timer.ms === 20000) { timers.delete(id); timer.callback(); } },
  };
}

test('A server-applied POST with a lost response is sent once and recovered through its authoritative GET', async () => {
  let server = snapshot();
  const f = fixture(async ({ options }) => {
    if (options.method === 'POST') { server = snapshot('ROOM01', 2); throw new TypeError('Connection lost before response headers'); }
    return response({ room: server });
  });
  await f.context.action('SHUFFLE');
  assert.deepEqual(f.calls.map(call => call.options.method), ['POST', 'GET']);
  assert.equal(JSON.parse(f.calls[0].options.body).action.type, 'SHUFFLE');
  assert.equal(f.calls[1].path, '/api/room/ROOM01');
  assert.equal(f.calls[1].options.headers.authorization, 'Bearer token-one');
  assert.equal(f.context.room.revision, 2);
  assert.equal(f.context.busy, false);
  assert.deepEqual(f.buttons.map(button => button.busy), [true, false]);
});

test('A POST failure before commit preserves the same state and restores usable controls', async () => {
  const f = fixture(async ({ options }) => {
    if (options.method === 'POST') throw new TypeError('Connection failed before the request arrived');
    return response({ room: snapshot() });
  });
  await f.context.action('CONTINUE');
  assert.deepEqual(f.calls.map(call => call.options.method), ['POST', 'GET']);
  assert.equal(f.context.room.revision, 1);
  assert.equal(f.context.busy, false);
  assert.equal(f.buttons.at(-1).busy, false);
});

test('A recovery GET cannot rewind a newer WebSocket revision', async () => {
  const f = fixture(async ({ options }, context) => {
    if (options.method === 'POST') { context.room = snapshot('ROOM01', 3); throw new TypeError('Response lost'); }
    return response({ room: snapshot('ROOM01', 2) });
  });
  await f.context.action('CONTINUE');
  assert.equal(f.context.room.revision, 3);
  assert.equal(f.calls.filter(call => call.options.method === 'POST').length, 1);
});

test('Navigation accepts a different room lower revision while rejecting stale snapshots of that same room', async () => {
  const f = fixture(async () => response({ room: snapshot('ROOM02', 1) }));
  f.context.room = { ...snapshot('ROOM01', 200), chatRevision: 9, chat: [{ text: 'Old room private chat' }] };
  await f.context.loadRoom('ROOM02');
  assert.equal(f.context.current.code, 'ROOM02');
  assert.equal(f.context.room.code, 'ROOM02');
  assert.equal(f.context.room.revision, 1);
  assert.deepEqual(f.context.room.chat, []);
  f.context.setRoom(snapshot('ROOM02', 0));
  assert.equal(f.context.room.revision, 1);
});

test('GET transport failures retry once using the same deadline and signal', async () => {
  let attempts = 0;
  const f = fixture(async () => { if (++attempts === 1) throw new TypeError('Temporary reset'); return response({ rooms: [] }); });
  await f.context.api('/api/rooms');
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[0].options.signal, f.calls[1].options.signal);
  assert.equal(f.calls[0].options.signal.aborted, false);
  assert.equal(f.timers.size, 0);
  const failed = fixture(async () => { throw new TypeError('Still offline'); });
  await assert.rejects(failed.context.api('/api/rooms'));
  assert.equal(failed.calls.length, 2);
  assert.equal(failed.timers.size, 0);
});

test('HTTP rejection and invalid game input are never retried or replayed', async () => {
  const f = fixture(async () => response({ error: 'Invalid action for this phase' }, 400));
  await f.context.action('SHUFFLE');
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].options.method, 'POST');
  assert.equal(f.context.busy, false);
  const read = fixture(async () => response({ error: 'Room not found' }, 404));
  await assert.rejects(read.context.api('/api/room/ROOM01'), error => error.status === 404);
  assert.equal(read.calls.length, 1);
});

test('A POST timeout aborts the request, resyncs once without replay and releases busy controls', async () => {
  const f = fixture(({ options }) => {
    if (options.method === 'GET') return response({ room: snapshot('ROOM01', 2) });
    return new Promise((resolve, reject) => options.signal?.addEventListener('abort', () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))));
  });
  const action = f.context.action('CONTINUE'); await tick();
  assert.equal(f.context.busy, true);
  f.fireDeadline(); await action;
  assert.equal(f.calls[0].options.signal.aborted, true);
  assert.deepEqual(f.calls.map(call => call.options.method), ['POST', 'GET']);
  assert.equal(f.context.busy, false);
  assert.equal(f.context.room.revision, 2);
  assert.equal(f.timers.size, 0);
});

test('The same API deadline also bounds reading a stalled response body', async () => {
  const f = fixture(({ options }) => ({ ok: true, status: 200, json: () => new Promise((resolve, reject) => {
    options.signal?.addEventListener('abort', () => reject(Object.assign(new Error('Body aborted'), { name: 'AbortError' })));
  }) }));
  const result = f.context.api('/api/rooms'); await tick();
  f.fireDeadline(); await assert.rejects(result);
  assert.equal(f.calls.length, 1);
  assert.equal(f.timers.size, 0);
});

test('An old action failure cannot resync, notify or unlock a newer room action', async () => {
  const old = pending(), next = pending();
  const f = fixture(({ path, options }) => {
    if (options.method === 'GET') return response({ room: snapshot('ROOM02') });
    return path.includes('ROOM01') ? old.promise : next.promise;
  });
  const previousAction = f.context.action('SHUFFLE'); await tick();
  await f.context.loadRoom('ROOM02');
  assert.equal(f.context.busy, false);
  const newAction = f.context.action('CONTINUE'); await tick();
  old.reject(new TypeError('Old response lost')); await previousAction;
  assert.equal(f.context.busy, true);
  assert.equal(f.context.room.code, 'ROOM02');
  assert.equal(f.calls.filter(call => call.options.method === 'GET' && call.path.includes('ROOM01')).length, 0);
  assert.deepEqual(f.notices, []);
  assert.deepEqual(f.buttons, [{ code: 'ROOM01', busy: true }, { code: 'ROOM02', busy: true }]);
  next.resolve(response({ room: snapshot('ROOM02', 2) })); await newAction;
  assert.equal(f.context.busy, false);
  assert.equal(f.buttons.at(-1).code, 'ROOM02');
  assert.equal(f.buttons.at(-1).busy, false);
});

for (const transition of ['saveSession', 'exitLocally']) {
test(`${transition} invalidates abandoned action work and clears its busy state`, async () => {
  const lost = pending(), f = fixture(() => lost.promise);
  const action = f.context.action('CONTINUE'); await tick();
  if (transition === 'saveSession') f.context.saveSession('ROOM02', { token: 'token-two', playerId: 'p0' });
  else f.context.exitLocally();
  assert.equal(f.context.busy, false);
  lost.reject(new TypeError('Late failure')); await action;
  assert.deepEqual(f.notices, []);
  assert.equal(f.buttons.length, 1);
});
}
