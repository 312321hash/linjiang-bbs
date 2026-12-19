/* 夜班 · 内科病区 —— 样机 v0.2（分步配药） */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const pad = (n) => (n < 10 ? '0' + n : '' + n);
const TICK_MS = 1333; // 1.333 秒 = 游戏里 1 分钟（02:00→05:00 共 4 分钟）

const VIALS = [
  { id: 'ns250', n: '0.9%氯化钠', s: '250ml', type: 'bottle', ml: 250 },
  { id: 'ns500', n: '0.9%氯化钠', s: '500ml', type: 'bottle', ml: 500 },
  { id: 'ns100', n: '0.9%氯化钠', s: '100ml', type: 'bottle', ml: 100 },
  { id: 'gs250', n: '5%葡萄糖', s: '250ml', type: 'bottle', ml: 250 },
  { id: 'gs500', n: '5%葡萄糖', s: '500ml', type: 'bottle', ml: 500 },
  { id: 'kcl10', n: '10%氯化钾', s: '10ml', type: 'amp', ml: 10 },
  { id: 'cacl10', n: '氯化钙', s: '10ml', type: 'amp', ml: 10 },
  { id: 'dex5', n: '地塞米松', s: '5mg', type: 'amp', ml: 1 },
  { id: 'cef2g', n: '头孢曲松钠', s: '2.0g', type: 'powder', ml: 0 },
  { id: 'cef15', n: '头孢呋辛钠', s: '1.5g', type: 'powder', ml: 0 },
  { id: 'vc2', n: '维生素C', s: '2ml', type: 'amp', ml: 2 },
  { id: 'ins', n: '胰岛素', s: '400U', type: 'amp', ml: 10 },
];
const vmap = {}; VIALS.forEach(v => vmap[v.id] = v);
const vname = (id) => vmap[id] ? vmap[id].n + ' ' + vmap[id].s : id;

/* 真实临床常见配伍（一瓶基础液 + 一支附加药） */
const MED_COMBOS = [
  { base: 'ns250', add: 'dex5', note: '地塞米松 5mg 入壶' },
  { base: 'ns250', add: 'vc2', note: '维生素C 2ml' },
  { base: 'ns500', add: 'kcl10', note: '10%氯化钾 10ml，缓慢静滴' },
  { base: 'gs250', add: 'vc2', note: '维生素C 2ml' },
  { base: 'gs500', add: 'kcl10', note: '10%氯化钾 10ml，缓慢静滴' },
  { base: 'ns500', add: 'cacl10', note: '氯化钙 10ml，缓慢静滴' },
  { base: 'gs250', add: 'dex5', note: '地塞米松 5mg' },
];
function makeOrders() {
  const beds = S.water.map(r => ({ bed: r.bed, name: r.name }));
  const pool = MED_COMBOS.slice().sort(() => Math.random() - 0.5).slice(0, beds.length);
  const dues = [170, 190, 215, 235];
  return beds.map((b, i) => ({
    bed: b.bed, name: b.name, need: [pool[i].base, pool[i].add],
    note: pool[i].note, done: false, due: dues[i] || 235
  }));
}
function bedOrder(bed) { return S.orders.find(o => o.bed === bed); }

const S = {
  running: false, paused: false, ended: false,
  minutes: 120,
  fear: 12,
  orders: [
    { bed: '3床', name: '王秀兰', need: ['ns250', 'dex5'], done: false, due: 170 },
    { bed: '5床', name: '周德海', need: ['ns250', 'kcl10'], done: false, due: 190 },
    { bed: '8床', name: '张素芬', need: ['gs250', 'vc2'], done: false, due: 215 },
    { bed: '6床', name: '孙桂英', need: ['ns250', 'cacl10'], done: false, due: 235 },
  ],
  sel: null, tray: [], stage: 0, ampScratched: false,
  records: 0, recEffect: 1,
  water: [
    { bed: '3床', name: '王秀兰', left: 78, warned: false, lowWarned: false },
    { bed: '5床', name: '周德海', left: 52, warned: false, lowWarned: false },
    { bed: '6床', name: '孙桂英', left: 91, warned: false, lowWarned: false },
    { bed: '8床', name: '张素芬', left: 34, warned: false, lowWarned: false },
  ],
  waterSel: null, waterStep: 0, waterDone: 0,
  waterMode: 'list', waterWalk: 0, waterDoorOpen: false,
  takeout: { status: 'none', readyAt: 0 }, takeoutCount: 0,
  medsOpen: false, nextInterrupt: 140,
  eventsDone: {}, fearWarned: false,
  nextAmbient: 134,
  alarm: null,
  night: 1, ivName: false, wrist: false,
};

