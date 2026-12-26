export function calculateTradeMetrics(trade) {
  const isSimple = trade.entryMode === 'simple';
  const dir = trade.side === 'SHORT' ? -1 : 1;
  const leverage = Math.max(1, Number(trade.leverage) || 1);
  const multiplier = Math.max(0.0001, Number(trade.multiplier) || 1);

  let durationMs = null;
  if (trade.openedAt && trade.closedAt) {
    const startTs = new Date(trade.openedAt).getTime();
    const endTs = new Date(trade.closedAt).getTime();
    if (!Number.isNaN(startTs) && !Number.isNaN(endTs) && endTs >= startTs) {
      durationMs = endTs - startTs;
    }
  }

  if (isSimple) {
    const status = trade.simpleStatus === 'OPEN' ? 'OPEN' : 'CLOSED';
    const totalFees = Math.max(0, Number(trade.fees) || 0);
    const grossPnl = status === 'OPEN' ? 0 : Number(trade.manualPnl) || 0;
    const netPnl = status === 'OPEN' ? 0 : grossPnl - totalFees;
    const initialRisk = Number(trade.riskAmount) > 0 ? Number(trade.riskAmount) : null;
    const realizedR = status !== 'OPEN' && initialRisk ? netPnl / initialRisk : null;

    return {
      entryMode: 'simple',
      multiplier,
      totalEntryQty: 0,
      totalExitQty: 0,
      remainingQty: 0,
      avgEntry: 0,
      avgExit: 0,
      totalFees,
      grossPnl,
      netPnl,
      marginUsed: 0,
      roiPct: 0,
      initialRisk,
      plannedRR: null,
      realizedR,
      status,
      overExited: false,
      durationMs
    };
  }

  const entries = Array.isArray(trade.entries) ? trade.entries : [];
  const exits = Array.isArray(trade.exits) ? trade.exits : [];

  let totalEntryQty = 0;
  let entryValue = 0;
  let legFees = 0;

  for (const e of entries) {
    const qty = Math.max(0, Number(e.qty) || 0);
    const price = Math.max(0, Number(e.price) || 0);
    const fee = Math.max(0, Number(e.fee) || 0);
    totalEntryQty += qty;
    entryValue += qty * price;
    legFees += fee;
  }

  let totalExitQty = 0;
  let exitValue = 0;

  for (const x of exits) {
    const qty = Math.max(0, Number(x.qty) || 0);
    const price = Math.max(0, Number(x.price) || 0);
    const fee = Math.max(0, Number(x.fee) || 0);
    totalExitQty += qty;
    exitValue += qty * price;
    legFees += fee;
  }

  const avgEntry = totalEntryQty > 0 ? entryValue / totalEntryQty : 0;
  const avgExit = totalExitQty > 0 ? exitValue / totalExitQty : 0;
  const overExited = totalEntryQty > 0 && totalExitQty > totalEntryQty + 1e-8;
  const remainingQty = Math.max(0, totalEntryQty - totalExitQty);

  const extraFees = Math.max(0, Number(trade.fees) || 0);
  const totalFees = legFees + extraFees;

  const grossPnl =
    totalEntryQty > 0 && totalExitQty > 0
      ? (avgExit - avgEntry) * totalExitQty * multiplier * dir
      : 0;
  const netPnl = grossPnl - totalFees;

  const notional = entryValue * multiplier;
  const marginUsed = notional > 0 ? notional / leverage : 0;
  const roiPct = marginUsed > 0 ? (netPnl / marginUsed) * 100 : 0;

  let status = 'OPEN';
  if (totalEntryQty > 0 && totalExitQty >= totalEntryQty - 1e-8) {
    status = 'CLOSED';
  } else if (totalExitQty > 0) {
    status = 'PARTIAL';
  }

  const sl = Number(trade.stopLoss) || 0;
  const tp = Number(trade.takeProfit) || 0;

  let initialRisk = null;
  let plannedRR = null;
  let realizedR = null;

  if (sl > 0 && avgEntry > 0 && totalEntryQty > 0) {
    const riskPerUnit = dir === 1 ? avgEntry - sl : sl - avgEntry;
    if (riskPerUnit > 0) {
      initialRisk = riskPerUnit * totalEntryQty * multiplier;
      if (tp > 0) {
        const rewardPerUnit = dir === 1 ? tp - avgEntry : avgEntry - tp;
        if (rewardPerUnit > 0) {
          plannedRR = rewardPerUnit / riskPerUnit;
        }
      }
      if (status !== 'OPEN') {
        realizedR = netPnl / initialRisk;
      }
    }
  }

  return {
    entryMode: 'detailed',
    multiplier,
    totalEntryQty,
    totalExitQty,
    remainingQty,
    avgEntry,
    avgExit,
    totalFees,
    grossPnl,
    netPnl,
    marginUsed,
    roiPct,
    initialRisk,
    plannedRR,
    realizedR,
    status,
    overExited,
    durationMs
  };
}

