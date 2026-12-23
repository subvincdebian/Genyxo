// Synthetic end-to-end HTTP probe with normal TLS validation; not a real browser/OS-vault test.
const assert = require("node:assert/strict");
const { createHash, randomBytes } = require("node:crypto");
const { once } = require("node:events");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");

const origin = "https://127.0.0.1:38443";
const root = "/auth/native";
const random = () => randomBytes(32).toString("base64url");
const value = (body, key) =>
  new RegExp('name="' + key + '" value="([A-Za-z0-9_-]{43})"').exec(body)?.[1];
let stage = "configuration";

function exchangeHttp(url, method, body, headers, tlsCA) {
  const parsed = new URL(url);
  if (parsed.hostname !== "127.0.0.1" || parsed.username || parsed.password ||
      parsed.search || parsed.hash ||
      (parsed.protocol === "https:" ? parsed.origin !== origin :
        parsed.protocol !== "http:" || parsed.pathname !== "/oauth/native/callback")) {
    throw new Error("not a lab URL");
  }
  const bank = parsed.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const rq = bank.request(parsed, {
      method, agent: false, ...(tlsCA ? {ca:tlsCA,rejectUnauthorized:true} : {}),
      headers:{...headers,...(body ? {"Content-Length": Buffer.byteLength(body)} : {})},
    }, res => {
      let text="";
      const chunks=[];
      res.setEncoding("utf8");
      res.on("data", chunk => {
        text+=chunk;
        chunks.push(chunk);
        if (text.length > 32_768) rq.destroy(new Error("oversized lab response"));
      });
      res.on("end",()=>resolve({status:res.statusCode, headers:res.headers, text, chunks}));
      res.on("error",reject);
    });
    rq.on("error",reject);
    rq.setTimeout(4000,()=>rq.destroy(new Error("lab request timeout")));
    rq.end(body);
  });
}

