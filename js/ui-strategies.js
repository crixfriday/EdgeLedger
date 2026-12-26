import {
  calculateStrategyStats,
  calculateTradeMetrics,
  formatCurrency,
  formatNumber,
  formatShortDate,
  escapeHtml
} from './math.js';
import {
  state,
  getActiveTrades,
  getActiveStrategies,
  isDevDataActive,
  showToast
} from './state.js';
import { createStrategy, updateStrategy, deleteStrategy } from './db.js';

const ACCENT_COLORS = [
  '#3b82f6',
  '#10b981',
  '#8b5cf6',
  '#f59e0b',
  '#ef4444',
  '#06b6d4',
  '#ec4899',
  '#84cc16'
];

const MARKET_OPTIONS = ['Futures', 'Crypto', 'Forex', 'Stocks', 'Options', 'Other'];
const TIMEFRAME_OPTIONS = ['1m', '5m', '15m', '1H', '4H', 'Daily', 'Weekly'];
const RULE_CATEGORIES = ['Entry', 'Risk', 'Exit', 'Mindset'];

const STRATEGY_TEMPLATES = [
  {
    name: 'Breakout & Retest',
    color: '#3b82f6',
    status: 'ACTIVE',
    description: 'Trade clean breakouts above key structure only after price retests and holds the level.',
    markets: ['Stocks', 'Crypto', 'Futures'],
    timeframes: ['15m', '1H', '4H'],
    entryConditions: [
      'Clear horizontal support or resistance tested at least twice',
      'Strong breakout candle closes decisively beyond the level',
      'Pullback retests the broken level with rejection wick'
    ],
    checklist: [
      'No major high-impact news in the next 30 minutes',
      'Higher timeframe trend aligns or is neutral',
      'Stop loss placed beyond invalidation with at least 1:2 R:R'
    ],
    rules: [
      { category: 'Entry', text: 'Never chase the first breakout candle; wait for the retest.' },
      { category: 'Risk', text: 'Risk a maximum of 1% per trade.' },
      { category: 'Exit', text: 'Take 50% off at 1.5R and trail stop to breakeven.' }
    ],
    tags: ['breakout', 'retest', 'price-action']
  },
  {
    name: 'Trend Pullback Continuation',
    color: '#10b981',
    status: 'ACTIVE',
    description: 'Join established directional trends during controlled pullbacks into value.',
    markets: ['Forex', 'Futures', 'Stocks'],
    timeframes: ['15m', '1H', 'Daily'],
    entryConditions: [
      'Clear higher highs/higher lows (or lower highs/lower lows)',
      'Price pulls back into prior swing zone or moving average value area',
      'Momentum candle confirms buyers or sellers stepping back in'
    ],
    checklist: [
      'Trend direction confirmed on higher timeframe',
      'Pullback is corrective, not an impulsive reversal',
      'Position size calculated strictly from stop distance'
    ],
    rules: [
      { category: 'Entry', text: 'Only trade in the direction of the higher timeframe trend.' },
      { category: 'Risk', text: 'Maximum 2 losses in the same session.' },
      { category: 'Exit', text: 'Target the prior swing high/low before scaling runners.' }
    ],
    tags: ['trend', 'pullback', 'continuation']
  },
  {
    name: 'Liquidity Sweep & Structure Shift',
    color: '#8b5cf6',
    status: 'ACTIVE',
    description: 'Enter after stops are swept at a key high/low followed by a clear market structure shift.',
    markets: ['Futures', 'Forex', 'Crypto'],
    timeframes: ['1m', '5m', '15m'],
    entryConditions: [
      'Key session or swing liquidity level swept',
      'Displacement candle breaks short-term market structure',
      'Entry on retracement into imbalance or order block zone'
    ],
    checklist: [
      'Trading inside planned active session window',
      'Higher timeframe draw on liquidity is clearly defined',
      'Stop loss sits safely beyond the sweep extreme'
    ],
    rules: [
      { category: 'Entry', text: 'Wait for a confirmed candle close break, not just a wick.' },
      { category: 'Risk', text: 'Fixed risk per trade; never widen the stop loss.' },
      { category: 'Mindset', text: 'Stop trading for the day after hitting daily target or limit.' }
    ],
    tags: ['liquidity', 'structure-shift', 'session']
  },
  {
    name: 'Mean Reversion Range Fade',
    color: '#f59e0b',
    status: 'TESTING',
    description: 'Fade overextended moves at the edges of a well-defined consolidation range.',
    markets: ['Crypto', 'Forex', 'Futures'],
    timeframes: ['5m', '15m', '1H'],
    entryConditions: [
      'Market is clearly ranging with flat moving averages',
      'Price stretches into range extreme with exhaustion or divergence',
      'Reversal candle closes back inside the range boundary'
    ],
    checklist: [
      'Confirmed no breakout catalyst or news event',
      'Target set at range midpoint or opposite boundary',
      'Clear stop loss outside range extreme'
    ],
    rules: [
      { category: 'Entry', text: 'Skip range fades on strong trend days.' },
      { category: 'Exit', text: 'Close majority of position at range VWAP or midpoint.' },
      { category: 'Risk', text: 'Cut immediately if price accepts outside the range.' }
    ],
    tags: ['mean-reversion', 'range', 'fade']
  },
  {
    name: 'EMA + RSI Momentum Alignment',
    color: '#06b6d4',
    status: 'TESTING',
    description: 'Systematic indicator-driven setup combining moving average slope and RSI momentum.',
    markets: ['Crypto', 'Stocks', 'Forex'],
    timeframes: ['15m', '1H', '4H'],
    entryConditions: [
      'Fast EMA aligned above/below Slow EMA in trade direction',
      'RSI crosses back above 50 (long) or below 50 (short) without extreme exhaustion',
      'Volume expands above recent average on trigger bar'
    ],
    checklist: [
      'All indicator conditions printed on closed candle',
      'Reward-to-risk ratio is at least 1:1.8',
      'No conflicting major support/resistance directly ahead'
    ],
    rules: [
      { category: 'Entry', text: 'Never enter before the trigger candle closes.' },
      { category: 'Exit', text: 'Exit remaining size on opposite EMA crossover.' },
      { category: 'Mindset', text: 'Follow the exact rules without overriding signals.' }
    ],
    tags: ['indicators', 'ema', 'rsi', 'momentum']
  }
];

