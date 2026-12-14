import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const publicFile = name => new URL('../public/' + name, import.meta.url);
const tick = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };

class Element {
  constructor(tag) { this.tag = tag; this.children = []; this.dataset = {}; this.listeners = {}; this.parent = null; this.hidden = false; }
  append(...elements) { for (const element of elements) { element.parent = this; this.children.push(element); } }
  prepend(element) { element.parent = this; this.children.unshift(element); }
  setAttribute() {}
  addEventListener(name, listener) { this.listeners[name] = listener; }
  remove() { if (this.parent) { this.parent.children = this.parent.children.filter(element => element !== this); this.parent = null; } }
  before(element) { const parent = this.parent; element.parent = parent; parent.children.splice(parent.children.indexOf(this), 0, element); }
}

function communityFixture() {
  const root = new Element('root'), header = new Element('header'), main = new Element('main');
  root.append(header, main);
  const events = {};
  let failNotices = false, resolveRead, viewer = 'account-1';
  const pendingRead = new Promise(resolve => { resolveRead = resolve; });
  const warnings = [{ id: 'warning-1', reason: 'Test warning' }];
  let readPosts = 0;
  const find = (node, id) => node.id === id ? node : node.children.map(child => find(child, id)).find(Boolean);
  const all = (node, predicate) => [...(predicate(node) ? [node] : []), ...node.children.flatMap(child => all(child, predicate))];
  const document = {
    createElement: tag => new Element(tag),
    querySelector: selector => selector === '.bar-right' ? header : selector === 'main' ? main : null,
    getElementById: id => find(root, id),
    querySelectorAll: selector => selector === '[data-warning-id]' ? all(root, node => Boolean(node.dataset.warningId)) : [],
  };
  const response = (data, ok = true) => ({ ok, json: async () => data });
  const context = {
    document,
    window: { addEventListener: (name, listener) => { events[name] = listener; } },
    location: { origin: 'https://test.invalid' },
    BroadcastChannel: class { postMessage() {} },
    fetch: async path => {
      if (path.endsWith('/me')) return response({ authenticated: Boolean(viewer), account: viewer ? { id: viewer } : null });
      if (path.endsWith('/announcements')) return response({ announcements: [] });
      if (path.endsWith('/notices/read')) { readPosts++; return pendingRead; }
      if (path.endsWith('/notices')) return failNotices ? response({ error: 'Server failure' }, false) : response({ notices: warnings });
      throw Error(path);
    },
  };
  vm.runInNewContext(fs.readFileSync(publicFile('community.js'), 'utf8'), context);
  return {
    document, events,
    failNotices: () => { failNotices = true; },
    changeViewer: value => { viewer = value; },
    resolveRead: () => resolveRead(response({ ok: true })),
    readPosts: () => readPosts,
    warningCount: () => document.querySelectorAll('[data-warning-id]').length,
  };
}

test('A transient notices failure preserves the same account unread warning without acknowledgement', async () => {
  const fixture = communityFixture();
  await tick();
  assert.equal(fixture.warningCount(), 1);
  fixture.failNotices();
  fixture.events.focus();
  await tick();
  assert.equal(fixture.warningCount(), 1);
  assert.equal(fixture.readPosts(), 0);
});

test('Changing account never preserves the previous account warning after a failed notices refresh', async () => {
  const fixture = communityFixture();
  await tick();
  assert.equal(fixture.warningCount(), 1);
  fixture.changeViewer('account-2');
  fixture.failNotices();
  fixture.events.focus();
  await tick();
  assert.equal(fixture.warningCount(), 0);
});

test('Successful acknowledgement removes a replacement warning card rendered during its pending request', async () => {
  const fixture = communityFixture();
  await tick();
  const oldCard = fixture.document.getElementById('community-notices').children[0];
  const pending = oldCard.children.find(element => element.tag === 'button').listeners.click();
  fixture.events.focus();
  await tick();
  assert.notEqual(fixture.document.getElementById('community-notices').children[0], oldCard);
  fixture.resolveRead();
  await pending;
  await tick();
  assert.equal(fixture.warningCount(), 0);
  assert.equal(fixture.readPosts(), 1);
});

function roomLoadFixture() {
  const source = fs.readFileSync(publicFile('app.js'), 'utf8');
  const start = source.indexOf('async function loadRoom(code)');
  const end = source.indexOf('async function loadRooms()', start);
  assert.ok(start >= 0 && end > start);
  const pending = [], exited = [], connections = [], notices = [], opened = [];
  const context = {
    current: null, room: null, viewCode: '', socket: null, socketRetry: null, gameActionTicket: 0, busy: false,
    socketVerified: false, pingStartedAt: 0, pingRoundTrip: null, lastPingAt: 0,
    clearTimeout() {},
    session: code => ({ code, token: `token-${code}` }),
    api: path => new Promise((resolve, reject) => { pending.push({ path, resolve, reject }); }),
    render() {},
    setRoom(value) { if (context.current?.code === value.code) context.room = value; },
    connect() {
      connections.push(context.current?.code);
      const socket = { closed: false, close() { this.closed = true; } };
      opened.push(socket);context.socket = socket;
    },
    exitLocally() { exited.push(context.current?.code); context.disconnect(); context.current = null; context.room = null; context.viewCode = ''; },
    loadRooms: async () => {},
    notify: message => notices.push(message),
  };
  const disconnectStart = source.indexOf('function disconnect()'), disconnectEnd = source.indexOf('function connect()', disconnectStart);
  assert.ok(disconnectStart >= 0 && disconnectEnd > disconnectStart);
  const invalidationStart = source.indexOf('function invalidateGameAction()'), invalidationEnd = source.indexOf('function saveSession(', invalidationStart);
  assert.ok(invalidationStart >= 0 && invalidationEnd > invalidationStart);
  vm.runInNewContext(source.slice(invalidationStart, invalidationEnd) + source.slice(disconnectStart, disconnectEnd) + source.slice(start, end), context);
  return { context, pending, exited, connections, notices, opened };
}

