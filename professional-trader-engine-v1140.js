export const PROFESSIONAL_DESK_POLICY = "PRO_MULTI_PLAYBOOK_DESK_V1";
export const PROFESSIONAL_PLAYBOOKS = ["TREND_CONTINUATION","BREAKOUT_MOMENTUM","MEAN_REVERSION"];

const clamp=(n,min,max)=>Math.min(max,Math.max(min,Number(n)||0));
const round=(n,d=6)=>Number((Number(n)||0).toFixed(d));
const iso=(ms=Date.now())=>new Date(ms).toISOString();

function pctChange(a,b){
  const x=Number(a||0), y=Number(b||0);
  return x ? ((y-x)/x)*100 : 0;
}
function avg(xs=[]){return xs.length?xs.reduce((a,b)=>a+Number(b||0),0)/xs.length:0}
function returns(candles=[]){
  const out=[];
  for(let i=1;i<candles.length;i++){
    const p=Number(candles[i-1]?.close||0), c=Number(candles[i]?.close||0);
    if(p>0&&c>0) out.push((c-p)/p);
  }
  return out;
}
function correlation(a=[],b=[]){
  const n=Math.min(a.length,b.length,60);
  if(n<10)return null;
  const x=a.slice(-n),y=b.slice(-n),mx=avg(x),my=avg(y);
  let num=0,dx=0,dy=0;
  for(let i=0;i<n;i++){const xa=x[i]-mx,ya=y[i]-my;num+=xa*ya;dx+=xa*xa;dy+=ya*ya}
  const den=Math.sqrt(dx*dy);
  return den?round(num/den,3):null;
}
function recentHigh(candles=[],lookback=20){
  const rows=candles.slice(-(lookback+1),-1);
  return rows.length?Math.max(...rows.map(c=>Number(c.high||c.close||0))):0;
}
function recentLow(candles=[],lookback=20){
  const rows=candles.slice(-(lookback+1),-1);
  return rows.length?Math.min(...rows.map(c=>Number(c.low||c.close||0))):0;
}
function pushLimited(arr,item,max=300){arr.unshift(item);if(arr.length>max)arr.length=max}

export function professionalDeskConfig(env={}){
  return {
    startingBalance:Math.max(100,Number(env.PRO_DESK_STARTING_BALANCE||10000)),
    feeRate:clamp(Number(env.PAPER_FEE_RATE||0.001),0,0.01),
    riskPerTrade:clamp(Number(env.PRO_DESK_RISK_PER_TRADE||0.004),0.001,0.01),
    maxPositionPct:clamp(Number(env.PRO_DESK_MAX_POSITION_PCT||0.10),0.03,0.25),
    minScore:clamp(Number(env.PRO_DESK_MIN_SCORE||72),55,95),
    minQuality:clamp(Number(env.PRO_DESK_MIN_QUALITY||68),50,95),
    minConfidence:clamp(Number(env.PRO_DESK_MIN_CONFIDENCE||68),50,95),
    minStopPct:clamp(Number(env.PRO_DESK_MIN_STOP_PCT||0.012),0.005,0.05),
    maxStopPct:clamp(Number(env.PRO_DESK_MAX_STOP_PCT||0.04),0.01,0.10),
    atrStopMultiple:clamp(Number(env.PRO_DESK_ATR_STOP_MULTIPLE||2.0),1,5),
    maxAbnormalVolume:clamp(Number(env.PRO_DESK_MAX_ABNORMAL_VOLUME||6),2,30),
    evidenceTarget:Math.max(30,Math.round(Number(env.PRO_DESK_EVIDENCE_TARGET||100))),
  };
}

function freshAccount(cfg){
  return {startingBalance:cfg.startingBalance,cash:cfg.startingBalance,equity:cfg.startingBalance,peakEquity:cfg.startingBalance,realizedPnl:0,unrealizedPnl:0,maxDrawdownPct:0,wins:0,losses:0};
}
function freshBook(name,cfg){
  return {name,account:freshAccount(cfg),position:null,trades:[],decisions:[],performance:computeBookPerformance([],cfg.evidenceTarget),lastDecision:null};
}

export function createProfessionalDeskState(cfg,nowMs=Date.now()){
  return {
    policy:PROFESSIONAL_DESK_POLICY,
    mode:"PROFESSIONAL_SHADOW_PAPER",
    liveCapable:false,
    startedAt:iso(nowMs),
    updatedAt:iso(nowMs),
    context:null,
    selector:{activePlaybook:"CASH",rankings:[],lastSelectedAt:null},
    portfolio:freshBook("SELECTOR_PORTFOLIO",cfg),
    playbooks:Object.fromEntries(PROFESSIONAL_PLAYBOOKS.map(name=>[name,freshBook(name,cfg)])),
    newsContext:{status:"NOT_CHECKED",riskLevel:"UNKNOWN",headlines:[],checkedAt:null},
    lastDecisionCandles:{},
  };
}

