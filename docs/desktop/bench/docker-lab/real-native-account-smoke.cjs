// Separate synthetic process only. Run via docker exec -i in the named no-port lab sidecar.
const assert = require("node:assert/strict");
const { createHash, randomBytes } = require("node:crypto");
const { Global, Module, VERSION_NEUTRAL, VersioningType } = require("@nestjs/common");
const { NestFactory } = require("@nestjs/core");
const { ConfigModule } = require("@nestjs/config");
const { JwtService } = require("@nestjs/jwt");
const { RedisService } = require("@liaoliaots/nestjs-redis");
const { FastifyAdapter } = require("@nestjs/platform-fastify");
const { DataSource } = require("typeorm");
const Redis = require("ioredis");
const { User } = require("./dist/users/user.entity");
const { EmailService } = require("./dist/email/email.service");
const { RedisCacheService } = require("./dist/common/redis-cache.service");
const {
  CANONICAL_NATIVE_ACCOUNT_ORIGIN: origin,
  RealNativeAccountModule,
} = require("./dist/auth/native-desktop/real-native-account.module");

const root = "/auth/native";
const nonce = () => randomBytes(32).toString("base64url");
const overHttp = process.argv[2] === "--web-http";
const guarded = overHttp || process.argv[2] === "--guarded-app";
const field = (key, body) =>
  new RegExp('name="' + key + '" value="([A-Za-z0-9_-]{43})"').exec(body)?.[1];
let stage = "isolated environment";

