import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const sourceFile = new URL('../public/voice.js', import.meta.url);
const tick = async () => { for (let i = 0; i < 50; i++) await Promise.resolve(); };
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

function fixture({ deferStatus = false, deferMedia = false, deferPublish = false, deferReceive = false, deferGather = false, deferJoin = false, deferUnpublish = false, deferPlayback = false, playFailures = 0, hangJoin = false, manualTimers = false, speakers = false } = {}) {
  const listeners = {}, windowListeners = {}, pcs = [], requests = [], media = deferred(), status = deferred(), publication = deferred(), reception = deferred(), joining = deferred(), unpublishing = deferred(), playback = deferred(), timers = new Map();
  const panel = { innerHTML: '' }, audioRoot = { append() {} };
  let joined = false, serial = 0, activeLease = '', muted = true, hasAudio = false, statusCalls = 0, getUserMediaCalls = 0, publishCalls = 0, receiveCalls = 0, joinCalls = 0, joinResult, unpublishResult, unpublishCalls = 0, timerId = 0, playCalls = 0;
  const track = { enabled: true, stopped: false, stop() { this.stopped = true; this.enabled = false; } };
  const stream = { getAudioTracks: () => [track], getTracks: () => [track] };
  class PeerConnection {
    constructor() { this.listeners = {}; this.connectionState = 'new'; this.iceGatheringState = deferGather && pcs.length === 0 ? 'gathering' : 'complete'; pcs.push(this); }
    addEventListener(name, listener) { (this.listeners[name] ||= new Set()).add(listener); }
    removeEventListener(name, listener) { this.listeners[name]?.delete(listener); }
    dispatch(name, event) { for (const listener of this.listeners[name] || []) listener(event); }
    close() { this.connectionState = 'closed'; this.dispatch('connectionstatechange'); }
    addTransceiver() { return { mid: '0' }; }
    async createOffer() { return { type: 'offer', sdp: 'v=0\r\nm=audio fake-offer' }; }
    async createAnswer() { return { type: 'answer', sdp: 'v=0\r\nm=audio fake-answer' }; }
    async setLocalDescription(value) { this.localDescription = value; }
    async setRemoteDescription(value) { this.remoteDescription = value; this.connectionState = 'connected'; this.dispatch('connectionstatechange'); }
  }
  const voice = (overrides = {}) => ({ enabled: true, joined, blocked: false, blockedIds: [], peers: [
    ...(joined ? [{ id: 'p0', hasAudio, muted, pubVersion: serial }] : []),
    ...(speakers ? [{ id: 'p1', hasAudio: true, muted: false, pubVersion: 1 }] : []),
  ], ...overrides });
  const response = data => ({ ok: true, json: async () => data });
  const context = {
    current: { id: 'p0', code: 'VOICE1', token: 'room-token' },
    room: { inviteOnly: true, players: [{ id: 'p0', name: 'Self', host: true }, { id: 'p1', name: 'Other' }] },
    document: {
      hidden: false,
      getElementById: id => id === 'voice-panel' ? panel : id === 'voice-audio-root' ? audioRoot : null,
      addEventListener: (name, listener) => { listeners[name] = listener; },
      createElement: () => ({ dataset: {}, play: () => {
        playCalls++;
        if (deferPlayback && playCalls === 1) return playback.promise;
        return playFailures-- > 0 ? Promise.reject(Object.assign(Error('Autoplay denied'), { name: 'NotAllowedError' })) : Promise.resolve();
      }, remove() {} }),
    },
    window: { addEventListener: (name, listener) => { windowListeners[name] = listener; }, IHTable: { playerLabel: value => value.name }, ihAudio: { setVoiceActive() {} } },
    navigator: { mediaDevices: { getUserMedia: () => {
      getUserMediaCalls++;
      if (deferMedia) return media.promise;
      if (getUserMediaCalls === 1) return Promise.resolve(stream);
      const nextTrack = { enabled: true, stopped: false, stop() { this.stopped = true; this.enabled = false; } };
      return Promise.resolve({ getAudioTracks: () => [nextTrack], getTracks: () => [nextTrack] });
    } } },
    RTCPeerConnection: PeerConnection,
    AbortController,
    MediaStream: class {},
    setInterval() {},
    setTimeout: manualTimers ? (callback, ms) => { const id = ++timerId; timers.set(id, { callback, ms }); return id; } : setTimeout,
    clearTimeout: manualTimers ? id => timers.delete(id) : clearTimeout,
    fetch: async (path, options) => {
      const body = options.method === 'POST' ? JSON.parse(options.body) : null;
      requests.push({ path, body, lease: options.headers['X-Voice-Lease'] || '', signal: options.signal });
      if (!body) { if (deferStatus && statusCalls++ === 0) return status.promise; return response(voice()); }
      if (hangJoin && body.action === 'join') return new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(Error('Aborted'))));
      switch (body.action) {
        case 'join': {
          joined = true; activeLease = `lease-${++serial}`;
          const result = { lease: activeLease, voice: voice() };
          if (deferJoin && joinCalls++ === 0) { joinResult = result; return joining.promise; }
          return response(result);
        }
        case 'leave': joined = false; return response(voice());
        case 'reset-receiver': return response({ ok: true });
        case 'receive': return deferReceive && receiveCalls++ === 0 ? reception.promise : response({ sessionDescription: { type: 'offer', sdp: 'v=0\r\nm=audio receiver' }, mappings: [{ id: 'p1', mid: '0' }] });
        case 'answer': return response({ ok: true });
        case 'publish': return deferPublish && publishCalls++ === 0 ? publication.promise : response({ sessionDescription: { type: 'answer', sdp: 'v=0\r\nm=audio publisher' } });
        case 'ready': hasAudio = true; muted = false; return response(voice());
        case 'mute': muted = body.muted; return response(voice());
        case 'unpublish': {
          hasAudio = false; muted = true;
          const result = voice();
          if (deferUnpublish && unpublishCalls++ === 0) { unpublishResult = result; return unpublishing.promise; }
          return response(result);
        }
        default: throw Error(body.action);
      }
    },
  };
  const source = fs.readFileSync(sourceFile, 'utf8').replace('void poll();\n})();', "window.__testVoice={join,mic,poll,renewReceiver,state:()=>({lease,subscribed,receiver,publisher,microphone,busy})};void poll();\n})();");
  assert.ok(source.includes('window.__testVoice='));
  vm.runInNewContext(source, context);
  return { context, internal: context.window.__testVoice, requests, pcs, track, panel, listeners,
    resolveStatus: value => status.resolve(response(value || voice({ joined: false }))),
    resolveMedia: () => media.resolve(stream),
    resolvePublish: () => publication.resolve(response({ sessionDescription: { type: 'answer', sdp: 'v=0\r\nm=audio publisher' } })),
    rejectReceive: () => reception.reject(Error('Old receiver request failed')),
    resolveJoin: () => joining.resolve(response(joinResult)),
    resolveUnpublish: () => unpublishing.resolve(response(unpublishResult)),
    rejectPlayback: () => playback.reject(Object.assign(Error('Old playback denied'), { name: 'NotAllowedError' })),
    playCalls: () => playCalls,
    emitTrack: () => context.window.__testVoice.state().receiver.dispatch('track', { transceiver: { mid: '0' }, track: { stop() {} } }),
    clickVoice: action => listeners.click({ target: { closest: () => ({ dataset: { voiceAction: action } }) } }),
    fireTimeout: ms => { for (const [id, timer] of [...timers]) if (timer.ms === ms) { timers.delete(id); timer.callback(); } },
    getUserMediaCalls: () => getUserMediaCalls,
  };
}