/* ---------- 音效（Web Audio 实时合成） ---------- */
const A = {
  ctx: null, master: null, on: true, ambient: false, heartOn: false, heartTimer: null,
  breathOn: false, breathTimer: null, clockTimer: null,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    try {
      this.ctx = new C();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(this.ctx.destination);
      if (this.ctx.state === 'suspended') this.ctx.resume();
      this.startAmbient();
    } catch (e) { this.ctx = null; }
  },
  toggle() {
    if (!this.ctx) { this.init(); return; }
    this.on = !this.on;
    this.master.gain.setTargetAtTime(this.on ? 0.55 : 0, this.ctx.currentTime, 0.05);
    const b = $('#muteBtn'); if (b) b.textContent = this.on ? '声' : '静';
  },
  startAmbient() {
    if (this.ambient) return;
    this.ambient = true;
    const c = this.ctx;
    [[50, 0.05], [100, 0.02], [150, 0.012]].forEach(([f, v]) => {
      const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const g = c.createGain(); g.gain.value = v;
      o.connect(g); g.connect(this.master); o.start();
    });
    const buf = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
    const d = buf.getChannelData(0); let last = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    }
    const src = c.createBufferSource(); src.buffer = buf; src.loop = true;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
    const ng = c.createGain(); ng.gain.value = 0.05;
    src.connect(lp); lp.connect(ng); ng.connect(this.master); src.start();
    // 挂钟滴答
    this.clockTimer = setInterval(() => {
      if (this.on && this.ctx) this.noise(0.02, 'bandpass', 2400, 0.006);
    }, 1000);
  },
  tone(freq, dur, type = 'sine', vol = 0.1, when = 0, slideTo = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + when;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  },
  noise(dur, ftype, freq, vol, when = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + when;
    const buf = c.createBuffer(1, Math.max(1, Math.floor(c.sampleRate * dur)), c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const src = c.createBufferSource(); src.buffer = buf;
    const f = c.createBiquadFilter(); f.type = ftype; f.frequency.value = freq;
    const g = c.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t);
  },
  sfx(name) {
    if (!this.ctx || !this.on) return;
    switch (name) {
      case 'click': this.tone(620, 0.05, 'square', 0.035); break;
      case 'paper': this.noise(0.25, 'highpass', 1400, 0.09); break;
      case 'pen': this.noise(0.35, 'bandpass', 2200, 0.05); break;
      case 'glass': this.tone(2400, 0.12, 'sine', 0.05); this.tone(3100, 0.1, 'sine', 0.03, 0.04); break;
      case 'break': this.noise(0.25, 'highpass', 2600, 0.12); this.tone(3000, 0.15, 'triangle', 0.05); break;
      case 'scrape': this.noise(0.18, 'bandpass', 3000, 0.05); break;
      case 'snap': this.tone(900, 0.07, 'square', 0.04); break;
      case 'squirt': this.noise(0.2, 'lowpass', 600, 0.05); this.tone(500, 0.15, 'sine', 0.03); break;
      case 'dial': this.tone(425, 0.35, 'sine', 0.04); this.tone(425, 0.35, 'sine', 0.04, 0.5); break;
      case 'phone':
        for (let r = 0; r < 3; r++) {
          this.tone(1000, 0.55, 'square', 0.07, r * 0.95);
          this.tone(800, 0.55, 'square', 0.05, r * 0.95);
        }
        break;
      case 'bell': this.tone(1046, 0.35, 'sine', 0.08); this.tone(784, 0.5, 'sine', 0.06, 0.28); break;
      case 'step':
        for (let i = 0; i < 4; i++) {
          this.noise(0.14, 'lowpass', 220 + (i % 2) * 40, 0.11, i * 0.42);
          this.tone(64, 0.14, 'sine', 0.07, i * 0.42);
          this.noise(0.05, 'bandpass', 900, 0.03, i * 0.42 + 0.01);
        }
        break;
      case 'wheel': this.noise(1.2, 'lowpass', 260, 0.04); break;
      case 'drip': this.tone(1300, 0.03, 'sine', 0.02); break;
      case 'flicker': this.noise(0.08, 'highpass', 3200, 0.05); this.tone(100, 0.3, 'sawtooth', 0.015); break;
      case 'chair': this.noise(0.3, 'bandpass', 500, 0.06); this.tone(120, 0.25, 'sine', 0.03); break;
      case 'door': this.tone(90, 0.5, 'sawtooth', 0.03, 0, 150); break;
      case 'thud': this.noise(0.22, 'lowpass', 200, 0.08); this.tone(60, 0.22, 'sine', 0.05); break;
      case 'cough': this.noise(0.18, 'bandpass', 450, 0.045); this.noise(0.22, 'bandpass', 380, 0.03, 0.22); break;
      case 'bed': this.tone(90, 0.4, 'sawtooth', 0.012, 0, 140); this.noise(0.3, 'bandpass', 700, 0.02, 0.05); break;
      case 'elevator': this.tone(1320, 0.35, 'sine', 0.03); this.tone(990, 0.5, 'sine', 0.025, 0.22); this.noise(0.25, 'lowpass', 200, 0.04, 0.7); break;
      case 'murmur': this.noise(1.6, 'bandpass', 320, 0.02); this.noise(1.2, 'bandpass', 520, 0.015, 0.3); break;
      case 'page': this.noise(0.18, 'highpass', 1800, 0.06); this.noise(0.22, 'highpass', 1600, 0.05, 0.16); break;
      case 'keypad': this.tone(1200, 0.06, 'square', 0.03); this.tone(1350, 0.06, 'square', 0.03, 0.12); this.tone(1200, 0.06, 'square', 0.03, 0.24); break;
      case 'bag': this.noise(0.3, 'bandpass', 2500, 0.05); this.noise(0.2, 'bandpass', 3000, 0.04, 0.2); break;
      case 'bubble': for (let i = 0; i < 3; i++) this.tone(180 + i * 30, 0.12, 'sine', 0.03, i * 0.22, 120); break;
      case 'monitor': this.tone(880, 0.18, 'sine', 0.03); this.tone(880, 0.18, 'sine', 0.03, 0.22); break;
      case 'chime': this.tone(880, 0.18, 'sine', 0.03); this.tone(1174, 0.3, 'sine', 0.025, 0.16); break;
      case 'whisper': this.noise(1.4, 'bandpass', 1600, 0.02); this.noise(1.2, 'bandpass', 2200, 0.015, 0.5); break;
      case 'knock': for (let i = 0; i < 3; i++) this.noise(0.09, 'lowpass', 260, 0.05, i * 0.16); break;
    }
  },
  breath(on) {
    if (on === this.breathOn) return;
    this.breathOn = on;
    if (this.breathTimer) { clearInterval(this.breathTimer); this.breathTimer = null; }
    if (on) {
      const cycle = () => {
        if (!this.on || !this.ctx) return;
        this.noise(0.9, 'bandpass', 600, 0.018);
        setTimeout(() => this.noise(0.8, 'bandpass', 450, 0.014), 1300);
      };
      cycle();
      this.breathTimer = setInterval(cycle, 3200);
    }
  },
  heart(on) {
    if (on === this.heartOn) return;
    this.heartOn = on;
    if (this.heartTimer) { clearInterval(this.heartTimer); this.heartTimer = null; }
    if (on && this.ctx) {
      const beat = () => { this.tone(58, 0.12, 'sine', 0.07); this.tone(50, 0.14, 'sine', 0.05, 0.17); };
      beat();
      this.heartTimer = setInterval(beat, 900);
    }
  }
};

/* ---------- 通用 ---------- */
function toast(msg, ms = 3600) {
  const d = document.createElement('div');
  d.className = 'toast'; d.textContent = msg;
  $('#toasts').appendChild(d);
  setTimeout(() => d.remove(), ms);
}
function setMsg(el, txt, cls = '') {
  const e = typeof el === 'string' ? $(el) : el;
  if (!e) return;
  e.textContent = txt; e.className = 'msg ' + cls;
}
function flicker() {
  const t = $('.tube');
  if (!t) return;
  t.classList.add('flicker');
  A.sfx('flicker');
  setTimeout(() => t.classList.remove('flicker'), 1600);
}
function shakeFrame() {
  const f = $('#frame'); f.classList.add('shake');
  setTimeout(() => f.classList.remove('shake'), 400);
}
function clockText() {
  const m = S.minutes % 1440;
  return pad(Math.floor(m / 60)) + ':' + pad(m % 60);
}
function showPopup(title, text, buttons) {
  S.paused = true;
  $('#popTitle').textContent = title;
  $('#popText').textContent = text;
  const box = $('#popBtns'); box.innerHTML = '';
  buttons.forEach(b => {
    const btn = document.createElement('button');
    btn.textContent = b.label;
    btn.onclick = () => {
      $('#ov-pop').classList.remove('open');
      S.paused = false;
      if (b.fn) b.fn();
    };
    box.appendChild(btn);
  });
  $('#ov-pop').classList.add('open');
}
function openOv(name) { $('#ov-' + name).classList.add('open'); }
function closeOv(name) {
  $('#ov-' + name).classList.remove('open');
  if (name === 'meds') S.medsOpen = false;
  A.sfx('click');
}