export function ensureProfessionalDeskState(existing,cfg,nowMs=Date.now()){
  const s=existing?.policy===PROFESSIONAL_DESK_POLICY?existing:createProfessionalDeskState(cfg,nowMs);
  s.policy=PROFESSIONAL_DESK_POLICY;s.mode="PROFESSIONAL_SHADOW_PAPER";s.liveCapable=false;
  s.playbooks||={};
  for(const name of PROFESSIONAL_PLAYBOOKS)s.playbooks[name]||=freshBook(name,cfg);
  s.portfolio||=freshBook("SELECTOR_PORTFOLIO",cfg);
  s.selector||={activePlaybook:"CASH",rankings:[],lastSelectedAt:null};
  s.newsContext||={status:"NOT_CHECKED",riskLevel:"UNKNOWN",headlines:[],checkedAt:null};
  s.lastDecisionCandles||={};
  return s;
}

export function buildProfessionalContext(candidates=[],newsContext=null){
  const rows=(Array.isArray(candidates)?candidates:[]).filter(Boolean);
  const btc=rows.find(x=>x.symbol==="BTCUSDT");
  const eth=rows.find(x=>x.symbol==="ETHUSDT");
  const bullish=rows.filter(x=>(x.regime?.regime||x.regime)==="BULLISH").length;
  const bearish=rows.filter(x=>(x.regime?.regime||x.regime)==="BEARISH").length;
  const breadth=rows.length?bullish/rows.length:0;
  const abnormal=rows.some(x=>{
    const v=Number(x.analysis?.main?.indicators?.volumeRatio||0);
    const a=Number(x.analysis?.main?.indicators?.atrPct||0);
    return v>6||a>5;
  });
  const corr=btc&&eth?correlation(returns(btc.mainCandles),returns(eth.mainCandles)):null;
  const btcRegime=btc?.regime?.regime||"UNKNOWN";
  let riskMode="NEUTRAL";
  if(abnormal||btcRegime==="BEARISH"||bearish===rows.length&&rows.length) riskMode="RISK_OFF";
  else if(btcRegime==="BULLISH"&&breadth>=0.5) riskMode="RISK_ON";
  const newsRisk=String(newsContext?.riskLevel||"UNKNOWN");
  if(newsRisk==="HIGH") riskMode=riskMode==="RISK_ON"?"NEUTRAL":"RISK_OFF";
  return {
    at:iso(),
    riskMode,
    btcRegime,
    breadthBullishPct:round(breadth*100,1),
    bullishMarkets:bullish,
    bearishMarkets:bearish,
    markets:rows.length,
    crossAssetCorrelation:corr,
    abnormalMarket:abnormal,
    newsRisk,
  };
}

function commonFeatures(c){
  const main=c.analysis?.main?.indicators||{};
  const fast=c.analysis?.fast?.indicators||{};
  const regime=c.regime?.regime||c.regime||"UNKNOWN";
  const last=Number(c.mainCandles?.at(-1)?.close||c.marketPrice||0);
  const high20=recentHigh(c.mainCandles,20), low20=recentLow(c.mainCandles,20);
  const breakoutPct=high20>0?pctChange(high20,last):0;
  const rangePos=high20>low20?(last-low20)/(high20-low20):0.5;
  return {
    regime,
    trendStrength:Number(c.regime?.trendStrength||0),
    quality:Number(c.tradeQuality||0),
    buy:Number(c.analysis?.buyConfidence||0),
    exit:Number(c.analysis?.exitConfidence||0),
    rsi:Number(main.rsi||0),
    fastRsi:Number(fast.rsi||0),
    atrPct:Number(main.atrPct||0),
    volume:Number(main.volumeRatio||0),
    momentum:Number(main.momentum5Pct||0),
    fastMomentum:Number(fast.momentum5Pct||0),
    last,high20,low20,breakoutPct,rangePos,
    costAllowed:c.costGuard?.allowed===true,
    costRatio:Number(c.costGuard?.edgeToCostRatio||0),
    roundTripCost:Number(c.costGuard?.projectedRoundTripCostPct||999),
  };
}

