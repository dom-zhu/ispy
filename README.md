# ispy

The web page around seven old I Spy games (Treasure Hunt, Spooky Mansion, Fantasy, Mystery, School Days, Junior, Puppet Playhouse), played in the browser with [ScummVM](https://www.scummvm.org). **The games themselves are not in this repo** and can't be: they are copyrighted. They stay on Cloudflare, where they were first uploaded.

- `site/index.html` the home page: who's playing, pick a game, save a game to play without internet
- `site/scummvm.html` the game page: loading, picture size and zoom, touch, keyboard, saves
- `site/scummvm.ini` the engine's list of games
- `src/worker.js` the Cloudflare Worker: serves those pages, keeps saves in KV, and corrects a few game files on the way out
- `src/saves.txt` how saves are kept on the device and which copy wins; the Worker puts it into both pages
- `src/sw.txt` the service worker that makes it work offline
- `client/swa.js` repairs files in the browser as they arrive: Mystery's sound effects and scripts, and (`client/pictures.js`) pictures ScummVM can't draw. After changing either, run `node tools/make_sizes.mjs <folder with the original data/games>`

## What's corrected in the games

| Problem | Cause | Fix |
|---|---|---|
| Fantasy (and Spooky Mansion) froze when putting the ship back together, and again on the next round | ScummVM doesn't support `list.prop[i].x`, counts `list.prop.count` wrongly, and can't delete a finished round's save | Same-size edits to `BHP.cxt`, made by `tools/patch_director.py`, listed in `src/patches.js`, applied by the Worker |
| Mystery's sound effects were static | They are MP3s inside the game files; ScummVM played the MP3 bytes as sound | `client/swa.js` decodes them as each file arrives |
| Mystery: the back, help and hunt buttons did nothing on every picture | `call()` ignores property lists | `client/swa.js`, worked out with `tools/patch_widgets.py` |
| Spooky's memory game was empty and its matching game broke; Treasure hunt B stopped at the last clue | `propertyList.count` returns nothing | `BHP.cxt` edits, `tools/patch_count.py` |
| Treasure crashed in the museum display case and at the fort's binoculars | an engine check fails when a masked picture is completely out of view | `EDITS` in `site/scummvm.html` makes the engine skip the drawing |
| Fantasy, castle, 2nd set of puzzles: a key could be picked up but never put down | its stored centre point is wrong and ScummVM ignores the "centre it" flag | `EDITS` in `site/scummvm.html` |
| Spooky's and Mystery's magnifying glasses were solid and the enlarged picture covered the screen | ScummVM needs 1-bit masks and ignores transparency | `client/pictures.js` |
| Clicking a name on "Pick a Player" did nothing (Fantasy, Spooky, Mystery) | no `pointToLine()` | `tools/patch_list.py` |
| Quitting or finishing a game led to ScummVM's own menu, with a Remove Game button | this build always goes back there | The page notices, saves, and goes to its own home page |
| Taps near the edge missed, or everything stopped responding | ScummVM ignores presses over 1/4 second and gets stuck when the phone cancels a touch | The page turns touches into mouse presses itself, and keeps the picture off the screen edges |
| School Days, Junior and Puppet Playhouse couldn't be finished, or even started | They are older Director games that use more things ScummVM doesn't support: reading back saved games, the player list, dragging, clicks inside film loops, counting property lists, some sound names | `tools/lingo/*.lingo` (our replacements for the scripts that failed, each with the reason) and `tools/engine_patches.py` (small corrections to the engine). It writes both into `site/scummvm.html`; only the game being opened gets its own |

In those three, Print does nothing and School Days can't record. School Days saves "My I Spy" pictures under numbers instead of names.

## Saves

- Progress goes online while playing, when a game closes, and whenever the home page is opened. The home page says "All progress saved" or "Waiting for internet".
- The online copy wins, except for files changed on this device since it last synced (played offline).
- Before a new visit's first change (3 hours after the last one), before another device's changes, at least daily, and before going back, the Worker keeps a copy of what was there: `backup:<player>:<id>` in KV, listed in the player's own record. It keeps the newest 6 and the last one of each of the last 10 days played.
- "Go back to an earlier save" at the bottom of the home page brings one back, for all games or one. That can be undone the same way.
- `GET /api/backups/<player>`, `POST /api/restore/<player>` with `{"id": "...", "game": "ispyfantasy"}` (`game` is optional).

## Tests

- `npm test`: the save and restore code, and `test/unchanged.mjs`: a fingerprint of everything that makes Treasure, Spooky, Fantasy and Mystery work (engine corrections, game files, settings). It fails if a change meant for something else touches them. After a change you did mean to make, run `node test/unchanged.mjs --update`.
- `SITE_URL=<address> npm run test:games` plays each of the seven games in a real browser (`-- ispyfantasy` for just one; `JOBS=3 SPEED=3` is quicker): sign in, walk to a picture, solve its whole riddle, check it's saved online, press STOP, open it again in a fresh browser. It also listens for silence and static, and looks for script errors. It never touches real saves, so it can be pointed at the live site. Run it before a change and again after.

## Working on it

```
npm install
SITE_URL=https://<the live site> npm run live-manifest    # list of the files already on Cloudflare
ORIGIN=https://<the live site> npm run serve              # try it at http://127.0.0.1:8080; saves stay on this computer
npm run deploy                                            # needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID
```

New or changed game files: `node tools/upload.mjs <folder with data/ and thumbs/>` sends only what isn't there yet (`--check` lists it), then deploy.

`npm run deploy` publishes the pages and Worker without uploading the games again. `node tools/deploy.mjs --dry` uploads without going live; `--rollback <version id>` goes back.

**Deploying from an older copy of the project puts the old pages back** and undoes everything above.