for (const status of [401, 404, 500, undefined]) {
test(`A stale room load ${status || 'network'} failure cannot disconnect or forget the newer room`, async () => {
  const { context, pending, exited, connections, notices } = roomLoadFixture();
  const oldLoad = context.loadRoom('OLD001');
  const newLoad = context.loadRoom('NEW002');
  pending[1].resolve({ room: { code: 'NEW002', revision: 1 } });
  await newLoad;
  assert.equal(context.current.code, 'NEW002');
  assert.deepEqual(connections, ['NEW002']);
  pending[0].reject(Object.assign(new Error('Old room request failed'), { status }));
  await oldLoad;
  assert.equal(context.current?.code, 'NEW002');
  assert.deepEqual(exited, []);
  assert.deepEqual(notices, []);
});
}

test('A stale successful room load cannot reconnect the newer room socket', async () => {
  const { context, pending, connections } = roomLoadFixture();
  const oldLoad = context.loadRoom('OLD001');
  const newLoad = context.loadRoom('NEW002');
  pending[1].resolve({ room: { code: 'NEW002', revision: 1 } });
  await newLoad;
  pending[0].resolve({ room: { code: 'OLD001', revision: 1 } });
  await oldLoad;
  assert.equal(context.room.code, 'NEW002');
  assert.deepEqual(connections, ['NEW002']);
});

test('A newer load of the same room supersedes an earlier failed load', async () => {
  const { context, pending, exited, connections, notices } = roomLoadFixture();
  const oldLoad = context.loadRoom('SAME01');
  const newLoad = context.loadRoom('SAME01');
  pending[1].resolve({ room: { code: 'SAME01', revision: 2 } });
  await newLoad;
  pending[0].reject(Object.assign(new Error('Expired earlier token'), { status: 401 }));
  await oldLoad;
  assert.equal(context.room.revision, 2);
  assert.equal(context.current.code, 'SAME01');
  assert.deepEqual(connections, ['SAME01']);
  assert.deepEqual(exited, []);
  assert.deepEqual(notices, []);
});

test('The active room load still exits and reports a terminal error', async () => {
  const { context, pending, exited, connections, notices } = roomLoadFixture();
  const activeLoad = context.loadRoom('GONE01');
  pending[0].reject(Object.assign(new Error('Room expired'), { status: 404 }));
  await activeLoad;
  assert.equal(context.current, null);
  assert.deepEqual(exited, ['GONE01']);
  assert.deepEqual(connections, []);
  assert.deepEqual(notices, ['Room expired']);
});

test('Starting another room load closes the previous socket before its HTTP request can fail', async () => {
  const { context, pending, opened } = roomLoadFixture();
  const initial = context.loadRoom('OLD001');
  pending[0].resolve({ room: { code: 'OLD001', revision: 1 } }); await initial;
  const oldSocket = opened[0];
  const next = context.loadRoom('NEW002');
  assert.equal(oldSocket.closed, true);
  assert.equal(context.socket, null);
  pending[1].reject(new Error('Network unavailable')); await next;
  assert.equal(oldSocket.closed, true);
  assert.equal(context.current, null);
  assert.equal(context.socket, null);
});

test('Navigating to a room without a remembered session still closes the previous socket', async () => {
  const { context, pending, opened } = roomLoadFixture();
  const initial = context.loadRoom('OLD001');
  pending[0].resolve({ room: { code: 'OLD001', revision: 1 } }); await initial;
  context.session = () => null;
  await context.loadRoom('NEW002');
  assert.equal(opened[0].closed, true);
  assert.equal(context.socket, null);
  assert.equal(context.current, null);
  assert.equal(pending.length, 1);
});

test('Reloading the same room replaces its socket while keeping only one connection open', async () => {
  const { context, pending, opened } = roomLoadFixture();
  const first = context.loadRoom('SAME01');
  pending[0].resolve({ room: { code: 'SAME01', revision: 1 } }); await first;
  const second = context.loadRoom('SAME01');
  assert.equal(opened[0].closed, true);
  pending[1].resolve({ room: { code: 'SAME01', revision: 2 } }); await second;
  assert.equal(opened.length, 2);
  assert.equal(opened.filter(socket => !socket.closed).length, 1);
  assert.equal(context.socket, opened[1]);
});
