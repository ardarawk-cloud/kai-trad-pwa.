import test from "node:test";
import assert from "node:assert/strict";
import {
  buildProfessionalContext,
  createProfessionalDeskState,
  evaluateProfessionalPlaybooks,
  professionalDeskConfig,
  rankProfessionalSetups,
  updateProfessionalDesk,
} from "./professional-trader-engine-v1140.js";

const cfg=professionalDeskConfig({PRO_DESK_MIN_SCORE:"65",PRO_DESK_MIN_QUALITY:"60",PRO_DESK_MIN_CONFIDENCE:"60"});
function candles(base=100,trend=0.2,n=100){
  return Array.from({length:n},(_,i)=>{const c=base+i*trend;return {open:c-0.1,high:c+0.2,low:c-0.2,close:c,volume:100+i,closeTime:1000+i*60000}});
}
function c({symbol="BTCUSDT",regime="BULLISH",buy=82,q=80,rsi=58,vol=1.4,mom=0.4,price=120,cost=true,series=candles()}={}){
  return {symbol,marketPrice:price,marketQuote:{bid:price*0.999,ask:price*1.001,last:price},mainCandles:series,fastCandles:series.slice(-80),analysis:{buyConfidence:buy,exitConfidence:10,main:{indicators:{rsi,atrPct:1,volumeRatio:vol,momentum5Pct:mom}},fast:{indicators:{rsi:rsi+2,momentum5Pct:mom}}},regime:{regime,trendStrength:80},tradeQuality:q,costGuard:{allowed:cost,edgeToCostRatio:3,projectedRoundTripCostPct:0.3}};
}

test("context becomes risk-on when BTC and breadth are bullish",()=>{
  const ctx=buildProfessionalContext([c(),c({symbol:"ETHUSDT"})],{riskLevel:"NORMAL"});
  assert.equal(ctx.riskMode,"RISK_ON");
  assert.equal(ctx.breadthBullishPct,100);
});

test("trend playbook is eligible for a professional bullish setup",()=>{
  const cand=c();
  const ctx=buildProfessionalContext([cand],{riskLevel:"NORMAL"});
  const rows=evaluateProfessionalPlaybooks(cand,ctx,cfg);
  assert.equal(rows.find(x=>x.playbook==="TREND_CONTINUATION").eligible,true);
});

test("risk-off blocks every new playbook entry",()=>{
  const cand=c({regime:"BEARISH"});
  const ctx=buildProfessionalContext([cand],{riskLevel:"HIGH"});
  const rows=evaluateProfessionalPlaybooks(cand,ctx,cfg);
  assert.equal(rows.some(x=>x.eligible),false);
});

test("abnormal volume blocks entries",()=>{
  const cand=c({vol:12});
  const ctx=buildProfessionalContext([cand],{riskLevel:"NORMAL"});
  const rows=evaluateProfessionalPlaybooks(cand,ctx,cfg);
  assert.equal(rows.some(x=>x.eligible),false);
  assert.ok(rows[0].blockedBy.includes("ABNORMAL_VOLUME"));
});

test("desk runs all playbooks plus selector portfolio in one cycle",()=>{
  const a=c(),b=c({symbol:"ETHUSDT",buy:76,q:74});
  const state=createProfessionalDeskState(cfg,1000);
  updateProfessionalDesk(state,[a,b],{riskLevel:"NORMAL",status:"OK"},cfg,2000);
  assert.ok(state.playbooks.TREND_CONTINUATION);
  assert.ok(state.playbooks.BREAKOUT_MOMENTUM);
  assert.ok(state.playbooks.MEAN_REVERSION);
  assert.notEqual(state.selector.activePlaybook,"CASH");
  assert.ok(state.portfolio.position);
  assert.equal(state.liveCapable,false);
});

test("ranker compares playbooks across symbols rather than one strategy at a time",()=>{
  const rows=rankProfessionalSetups([c(),c({symbol:"ETHUSDT",buy:72,q:70})],buildProfessionalContext([c(),c({symbol:"ETHUSDT"})],{riskLevel:"NORMAL"}),cfg);
  assert.ok(rows.length>=6);
  assert.ok(rows.some(x=>x.playbook==="TREND_CONTINUATION"));
  assert.ok(rows.some(x=>x.playbook==="BREAKOUT_MOMENTUM"));
  assert.ok(rows.some(x=>x.playbook==="MEAN_REVERSION"));
});

test("missing exchange volume does not disable trend playbook desk-wide",()=>{
  const cand=c({vol:0});
  const ctx=buildProfessionalContext([cand],{riskLevel:"NORMAL"});
  const rows=evaluateProfessionalPlaybooks(cand,ctx,cfg);
  assert.equal(rows.find(x=>x.playbook==="TREND_CONTINUATION").eligible,true);
  assert.equal(rows.find(x=>x.playbook==="BREAKOUT_MOMENTUM").eligible,false);
});
