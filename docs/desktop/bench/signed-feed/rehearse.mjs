// Windows QA only. No installer is launched, no system trust store is modified.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as https from 'node:https';
import * as path from 'node:path';
import * as os from 'node:os';
import { fileURLToPath } from 'node:url';

const fail = id => { throw Error(id); };
const canonical = /^(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$/;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const [artifactArg, tauriArg, opensslArg, verifierArg] = process.argv.slice(2);
if (process.platform !== 'win32' || ![artifactArg,tauriArg,opensslArg,verifierArg].every(Boolean))
  fail('Windows only: provide owned NSIS artifact, locked tauri.js, OpenSSL executable, and built verifier');
const [artifact,tauri,openssl,verifier] = [artifactArg,tauriArg,opensslArg,verifierArg].map(p => fs.realpathSync(p));
const artifactRel = path.relative(fs.realpathSync(path.join(root,'apps/desktop/src-tauri/target')),artifact);
if (path.isAbsolute(artifactRel) || artifactRel.startsWith('..'+path.sep)) fail('artifact must be in desktop QA target');
const artifactMatch = /^Genyxo Desktop Workspace_(\d+\.\d+\.\d+)_x64-setup\.exe$/.exec(path.basename(artifact));
if (!artifactMatch || !canonical.test(artifactMatch[1]) || !fs.statSync(artifact).isFile()) fail('expected QA NSIS');
const next = artifactMatch[1], cap = 32*1024*1024;
assert.ok(fs.statSync(artifact).size <= cap);
const packageBytes = fs.readFileSync(artifact), hash = b => createHash('sha256').update(b).digest('hex');
assert.equal(packageBytes.subarray(0,2).toString(),'MZ');
const actualHash = hash(packageBytes), dir = fs.mkdtempSync(path.join(os.tmpdir(),'genyxo-feed-qa-'));
const f = name => path.join(dir,name);
// Do not inherit signing materials from a developer or CI environment.
const env = Object.fromEntries(['SYSTEMROOT','WINDIR','PATH','PATHEXT','COMSPEC','SYSTEMDRIVE'].map(k=>[k,process.env[k]]).filter(([,v])=>v));
Object.assign(env,{CI:'true',HOME:dir,USERPROFILE:dir,TEMP:dir,TMP:dir});
function run(exe,args) {
  return execFileSync(exe,args,{cwd:dir,env,stdio:['ignore','pipe','pipe'],encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:1024*1024});
}
function signer(args) { try { run(process.execPath,[tauri,'signer',...args]); } catch { fail('disposable Tauri signer failed'); } }
function sign(name,buf,version) {
  fs.writeFileSync(f(name),buf,{flag:'wx'});
  signer(['sign','--private-key-path',f('qa.key'),'--password','qa-only','--app-version',version,f(name)]);
  return fs.readFileSync(f(name+'.sig'),'utf8').trim();
}
function fromB64(text) {
  if (typeof text !== 'string' || !text || text.length>16384 || text.length%4!==0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) fail('invalid-signature');
  const b = Buffer.from(text,'base64'); if (b.toString('base64')!==text) fail('invalid-signature');
  return b;
}
function verify(data,sig) {
  fs.writeFileSync(f('received-data'),data);
  fs.writeFileSync(f('received-signature'),fromB64(sig));
  try { return run(verifier,[f('pinned.pub'),f('received-signature'),f('received-data')]).trim(); }
  catch { fail('invalid-signature'); }
}
function order(a,b) {
  if (!canonical.test(a) || !canonical.test(b)) fail('invalid-version');
  const ap=a.split('.').map(Number), bp=b.split('.').map(Number);
  return ap[0]-bp[0]||ap[1]-bp[1]||ap[2]-bp[2];
}
let server;
try {
  signer(['generate','--ci','--password','qa-only','--write-keys',f('qa.key')]);
  fs.writeFileSync(f('pinned.pub'),fromB64(fs.readFileSync(f('qa.key.pub'),'utf8').trim()),{flag:'wx'});
  const artifactSig = sign('candidate.exe',packageBytes,next);
  try { run(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-keyout',f('tls.key'),'-out',f('tls.crt'),'-subj','/CN=Genyxo loopback QA','-addext','subjectAltName=IP:127.0.0.1','-addext','basicConstraints=critical,CA:TRUE']); }
  catch { fail('unable to generate isolated loopback TLS identity'); }
  const ca=fs.readFileSync(f('tls.crt')), routes=new Map(), requests=[];
  server=https.createServer({cert:ca,key:fs.readFileSync(f('tls.key')),minVersion:'TLSv1.2'},(req,res)=>{
    requests.push(req.method+' '+req.url);
    const value = req.method==='GET' && routes.get(req.url);
    if (!value) { res.writeHead(404,{'Connection':'close'}); return res.end(); }
    res.writeHead(200,{'Content-Type':value.type,'Content-Length':value.bytes.length,'Cache-Control':'no-store','Connection':'close'});
    res.end(value.bytes);
  });
  await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok);});
  const origin='https://127.0.0.1:'+server.address().port, feed='/windows-x64/preview/latest.json', binary='/windows-x64/preview/candidate.exe';
  const set=(key,bytes,type)=>routes.set(key,{bytes:Buffer.from(bytes),type});
  function get(key,limit,type,trustCa=ca) {
    return new Promise((ok,no)=>{
      // The check never follows any URL from a manifest, any redirect or arbitrary CLI endpoint.
      const req=https.get(origin+key,{ca:trustCa,agent:false,minVersion:'TLSv1.2',timeout:5000},res=>{
        if (res.statusCode!==200 || res.headers['content-type']!==type) {res.resume();return no(Error('feed-unavailable'));}
        let size=0; const chunks=[]; res.on('error',no);
        res.on('data',chunk=>{size+=chunk.length; if(size>limit){res.destroy(Error('oversize'));return;} chunks.push(chunk);});
        res.on('end',()=>ok(Buffer.concat(chunks)));
      });
      req.on('error',no);req.on('timeout',()=>req.destroy(Error('timeout')));
    });
  }
  // Use the Tauri static-manifest schema and a detached signature for the whole
  // metadata file. A platform signature alone does not sign the manifest.
  const manifest=(version,platform='windows-x86_64')=>Buffer.from(JSON.stringify({version,platforms:{[platform]:{url:origin+binary,signature:artifactSig}}}));
  const meta = manifest(next), metaSig = sign('latest.json',meta,next);
  const reset=()=>{
    routes.clear(); requests.length=0; set(feed,meta,'application/json');set(feed+'.sig',metaSig,'text/plain');
    set(binary,packageBytes,'application/octet-stream');
  };
  async function check(current) {
    const data = await get(feed,16384,'application/json');
    const sig = (await get(feed+'.sig',16384,'text/plain')).toString('utf8');
    const signedVersion=verify(data,sig), candidate=JSON.parse(data);
    if (signedVersion!==candidate.version || !canonical.test(signedVersion)) fail('unsigned-version');
    const asset=candidate.platforms?.['windows-x86_64'];
    if (!asset || asset.url !== origin+binary) fail('incompatible-manifest');
    if (order(signedVersion,current) <= 0) return 'no-newer-candidate';
    const bytes = await get(binary,cap,'application/octet-stream');
    if (verify(bytes,asset.signature)!==signedVersion) fail('artifact-version-mismatch');
    return {version:signedVersion,sha256:hash(bytes)};
  }
  reset(); assert.ok(order(next,'0.0.0')>0);
  assert.deepEqual(await check('0.0.0'),{version:next,sha256:actualHash});
  assert.deepEqual(requests,['GET '+feed,'GET '+feed+'.sig','GET '+binary]);
  reset(); assert.equal(await check(next),'no-newer-candidate');assert.equal(requests.length,2);
  reset(); routes.delete(feed); await assert.rejects(check(next),/feed-unavailable/);
  reset(); set(feed,Buffer.concat([meta,Buffer.from(' ')]),'application/json');
  await assert.rejects(check('0.0.0'),/invalid-signature/); assert.equal(requests.length,2);
  reset(); const bad=Buffer.from(packageBytes);bad[bad.length-1]^=1;
  set(binary,bad,'application/octet-stream');await assert.rejects(check('0.0.0'),/invalid-signature/);
  reset(); const wrongMeta=manifest('999999999.0.0');
  set(feed,wrongMeta,'application/json');set(feed+'.sig',sign('mismatch.json',wrongMeta,'999999999.0.0'),'text/plain');
  await assert.rejects(check('0.0.0'),/artifact-version-mismatch/);
  reset(); const other=manifest(next,'darwin-aarch64');
  set(feed,other,'application/json'); set(feed+'.sig',sign('other.json',other,next),'text/plain');
  await assert.rejects(check('0.0.0'),/incompatible-manifest/);assert.equal(requests.length,2);
  reset(); await assert.rejects(get(feed,16384,'application/json',[]),e=>['DEPTH_ZERO_SELF_SIGNED_CERT','SELF_SIGNED_CERT_IN_CHAIN','UNABLE_TO_VERIFY_LEAF_SIGNATURE'].includes(e.code)); assert.equal(requests.length,0);
  assert.equal(hash(fs.readFileSync(artifact)),actualHash);
  console.log(JSON.stringify({verified:8,package:next,sha256:actualHash,https:'loopback only',installed:false}));
} finally {
  if (server){server.closeAllConnections();await new Promise(ok=>server.close(ok));}
  // Delete only files in the exact newly-created direct child of our temp root.
  const tempRoot=fs.realpathSync(os.tmpdir()), owned=fs.realpathSync(dir);
  if(path.dirname(owned)!==tempRoot || !path.basename(owned).startsWith('genyxo-feed-qa-'))throw Error('unexpected cleanup directory');
  for (const e of fs.readdirSync(owned,{withFileTypes:true})) {
    if(e.isDirectory())throw Error('unexpected directory in QA temp');
    fs.unlinkSync(path.join(owned,e.name));
  }
  fs.rmdirSync(owned);
}
