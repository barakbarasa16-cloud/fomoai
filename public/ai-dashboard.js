const API="https://api.dexscreener.com";
const state={pairs:[],selected:null,alerts:[],knownSignals:new Map(),refreshing:false};
const $=id=>document.getElementById(id);
const fmt=n=>{n=Number(n||0);if(n>=1e9)return "$"+(n/1e9).toFixed(2)+"B";if(n>=1e6)return "$"+(n/1e6).toFixed(2)+"M";if(n>=1e3)return "$"+(n/1e3).toFixed(1)+"K";return "$"+n.toFixed(n<1?6:2)};
const pct=n=>(Number(n)>=0?"+":"")+Number(n||0).toFixed(2)+"%";
const esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
async function get(url){const r=await fetch(url,{headers:{accept:"application/json"}});if(!r.ok)throw Error("Market provider returned "+r.status);return r.json()}
function scorePair(p){
 const liq=Number(p.liquidity?.usd||0),vol5=Number(p.volume?.m5||0),vol1=Number(p.volume?.h1||0),vol24=Number(p.volume?.h24||0),ch5=Number(p.priceChange?.m5||0),ch1=Number(p.priceChange?.h1||0),ch24=Number(p.priceChange?.h24||0),b5=Number(p.txns?.m5?.buys||0),s5=Number(p.txns?.m5?.sells||0),b1=Number(p.txns?.h1?.buys||0),s1=Number(p.txns?.h1?.sells||0),tx=b5+s5+b1+s1,buyRatio=(b5+b1)/Math.max(1,tx),age=p.pairCreatedAt?Math.max(0,(Date.now()-Number(p.pairCreatedAt))/3600000):null;
 let score=50;score+=Math.max(-18,Math.min(18,ch1*1.1));score+=Math.max(-12,Math.min(12,ch5*1.6));score+=Math.max(-10,Math.min(10,(buyRatio-.5)*40));score+=Math.min(12,Math.log10(Math.max(vol1,1))*2.5);score+=liq>100000?10:liq>30000?5:liq>10000?0:-20;score=Math.round(Math.max(0,Math.min(100,score)));
 const flags=[];if(liq<10000)flags.push("Very thin liquidity");else if(liq<30000)flags.push("Low liquidity");if(vol24>0&&liq>0&&vol24/liq>8)flags.push("High volume-to-liquidity ratio");if(ch24>150)flags.push("Extreme 24h price expansion");if(buyRatio<.38&&tx>10)flags.push("Sell pressure dominates");if(age!==null&&age<1)flags.push("Very new pair — limited history");
 let signal="WATCH";if(liq<10000||(buyRatio<.25&&tx>12)||ch24< -25)signal="HIGH RISK";else if(score>=78&&liq>=30000&&buyRatio>=.55&&ch1>0)signal="BUY";else if(ch1< -8&&buyRatio<.45)signal="SELL";
 const reasons=["Momentum score "+score+"/100 from 5m and 1h price changes.","Buy pressure "+Math.round(buyRatio*100)+"% across available recent transactions.","Liquidity "+fmt(liq)+"; 1h volume "+fmt(vol1)+"."];
 if(flags.length)reasons.push(...flags);else reasons.push("No major rule-based risk flag detected in the available pair metrics.");
 return {name:p.baseToken?.name||"Unknown",symbol:p.baseToken?.symbol||"?",address:p.baseToken?.address||"",pairAddress:p.pairAddress||"",chain:p.chainId||"unknown",url:p.url||"",image:p.info?.imageUrl||"",price:Number(p.priceUsd||0),change5:ch5,change1:ch1,change24:ch24,liq,vol5,vol1,vol24,marketCap:Number(p.marketCap||p.fdv||0),buys5:b5,sells5:s5,buys1:b1,sells1:s1,buyRatio,score,signal,reasons,flags,age,pairCreatedAt:Number(p.pairCreatedAt||0)};
}
async function discover(){
 const [profiles,boosts,top]=await Promise.all([get(API+"/token-profiles/latest/v1").catch(()=>[]),get(API+"/token-boosts/latest/v1").catch(()=>[]),get(API+"/token-boosts/top/v1").catch(()=>[])]);
 const m=new Map();[profiles,boosts,top].forEach(list=>(Array.isArray(list)?list:[]).forEach(x=>{const c=String(x.chainId||"").toLowerCase();if((c==="solana"||c==="ethereum")&&x.tokenAddress)m.set(c+":"+x.tokenAddress.toLowerCase(),{chain:c,address:x.tokenAddress})}));
 return [...m.values()];
}
async function load(){
 if(state.refreshing)return;state.refreshing=true;$("feedStatus").className="feed-status";$("feedStatus").innerHTML="<i></i> UPDATING";$("scanNote").textContent="Discovering recent Solana and Ethereum token profiles…";
 try{
  const candidates=await discover(),groups={solana:[],ethereum:[]};candidates.forEach(x=>groups[x.chain].push(x.address));const jobs=[];
  Object.keys(groups).forEach(chain=>{for(let i=0;i<Math.min(groups[chain].length,180);i+=30)jobs.push(get(API+"/tokens/v1/"+chain+"/"+groups[chain].slice(i,i+30).join(",")).catch(()=>[]))});
  const chunks=await Promise.all(jobs),all=chunks.flat().filter(p=>p?.baseToken&&p?.priceUsd).map(scorePair),best=new Map();
  all.forEach(p=>{const k=p.chain+":"+p.address.toLowerCase(),old=best.get(k);if(!old||p.liq>old.liq)best.set(k,p)});
  state.pairs=[...best.values()].sort((a,b)=>(b.chain==="solana")-(a.chain==="solana")||b.score-a.score);
  if(!state.pairs.length)throw Error("No token pairs returned. Try refreshing in a moment.");
  state.pairs.forEach(p=>{const k=p.chain+":"+p.address,prev=state.knownSignals.get(k);if(prev&&prev!==p.signal&&(p.signal==="BUY"||p.signal==="HIGH RISK"||p.signal==="SELL"))addAlert(p,p.signal+" signal");state.knownSignals.set(k,p.signal)});
  $("feedStatus").className="feed-status online";$("feedStatus").innerHTML="<i></i> LIVE FEED";$("scanNote").textContent=state.pairs.length+" pairs indexed · refreshes every 20 seconds · Solana prioritized";
  $("statPairs").textContent=state.pairs.length;$("statBuy").textContent=state.pairs.filter(p=>p.signal==="BUY").length;$("statRisk").textContent=state.pairs.filter(p=>p.signal==="HIGH RISK").length;$("statNew").textContent=state.pairs.filter(p=>p.age!==null&&p.age<24).length;$("lastUpdated").textContent="Updated "+new Date().toLocaleTimeString();
  render();renderFlow();renderTrending();if(state.selected){const found=state.pairs.find(p=>p.address===state.selected.address&&p.chain===state.selected.chain);if(found)selectToken(found)}
 }catch(e){$("feedStatus").className="feed-status";$("feedStatus").innerHTML="<i></i> FEED ISSUE";$("scanNote").textContent=e.message+" — tap refresh to retry."}
 finally{state.refreshing=false}
}
function filtered(){
 const q=$("search").value.toLowerCase(),chain=$("chain").value,sig=$("signal").value,sort=$("sort").value;
 const a=state.pairs.filter(p=>(chain==="all"||p.chain===chain)&&(sig==="all"||p.signal===sig)&&(!q||(p.name+" "+p.symbol+" "+p.address).toLowerCase().includes(q)));
 a.sort((x,y)=>sort==="volume"?y.vol24-x.vol24:sort==="change"?y.change1-x.change1:sort==="newest"?y.pairCreatedAt-x.pairCreatedAt:y.score-x.score);return a;
}
function render(){
 const a=filtered();
 $("tokenRows").innerHTML=a.slice(0,250).map(p=>'<tr data-key="'+esc(p.chain+":"+p.address)+'" class="'+(state.selected&&state.selected.address===p.address?"active":"")+'"><td><div class="token-cell"><div class="token-avatar">'+(p.image?'<img src="'+esc(p.image)+'" onerror="this.remove()">':esc(p.symbol.slice(0,2)))+'</div><div><div class="token-name">'+esc(p.name)+' <span class="chain-tag">'+esc(p.chain)+'</span></div><div class="token-sub">'+esc(p.symbol)+' · '+esc(p.address.slice(0,5)+"…"+p.address.slice(-4))+'</div></div></div></td><td><b>'+fmt(p.price)+'</b><div class="'+(p.change1>=0?"green":"red")+'">'+pct(p.change1)+'</div></td><td>'+fmt(p.liq)+'</td><td>'+fmt(p.vol24)+'</td><td class="score">'+p.score+'</td><td><span class="signal '+p.signal.replace(" ","-")+'">'+p.signal+'</span></td></tr>').join("")||'<tr><td colspan="6" class="empty">No tokens match these filters.</td></tr>';
 $("tokenRows").querySelectorAll("tr[data-key]").forEach(tr=>tr.addEventListener("click",()=>{const [c,...addr]=tr.dataset.key.split(":");const p=state.pairs.find(x=>x.chain===c&&x.address===addr.join(":"));if(p)selectToken(p)}));
}
function selectToken(p){
 state.selected=p;$("selectedName").textContent=p.name+" ("+p.symbol+")";$("selectedMeta").textContent=p.chain.toUpperCase()+" · "+p.address.slice(0,8)+"…"+p.address.slice(-7);
 const pair=p.pairAddress,slug=p.chain==="ethereum"?"ethereum":p.chain;
 $("chart").innerHTML=pair?'<iframe title="Live DexScreener chart" loading="lazy" src="https://dexscreener.com/'+encodeURIComponent(slug)+'/'+encodeURIComponent(pair)+'?embed=1&theme=dark&trades=0&info=0"></iframe>':'<div class="chart-empty">Chart not available for this pair.</div>';
 $("selectedMetrics").innerHTML=[["MARKET CAP",fmt(p.marketCap)],["LIQUIDITY",fmt(p.liq)],["VOLUME 1H",fmt(p.vol1)],["VOLUME 24H",fmt(p.vol24)],["BUY PRESSURE",Math.round(p.buyRatio*100)+"%"],["AI SCORE",p.score+"/100"]].map(x=>'<div class="metric"><small>'+x[0]+'</small><b>'+x[1]+'</b></div>').join("");
 $("reasons").innerHTML='<div class="reason"><b>'+p.signal+'</b> · '+(p.signal==="BUY"?"Positive momentum setup; review risk before acting.":p.signal==="SELL"?"Weakening short-term trend; review exposure.":p.signal==="HIGH RISK"?"Risk filters triggered; avoid treating this as a safe entry.":"Mixed conditions; wait for clearer confirmation.")+'</div>'+p.reasons.map(r=>'<div class="reason">'+esc(r)+'</div>').join("");
 $("tokenLinks").innerHTML='<a target="_blank" rel="noopener" href="'+esc(p.url)+'">Open DexScreener ↗</a><a target="_blank" rel="noopener" href="'+(p.chain==="solana"?"https://solscan.io/token/":"https://etherscan.io/token/")+encodeURIComponent(p.address)+'">Explorer ↗</a>';
 render();checkSecurity(p);
}
async function checkSecurity(p){
 $("securityBadge").className="badge neutral";$("securityBadge").textContent="CHECKING";$("securityResults").innerHTML='<div class="security-item"><span>Provider</span><b>Requesting available contract checks…</b></div>';
 let items=[],risk=0;
 try{
  if(p.chain==="solana"){
   const d=await get("https://api.rugcheck.xyz/v1/tokens/"+encodeURIComponent(p.address)+"/report/summary"),score=Number(d.score||0),markets=Array.isArray(d.markets)?d.markets:[];
   items.push(["RugCheck score",String(score)]);items.push(["Mint authority",d.mintAuthority?"Present":"Not reported"]);items.push(["Freeze authority",d.freezeAuthority?"Present":"Not reported"]);items.push(["Top holders",d.topHolders?String(d.topHolders.length):"Not supplied"]);
   if(score>500)risk+=2;else if(score>250)risk++;if(d.mintAuthority||d.freezeAuthority)risk+=2;if(markets.some(x=>x.lp?.lpLocked===false))risk+=2;items.push(["Liquidity lock","Verify in full RugCheck report"]);
  }else{
   const d=await get("https://api.gopluslabs.io/api/v1/token_security/1?contract_addresses="+encodeURIComponent(p.address)),info=d.result?.[p.address.toLowerCase()]||Object.values(d.result||{})[0]||{};
   items.push(["GoPlus honeypot",info.is_honeypot==="1"?"YES":"Not flagged / unknown"]);items.push(["Buy tax",info.buy_tax?Number(info.buy_tax)*100+"%":"Not supplied"]);items.push(["Sell tax",info.sell_tax?Number(info.sell_tax)*100+"%":"Not supplied"]);items.push(["Owner address",info.owner_address?"Present":"Not supplied"]);items.push(["Liquidity","Verify lock separately"]);
   if(info.is_honeypot==="1"||info.cannot_sell_all==="1")risk+=3;if(Number(info.buy_tax)>0.1||Number(info.sell_tax)>0.1)risk+=2;if(info.is_open_source==="0")risk++;
  }
 }catch(e){items.push(["Automated provider","Unavailable or rate-limited"]);items.push(["Manual review","Open explorer and verify contract permissions"])}
 if(p.liq<10000){items.push(["Liquidity depth","Very low — high slippage risk"]);risk+=2}if(p.flags.length)items.push(["Market warnings",p.flags.join("; ")]);
 $("securityBadge").className="badge "+(risk>=3?"bad":risk>0?"warn":"good");$("securityBadge").textContent=risk>=3?"HIGH RISK":risk>0?"CAUTION":"NO MAJOR FLAG";
 $("securityResults").innerHTML=items.map(x=>'<div class="security-item"><span>'+esc(x[0])+'</span><b>'+esc(x[1])+'</b></div>').join("");
}
function renderFlow(){
 const a=state.pairs.filter(p=>p.buys5+p.sells5>=5).sort((x,y)=>(y.vol5/Math.max(y.liq,1))-(x.vol5/Math.max(x.liq,1))).slice(0,7);
 $("flowList").innerHTML=a.map(p=>'<div class="flow-row"><div><b>'+esc(p.symbol)+' · '+esc(p.chain)+'</b><small>'+Math.round(p.buyRatio*100)+'% buy pressure · '+(p.buys5+p.sells5)+' trades / 5m</small></div><div class="flow-value '+(p.buyRatio>=.58?"green":p.buyRatio<=.42?"red":"")+'">'+fmt(p.vol5)+'<small>5m volume</small></div></div>').join("")||'<div class="empty">No unusual short-term flow detected.</div>';
}
function renderTrending(){
 const a=[...state.pairs].sort((x,y)=>y.score-x.score).slice(0,8);
 $("trendingList").innerHTML=a.map(p=>'<div class="compact-row"><div><b>'+esc(p.symbol)+' <span class="chain-tag">'+esc(p.chain)+'</span></b><small>'+esc(p.name)+' · '+fmt(p.liq)+' liquidity</small></div><div class="flow-value">'+p.score+'/100<small class="'+(p.change1>=0?"green":"red")+'">'+pct(p.change1)+'</small></div></div>').join("")||'<div class="empty">No trending tokens yet.</div>';
}
function addAlert(p,label){
 const item={name:p.name,symbol:p.symbol,chain:p.chain,signal:label,score:p.score,time:new Date()};state.alerts.unshift(item);state.alerts=state.alerts.slice(0,30);
 $("alertList").innerHTML=state.alerts.map(a=>'<div class="compact-row"><div><b>'+esc(a.symbol)+' · '+esc(a.signal)+'</b><small>'+esc(a.chain)+' · Score '+a.score+'</small></div><div class="flow-value"><small>'+a.time.toLocaleTimeString()+'</small></div></div>').join("");
 if("Notification"in window&&Notification.permission==="granted")new Notification("FOMOAI · "+label,{body:item.symbol+" ("+item.chain+") score "+item.score+"/100"});
}
$("alertsBtn").addEventListener("click",async()=>{if(!("Notification"in window)){alert("This browser does not support desktop notifications.");return}const p=await Notification.requestPermission();$("alertsBtn").textContent=p==="granted"?"Alerts enabled":p==="denied"?"Alerts blocked":"Enable alerts"});
$("refreshBtn").addEventListener("click",load);$("search").addEventListener("input",render);["chain","signal","sort"].forEach(id=>$(id).addEventListener("change",render));
$("clearAlerts").addEventListener("click",()=>{$("alertList").innerHTML='<div class="empty">No alerts yet.</div>';state.alerts=[]});
load();setInterval(load,20000);