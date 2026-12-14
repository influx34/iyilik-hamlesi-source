"""Browser checks for host-only bot controls, errors, chat drafts and mobile layout.
HTTP is a controlled fixture; bots-smoke.mjs separately exercises real Worker storage/sockets.
"""
import copy
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
ORIGIN = 'http://127.0.0.1:8902'
TOKEN = 'h' * 64

def person(pid, name, host=False, bot=False):
    return {'id': pid, 'name': name, 'host': host, 'bot': bot, 'online': not bot,
            'dp': 0, 'afkMisses': 0, 'resources': dict(time=3, money=3, knowledge=3, health=3),
            'goals': dict(riskRemaining=5, saveRemaining=5, spendRemaining=12)}

def fixture(seats=4):
    return {'code': 'BOTS23', 'status': 'waiting', 'phase': 'waiting', 'hostId': 'p0',
            'settings': dict(seats=seats, count=seats*2, every=1),
            'players': [person('p0', 'Yönetici', True)], 'targets': [], 'completed': 0,
            'expBlockedByBots': False,
            'surpriseIndex': 0, 'serverNow': 1800000000000, 'deadlineAt': None,
            'chat': [{'id': 'msg1', 'playerId': 'p0', 'name': 'Yönetici', 'text': 'Merhaba'}]}

