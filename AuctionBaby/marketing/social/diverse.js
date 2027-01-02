// Renders the "diverse" TikTok set: every video has its own look, layout, motion, pacing and soundtrack.
// Nothing is shared between them on purpose (no common background, logo bar or end card). See GROWTH_LOG.md.
// Usage: node diverse.js <outDir> [onlyId]     (needs python3 + numpy for diverse_audio.py)
const { chromium } = require("/opt/node22/lib/node_modules/playwright");
const fs = require("fs"), path = require("path");
const { spawn, execFileSync } = require("child_process");
const [OUT, ONLY] = process.argv.slice(2);
const FPS = 30;

function pageCode() {
  const cl = x => Math.max(0, Math.min(1, x)), k = (t, a, b) => cl((t - a) / (b - a)), eo = x => 1 - Math.pow(1 - x, 3);
  const back = x => { const c = 1.7; return x <= 0 ? 0 : x >= 1 ? 1 : 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
  const box = (x, y, w, css, html) => `<div style="position:absolute;left:${x}px;top:${y}px;width:${w}px;${css}">${html}</div>`;
  const V = {};

  // D01: light chat thread skit
  V.D01 = t => {
    const A = [[0.7, "Mon", "hey"], [1.6, "Wed", "hey"], [2.5, "Fri 11:48 PM", "wyd"], [3.4, "Fri 11:49 PM", "u up?"]];
    const two = t >= 5.2, L = t - 5.2, bub = (s, bg, fg) => `<div style="display:inline-block;max-width:350px;background:${bg};color:${fg};padding:15px 20px;border-radius:24px 24px 24px 6px;font:500 25px/1.35 Inter">${s}</div>`;
    let h = `<div style="position:absolute;inset:0;background:${two ? "#eafaf1" : "#f4f1fb"}"></div>`;
    h += box(0, 0, 540, "height:236px;background:#fff;box-shadow:0 1px 0 #ddd", "");
    h += box(30, 74, 440, "font:800 31px/1.2 Inter;color:#1d1a2b", two ? "Then there's this guy" : "Every dating app, in 4 texts");
    h += box(30, 160, 440, "font:600 21px/44px Inter;color:#666", `<span style="float:left;width:44px;height:44px;border-radius:50%;background:${two ? "#1f9d61" : "#a9a3bd"};margin-right:14px"></span>${two ? "Guy with a plan" : "Guy from the app"}`);
    if (!two) { let y = 262; for (const [at, d, m] of A) { const p = back(k(t, at, at + .3)); if (p > 0) h += box(30, y, 420, `opacity:${cl(p)};transform:scale(${.7 + .3 * p});transform-origin:0 100%`, `<div style="font:500 15px Inter;color:#99a;margin:0 0 6px 6px">${d}</div>` + bub(m, "#fff", "#222")); y += 112; } }
    else {
      const M = [[1.0, "Saturday, 7 pm.", 270], [2.0, "Oysters at Pike Place, then the ferry at sunset.", 350], [3.4, "I've got $150 set aside for it. You in?", 462]];
      if (L < 1) h += box(30, 275, 200, "", bub([0, 1, 2].map(i => `<span style="opacity:${.3 + .7 * Math.abs(Math.sin(L * 6 + i))}">●</span>`).join(" "), "#fff", "#999"));
      for (const [at, m, y] of M) { const p = back(k(L, at, at + .3)); if (p > 0) h += box(30, y, 420, `opacity:${cl(p)};transform:scale(${.7 + .3 * p});transform-origin:0 100%`, bub(m, "#1f9d61", "#fff")); }
      const q = eo(k(L, 4.8, 5.2)); h += box(30, 590, 440, `opacity:${q};font:800 32px/1.25 Inter;color:#12432c`, "Which one gets a reply?<div style='font:500 19px/1.4 Inter;margin-top:10px;color:#3d6b54'>On Auction Baby, he opens with the plan.</div>");
    }
    return h + box(400, 30, 110, "text-align:right;font:600 14px Inter;color:#aaa", "skit");
  };

  // D02: yellow legal pad, typed out
  V.D02 = t => {
    let h = `<div style="position:absolute;inset:0;background:#fdf3a7 repeating-linear-gradient(#0000 0 58px,#9cc4e4 58px 60px);background-position:0 24px"></div><div style="position:absolute;left:58px;top:0;bottom:0;width:2px;background:#e88"></div>`;
    const typ = (s, at, cps) => s.slice(0, Math.floor(Math.max(0, t - at) * cps));
    const f = "font:700 30px/60px 'Courier 10 Pitch','Liberation Mono';color:#26303d;white-space:pre";
    h += box(74, 84, 440, f, typ("Should be illegal\non dating apps:", 0, 34));
    const R = [[1.5, "1. “hey”"], [2.6, "2. six fish photos"], [3.9, "3. “just ask me”"], [5.2, "4. 3 weeks of texting,"], [6.0, "   0 dates"]];
    R.forEach(([at, s], i) => { h += box(74, 264 + i * 60, 440, f, typ(s, at, 26)); });
    const c = k(t, 7.6, 8.0); if (c > 0) h += box(84, 590, 400, `transform:rotate(-5deg) scale(${1.5 - .5 * eo(c)});opacity:${c};font:900 38px/1.15 Inter;color:#c22;border:5px solid #c22;border-radius:10px;padding:14px 18px;text-align:center`, "WHAT'S YOUR #5?");
    const e = k(t, 9.2, 9.6); return h + box(74, 744, 420, `opacity:${e};font:700 20px/30px 'Liberation Mono';color:#444`, "Auction Baby: he has to\nbring a date plan.".replace("\n", "<br>"));
  };

  // D03: flat colour kinetic type, hard cuts
  V.D03 = t => {
    const C = [[0, "STOP", "#ff3d7f", "#fff", 150], [.55, "SWIPING", "#ff3d7f", "#fff", 100], [1.1, "👋 hey", "#ffe14d", "#111", 120], [1.5, "👋 hey", "#4dd9ff", "#111", 120], [1.9, "👋 hey", "#b8ff4d", "#111", 120], [2.3, "👋 hey", "#ff9b4d", "#111", 120], [2.75, "ugh.", "#111", "#fff", 170], [3.8, "What if<br>HE had<br>to plan<br>it?", "#fff", "#ff3d7f", 104], [5.4, "The<br>place.", "#3d3dff", "#fff", 140], [6.1, "The<br>night.", "#ff3d7f", "#fff", 140], [6.8, "The<br>budget.", "#ffe14d", "#111", 122], [7.6, "And you<br>just<br>pick.", "#fff", "#111", 120], [9.2, "Auction<br>Baby", "#3d3dff", "#ffe14d", 118]];
    let c = C[0]; for (const x of C) if (t >= x[0]) c = x; const p = eo(k(t, c[0], c[0] + .16));
    return `<div style="position:absolute;inset:0;background:${c[2]}"></div>` + box(20, 0, 500, `height:860px;display:flex;align-items:center;justify-content:center;text-align:center;font:900 ${c[4]}px/.98 'Inter Display';letter-spacing:-.04em;color:${c[3]};transform:scale(${1.25 - .25 * p}) rotate(${(1 - p) * 4}deg)`, `<div>${c[1]}${c[0] === 9.2 ? "<div style='font:700 26px/1.3 Inter;letter-spacing:0;margin-top:22px;color:#fff'>Send this to a friend who's done swiping</div>" : ""}</div>`);
  };

  // D04: illustrated Seattle night, New Year's Eve
  V.D04 = t => {
    const rnd = i => { const s = Math.sin(i * 127.1) * 43758.5; return s - Math.floor(s); };
    let g = ""; for (let i = 0; i < 70; i++) g += `<circle cx="${rnd(i) * 540}" cy="${rnd(i + 99) * 480}" r="${.6 + rnd(i + 7) * 1.4}" fill="#fff" opacity="${.3 + .6 * Math.abs(Math.sin(t * 1.5 + i))}"/>`;
    const FW = [[.2, 120, 330, "#ffd166"], [1.3, 400, 300, "#ef476f"], [2.6, 250, 380, "#06d6a0"], [4.0, 110, 350, "#c77dff"], [5.2, 420, 360, "#ffd166"], [6.4, 270, 320, "#ef476f"], [7.6, 130, 340, "#4cc9f0"], [8.6, 400, 330, "#ffd166"]];
    for (const [at, x, y, c] of FW) { const L = t - at; if (L > 0 && L < 1.5) for (let i = 0; i < 28; i++) { const a = i / 28 * 6.283, r = (i % 2 ? 105 : 70) * eo(L / 1.2); g += `<circle cx="${x + Math.cos(a) * r}" cy="${y + Math.sin(a) * r + 26 * L * L}" r="${3.4 * (1 - L / 1.5) + .4}" fill="${c}"/>`; } }
    const B = [[0, 96], [46, 150], [88, 118], [196, 190], [240, 148], [284, 232], [330, 176], [372, 204], [420, 130], [462, 168], [508, 112]];
    let b = ""; B.forEach(([x, h], i) => { b += `<rect x="${x}" y="${690 - h}" width="44" height="${h}" fill="#141a3a"/>`; for (let r = 0; r < h / 18 - 1; r++) for (let c = 0; c < 3; c++) if (rnd(i * 50 + r * 3 + c) > .45) b += `<rect x="${x + 7 + c * 12}" y="${698 - h + r * 18}" width="6" height="8" fill="#ffd98a" opacity=".8"/>`; });
    const needle = `<path d="M154 690 L163 480 L171 480 L180 690 Z" fill="#dfe4ff"/><ellipse cx="167" cy="478" rx="42" ry="9" fill="#dfe4ff"/><path d="M132 474 Q167 446 202 474Z" fill="#ffb703"/><rect x="165.500" y="424" width="3" height="32" fill="#dfe4ff"/>`;
    const fx = -190 + t * 52, ferry = `<g transform="translate(${fx} ${758 + Math.sin(t * 2) * 2})"><path d="M0 34 L12 58 L168 58 L182 34Z" fill="#0b6b4f"/><rect x="14" y="12" width="150" height="22" fill="#fff"/><rect x="48" y="-6" width="80" height="18" fill="#fff"/>${[0, 1, 2, 3, 4, 5, 6].map(i => `<rect x="${22 + i * 20}" y="18" width="11" height="9" fill="#ffcf5c"/>`).join("")}</g>`;
    let w = ""; for (let i = 0; i < 30; i++) w += `<rect x="${(rnd(i) * 600 + t * 9 * (i % 2 ? 1 : -1)) % 540}" y="${712 + rnd(i + 40) * 240}" width="${20 + rnd(i + 3) * 50}" height="2" fill="#8fb3ff" opacity=".25"/>`;
    const T = [[0, 3, "2027 plan:"], [1.1, 3, "fewer swipes."], [3, 6.2, "More<br>actual dates."], [6.2, 11, "Seattle, what's your<br>first date of 2027?"]];
    let x = ""; T.forEach(([a, z, s], i) => { if (t >= a && t < z) x += box(30, i === 1 ? 172 : 108, 480, `text-align:center;font:italic 700 ${i === 3 ? 41 : 52}px/1.15 Caladea;color:#fff;text-shadow:0 3px 16px #000a;opacity:${eo(k(t, a, a + .5)) * (z < 11 ? 1 - k(t, z - .25, z) : 1)}`, s); });
    if (t > 7.6) x += box(30, 226, 480, `text-align:center;font:600 20px Inter;color:#d6ddff;opacity:${k(t, 7.6, 8.1)}`, "Auction Baby · he brings the plan, you pick");
    return `<svg width="540" height="960" style="position:absolute;inset:0"><defs><linearGradient id="s" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#0a0f2e"/><stop offset=".5" stop-color="#2d2a6b"/><stop offset=".72" stop-color="#8c4a86"/></linearGradient></defs><rect width="540" height="960" fill="url(#s)"/>${g}${b}${needle}<rect y="690" width="540" height="270" fill="#10214f"/>${w}${ferry}</svg>` + x;
  };

  // D05: thermal receipt printing on a teal counter
  V.D05 = t => {
    const R = ["<b style='font-size:27px'>DATING APP RECEIPT</b>", "2026 · ALL YEAR", "- - - - - - - - - - - - -", ["SWIPES", "too many"], ["“HEY”", "x 1,000,000"], ["“WE SHOULD HANG”", "x lots"], ["GHOSTED", "yes"], ["SITUATIONSHIPS", "no comment"], ["ACTUAL DATES", "0"], "- - - - - - - - - - - - -", ["<b>TOTAL</b>", "<b>TIRED</b>"], "- - - - - - - - - - - - -", "NO REFUNDS ON 2026", "2027: he plans the date.", "<b>AUCTION BABY</b>"];
    const step = .58, n = Math.min(R.length, 3 + Math.floor(t / step)), H = 60 + n * 38, sh = Math.sin(t * 70) * (n < R.length ? 1.2 : 0);
    const rows = R.slice(0, n).map(r => Array.isArray(r) ? `<div style="display:flex;justify-content:space-between"><span>${r[0]}</span><span>${r[1]}</span></div>` : `<div style="text-align:center">${r}</div>`).join("");
    const q = back(k(t, 9.2, 9.6));
    return `<div style="position:absolute;inset:0;background:#0f8b8d"></div><div style="position:absolute;inset:0;background:radial-gradient(circle at 30% 20%,#ffffff30,#0000 60%)"></div>`
      + box(70 + sh, 118, 380, `height:${H}px;overflow:hidden;background:#fffef8;color:#222;padding:24px 22px;font:500 19px/38px 'JetBrains Mono';box-shadow:0 18px 40px #0005;clip-path:polygon(0 0,100% 0,100% calc(100% - 9px),${Array.from({ length: 21 }, (_, i) => `${100 - i * 5}% ${i % 2 ? "calc(100% - 9px)" : "100%"}`).join(",")})`, rows)
      + box(46, 84, 428, "height:44px;background:#22303c;border-radius:12px;box-shadow:0 8px 14px #0004", `<div style="margin:18px 22px;height:7px;background:#000;border-radius:4px"></div>`)
      + (q > 0 ? box(40, 766, 440, `transform:scale(${q});text-align:center;font:800 27px/1.25 Inter;color:#fff`, "What's on yours? 🧾") : "");
  };

  // D06: split-screen this or that with timers
  V.D06 = t => {
    const Q = [["🌮", "Taco crawl", "🍜", "Ramen + arcade"], ["⛴️", "Ferry at sunset", "🎤", "Live show"], ["🥐", "Coffee date", "🍷", "Dinner date"]];
    const i = Math.min(3, Math.floor(t / 3)), L = t - i * 3;
    if (i === 3) { const p = back(k(L, 0, .35)); return `<div style="position:absolute;inset:0;background:#fff"></div>` + box(30, 260, 480, `text-align:center;transform:scale(${p});font:900 58px/1.08 'Inter Display';color:#222`, "Comment your 3 picks<div style='font-size:90px;margin:24px 0'>👇</div><div style='font:600 24px/1.4 Inter;color:#666'>If someone sent you that plan first,<br>would you say yes?<br><b style='color:#f26419'>Auction Baby</b></div>"); }
    const q = Q[i], s = eo(k(L, 0, .3)), b = 1 + .05 * Math.sin(L * 7);
    const half = (y, bg, e, n, d) => box(0, y, 540, `height:480px;background:${bg};transform:translateX(${(1 - s) * d}px)`, `<div style="text-align:center;padding-top:${y ? 88 : 118}px"><div style="font-size:150px;line-height:1.1;transform:scale(${b})">${e}</div><div style="font:900 44px/1.2 'Inter Display';color:#fff">${n}</div></div>`);
    const deg = 360 * cl(1 - L / 2.8);
    return half(0, "#f26419", q[0], q[1], -540) + half(480, "#2f4b9b", q[2], q[3], 540) + box(210, 420, 120, `height:120px;border-radius:50%;background:conic-gradient(#ffd23f ${deg}deg,#fff3 0);display:flex;align-items:center;justify-content:center`, `<div style="width:94px;height:94px;border-radius:50%;background:#fff;font:900 40px/94px 'Inter Display';text-align:center;color:#222">${Math.max(1, Math.ceil(2.8 - L))}</div>`) + box(30, 60, 480, "text-align:center;font:800 27px Inter;color:#fff", "Seattle first date: this or that?");
  };

  // D07: map route drawing itself
  V.D07 = t => {
    const pts = [[380, 640], [330, 520], [350, 440], [215, 400], [110, 330]], S = [[0, "Pike Place", "share a snack"], [2, "Waterfront", "slow walk"], [4, "Bainbridge ferry", "skyline view"]];
    const p = eo(k(t, 1.2, 7)) * 4, seg = Math.min(3, Math.floor(p)), f = p - seg, cur = [pts[seg][0] + (pts[seg + 1][0] - pts[seg][0]) * f, pts[seg][1] + (pts[seg + 1][1] - pts[seg][1]) * f];
    const line = pts.slice(0, seg + 1).concat([cur]).map(a => a.join(",")).join(" ");
    let roads = ""; for (let i = 0; i < 12; i++) roads += `<path d="M300 ${380 + i * 52} L560 ${340 + i * 52}" stroke="#fff" stroke-width="${i % 3 ? 5 : 11}"/><path d="M${320 + i * 34} 960 L${290 + i * 30} 300" stroke="#fff" stroke-width="5"/>`;
    let h = `<svg width="540" height="960" style="position:absolute;inset:0;transform:scale(${1.12 - .12 * k(t, 0, 7)})"><rect width="540" height="960" fill="#a9d6e5"/><path d="M300 0 L330 200 L296 330 L306 470 L286 640 L320 800 L290 960 L540 960 L540 0Z" fill="#ece7dc"/><g clip-path="url(#c)">${roads}</g><clipPath id="c"><path d="M300 0 L330 200 L296 330 L306 470 L286 640 L320 800 L290 960 L540 960 L540 0Z"/></clipPath><path d="M0 230 Q130 250 128 330 Q120 440 60 470 Q30 520 0 520Z" fill="#cfe3bd"/><rect x="420" y="700" width="90" height="70" rx="10" fill="#cfe3bd"/><polyline points="${line}" fill="none" stroke="#e63946" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="2 17"/><circle cx="${cur[0]}" cy="${cur[1]}" r="13" fill="#e63946" stroke="#fff" stroke-width="5"/></svg>`;
    S.forEach(([n, a, b], i) => { const q = back(k(p, n - .1 + (i ? 0 : .1), n + .35)); if (q > 0) { const [x, y] = pts[n], lx = i === 2 ? 30 : i ? 250 : 210; h += box(lx, y + (i === 2 ? -98 : 22), 245, `transform:scale(${q});background:#fff;border-radius:16px;padding:12px 16px;box-shadow:0 6px 18px #0003;font:800 22px/1.25 Inter;color:#1d3557`, `📍 ${a}<div style="font:500 17px Inter;color:#667">${b}</div>`); } });
    h += box(0, 0, 540, "height:196px;background:#1d3557", "") + box(30, 74, 480, "font:800 36px/1.2 Inter;color:#fff", t < 7.2 ? "A Seattle first date, mapped 🗺️<div style='font:500 21px Inter;color:#a8c5e0;margin-top:8px'>Budget: $100 for two</div>" : "Beat this plan for $100 👇<div style='font:500 21px Inter;color:#a8c5e0;margin-top:8px'>Auction Baby: your plan is the pitch. She picks.</div>");
    return h;
  };

  // D08: burnout gauge
  V.D08 = t => {
    const L = [["fresh download", "🙂"], ["10 “hey”s in", "😐"], ["planning it yourself", "😮‍💨"], ["ghosted again", "🫠"], ["deleted. re-downloaded.", "💀"]];
    const i = Math.min(4, Math.floor(t / 1.7)), f = cl(t / 8.5), a = -90 + 180 * f + Math.sin(t * 23) * (1 + 4 * f), hue = 130 - 130 * f, done = t > 8.8;
    const arc = (d0, d1, c) => { const P = d => [270 + 185 * Math.cos((d - 180) * Math.PI / 180), 480 + 185 * Math.sin((d - 180) * Math.PI / 180)]; const [x, y] = P(d0), [X, Y] = P(d1); return `<path d="M${x} ${y} A185 185 0 0 1 ${X} ${Y}" stroke="${c}" stroke-width="40" fill="none"/>`; };
    const sh = done ? 0 : Math.sin(t * 60) * 3 * f * f;
    return `<div style="position:absolute;inset:0;background:hsl(${hue} 55% 88%)"></div>` + box(30, 84, 480, "text-align:center;font:900 42px/1.1 'Inter Display';color:#222", "Dating app<br>burnout meter")
      + `<svg width="540" height="960" style="position:absolute;inset:0;transform:translateX(${sh}px)">${["#57cc99", "#c7e35b", "#ffd23f", "#ff924c", "#e5383b"].map((c, j) => arc(j * 36 + 1, j * 36 + 35, c)).join("")}<g transform="rotate(${a} 270 480)"><path d="M262 480 L270 322 L278 480Z" fill="#222"/></g><circle cx="270" cy="480" r="18" fill="#222"/></svg>`
      + (done ? box(40, 540, 460, `text-align:center;transform:scale(${back(k(t, 8.8, 9.2))});font:900 40px/1.15 'Inter Display';color:#222`, "What's your number?<br>1 to 10 👇<div style='font:600 20px/1.4 Inter;color:#555;margin-top:18px'>Auction Baby: dates that come with a plan.</div>")
        : box(40, 520, 460, `text-align:center;transform:scale(${.8 + .2 * back(k(t, i * 1.7, i * 1.7 + .3))})`, `<div style="font-size:120px;line-height:1.2">${L[i][1]}</div><div style="font:800 32px/1.3 Inter;color:#222">${L[i][0]}</div>`));
  };

  // E01: nature documentary parody
  V.E01 = t => {
    let g = ""; for (let i = 0; i < 90; i++) { const x = i * 6.2, h = 60 + 50 * Math.abs(Math.sin(i * 7.3)), w = Math.sin(t * 1.6 + i * .35) * 9; g += `<path d="M${x} 700 Q${x + w * .4} ${700 - h * .6} ${x + w} ${700 - h}" stroke="${i % 3 ? "#7a4b12" : "#a8691c"}" stroke-width="5" fill="none"/>`; }
    const two = t >= 8.6, L = two ? t - 8.6 : t, x = two ? 520 - 300 * eo(k(L, 0, 1.4)) : -110 + 260 * k(t, 0, 4.4), bob = (two ? L < 1.2 : t < 4.4) ? Math.abs(Math.sin(t * 7)) * 8 : 0;
    const C = [[0, "Here we see the dating-app male, in the wild."], [2.5, "He approaches. He prepares his call…"], [4.7, "Magnificent."], [6.6, "She is unmoved."], [8.6, "But wait. A far rarer species."], [10.4, "This one… has a plan."], [12, "Ever seen one in real life? 👇"]];
    let c = C[0]; for (const q of C) if (t >= q[0]) c = q;
    const bub = (x, y, s, p) => p > 0 ? box(x, y, 300, `transform:scale(${p});transform-origin:20% 100%`, `<span style="display:inline-block;background:#fff;color:#222;border-radius:24px;padding:12px 22px;font:800 30px/1.25 Inter">${s}</span>`) : "";
    return `<svg width="540" height="960" style="position:absolute;inset:0"><defs><linearGradient id="v" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#f9c74f"/><stop offset=".55" stop-color="#f3722c"/></linearGradient></defs><rect width="540" height="960" fill="url(#v)"/><circle cx="400" cy="${330 + t * 5}" r="78" fill="#fff3b0"/><path d="M0 560 Q140 490 290 545 T540 520 V960 H0Z" fill="#b5531c"/><path d="M96 590 L104 400 L112 590Z" fill="#4a2508"/><ellipse cx="104" cy="395" rx="104" ry="26" fill="#5b4a12"/><ellipse cx="140" cy="372" rx="66" ry="18" fill="#6d5a18"/><rect y="600" width="540" height="360" fill="#8a4516"/></svg>`
      + box(x, 500 - bob, 170, "font-size:140px;line-height:1.15", two ? "🕺" : "🧍‍♂️") + (t > 6.4 && t < 8.6 ? box(330, 505, 170, "font-size:130px;line-height:1.15", "🙅‍♀️") : "")
      + (t < 6.6 ? bub(215, 412, "hey", back(k(t, 4.5, 4.8))) : "") + (two ? bub(185, 395, "Saturday, 7 pm.<br>Table's booked.", back(k(L, 1.8, 2.1))) : "")
      + `<svg width="540" height="960" style="position:absolute;inset:0">${g}</svg>` + box(0, 0, 540, "height:120px;background:#000", "") + box(0, 700, 540, "height:260px;background:#000", "")
      + box(28, 82, 400, "font:600 17px Inter;color:#bbb", "a nature documentary (parody)") + box(40, 716, 430, `opacity:${k(t, c[0] - .01, c[0] + .15)};text-align:center;font:italic 700 28px/1.25 Caladea;color:#ffe9a8`, c[1] + (c[0] === 12 ? "<div style='font:600 17px Inter;color:#ccc;margin-top:8px'>Auction Baby: he brings the plan</div>" : ""));
  };

  // E02: blind ranking game
  V.E02 = t => {
    const I = [["☕", "Coffee + a walk"], ["🎳", "Bowling"], ["🍝", "A nice dinner"], ["🍿", "Movie at his place"], ["⛴️", "Ferry at sunset"]], D = 2, i = Math.min(5, Math.floor(t / D)), L = t - i * D;
    let h = `<div style="position:absolute;inset:0;background:#fff4e6"></div><div style="position:absolute;inset:0;background:radial-gradient(#ffb4a2 3px,#0000 4px) 0 0/36px 36px;opacity:.5"></div>` + box(30, 76, 480, "font:900 43px/1.08 'Inter Display';color:#d6336c;text-align:center", "Blind rank these<br>first dates") + box(30, 176, 480, "font:700 21px Inter;color:#7a3b4f;text-align:center", "Pick a spot 1–5. No changing your mind!");
    for (let n = 0; n < 5; n++) h += box(34 + n * 96, 640, 86, `height:104px;border-radius:18px;border:4px dashed #d6336c;background:${i > n ? "#ffe3ec" : "#fff"};text-align:center`, `<div style="font:900 24px/34px 'Inter Display';color:#d6336c">${"#" + (n + 1)}</div><div style="font:900 40px/52px 'Inter Display';color:#e8a0b8">?</div>`);
    if (i < 5) { const p = back(k(L, 0, .3)), o = k(L, D - .2, D); h += box(80, 232, 380, `height:330px;background:#fff;border-radius:34px;box-shadow:0 14px 0 #d6336c;border:4px solid #d6336c;text-align:center;transform:translateX(${-600 * o * o}px) rotate(${(1 - p) * 12 - 2}deg) scale(${.6 + .4 * p})`, `<div style="font-size:150px;line-height:1.3;margin-top:22px">${I[i][0]}</div><div style="font:900 34px/1.2 'Inter Display';color:#3b1c26">${I[i][1]}</div>`) + box(80, 592, 380, "height:14px;border-radius:9px;background:#ffd6e0", `<div style="height:14px;border-radius:9px;background:#d6336c;width:${100 * (1 - L / D)}%"></div>`); }
    else h += box(50, 250, 440, `text-align:center;transform:scale(${back(k(L, 0, .35))})`, `<div style="font-size:62px;line-height:1.3">${I.map(a => a[0]).join("")}</div><div style="font:900 40px/1.12 'Inter Display';color:#3b1c26;margin-top:16px">Comment your order.<br>Who got stuck with<br>the movie at #1? 😭</div><div style="font:600 20px/1.4 Inter;color:#7a3b4f;margin-top:20px">Auction Baby: he sends the plan first, so you never go in blind.</div>`);
    return h;
  };

  // E03: tier list
  V.E03 = t => {
    const R = [["S", "#ff7f7f"], ["A", "#ffbf7f"], ["B", "#ffff7f"], ["C", "#bfff7f"], ["F", "#7fbfff"]], Y = 196, H = 92;
    const I = [["“hey”", 4, 0, "#495057"], ["six fish pics 🐟", 3, 0, "#1c7ed6"], ["“wyd” 11:48 pm", 4, 1, "#5f3dc4"], ["“how was your day?”", 2, 0, "#2b8a3e"], ["sends a song 🎵", 1, 0, "#c2255c"], ["“Sat, 7 pm. I booked a table.”", 0, 0, "#e8590c"]];
    let h = `<div style="position:absolute;inset:0;background:linear-gradient(160deg,#c3f0e0,#d9d2ff)"></div>` + box(20, 76, 500, "font:900 38px/1.1 'Inter Display';color:#2b2350;text-align:center", "Ranking first moves<br>on dating apps");
    R.forEach(([l, c], r) => { h += box(12, Y + r * H, 516, `height:${H - 4}px;background:#ffffffcc`, `<div style="width:78px;height:${H - 4}px;background:${c};font:700 38px/${H - 4}px Inter;text-align:center;color:#222">${l}</div>`); });
    I.forEach(([s, r, slot, c], n) => { const at = .3 + n * 1.55; if (t < at) return; const p = back(k(t, at, at + .25)), m = eo(k(t, at + .85, at + 1.15)), w = r === 0 ? 420 : r === 2 || r === 1 ? 290 : 205, tx = 98 + slot * 214, ty = Y + r * H + 10, x = (540 - 440) / 2 * (1 - m) + tx * m, y = 690 * (1 - m) + ty * m, W = 440 * (1 - m) + w * m;
      h += box(x, y, W, `height:${H - 24}px;background:${c};border-radius:8px;display:flex;align-items:center;justify-content:center;text-align:center;padding:0 8px;color:#fff;font:800 ${30 - (r === 0 ? 5 : 8) * m}px/1.1 Inter;transform:scale(${p})`, s); });
    if (t > 9.9) h += box(30, 684, 440, `opacity:${k(t, 9.9, 10.2)};font:900 33px/1.15 'Inter Display';color:#2b2350;text-align:center`, "What did I rank wrong? 👇<div style='font:600 18px/1.4 Inter;color:#5b5480;margin-top:8px'>Auction Baby: S-tier first moves only</div>");
    return h;
  };

  // E04: "who's wrong?" food drama
  V.E04 = t => {
    const f = 300 + 0 * t, sp = (x, y, s, bg, at, z) => t >= at && t < z ? box(x, y, 340, `transform:scale(${back(k(t, at, at + .28))})`, `<div style="background:${bg};border:4px solid #222;border-radius:28px;padding:16px 20px;font:800 27px/1.22 Inter;color:#222">${s}</div>`) : "";
    let h = `<div style="position:absolute;inset:0;background:#fff repeating-linear-gradient(0deg,#4dabf755 0 45px,#0000 45px 90px)"></div><div style="position:absolute;inset:0;background:repeating-linear-gradient(90deg,#4dabf755 0 45px,#0000 45px 90px)"></div>`;
    h += box(24, 74, 492, "background:#fff;border:4px solid #222;border-radius:18px;padding:14px 16px;text-align:center;font:900 35px/1.12 'Inter Display';color:#222", t < 7.6 ? "First date. She orders the $54 lobster salad 🦞" : "So… who's wrong here?");
    if (t < 7.6) { h += box(120, f, 300, `height:300px;border-radius:50%;background:#fff;border:4px solid #222;box-shadow:inset 0 0 0 26px #e7f5ff,0 10px 0 #0002;text-align:center;transform:rotate(${Math.sin(t * 2) * 3}deg)`, `<div style="font-size:130px;line-height:290px">${t < 2 ? "🦞" : "🥗"}</div>`) + box(34, 370, 80, "font-size:88px", "🍴") + box(24, 640, 120, "font-size:104px;line-height:1.2", t < 2.2 ? "🙂" : t < 5 ? "😬" : "🫣") + box(396, 640, 120, "font-size:104px;line-height:1.2", t < 4 ? "😋" : "😳") + sp(40, 480, "“…we're splitting this, right?”", "#ffe066", 2.4, 5.0) + sp(160, 480, "“You picked the restaurant?!”", "#ffc9de", 5.1, 7.6); }
    else { [["A", "Her. It's $54.", "#ffc9de"], ["B", "Him. He invited her.", "#ffe066"], ["C", "Nobody agreed on a budget first.", "#b2f2bb"]].forEach(([a, s, c], n) => { const p = back(k(t, 7.8 + n * .6, 8.1 + n * .6)); if (p > 0) h += box(34, 240 + n * 118, 472, `height:100px;transform:scale(${p});background:${c};border:4px solid #222;border-radius:20px;display:flex;align-items:center;padding:0 18px;font:800 27px/1.15 Inter;color:#222`, `<b style="font:900 46px 'Inter Display';margin-right:18px">${a}</b>${s}`); }); if (t > 10.2) h += box(34, 612, 450, `opacity:${k(t, 10.2, 10.5)};background:#222;color:#fff;border-radius:20px;padding:18px 20px;font:800 25px/1.3 Inter;text-align:center`, "A, B or C? 👇<div style='font:600 19px/1.35 Inter;color:#ddd;margin-top:6px'>On Auction Baby he sets the date budget up front. No awkward bill.</div>"); }
    return h + box(420, 44, 90, "text-align:right;font:700 15px Inter;color:#555", "skit");
  };

  // F01: open-loop mystery on a detective board (every line raises a question)
  V.F01 = t => {
    const B = [[0, "🚪", "My roommate left for a first date at 7.", "7:00 PM"], [2.3, "🕗", "She said she'd be home by 8.", "8:00 PM"], [4.3, "📵", "At 10? Still not home.", "10:00 PM"], [6.3, "⛴️", "At 11 she sent me one photo. A ferry.", "11:04 PM"], [8.8, "🤢", "She HATES boats.", "FACT"], [10.7, "😁", "So why was she smiling?", "EVIDENCE"], [12.8, "📋", "He'd sent her the whole plan on Tuesday.", "TUESDAY"], [15.2, "✅", "Place. Time. Budget. Before she said yes.", "THE PLAN"], [17.8, "📱", "Then at midnight, she texted me 3 words…", "12:00 AM"], [20.2, "🫢", "“Cancel my Saturday.”", "CASE OPEN"]];
    const X = n => n % 2 ? 78 : 42, Y = n => n * 520, R = n => (n % 2 ? 3 : -3) + Math.sin(n * 5) * 1.5;
    let n = 0; B.forEach((b, i) => { if (t >= b[0]) n = i; });
    const m = n ? eo(k(t, B[n][0], B[n][0] + .4)) : 1, cam = (n ? Y(n - 1) + (Y(n) - Y(n - 1)) * m : 0) + Math.sin(t * 1.3) * 5;
    let h = `<div style="position:absolute;inset:0;background:#c08a52"></div><div style="position:absolute;inset:0;background:radial-gradient(#8a5a2b 2px,#0000 3px) 0 ${-cam}px/23px 29px,radial-gradient(#e0b07a 2px,#0000 3px) 11px ${-cam + 7}px/31px 37px;opacity:.6"></div>`, line = "";
    B.forEach(([at, e, s, tag], i) => { const y = Y(i) - cam + 215; if (t < at || y < -520 || y > 960) return; const p = i ? back(k(t, at + .1, at + .4)) : 1;
      h += box(X(i), y, 420, `transform:rotate(${R(i)}deg) scale(${p});background:#fffdf5;padding:16px 16px 22px;box-shadow:0 12px 26px #0006`, `<div style="background:${i % 2 ? "#dbe7e4" : "#efe0c8"};height:190px;font-size:128px;line-height:190px;text-align:center">${e}</div><div style="font:900 34px/1.16 'Inter Display';color:#1d1d1d;margin-top:16px;text-align:center">${s}</div><div style="position:absolute;right:-8px;top:${i ? 26 : 24}px;background:#c1121f;color:#fff;font:800 19px Inter;padding:7px 13px;transform:rotate(4deg)">${tag}</div>`);
      if (i) { const x0 = X(i - 1) + 210, y0 = Y(i - 1) - cam + 217, x1 = X(i) + 210, y1 = y + 2, q = eo(k(t, at, at + .4)); line += `<path d="M${x0} ${y0} L${x0 + (x1 - x0) * q} ${y0 + (y1 - y0) * q}" stroke="#c1121f" stroke-width="5"/>`; }
      line += `<circle cx="${X(i) + 210}" cy="${y + 2}" r="${12 * p}" fill="#c1121f" stroke="#7a0b13" stroke-width="3"/>`; });
    h += `<svg width="540" height="960" style="position:absolute;inset:0">${line}</svg>` + box(26, 74, 300, "font:700 17px Inter;color:#fff;background:#0009;padding:7px 12px;width:auto", "a made-up story");
    if (t > 22) h += box(36, 672, 420, `transform:scale(${back(k(t, 22, 22.3))});background:#ffe66d;padding:16px 18px;text-align:center;font:900 28px/1.18 'Inter Display';color:#222;box-shadow:0 8px 18px #0005`, "What happened on Saturday?<br>Finish the story 👇<div style='font:600 18px/1.35 Inter;margin-top:7px'>Auction Baby: see the plan first</div>");
    return h;
  };

  // F02: open-loop mystery as full-screen comic panels
  V.F02 = t => {
    const B = [[0, "🤵", "The waiter knew her name before she sat down.", "#ffd60a", "#ffb703", ""], [2.6, "🤷‍♀️", "She'd never been there before.", "#4cc9f0", "#90e0ef", "HUH?"], [4.7, "🥧", "Then he brought her apple pie. FIRST.", "#ff5d8f", "#ff99b5", "WAIT."], [7.1, "🍽️", "She hadn't ordered anything.", "#80ed99", "#c7f9cc", "WHAT?!"], [9.2, "🪑", "And her date? Not even there yet.", "#ff9f1c", "#ffbf69", ""], [11.5, "🕵️‍♀️", "So who told the waiter?", "#b388eb", "#d6bcfa", "WHO?!"], [13.4, "💌", "There was a note. “Running 5 min late. Start with the pie.”", "#ffd60a", "#ffe97f", "GASP"], [16.6, "🥹", "But how did he know she loves pie?", "#4cc9f0", "#90e0ef", "HOW?"], [18.8, "📖", "It was one line on her profile. He read it.", "#ff5d8f", "#ff99b5", "OH."], [21.6, "👇", "What's YOUR simple pleasure?", "#80ed99", "#c7f9cc", ""]];
    let n = 0; B.forEach((b, i) => { if (t >= b[0]) n = i; });
    const [at, e, txt, c1, c2, sfx] = B[n], L = t - at, p = n ? back(k(L, 0, .22)) : 1, q = back(k(L, .55, .8)), rot = t * 5, tilt = n % 2 ? 1.6 : -1.6, last = n === B.length - 1, sh = L < .3 && n ? Math.sin(L * 90) * 7 * (1 - L / .3) : 0;
    let h = `<div style="position:absolute;inset:0;background:#fff"></div><div style="position:absolute;left:14px;top:14px;right:14px;bottom:14px;border:7px solid #111;overflow:hidden;transform:translateX(${sh}px)"><div style="position:absolute;left:-600px;top:-420px;width:1720px;height:1720px;background:repeating-conic-gradient(from ${rot}deg,${c1} 0 10deg,${c2} 10deg 20deg)"></div><div style="position:absolute;inset:0;background:radial-gradient(#1112 3.2px,#0000 3.8px) 0 0/15px 15px"></div></div>`;
    h += box(120, 330, 300, `transform:scale(${(.55 + .45 * p) * (1 + L * .025)}) rotate(${Math.sin(t * 3) * 3}deg);text-align:center;font-size:215px;line-height:1.2;filter:drop-shadow(0 10px 0 #1113)`, e);
    h += box(38, 82, 464, `transform:rotate(${tilt}deg) scale(${.8 + .2 * p})`, `<div style="background:#fff;border:6px solid #111;box-shadow:9px 9px 0 #111;padding:18px 20px;font:900 ${txt.length > 50 ? 34 : 39}px/1.13 'Inter Display';color:#111;text-align:center">${txt}</div>`);
    if (sfx && q > 0) h += box(n % 2 ? 250 : 34, 590, 220, `transform:rotate(${n % 2 ? 9 : -9}deg) scale(${q});text-align:center;font:italic 900 58px/1 'Inter Display';color:#fff;-webkit-text-stroke:11px #111;paint-order:stroke fill`, sfx);
    if (last) h += box(44, 612, 400, `transform:scale(${back(k(L, .5, .8))})`, `<div style="background:#111;color:#fff;border-radius:16px;padding:16px 18px;text-align:center;font:800 25px/1.28 Inter">Comment it. Someone might be reading 👀<div style="font:600 18px/1.35 Inter;color:#ddd;margin-top:6px">Auction Baby: it's on your profile, so he can plan around it</div></div>`);
    return h + box(36, 40, 200, "font:800 16px Inter;color:#111;background:#fff;border:3px solid #111;padding:3px 9px;width:auto", "a made-up story");
  };

  // G01: animated cartoon ad, "find a man that excites" (original masked character, not based on any existing one)
  V.G01 = t => {
    const S = Math.sin, sk = "#c98a5e", skd = "#a96f47", hr = "#2b1512", red = "#d7263d", gold = "#f2b84b";
    const g = (x, y, s, c, r = 0) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})">${c}</g>`;
    const P = (d, f, x = "") => `<path d="${d}" fill="${f}" ${x}/>`, ln = (d, c, w) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
    const C = (x, y, r, f) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"/>`, E = (x, y, a, b, f) => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${f}"/>`;
    const woman = ({ b = 0, brow = 0, wide = 1, mouth = "smile", look = 0, cheek = .35 }) => {
      const w = S(t * 9) * 8 * b, blink = (t % 2.7) > 2.58 ? .1 : 1;
      const eye = x => `<g transform="translate(${x} -8) scale(1 ${blink * wide})"><path d="M-21 2 Q0 -19 21 2 Q0 15 -21 2Z" fill="#fff"/>${C(look, 0, 10, "#5b3416")}${C(look, 0, 5, "#111")}${C(look + 3, -4, 3, "#fff")}</g>${ln(`M${x - 23} ${-6 * wide} Q${x} ${-30 * wide} ${x + 23} ${-6 * wide}`, "#1a0d0b", 5)}${ln(x > 0 ? `M${x + 22} ${-7 * wide} l9 -8` : `M${x - 22} ${-7 * wide} l-9 -8`, "#1a0d0b", 4)}`;
      const M = { smile: P("M-27 52 Q0 44 27 52 Q0 80 -27 52Z", "#b3122b") + P("M-19 54 Q0 50 19 54 Q0 64 -19 54Z", "#fff"), o: E(0, 60, 13, 18, "#7d0c1e") + E(0, 68, 8, 7, "#e2607a"), smirk: ln("M-20 58 Q4 68 28 48", "#b3122b", 9) + ln("M29 44 q6 2 5 9", skd, 3), pout: P("M-19 56 Q-8 46 0 52 Q8 46 19 56 Q0 72 -19 56Z", "#c4152f") }[mouth];
      return P(`M-92 -20 C-125 -165 125 -165 92 -20 C${135 + 70 * b} ${50 - 30 * b} ${105 + 130 * b + w} ${150 - 60 * b} ${140 + 150 * b + w} ${250 - 130 * b} C70 285 -70 285 ${-140 - 150 * b - w} ${250 - 130 * b} C${-105 - 130 * b - w} ${150 - 60 * b} ${-135 - 70 * b} ${50 - 30 * b} -92 -20Z`, hr)
        + P("M-30 70 L-30 150 C-80 172 -150 175 -178 250 L-190 420 L190 420 L178 250 C150 175 80 172 30 150 L30 70Z", sk) + P("M-30 92 Q0 128 30 92 L30 112 Q0 146 -30 112Z", skd)
        + P("M-128 420 L-120 268 Q-95 222 -58 230 Q-18 236 0 262 Q18 236 58 230 Q95 222 120 268 L128 420Z", red) + ln("M-112 255 L-94 178 M112 255 L94 178", red, 9)
        + ln("M-44 158 Q0 200 44 158", gold, 4) + C(0, 182, 7, gold)
        + P("M-80 -25 C-80 -118 80 -118 80 -25 C80 48 38 102 0 104 C-38 102 -80 48 -80 -25Z", sk) + E(-50, 32, 17, 10, `rgba(226,70,90,${cheek})`) + E(50, 32, 17, 10, `rgba(226,70,90,${cheek})`)
        + eye(-35) + eye(35) + ln(`M-56 ${-42 - brow} Q-36 ${-56 - brow} -15 ${-44 - brow}`, hr, 7) + ln(`M56 ${-42 - brow * 1.5} Q36 ${-56 - brow * 1.5} 15 ${-44 - brow}`, hr, 7)
        + ln("M-4 8 Q-11 28 3 29", skd, 4) + M + C(-84, 34, 8, gold) + C(84, 34, 8, gold) + C(-84, 50, 5, "#fff") + C(84, 50, 5, "#fff")
        + P("M-90 10 C-108 -148 108 -148 90 10 C84 -38 62 -74 14 -92 C-22 -62 -74 -44 -90 10Z", hr) + ln("M-60 -92 Q-10 -128 40 -104", "#5a322b", 5);
    };
    const rose = (x, y, r) => C(x, y, r, "#c1121f") + ln(`M${x - r * .5} ${y} a${r * .5} ${r * .5} 0 1 1 ${r * .8} ${r * .4} a${r * .3} ${r * .3} 0 1 1 ${-r * .4} ${-r * .5}`, "#ff6b7a", 3);
    const bouquet = P("M-60 0 L60 0 L16 130 L-16 130Z", "#f7e9cf") + P("M-60 0 L10 20 L16 130 L-16 130Z", "#e4cfa6") + E(-58, -14, 26, 12, "#2d6a4f") + E(58, -14, 26, 12, "#2d6a4f") + rose(-42, -18, 26) + rose(42, -18, 26) + rose(0, -10, 28) + rose(-24, -52, 25) + rose(26, -52, 25) + rose(0, -82, 23) + P("M-26 72 Q0 84 26 72 L22 88 Q0 98 -22 88Z", gold);
    const villain = (fl = 1, gl = 1) => {
      const w = S(t * 4) * 14 * fl, w2 = S(t * 4 + 1.5) * 14 * fl, plate = "url(#st)";
      return P(`M-100 40 C-190 110 ${-260 - w} 330 ${-290 - w} 640 L${290 + w2} 640 C${260 + w2} 330 190 110 100 40Z`, "#3b0d4f") + P(`M-90 80 C-150 200 -190 400 ${-200 - w} 640 L${200 + w2} 640 C190 400 150 200 90 80Z`, "#1d0628")
        + P("M-128 175 L128 175 L104 420 L112 640 L-112 640 L-104 420Z", plate) + P("M0 185 L0 420 M-104 420", "none") + ln("M-108 300 L0 338 L108 300 M-104 372 L0 408 L104 372", "#15151f", 5) + P("M-34 218 L0 196 L34 218 L0 268Z", gold) + P("M-16 222 L0 211 L16 222 L0 246Z", red)
        + P("M-112 432 L112 432 L112 466 L-112 466Z", "#15151f") + P("M-24 426 L24 426 L24 472 L-24 472Z", gold)
        + [-1, 1].map(d => `<g transform="scale(${d} 1)">` + P("M70 150 C120 110 200 130 222 215 L150 258 Q120 200 70 190Z", plate) + P("M150 128 L176 62 L186 142Z", gold) + P("M196 152 L238 104 L222 186Z", gold) + ln("M92 176 Q150 160 196 226", "#15151f", 4) + "</g>").join("")
        + P("M-122 170 C-160 -60 -92 -205 0 -222 C92 -205 160 -60 122 170 C70 208 -70 208 -122 170Z", "#4a1263") + P("M-84 110 C-104 -60 -60 -148 0 -158 C60 -148 104 -60 84 110 C50 150 -50 150 -84 110Z", "#0c0411")
        + P("M-66 -70 L-30 -104 L0 -88 L30 -104 L66 -70 L62 26 L30 88 L0 104 L-30 88 L-62 26Z", "url(#mk)") + P("M0 -88 L9 -18 L0 104 L-9 -18Z", gold) + P("M0 -132 L16 -92 L0 -72 L-16 -92Z", gold)
        + P("M-54 -34 L-12 -14 L-16 -2 L-50 -14Z", `rgba(255,190,60,${gl})`) + P("M54 -34 L12 -14 L16 -2 L50 -14Z", `rgba(255,190,60,${gl})`) + ln("M-34 52 L-14 60 M34 52 L14 60 M-32 66 L-13 73 M32 66 L13 73", "#0c0411", 5) + ln("M-52 20 L-24 34 M52 20 L24 34", "#8c8ca6", 3);
    };
    const eyes = P("M-54 -34 L-12 -14 L-16 -2 L-50 -14Z M54 -34 L12 -14 L16 -2 L50 -14Z", "#ffc94d", 'style="filter:drop-shadow(0 0 9px #ffb020)"');
    const shade = (d, fl) => `<g style="filter:brightness(${1 - .93 * d})">${villain(fl, .9)}</g>` + (d > 0 ? eyes : "");
    const arm = P("M-34 150 L34 150 L50 420 L-50 420Z", "url(#st)") + P("M-46 128 L46 128 L38 172 L-38 172Z", gold) + `<rect x="-44" y="66" width="88" height="66" rx="22" fill="#2b2b3a"/>` + ln("M-22 72 L-22 126 M0 72 L0 128 M22 72 L22 126", "#15151f", 4);
    const bolt = (x, y, s) => g(x, y, s, P("M0 0 L-34 92 L-4 84 L-46 210 L46 64 L12 72 L40 0Z", "#fff6c9"));
    const storm = (seed = 0) => { const f = [0, .35, 1.7, 2.6].some(a => (t + seed) % 3.4 > a && (t + seed) % 3.4 < a + .1); return `<rect width="540" height="960" fill="${f ? "#8b7bd8" : "url(#ng)"}"/>` + (f ? bolt(90, 90, 1.3) + bolt(450, 40, 1.1) : "") + E(100, 150 + S(t) * 5, 190, 56, "#2c1a4d") + E(430, 110 - S(t) * 5, 210, 62, "#24143f"); };
    const defs = `<defs><linearGradient id="st" x2="1" y2="1"><stop stop-color="#7d7d96"/><stop offset=".5" stop-color="#45455a"/><stop offset="1" stop-color="#23232f"/></linearGradient><linearGradient id="mk" x2="1" y2="1"><stop stop-color="#34344a"/><stop offset=".5" stop-color="#1b1b28"/><stop offset="1" stop-color="#0d0d15"/></linearGradient><linearGradient id="ng" x2="0" y2="1"><stop stop-color="#140a2b"/><stop offset="1" stop-color="#5a2a7a"/></linearGradient><radialGradient id="gw"><stop stop-color="#ffe9b0" stop-opacity=".9"/><stop offset="1" stop-color="#ffe9b0" stop-opacity="0"/></radialGradient></defs>`;
    const cap = (s, y = 96, bg = "#fff", fg = "#2b1512", at = 0) => box(34, y, 472, `text-align:center;transform:scale(${back(k(t, at, at + .25))})`, `<span style="display:inline-block;background:${bg};color:${fg};border-radius:18px;padding:12px 22px;font:900 34px/1.15 'Inter Display'">${s}</span>`);
    let s = "", h = "";
    if (t < 3) { // vanity mirror
      const m = S(t * 7) * 9; let bulbs = ""; for (let i = 0; i < 6; i++) bulbs += [66, 474].map(x => C(x, 250 + i * 84, 34, "url(#gw)") + C(x, 250 + i * 84, 14, "#fff3cf")).join("");
      s = `<rect width="540" height="960" fill="#0f6b6b"/>` + P("M0 760 H540 V960 H0Z", "#e8b6a0") + `<rect x="96" y="200" width="348" height="530" rx="36" fill="#f2b84b"/><rect x="110" y="214" width="320" height="502" rx="26" fill="#bfe8e2"/><clipPath id="mr"><rect x="110" y="214" width="320" height="502" rx="26"/></clipPath><g clip-path="url(#mr)">` + P("M110 214 L250 214 L110 460Z", "#dff6f2") + g(270, 450 + S(t * 2) * 4, 1.12, woman({ mouth: "pout", brow: 5, look: -2 })) + `</g>` + bulbs
        + g(330 + m, 530, 1, P("M20 40 L64 30 L150 300 L70 330Z", sk) + `<rect x="-6" y="14" width="64" height="50" rx="20" fill="${sk}" transform="rotate(-24)"/>` + ln("M6 24 L42 6 M12 38 L50 20", skd, 3) + g(-14, 2, 1, `<rect x="-9" y="-4" width="20" height="40" rx="4" fill="${gold}"/>` + P("M-7 -4 L-7 -24 L9 -32 L9 -4Z", "#d7263d"), -38))
        + `<rect x="60" y="742" width="46" height="74" rx="10" fill="#ff8fab"/><rect x="72" y="722" width="22" height="24" fill="${gold}"/>`;
      h = cap("Getting ready for<br>a first date… 💄");
    } else if (t < 4.6) { // clock
      const n = t >= 3.7, L = k(t, 3.7, 3.9), z = 1 + S(L * Math.PI) * .12;
      s = `<rect width="540" height="960" fill="#ffd166"/>` + g(270, 450, z, C(0, 0, 200, "#2b1512") + C(0, 0, 178, "#fffaf0") + [...Array(12)].map((_, i) => `<rect x="-5" y="-164" width="10" height="${i % 3 ? 16 : 30}" fill="#2b1512" transform="rotate(${i * 30})"/>`).join("") + `<rect x="-9" y="-96" width="18" height="106" rx="9" fill="#2b1512" transform="rotate(${n ? 210 : 209.5})"/><rect x="-6" y="-146" width="12" height="158" rx="6" fill="#d7263d" transform="rotate(${n ? 360 : 354})"/>` + C(0, 0, 14, "#2b1512"));
      h = cap(n ? "7:00. He's on time." : "6:59…", 118, "#2b1512", "#fff", n ? 3.7 : 3);
    } else if (t < 9) { // hallway and door
      const o = eo(k(t, 6.8, 7.7)), sh = (t > 5 && t < 5.7) || (t > 6.7 && t < 6.9) ? S(t * 80) * 4 : 0, wk = k(t, 5.2, 6.5), dw = 280 * (1 - o * .86);
      s = `<rect width="540" height="960" fill="#e76f51"/>` + [...Array(9)].map((_, i) => `<rect x="${i * 62}" width="26" height="700" fill="#ec8266"/>`).join("") + P("M0 700 H540 V960 H0Z", "#7a3e2b") + P("M130 700 H410 L520 960 H20Z", "#f4d6a0") + `<rect x="112" y="196" width="316" height="508" fill="#fff4e0"/><clipPath id="dr"><rect x="130" y="214" width="280" height="486"/></clipPath><g clip-path="url(#dr)">${storm(1)}` + g(270, 400, .74, shade(1, 1.4)) + P("M130 640 Q200 600 270 650 T410 630 V700 H130Z", "rgba(214,190,255,.5)") + `</g>`
        + `<g transform="translate(${130 + sh} 0)">` + P(`M0 214 L${dw} ${214 - o * 26} L${dw} ${700 + o * 40} L0 700Z`, "#1f7a8c") + (o < .5 ? `<g transform="scale(${1 - o * .86} 1)"><rect x="34" y="250" width="212" height="180" rx="8" fill="#2a90a4"/><rect x="34" y="466" width="212" height="190" rx="8" fill="#2a90a4"/>${C(250, 460, 13, gold)}</g>` : "") + `</g>`
        + (o < .1 && t > 5 ? `<rect x="126" y="698" width="288" height="9" fill="#c9a6ff"/>` : "")
        + g(150 + 0 * wk - 16 * o, 1020 - 330 * eo(wk) + Math.abs(S(t * 8)) * -8 * (wk > 0 && wk < 1), .84, P("M-150 330 C-150 190 -70 165 0 160 C70 165 150 190 150 330Z", sk) + P("M-120 330 L-110 240 Q0 270 110 240 L120 330Z", red) + P(`M-92 -20 C-125 -165 125 -165 92 -20 C${112 + o * 40} 50 88 120 ${98 + o * 70 + S(t * 9) * 8 * o} 178 C50 212 -50 212 ${-98 - o * 70} 178 C-88 120 ${-112 - o * 40} 50 -92 -20Z`, hr) + ln("M-40 -110 Q-62 40 -44 176 M30 -115 Q52 40 38 180", "#4a2823", 6)); 
      if (t > 4.9 && t < 6.6) h = cap("DING DONG 🔔", 96, "#ffd166", "#2b1512", 4.9);
    } else if (t < 12.4) { // the reveal
      const L = t - 9, fl = L > .72 && L < .85, z = 1.02 + L * .035, up = back(k(L, 1.25, 1.7));
      s = `<g transform="translate(${270 * (1 - z)} ${420 * (1 - z)}) scale(${z})">${storm()}` + (fl ? `<rect width="540" height="960" fill="#efe6ff"/>` : "") + g(270, 420, 1.2, shade(1 - k(L, .75, .85), 1.6)) + `</g>` + [0, 1, 2, 3].map(i => E((i * 170 + t * 40) % 760 - 100, 930 - i * 12, 210, 60, "rgba(214,190,255,.35)")).join("") + g(330, 1200 - 500 * up, 1.12, arm + g(0, -20, 1.05, bouquet));
      if (L > 1.9) h = box(40, 82, 460, `transform:scale(${back(k(L, 1.9, 2.2))})`, `<div style="background:#fff;color:#1d0628;border-radius:26px;padding:16px 22px;text-align:center;font:900 33px/1.18 'Inter Display'">“Good evening.<br>I booked us a table.”</div>`);
    } else if (t < 15) { // her reaction
      const L = t - 12.4, ok = L > 1.1;
      s = `<rect width="540" height="960" fill="#ff7096"/>` + [...Array(16)].map((_, i) => `<path d="M270 470 L${270 + 900 * Math.cos(i * Math.PI / 8 + t * .3)} ${470 + 900 * S(i * Math.PI / 8 + t * .3)} L${270 + 900 * Math.cos(i * Math.PI / 8 + .2 + t * .3)} ${470 + 900 * S(i * Math.PI / 8 + .2 + t * .3)}Z" fill="#ff8fab"/>`).join("") + g(270, 460, 1.5 + L * .03, woman({ b: ok ? .35 : .9, wide: ok ? .85 : 1.35, brow: ok ? 6 : 11, mouth: ok ? "smirk" : "o", cheek: ok ? .7 : .4 }));
      if (ok) h = cap("“Let me get my coat.” 😏", 96, "#fff", "#d7263d", 13.5);
    } else { // end card
      const L = t - 15, p = back(k(L, .1, .45)), q = back(k(L, .9, 1.25));
      s = `<rect width="540" height="960" fill="#d7263d"/>` + C(270, 760, 330 + S(t * 3) * 6, "#ef476f") + C(270, 760, 250, "#ffd166") + g(372, 640, .72, villain(.8, .9)) + g(176, 700, .8, woman({ mouth: "smile", brow: 4, look: 4, cheek: .6 })) + g(276, 850, .72, bouquet) + [...Array(9)].map((_, i) => { const y = 960 - ((t * 90 + i * 113) % 1000), x = 40 + (i * 61) % 470; return y > 420 ? g(x, y, .5, P("M0 20 C-50 -20 -20 -55 0 -25 C20 -55 50 -20 0 20Z", "#fff")) : ""; }).join("");
      h = box(26, 84, 488, `text-align:center;transform:scale(${p});font:900 66px/1.0 'Inter Display';color:#fff;text-shadow:0 5px 0 #8d1024`, "Find a man<br>that excites.") + box(40, 250, 460, `text-align:center;transform:scale(${q})`, `<div style="background:#fff;border-radius:24px;padding:16px 14px;color:#2b1512;font:900 31px/1.2 'Inter Display'">Download Auction Baby<div style="font:700 23px/1.3 Inter;color:#d7263d;margin-top:3px">Free on the Google Play Store · 18+</div></div>`);
    }
    return `<svg width="540" height="960" viewBox="0 0 540 960" style="position:absolute;inset:0">${defs}${s}</svg>` + h;
  };
  // H01: hot dog rating ad, ballpark look (sunburst, pennants, scoreboard)
  V.H01 = t => {
    const S = Math.sin, red = "#d62828", cream = "#fff4d6", navy = "#14213d", mus = "#ffc300";
    const rays = (a, b) => `<rect width="540" height="960" fill="${a}"/>` + [...Array(14)].map((_, i) => { const q = i * Math.PI / 7 + t * .12, r = q + Math.PI / 14; return `<path d="M270 480L${270 + 900 * Math.cos(q)} ${480 + 900 * S(q)}L${270 + 900 * Math.cos(r)} ${480 + 900 * S(r)}Z" fill="${b}"/>`; }).join("");
    const flags = [...Array(9)].map((_, i) => `<path d="M${i * 62 - 8} 0h58l-29 ${54 + S(t * 4 + i) * 5}z" fill="${[red, cream, mus][i % 3]}"/>`).join("");
    const dog = (n, y, u = 36) => { const L = n * u, x = 54, H = 74; let z = `M${x + 16} ${y + 40}`; for (let q = x + 16, f = 0; q + 15 < x + L - 8; q += 15, f++) z += `L${q + 15} ${y + (f % 2 ? 50 : 26)}`;
      const B = Math.max(40, L - 36), bx = x + (L - B) / 2;
      return `<rect x="${bx}" y="${y - 14}" width="${B}" height="62" rx="31" fill="#d88f3c"/><rect x="${x}" y="${y}" width="${L}" height="${H - 8}" rx="33" fill="#a93420"/><rect x="${x + 18}" y="${y + 8}" width="${Math.max(0, L - 60)}" height="8" rx="4" fill="#d9674c"/><path d="${z}" fill="none" stroke="${mus}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/><rect x="${bx}" y="${y + 50}" width="${B}" height="46" rx="23" fill="#f0b765"/>`; };
    const ruler = y => `<rect x="40" y="${y}" width="460" height="58" rx="8" fill="${cream}" stroke="${navy}" stroke-width="4"/>` + [...Array(13)].map((_, i) => `<path d="M${54 + i * 36} ${y + 3}v${i % 3 ? 14 : 24}" stroke="${navy}" stroke-width="3"/>` + (i % 3 ? "" : `<text x="${54 + i * 36}" y="${y + 48}" text-anchor="middle" font-family="Inter" font-weight="800" font-size="20" fill="${navy}">${i}</text>`)).join("");
    const cap = (y, px, c, h, at, extra = "") => box(26, y, 488, `text-align:center;transform:scale(${back(k(t, at, at + .28))});font:900 ${px}px/1.08 'Inter Display';color:${c};${extra}`, h);
    const sh = "text-shadow:0 5px 0 " + navy, hand = (x, y) => `<div style="position:absolute;left:${x}px;top:${y}px;font-size:92px">👆</div>`;
    let s = "", h = "";
    if (t < 2.7) { // everyone else
      const d = Math.floor(t / .45) % 2 ? 1 : -1, q = eo((t % .45) / .45);
      s = `<rect width="540" height="960" fill="#c9ced6"/><rect x="130" y="330" width="280" height="430" rx="34" fill="#8d95a3"/><g transform="translate(${d * q * 420} 0) rotate(${d * q * 18} 270 900)" opacity="${1 - q * .6}"><rect x="146" y="346" width="248" height="398" rx="24" fill="#eef0f3"/><circle cx="270" cy="490" r="62" fill="#b4bbc7"/><path d="M160 690q110-170 220 0z" fill="#b4bbc7"/></g>`;
      h = cap(110, 54, navy, "Every dating app:", 0) + cap(190, 46, "#5c6575", d < 0 ? "👈 left…" : "right… 👉", Math.floor(t / .45) * .45 - .1);
    } else if (t < 4.5) {
      s = rays(red, "#c11f1f") + flags; h = cap(330, 86, "#fff", "We swipe<br>up or down.", 2.7, sh) + cap(560, 40, mus, "After the date. 🌭", 3.3, sh);
    } else if (t < 11.1) { // the two dates
      const g = t < 7.9, L = t - (g ? 4.5 : 7.9), m = eo(k(L, 1.25, 2.1)), n = 6 + (g ? 3 : -3) * m, r = Math.round(n);
      s = rays(g ? "#2a9d5c" : "#3a506b", g ? "#268f54" : "#33475f") + flags + `<rect x="24" y="430" width="492" height="330" rx="26" fill="${navy}"/>` + dog(n, 480) + ruler(596);
      h = cap(104, 27, mus, g ? "DATE No. 1" : "DATE No. 2", g ? 4.5 : 7.9) + cap(150, 43, "#fff", g ? "Ramen, a ferry ride,<br>and he was early." : "He said “wyd”<br>and was 40 min late.", g ? 4.6 : 8.0, sh)
        + box(40, 676, 460, `text-align:center;font:900 52px/1.1 'Inter Display';color:${L > 1.3 ? (g ? "#7CFFB2" : "#ff9aa2") : "#fff"}`, `${r} inches`)
        + (L > .7 && L < 2.4 ? hand(390, (g ? 800 : 700) + (g ? -150 : 130) * m) : "") + (L > 2.2 ? cap(800, 46, "#fff", g ? "Jumbo. 😍" : "Cocktail wiener. 💀", (g ? 4.5 : 7.9) + 2.2, sh) : "");
    } else if (t < 13) {
      const p = 1 + .02 * S(t * 14); s = rays(mus, "#ffb700") + flags + `<g transform="translate(270 690) scale(${p}) translate(-270 -690)">${dog(12, 650)}</g>`;
      h = cap(260, 104, red, "Because<br>size matters.", 11.1, "text-shadow:0 5px 0 #fff");
    } else {
      s = rays(red, "#c11f1f") + flags + `<rect x="24" y="600" width="492" height="190" rx="26" fill="${navy}"/>` + dog(6 + 3 * S((t - 13) * 2.6), 650);
      h = cap(140, 68, "#fff", "Auction Baby", 13, sh + ";white-space:nowrap") + cap(236, 36, mus, "He plans the date.<br>You size it up.", 13.3, sh) + cap(376, 34, navy, `<span style="display:inline-block;background:#fff;border-radius:18px;padding:16px 24px">Free on Google Play</span>`, 13.7)
        + cap(480, 34, "#fff", "How big was your last date?", 14.1) + box(26, 808, 488, "text-align:center;font:700 19px Inter;color:#ffe6e6", "18+ · Made-up dates, example ratings");
    }
    return `<svg width="540" height="960" viewBox="0 0 540 960" style="position:absolute;inset:0">${s}</svg>` + h;
  };
  // H02: the hot dog stand (owner's idea), sunny street cartoon with a narrator
  V.H02 = t => {
    const S = Math.sin, sk = "#f3c7a0", skd = "#d99c72", hr = "#c2491d", hrd = "#96330f", teal = "#1b998b", ink = "#2d1e2f", pink = "#ff5d8f", cream = "#fff3dc", mus = "#ffc300";
    const g = (x, y, k, c, r = 0) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${k})">${c}</g>`, P = (d, f, x = "") => `<path d="${d}" fill="${f}" ${x}/>`, ln = (d, c, w) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
    const C = (x, y, r, f) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"/>`, R = (x, y, w, h, f, r = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}"/>`, E = (x, y, a, b, f) => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="${f}"/>`;
    const dog = (L, h = 56) => { let z = `M${h * .4} ${h * .5}`; for (let q = h * .4, f = 0; q + h * .22 < L - h * .25; q += h * .22, f++) z += `L${q + h * .22} ${h * (f % 2 ? .66 : .3)}`; const B = L - h * .5;
      return R(h * .25, -h * .2, B, h * .8, "#cf8a3a", h * .4) + R(0, 0, L, h * .86, "#a8321f", h * .43) + R(h * .3, h * .1, L - h * .9, h * .1, "#d9674c", h * .05) + ln(z, mus, h * .15) + R(h * .25, h * .62, B, h * .6, "#efb768", h * .3); };
    const woman = ({ mouth = "smile", look = [0, 0], wide = 1, brow = 0, blush = .4, tilt = 0 }) => {
      const bl = (t % 3.1) > 2.98 ? .1 : 1;
      const eye = x => `<g transform="translate(${x} -6) scale(1 ${bl})">${E(0, 0, 21, 19 * wide, "#fff")}${C(look[0], look[1], 11, "#2f7d5b")}${C(look[0], look[1], 6, "#111")}${C(look[0] + 4, look[1] - 4, 3.6, "#fff")}</g>` + ln(`M${x - 22} ${-10 * wide} Q${x} ${-33 * wide} ${x + 22} ${-10 * wide}`, ink, 5);
      const M = { smile: P("M-25 48 Q0 56 25 48 Q16 78 0 78 Q-16 78 -25 48Z", "#9d1534") + P("M-19 51 Q0 57 19 51 L16 58 Q0 62 -16 58Z", "#fff"), o: E(0, 62, 14, 19, "#7d0c1e") + E(0, 72, 9, 7, "#e2607a"), meh: ln("M-17 60 Q0 54 18 62", "#9d1534", 7), hm: ln("M-18 58 Q4 66 22 52", "#9d1534", 7) }[mouth];
      const curls = [[-88, -30], [-104, 14], [-98, 60], [88, -30], [104, 14], [98, 60], [-62, -86], [0, -108], [62, -86], [-34, -102], [34, -102]];
      return curls.map(([x, y], i) => C(x + S(t * 3 + i) * 2, y, 40, i % 2 ? hr : hrd)).join("") + P("M-28 76 L-28 140 Q-120 160 -142 240 L-160 430 L160 430 L142 240 Q120 160 28 140 L28 76Z", sk) + P("M-28 96 Q0 126 28 96 L28 112 Q0 144 -28 112Z", skd)
        + P("M-70 158 Q0 218 70 158 Q128 174 142 240 L160 430 L-160 430 L-142 240 Q-128 174 -70 158Z", "#fff") + [0, 1, 2, 3, 4].map(i => `<path d="M${-146 - i * 3} ${236 + i * 40} Q0 ${262 + i * 40} ${146 + i * 3} ${236 + i * 40}" stroke="${teal}" stroke-width="15" fill="none"/>`).join("")
        + g(0, 0, 1, P("M-80 -24 C-80 -112 80 -112 80 -24 C80 50 40 104 0 106 C-40 104 -80 50 -80 -24Z", sk) + E(-50, 34, 17, 11, `rgba(255,93,143,${blush})`) + E(50, 34, 17, 11, `rgba(255,93,143,${blush})`)
          + [[-58, 22], [-46, 27], [-38, 20], [58, 22], [46, 27], [38, 20]].map(([x, y]) => C(x, y, 2.3, "#c9835a")).join("") + eye(-35) + eye(35) + ln(`M-55 ${-44 - brow} Q-36 ${-56 - brow} -15 ${-45 - brow}`, hrd, 7) + ln(`M55 ${-44 - brow} Q36 ${-56 - brow} 15 ${-45 - brow}`, hrd, 7) + ln("M-3 12 Q-9 28 4 29", skd, 4) + M
          + [-64, -40, -14, 14, 40, 64].map((x, i) => C(x, -84 + Math.abs(x) * .28, 25, i % 2 ? hr : "#d65a28")).join("") + C(-86, 52, 9, mus) + C(86, 52, 9, mus), tilt);
    };
    const vendor = (talk = 0) => P("M-150 420 L-136 210 Q-120 150 -40 138 L40 138 Q120 150 136 210 L150 420Z", "#fff") + P("M-74 168 L74 168 L96 420 L-96 420Z", pink) + R(-30, 84, 60, 70, "#b57850") + C(0, 20, 84, "#c98a5e") + C(-84, 24, 15, "#c98a5e") + C(84, 24, 15, "#c98a5e")
      + C(-30, 6, 8, ink) + C(30, 6, 8, ink) + ln("M-46 -18 Q-30 -28 -14 -18 M14 -18 Q30 -28 46 -18", ink, 7) + C(0, 30, 15, "#b57850") + (talk ? E(0, 68, 17, 6 + 9 * Math.abs(S(t * 13)), "#7d0c1e") : ln("M-16 66 Q0 76 16 66", ink, 5)) + P("M0 42 C-20 34 -56 40 -66 62 C-40 60 -18 62 0 52 C18 62 40 60 66 62 C56 40 20 34 0 42Z", ink)
      + P("M-78 -38 L-66 -96 L66 -96 L78 -38Z", "#fff") + R(-80, -50, 160, 17, pink, 4);
    const street = R(0, 0, 540, 960, "#8fdcef") + C(440, 130, 54, "#ffe27a") + [[90, 150, 1], [330, 230, .7]].map(([x, y, k]) => g(x + S(t * .4) * 12, y, k, E(0, 0, 62, 22, "#fff") + C(-20, -14, 26, "#fff") + C(18, -18, 32, "#fff"))).join("")
      + g(112, 610, 1.1, P("M-7 0 L-26 -300 L26 -300 L7 0Z", "#6fb8cf") + E(0, -312, 60, 13, "#6fb8cf") + P("M-34 -322 L34 -322 L9 -346 L-9 -346Z", "#6fb8cf") + R(-2, -400, 4, 56, "#6fb8cf"))
      + [[0, 440, 90], [180, 400, 80], [262, 470, 96], [360, 380, 80], [442, 450, 98]].map(([x, y, w], i) => R(x, y, w, 300, i % 2 ? "#5aa9c4" : "#67b3cb")).join("") + R(0, 690, 540, 270, "#d9c7ad") + R(0, 690, 540, 14, "#bfa98a");
    const brolly = (x, y) => g(x, y, 1, R(-5, 0, 10, 330, "#7a5c3e") + [0, 1, 2, 3, 4, 5].map(i => P(`M0 -96 Q${-190 + i * 63} -70 ${-195 + i * 65} 6 Q${-162 + i * 65} 22 ${-130 + i * 65} 6 Q${-127 + i * 63} -70 0 -96Z`, i % 2 ? cream : pink)).join("") + C(0, -98, 8, mus));
    const sizes = ["3\"", "6\"", "12\""];
    const cap = (y, px, c, h, at, x = "") => box(26, y, 488, `text-align:center;transform:scale(${back(k(t, at, at + .26))});font:900 ${px}px/1.1 'Inter Display';color:${c};${x}`, h);
    const tag = (txt, bg = ink, fg = "#fff") => `<span style="display:inline-block;background:${bg};color:${fg};border-radius:18px;padding:13px 24px">${txt}</span>`;
    let s = "", h = "";
    if (t < 4.5) { // the stand
      const wx = -150 + 268 * eo(k(t, .2, 1.3)), hop = Math.abs(S(t * 9)) * 9 * (t < 1.3 ? 1 : 0);
      s = street + brolly(366, 300) + g(372, 480, .78, vendor()) + R(212, 640, 316, 210, pink, 14) + R(212, 640, 316, 34, cream, 10) + [0, 1, 2, 3].map(i => R(232 + i * 76, 690, 38, 146, "#ff7fa6", 6)).join("") + C(262, 862, 40, ink) + C(262, 862, 17, cream) + C(478, 862, 40, ink) + C(478, 862, 17, cream)
        + [[268, 44, 22], [322, 72, 24], [404, 118, 27]].map(([x, L, H]) => g(x, 614, 1, dog(L, H))).join("") + R(268, 708, 204, 60, cream, 10) + `<text x="370" y="750" text-anchor="middle" font-family="Inter Display" font-weight="900" font-size="34" fill="${ink}">HOT DOGS</text>` + g(wx, 660 - hop, .92, woman({ look: [6, 2], mouth: "smile" }));
      h = cap(64, 50, "#fff", tag("Which size would<br>you pick? 🌭"), 0);
    } else if (t < 6.7) { // the question
      s = R(0, 0, 540, 960, mus) + [...Array(12)].map((_, i) => C(40 + (i % 4) * 155, 90 + Math.floor(i / 4) * 330, 46, "#ffcf33")).join("") + g(270, 600, 1.75, vendor(1)) + P("M210 330 L262 426 L292 330Z", "#fff");
      h = cap(150, 50, ink, `<div style="background:#fff;border-radius:34px;padding:34px 22px">“What size<br>would you like?”</div>`, 4.5);
    } else if (t < 12) { // small, regular, and...
      const big = t >= 9.3, n = t < 7.95 ? 0 : t < 9.3 ? 1 : 2, L = t - 9.3, sh = big && L < .5 ? S(t * 90) * 6 : 0;
      s = R(0, 0, 540, 960, big ? "#3b1c6b" : "#ffb4a2") + (big ? [...Array(18)].map((_, i) => { const q = i * Math.PI / 9 + t * .35; return P(`M270 700 L${270 + 900 * Math.cos(q)} ${700 + 900 * S(q)} L${270 + 900 * Math.cos(q + .17)} ${700 + 900 * S(q + .17)}Z`, "#53309a"); }).join("") : "")
        + g(270 + sh, 350, 1.12, woman(big ? { mouth: "o", wide: 1.35, brow: 16, look: [S(t * 3) * 7, 7], blush: .8 } : n ? { mouth: "hm", look: [0, 7], brow: 3 } : { mouth: "meh", look: [-7, 7], brow: -4, tilt: -4 }))
        + R(0, 590, 540, 370, teal) + R(0, 590, 540, 20, "#14776c") + (big ? g(20, 690, 1 + .015 * S(t * 12), dog(500 * back(k(L, 0, .4)) + .1 > 90 ? 500 * back(k(L, 0, .4)) : 90, 104)) + [[70, 660], [470, 640], [250, 640], [420, 850], [110, 860]].map(([x, y], i) => g(x, y, .5 + .5 * Math.abs(S(t * 5 + i)), P("M0 -22 L6 -6 L22 0 L6 6 L0 22 L-6 6 L-22 0 L-6 -6Z", "#fff4b8"))).join("")
          : g(270 - [62, 125][n], 700 - 10 * Math.abs(S(t * 6)), 1, dog([125, 250][n], 66)));
      h = (big ? cap(60, 54, "#ffe27a", "Ohhh my.", 9.75) : "") + cap(850, 42, "#fff", tag(`${["Small", "Regular", "FOOTLONG"][n]} · ${sizes[n]}`, big ? pink : ink), [6.8, 8.05, 9.5][n]);
    } else if (t < 14) { // her eyes
      const z = 2.5 + (t - 12) * .12, d = g(-9, -4, .05, dog(360, 110));
      s = R(0, 0, 540, 960, "#ff8fab") + g(270, 480, z, woman({ mouth: "smile", wide: 1.3, brow: 14, blush: .9 }) + [-35, 35].map(x => g(x, -6, 1, C(0, 0, 16, "#2f7d5b") + C(0, 0, 13, "#111") + d + C(6, -8, 3, "#fff"))).join(""));
      h = cap(50, 50, "#fff", tag("Does size matter?"), 12);
    } else if (t < 18.3) { // in the app
      const L = t - 14, n = 6 + 3 * eo(k(L, .9, 2.1)) + 0, u = 27;
      s = R(0, 0, 540, 960, "#14100a") + R(70, 300, 400, 640, "#26211a", 50) + R(82, 312, 376, 640, "#0d0b08", 40) + `<text x="270" y="392" text-anchor="middle" font-family="Georgia,serif" font-weight="800" font-size="29" fill="#f4efe6">How was the date?</text>` + R(104, 430, 332, 236, "#1e1a14", 22) + g(110, 480, 1, dog(n * u, 56))
        + [...Array(13)].map((_, i) => R(110 + i * u - 1, 572, 2.5, i % 3 ? 10 : 18, "#8b8478") + (i % 3 ? "" : `<text x="${110 + i * u}" y="612" text-anchor="middle" font-family="Inter" font-weight="700" font-size="15" fill="#c9c0b0">${i}"</text>`)).join("") + `<text x="270" y="650" text-anchor="middle" font-family="Georgia,serif" font-weight="800" font-size="27" fill="#f5d67b">${Math.round(n)} inches</text>`
        + R(112, 716, 316, 12, "#e6b800", 6) + C(270 + (n - 6) * 50, 722, 21, "#f4efe6") + `<text x="112" y="774" font-family="Inter" font-size="17" fill="#8b8478">Bad date</text><text x="428" y="774" text-anchor="end" font-family="Inter" font-size="17" fill="#8b8478">Great date</text>` + R(104, 806, 332, 64, "#e6b800", 18) + `<text x="270" y="847" text-anchor="middle" font-family="Inter" font-weight="800" font-size="23" fill="#1a1407">Save</text>`;
      h = cap(60, 38, "#f5d67b", "At Auction Baby,", 14.1) + cap(112, 54, "#fff", "size is the name<br>of the game.", 15.2);
    } else { // end card
      const b = Math.abs(S(t * 5)) * 12;
      s = R(0, 0, 540, 960, pink) + [...Array(40)].map((_, i) => R((i * 137) % 540, ((i * 211 + t * 190) % 1010) - 30, 12, 22, [mus, cream, teal, "#3b1c6b"][i % 4], 4)).join("") + g(270, 640 - b, 1, woman({ mouth: "smile", brow: 9, blush: .7 })) + ln(`M-10 ${900 - b} Q70 ${880 - b} 92 ${808 - b} M550 ${900 - b} Q470 ${880 - b} 448 ${808 - b}`, sk, 44) + g(20, 752 - b, 1, dog(500, 92)) + [[92, 842], [448, 842]].map(([x, y]) => R(x - 30, y - 34 - b, 60, 30, sk, 15)).join("");
      h = cap(64, 66, "#fff", "Auction Baby", 18.3, "white-space:nowrap;text-shadow:0 5px 0 " + ink) + cap(152, 36, ink, tag("Free on Google Play", "#fff", ink), 18.8) + cap(246, 38, "#fff", "Comment your pick:<br>3, 6 or 12 inches?", 19.4, "text-shadow:0 3px 0 " + ink) + box(0, 908, 540, "text-align:center;font:700 19px Inter;color:#fff", `<span style="background:${ink};border-radius:14px;padding:8px 18px">18+ · Rate the date, not the man</span>`);
    }
    return `<svg width="540" height="960" viewBox="0 0 540 960" style="position:absolute;inset:0">${s}</svg>` + h;
  };
  window.V = V; window.draw = (id, t) => { document.body.innerHTML = V[id](t); };
}