async function run() {
  if (process.argv.length!==3) throw new Error("explicit lab CA required");
  const ca=fs.readFileSync(process.argv[2]);
  const req=(method,path,body,headers={})=>exchangeHttp(origin+path,method,body,headers,ca);
  const json=(path,dto,headers={})=>req("POST",path,JSON.stringify(dto),{"Content-Type":"application/json",...headers});
  const form=(path,dto,cookie)=>req("POST",path,new URLSearchParams(dto).toString(),
    {"Content-Type":"application/x-www-form-urlencoded",Cookie:cookie,Origin:origin});
  const verifier=random(), state=random();
  let captured;
  const callback=http.createServer((req,res)=>{
    void (async()=>{
      if(req.method!=="POST" || req.url!=="/oauth/native/callback" || req.headers.origin!==origin ||
          req.headers.host!==`127.0.0.1:${callback.address().port}` ||
          req.headers["content-type"]!=="application/x-www-form-urlencoded") {
        res.writeHead(400).end();
        return;
      }
      let body="";
      for await(const chunk of req){
        body+=chunk.toString("ascii");
        if(body.length>128){res.writeHead(413).end();return;}
      }
      const fields=new URLSearchParams(body);
      if([...fields.keys()].sort().join(",")!=="code,state" || fields.get("state")!==state){
        res.writeHead(400).end();return;
      }
      captured={code:fields.get("code"),state:fields.get("state")};
      res.writeHead(204).end();
    })().catch(()=>res.writeHead(500).end());
  });
  try {
    callback.listen(0,"127.0.0.1");
    await once(callback,"listening");
    const redirect_uri=`http://127.0.0.1:${callback.address().port}/oauth/native/callback`;
    stage="pinned TLS readiness";
    assert.equal((await req("GET",root+"/lab-health")).status,200);
    stage="native PKCE start";
    const init={client_id:"genyxo-desktop",redirect_uri,state,code_challenge:createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method:"S256"};
    const start=await json(root+"/start",init);
    assert.equal(start.status,201);
    const {browser_url,verification_code}=JSON.parse(start.text);
    const url=new URL(browser_url);
    assert(url.origin===origin && !url.search && !url.hash && !url.username && !url.password);
    assert(/^\/auth\/native\/browser\/[A-Za-z0-9_-]{43}$/.test(url.pathname));
    assert(/^\d{8}$/.test(verification_code));
    assert(!browser_url.includes(state) && !browser_url.includes(verifier));
    stage="real synthetic Account login";
    const page=await req("GET",url.pathname);
    assert.equal(page.status,200);
    assert(page.text.includes(verification_code));
    const cookie=page.headers["set-cookie"]?.[0]?.split(";")[0];
    assert(cookie?.startsWith("__Secure-gx_lab_browser=") && value(page.text,"csrf"));
    const login=await form(url.pathname+"/login",{csrf:value(page.text,"csrf")},cookie);
    assert.equal(login.status,303);
    assert.equal(login.headers.location,url.pathname);
    stage="explicit approval and callback framing";
    const decision=await req("GET",url.pathname,null,{Cookie:cookie});
    assert.equal(decision.status,200);
    assert(decision.text.includes(verification_code));
    const allow=await form(url.pathname+"/decision",{csrf:value(decision.text,"csrf"),decision:"approve"},cookie);
    assert.equal(allow.status,200);
    assert(allow.text.includes(`<form method="post" action="${redirect_uri}">`));
    assert(allow.text.includes('name="state" value="'+state+'"'));
    assert(!allow.text.includes(verifier));
    const formBody=new URLSearchParams({code:value(allow.text,"code"),state:value(allow.text,"state")}).toString();
    assert.equal((await exchangeHttp(redirect_uri,"POST",formBody,
      {"Content-Type":"application/x-www-form-urlencoded",Origin:origin})).status,204);
    assert(captured?.state===state && /^[A-Za-z0-9_-]{43}$/.test(captured?.code??""));
    stage="Account exchange and Redis one-time grant";
    const dto={grant_type:"authorization_code",client_id:init.client_id,redirect_uri,
      code:captured.code,state:captured.state,code_verifier:verifier};
    assert.equal((await json(root+"/exchange",{...dto,code_verifier:random()})).status,400);
    const tokenResult=await json(root+"/exchange",dto);
    assert.equal(tokenResult.status,200);
    const token=JSON.parse(tokenResult.text);
    assert(token.token_type==="Bearer" && /^gx-lab-native\.[A-Za-z0-9_-]{43}$/.test(token.access_token) &&
      Number.isSafeInteger(token.expires_in) && token.expires_in>0);
    const headers={Authorization:"Bearer "+token.access_token};
    assert.equal((await json(root+"/exchange",dto)).status,400);
    stage="native session";
    const before=await req("GET",root+"/session",null,headers);
    assert.equal(before.status,200);
    const profile=JSON.parse(before.text);
    assert(Number.isSafeInteger(profile.account_id) && profile.account_id>0 && /^lab-native:/.test(profile.session_id));
    stage="authenticated P04 deterministic SSE through the same TLS relay";
    const chat={message:"Synthetic native lab stream probe",model:"lab-deterministic",clientRequestId:"probe-"+random()};
    assert.equal((await json("/chat/stream",chat)).status,401);
    const stream=await json("/chat/stream",chat,headers);
    assert.equal(stream.status,200);
    assert.match(stream.headers["content-type"],/^text\/event-stream/);
    let pending="";
    const frames=[];
    for(const [chunkId,chunk] of stream.chunks.entries()){
      pending+=chunk;
      for(let i;(i=pending.indexOf("\n\n"))!==-1;){
        const frame=pending.slice(0,i);
        pending=pending.slice(i+2);
        assert(frame.startsWith("data: "));
        frames.push({chunkId,value:JSON.parse(frame.slice(6))});
      }
    }
    assert.equal(pending,"");
    const first=frames.find(f=>typeof f.value.token==="string" && f.value.token.length>0);
    const done=frames.filter(f=>f.value.status==="done");
    assert(first && done.length===1 && first.chunkId<done[0].chunkId);
    assert.equal(done[0].value.creditBalance,0);
    assert(Number.isSafeInteger(done[0].value.messageId) && done[0].value.messageId>0);
    stage="native revoke";
    assert.equal((await json(root+"/revoke",{},headers)).status,204);
    assert.equal((await req("GET",root+"/session",null,headers)).status,401);
    assert.equal((await json("/chat/stream",{...chat,clientRequestId:"revoked-"+random()},headers)).status,401);
    console.info("PASS: pinned HTTPS portal, real synthetic Account login, localhost POST callback, PKCE, Redis one-time exchange and native revoke (browser simulated)");
    console.info("PASS: P04 fixture rejected missing/revoked bearer, observed token before done across TLS relay, no real provider or credits");
  } finally {
    callback.closeAllConnections();
    await new Promise(resolve=>callback.close(()=>resolve()));
  }
}
run().catch(()=>{
  console.error("Native sidecar smoke failed at "+stage+".");
  process.exitCode=1;
});
