const $ = (id) => document.getElementById(id);
let state = null;
let health = null;
let deferredInstall = null;
let pollTimer = null;

const money = (n) => Number.isFinite(Number(n)) ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(Number(n)) : "—";
const moneyIdr = (n) => Number.isFinite(Number(n)) ? new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(Number(n)) : "—";
const priceFmt = (n) => Number.isFinite(Number(n)) ? new Intl.NumberFormat("en-US", { maximumFractionDigits: Number(n) < 10 ? 6 : 2 }).format(Number(n)) : "—";
const pct = (n) => Number.isFinite(Number(n)) ? `${Number(n).toFixed(2)}%` : "—";
const timeWita = (v) => v ? new Date(v).toLocaleString("id-ID", { timeZone: "Asia/Makassar", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

const humanReason = (value) => {
  const key = String(value || "—");
  const labels = {
    NO_QUALIFIED_SETUP_THIS_SCAN_BATCH: "NO QUALIFIED SETUP",
    WAIT_NEXT_CLOSED_CANDLE: "WAIT NEXT CANDLE",
    POSITION_MONITORING: "POSITION MONITORING",
    MULTI_TIMEFRAME_EXIT: "MULTI-TIMEFRAME EXIT",
    LOSS_STREAK_BREAKER: "ENTRY BLOCKED • LOSS STREAK",
    LOSS_STREAK_RECOVERY_COOLDOWN: "RECOVERY COOLDOWN",
    LOSS_STREAK_RECOVERY_GATE: "RECOVERY GATE • WAIT STRONG BULLISH",
    LOSS_STREAK_PROBATION_READY: "PROBATION READY",
    REGIME_FILTER_SIDEWAYS: "WAIT • SIDEWAYS FILTER",
    REGIME_FILTER_BEARISH: "WAIT • BEARISH FILTER",
    EXECUTION_COST_TOO_HIGH: "WAIT • COST TOO HIGH",
    EXECUTION_COST_EXCEEDS_EDGE_BUDGET: "WAIT • COST > EDGE",
    BEST_OF_5_REGIME_AI_CONFIRMED: "REGIME SIGNAL CONFIRMED",
    REGIME_SIGNAL_CONFIRMED: "REGIME SIGNAL CONFIRMED",
    V2_NO_QUALIFIED_SETUP: "WAIT • NO V2 SETUP",
    V2_WAIT_NEXT_CLOSED_CANDLE: "WAIT • NEXT CANDLE",
    V2_BULLISH_ONLY: "WAIT • BULLISH ONLY",
    V2_CONFIDENCE_TOO_LOW: "WAIT • CONFIDENCE < 80",
    V2_QUALITY_TOO_LOW: "WAIT • QUALITY < 80",
    V2_COST_GUARD_BLOCK: "WAIT • COST GUARD",
    V2_BASE_ENTRY_NOT_ELIGIBLE: "WAIT • BASE GATE",
    V2_BULLISH_COST_AWARE_ENTRY: "V2 SHADOW BUY",
    V2_POSITION_MONITORING: "V2 POSITION MONITORING",
    V2_STOP_LOSS: "V2 STOP LOSS",
    V2_TRAILING_STOP: "V2 TRAILING STOP",
    V2_TAKE_PROFIT: "V2 TAKE PROFIT",
    V2_BEARISH_REGIME_EXIT: "V2 BEARISH EXIT",
    V2_HIGH_CONFIDENCE_EXIT: "V2 SIGNAL EXIT",
  };
  return labels[key] || key.replaceAll("_", " ");
};

function token() { return localStorage.getItem("kaiTradAdminToken") || ""; }
function authHeaders() { return token() ? { Authorization: `Bearer ${token()}` } : {}; }

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: { "content-type": "application/json", ...authHeaders(), ...(options.headers || {}) },
  });
  if (res.status === 401) {
    $("authBox").classList.remove("hidden");
    throw new Error("ADMIN_TOKEN diperlukan");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  $("authBox").classList.add("hidden");
  return data;
}

function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.remove("hidden");
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.add("hidden"), 2200);
}

function setSigned(el, value, formatted = null) {
  el.textContent = formatted ?? value;
  el.classList.remove("positive", "negative");
  if (Number(value) > 0) el.classList.add("positive");
  if (Number(value) < 0) el.classList.add("negative");
}

