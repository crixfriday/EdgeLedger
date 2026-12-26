import { calculateTradeMetrics } from './math.js';

const PREFS_KEY = 'edgeledger_prefs_v1';
const DEV_KEY = 'edgeledger_dev_v1';

const DEFAULT_PREFERENCES = {
  preset: 'standard',
  showBars: true,
  showProfitFactor: true,
  showRiskReward: 'auto',
  showDrawdown: true,
  showExpectancy: true,
  dateStyle: 'compact'
};

const DEFAULT_DEV_MODE = {
  enabled: false,
  tradeCount: 36,
  winRate: 58,
  daysSpan: 75,
  startingBalance: 10000,
  includeStrategies: true,
  includeRiskData: true,
  seed: 42
};

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return { ...fallback };
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return { ...fallback };
  }
}

function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage errors
  }
}

function createRng(seed = 42) {
  let s = (Number(seed) || 42) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const SAMPLE_STRATEGIES = [
  {
    id: 'dev-strat-1',
    name: 'NY Open Breakout',
    color: '#3b82f6',
    status: 'ACTIVE',
    description: 'Breakout and retest of opening range structure.',
    markets: ['Futures', 'Stocks'],
    timeframes: ['5m', '15m'],
    entryConditions: ['Clean opening range established', 'Displacement candle closes outside', 'Retest holds level'],
    checklist: ['Checked USD news calendar', 'Fixed 1% risk size', 'Target at least 1:2 R:R'],
    rules: [{ category: 'Risk', text: 'Max 2 trades per session.' }],
    tags: ['ny-open', 'breakout', 'a-plus']
  },
  {
    id: 'dev-strat-2',
    name: 'Liquidity Sweep Reversal',
    color: '#8b5cf6',
    status: 'ACTIVE',
    description: 'Enter after key high/low stops are swept and structure shifts.',
    markets: ['Futures', 'Crypto', 'Forex'],
    timeframes: ['1m', '5m', '15m'],
    entryConditions: ['Session high/low swept', 'Market structure shift confirmed', 'Pullback into value zone'],
    checklist: ['Higher timeframe bias clear', 'Stop placed beyond sweep extreme'],
    rules: [{ category: 'Entry', text: 'Wait for candle close confirmation.' }],
    tags: ['liquidity', 'reversal', 'session']
  },
  {
    id: 'dev-strat-3',
    name: 'Trend Pullback',
    color: '#10b981',
    status: 'ACTIVE',
    description: 'Join established higher timeframe trend on controlled pullbacks.',
    markets: ['Crypto', 'Stocks', 'Forex'],
    timeframes: ['15m', '1H', '4H'],
    entryConditions: ['Clear directional trend', 'Pullback into moving average or swing zone'],
    checklist: ['No major resistance directly ahead', 'Risk defined before entry'],
    rules: [{ category: 'Exit', text: 'Scale 50% at prior swing.' }],
    tags: ['trend', 'pullback', 'swing']
  },
  {
    id: 'dev-strat-4',
    name: 'Range Mean Reversion',
    color: '#f59e0b',
    status: 'TESTING',
    description: 'Fade overextended moves at clear consolidation range boundaries.',
    markets: ['Crypto', 'Forex'],
    timeframes: ['15m', '1H'],
    entryConditions: ['Flat range confirmed', 'Exhaustion wick at range edge'],
    checklist: ['No breakout news catalyst', 'Target set at range midpoint'],
    rules: [{ category: 'Risk', text: 'Cut immediately on acceptance outside range.' }],
    tags: ['range', 'mean-reversion']
  }
];

const DEV_INSTRUMENTS = [
  { symbol: 'MNQ1!', market: 'Futures', base: 21250, qty: 2, move: 45, mult: 2, fee: 3.2, lev: 10 },
  { symbol: 'ES1!', market: 'Futures', base: 6030, qty: 1, move: 5.5, mult: 50, fee: 4.5, lev: 10 },
  { symbol: 'BTCUSDT', market: 'Crypto', base: 95200, qty: 0.25, move: 850, mult: 1, fee: 11.5, lev: 5 },
  { symbol: 'SOLUSDT', market: 'Crypto', base: 212, qty: 25, move: 7.5, mult: 1, fee: 6.4, lev: 3 },
  { symbol: 'EURUSD', market: 'Forex', base: 1.084, qty: 40000, move: 0.0038, mult: 1, fee: 7.0, lev: 20 },
  { symbol: 'XAUUSD', market: 'Forex', base: 2645, qty: 10, move: 16, mult: 1, fee: 6.0, lev: 10 },
  { symbol: 'NVDA', market: 'Stocks', base: 138, qty: 45, move: 4.2, mult: 1, fee: 1.5, lev: 1 },
  { symbol: 'AAPL', market: 'Stocks', base: 248, qty: 30, move: 3.6, mult: 1, fee: 1.2, lev: 1 }
];

const SESSION_HOURS_UTC = [2, 5, 9, 11, 14, 15, 16, 18, 20, 22];

function roundPrice(val, base) {
  if (base < 10) return Number(val.toFixed(4));
  if (base < 500) return Number(val.toFixed(2));
  return Number(val.toFixed(1));
}

export function generateTestDataset(cfg) {
  const count = Math.max(4, Math.min(200, Number(cfg.tradeCount) || 36));
  const winProb = Math.max(0.1, Math.min(0.95, (Number(cfg.winRate) || 58) / 100));
  const spanDays = Math.max(7, Math.min(365, Number(cfg.daysSpan) || 75));
  const useStrategies = Boolean(cfg.includeStrategies);
  const useRisk = Boolean(cfg.includeRiskData);
  const rand = createRng(cfg.seed || 42);

  const strategies = useStrategies ? SAMPLE_STRATEGIES.map((s) => ({ ...s })) : [];
  const trades = [];
  const now = Date.now();

  for (let i = 0; i < count; i++) {
    const inst = DEV_INSTRUMENTS[Math.floor(rand() * DEV_INSTRUMENTS.length)];
    const side = rand() > 0.45 ? 'LONG' : 'SHORT';
    const dir = side === 'LONG' ? 1 : -1;

    const progress = (count - i) / count;
    const dayOffset = Math.max(0.15, progress * spanDays - rand() * (spanDays / count));
    const dt = new Date(now - dayOffset * 86400000);
    const utcHour = SESSION_HOURS_UTC[Math.floor(rand() * SESSION_HOURS_UTC.length)];
    dt.setUTCHours(utcHour, Math.floor(rand() * 55), 0, 0);

    const entryPrice = roundPrice(inst.base * (0.97 + rand() * 0.06), inst.base);
    const qtyScale = 0.7 + rand() * 0.8;
    const totalQty =
      inst.qty < 1
        ? Number((inst.qty * qtyScale).toFixed(2))
        : Math.max(1, Math.round(inst.qty * qtyScale));

    const riskMove = inst.move * (0.65 + rand() * 0.75);
    const isWin = rand() < winProb;
    const rrMult = isWin ? 1.2 + rand() * 1.9 : -(0.65 + rand() * 0.5);
    const exitPrice = roundPrice(Math.max(0.0001, entryPrice + dir * riskMove * rrMult), inst.base);

    const isOpen = i === 0 && count >= 6;
    const isPartial = !isOpen && rand() < 0.14;

    const holdMins = isWin
      ? Math.round(25 + rand() * 240)
      : Math.round(12 + rand() * 95);
    const closedDt = new Date(dt.getTime() + holdMins * 60000);

    const entries = [{ price: entryPrice, qty: totalQty, fee: 0 }];
    let exits = [];

    if (!isOpen) {
      if (isPartial && totalQty >= 2) {
        const halfQty = Number((totalQty * 0.5).toFixed(2));
        exits = [{ price: exitPrice, qty: halfQty, fee: 0 }];
      } else if (isWin && totalQty >= 2 && rand() < 0.35) {
        const q1 = Number((totalQty * 0.5).toFixed(2));
        const q2 = Number((totalQty - q1).toFixed(2));
        const midPrice = roundPrice(entryPrice + dir * riskMove * (rrMult * 0.65), inst.base);
        exits = [
          { price: midPrice, qty: q1, fee: 0 },
          { price: exitPrice, qty: q2, fee: 0 }
        ];
      } else {
        exits = [{ price: exitPrice, qty: totalQty, fee: 0 }];
      }
    }

    const strat =
      useStrategies && rand() > 0.1
        ? strategies[Math.floor(rand() * strategies.length)]
        : null;

    const checkedConditions = strat
      ? strat.entryConditions.filter(() => rand() > (isWin ? 0.12 : 0.4))
      : [];
    const checkedChecklist = strat
      ? strat.checklist.filter(() => rand() > (isWin ? 0.15 : 0.45))
      : [];
    const totalChecks = strat ? strat.entryConditions.length + strat.checklist.length : 0;
    const compliancePct =
      totalChecks > 0
        ? Math.round(((checkedConditions.length + checkedChecklist.length) / totalChecks) * 100)
        : null;

    const stopLoss = useRisk ? roundPrice(entryPrice - dir * riskMove, inst.base) : null;
    const takeProfit = useRisk ? roundPrice(entryPrice + dir * riskMove * 2.2, inst.base) : null;

    trades.push({
      id: `dev-trade-${i + 1}`,
      entryMode: 'detailed',
      symbol: inst.symbol,
      market: inst.market,
      side,
      leverage: inst.lev,
      multiplier: inst.mult,
      stopLoss,
      takeProfit,
      fees: Number((inst.fee * (0.7 + rand() * 0.6)).toFixed(2)),
      openedAt: dt.toISOString().slice(0, 16),
      closedAt: isOpen ? null : closedDt.toISOString().slice(0, 16),
      strategyId: strat ? strat.id : null,
      strategyName: strat ? strat.name : null,
      checkedConditions,
      checkedChecklist,
      compliancePct,
      tags: strat ? strat.tags.slice(0, 2) : ['discretionary'],
      entries,
      exits,
      notes: isOpen
        ? 'Dev test open position.'
        : isWin
        ? 'Dev test winner — clean execution at planned level.'
        : 'Dev test loss — stopped out at invalidation.',
      screenshots: []
    });
  }

  trades.sort((a, b) => new Date(b.openedAt) - new Date(a.openedAt));
  return { trades, strategies };
}

const initialPreview = generateTestDataset({
  tradeCount: 16,
  winRate: 62,
  daysSpan: 45,
  startingBalance: 10000,
  includeStrategies: true,
  includeRiskData: true,
  seed: 108
});

export const PREVIEW_TRADES = initialPreview.trades;
export const PREVIEW_STRATEGIES = initialPreview.strategies;

const savedDev = loadJson(DEV_KEY, DEFAULT_DEV_MODE);
const initialDevData = generateTestDataset(savedDev);

export const state = {
  route: 'dashboard',
  sidebarCollapsed: false,
  timeframe: 'ALL',
  user: null,
  authReady: false,
  profile: {
    displayName: '',
    currency: 'USD',
    startingBalance: 0
  },
  trades: [],
  strategies: [],
  preferences: loadJson(PREFS_KEY, DEFAULT_PREFERENCES),
  devMode: savedDev,
  devTrades: initialDevData.trades,
  devStrategies: initialDevData.strategies,
  filters: {
    search: '',
    market: 'ALL',
    side: 'ALL',
    status: 'ALL',
    strategyId: 'ALL',
    tag: 'ALL'
  },
  strategyView: {
    mode: 'cards',
    search: '',
    status: 'ALL',
    sort: 'pnl'
  },
  analytics: {
    timeframe: 'ALL',
    market: 'ALL',
    strategyId: 'ALL',
    reportPeriod: 'daily',
    breakdownTab: 'strategy',
    customizeOpen: false
  }
};

const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notify() {
  for (const fn of listeners) fn(state);
}

export function setState(patch) {
  Object.assign(state, patch);
  notify();
}

export function setRoute(route) {
  state.route = route;
  notify();
}

export function setFilters(patch) {
  state.filters = { ...state.filters, ...patch };
  notify();
}

export function updatePreferences(patch) {
  state.preferences = {
    ...state.preferences,
    ...patch,
    preset: patch.preset || 'custom'
  };
  saveJson(PREFS_KEY, state.preferences);
  notify();
}

export function applyViewPreset(preset) {
  if (preset === 'simple') {
    state.preferences = {
      ...state.preferences,
      preset: 'simple',
      showBars: false,
      showProfitFactor: false,
      showRiskReward: 'off',
      showDrawdown: false,
      showExpectancy: false
    };
  } else if (preset === 'advanced') {
    state.preferences = {
      ...state.preferences,
      preset: 'advanced',
      showBars: true,
      showProfitFactor: true,
      showRiskReward: 'on',
      showDrawdown: true,
      showExpectancy: true
    };
  } else {
    state.preferences = {
      ...state.preferences,
      preset: 'standard',
      showBars: true,
      showProfitFactor: true,
      showRiskReward: 'auto',
      showDrawdown: true,
      showExpectancy: true
    };
  }
  saveJson(PREFS_KEY, state.preferences);
  notify();
}

export function updateDevMode(patch) {
  state.devMode = { ...state.devMode, ...patch };
  const generated = generateTestDataset(state.devMode);
  state.devTrades = generated.trades;
  state.devStrategies = generated.strategies;
  saveJson(DEV_KEY, state.devMode);
  notify();
}

export function regenerateDevData() {
  updateDevMode({ seed: Math.floor(Math.random() * 90000) + 100 });
}

export function isDevDataActive() {
  return Boolean(state.devMode?.enabled);
}

export function getStartingBalance() {
  if (state.devMode?.enabled) {
    return Math.max(0, Number(state.devMode.startingBalance) || 0);
  }
  if (!state.user) return 10000;
  return Math.max(0, Number(state.profile.startingBalance) || 0);
}

export function getActiveTrades() {
  if (state.devMode?.enabled) return state.devTrades;
  return state.user ? state.trades : PREVIEW_TRADES;
}

export function getActiveStrategies() {
  if (state.devMode?.enabled) return state.devStrategies;
  return state.user ? state.strategies : PREVIEW_STRATEGIES;
}

export function getStrategyById(id) {
  if (!id) return null;
  return getActiveStrategies().find((s) => s.id === id) || null;
}

export function getAllTags() {
  const tagSet = new Set();
  for (const s of getActiveStrategies()) {
    for (const tag of s.tags || []) {
      if (tag) tagSet.add(tag);
    }
  }
  for (const t of getActiveTrades()) {
    for (const tag of t.tags || []) {
      if (tag) tagSet.add(tag);
    }
  }
  return Array.from(tagSet).sort((a, b) => a.localeCompare(b));
}

export function getFilteredTrades() {
  const { search, market, side, status, strategyId, tag } = state.filters;
  const term = search.trim().toLowerCase();

  return getActiveTrades().filter((t) => {
    const m = calculateTradeMetrics(t);
    if (market !== 'ALL' && t.market !== market) return false;
    if (side !== 'ALL' && t.side !== side) return false;
    if (status !== 'ALL' && m.status !== status) return false;

    if (strategyId === 'NONE' && t.strategyId) return false;
    if (strategyId !== 'ALL' && strategyId !== 'NONE' && t.strategyId !== strategyId) {
      return false;
    }

    if (tag !== 'ALL' && !(Array.isArray(t.tags) && t.tags.includes(tag))) {
      return false;
    }

    if (term) {
      const strat = getStrategyById(t.strategyId);
      const stratName = strat?.name || t.strategyName || '';
      const tagText = Array.isArray(t.tags) ? t.tags.join(' ') : '';
      const hay = `${t.symbol || ''} ${t.market || ''} ${stratName} ${tagText} ${t.notes || ''}`.toLowerCase();
      if (!hay.includes(term)) return false;
    }
    return true;
  });
}

export function showToast(message, type = 'info') {
  const root = document.getElementById('toast-root');
  if (!root) return;

  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  root.appendChild(el);

  setTimeout(() => {
    el.remove();
  }, 3200);
}