function closeModal() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
}

function statusBadgeClass(status) {
  if (status === 'TESTING') return 'badge-testing';
  if (status === 'ARCHIVED') return 'badge-archived';
  return 'badge-active';
}

function renderWinRateVisual(winRate, showBars) {
  const pct = Math.max(0, Math.min(100, Number(winRate) || 0));
  const color = pct >= 55 ? '#10b981' : pct >= 40 ? '#3b82f6' : '#ef4444';

  if (!showBars) {
    return `<span class="mono">${formatNumber(pct, 1)}%</span>`;
  }

  return `
    <span class="winrate-cell">
      <span class="mono">${formatNumber(pct, 1)}%</span>
      <span class="mini-bar-track">
        <span class="mini-bar-fill" style="width:${pct.toFixed(0)}%;background:${color};"></span>
      </span>
    </span>
  `;
}

function getFilteredStrategies() {
  const { search, status, sort } = state.strategyView;
  const term = search.trim().toLowerCase();
  const activeStrategies = getActiveStrategies();
  const activeTrades = getActiveTrades();

  const list = activeStrategies
    .map((s) => ({
      ...s,
      stats: calculateStrategyStats(s, activeTrades)
    }))
    .filter((s) => {
      if (status !== 'ALL' && (s.status || 'ACTIVE') !== status) return false;
      if (term) {
        const hay = `${s.name || ''} ${s.description || ''} ${(s.tags || []).join(' ')} ${(s.markets || []).join(' ')}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });

  list.sort((a, b) => {
    if (sort === 'winRate') return b.stats.winRate - a.stats.winRate;
    if (sort === 'trades') return b.stats.tradeCount - a.stats.tradeCount;
    if (sort === 'name') return (a.name || '').localeCompare(b.name || '');
    return b.stats.netPnl - a.stats.netPnl;
  });

  return list;
}

function renderStrategyResults(container, callbacks) {
  const kpiHost = container.querySelector('#strat-kpis');
  const listHost = container.querySelector('#strat-results');
  if (!kpiHost || !listHost) return;

  const devActive = isDevDataActive();
  const prefs = state.preferences;
  const currency = state.profile.currency || 'USD';
  const activeStrategies = getActiveStrategies();
  const activeTrades = getActiveTrades();

  const allWithStats = activeStrategies.map((s) => ({
    ...s,
    stats: calculateStrategyStats(s, activeTrades)
  }));

  const showPF = Boolean(prefs.showProfitFactor);
  const showBars = Boolean(prefs.showBars);
  const hasAnyR = allWithStats.some((s) => s.stats.avgR !== null);
  const showRR =
    prefs.showRiskReward === 'on' ||
    (prefs.showRiskReward === 'auto' && hasAnyR);

  const activeCount = allWithStats.filter((s) => (s.status || 'ACTIVE') === 'ACTIVE').length;
  const withTrades = allWithStats.filter((s) => s.stats.realizedCount > 0);
  const bestStrat = [...withTrades].sort((a, b) => b.stats.netPnl - a.stats.netPnl)[0] || null;

  const compItems = allWithStats.filter((s) => s.stats.avgCompliance !== null);
  const avgComp = compItems.length
    ? compItems.reduce((sum, s) => sum + s.stats.avgCompliance, 0) / compItems.length
    : null;

  kpiHost.innerHTML = `
    <div class="kpi-card">
      <span class="kpi-label">Total Strategies</span>
      <span class="kpi-value mono">${allWithStats.length}</span>
      <span class="kpi-sub">${activeCount} active</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Best Performing</span>
      <span class="kpi-value" style="font-size:17px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
        ${bestStrat ? escapeHtml(bestStrat.name) : '—'}
      </span>
      <span class="kpi-sub mono ${bestStrat && bestStrat.stats.netPnl >= 0 ? 'text-profit' : 'text-loss'}">
        ${bestStrat ? escapeHtml(formatCurrency(bestStrat.stats.netPnl, currency, true)) : 'Log linked trades'}
      </span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Linked Trades</span>
      <span class="kpi-value mono">${allWithStats.reduce((sum, s) => sum + s.stats.tradeCount, 0)}</span>
      <span class="kpi-sub">of ${activeTrades.length} total trades</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Avg Checklist Compliance</span>
      <span class="kpi-value mono">${avgComp !== null ? `${formatNumber(avgComp, 0)}%` : '—'}</span>
      <span class="kpi-sub">Across graded trades</span>
    </div>
  `;

  const filtered = getFilteredStrategies();

  if (!activeStrategies.length) {
    listHost.innerHTML = `
      <div class="card">
        <div class="empty-state">
          <span class="badge badge-muted">Strategy Builder</span>
          <div class="empty-title">${devActive ? 'Sample Strategies Turned Off' : 'Build your first strategy'}</div>
          <div class="empty-desc">
            ${
              devActive
                ? 'Enable "Include Strategies" in Dev Mode settings to test strategies here.'
                : 'Define custom entry conditions, checklists, rules, and tags for any trading style — or start from a template.'
            }
          </div>
          ${
            !devActive
              ? `
            <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:6px;">
              <button id="empty-tpl-btn" class="btn btn-secondary">Browse Templates</button>
              <button id="empty-new-btn" class="btn btn-primary">+ New Strategy</button>
            </div>
          `
              : ''
          }
        </div>
      </div>
    `;
    listHost.querySelector('#empty-tpl-btn')?.addEventListener('click', () => openTemplatesModal());
    listHost.querySelector('#empty-new-btn')?.addEventListener('click', () => openStrategyModal(null));
    return;
  }

  if (!filtered.length) {
    listHost.innerHTML = `
      <div class="card">
        <div class="empty-state">
          <div class="empty-title">No strategies match your filters</div>
          <div class="empty-desc">Try clearing the search box or switching status filter.</div>
        </div>
      </div>
    `;
    return;
  }

  if (state.strategyView.mode === 'table') {
    listHost.innerHTML = `
      <div class="card">
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Strategy</th>
                <th>Status</th>
                <th class="num">Trades</th>
                <th class="num">Win Rate</th>
                ${showPF ? `<th class="num">Profit Factor</th>` : ''}
                ${showRR ? `<th class="num">Avg R</th>` : ''}
                <th class="num">Compliance</th>
                <th class="num">Net P&amp;L</th>
                ${!devActive ? `<th class="num">Actions</th>` : ''}
              </tr>
            </thead>
            <tbody>
              ${filtered
                .map((s) => {
                  const st = s.stats;
                  const pnlCls = st.netPnl > 0 ? 'text-profit' : st.netPnl < 0 ? 'text-loss' : '';
                  const pf =
                    st.profitFactor === Infinity
                      ? '∞'
                      : st.profitFactor > 0
                      ? formatNumber(st.profitFactor, 2)
                      : '—';
                  const avgR =
                    st.avgR !== null ? `${st.avgR >= 0 ? '+' : ''}${formatNumber(st.avgR, 2)}R` : '—';
                  const comp = st.avgCompliance !== null ? `${formatNumber(st.avgCompliance, 0)}%` : '—';

                  return `
                    <tr class="clickable" data-view-strat="${escapeHtml(s.id)}">
                      <td>
                        <div style="display:flex;align-items:center;gap:8px;">
                          <span class="strategy-dot" style="background:${escapeHtml(s.color || '#3b82f6')};"></span>
                          <strong>${escapeHtml(s.name)}</strong>
                        </div>
                      </td>
                      <td><span class="badge ${statusBadgeClass(s.status)}">${escapeHtml(s.status || 'ACTIVE')}</span></td>
                      <td class="num">${st.tradeCount}</td>
                      <td class="num">${st.realizedCount ? renderWinRateVisual(st.winRate, showBars) : '—'}</td>
                      ${showPF ? `<td class="num">${pf}</td>` : ''}
                      ${showRR ? `<td class="num">${avgR}</td>` : ''}
                      <td class="num">${comp}</td>
                      <td class="num ${pnlCls}">${escapeHtml(formatCurrency(st.netPnl, currency, true))}</td>
                      ${
                        !devActive
                          ? `
                        <td class="num" style="white-space:nowrap;">
                          <button class="btn btn-ghost btn-sm" data-edit-strat="${escapeHtml(s.id)}">Edit</button>
                          <button class="btn btn-ghost btn-sm" data-dup-strat="${escapeHtml(s.id)}">Copy</button>
                        </td>
                      `
                          : ''
                      }
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else {
    listHost.innerHTML = `
      <div class="strategy-grid">
        ${filtered
          .map((s) => {
            const st = s.stats;
            const pnlCls = st.netPnl > 0 ? 'text-profit' : st.netPnl < 0 ? 'text-loss' : '';
            const pf =
              st.profitFactor === Infinity
                ? '∞'
                : st.profitFactor > 0
                ? formatNumber(st.profitFactor, 2)
                : '—';
            const avgR =
              st.avgR !== null ? `${st.avgR >= 0 ? '+' : ''}${formatNumber(st.avgR, 2)}R` : '—';
            const barColor = st.winRate >= 55 ? '#10b981' : st.winRate >= 40 ? '#3b82f6' : '#ef4444';

            return `
              <div class="strategy-card">
                <div class="strategy-accent" style="background:${escapeHtml(s.color || '#3b82f6')};"></div>
                <div class="strategy-card-body">
                  <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                    <div>
                      <div style="font-weight:600;font-size:15px;">${escapeHtml(s.name)}</div>
                      <div class="text-muted" style="font-size:12px;margin-top:2px;">
                        ${escapeHtml((s.markets || []).join(', ') || 'All Markets')}
                        ${s.timeframes?.length ? ` &middot; ${escapeHtml(s.timeframes.join(', '))}` : ''}
                      </div>
                    </div>
                    <span class="badge ${statusBadgeClass(s.status)}">${escapeHtml(s.status || 'ACTIVE')}</span>
                  </div>

                  ${
                    s.description
                      ? `<div class="text-secondary" style="font-size:12px;line-height:1.45;">${escapeHtml(s.description)}</div>`
                      : ''
                  }

                  <div class="strategy-stats">
                    <div>
                      <div class="calc-label">Net P&amp;L</div>
                      <div class="mono ${pnlCls}" style="font-weight:600;">
                        ${escapeHtml(formatCurrency(st.netPnl, currency, true))}
                      </div>
                    </div>
                    <div>
                      <div class="calc-label">Win Rate (${st.tradeCount})</div>
                      <div class="mono" style="font-weight:600;">
                        ${st.realizedCount ? `${formatNumber(st.winRate, 1)}%` : '—'}
                      </div>
                    </div>
                    ${
                      showPF
                        ? `
                      <div>
                        <div class="calc-label">Profit Factor</div>
                        <div class="mono">${pf}</div>
                      </div>
                    `
                        : ''
                    }
                    <div>
                      <div class="calc-label">${showRR ? 'Avg R / Comp.' : 'Compliance'}</div>
                      <div class="mono">
                        ${
                          showRR
                            ? `${avgR} &middot; ${st.avgCompliance !== null ? `${formatNumber(st.avgCompliance, 0)}%` : '—'}`
                            : st.avgCompliance !== null
                            ? `${formatNumber(st.avgCompliance, 0)}%`
                            : '—'
                        }
                      </div>
                    </div>
                  </div>

                  ${
                    showBars && st.realizedCount > 0
                      ? `
                    <div class="progress-bar">
                      <span class="progress-fill" style="width:${Math.min(100, st.winRate).toFixed(0)}%;background:${barColor};"></span>
                    </div>
                  `
                      : ''
                  }

                  ${
                    s.tags?.length
                      ? `
                    <div class="tag-list">
                      ${s.tags
                        .slice(0, 5)
                        .map((tag) => `<span class="tag-chip">#${escapeHtml(tag)}</span>`)
                        .join('')}
                    </div>
                  `
                      : ''
                  }

                  <div style="display:flex;gap:6px;margin-top:auto;padding-top:4px;flex-wrap:wrap;">
                    <button class="btn btn-secondary btn-sm" data-view-strat="${escapeHtml(s.id)}">View</button>
                    ${
                      !devActive
                        ? `
                      <button class="btn btn-ghost btn-sm" data-edit-strat="${escapeHtml(s.id)}">Edit</button>
                      <button class="btn btn-ghost btn-sm" data-dup-strat="${escapeHtml(s.id)}">Copy</button>
                      <button class="btn btn-danger btn-sm" style="margin-left:auto;" data-del-strat="${escapeHtml(s.id)}">Delete</button>
                    `
                        : `<span class="text-muted" style="margin-left:auto;font-size:11px;align-self:center;">Dev Test</span>`
                    }
                  </div>
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  listHost.querySelectorAll('[data-view-strat]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('button[data-edit-strat], button[data-dup-strat], button[data-del-strat]')) return;
      const found = activeStrategies.find((s) => s.id === el.dataset.viewStrat);
      if (found) openStrategyDetailModal(found, callbacks);
    });
  });

  listHost.querySelectorAll('[data-edit-strat]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const found = state.strategies.find((s) => s.id === btn.dataset.editStrat);
      if (found) openStrategyModal(found);
    });
  });

  listHost.querySelectorAll('[data-dup-strat]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const found = state.strategies.find((s) => s.id === btn.dataset.dupStrat);
      if (!found || !state.user) return;
      try {
        await createStrategy(state.user.uid, {
          name: `${found.name} (Copy)`,
          description: found.description || '',
          color: found.color || '#3b82f6',
          status: found.status || 'ACTIVE',
          markets: [...(found.markets || [])],
          timeframes: [...(found.timeframes || [])],
          entryConditions: [...(found.entryConditions || [])],
          checklist: [...(found.checklist || [])],
          rules: (found.rules || []).map((r) => ({ ...r })),
          tags: [...(found.tags || [])]
        });
        showToast('Strategy duplicated', 'success');
      } catch (err) {
        showToast(err.message || 'Duplicate failed', 'error');
      }
    });
  });

  listHost.querySelectorAll('[data-del-strat]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const found = state.strategies.find((s) => s.id === btn.dataset.delStrat);
      if (found) openDeleteStrategyModal(found);
    });
  });
}

export function renderStrategies(container, callbacks) {
  const devActive = isDevDataActive();

  if (!state.user && !devActive) {
    container.innerHTML = `
      <div class="card">
        <div class="empty-state">
          <span class="badge badge-muted">Phase 3 — Strategy Builder</span>
          <div class="empty-title">Sign in to build and track strategies</div>
          <div class="empty-desc">
            Create custom rules, checklists, and tags, then track live performance directly from your Trade Journal — or test with Dev Mode.
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:6px;">
            <button id="strat-dev-btn" class="btn btn-dev">Dev Mode</button>
            <button id="strat-auth-btn" class="btn btn-primary">Sign In / Guest Session</button>
          </div>
        </div>
      </div>
    `;
    container.querySelector('#strat-auth-btn')?.addEventListener('click', callbacks.onOpenAuth);
    container.querySelector('#strat-dev-btn')?.addEventListener('click', callbacks.onOpenDev);
    return;
  }

  const sv = state.strategyView;

  container.innerHTML = `
    ${
      devActive
        ? `
      <div class="dev-banner">
        <div>
          <div style="font-weight:600;color:var(--warning);font-size:13px;">
            Dev Testing Mode Active
          </div>
          <div class="text-secondary" style="font-size:12px;">
            Viewing generated sample strategies and performance stats (read-only).
          </div>
        </div>
        <button id="strat-dev-btn" class="btn btn-dev btn-sm">Configure Dev Data</button>
      </div>
    `
        : ''
    }

    <section id="strat-kpis" class="kpi-grid-auto"></section>

    <section class="card">
      <div class="card-body">
        <div class="filter-bar">
          <input
            id="strat-search"
            class="input"
            type="search"
            placeholder="Search strategies, tags, markets..."
            value="${escapeHtml(sv.search)}"
          />

          <select id="strat-status" class="select" style="width:auto;">
            <option value="ALL" ${sv.status === 'ALL' ? 'selected' : ''}>All Status</option>
            <option value="ACTIVE" ${sv.status === 'ACTIVE' ? 'selected' : ''}>Active</option>
            <option value="TESTING" ${sv.status === 'TESTING' ? 'selected' : ''}>Testing</option>
            <option value="ARCHIVED" ${sv.status === 'ARCHIVED' ? 'selected' : ''}>Archived</option>
          </select>

          <select id="strat-sort" class="select" style="width:auto;">
            <option value="pnl" ${sv.sort === 'pnl' ? 'selected' : ''}>Sort: Net P&amp;L</option>
            <option value="winRate" ${sv.sort === 'winRate' ? 'selected' : ''}>Sort: Win Rate</option>
            <option value="trades" ${sv.sort === 'trades' ? 'selected' : ''}>Sort: Trade Count</option>
            <option value="name" ${sv.sort === 'name' ? 'selected' : ''}>Sort: Name</option>
          </select>

          <div class="pill-group">
            <button type="button" class="pill ${sv.mode === 'cards' ? 'active' : ''}" data-view-mode="cards">Cards</button>
            <button type="button" class="pill ${sv.mode === 'table' ? 'active' : ''}" data-view-mode="table">Table</button>
          </div>

          ${
            !devActive
              ? `
            <button id="strat-templates-btn" class="btn btn-secondary">Templates</button>
            <button id="strat-new-btn" class="btn btn-primary">+ New Strategy</button>
          `
              : ''
          }
        </div>
      </div>
    </section>

    <section id="strat-results"></section>
  `;

  renderStrategyResults(container, callbacks);

  container.querySelector('#strat-dev-btn')?.addEventListener('click', callbacks.onOpenDev);

  container.querySelector('#strat-search')?.addEventListener('input', (e) => {
    state.strategyView.search = e.target.value;
    renderStrategyResults(container, callbacks);
  });

  container.querySelector('#strat-status')?.addEventListener('change', (e) => {
    state.strategyView.status = e.target.value;
    renderStrategyResults(container, callbacks);
  });

  container.querySelector('#strat-sort')?.addEventListener('change', (e) => {
    state.strategyView.sort = e.target.value;
    renderStrategyResults(container, callbacks);
  });

  container.querySelectorAll('[data-view-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.strategyView.mode = btn.dataset.viewMode;
      container.querySelectorAll('[data-view-mode]').forEach((b) => {
        b.classList.toggle('active', b.dataset.viewMode === state.strategyView.mode);
      });
      renderStrategyResults(container, callbacks);
    });
  });

  container.querySelector('#strat-templates-btn')?.addEventListener('click', () => openTemplatesModal());
  container.querySelector('#strat-new-btn')?.addEventListener('click', () => openStrategyModal(null));
}

export function openTemplatesModal() {
  const root = document.getElementById('modal-root');
  if (!root) return;

  root.innerHTML = `
    <div class="modal-overlay" id="tpl-overlay">
      <div class="modal modal-lg">
        <div class="modal-header">
          <div class="modal-title">Strategy Templates</div>
          <button class="icon-btn" id="tpl-close">&times;</button>
        </div>
        <div class="modal-body">
          <div class="text-secondary" style="font-size:13px;">
            Pick a starter template to customize, or start completely from scratch.
          </div>

          <div class="template-grid">
            <button type="button" class="template-card" data-tpl-idx="blank">
              <div style="display:flex;align-items:center;gap:8px;">
                <span class="strategy-dot" style="background:#71717a;"></span>
                <strong>Blank Strategy</strong>
              </div>
              <div class="text-secondary" style="font-size:12px;">
                Start with an empty canvas and define every rule, checklist item, and tag yourself.
              </div>
            </button>

            ${STRATEGY_TEMPLATES.map(
              (tpl, idx) => `
              <button type="button" class="template-card" data-tpl-idx="${idx}">
                <div style="display:flex;align-items:center;gap:8px;">
                  <span class="strategy-dot" style="background:${escapeHtml(tpl.color)};"></span>
                  <strong>${escapeHtml(tpl.name)}</strong>
                </div>
                <div class="text-secondary" style="font-size:12px;">${escapeHtml(tpl.description)}</div>
                <div class="tag-list">
                  ${tpl.tags.map((t) => `<span class="tag-chip">#${escapeHtml(t)}</span>`).join('')}
                </div>
              </button>
            `
            ).join('')}
          </div>
        </div>
      </div>
    </div>
  `;

  root.querySelector('#tpl-close').addEventListener('click', closeModal);
  root.querySelector('#tpl-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'tpl-overlay') closeModal();
  });

  root.querySelectorAll('[data-tpl-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = btn.dataset.tplIdx;
      if (idx === 'blank') {
        openStrategyModal(null);
      } else {
        openStrategyModal(null, STRATEGY_TEMPLATES[Number(idx)]);
      }
    });
  });
}

export function openStrategyModal(existing = null, template = null) {
  const root = document.getElementById('modal-root');
  if (!root) return;

  const isEdit = Boolean(existing);
  const src = existing || template || {};

  const draft = {
    name: src.name || '',
    description: src.description || '',
    color: src.color || ACCENT_COLORS[0],
    status: src.status || 'ACTIVE',
    markets: Array.isArray(src.markets) ? [...src.markets] : [],
    timeframes: Array.isArray(src.timeframes) ? [...src.timeframes] : [],
    entryConditions: Array.isArray(src.entryConditions) && src.entryConditions.length
      ? [...src.entryConditions]
      : [''],
    checklist: Array.isArray(src.checklist) && src.checklist.length
      ? [...src.checklist]
      : [''],
    rules: Array.isArray(src.rules) && src.rules.length
      ? src.rules.map((r) => ({ category: r.category || 'Entry', text: r.text || '' }))
      : [{ category: 'Risk', text: '' }],
    tags: Array.isArray(src.tags) ? [...src.tags] : []
  };

  root.innerHTML = `
    <div class="modal-overlay" id="strat-modal-overlay">
      <div class="modal modal-lg">
        <div class="modal-header">
          <div class="modal-title">${isEdit ? 'Edit Strategy' : 'Create Strategy'}</div>
          <button class="icon-btn" id="strat-modal-close">&times;</button>
        </div>

        <form id="strat-form" class="modal-body">
          <div class="form-grid-2">
            <div class="form-group">
              <label class="form-label">Strategy Name *</label>
              <input id="sf-name" class="input" required placeholder="e.g. NY Open Breakout" value="${escapeHtml(draft.name)}" />
            </div>

            <div class="form-group">
              <label class="form-label">Status</label>
              <select id="sf-status" class="select">
                <option value="ACTIVE" ${draft.status === 'ACTIVE' ? 'selected' : ''}>Active</option>
                <option value="TESTING" ${draft.status === 'TESTING' ? 'selected' : ''}>Testing</option>
                <option value="ARCHIVED" ${draft.status === 'ARCHIVED' ? 'selected' : ''}>Archived</option>
              </select>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">Description</label>
            <textarea id="sf-desc" class="textarea" style="min-height:64px;" placeholder="What market condition does this strategy target?">${escapeHtml(draft.description)}</textarea>
          </div>

          <div class="form-group">
            <label class="form-label">Color Accent</label>
            <div id="sf-swatches" class="swatch-row"></div>
          </div>

          <div class="form-grid-2">
            <div class="form-group">
              <label class="form-label">Preferred Markets</label>
              <div id="sf-markets" class="tag-list"></div>
            </div>
            <div class="form-group">
              <label class="form-label">Preferred Timeframes</label>
              <div id="sf-timeframes" class="tag-list"></div>
            </div>
          </div>

          <div class="leg-section">
            <div class="leg-header">
              <span class="form-label">Entry Conditions</span>
              <button type="button" id="add-cond-btn" class="btn btn-secondary btn-sm">+ Add Condition</button>
            </div>
            <div id="sf-conditions" class="list-editor"></div>
          </div>

          <div class="leg-section">
            <div class="leg-header">
              <span class="form-label">Pre-Trade Checklist</span>
              <button type="button" id="add-check-btn" class="btn btn-secondary btn-sm">+ Add Check</button>
            </div>
            <div id="sf-checklist" class="list-editor"></div>
          </div>

          <div class="leg-section">
            <div class="leg-header">
              <span class="form-label">Trading Rules</span>
              <button type="button" id="add-rule-btn" class="btn btn-secondary btn-sm">+ Add Rule</button>
            </div>
            <div id="sf-rules" class="list-editor"></div>
          </div>

          <div class="form-group">
            <label class="form-label">Custom Tags</label>
            <div style="display:flex;gap:8px;">
              <input id="sf-tag-input" class="input" type="text" placeholder="Add tag (e.g. a-plus, high-volume, ny-session)" />
              <button type="button" id="sf-add-tag" class="btn btn-secondary btn-sm">Add</button>
            </div>
            <div id="sf-tags" class="tag-list" style="margin-top:4px;"></div>
          </div>

          <div class="modal-footer" style="padding:12px 0 0;border-top:1px solid var(--border-subtle);">
            <button type="button" id="strat-cancel-btn" class="btn btn-ghost">Cancel</button>
            <button type="submit" id="strat-save-btn" class="btn btn-primary">
              ${isEdit ? 'Save Changes' : 'Save Strategy'}
            </button>
          </div>
        </form>
      </div>
    </div>
  `;

  function renderSwatches() {
    const host = root.querySelector('#sf-swatches');
    host.innerHTML = ACCENT_COLORS.map(
      (c) => `
      <button type="button" class="swatch ${draft.color === c ? 'active' : ''}" style="background:${c};" data-swatch="${c}" title="${c}"></button>
    `
    ).join('');

    host.querySelectorAll('[data-swatch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draft.color = btn.dataset.swatch;
        renderSwatches();
      });
    });
  }

  function renderToggleChips(hostId, options, selectedArr) {
    const host = root.querySelector(hostId);
    host.innerHTML = options
      .map((opt) => {
        const active = selectedArr.includes(opt);
        return `
          <button
            type="button"
            class="tag-chip tag-chip-btn"
            style="${active ? 'background:var(--accent-soft);border-color:var(--accent);color:var(--text-primary);' : ''}"
            data-chip="${escapeHtml(opt)}"
          >${escapeHtml(opt)}</button>
        `;
      })
      .join('');

    host.querySelectorAll('[data-chip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.chip;
        const i = selectedArr.indexOf(val);
        if (i >= 0) selectedArr.splice(i, 1);
        else selectedArr.push(val);
        renderToggleChips(hostId, options, selectedArr);
      });
    });
  }

  function renderStringList(hostId, list, placeholder) {
    const host = root.querySelector(hostId);
    host.innerHTML = list
      .map(
        (item, idx) => `
      <div class="list-editor-row">
        <input class="input" type="text" placeholder="${escapeHtml(placeholder)}" data-idx="${idx}" value="${escapeHtml(item)}" />
        <button type="button" class="icon-btn" data-up="${idx}" title="Move up" ${idx === 0 ? 'disabled' : ''}>&#8593;</button>
        <button type="button" class="icon-btn" data-down="${idx}" title="Move down" ${idx === list.length - 1 ? 'disabled' : ''}>&#8595;</button>
        <button type="button" class="icon-btn" data-del="${idx}" title="Remove">&times;</button>
      </div>
    `
      )
      .join('');

    host.querySelectorAll('input[data-idx]').forEach((inp) => {
      inp.addEventListener('input', () => {
        list[Number(inp.dataset.idx)] = inp.value;
      });
    });

    host.querySelectorAll('[data-up]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const i = Number(btn.dataset.up);
        if (i > 0) {
          [list[i - 1], list[i]] = [list[i], list[i - 1]];
          renderStringList(hostId, list, placeholder);
        }
      });
    });

    host.querySelectorAll('[data-down]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const i = Number(btn.dataset.down);
        if (i < list.length - 1) {
          [list[i + 1], list[i]] = [list[i], list[i + 1]];
          renderStringList(hostId, list, placeholder);
        }
      });
    });

    host.querySelectorAll('[data-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        list.splice(Number(btn.dataset.del), 1);
        renderStringList(hostId, list, placeholder);
      });
    });
  }

  function renderRules() {
    const host = root.querySelector('#sf-rules');
    host.innerHTML = draft.rules
      .map(
        (r, idx) => `
      <div class="rule-row">
        <select class="select" data-rule-cat="${idx}">
          ${RULE_CATEGORIES.map((c) => `<option value="${c}" ${r.category === c ? 'selected' : ''}>${c}</option>`).join('')}
        </select>
        <input class="input" type="text" placeholder="Rule description..." data-rule-text="${idx}" value="${escapeHtml(r.text)}" />
        <button type="button" class="icon-btn" data-rule-del="${idx}" title="Remove">&times;</button>
      </div>
    `
      )
      .join('');

    host.querySelectorAll('[data-rule-cat]').forEach((sel) => {
      sel.addEventListener('change', () => {
        draft.rules[Number(sel.dataset.ruleCat)].category = sel.value;
      });
    });

    host.querySelectorAll('[data-rule-text]').forEach((inp) => {
      inp.addEventListener('input', () => {
        draft.rules[Number(inp.dataset.ruleText)].text = inp.value;
      });
    });

    host.querySelectorAll('[data-rule-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draft.rules.splice(Number(btn.dataset.ruleDel), 1);
        renderRules();
      });
    });
  }

  function renderTags() {
    const host = root.querySelector('#sf-tags');
    host.innerHTML = draft.tags
      .map(
        (tag, idx) => `
      <span class="tag-chip">
        #${escapeHtml(tag)}
        <button type="button" class="tag-chip-remove" data-del-tag="${idx}">&times;</button>
      </span>
    `
      )
      .join('');

    host.querySelectorAll('[data-del-tag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draft.tags.splice(Number(btn.dataset.delTag), 1);
        renderTags();
      });
    });
  }

  function addTagFromInput() {
    const inp = root.querySelector('#sf-tag-input');
    const clean = inp.value.trim().replace(/^#+/, '').toLowerCase();
    if (!clean) return;
    if (!draft.tags.includes(clean)) {
      draft.tags.push(clean);
      renderTags();
    }
    inp.value = '';
  }

  renderSwatches();
  renderToggleChips('#sf-markets', MARKET_OPTIONS, draft.markets);
  renderToggleChips('#sf-timeframes', TIMEFRAME_OPTIONS, draft.timeframes);
  renderStringList('#sf-conditions', draft.entryConditions, 'e.g. Price breaks and holds above level');
  renderStringList('#sf-checklist', draft.checklist, 'e.g. Checked economic news calendar');
  renderRules();
  renderTags();

  root.querySelector('#add-cond-btn').addEventListener('click', () => {
    draft.entryConditions.push('');
    renderStringList('#sf-conditions', draft.entryConditions, 'e.g. Price breaks and holds above level');
  });

  root.querySelector('#add-check-btn').addEventListener('click', () => {
    draft.checklist.push('');
    renderStringList('#sf-checklist', draft.checklist, 'e.g. Checked economic news calendar');
  });

  root.querySelector('#add-rule-btn').addEventListener('click', () => {
    draft.rules.push({ category: 'Entry', text: '' });
    renderRules();
  });

  root.querySelector('#sf-add-tag').addEventListener('click', addTagFromInput);
  root.querySelector('#sf-tag-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addTagFromInput();
    }
  });

  root.querySelector('#strat-modal-close').addEventListener('click', closeModal);
  root.querySelector('#strat-cancel-btn').addEventListener('click', closeModal);
  root.querySelector('#strat-modal-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'strat-modal-overlay') closeModal();
  });

  root.querySelector('#strat-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.user) {
      showToast('Sign in first to save strategies.', 'error');
      return;
    }

    const name = root.querySelector('#sf-name').value.trim();
    if (!name) {
      showToast('Strategy name is required.', 'error');
      return;
    }

    const payload = {
      name,
      description: root.querySelector('#sf-desc').value.trim(),
      status: root.querySelector('#sf-status').value,
      color: draft.color,
      markets: draft.markets,
      timeframes: draft.timeframes,
      entryConditions: draft.entryConditions.map((s) => s.trim()).filter(Boolean),
      checklist: draft.checklist.map((s) => s.trim()).filter(Boolean),
      rules: draft.rules
        .map((r) => ({ category: r.category, text: r.text.trim() }))
        .filter((r) => r.text),
      tags: draft.tags
    };

    const btn = root.querySelector('#strat-save-btn');
    btn.disabled = true;
    btn.textContent = 'Saving...';

    try {
      if (isEdit) {
        await updateStrategy(state.user.uid, existing.id, payload);
        showToast('Strategy updated', 'success');
      } else {
        await createStrategy(state.user.uid, payload);
        showToast('Strategy created', 'success');
      }
      closeModal();
    } catch (err) {
      showToast(err.message || 'Failed to save strategy', 'error');
      btn.disabled = false;
      btn.textContent = isEdit ? 'Save Changes' : 'Save Strategy';
    }
  });
}

