import { formatCurrency, formatNumber, escapeHtml } from './math.js';

export function formatCompactMoney(val, currency = 'USD', signed = false) {
  const num = Number(val) || 0;
  const abs = Math.abs(num);
  const sym =
    currency === 'EUR' ? '€' : currency === 'GBP' ? '£' : currency === 'JPY' ? '¥' : '$';
  let body;

  if (abs >= 1000000) body = `${(abs / 1000000).toFixed(1)}M`;
  else if (abs >= 1000) body = `${(abs / 1000).toFixed(1)}k`;
  else body = `${Math.round(abs)}`;

  if (num < 0) return `-${sym}${body}`;
  if (signed && num > 0) return `+${sym}${body}`;
  return `${sym}${body}`;
}

export function mountInteractiveLineChart(container, options) {
  if (!container) return;

  const {
    points = [],
    baseline = 0,
    currency = 'USD',
    mode = 'equity', // 'equity' | 'drawdown'
    emptyText = 'Close a trade to see your chart here.'
  } = options;

  if (!points || points.length < 2) {
    container.innerHTML = `
      <div class="empty-state" style="padding: 52px 16px;">
        <div class="empty-desc">${escapeHtml(emptyText)}</div>
      </div>
    `;
    return;
  }

  const width = 640;
  const height = 210;
  const padY = 16;
  const plotH = height - padY * 2;
  const isDD = mode === 'drawdown';
  const baseVal = isDD ? 0 : Math.max(0, Number(baseline) || 0);
  const hasStartBal = !isDD && baseVal > 0;

  const values = points.map((p) => Number(p.value) || 0);
  const minVal = isDD ? Math.min(...values, 0) : Math.min(...values, baseVal);
  const maxVal = isDD ? 0 : Math.max(...values, baseVal);
  const range = maxVal - minVal || 1;
  const midVal = (maxVal + minVal) / 2;

  const coords = points.map((p, i) => {
    const val = Number(p.value) || 0;
    const prevVal = i > 0 ? Number(points[i - 1].value) || 0 : baseVal;
    const xRatio = i / (points.length - 1);
    const x = xRatio * width;
    const y = isDD
      ? padY + (Math.abs(val) / (Math.abs(minVal) || 1)) * plotH
      : height - padY - ((val - minVal) / range) * plotH;

    return {
      ...p,
      value: val,
      delta: i === 0 ? 0 : val - prevVal,
      x,
      y,
      xPct: xRatio * 100,
      yPct: (y / height) * 100
    };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');

  const baseLineY = isDD
    ? padY
    : height - padY - ((baseVal - minVal) / range) * plotH;

  const areaPath = `${linePath} L ${width} ${baseLineY.toFixed(1)} L 0 ${baseLineY.toFixed(1)} Z`;

  const last = coords[coords.length - 1];
  const netChange = last.value - baseVal;
  const netPct = hasStartBal ? (netChange / baseVal) * 100 : null;
  const worstDD = Math.abs(minVal);
  const gradId = `ichGrad_${mode}_${Math.random().toString(36).slice(2, 8)}`;
  const strokeColor = isDD
    ? '#ef4444'
    : netChange >= 0
    ? '#10b981'
    : '#ef4444';

  const midPoint = coords[Math.floor(coords.length / 2)];

  const defaultMainVal = isDD
    ? worstDD > 0
      ? `-${formatCurrency(worstDD, currency)}`
      : formatCurrency(0, currency)
    : hasStartBal
    ? formatCurrency(last.value, currency)
    : formatCurrency(last.value, currency, true);

  const defaultMainCls = isDD
    ? worstDD > 0
      ? 'text-loss'
      : ''
    : hasStartBal
    ? ''
    : last.value > 0
    ? 'text-profit'
    : last.value < 0
    ? 'text-loss'
    : '';

  const defaultDeltaText = hasStartBal
    ? `${formatCurrency(netChange, currency, true)} (${netPct >= 0 ? '+' : ''}${formatNumber(netPct, 2)}%)`
    : '';

  const defaultDeltaCls = netChange > 0 ? 'badge-long' : netChange < 0 ? 'badge-short' : 'badge-muted';

  const defaultMeta = isDD
    ? `Peak drawdown across ${points.length - 1} closed trades`
    : hasStartBal
    ? `Started at ${formatCurrency(baseVal, currency)} · ${points.length - 1} closed trades`
    : `Cumulative net P&L (${points.length - 1} closed trades)`;

  container.innerHTML = `
    <div class="ichart">
      <div class="ichart-readout">
        <div class="ichart-readout-left">
          <span class="ichart-big-val mono ${defaultMainCls}" data-role="val">${escapeHtml(defaultMainVal)}</span>
          <span class="ichart-delta-pill mono ${defaultDeltaCls}" data-role="delta" style="display:${hasStartBal ? 'inline-flex' : 'none'};">${escapeHtml(defaultDeltaText)}</span>
        </div>
        <div class="ichart-readout-sub" data-role="meta">${escapeHtml(defaultMeta)}</div>
      </div>

      <div class="chart-frame">
        <div class="chart-y-axis mono">
          <span>${escapeHtml(isDD ? formatCompactMoney(0, currency) : formatCompactMoney(maxVal, currency, !hasStartBal))}</span>
          <span>${escapeHtml(isDD ? formatCompactMoney(-worstDD / 2, currency) : formatCompactMoney(midVal, currency, !hasStartBal))}</span>
          <span>${escapeHtml(isDD ? formatCompactMoney(-worstDD, currency) : formatCompactMoney(minVal, currency, !hasStartBal))}</span>
        </div>

        <div class="ichart-plot-col">
          <div class="ichart-canvas" data-role="canvas">
            <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-label="${isDD ? 'Drawdown curve' : 'Equity curve'}">
              <defs>
                <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
                  ${
                    isDD
                      ? `
                    <stop offset="0%" stop-color="#ef4444" stop-opacity="0.06" />
                    <stop offset="100%" stop-color="#ef4444" stop-opacity="0.32" />
                  `
                      : `
                    <stop offset="0%" stop-color="${strokeColor}" stop-opacity="0.28" />
                    <stop offset="100%" stop-color="${strokeColor}" stop-opacity="0.01" />
                  `
                  }
                </linearGradient>
              </defs>
              <line x1="0" y1="${padY}" x2="${width}" y2="${padY}" stroke="#202026" stroke-width="1" vector-effect="non-scaling-stroke" />
              <line x1="0" y1="${baseLineY.toFixed(1)}" x2="${width}" y2="${baseLineY.toFixed(1)}" stroke="#32323c" stroke-dasharray="4 4" stroke-width="1" vector-effect="non-scaling-stroke" />
              <line x1="0" y1="${height - padY}" x2="${width}" y2="${height - padY}" stroke="#202026" stroke-width="1" vector-effect="non-scaling-stroke" />
              <path d="${areaPath}" fill="url(#${gradId})" />
              <path d="${linePath}" fill="none" stroke="${strokeColor}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke" />
            </svg>

            <div class="ichart-crosshair-v" data-role="cv"></div>
            <div class="ichart-crosshair-h" data-role="ch"></div>
            <div class="ichart-dot" data-role="dot" style="background:${strokeColor};"></div>
            <div class="ichart-tip" data-role="tip"></div>
          </div>

          <div class="chart-x-axis mono">
            <span>${escapeHtml(coords[1]?.label || 'Start')}</span>
            <span>${escapeHtml(midPoint?.label || '')}</span>
            <span>${escapeHtml(last.label || '')}</span>
          </div>
        </div>
      </div>

      <div class="ichart-hint">Slide or hover chart to inspect trade-by-trade values</div>
    </div>
  `;

  const canvas = container.querySelector('[data-role="canvas"]');
  const valEl = container.querySelector('[data-role="val"]');
  const deltaEl = container.querySelector('[data-role="delta"]');
  const metaEl = container.querySelector('[data-role="meta"]');
  const cvEl = container.querySelector('[data-role="cv"]');
  const chEl = container.querySelector('[data-role="ch"]');
  const dotEl = container.querySelector('[data-role="dot"]');
  const tipEl = container.querySelector('[data-role="tip"]');

  function showPoint(idx) {
    const pt = coords[Math.max(0, Math.min(coords.length - 1, idx))];
    const ptNet = pt.value - baseVal;
    const ptColor = isDD
      ? '#ef4444'
      : ptNet >= 0
      ? '#10b981'
      : '#ef4444';

    cvEl.style.left = `${pt.xPct}%`;
    cvEl.classList.add('active');

    chEl.style.top = `${pt.yPct}%`;
    chEl.classList.add('active');

    dotEl.style.left = `${pt.xPct}%`;
    dotEl.style.top = `${pt.yPct}%`;
    dotEl.style.background = ptColor;
    dotEl.style.boxShadow = `0 0 0 5px ${ptColor}33`;
    dotEl.classList.add('active');

    const formattedVal = isDD
      ? pt.value < 0
        ? formatCurrency(pt.value, currency)
        : formatCurrency(0, currency)
      : hasStartBal
      ? formatCurrency(pt.value, currency)
      : formatCurrency(pt.value, currency, true);

    valEl.textContent = formattedVal;
    valEl.className = `ichart-big-val mono ${
      isDD
        ? pt.value < 0
          ? 'text-loss'
          : ''
        : hasStartBal
        ? ''
        : pt.value > 0
        ? 'text-profit'
        : pt.value < 0
        ? 'text-loss'
        : ''
    }`;

    if (idx > 0 && !isDD) {
      deltaEl.style.display = 'inline-flex';
      deltaEl.textContent = `${formatCurrency(pt.delta, currency, true)}${pt.symbol ? ` · ${pt.symbol}` : ''}`;
      deltaEl.className = `ichart-delta-pill mono ${
        pt.delta > 0 ? 'badge-long' : pt.delta < 0 ? 'badge-short' : 'badge-muted'
      }`;
    } else if (idx > 0 && isDD) {
      deltaEl.style.display = 'inline-flex';
      deltaEl.textContent = pt.symbol ? pt.symbol : `Trade #${idx}`;
      deltaEl.className = 'ichart-delta-pill mono badge-muted';
    } else {
      deltaEl.style.display = 'none';
    }

    metaEl.textContent =
      idx === 0
        ? hasStartBal
          ? `Starting balance (${formatCurrency(baseVal, currency)})`
          : 'Starting baseline'
        : `Trade #${idx} · ${pt.label}${pt.symbol ? ` · ${pt.symbol}` : ''}`;

    tipEl.innerHTML = `
      <div class="ichart-tip-top">${escapeHtml(idx === 0 ? 'Start' : `${pt.label}${pt.symbol ? ` · ${pt.symbol}` : ''}`)}</div>
      <div class="ichart-tip-val mono ${
        isDD
          ? pt.value < 0
            ? 'text-loss'
            : ''
          : ptNet > 0
          ? 'text-profit'
          : ptNet < 0
          ? 'text-loss'
          : ''
      }">${escapeHtml(formattedVal)}</div>
    `;
    tipEl.style.left = `${pt.xPct}%`;
    tipEl.classList.remove('align-left', 'align-right');
    if (pt.xPct < 22) tipEl.classList.add('align-left');
    else if (pt.xPct > 78) tipEl.classList.add('align-right');
    tipEl.classList.add('active');
  }

  function resetRestState() {
    cvEl.classList.remove('active');
    chEl.classList.remove('active');
    dotEl.classList.remove('active');
    tipEl.classList.remove('active');

    valEl.textContent = defaultMainVal;
    valEl.className = `ichart-big-val mono ${defaultMainCls}`;
    if (hasStartBal) {
      deltaEl.style.display = 'inline-flex';
      deltaEl.textContent = defaultDeltaText;
      deltaEl.className = `ichart-delta-pill mono ${defaultDeltaCls}`;
    } else {
      deltaEl.style.display = 'none';
    }
    metaEl.textContent = defaultMeta;
  }

  function scrubAtClientX(clientX) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const idx = Math.round(ratio * (coords.length - 1));
    showPoint(idx);
  }

  let isDragging = false;

  canvas.addEventListener('pointerdown', (e) => {
    isDragging = true;
    canvas.setPointerCapture?.(e.pointerId);
    scrubAtClientX(e.clientX);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (isDragging || e.pointerType === 'mouse') {
      scrubAtClientX(e.clientX);
    }
  });

  canvas.addEventListener('pointerup', () => {
    isDragging = false;
    resetRestState();
  });

  canvas.addEventListener('pointercancel', () => {
    isDragging = false;
    resetRestState();
  });

  canvas.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse' && !isDragging) {
      resetRestState();
    }
  });
}