export function calculateDashboardStats(trades, timeframe = 'ALL', startingBalance = 0) {
  const now = Date.now();
  const startOfYear = new Date(new Date().getFullYear(), 0, 1).getTime();
  const dayMs = 86400000;
  const startBal = Math.max(0, Number(startingBalance) || 0);

  const inRange = trades.filter((t) => {
    if (timeframe === 'ALL') return true;
    const ts = new Date(t.openedAt || t.createdAt || now).getTime();
    if (Number.isNaN(ts)) return true;
    if (timeframe === '30D') return now - ts <= 30 * dayMs;
    if (timeframe === '90D') return now - ts <= 90 * dayMs;
    if (timeframe === 'YTD') return ts >= startOfYear;
    return true;
  });

  const enriched = inRange.map((t) => ({
    ...t,
    metrics: calculateTradeMetrics(t)
  }));

  const sortedAsc = [...enriched].sort(
    (a, b) => new Date(a.openedAt || 0) - new Date(b.openedAt || 0)
  );

  let netPnl = 0;
  let totalFees = 0;
  let wins = 0;
  let realizedCount = 0;
  let grossWins = 0;
  let grossLosses = 0;
  let rSum = 0;
  let rCount = 0;
  let runningEquity = startBal;

  const equityPoints = [{ label: 'Start', value: startBal }];
  const marketMap = new Map();

  for (const t of sortedAsc) {
    const m = t.metrics;
    totalFees += m.totalFees;

    const market = t.market || 'Other';
    const current = marketMap.get(market) || { market, count: 0, netPnl: 0 };
    current.count += 1;

    if (m.status !== 'OPEN') {
      realizedCount += 1;
      netPnl += m.netPnl;
      current.netPnl += m.netPnl;
      runningEquity += m.netPnl;
      equityPoints.push({
        label: formatShortDate(t.openedAt),
        value: runningEquity,
        symbol: t.symbol
      });

      if (m.netPnl > 0) {
        wins += 1;
        grossWins += m.netPnl;
      } else if (m.netPnl < 0) {
        grossLosses += Math.abs(m.netPnl);
      }

      if (m.realizedR !== null) {
        rSum += m.realizedR;
        rCount += 1;
      }
    }

    marketMap.set(market, current);
  }

  const winRate = realizedCount > 0 ? (wins / realizedCount) * 100 : 0;
  const profitFactor =
    grossLosses > 0 ? grossWins / grossLosses : grossWins > 0 ? Infinity : 0;
  const avgR = rCount > 0 ? rSum / rCount : null;
  const returnPct = startBal > 0 ? (netPnl / startBal) * 100 : null;

  const totalCount = enriched.length || 1;
  const marketBreakdown = Array.from(marketMap.values())
    .map((item) => ({
      ...item,
      sharePct: (item.count / totalCount) * 100
    }))
    .sort((a, b) => b.count - a.count);

  const recentTrades = [...enriched]
    .sort((a, b) => new Date(b.openedAt || 0) - new Date(a.openedAt || 0))
    .slice(0, 6);

  return {
    startingBalance: startBal,
    currentBalance: startBal + netPnl,
    returnPct,
    netPnl,
    totalFees,
    totalTrades: enriched.length,
    realizedCount,
    openCount: enriched.length - realizedCount,
    winRate,
    profitFactor,
    avgR,
    hasRiskData: rCount > 0,
    equityPoints,
    marketBreakdown,
    recentTrades
  };
}

