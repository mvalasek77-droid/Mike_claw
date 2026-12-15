// Renders the Auction Baby social kit from content.json:
//   videos/   1080×1920 MP4 (Reels + TikTok) and a cover JPG for each
//   carousels/ 1080×1350 PNG slides (Instagram)
// Usage: node render.js <screensDir> <outDir> [onlyId]
const { chromium } = require("/opt/node22/lib/node_modules/playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const { spawn } = require("child_process");
const [SCREENS, OUT, ONLY] = process.argv.slice(2);
const CONTENT = JSON.parse(fs.readFileSync(path.join(__dirname, "content.json"), "utf8"));
const ICON = path.resolve(__dirname, "../../web/icons/icon-512.png");
const FPS = 30, PORT = 8099;

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<style>
@font-face{font-family:"Playfair Display";font-weight:800;src:url(/f/playfair-800.woff2) format("woff2")}
@font-face{font-family:"Playfair Display";font-weight:900;src:url(/f/playfair-900.woff2) format("woff2")}
:root{--bg:#0d0b08;--ink:#f4efe6;--soft:#c9c0b0;--faint:#8b8478;--gold:#e6b800;--gold2:#f5d67b;--rose:#e0607a;--line:rgba(255,255,255,.1)}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:var(--W);height:var(--H);overflow:hidden;background:var(--bg);color:var(--ink);font-family:Inter,sans-serif;-webkit-font-smoothing:antialiased}
#bg{position:absolute;inset:0;background:radial-gradient(900px 620px at 50% -8%,#2a2010 0%,var(--bg) 60%)}
#glow{position:absolute;width:520px;height:520px;border-radius:50%;background:radial-gradient(circle,rgba(230,184,0,.16),rgba(230,184,0,0) 70%);filter:blur(8px)}
#brand{position:absolute;top:var(--top);left:0;right:0;display:flex;align-items:center;justify-content:center;gap:10px;font:800 13px/1 Inter;letter-spacing:.24em;color:var(--gold)}
#brand img{width:26px;height:26px;border-radius:7px}
.scene{position:absolute;inset:0;display:none}
.center{position:absolute;left:44px;right:44px;top:var(--ctop);bottom:var(--cbot);display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center}
.kicker{font:800 14px/1 Inter;letter-spacing:.22em;text-transform:uppercase;color:var(--gold);margin-bottom:22px}
.line{font:800 var(--fs)/1.1 "Playfair Display",serif;letter-spacing:-.01em}
.g{background:linear-gradient(135deg,#f5d67b,#d4a00a);-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{font:500 21px/1.4 Inter;color:var(--soft);margin-top:22px;max-width:420px}
.price{display:flex;align-items:baseline;gap:16px;width:100%;max-width:430px;padding:16px 0;border-bottom:1px solid var(--line)}
.price b{font:800 52px/1 "Playfair Display",serif;min-width:150px;text-align:left}
.price span{font:600 21px/1.3 Inter;color:var(--soft);text-align:left}
.ltitle{font:800 30px/1.2 "Playfair Display",serif;margin-bottom:22px}
.item{width:100%;max-width:440px;text-align:left;font:600 22px/1.35 Inter;padding:17px 20px;margin:7px 0;border-radius:18px;background:rgba(255,255,255,.05);border:1px solid var(--line)}
.cap{position:absolute;left:36px;right:36px;top:var(--captop);text-align:center;font:800 27px/1.2 "Playfair Display",serif}
.chiplbl{display:inline-block;margin-top:10px;font:700 11px/1 Inter;letter-spacing:.14em;text-transform:uppercase;color:var(--faint)}
.phone{position:absolute;left:50%;top:var(--ptop);width:var(--pw);height:calc(var(--pw) * 2.164);transform:translateX(-50%);border-radius:38px;padding:9px;background:#1b1610;border:1px solid rgba(245,214,123,.35);box-shadow:0 30px 80px rgba(0,0,0,.65)}
.screen{position:relative;width:100%;height:100%;border-radius:30px;overflow:hidden;background:#000}
.screen img{position:absolute;left:0;top:0;width:100%}
.tap{position:absolute;width:56px;height:56px;margin:-28px 0 0 -28px;border-radius:50%;border:3px solid rgba(255,255,255,.9);background:rgba(255,255,255,.25);opacity:0}
.endwrap .icon{width:132px;height:132px;border-radius:30px;box-shadow:0 18px 50px rgba(230,184,0,.25)}
.endwrap .name{font:900 56px/1 "Playfair Display",serif;margin-top:26px}
.endwrap .tag{font:600 22px/1.3 Inter;color:var(--soft);margin-top:12px}
.pill{margin-top:30px;padding:16px 26px;border-radius:999px;background:linear-gradient(135deg,#f5d67b,#b8860b);color:#1a1407;font:800 21px/1 Inter}
.small{margin-top:16px;font:600 16px/1.3 Inter;color:var(--faint)}
.sold .word{font:900 64px/1.15 "Playfair Display",serif;position:absolute;left:0;right:0;text-align:center}
.gavel{font-size:96px;position:absolute;left:0;right:0;text-align:center}
</style></head><body><div id="bg"></div><div id="glow"></div>
<div id="brand"><img src="/icon.png">AUCTION BABY</div><div id="stage"></div>
<script>
const esc=s=>String(s).replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]));
const fmt=s=>esc(s).replace(/\\*([^*]+)\\*/g,'<span class="g">$1</span>');
const clamp=x=>Math.max(0,Math.min(1,x)), ease=x=>1-Math.pow(1-clamp(x),3);
let SC=[], TOTAL=0;
function build(scenes, still){
  const st=document.getElementById("stage"); st.innerHTML=""; SC=[]; let t=0;
  for(const s of scenes){
    const el=document.createElement("div"); el.className="scene"+(s.type==="sold"?" sold":""); let h="", d=0.15;
    const A=(html,delay)=>'<div data-d="'+delay+'">'+html+'</div>';
    if(s.type==="text"){ const stg=s.stagger||0.22;
      h='<div class="center">'+(s.kicker?A('<div class="kicker">'+esc(s.kicker)+'</div>',0):"")+
        s.lines.map((l,i)=>A('<div class="line">'+fmt(l)+'</div>',d+i*stg)).join("")+
        (s.sub?A('<div class="sub">'+fmt(s.sub)+'</div>',d+s.lines.length*stg+0.1):"")+'</div>';
    } else if(s.type==="prices"){ const stg=(s.dur-1.2)/s.items.length;
      h='<div class="center">'+s.items.map((p,i)=>A('<div class="price"><b class="g">'+esc(p[0])+'</b><span>'+esc(p[1])+'</span></div>',d+i*stg)).join("")+'</div>';
    } else if(s.type==="list"){ const stg=Math.min(0.7,(s.dur-1.4)/s.items.length);
      h='<div class="center">'+(s.title?A('<div class="ltitle">'+fmt(s.title)+'</div>',0):"")+s.items.map((it,i)=>A('<div class="item">'+esc(it)+'</div>',d+0.25+i*stg)).join("")+'</div>';
    } else if(s.type==="phone"){
      h=A('<div class="cap">'+fmt(s.caption||"")+'<br><span class="chiplbl">App preview · sample profiles</span></div>',0)+
        '<div class="phone" data-d="0.1"><div class="screen"><img src="/s/'+s.img+'"><div class="tap"></div></div></div>';
    } else if(s.type==="sold"){
      h='<div class="gavel" style="top:var(--gtop)">🔨</div>'+
        '<div class="word" data-d="0.1" style="top:calc(var(--gtop) + 170px)">Going once…</div>'+
        '<div class="word" data-d="1.2" style="top:calc(var(--gtop) + 250px)">Going twice…</div>'+
        '<div class="word g" data-d="2.3" data-pop="1" style="top:calc(var(--gtop) + 350px);font-size:104px">SOLD!</div>';
    } else if(s.type==="end"){
      h='<div class="center endwrap">'+A('<img class="icon" src="/icon.png">',0)+A('<div class="name">Auction Baby</div>',0.2)+
        A('<div class="tag">Bid what a date is worth.</div>',0.35)+A('<div class="pill">Free on Google Play</div>',0.55)+A('<div class="small">Link in bio · iPhone? Use it on the web · 18+</div>',0.7)+'</div>';
    }
    el.innerHTML=h; st.appendChild(el);
    SC.push({s,el,start:t,dur:s.dur||3,img:el.querySelector(".screen img"),tap:el.querySelector(".tap")}); t+=s.dur||3;
  }
  TOTAL=t;
}
function renderAt(t, still){
  const g=document.getElementById("glow"); g.style.left=(40+Math.sin(t*0.5)*80)+"px"; g.style.top=(120+Math.cos(t*0.4)*90)+"px";
  for(const c of SC){
    const on=still?true:(t>=c.start&&t<c.start+c.dur); c.el.style.display=on?"block":"none"; if(!on) continue;
    const L=still?99:t-c.start, out=still?1:clamp((c.dur-L)/0.22);
    c.el.style.opacity=out;
    c.el.querySelectorAll("[data-d]").forEach(e=>{ const p=ease((L-+e.dataset.d)/0.5);
      if(e.dataset.pop){ const q=clamp((L-+e.dataset.d)/0.35); e.style.opacity=q; e.style.transform="scale("+(q<1?1.6-0.6*ease(q):1)+")"; }
      else { e.style.opacity=p; e.style.transform=e.classList.contains("phone")?"translateX(-50%) translateY("+(1-p)*40+"px)":"translateY("+(1-p)*26+"px)"; } });
    if(c.s.type==="sold"){ const gv=c.el.querySelector(".gavel"); const hits=[0.1,1.2,2.3]; let r=-35;
      for(const h of hits){ const k=L-h; if(k>=0&&k<0.5) r=-35+Math.sin(clamp(k/0.25)*Math.PI)*55; } gv.style.transform="rotate("+r+"deg)"; }
    if(c.img){ const sc=c.img.parentElement.clientWidth/780; const [a,b]=c.s.scroll||[0,0];
      const y=a+(b-a)*(still?0:ease((L-0.4)/Math.max(0.5,c.dur-1.0))); c.img.style.transform="translateY("+(-y*sc)+"px)";
      if(c.s.tap&&c.tap){ const [x,yy,at]=c.s.tap; const k=L-at; c.tap.style.left=(x*sc)+"px"; c.tap.style.top=(yy*sc)+"px";
        c.tap.style.opacity=k>=0&&k<0.6?(1-k/0.6):0; c.tap.style.transform="scale("+(0.6+clamp(k/0.6)*0.8)+")"; } }
  }
}
</script></body></html>`;

const srv = http.createServer((q, s) => {
  const u = decodeURIComponent(q.url.split("?")[0]);
  if (u === "/" ) { s.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }); return s.end(PAGE); }
  if (u === "/icon.png") { s.writeHead(200, { "Content-Type": "image/png" }); return s.end(fs.readFileSync(ICON)); }
  if (u.startsWith("/f/")) { s.writeHead(200, { "Content-Type": "font/woff2" }); return s.end(fs.readFileSync(path.join(__dirname, "fonts", path.basename(u)))); }
  if (u.startsWith("/s/")) { const f = path.join(SCREENS, path.basename(u)); if (fs.existsSync(f)) { s.writeHead(200, { "Content-Type": "image/png" }); return s.end(fs.readFileSync(f)); } }
  s.writeHead(404); s.end();
});

const VARS = {
  video: { W: 540, H: 960, top: "64px", ctop: "130px", cbot: "250px", fs: "50px", captop: "112px", ptop: "205px", pw: "300px", gtop: "190px" },
  carousel: { W: 540, H: 675, top: "40px", ctop: "80px", cbot: "70px", fs: "46px", captop: "78px", ptop: "150px", pw: "232px", gtop: "80px" },
};
async function setup(page, kind) {
  const v = VARS[kind];
  await page.setViewportSize({ width: v.W, height: v.H });
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.evaluate(v => { for (const [k, x] of Object.entries(v)) document.documentElement.style.setProperty("--" + k, typeof x === "number" ? x + "px" : x); }, v);
  await page.evaluate(() => Promise.all([document.fonts.load('800 40px "Playfair Display"'), document.fonts.load('900 40px "Playfair Display"')]));
}
const waitImgs = page => page.evaluate(() => Promise.all([...document.images].map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r; }))));

(async () => {
  await new Promise(r => srv.listen(PORT, r));
  const b = await chromium.launch({ proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "127.0.0.1" } : undefined });
  const ctx = await b.newContext({ deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on("pageerror", e => console.error("pageerror", e.message));
  fs.mkdirSync(path.join(OUT, "videos"), { recursive: true }); fs.mkdirSync(path.join(OUT, "carousels"), { recursive: true });

  await setup(page, "video");
  const ok = await page.evaluate(() => document.fonts.check('800 40px "Playfair Display"'));
  if (!ok) throw new Error("Playfair Display didn't load");
  for (const v of CONTENT.videos) {
    if (ONLY && ONLY !== v.id) continue;
    await page.evaluate(sc => build(sc), v.scenes); await waitImgs(page);
    const total = await page.evaluate(() => TOTAL), n = Math.round(total * FPS);
    const file = path.join(OUT, "videos", `${v.id}-${v.slug}.mp4`);
    const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-i", "-",
      "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
      "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-r", String(FPS),
      "-c:a", "aac", "-b:a", "96k", "-shortest", "-movflags", "+faststart", file], { stdio: ["pipe", "inherit", "inherit"] });
    const done = new Promise((res, rej) => ff.on("close", c => c ? rej(new Error("ffmpeg " + c)) : res()));
    for (let i = 0; i < n; i++) {
      await page.evaluate(t => renderAt(t), i / FPS);
      const buf = await page.screenshot({ type: "jpeg", quality: 92 });
      if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once("drain", r));
      if (i === Math.round((v.cover ?? v.scenes[0].dur - 0.25) * FPS)) fs.writeFileSync(path.join(OUT, "videos", `${v.id}-${v.slug}-cover.jpg`), buf);
    }
    ff.stdin.end(); await done;
    console.log(`video ${v.id} ${total.toFixed(1)}s`);
  }

  await setup(page, "carousel");
  for (const c of CONTENT.carousels) {
    if (ONLY && ONLY !== c.id) continue;
    const dir = path.join(OUT, "carousels", `${c.id}-${c.slug}`); fs.mkdirSync(dir, { recursive: true });
    for (let k = 0; k < c.slides.length; k++) {
      await page.evaluate(sc => build(sc, true), [c.slides[k]]); await waitImgs(page);
      await page.evaluate(() => renderAt(0, true));
      await page.screenshot({ path: path.join(dir, `${k + 1}.png`) });
    }
    console.log(`carousel ${c.id} ${c.slides.length} slides`);
  }
  await b.close(); srv.close();
})().catch(e => { console.error(e); srv.close(); process.exit(1); });