/* ---------- 状态 ---------- */
function renderStatus() {
  const f = Math.max(0, Math.min(100, S.fear));
  $('#clock').textContent = clockText();
  const wt = $('#wallTime'); if (wt) wt.textContent = clockText();
  const pc = $('#phClock'); if (pc) pc.textContent = clockText();
  $('#fearFill').style.width = f + '%';
  $('#fearNum').textContent = Math.round(f);
  $('#frame').classList.toggle('scared', f >= 65);
  A.heart(f >= 65 && !!A.ctx);
  A.breath(f >= 78 && !!A.ctx);
  if (f >= 72 && !S.fearWarned) {
    S.fearWarned = true;
    toast('你的手有点抖。');
  }
  updateTaskbar();
}
function updateTaskbar() {
  const meds = S.orders.filter(o => o.done).length;
  $('#tbMeds').textContent = meds + ' / ' + S.orders.length;
  const low = S.water.filter(r => r.left <= 20).length;
  $('#tbWater').textContent = low ? low + ' 告急' : '正常';
  $('#tbRec').textContent = S.records;
  $('#tbAlarm').textContent = S.alarm ? S.alarm.bed : '—';
}

/* ---------- 配药 · 分步 ---------- */
function openMeds() {
  S.medsOpen = true;
  A.sfx('page');
  S.nextInterrupt = S.minutes + 16 + Math.floor(Math.random() * 14);
  renderOrders(); renderMeds();
  openOv('meds');
}
function orderText(o) { return o.need.map(vname).join(' ＋ '); }
function renderOrders() {
  const box = $('#orders'); box.innerHTML = '';
  S.orders.forEach((o, i) => {
    const d = document.createElement('div');
    d.className = 'order' + (o.done ? ' done' : '') + (S.sel === i ? ' sel' : '');
    d.innerHTML = '<div class="o1"><b>' + o.bed + ' · ' + o.name + '</b></div>' +
      '<div class="o2">' + orderText(o) + '</div>' +
      '<div class="o3">' + (o.note ? o.note + '　·　' : '') + '三查七对：床号 · 姓名 · 药名 · 剂量 · 用法</div>' +
      '<div class="o4"><span class="dl" data-oi="' + i + '"></span></div>';
    if (!o.done) d.onclick = () => {
      S.sel = i; S.tray = []; S.stage = 0; S.ampScratched = false;
      setMsg('#medMsg', '正在配：' + o.bed + ' ' + o.name + '。');
      renderOrders(); renderMeds();
    };
    box.appendChild(d);
  });
  refreshDeadlines();
}
function refreshDeadlines() {
  $$('.dl').forEach(el => {
    const i = +el.dataset.oi, o = S.orders[i];
    if (!o) return;
    if (o.done) { el.textContent = '已配好'; el.classList.remove('late'); return; }
    const left = o.due - S.minutes;
    if (left > 0) {
      el.textContent = '限 ' + pad(Math.floor(o.due / 60)) + ':' + pad(o.due % 60) + ' 前（还有 ' + left + ' 分钟）';
      el.classList.remove('late');
    } else {
      el.textContent = '已超时';
      el.classList.add('late');
    }
  });
}
function renderMeds() {
  const steps = $('#steps'), stage = $('#medStage');
  if (S.sel === null) {
    steps.innerHTML = '';
    stage.innerHTML = '<div class="dimtip">先点一张医嘱。</div>';
    return;
  }
  const o = S.orders[S.sel];
  const NAMES = ['取药', '掰安瓿', '抽药', '加药', '贴标签', '写瓶签', '核对'];
  steps.innerHTML = NAMES.map((n, i) =>
    '<span class="stp ' + (i === S.stage ? 'on' : '') + (i < S.stage ? ' done' : '') + '">' + (i + 1) + ' ' + n + '</span>').join('');
  if (o.done) { stage.innerHTML = '<div class="msg good">这张已经配好了。</div>'; return; }
  const ampId = o.need.find(id => vmap[id].type === 'amp');
  const botId = o.need.find(id => vmap[id].type === 'bottle');
  const amp = vmap[ampId], bot = vmap[botId];
  if (S.stage === 0) renderGet(stage, o);
  else if (S.stage === 1) renderAmp(stage, o, amp);
  else if (S.stage === 2) renderDraw(stage, o, amp);
  else if (S.stage === 3) renderInject(stage, o, amp, bot);
  else if (S.stage === 4) renderLabel(stage, o, amp, bot);
  else if (S.stage === 5) renderTag(stage, o, amp);
  else renderCheck(stage, o, amp, bot);
}
function renderGet(stage, o) {
  stage.innerHTML = '<div class="sectitle">① 取药 <span class="dimtip">' + o.bed + ' ' + o.name + '</span></div>' +
    '<div id="shelf" class="shelf"></div>' +
    '<div class="traybox"><div class="trayhead"><span>治 疗 盘</span><span id="trayHint" class="dimtip">已选 0 / 2 件</span></div>' +
    '<div id="tray"></div></div>' +
    '<button id="btnStage" class="bigbtn">取 好 了</button>';
  renderShelf(); renderTray();
  $('#btnStage').onclick = () => {
    const a = [...S.tray].sort().join(','), b = [...o.need].sort().join(',');
    if (a === b) { S.stage = 1; A.sfx('paper'); setMsg('#medMsg', '取好了。' + o.bed + ' ' + o.name + '。'); renderMeds(); }
    else {
      A.sfx('click'); S.fear += 5; S.tray = []; shakeFrame();
      setMsg('#medMsg', '拿的不对。医嘱上是“' + orderText(o) + '”。', 'bad');
      renderStatus(); renderMeds();
    }
  };
}
function renderShelf() {
  const box = $('#shelf'); if (!box) return;
  box.innerHTML = '';
  VIALS.forEach(v => {
    const b = document.createElement('button');
    b.className = 'vial' + (S.tray.includes(v.id) ? ' on' : '');
    b.innerHTML = '<b>' + v.n + '</b><span>' + v.s + '</span>';
    b.onclick = () => pickVial(v.id);
    box.appendChild(b);
  });
}
function pickVial(id) {
  if (S.sel === null || S.stage !== 0) return;
  A.sfx('glass');
  if (S.tray.includes(id)) S.tray = S.tray.filter(x => x !== id);
  else {
    if (S.tray.length >= 2) { setMsg('#medMsg', '治疗盘就放得下两样。先放回去一件。', 'bad'); return; }
    S.tray.push(id);
  }
  renderShelf(); renderTray();
}
function renderTray() {
  const box = $('#tray'); if (!box) return;
  box.innerHTML = '';
  if (!S.tray.length) box.innerHTML = '<span style="color:#4f6058;font-size:11px;">（空）</span>';
  else S.tray.forEach(id => {
    const c = document.createElement('span'); c.className = 'chip'; c.textContent = vname(id);
    box.appendChild(c);
  });
  const hint = $('#trayHint'); if (hint) hint.textContent = '已选 ' + S.tray.length + ' / 2 件';
}
function renderAmp(stage, o, amp) {
  stage.innerHTML = '<div class="sectitle">② 掰安瓿 <span class="dimtip">' + amp.n + ' ' + amp.s + '</span></div>' +
    '<div class="ampwrap"><div class="ampoule' + (S.ampScratched ? ' broken' : '') + '"><i class="lq"></i></div></div>' +
    '<div class="msg" id="ampMsg">' + (S.ampScratched ? '划好了。沿着划痕掰。' : '先用砂轮划一下瓶颈。') + '</div>' +
    '<button id="btnStage" class="bigbtn">' + (S.ampScratched ? '掰 开' : '用砂轮划一下瓶颈') + '</button>';
  $('#btnStage').onclick = () => {
    if (!S.ampScratched) { S.ampScratched = true; A.sfx('scrape'); renderMeds(); return; }
    S.stage = 2; A.sfx('break'); setMsg('#medMsg', '掰开了。断面很齐。'); renderMeds();
  };
}
function renderDraw(stage, o, amp) {
  const step = amp.ml <= 1 ? 0.05 : (amp.ml <= 2 ? 0.1 : 0.5);
  stage.innerHTML = '<div class="sectitle">③ 抽药 <span class="dimtip">' + amp.n + ' ' + amp.s + '</span></div>' +
    '<div class="syringewrap"><div class="syringe"><i id="syrFill"></i></div>' +
    '<input type="range" id="syr" min="0" max="' + amp.ml + '" step="' + step + '" value="0">' +
    '<div class="syrRead">抽了 <b id="syrVal">0.0</b> ml</div></div>' +
    '<button id="btnStage" class="bigbtn">确认抽药</button>';
  const r = $('#syr'), f = $('#syrFill'), v = $('#syrVal');
  const upd = () => { const x = parseFloat(r.value); f.style.width = (x / amp.ml * 100) + '%'; v.textContent = x.toFixed(1); };
  r.oninput = upd; upd();
  $('#btnStage').onclick = () => {
    const x = parseFloat(r.value);
    if (Math.abs(x - amp.ml) <= amp.ml * 0.12) {
      S.stage = 3; A.sfx('snap'); setMsg('#medMsg', '抽了 ' + amp.ml + ' ml。针管里没有气泡。'); renderMeds();
    } else {
      S.fear += 3;
      setMsg('#medMsg', x < amp.ml ? '抽少了。安瓿里还剩一点。' : '抽多了。针管里有气泡。', 'bad');
      renderStatus();
    }
  };
}
function renderInject(stage, o, amp, bot) {
  stage.innerHTML = '<div class="sectitle">④ 加药 <span class="dimtip">' + bot.n + ' ' + bot.s + '</span></div>' +
    '<div class="injectwrap"><div class="bottle"><i></i></div>' +
    '<div class="msg">把 ' + amp.n + ' 抽好的 ' + amp.ml + ' ml，注进 ' + bot.n + ' ' + bot.s + '。</div>' +
    '<button id="btnStage" class="bigbtn">注 入</button></div>';
  $('#btnStage').onclick = () => { S.stage = 4; A.sfx('squirt'); setMsg('#medMsg', '注进去了。瓶里起了一点细泡。'); renderMeds(); };
}
function renderLabel(stage, o, amp, bot) {
  const others = S.orders.filter(x => x !== o);
  const right = o.name + '　' + o.bed + '　' + bot.n + ' ' + bot.s + ' ＋ ' + amp.n + ' ' + amp.s;
  const wrong1 = o.name + '　' + others[0].bed + '　' + bot.n + ' ' + bot.s + ' ＋ ' + amp.n + ' ' + amp.s;
  const wrong2 = others[1].name + '　' + o.bed + '　' + bot.n + ' ' + bot.s + ' ＋ ' + amp.n + ' ' + amp.s;
  const opts = [right, wrong1, wrong2].sort(() => Math.random() - 0.5);
  stage.innerHTML = '<div class="sectitle">⑤ 贴标签 <span class="dimtip">哪一张是这瓶的</span></div>' +
    '<div class="labels">' + opts.map(t =>
      '<div class="labelopt" data-ok="' + (t === right) + '">' + t + '</div>').join('') + '</div>';
  $$('.labelopt', stage).forEach(el => el.onclick = () => {
    A.sfx('paper');
    if (el.dataset.ok === 'true') { S.stage = 5; setMsg('#medMsg', '贴上了。'); renderMeds(); }
    else { S.fear += 4; shakeFrame(); setMsg('#medMsg', '贴错了。床号和姓名对不上。', 'bad'); renderStatus(); }
  });
}
function renderTag(stage, o, amp) {
  const shuf = (a) => a.slice().sort(() => Math.random() - 0.5);
  const beds = shuf(['3床', '5床', '6床', '8床']);
  const names = shuf(['王秀兰', '周德海', '张素芬', '孙桂英']);
  const drugs = shuf(['地塞米松', '10%氯化钾', '维生素C', '氯化钙']);
  const opt = (arr) => arr.map(x => '<option>' + x + '</option>').join('');
  stage.innerHTML = '<div class="sectitle">⑥ 写瓶签 <span class="dimtip">用楷体写清楚</span></div>' +
    '<div class="tagform">' +
    '<div class="tagrow"><span>床号</span><select id="tagBed">' + opt(beds) + '</select></div>' +
    '<div class="tagrow"><span>姓名</span><select id="tagName">' + opt(names) + '</select></div>' +
    '<div class="tagrow"><span>药名</span><select id="tagDrug">' + opt(drugs) + '</select></div>' +
    '<div class="tagrow"><span>剂量</span><b>' + amp.s + '</b></div>' +
    '<div class="tagrow"><span>签名</span><b>林小满</b></div>' +
    '</div><button id="btnStage" class="bigbtn">写 好 了</button>';
  $('#btnStage').onclick = () => {
    const ok = $('#tagBed').value === o.bed && $('#tagName').value === o.name && $('#tagDrug').value === amp.n;
    if (ok) { S.stage = 6; A.sfx('pen'); setMsg('#medMsg', '瓶签写好了。'); renderMeds(); }
    else { S.fear += 4; shakeFrame(); setMsg('#medMsg', '瓶签写错了。重新看医嘱。', 'bad'); renderStatus(); }
  };
}
function renderCheck(stage, o, amp, bot) {
  stage.innerHTML = '<div class="sectitle">⑦ 核对 <span class="dimtip">三查七对</span></div>' +
    '<div class="checklist">床号：' + o.bed + '　姓名：' + o.name + '<br>' +
    '药名：' + bot.n + ' ' + bot.s + ' ＋ ' + amp.n + ' ' + amp.s + '<br>' +
    '用法：静脉滴注　时间：02:00<br>配药人：林小满</div>' +
    '<button id="btnStage" class="bigbtn">核对 · 签字</button>';
  $('#btnStage').onclick = () => {
    o.done = true;
    S.fear = Math.max(0, S.fear - 4);
    A.sfx('paper'); A.sfx('chime');
    S.tray = []; S.ampScratched = false; S.stage = 0;
    setMsg('#medMsg', '贴好签了。' + o.bed + ' ' + o.name + '。', 'good');
    const next = S.orders.findIndex(x => !x.done);
    S.sel = next >= 0 ? next : null;
    if (next < 0) setMsg('#medMsg', '今晚的药都配好了。治疗盘空了。', 'good');
    renderStatus(); renderOrders(); renderMeds();
  };
}

