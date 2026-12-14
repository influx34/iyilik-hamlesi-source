import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkTurnstile,turnstileConfig} from '../turnstile.mjs';
import {handleAccountRequest} from '../account-api.mjs';
import fs from 'node:fs/promises';
import vm from 'node:vm';
const env={TURNSTILE_REQUIRED:'true',TURNSTILE_SITE_KEY:'public-key',TURNSTILE_SECRET:'private-test-secret'};
const req=(path='register',token='test-token',method='POST')=>new Request('https://play.example.invalid/api/account/'+path,{method,headers:token?{'x-ih-turnstile':token}:{}});
const valid={success:true,action:'register',hostname:'play.example.invalid'};
test('disabled config preserves local account flows; enabled partial config fails closed',async()=>{
 assert.deepEqual(turnstileConfig({}),{enabled:false,siteKey:null});
 assert.equal(turnstileConfig({TURNSTILE_REQUIRED:'true'}).status,503);
 assert.equal(await checkTurnstile(req(),{}),null);
 const r=await handleAccountRequest(req('security-config',null,'GET'),env);
 assert.equal(r.status,200);assert.deepEqual(await r.json(),{enabled:true,siteKey:'public-key'});
});
test('missing and oversized challenge never contacts provider',async()=>{
 const transport=()=>{throw Error('must not run');};
 assert.equal((await checkTurnstile(req('register',null),env,transport)).status,403);
 assert.equal((await checkTurnstile(req('register','x'.repeat(2049)),env,transport)).status,403);
});
test('valid proof is checked at official provider without passwords, cookies or email',async()=>{
 let checked=false;
 assert.equal(await checkTurnstile(req(),env,async(url,opts)=>{
   checked=true;assert.equal(url,'https://challenges.cloudflare.com/turnstile/v0/siteverify');
   assert.deepEqual(JSON.parse(opts.body),{secret:env.TURNSTILE_SECRET,response:'test-token'});
   assert.equal(opts.headers.cookie,undefined);assert.ok(opts.signal);
   return Response.json(valid);
 }),null);assert.ok(checked);
});
test('rejects expired/reused proof, wrong hostname, wrong action and nonboolean success',async()=>{
 for(const result of [{success:false,'error-codes':['timeout-or-duplicate']},{...valid,hostname:'attacker.example'},{...valid,action:'reset_request'},{...valid,success:'true'}])
   assert.equal((await checkTurnstile(req(),env,async()=>Response.json(result))).status,403);
});
test('provider errors fail safely without leaking internal values',async()=>{
 for(const transport of [async()=>{throw Error('private internals');},async()=>new Response('',{status:500}),async()=>new Response('not-json')]){
   const result=await checkTurnstile(req(),env,transport);assert.equal(result.status,503);
   assert.ok(!JSON.stringify(result).includes('private'));
 }
});
test('login, verification, reset confirmation, existing sessions and game/voice are unaffected',async()=>{
 for(const path of ['login','verify','password/reset-confirm','password/change','logout','me'])
   assert.equal(await checkTurnstile(req(path),env,()=>{throw Error('provider should not run');}),null);
 assert.equal(await checkTurnstile(req('register',null,'GET'),env),null);
 for(const path of ['/api/rooms','/api/room/ABCD12/action','/api/voice/ABCD12'])
   assert.equal(await checkTurnstile(new Request('https://play.example.invalid'+path,{method:'POST'}),env),null);
});
test('resend and reset proofs are bound to their individual action',async()=>{
 for(const [path,action] of [['resend','resend'],['password/reset-request','reset_request']])
   assert.equal(await checkTurnstile(req(path),env,async()=>Response.json({...valid,action})),null);
});
const clientSource=await fs.readFile(new URL('../public/security-turnstile.js',import.meta.url),'utf8');
function client(config,render){
 let appended=0,removed=0,widgetRemoved=0,calls=0;
 const form={append(){appended++;}};
 const context={window:{turnstile:{render,remove(){widgetRemoved++;}}},document:{createElement(){return {append(){},scrollIntoView(){},remove(){removed++;}};},querySelector(){return form;}},AbortSignal,setTimeout,clearTimeout,fetch:async()=>{calls++;return Response.json(config);}};
 vm.runInNewContext(clientSource,context);
 return {get:context.window.ihTurnstile.getToken,counts:()=>({appended,removed,widgetRemoved,calls})};
}
test('client bypasses widget for login and disabled config',async()=>{
 const c=client({enabled:false},()=>{throw Error('must not render');});
 assert.equal(await c.get('login'),null);assert.equal(c.counts().calls,0);
 assert.equal(await c.get('register'),null);assert.equal(c.counts().appended,0);
});
test('client cleans widget after success and starts a new proof for next submission',async()=>{
 let proofs=0;const c=client({enabled:true,siteKey:'public'},(box,opts)=>{queueMicrotask(()=>opts.callback('proof-'+(++proofs)));return proofs;});
 assert.equal(await c.get('register'),'proof-1');assert.equal(await c.get('register'),'proof-2');
 assert.equal(c.counts().removed,2);assert.equal(c.counts().widgetRemoved,2);
});
test('client removes failed challenge and permits explicit retry',async()=>{
 const c=client({enabled:true,siteKey:'public'},(box,opts)=>{queueMicrotask(()=>opts['error-callback']());return 'widget';});
 await assert.rejects(c.get('register'),/Güvenlik/);assert.equal(c.counts().removed,1);
 assert.equal(c.counts().widgetRemoved,1);
});
