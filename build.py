from pathlib import Path
import hashlib, json
ROOT=Path(__file__).resolve().parent
style=(ROOT/'src/style.css').read_text()
engine=(ROOT/'src/engine.js').read_text()
logo='data:image/png;base64,'+__import__('base64').b64encode((ROOT/'assets/i_yilik_hamlesi_kart_logosu.png').read_bytes()).decode('ascii')
ui=(ROOT/'src/ui.js').read_text().replace('@@LOGO_DATA_URI@@',logo)
data=(ROOT/'src/data.json').read_text().replace('</','<\\/')
page='''<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#235f54"><meta name="description" content="İyilik Hamlesi: 2–8 kişi için aynı cihazdan oynanan davranış, kaynak yönetimi ve açık artırma kart oyunu.">
<meta name="referrer" content="no-referrer"><title>İyilik Hamlesi · Dijital Oyun Masası</title>
<style>STYLE</style></head><body>
<a href="#app" class="skip">Oyun alanına geç</a>
<header class="topbar"><div class="topbar-inner" id="topbar-content"></div></header>
<main id="app" class="container" tabindex="-1"></main>
<dialog id="dialog"></dialog><div id="announcer" class="sr-only" role="status" aria-live="polite"></div><div id="toast" class="toast hidden" role="alert"></div>
<input id="import-file" type="file" accept=".json,application/json" hidden>
<noscript><p style="padding:24px">Bu oyun JavaScript gerektirir. Tarayıcıda JavaScript'i etkinleştirin.</p></noscript>
<script id="game-data" type="application/json">DATA</script>
<script>ENGINE</script>
<script>UI</script>
</body></html>'''
page=page.replace('STYLE',style).replace('>DATA</script>','>'+data+'</script>').replace('>ENGINE</script>','>'+engine+'</script>').replace('>UI</script>','>'+ui+'</script>')
(ROOT/'site').mkdir(exist_ok=True)
# Ana klasördeki sürüm çevrimdışı indirme içindir.
# Netlify yalnızca site/ klasörünü yayımlar. İki çıktı aynı kaynaktan üretilir.
(ROOT/'index.html').write_text(page,encoding='utf-8',newline='\n')
(ROOT/'site/index.html').write_text(page,encoding='utf-8',newline='\n')
print('Built index.html and site/index.html:',len(page.encode()),'bytes each')