/* ---------- 换水（走过去 → 推门 → 关门 → 换水 → 出门） ---------- */
function openWater() {
  A.sfx('click');
  S.waterMode = 'list';
  renderWater();
  openOv('water');
}
function waterBg(mode) {
  const bg = $('#ov-water .ovbg'); if (!bg) return;
  bg.style.backgroundImage = (mode === 'room' || mode === 'done') ? "url('bg/ward.jpg')" : "url('bg/corridor.jpg')";
}
function renderWater() {
  const stage = $('#waterStage'); if (!stage) return;
  waterBg(S.waterMode);
  const htitle = $('#ov-water .ovhead span');
  if (htitle) htitle.textContent = (S.waterMode === 'room' || S.waterMode === 'done') ? '病房 · 换水' : '走廊 · 换水';
  if (S.waterMode === 'list') renderWaterList(stage);
  else if (S.waterMode === 'walk') renderWaterWalk(stage);
  else if (S.waterMode === 'door') renderWaterDoor(stage);
  else if (S.waterMode === 'room') renderWaterRoom(stage);
  else renderWaterDone(stage);
}
function renderWaterList(stage) {
  let h = '<div class="sectitle">床 位 输 液 <span class="dimtip">先配好药，才能换水</span></div><div id="rooms">';
  S.water.forEach((r, i) => {
    const od = bedOrder(r.bed);
    const ready = !od || od.done;
    h += '<div class="room' + (r.left < 45 ? ' need' : '') + (ready ? '' : ' locked') + '" data-wi="' + i + '">' +
      '<div class="r1">' + r.bed + ' ' + r.name + '</div>' +
      '<div class="r2">' + (ready ? '输液余量' : '药还没配') + '</div>' +
      '<div class="rbar"><i style="width:' + Math.max(0, Math.round(r.left)) + '%"></i></div>' +
      '<div class="r3">' + (ready ? (r.left <= 0 ? '已滴空' : Math.round(r.left) + '%') : '需先配药') + '</div></div>';
  });
  h += '</div>';
  stage.innerHTML = h;
  $$('.room', stage).forEach(el => el.onclick = () => {
    const r = S.water[+el.dataset.wi];
    const od = bedOrder(r.bed);
    if (od && !od.done) {
      A.sfx('click');
      setMsg('#waterMsg', r.bed + ' 的药还没配好，换不了水。', 'bad');
      return;
    }
    S.waterSel = +el.dataset.wi; S.waterWalk = 0; S.waterMode = 'walk';
    A.sfx('click'); renderWater();
  });
  setMsg('#waterMsg', '走廊很安静。先配好药，再走到病房门口。');
}
function renderWaterWalk(stage) {
  const r = S.water[S.waterSel]; if (!r) { S.waterMode = 'list'; renderWater(); return; }
  const taps = 3;
  const left = Math.max(0, taps - S.waterWalk);
  const notes = ['日光灯有点响。你听见自己的鞋跟。', '走廊尽头有扇门没关严。', '已经到门口了。'];
  stage.innerHTML = '<div class="walkbox">' +
    '<div class="walktitle">去 ' + r.bed + ' ' + r.name + '</div>' +
    '<div class="walkdist">还有 ' + (left * 3) + ' 米</div>' +
    '<div class="walknote">' + notes[Math.min(S.waterWalk, 2)] + '</div>' +
    '<div class="walkdots">' + [0, 1, 2].map(i => '<i class="' + (i < S.waterWalk ? 'on' : '') + '"></i>').join('') + '</div>' +
    '<button id="walkBtn" class="bigbtn">' + (S.waterWalk < taps ? '往 前 走' : '到 了') + '</button></div>';
  $('#walkBtn').onclick = () => {
    A.sfx('step'); S.minutes += 1;
    if (Math.random() < 0.16) {
      showPopup('走廊', '身后有人叫了你一声。\n\n你没有回头。', [
        { label: '继续走', fn: () => { S.fear += 3; renderStatus(); } },
        { label: '回头', fn: () => { S.fear += 6; setMsg('#waterMsg', '走廊里只有你自己的影子。', 'bad'); renderStatus(); renderWater(); } },
      ]);
      return;
    }
    S.waterWalk++;
    if (S.waterWalk >= taps) S.waterMode = 'door';
    renderWater();
  };
  setMsg('#waterMsg', '脚步声。一下，一下。');
}
function renderWaterDoor(stage) {
  const r = S.water[S.waterSel]; if (!r) return;
  stage.innerHTML = '<div class="doorbox">' +
    '<div class="doorplate"><b>' + r.bed + '</b><span>' + r.name + '</span></div>' +
    '<div class="doorfig" id="doorFig"><div class="doorleaf"><i></i></div></div>' +
    '<button id="doorBtn" class="bigbtn">推 门</button></div>';
  $('#doorBtn').onclick = () => {
    A.sfx('door');
    const fig = $('#doorFig'); fig.classList.add('opening');
    setTimeout(() => {
      S.waterDoorOpen = true; S.waterStep = 0; S.waterMode = 'room';
      renderWater();
    }, 800);
  };
  setMsg('#waterMsg', r.bed + ' 的门牌有点歪。');
}
function renderWaterRoom(stage) {
  const r = S.water[S.waterSel]; if (!r) return;
  const sceneCls = 'ivscene' + (S.waterStep >= 1 ? ' s1' : '') + (S.waterStep >= 2 ? ' s2' : '') +
    (S.waterStep >= 3 ? ' s3' : '') + (S.waterStep >= 4 ? ' s4' : '') + (S.waterStep >= 6 ? ' flow' : '');
  let h = '<div class="roomhead"><b>' + r.bed + ' ' + r.name + '</b><span>' +
    (S.waterStep === 0 ? '门还开着' : (S.waterStep >= 6 ? '换好了' : '输液 ' + Math.round(r.left) + '%')) + '</span></div>';
  h += '<div class="' + sceneCls + '" id="ivScene">' +
    '<div class="ivpole"></div>' +
    '<div class="ivold"><i class="ivfluid"></i></div>' +
    '<div class="ivnew"><i class="ivfluid"></i></div>' +
    '<div class="ivchamber"><i class="ivdrop" id="ivDrop"></i></div>' +
    '<div class="ivtube"></div>' +
    '<div class="ivroller"></div></div>';
  if (S.waterStep === 0) {
    h += '<div class="msg">门还开着。走廊的风灌进来。</div>' +
      '<button id="wAct" class="bigbtn">回身，把门关上</button>';
  } else if (S.waterStep === 1) {
    h += '<div class="msg">旧瓶快空了。</div><button id="wAct" class="bigbtn">① 关调节器</button>';
  } else if (S.waterStep === 2) {
    h += '<div class="msg">调节器关上了。</div><button id="wAct" class="bigbtn">② 拔下旧瓶</button>';
  } else if (S.waterStep === 3) {
    h += '<div class="msg">旧瓶拔下来了。床上的病人没动。</div><button id="wAct" class="bigbtn">③ 挂上新瓶</button>';
  } else if (S.waterStep === 4) {
    h += '<div class="msg">新瓶挂好了。</div><button id="wAct" class="bigbtn">④ 插输液管</button>';
  } else if (S.waterStep === 5) {
    h += '<div class="msg">插好了。医嘱：20 滴/分。</div>' +
      '<div class="ratewrap"><input type="range" id="rateRange" min="0" max="60" value="10">' +
      '<div class="raterRead">滴速 <b id="rateVal">10</b> 滴/分</div>' +
      '<button id="wAct" class="bigbtn">⑤ 确认滴速</button></div>';
  } else {
    h += '<div class="msg">新瓶在滴。滴速正好。</div><button id="wAct" class="bigbtn">关门，出去</button>';
  }
  stage.innerHTML = h;

  const doStep = () => {
    if (Math.random() < 0.18) {
      A.sfx('step');
      showPopup('病房里', '有人在门外叫了你一声。\n\n门缝下面，有影子停了一下。', [
        { label: '不应，继续', fn: () => { S.fear += 3; renderStatus(); } },
        { label: '回头看门', fn: () => { S.fear += 6; setMsg('#waterMsg', '门关着。影子已经走过。', 'bad'); renderStatus(); } },
      ]);
      return;
    }
    S.waterStep++;
    renderWater();
  };

  if (S.waterStep === 0) {
    $('#wAct').onclick = () => {
      A.sfx('thud'); S.waterDoorOpen = false; S.waterStep = 1; renderWater();
      if (S.night === 2 && !S.wrist) {
        S.wrist = true; S.fear += 8;
        showPopup('病房', '你低头看了一眼病人的手腕。\n\n腕带上写着：\n林小满　女　24 岁', [
          { label: '把手缩回来', fn: () => renderStatus() },
        ]);
      }
    };
  } else if (S.waterStep >= 1 && S.waterStep <= 4) {
    const acts = { 1: 'click', 2: 'glass', 3: 'bag', 4: 'snap' };
    $('#wAct').onclick = () => { A.sfx(acts[S.waterStep]); doStep(); };
  } else if (S.waterStep === 5) {
    const rr = $('#rateRange'), rv = $('#rateVal');
    rr.oninput = () => { rv.textContent = rr.value; };
    $('#wAct').onclick = () => {
      const v = +rr.value;
      if (v >= 18 && v <= 22) {
        S.waterStep = 6; r.left = 100; S.waterDone++; S.fear = Math.max(0, S.fear - 2);
        A.sfx('drip'); A.sfx('chime');
        toast('换好了。瓶子里的水在往下滴。');
        renderStatus(); renderWater();
        if (S.night === 2 && !S.ivName) {
          S.ivName = true; S.fear += 8;
          showPopup('病房', '新瓶的标签上写着：\n\n林小满　' + r.bed + '\n0.9%氯化钠 250ml', [
            { label: '把标签撕掉', fn: () => renderStatus() },
          ]);
        }
      } else {
        S.fear += 2; A.sfx('click');
        setMsg('#waterMsg', v < 18 ? '太慢了。' : '太快了。', 'bad');
        renderStatus();
      }
    };
  } else {
    $('#wAct').onclick = () => {
      A.sfx('door');
      setTimeout(() => { A.sfx('step'); closeOv('water'); toast('换好了。'); }, 500);
    };
  }
  const od = bedOrder(r.bed);
  const drugLine = od ? od.need.map(vname).join(' ＋ ') : '0.9%氯化钠 250ml';
  const wmsg = ['门还开着。走廊的风灌进来。', '换水的时候，手不要离开管子。', '旧瓶拔下来了。',
    '新瓶挂好了。' + (od ? '标签：' + drugLine : ''), '插好了。', '调滴速。', '换好了。'];
  setMsg('#waterMsg', wmsg[S.waterStep] || '');
}
function renderWaterDone(stage) {
  const r = S.water[S.waterSel];
  stage.innerHTML = '<div class="walkbox"><div class="walktitle">' + (r ? r.bed + ' ' + r.name : '') + '</div>' +
    '<div class="walknote">换好了。</div><button id="wAct" class="bigbtn">关门，出去</button></div>';
  $('#wAct').onclick = () => {
    A.sfx('door');
    setTimeout(() => { A.sfx('step'); closeOv('water'); }, 500);
  };
}