function renderChart(points = []) {
  const canvas = $("priceChart");
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.round(rect.width * dpr));
  canvas.height = Math.max(1, Math.round(rect.height * dpr));
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, rect.width, rect.height);

  const candles = points.map((x, i, arr) => {
    if (x && ["o", "h", "l", "c"].every((k) => Number.isFinite(Number(x[k])))) {
      return { t: x.t, o: Number(x.o), h: Number(x.h), l: Number(x.l), c: Number(x.c) };
    }
    if (x && Number.isFinite(Number(x.p))) {
      const prev = i > 0 && Number.isFinite(Number(arr[i - 1]?.p)) ? Number(arr[i - 1].p) : Number(x.p);
      return { t: x.t, o: prev, h: Math.max(prev, Number(x.p)), l: Math.min(prev, Number(x.p)), c: Number(x.p) };
    }
    return null;
  }).filter(Boolean);

  if (candles.length < 2) {
    ctx.fillStyle = "rgba(190,190,190,.75)";
    ctx.font = "12px system-ui";
    ctx.fillText("Menunggu data market…", 12, rect.height / 2);
    return;
  }

  const highs = candles.map((x) => x.h);
  const lows = candles.map((x) => x.l);
  const min = Math.min(...lows);
  const max = Math.max(...highs);
  const span = Math.max(max - min, max * 0.001);
  const pad = 10;
  const plotW = rect.width - pad * 2;
  const plotH = rect.height - pad * 2;
  const slot = plotW / candles.length;
  const bodyW = Math.max(3, Math.min(10, slot * 0.58));
  const y = (p) => rect.height - pad - ((p - min) / span) * plotH;

  ctx.strokeStyle = "rgba(255,255,255,.06)";
  ctx.lineWidth = 1;
  for (let i = 1; i <= 3; i++) {
    const gy = pad + (plotH / 4) * i;
    ctx.beginPath();
    ctx.moveTo(pad, gy);
    ctx.lineTo(rect.width - pad, gy);
    ctx.stroke();
  }

  candles.forEach((c, i) => {
    const cx = pad + slot * i + slot / 2;
    const yo = y(c.o), yh = y(c.h), yl = y(c.l), yc = y(c.c);
    const up = c.c >= c.o;
    const wickColor = up ? "rgba(112,255,183,.95)" : "rgba(255,107,126,.95)";
    const bodyColor = up ? "#70ffb7" : "#ff6b7e";
    ctx.strokeStyle = wickColor;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(cx, yh);
    ctx.lineTo(cx, yl);
    ctx.stroke();

    const top = Math.min(yo, yc);
    const bottom = Math.max(yo, yc);
    const height = Math.max(1.5, bottom - top);
    ctx.fillStyle = bodyColor;
    ctx.fillRect(cx - bodyW / 2, top, bodyW, height);
    ctx.strokeStyle = bodyColor;
    ctx.strokeRect(cx - bodyW / 2, top, bodyW, height);
  });
}

function renderTrades(trades = []) {
  $("tradeCount").textContent = `${trades.length} records`;
  const list = $("tradeList");
  if (!trades.length) {
    list.innerHTML = '<div class="empty">Belum ada transaksi.</div>';
    return;
  }
  list.innerHTML = trades.slice(0, 12).map((t) => `
    <div class="trade-row">
      <div class="side ${t.side === "BUY" ? "positive" : "negative"}">${t.side}<small>${t.mode.toUpperCase()}</small></div>
      <div>${t.symbol}<small>${timeWita(t.at)}</small></div>
      <div>${priceFmt(t.price)}<small>Price</small></div>
      <div>${money(t.notional)}<small>Notional</small></div>
      <div class="${Number(t.pnl) > 0 ? "positive" : Number(t.pnl) < 0 ? "negative" : ""}">${t.pnl == null ? "—" : money(t.pnl)}<small>${t.reason || "Execution"}</small></div>
    </div>`).join("");
}

function renderScanner(scanner = {}) {
  const list = $("scannerList");
  if (!list) return;
  const rows = Array.isArray(scanner.symbols) ? scanner.symbols : [];
  $("scannerStatus").textContent = rows.length ? `${rows.length} markets • best ${scanner.bestSymbol || "—"}` : "Waiting scan";
  if (!rows.length) {
    list.innerHTML = '<div class="empty scanner-empty">Menunggu multi-coin scan…</div>';
    return;
  }
  list.innerHTML = rows.map((x) => `
    <div class="scanner-row ${x.rank === 1 ? "top" : ""}">
      <div class="scanner-rank">#${x.rank}</div>
      <div><strong>${x.symbol}</strong><small>${priceFmt(x.price)}</small><small class="regime-mini ${(x.regime || "SIDEWAYS").toLowerCase()}">${x.regime || "SIDEWAYS"} • Q${x.tradeQuality ?? "—"}</small></div>
      <div><span>BUY</span><strong class="${x.buyConfidence >= 70 ? "positive" : ""}">${x.buyConfidence}%</strong></div>
      <div><span>SIGNAL</span><strong class="signal ${(x.action || "HOLD").toLowerCase()}">${x.action || "HOLD"}</strong></div>
    </div>`).join("");
}


