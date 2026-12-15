import test from "node:test";
import assert from "node:assert/strict";
import { classifyNewsRisk } from "./professional-news-context-v1140.js";
test("news risk is high only with multiple fresh strong-risk headlines",()=>{
  const now=Date.parse("2026-12-16T00:00:00Z");
  const r=classifyNewsRisk([
    {title:"Major exchange hack triggers emergency response",publishedAt:"2026-12-15T23:00:00Z"},
    {title:"Liquidations surge after market crash",publishedAt:"2026-12-15T22:00:00Z"},
  ],now);
  assert.equal(r.riskLevel,"HIGH");
});
test("old scary headline does not affect current risk",()=>{
  const now=Date.parse("2026-12-16T00:00:00Z");
  const r=classifyNewsRisk([{title:"Exchange hack",publishedAt:"2026-12-14T00:00:00Z"}],now);
  assert.equal(r.riskLevel,"NORMAL");
});