/* ---------- 记录 ---------- */
function openRecords() {
  A.sfx('page');
  const g = $('#recGhost'); if (g) g.classList.toggle('hidden', S.night !== 2);
  openOv('records');
}
function signRecord() {
  S.records++;
  S.fear = Math.max(0, S.fear - 5 * S.recEffect);
  S.recEffect *= 0.72;
  $('#recNote').value = '';
  closeOv('records'); renderStatus();
  A.sfx('pen');
  toast('记录写好了。');
}

/* ---------- 手机 ---------- */
function openPhone() { A.sfx('click'); renderPhone(); openOv('phone'); }
function renderPhone() {
  const t = S.takeout, text = $('#phText');
  if (t.status === 'none') {
    text.textContent = '菜单\n1 电话簿\n2 短信\n3 订外卖\n\n后门·兰州拉面';
    $('[data-phone="order"]').classList.remove('hidden');
    $('[data-phone="eat"]').classList.add('hidden');
  } else if (t.status === 'waiting') {
    const leftMin = Math.max(0, t.readyAt - S.minutes);
    text.textContent = '已下单：炒面\n\n老板说二十分钟。\n还要 ' + leftMin + ' 分钟。';
    $('[data-phone="order"]').classList.add('hidden');
    $('[data-phone="eat"]').classList.add('hidden');
  } else if (t.status === 'ready') {
    text.textContent = '外卖到了。\n放在护士站台子上。\n\n炒面，还热。';
    $('[data-phone="order"]').classList.add('hidden');
    $('[data-phone="eat"]').classList.remove('hidden');
  }
}
function phoneOrder() {
  if (S.takeout.status !== 'none') return;
  S.takeout.status = 'waiting'; S.takeout.readyAt = S.minutes + 22;
  S.fear = Math.max(0, S.fear - 3);
  A.sfx('dial');
  setMsg('#phMsg', '嘟——嘟——\n“喂，后门拉面。”\n“一份炒面，送到医院后门护士站。”');
  renderStatus(); renderPhone();
}
function phoneEat() {
  if (S.takeout.status !== 'ready') return;
  S.takeoutCount++; S.takeout.status = 'none';
  S.fear = Math.max(0, S.fear - 16);
  A.sfx('bag');
  let line = '面条还热。你吃得很慢。';
  if (S.takeoutCount === 2) line = '……筷子给了两双。';
  if (S.takeoutCount === 3) line = '送餐的人说：“今晚就你一个人？”';
  if (S.takeoutCount >= 4) line = '汤是温的。你也说不清，为什么不太想吃了。';
  setMsg('#phMsg', line);
  renderStatus(); renderPhone();
}