function renderRegime(signal = null, safety = {}) {
  const regime = signal?.regime || null;
  const label = regime?.regime || "WAITING";
  const cls = label === "BULLISH" ? "regime-bullish" : label === "BEARISH" ? "regime-bearish" : label === "SIDEWAYS" ? "regime-sideways" : "";
  const recovery = safety?.recoveryGate || {};
  const recoveryBlocking = Boolean(recovery.active && !recovery.allowProbation);
  const effectiveOpen = Boolean(signal?.entryEligible && !recoveryBlocking);
  $("regimeLabel").textContent = label;
  $("regimeLabel").className = cls;
  $("regimeStrength").textContent = regime ? `${regime.trendStrength}%` : "—";
  $("qualityScore").textContent = signal ? `${signal.tradeQuality ?? "—"}%` : "—";
  $("entryGate").textContent = signal
    ? (recoveryBlocking ? "RECOVERY WAIT" : recovery.allowProbation ? "PROBATION" : effectiveOpen ? "OPEN" : "WAIT")
    : "—";
  $("entryGate").className = signal ? (effectiveOpen || recovery.allowProbation ? "gate-open" : "gate-closed") : "";
  $("regimeBadge").textContent = label;
  $("regimeBadge").className = `badge ${label === "BULLISH" ? "good" : label === "BEARISH" ? "live" : "muted"}`;
}

function renderDecisions(decisions = []) {
  $("decisionCount").textContent = `${decisions.length} decisions`;
  const list = $("decisionList");
  if (!decisions.length) {
    list.innerHTML = '<div class="empty">Menunggu keputusan pertama.</div>';
    return;
  }
  list.innerHTML = decisions.slice(0, 10).map((d) => `
    <div class="decision-row">
      <div><strong class="signal ${(d.action || "HOLD").toLowerCase()}">${d.action || "HOLD"}</strong><small>${timeWita(d.at)}</small></div>
      <div><strong>${d.symbol}</strong><small>${d.regime || "—"} • Q${d.tradeQuality ?? "—"}</small></div>
      <div class="decision-reason">${humanReason(d.reason)}<small>BUY ${d.buyConfidence ?? "—"}% • confidence ${d.confidence ?? "—"}%</small></div>
      <div><strong class="${d.entryEligible ? "positive" : "negative"}">${d.entryEligible ? "ELIGIBLE" : "WAIT"}</strong><small>Entry gate</small></div>
    </div>`).join("");
}


function renderFinance(s) {
  const rate = Number(s.financeDisplay?.usdIdrRate || s.config?.usdIdrRate || 0);
  $("equityIdr").textContent = rate ? moneyIdr(Number(s.account.equity || 0) * rate) : "—";
  $("dailyPnlIdr").textContent = rate ? moneyIdr(Number(s.account.dailyPnl || 0) * rate) : "—";
  $("realizedPnlIdr").textContent = rate ? moneyIdr(Number(s.account.realizedPnl || 0) * rate) : "—";

  const dg = s.financeDisplay?.dailyGoal || {};
  $("dailyGoalUsd").textContent = `$${Number(dg.minUsd || 0).toFixed(0)}–${Number(dg.maxUsd || 0).toFixed(0)}`;
  $("dailyGoalIdr").textContent = `${moneyIdr(dg.minIdr || 0)} – ${moneyIdr(dg.maxIdr || 0)}`;
  $("dailyGoalBar").style.width = `${Math.max(0, Math.min(100, Number(dg.progressPct || 0)))}%`;
  $("dailyGoalProgress").textContent = `${money(dg.todayUsd || 0)} hari ini • ${moneyIdr(dg.todayIdr || 0)} • goal tidak memaksa entry`;
  $("goalStatus").textContent = Number(dg.todayUsd || 0) >= Number(dg.minUsd || Infinity) ? "MIN GOAL HIT" : "TRACKING";
  $("goalStatus").className = `badge ${Number(dg.todayUsd || 0) >= Number(dg.minUsd || Infinity) ? "good" : "muted"}`;

  const pc = s.financeDisplay?.pcFund || {};
  $("pcFundSaved").textContent = moneyIdr(pc.savedIdr || 0);
  $("pcFundTarget").textContent = Number(pc.targetIdr || 0) > 0 ? `Target ${moneyIdr(pc.targetIdr)}` : "Target belum diatur";
  $("pcFundBar").style.width = `${Math.max(0, Math.min(100, Number(pc.progressPct || 0)))}%`;
  $("pcFundProgress").textContent = Number(pc.targetIdr || 0) > 0
    ? `${Number(pc.progressPct || 0).toFixed(1)}% • sisa ${moneyIdr(pc.remainingIdr || 0)} • potensi hari ini ${moneyIdr(pc.potentialTodayIdr || 0)}`
    : `Atur target di Settings • potensi hari ini ${moneyIdr(pc.potentialTodayIdr || 0)}`;
  $("pcFundStatus").textContent = Number(pc.targetIdr || 0) > 0 ? `${Number(pc.progressPct || 0).toFixed(0)}%` : "SET TARGET";
  $("pcFundStatus").className = `badge ${Number(pc.progressPct || 0) >= 100 ? "good" : "muted"}`;
}

