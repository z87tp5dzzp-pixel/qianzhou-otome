/* 《淺晝》engine — pure game logic. Runs in the browser (window.QZ) and in node (module.exports). */
(function (root) {
'use strict';
const SLOTS = ['上午', '午後', '夜晚'];
const WEEK = ['一', '二', '三', '四', '五', '六', '日'];
const PUBLIC = ['grev', 'jasp', 'hugh', 'bram', 'theo', 'raph', 'elia', 'zieg', 'thane', 'joren'];
const SEVENTH = ['grev', 'jasp', 'hugh', 'bram', 'theo'];
const HIDDEN = { flor: 'flor_unlocked', azel: 'azel_unlocked', cass: 'cass_unlocked' };
const LAST_DAY = 80;

function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

class Game {
  constructor(D, io, persist) {
    this.D = D; this.io = io; this.P = persist || { endings: {}, cgs: {}, quotes: {}, seenScenes: {} };
    this.condCache = {};
    this.S = null;
  }
  // ---------- state ----------
  fresh(name, nick, seed) {
    const chars = {};
    for (const c of Object.keys(this.D.chars)) chars[c] = { met: 0, aff: 0, trust: 0, jeal: 0, bond: 0, stage: 0, last: -99, seen: 0 };
    this.S = {
      v: 1, name: name || '亞思', nick: nick || '亞希', day: 1, slot: 2, wx: '晴', chapter: 0,
      seed: (seed == null ? (Math.random() * 2 ** 31) | 0 : seed), chars, pairs: {}, flags: {}, know: {},
      notes: [], diary: [], today: [], letters: [], dates: [], foot: {}, seenEv: {}, cyc: {}, done: {},
      load: 0, courage: 0, skills: { sense: 0, channel: 0, vigor: 5 }, lies: { told: 0, caught: 0 }, roster: [], tmp: {}, stack: [], after: null, phase: 'start',
      quotes: [], log: { wander: 0, find: 0, found: 0, miss: 0 }, ending: null, display: { bg: null, bgm: null, show: [] }
    };
    return this.S;
  }
  // 跳過序章：套用不說謊的預設選擇，直接進入入學日
  skipPrologue() {
    const S = this.S;
    if (!S) this.fresh();
    const meet = (c, aff, trust) => {
      const ch = S.chars[c];
      ch.met = 1; ch.last = 3; ch.aff = aff; ch.trust = trust || 0;
    };
    meet('thane', 1, 0);
    meet('joren', 4, 1);
    meet('raph', 3, 1);
    S.courage = 2;
    S.flags.pro_listen = 1;
    S.flags.elia_glimpse = 1;
    S.flags.skipped_prologue = 1;
    S.know.raph_records = 3;
    S.done.pro_1 = 1; S.done.pro_2 = 1; S.done.pro_3 = 1;
    S.day = 4; S.slot = 0; S.chapter = 0; S.phase = 'play';
    S.wx = this.weatherFor ? this.weatherFor(4) : '晴';
    S.stack = []; S.after = null; S.tmp = {};
    S.display = { bg: 'capital', bgm: 'morning', show: [] };
    S.diary = [
      { d: 1, wx: '晴', lines: ['今天我覺醒了。有人不報名字要把我帶走，有人舉著燈跑了一整夜。我決定走有燈的那條路，自己走進都城。'], tail: '' },
      { d: 2, wx: '晴', lines: ['塔裡沒有味道。他們說我是 S 級，很寶貴。寶貴是他們的詞。晚餐我還是想吃熱的。'], tail: '' },
      { d: 3, wx: '晴', lines: ['明天開始上學。二十一歲上學。編進最難的隊伍。我決定不要覺得丟臉，決定自己看清楚這一切。'], tail: '' }
    ];
    if (this.P) this.P.cgs.thane_nightroad = 1;
    return S;
  }
  rnd() { const r = mulberry(this.S.seed)(); this.S.seed = (this.S.seed + 0x9E3779B9 + ((r * 1e9) | 0)) | 0; return r; }
  pick(arr) { return arr[Math.floor(this.rnd() * arr.length)]; }
  wpick(items, wf) { let tot = 0; const ws = items.map(x => { const w = Math.max(0, wf(x)); tot += w; return w; }); if (tot <= 0) return null; let r = this.rnd() * tot; for (let i = 0; i < items.length; i++) { r -= ws[i]; if (r <= 0) return items[i]; } return items[items.length - 1]; }
  // ---------- helpers exposed to script conditions ----------
  get H() {
    const S = this.S, g = this;
    if (this._H && this._H.S === S) return this._H;
    const H = {
      S,
      aff: c => S.chars[c].aff, trust: c => S.chars[c].trust, jeal: c => S.chars[c].jeal, bond: c => S.chars[c].bond,
      stage: c => S.chars[c].stage, met: c => !!S.chars[c].met, f: k => S.flags[k] || 0, know: k => !!S.know[k],
      pair: (a, b) => S.pairs[[a, b].sort().join('+')] || 0, seen: id => !!S.seenEv[id], caught: () => !!S.tmp.caught,
      rnd: p => g.rnd() < p, get day() { return S.day; }, get slot() { return S.slot; }, get wx() { return S.wx; },
      get load() { return S.load; }, get courage() { return S.courage; }, get ch() { return S.chapter; }, sense: () => (S.skills||{}).sense||0, channel: () => (S.skills||{}).channel||0, vigor: () => (S.skills||{}).vigor||0,
      get lies() { return S.lies.told; }, get comp() { return S.tmp.comp || ''; }, get enc() { return S.tmp.enc || ''; },
      get loc() { return S.tmp.loc || ''; }, wk: () => (S.day - 4 + 700) % 7,
      top: () => g.topChar(), beats: c => (S.chars[c] && S.chars[c].beats) || 0, heart: c => g.heart(c), metCount: () => PUBLIC.filter(c => S.chars[c].met).length
    };
    this._H = H; return H;
  }
  cond(expr) {
    if (!expr) return true;
    let fn = this.condCache[expr];
    if (!fn) { fn = this.condCache[expr] = new Function('H', 'with (H) { return (' + expr + '); }'); }
    try { return !!fn(this.H); } catch (e) { this.io.error && this.io.error('cond: ' + expr + ' → ' + e.message); return false; }
  }
  visible(c) { if (HIDDEN[c]) return !!this.S.flags[HIDDEN[c]]; return true; }
  charName(c) {
    const d = this.D.chars[c], s = this.S.chars[c];
    if (d.alias && !this.S.flags[d.alias.flag]) return d.alias.n;
    return d.n;
  }
  metList() { return Object.keys(this.D.chars).filter(c => this.S.chars[c].met && this.visible(c)); }
  topChar() { let b = null; for (const c of this.metList()) if (!b || this.S.chars[c].aff > this.S.chars[b].aff) b = c; return b; }
  // ---------- effects ----------
  applyEff(list) {
    const S = this.S;
    for (const e of list || []) {
      switch (e[0]) {
        case 'aff': case 'trust': case 'jeal': {
          const ch = S.chars[e[1]]; ch[e[0]] = clamp(ch[e[0]] + e[2], -10, 60);
          if (e[0] === 'aff' && e[2] > 0) this.ripple(e[1], e[2]);
          break; }
        case 'bond': { const ch = S.chars[e[1]]; ch.bond = clamp(ch.bond + e[2], 0, 100); this.restage(e[1]); break; }
        case 'stage': { const ch = S.chars[e[1]]; ch.stage = Math.max(ch.stage, e[2]); break; }
        case 'pair': { const k = [e[1], e[2]].sort().join('+'); S.pairs[k] = clamp((S.pairs[k] || 0) + e[3], -20, 100); break; }
        case 'flag': S.flags[e[1]] = e[2]; break;
        case 'unflag': delete S.flags[e[1]]; break;
        case 'know': if (!S.know[e[1]]) { S.know[e[1]] = S.day; } break;
        case 'load': S.load = clamp(S.load + e[1], 0, 100); break;
        case 'courage': S.courage = clamp(S.courage + e[1], 0, 30); break;
        case 'sense': case 'channel': case 'vigor': {
          S.skills = S.skills || { sense: 0, channel: 0, vigor: 5 };
          S.skills[e[0]] = clamp((S.skills[e[0]] || 0) + e[1], 0, 40); break; }
      }
    }
  }
  // affection with one person can make a jealous other a little more jealous (only those who care already)
  ripple(c, n) {
    const S = this.S; if (!S.tmp.witness) return;
    for (const w of S.tmp.witness) if (w !== c && S.chars[w].aff >= 6) S.chars[w].jeal = clamp(S.chars[w].jeal + 1, -10, 60);
  }
  restage(c) {
    // ch1: contact (1) after first guiding; half bond (2) needs ch2 flag; 3/4 need story flags (later chapters)
    const ch = this.S.chars[c], F = this.S.flags;
    if (ch.bond >= 5 && ch.stage < 1) ch.stage = 1;
    if (ch.bond >= 35 && F['bond2_open'] && F['story_' + c + '_2'] && ch.stage < 2) ch.stage = 2;
    if (ch.bond >= 60 && F['confess_' + c] && ch.stage < 3) ch.stage = 3;
    if (ch.bond >= 90 && F['story_' + c + '_final'] && F['intim_' + c + '_3'] && ch.stage < 4) ch.stage = 4;
  }
  note(t, kind) { const S = this.S; if (S.notes.some(n => n.t === t)) return; S.notes.push({ d: S.day, s: S.slot, t, k: kind || 'rumor' }); if (S.notes.length > 120) S.notes.shift(); this.io.notify && this.io.notify('手帳裡多了一行。'); }
  diaryLine(t) { if (!this.S.today.includes(t)) this.S.today.push(t); }
  sub(t) { return t.replace(/\{name\}/g, this.S.name).replace(/\{nick\}/g, this.S.nick); }

  // ---------- script interpreter ----------
  push(scene, ctx) {
    if (!this.D.scenes[scene]) { this.io.error && this.io.error('missing scene ' + scene); return; }
    // a new top-level scene starts with a clean stage: no leftover men, no leftover CG
    if (!this.S.stack.length) this.clearStage();
    this.S.stack.push({ sc: scene, pc: 0 });
    this.P.seenScenes[scene] = 1;
  }
  async step() {
    const S = this.S, fr = S.stack[S.stack.length - 1];
    const ops = this.D.scenes[fr.sc];
    const op = ops[fr.pc];
    if (!op) { S.stack.pop(); return; }
    fr.pc++;
    switch (op[0]) {
      case 'say': {
        this.stageFor(op);
        let who = op[1];
        if (who && this.D.chars[who]) who = this.charName(who);
        who = who ? this.sub(who) : '';
        this.lastSay = { who, text: this.sub(op[2]), kind: op[3] };
        const pre = this.snapshot();
        const frs = pre.stack[pre.stack.length - 1];
        if (frs) frs.pc = Math.max(0, (frs.pc || 1) - 1);
        await this.io.say(this.lastSay, () => pre);
        break; }
      case 'jmp': fr.pc = op[1]; break;
      case 'jmpf': if (!this.cond(op[1])) fr.pc = op[2]; break;
      case 'choice': {
        const opts = op[2].map((o, i) => ({ i, t: this.sub(o.t), lie: !!o.lie, ok: this.cond(o.c) })).filter(o => o.ok);
        if (!opts.length) { this.io.error && this.io.error('no options in ' + fr.sc); break; }
        fr.pc--; const snap = this.snapshot(); fr.pc++;
        this.lastChoiceSnap = snap; this.io.choiceSnap && this.io.choiceSnap(snap);
        const k = await this.io.choose(this.sub(op[1] || ''), opts);
        const o = op[2][opts[k] ? opts[k].i : opts[0].i];
        S.tmp.caught = false;
        if (o.lie) {
          S.lies.told++;
          const per = this.D.chars[o.lie] ? this.D.chars[o.lie].perceive : 0.4;
          if (this.rnd() < per) { S.tmp.caught = true; S.lies.caught++; }
        }
        this.applyEff(o.e);
        fr.pc = o.to; break; }
      case 'eff': this.applyEff(op[1]); break;
      case 'bg': {
        // a location change ends the CG and clears the stage; whoever is here gets shown again
        S.display.bg = op[1]; S.display.show = []; S.display.focus = ''; S.display.auto = {}; S.display.seen = {};
        if (S.display.cg) { S.display.cg = null; this.io.cg && await this.io.cg('', ''); }
        this.io.bg && await this.io.bg(op[1]); this.io.show && this.io.show([], this); break; }
      case 'bgm': S.display.bgm = op[1]; this.io.bgm && this.io.bgm(op[1]); break;
      case 'show': { const sh = S.display.show; const i = sh.findIndex(x => x[0] === op[1]);
        if (i >= 0) sh[i] = [op[1], op[2]]; else { sh.push([op[1], op[2]]); if (sh.length > 3) sh.shift(); }
        if (S.display.auto) delete S.display.auto[op[1]];
        if (S.display.seen) delete S.display.seen[op[1]];
        this.io.show && this.io.show(S.display.show, this); break; }
      case 'hide': S.display.show = op[1] === 'all' ? [] : S.display.show.filter(x => x[0] !== op[1]); if (op[1] === 'all' || S.display.focus === op[1]) S.display.focus = ''; this.io.show && this.io.show(S.display.show, this); break;
      case 'cg': S.display.cg = (op[1] && op[1] !== 'none') ? [op[1], op[2] || ''] : null; if (op[1] && op[1] !== 'none') this.P.cgs[op[1]] = 1; if (this.io.cg) await this.io.cg(op[1] === 'none' ? '' : op[1], op[2]); break;
      case 'title': this.io.title && await this.io.title(this.sub(op[1])); break;
      case 'time': { const was = S.slot; S.day = op[1]; S.slot = op[2]; this.io.clock && this.io.clock(this); if (was !== S.slot && S.display.bg && this.io.bg) await this.io.bg(S.display.bg); break; }
      case 'meet': S.chars[op[1]].met = 1; S.chars[op[1]].last = S.day; break;
      case 'unmeet': S.chars[op[1]].met = 0; break;
      case 'note': this.note(this.sub(op[1])); break;
      case 'diary': this.diaryLine(this.sub(op[1])); break;
      case 'quote': { const q = { c: op[1], t: this.sub(op[2]), d: S.day }; if (!S.quotes.some(x => x.t === q.t)) S.quotes.push(q); this.P.quotes[q.c + ':' + q.t] = 1; break; }
      case 'date': { const d = { c: op[1], slot: op[2], loc: op[3], day: S.day + op[4] }; S.dates = S.dates.filter(x => !(x.day === d.day && x.slot === d.slot)); S.dates.push(d); this.io.notify && this.io.notify('約好了：第' + d.day + '日' + SLOTS[d.slot] + '・' + this.D.locs[d.loc].n); break; }
      case 'letter': this.queueLetter(op[1], true); break;
      case 'call': this.push(op[1]); break;
      case 'pick': await this.beatPick(op[1], fr); break;
      case 'fx': this.io.fx && await this.io.fx(op[1]); break;
      case 'wait': this.io.wait && await this.io.wait(op[1]); break;
      case 'end': S.stack.pop(); break;
    }
  }

  // ---------- stage: who is on screen ----------
  clearStage() {
    const d = this.S.display || (this.S.display = { bg: null, bgm: null, show: [] });
    d.show = []; d.focus = ''; d.auto = {}; d.seen = {};
    if (d.cg) { d.cg = null; this.io.cg && this.io.cg('', ''); }
    this.io.show && this.io.show([], this);
  }
  speakerKey(who) {
    if (!who) return '';
    if (!this._spk) {
      const m = {};
      for (const [id, c] of Object.entries(this.D.chars)) { m[id] = id; if (c.n) m[c.n] = id; if (c.alias && c.alias.n) m[c.alias.n] = id; }
      Object.assign(m, this.D.npcSpeakers || {}, Game.NPC_SPEAKERS);
      this._spk = m;
    }
    return this._spk[who] || '';
  }
  hasSprite(k) { const sp = this.D.spr; return !sp || sp.includes(k); }
  // auto-stage: the man who is speaking must be the one on screen, with a fitting face
  stageFor(op) {
    const S = this.S, d = S.display; if (!d) return;
    if (!d.auto) d.auto = {};
    if (!d.seen) d.seen = {};
    d.ln = (d.ln || 0) + 1;
    const who = op[1], text = op[2] || '';
    // someone the engine brought on only because he spoke, and who has been silent for a while, steps off
    d.show = d.show.filter(([k]) => !(d.seen[k] && d.seen[k].auto && d.ln - d.seen[k].ln > 12 && k !== this.speakerKey(who)));
    for (const k of Object.keys(d.auto)) { if (--d.auto[k] <= 0) { delete d.auto[k]; const e = d.show.find(x => x[0] === k); if (e) e[1] = ''; } }
    if (d.focus && !d.show.some(x => x[0] === d.focus)) d.focus = '';
    let key = this.speakerKey(who);
    if (who && key && this.hasSprite(key)) {
      const sh = d.show; let e = sh.find(x => x[0] === key);
      if (!e) { e = [key, '']; sh.push(e); d.seen[key] = { ln: d.ln, auto: 1 }; while (sh.length > 3) { const j = sh.findIndex(x => x[0] !== key && x[0] !== d.focus); sh.splice(j >= 0 ? j : 0, 1); } }
      else d.seen[key] = { ln: d.ln, auto: d.seen[key] ? d.seen[key].auto : 0 };
      d.focus = key;
      const ex = this.exprCue(text, key); if (ex) { e[1] = ex; d.auto[key] = 3; }
      d.last = key;
    } else if (!who) {
      // narration about the man who just spoke: change his face if the line says so
      const f = d.last && d.show.find(x => x[0] === d.last);
      if (f && (text.includes('他') || text.includes(this.charName(f[0])))) { const ex = this.exprCue(text, f[0]); if (ex) { f[1] = ex; d.auto[f[0]] = 3; } }
    } else {
      // the heroine or an unnamed voice: nobody on screen is singled out
      d.focus = '';
    }
    this.io.show && this.io.show(d.show, this);
  }
  exprCue(t, k) {
    const has = p => this.hasSprite(k + '_' + p);
    if (/臉紅|耳朵紅|耳根|紅透|紅了|紅到|發燙的臉|害羞/.test(t) && has('blush')) return 'blush';
    if (/吼|瞪|怒|咬牙|罵|兇|砸|踢開|冷聲/.test(t) && has('angry')) return 'angry';
    if (/挑眉|眨眨眼|眨眼|壞笑|似笑非笑|勾起嘴角|嘴角一勾|逗我|促狹|調侃/.test(t) && has('tease')) return 'tease';
    if (/笑/.test(t) && !/冷笑|苦笑|笑不出|沒有笑|不笑/.test(t)) { if (has('smile')) return 'smile'; if (has('tease')) return 'tease'; }
    return '';
  }
  snapshot() { return JSON.parse(JSON.stringify(this.S)); }
  restore(snap) { this.S = JSON.parse(JSON.stringify(snap)); this._H = null; for (const [k, v] of Object.entries(this.S.tmpScenes || {})) this.D.scenes[k] = v; }

  // ---------- main loop ----------
  async run() {
    this.running = true;
    while (this.running) {
      if (this.S.stack.length) { await this.step(); continue; }
      if (this.S.after) { const a = this.S.after; this.S.after = null; await this.afterAct(a); continue; }
      if (this.S.phase === 'end') { this.running = false; this.io.finished && await this.io.finished(this.S.ending); break; }
      await this.hub();
    }
  }
  stop() { this.running = false; }
  async afterAct(a) {
    // 章節制：主線場景之間不再有空檔，時間直接跳到下一場
    this.S.tmp = {}; this.S.tmpScenes = {}; this.S.slotUsed = false; this.S.slotStarted = false;
  }
  festival() { return (this.D.festivals || []).find(f => this.S.day >= f.d0 && this.S.day <= f.d1) || null; }
  examWeek() { return (this.D.exams || []).some(e => this.S.day >= e[0] && this.S.day <= e[1]); }
  async hub() {
    const S = this.S, D = this.D;
    if (S.phase === 'end') return;
    // 章節制：依序播放下一場主線；中間的日子直接跳過，沒有自由行動選單
    let ev = null;
    for (const e of D.main) {
      if (S.done[e.id]) continue;
      if (this.cond(e.cond)) { ev = e; break; }
      S.done[e.id] = 1;
    }
    if (S.phase === 'start') S.phase = 'play';
    if (!ev) { this.clearStage(); this.decideEnding(); return; }
    if (ev.day > S.day || (ev.day === S.day && ev.slot > S.slot)) {
      if (ev.day !== S.day) { S.wx = this.weatherFor(ev.day); }
      S.day = ev.day; S.slot = ev.slot;
      this.io.clock && this.io.clock(this);
    }
    S.done[ev.id] = 1; S.tmp = { forced: ev.id }; S.tmpScenes = {};
    if (ev.chapter != null) S.chapter = ev.chapter;
    this.io.autosave && this.io.autosave(this);
    this.push(ev.scene);
  }
  heart(c) { const S = this.S, ch = S.chars[c]; if (!ch) return 0; return (ch.beats || 0) + (S.flags['intim_' + c + '_3'] ? 1 : 0); }
  sceneLen(id) { let n = 0; for (const o of this.D.scenes[id] || []) if (o[0] === 'say') n += (o[2] || '').length; return n; }
  beatNext(c) {
    const q = (this.D.beatQueue || {})[c] || [];
    const out = [];
    for (const e of q) {
      if (this.S.seenEv[e.scene] || !this.D.scenes[e.scene]) continue;
      if (!this.cond(e.cond)) continue;
      out.push(e);
      if (out.length >= 2 || this.sceneLen(out[0].scene) >= 260) break;
    }
    return out;
  }
  beatOrder() { return ['grev', 'jasp', 'hugh', 'bram', 'theo', 'raph', 'elia', 'zieg', 'thane', 'joren', 'flor', 'azel']; }
  beatOptions() {
    const S = this.S, D = this.D, out = [];
    for (const c of this.beatOrder()) {
      if (!D.chars[c] || !S.chars[c] || !this.visible(c) || !(S.chars[c].met || HIDDEN[c])) continue;
      const q = this.beatNext(c); if (!q.length) continue;
      const e = q[0], place = D.locs[e.loc] ? D.locs[e.loc].n : '';
      const k = e.scene.split('_')[0];
      const n = (this.D.beatQueue[c] || []).filter(x => /^(e|x)_/.test(x.scene) && this.S.seenEv[x.scene]).length;
      const HK = Game.BEAT_HOOKS[c];
      const hook = e.hook || ((k === 'e' || k === 'x' || k === 'flor' || k === 'azel') && HK ? HK[Math.min(n, HK.length - 1)] : null) || ({ e: '他的事還沒說完', x: '上次那件事還有下文', h: '只是想看看他', d: '約好的外出', g: '他需要疏導', w: '陪我走一段夜路', v: '他說會來找我', int: '他的狀況不太對', flor: '一扇朝東的窗', azel: '有人留了一張紙條' })[k] || '他的事還沒說完';
      out.push({ c, q, t: this.charName(c) + '・' + place + '｜' + hook });
    }
    return out;
  }
  async beatPick(prompt, fr) {
    const S = this.S;
    const opts = this.beatOptions();
    if (!opts.length) return;
    fr.pc--; const snap = this.snapshot(); fr.pc++;
    this.lastChoiceSnap = snap; this.io.choiceSnap && this.io.choiceSnap(snap);
    const k = await this.io.choose(this.sub(prompt || '今晚要去見誰？'), opts.map((o, i) => ({ i, t: o.t, ok: true })));
    const o = opts[k] || opts[0];
    const ch = S.chars[o.c];
    ch.beats = (ch.beats || 0) + 1; ch.aff += 3; ch.bond += 4; ch.last = S.day;
    S.beatLog = S.beatLog || []; S.beatLog.push([S.day, o.c]);
    S.tmp.enc = o.c; S.tmp.loc = o.q[0].loc;
    const ops = [];
    for (const e of o.q) {
      S.seenEv[e.scene] = 1;
      const first = (this.D.scenes[e.scene] || []).find(x => x[0] !== 'bgm' && x[0] !== 'eff');
      if (!first || first[0] !== 'bg') ops.push(['bg', e.loc]);
      ops.push(['call', e.scene]);
    }
    this.pushTemp(ops);
  }
  menuSpec() {
    const S = this.S, D = this.D;
    const locs = this.availLocs();
    const date = S.dates.find(d => d.day === S.day && d.slot === S.slot);
    const wk = (S.day - 4 + 700) % 7;
    const acts = [];
    if (date) acts.push({ k: 'date', label: '赴約', sub: this.charName(date.c) + '・' + D.locs[date.loc].n });
    const fest = this.festival();
    if (fest && S.slot === 2) acts.push({ k: 'fest', label: fest.n, sub: '今晚的活動。去了就會有故事' });
    acts.push({ k: 'wander', label: '四處走走', sub: '只選地方。去了一定會碰上點什麼' });
    const findable = this.metList().filter(c => !D.chars[c].nofind || S.flags[D.chars[c].nofind]);
    if (findable.length) acts.push({ k: 'visit', label: '去見他', sub: '我想起一個說得通的地方，直接過去' });
    if (S.slot === 0 && wk < 5 && S.chapter >= 1) acts.push({ k: 'class', label: '上課', sub: '聽課，感知會慢慢長' });
    if (S.chapter >= 1) acts.push({ k: 'train', label: '嚮導練習', sub: '練感知和疏導。有時會碰上需要幫忙的人' });
    if (S.flags.guide_open && S.slot > 0) acts.push({ k: 'guide', label: '替誰疏導', sub: '疏導室・和誰一起' + (S.load >= 70 ? '。我的手太冷了' : '') });
    acts.push({ k: 'rest', label: '休息', sub: S.slot === 2 ? '早點回房，點一盞燈' : '回房躺一下' });
    const guideable = this.metList().filter(c => D.guide[c] && this.cond(D.guideCond && D.guideCond[c]));
    return { day: S.day, slot: S.slot, wx: S.wx, wk, acts, locs, findable, guideable, date, fest: fest, exam: this.examWeek(), load: S.load, skills: S.skills || { sense: 0, channel: 0, vigor: 5 }, courage: S.courage };
  }
  availLocs() {
    const S = this.S, D = this.D, out = [];
    for (const [id, L] of Object.entries(D.locs)) {
      if (!L.s.includes(S.slot) && !(L.rainSlots && S.wx !== '晴' && L.rainSlots.includes(S.slot))) continue;
      if (L.cond && !this.cond(L.cond)) continue;
      let mood = L.m[(S.day + S.slot) % L.m.length];
      if (S.slot === 2 && L.nm) mood = L.nm[(S.day) % L.nm.length];
      if (S.wx !== '晴' && L.wm && L.wm[S.wx]) mood = L.wm[S.wx];
      out.push({ id, n: L.n, mood, out: !!L.out, closed: !!(L.out && L.rainClosed && S.wx === '雨') });
    }
    return out;
  }
  // presence model: probability that c is at loc right now
  presence(c, loc) {
    const S = this.S, D = this.D, ch = S.chars[c];
    if (!this.canAppear(c)) return 0;
    const sc = D.sched[c] || {}; let w = (sc[loc] || [0, 0, 0])[S.slot] || 0;
    if (S.wx !== '晴' && D.wxmod[c] && D.wxmod[c][S.wx] && D.wxmod[c][S.wx][loc] != null) w = D.wxmod[c][S.wx][loc][S.slot] != null ? D.wxmod[c][S.wx][loc][S.slot] : D.wxmod[c][S.wx][loc];
    const wk = (S.day - 4 + 700) % 7;
    if (wk >= 5 && D.chars[c].weekend && D.chars[c].weekend[loc] != null) w = D.chars[c].weekend[loc];
    let p = w / 10 * 0.62;
    if (this.examWeek()) p *= 0.8;
    // closer → more likely to drift toward where she often is (dorm corridor, mess) at night/afternoon
    if (ch.aff >= 10 && (loc === 'dorm' || loc === 'mess' || loc === 'green')) p += 0.06;
    if (ch.jeal >= 6 && D.chars[c].jealDrift) p += 0.08;
    // footprint: he was seen heading this way
    const f = S.foot[c]; if (f && f.loc === loc && (S.day * 3 + S.slot) - (f.day * 3 + f.slot) <= 3) p += 0.25;
    return clamp(p, 0, 0.6);
  }
  canAppear(c) {
    const S = this.S, D = this.D, d = D.chars[c];
    if (!this.visible(c)) return false;
    if (S.chapter < 1) return false;
    if (!S.chars[c].met && !d.wildMeet) return false;
    if (d.appear && !this.cond(d.appear)) return false;
    return true;
  }
  // ---------- actions ----------
  async doAct(act) {
    const S = this.S, D = this.D;
    S.tmp = { loc: act.loc || '' };
    switch (act.k) {
      case 'wander': S.log.wander++; return this.wander(act.loc, act.comp);
      case 'find': case 'visit': S.log.find++; return this.goVisit(act.c, act.loc);
      case 'date': return this.goDate();
      case 'class': return this.goClass();
      case 'train': return this.goTrain();
      case 'fest': return this.goFest();
      case 'guide': return this.goGuide(act.c);
      case 'rest': return this.rest();
    }
  }
  needsCompanionAsk(loc) { const L = this.D.locs[loc]; return this.S.slot === 2 && L && (L.out || L.dark); }
  companions() { return this.metList().filter(c => this.D.walk[c] && (this.S.chars[c].aff >= 3 || c === 'joren') && (!this.D.chars[c].walkCond || this.cond(this.D.chars[c].walkCond))); }
  async wander(loc, comp) {
    const S = this.S, D = this.D, L = D.locs[loc];
    S.tmp.loc = loc; S.slotUsed = true;
    await this.io.bg(loc); S.display.bg = loc; S.display.show = []; this.io.show && this.io.show([], this);
    if (S.slot === 2 && this.needsCompanionAsk(loc)) {
      if (comp) {
        S.tmp.comp = comp; S.chars[comp].aff += 1; S.chars[comp].last = S.day; S.chars[comp].seen++;
        this.push(D.walk[comp]); S.after = 'endslot';
        // walking together may be seen by someone (resolved next day)
        const seer = this.metList().filter(c => c !== comp && S.chars[c].aff >= 4 && this.presence(c, loc) > 0.1);
        if (seer.length && this.rnd() < 0.35) { const w = this.pick(seer); S.flags['seen_' + w] = comp; }
        return;
      }
      S.courage += 1;
    }
    // who is here?
    const cands = Object.keys(D.chars).filter(c => this.canAppear(c));
    const present = cands.filter(c => this.rnd() < this.presence(c, loc) * 1.5);
    // drop to at most two
    let chosen = null;
    if (present.length) {
      chosen = this.wpick(present, c => (this.hasFresh(c, loc) ? 3 : 1) * (S.chars[c].met ? 1 : 2));
    }
    if (chosen) {
      const ev = this.pickEvent(chosen, loc);
      if (ev) {
        S.tmp.enc = chosen; S.tmp.witness = present.filter(x => x !== chosen && S.chars[x].met);
        this.markSeen(chosen, ev);
        this.push(ev.scene); S.after = 'endslot'; return;
      }
    }
    // nobody (or nothing to play): always a written scene
    const r = this.rnd();
    if (r < 0.28 && this.traceAt(loc)) { S.after = 'endslot'; return; }
    if (r < 0.5 && this.rumor()) { S.after = 'endslot'; return; }
    if (this.randEvent(loc)) { S.after = 'endslot'; return; }
    this.atmos(loc); S.after = 'endslot';
  }
  hasFresh(c, loc) { return (this.D.events[c] || []).some(e => e.once && !this.S.seenEv[e.id] && this.evOk(Object.assign({ c }, e), loc)); }
  evOk(e, loc) {
    const S = this.S;
    if (e.locs && !e.locs.includes(loc)) return false;
    if (e.slots && !e.slots.includes(S.slot)) return false;
    if (e.first && S.chars[e.c].met) return false;
    if (!e.first && !S.chars[e.c].met) return false;
    if (e.once && S.seenEv[e.id]) return false;
    if (e.gap && S.chars[e.c].lastEv != null && S.day - S.chars[e.c].lastEv < e.gap) return false;
    return this.cond(e.cond);
  }
  pickEvent(c, loc) {
    const evs = (this.D.events[c] || []).map(e => Object.assign({ c }, e)).filter(e => this.evOk(e, loc));
    const once = evs.filter(e => e.once);
    if (once.length) return this.wpick(once, e => e.w || 1);
    const rep = evs.filter(e => !e.once);
    if (!rep.length) return null;
    // cycle repeatables: least recently played first
    const cy = this.S.cyc; rep.sort((a, b) => (cy[a.id] || 0) - (cy[b.id] || 0));
    const minv = cy[rep[0].id] || 0; const pool = rep.filter(e => (cy[e.id] || 0) === minv);
    const e = this.pick(pool); return e;
  }
  markSeen(c, ev) {
    const S = this.S, ch = S.chars[c];
    S.seenEv[ev.id] = S.day; S.cyc[ev.id] = (S.cyc[ev.id] || 0) + 1 + S.day / 1000;
    ch.last = S.day; ch.seen++; if (ev.once) ch.lastEv = S.day;
    delete S.foot[c];
  }
  traceAt(loc) {
    const S = this.S, D = this.D;
    // someone who usually comes here, at some slot
    const who = this.metList().filter(c => this.canAppear(c) && D.traces[c] && ((D.sched[c] || {})[loc] || [0, 0, 0]).some(x => x >= 3));
    if (!who.length) return false;
    const c = this.pick(who);
    const next = this.likelyLoc(c, (S.slot + 1) % 3);
    S.foot[c] = { loc: next || loc, day: S.day, slot: S.slot };
    S.tmp.trace = c;
    const line = this.pick(D.traces[c]);
    this.pushTemp([['say', '', line, ''], ['say', '', this.pick(D.traceThink), '']]);
    const nm = D.locs[next || loc].n;
    this.note(this.sub(this.pick(D.traceNotes).replace('$who', this.charName(c)).replace('$loc', nm)), 'foot');
    this.diaryLine(this.pick(D.traceDiary).replace('$who', this.charName(c)));
    return true;
  }
  likelyLoc(c, slot) {
    const sc = this.D.sched[c] || {}; let best = null, bw = 0;
    for (const [l, w] of Object.entries(sc)) { const v = (w[slot] || 0) + this.rnd() * 2; if (v > bw) { bw = v; best = l; } }
    return best;
  }
  rumor() {
    const S = this.S, D = this.D;
    const pool = D.rumors.filter(r => !S.notes.some(n => n.t === this.sub(r.t)) && this.cond(r.c) && (!r.who || S.chars[r.who].met));
    if (!pool.length) return false;
    const r = this.pick(pool);
    this.pushTemp([['say', '', this.sub(r.scene || r.heard || ('有人在旁邊壓低聲音說話。我沒有刻意去聽，可是幾個字還是落進耳朵裡。')), ''], ['say', '', '「' + this.sub(r.t) + '」', '']]);
    this.note(this.sub(r.t)); if (r.know) S.know[r.know] = S.know[r.know] || S.day;
    return true;
  }
  atmos(loc) {
    const S = this.S, D = this.D, list = (D.atmos[loc] || []).concat(D.atmos._any || []);
    const pool = list.filter(s => true);
    const cy = S.cyc; pool.sort((a, b) => (cy['A:' + a] || 0) - (cy['A:' + b] || 0));
    const minv = cy['A:' + pool[0]] || 0; const sc = this.pick(pool.filter(s => (cy['A:' + s] || 0) === minv));
    cy['A:' + sc] = (cy['A:' + sc] || 0) + 1; this.push(sc); this.threadLine();
  }
  // a short thought that ties a wander or a random beat back to where the main story stands
  threadLine(p) {
    const S = this.S, L = (this.D.threadLines || []).filter(x => this.cond(x.c));
    if (!L.length || this.rnd() > (p || 0.35)) return;
    const cy = S.cyc; L.sort((a, b) => (cy['T:' + a.t] || 0) - (cy['T:' + b.t] || 0));
    const mv = cy['T:' + L[0].t] || 0, x = this.pick(L.filter(y => (cy['T:' + y.t] || 0) === mv));
    cy['T:' + x.t] = mv + 1; this.pushTemp([['say', '', this.sub(x.t), '']]);
  }
  pushTemp(ops) { const id = '__tmp' + (this.tmpN = (this.tmpN || 0) + 1) % 4; this.D.scenes[id] = ops.concat([['end']]); this.S.tmpScenes = this.S.tmpScenes || {}; this.S.tmpScenes[id] = this.D.scenes[id]; this.push(id); }
  async find(c, loc) {
    const S = this.S, D = this.D, ch = S.chars[c];
    S.tmp.loc = loc; S.slotUsed = true; S.tmp.target = c;
    await this.io.bg(loc); S.display.bg = loc; S.display.show = []; this.io.show && this.io.show([], this);
    let p = this.presence(c, loc);
    let pf = p > 0 ? Math.min(0.85, p * 1.45 + (ch.aff >= 8 ? 0.08 : 0)) : 0.03;
    if (D.chars[c].steady) pf = Math.min(0.88, pf + 0.15);
    const f = S.foot[c]; if (f && f.loc === loc) pf = Math.min(0.9, pf + 0.15);
    if (this.canAppear(c) && this.rnd() < pf) {
      S.log.found++;
      const ev = this.pickEvent(c, loc);
      const hang = (D.hang[c] || []).filter(h => this.cond(h.c));
      S.tmp.enc = c;
      if (ev && ev.once) { this.markSeen(c, ev); this.push(ev.scene); }
      else if (hang.length) {
        const cy = S.cyc; hang.sort((a, b) => (cy['H:' + a.scene] || 0) - (cy['H:' + b.scene] || 0));
        const mv = cy['H:' + hang[0].scene] || 0; const h = this.pick(hang.filter(x => (cy['H:' + x.scene] || 0) === mv));
        cy['H:' + h.scene] = (cy['H:' + h.scene] || 0) + 1; ch.last = S.day; ch.seen++; delete S.foot[c];
        this.push(h.scene);
      } else if (ev) { this.markSeen(c, ev); this.push(ev.scene); }
      else { this.miss(c, loc); }
      S.after = 'endslot'; return;
    }
    S.log.miss++;
    this.miss(c, loc); S.after = 'endslot';
  }
  miss(c, loc) {
    const S = this.S, D = this.D, r = this.rnd();
    // 1) trace of him (he just left) — boosts next search
    if (r < 0.5 && D.traces[c] && ((D.sched[c] || {})[loc] || [0, 0, 0]).some(x => x > 0)) {
      const next = this.likelyLoc(c, (S.slot + 1) % 3);
      S.foot[c] = { loc: next, day: S.day, slot: S.slot };
      this.pushTemp([['say', '', this.pick(D.missOpen), ''], ['say', '', this.pick(D.traces[c]), ''], ['say', '', this.pick(D.traceThink), '']]);
      this.note(this.pick(D.traceNotes).replace('$who', this.charName(c)).replace('$loc', D.locs[next].n), 'foot');
      this.diaryLine(this.pick(D.missDiary).replace('$who', this.charName(c)));
      return;
    }
    // 2) meet someone else instead
    if (r < 0.78) {
      const others = Object.keys(D.chars).filter(x => x !== c && this.canAppear(x) && S.chars[x].met && this.rnd() < this.presence(x, loc) * 1.3);
      if (others.length) {
        const o = this.pick(others); const ev = this.pickEvent(o, loc);
        if (ev) { S.tmp.enc = o; this.markSeen(o, ev); this.push(ev.scene); this.pushTemp([['say', '', this.pick(D.missOpen), ''], ['say', '', this.pick(D.missOther).replace('$who', this.charName(c)), '']]); this.diaryLine(this.pick(D.missDiary).replace('$who', this.charName(c))); return; }
      }
    }
    // 3) nothing — still a written beat, not a dead end
    const place = (D.locs[loc] && D.locs[loc].n) || '這裡';
    const beat = this.pick([
      '角落裡有一杯還微溫的茶，座位已經空了。椅子拉出來的角度，像有人坐過、又忽然想起別的事。',
      '地面上有一行還新的腳印，到轉角就斷了。我跟了兩步，只聽見自己的呼吸。',
      '我在這裡坐了一會兒。等到燈光的顏色變了，還是只有我。',
      '有人把一扇窗關上。窗玻璃上還有一點掌溫，人已經不在。'
    ]);
    this.pushTemp([
      ['say', '', this.pick(D.missOpen), ''],
      ['say', '', '我在' + place + '走了一圈。不是匆匆看一眼就走。', ''],
      ['say', '', beat, ''],
      ['say', '', this.charName(c) + '今天不在。撲空也算一個故事。', '']
    ]);
    this.diaryLine(this.pick(D.missDiary).replace('$who', this.charName(c)));
  }

  randEvent(loc) {
    const S = this.S, D = this.D;
    const pool = (D.randEvents || []).filter(e => this.cond(e.c) && !(e.once && S.seenEv['RV:' + e.scene]) && (!e.locs || e.locs.includes(loc)) && (!e.slots || e.slots.includes(S.slot)));
    if (!pool.length) return false;
    const e = this.wpick(pool, x => x.w || 1);
    if (e.once) S.seenEv['RV:' + e.scene] = S.day;
    S.cyc['RV:' + e.scene] = (S.cyc['RV:' + e.scene] || 0) + 1;
    this.grow('vigor', 1);
    this.push(e.scene); this.threadLine(0.3);
    return true;
  }
  grow(k, n) {
    const S = this.S; S.skills = S.skills || { sense: 0, channel: 0, vigor: 5 };
    S.skills[k] = clamp((S.skills[k] || 0) + n, 0, 40);
  }
  visitReasons(c, loc) {
    const D = this.D, S = this.S, nm = this.charName(c), place = D.locs[loc] ? D.locs[loc].n : '那裡';
    const f = S.foot[c];
    if (f && f.loc === loc) return '手帳裡還留著他往' + place + '去的痕跡。我就照那行字走。';
    const pool = (D.visitWhy && D.visitWhy[c]) || [];
    const hit = pool.filter(x => !x.loc || x.loc === loc);
    if (hit.length) return this.sub(this.pick(hit).t.replace('$loc', place).replace('$who', nm));
    return '我沒有十足的把握。只是覺得，' + nm + '這種時候，也許會在' + place + '。';
  }
  async goVisit(c, loc0) {
    const S = this.S, D = this.D;
    const loc = loc0 || this.likelyLoc(c, S.slot) || this.availLocs().filter(l => !l.closed).map(l => l.id)[0] || 'hall';
    S.tmp.loc = loc; S.slotUsed = true; S.tmp.target = c;
    await this.io.bg(loc); S.display.bg = loc; S.display.show = []; this.io.show && this.io.show([], this);
    // resolve first (push outcome), then reason on top so it plays first
    let p = this.presence(c, loc);
    let pf = p > 0 ? Math.min(0.88, p * 1.55 + (S.chars[c].aff >= 8 ? 0.1 : 0)) : 0.16;
    if (D.chars[c].steady) pf = Math.min(0.92, pf + 0.12);
    const f = S.foot[c]; if (f && f.loc === loc) pf = Math.min(0.95, pf + 0.15);
    if (this.canAppear(c) && this.rnd() < pf) {
      S.log.found++;
      const ev = this.pickEvent(c, loc);
      const hang = (D.hang[c] || []).filter(h => this.cond(h.c));
      S.tmp.enc = c;
      if (ev && ev.once) { this.markSeen(c, ev); this.push(ev.scene); }
      else if (hang.length) {
        const cy = S.cyc; hang.sort((a, b) => (cy['H:' + a.scene] || 0) - (cy['H:' + b.scene] || 0));
        const mv = cy['H:' + hang[0].scene] || 0; const h = this.pick(hang.filter(x => (cy['H:' + x.scene] || 0) === mv));
        cy['H:' + h.scene] = (cy['H:' + h.scene] || 0) + 1; S.chars[c].last = S.day; S.chars[c].seen++; delete S.foot[c];
        this.push(h.scene);
      } else if (ev) { this.markSeen(c, ev); this.push(ev.scene); }
      else { this.miss(c, loc); }
    } else {
      S.log.miss++;
      this.miss(c, loc);
    }
    const why = this.visitReasons(c, loc);
    this.pushTemp([['say', '', why, ''], ['say', '', '先不要把名字說出來。除非我想說。', '']]);
    S.after = 'endslot';
  }
  async goTrain() {
    const S = this.S, D = this.D; S.slotUsed = true;
    const loc = S.slot === 2 ? 'under' : (S.wx === '雨' ? 'lib' : 'green');
    S.tmp.loc = loc;
    await this.io.bg(loc); S.display.bg = loc;
    this.grow('sense', 1); this.grow('channel', 1); this.grow('vigor', S.slot === 2 ? 1 : 0);
    S.load = clamp(S.load + 6, 0, 100);
    // special bonding crisis: early intimacy with a plausible reason
    const crisis = this.metList().filter(c => D.scenes['int_crisis_' + c] && !S.flags['crisis_' + c] && (c === 'grev' || c === 'bram' || c === 'hugh' || c === 'theo'));
    if (crisis.length && S.day >= 8 && this.rnd() < 0.32) {
      const c = this.pick(crisis);
      S.flags['crisis_' + c] = 1; S.tmp.enc = c; S.chars[c].last = S.day; S.chars[c].seen++;
      this.push('int_crisis_' + c); S.after = 'endslot'; return;
    }
    const pool = (D.trainScenes || []).filter(e => this.cond(e.c));
    const sc = pool.length ? this.pick(pool).scene : 'train_1';
    this.push(sc); this.threadLine(0.25); S.after = 'endslot';
  }
  async goFest() {
    const S = this.S, f = this.festival(); S.slotUsed = true;
    const loc = 'lantern';
    await this.io.bg(loc); S.display.bg = loc; S.display.bgm = 'lantern'; this.io.bgm && this.io.bgm('lantern');
    const sc = (f && f.scene && this.D.scenes[f.scene]) ? f.scene : (this.D.scenes.fest_free ? 'fest_free' : 'a_any_1');
    this.push(sc); S.after = 'endslot';
  }
  async goDate() {
    const S = this.S, D = this.D;
    const d = S.dates.find(x => x.day === S.day && x.slot === S.slot); S.dates = S.dates.filter(x => x !== d);
    S.slotUsed = true; S.tmp.loc = d.loc;
    await this.io.bg(d.loc); S.display.bg = d.loc;
    const fest = this.festival();
    if (this.rnd() < 0.88 && this.canAppear(d.c)) {
      const evs = (D.dateScenes && D.dateScenes[d.c] || []).filter(h => this.cond(h.c));
      S.chars[d.c].last = S.day; S.chars[d.c].seen++; S.chars[d.c].aff += 1;
      S.tmp.enc = d.c;
      if (evs.length) { const cy = S.cyc; evs.sort((a, b) => (cy['D:' + a.scene] || 0) - (cy['D:' + b.scene] || 0)); const h = evs[0]; cy['D:' + h.scene] = (cy['D:' + h.scene] || 0) + 1; this.push(h.scene); }
      else { const hang = (D.hang[d.c] || []).filter(h => this.cond(h.c)); this.push(this.pick(hang).scene); }
    } else {
      // stood up — a note and a later make-up
      this.pushTemp([['say', '', this.pick(D.dateMiss).replace('$who', this.charName(d.c)), ''], ['say', '', this.pick(D.dateMissThink), '']]);
      this.queueLetter('sorry_' + d.c, true);
      this.diaryLine(this.pick(D.missDiary).replace('$who', this.charName(d.c)));
    }
    S.after = 'endslot';
  }
  async goClass() {
    const S = this.S, D = this.D; S.slotUsed = true; S.tmp.loc = 'hall';
    await this.io.bg('hall'); S.display.bg = 'hall';
    const pool = D.classes.filter(c => this.cond(c.c) && !(c.once && S.seenEv['C:' + c.scene]));
    const cy = S.cyc; pool.sort((a, b) => (cy['C:' + a.scene] || 0) - (cy['C:' + b.scene] || 0));
    const once = pool.filter(c => c.once); const pickc = once.length ? once[0] : pool[0];
    cy['C:' + pickc.scene] = (cy['C:' + pickc.scene] || 0) + 1; S.seenEv['C:' + pickc.scene] = S.day;
    S.flags.classes = (S.flags.classes || 0) + 1;
    this.grow('sense', 1); this.grow('channel', 1);
    this.push(pickc.scene); S.after = 'endslot';
  }
  async goGuide(c) {
    const S = this.S, D = this.D; S.slotUsed = true; S.tmp.loc = 'clinic'; S.tmp.enc = c;
    await this.io.bg('clinic'); S.display.bg = 'clinic';
    S.chars[c].last = S.day; S.chars[c].seen++;
    this.grow('channel', 2);
    if (this.D.scenes['int_crisis_' + c] && !S.flags['crisis_' + c] && S.day >= 8 && this.rnd() < 0.22) {
      S.flags['crisis_' + c] = 1; this.push('int_crisis_' + c); S.after = 'endslot'; return;
    }
    this.push(D.guide[c]); S.after = 'endslot';
  }
  async rest() {
    const S = this.S; S.slotUsed = true;
    S.load = clamp(S.load - (S.slot === 2 ? 20 : 12), 0, 100); this.grow('vigor', 1);
    await this.io.bg('room'); S.display.bg = 'room';
    const pool = this.D.restScenes.filter(r => r.slot.includes(S.slot) && this.cond(r.c));
    const cy = S.cyc; pool.sort((a, b) => (cy['R:' + a.scene] || 0) - (cy['R:' + b.scene] || 0));
    const r = pool[0]; cy['R:' + r.scene] = (cy['R:' + r.scene] || 0) + 1;
    this.push(r.scene); this.threadLine(0.3); S.after = 'endslot';
  }
  // ---------- letters ----------
  queueLetter(id, force) {
    const S = this.S, L = this.D.letters.find(x => x.id === id);
    if (!L) return false;
    if (S.letters.some(x => x.id === id) && !L.repeat) return false;
    if (!this.visible(L.from) || !S.chars[L.from].met) return false;
    S.letters.push({ id, d: S.day, s: S.slot, read: 0, reply: null });
    this.io.notify && this.io.notify('信箱裡有一封新的紙條。');
    return true;
  }
  letterTick() {
    const S = this.S; if (S.slot === 0 || S.chapter < 1) return;
    if (this.rnd() > 0.38) return;
    const pool = this.D.letters.filter(L => !L.manual && !S.letters.some(x => x.id === L.id) && S.chars[L.from].met && this.visible(L.from) && this.cond(L.c));
    if (!pool.length) return;
    const L = this.wpick(pool, l => 1 + Math.max(0, S.chars[l.from].aff) / 4);
    this.queueLetter(L.id);
  }
  replyLetter(idx, k) {
    const S = this.S, it = S.letters[idx]; if (!it || it.reply != null) return null;
    const L = this.D.letters.find(x => x.id === it.id); const r = L.replies[k]; if (!r) return null;
    it.reply = k; this.applyEff(r.e); S.chars[L.from].aff += 1;
    return r.r || '';
  }
  async visitTick() {
    const S = this.S, D = this.D; if (S.chapter < 1 || S.day < 6) return false;
    const cands = this.metList().filter(c => D.visits[c] && this.canAppear(c) && S.chars[c].aff >= 6 && S.day - S.chars[c].last >= 4);
    if (!cands.length || this.rnd() > 0.35) return false;
    const c = this.pick(cands);
    const pool = D.visits[c].filter(v => this.cond(v.c) && !S.seenEv['V:' + v.scene]);
    if (!pool.length) return false;
    const v = pool[0]; S.seenEv['V:' + v.scene] = S.day; S.chars[c].last = S.day; S.chars[c].seen++;
    S.tmp = { enc: c, visit: 1 };
    this.push(v.scene); S.after = 'menu'; // a visit doesn't use up her slot
    return true;
  }
  // ---------- time ----------
  async endSlot() {
    const S = this.S;
    S.slotStarted = false; S.slotUsed = false; S.tmp = {}; S.stack = []; S.tmpScenes = {};
    this.clearStage();
    if (S.slot < 2) { S.slot++; return; }
    await this.endDay();
  }
  async endDay() {
    const S = this.S, D = this.D;
    // diary
    const e = this.composeDiary();
    S.diary.push(e); if (S.diary.length > 100) S.diary.shift();
    this.lastDiary = e;
    S.today = [];
    // people drift
    for (const c of this.metList()) { const ch = S.chars[c]; if (ch.jeal > 0 && this.rnd() < 0.3) ch.jeal--; }
    S.load = clamp(S.load - 15, 0, 100);
    // "seen" consequences next day
    for (const k of Object.keys(S.flags)) if (k.startsWith('seen_') && typeof S.flags[k] === 'string') { const w = k.slice(5); S.chars[w].jeal += 2; S.flags['seenx_' + w] = S.flags[k]; delete S.flags[k]; }
    S.day++; S.slot = 0;
    S.wx = this.weatherFor(S.day);
    if (S.day > LAST_DAY) { this.decideEnding(); }
    if (this.io.dayEnd) await this.io.dayEnd(e, this);
  }
  weatherFor(day) {
    const D = this.D; if (D.weather[day]) return D.weather[day];
    const winter = day >= 19; const r = this.rnd();
    if (winter) return r < 0.18 ? '雪' : r < 0.3 ? '雨' : r < 0.4 ? '風' : '晴';
    return r < 0.22 ? '雨' : r < 0.32 ? '風' : '晴';
  }
  composeDiary() {
    const S = this.S, D = this.D;
    const lines = S.today.slice(0, 3);
    if (lines.length < 2) {
      const pool = D.diary_pool.filter(x => (!x.wx || x.wx === S.wx) && this.cond(x.c) && !(S.cyc['Y:' + x.t] > 0 && D.diary_pool.length > 30));
      const x = this.pick(pool.length ? pool : D.diary_pool); S.cyc['Y:' + x.t] = (S.cyc['Y:' + x.t] || 0) + 1; lines.push(this.sub(x.t));
    }
    let tail = '';
    if (S.wx === '雨' || S.courage % 4 === 3 || this.rnd() < 0.18) tail = this.sub(this.pick(D.diary_tails));
    return { d: S.day, wx: S.wx, lines, tail };
  }
  // ---------- endings (結局.md priority) ----------
  // ---------- 結局：由名簿、相處過的夜晚與關鍵選擇決定 ----------
  full(c) {
    const S = this.S, F = S.flags, h = this.heart(c);
    if (c === 'cass') return !!F.cass_route_ok && !!F.confess_cass && !F.cass_part;
    if (c === 'flor' || c === 'azel') return !!F['confess_' + c] && h >= 2;
    return (!!F['roster_' + c] || (c === 'joren' && !!F.vow_joren)) && h >= 2;
  }
  steady(c) { return this.heart(c) >= 2; }
  decideEnding() {
    const S = this.S, D = this.D, F = S.flags;
    const vis = Object.keys(D.chars).filter(c => this.visible(c) && S.chars[c].met);
    const byHeart = (a, b) => this.heart(b) - this.heart(a) || S.chars[b].aff - S.chars[a].aff;
    const fulls = vis.filter(c => c !== 'cass' && this.full(c)).sort(byHeart);
    let id = null;
    for (const b of D.endings.filter(e => e.kind === 'bad' && e.flag)) if (F[b.flag]) { id = b.id; break; }
    if (!id && F.cass_unlocked && this.full('cass')) { if (fulls.includes('raph')) id = 'cross_cass_raph'; else if (!fulls.length) id = 'solo_cass'; }
    if (!id && F.cass_unlocked && F.cass_part && !fulls.length) id = 'bitter_cass';
    if (!id && PUBLIC.every(c => F['roster_' + c] && this.heart(c) >= 1) && F.public_conflict_resolved && F.cut_power_sealed) id = 'harem';
    if (!id && fulls.length >= 2) {
      let best = null, bs = -1;
      for (const e of D.endings.filter(e => e.kind === 'combo' || e.kind === 'core')) {
        if (!e.members.every(c => fulls.includes(c))) continue;
        if (e.need && !this.cond(e.need)) continue;
        const sc = e.members.length * 1000 + e.members.reduce((a, c) => a + this.heart(c), 0) + this.rosterBonus(e.members);
        if (sc > bs) { bs = sc; best = e; }
      }
      if (best) id = best.id;
    }
    if (!id && fulls.length) id = this.heart(fulls[0]) >= 3 ? 'solo_' + fulls[0] : 'bitter_' + fulls[0];
    if (!id) { const st = vis.filter(c => c !== 'cass' && this.steady(c)).sort(byHeart); if (st.length) id = 'bitter_' + st[0]; }
    if (!id) id = 'bad_noname';
    if (!D.endings.find(e => e.id === id)) id = 'bad_noname';
    S.ending = id; S.phase = 'end';
    this.P.endings[id] = 1;
    const e = D.endings.find(x => x.id === id);
    if (e && e.scene) this.push(e.scene);
    return id;
  }
  rosterBonus(members) { let b = 0; members.forEach(m => { if (this.S.flags['roster_' + m]) b += 10; }); return b; }
}
Game.BEAT_HOOKS = {
  grev: ['隊長還沒交代的事', '他夜裡一個人練劍', '他把累藏得太好', '營房那盞不肯熄的燈', '他終於肯說一次累', '他想要一個早晨', '最後一段他自己的路'],
  jasp: ['那個愛笑的記錄員', '他筆記裡的空白', '報告寫給誰看', '他的玩笑開始不像玩笑', '一份只寄給我的東西', '他不想再寫報告', '笑容底下的那句話'],
  hugh: ['他總是戴著耳罩', '太吵的世界', '他聽見了不該聽的', '把音量調小一點', '觀星臺上的安靜', '他第一次不躲', '只剩我的聲音'],
  bram: ['不肯多說話的人', '他身上的舊傷', '他還記得前任嚮導', '他怕我也會消失', '還在的人', '擁抱比話重', '他要我答應一件事'],
  theo: ['年紀最小的那一個', '他後頸的裝置', '他想證明自己不是工具', '遠程的開關', '他不是零件', '他叫我的名字', '他要我當他的錨'],
  raph: ['疏導室的醫師', '一杯等人的茶', '他抽屜裡的程序', '他不肯開的刀', '處方以外的話', '他摘下眼鏡', '那份改寫過的程序'],
  elia: ['那位皇太子', '金線領口下的人', '王室的請帖', '他不甘只被當成王室', '宮裡的那扇窗', '他想主導，也想被打斷', '一份法理之外的邀請'],
  zieg: ['第一隊的那個人', '他只想贏', '演武之後的他', '他問我還能不能更深', '輸給我的那一次', '他開始先問', '他想要的不是勝利'],
  thane: ['夜路上的影子', '他不留名字', '碼頭邊的燈', '下街的火', '他敲了三下窗', '他終於說了名字'],
  joren: ['東門的值班衛兵', '沒有精神線的人', '他手是熱的', '他傻站著等', '一份不靠線的約', '到早上為止', '他想守的東西'],
  flor: ['一扇朝東的窗', '沒寄出的信', '他想被看見', '他要我說一句真話', '窗外的早晨'],
  azel: ['留紙條的人', '舊評級所的事', '他要我安全', '他終於靠近', '他想留下來']
};
Game.NPC_SPEAKERS = { '教官': 'instr', '老教官': 'oldinstr', '護士': 'nurse', '書記官': 'clerk', '低年級': 'junior', '低年級生': 'junior', '衛兵': 'guard', '護衛': 'guard', '講師': 'lector', '評級官': 'rater', '老闆娘': 'innkeep', '侍從': 'attendant', '館員': 'librarian', '圖書館員': 'librarian', '見習生': 'trainee' };
const QZ = { Game, SLOTS, WEEK, PUBLIC, SEVENTH, HIDDEN, LAST_DAY };
if (typeof module !== 'undefined' && module.exports) module.exports = QZ; else root.QZ = QZ;
})(typeof window !== 'undefined' ? window : globalThis);
