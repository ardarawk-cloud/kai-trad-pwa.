const STRONG_RISK_TERMS=[
  "hack","hacked","exploit","breach","attack","liquidation","liquidations","emergency",
  "ban","banned","shutdown","insolvency","bankruptcy","war","rate hike","rate hikes","crash"
];
const decode=(s="")=>String(s).replace(/<!\[CDATA\[|\]\]>/g,"").replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&#39;/g,"'");
function titlesFromRss(xml=""){
  return [...String(xml).matchAll(/<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<pubDate>([\s\S]*?)<\/pubDate>[\s\S]*?<\/item>/gi)]
    .slice(0,20).map(m=>({title:decode(m[1]).trim(),publishedAt:new Date(decode(m[2]).trim()).toISOString()}));
}
export function classifyNewsRisk(headlines=[],nowMs=Date.now()){
  const recent=headlines.filter(x=>Number.isFinite(Date.parse(x.publishedAt))&&nowMs-Date.parse(x.publishedAt)<=12*60*60*1000);
  let hits=0;const matched=[];
  for(const h of recent){
    const lower=h.title.toLowerCase();
    const terms=STRONG_RISK_TERMS.filter(t=>lower.includes(t));
    if(terms.length){hits+=1;matched.push({title:h.title,terms})}
  }
  return {riskLevel:hits>=2?"HIGH":hits===1?"ELEVATED":"NORMAL",recentCount:recent.length,riskHeadlineCount:hits,matched:matched.slice(0,5)};
}
export async function fetchProfessionalNewsContext(previous=null,nowMs=Date.now()){
  if(previous?.checkedAt&&nowMs-Date.parse(previous.checkedAt)<30*60*1000)return previous;
  const checkedAt=new Date(nowMs).toISOString();
  try{
    const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),3500);
    const r=await fetch("https://www.coindesk.com/arc/outboundfeeds/rss/",{headers:{Accept:"application/rss+xml, application/xml, text/xml"},signal:controller.signal});
    clearTimeout(timer);
    if(!r.ok)throw new Error("HTTP "+r.status);
    const xml=await r.text(),headlines=titlesFromRss(xml);
    const risk=classifyNewsRisk(headlines,nowMs);
    return {status:"OK",source:"COINDESK_RSS",checkedAt,headlines:headlines.slice(0,8),...risk};
  }catch(error){
    return {status:"UNAVAILABLE",source:"COINDESK_RSS",checkedAt,riskLevel:"UNKNOWN",headlines:previous?.headlines||[],error:String(error?.message||error).slice(0,120)};
  }
}
