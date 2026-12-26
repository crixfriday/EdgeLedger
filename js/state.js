import { calculateTradeMetrics } from './math.js';

const daysAgo = (days) => {
  const d = new Date(Date.now() - days * 86400000);
  return d.toISOString().slice(0, 16);
};

// Isolated sample data used ONLY when signed out (Preview Mode)
export const PREVIEW_TRADES = [
  {
    id: 'preview-1',
    symbol: 'NQ1!',
    market: 'Futures',
    side: 'LONG',
    leverage: 10,
    stopLoss: 21120,
    takeProfit: 21240,
    fees: 4.8,
    openedAt: daysAgo(18),
    entries: [{ price: 21150, qty: 2, fee: 0 }],
    exits: [
      { price: 21200, qty: 1, fee: 0 },
      { price: 21235, qty: 1, fee: 0 }
    ],
    notes: 'Sample preview trade. Scaled out halfway at mid-range and held runner to target.',
    screenshots: []
  },
  {
    id: 'preview-2',
    symbol: 'BTCUSDT',
    market: 'Crypto',
    side: 'SHORT',
    leverage: 5,
    stopLoss: 96400,
    takeProfit: 93800,
    fees: 18.5,
    openedAt: daysAgo(14),
    entries: [{ price: 95800, qty: 0.4, fee: 0 }],
    exits: [{ price: 94200, qty: 0.4, fee: 0 }],
    notes: 'Sample preview trade. Clean rejection after liquidity sweep.',
    screenshots: []
  },
  {
    id: 'preview-3',
    symbol: 'EURUSD',
    market: 'Forex',
    side: 'LONG',
    leverage: 20,
    stopLoss: 1.079,
    takeProfit: 1.089,
    fees: 7.0,
    openedAt: daysAgo(11),
    entries: [{ price: 1.082, qty: 50000, fee: 0 }],
    exits: [{ price: 1.079, qty: 50000, fee: 0 }],
    notes: 'Sample preview trade. Stopped out during high-impact news volatility.',
    screenshots: []
  },
  {
    id: 'preview-4',
    symbol: 'NVDA',
    market: 'Stocks',
    side: 'LONG',
    leverage: 1,
    stopLoss: 132.5,
    takeProfit: 142.0,
    fees: 1.2,
    openedAt: daysAgo(7),
    entries: [{ price: 135.0, qty: 40, fee: 0 }],
    exits: [{ price: 141.5, qty: 40, fee: 0 }],
    notes: 'Sample preview trade. Held swing setup above prior week breakout.',
    screenshots: []
  },
  {
    id: 'preview-5',
    symbol: 'SOLUSDT',
    market: 'Crypto',
    side: 'LONG',
    leverage: 3,
    stopLoss: 204,
    takeProfit: 224,
    fees: 9.4,
    openedAt: daysAgo(3),
    entries: [
      { price: 209, qty: 15, fee: 0 },
      { price: 207, qty: 10, fee: 0 }
    ],
    exits: [{ price: 217, qty: 15, fee: 0 }],
    notes: 'Sample preview trade. Partial exit taken, stop moved to breakeven.',
    screenshots: []
  },
  {
    id: 'preview-6',
    symbol: 'ES1!',
    market: 'Futures',
    side: 'SHORT',
    leverage: 10,
    stopLoss: 6045,
    takeProfit: 5990,
    fees: 3.6,
    openedAt: daysAgo(1),
    entries: [{ price: 6030, qty: 2, fee: 0 }],
    exits: [],
    notes: 'Sample preview trade. Currently open position.',
    screenshots: []
  }
];

export const state = {
  route: 'dashboard',
  sidebarCollapsed: false,
  timeframe: 'ALL',
  user: null,
  authReady: false,
  profile: {
    displayName: '',
    currency: 'USD'
  },
  trades: [],
  strategies: [],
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
    breakdownTab: 'strategy'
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

export function getActiveTrades() {
  return state.user ? state.trades : PREVIEW_TRADES;
}

export function getStrategyById(id) {
  if (!id) return null;
  return state.strategies.find((s) => s.id === id) || null;
}

export function getAllTags() {
  const tagSet = new Set();
  for (const s of state.strategies) {
    for (const tag of s.tags || []) {
      if (tag) tagSet.add(tag);
    }
  }
  for (const t of state.trades) {
    for (const tag of t.tags || []) {
      if (tag) tagSet.add(tag);
    }
  }
  return Array.from(tagSet).sort((a, b) => a.localeCompare(b));
}

export function getFilteredTrades() {
  const { search, market, side, status, strategyId, tag } = state.filters;
  const term = search.trim().toLowerCase();

  return state.trades.filter((t) => {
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