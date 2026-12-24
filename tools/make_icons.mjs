// Draws the app icons (the magnifying glass on the site's blue) into src/icon-*.b64. usage: NODE_PATH=$(npm root -g) node tools/make_icons.mjs
import { createRequire } from "node:module"; import { writeFileSync } from "node:fs"; const { chromium } = createRequire(import.meta.url)(process.env.NODE_PATH + "/playwright");
const b = await chromium.launch(), glass = `<circle cx="26" cy="26" r="18" fill="#cfe3f5" stroke="#f6c945" stroke-width="7"/><path d="M18 19a11 11 0 0 1 10-5" stroke="#fff" stroke-width="4" stroke-linecap="round" fill="none"/><path d="M39 39l15 15" stroke="#8a5a2b" stroke-width="9" stroke-linecap="round"/>`;
for (const n of [180, 192, 512]) {
  const p = await b.newPage({ viewport: { width: n, height: n } });
  await p.setContent(`<body style="margin:0"><svg width="${n}" height="${n}" viewBox="0 0 100 100"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#1f3a5a"/><stop offset="1" stop-color="#3d73a6"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/><g transform="translate(20 20) scale(.96)">${glass}</g></svg>`);
  writeFileSync(`src/icon-${n}.b64`, (await p.screenshot()).toString("base64")); await p.close();
}
await b.close();