function openDeleteStrategyModal(strategy) {
  const root = document.getElementById('modal-root');
  if (!root) return;

  root.innerHTML = `
    <div class="modal-overlay" id="del-strat-overlay">
      <div class="modal modal-sm">
        <div class="modal-header">
          <div class="modal-title">Delete Strategy</div>
          <button class="icon-btn" id="del-strat-close">&times;</button>
        </div>
        <div class="modal-body">
          <p class="text-secondary">
            Delete <strong>${escapeHtml(strategy.name)}</strong>? Your existing trades will stay safely in the journal.
          </p>
        </div>
        <div class="modal-footer">
          <button class="btn btn-ghost" id="del-strat-cancel">Cancel</button>
          <button class="btn btn-danger" id="del-strat-confirm">Delete</button>
        </div>
      </div>
    </div>
  `;

  root.querySelector('#del-strat-close').addEventListener('click', closeModal);
  root.querySelector('#del-strat-cancel').addEventListener('click', closeModal);
  root.querySelector('#del-strat-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'del-strat-overlay') closeModal();
  });

  root.querySelector('#del-strat-confirm').addEventListener('click', async () => {
    try {
      await deleteStrategy(state.user.uid, strategy.id);
      showToast('Strategy deleted', 'success');
      closeModal();
    } catch (err) {
      showToast(err.message || 'Delete failed', 'error');
    }
  });
}

