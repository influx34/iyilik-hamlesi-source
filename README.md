<p align="center">
  <img src="online/public/icon-512.png" width="112" alt="Three illustrated playing cards">
</p>

<h1 align="center">İyilik Hamlesi</h1>
<p align="center">A strategy card game for 2–8 players · Turkish · Browser</p>
<p align="center"><a href="https://github.com/influx34/iyilik-hamlesi-source/archive/refs/heads/main.zip"><strong>Download the game</strong></a> &nbsp; · &nbsp; <a href="docs/Iyilik_Hamlesi_Kural_Kitapcigi_v1_4.md">Rules in Turkish</a> &nbsp; · &nbsp; <a href="#development">Development</a> &nbsp; · &nbsp; <a href="https://buymeacoffee.com/influx34">☕ Buy me a coffee</a></p>

Do you spend your last time token to avoid a risky choice, or save it for an auction? In **İyilik Hamlesi**, each player manages four resources — time, money, knowledge and health — while competing to complete three shared goals.

## Play on one device

1. [Download the ZIP](https://github.com/influx34/iyilik-hamlesi-source/archive/refs/heads/main.zip) and extract it.
2. Open **`index.html`** in a modern browser. The standalone edition runs offline.
3. Set up a table for two to eight players and pass the device around as turns change.

The deck includes **48 scenarios and 12 surprise events**. In a scenario, weigh the options before drawing a chance card. Some cards let you spend resources to pass. Surprise auctions reward players who kept enough resources in reserve.

<p align="center"><img src="online/public/option-art/S05-main.webp" width="48%" alt="Two students working at their desks"> <img src="online/public/option-art/S06-main.webp" width="48%" alt="Three students discussing their work"></p>

## Inside the project

| Area | Where to start |
| --- | --- |
| Rules and card data | [Game engine](src/engine.js) · [Scenarios and goals](src/data.json) |
| Local play | [User interface](src/ui.js) · [Styles](src/style.css) · [Single-file build](build.py) |
| Multiplayer | [Game rooms](online/core.mjs) · [Worker](online/worker.mjs) · [Bots](online/bot.mjs) |
| Verification | [Engine tests](tests/engine.test.cjs) · [Multiplayer tests](online/tests) |

The browser and multiplayer versions share the game engine. Online rooms use WebSockets and Cloudflare Durable Objects to coordinate turns, bids and reconnects.

## Development

Use Python 3.10 or newer and Node.js 24 or newer. The standalone build uses the Python standard library.

```sh
python3 -X utf8 build.py
python3 -X utf8 scripts/sync_rules.py --check
node scripts/prepare_online_release.mjs --check
node --test tests/engine.test.cjs "online/tests/*.test.mjs"
python3 -X utf8 online/tests/account-schema.test.py
```

On Windows, use `py -3` or `python` in place of `python3`. The build writes the same game to `index.html` and `site/index.html`.

### Scope of this edition

This public source snapshot includes the playable offline version and multiplayer implementation. The online configuration contains placeholders. A live deployment requires your own infrastructure, service bindings, credentials and appropriate account notices. No player records, deployment history or production credentials are included.

[More projects by Influx](https://github.com/influx34)
