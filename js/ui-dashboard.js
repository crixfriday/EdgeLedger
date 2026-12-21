import { APP_ID, isFirebaseConfigured } from './config.js';
import {
  calculateDashboardStats,
  formatCurrency,
  formatNumber,
  formatShortDate,
  escapeHtml
} from './math.js';
import { state, setState, getActiveTrades, showToast } from './state.js';
import { saveUserProfile } from './db.js';

function renderEquitySvg(points, currency) {
  if (!points || points.length < 2) {
    return `
      <div class="empty-state" style="padding: 56px 16px;">
        <div class="empty-desc">Close a trade to see your equity curve here.</div>
      </div>
    `;
  }

  const width = 640;
  const height = 220;
  const padX = 16;
  const padY = 20;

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
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(height - padY).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(height - padY).toFixed(1)} Z`;

  const last = coords[coords.length - 1];
  const strokeColor = last.value >= 0 ? '#10b981' : '#ef4444';
  const fillId = last.value >= 0 ? 'eqFillProfit' : 'eqFillLoss';

  return `
    <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-label="Equity curve">
      <defs>
        <linearGradient id="eqFillProfit" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#10b981" stop-opacity="0.28" />
          <stop offset="100%" stop-color="#10b981" stop-opacity="0" />
        </linearGradient>
        <linearGradient id="eqFillLoss" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ef4444" stop-opacity="0.28" />
          <stop offset="100%" stop-color="#ef4444" stop-opacity="0" />
        </linearGradient>
      </defs>

      <line
        x1="${padX}" y1="${zeroY.toFixed(1)}"
        x2="${width - padX}" y2="${zeroY.toFixed(1)}"
        stroke="#2a2a32" stroke-dasharray="4 4" stroke-width="1"
      />
      <path d="${areaPath}" fill="url(#${fillId})" />
      <path d="${linePath}" fill="none" stroke="${strokeColor}" stroke-width="2.2" />
      <circle cx="${last.x.toFixed(1)}" cy="${last.y.toFixed(1)}" r="4" fill="${strokeColor}" />
      <text x="${width - padX}" y="14" text-anchor="end" fill="#a1a1aa" font-size="11" font-family="JetBrains Mono, monospace">
        ${escapeHtml(formatCurrency(last.value, currency, true))}
      </text>
    </svg>
  `;
}

export function renderDashboard(container, { onInspectTrade, onOpenAuth }) {
  const trades = getActiveTrades();
  const currency = state.profile.currency || 'USD';
  const stats = calculateDashboardStats(trades, state.timeframe);

  const pnlClass = stats.netPnl > 0 ? 'text-profit' : stats.netPnl < 0 ? 'text-loss' : '';
  const pfDisplay =
    stats.profitFactor === Infinity
      ? '∞'
      : stats.profitFactor > 0
      ? formatNumber(stats.profitFactor, 2)
      : '0.00';
  const avgRDisplay =
    stats.avgR !== null ? `${stats.avgR >= 0 ? '+' : ''}${formatNumber(stats.avgR, 2)}R` : '—';

  container.innerHTML = `
    ${
      !state.user
        ? `
      <div class="card">
        <div class="card-body" style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
          <div>
            <div style="font-weight:600;">Preview Mode</div>
            <div class="text-secondary" style="font-size:13px;">
              Showing sample data. Sign in to save and sync your own private trades.
            </div>
          </div>
          <button id="dash-signin-btn" class="btn btn-primary btn-sm">Sign In</button>
        </div>
      </div>
    `
        : ''
    }

    <section class="kpi-grid">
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

      <div class="kpi-card">
        <span class="kpi-label">Profit Factor</span>
        <span class="kpi-value mono">${pfDisplay}</span>
        <span class="kpi-sub mono">Avg R: ${avgRDisplay}</span>
      </div>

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
        <div class="card-body">
          <div class="chart-wrap">
            ${renderEquitySvg(stats.equityPoints, currency)}
          </div>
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
                      <div class="progress-bar">
                        <div class="progress-fill" style="width:${Math.max(4, m.sharePct).toFixed(1)}%"></div>
                      </div>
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
          <div class="card-subtitle">Click any trade to inspect details</div>
        </div>
      </div>
      ${
        stats.recentTrades.length
          ? `
        <div class="table-wrap">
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

  container.querySelectorAll('[data-tf]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setState({ timeframe: btn.dataset.tf });
    });
  });

  container.querySelectorAll('tr[data-trade-id]').forEach((row) => {
    row.addEventListener('click', () => {
      const found = trades.find((t) => t.id === row.dataset.tradeId);
      if (found) onInspectTrade(found);
    });
  });
}

export function renderRoadmapPlaceholder(container, route) {
  const info = {
    strategies: {
      phase: 'Phase 3',
      title: 'Strategy Builder',
      desc: 'Create custom strategies, entry checklists, rules, and tags for any trading style.'
    },
    analytics: {
      phase: 'Phase 4',
      title: 'Performance Analytics',
      desc: 'Deep breakdowns by session, asset, drawdown, profit factor, and daily/monthly reports.'
    },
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
            Every user's trades, profile, and future strategies are stored strictly under their own UID path.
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
          <div class="card-title">Account &amp; Appearance</div>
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
}