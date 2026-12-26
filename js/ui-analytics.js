import {
  calculateAnalytics,
  formatCurrency,
  formatNumber,
  escapeHtml
} from './math.js';
import {
  state,
  getActiveTrades,
  getActiveStrategies,
  isDevDataActive,
  updatePreferences,
  applyViewPreset
} from './state.js';

const MARKETS = ['Futures', 'Crypto', 'Forex', 'Stocks', 'Options', 'Other'];

function formatCompactMoney(val, currency = 'USD', signed = false) {
  const num = Number(val) || 0;
  const abs = Math.abs(num);
  const sym = currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : currency === 'JPY' ? '¥' : '$';
  let body;

  if (abs >= 1000000) body = `${(abs / 1000000).toFixed(1)}M`;
  else if (abs >= 1000) body = `${(abs / 1000).toFixed(1)}k`;
  else if (abs >= 100) body = `${Math.round(abs)}`;
  else body = `${abs.toFixed(0)}`;

  if (num < 0) return `-${sym}${body}`;
  if (signed && num > 0) return `+${sym}${body}`;
  return `${sym}${body}`;
}

function renderEquityChart(points, currency) {
  if (!points || points.length < 2) {
    return `
      <div class="empty-state" style="padding: 52px 16px;">
        <div class="empty-desc">Close a trade to see your equity curve.</div>
      </div>
    `;
  }

  const width = 600;
  const height = 210;
  const padY = 14;

  const values = points.map((p) => p.value);
  const minVal = Math.min(...values, 0);
  const maxVal = Math.max(...values, 0);
  const range = maxVal - minVal || 1;
  const midVal = (maxVal + minVal) / 2;

  const coords = points.map((p, i) => {
    const x = (i / (points.length - 1)) * width;
    const y = height - padY - ((p.value - minVal) / range) * (height - padY * 2);
    return { x, y, ...p };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const zeroY = height - padY - ((0 - minVal) / range) * (height - padY * 2);
  const areaPath = `${linePath} L ${width} ${zeroY.toFixed(1)} L 0 ${zeroY.toFixed(1)} Z`;

  const last = coords[coords.length - 1];
  const color = last.value >= 0 ? '#10b981' : '#ef4444';
  const fillId = last.value >= 0 ? 'anEqPos' : 'anEqNeg';
  const midPoint = points[Math.floor(points.length / 2)];

  return `
    <div class="chart-frame">
      <div class="chart-y-axis mono">
        <span>${escapeHtml(formatCompactMoney(maxVal, currency, true))}</span>
        <span>${escapeHtml(formatCompactMoney(midVal, currency, true))}</span>
        <span>${escapeHtml(formatCompactMoney(minVal, currency, true))}</span>
      </div>
      <div>
        <div class="chart-wrap">
          <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-label="Equity curve">
            <defs>
              <linearGradient id="anEqPos" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#10b981" stop-opacity="0.26" />
                <stop offset="100%" stop-color="#10b981" stop-opacity="0" />
              </linearGradient>
              <linearGradient id="anEqNeg" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#ef4444" stop-opacity="0.26" />
                <stop offset="100%" stop-color="#ef4444" stop-opacity="0" />
              </linearGradient>
            </defs>
            <line x1="0" y1="${padY}" x2="${width}" y2="${padY}" stroke="#202026" stroke-width="1" vector-effect="non-scaling-stroke" />
            <line x1="0" y1="${zeroY.toFixed(1)}" x2="${width}" y2="${zeroY.toFixed(1)}" stroke="#32323c" stroke-dasharray="4 4" stroke-width="1" vector-effect="non-scaling-stroke" />
            <line x1="0" y1="${height - padY}" x2="${width}" y2="${height - padY}" stroke="#202026" stroke-width="1" vector-effect="non-scaling-stroke" />
            <path d="${areaPath}" fill="url(#${fillId})" />
            <path d="${linePath}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />
          </svg>
        </div>
        <div class="chart-x-axis mono">
          <span>${escapeHtml(points[1]?.label || 'Start')}</span>
          <span>${escapeHtml(midPoint?.label || '')}</span>
          <span>${escapeHtml(last.label || '')}</span>
        </div>
      </div>
    </div>
  `;
}

function renderDrawdownChart(points, maxDrawdown, currency) {
  if (!points || points.length < 2) {
    return `
      <div class="empty-state" style="padding: 52px 16px;">
        <div class="empty-desc">No closed trade drawdown data yet.</div>
      </div>
    `;
  }

  const width = 600;
  const height = 210;
  const padY = 14;

  const minVal = Math.min(...points.map((p) => p.value), 0);
  const range = Math.abs(minVal) || 1;

  const coords = points.map((p, i) => {
    const x = (i / (points.length - 1)) * width;
    const y = padY + (Math.abs(p.value) / range) * (height - padY * 2);
    return { x, y, ...p };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${width} ${padY} L 0 ${padY} Z`;

  const last = coords[coords.length - 1];
  const midPoint = points[Math.floor(points.length / 2)];

  return `
    <div class="chart-frame">
      <div class="chart-y-axis mono">
        <span>${escapeHtml(formatCompactMoney(0, currency))}</span>
        <span>${escapeHtml(formatCompactMoney(-maxDrawdown / 2, currency))}</span>
        <span>${escapeHtml(formatCompactMoney(-maxDrawdown, currency))}</span>
      </div>
      <div>
        <div class="chart-wrap">
          <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-label="Drawdown curve">
            <defs>
              <linearGradient id="anDdFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#ef4444" stop-opacity="0.05" />
                <stop offset="100%" stop-color="#ef4444" stop-opacity="0.3" />
              </linearGradient>
            </defs>
            <line x1="0" y1="${padY}" x2="${width}" y2="${padY}" stroke="#32323c" stroke-dasharray="4 4" stroke-width="1" vector-effect="non-scaling-stroke" />
            <line x1="0" y1="${(height / 2).toFixed(1)}" x2="${width}" y2="${(height / 2).toFixed(1)}" stroke="#202026" stroke-width="1" vector-effect="non-scaling-stroke" />
            <line x1="0" y1="${height - padY}" x2="${width}" y2="${height - padY}" stroke="#202026" stroke-width="1" vector-effect="non-scaling-stroke" />
            <path d="${areaPath}" fill="url(#anDdFill)" />
            <path d="${linePath}" fill="none" stroke="#ef4444" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />
          </svg>
        </div>
        <div class="chart-x-axis mono">
          <span>${escapeHtml(points[1]?.label || 'Start')}</span>
          <span>${escapeHtml(midPoint?.label || '')}</span>
          <span>${escapeHtml(last.label || '')}</span>
        </div>
      </div>
    </div>
  `;
}

function renderReportBarsHtml(rows, currency) {
  if (!rows || !rows.length) {
    return `
      <div class="empty-state" style="padding: 36px 16px;">
        <div class="empty-desc">No closed trades in this period.</div>
      </div>
    `;
  }

  const slice = rows.slice(-14);
  const maxAbs = Math.max(...slice.map((r) => Math.abs(r.netPnl)), 1);

  return `
    <div class="bar-chart-scroll">
      <div class="bar-chart-stage">
        ${slice
          .map((r) => {
            const pct = Math.max(6, Math.round((Math.abs(r.netPnl) / maxAbs) * 100));
            const isPos = r.netPnl >= 0;
            const valCls = r.netPnl > 0 ? 'text-profit' : r.netPnl < 0 ? 'text-loss' : 'text-muted';
            const tip = `${r.label}: ${formatCurrency(r.netPnl, currency, true)} (${r.trades} trades)`;

            return `
              <div class="bar-col" title="${escapeHtml(tip)}">
                <span class="bar-val-tag ${valCls}">
                  ${escapeHtml(formatCompactMoney(r.netPnl, currency, true))}
                </span>
                <div class="bar-plot">
                  <div class="bar-half bar-half-pos">
                    ${isPos ? `<div class="bar-pillar bar-pillar-pos" style="height:${pct}%;"></div>` : ''}
                  </div>
                  <div class="bar-half bar-half-neg">
                    ${!isPos ? `<div class="bar-pillar bar-pillar-neg" style="height:${pct}%;"></div>` : ''}
                  </div>
                </div>
                <span class="bar-date-label">${escapeHtml(r.axis || r.label)}</span>
              </div>
            `;
          })
          .join('')}
      </div>
    </div>
  `;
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

function formatPF(val) {
  if (val === Infinity) return '∞';
  if (val > 0) return formatNumber(val, 2);
  return '—';
}

function formatR(val) {
  if (val === null || val === undefined) return '—';
  return `${val >= 0 ? '+' : ''}${formatNumber(val, 2)}R`;
}

export function renderAnalytics(container, { onOpenAuth, onOpenDev }) {
  const af = state.analytics;
  const prefs = state.preferences;
  const devActive = isDevDataActive();
  const trades = getActiveTrades();
  const strategies = getActiveStrategies();
  const currency = state.profile.currency || 'USD';

  const data = calculateAnalytics(trades, strategies, {
    timeframe: af.timeframe,
    market: af.market,
    strategyId: af.strategyId,
    dateStyle: prefs.dateStyle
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

  const lastEquity = data.equityPoints[data.equityPoints.length - 1]?.value || 0;
  const reportRows = data.reports[af.reportPeriod] || [];
  const reportRowsNewest = [...reportRows].reverse();
  const breakdownRows = data.breakdowns[af.breakdownTab] || [];

  const kpiCards = [
    `
      <div class="kpi-card">
        <span class="kpi-label">Total Net P&amp;L</span>
        <span class="kpi-value mono ${pnlCls}">${escapeHtml(formatCurrency(data.totalNetPnl, currency, true))}</span>
        <span class="kpi-sub mono">Fees: ${escapeHtml(formatCurrency(data.totalFees, currency))}</span>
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
          ${data.maxDrawdownPct !== null ? `${formatNumber(data.maxDrawdownPct, 1)}% off peak` : 'Peak-to-trough drop'}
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

    <!-- Equity & Drawdown Charts -->
    <section class="${showDD ? 'grid-2' : ''}">
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Equity Curve</div>
            <div class="card-subtitle">Cumulative net P&amp;L across closed trades</div>
          </div>
          <span class="chart-stat-pill mono ${lastEquity > 0 ? 'text-profit' : lastEquity < 0 ? 'text-loss' : ''}">
            ${escapeHtml(formatCurrency(lastEquity, currency, true))}
          </span>
        </div>
        <div class="card-body">
          ${renderEquityChart(data.equityPoints, currency)}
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
            <span class="chart-stat-pill mono ${data.maxDrawdown > 0 ? 'text-loss' : ''}">
              Max DD ${data.maxDrawdown > 0 ? `-${escapeHtml(formatCurrency(data.maxDrawdown, currency))}` : escapeHtml(formatCurrency(0, currency))}
            </span>
          </div>
          <div class="card-body">
            ${renderDrawdownChart(data.drawdownPoints, data.maxDrawdown, currency)}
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
          <div class="card-subtitle">Net P&amp;L grouped by day, week, or month</div>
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
        ${renderReportBarsHtml(reportRows, currency)}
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

    <!-- Breakdown by Strategy, Asset, Session -->
    <section class="card">
      <div class="card-header">
        <div>
          <div class="card-title">Performance Breakdown</div>
          <div class="card-subtitle">Compare results by strategy, asset, or trading session (UTC)</div>
        </div>
      </div>

      <div class="tabs" style="padding: 0 18px;">
        ${[
          { id: 'strategy', label: 'By Strategy' },
          { id: 'asset', label: 'By Asset' },
          { id: 'session', label: 'By Session' }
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
                <th>${af.breakdownTab === 'strategy' ? 'Strategy' : af.breakdownTab === 'asset' ? 'Asset' : 'Session'}</th>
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
                            af.breakdownTab === 'strategy'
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
                        af.breakdownTab === 'strategy'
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