export function formatCurrency(value, currency = 'USD', signed = false) {
  const num = Number(value) || 0;
  const abs = Math.abs(num);
  let formatted;

  try {
    formatted = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    }).format(abs);
  } catch {
    formatted = `$${abs.toFixed(2)}`;
  }

  if (num < 0) return `-${formatted}`;
  if (signed && num > 0) return `+${formatted}`;
  return formatted;
}

export function formatNumber(value, decimals = 2) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals
  });
}

export function formatDuration(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return '—';
  const totalMins = Math.round(ms / 60000);
  if (totalMins < 1) return '<1m';
  if (totalMins < 60) return `${totalMins}m`;
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hours < 24) return mins ? `${hours}h ${mins}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours ? `${days}d ${remHours}h` : `${days}d`;
}

export function formatShortDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function formatReportDate(isoDateKey, style = 'compact') {
  if (!isoDateKey) return { main: '—', sub: '', axis: '—' };
  const parts = String(isoDateKey).split('-').map(Number);
  if (parts.length < 3) return { main: isoDateKey, sub: '', axis: isoDateKey };

  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  if (Number.isNaN(d.getTime())) return { main: isoDateKey, sub: '', axis: isoDateKey };

  const day = d.getDate();
  const mon = d.toLocaleDateString('en-US', { month: 'short' });
  const weekday = d.toLocaleDateString('en-US', { weekday: 'short' });
  const year = d.getFullYear();

  if (style === 'iso') {
    return {
      main: isoDateKey,
      sub: weekday,
      axis: `${String(parts[1]).padStart(2, '0')}/${String(day).padStart(2, '0')}`
    };
  }
  if (style === 'short') {
    return { main: `${mon} ${day}`, sub: `${weekday}, ${year}`, axis: `${mon} ${day}` };
  }
  return { main: `${day} ${mon}`, sub: weekday, axis: `${day} ${mon}` };
}

export function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

export function escapeHtml(str = '') {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function calculateStrategyStats(strategy, trades) {
  const linked = trades.filter((t) => t.strategyId === strategy.id);
  let realizedCount = 0;
  let openCount = 0;
  let wins = 0;
  let losses = 0;
  let netPnl = 0;
  let grossWins = 0;
  let grossLosses = 0;
  let rSum = 0;
  let rCount = 0;
  let bestTrade = null;
  let worstTrade = null;
  let compSum = 0;
  let compCount = 0;

  for (const t of linked) {
    const m = calculateTradeMetrics(t);

    if (typeof t.compliancePct === 'number' && Number.isFinite(t.compliancePct)) {
      compSum += t.compliancePct;
      compCount += 1;
    }

    if (m.status === 'OPEN') {
      openCount += 1;
      continue;
    }

    realizedCount += 1;
    netPnl += m.netPnl;

    if (bestTrade === null || m.netPnl > bestTrade) bestTrade = m.netPnl;
    if (worstTrade === null || m.netPnl < worstTrade) worstTrade = m.netPnl;

    if (m.netPnl > 0) {
      wins += 1;
      grossWins += m.netPnl;
    } else if (m.netPnl < 0) {
      losses += 1;
      grossLosses += Math.abs(m.netPnl);
    }

    if (m.realizedR !== null) {
      rSum += m.realizedR;
      rCount += 1;
    }
  }

  const winRate = realizedCount > 0 ? (wins / realizedCount) * 100 : 0;
  const profitFactor =
    grossLosses > 0 ? grossWins / grossLosses : grossWins > 0 ? Infinity : 0;
  const avgR = rCount > 0 ? rSum / rCount : null;
  const avgCompliance = compCount > 0 ? compSum / compCount : null;

  return {
    tradeCount: linked.length,
    realizedCount,
    openCount,
    wins,
    losses,
    winRate,
    netPnl,
    profitFactor,
    avgR,
    bestTrade,
    worstTrade,
    avgCompliance,
    linkedTrades: linked
  };
}

function getTradingSession(dateObj) {
  const h = dateObj.getUTCHours();
  if (h >= 0 && h < 8) return { key: 'Asian', sub: '00:00–08:00 UTC' };
  if (h >= 8 && h < 13) return { key: 'London', sub: '08:00–13:00 UTC' };
  if (h >= 13 && h < 21) return { key: 'New York', sub: '13:00–21:00 UTC' };
  return { key: 'After-Hours', sub: '21:00–00:00 UTC' };
}

function getLocalDateKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getWeekInfo(d) {
  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = start.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  start.setDate(start.getDate() + diff);

  const end = new Date(start);
  end.setDate(start.getDate() + 6);

  const sMon = start.toLocaleDateString('en-US', { month: 'short' });
  const eMon = end.toLocaleDateString('en-US', { month: 'short' });
  const rangeLabel =
    sMon === eMon
      ? `${start.getDate()}–${end.getDate()} ${sMon}`
      : `${start.getDate()} ${sMon} – ${end.getDate()} ${eMon}`;

  return {
    key: getLocalDateKey(start),
    label: rangeLabel,
    axis: `${start.getDate()} ${sMon}`,
    sub: `${start.getFullYear()}`
  };
}

function getMonthInfo(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const monShort = d.toLocaleDateString('en-US', { month: 'short' });
  const monLong = d.toLocaleDateString('en-US', { month: 'long' });
  return {
    key: `${y}-${m}`,
    label: `${monLong} ${y}`,
    axis: `${monShort} '${String(y).slice(-2)}`,
    sub: `${y}-${m}`
  };
}

