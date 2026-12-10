/* ==========================================================================
   TradeLog Chart — a journal-first price chart.
   Candles + volume, drawings, a trade X-ray and a replay lab. No dependencies.
   ========================================================================== */
(() => {
  'use strict';

  const PREFS_KEY = 'tradelog.chart.prefs.v1';
  const DRAW_PREFIX = 'tradelog.chart.draw.v1.';
  const IMPORT_KEY = 'tradelog.chart.imports.v1';
  const BASE_TF_MS = 5 * 60 * 1000;

  const TIMEFRAMES = [
    { id: '5m', label: '5m', ms: 5 * 60 * 1000 },
    { id: '15m', label: '15m', ms: 15 * 60 * 1000 },
    { id: '1h', label: '1H', ms: 60 * 60 * 1000 },
    { id: '4h', label: '4H', ms: 4 * 60 * 60 * 1000 },
    { id: '1D', label: '1D', ms: 24 * 60 * 60 * 1000 }
  ];

  const DEMO_SYMBOLS = [
    { id: 'RELIANCE', name: 'Reliance Industries', exchange: 'NSE', base: 2960, dec: 2, vol: 0.011, volBase: 210000, kind: 'stock' },
    { id: 'TCS', name: 'Tata Consultancy Services', exchange: 'NSE', base: 3890, dec: 2, vol: 0.010, volBase: 85000, kind: 'stock' },
    { id: 'INFY', name: 'Infosys', exchange: 'NSE', base: 1640, dec: 2, vol: 0.010, volBase: 120000, kind: 'stock' },
    { id: 'HDFCBANK', name: 'HDFC Bank', exchange: 'NSE', base: 1710, dec: 2, vol: 0.009, volBase: 190000, kind: 'stock' },
    { id: 'ICICIBANK', name: 'ICICI Bank', exchange: 'NSE', base: 1290, dec: 2, vol: 0.009, volBase: 170000, kind: 'stock' },
    { id: 'SBIN', name: 'State Bank of India', exchange: 'NSE', base: 845, dec: 2, vol: 0.010, volBase: 220000, kind: 'stock' },
    { id: 'TATAMOTORS', name: 'Tata Motors', exchange: 'NSE', base: 790, dec: 2, vol: 0.014, volBase: 260000, kind: 'stock' },
    { id: 'ADANIENT', name: 'Adani Enterprises', exchange: 'NSE', base: 2380, dec: 2, vol: 0.016, volBase: 95000, kind: 'stock' },
    { id: 'BHARTIARTL', name: 'Bharti Airtel', exchange: 'NSE', base: 1620, dec: 2, vol: 0.010, volBase: 110000, kind: 'stock' },
    { id: 'LT', name: 'Larsen & Toubro', exchange: 'NSE', base: 3650, dec: 2, vol: 0.011, volBase: 70000, kind: 'stock' },
    { id: 'TITAN', name: 'Titan Company', exchange: 'NSE', base: 3320, dec: 2, vol: 0.012, volBase: 60000, kind: 'stock' },
    { id: 'BAJFINANCE', name: 'Bajaj Finance', exchange: 'NSE', base: 6890, dec: 2, vol: 0.013, volBase: 55000, kind: 'stock' },
    { id: 'NIFTY', name: 'Nifty 50 Index', exchange: 'NSE', base: 24850, dec: 2, vol: 0.008, volBase: 900000, kind: 'stock' },
    { id: 'BANKNIFTY', name: 'Bank Nifty Index', exchange: 'NSE', base: 53500, dec: 2, vol: 0.011, volBase: 700000, kind: 'stock' },
    { id: 'BTCUSDT', name: 'Bitcoin / USDT', exchange: 'CRYPTO', base: 104250, dec: 2, vol: 0.030, volBase: 55, kind: 'crypto' },
    { id: 'ETHUSDT', name: 'Ethereum / USDT', exchange: 'CRYPTO', base: 3920, dec: 2, vol: 0.038, volBase: 820, kind: 'crypto' },
    { id: 'XAUUSD', name: 'Gold / US Dollar', exchange: 'FX', base: 3180, dec: 2, vol: 0.009, volBase: 24000, kind: 'fx' },
    { id: 'EURUSD', name: 'Euro / US Dollar', exchange: 'FX', base: 1.0854, dec: 5, vol: 0.0055, volBase: 900000, kind: 'fx' }
  ];

  const state = {
    inited: false,
    bridge: null,
    accountId: '',
    symbolId: 'RELIANCE',
    tf: '15m',
    series: [],
    seriesKey: '',
    baseCache: new Map(),
    aggCache: new Map(),
    view: { start: 0, end: 0 },
    geom: null,
    hover: -1,
    hoverX: 0,
    hoverY: 0,
    hoverPrice: null,
    drag: null,
    tool: 'cursor',
    draft: null,
    drawings: {},
    selectedTradeId: null,
    showTrades: true,
    trades: [],
    settings: null,
    tradeMarkers: [],
    imports: [],
    replay: {
      active: false,
      cursor: 0,
      playing: false,
      timer: null,
      speed: 500,
      side: 'long',
      stop: 0,
      target: 0,
      entry: 0,
      position: null,
      result: null,
      logged: false,
      awaitingLog: false
    },
    raf: 0,
    resizeObs: null,
    theme: ''
  };

  const dom = {};
  const priceFmts = new Map();
  const dateFmt = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short' });
  const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });

  /* ------------------------------ utilities ------------------------------ */
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, ch => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
  }

  function dateKey(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function roundTo(v, dec) {
    const p = Math.pow(10, dec);
    return Math.round(v * p) / p;
  }

  function hashSeed(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i += 1) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(a) {
    return function rnd() {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), 1 | t);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function gauss(rnd) {
    return (rnd() + rnd() + rnd() + rnd() - 2) * 1.7320508;
  }

  function alpha(hex, a) {
    let h = String(hex || '').replace('#', '').trim();
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    const n = parseInt(h, 16);
    if (!Number.isFinite(n)) return `rgba(90,97,125,${a})`;
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }

  function priceFmt(dec) {
    const d = clamp(Number(dec) || 0, 0, 6);
    if (!priceFmts.has(d)) {
      priceFmts.set(d, new Intl.NumberFormat('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d }));
    }
    return priceFmts.get(d);
  }

  function fmtPrice(v, dec) {
    if (!Number.isFinite(v)) return '—';
    return priceFmt(dec == null ? currentSymbol().dec : dec).format(v);
  }

  function fmtVol(v) {
    if (!Number.isFinite(v)) return '—';
    if (v >= 1e9) return `${(v / 1e9).toFixed(1)}B`;
    if (v >= 1e6) return `${(v / 1e6).toFixed(1)}M`;
    if (v >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
    return String(Math.round(v));
  }

  function fmtR(r) {
    if (r == null || !Number.isFinite(r)) return '—';
    return `${r >= 0 ? '+' : ''}${r.toFixed(2)}R`;
  }

  function money(v, opts) {
    if (state.bridge && state.bridge.money) return state.bridge.money(v, opts);
    return `${v < 0 ? '-' : ''}${Math.abs(Number(v) || 0).toFixed(2)}`;
  }

  function toast(message, tone) {
    if (state.bridge && state.bridge.toast) state.bridge.toast(message, tone);
    else console.log(`TradeLog chart: ${message}`);
  }

  function tfSpec(id) {
    return TIMEFRAMES.find(t => t.id === id) || TIMEFRAMES[1];
  }

  function niceStep(raw) {
    if (!(raw > 0)) return 1;
    const pow = Math.pow(10, Math.floor(Math.log10(raw)));
    const n = raw / pow;
    const mult = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
    return mult * pow;
  }

  /* ------------------------------ symbols ------------------------------ */
  function loadImports() {
    state.imports = [];
    try {
      const raw = localStorage.getItem(IMPORT_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      state.imports = parsed.map(normalizeImport).filter(Boolean);
    } catch (err) {
      console.warn('TradeLog chart: could not read imported data', err);
    }
  }

  function normalizeImport(item) {
    if (!item || !Array.isArray(item.candles)) return null;
    const candles = item.candles
      .map(c => ({ t: Number(c.t), o: Number(c.o), h: Number(c.h), l: Number(c.l), c: Number(c.c), v: Number(c.v) || 0 }))
      .filter(c => [c.t, c.o, c.h, c.l, c.c].every(Number.isFinite) && c.h >= c.l && c.h >= c.o && c.h >= c.c && c.l <= c.o && c.l <= c.c)
      .sort((a, b) => a.t - b.t);
    if (candles.length < 5) return null;
    const name = String(item.name || item.id || 'Imported').slice(0, 40);
    const id = sanitizeSymbolId(item.id || name) || 'CSV';
    return {
      id,
      name,
      exchange: 'CSV',
      base: candles[candles.length - 1].c,
      dec: clamp(Number(item.dec) || 2, 0, 6),
      vol: 0,
      volBase: 0,
      kind: 'imported',
      custom: true,
      baseTfMs: Number(item.baseTfMs) || BASE_TF_MS,
      candles
    };
  }

  function sanitizeSymbolId(value) {
    return String(value || '').toUpperCase().replace(/[^A-Z0-9.]/g, '').slice(0, 14);
  }

  function allSymbols() {
    const taken = new Set(state.imports.map(s => s.id));
    return DEMO_SYMBOLS.filter(s => !taken.has(s.id)).concat(state.imports);
  }

  function getSymbol(id) {
    return state.imports.find(s => s.id === id) || DEMO_SYMBOLS.find(s => s.id === id) || null;
  }

  function currentSymbol() {
    return getSymbol(state.symbolId) || state.imports[0] || DEMO_SYMBOLS[0];
  }

  function tfAllowed(tfId, sym = currentSymbol()) {
    if (!sym.custom) return true;
    return tfSpec(tfId).ms >= (sym.baseTfMs || BASE_TF_MS);
  }

  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
      if (p && typeof p === 'object') {
        if (typeof p.symbol === 'string' && getSymbol(p.symbol)) state.symbolId = p.symbol;
        if (TIMEFRAMES.some(t => t.id === p.tf)) state.tf = p.tf;
        if (typeof p.showTrades === 'boolean') state.showTrades = p.showTrades;
      }
    } catch (_) { /* ignore */ }
    if (!getSymbol(state.symbolId)) state.symbolId = DEMO_SYMBOLS[0].id;
    if (!tfAllowed(state.tf)) {
      const need = currentSymbol().baseTfMs || BASE_TF_MS;
      state.tf = (TIMEFRAMES.find(t => t.ms >= need) || TIMEFRAMES[TIMEFRAMES.length - 1]).id;
    }
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ symbol: state.symbolId, tf: state.tf, showTrades: state.showTrades }));
    } catch (_) { /* ignore */ }
  }

  /* ------------------------------ data engine ------------------------------ */
  function recentDays(count, includeWeekends) {
    const out = [];
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    while (out.length < count) {
      const dow = d.getDay();
      if (includeWeekends || (dow !== 0 && dow !== 6)) out.push(new Date(d));
      d.setDate(d.getDate() - 1);
    }
    return out.reverse();
  }

  function buildBaseSeries(sym) {
    const rnd = mulberry32(hashSeed(`${sym.id}:${sym.base}:v1`));
    const always = sym.kind !== 'stock';
    const days = recentDays(always ? 180 : 300, always);
    const perDay = always ? 288 : 75;
    const startMin = always ? 0 : 555;
    const sigma = sym.vol / Math.sqrt(perDay);
    const now = new Date();
    const todayKey = dateKey(now);
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const phase = rnd() * Math.PI * 2;
    const out = [];
    let prevClose = sym.base * (0.9 + rnd() * 0.12);

    days.forEach((day, di) => {
      const dk = dateKey(day);
      let bars = perDay;
      if (dk === todayKey) {
        const avail = Math.floor((nowMin - startMin) / 5) + 1;
        if (avail <= 0) return;
        bars = Math.min(perDay, avail);
      }
      const anchor = sym.base * (1 + 0.065 * Math.sin(di / 17 + phase));
      let open = prevClose;
      if (!always && di > 0) open *= 1 + (rnd() - 0.5) * sym.vol * 0.22;
      let dayDrift = (rnd() - 0.48) * sym.vol * 0.7;
      if (rnd() < 0.04) dayDrift += (rnd() < 0.5 ? -1 : 1) * sym.vol * (0.7 + rnd() * 0.9);
      let price = open;

      for (let b = 0; b < bars; b += 1) {
        const u = perDay > 1 ? b / (perDay - 1) : 0;
        const wave = 0.55 + 0.95 * Math.pow(Math.abs(u - 0.5) * 2, 1.5);
        let ret = dayDrift / perDay + gauss(rnd) * sigma * wave;
        if (rnd() < 0.004) ret += (rnd() - 0.5) * sigma * 12;
        ret += (anchor / price - 1) * 0.0012;
        const o = b === 0 ? open : price;
        const c = price * (1 + ret);
        const wick = price * sigma * (0.25 + rnd() * 1.1);
        const high = Math.max(o, c) + wick * (0.25 + rnd() * 0.9);
        const low = Math.min(o, c) - wick * (0.25 + rnd() * 0.9);
        const vol = Math.max(1, Math.round(sym.volBase * wave * (0.45 + rnd() * 1.1) * (1 + Math.min(3, Math.abs(ret) / sigma) * 0.35)));
        const t = new Date(day);
        t.setHours(0, 0, 0, 0);
        t.setMinutes(startMin + b * 5);
        out.push({ t: t.getTime(), o, h: high, l: low, c, v: vol });
        price = c;
      }
      prevClose = price;
    });

    if (!out.length) return [];
    const factor = sym.base / out[out.length - 1].c;
    for (const c of out) {
      c.o = roundTo(c.o * factor, sym.dec);
      c.c = roundTo(c.c * factor, sym.dec);
      c.h = Math.max(roundTo(c.h * factor, sym.dec), c.o, c.c);
      c.l = Math.min(roundTo(c.l * factor, sym.dec), c.o, c.c);
    }
    return out;
  }

  function getBaseSeries(sym) {
    if (sym.custom) return sym.candles;
    if (state.baseCache.has(sym.id)) return state.baseCache.get(sym.id);
    const data = buildBaseSeries(sym);
    state.baseCache.set(sym.id, data);
    if (state.baseCache.size > 3) state.baseCache.delete(state.baseCache.keys().next().value);
    return data;
  }

  function aggregateBase(base, tfId, sym) {
    const spec = tfSpec(tfId);
    const nativeMs = sym.custom ? (sym.baseTfMs || BASE_TF_MS) : BASE_TF_MS;
    if (spec.ms <= nativeMs) return base;
    const out = [];
    let key = null;
    let cur = null;
    for (const c of base) {
      const k = tfId === '1D' ? dateKey(new Date(c.t)) : Math.floor(c.t / spec.ms);
      if (k !== key) {
        if (cur) out.push(cur);
        cur = { t: c.t, o: c.o, h: c.h, l: c.l, c: c.c, v: c.v };
        key = k;
      } else {
        if (c.h > cur.h) cur.h = c.h;
        if (c.l < cur.l) cur.l = c.l;
        cur.c = c.c;
        cur.v += c.v;
      }
    }
    if (cur) out.push(cur);
    return out;
  }

  function getSeries(sym) {
    const key = `${sym.id}|${state.tf}`;
    if (state.seriesKey === key && state.series.length) return state.series;
    let data = state.aggCache.get(key);
    if (!data) {
      data = aggregateBase(getBaseSeries(sym), state.tf, sym);
      state.aggCache.set(key, data);
      if (state.aggCache.size > 10) state.aggCache.delete(state.aggCache.keys().next().value);
    }
    state.series = data;
    state.seriesKey = key;
    return data;
  }

  function invalidateSeries() {
    state.series = [];
    state.seriesKey = '';
    state.aggCache.clear();
    state.baseCache.clear();
  }

  /* ------------------------------ trade helpers ------------------------------ */
  function tradeMetrics(t) {
    const gross = (t.side === 'long' ? t.exit - t.entry : t.entry - t.exit) * t.qty;
    const pnl = gross - (Number(t.fees) || 0);
    const risk = t.stop ? Math.abs(t.entry - t.stop) * t.qty : 0;
    return { pnl, risk, r: risk > 0 ? pnl / risk : null };
  }

  function matchingTrades() {
    return state.trades
      .filter(t => String(t.symbol || '').toUpperCase() === state.symbolId)
      .slice()
      .sort((a, b) => (b.date + (b.createdAt || '')).localeCompare(a.date + (a.createdAt || '')));
  }

  function findFirstBarOfDate(dk) {
    let lo = 0;
    let hi = state.series.length - 1;
    let ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const mdk = dateKey(new Date(state.series[mid].t));
      if (mdk === dk) { ans = mid; hi = mid - 1; }
      else if (mdk < dk) lo = mid + 1;
      else hi = mid - 1;
    }
    return ans;
  }

  function nearestIndexAtOrBefore(time) {
    let lo = 0;
    let hi = state.series.length - 1;
    let ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (state.series[mid].t <= time) { ans = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    return ans;
  }

  function tradeEntryInfo(trade) {
    if (!state.series.length) return null;
    const sym = currentSymbol();
    let time = null;
    if (trade.createdAt) {
      const cd = new Date(trade.createdAt);
      if (!Number.isNaN(cd.getTime()) && dateKey(cd) === trade.date) {
        const mins = cd.getHours() * 60 + cd.getMinutes();
        if (sym.kind !== 'stock' || (mins >= 555 && mins <= 930)) time = cd.getTime();
      }
    }
    if (time == null) {
      const idx = findFirstBarOfDate(trade.date);
      if (idx < 0) return null;
      return { idx, time: state.series[idx].t, approx: true };
    }
    const idx = nearestIndexAtOrBefore(time);
    if (idx < 0 || dateKey(new Date(state.series[idx].t)) !== trade.date) {
      const first = findFirstBarOfDate(trade.date);
      if (first < 0) return null;
      return { idx: first, time: state.series[first].t, approx: true };
    }
    return { idx, time: state.series[idx].t, approx: false };
  }

  function timeLabel(ts) {
    const d = new Date(ts);
    return `${dateFmt.format(d)} · ${timeFmt.format(d)}`;
  }

  function barTime(idx) {
    const c = state.series[clamp(idx, 0, Math.max(0, state.series.length - 1))];
    return c ? timeLabel(c.t) : '—';
  }

  /* ------------------------------ colors ------------------------------ */
  function colors() {
    const cs = getComputedStyle(document.documentElement);
    const get = (name, fallback) => (cs.getPropertyValue(name) || fallback).trim();
    return {
      text: get('--text', '#1c2333'),
      muted: get('--muted', '#626a7e'),
      muted2: get('--muted-2', '#7c8498'),
      panel: get('--panel', '#ffffff'),
      border: get('--border', 'rgba(90,97,125,.16)'),
      green: get('--green', '#0e9d74'),
      red: get('--red', '#e5484d'),
      accent: get('--accent', '#6c5ce7'),
      accentStrong: get('--accent-strong', '#5a4bd4'),
      draw: get('--chart-draw', '#4f7cff'),
      soft: get('--surface-soft', 'rgba(255,255,255,.38)')
    };
  }
  /* ------------------------------ DOM + lifecycle ------------------------------ */
  function cacheDom() {
    const id = name => document.getElementById(name);
    dom.stage = id('chartStage');
    dom.canvas = id('chartCanvas');
    dom.legend = id('chartLegend');
    dom.source = id('chartSource');
    dom.hint = id('chartHint');
    dom.loading = id('chartLoading');
    dom.clock = id('chartClock');
    dom.axisNote = id('chartAxisNote');
    dom.symPicker = id('chartSymPicker');
    dom.symBtn = id('chartSymBtn');
    dom.symBadge = id('chartSymBadge');
    dom.symName = id('chartSymName');
    dom.symMeta = id('chartSymMeta');
    dom.symMenu = id('chartSymMenu');
    dom.symSearch = id('chartSymSearch');
    dom.symList = id('chartSymList');
    dom.tfTabs = id('chartTfTabs');
    dom.tools = id('chartTools');
    dom.undo = id('chartUndo');
    dom.clear = id('chartClear');
    dom.zoomIn = id('chartZoomIn');
    dom.zoomOut = id('chartZoomOut');
    dom.reset = id('chartReset');
    dom.importBtn = id('chartImportBtn');
    dom.csvFile = id('chartCsvFile');
    dom.replayBtn = id('chartReplayBtn');
    dom.replayCard = id('chartReplayCard');
    dom.quote = id('chartQuote');
    dom.xrayList = id('chartXrayList');
    dom.xrayNote = id('chartXrayNote');
    dom.showTrades = id('chartShowTrades');
    dom.tradePop = id('chartTradePop');
  }

  function init(bridge) {
    if (state.inited) {
      state.bridge = bridge || state.bridge;
      return;
    }
    state.bridge = bridge || null;
    cacheDom();
    if (!dom.canvas) return;

    loadImports();
    loadPrefs();
    loadDrawings();
    state.showTrades = state.showTrades !== false;
    if (dom.showTrades) dom.showTrades.checked = state.showTrades;
    buildTfTabs();
    syncSymbolPicker();
    bindEvents();
    refreshTrades();
    state.inited = true;

    window.addEventListener('tradelog:changed', () => refreshTrades());
    window.addEventListener('resize', () => scheduleRender());
    if (typeof ResizeObserver === 'function') {
      state.resizeObs = new ResizeObserver(() => scheduleRender());
      state.resizeObs.observe(dom.stage);
    }
    try {
      const obs = new MutationObserver(() => scheduleRender());
      obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    } catch (_) { /* ignore */ }
  }

  function onShow() {
    if (!state.bridge) return;
    syncAccount();
    const sym = currentSymbol();
    if (!state.series.length || state.seriesKey !== `${sym.id}|${state.tf}`) {
      loadSeriesAndView();
    }
    refreshTrades();
    syncSymbolPicker();
    buildTfTabs();
    updatePanels();
    scheduleRender();
  }

  function refresh() {
    if (!state.inited) return;
    scheduleRender();
  }

  function clearAccount(accountId) {
    try { localStorage.removeItem(DRAW_PREFIX + (accountId || '')); } catch (_) { /* ignore */ }
    if (state.accountId === (accountId || '')) {
      state.drawings = {};
      scheduleRender();
    }
  }

  function syncAccount() {
    const id = state.bridge ? (state.bridge.getAccountId() || '') : '';
    if (id === state.accountId) return;
    state.accountId = id;
    loadDrawings();
    state.selectedTradeId = null;
    if (state.replay.active) exitReplay(true);
  }

  function refreshTrades() {
    state.trades = state.bridge ? state.bridge.getTrades() : [];
    state.settings = state.bridge ? state.bridge.getSettings() : null;
    const r = state.replay;
    if (r.active && r.awaitingLog && !r.logged && r.result) {
      const res = r.result;
      const dk = dateKey(new Date(res.entryTime));
      const symId = currentSymbol().id;
      const hit = state.trades.find(t => String(t.symbol || '').toUpperCase() === symId
        && t.date === dk
        && t.side === res.side
        && Number(t.entry) === res.entry
        && Number(t.exit) === res.exit
        && Number(t.qty) === res.qty
        && (!r.logAt || new Date(t.createdAt || 0).getTime() >= r.logAt - 5000));
      if (hit) {
        r.logged = true;
        r.awaitingLog = false;
        toast('Replay trade saved to your journal');
      }
    }
    renderXray();
    updateTradePop();
    if (state.series.length) {
      updateQuote();
      updateLegend(state.replay.active ? state.replay.cursor : state.series.length - 1);
      scheduleRender();
    }
    if (state.replay.active) renderReplayCard();
  }

  /* ------------------------------ UI shell ------------------------------ */
  function bindEvents() {
    dom.symBtn.addEventListener('click', e => {
      e.stopPropagation();
      toggleSymbolMenu();
    });
    dom.symSearch.addEventListener('input', renderSymbolMenu);
    dom.symList.addEventListener('click', e => {
      const removeEl = e.target.closest('[data-remove-sym]');
      if (removeEl) {
        removeImport(removeEl.dataset.removeSym);
        return;
      }
      const item = e.target.closest('[data-sym]');
      if (item) {
        selectSymbol(item.dataset.sym);
        closeSymbolMenu();
      }
    });

    dom.tfTabs.addEventListener('click', e => {
      const btn = e.target.closest('[data-tf]');
      if (!btn) return;
      if (!tfAllowed(btn.dataset.tf)) {
        toast(`Imported data is ${tfLabelForMs(currentSymbol().baseTfMs)}; cannot build ${tfSpec(btn.dataset.tf).label} candles.`, 'error');
        return;
      }
      if (state.tf === btn.dataset.tf) return;
      if (state.replay.active) exitReplay(true);
      state.tf = btn.dataset.tf;
      state.selectedTradeId = null;
      savePrefs();
      resetSeries();
      loadSeriesAndView();
      buildTfTabs();
      syncSymbolPicker();
      updatePanels();
      scheduleRender();
    });

    dom.tools.addEventListener('click', e => {
      const btn = e.target.closest('[data-tool]');
      if (btn) setTool(btn.dataset.tool);
    });
    dom.undo.addEventListener('click', undoDrawing);
    dom.clear.addEventListener('click', clearDrawings);
    dom.zoomIn.addEventListener('click', () => zoomAt(0.82));
    dom.zoomOut.addEventListener('click', () => zoomAt(1.22));
    dom.reset.addEventListener('click', resetView);
    dom.importBtn.addEventListener('click', () => dom.csvFile.click());
    dom.csvFile.addEventListener('change', handleCsvFile);
    dom.replayBtn.addEventListener('click', toggleReplay);

    dom.showTrades.addEventListener('change', () => {
      state.showTrades = dom.showTrades.checked;
      savePrefs();
      updateTradePop();
      scheduleRender();
    });

    dom.xrayList.addEventListener('click', e => {
      if (e.target.closest('[data-chart-new]')) {
        if (state.bridge) state.bridge.openNewTrade({ symbol: state.symbolId });
        return;
      }
      const item = e.target.closest('[data-trade-id]');
      if (item) selectTrade(item.dataset.tradeId, true);
    });

    dom.stage.addEventListener('click', e => {
      const closeEl = e.target.closest('[data-chart-close]');
      if (closeEl) {
        state.selectedTradeId = null;
        updateTradePop();
        renderXray();
        scheduleRender();
        return;
      }
      const editEl = e.target.closest('[data-chart-edit]');
      if (editEl && state.bridge) {
        state.bridge.openTrade(editEl.dataset.chartEdit);
      }
    });

    dom.canvas.addEventListener('pointerdown', onPointerDown);
    dom.canvas.addEventListener('pointermove', onPointerMove);
    dom.canvas.addEventListener('pointerup', onPointerUp);
    dom.canvas.addEventListener('pointercancel', onPointerUp);
    dom.canvas.addEventListener('pointerleave', () => {
      state.hover = -1;
      scheduleRender();
    });
    dom.canvas.addEventListener('wheel', onWheel, { passive: false });
    dom.canvas.addEventListener('dblclick', e => {
      e.preventDefault();
      resetView();
    });

    dom.replayCard.addEventListener('click', onReplayClick);
    dom.replayCard.addEventListener('input', onReplayInput);
    dom.replayCard.addEventListener('change', onReplayChange);

    document.addEventListener('click', e => {
      if (dom.symPicker && !dom.symPicker.contains(e.target)) closeSymbolMenu();
    });
    window.addEventListener('keydown', onKeydown);
  }

  function syncSymbolPicker() {
    const sym = currentSymbol();
    if (!sym || !dom.symName) return;
    dom.symBadge.textContent = sym.id.slice(0, 2);
    dom.symName.textContent = sym.id;
    dom.symMeta.textContent = sym.custom
      ? `CSV · ${tfSpec(state.tf).label}`
      : `${sym.exchange} · Demo · ${tfSpec(state.tf).label}`;
    dom.canvas && dom.canvas.setAttribute('aria-label', `${sym.id} ${tfSpec(state.tf).label} candlestick chart with volume and journal trades`);
  }

  function buildTfTabs() {
    if (!dom.tfTabs) return;
    const sym = currentSymbol();
    dom.tfTabs.innerHTML = TIMEFRAMES.map(t => {
      const allowed = tfAllowed(t.id, sym);
      return `<button class="tf-tab${state.tf === t.id ? ' is-active' : ''}${allowed ? '' : ' is-disabled'}" type="button" data-tf="${t.id}"${allowed ? '' : ' disabled'} aria-pressed="${state.tf === t.id}">${t.label}</button>`;
    }).join('');
  }

  function toggleSymbolMenu(force) {
    if (!dom.symMenu) return;
    const show = force == null ? dom.symMenu.hidden : !!force;
    dom.symMenu.hidden = !show;
    dom.symBtn.setAttribute('aria-expanded', String(show));
    if (show) {
      renderSymbolMenu();
      dom.symSearch.value = '';
      dom.symSearch.focus({ preventScroll: true });
    }
  }

  function closeSymbolMenu() {
    if (!dom.symMenu || dom.symMenu.hidden) return;
    dom.symMenu.hidden = true;
    dom.symBtn.setAttribute('aria-expanded', 'false');
  }

  function bestTfFor(sym) {
    const need = sym.custom ? (sym.baseTfMs || BASE_TF_MS) : BASE_TF_MS;
    return (TIMEFRAMES.find(t => t.ms >= need) || TIMEFRAMES[TIMEFRAMES.length - 1]).id;
  }

  function resetSeries() {
    state.series = [];
    state.seriesKey = '';
  }

  function loadSeriesAndView() {
    const sym = currentSymbol();
    if (!tfAllowed(state.tf, sym)) state.tf = bestTfFor(sym);
    const data = getSeries(sym);
    const count = Math.min(data.length, 170);
    state.view = { start: Math.max(0, data.length - count), end: data.length };
    state.hover = -1;
    if (state.replay.active) exitReplay(true);
  }

  function selectSymbol(id, opts = {}) {
    const sym = getSymbol(id);
    if (!sym) return;
    if (state.replay.active) exitReplay(true);
    state.symbolId = sym.id;
    state.selectedTradeId = null;
    if (!tfAllowed(state.tf, sym)) state.tf = bestTfFor(sym);
    savePrefs();
    resetSeries();
    loadSeriesAndView();
    syncSymbolPicker();
    buildTfTabs();
    updatePanels();
    if (!opts.silent) scheduleRender();
  }

  function updatePanels() {
    if (!state.series.length) return;
    syncSymbolPicker();
    updateSource();
    updateQuote();
    updateLegend(state.replay.active ? state.replay.cursor : state.series.length - 1);
    renderXray();
    updateTradePop();
    updateClock();
  }

  function updateSource() {
    if (!dom.source) return;
    const sym = currentSymbol();
    dom.source.textContent = state.replay.active ? 'Replay' : sym.custom ? 'CSV data' : 'Demo data';
    dom.source.title = sym.custom ? 'Imported OHLC data, stored in this browser.' : 'Simulated demo candles — not live market data.';
    dom.axisNote.textContent = state.replay.active
      ? 'Replay: ← → step · Space play/pause · Esc exits'
      : 'Scroll to zoom · drag to pan · double-click to reset';
  }

  function updateClock() {
    if (!dom.clock) return;
    const idx = state.replay.active ? state.replay.cursor : state.series.length - 1;
    if (idx < 0 || !state.series[idx]) { dom.clock.textContent = ''; return; }
    const c = state.series[idx];
    dom.clock.textContent = `${tfSpec(state.tf).label} · last bar ${timeLabel(c.t)}${state.replay.active ? ' · future hidden' : ''}`;
  }

  function scheduleRender() {
    if (state.raf) return;
    state.raf = requestAnimationFrame(() => {
      state.raf = 0;
      renderChart();
    });
  }

  function onKeydown(e) {
    const view = document.getElementById('view-chart');
    if (!view || view.hidden) return;
    if (document.body.classList.contains('modal-open')) return;
    const tag = (e.target && e.target.tagName) || '';
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;

    if (e.key === 'Escape') {
      if (!dom.symMenu.hidden) { closeSymbolMenu(); return; }
      if (state.draft) { state.draft = null; setTool('cursor'); scheduleRender(); return; }
      if (state.selectedTradeId) {
        state.selectedTradeId = null;
        updateTradePop();
        renderXray();
        scheduleRender();
        return;
      }
      if (state.replay.active) exitReplay();
      return;
    }
    if (state.replay.active) {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (state.replay.playing) stopPlaying();
        stepReplay(1);
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (state.replay.playing) stopPlaying();
        stepReplay(-1);
        return;
      }
      if (e.key === ' ') {
        e.preventDefault();
        if (e.target.button || tag === 'BUTTON') return;
        togglePlay();
        return;
      }
    }
    if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      zoomAt(0.85);
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      zoomAt(1.18);
    }
  }

  function handleCsvFile() {
    const file = dom.csvFile.files && dom.csvFile.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        importCsv(String(reader.result || ''), file.name);
      } catch (err) {
        console.warn('TradeLog chart: CSV import failed', err);
        toast('Could not read that CSV. Use columns: time, open, high, low, close, volume.', 'error');
      } finally {
        dom.csvFile.value = '';
      }
    };
    reader.onerror = () => toast('Could not read that file.', 'error');
    reader.readAsText(file);
  }
  /* ------------------------------ renderer ------------------------------ */
  const FONT = 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';

  function niceBarStep(raw) {
    const n = Math.max(1, raw);
    const pow = Math.pow(10, Math.floor(Math.log10(n)));
    const d = n / pow;
    const mult = d <= 1 ? 1 : d <= 2 ? 2 : d <= 5 ? 5 : 10;
    return Math.max(1, Math.round(mult * pow));
  }

  function roundedRect(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function tagBox(ctx, cx, cy, text, bg, fg, opts = {}) {
    ctx.font = `600 10px ${FONT}`;
    const pad = 5;
    const h = 17;
    const w = Math.ceil(ctx.measureText(text).width) + pad * 2;
    const x = opts.right ? cx - w : opts.center ? cx - w / 2 : cx;
    const y = cy - h / 2;
    roundedRect(ctx, x, y, w, h, 4);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + w / 2, y + h / 2 + 0.5);
    return { x, y, w, h };
  }

  function crosshairTimeLabel(ts) {
    const d = new Date(ts);
    if (state.tf === '1D') return dateFmt.format(d);
    return `${dateFmt.format(d)} ${timeFmt.format(d)}`;
  }

  function renderChart() {
    if (!state.series.length || !dom.stage) return;
    const width = dom.stage.clientWidth;
    const height = dom.stage.clientHeight;
    if (width < 40 || height < 80) return;

    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    if (dom.canvas.width !== Math.round(width * dpr) || dom.canvas.height !== Math.round(height * dpr)) {
      dom.canvas.width = Math.round(width * dpr);
      dom.canvas.height = Math.round(height * dpr);
      dom.canvas.style.width = `${width}px`;
      dom.canvas.style.height = `${height}px`;
    }
    const ctx = dom.canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const C = colors();
    const len = state.series.length;
    const series = state.series;

    let start = clamp(state.view.start, 0, Math.max(0, len - 1));
    let end = clamp(state.view.end, start + 1, len);
    if (end - start < Math.min(20, len) && len >= 20) end = Math.min(len, start + 20);
    state.view.start = start;
    state.view.end = end;

    const axisW = 68;
    const axisH = 26;
    const plot = { l: 8, r: width - axisW, t: 12, b: height - axisH };
    plot.w = plot.r - plot.l;
    plot.h = plot.b - plot.t;
    if (plot.w < 60 || plot.h < 80) return;

    const volH = clamp(Math.round(plot.h * 0.17), 34, 84);
    const volGap = 12;
    const priceB = plot.b - volH - volGap;
    const priceH = priceB - plot.t;
    const count = end - start;
    const barW = plot.w / count;
    const drawEnd = state.replay.active ? clamp(state.replay.cursor + 1, start + 1, end) : end;

    const selTrade = state.showTrades ? matchingTrades().find(t => t.id === state.selectedTradeId) : null;
    const selInfo = selTrade ? tradeEntryInfo(selTrade) : null;

    let minP = Infinity;
    let maxP = -Infinity;
    let maxVol = 0;
    for (let i = start; i < drawEnd; i += 1) {
      const c = series[i];
      if (c.l < minP) minP = c.l;
      if (c.h > maxP) maxP = c.h;
      if (c.v > maxVol) maxVol = c.v;
    }
    if (selTrade && selInfo && selInfo.idx >= start && selInfo.idx < drawEnd) {
      const prices = [selTrade.entry, selTrade.stop, selTrade.target].filter(v => Number.isFinite(v) && v > 0);
      const guard = Math.max(1, (maxP - minP || maxP || 1) * 2.5);
      for (const p of prices) {
        if (p < minP - guard || p > maxP + guard) continue;
        if (p < minP) minP = p;
        if (p > maxP) maxP = p;
      }
    }
    if (!Number.isFinite(minP) || !Number.isFinite(maxP)) return;
    if (maxP === minP) { const d = Math.max(1, minP * 0.005); minP -= d; maxP += d; }
    const pad = (maxP - minP) * 0.08;
    minP -= pad;
    maxP += pad;
    const span = maxP - minP;
    const yOf = p => plot.t + ((maxP - p) / span) * priceH;
    const yToPrice = py => maxP - ((py - plot.t) / priceH) * span;
    const xOf = i => plot.l + (i - start + 0.5) * barW;
    const priceEnd = priceB;

    state.geom = {
      plot,
      priceTop: plot.t,
      priceB,
      volTop: priceB + volGap,
      volBottom: plot.b,
      barW,
      start,
      end,
      drawEnd,
      minP,
      maxP,
      yOf,
      yToPrice,
      xOf
    };

    ctx.save();
    ctx.fillStyle = C.panel;
    ctx.fillRect(0, 0, width, height);

    /* day bands */
    let segStart = start;
    let curDay = dateKey(new Date(series[start].t));
    let parity = 0;
    for (let i = start + 1; i < drawEnd; i += 1) {
      const dk = dateKey(new Date(series[i].t));
      if (dk !== curDay) {
        if (parity % 2 === 0) {
          const x1 = Math.max(plot.l, xOf(segStart) - barW / 2);
          const x2 = Math.min(plot.r, xOf(i) - barW / 2);
          if (x2 > x1) {
            ctx.fillStyle = alpha(C.muted, 0.035);
            ctx.fillRect(x1, plot.t, x2 - x1, plot.h);
          }
        }
        ctx.strokeStyle = alpha(C.muted, 0.16);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(Math.round(xOf(i) - barW / 2) + 0.5, plot.t);
        ctx.lineTo(Math.round(xOf(i) - barW / 2) + 0.5, plot.b);
        ctx.stroke();
        segStart = i;
        curDay = dk;
        parity += 1;
      }
    }
    if (parity % 2 === 0) {
      const x1 = Math.max(plot.l, xOf(segStart) - barW / 2);
      const x2 = Math.min(plot.r, xOf(drawEnd - 1) + barW / 2);
      if (x2 > x1) {
        ctx.fillStyle = alpha(C.muted, 0.035);
        ctx.fillRect(x1, plot.t, x2 - x1, plot.h);
      }
    }

    /* watermark */
    ctx.save();
    ctx.globalAlpha = 0.055;
    ctx.fillStyle = C.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `750 42px ${FONT}`;
    ctx.fillText(currentSymbol().id, plot.l + plot.w / 2, plot.t + priceH * 0.44);
    ctx.font = `600 10px ${FONT}`;
    ctx.fillText(`${tfSpec(state.tf).label} · TRADELOG`, plot.l + plot.w / 2, plot.t + priceH * 0.44 + 26);
    ctx.restore();

    /* price grid */
    const step = niceStep(span / 5);
    const tickDec = step >= 1 ? Math.min(currentSymbol().dec, 0) : Math.min(currentSymbol().dec, Math.ceil(-Math.log10(step)));
    ctx.font = `10px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.setLineDash([3, 4]);
    const firstTick = Math.ceil(minP / step) * step;
    for (let p = firstTick; p <= maxP; p += step) {
      const py = yOf(p);
      if (py < plot.t + 2 || py > priceEnd - 2) continue;
      ctx.strokeStyle = alpha(C.muted, 0.13);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plot.l, Math.round(py) + 0.5);
      ctx.lineTo(plot.r, Math.round(py) + 0.5);
      ctx.stroke();
      ctx.fillStyle = C.muted2;
      ctx.fillText(priceFmt(tickDec).format(p), plot.r + 7, py + 0.5);
    }
    ctx.setLineDash([]);

    /* time grid + labels */
    const labelTarget = clamp(Math.round(plot.w / 84), 3, 7);
    const labelStep = Math.max(1, Math.floor(count / labelTarget));
    ctx.font = `10px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    let lastLabelDate = '';
    let lastLabelRight = -Infinity;
    for (let i = start; i < drawEnd; i += 1) {
      if ((i - start) % labelStep !== 0) continue;
      const d = new Date(series[i].t);
      const x = xOf(i);
      ctx.strokeStyle = alpha(C.muted, 0.1);
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, plot.t);
      ctx.lineTo(Math.round(x) + 0.5, plot.b);
      ctx.stroke();
      const dk = dateKey(d);
      let label;
      if (state.tf === '1D') label = dateFmt.format(d);
      else if (dk !== lastLabelDate) label = dateFmt.format(d);
      else label = timeFmt.format(d);
      lastLabelDate = dk;
      const half = ctx.measureText(label).width / 2;
      const tx = clamp(x, plot.l + half + 2, plot.r - half - 2);
      if (tx - half < lastLabelRight + 12) continue;
      ctx.fillStyle = C.muted2;
      ctx.fillText(label, tx, plot.b + 17);
      lastLabelRight = tx + half;
    }

    /* axis chrome */
    ctx.strokeStyle = alpha(C.muted, 0.2);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plot.r + 0.5, plot.t);
    ctx.lineTo(plot.r + 0.5, plot.b);
    ctx.moveTo(plot.l, plot.b + 0.5);
    ctx.lineTo(plot.r, plot.b + 0.5);
    ctx.stroke();

    /* candles + volume */
    ctx.save();
    ctx.beginPath();
    ctx.rect(plot.l, plot.t, plot.w, priceH);
    ctx.clip();
    const bodyW = Math.max(1, Math.min(18, Math.round(barW * 0.66)));
    for (let i = start; i < drawEnd; i += 1) {
      const c = series[i];
      const x = xOf(i);
      if (x < plot.l - barW || x > plot.r + barW) continue;
      const up = c.c >= c.o;
      const color = up ? C.green : C.red;
      const wickX = Math.round(x) + 0.5;
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(wickX, Math.round(yOf(c.h)) + 0.5);
      ctx.lineTo(wickX, Math.round(yOf(c.l)) + 0.5);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = color;
      const yo = yOf(c.o);
      const yc = yOf(c.c);
      const top = Math.min(yo, yc);
      const bh = Math.max(1, Math.abs(yc - yo));
      ctx.fillRect(Math.round(x - bodyW / 2), Math.round(top), bodyW, Math.round(bh));
    }
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.rect(plot.l, priceB + volGap, plot.w, plot.b - priceB - volGap);
    ctx.clip();
    const volTop = priceB + volGap;
    const volBottom = plot.b;
    for (let i = start; i < drawEnd; i += 1) {
      const c = series[i];
      const vh = maxVol > 0 ? (c.v / maxVol) * (volBottom - volTop) : 0;
      if (vh <= 0) continue;
      const x = xOf(i);
      ctx.fillStyle = c.c >= c.o ? alpha(C.green, 0.26) : alpha(C.red, 0.26);
      ctx.fillRect(Math.round(x - bodyW / 2), volBottom - vh, Math.max(1, bodyW), vh);
    }
    ctx.restore();

    /* last price */
    const lastIdx = drawEnd - 1;
    if (lastIdx >= start && series[lastIdx]) {
      const last = series[lastIdx];
      const ly = yOf(last.c);
      if (ly >= plot.t && ly <= priceB) {
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = alpha(last.c >= last.o ? C.green : C.red, 0.7);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(plot.l, Math.round(ly) + 0.5);
        ctx.lineTo(plot.r, Math.round(ly) + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
        tagBox(ctx, plot.r + 3, ly, fmtPrice(last.c), last.c >= last.o ? C.green : C.red, '#ffffff');
        ctx.restore();
      }
    }

    drawDrawings(ctx, {
      plot, priceB, drawEnd, start, end, barW, xOf, yOf, yToPrice, minP, maxP
    }, C);
    drawTradeLayer(ctx, {
      plot, priceB, drawEnd, start, end, barW, xOf, yOf, selTrade, selInfo
    }, C);
    drawCrosshair(ctx, { plot, priceB, barW, xOf, yToPrice, start, drawEnd }, C);
    ctx.restore();

    const hoverIdx = state.hover >= start && state.hover < drawEnd ? state.hover : lastIdx;
    updateLegend(hoverIdx);
    state.tradeMarkers = state.tradeMarkers || [];
  }

  /* ------------------------------ trade layer ------------------------------ */
  function drawTradeLayer(ctx, g, C) {
    state.tradeMarkers = [];
    if (!state.showTrades) return;
    const trades = matchingTrades();
    const list = Array.isArray(trades) ? trades : [];

    ctx.save();
    ctx.beginPath();
    ctx.rect(g.plot.l, g.plot.t, g.plot.w, g.priceB - g.plot.t);
    ctx.clip();

    for (const t of list) {
      const info = tradeEntryInfo(t);
      if (!info || info.idx < g.start || info.idx >= g.drawEnd) continue;
      const x = g.xOf(info.idx);
      const y = g.yOf(t.entry);
      if (y < g.plot.t - 6 || y > g.priceB + 6) continue;
      const m = tradeMetrics(t);
      const win = m.pnl >= 0;
      const color = win ? C.green : C.red;
      if (t.id === state.selectedTradeId) continue;
      const size = 4;
      ctx.beginPath();
      if (t.side === 'long') {
        ctx.moveTo(x, y - size - 1);
        ctx.lineTo(x - size, y + size);
        ctx.lineTo(x + size, y + size);
      } else {
        ctx.moveTo(x, y + size + 1);
        ctx.lineTo(x - size, y - size);
        ctx.lineTo(x + size, y - size);
      }
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.9;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = C.panel;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      state.tradeMarkers.push({ id: t.id, x, y });
    }

    const t = g.selTrade;
    if (t && g.selInfo && g.selInfo.idx >= g.start && g.selInfo.idx < g.drawEnd) {
      const x = g.xOf(g.selInfo.idx);
      const tfMs = tfSpec(state.tf).ms;
      const spanBars = clamp(Math.round((4 * 3600 * 1000) / tfMs), 8, 60);
      const x2 = Math.min(g.plot.r - 2, x + spanBars * g.barW);
      const yE = g.yOf(t.entry);
      const yS = t.stop ? g.yOf(t.stop) : null;
      const yT = t.target ? g.yOf(t.target) : null;
      const onScale = yE >= g.plot.t - 2 && yE <= g.priceB + 2;

      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = alpha(C.accent, 0.55);
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, g.plot.t);
      ctx.lineTo(Math.round(x) + 0.5, g.priceB);
      ctx.stroke();
      ctx.setLineDash([]);

      if (onScale) {
        if (yS != null && x2 > x) {
          ctx.fillStyle = alpha(C.red, 0.075);
          ctx.fillRect(x, Math.min(yE, yS), x2 - x, Math.abs(yS - yE));
          ctx.strokeStyle = alpha(C.red, 0.55);
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(x, Math.round(yS) + 0.5);
          ctx.lineTo(x2, Math.round(yS) + 0.5);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        if (yT != null && x2 > x) {
          ctx.fillStyle = alpha(C.green, 0.07);
          ctx.fillRect(x, Math.min(yE, yT), x2 - x, Math.abs(yT - yE));
          ctx.strokeStyle = alpha(C.green, 0.55);
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(x, Math.round(yT) + 0.5);
          ctx.lineTo(x2, Math.round(yT) + 0.5);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.strokeStyle = alpha(C.accent, 0.9);
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x, Math.round(yE) + 0.5);
        ctx.lineTo(x2, Math.round(yE) + 0.5);
        ctx.stroke();
        ctx.lineWidth = 1;

        const alignRight = x2 > g.plot.r - 96;
        const tx = alignRight ? x2 - 4 : x2 + 4;
        const align = alignRight ? { right: true } : {};
        if (yS != null) tagBox(ctx, tx, yS, `SL ${fmtPrice(t.stop)}`, alpha(C.red, 0.95), '#ffffff', align);
        if (yT != null) tagBox(ctx, tx, yT, `TP ${fmtPrice(t.target)}`, alpha(C.green, 0.95), '#ffffff', align);
        tagBox(ctx, tx, yE, `E ${fmtPrice(t.entry)}`, C.text, '#ffffff', align);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  function drawCrosshair(ctx, g, C) {
    if (state.hover < g.start || state.hover >= g.drawEnd) return;
    if (state.hoverY < g.priceB + 1 && state.hoverY > g.plot.t - 1) {
      const x = g.xOf(state.hover);
      const y = clamp(state.hoverY, g.plot.t, g.priceB);
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = alpha(C.muted, 0.55);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, g.plot.t);
      ctx.lineTo(Math.round(x) + 0.5, g.plot.b);
      ctx.moveTo(g.plot.l, Math.round(y) + 0.5);
      ctx.lineTo(g.plot.r, Math.round(y) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
      tagBox(ctx, g.plot.r + 3, y, fmtPrice(g.yToPrice(y)), C.text, '#ffffff');
      const c = state.series[state.hover];
      if (c) tagBox(ctx, x, g.plot.b + 13, crosshairTimeLabel(c.t), C.text, '#ffffff', { center: true });
      ctx.restore();
    }
  }

  function updateLegend(idx) {
    if (!dom.legend || !state.series.length) return;
    const i = clamp(idx, 0, state.series.length - 1);
    const c = state.series[i];
    if (!c) return;
    const prev = state.series[i - 1] || c;
    const sym = currentSymbol();
    const chg = c.c - prev.c;
    const pct = prev.c ? (chg / prev.c) * 100 : 0;
    dom.legend.innerHTML = `
      <span class="legend-sym">${esc(sym.id)}</span>
      <span class="legend-tf">${tfSpec(state.tf).label} · ${esc(sym.exchange)}</span>
      <span class="legend-item">O <b>${fmtPrice(c.o)}</b></span>
      <span class="legend-item">H <b>${fmtPrice(c.h)}</b></span>
      <span class="legend-item">L <b>${fmtPrice(c.l)}</b></span>
      <span class="legend-item">C <b>${fmtPrice(c.c)}</b></span>
      <span class="legend-item legend-vol">V <b>${fmtVol(c.v)}</b></span>
      <span class="legend-chg ${chg >= 0 ? 'pos' : 'neg'}">${chg >= 0 ? '+' : ''}${fmtPrice(Math.abs(chg))} (${chg >= 0 ? '+' : ''}${pct.toFixed(2)}%)</span>`;
  }

  /* ------------------------------ pointer + view ------------------------------ */
  function pointerPoint(e) {
    const rect = dom.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function chartPointAt(x, y) {
    const g = state.geom;
    if (!g || !state.series.length) return null;
    if (x < g.plot.l || x > g.plot.r || y < g.plot.t || y > g.priceB) return null;
    const idx = clamp(Math.floor((x - g.plot.l) / g.barW) + g.start, 0, state.series.length - 1);
    return { t: state.series[idx].t, p: g.yToPrice(y), idx };
  }

  function setView(start, end) {
    const len = state.series.length;
    if (!len) return;
    const count = Math.max(1, Math.min(end - start, len));
    const st = clamp(start, 0, Math.max(0, len - count));
    state.view = { start: st, end: Math.min(len, st + count) };
  }

  function zoomAt(factor, clientX) {
    const g = state.geom;
    if (!g || !state.series.length) return;
    const len = state.series.length;
    const count = state.view.end - state.view.start;
    const minCount = Math.max(1, Math.min(20, len));
    const nextCount = clamp(Math.round(count * factor), minCount, Math.min(len, 700));
    const rect = dom.canvas.getBoundingClientRect();
    const px = clamp(((clientX == null ? rect.left + g.plot.l + g.plot.w / 2 : clientX) - rect.left - g.plot.l) / g.plot.w, 0, 1);
    const anchor = g.start + px * count;
    let nextStart = Math.round(anchor - px * nextCount);
    nextStart = clamp(nextStart, 0, Math.max(0, len - nextCount));
    state.view = { start: nextStart, end: nextStart + nextCount };
    state.hover = -1;
    scheduleRender();
  }

  function resetView() {
    const len = state.series.length;
    if (!len) return;
    if (state.replay.active) {
      positionReplayView();
    } else {
      const count = Math.min(170, len);
      state.view = { start: len - count, end: len };
    }
    state.hover = -1;
    state.selectedTradeId = null;
    updateTradePop();
    renderXray();
    scheduleRender();
  }

  function onWheel(e) {
    if (!state.geom) return;
    e.preventDefault();
    zoomAt(e.deltaY > 0 ? 1.15 : 0.87, e.clientX);
  }

  function onPointerDown(e) {
    if (!state.series.length || !state.geom) return;
    const pt = pointerPoint(e);
    if (state.tool !== 'cursor') {
      const p = chartPointAt(pt.x, pt.y);
      if (p) handleDrawClick(p);
      return;
    }
    const hit = markerAt(pt.x, pt.y);
    if (hit) {
      selectTrade(hit, false);
      return;
    }
    try { dom.canvas.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    state.drag = { x: pt.x, start: state.view.start, end: state.view.end, moved: false };
    dom.stage.classList.add('is-dragging');
  }

  function onPointerMove(e) {
    if (!state.series.length) return;
    const pt = pointerPoint(e);
    const g = state.geom;
    if (g) {
      const inPlot = pt.x >= g.plot.l && pt.x <= g.plot.r && pt.y >= g.plot.t && pt.y <= g.priceB;
      if (inPlot) {
        state.hover = clamp(Math.floor((pt.x - g.plot.l) / g.barW) + g.start, g.start, Math.max(g.start, g.drawEnd - 1));
        state.hoverX = pt.x;
        state.hoverY = pt.y;
        state.hoverPrice = g.yToPrice(pt.y);
      } else {
        state.hover = -1;
      }
    }
    if (state.draft && state.tool !== 'cursor' && g) {
      const p = chartPointAt(pt.x, pt.y);
      if (p) state.draft.p2 = { t: p.t, p: p.p };
    }
    if (state.drag && g) {
      const dx = pt.x - state.drag.x;
      if (Math.abs(dx) > 2) state.drag.moved = true;
      const shift = Math.round(-dx / g.barW);
      setView(state.drag.start + shift, state.drag.end + shift);
    }
    scheduleRender();
  }

  function onPointerUp(e) {
    if (!state.drag) return;
    const drag = state.drag;
    state.drag = null;
    dom.stage.classList.remove('is-dragging');
    try { dom.canvas.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    if (!drag.moved) {
      const pt = pointerPoint(e);
      const hit = markerAt(pt.x, pt.y);
      if (hit) {
        selectTrade(hit, false);
      } else if (state.selectedTradeId) {
        state.selectedTradeId = null;
        updateTradePop();
        renderXray();
        scheduleRender();
      }
    }
  }

  function markerAt(x, y) {
    let best = null;
    let bestD = 14;
    for (const m of state.tradeMarkers) {
      const d = Math.hypot(m.x - x, m.y - y);
      if (d < bestD) { bestD = d; best = m; }
    }
    return best ? best.id : null;
  }

  function selectTrade(id, focus) {
    const trade = state.trades.find(t => t.id === id);
    if (!trade) return;
    state.selectedTradeId = id;
    if (focus) {
      const info = tradeEntryInfo(trade);
      if (!info) {
        toast('That trade sits outside the loaded chart window.', 'error');
      } else {
        const len = state.series.length;
        const count = clamp(state.view.end - state.view.start, Math.min(40, len), Math.min(200, len));
        const start = clamp(info.idx - Math.round(count * 0.4), 0, Math.max(0, len - count));
        state.view = { start, end: Math.min(len, start + count) };
      }
    }
    renderXray();
    updateTradePop();
    scheduleRender();
  }
  /* ------------------------------ drawings ------------------------------ */
  const DRAW_HINTS = {
    trend: 'Click the first point · Esc cancels',
    hline: 'Click a price level · Esc cancels',
    zone: 'Click two corners of the zone · Esc cancels',
    fib: 'Click the swing start, then the end · Esc cancels'
  };

  function loadDrawings() {
    state.drawings = {};
    try {
      const raw = localStorage.getItem(DRAW_PREFIX + (state.accountId || ''));
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) state.drawings = parsed;
    } catch (err) {
      console.warn('TradeLog chart: could not read drawings', err);
    }
  }

  function saveDrawings() {
    try {
      localStorage.setItem(DRAW_PREFIX + (state.accountId || ''), JSON.stringify(state.drawings));
    } catch (_) { /* ignore */ }
  }

  function setTool(tool) {
    state.tool = tool;
    state.draft = null;
    if (dom.tools) {
      dom.tools.querySelectorAll('[data-tool]').forEach(btn => {
        const on = btn.dataset.tool === tool;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', String(on));
      });
    }
    if (dom.stage) dom.stage.classList.toggle('is-cursor', tool === 'cursor');
    if (dom.hint) {
      dom.hint.hidden = tool === 'cursor';
      dom.hint.textContent = DRAW_HINTS[tool] || '';
    }
    scheduleRender();
  }

  function handleDrawClick(p) {
    if (!state.draft) {
      if (state.tool === 'hline') {
        addDrawing({ type: 'hline', p1: { t: p.t, p: p.p }, p2: { t: p.t, p: p.p } });
        return;
      }
      state.draft = { type: state.tool, p1: { t: p.t, p: p.p }, p2: { t: p.t, p: p.p } };
      if (dom.hint) {
        dom.hint.hidden = false;
        dom.hint.textContent = 'Now click the second point · Esc cancels';
      }
      scheduleRender();
      return;
    }
    state.draft.p2 = { t: p.t, p: p.p };
    addDrawing(state.draft);
  }

  function addDrawing(d) {
    if (!d || !d.p1 || !d.p2) return;
    const list = state.drawings[state.symbolId] || (state.drawings[state.symbolId] = []);
    list.push({
      type: d.type,
      p1: { t: d.p1.t, p: d.p1.p },
      p2: { t: d.p2.t, p: d.p2.p }
    });
    if (list.length > 120) list.shift();
    state.draft = null;
    saveDrawings();
    setTool('cursor');
    scheduleRender();
  }

  function undoDrawing() {
    const list = state.drawings[state.symbolId];
    if (!list || !list.length) {
      toast('No drawings to undo on this symbol.');
      return;
    }
    list.pop();
    if (!list.length) delete state.drawings[state.symbolId];
    saveDrawings();
    scheduleRender();
    toast('Last drawing removed');
  }

  function clearDrawings() {
    const list = state.drawings[state.symbolId];
    if (!list || !list.length) {
      toast('No drawings on this symbol.');
      return;
    }
    if (!window.confirm(`Clear all drawings for ${state.symbolId}?`)) return;
    delete state.drawings[state.symbolId];
    saveDrawings();
    scheduleRender();
    toast('Drawings cleared');
  }

  function timeToX(t, g) {
    const series = state.series;
    let lo = 0;
    let hi = series.length - 1;
    let ans = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (series[mid].t <= t) { ans = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    return g.xOf(ans);
  }

  function drawDrawings(ctx, g, C) {
    const list = state.drawings[state.symbolId] || [];
    const draft = state.draft && state.tool !== 'cursor' ? state.draft : null;
    if (!list.length && !draft) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(g.plot.l, g.plot.t, g.plot.w, g.priceB - g.plot.t);
    ctx.clip();

    for (const d of list) drawOneDrawing(ctx, d, g, C, 1);

    if (draft) {
      ctx.globalAlpha = 0.8;
      drawOneDrawing(ctx, draft, g, C, 0.75);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  function drawOneDrawing(ctx, d, g, C, opacity) {
    if (!d || !d.p1) return;
    const x1 = timeToX(d.p1.t, g);
    const y1 = g.yOf(d.p1.p);
    const p2 = d.p2 || d.p1;
    const x2 = timeToX(p2.t, g);
    const y2 = g.yOf(p2.p);
    const accent = C.draw;
    ctx.globalAlpha = opacity;

    if (d.type === 'hline') {
      if (y1 < g.plot.t || y1 > g.priceB) return;
      ctx.strokeStyle = alpha(accent, 0.75);
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(g.plot.l, Math.round(y1) + 0.5);
      ctx.lineTo(g.plot.r, Math.round(y1) + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
      tagBox(ctx, g.plot.r - 4, y1, fmtPrice(d.p1.p), alpha(accent, 0.92), '#ffffff', { right: true });
      return;
    }

    if (d.type === 'trend') {
      ctx.strokeStyle = alpha(accent, 0.8);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      for (const [x, y] of [[x1, y1], [x2, y2]]) {
        ctx.beginPath();
        ctx.arc(x, y, 2.6, 0, Math.PI * 2);
        ctx.fillStyle = C.panel;
        ctx.fill();
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      return;
    }

    if (d.type === 'zone') {
      const left = Math.min(x1, x2);
      const right = Math.max(x1, x2);
      const top = Math.min(y1, y2);
      const bottom = Math.max(y1, y2);
      if (right - left < 1 || bottom - top < 1) return;
      ctx.fillStyle = alpha(accent, 0.07);
      ctx.fillRect(left, top, right - left, bottom - top);
      ctx.strokeStyle = alpha(accent, 0.55);
      ctx.lineWidth = 1.1;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(Math.round(left) + 0.5, Math.round(top) + 0.5, Math.max(1, Math.round(right - left)), Math.max(1, Math.round(bottom - top)));
      ctx.setLineDash([]);
      const midY = (top + bottom) / 2;
      if (midY > g.plot.t && midY < g.priceB) {
        tagBox(ctx, right - 4, midY, `${fmtPrice(Math.min(d.p1.p, p2.p))} – ${fmtPrice(Math.max(d.p1.p, p2.p))}`, alpha(accent, 0.85), '#ffffff', { right: true });
      }
      return;
    }

    if (d.type === 'fib') {
      const levels = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
      const left = Math.min(x1, x2);
      const right = g.plot.r;
      ctx.strokeStyle = alpha(accent, 0.28);
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.setLineDash([]);
      for (const level of levels) {
        const price = d.p1.p + (p2.p - d.p1.p) * level;
        const y = g.yOf(price);
        if (y < g.plot.t || y > g.priceB) continue;
        ctx.strokeStyle = alpha(accent, level === 0 || level === 1 ? 0.7 : 0.42);
        ctx.lineWidth = level === 0 || level === 1 ? 1.3 : 1;
        ctx.beginPath();
        ctx.moveTo(left, Math.round(y) + 0.5);
        ctx.lineTo(right, Math.round(y) + 0.5);
        ctx.stroke();
        tagBox(ctx, g.plot.r - 4, y, `${(level * 100).toFixed(1).replace('.0', '')}%  ${fmtPrice(price)}`, alpha(accent, 0.82), '#ffffff', { right: true });
      }
    }
  }

  /* ------------------------------ panels ------------------------------ */
  function renderSymbolMenu() {
    if (!dom.symList) return;
    const q = String(dom.symSearch.value || '').trim().toLowerCase();
    const list = allSymbols().filter(s => !q || s.id.toLowerCase().includes(q) || s.name.toLowerCase().includes(q));
    if (!list.length) {
      dom.symList.innerHTML = '<p class="sym-empty">No symbols match that search.</p>';
      return;
    }
    dom.symList.innerHTML = list.map(s => `
      <div class="sym-item-row">
        <button class="sym-item${s.id === state.symbolId ? ' is-active' : ''}" type="button" data-sym="${esc(s.id)}" role="option" aria-selected="${s.id === state.symbolId}">
          <span class="sym-item-code">${esc(s.id)}</span>
          <span class="sym-item-name">${esc(s.name)}</span>
          <span class="sym-item-ex">${esc(s.exchange)}</span>
        </button>
        ${s.custom ? `<button class="sym-remove" type="button" data-remove-sym="${esc(s.id)}" title="Remove imported data" aria-label="Remove imported data">×</button>` : ''}
      </div>`).join('');
  }

  function quoteStats() {
    const len = state.series.length;
    const idx = state.replay.active ? clamp(state.replay.cursor, 0, len - 1) : len - 1;
    const last = state.series[idx];
    const sym = currentSymbol();
    const session = sym.kind === 'stock' || (sym.custom && (sym.baseTfMs || BASE_TF_MS) < 86400000);
    let first = idx;
    if (session) {
      const dk = dateKey(new Date(last.t));
      while (first > 0 && dateKey(new Date(state.series[first - 1].t)) === dk) first -= 1;
    } else {
      const barsPerDay = Math.max(1, Math.round(86400000 / tfSpec(state.tf).ms));
      first = Math.max(0, idx - (barsPerDay - 1));
    }
    let high = -Infinity;
    let low = Infinity;
    let vol = 0;
    for (let i = first; i <= idx; i += 1) {
      const c = state.series[i];
      if (c.h > high) high = c.h;
      if (c.l < low) low = c.l;
      vol += c.v;
    }
    const ref = state.series[Math.max(0, first - 1)] || last;
    const open = state.series[first].o;
    const chg = last.c - ref.c;
    const pct = ref.c ? (chg / ref.c) * 100 : 0;
    const rangePct = high > low ? clamp(((last.c - low) / (high - low)) * 100, 0, 100) : 50;
    return { last, high, low, vol, open, chg, pct, rangePct, first, idx, isSession: session };
  }

  function updateQuote() {
    if (!dom.quote || !state.series.length) return;
    const sym = currentSymbol();
    const q = quoteStats();
    const up = q.chg >= 0;
    const sessionLabel = q.isSession ? dateFmt.format(new Date(q.last.t)) : '24h';
    const replayLabel = state.replay.active ? `Replay · ${timeLabel(q.last.t)}` : sessionLabel;
    dom.quote.innerHTML = `
      <div class="quote-head">
        <div>
          <span class="quote-ex">${esc(sym.exchange)} · ${sym.custom ? 'Imported' : 'Demo'}</span>
          <strong>${esc(sym.name)}</strong>
        </div>
        <span class="pill ${up ? 'pos' : 'neg'}">${up ? '+' : ''}${q.pct.toFixed(2)}%</span>
      </div>
      <div class="quote-price">${fmtPrice(q.last.c)}</div>
      <div class="quote-change">
        <span class="${up ? 'pos' : 'neg'}">${up ? '+' : ''}${fmtPrice(Math.abs(q.chg))}</span>
        <span>${replayLabel}</span>
      </div>
      <div class="quote-range">
        <div class="quote-range-labels"><span>${fmtPrice(q.low)}</span><span>${q.isSession ? 'Day range' : '24h range'}</span><span>${fmtPrice(q.high)}</span></div>
        <div class="quote-range-track">
          <span class="quote-range-fill" style="width:${q.rangePct.toFixed(1)}%"></span>
          <span class="quote-range-dot" style="left:${q.rangePct.toFixed(1)}%"></span>
        </div>
      </div>
      <div class="quote-stats">
        <div><span>Open</span><strong>${fmtPrice(q.open)}</strong></div>
        <div><span>Volume</span><strong>${fmtVol(q.vol)}</strong></div>
        <div><span>High</span><strong class="pos">${fmtPrice(q.high)}</strong></div>
        <div><span>Low</span><strong class="neg">${fmtPrice(q.low)}</strong></div>
      </div>
      <p class="quote-foot">${matchingTrades().length} journal trade${matchingTrades().length === 1 ? '' : 's'} on this symbol · ${sym.custom ? 'CSV data saved on this device' : 'simulated demo series, not live prices'}</p>`;
  }

  function renderXray() {
    if (!dom.xrayList) return;
    const items = matchingTrades();
    if (!items.length) {
      dom.xrayNote.textContent = `No ${state.symbolId} trades yet. Every journal trade for this symbol will appear here and on the chart.`;
      dom.xrayList.innerHTML = `<div class="xray-empty">Log a trade for ${esc(state.symbolId)} to see its entry, stop and target on price.<br><button class="btn small ghost" type="button" data-chart-new>Log a trade</button></div>`;
      return;
    }
    dom.xrayNote.textContent = `${items.length} trade${items.length === 1 ? '' : 's'} on ${state.symbolId}. Markers use your journal date and entry time when available.`;
    const visible = items.slice(0, 14);
    dom.xrayList.innerHTML = visible.map(t => {
      const m = tradeMetrics(t);
      const info = tradeEntryInfo(t);
      const tone = m.r == null ? 'flat' : m.r >= 0 ? 'pos' : 'neg';
      const d = new Date(`${t.date}T00:00:00`);
      return `<button class="xray-item${t.id === state.selectedTradeId ? ' is-selected' : ''}${info ? '' : ' is-outside'}" type="button" data-trade-id="${esc(t.id)}" title="${info ? 'Show this trade on the chart' : 'Outside the loaded chart window'}">
        <span class="xray-dot ${tone}"></span>
        <span class="xray-main">
          <strong>${dateFmt.format(d)} · ${t.side === 'short' ? 'Short' : 'Long'}${info ? '' : ' · outside window'}</strong>
          <small>${esc(t.setup || 'No setup')} · ${money(m.pnl, { sign: true })}</small>
        </span>
        <span class="xray-r ${tone}">${fmtR(m.r)}</span>
      </button>`;
    }).join('') + (items.length > 14 ? `<p class="xray-more-note">+${items.length - 14} more in Trades</p>` : '');
  }

  function updateTradePop() {
    if (!dom.tradePop) return;
    const t = state.trades.find(item => item.id === state.selectedTradeId);
    if (!t || !state.showTrades || String(t.symbol || '').toUpperCase() !== state.symbolId) {
      dom.tradePop.hidden = true;
      return;
    }
    const m = tradeMetrics(t);
    const info = tradeEntryInfo(t);
    const tone = m.r == null ? 'flat' : m.r >= 0 ? 'pos' : 'neg';
    const d = new Date(`${t.date}T00:00:00`);
    dom.tradePop.hidden = false;
    dom.tradePop.innerHTML = `
      <div class="chart-pop-head">
        <span class="pill ${t.side === 'short' ? 'short' : 'long'}">${t.side === 'short' ? 'Short' : 'Long'}</span>
        <button class="chart-pop-close" type="button" data-chart-close aria-label="Close trade details">×</button>
      </div>
      <strong class="chart-pop-title">${dateFmt.format(d)} · ${esc(t.symbol)}</strong>
      <p class="chart-pop-sub">${esc(t.setup || 'No setup tag')}${info && info.approx ? ' · entry time approx.' : ''}</p>
      <div class="chart-pop-grid">
        <div><span>Entry</span><strong>${fmtPrice(t.entry)}</strong></div>
        <div><span>Exit</span><strong>${fmtPrice(t.exit)}</strong></div>
        <div><span>Stop</span><strong>${t.stop ? fmtPrice(t.stop) : '—'}</strong></div>
        <div><span>Target</span><strong>${t.target ? fmtPrice(t.target) : '—'}</strong></div>
        <div><span>Qty</span><strong>${t.qty}</strong></div>
        <div><span>R multiple</span><strong class="${tone}">${fmtR(m.r)}</strong></div>
      </div>
      <div class="chart-pop-result ${tone}">${money(m.pnl, { sign: true })} <span>net P&amp;L</span></div>
      <button class="btn small primary" type="button" data-chart-edit="${esc(t.id)}">Open in journal</button>`;
  }
  /* ------------------------------ replay lab ------------------------------ */
  function svgIcon(id) {
    return `<svg class="icon" aria-hidden="true"><use href="#${id}"/></svg>`;
  }

  function toggleReplay() {
    if (state.replay.active) exitReplay();
    else enterReplay();
  }

  function enterReplay() {
    if (!state.series.length) {
      toast('Pick a symbol first.', 'error');
      return;
    }
    const len = state.series.length;
    if (len < 80) {
      toast('Need at least 80 candles to start a replay.', 'error');
      return;
    }
    const r = state.replay;
    const count = clamp(state.view.end - state.view.start, 80, 200);
    const cursor = clamp(state.view.end - Math.round(count * 0.5), 10, len - 2);
    r.active = true;
    r.cursor = cursor;
    r.playing = false;
    r.position = null;
    r.result = null;
    r.logged = false;
    r.awaitingLog = false;
    r.logAt = 0;
    r.side = 'long';
    r.speed = 500;
    r.entry = state.series[cursor].c;
    const dist = defaultStopDistance(cursor, r.entry);
    r.stop = roundTo(r.entry - dist, currentSymbol().dec);
    r.target = roundTo(r.entry + dist * 2, currentSymbol().dec);
    positionReplayView();
    dom.replayCard.hidden = false;
    dom.replayBtn.classList.add('is-active');
    dom.replayBtn.innerHTML = `${svgIcon('i-x')}<span>Exit replay</span>`;
    renderReplayCard();
    updateSource();
    updateQuote();
    updateClock();
    updateLegend(cursor);
    scheduleRender();
    setTimeout(() => {
      if (r.active) dom.replayCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 90);
  }

  function exitReplay(silent) {
    const r = state.replay;
    if (!r.active) return;
    if (!silent && r.position && !window.confirm('Discard this open practice trade and exit replay?')) return;
    stopPlaying();
    r.active = false;
    r.playing = false;
    r.position = null;
    r.result = null;
    r.logged = false;
    r.awaitingLog = false;
    r.logAt = 0;
    r.cursor = 0;
    if (dom.replayCard) {
      dom.replayCard.hidden = true;
      dom.replayCard.innerHTML = '';
    }
    if (dom.replayBtn) {
      dom.replayBtn.classList.remove('is-active');
      dom.replayBtn.innerHTML = `${svgIcon('i-play')}<span>Replay</span>`;
    }
    updateSource();
    if (state.series.length) {
      updateQuote();
      updateClock();
      updateLegend(state.series.length - 1);
    }
    scheduleRender();
    if (!silent) toast('Replay closed');
  }

  function positionReplayView() {
    const r = state.replay;
    const len = state.series.length;
    if (!len) return;
    const count = clamp(state.view.end - state.view.start || 160, Math.min(60, len), Math.min(220, len));
    const end = clamp(r.cursor + 6, Math.min(count, len), len);
    const start = clamp(end - count, 0, Math.max(0, len - count));
    state.view = { start, end: Math.min(len, start + count) };
  }

  function defaultStopDistance(idx, entry) {
    let sum = 0;
    let n = 0;
    for (let i = Math.max(1, idx - 13); i <= idx; i += 1) {
      sum += state.series[i].h - state.series[i].l;
      n += 1;
    }
    const atr = n ? sum / n : entry * 0.003;
    return Math.max(atr * 1.1, entry * 0.0012);
  }

  function replaySizing(entry, stop) {
    const s = state.settings || {};
    const cap = Math.max(0, Number(s.capital) || 100000) * clamp(Number(s.maxRiskPct) || 1, 0.1, 100) / 100;
    const riskPer = Math.abs(entry - stop);
    let qty = 0;
    if (riskPer > 0) {
      const raw = cap / riskPer;
      qty = currentSymbol().kind === 'crypto' ? Math.floor(raw * 10000) / 10000 : Math.floor(raw);
    }
    return { qty, riskPer, cap };
  }

  function renderReplayCard() {
    const r = state.replay;
    if (!r.active || !state.series.length) {
      if (dom.replayCard) dom.replayCard.hidden = true;
      return;
    }
    dom.replayCard.hidden = false;
    let body = '';
    if (r.result) body = replayResultBody(r.result);
    else if (r.position) body = replayPositionBody(r.position);
    else body = replayTicketBody();

    dom.replayCard.innerHTML = `
      <header class="chart-card-head">
        <div><p class="eyebrow">Replay lab</p><h2>Practice mode</h2></div>
        <span class="replay-badge">REPLAY</span>
      </header>
      <div class="replay-cursor">
        <strong id="rpCursor">—</strong>
        <span id="rpStep">—</span>
      </div>
      <div class="replay-controls">
        <button class="replay-ctrl" type="button" data-rp="back" title="Step back" aria-label="Step back"${r.position ? ' disabled' : ''}>‹</button>
        <button class="replay-ctrl replay-play" type="button" data-rp="play" aria-label="${r.playing ? 'Pause' : 'Play'}">${svgIcon(r.playing ? 'i-pause' : 'i-play')}<span>${r.playing ? 'Pause' : 'Play'}</span></button>
        <button class="replay-ctrl" type="button" data-rp="next" title="Step forward" aria-label="Step forward">›</button>
        <select class="replay-speed" data-rp="speed" aria-label="Replay speed">
          <option value="1000"${r.speed === 1000 ? ' selected' : ''}>Slow</option>
          <option value="500"${r.speed === 500 ? ' selected' : ''}>1×</option>
          <option value="220"${r.speed === 220 ? ' selected' : ''}>Fast</option>
        </select>
        <button class="replay-exit" type="button" data-rp="exit">Exit</button>
      </div>
      <div class="replay-body">${body}</div>`;
    updateReplayLive();
  }

  function replayTicketBody() {
    const r = state.replay;
    return `
      <div class="replay-seg" role="group" aria-label="Practice side">
        <button type="button" data-rp-side="long" class="${r.side === 'long' ? 'is-active' : ''}">Long</button>
        <button type="button" data-rp-side="short" class="${r.side === 'short' ? 'is-active' : ''}">Short</button>
      </div>
      <div class="replay-entry-row"><span>Entry at current close</span><strong id="rpEntry">—</strong></div>
      <div class="replay-fields">
        <label class="replay-field"><span>Stop loss</span><input type="number" inputmode="decimal" step="any" id="rpStop" value="${r.stop}"></label>
        <label class="replay-field"><span>Target</span><input type="number" inputmode="decimal" step="any" id="rpTarget" value="${r.target}"></label>
      </div>
      <div class="replay-metrics">
        <div><span>Risk</span><strong id="rpRisk">—</strong></div>
        <div><span>Qty</span><strong id="rpQty">—</strong></div>
        <div><span>R:R</span><strong id="rpRR">—</strong></div>
      </div>
      <p class="replay-error" id="rpError" hidden></p>
      <button class="btn primary replay-cta" type="button" data-rp="take">Take the trade</button>
      <p class="replay-note">Risk-first ticket: size comes from your Settings risk cap. If one bar touches both stop and target, the stop fills first.</p>`;
  }

  function replayPositionBody(p) {
    return `
      <div class="replay-pos-head">
        <span class="pill ${p.side === 'short' ? 'short' : 'long'}">${p.side === 'short' ? 'Short' : 'Long'}</span>
        <strong>${p.qty} qty</strong>
      </div>
      <div class="replay-rows">
        <div><span>Entry</span><strong>${fmtPrice(p.entry)}</strong></div>
        <div><span>Stop</span><strong class="neg">${fmtPrice(p.stop)}</strong></div>
        <div><span>Target</span><strong class="pos">${fmtPrice(p.target)}</strong></div>
        <div><span>Open R</span><strong id="rpOpenR">—</strong></div>
        <div><span>Open P&amp;L</span><strong id="rpOpenPnl">—</strong></div>
      </div>
      <button class="btn ghost replay-cta" type="button" data-rp="close">Close at market</button>
      <p class="replay-note">Advance bar by bar. The lab auto-closes when price touches your stop or target.</p>`;
  }

  function replayResultBody(res) {
    const r = state.replay;
    const tone = res.r >= 0 ? 'pos' : 'neg';
    return `
      <div class="replay-result">
        <p class="eyebrow">Practice result · ${esc(res.reason)}</p>
        <strong class="replay-r ${tone}">${fmtR(res.r)}</strong>
        <p class="${tone}">${money(res.pnl, { sign: true })} · ${res.bars} bar${res.bars === 1 ? '' : 's'}</p>
      </div>
      <div class="replay-rows">
        <div><span>Entry</span><strong>${fmtPrice(res.entry)}</strong></div>
        <div><span>Exit</span><strong>${fmtPrice(res.exit)}</strong></div>
        <div><span>Stop / target</span><strong>${fmtPrice(res.stop)} / ${fmtPrice(res.target)}</strong></div>
      </div>
      <button class="btn primary replay-cta" type="button" data-rp="log"${r.logged ? ' disabled' : ''}>${r.logged ? 'Logged to journal ✓' : 'Log to journal'}</button>
      ${!r.logged && r.awaitingLog ? '<p class="replay-note replay-await">Trade form is open — save it to finish logging.</p>' : ''}
      <button class="btn ghost replay-cta" type="button" data-rp="discard">${r.logged ? 'Close result' : 'Discard result'}</button>`;
  }

  function updateReplayLive() {
    const r = state.replay;
    if (!r.active || !dom.replayCard || !state.series.length) return;
    const idx = clamp(r.cursor, 0, state.series.length - 1);
    const cursorEl = dom.replayCard.querySelector('#rpCursor');
    const stepEl = dom.replayCard.querySelector('#rpStep');
    if (cursorEl) cursorEl.textContent = timeLabel(state.series[idx].t);
    if (stepEl) stepEl.textContent = `Bar ${idx + 1} / ${state.series.length}`;

    if (r.position) {
      const c = state.series[idx];
      const p = r.position;
      const pnl = (p.side === 'long' ? c.c - p.entry : p.entry - c.c) * p.qty;
      const risk = Math.abs(p.entry - p.stop) * p.qty;
      const rr = risk > 0 ? pnl / risk : 0;
      const rEl = dom.replayCard.querySelector('#rpOpenR');
      const pEl = dom.replayCard.querySelector('#rpOpenPnl');
      if (rEl) {
        rEl.textContent = fmtR(rr);
        rEl.className = rr >= 0 ? 'pos' : 'neg';
      }
      if (pEl) {
        pEl.textContent = money(pnl, { sign: true });
        pEl.className = pnl >= 0 ? 'pos' : 'neg';
      }
    } else if (!r.result) {
      r.entry = state.series[idx].c;
      const entryEl = dom.replayCard.querySelector('#rpEntry');
      if (entryEl) entryEl.textContent = fmtPrice(r.entry);
      updateTicketMetrics();
    }
  }

  function updateTicketMetrics() {
    if (!dom.replayCard) return;
    const r = state.replay;
    const entry = r.entry;
    const stop = Number(r.stop);
    const target = Number(r.target);
    const sizing = replaySizing(entry, stop);
    const qty = sizing.qty;
    const risk = qty * sizing.riskPer;
    const rr = stop !== entry && target > 0 ? Math.abs(target - entry) / Math.abs(entry - stop) : 0;
    let error = '';
    if (!(stop > 0) || !(target > 0)) error = 'Add a stop and a target.';
    else if (r.side === 'long' && !(stop < entry && target > entry)) error = 'For a long, stop must be below entry and target above.';
    else if (r.side === 'short' && !(stop > entry && target < entry)) error = 'For a short, stop must be above entry and target below.';
    else if (!(qty > 0)) error = 'Stop is too wide for your risk cap. Tighten it.';

    const qtyEl = dom.replayCard.querySelector('#rpQty');
    const riskEl = dom.replayCard.querySelector('#rpRisk');
    const rrEl = dom.replayCard.querySelector('#rpRR');
    const errEl = dom.replayCard.querySelector('#rpError');
    const takeEl = dom.replayCard.querySelector('[data-rp="take"]');
    if (qtyEl) qtyEl.textContent = qty > 0 ? qty : '—';
    if (riskEl) riskEl.textContent = risk > 0 ? money(risk) : '—';
    if (rrEl) rrEl.textContent = rr > 0 ? `1 : ${rr.toFixed(2)}` : '—';
    if (errEl) {
      errEl.hidden = !error;
      errEl.textContent = error;
    }
    if (takeEl) takeEl.disabled = !!error;
  }

  function setReplaySide(side) {
    const r = state.replay;
    if (r.position || r.result || side === r.side) return;
    const entry = r.entry;
    const stopDist = Math.abs(entry - r.stop) || defaultStopDistance(r.cursor, entry);
    const targetDist = Math.abs(r.target - entry) || stopDist * 2;
    r.side = side;
    r.stop = roundTo(side === 'long' ? entry - stopDist : entry + stopDist, currentSymbol().dec);
    r.target = roundTo(side === 'long' ? entry + targetDist : entry - targetDist, currentSymbol().dec);
    renderReplayCard();
  }

  function onReplayClick(e) {
    const sideBtn = e.target.closest('[data-rp-side]');
    if (sideBtn) {
      setReplaySide(sideBtn.dataset.rpSide);
      return;
    }
    const btn = e.target.closest('[data-rp]');
    if (!btn) return;
    const action = btn.dataset.rp;
    if (action === 'play') {
      togglePlay();
      return;
    }
    if (action === 'back') {
      if (state.replay.playing) stopPlaying();
      stepReplay(-1);
      return;
    }
    if (action === 'next') {
      if (state.replay.playing) stopPlaying();
      stepReplay(1);
      return;
    }
    if (action === 'exit') {
      exitReplay();
      return;
    }
    if (action === 'take') {
      openReplayPosition();
      return;
    }
    if (action === 'close') {
      closeReplayPosition(state.series[state.replay.cursor].c, 'Closed at market');
      renderReplayCard();
      scheduleRender();
      return;
    }
    if (action === 'log') {
      logReplayResult();
      return;
    }
    if (action === 'discard') {
      state.replay.result = null;
      state.replay.logged = false;
      state.replay.awaitingLog = false;
      state.replay.logAt = 0;
      renderReplayCard();
      scheduleRender();
    }
  }

  function onReplayInput(e) {
    if (e.target.id === 'rpStop') {
      state.replay.stop = Number(e.target.value);
      updateTicketMetrics();
    } else if (e.target.id === 'rpTarget') {
      state.replay.target = Number(e.target.value);
      updateTicketMetrics();
    }
  }

  function onReplayChange(e) {
    if (e.target.matches('[data-rp="speed"]')) {
      state.replay.speed = Number(e.target.value) || 500;
      if (state.replay.playing) {
        stopPlaying();
        togglePlay();
      }
    }
  }

  function stepReplay(direction) {
    const r = state.replay;
    if (!r.active || !state.series.length) return;
    const len = state.series.length;
    const hadResult = !!r.result;
    const sym = currentSymbol();

    if (direction < 0) {
      if (r.position) {
        toast('Close the practice trade before stepping back.', 'error');
        return;
      }
      if (r.cursor <= 0) {
        toast('Start of the loaded data.', 'error');
        return;
      }
      r.cursor -= 1;
    } else {
      if (r.cursor >= len - 1) {
        stopPlaying();
        toast('End of replay data.');
        renderReplayCard();
        return;
      }
      r.cursor += 1;
      if (r.position) checkReplayExit();
    }

    r.entry = state.series[r.cursor].c;
    if (hadResult && !r.position) {
      r.result = null;
      r.logged = false;
      r.awaitingLog = false;
      r.logAt = 0;
      const dist = defaultStopDistance(r.cursor, r.entry);
      r.stop = roundTo(r.side === 'long' ? r.entry - dist : r.entry + dist, sym.dec);
      r.target = roundTo(r.side === 'long' ? r.entry + dist * 2 : r.entry - dist * 2, sym.dec);
    }

    positionReplayView();
    updateQuote();
    updateClock();
    updateLegend(r.cursor);
    renderReplayCard();
    scheduleRender();
  }

  function togglePlay() {
    const r = state.replay;
    if (!r.active) return;
    if (r.playing) {
      stopPlaying();
      renderReplayCard();
      return;
    }
    if (r.cursor >= state.series.length - 1) {
      toast('End of replay data.');
      return;
    }
    r.playing = true;
    r.timer = setInterval(() => {
      if (!state.replay.playing) return;
      stepReplay(1);
    }, r.speed);
    renderReplayCard();
  }

  function stopPlaying() {
    const r = state.replay;
    if (r.timer) clearInterval(r.timer);
    r.timer = null;
    r.playing = false;
  }

  function openReplayPosition() {
    const r = state.replay;
    if (r.position || r.result) return;
    const entry = state.series[r.cursor].c;
    const stop = Number(r.stop);
    const target = Number(r.target);
    const sizing = replaySizing(entry, stop);
    let error = '';
    if (!(stop > 0) || !(target > 0)) error = 'Add a stop and a target.';
    else if (r.side === 'long' && !(stop < entry && target > entry)) error = 'For a long, stop must be below entry and target above.';
    else if (r.side === 'short' && !(stop > entry && target < entry)) error = 'For a short, stop must be above entry and target below.';
    else if (!(sizing.qty > 0)) error = 'Stop is too wide for your risk cap. Tighten it.';
    if (error) {
      toast(error, 'error');
      return;
    }
    r.entry = entry;
    r.position = {
      side: r.side,
      entry,
      stop,
      target,
      qty: sizing.qty,
      risk: sizing.riskPer * sizing.qty,
      openedIndex: r.cursor,
      openedTime: state.series[r.cursor].t
    };
    r.result = null;
    r.logged = false;
    renderReplayCard();
    scheduleRender();
  }

  function closeReplayPosition(price, reason) {
    const r = state.replay;
    const p = r.position;
    if (!p) return;
    const sym = currentSymbol();
    const exit = roundTo(Number(price), sym.dec);
    const riskPer = Math.abs(p.entry - p.stop);
    const pnl = (p.side === 'long' ? exit - p.entry : p.entry - exit) * p.qty;
    const rr = riskPer > 0 ? pnl / (riskPer * p.qty) : 0;
    r.result = {
      side: p.side,
      entry: p.entry,
      exit,
      stop: p.stop,
      target: p.target,
      qty: p.qty,
      risk: p.risk,
      pnl,
      r: rr,
      reason,
      entryTime: p.openedTime,
      exitTime: state.series[r.cursor].t,
      bars: Math.max(1, r.cursor - p.openedIndex)
    };
    r.position = null;
    r.logged = false;
    stopPlaying();
  }

  function checkReplayExit() {
    const r = state.replay;
    const p = r.position;
    if (!p) return false;
    const c = state.series[r.cursor];
    if (p.side === 'long') {
      if (c.l <= p.stop) {
        closeReplayPosition(Math.min(p.stop, c.o), 'Stop hit');
        return true;
      }
      if (c.h >= p.target) {
        closeReplayPosition(Math.max(p.target, c.o), 'Target hit');
        return true;
      }
    } else {
      if (c.h >= p.stop) {
        closeReplayPosition(Math.max(p.stop, c.o), 'Stop hit');
        return true;
      }
      if (c.l <= p.target) {
        closeReplayPosition(Math.min(p.target, c.o), 'Target hit');
        return true;
      }
    }
    return false;
  }

  function logReplayResult() {
    const r = state.replay;
    const res = r.result;
    if (!res || r.logged || !state.bridge) return;
    const sym = currentSymbol();
    state.bridge.openNewTrade({
      date: dateKey(new Date(res.entryTime)),
      symbol: sym.id,
      side: res.side,
      qty: res.qty,
      entry: res.entry,
      exit: res.exit,
      stop: res.stop,
      target: res.target,
      fees: 0,
      setup: 'Replay practice',
      followedPlan: true,
      noRevenge: true,
      news: `Replay lab on ${sym.id} ${tfSpec(state.tf).label}. ${res.reason}.`,
      notes: `Practice trade from chart replay. Entry ${fmtPrice(res.entry)} at ${timeLabel(res.entryTime)}, exit ${fmtPrice(res.exit)} at ${timeLabel(res.exitTime)}. Result ${fmtR(res.r)} over ${res.bars} bar(s).`
    });
    state.replay.awaitingLog = true;
    state.replay.logAt = Date.now();
    renderReplayCard();
  }

  /* ------------------------------ CSV import ------------------------------ */
  function tfLabelForMs(ms) {
    const spec = TIMEFRAMES.find(t => t.ms >= (Number(ms) || BASE_TF_MS));
    return (spec || TIMEFRAMES[TIMEFRAMES.length - 1]).label;
  }

  function parseCsvTime(value) {
    const s = String(value == null ? '' : value).trim().replace(/^"|"$/g, '');
    if (!s) return NaN;
    if (/^\d{13,}$/.test(s)) {
      let n = Number(s);
      while (n > 1e14) n /= 1000;
      return n;
    }
    if (/^\d{10}$/.test(s)) return Number(s) * 1000;
    if (/^\d{8}$/.test(s)) {
      const y = Number(s.slice(0, 4));
      const m = Number(s.slice(4, 6)) - 1;
      const d = Number(s.slice(6, 8));
      return new Date(y, m, d).getTime();
    }
    let str = s.replace(',', '.');
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) str += 'T00:00:00';
    else if (/^\d{4}[./]\d{2}[./]\d{2}/.test(str)) str = str.replace(/[./]/g, '-').replace(' ', 'T');
    else if (/^\d{4}-\d{2}-\d{2} /.test(str)) str = str.replace(' ', 'T');
    const t = Date.parse(str);
    return Number.isFinite(t) ? t : NaN;
  }

  function importCsv(text, filename) {
    const lines = String(text || '').split(/\r?\n/).filter(line => line.trim().length);
    if (lines.length < 6) {
      toast('That CSV does not contain enough rows.', 'error');
      return;
    }
    const delim = [',', ';', '\t'].sort((a, b) => lines[0].split(b).length - lines[0].split(a).length)[0];
    const head = lines[0].split(delim).map(v => v.trim().toLowerCase().replace(/^"|"$/g, ''));
    const hasHeader = head.some(h => /open|high|low|close|time|date/.test(h));
    const find = names => head.findIndex(h => names.includes(h));

    let idx = { time: 0, open: 1, high: 2, low: 3, close: 4, volume: 5 };
    if (hasHeader) {
      idx = {
        time: find(['time', 'timestamp', 'date', 'datetime']),
        open: find(['open', 'o']),
        high: find(['high', 'h']),
        low: find(['low', 'l']),
        close: find(['close', 'c', 'price']),
        volume: find(['volume', 'vol', 'v'])
      };
      if ([idx.time, idx.open, idx.high, idx.low, idx.close].some(v => v < 0)) {
        toast('CSV needs time, open, high, low and close columns.', 'error');
        return;
      }
    }

    const byTime = new Map();
    let decimals = 2;
    const raw = [];
    for (let i = hasHeader ? 1 : 0; i < lines.length; i += 1) {
      const cols = lines[i].split(delim);
      const t = parseCsvTime(cols[idx.time]);
      const o = Number(String(cols[idx.open] || '').replace(/,/g, ''));
      const h = Number(String(cols[idx.high] || '').replace(/,/g, ''));
      const l = Number(String(cols[idx.low] || '').replace(/,/g, ''));
      const c = Number(String(cols[idx.close] || '').replace(/,/g, ''));
      const v = idx.volume >= 0 ? Number(String(cols[idx.volume] || '0').replace(/,/g, '')) : 0;
      if (![t, o, h, l, c].every(Number.isFinite)) continue;
      if (!(o > 0 && h > 0 && l > 0 && c > 0) || h < l || h < Math.max(o, c) || l > Math.min(o, c)) continue;
      byTime.set(Math.round(t), { t: Math.round(t), o, h, l, c, v: Number.isFinite(v) ? v : 0 });
      if (raw.length < 40) {
        const closeText = String(cols[idx.close] || '');
        const dot = closeText.indexOf('.');
        if (dot >= 0) decimals = Math.max(decimals, Math.min(6, closeText.length - dot - 1));
        raw.push(closeText);
      }
    }

    let candles = Array.from(byTime.values()).sort((a, b) => a.t - b.t);
    if (candles.length < 5) {
      toast('No valid OHLC rows found in that CSV.', 'error');
      return;
    }
    if (candles.length > 20000) {
      candles = candles.slice(-20000);
      toast('Kept the latest 20,000 bars.');
    }
    let diffs = [];
    for (let i = 1; i < Math.min(candles.length, 300); i += 1) {
      const d = candles[i].t - candles[i - 1].t;
      if (d > 0) diffs.push(d);
    }
    diffs.sort((a, b) => a - b);
    const median = diffs.length ? diffs[Math.floor(diffs.length / 2)] : BASE_TF_MS;
    const baseTfMs = median >= 20 * 60 * 60 * 1000 ? 86400000 : Math.max(60 * 1000, median);

    const fileBaseRaw = String(filename || 'IMPORT').replace(/\.[^.]+$/, '');
    const fileBase = fileBaseRaw.replace(/[_\-\s]*(1m|3m|5m|15m|30m|1h|4h|1d|1w|daily|weekly)$/i, '');
    let id = sanitizeSymbolId(fileBase) || 'CSV';
    if (state.imports.some(s => s.id === id)) {
      id = `${id.slice(0, 11)}2`;
    }
    const name = `${fileBase.slice(0, 34) || id} (CSV)`;
    const imported = {
      id,
      name,
      exchange: 'CSV',
      base: candles[candles.length - 1].c,
      dec: clamp(decimals, 0, 6),
      vol: 0,
      volBase: 0,
      kind: 'imported',
      custom: true,
      baseTfMs,
      candles
    };
    state.imports = state.imports.filter(s => s.id !== imported.id).concat(imported);
    persistImports();
    invalidateSeries();
    state.symbolId = imported.id;
    state.tf = bestTfFor(imported);
    state.selectedTradeId = null;
    if (state.replay.active) exitReplay(true);
    savePrefs();
    resetSeries();
    loadSeriesAndView();
    buildTfTabs();
    syncSymbolPicker();
    updatePanels();
    scheduleRender();
    toast(`Imported ${candles.length.toLocaleString('en-IN')} bars · ${tfLabelForMs(baseTfMs)} · ${id}`);
  }

  function persistImports() {
    try {
      const json = JSON.stringify(state.imports);
      if (json.length > 3800000) {
        toast('Imported data is too large to save permanently — it will last for this session.', 'error');
        return;
      }
      localStorage.setItem(IMPORT_KEY, json);
    } catch (err) {
      console.warn('TradeLog chart: could not save imported data', err);
      toast('Browser storage is full — imported data will last for this session.', 'error');
    }
  }

  function removeImport(id) {
    if (!window.confirm(`Remove imported data for ${id}?`)) return;
    if (state.replay.active) exitReplay(true);
    state.imports = state.imports.filter(s => s.id !== id);
    persistImports();
    invalidateSeries();
    if (state.symbolId === id) {
      state.symbolId = DEMO_SYMBOLS[0].id;
      state.tf = '15m';
      state.selectedTradeId = null;
      savePrefs();
    }
    resetSeries();
    loadSeriesAndView();
    buildTfTabs();
    syncSymbolPicker();
    renderSymbolMenu();
    updatePanels();
    scheduleRender();
    toast(`Removed ${id} imported data`);
  }

  /* ------------------------------ public API ------------------------------ */
  window.TradeChart = {
    init,
    onShow,
    refresh,
    clearAccount
  };
})();
