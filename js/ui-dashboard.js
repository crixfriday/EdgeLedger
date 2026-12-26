import { APP_ID, isFirebaseConfigured } from './config.js';
import {
  calculateDashboardStats,
  formatCurrency,
  formatNumber,
  formatShortDate,
  escapeHtml
} from './math.js';
import {
  state,
  setState,
  getActiveTrades,
  isDevDataActive,
  applyViewPreset,
  updatePreferences,
  updateDevMode,
  regenerateDevData,
  showToast
} from './state.js';
import { saveUserProfile } from './db.js';

function formatCompactMoney(val, currency = 'USD', signed = false) {
  const num = Number(val) || 0;
  const abs = Math.abs(num);
  const sym = currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : currency === 'JPY' ? '¥' : '$';
  let body;

  if (abs >= 1000000) body = `${(abs / 1000000).toFixed(1)}M`;
  else if (abs >= 1000) body = `${(abs / 1000).toFixed(1)}k`;
  else body = `${Math.round(abs)}`;

  if (num < 0) return `-${sym}${body}`;
  if (signed && num > 0) return `+${sym}${body}`;
  return `${sym}${body}`;
}

function renderEquityChart(points, currency) {
  if (!points || points.length < 2) {
    return `
      <div class="empty-state" style="padding: 52px 16px;">
        <div class="empty-desc">Close a trade to see your equity curve here.</div>
      </div>
    `;
  }

  const width = 640;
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
  const strokeColor = last.value >= 0 ? '#10b981' : '#ef4444';
  const fillId = last.value >= 0 ? 'eqFillProfit' : 'eqFillLoss';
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
              <linearGradient id="eqFillProfit" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#10b981" stop-opacity="0.26" />
                <stop offset="100%" stop-color="#10b981" stop-opacity="0" />
              </linearGradient>
              <linearGradient id="eqFillLoss" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#ef4444" stop-opacity="0.26" />
                <stop offset="100%" stop-color="#ef4444" stop-opacity="0" />
              </linearGradient>
            </defs>
            <line x1="0" y1="${padY}" x2="${width}" y2="${padY}" stroke="#202026" stroke-width="1" vector-effect="non-scaling-stroke" />
            <line x1="0" y1="${zeroY.toFixed(1)}" x2="${width}" y2="${zeroY.toFixed(1)}" stroke="#32323c" stroke-dasharray="4 4" stroke-width="1" vector-effect="non-scaling-stroke" />
            <line x1="0" y1="${height - padY}" x2="${width}" y2="${height - padY}" stroke="#202026" stroke-width="1" vector-effect="non-scaling-stroke" />
            <path d="${areaPath}" fill="url(#${fillId})" />
            <path d="${linePath}" fill="none" stroke="${strokeColor}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />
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

export function renderDashboard(container, { onInspectTrade, onOpenAuth, onOpenDev }) {
  const trades = getActiveTrades();
  const prefs = state.preferences;
  const devActive = isDevDataActive();
  const currency = state.profile.currency || 'USD';
  const stats = calculateDashboardStats(trades, state.timeframe);

  const showPF = Boolean(prefs.showProfitFactor);
  const showBars = Boolean(prefs.showBars);
  const showRR =
    prefs.showRiskReward === 'on' ||
    (prefs.showRiskReward === 'auto' && stats.hasRiskData);

  const pnlClass = stats.netPnl > 0 ? 'text-profit' : stats.netPnl < 0 ? 'text-loss' : '';
  const pfDisplay =
    stats.profitFactor === Infinity
      ? '∞'
      : stats.profitFactor > 0
      ? formatNumber(stats.profitFactor, 2)
      : '0.00';
  const avgRDisplay =
    stats.avgR !== null ? `${stats.avgR >= 0 ? '+' : ''}${formatNumber(stats.avgR, 2)}R` : '—';
  const lastEquity = stats.equityPoints[stats.equityPoints.length - 1]?.value || 0;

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
            Testing preview data across the whole app. Your real cloud account is safe.
          </div>
        </div>
        <button id="dash-dev-btn" class="btn btn-dev btn-sm">Configure Dev Data</button>
      </div>
    `
        : !state.user
        ? `
      <div class="card">
        <div class="card-body" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
          <div>
            <div style="font-weight:600;">Preview Mode</div>
            <div class="text-secondary" style="font-size:13px;">
              Showing ${trades.length} sample trades. Sign in to save real trades, or open Dev Mode to test with custom numbers.
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button id="dash-dev-btn" class="btn btn-dev btn-sm">Dev Mode</button>
            <button id="dash-signin-btn" class="btn btn-primary btn-sm">Sign In</button>
          </div>
        </div>
      </div>
    `
        : ''
    }

    <section class="kpi-grid-auto">
      <div class="kpi-card">
        <span class="kpi-label">Net P&amp;L (${escapeHtml(state.timeframe)})</span>
        <span class="kpi-value mono ${pnlClass}">${escapeHtml(formatCurrency(stats.netPnl, currency, true))}</span>
        <span class="kpi-sub mono">Fees: ${escapeHtml(formatCurrency(stats.totalFees, currency))}</span>
      </div>

      <div class="kpi-card">
        <span class="kpi-label">Win Rate</span>
        <span class="kpi-value mono">${formatNumber(stats.winRate, 1)}%</span>
        <span class="kpi-sub">${stats.realizedCount} closed/partial trades</span>
      </div>

      ${
        showPF
          ? `
        <div class="kpi-card">
          <span class="kpi-label">Profit Factor</span>
          <span class="kpi-value mono">${pfDisplay}</span>
          <span class="kpi-sub mono">${showRR ? `Avg R: ${avgRDisplay}` : 'Gross win / loss ratio'}</span>
        </div>
      `
          : showRR
          ? `
        <div class="kpi-card">
          <span class="kpi-label">Avg R-Multiple</span>
          <span class="kpi-value mono">${avgRDisplay}</span>
          <span class="kpi-sub">Based on logged stop loss</span>
        </div>
      `
          : ''
      }

      <div class="kpi-card">
        <span class="kpi-label">Total Trades</span>
        <span class="kpi-value mono">${stats.totalTrades}</span>
        <span class="kpi-sub">${stats.openCount} currently open</span>
      </div>
    </section>

    <section class="dashboard-grid">
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Equity Curve</div>
            <div class="card-subtitle">Cumulative net P&amp;L over closed and partial exits</div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="chart-stat-pill mono ${lastEquity > 0 ? 'text-profit' : lastEquity < 0 ? 'text-loss' : ''}">
              ${escapeHtml(formatCurrency(lastEquity, currency, true))}
            </span>
            <div class="pill-group">
              ${['30D', '90D', 'YTD', 'ALL']
                .map(
                  (tf) => `
                <button class="pill ${state.timeframe === tf ? 'active' : ''}" data-tf="${tf}">
                  ${tf}
                </button>
              `
                )
                .join('')}
            </div>
          </div>
        </div>
        <div class="card-body">
          ${renderEquityChart(stats.equityPoints, currency)}
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Market Breakdown</div>
            <div class="card-subtitle">Activity across asset classes</div>
          </div>
        </div>
        <div class="card-body">
          ${
            stats.marketBreakdown.length
              ? `
            <div class="breakdown-list">
              ${stats.marketBreakdown
                .map((m) => {
                  const mClass = m.netPnl > 0 ? 'text-profit' : m.netPnl < 0 ? 'text-loss' : 'text-secondary';
                  return `
                    <div class="breakdown-row">
                      <div class="breakdown-top">
                        <span><strong>${escapeHtml(m.market)}</strong> <span class="text-muted">(${m.count})</span></span>
                        <span class="mono ${mClass}">${escapeHtml(formatCurrency(m.netPnl, currency, true))}</span>
                      </div>
                      ${
                        showBars
                          ? `
                        <div class="progress-bar">
                          <span class="progress-fill" style="width:${Math.max(4, m.sharePct).toFixed(1)}%"></span>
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
              : `<div class="text-muted" style="font-size:13px;">No market data yet.</div>`
          }
        </div>
      </div>
    </section>

    <section class="card">
      <div class="card-header">
        <div>
          <div class="card-title">Recent Trades</div>
          <div class="card-subtitle">Tap any trade to inspect details</div>
        </div>
      </div>
      ${
        stats.recentTrades.length
          ? `
        <div class="table-wrap desktop-table">
          <table class="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Symbol</th>
                <th>Market</th>
                <th>Side</th>
                <th>Status</th>
                <th class="num">Avg Entry</th>
                <th class="num">Net P&amp;L</th>
              </tr>
            </thead>
            <tbody>
              ${stats.recentTrades
                .map((t) => {
                  const m = t.metrics;
                  const sideCls = t.side === 'SHORT' ? 'badge-short' : 'badge-long';
                  const statusCls =
                    m.status === 'OPEN'
                      ? 'badge-open'
                      : m.status === 'PARTIAL'
                      ? 'badge-partial'
                      : 'badge-closed';
                  const netCls = m.netPnl > 0 ? 'text-profit' : m.netPnl < 0 ? 'text-loss' : '';

                  return `
                    <tr class="clickable" data-trade-id="${escapeHtml(t.id)}">
                      <td class="mono text-secondary">${escapeHtml(formatShortDate(t.openedAt))}</td>
                      <td><strong>${escapeHtml(t.symbol)}</strong></td>
                      <td class="text-secondary">${escapeHtml(t.market)}</td>
                      <td><span class="badge ${sideCls}">${escapeHtml(t.side)}</span></td>
                      <td><span class="badge ${statusCls}">${escapeHtml(m.status)}</span></td>
                      <td class="num">${formatNumber(m.avgEntry, 4)}</td>
                      <td class="num ${netCls}">
                        ${m.status === 'OPEN' ? '—' : escapeHtml(formatCurrency(m.netPnl, currency, true))}
                      </td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>

        <div class="metric-card-list">
          ${stats.recentTrades
            .map((t) => {
              const m = t.metrics;
              const sideCls = t.side === 'SHORT' ? 'badge-short' : 'badge-long';
              const statusCls =
                m.status === 'OPEN'
                  ? 'badge-open'
                  : m.status === 'PARTIAL'
                  ? 'badge-partial'
                  : 'badge-closed';
              const netCls = m.netPnl > 0 ? 'text-profit' : m.netPnl < 0 ? 'text-loss' : '';

              return `
                <div class="metric-card" style="cursor:pointer;" data-trade-id="${escapeHtml(t.id)}">
                  <div class="metric-card-head">
                    <div style="display:flex;align-items:center;gap:6px;">
                      <strong>${escapeHtml(t.symbol)}</strong>
                      <span class="badge ${sideCls}">${escapeHtml(t.side)}</span>
                      <span class="badge ${statusCls}">${escapeHtml(m.status)}</span>
                    </div>
                    <span class="mono ${netCls}" style="font-weight:600;">
                      ${m.status === 'OPEN' ? 'Open' : escapeHtml(formatCurrency(m.netPnl, currency, true))}
                    </span>
                  </div>
                  <div class="trade-card-bottom text-secondary" style="font-size:12px;">
                    <span>${escapeHtml(t.market)} &middot; ${escapeHtml(formatShortDate(t.openedAt))}</span>
                    <span class="mono">Entry ${formatNumber(m.avgEntry, 4)}</span>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `
          : `
        <div class="empty-state">
          <div class="empty-title">No trades yet</div>
          <div class="empty-desc">Click "+ Log Trade" in the top bar to record your first trade.</div>
        </div>
      `
      }
    </section>
  `;

  container.querySelector('#dash-signin-btn')?.addEventListener('click', onOpenAuth);
  container.querySelector('#dash-dev-btn')?.addEventListener('click', onOpenDev);

  container.querySelectorAll('[data-tf]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setState({ timeframe: btn.dataset.tf });
    });
  });

  container.querySelectorAll('[data-trade-id]').forEach((row) => {
    row.addEventListener('click', () => {
      const found = trades.find((t) => t.id === row.dataset.tradeId);
      if (found) onInspectTrade(found);
    });
  });
}

export function renderRoadmapPlaceholder(container, route) {
  const info = {
    psychology: {
      phase: 'Phase 5',
      title: 'Trading Psychology',
      desc: 'Track pre-trade and post-trade emotions, discipline scores, FOMO, and mistake patterns.'
    }
  }[route] || {
    phase: 'Upcoming',
    title: 'Coming Soon',
    desc: 'This module is planned for a future phase.'
  };

  container.innerHTML = `
    <div class="card">
      <div class="empty-state">
        <span class="badge badge-muted">${escapeHtml(info.phase)}</span>
        <div class="empty-title">${escapeHtml(info.title)}</div>
        <div class="empty-desc">${escapeHtml(info.desc)}</div>
      </div>
    </div>
  `;
}

export function renderArchitecture(container) {
  const uid = state.user ? state.user.uid : '{uid}';

  container.innerHTML = `
    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <div class="card-title">Connection &amp; Isolation</div>
        </div>
        <div class="card-body" style="display:flex;flex-direction:column;gap:12px;">
          <div>
            <div class="text-muted" style="font-size:12px;">Firebase Status</div>
            <div style="margin-top:4px;">
              ${
                isFirebaseConfigured
                  ? `<span class="badge badge-live">Connected</span>`
                  : `<span class="badge badge-partial">Not Configured (Update js/config.js)</span>`
              }
            </div>
          </div>
          <div>
            <div class="text-muted" style="font-size:12px;">Active User Namespace</div>
            <div class="code-block" style="margin-top:6px;">artifacts/${escapeHtml(APP_ID)}/users/${escapeHtml(uid)}</div>
          </div>
          <div class="text-secondary" style="font-size:13px;">
            Every user's trades, profile, and strategies are stored strictly under their own UID path.
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Firestore Schema Blueprint (Phases 1–8)</div>
        </div>
        <div class="card-body">
          <div class="code-block">/artifacts/${escapeHtml(APP_ID)}/users/{uid}/
├── profile/account      # Phase 1: displayName, currency
├── trades/{tradeId}     # Phase 2: entries[], exits[], fees, notes, screenshots[]
├── strategies/{id}      # Phase 3: rules[], checklist[], tags[]
├── psychology/{id}      # Phase 5: emotions, discipline, mistakes
└── accounts/{id}        # Phase 6: multi-account & imports</div>
        </div>
      </div>
    </div>
  `;
}

export function renderSettings(container, { onOpenAuth, onSignOut }) {
  const signedIn = Boolean(state.user);
  const prefs = state.preferences;
  const dev = state.devMode;

  container.innerHTML = `
    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <div class="card-title">Profile &amp; Preferences</div>
        </div>
        <div class="card-body">
          ${
            signedIn
              ? `
            <form id="settings-form" style="display:flex;flex-direction:column;gap:14px;">
              <div class="form-group">
                <label class="form-label" for="set-name">Display Name</label>
                <input
                  id="set-name"
                  class="input"
                  type="text"
                  placeholder="Trader name"
                  value="${escapeHtml(state.profile.displayName || state.user.displayName || '')}"
                />
              </div>

              <div class="form-group">
                <label class="form-label" for="set-currency">Base Currency</label>
                <select id="set-currency" class="select">
                  ${['USD', 'EUR', 'GBP', 'JPY', 'AUD', 'CAD']
                    .map(
                      (c) =>
                        `<option value="${c}" ${state.profile.currency === c ? 'selected' : ''}>${c}</option>`
                    )
                    .join('')}
                </select>
              </div>

              <div>
                <button type="submit" class="btn btn-primary">Save Settings</button>
              </div>
            </form>
          `
              : `
            <div style="display:flex;flex-direction:column;gap:12px;">
              <div class="text-secondary">Sign in to sync your display name and base currency to Firestore.</div>
              <div>
                <button id="settings-signin-btn" class="btn btn-primary">Sign In</button>
              </div>
            </div>
          `
          }
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div class="card-title">Account &amp; Session</div>
        </div>
        <div class="card-body" style="display:flex;flex-direction:column;gap:14px;">
          <div>
            <div class="text-muted" style="font-size:12px;">Theme</div>
            <div style="margin-top:4px;font-weight:500;">Dark Mode (Default)</div>
          </div>
          <div>
            <div class="text-muted" style="font-size:12px;">Session</div>
            <div style="margin-top:4px;font-size:13px;" class="mono">
              ${
                signedIn
                  ? escapeHtml(state.user.email || `Guest (${state.user.uid.slice(0, 8)}...)`)
                  : 'Preview Mode (Signed Out)'
              }
            </div>
          </div>
          ${
            signedIn
              ? `<div><button id="settings-signout-btn" class="btn btn-danger">Sign Out</button></div>`
              : ''
          }
        </div>
      </div>
    </div>

    <!-- Display Customization Card -->
    <div class="card">
      <div class="card-header">
        <div>
          <div class="card-title">Display &amp; Metrics Customization</div>
          <div class="card-subtitle">Choose how simple or advanced you want your dashboard and analytics</div>
        </div>
        <div class="pill-group">
          ${[
            { id: 'simple', label: 'Simple' },
            { id: 'standard', label: 'Standard' },
            { id: 'advanced', label: 'Advanced' }
          ]
            .map(
              (p) => `
            <button type="button" class="pill ${prefs.preset === p.id ? 'active' : ''}" data-set-preset="${p.id}">
              ${p.label}
            </button>
          `
            )
            .join('')}
        </div>
      </div>

      <div class="card-body" style="display:flex;flex-direction:column;gap:14px;">
        <div class="toggle-grid">
          <label class="toggle-row">
            <span>Progress Bars</span>
            <span class="switch">
              <input type="checkbox" id="sp-bars" ${prefs.showBars ? 'checked' : ''} />
              <span class="switch-slider"></span>
            </span>
          </label>

          <label class="toggle-row">
            <span>Profit Factor</span>
            <span class="switch">
              <input type="checkbox" id="sp-pf" ${prefs.showProfitFactor ? 'checked' : ''} />
              <span class="switch-slider"></span>
            </span>
          </label>

          <label class="toggle-row">
            <span>Drawdown Metrics</span>
            <span class="switch">
              <input type="checkbox" id="sp-dd" ${prefs.showDrawdown ? 'checked' : ''} />
              <span class="switch-slider"></span>
            </span>
          </label>

          <label class="toggle-row">
            <span>Expectancy Card</span>
            <span class="switch">
              <input type="checkbox" id="sp-exp" ${prefs.showExpectancy ? 'checked' : ''} />
              <span class="switch-slider"></span>
            </span>
          </label>
        </div>

        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label">Risk / Reward (R-Multiple)</label>
            <select id="sp-rr" class="select">
              <option value="auto" ${prefs.showRiskReward === 'auto' ? 'selected' : ''}>Auto (Show only if Stop Loss is logged)</option>
              <option value="on" ${prefs.showRiskReward === 'on' ? 'selected' : ''}>Always Show</option>
              <option value="off" ${prefs.showRiskReward === 'off' ? 'selected' : ''}>Hidden</option>
            </select>
          </div>

          <div class="form-group">
            <label class="form-label">Report Date Style</label>
            <select id="sp-date" class="select">
              <option value="compact" ${prefs.dateStyle === 'compact' ? 'selected' : ''}>23 Dec · Tue (Clean)</option>
              <option value="short" ${prefs.dateStyle === 'short' ? 'selected' : ''}>Dec 23 · Tue, 2026</option>
              <option value="iso" ${prefs.dateStyle === 'iso' ? 'selected' : ''}>2026-12-23 · Tue (ISO)</option>
            </select>
          </div>
        </div>
      </div>
    </div>

    <!-- Dev Testing Mode Card -->
    <div class="card" style="border-color:${dev.enabled ? 'rgba(245,158,11,0.45)' : 'var(--border-subtle)'};">
      <div class="card-header">
        <div>
          <div class="card-title">Dev Testing Mode (Local Only)</div>
          <div class="card-subtitle">Generate customizable test trades across the whole site without touching Firebase</div>
        </div>
        <label class="switch">
          <input type="checkbox" id="dev-enable" ${dev.enabled ? 'checked' : ''} />
          <span class="switch-slider"></span>
        </label>
      </div>

      <div class="card-body" style="display:flex;flex-direction:column;gap:14px;">
        <div class="form-grid-3">
          <div class="form-group">
            <label class="form-label">Number of Trades (4–200)</label>
            <input id="dev-count" class="input mono" type="number" min="4" max="200" value="${escapeHtml(dev.tradeCount)}" />
          </div>

          <div class="form-group">
            <label class="form-label">Target Win Rate (%)</label>
            <input id="dev-wr" class="input mono" type="number" min="10" max="95" value="${escapeHtml(dev.winRate)}" />
          </div>

          <div class="form-group">
            <label class="form-label">Date Range (Days)</label>
            <input id="dev-days" class="input mono" type="number" min="7" max="365" value="${escapeHtml(dev.daysSpan)}" />
          </div>
        </div>

        <div class="toggle-grid">
          <label class="toggle-row">
            <span>Include Sample Strategies</span>
            <span class="switch">
              <input type="checkbox" id="dev-strats" ${dev.includeStrategies ? 'checked' : ''} />
              <span class="switch-slider"></span>
            </span>
          </label>

          <label class="toggle-row">
            <span>Include Stop Loss / Risk Data</span>
            <span class="switch">
              <input type="checkbox" id="dev-risk" ${dev.includeRiskData ? 'checked' : ''} />
              <span class="switch-slider"></span>
            </span>
          </label>
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" id="dev-apply-btn" class="btn btn-dev btn-sm">Apply Numbers</button>
          <button type="button" id="dev-regen-btn" class="btn btn-secondary btn-sm">Shuffle Random Trades</button>
        </div>
      </div>
    </div>
  `;

  container.querySelector('#settings-signin-btn')?.addEventListener('click', onOpenAuth);
  container.querySelector('#settings-signout-btn')?.addEventListener('click', onSignOut);

  container.querySelector('#settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const displayName = container.querySelector('#set-name').value;
    const currency = container.querySelector('#set-currency').value;

    try {
      await saveUserProfile(state.user.uid, { displayName, currency });
      showToast('Settings saved', 'success');
    } catch (err) {
      showToast(err.message || 'Failed to save settings', 'error');
    }
  });

  container.querySelectorAll('[data-set-preset]').forEach((btn) => {
    btn.addEventListener('click', () => applyViewPreset(btn.dataset.setPreset));
  });

  container.querySelector('#sp-bars')?.addEventListener('change', (e) => {
    updatePreferences({ showBars: e.target.checked });
  });

  container.querySelector('#sp-pf')?.addEventListener('change', (e) => {
    updatePreferences({ showProfitFactor: e.target.checked });
  });

  container.querySelector('#sp-dd')?.addEventListener('change', (e) => {
    updatePreferences({ showDrawdown: e.target.checked });
  });

  container.querySelector('#sp-exp')?.addEventListener('change', (e) => {
    updatePreferences({ showExpectancy: e.target.checked });
  });

  container.querySelector('#sp-rr')?.addEventListener('change', (e) => {
    updatePreferences({ showRiskReward: e.target.value });
  });

  container.querySelector('#sp-date')?.addEventListener('change', (e) => {
    updatePreferences({ dateStyle: e.target.value });
  });

  function readDevInputs() {
    return {
      enabled: container.querySelector('#dev-enable').checked,
      tradeCount: Math.max(4, Math.min(200, Number(container.querySelector('#dev-count').value) || 36)),
      winRate: Math.max(10, Math.min(95, Number(container.querySelector('#dev-wr').value) || 58)),
      daysSpan: Math.max(7, Math.min(365, Number(container.querySelector('#dev-days').value) || 75)),
      includeStrategies: container.querySelector('#dev-strats').checked,
      includeRiskData: container.querySelector('#dev-risk').checked
    };
  }

  container.querySelector('#dev-enable')?.addEventListener('change', () => {
    const cfg = readDevInputs();
    updateDevMode(cfg);
    showToast(cfg.enabled ? 'Dev Testing Mode enabled' : 'Dev Testing Mode turned off', 'info');
  });

  container.querySelector('#dev-apply-btn')?.addEventListener('click', () => {
    const cfg = readDevInputs();
    updateDevMode({ ...cfg, enabled: true });
    showToast(`Generated ${cfg.tradeCount} test trades`, 'success');
  });

  container.querySelector('#dev-regen-btn')?.addEventListener('click', () => {
    const cfg = readDevInputs();
    updateDevMode({ ...cfg, enabled: true });
    regenerateDevData();
    showToast('Shuffled new test dataset', 'success');
  });
}