/* ---------- 事件 ---------- */
const ALARMS = [
  { at: 148, bed: '6床', done: false },
  { at: 178, bed: '8床', done: false },
  { at: 205, bed: '5床', done: false },
  { at: 233, bed: '6床', done: false },
  { at: 258, bed: '3床', done: false },
];
function showAlarm(bed) {
  S.alarm = { bed, left: 15 };
  $('#alarm').classList.remove('hidden');
  updateAlarm();
}
function updateAlarm() {
  if (!S.alarm) return;
  $('#alarmText').textContent = S.alarm.bed + ' 呼叫铃 · ' + Math.round(S.alarm.left * TICK_MS / 1000) + ' 秒';
}
function hideAlarm() {
  S.alarm = null;
  $('#alarm').classList.add('hidden');
}
const EVENTS = [
  { at: 28, fn: () => { flicker(); S.fear += 2; toast('日光灯闪了一下。'); } },
  { at: 55, fn: () => { S.fear += 1; A.sfx('wheel'); toast('走廊那头，有轮子在地上慢慢地滚过去。'); } },
  { at: 80, fn: () => {
      A.sfx('phone');
      showPopup('护士站 · 电话', '座机响了。\n\n现在是夜里两点多。', [
        { label: '接', fn: () => {
            S.fear += 6;
            showPopup('护士站 · 电话', '“喂？”\n\n……\n\n听筒里没有人说话。\n只有电流声。', [{ label: '挂掉', fn: () => renderStatus() }]);
            renderStatus();
          } },
        { label: '不接', fn: () => { S.fear += 3; toast('铃声响了七下，停了。'); renderStatus(); } },
      ]);
    } },
  { at: 105, fn: () => { S.fear += 2; toast('记录本的下一页，好像被人翻过。'); } },
  { at: 132, fn: () => {
      showPopup('护理记录本', '你翻开本子。\n\n有一行字不是你的笔迹：\n\n02:40　巡房　无异常', [
        { label: '合上', fn: () => { S.fear += 5; renderStatus(); } },
      ]);
    } },
  { at: 158, fn: () => { flicker(); S.fear += 4; toast('3 床的呼叫灯亮了一下，又灭了。'); } },
  { at: 172, fn: () => { S.fear += 2; A.sfx('chair'); toast('还有几分钟交班。走廊里，有人拖了一下椅子。'); } },
];
const EVENTS2 = [
  { at: 18, fn: () => { flicker(); S.fear += 2; toast('灯管亮了几下，才稳住。'); } },
  { at: 48, fn: () => { A.sfx('knock'); S.fear += 2; toast('有人在护士站外面敲了三下。'); } },
  { at: 86, fn: () => {
      S.fear += 4;
      A.sfx('phone');
      showPopup('护士站 · 电话', '“今晚……别去 8 床。”\n\n对方挂了。', [{ label: '挂掉', fn: () => renderStatus() }]);
    } },
  { at: 122, fn: () => { S.fear += 3; toast('记录本翻到了另一页。上面写着：第二夜。'); } },
  { at: 150, fn: () => { flicker(); S.fear += 3; toast('走廊的灯全灭了半秒。'); } },
  { at: 185, fn: () => { A.sfx('step'); S.fear += 4; toast('有人在你身后，学着你的步子走。'); } },
  { at: 230, fn: () => { S.fear += 3; toast('还有半小时。挂钟走得比刚才快。'); } },
];
function checkEvents() {
  const t = S.minutes - 120;
  EVENTS.forEach((e, i) => {
    if (e.at === t && !S.eventsDone[i]) { S.eventsDone[i] = true; e.fn(); renderStatus(); }
  });
  if (S.night === 2) {
    EVENTS2.forEach((e, i) => {
      if (e.at === t && !S.eventsDone['n' + i]) {
        S.eventsDone['n' + i] = true; e.fn(); renderStatus();
      }
    });
  }
}

