# ispy

The web page around four old I Spy games, played in the browser with [ScummVM](https://www.scummvm.org). **The games themselves are not in this repo** and can't be: they are copyrighted. They stay on Cloudflare, where they were first uploaded.

- `site/index.html` the home page: who's playing, pick a game, save a game to play without internet
- `site/scummvm.html` the game page: loading, picture size and zoom, touch, keyboard, saves
- `src/worker.js` the Cloudflare Worker: serves those pages, keeps saves in KV, and corrects a few game files on the way out
- `src/sw.txt` the service worker that makes it work offline
- `client/swa.js` turns I Spy Mystery's sound effects into something ScummVM can play

## What's corrected in the games

| Problem | Cause | Fix |
|---|---|---|
| Fantasy (and Spooky Mansion) froze when putting the ship back together, and again on the next round | ScummVM doesn't support `list.prop[i].x`, counts `list.prop.count` wrongly, and can't delete a finished round's save | Same-size edits to `BHP.cxt`, made by `tools/patch_director.py`, listed in `src/patches.js`, applied by the Worker |
| Mystery's sound effects were static | They are MP3s inside the game files; ScummVM played the MP3 bytes as sound | `client/swa.js` decodes them as each file arrives |
| Taps near the edge missed, or everything stopped responding | ScummVM ignores presses over 1/4 second and gets stuck when the phone cancels a touch | The page turns touches into mouse presses itself, and keeps the picture off the screen edges |

## Working on it

```
npm install
SITE_URL=https://<the live site> npm run live-manifest    # list of the files already on Cloudflare
ORIGIN=https://<the live site> npm run serve              # try it at http://127.0.0.1:8080; saves stay on this computer
npm run deploy                                            # needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID
```

`npm run deploy` publishes the pages and Worker without uploading the games again. `node tools/deploy.mjs --dry` uploads without going live; `--rollback <version id>` goes back.

**Deploying from an older copy of the project puts the old pages back** and undoes everything above.
