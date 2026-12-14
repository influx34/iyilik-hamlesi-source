// Internal transactional mailer for İyilik Hamlesi test accounts.
// This Worker has workers_dev=false and no route; only ACCOUNT_MAILER service
// binding calls can reach it. A second shared secret protects even if an
// accidental public URL is enabled later.
//
// Required encrypted secrets:
//   BREVO_API_KEY, BREVO_SENDER_EMAIL, MAILER_SHARED_SECRET
//
// All account details stay in D1 and the caller. No API credentials are ever
// sent to users or logged.

const API = 'https://api.brevo.com/v3/smtp/email';
const PREVIEW_HOST = 'preview.example.invalid';
const BRANCH_PREVIEW_HOST = 'branch.preview.example.invalid';
const PRODUCTION_HOST = 'game.example.invalid';
const CUSTOM_DOMAIN_HOST = 'play.example.invalid';
function allowedLinkHosts(env){
  // The old production URL and the custom domain are the same game deployment.
  // Keep both valid during domain migration; never permit test preview hosts.
  const host=env.MAILER_LINK_HOST||PREVIEW_HOST;
  if(host===PRODUCTION_HOST||host===CUSTOM_DOMAIN_HOST)
    return [PRODUCTION_HOST,CUSTOM_DOMAIN_HOST];
  if(host===PREVIEW_HOST)return [PREVIEW_HOST,BRANCH_PREVIEW_HOST];
  throw Error('invalid mailer link host');
}
const ALLOWED_TEMPLATES = Object.freeze({
  verify_email: {
    subject: 'İyilik Hamlesi — E-posta Doğrulama',
    heading: 'E-posta adresini doğrula',
    description: 'İyilik Hamlesi hesabını kullanmaya başlamak için aşağıdaki bağlantıyı aç.',
    button: 'E-postamı doğrula',
    ttl: '24 saat'
  },
  reset_password: {
    subject: 'İyilik Hamlesi — Şifre Sıfırlama',
    heading: 'Şifreni sıfırla',
    description: 'İyilik Hamlesi şifreni yenilemek için aşağıdaki bağlantıyı aç.',
    button: 'Şifremi sıfırla',
    ttl: '1 saat'
  }
});

const json = (payload, status) => new Response(JSON.stringify(payload), {
  status,
  headers: {'content-type':'application/json; charset=utf-8','cache-control':'no-store'}
});

const encode = text => String(text).replace(/[&<>"']/g, ch => ({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[ch]);

function validateInput(input,env) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw Error('invalid request');
  const {template,to,link} = input;
  if (typeof template !== 'string' || !Object.hasOwn(ALLOWED_TEMPLATES,template))
    throw Error('invalid template');
  if (typeof to !== 'string' || to.length > 254 ||
      !/^[^\s@]{1,64}@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(to))
    throw Error('invalid recipient');
  if (typeof link !== 'string' || link.length > 700)
    throw Error('invalid link');
  let url;
  try {url = new URL(link);}catch {throw Error('invalid link');}
  if (url.protocol !== 'https:' || !allowedLinkHosts(env).includes(url.hostname) ||
      url.port || url.username || url.password || url.pathname !== '/' || url.search)
    throw Error('invalid link origin');
  const params=new URLSearchParams(url.hash.slice(1));
  const param=template==='verify_email'?'account_verify':'account_reset';
  if (params.size !== 1 || !/^[a-f0-9]{64}$/.test(params.get(param)||''))
    throw Error('invalid verification token');
  return {template,to,link};
}

// Digest-based constant-time comparison to avoid leaking a secret prefix.
async function sameSecret(got,expected) {
  if (typeof got!=='string' || typeof expected!=='string' ||
      got.length<32 || expected.length<32 || got.length>1024) return false;
  const enc=new TextEncoder();
  const [a,b]=await Promise.all([
    crypto.subtle.digest('SHA-256',enc.encode(got)),
    crypto.subtle.digest('SHA-256',enc.encode(expected))
  ]);
  const aa=new Uint8Array(a),bb=new Uint8Array(b);
  let diff=0;
  for(let i=0;i<aa.length;i++)diff|=aa[i]^bb[i];
  return diff===0;
}

function compose({template,to,link},sender) {
  const cfg=ALLOWED_TEMPLATES[template];
  const safeLink=encode(link);
  const htmlContent=[
    '<!doctype html><html lang="tr"><head><meta charset="utf-8"></head><body>',
    '<main style="font:16px/1.6 system-ui,sans-serif;max-width:540px;margin:20px auto">',
    '<h1>',cfg.heading,'</h1><p>',cfg.description,'</p>',
    '<p><a href="',safeLink,'">',cfg.button,'</a></p>',
    '<p>Bu bağlantı ',cfg.ttl,' boyunca geçerlidir ve bir kez kullanılabilir.</p>',
    '<p>Bu işlemi sen istemediysen e-postayı yok sayabilirsin.</p>',
    '<p>İyilik Hamlesi</p></main></body></html>'
  ].join('');
  return {
    sender: {name:'İyilik Hamlesi',email:sender},
    // Brevo's documented per-recipient opt-out. Effective only when the
    // account's Per-contact pixel tracking consent feature is enabled.
    // Brevo may still count anonymized aggregate opens/clicks; this is NOT
    // an API switch that removes tracking pixels or rewritten links.
    to: [{email:to,contactPixelTrackingConsent:false}],
    subject:cfg.subject,
    htmlContent,
    textContent: [
      cfg.heading,
      cfg.description,
      link,
      'Bu bağlantı '+cfg.ttl+' boyunca geçerlidir ve bir kez kullanılabilir.',
      'Bu işlemi sen istemediysen e-postayı yok sayabilirsin.',
      'İyilik Hamlesi'
    ].join('\n\n')
  };
}

export async function handleMailerRequest(request,env,fetchImpl=fetch) {
  if (new URL(request.url).pathname!=='/send' || request.method!=='POST')
    return json({error:'Not found'},404);
  if (!env.BREVO_API_KEY || !env.BREVO_SENDER_EMAIL || !env.MAILER_SHARED_SECRET)
    return json({error:'Mailer not configured'},503);
  if (!await sameSecret(request.headers.get('x-ih-mailer-key'),env.MAILER_SHARED_SECRET))
    return json({error:'Forbidden'},403);
  if ((Number(request.headers.get('content-length'))||0)>2500)
    return json({error:'Invalid request'},400);
  let input;
  try {
    const raw=await request.text();
    if (raw.length>2500) throw Error();
    input=validateInput(JSON.parse(raw),env);
  } catch {
    return json({error:'Invalid request'},400);
  }
  const sender=env.BREVO_SENDER_EMAIL;
  if(typeof sender!=='string' ||
      !/^[^\s@]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(sender))
    return json({error:'Sender not configured'},503);
  const outbound=compose(input,sender);
  try {
    const result=await fetchImpl(API,{
      method:'POST',
      headers:{
        'accept':'application/json',
        'content-type':'application/json',
        'api-key':env.BREVO_API_KEY
      },
      body:JSON.stringify(outbound)
    });
    if (result.status===201 || result.status===202)
      return json({ok:true},200);
    // Do not relay Brevo response, as it may contain account internals.
    return json({error:'Email provider rejected delivery'},502);
  }catch {
    return json({error:'Email provider unavailable'},502);
  }
}

export default {
  fetch(request,env) {return handleMailerRequest(request,env);}
};
