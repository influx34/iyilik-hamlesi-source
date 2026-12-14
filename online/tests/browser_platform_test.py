"""Account navigation safety + viewport parity, using controlled HTTP responses.
Runs with IH_BROWSER=chromium|firefox|webkit; does not claim real microphone/SFU coverage.
"""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[2]
ORIGIN='http://127.0.0.1:8935'
VERSION=json.loads((ROOT/'online/public/release.json').read_text())['version']
BROWSER=os.environ.get('IH_BROWSER','chromium')
SIZES=[('desktop',1280,900),('phone',390,844),('small-phone',320,640),('landscape',844,390),('tablet',768,1024)]

def snapshot(status='waiting'):
    people=[{'id':'p0','name':'Ada','host':True,'bot':False,'online':True,'dp':0,
             'resources':{'time':3,'money':3,'knowledge':3,'health':3},
             'goals':{'riskRemaining':5,'saveRemaining':5,'spendRemaining':12}},
            {'id':'p1','name':'Mert','host':False,'bot':False,'online':True,'dp':0,
             'resources':{'time':3,'money':3,'knowledge':3,'health':3},
             'goals':{'riskRemaining':5,'saveRemaining':5,'spendRemaining':12}}]
    return {'code':'TEST23','status':status,'phase':'ready' if status=='playing' else status,
            'revision':1 if status=='waiting' else 2,'hostId':'p0','inviteOnly':True,
            'settings':{'seats':2,'count':12,'every':2},'players':people,
            'activeId':'p0','targets':[],'completed':0,'surpriseIndex':0,'chat':[],
            'serverNow':1800000000000,'deadlineAt':None,'expBlockedByBots':False}