test('A status response started before joining cannot revoke the newly joined lease', async () => {
  const f = fixture({ deferStatus: true });
  await f.internal.join();
  const joinedLease = f.internal.state().lease;
  f.resolveStatus();
  await tick();
  assert.equal(f.internal.state().lease, joinedLease);
});

test('A failed receiver is rebuilt on refresh even while the speaker roster is unchanged', async () => {
  const f = fixture({ speakers: true });
  await tick();
  await f.internal.join();
  await tick();
  assert.equal(f.pcs.length, 1);
  f.pcs[0].connectionState = 'failed';
  f.pcs[0].dispatch('connectionstatechange');
  await f.internal.poll();
  await tick();
  assert.equal(f.pcs.length, 2);
});

test('Microphone setup finishing after the page is hidden cannot enable transmission', async () => {
  const f = fixture({ deferPublish: true });
  await tick(); await f.internal.join();
  const pending = f.internal.mic();
  await tick();
  assert.ok(f.requests.some(request => request.body?.action === 'publish'));
  f.context.document.hidden = true;
  f.listeners.visibilitychange();
  f.resolvePublish();
  await pending;
  assert.equal(f.track.enabled, false);
});

test('Delayed microphone permission from a departed lease cannot publish into a replacement lease', async () => {
  const f = fixture({ deferMedia: true });
  await tick(); await f.internal.join();
  const originalLease = f.internal.state().lease;
  const pending = f.internal.mic();
  await tick();
  f.context.window.ihVoice.stopLocal();
  await f.internal.join();
  assert.notEqual(f.internal.state().lease, originalLease);
  f.resolveMedia();
  await pending;
  assert.equal(f.track.stopped, true);
  assert.equal(f.requests.filter(request => request.body?.action === 'publish').length, 0);
  assert.equal(f.internal.state().microphone, null);
});

