"""Real-browser regression checks for room creation and explicit leaving.
Network responses are controlled fixtures; server behavior is tested in lobby-smoke.mjs.
Run: python3 online/tests/browser_lobby_test.py (Playwright + Chromium required).
"""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
ORIGIN = 'http://127.0.0.1:8901'

with sync_playwright() as p:
    executable = os.environ.get('CHROMIUM_PATH') if os.environ.get('IH_BROWSER','chromium')=='chromium' else None
    browser = getattr(p, os.environ.get('IH_BROWSER', 'chromium')).launch(**({'executable_path': executable} if executable else {}))
    context = browser.new_context()
    page = context.new_page()
    errors, requests = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    state = {'room': None, 'leave_ok': True, 'gets': 0, 'signedIn': False, 'lookup': []}
    token = 'h' * 64

    def route(req):
        path = req.request.url.split(ORIGIN)[-1].split('?')[0]
        method = req.request.method
        if path == '/api/account/me':
            if state['signedIn']:
                req.fulfill(json={'authenticated':True,
                    'account':{'username':'Kod Oyuncusu','avatarId':5}})
            else:
                req.fulfill(json={'authenticated':False})
        elif path == '/api/room/PRAV23/lookup':
            state['lookup'].append(path)
            req.fulfill(json={'joinable': True})
        elif path == '/api/room/FULL23/lookup':
            req.fulfill(status=409,json={'error':'Oda dolu.'})
        elif path == '/api/room/FAKE23/lookup':
            req.fulfill(status=404,json={'error':'Oda bulunamadı veya süresi doldu.'})
        elif path == '/api/room/PRAV23/join' and method == 'POST':
            body=req.request.post_data_json
            requests.append(body)
            room={'code':'PRAV23','status':'waiting',
                'settings':{'seats':3,'count':12,'every':2},'hostId':'p0',
                'players':[{'id':'p0','name':'Özel Kurucu','host':True,'online':True},
                           {'id':'p1','name':body['name'],'host':False,'online':True}],
                'serverNow':1800000000000,'deadlineAt':None,'inviteOnly':True}
            state['room']=room
            req.fulfill(status=201,json={
                'code':'PRAV23','token':token,'playerId':'p1','room':room})
        elif path == '/api/rooms' and method == 'GET':
            state['gets'] += 1
            req.fulfill(json={'rooms': []})
        elif path == '/api/rooms' and method == 'POST':
            body = req.request.post_data_json
            requests.append(body)
            room = {'code': 'TEST23', 'status': 'waiting', 'settings': body['settings'],
                    'hostId': 'p0', 'players': [{'id': 'p0', 'name': body['name'], 'host': True, 'online': True}],
                    'serverNow': 1800000000000, 'deadlineAt': None}
            state['room'] = room
            req.fulfill(status=201, json={'code': 'TEST23', 'token': token, 'playerId': 'p0', 'room': room})
        elif path == '/api/room/PRAV23/leave':
            state['room'] = None
            req.fulfill(json={'ok':True,'deleted':False})
        elif path == '/api/room/TEST23/leave':
            assert req.request.headers['authorization'] == 'Bearer ' + token
            if state['leave_ok']:
                state['room'] = None
                req.fulfill(json={'ok': True, 'deleted': True})
            else:
                req.fulfill(status=503, json={'error': 'Test connection failure'})
        elif path == '/api/room/TEST23':
            req.fulfill(json={'room': state['room']})
        else:
            file = ROOT / 'online/public' / ('index.html' if path == '/' else path.lstrip('/'))
            if file.is_file():
                req.fulfill(path=str(file))
            else:
                req.fulfill(status=404, body='Not found')

    context.route(ORIGIN + '/**', route)
    # No external websocket is used by this DOM regression; integration tests use real sockets.
    page.add_init_script('''class FakeSocket {static OPEN=1;constructor(){this.readyState=1;}
      send(){} close(){this.readyState=3;}};window.WebSocket=FakeSocket;''')
    page.goto(ORIGIN)
    page.frame_locator('#entry-frame').locator('#continue-guest').click()
    page.locator('#entry-dialog').wait_for(state='hidden')
    page.wait_for_url(ORIGIN + '/')
    # The private room is never in public discovery, but the code entry is.
    assert page.locator('.rooms').inner_text().count('PRAV23') == 0
    page.locator('#room-code-input').fill('bad')
    assert not page.locator('#room-code-input').evaluate('(el) => el.checkValidity()')
    page.locator('#room-code-input').fill('fake23')
    page.locator('#room-code-form button[type="submit"]').click()
    page.wait_for_function("document.querySelector('#toast').textContent.includes('Oda bulunamadı')")
    page.locator('#room-code-input').fill('full23')
    page.locator('#room-code-form button[type="submit"]').click()
    page.wait_for_function("document.querySelector('#toast').textContent.includes('Oda dolu')")
    page.wait_for_function('!busy')
    page.locator('#room-code-input').fill('prav23')
    page.locator('#room-code-form button[type="submit"]').click()
    page.locator('#join-name').wait_for()
    assert 'DAVET KODU · PRAV23' in page.locator('#app').inner_text()
    # A guest chooses their nickname on the existing join screen.
    page.locator('#join-name').fill('Kod Misafiri')
    page.locator('#join-form button[type="submit"]').click()
    page.get_by_role('heading',name='Bekleme Odası').wait_for()
    assert requests[-1]['name']=='Kod Misafiri'
    # Leaving a private room must preserve the ordinary home screen.
    page.locator('[data-click="home"]').click()
    page.locator('#create-form').wait_for()
    assert state['room'] is None
    assert state['lookup'] == ['/api/room/PRAV23/lookup']

    page.locator('#create-name').fill('Deneme Oyuncusu')
    page.select_option('#seats', '2')
    page.select_option('#count', '12')
    page.select_option('#every', '3')
    # Mark form identity: refresh/filter must not even destroy the active input element.
    page.evaluate("window.originalForm=document.querySelector('#create-form')")
    page.locator('[data-click="refresh"]').click()
    page.select_option('#filter-seats', '2')
    page.select_option('#filter-every', '3')
    page.wait_for_timeout(5500)  # An actual automatic lobby refresh, not merely an explicit one.
    assert state['gets'] >= 3
    assert page.evaluate("window.originalForm===document.querySelector('#create-form')")
    assert page.input_value('#seats') == '2'
    assert page.input_value('#count') == '12'
    assert page.input_value('#every') == '3'
    page.locator('#create-form button[type="submit"]').click()
    page.get_by_role('heading', name='Bekleme Odası').wait_for()
    assert requests[-1]['settings'] == {'seats': 2, 'count': 12, 'every': 3}
    assert '1/2 oyuncu' in page.locator('#app').inner_text()
    assert '2 oyuncu · 12 senaryo' in page.locator('#app').inner_text()

    state['leave_ok'] = False
    page.locator('[data-click="home"]').click()
    page.wait_for_function("document.querySelector('#toast').textContent.includes('çıkılamadı')")
    assert page.get_by_role('heading', name='Bekleme Odası').is_visible()
    assert page.evaluate("localStorage.getItem('iyilik-hamlesi-online:TEST23')!==null")
    state['leave_ok'] = True
    page.locator('[data-click="home"]').click()
    page.locator('#create-form').wait_for()
    assert state['room'] is None
    assert page.evaluate("localStorage.getItem('iyilik-hamlesi-online:TEST23')===null")
    assert page.evaluate("localStorage.getItem('iyilik-hamlesi-last-room')===null")
    assert page.input_value('#seats') == '2'
    assert page.input_value('#count') == '12'
    assert page.input_value('#every') == '3'

    # All supported seat counts and non-default settings survive a full render.
    for seats, count, every in [(3, 15, 1), (5, 25, 3), (7, 42, 1), (8, 32, 2)]:
        page.select_option('#seats', str(seats))
        page.select_option('#count', str(count))
        page.select_option('#every', str(every))
        page.evaluate('render()')
        assert page.input_value('#seats') == str(seats)
        assert page.input_value('#count') == str(count)
        assert page.input_value('#every') == str(every)
    # Clicking the brand also means leaving, not abandoning a ghost membership.
    page.locator('#create-form button[type="submit"]').click()
    page.get_by_role('heading', name='Bekleme Odası').wait_for()
    page.locator('#brand').click()
    page.locator('#create-form').wait_for()
    assert state['room'] is None
    # Check scenario outcome styling on the real browser DOM, not a static string.
    for letter, reward, expected in [
        ('A', {'type': 'dp', 'amount': 2}, 'positive'),
        ('B', {'type': 'dp', 'amount': -2}, 'negative'),
        ('C', {'type': 'health', 'amount': 2}, 'resource')
    ]:
        page.evaluate("""([letter, reward]) => {
            current = {id:'p0',code:'TEST23',token:'test'};
            // The real server supplies phase; presentation must use that phase.
            room = {phase:'scenario-result',activeId:'p0',chosen:{letter},result:{type:'outcome',reward},
                players:[{id:'p0',resources:{time:3,money:3,knowledge:3,health:3}}],
                scenario:{id:'AS-04',title:'Mahalle Turnuvası',text:'Kart sonucu',
                    options:[{letter:'A',text:'İyilik',type:'dp',amount:2},
                             {letter:'B',text:'Kötülük',type:'dp',amount:-2},
                             {letter:'C',text:'Sağlık',type:'health',amount:2}]}};
            document.querySelector('#app').innerHTML=controls('scenario-result');
        }""", [letter, reward])
        assert page.locator('.result.result-' + expected).count() == 1
        assert page.locator('[data-click="continue"]').count() == 0
        assert 'Sıradaki tur' in page.locator('.result').inner_text()
    # Current player rulebook is accessible without crowding the game surface.
    page.evaluate("current=null;room=null;viewCode='';render();")
    page.locator('[data-click="rules"]').click()
    page.locator('#rules-dialog details').first.wait_for()
    assert page.locator('#rules-dialog details').count() == 10
    assert page.get_by_text('8. Üç ortak hedef', exact=False).count() >= 1
    assert page.get_by_text('Oyunun adı henüz belirlenmemiştir.').count() == 0
    assert page.get_by_text('İyilik Hamlesi', exact=False).count() >= 1
    page.locator('[data-click="close-rules"]').click()
    assert not page.locator('#rules-dialog').evaluate('(el) => el.open')
    assert page.locator('.brand-logo').get_attribute('src') == '/logo.png'
    assert page.evaluate("getComputedStyle(document.body).backgroundColor") == 'rgb(245, 242, 233)'
    # Signed-in players join a private code directly with their verified name.
    state['signedIn']=True
    page.goto(ORIGIN)
    page.locator('#room-code-input').fill('PRAV23')
    page.locator('#room-code-form button[type="submit"]').click()
    page.get_by_role('heading',name='Bekleme Odası').wait_for()
    assert requests[-1]['name']=='Kod Oyuncusu'
    assert page.locator('#join-name').count()==0
    page.locator('[data-click="home"]').click()
    page.locator('#room-code-form').wait_for()
    state['signedIn']=False
    # The code-entry form remains usable in a compact mobile layout.
    page.set_viewport_size({'width':390,'height':844})
    assert page.evaluate("""() => {
      const box=document.querySelector('#room-code-form').getBoundingClientRect();
      const button=document.querySelector('#room-code-form button').getBoundingClientRect();
      return box.left>=0 && box.right<=innerWidth+1 &&
             button.left>=0 && button.right<=innerWidth+1;
    }"""), 'Room code form must not overflow a phone screen'
    assert not errors, errors
    print('PASS: original UI palette, 10-section rules, compact lobby, color-coded results and existing multiplayer flows.')
    browser.close()
