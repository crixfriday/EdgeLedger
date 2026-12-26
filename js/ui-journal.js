import {
  calculateTradeMetrics,
  formatCurrency,
  formatNumber,
  formatDuration,
  formatDateTime,
  formatShortDate,
  escapeHtml
} from './math.js';
import {
  state,
  getActiveTrades,
  getActiveStrategies,
  getFilteredTrades,
  getStrategyById,
  getAllTags,
  isDevDataActive,
  showToast
} from './state.js';
import { createTrade, updateTrade, deleteTrade } from './db.js';

const MARKETS = ['Futures', 'Crypto', 'Forex', 'Stocks', 'Options', 'Other'];
const MAX_SCREENSHOTS = 4;

const MULTIPLIER_PRESETS = [
  { label: '1x', val: 1 },
  { label: 'MNQ $2', val: 2 },
  { label: 'MES $5', val: 5 },
  { label: 'NQ $20', val: 20 },
  { label: 'ES $50', val: 50 },
  { label: 'Opt 100x', val: 100 }
];

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
}

function openLightbox(src) {
  const root = document.getElementById('lightbox-root');
  if (!root) return;

  root.innerHTML = `
    <div class="lightbox-overlay" id="lightbox-overlay">
      <button class="lightbox-close" id="lightbox-close" title="Close">&times;</button>
      <img class="lightbox-img" src="${escapeHtml(src)}" alt="Trade chart screenshot" />
    </div>
  `;

  const close = () => {
    root.innerHTML = '';
  };

  root.querySelector('#lightbox-close')?.addEventListener('click', close);
  root.querySelector('#lightbox-overlay')?.addEventListener('click', (e) => {
    if (e.target.id === 'lightbox-overlay') close();
  });
}

function compressImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxDim = 1280;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function nowLocalInput() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

function renderStrategyBadge(trade) {
  const strat = getStrategyById(trade.strategyId);
  const name = strat?.name || trade.strategyName;
  if (!name) return `<span class="text-muted">—</span>`;
  const color = strat?.color || '#71717a';
  return `
    <span class="badge badge-muted">
      <span class="strategy-dot" style="background:${escapeHtml(color)};width:7px;height:7px;"></span>
      ${escapeHtml(name)}
    </span>
  `;
}

