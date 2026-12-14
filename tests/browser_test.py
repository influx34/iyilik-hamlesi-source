"""Browser interaction tests.
The managed test browser blocks URL navigation. The exact built HTML is loaded with
set_content; Web Storage is replaced only inside this test harness with a standard
key/value adapter. Storage failure is tested separately. No test shim ships in the app.
"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json, time, traceback, os
ROOT=Path(__file__).resolve().parents[1]; HTML=(ROOT/'index.html').read_text(); DATA=json.loads((ROOT/'src/data.json').read_text())
ARTIFACTS=ROOT/'tests'/'_artifacts'; ARTIFACTS.mkdir(parents=True,exist_ok=True)
KEY='iyilik-hamlesi:1:'+DATA['manifest']['sourceSHA256'][:12]
results=[]; errors=[]

def click(page,action,attrs=''):
 selector=f'[data-action="{action}"]{attrs}'
 inside=page.locator('dialog[open] '+selector)
 (inside if inside.count() else page.locator(selector)).first.click()
def create_page(browser,width=1440,height=1050,initial=None,storage=True):
 p=browser.new_page(viewport={'width':width,'height':height},device_scale_factor=1)
 p.set_default_timeout(4000)
 p.on('pageerror',lambda error:errors.append(str(error)))
 if storage:
  p.evaluate('''(initial)=>{const values=new Map(Object.entries(initial||{}));Object.defineProperty(window,'localStorage',{value:{getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(String(k),String(v)),removeItem:k=>values.delete(k),clear:()=>values.clear(),key:n=>[...values.keys()][n],get length(){return values.size}}});}''',initial or {})
 p.set_content(HTML,wait_until='domcontentloaded')
 return p

def saved(p):return p.evaluate('(key)=>JSON.parse(localStorage.getItem(key))',KEY)
def close_bidding(p):
 click(p,'close-request')
 while p.locator('[data-action="close-ack"]:not([disabled])').count():p.locator('[data-action="close-ack"]:not([disabled])').first.click()
def offer(p,id,values):
 click(p,'offer',f'[data-id="{id}"]')
 for key,n in values.items():p.locator('#bid-'+key).fill(str(n))
 p.locator('#bid-submit').click()
def lab(p,kind):
 click(p,'menu');click(p,'labs');click(p,'start-lab',f'[data-kind="{kind}"]')
def assert_no_horizontal_overflow(p):
 assert p.evaluate('document.documentElement.scrollWidth <= innerWidth'), p.evaluate('[document.documentElement.scrollWidth,innerWidth]')
def run(name,fn):
 if os.environ.get('TEST_FILTER') and os.environ['TEST_FILTER'].lower() not in name.lower():return
 try:fn();results.append({'test':name,'passed':True});print('PASS',name,flush=True)
 except Exception as e:results.append({'test':name,'passed':False,'error':str(e)});print('FAIL',name,str(e),flush=True);traceback.print_exc()
 finally:
  for page in list(browser.contexts):
   page.close()

with sync_playwright() as pw:
 chromium_path=os.environ.get('CHROMIUM_PATH')
 if not chromium_path and Path('/usr/bin/chromium').exists():
  chromium_path='/usr/bin/chromium'
 browser=pw.chromium.launch(**({'executable_path':chromium_path} if chromium_path else {}),headless=True,args=['--no-sandbox'])
 def setup_test():
  p=create_page(browser)
  assert p.locator('[data-action=player-count]').count()==7
  assert p.locator('[data-name-index]').count()==4
  p.locator('#name-0').fill('Ada');p.locator('#name-1').fill('ada');click(p,'start');assert 'farklı' in p.locator('#setup-error').inner_text()
  p.locator('#name-1').fill('Deniz');click(p,'player-count','[data-count="5"]');assert p.locator('#name-0').input_value()=='Ada'
  assert p.locator('#count-select').input_value()=='45'
  assert 'Son 5 senaryo' in p.locator('#setup-info').inner_text()
  click(p,'player-count','[data-count="2"]');p.locator('#frequency-select').select_option('1')
  assert 'İlk 12' in p.locator('#setup-info').inner_text()
  p.locator('#count-select').select_option('2');p.locator('#frequency-select').select_option('3');assert 'sürpriz açılmaz' in p.locator('#setup-info').inner_text()
  assert_no_horizontal_overflow(p);p.close()
 run('Setup: player range, preserved names, duplicate protection, equal deck and cadence warnings',setup_test)
 def catalog_test():
  p=create_page(browser);click(p,'catalog');assert p.locator('.catalog-tile').count()==60
  p.locator('#catalog-filter').select_option('special');assert p.locator('.catalog-tile').count()==4
  p.locator('#catalog-filter').select_option('normal');assert p.locator('.catalog-tile').count()==8
  p.locator('#catalog-filter').select_option('all');p.locator('#catalog-search').fill('Teravih');assert p.locator('.catalog-tile').count()==1
  click(p,'view-card');assert '+3' in p.locator('dialog').inner_text();assert 'Teravih Akşamı' in p.locator('dialog').inner_text()
  p.keyboard.press('Escape');assert not p.locator('dialog').is_visible();click(p,'rules');assert p.locator('.rule-section').count()==11
  p.locator('summary').filter(has_text='8. Üç ortak hedef').click()
  assert '+15 DP' in p.locator('dialog').inner_text()
  assert 'Oyunun adı henüz belirlenmemiştir' not in p.locator('dialog').inner_text()
  p.screenshot(path=str(ARTIFACTS/'07-rulebook.png'),full_page=True);p.close()
 run('Archive: all 60 source cards, filters, details; concise İyilik Hamlesi player rules',catalog_test)
 def ordinary_test():
  p=create_page(browser);click(p,'player-count','[data-count="2"]');p.locator('#count-select').select_option('4');p.locator('#name-0').fill('Deniz');p.locator('#name-1').fill('Ece');click(p,'start')
  s=saved(p);assert s['completed']==0 and all(x['dp']==0 for x in s['players'])
  click(p,'draw');assert p.locator('.option').count()==3
  p.screenshot(path=str(ARTIFACTS/'02-scenario-desktop.png'),full_page=True)
  click(p,'shuffle');p.wait_for_timeout(600)
  buttons=p.locator('[data-action=choose]');assert buttons.count()==3
  assert all('kapalı' in buttons.nth(i).get_attribute('aria-label') for i in range(3))
  for i in range(3):assert buttons.nth(i).inner_text()==''
  chance=saved(p);assert sorted(chance['chanceOrder'])==list('ABC')
  # Re-create the page with the stored bytes: same position must retain the same letter.
  initial={KEY:json.dumps(chance,ensure_ascii=False)};p.close();p=create_page(browser,initial=initial);click(p,'resume');assert saved(p)['chanceOrder']==chance['chanceOrder']
  click(p,'choose','[data-index="1"]');after=saved(p);assert after['chosen']['letter']==chance['chanceOrder'][1]
  assert after['completed']==1 and p.locator('[data-action=choose]:disabled').count()==3
  p.screenshot(path=str(ARTIFACTS/'03-scenario-result.png'),full_page=True)
  click(p,'continue');assert saved(p)['phase']=='ready';p.close()
 run('Normal play: source card, hidden chance choices, one-time scoring and state restoration',ordinary_test)
 def single_test():
  p=create_page(browser);lab(p,'single');offer(p,'p0',{'money':3});offer(p,'p1',{'money':2})
  p.screenshot(path=str(ARTIFACTS/'04-auction-desktop.png'),full_page=True)
  close_bidding(p);assert p.locator('[data-dp=p0]').inner_text()=='4DP';assert p.locator('[data-dp=p1]').inner_text()=='0DP'
  click(p,'ledger');assert 'Kaynak hareketleri' in p.locator('dialog').inner_text();p.close()
 run('Auction single winner: full bid paid, loser not charged, detailed ledger',single_test)
 def pair_test():
  p=create_page(browser);lab(p,'pair');offer(p,'p0',{'money':3});offer(p,'p1',{'money':3});close_bidding(p)
  assert p.locator('[data-action=consent-yes]').count()==2
  click(p,'consent-yes','[data-id=p0]');assert p.locator('[data-dp=p0]').inner_text()=='0DP'
  click(p,'consent-yes','[data-id=p1]');assert 'İttifak tamamlandı' in p.locator('#app').inner_text()
  assert p.locator('[data-dp=p0]').inner_text()=='4DP';assert p.locator('[data-dp=p1]').inner_text()=='4DP';p.close()
 run('Pair alliance: two separate consents, full individual payment and reward',pair_test)
 def refusal_test():
  p=create_page(browser);lab(p,'pair');offer(p,'p0',{'money':3});offer(p,'p1',{'money':3});close_bidding(p)
  click(p,'consent-no','[data-id=p0]');click(p,'consent-yes','[data-id=p1]');assert 'İttifak kurulmadı' in p.locator('#app').inner_text()
  click(p,'burn-confirm');click(p,'burn-tie');assert 'Sürpriz kartı yandı' in p.locator('#app').inner_text();assert p.locator('[data-dp=p0]').inner_text()=='0DP';p.close()
 run('Refusal and unresolved pair: explicit burn, no points or costs',refusal_test)
 def many_test():
  p=create_page(browser);lab(p,'many')
  for i in range(3):offer(p,f'p{i}',{'money':3})
  offer(p,'p3',{'money':2});close_bidding(p);assert p.locator('input[name=withdraw]').count()==3
  p.locator('input[name=withdraw][value=p2]').check();click(p,'withdraw')
  assert p.locator('[data-action=consent-yes]').count()==2
  click(p,'consent-yes','[data-id=p0]');click(p,'consent-yes','[data-id=p1]');assert p.locator('[data-dp=p2]').inner_text()=='0DP';p.close()
 run('Three-way tie: voluntary withdrawal, remaining pair invited, lower bid not selected',many_test)
 def many_burn_test():
  p=create_page(browser);lab(p,'many')
  for i in range(4):offer(p,f'p{i}',{'money':3})
  close_bidding(p);click(p,'burn-confirm');click(p,'burn-tie');assert 'Sürpriz kartı yandı' in p.locator('#app').inner_text()
  assert all(p.locator(f'[data-dp=p{i}]').inner_text()=='0DP' for i in range(4));p.close()
 run('Four-way tie: no voluntary withdrawal, card burns and resources remain',many_burn_test)
 def special_test():
  p=create_page(browser);lab(p,'special');click(p,'offer','[data-id=p0]');p.locator('#bid-knowledge').fill('1');assert p.locator('#bid-submit').is_disabled()
  p.locator('#bid-knowledge').fill('6');assert p.locator('#bid-submit').is_disabled()
  p.locator('#bid-knowledge').fill('2');p.locator('#bid-money').fill('2');p.locator('#bid-submit').click()
  offer(p,'p1',{'knowledge':3,'money':1});close_bidding(p)
  p.screenshot(path=str(ARTIFACTS/'05-special-alliance.png'),full_page=True)
  click(p,'consent-yes','[data-id=p0]');click(p,'consent-yes','[data-id=p1]');assert p.locator('[data-dp=p0]').inner_text()=='5DP';assert p.locator('[data-dp=p1]').inner_text()=='5DP';p.close()
 run('Special auction: two resource minima, numeric bounds, equal totals with different mixes',special_test)
 def empty_test():
  p=create_page(browser);lab(p,'empty');assert 'Sürpriz kartı yandı' in p.locator('#app').inner_text();assert p.locator('[data-action=offer]').count()==0;p.close()
 run('No eligible resources: automatic burn with no fees',empty_test)
 def export_import_test():
  p=create_page(browser);click(p,'start');click(p,'draw');click(p,'shuffle');p.wait_for_timeout(600);before=saved(p)
  click(p,'menu')
  with p.expect_download() as download:click(p,'backup')
  f=ARTIFACTS/'ui-save-test.json';download.value.save_as(str(f));payload=json.loads(f.read_text());assert payload['state']['chanceOrder']==before['chanceOrder']
  click(p,'close-modal');p.locator('#import-file').set_input_files(str(f));click(p,'confirm-import');assert saved(p)['chanceOrder']==before['chanceOrder']
  bad=ARTIFACTS/'bad-save-test.json';bad.write_text(json.dumps({'format':'iyilik-hamlesi-report'}));p.locator('#import-file').set_input_files(str(bad));p.wait_for_timeout(150);assert 'yüklenemedi' in p.locator('#toast').inner_text();p.close()
 run('JSON backup export/import preserves state; report or invalid file rejected',export_import_test)
 def lab_preserves_test():
  p=create_page(browser);click(p,'start');click(p,'draw');original=saved(p);lab(p,'pair');offer(p,'p0',{'money':3});assert saved(p)['phase']==original['phase'];assert saved(p)['players']==original['players'];click(p,'exit-lab');assert 'senaryo' in p.locator('#app').inner_text().lower();p.close()
 run('Laboratory is isolated from the normal save, points and deck',lab_preserves_test)
 def complete_game_test():
  p=create_page(browser);click(p,'player-count','[data-count="2"]');p.locator('#count-select').select_option('4');p.locator('#frequency-select').select_option('1');click(p,'start')
  for step in range(80):
   s=saved(p);phase=s['phase']
   if phase=='finished':break
   if phase=='ready':click(p,'draw')
   elif phase=='scenario':click(p,'shuffle');p.wait_for_timeout(590)
   elif phase=='chance':click(p,'choose','[data-index="0"]')
   elif phase in ['scenario-result','surprise-result']:click(p,'continue')
   elif phase=='surprise-ready':click(p,'open-surprise')
   elif phase=='auction':close_bidding(p)
  assert saved(p)['phase']=='finished';assert saved(p)['completed']==4;assert saved(p)['surpriseIndex']==2
  assert p.locator('.end-hero').count()==1;p.screenshot(path=str(ARTIFACTS/'08-final-screen.png'),full_page=True);p.close()
 run('Full game via UI: scheduled final surprise, final scores and completed history',complete_game_test)
 def mobile_test():
  p=create_page(browser,width=390,height=844);assert_no_horizontal_overflow(p);p.screenshot(path=str(ARTIFACTS/'09-mobile-setup.png'),full_page=True)
  click(p,'player-count','[data-count="8"]');click(p,'start');assert_no_horizontal_overflow(p);click(p,'draw');assert_no_horizontal_overflow(p)
  click(p,'shuffle');p.wait_for_timeout(600);p.screenshot(path=str(ARTIFACTS/'10-mobile-game.png'),full_page=True)
  lab(p,'special');assert_no_horizontal_overflow(p);offer(p,'p0',{'knowledge':2,'money':2});p.screenshot(path=str(ARTIFACTS/'11-mobile-auction.png'),full_page=True)
  click(p,'menu');click(p,'catalog');assert_no_horizontal_overflow(p);p.screenshot(path=str(ARTIFACTS/'12-mobile-catalog.png'),full_page=True);p.close()
 run('Mobile 390px: 8-player scoreboard, scenario, chance, auction and catalog fit',mobile_test)
 def blocked_storage_test():
  p=create_page(browser,storage=False);click(p,'start');click(p,'draw');assert p.locator('.option').count()==3;click(p,'menu');assert 'otomatik kayıt kullanılamıyor' in p.locator('dialog').inner_text().lower();p.close()
 run('Blocked Web Storage degrades gracefully; game remains playable with JSON backup',blocked_storage_test)
 browser.close()
summary={'browser':'Chromium / headless','loading':'Exact standalone HTML via set_content; URL navigation blocked by test environment','storage':'Test key/value adapter; native blocked-storage fallback tested separately','passed':sum(x['passed'] for x in results),'failed':sum(not x['passed'] for x in results),'pageErrors':errors,'tests':results}
(ARTIFACTS/'browser-tests.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2))
print(json.dumps({k:summary[k] for k in ['passed','failed','pageErrors']},ensure_ascii=False))
if summary['failed'] or errors:raise SystemExit(1)
