// Only public account creation/recovery uses Turnstile; game, voice, login and
// existing sessions remain independent. Never log challenge tokens or secrets.
export const protectedActions=new Map([
 ['/api/account/register','register'],
 ['/api/account/resend','resend'],
 ['/api/account/password/reset-request','reset_request']
]);
export function turnstileConfig(env){
 const enabled=env.TURNSTILE_REQUIRED==='true';
 if(enabled&&(!env.TURNSTILE_SITE_KEY||!env.TURNSTILE_SECRET))
   return {error:'Güvenlik kontrolü şu anda kullanılamıyor. Daha sonra tekrar dene.',status:503};
 return {enabled,siteKey:enabled?env.TURNSTILE_SITE_KEY:null};
}
export async function checkTurnstile(request,env,transport=fetch){
 const action=protectedActions.get(new URL(request.url).pathname);
 if(request.method!=='POST'||!action)return null;
 const config=turnstileConfig(env);
 if(config.error)return config;
 if(!config.enabled)return null;
 const token=request.headers.get('x-ih-turnstile');
 if(!token||token.length>2048)return {error:'Sayfayı yenileyip güvenlik kontrolünü tamamlayarak yeniden dene.',status:403};
 try{
   const result=await transport('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
     method:'POST',headers:{'content-type':'application/json'},
     body:JSON.stringify({secret:env.TURNSTILE_SECRET,response:token}),
     signal:AbortSignal.timeout(8000)
   });
   if(!result.ok)throw Error('provider unavailable');
   const data=await result.json();
   if(data.success!==true||data.action!==action||data.hostname!==new URL(request.url).hostname)
     return {error:'Güvenlik kontrolü geçersiz veya süresi dolmuş. Yeniden dene.',status:403};
   return null;
 }catch{return {error:'Güvenlik kontrolüne ulaşılamadı. Lütfen yeniden dene.',status:503};}
}
