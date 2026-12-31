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
  window.V = V; window.draw = (id, t) => { document.body.innerHTML = V[id](t); };
}

const LIST = [["D01", "chat-skit", 12, 11], ["D02", "legal-pad", 12, 8.5], ["D03", "stop-swiping", 11.4, 4.6], ["D04", "seattle-nye", 11, 8], ["D05", "receipt", 12, 9.8], ["D06", "this-or-that", 12, 1], ["D07", "date-map", 11.5, 6.8], ["D08", "burnout-meter", 12, 7], ["E01", "nature-doc", 14.2, 11], ["E02", "blind-rank", 13.4, 0.9], ["E03", "tier-list", 12.6, 9.5], ["E04", "lobster-salad", 13.6, 1], ["F01", "roommate-mystery", 25, 1], ["F02", "waiter-mystery", 25, 0.8]];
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
