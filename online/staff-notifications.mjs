// Per-account, per-item acknowledgements. Never acknowledge an unseen revision.
export async function staffNotifications(request,db,user,s){
 const {query:q,response:json,error,bodyJSON}=s,method=request.method;
 if(method==='POST'){
  const input=await bodyJSON(request),kind=input.kind;
  if(!['reports','announcements'].includes(kind)||!Array.isArray(input.items)||input.items.length>100)throw error('Geçersiz bildirim bilgisi.');
  const statements=input.items.map(item=>{
   if(typeof item?.id!=='string'||item.id.length>64||!Number.isSafeInteger(item.revision)||item.revision<0)throw error('Geçersiz bildirim kaydı.');
   const source=kind==='reports'?"SELECT id,created_at AS revision FROM player_reports WHERE status='open'":"SELECT id,MAX(starts_at,updated_at) AS revision FROM announcements WHERE starts_at<=? AND ends_at>?";
   const args=kind==='reports'?[]:[Date.now(),Date.now()];
   return q(db,'INSERT INTO staff_notification_reads(account_id,kind,item_id,revision) '+
    'SELECT ?,?,id,revision FROM ('+source+') WHERE id=? AND revision=? '+
    'ON CONFLICT(account_id,kind,item_id) DO UPDATE SET revision=MAX(staff_notification_reads.revision,excluded.revision)',user.id,kind,...args,item.id,item.revision);
  });
  if(statements.length)await db.batch(statements);
 }else if(method!=='GET')throw error('Yöntem kabul edilmedi.',405);
 const stamp=Date.now();
 const result=await q(db,"SELECT (SELECT COUNT(*) FROM player_reports p WHERE p.status='open' AND NOT EXISTS (SELECT 1 FROM staff_notification_reads r WHERE r.account_id=? AND r.kind='reports' AND r.item_id=p.id AND r.revision>=p.created_at)) AS reports,"+
  "(SELECT COUNT(*) FROM announcements a WHERE a.starts_at<=? AND a.ends_at>? AND NOT EXISTS (SELECT 1 FROM staff_notification_reads r WHERE r.account_id=? AND r.kind='announcements' AND r.item_id=a.id AND r.revision>=MAX(a.starts_at,a.updated_at))) AS announcements",user.id,stamp,stamp,user.id).first();
 return json({reports:result.reports,announcements:result.announcements,total:result.reports+result.announcements});
}
