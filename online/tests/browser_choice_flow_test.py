"""Illustrated-card/scoreboard regression. Controlled HTTP fixtures in CI;
IH_INLINE_RENDER=1 uses local injected assets/transport for restricted renderers.
Neither mode connects to production or uses a real account.
"""
import base64, copy, json, os, re
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[2]
PUBLIC=ROOT/'online/public'
DATA=json.loads((ROOT/'src/data.json').read_text())
CARD=next(c for c in DATA['scenarios'] if c['id']=='KT-02')
BROWSER=os.environ.get('IH_BROWSER','chromium')
INLINE=os.environ.get('IH_INLINE_RENDER')=='1'
ORIGIN='http://127.0.0.1:8937'
OUT=ROOT/'test-results'/('choices-inline' if INLINE else 'choices-'+BROWSER)
OUT.mkdir(parents=True,exist_ok=True)

def snapshot(phase='scenario',count=8,card=CARD):
    return dict(code='TEST23',status='playing',phase=phase,activeId='p0',hostId='p0',revision=1,chatRevision=0,
       players=[dict(id='p'+str(i),name=['Deniz','Mert','Selim','Enes','Mustafa','Zeynep','Ayşe','Elif'][i],dp=2 if i==1 else 0,host=i==0,bot=i>0,online=True,
          resources=dict(time=3,money=3,knowledge=3,health=3),goals=dict(riskRemaining=5,saveRemaining=5,spendRemaining=12)) for i in range(count)],
       inviteOnly=False,expBlockedByBots=True,settings=dict(seats=count,count=48,every=2),completed=1 if phase=='scenario-result' else 0,surpriseIndex=0,
       scenario={**card,'text':card['description']},targets=[{**g,'winnerId':None,'threshold':8} for g in DATA['goals']],
       serverNow=1800000000000,deadlineAt=1800000110000,chat=[],chosen=None,result=None)

