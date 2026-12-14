import test from 'node:test';
import assert from 'node:assert/strict';
import {handleMailerRequest} from '../mail-worker.mjs';

const sharedKey='test-only-secret-key-1234567890abcdef-1234';
const env={
  BREVO_API_KEY:'brevo-fake-test-only',
  BREVO_SENDER_EMAIL:'sender@example.invalid',
  MAILER_SHARED_SECRET:sharedKey
};
const hostname='preview.example.invalid';
const verifyLink='https://'+hostname+'/#account_verify='+('a'.repeat(64));
const resetLink='https://'+hostname+'/#account_reset='+('b'.repeat(64));
function req(body,auth=sharedKey){
  return new Request('https://account-mailer.internal/send',{
    method:'POST',
    headers:{'content-type':'application/json','x-ih-mailer-key':auth},
    body:JSON.stringify(body)
  });
}
const body={to:'player@example.invalid',template:'verify_email',link:verifyLink};

test('isolated mailer rejects unconfigured calls and unauthorized callers',async()=>{
  let calls=0;
  const fetchMock=async()=>{calls++;return new Response(null,{status:201});};
  assert.equal((await handleMailerRequest(req(body),{},fetchMock)).status,503);
  assert.equal((await handleMailerRequest(req(body,'wrong-secret'),env,fetchMock)).status,403);
  assert.equal((await handleMailerRequest(new Request('https://account-mailer.internal/'),env,fetchMock)).status,404);
  assert.equal(calls,0);
});

test('mailer makes one transactional Brevo API call with only the approved template',async()=>{
  let captured;
  const reply=await handleMailerRequest(req(body),env,async(url,options)=>{
    captured={url,options};
    return new Response(JSON.stringify({messageId:'test-id'}),{status:201});
  });
  assert.equal(reply.status,200);
  assert.deepEqual(await reply.json(),{ok:true});
  assert.equal(captured.url,'https://api.brevo.com/v3/smtp/email');
  assert.equal(captured.options.headers['api-key'],env.BREVO_API_KEY);
  const sent=JSON.parse(captured.options.body);
  assert.equal(sent.sender.email,env.BREVO_SENDER_EMAIL);
  assert.equal(sent.sender.name,'İyilik Hamlesi');
  assert.deepEqual(sent.to,[{email:body.to,contactPixelTrackingConsent:false}]);
  // The API offers no documented per-send disable-tracking boolean.
  assert.equal(sent.openTracking,undefined);
  assert.equal(sent.clickTracking,undefined);
  assert.equal(sent.headers,undefined);
  assert.match(sent.htmlContent,/E-posta adresini doğrula/);
  assert.ok(sent.htmlContent.includes(verifyLink));
  assert.ok(sent.textContent.includes(verifyLink));
  assert.equal(sent.templateId,undefined);
});

test('password reset uses short-lived reset template, not verification template',async()=>{
  let sent;
  const reply=await handleMailerRequest(req({
    to:'player@example.invalid',template:'reset_password',link:resetLink
  }),env,async(url,options)=>{
    sent=JSON.parse(options.body);
    return new Response(null,{status:201});
  });
  assert.equal(reply.status,200);
  assert.match(sent.subject,/Şifre Sıfırlama/);
  assert.deepEqual(sent.to,[{email:'player@example.invalid',contactPixelTrackingConsent:false}]);
  assert.match(sent.textContent,/1 saat/);
});

test('mailer blocks arbitrary external links, extra URL query and wrong link kind',async()=>{
  let calls=0;
  const fetchMock=async()=>{calls++;return new Response(null,{status:201});};
  const invalidLinks=[
    'https://attacker.example/#account_verify='+('a'.repeat(64)),
    'http://'+hostname+'/#account_verify='+('a'.repeat(64)),
    'https://'+hostname+'/?leak=1#account_verify='+('a'.repeat(64)),
    'https://'+hostname+'/#account_reset='+('a'.repeat(64)),
    'https://'+hostname+'/#account_verify='+('a'.repeat(64))+'&other=x',
    'https://'+hostname+'/#account_verify=short'
  ];
  for(const link of invalidLinks) {
    const r=await handleMailerRequest(req({...body,link}),env,fetchMock);
    assert.equal(r.status,400,link);
  }
  for(const template of ['marketing','anything']) {
    const r=await handleMailerRequest(req({...body,template}),env,fetchMock);
    assert.equal(r.status,400);
  }
  assert.equal(calls,0);
});

