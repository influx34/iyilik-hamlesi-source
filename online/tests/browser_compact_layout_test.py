"""Fixed-table regression: real shipped UI with controlled HTTP fixtures, no live rooms.
IH_BROWSER selects Chromium/Firefox/WebKit. IH_INLINE_RENDER=1 runs only offline
layout assertions in restricted render environments; it is NOT end-to-end coverage.
"""
import copy
import base64
import json
import os
import re
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / 'online/public'
DATA = json.loads((ROOT / 'src/data.json').read_text())
ORIGIN = 'http://127.0.0.1:8936'
BROWSER = os.environ.get('IH_BROWSER', 'chromium')
INLINE = os.environ.get('IH_INLINE_RENDER') == '1'
OUT = ROOT / 'test-results' / ('compact-inline' if INLINE else 'compact-' + BROWSER)
OUT.mkdir(parents=True, exist_ok=True)
LONGEST = max(DATA['scenarios'], key=lambda c: len(c['description']) + sum(len(o['text']) for o in c['options']) + len(c.get('pass', {}).get('text', '')))
EVENT = max(DATA['surprises'], key=lambda c: len(c['description']))
NAMES = ['Deniz', 'Barış', 'Hasan', 'Alper', 'Zeynep', 'Ayşe', 'Mehmet', 'Elif']
ROOMS = [dict(code='ABC' + str(230 + i), joined=2, seats=4, count=48, every=2) for i in range(20)]
PHASES = ['ready', 'scenario', 'chance', 'scenario-result', 'surprise-ready', 'auction', 'surprise-result']
SIZES = [(1536, 960), (1440, 900), (1366, 768), (1280, 720), (1180, 768), (1024, 768), (768, 1024), (390, 844), (320, 640)]

def snapshot(phase='scenario', count=8):
    players = [dict(id=f'p{i}', name=n, host=i == 0, online=True, bot=i in (1, 2, 3), dp=i,
                    resources=dict(time=8, money=8, knowledge=8, health=8),
                    goals=dict(riskRemaining=5, saveRemaining=6, spendRemaining=12)) for i, n in enumerate(NAMES[:count])]
    card = {**LONGEST, 'text': LONGEST['description']}
    return dict(code='TEST23', status='waiting' if phase == 'waiting' else 'playing', phase=phase,
                hostId='p0', activeId='p0', revision=1, chatRevision=0, inviteOnly=False, expBlockedByBots=True,
                settings=dict(seats=count, count=48, every=2), players=players,
                targets=[{**g, 'winnerId': None, 'threshold': 9} for g in DATA['goals']], completed=12,
                surpriseIndex=2, serverNow=1800000000000, deadlineAt=1800000106000, chat=[], scenario=card,
                chosen=dict(index=1, letter='B', playerId='p0') if phase == 'scenario-result' else None,
                result=dict(reward=card['options'][1]), event={**EVENT, 'text': EVENT['description']},
                eventResult=dict(burned=False, awards=[dict(playerId='p0', dp=3)]),
                auction=dict(stage='open', leaders=['p0'], withdrawn=[], bids={f'p{i}': EVENT['cost'] for i in range(count)}, consent={}, reopens=0, maxReopens=2))

METRICS = """() => {
 const box=s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();
   return {x:r.x,y:r.y,w:r.width,h:r.height,b:r.bottom,scroll:e.scrollHeight,client:e.clientHeight}};
 return {page:{h:document.documentElement.scrollHeight,w:document.documentElement.scrollWidth},
   header:box('.bar'),stage:box('.gamearea'),rail:box('.extra-players'),read:box('.story-scroll'),
   luck:box('.luck-slot'),chat:box('.chat-compose'),actions:box('.auction-actions')};
}"""

def close_enough(a, b):
    return all(abs(a[k] - b[k]) < 1.1 for k in ['x', 'y', 'w', 'h'])

