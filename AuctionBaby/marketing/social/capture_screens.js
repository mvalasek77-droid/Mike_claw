// Captures app screens (demo mode, sample profiles, Android view) for the social videos.
// Usage: node capture_screens.js <outDir>
const { chromium } = require("/opt/node22/lib/node_modules/playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.resolve(__dirname, "../../web"), PORT = 8097, OUT = process.argv[2];
fs.mkdirSync(OUT, { recursive: true });
const T = { ".html":"text/html",".js":"text/javascript",".css":"text/css",".png":"image/png",".svg":"image/svg+xml",".jpg":"image/jpeg",".webmanifest":"application/manifest+json" };
const srv = http.createServer((q, s) => {
  let p = decodeURIComponent(q.url.split("?")[0]); if (p.endsWith("/")) p += "index.html";
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
  let body = fs.readFileSync(f);
  if (p.endsWith("/config.js")) body = body.toString().replace(/_URL:\s*"https:[^"]*"/g, '_URL: ""'); // demo mode
  s.writeHead(200, { "Content-Type": T[path.extname(f)] || "application/octet-stream" }); s.end(body);
});
(async () => {
  await new Promise(r => srv.listen(PORT, r));
  const b = await chromium.launch();
  const U = h => `http://127.0.0.1:${PORT}/index.html?src=twa${h}`;
  const mk = async seed => {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: "block" });
    await ctx.addInitScript(s => { if (!localStorage.getItem("seeded")) { localStorage.setItem("seeded", "1"); localStorage.setItem("auctionbaby.web.v1", JSON.stringify(s)); } }, seed);
    return [ctx, await ctx.newPage()];
  };
  const base = { registered: true, tourDone: true, safetyAck: true, wallet: 750 };
  let [c, pg] = await mk({ ...base, role: "man", me: { name: "Alex", dob: "1990-05-05", city: "New York" } });
  await pg.goto(U("#/floor")); await pg.waitForTimeout(2000);
  await pg.screenshot({ path: path.join(OUT, "floor_full.png"), fullPage: true });
  const st = await pg.evaluate(() => JSON.parse(localStorage.getItem("auctionbaby.web.v1")));
  const serena = st.floor.find(l => !l.copycat && l.startingBid >= 150 && l.startingBid <= 400 && l.name !== "Sloane") || st.floor.find(l => !l.copycat);
  console.log("demo lot:", serena.name, serena.startingBid);
  const copy = st.floor.find(l => l.copycat);
  await pg.goto(U(`#/lot/${serena.id}`)); await pg.waitForTimeout(1500);
  await pg.screenshot({ path: path.join(OUT, "profile_full.png"), fullPage: true });
  await pg.locator("button:has-text('Bid')").last().click(); await pg.waitForTimeout(900);
  await pg.screenshot({ path: path.join(OUT, "bid_sheet.png") });
  await pg.locator("#bid-place").click(); await pg.waitForTimeout(1300);
  await pg.screenshot({ path: path.join(OUT, "bid_placed.png") });
  if (copy) {
    await pg.goto(U(`#/lot/${copy.id}`)); await pg.reload(); await pg.waitForTimeout(1500);
    await pg.screenshot({ path: path.join(OUT, "copycat_profile.png") });
    await pg.locator("button:has-text('Bid')").last().click(); await pg.waitForTimeout(800);
    await pg.locator("#bid-place").click(); await pg.waitForTimeout(1500);
    await pg.screenshot({ path: path.join(OUT, "copycat_busted.png") });
  }
  await c.close();
  [c, pg] = await mk({ ...base, role: "woman", me: { name: "Olivia", dob: "1996-04-12", city: "New York", bio: "Gallery nights and long dinners." } });
  await pg.goto(U("#/floor")); await pg.waitForTimeout(2000);
  await pg.screenshot({ path: path.join(OUT, "inbox.png") });
  const accept = pg.locator("button:has-text('Accept')").first();
  if (await accept.count()) { await accept.click(); await pg.waitForTimeout(1500); await pg.screenshot({ path: path.join(OUT, "accepted.png") }); }
  const st2 = await pg.evaluate(() => JSON.parse(localStorage.getItem("auctionbaby.web.v1")));
  const m = (st2.matches || [])[0];
  if (m) {
    await pg.goto(U(`#/chat/${m.id}`)); await pg.reload(); await pg.waitForTimeout(1200);
    await pg.fill("#ci", "Rooftop place on 5th — Friday at 8?"); await pg.click("#send"); await pg.waitForTimeout(3500);
    await pg.locator("#ci").evaluate(e => e.blur());
    await pg.screenshot({ path: path.join(OUT, "chat.png") });
  }
  await c.close(); await b.close(); srv.close();
  console.log(fs.readdirSync(OUT).join("\n"));
})().catch(e => { console.error(e); srv.close(); process.exit(1); });
