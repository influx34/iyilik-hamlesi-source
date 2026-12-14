"""Browser regression for the optional voice UI (no microphone/SFU credentials needed).
Actual WebRTC media should be verified with two real devices before production.
"""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[2]
ORIGIN='http://127.0.0.1:8904'
TOKEN='h'*64

def game():
 return {'code':'VOICE2','status':'waiting','phase':'waiting','hostId':'p0','inviteOnly':True,
  'revision':1,'settings':{'seats':3,'count':6,'every':1},'targets':[],'deadlineAt':None,
  'completed':0,'surpriseIndex':0,'serverNow':1800000000000,'chat':[],
  'players':[{'id':'p0','name':'Ada','host':True,'bot':False,'online':True},
    {'id':'p1','name':'Mert','host':False,'bot':False,'online':True}]}

with sync_playwright() as pw:
 path=os.environ.get('CHROMIUM_PATH') if os.environ.get('IH_BROWSER','chromium')=='chromium' else None
 browser=getattr(pw, os.environ.get('IH_BROWSER', 'chromium')).launch(**({'executable_path':path} if path else {}))
 context=browser.new_context(viewport={'width':390,'height':844})
 page=context.new_page()
 errors=[];calls=[]
 page.on('pageerror',lambda e:errors.append(str(e)))
 state={'joined':False,'blocked':False}
 def voice():
  return {'enabled':True,'revision':1,'joined':state['joined'],'blocked':False,
   'blockedIds':['p1'] if state['blocked'] else [],
   'peers':[{'id':'p0','name':'Ada','hasAudio':False,'muted':True,'pubVersion':0}] if state['joined'] else []}
 def route(req):
  name=req.request.url.split(ORIGIN)[-1].split('?')[0]
  if name=='/api/account/me':req.fulfill(json={'authenticated':False})
  elif name=='/api/rooms':req.fulfill(json={'rooms':[]})
  elif name=='/api/voice/VOICE2':
   if req.request.method=='GET':req.fulfill(json=voice())
   else:
    data=req.request.post_data_json
    calls.append(data)
    action=data['action']
    if action=='join':state['joined']=True;req.fulfill(json={'lease':'voice-ticket','voice':voice()})
    elif action=='leave':state['joined']=False;req.fulfill(json=voice())
    elif action=='block':state['blocked']=True;req.fulfill(json=voice())
    elif action=='unblock':state['blocked']=False;req.fulfill(json=voice())
    elif action=='reset-receiver':req.fulfill(json={'ok':True})
    else:req.fulfill(status=400,json={'error':'unexpected action'})
  else:
   file=ROOT/'online/public'/('index.html' if name=='/' else name.lstrip('/'))
   req.fulfill(path=str(file)) if file.is_file() else req.fulfill(status=404,body='Not found')
 context.route(ORIGIN+'/**',route)
 page.goto(ORIGIN)
 page.frame_locator('#entry-frame').locator('#continue-guest').click()
 page.locator('#entry-dialog').wait_for(state='hidden')
 page.wait_for_url(ORIGIN + '/')
 expect(page.locator('#create-private')).to_be_checked()
 page.evaluate("""()=>{
  window.mediaRequests=0;
  if(navigator.mediaDevices)navigator.mediaDevices.getUserMedia=()=>{window.mediaRequests++;throw Error('not allowed')};
  current={id:'p0',code:'VOICE2',token:'h'.repeat(64)};
  setRoom({code:'VOICE2',status:'waiting',phase:'waiting',hostId:'p0',inviteOnly:true,revision:1,
   settings:{seats:3,count:6,every:1},targets:[],completed:0,surpriseIndex:0,
   serverNow:Date.now(),deadlineAt:null,chat:[],
   players:[{id:'p0',name:'Ada',host:true,bot:false,online:true},
    {id:'p1',name:'Mert',host:false,bot:false,online:true}]});
 }""")
 page.evaluate('window.ihVoice.refresh()')
 expect(page.get_by_role('button',name='Sesli sohbete katıl')).to_be_visible()
 assert page.evaluate('window.mediaRequests')==0
 page.get_by_role('button',name='Sesli sohbete katıl').click()
 expect(page.get_by_role('button',name='Mikrofonu aç')).to_be_visible()
 assert page.evaluate('window.mediaRequests')==0,'Joining silently requested microphone permission.'
 assert calls[0]['action']=='join'
 page.get_by_role('button',name='Sesliyi engelle').click()
 expect(page.get_by_role('button',name='İzin ver')).to_be_visible()
 page.get_by_role('button',name='İzin ver').click()
 expect(page.get_by_role('button',name='Sesliyi engelle')).to_be_visible()
 page.get_by_role('button',name='Görüşmeden ayrıl').click()
 expect(page.get_by_role('button',name='Sesli sohbete katıl')).to_be_visible()
 assert page.evaluate('window.mediaRequests')==0
 assert calls[-1]['action']=='leave'
 page.evaluate("room.inviteOnly=false;render()")
 expect(page.locator('#voice-panel')).to_contain_text('özel odalarda')
 assert not errors,errors
 print('PASS: private room controls, opt-in listen-only, no microphone request, host voice block/unblock, leave and compact layout.')
 browser.close()
