/* 《淺晝》UI — DOM, audio, saves. Storage namespace: localStorage "qz1_" (separate from other games on this site). */
(function () {
'use strict';
const { Game, SLOTS, WEEK, PUBLIC, HIDDEN } = window.QZ;
const NS = 'qz1_';
const $ = s => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const Store = {
  get(k) { try { const v = localStorage.getItem(NS + k); return v ? JSON.parse(v) : null; } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(NS + k, JSON.stringify(v)); return true; } catch (e) { notify('存檔空間不足，請先匯出或刪除舊檔。'); return false; } },
  del(k) { try { localStorage.removeItem(NS + k); } catch (e) {} },
  keys() { const out = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(NS)) out.push(k.slice(NS.length)); } return out; }
};
let DATA = null, ASSETS = { bg: {}, ch: {}, cg: {} };
const _savedSet = Store.get('settings') || {};
const settings = Object.assign({ bgm: 0.5, mute: false, speed: 34, auto: 1.6, fs: 0, volMigrated: false, audioFix: false }, _savedSet);
const saveSettings = () => Store.set('settings', settings);
if (!settings.audioFix) {
  if (!settings.bgm || settings.bgm <= 0) settings.bgm = 0.5;
  settings.mute = false;
  settings.audioFix = true; saveSettings();
}
const persist = Object.assign({ endings: {}, cgs: {}, quotes: {}, seenScenes: {} }, Store.get('persist') || {});
const savePersist = () => Store.set('persist', persist);
// ---------------- layout: fixed 1280×720 stage, scaled + letterboxed ----------------
const V = { small: false, touch: false, scale: 1 };
function fit() {
  const g = $('#game'), safe = $('#safe');
  const cs = safe ? getComputedStyle(safe) : { paddingLeft: 0, paddingRight: 0, paddingTop: 0, paddingBottom: 0 };
  const l = parseFloat(cs.paddingLeft) || 0, r = parseFloat(cs.paddingRight) || 0, tp = parseFloat(cs.paddingTop) || 0, b = parseFloat(cs.paddingBottom) || 0;
  const W = Math.max(1, window.innerWidth - l - r), H = Math.max(1, window.innerHeight - tp - b);
  const s = Math.min(W / 1280, H / 720); V.scale = s;
  g.style.transform = `translate(${(l + (W - 1280 * s) / 2).toFixed(2)}px, ${(tp + (H - 720 * s) / 2).toFixed(2)}px) scale(${s.toFixed(5)})`;
  $('#frame').classList.toggle('portrait', window.innerHeight > window.innerWidth * 1.05);
  setTimeout(() => { try { relayoutPage(); fitChoices(); } catch (e) {} }, 0);
  const coarse = window.matchMedia('(pointer: coarse)').matches;
  const small = coarse && Math.min(screen.width, screen.height) < 600;
  if (small !== V.small || coarse !== V.touch) {
    V.small = small; V.touch = coarse;
    g.classList.toggle('small', small); g.classList.toggle('touch', coarse);
    buildQuick();
  }
}
// ---------------- audio: autoplay on load; if blocked, first gesture calls play() synchronously ----------------
const Snd = {
  ctx: null, els: [], gains: [], wired: false, i: 0, url: null, wanted: null, armed: true,
  makeEl(node) {
    const a = node || new Audio();
    a.loop = true; a.preload = 'auto'; a.playsInline = true; a.autoplay = true;
    try { a.setAttribute('playsinline', ''); a.setAttribute('webkit-playsinline', 'true'); a.setAttribute('autoplay', ''); } catch (e) {}
    a.volume = this.level();
    return a;
  },
  init() {
    if (this.els.length) return;
    const a0 = this.makeEl(document.getElementById('qz-bgm-0'));
    const a1 = this.makeEl(document.getElementById('qz-bgm-1'));
    this.els = [a0, a1];
    this.gains = [null, null];
    if (!a0.src) a0.src = 'audio/title.mp3';
  },
  level() { return settings.mute ? 0 : Math.max(0, Math.min(1, settings.bgm || 0.5)); },
  setGain(idx, to) {
    const g = this.gains[idx], a = this.els[idx];
    if (g && this.ctx) { const t0 = this.ctx.currentTime; g.gain.cancelScheduledValues(t0); g.gain.setValueAtTime(to, t0); }
    if (a) a.volume = Math.max(0, Math.min(1, to));
  },
  // fromGesture: only then create/resume AudioContext. Load-time autoplay uses the element alone.
  // play() and resume() are called synchronously. No await, no setTimeout.
  unlock(fromGesture) {
    this.init();
    if (fromGesture) {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        try { this.ctx = AC ? new AC() : null; } catch (e) { this.ctx = null; }
      }
      if (this.ctx && this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) {} }
      if (this.ctx && !this.wired) {
        this.wired = true;
        for (let k = 0; k < 2; k++) {
          try {
            const src = this.ctx.createMediaElementSource(this.els[k]);
            const g = this.ctx.createGain();
            g.gain.value = this.level();
            src.connect(g).connect(this.ctx.destination);
            this.gains[k] = g;
          } catch (e) { this.gains[k] = this.gains[k] || null; }
        }
      }
    }
    this.setGain(this.i, this.level());
    const name = this.wanted || 'title';
    const a = this.els[this.i];
    const url = 'audio/' + name + '.mp3';
    if (this.url !== url) { a.src = url; this.url = url; try { a.currentTime = 0; } catch (e) {} }
    const pr = a.play();
    if (pr && pr.then) {
      pr.then(() => { this.disarm(); }).catch(() => {});
    } else {
      this.disarm();
    }
  },
  disarm() {
    if (!this.armed) return;
    this.armed = false;
    GESTURES.forEach(ev => document.removeEventListener(ev, onGesture, gestureOpts(ev)));
  },
  play(name) {
    if (!name) return;
    this.wanted = name;
    this.init();
    const url = 'audio/' + name + '.mp3';
    if (this.ctx && this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) {} }
    if (this.url === url) {
      this.setGain(this.i, this.level());
      const pr = this.els[this.i].play();
      if (pr && pr.then) pr.then(() => this.disarm()).catch(() => {});
      return;
    }
    const old = this.i, oldEl = this.els[old];
    try { oldEl.pause(); } catch (e) {}
    this.setGain(old, 0);
    this.i = 1 - old; this.url = url;
    const a = this.els[this.i]; a.src = url; try { a.currentTime = 0; } catch (e) {}
    this.setGain(this.i, this.level());
    const pr = a.play();
    if (pr && pr.then) pr.then(() => this.disarm()).catch(() => {});
  },
  apply() { this.setGain(this.i, this.level()); },
  toggle() {
    settings.mute = !settings.mute; saveSettings();
    this.apply();
    if (!settings.mute && this.wanted) this.play(this.wanted);
  }
};
const GESTURES = ['touchstart', 'touchend', 'pointerdown', 'click', 'keydown'];
function gestureOpts(ev) { return ev.indexOf('touch') === 0 ? { capture: true, passive: true } : true; }
function onGesture() {
  Snd.unlock(true);
}
// ---------------- placeholders (formal art pending style approval) ----------------
const BGPAL = {
  hall: ['#c9c2b4', '#8d8a86', '#4b4d58'], arena: ['#d8c7a2', '#a38e6c', '#5b5048'], under: ['#56535a', '#34333b', '#1c1c22'], green: ['#cfe0c6', '#86a78a', '#3f5a4b'],
  lib: ['#b8a487', '#7c6a55', '#3a3029'], mess: ['#e1cfae', '#a98f6a', '#5c4a3a'], dorm: ['#cbbfae', '#8a7f74', '#3c3a40'], barr: ['#a59a8a', '#6b645c', '#33302e'],
  first: ['#d9dbe2', '#9aa0b0', '#4e5466'], clinic: ['#eef0f2', '#c3c9cf', '#7d8792'], star: ['#3b4a6b', '#1f2a44', '#0e1424'], mist: ['#9aa6b4', '#5c6878', '#262d3a'],
  well: ['#a9b49a', '#6d7663', '#33382f'], dock: ['#c7b39a', '#7f735f', '#3a3a3e'], tower: ['#d6d4cf', '#9b9a96', '#4a4a52'], archive: ['#b9ac93', '#7a6e5a', '#3a342c'],
  chapel: ['#9fb0d0', '#6b6a94', '#2e2c48'], bridge: ['#c4d2de', '#7f93a6', '#2c3846'], stable: ['#c3a780', '#86694a', '#3e3024'], bath: ['#d8d6d0', '#9fa3a6', '#565d66'],
  memo: ['#d3cfc6', '#9a958c', '#4d4a46'], room: ['#d4c7b4', '#8f8476', '#3a3640'], mujing: ['#5a5a6a', '#2c2c3a', '#111118'], capital: ['#cfc7b8', '#8d8a90', '#3e4252'],
  road: ['#33384a', '#1c2030', '#0a0c14'], cart: ['#6a6058', '#3c3632', '#1e1a18'], lantern: ['#e8b878', '#9a6a5a', '#2c2238'], hub: ['#cdd3db', '#8e9aaa', '#3d4658'], black: ['#111', '#0a0a0a', '#000']
};
const BGNAME = { room: '宿舍房間', mujing: '暮井', capital: '帝都阿爾特', road: '夜路', cart: '馬車', lantern: '入學燈會', hub: '緘律學院', black: '' };
function slotTint() { const s = engine && engine.S; if (!s) return ''; return s.slot === 2 ? 'linear-gradient(180deg, rgba(10,14,32,.55), rgba(10,14,32,.35)),' : s.slot === 1 ? 'linear-gradient(180deg, rgba(255,200,140,.10), rgba(255,180,120,.06)),' : ''; }
function bgFile(id) {
  const a = ASSETS && ASSETS.bg;
  if (!a) return null;
  const aliases = { room: 'dorm' };
  const key = a[id] || a[id + '-night'] ? id : (aliases[id] || id);
  const slot = engine && engine.S && engine.S.slot;
  if (slot === 2 && a[key + '-night']) return a[key + '-night'];
  return a[key] || null;
}
function setBg(id) {
  const b = $('#bg');
  b.innerHTML = '';
  const file = bgFile(id);
  const night = engine && engine.S && engine.S.slot === 2 && !['star', 'road', 'mujing', 'black', 'under', 'mist'].includes(id);
  if (file) {
    const overlay = (night && !(ASSETS.bg && ASSETS.bg[id + '-night'])) ? 'linear-gradient(180deg, rgba(8,12,30,.45), rgba(8,12,30,.28)),' : '';
    b.style.background = overlay + 'url("img/bg/' + file + '") center/cover no-repeat';
    return;
  }
  const p = BGPAL[id] || BGPAL.hub;
  b.style.background = (night ? 'linear-gradient(180deg, rgba(8,12,30,.62), rgba(8,12,30,.45)),' : slotTint()) + 'radial-gradient(ellipse at 30% 20%, ' + p[0] + ', transparent 60%), linear-gradient(180deg, ' + p[0] + ' 0%, ' + p[1] + ' 55%, ' + p[2] + ' 100%)';
  const nm = (DATA.locs[id] && DATA.locs[id].n) || BGNAME[id] || '';
  if (nm) b.appendChild(el('div', 'ph-name', esc(nm)));
  const art = el('div', 'ph-art'); art.style.background = 'repeating-linear-gradient(90deg, transparent 0 140px, rgba(255,255,255,.035) 140px 146px)'; b.appendChild(art);
}
function silSVG(color) {
  return `<svg viewBox="0 0 360 640" width="360" height="640" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".0"/><stop offset=".25" stop-color="${color}" stop-opacity=".55"/><stop offset="1" stop-color="${color}" stop-opacity=".85"/></linearGradient></defs><ellipse cx="180" cy="150" rx="62" ry="74" fill="url(#g)"/><path d="M60 640 C60 420 100 300 180 290 C260 300 300 420 300 640 Z" fill="url(#g)"/></svg>`;
}
// 立繪：和《燈火未眠》相同——站位用百分比、說話的人亮、其他人變暗；同一個人換表情不重新淡入
const SPR_POS = { 1: [50], 2: [30, 70], 3: [20, 50, 80] };
const SPR_NODES = {};
function renderSprites(list, g) {
  const box = $('#sprites');
  const ch = (ASSETS && ASSETS.ch) || {};
  const disp = g && g.S && g.S.display;
  const focus = disp ? disp.focus || '' : '';
  const want = list.filter(([c]) => ch[c] || DATA.chars[c]);
  const ids = want.map(x => x[0]);
  for (const id of Object.keys(SPR_NODES)) if (!ids.includes(id)) { const n = SPR_NODES[id]; delete SPR_NODES[id]; n.classList.remove('on'); setTimeout(() => n.remove(), 400); }
  const pos = SPR_POS[want.length] || SPR_POS[3];
  want.forEach(([c, pose], i) => {
    const d = DATA.chars[c];
    const file = (pose && ch[c + '_' + pose]) || ch[c] || ch[c + '_neutral'];
    let n = SPR_NODES[c];
    if (!n) {
      n = el('div', 'spr'); n.dataset.c = c; box.appendChild(n); SPR_NODES[c] = n;
      n.style.left = pos[i] + '%';
      requestAnimationFrame(() => requestAnimationFrame(() => n.classList.add('on')));
    }
    if (file) {
      let img = n.querySelector('img');
      if (!img) { n.innerHTML = ''; img = document.createElement('img'); img.alt = ''; n.appendChild(img); }
      const src = 'img/ch/' + file; if (img.dataset.src !== src) { img.dataset.src = src; img.src = src; }
    } else if (!n.querySelector('.sil')) n.innerHTML = `<div class="sil">${silSVG(d.color)}</div><div class="nm">${esc(g ? g.charName(c) : d.n)}</div>`;
    n.style.left = pos[i] + '%';
    n.classList.toggle('dim', !!focus && focus !== c && ids.includes(focus));
  });
  box.classList.toggle('many', want.length > 2);
}
function clearSprites() { for (const id of Object.keys(SPR_NODES)) { SPR_NODES[id].remove(); delete SPR_NODES[id]; } $('#sprites').innerHTML = ''; }
function setWeather(wx) { const w = $('#weather'); w.className = wx === '雨' ? 'rain' : wx === '雪' ? 'snow' : wx === '風' ? 'wind' : ''; }
// ---------------- notify / modal ----------------
function notify(t) { const n = $('#notify'); const d = el('div', '', esc(t)); n.appendChild(d); setTimeout(() => d.remove(), 2600); while (n.children.length > 3) n.firstChild.remove(); }
function modal(msg, btns) {
  return new Promise(res => {
    $('#md-msg').textContent = msg; const b = $('#md-btns'); b.innerHTML = '';
    btns.forEach((t, i) => { const x = el('button', '', esc(t)); x.onclick = e => { e.stopPropagation(); $('#modal').classList.add('hidden'); res(i); }; b.appendChild(x); });
    $('#modal').classList.remove('hidden');
  });
}
// ---------------- game io ----------------
let engine = null, token = 0;
const T = { mode: '', auto: false, skip: false, toChoice: false, log: [], snapFn: null, hubSnap: null, lastChoice: null };
const dead = () => new Promise(() => {});
function show(id, on) { $(id).classList.toggle('hidden', !on); }
function clockText() { const S = engine.S; const wk = (S.day - 4 + 700) % 7; const f = engine.festival(); return `第${S.day}日・週${WEEK[wk]}・${SLOTS[S.slot]}<em>${S.wx}${f ? '・' + f.n : ''}${engine.examWeek() ? '・考核週' : ''}</em>`; }
function updHud() { if (!engine) return; $('#datechip').innerHTML = clockText(); $('#mailbadge').classList.toggle('on', engine.S.letters.some(l => !l.read)); setWeather(engine.S.wx); const sp = $('#btn-skip-pro'); if (sp) { const showSkip = engine.S.day < 4 && !engine.S.flags.skipped_prologue && !engine.S.done.ch1_enroll; show('#btn-skip-pro', showSkip); } }
function waitTap(target) {
  return new Promise(res => {
    const h = e => { if (e.target.closest('#quick,#hud,#gmenu,#modal,button')) return; e.preventDefault && e.preventDefault(); document.removeEventListener('pointerup', h, true); res(); };
    setTimeout(() => document.addEventListener('pointerup', h, true), 30);
  });
}

