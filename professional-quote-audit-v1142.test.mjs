import test from "node:test";
import assert from "node:assert/strict";
import { stampQuote, assessQuoteIntegrity, VERIFIED_FRESH_QUOTE } from "./quote-integrity-v1111.js";
import { assessEntryCostGuard, safetyCostConfig } from "./safety-cost-guard-v1113.js";

test("professional candidate can convert a valid stamped quote into VERIFIED_FRESH before cost guard",()=>{
  const now=Date.parse("2026-12-16T00:00:00Z");
  const raw=stampQuote({
    bid:100,
    ask:100.2,
    mid:100.1,
    last:100.1,
    spreadModeled:true,
    source:"INDODAX_LIVE_BID_ASK",
  },{nowMs:now,auditId:"audit-1"});
  const audit=assessQuoteIntegrity(raw,{nowMs:now+100,maxAgeMs:10000});
  assert.equal(audit.valid,true);
  const verified={...raw,quoteIntegrity:audit.valid?VERIFIED_FRESH_QUOTE:"UNVERIFIED",quoteAgeMs:audit.ageMs};
  const guard=assessEntryCostGuard({
    quote:verified,
    analysis:{main:{indicators:{atrPct:0.6}}},
    config:safetyCostConfig({PAPER_FEE_RATE:"0.001",PAPER_COST_GUARD_MAX_ROUND_TRIP_PCT:"0.60",PAPER_COST_GUARD_MIN_EXPECTED_EDGE_PCT:"1",PAPER_COST_GUARD_ATR_EDGE_MULTIPLE:"6",PAPER_COST_GUARD_MIN_EDGE_TO_COST_RATIO:"2"},{config:{}})
  });
  assert.notEqual(guard.reason,"EXECUTION_COST_QUOTE_UNVERIFIED");
  assert.equal(guard.allowed,true);
});
