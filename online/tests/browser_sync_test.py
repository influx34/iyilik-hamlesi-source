"""Safari-oriented state reconciliation checks in Chromium, with controlled HTTP/WS fixtures.
Browser never contacts the live app. Server integration is covered by other tests.
"""
import copy
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
ORIGIN = 'http://127.0.0.1:8903'
TOKEN = 'h' * 64

def room(revision=1, extra=False, chat_revision=0):
    players = [{'id':'p0','name':'Ada','host':True,'online':True,'bot':False},
               {'id':'p1','name':'Mert','host':False,'online':True,'bot':False}]
    if extra:
        players.append({'id':'p2','name':'Selim','host':False,'online':True,'bot':False})
    return {'code':'SYNC23','status':'waiting','phase':'waiting','hostId':'p0',
            'revision':revision,'chatRevision':chat_revision,
            'settings':{'seats':4,'count':8,'every':1},
            'players':players,'serverNow':1800000000000,'deadlineAt':None,
            'chat':[{'id':'msg1','playerId':'p0','name':'Ada','text':'Selam'}]}

with sync_playwright() as p:
    path=os.environ.get('CHROMIUM_PATH') if os.environ.get('IH_BROWSER','chromium')=='chromium' else None
    browser=getattr(p, os.environ.get('IH_BROWSER', 'chromium')).launch(**({'executable_path':path} if path else {}))
    context=browser.new_context()
    page=context.new_page()
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    state={'snapshot':room()}
    def route(req):
        url=req.request.url.split(ORIGIN)[-1].split('?')[0]
        if url=='/api/account/me':
            req.fulfill(json={'authenticated':False})
        elif url=='/api/rooms':
            req.fulfill(json={'rooms':[]})
        elif url=='/api/room/SYNC23':
            req.fulfill(json={'room':copy.deepcopy(state['snapshot'])})
        else:
            file=ROOT/'online/public'/('index.html' if url=='/' else url.lstrip('/'))
            req.fulfill(path=str(file)) if file.is_file() else req.fulfill(status=404,body='Not found')
    context.route(ORIGIN+'/**',route)
    page.add_init_script("""class FakeSocket {
      static OPEN=1;static CLOSED=3;static CONNECTING=0;
      constructor(){this.readyState=1;this.sent=[];}
      send(v){this.sent.push(v);}
      close(){this.readyState=3;}
    };window.WebSocket=FakeSocket;""")
    page.goto(ORIGIN)
    page.frame_locator('#entry-frame').locator('#continue-guest').click()
    page.locator('#entry-dialog').wait_for(state='hidden')
    page.wait_for_url(ORIGIN + '/')
    page.locator('#create-form').wait_for()
    page.evaluate("""([snapshot, token])=>{
      current={id:'p0',code:'SYNC23',token};
      window.renderCount=0;
      const original=render;
      render=function(){window.renderCount++;return original()};
      setRoom(snapshot);
    }""",[room(),TOKEN])
    assert page.locator('.playerline').count()==2
    page.evaluate("""()=>{
      setRoom({...room,revision:0,players:[...room.players,{id:'p2',name:'Eski',host:false,online:true,bot:false}]});
      setRoom({...room,revision:1,serverNow:Date.now()});
    }""")
    assert page.locator('.playerline').count()==2
    assert page.evaluate('renderCount')==1, 'Old/duplicate snapshots caused full renders'
    state['snapshot']=room(revision=2,extra=True)
    # HTTP recovery applies new data even though an open WebSocket still exists.
    page.evaluate("""async()=>{
      socket=new WebSocket('ws://fixture');
      await refreshSnapshot();
    }""")
    assert page.locator('.playerline').count()==3
    assert page.evaluate('renderCount')==2
    assert page.evaluate('room.revision')==2
    page.locator('#chat-text').fill('Yazdığım mesaj')
    page.locator('#chat-text').focus()
    page.evaluate("""()=>{
      setRoom({...room,revision:2,chatRevision:1,chat:[...room.chat,
        {id:'msg2',name:'Mert',playerId:'p1',text:'Yeni mesaj'}]});
    }""")
    assert 'Yeni mesaj' in page.locator('#chat-messages').inner_text()
    assert page.evaluate('renderCount')==2
    assert page.locator('#chat-text').input_value()=='Yazdığım mesaj'
    page.evaluate("""()=>setRoom({...room,revision:3,chatRevision:0,chat:[],
      players:[...room.players]})""")
    assert page.evaluate('renderCount')==3
    assert page.locator('#chat-text').input_value()=='Yazdığım mesaj'
    assert page.evaluate("document.activeElement?.id")=='chat-text'
    assert 'Yeni mesaj' in page.locator('#chat-messages').inner_text()
    # A state packet emitted before the new room snapshot may not rewind it.
    page.evaluate("""()=>setRoom({...room,revision:2,players:room.players.slice(0,2)})""")
    assert page.locator('.playerline').count()==3
    page.evaluate("""()=>{
      connect();socket.onopen();
      socket.onmessage({data:JSON.stringify({type:'state',room:{...room,revision:4}})});
    }""")
    assert page.evaluate("socket.sent.includes('ping')")
    page.evaluate("socket.onmessage({data:'pong'})")
    assert 'ms' in page.locator('#conn').inner_text()
    assert page.evaluate('pingStartedAt')==0
    page.evaluate("""()=>{
      pingStartedAt=Date.now()-13000;watchConnection();
    }""")
    assert page.evaluate('socket.readyState')==3, 'Silent socket was not closed'
    page.evaluate('disconnect()')
    assert not errors,errors
    print('PASS: stale/duplicate guard, HTTP rescue with an open socket, chat-only updates, focus preservation and ping timeout.')
    browser.close()