function openStrategyDetailModal(strategy, callbacks) {
  const root = document.getElementById('modal-root');
  if (!root) return;

  const devActive = isDevDataActive();
  const isReadOnly = devActive || String(strategy.id || '').startsWith('dev-') || !state.user;
  const activeTrades = getActiveTrades();
  const st = calculateStrategyStats(strategy, activeTrades);
  const prefs = state.preferences;
  const currency = state.profile.currency || 'USD';

  const showPF = Boolean(prefs.showProfitFactor);
  const showRR =
    prefs.showRiskReward === 'on' ||
    (prefs.showRiskReward === 'auto' && st.avgR !== null);

  const pnlCls = st.netPnl > 0 ? 'text-profit' : st.netPnl < 0 ? 'text-loss' : '';
  const pf =
    st.profitFactor === Infinity
      ? '∞'
      : st.profitFactor > 0
      ? formatNumber(st.profitFactor, 2)
      : '—';

  root.innerHTML = `
    <div class="modal-overlay" id="sdetail-overlay">
      <div class="modal modal-lg">
        <div class="modal-header">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="strategy-dot" style="background:${escapeHtml(strategy.color || '#3b82f6')};"></span>
            <span class="modal-title">${escapeHtml(strategy.name)}</span>
            <span class="badge ${statusBadgeClass(strategy.status)}">${escapeHtml(strategy.status || 'ACTIVE')}</span>
          </div>
          <button class="icon-btn" id="sdetail-close">&times;</button>
        </div>

        <div class="modal-body">
          ${
            strategy.description
              ? `<div class="text-secondary" style="font-size:13px;">${escapeHtml(strategy.description)}</div>`
              : ''
          }

          <div class="calc-panel">
            <div class="calc-grid">
              <div class="calc-item">
                <span class="calc-label">Net P&amp;L</span>
                <span class="calc-val mono ${pnlCls}">${escapeHtml(formatCurrency(st.netPnl, currency, true))}</span>
              </div>
              <div class="calc-item">
                <span class="calc-label">Win Rate</span>
                <span class="calc-val mono">${st.realizedCount ? `${formatNumber(st.winRate, 1)}%` : '—'}</span>
              </div>
              ${
                showPF
                  ? `
                <div class="calc-item">
                  <span class="calc-label">Profit Factor</span>
                  <span class="calc-val mono">${pf}</span>
                </div>
              `
                  : ''
              }
              ${
                showRR
                  ? `
                <div class="calc-item">
                  <span class="calc-label">Avg R</span>
                  <span class="calc-val mono">
                    ${st.avgR !== null ? `${st.avgR >= 0 ? '+' : ''}${formatNumber(st.avgR, 2)}R` : '—'}
                  </span>
                </div>
              `
                  : ''
              }
              <div class="calc-item">
                <span class="calc-label">Trades</span>
                <span class="calc-val mono">${st.tradeCount}</span>
              </div>
              <div class="calc-item">
                <span class="calc-label">Best Trade</span>
                <span class="calc-val mono text-profit">
                  ${st.bestTrade !== null ? escapeHtml(formatCurrency(st.bestTrade, currency, true)) : '—'}
                </span>
              </div>
              <div class="calc-item">
                <span class="calc-label">Worst Trade</span>
                <span class="calc-val mono text-loss">
                  ${st.worstTrade !== null ? escapeHtml(formatCurrency(st.worstTrade, currency, true)) : '—'}
                </span>
              </div>
              <div class="calc-item">
                <span class="calc-label">Avg Compliance</span>
                <span class="calc-val mono">
                  ${st.avgCompliance !== null ? `${formatNumber(st.avgCompliance, 0)}%` : '—'}
                </span>
              </div>
            </div>
          </div>

          <div class="grid-2">
            <div class="card">
              <div class="card-header"><span class="card-title">Entry Conditions</span></div>
              <div class="card-body" style="font-size:13px;">
                ${
                  strategy.entryConditions?.length
                    ? `<ol style="padding-left:18px;display:flex;flex-direction:column;gap:6px;">
                        ${strategy.entryConditions.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
                      </ol>`
                    : `<span class="text-muted">None defined.</span>`
                }
              </div>
            </div>

            <div class="card">
              <div class="card-header"><span class="card-title">Pre-Trade Checklist</span></div>
              <div class="card-body" style="font-size:13px;">
                ${
                  strategy.checklist?.length
                    ? `<ul style="padding-left:18px;display:flex;flex-direction:column;gap:6px;">
                        ${strategy.checklist.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
                      </ul>`
                    : `<span class="text-muted">None defined.</span>`
                }
              </div>
            </div>
          </div>

          ${
            strategy.rules?.length
              ? `
            <div class="card">
              <div class="card-header"><span class="card-title">Trading Rules</span></div>
              <div class="card-body" style="display:flex;flex-direction:column;gap:8px;font-size:13px;">
                ${strategy.rules
                  .map(
                    (r) => `
                  <div>
                    <span class="badge badge-muted" style="margin-right:6px;">${escapeHtml(r.category)}</span>
                    ${escapeHtml(r.text)}
                  </div>
                `
                  )
                  .join('')}
              </div>
            </div>
          `
              : ''
          }

          <div class="card">
            <div class="card-header">
              <span class="card-title">Linked Trades (${st.linkedTrades.length})</span>
            </div>
            ${
              st.linkedTrades.length
                ? `
              <div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Symbol</th>
                      <th>Side</th>
                      <th class="num">Comp.</th>
                      <th class="num">Net P&amp;L</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${st.linkedTrades
                      .slice(0, 10)
                      .map((t) => {
                        const m = calculateTradeMetrics(t);
                        const cls = m.netPnl > 0 ? 'text-profit' : m.netPnl < 0 ? 'text-loss' : '';
                        return `
                          <tr class="clickable" data-linked-trade="${escapeHtml(t.id)}">
                            <td class="mono text-secondary">${escapeHtml(formatShortDate(t.openedAt))}</td>
                            <td><strong>${escapeHtml(t.symbol)}</strong></td>
                            <td><span class="badge ${t.side === 'SHORT' ? 'badge-short' : 'badge-long'}">${escapeHtml(t.side)}</span></td>
                            <td class="num">${typeof t.compliancePct === 'number' ? `${formatNumber(t.compliancePct, 0)}%` : '—'}</td>
                            <td class="num ${cls}">${m.status === 'OPEN' ? 'Open' : escapeHtml(formatCurrency(m.netPnl, currency, true))}</td>
                          </tr>
                        `;
                      })
                      .join('')}
                  </tbody>
                </table>
              </div>
            `
                : `<div class="card-body text-muted" style="font-size:13px;">No trades logged with this strategy yet.</div>`
            }
          </div>
        </div>

        <div class="modal-footer" style="flex-wrap:wrap;">
          ${
            !isReadOnly
              ? `
            <button class="btn btn-danger" id="sd-del-btn" style="margin-right:auto;">Delete</button>
            <button class="btn btn-secondary" id="sd-edit-btn">Edit</button>
            <button class="btn btn-primary" id="sd-log-btn">+ Log Trade</button>
          `
              : `
            <span class="text-muted" style="margin-right:auto;font-size:12px;">Dev test strategy (read-only)</span>
            <button class="btn btn-ghost" id="sd-ok-btn">Close</button>
          `
          }
        </div>
      </div>
    </div>
  `;

  root.querySelector('#sdetail-close').addEventListener('click', closeModal);
  root.querySelector('#sd-ok-btn')?.addEventListener('click', closeModal);
  root.querySelector('#sdetail-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'sdetail-overlay') closeModal();
  });

  root.querySelector('#sd-edit-btn')?.addEventListener('click', () => openStrategyModal(strategy));
  root.querySelector('#sd-del-btn')?.addEventListener('click', () => openDeleteStrategyModal(strategy));
  root.querySelector('#sd-log-btn')?.addEventListener('click', () => {
    callbacks.onLogTradeWithStrategy?.(strategy.id);
  });

  root.querySelectorAll('[data-linked-trade]').forEach((row) => {
    row.addEventListener('click', () => {
      const found = activeTrades.find((t) => t.id === row.dataset.linkedTrade);
      if (found) callbacks.onInspectTrade?.(found);
    });
  });
}