/* ---------- 主循环 ---------- */
function tick() {
  if (!S.running || S.paused || S.ended) return;
  S.minutes++;
  S.fear += 0.16;
  if (S.minutes >= S.nextAmbient) {
    S.nextAmbient = S.minutes + 9 + Math.floor(Math.random() * 9);
    const pool = ['cough', 'bed', 'elevator', 'murmur', 'bubble', 'monitor', 'knock', 'page', 'step'];
    let pick = pool[Math.floor(Math.random() * pool.length)];
    if (S.fear >= 80 && Math.random() < 0.35) pick = 'whisper';
    A.sfx(pick);
  }
  // 呼叫铃倒计时
  if (S.alarm) {
    S.alarm.left--;
    if (S.alarm.left <= 0) {
      S.fear += 12;
      toast(S.alarm.bed + ' 的呼叫铃响到自己停了。');
      hideAlarm();
    } else {
      updateAlarm();
    }
  }
  ALARMS.forEach(a => {
    if (!a.done && S.minutes === a.at) {
      a.done = true;
      if (!S.alarm) { showAlarm(a.bed); A.sfx('bell'); }
    }
  });
  // 医嘱超时
  S.orders.forEach(o => {
    if (!o.done && !o.late && S.minutes >= o.due) {
      o.late = true;
      S.fear += 8;
      A.sfx('phone');
      toast('护士长：“' + o.bed + '的药怎么还没配好？”');
    }
  });
  let emptyCount = 0;
  S.water.forEach(r => {
    r.left = Math.max(0, r.left - 0.38);
    if (r.left <= 20 && !r.lowWarned) {
      r.lowWarned = true;
      toast(r.bed + ' 的输液快完了。');
      A.sfx('bubble');
    }
    if (r.left <= 0 && !r.warned) { r.warned = true; A.sfx('monitor'); toast(r.bed + ' 的输液滴空了。'); }
    if (r.left <= 0) emptyCount++;
  });
  if (emptyCount) S.fear += 0.25 * emptyCount;
  if (S.takeout.status === 'waiting' && S.minutes >= S.takeout.readyAt) {
    S.takeout.status = 'ready';
    toast('外卖到了。');
    if ($('#ov-phone').classList.contains('open')) renderPhone();
  }
  if (S.medsOpen && !S.paused && S.minutes >= S.nextInterrupt) {
    S.nextInterrupt = S.minutes + 22 + Math.floor(Math.random() * 14);
    showPopup('走廊 · 呼叫铃', '6 床的呼叫铃响了。\n\n你手里还拿着安瓿瓶。', [
      { label: '放下，先去看', fn: () => {
          closeOv('meds'); S.fear += 1; toast('6 床只是翻身碰到了线。'); renderStatus();
        } },
      { label: '先配完这瓶', fn: () => { S.fear += 5; toast('铃声停了。'); renderStatus(); } },
    ]);
  }
  if (S.fear >= 100 && !S.ended) { endShift('fear'); return; }
  if (S.minutes >= 300) { endShift('normal'); return; }
  if (S.minutes % 5 === 0) renderRoomsIfOpen();
  if ($('#ov-meds').classList.contains('open')) refreshDeadlines();
  renderStatus();
  checkEvents();
}
function renderRoomsIfOpen() {
  if ($('#ov-water').classList.contains('open') && S.waterMode === 'list') renderWater();
}