with sync_playwright() as pw:
    executable = os.environ.get('CHROMIUM_PATH') if BROWSER == 'chromium' else None
    browser = getattr(pw, BROWSER).launch(**({'executable_path': executable} if executable else {}))
    report = dict(browser=BROWSER, mode='offline-layout-only' if INLINE else 'controlled-http-browser',
                  longestCard=LONGEST['id'], cases=[], interactions=False)
    for width, height in SIZES:
        context = browser.new_context(viewport=dict(width=width, height=height), reduced_motion='reduce')
        page = context.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        state = dict(room=snapshot(), actions=[], revision=0)
        def route(req):
            path = req.request.url.split(ORIGIN)[-1].split('?')[0]
            if path == '/api/account/me':
                req.fulfill(json={'authenticated': True, 'account': {'username': 'Deniz', 'avatarId': 1}})
            elif path == '/api/rooms':
                req.fulfill(json={'rooms': ROOMS})
            elif path.startswith('/api/voice/'):
                req.fulfill(json={'enabled': True, 'peers': [], 'blockedIds': [], 'blocked': False})
            elif path.endswith('/chat'):
                payload = req.request.post_data_json
                req.fulfill(json={'message': dict(id='message1', playerId='p0', name='Deniz', text=payload['text']), 'chatRevision': 1})
            elif path.endswith('/action'):
                action = req.request.post_data_json['action']; state['actions'].append(action)
                r = copy.deepcopy(state['room']); state['revision'] += 1; r['revision'] = state['revision']
                if action['type'] == 'SHUFFLE': r['phase'] = 'chance'
                elif action['type'] == 'CHOOSE':
                    r['phase'] = 'scenario-result'; r['chosen'] = dict(index=action['index'], letter='B', playerId='p0')
                    r['result'] = dict(reward=r['scenario']['options'][1])
                elif action['type'] == 'PASS':
                    r['phase'] = 'scenario-result'; r['chosen'] = dict(index=None, letter='PAS', playerId='p0'); r['result'] = dict(dp=1)
                elif action['type'] == 'BID': r['auction']['bids']['p0'] = action['offer']
                state['room'] = r; req.fulfill(json={'room': r})
            elif path.startswith('/api/room/'):
                req.fulfill(json={'room': state['room']})
            else:
                asset = PUBLIC / ('index.html' if path == '/' else path.lstrip('/'))
                req.fulfill(path=str(asset)) if asset.is_file() else req.fulfill(status=404, body='Not found')
        context.route(ORIGIN + '/**', route)
        if INLINE:
            html = re.sub(r'<script\b[^>]*>.*?</script>|<link\b[^>]*>', '', (PUBLIC / 'index.html').read_text(), flags=re.S)
            page.set_content(html)
            page.add_style_tag(content='\n'.join((PUBLIC / f).read_text() for f in ['style.css', 'lobby-bots.css', 'account-modal.css', 'voice.css', 'entry-gateway.css', 'compact-layout.css', 'illustrated-table.css']))
            page.add_script_tag(content="window.setInterval=()=>0;window.ihStorage={local:{getItem:()=>null,setItem(){},removeItem(){}},session:{getItem:()=>null,setItem(){},removeItem(){}}};")
            # Local-only illustration embedding, never changes production sources.
            art = {('/option-art/' + f.name): 'data:image/webp;base64,' + base64.b64encode(f.read_bytes()).decode() for f in (PUBLIC/'option-art').glob('*.webp')}
            page.add_script_tag(content=(PUBLIC / 'card-timing.js').read_text())
            page.add_script_tag(content=(PUBLIC / 'table-ui.js').read_text())
            page.evaluate('m=>{const original=IHTable.deck;IHTable.deck=(...args)=>original(...args).replace(/src="([^"]+)"/g,(all,url)=>m[url]?`src="${m[url]}"`:all)}', art)
            page.evaluate('s=>{document.querySelector(".brand-logo").src=s}', 'data:image/png;base64,' + base64.b64encode((PUBLIC/'logo.png').read_bytes()).decode())
            script = (PUBLIC / 'app.js').read_text()
            page.add_script_tag(content=script[:script.rindex("(async()=>{\n status('Hazır');")])
            page.evaluate("r=>{accountIdentity={username:'Deniz'};rooms=r;render()}", ROOMS)
        else:
            page.add_init_script("""class FakeSocket {static OPEN=1;static CLOSED=3;
              constructor(){this.readyState=1}send(){}close(){this.readyState=3}};window.WebSocket=FakeSocket;""")
            page.goto(ORIGIN + '/')
            expect(page.locator('#create-form')).to_be_visible()
        page.wait_for_timeout(80)
        def push(r):
            state['revision'] += 1; r = copy.deepcopy(r); r['revision'] = state['revision']; state['room'] = r
            page.evaluate("r=>{current={id:'p0',code:r.code,token:'t'.repeat(64)};setRoom(r)}", r)
            page.wait_for_timeout(40)
        home = page.evaluate(METRICS)
        assert home['page']['w'] <= width + 1, ('home overflow', width, home)
        if width >= 1180:
            assert home['page']['h'] <= height + 1, ('home scroll', width, home)
            for selector in ['#create-form button[type=submit]', '#room-code-form button']:
                b = page.locator(selector).bounding_box(); assert b['y'] + b['height'] <= height
            assert page.evaluate("()=>{const e=document.querySelector('.rooms');return e.scrollHeight>e.clientHeight}"), 'Long room list must scroll locally'
        for count in (4, 8):
            r = snapshot('waiting', count); r['inviteOnly'] = True
            push(r)
            if not INLINE: page.evaluate('async()=>await window.ihVoice.refresh()')
            lobby = page.evaluate(METRICS)
            assert lobby['page']['w'] <= width + 1, ('lobby x overflow', width)
            if width >= 1180:
                assert lobby['chat']['b'] <= height + 1, ('composer below viewport', width, count, lobby)
                assert lobby['page']['h'] <= height + 1, ('lobby page scroll', width, count, lobby)
        # Full bot and full human lobbies cover removal controls and seven voice members.
        if width >= 1180:
            for bots in (False, True):
                r = snapshot('waiting'); r['inviteOnly'] = True
                for player in r['players'][1:]: player['bot'] = bots
                push(r)
                if not INLINE: page.evaluate('async()=>await window.ihVoice.refresh()')
                assert page.evaluate(METRICS)['page']['h'] <= height + 1, ('full lobby', width, bots)
        counts = (2, 4, 5, 8) if width == 1536 else (8,)
        for count in counts:
            baseline = None
            for phase in PHASES:
                push(snapshot(phase, count))
                m = page.evaluate(METRICS)
                assert m['page']['w'] <= width + 1, (phase, width, 'horizontal overflow', m)
                assert page.locator('.bar #countdown').count() == 1
                assert page.locator('#countdown').count() == 1
                assert page.locator('.score-table tbody .score-row').count() == count
                assert page.locator('.extra-players, .mine, .other-players').count() == 0
                if width >= 1180: assert m['page']['h'] <= height + 1, (phase, width, 'page scroll', m)
                if baseline and width >= 600:
                    assert close_enough(baseline['stage'], m['stage']), ('stage moved', width, count, phase, baseline, m)
                    if m['rail']: assert close_enough(baseline['rail'], m['rail']), ('rail moved', width, phase)
                else: baseline = m
                if m['luck']: assert m['luck']['b'] <= m['stage']['b'] + 1, ('chance actions clipped', width, phase)
                if phase in ('scenario', 'chance', 'scenario-result'):
                    assert page.locator('.story-scroll .pass-choice').count() == 0, ('duplicate PAS row', width, phase)
                    assert page.locator('.luck-slot .chance-pass').count() == (1 if LONGEST.get('pass') else 0)
                    if LONGEST.get('pass'):
                        assert page.locator('.chance-pass-text').inner_text() == LONGEST['pass']['text']
                        assert page.locator('.chance-pass-cost').inner_text().startswith('Bedel: ')
                        assert page.locator('.chance-pass-reward').inner_text() == f"+{LONGEST['pass']['reward']} DP kazanırsın."
                        assert page.locator('.chance-pass-button').is_enabled() == (phase == 'scenario')
                    assert page.locator('.choice-or').count() == (1 if LONGEST.get('pass') else 0)
                    if phase == 'scenario':
                        assert page.locator('.choice-deck .open-choice').count() == 3
                        assert page.locator('.choice-deck button').count() == 0
                    elif phase == 'chance':
                        assert page.locator('.choice-deck button').count() == 3
                        assert page.locator('.choice-deck .option-copy, .choice-deck img, .choice-deck .letter').count() == 0
                if width >= 900:
                    assert page.evaluate("""() => {
                      const rail=document.querySelector('.live-scoreboard').getBoundingClientRect();
                      const last=document.querySelector('.score-row:last-child').getBoundingClientRect();
                      const stage=document.querySelector('.gamearea').getBoundingClientRect();
                      return last.bottom<=rail.bottom && rail.left>=stage.right;
                    }"""), ('all players must fit in right-side table', width, count, phase)
                if m['actions']: assert m['actions']['b'] <= m['stage']['b'] + 1, ('auction controls clipped', width, phase)
                report['cases'].append(dict(width=width, height=height, seats=count, phase=phase, metrics=m))
                if width == 1536 and count == 8 and phase in ['scenario', 'chance', 'scenario-result', 'auction']:
                    page.screenshot(path=str(OUT / (phase + '.png')))
        # Regression: no A/B/C description may require its own scrollbar,
        # on any supported viewport and with any of the 144 real option texts.
        # Whole-page scroll is acceptable on very small screens; nested choice
        # text scrolling is not. The reward badge must remain below the text.
        text_fits = page.evaluate("""cards => cards.flatMap(c => {
            room.scenario = {...c, text:c.description}; room.phase='scenario'; render();
            return [...document.querySelectorAll('.choice-deck.is-open .choice-card')].map((card,i) => {
                const text = card.querySelector('.option-copy');
                const reward = card.querySelector('.detail');
                const textRect = text.getBoundingClientRect();
                const rewardRect = reward.getBoundingClientRect();
                const cardRect = card.getBoundingClientRect();
                return {id:c.id+'-'+c.options[i].letter,
                    missingText:text.textContent!==c.options[i].text,
                    hiddenText:text.scrollHeight-text.clientHeight,
                    overflow:getComputedStyle(text).overflowY,
                    overlap:textRect.bottom-rewardRect.top,
                    rewardClip:rewardRect.bottom-cardRect.bottom};
            });
        })""", DATA['scenarios'])
        assert len(text_fits) == 144
        bad_text = [x for x in text_fits if x['missingText'] or x['hiddenText']>2
                    or x['overflow'] in ('scroll','auto','hidden','clip')
                    or x['overlap']>2 or x['rewardClip']>2]
        assert not bad_text, ('option text cropped or scrollable', width, height, bad_text[:10])
        report.setdefault('fullChoiceTexts', []).append(dict(width=width,height=height,choices=len(text_fits)))
        # Selected post-shuffle result must reuse the original open front
        # reading layout. Verify all 144 canonical outcomes at every size.
        result_fits = page.evaluate("""cards => cards.flatMap(c => c.options.map((o,i) => {
            room.scenario={...c,text:c.description};room.phase='scenario';
            room.chosen=null;room.result=null;render();
            const original=document.querySelectorAll('.choice-deck.is-open .open-choice')[i];
            const originalWidth=original.getBoundingClientRect().width;
            const originalImage=original.querySelector('.choice-illustration').getBoundingClientRect();
            const originalFont=getComputedStyle(original.querySelector('.option-copy')).fontSize;
            room.phase='scenario-result';room.chosen={index:i,letter:o.letter,playerId:room.activeId};
            room.result={reward:o};render();
            const revealed=document.querySelector('.choice-deck.is-revealed .revealed');
            if(!revealed)return {id:c.id+'-'+o.letter,missing:true};
            const text=revealed.querySelector('.option-copy'),reward=revealed.querySelector('.detail');
            const textRect=text.getBoundingClientRect(),rewardRect=reward.getBoundingClientRect();
            const cardRect=revealed.getBoundingClientRect();
            const imageRect=revealed.querySelector('.choice-illustration').getBoundingClientRect();
            return {id:c.id+'-'+o.letter,missing:false,
                textOK:text.textContent===o.text,
                closed:document.querySelectorAll('.choice-deck .card-back').length,
                widthDiff:Math.abs(cardRect.width-originalWidth),
                imageHeightDiff:Math.abs(imageRect.height-originalImage.height),
                fontOK:getComputedStyle(text).fontSize===originalFont,
                clippedText:text.scrollHeight-text.clientHeight,
                overflow:getComputedStyle(text).overflowY,
                overlap:textRect.bottom-rewardRect.top,
                rewardClip:rewardRect.bottom-cardRect.bottom};
        }))""", DATA['scenarios'])
        assert len(result_fits)==144
        bad_results=[x for x in result_fits if x.get('missing') or not x['textOK'] or x['closed']!=2
                     or x['widthDiff']>1.5 or (width>=600 and x['imageHeightDiff']>1.5)
                     or not x['fontOK'] or x['clippedText']>2
                     or x['overflow'] in ('scroll','auto','hidden','clip')
                     or x['overlap']>2 or x['rewardClip']>2]
        assert not bad_results, ('chosen card reverted to cramped layout', width,height,bad_results[:10])
        report.setdefault('revealedResultTexts', []).append(dict(width=width,height=height,choices=len(result_fits)))
        if width == 1536:
            # Every canonical scenario INCLUDING real PAS text; no shortened mock copy.
            push(snapshot())
            all_cards = page.evaluate("""cards=>cards.map(c=>{room.scenario={...c,text:c.description};room.phase='scenario';render();
              const e=document.querySelector('.story-scroll');return {id:c.id,overflow:e.scrollHeight-e.clientHeight,faces:document.querySelectorAll('.choice-face').length}})""", DATA['scenarios'])
            assert all(x['overflow'] <= 1 for x in all_cards), ('full-size scenario clipping', all_cards)
            report['allCanonicalScenarios'] = all_cards
            # PAS is present only on appropriate cards, never doubled in the reading area.
            pas_cases = page.evaluate("""cards => cards.map(c=>{
                room.scenario={...c,text:c.description};room.phase='scenario';render();
                return {id:c.id,hasPass:!!c.pass,slots:document.querySelectorAll('.chance-pass').length,
                    inStory:document.querySelectorAll('.story-scroll .pass-choice').length,
                    matches:!c.pass || document.querySelector('.chance-pass-text').textContent.trim()===c.pass.text};
            })""", DATA['scenarios'])
            assert all(x['slots']==int(x['hasPass']) and x['inStory']==0 and x['matches'] for x in pas_cases), ('PAS visibility', pas_cases)
            report['pasScenarios'] = pas_cases
            # The approved Yeni Öğrenci example must show its complete PAS text beside the cards.
            new_student = next(c for c in DATA['scenarios'] if c['id']=='OK-05')
            r=snapshot();r['scenario']={**new_student, 'text':new_student['description']};push(r)
            expect(page.locator('.chance-pass-text')).to_have_text(new_student['pass']['text'])
            assert page.locator('.chance-pass-button').is_enabled()
            page.screenshot(path=str(OUT / 'yeni-ogrenci-pas-yanda.png'))
            # All surprise cards, two-resource forms and tie states stay within the same frame.
            events = page.evaluate("""events=>events.flatMap(e=>['open','tie-two','tie-many','rejected'].map(stage=>{
              room.event={...e,text:e.description};room.phase='auction';room.auction.stage=stage;render();
              const a=document.querySelector('.auction-actions').getBoundingClientRect();
              const b=document.querySelector('.gamearea').getBoundingClientRect();return {id:e.id,stage,overflow:a.bottom-b.bottom};}))""", DATA['surprises'])
            assert all(x['overflow'] <= 1 for x in events), ('surprise clipping', events)
            report['allCanonicalSurprises'] = events
            # Very short desktop windows keep a readable, scrollable stage.
            page.set_viewport_size(dict(width=1280, height=540))
            push(snapshot('chance'))
            short = page.evaluate(METRICS)
            assert short['read']['client'] >= 100, ('collapsed reading region', short)
            assert short['luck']['b'] <= short['stage']['b'] + 1
            page.evaluate('window.scrollTo(0,400)')
            page.wait_for_timeout(60)
            assert abs(page.locator('.bar').bounding_box()['y']) < 1.1
            page.set_viewport_size(dict(width=width, height=height))
            page.evaluate('window.scrollTo(0,0)')
            if not INLINE:
                push(snapshot())
                frame = page.locator('.gamearea').bounding_box()
                page.locator('[data-click=shuffle]').click()
                expect(page.locator('[data-click=choose]')).to_have_count(3)
                expect(page.locator('[data-click=pass]')).to_be_disabled()
                page.locator('[data-click=choose][data-index="2"]').click()
                expect(page.locator('.revealed .letter')).to_have_text('B')
                assert state['actions'][-1] == {'type': 'CHOOSE', 'index': 2}
                assert close_enough(dict(x=frame['x'], y=frame['y'], w=frame['width'], h=frame['height']), page.evaluate(METRICS)['stage'])
                assert page.locator('.chance-card:not(.revealed)').count() == 2
                push(snapshot())
                page.locator('[data-click=pass]').click()
                expect(page.locator('.luck-result')).to_contain_text('PAS')
                assert page.locator('.revealed').count() == 0
                push(snapshot('auction'))
                key = next(iter(EVENT['cost']))
                field = page.locator('#offer-' + key); field.fill('7'); field.focus()
                r = copy.deepcopy(state['room']); r['auction']['bids']['p1'][key] = 5; push(r)
                assert field.input_value() == '7' and page.evaluate('document.activeElement.id') == 'offer-' + key
                page.locator('#bid-form button').click()
                page.wait_for_function('!busy')
                assert state['actions'][-1]['type'] == 'BID' and state['actions'][-1]['offer'][key] == 7
                before = page.evaluate(METRICS)
                page.locator('#game-comms summary').click()
                page.locator('#chat-text').fill('Taslak mesaj'); page.locator('#chat-text').focus()
                push(state['room'])
                assert page.locator('#game-comms').get_attribute('open') is not None
                assert page.locator('#chat-text').input_value() == 'Taslak mesaj'
                assert page.evaluate('document.activeElement.id') == 'chat-text'
                assert close_enough(before['stage'], page.evaluate(METRICS)['stage'])
                page.locator('#chat-form button').click()
                expect(page.locator('#chat-messages')).to_contain_text('Taslak mesaj')
                page.keyboard.press('Escape')
                assert not page.evaluate("document.querySelector('#game-comms').open")
                ids = page.locator('.score-row').evaluate_all('(es)=>es.map(e=>e.dataset.playerId)')
                r = copy.deepcopy(state['room']); r['activeId'] = 'p7'; r['players'][0]['dp'] = 100; push(r)
                assert page.locator('.score-row').first.get_attribute('data-player-id') == 'p0'
                assert page.locator('.score-row').evaluate_all('(es)=>es.map(e=>e.dataset.playerId)') != ids
                r = copy.deepcopy(state['room']); r['deadlineAt'] = r['serverNow'] + 2400; push(r)
                expect(page.locator('#countdown')).to_have_class(re.compile('urgent'))
                expect(page.locator('#countdown')).not_to_have_text('00:03', timeout=3500)
                page.evaluate('exitLocally()')
                expect(page.locator('#game-hud')).to_be_hidden()
                assert page.locator('#countdown').count() == 0
                assert page.evaluate('communicationsOpen') is False
                report['interactions'] = True
        if width < 1180:
            page.evaluate('window.scrollTo(0,500)')
            page.wait_for_timeout(60)
            header = page.locator('.bar').bounding_box()
            timer = page.locator('#countdown').bounding_box()
            assert abs(header['y']) < 1.1 and timer['y'] >= 0 and timer['y'] + timer['height'] <= height, ('sticky header', width, header, timer)
        assert not errors, (width, errors)
        context.close()
    browser.close()
    (OUT / 'results.json').write_text(json.dumps(report, ensure_ascii=False, indent=2))
    print(f"PASS {report['mode']}: {len(report['cases'])} fixed-table cases, 48 full scenarios, 48 surprise/tie states; interactions={report['interactions']}")
