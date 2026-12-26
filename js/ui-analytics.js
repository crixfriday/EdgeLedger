import {
  calculateAnalytics,
  formatCurrency,
  formatNumber,
  escapeHtml
} from './math.js';
import { state, getActiveTrades } from './state.js';

const MARKETS = ['Futures', 'Crypto', 'Forex', 'Stocks', 'Options', 'Other'];

function renderEquitySvg(points, currency) {
  if (!points || points.length < 2) {
    return `
      <div class="empty-state" style="padding: 56px 16px;">
        <div class="empty-desc">Close a trade to see your equity curve.</div>
      </div>
    `;
  }

  const width = 600;
  const height = 210;
  const padX = 16;
  const padY = 22;

  const values = points.map((p) => p.value);
  const minVal = Math.min(...values, 0);
  const maxVal = Math.max(...values, 0);
  const range = maxVal - minVal || 1;

  const coords = points.map((p, i) => {
    const x = padX + (i / (points.length - 1)) * (width - padX * 2);
    const y = height - padY - ((p.value - minVal) / range) * (height - padY * 2);
    return { x, y, ...p };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const zeroY = height - padY - ((0 - minVal) / range) * (height - padY * 2);
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)} L ${coords[0].x.toFixed(1)} ${zeroY.toFixed(1)} Z`;

  const last = coords[coords.length - 1];
  const color = last.value >= 0 ? '#10b981' : '#ef4444';
  const fillId = last.value >= 0 ? 'anEqPos' : 'anEqNeg';

  return `
    <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-label="Equity curve">
      <defs>
        <linearGradient id="anEqPos" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#10b981" stop-opacity="0.28" />
          <stop offset="100%" stop-color="#10b981" stop-opacity="0" />
        </linearGradient>
        <linearGradient id="anEqNeg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ef4444" stop-opacity="0.28" />
          <stop offset="100%" stop-color="#ef4444" stop-opacity="0" />
        </linearGradient>
      </defs>
      <line x1="${padX}" y1="${zeroY.toFixed(1)}" x2="${width - padX}" y2="${zeroY.toFixed(1)}" stroke="#2a2a32" stroke-dasharray="4 4" stroke-width="1" />
      <path d="${areaPath}" fill="url(#${fillId})" />
      <path d="${linePath}" fill="none" stroke="${color}" stroke-width="2.2" />
      <circle cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="4" fill="${color}" />
      <text x="${width - padX}" y="14" text-anchor="end" fill="#a1a1aa" font-size="11" font-family="JetBrains Mono, monospace">
        ${escapeHtml(formatCurrency(last.value, currency, true))}
      </text>
    </svg>
  `;
}

function renderDrawdownSvg(points, maxDrawdown, currency) {
  if (!points || points.length < 2) {
    return `
      <div class="empty-state" style="padding: 56px 16px;">
        <div class="empty-desc">No closed trade drawdown data yet.</div>
      </div>
    `;
  }

  const width = 600;
  const height = 210;
  const padX = 16;
  const padY = 22;

  const minVal = Math.min(...points.map((p) => p.value), 0);
  const range = Math.abs(minVal) || 1;

  const coords = points.map((p, i) => {
    const x = padX + (i / (points.length - 1)) * (width - padX * 2);
    const y = padY + (Math.abs(p.value) / range) * (height - padY * 2);
    return { x, y, ...p };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${padY} L ${coords[0].x.toFixed(1)} ${padY} Z`;

  return `
    <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-label="Drawdown curve">
      <defs>
        <linearGradient id="anDdFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ef4444" stop-opacity="0.06" />
          <stop offset="100%" stop-color="#ef4444" stop-opacity="0.32" />
        </linearGradient>
      </defs>
      <line x1="${padX}" y1="${padY}" x2="${width - padX}" y2="${padY}" stroke="#2a2a32" stroke-dasharray="4 4" stroke-width="1" />
      <path d="${areaPath}" fill="url(#anDdFill)" />
      <path d="${linePath}" fill="none" stroke="#ef4444" stroke-width="2" />
      <text x="${width - padX}" y="14" text-anchor="end" fill="#a1a1aa" font-size="11" font-family="JetBrains Mono, monospace">
        Max DD: ${maxDrawdown > 0 ? `-${escapeHtml(formatCurrency(maxDrawdown, currency))}` : escapeHtml(formatCurrency(0, currency))}
      </text>
    </svg>
  `;
}