export function mountInteractiveBarChart(container, { rows = [], currency = 'USD' }) {
  if (!container) return;

  if (!rows || !rows.length) {
    container.innerHTML = `
      <div class="empty-state" style="padding: 36px 16px;">
        <div class="empty-desc">No closed trades in this period.</div>
      </div>
    `;
    return;
  }

  const slice = rows.slice(-14);
  const maxAbs = Math.max(...slice.map((r) => Math.abs(r.netPnl)), 1);
  const latest = slice[slice.length - 1];

  container.innerHTML = `
    <div class="ibar-wrap">
      <div class="ibar-readout" data-role="bar-readout">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <strong class="mono" data-role="bar-period">${escapeHtml(latest.label)}</strong>
          ${latest.sub ? `<span class="date-badge-sub" data-role="bar-sub">${escapeHtml(latest.sub)}</span>` : `<span class="date-badge-sub" data-role="bar-sub" style="display:none;"></span>`}
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <span class="text-secondary mono" style="font-size:12px;" data-role="bar-stats">
            ${latest.trades} trades &middot; ${formatNumber(latest.winRate, 0)}% WR
          </span>
          <span class="mono ${latest.netPnl > 0 ? 'text-profit' : latest.netPnl < 0 ? 'text-loss' : ''}" style="font-weight:600;" data-role="bar-pnl">
            ${escapeHtml(formatCurrency(latest.netPnl, currency, true))}
          </span>
        </div>
      </div>

      <div class="bar-chart-scroll">
        <div class="bar-chart-stage">
          ${slice
            .map((r, idx) => {
              const pct = Math.max(8, Math.round((Math.abs(r.netPnl) / maxAbs) * 100));
              const isPos = r.netPnl >= 0;
              const valCls = r.netPnl > 0 ? 'text-profit' : r.netPnl < 0 ? 'text-loss' : 'text-muted';
              const isLast = idx === slice.length - 1;

              return `
                <button type="button" class="bar-col ${isLast ? 'active' : ''}" data-bar-idx="${idx}">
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
                </button>
              `;
            })
            .join('')}
        </div>
      </div>
    </div>
  `;

  const periodEl = container.querySelector('[data-role="bar-period"]');
  const subEl = container.querySelector('[data-role="bar-sub"]');
  const statsEl = container.querySelector('[data-role="bar-stats"]');
  const pnlEl = container.querySelector('[data-role="bar-pnl"]');
  const cols = container.querySelectorAll('[data-bar-idx]');

  function activateBar(idx) {
    const r = slice[idx];
    if (!r) return;

    cols.forEach((c) => c.classList.toggle('active', Number(c.dataset.barIdx) === idx));
    periodEl.textContent = r.label;
    if (r.sub) {
      subEl.style.display = 'inline-block';
      subEl.textContent = r.sub;
    } else {
      subEl.style.display = 'none';
    }
    statsEl.textContent = `${r.trades} trades · ${formatNumber(r.winRate, 0)}% WR`;
    pnlEl.textContent = formatCurrency(r.netPnl, currency, true);
    pnlEl.className = `mono ${r.netPnl > 0 ? 'text-profit' : r.netPnl < 0 ? 'text-loss' : ''}`;
  }

  cols.forEach((col) => {
    const idx = Number(col.dataset.barIdx);
    col.addEventListener('click', () => activateBar(idx));
    col.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse') activateBar(idx);
    });
  });
}