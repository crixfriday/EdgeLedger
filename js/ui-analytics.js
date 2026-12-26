import {
  calculateAnalytics,
  formatCurrency,
  formatNumber,
  formatDuration,
  escapeHtml
} from './math.js';
import {
  state,
  getActiveTrades,
  getActiveStrategies,
  getStartingBalance,
  isDevDataActive,
  updatePreferences,
  applyViewPreset
} from './state.js';
import {
  mountInteractiveLineChart,
  mountInteractiveBarChart
} from './charts.js';

const MARKETS = ['Futures', 'Crypto', 'Forex', 'Stocks', 'Options', 'Other'];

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

function formatPF(val) {
  if (val === Infinity) return '∞';
  if (val > 0) return formatNumber(val, 2);
  return '—';
}

function formatR(val) {
  if (val === null || val === undefined) return '—';
  return `${val >= 0 ? '+' : ''}${formatNumber(val, 2)}R`;
}

const BREAKDOWN_LABELS = {
  strategy: 'Strategy',
  asset: 'Asset',
  session: 'Session',
  day: 'Day of Week',
  side: 'Direction'
};

export function renderAnalytics(container, { onOpenAuth, onOpenDev }) {
  const af = state.analytics;
  const prefs = state.preferences;
  const devActive = isDevDataActive();
  const trades = getActiveTrades();
  const strategies = getActiveStrategies();
  const currency = state.profile.currency || 'USD';
  const startingBalance = getStartingBalance();

  const data = calculateAnalytics(trades, strategies, {
    timeframe: af.timeframe,
    market: af.market,
    strategyId: af.strategyId,
    dateStyle: prefs.dateStyle,
    startingBalance
  });

  const showPF = Boolean(prefs.showProfitFactor);
  const showBars = Boolean(prefs.showBars);
  const showDD = Boolean(prefs.showDrawdown);
  const showExp = Boolean(prefs.showExpectancy);
  const showRR =
    prefs.showRiskReward === 'on' ||
    (prefs.showRiskReward === 'auto' && data.hasRiskData);

  const pnlCls = data.totalNetPnl > 0 ? 'text-profit' : data.totalNetPnl < 0 ? 'text-loss' : '';
  const expCls = data.expectancy > 0 ? 'text-profit' : data.expectancy < 0 ? 'text-loss' : '';
  const payoffText =
    data.payoffRatio === Infinity
      ? '∞'
      : data.payoffRatio > 0
      ? `1 : ${formatNumber(data.payoffRatio, 2)}`
      : '—';

  const netSubText =
    data.returnPct !== null
      ? `${data.returnPct >= 0 ? '+' : ''}${formatNumber(data.returnPct, 2)}% on ${formatCurrency(startingBalance, currency)}`
      : `Fees: ${formatCurrency(data.totalFees, currency)}`;

  const reportRows = data.reports[af.reportPeriod] || [];
  const reportRowsNewest = [...reportRows].reverse();
  const breakdownRows = data.breakdowns[af.breakdownTab] || [];
  const showColorDot = af.breakdownTab === 'strategy' || af.breakdownTab === 'side';

  const kpiCards = [
    `
      <div class="kpi-card">
        <span class="kpi-label">Total Net P&amp;L</span>
        <span class="kpi-value mono ${pnlCls}">${escapeHtml(formatCurrency(data.totalNetPnl, currency, true))}</span>
        <span class="kpi-sub mono">${escapeHtml(netSubText)}</span>
      </div>
    `,
    `
      <div class="kpi-card">
        <span class="kpi-label">Win Rate</span>
        <span class="kpi-value mono">${data.realizedCount ? `${formatNumber(data.winRate, 1)}%` : '—'}</span>
        <span class="kpi-sub mono">${data.wins}W &middot; ${data.losses}L${data.breakevens ? ` &middot; ${data.breakevens}BE` : ''}</span>
      </div>
    `
  ];

  if (showPF) {
    kpiCards.push(`
      <div class="kpi-card">
        <span class="kpi-label">Profit Factor</span>
        <span class="kpi-value mono">${formatPF(data.profitFactor)}</span>
        <span class="kpi-sub">Gross wins / gross losses</span>
      </div>
    `);
  }

  if (showRR) {
    kpiCards.push(`
      <div class="kpi-card">
        <span class="kpi-label">Risk / Reward</span>
        <span class="kpi-value mono">${data.avgR !== null ? formatR(data.avgR) : payoffText}</span>
        <span class="kpi-sub mono">Payoff Ratio: ${payoffText}</span>
      </div>
    `);
  }

  if (showDD) {
    kpiCards.push(`
      <div class="kpi-card">
        <span class="kpi-label">Max Drawdown</span>
        <span class="kpi-value mono ${data.maxDrawdown > 0 ? 'text-loss' : ''}">
          ${data.maxDrawdown > 0 ? `-${escapeHtml(formatCurrency(data.maxDrawdown, currency))}` : escapeHtml(formatCurrency(0, currency))}
        </span>
        <span class="kpi-sub mono">
          ${data.maxDrawdownPct !== null ? `${formatNumber(data.maxDrawdownPct, 2)}% off equity peak` : 'Peak-to-trough drop'}
        </span>
      </div>
    `);
  }

  if (showExp) {
    kpiCards.push(`
      <div class="kpi-card">
        <span class="kpi-label">Expectancy / Trade</span>
        <span class="kpi-value mono ${expCls}">${escapeHtml(formatCurrency(data.expectancy, currency, true))}</span>
        <span class="kpi-sub mono">Best streak: ${data.maxWinStreak}W / ${data.maxLossStreak}L</span>
      </div>
    `);
  }

  container.innerHTML = `
    ${
      devActive
        ? `
      <div class="dev-banner">
        <div>
          <div style="font-weight:600;color:var(--warning);font-size:13px;">
            Dev Testing Mode Active (${state.devMode.tradeCount} test trades)
          </div>
          <div class="text-secondary" style="font-size:12px;">
            Showing local test data only. Your real Firebase trades are untouched.
          </div>
        </div>
        <button id="an-dev-btn" class="btn btn-dev btn-sm">Configure Dev Data</button>
      </div>
    `
        : !state.user
        ? `
      <div class="card">
        <div class="card-body" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
          <div>
            <div style="font-weight:600;">Preview Analytics</div>
            <div class="text-secondary" style="font-size:13px;">
              Showing ${trades.length} sample trades. Sign in for your own data, or open Dev Mode to customize test numbers.
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button id="an-dev-btn" class="btn btn-dev btn-sm">Dev Mode</button>
            <button id="an-signin-btn" class="btn btn-primary btn-sm">Sign In</button>
          </div>
        </div>
      </div>
    `
        : ''
    }

    <!-- Filter & Customization Bar -->
    <section class="card">
      <div class="card-body">
        <div class="filter-bar">
          <div class="pill-group">
            ${['30D', '90D', 'YTD', 'ALL']
              .map(
                (tf) => `
              <button type="button" class="pill ${af.timeframe === tf ? 'active' : ''}" data-an-tf="${tf}">
                ${tf}
              </button>
            `
              )
              .join('')}
          </div>

          <select id="an-market" class="select" style="width:auto;">
            <option value="ALL" ${af.market === 'ALL' ? 'selected' : ''}>All Markets</option>
            ${MARKETS.map((m) => `<option value="${m}" ${af.market === m ? 'selected' : ''}>${m}</option>`).join('')}
          </select>

          <select id="an-strategy" class="select" style="width:auto;">
            <option value="ALL" ${af.strategyId === 'ALL' ? 'selected' : ''}>All Strategies</option>
            <option value="NONE" ${af.strategyId === 'NONE' ? 'selected' : ''}>No Strategy</option>
            ${strategies
              .map(
                (s) =>
                  `<option value="${escapeHtml(s.id)}" ${af.strategyId === s.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`
              )
              .join('')}
          </select>

          <div style="display:flex;align-items:center;gap:8px;margin-left:auto;">
            <span class="text-muted mono" style="font-size:12px;">
              ${data.realizedCount} closed &middot; ${data.openCount} open
            </span>
            <button type="button" id="an-customize-toggle" class="btn ${af.customizeOpen ? 'btn-primary' : 'btn-secondary'} btn-sm">
              Customize
            </button>
          </div>
        </div>

        ${
          af.customizeOpen
            ? `
          <div class="customize-panel">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
              <div>
                <div style="font-size:13px;font-weight:600;">View Level</div>
                <div class="text-muted" style="font-size:12px;">Switch between clean simple stats or full pro analytics</div>
              </div>
              <div class="pill-group">
                ${[
                  { id: 'simple', label: 'Simple' },
                  { id: 'standard', label: 'Standard' },
                  { id: 'advanced', label: 'Advanced' }
                ]
                  .map(
                    (p) => `
                  <button type="button" class="pill ${prefs.preset === p.id ? 'active' : ''}" data-preset="${p.id}">
                    ${p.label}
                  </button>
                `
                  )
                  .join('')}
              </div>
            </div>

            <div class="toggle-grid">
              <label class="toggle-row">
                <span>Progress Bars</span>
                <span class="switch">
                  <input type="checkbox" id="pref-bars" ${prefs.showBars ? 'checked' : ''} />
                  <span class="switch-slider"></span>
                </span>
              </label>

              <label class="toggle-row">
                <span>Profit Factor</span>
                <span class="switch">
                  <input type="checkbox" id="pref-pf" ${prefs.showProfitFactor ? 'checked' : ''} />
                  <span class="switch-slider"></span>
                </span>
              </label>

              <label class="toggle-row">
                <span>Drawdown Metrics</span>
                <span class="switch">
                  <input type="checkbox" id="pref-dd" ${prefs.showDrawdown ? 'checked' : ''} />
                  <span class="switch-slider"></span>
                </span>
              </label>

              <label class="toggle-row">
                <span>Expectancy Card</span>
                <span class="switch">
                  <input type="checkbox" id="pref-exp" ${prefs.showExpectancy ? 'checked' : ''} />
                  <span class="switch-slider"></span>
                </span>
              </label>
            </div>

            <div class="form-grid-2">
              <div class="form-group">
                <label class="form-label">Risk / Reward (R-Multiple)</label>
                <select id="pref-rr" class="select">
                  <option value="auto" ${prefs.showRiskReward === 'auto' ? 'selected' : ''}>Auto (Show only if Stop Loss is logged)</option>
                  <option value="on" ${prefs.showRiskReward === 'on' ? 'selected' : ''}>Always Show</option>
                  <option value="off" ${prefs.showRiskReward === 'off' ? 'selected' : ''}>Hidden</option>
                </select>
              </div>

              <div class="form-group">
                <label class="form-label">Report Date Style</label>
                <select id="pref-date" class="select">
                  <option value="compact" ${prefs.dateStyle === 'compact' ? 'selected' : ''}>23 Dec · Tue (Clean)</option>
                  <option value="short" ${prefs.dateStyle === 'short' ? 'selected' : ''}>Dec 23 · Tue, 2026</option>
                  <option value="iso" ${prefs.dateStyle === 'iso' ? 'selected' : ''}>2026-12-23 · Tue (ISO)</option>
                </select>
              </div>
            </div>
          </div>
        `
            : ''
        }
      </div>
    </section>

    <!-- Core KPI Grid -->
    <section class="kpi-grid-auto">
      ${kpiCards.join('')}
    </section>

    <!-- Interactive Equity & Drawdown Charts -->
    <section class="${showDD ? 'grid-2' : ''}">
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Equity Curve</div>
            <div class="card-subtitle">${startingBalance > 0 ? 'Account balance across closed trades' : 'Cumulative net P&L across closed trades'}</div>
          </div>
        </div>
        <div class="card-body">
          <div id="an-equity-chart"></div>
        </div>
      </div>

      ${
        showDD
          ? `
        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Drawdown Curve</div>
              <div class="card-subtitle">Distance below equity high-water mark</div>
            </div>
          </div>
          <div class="card-body">
            <div id="an-dd-chart"></div>
          </div>
        </div>
      `
          : ''
      }
    </section>

    <!-- Periodic Reports (Daily / Weekly / Monthly) -->
    <section class="card">
      <div class="card-header">
        <div>
          <div class="card-title">Performance Reports</div>
          <div class="card-subtitle">Tap or hover any bar to inspect period stats</div>
        </div>
        <div class="pill-group">
          ${[
            { id: 'daily', label: 'Daily' },
            { id: 'weekly', label: 'Weekly' },
            { id: 'monthly', label: 'Monthly' }
          ]
            .map(
              (p) => `
            <button type="button" class="pill ${af.reportPeriod === p.id ? 'active' : ''}" data-an-period="${p.id}">
              ${p.label}
            </button>
          `
            )
            .join('')}
        </div>
      </div>

      <div class="card-body">
        <div id="an-bar-chart"></div>
      </div>

      ${
        reportRowsNewest.length
          ? `
        <div class="table-wrap desktop-table" style="border-top:1px solid var(--border-subtle);">
          <table class="data-table">
            <thead>
              <tr>
                <th>Period</th>
                <th class="num">Trades</th>
                <th class="num">Win Rate</th>
                ${showPF ? `<th class="num">Profit Factor</th>` : ''}
                ${showRR ? `<th class="num">Avg R</th>` : ''}
                <th class="num">Net P&amp;L</th>
              </tr>
            </thead>
            <tbody>
              ${reportRowsNewest
                .map((r) => {
                  const cls = r.netPnl > 0 ? 'text-profit' : r.netPnl < 0 ? 'text-loss' : '';
                  return `
                    <tr>
                      <td>
                        <div class="date-cell">
                          <strong class="mono">${escapeHtml(r.label)}</strong>
                          ${r.sub ? `<span class="date-badge-sub">${escapeHtml(r.sub)}</span>` : ''}
                        </div>
                      </td>
                      <td class="num">${r.trades}</td>
                      <td class="num">${renderWinRateVisual(r.winRate, showBars)}</td>
                      ${showPF ? `<td class="num">${formatPF(r.profitFactor)}</td>` : ''}
                      ${showRR ? `<td class="num">${formatR(r.avgR)}</td>` : ''}
                      <td class="num ${cls}">${escapeHtml(formatCurrency(r.netPnl, currency, true))}</td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>

        <div class="metric-card-list" style="border-top:1px solid var(--border-subtle);">
          ${reportRowsNewest
            .map((r) => {
              const cls = r.netPnl > 0 ? 'text-profit' : r.netPnl < 0 ? 'text-loss' : '';
              return `
                <div class="metric-card">
                  <div class="metric-card-head">
                    <div class="date-cell">
                      <strong class="mono">${escapeHtml(r.label)}</strong>
                      ${r.sub ? `<span class="date-badge-sub">${escapeHtml(r.sub)}</span>` : ''}
                    </div>
                    <span class="mono ${cls}" style="font-weight:600;">
                      ${escapeHtml(formatCurrency(r.netPnl, currency, true))}
                    </span>
                  </div>
                  <div class="metric-card-grid">
                    <div class="calc-item">
                      <span class="calc-label">Trades</span>
                      <span class="mono">${r.trades} (${r.wins}W/${r.losses}L)</span>
                    </div>
                    <div class="calc-item">
                      <span class="calc-label">Win Rate</span>
                      <span class="mono">${formatNumber(r.winRate, 0)}%</span>
                    </div>
                    ${
                      showPF
                        ? `
                      <div class="calc-item">
                        <span class="calc-label">Profit Factor</span>
                        <span class="mono">${formatPF(r.profitFactor)}</span>
                      </div>
                    `
                        : showRR
                        ? `
                      <div class="calc-item">
                        <span class="calc-label">Avg R</span>
                        <span class="mono">${formatR(r.avgR)}</span>
                      </div>
                    `
                        : ''
                    }
                  </div>
                  ${
                    showBars
                      ? `
                    <div class="progress-bar">
                      <span class="progress-fill" style="width:${Math.min(100, r.winRate).toFixed(0)}%;background:${r.winRate >= 55 ? '#10b981' : r.winRate >= 40 ? '#3b82f6' : '#ef4444'};"></span>
                    </div>
                  `
                      : ''
                  }
                </div>
              `;
            })
            .join('')}
        </div>
      `
          : ''
      }
    </section>

    <!-- Breakdown by Strategy, Asset, Session, Day, Direction -->
    <section class="card">
      <div class="card-header">
        <div>
          <div class="card-title">Performance Breakdown</div>
          <div class="card-subtitle">Compare results by strategy, asset, session, weekday, or direction</div>
        </div>
      </div>

      <div class="tabs" style="padding: 0 18px; overflow-x: auto; white-space: nowrap;">
        ${[
          { id: 'strategy', label: 'Strategy' },
          { id: 'asset', label: 'Asset' },
          { id: 'session', label: 'Session' },
          { id: 'day', label: 'Day' },
          { id: 'side', label: 'Long / Short' }
        ]
          .map(
            (t) => `
          <button type="button" class="tab ${af.breakdownTab === t.id ? 'active' : ''}" data-an-tab="${t.id}">
            ${t.label}
          </button>
        `
          )
          .join('')}
      </div>

      ${
        breakdownRows.length
          ? `
        <div class="table-wrap desktop-table">
          <table class="data-table">
            <thead>
              <tr>
                <th>${escapeHtml(BREAKDOWN_LABELS[af.breakdownTab] || 'Group')}</th>
                <th class="num">Trades</th>
                <th class="num">Win Rate</th>
                ${showPF ? `<th class="num">Profit Factor</th>` : ''}
                ${showRR ? `<th class="num">Avg R</th>` : ''}
                <th class="num">Net P&amp;L</th>
              </tr>
            </thead>
            <tbody>
              ${breakdownRows
                .map((b) => {
                  const cls = b.netPnl > 0 ? 'text-profit' : b.netPnl < 0 ? 'text-loss' : '';
                  return `
                    <tr>
                      <td>
                        <div style="display:flex;align-items:center;gap:8px;">
                          ${
                            showColorDot
                              ? `<span class="strategy-dot" style="background:${escapeHtml(b.color || '#71717a')};"></span>`
                              : ''
                          }
                          <div>
                            <strong>${escapeHtml(b.label)}</strong>
                            ${b.sub ? `<div class="text-muted" style="font-size:11px;">${escapeHtml(b.sub)}</div>` : ''}
                          </div>
                        </div>
                      </td>
                      <td class="num">${b.trades}</td>
                      <td class="num">${renderWinRateVisual(b.winRate, showBars)}</td>
                      ${showPF ? `<td class="num">${formatPF(b.profitFactor)}</td>` : ''}
                      ${showRR ? `<td class="num">${formatR(b.avgR)}</td>` : ''}
                      <td class="num ${cls}">${escapeHtml(formatCurrency(b.netPnl, currency, true))}</td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>

        <div class="metric-card-list">
          ${breakdownRows
            .map((b) => {
              const cls = b.netPnl > 0 ? 'text-profit' : b.netPnl < 0 ? 'text-loss' : '';
              return `
                <div class="metric-card">
                  <div class="metric-card-head">
                    <div style="display:flex;align-items:center;gap:8px;min-width:0;">
                      ${
                        showColorDot
                          ? `<span class="strategy-dot" style="background:${escapeHtml(b.color || '#71717a')};"></span>`
                          : ''
                      }
                      <div style="min-width:0;">
                        <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(b.label)}</div>
                        ${b.sub ? `<div class="text-muted" style="font-size:11px;">${escapeHtml(b.sub)}</div>` : ''}
                      </div>
                    </div>
                    <span class="mono ${cls}" style="font-weight:600;">
                      ${escapeHtml(formatCurrency(b.netPnl, currency, true))}
                    </span>
                  </div>

                  <div class="metric-card-grid">
                    <div class="calc-item">
                      <span class="calc-label">Trades</span>
                      <span class="mono">${b.trades} (${b.wins}W/${b.losses}L)</span>
                    </div>
                    <div class="calc-item">
                      <span class="calc-label">Win Rate</span>
                      <span class="mono">${formatNumber(b.winRate, 1)}%</span>
                    </div>
                    ${
                      showPF
                        ? `
                      <div class="calc-item">
                        <span class="calc-label">Profit Factor</span>
                        <span class="mono">${formatPF(b.profitFactor)}</span>
                      </div>
                    `
                        : showRR
                        ? `
                      <div class="calc-item">
                        <span class="calc-label">Avg R</span>
                        <span class="mono">${formatR(b.avgR)}</span>
                      </div>
                    `
                        : ''
                    }
                  </div>

                  ${
                    showBars
                      ? `
                    <div class="progress-bar">
                      <span class="progress-fill" style="width:${Math.min(100, b.winRate).toFixed(0)}%;background:${b.winRate >= 55 ? '#10b981' : b.winRate >= 40 ? '#3b82f6' : '#ef4444'};"></span>
                    </div>
                  `
                      : ''
                  }
                </div>
              `;
            })
            .join('')}
        </div>
      `
          : `
        <div class="empty-state">
          <div class="empty-title">No breakdown data yet</div>
          <div class="empty-desc">Close trades matching your active filters to populate this table.</div>
        </div>
      `
      }

      <div class="stat-row-strip">
        <div class="calc-item">
          <span class="calc-label">Avg Win</span>
          <span class="calc-val mono text-profit">${escapeHtml(formatCurrency(data.avgWin, currency))}</span>
        </div>
        <div class="calc-item">
          <span class="calc-label">Avg Loss</span>
          <span class="calc-val mono text-loss">-${escapeHtml(formatCurrency(data.avgLoss, currency))}</span>
        </div>
        ${
          data.avgHoldMs !== null
            ? `
          <div class="calc-item">
            <span class="calc-label">Avg Hold (W / L)</span>
            <span class="calc-val mono">${escapeHtml(formatDuration(data.avgHoldMs))}</span>
            <span class="text-muted mono" style="font-size:11px;">
              ${escapeHtml(formatDuration(data.avgWinHoldMs))} / ${escapeHtml(formatDuration(data.avgLossHoldMs))}
            </span>
          </div>
        `
            : ''
        }
        <div class="calc-item">
          <span class="calc-label">Total Fees</span>
          <span class="calc-val mono">${escapeHtml(formatCurrency(data.totalFees, currency))}</span>
        </div>
        <div class="calc-item">
          <span class="calc-label">Total Trades</span>
          <span class="calc-val mono">${data.totalTrades}</span>
        </div>
      </div>
    </section>
  `;

  mountInteractiveLineChart(container.querySelector('#an-equity-chart'), {
    points: data.equityPoints,
    baseline: startingBalance,
    currency,
    mode: 'equity',
    emptyText: 'Close a trade to see your equity curve.'
  });

  if (showDD) {
    mountInteractiveLineChart(container.querySelector('#an-dd-chart'), {
      points: data.drawdownPoints,
      currency,
      mode: 'drawdown',
      emptyText: 'No closed trade drawdown data yet.'
    });
  }

  mountInteractiveBarChart(container.querySelector('#an-bar-chart'), {
    rows: reportRows,
    currency
  });

  container.querySelector('#an-signin-btn')?.addEventListener('click', onOpenAuth);
  container.querySelector('#an-dev-btn')?.addEventListener('click', onOpenDev);

  container.querySelector('#an-customize-toggle')?.addEventListener('click', () => {
    state.analytics.customizeOpen = !state.analytics.customizeOpen;
    renderAnalytics(container, { onOpenAuth, onOpenDev });
  });

  container.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyViewPreset(btn.dataset.preset);
    });
  });

  container.querySelector('#pref-bars')?.addEventListener('change', (e) => {
    updatePreferences({ showBars: e.target.checked });
  });

  container.querySelector('#pref-pf')?.addEventListener('change', (e) => {
    updatePreferences({ showProfitFactor: e.target.checked });
  });

  container.querySelector('#pref-dd')?.addEventListener('change', (e) => {
    updatePreferences({ showDrawdown: e.target.checked });
  });

  container.querySelector('#pref-exp')?.addEventListener('change', (e) => {
    updatePreferences({ showExpectancy: e.target.checked });
  });

  container.querySelector('#pref-rr')?.addEventListener('change', (e) => {
    updatePreferences({ showRiskReward: e.target.value });
  });

  container.querySelector('#pref-date')?.addEventListener('change', (e) => {
    updatePreferences({ dateStyle: e.target.value });
  });

  container.querySelectorAll('[data-an-tf]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.analytics.timeframe = btn.dataset.anTf;
      renderAnalytics(container, { onOpenAuth, onOpenDev });
    });
  });

  container.querySelector('#an-market')?.addEventListener('change', (e) => {
    state.analytics.market = e.target.value;
    renderAnalytics(container, { onOpenAuth, onOpenDev });
  });

  container.querySelector('#an-strategy')?.addEventListener('change', (e) => {
    state.analytics.strategyId = e.target.value;
    renderAnalytics(container, { onOpenAuth, onOpenDev });
  });

  container.querySelectorAll('[data-an-period]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.analytics.reportPeriod = btn.dataset.anPeriod;
      renderAnalytics(container, { onOpenAuth, onOpenDev });
    });
  });

  container.querySelectorAll('[data-an-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.analytics.breakdownTab = btn.dataset.anTab;
      renderAnalytics(container, { onOpenAuth, onOpenDev });
    });
  });
}