with sync_playwright() as p:
    executable = os.environ.get('CHROMIUM_PATH') if os.environ.get('IH_BROWSER','chromium')=='chromium' else None
    browser = getattr(p, os.environ.get('IH_BROWSER', 'chromium')).launch(**({'executable_path': executable} if executable else {}))
    context = browser.new_context(viewport={'width': 1100, 'height': 900})
    page = context.new_page()
    errors, calls = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    state = {'room': fixture(), 'fail': False}
    state['room']['players'] += [person('p1', 'Arkadaş Bir'), person('p2', 'Arkadaş İki')]
    names = ['Ahmet', 'Mehmet', 'Ömer', 'İbrahim', 'Selim', 'Kerem', 'Mert']

    def route(req):
        path = req.request.url.split(ORIGIN)[-1].split('?')[0]
        if path == '/api/account/me':
            req.fulfill(json={'authenticated': False})
        elif path == '/api/rooms':
            req.fulfill(json={'rooms': []})
        elif path == '/api/room/BOTS23':
            req.fulfill(json={'room': state['room']})
        elif path == '/api/room/BOTS23/bots':
            assert req.request.headers['authorization'] == 'Bearer ' + TOKEN
            body = req.request.post_data_json
            calls.append(body)
            if state['fail']:
                req.fulfill(status=503, json={'error': 'Bot eklenemedi: test bağlantı hatası'})
                return
            room = state['room']
            if body['action'] == 'add':
                assert len(room['players']) < room['settings']['seats']
                ids = {x['id'] for x in room['players']}
                pid = next('p'+str(i) for i in range(8) if 'p'+str(i) not in ids)
                name = next(n for n in names if n not in {x['name'] for x in room['players']})
                room['players'].append(person(pid, name, bot=True))
            else:
                assert any(x['id'] == body['playerId'] and x['bot'] for x in room['players'])
                room['players'] = [x for x in room['players'] if x['id'] != body['playerId']]
            room['expBlockedByBots'] = any(p['bot'] for p in room['players'])
            req.fulfill(json={'room': room})
        else:
            file = ROOT / 'online/public' / ('index.html' if path == '/' else path.lstrip('/'))
            req.fulfill(path=str(file)) if file.is_file() else req.fulfill(status=404, body='Not found')

    context.route(ORIGIN + '/**', route)
    page.add_init_script('''class FakeSocket {static OPEN=1;constructor(){this.readyState=1;}
      send(){} close(){this.readyState=3;}};window.WebSocket=FakeSocket;''')
    page.goto(ORIGIN)
    page.frame_locator('#entry-frame').locator('#continue-guest').click()
    page.locator('#entry-dialog').wait_for(state='hidden')
    page.wait_for_url(ORIGIN + '/')
    page.locator('#create-form').wait_for()

    def show(pid='p0'):
        page.evaluate('''([snapshot, id, token]) => {
          current={id,code:snapshot.code,token};setRoom(snapshot);
        }''', [copy.deepcopy(state['room']), pid, TOKEN])

    show()
    add = page.get_by_role('button', name='Bot ekle', exact=True)
    expect(add).to_be_visible()
    expect(page.locator('[data-click="remove-bot"]')).to_have_count(0)
    page.locator('#chat-text').fill('Gönderilmemiş mesaj')
    add.click()
    expect(page.locator('.bot-player')).to_have_count(1)
    expect(add).to_be_disabled()
    expect(page.locator('[data-click="start"]')).to_be_enabled()
    expect(page.locator('#chat-text')).to_have_value('Gönderilmemiş mesaj')
    expect(page.locator('#chat-messages')).to_contain_text('Merhaba')
    expect(page.locator('.bot-player')).to_contain_text('Bot · Hazır')
    expect(page.locator('.bot-exp-warning')).to_contain_text('EXP kazanımı olmayacaktır')
    expect(page.locator('#toast')).to_contain_text('EXP kazanımı olmayacaktır')
    assert 'yerine bot oynuyor' not in page.locator('#toast').inner_text()
    # Lobby cards use equal column widths and line up across both rows.
    side_by_side = page.evaluate("""() => {
      const c=document.querySelector('.chat-panel').getBoundingClientRect();
      const v=document.querySelector('.voice-panel').getBoundingClientRect();
      const p=document.querySelector('.lobby-players').getBoundingClientRect();
      const i=document.querySelector('.lobby-invite').getBoundingClientRect();
      return c.right<v.left && Math.abs(c.top-v.top)<3 &&
             Math.abs(c.width-v.width)<1 && Math.abs(c.width-p.width)<1 &&
             Math.abs(c.width-i.width)<1 && Math.abs(c.left-p.left)<1 && Math.abs(v.left-i.left)<1;
    }""")
    assert side_by_side, 'chat and voice panels should form side-by-side desktop columns'

    # Ordinary participants see the bot but cannot see or invoke host controls.
    show('p1')
    expect(page.locator('[data-click="add-bot"]')).to_have_count(0)
    expect(page.locator('[data-click="remove-bot"]')).to_have_count(0)
    expect(page.locator('.bot-player')).to_have_count(1)
    expect(page.locator('.bot-exp-warning')).to_be_visible()
    before = len(calls)
    page.evaluate("manageLobbyBot('add')")
    assert len(calls) == before
    show()
    page.set_viewport_size({'width': 390, 'height': 844})
    stacked = page.evaluate("""() => {
      const c=document.querySelector('.chat-panel').getBoundingClientRect();
      const v=document.querySelector('.voice-panel').getBoundingClientRect();
      return v.top>c.bottom && v.left>=0 && v.right<=390;
    }""")
    assert stacked, 'small screens must stack communication panels without overflow'
    remove = page.get_by_role('button', name='Ahmet botunu odadan çıkar', exact=True)
    expect(remove).to_be_visible()
    box = remove.bounding_box()
    assert box['width'] >= 40 and box['height'] >= 40
    assert box['x'] >= 0 and box['x'] + box['width'] <= 390
    remove.click()
    expect(page.locator('.bot-player')).to_have_count(0)
    expect(page.locator('.bot-exp-warning')).to_have_count(0)
    expect(add).to_be_enabled()
    expect(page.locator('[data-click="start"]')).to_be_disabled()

    state['fail'] = True
    add.click()
    expect(page.locator('#toast')).to_contain_text('test bağlantı hatası')
    expect(add).to_be_enabled()
    expect(page.locator('.bot-player')).to_have_count(0)
    state['fail'] = False
    before = len(calls)
    page.evaluate("Promise.all([manageLobbyBot('add'),manageLobbyBot('add')])")
    assert len(calls) == before + 1
    expect(page.locator('.bot-player')).to_have_count(1)

    state['room'] = fixture(8)
    show()
    for i in range(7):
        add.click()
        expect(page.locator('.bot-player')).to_have_count(i+1)
    expect(add).to_be_disabled()
    expect(page.locator('[data-click="remove-bot"]')).to_have_count(7)
    expect(page.locator('[data-click="start"]')).to_be_enabled()
    before_names = page.locator('.bot-player > strong').all_text_contents()
    page.evaluate("localStorage.setItem('iyilik-hamlesi-online:BOTS23',JSON.stringify(current))")
    page.goto(ORIGIN + '/?room=BOTS23')
    expect(page.locator('.bot-player')).to_have_count(7)
    assert page.locator('.bot-player > strong').all_text_contents() == before_names

    state['room'].update(status='playing', phase='ready', activeId='p0',
                         expBlockedByBots=True)
    show()
    expect(page.locator('.bot-exp-warning')).to_be_visible()
    # A later AFK takeover is a different case: it never cancels match EXP.
    state['room']['expBlockedByBots'] = False
    show()
    expect(page.locator('.bot-exp-warning')).to_have_count(0)
    state['room']['expBlockedByBots'] = True
    show()
    expect(page.locator('[data-click="add-bot"]')).to_have_count(0)
    expect(page.locator('[data-click="remove-bot"]')).to_have_count(0)
    # In-game communication is a disclosure; it must not consume table height.
    expect(page.locator('#chat-form')).not_to_be_visible()
    geometry = '(el)=>{const r=el.getBoundingClientRect();return [r.x+scrollX,r.y+scrollY,r.width,r.height]}'
    frame = page.locator('.gamearea').evaluate(geometry)
    page.locator('#game-comms summary').click()
    expect(page.locator('#chat-form')).to_be_visible()
    assert page.locator('.gamearea').evaluate(geometry) == frame
    state['room'].update(status='finished', phase='finished')
    show()
    expect(page.locator('[data-click="add-bot"]')).to_have_count(0)
    expect(page.locator('[data-click="remove-bot"]')).to_have_count(0)
    expect(page.locator('#chat-form')).to_be_visible()
    assert not errors, errors
    print('PASS: host-only add/remove, guest restrictions, four/eight-seat lobbies, chat draft preservation, double-click guard, errors, reload, 390px layout and game-phase locking.')
    browser.close()
