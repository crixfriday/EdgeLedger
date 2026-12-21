export function calculateTradeMetrics(trade) {
  const entries = Array.isArray(trade.entries) ? trade.entries : [];
  const exits = Array.isArray(trade.exits) ? trade.exits : [];
  const dir = trade.side === 'SHORT' ? -1 : 1;
  const leverage = Math.max(1, Number(trade.leverage) || 1);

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
      ? (avgExit - avgEntry) * totalExitQty * dir
      : 0;
  const netPnl = grossPnl - totalFees;

  const marginUsed = entryValue > 0 ? entryValue / leverage : 0;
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
      initialRisk = riskPerUnit * totalEntryQty;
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
    overExited
  };
}

export function calculateDashboardStats(trades, timeframe = 'ALL') {
  const now = Date.now();
  const startOfYear = new Date(new Date().getFullYear(), 0, 1).getTime();
  const dayMs = 86400000;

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
  let runningEquity = 0;

  const equityPoints = [{ label: 'Start', value: 0 }];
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
    netPnl,
    totalFees,
    totalTrades: enriched.length,
    realizedCount,
    openCount: enriched.length - realizedCount,
    winRate,
    profitFactor,
    avgR,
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

export function formatShortDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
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