/* ---------- 开始/结束 ---------- */
function startGame() {
  A.init();
  $('#ov-intro').classList.remove('open');
  S.running = true;
  renderStatus();
  toast('02:00　交班。一个人，三楼内科。', 4200);
  setTimeout(() => toast('配药、换水、写记录。和昨晚一样。', 4000), 3000);
}
function startNight2() {
  S.night = 2;
  S.minutes = 120; S.fear = 22; S.ended = false; S.running = true; S.paused = false;
  S.sel = null; S.tray = []; S.stage = 0; S.ampScratched = false;
  S.records = 0; S.recEffect = 1;
  S.water = [
    { bed: '3床', name: '王秀兰', left: 70, warned: false, lowWarned: false },
    { bed: '5床', name: '周德海', left: 46, warned: false, lowWarned: false },
    { bed: '6床', name: '孙桂英', left: 84, warned: false, lowWarned: false },
    { bed: '8床', name: '张素芬', left: 24, warned: false, lowWarned: false },
  ];
  S.orders = makeOrders();
  S.waterSel = null; S.waterStep = 0; S.waterDone = 0; S.waterMode = 'list';
  S.waterWalk = 0; S.waterDoorOpen = false;
  S.takeout = { status: 'none', readyAt: 0 }; S.takeoutCount = 0;
  S.medsOpen = false; S.nextInterrupt = 140; S.eventsDone = {}; S.fearWarned = false;
  S.nextAmbient = 134; S.alarm = null; S.ivName = false; S.wrist = false;
  ALARMS.forEach(a => a.done = false);
  ['meds', 'water', 'records', 'phone', 'pop', 'end'].forEach(n => $('#ov-' + n).classList.remove('open'));
  const loc = $('#topbar .loc'); if (loc) loc.textContent = '颐明融医院 · 内科病区 · 第二夜';
  renderStatus();
  toast('第二夜。02:00 交班。', 4200);
  setTimeout(() => toast('走廊里好像多了点什么。', 4000), 3000);
}
function endShift(reason) {
  S.ended = true; S.running = false;
  ['meds', 'water', 'records', 'phone'].forEach(n => $('#ov-' + n).classList.remove('open'));
  const doneMeds = S.orders.filter(o => o.done).length;
  if (reason === 'fear') {
    $('#endDate').textContent = clockText();
    $('#endTitle').textContent = '你听见自己的呼吸';
    $('#endText').innerHTML = '像另一个人。<br><br>你把记录本合上，走出护士站。<br>走廊的灯，一盏一盏跟着你灭了。';
  } else {
    $('#endDate').textContent = '05:00';
    $('#endTitle').textContent = '交 班';
    const good = doneMeds === S.orders.length && S.fear < 60;
    if (S.night === 2) {
      $('#endText').innerHTML = good
        ? '早班的人来了。<br>她看了看记录本，又看了看你。<br><br>“你昨晚……不是一个人吧？”<br><br>你没有回答。<br>她低下头，在值班表上，<br>把你的名字划掉了两遍。'
        : '早班的人来了。<br>她在记录本上翻到最后一页，停住了。<br><br>“这一行，是谁写的？”<br><br>你低头，看见那行字：<br>林小满　第二夜　已交班。';
    } else if (good) {
      $('#endText').innerHTML = '早班的人来了。<br>她看了看记录本，又看了看你。<br><br>“你昨晚一个人？”<br>“……嗯。”<br><br>她点点头，<br>在你的名字旁边划了一道线。';
    } else {
      $('#endText').innerHTML = '早班的人来了。<br>她在记录本上翻了翻，停下来。<br><br>“这一行，是谁写的？”<br><br>你低头，看见那个签名，<br>和你的笔迹不太一样。';
    }
  }
  $('#endStats').innerHTML =
    '配药 ' + doneMeds + ' / ' + S.orders.length + '　·　记录 ' + S.records + ' 次　·　换水 ' + S.waterDone + ' 次<br>' +
    '外卖 ' + S.takeoutCount + ' 次　·　最后的害怕值 ' + Math.round(S.fear);
  const nb = $('#btnNight2'); if (nb) nb.classList.toggle('hidden', S.night !== 1);
  $('#ov-end').classList.add('open');
}

/* ---------- 绑定 ---------- */
function bind() {
  $$('[data-act]').forEach(el => el.addEventListener('click', () => {
    A.sfx('click');
    const a = el.dataset.act;
    if (a === 'meds') openMeds();
    if (a === 'water') openWater();
    if (a === 'records') openRecords();
    if (a === 'phone') openPhone();
  }));
  $$('[data-close]').forEach(el => el.addEventListener('click', () => closeOv(el.dataset.close)));
  $('#btnStart').onclick = startGame;
  const b2 = $('#btnNight2'); if (b2) b2.onclick = startNight2;
  $('#muteBtn').onclick = () => A.toggle();
  $('#alarmBtn').onclick = () => {
    if (!S.alarm) return;
    A.sfx('click');
    if (S.medsOpen) closeOv('meds');
    S.fear = Math.max(0, S.fear - 1);
    toast(S.alarm.bed + ' 只是要喝水。');
    hideAlarm();
    renderStatus();
  };
  $('#btnRec').onclick = signRecord;
  $$('[data-phone]').forEach(b => b.addEventListener('click', () => {
    const a = b.dataset.phone;
    if (a === 'order') phoneOrder();
    if (a === 'eat') phoneEat();
  }));
  const cd = $('#corrDoors');
  ['3床', '5床', '6床', '8床'].forEach(b => {
    const d = document.createElement('div');
    d.className = 'cdoor'; d.innerHTML = '<div class="cwin"></div><span>' + b + '</span><small>内科一病区</small>';
    cd.appendChild(d);
  });
}

/* ---------- 启动 ---------- */
window.addEventListener('load', () => {
  bind();
  document.addEventListener('pointerdown', () => A.init(), { once: true });
  S.orders = makeOrders();
  renderStatus();
  const qs = new URLSearchParams(location.search);
  if (qs.get('night') === '2') {
    $('#ov-intro').classList.remove('open');
    S.running = true;
    startNight2();
  }
  const demo = qs.get('demo');
  if (demo) {
    $('#ov-intro').classList.remove('open');
    S.running = true;
    renderStatus();
    if (demo === 'station') { /* 看护士站 */ }
    if (demo === 'water') { openWater(); }
    if (demo === 'waterwalk') { openWater(); S.waterSel = 3; S.waterMode = 'walk'; S.waterWalk = 1; renderWater(); }
    if (demo === 'waterdoor') { openWater(); S.waterSel = 3; S.waterMode = 'door'; S.waterWalk = 3; renderWater(); }
    if (demo === 'waterroom') { openWater(); S.waterSel = 3; S.waterMode = 'room'; S.waterStep = 4; renderWater(); }
    if (demo === 'waterrate') { openWater(); S.waterSel = 3; S.waterMode = 'room'; S.waterStep = 5; renderWater(); }
    if (demo === 'waterdone') { openWater(); S.waterSel = 3; S.waterMode = 'room'; S.waterStep = 6; renderWater(); }
    if (demo === 'records') openRecords();
    if (demo === 'phone') { phoneOrder(); openPhone(); }
    if (demo === 'pop') showPopup('护士站 · 电话', '座机响了。\n\n现在是夜里两点多。', [
      { label: '接', fn: () => {} }, { label: '不接', fn: () => {} }]);
    if (demo === 'alarm') { showAlarm('6床'); renderStatus(); }
    if (demo.startsWith('meds')) {
      openMeds();
      S.sel = 0; S.tray = []; S.stage = 0; S.ampScratched = false;
      const map = { meds: 0, medsamp: 1, medsdraw: 2, medsinject: 3, medslabel: 4, medstag: 5, medscheck: 6 };
      const st = map[demo];
      if (st !== undefined) {
        S.stage = st; S.ampScratched = st >= 2;
        if (st >= 1) S.tray = ['ns250', 'dex5'];
      }
      renderOrders(); renderMeds();
    }
  }
  setInterval(tick, TICK_MS);
});