function renderJournalResults(container) {
  const kpiHost = container.querySelector('#journal-kpis');
  const listHost = container.querySelector('#journal-results');
  if (!kpiHost || !listHost) return;

  const filtered = getFilteredTrades().map((t) => ({
    ...t,
    metrics: calculateTradeMetrics(t)
  }));

  const prefs = state.preferences;
  const currency = state.profile.currency || 'USD';
  let netPnl = 0;
  let wins = 0;
  let realized = 0;
  let activeCount = 0;
  let hasAnyR = false;

  for (const t of filtered) {
    const m = t.metrics;
    if (m.realizedR !== null) hasAnyR = true;
    if (m.status === 'OPEN') {
      activeCount += 1;
    } else {
      if (m.status === 'PARTIAL') activeCount += 1;
      realized += 1;
      netPnl += m.netPnl;
      if (m.netPnl > 0) wins += 1;
    }
  }

  const showRCol =
    prefs.showRiskReward === 'on' ||
    (prefs.showRiskReward === 'auto' && hasAnyR);

  const winRate = realized > 0 ? (wins / realized) * 100 : 0;
  const pnlCls = netPnl > 0 ? 'text-profit' : netPnl < 0 ? 'text-loss' : '';

  kpiHost.innerHTML = `
    <div class="kpi-card">
      <span class="kpi-label">Filtered Trades</span>
      <span class="kpi-value mono">${filtered.length}</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Net P&amp;L</span>
      <span class="kpi-value mono ${pnlCls}">${escapeHtml(formatCurrency(netPnl, currency, true))}</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Win Rate</span>
      <span class="kpi-value mono">${formatNumber(winRate, 1)}%</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-label">Open / Partial</span>
      <span class="kpi-value mono">${activeCount}</span>
    </div>
  `;

  if (!filtered.length) {
    listHost.innerHTML = `
      <div class="card">
        <div class="empty-state">
          <div class="empty-title">No trades match your filters</div>
          <div class="empty-desc">Try clearing filters or log a new trade.</div>
        </div>
      </div>
    `;
    return;
  }

  listHost.innerHTML = `
    <div class="card desktop-table">
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Symbol</th>
              <th>Strategy</th>
              <th>Side</th>
              <th>Status</th>
              <th class="num">Avg Entry</th>
              <th class="num">Avg Exit</th>
              ${showRCol ? `<th class="num">R-Mult</th>` : ''}
              <th class="num">Net P&amp;L</th>
            </tr>
          </thead>
          <tbody>
            ${filtered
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
                const rText =
                  m.realizedR !== null
                    ? `${m.realizedR >= 0 ? '+' : ''}${formatNumber(m.realizedR, 2)}R`
                    : '—';

                return `
                  <tr class="clickable" data-trade-id="${escapeHtml(t.id)}">
                    <td class="mono text-secondary">
                      ${escapeHtml(formatShortDate(t.openedAt))}
                      ${m.durationMs !== null ? `<div class="text-muted" style="font-size:11px;">${escapeHtml(formatDuration(m.durationMs))}</div>` : ''}
                    </td>
                    <td>
                      <strong>${escapeHtml(t.symbol)}</strong>
                      <div class="text-muted" style="font-size:11px;">${escapeHtml(t.market)}</div>
                    </td>
                    <td>${renderStrategyBadge(t)}</td>
                    <td><span class="badge ${sideCls}">${escapeHtml(t.side)}</span></td>
                    <td><span class="badge ${statusCls}">${escapeHtml(m.status)}</span></td>
                    <td class="num">${m.entryMode === 'simple' ? 'Quick P&amp;L' : formatNumber(m.avgEntry, 4)}</td>
                    <td class="num">${m.entryMode === 'simple' ? '—' : m.totalExitQty > 0 ? formatNumber(m.avgExit, 4) : '—'}</td>
                    ${showRCol ? `<td class="num ${netCls}">${rText}</td>` : ''}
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
    </div>

    <div class="mobile-cards">
      ${filtered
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
            <div class="trade-card" data-trade-id="${escapeHtml(t.id)}">
              <div class="trade-card-top">
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <strong>${escapeHtml(t.symbol)}</strong>
                  <span class="badge ${sideCls}">${escapeHtml(t.side)}</span>
                  <span class="badge ${statusCls}">${escapeHtml(m.status)}</span>
                </div>
                <span class="mono ${netCls}" style="font-weight:600;">
                  ${m.status === 'OPEN' ? 'Open' : escapeHtml(formatCurrency(m.netPnl, currency, true))}
                </span>
              </div>
              <div class="trade-card-bottom text-secondary" style="font-size:12px;">
                <span>
                  ${escapeHtml(t.market)} &middot; ${escapeHtml(formatShortDate(t.openedAt))}${m.durationMs !== null ? ` &middot; ${escapeHtml(formatDuration(m.durationMs))}` : ''}
                </span>
                <span class="mono">
                  ${m.entryMode === 'simple' ? 'Quick P&amp;L' : `Entry ${formatNumber(m.avgEntry, 4)}`}${showRCol && m.realizedR !== null ? ` &middot; ${m.realizedR >= 0 ? '+' : ''}${formatNumber(m.realizedR, 2)}R` : ''}
                </span>
              </div>
              ${
                t.strategyId || t.strategyName || t.tags?.length
                  ? `
                <div class="tag-list">
                  ${t.strategyId || t.strategyName ? renderStrategyBadge(t) : ''}
                  ${(t.tags || []).slice(0, 3).map((tag) => `<span class="tag-chip">#${escapeHtml(tag)}</span>`).join('')}
                </div>
              `
                  : ''
              }
            </div>
          `;
        })
        .join('')}
    </div>
  `;

  const allTrades = getActiveTrades();
  listHost.querySelectorAll('[data-trade-id]').forEach((el) => {
    el.addEventListener('click', () => {
      const found = allTrades.find((t) => t.id === el.dataset.tradeId);
      if (found) openTradeDetailModal(found);
    });
  });
}

export function renderJournal(container, { onOpenAuth, onOpenDev }) {
  const devActive = isDevDataActive();

  if (!state.user && !devActive) {
    container.innerHTML = `
      <div class="card">
        <div class="empty-state">
          <span class="badge badge-muted">Private Cloud Storage</span>
          <div class="empty-title">Sign in to access your Trade Journal</div>
          <div class="empty-desc">
            Your trades, partial exits, notes, and screenshots are saved securely under your own account — or turn on Dev Mode to test with sample trades.
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-top:6px;">
            <button id="journal-dev-btn" class="btn btn-dev">Dev Mode</button>
            <button id="journal-auth-btn" class="btn btn-primary">Sign In / Guest Session</button>
          </div>
        </div>
      </div>
    `;
    container.querySelector('#journal-auth-btn')?.addEventListener('click', onOpenAuth);
    container.querySelector('#journal-dev-btn')?.addEventListener('click', onOpenDev);
    return;
  }

  const f = state.filters;
  const allTags = getAllTags();
  const strategies = getActiveStrategies();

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
            Browsing generated test trades (read-only). Turn off Dev Mode to edit your real journal.
          </div>
        </div>
        <button id="journal-dev-btn" class="btn btn-dev btn-sm">Configure Dev Data</button>
      </div>
    `
        : ''
    }

    <section id="journal-kpis" class="kpi-grid-auto"></section>

    <section class="card">
      <div class="card-body">
        <div class="filter-bar">
          <input
            id="journal-search"
            class="input"
            type="search"
            placeholder="Search symbol, strategy, tag, or notes..."
            value="${escapeHtml(f.search)}"
          />

          <select id="filter-strategy" class="select" style="width:auto;">
            <option value="ALL" ${f.strategyId === 'ALL' ? 'selected' : ''}>All Strategies</option>
            <option value="NONE" ${f.strategyId === 'NONE' ? 'selected' : ''}>No Strategy</option>
            ${strategies
              .map(
                (s) =>
                  `<option value="${escapeHtml(s.id)}" ${f.strategyId === s.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`
              )
              .join('')}
          </select>

          <select id="filter-tag" class="select" style="width:auto;">
            <option value="ALL" ${f.tag === 'ALL' ? 'selected' : ''}>All Tags</option>
            ${allTags
              .map((tag) => `<option value="${escapeHtml(tag)}" ${f.tag === tag ? 'selected' : ''}>#${escapeHtml(tag)}</option>`)
              .join('')}
          </select>

          <select id="filter-market" class="select" style="width:auto;">
            <option value="ALL">All Markets</option>
            ${MARKETS.map((m) => `<option value="${m}" ${f.market === m ? 'selected' : ''}>${m}</option>`).join('')}
          </select>

          <select id="filter-side" class="select" style="width:auto;">
            <option value="ALL">All Sides</option>
            <option value="LONG" ${f.side === 'LONG' ? 'selected' : ''}>Long</option>
            <option value="SHORT" ${f.side === 'SHORT' ? 'selected' : ''}>Short</option>
          </select>

          <select id="filter-status" class="select" style="width:auto;">
            <option value="ALL">All Status</option>
            <option value="OPEN" ${f.status === 'OPEN' ? 'selected' : ''}>Open</option>
            <option value="PARTIAL" ${f.status === 'PARTIAL' ? 'selected' : ''}>Partial</option>
            <option value="CLOSED" ${f.status === 'CLOSED' ? 'selected' : ''}>Closed</option>
          </select>

          ${
            !devActive
              ? `<button id="journal-add-btn" class="btn btn-primary">+ Log Trade</button>`
              : ''
          }
        </div>
      </div>
    </section>

    <section id="journal-results"></section>
  `;

  renderJournalResults(container);

  container.querySelector('#journal-dev-btn')?.addEventListener('click', onOpenDev);

  container.querySelector('#journal-search')?.addEventListener('input', (e) => {
    state.filters.search = e.target.value;
    renderJournalResults(container);
  });

  container.querySelector('#filter-strategy')?.addEventListener('change', (e) => {
    state.filters.strategyId = e.target.value;
    renderJournalResults(container);
  });

  container.querySelector('#filter-tag')?.addEventListener('change', (e) => {
    state.filters.tag = e.target.value;
    renderJournalResults(container);
  });

  container.querySelector('#filter-market')?.addEventListener('change', (e) => {
    state.filters.market = e.target.value;
    renderJournalResults(container);
  });

  container.querySelector('#filter-side')?.addEventListener('change', (e) => {
    state.filters.side = e.target.value;
    renderJournalResults(container);
  });

  container.querySelector('#filter-status')?.addEventListener('change', (e) => {
    state.filters.status = e.target.value;
    renderJournalResults(container);
  });

  container.querySelector('#journal-add-btn')?.addEventListener('click', () => {
    openTradeModal(null);
  });
}

export function openTradeModal(existingTrade = null, presetStrategyId = null) {
  if (isDevDataActive()) {
    showToast('Turn off Dev Testing Mode first to log real trades.', 'info');
    return;
  }

  const root = document.getElementById('modal-root');
  if (!root) return;

  const isEdit = Boolean(existingTrade);
  const currency = state.profile.currency || 'USD';

  const draft = {
    entryMode: existingTrade?.entryMode === 'simple' ? 'simple' : 'detailed',
    symbol: existingTrade?.symbol || '',
    market: existingTrade?.market || 'Futures',
    side: existingTrade?.side || 'LONG',
    leverage: existingTrade?.leverage ?? 1,
    multiplier: existingTrade?.multiplier ?? 1,
    openedAt: existingTrade?.openedAt || nowLocalInput(),
    closedAt: existingTrade?.closedAt || '',
    stopLoss: existingTrade?.stopLoss ?? '',
    takeProfit: existingTrade?.takeProfit ?? '',
    fees: existingTrade?.fees ?? 0,
    manualPnl: existingTrade?.manualPnl ?? '',
    simpleStatus: existingTrade?.simpleStatus || 'CLOSED',
    riskAmount: existingTrade?.riskAmount ?? '',
    strategyId: existingTrade?.strategyId || presetStrategyId || '',
    checkedConditions: Array.isArray(existingTrade?.checkedConditions)
      ? [...existingTrade.checkedConditions]
      : [],
    checkedChecklist: Array.isArray(existingTrade?.checkedChecklist)
      ? [...existingTrade.checkedChecklist]
      : [],
    tags: Array.isArray(existingTrade?.tags) ? [...existingTrade.tags] : [],
    entries: existingTrade?.entries?.length
      ? existingTrade.entries.map((e) => ({ ...e }))
      : [{ price: '', qty: '', fee: 0 }],
    exits: existingTrade?.exits?.length
      ? existingTrade.exits.map((x) => ({ ...x }))
      : [],
    notes: existingTrade?.notes || '',
    screenshots: Array.isArray(existingTrade?.screenshots)
      ? [...existingTrade.screenshots]
      : []
  };

  const openExtraByDefault = Boolean(
    existingTrade &&
      (existingTrade.stopLoss ||
        existingTrade.takeProfit ||
        (existingTrade.multiplier && existingTrade.multiplier !== 1) ||
        (existingTrade.leverage && existingTrade.leverage !== 1) ||
        existingTrade.fees ||
        existingTrade.closedAt)
  );

  root.innerHTML = `
    <div class="modal-overlay" id="trade-modal-overlay">
      <div class="modal modal-lg">
        <div class="modal-header">
          <div class="modal-title">${isEdit ? 'Edit Trade' : 'Log New Trade'}</div>
          <button class="icon-btn" id="trade-modal-close">&times;</button>
        </div>

        <form id="trade-form" class="modal-body">
          <!-- Mode Toggle -->
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
            <span class="text-secondary" style="font-size:12px;">Entry Style</span>
            <div class="pill-group">
              <button type="button" class="pill ${draft.entryMode === 'detailed' ? 'active' : ''}" data-entry-mode="detailed">Detailed (Prices)</button>
              <button type="button" class="pill ${draft.entryMode === 'simple' ? 'active' : ''}" data-entry-mode="simple">Quick P&amp;L</button>
            </div>
          </div>

          <!-- Core Basics -->
          <div class="form-grid-3">
            <div class="form-group">
              <label class="form-label">Symbol *</label>
              <input id="tf-symbol" class="input" required placeholder="NQ1!, BTCUSDT, AAPL" value="${escapeHtml(draft.symbol)}" />
            </div>

            <div class="form-group">
              <label class="form-label">Market</label>
              <select id="tf-market" class="select">
                ${MARKETS.map((m) => `<option value="${m}" ${draft.market === m ? 'selected' : ''}>${m}</option>`).join('')}
              </select>
            </div>

            <div class="form-group">
              <label class="form-label">Side</label>
              <select id="tf-side" class="select">
                <option value="LONG" ${draft.side === 'LONG' ? 'selected' : ''}>Long</option>
                <option value="SHORT" ${draft.side === 'SHORT' ? 'selected' : ''}>Short</option>
              </select>
            </div>
          </div>

          <!-- Quick P&L Fields -->
          <div id="tf-simple-section" style="display:${draft.entryMode === 'simple' ? 'flex' : 'none'};flex-direction:column;gap:12px;">
            <div class="form-grid-3">
              <div class="form-group">
                <label class="form-label">Gross P&amp;L (${escapeHtml(currency)})</label>
                <input id="tf-manual-pnl" class="input mono" type="number" step="any" placeholder="e.g. 250 or -120" value="${escapeHtml(draft.manualPnl)}" />
              </div>

              <div class="form-group">
                <label class="form-label">Status</label>
                <select id="tf-simple-status" class="select">
                  <option value="CLOSED" ${draft.simpleStatus !== 'OPEN' ? 'selected' : ''}>Closed</option>
                  <option value="OPEN" ${draft.simpleStatus === 'OPEN' ? 'selected' : ''}>Open</option>
                </select>
              </div>

              <div class="form-group">
                <label class="form-label">Risk $ (Optional R)</label>
                <input id="tf-risk-amt" class="input mono" type="number" step="any" min="0" placeholder="e.g. 100" value="${escapeHtml(draft.riskAmount)}" />
              </div>
            </div>
          </div>

          <!-- Detailed Price Legs -->
          <div id="tf-detailed-section" style="display:${draft.entryMode === 'detailed' ? 'flex' : 'none'};flex-direction:column;gap:14px;">
            <div class="leg-section">
              <div class="leg-header">
                <span class="form-label">Entries (Scale-In Supported) *</span>
                <button type="button" id="add-entry-btn" class="btn btn-secondary btn-sm">+ Add Entry</button>
              </div>
              <div id="entries-list" style="display:flex;flex-direction:column;gap:10px;"></div>
            </div>

            <div class="leg-section">
              <div class="leg-header">
                <span class="form-label">Exits (Partial / Full Exits)</span>
                <button type="button" id="add-exit-btn" class="btn btn-secondary btn-sm">+ Add Exit</button>
              </div>
              <div id="exits-list" style="display:flex;flex-direction:column;gap:10px;"></div>
            </div>
          </div>

          <!-- Live Math -->
          <div class="calc-panel">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <span style="font-size:12px;font-weight:600;color:var(--text-secondary);">Live Trade Math</span>
              <span id="calc-status-badge" class="badge badge-open">OPEN</span>
            </div>
            <div id="calc-warning" class="text-loss" style="font-size:12px;margin-bottom:8px;display:none;">
              Exit quantity cannot exceed total entry quantity.
            </div>
            <div id="calc-grid" class="calc-grid"></div>
          </div>

          <!-- Optional Timing, Multiplier & Risk Settings -->
          <details class="collapsible-box" ${openExtraByDefault ? 'open' : ''}>
            <summary>Time, Multiplier, Risk &amp; Fees (Optional)</summary>
            <div class="collapsible-body" style="padding-top:8px;gap:12px;">
              <div class="form-grid-2">
                <div class="form-group">
                  <label class="form-label">Opened At</label>
                  <input id="tf-opened" class="input" type="datetime-local" value="${escapeHtml(draft.openedAt)}" />
                </div>

                <div class="form-group">
                  <label class="form-label">Closed At (Enables Hold Duration)</label>
                  <input id="tf-closed" class="input" type="datetime-local" value="${escapeHtml(draft.closedAt)}" />
                </div>
              </div>

              <div class="form-grid-3">
                <div class="form-group" id="tf-mult-wrap" style="display:${draft.entryMode === 'detailed' ? 'flex' : 'none'};">
                  <label class="form-label">Point Multiplier</label>
                  <input id="tf-multiplier" class="input mono" type="number" step="any" min="0.0001" value="${escapeHtml(draft.multiplier)}" />
                </div>

                <div class="form-group" id="tf-lev-wrap" style="display:${draft.entryMode === 'detailed' ? 'flex' : 'none'};">
                  <label class="form-label">Leverage (x)</label>
                  <input id="tf-leverage" class="input mono" type="number" step="any" min="1" value="${escapeHtml(draft.leverage)}" />
                </div>

                <div class="form-group">
                  <label class="form-label">Extra Fees</label>
                  <input id="tf-fees" class="input mono" type="number" step="any" min="0" value="${escapeHtml(draft.fees)}" />
                </div>
              </div>

              <div id="tf-mult-presets" style="display:${draft.entryMode === 'detailed' ? 'flex' : 'none'};flex-direction:column;gap:6px;">
                <span class="form-label">Quick Multipliers (Futures / Options)</span>
                <div class="tag-list">
                  ${MULTIPLIER_PRESETS.map(
                    (p) => `<button type="button" class="tag-chip tag-chip-btn" data-mult-val="${p.val}">${escapeHtml(p.label)}</button>`
                  ).join('')}
                </div>
              </div>

              <div id="tf-sltp-wrap" class="form-grid-2" style="display:${draft.entryMode === 'detailed' ? 'grid' : 'none'};">
                <div class="form-group">
                  <label class="form-label">Stop Loss (Enables R:R)</label>
                  <input id="tf-sl" class="input mono" type="number" step="any" placeholder="Optional" value="${escapeHtml(draft.stopLoss)}" />
                </div>

                <div class="form-group">
                  <label class="form-label">Take Profit</label>
                  <input id="tf-tp" class="input mono" type="number" step="any" placeholder="Optional" value="${escapeHtml(draft.takeProfit)}" />
                </div>
              </div>
            </div>
          </details>

          <!-- Strategy & Checklist Section -->
          <div class="form-group">
            <label class="form-label">Strategy (Optional)</label>
            <select id="tf-strategy" class="select">
              <option value="">No Strategy</option>
              ${state.strategies
                .map(
                  (s) =>
                    `<option value="${escapeHtml(s.id)}" ${draft.strategyId === s.id ? 'selected' : ''}>${escapeHtml(s.name)} (${escapeHtml(s.status || 'ACTIVE')})</option>`
                )
                .join('')}
            </select>
          </div>

          <div id="tf-strategy-panel" style="display:flex;flex-direction:column;gap:10px;"></div>

          <div class="form-group">
            <label class="form-label">Tags</label>
            <div style="display:flex;gap:8px;">
              <input id="tf-tag-input" class="input" type="text" placeholder="Add tag (e.g. a-plus, ny-open, news)" />
              <button type="button" id="tf-add-tag" class="btn btn-secondary btn-sm">Add</button>
            </div>
            <div id="tf-tags-list" class="tag-list" style="margin-top:4px;"></div>
            <div id="tf-quick-tags" class="tag-list"></div>
          </div>

          <div class="form-group">
            <label class="form-label">Notes</label>
            <textarea id="tf-notes" class="textarea" placeholder="Setup context, execution review, management notes...">${escapeHtml(draft.notes)}</textarea>
          </div>

          <div class="leg-section">
            <div class="leg-header">
              <span class="form-label">Screenshots (Max ${MAX_SCREENSHOTS})</span>
              <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
                Upload Image
                <input id="tf-file" type="file" accept="image/*" style="display:none;" />
              </label>
            </div>
            <div style="display:flex;gap:8px;">
              <input id="tf-img-url" class="input" type="url" placeholder="Or paste chart image URL (https://...)" />
              <button type="button" id="add-url-btn" class="btn btn-secondary btn-sm">Add</button>
            </div>
            <div id="tf-thumbs" class="thumb-grid"></div>
          </div>

          <div class="modal-footer" style="padding:12px 0 0;border-top:1px solid var(--border-subtle);">
            <button type="button" id="trade-cancel-btn" class="btn btn-ghost">Cancel</button>
            <button type="submit" id="trade-save-btn" class="btn btn-primary">
              ${isEdit ? 'Save Changes' : 'Save Trade'}
            </button>
          </div>
        </form>
      </div>
    </div>
  `;

  const form = root.querySelector('#trade-form');
  const entriesHost = root.querySelector('#entries-list');
  const exitsHost = root.querySelector('#exits-list');
  const thumbsHost = root.querySelector('#tf-thumbs');
  const stratPanel = root.querySelector('#tf-strategy-panel');

  function syncModeUI() {
    const isSimple = draft.entryMode === 'simple';
    root.querySelectorAll('[data-entry-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.entryMode === draft.entryMode);
    });
    root.querySelector('#tf-simple-section').style.display = isSimple ? 'flex' : 'none';
    root.querySelector('#tf-detailed-section').style.display = isSimple ? 'none' : 'flex';
    root.querySelector('#tf-mult-wrap').style.display = isSimple ? 'none' : 'flex';
    root.querySelector('#tf-lev-wrap').style.display = isSimple ? 'none' : 'flex';
    root.querySelector('#tf-mult-presets').style.display = isSimple ? 'none' : 'flex';
    root.querySelector('#tf-sltp-wrap').style.display = isSimple ? 'none' : 'grid';
    updateCalculator();
  }

  function getComplianceStats(strat) {
    if (!strat) return { checked: 0, total: 0, pct: null };
    const conds = strat.entryConditions || [];
    const checks = strat.checklist || [];
    const total = conds.length + checks.length;
    if (!total) return { checked: 0, total: 0, pct: null };

    const c1 = conds.filter((c) => draft.checkedConditions.includes(c)).length;
    const c2 = checks.filter((c) => draft.checkedChecklist.includes(c)).length;
    const checked = c1 + c2;
    return { checked, total, pct: Math.round((checked / total) * 100) };
  }

  function renderTags() {
    const host = root.querySelector('#tf-tags-list');
    const quickHost = root.querySelector('#tf-quick-tags');
    const strat = getStrategyById(draft.strategyId);

    host.innerHTML = draft.tags
      .map(
        (tag, idx) => `
      <span class="tag-chip">
        #${escapeHtml(tag)}
        <button type="button" class="tag-chip-remove" data-del-ttag="${idx}">&times;</button>
      </span>
    `
      )
      .join('');

    host.querySelectorAll('[data-del-ttag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draft.tags.splice(Number(btn.dataset.delTtag), 1);
        renderTags();
      });
    });

    const quickTags = (strat?.tags || []).filter((t) => !draft.tags.includes(t));
    quickHost.innerHTML = quickTags.length
      ? `<span class="text-muted" style="font-size:11px;align-self:center;">Quick add:</span>` +
        quickTags
          .map(
            (t) => `<button type="button" class="tag-chip tag-chip-btn" data-quick-tag="${escapeHtml(t)}">+ #${escapeHtml(t)}</button>`
          )
          .join('')
      : '';

    quickHost.querySelectorAll('[data-quick-tag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.quickTag;
        if (!draft.tags.includes(val)) {
          draft.tags.push(val);
          renderTags();
        }
      });
    });
  }

  function renderStrategyPanel() {
    const strat = getStrategyById(draft.strategyId);
    if (!strat) {
      stratPanel.innerHTML = '';
      renderTags();
      return;
    }

    const comp = getComplianceStats(strat);
    const conds = strat.entryConditions || [];
    const checks = strat.checklist || [];
    const rules = strat.rules || [];

    stratPanel.innerHTML = `
      <div class="calc-panel" style="display:flex;flex-direction:column;gap:12px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
          <div style="display:flex;align-items:center;gap:7px;">
            <span class="strategy-dot" style="background:${escapeHtml(strat.color || '#3b82f6')};"></span>
            <strong style="font-size:13px;">${escapeHtml(strat.name)} Checklist</strong>
          </div>
          ${
            comp.total > 0
              ? `<span id="tf-comp-badge" class="badge ${comp.pct >= 80 ? 'badge-active' : comp.pct >= 50 ? 'badge-testing' : 'badge-short'}">
                  ${comp.checked}/${comp.total} &middot; ${comp.pct}%
                </span>`
              : `<span class="text-muted" style="font-size:12px;">No checklist items</span>`
          }
        </div>

        ${
          conds.length
            ? `
          <div>
            <div class="form-label" style="margin-bottom:6px;">Entry Conditions</div>
            <div class="check-list">
              ${conds
                .map(
                  (c, idx) => `
                <label class="check-item">
                  <input type="checkbox" data-cond-idx="${idx}" ${draft.checkedConditions.includes(c) ? 'checked' : ''} />
                  <span>${escapeHtml(c)}</span>
                </label>
              `
                )
                .join('')}
            </div>
          </div>
        `
            : ''
        }

        ${
          checks.length
            ? `
          <div>
            <div class="form-label" style="margin-bottom:6px;">Pre-Trade Checklist</div>
            <div class="check-list">
              ${checks
                .map(
                  (c, idx) => `
                <label class="check-item">
                  <input type="checkbox" data-chk-idx="${idx}" ${draft.checkedChecklist.includes(c) ? 'checked' : ''} />
                  <span>${escapeHtml(c)}</span>
                </label>
              `
                )
                .join('')}
            </div>
          </div>
        `
            : ''
        }

        ${
          rules.length
            ? `
          <details class="collapsible-box">
            <summary>View Trading Rules (${rules.length})</summary>
            <div class="collapsible-body">
              ${rules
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
          </details>
        `
            : ''
        }
      </div>
    `;

    stratPanel.querySelectorAll('[data-cond-idx]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const text = conds[Number(cb.dataset.condIdx)];
        if (cb.checked) {
          if (!draft.checkedConditions.includes(text)) draft.checkedConditions.push(text);
        } else {
          draft.checkedConditions = draft.checkedConditions.filter((x) => x !== text);
        }
        renderStrategyPanel();
      });
    });

    stratPanel.querySelectorAll('[data-chk-idx]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const text = checks[Number(cb.dataset.chkIdx)];
        if (cb.checked) {
          if (!draft.checkedChecklist.includes(text)) draft.checkedChecklist.push(text);
        } else {
          draft.checkedChecklist = draft.checkedChecklist.filter((x) => x !== text);
        }
        renderStrategyPanel();
      });
    });

    renderTags();
  }

  function readPayloadFromForm() {
    const strat = getStrategyById(draft.strategyId);
    const comp = getComplianceStats(strat);
    const isSimple = draft.entryMode === 'simple';

    return {
      entryMode: draft.entryMode,
      symbol: root.querySelector('#tf-symbol').value.trim().toUpperCase(),
      market: root.querySelector('#tf-market').value,
      side: root.querySelector('#tf-side').value,
      leverage: Math.max(1, Number(root.querySelector('#tf-leverage').value) || 1),
      multiplier: Math.max(0.0001, Number(root.querySelector('#tf-multiplier').value) || 1),
      openedAt: root.querySelector('#tf-opened').value || nowLocalInput(),
      closedAt: root.querySelector('#tf-closed').value || null,
      stopLoss: !isSimple && root.querySelector('#tf-sl').value ? Number(root.querySelector('#tf-sl').value) : null,
      takeProfit: !isSimple && root.querySelector('#tf-tp').value ? Number(root.querySelector('#tf-tp').value) : null,
      fees: Math.max(0, Number(root.querySelector('#tf-fees').value) || 0),
      manualPnl: isSimple ? Number(root.querySelector('#tf-manual-pnl').value) || 0 : null,
      simpleStatus: isSimple ? root.querySelector('#tf-simple-status').value : null,
      riskAmount: isSimple && root.querySelector('#tf-risk-amt').value ? Math.max(0, Number(root.querySelector('#tf-risk-amt').value)) : null,
      strategyId: strat ? strat.id : null,
      strategyName: strat ? strat.name : null,
      checkedConditions: strat
        ? (strat.entryConditions || []).filter((c) => draft.checkedConditions.includes(c))
        : [],
      checkedChecklist: strat
        ? (strat.checklist || []).filter((c) => draft.checkedChecklist.includes(c))
        : [],
      compliancePct: comp.pct,
      tags: draft.tags,
      entries: isSimple
        ? []
        : draft.entries
            .map((e) => ({
              price: Number(e.price) || 0,
              qty: Number(e.qty) || 0,
              fee: Number(e.fee) || 0
            }))
            .filter((e) => e.price > 0 && e.qty > 0),
      exits: isSimple
        ? []
        : draft.exits
            .map((x) => ({
              price: Number(x.price) || 0,
              qty: Number(x.qty) || 0,
              fee: Number(x.fee) || 0
            }))
            .filter((x) => x.price > 0 && x.qty > 0),
      notes: root.querySelector('#tf-notes').value.trim(),
      screenshots: draft.screenshots
    };
  }

  function updateCalculator() {
    const payload = readPayloadFromForm();
    const m = calculateTradeMetrics(payload);
    const badge = root.querySelector('#calc-status-badge');
    const warn = root.querySelector('#calc-warning');
    const grid = root.querySelector('#calc-grid');

    badge.textContent = m.status;
    badge.className = `badge ${
      m.status === 'OPEN' ? 'badge-open' : m.status === 'PARTIAL' ? 'badge-partial' : 'badge-closed'
    }`;

    warn.style.display = m.overExited ? 'block' : 'none';
    const pnlCls = m.netPnl > 0 ? 'text-profit' : m.netPnl < 0 ? 'text-loss' : '';

    if (m.entryMode === 'simple') {
      const items = [
        `
          <div class="calc-item">
            <span class="calc-label">Net P&amp;L</span>
            <span class="calc-val mono ${pnlCls}">
              ${m.status === 'OPEN' ? '—' : escapeHtml(formatCurrency(m.netPnl, currency, true))}
            </span>
          </div>
        `,
        `
          <div class="calc-item">
            <span class="calc-label">Fees</span>
            <span class="calc-val mono">${escapeHtml(formatCurrency(m.totalFees, currency))}</span>
          </div>
        `
      ];

      if (m.realizedR !== null) {
        items.push(`
          <div class="calc-item">
            <span class="calc-label">Realized R</span>
            <span class="calc-val mono ${pnlCls}">
              ${m.realizedR >= 0 ? '+' : ''}${formatNumber(m.realizedR, 2)}R
            </span>
          </div>
        `);
      }

      if (m.durationMs !== null) {
        items.push(`
          <div class="calc-item">
            <span class="calc-label">Hold Time</span>
            <span class="calc-val mono">${escapeHtml(formatDuration(m.durationMs))}</span>
          </div>
        `);
      }

      grid.innerHTML = items.join('');
      return;
    }

    const items = [
      `
        <div class="calc-item">
          <span class="calc-label">Avg Entry</span>
          <span class="calc-val mono">${m.avgEntry ? formatNumber(m.avgEntry, 4) : '—'}</span>
        </div>
      `,
      `
        <div class="calc-item">
          <span class="calc-label">Avg Exit</span>
          <span class="calc-val mono">${m.avgExit ? formatNumber(m.avgExit, 4) : '—'}</span>
        </div>
      `,
      `
        <div class="calc-item">
          <span class="calc-label">Net P&amp;L${m.multiplier !== 1 ? ` (×${formatNumber(m.multiplier, 2)})` : ''}</span>
          <span class="calc-val mono ${pnlCls}">
            ${m.status === 'OPEN' ? '—' : escapeHtml(formatCurrency(m.netPnl, currency, true))}
          </span>
        </div>
      `,
      `
        <div class="calc-item">
          <span class="calc-label">ROI %</span>
          <span class="calc-val mono ${pnlCls}">
            ${m.status === 'OPEN' ? '—' : `${m.roiPct >= 0 ? '+' : ''}${formatNumber(m.roiPct, 2)}%`}
          </span>
        </div>
      `,
      `
        <div class="calc-item">
          <span class="calc-label">Est. Margin</span>
          <span class="calc-val mono">${escapeHtml(formatCurrency(m.marginUsed, currency))}</span>
        </div>
      `,
      `
        <div class="calc-item">
          <span class="calc-label">Total Fees</span>
          <span class="calc-val mono">${escapeHtml(formatCurrency(m.totalFees, currency))}</span>
        </div>
      `
    ];

    if (m.durationMs !== null) {
      items.push(`
        <div class="calc-item">
          <span class="calc-label">Hold Time</span>
          <span class="calc-val mono">${escapeHtml(formatDuration(m.durationMs))}</span>
        </div>
      `);
    }

    if (payload.stopLoss || m.plannedRR !== null || m.realizedR !== null) {
      items.push(
        `
          <div class="calc-item">
            <span class="calc-label">Planned R:R</span>
            <span class="calc-val mono">${m.plannedRR ? `1 : ${formatNumber(m.plannedRR, 2)}` : '—'}</span>
          </div>
        `,
        `
          <div class="calc-item">
            <span class="calc-label">Realized R</span>
            <span class="calc-val mono ${pnlCls}">
              ${m.realizedR !== null ? `${m.realizedR >= 0 ? '+' : ''}${formatNumber(m.realizedR, 2)}R` : '—'}
            </span>
          </div>
        `
      );
    }

    grid.innerHTML = items.join('');
  }

  function renderLegs(type) {
    const list = type === 'entries' ? draft.entries : draft.exits;
    const host = type === 'entries' ? entriesHost : exitsHost;

    if (!list.length) {
      host.innerHTML = `<div class="text-muted" style="font-size:12px;">No ${type} added yet.</div>`;
      return;
    }

    host.innerHTML = list
      .map(
        (leg, idx) => `
      <div class="leg-row">
        <div class="leg-col">
          <span class="leg-mini-label">Price</span>
          <input class="input mono" type="number" step="any" placeholder="0.00" data-leg="${type}" data-idx="${idx}" data-field="price" value="${escapeHtml(leg.price)}" />
        </div>
        <div class="leg-col">
          <span class="leg-mini-label">Qty</span>
          <input class="input mono" type="number" step="any" placeholder="0" data-leg="${type}" data-idx="${idx}" data-field="qty" value="${escapeHtml(leg.qty)}" />
        </div>
        <div class="leg-col">
          <span class="leg-mini-label">Fee</span>
          <input class="input mono" type="number" step="any" placeholder="0" data-leg="${type}" data-idx="${idx}" data-field="fee" value="${escapeHtml(leg.fee)}" />
        </div>
        <button type="button" class="leg-del-btn" data-remove-leg="${type}" data-idx="${idx}" title="Remove">&times;</button>
      </div>
    `
      )
      .join('');

    host.querySelectorAll('input[data-leg]').forEach((input) => {
      input.addEventListener('input', () => {
        const i = Number(input.dataset.idx);
        list[i][input.dataset.field] = input.value;
        updateCalculator();
      });
    });

    host.querySelectorAll('button[data-remove-leg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const i = Number(btn.dataset.idx);
        if (type === 'entries' && list.length === 1) {
          showToast('At least one entry is required.', 'info');
          return;
        }
        list.splice(i, 1);
        renderLegs(type);
        updateCalculator();
      });
    });
  }

  function renderThumbs() {
    if (!draft.screenshots.length) {
      thumbsHost.innerHTML = '';
      return;
    }

    thumbsHost.innerHTML = draft.screenshots
      .map(
        (src, idx) => `
      <div class="thumb-item">
        <img src="${escapeHtml(src)}" alt="Screenshot ${idx + 1}" data-zoom-idx="${idx}" />
        <button type="button" class="thumb-remove" data-del-img="${idx}" title="Remove">&times;</button>
      </div>
    `
      )
      .join('');

    thumbsHost.querySelectorAll('[data-zoom-idx]').forEach((img) => {
      img.addEventListener('click', () => {
        openLightbox(draft.screenshots[Number(img.dataset.zoomIdx)]);
      });
    });

    thumbsHost.querySelectorAll('[data-del-img]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draft.screenshots.splice(Number(btn.dataset.delImg), 1);
        renderThumbs();
      });
    });
  }

  function addTradeTagFromInput() {
    const inp = root.querySelector('#tf-tag-input');
    const clean = inp.value.trim().replace(/^#+/, '').toLowerCase();
    if (!clean) return;
    if (!draft.tags.includes(clean)) {
      draft.tags.push(clean);
      renderTags();
    }
    inp.value = '';
  }

  renderStrategyPanel();
  renderLegs('entries');
  renderLegs('exits');
  renderThumbs();
  updateCalculator();

  root.querySelectorAll('[data-entry-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      draft.entryMode = btn.dataset.entryMode;
      syncModeUI();
    });
  });

  root.querySelectorAll('[data-mult-val]').forEach((btn) => {
    btn.addEventListener('click', () => {
      root.querySelector('#tf-multiplier').value = btn.dataset.multVal;
      updateCalculator();
    });
  });

  root.querySelector('#tf-strategy').addEventListener('change', (e) => {
    draft.strategyId = e.target.value;
    draft.checkedConditions = [];
    draft.checkedChecklist = [];
    renderStrategyPanel();
  });

  root.querySelector('#tf-add-tag').addEventListener('click', addTradeTagFromInput);
  root.querySelector('#tf-tag-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addTradeTagFromInput();
    }
  });

  root.querySelector('#add-entry-btn').addEventListener('click', () => {
    draft.entries.push({ price: '', qty: '', fee: 0 });
    renderLegs('entries');
    updateCalculator();
  });

  root.querySelector('#add-exit-btn').addEventListener('click', () => {
    draft.exits.push({ price: '', qty: '', fee: 0 });
    renderLegs('exits');
    updateCalculator();
  });

  root.querySelector('#tf-file').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (draft.screenshots.length >= MAX_SCREENSHOTS) {
      showToast(`Maximum ${MAX_SCREENSHOTS} screenshots per trade.`, 'error');
      return;
    }
    try {
      const dataUrl = await compressImageFile(file);
      draft.screenshots.push(dataUrl);
      renderThumbs();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  root.querySelector('#add-url-btn').addEventListener('click', () => {
    const input = root.querySelector('#tf-img-url');
    const url = input.value.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) {
      showToast('URL must start with http:// or https://', 'error');
      return;
    }
    if (draft.screenshots.length >= MAX_SCREENSHOTS) {
      showToast(`Maximum ${MAX_SCREENSHOTS} screenshots per trade.`, 'error');
      return;
    }
    draft.screenshots.push(url);
    input.value = '';
    renderThumbs();
  });

  [
    '#tf-side',
    '#tf-leverage',
    '#tf-multiplier',
    '#tf-fees',
    '#tf-sl',
    '#tf-tp',
    '#tf-opened',
    '#tf-closed',
    '#tf-manual-pnl',
    '#tf-simple-status',
    '#tf-risk-amt'
  ].forEach((sel) => {
    root.querySelector(sel)?.addEventListener('input', updateCalculator);
    root.querySelector(sel)?.addEventListener('change', updateCalculator);
  });

  root.querySelector('#trade-modal-close').addEventListener('click', closeModal);
  root.querySelector('#trade-cancel-btn').addEventListener('click', closeModal);
  root.querySelector('#trade-modal-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'trade-modal-overlay') closeModal();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.user) {
      showToast('Sign in first to save trades.', 'error');
      return;
    }

    const payload = readPayloadFromForm();
    if (!payload.symbol) {
      showToast('Symbol is required.', 'error');
      return;
    }

    if (payload.entryMode === 'detailed') {
      if (!payload.entries.length) {
        showToast('Add at least one valid entry (price & quantity > 0).', 'error');
        return;
      }

      const metrics = calculateTradeMetrics(payload);
      if (metrics.overExited) {
        showToast('Exit quantity cannot be larger than entry quantity.', 'error');
        return;
      }
    }

    const saveBtn = root.querySelector('#trade-save-btn');
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving...';

    try {
      if (isEdit) {
        await updateTrade(state.user.uid, existingTrade.id, payload);
        showToast('Trade updated', 'success');
      } else {
        await createTrade(state.user.uid, payload);
        showToast('Trade logged', 'success');
      }
      closeModal();
    } catch (err) {
      showToast(err.message || 'Failed to save trade', 'error');
      saveBtn.disabled = false;
      saveBtn.textContent = isEdit ? 'Save Changes' : 'Save Trade';
    }
  });
}