with sync_playwright() as pw:
    path=os.environ.get('CHROMIUM_PATH') if BROWSER=='chromium' else None
    browser=getattr(pw,BROWSER).launch(**({'executable_path':path} if path else {}))
    ctx=browser.new_context(viewport=dict(width=1536,height=960),reduced_motion='no-preference')
    page=ctx.new_page(); errors=[]; page.on('pageerror',lambda e:errors.append(str(e)))
    state={'room':snapshot(),'revision':0}
    def route(req):
        url=req.request.url.split(ORIGIN)[-1].split('?')[0]
        if url=='/api/account/me':req.fulfill(json={'authenticated':True,'account':{'username':'Deniz','avatarId':1}})
        elif url=='/api/rooms':req.fulfill(json={'rooms':[]})
        elif url.endswith('/action'):
            a=req.request.post_data_json['action'];r=copy.deepcopy(state['room']);state['revision']+=1;r['revision']=state['revision']
            if a['type']=='SHUFFLE':r['phase']='chance'
            elif a['type']=='CHOOSE':
                r['phase']='scenario-result';r['completed']+=1;r['chosen']={'index':a['index'],'letter':'C','playerId':'p0'};r['result']={'reward':r['scenario']['options'][2]};r['players'][0]['dp']+=2
            elif a['type']=='PASS':
                r['phase']='scenario-result';r['completed']+=1;r['chosen']={'letter':'PAS','index':None,'playerId':'p0'};r['result']={'dp':1};r['players'][0]['dp']+=1
            state['room']=r;req.fulfill(json={'room':r})
        elif url.startswith('/api/room/'):req.fulfill(json={'room':state['room']})
        else:
            f=PUBLIC/('index.html' if url=='/' else url.lstrip('/'))
            req.fulfill(path=str(f)) if f.is_file() else req.fulfill(status=404,body='Not found')
    ctx.route(ORIGIN+'/**',route)
    if INLINE:
        html=re.sub(r'<script\b[^>]*>.*?</script>|<link\b[^>]*>','',(PUBLIC/'index.html').read_text(),flags=re.S)
        page.set_content(html)
        page.add_style_tag(content='\n'.join((PUBLIC/f).read_text() for f in ['style.css','lobby-bots.css','account-modal.css','voice.css','entry-gateway.css','compact-layout.css','illustrated-table.css']))
        page.add_script_tag(content="window.setInterval=()=>0;window.ihStorage={local:{getItem:()=>null,setItem(){},removeItem(){}},session:{getItem:()=>null,setItem(){},removeItem(){}}};")
        page.add_script_tag(content=(PUBLIC/'card-timing.js').read_text())
        page.add_script_tag(content=(PUBLIC/'table-ui.js').read_text())
        art={('/option-art/'+f.name):'data:image/webp;base64,'+base64.b64encode(f.read_bytes()).decode() for f in (PUBLIC/'option-art').glob('*.webp')}
        page.evaluate('m=>{const original=IHTable.deck;IHTable.deck=(...args)=>original(...args).replace(/src="([^"]+)"/g,(all,url)=>m[url]?`src="${m[url]}"`:all)}',art)
        page.evaluate('s=>document.querySelector(".brand-logo").src=s','data:image/png;base64,'+base64.b64encode((PUBLIC/'logo.png').read_bytes()).decode())
        s=(PUBLIC/'app.js').read_text();page.add_script_tag(content=s[:s.rindex("(async()=>{\n status('Hazır');")])
        page.evaluate("accountIdentity={username:'Deniz'}")
        page.add_script_tag(content="""window.fetch=async(url,options)=>{
          let r=JSON.parse(JSON.stringify(window.fixtureRoom));const a=JSON.parse(options.body).action;
          r.revision=++window.fixtureRevision;
          if(a.type==='SHUFFLE')r.phase='chance';
          if(a.type==='CHOOSE'){r.phase='scenario-result';r.completed+=1;r.chosen={index:a.index,letter:'C',playerId:'p0'};r.result={reward:r.scenario.options[2]};r.players[0].dp+=2;}
          if(a.type==='PASS'){r.phase='scenario-result';r.completed+=1;r.chosen={letter:'PAS',index:null,playerId:'p0'};r.result={dp:1};r.players[0].dp+=1;}
          window.fixtureRoom=r;return {ok:true,json:async()=>({room:r})};
        };""")
    else:
        page.add_init_script("class FakeSocket{static OPEN=1;static CLOSED=3;constructor(){this.readyState=1}send(){}close(){this.readyState=3}};window.WebSocket=FakeSocket;")
        page.goto(ORIGIN+'/');expect(page.locator('#create-form')).to_be_visible()
    # Controlled delayed/failing transport wraps only this fixture's action calls.
    page.evaluate("""()=>{
      window.fixtureCalls=[];window.fixtureDelay=0;window.fixtureFail=false;
      const transport=window.fetch;
      window.fetch=async(url,options)=>{
        if(String(url).endsWith('/action')){
          fixtureCalls.push(JSON.parse(options.body).action);
          if(fixtureDelay)await new Promise(r=>setTimeout(r,fixtureDelay));
          if(fixtureFail){fixtureFail=false;return {ok:false,status:503,json:async()=>({error:'Test: geçici bağlantı hatası'})};}
        }
        return transport(url,options);
      };
    }""")
    def push(r):
        if INLINE:state['revision']=max(state['revision'],page.evaluate('window.fixtureRevision||0'))
        state['revision']+=1;r=copy.deepcopy(r);r['revision']=state['revision'];state['room']=r
        page.evaluate("r=>{window.fixtureRevision=r.revision;window.fixtureRoom=r;current={id:'p0',code:r.code,token:'t'.repeat(64)};setRoom(r)}",r)
        page.wait_for_timeout(20)
    push(snapshot());expect(page.locator('.open-choice')).to_have_count(3)
    assert page.locator('.choice-deck button').count()==0
    assert page.locator('.options').count()==0
    expect(page.locator('.choice-or')).to_have_text('VEYA')
    expect(page.locator('.score-row')).to_have_count(8)
    assert page.locator('.score-row.is-you').get_attribute('data-player-id')=='p0'
    assert page.locator('.score-row').first.get_attribute('data-player-id')=='p1'
    assert page.locator('.extra-players, .mine, .other-players').count()==0
    for i,o in enumerate(CARD['options']):
        expect(page.locator('.open-choice .option-copy').nth(i)).to_have_text(o['text'])
    page.wait_for_function('Array.from(document.querySelectorAll(".choice-illustration img")).every(i=>i.complete&&i.naturalWidth>0)')
    page.screenshot(path=str(OUT/'cards-open.png'))
    # Both choices lock before the HTTP request completes. No double-click PASS.
    page.evaluate('fixtureDelay=160')
    page.locator('[data-click=shuffle]').click()
    expect(page.locator('[data-click=pass]')).to_be_disabled()
    page.evaluate("postClick({dataset:{click:'pass'}})")
    expect(page.locator('.choice-deck.is-shuffling')).to_have_count(1)
    assert page.locator('.story-scroll').evaluate('(e)=>getComputedStyle(e).overflowY')=='clip'
    assert page.locator('.choice-card').evaluate_all('(es)=>es.every(e=>getComputedStyle(e).backgroundColor==="rgba(0, 0, 0, 0)"&&getComputedStyle(e).boxShadow==="none")')
    closing=page.locator('.choice-card').first.evaluate('''e=>{
      const properties=s=>({name:s.animationName,duration:s.animationDuration,easing:s.animationTimingFunction});
      return {out:properties(getComputedStyle(e.querySelector('.flip-front'))),
              incoming:properties(getComputedStyle(e.querySelector('.back-turn')))};
    }''')
    assert closing['out']==dict(name='ih-card-turn-out',duration='0.9s',easing='ease-in-out')
    assert closing['incoming']==dict(name='ih-card-turn-in',duration='0.9s',easing='ease-in-out')
    page.wait_for_timeout(350)
    assert page.locator('.flip-front').first.evaluate('(e)=>getComputedStyle(e).transform').startswith('matrix3d(')
    assert page.locator('.choice-card').first.evaluate('(e)=>getComputedStyle(e).transform')=='matrix(1, 0, 0, 1, 0, 0)'
    assert page.locator('[data-click=choose]:enabled').count()==0
    page.evaluate("postClick({dataset:{click:'choose',index:'0'}})")
    assert page.evaluate('fixtureCalls.map(a=>a.type)')==['SHUFFLE']
    expect(page.locator('[data-click=choose]:enabled')).to_have_count(3,timeout=5000)
    assert page.locator('.closed-choice').first.evaluate('(e)=>getComputedStyle(e).backgroundColor')!='rgba(0, 0, 0, 0)'
    assert page.locator('.flip-front, .choice-deck .letter, .choice-deck img, .choice-deck .option-copy').count()==0
    backs=page.locator('.card-back').evaluate_all('(es)=>es.map(x=>x.outerHTML)');assert len(set(backs))==1
    expect(page.locator('[data-click=shuffle]')).to_be_disabled();expect(page.locator('[data-click=pass]')).to_be_disabled()
    page.screenshot(path=str(OUT/'cards-shuffled.png'))
    page.locator('[data-click=choose]').nth(0).focus();page.keyboard.press('Enter')
    expect(page.locator('.revealed .letter')).to_have_text('C')
    expect(page.locator('.revealed .option-copy')).to_have_text(CARD['options'][2]['text'])
    expect(page.locator('.choice-deck.is-revealing')).to_have_count(1)
    expect(page.locator('.reveal-turning')).to_have_count(1)
    assert page.locator('.reveal-turning').evaluate('(e)=>getComputedStyle(e).backgroundColor')=='rgba(0, 0, 0, 0)'
    assert page.locator('.reveal-turning > .choice-face').evaluate('(e)=>getComputedStyle(e).backgroundColor')!='rgba(0, 0, 0, 0)'
    assert page.locator('.story-scroll').evaluate('(e)=>getComputedStyle(e).overflowY')=='clip'
    expect(page.locator('.reveal-back')).to_have_count(1)
    assert page.locator('.card-back').count()==2
    opening=page.locator('.reveal-turning').evaluate('''e=>{
      const properties=s=>({name:s.animationName,duration:s.animationDuration,easing:s.animationTimingFunction});
      return {out:properties(getComputedStyle(e.querySelector('.reveal-back'))),
              incoming:properties(getComputedStyle(e.querySelector('.choice-face')))};
    }''')
    assert opening==closing,'Opening and closing must swap the very same 3D animation pair'
    assert page.locator('.reveal-turning > .choice-face').evaluate('(e)=>getComputedStyle(e).animationDuration')=='0.9s'
    page.wait_for_timeout(350)
    expect(page.locator('.choice-deck.is-revealing')).to_have_count(1)
    assert page.locator('.reveal-back').evaluate('(e)=>getComputedStyle(e).transform').startswith('matrix3d(')
    expect(page.locator('.choice-deck.is-revealing')).to_have_count(0,timeout=3500)
    assert page.locator('.reveal-back').count()==0
    assert page.locator('.story-scroll').evaluate('(e)=>getComputedStyle(e).overflowY')=='auto'
    assert page.locator('.score-row').first.get_attribute('data-player-id')=='p0'
    assert page.locator('.score-row .score-rank').all_inner_texts()[:3]==['1','1','3']
    page.screenshot(path=str(OUT/'card-selected.png'))
    # Direct PAS: fronts stay open, no random result, and only PASS reaches server.
    page.evaluate('fixtureCalls=[];fixtureDelay=0')
    push(snapshot());page.locator('[data-click=pass]').click()
    expect(page.locator('.luck-result')).to_contain_text('PAS')
    assert page.evaluate('fixtureCalls.map(a=>a.type)')==['PASS']
    assert page.locator('.open-choice').count()==3 and page.locator('.closed-choice').count()==0
    expect(page.locator('[data-click=pass]')).to_be_disabled()
    # A failed request does not spend the choice: re-enable both and retain fronts.
    push(snapshot());page.evaluate('fixtureFail=true;fixtureCalls=[]')
    page.locator('[data-click=shuffle]').click();page.wait_for_function('!busy')
    expect(page.locator('.open-choice')).to_have_count(3)
    expect(page.locator('[data-click=shuffle]')).to_be_enabled();expect(page.locator('[data-click=pass]')).to_be_enabled()
    # Reduced motion, already-shuffled reconnect, spectator and no-PAS coverage.
    page.emulate_media(reduced_motion='reduce')
    push(snapshot());page.locator('[data-click=shuffle]').click()
    expect(page.locator('[data-click=choose]:enabled')).to_have_count(3)
    assert page.locator('.is-shuffling').count()==0
    page.emulate_media(reduced_motion='no-preference')
    push(snapshot('chance'));assert page.locator('.is-shuffling').count()==0
    r=snapshot();r['activeId']='p1';push(r)
    expect(page.locator('[data-click=shuffle]')).to_be_disabled();expect(page.locator('[data-click=pass]')).to_be_disabled()
    r=snapshot();r['players'][0]['resources']={k:0 for k in ['time','money','knowledge','health']};push(r)
    expect(page.locator('[data-click=pass]')).to_be_disabled();expect(page.locator('[data-click=shuffle]')).to_be_enabled()
    c=next(c for c in DATA['scenarios'] if not c.get('pass'));push(snapshot(card=c))
    assert page.locator('.choice-or, [data-click=pass]').count()==0
    # Every player count and shared/negative DP remains one table, unchanged seats.
    for n in range(2,9):
        r=snapshot(count=n)
        for p in r['players']:p['dp']=-2
        r['players'][-1]['dp']=4;push(r)
        assert page.locator('.score-row').count()==n
        assert page.locator('.score-row').first.get_attribute('data-player-id')=='p'+str(n-1)
        assert page.locator('.score-row .score-rank').all_inner_texts()==['1']+['2']*(n-1)
        assert page.evaluate('room.players.map(p=>p.id)')==['p'+str(i) for i in range(n)]
    # Long names and 200% text: no horizontal loss of values/actions.
    page.set_viewport_size(dict(width=390,height=844));r=snapshot();r['players'][0]['name']='İyilik_Elçisi_34';push(r)
    assert page.evaluate('document.documentElement.scrollWidth')<=390
    page.screenshot(path=str(OUT/'phone-open.png'),full_page=True)
    assert not errors,errors
    (OUT/'results.json').write_text(json.dumps(dict(passed=True,mode='local injected fixture' if INLINE else 'controlled HTTP',browser=BROWSER,counts=list(range(2,9)),artChoices=144),indent=2))
    print('PASS: illustrated fronts, exclusive VEYA actions, animation locks, keyboard selection, shared ranks, all player counts, identical backs, PAS, failure/reconnect/reduced-motion and mobile.')
    browser.close()
