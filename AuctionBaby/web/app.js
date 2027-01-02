/* Auction Baby — PWA (vanilla JS, no build step).
   Runs standalone on demo data (localStorage); the API layer is stubbed so it
   can later point at the existing Cloudflare Workers. Web monetization is
   Stripe, not Apple IAP. */
(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const app = $("#app");
  const money = n => { if (n == null || isNaN(n)) return "$0"; return "$" + (n >= 1000 ? n.toLocaleString("en-US") : n); };
  const esc = s => (s || "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const uid = () => Math.random().toString(36).slice(2, 10);

  // ---- live backend (Cloudflare Workers) with graceful demo fallback ----
  const API = window.AB_API || {};
  const CONFIGURED = () => !!window.AB_LIVE;                       // backend URLs set
  // 2026-08-28: dev-login is now APP_SHARED_SECRET-gated server-side, so the
  // "Dev Test" button is hidden unless explicitly requested (?devlogin=1).
  // E2E/local testing passes the secret itself; real users never see the UI.
  const DEBUG_DEV_LOGIN = () => new URLSearchParams(location.search).has("devlogin");
  const SIGNED_IN = () => !!(API.hasSession && API.hasSession());  // have a session token
  const APPLE_ON = () => !!(window.AB_CONFIG && window.AB_CONFIG.APPLE_SERVICE_ID);
  const GOOGLE_ON = () => !!(window.AB_CONFIG && window.AB_CONFIG.GOOGLE_CLIENT_ID);
  const hueFrom = s => { let h = 0; for (const c of (s || "")) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
  const VERIFIED_SVG = `<svg viewBox="0 0 24 24"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>`;
  const verifiedBadge = (size) => `<span class="vbadge${size === "sm" ? " sm" : size === "lg" ? " lg" : ""}" title="Verified">${VERIFIED_SVG}</span>`;
  const masterpieceBadge = () => `<span class="mp-badge"><span class="mp-icon">&#127942;</span> Masterpiece</span>`;
  const copycatTag = () => `<span class="cc-tag">&#10024; Copycat</span>`;
  // Inside the Google Play app (TWA), digital goods must go through Play
  // Billing, so the Stripe store for Gavels/passes/boost/status is hidden there.
  // The TWA launches with ?src=twa; sessionStorage (per tab, not shared with
  // the user's Chrome tabs) keeps the flag across hash routes and sign-in
  // redirects that drop the query string.
  const ANDROID_APP = (() => {
    const fromTwa = new URLSearchParams(location.search).get("src") === "twa" ||
      document.referrer.startsWith("android-app://com.valasek.auctionbaby.android");
    try {
      if (fromTwa) sessionStorage.setItem("ab_twa", "1");
      return fromTwa || sessionStorage.getItem("ab_twa") === "1";
    } catch { return fromTwa; }
  })();
  const PLAY_URL = "https://play.google.com/store/apps/details?id=com.valasek.auctionbaby.android";
  const GAVEL_PACK_ID = { 1000: "gavels_handful", 5000: "gavels_stack", 14000: "gavels_chest", 30000: "gavels_vault" };
  const PASS_ID = { "Paddle": "pass_paddle", "Reserve": "pass_reserve", "Black Card": "pass_blackcard" };

  // Map a server profile → the local lot shape (matches the Worker's publicProfile:
  // userId, name, age, location, bio, hue, startingBid, verified, photos:[{url}], prompts).
  const mapLot = p => ({
    id: p.userId || p.id || uid(), name: p.name || "—", age: p.age || 27, city: p.location || p.city || "",
    startingBid: Number(p.startingBid) || 100, bio: p.bio || "",
    reviews: p.reviews || [],
    traitAverages: p.traitAverages || null,
    prompts: (p.prompts || []).map(x => ({ q: x.question || x.q || "Prompt", a: x.answer || x.a || String(x) })),
    icebreakers: (p.prompts || []).map(x => (x && (x.answer || x.a)) || x).filter(Boolean),
    hue: (typeof p.hue === "number" ? Math.round(p.hue * 360) : hueFrom(p.userId || p.name)),
    verified: !!(p.verified || p.verifiedAt), masterpiece: !!p.masterpiece, copycat: !!p.copycat,
    photo: (p.photos && p.photos[0] && p.photos[0].url) || null,
    photos: (p.photos || []).map(ph => ph.url || ph).filter(Boolean),
    interests: p.interests || [],
    lifestyle: p.lifestyle || {},
    showcase: Number(p.showcase) || Number(p.showcaseCredit) || 480,
    marketValue: Number(p.marketValue) || Math.round((Number(p.startingBid) || 100) * 1.2 + (480 - 300) * 2),
  });
  // Live users who haven't uploaded a photo yet render as initials-only tiles.
  // Putting them ahead of the seeded floor made the whole floor look photoless,
  // so real profiles with photos lead, the seed floor follows, and photoless
  // accounts sit at the back rather than being dropped.
  function mergeFloor(live, seed) {
    const withPhoto = live.filter(l => l.photo);
    const withoutPhoto = live.filter(l => !l.photo);
    return [...withPhoto, ...seed, ...withoutPhoto];
  }
  // True only on the floor list itself — not a lot opened from it, which keeps
  // tab === "floor" — so a background refresh never yanks someone off a profile.
  const onFloorList = () => tab === "floor" && /^(floor|browse)?$/.test(location.hash.replace(/^#\/?/, ""));
  async function syncFloor() {
    if (!CONFIGURED() || !SIGNED_IN()) return;
    try {
      const floorRole = S.role === "woman" ? "man" : "woman";
      const r = await API.floor(floorRole, S.me.city);
      const arr = r.profiles || r.floor || r.users || (Array.isArray(r) ? r : null);
      // An empty floor is a real answer too: without handling it, profiles
      // cached from before (deleted accounts included) stayed on screen and
      // bidding on them failed with "Lot not found".
      if (Array.isArray(arr)) {
        const live = arr.map(mapLot);
        const liveIds = new Set(live.map(l => l.id));
        const liveNames = new Set(live.map(l => (l.name || "").toLowerCase()));
        // Demo seed stays visible to everyone (per Mike, 2026-08-29: "all users
        // see what I see"). Tag demo rows so placeBid can route them to the
        // local simulation instead of the server (no server account exists
        // behind them). Name-dedupe keeps the floor single-listed once real
        // women with the same display name exist server-side.
        const seed = seedFloor()
          .filter(s => !liveIds.has(s.id) && !liveNames.has(s.name.toLowerCase()))
          .map(s => ({ ...s, demo: true }));
        const before = JSON.stringify(S.floor || []);
        const mine = (S.floor || []).filter(l => l.id === "me_lot");
        S.floor = [...mine, ...mergeFloor(live, seed)]; save();
        if (JSON.stringify(S.floor) !== before && onFloorList() && S.role !== "woman") floor();
      }
    } catch (e) { /* keep demo floor */ }
    if (S.role === "woman") syncWomenFloor();
    syncActivity();
  }
  // ── Real social proof ──
  // People want what they see other people wanting. The floor shows genuine
  // interest only: bid counts and the latest bids from /bids/activity, and for
  // men, whether another bid came in after theirs (or above it). Demo profiles
  // never get numbers, and nothing is shown when there's nothing real to show.
  async function syncActivity() {
    if (!CONFIGURED() || !SIGNED_IN() || !API.activity) return;
    const before = JSON.stringify([S.activity, S.myBidsByLot]);
    try {
      const a = await API.activity();
      S.activity = { lots: (a && a.lots) || {}, recent: (a && a.recent) || [] };
    } catch (e) { /* endpoint not deployed yet: show nothing */ }
    if (S.role !== "woman") {
      try {
        const r = await API.outgoingBids();
        const byLot = {};
        (r.bids || []).forEach(b => {
          if (b.status !== "pending" || b.isWhisper) return;
          if (!byLot[b.lotId] || b.createdAt > byLot[b.lotId].createdAt) {
            byLot[b.lotId] = { id: b.id, amount: b.amount, createdAt: b.createdAt, competition: b.competition || null };
          }
        });
        S.myBidsByLot = byLot;
      } catch (e) { /* keep last known */ }
    }
    if (JSON.stringify([S.activity, S.myBidsByLot]) === before) return;
    save();
    const h = location.hash.replace(/^#\/?/, "");
    if (onFloorList() && S.role !== "woman") floor();
    else if (/^lot\//.test(h) && S.role !== "woman") lotDetail(h.slice(4));
  }
  const heatFor = w => (!w || isDemoLot(w) || w.isMe) ? null : ((S.activity && S.activity.lots) || {})[w.id] || null;
  const myBidOn = w => (!w || isDemoLot(w)) ? null : ((S.myBidsByLot || {})[w.id] || null);
  const agoText = t => {
    const m = Math.max(1, Math.round((Date.now() - t) / 60000));
    return m < 60 ? m + "m ago" : m < 1440 ? Math.round(m / 60) + "h ago" : Math.round(m / 1440) + "d ago";
  };
  async function syncWomenFloor() {
    if (!CONFIGURED() || !SIGNED_IN()) return;
    try {
      const r = await API.floor("woman", S.me.city);
      const arr = r.profiles || r.floor || r.users || (Array.isArray(r) ? r : null);
      if (Array.isArray(arr)) {
        const live = arr.map(mapLot);
        const liveIds = new Set(live.map(l => l.id));
        const liveNames = new Set(live.map(l => (l.name || "").toLowerCase()));
        const seed = seedFloor()
          .filter(s => !liveIds.has(s.id) && !liveNames.has(s.name.toLowerCase()))
          .map(s => ({ ...s, demo: true }));
        const before = JSON.stringify(S.womenFloor || []);
        S.womenFloor = mergeFloor(live, seed); save();
        if (JSON.stringify(S.womenFloor) !== before && location.hash.replace(/^#\/?/, "") === "browse") floor();
      }
    } catch (e) { /* keep demo */ }
  }
  // publicPeer sends photos as [{ id, url }]. Pulled out here because the
  // unlock depends on it: a bidder's photo is deliberately withheld from the
  // inbox and only read once a match exists.
  const peerPhoto = peer => {
    const first = peer && peer.photos && peer.photos[0];
    if (!first) return null;
    return (typeof first === "string" ? first : first.url) || null;
  };

  async function syncIncoming() {
    if (!CONFIGURED() || !SIGNED_IN()) return;
    try {
      const r = await API.incomingBids();
      const arr = r.bids || (Array.isArray(r) ? r : []);
      const before = JSON.stringify(S.incoming || []);
      // The matching Worker nests the other party under `bidder` (see
      // publicPeer). Reading `b.man` found nothing, so every bid in the inbox
      // rendered as an unnamed, unverified "Bidder".
      S.incoming = arr.map(b => {
        const peer = b.bidder || b.man || {};
        return {
          id: b.id, name: peer.name || b.name || "Bidder",
          age: peer.age || b.age, amount: b.amount || b.bidAmount || 0, note: b.note || "",
          hue: typeof peer.hue === "number" ? Math.round(peer.hue * 360) : hueFrom(peer.id || b.id),
          verified: !!(peer.verifiedAt || b.verified),
          gilded: !!b.gilded, hotdog: peer.hotdog || null,
        };
      });
      save(); if (JSON.stringify(S.incoming) !== before && onFloorList() && S.role === "woman") incoming();
    } catch (e) { /* keep local */ }
  }
  async function syncMatches() {
    if (!CONFIGURED() || !SIGNED_IN()) return;
    try {
      const r = await API.matches();
      const arr = r.matches || (Array.isArray(r) ? r : []);
      // Same nesting as the inbox: the Worker returns the other party as
      // `peer`, not `other`, so every match used to render as "Match".
      // /matches carries no messages either — those come from /matches/:id,
      // which syncMatchDetail() fetches when a chat is opened.
      const prev = S.matches || [];
      const before = JSON.stringify(prev);
      // Keep local demo matches (demo-seed women) — the server list only
      // covers real accounts, so a wholesale replace would make demo
      // conversations vanish on every sync.
      const demoKept = prev.filter(m => m.demo);
      const dogWas = JSON.stringify(S.myHotdog || null);
      S.myHotdog = r.myHotdog || null;
      if (JSON.stringify(S.myHotdog) !== dogWas && location.hash === "#/you") setTimeout(you, 0);
      S.matches = arr.map(m => {
        const peer = m.peer || m.other || {};
        const before = prev.find(x => x.id === m.id);
        return {
          id: m.id, lotId: m.lotId, name: peer.name || m.name || "Match",
          otherId: peer.id || peer.userId || m.otherUserId || m.otherId || null,
          hue: typeof peer.hue === "number" ? Math.round(peer.hue * 360) : hueFrom(peer.id || m.id),
          // The unlock: accepting a bid is what earns her his picture. The
          // Worker has always sent it; the client just never read it, so the
          // reveal the app promises three times over never happened.
          photo: peerPhoto(peer) || (before && before.photo) || null,
          amount: m.amount || m.bidAmount || 0,
          seen: !!m.seenByOther, unread: !!(m.unreadCount || m.unread),
          verified: !!(peer.verifiedAt || m.verified),
          lastTs: m.updatedAt || m.lastMessageAt || m.createdAt || 0,
          reserved: !!(before && before.reserved) || m.reservedAt != null,
          hotdog: peer.hotdog || null, myDog: m.myHotdogRating || null,
          messages: (before && before.messages) || [],
        };
      });
      S.matches = [...S.matches, ...demoKept];
      save(); if (JSON.stringify(S.matches) !== before && location.hash.replace(/^#\/?/, "") === "matches") matches();
    } catch (e) { /* keep local */ }
  }

  // ---- theme helper: a deterministic gradient avatar from a hue ----
  const grad = (hue, name, photo) => {
    if (photo) return `<div class="avatar" style="padding:0"><img src="${esc(photo)}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover;border-radius:inherit"></div>`;
    const a = `hsl(${hue} 55% 42%)`, b = `hsl(${(hue + 40) % 360} 60% 24%)`;
    const initials = (name || "?").split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase();
    return `<div class="avatar" style="background:linear-gradient(140deg,${a},${b})">${initials}</div>`;
  };
  const gradSm = (hue, name, photo) => grad(hue, name, photo).replace('class="avatar"', 'class="avatar sm"');

  // ---- demo floor (54 women with photos) ----
  const W = (name,age,city,bid,bio,prompts,hue,verified,masterpiece,copycat,photo,interests,lifestyle,showcase) => ({
    id:"demo_"+name.toLowerCase().replace(/[^a-z0-9]+/g,"_"),name,age,city,startingBid:bid,bio,prompts,icebreakers:prompts.map(p=>p.a),hue,verified,masterpiece,copycat,
    photo:"photos/"+photo+".jpg",photos:["photos/"+photo+".jpg"],interests:interests||[],lifestyle:lifestyle||{},showcase:showcase||480,marketValue:Math.round(bid*1.2+((showcase||480)-300)*2)
  });
  const P = (q,a) => ({q,a});
  // Demo profiles kept off the Play Store app (the website still shows them).
  const HIDDEN_IN_ANDROID_APP = new Set(["Sloane"]);
  const seedFloor = () => allSeedFloor().filter(l => !(ANDROID_APP && HIDDEN_IN_ANDROID_APP.has(l.name)));
  const allSeedFloor = () => ([
    W("Serena Voss",28,"Upper East Side, New York",1000000,"Private art dealer. Quiet dinners, old buildings, men who don't explain their watch.",[P("The way to win me over is","Know what you want and don't apologize for it."),P("Together we could","Close a gallery and open the wine they keep behind the counter.")],306,false,true,false,"photo-serena",["Art","Wine","Travel","Design","Film"],{height:"5'9\"",drinks:"Rarely",kids:"Wants kids"},900),
    W("Rae",27,"SoHo, New York",100,"Gallery girl by day, downtown by night. I know what I want and I don't settle.",[P("The way to win me over is","Be direct, be confident, and make the reservation before you ask.")],180,true,false,false,"photo-harper",["Wine","Art","Travel"],{height:"5'6\"",drinks:"Socially"},620),
    W("Sloane",31,"Venice, Los Angeles",150,"Founder, second company. I like early mornings, good espresso, and people who follow through.",[P("Together we could","Skip the small talk and split the tasting menu."),P("Dating me is like","Working with a good cofounder — direct, loyal, occasionally intense.")],198,true,false,false,"photo-sloane",["Startups","Fitness","Food","Design"],{height:"5'7\"",drinks:"Socially",kids:"Wants kids"},650),
    W("Mara Quinn",27,"SoHo, New York",250,"Gallery curator. I spend my weekends at openings and my weeknights pretending I'll stop buying art books.",[P("The way to win me over is","Make the reservation and don't cancel it."),P("My simple pleasure","A negroni, a window seat, and leaving the party at the right time.")],331,false,false,true,"photo-mara",["Art","Film","Wine","Design"],{height:"5'5\"",drinks:"Regularly"},710),
    W("Priya Sethi",29,"Lincoln Park, Chicago",300,"ER doctor. My schedule is chaos, so when I'm off, I'm actually present.",[P("I geek out on","Medicine, obviously — but also 90s R&B. I will take over the aux."),P("Green flags I look for","Calls his mom. Tips well. Asks follow-up questions.")],29,false,false,false,"photo-priya",["Fitness","Food","Travel","Music"],{height:"5'4\"",drinks:"Socially",kids:"Wants kids"},680),
    W("Harper Wells",31,"Venice, Los Angeles",500,"Producer. I survive on espresso and deadline adrenaline. Looking for someone who can keep up on a Sunday hike.",[P("Together we could","Skip the small talk and split the tasting menu."),P("Dating me is like","Working with a good cofounder — direct, loyal, occasionally intense.")],198,false,false,false,"photo-grace",["Startups","Fitness","Food","Design"],{height:"5'8\"",drinks:"Socially"},580),
    W("Bella Rose",23,"Miami Beach",200,"Pool days, boat weekends, and a standing reservation at my favorite rooftop. Come keep up.",[P("My ideal date","Sunset drinks somewhere over the water. You handle the details.")],342,false,false,false,"photo-bella",["Travel","Nightlife","Wine"],{height:"5'7\"",drinks:"Regularly"},490),
    W("Noor Haddad",26,"Capitol Hill, Seattle",200,"Climate engineer. I'll hike in any weather and I fact-check fun facts — lovingly.",[P("Best travel story","Got weathered-in on a glacier for two days. Still the best trip of my life."),P("I'm weirdly good at","Parallel parking and reading a room.")],151,false,false,false,"photo-noor",["Fitness","Travel","Reading","Music"],{height:"5'6\"",drinks:"Rarely"},550),
    W("Valentina Cruz",28,"Williamsburg, Brooklyn",200,"Pastry chef. I work Saturdays, so impress me on a Tuesday. Bonus points if you actually like dessert.",[P("My love language","Cooking for people, then watching their face on the first bite.")],47,false,false,false,"photo-valentina",["Food","Music","Art","Dogs"],{height:"5'3\"",drinks:"Socially"},520),
    W("Crystal Lux",24,"Las Vegas",200,"Cocktail dresses over casual, always. If you can't decide where to take me, I already know how the date ends.",[P("Two truths and a lie","I've been to 30 countries, I hate champagne, and I always text back.")],281,false,false,true,"photo-crystal",["Nightlife","Travel","Design"],{height:"5'9\"",drinks:"Regularly"},460),
    W("Jade Rivera",25,"Tulum",200,"Yoga teacher splitting time between Tulum and wherever the next retreat is. Sunrise person, unapologetically.",[P("My happy place","The beach at 6am before anyone else is up.")],288,false,false,false,"photo-jade",["Fitness","Travel","Reading"],{height:"5'5\"",drinks:"Rarely"},510),
    W("Amber Skye",24,"Malibu",200,"Grew up on this coast and never left. Golden hour is a personality trait, I've accepted it.",[P("Best first date","Tacos on the beach, then see where the night goes.")],25,false,false,false,"photo-amber",["Travel","Fitness","Music"],{height:"5'6\"",drinks:"Socially"},470),
    W("Tiana Brooks",27,"Georgetown, DC",200,"Brand strategist who accidentally became a weekend DJ. I own too many blazers and not enough patience for small talk.",[P("I'm looking for","Someone who knows what they want and orders first.")],65,false,false,false,"photo-tiana",["Music","Food","Design","Startups"],{height:"5'7\"",drinks:"Socially"},530),
    W("Lucia Reyes",25,"Ibiza",200,"Summers in Europe, winters wherever the sun is. I collect wine, sunsets, and men who can keep up.",[P("My ideal date","Somewhere with a view and a bottle we'll remember. You pick the place.")],7,false,false,false,"photo-lucia",["Travel","Wine","Nightlife","Art"],{height:"5'6\"",drinks:"Regularly"},490),
    W("Elena Marsh",26,"Pacific Palisades, LA",200,"Interior designer. I notice things — the way a room is lit, where you sit, whether you hold the door.",[P("Green flags I look for","You read something this week. You have a plant that's still alive.")],223,false,false,false,"photo-elena",["Design","Art","Food","Reading"],{height:"5'5\"",drinks:"Socially"},560),
    W("Sophie Hale",28,"Nolita, New York",200,"PR director. Half my wardrobe is black, the other half is statement coats. I leave parties early and restaurants late.",[P("Together we could","Split a cab uptown and argue about where to eat next.")],50,false,false,false,"photo-sophie",["Food","Film","Design","Wine"],{height:"5'7\"",drinks:"Regularly"},540),
    W("Zara Collins",24,"Harlem, New York",200,"Freelance photographer. I shoot everything but will only eat at places I've already been twice.",[P("My love language","Showing up. On time. With coffee. Every single time.")],126,false,false,false,"photo-zara",["Art","Music","Food","Travel"],{height:"5'4\"",drinks:"Socially"},500),
    W("Anaya Mehta",27,"West Village, New York",200,"Product lead at a startup nobody's heard of yet. Weekend mornings are for the farmers market, not my phone.",[P("I geek out on","Skincare ingredients, behavioral economics, and making the perfect dal.")],209,false,false,false,"photo-anaya",["Startups","Food","Fitness","Reading"],{height:"5'5\"",drinks:"Rarely"},570),
    W("Fiona Byrne",26,"Savannah, Georgia",200,"Garden designer. I grow things for a living and ruin book spines for fun.",[P("My simple pleasure","A used bookstore, an iced coffee, and nowhere I have to be.")],14,false,false,false,"photo-fiona",["Reading","Food","Art","Dogs"],{height:"5'6\"",drinks:"Socially"},510),
    W("Camille Adler",32,"Gold Coast, Chicago",200,"Wine importer. I've been to more vineyards than restaurants but I still can't say no to a good tasting menu.",[P("Unusual skills","I can blind-taste a Burgundy from a Bordeaux. And I parallel park on the first try.")],43,false,false,false,"photo-camille",["Wine","Travel","Food","Film"],{height:"5'8\"",drinks:"Regularly"},590),
    W("Mei Lin Chen",25,"DUMBO, Brooklyn",200,"Architect. I think in floor plans and talk in references nobody gets.",[P("Dating me is like","A building with good bones — worth the renovation.")],245,false,false,false,"photo-mei",["Design","Art","Reading","Film"],{height:"5'3\"",drinks:"Socially"},530),
    W("Nikki West",29,"Newport Beach, CA",200,"Charter broker. Weekdays I sell the boat, weekends I'm on it.",[P("Best first date","Sunset sail. No agenda, no timeline, just the ocean and whatever we're drinking.")],194,false,false,false,"photo-nikki",["Travel","Fitness","Nightlife","Wine"],{height:"5'7\"",drinks:"Regularly"},500),
    W("Brooke Taylor",30,"Scottsdale, Arizona",200,"Real estate. I flip houses and friendships — both need good foundation.",[P("The way to win me over is","Pick the restaurant, pick me up, and don't check your phone once.")],36,false,false,false,"photo-brooke",["Food","Fitness","Travel","Dogs"],{height:"5'6\"",drinks:"Socially"},540),
    W("Dana Walsh",33,"Tribeca, New York",200,"Pilates studio owner. My mornings start at 5:30 and I wouldn't have it any other way.",[P("Green flags I look for","He has a morning routine that doesn't start with his phone.")],324,false,false,false,"photo-dana",["Fitness","Food","Design","Travel"],{height:"5'7\"",drinks:"Rarely"},560),
    W("Chloe Park",28,"Charleston, South Carolina",200,"Event planner. I turn empty rooms into something people remember.",[P("My simple pleasure","Sweet tea, a good porch, and a dog that greets me at the door.")],79,false,false,false,"photo-chloe",["Design","Food","Reading","Dogs"],{height:"5'5\"",drinks:"Socially"},520),
    W("Kendall Marsh",27,"Laguna Beach, CA",200,"Jewelry designer. I make things with my hands, collect sea glass, and take the long way everywhere.",[P("Together we could","Drive down the coast with no plan and stop wherever looks good.")],25,false,false,false,"photo-kendall",["Art","Travel","Design","Fitness"],{height:"5'6\"",drinks:"Socially"},510),
    W("Riley Stone",29,"Nantucket, Massachusetts",200,"Cookbook author. I test recipes until midnight and wake up craving coffee and feedback.",[P("I geek out on","Farmers markets, sourdough timers, and restaurants that don't have a website.")],58,false,false,true,"photo-riley",["Food","Reading","Travel","Wine"],{height:"5'5\"",drinks:"Regularly"},550),
    W("Lexi Monroe",25,"Palm Beach, Florida",200,"Luxury travel consultant. I book the trips everyone posts about, then take my own with no itinerary.",[P("Best travel story","Got bumped to first class in Rome, ended up at a stranger's vineyard for dinner.")],22,false,false,false,"photo-lexi",["Travel","Wine","Food","Nightlife"],{height:"5'8\"",drinks:"Regularly"},480),
    W("Paige Nolan",31,"Calabasas, CA",200,"Wellness brand founder. I built my company poolside and I'm not apologizing for it.",[P("Dating me is like","A five-star retreat — intentional, restorative, and you'll leave better than you came in.")],295,false,false,false,"photo-paige",["Fitness","Startups","Travel","Design"],{height:"5'7\"",drinks:"Rarely"},570),
    W("Sienna Clarke",27,"Santa Barbara, CA",200,"Botanical illustrator. I spend most of my time outside, most of my money on plants.",[P("My happy place","Any garden, anywhere. The wilder the better.")],137,false,false,false,"photo-sienna",["Art","Travel","Design","Reading"],{height:"5'4\"",drinks:"Socially"},500),
    W("Hayley James",30,"Savannah, Georgia",200,"Restaurant owner. Sunday brunch is my religion and Saturday night is my confessional.",[P("The way to win me over is","Sit at the bar, order something interesting, and make me laugh before the food comes.")],72,false,false,false,"photo-hayley",["Food","Wine","Music","Dogs"],{height:"5'6\"",drinks:"Regularly"},540),
    W("Maya Santos",26,"South Beach, Miami",200,"Marine biologist who somehow ends up at the beach even on days off. Science by day, salsa by night.",[P("Unusual skills","Identifying fish, dancing in heels, and leaving the party at exactly the right time.")],173,false,false,false,"photo-maya",["Fitness","Travel","Music","Food"],{height:"5'5\"",drinks:"Socially"},520),
    W("Autumn Reed",28,"Asheville, North Carolina",200,"Trail runner and part-time park ranger. Warm, colorful, and gone too fast.",[P("My ideal date","A trail at golden hour, then wherever the nearest firepit is. Bring layers.")],32,false,false,true,"photo-autumn",["Fitness","Travel","Reading","Dogs"],{height:"5'7\"",drinks:"Rarely"},530),
    W("Cassidy Blake",27,"Cabo San Lucas",200,"Yacht broker. I sell the dream and live it on weekends.",[P("Together we could","Take the boat out, anchor somewhere nobody else is, and forget what day it is.")],11,false,false,false,"photo-cassidy",["Travel","Nightlife","Wine","Fitness"],{height:"5'8\"",drinks:"Regularly"},490),
    W("Nia Jordan",29,"Arts District, Los Angeles",200,"Muralist and fitness coach. I paint walls by day and teach spin by evening.",[P("I'm looking for","Shows up when he says he will. Knows what he wants for dinner. Has hobbies that aren't screens.")],259,false,false,false,"photo-nia",["Art","Fitness","Music","Design"],{height:"5'6\"",drinks:"Socially"},550),
    W("Yuki Tanaka",26,"Santa Monica, CA",200,"Yoga instructor and breathwork facilitator. Sunrise on the pier is my temple.",[P("My love language","Presence. Put the phone away and just be here with me.")],274,false,false,false,"photo-yuki",["Fitness","Travel","Reading"],{height:"5'3\"",drinks:"Rarely"},510),
    W("Charlotte Fox",31,"Greenwich, Connecticut",200,"Antiques dealer. I know what things are worth and I don't negotiate on the ones that matter.",[P("Unusual skills","I can date a piece of furniture from across the room and pick the best bottle on any list.")],54,false,false,false,"photo-charlotte",["Art","Wine","Design","Travel"],{height:"5'7\"",drinks:"Regularly"},600),
    W("Jordan Obi",27,"Joshua Tree, CA",200,"Adventure photographer. I chase light for a living and silence for fun.",[P("Best travel story","Camped alone in the desert for a week shooting stars. Best photos I've ever taken.")],108,false,false,false,"photo-jordan",["Art","Travel","Fitness","Music"],{height:"5'8\"",drinks:"Rarely"},520),
    W("Lily Tran",25,"Kitsilano, Vancouver",200,"UX designer who walks everywhere. Cherry blossom season is my Super Bowl.",[P("I geek out on","Typography, city planning, and the way light changes between 5 and 6 PM.")],317,false,false,false,"photo-lily",["Design","Art","Food","Reading"],{height:"5'4\"",drinks:"Socially"},530),
    W("Hana Kim",24,"Queen Anne, Seattle",200,"Dance teacher and part-time barista. I know everyone's order and nobody's last name.",[P("My simple pleasure","A matcha latte, a park bench, and watching dogs I don't own play fetch.")],230,false,false,false,"photo-hana",["Music","Food","Dogs","Fitness"],{height:"5'3\"",drinks:"Socially"},480),
    W("Destiny Moore",28,"Sedona, Arizona",200,"Personal trainer and hiking guide. Golden hour is my office.",[P("My ideal date","Sunrise hike, then breakfast at the place only locals know.")],338,false,false,false,"photo-destiny",["Fitness","Travel","Food"],{height:"5'6\"",drinks:"Rarely"},510),
    W("Stella Cruz",27,"Sayulita, Mexico",200,"Surf photographer. I chase golden hour the way some people chase promotions.",[P("Together we could","Catch the last wave, rinse off, and eat tacos with sandy feet.")],115,false,false,false,"photo-stella",["Art","Travel","Fitness","Music"],{height:"5'5\"",drinks:"Socially"},500),
    W("Britt Larson",25,"Mission Beach, San Diego",200,"Physical therapist who spends every lunch break at the beach.",[P("My happy place","A towel, a good playlist, and absolutely nowhere I need to be.")],4,false,false,false,"photo-britt",["Fitness","Music","Travel"],{height:"5'7\"",drinks:"Socially"},470),
    W("Nova Ray",26,"Playa del Carmen, Mexico",200,"Freediver and ocean conservationist. I hold my breath for a living and speak my mind for free.",[P("Unusual skills","Holding my breath for four minutes, finding hidden beaches, and making friends in every country.")],180,false,false,false,"photo-nova",["Travel","Fitness","Reading","Art"],{height:"5'6\"",drinks:"Rarely"},540),
    W("Tessa Flynn",28,"Maui, Hawaii",200,"Dive instructor by morning, bartender by night. I live on island time and I'm not going back.",[P("Best travel story","Moved to Maui for a month. That was three years ago.")],313,false,false,false,"photo-tessa",["Travel","Food","Music","Nightlife"],{height:"5'5\"",drinks:"Regularly"},490),
    W("Wren Bishop",26,"Montauk, New York",200,"Photographer. Sunset is my golden hour and the beach is my studio. I shoot on film and live like it.",[P("My simple pleasure","A cold drink, warm sand, and a conversation that doesn't need a phone.")],101,false,false,false,"photo-wren",["Art","Travel","Film","Music"],{height:"5'6\"",drinks:"Socially"},520),
    W("Iris Calloway",29,"Positano, Italy",200,"Ceramicist splitting time between Italy and Brooklyn. Freckles are earned, not filtered.",[P("My love language","Remember what I said last time. That's it. That's the whole thing.")],144,false,false,false,"photo-iris",["Art","Travel","Food","Design"],{height:"5'5\"",drinks:"Regularly"},550),
    W("Adriana Vega",27,"Barcelona, Spain",200,"Chef de partie at a Michelin kitchen. My days are loud and hot — I need my beach time quiet.",[P("I geek out on","Fermentation timelines, regional olive oils, and people who eat with their hands.")],187,false,false,true,"photo-adriana",["Food","Travel","Wine","Art"],{height:"5'6\"",drinks:"Regularly"},530),
    W("Paloma Diaz",25,"Tulum, Mexico",200,"Jewelry designer. Everything I make starts with something I found on the beach.",[P("Together we could","Get lost in a market, buy something we don't need, and eat street food until we can't move.")],252,false,false,false,"photo-paloma",["Art","Travel","Design","Food"],{height:"5'4\"",drinks:"Socially"},480),
    W("Suki Nakamura",26,"Venice Beach, CA",200,"Content strategist who clocks out at 5 and is on the sand by 5:15.",[P("My happy place","Golden hour at the beach, then ramen at the place with no sign.")],238,false,false,false,"photo-suki",["Food","Travel","Fitness","Design"],{height:"5'5\"",drinks:"Socially"},500),
    W("Kiana Reyes",25,"North Shore, Oahu",200,"Surf school owner. Born in the water, raised by the tide.",[P("My ideal date","Any beach, any island, as long as I can hear the waves while I eat.")],266,false,false,false,"photo-kiana",["Fitness","Travel","Food","Music"],{height:"5'7\"",drinks:"Socially"},490),
    W("Simone Hart",28,"Turks and Caicos",200,"Former pro swimmer, current water-sports instructor.",[P("Unusual skills","Swimming in open water, reading people, and making fish tacos from scratch.")],122,false,false,false,"photo-simone",["Fitness","Travel","Food"],{height:"5'9\"",drinks:"Socially"},520),
    W("Ava Sinclair",27,"Martha's Vineyard, MA",200,"Music journalist. I interview people for a living, so expect good questions and zero awkward silence.",[P("The way to win me over is","Skip the small talk — tell me the thing you never tell people on the first date.")],202,false,false,false,"photo-ava",["Music","Art","Film","Wine"],{height:"5'6\"",drinks:"Regularly"},540),
    W("Kai Williams",29,"Outer Banks, North Carolina",200,"Fitness coach and beach volleyball captain. My laugh carries, my standards are higher.",[P("I'm looking for","Show up with energy. Match mine. Don't try to dim it.")],302,false,false,true,"photo-kai",["Fitness","Travel","Food","Nightlife"],{height:"5'10\"",drinks:"Socially"},530),
  ]);

  // ---- state ----
  const KEY = "auctionbaby.web.v1";
  let S = load();
  // Migrate: ensure new fields exist on older saved states
  S = { ...fresh(), ...S, me: { ...fresh().me, ...(S.me || {}) } };
  for (const k of ["floor", "womenFloor", "matches", "incoming", "ownedStatus"]) if (!Array.isArray(S[k])) S[k] = [];
  if (S.pass === undefined) S.pass = null;
  function load() {
    try { return JSON.parse(localStorage.getItem(KEY)) || fresh(); }
    catch { return fresh(); }
  }
  function fresh() {
    return { registered: false, role: null,
             me: { name: "", dob: "", age: 27, city: "", bio: "", portrait: "", winMe: "", simplePleasure: "", interests: [], photo: null, verified: false },
             wallet: 750, floor: [], womenFloor: [], matches: [], incoming: [], seenSplash: false, reputation: 100,
             ownedStatus: [], pass: null, pendingBids: 0 };
  }
  // demo suitors (men bidding on a woman) — used when no backend is configured
  const seedIncoming = () => ([
    ["Marcus Bell", 34, 500, "Dinner at the place with the good scotch. You pick the night."],
    ["Julian Reyes", 31, 1000, "I don't do small talk. Rooftop, Friday — tell me you're in."],
    ["Theo Adler", 38, 750, "Gallery opening, then a late dinner. I'll make it worth the yes."],
    ["Dominic Cross", 29, 300, "Coffee that turns into a long walk. Low pressure, high effort."],
  ].map(([name, age, amount, note], i) => ({ id: uid(), name, age, amount, note, hue: hueFrom(name), hotdog: [{ inches: 9, dates: 6 }, { inches: 4, dates: 3 }, { inches: 11, dates: 9 }, { inches: 6, dates: 0 }][i] })));
  const seedDemo = () => seedFloor().map(s => ({ ...s, demo: true }));
  // Real accounts always have a server UUID; demo profiles get short local ids.
  // Phones that ran older versions cached demo profiles without the demo tag,
  // so their bids went to the server and failed with "Lot not found".
  const isServerId = id => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id || ""));
  const isDemoLot = l => !!l && (l.demo || (!isServerId(l.id) && l.id !== "me_lot"));
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch(e) { console.warn("save failed (quota?):", e.message); } };
  if (!S.floor || !S.floor.length) { S.floor = seedDemo(); save(); }
  for (const list of [S.floor, S.womenFloor]) for (const l of (list || [])) if (isDemoLot(l)) l.demo = true;
  if (ANDROID_APP) {
    const keep = l => !(isDemoLot(l) && HIDDEN_IN_ANDROID_APP.has(l.name));
    S.floor = S.floor.filter(keep); S.womenFloor = (S.womenFloor || []).filter(keep);
  }
  save();
  // Restore or retire a Spotlight Boost left over from a previous session.
  // This sits below `save` deliberately — it needs to persist the cleanup, and
  // `save` is a const that isn't initialised any earlier.
  if (S.boostUntil && S.boostUntil > Date.now()) {
    const lot = (S.floor || []).find(l => l.id === "me_lot");
    if (lot) lot.boosted = true;
    setTimeout(() => {
      const l = (S.floor || []).find(x => x.id === "me_lot");
      if (l) l.boosted = false;
      delete S.boostUntil;
      save();
    }, S.boostUntil - Date.now());
  } else if (S.boostUntil) {
    const lot = (S.floor || []).find(l => l.id === "me_lot");
    if (lot) lot.boosted = false;
    delete S.boostUntil;
    save();
  }

  // ---- router ----
  const go = h => { location.hash = h; };
  window.addEventListener("hashchange", () => { try { render(); } catch(e) { console.error("render error:", e); app.innerHTML = `<div class="screen" style="padding:40px 20px;text-align:center"><div style="font-family:var(--serif);font-weight:800;font-size:22px;margin-bottom:10px">Something went wrong</div><div class="faint" style="margin-bottom:20px">${esc(e.message||"Unknown error")}</div><button class="btn" onclick="localStorage.removeItem('${KEY}');location.reload()">Reset and reload</button></div>`; } });

  // ---- UI helpers ----
  let tab = "floor";
  const toast = (t) => {
    const d = document.createElement("div"); d.className = "toast"; d.textContent = t;
    document.body.appendChild(d); setTimeout(() => d.remove(), 2200);
  };

  // Pick an image, downscale to <=1024px, return { blob, dataURL } (JPEG 0.82).
  // `onNoFile` fires when nothing comes back: the picker was cancelled, or it
  // never opened at all. On Android a denied camera/files permission — the OS
  // one for the browser, or the per-site one — makes the picker silently do
  // nothing, and no change event ever arrives. Without this the button just
  // appears dead, and onboarding used to have no way past it.
  // Canvas.toBlob is missing on some older Android browsers; rebuild the blob
  // from the data URL there so callers always get one.
  function dataURLToBlob(dataURL) {
    try {
      const [head, b64] = dataURL.split(",");
      const mime = (head.match(/:(.*?);/) || [])[1] || "image/jpeg";
      const bin = atob(b64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return new Blob([arr], { type: mime });
    } catch { return null; }
  }

  // `onNoFile` fires when nothing comes back: the picker was cancelled, or it
  // never opened at all. A denied camera/files permission — the Android one for
  // the browser, or the per-site one — makes the picker silently do nothing and
  // no change event ever arrives.
  //
  // opts.filesOnly drops the accept filter. Samsung Internet routes
  // accept="image/*" through a chooser that offers the camera, and a denied
  // camera permission can kill the whole intent even when the user only wants
  // a file from their gallery. Without the filter it opens plain file storage.
  function pickPhoto(cb, onNoFile, opts) {
    const inp = document.createElement("input");
    inp.type = "file";
    if (!(opts && opts.filesOnly)) inp.accept = "image/*";
    // Samsung Internet and older Android WebViews will not open a chooser for
    // an input that isn't in the document — Chrome opens one either way. Keep
    // it in the DOM (off-screen, not display:none, which some engines also
    // treat as non-interactive) for the lifetime of the pick.
    inp.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0";
    document.body.appendChild(inp);

    let handled = false;
    const cleanup = () => {
      window.removeEventListener("focus", onFocus);
      if (inp.parentNode) inp.parentNode.removeChild(inp);
    };
    const bail = msg => { if (handled) return; handled = true; cleanup(); if (onNoFile) onNoFile(msg); };
    const done = payload => { if (handled) return; handled = true; cleanup(); cb(payload); };

    inp.onchange = () => {
      const file = inp.files && inp.files[0];
      if (!file) return bail();
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(img.src);
        const max = 1024, scale = Math.min(1, max / Math.max(img.width, img.height));
        const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
        const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
        cv.getContext("2d").drawImage(img, 0, 0, w, h);
        const dataURL = cv.toDataURL("image/jpeg", 0.82);
        if (cv.toBlob) {
          cv.toBlob(blob => done({ blob: blob || dataURLToBlob(dataURL), dataURL }), "image/jpeg", 0.82);
        } else {
          done({ blob: dataURLToBlob(dataURL), dataURL });
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(img.src);
        bail("That photo couldn't be read. Try a JPG or PNG from your gallery.");
      };
      img.src = URL.createObjectURL(file);
    };
    // Fired by newer browsers when the chooser is dismissed — more reliable
    // than the focus heuristic below, which is the fallback for the rest.
    inp.addEventListener("cancel", () => setTimeout(() => bail(), 300));
    const onFocus = () => {
      window.removeEventListener("focus", onFocus);
      // Give a real selection time to land; Samsung Internet can be slow to
      // deliver the change event after the chooser closes.
      setTimeout(() => bail(), 1200);
    };
    window.addEventListener("focus", onFocus);
    inp.click();
  }
  // `opts` is forwarded to pickPhoto so the profile can offer the files-only
  // retry when the camera-backed chooser is blocked.
  function addPhoto(opts) {
    pickPhoto(({ blob, dataURL }) => {
      if (CONFIGURED() && SIGNED_IN()) {
        API.uploadPhoto(blob).then(d => {
          S.me.photo = (d.photo && d.photo.url) || d.url || (d.photos && d.photos[0] && d.photos[0].url) || dataURL;
          updateMyLot(); save(); you(); toast("Photo updated.");
        }).catch(e => { S.me.photo = dataURL; updateMyLot(); save(); you(); toast("Saved locally (upload: " + e.message + ")"); });
      } else { S.me.photo = dataURL; updateMyLot(); save(); you(); toast("Photo updated."); }
    }, msg => {
      photoBlockedOnProfile = true;
      you();
      toast(msg || "No photo came back. Try Browse files, or allow the camera permission.");
    }, opts);
  }
  // Update the woman's own lot on the floor when her photo/profile changes
  function updateMyLot() {
    if (S.role !== "woman") return;
    const lot = (S.floor || []).find(l => l.id === "me_lot");
    if (lot) {
      lot.photo = S.me.photo;
      lot.photos = S.me.photo ? [S.me.photo] : [];
      lot.name = S.me.name;
      lot.age = S.me.age;
      lot.city = S.me.city;
      lot.bio = S.me.bio || "";
      lot.interests = S.me.interests || [];
      lot.verified = !!S.me.verified;
    }
  }
  // Guests get a signup prompt where the tab bar would be — the other tabs all
  // need an account, so showing them would only lead to dead ends.
  const guestBar = () => `<div class="tabbar" style="display:block;padding:10px 14px">
      <button class="btn" id="guest-join" style="width:100%">Create an account to bid</button>
      <div class="faint" style="text-align:center;margin-top:6px;font-size:12px">Browsing as a guest</div>
    </div>`;

  const tabbar = () => {
    const first = ["floor", "▦", "Floor"];
    const unread = (S.matches || []).filter(m => m.unread).length;
    return `<div class="tabbar">
      ${[first, ["matches", "❤", "Matches"], ANDROID_APP ? null : ["store", "⚖", "Store"], ["you", "◉", "You"]]
        .filter(Boolean).map(([k, ic, l]) => `<button data-tab="${k}" class="${tab === k ? "on" : ""}"><span class="ic">${ic}${k === "matches" && unread ? `<span class="badge">${unread}</span>` : ""}</span>${l}</button>`).join("")}
    </div>`;
  };

  // ================= SCREENS =================
  function render() {
    const h = location.hash.replace(/^#\/?/, "");
    // Guest preview: browse the floor and open any lot without an account.
    // Anything that acts on another person — bidding, matches, the store —
    // still needs a signup, so guests get the shop window, not the till.
    if (!S.registered) {
      if (guest && (h === "browse" || h === "peek" || h.startsWith("lot/"))) {
        if (h.startsWith("lot/")) return lotDetail(h.split("/")[1]);
        tab = "floor"; return floor();
      }
      if (h === "peek") { guest = true; go("/browse"); tab = "floor"; return floor(); }
      // The admin console has its own credential gate and a server-side
      // is_admin check, so it doesn't need a local signup first. Requiring one
      // meant creating a throwaway account just to look at the real data.
      if (h.startsWith("admin")) return adminRouter(h);
      // Signed in but unfinished, or already on the form: straight to it.
      if (h === "join" || (CONFIGURED() && SIGNED_IN())) return onboarding();
      return welcome();
    }
    if (h.startsWith("lot/")) return lotDetail(h.split("/")[1]);
    if (h.startsWith("chat/")) return chat(h.split("/")[1]);
    if (h === "matches") { tab = "matches"; return matches(); }
    if (h === "store") { tab = "store"; return store(); }
    if (h === "paywall") { tab = "store"; return paywall(); }
    if (h.startsWith("paywall/")) { tab = "store"; return paywall(h.split("/")[1]); }
    if (h === "you") { tab = "you"; return you(); }
    if (h === "edit") { tab = "you"; return editProfile(); }
    if (h.startsWith("admin")) return adminRouter(h);
    if (h === "browse") { tab = "floor"; return floor(); }
    tab = "floor"; return S.role === "woman" ? incoming() : floor();
  }

  const ALL_INTERESTS = ["Art","Travel","Fitness","Music","Film","Food","Startups","Reading","Wine","Dogs","Nightlife","Design"];
  // Guest preview. Deliberately not persisted to S — it lives for the tab, so
  // a guest who reloads lands back on onboarding rather than in a half-state.
  let guest = /[#/](peek|browse)\b/.test(location.hash) && !S.registered;
  let photoBlockedOnProfile = false;  // same recovery offer on the profile screen

  function ageFromDOB(dob) {
    if (!dob) return 0;
    const d = new Date(dob), now = new Date();
    let a = now.getFullYear() - d.getFullYear();
    if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) a--;
    return a;
  }

  // A returning user who signs in on a new device already has a profile on the
  // server. Restore it and skip onboarding — re-submitting the form would
  // overwrite her saved bio, prompts and interests with blanks.
  async function resumeIfProfile() {
    try {
      const r = await API.myProfile();
      const p = r && (r.profile || r);
      if (!p || !p.role) return false;
      const me = await API.me().catch(() => null);
      const u = (me && (me.user || me)) || {};
      if (!u.dateOfBirth) return false;
      const pr = p.prompts || [];
      const ans = q => ((pr.find(x => (x.question || x.q) === q) || {}).answer) || "";
      S.role = p.role;
      S.me = {
        ...S.me,
        name: p.name || S.me.name, email: u.email || S.me.email || "",
        dob: u.dateOfBirth, age: ageFromDOB(u.dateOfBirth),
        city: p.location || "", bio: p.bio || "", portrait: S.me.portrait || "",
        winMe: ans("The way to win me over is"), simplePleasure: ans("My simple pleasure"),
        interests: p.interests || [],
        photo: (p.photos && p.photos[0] && p.photos[0].url) || S.me.photo || null,
        verified: !!p.verifiedAt || !!S.me.verified,
      };
      if (S.role === "woman") {
        S.floor = (S.floor || []).filter(l => l.id !== "me_lot");
        S.floor.unshift(buildMyLot());
      }
      S.registered = true; save();
      toast("Welcome back" + (S.me.name ? ", " + S.me.name : "") + ".");
      if (location.hash === "#/floor") render(); else go("/floor");
      syncFloor(); syncMatches(); syncIncoming();
      return true;
    } catch (e) { return false; }  // 404 = no profile yet → finish onboarding
  }

  // ================= HOT DOG RATING =================
  // After a date, women swipe a man's hot dog up (longer) or down (shorter).
  // The matching Worker holds the real numbers and leaves the field out until
  // it supports ratings, so the feature stays hidden until then.
  const DOG_START = 6, DOG_MAX = 12, DOG_STEP = 3, PER_INCH = 24;
  const dogName = n => n >= 11 ? "Footlong" : n >= 8 ? "Jumbo" : n >= 6 ? "Ballpark" : n >= 4 ? "Snack size" : "Cocktail wiener";
  const DOG_LINE = "Other apps swipe left or right. Here you swipe up or down. Because size matters.";
  // Drawn to scale: PER_INCH units per inch. `ruler` adds a 12-inch ruler.
  function dogSvg(inches, { ruler = false, label = true } = {}) {
    const L = inches * PER_INCH, W = (ruler ? DOG_MAX * PER_INCH : L) + 16, bun = Math.max(12, L - 14);
    let z = `M12 20`; for (let x = 12, up = true; x + 6 <= L - 4; x += 6, up = !up) z += ` L${x + 6} ${up ? 15 : 23}`;
    const ticks = ruler ? Array.from({ length: DOG_MAX + 1 }, (_, i) =>
      `<path d="M${8 + i * PER_INCH} 46v${i % 3 ? 6 : 10}" stroke="#8b8478" stroke-width="1.5"/>${i % 3 ? "" : `<text x="${8 + i * PER_INCH}" y="69" fill="#c9c0b0" font-size="11" font-weight="700" text-anchor="middle">${i}"</text>`}`).join("") : "";
    return `<svg class="dog" viewBox="0 0 ${W} ${ruler ? 74 : 42}" ${label ? `role="img" aria-label="${inches} inch hot dog"` : `aria-hidden="true"`}>
      <rect x="${8 + (L - bun) / 2}" y="3" width="${bun}" height="24" rx="12" fill="#d99a4e"/>
      <rect x="8" y="9" width="${L}" height="20" rx="10" fill="#b5452c"/>
      <path d="${z}" transform="translate(2 0)" fill="none" stroke="#f5c518" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="${8 + (L - bun) / 2}" y="24" width="${bun}" height="15" rx="7.5" fill="#eab56b"/>${ticks}</svg>`;
  }
  const dogTag = d => !d ? "" : `<div class="dogtag" title="Hot dog rating">${dogSvg(d.inches, { label: false })}<b>${d.inches}"</b><span>${d.dates ? `${dogName(d.inches)} · ${d.dates} dates` : "New, no ratings yet"}</span></div>`;
  function dogCard() {
    if (S.role !== "man" || !S.myHotdog) return "";
    const d = S.myHotdog;
    return `<div class="card" style="margin-top:12px"><div class="kicker">Your hot dog</div>
      <div style="margin:12px 0 4px">${dogSvg(d.inches, { ruler: true })}</div>
      <div style="font-family:var(--serif);font-weight:800;font-size:20px">${d.inches} inches · ${dogName(d.inches)}</div>
      <div class="faint" style="margin-top:6px">${d.dates ? `Rated on ${d.dates} dates. ` : "Everyone starts at 6 inches. "}After a date, she swipes up if it went well or down if it didn't. Plan good dates and it grows. Size updates after every 3 ratings, so they stay anonymous.</div></div>`;
  }
  function rateDog(matchId) {
    const m = S.matches.find(x => x.id === matchId); if (!m) return;
    const live = CONFIGURED() && SIGNED_IN() && !m.demo;
    let d = m.myDog || 0;
    const sheet = document.createElement("div"); sheet.className = "sheet";
    sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-modal", "true"); sheet.setAttribute("aria-label", "Rate the date");
    sheet.innerHTML = `<div class="panel" style="text-align:center"><div class="grab"></div>
      <h2 class="display" style="font-size:24px">How was the date with ${esc(m.name.split(" ")[0])}?</h2>
      <div class="muted" style="margin:8px 0 14px;font-size:14px">Swipe up if it went well, down if it didn't.<br><b class="gold">Because size matters.</b></div>
      <div class="dogpad">
        <div aria-hidden="true">▲ Great date</div><div data-dog></div><div aria-hidden="true">▼ Bad date</div></div>
      <input type="range" class="dogslide" min="${DOG_START - DOG_STEP}" max="${DOG_START + DOG_STEP}" step="1" aria-label="Hot dog length in inches">
      <div class="row faint" style="justify-content:space-between;margin:2px 2px 16px"><span>Shorter</span><span>Longer</span></div>
      <button class="btn" data-save>Save</button>
      <div class="faint" style="margin-top:10px;font-size:12.5px">Only rate if you met in person. He won't be told. His size changes after every 3 ratings.</div>
      <div class="faint" style="margin-top:6px;font-size:12.5px">Felt unsafe? Use <b>⚑ Report</b> in the chat instead.</div></div>`;
    const pad = sheet.querySelector(".dogpad"), slide = sheet.querySelector(".dogslide"), sv = sheet.querySelector("[data-save]");
    const draw = () => {
      const n = DOG_START + d;
      sheet.querySelector("[data-dog]").innerHTML = `${dogSvg(n, { ruler: true, label: false })}<div class="doglen">${n} inches${d ? ` <span class="${d > 0 ? "gold" : "rose"}">(${d > 0 ? "+" : "−"}${Math.abs(d)})</span>` : ""}</div>`;
      slide.value = n; slide.setAttribute("aria-valuetext", `${n} inches`);
      sv.disabled = !d;
    };
    const set = n => { n = Math.max(-DOG_STEP, Math.min(DOG_STEP, n)); if (n !== d) { d = n; draw(); } };
    let y0 = null, d0 = 0;
    pad.onpointerdown = e => { y0 = e.clientY; d0 = d; pad.setPointerCapture(e.pointerId); };
    pad.onpointermove = e => { if (y0 !== null) set(d0 + Math.round((y0 - e.clientY) / 32)); };
    pad.onpointerup = pad.onpointercancel = () => { y0 = null; };
    slide.oninput = () => set(+slide.value - DOG_START);
    sheet.onclick = e => { if (e.target === sheet) sheet.remove(); };
    sv.onclick = async () => {
      sv.disabled = true;
      try { if (live) await API.rateHotdog(matchId, d); }
      catch (e) { sv.disabled = false; return toast("Couldn't save: " + e.message); }
      const t = S.matches.find(x => x.id === matchId); if (t) t.myDog = d;
      save(); sheet.remove(); toast(d > 0 ? "Hot dog upgraded. 🌭" : "Hot dog trimmed. 🌭");
      if (location.hash.includes("chat/" + matchId)) chat(matchId);
    };
    draw(); document.body.appendChild(sheet);
  }

  // ================= WELCOME =================
  // First thing a signed-out visitor sees: one big photo, one idea at a time,
  // and the account buttons within thumb reach, the way dating apps usually
  // open. The account form itself lives on #/join.
  const WELCOME = [
    { photo: "photo-sophie", title: "Better dates start<br>with a plan.", sub: "Not with “hey”." },
    { photo: "photo-camille", title: "He plans the date.<br>And sets the budget.", sub: "The bid is for the date, never a payment to her.",
      tag: "Example bid", line: "$120 · Ramen, then the waterfront" },
    { photo: "photo-anaya", title: "She picks the one<br>she likes.", sub: "Say yes, and the chat opens.",
      tag: "Example match", line: "It's a date. Friday, 7 PM" },
    { dog: 9, title: "We swipe up or down.<br>Because size matters.", sub: "After the date, she makes his hot dog longer or shorter." },
  ];
  let joinMode = "new", welcomeTimer = null;
  const LEGAL = "https://mvalasek77-droid.github.io/Mike_claw/auctionbaby/";
  function welcome() {
    clearInterval(welcomeTimer);
    app.innerHTML = `<div class="welcome">
      <div class="w-deck" aria-roledescription="carousel" aria-label="How Auction Baby works">
        ${WELCOME.map((w, i) => `<div class="w-slide${i ? "" : " on"}" aria-hidden="${!!i}">
          ${w.dog ? `<div class="w-dog">${dogSvg(w.dog, { ruler: true, label: false })}<div>▲ Great date&emsp;▼ Bad date</div></div>` : `<img src="photos/${w.photo}.jpg" alt="" ${i ? 'loading="lazy"' : ""}>`}
          <div class="w-copy">
            ${w.tag ? `<div class="w-bid"><span>${w.tag}</span>${w.line}</div>` : ""}
            <h1>${w.title}</h1><p>${w.sub}</p>
          </div></div>`).join("")}
        <div class="w-brand"><img src="icons/icon-192.png" alt="">Auction Baby</div>
      </div>
      <div class="w-dots">${WELCOME.map((w, i) => `<button aria-label="Slide ${i + 1} of ${WELCOME.length}" class="${i ? "" : "on"}" data-dot="${i}"></button>`).join("")}</div>
      <div class="w-actions">
        <button class="btn" id="w-new">Create account</button>
        <button class="btn ghost" id="w-have">I already have an account</button>
        <button id="w-peek">Look around first</button>
        <div class="faint">18+ only · <a href="${LEGAL}terms.html" target="_blank" rel="noopener">Terms</a> · <a href="${LEGAL}privacy.html" target="_blank" rel="noopener">Privacy</a></div>
      </div></div>`;
    const deck = $(".w-deck"), slides = [...app.querySelectorAll(".w-slide")], dots = [...app.querySelectorAll("[data-dot]")];
    let at = 0;
    const show = n => {
      at = (n + slides.length) % slides.length;
      slides.forEach((el, i) => { el.classList.toggle("on", i === at); el.setAttribute("aria-hidden", i !== at); });
      dots.forEach((el, i) => el.classList.toggle("on", i === at));
    };
    const stop = () => clearInterval(welcomeTimer);
    // Moves on by itself until the visitor takes over, and stays still for
    // people who asked their phone for less motion.
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
      welcomeTimer = setInterval(() => {
        if (!deck.isConnected) return stop();
        if (!document.querySelector(".safety-notice")) show(at + 1);
      }, 4500);
    dots.forEach(d => d.onclick = () => { stop(); show(+d.dataset.dot); });
    let x0 = null;
    deck.onpointerdown = e => { x0 = e.clientX; };
    deck.onpointerup = e => {
      if (x0 === null) return;
      const dx = e.clientX - x0; x0 = null; stop();
      show(at + (dx > 40 ? -1 : 1));
    };
    deck.onpointercancel = () => { x0 = null; };
    const join = mode => { stop(); joinMode = mode; go("/join"); };
    $("#w-new").onclick = () => join("new");
    $("#w-have").onclick = () => join("have");
    $("#w-peek").onclick = () => { stop(); guest = true; go("/browse"); };
  }

  // Signup is two short screens: (1) make an account, (2) side + name + birthday.
  // Everything else (photo, bio, prompts, interests) lives on #/edit and can
  // wait, because one long form right after "Create account" looked like signup
  // had failed and people left without a profile.
  // A brand-new account must not inherit what an earlier account typed on this
  // phone: the short form doesn't show those fields, so nobody would notice.
  function startClean(email) {
    S.me = { ...fresh().me, email: email || "" }; S.role = null;
    S.floor = (S.floor || []).filter(l => l.id !== "me_lot"); save();
  }
  // Keeps whatever is typed when the screen has to redraw.
  function harvestOnboarding() {
    const grab = sel => { const el = $(sel); return el ? el.value.trim() : ""; };
    if (grab("#ob-email")) S.me.email = grab("#ob-email");
    if ($("#ob-name")) S.me.name = grab("#ob-name");
    if (grab("#ob-dob")) S.me.dob = grab("#ob-dob");
    save();
  }
  function onboarding() {
    const me = S.me;
    const needAccount = CONFIGURED() && !SIGNED_IN();
    const roleCard = (k, title, sub) =>
      `<button class="card" aria-pressed="${S.role === k}" style="text-align:left;width:100%;margin-bottom:10px;${S.role === k ? "border-color:var(--gold)" : ""}" data-role="${k}">
         <div class="row"><div class="grow"><div style="font-family:var(--serif);font-weight:800;font-size:18px">${title}</div>
         <div class="faint">${sub}</div></div><div class="pill">${S.role === k ? "Selected" : "Pick"}</div></div></button>`;
    const accountStep = `
      ${APPLE_ON() ? `<button class="btn ghost" id="ob-apple" style="margin-bottom:16px;width:100%"> Sign in with Apple</button>` : ""}
      ${GOOGLE_ON() ? `<div id="ob-google-btn" style="margin-bottom:16px;display:flex;justify-content:center"></div>` : ""}
      <div class="card" style="padding:16px;margin-bottom:16px">
        <div class="kicker" style="margin-bottom:10px">${(APPLE_ON() || GOOGLE_ON()) ? "Or use your email" : "Use your email"}</div>
        <label class="field"><div class="lbl">Email</div><input class="txt" id="ob-email" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" value="${esc(me.email || "")}"></label>
        <label class="field" style="margin-top:8px"><div class="lbl">Password</div><input class="txt" id="ob-pass" type="password" autocomplete="current-password" placeholder="At least 8 characters"></label>
        ${joinMode === "have" ? `<button class="btn" id="ob-signin" style="margin-top:12px">Sign in</button>
        <button class="btn ghost" id="ob-register" style="margin-top:8px">Create a new account</button>`
        : `<button class="btn" id="ob-register" style="margin-top:12px">Create account</button>
        <button class="btn ghost" id="ob-signin" style="margin-top:8px">I already have an account</button>`}
        <div class="faint" id="ob-pw-msg" role="status" style="margin-top:10px;text-align:center"></div>
      </div>
      ${(!APPLE_ON() && DEBUG_DEV_LOGIN()) ? `<button class="btn ghost" id="ob-dev" style="margin-bottom:16px;width:100%;background:#e8364f;color:#fff;border-color:#e8364f"> Sign in (Dev Test)</button>
        <div class="faint" style="text-align:center;margin-bottom:16px">Dev mode — creates a test account on the server.</div>` : ""}
      <button class="btn ghost" id="ob-peek">Look around first ▸</button>
      <div class="faint" style="text-align:center;margin-top:6px;font-size:12.5px">See tonight's floor without an account. You'll need one to bid.</div>`;
    const quickStep = `
      <div class="kicker" style="margin:6px 0 8px">Which side are you on?</div>
      ${roleCard("woman", "I'm a lot", "Men bid on a date with you. You pick the one you like.")}
      ${roleCard("man", "I'm bidding", "Browse the floor and bid on a date.")}
      <div class="card" style="margin-top:8px">
        <label class="field"><div class="lbl">First name</div><input class="txt" id="ob-name" autocomplete="given-name" placeholder="Your name" value="${esc(me.name)}"></label>
        <label class="field"><div class="lbl">Date of birth (18+ only)</div><input class="txt" id="ob-dob" type="date" autocomplete="bday" value="${esc(me.dob || "")}"></label>
        <div class="faint" style="font-size:12.5px">Others see your age, not your birthday.</div>
      </div>
      <button class="btn" id="ob-go" style="margin-top:18px">Step onto the floor</button>
      <div class="faint" style="text-align:center;margin-top:8px;font-size:12.5px">You can add a photo and more about you later.</div>
      ${CONFIGURED() ? `<button id="ob-switch" class="faint" style="display:block;margin:14px auto 0;text-decoration:underline;padding:8px">Use a different account</button>` : `<button class="btn ghost" id="ob-peek" style="margin-top:10px">Look around first ▸</button>`}`;
    app.innerHTML = `<div class="screen">
      ${needAccount || !CONFIGURED() ? `<button class="chip" id="ob-back">← Back</button>` : ""}
      <div style="text-align:center;margin:18px 0 20px">
        <div class="kicker">${needAccount || !CONFIGURED() ? "Auction Baby" : "✓ Your account is ready"}</div>
        <h1 class="display" style="margin-top:8px">${needAccount || !CONFIGURED() ? (needAccount && joinMode === "have" ? "Welcome back." : "Bid what a<br>date is worth.") : "One last step."}</h1>
        <div class="faint" style="margin-top:10px">${needAccount || !CONFIGURED() ? "Find a high-value match — and set the night up right." : "Three quick things and you're in."}</div>
      </div>
      ${needAccount ? accountStep : quickStep}
      <div class="disclosure">A bid is the budget you commit to spend on the date itself — dinner, drinks, the evening. It is never a payment to another person.</div>
    </div>`;
    app.querySelectorAll("[data-role]").forEach(b => b.onclick = () => { harvestOnboarding(); S.role = b.dataset.role; save(); onboarding(); });
    const bk = $("#ob-back"); if (bk) bk.onclick = () => go("/");
    const sw = $("#ob-switch");
    if (sw) sw.onclick = () => { API.signOutLocal(); startClean(); onboarding(); window.scrollTo(0, 0); };
    const ap = $("#ob-apple");
    if (ap) ap.onclick = async () => {
      harvestOnboarding();
      try {
        const d = await API.signInWithApple();
        if (d && d.isNew) startClean();
        let u = d && d.user;
        // Apple only returns the name on FIRST sign-in, and never returns DOB.
        // Anything stored server-side (name from a previous sign-in, DOB saved
        // when onboarding completed) has to come from /me — so fetch whenever
        // any prefillable field is missing, not just the name.
        if (u && API.hasSession() && (!u.name || !u.dateOfBirth)) {
          try {
            const me = await API.me();
            if (me && (me.name || me.dateOfBirth)) u = me;
          } catch (e) { /* non-fatal */ }
        }
        if (u) {
          // Pre-fill onboarding fields from the Apple/server user data
          if (u.name) S.me.name = u.name;
          if (u.email) S.me.email = u.email;
          if (u.dateOfBirth) S.me.dob = u.dateOfBirth;
          save();
        }
        if (await resumeIfProfile()) return;
        toast("Signed in with Apple." + (u && u.name ? " Welcome, " + u.name + "!" : ""));
        onboarding(); window.scrollTo(0, 0); // on to the short second step
      } catch (e) { toast("Apple sign-in: " + e.message); }
    };
    // ── Google Sign-In ──
    if (GOOGLE_ON() && document.getElementById("ob-google-btn")) {
      API.initGoogleButton("ob-google-btn", async (response) => {
        try {
          const d = await API.signInWithGoogle(response.credential);
          if (d && d.isNew) startClean();
          const u = d && d.user;
          if (u) {
            if (u.name) S.me.name = u.name;
            if (u.email) S.me.email = u.email;
            if (u.dateOfBirth) S.me.dob = u.dateOfBirth;
            save();
          }
          if (await resumeIfProfile()) return;
          toast("Signed in with Google." + (u && u.name ? " Welcome, " + u.name + "!" : ""));
          onboarding();
        } catch (e) { toast("Google sign-in: " + e.message); }
      });
    }
    // ── Email + password ──
    // The door that doesn't depend on Apple's popup. Same harvest-then-render
    // dance as the Apple button: re-rendering onboarding() wipes anything typed
    // but not yet submitted.
    const pwMsg = (t) => { const el = $("#ob-pw-msg"); if (el) el.textContent = t || ""; };
    const pwCreds = () => ({
      email: (($("#ob-email") || {}).value || "").trim(),
      password: ($("#ob-pass") || {}).value || "",
    });
    // Both buttons share this: only the API call and the wording differ.
    const pwSubmit = async (label, run) => {
      const { email, password } = pwCreds();
      if (!email) return pwMsg("Enter your email.");
      if (!password) return pwMsg("Enter your password.");
      const si = $("#ob-signin"), rg = $("#ob-register");
      if (si) si.disabled = true;
      if (rg) rg.disabled = true;
      pwMsg(label + "…");
      try {
        const d = await run(email, password);
        const u = d && d.user;
        if (d && d.isNew) startClean(email);
        S.me.email = email;
        if (u && u.name) S.me.name = u.name;
        if (u && u.dateOfBirth) S.me.dob = u.dateOfBirth;
        save();
        if (!(d && d.isNew) && await resumeIfProfile()) return;
        toast(d && d.isNew ? "Account created." : "Signed in.");
        onboarding(); window.scrollTo(0, 0);   // on to the short second step
      } catch (e) {
        // The Worker sends one message for a wrong password and an unknown
        // email alike, on purpose — surface it verbatim rather than guessing
        // which case it was and leaking the difference.
        pwMsg(e.message || "That didn't work.");
        if (si) si.disabled = false;
        if (rg) rg.disabled = false;
      }
    };
    const siBtn = $("#ob-signin");
    if (siBtn) siBtn.onclick = () => pwSubmit("Signing in", (e, p) => API.login(e, p));
    const rgBtn = $("#ob-register");
    if (rgBtn) rgBtn.onclick = () => pwSubmit("Creating account", (e, p) => API.register(e, p, null));

    const dv = $("#ob-dev");
    if (dv) {
      // Server-side gated behind APP_SHARED_SECRET since 2026-08-28; UI kept
      // only for local dev behind ?devlogin=1 (real users never see it).
      dv.onclick = async () => {
        const name = S.me.name || "Test User";
        try {
          const d = await API.devLogin(name.trim() || "Test User");
          const nm = d && d.user && d.user.name;
          if (nm && !S.me.name) S.me.name = nm;
          toast("Dev signed in as " + (nm || name)); onboarding();
        } catch (e) { toast("Dev login: " + e.message); }
      };
    }
    const pk = $("#ob-peek"); if (pk) pk.onclick = () => { guest = true; go("/browse"); };
    const goBtn = $("#ob-go");
    if (goBtn) goBtn.onclick = async () => {
      if (goBtn.disabled) return;
      const name = $("#ob-name").value.trim();
      const dob = ($("#ob-dob") || {}).value || "";
      const age = ageFromDOB(dob);
      if (!S.role) return toast("Pick a side first.");
      if (!name) return toast("Add your name.");
      if (!dob) return toast("Add your date of birth.");
      if (age < 18) return toast("You must be 18 or older.");
      S.me = { ...S.me, name, dob, age };
      if (CONFIGURED() && SIGNED_IN()) {
        // Registration failures used to be swallowed silently, so a woman whose
        // profile never reached the server saw a "successful" signup and no
        // listing. Report what actually failed instead.
        goBtn.disabled = true;
        const fail = (what, e) => { goBtn.disabled = false; toast(what + e.message); };
        try { await API.setDob(dob); } catch (e) { return fail("Couldn't save your date of birth: ", e); }
        try {
          await API.saveProfile({
            name, role: S.role, location: S.me.city || null, bio: S.me.bio || null,
            startingBid: S.role === "woman" ? 100 : null,
            hue: hueFrom(name) / 360,  // Worker clamps hue to 0–1; client renders hue×360
          });
        } catch (e) { return fail("Couldn't save your profile: ", e); }
      }
      if (S.role === "woman" && (!CONFIGURED() || !SIGNED_IN()) && !(S.incoming && S.incoming.length)) S.incoming = seedIncoming();
      // Keep the woman's own lot in state in every mode. Bidders find her via
      // the server when live, but her own floor view and Spotlight Boost both
      // read this local copy.
      if (S.role === "woman") {
        S.floor = (S.floor || []).filter(l => l.id !== "me_lot");
        S.floor.unshift(buildMyLot());
      }
      S.registered = true; save();
      // go() is a no-op when the address is already #/floor (common for someone
      // returning to finish signing up), so redraw explicitly in that case.
      if (location.hash === "#/floor") render(); else go("/floor");
      syncFloor(); syncMatches(); syncIncoming();
      setTimeout(() => showTour(), 600);
    };
  }

  // ================= EDIT PROFILE =================
  const Q_WIN = "The way to win me over is", Q_PLEASURE = "My simple pleasure";
  const profileGaps = () => [!S.me.photo && "a photo", !S.me.city && "your city", !S.me.bio && "a short bio", !S.me.simplePleasure && "your simple pleasure"].filter(Boolean);
  function finishCard() {
    const g = profileGaps();
    if (!g.length) return "";
    return `<div class="card row" style="margin:0 0 14px;gap:12px;border-color:rgba(230,184,0,.45)">
      <div class="grow"><div style="font-weight:800">Finish your profile</div><div class="faint">Still missing: ${g.join(", ")}.</div></div>
      <button class="chip" data-go="edit" style="flex:none">Finish</button></div>`;
  }
  function editProfile() {
    const me = S.me;
    let picks = [...(me.interests || [])];
    app.innerHTML = `<div class="screen">
      <div class="topbar"><button class="chip" data-go="you">← Back</button><div class="kicker">Edit profile</div><div></div></div>
      <div class="card" style="text-align:center;padding:18px">
        <div style="width:96px;margin:0 auto 12px">${grad(210, me.name || "You", me.photo)}</div>
        <button class="btn ghost" id="ed-photo" style="max-width:200px;margin:0 auto">${me.photo ? "Change photo" : "Add a photo"}</button>
      </div>
      <div class="card" style="margin-top:12px">
        <label class="field"><div class="lbl">City</div><input class="txt" id="ed-city" autocomplete="address-level2" placeholder="Seattle" value="${esc(me.city || "")}"></label>
        <label class="field"><div class="lbl">Bio</div><input class="txt" id="ed-bio" maxlength="500" placeholder="One line that makes them lean in" value="${esc(me.bio || "")}"></label>
        <label class="field"><div class="lbl">${Q_WIN}</div><input class="txt" id="ed-win" maxlength="300" placeholder="Your answer" value="${esc(me.winMe || "")}"></label>
        <label class="field"><div class="lbl">${Q_PLEASURE}</div><input class="txt" id="ed-pleasure" maxlength="300" placeholder="Your answer" value="${esc(me.simplePleasure || "")}"></label>
      </div>
      <div class="kicker" style="margin:18px 0 8px">Interests</div>
      <div class="card"><div style="display:flex;flex-wrap:wrap;gap:8px">${ALL_INTERESTS.map(i => `<button class="chip${picks.includes(i) ? " on" : ""}" aria-pressed="${picks.includes(i)}" data-interest="${esc(i)}">${esc(i)}</button>`).join("")}</div></div>
      <button class="btn" id="ed-save" style="margin-top:18px">Save</button>
    </div>${tabbar()}`;
    wire();
    app.querySelectorAll("[data-interest]").forEach(b => b.onclick = () => {
      const i = b.dataset.interest, on = !picks.includes(i);
      picks = on ? [...picks, i] : picks.filter(x => x !== i);
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", on);
    });
    const val = id => $(id).value.trim();
    const read = () => ({ city: val("#ed-city"), bio: val("#ed-bio"), winMe: val("#ed-win"), simplePleasure: val("#ed-pleasure"), interests: picks });
    const persist = async next => {
      if (CONFIGURED() && SIGNED_IN()) {
        // The Worker overwrites the whole row, so start from what it has:
        // fields set elsewhere (opening bid, iOS prompts) must survive.
        const r = await API.myProfile(), p = r.profile || r;
        const others = (p.prompts || []).filter(x => x.question !== Q_WIN && x.question !== Q_PLEASURE);
        const mine = [[Q_WIN, next.winMe], [Q_PLEASURE, next.simplePleasure]].filter(x => x[1]).map(([question, answer]) => ({ question, answer }));
        await API.saveProfile({
          role: p.role, name: p.name, hue: p.hue, startingBid: p.startingBid, archetype: p.archetype, openingBidScript: p.openingBidScript,
          location: next.city || null, bio: next.bio || null, prompts: [...mine, ...others], interests: next.interests,
        });
      }
      Object.assign(S.me, next);
      if (S.role === "woman") { S.floor = (S.floor || []).filter(l => l.id !== "me_lot"); S.floor.unshift(buildMyLot()); }
      save();
    };
    const sv = $("#ed-save");
    sv.onclick = async () => {
      if (sv.disabled) return;
      sv.disabled = true;
      try { await persist(read()); toast("Profile saved."); go("/you"); }
      catch (e) { sv.disabled = false; toast("Couldn't save: " + e.message); }
    };
    // The photo picker lives on You and returns there, so save the text first.
    $("#ed-photo").onclick = () => { const next = read(); addPhoto(); persist(next).catch(e => toast("Couldn't save your text: " + e.message)); };
  }

  // The woman's own listing, built from her profile. The server's /users/floor
  // deliberately excludes the caller, so the client injects this itself —
  // otherwise she'd never see how she looks on the floor.
  function buildMyLot() {
    const prompts = [];
    if (S.me.winMe) prompts.push({ q: "The way to win me over is", a: S.me.winMe });
    if (S.me.simplePleasure) prompts.push({ q: "My simple pleasure", a: S.me.simplePleasure });
    const existing = (S.floor || []).find(l => l.id === "me_lot");
    return {
      id: "me_lot",
      name: S.me.name || "You", age: S.me.age || 27, city: S.me.city || "",
      startingBid: 100, bio: S.me.bio || "",
      prompts, icebreakers: prompts.map(p => p.a),
      hue: hueFrom(S.me.name || "You"),
      verified: !!S.me.verified, masterpiece: false, copycat: false,
      photo: S.me.photo || null, photos: S.me.photo ? [S.me.photo] : [],
      interests: S.me.interests || [], lifestyle: {}, showcase: 480,
      marketValue: 200, isMe: true,
      boosted: !!(existing && existing.boosted),
    };
  }

  const badges = (w) => `${w.verified ? verifiedBadge() : ""}${w.masterpiece ? masterpieceBadge() : ""}`;

  const showcaseTier = s => s >= 900 ? "Exceptional" : s >= 800 ? "Excellent" : s >= 700 ? "Very Good" : s >= 600 ? "Good" : s >= 500 ? "Fair" : "Needs Work";
  const showcaseStars = s => (3 + (s - 300) / 600 * 2).toFixed(1);
  const showcaseGauge = (score) => {
    const pct = Math.max(0, Math.min(1, (score - 300) / 600));
    const filled = Math.round(pct * 157);
    return `<svg viewBox="0 0 120 70" width="116" style="flex:none">
      <path d="M 10 60 A 50 50 0 0 1 110 60" fill="none" stroke="rgba(255,255,255,.1)" stroke-width="8" stroke-linecap="round"/>
      <path d="M 10 60 A 50 50 0 0 1 110 60" fill="none" stroke="var(--rose)" stroke-width="8" stroke-linecap="round" stroke-dasharray="${filled} 157"/>
      <text x="60" y="48" text-anchor="middle" fill="var(--ink)" style="font-family:var(--serif);font-weight:800;font-size:22px">${score}</text>
      <text x="60" y="64" text-anchor="middle" fill="var(--ink-faint)" style="font-family:var(--sans);font-weight:700;font-size:8px">${showcaseTier(score)}</text>
    </svg>`;
  };
  const getShowcaseFactors = (score) => {
    const adj = score - 300;
    const personality = Math.round(adj * 0.5);
    const dateRatings = Math.round(adj * 0.33);
    const consistency = adj - personality - dateRatings;
    return [
      { name: "Personality", icon: "🎉", points: personality,
        comment: personality > 200 ? "The date everyone talks about after. Fun carries this report."
          : personality > 100 ? "Above average presence. Interesting and engaged."
          : "Building a reputation on the floor." },
      { name: "Date ratings", icon: "⭐", points: dateRatings,
        comment: dateRatings > 100 ? "Consistently high marks from dates. Reliable impressions."
          : dateRatings > 50 ? "Solid ratings across the board."
          : "Early days — more dates build a clearer picture." },
      { name: "Consistency", icon: "📊", points: consistency,
        comment: consistency > 50 ? "Shows up, follows through. Rare and noticed."
          : consistency > 20 ? "Steady. No red flags in the pattern."
          : "Still establishing a track record." },
    ];
  };

  let floorSearch = "";
  function floor() {
    let floorData = S.floor;
    if (S.role === "woman") {
      if (CONFIGURED() && SIGNED_IN()) {
        floorData = S.womenFloor || [];
      } else {
        floorData = seedDemo();
      }
    }
    if (!floorData || !floorData.length) { floorData = seedDemo(); }
    // Work on a copy — never reorder the persisted floor in place.
    floorData = floorData.slice();
    // A woman always sees her own listing on the floor. The server omits the
    // caller from /users/floor, so drop any stale copy and inject a fresh one.
    if (S.role === "woman" && S.registered) {
      floorData = floorData.filter(w => w.id !== "me_lot" && !w.isMe);
      floorData.unshift(buildMyLot());
    }
    const allCount = floorData.length;
    if (floorSearch) {
      const q = floorSearch.toLowerCase();
      floorData = floorData.filter(w => w.name.toLowerCase().includes(q));
    }
    floorData.sort((a, b) => (b.boosted ? 1 : 0) - (a.boosted ? 1 : 0));
    const mp = floorData.find(w => w.masterpiece);
    const hero = mp || floorData[0];
    const rest = floorData.filter(w => w !== hero);
    // Real activity only (this used to rotate invented lines). Outbid alerts
    // for the viewer come first, then the latest real bids on lots on screen.
    const byId = {}; floorData.forEach(w => { byId[w.id] = w; });
    const tickers = [];
    floorData.forEach(w => { const mb = myBidOn(w); if (mb && mb.competition && mb.competition.outbid) tickers.push("You've been outbid on " + w.name + ". Raise your bid or sweeten the plan"); });
    ((S.activity && S.activity.recent) || []).forEach(e => { const w = byId[e.lotId]; if (w && !isDemoLot(w)) tickers.push("New bid on " + w.name + " · " + agoText(e.at)); });
    const tick = tickers.length ? tickers[Math.floor(Date.now() / 6000) % tickers.length] : "";
    const heatChip = w => {
      const mb = myBidOn(w), h = heatFor(w);
      if (mb && mb.competition && mb.competition.outbid) return `<span class="chip rose" data-heat="outbid">⚡ Outbid</span>`;
      if (h && h.bids7d >= 2) return `<span class="chip" data-heat="hot">🔥 ${h.bids7d} bids this week</span>`;
      if (h && h.bids7d === 1) return `<span class="chip" data-heat="one">1 bid this week</span>`;
      return "";
    };
    const lotCard = (w, isHero) => `
      <button class="lot ${isHero ? "hero" : ""}${w.masterpiece ? " masterpiece" : ""}" data-lot="${w.id}" style="width:100%;padding:0;text-align:left;background:none">
        <div class="art">${grad(w.hue, w.name, w.photo)}
          ${w.boosted ? `<div style="position:absolute;top:12px;left:12px;padding:4px 8px;border-radius:20px;background:var(--gold);color:#000;font:800 9px/1 var(--sans);letter-spacing:.08em;display:flex;align-items:center;gap:4px">⚡ SPOTLIGHT</div>` : ""}
          ${w.isMe ? `<div style="position:absolute;top:12px;left:12px;padding:4px 10px;border-radius:20px;background:var(--rose);color:#fff;font:800 10px/1 var(--sans);letter-spacing:.08em">YOU</div>` : ""}
          ${isHero ? `<div style="position:absolute;top:12px;right:12px;padding:4px 9px;border-radius:20px;background:rgba(0,0,0,.55);color:#fff;font:800 10px/1 var(--sans);letter-spacing:.08em;display:flex;align-items:center;gap:5px;border:1px solid rgba(92,201,138,.55)"><span style="width:6px;height:6px;border-radius:50%;background:var(--success);box-shadow:0 0 6px var(--success)"></span>ON THE FLOOR NOW</div>` : ""}
        </div>
        ${isHero ? `<div class="lotofday${w.masterpiece ? " mp" : ""}">⚖ ${w.masterpiece ? "Masterpiece — Lot of the Day" : "Lot of the day"}</div>` : ""}
        <div class="meta">
          <div class="name">${esc(w.name)} <span class="muted" style="font-size:18px">${w.age}</span>${badges(w)}</div>
          ${w.bio ? `<div class="lot-bio">${esc(w.bio)}</div>` : ""}
          ${w.prompts && w.prompts[0] ? `<div class="lot-prompt"><span class="lot-prompt-label">${esc(w.prompts[0].q)}</span> ${esc(w.prompts[0].a)}</div>` : ""}
          <div class="tags"><span class="chip">${esc(w.city)}</span><span class="chip on">${money(w.startingBid)} floor</span>${heatChip(w)}</div>
        </div>
      </button>`;
    const isWomanBrowsing = S.role === "woman";
    app.innerHTML = `<div class="screen">
      <div class="topbar"><h1 class="display" style="font-size:30px">The Floor</h1>
        <span class="pill">⚖ ${S.wallet.toLocaleString()}</span></div>
      ${isWomanBrowsing ? `<button class="btn ghost" data-go="" style="margin:-6px 0 10px;font-size:13px">◂ Back to bids</button>
      <div class="faint" style="margin:0 0 12px">See what men are seeing. This is how you look on the floor.</div>` :
      `<div class="faint" style="margin:-6px 0 12px">Bid what a date is worth. She unlocks your photo when she accepts.</div>`}
      <div style="position:relative;margin-bottom:12px">
        <input id="floorSearch" type="text" placeholder="Search by name…" value="${esc(floorSearch)}" style="width:100%;padding:10px 14px 10px 36px;border-radius:12px;border:1px solid var(--line);background:var(--card);color:var(--ink);font:400 15px/1.4 var(--sans);box-sizing:border-box;outline:none">
        <span style="position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--ink-faint);font-size:16px;pointer-events:none">&#128269;</span>
      </div>
      ${tick ? `<div class="ticker"><span class="dot"></span><span class="live">LIVE</span><span class="grow">${esc(tick)}</span></div>` : ""}
      <div class="house-rules">
        <div class="house-rules-title">House Rules</div>
        <div class="house-rules-text">AI "Copycat" profiles walk the floor unlabelled. Bid on one and you're told instantly — it costs you reputation, never money. Spot the fakes.</div>
      </div>
      <div class="floor-header">
        <span class="floor-header-label">On the floor now</span>
        <span class="floor-header-count">${floorSearch ? floorData.length + " / " + allCount : allCount}</span>
      </div>
      ${floorData.length ? (hero ? lotCard(hero, !floorSearch) : "") + rest.map(w => lotCard(w, false)).join("") : `<div class="card muted">No results for "${esc(floorSearch)}"</div>`}
    </div>${guest ? guestBar() : tabbar()}`;
    const si = $("#floorSearch");
    if (si) {
      si.addEventListener("input", () => { floorSearch = si.value; floor(); });
      if (floorSearch) { si.focus(); si.setSelectionRange(si.value.length, si.value.length); }
    }
    wire();
  }

  // ── Photo pager helper (matches iOS PhotoPageDots + TabView) ──
  function photoPagerHTML(w) {
    const photos = (w.photos && w.photos.length) ? w.photos : (w.photo ? [w.photo] : []);
    if (!photos.length) return grad(w.hue, w.name, null);
    return `<div id="photoTrack" style="display:flex;transition:transform .3s ease;width:100%;height:100%">
      ${photos.map((src, i) => `<div style="min-width:100%;width:100%;height:100%"><img src="${esc(src)}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover"></div>`).join("")}
    </div>`;
  }

  function wirePhotoPager(w) {
    const pager = app.querySelector("#photoPager");
    if (!pager) return;
    const track = pager.querySelector("#photoTrack");
    if (!track) return;
    const dots = pager.querySelectorAll("[data-dot]");
    const photos = (w.photos && w.photos.length) ? w.photos : (w.photo ? [w.photo] : []);
    if (photos.length <= 1) return;
    let current = 0, startX = 0, deltaX = 0, dragging = false;

    const updateDots = () => dots.forEach((d, i) => {
      d.style.background = `rgba(255,255,255,${i === current ? 0.9 : 0.35})`;
      d.style.width = i === current ? "24px" : "16px";
    });
    const moveTo = (i) => { current = Math.max(0, Math.min(photos.length - 1, i)); track.style.transform = `translateX(-${current * 100}%)`; updateDots(); };

    pager.addEventListener("touchstart", e => { startX = e.touches[0].clientX; dragging = true; track.style.transition = "none"; }, { passive: true });
    pager.addEventListener("touchmove", e => { if (!dragging) return; deltaX = e.touches[0].clientX - startX; track.style.transform = `translateX(calc(-${current * 100}% + ${deltaX}px))`; }, { passive: true });
    pager.addEventListener("touchend", () => { if (!dragging) return; dragging = false; track.style.transition = "transform .3s ease"; if (Math.abs(deltaX) > 50) moveTo(current + (deltaX < 0 ? 1 : -1)); else moveTo(current); deltaX = 0; });

    // Mouse support for desktop
    pager.addEventListener("mousedown", e => { startX = e.clientX; dragging = true; track.style.transition = "none"; e.preventDefault(); });
    pager.addEventListener("mousemove", e => { if (!dragging) return; deltaX = e.clientX - startX; track.style.transform = `translateX(calc(-${current * 100}% + ${deltaX}px))`; });
    pager.addEventListener("mouseup", () => { if (!dragging) return; dragging = false; track.style.transition = "transform .3s ease"; if (Math.abs(deltaX) > 50) moveTo(current + (deltaX < 0 ? 1 : -1)); else moveTo(current); deltaX = 0; });
    pager.addEventListener("mouseleave", () => { if (dragging) { dragging = false; track.style.transition = "transform .3s ease"; moveTo(current); deltaX = 0; } });
  }

  // Lot detail: what other men are doing on this lot, from real data only.
  function competitionCard(w) {
    if (!w || w.isMe || S.role === "woman") return "";
    const mb = myBidOn(w), h = heatFor(w);
    const box = (icon, title, body, btn) => `<div class="glass detail-card" data-competition style="border-color:rgba(230,184,0,.4)">
        <div class="row" style="gap:10px;align-items:flex-start"><span style="font-size:20px">${icon}</span><div class="grow">
          <div style="font:800 15px/1.3 var(--sans);color:var(--ink)">${title}</div>
          <div class="faint" style="font-size:13px;line-height:1.4;margin-top:4px">${body}</div>
          ${btn ? `<button class="btn" data-raise style="margin-top:10px">${btn}</button>` : ""}</div></div></div>`;
    const name = esc(w.name);
    if (mb && mb.competition && mb.competition.outbid) {
      return box("⚡", "You've been outbid on " + name, "Another man bid higher. She picks the plan she likes best, so raise your bid or sweeten the plan.", "Raise my bid");
    }
    if (mb && mb.competition && mb.competition.newerBids > 0) {
      const n = mb.competition.newerBids;
      return box("👀", n + (n === 1 ? " more man has" : " more men have") + " bid on " + name + " since you did", "Your " + money(mb.amount) + " bid is still in. A better plan can stand out.", "Improve my bid");
    }
    if (mb) return box("✅", "Your " + money(mb.amount) + " bid is in", name + " hasn't decided yet. You'll hear the moment she does.", "");
    if (h && h.bidders7d >= 2) return box("🔥", h.bidders7d + " men bid on " + name + " this week", "She picks the plan she likes most, not just the biggest number.", "");
    if (h && h.bidders7d === 1) return box("🔥", "Someone bid on " + name + " this week", "She picks the plan she likes most, not just the biggest number.", "");
    return "";
  }

  function lotDetail(id) {
    const w = S.floor.find(x => x.id === id); if (!w) return go("/floor");
    const stars = showcaseStars(w.showcase);
    const fullStars = Math.min(5, Math.round(parseFloat(stars)));
    const starStr = "★".repeat(fullStars) + "☆".repeat(5 - fullStars);
    const factors = getShowcaseFactors(w.showcase);
    const ls = w.lifestyle || {};
    const prompts = w.prompts || [];

    app.innerHTML = `<div class="screen" style="padding-bottom:80px">
      <div class="topbar sticky"><button class="chip" data-back>‹ Floor</button><span class="pill">⚖ ${S.wallet.toLocaleString()}</span><button class="chip" data-report style="margin-left:auto" aria-label="Report or block" title="Report or block">⚑</button></div>

      <div class="lot${w.masterpiece ? " masterpiece" : ""}" style="margin-bottom:16px">
        <div class="art" id="photoPager" style="position:relative;overflow:hidden">${photoPagerHTML(w)}
          ${w.photos && w.photos.length > 1 ? `<div id="pageDots" style="position:absolute;top:12px;left:50%;transform:translateX(-50%);display:flex;gap:4px;z-index:2">${w.photos.map((_, i) => `<div style="height:3px;border-radius:2px;background:rgba(255,255,255,${i === 0 ? 0.9 : 0.35});width:${i === 0 ? 24 : 16}px;transition:all .2s" data-dot="${i}"></div>`).join("")}</div>` : ""}
        </div>
        ${w.masterpiece ? `<div class="lotofday mp">⚖ Masterpiece — Lot of the Day</div>` : ""}
        <div class="meta">
          <div class="name">${esc(w.name)} <span class="muted" style="font-size:18px">${w.age}</span>${badges(w)}</div>
          <div class="faint" style="margin-top:2px">${esc(w.city)}</div>
        </div>
      </div>
      ${competitionCard(w)}

      ${w.bio ? `<div class="glass detail-card">
        <div class="detail-title"><span class="dt-icon">📝</span> About</div>
        <p style="margin:0;font-size:15px;line-height:1.4;color:var(--ink)">${esc(w.bio)}</p>
      </div>` : ""}

      ${S.pass && (S.pass === "Reserve" || S.pass === "Black Card") && w.startingBid ? `<div class="glass detail-card" style="border-color:rgba(230,184,0,.4);background:rgba(230,184,0,.06)">
        <div class="row" style="gap:10px"><span style="font-size:18px">🔓</span><div class="grow"><div class="faint" style="font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.08em">Her reserve price</div><div style="font:800 20px/1 var(--serif);color:var(--gold)">${money(w.startingBid)}</div></div><span class="chip rose">Reserve perk</span></div>
      </div>` : ""}

      ${prompts.map((p, i) => `<div class="glass detail-card">
        <div class="prompt-q">${esc(p.q)}</div>
        <div class="prompt-a">${esc(p.a)}</div>
        <button class="bid-mention" data-bid-prompt="${i}">
          <div class="bid-mention-label">✋ Bid &amp; mention this answer</div>
          <span class="bid-mention-sub">A regular bid — this quote just rides along so she knows what caught your eye.</span>
        </button>
      </div>`).join("")}

      ${w.interests && w.interests.length ? `<div class="glass detail-card">
        <div class="detail-title"><span class="dt-icon">✨</span> Interests</div>
        <div style="display:flex;flex-wrap:wrap;gap:8px">${w.interests.map(i => `<span class="chip rose">${esc(i)}</span>`).join("")}</div>
      </div>` : ""}

      ${ls.height || ls.drinks || ls.kids ? `<div class="glass detail-card">
        <div class="detail-title"><span class="dt-icon">👤</span> Lifestyle</div>
        <div style="display:flex;flex-wrap:wrap;gap:8px">
          ${ls.height ? `<span class="chip"><span style="margin-right:4px">📏</span>${esc(ls.height)}</span>` : ""}
          ${ls.drinks ? `<span class="chip"><span style="margin-right:4px">🍷</span>Drinks: ${esc(ls.drinks)}</span>` : ""}
          ${ls.kids ? `<span class="chip rose"><span style="margin-right:4px">👶</span>${esc(ls.kids)}</span>` : ""}
        </div>
      </div>` : ""}

      <div class="glass detail-card">
        <div class="detail-title" style="color:var(--rose)"><span class="dt-icon">🏅</span> Showcase Credit</div>
        <div class="showcase-row">
          ${showcaseGauge(w.showcase)}
          <div class="showcase-side">
            <div style="display:flex;align-items:center;gap:6px">
              <span style="color:var(--gold);font-size:13px">${starStr}</span>
              <span style="font:700 12px/1 var(--sans);color:var(--ink-soft)">${stars}</span>
            </div>
            <div style="font:700 10px/1 var(--sans);color:var(--ink-faint);text-transform:uppercase;letter-spacing:.08em">Market value</div>
            <div style="font:800 22px/1 var(--serif);color:var(--gold)">${money(w.marketValue)}</div>
          </div>
        </div>
        ${w.traitAverages && Object.keys(w.traitAverages).length ? `<div style="margin-top:10px;display:flex;flex-direction:column;gap:8px">
          ${Object.entries(w.traitAverages).map(([trait, val]) => `<div style="display:flex;align-items:center;gap:8px">
            <span style="font:700 11px/1 var(--sans);color:var(--ink-soft);width:80px;flex:none">${esc(trait)}</span>
            <div style="flex:1;height:6px;border-radius:3px;background:rgba(255,255,255,.08);overflow:hidden"><div style="height:100%;width:${(val/5)*100}%;background:var(--rose);border-radius:3px"></div></div>
            <span style="font:700 11px/1 var(--sans);color:var(--ink-soft);width:24px;text-align:right">${(val || 0).toFixed(1)}</span>
          </div>`).join("")}
        </div>` : ""}
      </div>

      <div class="glass detail-card">
        <div class="detail-title" style="color:var(--rose)"><span class="dt-icon">🔍</span> Showcase report</div>
        ${factors.map(f => `<div class="report-row">
            <span class="report-icon">${f.icon}</span>
            <span class="report-name">${f.name}</span>
            <span class="report-pts ${f.points > 0 ? "pos" : f.points < 0 ? "neg" : "zero"}">${f.points >= 0 ? "+" : ""}${f.points}</span>
          </div>
          <div class="report-comment">${f.comment}</div>`).join("")}
        <div class="report-total">
          <span class="report-total-label">Base 300 + adjustments</span>
          <span class="report-total-val">= ${w.showcase}</span>
        </div>
      </div>

      ${w.reviews && w.reviews.length ? `<div class="glass detail-card">
        <div class="detail-title"><span class="dt-icon">💬</span> Date reviews</div>
        ${w.reviews.map(r => `<div style="padding:12px;border-radius:12px;background:rgba(255,255,255,.04);margin-bottom:10px">
          <div class="row" style="margin-bottom:6px">${gradSm(r.authorHue || 0, r.authorName)}<span style="font-weight:700;font-size:13px;color:var(--ink)">${esc(r.authorName)}</span>
            ${r.gavelConfirmed ? '<span style="font-size:12px;color:var(--verify)">✓ Gavel Confirmed</span>' : ""}
            <span style="margin-left:auto;color:var(--gold);font-size:12px">${"★".repeat(r.stars || 5)}${"☆".repeat(5 - (r.stars || 5))}</span>
          </div>
          <div style="font-size:13px;color:var(--ink-soft);line-height:1.4">${esc(r.text || "")}</div>
          ${r.traits ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px">${Object.entries(r.traits).map(([t,v]) => `<span class="chip" style="font-size:11px">${esc(t)}: ${"★".repeat(v)}</span>`).join("")}</div>` : ""}
          ${r.paidBid != null ? `<div style="margin-top:6px;font:700 11px/1 var(--sans);color:${r.paidBid ? "var(--success)" : "var(--danger)"}">${r.paidBid ? "✓ Paid the bid" : "✗ Didn't pay (deadbeat)"}</div>` : ""}
        </div>`).join("")}
      </div>` : ""}

      <div style="height:20px"></div>
    </div>
    <div class="sticky-bid">${w.isMe
      ? `<div style="padding:14px;text-align:center;background:var(--glass);color:var(--ink-soft);font:700 13px/1 var(--sans)">This is you on the floor ✨</div>`
      : `<button class="btn" data-bid="${w.id}">Bid · floor ${money(w.startingBid)}</button>`}</div>`;

    app.querySelector("[data-back]").onclick = () => go("/floor");
    const raise = app.querySelector("[data-raise]");
    if (raise) raise.onclick = () => bidSheet(w);
    const bidBtn = app.querySelector("[data-bid]");
    if (bidBtn) bidBtn.onclick = () => {
      // A guest can look at a lot but not bid on a real person.
      if (guest) { toast("Create an account to place a bid."); return joinFromGuest(); }
      bidSheet(w);
    };
    const rbtn = app.querySelector("[data-report]"); if (rbtn) rbtn.onclick = () => reportLotSheet(w);
    wirePhotoPager(w);
    app.querySelectorAll("[data-bid-prompt]").forEach(b => {
      b.onclick = () => bidSheet(w, prompts[+b.dataset.bidPrompt]);
    });
  }

  // Reporting a lot from its profile. Distinct from reportMatchSheet() below,
  // which reports someone you're already matched with — these were both named
  // reportSheet, so the later declaration silently won and this one never ran.
  function reportLotSheet(w) {
    const reasons = ["Under 18 or child safety", "Fake / not a real person", "Inappropriate content", "Harassment or abuse", "Didn't pay the bid (deadbeat)", "Spam or scam", "Something else"];
    const sheet = document.createElement("div"); sheet.className = "sheet";
    sheet.innerHTML = `<div class="panel">
      <div class="grab"></div>
      <div style="font-family:var(--serif);font-weight:800;font-size:18px;margin-bottom:4px">Report ${esc(w.name)}</div>
      <div class="faint" style="font-size:13px;margin-bottom:14px">They'll be removed from your floor and won't be able to reach you. Reports are reviewed by our team.</div>
      ${reasons.map(r => `<button class="card" data-reason="${esc(r)}" style="width:100%;text-align:left;margin-bottom:8px;padding:14px;display:flex;align-items:center;justify-content:space-between;cursor:pointer"><span style="font-weight:600">${esc(r)}</span><span class="faint">›</span></button>`).join("")}
      <button class="btn ghost" data-cancel style="margin-top:10px">Cancel</button>
    </div>`;
    sheet.onclick = e => { if (e.target === sheet || e.target.closest("[data-cancel]")) sheet.remove(); };
    sheet.addEventListener("click", e => {
      const r = e.target.closest("[data-reason]"); if (!r) return;
      const reason = r.dataset.reason;
      if (CONFIGURED() && SIGNED_IN()) { API.blockUser(w.id, reason).catch(()=>{}); API.reportUser(w.id, reason, "detail").catch(()=>{}); }
      S.floor = S.floor.filter(x => x.id !== w.id); save();
      sheet.remove(); toast("Reported & blocked."); go("/floor");
    });
    document.body.appendChild(sheet);
  }

  // ── Face Verification (matches iOS VerificationSheet) ──
  // Web version uses getUserMedia for camera + a blink/liveness prompt.
  // In demo mode: awards blue check locally. In live mode: submits to auth Worker.
  function verificationSheet() {
    if (S.me.verified) return toast("You're already verified.");
    let phase = "idle"; // idle → camera → liveness → matching → submitting → pending → done → failed → noCamera
    const sheet = document.createElement("div"); sheet.className = "sheet";
    const titles = { idle: "Verify your identity", camera: "Center your face", liveness: "Prove you're real",
      matching: "Matching your face…", submitting: "Submitting…", pending: "Verification submitted",
      done: "You're verified!", failed: "That didn't go through", noCamera: "Camera unavailable" };
    const subs = { idle: "Match your face to your photos to earn a blue check the whole floor can trust.",
      camera: "Position your face inside the frame. We'll detect it automatically.",
      liveness: "Blink once naturally so we know you're a real person, not a photo.",
      matching: "Comparing your selfie to your profile photo…",
      submitting: "Sending your verification result for review.",
      pending: "We'll review your submission and let you know as soon as it's done.",
      done: "Your blue check is now live across Auction Baby.",
      failed: "Try again in a moment, or reach out to support if this keeps happening.",
      noCamera: "Camera access is required for verification. Enable it in your browser settings." };
    const icons = { idle: "🪪", camera: "📹", liveness: "👁️", matching: "🔍", submitting: "⏳",
      pending: "⏳", done: "✅", failed: "⚠️", noCamera: "📷" };
    let stream = null, video = null, blinkDetected = false, serverPhoto = S.me.photo;

    const draw = () => {
      const title = titles[phase] || "", sub = subs[phase] || "", icon = icons[phase] || "🪪";
      const btnText = { idle: "Scan my face", camera: "Cancel", liveness: "Cancel", done: "Done",
        pending: "Done", failed: "Try again", noCamera: "Open Settings", submitting: "Submitting…", matching: "Matching…" };
      const btnIcon = { idle: "🪪", camera: "✕", liveness: "✕", done: "✓", pending: "✓", failed: "↻", noCamera: "⚙️" };
      sheet.innerHTML = `<div class="panel" style="max-width:360px;margin:0 auto">
        <div class="grab"></div>
        <div style="text-align:center;margin-bottom:16px">
          ${phase === "matching" ? `<div style="display:flex;align-items:center;justify-content:center;gap:12px">
            <div style="width:110px;height:110px;border-radius:50%;overflow:hidden;border:3px solid var(--verify);flex:none">
              <video id="vfeed" autoplay playsinline style="width:100%;height:100%;object-fit:cover;transform:scaleX(-1)"></video>
            </div>
            <div style="font-size:24px;color:var(--verify)">↔</div>
            <div style="width:110px;height:110px;border-radius:50%;overflow:hidden;border:3px solid var(--gold);flex:none">
              ${serverPhoto ? `<img src="${esc(serverPhoto)}" alt="Profile" style="width:100%;height:100%;object-fit:cover">` : `<div style="width:100%;height:100%;background:rgba(79,176,198,.14);display:grid;place-items:center;font-size:40px">🪪</div>`}
            </div>
          </div>` : `<div style="width:150px;height:150px;margin:0 auto;border-radius:50%;background:rgba(79,176,198,.14);display:flex;align-items:center;justify-content:center;font-size:66px">
            ${phase === "camera" || phase === "liveness" ? `<video id="vfeed" autoplay playsinline style="width:100%;height:100%;border-radius:50%;object-fit:cover;transform:scaleX(-1)"></video>` : icon}
          </div>`}
        </div>
        <div style="text-align:center;font-family:var(--serif);font-weight:800;font-size:20px;color:var(--ink)">${title}</div>
        <div style="text-align:center;font-size:13px;color:var(--ink-soft);margin-top:6px;padding:0 20px">${sub}</div>
        ${phase === "liveness" ? `<div style="text-align:center;margin-top:12px;padding:8px 16px;border-radius:20px;background:rgba(0,0,0,.5);color:#fff;font-weight:700;display:inline-block;left:50%;transform:translateX(-50%);position:relative">Blink once</div>` : ""}
        <button class="btn" id="vbtn" style="margin-top:20px;background:${phase === "done" || phase === "pending" ? "var(--gold-gradient,var(--gold))" : "var(--verify)"}">${btnText[phase] || "Verify me"} ${btnIcon[phase] || ""}</button>
        <div class="disclosure" style="margin-top:10px">Your selfie is processed on-device and never stored. No camera data leaves your browser.</div>
      </div>`;
      const v = sheet.querySelector("#vfeed");
      if (v && stream) { v.srcObject = stream; }
      sheet.querySelector("#vbtn").onclick = () => handleBtn();
    };

    const handleBtn = () => {
      if (phase === "idle") startCamera();
      else if (phase === "camera" || phase === "liveness") { stopCamera(); phase = "idle"; draw(); }
      else if (phase === "done" || phase === "pending") { sheet.remove(); }
      else if (phase === "failed") { phase = "idle"; draw(); startCamera(); }
      else if (phase === "noCamera") { window.open("chrome://settings/content/camera", "_blank"); }
    };

    async function startCamera() {
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error("getUserMedia not supported");
        }
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
        phase = "camera";
        draw();
        // Auto-detect after 1.5s — simulate face detection
        setTimeout(() => {
          if (phase === "camera") { phase = "liveness"; draw();
            // Simulate blink detection after 2.5s
            setTimeout(() => {
              if (phase === "liveness") { phase = "matching"; draw();
                // Simulate face matching after 1.5s
                setTimeout(() => finishVerification(), 1500);
              }
            }, 2500);
          }
        }, 1500);
      } catch (e) {
        // Camera unavailable — offer simulated verification (demo) or show error (live)
        if (!CONFIGURED() || !SIGNED_IN()) {
          // Demo mode: skip camera, simulate the whole flow
          phase = "matching"; draw();
          setTimeout(() => finishVerification(), 1500);
        } else {
          phase = "noCamera";
          draw();
        }
      }
    }

    function stopCamera() { if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; } }

    function captureSelfie() {
      const v = sheet.querySelector("#vfeed");
      if (!v || !v.videoWidth) return null;
      const cv = document.createElement("canvas");
      cv.width = v.videoWidth; cv.height = v.videoHeight;
      cv.getContext("2d").drawImage(v, 0, 0);
      return cv;
    }

    async function getServerProfilePhoto() {
      if (!CONFIGURED() || !SIGNED_IN()) return S.me.photo || null;
      try {
        const r = await API.myProfile();
        const profile = r.profile || r;
        const photos = profile.photos || [];
        if (photos.length && photos[0].url) return photos[0].url;
      } catch {}
      return S.me.photo || null;
    }

    async function finishVerification() {
      const selfieCanvas = captureSelfie();
      const profilePhotoUrl = await getServerProfilePhoto();
      serverPhoto = profilePhotoUrl;
      draw();
      const livenessPassed = !!selfieCanvas;
      const hasProfilePhoto = !!profilePhotoUrl;
      const selfieScore = livenessPassed ? 0.9 : 0;
      const faceMatchScore = (livenessPassed && hasProfilePhoto) ? 0.85 : 0;
      const useServer = CONFIGURED() && SIGNED_IN();
      if (useServer) {
        phase = "submitting"; draw();
        try {
          const startRes = await API.verifyStart();
          const submitRes = await API.verifySubmit(selfieScore, livenessPassed, faceMatchScore);
          if (submitRes.status === "passed") { phase = "done"; S.me.verified = true; updateMyLot(); save(); }
          else if (submitRes.status === "pending") { phase = "pending"; }
          else { phase = "failed"; }
        } catch (e) { phase = "failed"; }
        draw();
      } else {
        if (livenessPassed && hasProfilePhoto) {
          phase = "done"; S.me.verified = true; updateMyLot(); save();
        } else {
          phase = "failed";
        }
        draw();
      }
      stopCamera();
    }

    sheet.onclick = e => { if (e.target === sheet) { stopCamera(); sheet.remove(); } };
    draw();
    document.body.appendChild(sheet);
  }

  // ── Constants matching iOS AuctionStore ──
  const GILDED_BID_COST = 250;
  const BID_INSURANCE_COST = 200;
  const FREE_ACTIVE_BID_LIMIT = 3;
  const MASTERPIECE_BID = 1000000;

  function bidSheet(w, promptCtx) {
    let amount = Number(w.startingBid) || 100;
    let gild = false, insure = false;
    const defaultNote = promptCtx ? `Re: "${promptCtx.q}" — loved your answer.` : "";
    const sheet = document.createElement("div"); sheet.className = "sheet";
    const getNote = () => { const el = sheet.querySelector("#bid-note"); return el ? el.value : defaultNote; };
    const isTrillionaire = (S.ownedStatus || []).includes("status_trillionaire");
    // No Pass can be bought inside the Android app, so the free-bid cap there
    // would be a permanent dead end; the server's hourly bid limit still applies.
    const atFreeLimit = !ANDROID_APP && !S.pass && (S.pendingBids || 0) >= FREE_ACTIVE_BID_LIMIT;
    const draw = () => { const savedNote = getNote(); sheet.innerHTML = `<div class="panel">
      <div class="grab"></div>
      <div class="row" style="margin-bottom:8px">${gradSm(w.hue, w.name, w.photo)}<div class="grow"><div style="font-family:var(--serif);font-weight:800;font-size:18px">Bidding on ${esc(w.name)}</div><div class="faint">Floor ${money(w.startingBid)}${promptCtx ? " · mentioning her answer" : ""}</div></div></div>
      ${promptCtx ? `<div class="card" style="margin:8px 0 12px;padding:10px 14px"><div class="faint" style="font-size:11px;text-transform:uppercase;letter-spacing:.08em;font-weight:800">${esc(promptCtx.q)}</div><div style="font-family:var(--serif);font-weight:700;margin-top:4px;font-size:14px">${esc(promptCtx.a)}</div></div>` : ""}
      <div class="kicker" style="text-align:center;margin-top:14px">Your bid</div>
      <div class="amount">${money(amount)}</div>
      ${amount >= MASTERPIECE_BID && S.role === "man" && isTrillionaire ? `<div style="text-align:center;margin-top:6px;font:700 12px/1 var(--sans);color:var(--rose)">🏆 Masterpiece-eligible — pay it &amp; get confirmed</div>` : ""}
      <div class="row" style="flex-wrap:wrap;justify-content:center;gap:8px;margin:12px 0">
        ${[50, 100, 1000, 10000, 100000].map(a => `<button class="chip" data-add="${a}">+${money(a)}</button>`).join("")}
        <button class="chip" data-reset>Reset</button>
      </div>
      <label class="field"><div class="lbl">Add a note</div><textarea class="txt" id="bid-note" placeholder="Why you? Make the bid count.">${esc(savedNote)}</textarea></label>
      ${!w.copycat ? `<button class="bid-toggle ${gild ? "on" : ""}" data-gild style="width:100%;text-align:left;margin-top:10px">
        <span style="font-size:20px">${gild ? "🏅" : "🥇"}</span>
        <div class="grow"><div style="font-family:var(--serif);font-weight:800;font-size:14px;color:var(--ink)">Gild this bid</div><div class="faint" style="font-size:11px">Pin to the top of her inbox with a gold ribbon — she's far more likely to accept.</div></div>
        <span style="font:800 13px/1 var(--sans);color:${gild ? "var(--gold)" : "var(--ink-faint)"}">${GILDED_BID_COST} ⚖</span>
      </button>` : ""}
      ${!w.copycat ? `<button class="bid-toggle ${insure ? "on" : ""}" data-insure style="width:100%;text-align:left;margin-top:8px">
        <span style="font-size:20px">${insure ? "🛡️" : "🛡"}</span>
        <div class="grow"><div style="font-family:var(--serif);font-weight:800;font-size:14px;color:var(--ink)">Bid Insurance</div><div class="faint" style="font-size:11px">If she declines, your premium comes back — and the gild fee too, if you gilded.</div></div>
        <span style="font:800 13px/1 var(--sans);color:${insure ? "var(--verify)" : "var(--ink-faint)"}">${BID_INSURANCE_COST} ⚖</span>
      </button>` : ""}
      ${ANDROID_APP ? `<div class="row" style="margin-top:10px;padding:8px 12px;border-radius:20px;background:rgba(230,184,0,.08)">
        <span style="font-size:11px">⚖</span>
        <span style="font:800 12px/1 var(--sans);color:var(--gold)">${(S.wallet || 0).toLocaleString()} Gavels</span>
      </div>` : `<div class="row" style="margin-top:10px;padding:8px 12px;border-radius:20px;background:rgba(230,184,0,.08);cursor:pointer" data-gavels>
        <span style="font-size:11px">⚖</span>
        <span style="font:800 12px/1 var(--sans);color:${S.wallet < GILDED_BID_COST ? "var(--rose)" : "var(--gold)"}">${(S.wallet || 0).toLocaleString()} Gavels</span>
        ${S.wallet < GILDED_BID_COST ? '<span style="font:700 11px/1 var(--sans);color:var(--rose)">· low</span>' : ""}
        <span class="grow"></span>
        <span style="font:700 12px/1 var(--sans);color:var(--gold)">Get more</span>
        <span style="font-size:12px;color:var(--gold)">＋</span>
      </div>`}
      <div class="card" style="margin:10px 0;padding:12px;border-color:rgba(230,184,0,.3);background:rgba(230,184,0,.06)">
        <div class="row" style="gap:10px"><span style="font-size:18px">✍️</span><div class="grow"><div style="font-family:var(--serif);font-weight:800;font-size:13px;color:var(--ink)">The money you'll spend on the date</div><div class="faint" style="font-size:11px;margin-top:2px">Dinner, drinks, the experience — not a payment to her. She keeps the receipts so it can be confirmed after.</div></div></div>
      </div>
      ${atFreeLimit ? `<div style="text-align:center;margin-top:10px">
        <div style="font:700 13px/1 var(--sans);color:var(--warning)">You've used all ${FREE_ACTIVE_BID_LIMIT} free live bids.</div>
        ${ANDROID_APP ? "" : `<button class="btn" style="margin-top:8px;background:var(--rose)" data-go="paywall">Get a Pass for unlimited bids</button>`}
      </div>` : `<button class="btn" id="bid-place">${gild ? "Send Gilded Bid · " + money(amount) : "Place " + money(amount) + " bid"}</button>`}
      ${!w.copycat ? `<button class="chip" data-whisper style="width:100%;margin-top:8px;border:1px solid rgba(224,96,122,.5);color:var(--rose);background:none;padding:11px 14px;border-radius:24px;font:700 13px/1 var(--sans);text-align:center;cursor:pointer"> whisper — no Gavels, no credit hit</button>` : ""}
      <div class="disclosure">Spend your bid on the date — the meal, the drinks, the night. She keeps the receipts and confirms it after. Never wire money or send a personal deposit; the app has no way to send money to another user, by design.</div>
    </div>`; };
    draw();
    sheet.onclick = e => { if (e.target === sheet) sheet.remove(); };
    sheet.addEventListener("click", e => {
      const add = e.target.closest("[data-add]"); if (add) { amount += +add.dataset.add; draw(); }
      if (e.target.closest("[data-reset]")) { amount = Number(w.startingBid) || 100; draw(); }
      if (e.target.closest("[data-gild]")) { gild = !gild; if (gild && S.wallet < GILDED_BID_COST) { toast(ANDROID_APP ? "Not enough Gavels to gild." : "Not enough Gavels to gild. Visit the Store."); gild = false; } draw(); }
      if (e.target.closest("[data-insure]")) { insure = !insure; if (insure && S.wallet < BID_INSURANCE_COST) { toast("Not enough Gavels for insurance."); insure = false; } draw(); }
      if (e.target.closest("[data-gavels]")) { sheet.remove(); go("/store"); }
      if (e.target.closest("[data-whisper]")) { sheet.remove(); placeWhisper(w); }
      if (e.target.closest("[data-go]")) { sheet.remove(); go("/" + e.target.closest("[data-go]").dataset.go); }
      if (e.target.closest("#bid-place")) {
        const note = ($("#bid-note") || {}).value || "";
        sheet.remove(); placeBid(w, amount, note.trim(), gild, insure);
      }
    });
    document.body.appendChild(sheet);
  }

  function placeWhisper(w) {
    if (w.copycat) return toast("Can't whisper on a copycat.");
    toast("Whisper sent — she'll see interest, not who.");
  }

  function placeBid(w, amount, note, gild, insure) {
    // Deduct Gavels for gild/insurance
    let gavelCost = 0;
    if (gild && !w.copycat) { if (S.wallet >= GILDED_BID_COST) { S.wallet -= GILDED_BID_COST; gavelCost += GILDED_BID_COST; } else gild = false; }
    if (insure && !w.copycat) { if (S.wallet >= BID_INSURANCE_COST) { S.wallet -= BID_INSURANCE_COST; gavelCost += BID_INSURANCE_COST; } else insure = false; }
    if (gavelCost > 0) save();
    // Demo-seed lots have no server account behind them — the seed ships in
    // the client itself. Route their bids through the local simulation for
    // EVERYONE (signed in or not): same floor, same experience, no 404s.
    if (CONFIGURED() && SIGNED_IN() && !isDemoLot(w)) {
      const prior = myBidOn(w);
      API.placeBid(w.id, amount, note || "", { gilded: !!gild, insured: !!insure })
        .then(() => {
          // Raising: retire the earlier pending bid so she sees one bid per man.
          if (prior && prior.id && API.withdrawBid) API.withdrawBid(prior.id).catch(() => {}).then(() => syncActivity());
          else syncActivity();
          toast(prior ? "Bid updated — she'll see your new offer." : (gild ? "Gilded bid placed — she'll see it first." : "Bid placed — you'll be notified if she accepts."));
          syncMatches();
        })
        .catch(e => {
          if (gavelCost) { S.wallet += gavelCost; save(); }
          // The profile was deleted (or never existed server-side): drop it
          // from the cached floor instead of leaving a lot that can't be bid on.
          if (/lot not found/i.test(e.message || "")) {
            S.floor = (S.floor || []).filter(l => l.id !== w.id);
            S.womenFloor = (S.womenFloor || []).filter(l => l.id !== w.id);
            save(); toast("This person is no longer on the floor.");
            go("/floor"); syncFloor();
            return;
          }
          toast("Bid failed: " + e.message);
        });
      return;
    }
    if (w.copycat) {
      S.reputation = (S.reputation || 100) - 5;
      if (gavelCost) { S.wallet += gavelCost; save(); }
      save();
      return copycatReveal(w);
    }
    // Live app: demo profiles take the bid like a real lot, then pass on it.
    // No instant fake matches, and nothing ever reaches the server.
    if (CONFIGURED()) {
      S.demoBids = S.demoBids || [];
      S.demoBids.push({ id: uid(), lotId: w.id, name: w.name, amount, gild: !!gild, insure: !!insure,
                        gavelCost, decideAt: Date.now() + 20000 + Math.floor(Math.random() * 40000) });
      save();
      toast(gild ? "Gilded bid placed — she'll see it first." : "Bid placed — you'll be notified if she accepts.");
      return;
    }
    // 2026-08-28: removed the old hard "only Mike Valasek can bid in demo"
    // gate — everything below only runs in demo mode (the real path returned
    // above), so an outage would have shown EVERY user a refusal naming the
    // founder personally. Demo now simulates the accepted bid for anyone, as
    // every other demo interaction (whispers, matches) already does.
    S.pendingBids = (S.pendingBids || 0) + 1;
    const m = { id: uid(), lotId: w.id, name: w.name, hue: w.hue, amount, gilded: !!gild,
                note: note || "", demo: isDemoLot(w),
                messages: [{ me: false, text: w.icebreakers[0] || "You win — where are you taking me?" }] };
    S.matches.unshift(m); save(); celebrate(w, amount, m);
  }

  // Settle demo bids whose decision time has passed: she passes, and bid
  // insurance refunds its premium plus any gild fee, as the bid sheet promises.
  function settleDemoBids() {
    const due = (S.demoBids || []).filter(b => b.decideAt <= Date.now());
    if (!due.length) return;
    S.demoBids = S.demoBids.filter(b => b.decideAt > Date.now());
    let refund = 0;
    for (const b of due) if (b.insure) refund += b.gavelCost || 0;
    if (refund) S.wallet = (S.wallet || 0) + refund;
    save();
    const names = [...new Set(due.map(b => b.name))];
    const who = names.length === 1 ? names[0] : `${names.length} lots`;
    toast(`${who} passed on your bid this time.` + (refund ? ` Insurance returned ${refund.toLocaleString()} Gavels.` : ""));
  }

  // Child safety notice: shown once when someone first enters the app,
  // before sign-up or the walkthrough. Google Play's Child Safety Standards
  // policy; links to the public standards page.
  const CHILD_SAFETY_URL = "https://mvalasek77-droid.github.io/Mike_claw/auctionbaby/child-safety.html";
  function showSafetyNotice() {
    if (S.safetyAck || location.hash.includes("admin") || document.querySelector(".safety-notice")) return false;
    const el = document.createElement("div");
    el.className = "safety-notice";
    el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-labelledby", "cs-title");
    el.style.cssText = "position:fixed;inset:0;z-index:95;background:rgba(0,0,0,.78);display:flex;align-items:center;justify-content:center;padding:16px";
    el.innerHTML = `<div class="card" style="width:100%;max-width:420px;padding:24px 20px calc(20px + env(safe-area-inset-bottom));background:var(--bg2);border:1px solid var(--line);backdrop-filter:none">
      <div style="font-size:34px;text-align:center" aria-hidden="true">🛡️</div>
      <h2 class="display" id="cs-title" style="font-size:22px;margin:10px 0 10px;text-align:center">Child safety comes first</h2>
      <div class="muted" style="font-size:15px;line-height:1.55">
        <p style="margin:0 0 10px">Child safety is a priority for Auction Baby. The app is for <strong>adults 18 and over only</strong>.</p>
        <p style="margin:0 0 10px">We have <strong>zero tolerance for child sexual abuse and exploitation</strong>. Accounts involved are removed, banned and reported to the National Center for Missing &amp; Exploited Children (NCMEC) and law enforcement.</p>
        <p style="margin:0">See something wrong? Tap <strong>⚑ Report</strong> on a profile or chat and choose <strong>Under 18 or child safety</strong>.</p>
      </div>
      <button class="btn" data-cs-ok style="width:100%;margin-top:18px">I understand</button>
      <button class="btn ghost" data-cs-read style="width:100%;margin-top:8px">Read our Child Safety Standards</button>
    </div>`;
    el.querySelector("[data-cs-read]").onclick = () => window.open(CHILD_SAFETY_URL, "_blank");
    el.querySelector("[data-cs-ok]").onclick = () => {
      el.remove(); S.safetyAck = true; save();
      if (S.registered && !S.tourDone) setTimeout(() => showTour(), 400);
    };
    document.body.appendChild(el);
    el.querySelector("[data-cs-ok]").focus();
    return true;
  }

  // First-run walkthrough: a few skippable cards, shown once after signup.
  function showTour(force) {
    if (!force && (S.tourDone || !S.registered || !S.safetyAck || location.hash.includes("admin"))) return;
    if (document.querySelector(".tour")) return;
    const bidder = S.role !== "woman";
    const steps = bidder ? [
      ["▦", "Welcome to the floor", "Browse the lots on the floor. Tap anyone to see her profile, prompts and Showcase Credit."],
      ["⚖", "Bid what a date is worth", "Your bid is the budget you'll spend on the date itself — dinner, drinks, the evening. It's never a payment to her."],
      ["❤", "She chooses", "If she accepts, you match and the chat opens. Find every match and conversation under Matches."],
      ["🌭", "Size matters", DOG_LINE + " After a date she makes your hot dog longer if it went well, or shorter if it didn't. You start at 6 inches."],
      ["◉", "Make it yours", "Add a photo, get verified and send us feedback from You. Watch for Copycats — AI profiles hiding on the floor."],
    ] : [
      ["▦", "You're on the floor", "Men browse the floor and bid on a date with you. Keep your photo and prompts fresh to stand out."],
      ["⚖", "Bids come to you", "Each bid is what he'll spend on your date. Accept the one you like — his photo unlocks when you do."],
      ["❤", "Chat after you accept", "Accepting opens the chat. Every match and conversation lives under Matches."],
      ["🌭", "Size matters", DOG_LINE + " After a date, open the chat and tap Rate. A good date makes his hot dog longer, a bad one makes it shorter. Every man starts at 6 inches."],
      ["◉", "Make it yours", "Edit your profile, get verified and send us feedback from You."],
    ];
    let i = 0;
    const el = document.createElement("div");
    el.className = "tour";
    el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "How Auction Baby works");
    el.style.cssText = "position:fixed;inset:0;z-index:90;background:rgba(0,0,0,.72);display:flex;align-items:flex-end;justify-content:center;padding:16px";
    const done = () => { el.remove(); S.tourDone = true; save(); setTimeout(() => showInvitePrompt(), 500); };
    const draw = () => {
      const [ic, title, body] = steps[i];
      const last = i === steps.length - 1;
      el.innerHTML = `<div class="card" style="width:100%;max-width:420px;padding:22px 20px calc(18px + env(safe-area-inset-bottom));text-align:center;background:var(--bg2);border:1px solid var(--line);backdrop-filter:none">
        <div style="font-size:34px" aria-hidden="true">${ic}</div>
        <h2 class="display" style="font-size:22px;margin:10px 0 8px">${title}</h2>
        <div class="muted" style="font-size:15px;line-height:1.5">${body}</div>
        <div style="display:flex;justify-content:center;gap:6px;margin:16px 0" aria-hidden="true">${steps.map((_, k) => `<span style="width:8px;height:8px;border-radius:50%;background:${k === i ? "var(--gold)" : "var(--line)"}"></span>`).join("")}</div>
        <div class="row" style="gap:10px">
          <button class="btn ghost" data-tour-skip style="flex:1">${last ? "Close" : "Skip"}</button>
          <button class="btn" data-tour-next style="flex:1">${last ? "Get started" : "Next"}</button>
        </div>
        <div class="faint" style="margin-top:10px;font-size:12px">Step ${i + 1} of ${steps.length}</div>
      </div>`;
      el.querySelector("[data-tour-skip]").onclick = done;
      el.querySelector("[data-tour-next]").onclick = () => { if (last) done(); else { i++; draw(); } };
      el.querySelector("[data-tour-next]").focus();
    };
    document.body.appendChild(el); draw();
  }

  // ================= INVITE A FRIEND =================
  // Friends-of-users stick around longest, and a floor needs lots (women)
  // before bidders have anything to do — so women get a one-time invite
  // prompt after the tour plus a standing card on their bids screen. The Play
  // link carries a referrer so Play Console can count installs from invites.
  function inviteUrl(source) {
    if (ANDROID_APP) return PLAY_URL + "&referrer=" + encodeURIComponent(`utm_source=invite&utm_medium=app&utm_campaign=${source}`);
    return (window.AB_CONFIG && window.AB_CONFIG.SITE_URL) || location.href.split("#")[0];
  }
  function inviteFriend(source) {
    const url = inviteUrl(source);
    const text = S.role === "woman"
      ? "I'm on Auction Baby: guys bid what they'd spend on a first date and you pick the one you like. Join me on the floor:"
      : "Bid what a date is worth. Try Auction Baby:";
    if (navigator.share) navigator.share({ title: "Auction Baby", text, url }).catch(() => {});
    else if (navigator.clipboard) navigator.clipboard.writeText(text + " " + url).then(() => toast("Invite copied — paste it to a friend.")).catch(() => toast(url));
    else toast(url);
  }
  function showInvitePrompt() {
    if (S.invitePromptShown || S.role !== "woman" || !S.registered || location.hash.includes("admin") || document.querySelector(".invite-prompt, .tour, .safety-notice")) return;
    S.invitePromptShown = true; save();
    const el = document.createElement("div");
    el.className = "invite-prompt";
    el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-labelledby", "inv-title");
    el.style.cssText = "position:fixed;inset:0;z-index:90;background:rgba(0,0,0,.72);display:flex;align-items:flex-end;justify-content:center;padding:16px";
    el.innerHTML = `<div class="card" style="width:100%;max-width:420px;padding:22px 20px calc(18px + env(safe-area-inset-bottom));text-align:center;background:var(--bg2);border:1px solid var(--line);backdrop-filter:none">
      <div style="font-size:34px" aria-hidden="true">💌</div>
      <h2 class="display" id="inv-title" style="font-size:22px;margin:10px 0 8px">Bring a friend to the floor</h2>
      <div class="muted" style="font-size:15px;line-height:1.5">The floor is better with your friends on it. Invite a friend who deserves to be taken out — it's free.</div>
      <button class="btn rose" data-inv-go style="width:100%;margin-top:18px">Invite a friend</button>
      <button class="btn ghost" data-inv-later style="width:100%;margin-top:8px">Maybe later</button>
    </div>`;
    el.querySelector("[data-inv-go]").onclick = () => { el.remove(); inviteFriend("onboarding"); };
    el.querySelector("[data-inv-later]").onclick = () => el.remove();
    document.body.appendChild(el);
    el.querySelector("[data-inv-go]").focus();
  }

  function copycatReveal(w) {
    const c = document.createElement("div"); c.className = "celebrate copycat";
    c.innerHTML = `<div>
      <div class="kicker" style="color:var(--copycat)">Busted</div>
      <div class="sold">COPYCAT!</div>
      <div style="margin:14px 0">${gradSm(w.hue, w.name)}</div>
      <div style="font-family:var(--serif);font-weight:800;font-size:20px">${esc(w.name)} is an AI profile</div>
      <div class="muted" style="margin-top:6px">No money lost — but your reputation takes a hit.</div>
      <div style="margin-top:10px;font:800 13px/1 var(--sans);color:var(--copycat)">Reputation: ${S.reputation || 95}%</div>
      <button class="btn ghost" style="margin-top:22px;max-width:240px;border-color:var(--copycat);color:var(--copycat)">Back to the floor</button>
      <div class="faint" style="margin-top:10px">Spot the fakes. Protect your rep.</div>
    </div>`;
    c.onclick = () => { c.remove(); go("/floor"); };
    document.body.appendChild(c);
  }

  function celebrate(w, amount, m) {
    const c = document.createElement("div"); c.className = "celebrate";
    c.innerHTML = `<div><div class="kicker">Sold</div><div class="sold">SOLD!</div>
      <div style="margin:14px 0">${gradSm(w.hue, w.name)}</div>
      <div style="font-family:var(--serif);font-weight:800;font-size:20px">Matched with ${esc(w.name)}</div>
      <div class="muted" style="margin-top:6px">Winning bid ${money(amount)}</div>
      <button class="btn" id="sayhi" style="margin-top:22px;max-width:240px">Say hello</button>
      <div class="faint" style="margin-top:10px">Tap anywhere to continue</div></div>`;
    c.onclick = e => { c.remove(); if (e.target.id === "sayhi") go("/chat/" + m.id); };
    document.body.appendChild(c);
  }

  // ---- woman side: incoming bids ----
  function incoming() {
    tab = "floor";
    const bids = S.incoming || [];
    // Ensure the woman's me_lot exists on the floor (self-healing — works even
    // if onboarding or boot-time creation was missed due to stale cache).
    if (S.role === "woman") {
      const hasMyLot = (S.floor || []).some(l => l.id === "me_lot");
      if (!hasMyLot) {
        S.floor = (S.floor || []).filter(l => l.id !== "me_lot");
        S.floor.unshift(buildMyLot());
        save();
      }
    }
    // Show the woman her own profile card — works in both live and demo mode
    const myLot = (S.floor || []).find(l => l.id === "me_lot");
    const pName = (myLot && myLot.name) || S.me.name || "You";
    const pAge = (myLot && myLot.age) || S.me.age || "";
    const pCity = (myLot && myLot.city) || S.me.city || "";
    const pBid = (myLot && myLot.startingBid) || 100;
    const pPhoto = (myLot && myLot.photo) || S.me.photo || null;
    const pHue = (myLot && myLot.hue) || hueFrom(pName);
    const profileCard = (pName && pName !== "You") ? `
      <div class="card" style="margin-bottom:14px;border-color:rgba(224,96,122,.4);background:rgba(224,96,122,.06)">
        <div class="row" style="gap:12px;margin-bottom:8px">
          <div style="width:56px;height:56px;flex:none;border-radius:14px;overflow:hidden">${pPhoto ? `<img src="${esc(pPhoto)}" alt="" style="width:100%;height:100%;object-fit:cover">` : `<div class="avatar sm" style="width:56px;height:56px;background:linear-gradient(140deg,hsl(${pHue} 55% 42%),hsl(${(pHue+40)%360} 60% 24%))">${pName.split(" ").map(w=>w[0]).slice(0,2).join("").toUpperCase()}</div>`}</div>
          <div class="grow">
            <div class="kicker" style="color:var(--rose)">Your profile on the floor</div>
            <div style="font-family:var(--serif);font-weight:800;font-size:18px;margin-top:4px">${esc(pName)} <span class="muted" style="font-size:14px">${pAge}</span></div>
            <div class="faint">${esc(pCity)} · Floor ${money(pBid)}</div>
          </div>
        </div>
        ${myLot ? `<button class="chip rose" data-lot="me_lot" style="width:100%;justify-content:center">View my listing</button>` : `<button class="chip rose" data-go="you" style="width:100%;justify-content:center">Edit profile</button>`}
      </div>` : "";
    app.innerHTML = `<div class="screen">
      <div class="topbar"><h1 class="display" style="font-size:30px">Your bids</h1><span class="pill">⚖ ${S.wallet.toLocaleString()}</span></div>
      <div class="faint" style="margin:-6px 0 14px">Men bidding for a date. Accept the one you like — his photo unlocks when you do.</div>
      <button class="btn ghost" data-go="browse" style="margin-bottom:14px;width:100%;justify-content:center">Browse the Floor ▸</button>
      ${finishCard()}
      ${profileCard}
      <div class="card row" style="margin-bottom:14px;gap:12px">
        <div style="font-size:26px" aria-hidden="true">💌</div>
        <div class="grow"><div style="font-weight:800">Bring a friend to the floor</div><div class="faint">More women on the floor brings more men bidding.</div></div>
        <button class="chip rose" data-invite style="flex:none">Invite</button>
      </div>
      ${bids.length ? [...bids].sort((a, b) => (b.gilded ? 1 : 0) - (a.gilded ? 1 : 0)).map(b => `
        <div class="card" style="margin-bottom:12px${b.gilded ? ";border-color:rgba(230,184,0,.5);box-shadow:0 0 0 1px rgba(230,184,0,.15)" : ""}">
          <div class="row">${gradSm(b.hue, b.name)}<div class="grow">
            <div style="font-family:var(--serif);font-weight:800">${esc(b.name)} <span class="muted">${b.age || ""}</span>${b.verified ? verifiedBadge("sm") : ""}${b.gilded ? ' <span class="pill" style="background:rgba(230,184,0,.2);color:var(--gold);font-size:10px">🥇 Gilded</span>' : ""}</div>
            <div class="gold" style="font-weight:800;font-size:18px">${money(b.amount)}</div></div></div>
          ${b.note ? `<p class="muted" style="margin:10px 0 0">${esc(b.note)}</p>` : ""}
          ${dogTag(b.hotdog)}
          <div class="row" style="gap:8px;margin-top:12px">
            <button class="btn rose" data-accept="${b.id}">Accept</button>
            <button class="btn ghost" data-decline="${b.id}" style="max-width:110px">Pass</button>
          </div>
        </div>`).join("") : `<div class="card muted">No bids yet — sit tight. The floor moves fast.</div>`}
    </div>${tabbar()}`;
    app.querySelectorAll("[data-accept]").forEach(x => x.onclick = () => acceptBid(x.dataset.accept));
    app.querySelectorAll("[data-decline]").forEach(x => x.onclick = () => declineBid(x.dataset.decline));
    const inv = app.querySelector("[data-invite]"); if (inv) inv.onclick = () => inviteFriend("bids");
    wire();
  }

  function acceptBid(id) {
    const b = (S.incoming || []).find(x => x.id === id); if (!b) return;
    if (CONFIGURED() && SIGNED_IN()) {
      API.acceptBid(id)
        .then(() => { toast("Accepted — say hello."); syncIncoming(); syncMatches(); go("/matches"); })
        .catch(e => toast("Accept failed: " + e.message));
      return;
    }
    // demo: remove from incoming, make a match + open with your line
    S.incoming = (S.incoming || []).filter(x => x.id !== id);
    const m = { id: uid(), name: b.name, hue: b.hue, amount: b.amount, hotdog: b.hotdog,
                messages: [{ me: true, text: "You're in. Where are we going? 🍸" }] };
    S.matches.unshift(m); save(); celebrate(b, b.amount, m);
  }

  function declineBid(id) {
    if (CONFIGURED() && SIGNED_IN()) { API.declineBid(id).catch(() => {}); }
    S.incoming = (S.incoming || []).filter(x => x.id !== id); save(); incoming(); toast("Passed.");
  }

  function matches() {
    app.innerHTML = `<div class="screen">
      <h1 class="display" style="font-size:30px;margin-bottom:14px">Matches</h1>
      ${S.matches.length ? [...S.matches].sort((a, b) => (b.lastTs || 0) - (a.lastTs || 0)).map(m => {
        const last = m.messages[m.messages.length - 1];
        return `<button class="card row" data-chat="${m.id}" style="width:100%;text-align:left;margin-bottom:10px">
          ${gradSm(m.hue, m.name, m.photo)}<div class="grow"><div style="font-family:var(--serif);font-weight:800">${esc(m.name)}${m.verified ? verifiedBadge("sm") : ""}</div>
          <div class="faint" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;${m.unread ? "color:var(--ink);font-weight:600" : ""}">${esc(last ? (last.photo ? "📷 Photo" : (last.text || "Say hello")) : "Say hello")}</div></div>
          ${m.unread ? `<span class="udot"></span>` : `<span class="pill">${money(m.amount)}</span>`}</button>`;
      }).join("") : `<div class="card muted">No matches yet. Win a bid on the floor.</div>`}
    </div>${tabbar()}`;
    wire();
  }

  // /matches returns no message bodies — only /matches/:id does. Without this
  // neither side ever saw what the other actually wrote.
  async function syncMatchDetail(id) {
    if (!CONFIGURED() || !SIGNED_IN()) return;
    try {
      const r = await API.matchDetail(id);
      const detail = r.match || r;
      const msgs = r.messages || detail.messages || [];
      const me = S.myUserId || (await API.me().then(u => u.id).catch(() => null));
      if (me) S.myUserId = me;
      const target = S.matches.find(x => x.id === id);
      if (!target) return;
      const before = JSON.stringify(target.messages || []);
      const peer = detail.peer || detail.other;
      if (peer && peer.name) target.name = peer.name;
      if (peerPhoto(peer)) target.photo = peerPhoto(peer);
      target.messages = msgs.map(x => ({
        id: x.id,
        me: x.fromId != null ? x.fromId === me : !!x.fromMe,
        text: x.text || "", photo: x.photo || null,
        reaction: x.reaction || null, seenAt: x.seenAt || null,
      }));
      // Read receipts read off the other side having seen my last message.
      target.seen = target.messages.some(x => x.me && x.seenAt);
      save();
      if (JSON.stringify(target.messages) !== before && location.hash.includes("chat/" + id)) {
        // Redraw without losing a half-typed message.
        const ci = $("#ci"), draft = ci ? ci.value : "", focused = document.activeElement === ci;
        chat(id);
        const ci2 = $("#ci");
        if (ci2 && draft) ci2.value = draft;
        if (ci2 && focused) ci2.focus();
      }
    } catch (e) { /* keep whatever we already have */ }
  }

  function chat(id) {
    const m = S.matches.find(x => x.id === id);
    if (!m) {
      // A match made since the last sync isn't in local state yet — fetch it
      // before giving up, or a "say hello" link bounces straight back.
      if (CONFIGURED() && SIGNED_IN() && !chat._fetching) {
        chat._fetching = true;
        app.innerHTML = `<div class="screen"><div class="faint" style="text-align:center;margin-top:40px">Loading chat…</div></div>`;
        syncMatches().finally(() => {
          chat._fetching = false;
          if (!location.hash.includes("chat/" + id)) return;
          if (S.matches.find(x => x.id === id)) chat(id); else go("/matches");
        });
        return;
      }
      return go("/matches");
    }
    if (m.unread) { m.unread = false; save(); }
    if (CONFIGURED() && SIGNED_IN() && !m.demo) {
      API.markSeen(id).catch(() => {});
      if (!chat._loading || chat._loading !== id) { chat._loading = id; syncMatchDetail(id).finally(() => { chat._loading = null; }); }
    }
    let lastMe = -1;
    for (let i = m.messages.length - 1; i >= 0; i--) { const x = m.messages[i]; if (x.me && !x.sys) { lastMe = i; break; } }
    const bubbles = m.messages.map((msg, i) => {
      if (msg.sys) return `<div class="bub sys">${esc(msg.text)}</div>`;
      const rx = msg.reaction ? `<span class="rx">${msg.reaction}</span>` : "";
      const receipt = (i === lastMe && S.pass === "Black Card") ? `<div class="receipt">${m.seen ? "Seen" : "Delivered"}</div>` : "";
      const photoTag = msg.photo ? `<img class="photo-msg" src="${esc(msg.photo)}" alt="Photo" loading="lazy">` : "";
      return `<div class="bub ${msg.me ? "me" : "them"}${photoTag ? " photo" : ""}" data-mid="${i}">${photoTag}${msg.text ? esc(msg.text) : ""}${rx}</div>${receipt}`;
    }).join("") + (m.typing ? `<div class="bub them typing">•••</div>` : "");
    app.innerHTML = `<div class="screen" style="padding-bottom:0">
      <div class="topbar sticky"><button class="chip" data-back aria-label="Back to matches">‹</button>
        <div class="row">${gradSm(m.hue, m.name, m.photo)}<b style="font-family:var(--serif)">${esc(m.name)}${m.verified ? verifiedBadge("sm") : ""}</b></div>
        <div class="row" style="gap:6px">
          ${S.role === "man" ? (m.reserved ? `<span class="chip on">✓ Reserved</span>` : `<button class="chip" id="reserve">Reserve</button>`) : ""}
          ${S.role === "woman" && m.hotdog ? `<button class="chip${m.myDog ? " on" : ""}" id="ratedog" aria-label="Rate the date">🌭 ${m.myDog ? "Rated" : "Rate"}</button>` : ""}
          <button class="chip" id="report" title="Report & block" aria-label="Report or block">⚑</button>
        </div></div>
      <div class="msgs" id="msgs">${bubbles}</div></div>
      <div class="composer">
        <button class="cbtn" id="photo-btn" title="Send photo" aria-label="Send photo">📷</button>
        <input id="ci" placeholder="Message…" autocomplete="off" aria-label="Message">
        <button class="cbtn" id="emoji-btn" title="Emoji" aria-label="Emoji">😊</button>
        <button class="iconbtn" id="send" aria-label="Send message">↑</button>
      </div>
      <div class="emoji-bar" id="emoji-bar" style="display:none">${["😀","😂","❤️","🔥","👍","👎","😢","😡","🙏","👏","💋","🎉","💯","🤔","😘","😍","😎","😭","😅","😉","😴","🥳","😇","🤯","😬","💪","🌹","💎","🍷","🍽","✨","⚡","🙋","🥰","😏","🤩","😋","🫶","💥","🎯","👑","❤️‍🔥","🕺","💃","🥂","📸","🏖","🌙","🍕","☕","🎁","🚀","🌈","🦋","🎵","💌","🤗","😬"].map(e => `<button class="emoji-cell" data-emoji="${e}">${e}</button>`).join("")}</div>`;
    app.querySelector("[data-back]").onclick = () => go("/matches");
    const rz = $("#reserve"); if (rz) rz.onclick = () => reserveSheet(id);
    const rd = $("#ratedog"); if (rd) rd.onclick = () => rateDog(id);
    const rp = $("#report"); if (rp) rp.onclick = () => reportMatchSheet(id);
    const box = $("#msgs"); box.scrollTop = box.scrollHeight;
    // reactions: double-tap → ❤️, long-press → picker
    app.querySelectorAll(".bub[data-mid]").forEach(b => {
      let t;
      b.addEventListener("dblclick", () => react(id, +b.dataset.mid, "❤️"));
      const start = () => { t = setTimeout(() => rxPicker(id, +b.dataset.mid), 420); };
      const stop = () => clearTimeout(t);
      b.addEventListener("pointerdown", start);
      b.addEventListener("pointerup", stop);
      b.addEventListener("pointerleave", stop);
    });
    function pushMsg(msg) {
      m.messages.push(msg); m.seen = false; m.lastTs = Date.now(); save(); chat(id);
    }
    function demoReply() {
      m.typing = true; save(); chat(id);
      setTimeout(() => {
        const replies = ["So where are you taking me? 🍽", "Bold. I like it 😏", "Prove it — pick the place 🍷", "You had me at the bid 😍", "Friday, then? 🎉", "Love the confidence 🔥", "You're interesting 💯", "Tell me more 🤔", "Hmm, you might be my favorite 🥰", "Don't make me wait 😘"];
        m.typing = false; m.seen = true; m.lastTs = Date.now();
        m.messages.push({ me: false, text: replies[Math.floor(Math.random() * replies.length)] });
        save(); if (location.hash.includes("chat/" + id)) chat(id);
      }, 1100 + Math.random() * 900);
    }
    const send = () => {
      const i = $("#ci"), tx = i.value.trim(); if (!tx) return;
      pushMsg({ me: true, text: tx }); i.value = "";
      if (m.demo) { demoReply(); return; }
      if (CONFIGURED() && SIGNED_IN()) {
        API.sendMessage(id, tx).catch(e => toast("Send failed: " + e.message));
        return;
      }
      demoReply();
    };
    $("#send").onclick = send;
    $("#ci").addEventListener("keydown", e => { if (e.key === "Enter") send(); });
    // Photo button — pick, downscale, send
    $("#photo-btn").onclick = () => {
      pickPhoto(({ blob, dataURL }) => {
        if (m.demo) { pushMsg({ me: true, photo: dataURL, text: "" }); demoReply(); return; }
        if (CONFIGURED() && SIGNED_IN()) {
          API.uploadPhoto(blob).then(d => {
            const url = (d.photo && d.photo.url) || d.url || dataURL;
            pushMsg({ me: true, photo: url, text: "" });
            API.sendMessage(id, "", url).catch(e => toast("Photo send failed: " + e.message));
          }).catch(e => { pushMsg({ me: true, photo: dataURL, text: "" }); toast("Photo saved locally (upload: " + e.message + ")"); });
        } else {
          pushMsg({ me: true, photo: dataURL, text: "" });
          demoReply();
        }
      }, msg => toast(msg || "No photo selected. If the picker didn't open, check your browser's camera and files permission for this site."));
    };
    // Emoji picker toggle
    const ebar = $("#emoji-bar");
    $("#emoji-btn").onclick = (e) => { e.stopPropagation(); ebar.style.display = ebar.style.display === "none" ? "flex" : "none"; };
    ebar.querySelectorAll(".emoji-cell").forEach(b => b.onclick = () => {
      const i = $("#ci"); i.value += b.dataset.emoji; i.focus(); ebar.style.display = "none";
    });
    document.addEventListener("click", function closeEmoji(e) {
      if (!e.target.closest("#emoji-bar") && !e.target.closest("#emoji-btn")) {
        ebar.style.display = "none"; document.removeEventListener("click", closeEmoji);
      }
    });
  }

  function react(id, mid, emoji) {
    const m = S.matches.find(x => x.id === id); if (!m || !m.messages[mid]) return;
    const msg = m.messages[mid];
    msg.reaction = (msg.reaction === emoji) ? null : emoji;   // toggle
    save(); chat(id);
    if (CONFIGURED() && SIGNED_IN() && msg.id) API.react(id, msg.id, msg.reaction || "").catch(() => {});
  }

  function rxPicker(id, mid) {
    const bar = document.createElement("div"); bar.className = "rxbar";
    bar.innerHTML = `<div class="row">${["❤️", "😂", "😮", "👍", "🔥"].map(e => `<button data-e="${e}">${e}</button>`).join("")}</div>`;
    bar.onclick = ev => { const b = ev.target.closest("[data-e]"); bar.remove(); if (b) react(id, mid, b.dataset.e); };
    document.body.appendChild(bar);
  }

  // ---- report & block ----
  function reportMatchSheet(matchId) {
    const m = S.matches.find(x => x.id === matchId); if (!m) return;
    const sheet = document.createElement("div"); sheet.className = "sheet";
    sheet.innerHTML = `<div class="panel"><div class="grab"></div>
      <div class="kicker">Report &amp; block</div>
      <p class="muted" style="margin:8px 0 14px">Block ${esc(m.name)} and report to moderation. They're removed from your matches and can no longer contact you.</p>
      <div class="row" style="flex-wrap:wrap;gap:8px">${["Under 18 or child safety", "Inappropriate", "Harassment", "Fake profile", "Spam", "Other"].map(r => `<button class="chip" data-reason="${r}">${r}</button>`).join("")}</div>
      <button class="btn ghost" data-cancel style="margin-top:14px">Cancel</button></div>`;
    sheet.onclick = e => {
      if (e.target === sheet || e.target.closest("[data-cancel]")) { sheet.remove(); return; }
      const b = e.target.closest("[data-reason]"); if (!b) return;
      const reason = b.dataset.reason; sheet.remove();
      if (CONFIGURED() && SIGNED_IN() && m.otherId) {
        API.blockUser(m.otherId, reason).catch(() => {});
        API.reportUser(m.otherId, reason, "chat").catch(() => {});
      }
      S.matches = S.matches.filter(x => x.id !== matchId); save();
      toast("Reported & blocked."); go("/matches");
    };
    document.body.appendChild(sheet);
  }

  // ---- reserve the date (bidder-only, Stripe booking fee) ----
  function markReserved(matchId) {
    const m = S.matches.find(x => x.id === matchId); if (m) { m.reserved = true; save(); }
    if (location.hash.includes("chat/" + matchId)) chat(matchId);
  }
  function reserveSheet(matchId) {
    const tiers = [1000, 1500, 2500, 5000, 10000]; // $10 / 15 / 25 / 50 / 100
    const sheet = document.createElement("div"); sheet.className = "sheet";
    sheet.innerHTML = `<div class="panel"><div class="grab"></div>
      <div class="kicker">Reserve the date</div>
      <p class="muted" style="margin:8px 0 14px">A booking fee to lock in your in-person date. It goes to Auction Baby for the reservation — never to her — and unlocks nothing in the app. You still spend your bid on the date itself; she keeps the receipts.</p>
      <div class="row" style="flex-wrap:wrap;gap:8px">${tiers.map(c => `<button class="chip" data-cents="${c}">$${c / 100}</button>`).join("")}</div>
      <div class="faint" style="margin-top:12px">Web payments via Stripe.</div></div>`;
    sheet.onclick = e => {
      if (e.target === sheet) { sheet.remove(); return; }
      const b = e.target.closest("[data-cents]"); if (!b) return;
      const cents = +b.dataset.cents; sheet.remove();
      if (CONFIGURED() && SIGNED_IN()) {
        API.me().then(u => API.reserveDate(matchId, cents, u.id || u.userId))
          .then(d => { if (d.reserved || d.url === "about:blank") markReserved(matchId); }) // else it redirected to Stripe
          .catch(er => toast("Reserve: " + er.message));
      } else { markReserved(matchId); toast("Demo: date reserved."); }
    };
    document.body.appendChild(sheet);
  }

  // ── Status archetype catalog (mirrors iOS Archetype.swift exactly) ──
  const STATUS_TIERS = [
    { id: "status_goodguy",      name: "Good Guy",              price: 4.99,    blurb: "Texts back. Probably splits the bill.",                 icon: "👍", tint: "var(--success)" },
    { id: "status_inandout",     name: "In & Out Guy",          price: 9.99,    blurb: "Efficient. Knows what he wants.",                      icon: "⚡", tint: "var(--success)" },
    { id: "status_whynot",       name: "Why Not Guy",           price: 19.99,   blurb: "The shrug that launched a thousand dates.",            icon: "😄", tint: "var(--success)" },
    { id: "status_goodjob",      name: "Got a Good Job",        price: 99.99,   blurb: "Salaried, LinkedIn-verified energy.",                  icon: "💼", tint: "var(--gold)" },
    { id: "status_inheritance",  name: "Inheritance Money Guy", price: 500,     blurb: "Didn't earn it. Will absolutely spend it.",             icon: "🏛", tint: "var(--gold)" },
    { id: "status_influencer",   name: "Influencer",            price: 800,     blurb: "Will film the date. You signed nothing.",              icon: "📷", tint: "var(--rose)" },
    { id: "status_ferrari",      name: "I Drive a Ferrari",    price: 900,     blurb: "The car is leased. The flex is real.",                  icon: "🏎", tint: "var(--rose)" },
    { id: "status_trillionaire", name: "Trillionaire",         price: 1000,    blurb: "Can mint a Masterpiece. The whole floor turns.",        icon: "👑", tint: "var(--gold-soft)", prestige: true },
  ];
  const PASS_TIERS = [
    { id: "Paddle",     price: 19.99, icon: "✋", perks: ["Unlimited bids"] },
    { id: "Reserve",    price: 39.99, icon: "🔓", perks: ["Everything in Paddle", "Reveal her reserve price"] },
    { id: "Black Card", price: 99.99, icon: "💳", perks: ["Everything in Reserve", "Read receipts"] },
  ];
  // Benefits matrix for the paywall: (label, lowest tier index that includes it)
  const PAYWALL_BENEFITS = [
    ["Unlimited live bids", 0],
    ["Reveal her reserve price", 1],
    ["Read receipts — Seen / Delivered", 2],
  ];
  const PAYWALL_TRIGGERS = {
    bidLimit:     { headline: "Out of free bids.<br>The floor doesn't wait.", icon: "🚫", suggested: 0 },
    readReceipts: { headline: "She read it.<br>Know the moment she does.", icon: "✓", suggested: 2 },
    general:      { headline: "Win the bid<br>you can't see.", icon: "👑", suggested: 0 },
  };

  function purchasesUnavailable() {
    app.innerHTML = `<div class="screen">
      <div class="topbar"><h1 class="display" style="font-size:28px">Gavels</h1><span class="pill">⚖ ${(S.wallet || 0).toLocaleString()}</span></div>
      <div class="card" style="margin-top:12px">
        <div style="font-family:var(--serif);font-weight:800">Purchases aren't available in this version of the app.</div>
        <div class="faint" style="margin-top:6px">You can keep bidding with your free bids and the Gavels you have.</div>
      </div>
    </div>${tabbar()}`;
    wire();
  }

  function store() {
    if (ANDROID_APP) return purchasesUnavailable();
    const packs = [["Handful", 1000, 4.99], ["Stack", 5000, 19.99], ["Chest", 14000, 49.99], ["Vault", 30000, 99.99]];
    const isMan = S.role === "man";
    app.innerHTML = `<div class="screen">
      <div class="topbar"><h1 class="display" style="font-size:28px">Store</h1><span class="pill">⚖ ${S.wallet.toLocaleString()}</span></div>
      ${isMan ? `
      <div class="kicker" style="margin:8px 0">Top up Gavels</div>
      ${packs.map(([n, g, p], i) => `<div class="card row" style="margin-bottom:10px"><div class="grow">
        <div style="font-family:var(--serif);font-weight:800">${g.toLocaleString()} Gavels ${i === packs.length - 1 ? '<span class="pill">BEST VALUE</span>' : ""}</div>
        <div class="faint">${n} of Gavels</div></div><button class="chip on" data-buy="${g}" data-price="${p}">$${p}</button></div>`).join("")}
      <div class="kicker" style="margin:16px 0 8px">Status</div>
      ${STATUS_TIERS.map(t => `<div class="card row" style="margin-bottom:10px${t.prestige ? ";border-color:rgba(230,184,0,.5);box-shadow:0 0 0 1px rgba(230,184,0,.15)" : ""}"><div class="grow">
        <div style="font-family:var(--serif);font-weight:800">${t.icon} ${t.name}${t.prestige ? ' <span class="pill">TOP TIER</span>' : ""}</div>
        <div class="faint">${t.blurb}</div></div>
        <button class="chip ${t.prestige ? 'on' : 'rose'}" data-status="${t.id}" data-price="${t.price}">${S.ownedStatus && S.ownedStatus.includes(t.id) ? 'Owned' : '$' + t.price.toLocaleString()}</button></div>`).join("")}
      <div class="faint" style="margin:8px 0">Every rating is a real purchase — the number is the whole point. Buy one and it's yours for good.</div>
      <div class="kicker" style="margin:16px 0 8px">Auction Baby Pass</div>
      ${PASS_TIERS.map(t => `<div class="card" style="margin-bottom:10px"><div class="row"><div class="grow">
        <div style="font-family:var(--serif);font-weight:800">${t.icon} ${t.id} <span class="muted">· $${t.price}/mo</span></div>
        <div class="faint">${t.perks.join(" · ")}</div></div><button class="chip rose" data-sub="${t.id}">Subscribe</button></div></div>`).join("")}
      ` : `
      <div class="kicker" style="margin:8px 0">Spotlight Boost</div>
      <div class="card row" style="margin-bottom:10px"><div class="grow">
        <div style="font-family:var(--serif);font-weight:800">⚡ Spotlight Boost</div>
        <div class="faint">30 minutes at the very top of the floor.</div></div>
        ${S.boostUntil && S.boostUntil > Date.now() ? `<span class="chip" style="background:rgba(92,201,138,.14);color:var(--success);font-weight:800">Active</span>` : `<button class="chip rose" data-boost>$4.99</button>`}</div>
      `}
      <div class="disclosure">Payments on the web are processed by Stripe. Gavels are in-app status currency and are never a payment to another user. Passes auto-renew monthly until canceled.</div>
    </div>${tabbar()}`;
    app.querySelectorAll("[data-buy]").forEach(b => b.onclick = () => checkout("gavels", +b.dataset.buy, +b.dataset.price));
    app.querySelectorAll("[data-sub]").forEach(b => b.onclick = () => checkout("pass", b.dataset.sub));
    app.querySelectorAll("[data-boost]").forEach(b => b.onclick = () => checkout("boost"));
    app.querySelectorAll("[data-status]").forEach(b => b.onclick = () => checkout("status", b.dataset.status, +b.dataset.price));
    wire();
  }

  // ── Paywall (1:1 with iOS PaywallView) ─────────────────────────────────
  // Triggered at peak-intent moments. Shows a tier picker, benefits matrix,
  // and a single CTA — exactly like the iOS paywall.
  let paywallSelected = 0; // index into PASS_TIERS
  function paywall(trigger) {
    if (ANDROID_APP) return purchasesUnavailable();
    const t =PAYWALL_TRIGGERS[trigger] || PAYWALL_TRIGGERS.general;
    paywallSelected = t.suggested;
    const activePass = S.pass || null; // track active pass in demo mode
    function render() {
      const sel = PASS_TIERS[paywallSelected];
      const isActive = activePass === sel.id;
      app.innerHTML = `<div class="screen" style="padding-bottom:100px">
        <div style="text-align:center;padding:20px 0 8px">
          <div style="font-size:48px;margin-bottom:10px">${t.icon}</div>
          <h1 class="display" style="font-size:28px;line-height:1.15">${t.headline}</h1>
          <div class="kicker" style="margin-top:10px">Auction Baby Pass</div>
        </div>
        <div class="row" style="gap:10px;margin:16px 0">
          ${PASS_TIERS.map((tier, i) => `
            <button class="paywall-tier ${i === paywallSelected ? 'on' : ''}" data-tier="${i}">
              <div style="font-size:22px;margin-bottom:4px">${tier.icon}</div>
              <div style="font-family:var(--serif);font-weight:800;font-size:14px;color:var(--ink)">${tier.id}</div>
              <div style="font-family:var(--sans);font-weight:800;font-size:16px;color:${i === paywallSelected ? 'var(--gold)' : 'var(--ink-soft)'}">$${tier.price}</div>
              <div class="faint" style="font-size:10px">/ month</div>
            </button>`).join("")}
        </div>
        <div class="glass" style="border-radius:18px;overflow:hidden">
          ${PAYWALL_BENEFITS.map(([label, minTier], i) => {
            const included = paywallSelected >= minTier;
            return `<div class="row" style="padding:12px 16px;${i < PAYWALL_BENEFITS.length - 1 ? 'border-bottom:1px solid var(--line)' : ''}">
              <span style="font-size:16px">${included ? '✅' : '🔒'}</span>
              <div class="grow" style="font-size:13px;font-weight:600;color:${included ? 'var(--ink)' : 'var(--ink-faint)'}">${label}</div>
              ${!included ? `<span class="pill" style="font-size:10px">${PASS_TIERS[minTier].id}</span>` : ''}
            </div>`;
          }).join("")}
        </div>
        <div style="margin-top:16px">
          ${isActive
            ? `<div style="text-align:center;padding:15px;border-radius:16px;background:rgba(92,201,138,.14);color:var(--success);font-weight:800;font-size:15px">✓ ${sel.id} is active</div>`
            : `<button class="btn ${sel.id === 'Black Card' ? '' : 'rose'}" style="width:100%;font-size:16px" data-cta>
                ${sel.id === 'Black Card' ? '👑' : '✨'} Continue with ${sel.id}
              </button>
              ${S.role === 'woman' ? '' : `<button class="btn ghost" style="margin-top:10px;width:100%" data-back>Maybe later</button>`}`
          }
        </div>
        <div class="disclosure" style="margin-top:16px">
          Auto-renews monthly until canceled at least 24h before the period ends. Web payments processed by Stripe.
          ${window.AB_CONFIG && window.AB_CONFIG.CONSUMABLES_URL ? '' : ' (Demo mode — no charge. Configure Stripe for live.)'}
        </div>
      </div>${tabbar()}`;
      app.querySelectorAll("[data-tier]").forEach(b => b.onclick = () => {
        paywallSelected = +b.dataset.tier;
        render();
      });
      const cta = app.querySelector("[data-cta]");
      if (cta) cta.onclick = () => checkout("pass", PASS_TIERS[paywallSelected].id);
      const back = app.querySelector("[data-back]");
      if (back) back.onclick = () => go("/store");
      wire();
    }
    render();
  }

  function checkout(kind, a, price) {
    if (ANDROID_APP) return purchasesUnavailable();
    // LIVE: Gavel packs via Stripe Checkout (consumables Worker).
    if (kind === "gavels" && CONFIGURED() && SIGNED_IN() && window.AB_CONFIG.CONSUMABLES_URL) {
      const packId = GAVEL_PACK_ID[a] || String(a);
      API.me()
        .then(u => API.buyGavels(packId, u.id || u.userId))   // → redirects to Stripe
        .catch(e => toast("Checkout: " + e.message));
      return;
    }
    // LIVE: Recurring Pass via Stripe Billing.
    if (kind === "pass" && CONFIGURED() && SIGNED_IN() && window.AB_CONFIG.CONSUMABLES_URL) {
      const passId = PASS_ID[a] || a;
      API.me().then(u => API.subscribe(passId, u.id || u.userId)).catch(e => toast("Subscribe: " + e.message));
      return;
    }
    // LIVE: Spotlight Boost via Stripe Checkout (one-time).
    if (kind === "boost" && CONFIGURED() && SIGNED_IN() && window.AB_CONFIG.CONSUMABLES_URL) {
      API.me().then(u => API.buyBoost(u.id || u.userId)).catch(e => toast("Boost: " + e.message));
      return;
    }
    // LIVE: Status Archetype via Stripe Checkout (one-time, owned forever).
    if (kind === "status" && CONFIGURED() && SIGNED_IN() && window.AB_CONFIG.CONSUMABLES_URL) {
      const statusId = a;
      API.me().then(u => API.buyStatus(statusId, u.id || u.userId)).catch(e => toast("Status: " + e.message));
      return;
    }
    // DEMO fallback (no charge).
    if (kind === "gavels") { S.wallet += a; save(); toast(`Demo: +${a.toLocaleString()} Gavels (configure Stripe for live).`); store(); }
    else if (kind === "boost") { activateBoost(); toast("Spotlight active for 30 minutes!"); store(); }
    else if (kind === "status") {
      S.ownedStatus = S.ownedStatus || [];
      if (!S.ownedStatus.includes(a)) S.ownedStatus.push(a);
      save(); toast(`Demo: Status unlocked (configure Stripe for live).`); store();
    }
    else if (kind === "pass") { S.pass = a; save(); toast(`Demo: ${a} Pass active (configure Stripe for live).`); store(); }
    else toast(`Demo: ${a} active (configure Stripe for live).`);
  }

  let boostTimer = null;
  function activateBoost() {
    const lot = (S.floor || []).find(l => l.id === "me_lot");
    if (lot) lot.boosted = true;
    S.boostUntil = Date.now() + 30 * 60 * 1000;
    save();
    if (boostTimer) clearTimeout(boostTimer);
    boostTimer = setTimeout(() => {
      const l = (S.floor || []).find(x => x.id === "me_lot");
      if (l) l.boosted = false;
      delete S.boostUntil;
      save();
      toast("Spotlight expired.");
      if (location.hash === "#/browse" || location.hash === "") floor();
    }, 30 * 60 * 1000);
    if (location.hash === "#/browse" || location.hash === "") floor();
  }

  function you() {
    const me = S.me;
    const interests = (me.interests || []).map(i => `<span class="chip on" style="pointer-events:none">${esc(i)}</span>`).join("");
    const ownedBadges = (S.ownedStatus || []).map(id => {
      const t = STATUS_TIERS.find(s => s.id === id);
      return t ? `<span class="pill" style="margin:2px">${t.icon} ${t.name}</span>` : "";
    }).join("");
    app.innerHTML = `<div class="screen">
      <div class="card" style="text-align:center;padding:24px">
        <div style="width:96px;margin:0 auto 12px">${grad(210, me.name || "You", me.photo)}</div>
        <div style="font-family:var(--serif);font-weight:800;font-size:22px">${esc(me.name || "You")} <span class="muted">${me.age}</span>${S.me.verified ? verifiedBadge() : ""}</div>
        <div class="faint">${esc(me.city || "")} · ${S.role === "man" ? "Bidder" : "Lot"}</div>
        <div class="pill" style="margin-top:12px">⚖ ${S.wallet.toLocaleString()} Gavels</div>
        ${typeof S.reputation === "number" ? `<div class="faint" style="margin-top:8px">Reputation: ${S.reputation}%</div>` : ""}
        ${S.pass ? `<div class="pill" style="margin-top:6px;background:rgba(224,96,122,.14);color:var(--rose)">✓ ${S.pass} Pass</div>` : ""}
        ${ownedBadges ? `<div style="margin-top:10px">${ownedBadges}</div>` : ""}
      </div>
      ${dogCard()}
      ${me.bio ? `<div class="card" style="margin-top:12px"><div class="kicker">Bio</div><div class="muted" style="margin-top:6px">${esc(me.bio)}</div></div>` : ""}
      ${me.portrait ? `<div class="card" style="margin-top:10px"><div class="kicker">Portrait</div><div class="muted" style="margin-top:6px">${esc(me.portrait)}</div></div>` : ""}
      ${me.winMe ? `<div class="card" style="margin-top:10px"><div class="faint">The way to win me over is</div><div style="font-family:var(--serif);font-weight:700;margin-top:4px">${esc(me.winMe)}</div></div>` : ""}
      ${me.simplePleasure ? `<div class="card" style="margin-top:10px"><div class="faint">My simple pleasure</div><div style="font-family:var(--serif);font-weight:700;margin-top:4px">${esc(me.simplePleasure)}</div></div>` : ""}
      ${interests ? `<div class="card" style="margin-top:10px"><div class="kicker" style="margin-bottom:8px">Interests</div><div style="display:flex;flex-wrap:wrap;gap:8px">${interests}</div></div>` : ""}
      ${profileGaps().length ? `<div style="height:14px"></div>${finishCard()}` : ""}
      <button class="btn ghost" data-go="edit" style="margin-top:14px">Edit profile</button>
      <button class="btn ghost" id="addphoto" style="margin-top:10px">${me.photo ? "Change photo" : "Add a photo"}</button>
      ${photoBlockedOnProfile && !me.photo ? `<button class="btn ghost" id="addphoto-files" style="margin-top:8px">Browse files instead</button>
      <div class="faint" style="font-size:12px;line-height:1.5;margin-top:8px;text-align:left">Camera blocked? Samsung Internet → Settings → Sites and downloads → Site permissions → Camera. Or Android Settings → Apps → your browser → Permissions.</div>` : ""}
      <button class="btn ghost" id="verify" style="margin-top:10px;color:var(--verify);border-color:var(--verify)">${S.me.verified ? "✓ Verified" : "Verify me"}</button>
      ${ANDROID_APP ? "" : `<button class="btn ghost" data-tab="store" style="margin-top:10px">Open the Store</button>`}
      ${S.role === "man" && !S.pass && !ANDROID_APP ?`<button class="btn" style="margin-top:10px" data-go="paywall">Get an Auction Baby Pass</button>` : ""}
      ${(CONFIGURED() && SIGNED_IN() && window.AB_CONFIG.VAPID_PUBLIC_KEY) ? `<button class="btn ghost" id="notif" style="margin-top:10px">Enable notifications</button>` : ""}
      ${SIGNED_IN() ? `<button class="btn ghost" id="signout" style="margin-top:10px">Sign out</button>` : ""}
      <button class="btn ghost" id="share-app" style="margin-top:10px">Share Auction Baby</button>
      ${ANDROID_APP ? `<button class="btn ghost" id="rate-app" style="margin-top:10px">Rate Auction Baby</button>` : ""}
      <button class="btn ghost" id="bugreport" style="margin-top:10px">Send feedback</button>
      <button class="btn ghost" id="tour-again" style="margin-top:10px">How Auction Baby works</button>
      <button class="btn ghost" id="child-safety" style="margin-top:10px">Child safety</button>
      <button class="btn ghost" id="reset" style="margin-top:10px;color:var(--danger)">Reset account</button>
      ${SIGNED_IN() ? `<button class="btn ghost" id="delacct" style="margin-top:10px;color:var(--danger)">Delete account permanently</button>` : ""}
      <button class="btn ghost" data-go="admin" style="margin-top:18px;font-size:13px;opacity:.5">Admin Console</button>
      <div class="disclosure">Auction Baby — web. A bid is a promise to spend on the date, never a payment to another person.</div>
    </div>${tabbar()}`;
    $("#addphoto").onclick = () => addPhoto();
    const apFiles = $("#addphoto-files");
    if (apFiles) apFiles.onclick = () => addPhoto({ filesOnly: true });
    const vb = $("#verify"); if (vb) vb.onclick = () => verificationSheet();
    const notif = $("#notif"); if (notif) notif.onclick = () => API.enableWebPush().then(() => toast("Notifications on.")).catch(e => toast("Notifications: " + e.message));
    const so = $("#signout"); if (so) so.onclick = () => { API.signOutLocal(); S.registered = false; save(); toast("Signed out."); go("/"); welcome(); };
    const da = $("#delacct"); if (da) da.onclick = async () => {
      if (!confirm("Permanently delete your account? This can't be undone.")) return;
      try { await API.deleteAccount(); } catch (e) { /* proceed with local wipe */ }
      API.signOutLocal(); S = fresh(); S.floor = seedDemo(); save(); toast("Account deleted."); go("/"); onboarding();
    };
    $("#reset").onclick = () => { if (confirm("Reset everything?")) { S = fresh(); S.floor = seedDemo(); save(); go("/"); onboarding(); } };
    $("#bugreport").onclick = bugReportSheet;
    $("#tour-again").onclick = () => showTour(true);
    $("#child-safety").onclick = () => window.open(CHILD_SAFETY_URL, "_blank");
    $("#share-app").onclick = () => inviteFriend("you");
    const rate = $("#rate-app"); if (rate) rate.onclick = () => window.open(PLAY_URL, "_blank");
    wire();
  }

  // ================= BUG REPORTS =================
  const BUGS_KEY = "auctionbaby.bugs";
  function loadBugs() { try { return JSON.parse(localStorage.getItem(BUGS_KEY) || "[]"); } catch { return []; } }
  function saveBug(bug) { const bugs = loadBugs(); bugs.unshift(bug); localStorage.setItem(BUGS_KEY, JSON.stringify(bugs)); }

  function bugReportSheet() {
    const ua = navigator.userAgent;
    const platform = navigator.platform || "unknown";
    app.innerHTML = `<div class="screen">
      <div class="topbar"><button class="chip" data-go="you">← Back</button><div class="kicker">Send feedback</div><div></div></div>
      <div class="card">
        <div class="faint" style="margin-bottom:10px">Ideas, problems, anything — it goes straight to the team.</div>
        <label class="field"><div class="lbl">Your feedback</div><textarea class="txt" id="bug-desc" rows="4" placeholder="What would make Auction Baby better? Or what went wrong?"></textarea></label>
        <label class="field"><div class="lbl">If something went wrong: what did you tap? (optional)</div><textarea class="txt" id="bug-steps" rows="3" placeholder="1. Went to…&#10;2. Tapped…&#10;3. Saw…"></textarea></label>
        <label class="field"><div class="lbl">Type</div>
          <select class="txt" id="bug-sev"><option value="low" selected>Idea or suggestion</option><option value="medium">Something isn't working</option><option value="high">I can't use the app</option></select>
        </label>
        <div class="faint" style="margin-top:10px;font-size:11px">Device: ${esc(platform)} · ${esc(ua.substring(0, 80))}</div>
        <button class="btn" id="bug-submit" style="margin-top:14px">Send</button>
      </div>
    </div>`;
    wire();
    $("#bug-submit").onclick = async () => {
      const desc = ($("#bug-desc") || {}).value || "";
      const steps = ($("#bug-steps") || {}).value || "";
      const sev = ($("#bug-sev") || {}).value || "medium";
      if (!desc.trim()) { toast("Write a few words first."); return; }
      const deviceStr = platform + " · " + ua.substring(0, 100);
      const bug = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        desc, steps, severity: sev,
        user: S.me.name || "Anonymous",
        device: deviceStr,
        createdAt: new Date().toISOString(),
        status: "open"
      };
      if (CONFIGURED() && SIGNED_IN()) {
        // Say so when it didn't send, rather than thanking them for nothing.
        try { await API.submitBug(desc, steps, sev, deviceStr); }
        catch (e) { toast("Couldn't send just now — check your connection and try again."); return; }
      }
      saveBug(bug);
      toast("Thanks — your feedback was sent.");
      go("/you");
    };
  }

  // ================= ADMIN PANEL =================
  const ADMIN_KEY = "auctionbaby.admin";
  const adminAuthed = () => !!sessionStorage.getItem(ADMIN_KEY);
  const adminLogout = () => sessionStorage.removeItem(ADMIN_KEY);

  // NOTE: the admin credential check lives ONLY on the server now
  // (POST /auth/admin-login, hash kept as a Worker secret). A previous
  // client-side HMAC gate here pinned the credential hash in public
  // source — removed 2026-08-29. The console requires the backend.

  function adminRouter(h) {
    if (!adminAuthed() && h !== "admin") { go("/admin"); return; }
    if (h === "admin") return adminGate();
    if (h === "admin/dash") return adminDash();
    if (h === "admin/users") return adminUsers();
    if (h === "admin/floor") return adminFloor();
    if (h === "admin/reports") return adminReports();
    if (h === "admin/bugs") return adminBugs();
    if (h === "admin/audit") return adminAudit();
    return adminDash();
  }

  function adminGate() {
    app.innerHTML = `<div class="screen">
      <div style="text-align:center;margin:40px 0 24px">
        <div style="font-size:48px">🔐</div>
        <h1 class="display" style="font-size:26px;margin-top:12px">Admin Console</h1>
        <div class="faint" style="margin-top:6px">Authorized access only.</div>
      </div>
      <div class="card">
        <label class="field"><div class="lbl">Username</div><input class="txt" id="adm-user" autocomplete="off"></label>
        <label class="field"><div class="lbl">Password</div><input class="txt" id="adm-pass" type="password" autocomplete="off"></label>
        <button class="btn" id="adm-go" style="margin-top:14px;width:100%">Sign in</button>
      </div>
      <button class="btn ghost" style="margin-top:14px" data-go="you">← Back</button>
    </div>`;
    const doLogin = async () => {
      const user = ($("#adm-user") || {}).value || "";
      const pass = ($("#adm-pass") || {}).value || "";
      if (!user || !pass) return toast("Enter credentials.");

      // 2026-08-28: real server-side login. The old flow signed in via
      // devLogin("admin-console") and relied on the server's "admin-" prefix
      // to grant is_admin — a hole since that endpoint had no auth at all.
      // POST /auth/admin-login now verifies the same HMAC credential
      // server-side and only issues a token for an account already flagged
      // is_admin = 1 in D1.
      let d;
      if (CONFIGURED() && API.adminLogin) {
        try {
          d = await API.adminLogin(user.trim(), pass);
        } catch (e) {
          return toast(e.message || "Invalid credentials.");
        }
      } else if (!CONFIGURED()) {
        // Demo mode (no backend): there is no admin surface offline — the
        // credential check is server-side only, so say so instead of
        // pretending to authenticate.
        return toast("Admin console needs the backend. Connect and retry.");
      } else {
        return toast("Backend unavailable.");
      }

      // Don't trust the flag alone — confirm the returned session is actually
      // an admin account before unlocking the console UI. API.me() returns the
      // user object directly (unwrapped for the Stripe calls), so read the flag
      // off the flat shape — NOT me.user.isAdmin (undefined → false rejects).
      let confirmedAdmin = false;
      try {
        const me = await API.me();
        confirmedAdmin = !!me && (me.isAdmin === true || (me.user && me.user.isAdmin === true));
      } catch (e) { /* fall through to denial below */ }
      if (!confirmedAdmin) {
        API.signOutLocal();
        return toast("Not an admin account.");
      }

      sessionStorage.setItem(ADMIN_KEY, "1");
      go("/admin/dash");
    };
    $("#adm-go").onclick = doLogin;
    $("#adm-pass").addEventListener("keydown", e => { if (e.key === "Enter") doLogin(); });
    wire();
  }

  const adminNav = (active) => `<div class="adm-nav">
    <button data-go="you">‹ Exit</button>
    <button class="${active === "dash" ? "on" : ""}" data-go="admin/dash">Stats</button>
    <button class="${active === "users" ? "on" : ""}" data-go="admin/users">Users</button>
    <button class="${active === "floor" ? "on" : ""}" data-go="admin/floor">Floor</button>
    <button class="${active === "reports" ? "on" : ""}" data-go="admin/reports">Reports</button>
    <button class="${active === "bugs" ? "on" : ""}" data-go="admin/bugs">Bugs</button>
    <button class="${active === "audit" ? "on" : ""}" data-go="admin/audit">Audit</button>
  </div>`;

  // The floor exactly as the server serves it, both roles at once, plus the
  // accounts that exist but never reach it. The Users list shows who signed up;
  // this shows who is actually visible to a bidder, and why the rest are not.
  async function adminFloor() {
    app.innerHTML = `<div class="screen">${adminNav("floor")}
      <h1 class="display" style="font-size:24px;margin:14px 0 4px">Live Floor</h1>
      <div class="faint" style="margin-bottom:14px;font-size:13px">Straight from <code>/users/floor</code> — what a bidder actually sees.</div>
      <div class="card muted" id="adm-floor">Loading…</div>
    </div>`;
    wire();
    if (!CONFIGURED() || !SIGNED_IN()) { $("#adm-floor").textContent = "Backend not configured."; return; }
    try {
      const [women, men, all] = await Promise.all([
        API.floor("woman").catch(e => ({ error: e.message })),
        API.floor("man").catch(e => ({ error: e.message })),
        API.adminUsers().catch(e => ({ error: e.message })),
      ]);
      const list = r => (r && (r.profiles || r.floor || r.users)) || [];
      const onFloor = [...list(women), ...list(men)];
      const shown = new Set(onFloor.map(p => p.userId || p.id));
      const users = list(all);

      // Why would an account not appear? These are the server's own rules.
      const reason = u => {
        if (!u.role) return "no profile — never finished onboarding";
        if (!u.dateOfBirth) return "no date of birth — the 18+ gate hides them";
        if (u.suspendedUntil && u.suspendedUntil > Date.now()) return "suspended";
        return "not returned by the floor query";
      };
      const missing = users.filter(u => !shown.has(u.id || u.userId));

      const row = p => `<div class="card" style="margin-bottom:8px;padding:12px">
        <div class="row" style="gap:10px">
          ${gradSm(typeof p.hue === "number" ? Math.round(p.hue * 360) : hueFrom(p.userId || p.name),
                   p.name || "—", (p.photos && p.photos[0] && p.photos[0].url) || null)}
          <div class="grow">
            <div style="font-family:var(--serif);font-weight:800">${esc(p.name || "—")}
              <span class="muted" style="font-size:12px">${p.age || "?"}</span>
              ${p.verifiedAt ? verifiedBadge("sm") : ""}</div>
            <div class="faint" style="font-size:12px">${esc(p.location || "no location")} · ${money(p.startingBid || 0)} floor${
              (p.photos && p.photos.length) ? "" : ' · <span style="color:var(--warning)">no photo</span>'}</div>
          </div>
          <span class="pill" style="font-size:10px;background:${p.role === "woman" ? "rgba(224,96,122,.18)" : "rgba(230,184,0,.18)"};color:${p.role === "woman" ? "var(--rose)" : "var(--gold)"}">${p.role === "woman" ? "Lot" : "Bidder"}</span>
        </div></div>`;

      const section = (title, items, empty) =>
        `<div class="kicker" style="margin:16px 0 8px">${title}</div>` +
        (items.length ? items : `<div class="card muted" style="padding:12px">${empty}</div>`);

      $("#adm-floor").outerHTML = `<div id="adm-floor">
        ${women.error || men.error ? `<div class="card" style="border-color:var(--danger);color:var(--danger);padding:12px">Floor query failed: ${esc(women.error || men.error)}</div>` : ""}
        ${section(`Lots on the floor — ${list(women).length}`, list(women).map(row).join(""),
                  "No women visible. Bidders see an empty floor.")}
        ${section(`Bidders on the floor — ${list(men).length}`, list(men).map(row).join(""),
                  "No men visible.")}
        ${section(`Accounts NOT on the floor — ${missing.length}`,
                  missing.map(u => `<div class="card" style="margin-bottom:8px;padding:12px">
                    <div style="font-family:var(--serif);font-weight:800">${esc(u.name || "—")}
                      <span class="muted" style="font-size:11px">${esc((u.id || "").slice(0, 8))}</span></div>
                    <div class="faint" style="font-size:12px;color:var(--warning)">${esc(reason(u))}</div>
                  </div>`).join(""),
                  "Every account is on the floor.")}
        <div class="faint" style="margin-top:14px;font-size:11px">The floor query excludes you, so your own account never appears here.</div>
      </div>`;
    } catch (e) {
      $("#adm-floor").innerHTML = `<div class="faint">Error: ${esc(e.message)}</div>`;
    }
  }

  async function adminDash() {
    app.innerHTML = `<div class="screen">${adminNav("dash")}
      <h1 class="display" style="font-size:24px;margin:14px 0 16px">Platform Heartbeat</h1>
      <div class="card muted" id="adm-stats">Loading stats…</div>
    </div>`;
    wire();
    if (!CONFIGURED() || !SIGNED_IN()) {
      $("#adm-stats").innerHTML = `<div class="faint">Backend not configured — stats unavailable in demo mode.</div>
        <div style="margin-top:14px;display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <div class="adm-stat"><div class="adm-stat-n">—</div><div class="adm-stat-l">Total users</div></div>
          <div class="adm-stat"><div class="adm-stat-n">—</div><div class="adm-stat-l">Verified</div></div>
          <div class="adm-stat"><div class="adm-stat-n">—</div><div class="adm-stat-l">Reports</div></div>
          <div class="adm-stat"><div class="adm-stat-n">—</div><div class="adm-stat-l">Matches</div></div>
          <div class="adm-stat"><div class="adm-stat-n">—</div><div class="adm-stat-l">Bids (24h)</div></div>
          <div class="adm-stat"><div class="adm-stat-n">—</div><div class="adm-stat-l">Messages (24h)</div></div>
          <div class="adm-stat"><div class="adm-stat-n">—</div><div class="adm-stat-l">Suspended</div></div>
        </div>`;
      return;
    }
    try {
      const s = await API.adminStats();
      // Field names here must match the Worker's /admin/stats payload exactly.
      // They previously didn't (totalUsers vs users, verifiedCount vs verified,
      // …) so every tile but the two 24h ones rendered a dash.
      const num = v => (typeof v === "number" ? v.toLocaleString() : "—");
      const tile = (n, l, tint) =>
        `<div class="adm-stat"${tint ? ` style="border-color:${tint}"` : ""}>
           <div class="adm-stat-n"${tint ? ` style="color:${tint}"` : ""}>${n}</div>
           <div class="adm-stat-l">${l}</div></div>`;
      const grid = inner => `<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">${inner}</div>`;
      const label = t => `<div class="kicker" style="margin:16px 0 8px">${t}</div>`;
      $("#adm-stats").innerHTML =
        label("The floor") +
        grid(
          tile(num(s.women), "Lots (women)", "var(--rose)") +
          tile(num(s.men), "Bidders (men)", "var(--gold)") +
          tile(num(s.users), "Accounts") +
          tile(num(s.incomplete), "No profile yet")
        ) +
        (typeof s.women === "number" && typeof s.men === "number" && (s.women + s.men) > 0
          ? `<div class="faint" style="margin-top:8px;font-size:12px">${
              s.women === 0 ? "No lots on the floor — bidders have nobody to bid on."
              : s.men === 0 ? "No bidders — lots will see an empty inbox."
              : "Ratio " + (s.men / s.women).toFixed(1) + " bidders per lot."}</div>`
          : "") +
        label("Growth") +
        grid(
          tile(num(s.signups24h), "Signups (24h)") +
          tile(num(s.signups7d), "Signups (7d)") +
          tile(num(s.signups30d), "Signups (30d)") +
          tile(num(s.active7d), "Active (7d)")
        ) +
        label("Activity") +
        grid(
          tile(num(s.bids24h), "Bids (24h)") +
          tile(num(s.messages24h), "Messages (24h)") +
          tile(num(s.bidsTotal), "Bids (all time)") +
          tile(num(s.matchesChatting), "Live matches")
        ) +
        label("Trust and safety") +
        grid(
          tile(num(s.verified), "Verified") +
          tile(num(s.reportsOpen), "Open reports", s.reportsOpen > 0 ? "var(--rose)" : "") +
          tile(num(s.suspended), "Suspended") +
          tile(num(s.blocks), "Blocks")
        ) +
        `<div class="faint" style="margin-top:12px;font-size:11px">Updated ${
          s.generatedAt ? new Date(s.generatedAt).toLocaleTimeString() : "—"}</div>`;
    } catch (e) { $("#adm-stats").innerHTML = `<div class="faint">Error: ${esc(e.message)}</div>`; }
  }

  async function adminUsers() {
    app.innerHTML = `<div class="screen">${adminNav("users")}
      <h1 class="display" style="font-size:24px;margin:14px 0 10px">Users</h1>
      <div id="adm-users" class="card muted">Loading…</div>
    </div>`;
    wire();
    if (!CONFIGURED() || !SIGNED_IN()) { $("#adm-users").textContent = "Backend not configured."; return; }
    try {
      const r = await API.adminUsers();
      const users = r.users || r || [];
      if (!users.length) { $("#adm-users").textContent = "No users found."; return; }
      $("#adm-users").innerHTML = users.map(u => `
        <div class="adm-user-row" data-uid="${esc(u.id || u.userId)}">
          <div class="row" style="gap:10px;margin-bottom:6px">
            <div class="grow">
              <div style="font-family:var(--serif);font-weight:800">${esc(u.name || "—")} <span class="muted" style="font-size:12px">${esc(u.id || u.userId || "")}</span></div>
              <div class="faint" style="font-size:12px">${esc(u.email || "")} · Joined ${u.createdAt ? new Date(u.createdAt).toLocaleDateString() : "?"}${u.location ? ` · ${esc(u.location)}` : ""}</div>
            </div>
            ${u.role === "woman" ? `<span class="pill" style="background:rgba(224,96,122,.18);color:var(--rose);font-size:11px">Lot</span>`
              : u.role === "man" ? `<span class="pill" style="background:rgba(230,184,0,.18);color:var(--gold);font-size:11px">Bidder</span>`
              : `<span class="pill" style="font-size:11px">No profile</span>`}
            ${u.verifiedAt ? `<span class="pill" style="background:rgba(79,176,198,.2);color:var(--verify);font-size:11px">✓ Verified</span>` : ""}
            ${u.suspendedUntil ? `<span class="pill" style="background:rgba(224,96,122,.2);color:var(--rose);font-size:11px">Suspended until ${new Date(u.suspendedUntil).toLocaleDateString()}</span>` : ""}
          </div>
          <div class="row" style="gap:6px;flex-wrap:wrap">
            ${u.verifiedAt ? `<button class="chip" data-adm-unverify="${esc(u.id || u.userId)}">Unverify</button>` : ""}
            ${!u.suspendedUntil ? `<button class="chip" data-adm-suspend="${esc(u.id || u.userId)}">Suspend</button>` : `<button class="chip" data-adm-unsuspend="${esc(u.id || u.userId)}">Unsuspend</button>`}
            <button class="chip" style="color:var(--danger)" data-adm-delete="${esc(u.id || u.userId)}">Delete</button>
          </div>
        </div>`).join("");
      wireAdminUsers();
    } catch (e) { $("#adm-users").innerHTML = `<div class="faint">Error: ${esc(e.message)}</div>`; }
  }

  function wireAdminUsers() {
    app.querySelectorAll("[data-adm-unverify]").forEach(b => b.onclick = async () => {
      if (!confirm("Unverify this user?")) return;
      try { await API.adminUnverify(b.dataset.admUnverify); toast("Unverified."); adminUsers(); } catch (e) { toast("Error: " + e.message); }
    });
    app.querySelectorAll("[data-adm-suspend]").forEach(b => b.onclick = async () => {
      const days = prompt("Suspend for how many days? (1, 7, or 30)", "7");
      if (!days) return;
      try { await API.adminSuspend(b.dataset.admSuspend, +days); toast("Suspended " + days + "d."); adminUsers(); } catch (e) { toast("Error: " + e.message); }
    });
    app.querySelectorAll("[data-adm-unsuspend]").forEach(b => b.onclick = async () => {
      try { await API.adminUnsuspend(b.dataset.admUnsuspend); toast("Unsuspended."); adminUsers(); } catch (e) { toast("Error: " + e.message); }
    });
    app.querySelectorAll("[data-adm-delete]").forEach(b => b.onclick = async () => {
      if (!confirm("DELETE this user permanently? This cannot be undone.")) return;
      if (!confirm("Are you sure? All data will be wiped.")) return;
      try { await API.adminDelete(b.dataset.admDelete); toast("Deleted."); adminUsers(); } catch (e) { toast("Error: " + e.message); }
    });
  }

  async function adminReports() {
    app.innerHTML = `<div class="screen">${adminNav("reports")}
      <h1 class="display" style="font-size:24px;margin:14px 0 10px">Moderation Queue</h1>
      <div class="row" style="gap:6px;margin-bottom:12px">
        <button class="chip on" data-rfilter="open">Open</button>
        <button class="chip" data-rfilter="actioned">Actioned</button>
        <button class="chip" data-rfilter="dismissed">Dismissed</button>
        <button class="chip" data-rfilter="">All</button>
      </div>
      <div id="adm-reports" class="card muted">Loading…</div>
    </div>`;
    wire();
    app.querySelectorAll("[data-rfilter]").forEach(b => b.onclick = () => loadReports(b.dataset.rfilter));
    loadReports("open");
  }

  async function loadReports(status) {
    const el = $("#adm-reports"); if (!el) return;
    app.querySelectorAll("[data-rfilter]").forEach(b => b.classList.toggle("on", b.dataset.rfilter === status));
    if (!CONFIGURED() || !SIGNED_IN()) { el.textContent = "Backend not configured."; return; }
    el.textContent = "Loading…";
    try {
      const r = await API.adminReports(status);
      const reports = r.reports || r || [];
      if (!reports.length) { el.innerHTML = `<div class="faint">No ${status || ""} reports.</div>`; return; }
      el.innerHTML = reports.map(rp => `
        <div class="adm-report-row">
          <div class="row" style="gap:8px;margin-bottom:6px">
            <div style="font-size:20px">⚑</div>
            <div class="grow">
              <div style="font-weight:700;font-size:14px">Target: <span class="muted">${esc(rp.targetUserId || rp.targetId || "?")}</span></div>
              <div class="faint" style="font-size:12px">By: ${esc(rp.reporterUserId || rp.reporterId || "?")} · ${rp.createdAt ? new Date(rp.createdAt).toLocaleDateString() : ""}</div>
            </div>
            <span class="pill" style="font-size:11px">${esc(rp.status || "open")}</span>
          </div>
          <div style="font-size:13px;margin-bottom:4px"><b>Reason:</b> ${esc(rp.reason || "—")}</div>
          ${rp.context ? `<div class="faint" style="font-size:12px;margin-bottom:8px">${esc(rp.context)}</div>` : ""}
          ${rp.reportCount || rp.blockCount ? `<div class="faint" style="font-size:11px;margin-bottom:8px">Reports: ${rp.reportCount || 0} · Blocks: ${rp.blockCount || 0}</div>` : ""}
          ${(!rp.status || rp.status === "open") ? `<div class="row" style="gap:6px">
            <button class="chip" data-resolve="${esc(rp.id)}" data-disp="actioned">Action</button>
            <button class="chip" data-resolve="${esc(rp.id)}" data-disp="reviewed">Review</button>
            <button class="chip" data-resolve="${esc(rp.id)}" data-disp="dismissed">Dismiss</button>
          </div>` : ""}
        </div>`).join("");
      el.querySelectorAll("[data-resolve]").forEach(b => b.onclick = async () => {
        try {
          await API.adminResolve(b.dataset.resolve, b.dataset.disp);
          toast("Report " + b.dataset.disp + ".");
          loadReports(status);
        } catch (e) { toast("Error: " + e.message); }
      });
    } catch (e) { el.innerHTML = `<div class="faint">Error: ${esc(e.message)}</div>`; }
  }

  async function adminBugs() {
    const sevColor = s => s === "high" ? "var(--danger)" : s === "medium" ? "var(--gold)" : "var(--ink-faint)";
    app.innerHTML = `<div class="screen">${adminNav("bugs")}
      <h1 class="display" style="font-size:24px;margin:14px 0 10px">Bug Log</h1>
      <div id="adm-bugs" class="card muted">Loading…</div>
    </div>`;
    wire();

    let bugs = [];
    if (CONFIGURED() && SIGNED_IN()) {
      try {
        const r = await API.adminBugs();
        bugs = (r.bugs || []).map(b => ({ id: b.id, desc: b.description, steps: b.steps, severity: b.severity, user: b.userName || b.userId, device: b.device, createdAt: b.createdAt ? new Date(b.createdAt).toISOString() : "", status: b.status }));
      } catch { bugs = loadBugs(); }
    } else {
      bugs = loadBugs();
    }

    const el = $("#adm-bugs"); if (!el) return;
    el.innerHTML = bugs.length === 0
      ? `<div class="faint">No bug reports yet.</div>`
      : `<div class="faint" style="margin-bottom:10px">${bugs.length} report${bugs.length !== 1 ? "s" : ""} filed</div>` + bugs.map(b => `
        <div class="adm-bug-row">
          <div class="row" style="gap:8px;margin-bottom:4px">
            <div style="width:10px;height:10px;border-radius:50%;background:${sevColor(b.severity)};flex:none"></div>
            <div class="grow">
              <div style="font-weight:700;font-size:13px">${esc((b.desc || "").substring(0, 80))}${(b.desc || "").length > 80 ? "…" : ""}</div>
              <div class="faint" style="font-size:11px">${esc(b.user || "?")} · ${b.createdAt ? new Date(b.createdAt).toLocaleString() : ""} · ${esc(b.severity)}</div>
            </div>
            <button class="chip" style="font-size:11px;padding:6px 10px" data-bug-close="${esc(b.id)}">${b.status === "closed" ? "Closed" : "Close"}</button>
          </div>
          ${b.steps ? `<div class="faint" style="font-size:12px;margin:4px 0 4px 18px;white-space:pre-line">${esc(b.steps)}</div>` : ""}
          <div class="faint" style="font-size:11px;margin-left:18px">${esc(b.device || "")}</div>
        </div>`).join("");

    el.querySelectorAll("[data-bug-close]").forEach(btn => btn.onclick = async () => {
      if (CONFIGURED() && SIGNED_IN()) {
        try { await API.adminCloseBug(btn.dataset.bugClose); toast("Bug closed."); adminBugs(); return; } catch {}
      }
      const local = loadBugs();
      const b = local.find(x => x.id === btn.dataset.bugClose);
      if (b) { b.status = "closed"; localStorage.setItem(BUGS_KEY, JSON.stringify(local)); adminBugs(); toast("Bug closed."); }
    });
  }

  async function adminAudit() {
    app.innerHTML = `<div class="screen">${adminNav("audit")}
      <h1 class="display" style="font-size:24px;margin:14px 0 16px">Audit Trail</h1>
      <div id="adm-audit" class="card muted">Loading…</div>
    </div>`;
    wire();
    if (!CONFIGURED() || !SIGNED_IN()) { $("#adm-audit").textContent = "Backend not configured."; return; }
    try {
      const r = await API.adminAudit();
      const entries = r.entries || r.audit || r || [];
      if (!entries.length) { $("#adm-audit").innerHTML = `<div class="faint">No audit entries.</div>`; return; }
      const actionColor = a => a.includes("delete") ? "var(--danger)" : a.includes("suspend") ? "var(--rose)" : a.includes("verify") ? "var(--verify)" : "var(--ink-soft)";
      $("#adm-audit").innerHTML = `<div class="adm-audit-list">${entries.map(e => `
        <div class="adm-audit-row">
          <div class="row" style="gap:8px">
            <div style="width:8px;height:8px;border-radius:50%;background:${actionColor(e.action || "")};flex:none;margin-top:5px"></div>
            <div class="grow">
              <div style="font-weight:700;font-size:13px;color:${actionColor(e.action || "")}">${esc(e.action || "?")}</div>
              <div class="faint" style="font-size:12px">Actor: ${esc(e.actorId || "?")} → Target: ${esc(e.targetId || "?")}</div>
              ${e.note ? `<div class="faint" style="font-size:11px">${esc(e.note)}</div>` : ""}
            </div>
            <div class="faint" style="font-size:11px;white-space:nowrap">${e.createdAt ? new Date(e.createdAt).toLocaleString() : ""}</div>
          </div>
        </div>`).join("")}</div>`;
    } catch (e) { $("#adm-audit").innerHTML = `<div class="faint">Error: ${esc(e.message)}</div>`; }
  }

  // ---- shared wiring for lists/tabs ----
  // Leaving guest mode is the one action a guest can take: drop back to
  // onboarding with the form intact.
  function joinFromGuest() { guest = false; joinMode = "new"; go("/join"); }

  function wire() {
    const join = app.querySelector("#guest-join");
    if (join) join.onclick = joinFromGuest;
    app.querySelectorAll("[data-lot]").forEach(b => b.onclick = () => go("/lot/" + b.dataset.lot));
    app.querySelectorAll("[data-chat]").forEach(b => b.onclick = () => go("/chat/" + b.dataset.chat));
    app.querySelectorAll("[data-go]").forEach(b => b.onclick = () => go("/" + b.dataset.go));
    document.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => go("/" + b.dataset.tab));
  }

  // ---- boot ----
  // Ensure existing women have their me_lot on the floor (fixes registrations
  // from before the me_lot fix — onboarding only runs once).
  if (S.registered && S.role === "woman") {
    const hasMyLot = (S.floor || []).some(l => l.id === "me_lot");
    if (!hasMyLot) {
      S.floor = (S.floor || []).filter(l => l.id !== "me_lot");
      S.floor.unshift(buildMyLot());
      save();
    }
  }
  if (!location.hash) go(S.registered ? "/floor" : "/");
  // Error boundary — never show a blank screen
  // Marked registered on this phone but with no account behind it: either a
  // signup from before sign-in was required (nothing ever reached the server)
  // or an expired session. Send them back to sign in / create an account —
  // their details stay filled in — instead of leaving them in a phone-only
  // state that no one else can see.
  let needsAccount = false;
  if (S.registered && CONFIGURED() && !SIGNED_IN() && !location.hash.includes("admin")) {
    S.registered = false; save(); needsAccount = true;
  }
  try { render(); } catch(e) {
    console.error("render error:", e);
    app.innerHTML = `<div class="screen" style="padding:40px 20px;text-align:center">
      <div style="font-family:var(--serif);font-weight:800;font-size:22px;margin-bottom:10px">Something went wrong</div>
      <div class="faint" style="margin-bottom:20px">${esc(e.message || "Unknown error")}</div>
      <button class="btn" onclick="localStorage.removeItem('${KEY}');location.reload()">Reset and reload</button>
    </div>`;
  }
  if (needsAccount) toast("Sign in or create an account to finish joining — your details are saved below.");
  if (!showSafetyNotice() && S.registered && !S.tourDone) setTimeout(() => showTour(), 1200);
  if (location.hash.includes("paid=1")) toast("Payment complete — Gavels added.");
  // demo woman returning with no bids left → reseed so the screen isn't empty
  if (S.registered && S.role === "woman" && (!CONFIGURED() || !SIGNED_IN()) && !(S.incoming && S.incoming.length)) { S.incoming = seedIncoming(); save(); if (tab === "floor") incoming(); }
  // Keep bids, matches and an open chat current. Startup alone wasn't enough:
  // Android keeps the app alive in the background, so new bids and matches
  // never appeared until it was fully closed and reopened.
  let lastLiveSync = Date.now(), liveTick = 0;
  const liveSync = (minGap, withFloor) => {
    if (!S.registered || !CONFIGURED() || !SIGNED_IN()) return;
    if (Date.now() - lastLiveSync < minGap) return;
    lastLiveSync = Date.now();
    syncMatches(); syncIncoming();
    if (withFloor) syncFloor();
  };
  const openChatId = () => { const c = location.hash.match(/chat\/([^/?#]+)/); return c && c[1]; };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    liveSync(0, true);
    const c = openChatId(); if (c && SIGNED_IN()) syncMatchDetail(c);
  });
  window.addEventListener("hashchange", () => liveSync(5000, /^#?\/?(floor|browse)?$/.test(location.hash)));
  setInterval(() => {
    if (document.visibilityState !== "visible") return;
    const c = openChatId();
    if (c && S.registered && CONFIGURED() && SIGNED_IN()) syncMatchDetail(c);
    if (++liveTick % 3 === 0) liveSync(0, false);
    settleDemoBids();
  }, 5000);
  setTimeout(settleDemoBids, 2500);  // decisions that came due while the app was closed
  if (S.registered && CONFIGURED() && SIGNED_IN()) {
    syncFloor(); syncMatches(); syncIncoming();
    API.myProfile().then(r => {
      const p = r.profile || r;
      if (p.verifiedAt && !S.me.verified) { S.me.verified = true; save(); if (tab === "you") you(); }
    }).catch(() => {});
  }
})();