// ---------------- dialogue paging ----------------
// A line that does not fit the text box is split into pages, measured at runtime against the real box.
const PG = { closers: '」』\uFF09”’〕】》〉', enders: '。！？…⋯～', soft: '，、；：', openers: '「『\uFF08“‘〔【《〈' };
const PG_NOSTART = PG.closers + '，。、！？；：…⋯—～.,!?;:\u0029';
function textLimit() {
  // lines that fit between the top of #text and the quick bar, in game units
  const tx = $('#text'), m = $('#textm'), q = $('#quick');
  const cs = getComputedStyle(m); const lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) * 1.6);
  const win = $('#window'); const sc = V.scale || 1;
  // make the window tall enough for three lines above the quick bar (bigger font, touch-sized buttons), up to a cap
  win.style.height = '';
  if (q && !q.classList.contains('hidden')) {
    const qh = q.getBoundingClientRect().height / sc, fsz = parseFloat(cs.fontSize);
    const need = Math.ceil(tx.offsetTop + 3 * lh - (lh - fsz) / 2 + qh + 8);
    if (need > win.clientHeight) win.style.height = Math.min(need, 330) + 'px';
  }
  let avail = win.clientHeight - tx.offsetTop - 6;
  if (q && !q.classList.contains('hidden')) {
    const qr = q.getBoundingClientRect(), tr = tx.getBoundingClientRect();
    if (qr.height > 0 && tr.height >= 0) { const a = (qr.top - tr.top) / sc; if (a > 0 && a < avail) avail = a; }
  }
  const lines = Math.max(2, Math.min(5, Math.floor((avail + (lh - parseFloat(cs.fontSize)) / 2) / lh)));
  return { lines, h: lines * lh + 1 };
}
function pgFits(m, str, lim) { m.textContent = str; return m.scrollHeight <= lim.h; }
function pgBreak(full, off, lim, inner) {
  // returns the end index (exclusive) of the page that starts at off
  const m = $('#textm'); m.classList.toggle('inner', !!inner);
  const rest = full.slice(off);
  if (pgFits(m, rest, lim)) return full.length;
  let lo = 1, hi = rest.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (pgFits(m, rest.slice(0, mid), lim)) lo = mid; else hi = mid - 1; }
  let n = lo;
  // when only a little spills over, split nearer the middle so the last page is not a stub
  if (rest.length - n < Math.max(6, n * 0.3)) n = Math.max(1, Math.min(n, Math.ceil(rest.length * 0.62)));
  const ok = b => b > 0 && b < rest.length && PG_NOSTART.indexOf(rest[b]) < 0 && PG.openers.indexOf(rest[b - 1]) < 0
    && !(/[A-Za-z0-9]/.test(rest[b - 1]) && /[A-Za-z0-9]/.test(rest[b]))
    && !(rest[b - 1] === rest[b] && '…—⋯'.indexOf(rest[b]) >= 0) && rest[b - 1] !== '\n' + '';
  const tier = (set, min) => { for (let b = n; b >= Math.max(1, Math.ceil(n * min)); b--) if (set.indexOf(rest[b - 1]) >= 0 && ok(b)) return b; return 0; };
  let b = tier(PG.enders + PG.closers, 0.3) || tier(PG.soft + ' \n', 0.45);
  if (!b) { for (let k = n; k >= Math.ceil(n * 0.6); k--) if (ok(k)) { b = k; break; } }
  if (!b) b = n;
  return off + b;
}
function paginate(full, inner) {
  const lim = textLimit(), out = []; let off = 0, guard = 0;
  while (off < full.length && guard++ < 400) { const e = pgBreak(full, off, lim, inner); out.push(full.slice(off, e)); off = e; }
  return out;
}
// the page currently on screen, so a resize / rotation / font-size change can re-split it without losing the place
const PAGE = { full: '', off: 0, end: 0, inner: false, typing: false, shown: 0 };
function relayoutPage() {
  if (!PAGE.full || $('#window').classList.contains('hidden')) return;
  const e = pgBreak(PAGE.full, PAGE.off, textLimit(), PAGE.inner);
  if (e === PAGE.end) return;
  PAGE.end = e;
  if (!PAGE.typing) { $('#text').textContent = PAGE.full.slice(PAGE.off, e); setCtc(); }
}
function setCtc() {
  const c = $('#ctc'); if (!c) return;
  const more = PAGE.end < PAGE.full.length;
  c.textContent = more ? '▼ 續' : '▼';
  c.dataset.more = more ? '1' : '0';
}
function applyFontScale() { const k = settings.fs === 1 ? 1.14 : settings.fs === -1 ? 0.9 : 1; $('#game').style.setProperty('--tfs', k); relayoutPage(); }
// keep the choice list below its prompt and inside the screen; scroll when it is too tall
function fitChoices() {
  const c = $('#choices'); if (!c || c.classList.contains('hidden')) return;
  const l = $('#clist'), p = $('#cprompt'), sc = V.scale || 1;
  if (!p.textContent || c.classList.contains('noprompt')) l.style.top = ''; else {
    const cr = c.getBoundingClientRect(), pr = p.getBoundingClientRect();
    const top = Math.ceil((pr.bottom - cr.top) / sc) + 14; l.style.top = Math.max(top, 0) + 'px';
  }
  l.classList.remove('over'); l.classList.toggle('over', l.scrollHeight > l.clientHeight + 1);
  l.scrollTop = 0;
}
function makeIO(my) {
  const alive = () => my === token;
  return {
    error(m) { console.warn(m); },
    notify(t) { if (alive()) notify(t); },
    async say(line, snapFn) {
      if (!alive()) return dead();
      T.snapFn = snapFn; T.hubSnap = null;
      if (snapFn) rbPush(false, snapFn());
      show('#window', true); show('#quick', true); show('#hubpanel', false); show('#hud', true); updHud();
      const win = $('#window'); win.classList.remove('done'); win.classList.toggle('narr', !line.who);
      const nb = $('#namebox'); $('#who').textContent = line.who || ''; nb.classList.toggle('empty', !line.who);
      const tx = $('#text'); tx.classList.toggle('inner', line.kind === 'i');
      T.log.push(line); if (T.log.length > 150) T.log.shift();
      const full = line.text; tx.textContent = '';
      Object.assign(PAGE, { full, off: 0, end: 0, inner: line.kind === 'i', typing: false });
      const rushing = T.skip || T.toChoice;
      if (rushing) {
        const pg = paginate(full, PAGE.inner); tx.textContent = pg[pg.length - 1] || ''; win.classList.add('done'); PAGE.full = '';
        await sleep(30); if (!alive()) return dead(); return;
      }
      while (PAGE.off < full.length) {
        PAGE.end = pgBreak(full, PAGE.off, textLimit(), PAGE.inner); PAGE.typing = true; setCtc(); win.classList.remove('done');
        let done = false, i = 0;
        const skipTap = e => { if (e.target.closest('#quick,#hud,#gmenu,#modal,button')) return; done = true; };
        document.addEventListener('pointerdown', skipTap, true);
        const spd = Math.max(5, 70 - settings.speed);
        tx.textContent = '';
        while (!done && PAGE.off + i < PAGE.end) { i++; tx.textContent = full.slice(PAGE.off, Math.min(PAGE.end, PAGE.off + i)); await sleep(spd); if (!alive()) { document.removeEventListener('pointerdown', skipTap, true); return dead(); } if (T.skip || T.toChoice) done = true; }
        document.removeEventListener('pointerdown', skipTap, true);
        PAGE.typing = false; tx.textContent = full.slice(PAGE.off, PAGE.end); setCtc(); win.classList.add('done');
        if (!alive()) return dead();
        const pageLen = PAGE.end - PAGE.off;
        if (T.auto) { await Promise.race([sleep(600 + pageLen * 55 * settings.auto), waitTap()]); }
        else await waitTap();
        if (!alive()) return dead();
        if (T.skip || T.toChoice) { const pg = paginate(full.slice(PAGE.off), PAGE.inner); PAGE.off = full.length; tx.textContent = pg[pg.length - 1] || ''; break; }
        PAGE.off = PAGE.end;
      }
      PAGE.full = '';
      if (!alive()) return dead();
    },
    choiceSnap(s) { T.lastChoice = s; rbPush(true, s); },
    async choose(prompt, opts) {
      if (!alive()) return dead();
      T.skip = false; T.toChoice = false; syncQuick();
      T.snapFn = () => T.lastChoice;
      return new Promise(res => {
        $('#cprompt').textContent = prompt || ''; const l = $('#clist'); l.innerHTML = '';
        const beat = opts.length > 1 && opts.every(o => o.t.includes('｜'));
        l.classList.toggle('many', beat && opts.length > 4);
        opts.forEach((o, k) => { const bt = beat ? o.t.split('｜') : null; const b = el('button', beat ? 'beat' : '', bt ? '<b>' + esc(bt[0]) + '</b><span>' + esc(bt.slice(1).join('｜')) + '</span>' : (o.lie ? '<span class="lie">小謊</span>' : '') + esc(o.t)); b.onclick = e => { e.stopPropagation(); Snd.unlock(); show('#choices', false); res(k); }; l.appendChild(b); });
        $('#choices').classList.toggle('noprompt', !prompt);
        show('#window', !beat); $('#window').classList.add('done');
        show('#choices', true); show('#quick', true);
        fitChoices();
      });
    },
    async bg(id) { if (!alive()) return dead(); setBg(id); await sleep(T.skip ? 0 : 200); },
    bgm(n) { if (alive()) Snd.play(n); },
    show(list, g) { if (alive()) renderSprites(list, g); },
    async cg(id, cap) {
      if (!alive()) return dead();
      const c = $('#cg');
      if (!id || id === 'none') { c.classList.add('hidden'); c.innerHTML = ''; return; }
      const file = typeof ASSETS.cg[id] === 'string' ? ASSETS.cg[id] : (ASSETS.cg[id] && ASSETS.cg[id].file);
      c.innerHTML = file ? `<img src="img/cg/${file}" alt="" style="width:100%;height:100%;object-fit:cover">` : `<div class="cgph"><b>CG</b><div>${esc(cap || '')}</div></div>`;
      c.classList.remove('hidden'); savePersist();
    },
    async title(t) {
      if (!alive()) return dead();
      const parts = t.split('｜'); $('#titlecard .tc-in').innerHTML = parts.length > 1 ? `<small>${esc(parts[0])}</small>${esc(parts[1])}` : esc(t);
      show('#window', false); show('#quick', false); show('#titlecard', true); await sleep(900); await waitTap(); show('#titlecard', false);
      if (!alive()) return dead();
    },
    clock(g) { if (alive()) updHud(); },
    async fx(n) { if (!alive()) return dead(); if (n === 'black') { setBg('black'); } await sleep(300); },
    async wait(ms) { await sleep(T.skip ? 0 : ms); },
    autosave(g) {
      if (!alive()) return;
      for (let i = 3; i > 1; i--) { const r = Store.get('auto' + (i - 1)); if (r) Store.set('auto' + i, r); }
      saveTo('auto1', g.snapshot());
    },
    async hub(spec, g) { if (!alive()) return dead(); return hubUI(spec, g, alive); },
    async dayEnd(e, g) {
      if (!alive()) return dead();
      T.skip = false; setQuick();
      const d = $('#diarycard'); show('#window', false); show('#quick', false); show('#hubpanel', false);
      d.innerHTML = `<div class="dc-page"><h3>第${e.d}日・${esc(e.wx)}・日記</h3>${e.lines.map(x => `<p>${esc(x)}</p>`).join('')}${e.tail ? `<p class="tail">${esc(e.tail)}</p>` : ''}<div class="tap">輕觸繼續</div></div>`;
      show('#diarycard', true); await sleep(700); await waitTap(); show('#diarycard', false); savePersist();
      if (!alive()) return dead();
      updHud();
    },
    async finished(id) {
      if (!alive()) return dead();
      const e = DATA.endings.find(x => x.id === id);
      savePersist();
      $('#titlecard .tc-in').innerHTML = `<small>結局</small>${esc(e ? e.title : id)}<small style="margin-top:30px">目前為第一版，第二章以後的正式劇情還在製作中。</small>`;
      show('#window', false); show('#quick', false); show('#hud', false); show('#titlecard', true); await sleep(1200); await waitTap(); show('#titlecard', false);
      toTitle();
    }
  };
}
// ---------------- hub (free action) ----------------
function hubUI(spec, g, alive) {
  T.skip = false; setQuick();
  T.hubSnap = g.snapshot(); T.snapFn = () => T.hubSnap;
  show('#window', false); show('#quick', false); show('#hud', true); updHud();
  setBg('hub'); renderSprites([], g); show('#cg', false);
  Snd.play(g.S.wx === '雨' ? 'memory' : spec.fest && spec.fest.n === '入學燈會' && g.S.slot === 2 ? 'lantern' : ['morning', 'afternoon', 'evening'][g.S.slot]);
  const P = $('#hubpanel'); show('#hubpanel', true);
  return new Promise(res => {
    const done = a => { show('#hubpanel', false); res(a); };
    const head = (t, sub) => `<div class="hub-h">${esc(t)}${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
    const back = (fn) => { const b = el('button', 'hub-back', '返回'); b.onclick = e => { e.stopPropagation(); fn(); }; return b; };
    function root() {
      const hint = spec.load >= 70 ? '指尖冷得不像話。今天也許該早點休息。' : spec.load >= 40 ? '有點累，可是還撐得住。' : '';
      const sk = spec.skills || { sense: 0, channel: 0, vigor: 5 };
      const skline = `感知 ${sk.sense||0}　疏導 ${sk.channel||0}　體力 ${sk.vigor||0}　勇氣 ${spec.courage||0}`;
      P.innerHTML = head(`${SLOTS[spec.slot]}要做什麼？`, (hint ? hint + '　' : '') + skline);
      const grid = el('div', 'hub-grid acts');
      spec.acts.forEach(a => {
        const b = el('button', 'hcard' + (a.k === 'date' || a.k === 'fest' ? ' hl' : ''), `<b>${esc(a.label)}</b><span>${esc(a.sub || '')}</span>`);
        b.onclick = e => { e.stopPropagation(); Snd.unlock();
          if (a.k === 'wander') return locs(l => nightAsk(l));
          if (a.k === 'visit' || a.k === 'find') return people(spec.findable, '去見誰？', c => done({ k: 'visit', c }));
          if (a.k === 'guide') { if (spec.load >= 70) { notify('手太冷了，今天疏導不了。'); return; } return people(spec.guideable, '替誰疏導？', c => done({ k: 'guide', c })); }
          done({ k: a.k });
        };
        grid.appendChild(b);
      });
      P.appendChild(grid);
    }
    function locs(cb, title) {
      P.innerHTML = head(title || '去哪裡？', '地點不會告訴我誰在那裡');
      const grid = el('div', 'hub-grid');
      spec.locs.forEach(L => { const b = el('button', 'hcard' + (L.closed ? ' dim' : ''), `<b>${esc(L.n)}</b><span>${esc(L.mood)}</span>`); b.onclick = e => { e.stopPropagation(); cb(L.id); }; grid.appendChild(b); });
      P.appendChild(grid); P.appendChild(back(root));
    }
    function people(list, title, cb) {
      P.innerHTML = head(title);
      const grid = el('div', 'hub-grid');
      if (!list.length) P.appendChild(el('div', 'hub-note', '還沒有可以這樣做的人。'));
      list.forEach(c => { const d = DATA.chars[c]; const b = el('button', 'hcard', `<b>${esc(g.charName(c))}</b><span>${esc(g.S.flags[d.alias ? d.alias.flag : 'x'] || !d.alias ? d.role : '？')}</span>`); b.onclick = e => { e.stopPropagation(); cb(c); }; grid.appendChild(b); });
      P.appendChild(grid); P.appendChild(back(root));
    }
    function nightAsk(loc) {
      if (!g.needsCompanionAsk(loc)) return done({ k: 'wander', loc });
      const comps = g.companions();
      P.innerHTML = head('夜路', '天黑了。要一個人走，還是找人陪？');
      const grid = el('div', 'hub-grid');
      const solo = el('button', 'hcard', '<b>一個人走</b><span>數著自己的腳步。也許會遇到什麼——好的或不好的。</span>'); solo.onclick = e => { e.stopPropagation(); done({ k: 'wander', loc }); }; grid.appendChild(solo);
      comps.forEach(c => { const b = el('button', 'hcard', `<b>請${esc(g.charName(c))}陪</b><span>兩個人的腳步聲。……可能會被誰看見。</span>`); b.onclick = e => { e.stopPropagation(); done({ k: 'wander', loc, comp: c }); }; grid.appendChild(b); });
      P.appendChild(grid); P.appendChild(back(root));
    }
    root();
  });
}
// ---------------- saves ----------------
function meta(snap) { const S = snap; const where = S.display && S.display.bg && DATA.locs[S.display.bg] ? DATA.locs[S.display.bg].n : ''; return { day: S.day, slot: S.slot, ch: S.chapter, ts: Date.now(), where, name: S.name }; }
function saveTo(key, snap) { if (!snap) return false; return Store.set(key, { meta: meta(snap), snap }); }
function currentSnap() { if (!engine) return null; if (T.snapFn) return T.snapFn(); return engine.snapshot(); }
const CHN = ['序章', '第一章', '第二章', '第三章', '第四章', '終章'];
function slotLabel(r) { if (!r) return '<b>尚無存檔</b>'; const m = r.meta, d = new Date(m.ts); return `<b>${CHN[m.ch] || ''}・第${m.day}日 ${SLOTS[m.slot]}</b>${esc(m.where || '')}<br><span style="opacity:.6">${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}</span>`; }
function startFrom(snap, opt) {
  if (!(opt && opt.keepRB)) RB.length = 0;
  token++; const my = token;
  engine = new Game(DATA, makeIO(my), persist); engine.restore(snap);
  T.log = []; T.auto = false; T.skip = false; T.toChoice = false; syncQuick();
  $('#mainmenu').classList.add('hidden'); show('#gmenu', false); show('#choices', false); show('#diarycard', false); show('#titlecard', false);
  $('#text').textContent = ''; $('#who').textContent = ''; $('#namebox').classList.add('empty'); show('#window', false);
  const S = engine.S; setBg(S.display.bg || 'hub'); clearSprites(); renderSprites(S.display.show || [], engine);
  { const c = $('#cg'); const cg = S.display.cg; if (cg && cg[0]) { const file = typeof ASSETS.cg[cg[0]] === 'string' ? ASSETS.cg[cg[0]] : (ASSETS.cg[cg[0]] && ASSETS.cg[cg[0]].file); c.innerHTML = file ? `<img src="img/cg/${file}" alt="" style="width:100%;height:100%;object-fit:cover">` : `<div class="cgph"><b>CG</b><div>${esc(cg[1] || '')}</div></div>`; c.classList.remove('hidden'); } else { c.classList.add('hidden'); c.innerHTML = ''; } } if (S.display.bgm) Snd.play(S.display.bgm); updHud(); show('#hud', true);
  engine.run().catch(err => { console.error(err); notify('發生錯誤：' + err.message); });
}
function newGame(name, nick, skip) {
  token++; const my = token;
  engine = new Game(DATA, makeIO(my), persist); engine.fresh(name, nick);
  if (skip) engine.skipPrologue();
  T.log = []; T.auto = false; T.skip = false; T.toChoice = false; RB.length = 0; buildQuick();
  $('#mainmenu').classList.add('hidden'); show('#namein', false); clearSprites(); show('#cg', false);
  if (skip) { const S = engine.S; setBg(S.display.bg || 'capital'); if (S.display.bgm) Snd.play(S.display.bgm); updHud(); show('#hud', true); }
  engine.run().catch(err => { console.error(err); notify('發生錯誤：' + err.message); });
}
function skipPrologueNow() {
  if (!engine || engine.S.flags.skipped_prologue || engine.S.day >= 4) return;
  engine.skipPrologue();
  show("#cg", false); show("#choices", false); show("#window", false); show("#titlecard", false);
  startFrom(engine.snapshot());
}
function toTitle() {
  token++; engine = null; T.snapFn = null; RB.length = 0; T.toChoice = false;
  ['#window', '#quick', '#hud', '#choices', '#hubpanel', '#gmenu', '#diarycard', '#titlecard', '#cg'].forEach(s => show(s, false));
  clearSprites(); setWeather('');
  $('#mainmenu').classList.remove('hidden'); refreshTitle(); Snd.play('title');
}
function refreshTitle() { $('#mm-cont').disabled = !latestSave(); }
function latestSave() { let best = null; for (const k of Store.keys()) { if (!/^(slot|auto|quick)/.test(k)) continue; const r = Store.get(k); if (r && r.meta && (!best || r.meta.ts > best.meta.ts)) best = r; } return best; }
// ---------------- game menu ----------------
const TABS = [['rel', '關係'], ['note', '手帳'], ['diary', '日記'], ['mail', '信箱'], ['quote', '語錄'], ['log', '回顧'], ['save', '存檔'], ['load', '讀檔'], ['gallery', '圖鑑'], ['settings', '設定'], ['data', '匯入匯出'], ['credits', '製作人員'], ['back', '上個選項'], ['title', '回標題']];
function openGM(tab, fromTitle) {
  const nav = $('#gm-nav'); nav.innerHTML = '';
  const tabs = fromTitle ? TABS.filter(t => ['load', 'gallery', 'settings', 'data', 'credits'].includes(t[0])) : TABS;
  tabs.forEach(([k, n]) => { const b = el('button', '', n); b.dataset.k = k; b.onclick = e => { e.stopPropagation(); renderTab(k, fromTitle); }; nav.appendChild(b); });
  show('#gmenu', true); show('#quick', false); renderTab(tab, fromTitle);
}
function feelText(c) {
  const ch = engine.S.chars[c], f = DATA.feel[c]; if (!f) return '';
  const a = ch.aff, band = a < 0 ? 0 : a <= 2 ? 1 : a <= 6 ? 2 : a <= 12 ? 3 : 4;
  let t = f.bands[band];
  if (ch.jeal >= 4 && f.jeal) t += ' ' + f.jeal;
  if (ch.trust >= 3 && f.trust) t += ' ' + f.trust;
  return engine.sub(t);
}
const STAGE = ['', '接觸過他的精神', '半結合', '穩契', '完全結合'];
function renderTab(k, fromTitle) {
  document.querySelectorAll('#gm-nav button').forEach(b => b.classList.toggle('on', b.dataset.k === k));
  { const t = TABS.find(x => x[0] === k); const gt = $('#gm-title'); if (gt && t && k !== 'back' && k !== 'title') gt.textContent = t[1]; }
  const C = $('#gm-content'); C.innerHTML = ''; C.scrollTop = 0;
  const S = engine && engine.S;
  if (k === 'rel') {
    const sk = (engine.S.skills || { sense: 0, channel: 0, vigor: 5 });
    const band = (n) => n >= 26 ? '幾乎成為本能' : n >= 17 ? '已經相當熟練' : n >= 9 ? '開始穩定' : n >= 4 ? '開始順手' : '還很生澀';
    const bar = (n) => `<i class="skbar"><b style="width:${Math.min(100, n / 40 * 100)}%"></b></i>`;
    C.innerHTML = '<h2>關係</h2><div class="skillbox"><div class="sk-h">我的能力</div>' +
      `<div class="sk">感知<span>${band(sk.sense||0)}</span>${bar(sk.sense||0)}</div>` +
      `<div class="sk">疏導<span>${band(sk.channel||0)}</span>${bar(sk.channel||0)}</div>` +
      `<div class="sk">體力<span>${band(sk.vigor||0)}</span>${bar(sk.vigor||0)}</div>` +
      `<div class="sk">勇氣<span>${band(engine.S.courage||0)}</span>${bar((engine.S.courage||0)*1.2)}</div>` +
      '</div><div style="opacity:.6;font-size:20px;margin:10px 0 8px">人心沒有刻度。下面只寫我對他們的感覺，沒有數字。</div>';
    engine.metList().forEach(c => { const d = DATA.chars[c], ch = S.chars[c]; const q = [...S.quotes].reverse().find(x => x.c === c);
      const named = !d.alias || S.flags[d.alias.flag];
      C.insertAdjacentHTML('beforeend', `<div class="rel"><div class="sw" style="background:${d.color}"></div><div><b>${esc(engine.charName(c))}</b><small>${esc(named ? d.role : '名字還不知道')}${ch.stage ? '・' + STAGE[ch.stage] : ''}</small><p>${esc(feelText(c))}</p>${q ? `<p class="q">「${esc(q.t.replace(/^「|」$/g, ''))}」</p>` : ''}</div></div>`); });
    if (!engine.metList().length) C.insertAdjacentHTML('beforeend', '<p>還沒有認識誰。</p>');
  } else if (k === 'note') {
    C.innerHTML = '<h2>手帳</h2><div style="opacity:.6;font-size:20px">傳聞與足跡。足跡只在當天或隔天有用。</div>';
    [...S.notes].reverse().forEach(n => C.insertAdjacentHTML('beforeend', `<div class="note ${n.k === 'foot' ? 'foot' : ''}"><i>第${n.d}日${SLOTS[n.s] || ''}</i>${esc(n.t)}</div>`));
    if (!S.notes.length) C.insertAdjacentHTML('beforeend', '<p>還是空白的。</p>');
  } else if (k === 'diary') {
    C.innerHTML = '<h2>日記</h2>';
    [...S.diary].reverse().forEach(e => C.insertAdjacentHTML('beforeend', `<div class="letter"><div class="from">第${e.d}日・${esc(e.wx)}</div><div class="body">${e.lines.map(esc).join('\n')}${e.tail ? '\n<span style="color:#8a7a62">' + esc(e.tail) + '</span>' : ''}</div></div>`));
    if (!S.diary.length) C.insertAdjacentHTML('beforeend', '<p>今晚會寫第一頁。</p>');
  } else if (k === 'mail') {
    C.innerHTML = '<h2>信箱</h2><div style="opacity:.6;font-size:20px;margin-bottom:10px">可以回，也可以不回。不回也是一種回答。</div>';
    S.letters.map((l, i) => [l, i]).reverse().forEach(([it, idx]) => {
      const L = DATA.letters.find(x => x.id === it.id); if (!L) return; it.read = 1;
      const box = el('div', 'letter', `<div class="from">來自 ${esc(engine.charName(L.from))}・第${it.d}日</div><div class="body">${esc(engine.sub(L.text))}</div>`);
      if (it.reply == null && L.replies && L.replies.length) L.replies.forEach((r, k2) => { const b = el('button', '', esc(r.t)); b.onclick = e => { e.stopPropagation(); engine.replyLetter(idx, k2); renderTab('mail'); }; box.appendChild(b); });
      else if (it.reply != null) box.appendChild(el('div', 'rep', '我回了：' + esc(L.replies[it.reply].t) + (L.replies[it.reply].r ? '\n——' + esc(engine.sub(L.replies[it.reply].r)) : '')));
      C.appendChild(box);
    });
    if (!S.letters.length) C.insertAdjacentHTML('beforeend', '<p>還沒有人寫紙條給我。</p>');
    updHud();
  } else if (k === 'quote') {
    C.innerHTML = '<h2>語錄</h2>';
    S.quotes.forEach(q => C.insertAdjacentHTML('beforeend', `<div class="note"><i>${esc(engine.charName(q.c))}</i>${esc(q.t)}</div>`));
    if (!S.quotes.length) C.insertAdjacentHTML('beforeend', '<p>還沒有記下誰說過的話。</p>');
  } else if (k === 'log') {
    C.innerHTML = '<h2>回顧</h2>';
    T.log.slice(-80).forEach(l => C.insertAdjacentHTML('beforeend', `<div class="logline ${l.kind === 'i' ? 'i' : ''}">${l.who ? `<b>${esc(l.who)}</b>` : ''}${esc(l.text)}</div>`));
    setTimeout(() => C.scrollTop = C.scrollHeight, 30);
  } else if (k === 'save' || k === 'load') {
    C.innerHTML = `<h2>${k === 'save' ? '存檔' : '讀檔'}</h2>`;
    const grid = el('div', 'slots');
    const keys = k === 'save' ? ['slot1', 'slot2', 'slot3', 'slot4', 'slot5', 'slot6', 'slot7', 'slot8', 'slot9'] : ['quick', 'auto1', 'auto2', 'auto3', 'slot1', 'slot2', 'slot3', 'slot4', 'slot5', 'slot6', 'slot7', 'slot8', 'slot9'];
    keys.forEach(key => { const r = Store.get(key); const lab = key === 'quick' ? '快速' : key.startsWith('auto') ? '自動' + key.slice(4) : '存檔' + key.slice(4);
      const b = el('button', 'slot', `<span style="opacity:.55">${lab}</span><br>${slotLabel(r)}`);
      b.onclick = async e => { e.stopPropagation();
        if (k === 'save') { if (r && (await modal('覆蓋這個存檔？', ['覆蓋', '取消'])) !== 0) return; if (saveTo(key, currentSnap())) notify('已存檔。'); renderTab('save'); }
        else { if (!r) return; show('#gmenu', false); startFrom(r.snap); }
      }; grid.appendChild(b); });
    C.appendChild(grid);
  } else if (k === 'gallery') {
    C.innerHTML = '<h2>結局圖鑑</h2>';
    const vis = e => e.members.every(m => !HIDDEN[m] || persist.endings['seen_' + m] || (S && engine.visible(m)));
    const groups = [['solo', '單人'], ['bitter', '苦結局'], ['seventh', '第七哨隊組合'], ['cross', '跨陣營組合'], ['harem', '全員'], ['bad', '壞結局']];
    groups.forEach(([gk, gn]) => {
      const list = DATA.endings.filter(e => (e.kind === gk || e.group === gk) && !(gk === 'solo' && e.kind !== 'solo') && !(gk === 'bitter' && e.kind !== 'bitter') && vis(e));
      const uniq = list.filter((e, i) => list.indexOf(e) === i);
      if (!uniq.length) return;
      const got = uniq.filter(e => persist.endings[e.id]).length;
      C.insertAdjacentHTML('beforeend', `<h4>${gn}　${got}／${uniq.length}</h4>`);
      const g = el('div', 'gal'); uniq.forEach(e => g.appendChild(el('div', persist.endings[e.id] ? 'on' : 'off', persist.endings[e.id] ? esc(e.title) : '？？？'))); C.appendChild(g);
    });
        const catalog = Object.keys(ASSETS.cg || {});
    const seen = catalog.filter(id => persist.cgs[id]);
    const extra = Object.keys(persist.cgs).filter(id => id && id !== 'none' && !catalog.includes(id));
    const all = catalog.concat(extra);
    C.insertAdjacentHTML('beforeend', `<h4>CG　已看過 ${seen.length}${all.length ? '／' + all.length : ''} 張</h4>`);
    const wrap = el('div', 'cg-gal');
    all.forEach(id => {
      const on = !!persist.cgs[id];
      const file = typeof ASSETS.cg[id] === 'string' ? ASSETS.cg[id] : (ASSETS.cg[id] && ASSETS.cg[id].file);
      const title = (ASSETS.cgTitle && ASSETS.cgTitle[id]) || '';
      const card = el('div', 'cg-card' + (on ? ' on' : ''));
      if (on && file) {
        const im = document.createElement('img'); im.src = 'img/cg/' + file; im.alt = title; card.appendChild(im);
        if (title) card.appendChild(el('div', 'cg-cap', esc(title)));
      } else {
        card.appendChild(el('div', 'cg-cap', '？？？'));
      }
      wrap.appendChild(card);
    });
    if (all.length) C.appendChild(wrap);
    else C.insertAdjacentHTML('beforeend', '<div style="opacity:.6;font-size:20px">還沒有看過的圖。</div>');
  } else if (k === 'settings') {
    C.innerHTML = '<h2>設定</h2>';
    const row = (lab, html) => { const r = el('div', 'set-row', `<span style="width:200px">${lab}</span>${html}`); C.appendChild(r); return r; };
    const r1 = row('音樂音量', `<input type="range" min="0" max="100" value="${Math.round(settings.bgm * 100)}"><span id="volv">${Math.round(settings.bgm * 100)}</span>`);
    r1.querySelector('input').oninput = e => { settings.bgm = e.target.value / 100; $('#volv').textContent = e.target.value; Snd.unlock(); Snd.apply(); saveSettings(); };
    const r2 = row('靜音', `<button>${settings.mute ? '目前：靜音，點一下開聲音' : '目前：有聲音，點一下靜音'}</button>`);
    r2.querySelector('button').onclick = e => { e.stopPropagation(); settings.mute = !settings.mute; Snd.apply(); saveSettings(); renderTab('settings', fromTitle); };
    const r3 = row('文字速度', `<input type="range" min="0" max="65" value="${settings.speed}">`); r3.querySelector('input').oninput = e => { settings.speed = +e.target.value; saveSettings(); };
    const r4 = row('自動播放間隔', `<input type="range" min="5" max="30" value="${Math.round(settings.auto * 10)}">`); r4.querySelector('input').oninput = e => { settings.auto = e.target.value / 10; saveSettings(); };
    const r5 = row('文字大小', '<button data-fs="-1">小</button><button data-fs="0">標準</button><button data-fs="1">大</button>');
    const markFs = () => r5.querySelectorAll('button').forEach(b => { b.style.outline = (+b.dataset.fs === settings.fs) ? '2px solid #e8d5a3' : 'none'; });
    r5.querySelectorAll('button').forEach(b => { b.onclick = e => { e.stopPropagation(); settings.fs = +b.dataset.fs; saveSettings(); applyFontScale(); markFs(); }; }); markFs();
    C.insertAdjacentHTML('beforeend', '<p style="opacity:.6;font-size:20px;line-height:1.55">音樂預設一半音量，進遊戲後會自動播放。iPhone 若仍聽不到，請把側邊開關或動作按鈕切到有聲，實體音量鍵也要開著。</p>');
  } else if (k === 'data') {
    C.innerHTML = '<h2>匯入／匯出存檔</h2><p style="font-size:21px;opacity:.75">換瀏覽器或換手機時用。按「匯出」後，把下面整段文字複製起來，也可以存到備忘錄；到新的地方按「匯入」，貼上即可。</p>';
    const ta = el('textarea'); C.appendChild(ta);
    const bx = el('div', '', ''); bx.style.marginTop = '12px';
    const b1 = el('button', 'btn', '匯出'); b1.onclick = async e => { e.stopPropagation(); const all = {}; Store.keys().forEach(k2 => { all[k2] = Store.get(k2); }); ta.value = 'QZ1:' + btoa(unescape(encodeURIComponent(JSON.stringify(all)))); ta.select(); try { await navigator.clipboard.writeText(ta.value); notify('已複製到剪貼簿。'); } catch (er) { notify('請長按文字框全選後複製。'); } };
    const b3 = el('button', 'btn', '下載檔案'); b3.onclick = e => { e.stopPropagation(); if (!ta.value) b1.onclick(e); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ta.value], { type: 'text/plain' })); a.download = 'qianzhou-save.txt'; a.click(); };
    const b2 = el('button', 'btn', '匯入'); b2.onclick = async e => { e.stopPropagation(); try { const s = ta.value.trim().replace(/^QZ1:/, ''); const all = JSON.parse(decodeURIComponent(escape(atob(s)))); if ((await modal('匯入會覆蓋目前同名的存檔，確定嗎？', ['匯入', '取消'])) !== 0) return; Object.entries(all).forEach(([k2, v]) => Store.set(k2, v)); Object.assign(persist, Store.get('persist') || {}); notify('匯入完成。'); refreshTitle(); } catch (er) { notify('看不懂這段文字，請確認是完整複製的。'); } };
    bx.append(b1, b3, b2); C.appendChild(bx);
  } else if (k === 'credits') {
    C.innerHTML = `<h2>製作人員</h2><pre style="white-space:pre-wrap;font-family:inherit;font-size:21px;line-height:1.7">${esc(CREDITS)}</pre>`;
  } else if (k === 'back') {
    show('#gmenu', false); prevChoice();
  } else if (k === 'title') {
    modal('回到標題畫面？沒存的進度會留在自動存檔裡。', ['回標題', '取消']).then(i => { if (i === 0) toTitle(); });
  }
}
let CREDITS = '';
// ---------------- quick bar ----------------
let RB = [];
function rbPush(ch, snap) {
  if (!snap) return;
  RB.push({ snap, ch: !!ch });
  if (RB.length > 150) RB.splice(0, RB.length - 150);
  syncQuick();
}
function rollback() {
  if (!engine || RB.length < 2) { notify('沒有可以回退的句子了。'); return; }
  RB.pop(); const t = RB.pop(); startFrom(t.snap, { keepRB: true });
}
function prevChoice() {
  if (!engine) return;
  let j = -1;
  for (let i = RB.length - 2; i >= 0; i--) if (RB[i].ch) { j = i; break; }
  if (j >= 0) { const t = RB[j]; RB.length = j; startFrom(t.snap, { keepRB: true }); return; }
  if (T.lastChoice) { startFrom(T.lastChoice, { keepRB: true }); return; }
  notify('沒有可以返回的選項了。');
}
const QM_TOUCH = [['rollback', '回退'], ['prev', '上個選項'], ['skip', '快進'], ['tochoice', '到選項'], ['auto', '自動'], ['qsave', '快速存'], ['qload', '快速讀'], ['menu', '選單']];
const QM_PC = [['rollback', '回退'], ['prev', '上個選項'], ['log', '歷史'], ['skip', '快進'], ['tochoice', '到下個選項'], ['auto', '自動'], ['qsave', '快速存'], ['qload', '快速讀'], ['menu', '選單']];
function buildQuick() {
  const q = $('#quick'); if (!q) return;
  const set = V.touch ? QM_TOUCH : QM_PC;
  q.innerHTML = set.map(([a, l]) => `<button type="button" data-q="${a}">${l}</button>`).join('');
  q.querySelectorAll('button').forEach(b => b.onclick = e => { e.stopPropagation(); Snd.unlock(true); quickAct(b.dataset.q); });
  syncQuick();
}
function syncQuick() {
  const q = $('#quick'); if (!q) return;
  q.querySelectorAll('button').forEach(b => {
    const a = b.dataset.q;
    b.classList.toggle('on', (a === 'auto' && T.auto) || (a === 'skip' && T.skip && !T.toChoice) || (a === 'tochoice' && T.skip && T.toChoice));
    if (a === 'qload') b.disabled = !Store.get('quick');
    if (a === 'rollback') b.disabled = RB.length < 2;
  });
}
function setQuick() { syncQuick(); }
function quickAct(q) {
  if (!engine) return;
  if (q === 'rollback') { rollback(); return; }
  if (q === 'prev') { prevChoice(); return; }
  if (q === 'tochoice') { T.toChoice = true; T.skip = true; T.auto = false; syncQuick(); return; }
  if (q === 'auto') { T.auto = !T.auto; T.skip = false; T.toChoice = false; }
  else if (q === 'skip') { T.skip = !T.skip; T.auto = false; if (!T.skip) T.toChoice = false; }
  else if (q === 'qsave' || q === 'save') { if (saveTo('quick', currentSnap())) notify('已快速存檔。'); }
  else if (q === 'qload') { const r = Store.get('quick'); if (r && r.snap) startFrom(r.snap); else notify('還沒有快速存檔。'); }
  else if (q === 'log') openGM('log');
  else if (q === 'menu') openGM('rel');
  syncQuick();
}
// ---------------- boot ----------------
async function boot() {
  applyFontScale(); fit(); addEventListener('resize', fit); if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => { relayoutPage(); fitChoices(); }); addEventListener('orientationchange', () => setTimeout(fit, 300));
  Snd.init();
  Snd.wanted = 'title';
  Snd.unlock();
  GESTURES.forEach(ev => document.addEventListener(ev, onGesture, gestureOpts(ev)));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    if (Snd.ctx && Snd.ctx.state === 'suspended') { try { Snd.ctx.resume(); } catch (e) {} }
    if (Snd.wanted) Snd.play(Snd.wanted);
  });
  const v = window.QZ_VER || '';
  const [d, a, cr] = await Promise.all([
    fetch('data/story.json?v=' + v).then(r => r.json()),
    fetch('data/assets.json?v=' + v).then(r => r.ok ? r.json() : null).catch(() => null),
    fetch('CREDITS.txt?v=' + v).then(r => r.ok ? r.text() : '').catch(() => '')
  ]);
  DATA = d; if (a) ASSETS = Object.assign(ASSETS, a); CREDITS = cr;
  DATA.spr = Object.keys(ASSETS.ch || {});
  $('#mm-ver').textContent = '第一版 ' + (document.querySelector('link[rel=stylesheet]').href.split('v=')[1] || '');
  document.querySelectorAll('#mm-nav button').forEach(b => b.onclick = e => { e.stopPropagation(); Snd.unlock(true); const m = b.dataset.m;
    if (m === 'new') { show('#namein', true); }
    else if (m === 'cont') { const r = latestSave(); if (r) startFrom(r.snap); }
    else openGM(m, true);
  });
  $('#ni-ok').onclick = e => { e.stopPropagation(); Snd.unlock(true); newGame($('#ni-name').value.trim() || '亞思', $('#ni-nick').value.trim() || '亞希'); };
  const niSkip = $('#ni-skip'); if (niSkip) niSkip.onclick = e => { e.stopPropagation(); Snd.unlock(true); newGame($('#ni-name').value.trim() || '亞思', $('#ni-nick').value.trim() || '亞希', true); };
  const bskip = $('#btn-skip-pro'); if (bskip) bskip.onclick = e => { e.stopPropagation(); Snd.unlock(true); skipPrologueNow(); };
  $('#ni-back').onclick = e => { e.stopPropagation(); show('#namein', false); };
  $('#gm-return').onclick = e => { e.stopPropagation(); show('#gmenu', false); if (engine) { const onHub = !$('#hubpanel').classList.contains('hidden'); show('#quick', !onHub); if (!onHub) syncQuick(); } else refreshTitle(); };
  const bm = $('#btn-menu'); if (bm) bm.onclick = e => { e.stopPropagation(); openGM('rel'); };
  const bmail = $('#btn-mail'); if (bmail) bmail.onclick = e => { e.stopPropagation(); openGM('mail'); };
  buildQuick();
  refreshTitle(); Snd.play('title');
  $('#boot').remove();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('service-worker.js').catch(() => {});
  window.__QZ = { get engine() { return engine; }, T, startFrom, newGame, Store, pg: { paginate, textLimit, fitChoices, applyFontScale, PAGE, settings, saveSettings } };
}
function tryAutoplay() { Snd.init(); Snd.wanted = Snd.wanted || 'title'; Snd.unlock(); }
tryAutoplay();
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tryAutoplay);
else tryAutoplay();
boot().catch(e => { $('#boot').innerHTML = '載入失敗<small>' + esc(e.message) + '</small>'; });
})();
