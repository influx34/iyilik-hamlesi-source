"""Shipped game UI with isolated HTTP snapshots; no accounts or database writes."""
import copy, json, os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[2];PUBLIC=ROOT/'online/public'
DATA=json.loads((ROOT/'src/data.json').read_text(encoding='utf-8'))
BROWSER=os.environ.get('IH_BROWSER','chromium');ORIGIN='http://127.0.0.1:8941'
OUT=ROOT/'test-results'/('score-feedback-'+BROWSER);OUT.mkdir(parents=True,exist_ok=True)
def snapshot():
    c=DATA['scenarios'][0]
    return dict(code='TEST23',status='playing',phase='surprise-result',revision=1,chatRevision=0,
      activeId='p0',hostId='p0',completed=2,surpriseIndex=0,inviteOnly=False,expBlockedByBots=True,
      settings=dict(seats=4,count=48,every=2),scenario={**c,'text':c['description']},
      event={**DATA['surprises'][0],'text':DATA['surprises'][0]['description']},
      eventResult=dict(burned=False,awards=[dict(playerId='p0',dp=4),dict(playerId='p1',dp=4)]),
      players=[dict(id='p'+str(i),name=['Ali','Mert','Hasan','Sinan'][i],dp=0,host=i==0,online=True,bot=i>0,
        resources=dict(time=3,money=3,knowledge=3,health=3),goals=dict(riskRemaining=5,saveRemaining=5,spendRemaining=12)) for i in range(4)],
      targets=[{**g,'winnerId':None,'threshold':8} for g in DATA['goals']],
      serverNow=1800000000000,deadlineAt=1800000110000,chat=[],chosen=None,result=None)
with sync_playwright() as pw:
    path=os.environ.get('CHROMIUM_PATH') if BROWSER=='chromium' else None
    browser=getattr(pw,BROWSER).launch(**({'executable_path':path} if path else {}))
    ctx=browser.new_context();page=ctx.new_page();errors=[];writes=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    def route(req):
        url=req.request.url.split(ORIGIN)[-1].split('?')[0]
        if req.request.method!='GET':writes.append(url)
        if url=='/api/account/me':req.fulfill(json={'authenticated':True,'account':{'username':'Ali','avatarId':1}})
        elif url=='/api/rooms':req.fulfill(json={'rooms':[]})
        elif url.startswith('/api/'):req.fulfill(json={'room':snapshot()})
        else:
            f=PUBLIC/('index.html' if url=='/' else url.lstrip('/'))
            req.fulfill(path=str(f)) if f.is_file() else req.fulfill(status=404,body='Not found')
    ctx.route(ORIGIN+'/**',route)
    page.add_init_script("class FakeSocket{static OPEN=1;constructor(){this.readyState=1}send(){}close(){}};window.WebSocket=FakeSocket;")
    page.goto(ORIGIN+'/');expect(page.locator('#create-form')).to_be_visible()
    rev=0
    def push(r):
        global rev
        rev+=1;r=copy.deepcopy(r);r['revision']=rev
        page.evaluate("r=>{current={id:'p0',code:r.code,token:'t'.repeat(64)};setRoom(r)}",r)
    for width,height in [(1097,883),(390,844),(320,640)]:
        page.set_viewport_size(dict(width=width,height=height))
        page.evaluate('room=null;IHTable.clearFeedback()');a=snapshot();push(a)
        expect(page.locator('.score-delta')).to_have_count(0)
        before=page.locator('.score-table').bounding_box()
        b=copy.deepcopy(a)
        for p in b['players'][:2]:p['dp']=4;p['resources']['health']=1
        push(b);expect(page.locator('.score-delta')).to_have_count(4)
        stale=copy.deepcopy(a);stale['revision']=0
        page.evaluate('r=>setRoom(r)',stale)
        expect(page.locator('.score-delta')).to_have_count(4)
        for id in ['p0','p1']:
            expect(page.locator(f'[data-player-id={id}] [data-stat=dp]')).to_have_text('+4 DP')
            expect(page.locator(f'[data-player-id={id}] [data-stat=health]')).to_have_text('−2 Sağlık')
        assert page.locator('.score-table').bounding_box()==before,'Feedback must not shift rows'
        assert page.evaluate('document.documentElement.scrollWidth')<=width
        # Labels stay within their own stat columns and their table panel.
        assert page.locator('.score-delta').evaluate_all('''els=>els.every(e=>{
          const b=e.getBoundingClientRect(),c=e.closest('td').getBoundingClientRect(),p=e.closest('.score-panel').getBoundingClientRect();
          return b.left>=c.left-1&&b.right<=c.right+1&&b.top>=p.top&&b.bottom<=p.bottom;
        })''')
        page.locator('.live-scoreboard').screenshot(path=str(OUT/f'auction-{width}.png'))
        page.wait_for_timeout(350);page.evaluate('render()')
        assert page.locator('.score-delta').first.evaluate("e=>parseFloat(e.style.getPropertyValue('--delta-elapsed'))")<=-300
        # Newer snapshots without value changes neither duplicate nor restart labels.
        push(b);expect(page.locator('.score-delta')).to_have_count(4)
        expect(page.locator('.score-delta')).to_have_count(0,timeout=2300)
        c=copy.deepcopy(b);c['players'][2]['dp']=-2
        c['players'][2]['resources']=dict(time=4,money=1,knowledge=5,health=0);push(c)
        expect(page.locator('[data-player-id=p2] .score-delta')).to_have_count(5)
        expect(page.locator('[data-player-id=p2] [data-stat=dp]')).to_have_text('−2 DP')
        expect(page.locator('[data-player-id=p2] [data-stat=knowledge]')).to_have_text('+2 İlim')
        assert page.locator('[data-player-id=p0] .score-delta').count()==0
        page.emulate_media(reduced_motion='reduce')
        d=copy.deepcopy(c);d['players'][0]['dp']=5;push(d)
        expect(page.locator('[data-player-id=p0] [data-stat=dp]')).to_have_text('+1 DP')
        assert page.locator('.score-delta').first.evaluate('e=>getComputedStyle(e).animationName')=='none'
        expect(page.locator('.score-delta')).to_have_count(0,timeout=2300)
        page.emulate_media(reduced_motion='no-preference')
        end=copy.deepcopy(d);end['status']='finished';end['players'][0]['dp']=20;push(end)
        expect(page.locator('.playerline [data-stat=dp]')).to_have_text('+15 DP')
        other=copy.deepcopy(end);other['code']='OTHER2';other['players'][0]['dp']=30;push(other)
        expect(page.locator('.score-delta')).to_have_count(0)
    assert not errors,errors
    assert not writes,writes
    (OUT/'results.json').write_text(json.dumps(dict(passed=True,browser=BROWSER,sizes=[1097,390,320],writes=writes,errors=errors)),encoding='utf-8')
    print('PASS: simultaneous winners, all resources/DP signs, identity/rank, no layout shift/overflow, redraw lifetime, cleanup, reduced motion and final bonus; no writes.')
    browser.close()