function renderPerformance(s) {
  const p = s.performance || {};
  $("perfClosed").textContent = p.closedTrades ?? 0;
  $("perfWinRate").textContent = p.closedTrades ? `${Number(p.winRatePct || 0).toFixed(1)}%` : "—";
  $("perfFactor").textContent = p.profitFactor == null ? (p.closedTrades ? "∞" : "—") : Number(p.profitFactor).toFixed(2);
  setSigned($("perfExpectancy"), p.expectancyUsd || 0, p.closedTrades ? money(p.expectancyUsd || 0) : "—");
  $("perfAvg").textContent = p.closedTrades ? `${money(p.avgWinUsd || 0)} / ${money(p.avgLossUsd || 0)}` : "—";
  $("perfHold").textContent = p.avgHoldMinutes == null ? "—" : `${Number(p.avgHoldMinutes).toFixed(0)}m`;
  const statusKey = String(p.sampleStatus || "COLLECTING_DATA");
  const status = humanReason(statusKey);
  const edgeFailed = /NOT_PROVEN|NEGATIVE|FAIL/.test(statusKey);
  const edgeProven = /(^|_)EDGE_PROVEN($|_)|TEST_EDGE_PROVEN/.test(statusKey);
  $("sampleStatus").textContent = status;
  $("sampleStatus").className = `badge ${edgeFailed ? "live" : edgeProven ? "good" : "muted"}`;
}

function renderProfessionalDesk(s) {
  const d = s.professionalDesk || {};
  const p = d.portfolio?.performance || {};
  const a = d.portfolio?.account || {};
  const pos = d.portfolio?.position || null;
  const ctx = d.context || {};
  const news = d.newsContext || {};
  const rankings = d.selector?.rankings || [];
  const top = rankings.find((x) => x.eligible) || rankings[0] || null;
  const playbook = String(d.selector?.activePlaybook || "CASH").replaceAll("_", " ");

  $("deskStatus").textContent = p.status === "EDGE_PROVEN" ? "EDGE PROVEN" : p.status === "EDGE_NOT_PROVEN" ? "EDGE NOT PROVEN" : "PRO DESK ACTIVE";
  $("deskStatus").className = `badge ${p.status === "EDGE_PROVEN" ? "good" : p.status === "EDGE_NOT_PROVEN" ? "live" : "paper"}`;
  $("deskRiskMode").textContent = ctx.riskMode || "UNKNOWN";
  $("deskPlaybook").textContent = playbook;
  $("deskMarket").textContent = top?.symbol || pos?.symbol || "CASH";
  $("deskScore").textContent = top ? Number(top.score || 0).toFixed(1) : "—";
  $("deskPosition").textContent = pos ? `${pos.playbook.replaceAll("_", " ")} • ${pos.symbol} @ ${priceFmt(pos.entryPrice)}` : "FLAT / CASH";
  $("deskEquity").textContent = money(a.equity || a.startingBalance || 10000);
  $("deskClosed").textContent = Number(p.closedTrades || 0);
  $("deskEvidence").textContent = `${Number(p.evidenceClosedTrades || 0)} / ${Number(p.evidenceTargetClosedTrades || 100)}`;
  $("deskPf").textContent = p.profitFactor == null ? (p.closedTrades ? "∞" : "—") : Number(p.profitFactor).toFixed(2);
  setSigned($("deskExpectancy"), p.expectancyUsd || 0, p.closedTrades ? money(p.expectancyUsd || 0) : "—");
  $("deskBreadth").textContent = ctx.markets ? `${Number(ctx.breadthBullishPct || 0).toFixed(0)}% bullish • BTC ${ctx.btcRegime || "—"}` : "—";
  $("deskNewsRisk").textContent = `${news.riskLevel || "UNKNOWN"} • ${news.status || "NOT CHECKED"}`;
  $("deskRanking").textContent = rankings.length
    ? rankings.slice(0, 3).map((x) => `${x.playbook.replaceAll("_", " ")} ${x.symbol} ${Number(x.score || 0).toFixed(0)}${x.eligible ? " ✓" : ""}`).join(" • ")
    : "Menunggu cycle professional desk pertama.";
}