export function evaluateProfessionalPlaybooks(candidate,context,cfg){
  const f=commonFeatures(candidate);
  const blocked=[];
  if(!f.costAllowed) blocked.push(candidate.costGuard?.reason||"COST_GUARD");
  if(f.volume<=0) blocked.push("NO_VOLUME");
  if(f.volume>cfg.maxAbnormalVolume) blocked.push("ABNORMAL_VOLUME");
  if(f.atrPct<=0||f.atrPct>5) blocked.push("ABNORMAL_VOLATILITY");
  if(context?.riskMode==="RISK_OFF") blocked.push("RISK_OFF");

  const trendScore=clamp(
    f.buy*.30+f.quality*.25+f.trendStrength*.20+
    (f.regime==="BULLISH"?15:f.regime==="SIDEWAYS"?5:0)+
    (f.rsi>=50&&f.rsi<=70?5:0)+
    (f.momentum>0?5:0),0,100
  );
  const breakoutConfirmed=f.last>0&&f.high20>0&&f.last>=f.high20*0.999;
  const breakoutScore=clamp(
    f.buy*.20+f.quality*.20+f.trendStrength*.15+
    (breakoutConfirmed?25:0)+(f.volume>=1.2&&f.volume<=cfg.maxAbnormalVolume?10:0)+
    (f.atrPct>=0.2&&f.atrPct<=3?5:0)+(f.momentum>0?5:0),0,100
  );
  const oversold=f.rsi>0&&f.rsi<=38;
  const rebound=f.fastMomentum>=0||f.fastRsi>f.rsi;
  const meanScore=clamp(
    f.quality*.20+(f.regime==="SIDEWAYS"?25:f.regime==="BULLISH"?10:0)+
    (oversold?25:0)+(rebound?15:0)+(f.rangePos<=0.35?10:0)+
    (f.volume>=0.6&&f.volume<=2.5?5:0),0,100
  );

  const specs=[
    {playbook:"TREND_CONTINUATION",score:round(trendScore,1),rewardRisk:2.5,maxHoldMinutes:1440,eligible:f.regime==="BULLISH"&&f.buy>=cfg.minConfidence&&f.quality>=cfg.minQuality&&f.rsi>=48&&f.rsi<=72},
    {playbook:"BREAKOUT_MOMENTUM",score:round(breakoutScore,1),rewardRisk:3.0,maxHoldMinutes:1440,eligible:(f.regime==="BULLISH"||f.regime==="SIDEWAYS")&&breakoutConfirmed&&f.volume>=1.2&&f.buy>=Math.max(62,cfg.minConfidence-5)&&f.quality>=cfg.minQuality},
    {playbook:"MEAN_REVERSION",score:round(meanScore,1),rewardRisk:1.8,maxHoldMinutes:480,eligible:f.regime!=="BEARISH"&&oversold&&rebound&&f.quality>=Math.max(55,cfg.minQuality-8)},
  ];
  return specs.map(s=>({
    ...s,
    symbol:candidate.symbol,
    eligible:s.eligible&&s.score>=cfg.minScore&&blocked.length===0,
    blockedBy:[...blocked],
    features:f,
    candidate,
  }));
}

export function rankProfessionalSetups(candidates=[],context={},cfg={}){
  const all=[];
  for(const c of candidates) all.push(...evaluateProfessionalPlaybooks(c,context,cfg));
  return all.sort((a,b)=>Number(b.eligible)-Number(a.eligible)||b.score-a.score);
}

function updateMark(book,bid){
  const p=book.position,a=book.account;
  const value=p?Number(p.qty||0)*Number(bid||p.entryPrice||0):0;
  a.equity=round(Number(a.cash||0)+value,2);
  a.unrealizedPnl=p?round((Number(bid||0)-Number(p.entryPrice||0))*Number(p.qty||0)-Number(p.entryFee||0),2):0;
  a.peakEquity=Math.max(Number(a.peakEquity||a.startingBalance||0),a.equity);
  a.maxDrawdownPct=a.peakEquity>0?round(((a.peakEquity-a.equity)/a.peakEquity)*100,3):0;
}