async function run() {
  const env = process.env;
  assert(
    env.GENYXO_NATIVE_LAB === "1" && env.NODE_ENV === "test" && env.DB_TYPE === "mysql" &&
    env.MYSQLHOST === "mysql" && env.MYSQLDATABASE === "genyxo_desktop_lab" &&
    env.MYSQLUSER === "genyxo_lab" && env.REDISHOST === "redis" && !env.REDIS_URL &&
    !env.DATABASE_URL && !env.VERCEL && !env.MYSQL_TIDB_HOST && !env.MYSQL_REPLICA_HOST,
  );
  const db = new DataSource({
    type:"mysql",host:"mysql",port:3306,username:"genyxo_lab",password:env.LAB_MYSQL_PASSWORD,
    database:"genyxo_desktop_lab",timezone:"Z",logging:false,synchronize:false,migrationsRun:false,
    entities:[process.cwd()+"/dist/**/*.entity.js"],
  });
  const redis = new Redis({
    host:"redis",port:6379,password:env.LAB_REDIS_PASSWORD,lazyConnect:true,
    connectTimeout:2500,commandTimeout:1500,retryStrategy:()=>null,maxRetriesPerRequest:0,
  });
  redis.on("error",()=>{});
  const scope = "real-native-probe:" + randomBytes(24).toString("hex") + ":";
  const ownedKeys = new Set();
  function probeKey(localKey) {
    assert(/^genyxo:account:real-native:v1:[A-Za-z0-9:_-]+$/.test(localKey));
    const key = scope+localKey;
    ownedKeys.add(key);
    return key;
  }
  // Extra unique test-only prefix. Don't touch the running sidecar's lab
  // keys, production Account state or any other user's Redis namespace.
  const store = {
    ping(){return redis.ping();},
    get(key){return redis.get(probeKey(key));},
    set(key,...args){return redis.set(probeKey(key),...args);},
    eval(script,keyCount,key,...args){
      assert.equal(keyCount,1);
      return redis.eval(script,1,probeKey(key),...args);
    },
  };
  const apps=[];
  let fixture;
  const internal=(path,options)=>fetch("http://backend:3000"+path,{
    ...options,redirect:"error",signal:AbortSignal.timeout(4000),
  });
  const cleanup=async()=>{
    await Promise.allSettled(apps.map(app=>app.close()));
    let incomplete=false;
    if(redis.status==="ready") {
      for(const key of ownedKeys) {
        assert(key.startsWith(scope));
        try { await redis.del(key); } catch { incomplete=true; }
      }
    } else if(ownedKeys.size) incomplete=true;
    redis.disconnect();
    if(db.isInitialized) {
      try { if(fixture) await db.getRepository(User).delete(fixture); }
      catch { incomplete=true; }
      try { await db.destroy(); } catch { incomplete=true; }
    }
    if(incomplete)throw new Error("probe_cleanup_incomplete");
  };

  try {
    stage="private MySQL/Redis fixture";
    await db.initialize();
    const dbname=await db.query("SELECT DATABASE() AS name");
    assert.equal(dbname[0]?.name,"genyxo_desktop_lab");
    await redis.connect();
    assert.equal(await redis.ping(),"PONG");
    const userRepo=db.getRepository(User);
    const email="real-native-probe-"+randomBytes(8).toString("hex")+"@example.invalid";
    const password=nonce();
    const user=await userRepo.save(userRepo.create({email,password,name:"Disposable real-native proof",isEmailVerified:true,credits:87}));
    fixture={id:user.id,email};
    stage="ordinary lab Account web cookie";
    const signedIn=await internal("/auth/login",{
      method:"POST",headers:{"Content-Type":"application/json",Origin:"http://127.0.0.1:3001"},
      body:JSON.stringify({email,password}),
    });
    stage="ordinary lab Account login HTTP "+signedIn.status;
    assert(signedIn.ok);
    const setCookie=signedIn.headers.getSetCookie().find(s=>s.startsWith("gx_session="));
    assert(setCookie && /;\s*HttpOnly\b/i.test(setCookie));
    const cookie=setCookie.split(";")[0];
    await signedIn.body?.cancel();

    stage="explicitly isolated real-native replicas";
    const opts={
      realNativeAccount:true,consentIngress:"verified-canonical-site-bff",origin,
      jwt:new JwtService({secret:env.LAB_JWT_SECRET}),primaryAccount:db,redis:store,
      consentCsrfKey:randomBytes(32),
    };
    const ingress = randomBytes(32);
    const appEnv = {
      ...env,FRONTEND_URL:origin,JWT_SECRET:env.LAB_JWT_SECRET,
      ...(overHttp ? {GENYXO_NATIVE_CONVERSATION_DETAIL:"1",GENYXO_NATIVE_PROFILE_USAGE:"1"} : {}),
      GENYXO_REAL_NATIVE_ACCOUNT:"1",
      GENYXO_REAL_NATIVE_ACCOUNT_INGRESS:"verified-canonical-site-bff",
      GENYXO_NATIVE_BFF_KEY:ingress.toString("base64url"),
      GENYXO_REAL_NATIVE_ACCOUNT_CSRF_KEY_BASE64URL:opts.consentCsrfKey.toString("base64url"),
    };
    class DisposableAccountInfra {}
    Global()(DisposableAccountInfra);
    Module({
      imports:[ConfigModule.forRoot({ignoreEnvFile:true,isGlobal:true,load:[()=>({
        JWT_SECRET:env.LAB_JWT_SECRET,
        GOOGLE_CLIENT_ID:"disposable-no-provider",GOOGLE_CLIENT_SECRET:"disposable-no-provider",
        FACEBOOK_APP_ID:"disposable-no-provider",FACEBOOK_APP_SECRET:"disposable-no-provider",
      })]})],
      providers:[
        {provide:DataSource,useValue:db},
        {provide:RedisService,useValue:{getOrThrow:()=>store}},
        {provide:EmailService,useValue:{
          sendVerificationEmail(){throw new Error("no_email_in_native_disposable_probe");},
          sendPasswordResetEmail(){throw new Error("no_email_in_native_disposable_probe");},
        }},
        RedisCacheService,
      ],
      exports:[DataSource,RedisService,EmailService,RedisCacheService],
    })(DisposableAccountInfra);
    const proof=(method,path)=>{
      const epoch=String(Math.floor(Date.now()/1000));
      const signature=require("node:crypto").createHmac("sha256",ingress)
        .update(method+"\n/api"+path+"\n"+epoch).digest("base64url");
      return epoch+"."+signature;
    };
    const routed=async()=>{
      class SmokeApp {}
      const account = guarded && RealNativeAccountModule.registerFromApp(appEnv);
      Module({imports:guarded
        ? [DisposableAccountInfra, ...(overHttp
          ? [require("./dist/chat/native-reconciliation/native-personal-history-app.module").NativePersonalHistoryAppModule.forAccount(account, appEnv),
             require("./dist/chat/native-reconciliation/native-product-models.module").NativeProductModelsModule.forAccount(account, appEnv),
             require("./dist/profile/native-account-profile.module").NativeAccountProfileModule.forAccount(account, appEnv)]
          : [account])]
        : [RealNativeAccountModule.register(opts)]})(SmokeApp);
      const adapter=new FastifyAdapter({logger:false,bodyLimit:4096});
      const app=await NestFactory.create(SmokeApp,adapter,{logger:false,abortOnError:false});
      apps.push(app);
      if(guarded)app.enableVersioning({type:VersioningType.URI,defaultVersion:[VERSION_NEUTRAL,"1"]});
      await app.init();
      const instance=adapter.getInstance();
      await instance.ready();
      const raw=(method,url,body,headers={})=>instance.inject({
        method,url,payload:body,headers:{host:"lab-account.internal","x-forwarded-host":"genyxo.com",
          ...(guarded?{"x-genyxo-native-ingress":proof(method,url)}:{}),...headers},
      });
      if (overHttp) {
        await app.listen(0,"127.0.0.1");
        const worker = await app.getUrl();
        assert.equal(new URL(worker).hostname, "127.0.0.1");
        return { raw, close: () => app.close(), ...makeWebHttp(worker, ingress.toString("base64url")) };
      }
      return {
        raw,
        get:(path,headers={})=>raw("GET",path,undefined,{"sec-fetch-mode":"cors",...headers}),
        post:(path,body,headers={})=>raw("POST",path,JSON.stringify(body),
          {"content-type":"application/json","sec-fetch-mode":"cors",...headers}),
        form:(path,body)=>raw("POST",path,new URLSearchParams(body).toString(),
          {"content-type":"application/x-www-form-urlencoded",origin,cookie,"sec-fetch-site":"same-origin"}),
      };
    };
    const [a,b]=await Promise.all([routed(),routed()]);
    if(guarded){
      assert.equal((await a.raw("GET",root+"/capabilities",undefined,{"x-genyxo-native-ingress":""})).statusCode,404);
      assert.equal((await a.raw("GET","/v1"+root+"/capabilities",undefined,
        {"x-genyxo-native-ingress":proof("GET",root+"/capabilities")})).statusCode,404);
    }
    assert.equal((await a.get(root+"/capabilities")).json().protocol,"genyxo-native-account-v1");

    stage="same-session consent and Redis PKCE replay protection";
    async function obtain(choice = "approve") {
      const verifier=nonce();
      const dto={client_id:"genyxo-desktop",redirect_uri:"http://127.0.0.1:51621/oauth/native/callback",
        state:nonce(),code_challenge:createHash("sha256").update(verifier).digest("base64url"),code_challenge_method:"S256"};
      const start=await a.post(root+"/start",dto);
      assert.equal(start.statusCode,201);
      const url=new URL(start.json().browser_url);
      assert(url.origin===origin && !url.search && !url.hash && /^\/api\/auth\/native\/browser\/[A-Za-z0-9_-]{43}$/.test(url.pathname));
      const path=url.pathname.slice(4);
      const guest=await b.get(path);
      assert(guest.statusCode===200 && guest.payload.includes('href="/sign-in"'));
      const page=await b.get(path,{cookie,"sec-fetch-mode":"navigate"});
      assert(page.statusCode===200 && page.payload.includes("Account "+user.id));
      const pageForm = [...page.payload.matchAll(/<form\b[^>]*>[\s\S]*?<\/form>/g)]
        .find(([form])=>form.includes('value="'+choice+'"'))?.[0];
      assert.equal(typeof pageForm, "string");
      const approvalBody = {csrf:field("csrf",pageForm),decision:choice};
      const approve=await a.form(path+"/decision", approvalBody, cookie);
      assert(approve.statusCode===200 && approve.payload.includes('action="'+dto.redirect_uri+'"'));
      assert.equal(approve.headers["referrer-policy"],"origin");
      assert.equal(field("state",approve.payload),dto.state);
      const exchange={grant_type:"authorization_code",client_id:dto.client_id,redirect_uri:dto.redirect_uri,
        code:field("code",approve.payload),state:dto.state,code_verifier:verifier};
      assert.equal((await b.post(root+"/exchange",{...exchange,code_verifier:nonce()})).statusCode,400);
      const results=await Promise.all([a.post(root+"/exchange",exchange),b.post(root+"/exchange",exchange)]);
      assert.deepEqual(results.map(r=>r.statusCode).sort(),[200,400]);
      const token=results.find(r=>r.statusCode===200).json();
      assert(/^gx-native\.[A-Za-z0-9_-]{43}$/.test(token.access_token) && token.expires_in>0 && token.expires_in<=900);
      return {authorization:"Bearer "+token.access_token};
    }
    const one=await obtain();
    assert.equal((await b.get(root+"/session",one)).json().account_id,user.id);
    assert.equal((await b.get(root+"/session",{authorization:"Bearer "+cookie.slice("gx_session=".length)})).statusCode,401);
    assert.equal((await b.post(root+"/revoke",{},one)).statusCode,204);
    assert.equal((await a.get(root+"/session",one)).statusCode,401);

    stage="authoritative browser logout across replicas";
    const two=await obtain();
    let usageSession;
    if (overHttp) {
      stage="freshly approved personal history read through source-exact Next HTTP proxy";
      const withHistory = await obtain("approve-history");
      const restarted = await routed();
      // Simulate replica replacement, not Windows/Redis restart. A fresh Nest app
      // rechecks MySQL and Redis without taking assertions from previous replicas.
      assert.equal((await restarted.get(root+"/session",withHistory)).json().account_id,user.id);
      const modelGuest=await restarted.get(root+"/models");
      assert.equal(modelGuest.statusCode, 401);
      const modelResponse=await restarted.get(root+"/models",two);
      assert.equal(modelResponse.statusCode,200);
      assert.match(modelResponse.headers["cache-control"],/no-store/);
      const modelCatalog=modelResponse.json();
      assert(modelCatalog.models.length>0);
      assert.deepEqual(modelCatalog.capabilities,{stream:false,stop:false});
      await historyProbe({db,user,get:restarted.get,scoped:withHistory,unscoped:two});
      assert.equal((await restarted.post(root+"/revoke",{},withHistory)).statusCode,204);
      assert.equal((await b.get(root+"/session",withHistory)).statusCode,401);
      stage="actual website profile and approved owner ledger parity";
      assert.equal((await restarted.get(root+"/profile")).statusCode,401);
      assert.equal((await restarted.get(root+"/profile",two)).statusCode,403);
      assert.equal((await restarted.get(root+"/usage/7",two)).statusCode,403);
      stage="optional profile-only consent";
      const profileSession=await obtain("approve-profile");
      assert.equal((await restarted.get(root+"/usage/7",profileSession)).statusCode,403);
      stage="authorized profile projection";
      const profile=await restarted.get(root+"/profile",profileSession);
      stage += " HTTP "+profile.statusCode;
      assert.equal(profile.statusCode,200);
      assert.match(profile.headers["cache-control"],/no-store/);
      assert.deepEqual(profile.json(),{version:1,name:user.name,email});
      stage="ordinary Web Profile lookup";
      const webProfile=await internal("/profile",{headers:{cookie,Origin:"http://127.0.0.1:3001"}});
      stage += " HTTP "+webProfile.status;
      assert.equal(webProfile.status,200);
      const webUser=await webProfile.json();
      assert.equal(webUser.email,profile.json().email);
      assert.equal(webUser.name,profile.json().name);
      assert.equal((await restarted.post(root+"/revoke",{},profileSession)).statusCode,204);
      stage="optional usage plus history consent";
      usageSession=await obtain("approve-history-usage");
      const ledger=db.getRepository("Transaction");
      let transactionIds=[];
      try {
        const row=(type,status,creditsAmount,age)=>({userId:user.id,provider:"desktop-profile-smoke",
          amount:0,description:"AI: Desktop Account probe",createdAt:new Date(Date.now()-age),creditsAmount,type,status});
        stage="seed approved/pending/purchase ledger fixture";
        const rows = await ledger.save([
          row("SPEND","APPROVED",-7.25,60_000),
          row("SPEND","APPROVED",-2,8*86_400_000),
          row("SPEND","PENDING",-50,60_000),
          row("PURCHASE","APPROVED",30,60_000),
        ]);
        transactionIds=rows.map(r=>r.id);
        for (const [period,total,requests] of [[7,7.25,1],[30,9.25,2],[90,9.25,2]]) {
          stage="authorized native usage "+period+" days";
          const read = await restarted.get(root+"/usage/"+period,usageSession);
          stage += " HTTP "+read.statusCode;
          assert.equal(read.statusCode,200);
          assert.match(read.headers["cache-control"],/no-store/);
          const used=read.json();
          assert.equal(used.version,1); assert.equal(used.creditsBalance,webUser.credits);
          assert.equal(used.days.length,period); assert.equal(used.totalCredits,total); assert.equal(used.requests,requests);
          assert.deepEqual(used.models,[{name:"Desktop Account probe",credits:total,requests}]);
          stage="compare ordinary Web usage "+period+" days";
          const ordinary=await internal("/profile/usage?period="+period,{headers:{cookie,Origin:"http://127.0.0.1:3001"}});
          stage += " HTTP "+ordinary.status;
          assert.equal(ordinary.status,200);
          const {version,creditsBalance,...nativeShape}=used;
          assert.deepEqual(nativeShape,await ordinary.json());
        }
      } finally {
        for(const id of transactionIds) await ledger.delete({id,userId:user.id,provider:"desktop-profile-smoke"});
      }
    }
    assert.equal((await a.get(root+"/session",two)).statusCode,200);
    const logout=await internal("/auth/logout",{method:"POST",headers:{cookie,Origin:"http://127.0.0.1:3001"}});
    assert(logout.ok);
    await logout.body?.cancel();
    assert.equal((await a.get(root+"/session",two)).statusCode,401);
    assert.equal((await b.get(root+"/session",two)).statusCode,401);
    if (usageSession) {
      assert.equal((await b.get(root+"/usage/7",usageSession)).statusCode,401);
      console.log("PASS: consented native profile and all usage periods match actual Web Profile over disposable MySQL; unsigned, unconsented and revoked access denied.");
    }
    console.log("PASS: "+(guarded?"App-like async AuthModule DI and exact BFF guard, ":"")+
      "opt-in real-native routes, genuine isolated Account cookie, master MySQL ownership, Redis one-time exchange and revoke across two replicas");
    if (overHttp) console.log("PASS: real HTTP to loopback Nest replicas through exact Next routes; nonempty authenticated model price metadata; separate explicit personal history consent; disposable MySQL history; fresh replica joins and observes revoke.");
  } finally {
    await cleanup();
  }
}
run().catch(()=>{
  console.error("Real native Account probe failed at "+stage+".");
  process.exitCode=1;
});