function renderStrategyV2(s) {
  const v2 = s.strategyV2 || {};
  const p = v2.performance || {};
  const account = v2.account || {};
  const gate = v2.evidenceGate || {};
  const decision = v2.lastDecision || {};
  const position = v2.position || null;

  $("v2Evidence").textContent = `${Number(p.evidenceClosedTrades || 0)} / ${Number(gate.verdict || p.evidenceTargetClosedTrades || 100)}`;
  $("v2Closed").textContent = Number(p.closedTrades || 0);
  $("v2WinRate").textContent = p.closedTrades ? `${Number(p.winRatePct || 0).toFixed(1)}%` : "—";
  $("v2Factor").textContent = p.profitFactor == null ? (p.closedTrades ? "∞" : "—") : Number(p.profitFactor).toFixed(2);
  setSigned($("v2Expectancy"), p.expectancyUsd || 0, p.closedTrades ? money(p.expectancyUsd || 0) : "—");
  setSigned($("v2Equity"), Number(account.equity || account.startingBalance || 0) - Number(account.startingBalance || 0), money(account.equity || account.startingBalance || 0));
  $("v2Position").textContent = position ? `${position.symbol} @ ${priceFmt(position.entryPrice)}` : "FLAT";
  $("v2LastDecision").textContent = decision.reason ? `${humanReason(decision.reason)} • ${decision.symbol || "—"} • ${timeWita(decision.at)}` : "Menunggu cycle V2 pertama.";

  const statusKey = String(p.sampleStatus || "V2_COLLECTING_DATA");
  $("v2Status").textContent = statusKey === "V2_EDGE_PROVEN"
    ? "V2 EDGE PROVEN"
    : statusKey === "V2_EDGE_NOT_PROVEN"
      ? "V2 EDGE NOT PROVEN"
      : "V2 COLLECTING";
  $("v2Status").className = `badge ${statusKey === "V2_EDGE_PROVEN" ? "good" : statusKey === "V2_EDGE_NOT_PROVEN" ? "live" : "paper"}`;
}

function renderBroker(s) {
  const b = s.broker || {};
  const check = b.lastCheck || {};
  const ready = Boolean(b.liveExecutionReady);
  $("brokerPrimary").textContent = String(b.primary || "tokocrypto").toUpperCase();
  const secondaryName = String(b.secondary || "indodax").toUpperCase();
  let secondaryStatus = "STANDBY";
  if (secondaryName === "TOKOCRYPTO") {
    const secondaryCheck = b.tokocryptoCheck || {};
    if (secondaryCheck.checkedAt) {
      secondaryStatus = secondaryCheck.reachable
        ? "ONLINE"
        : String(secondaryCheck.error || "").includes("403") ? "WAF BLOCKED" : "FAILED";
    }
  } else if (secondaryName === "INDODAX") {
    secondaryStatus = b.indodaxStatus || "STANDBY";
  }
  $("brokerSecondary").textContent = `${secondaryName} • ${secondaryStatus}`;
  $("brokerKeys").textContent = b.credentialsConfigured ? "CONFIGURED" : "NOT CONFIGURED";
  $("brokerKeys").className = b.credentialsConfigured ? "positive" : "";
  $("brokerLiveStage").textContent = ready ? "READY" : String(b.liveStage || "LOCKED").replaceAll("_", " ");
  $("brokerLiveStage").className = ready ? "positive" : "";
  if (check.checkedAt) {
    $("brokerReachable").textContent = check.reachable ? "ONLINE" : "FAILED";
    $("brokerReachable").className = check.reachable ? "positive" : "negative";
    $("brokerCheckMeta").textContent = check.reachable
      ? `${check.symbol || "—"} • ${check.latencyMs ?? "—"}ms • min ${check.minNotional ?? "—"} ${check.quoteAsset || ""} • ${timeWita(check.checkedAt)}`
      : `${check.error || "Public preflight gagal"} • ${timeWita(check.checkedAt)}`;
  } else {
    $("brokerReachable").textContent = "NOT CHECKED";
    $("brokerReachable").className = "";
    $("brokerCheckMeta").textContent = "Public preflight only • tidak mengirim order.";
  }
  $("brokerBadge").textContent = ready ? "LIVE READY" : (check.reachable ? "CONNECTOR READY" : "LIVE LOCKED");
  $("brokerBadge").className = `badge ${ready ? "good" : check.reachable ? "paper" : "muted"}`;
}

