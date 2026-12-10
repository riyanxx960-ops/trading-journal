(() => {
  'use strict';

  /* ============================== constants ============================== */
  const STORAGE_KEY = 'tradelog.v1'; // legacy single-user key
  const ACCOUNTS_KEY = 'tradelog.accounts.v1';
  const SESSION_KEY = 'tradelog.session.v1';
  const USER_KEY_PREFIX = 'tradelog.user.';
  const LEGACY_CLAIMED_KEY = 'tradelog.legacy.claimed.v1';
  const THEME_KEY = 'tradelog.theme.v1';
  const CURRENCIES = { INR: '₹', USD: '$', EUR: '€' };
  const FALLBACK_ACCENT = '#6c5ce7';
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const VIEWS = ['dashboard', 'chart', 'calendar', 'trades', 'funded', 'edge', 'news', 'settings'];
  const FUNDED_PHASES = Object.freeze({
    challenge: { label: 'Challenge', tone: 'neutral' },
    verification: { label: 'Verification', tone: 'neutral' },
    funded: { label: 'Funded', tone: 'pos' },
    payout: { label: 'Payout', tone: 'pos' },
    closed: { label: 'Closed', tone: 'neutral' }
  });
  const FUNDED_TAGS = Object.freeze({
    update: { label: 'Update', tone: 'neutral' },
    plan: { label: 'Plan', tone: 'watch' },
    win: { label: 'Win', tone: 'pos' },
    mistake: { label: 'Mistake', tone: 'neg' },
    payout: { label: 'Payout', tone: 'pos' },
    rule: { label: 'Rule / firm', tone: 'watch' }
  });
  const DEFAULT_SETTINGS = Object.freeze({
    name: '',
    currency: 'INR',
    theme: 'white',
    capital: 100000,
    maxRiskPct: 1,
    maxDailyLossPct: 3,
    maxTradesPerDay: 3
  });

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const pad2 = n => String(n).padStart(2, '0');

  const state = {
    trades: [],
    news: [],
    funded: [],
    settings: { ...DEFAULT_SETTINGS },
    ui: {
      view: 'dashboard',
      calMonth: startOfMonth(new Date()),
      selectedDate: dateKey(new Date()),
      filters: { search: '', month: 'all', side: 'all', result: 'all' }
    }
  };

  let accounts = { version: 1, users: [] };
  let activeUserId = null;
  let appBound = false;
  let authMode = 'login';
  let editingId = null;
  let formSide = 'long';
  let editingFundedId = null;
  let activeFundedId = null;
  let fundedModalReturnJournal = null;
  let chartGeom = null;
  let chartHover = -1;
  let confirmCallback = null;
  let lastFocused = null;
  let toastTimer = null;

  /* ============================== utilities ============================== */
  function dateKey(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function parseKey(key) {
    const [y, m, d] = String(key).split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function startOfMonth(d) {
    return new Date(d.getFullYear(), d.getMonth(), 1);
  }

  function todayKey() {
    return dateKey(new Date());
  }

  function isValidKey(key) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(key))) return false;
    return dateKey(parseKey(key)) === key;
  }

  function uid() {
    return 't_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function round2(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }

  function clamp(n, min, max) {
    return Math.min(Math.max(n, min), max);
  }

  function locale() {
    return state.settings.currency === 'INR' ? 'en-IN' : 'en-US';
  }

  function currencySymbol() {
    return CURRENCIES[state.settings.currency] || '₹';
  }

  function money(v, opts = {}) {
    const { sign = false, decimals = null } = opts;
    if (!Number.isFinite(Number(v))) v = 0;
    const n = round2(v);
    const abs = Math.abs(n);
    let d = decimals;
    if (d === null) d = Math.abs(abs - Math.round(abs)) > 0.004 ? 2 : 0;
    const formatted = new Intl.NumberFormat(locale(), {
      minimumFractionDigits: d,
      maximumFractionDigits: d
    }).format(abs);
    const prefix = n < -0.004 ? '-' : (sign && n > 0.004 ? '+' : '');
    return `${prefix}${currencySymbol()}${formatted}`;
  }

  function compactMoney(v, opts = {}) {
    const { sign = false } = opts;
    if (!Number.isFinite(Number(v))) v = 0;
    const n = round2(v);
    const abs = Math.abs(n);
    const cur = currencySymbol();
    const trim = x => String(Math.round(x * 10) / 10);
    let out;
    if (state.settings.currency === 'INR') {
      if (abs >= 1e7) out = `${trim(abs / 1e7)}Cr`;
      else if (abs >= 1e5) out = `${trim(abs / 1e5)}L`;
      else if (abs >= 1e3) out = `${trim(abs / 1e3)}k`;
      else out = `${Math.round(abs)}`;
    } else {
      if (abs >= 1e9) out = `${trim(abs / 1e9)}B`;
      else if (abs >= 1e6) out = `${trim(abs / 1e6)}M`;
      else if (abs >= 1e3) out = `${trim(abs / 1e3)}k`;
      else out = `${Math.round(abs)}`;
    }
    const prefix = n < -0.004 ? '-' : (sign && n > 0.004 ? '+' : '');
    return `${prefix}${cur}${out}`;
  }

  function price(v) {
    return `${currencySymbol()}${new Intl.NumberFormat(locale(), {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(Number(v) || 0)}`;
  }

  function qtyFmt(v) {
    const n = Number(v) || 0;
    return new Intl.NumberFormat(locale(), { maximumFractionDigits: 2 }).format(n);
  }

  function pnlClass(v) {
    return v > 0.004 ? 'pos' : v < -0.004 ? 'neg' : 'flat';
  }

  function fmtDateLong(key) {
    return new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(parseKey(key));
  }

  function fmtDateShort(key) {
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }).format(parseKey(key));
  }

  function monthLabel(d) {
    return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  }

  function monthLabelFromKey(ym) {
    const [y, m] = ym.split('-').map(Number);
    return `${MONTHS[m - 1]} ${y}`;
  }

  function esc(v) {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return String(v ?? '').replace(/[&<>"']/g, c => map[c]);
  }

  function rgba(hex, alpha) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }

  /* ============================== storage & accounts ============================== */
  function defaultSettings() {
    return { ...DEFAULT_SETTINGS };
  }

  function normalizeTheme(value) {
    return value === 'red' ? 'red' : 'white';
  }

  function themeLabel(theme) {
    return normalizeTheme(theme) === 'red' ? 'Red' : 'White';
  }

  function accentColor() {
    try {
      const value = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
      if (/^#[0-9a-f]{6}$/i.test(value)) return value;
    } catch (_) { /* ignore */ }
    return FALLBACK_ACCENT;
  }

  function syncThemeChoices(theme) {
    const next = normalizeTheme(theme);
    $$('[data-theme-choice]').forEach(btn => {
      const active = btn.dataset.themeChoice === next;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    });
    const quick = $('#btnThemeQuick');
    if (quick) {
      quick.title = `Switch to ${next === 'red' ? 'White' : 'Red'} theme`;
      quick.setAttribute('aria-label', `Switch to ${next === 'red' ? 'White' : 'Red'} theme`);
    }
  }

  function applyTheme(value, opts = {}) {
    const theme = normalizeTheme(value);
    document.documentElement.dataset.theme = theme;
    if (opts.persist !== false) {
      try { localStorage.setItem(THEME_KEY, theme); } catch (_) { /* ignore */ }
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'red' ? '#fbf2f1' : '#f5f7fc');
    syncThemeChoices(theme);
    if (window.TradeChart) window.TradeChart.refresh();
    if (opts.redraw && currentAccount() && state.ui.view === 'dashboard') {
      requestAnimationFrame(() => {
        drawEquityChart();
        drawSkillsRadar();
      });
    }
    return theme;
  }

  function setTheme(value, opts = {}) {
    const theme = normalizeTheme(value);
    state.settings.theme = theme;
    applyTheme(theme, { redraw: true });
    saveState();
    if (opts.toast !== false) toast(`${themeLabel(theme)} theme on`);
  }

  function accountStorageKey(id) {
    return `${USER_KEY_PREFIX}${id}.v1`;
  }

  function normalizeUsername(value) {
    return String(value || '').trim().toLowerCase().replace(/^@+/, '');
  }

  function isValidUsername(value) {
    return /^[a-z0-9_]{3,20}$/.test(value);
  }

  function initials(name) {
    return String(name || '?')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map(part => part[0])
      .join('')
      .toUpperCase() || '?';
  }

  function randomSalt() {
    const bytes = new Uint8Array(16);
    try {
      crypto.getRandomValues(bytes);
    } catch (_) {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  }

  function fallbackHash(input) {
    let h1 = 0xdeadbeef ^ input.length;
    let h2 = 0x41c6ce57 ^ input.length;
    for (let i = 0; i < input.length; i++) {
      const ch = input.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return [h1, h2, ~h1, ~h2].map(x => (x >>> 0).toString(16).padStart(8, '0')).join('');
  }

  async function hashPassword(password, salt, algo = 'auto') {
    if (algo !== 'fnv' && window.crypto && crypto.subtle && window.TextEncoder) {
      try {
        const encoder = new TextEncoder();
        const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
        const bits = await crypto.subtle.deriveBits(
          { name: 'PBKDF2', salt: encoder.encode(`tradelog:${salt}`), iterations: 120000, hash: 'SHA-256' },
          key,
          256
        );
        return {
          algo: 'pbkdf2',
          hash: Array.from(new Uint8Array(bits), b => b.toString(16).padStart(2, '0')).join('')
        };
      } catch (_) { /* fall back below */ }
    }
    return { algo: 'fnv', hash: fallbackHash(`tradelog:${salt}:${password}`) };
  }

  function sanitizeSettings(raw) {
    const base = defaultSettings();
    if (!raw || typeof raw !== 'object') return base;
    if (typeof raw.name === 'string') base.name = raw.name.trim().slice(0, 40);
    if (CURRENCIES[raw.currency]) base.currency = raw.currency;
    if (raw.theme === 'red' || raw.theme === 'white') base.theme = raw.theme;
    const capital = Number(raw.capital);
    if (Number.isFinite(capital) && capital >= 0 && capital <= 1e12) base.capital = round2(capital);
    const risk = Number(raw.maxRiskPct);
    if (Number.isFinite(risk) && risk >= 0.1 && risk <= 100) base.maxRiskPct = round2(risk);
    const daily = Number(raw.maxDailyLossPct);
    if (Number.isFinite(daily) && daily >= 0.5 && daily <= 100) base.maxDailyLossPct = round2(daily);
    const maxTrades = Math.round(Number(raw.maxTradesPerDay));
    if (Number.isFinite(maxTrades) && maxTrades >= 1 && maxTrades <= 50) base.maxTradesPerDay = maxTrades;
    return base;
  }

  function sanitizeAccount(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const username = normalizeUsername(raw.username);
    if (!isValidUsername(username)) return null;
    if (typeof raw.id !== 'string' || !/^u_[\w-]{6,40}$/.test(raw.id)) return null;
    if (typeof raw.salt !== 'string' || raw.salt.length < 8) return null;
    if (typeof raw.hash !== 'string' || raw.hash.length < 16) return null;
    return {
      id: raw.id,
      username,
      name: String(raw.name || username).trim().slice(0, 40) || username,
      salt: raw.salt.slice(0, 128),
      hash: raw.hash.slice(0, 128),
      algo: raw.algo === 'fnv' ? 'fnv' : 'pbkdf2',
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString()
    };
  }

  function loadAccounts() {
    try {
      const raw = localStorage.getItem(ACCOUNTS_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.users)) return;
      const seen = new Set();
      const users = parsed.users.map(sanitizeAccount).filter(user => {
        if (!user || seen.has(user.username)) return false;
        seen.add(user.username);
        return true;
      });
      accounts = { version: 1, users };
    } catch (err) {
      console.warn('TradeLog: could not load accounts', err);
    }
  }

  function saveAccounts() {
    try {
      localStorage.setItem(ACCOUNTS_KEY, JSON.stringify(accounts));
    } catch (err) {
      console.warn('TradeLog: account save failed', err);
      toast('Could not save the account in this browser.', 'error');
    }
  }

  function currentAccount() {
    return accounts.users.find(user => user.id === activeUserId) || null;
  }

  function setActiveUser(id) {
    activeUserId = id || null;
    try {
      if (activeUserId) localStorage.setItem(SESSION_KEY, activeUserId);
      else localStorage.removeItem(SESSION_KEY);
    } catch (_) { /* ignore */ }
  }

  function resetUiState() {
    chartGeom = null;
    chartHover = -1;
    editingId = null;
    formSide = 'long';
    const now = new Date();
    state.ui.view = 'dashboard';
    state.ui.calMonth = startOfMonth(now);
    state.ui.selectedDate = dateKey(now);
    state.ui.filters = { search: '', month: 'all', side: 'all', result: 'all' };
  }

  function saveState() {
    const user = currentAccount();
    if (!user) return;
    try {
      localStorage.setItem(accountStorageKey(user.id), JSON.stringify({
        version: 3,
        savedAt: new Date().toISOString(),
        settings: state.settings,
        trades: state.trades,
        news: state.news,
        funded: state.funded
      }));
    } catch (err) {
      console.warn('TradeLog: save failed', err);
      toast('Could not save — browser storage may be full.', 'error');
    }
    window.dispatchEvent(new CustomEvent('tradelog:changed'));
  }

  function loadUserJournal() {
    const user = currentAccount();
    state.trades = [];
    state.news = [];
    state.funded = [];
    state.settings = defaultSettings();
    if (!user) return;
    state.settings.name = user.name;
    try {
      const raw = localStorage.getItem(accountStorageKey(user.id));
      if (!raw) return;
      const data = JSON.parse(raw);
      if (data && data.settings) state.settings = sanitizeSettings(data.settings);
      if (data && Array.isArray(data.trades)) {
        state.trades = data.trades.map(sanitizeTrade).filter(Boolean);
      }
      if (data && Array.isArray(data.news)) {
        state.news = data.news.map(sanitizeNews).filter(Boolean);
      }
      if (data && Array.isArray(data.funded)) {
        state.funded = data.funded.map(sanitizeFundedAccount).filter(Boolean);
      }
      if (!state.settings.name) state.settings.name = user.name;
      unlinkMissingFundedTrades();
    } catch (err) {
      console.warn('TradeLog: could not load saved data', err);
    }
  }

  function unlinkMissingFundedTrades() {
    const ids = new Set(state.funded.map(acc => acc.id));
    state.trades.forEach(t => {
      if (t.fundedId && !ids.has(t.fundedId)) t.fundedId = '';
    });
  }

  function claimLegacyJournal(user) {
    if (!user) return 0;
    try {
      if (localStorage.getItem(LEGACY_CLAIMED_KEY)) return 0;
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return 0;
      const data = JSON.parse(raw);
      const trades = Array.isArray(data && data.trades) ? data.trades.map(sanitizeTrade).filter(Boolean) : [];
      const news = Array.isArray(data && data.news) ? data.news.map(sanitizeNews).filter(Boolean) : [];
      const settings = sanitizeSettings(data && data.settings);
      if (!trades.length) return 0;
      if (!settings.name) settings.name = user.name;
      localStorage.setItem(accountStorageKey(user.id), JSON.stringify({
        version: 3,
        savedAt: new Date().toISOString(),
        settings,
        trades,
        news,
        funded: []
      }));
      localStorage.setItem(LEGACY_CLAIMED_KEY, user.id);
      return trades.length;
    } catch (err) {
      console.warn('TradeLog: legacy migration failed', err);
      return 0;
    }
  }

  /* ============================== auth ============================== */
  function authError(sel, message = '') {
    const el = $(sel);
    if (!el) return;
    el.textContent = message;
    el.hidden = !message;
  }

  function setAuthMode(mode) {
    authMode = mode === 'signup' ? 'signup' : 'login';
    const isSignup = authMode === 'signup';
    $$('[data-auth-tab]').forEach(tab => {
      const active = tab.dataset.authTab === authMode;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    $('#loginForm').hidden = isSignup;
    $('#signupForm').hidden = !isSignup;
    authError('#loginError');
    authError('#signupError');
  }

  function setAuthBusy(button, busy, idleText) {
    if (!button) return;
    button.disabled = busy;
    if (busy) {
      button.dataset.idleText = button.dataset.idleText || button.textContent;
      button.textContent = 'Please wait…';
    } else {
      button.textContent = button.dataset.idleText || idleText;
      delete button.dataset.idleText;
    }
  }

  function showAuth(mode = 'login') {
    $('#tradeModal').hidden = true;
    $('#confirmModal').hidden = true;
    document.body.classList.remove('modal-open');
    editingId = null;
    $('#appRoot').hidden = true;
    $('#authScreen').hidden = false;
    $('#loginPass').value = '';
    $('#suPassword').value = '';
    $('#suConfirm').value = '';
    setAuthMode(mode);
    document.title = 'TradeLog — Log in';
    setTimeout(() => {
      const field = mode === 'signup' ? $('#suName') : $('#loginUser');
      if (field) field.focus({ preventScroll: true });
    }, 80);
  }

  function showApp() {
    $('#authScreen').hidden = true;
    $('#appRoot').hidden = false;
    document.title = 'TradeLog — Trading Journal';
    const initial = location.hash.replace(/^#/, '');
    const view = VIEWS.includes(initial) ? initial : 'dashboard';
    switchView(view, false);
  }

  function resetAppHash() {
    try { history.replaceState(null, '', '#dashboard'); }
    catch (_) { /* ignore */ }
  }

  async function verifyPassword(user, password) {
    const result = await hashPassword(password, user.salt, user.algo);
    return result.hash === user.hash;
  }

  async function submitLogin(e) {
    e.preventDefault();
    authError('#loginError');
    const username = normalizeUsername($('#loginUser').value);
    const password = $('#loginPass').value;
    if (!username || !password) {
      authError('#loginError', 'Please enter your username and password.');
      return;
    }
    const user = accounts.users.find(item => item.username === username);
    if (!user) {
      authError('#loginError', 'No local account matches that username on this browser.');
      return;
    }

    const button = $('#loginBtn');
    setAuthBusy(button, true);
    try {
      const ok = await verifyPassword(user, password);
      if (!ok) {
        authError('#loginError', 'That password is not correct.');
        return;
      }
      setActiveUser(user.id);
      loadUserJournal();
      resetUiState();
      applyTheme(state.settings.theme);
      resetAppHash();
      showApp();
      toast(`Welcome back, ${state.settings.name || user.name}`);
    } catch (err) {
      console.warn('TradeLog: login failed', err);
      authError('#loginError', 'Could not log in. Please try again.');
    } finally {
      setAuthBusy(button, false, 'Log in to my journal');
    }
  }

  async function submitSignup(e) {
    e.preventDefault();
    authError('#signupError');
    const name = $('#suName').value.trim().slice(0, 40);
    const username = normalizeUsername($('#suUsername').value);
    const password = $('#suPassword').value;
    const confirm = $('#suConfirm').value;

    if (!isValidUsername(username)) {
      authError('#signupError', 'Username must be 3–20 characters: letters, numbers or underscore.');
      $('#suUsername').focus();
      return;
    }
    if (accounts.users.some(user => user.username === username)) {
      authError('#signupError', 'That username is already used on this browser.');
      $('#suUsername').focus();
      return;
    }
    if (password.length < 6) {
      authError('#signupError', 'Use a password with at least 6 characters.');
      $('#suPassword').focus();
      return;
    }
    if (password !== confirm) {
      authError('#signupError', 'The two passwords do not match.');
      $('#suConfirm').focus();
      return;
    }

    const button = $('#signupBtn');
    setAuthBusy(button, true);
    try {
      const salt = randomSalt();
      const { hash, algo } = await hashPassword(password, salt);
      const user = {
        id: 'u_' + uid().slice(2),
        username,
        name: name || username,
        salt,
        hash,
        algo,
        createdAt: new Date().toISOString()
      };
      accounts.users.push(user);
      saveAccounts();
      setActiveUser(user.id);
      const claimed = claimLegacyJournal(user);
      loadUserJournal();
      resetUiState();
      applyTheme(state.settings.theme);
      $('#loginUser').value = username;
      $('#signupForm').reset();
      resetAppHash();
      showApp();
      toast(claimed
        ? `Account created · ${claimed} old trade${claimed === 1 ? '' : 's'} moved in`
        : `Account created. Welcome, ${user.name}!`);
    } catch (err) {
      console.warn('TradeLog: signup failed', err);
      authError('#signupError', 'Could not create the account in this browser.');
    } finally {
      setAuthBusy(button, false, 'Create my local account');
    }
  }

  function logout() {
    const user = currentAccount();
    if (user) $('#loginUser').value = user.username;
    setActiveUser(null);
    state.trades = [];
    state.news = [];
    state.funded = [];
    state.settings = defaultSettings();
    editingId = null;
    activeFundedId = null;
    editingFundedId = null;
    showAuth('login');
    toast('Logged out of this browser');
  }

  function deleteAccount() {
    const user = currentAccount();
    if (!user) return;
    askConfirm({
      title: 'Delete this local account?',
      text: `This removes @${user.username}, the password hash, all ${state.trades.length} trade${state.trades.length === 1 ? '' : 's'}, ${state.news.length} note${state.news.length === 1 ? '' : 's'} and ${state.funded.length} funded account${state.funded.length === 1 ? '' : 's'} from this browser. Export a JSON backup first if you need the data.`,
      confirmLabel: 'Delete account',
      danger: true,
      onConfirm: () => {
        try { localStorage.removeItem(accountStorageKey(user.id)); } catch (_) { /* ignore */ }
        if (window.TradeChart) window.TradeChart.clearAccount(user.id);
        accounts.users = accounts.users.filter(item => item.id !== user.id);
        saveAccounts();
        setActiveUser(null);
        state.trades = [];
        state.news = [];
        state.funded = [];
        state.settings = defaultSettings();
        activeFundedId = null;
        editingFundedId = null;
        $('#loginUser').value = '';
        showAuth(accounts.users.length ? 'login' : 'signup');
        toast('Account deleted from this browser');
      }
    });
  }

  async function changePassword(e) {
    e.preventDefault();
    const user = currentAccount();
    if (!user) return;
    const current = $('#pwCurrent').value;
    const next = $('#pwNew').value;
    if (!current) {
      toast('Enter your current password first.', 'error');
      $('#pwCurrent').focus();
      return;
    }
    if (next.length < 6) {
      toast('New password needs at least 6 characters.', 'error');
      $('#pwNew').focus();
      return;
    }
    const button = $('#passwordForm button[type="submit"]');
    setAuthBusy(button, true);
    try {
      if (!(await verifyPassword(user, current))) {
        toast('Current password is not correct.', 'error');
        return;
      }
      const salt = randomSalt();
      const { hash, algo } = await hashPassword(next, salt);
      user.salt = salt;
      user.hash = hash;
      user.algo = algo;
      saveAccounts();
      $('#passwordForm').reset();
      toast('Password updated');
    } catch (err) {
      console.warn('TradeLog: password update failed', err);
      toast('Could not update the password.', 'error');
    } finally {
      setAuthBusy(button, false, 'Update password');
    }
  }


  function sanitizeTrade(t) {
    if (!t || typeof t !== 'object') return null;
    const date = String(t.date || '');
    if (!isValidKey(date)) return null;
    const symbol = String(t.symbol || '').trim().toUpperCase().slice(0, 20);
    if (!symbol) return null;
    const side = t.side === 'short' ? 'short' : 'long';
    const qty = Number(t.qty);
    const entry = Number(t.entry);
    const exit = Number(t.exit);
    const fees = Math.max(0, Number(t.fees) || 0);
    if (![qty, entry, exit].every(Number.isFinite) || qty <= 0 || entry <= 0 || exit <= 0) return null;

    let stop = Number(t.stop);
    if (!Number.isFinite(stop) || stop <= 0) stop = 0;
    if (stop && ((side === 'long' && stop >= entry) || (side === 'short' && stop <= entry))) stop = 0;
    let target = Number(t.target);
    if (!Number.isFinite(target) || target <= 0) target = 0;
    if (target && ((side === 'long' && target <= entry) || (side === 'short' && target >= entry))) target = 0;

    const now = new Date().toISOString();
    return {
      id: typeof t.id === 'string' && /^[\w-]{3,40}$/.test(t.id) ? t.id : uid(),
      date,
      symbol,
      side,
      qty,
      entry,
      exit,
      fees: round2(fees),
      stop: stop ? round2(stop) : 0,
      target: target ? round2(target) : 0,
      followedPlan: typeof t.followedPlan === 'boolean' ? t.followedPlan : null,
      noRevenge: typeof t.noRevenge === 'boolean' ? t.noRevenge : null,
      fundedId: typeof t.fundedId === 'string' && /^[\w-]{3,40}$/.test(t.fundedId) ? t.fundedId : '',
      setup: String(t.setup || '').slice(0, 40),
      news: String(t.news || '').slice(0, 400),
      notes: String(t.notes || '').slice(0, 600),
      createdAt: typeof t.createdAt === 'string' ? t.createdAt : now,
      updatedAt: typeof t.updatedAt === 'string' ? t.updatedAt : now
    };
  }

  function sanitizeNews(item) {
    if (!item || typeof item !== 'object') return null;
    const date = String(item.date || '');
    if (!isValidKey(date)) return null;
    const title = String(item.title || '').trim().slice(0, 120);
    if (!title) return null;
    const impact = ['positive', 'negative', 'neutral', 'watch'].includes(item.impact) ? item.impact : 'neutral';
    const link = String(item.link || '').trim().slice(0, 300);
    return {
      id: typeof item.id === 'string' && /^[\w-]{3,40}$/.test(item.id) ? item.id : 'n_' + uid().slice(2),
      date,
      title,
      impact,
      source: String(item.source || '').trim().slice(0, 80),
      link: /^https?:\/\//i.test(link) ? link : '',
      details: String(item.details || '').trim().slice(0, 1000),
      createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString()
    };
  }

  function sanitizeFundedEntry(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const date = String(raw.date || '');
    if (!isValidKey(date)) return null;
    const title = String(raw.title || '').trim().slice(0, 100);
    const body = String(raw.body || '').trim().slice(0, 2000);
    if (!title && !body) return null;
    const tag = Object.prototype.hasOwnProperty.call(FUNDED_TAGS, raw.tag) ? raw.tag : 'update';
    return {
      id: typeof raw.id === 'string' && /^[\w-]{3,40}$/.test(raw.id) ? raw.id : 'fe_' + uid().slice(2),
      date,
      tag,
      title,
      body,
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString()
    };
  }

  function sanitizeFundedAccount(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const firm = String(raw.firm || '').trim().slice(0, 40);
    const size = Number(raw.size);
    if (!firm || !Number.isFinite(size) || size <= 0 || size > 1e12) return null;
    const phase = Object.prototype.hasOwnProperty.call(FUNDED_PHASES, raw.phase) ? raw.phase : 'challenge';
    const startDate = isValidKey(String(raw.startDate || '')) ? String(raw.startDate) : todayKey();
    const readPct = (value, fallback, min = 0, max = 1000) => {
      const n = Number(value);
      return Number.isFinite(n) && n >= min && n <= max ? round2(n) : fallback;
    };
    const readSplit = Number(raw.profitSplitPct);
    const now = new Date().toISOString();
    return {
      id: typeof raw.id === 'string' && /^[\w-]{3,40}$/.test(raw.id) ? raw.id : 'fa_' + uid().slice(2),
      firm,
      label: String(raw.label || '').trim().slice(0, 60),
      size: round2(size),
      phase,
      startDate,
      profitTargetPct: readPct(raw.profitTargetPct, 10),
      maxDailyLossPct: readPct(raw.maxDailyLossPct, 5, 0.1, 100),
      maxOverallLossPct: readPct(raw.maxOverallLossPct, 10, 0.1, 100),
      profitSplitPct: Number.isFinite(readSplit) && readSplit >= 0 && readSplit <= 100 ? round2(readSplit) : 80,
      trailing: raw.trailing === true,
      notes: String(raw.notes || '').slice(0, 2000),
      entries: Array.isArray(raw.entries)
        ? raw.entries.map(sanitizeFundedEntry).filter(Boolean).slice(0, 500)
        : [],
      createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : now,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : now
    };
  }

  function sortedNews(dir = 'desc') {
    const mult = dir === 'asc' ? 1 : -1;
    return state.news.slice().sort((a, b) => {
      if (a.date !== b.date) return (a.date < b.date ? -1 : 1) * mult;
      if (a.createdAt !== b.createdAt) return (a.createdAt < b.createdAt ? -1 : 1) * mult;
      return 0;
    });
  }

  function impactMeta(impact) {
    switch (impact) {
      case 'positive': return { label: 'Positive', tone: 'pos' };
      case 'negative': return { label: 'Negative', tone: 'neg' };
      case 'watch': return { label: 'Watch', tone: 'watch' };
      default: return { label: 'Neutral', tone: 'neutral' };
    }
  }

  /* ============================== trade math ============================== */
  function tradePnl(t) {
    const gross = (t.side === 'long' ? t.exit - t.entry : t.entry - t.exit) * t.qty;
    return round2(gross - (Number(t.fees) || 0));
  }

  function sortedTrades(dir = 'desc') {
    const mult = dir === 'asc' ? 1 : -1;
    return state.trades.slice().sort((a, b) => {
      if (a.date !== b.date) return (a.date < b.date ? -1 : 1) * mult;
      if (a.createdAt !== b.createdAt) return (a.createdAt < b.createdAt ? -1 : 1) * mult;
      return 0;
    });
  }

  function computeStats(trades) {
    let net = 0;
    let wins = 0;
    let losses = 0;
    let grossWin = 0;
    let grossLoss = 0;
    for (const t of trades) {
      const p = tradePnl(t);
      net += p;
      if (p > 0) { wins++; grossWin += p; }
      else if (p < 0) { losses++; grossLoss += -p; }
    }
    const count = trades.length;
    return {
      count,
      net: round2(net),
      wins,
      losses,
      winRate: count ? (wins / count) * 100 : 0,
      grossWin: round2(grossWin),
      grossLoss: round2(grossLoss),
      profitFactor: grossLoss > 0 ? grossWin / grossLoss : (grossWin > 0 ? Infinity : 0),
      avgWin: wins ? round2(grossWin / wins) : 0,
      avgLoss: losses ? round2(-grossLoss / losses) : 0
    };
  }

  function aggregateByDay(trades) {
    const map = new Map();
    for (const t of trades) {
      const p = tradePnl(t);
      const cur = map.get(t.date) || { date: t.date, pnl: 0, count: 0, wins: 0, losses: 0 };
      cur.pnl += p;
      cur.count++;
      if (p > 0) cur.wins++;
      else if (p < 0) cur.losses++;
      map.set(t.date, cur);
    }
    return map;
  }

  function tradeRisk(t) {
    const stop = Number(t.stop) || 0;
    const target = Number(t.target) || 0;
    const riskPerUnit = stop > 0 ? Math.abs(t.entry - stop) : 0;
    const rewardPerUnit = target > 0 ? Math.abs(target - t.entry) : 0;
    const riskAmount = round2(riskPerUnit * t.qty);
    return {
      riskPerUnit,
      riskAmount,
      plannedR: riskPerUnit > 0 && rewardPerUnit > 0 ? rewardPerUnit / riskPerUnit : null
    };
  }

  function riskContext() {
    const capital = Math.max(0, Number(state.settings.capital) || 0);
    let equity = capital;
    let peak = capital;
    let maxDrawdown = 0;
    let maxDrawdownPct = null;
    const map = new Map();
    const rows = [];
    for (const t of sortedTrades('asc')) {
      const p = tradePnl(t);
      const risk = tradeRisk(t);
      const riskPct = risk.riskAmount > 0 && equity > 0 ? (risk.riskAmount / equity) * 100 : null;
      const r = risk.riskAmount > 0 ? p / risk.riskAmount : null;
      const row = {
        trade: t,
        pnl: p,
        equityBefore: round2(equity),
        riskAmount: risk.riskAmount,
        riskPct,
        r,
        plannedR: risk.plannedR
      };
      map.set(t.id, row);
      rows.push(row);
      equity += p;
      peak = Math.max(peak, equity);
      const dd = peak - equity;
      if (dd > maxDrawdown) {
        maxDrawdown = dd;
        maxDrawdownPct = peak > 0 ? (dd / peak) * 100 : null;
      }
    }
    return {
      map,
      rows,
      startCapital: capital,
      endEquity: round2(equity),
      maxDrawdown: round2(maxDrawdown),
      maxDrawdownPct
    };
  }

  function fundedAccountById(id) {
    return state.funded.find(acc => acc.id === id) || null;
  }

  function fundedContext(account) {
    let equity = account.size;
    let peak = account.size;
    let todayPnl = 0;
    let linked = 0;
    let wins = 0;
    let losses = 0;
    const today = todayKey();

    for (const t of sortedTrades('asc')) {
      if (t.fundedId !== account.id) continue;
      const p = tradePnl(t);
      linked++;
      if (p > 0.004) wins++;
      else if (p < -0.004) losses++;
      equity += p;
      if (equity > peak) peak = equity;
      if (t.date === today) todayPnl += p;
    }

    equity = round2(equity);
    peak = round2(peak);
    const net = round2(equity - account.size);
    const targetAmount = round2(account.size * (account.profitTargetPct / 100));
    const targetProgress = targetAmount > 0 ? clamp((net / targetAmount) * 100, 0, 100) : null;
    const targetRemaining = Math.max(0, round2(targetAmount - net));
    const targetReached = targetAmount > 0 && net >= targetAmount - 0.004;

    const dailyLimit = round2(account.size * (account.maxDailyLossPct / 100));
    const dailyUsed = round2(Math.max(0, -todayPnl));
    const dailyBuffer = Math.max(0, round2(dailyLimit - dailyUsed));

    const overallLimit = round2(account.size * (account.maxOverallLossPct / 100));
    const overallBase = account.trailing ? peak : account.size;
    const overallUsed = round2(Math.max(0, overallBase - equity));
    const overallBuffer = Math.max(0, round2(overallLimit - overallUsed));

    const breached = (dailyLimit > 0 && dailyUsed > dailyLimit + 0.004)
      || (overallLimit > 0 && overallUsed > overallLimit + 0.004);
    const atRisk = !breached && (
      (dailyLimit > 0 && dailyBuffer <= dailyLimit * 0.25)
      || (overallLimit > 0 && overallBuffer <= overallLimit * 0.25)
    );
    const payout = round2(Math.max(0, net) * (account.profitSplitPct / 100));

    let statusLabel = 'Active';
    let statusTone = 'neutral';
    if (breached) {
      statusLabel = 'Breached';
      statusTone = 'neg';
    } else if (account.phase === 'closed') {
      statusLabel = 'Closed';
    } else if (targetReached) {
      statusLabel = 'Target hit';
      statusTone = 'pos';
    } else if (atRisk) {
      statusLabel = 'At risk';
      statusTone = 'warn';
    }

    return {
      equity,
      peak,
      net,
      linked,
      wins,
      losses,
      todayPnl: round2(todayPnl),
      targetAmount,
      targetProgress,
      targetRemaining,
      targetReached,
      dailyLimit,
      dailyUsed,
      dailyBuffer,
      overallLimit,
      overallBase,
      overallUsed,
      overallBuffer,
      breached,
      atRisk,
      payout,
      statusLabel,
      statusTone
    };
  }

  function fundedPhaseMeta(phase) {
    return FUNDED_PHASES[phase] || FUNDED_PHASES.challenge;
  }

  function fundedInitials(account) {
    const labelWords = String(account.label || '')
      .trim()
      .split(/\s+/)
      .filter(word => /^[A-Za-z]/.test(word));
    if (labelWords.length >= 2) {
      return (labelWords[0][0] + labelWords[1][0]).toUpperCase();
    }
    const firm = String(account.firm || 'F').replace(/[^A-Za-z0-9]/g, '');
    return firm.slice(0, 2).toUpperCase() || 'F';
  }

  function fundedUsageTone(used, limit) {
    if (!(limit > 0)) return 'none';
    const ratio = used / limit;
    if (ratio >= 0.8) return 'bad';
    if (ratio >= 0.5) return 'warn';
    return '';
  }

  function fmtEntryDate(key) {
    return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(parseKey(key));
  }

  function fundedMeter(label, used, limit, bufferText, note) {
    const pct = limit > 0 ? clamp((used / limit) * 100, 0, 100) : 0;
    return `<div class="funded-rule">
      <div class="meter-head"><span>${esc(label)}</span><strong>${money(used)} / ${money(limit)}</strong></div>
      <div class="meter-track"><div class="meter-fill ${fundedUsageTone(used, limit)}" style="width:${pct}%"></div></div>
      <p class="meter-note">${esc(bufferText)}${note ? ` · ${esc(note)}` : ''}</p>
    </div>`;
  }

  function pctLabel(value, digits = 0) {
    if (value === null || value === undefined || !Number.isFinite(value)) return '—';
    return `${value.toFixed(digits)}%`;
  }

  function rLabel(value, opts = {}) {
    const { sign = true, digits = 2 } = opts;
    if (value === null || value === undefined || !Number.isFinite(value)) return '—';
    const prefix = value > 0.0001 && sign ? '+' : '';
    return `${prefix}${value.toFixed(digits)}R`;
  }

  function average(total, count) {
    return count > 0 ? total / count : null;
  }

  function computeEdge() {
    const context = riskContext();
    const stats = computeStats(state.trades);
    const count = stats.count;
    const capital = context.startCapital;
    const limitRiskNow = Math.max(0, context.endEquity) * (state.settings.maxRiskPct / 100);
    const limitDaily = capital * (state.settings.maxDailyLossPct / 100);
    const days = Array.from(aggregateByDay(state.trades).values()).map(d => ({ ...d, pnl: round2(d.pnl) }));

    let withStop = 0;
    let riskKnown = 0;
    let overRisk = 0;
    let sumRiskPct = 0;
    let maxRiskPct = null;
    let maxRiskTrade = null;
    let sumR = 0;
    let rCount = 0;
    let planChecked = 0;
    let planFollowed = 0;
    let planPnlFollowed = 0;
    let planPnlMissed = 0;
    let planMissed = 0;
    let revChecked = 0;
    let revFree = 0;
    let revPnlFree = 0;
    let revPnlBad = 0;
    let revBad = 0;
    const rBuckets = [
      { label: '< −2R', min: -Infinity, max: -2, count: 0, tone: 'neg' },
      { label: '−2 to −1R', min: -2, max: -1, count: 0, tone: 'neg' },
      { label: '−1 to 0R', min: -1, max: 0, count: 0, tone: 'neg' },
      { label: '0 to +1R', min: 0, max: 1, count: 0, tone: 'pos' },
      { label: '+1 to +2R', min: 1, max: 2, count: 0, tone: 'pos' },
      { label: '> +2R', min: 2, max: Infinity, count: 0, tone: 'pos' }
    ];

    for (const t of state.trades) {
      const p = tradePnl(t);
      const row = context.map.get(t.id);
      if (t.stop > 0) withStop++;
      if (row && row.riskPct !== null) {
        riskKnown++;
        sumRiskPct += row.riskPct;
        if (maxRiskPct === null || row.riskPct > maxRiskPct) {
          maxRiskPct = row.riskPct;
          maxRiskTrade = t;
        }
        if (row.riskPct > state.settings.maxRiskPct + 0.0001) overRisk++;
      }
      if (row && row.r !== null) {
        sumR += row.r;
        rCount++;
        const bucket = rBuckets.find(b => row.r >= b.min && row.r < b.max) || rBuckets[rBuckets.length - 1];
        bucket.count++;
      }
      if (typeof t.followedPlan === 'boolean') {
        planChecked++;
        if (t.followedPlan) {
          planFollowed++;
          planPnlFollowed += p;
        } else {
          planMissed++;
          planPnlMissed += p;
        }
      }
      if (typeof t.noRevenge === 'boolean') {
        revChecked++;
        if (t.noRevenge) {
          revFree++;
          revPnlFree += p;
        } else {
          revBad++;
          revPnlBad += p;
        }
      }
    }

    const overTradingDays = days.filter(d => d.count > state.settings.maxTradesPerDay);
    const normalDays = days.filter(d => d.count <= state.settings.maxTradesPerDay);
    const lossLimitDays = days.filter(d => d.pnl < -limitDaily && limitDaily > 0);
    const stopCoverage = count ? (withStop / count) * 100 : 0;
    const riskInLimitRate = riskKnown ? ((riskKnown - overRisk) / riskKnown) * 100 : null;
    const planRate = planChecked ? (planFollowed / planChecked) * 100 : null;
    const revengeFreeRate = revChecked ? (revFree / revChecked) * 100 : null;
    const available = [stopCoverage, riskInLimitRate, planRate, revengeFreeRate].filter(v => v !== null);
    const discipline = available.length ? available.reduce((sum, v) => sum + v, 0) / available.length : null;

    const setupMap = new Map();
    for (const t of state.trades) {
      const key = (t.setup || '').trim() || 'Untagged';
      const cur = setupMap.get(key) || { name: key, count: 0, net: 0, wins: 0 };
      const p = tradePnl(t);
      cur.count++;
      cur.net += p;
      if (p > 0) cur.wins++;
      setupMap.set(key, cur);
    }
    const setups = Array.from(setupMap.values())
      .filter(s => s.count >= 2)
      .map(s => ({
        ...s,
        net: round2(s.net),
        avg: round2(s.net / s.count),
        winRate: (s.wins / s.count) * 100
      }))
      .sort((a, b) => b.avg - a.avg);

    return {
      count,
      stats,
      context,
      capital,
      limitRiskNow,
      limitDaily,
      days,
      withStop,
      withoutStop: count - withStop,
      stopCoverage,
      riskKnown,
      overRisk,
      sumRiskPct,
      avgRiskPct: average(sumRiskPct, riskKnown),
      maxRiskPct,
      maxRiskTrade,
      avgR: average(sumR, rCount),
      rCount,
      rBuckets,
      planChecked,
      planFollowed,
      planMissed,
      planRate,
      planAvgFollowed: average(planPnlFollowed, planFollowed),
      planAvgMissed: average(planPnlMissed, planMissed),
      revChecked,
      revFree,
      revBad,
      revengeFreeRate,
      revAvgFree: average(revPnlFree, revFree),
      revAvgBad: average(revPnlBad, revBad),
      overTradingDays,
      normalDays,
      lossLimitDays,
      avgOverTrading: overTradingDays.length ? average(overTradingDays.reduce((sum, d) => sum + d.pnl, 0), overTradingDays.length) : null,
      avgNormalDay: normalDays.length ? average(normalDays.reduce((sum, d) => sum + d.pnl, 0), normalDays.length) : null,
      discipline,
      riskInLimitRate,
      setups,
      payoff: stats.avgLoss < 0 ? stats.avgWin / Math.abs(stats.avgLoss) : null,
      expectancy: count ? stats.net / count : 0
    };
  }

  function computeSkills(edge) {
    if (!edge || !edge.count) {
      return [
        { key: 'consistency', label: 'Consistency', value: 0 },
        { key: 'discipline', label: 'Discipline', value: 0 },
        { key: 'precision', label: 'Precision', value: 0 },
        { key: 'profitability', label: 'Profitability', value: 0 },
        { key: 'risk', label: 'Risk mgmt', value: 0 }
      ];
    }
    const tradeDays = edge.days.length;
    const greenDays = edge.days.filter(d => d.pnl > 0.004).length;
    const consistency = tradeDays ? (greenDays / tradeDays) * 100 : 0;
    const riskMgmt = edge.riskInLimitRate !== null ? edge.riskInLimitRate : edge.stopCoverage;
    const discipline = edge.discipline === null ? 0 : edge.discipline;
    const pf = edge.stats.profitFactor;
    const profitability = pf === Infinity ? 100 : clamp((pf / 2.5) * 100, 0, 100);
    const precision = clamp(edge.stats.winRate, 0, 100);
    return [
      { key: 'consistency', label: 'Consistency', value: clamp(consistency, 0, 100) },
      { key: 'discipline', label: 'Discipline', value: clamp(discipline, 0, 100) },
      { key: 'precision', label: 'Precision', value: precision },
      { key: 'profitability', label: 'Profitability', value: profitability },
      { key: 'risk', label: 'Risk mgmt', value: clamp(riskMgmt, 0, 100) }
    ];
  }

  function buildInsights(edge) {
    if (!edge.count) {
      return [{
        tone: 'info',
        title: 'Add your first trades',
        detail: 'Add a few closed trades with a stop-loss. The report will then show where your risk and discipline actually break.',
        fix: 'Use the demo button if you want to explore first.'
      }];
    }
    if (edge.count < 3) {
      return [{
        tone: 'info',
        title: 'Not enough trades yet',
        detail: `${edge.count} trade logged. Edge and discipline numbers become useful after 10–20 trades, but risk breaches already show up.`,
        fix: 'Journal every trade, especially the messy ones.'
      }];
    }

    const list = [];

    if (edge.withoutStop > 0) {
      list.push({
        tone: edge.stopCoverage < 70 ? 'bad' : 'warn',
        title: `${edge.withoutStop} of ${edge.count} trades have no stop-loss`,
        detail: `Stop coverage is ${pctLabel(edge.stopCoverage)}. Without a stop, the journal cannot calculate real risk or R-multiple, so risk control is invisible.`,
        fix: 'Rule: no stop level = no trade. Add the stop before entry, not after.'
      });
    } else if (edge.count > 0) {
      list.push({
        tone: 'good',
        title: 'Every trade has a stop-loss',
        detail: `${edge.withStop} of ${edge.count} trades recorded a stop. That makes every R-multiple and risk % measurable.`,
        fix: 'Keep this rule — it is your first line of defence.'
      });
    }

    if (edge.overRisk > 0) {
      const worst = edge.maxRiskTrade;
      list.push({
        tone: 'bad',
        title: `${edge.overRisk} trade${edge.overRisk === 1 ? '' : 's'} crossed your ${state.settings.maxRiskPct}% risk limit`,
        detail: worst
          ? `The largest was ${pctLabel(edge.maxRiskPct, 2)} on ${worst.symbol} (${fmtDateShort(worst.date)}). Your limit is ${pctLabel(state.settings.maxRiskPct, 2)} of equity before entry (about ${money(edge.limitRiskNow)} at current equity).`
          : `Your limit is ${pctLabel(state.settings.maxRiskPct)} of equity before entry.`,
        fix: `Position size = (equity × ${state.settings.maxRiskPct}%) ÷ stop distance. Cut quantity until risk is under the cap.`
      });
    }

    if (edge.lossLimitDays.length > 0) {
      const worst = edge.lossLimitDays.slice().sort((a, b) => a.pnl - b.pnl)[0];
      list.push({
        tone: 'warn',
        title: `${edge.lossLimitDays.length} day${edge.lossLimitDays.length === 1 ? '' : 's'} crossed your daily loss cap`,
        detail: `Cap is ${money(edge.limitDaily)}. The worst day lost ${money(worst.pnl, { sign: true })} on ${fmtDateShort(worst.date)}.`,
        fix: 'When the daily cap is hit, stop trading for the day. Protect the account, not the ego.'
      });
    }

    if (edge.overTradingDays.length > 0) {
      list.push({
        tone: 'warn',
        title: `${edge.overTradingDays.length} day${edge.overTradingDays.length === 1 ? '' : 's'} above ${state.settings.maxTradesPerDay} trades`,
        detail: `Overtrading days averaged ${money(edge.avgOverTrading, { sign: true })} per day vs ${money(edge.avgNormalDay, { sign: true })} on normal days.`,
        fix: 'Hard-stop after your planned trade count. Quality drops before quantity does.'
      });
    }

    if (edge.planRate !== null && edge.planRate < 80) {
      list.push({
        tone: 'bad',
        title: `Plan was not followed on ${edge.planMissed} checked trade${edge.planMissed === 1 ? '' : 's'}`,
        detail: `Plan adherence is ${pctLabel(edge.planRate)}. Trades where the plan was followed averaged ${money(edge.planAvgFollowed, { sign: true })}; the rest averaged ${money(edge.planAvgMissed, { sign: true })}.`,
        fix: 'Define entry, stop and target before the trade. If one is missing, skip the trade.'
      });
    } else if (edge.planRate !== null) {
      list.push({
        tone: 'good',
        title: `Plan followed on ${pctLabel(edge.planRate)} of checked trades`,
        detail: `Those trades averaged ${money(edge.planAvgFollowed, { sign: true })}. Discipline is turning into a measurable edge.`,
        fix: 'Keep the checklist honest; an unchecked box is more useful than a false tick.'
      });
    }

    if (edge.revengeFreeRate !== null && edge.revengeFreeRate < 80) {
      list.push({
        tone: 'bad',
        title: `${edge.revBad} trade${edge.revBad === 1 ? '' : 's'} flagged as revenge / FOMO`,
        detail: `Revenge-free rate is ${pctLabel(edge.revengeFreeRate)}. Those flagged trades averaged ${money(edge.revAvgBad, { sign: true })} vs ${money(edge.revAvgFree, { sign: true })} for calm entries.`,
        fix: 'After a loss or a missed move, wait 15 minutes. No immediate re-entry.'
      });
    }

    if (edge.rCount >= 3 && edge.avgR !== null) {
      if (edge.avgR < 0) {
        list.push({
          tone: 'bad',
          title: 'Your average R is negative',
          detail: `${edge.rCount} trades with a stop average ${rLabel(edge.avgR)}. The wins are not covering the losses on a risk-adjusted basis.`,
          fix: 'Cut the worst setup, keep risk at or below 1R, and let only A-grade setups reach full size.'
        });
      } else if (edge.avgR < 0.2) {
        list.push({
          tone: 'warn',
          title: 'Your edge is thin in R terms',
          detail: `${edge.rCount} trades with a stop average ${rLabel(edge.avgR)}. Compare this with your average risk and costs.`,
          fix: 'You need bigger winners or smaller losses. Review exits and stop placement first.'
        });
      }
    }

    if (edge.stats.profitFactor < 1.2 && edge.stats.grossLoss > 0) {
      list.push({
        tone: 'warn',
        title: `Profit factor is only ${edge.stats.profitFactor.toFixed(2)}`,
        detail: `Gross profit ${money(edge.stats.grossWin)} vs gross loss ${money(edge.stats.grossLoss)}. A small edge can disappear after costs and mistakes.`,
        fix: 'Do not add size until profit factor is consistently above 1.3–1.5.'
      });
    } else if (edge.stats.profitFactor >= 1.5) {
      const pfText = Number.isFinite(edge.stats.profitFactor) ? edge.stats.profitFactor.toFixed(2) : '∞';
      list.push({
        tone: 'good',
        title: `Profit factor is ${pfText}`,
        detail: `Gross profit ${money(edge.stats.grossWin)} vs gross loss ${money(edge.stats.grossLoss)}.`,
        fix: 'Protect this edge: copy the setup, not the outcome.'
      });
    }

    if (edge.setups.length) {
      const worst = edge.setups[edge.setups.length - 1];
      if (worst.avg < 0) {
        list.push({
          tone: 'bad',
          title: `“${worst.name}” is leaking money`,
          detail: `${worst.count} trades, ${pctLabel(worst.winRate)} win rate, ${money(worst.net, { sign: true })} total (${money(worst.avg, { sign: true })} per trade).`,
          fix: 'Paper-trade or drop this setup for the next 20 trades. Earn the right to size it.'
        });
      }
      const best = edge.setups[0];
      if (best.avg > 0 && best !== worst) {
        list.push({
          tone: 'good',
          title: `“${best.name}” is your strongest setup`,
          detail: `${best.count} trades, ${pctLabel(best.winRate)} win rate, ${money(best.net, { sign: true })} total (${money(best.avg, { sign: true })} per trade).`,
          fix: 'Give this setup your best execution and full planned size — not more than the risk cap.'
        });
      }
    }

    if (edge.context.maxDrawdown > 0 && edge.context.maxDrawdownPct !== null && edge.context.maxDrawdownPct > 10) {
      list.push({
        tone: 'warn',
        title: `Max drawdown is ${pctLabel(edge.context.maxDrawdownPct, 1)}`,
        detail: `Equity fell ${money(edge.context.maxDrawdown)} from its peak. Large drawdowns make discipline harder exactly when it matters.`,
        fix: 'Halve risk after two red days. Size back up only after a green week.'
      });
    }

    const priority = { bad: 0, warn: 1, info: 2, good: 3 };
    list.sort((a, b) => (priority[a.tone] ?? 9) - (priority[b.tone] ?? 9));
    return list.slice(0, 6);
  }

  /* ============================== view shell ============================== */
  function viewMeta(view) {
    const name = state.settings.name;
    switch (view) {
      case 'chart':
        return { title: 'Chart', sub: 'A journal-first chart: your trades as an X-ray, plus a replay lab.' };
      case 'calendar':
        return { title: 'Calendar', sub: 'Your daily profit and loss at a glance.' };
      case 'trades':
        return { title: 'Trades', sub: 'Every entry, filterable and editable.' };
      case 'funded':
        return { title: 'Funded accounts', sub: 'Prop-firm rules, target progress and your account journal.' };
      case 'edge':
        return { title: 'Edge report', sub: 'Your numbers, your leaks, and the next fix.' };
      case 'news':
        return { title: 'News & notes', sub: 'Market events, watchlist ideas and details behind your trades.' };
      case 'settings':
        return { title: 'Settings', sub: 'Account, risk rules, backups and your local data.' };
      default:
        return {
          title: 'Dashboard',
          sub: name ? `Welcome back, ${name}. Here's your performance at a glance.` : 'Your trading performance at a glance.'
        };
    }
  }

  function switchView(view, updateHash = true) {
    if (!currentAccount()) return;
    if (!VIEWS.includes(view)) view = 'dashboard';
    state.ui.view = view;
    $$('.view').forEach(el => { el.hidden = el.id !== 'view-' + view; });
    $$('.nav-item').forEach(btn => btn.classList.toggle('is-active', btn.dataset.view === view));
    if (updateHash && location.hash !== '#' + view) {
      try { history.replaceState(null, '', '#' + view); }
      catch (_) { location.hash = view; }
    }
    render();
    if (view === 'chart' && window.TradeChart) {
      requestAnimationFrame(() => window.TradeChart.onShow());
    }
  }

  function render() {
    if (!currentAccount()) return;
    renderTopbar();
    renderSidebar();
    renderDashboard();
    renderCalendar();
    renderTrades();
    renderFunded();
    renderEdge();
    renderNews();
    renderSettings();
    renderAccount();
    if (state.ui.view === 'dashboard') {
      requestAnimationFrame(() => {
        drawEquityChart();
        drawSkillsRadar();
      });
    }
  }

  function renderTopbar() {
    const meta = viewMeta(state.ui.view);
    $('#todayLabel').textContent = new Intl.DateTimeFormat('en-GB', {
      weekday: 'long', day: 'numeric', month: 'long'
    }).format(new Date());
    $('#viewTitle').textContent = meta.title;
    $('#viewSubtitle').textContent = meta.sub;
  }

  function renderSidebar() {
    const el = $('#sidebarSummary');
    const label = $('#sidebarLabel');
    if (!state.trades.length) {
      label.textContent = 'All time';
      el.textContent = 'No trades yet';
      return;
    }
    const stats = computeStats(state.trades);
    label.textContent = `All time · ${stats.count} trade${stats.count === 1 ? '' : 's'}`;
    el.innerHTML = `<span class="${pnlClass(stats.net)}">${money(stats.net, { sign: true })}</span>`;
  }

  /* ============================== dashboard ============================== */
  function kpiCard(label, value, sub, cls = '') {
    return `<div class="kpi">
      <p class="kpi-label">${label}</p>
      <p class="kpi-value ${cls}">${value}</p>
      <p class="kpi-sub">${sub}</p>
    </div>`;
  }

  function renderDashboard() {
    const stats = computeStats(state.trades);
    const hasTrades = stats.count > 0;
    const currentMonth = todayKey().slice(0, 7);
    const monthCount = state.trades.filter(t => t.date.startsWith(currentMonth)).length;
    const winRate = hasTrades ? `${stats.winRate.toFixed(stats.winRate % 1 === 0 ? 0 : 1)}%` : '—';
    const pf = !hasTrades ? '—' : stats.profitFactor === Infinity ? '∞' : stats.profitFactor.toFixed(2);
    const pfCls = !hasTrades ? 'flat' : stats.profitFactor >= 1 ? 'pos' : 'neg';
    const context = riskContext();
    const edge = hasTrades ? computeEdge() : null;

    const netEl = $('#heroNet');
    netEl.textContent = hasTrades ? money(stats.net, { sign: true }) : money(0);
    netEl.className = 'hero-number ' + (hasTrades ? pnlClass(stats.net) : 'flat');

    const badge = $('#heroBadge');
    const returnPct = state.settings.capital > 0 ? (stats.net / state.settings.capital) * 100 : null;
    if (!hasTrades) {
      badge.textContent = 'No trades';
      badge.className = 'pill neutral';
    } else if (stats.net > 0.004) {
      badge.textContent = returnPct === null ? 'In profit' : `+${returnPct.toFixed(1)}% return`;
      badge.className = 'pill pos';
    } else if (stats.net < -0.004) {
      badge.textContent = returnPct === null ? 'In drawdown' : `${returnPct.toFixed(1)}% return`;
      badge.className = 'pill neg';
    } else {
      badge.textContent = 'Flat';
      badge.className = 'pill neutral';
    }

    $('#heroSub').textContent = hasTrades
      ? `${stats.count} closed trade${stats.count === 1 ? '' : 's'} · ${monthCount} this month · ${stats.wins}W / ${stats.losses}L`
      : 'Log your first trade to build your edge.';

    const heroStats = [
      { label: 'Equity', value: money(context.endEquity), cls: '' },
      { label: 'Max DD', value: hasTrades ? money(-context.maxDrawdown, { sign: true }) : '—', cls: context.maxDrawdown > 0.004 ? 'neg' : '' },
      { label: 'Avg / trade', value: hasTrades ? money(stats.net / stats.count, { sign: true }) : '—', cls: hasTrades ? pnlClass(stats.net) : '' }
    ];
    $('#heroStats').innerHTML = heroStats.map(s => `<div class="hero-stat"><span>${s.label}</span><strong class="${s.cls}">${s.value}</strong></div>`).join('');

    $('#kpiGrid').innerHTML = [
      kpiCard('Win rate', winRate, hasTrades ? `${stats.wins} wins · ${stats.losses} losses` : 'No trades yet', hasTrades ? (stats.winRate >= 50 ? 'pos' : 'neg') : 'flat'),
      kpiCard('Profit factor', pf, 'Gross profit ÷ gross loss', pfCls),
      kpiCard('Expectancy / trade', hasTrades ? money(stats.net / stats.count, { sign: true }) : '—', 'Net P&L ÷ number of trades', hasTrades ? pnlClass(stats.net) : 'flat'),
      kpiCard('Avg win', stats.wins ? money(stats.avgWin) : '—', 'Per winning trade', stats.wins ? 'pos' : 'flat'),
      kpiCard('Avg loss', stats.losses ? money(stats.avgLoss, { sign: true }) : '—', 'Per losing trade', stats.losses ? 'neg' : 'flat'),
      kpiCard('Max drawdown', hasTrades ? money(-context.maxDrawdown, { sign: true }) : '—', 'Peak-to-trough dip', hasTrades && context.maxDrawdown > 0.004 ? 'neg' : 'flat')
    ].join('');

    renderDashEdge(hasTrades, edge);
    renderSkills(edge, hasTrades);
    renderTopSetups();
    renderChartChips();
    renderWeekdayChart();
    renderDashboardNews();
    renderRecentTrades();
    renderJournalDetails();
  }

  function renderSkills(edge, hasTrades) {
    const scores = computeSkills(hasTrades ? edge : null);
    const avg = scores.reduce((sum, s) => sum + s.value, 0) / scores.length;
    $('#skillsScore').textContent = hasTrades ? String(Math.round(avg)) : '—';
    $('#skillsScore').className = 'skills-big ' + (!hasTrades ? 'flat' : avg >= 65 ? 'pos' : avg >= 45 ? '' : 'neg');
    $('#skillsNote').textContent = !hasTrades
      ? 'Add trades to build your skill profile.'
      : avg >= 75
        ? 'Process is holding up. Protect it and keep the sample growing.'
        : avg >= 55
          ? 'The base is there. The weakest spoke is the cheapest fix.'
          : 'Fix the weakest skill first — sizing and rule-breaking cost the most.';
  }

  function renderTopSetups() {
    const wrap = $('#topSetups');
    if (!wrap) return;
    if (!state.trades.length) {
      wrap.innerHTML = '<div class="empty compact"><p class="muted small">Setups will appear here once you log trades.</p></div>';
      return;
    }
    const map = new Map();
    for (const t of state.trades) {
      const key = (t.setup || '').trim() || 'Untagged';
      map.set(key, (map.get(key) || 0) + 1);
    }
    const total = state.trades.length;
    const all = Array.from(map, ([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    const top = all.slice(0, 5);
    const rest = all.slice(5).reduce((sum, item) => sum + item.count, 0);
    if (rest > 0) top.push({ name: 'Others', count: rest });
    wrap.innerHTML = top.map((item, index) => {
      const pct = total ? (item.count / total) * 100 : 0;
      return `<div class="share-row">
        <span class="share-icon c${(index % 5) + 1}">${esc(item.name.slice(0, 1).toUpperCase())}</span>
        <div class="share-main">
          <div class="share-head"><span>${esc(item.name)}</span><strong>${pct.toFixed(pct >= 10 ? 0 : 1)}%</strong></div>
          <div class="share-track"><span class="share-fill" style="width:${Math.max(2, pct)}%"></span></div>
        </div>
      </div>`;
    }).join('');
  }

  function renderDashboardNews() {
    const wrap = $('#dashNews');
    if (!wrap) return;
    if (!state.news.length) {
      wrap.innerHTML = `<div class="empty compact">
        <p class="muted small">No news or notes yet. Add market context, watchlist ideas or a reminder.</p>
        <div class="empty-actions"><button class="btn ghost small" type="button" data-action="new-news">Add a note</button></div>
      </div>`;
      return;
    }
    wrap.innerHTML = sortedNews('desc').slice(0, 3).map(item => {
      const meta = impactMeta(item.impact);
      return `<button class="news-mini-row" type="button" data-goto="news">
        <span class="impact-dot ${meta.tone}"></span>
        <span class="news-mini-main"><strong>${esc(item.title)}</strong><span>${fmtDateShort(item.date)}${item.source ? ' · ' + esc(item.source) : ''}</span></span>
        <span class="news-tag ${meta.tone}">${meta.label}</span>
      </button>`;
    }).join('');
  }

  function renderJournalDetails() {
    const wrap = $('#dashTradeNotes');
    if (!wrap) return;
    const items = sortedTrades('desc').filter(t => t.news || t.notes).slice(0, 4);
    if (!items.length) {
      wrap.innerHTML = '<div class="empty compact"><p class="muted small">Open a trade and add news, context or a lesson. It will show up here.</p></div>';
      return;
    }
    wrap.innerHTML = items.map(t => {
      const p = tradePnl(t);
      return `<button class="review-item" type="button" data-edit="${t.id}">
        <span class="review-top">
          <span class="ticker">${esc(t.symbol)}</span>
          <span class="review-meta">${fmtDateShort(t.date)}${t.setup ? ' · ' + esc(t.setup) : ''}</span>
          <strong class="${pnlClass(p)}">${money(p, { sign: true })}</strong>
        </span>
        ${t.news ? `<span class="review-label">News / context</span><span class="review-text">${esc(t.news)}</span>` : ''}
        ${t.notes ? `<span class="review-label">Notes / lesson</span><span class="review-text">${esc(t.notes)}</span>` : ''}
      </button>`;
    }).join('');
  }

  function renderDashEdge(hasTrades, edge) {
    const wrap = $('#dashEdge');
    if (!wrap) return;
    if (!hasTrades) {
      wrap.hidden = true;
      wrap.innerHTML = '';
      return;
    }
    edge = edge || computeEdge();
    const leak = buildInsights(edge)[0];
    wrap.hidden = false;
    wrap.innerHTML = `
      <span class="edge-strip-icon"><svg class="icon" aria-hidden="true"><use href="#i-shield"/></svg></span>
      <span class="edge-strip-main">
        <span class="edge-strip-title">Risk &amp; discipline</span>
        <span class="edge-strip-sub">${leak ? esc(leak.title) : 'Open the edge report to see what needs work.'}</span>
      </span>
      <span class="edge-strip-stats">
        <span class="edge-strip-stat"><span>Discipline</span><strong>${edge.discipline === null ? '—' : Math.round(edge.discipline) + '/100'}</strong></span>
        <span class="edge-strip-stat"><span>Stop cover</span><strong>${pctLabel(edge.stopCoverage)}</strong></span>
        <span class="edge-strip-stat"><span>Risk breaches</span><strong class="${edge.overRisk ? 'neg' : 'pos'}">${edge.overRisk}</strong></span>
        <span class="edge-strip-stat"><span>Avg R</span><strong class="${edge.avgR === null ? 'flat' : pnlClass(edge.avgR)}">${rLabel(edge.avgR)}</strong></span>
      </span>
      <button class="btn ghost small" type="button" data-goto="edge">Edge report</button>`;
  }

  function renderChartChips() {
    const wrap = $('#chartChips');
    if (!state.trades.length) { wrap.innerHTML = ''; return; }
    const days = Array.from(aggregateByDay(state.trades).values()).map(d => ({ ...d, pnl: round2(d.pnl) }));
    let best = days[0];
    let worst = days[0];
    for (const d of days) {
      if (d.pnl > best.pnl) best = d;
      if (d.pnl < worst.pnl) worst = d;
    }
    wrap.innerHTML = `
      <span class="chip"><span class="dot pos"></span>Best <strong>${money(best.pnl, { sign: true })}</strong> · ${fmtDateShort(best.date)}</span>
      <span class="chip"><span class="dot neg"></span>Worst <strong>${money(worst.pnl, { sign: true })}</strong> · ${fmtDateShort(worst.date)}</span>`;
  }

  function renderRecentTrades() {
    const wrap = $('#recentTrades');
    const recent = sortedTrades('desc').slice(0, 6);
    if (!recent.length) {
      wrap.innerHTML = `<div class="empty compact">
        <div class="empty-icon"><svg class="icon" aria-hidden="true"><use href="#i-trend"/></svg></div>
        <h3>No trades yet</h3>
        <p>Log your first closed trade and your dashboard will come to life.</p>
        <div class="empty-actions">
          <button class="btn primary small" type="button" data-action="new">Add first trade</button>
          <button class="btn ghost small" type="button" data-action="demo">Load demo data</button>
        </div>
      </div>`;
      return;
    }
    wrap.innerHTML = `<div class="recent-list">${recent.map(t => {
      const p = tradePnl(t);
      const meta = `${t.side === 'long' ? 'Long' : 'Short'} · ${fmtDateShort(t.date)}${t.setup ? ' · ' + esc(t.setup) : ''}`;
      return `<button class="recent-row" type="button" data-edit="${t.id}">
        <span class="recent-left"><span class="ticker">${esc(t.symbol)}</span><span class="recent-meta">${meta}</span></span>
        <span class="recent-right"><strong class="${pnlClass(p)}">${money(p, { sign: true })}</strong><span class="recent-sub">Qty ${qtyFmt(t.qty)}</span></span>
      </button>`;
    }).join('')}</div>`;
  }

  function renderWeekdayChart() {
    const order = [1, 2, 3, 4, 5, 6, 0];
    const buckets = new Map(order.map(d => [d, { total: 0, count: 0 }]));
    for (const t of state.trades) {
      const b = buckets.get(parseKey(t.date).getDay());
      b.total += tradePnl(t);
      b.count++;
    }
    let maxAbs = 0;
    const rows = order.map(d => {
      const b = buckets.get(d);
      const avg = b.count ? b.total / b.count : null;
      if (avg !== null) maxAbs = Math.max(maxAbs, Math.abs(avg));
      return { day: d, avg, count: b.count };
    });
    if (maxAbs === 0) maxAbs = 1;

    $('#weekdayChart').innerHTML = rows.map(({ day, avg, count }) => {
      const label = DAYS_SHORT[day];
      const cls = avg === null ? 'flat' : pnlClass(avg);
      const height = avg === null ? 0 : Math.max(3, Math.min(50, (Math.abs(avg) / maxAbs) * 50));
      const bar = avg === null ? '' : `<span class="wd-bar ${avg >= 0 ? 'pos' : 'neg'}" style="height:${height}%"></span>`;
      const title = avg === null
        ? `No trades on ${label}`
        : `${label}: average ${money(avg, { sign: true })} from ${count} trade${count === 1 ? '' : 's'}`;
      return `<div class="wd-col" title="${esc(title)}">
        <div class="wd-track"><span class="wd-zero"></span>${bar}</div>
        <span class="wd-day">${label}</span>
        <span class="wd-amount ${cls}">${avg === null ? '—' : compactMoney(avg, { sign: true })}</span>
      </div>`;
    }).join('');
  }

  /* ============================== equity chart ============================== */
  function drawEquityChart() {
    const canvas = $('#equityChart');
    const wrap = $('#equityWrap');
    const empty = $('#chartEmpty');
    if (!canvas || !wrap) return;

    const trades = sortedTrades('asc');
    const hasData = trades.length > 0;
    empty.hidden = hasData;
    canvas.hidden = !hasData;
    if (!hasData) {
      chartGeom = null;
      chartHover = -1;
      hideChartTooltip();
      return;
    }

    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    if (w < 40 || h < 40) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const pad = { top: 18, right: 64, bottom: 28, left: 6 };
    const plotW = w - pad.left - pad.right;
    const plotH = h - pad.top - pad.bottom;

    const points = [{ value: 0, date: trades[0].date, symbol: null, pnl: 0, start: true }];
    let running = 0;
    for (const t of trades) {
      const p = tradePnl(t);
      running += p;
      points.push({ value: running, date: t.date, symbol: t.symbol, pnl: p, start: false });
    }

    let min = 0;
    let max = 0;
    for (const p of points) {
      min = Math.min(min, p.value);
      max = Math.max(max, p.value);
    }
    if (min === max) { min -= 1; max += 1; }
    const span = max - min;
    min -= span * 0.1;
    max += span * 0.1;

    const xs = points.map((_, i) => pad.left + (points.length === 1 ? plotW / 2 : (i / (points.length - 1)) * plotW));
    const ys = points.map(p => pad.top + ((max - p.value) / (max - min)) * plotH);
    chartGeom = { points, xs, ys, pad, plotW, plotH, w, h };

    ctx.font = '10.5px ui-sans-serif, -apple-system, "Segoe UI", sans-serif';
    ctx.textBaseline = 'middle';

    const gridCount = 4;
    for (let i = 0; i < gridCount; i++) {
      const value = min + ((max - min) * i) / (gridCount - 1);
      const y = pad.top + ((max - value) / (max - min)) * plotH;
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + plotW, y);
      ctx.strokeStyle = 'rgba(52, 56, 86, 0.09)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = 'rgba(116, 120, 142, 0.92)';
      ctx.textAlign = 'left';
      ctx.fillText(compactMoney(value), pad.left + plotW + 10, y);
    }

    if (min < 0 && max > 0) {
      const y0 = pad.top + ((max - 0) / (max - min)) * plotH;
      ctx.beginPath();
      ctx.moveTo(pad.left, y0);
      ctx.lineTo(pad.left + plotW, y0);
      ctx.strokeStyle = 'rgba(52, 56, 86, 0.22)';
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const color = accentColor();

    const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
    grad.addColorStop(0, rgba(color, 0.16));
    grad.addColorStop(1, rgba(color, 0));
    ctx.beginPath();
    ctx.moveTo(xs[0], ys[0]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(xs[i], ys[i]);
    ctx.lineTo(xs[xs.length - 1], pad.top + plotH);
    ctx.lineTo(xs[0], pad.top + plotH);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(xs[0], ys[0]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(xs[i], ys[i]);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.25;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.shadowColor = rgba(color, 0.22);
    ctx.shadowBlur = 10;
    ctx.stroke();
    ctx.restore();

    if (chartHover >= 0 && chartHover < points.length) {
      const hx = xs[chartHover];
      const hy = ys[chartHover];
      ctx.beginPath();
      ctx.moveTo(hx, pad.top);
      ctx.lineTo(hx, pad.top + plotH);
      ctx.strokeStyle = 'rgba(52, 56, 86, 0.16)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(hx, hy, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(hx, hy, 2.4, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    } else {
      const lx = xs[xs.length - 1];
      const ly = ys[ys.length - 1];
      ctx.beginPath();
      ctx.arc(lx, ly, 4, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(lx, ly, 1.7, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }

    ctx.fillStyle = 'rgba(116, 120, 142, 0.92)';
    ctx.font = '10px ui-sans-serif, -apple-system, "Segoe UI", sans-serif';
    const labelIndexes = [0, Math.floor((points.length - 1) / 2), points.length - 1];
    const seen = new Set();
    for (const idx of labelIndexes) {
      if (seen.has(idx)) continue;
      seen.add(idx);
      const p = points[idx];
      if (!p.date) continue;
      const label = fmtDateShort(p.date);
      if (idx === 0) { ctx.textAlign = 'left'; ctx.fillText(label, xs[idx], h - 10); }
      else if (idx === points.length - 1) { ctx.textAlign = 'right'; ctx.fillText(label, xs[idx], h - 10); }
      else { ctx.textAlign = 'center'; ctx.fillText(label, xs[idx], h - 10); }
    }
  }

  function drawSkillsRadar() {
    const canvas = $('#skillsRadar');
    if (!canvas) return;
    const wrap = canvas.parentElement;
    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    if (w < 80 || h < 80) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const edge = state.trades.length ? computeEdge() : null;
    const scores = computeSkills(edge);
    const cx = w / 2;
    const cy = h / 2 + 4;
    const radius = Math.max(34, Math.min(w, h) / 2 - 46);
    const count = scores.length;
    const angle = i => -Math.PI / 2 + (i * Math.PI * 2) / count;
    const point = (i, ratio) => ({
      x: cx + Math.cos(angle(i)) * radius * ratio,
      y: cy + Math.sin(angle(i)) * radius * ratio
    });

    for (let level = 1; level <= 4; level++) {
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const p = point(i, level / 4);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.closePath();
      ctx.strokeStyle = 'rgba(52, 56, 86, 0.13)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    for (let i = 0; i < count; i++) {
      const p = point(i, 1);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(p.x, p.y);
      ctx.strokeStyle = 'rgba(52, 56, 86, 0.1)';
      ctx.stroke();
    }

    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const p = point(i, clamp(scores[i].value, 0, 100) / 100);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.fillStyle = rgba(accentColor(), 0.16);
    ctx.fill();
    ctx.strokeStyle = accentColor();
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.stroke();

    for (let i = 0; i < count; i++) {
      const p = point(i, clamp(scores[i].value, 0, 100) / 100);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
      ctx.fillStyle = accentColor();
      ctx.fill();
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.3, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }

    ctx.font = '10.5px ui-sans-serif, -apple-system, "Segoe UI", sans-serif';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < count; i++) {
      const lx = cx + Math.cos(angle(i)) * (radius + 20);
      const ly = cy + Math.sin(angle(i)) * (radius + 20);
      const cos = Math.cos(angle(i));
      ctx.textAlign = Math.abs(cos) < 0.25 ? 'center' : cos > 0 ? 'left' : 'right';
      ctx.fillStyle = 'rgba(82, 86, 110, 0.95)';
      ctx.fillText(scores[i].label, lx, ly);
    }
  }

  function showChartTooltip(idx) {
    const tooltip = $('#chartTooltip');
    const g = chartGeom;
    if (!tooltip || !g || idx < 0 || idx >= g.points.length) return;
    const p = g.points[idx];
    if (p.start) {
      tooltip.innerHTML = `<div class="tt-title">Start</div><div class="tt-value">${money(0)}</div><div class="tt-sub">Before your first trade</div>`;
    } else {
      tooltip.innerHTML = `<div class="tt-title">${esc(p.symbol)} · ${fmtDateShort(p.date)}</div>
        <div class="tt-value ${pnlClass(p.pnl)}">${money(p.pnl, { sign: true })}</div>
        <div class="tt-sub">Equity ${money(p.value, { sign: true })}</div>`;
    }
    tooltip.classList.add('show');
    tooltip.style.left = '0px';
    tooltip.style.top = '0px';
    const tw = tooltip.offsetWidth;
    const th = tooltip.offsetHeight;
    const x = g.xs[idx];
    const y = g.ys[idx];
    const above = y > 86;
    const left = clamp(x, tw / 2 + 8, g.w - tw / 2 - 8);
    let top;
    if (above) {
      top = Math.max(y - 10, th + 6);
      tooltip.style.transform = 'translate(-50%, -100%)';
    } else {
      top = Math.min(y + 14, g.h - th - 6);
      tooltip.style.transform = 'translate(-50%, 0)';
    }
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  }

  function hideChartTooltip() {
    const tooltip = $('#chartTooltip');
    if (tooltip) tooltip.classList.remove('show');
  }

  function clearChartHover() {
    if (chartHover === -1) { hideChartTooltip(); return; }
    chartHover = -1;
    hideChartTooltip();
    drawEquityChart();
  }

  function onChartMove(e) {
    const canvas = $('#equityChart');
    const g = chartGeom;
    if (!canvas || !g) return;
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    if (mx < g.pad.left - 10 || mx > g.pad.left + g.plotW + 10) { clearChartHover(); return; }
    const t = clamp((mx - g.pad.left) / g.plotW, 0, 1);
    const idx = Math.round(t * (g.points.length - 1));
    if (idx !== chartHover) {
      chartHover = idx;
      drawEquityChart();
    }
    showChartTooltip(idx);
  }

  /* ============================== calendar ============================== */
  function renderCalendar() {
    const m = state.ui.calMonth;
    $('#calMonth').textContent = monthLabel(m);
    const ym = `${m.getFullYear()}-${pad2(m.getMonth() + 1)}`;
    const monthTrades = state.trades.filter(t => t.date.startsWith(ym + '-'));
    const stats = computeStats(monthTrades);
    const dayMap = aggregateByDay(monthTrades);

    let greenDays = 0;
    let redDays = 0;
    let maxAbs = 0;
    for (const d of dayMap.values()) {
      if (d.pnl > 0.004) greenDays++;
      else if (d.pnl < -0.004) redDays++;
      maxAbs = Math.max(maxAbs, Math.abs(d.pnl));
    }

    const winRate = stats.count ? `${stats.winRate.toFixed(stats.winRate % 1 === 0 ? 0 : 1)}%` : '—';
    $('#calStats').innerHTML = `
      <div class="cal-stat"><span>Net P&amp;L</span><strong class="${stats.count ? pnlClass(stats.net) : 'flat'}">${money(stats.net, { sign: true })}</strong></div>
      <div class="cal-stat"><span>Trades</span><strong>${stats.count}</strong></div>
      <div class="cal-stat"><span>Win rate</span><strong>${winRate}</strong></div>
      <div class="cal-stat"><span>Green / red days</span><strong><span class="pos">${greenDays}G</span> <span class="muted">·</span> <span class="neg">${redDays}R</span></strong></div>`;

    const first = new Date(m.getFullYear(), m.getMonth(), 1);
    const offset = (first.getDay() + 6) % 7;
    const daysInMonth = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
    const totalCells = Math.ceil((offset + daysInMonth) / 7) * 7;
    const start = new Date(m.getFullYear(), m.getMonth(), 1 - offset);
    const compactCells = window.matchMedia('(max-width: 640px)').matches;

    let html = '';
    for (let i = 0; i < totalCells; i++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const key = dateKey(d);
      const inMonth = d.getMonth() === m.getMonth();
      const agg = dayMap.get(key);
      const pnl = agg ? round2(agg.pnl) : 0;
      const count = agg ? agg.count : 0;
      const isToday = key === todayKey();
      const selected = key === state.ui.selectedDate;

      let tint = 'transparent';
      if (inMonth && agg && Math.abs(pnl) > 0.004) {
        const intensity = maxAbs ? Math.abs(pnl) / maxAbs : 0;
        const alpha = 0.05 + intensity * 0.2;
        tint = pnl > 0 ? `rgba(14, 157, 116, ${alpha.toFixed(3)})` : `rgba(229, 72, 77, ${alpha.toFixed(3)})`;
      }

      const label = `${fmtDateLong(key)}${agg ? `, ${money(pnl, { sign: true })} from ${count} trade${count === 1 ? '' : 's'}` : ', no trades'}`;
      const badge = inMonth && count ? `<span class="cal-badge">${count}</span>` : '';
      const pnlLabel = compactCells
        ? compactMoney(pnl, { sign: true }).replace(currencySymbol(), '')
        : money(pnl, { sign: true });
      const pnlHtml = inMonth && agg ? `<span class="cal-pnl ${pnlClass(pnl)}">${pnlLabel}</span>` : '';

      html += `<button class="cal-cell${inMonth ? '' : ' out'}${isToday ? ' today' : ''}${selected ? ' selected' : ''}"
        type="button" data-date="${key}" style="--tint:${tint}" aria-label="${esc(label)}">
        <span class="cal-top"><span class="cal-num">${d.getDate()}</span>${badge}</span>
        ${pnlHtml}
      </button>`;
    }
    $('#calGrid').innerHTML = html;
    renderDayPanel();
  }

  function renderDayPanel() {
    const wrap = $('#dayPanelContent');
    const key = state.ui.selectedDate;
    const trades = state.trades
      .filter(t => t.date === key)
      .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
    const stats = computeStats(trades);
    const hasTrades = trades.length > 0;

    const rows = trades.map(t => {
      const p = tradePnl(t);
      return `<button class="day-trade" type="button" data-edit="${t.id}">
        <span class="day-trade-main">
          <span class="ticker">${esc(t.symbol)}</span>
          <span class="day-trade-meta">${t.side === 'long' ? 'Long' : 'Short'} · Qty ${qtyFmt(t.qty)}${t.setup ? ' · ' + esc(t.setup) : ''}</span>
          ${t.news ? `<span class="day-trade-news">${esc(t.news)}</span>` : ''}
        </span>
        <span class="day-trade-pnl ${pnlClass(p)}">${money(p, { sign: true })}</span>
      </button>`;
    }).join('');

    wrap.innerHTML = `
      <div class="day-head">
        <div>
          <p class="eyebrow">Selected day</p>
          <h2 class="day-date">${fmtDateLong(key)}</h2>
          <p class="day-sub">${parseKey(key).getFullYear()} · ${hasTrades ? `${trades.length} trade${trades.length === 1 ? '' : 's'} · ${stats.wins}W / ${stats.losses}L` : 'No trades'}</p>
        </div>
        ${hasTrades ? `<div class="day-pnl ${pnlClass(stats.net)}">${money(stats.net, { sign: true })}</div>` : ''}
      </div>
      ${hasTrades
        ? `<div class="day-list">${rows}</div>`
        : `<div class="empty compact day-empty">
            <div class="empty-icon"><svg class="icon" aria-hidden="true"><use href="#i-calendar"/></svg></div>
            <h3>No trades this day</h3>
            <p>Log the trade while the details are still fresh.</p>
          </div>`}
      <button class="btn ghost day-add" type="button" data-action="new" data-date="${key}">
        <svg class="icon" aria-hidden="true"><use href="#i-plus"/></svg>Add trade for this day
      </button>`;
  }

  function moveMonth(delta) {
    const m = state.ui.calMonth;
    const next = new Date(m.getFullYear(), m.getMonth() + delta, 1);
    state.ui.calMonth = next;
    state.ui.selectedDate = dateKey(next);
    renderCalendar();
  }

  function selectDate(key) {
    state.ui.selectedDate = key;
    const d = parseKey(key);
    if (d.getFullYear() !== state.ui.calMonth.getFullYear() || d.getMonth() !== state.ui.calMonth.getMonth()) {
      state.ui.calMonth = new Date(d.getFullYear(), d.getMonth(), 1);
    }
    renderCalendar();
  }

  /* ============================== trades ============================== */
  function refreshMonthOptions() {
    const months = Array.from(new Set(state.trades.map(t => t.date.slice(0, 7)))).sort().reverse();
    const select = $('#filterMonth');
    const current = state.ui.filters.month;
    select.innerHTML = '<option value="all">All months</option>' +
      months.map(ym => `<option value="${ym}">${monthLabelFromKey(ym)}</option>`).join('');
    if (current !== 'all' && !months.includes(current)) state.ui.filters.month = 'all';
    select.value = state.ui.filters.month;
  }

  function renderTrades() {
    refreshMonthOptions();
    $('#filterSide').value = state.ui.filters.side;
    $('#filterResult').value = state.ui.filters.result;
    $('#tradeSearch').value = state.ui.filters.search;
    renderTradesTable();
  }

  function renderTradesTable() {
    const f = state.ui.filters;
    let list = sortedTrades('desc');
    const q = f.search.trim().toLowerCase();
    if (q) {
      list = list.filter(t => {
        const funded = t.fundedId ? fundedAccountById(t.fundedId) : null;
        return `${t.symbol} ${t.setup} ${t.news} ${t.notes} ${funded ? (funded.label || funded.firm) : ''}`
          .toLowerCase()
          .includes(q);
      });
    }
    if (f.month !== 'all') list = list.filter(t => t.date.startsWith(f.month + '-'));
    if (f.side !== 'all') list = list.filter(t => t.side === f.side);
    if (f.result === 'win') list = list.filter(t => tradePnl(t) > 0.004);
    if (f.result === 'loss') list = list.filter(t => tradePnl(t) < -0.004);

    const net = round2(list.reduce((sum, t) => sum + tradePnl(t), 0));
    $('#tradesCount').innerHTML = `${list.length} ${list.length === 1 ? 'trade' : 'trades'}${list.length !== state.trades.length ? ` of ${state.trades.length}` : ''} · Net <strong class="${pnlClass(net)}">${money(net, { sign: true })}</strong>`;

    const wrap = $('#tradesTableWrap');
    if (!state.trades.length) {
      wrap.innerHTML = `<div class="empty">
        <div class="empty-icon"><svg class="icon" aria-hidden="true"><use href="#i-list"/></svg></div>
        <h3>Your journal is empty</h3>
        <p>Add your first closed trade, or load a few demo trades to explore the app.</p>
        <div class="empty-actions">
          <button class="btn primary small" type="button" data-action="new">Add first trade</button>
          <button class="btn ghost small" type="button" data-action="demo">Load demo data</button>
        </div>
      </div>`;
      return;
    }
    if (!list.length) {
      wrap.innerHTML = `<div class="empty compact">
        <div class="empty-icon"><svg class="icon" aria-hidden="true"><use href="#i-search"/></svg></div>
        <h3>No matching trades</h3>
        <p>Try a different search, month or filter.</p>
        <div class="empty-actions"><button class="btn ghost small" type="button" data-action="clear-filters">Clear filters</button></div>
      </div>`;
      return;
    }

    const riskReport = riskContext();
    const rows = list.map(t => {
      const p = tradePnl(t);
      const d = parseKey(t.date);
      const riskRow = riskReport.map.get(t.id);
      const r = riskRow ? riskRow.r : null;
      return `<tr>
        <td><div class="date-cell"><strong>${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}</strong><span>${d.getFullYear()}</span></div></td>
        <td><div class="sym-cell"><span class="ticker">${esc(t.symbol)}</span><span class="sym-meta"><span class="side-mini ${t.side}">${t.side}</span>${t.setup ? `<span class="setup" title="${esc(t.setup)}">${esc(t.setup)}</span>` : ''}</span></div></td>
        <td class="col-side"><span class="pill ${t.side}">${t.side === 'long' ? 'Long' : 'Short'}</span></td>
        <td class="num col-optional">${qtyFmt(t.qty)}</td>
        <td class="num col-optional">${price(t.entry)}</td>
        <td class="num col-optional">${price(t.exit)}</td>
        <td class="num col-optional">${t.fees ? money(t.fees) : '—'}</td>
        <td class="num col-r ${r === null ? '' : pnlClass(r)}">${r === null ? '—' : rLabel(r)}</td>
        <td class="num pnl ${pnlClass(p)}">${money(p, { sign: true })}</td>
        <td class="actions">
          <button class="icon-btn" type="button" data-edit="${t.id}" title="Edit trade" aria-label="Edit ${esc(t.symbol)} trade"><svg class="icon" aria-hidden="true"><use href="#i-pencil"/></svg></button>
          <button class="icon-btn danger" type="button" data-delete="${t.id}" title="Delete trade" aria-label="Delete ${esc(t.symbol)} trade"><svg class="icon" aria-hidden="true"><use href="#i-trash"/></svg></button>
        </td>
      </tr>`;
    }).join('');

    wrap.innerHTML = `<table>
      <thead><tr>
        <th>Date</th><th>Symbol</th><th class="col-side">Side</th>
        <th class="num col-optional">Qty</th>
        <th class="num col-optional">Entry</th>
        <th class="num col-optional">Exit</th>
        <th class="num col-optional">Fees</th>
        <th class="num col-r">R</th>
        <th class="num">Net P&amp;L</th>
        <th></th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
  }

  /* ============================== funded accounts ============================== */
  function renderFunded() {
    const grid = $('#fundedGrid');
    const empty = $('#fundedEmpty');
    const summary = $('#fundedSummary');
    if (!grid || !empty || !summary) return;

    const hasAccounts = state.funded.length > 0;
    empty.hidden = hasAccounts;
    summary.hidden = !hasAccounts;
    if (!hasAccounts) {
      grid.innerHTML = '';
      summary.innerHTML = '';
      return;
    }

    const phaseOrder = { challenge: 0, verification: 1, funded: 2, payout: 3, closed: 4 };
    const rows = state.funded.map(acc => ({ acc, ctx: fundedContext(acc) }));
    rows.sort((a, b) => {
      const closedDiff = (a.acc.phase === 'closed' ? 1 : 0) - (b.acc.phase === 'closed' ? 1 : 0);
      if (closedDiff) return closedDiff;
      const pa = phaseOrder[a.acc.phase] ?? 9;
      const pb = phaseOrder[b.acc.phase] ?? 9;
      if (pa !== pb) return pa - pb;
      return a.acc.createdAt < b.acc.createdAt ? 1 : -1;
    });

    let totalSize = 0;
    let totalNet = 0;
    let totalPayout = 0;
    let openCount = 0;
    let linkedTotal = 0;
    const phaseCounts = new Map();
    for (const { acc, ctx } of rows) {
      totalNet += ctx.net;
      linkedTotal += ctx.linked;
      if (acc.phase !== 'closed') {
        openCount++;
        totalSize += acc.size;
        totalPayout += ctx.payout;
        phaseCounts.set(acc.phase, (phaseCounts.get(acc.phase) || 0) + 1);
      }
    }
    const phaseText = Array.from(phaseCounts.entries())
      .map(([phase, count]) => `${count} ${fundedPhaseMeta(phase).label.toLowerCase()}`)
      .join(' · ') || 'All accounts closed';

    summary.innerHTML = [
      `<article class="funded-summary-item"><span>Open accounts</span><strong>${openCount}</strong><p>${esc(phaseText)}</p></article>`,
      `<article class="funded-summary-item"><span>Funded capital</span><strong>${compactMoney(totalSize)}</strong><p>Across ${openCount} open account${openCount === 1 ? '' : 's'}</p></article>`,
      `<article class="funded-summary-item"><span>Net P&amp;L on funded</span><strong class="${pnlClass(totalNet)}">${money(totalNet, { sign: true })}</strong><p>${linkedTotal} linked trade${linkedTotal === 1 ? '' : 's'}</p></article>`,
      `<article class="funded-summary-item"><span>Est. payouts</span><strong>${money(totalPayout)}</strong><p>Current profit × profit split</p></article>`
    ].join('');

    grid.innerHTML = rows.map(({ acc, ctx }) => {
      const phase = fundedPhaseMeta(acc.phase);
      const targetRow = ctx.targetAmount > 0
        ? `<div class="funded-target">
            <div class="meter-head"><span>Profit target · ${pctLabel(acc.profitTargetPct, 1)}</span><strong>${Math.round(ctx.targetProgress || 0)}%</strong></div>
            <div class="meter-track"><div class="meter-fill" style="width:${ctx.targetProgress || 0}%"></div></div>
            <p class="meter-note">${money(ctx.net, { sign: true })} of ${money(ctx.targetAmount)}${ctx.targetRemaining > 0 ? ` · ${money(ctx.targetRemaining)} to go` : ' · target reached'}</p>
          </div>`
        : `<div class="funded-target">
            <div class="meter-head"><span>Profit target</span><strong>Not set</strong></div>
            <p class="meter-note">Edit this account to add a profit target.</p>
          </div>`;

      return `<article class="funded-card">
        <header class="funded-head">
          <div class="funded-brand">
            <span class="funded-logo">${esc(fundedInitials(acc))}</span>
            <div class="funded-title">
              <h3>${esc(acc.label || acc.firm)}</h3>
              <p>${esc(acc.firm)} · ${phase.label} · started ${fmtDateShort(acc.startDate)}</p>
            </div>
          </div>
          <span class="pill ${ctx.statusTone}">${ctx.statusLabel}</span>
        </header>

        <div class="funded-figures">
          <div class="funded-figure"><span>Account</span><strong>${money(acc.size)}</strong></div>
          <div class="funded-figure"><span>Equity</span><strong>${money(ctx.equity)}</strong></div>
          <div class="funded-figure"><span>Net P&amp;L</span><strong class="${pnlClass(ctx.net)}">${money(ctx.net, { sign: true })}</strong></div>
        </div>

        ${targetRow}

        <div class="funded-rules">
          ${fundedMeter('Daily loss used', ctx.dailyUsed, ctx.dailyLimit, `${money(ctx.dailyBuffer)} buffer left today`, ctx.linked ? '' : 'no trades linked')}
          ${fundedMeter('Max drawdown used', ctx.overallUsed, ctx.overallLimit, `${money(ctx.overallBuffer)} buffer left`, acc.trailing ? 'trailing from peak' : 'static from size')}
        </div>

        <footer class="funded-foot">
          <div class="funded-payout"><span>Est. payout · ${pctLabel(acc.profitSplitPct, 0)}</span><strong>${money(ctx.payout)}</strong></div>
          <div class="funded-actions">
            <button class="icon-btn" type="button" data-edit-funded="${acc.id}" title="Edit account" aria-label="Edit ${esc(acc.label || acc.firm)}"><svg class="icon" aria-hidden="true"><use href="#i-pencil"/></svg></button>
            <button class="icon-btn danger" type="button" data-delete-funded="${acc.id}" title="Delete account" aria-label="Delete ${esc(acc.label || acc.firm)}"><svg class="icon" aria-hidden="true"><use href="#i-trash"/></svg></button>
            <button class="btn primary small" type="button" data-open-funded="${acc.id}"><svg class="icon" aria-hidden="true"><use href="#i-book"/></svg><span>Journal${acc.entries.length ? ` · ${acc.entries.length}` : ''}</span></button>
          </div>
        </footer>
      </article>`;
    }).join('');
  }

  /* ============================== edge report ============================== */
  function meterRow(label, value, note) {
    const shown = value === null || value === undefined || !Number.isFinite(value) ? null : clamp(value, 0, 100);
    const tone = shown === null ? 'none' : shown >= 85 ? '' : shown >= 60 ? 'warn' : 'bad';
    return `<div class="meter">
      <div class="meter-head"><span>${esc(label)}</span><strong>${shown === null ? '—' : `${Math.round(shown)}%`}</strong></div>
      <div class="meter-track"><div class="meter-fill ${tone}" style="width:${shown === null ? 0 : shown}%"></div></div>
      <p class="meter-note">${esc(note)}</p>
    </div>`;
  }

  function renderEdge() {
    const empty = $('#edgeEmpty');
    const content = $('#edgeContent');
    if (!empty || !content) return;
    const hasTrades = state.trades.length > 0;
    empty.hidden = hasTrades;
    content.hidden = !hasTrades;
    if (!hasTrades) return;

    const edge = computeEdge();
    const score = edge.discipline;
    const scoreText = score === null ? '—' : Math.round(score);
    const scoreTone = score === null ? 'neutral' : score >= 85 ? 'pos' : score < 60 ? 'neg' : 'neutral';
    const scoreWord = score === null ? 'No data' : score >= 85 ? 'Strong' : score >= 65 ? 'Needs work' : 'Fragile';

    $('#edgeKpis').innerHTML = [
      kpiCard('Expectancy / trade', money(edge.expectancy, { sign: true }), 'Net P&L ÷ number of trades', pnlClass(edge.expectancy)),
      kpiCard('Average R', rLabel(edge.avgR), edge.rCount ? `${edge.rCount} trades with measurable risk` : 'Add stop-losses to measure R', edge.avgR === null ? '' : pnlClass(edge.avgR)),
      kpiCard('Stop coverage', pctLabel(edge.stopCoverage), `${edge.withStop} of ${edge.count} trades`, edge.stopCoverage >= 85 ? 'pos' : edge.stopCoverage < 60 ? 'neg' : ''),
      kpiCard('Max drawdown', edge.context.maxDrawdownPct === null ? '—' : pctLabel(edge.context.maxDrawdownPct, 1), edge.context.maxDrawdown ? `${money(edge.context.maxDrawdown)} from peak` : 'No drawdown yet', edge.context.maxDrawdown ? 'neg' : 'pos'),
      kpiCard('Risk breaches', String(edge.overRisk), edge.riskKnown ? `of ${edge.riskKnown} measurable trades` : 'Set a stop-loss to measure risk', edge.overRisk ? 'neg' : edge.riskKnown ? 'pos' : ''),
      kpiCard('Plan adherence', edge.planRate === null ? '—' : pctLabel(edge.planRate), edge.planChecked ? `${edge.planChecked} checked trade${edge.planChecked === 1 ? '' : 's'}` : 'Tick the checklist on trades', edge.planRate === null ? '' : edge.planRate >= 80 ? 'pos' : 'neg')
    ].join('');

    $('#disciplineBig').textContent = scoreText;
    $('#disciplineBadge').textContent = scoreWord;
    $('#disciplineBadge').className = `pill ${scoreTone}`;
    $('#disciplineNote').textContent = score === null
      ? 'Add trades to build a score.'
      : score >= 85
        ? 'Your risk and process checks are holding together. Keep recording them honestly.'
        : score >= 65
          ? 'The base is there, but one or two checks are dragging the score down. Fix the weakest one first.'
          : 'Risk or process is breaking often. Reduce size until the score is stable.';

    $('#disciplineMeters').innerHTML = [
      meterRow('Stop-loss recorded', edge.stopCoverage, `${edge.withStop} of ${edge.count} trades have a stop`),
      meterRow('Risk inside the cap', edge.riskInLimitRate, edge.riskKnown ? `${edge.riskKnown - edge.overRisk} of ${edge.riskKnown} sized trades within ${state.settings.maxRiskPct}%` : 'Add a stop-loss to measure position risk'),
      meterRow('Plan followed', edge.planRate, edge.planChecked ? `${edge.planFollowed} of ${edge.planChecked} checked trades` : 'Tick “Followed my plan” on new trades'),
      meterRow('No revenge / FOMO', edge.revengeFreeRate, edge.revChecked ? `${edge.revFree} of ${edge.revChecked} checked trades` : 'Tick the emotional-discipline box on new trades')
    ].join('');

    const maxRiskLine = edge.maxRiskTrade
      ? `<span>${pctLabel(edge.maxRiskPct, 2)} on ${esc(edge.maxRiskTrade.symbol)}</span>`
      : '<span class="muted">No measurable risk yet</span>';
    $('#riskHealth').innerHTML = [
      ['Starting capital', money(edge.capital)],
      ['Current equity', `<span class="${pnlClass(edge.context.endEquity - edge.capital)}">${money(edge.context.endEquity)}</span>`],
      ['Net P&amp;L', `<span class="${pnlClass(edge.stats.net)}">${money(edge.stats.net, { sign: true })}</span>`],
      ['Max drawdown', `<span class="${edge.context.maxDrawdown ? 'neg' : 'flat'}">${money(edge.context.maxDrawdown)}${edge.context.maxDrawdownPct === null ? '' : ` · ${pctLabel(edge.context.maxDrawdownPct, 1)}`}</span>`],
      ['Risk cap / trade', `${pctLabel(state.settings.maxRiskPct, 2)} <span class="muted">(≈${money(edge.limitRiskNow)} now)</span>`],
      ['Daily loss cap', `${money(edge.limitDaily)} <span class="muted">(${pctLabel(state.settings.maxDailyLossPct, 2)} of starting capital)</span>`],
      ['Average risk taken', edge.avgRiskPct === null ? '<span class="muted">—</span>' : pctLabel(edge.avgRiskPct, 2)],
      ['Largest risk taken', maxRiskLine]
    ].map(([label, value]) => `<div class="health-row"><span>${label}</span><strong>${value}</strong></div>`).join('');

    const insights = buildInsights(edge);
    $('#edgeInsights').innerHTML = insights.map(item => {
      const icon = item.tone === 'bad' || item.tone === 'warn' ? '#i-alert' : item.tone === 'good' ? '#i-check' : '#i-spark';
      return `<div class="insight ${item.tone}">
        <span class="insight-icon"><svg class="icon" aria-hidden="true"><use href="${icon}"/></svg></span>
        <div>
          <h3>${esc(item.title)}</h3>
          <p>${esc(item.detail)}</p>
          ${item.fix ? `<p class="insight-fix"><strong>Fix:</strong> ${esc(item.fix)}</p>` : ''}
        </div>
      </div>`;
    }).join('') || '<p class="muted small">No leaks detected yet. Keep logging trades honestly.</p>';

    const maxBucket = Math.max(1, ...edge.rBuckets.map(b => b.count));
    $('#rDistribution').innerHTML = edge.rCount
      ? edge.rBuckets.map(b => `<div class="r-row">
          <span class="r-label">${esc(b.label)}</span>
          <span class="r-track"><span class="r-fill ${b.tone}" style="width:${b.count ? Math.max(3, (b.count / maxBucket) * 100) : 0}%"></span></span>
          <span class="r-count">${b.count}</span>
        </div>`).join('') + `<p class="muted small r-note">${edge.rCount} trade${edge.rCount === 1 ? '' : 's'} with a recorded stop-loss. R = net P&L ÷ initial risk.</p>`
      : '<p class="muted small">No R-multiples yet. Add a stop-loss to each trade so initial risk can be measured.</p>';

    $('#setupEdge').innerHTML = edge.setups.length
      ? `<table class="edge-table">
          <thead><tr><th>Setup</th><th class="num">Trades</th><th class="num">Win %</th><th class="num">Avg P&amp;L</th><th class="num">Net</th></tr></thead>
          <tbody>${edge.setups.map(s => `<tr>
            <td>${esc(s.name)}</td>
            <td class="num">${s.count}</td>
            <td class="num">${Math.round(s.winRate)}%</td>
            <td class="num ${pnlClass(s.avg)}">${money(s.avg, { sign: true })}</td>
            <td class="num ${pnlClass(s.net)}">${money(s.net, { sign: true })}</td>
          </tr>`).join('')}</tbody>
        </table>`
      : '<p class="muted small">At least 2 trades per setup are needed before a setup can be compared fairly.</p>';

    $('#rulebook').innerHTML = `
      <div class="rulebook-item"><span>Starting capital</span><strong>${money(edge.capital)}</strong><p>Baseline for all risk percentages.</p></div>
      <div class="rulebook-item"><span>Risk cap / trade</span><strong>${pctLabel(state.settings.maxRiskPct, 2)}</strong><p>Of equity before entry — about ${money(edge.limitRiskNow)} at current equity.</p></div>
      <div class="rulebook-item"><span>Daily loss cap</span><strong>${pctLabel(state.settings.maxDailyLossPct, 2)}</strong><p>${money(edge.limitDaily)} per day based on starting capital, then stop.</p></div>
      <div class="rulebook-item"><span>Max trades / day</span><strong>${state.settings.maxTradesPerDay}</strong><p>Hard limit, not a target.</p></div>
      <div class="rulebook-formulas">
        <div class="formula"><span class="pill neutral">Risk</span><p>|entry − stop| × quantity</p></div>
        <div class="formula"><span class="pill neutral">R multiple</span><p>net P&amp;L ÷ initial risk</p></div>
        <div class="formula"><span class="pill neutral">Risk %</span><p>risk amount ÷ equity before the trade</p></div>
        <div class="formula"><span class="pill neutral">Expectancy</span><p>net P&amp;L ÷ number of trades</p></div>
        <div class="formula"><span class="pill neutral">Daily breach</span><p>day P&amp;L &lt; −(capital × daily cap %)</p></div>
        <div class="formula"><span class="pill neutral">Discipline</span><p>average of stop coverage, risk compliance, plan adherence and revenge-free rate</p></div>
      </div>`;
  }

  /* ============================== news & notes ============================== */
  function renderNews() {
    const list = $('#newsList');
    if (!list) return;
    const dateInput = $('#nDate');
    if (dateInput && !dateInput.value) dateInput.value = todayKey();
    const total = state.news.length;
    $('#newsCount').textContent = `${total} note${total === 1 ? '' : 's'} · ${new Set(state.news.map(n => n.date)).size} day${new Set(state.news.map(n => n.date)).size === 1 ? '' : 's'}`;

    if (!total) {
      list.innerHTML = `<div class="empty">
        <div class="empty-icon"><svg class="icon" aria-hidden="true"><use href="#i-news"/></svg></div>
        <h3>No news or notes yet</h3>
        <p>Add the headline that moved your stock, a setup you are watching, or a rule reminder for tomorrow.</p>
      </div>`;
      return;
    }

    list.innerHTML = sortedNews('desc').map(item => {
      const meta = impactMeta(item.impact);
      return `<article class="news-item">
        <div class="news-item-top">
          <span class="news-tag ${meta.tone}">${meta.label}</span>
          <span class="news-date">${fmtDateLong(item.date)}</span>
          <button class="icon-btn danger" type="button" data-delete-news="${item.id}" aria-label="Delete note: ${esc(item.title)}"><svg class="icon" aria-hidden="true"><use href="#i-trash"/></svg></button>
        </div>
        <h3>${esc(item.title)}</h3>
        ${(item.source || item.link) ? `<p class="news-source">${item.source ? esc(item.source) : 'Source'}${item.link ? ` · <a href="${esc(item.link)}" target="_blank" rel="noopener noreferrer">Open link</a>` : ''}</p>` : ''}
        ${item.details ? `<p class="news-details">${esc(item.details)}</p>` : ''}
      </article>`;
    }).join('');
  }

  function newsError(message = '') {
    const el = $('#newsError');
    if (!el) return;
    el.textContent = message;
    el.hidden = !message;
  }

  function handleNewsSubmit(e) {
    e.preventDefault();
    newsError();
    const date = $('#nDate').value;
    const title = $('#nTitle').value.trim().slice(0, 120);
    const impact = $('#nImpact').value;
    const source = $('#nSource').value.trim().slice(0, 80);
    const link = $('#nLink').value.trim().slice(0, 300);
    const details = $('#nDetails').value.trim().slice(0, 1000);

    if (!isValidKey(date)) {
      newsError('Pick a valid date for this note.');
      $('#nDate').focus();
      return;
    }
    if (!title) {
      newsError('Add a headline so you can find this note later.');
      $('#nTitle').focus();
      return;
    }
    if (link && !/^https?:\/\//i.test(link)) {
      newsError('Link must start with http:// or https://');
      $('#nLink').focus();
      return;
    }

    state.news.push({
      id: 'n_' + uid().slice(2),
      date,
      title,
      impact: ['positive', 'negative', 'neutral', 'watch'].includes(impact) ? impact : 'neutral',
      source,
      link: /^https?:\/\//i.test(link) ? link : '',
      details,
      createdAt: new Date().toISOString()
    });
    saveState();
    $('#newsForm').reset();
    $('#nDate').value = todayKey();
    render();
    toast('Note saved');
  }

  function confirmDeleteNews(id) {
    const item = state.news.find(n => n.id === id);
    if (!item) return;
    askConfirm({
      title: 'Delete this note?',
      text: `${item.title} · ${fmtDateLong(item.date)}. This cannot be undone.`,
      confirmLabel: 'Delete note',
      danger: true,
      onConfirm: () => {
        state.news = state.news.filter(n => n.id !== id);
        saveState();
        render();
        toast('Note deleted');
      }
    });
  }

  /* ============================== settings ============================== */
  function renderSettings() {
    $('#setName').value = state.settings.name;
    $('#setCurrency').value = state.settings.currency;
    $('#setCapital').value = state.settings.capital;
    $('#setMaxRisk').value = state.settings.maxRiskPct;
    $('#setMaxDaily').value = state.settings.maxDailyLossPct;
    $('#setMaxTrades').value = state.settings.maxTradesPerDay;
    syncThemeChoices(state.settings.theme);

    const limitRisk = state.settings.capital * (state.settings.maxRiskPct / 100);
    const limitDaily = state.settings.capital * (state.settings.maxDailyLossPct / 100);
    $('#riskRuleHint').textContent = state.settings.capital > 0
      ? `${pctLabel(state.settings.maxRiskPct, 2)} of equity before entry — about ${money(limitRisk)} at your starting capital. Daily stop = ${money(limitDaily)} (${pctLabel(state.settings.maxDailyLossPct, 2)} of starting capital).`
      : 'Add a starting capital above zero so risk percentages can be calculated.';

    const user = currentAccount();
    let bytes = 0;
    if (user) {
      try {
        const raw = localStorage.getItem(accountStorageKey(user.id)) || '';
        bytes = new Blob([raw]).size;
      } catch (_) { /* ignore */ }
    }
    const size = bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`;
    $('#storageInfo').textContent = `${state.trades.length} trade${state.trades.length === 1 ? '' : 's'}, ${state.news.length} note${state.news.length === 1 ? '' : 's'} and ${state.funded.length} funded account${state.funded.length === 1 ? '' : 's'} stored under this local account · ${size}`;
  }

  function renderAccount() {
    const user = currentAccount();
    if (!user) return;
    const display = state.settings.name || user.name || user.username;
    const handle = '@' + user.username;
    $('#accountAvatar').textContent = initials(display);
    $('#accountName').textContent = display;
    $('#accountHandle').textContent = handle;
    $('#setAvatar').textContent = initials(display);
    $('#setDisplayName').textContent = display;
    $('#setHandle').textContent = handle;
    let joined = 'Joined recently';
    try {
      const date = new Date(user.createdAt);
      if (!Number.isNaN(date.getTime())) {
        joined = `Joined ${new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(date)}`;
      }
    } catch (_) { /* ignore */ }
    $('#setJoined').textContent = joined;
  }

  /* ============================== funded modals ============================== */
  function refreshFundedSelect(selected = '') {
    const sel = $('#fFunded');
    if (!sel) return;
    const options = ['<option value="">Personal — not linked</option>'];
    state.funded
      .filter(acc => acc.phase !== 'closed' || acc.id === selected)
      .forEach(acc => {
        const name = acc.label ? `${acc.label} — ${acc.firm}` : acc.firm;
        options.push(`<option value="${esc(acc.id)}">${esc(`${name} · ${money(acc.size)}`)}</option>`);
      });
    sel.innerHTML = options.join('');
    sel.value = state.funded.some(acc => acc.id === selected) ? selected : '';
  }

  function openFundedModal(id = null, returnJournalId = null) {
    const acc = id ? fundedAccountById(id) : null;
    if (id && !acc) return;
    lastFocused = document.activeElement;
    editingFundedId = acc ? acc.id : null;
    fundedModalReturnJournal = returnJournalId || null;

    $('#fundedModalTitle').textContent = acc ? 'Edit funded account' : 'Add funded account';
    $('#fundedModalEyebrow').textContent = acc ? 'Update account' : 'Prop-firm tracker';
    $('#faFirm').value = acc ? acc.firm : '';
    $('#faLabel').value = acc ? acc.label : '';
    $('#faSize').value = acc ? acc.size : '';
    $('#faPhase').value = acc ? acc.phase : 'challenge';
    $('#faStart').value = acc ? acc.startDate : todayKey();
    $('#faTarget').value = acc ? acc.profitTargetPct : 10;
    $('#faDaily').value = acc ? acc.maxDailyLossPct : 5;
    $('#faOverall').value = acc ? acc.maxOverallLossPct : 10;
    $('#faSplit').value = acc ? acc.profitSplitPct : 80;
    $('#faTrailing').checked = !!(acc && acc.trailing);
    $('#faNotes').value = acc ? acc.notes : '';
    $('#btnDeleteFunded').hidden = !acc;
    $('#fundedFormError').hidden = true;
    $('#fundedFormError').textContent = '';

    openModal($('#fundedModal'));
    setTimeout(() => {
      const field = $('#faFirm');
      field.focus();
      field.select();
    }, 60);
  }

  function closeFundedModal(reopenJournal = true) {
    closeModal($('#fundedModal'));
    editingFundedId = null;
    $('#fundedFormError').hidden = true;
    const returnId = fundedModalReturnJournal;
    fundedModalReturnJournal = null;
    if (reopenJournal && returnId) {
      if (fundedAccountById(returnId)) openFundedJournal(returnId);
      else if (activeFundedId === returnId) activeFundedId = null;
    }
    if ($('#fundedJournalModal').hidden
      && lastFocused
      && typeof lastFocused.focus === 'function'
      && document.contains(lastFocused)) {
      lastFocused.focus({ preventScroll: true });
    }
    lastFocused = null;
  }

  function saveFundedAccount(e) {
    e.preventDefault();
    const errEl = $('#fundedFormError');
    const fail = message => {
      errEl.textContent = message;
      errEl.hidden = false;
      toast(message, 'error');
    };

    const firm = $('#faFirm').value.trim().slice(0, 40);
    const label = $('#faLabel').value.trim().slice(0, 60);
    const size = Number($('#faSize').value);
    const phaseValue = $('#faPhase').value;
    const phase = Object.prototype.hasOwnProperty.call(FUNDED_PHASES, phaseValue) ? phaseValue : 'challenge';
    const startDate = $('#faStart').value;
    const target = Number($('#faTarget').value);
    const daily = Number($('#faDaily').value);
    const overall = Number($('#faOverall').value);
    const split = Number($('#faSplit').value);
    const trailing = $('#faTrailing').checked;
    const notes = $('#faNotes').value.trim().slice(0, 2000);

    if (!firm) {
      fail('Add the prop firm or broker name.');
      $('#faFirm').focus();
      return;
    }
    if (!Number.isFinite(size) || size <= 0 || size > 1e12) {
      fail('Account size must be a positive number.');
      $('#faSize').focus();
      return;
    }
    if (!isValidKey(startDate)) {
      fail('Choose a valid start date.');
      $('#faStart').focus();
      return;
    }
    if (!Number.isFinite(target) || target < 0 || target > 1000) {
      fail('Profit target must be between 0% and 1000%.');
      $('#faTarget').focus();
      return;
    }
    if (!Number.isFinite(daily) || daily < 0.1 || daily > 100) {
      fail('Max daily loss must be between 0.1% and 100%.');
      $('#faDaily').focus();
      return;
    }
    if (!Number.isFinite(overall) || overall < 0.1 || overall > 100) {
      fail('Max overall loss must be between 0.1% and 100%.');
      $('#faOverall').focus();
      return;
    }
    if (!Number.isFinite(split) || split < 0 || split > 100) {
      fail('Profit split must be between 0% and 100%.');
      $('#faSplit').focus();
      return;
    }

    const now = new Date().toISOString();
    const wasEditing = !!editingFundedId;
    if (editingFundedId) {
      const acc = fundedAccountById(editingFundedId);
      if (!acc) return;
      Object.assign(acc, {
        firm,
        label,
        size: round2(size),
        phase,
        startDate,
        profitTargetPct: round2(target),
        maxDailyLossPct: round2(daily),
        maxOverallLossPct: round2(overall),
        profitSplitPct: round2(split),
        trailing,
        notes,
        updatedAt: now
      });
    } else {
      state.funded.push({
        id: 'fa_' + uid().slice(2),
        firm,
        label,
        size: round2(size),
        phase,
        startDate,
        profitTargetPct: round2(target),
        maxDailyLossPct: round2(daily),
        maxOverallLossPct: round2(overall),
        profitSplitPct: round2(split),
        trailing,
        notes,
        entries: [],
        createdAt: now,
        updatedAt: now
      });
    }

    errEl.hidden = true;
    saveState();
    render();
    closeFundedModal(true);
    toast(wasEditing ? 'Funded account updated' : 'Funded account added');
  }

  function openFundedJournal(id) {
    const acc = fundedAccountById(id);
    if (!acc) return;
    if ($('#fundedJournalModal').hidden) lastFocused = document.activeElement;
    activeFundedId = acc.id;
    $('#fjError').hidden = true;
    if (!$('#fjDate').value) $('#fjDate').value = todayKey();
    renderFundedJournal();
    openModal($('#fundedJournalModal'));
    setTimeout(() => {
      const field = $('#fjBody');
      if (field) field.focus();
    }, 70);
  }

  function closeFundedJournal() {
    closeModal($('#fundedJournalModal'));
    activeFundedId = null;
    fundedModalReturnJournal = null;
    $('#fjForm').reset();
    $('#fjError').hidden = true;
  }

  function renderFundedJournal() {
    const acc = fundedAccountById(activeFundedId);
    if (!acc) {
      closeFundedJournal();
      return;
    }
    const ctx = fundedContext(acc);
    const phase = fundedPhaseMeta(acc.phase);
    const targetPct = ctx.targetProgress === null ? null : Math.round(ctx.targetProgress);
    const targetUsed = targetPct === null ? 0 : targetPct;

    $('#fjTitle').textContent = acc.label || `${acc.firm} account`;
    $('#fjMeta').textContent = `${acc.firm} · ${phase.label} · ${money(acc.size)} account · started ${fmtDateLong(acc.startDate)}`;
    if (!$('#fjDate').value) $('#fjDate').value = todayKey();

    $('#fjSummary').innerHTML = `<div class="fj-summary">
      <div class="fj-stats">
        <div class="fj-stat"><span>Equity</span><strong>${money(ctx.equity)}</strong></div>
        <div class="fj-stat"><span>Net P&amp;L</span><strong class="${pnlClass(ctx.net)}">${money(ctx.net, { sign: true })}</strong></div>
        <div class="fj-stat"><span>Target</span><strong>${targetPct === null ? '—' : `${targetPct}%`}</strong></div>
        <div class="fj-stat"><span>Est. payout</span><strong>${money(ctx.payout)}</strong></div>
        <div class="fj-stat"><span>Trades linked</span><strong>${ctx.linked}</strong></div>
        <div class="fj-stat"><span>Entries</span><strong>${acc.entries.length}</strong></div>
      </div>
      ${ctx.targetAmount > 0 ? `<div class="funded-target">
        <div class="meter-head"><span>Profit target · ${pctLabel(acc.profitTargetPct, 1)}</span><strong>${targetUsed}%</strong></div>
        <div class="meter-track"><div class="meter-fill" style="width:${targetUsed}%"></div></div>
        <p class="meter-note">${money(ctx.net, { sign: true })} of ${money(ctx.targetAmount)}${ctx.targetRemaining > 0 ? ` · ${money(ctx.targetRemaining)} to go` : ' · target reached'}</p>
      </div>` : ''}
      <div class="fj-meter-row">
        ${fundedMeter('Daily loss used', ctx.dailyUsed, ctx.dailyLimit, `${money(ctx.dailyBuffer)} buffer left today`, ctx.linked ? '' : 'no trades linked')}
        ${fundedMeter('Max drawdown used', ctx.overallUsed, ctx.overallLimit, `${money(ctx.overallBuffer)} buffer left`, acc.trailing ? 'trailing from peak' : 'static from size')}
      </div>
      ${acc.notes ? `<div class="fj-about"><span>About this account</span><p>${esc(acc.notes).replace(/\n/g, '<br>')}</p></div>` : ''}
      <div class="fj-account-actions">
        <button class="btn ghost small" type="button" data-edit-funded="${acc.id}"><svg class="icon" aria-hidden="true"><use href="#i-pencil"/></svg>Edit account &amp; rules</button>
      </div>
    </div>`;

    const entries = acc.entries.slice().sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return a.createdAt < b.createdAt ? 1 : -1;
    });
    $('#fjCount').textContent = `${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}`;
    $('#fjTimeline').innerHTML = entries.length
      ? entries.map(entry => {
          const tag = FUNDED_TAGS[entry.tag] || FUNDED_TAGS.update;
          return `<article class="fj-entry">
            <header class="fj-entry-top">
              <span class="news-tag ${tag.tone}">${tag.label}</span>
              <span class="fj-entry-date">${fmtEntryDate(entry.date)}</span>
              <button class="icon-btn danger" type="button" data-delete-entry="${entry.id}" title="Delete entry" aria-label="Delete journal entry"><svg class="icon" aria-hidden="true"><use href="#i-trash"/></svg></button>
            </header>
            ${entry.title ? `<h3>${esc(entry.title)}</h3>` : ''}
            ${entry.body ? `<p>${esc(entry.body).replace(/\n/g, '<br>')}</p>` : ''}
          </article>`;
        }).join('')
      : `<div class="empty compact"><p>No entries yet. Write your first note on the left — what happened, what you learned, what comes next.</p></div>`;
  }

  function saveFundedEntry(e) {
    e.preventDefault();
    const acc = fundedAccountById(activeFundedId);
    if (!acc) return;
    const date = $('#fjDate').value;
    const tagValue = $('#fjTag').value;
    const tag = Object.prototype.hasOwnProperty.call(FUNDED_TAGS, tagValue) ? tagValue : 'update';
    const title = $('#fjTitleInput').value.trim().slice(0, 100);
    const body = $('#fjBody').value.trim().slice(0, 2000);
    const errEl = $('#fjError');

    if (!isValidKey(date)) {
      errEl.textContent = 'Choose a valid date for this entry.';
      errEl.hidden = false;
      $('#fjDate').focus();
      return;
    }
    if (!title && !body) {
      errEl.textContent = 'Write a title or a note before saving.';
      errEl.hidden = false;
      $('#fjBody').focus();
      return;
    }
    if (acc.entries.length >= 500) {
      errEl.textContent = 'This account already has 500 entries — delete an old one first.';
      errEl.hidden = false;
      return;
    }

    acc.entries.push({
      id: 'fe_' + uid().slice(2),
      date,
      tag,
      title,
      body,
      createdAt: new Date().toISOString()
    });
    acc.updatedAt = new Date().toISOString();
    errEl.hidden = true;
    $('#fjTitleInput').value = '';
    $('#fjBody').value = '';
    saveState();
    renderFundedJournal();
    renderFunded();
    toast('Journal entry saved');
    $('#fjBody').focus();
  }

  function confirmDeleteFundedEntry(id) {
    const acc = fundedAccountById(activeFundedId);
    if (!acc) return;
    const entry = acc.entries.find(item => item.id === id);
    if (!entry) return;
    askConfirm({
      title: 'Delete this journal entry?',
      text: `${fmtEntryDate(entry.date)}${entry.title ? ` · ${entry.title}` : ''}. This cannot be undone.`,
      confirmLabel: 'Delete entry',
      danger: true,
      onConfirm: () => {
        acc.entries = acc.entries.filter(item => item.id !== id);
        acc.updatedAt = new Date().toISOString();
        saveState();
        renderFundedJournal();
        renderFunded();
        toast('Journal entry deleted');
      }
    });
  }

  function confirmDeleteFundedAccount(id) {
    const acc = fundedAccountById(id);
    if (!acc) return;
    const accountName = acc.label || `${acc.firm} ${money(acc.size)}`;
    const entryCount = acc.entries.length;
    const linked = state.trades.filter(t => t.fundedId === id).length;
    askConfirm({
      title: 'Delete this funded account?',
      text: `${accountName} and ${entryCount} journal entr${entryCount === 1 ? 'y' : 'ies'} will be removed.${linked ? ` ${linked} linked trade${linked === 1 ? '' : 's'} will stay in your journal but become unlinked.` : ''} This cannot be undone.`,
      confirmLabel: 'Delete account',
      danger: true,
      onConfirm: () => {
        state.funded = state.funded.filter(item => item.id !== id);
        state.trades.forEach(t => { if (t.fundedId === id) t.fundedId = ''; });
        if (activeFundedId === id) {
          activeFundedId = null;
          closeModal($('#fundedJournalModal'));
        }
        if (editingFundedId === id) {
          editingFundedId = null;
          fundedModalReturnJournal = null;
          closeModal($('#fundedModal'));
        }
        saveState();
        render();
        toast('Funded account deleted');
      }
    });
  }

  /* ============================== trade modal ============================== */
  function openTradeModal(id = null, presetDate = null, preset = null) {
    const trade = id ? state.trades.find(t => t.id === id) : null;
    if (id && !trade) return;
    const pre = preset && typeof preset === 'object' ? preset : {};
    lastFocused = document.activeElement;
    editingId = trade ? trade.id : null;
    formSide = trade ? trade.side : (pre.side === 'short' ? 'short' : 'long');

    $('#tradeModalTitle').textContent = trade ? 'Edit trade' : 'New trade';
    $('#tradeModalEyebrow').textContent = trade ? 'Update entry' : 'Journal entry';
    $('#fDate').value = trade ? trade.date : (pre.date || presetDate || todayKey());
    $('#fSymbol').value = trade ? trade.symbol : (pre.symbol || '');
    $('#fQty').value = trade ? trade.qty : (pre.qty != null ? pre.qty : '');
    $('#fFees').value = trade ? trade.fees : (pre.fees != null ? pre.fees : 0);
    $('#fEntry').value = trade ? trade.entry : (pre.entry != null ? pre.entry : '');
    $('#fExit').value = trade ? trade.exit : (pre.exit != null ? pre.exit : '');
    $('#fStop').value = trade ? (trade.stop || '') : (pre.stop != null && pre.stop !== '' ? pre.stop : '');
    $('#fTarget').value = trade ? (trade.target || '') : (pre.target != null && pre.target !== '' ? pre.target : '');
    $('#fFollowedPlan').checked = trade ? trade.followedPlan === true : pre.followedPlan === true;
    $('#fNoRevenge').checked = trade ? trade.noRevenge === true : pre.noRevenge === true;
    $('#fSetup').value = trade ? trade.setup : (pre.setup || '');
    $('#fNews').value = trade ? trade.news : (pre.news || '');
    $('#fNotes').value = trade ? trade.notes : (pre.notes || '');
    refreshFundedSelect(trade ? trade.fundedId : (pre.fundedId || ''));
    $('#btnDeleteTrade').hidden = !trade;

    updateSideButtons();
    updatePnlPreview();
    openModal($('#tradeModal'));
    setTimeout(() => {
      const symbolInput = $('#fSymbol');
      symbolInput.focus();
      symbolInput.select();
    }, 60);
  }

  function closeTradeModal() {
    closeModal($('#tradeModal'));
    editingId = null;
    $('#tradeForm').reset();
    if (lastFocused && typeof lastFocused.focus === 'function' && document.contains(lastFocused)) {
      lastFocused.focus({ preventScroll: true });
    }
    lastFocused = null;
  }

  function openModal(el) {
    el.hidden = false;
    document.body.classList.add('modal-open');
  }

  function closeModal(el) {
    el.hidden = true;
    if ($$('.modal-backdrop').every(modal => modal.hidden)) {
      document.body.classList.remove('modal-open');
    }
  }

  function updateSideButtons() {
    $$('#sideToggle .seg-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.side === formSide);
      btn.setAttribute('aria-pressed', btn.dataset.side === formSide ? 'true' : 'false');
    });
  }

  function previewEquity() {
    const capital = Math.max(0, Number(state.settings.capital) || 0);
    if (editingId) {
      const row = riskContext().map.get(editingId);
      if (row) return row.equityBefore;
    }
    let equity = capital;
    for (const trade of state.trades) {
      if (trade.id !== editingId) equity += tradePnl(trade);
    }
    return round2(equity);
  }

  function updateRiskPreview() {
    const statusEl = $('#riskStatus');
    if (!statusEl) return;
    const qty = parseFloat($('#fQty').value);
    const entry = parseFloat($('#fEntry').value);
    const stop = parseFloat($('#fStop').value);
    const target = parseFloat($('#fTarget').value);
    const warning = $('#riskWarning');
    const riskAmountEl = $('#riskAmount');
    const riskPctHint = $('#riskPctHint');
    const rrEl = $('#riskRR');
    const rrHint = $('#riskRRHint');
    const maxQtyEl = $('#riskMaxQty');
    const limitHint = $('#riskLimitHint');

    const equity = previewEquity();
    const maxRiskAmount = equity * (state.settings.maxRiskPct / 100);
    const hasEntry = Number.isFinite(entry) && entry > 0;
    const hasQty = Number.isFinite(qty) && qty > 0;
    const hasStop = Number.isFinite(stop) && stop > 0;
    const hasTarget = Number.isFinite(target) && target > 0;
    const stopWrongSide = hasEntry && hasStop && (formSide === 'long' ? stop >= entry : stop <= entry);
    const targetWrongSide = hasEntry && hasTarget && (formSide === 'long' ? target <= entry : target >= entry);
    const riskPerUnit = hasEntry && hasStop && !stopWrongSide ? Math.abs(entry - stop) : 0;
    const rewardPerUnit = hasEntry && hasTarget && !targetWrongSide ? Math.abs(target - entry) : 0;
    const riskAmount = riskPerUnit > 0 && hasQty ? round2(riskPerUnit * qty) : null;
    const riskPct = riskAmount !== null && equity > 0 ? (riskAmount / equity) * 100 : null;
    const maxQty = riskPerUnit > 0 && maxRiskAmount > 0 ? Math.floor(maxRiskAmount / riskPerUnit) : null;

    riskAmountEl.textContent = riskAmount === null ? '—' : money(riskAmount);
    riskPctHint.textContent = riskPct !== null
      ? `${pctLabel(riskPct, 2)} of ${money(equity)} equity`
      : riskAmount !== null ? 'Set starting capital in Settings' : 'Enter a stop-loss';

    if (rewardPerUnit > 0 && riskPerUnit > 0) {
      rrEl.textContent = `${(rewardPerUnit / riskPerUnit).toFixed(2)} : 1`;
      rrHint.textContent = 'Target distance ÷ stop distance';
    } else {
      rrEl.textContent = '—';
      rrHint.textContent = targetWrongSide ? 'Target is on the wrong side' : 'Add a target';
    }

    if (maxQty !== null) {
      maxQtyEl.textContent = qtyFmt(maxQty);
      limitHint.textContent = `Max at ${pctLabel(state.settings.maxRiskPct, 2)} · ${money(maxRiskAmount)}`;
    } else if (hasStop || stopWrongSide) {
      maxQtyEl.textContent = '—';
      limitHint.textContent = 'Set starting capital in Settings';
    } else {
      maxQtyEl.textContent = '—';
      limitHint.textContent = state.settings.capital > 0 ? 'Add entry & stop-loss' : 'Set capital in Settings';
    }

    let tone = '';
    let message = '';
    if (!hasEntry || !hasStop) {
      statusEl.textContent = hasEntry ? 'No stop recorded' : 'Add entry & stop';
    } else if (stopWrongSide) {
      statusEl.textContent = 'Stop is on the wrong side';
      tone = 'neg';
      message = formSide === 'long'
        ? 'For a long trade the stop-loss must be below the entry price.'
        : 'For a short trade the stop-loss must be above the entry price.';
    } else if (equity <= 0) {
      statusEl.textContent = 'No starting capital';
      tone = 'neg';
      message = 'Add a starting capital in Settings to turn this risk amount into a percentage.';
    } else if (riskPct !== null && riskPct > state.settings.maxRiskPct + 0.0001) {
      statusEl.textContent = 'Above your risk limit';
      tone = 'neg';
      message = maxQty
        ? `This trade risks ${pctLabel(riskPct, 2)} of equity; your cap is ${pctLabel(state.settings.maxRiskPct, 2)}. Reduce quantity to ${qtyFmt(maxQty)} or less.`
        : `This stop is too wide for your ${pctLabel(state.settings.maxRiskPct, 2)} cap — even 1 unit risks more than the limit. Tighten the stop or skip the trade.`;
    } else if (riskPct !== null) {
      statusEl.textContent = 'Within your risk limit';
      tone = 'pos';
      message = hasQty
        ? `Risking ${pctLabel(riskPct, 2)} against a ${pctLabel(state.settings.maxRiskPct, 2)} cap. Max quantity for this stop is ${qtyFmt(maxQty || 0)}.`
        : 'Enter quantity to see the position risk in money terms.';
    } else {
      statusEl.textContent = 'Enter quantity';
    }

    if (warning) {
      warning.hidden = !message;
      warning.textContent = message;
    }
    statusEl.className = tone;
  }

  function updatePnlPreview() {
    updateRiskPreview();
    const valueEl = $('#pnlValue');
    const formulaEl = $('#pnlFormula');
    const qty = parseFloat($('#fQty').value);
    const entry = parseFloat($('#fEntry').value);
    const exit = parseFloat($('#fExit').value);
    const fees = parseFloat($('#fFees').value) || 0;

    if (!Number.isFinite(qty) || !Number.isFinite(entry) || !Number.isFinite(exit) || qty <= 0 || entry <= 0 || exit <= 0) {
      valueEl.textContent = '—';
      valueEl.className = 'flat';
      formulaEl.textContent = 'Enter quantity, entry and exit';
      return;
    }
    const gross = (formSide === 'long' ? exit - entry : entry - exit) * qty;
    const net = round2(gross - fees);
    const risk = $('#fStop').value ? Number($('#fStop').value) : 0;
    const target = $('#fTarget').value ? Number($('#fTarget').value) : 0;
    const rPerUnit = risk > 0 && (formSide === 'long' ? risk < entry : risk > entry) ? Math.abs(entry - risk) : 0;
    const rMultiple = rPerUnit > 0 && qty > 0 ? net / (rPerUnit * qty) : null;
    const rr = rPerUnit > 0 && target > 0 && (formSide === 'long' ? target > entry : target < entry)
      ? Math.abs(target - entry) / rPerUnit
      : null;

    valueEl.textContent = money(net, { sign: true });
    valueEl.className = pnlClass(net);
    formulaEl.textContent = `${money(gross, { sign: true })} gross − ${money(fees)} fees` +
      (rMultiple === null ? '' : ` · ${rLabel(rMultiple)} at planned risk`) +
      (rr === null ? '' : ` · ${rr.toFixed(2)}R planned target`);
  }

  function saveTrade(e) {
    e.preventDefault();
    const form = $('#tradeForm');
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }

    const date = $('#fDate').value;
    const symbol = $('#fSymbol').value.trim().toUpperCase().slice(0, 20);
    const qty = Number($('#fQty').value);
    const entry = Number($('#fEntry').value);
    const exit = Number($('#fExit').value);
    const fees = Number($('#fFees').value) || 0;
    const stopInput = Number($('#fStop').value);
    const targetInput = Number($('#fTarget').value);
    const stop = Number.isFinite(stopInput) && stopInput > 0 ? round2(stopInput) : 0;
    const target = Number.isFinite(targetInput) && targetInput > 0 ? round2(targetInput) : 0;

    if (!isValidKey(date) || !symbol || !(qty > 0) || !(entry > 0) || !(exit > 0) || fees < 0) {
      toast('Please check the trade details.', 'error');
      return;
    }
    if (stop && ((formSide === 'long' && stop >= entry) || (formSide === 'short' && stop <= entry))) {
      toast('Stop-loss is on the wrong side of the entry.', 'error');
      $('#fStop').focus();
      return;
    }
    if (target && ((formSide === 'long' && target <= entry) || (formSide === 'short' && target >= entry))) {
      toast('Target is on the wrong side of the entry.', 'error');
      $('#fTarget').focus();
      return;
    }

    const now = new Date().toISOString();
    const setup = $('#fSetup').value.trim().slice(0, 40);
    const news = $('#fNews').value.trim().slice(0, 400);
    const notes = $('#fNotes').value.trim().slice(0, 600);
    const followedPlan = $('#fFollowedPlan').checked;
    const noRevenge = $('#fNoRevenge').checked;
    const fundedInput = $('#fFunded').value;
    const fundedId = state.funded.some(acc => acc.id === fundedInput) ? fundedInput : '';

    if (editingId) {
      const trade = state.trades.find(t => t.id === editingId);
      if (trade) {
        Object.assign(trade, {
          date, symbol, side: formSide, qty, entry, exit, stop, target,
          fees: round2(fees), followedPlan, noRevenge, fundedId, setup, news, notes, updatedAt: now
        });
      }
      closeTradeModal();
      saveState();
      state.ui.selectedDate = date;
      state.ui.calMonth = startOfMonth(parseKey(date));
      render();
      toast('Trade updated');
    } else {
      state.trades.push({
        id: uid(), date, symbol, side: formSide, qty, entry, exit, stop, target,
        fees: round2(fees), followedPlan, noRevenge, fundedId, setup, news, notes, createdAt: now, updatedAt: now
      });
      closeTradeModal();
      saveState();
      state.ui.selectedDate = date;
      state.ui.calMonth = startOfMonth(parseKey(date));
      render();
      toast('Trade added');
    }
  }

  /* ============================== confirm + toast ============================== */
  function askConfirm({ title, text, confirmLabel = 'Confirm', danger = false, onConfirm }) {
    $('#confirmTitle').textContent = title;
    $('#confirmText').textContent = text;
    const ok = $('#confirmOk');
    ok.textContent = confirmLabel;
    ok.className = 'btn ' + (danger ? 'danger' : 'primary');
    confirmCallback = onConfirm;
    openModal($('#confirmModal'));
    setTimeout(() => ok.focus(), 60);
  }

  function closeConfirm() {
    closeModal($('#confirmModal'));
    confirmCallback = null;
  }

  function runConfirm() {
    const fn = confirmCallback;
    closeModal($('#confirmModal'));
    confirmCallback = null;
    if (typeof fn === 'function') fn();
  }

  function toast(message, tone = '') {
    const el = $('#toast');
    $('#toastText').textContent = message;
    el.classList.toggle('error', tone === 'error');
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function confirmDeleteTrade(id) {
    const trade = state.trades.find(t => t.id === id);
    if (!trade) return;
    const p = tradePnl(trade);
    askConfirm({
      title: 'Delete this trade?',
      text: `${trade.symbol} · ${fmtDateLong(trade.date)} · ${money(p, { sign: true })}. This cannot be undone.`,
      confirmLabel: 'Delete trade',
      danger: true,
      onConfirm: () => {
        state.trades = state.trades.filter(t => t.id !== id);
        if (!$('#tradeModal').hidden) closeTradeModal();
        saveState();
        render();
        toast('Trade deleted');
      }
    });
  }

  /* ============================== data actions ============================== */
  function handleAction(action, dataset) {
    switch (action) {
      case 'new':
        openTradeModal(null, dataset.date || state.ui.selectedDate);
        break;
      case 'new-funded':
        openFundedModal();
        break;
      case 'demo':
        loadDemo();
        break;
      case 'export-json':
        exportJson();
        break;
      case 'export-csv':
        exportCsv();
        break;
      case 'import':
        $('#importFile').click();
        break;
      case 'reset':
        resetJournal();
        break;
      case 'logout':
        logout();
        break;
      case 'delete-account':
        deleteAccount();
        break;
      case 'new-news':
        switchView('news');
        setTimeout(() => { const field = $('#nTitle'); if (field) field.focus(); }, 80);
        break;
      case 'clear-filters':
        clearFilters();
        break;
      default:
        break;
    }
  }

  function clearFilters() {
    state.ui.filters = { search: '', month: 'all', side: 'all', result: 'all' };
    $('#tradeSearch').value = '';
    $('#filterSide').value = 'all';
    $('#filterResult').value = 'all';
    refreshMonthOptions();
    $('#filterMonth').value = 'all';
    renderTradesTable();
  }

  function downloadFile(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  }

  function exportJson() {
    const payload = {
      app: 'TradeLog',
      version: 3,
      exportedAt: new Date().toISOString(),
      settings: { ...state.settings },
      trades: state.trades,
      news: state.news,
      funded: state.funded
    };
    downloadFile(`tradelog-backup-${todayKey()}.json`, JSON.stringify(payload, null, 2), 'application/json');
    toast('JSON backup downloaded');
  }

  function csvCell(value) {
    const s = String(value ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function exportCsv() {
    if (!state.trades.length) {
      toast('No trades to export yet.', 'error');
      return;
    }
    const rows = [['Date', 'Symbol', 'Side', 'Quantity', 'Entry', 'Exit', 'Stop', 'Target', 'Fees', 'Net P&L', 'Risk Amount', 'Risk %', 'R Multiple', 'Followed Plan', 'No Revenge', 'Setup', 'News', 'Notes', 'Funded Account']];
    const context = riskContext();
    sortedTrades('asc').forEach(t => {
      const row = context.map.get(t.id);
      const funded = t.fundedId ? fundedAccountById(t.fundedId) : null;
      rows.push([
        t.date, t.symbol, t.side, t.qty, t.entry, t.exit,
        t.stop || '', t.target || '', t.fees, tradePnl(t),
        row && row.riskAmount ? row.riskAmount : '',
        row && row.riskPct !== null ? row.riskPct.toFixed(2) : '',
        row && row.r !== null ? row.r.toFixed(3) : '',
        t.followedPlan === null ? '' : t.followedPlan ? 'Yes' : 'No',
        t.noRevenge === null ? '' : t.noRevenge ? 'Yes' : 'No',
        t.setup, t.news, t.notes,
        funded ? (funded.label || funded.firm) : ''
      ]);
    });
    const csv = '\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
    downloadFile(`tradelog-trades-${todayKey()}.csv`, csv, 'text/csv;charset=utf-8');
    toast('CSV exported');
  }

  async function handleImportFile(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const rawTrades = Array.isArray(data) ? data : (data && Array.isArray(data.trades) ? data.trades : null);
      if (!rawTrades) throw new Error('No trades array found');
      const imported = rawTrades.map(sanitizeTrade).filter(Boolean);
      if (!imported.length) throw new Error('No valid trades found');
      const importedSettings = data && data.settings && typeof data.settings === 'object'
        ? sanitizeSettings(data.settings)
        : { ...state.settings };
      const importedNews = Array.isArray(data) ? state.news.slice() : (Array.isArray(data.news) ? data.news.map(sanitizeNews).filter(Boolean) : []);
      const importedFunded = Array.isArray(data) ? [] : (Array.isArray(data.funded) ? data.funded.map(sanitizeFundedAccount).filter(Boolean) : []);

      askConfirm({
        title: 'Import backup?',
        text: `This replaces your current journal (${state.trades.length} trade${state.trades.length === 1 ? '' : 's'}, ${state.news.length} note${state.news.length === 1 ? '' : 's'}, ${state.funded.length} funded account${state.funded.length === 1 ? '' : 's'}) with ${imported.length} imported trade${imported.length === 1 ? '' : 's'}, ${importedNews.length} note${importedNews.length === 1 ? '' : 's'} and ${importedFunded.length} funded account${importedFunded.length === 1 ? '' : 's'}. It also restores the risk rules saved in the backup. Export a backup first if you need the current data.`,
        confirmLabel: 'Import & replace',
        onConfirm: () => {
          state.trades = imported;
          state.news = importedNews;
          state.funded = importedFunded;
          unlinkMissingFundedTrades();
          activeFundedId = null;
          editingFundedId = null;
          const user = currentAccount();
          state.settings = importedSettings;
          if (!state.settings.name && user) state.settings.name = user.name;
          applyTheme(state.settings.theme);
          if (user && state.settings.name && state.settings.name !== user.name) {
            user.name = state.settings.name;
            saveAccounts();
          }
          clearFilters();
          saveState();
          const now = new Date();
          state.ui.selectedDate = dateKey(now);
          state.ui.calMonth = startOfMonth(now);
          render();
          toast(`${imported.length} trade${imported.length === 1 ? '' : 's'} imported`);
        }
      });
    } catch (err) {
      console.warn('TradeLog: import failed', err);
      toast('That file is not a valid TradeLog backup.', 'error');
    } finally {
      $('#importFile').value = '';
    }
  }

  function makeDemoTrades() {
    const symbols = [
      { symbol: 'RELIANCE', price: 2960 },
      { symbol: 'TCS', price: 3890 },
      { symbol: 'INFY', price: 1640 },
      { symbol: 'HDFCBANK', price: 1710 },
      { symbol: 'ICICIBANK', price: 1290 },
      { symbol: 'SBIN', price: 845 },
      { symbol: 'TATAMOTORS', price: 790 },
      { symbol: 'ADANIENT', price: 2380 },
      { symbol: 'BHARTIARTL', price: 1620 },
      { symbol: 'LT', price: 3650 },
      { symbol: 'TITAN', price: 3320 },
      { symbol: 'BAJFINANCE', price: 6890 }
    ];
    const setups = [
      { name: 'Breakout', bias: 0.0012 },
      { name: 'Pullback', bias: 0.0015 },
      { name: 'Reversal', bias: -0.0018 },
      { name: 'Opening range', bias: 0.0004 },
      { name: 'VWAP bounce', bias: 0.0011 },
      { name: 'News play', bias: -0.0022 },
      { name: 'Scalp', bias: -0.0008 }
    ];
    const notes = [
      'Followed the plan and let the winner run.',
      'Entry was late — chased the move.',
      'Clean setup, managed risk well.',
      'Stopped out at the planned level.',
      'Good read on the opening range.',
      'Small size, wanted to test the setup.',
      'Held through the noise and it worked.',
      'Should have waited for confirmation.',
      ''
    ];
    const newsBySetup = {
      'News play': 'Traded the headline reaction. Spread widened and the first move was a trap.',
      Breakout: 'Sector was in play after a strong opening; watched the first 15-minute range.',
      Pullback: 'Waited for the pullback into VWAP instead of chasing the first spike.',
      Reversal: 'Index was extended; planned a reversal only if the last swing failed.',
      'Opening range': 'Opening range was clean, but volume was thin in the first hour.'
    };

    let seed = 987654321;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const capital = Math.max(10000, Number(state.settings.capital) || 100000);
    const today = new Date();
    const trades = [];
    for (let back = 70; back >= 0; back--) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back);
      const dow = d.getDay();
      if (dow === 0 || dow === 6) continue;
      if (rnd() > 0.6) continue;

      const roll = rnd();
      const count = roll > 0.9 ? 4 : roll > 0.76 ? 2 : 1;
      for (let k = 0; k < count; k++) {
        const pick = symbols[Math.floor(rnd() * symbols.length)];
        const setup = setups[Math.floor(rnd() * setups.length)];
        const side = rnd() > 0.34 ? 'long' : 'short';
        const entry = round2(pick.price * (0.94 + rnd() * 0.12));
        const hasStop = rnd() > 0.08;
        const stopPct = 0.006 + rnd() * 0.018;
        const stop = hasStop
          ? round2(side === 'long' ? entry * (1 - stopPct) : entry * (1 + stopPct))
          : 0;
        const rewardPct = stopPct * (1.2 + rnd() * 2.1);
        const target = hasStop
          ? round2(side === 'long' ? entry * (1 + rewardPct) : entry * (1 - rewardPct))
          : 0;

        const followedPlan = hasStop && rnd() > 0.12;
        const noRevenge = rnd() > 0.22;
        const riskBudget = capital * (0.0045 + rnd() * 0.007);
        const perShareRisk = Math.max(entry * (hasStop ? stopPct : 0.015), 0.01);
        const qty = Math.max(1, Math.floor(riskBudget / perShareRisk));

        let movePct = setup.bias + (rnd() - 0.5) * 0.052;
        if (!followedPlan) movePct -= 0.004;
        if (!noRevenge) movePct -= 0.003;
        const exit = round2(Math.max(0.01, side === 'long' ? entry * (1 + movePct) : entry * (1 - movePct)));
        const fees = Math.round(18 + rnd() * 55);
        const created = new Date(
          d.getFullYear(), d.getMonth(), d.getDate(),
          9, 20 + k * 47 + Math.floor(rnd() * 30)
        ).toISOString();
        trades.push({
          id: uid(),
          date: dateKey(d),
          symbol: pick.symbol,
          side,
          qty,
          entry,
          exit,
          stop,
          target,
          fees,
          followedPlan,
          noRevenge,
          setup: setup.name,
          news: newsBySetup[setup.name] || '',
          notes: notes[Math.floor(rnd() * notes.length)],
          createdAt: created,
          updatedAt: created
        });
      }
    }
    return trades;
  }

  function makeDemoNews() {
    const now = new Date();
    const ago = days => {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
      return dateKey(d);
    };
    const stamp = new Date().toISOString();
    return [
      {
        id: 'n_' + uid().slice(2),
        date: ago(0),
        title: 'RBI holds repo rate; banks stay in focus',
        impact: 'watch',
        source: 'Demo note',
        link: '',
        details: 'Rate-sensitive names may stay active. Do not chase the first spike; wait for the opening range to settle.',
        createdAt: stamp
      },
      {
        id: 'n_' + uid().slice(2),
        date: ago(2),
        title: 'Crude cools, paints and airlines get relief',
        impact: 'positive',
        source: 'Demo note',
        link: '',
        details: 'Lower input costs help margins. Watch whether the move holds after the first hour.',
        createdAt: stamp
      },
      {
        id: 'n_' + uid().slice(2),
        date: ago(4),
        title: 'IT drags as US yields rise',
        impact: 'negative',
        source: 'Demo note',
        link: '',
        details: 'Avoid forcing longs in a weak sector. Let the setup come to the stop, not the other way around.',
        createdAt: stamp
      }
    ];
  }

  function loadDemo() {
    const demo = makeDemoTrades();
    if (!demo.length) return;
    const demoNews = state.news.length ? [] : makeDemoNews();
    const add = () => {
      state.trades.push(...demo);
      if (demoNews.length) state.news.push(...demoNews);
      saveState();
      const last = demo[demo.length - 1];
      if (last) {
        state.ui.selectedDate = last.date;
        state.ui.calMonth = startOfMonth(parseKey(last.date));
      }
      render();
      toast(`${demo.length} demo trades${demoNews.length ? ` and ${demoNews.length} notes` : ''} added`);
    };
    if (state.trades.length) {
      askConfirm({
        title: 'Add demo trades?',
        text: `${demo.length} sample trades will be added alongside your ${state.trades.length} existing trade${state.trades.length === 1 ? '' : 's'}. You can delete them anytime.`,
        confirmLabel: 'Add demo trades',
        onConfirm: add
      });
    } else {
      add();
    }
  }

  function resetJournal() {
    const user = currentAccount();
    if (!user) return;
    askConfirm({
      title: 'Reset your journal?',
      text: `This permanently deletes all ${state.trades.length} trade${state.trades.length === 1 ? '' : 's'}, ${state.news.length} note${state.news.length === 1 ? '' : 's'}, ${state.funded.length} funded account${state.funded.length === 1 ? '' : 's'} and resets the risk rules for @${user.username}. Your account and password stay. Export a backup first if you need one.`,
      confirmLabel: 'Delete all data',
      danger: true,
      onConfirm: () => {
        state.trades = [];
        state.news = [];
        state.funded = [];
        activeFundedId = null;
        editingFundedId = null;
        state.settings = defaultSettings();
        state.settings.name = user.name;
        applyTheme(state.settings.theme);
        try { localStorage.removeItem(accountStorageKey(user.id)); } catch (_) { /* ignore */ }
        clearFilters();
        const now = new Date();
        state.ui.selectedDate = dateKey(now);
        state.ui.calMonth = startOfMonth(now);
        render();
        toast('Journal reset');
      }
    });
  }

  /* ============================== events ============================== */
  function onDocumentClick(e) {
    const target = e.target;
    if (!(target instanceof Element)) return;

    const authTabEl = target.closest('[data-auth-tab]');
    if (authTabEl) {
      setAuthMode(authTabEl.dataset.authTab);
      return;
    }
    const themeEl = target.closest('[data-theme-choice]');
    if (themeEl) {
      setTheme(themeEl.dataset.themeChoice);
      return;
    }
    const navEl = target.closest('[data-view]');
    if (navEl) {
      switchView(navEl.dataset.view);
      return;
    }
    const actionEl = target.closest('[data-action]');
    if (actionEl) {
      handleAction(actionEl.dataset.action, actionEl.dataset);
      return;
    }
    const gotoEl = target.closest('[data-goto]');
    if (gotoEl) {
      switchView(gotoEl.dataset.goto);
      return;
    }
    const editEl = target.closest('[data-edit]');
    if (editEl) {
      openTradeModal(editEl.dataset.edit);
      return;
    }
    const deleteEl = target.closest('[data-delete]');
    if (deleteEl) {
      confirmDeleteTrade(deleteEl.dataset.delete);
      return;
    }
    const deleteNewsEl = target.closest('[data-delete-news]');
    if (deleteNewsEl) {
      confirmDeleteNews(deleteNewsEl.dataset.deleteNews);
      return;
    }
    const openFundedEl = target.closest('[data-open-funded]');
    if (openFundedEl) {
      openFundedJournal(openFundedEl.dataset.openFunded);
      return;
    }
    const editFundedEl = target.closest('[data-edit-funded]');
    if (editFundedEl) {
      const id = editFundedEl.dataset.editFunded;
      const journalOpen = !$('#fundedJournalModal').hidden;
      if (journalOpen) closeModal($('#fundedJournalModal'));
      openFundedModal(id, journalOpen ? id : null);
      return;
    }
    const deleteFundedEl = target.closest('[data-delete-funded]');
    if (deleteFundedEl) {
      confirmDeleteFundedAccount(deleteFundedEl.dataset.deleteFunded);
      return;
    }
    const deleteEntryEl = target.closest('[data-delete-entry]');
    if (deleteEntryEl) {
      confirmDeleteFundedEntry(deleteEntryEl.dataset.deleteEntry);
      return;
    }
    const dateEl = target.closest('[data-date]');
    if (dateEl) {
      selectDate(dateEl.dataset.date);
    }
  }

  function onKeydown(e) {
    if (e.key !== 'Escape') return;
    if (!$('#confirmModal').hidden) {
      closeConfirm();
      return;
    }
    if (!$('#tradeModal').hidden) {
      closeTradeModal();
      return;
    }
    if (!$('#fundedModal').hidden) {
      closeFundedModal();
      return;
    }
    if (!$('#fundedJournalModal').hidden) closeFundedJournal();
  }

  function bindEvents() {
    document.addEventListener('click', onDocumentClick);
    document.addEventListener('keydown', onKeydown);
    window.addEventListener('hashchange', () => {
      if (currentAccount()) switchView(location.hash.replace(/^#/, ''), false);
    });

    $('#loginForm').addEventListener('submit', submitLogin);
    $('#signupForm').addEventListener('submit', submitSignup);
    $('#passwordForm').addEventListener('submit', changePassword);
    $('#newsForm').addEventListener('submit', handleNewsSubmit);

    $('#fundedForm').addEventListener('submit', saveFundedAccount);
    $('#fundedModalClose').addEventListener('click', () => closeFundedModal());
    $('#fundedModalCancel').addEventListener('click', () => closeFundedModal());
    $('#btnDeleteFunded').addEventListener('click', () => {
      if (editingFundedId) confirmDeleteFundedAccount(editingFundedId);
    });
    $('#fundedModal').addEventListener('click', e => {
      if (e.target === e.currentTarget) closeFundedModal();
    });
    $('#fjForm').addEventListener('submit', saveFundedEntry);
    $('#fjClose').addEventListener('click', closeFundedJournal);
    $('#fundedJournalModal').addEventListener('click', e => {
      if (e.target === e.currentTarget) closeFundedJournal();
    });

    $('#btnNewTrade').addEventListener('click', () => openTradeModal(null));
    $('#btnThemeQuick').addEventListener('click', () => {
      setTheme(normalizeTheme(state.settings.theme) === 'red' ? 'white' : 'red');
    });
    $('#btnExport').addEventListener('click', exportJson);
    $('#btnImport').addEventListener('click', () => $('#importFile').click());

    $('#calPrev').addEventListener('click', () => moveMonth(-1));
    $('#calNext').addEventListener('click', () => moveMonth(1));
    $('#calToday').addEventListener('click', () => {
      const now = new Date();
      state.ui.calMonth = startOfMonth(now);
      state.ui.selectedDate = dateKey(now);
      renderCalendar();
    });

    $('#tradeSearch').addEventListener('input', e => {
      state.ui.filters.search = e.target.value;
      renderTradesTable();
    });
    $('#filterMonth').addEventListener('change', e => {
      state.ui.filters.month = e.target.value;
      renderTradesTable();
    });
    $('#filterSide').addEventListener('change', e => {
      state.ui.filters.side = e.target.value;
      renderTradesTable();
    });
    $('#filterResult').addEventListener('change', e => {
      state.ui.filters.result = e.target.value;
      renderTradesTable();
    });
    $('#clearFilters').addEventListener('click', clearFilters);

    $('#setName').addEventListener('change', e => {
      const user = currentAccount();
      const next = e.target.value.trim().slice(0, 40) || (user ? user.username : '');
      state.settings.name = next;
      if (user && user.name !== next) {
        user.name = next;
        saveAccounts();
      }
      saveState();
      renderTopbar();
      renderAccount();
    });
    $('#setCurrency').addEventListener('change', e => {
      if (!CURRENCIES[e.target.value]) return;
      state.settings.currency = e.target.value;
      saveState();
      render();
    });

    const riskFields = [
      ['#setCapital', 'capital', 0, 1e12, false],
      ['#setMaxRisk', 'maxRiskPct', 0.1, 100, false],
      ['#setMaxDaily', 'maxDailyLossPct', 0.5, 100, false],
      ['#setMaxTrades', 'maxTradesPerDay', 1, 50, true]
    ];
    riskFields.forEach(([sel, key, min, max, int]) => {
      $(sel).addEventListener('change', e => {
        const raw = Number(e.target.value);
        if (!Number.isFinite(raw) || raw < min || raw > max) {
          toast('That risk rule is outside the allowed range.', 'error');
          renderSettings();
          return;
        }
        state.settings[key] = int ? Math.round(raw) : round2(raw);
        saveState();
        render();
      });
    });

    $('#tradeForm').addEventListener('submit', saveTrade);
    $('#tradeModalClose').addEventListener('click', closeTradeModal);
    $('#tradeModalCancel').addEventListener('click', closeTradeModal);
    $('#btnDeleteTrade').addEventListener('click', () => {
      if (editingId) confirmDeleteTrade(editingId);
    });
    ['#fQty', '#fEntry', '#fExit', '#fFees', '#fStop', '#fTarget'].forEach(sel => {
      $(sel).addEventListener('input', updatePnlPreview);
    });
    $('#sideToggle').addEventListener('click', e => {
      const btn = e.target.closest('[data-side]');
      if (!btn) return;
      formSide = btn.dataset.side;
      updateSideButtons();
      updatePnlPreview();
    });

    $('#confirmCancel').addEventListener('click', closeConfirm);
    $('#confirmOk').addEventListener('click', runConfirm);

    $('#tradeModal').addEventListener('click', e => {
      if (e.target === e.currentTarget) closeTradeModal();
    });
    $('#confirmModal').addEventListener('click', e => {
      if (e.target === e.currentTarget) closeConfirm();
    });

    $('#importFile').addEventListener('change', e => {
      handleImportFile(e.target.files && e.target.files[0]);
    });

    const canvas = $('#equityChart');
    canvas.addEventListener('pointermove', onChartMove);
    canvas.addEventListener('pointerleave', clearChartHover);

    const compactQuery = window.matchMedia('(max-width: 640px)');
    const onCompactChange = () => {
      if (state.ui.view === 'calendar') renderCalendar();
    };
    if (typeof compactQuery.addEventListener === 'function') compactQuery.addEventListener('change', onCompactChange);
    else if (typeof compactQuery.addListener === 'function') compactQuery.addListener(onCompactChange);

    if (window.ResizeObserver) {
      const observer = new ResizeObserver(() => {
        if (state.ui.view !== 'dashboard') return;
        drawEquityChart();
        drawSkillsRadar();
      });
      observer.observe($('#equityWrap'));
      const radarWrap = $('#skillsRadar') ? $('#skillsRadar').parentElement : null;
      if (radarWrap) observer.observe(radarWrap);
    } else {
      window.addEventListener('resize', () => {
        if (state.ui.view !== 'dashboard') return;
        drawEquityChart();
        drawSkillsRadar();
      });
    }
  }

  /* ============================== init ============================== */
  function init() {
    loadAccounts();
    bindEvents();
    if (window.TradeChart) {
      window.TradeChart.init({
        getAccountId: () => activeUserId || '',
        getTrades: () => state.trades.map(t => ({ ...t })),
        getSettings: () => ({ ...state.settings }),
        openNewTrade: preset => openTradeModal(null, (preset && preset.date) || null, preset || null),
        openTrade: id => openTradeModal(id),
        toast: (message, tone) => toast(message, tone),
        money: (value, opts) => money(value, opts)
      });
    }
    let bootTheme = 'white';
    try { bootTheme = normalizeTheme(localStorage.getItem(THEME_KEY)); } catch (_) { /* ignore */ }
    applyTheme(bootTheme, { persist: false });
    let sessionId = null;
    try { sessionId = localStorage.getItem(SESSION_KEY); } catch (_) { /* ignore */ }
    const signedIn = sessionId ? accounts.users.find(user => user.id === sessionId) : null;
    if (signedIn) {
      setActiveUser(signedIn.id);
      loadUserJournal();
      resetUiState();
      applyTheme(state.settings.theme);
      showApp();
    } else {
      setActiveUser(null);
      showAuth(accounts.users.length ? 'login' : 'signup');
    }
  }

  init();
})();