function renderReportBarsSvg(rows, currency) {
  if (!rows || !rows.length) {
    return `
      <div class="empty-state" style="padding: 40px 16px;">
        <div class="empty-desc">No closed trades in this period.</div>
      </div>
    `;
  }

  const slice = rows.slice(-18);
  const width = Math.max(520, slice.length * 42);
  const height = 185;
  const padX = 16;
  const padTop = 18;
  const padBottom = 28;
  const plotH = height - padTop - padBottom;

  const maxAbs = Math.max(...slice.map((r) => Math.abs(r.netPnl)), 1);
  const zeroY = padTop + plotH / 2;
  const step = (width - padX * 2) / slice.length;
  const barW = Math.min(26, Math.max(10, step * 0.58));

  const bars = slice
    .map((r, i) => {
      const cx = padX + i * step + step / 2;
      const barH = Math.max(2, (Math.abs(r.netPnl) / maxAbs) * (plotH / 2 - 4));
      const y = r.netPnl >= 0 ? zeroY - barH : zeroY;
      const fill = r.netPnl >= 0 ? '#10b981' : '#ef4444';
      const title = `${r.label}: ${formatCurrency(r.netPnl, currency, true)} (${r.trades} trades)`;

      return `
        <g>
          <title>${escapeHtml(title)}</title>
          <rect x="${(cx - barW / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="3" fill="${fill}" opacity="0.9" />
          <text x="${cx.toFixed(1)}" y="${height - 8}" text-anchor="middle" fill="#71717a" font-size="10" font-family="JetBrains Mono, monospace">
            ${escapeHtml(r.label.slice(0, 7))}
          </text>
        </g>
      `;
    })
    .join('');

  return `
    <svg viewBox="0 0 ${width} ${height}" aria-label="Period P&amp;L bars">
      <line x1="${padX}" y1="${zeroY.toFixed(1)}" x2="${width - padX}" y2="${zeroY.toFixed(1)}" stroke="#2a2a32" stroke-width="1" />
      ${bars}
    </svg>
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

export function renderAnalytics(container, { onOpenAuth }) {
  const af = state.analytics;
  const trades = getActiveTrades();
  const currency = state.profile.currency || 'USD';
  const data = calculateAnalytics(trades, state.strategies, {
    timeframe: af.timeframe,
    market: af.market,
    strategyId: af.strategyId
  });

  const pnlCls = data.totalNetPnl > 0 ? 'text-profit' : data.totalNetPnl < 0 ? 'text-loss' : '';
  const expCls = data.expectancy > 0 ? 'text-profit' : data.expectancy < 0 ? 'text-loss' : '';
  const payoffText =
    data.payoffRatio === Infinity
      ? '∞'
      : data.payoffRatio > 0
      ? `1 : ${formatNumber(data.payoffRatio, 2)}`
      : '—';

  const reportRows = data.reports[af.reportPeriod] || [];
  const reportRowsNewest = [...reportRows].reverse();
  const breakdownRows = data.breakdowns[af.breakdownTab] || [];

  container.innerHTML = `
    ${
      !state.user
        ? `
      <div class="card">
        <div class="card-body" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
          <div>
            <div style="font-weight:600;">Preview Analytics</div>
            <div class="text-secondary" style="font-size:13px;">
              Showing sample trade stats. Sign in to analyze your own live trading history.
            </div>
          </div>
          <button id="an-signin-btn" class="btn btn-primary btn-sm">Sign In</button>
        </div>
      </div>
    `
        : ''
    }

    <!-- Filter Controls -->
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
            ${state.strategies
              .map(
                (s) =>
                  `<option value="${escapeHtml(s.id)}" ${af.strategyId === s.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`
              )
              .join('')}
          </select>

          <span class="text-muted mono" style="margin-left:auto;font-size:12px;">
            ${data.realizedCount} closed &middot; ${data.openCount} open
          </span>
        </div>
      </div>
    </section>

    <!-- Core KPI Grid -->
    <section class="kpi-grid-3">
      <div class="kpi-card">
        <span class="kpi-label">Total Net P&amp;L</span>
        <span class="kpi-value mono ${pnlCls}">${escapeHtml(formatCurrency(data.totalNetPnl, currency, true))}</span>
        <span class="kpi-sub mono">Fees: ${escapeHtml(formatCurrency(data.totalFees, currency))}</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Win Rate</span>
        <span class="kpi-value mono">${data.realizedCount ? `${formatNumber(data.winRate, 1)}%` : '—'}</span>
        <span class="kpi-sub mono">${data.wins}W &middot; ${data.losses}L &middot; ${data.breakevens}BE</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Profit Factor</span>
        <span class="kpi-value mono">${formatPF(data.profitFactor)}</span>
        <span class="kpi-sub">Gross wins / gross losses</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Risk / Reward</span>
        <span class="kpi-value mono">${data.avgR !== null ? formatR(data.avgR) : payoffText}</span>
        <span class="kpi-sub mono">Payoff Ratio: ${payoffText}</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Max Drawdown</span>
        <span class="kpi-value mono ${data.maxDrawdown > 0 ? 'text-loss' : ''}">
          ${data.maxDrawdown > 0 ? `-${escapeHtml(formatCurrency(data.maxDrawdown, currency))}` : escapeHtml(formatCurrency(0, currency))}
        </span>
        <span class="kpi-sub mono">
          ${data.maxDrawdownPct !== null ? `${formatNumber(data.maxDrawdownPct, 1)}% off equity peak` : 'Peak-to-trough drop'}
        </span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Expectancy / Trade</span>
        <span class="kpi-value mono ${expCls}">${escapeHtml(formatCurrency(data.expectancy, currency, true))}</span>
        <span class="kpi-sub mono">
          Avg W ${escapeHtml(formatCurrency(data.avgWin, currency))} / L -${escapeHtml(formatCurrency(data.avgLoss, currency))}
        </span>
      </div>
    </section>

    <!-- Equity & Drawdown Charts -->
    <section class="grid-2">
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Equity Curve</div>
            <div class="card-subtitle">Cumulative net P&amp;L across closed trades</div>
          </div>
        </div>
        <div class="card-body">
          <div class="chart-wrap">${renderEquitySvg(data.equityPoints, currency)}</div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Drawdown Curve</div>
            <div class="card-subtitle">Distance below equity high-water mark</div>
          </div>
        </div>
        <div class="card-body">
          <div class="chart-wrap">${renderDrawdownSvg(data.drawdownPoints, data.maxDrawdown, currency)}</div>
        </div>
      </div>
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
        <div class="analytics-bar-wrap">
          ${renderReportBarsSvg(reportRows, currency)}
        </div>
      </div>

      ${
        reportRowsNewest.length
          ? `
        <div class="table-wrap" style="border-top:1px solid var(--border-subtle);">
          <table class="data-table">
            <thead>
              <tr>
                <th>Period</th>
                <th class="num">Trades</th>
                <th class="num">Win Rate</th>
                <th class="num">Profit Factor</th>
                <th class="num">Avg R</th>
                <th class="num">Net P&amp;L</th>
              </tr>
            </thead>
            <tbody>
              ${reportRowsNewest
                .map((r) => {
                  const cls = r.netPnl > 0 ? 'text-profit' : r.netPnl < 0 ? 'text-loss' : '';
                  return `
                    <tr>
                      <td><strong>${escapeHtml(r.label)}</strong></td>
                      <td class="num">${r.trades}</td>
                      <td class="num">${formatNumber(r.winRate, 1)}%</td>
                      <td class="num">${formatPF(r.profitFactor)}</td>
                      <td class="num">${formatR(r.avgR)}</td>
                      <td class="num ${cls}">${escapeHtml(formatCurrency(r.netPnl, currency, true))}</td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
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
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>${af.breakdownTab === 'strategy' ? 'Strategy' : af.breakdownTab === 'asset' ? 'Asset' : 'Session'}</th>
                <th class="num">Trades</th>
                <th class="num">Win Rate</th>
                <th class="num">Profit Factor</th>
                <th class="num">Avg R</th>
                <th class="num">Net P&amp;L</th>
              </tr>
            </thead>
            <tbody>
              ${breakdownRows
                .map((b) => {
                  const cls = b.netPnl > 0 ? 'text-profit' : b.netPnl < 0 ? 'text-loss' : '';
                  const barColor = b.winRate >= 50 ? '#10b981' : '#f59e0b';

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
                      <td class="num">
                        <span style="margin-right:8px;">${formatNumber(b.winRate, 1)}%</span>
                        <span class="mini-bar-track">
                          <span class="mini-bar-fill" style="width:${Math.min(100, b.winRate).toFixed(0)}%;background:${barColor};"></span>
                        </span>
                      </td>
                      <td class="num">${formatPF(b.profitFactor)}</td>
                      <td class="num">${formatR(b.avgR)}</td>
                      <td class="num ${cls}">${escapeHtml(formatCurrency(b.netPnl, currency, true))}</td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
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

  container.querySelectorAll('[data-an-tf]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.analytics.timeframe = btn.dataset.anTf;
      renderAnalytics(container, { onOpenAuth });
    });
  });

  container.querySelector('#an-market')?.addEventListener('change', (e) => {
    state.analytics.market = e.target.value;
    renderAnalytics(container, { onOpenAuth });
  });

  container.querySelector('#an-strategy')?.addEventListener('change', (e) => {
    state.analytics.strategyId = e.target.value;
    renderAnalytics(container, { onOpenAuth });
  });

  container.querySelectorAll('[data-an-period]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.analytics.reportPeriod = btn.dataset.anPeriod;
      renderAnalytics(container, { onOpenAuth });
    });
  });

  container.querySelectorAll('[data-an-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.analytics.breakdownTab = btn.dataset.anTab;
      renderAnalytics(container, { onOpenAuth });
    });
  });
}