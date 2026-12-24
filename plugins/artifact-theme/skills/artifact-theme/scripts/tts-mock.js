// 検査用の偽の tts。claude.ai の外では声が出ないので、claude.use("tts") の約束だけを真似る
// ページの中で動く関数。mode: ok（1行を少しの時間で読む）/ none（使えない表示）/ それ以外はその code で失敗する
module.exports = (mode) => {
  const calls = [], given = [], handlers = { state: [], line: [], pos: [] };
  let state = 'idle', q = [], paused = false, timer = 0, n = 0;
  const emit = (k, e) => handlers[k].slice().forEach((h) => h(e));
  const set = (s, reason) => { state = s; emit('state', reason ? { state: s, reason } : { state: s }); };
  const end = (code, reason) => { clearTimeout(timer); const jobs = new Set(q.map((l) => l.job)); q = []; paused = false; n = 0; jobs.forEach((j) => j.reject({ code, reason, message: code })); if (state !== 'idle') set('idle', reason); };
  const step = () => {
    if (paused || !q.length) return;
    const l = q[0];
    if (state !== 'speaking') set('speaking');
    emit('line', { line: n, id: l.id }); emit('pos', { ms: 0, line: n, id: l.id });
    calls.push({ said: l.text, id: l.id });
    timer = setTimeout(() => { q.shift(); n++; if (!q.some((x) => x.job === l.job)) l.job.resolve({ playedMs: 1 }); if (q.length) step(); else { n = 0; set('idle', 'completed'); } }, window.__ttsMs || 60);
  };
  const put = (name, what, o) => new Promise((resolve, reject) => {
    const lines = typeof what === 'string' ? [{ text: what }] : what;
    calls.push({ call: name, lines: lines.length, language: o && o.language, rate: o && o.rate, voice: o && o.voice });
    if (mode !== 'ok') return setTimeout(() => reject({ code: mode, message: mode, retryAfterMs: mode === 'rate_limited' ? 600000 : undefined }), 5);
    if (!lines.length || lines.length > 100 || lines.some((l) => !l.text || l.text.length > 2000 || (l.id || '').length > 64)) return reject({ code: 'invalid_argument', message: 'lines' });
    given.push(...lines.map((l) => l.text));
    if (name === 'speak' && state !== 'idle') end('stopped', 'replaced');
    const job = { resolve, reject }, idle = !q.length;
    lines.forEach((l) => q.push({ ...l, job }));
    if (idle) { set('starting'); timer = setTimeout(step, 20); }
  });
  const on = (k) => (h) => { handlers[k].push(h); return () => { handlers[k] = handlers[k].filter((x) => x !== h); }; };
  const tts = Object.freeze({
    speak: (w, o) => put('speak', w, o), add: (w, o) => put('add', w, o),
    stop: async () => { calls.push({ call: 'stop' }); end('stopped', 'stopped'); },
    pause: async () => { if (state === 'idle') return; paused = true; clearTimeout(timer); set('paused'); },
    resume: async () => { if (!paused) return; paused = false; step(); },
    setRate: async (r) => { calls.push({ call: 'setRate', rate: r }); },
    active: () => state !== 'idle', voices: async () => ['buttery', 'airy', 'glassy', 'rounded'], languages: async () => ['en', 'ja'],
    soundButton: async () => false, mute: async () => {}, onSound: () => () => {},
    onState: on('state'), onLine: on('line'), onPosition: on('pos'),
  });
  window.__tts = { calls, given, viewerStop: () => end('stopped', 'viewer_stopped') };
  const prev = window.claude || {};
  window.claude = { ...prev, use: async (name) => (name === 'tts' && mode !== 'none' ? tts : null) };
};
