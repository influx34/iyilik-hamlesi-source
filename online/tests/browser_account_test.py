"""Regression checks for dedicated test-account UI and single-use email links.
No live email, Cloudflare D1 or real account is used.
"""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
ORIGIN = 'http://127.0.0.1:8932'
VERIFY_TOKEN = 'a' * 64
RESET_TOKEN = 'b' * 64

with sync_playwright() as playwright:
    executable = os.environ.get('CHROMIUM_PATH') if os.environ.get('IH_BROWSER','chromium')=='chromium' else None
    browser = getattr(playwright, os.environ.get('IH_BROWSER', 'chromium')).launch(
        **({'executable_path': executable} if executable else {})
    )
    context = browser.new_context(viewport={'width': 390, 'height': 844})
    page = context.new_page()
    errors, requests = [], []
    state = {'authenticated': False, 'username': 'İyilik_123', 'avatar': 5,
             'historyGames': [], 'accountUnavailable': False}
    page.on('pageerror', lambda err: errors.append(str(err)))

    def route(req):
        request = req.request
        path = request.url.split(ORIGIN)[-1].split('?')[0].split('#')[0]
        if path == '/api/rooms' and request.method == 'GET':
            req.fulfill(json={'rooms': []})
        elif path.startswith('/api/account/'):
            operation = path.removeprefix('/api/account/')
            data = request.post_data_json if request.method != 'GET' else {}
            requests.append((operation, data))
            if operation == 'security-config':
                req.fulfill(json={'enabled': True, 'siteKey': 'local-test-key'})
            elif operation == 'me' and state['accountUnavailable']:
                req.fulfill(status=503, json={'error': 'Account service unavailable'})
            elif operation == 'me':
                if state['authenticated']:
                    req.fulfill(json={'authenticated': True, 'account': {
                        'username': state['username'],
                        'email': 'test@example.invalid', 'avatarId': state['avatar'],
                        'level': 1, 'title': None, 'totalExp': '0',
                        'missingForNextLevel': '10', 'played': 0, 'wins': 0
                    }})
                else:
                    req.fulfill(json={'authenticated': False})
            elif operation == 'register':
                assert request.headers.get('x-ih-turnstile') == 'local-test-proof-register'
                assert data['username'] == 'İyilik_123'
                assert data['avatarId'] == 5
                assert data['kvkkAcknowledged'] is True
                assert data['privacyAccepted'] is True
                assert len(data['password']) >= 8
                req.fulfill(status=202, json={
                    'ok': True, 'message': 'E-posta doğrulama bağlantısı gönderildi.'
                })
            elif operation == 'verify':
                assert data == {'token': VERIFY_TOKEN}
                req.fulfill(json={'ok': True, 'message': 'E-posta doğrulandı.'})
            elif operation == 'avatar':
                assert request.method == 'PATCH'
                assert 1 <= data['avatarId'] <= 8
                state['avatar'] = data['avatarId']
                req.fulfill(json={'ok': True, 'avatarId': state['avatar']})
            elif operation == 'history':
                req.fulfill(json={'games': state['historyGames']})
            elif operation == 'login':
                assert data['identifier'] == 'İyilik_123'
                state['authenticated'] = True
                req.fulfill(json={'ok': True, 'authenticated': True})
            elif operation == 'logout':
                state['authenticated'] = False
                req.fulfill(json={'ok': True})
            elif operation == 'password/reset-confirm':
                assert data['token'] == RESET_TOKEN
                assert data['password'] == 'YeniParola987'
                req.fulfill(json={'ok': True, 'message': 'Şifre değiştirildi.'})
            elif operation in ('resend', 'password/reset-request'):
                req.fulfill(json={'ok': True, 'message': 'E-posta gönderildi.'})
            else:
                req.fulfill(status=404, json={'error': 'unexpected test endpoint'})
        else:
            asset = ROOT / 'online/public' / (
                'index.html' if path == '/' else path.lstrip('/')
            )
            if asset.is_file():
                req.fulfill(path=str(asset))
            else:
                req.fulfill(status=404, body='Not found')

    context.route(ORIGIN + '/**', route)
    # Exercise real form integration without contacting a live challenge service.
    context.route('https://challenges.cloudflare.com/turnstile/**', lambda req:
        req.fulfill(content_type='application/javascript', body="""
          window.turnstile = {
            render: function(box, options) {
              box.textContent = 'Local test verification';
              setTimeout(function(){options.callback('local-test-proof-' + options.action);}, 0);
              return 'local-test-widget';
            },
            remove: function() {}
          };
        """))

    # First visit renders the actual homepage underneath a mandatory modal.
    guest_page=context.new_page()
    guest_page.goto(ORIGIN + '/?room=ABC234')
    expect(guest_page.locator('#entry-dialog')).to_be_visible()
    guest_form=guest_page.frame_locator('#entry-frame')
    expect(guest_form.locator('#continue-guest')).to_be_visible()
    expect(guest_page.locator('#entry-dialog-close')).to_have_count(0)
    guest_page.keyboard.press('Escape')
    expect(guest_page.locator('#entry-dialog')).to_be_visible()
    assert '?room=ABC234' in guest_page.url
    assert guest_page.locator('.landing-hero').count()==1
    guest_form.locator('#continue-guest').click()
    expect(guest_page.locator('#entry-dialog')).to_be_hidden()
    expect(guest_page.locator('#join-name')).to_be_visible()
    expect(guest_page.locator('#header-profile-link')).to_be_hidden()
    expect(guest_page.locator('#header-login-link')).to_be_visible()
    assert guest_page.evaluate("""() => {
        const bounds=document.querySelector('#header-login-link').getBoundingClientRect();
        return bounds.width>=120 && bounds.left>=0 && bounds.right<=innerWidth+1;
    }"""), 'Guest signup link must fit a 390px mobile viewport'
    # Changing one's mind opens the SAME modal without abandoning the invitation.
    guest_page.locator('#header-login-link').click()
    expect(guest_page.locator('#entry-dialog')).to_be_visible()
    expect(guest_form.locator('#register-section')).to_be_visible()
    expect(guest_form.locator('#show-login')).to_be_visible()
    assert '?room=ABC234' in guest_page.url
    # Reopening as a guest also requires an explicit choice; no X/Escape exit.
    expect(guest_page.locator('#entry-dialog-close')).to_have_count(0)
    guest_page.keyboard.press('Escape')
    expect(guest_page.locator('#entry-dialog')).to_be_visible()
    guest_page.mouse.click(1,1)  # modal backdrop, outside its content
    expect(guest_page.locator('#entry-dialog')).to_be_visible()
    guest_form.locator('#show-login').click()
    expect(guest_form.locator('#login-section')).to_be_visible()
    guest_form.locator('#show-register').click()
    expect(guest_form.locator('#register-section')).to_be_visible()
    guest_form.locator('#continue-guest').click()
    expect(guest_page.locator('#entry-dialog')).to_be_hidden()
    expect(guest_page.locator('#join-name')).to_be_visible()
    guest_page.close()

    # Public footer links must be readable without logging in or leaving private data exposed.
    legal_page=context.new_page()
    legal_page.goto(ORIGIN + '/legal.html?doc=kvkk')
    expect(legal_page.locator('#legal-public-title')).to_have_text('KVKK Aydınlatma Metni')
    expect(legal_page.locator('#legal-public-content')).to_contain_text('privacy@example.invalid')
    expect(legal_page.locator('#legal-public-content')).to_contain_text('yerel testler')
    legal_page.locator('a[data-public-legal="privacy"]').click()
    expect(legal_page.locator('#legal-public-title')).to_have_text('Gizlilik Politikası')
    expect(legal_page.locator('#legal-public-content')).to_contain_text('privacy@example.invalid')
    expect(legal_page.locator('#legal-public-content')).to_contain_text('yerel testler')
    legal_page.goto(ORIGIN + '/')
    legal_page.frame_locator('#entry-frame').locator('#continue-guest').click()
    expect(legal_page.locator('.footer-links a')).to_have_count(3)
    expect(legal_page.locator('.footer-links a[href="mailto:support@example.invalid"]')).to_be_visible()
    legal_page.locator('.footer-links a[href="/legal.html?doc=kvkk"]').click()
    expect(legal_page.locator('#legal-public-title')).to_have_text('KVKK Aydınlatma Metni')
    legal_page.close()

    # API outages allow deliberate guest choice, never implicit UI bypass.
    state['accountUnavailable'] = True
    outage_page = context.new_page()
    outage_page.goto(ORIGIN + '/')
    expect(outage_page.locator('#entry-dialog')).to_be_visible()
    outage_page.frame_locator('#entry-frame').locator('#continue-guest').click()
    expect(outage_page.locator('#entry-dialog')).to_be_hidden()
    expect(outage_page.locator('#create-form')).to_be_visible()
    expect(outage_page.locator('#header-login-link')).to_be_visible()
    outage_page.close()
    state['accountUnavailable'] = False

    # Legacy direct account bookmarks converge to the modal, too.
    page.goto(ORIGIN + '/account.html')
    page.wait_for_url(ORIGIN + '/')
    expect(page.locator('#entry-dialog')).to_be_visible()
    form=page.frame_locator('#entry-frame')
    # The approved original PNG portraits are lossless 512x512 files.
    assert page.evaluate("""async () => {
      const checks=await Promise.all(Array.from({length:8},(_,i)=>
        fetch('/avatars/'+(i+1)+'.png').then(async res => {
          if(!res.ok)return false;
          const buffer=await res.arrayBuffer();
          const view=new DataView(buffer);
          return view.getUint32(0)===0x89504e47 &&
                 view.getUint32(16)===512 && view.getUint32(20)===512;
        })
      ));
      return checks.every(Boolean);
    }""")
    form.locator('.account-register-avatar img').last.wait_for()
    page.frame(url=lambda u: '/account.html?' in u).wait_for_function("""() => [...document.querySelectorAll('.account-register-avatar img')]
      .every(img => img.complete && img.naturalWidth > 0)""")
    expect(page.locator('#entry-dialog-title')).to_have_text('Kayıt Ol / Giriş Yap')

    # Account recovery must be hidden until explicitly requested.
    expect(form.locator('#resend-section')).to_be_hidden()
    expect(form.locator('#reset-request-section')).to_be_hidden()
    expect(form.locator('#register-section')).to_be_visible()
    expect(form.locator('#login-section')).to_be_hidden()
    form.locator('#open-resend').click()
    expect(form.locator('#resend-section')).to_be_visible()
    expect(form.locator('#register-section')).to_be_hidden()
    expect(form.locator('#account-tabs')).to_be_hidden()
    form.locator('#back-from-resend').click()
    expect(form.locator('#resend-section')).to_be_hidden()
    expect(form.locator('#register-section')).to_be_visible()
    expect(form.locator('#account-tabs')).to_be_visible()

    form.locator('#show-login').click()
    expect(form.locator('#login-section')).to_be_visible()
    expect(form.locator('#reset-request-section')).to_be_hidden()
    form.locator('#open-reset').click()
    expect(form.locator('#reset-request-section')).to_be_visible()
    expect(form.locator('#login-section')).to_be_hidden()
    expect(form.locator('#account-tabs')).to_be_hidden()
    form.locator('#back-from-reset').click()
    expect(form.locator('#login-section')).to_be_visible()
    expect(form.locator('#reset-request-section')).to_be_hidden()
    form.locator('#show-register').click()
    expect(form.locator('#register-section')).to_be_visible()

    form.locator('#register-username').fill('İyilik_123')
    form.locator('#register-email').fill('test@example.invalid')
    form.locator('#register-password').fill('GüçlüParola123')
    form.locator('.account-register-avatar input[value="5"]').check()
    # Verify both legal texts are available without leaving registration.
    form.locator('a[data-legal="kvkk"]').first.click()
    expect(form.locator('#account-legal-dialog')).to_be_visible()
    expect(form.locator('#account-legal-title')).to_have_text('KVKK Aydınlatma Metni')
    page.keyboard.press('Escape')
    expect(form.locator('#account-legal-dialog')).to_be_hidden()
    form.locator('a[data-legal="privacy"]').first.click()
    expect(form.locator('#account-legal-title')).to_have_text('Gizlilik Politikası')
    form.locator('#account-legal-close').click()
    expect(form.locator('#account-legal-dialog')).to_be_hidden()
    form.locator('#register-kvkk').check()
    form.locator('#register-privacy').check()
    form.locator('#register-form button[type="submit"]').click()
    expect(form.locator('#account-message')).to_contain_text(
        'E-posta doğrulama bağlantısı gönderildi.'
    )
    assert not form.locator('#register-password').input_value()

    # The one-time token is never copied into URL queries, localStorage or logs.
    page.goto(ORIGIN + '/#account_verify=' + VERIFY_TOKEN)
    page.wait_for_url(ORIGIN + '/')
    expect(page.locator('#entry-dialog')).to_be_visible()
    expect(form.locator('#verification-section')).to_be_visible()
    assert VERIFY_TOKEN not in page.url
    form.locator('#verify-button').click()
    expect(form.locator('#account-message')).to_contain_text('E-posta doğrulandı.')
    assert ('verify', {'token': VERIFY_TOKEN}) in requests

    form.locator('#show-login').click()
    form.locator('#login-identifier').fill('İyilik_123')
    form.locator('#login-password').fill('GüçlüParola123')
    form.locator('#login-form button[type="submit"]').click()
    expect(page.locator('#entry-dialog')).to_be_hidden()
    expect(page.locator('#header-profile-link')).to_be_visible()
    expect(page.locator('#header-login-link')).to_be_hidden()
    expect(page.locator('.registered-player-name')).to_contain_text('İyilik_123')
    assert page.locator('#create-name').count() == 0
    assert not page.locator('#join-name').count()
    # Hesabım opens as a native modal overlay; the game tab stays in place.
    page.locator('#header-profile-link').click()
    expect(page.locator('#account-dialog')).to_be_visible()
    expect(page.locator('#account-dialog-title')).to_have_text('Hesabım')
    expect(page.locator('.account-profile-username')).to_have_text('İyilik_123')
    expect(page.locator('.account-portrait .avatar-art')).to_have_attribute('data-avatar','5')
    expect(page.locator('.account-portrait .avatar-art')).to_have_attribute('src','/avatars/5.png')
    expect(page.locator('.account-level-progress')).to_have_attribute('aria-valuenow','0')
    page.locator('#account-change-avatar').click()
    expect(page.locator('#account-avatar-panel')).to_be_visible()
    page.locator('[data-avatar-id="7"]').click()
    expect(page.locator('.account-portrait .avatar-art')).to_have_attribute('data-avatar','7')
    expect(page.locator('#account-dialog-notice')).to_contain_text('Avatarın değiştirildi.')
    assert ('avatar', {'avatarId': 7}) in requests
    page.locator('#account-show-history').click()
    expect(page.locator('#account-history-panel')).to_contain_text('Henüz kayıtlı bir oyunun bulunmuyor.')
    # Even if a response accidentally contains 12 matches, the modal shows 10.
    state['historyGames'] = [
        {'gameId': 'g'+str(i), 'date': 1800000000000 + i*60000,
         'rank': 1, 'netDp': i, 'earnedExp': str(i)}
        for i in range(12, 0, -1)
    ]
    page.locator('#account-show-history').click()
    page.locator('#account-show-history').click()
    expect(page.locator('.account-history-entry')).to_have_count(10)
    expect(page.locator('#account-history-panel')).to_contain_text('Son 10 oyunum')
    expect(page.locator('.account-history-entry').first).to_contain_text('12 DP')
    expect(page.locator('.account-history-entry').last).to_contain_text('3 DP')
    # The content must scroll inside its own clipping box. The portrait and
    # username may never paint over the fixed Hesabım header (Safari regression).
    scroll_state=page.evaluate("""() => {
      const outer=document.querySelector('#account-dialog');
      const header=document.querySelector('.account-dialog-top');
      const content=document.querySelector('#account-dialog-content');
      const hero=document.querySelector('.account-profile-head');
      const top=header.getBoundingClientRect().top;
      const headerHeight=header.getBoundingClientRect().height;
      const layout={
        outerOverflow:getComputedStyle(outer).overflow,
        contentOverflowY:getComputedStyle(content).overflowY,
        contentHeight:content.clientHeight,contentScrollHeight:content.scrollHeight,
        headerY:top,headerHeight
      };
      content.scrollTop=content.scrollHeight;
      layout.scrolled=content.scrollTop;
      layout.headerYAfter=header.getBoundingClientRect().top;
      layout.contentTop=content.getBoundingClientRect().top;
      layout.heroBottom=hero.getBoundingClientRect().bottom;
      return layout;
    }""")
    assert scroll_state['outerOverflow']=='hidden', scroll_state
    assert scroll_state['contentOverflowY']=='auto', scroll_state
    assert scroll_state['scrolled']>0, scroll_state
    assert abs(scroll_state['headerY']-scroll_state['headerYAfter'])<2, scroll_state
    assert scroll_state['contentTop']>=scroll_state['headerY']+scroll_state['headerHeight']-2,scroll_state
    page.locator('#account-dialog-close').click()
    expect(page.locator('#account-dialog')).to_be_hidden()
    expect(page.locator('#create-form')).to_be_visible()
    # The old bookmarked profile URL still has a suitable standalone fallback.
    page.goto(ORIGIN + '/account.html?view=profile')
    expect(page.locator('#account-profile')).to_be_visible()
    expect(page.locator('#account-page-title')).to_have_text('Hesabım')
    expect(page.locator('#account-back-to-game')).to_be_visible()
    expect(page.locator('#profile-details')).to_contain_text('İyilik_123')
    page.locator('#logout-button').click()
    expect(page.locator('#login-section')).to_be_visible()
    expect(page.locator('#account-back-to-game')).to_be_hidden()

    page.goto(ORIGIN + '/#account_reset=' + RESET_TOKEN)
    page.wait_for_url(ORIGIN + '/')
    expect(page.locator('#entry-dialog')).to_be_visible()
    expect(form.locator('#reset-confirm-section')).to_be_visible()
    form.locator('#reset-new-password').fill('YeniParola987')
    form.locator('#reset-confirm-form button[type="submit"]').click()
    expect(form.locator('#account-message')).to_contain_text('Şifre değiştirildi.')

    assert not errors, errors
    print('PASS: account forms, KVKK/privacy, register, one-time email fragment, '
          'verification, login, profile, logout, password reset, mobile.')
    browser.close()