test('An old receiver failure cannot close a newer lease receiver', async () => {
  const f = fixture({ speakers: true, deferReceive: true });
  await tick(); await f.internal.join(); await tick();
  const oldReceiver = f.internal.state().receiver;
  f.context.window.ihVoice.stopLocal();
  await f.internal.join(); await tick();
  const newReceiver = f.internal.state().receiver;
  assert.notEqual(newReceiver, oldReceiver);
  f.rejectReceive(); await tick();
  assert.equal(f.internal.state().receiver, newReceiver);
  assert.equal(newReceiver.connectionState, 'connected');
});

test('A failed same-lease receiver finishes its pending mutation before recovery allocates another session', async () => {
  const f = fixture({ speakers: true, deferReceive: true });
  await tick(); await f.internal.join(); await tick();
  f.pcs[0].connectionState = 'failed';
  f.pcs[0].dispatch('connectionstatechange');
  await f.internal.poll(); await tick();
  assert.equal(f.pcs.length, 1);
  f.rejectReceive(); await tick();
  await f.internal.poll(); await tick();
  assert.equal(f.pcs.length, 2);
  assert.equal(f.internal.state().receiver.connectionState, 'connected');
});

test('ICE gathering from an abandoned lease cannot answer on its replacement lease', async () => {
  const f = fixture({ speakers: true, deferGather: true });
  await tick(); await f.internal.join(); await tick();
  const oldReceiver = f.internal.state().receiver;
  const oldLease = f.internal.state().lease;
  f.context.window.ihVoice.stopLocal();
  await f.internal.join(); await tick();
  const newReceiver = f.internal.state().receiver;
  oldReceiver.iceGatheringState = 'complete';
  oldReceiver.dispatch('icegatheringstatechange');
  await tick();
  const answers = f.requests.filter(request => request.body?.action === 'answer');
  assert.equal(answers.length, 1);
  assert.notEqual(answers[0].lease, oldLease);
  assert.equal(f.internal.state().receiver, newReceiver);
});

test('A late publication response cleans up its original lease without stopping a newer microphone', async () => {
  const f = fixture({ deferPublish: true });
  await tick(); await f.internal.join();
  const oldLease = f.internal.state().lease;
  const oldMic = f.internal.mic(); await tick();
  f.context.window.ihVoice.stopLocal();
  await f.internal.join(); await f.internal.mic();
  const next = f.internal.state();
  assert.equal(next.microphone.enabled, true);
  f.resolvePublish(); await oldMic; await tick();
  assert.equal(f.track.stopped, true);
  assert.equal(f.internal.state().microphone, next.microphone);
  assert.equal(next.microphone.enabled, true);
  assert.equal(f.internal.state().publisher, next.publisher);
  const cleanup = f.requests.filter(request => request.body?.action === 'unpublish');
  assert.equal(cleanup.length, 1);
  assert.equal(cleanup[0].lease, oldLease);
});