function openDeleteConfirmModal(trade) {
  const root = document.getElementById('modal-root');
  if (!root) return;

  root.innerHTML = `
    <div class="modal-overlay" id="del-overlay">
      <div class="modal modal-sm">
        <div class="modal-header">
          <div class="modal-title">Delete Trade</div>
          <button class="icon-btn" id="del-close">&times;</button>
        </div>
        <div class="modal-body">
          <p class="text-secondary">
            Delete <strong>${escapeHtml(trade.symbol)}</strong> (${escapeHtml(trade.side)})? This cannot be undone.
          </p>
        </div>
        <div class="modal-footer">
          <button class="btn btn-ghost" id="del-cancel">Cancel</button>
          <button class="btn btn-danger" id="del-confirm">Delete</button>
        </div>
      </div>
    </div>
  `;

  root.querySelector('#del-close').addEventListener('click', closeModal);
  root.querySelector('#del-cancel').addEventListener('click', closeModal);
  root.querySelector('#del-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'del-overlay') closeModal();
  });

  root.querySelector('#del-confirm').addEventListener('click', async () => {
    try {
      await deleteTrade(state.user.uid, trade.id);
      showToast('Trade deleted', 'success');
      closeModal();
    } catch (err) {
      showToast(err.message || 'Delete failed', 'error');
    }
  });
}