function renderSafety(s) {
  const safety = s.safety || {};
  const breaker = safety.breaker || {};
  const recovery = safety.recoveryGate || {};
  const dataBreaker = Boolean(breaker.active && breaker.reason === "API_ERROR_STREAK");
  const active = Boolean(safety.entryBlocked || breaker.active || safety.dailyLossBlocked);
  const maxLosses = Number(safety.maxConsecutiveLosses || recovery.threshold || 3);
  const activeLosses = Number(safety.activeLossStreak ?? safety.consecutiveLosses ?? 0);
  const closedLossRun = Number(safety.closedLossStreak ?? s.performance?.consecutiveLosses ?? activeLosses);

  if (dataBreaker) {
    $("safetyBadge").textContent = "MARKET DATA HALTED";
  } else if (s.marketData?.status === "RETRYING") {
    $("safetyBadge").textContent = "MARKET DATA RETRY";
  } else if (recovery.active) {
    if (recovery.phase === "COOLDOWN") $("safetyBadge").textContent = "RECOVERY COOLDOWN";
    else if (recovery.allowProbation) $("safetyBadge").textContent = "PROBATION READY";
    else $("safetyBadge").textContent = "RECOVERY GATE";
  } else {
    $("safetyBadge").textContent = active ? `ENTRY BLOCKED • ${activeLosses}/${maxLosses}` : "ENTRY ARMED";
  }
  $("safetyBadge").className = `badge ${active ? "live" : recovery.allowProbation ? "paper" : "good"}`;
  $("lossStreak").textContent = `${closedLossRun} • recovery @${maxLosses}`;
  $("apiErrors").textContent = `${safety.consecutiveErrors || 0} / ${safety.maxExecutionErrors || 3}`;

  const cooldownUntil = recovery.active ? recovery.cooldownUntil : safety.cooldownUntil;
  if (cooldownUntil && Date.parse(cooldownUntil) > Date.now()) {
    const mins = Math.max(1, Math.ceil((Date.parse(cooldownUntil) - Date.now()) / 60000));
    $("cooldownState").textContent = `${mins}m`;
    $("cooldownState").className = "negative";
  } else if (recovery.active && !recovery.allowProbation) {
    $("cooldownState").textContent = "WAIT BULLISH";
    $("cooldownState").className = "negative";
  } else if (recovery.allowProbation) {
    $("cooldownState").textContent = "PROBATION";
    $("cooldownState").className = "positive";
  } else {
    $("cooldownState").textContent = "CLEAR";
    $("cooldownState").className = "positive";
  }

  $("liveLock").textContent = s.capabilities?.liveExecutionReady ? "READY" : "LOCKED";
  $("liveLock").className = s.capabilities?.liveExecutionReady ? "positive" : "";
}

function fillSettings(s) {
  $("cfgSymbol").value = s.config.symbol;
  $("cfgInterval").value = s.config.interval;
  $("cfgFast").value = s.config.fastInterval;
  $("cfgRisk").value = (s.config.riskPerTrade * 100).toFixed(2);
  $("cfgPosition").value = (s.config.maxPositionPct * 100).toFixed(0);
  $("cfgLoss").value = (s.config.maxDailyLossPct * 100).toFixed(1);
  $("cfgConfidence").value = s.config.minSignalConfidence;
  $("cfgPaperCapital").value = Number(s.config.paperStartingBalanceUsd || s.account.startingBalance || 10000).toFixed(0);
  $("cfgUsdIdr").value = Number(s.config.usdIdrRate || 17850).toFixed(0);
  $("cfgGoalMin").value = Number(s.config.dailyGoalMinUsd || 3);
  $("cfgGoalMax").value = Number(s.config.dailyGoalMaxUsd || 5);
  $("cfgPcTarget").value = Number(s.config.pcFundTargetIdr || 0).toFixed(0);
  $("cfgPcSaved").value = Number(s.config.pcFundSavedIdr || 0).toFixed(0);
  $("cfgAi").checked = Boolean(s.config.aiValidation);
}