const LIST = [["D01", "chat-skit", 12, 11], ["D02", "legal-pad", 12, 8.5], ["D03", "stop-swiping", 11.4, 4.6], ["D04", "seattle-nye", 11, 8], ["D05", "receipt", 12, 9.8], ["D06", "this-or-that", 12, 1], ["D07", "date-map", 11.5, 6.8], ["D08", "burnout-meter", 12, 7], ["E01", "nature-doc", 14.2, 11], ["E02", "blind-rank", 13.4, 0.9], ["E03", "tier-list", 12.6, 9.5], ["E04", "lobster-salad", 13.6, 1], ["F01", "roommate-mystery", 25, 1], ["F02", "waiter-mystery", 25, 0.8], ["G01", "man-that-excites", 19, 11.5], ["H01", "size-matters", 16, 12.2], ["H02", "hot-dog-stand", 22.2, 10.6]];
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await chromium.launch(), page = await (await b.newContext({ deviceScaleFactor: 2, viewport: { width: 540, height: 960 } })).newPage();
  page.on("pageerror", e => { console.error(e.message); process.exitCode = 1; });
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box;margin:0;padding:0}body{width:540px;height:960px;overflow:hidden;position:relative;background:#fff}</style><body></body>`);
  await page.evaluate(`(${pageCode})()`);
  for (const [id, slug, dur, cover] of LIST) {
    if (ONLY && ONLY !== id) continue;
    const wav = path.join(OUT, id + ".wav"), file = path.join(OUT, `${id}-${slug}.mp4`);
    execFileSync("python3", [path.join(__dirname, "diverse_audio.py"), id, String(dur), wav]);
    const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(FPS), "-i", "-", "-i", wav, "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", file], { stdio: ["pipe", "inherit", "inherit"] });
    const done = new Promise((r, j) => ff.on("close", c => c ? j(new Error("ffmpeg " + c)) : r()));
    for (let i = 0; i < Math.round(dur * FPS); i++) {
      await page.evaluate(([id, t]) => draw(id, t), [id, i / FPS]);
      if (!ff.stdin.write(await page.screenshot({ type: "jpeg", quality: 92 }))) await new Promise(r => ff.stdin.once("drain", r));
    }
    ff.stdin.end(); await done; fs.unlinkSync(wav); console.log(id, dur + "s cover", cover);
  }
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