const WEEKDAY_ORDER = [
  { key: '1', label: 'Monday', short: 'Mon' },
  { key: '2', label: 'Tuesday', short: 'Tue' },
  { key: '3', label: 'Wednesday', short: 'Wed' },
  { key: '4', label: 'Thursday', short: 'Thu' },
  { key: '5', label: 'Friday', short: 'Fri' },
  { key: '6', label: 'Saturday', short: 'Sat' },
  { key: '7', label: 'Sunday', short: 'Sun' }
];

function finalizeGroupMap(map, sortMode = 'pnl') {
  const arr = Array.from(map.values()).map((g) => {
    const winRate = g.trades > 0 ? (g.wins / g.trades) * 100 : 0;
    const profitFactor =
      g.grossLosses > 0 ? g.grossWins / g.grossLosses : g.grossWins > 0 ? Infinity : 0;
    const avgR = g.rCount > 0 ? g.rSum / g.rCount : null;
    return {
      ...g,
      winRate,
      profitFactor,
      avgR
    };
  });

  if (sortMode === 'key') {
    arr.sort((a, b) => a.key.localeCompare(b.key));
  } else {
    arr.sort((a, b) => b.netPnl - a.netPnl);
  }
  return arr;
}

export function calculateAnalytics(trades, strategies = [], filters = {}) {
  const {
    timeframe = 'ALL',
    market = 'ALL',
    strategyId = 'ALL',
    dateStyle = 'compact',
    startingBalance = 0
  } = filters;

  const now = Date.now();
  const startOfYear = new Date(new Date().getFullYear(), 0, 1).getTime();
  const dayMs = 86400000;
  const startBal = Math.max(0, Number(startingBalance) || 0);

  const stratMap = new Map(strategies.map((s) => [s.id, s]));

  const filtered = trades.filter((t) => {
    if (market !== 'ALL' && t.market !== market) return false;
    if (strategyId === 'NONE' && t.strategyId) return false;
    if (strategyId !== 'ALL' && strategyId !== 'NONE' && t.strategyId !== strategyId) {
      return false;
    }
    if (timeframe !== 'ALL') {
      const ts = new Date(t.openedAt || t.createdAt || now).getTime();
      if (!Number.isNaN(ts)) {
        if (timeframe === '30D' && now - ts > 30 * dayMs) return false;
        if (timeframe === '90D' && now - ts > 90 * dayMs) return false;
        if (timeframe === 'YTD' && ts < startOfYear) return false;
      }
    }
    return true;
  });

  const enriched = filtered
    .map((t) => ({ ...t, metrics: calculateTradeMetrics(t) }))
    .sort((a, b) => new Date(a.openedAt || 0) - new Date(b.openedAt || 0));

  let totalNetPnl = 0;
  let totalFees = 0;
  let realizedCount = 0;
  let openCount = 0;
  let wins = 0;
  let losses = 0;
  let breakevens = 0;
  let grossWins = 0;
  let grossLosses = 0;
  let rSum = 0;
  let rCount = 0;

  let holdSum = 0;
  let holdCount = 0;
  let winHoldSum = 0;
  let winHoldCount = 0;
  let lossHoldSum = 0;
  let lossHoldCount = 0;

  let runningEquity = startBal;
  let peakEquity = startBal;
  let maxDrawdown = 0;
  let maxDrawdownPct = null;

  let curWinStreak = 0;
  let maxWinStreak = 0;
  let curLossStreak = 0;
  let maxLossStreak = 0;

  const equityPoints = [{ label: 'Start', value: startBal }];
  const drawdownPoints = [{ label: 'Start', value: 0 }];

  const dailyMap = new Map();
  const weeklyMap = new Map();
  const monthlyMap = new Map();
  const byStrategyMap = new Map();
  const byAssetMap = new Map();
  const bySessionMap = new Map();
  const byDayMap = new Map();
  const bySideMap = new Map();

  function addToBucket(map, key, label, m, extra = {}) {
    if (!map.has(key)) {
      map.set(key, {
        key,
        label,
        axis: extra.axis || label,
        sub: extra.sub || '',
        color: extra.color || '',
        trades: 0,
        wins: 0,
        losses: 0,
        netPnl: 0,
        grossWins: 0,
        grossLosses: 0,
        rSum: 0,
        rCount: 0
      });
    }
    const b = map.get(key);
    b.trades += 1;
    b.netPnl += m.netPnl;
    if (m.netPnl > 0) {
      b.wins += 1;
      b.grossWins += m.netPnl;
    } else if (m.netPnl < 0) {
      b.losses += 1;
      b.grossLosses += Math.abs(m.netPnl);
    }
    if (m.realizedR !== null) {
      b.rSum += m.realizedR;
      b.rCount += 1;
    }
  }

  for (const t of enriched) {
    const m = t.metrics;
    totalFees += m.totalFees;

    if (m.status === 'OPEN') {
      openCount += 1;
      continue;
    }

    realizedCount += 1;
    totalNetPnl += m.netPnl;

    if (m.durationMs !== null) {
      holdSum += m.durationMs;
      holdCount += 1;
      if (m.netPnl > 0) {
        winHoldSum += m.durationMs;
        winHoldCount += 1;
      } else if (m.netPnl < 0) {
        lossHoldSum += m.durationMs;
        lossHoldCount += 1;
      }
    }

    if (m.netPnl > 0) {
      wins += 1;
      grossWins += m.netPnl;
      curWinStreak += 1;
      curLossStreak = 0;
      if (curWinStreak > maxWinStreak) maxWinStreak = curWinStreak;
    } else if (m.netPnl < 0) {
      losses += 1;
      grossLosses += Math.abs(m.netPnl);
      curLossStreak += 1;
      curWinStreak = 0;
      if (curLossStreak > maxLossStreak) maxLossStreak = curLossStreak;
    } else {
      breakevens += 1;
      curWinStreak = 0;
      curLossStreak = 0;
    }

    if (m.realizedR !== null) {
      rSum += m.realizedR;
      rCount += 1;
    }

    runningEquity += m.netPnl;
    if (runningEquity > peakEquity) peakEquity = runningEquity;
    const dd = runningEquity - peakEquity;
    if (Math.abs(dd) > maxDrawdown) {
      maxDrawdown = Math.abs(dd);
    }
    if (peakEquity > 0 && dd < 0) {
      const ddPct = (Math.abs(dd) / peakEquity) * 100;
      if (maxDrawdownPct === null || ddPct > maxDrawdownPct) {
        maxDrawdownPct = ddPct;
      }
    }

    const labelDate = formatShortDate(t.openedAt);
    equityPoints.push({ label: labelDate, value: runningEquity, symbol: t.symbol });
    drawdownPoints.push({ label: labelDate, value: dd, symbol: t.symbol });

    const d = new Date(t.openedAt || Date.now());
    if (!Number.isNaN(d.getTime())) {
      const dKey = getLocalDateKey(d);
      const fd = formatReportDate(dKey, dateStyle);
      addToBucket(dailyMap, dKey, fd.main, m, { sub: fd.sub, axis: fd.axis });

      const wk = getWeekInfo(d);
      addToBucket(weeklyMap, wk.key, wk.label, m, { sub: wk.sub, axis: wk.axis });

      const mo = getMonthInfo(d);
      addToBucket(monthlyMap, mo.key, mo.label, m, { sub: mo.sub, axis: mo.axis });

      const sess = getTradingSession(d);
      addToBucket(bySessionMap, sess.key, sess.key, m, { sub: sess.sub });

      const dowIdx = d.getDay() === 0 ? 6 : d.getDay() - 1;
      const wd = WEEKDAY_ORDER[dowIdx];
      addToBucket(byDayMap, wd.key, wd.label, m, { sub: wd.short });
    }

    const strat = t.strategyId ? stratMap.get(t.strategyId) : null;
    const sKey = strat ? strat.id : t.strategyName || '__none__';
    const sLabel = strat ? strat.name : t.strategyName || 'No Strategy';
    addToBucket(byStrategyMap, sKey, sLabel, m, {
      color: strat?.color || '#71717a',
      sub: strat?.status || ''
    });

    const aKey = (t.symbol || 'UNKNOWN').toUpperCase();
    addToBucket(byAssetMap, aKey, aKey, m, { sub: t.market || 'Other' });

    const sideKey = t.side === 'SHORT' ? 'SHORT' : 'LONG';
    addToBucket(bySideMap, sideKey, sideKey === 'LONG' ? 'Long Positions' : 'Short Positions', m, {
      color: sideKey === 'LONG' ? '#10b981' : '#ef4444',
      sub: sideKey
    });
  }

  const winRate = realizedCount > 0 ? (wins / realizedCount) * 100 : 0;
  const profitFactor =
    grossLosses > 0 ? grossWins / grossLosses : grossWins > 0 ? Infinity : 0;
  const avgWin = wins > 0 ? grossWins / wins : 0;
  const avgLoss = losses > 0 ? grossLosses / losses : 0;
  const payoffRatio = avgLoss > 0 ? avgWin / avgLoss : avgWin > 0 ? Infinity : 0;
  const avgR = rCount > 0 ? rSum / rCount : null;
  const expectancy =
    realizedCount > 0
      ? (winRate / 100) * avgWin - ((100 - winRate) / 100) * avgLoss
      : 0;
  const returnPct = startBal > 0 ? (totalNetPnl / startBal) * 100 : null;

  return {
    startingBalance: startBal,
    currentBalance: startBal + totalNetPnl,
    returnPct,
    totalTrades: enriched.length,
    realizedCount,
    openCount,
    wins,
    losses,
    breakevens,
    totalNetPnl,
    totalFees,
    winRate,
    profitFactor,
    avgWin,
    avgLoss,
    payoffRatio,
    avgR,
    hasRiskData: rCount > 0,
    expectancy,
    maxDrawdown,
    maxDrawdownPct,
    maxWinStreak,
    maxLossStreak,
    avgHoldMs: holdCount > 0 ? holdSum / holdCount : null,
    avgWinHoldMs: winHoldCount > 0 ? winHoldSum / winHoldCount : null,
    avgLossHoldMs: lossHoldCount > 0 ? lossHoldSum / lossHoldCount : null,
    equityPoints,
    drawdownPoints,
    reports: {
      daily: finalizeGroupMap(dailyMap, 'key'),
      weekly: finalizeGroupMap(weeklyMap, 'key'),
      monthly: finalizeGroupMap(monthlyMap, 'key')
    },
    breakdowns: {
      strategy: finalizeGroupMap(byStrategyMap, 'pnl'),
      asset: finalizeGroupMap(byAssetMap, 'pnl'),
      session: finalizeGroupMap(bySessionMap, 'pnl'),
      day: finalizeGroupMap(byDayMap, 'key'),
      side: finalizeGroupMap(bySideMap, 'pnl')
    }
  };
}