function render(s) {
  state = s;
  $("symbol").textContent = s.market?.symbol || s.position?.symbol || s.signal?.symbol || s.config.symbol;
  $("price").textContent = priceFmt(s.market?.price);
  $("modeBadge").textContent = s.mode.toUpperCase();
  $("modeBadge").className = `badge ${s.mode === "live" ? "live" : "paper"}`;

  const action = s.signal?.action || "HOLD";
  $("signalAction").textContent = action;
  $("signalAction").className = `signal ${action.toLowerCase()}`;
  $("confidence").textContent = s.signal ? `${s.signal.confidence}%` : "—";
  const entryBlocked = Boolean(s.safety?.entryBlocked || s.safety?.breaker?.active || s.safety?.dailyLossBlocked);
  const marketRetrying = s.marketData?.status === "RETRYING";
  $("engineState").textContent = s.engine.running ? (marketRetrying ? "RETRYING" : entryBlocked ? "SCANNING" : "RUNNING") : "STOPPED";
  $("engineState").className = s.engine.running && !entryBlocked && !marketRetrying ? "positive" : "";

  $("equity").textContent = money(s.account.equity);
  const totalReturn = s.account.startingBalance ? ((s.account.equity / s.account.startingBalance) - 1) * 100 : 0;
  setSigned($("equityDelta"), totalReturn, `${totalReturn >= 0 ? "+" : ""}${totalReturn.toFixed(2)}% total`);
  setSigned($("dailyPnl"), s.account.dailyPnl, money(s.account.dailyPnl));
  $("dailyLimit").textContent = `Limit ${(s.config.maxDailyLossPct * 100).toFixed(1)}%`;
  setSigned($("realizedPnl"), s.account.realizedPnl, money(s.account.realizedPnl));
  const closed = s.account.wins + s.account.losses;
  $("winRate").textContent = closed ? `Win rate ${((s.account.wins / closed) * 100).toFixed(0)}% • ${closed} closed` : "Win rate —";
  $("drawdown").textContent = pct(s.account.maxDrawdownPct);
  $("drawdown").className = s.account.maxDrawdownPct > 3 ? "negative" : "";

  $("startBtn").disabled = s.engine.running;
  $("stopBtn").disabled = !s.engine.running;
  $("runBtn").disabled = s.engine.running;
  $("resetBtn").classList.toggle("hidden", s.mode !== "paper");
  const friendlyEngineError = s.marketData?.status === "RETRYING"
    ? "Market data kena rate-limit sementara • retry otomatis • engine tetap hidup."
    : (s.engine.lastError || "");
  $("engineError").textContent = friendlyEngineError;
  $("engineError").classList.toggle("hidden", !friendlyEngineError);

  if (s.position) {
    $("positionEmpty").classList.add("hidden");
    $("positionData").classList.remove("hidden");
    $("positionBadge").textContent = "LONG";
    $("positionBadge").className = "badge good";
    $("posEntry").textContent = priceFmt(s.position.entryPrice);
    $("posQty").textContent = Number(s.position.qty).toPrecision(6);
    $("posStop").textContent = priceFmt(s.position.stopPrice);
    $("posTp").textContent = priceFmt(s.position.takeProfitPrice);
    $("posTrail").textContent = priceFmt(s.position.trailingStopPrice);
    setSigned($("posPnl"), s.account.unrealizedPnl, money(s.account.unrealizedPnl));
  } else {
    $("positionEmpty").classList.remove("hidden");
    $("positionData").classList.add("hidden");
    $("positionBadge").textContent = "FLAT";
    $("positionBadge").className = "badge muted";
  }

  const ind = s.signal?.indicators || {};
  $("rsi").textContent = ind.rsi ?? "—";
  $("atr").textContent = ind.atrPct == null ? "—" : `${ind.atrPct}%`;
  $("macd").textContent = ind.macdHistogram == null ? "—" : Number(ind.macdHistogram).toFixed(4);
  $("volume").textContent = ind.volumeRatio == null ? "—" : `${ind.volumeRatio}×`;
  $("buyScore").textContent = s.signal ? `${s.signal.buyConfidence}%` : "—";
  $("exitScore").textContent = s.signal ? `${s.signal.exitConfidence}%` : "—";
  $("signalReason").textContent = s.signal ? `${humanReason(s.signal.reason)}${s.signal.ai?.reason ? ` • AI: ${s.signal.ai.reason}` : ""}` : "Menunggu scan pertama.";
  $("aiBadge").textContent = s.config.aiValidation ? "AI ON" : "AI OFF";
  $("aiBadge").className = `badge ${s.config.aiValidation ? "good" : "muted"}`;

  renderChart(s.market?.chart || []);
  renderTrades(s.trades || []);
  renderScanner(s.scanner || {});
  renderRegime(s.signal || null, s.safety || {});
  renderDecisions(s.decisionLog || []);
  renderFinance(s);
  renderProfessionalDesk(s);
  renderPerformance(s);
  renderStrategyV2(s);
  renderSafety(s);
  renderBroker(s);
  fillSettings(s);
  renderNextRun();
}