with sync_playwright() as pw:
    executable=os.environ.get('CHROMIUM_PATH') if BROWSER=='chromium' else None
    browser=getattr(pw,BROWSER).launch(**({'executable_path':executable} if executable else {}))
    passed=[]
    for label,width,height in SIZES:
      for registered in (False,True):
        context=browser.new_context(viewport={'width':width,'height':height},has_touch=width<900)
        page=context.new_page();errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        state={'version':VERSION,'registered':registered}
        def route(req):
            path=req.request.url.split(ORIGIN)[-1].split('?')[0].split('#')[0]
            if path=='/api/account/me':
                req.fulfill(json={'authenticated':state['registered'],**({'account':{
                    'username':'Ada','avatarId':1,'email':'test@example.invalid','level':1,
                    'totalExp':'3','missingForNextLevel':'7','played':1,'wins':1
                }} if state['registered'] else {})})
            elif path=='/api/account/social':req.fulfill(json={'friends':[],'incoming':[],'outgoing':[],'invitations':[]})
            elif path=='/api/account/history':req.fulfill(json={'games':[]})
            elif path=='/api/rooms':req.fulfill(json={'rooms':[]})
            elif path=='/release.json':req.fulfill(json={'version':state['version']})
            elif path.startswith('/api/room/') and path.endswith('/leave'):
                req.fulfill(json={'ok':True,'deleted':False})
            elif path.startswith('/api/room/') and path.endswith('/lookup'):
                req.fulfill(json={'joinable':True})
            elif path.startswith('/api/room/'):
                req.fulfill(json={'room':snapshot()})
            else:
                asset=ROOT/'online/public'/('index.html' if path=='/' else path.lstrip('/'))
                req.fulfill(path=str(asset)) if asset.is_file() else req.fulfill(status=404,body='Not found')
        context.route(ORIGIN+'/**',route)
        page.add_init_script("""class FakeSocket {static OPEN=1;static CLOSED=3;
          constructor(){this.readyState=1}send(){}close(){this.readyState=3}};window.WebSocket=FakeSocket;""")
        page.goto(ORIGIN+'/')
        if not registered:
            expect(page.locator('#entry-dialog')).to_be_visible()
            expect(page.locator('#entry-dialog-close')).to_have_count(0)
            frame=page.frame_locator('#entry-frame')
            expect(frame.locator('#continue-guest')).to_be_visible()
            assert page.evaluate("""() => {
              const d=document.querySelector('#entry-dialog'),r=d.getBoundingClientRect();
              return r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1;
            }"""), (BROWSER,label,'modal overflow')
            # Initial entry cannot be dismissed by Escape or a forged parent message.
            page.keyboard.press('Escape')
            page.evaluate("window.postMessage({type:'ih-entry-result',action:'guest',nonce:'fake'},location.origin)")
            expect(page.locator('#entry-dialog')).to_be_visible()
            frame.locator('#continue-guest').click()
            expect(page.locator('#entry-dialog')).to_be_hidden()
        expect(page.locator('#create-form')).to_be_visible()
        expect(page.locator('#room-code-form')).to_be_visible()
        expect(page.locator('#header-profile-link' if registered else '#header-login-link')).to_be_visible()
        for phase in ['waiting','playing']:
            page.evaluate("""r=>{current={id:'p0',code:r.code,token:'t'.repeat(64)};setRoom(r)}""",snapshot(phase))
            expect(page.locator('#header-profile-link')).to_be_visible() if registered else expect(page.locator('#header-profile-link')).to_be_hidden()
            expect(page.locator('#header-login-link')).to_be_hidden()
            before=page.url
            page.evaluate("document.querySelector('#header-login-link').click()")
            expect(page.locator('#entry-dialog')).to_be_hidden()
            if registered:
                page.locator('#header-profile-link').click()
                expect(page.locator('#account-dialog')).to_be_visible()
                expect(page.locator('#account-dialog-title')).to_have_text('Hesabım')
                # Room snapshots must not close the account overlay or disconnect the room.
                page.evaluate('r=>setRoom(r)', {**snapshot(phase),'revision':3})
                expect(page.locator('#account-dialog')).to_be_visible()
                page.locator('#account-dialog-logout').click()
                expect(page.locator('#account-dialog-notice')).to_contain_text('Önce mevcut oyun odasından ayrılmalısın.')
                page.locator('#account-dialog-close').click()
            else:
                expect(page.locator('#account-dialog')).to_be_hidden()
            assert page.url==before and page.evaluate("current.code==='TEST23'")
        # Receiving a new release cannot disconnect or navigate the active room.
        state['version']='ih-new-test-release'
        page.evaluate("window.dispatchEvent(new Event('pageshow'))")
        expect(page.locator('.release-banner')).to_be_visible()
        expect(page.locator('.release-banner button')).to_be_disabled()
        page.evaluate("document.querySelector('.release-banner button').click()")
        assert page.evaluate("current.code==='TEST23'")
        page.evaluate('exitLocally()')
        expect(page.locator('#header-profile-link' if registered else '#header-login-link')).to_be_visible()
        expect(page.locator('.release-banner button')).to_be_enabled()
        assert not errors, (BROWSER,label,registered,errors)
        passed.append(f'{label}:{"account" if registered else "guest"}')
        out=ROOT/'test-results'/BROWSER;out.mkdir(parents=True,exist_ok=True)
        if not registered:
            page.locator('#header-login-link').click()
            expect(page.locator('#entry-dialog')).to_be_visible()
            expect(page.locator('#entry-dialog-close')).to_have_count(0)
            page.keyboard.press('Escape')
            expect(page.locator('#entry-dialog')).to_be_visible()
            page.mouse.click(1,1)
            expect(page.locator('#entry-dialog')).to_be_visible()
            page.frame_locator('#entry-frame').locator('#show-login').click()
            page.screenshot(path=str(out/(label+'-entry.png')))
            # A second deliberate guest choice (not dismiss) closes the modal.
            page.frame_locator('#entry-frame').locator('#continue-guest').click()
            expect(page.locator('#entry-dialog')).to_be_hidden()
        context.close()
    # Storage refusal should degrade to in-memory guest state, not break the UI.
    context=browser.new_context(viewport={'width':390,'height':844})
    state={'version':VERSION,'registered':False}
    context.route(ORIGIN+'/**',route)
    context.add_init_script("""Object.defineProperty(window,'sessionStorage',{get(){throw Error('blocked')}});
      Object.defineProperty(window,'localStorage',{get(){throw Error('blocked')}});""")
    page=context.new_page();page.goto(ORIGIN+'/')
    page.frame_locator('#entry-frame').locator('#continue-guest').click()
    expect(page.locator('#entry-dialog')).to_be_hidden()
    expect(page.locator('#create-form')).to_be_visible()
    expect(page.locator('#header-login-link')).to_be_visible()
    context.close();browser.close()
    print(json.dumps({'browser':BROWSER,'passed':passed+['blocked-storage'],'count':len(passed)+1}))
