import baseWorker, { TradingState as BaseTradingState } from "./worker-v1123.js";
import { assessEntryCostGuard, safetyCostConfig } from "./safety-cost-guard-v1113.js";
import {
  PROFESSIONAL_DESK_POLICY,
  ensureProfessionalDeskState,
  professionalDeskConfig,
  updateProfessionalDesk,
} from "./professional-trader-engine-v1140.js";
import { fetchProfessionalNewsContext } from "./professional-news-context-v1140.js";
import { assessQuoteIntegrity, VERIFIED_FRESH_QUOTE } from "./quote-integrity-v1111.js";

const APP_VERSION="1.14.2";
const PRO_UNIVERSE=["BTCUSDT","ETHUSDT"];
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});

export class TradingState extends BaseTradingState {
  async state(){
    const s=await super.state();
    const cfg=professionalDeskConfig(this.env);
    const existed=Boolean(s.professionalDesk?.policy===PROFESSIONAL_DESK_POLICY);
    s.professionalDesk=ensureProfessionalDeskState(s.professionalDesk,cfg,Date.now());
    s.version=APP_VERSION;
    if(!existed){
      s.professionalDesk.migration={
        createdFromVersion:"1.13.1",
        v1Preserved:true,
        v2Preserved:true,
        historicalTradesImported:false,
        forwardOnly:true,
      };
      await this.save(s);
    }
    return s;
  }

  async scanSymbol(baseUrl,s,symbol){
    const candidate=await super.scanSymbol(baseUrl,s,symbol);
    const audit=assessQuoteIntegrity(candidate.marketQuote,{
      nowMs:Date.now(),
      maxAgeMs:Math.max(1000,Math.min(60000,Number(this.env.PAPER_EVIDENCE_MAX_QUOTE_AGE_MS||10000))),
    });
    const professionalQuote={
      ...candidate.marketQuote,
      quoteIntegrity:audit.valid?VERIFIED_FRESH_QUOTE:"UNVERIFIED",
      quoteAgeMs:audit.ageMs,
      quoteInvalidReason:audit.valid?null:audit.reason,
    };
    const costGuard=assessEntryCostGuard({
      quote:professionalQuote,
      analysis:candidate.analysis,
      config:safetyCostConfig(this.env,s),
    });
    this._professionalCandidates ||= new Map();
    this._professionalCandidates.set(symbol,{...candidate,marketQuote:professionalQuote,costGuard});
    return candidate;
  }

  async runCycle(manual=false){
    this._professionalCandidates=new Map();
    let s=await super.runCycle(manual);
    if(s.mode!=="paper") return s;

    // Base V1/V2 already scans the same BTC/ETH bridge batch. Reuse those
    // candidates so the professional desk adds no Browser Run acquisition.
    const scanErrors=[];
    for(const symbol of PRO_UNIVERSE){
      if(this._professionalCandidates.has(symbol))continue;
      try{
        await this.scanSymbol(null,{...s,position:null},symbol);
      }catch(error){
        scanErrors.push({symbol,error:String(error?.message||error||"professional scan failed").slice(0,180)});
      }
    }

    const cfg=professionalDeskConfig(this.env);
    const costCfg=safetyCostConfig(this.env,s);
    const candidates=[...this._professionalCandidates.values()].map(candidate=>({
      ...candidate,
      costGuard:candidate.costGuard || assessEntryCostGuard({quote:candidate.marketQuote,analysis:candidate.analysis,config:costCfg}),
    }));

    s.professionalDesk=ensureProfessionalDeskState(s.professionalDesk,cfg,Date.now());
    const news=await fetchProfessionalNewsContext(s.professionalDesk.newsContext,Date.now());
    updateProfessionalDesk(s.professionalDesk,candidates,news,cfg,Date.now());
    s.professionalDesk.scan={
      at:new Date().toISOString(),
      universe:[...PRO_UNIVERSE],
      scanned:candidates.map(x=>x.symbol),
      errors:scanErrors,
      transport:"SHARED_INDODAX_BROWSER_BRIDGE_BATCH",
      extraBrowserSessions:0,
    };
    s.professionalDesk.rules={
      architecture:"CONTEXT_REGIME_PLAYBOOK_SELECTOR_RISK_EXECUTION_REVIEW",
      playbooks:["TREND_CONTINUATION","BREAKOUT_MOMENTUM","MEAN_REVERSION"],
      cashIsValidDecision:true,
      multiPlaybookParallel:true,
      costGuardRequired:true,
      maxRiskPerTradePct:Number((cfg.riskPerTrade*100).toFixed(2)),
      maxPositionPct:Number((cfg.maxPositionPct*100).toFixed(1)),
      abnormalVolumeGuard:cfg.maxAbnormalVolume,
      newsDirectionalTrading:false,
      newsUse:"RISK_OVERLAY_ONLY",
      liveExecution:"IMPOSSIBLE",
    };
    await this.save(s);
    return s;
  }

  async resetPaper(){
    const before=await this.state();
    const preserved=before.professionalDesk;
    await super.resetPaper();
    const fresh=await this.state();
    fresh.professionalDesk=preserved;
    fresh.engine ||= {};
    fresh.engine.professionalDeskPreservedAcrossV1ResetAt=new Date().toISOString();
    await this.save(fresh);
    return json(await this.publicState());
  }

  async publicState(){
    const s=await super.publicState();
    const cfg=professionalDeskConfig(this.env);
    const desk=ensureProfessionalDeskState(s.professionalDesk,cfg,Date.now());
    const p=desk.portfolio?.performance||{};
    s.version=APP_VERSION;
    s.professionalDesk={
      ...desk,
      liveCapable:false,
      forwardOnly:true,
      headline:{
        status:p.status||"COLLECTING",
        activePlaybook:desk.selector?.activePlaybook||"CASH",
        riskMode:desk.context?.riskMode||"UNKNOWN",
        evidence:Number(p.evidenceClosedTrades||0),
        target:cfg.evidenceTarget,
        expectancyUsd:Number(p.expectancyUsd||0),
        profitFactor:p.profitFactor,
      },
    };
    return s;
  }
}

export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(url.pathname==="/api/health"){
      const response=await baseWorker.fetch(request,env);
      const data=await response.json().catch(()=>({}));
      return json({
        ...data,
        version:APP_VERSION,
        professionalDesk:"ACTIVE_SHADOW_PAPER",
        professionalDeskPolicy:PROFESSIONAL_DESK_POLICY,
        professionalArchitecture:"CONTEXT_REGIME_MULTI_PLAYBOOK_SELECTOR_RISK_EXECUTION_REVIEW",
        professionalPlaybooks:["TREND_CONTINUATION","BREAKOUT_MOMENTUM","MEAN_REVERSION"],
        professionalNewsContext:"RISK_OVERLAY_ONLY",
        professionalCashDecision:true,
        v1Preserved:true,
        v2Preserved:true,
        liveExecution:"LOCKED",
      },response.status);
    }
    return baseWorker.fetch(request,env);
  },
};