function openBook(book,setup,cfg,nowMs){
  const c=setup.candidate,ask=Number(c.marketQuote?.ask||c.marketPrice||0);
  if(!(ask>0))return false;
  const atr=Math.max(0,Number(c.analysis?.main?.indicators?.atrPct||0))/100;
  const stopPct=clamp(atr*cfg.atrStopMultiple,cfg.minStopPct,cfg.maxStopPct);
  const riskCapital=Number(book.account.equity||0)*cfg.riskPerTrade;
  const byRisk=stopPct>0?riskCapital/stopPct:0;
  const byCap=Number(book.account.equity||0)*cfg.maxPositionPct;
  const maxCash=Number(book.account.cash||0)/(1+cfg.feeRate);
  const notional=Math.min(byRisk,byCap,maxCash);
  if(!(notional>=10))return false;
  const qty=notional/ask,fee=notional*cfg.feeRate;
  book.account.cash=round(Number(book.account.cash||0)-notional-fee,6);
  book.position={
    symbol:c.symbol,playbook:setup.playbook,openedAt:iso(nowMs),entryPrice:round(ask,8),qty:round(qty,10),
    notional:round(notional,2),entryFee:round(fee,6),stopPct:round(stopPct,6),
    stopPrice:round(ask*(1-stopPct),8),takeProfitPrice:round(ask*(1+stopPct*setup.rewardRisk),8),
    highWaterPrice:round(ask,8),trailingStopPrice:null,maxHoldMinutes:setup.maxHoldMinutes,
    entryScore:setup.score,entryRegime:setup.features.regime,entryCostGuard:c.costGuard||null,
  };
  pushLimited(book.trades,{id:`pro-${setup.playbook}-${nowMs}-${c.symbol}`,at:iso(nowMs),side:"BUY",symbol:c.symbol,playbook:setup.playbook,price:round(ask,8),qty:round(qty,10),notional:round(notional,2),fee:round(fee,6),pnl:null,evidenceEligible:c.costGuard?.allowed===true,reason:"PRO_SETUP_ENTRY"},400);
  updateMark(book,Number(c.marketQuote?.bid||c.marketPrice||ask));
  return true;
}

function closeBook(book,c,cfg,reason,nowMs){
  const p=book.position;if(!p)return false;
  const bid=Number(c?.marketQuote?.bid||c?.marketPrice||0);if(!(bid>0))return false;
  const exitNotional=Number(p.qty||0)*bid,exitFee=exitNotional*cfg.feeRate;
  const pnl=(exitNotional-exitFee)-(Number(p.notional||0)+Number(p.entryFee||0));
  book.account.cash=round(Number(book.account.cash||0)+exitNotional-exitFee,6);
  book.account.realizedPnl=round(Number(book.account.realizedPnl||0)+pnl,2);
  if(pnl>=0)book.account.wins++;else book.account.losses++;
  pushLimited(book.trades,{id:`pro-close-${p.playbook}-${nowMs}-${p.symbol}`,at:iso(nowMs),side:"SELL",symbol:p.symbol,playbook:p.playbook,price:round(bid,8),qty:p.qty,notional:round(exitNotional,2),fee:round(exitFee,6),pnl:round(pnl,2),holdingMinutes:round((nowMs-Date.parse(p.openedAt))/60000,1),entryScore:p.entryScore,entryRegime:p.entryRegime,evidenceEligible:p.entryCostGuard?.allowed===true,reason},400);
  book.position=null;updateMark(book,0);return true;
}

function manageBook(book,candidates,cfg,nowMs){
  if(!book.position)return null;
  const c=candidates.find(x=>x.symbol===book.position.symbol);
  if(!c)return {action:"HOLD",reason:"POSITION_MARKET_NOT_SCANNED"};
  const bid=Number(c.marketQuote?.bid||c.marketPrice||0);if(!(bid>0))return {action:"HOLD",reason:"INVALID_MARK"};
  const p=book.position;
  p.highWaterPrice=Math.max(Number(p.highWaterPrice||p.entryPrice),bid);
  if(p.highWaterPrice>=p.entryPrice*(1+p.stopPct)){
    p.trailingStopPrice=round(Math.max(Number(p.trailingStopPrice||0),bid*(1-p.stopPct)),8);
  }
  updateMark(book,bid);
  const minutes=(nowMs-Date.parse(p.openedAt||nowMs))/60000;
  let reason=null;
  if(bid<=p.stopPrice)reason="PRO_STOP_LOSS";
  else if(p.trailingStopPrice&&bid<=p.trailingStopPrice&&bid>p.entryPrice)reason="PRO_TRAILING_STOP";
  else if(bid>=p.takeProfitPrice)reason="PRO_TAKE_PROFIT";
  else if(minutes>=Number(p.maxHoldMinutes||1440))reason="PRO_TIME_STOP";
  else if((c.regime?.regime||c.regime)==="BEARISH")reason="PRO_REGIME_EXIT";
  if(reason){closeBook(book,c,cfg,reason,nowMs);return {action:"SELL",reason}}
  return {action:"HOLD",reason:"PRO_POSITION_MANAGED"};
}

