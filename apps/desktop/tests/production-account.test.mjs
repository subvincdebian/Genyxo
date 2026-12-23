import test from "node:test";
import assert from "node:assert/strict";
import {canBegin,catalogAllowed,officialDestination,readAccountStatus,readCatalog} from "../src/production-account/contract.ts";
import {isSendShortcut,readSendKey} from "../src/p02/preferences.ts";
const status={state:"signed-in",canOpenWeb:true,canSignIn:false,canReadCatalog:true,canChat:false};
const model={id:"google/text-staging",label:"Staging text",creditCost:0,reasoningLevels:[]};
const catalog={version:1,models:[model],capabilities:{stop:false,stream:false}};

test("Account status is credential-free, exact and fail-closed across states",()=>{
 assert.deepEqual(readAccountStatus(status),status);assert(catalogAllowed(readAccountStatus(status)));
 assert.equal(readAccountStatus({...status,accessToken:"never-render"}),null);
 assert.equal(readAccountStatus({...status,synthetic:true}),null);
 assert.equal(readAccountStatus({...status,state:"signed-out"}),null);
 assert.equal(readAccountStatus({...status,verificationCode:"12345678"}),null);
 assert.equal(readAccountStatus({...status,state:"awaiting-browser",canReadCatalog:false,verificationCode:"ABCDEFGH"}),null);
 assert.equal(readAccountStatus({...status,state:"awaiting-browser",canReadCatalog:false,verificationCode:"12345678"})?.verificationCode,"12345678");
 const recovered=readAccountStatus({...status,state:"unavailable",canReadCatalog:false,canSignIn:true});
 assert(canBegin(recovered));assert(!catalogAllowed(recovered));
 assert(!catalogAllowed(null));assert(!catalogAllowed({...status,canReadCatalog:false}));
});
test("Official destination is an enum; catalog v1 accepts actual read-only prices but no guessed stream/reasoning",()=>{
 assert(officialDestination("account"));assert(officialDestination("chat"));assert(!officialDestination("https://genyxo.com/chat"));
 assert.deepEqual(readCatalog(catalog),catalog);
 for(const value of [{...catalog,version:2},{...catalog,models:[model,model]},
 {...catalog,capabilities:{stream:true,stop:false}}, {...catalog,models:[{...model,creditCost:-1}]},
 {...catalog,models:[{...model,priceId:"secret"}]}, {...catalog,models:[{...model,reasoningLevels:["high"]}]},
 {...catalog,models:[{...model,label:"Bidirectional \u202E text"}]},
 {...catalog,models:[...Array(129)].map((_,i)=>({...model,id:"model-"+i}))}])assert.equal(readCatalog(value),null);
});
test("Send key presets are exact and preserve composing/newline combinations",()=>{
 const enter={key:"Enter",ctrlKey:false,metaKey:false,shiftKey:false,altKey:false,isComposing:false};
 assert(isSendShortcut(enter,"enter"));assert(!isSendShortcut(enter,"ctrl-enter"));
 assert(isSendShortcut({...enter,ctrlKey:true},"ctrl-enter"));assert(isSendShortcut({...enter,metaKey:true},"ctrl-enter"));
 assert(isSendShortcut({...enter,shiftKey:true},"shift-enter"));assert(isSendShortcut({...enter,altKey:true},"alt-enter"));
 assert(!isSendShortcut({...enter,isComposing:true},"enter"));assert(!isSendShortcut({...enter,shiftKey:true},"enter"));assert(!isSendShortcut(enter,"off"));
 assert.equal(readSendKey("remote-shell"),"enter");
});