test('A late join response is retired using its own lease without replacing a newer join', async () => {
  const f = fixture({ deferJoin: true });
  await tick();
  const originalJoin = f.internal.join(); await tick();
  f.context.window.ihVoice.stopLocal();
  await f.internal.join();
  const nextLease = f.internal.state().lease;
  f.resolveJoin(); await originalJoin;
  assert.equal(f.internal.state().lease, nextLease);
  const cleanup = f.requests.filter(request => request.body?.action === 'leave');
  assert.equal(cleanup.length, 1);
  assert.notEqual(cleanup[0].lease, nextLease);
});

test('A stalled voice HTTP request is aborted after 30 seconds', async () => {
  const f = fixture({ hangJoin: true, manualTimers: true });
  await tick();
  const join = f.internal.join(); await tick();
  const request = f.requests.find(value => value.body?.action === 'join');
  assert.equal(request.signal.aborted, false);
  f.fireTimeout(30000);
  await assert.rejects(join, /Ses hizmetine bağlantı kurulamadı/);
  assert.equal(request.signal.aborted, true);
  assert.equal(f.internal.state().lease, '');
});

for (const state of ['failed', 'closed']) {
test(`An established ${state} publisher stops its microphone and allows an explicit retry`, async () => {
  const f = fixture();
  await tick(); await f.internal.join(); await f.internal.mic();
  const scopeLease = f.internal.state().lease, pc = f.internal.state().publisher;
  pc.connectionState = state; pc.dispatch('connectionstatechange');
  assert.equal(f.track.stopped, true);
  assert.equal(f.internal.state().publisher, null);
  assert.equal(f.internal.state().microphone, null);
  assert.match(f.panel.innerHTML, /Mikrofon bağlantısı koptu\. Yeniden açabilirsin\./);
  assert.match(f.panel.innerHTML, /Mikrofonu aç/);
  await tick();
  const cleanup = f.requests.filter(request => request.body?.action === 'unpublish');
  assert.equal(cleanup.length, 1);
  assert.equal(cleanup[0].lease, scopeLease);
  assert.equal(f.getUserMediaCalls(), 1);
  await f.internal.mic();
  assert.equal(f.getUserMediaCalls(), 2);
  assert.equal(f.internal.state().microphone.enabled, true);
  assert.notEqual(f.internal.state().publisher, pc);
});
}

test('A late old publisher callback cannot stop a newer lease microphone', async () => {
  const f = fixture();
  await tick(); await f.internal.join(); await f.internal.mic();
  const old = f.internal.state().publisher;
  f.context.window.ihVoice.stopLocal();
  await f.internal.join(); await f.internal.mic();
  const next = f.internal.state();
  old.connectionState = 'failed'; old.dispatch('connectionstatechange'); await tick();
  assert.equal(f.internal.state().publisher, next.publisher);
  assert.equal(next.microphone.enabled, true);
  assert.equal(f.requests.filter(request => request.body?.action === 'unpublish').length, 0);
  assert.doesNotMatch(f.panel.innerHTML, /Mikrofon bağlantısı koptu/);
});

test('A transient publisher disconnect that recovers before the grace period preserves the microphone', async () => {
  const f = fixture({ manualTimers: true });
  await tick(); await f.internal.join(); await f.internal.mic();
  const pc = f.internal.state().publisher;
  pc.connectionState = 'disconnected'; pc.dispatch('connectionstatechange');
  pc.connectionState = 'connected'; pc.dispatch('connectionstatechange');
  f.fireTimeout(5000); await tick();
  assert.equal(f.internal.state().publisher, pc);
  assert.equal(f.track.stopped, false);
  assert.equal(f.track.enabled, true);
  assert.equal(f.requests.filter(request => request.body?.action === 'unpublish').length, 0);
});

