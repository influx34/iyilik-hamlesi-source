"""Real shipped game/admin/support navigation with isolated HTTP fixtures.
No production accounts or local databases are used.
Room pages keep their original document/socket while auxiliary panels are open.
"""
import json, os, threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, parse_qs, quote
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[2]
ORIGIN=None
state={'mode':'home','requests':[]}
BROWSER=os.environ.get('IH_BROWSER','chromium')
OUT=ROOT/'test-results'/('game-return-'+BROWSER)
OUT.mkdir(parents=True,exist_ok=True)
TOKEN='fixture-token-never-production'

def snapshot(status):
 return dict(code='TEST23',status=status,phase='ready' if status=='playing' else 'waiting',
  revision=1,hostId='p0',activeId='p0',inviteOnly=True,expBlockedByBots=True,
  settings=dict(seats=2,count=4,every=2),completed=0,surpriseIndex=0,targets=[],chat=[],
  players=[dict(id='p'+str(i),name='Deniz' if i==0 else 'Mert',host=i==0,bot=i==1,dp=0,
   resources=dict(time=3,money=3,knowledge=3,health=3),
   goals=dict(riskRemaining=5,saveRemaining=5,spendRemaining=12)) for i in range(2)],
  serverNow=1800000000000,deadlineAt=None)

# Use a real loopback fixture server: WebKit aborts route-fulfilled requests
# during document teardown before they can receive their mocked response.
class Handler(SimpleHTTPRequestHandler):
 def __init__(self,*args,**kwargs):super().__init__(*args,directory=str(ROOT/'online/public'),**kwargs)
 def log_message(self,*args):pass
 def handle(self):
  try:super().handle()
  except ConnectionError:pass # The browser may leave while a poll is in flight.
 def do_GET(self):
  path=urlsplit(self.path).path
  if not path.startswith('/api/'):return super().do_GET()
  if path=='/api/account/me':data=dict(authenticated=True,account=dict(username='Deniz',avatarId=1,role='founder'))
  elif path=='/api/rooms':data=dict(rooms=[])
  elif path=='/api/room/TEST23':
   state['requests'].append(self.headers.get('authorization'))
   data=dict(room=snapshot('playing' if state['mode']=='playing' else 'waiting'))
  elif path.startswith('/api/voice/'):data=dict(enabled=False,joined=False,blocked=False,peers=[],revision=1)
  else:data=dict(role='founder',username='Deniz',announcements=[],notices=[],friends=[],incoming=[],outgoing=[],invitations=[],total=0,reports=0)
  body=json.dumps(data).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Content-Length',str(len(body)));self.end_headers()
  try:self.wfile.write(body)
  except ConnectionError:pass

server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
server.daemon_threads=True
threading.Thread(target=server.serve_forever,daemon=True).start()
ORIGIN='http://127.0.0.1:'+str(server.server_port)

