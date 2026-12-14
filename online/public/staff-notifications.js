(()=>{'use strict';
let active=false,inFlight=null,sequence=0,channel=null;
function render(data){
 for(const [selector,key,label]of [['#admin-entry-link','total','Yönetim'],['[data-tab="reports"]','reports','Şikâyetler'],['[data-tab="announcements"]','announcements','Duyurular']]){
  const element=document.querySelector(selector);if(!element)continue;
  let badge=element.querySelector('.staff-notification-badge');if(!badge){badge=document.createElement('span');badge.className='staff-notification-badge';badge.setAttribute('aria-hidden','true');element.append(badge);}
  const count=Math.max(0,Number(data[key])||0);badge.textContent=count>99?'99+':String(count);badge.hidden=!count;
  element.setAttribute('aria-label',label+(count?' · '+count+' okunmamış bildirim':''));
 }
}
async function request(body){const r=await fetch('/api/account/admin/notifications',{credentials:'same-origin',cache:'no-store',...(body?{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});if(r.status===401||r.status===403){active=false;render({});return null;}if(!r.ok)throw Error('Bildirimler yenilenemedi.');return r.json();}
async function refresh(){if(!active||document.hidden)return;if(inFlight)return inFlight;const ticket=++sequence;
 inFlight=(async()=>{try{const data=await request();if(data&&ticket===sequence)render(data);}catch{/* Keep the last known count during a temporary outage. */}finally{inFlight=null;}})();return inFlight;
}
async function seen(kind,items){if(!active||document.hidden)return;const ticket=++sequence;
 try{let data;const snapshots=items.map(item=>({id:item.id,revision:kind==='reports'?item.created_at:Math.max(item.starts_at,item.updated_at)}));for(let offset=0;offset<snapshots.length;offset+=40)data=await request({kind,items:snapshots.slice(offset,offset+40)});if(data&&ticket===sequence)render(data);channel?.postMessage('refresh');}catch{/* A failed acknowledgement stays unread. */}
}
function start(){if(active){void refresh();return;}active=true;
 if(!channel&&typeof BroadcastChannel==='function'){channel=new BroadcastChannel('ih-staff-notifications');channel.onmessage=()=>void refresh();}
 void refresh();
}
window.IHStaffNotifications={start,refresh,seen};
setInterval(()=>void refresh(),5000);
window.addEventListener('focus',()=>void refresh());document.addEventListener('visibilitychange',()=>void refresh());
})();