function renderNextRun() {
  if (!state?.engine?.running || !state.engine.nextRunAt) {
    $("nextRun").textContent = state?.engine?.lastCycleAt ? `Last ${timeWita(state.engine.lastCycleAt)}` : "Idle";
    return;
  }
  const sec = Math.max(0, Math.ceil((Date.parse(state.engine.nextRunAt) - Date.now()) / 1000));
  $("nextRun").textContent = `Next scan ${sec}s`;
}

async function loadHealth() {
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    health = await res.json();
    $("healthBadge").className = "badge good";
    $("healthBadge").innerHTML = '<span class="dot"></span>ONLINE';
    if (health.adminConfigured && !token()) $("authBox").classList.remove("hidden");
  } catch {
    $("healthBadge").className = "badge muted";
    $("healthBadge").innerHTML = '<span class="dot"></span>OFFLINE';
  }
}

async function loadState(silent = false) {
  try {
    const s = await api("/api/state");
    render(s);
  } catch (e) {
    if (!silent && e.message !== "ADMIN_TOKEN diperlukan") toast(e.message);
  }
}

async function action(path, message) {
  const buttons = [$("startBtn"), $("stopBtn"), $("runBtn")];
  buttons.forEach((b) => b.disabled = true);
  try {
    const s = await api(path, { method: "POST", body: "{}" });
    render(s);
    toast(message);
  } catch (e) {
    toast(e.message);
    await loadState(true);
  }
}

$("startBtn").addEventListener("click", () => action("/api/start", "Robot dimulai"));
$("stopBtn").addEventListener("click", () => action("/api/stop", "Robot dihentikan"));
$("runBtn").addEventListener("click", () => action("/api/run", "Scan selesai"));
$("brokerCheckBtn").addEventListener("click", async () => {
  const btn = $("brokerCheckBtn");
  btn.disabled = true;
  try {
    const s = await api("/api/broker/check", { method: "POST", body: "{}" });
    render(s);
    toast("Indodax connector PASS");
  } catch (e) {
    toast(e.message);
    await loadState(true);
  } finally {
    btn.disabled = false;
  }
});
$("toggleSettings").addEventListener("click", () => $("settingsForm").classList.toggle("hidden"));

$("settingsForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const body = {
    symbol: $("cfgSymbol").value,
    interval: $("cfgInterval").value,
    fastInterval: $("cfgFast").value,
    riskPerTrade: Number($("cfgRisk").value) / 100,
    maxPositionPct: Number($("cfgPosition").value) / 100,
    maxDailyLossPct: Number($("cfgLoss").value) / 100,
    minSignalConfidence: Number($("cfgConfidence").value),
    paperStartingBalanceUsd: Number($("cfgPaperCapital").value),
    usdIdrRate: Number($("cfgUsdIdr").value),
    dailyGoalMinUsd: Number($("cfgGoalMin").value),
    dailyGoalMaxUsd: Number($("cfgGoalMax").value),
    pcFundTargetIdr: Number($("cfgPcTarget").value),
    pcFundSavedIdr: Number($("cfgPcSaved").value),
    aiValidation: $("cfgAi").checked,
  };
  try {
    const s = await api("/api/config", { method: "POST", body: JSON.stringify(body) });
    render(s);
    toast("Config tersimpan");
  } catch (err) { toast(err.message); }
});

$("resetBtn").addEventListener("click", async () => {
  if (!confirm("Reset semua paper balance, posisi, signal, dan trade log?")) return;
  try {
    const s = await api("/api/reset", { method: "POST", body: "{}" });
    render(s);
    toast("Paper account di-reset");
  } catch (e) { toast(e.message); }
});

$("unlockBtn").addEventListener("click", async () => {
  const value = $("adminToken").value.trim();
  if (!value) return;
  localStorage.setItem("kaiTradAdminToken", value);
  await loadState();
});

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstall = e;
  $("installBtn").classList.remove("hidden");
});
$("installBtn").addEventListener("click", async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  await deferredInstall.userChoice;
  deferredInstall = null;
  $("installBtn").classList.add("hidden");
});

window.addEventListener("resize", () => state && renderChart(state.market?.chart || []));
setInterval(renderNextRun, 1000);

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
await loadHealth();
await loadState(true);
pollTimer = setInterval(() => loadState(true), 15000);