with sync_playwright() as pw:
 path=os.environ.get('CHROMIUM_PATH') if BROWSER=='chromium' else None
 browser=getattr(pw,BROWSER).launch(**({'executable_path':path} if path else {}))
 results=[];unload_diagnostics=[]
 def page_error(error):
  message=str(error)
  # Windows WebKit reports canceled API requests from the departing document
  # as pageerror events even when fetch rejection is caught by the app. Keep
  # these diagnostics separate; URL, room, token and all script-error checks
  # below still have to pass after every cross-document navigation.
  if BROWSER=='webkit' and message.startswith('/'+urlsplit(ORIGIN).netloc+'/api/') and message.endswith(' due to access control checks.'):
   unload_diagnostics.append(message)
  else:errors.append(message)
 for width,height in [(1097,883),(390,844)]:
  for mode,start in [('home','/'),('lobby','/?room=TEST23'),
                     ('playing','/?room=TEST23&view=game#app'),('join','/?room=JOIN23#app')]:
   context=browser.new_context(viewport=dict(width=width,height=height))
   errors=[];state.update(mode=mode,requests=[]);requests=state['requests']
   context.add_init_script("window.fixtureRoom="+json.dumps(snapshot('playing' if mode=='playing' else 'waiting'))+";")
   context.add_init_script("""window.fixtureSocketCloseCount=0;
    class FakeSocket{static OPEN=1;static CLOSED=3;
     constructor(){this.readyState=1;queueMicrotask(()=>this.onopen?.());}
     send(data){if(data==='ping')queueMicrotask(()=>this.onmessage?.({data:'pong'}));
      else if(JSON.parse(data).type==='auth')queueMicrotask(()=>this.onmessage?.({data:JSON.stringify({type:'state',room:window.fixtureRoom})}));}
     close(){this.readyState=3;window.fixtureSocketCloseCount++;}}
    window.WebSocket=FakeSocket;""")
   if mode in ('lobby','playing'):
    context.add_init_script("if(!localStorage.getItem('iyilik-hamlesi-online:TEST23'))localStorage.setItem('iyilik-hamlesi-online:TEST23',JSON.stringify({code:'TEST23',id:'p0',token:"+json.dumps(TOKEN)+"}));")
   page=context.new_page();page.on('pageerror',page_error)
   page.goto(ORIGIN+start)
   for label,destination in [('Yönetim','/admin.html'),('Bildir','/support.html')]:
    # Header links are added asynchronously by community.js.
    in_room=mode in ('lobby','playing')
    if in_room:
     expect(page.get_by_role('button',name='Odadan çık',exact=True)).to_be_visible()
     page.evaluate('window.fixtureOriginalCurrent=current')
    page.get_by_role('link',name=label,exact=True).click()
    if in_room:
     expect(page.locator('.aux-page-dialog')).to_be_visible()
     assert page.url==ORIGIN+start
     frame=page.locator('.aux-page-frame').element_handle().content_frame()
     frame.wait_for_url('**'+destination+'?*')
     assert parse_qs(urlsplit(frame.url).query)['returnTo']==[start]
     frame.goto(frame.url)
     # Unrelated windows cannot forge a request to close this panel.
     page.evaluate("window.postMessage({type:'ih-aux-return'},location.origin)")
     expect(page.locator('.aux-page-dialog')).to_be_visible()
     if width==1097 and mode=='lobby' and label=='Yönetim':
      page.wait_for_timeout(31000)
      assert page.evaluate('current===window.fixtureOriginalCurrent')
      assert page.evaluate('fixtureSocketCloseCount')==0,'The lobby socket must remain open beyond the reconnect grace'
     expect(frame.locator('a[data-game-return]')).to_have_attribute('href',start)
     frame.locator('a[data-game-return]').click()
     expect(page.locator('.aux-page-dialog')).to_have_count(0)
     assert page.evaluate('current===window.fixtureOriginalCurrent')
     assert page.evaluate('fixtureSocketCloseCount')==0
    else:
     page.wait_for_url('**'+destination+'?*')
     assert parse_qs(urlsplit(page.url).query)['returnTo']==[start],page.url
     page.reload();back=page.locator('a[data-game-return]')
     expect(back).to_have_attribute('href',start)
     back.click();page.wait_for_url(ORIGIN+start)
    if mode in ('lobby','playing'):
     expect(page.get_by_role('button',name='Odadan çık',exact=True)).to_be_visible()
     assert page.evaluate('current.code')=='TEST23'
     assert requests and all(v=='Bearer '+TOKEN for v in requests),requests
    elif mode=='join':expect(page.locator('#join-form')).to_be_visible()
    else:expect(page.locator('#create-form')).to_be_visible()
    results.append(dict(width=width,mode=mode,destination=destination,passed=True))
   if mode=='playing':page.screenshot(path=str(OUT/('returned-room-'+str(width)+'.png')))
   # URL changes without reload must be captured at the next activation.
   if mode=='home':
    page.evaluate("history.pushState({},'', '/?room=JOIN23#app')")
    page.get_by_role('link',name='Bildir',exact=True).click()
    expect(page.locator('a[data-game-return]')).to_have_attribute('href','/?room=JOIN23#app')
   assert not errors,(BROWSER,mode,errors)
   context.close()
 # Direct auxiliary visits have a safe home fallback; forged return paths cannot escape.
 for destination in ['/admin.html','/support.html']:
  context=browser.new_context();page=context.new_page()
  for value in [None,'https://other.example/','//other.example/','javascript:alert(1)','/support.html']:
   page.goto(ORIGIN+destination+('' if value is None else '?returnTo='+quote(value,safe='')))
   expect(page.locator('a[data-game-return]')).to_have_attribute('href','/')
  context.close()
 (OUT/'results.json').write_text(json.dumps(dict(browser=BROWSER,passed=True,cases=results,unloadDiagnostics=unload_diagnostics),indent=2),encoding='utf-8')
 print('PASS: 31-second auxiliary-panel lobby/socket retention, unchanged live room document, exact home/join returns, safe messages/URLs and desktop/mobile navigation.')
 browser.close()
server.shutdown();server.server_close()
