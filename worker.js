const POSITIONS_KEY = "positions";
const SUB_PREFIX = "sub:";
const STATE_PREFIX = "state:";
const ALLOWED = new Set(["ENEL.MI","LDO.MI","BC.MI"]);
const APP_ORIGIN = "https://damdau-ctrl.github.io";
const NAMES = {"ENEL.MI":"Enel","LDO.MI":"Leonardo","BC.MI":"Brunello Cucinelli"};
const json = (obj,status=200)=>new Response(JSON.stringify(obj),{status,headers:{"content-type":"application/json; charset=utf-8","access-control-allow-origin":APP_ORIGIN,"access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"Content-Type"}});
const b64u = b=>btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
const unb64u = s=>Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")+"===".slice((s.length+3)%4)),c=>c.charCodeAt(0));
const concat=(...a)=>{const n=a.reduce((s,x)=>s+x.length,0),o=new Uint8Array(n);let p=0;for(const x of a){o.set(x,p);p+=x.length;}return o;};
async function sha256(data){return new Uint8Array(await crypto.subtle.digest("SHA-256",data));}
async function hmac(key,data){const k=await crypto.subtle.importKey("raw",key,{name:"HMAC",hash:"SHA-256"},false,["sign"]);return new Uint8Array(await crypto.subtle.sign("HMAC",k,data));}
async function hkdf(ikm,salt,info,len){const prk=await hmac(salt,ikm);let t=new Uint8Array(0),out=new Uint8Array(0),i=1;while(out.length<len){t=await hmac(prk,concat(t,info,new Uint8Array([i++])));out=concat(out,t);}return out.slice(0,len);}
function derToJose(sig){ // WebCrypto ECDSA returns IEEE-P1363 in Workers; retain raw if 64 bytes.
  const b=new Uint8Array(sig); if(b.length===64)return b;
  throw new Error("Formato firma ECDSA non supportato");
}
async function vapidToken(endpoint,env){
  const u=new URL(endpoint), now=Math.floor(Date.now()/1000);
  const header=b64u(new TextEncoder().encode(JSON.stringify({typ:"JWT",alg:"ES256"})));
  const claims=b64u(new TextEncoder().encode(JSON.stringify({aud:u.origin,exp:now+3600,sub:"mailto:alerts@portafoglio-pro.invalid"})));
  const input=header+"."+claims;
  const jwk={kty:"EC",crv:"P-256",x:b64u(unb64u(env.VAPID_PUBLIC).slice(1,33)),y:b64u(unb64u(env.VAPID_PUBLIC).slice(33,65)),d:env.VAPID_PRIVATE,ext:true};
  const key=await crypto.subtle.importKey("jwk",jwk,{name:"ECDSA",namedCurve:"P-256"},false,["sign"]);
  const sig=derToJose(await crypto.subtle.sign({name:"ECDSA",hash:"SHA-256"},key,new TextEncoder().encode(input)));
  return input+"."+b64u(sig);
}
async function encryptPush(subscription,payload){
  const clientPub=unb64u(subscription.keys.p256dh), auth=unb64u(subscription.keys.auth);
  const clientKey=await crypto.subtle.importKey("raw",clientPub,{name:"ECDH",namedCurve:"P-256"},false,[]);
  const serverPair=await crypto.subtle.generateKey({name:"ECDH",namedCurve:"P-256"},true,["deriveBits"]);
  const serverPub=new Uint8Array(await crypto.subtle.exportKey("raw",serverPair.publicKey));
  const shared=new Uint8Array(await crypto.subtle.deriveBits({name:"ECDH",public:clientKey},serverPair.privateKey,256));
  const ikm=await hkdf(shared,auth,concat(new TextEncoder().encode("WebPush: info\0"),clientPub,serverPub),32);
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const cek=await hkdf(ikm,salt,new TextEncoder().encode("Content-Encoding: aes128gcm\0"),16);
  const nonce=await hkdf(ikm,salt,new TextEncoder().encode("Content-Encoding: nonce\0"),12);
  const aes=await crypto.subtle.importKey("raw",cek,{name:"AES-GCM"},false,["encrypt"]);
  const plain=concat(new TextEncoder().encode(JSON.stringify(payload)),new Uint8Array([2]));
  const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv:nonce,tagLength:128},aes,plain));
  const rs=new Uint8Array([0,0,16,0]); // 4096-byte record size
  return concat(salt,rs,new Uint8Array([serverPub.length]),serverPub,encrypted);
}
async function sendPush(sub,payload,env){
  const token=await vapidToken(sub.endpoint,env);
  const body=await encryptPush(sub,payload);
  const r=await fetch(sub.endpoint,{method:"POST",headers:{
    "Authorization":`vapid t=${token}, k=${env.VAPID_PUBLIC}`,
    "Content-Encoding":"aes128gcm","Content-Type":"application/octet-stream",
    "TTL":"1800","Urgency":"high"
  },body});
  if(!r.ok) throw new Error("Push endpoint HTTP "+r.status);
}
async function quote(symbol){
  const url=`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1m&includePrePost=false`;
  const r=await fetch(url,{headers:{"User-Agent":"Mozilla/5.0 PortafoglioProAlerts/1.0"},cf:{cacheTtl:0,cacheEverything:false}});
  if(!r.ok) throw new Error(symbol+" Yahoo HTTP "+r.status);
  const j=await r.json(), m=j?.chart?.result?.[0]?.meta;
  if(!m) throw new Error(symbol+" nessun dato Yahoo");
  const price=Number(m.regularMarketPrice), prev=Number(m.chartPreviousClose||m.previousClose);
  if(!(price>0)) throw new Error(symbol+" prezzo non valido");
  return {price,change:prev>0?(price/prev-1)*100:null,providerTime:Number(m.regularMarketTime||0)};
}
async function check(env){
  const positions=await env.PORTFOLIO_KV.get(POSITIONS_KEY,"json");
  if(!positions?.length) return {ok:true,checked:0,reason:"Nessuna posizione configurata"};
  const subsList=await env.PORTFOLIO_KV.list({prefix:SUB_PREFIX});
  const subs=[];
  for(const k of subsList.keys){const s=await env.PORTFOLIO_KV.get(k.name,"json");if(s)subs.push({key:k.name,sub:s});}
  if(!subs.length) return {ok:true,checked:0,reason:"Nessun iPhone registrato"};
  const results=[];
  for(const p of positions){
    if(!ALLOWED.has(p.symbol) || !(p.stop>0) || !(p.target>0)) continue;
    try{
      const q=await quote(p.symbol);
      const age=q.providerTime?Date.now()/1000-q.providerTime:null;
      const stale=age!==null && age>1800;
      const conditions=[];
      if(q.price<=p.stop) conditions.push(["STOP","STOP raggiunto",`Prezzo €${q.price.toFixed(2)} sotto lo stop €${p.stop.toFixed(2)}.`]);
      if(q.price>=p.target) conditions.push(["TARGET","Target raggiunto",`Prezzo €${q.price.toFixed(2)} sopra il target €${p.target.toFixed(2)}.`]);
      if(q.price>p.stop && q.price<=p.stop*1.02) conditions.push(["NEAR_STOP","Stop vicino",`Prezzo €${q.price.toFixed(2)}: distanza dallo stop €${p.stop.toFixed(2)} inferiore al 2%.`]);
      if(q.price<p.target && q.price>=p.target*0.97) conditions.push(["NEAR_TARGET","Target vicino",`Prezzo €${q.price.toFixed(2)}: distanza dal target €${p.target.toFixed(2)} inferiore al 3%.`]);
      if(q.change!==null && Math.abs(q.change)>=3) conditions.push(["MOVE3","Movimento giornaliero",`Variazione giornaliera ${q.change.toFixed(2)}%.`]);
      const stateKey=STATE_PREFIX+p.symbol;
      const old=await env.PORTFOLIO_KV.get(stateKey,"json")||{};
      const active=conditions.map(c=>c[0]);
      const fresh=conditions.filter(c=>!old[c[0]]);
      await env.PORTFOLIO_KV.put(stateKey,JSON.stringify(Object.fromEntries(active.map(k=>[k,true]))));
      if(fresh.length){
        for(const {key,sub} of subs){
          for(const c of fresh){
            const ageText=stale?" Dato Yahoo potenzialmente ritardato.":"";
            try{await sendPush(sub,{title:`${p.name}: ${c[1]}`,body:c[2]+ageText,tag:`${p.symbol}-${c[0]}`,url:"/"},env);}
            catch(e){if(String(e).includes("404")||String(e).includes("410")) await env.PORTFOLIO_KV.delete(key);throw e;}
          }
        }
      }
      results.push({symbol:p.symbol,price:q.price,change:q.change,alerts:fresh.length,providerTime:q.providerTime,stale});
    }catch(e){console.error("Quote/alert error",p.symbol,e);results.push({symbol:p.symbol,error:String(e)});}
  }
  return {ok:true,checked:results.length,results};
}
export default {
  async fetch(request,env){
    const u=new URL(request.url);
    if(request.method==="OPTIONS") return new Response(null,{headers:{"access-control-allow-origin":APP_ORIGIN,"access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"Content-Type","vary":"Origin"}});
    if(request.method==="POST" && request.headers.get("Origin")!==APP_ORIGIN) return json({error:"Origin non autorizzata"},403);
    if(u.pathname==="/health") return json({ok:true,worker:"portafoglio-pro-alerts",cron:"*/5 * * * *"});
    if(u.pathname==="/vapid-public") return json({publicKey:env.VAPID_PUBLIC||""});
    if(u.pathname==="/subscribe"&&request.method==="POST"){
      const sub=await request.json();if(!sub.endpoint||!sub.keys?.p256dh||!sub.keys?.auth)return json({error:"Subscription non valida"},400);
      await env.PORTFOLIO_KV.put(SUB_PREFIX+await sha256(new TextEncoder().encode(sub.endpoint)).then(b64u),JSON.stringify(sub));
      return json({ok:true});
    }
    if(u.pathname==="/unsubscribe"&&request.method==="POST"){
      const {endpoint}=await request.json();if(endpoint)await env.PORTFOLIO_KV.delete(SUB_PREFIX+b64u(await sha256(new TextEncoder().encode(endpoint))));
      return json({ok:true});
    }
    if(u.pathname==="/config"&&request.method==="POST"){
      const body=await request.json();
      const positions=(body.positions||[]).filter(p=>ALLOWED.has(p.symbol)&&Number(p.stop)>0&&Number(p.target)>0).map(p=>({symbol:p.symbol,name:NAMES[p.symbol],stop:Number(p.stop),target:Number(p.target)}));
      if(positions.length!==3)return json({error:"Servono esattamente i tre titoli Enel, Leonardo e Cucinelli"},400);
      await env.PORTFOLIO_KV.put(POSITIONS_KEY,JSON.stringify(positions));
      return json({ok:true,positions:positions.map(p=>p.symbol)});
    }
    if(u.pathname==="/test"&&request.method==="POST"){
      const list=await env.PORTFOLIO_KV.list({prefix:SUB_PREFIX});
      for(const k of list.keys){const s=await env.PORTFOLIO_KV.get(k.name,"json");if(s)await sendPush(s,{title:"Portafoglio Pro",body:"Notifiche push configurate correttamente.",tag:"test-push",url:"/"},env);}
      return json({ok:true,devices:list.keys.length});
    }
    if(u.pathname==="/run-check"&&request.method==="POST") return json(await check(env));
    return json({error:"Not found"},404);
  },
  async scheduled(event,env,ctx){ctx.waitUntil(check(env));}
};