test('mailer does not expose upstream error details or credentials to caller',async()=>{
  const r=await handleMailerRequest(req(body),env,async()=>new Response(
    JSON.stringify({code:'unauthorized',message:'potential secret details'}),
    {status:401}
  ));
  assert.equal(r.status,502);
  assert.deepEqual(await r.json(),{error:'Email provider rejected delivery'});
});

test('HTML and subject fields are built server-side instead of trusting caller',async()=>{
  let sent;
  const r=await handleMailerRequest(req({
    ...body,
    subject:'<script>alert(1)</script>',
    arbitrary:'anything'
  }),env,async(_url,opts)=>{
    sent=JSON.parse(opts.body);
    return new Response(null,{status:201});
  });
  assert.equal(r.status,200);
  assert.ok(!sent.subject.includes('<script>'));
  assert.ok(!sent.htmlContent.includes('<script>'));
});

test('production mailer permits only its explicitly configured game host',async()=>{
  const production='game.example.invalid';
  const prodLink='https://'+production+'/#account_verify='+('c'.repeat(64));
  const prodEnv={...env,MAILER_LINK_HOST:production};
  let seen;
  const allowed=await handleMailerRequest(req({...body,link:prodLink}),
    prodEnv,async(_url,opts)=>{
      seen=JSON.parse(opts.body);
      return new Response(null,{status:201});
    });
  assert.equal(allowed.status,200);
  assert.ok(seen.textContent.includes(prodLink));
  assert.equal((await handleMailerRequest(req(body),prodEnv,
    async()=>new Response(null,{status:201}))).status,400);
  assert.equal((await handleMailerRequest(req({...body,link:prodLink}),env,
    async()=>new Response(null,{status:201}))).status,400);
  assert.equal((await handleMailerRequest(req({...body,link:prodLink}),{
    ...env,MAILER_LINK_HOST:'attacker.example'
  },async()=>new Response(null,{status:201}))).status,400);
});

test('custom domain links work in production without admitting previews or arbitrary hosts',async()=>{
  const production='game.example.invalid';
  const domain='play.example.invalid';
  const link='https://'+domain+'/#account_reset='+('e'.repeat(64));
  const productionEnv={...env,MAILER_LINK_HOST:production};
  let sent;
  const ok=await handleMailerRequest(req({...body,template:'reset_password',link}),
    productionEnv,async(_url,opts)=>{
      sent=JSON.parse(opts.body);return new Response(null,{status:201});
    });
  assert.equal(ok.status,200);
  assert.ok(sent.textContent.includes(link));
  const customEnv={...env,MAILER_LINK_HOST:domain};
  assert.equal((await handleMailerRequest(req({...body,template:'reset_password',link}),
    customEnv,async()=>new Response(null,{status:201}))).status,200);
  // Old shared production links remain usable during migration.
  const legacy='https://'+production+'/#account_reset='+('f'.repeat(64));
  assert.equal((await handleMailerRequest(req({...body,template:'reset_password',link:legacy}),
    customEnv,async()=>new Response(null,{status:201}))).status,200);
  assert.equal((await handleMailerRequest(req({...body,template:'reset_password',link}),
    env,async()=>new Response(null,{status:201}))).status,400);
  for(const invalid of [
    'https://www.play.example.invalid/#account_reset='+('e'.repeat(64)),
    'https://evil.play.example.invalid/#account_reset='+('e'.repeat(64)),
    'https://'+domain+'/?redirect=1#account_reset='+('e'.repeat(64))
  ])assert.equal((await handleMailerRequest(req({...body,template:'reset_password',link:invalid}),
    productionEnv,async()=>new Response(null,{status:201}))).status,400);
});

test('branch Preview email links are permitted but never in production mode',async()=>{
  const host='branch.preview.example.invalid';
  const link='https://'+host+'/#account_verify='+('d'.repeat(64));
  const ok=await handleMailerRequest(req({...body,link}),env,
    async()=>new Response(null,{status:201}));
  assert.equal(ok.status,200);
  const production={...env,MAILER_LINK_HOST:'game.example.invalid'};
  const forbidden=await handleMailerRequest(req({...body,link}),production,
    async()=>new Response(null,{status:201}));
  assert.equal(forbidden.status,400);
});