export function computeBookPerformance(trades=[],target=100){
  const closed=(trades||[]).filter(t=>t?.side==="SELL"&&Number.isFinite(Number(t.pnl))).slice().sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
  const wins=closed.filter(t=>Number(t.pnl)>=0),losses=closed.filter(t=>Number(t.pnl)<0);
  const gp=wins.reduce((s,t)=>s+Number(t.pnl),0),gl=Math.abs(losses.reduce((s,t)=>s+Number(t.pnl),0)),net=closed.reduce((s,t)=>s+Number(t.pnl),0);
  const evidence=closed.filter(t=>t.evidenceEligible===true).length;
  let cur=0,max=0;for(const t of closed){if(Number(t.pnl)<0){cur++;max=Math.max(max,cur)}else cur=0}
  const pf=gl>0?gp/gl:(gp>0?null:0),exp=closed.length?net/closed.length:0;
  return {closedTrades:closed.length,evidenceClosedTrades:evidence,evidenceTargetClosedTrades:target,wins:wins.length,losses:losses.length,winRatePct:closed.length?round(wins.length/closed.length*100,2):0,grossProfit:round(gp,2),grossLoss:round(gl,2),netPnl:round(net,2),profitFactor:pf==null?null:round(pf,3),expectancyUsd:round(exp,3),maxLossStreak:max,consecutiveLosses:cur,status:evidence>=target&&exp>0&&(pf==null||pf>1)?"EDGE_PROVEN":evidence>=target?"EDGE_NOT_PROVEN":"COLLECTING"};
}

function decideForBook(book,setups,candidates,cfg,nowMs){
  const managed=manageBook(book,candidates,cfg,nowMs);
  if(book.position||managed?.action==="SELL"){
    book.performance=computeBookPerformance(book.trades,cfg.evidenceTarget);
    book.lastDecision={at:iso(nowMs),...(managed||{action:"HOLD",reason:"PRO_POSITION_MANAGED"}),playbook:book.name,symbol:book.position?.symbol||null};
    pushLimited(book.decisions,book.lastDecision,180);return;
  }
  const best=setups.find(s=>s.playbook===book.name&&s.eligible);
  let action="HOLD",reason="NO_QUALIFIED_SETUP",symbol=setups.find(s=>s.playbook===book.name)?.symbol||null;
  if(best&&openBook(book,best,cfg,nowMs)){action="BUY";reason="PRO_SETUP_ENTRY";symbol=best.symbol}
  book.performance=computeBookPerformance(book.trades,cfg.evidenceTarget);
  book.lastDecision={at:iso(nowMs),action,reason,playbook:book.name,symbol};
  pushLimited(book.decisions,book.lastDecision,180);
}

export function updateProfessionalDesk(state,candidates=[],newsContext=null,cfg,nowMs=Date.now()){
  const context=buildProfessionalContext(candidates,newsContext);
  const rankings=rankProfessionalSetups(candidates,context,cfg);
  state.context=context;
  state.newsContext=newsContext||state.newsContext;
  state.selector.rankings=rankings.slice(0,8).map(x=>({playbook:x.playbook,symbol:x.symbol,score:x.score,eligible:x.eligible,blockedBy:x.blockedBy,regime:x.features.regime}));
  const best=rankings.find(x=>x.eligible)||null;
  state.selector.activePlaybook=best?.playbook||"CASH";
  state.selector.lastSelectedAt=iso(nowMs);

  for(const name of PROFESSIONAL_PLAYBOOKS){
    decideForBook(state.playbooks[name],rankings,candidates,cfg,nowMs);
  }

  const portfolioManaged=manageBook(state.portfolio,candidates,cfg,nowMs);
  if(!state.portfolio.position&&portfolioManaged?.action!=="SELL"&&best){
    openBook(state.portfolio,best,cfg,nowMs);
  }
  const portfolioAction=portfolioManaged?.action==="SELL"?"SELL":state.portfolio.position&&state.portfolio.position.openedAt===iso(nowMs)?"BUY":"HOLD";
  state.portfolio.performance=computeBookPerformance(state.portfolio.trades,cfg.evidenceTarget);
  state.portfolio.lastDecision={
    at:iso(nowMs),
    action:portfolioAction,
    reason:best?"PRO_SELECTOR_ACTIVE":"PRO_SELECTOR_CASH",
    playbook:best?.playbook||"CASH",
    symbol:best?.symbol||state.portfolio.position?.symbol||null,
    riskMode:context.riskMode,
  };
  pushLimited(state.portfolio.decisions,state.portfolio.lastDecision,180);
  state.updatedAt=iso(nowMs);
  return state;
}