test('A publisher still disconnected after five seconds stops without automatically recapturing audio', async () => {
  const f = fixture({ manualTimers: true });
  await tick(); await f.internal.join(); await f.internal.mic();
  const pc = f.internal.state().publisher;
  pc.connectionState = 'disconnected'; pc.dispatch('connectionstatechange');
  assert.equal(f.track.stopped, false);
  f.fireTimeout(5000); await tick();
  assert.equal(f.track.stopped, true);
  assert.equal(f.internal.state().publisher, null);
  assert.equal(f.getUserMediaCalls(), 1);
  assert.match(f.panel.innerHTML, /Mikrofonu aç/);
});

test('Late publisher cleanup cannot overwrite a replacement lease publication', async () => {
  const f = fixture({ deferUnpublish: true });
  await tick(); await f.internal.join(); await f.internal.mic();
  const old = f.internal.state().publisher;
  old.connectionState = 'failed'; old.dispatch('connectionstatechange'); await tick();
  f.context.window.ihVoice.stopLocal();
  await f.internal.join(); await f.internal.mic();
  const next = f.internal.state();
  f.resolveUnpublish(); await tick();
  assert.equal(f.internal.state().publisher, next.publisher);
  assert.equal(next.microphone.enabled, true);
  assert.match(f.panel.innerHTML, /Mikrofonu kapat/);
  assert.doesNotMatch(f.panel.innerHTML, /Mikrofon bağlantısı koptu/);
});

test('Leaving intentionally closes the publisher without showing a connection failure', async () => {
  const f = fixture();
  await tick(); await f.internal.join(); await f.internal.mic();
  await f.context.window.ihVoice.leave();
  assert.equal(f.internal.state().publisher, null);
  assert.equal(f.track.stopped, true);
  assert.equal(f.requests.filter(request => request.body?.action === 'unpublish').length, 0);
  assert.doesNotMatch(f.panel.innerHTML, /Mikrofon bağlantısı koptu/);
});

test('An autoplay rejection offers a gesture retry that starts playback without requesting a microphone', async () => {
  const f = fixture({ speakers: true, playFailures: 1 });
  await tick(); await f.internal.join(); await tick();
  f.emitTrack(); await tick();
  assert.equal(f.playCalls(), 1);
  assert.match(f.panel.innerHTML, /data-voice-action="play"/);
  f.clickVoice('play');
  assert.equal(f.playCalls(), 2, 'play() must run synchronously inside the click handler');
  await tick();
  assert.doesNotMatch(f.panel.innerHTML, /data-voice-action="play"/);
  assert.doesNotMatch(f.panel.innerHTML, /Sesin başlaması|Ses başlatılamadı/);
  assert.equal(f.getUserMediaCalls(), 0);
});

test('A failed playback retry keeps an actionable button without requesting a microphone', async () => {
  const f = fixture({ speakers: true, playFailures: 2 });
  await tick(); await f.internal.join(); await tick();
  f.emitTrack(); await tick();
  f.clickVoice('play'); await tick();
  assert.equal(f.playCalls(), 2);
  assert.match(f.panel.innerHTML, /data-voice-action="play"/);
  assert.match(f.panel.innerHTML, /Ses başlatılamadı\. Sesi başlat düğmesiyle yeniden dene\./);
  assert.equal(f.getUserMediaCalls(), 0);
});

test('An old playback rejection cannot paint an autoplay error into a replacement lease', async () => {
  const f = fixture({ speakers: true, deferPlayback: true });
  await tick(); await f.internal.join(); await tick();
  f.emitTrack(); await tick();
  f.context.window.ihVoice.stopLocal();
  await f.internal.join(); await tick();
  f.rejectPlayback(); await tick();
  assert.doesNotMatch(f.panel.innerHTML, /data-voice-action="play"/);
  assert.doesNotMatch(f.panel.innerHTML, /Sesin başlaması|Ses başlatılamadı/);
  assert.equal(f.getUserMediaCalls(), 0);
});
