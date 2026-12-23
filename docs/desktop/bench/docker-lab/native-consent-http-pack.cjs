/* Build a single disposable stdin probe. Shipping app files are read only.
   No source credential, container secret, Docker env/config or private records are included. */
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const ts = require(path.resolve("node_modules/typescript"));
const bench = __dirname;
const postgres = process.argv.includes("--pg-history");
const pack = {};
const auth = "auth/native-desktop/";
const chat = "chat/native-reconciliation/";
const backend = [
  "profile/native-account-profile.module","profile/profile-usage","chat/pricing.service","chat/routing/model-router","chat/dto/stream-message.dto",
  ...["native-http.module","native-login","native-personal-history-gate","native-profile-gate","real-native-account.module",
    "real-native-account-sessions","lab-account-sessions","real-native-ingress","real-native-redis"].map(n=>auth+n),
  ...["native-product-models.module","native-model-catalog","native-personal-history-app.module","native-conversation-detail.module","native-conversation-detail",
    "native-recent-conversations","request-status"].map(n=>chat+n),
];
const web = {
  site:"apps/web/src/fsd/shared/config/site.ts", proof:"apps/web/src/fsd/shared/server/native-ingress-proof.ts",
  proxy:"apps/web/src/fsd/shared/server/backend-proxy.ts", route:"apps/web/app/api/[[...path]]/route.ts",
  handoff:"apps/web/src/fsd/shared/server/native-handoff-policy.ts",
  decision:"apps/web/app/api/auth/native/browser/[locator]/decision/route.ts",
};
function compile(fileName){
  const r=ts.transpileModule(fs.readFileSync(fileName,"utf8"),{fileName,reportDiagnostics:true,
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,
      esModuleInterop:true,experimentalDecorators:true,emitDecoratorMetadata:true}});
  assert.equal(r.diagnostics?.length||0,0);
  return r.outputText;
}
if(postgres)backend.push("profile/native-display-name","profile/native-display-name.module","database/postgres/1710000000000-PostgresBaseline","database/migrations/1791936000018-AddMissingAuditIndexes","database/migrations/1791936000019-EnterpriseMultitenancyAndRls");
for(const id of backend)pack["dist/"+id]=compile("apps/backend/src/"+id+".ts");
for(const [id,file] of Object.entries(web))pack["web/"+id]=compile(file);
const helper=fs.readFileSync(path.join(bench,"native-personal-history-smoke.cjs"),"utf8");
const probe=fs.readFileSync(path.join(bench,postgres?"native-personal-history-pg.cjs":"real-native-account-smoke.cjs"),"utf8");
const runtime=function(bundle,help,main){
  const path=require("node:path"),assert=require("node:assert/strict");
  const req=require("node:module").createRequire;
  const root=process.cwd();
  assert.equal(root,"/app/apps/backend"); assert.equal(process.argv[2],"--web-http");
  assert.equal(process.env.GENYXO_NATIVE_LAB,"1"); assert.equal(process.env.NODE_ENV,"test");
  const cache=new Map();
  function resolve(id,parent){
    const absolute=path.resolve(path.dirname(parent),id);
    const key=path.relative(root,absolute);
    if(!id.startsWith(".")||!Object.hasOwn(bundle,key))return req(parent)(id);
    if(cache.has(key))return cache.get(key).exports;
    const module={exports:{}};cache.set(key,module);
    const file=absolute+".js";
    new Function("exports","require","module",bundle[key])(module.exports,
      dep=>resolve(dep,file), module);
    return module.exports;
  }
  const parent=path.join(root,"genyxo-qa.js");
  const h={exports:{}};
  new Function("module","require",help)(h,req(parent));
  function webHttp(worker,bffKey){
    const env={BACKEND_URL:worker,GENYXO_NATIVE_BFF_KEY:bffKey,NODE_ENV:"test"};
    const imports=new Map([["node:crypto",require("node:crypto")]]);
    const load=(key)=>{
      const exports={};
      new Function("exports","require","process","fetch",bundle["web/"+key])(exports,id=>{
        assert(imports.has(id),"unrecognized web smoke dependency");return imports.get(id);
      },{env},(url,opts)=>{
        assert.equal(new URL(url).origin,worker);
        return fetch(url,opts);
      });
      return exports;
    };
    imports.set("@/shared/config/site",load("site"));
    imports.set("./native-ingress-proof",load("proof"));
    imports.set("@/shared/server/backend-proxy",load("proxy"));
    imports.set("@/shared/server/native-handoff-policy",load("handoff"));
    const route=load("route"),decision=load("decision");
    async function send(method,path,body,h={}){
      assert(path.startsWith("/auth/native/"));assert(!path.includes("?"));
      const req=new Request("https://genyxo.com/api"+path,{
        method,headers:{host:"genyxo.com",...h},
        body,...(body instanceof ReadableStream ? {duplex:"half"} : {}),signal:AbortSignal.timeout(5000)
      });
      const resp=await (path.endsWith("/decision")?decision:route)[method](req);
      const payload=await resp.text();
      return {statusCode:resp.status,headers:Object.fromEntries(resp.headers),payload,json:()=>JSON.parse(payload)};
    }
    return {
      get:(p,h)=>send("GET",p,undefined,h),
      post:(p,b,h)=>send("POST",p,JSON.stringify(b),{"content-type":"application/json",...h}),
      chunks:(p,body,h)=>send("POST",p,body,{"content-type":"application/json",...h}),
      form:(p,b,cookie)=>send("POST",p,new URLSearchParams(b).toString(),{"content-type":"application/x-www-form-urlencoded",
        origin:"https://genyxo.com",cookie,"sec-fetch-site":"same-origin"})
    };
  }
  new Function("require","makeWebHttp","historyProbe",main)(id=>resolve(id,parent),webHttp,h.exports);
};
process.stdout.write("("+runtime.toString()+")("+[pack,helper,probe].map(JSON.stringify).join(",")+");");