export function openTradeDetailModal(trade) {
  const root = document.getElementById('modal-root');
  if (!root || !trade) return;

  const m = calculateTradeMetrics(trade);
  const currency = state.profile.currency || 'USD';
  const idStr = String(trade.id || '');
  const isReadOnly =
    isDevDataActive() ||
    idStr.startsWith('dev-') ||
    idStr.startsWith('preview-') ||
    !state.user;

  const sideCls = trade.side === 'SHORT' ? 'badge-short' : 'badge-long';
  const statusCls =
    m.status === 'OPEN' ? 'badge-open' : m.status === 'PARTIAL' ? 'badge-partial' : 'badge-closed';
  const pnlCls = m.netPnl > 0 ? 'text-profit' : m.netPnl < 0 ? 'text-loss' : '';
  const strat = getStrategyById(trade.strategyId);
  const hasRiskFields = Boolean(trade.stopLoss || trade.takeProfit || m.realizedR !== null || m.initialRisk);

  const metaParts = [`Opened: ${formatDateTime(trade.openedAt)}`];
  if (trade.closedAt) metaParts.push(`Closed: ${formatDateTime(trade.closedAt)}`);
  if (m.durationMs !== null) metaParts.push(`Hold: ${formatDuration(m.durationMs)}`);
  if (m.entryMode === 'detailed') {
    metaParts.push(`Lev: ${formatNumber(trade.leverage || 1, 1)}x`);
    if (m.multiplier !== 1) metaParts.push(`Mult: ×${formatNumber(m.multiplier, 2)}`);
  } else {
    metaParts.push('Quick P&L Mode');
  }

  root.innerHTML = `
    <div class="modal-overlay" id="detail-overlay">
      <div class="modal modal-lg">
        <div class="modal-header">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <span class="modal-title">${escapeHtml(trade.symbol)}</span>
            <span class="badge ${sideCls}">${escapeHtml(trade.side)}</span>
            <span class="badge ${statusCls}">${escapeHtml(m.status)}</span>
            <span class="badge badge-muted">${escapeHtml(trade.market)}</span>
            ${trade.strategyId || trade.strategyName ? renderStrategyBadge(trade) : ''}
          </div>
          <button class="icon-btn" id="detail-close">&times;</button>
        </div>

        <div class="modal-body">
          <div class="text-muted mono" style="font-size:12px;">
            ${escapeHtml(metaParts.join(' · '))}
          </div>

          ${
            trade.tags?.length
              ? `
            <div class="tag-list">
              ${trade.tags.map((tag) => `<span class="tag-chip">#${escapeHtml(tag)}</span>`).join('')}
            </div>
          `
              : ''
          }

          <div class="calc-panel">
            <div class="calc-grid">
              <div class="calc-item">
                <span class="calc-label">Net P&amp;L</span>
                <span class="calc-val mono ${pnlCls}">
                  ${m.status === 'OPEN' ? '—' : escapeHtml(formatCurrency(m.netPnl, currency, true))}
                </span>
              </div>
              <div class="calc-item">
                <span class="calc-label">Gross P&amp;L</span>
                <span class="calc-val mono">
                  ${m.status === 'OPEN' ? '—' : escapeHtml(formatCurrency(m.grossPnl, currency, true))}
                </span>
              </div>
              <div class="calc-item">
                <span class="calc-label">Total Fees</span>
                <span class="calc-val mono">${escapeHtml(formatCurrency(m.totalFees, currency))}</span>
              </div>
              ${
                m.entryMode === 'detailed'
                  ? `
                <div class="calc-item">
                  <span class="calc-label">ROI %</span>
                  <span class="calc-val mono ${pnlCls}">
                    ${m.status === 'OPEN' ? '—' : `${m.roiPct >= 0 ? '+' : ''}${formatNumber(m.roiPct, 2)}%`}
                  </span>
                </div>
                <div class="calc-item">
                  <span class="calc-label">Avg Entry</span>
                  <span class="calc-val mono">${formatNumber(m.avgEntry, 4)}</span>
                </div>
                <div class="calc-item">
                  <span class="calc-label">Avg Exit</span>
                  <span class="calc-val mono">${m.totalExitQty > 0 ? formatNumber(m.avgExit, 4) : '—'}</span>
                </div>
              `
                  : ''
              }
              ${
                hasRiskFields
                  ? `
                <div class="calc-item">
                  <span class="calc-label">Realized R</span>
                  <span class="calc-val mono ${pnlCls}">
                    ${m.realizedR !== null ? `${m.realizedR >= 0 ? '+' : ''}${formatNumber(m.realizedR, 2)}R` : '—'}
                  </span>
                </div>
                ${
                  m.entryMode === 'detailed'
                    ? `
                  <div class="calc-item">
                    <span class="calc-label">Planned R:R</span>
                    <span class="calc-val mono">
                      ${m.plannedRR !== null ? `1 : ${formatNumber(m.plannedRR, 2)}` : '—'}
                    </span>
                  </div>
                  <div class="calc-item">
                    <span class="calc-label">Stop Loss</span>
                    <span class="calc-val mono">${trade.stopLoss ? formatNumber(trade.stopLoss, 4) : '—'}</span>
                  </div>
                  <div class="calc-item">
                    <span class="calc-label">Take Profit</span>
                    <span class="calc-val mono">${trade.takeProfit ? formatNumber(trade.takeProfit, 4) : '—'}</span>
                  </div>
                `
                    : `
                  <div class="calc-item">
                    <span class="calc-label">Risk Amount</span>
                    <span class="calc-val mono">${m.initialRisk ? escapeHtml(formatCurrency(m.initialRisk, currency)) : '—'}</span>
                  </div>
                `
                }
              `
                  : ''
              }
            </div>
          </div>

          ${
            typeof trade.compliancePct === 'number' || trade.checkedConditions?.length || trade.checkedChecklist?.length
              ? `
            <div class="card">
              <div class="card-header">
                <span class="card-title">Strategy Compliance</span>
                ${
                  typeof trade.compliancePct === 'number'
                    ? `<span class="badge ${trade.compliancePct >= 80 ? 'badge-active' : trade.compliancePct >= 50 ? 'badge-testing' : 'badge-short'}">${formatNumber(trade.compliancePct, 0)}%</span>`
                    : ''
                }
              </div>
              <div class="card-body" style="display:flex;flex-direction:column;gap:8px;font-size:13px;">
                ${(strat?.entryConditions || trade.checkedConditions || [])
                  .map((c) => {
                    const ok = (trade.checkedConditions || []).includes(c);
                    return `<div class="${ok ? 'text-profit' : 'text-muted'}">${ok ? '&#10003;' : '&#10005;'} ${escapeHtml(c)}</div>`;
                  })
                  .join('')}
                ${(strat?.checklist || trade.checkedChecklist || [])
                  .map((c) => {
                    const ok = (trade.checkedChecklist || []).includes(c);
                    return `<div class="${ok ? 'text-profit' : 'text-muted'}">${ok ? '&#10003;' : '&#10005;'} ${escapeHtml(c)}</div>`;
                  })
                  .join('')}
              </div>
            </div>
          `
              : ''
          }

          ${
            m.entryMode === 'detailed'
              ? `
            <div class="grid-2">
              <div class="card">
                <div class="card-header"><span class="card-title">Entries (${trade.entries?.length || 0})</span></div>
                <div class="table-wrap">
                  <table class="data-table leg-table">
                    <thead>
                      <tr><th class="center">#</th><th class="num">Price</th><th class="num">Qty</th><th class="num">Fee</th></tr>
                    </thead>
                    <tbody>
                      ${(trade.entries || [])
                        .map(
                          (e, i) => `
                        <tr>
                          <td class="center text-muted">${i + 1}</td>
                          <td class="num">${formatNumber(e.price, 4)}</td>
                          <td class="num">${formatNumber(e.qty, 4)}</td>
                          <td class="num">${formatNumber(e.fee || 0, 2)}</td>
                        </tr>
                      `
                        )
                        .join('')}
                    </tbody>
                  </table>
                </div>
              </div>

              <div class="card">
                <div class="card-header"><span class="card-title">Exits (${trade.exits?.length || 0})</span></div>
                ${
                  trade.exits?.length
                    ? `
                  <div class="table-wrap">
                    <table class="data-table leg-table">
                      <thead>
                        <tr><th class="center">#</th><th class="num">Price</th><th class="num">Qty</th><th class="num">Fee</th></tr>
                      </thead>
                      <tbody>
                        ${trade.exits
                          .map(
                            (x, i) => `
                          <tr>
                            <td class="center text-muted">${i + 1}</td>
                            <td class="num">${formatNumber(x.price, 4)}</td>
                            <td class="num">${formatNumber(x.qty, 4)}</td>
                            <td class="num">${formatNumber(x.fee || 0, 2)}</td>
                          </tr>
                        `
                          )
                          .join('')}
                      </tbody>
                    </table>
                  </div>
                `
                    : `<div class="card-body text-muted" style="font-size:13px;">Position still open (no exits recorded).</div>`
                }
              </div>
            </div>
          `
              : ''
          }

          ${
            trade.notes
              ? `
            <div class="form-group">
              <span class="form-label">Notes</span>
              <div class="card">
                <div class="card-body" style="white-space:pre-wrap;font-size:13px;">${escapeHtml(trade.notes)}</div>
              </div>
            </div>
          `
              : ''
          }

          ${
            trade.screenshots?.length
              ? `
            <div class="form-group">
              <span class="form-label">Screenshots</span>
              <div class="thumb-grid">
                ${trade.screenshots
                  .map(
                    (src, idx) => `
                  <div class="thumb-item">
                    <img src="${escapeHtml(src)}" alt="Screenshot ${idx + 1}" data-detail-img="${idx}" />
                  </div>
                `
                  )
                  .join('')}
              </div>
            </div>
          `
              : ''
          }
        </div>

        <div class="modal-footer">
          ${
            !isReadOnly
              ? `
            <button class="btn btn-danger" id="detail-delete-btn" style="margin-right:auto;">Delete</button>
            <button class="btn btn-secondary" id="detail-edit-btn">Edit Trade</button>
          `
              : `<span class="text-muted" style="margin-right:auto;font-size:12px;">${isDevDataActive() ? 'Dev test trade (read-only)' : 'Sample trade (read-only)'}</span>`
          }
          <button class="btn btn-ghost" id="detail-ok-btn">Close</button>
        </div>
      </div>
    </div>
  `;

  root.querySelector('#detail-close').addEventListener('click', closeModal);
  root.querySelector('#detail-ok-btn').addEventListener('click', closeModal);
  root.querySelector('#detail-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'detail-overlay') closeModal();
  });

  root.querySelectorAll('[data-detail-img]').forEach((img) => {
    img.addEventListener('click', () => {
      openLightbox(trade.screenshots[Number(img.dataset.detailImg)]);
    });
  });

  root.querySelector('#detail-edit-btn')?.addEventListener('click', () => {
    openTradeModal(trade);
  });

  root.querySelector('#detail-delete-btn')?.addEventListener('click', () => {
    openDeleteConfirmModal(trade);
  });
}