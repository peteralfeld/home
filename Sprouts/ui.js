/* =========================================================================
   ui.js — Sprouts page controller: menus, canvas, pointer input, rendering.
   Geometry lives in geom.js (SproutsGeom), routing in relax.js (SproutsRelax).

   All game geometry is in WORLD coordinates. The world rectangle W0 x H0 is
   the size of the drawing area (in CSS pixels) when the game was started;
   when the window is resized the picture is scaled uniformly and centered —
   its positions only: curve widths, spot sizes and indices stay in screen
   pixels (v293, drawLayer).
   ========================================================================= */
(function () {
  'use strict';
  /* v166: the tab the game left for a window of its own (Y): a note only — nothing else starts here (no game,
     no workers, and above all no log written into the store the game's new window uses) */
  if (/[?&]moved(&|$)/.test(location.search)) {
    document.title = 'Sprouts';
    document.body.innerHTML = '<div style="color:#e8ecf5;font:18px Calibri, sans-serif;padding:2em">The game continues in another window. This one can be closed.' +
      '<br><br><a style="color:#87CEEB" href="' + location.pathname + '">Open a new game in this tab</a></div>';
    return;
  }
  var G = SproutsGeom, R = SproutsRelax, Rt = SproutsRoute, E = SproutsEngine, D = SproutsDescribe, Rm = SproutsRoom, Rd = SproutsRedraw, Ly = SproutsLayout, AI = SproutsAI, Nt = SproutsNet, Rg = SproutsRegions;
  /* moves.js (v137): the router's pieces and making room, shared with the room worker. They read and
     write the page's own game, settings, spot size, note and hush through MS. */
  var Mv = SproutsMoves, MS = { say: function (text, warn, detail, plain) { say(text, warn, detail, plain); } };
  Object.defineProperty(MS, 'game', { get: function () { return game; }, set: function (v) { game = v; } });
  Object.defineProperty(MS, 'route', { get: function () { return route; } });
  Object.defineProperty(MS, 'spotR', { get: function () { return SPOT_R; } });
  Object.defineProperty(MS, 'note', { get: function () { return note; }, set: function (v) { note = v; } });
  Object.defineProperty(MS, 'hush', { get: function () { return hush; }, set: function (v) { hush = v; } });
  var Mk = Mv.create(MS);
  var tangentsAt = Mk.tangentsAt, sideTest = Mk.sideTest, choosePort = Mk.choosePort, makeBand = Mk.makeBand, arrivalSide = Mk.arrivalSide,
      trialMove = Mk.trialMove, armFor = Mk.armFor, loopStart = Mk.loopStart, markedRoute = Mk.markedRoute,
      segIntersection = Mk.segIntersection, cornerProbe = Mk.cornerProbe, thinRoute = Mk.thinRoute, thinCurve = Mk.thinCurve;

  var SPOT_R0 = 6, LINE_W0 = 2.5;   // spot radius and curve width at scale 1 (Settings → Spot size, Curve thickness: × 0.5 … 3, v44; defaults × 2.5, × 2.3 from Peter's game of 10/14, v160; thin branch: × 0.8, × 1 from his snapshot of 10/31)
  var NUMBER_PX0 = 13, NUMBER_PX = NUMBER_PX0;   // spot numbers' font size at scale 1 (Settings → Number size: × 0.5 … 3, v56; default × 2 from Peter's game of 10/14, v160)
  var SPOT_R = 6;        // drawn radius of a spot — also what curves keep clear of (the disc), so a bigger spot needs more room
  /* v201 (Peter 10/21: two runs of the same n gave different games — "start with the same seed in future runs"):
     every random choice the page makes (the random layout, the Random player's move, the tie-breaks among equally
     good moves, the shuffle of the candidates) comes from rng(). Game → Random seed empty: Math.random, as before;
     a number: a seeded generator (mulberry32), started afresh by every new game, so the same seed, number of spots
     and settings give the same seeds and the same moves. (v306) Monte Carlo with a number of games: each search
     draws a base from rng(), and every random game gets its own generator from it (ai.js monteCarloGames), so the
     result is the same with any number of workers. Anything limited by SECONDS (Monte Carlo, Parity search) still
     depends on the machine's speed: how many games, how deep. */
  var seeded = null;
  function rng() { return seeded ? seeded() : Math.random(); }
  function reseed() { var v = document.getElementById('opt-seed').value.trim(); seeded = v === '' || !isFinite(Number(v)) ? null : AI.mulberry32(Math.floor(Number(v))); return seeded ? Math.floor(Number(v)) : null; }
  var SNAP = 16;         // a stroke starts/ends at a spot if within this distance
  var STEP = Mv.STEP;    // arc-length spacing of the resampled stroke (moves.js)
  var TOL = Mv.TOL, CERT = Mv.CERT;   // the fitted spline: within TOL of the relaxed band, clearance at least CERT · d0 (moves.js)
  var STEPS_PER_FRAME = 4;
  var RELAY_FRAME_MS = 30;   // A / R: descent steps per animation frame for about this long (v51: they run to convergence)
  var route = { d0: 6, D: 25, lambda: 1, animate: true, click: true, autoHuman: { M: false, R: false, Z: false }, autoAI: { M: false, R: true, Z: false }, keepSeeds: false, delayedTidy: true, tidyAfter: 2, heroic: false, thin: true, rFill: false, glassSize: 0.25, glassMag: 5, reviewMs: 100, triangles: false, markStopped: true, smallDead: true, numbers: true, deadNumbers: false, seedNumbers: true, spotScale: 0.8, lineScale: 1, numberScale: 1.4 };   // (thin branch, 10/31: D 25, sizes × 0.8 / 1 / 1.4, every Room box off — Peter's snapshot sprouts-snap-2026-10-31T21-32-45; v160: defaults from Peter's game sprouts-2026-10-14T14-07-51 — d0 6, spots ×2.5, curves ×2.3, indices ×2; v161: T, G, H kept as before — off, on, on) the Settings and Room menus (v146: spot size and curve thickness from Peter's game sprouts-2026-10-02T14-49-06; v152: autoHuman / autoAI, the Room menu's eight boxes — see LADDER)
  var LINE_W = 2.5;
  var MIN_SEP = 4 * SNAP; // least distance between initial spots

  /* v41 (Peter, 9/24): twelve colours as far apart as possible to the eye — the
     smallest CIEDE2000 difference between any two maximized (greedy farthest-point
     choice, then local search; red–green colour-blind differences counted too),
     gray fixed, white bold text legible on each (contrast ≥ 3 : 1) — closest pair
     ΔE 17.9. Third entry: the pastel background of the same hue (OKLCH lightness
     96.5 %, chroma 0.028). Sorted by hue. [name, colour, pastel] */
  var PALETTE = [
    ['Coral', '#f35a6c', '#ffeced'], ['Dark red', '#990000', '#ffede9'], ['Orange', '#fc6300', '#ffeee5'],
    ['Forest', '#126c3f', '#e5f9eb'], ['Sea green', '#51a27e', '#e4faee'], ['Cerulean', '#0193ae', '#e0f9ff'],
    ['Steel blue', '#2d6cab', '#e6f5ff'], ['Indigo', '#4812cf', '#f0f2ff'], ['Plum', '#633f63', '#feedfe'],
    ['Fuchsia', '#fc2dfc', '#ffedfd'], ['Rose', '#ac6488', '#ffecf6'], ['Gray', '#666666', '#f3f3f3']
  ];
  /* v55 (Peter, 9/26): eight plain colours added to every menu but the background,
     after the twelve. [name, colour, text colour in the menu] — black text where
     white would not be legible. */
  var EXTRA = [
    ['Black', '#000000', '#ffffff'], ['Red', '#ff0000', '#ffffff'], ['Green', '#008000', '#ffffff'],
    ['Blue', '#0000ff', '#ffffff'], ['Yellow', '#ffff00', '#000000'], ['Fluorescent yellow', '#ccff00', '#000000'],
    ['Fluorescent green', '#39ff14', '#000000'], ['Fluorescent red', '#ff355e', '#ffffff']
  ];
  /* The curve and spot menus: the twelve (white text) and the eight. */
  var COLOURS = PALETTE.map(function (c) { return [c[0], c[1], '#ffffff']; }).concat(EXTRA);
  /* (v274, Peter 11/14) five stronger pastels, equally spaced in hue at CIELAB lightness 88, chroma 18 — the
     pales are so faint that the most distinct five of them differed by only ΔE 5 (two "almost indistinguishable");
     these five differ by at least ΔE 14, also from White and Pale cerulean, and are the regions' default.
     [name, colour, its text colour in the menu] */
  var SOFT = [['Soft peach', '#ffd3c7', '#a6401e'], ['Soft khaki', '#dde0bd', '#5f5a1e'], ['Soft aqua', '#b4e7de', '#126c5f'],
              ['Soft sky', '#c1e1fd', '#2d6cab'], ['Soft lilac', '#f2d4ef', '#7a3f7a']];
  /* Backgrounds: white, the twelve pastels and the five soft colors (v274). [name, colour, its text colour in the menu] */
  var BACKGROUNDS = [['White', '#ffffff', '#000000']].concat(PALETTE.map(function (c) { return ['Pale ' + c[0].toLowerCase(), c[2], c[1]]; }),
                                                         SOFT, [['Medium gray', '#969696', '#000000']]);   // (v155, Peter: rgb(150,150,150), the default while computing)
  /* Spots are coloured by degree: how many curve ends are attached (0–3). */
  var COLOUR_ROLES = [
    ['background', 'Background'], ['busy', 'Background while computing'], ['player1', 'Player 1 curves'], ['player2', 'Player 2 curves'],
    ['deg0', 'Seeds'], ['deg1', 'Sprouts'], ['deg2', 'Links'], ['deg3', 'Stumps']   // (v158: the manual's terms for degree 0–3)
  ];
  /* defaults from Peter's game sprouts-2026-10-02T14-49-06.json (v146: Player 2 Green, spots with 1 curve Orange) */
  var colours = { background: '#e0f9ff', busy: '#ffffff', player1: '#0000ff', player2: '#008000',
                  deg0: '#ac6488', deg1: '#fc6300', deg2: '#fc2dfc', deg3: '#666666',
                  regions: true, regionChecked: null };   // (v274: Color regions, O; the boxes checked — null until the page sets the default)
  /* While the program is computing (the computer's turn, A, R, Z, making room) the background is
     Colors → Background while computing (v135, Peter; Medium gray #969696 by default since v155 — White
     v135–v154, light gray #c8c8c8 from v59/v89; thin branch: white again, Peter's snapshot of 10/31). */
  var roomBusy = false;  // M or the automatic room-making is at work (makeRoom → makeRoomNow)
  var routeBusy = false; // a marked route is being found in the worker (v139, routeAsync)
  /* Busy (Background while computing): A/R/Z, room-making, the other computer — and the computer's whole turn
     (v134, Peter: it was gray only while thinking, white while its move was drawn and between R and
     its next try), from maybeAI until the move is accepted (aiCommitted) or the turn ends. */
  function computing() { return !!relaying || roomBusy || routeBusy || !!ai || netGray(); }
  function background() { return computing() ? colours.busy : colours.background; }
  function spotColour(sp) { return colours['deg' + Math.min(3, sp.deg)]; }
  /* While a drag is on, the spots a release would join — the destination and
     the start spot, or the start spot alone with two more ends for a loop —
     are shown in the colour they will have AFTER the move (Peter, 9/22:
     release as soon as the colour changes). */
  function shownColour(i) {
    var sp = game.spots[i], add = 0;
    if (stroke && stroke.dest >= 0 && (i === stroke.dest || i === stroke.from)) add = 1;
    else if (stroke && stroke.dest < 0 && stroke.loop && i === stroke.from) add = 2;
    return colours['deg' + Math.min(3, sp.deg + add)];
  }

  /* Spots that have a life left but no move from them (Peter, 9/26 — drawn as
     rings): one life only (with two or three a loop back to the spot itself is
     always a move — v63, Peter: v57 ringed a lone spot with 3 lives), and no
     other spot with a life in any region it borders. Combinatorial, from the
     engine. Kept for the game object and its counts: a move or an added spot
     changes the counts, undo and load replace the object. */
  var stuckKey = null, stuckSet = {};
  function stuckSpots() {
    if (game.phase === 'place') return {};
    if (stuckKey && stuckKey.game === game && stuckKey.ns === game.spots.length && stuckKey.ne === game.edges.length) return stuckSet;
    var set = {}, reach = {}, i;
    try {
      E.analyse(game.spots, game.edges).regions.forEach(function (r) {
        var live = r.spots.filter(function (s) { return game.spots[s].deg < 3; });
        if (live.length > 1) live.forEach(function (s) { reach[s] = true; });
      });
    } catch (err) { return {}; }
    for (i = 0; i < game.spots.length; i++) if (game.spots[i].deg === 2 && !reach[i]) set[i] = true;
    stuckKey = { game: game, ns: game.spots.length, ne: game.edges.length }; stuckSet = set;
    return set;
  }

  var canvas = document.getElementById('board');
  var stage = document.getElementById('stage');
  var ctx = canvas.getContext('2d');
  var statusEl = document.getElementById('status');

  /* spots: {x, y, deg} (lives = 3 - deg).  edges: {a, b, pieces, h, player} — a and b index spots. */
  var game = { W0: 1, H0: 1, spots: [], edges: [], player: 1, moves: 0, phase: 'play' };
  /* THE UNDO STEPS (v269, Peter 11/12: "How about we only keep a list of the moves … when we go backwards in the move
     list we simply remove the curve of that move, and do not change the locations of the spots or curves"). Until v266
     every step was the whole picture as text — 1.5 GB for his 500-seed game, and the page died of it. Now, oldest first:
     MOVE — a move: going back takes its spot and its two curves off the picture AS IT IS NOW (they are the last ones;
            a move changes nothing else but two degrees, the count and the turn), and nothing else moves;
     SPOT — a spot placed or added by hand: going back takes it off;
     or a picture as text — a change of the picture alone (room made, R, Z, a spot moved by hand): going back puts
            that picture back. Pictures are kept only for the changes SINCE THE LAST MOVE: the next move drops them
            (moveStep), so they never add up.
     The moves themselves are nowhere but in the picture: its curves come in pairs through each move's new spot, in
     the order played, so the steps of a loaded game are read off it (stepsOf) and a game file holds no history. */
  var history = [], MOVE = 'move', SPOT = 'spot';
  var historyWhy = {};   // what the picture at history[i] was kept for (for the Undo log line; not saved)
  /* Where each seed, and each spot added by hand, first stood: i → [x, y, W0, H0] (N starts a new game from them,
     Replay replays from them; saved with a game). A spot not in it stands where it first stood, or nobody knows. */
  var firstAt = {};
  var stroke = null;     // { from: spotIndex, pts: [[x,y],...] } while the pointer is down
  var band = null;       // the elastic band being relaxed, while a move is animating
  var relaying = null;   // { kind: 'redraw' | 'fresh', keep, after, st, start, t0, before } while the drawing is rearranged (R) or drawn afresh (Z)
  var lastTry = null;    // how the move being relaxed was chosen ({ ar } armed, or { st } a drag), to arm again if it has no room (v39)
  var armed = null;      // click-to-connect: { a, start, planner, targets } after the first click
  var showPolygons = false;
  var view = { s: 1, ox: 0, oy: 0, cw: 1, ch: 1 };

  /* ---------------- status line ---------------- */
  var note = null;       // a remark to add to the next move's status line (e.g. why marks were ignored)
  var hush = 0;          // > 0 while a move is only being tried (making room): markedRoute's messages are not shown
  /* The status line speaks without pixels (Peter, 9/26, v63: not meaningful to a
     player); `detail`, the same with the numbers, goes to the log (and console). */
  /* Every status line of a game under way starts "Move N: " (Peter, 9/28,
     v91), N the move being made — the one to come, or at the end the one
     that cannot be made; the messages themselves no longer name it. Not
     while spots are being placed, nor for a guest before the host's game,
     nor (`plain`) for messages about starting or loading a new game (v92). */
  function say(text, warn, detail, plain) {
    if (hush) return;
    if (!plain && game && (game.phase === 'play' || game.phase === 'over') && !(net && net.role >= 2 && !net.started)) text = 'Move ' + (game.moves + 1) + ': ' + text;
    if (ai && warn) ai.lastWarn = text;
    statusEl.textContent = text;
    statusEl.classList.toggle('warn', !!warn);
    if (warn || detail) log('Message: ' + (detail || text).replace(/\s{2,}/g, ' '));   // refusals and warnings are part of the record
  }
  /* ---------------- the log ----------------
     A human-readable record of the session (Peter, 9/23): each game's start,
     every move (the spots it joined, its new spot, the region it split or
     the boundaries it joined — see describe.js), undos, loads, the end, and
     any script error. Each line also goes to the browser console; File →
     Save log writes them all to a text file (a page cannot read back the
     console itself, so the log keeps its own copy). */
  var logLines = [];
  var marksUsed = null;  // the spots marked to enclose for the move being routed, for its log line
  var pendingRoom = null; // { a, b, room }: a move refused for lack of room, which M would make room for
  var roomSnapshot = false; // the undo snapshot was taken when room was made, so the move that follows shares it
  var roomCheck = false;  // explainMarkedNoRoom is about to run (connectTo's timeout) — for the computer's watch (v69)
  var slideDrag = null;  // while a spot is moved by hand (Ctrl+drag): see startSpotDrag
  /* Who plays (Player 1 / Player 2 menus, v69): 'human', 'random' (Monte Carlo
     and parity search to come, with their trials / depth). Not saved with a game. */
  var players = { 1: { kind: 'human', trials: 100, depth: 6, mcSeconds: null, parSeconds: null, name: '' }, 2: { kind: 'parity', trials: 100, depth: 6, mcSeconds: null, parSeconds: 5, name: '' } };   // (v323: name — Player menu, for the record of the moves)   // (v73: seconds per move instead of games / depth, when set; v74 defaults, Peter: Human vs Parity search with 5 s)
  var ai = null;         // the computer's move under way: see aiMove
  var aiResume = null;   // the computer's move (or the other computer's) waiting for A or R of its ladder to finish: see aiClimb
  var hint = null;       // (v324, Peter 12/12: ? — what the computer would play in the human's place) { mx, my, enc, text, brief, verdict, atMove, hist, player } until the game changes
  var aiStopped = null;  // where the computer's ladder ran out: { here, key, mx, my, text, verdict } — it then tries that move again once, without the ladder (aiMove)
  var AI_DELAY = 300;    // ms between one move's end and the computer's next, so that a move can be seen (the one knob of the AI's pace)
  /* Workers (v71): the pool of Web Workers the searching players use — as many as the machine has by default (menu Workers). */
  var workersMax = Math.max(1, navigator.hardwareConcurrency || 1), workersWanted = workersMax, pool = [], jobs = {}, jobId = 0;
  var AI_CAP = 64;       // the most ways of enclosing boundaries one family contributes to a search node (ai.js children; a stopgap, see the notes)
  function log(text) {
    var t = new Date().toTimeString().slice(0, 8);
    text.split('\n').forEach(function (line, i) { logLines.push((i ? '         ' : t + ' ') + line); });
    console.log(text);
    logDirty = true;
  }
  /* The log SURVIVES A CRASH (v121; Peter's page ran out of memory twice and froze once, and the
     log went with it): it is kept in the browser's local storage as it grows (at most every
     LOG_STORE_MS, and then every LOG_ALIVE_MS anyway with the time the page was last seen alive);
     on the next start the old one is kept apart, and File → "Save the log of the last session"
     writes it out. Local storage may be refused (a private window): then nothing is kept, quietly. */
  var LOG_KEY = 'sprouts-log', LOG_PREV = 'sprouts-log-previous', LOG_STORE_MS = 1000, LOG_ALIVE_MS = 10000, LOG_MAX = 2000000;
  var logDirty = false, logStored = 0, previousLog = null;
  function logHead() { return 'Sprouts log — ' + document.getElementById('app-version').textContent + ', started ' + logStarted + '\n\n'; }
  var logStarted = new Date().toString();
  function storeLog(now) {
    if (!logDirty && now - logStored < LOG_ALIVE_MS) return;
    var text = logHead() + logLines.join('\n') + '\n(the page was last seen running at ' + new Date(now).toTimeString().slice(0, 8) + ')\n';
    if (text.length > LOG_MAX) text = '… (the start is cut off)\n' + text.slice(text.length - LOG_MAX);
    /* (v262) full: the newer half kept, and so on until it fits — the 11/10 series' log stopped being kept at 01:58 (the
       page's origin, localhost, shares its storage with the other programs there), and the crash after 2:00 left no trace */
    for (;;) {
      try { localStorage.setItem(LOG_KEY, text); break; }
      catch (e) { if (text.length < 2 * logHead().length) break; text = '… (the start is cut off)\n' + text.slice(text.length >> 1); }   // (refused outright, a private window: nothing kept)
    }
    logDirty = false; logStored = now;
  }
  log('Page started: ' + (navigator.hardwareConcurrency || '?') + ' logical processors' + (navigator.deviceMemory ? ', at least ' + navigator.deviceMemory + ' GB of memory (as the browser rounds it)' : '') + '; ' + navigator.userAgent.replace(/^.*(Chrome\/[\d.]+).*$/, '$1') + '.');
  try { previousLog = localStorage.getItem(LOG_KEY); if (previousLog) localStorage.setItem(LOG_PREV, previousLog); else previousLog = localStorage.getItem(LOG_PREV); } catch (e) { previousLog = null; }
  if (previousLog) log('The log of the last session (up to the moment that page last ran) is kept: File → Save the log of the last session.');
  /* What the page is doing, for the log's watch lines */
  function busyWith() {
    var w = [];
    if (relaying) w.push(relaying.kind === 'fresh' ? 'drawing afresh (Z)' : 'rearranging (R)');
    if (roomBusy) w.push('making room');
    if (routeBusy) w.push('finding a way for a curve');
    if (ai && ai.thinking) w.push('the computer thinking');
    if (band) w.push('drawing a curve');
    return w.length ? w.join(', ') : 'nothing in particular';
  }
  /* MEMORY and WORKERS now and then (v121): the page's own JavaScript heap (Chrome tells only the
     page's, not the workers'), and how many workers are alive — thinking and drawing */
  function memoryText() {
    var m = performance.memory, mb = function (x) { return Math.round(x / 1048576); };
    return (m ? 'page heap ' + mb(m.usedJSHeapSize) + ' MB (limit ' + mb(m.jsHeapSizeLimit) + ' MB)' : 'page heap unknown') +
           '; workers alive: ' + pool.length + ' thinking, ' + drawPool.length + ' drawing; undo steps: ' + history.length;
  }
  var MEMORY_EVERY_MS = 300000, lastMemory = 0, lastTick = Date.now(), TICK_MS = 1000, wasHidden = false;   // (a hidden tab's timers are slowed by the browser: no watch line then)
  var lastBusy = 'nothing in particular';   // what the page was doing at the last tick — when the block began, near enough (v139: the
                                            // state after a block misnamed it — Peter's 17 s of 10/1 was room-making, logged as "drawing a curve")
  document.addEventListener('visibilitychange', function () { wasHidden = true; });
  setInterval(function () {
    var now = Date.now(), late = now - lastTick - TICK_MS, busy = busyWith();
    /* a tick far later than due: the page's own thread was blocked (a freeze, as far as the user can tell) */
    if (late > 5 * TICK_MS && !document.hidden && !wasHidden) log('Watch: the page did not respond for ' + (late / 1000).toFixed(0) + ' s (busy with: ' + lastBusy + (busy !== lastBusy ? '; afterwards: ' + busy : '') + '); ' + memoryText() + '.');
    lastTick = now; wasHidden = document.hidden; lastBusy = busy;
    if (now - lastMemory > MEMORY_EVERY_MS) { lastMemory = now; if (logLines.length) log('Watch: ' + memoryText() + '; busy with: ' + busyWith() + '.'); }
    storeLog(now);
  }, TICK_MS);
  function rulesName(r) { return r === 'misere' ? 'misère play' : 'normal play'; }
  window.addEventListener('error', function (e) {
    log('Script error: ' + e.message + (e.filename ? ' (' + e.filename.split('/').pop().split('?')[0] + ':' + e.lineno + ')' : ''));
  });
  window.addEventListener('unhandledrejection', function (e) { log('Script error: ' + (e.reason && e.reason.message || e.reason)); });

  /* Players are called by their curve colours ("Blue", "Red"); if both use the
     same colour, "Player 1" and "Player 2". */
  function playerName(p) {
    var mine = colours['player' + p], other = colours['player' + (3 - p)];
    if (mine === other) return 'Player ' + p;
    for (var i = 0; i < COLOURS.length; i++) if (COLOURS[i][1] === mine) return COLOURS[i][0];
    return 'Player ' + p;
  }
  function sayTurn() {
    netPublish();                                 // (watch trial: the host keeps the room's state current for spectators)
    var w = net && net.session.waiting;
    if (w) {                                      // (v79: my action is on its way to the other computer — the page is gray meanwhile)
      say(w.type === 'move' ? 'Your move is being drawn on the other computer…' : w.type === 'undo' ? 'Undoing on the other computer…' : 'Starting the game on the other computer…');
    } else if (net && net.role === 2 && !net.started) {
      say('Connected as guest.   Waiting for the host to start a game…');
    } else if (net && net.role === 3 && !net.started) {
      say('Watching room ' + net.code + '.   Waiting for the host to start a game…');
    } else if (game.phase === 'place') {
      say('Click to place the spots (' + game.spots.length + ' so far), then press Enter or N to start.');
    } else if (game.phase === 'over') {
      sayGameOver();
    } else {
      if (net && net.role === 3) say(playerName(game.player) + (game.player === 1 ? ' (the host)' : ' (the guest)') + ' to move   —   you are watching   ' + countsText());   // (watch trial)
      else say(playerName(game.player) + (net ? (game.player === net.role ? ' (you)' : ' on the other computer') : '') + ' to move   ' + countsText());   // (v312, Peter 12/3: no computer plays in a net game — the player is on the other computer)
    }
  }
  /* "L=9  m=2  M=7  K=1" (Peter, 9/27, v75; L 9/28, v91): L the lives left on
     the board (all of them, also those no curve can reach any more), m and M
     the least and most moves the game can still last (m the pharisee count of v76, ai.js bounds; M the
     longest game itself, v173 — see longest), K the spots with one life and nowhere to go
     (the rings). */
  function countsText() {
    if (game.phase !== 'play' && game.phase !== 'over') return '';
    var pos = AI.fromAnalysis(E.analyse(game.spots, game.edges), game.spots), b = AI.bounds(pos), x = longest(pos);
    return 'L=' + b.L + '  m=' + b.m + '  ' + mText(b, x, '') + '  K=' + Object.keys(stuckSpots()).length;
  }
  /* M, the most moves the game can still last (v173, Peter 10/18: a number of moves that can really be
     made). ai.js maxMoves works it out — the parts' longest games — in a worker of its own (maxWorker),
     without a time limit; until the answer is in, the bound is shown as "M≤N". The answer is kept for
     the position it belongs to (ai.js key); a new position takes the worker over (it works in slices and
     keeps what it has shown for the next). Without workers (the page opened as a file) the bound stays. */
  var maxWorker = null, maxFor = null, maxKnown = {}, maxIds = {}, maxId = 0;
  /* the bytes a worker's tables may take (the longest games', and since v180 the search's own table too, halves
     of it): the page and all its workers share one heap (Chrome's limit, performance.memory), so half of it
     shared out among the pool and the worker for M (v173) */
  function mxBudget() { var m = performance.memory, lim = m && m.jsHeapSizeLimit ? m.jsHeapSizeLimit : 4294967296; return Math.floor(lim / (2 * (pool.length + 1))); }
  function posSig() { return AI.key(AI.fromAnalysis(E.analyse(game.spots, game.edges), game.spots)); }
  function mText(b, x, sp) { return x === null ? 'M' + sp + '≤' + sp + b.M : 'M' + sp + '=' + sp + x; }
  function longest(pos) {
    if (!AI.canMove(pos)) return 0;                // no move: nothing to work out (v177)
    var sig = AI.key(pos);
    if (maxKnown[sig] !== undefined) return maxKnown[sig];
    if (noWorkers || maxFor === sig) return null;
    if (!maxWorker) {
      try { maxWorker = new Worker('sprouts-worker.js' + version()); } catch (e) { return null; }
      maxWorker.onmessage = function (e) {
        var s = maxIds[e.data.id]; delete maxIds[e.data.id];
        if (s === maxFor) maxFor = null;
        if (s === undefined || e.data.M < 0) return;
        maxKnown[s] = e.data.M;
        if (s !== posSig()) return;
        if (titleFor === s) document.title = titleText = titleText.replace(/M ≤ \d+/, 'M = ' + e.data.M);   // (the title of this position, also while the page computes and updateTitle waits; document.title itself comes back with its spaces collapsed)
        if (game.phase === 'play' || game.phase === 'over') statusEl.textContent = statusEl.textContent.replace(/M≤\d+/, 'M=' + e.data.M);
      };
      maxWorker.onerror = function (e) { log('Script error in the worker for M: ' + e.message); maxFor = null; };
    }
    maxFor = sig; maxIds[++maxId] = sig;
    maxWorker.postMessage({ id: maxId, kind: 'maxmoves', pos: pos, mxBudget: mxBudget() });
    return null;
  }
  /* The player to move has no move. Normal play: they lose; misère: they win. */
  /* (for the status line, `brief`: without the count of moves — say puts the move number in front) */
  function gameOverText(brief) {
    var stuck = playerName(game.player), other = playerName(3 - game.player);
    var misere = game.rules === 'misere';
    return stuck + " can't move — " + (misere ? stuck + ' wins (misère).' : other + ' wins.') + (brief ? '   Game over.' : '   Game over after ' + game.moves + ' moves.') +
      '   ' + countsText();   // (v177, Peter: L m M K in the game-over message too — L the lives left, K the survivors)
  }
  function sayGameOver() { say(gameOverText(true)); }

  /* ---------------- view ---------------- */
  function resizeCanvas() {
    var dpr = window.devicePixelRatio || 1;
    view.cw = stage.clientWidth; view.ch = stage.clientHeight;
    canvas.width = Math.max(1, Math.round(view.cw * dpr));
    canvas.height = Math.max(1, Math.round(view.ch * dpr));
    view.s = Math.min(view.cw / game.W0, view.ch / game.H0);
    view.ox = (view.cw - game.W0 * view.s) / 2;
    view.oy = (view.ch - game.H0 * view.s) / 2;
    if (typeof sizeW !== 'undefined' && sizeW) showSize();   // (v302: the fields show the drawing area, which a new game can change without a resize)
    draw();
  }
  function toWorldRaw(e) {
    var r = canvas.getBoundingClientRect();
    return [(e.clientX - r.left - view.ox) / view.s, (e.clientY - r.top - view.oy) / view.s];
  }
  /* (v223) a point inside the magnifier means the magnified point under it: f + (p − c) / m, f the point of the picture
     shown at the glass's center c (v286: f = c until the wheel magnifies about the pointer — glassFocus) */
  function glassFocus() { return [glass.fx !== undefined ? glass.fx : glass.x, glass.fy !== undefined ? glass.fy : glass.y]; }
  function toWorld(e) {
    var p = toWorldRaw(e);
    if (glass && G.dist(p, [glass.x, glass.y]) < glassR()) { var f = glassFocus(); p = [f[0] + (p[0] - glass.x) / route.glassMag, f[1] + (p[1] - glass.y) / route.glassMag]; }
    return p;
  }

  /* ---------------- drawing ---------------- */
  /* The page's title carries the game's numbers (v126, Peter): "Sprouts v. N" with no game (spots being
     placed), else "Sprouts v. N   yyy: P = …  L = …  m = …  M = …  K = …  R = …" — yyy the move number as
     on the status line, P the spots not made by moves (original and hand-added), L m M K as countsText,
     R the regions (the outside included). Updated from draw, but not while the page computes, redraws or
     animates a move, so the numbers change with each move only; recomputed only when the position's
     signature changes. */
  var titleKey = null, titleText = '', titleFor = null;   // (v173: the title as written and the position it is for — longest's answer goes into it)
  function updateTitle() {
    if (computing() || band) return;
    var v = 'Sprouts v. ' + (document.getElementById('app-version').textContent.match(/[\d.]+$/) || [''])[0];
    if (game.phase !== 'play' && game.phase !== 'over') { titleKey = null; if (document.title !== v) document.title = v; return; }
    var key = game.phase + '|' + game.moves + '|' + game.spots.length + '|' + game.edges.map(function (e) { return e.a + '-' + e.b; }).join(',');
    if (key === titleKey) return;
    titleKey = key;
    var an = E.analyse(game.spots, game.edges), pos = AI.fromAnalysis(an, game.spots), b = AI.bounds(pos), x = longest(pos);
    titleFor = AI.key(pos);
    document.title = titleText = v + '   ' + (game.moves + 1) + ': P = ' + (game.spots.length - game.moves) + '  L = ' + b.L + '  m = ' + b.m + '  ' + mText(b, x, ' ') +
      '  K = ' + Object.keys(stuckSpots()).length + '  R = ' + an.regions.length;
  }
  var deadColor = null;
  function draw() {
    updateTitle();
    var dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    /* (v296, Peter 11/18: "so it's apparent that the space isn't available") the game's own rectangle W0 x H0 in the
       background color; what a window of another shape adds beside it is the page's own dark gray (style.css body),
       as around a drawing area made smaller by Game → Size in a tab — Peter: "The dead areas should be the same color" */
    ctx.fillStyle = deadColor || (deadColor = getComputedStyle(document.body).backgroundColor);
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = background();
    ctx.fillRect(dpr * view.ox, dpr * view.oy, dpr * view.s * game.W0, dpr * view.s * game.H0);
    ctx.setTransform(dpr * view.s, 0, 0, dpr * view.s, dpr * view.ox, dpr * view.oy);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    drawLayer(null);
    if (glass) drawGlass();
  }
  /* The picture, in world coordinates under the view's transform. L (v223, the magnifier's lens): null for the picture
     itself; else { cx, cy, m, R } — every POSITION is mapped by p → c + m (p − c) (the layout magnified about the
     glass's center c), while line widths, spot sizes, rings, marks and indices keep their sizes (Peter 11/1:
     "the magnification applies to the layout of the curves, but not to their thickness or the diameter of spots
     and the size of any indices"). The map is affine, so a Bézier piece maps to the Bézier piece of its mapped
     control points: exact at any magnification. Only what can reach the glass is drawn (vis, and the curve
     pieces whose control points' box comes near it), which also keeps the coordinates handed to the canvas
     small. */
  /* (v293, Peter 11/17: "resizing the window also resizes the diameter of the spots and the size of its labels … readability of
     indices and visibility of lines should not be reduced") The layer is drawn in screen pixels: every POSITION goes through
     the view (ox + s · x), so the picture still scales with the window, but line widths, spot sizes, rings, marks and indices
     are pixels on the screen at any size of the window — as in the magnifier since v223. The game's geometry (clearances,
     the comfort distance, the disc curves keep clear of) is the picture's and scales with it. */
  function drawLayer(L) {
    var dpr = window.devicePixelRatio || 1;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);       // (the glass's clip, set under the view's transform, stays)
    try { drawLayerIn(L); } finally { ctx.restore(); }
  }
  function drawLayerIn(L) {
    var i, j, e, b, vs = view.s, u = 1 / vs;
    var mx = L ? function (x) { return view.ox + vs * (L.cx + L.m * (x - L.fx)); } : function (x) { return view.ox + vs * x; };   // (v286: fx, fy the point shown at the glass's center)
    var my = L ? function (y) { return view.oy + vs * (L.cy + L.m * (y - L.fy)); } : function (y) { return view.oy + vs * y; };
    var vis = L ? function (x, y, r) { var dx = x - L.fx, dy = y - L.fy, q = (L.R + r * u) / L.m; return dx * dx + dy * dy <= q * q; } : function () { return true; };
    var pieceVis = L ? function (b, r) {
      var x0 = Math.min(b[0][0], b[1][0], b[2][0], b[3][0]), x1 = Math.max(b[0][0], b[1][0], b[2][0], b[3][0]);
      var y0 = Math.min(b[0][1], b[1][1], b[2][1], b[3][1]), y1 = Math.max(b[0][1], b[1][1], b[2][1], b[3][1]);
      var dx = Math.max(x0 - L.fx, 0, L.fx - x1), dy = Math.max(y0 - L.fy, 0, L.fy - y1), q = (L.R + r * u) / L.m;
      return dx * dx + dy * dy <= q * q;
    } : function () { return true; };

    fillRegions(mx, my);
    for (i = 0; i < game.edges.length; i++) {
      e = game.edges[i];
      ctx.beginPath();
      var open = false;
      for (j = 0; j < e.pieces.length; j++) {
        b = e.pieces[j];
        if (!pieceVis(b, LINE_W)) { open = false; continue; }
        if (!open) { ctx.moveTo(mx(b[0][0]), my(b[0][1])); open = true; }
        ctx.bezierCurveTo(mx(b[1][0]), my(b[1][1]), mx(b[2][0]), my(b[2][1]), mx(b[3][0]), my(b[3][1]));
      }
      ctx.strokeStyle = e.player === 1 ? colours.player1 : colours.player2;
      ctx.lineWidth = LINE_W;
      ctx.stroke();
    }

    if (showPolygons) {
      ctx.strokeStyle = '#888888'; ctx.fillStyle = '#888888'; ctx.lineWidth = 1;
      for (i = 0; i < game.edges.length; i++) {
        for (j = 0; j < game.edges[i].pieces.length; j++) {
          b = game.edges[i].pieces[j];
          if (!pieceVis(b, 2)) continue;
          ctx.beginPath();
          ctx.moveTo(mx(b[0][0]), my(b[0][1])); ctx.lineTo(mx(b[1][0]), my(b[1][1]));
          ctx.lineTo(mx(b[2][0]), my(b[2][1])); ctx.lineTo(mx(b[3][0]), my(b[3][1]));
          ctx.stroke();
          ctx.fillRect(mx(b[1][0]) - 2, my(b[1][1]) - 2, 4, 4);
          ctx.fillRect(mx(b[2][0]) - 2, my(b[2][1]) - 2, 4, 4);
          ctx.beginPath(); ctx.arc(mx(b[3][0]), my(b[3][1]), 2, 0, 2 * Math.PI); ctx.fill();
        }
      }
    }

    function polyline(pts) {
      ctx.beginPath(); ctx.moveTo(mx(pts[0][0]), my(pts[0][1]));
      for (var k = 1; k < pts.length; k++) ctx.lineTo(mx(pts[k][0]), my(pts[k][1]));
    }
    if (slideDrag && slideDrag.mode === 'extend' && slideDrag.trail.length > 1) {   // the extension being drawn by hand
      polyline(slideDrag.trail);
      var eo = game.edges[slideDrag.one.e];
      ctx.strokeStyle = eo.player === 1 ? colours.player1 : colours.player2;
      ctx.globalAlpha = 0.5; ctx.lineWidth = LINE_W; ctx.stroke(); ctx.globalAlpha = 1;
    }
    var poly = stroke && stroke.pts.length > 1 ? [[game.spots[stroke.from].x, game.spots[stroke.from].y]].concat(stroke.pts) : band ? band.pts : null;
    if (poly) {
      polyline(poly);
      ctx.strokeStyle = game.player === 1 ? colours.player1 : colours.player2;
      ctx.globalAlpha = 0.5; ctx.lineWidth = LINE_W; ctx.stroke(); ctx.globalAlpha = 1;
    }

    var chosen = stroke ? stroke.from : armed ? armed.a : -1;   // the spot a press or click settled on
    if (chosen >= 0) {
      ctx.beginPath(); ctx.arc(mx(game.spots[chosen].x), my(game.spots[chosen].y), 3 * SPOT_R, 0, 2 * Math.PI);   // clear of a lit spot's doubled disc
      ctx.strokeStyle = game.player === 1 ? colours.player1 : colours.player2; ctx.lineWidth = 1.5; ctx.stroke();
    }
    var side = armed && armed.start !== armed.spot ? armed.start : stroke && stroke.side ? stroke.side : null;
    if (side) {                                  // the chosen side, as a short stub from the spot
      var from = armed ? armed.spot : [game.spots[stroke.from].x, game.spots[stroke.from].y];
      var fx = mx(from[0]), fy = my(from[1]);    // (in the magnifier the stub keeps its length, like the other marks)
      ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx + side[0] - from[0], fy + side[1] - from[1]);
      ctx.strokeStyle = game.player === 1 ? colours.player1 : colours.player2; ctx.lineWidth = LINE_W; ctx.stroke();
    }
    var blocked = armed ? armed.blocked : stroke ? stroke.blocked : null;
    if (blocked) {                               // allowed but no room: a dashed ring where a lit spot's disc would be
      ctx.setLineDash([3, 3]); ctx.lineWidth = 1.5;
      Object.keys(blocked).forEach(function (k) {
        var q = game.spots[k];
        ctx.beginPath(); ctx.arc(mx(q.x), my(q.y), 2 * SPOT_R, 0, 2 * Math.PI); ctx.strokeStyle = shownColour(Number(k)); ctx.stroke();
      });
      ctx.setLineDash([]);
    }
    /* View → Mark a move that could not be drawn (v206, Peter 10/29): the computer's ladder ran out
       (aiStops) and the game stopped — its move's start spot ringed and its destination dashed, as a
       human's armed move is, until the game changes (a snapshot or an undo: history.length) */
    if (route.markStopped && aiStopped && aiStopped.hist === history.length && aiStopped.atMove === game.moves && !computing()) {
      var sm = game.spots[aiStopped.mx], dm = game.spots[aiStopped.my];
      ctx.strokeStyle = game.player === 1 ? colours.player1 : colours.player2; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(mx(sm.x), my(sm.y), 3 * SPOT_R, 0, 2 * Math.PI); ctx.stroke();
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.arc(mx(dm.x), my(dm.y), aiStopped.mx === aiStopped.my ? 2 * SPOT_R : 3 * SPOT_R, 0, 2 * Math.PI); ctx.stroke();
      ctx.setLineDash([]);
    }
    /* (v324) ?'s hint, as the stopped move above, until the game changes; the spots it encloses dotted */
    if (hint && hint.hist === history.length && hint.atMove === game.moves && game.phase === 'play' && !computing()) {
      var hs = game.spots[hint.mx], hd = game.spots[hint.my];
      ctx.strokeStyle = game.player === 1 ? colours.player1 : colours.player2; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(mx(hs.x), my(hs.y), 3 * SPOT_R, 0, 2 * Math.PI); ctx.stroke();
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.arc(mx(hd.x), my(hd.y), hint.mx === hint.my ? 2 * SPOT_R : 3 * SPOT_R, 0, 2 * Math.PI); ctx.stroke();
      ctx.setLineDash([1, 3]);
      Object.keys(hint.enc).forEach(function (k) { var he = game.spots[k]; ctx.beginPath(); ctx.arc(mx(he.x), my(he.y), 2 * SPOT_R, 0, 2 * Math.PI); ctx.stroke(); });
      ctx.setLineDash([]);
    }
    var stuck = stuckSpots(), orig = route.triangles ? originalSpots() : {};
    for (i = 0; i < game.spots.length; i++) {
      var sp = game.spots[i], sr = spotRadius(i);
      if (!vis(sp.x, sp.y, 2 * sr)) continue;
      var sx = mx(sp.x), sy = my(sp.y);
      ctx.fillStyle = shownColour(i);
      if (isMarked(i)) {                         // marked to be enclosed: drawn as a square
        ctx.fillRect(sx - 1.1 * sr, sy - 1.1 * sr, 2.2 * sr, 2.2 * sr);
      } else if (orig[i]) {                      // View → Initial seeds as triangles (v98; named so v159): the disc's area, point up; hollow where the disc would be a ring
        var tr = TRI * sr;
        triangle(sx, sy, tr); ctx.fill();
        if (stuck[i]) { triangle(sx, sy, tr - 2 * RING * sr); ctx.fillStyle = background(); ctx.fill(); }
      } else if (stuck[i]) {                     // lives left, no other spot to reach: a ring (RING of the radius), the background inside
        ctx.beginPath(); ctx.arc(sx, sy, sr, 0, 2 * Math.PI); ctx.fill();
        ctx.beginPath(); ctx.arc(sx, sy, (1 - RING) * sr, 0, 2 * Math.PI); ctx.fillStyle = background(); ctx.fill();
      } else {
        ctx.beginPath(); ctx.arc(sx, sy, sr, 0, 2 * Math.PI); ctx.fill();
      }
    }
    if (route.numbers) {   // View → Spot indices (S): spots numbered 1, 2, … in order of creation; saved with a game since v244
      ctx.font = 'bold ' + NUMBER_PX + 'px Calibri, "Segoe UI", sans-serif';
      ctx.textBaseline = 'bottom';
      for (i = 0; i < game.spots.length; i++) {
        if (!route.deadNumbers && game.spots[i].deg >= 3) continue;   // View → No indices at stumps (G, v133; named so v157; on by default, over S)
        if (!route.seedNumbers && game.spots[i].deg === 0) continue;   // View → No indices at seeds (/, v191; off by default since v193 — Peter wants it for making room, where the seeds of a region are all alike)
        if (!vis(game.spots[i].x, game.spots[i].y, 4 * NUMBER_PX)) continue;
        var r = spotRadius(i), label = String(i + 1), lx = mx(game.spots[i].x) + r + 2, ly = my(game.spots[i].y) - r + 2;
        ctx.lineWidth = 3 * NUMBER_PX / NUMBER_PX0; ctx.strokeStyle = background(); ctx.strokeText(label, lx, ly);
        ctx.fillStyle = shownColour(i); ctx.fillText(label, lx, ly);
      }
    }
  }
  /* THE MAGNIFIER (v223, Peter 11/1): a circle of radius glassR() (View → Magnifier size: a share of
     max(width, height) of the drawing, as its diameter) about glass = { x, y } (world coordinates, so it stays over
     the same place of the picture when the window changes), showing the picture magnified route.glassMag times
     about its center (drawLayer). Placed and moved with Alt+click / Alt+drag, taken away with an Alt+click inside
     it (or View → Magnifier); clicks and drags inside it act on the magnified picture (toWorld). Not saved with a
     game; left out of P's picture, kept in B's snapshot (which records the screen). */
  var glass = null, glassDrag = null, glassFrame = 0, ctrlPress = null;   // (ctrlPress, v225: a Ctrl+press not yet a click or a drag)
  function glassR() { return route.glassSize * Math.max(game.W0, game.H0) / 2; }
  function drawGlass() {
    var R = glassR(), cx = glass.x, cy = glass.y, px = 1 / view.s;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, 2 * Math.PI); ctx.clip();
    ctx.fillStyle = background(); ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
    var f = glassFocus();
    drawLayer({ cx: cx, cy: cy, fx: f[0], fy: f[1], m: route.glassMag, R: R });
    ctx.restore();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, 2 * Math.PI);
    ctx.lineWidth = 9 * px; ctx.strokeStyle = '#ffffff'; ctx.stroke();      // (v285, Peter 11/16: the rim three times as thick — 3 and 1.5 px before)
    ctx.lineWidth = 4.5 * px; ctx.strokeStyle = '#404040'; ctx.stroke();
    var label = glassMagText(route.glassMag);
    ctx.font = 'bold ' + (13 * px) + 'px Calibri, "Segoe UI", sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
    ctx.lineWidth = 3 * px; ctx.strokeStyle = '#ffffff'; ctx.strokeText(label, cx, cy + R - 15 * px);
    ctx.fillStyle = '#404040'; ctx.fillText(label, cx, cy + R - 15 * px);   // (v285: clear of the thicker rim)
    ctx.textAlign = 'start';
  }
  /* Colors → Color regions (v274, Peter 11/14; regions.js): the inner regions filled, each in one of five colors
     different from those of the regions it shares a curve with; the outside keeps the Background (while computing)
     color. The topology (regions as half-edge cycles, their neighbors) is worked out again when the counts change or the
     game object is replaced — except while R, Z, making room or a dragged spot replace it frame by frame without changing the
     position: then only when the counts change or a face cycle turns over (Z or the inside-out flip made another
     region the outside). The colors of the previous topology are handed on (regions.js assign). */
  var ONLY_CHECKED = ['#969696'];   // (Medium gray: a region color only when checked — Peter 11/14, too dominant)
  var regionCache = { game: null, key: '', topo: null, col: null }, regionPal = { key: '', list: null };
  function regionKey() { return game.spots.length + ':' + game.edges.length + ':' + game.moves; }
  function regionTopo() {
    var c = regionCache, key = regionKey(), frames = !!relaying || roomBusy || !!slideDrag;
    if (c.topo && c.key === key && (c.game === game || (frames && Rg.facesUpright(c.topo, game.edges)))) { c.game = game; return c; }   // (the counts too: undo changes the game object in place)
    var topo = Rg.topology(E.analyse(game.spots, game.edges), game.edges.length);
    if (!Rg.facesUpright(topo, game.edges)) { c.topo = null; return c; }   // (cannot happen: the analysis decides the faces by the same sign)
    var col;
    try { col = Rg.assign(topo, c.topo, c.col); }
    catch (err) { log('Color regions: ' + err.message); c.topo = null; return c; }
    c.game = game; c.key = key; c.topo = topo; c.col = col;
    return c;
  }
  function regionPalette() {
    var key = (colours.regionChecked || []).join() + '|' + colours.background + '|' + colours.busy;
    if (regionPal.key !== key) { regionPal.key = key; regionPal.list = Rg.choose(BACKGROUNDS, colours.regionChecked || [], [colours.background, colours.busy], ONLY_CHECKED); }
    return regionPal.list;
  }
  function fillRegions(mx, my) {
    if (!colours.regions || !game.edges.length) return;
    var c = regionTopo(), pal = regionPalette();
    if (!c.topo) return;
    c.topo.regions.forEach(function (r, i) {
      ctx.beginPath();
      r.cycles.forEach(function (cyc) {
        var started = false;
        cyc.forEach(function (h) {
          var ps = game.edges[h >> 1].pieces, back = h & 1;
          for (var k = 0; k < ps.length; k++) {
            var b = back ? ps[ps.length - 1 - k] : ps[k], p0 = back ? b[3] : b[0], p1 = back ? b[2] : b[1], p2 = back ? b[1] : b[2], p3 = back ? b[0] : b[3];
            if (!started) { ctx.moveTo(mx(p0[0]), my(p0[1])); started = true; }
            ctx.bezierCurveTo(mx(p1[0]), my(p1[1]), mx(p2[0]), my(p2[1]), mx(p3[0]), my(p3[1]));
          }
        });
        ctx.closePath();
      });
      ctx.fillStyle = pal[c.col[i]];
      ctx.fill('evenodd');
    });
  }
  function toggleRegions() { setRegions(!colours.regions); say('Color regions ' + (colours.regions ? 'on' : 'off') + '.'); }   // O
  function setRegions(on) { colours.regions = on; syncRegionUI(); draw(); }
  var regionUI = null;
  function syncRegionUI() {
    if (!regionUI) return;
    regionUI.box.checked = colours.regions;
    regionUI.words.querySelector('.region-more').innerHTML = regionUI.open ? '&#9652;' : '&#9662;';
    regionUI.grid.style.display = regionUI.open ? '' : 'none';
    var pal = regionPalette();
    regionUI.picks.forEach(function (pk) {
      pk.box.checked = (colours.regionChecked || []).indexOf(pk.hex) >= 0;
      pk.label.classList.toggle('inuse', pal.indexOf(pk.hex) >= 0);
    });
  }
  function glassMagText(m) { return (m < 10 ? m.toFixed(1).replace(/\.0$/, '') : String(Math.round(m))) + '×'; }
  function drawSoon() { if (!glassFrame) glassFrame = requestAnimationFrame(function () { glassFrame = 0; draw(); }); }
  function setGlass(g) { glass = g; document.getElementById('opt-glass').checked = !!g; draw(); }

  /* An equilateral triangle, point up, centered on (x, y), R the distance from
     the center to a corner (v98). TRI: the R that gives a disc's area
     (3√3/4 R² = π r²). A hollow spot (a ring: lives left, no other spot to reach) keeps RING of its radius
     as the ring, the opening inside it in proportion (v187, Peter: with the spot size from the drawing area,
     v186, a ring as thick as a curve left almost no opening — 5.8 px curves on a 12 px spot); 3/8 is the look
     of his defaults of 10/14 (a 5.8 px ring on a 30 px spot). A hollow triangle's band is as wide: the inner
     triangle's R is 2·RING·r less. */
  var TRI = Math.sqrt(4 * Math.PI / (3 * Math.sqrt(3))), RING = 3 / 8;
  function triangle(x, y, R) {
    ctx.beginPath();
    for (var k = 0; k < 3; k++) { var t = -Math.PI / 2 + 2 * Math.PI * k / 3; ctx[k ? 'lineTo' : 'moveTo'](x + R * Math.cos(t), y + R * Math.sin(t)); }
    ctx.closePath();
  }
  /* The original spots: every spot that is not a move's new spot — the game's
     starting spots and any added by hand (Ctrl+click). A move's edges come in
     pairs 2m, 2m + 1 through its spot (redraw.js moveUnits). */
  function originalSpots() {
    var out = {}, e = game.edges, i;
    for (i = 0; i < game.spots.length; i++) out[i] = true;
    for (i = 0; i + 1 < e.length; i += 2) if (e[i].b === e[i + 1].a) delete out[e[i].b];
    return out;
  }

  /* Possible destinations are drawn at twice their radius while a start spot is armed. */
  /* View → Stumps half size (v130, Peter; on by default): a spot of degree 3 at half the diameter — since v212
     not only drawn so but counted so for room everywhere (relax.js fullRadius; setSmallDead keeps relax.js's
     switch with route.smallDead) */
  function spotRadius(i) {
    var t = armed ? armed.targets : stroke ? stroke.targets : null, own = R.fullRadius(game.spots[i], SPOT_R);
    return t && t[i] ? 2 * own : own;
  }
  function setSmallDead(on) { route.smallDead = on; R.setHalfStumps(on); document.getElementById('opt-smalldead').checked = on; }
  function isMarked(i) { return !!(armed && armed.markedSpots[i]); }

  /* ---------------- game set-up ---------------- */
  function snapshot(why) { if (why) historyWhy[history.length] = why; history.push(JSON.stringify(game)); }
  function isPicture(e) { return e !== MOVE && e !== SPOT; }
  function dropPictures() { while (history.length && isPicture(history[history.length - 1])) { delete historyWhy[history.length - 1]; history.pop(); } }
  function moveStep() { dropPictures(); history.push(MOVE); }   // before a move goes into the game
  function spotStep() { dropPictures(); history.push(SPOT); }   // before a spot placed or added by hand does
  /* The last move off game g (its spot and two curves; what else a move sets is put back as it was before), and on
     again. `off` is what was taken. */
  function takeMoveOff(g) {
    var off = { e2: g.edges.pop(), e1: g.edges.pop(), spot: g.spots.pop(), player: g.player, phase: g.phase, thin: null, endTidied: g.endTidied };
    g.spots[off.e1.a].deg -= 1; g.spots[off.e2.b].deg -= 1;
    g.moves -= 1; g.player = off.e1.player; g.phase = 'play';
    if (g.thin) { off.thin = g.thin; g.thin = g.thin.filter(function (k) { return k < g.edges.length; }); }   // (the untidied thin curves: this move's are gone)
    delete g.endTidied;
    return off;
  }
  function putMoveOn(g, off) {
    g.spots.push(off.spot); g.edges.push(off.e1, off.e2);
    g.spots[off.e1.a].deg += 1; g.spots[off.e2.b].deg += 1;
    g.moves += 1; g.player = off.player; g.phase = off.phase;
    if (off.thin) g.thin = off.thin;
    if (off.endTidied) g.endTidied = off.endTidied;
  }
  /* Game g as it was before its last move, or (spot) before its last spot was added by hand: a copy that shares
     what it does not change — for reading, as the log's description of a move does. */
  function gameBefore(g, spot) {
    var c = Object.assign({}, g);
    c.spots = g.spots.slice(0, -1);
    if (spot) { c.added = (g.added || 0) - 1; return c; }
    var e2 = g.edges[g.edges.length - 1], e1 = g.edges[g.edges.length - 2];
    c.edges = g.edges.slice(0, -2);
    c.spots[e1.a] = Object.assign({}, c.spots[e1.a]); c.spots[e1.a].deg -= 1;
    c.spots[e2.b] = Object.assign({}, c.spots[e2.b]); c.spots[e2.b].deg -= 1;
    c.moves = g.moves - 1; c.player = e1.player; c.phase = 'play';
    return c;
  }
  /* The steps of game g read off its picture: after the seeds, a spot is a move's new spot or one added by hand. */
  function stepsOf(g) {
    var out = [], mine = {}, e = g.edges, i;
    if (g.phase === 'place') { for (i = 0; i < g.spots.length; i++) out.push(SPOT); return out; }
    for (i = 0; i + 1 < e.length; i += 2) if (e[i].b === e[i + 1].a) mine[e[i].b] = true;
    for (i = g.spots.length - g.moves - (g.added || 0); i < g.spots.length; i++) out.push(mine[i] ? MOVE : SPOT);
    return out;
  }
  function textKey(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) | 0; return s.length + ':' + h; }
  function gameKey() { return textKey(JSON.stringify(game)); }   // the picture, to tell whether anything changed it (the way forward, >)

  function layoutCircle(n, W, H) {
    if (n === 1) return [[W / 2, H / 2]];
    var R = 0.36 * Math.min(W, H);
    var pts = [];
    for (var i = 0; i < n; i++) {
      var a = -Math.PI / 2 + 2 * Math.PI * i / n;
      pts.push([W / 2 + R * Math.cos(a), H / 2 + R * Math.sin(a)]);
    }
    return pts;
  }
  /* v88 (Peter, 9/28; the default layout): the circle stretched to the
     window's shape — semi-axes in the ratio W : H (the circle's radius
     fraction of each side). Spots EQUALLY SPACED ALONG THE CURVE (by arc
     length, not by angle, which would bunch them at the ends of a long
     ellipse), the first at the top as on the circle. The arc length is
     summed over a fine polygon of the ellipse. */
  function layoutEllipse(n, W, H) {
    if (n === 1) return [[W / 2, H / 2]];
    var a = 0.36 * W, b = 0.36 * H, K = 64 * n, P = [], len = [0], i;
    for (i = 0; i <= K; i++) { var t = -Math.PI / 2 + 2 * Math.PI * i / K; P.push([W / 2 + a * Math.cos(t), H / 2 + b * Math.sin(t)]); if (i) len.push(len[i - 1] + G.dist(P[i - 1], P[i])); }
    var total = len[K], pts = [], k = 0;
    for (i = 0; i < n; i++) {
      var s = total * i / n;
      while (len[k + 1] < s) k++;
      var f = (s - len[k]) / (len[k + 1] - len[k]);
      pts.push([P[k][0] + f * (P[k + 1][0] - P[k][0]), P[k][1] + f * (P[k + 1][1] - P[k][1])]);
    }
    return pts;
  }
  /* v62 (Peter, 9/26): equally spaced along the middle of the window's longer
     side — n spots cut it into n + 1 equal parts. */
  function layoutLine(n, W, H) {
    var horizontal = W >= H, L = horizontal ? W : H, gap = L / (n + 1), pts = [];
    for (var i = 1; i <= n; i++) pts.push(horizontal ? [i * gap, H / 2] : [W / 2, i * gap]);
    return pts;
  }
  /* (v224, Peter 11/1: "when setting too many initial seeds it says that many points can't be rendered in the
     window. That's no longer appropriate with thin lines and spots. Let's remove it.") The layouts no longer refuse:
     spots closer than MIN_SEP are allowed (moves are drawn thin). Random still keeps MIN_SEP apart where it can —
     the same draws as before, so a seeded layout that fitted is unchanged — and where no try fits, it takes the try
     farthest from the spots already placed. A grid of MIN_SEP cells finds the spots within MIN_SEP of a try. */
  function layoutRandom(n, W, H) {
    var margin = Math.min(3 * SNAP, W / 4, H / 4), pts = [], cells = {};
    function key(x, y) { return Math.floor(x / MIN_SEP) + ',' + Math.floor(y / MIN_SEP); }
    function nearest(p) {                         // the distance to the nearest spot placed, as far as MIN_SEP (at most MIN_SEP)
      var d = MIN_SEP, cx = Math.floor(p[0] / MIN_SEP), cy = Math.floor(p[1] / MIN_SEP);
      for (var gx = cx - 1; gx <= cx + 1; gx++) for (var gy = cy - 1; gy <= cy + 1; gy++) {
        (cells[gx + ',' + gy] || []).forEach(function (q) { d = Math.min(d, G.dist(p, q)); });
      }
      return d;
    }
    for (var i = 0; i < n; i++) {
      var best = null, bestD = -1;
      for (var tries = 0; tries < 2000; tries++) {
        var p = [margin + rng() * (W - 2 * margin), margin + rng() * (H - 2 * margin)], d = nearest(p);
        if (d > bestD) { best = p; bestD = d; }
        if (d >= MIN_SEP) break;
      }
      pts.push(best);
      var k = key(best[0], best[1]);
      (cells[k] = cells[k] || []).push(best);
    }
    return pts;
  }

  /* layout: the Game menu's unless given (key 0 asks for 'manual' without changing the menu).
     preview (v102): the new game only shows the menu's layout — a computer to move first waits for N.
     afresh (v193): lay the spots out anew even with the Random or Place-by-hand layout — by default N and
     Game → New game keep the present game's initial seeds with those layouts (Peter 10/20: "use the existing
     point distribution and not create or wait for a new one"); the keys 1–9 and 0, and a change in the menu,
     lay out anew. The seeds kept are the spots the game started with and those added by hand (originalSpots),
     where they first stood (firstPlaces), scaled to the drawing area if its size changed; the Spots field is set to their number. */
  /* (v294, Peter 11/17: "if I open the software in a large window the spots look larger than if I open it in a small
     window. They should look the same.") Spot size, index size and curve thickness are the sliders' own, in screen
     pixels, whatever the drawing area — v185–v293 set spots and indices from the area of a new game (C/139 and C/73,
     C the mean of width and height), and that is gone. */
  var seedsLoaded = false;   // the present game's seeds came from a file (useLoaded) or are kept from one: N keeps them (v196)
  /* Where the spots idx first stood (firstAt), scaled to a W x H area (Peter 11/1: "With Random Points, when I press N
     for a new game, it regenerates the point set. It should use the old point set." — N took the seeds where they
     stood at the END of the game, and R tidying had moved them by hundreds of pixels). A spot without a record is
     where it is now. Each place is scaled by its own area's size. */
  function firstPlaces(idx, W, H) {
    var out = {};
    idx.forEach(function (i) {
      var f = firstAt[i] || [game.spots[i].x, game.spots[i].y, game.W0, game.H0];
      out[i] = W === f[2] && H === f[3] ? [f[0], f[1]] : [f[0] * W / f[2], f[1] * H / f[3]];   // (v240: exact in the same area — x · W / W0 moved seeds by 1e-14 px, and the drawing grew that to 23 px by the end of a 5-seed game)
    });
    return out;
  }
  /* (v301, Peter 11/19: an empty strip along the left side of a 1000-seed game that no R would fill) the box of the
     seeds where they first stood (the game's own spots and those added by hand), for R's kept shape (redraw.js
     keepShape): the picture keeps the shape of the game's starting layout, not the shape it had when R started.
     null when they have no extent in one direction (one seed, a Line layout): then the drawing area's shape. */
  function startShape() {
    var f = firstPlaces(Object.keys(originalSpots()).map(Number), game.W0, game.H0), x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    Object.keys(f).forEach(function (i) { var p = f[i]; x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); });
    return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : null;
  }
  function setFirst() { firstAt = {}; game.spots.forEach(function (s, i) { firstAt[i] = [s.x, s.y, game.W0, game.H0]; }); }
  function newGame(layout, preview, afresh) {
    if (net && net.role >= 2 && !netAllow) { say('Only the host starts games while connected (Net → Leave to play alone).', true, null, true); return; }   // (v79)
    var nb = net && !netAllow ? netBlock(true) : null;
    if (nb) { say(nb, true, null, true); return; }
    if (review) stopReview();                     // (v309)
    if (typeof layout !== 'string') layout = document.getElementById('opt-layout').value;
    var n = Math.floor(Number(document.getElementById('opt-spots').value));
    var W = stage.clientWidth, H = stage.clientHeight, pts = [], kept = null;
    var seed = reseed();                           // (v201: a seeded run starts afresh with every new game)
    /* (with a seed the layout is repeatable anyway, and laying out again draws the same numbers from the generator, so
       the moves repeat too — but not a LOADED game's seeds, v240: Peter 11/2, N after a loaded seeded game laid out new
       seeds by the Layout menu, an ellipse, and played the same game on them; the file's seeds are kept, as without a seed) */
    if (seed !== null && !seedsLoaded) afresh = true;
    /* (v196, Peter 10/21: after Load game, N went back to 5 spots in an ellipse) a loaded game's seeds are kept by
       N too, whatever the Layout menu says, until a layout is asked for (a digit key, 0, or a change of Spots or Layout) */
    if (!preview && !afresh && (layout === 'random' || layout === 'manual' || seedsLoaded) && game.phase !== 'place' && game.spots.length) {
      var orig = Object.keys(originalSpots()).map(Number).sort(function (a, b) { return a - b; }), first = firstPlaces(orig, W, H);
      kept = orig.map(function (i) { return first[i]; });
      /* (v198) a Spots field that asks for another number than the seeds kept asks for a new layout — with a game under way
         the field's change previews nothing, so this was the only way left to a new random layout of another size */
      if (kept.length && (!(n >= 1) || n === kept.length)) { pts = kept; n = kept.length; document.getElementById('opt-spots').value = n; } else kept = null;
    }
    if (kept) layout = layout + ' kept';
    else if (layout !== 'manual') {
      seedsLoaded = false;
      if (!(n >= 1)) { say('The number of spots must be at least 1.', true, null, true); return; }
      pts = layout === 'ellipse' ? layoutEllipse(n, W, H) : layout === 'circle' ? layoutCircle(n, W, H) : layout === 'line' ? layoutLine(n, W, H) : layoutRandom(n, W, H);
    }
    /* (v238, Peter 11/2: a loaded game played differently every time, and differently from N's) the generator starts
       afresh AFTER the seeds are laid out, as Load game starts it (useLoaded): the moves of a seeded game then depend
       only on its seeds, so a file saved at the start replays N's game exactly. (Before, the layout's draws came first
       and the moves went on from there — seeded runs of v201–v237 do not repeat move for move in v238.) */
    if (seed !== null) reseed();
    game = {
      W0: W, H0: H, edges: [], player: 1, moves: 0, added: 0,
      phase: layout === 'manual' ? 'place' : 'play', rules: document.getElementById('opt-rules').value,   // ('manual kept' plays at once)
      spots: pts.map(function (p) { return { x: p[0], y: p[1], deg: 0 }; })
    };
    setFirst();
    history = []; historyWhy = {}; stroke = null; band = null; armed = null; pendingRoom = null; roomSnapshot = false; aiCancel(); aiHeld = !!preview; aiHalt = false; titleKey = null; browsing = false; redoList = [];
    if (replay) { replay = null; setReplayLabel(); }
    log(layout === 'manual' ? 'New game: spots to be placed by hand, ' + rulesName(game.rules) + '.'
                            : 'New game: ' + n + (n === 1 ? ' spot (' : ' spots (') + (kept ? 'the same seeds as before' : layout) + '), ' + rulesName(game.rules) + (seed === null ? '' : ', random seed ' + seed) + '.');
    resizeCanvas();
    netGameStarted();
    sayTurn();
    maybeAI();
  }

  function startPlay() {
    if (game.phase !== 'place') return;
    if (game.spots.length < 1) { say('Place at least one spot first.', true); return; }
    history = []; historyWhy = {}; setFirst();
    game.phase = 'play'; aiHeld = false; browsing = false; redoList = [];
    log('Play starts with ' + game.spots.length + ' spots placed by hand.');
    netGameStarted();
    sayTurn(); draw();
    maybeAI();
  }

  /* U. Connected (v79): either side may undo, and an undone MOVE is undone
     on the other computer too (a step that only changed the picture — room
     made, A, R, a spot moved by hand — is local, like the picture itself).
     `remote`: the other computer undid its last move — take steps off until
     a move is gone (my own picture steps on top of it go with it).
     Against the computer (v93, Peter): undoing the computer's move goes on
     back to the human's turn before it — the human's own last move goes too
     (else the computer would at once play again); when the move to undo is
     the computer's FIRST move of the game there is nothing of the human's to
     go back to, and N is offered instead. Two computers: one step, as before. */
  function undo(remote) {
    if (!history.length) { say('Nothing to undo.', true); return; }
    if (net && !remote) { var nb = netBlock(true); if (nb) { say(nb, true); return; } }
    var vsComputer = !net && !remote && (isAI(1) !== isAI(2));
    if (vsComputer) {
      if (history[history.length - 1] === MOVE && game.moves === 1 && isAI(game.edges[game.edges.length - 1].player)) { say('The only move so far is the computer\'s: type N to restart the game.', true); return; }
    }
    var was = game.moves, redo = [];
    do redo.push(undoStep()); while (remote && history.length && game.moves === was);
    if (vsComputer && game.moves < was) while (history.length && game.phase === 'play' && isAI(game.player)) undoStep();
    stroke = null; band = null; armed = null; if (!remote) aiCancel();
    if (net && !remote && game.moves < was) { netRedo = redo; net.session.undone(was); }
    sayTurn(); draw();
    maybeAI();
  }
  /* < and > (v97, Peter): back and forward through the game one MOVE at a
     time, taken off the picture as it is (changes of the picture since the
     last move — R, room made, spots moved — are not undone). Unlike U, < takes back any move, the
     computer's too, and nothing is taken back with it; while browsing
     (`browsing`) the computer players wait, so a move can be made by hand in
     the computer's place — a move made anywhere ends the browsing, clears the
     way forward, and the game goes on from there. > at the end of the way
     forward is back at the present, and the computer plays again. The way
     forward (`redoList`) holds, for each step back, what its undo steps took
     off (redoSteps puts it back exactly) and the picture's key after it; it
     is dropped as soon as anything else changes the game. Not while connected. */
  var redoList = [], browsing = false;
  function stepBack() {
    if (net) { say('Not while connected: U undoes a move on both computers.', true); return; }
    if (!history.some(function (e) { return !isPicture(e); }) || game.phase === 'place') { say('Nothing to go back to.', true); return; }
    aiCancel(); stroke = null; band = null; armed = null;
    /* (v269, Peter 11/12: "< should just undo moves, no Rs at all" — the first < after a game put the picture before
       the last R back, the later ones did not) the pictures kept since the last move are SET ASIDE, not put back:
       the move comes off the picture as it is. > puts them where they were, so U after it still undoes that R. */
    var was = game.moves, taken = [], pics = [];
    while (isPicture(history[history.length - 1])) { var k = history.length - 1; pics.unshift({ entry: history.pop(), why: historyWhy[k] }); delete historyWhy[k]; }
    do taken.push(undoStep()); while (history.length && game.moves === was);
    redoList.push({ taken: taken, pics: pics, base: history.length, after: gameKey() });
    browsing = true;
    sayTurn(); draw();
    maybeAI();
  }
  function stepForward() {
    if (!redoList.length && reviewRest && reviewRest.key === gameKey()) {   // (v309) the next step of a review stopped part way
      var rr = reviewRest.r; rr.k++;
      if (rr.k >= rr.st.length) { reviewRest = null; game = rr.src; history = rr.history; historyWhy = rr.why; browsing = rr.browsing; redoList = rr.redo; titleKey = null; log('Redo: the review\'s last step — the game as it was.'); }
      else { game = JSON.parse(JSON.stringify(reviewGame(rr.k, rr))); history = rr.st.slice(0, rr.k); titleKey = null; reviewRest.key = gameKey(); log('Redo: step ' + rr.k + ' of the review.'); }
      sayTurn(); draw(); maybeAI();
      return;
    }
    reviewRest = null;
    var r = redoList[redoList.length - 1];
    if (r && (history.length !== r.base || gameKey() !== r.after)) { redoList = []; r = null; }   // something else changed the game since
    if (!r) { say('Nothing to go forward to.', true); return; }
    aiCancel(); stroke = null; band = null; armed = null;
    redoList.pop();
    redoSteps(r.taken); pendingRoom = null; roomSnapshot = false;
    r.pics.forEach(function (p) { if (p.why) historyWhy[history.length] = p.why; history.push(p.entry); });
    log('Redo move ' + game.moves + '.');
    browsing = redoList.length > 0;
    sayTurn(); draw();
    maybeAI();
  }
  /* One step back; what it took off is returned, for redoSteps. */
  function undoStep() {
    var was = game.moves, n = game.spots.length, placing = game.phase === 'place', k = history.length - 1, e = history.pop();
    var t = { entry: e, why: historyWhy[k] };
    delete historyWhy[k];
    if (e === MOVE) t.off = takeMoveOff(game);
    else if (e === SPOT) { t.spot = game.spots.pop(); t.first = firstAt[n - 1]; delete firstAt[n - 1]; if (!placing) game.added = (game.added || 0) - 1; }
    else { t.game = game; game = JSON.parse(e); }   // (the picture left is kept as it is — nothing changes an object that is no longer the game)
    pendingRoom = null; roomSnapshot = false;
    log(game.moves < was ? 'Undo move ' + was + '.' : placing ? 'Undo (spot placement).' : t.why ? 'Undo (' + t.why + ').' :
        game.spots.length < n ? 'Undo (spot ' + n + ' added by hand).' : 'Undo (spot moved by hand).');
    return t;
  }
  /* The steps `taken` (by undoStep, in the order taken) put back, last taken first: the game is as before them. */
  function redoSteps(taken) {
    for (var i = taken.length - 1; i >= 0; i--) {
      var t = taken[i];
      if (t.why) historyWhy[history.length] = t.why;
      history.push(t.entry);
      if (t.entry === MOVE) putMoveOn(game, t.off);
      else if (t.entry === SPOT) { if (t.first) firstAt[game.spots.length] = t.first; game.spots.push(t.spot); if (game.phase !== 'place') game.added = (game.added || 0) + 1; }
      else game = t.game;
    }
  }

  /* ---------------- pointer input ---------------- */
  /* The nearest spot satisfying `ok(spot, index)` within `radius` (any distance
     if radius is omitted); -1 if none. Clicks need not be precise: the
     closest eligible spot is the one meant (Peter, 9/22). */
  function nearestSpot(p, ok, radius) {
    var best = -1, bd = radius === undefined ? Infinity : radius;
    for (var i = 0; i < game.spots.length; i++) {
      var sp = game.spots[i];
      if (ok && !ok(sp, i)) continue;
      var d = G.dist(p, [sp.x, sp.y]);
      if (d <= bd) { bd = d; best = i; }
    }
    return best;
  }
  function canStart(sp) { return sp.deg < 3; }

  function placeSpot(p) {
    if (p[0] < SPOT_R || p[1] < SPOT_R || p[0] > game.W0 - SPOT_R || p[1] > game.H0 - SPOT_R) return;
    if (game.spots.some(function (s) { return s.x === p[0] && s.y === p[1]; })) return;   // (v225: any distance from the others but none — thin moves, Peter 11/1)
    spotStep();
    game.spots.push({ x: p[0], y: p[1], deg: 0 });
    sayTurn(); draw();
  }

  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  /* (v284, Peter 11/16: "when pressing the alt key rotating the mouse wheel changes the magnification") Alt+wheel over
     the drawing: the magnifier's magnification, a notch (100 px or 3 lines of scrolling) a factor √2 — up to magnify
     more; with no glass shown, one is put where the pointer is. The slider (View → Magnification) follows. Releasing
     Alt after that does not take the focus to the browser's menu. */
  var altWheeled = false;
  /* (v285, Peter 11/16) …and the wheel alone with the pointer over the glass */
  canvas.addEventListener('wheel', function (e) {
    if (!e.deltaY) return;
    var q = toWorldRaw(e);
    if (!e.altKey && !(glass && G.dist(q, [glass.x, glass.y]) < glassR())) return;
    e.preventDefault(); if (e.altKey) altWheeled = true;
    if (!glass) setGlass({ x: q[0], y: q[1] });
    var notches = e.deltaMode === 1 ? e.deltaY / 3 : e.deltaMode === 2 ? e.deltaY : e.deltaY / 100;
    var inp = document.getElementById('opt-glassmag'), m0 = route.glassMag;
    /* (v286, Peter 11/16: "the location of the cursor (within the glass) stays fixed") the point of the picture under
       the pointer stays under it: the focus f moves so that f + (p − c) / m is the same point before and after */
    var inside = G.dist(q, [glass.x, glass.y]) < glassR(), f0 = glassFocus(), w = [f0[0] + (q[0] - glass.x) / m0, f0[1] + (q[1] - glass.y) / m0];
    inp.value = Math.max(Number(inp.min), Math.min(Number(inp.max), Number(inp.value) - notches * Math.log10(2) / 2));
    inp.dispatchEvent(new Event('input'));
    if (inside) { glass.fx = w[0] - (q[0] - glass.x) / route.glassMag; glass.fy = w[1] - (q[1] - glass.y) / route.glassMag; draw(); }
  }, { passive: false });
  document.addEventListener('keyup', function (e) { if (e.key === 'Alt' && altWheeled) { altWheeled = false; e.preventDefault(); } });

  canvas.addEventListener('pointerdown', function (e) {
    if (e.button === 0 && e.altKey) {             // (v223) Alt+click / Alt+drag: the magnifier — at any time, busy or not
      e.preventDefault();
      var q = toWorldRaw(e);
      if (glass && G.dist(q, [glass.x, glass.y]) < glassR()) glassDrag = { dx: glass.x - q[0], dy: glass.y - q[1], at: q, moved: false };
      else { glassDrag = { dx: 0, dy: 0, at: q, moved: true }; setGlass({ x: q[0], y: q[1] }); }
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    if (band || relaying || roomBusy || routeBusy) return;   // (roomBusy, routeBusy: room is made / a route found in a worker, v137, v139)
    if (review) stopReview();                     // (v309: the game is the step reached; the click acts on it)
    var nb = net && (e.button === 0 || e.button === 2) ? netBlock(e.ctrlKey && e.button === 0) : null;   // (v79: not my turn, or the other computer is at work; Ctrl+drag moves spots any time)
    if (nb) { say(nb, true); return; }
    if (ai || (game.phase === 'play' && isAI(game.player) && !browsing)) { say(replay ? 'A replay is running: Space pauses it, View → Stop the replay ends it and the players of the Player menus take over.' : playerName(game.player) + ' is played by the computer (' + aiKindName(game.player) + '); set it to Human in its menu to play yourself.', true); return; }
    var marking = e.button === 2 || (e.button === 0 && e.shiftKey);
    if (e.button !== 0 && !marking) return;
    closeMenus();
    var p = toWorld(e);
    if (marking) {                                // right-click (or Shift+click): mark a spot to be enclosed
      if (game.phase !== 'play') return;
      if (!armed) { say('First click the starting spot, then right-click the spots to enclose.', true); return; }
      toggleMark(nearestSpot(p));
      return;
    }
    if (game.phase === 'place') { placeSpot(p); return; }
    if (game.phase === 'over') { sayGameOver(); return; }
    if (e.ctrlKey) {                              // Ctrl+click: add a spot there; Ctrl+drag: move the nearest spot (v225: told apart by moving, as the magnifier's Alt+click — before, a spot was added only where it kept clear of everything, else the press moved the nearest spot)
      ctrlPress = { p: p, at: toWorldRaw(e) };
      canvas.setPointerCapture(e.pointerId);
      return;
    }
    if (armed) {                                  // second click of click-to-connect: the nearest possible destination
      climb = null;                               // (a click starts the ladder anew)
      var any = nearestSpot(p);
      if (any === armed.a && !armed.targets[any]) { disarm('Cancelled.'); return; }
      if (armed.blocked[any]) { explainBlocked(any); return; }   // the rules allow it, the room does not: say so
      var t = nearestSpot(p, function (sp, i) { return armed.targets[i]; });
      if (t >= 0) { armed.bside = t !== armed.a ? sideOfClick(t, p) : null; armed.bsideDir = armed.bside ? [p[0] - game.spots[t].x, p[1] - game.spots[t].y] : null; connectTo(t); } else disarm('Cancelled.');   // (v85: a click just outside the spot picks the side it is reached from)
      return;
    }
    marksUsed = null; pendingRoom = null; roomSnapshot = false; climb = null;
    var i = nearestSpot(p, canStart);
    if (i < 0) { say('No spot has a free connection.', true); return; }
    stroke = { from: i, pts: [p], side: null, targets: {}, planners: {}, dest: -1, loop: false, forgiving: true };   // (forgiving: a hand press may get the other side, v129)
    canvas.setPointerCapture(e.pointerId);
    if (route.click) {                            // light up the possible destinations at once
      stroke.obs = R.buildObstacles(game, SPOT_R);
      stroke.an = E.analyse(game.spots, game.edges);
      updateSide(stroke, p);
    }
    draw();
  });

  canvas.addEventListener('pointermove', function (e) {
    if (glassDrag) {                              // (v223) moving the magnifier; a press that moves by less than a pixel on the screen is still a click
      var q = toWorldRaw(e);
      if (!glassDrag.moved && G.dist(q, glassDrag.at) * view.s < 1) return;
      glassDrag.moved = true;
      var f1 = glassFocus(), nx = q[0] + glassDrag.dx, ny = q[1] + glassDrag.dy;
      glass.fx = f1[0] + nx - glass.x; glass.fy = f1[1] + ny - glass.y; glass.x = nx; glass.y = ny;   // (v286: the focus moves with the glass)
      drawSoon();
      return;
    }
    if (ctrlPress) {                              // (v225) a Ctrl+press that moves by a screen pixel becomes a Ctrl+drag of the nearest spot
      if (G.dist(toWorldRaw(e), ctrlPress.at) * view.s < 1) return;
      var cp = ctrlPress; ctrlPress = null;
      if (startSpotDrag(nearestSpot(cp.p), cp.p, null)) moveSpotDrag(toWorld(e));
      return;
    }
    if (slideDrag) { moveSpotDrag(toWorld(e)); return; }
    if (!stroke) return;
    var p = toWorld(e), last = stroke.pts[stroke.pts.length - 1], d = G.dist(p, last);
    if (d < 1) return;
    stroke.pts.push(p);
    if (route.click) {
      if (game.spots[stroke.from].deg === 2) updateSide(stroke, p);
      /* the spot a release here would go to (none while A itself is nearest),
         and whether a return to A would now be a loop stroke (the drag has
         passed nearer another lit spot than A — the same test as pointerup) */
      var a = stroke.from, t = nearestSpot(p, function (sp, i) { return i === a || stroke.targets[i]; });
      stroke.dest = t === a ? -1 : t;
      if (t !== a && t >= 0 && game.spots[a].deg <= 1) stroke.loop = true;
    }
    draw();
  });

  /* Release. With click-to-connect on, what matters is where the pointer is
     released, not how far it travelled (Peter, 9/22: no arbitrary numbers):
     nearer to the starting spot than to any lit destination → a click, and
     the spot stays armed for a second click; otherwise the destination is the
     nearest lit spot, however far from the pointer (as forgiving as the
     press). The drag itself is used as the curve when it is a usable stroke,
     otherwise the route is found. A drag that goes out past another spot and
     comes back to A is a loop stroke, not a click. */
  canvas.addEventListener('pointerup', function () {
    if (glassDrag) { var gd = glassDrag; glassDrag = null; if (!gd.moved) setGlass(null); else draw(); return; }   // (v223: an Alt+click inside the magnifier takes it away)
    if (ctrlPress) {                              // (v225) a Ctrl+click: a new spot there
      var cq = ctrlPress.p, fit = newSpotRoom(cq); ctrlPress = null;
      if (fit.ok && net) { say('No spots added by hand while connected: the other computer could not follow.', true); return; }   // (v79)
      if (fit.ok) addSpot(cq, fit); else if (fit.why) say(fit.why, true);
      return;
    }
    if (slideDrag) { endSpotDrag(); return; }
    if (!stroke) return;
    var st = stroke, end = st.pts[st.pts.length - 1], a = st.from, A = game.spots[a];
    if (!route.click) { finishStroke(); return; }
    stroke = null;
    var t = nearestSpot(end, function (sp, i) { return i === a || st.targets[i] || (st.blocked && st.blocked[i]); });
    var blockedB = st.blocked && st.blocked[t] ? t : -1;   // released nearest a spot there is no room to reach
    if (blockedB >= 0) t = a;                     // … then it is a click on A, and the refusal is explained
    if (t === a) {
      /* back at A: a loop stroke if it went round something (some point of it
         was nearer another lit spot than A — `st.loop`, kept by pointermove),
         else a click */
      if (st.loop && blockedB < 0) { stroke = st; finishStroke(a); return; }
      if (!arm(st)) { draw(); return; }
      if (blockedB >= 0) explainBlocked(blockedB); else sayArmed();
      draw();
      return;
    }
    var b = t;                                    // the nearest lit spot other than A
    if (!strokeRoute(st, b)) {                    // the drag was not usable as a curve: route instead
      var pb = [game.spots[b].x, game.spots[b].y], side = sideOfClick(b, end), path = st.planner.pathTo(pb, side);   // (v85: released just outside the spot: reached by that side)
      if (!path && side) path = st.planner.pathTo(pb);
      if (!path) { say('No route found.', true); draw(); return; }
      startRoute(a, b, G.resample([[A.x, A.y]].concat(path, [pb]), STEP), st.obs, { st: st });
    }
  });
  canvas.addEventListener('pointercancel', function () { stroke = null; glassDrag = null; ctrlPress = null; draw(); });
  /* (v223) Alt alone: Chrome on Windows puts the keyboard focus on its menu button when Alt is pressed and released by
     itself, and the next key goes there — not wanted when Alt was for the magnifier */
  ['keydown', 'keyup'].forEach(function (t) { document.addEventListener(t, function (e) { if (e.key === 'Alt') e.preventDefault(); }); });

  /* The SPACE BAR stops or cancels (v101, Peter; was Esc, which Chrome keeps
     for leaving full screen): A/R under way, an armed move, the computer's
     thinking. Its default is suppressed — it would press a menu button that
     still has the focus — except in the menus' fields. */
  document.addEventListener('keydown', function (e) {
    if (e.key !== ' ' || e.ctrlKey || e.altKey || e.metaKey) return;
    var tag = e.target.tagName;
    if (tag === 'SELECT' || tag === 'TEXTAREA' || (tag === 'INPUT' && /^(text|number)$/.test(e.target.type))) return;   // (v158: a checkbox clicked last is not flipped by Space)
    e.preventDefault();
    if (!keysOverlay.hidden) { keysOverlay.hidden = true; return; }   // (v142) Space closes the keyboard list, and does nothing else
    if (review) { reviewPause(); return; }        // (v309)
    if (aiHalt && !ai && !aiResume && !relaying && !band && !roomBusy && !routeBusy) { aiHalt = false; log('Continued (Space).'); maybeAI(); return; }   // a stopped game between two computers goes on
    if (bothAI() && game.phase === 'play' && !aiHalt) { aiHalt = true; log('Stopped (Space).'); }   // (v125) set first: finishRelaying below calls maybeAI
    if (relaying) { freezeRelaying(); return; }    // (thin branch, Peter 10/31: the picture as shown)
    if (stopRoom()) return;
    if (stopRoute()) return;
    if (armed) disarm('Cancelled.');
    if (ai && ai.hint) { aiCancel(); say('Hint cancelled.   ' + playerName(game.player) + ' to move.'); }   // (v324)
    else if (ai && (ai.timer || ai.thinking)) {
      aiCancel();
      if (aiHalt) maybeAI();                       // (says that the game is stopped)
      else say('Computer move cancelled — U, a move of yours, or N lets it move again; or set it to Human.', true);
    } else if (aiHalt && ai) say('Stopping after the move being drawn…   Space continues');
  });

  /* ---------------- click to connect ---------------- */

  /* Which side of the pressed spot the pointer is on, and the spots reachable
     from there. A spot with 0 or 1 curves is reachable all round; one with 2
     curves needs the pointer in a region it borders (the REGION containing the
     pointer decides — from the press itself, so that something lights up at
     once, and then wherever the drag goes), and the sector of the spot facing
     that region becomes the start. Planners are cached per side. */
  function updateSide(st, p) {
    var a = st.from, A = game.spots[a], pa = [A.x, A.y], key = 'all', start = pa;
    if (A.deg === 2) {
      var want = st.an.regionAt(p), ang = Math.atan2(p[1] - pa[1], p[0] - pa[0]);
      var tans = tangentsAt(a).map(function (t) { return Math.atan2(t[1], t[0]); }).sort(function (x, y) { return x - y; });
      var sectors = [];
      start = null;
      var bestOff = Infinity;
      for (var k = 0; k < tans.length; k++) {   // the sectors between consecutive tangents; the one pointed into is wanted
        var a0 = tans[k], a1 = tans[(k + 1) % tans.length] + (k + 1 < tans.length ? 0 : 2 * Math.PI);
        var mid = (a0 + a1) / 2, probe = [pa[0] + 12 * Math.cos(mid), pa[1] + 12 * Math.sin(mid)];
        sectors.push({ key: String(k), start: probe });
        if (st.an.regionAt(probe) !== want) continue;
        /* both sides of a spot on a bare path are the same region, so among the
           sectors that match, the one the pointer's direction lies in — or the
           nearest to it — is meant */
        var t = ang - a0; t -= 2 * Math.PI * Math.floor(t / (2 * Math.PI));
        var off = t <= a1 - a0 ? 0 : Math.min(t - (a1 - a0), 2 * Math.PI - t);
        if (off < bestOff) { bestOff = off; start = probe; key = String(k); }
      }
      if (!start) { st.key = null; st.side = null; st.planner = null; st.targets = {}; st.blocked = {}; return; }
      /* v129 (Peter): a side from which no spot can be reached at all (none even
         blocked for lack of room) gives way to the other side when that one leads
         somewhere — a press on a spot with two curves often points to the wrong
         side by a pixel's movement */
      var here = st.forgiving && sideSet(st, key, start);   // (only for a hand press: the computer, R's retry and room-making name their side exactly)
      if (here && !Object.keys(here.targets).length && !Object.keys(here.blocked).length) {
        for (var s = 0; s < sectors.length; s++) {
          if (sectors[s].key === key) continue;
          var other = sideSet(st, sectors[s].key, sectors[s].start);
          if (Object.keys(other.targets).length || Object.keys(other.blocked).length) { key = sectors[s].key; start = sectors[s].start; break; }
        }
      }
    }
    if (st.key === key) return;
    var set = sideSet(st, key, start);
    st.key = key; st.side = A.deg === 2 ? start : null;
    st.planner = set.planner; st.targets = set.targets; st.blocked = set.blocked;
  }
  /* The planner from one side of st.from (key: 'all', or a sector's index for a
     spot with two curves), the spots it reaches, and the BLOCKED ones: those the
     rules allow from this side (alive, on the region the move is made in) that
     cannot be reached for lack of room. Cached per side. */
  function sideSet(st, key, start) {
    st.sideSets = st.sideSets || {};
    if (st.sideSets[key]) return st.sideSets[key];
    var a = st.from, A = game.spots[a], pa = [A.x, A.y];
    if (!st.planners[key]) {
      var ctx = { aIdx: a, bIdx: -1, A: pa, B: pa, rho: route.D * Math.SQRT2, spotR: SPOT_R };
      st.planners[key] = Rt.planner(st.obs, ctx, route.d0, game.W0, game.H0, start, SPOT_R);
    }
    var planner = st.planners[key], targets = {}, blocked = {};
    game.spots.forEach(function (sp, i) {
      if (i === a ? sp.deg <= 1 : sp.deg < 3 && planner.reachable([sp.x, sp.y])) targets[i] = true;   // a spot with two free connections can loop to itself
    });
    var reg = A.deg === 2 ? st.an.regionAt(start) : st.an.regions.filter(function (r) { return r.spots.indexOf(a) >= 0; })[0];
    if (reg) reg.spots.forEach(function (i) { if (i !== a && game.spots[i].deg < 3 && !targets[i]) blocked[i] = true; });
    return (st.sideSets[key] = { planner: planner, targets: targets, blocked: blocked });
  }

  /* Use the drag as the curve from a to b if it can be: trimmed at both ends,
     self-loops cut, crossing nothing. Returns false if it cannot. */
  function strokeRoute(st, b) {
    var A = game.spots[st.from], B = game.spots[b], pa = [A.x, A.y], pb = [B.x, B.y];
    var lo = 0, hi = st.pts.length - 1;          // (v165: the stroke cut where it leaves the end spots' discs — was 0.6·SNAP, a fixed 9.6 px)
    while (lo <= hi && G.dist(st.pts[lo], pa) < SPOT_R) lo++;
    while (hi >= lo && G.dist(st.pts[hi], pb) < SPOT_R) hi--;
    var mid = cutSelfLoops(st.pts.slice(lo, hi + 1));
    var P = G.resample([pa].concat(mid, [pb]), STEP);
    if (P.length < 3 || R.polylineCrossesObstacle(st.obs, P) || R.polylineCrossesItself(P)) return false;
    if (route.heroic) { heroicMove(st.from, b, [pa].concat(mid, [pb])); return true; }   // as drawn (a drag that crosses something is routed as before)
    startRoute(st.from, b, P, st.obs, { st: st });
    return true;
  }

  /* Room → Heroic (Peter, 9/26, v67): a hand-drawn curve is kept as drawn —
     no band, no smoothing: the stroke's own points (trimmed inside the two
     end spots, self-loops cut, pinned to the spot centres) joined by straight
     pieces. It must cross nothing and touch nothing (certified at 1 px, the
     rule strokes have always had — the minimum clearance does not apply;
     certify refines to legs no longer than its bound, so the bound cannot be 0). `P`: the polyline from
     a's centre to b's. Returns false after a message if it cannot be used. */
  function heroicMove(a, b, P) {
    var pts = [P[0]];
    for (var i = 1; i < P.length; i++) if (G.dist(P[i], pts[pts.length - 1]) >= 1 || i === P.length - 1) pts.push(P[i]);
    if (G.dist(pts[pts.length - 1], pts[pts.length - 2]) < 1 && pts.length > 2) pts.splice(pts.length - 2, 1);
    if (pts.length < 3) { say('Too short.', true); draw(); return false; }
    var obs = R.buildObstacles(game, SPOT_R), A = game.spots[a], B = game.spots[b];
    if (R.polylineCrossesObstacle(obs, pts)) { say('The curve crosses something.', true); draw(); return false; }
    if (R.polylineCrossesItself(pts)) { say('The curve crosses itself.', true); draw(); return false; }
    var pieces = E.polylinePieces(pts), h = pieces.map(function (pc) { return G.dist(pc[0], pc[3]); });
    var ctx = { aIdx: a, bIdx: b, A: [A.x, A.y], B: [B.x, B.y], rho: route.D * Math.SQRT2, spotR: SPOT_R };
    var cert = R.certify(obs, ctx, pieces, 1);
    if (!cert.ok) {
      say('The curve touches something. Draw it again.', true, 'Heroic curve refused: it touches something (clearance ' + cert.clearance.toFixed(1) + ' px).');
      draw(); return false;
    }
    armed = null; pendingRoom = null; lastTry = null;
    commitMove(a, b, { pieces: pieces, h: h }, 'heroic, as drawn: ' + pieces.length + ' straight pieces, clearance ' + cert.clearance.toFixed(1) + ' px');
    return true;
  }

  /* Arm spot st.from for a second click (click-to-connect), from the side
     updateSide chose; false after a message if that is not possible. */
  function arm(st) {
    var a = st.from, A = game.spots[a];
    if (A.deg === 2 && !st.side) { say('Spot ' + (a + 1) + ' has two curves: drag a little way from it into the region you want to use.', true); return false; }
    var n = Object.keys(st.targets).length;
    if (!n && !Object.keys(st.blocked || {}).length) { say('No spot can be reached from there.', true); return false; }
    armed = { a: a, spot: [A.x, A.y], start: st.side || [A.x, A.y], obs: st.obs, planner: st.planner, targets: st.targets,
              blocked: st.blocked || {}, an: st.an, marks: {}, arcMarks: {}, markedSpots: {} };
    /* the region the move is made in, and A's own boundary of it */
    armed.region = A.deg === 2 ? st.an.regionAt(st.side) : st.an.regions.filter(function (r) { return r.spots.indexOf(a) >= 0; })[0];
    armed.boundary = -1;
    armed.region.boundaries.forEach(function (bd, k) { if (bd.spots.indexOf(a) >= 0) armed.boundary = k; });
    return true;
  }

  function disarm(msg) { armed = null; pendingRoom = null; roomSnapshot = false; say(msg, true); draw(); }

  /* A destination the rules allow but the room does not (Peter, 9/23): say
     how much room the best way there has, against the minimum clearance, and
     offer M to make room (and climb the Room menu's ladder: roomWanted). Stays armed. */
  function explainBlocked(b) {
    var B = game.spots[b], rm = armed.planner ? armed.planner.room([B.x, B.y]) : null;
    pendingRoom = { a: armed.a, b: b, room: rm };
    var why = rm ? 'the widest way there is too narrow' : 'there is no way through from this side';
    var detail = rm ? 'the widest way there keeps only ' + Math.max(0, Math.round(rm.clearance)) + ' px clear of the curves, and the minimum clearance is ' + route.d0 + ' px' : why;
    refusal('No room to reach spot ' + (b + 1) + ': ' + why + '.' + roomOffer() + '   —   or click another spot',
            'No room to reach spot ' + (b + 1) + ': ' + detail + '.');
    draw();
    roomWanted();
  }

  /* A marked move for which no way round the marks was found at the minimum
     clearance (v37, Peter 9/24: 13 round the loop 5-12 but not 4-8, threading
     between the strands of two interleaved loops): is it the room or the
     topology? The same search at lower clearances (room.js lowerClearance:
     halving from d0/2) tells: found → no room, offer M as for a blocked
     destination (and climb the Room menu's ladder: roomWanted);
     not found even so → the marks cannot be enclosed from this side. */
  function explainMarkedNoRoom(b, hushed, then) {   // (v139: the search in the worker; then(room-making started) when done — hushed: the computer's)
    var ar = armed, g0 = game;
    if (routeAsync(ar, b, hushed, function (low) {
      if (armed !== ar || game !== g0) { if (then) then(false); return; }
      if (hushed) hush++;
      try { markedNoRoom(ar, b, low); } finally { if (hushed) hush--; }
      if (then) then(roomBusy);
    }, 'lower')) return;
    if (hushed) hush++;
    try { markedNoRoom(ar, b, lowerHere(ar, b)); } finally { if (hushed) hush--; }
    if (then) then(roomBusy);
  }
  function markedNoRoom(ar, b, low) {
    var a = ar.a;
    if (route.thin) {                              // (thin branch: drawn thin at once — or why not, said; the grid's verdict below would be about room, which thin moves do not need)
      thinDraw(ar, b, function (tw) {
        pendingRoom = null;
        say('The move could not be drawn even with spots as points and curves thin: ' + tw + '.', true);
        draw();
      });
      return;
    }
    if (!low) {
      pendingRoom = null;
      say('No route encloses the marked spots from this side, even without room: they cannot be separated from the others that way.', true);
      draw(); return;
    }
    pendingRoom = { a: a, b: b, room: { clearance: low.t.rmin }, marked: true,
                    ghost: { path: low.t.pts, w: low.t.rmin, stubs: false, fits: false } };   // (the first ghost for moving curves: no need to search again)
    say('No room to go round the marked spots: the best way round them is too narrow.' + roomOffer() + '   —   or Space', true,
        'No room to go round the marked spots: the best way round them keeps only ' + Math.max(0, Math.round(low.t.rmin)) +
        ' px clear of the curves, and the minimum clearance is ' + route.d0 + ' px.');
    draw();
    roomWanted();
  }

  /* ---------------- rearranging (R) the whole drawing ----------------
     One machine for both (redraw.js, v45/v46): every curve a polyline, spots
     and points moving together to the minimum of one energy — the band's
     (length + λ · crowding) for all curves at once, plus smoothness and equal
     angles at spots (v51) — nothing can cross on the way. Room → Rearrange the
     drawing (R, v60; was "Redraw from scratch") moves the spots too; with Room → Keep seeds in place (key A,
     v218/v219 — before, a separate step A) it keeps the original and hand-added ones (a spot made by a move
     moves with its curve).
     Animated, as many steps a frame as fit in RELAY_FRAME_MS, the polylines
     drawn as they go, until converged (a second press changes nothing). Then every curve
     becomes a smooth spline (no corners) and is certified, and the position
     must be unchanged; otherwise nothing changes. Its own undo step. Logged.
     Space stops it and keeps the picture as shown (freezeRelaying).
     (v152: the Room menu's "after each move" options are gone — R and Z run
     by hand or as rungs of the ladder, climbOn and aiClimb.)
     Room → Draw the picture afresh (Z, v114; Peter 9/30: "a fundamentally new option … with A and R
     we have driven the polishing roughly as far as it can go"): the picture is laid out ANEW from
     the position alone (layout.js: the combinatorial map made a triangulation and drawn on a grid,
     no reference to the present picture), then R as it is from that start (v270).
     With `fresh` = { a, mv, player, text, onFail }, the position drawn is the
     one AFTER the move mv (ai.js form) — the computer's Z rung (aiClimb): the move is then made in
     the new picture without the router, and aiCommitted checks it as any other.
     With workers (v118) Z draws the position once for each of the w regions with the least nesting as the outer one,
     w the number of workers, side by side (freshParallel), and keeps the drawing with the most room; without them (a page opened as a
     file) only with the present outside, on the page's own thread as A and R. */
  /* Room → Turn the picture inside out (I; v271, Peter 11/13 — "a separate option, independent of Z"): the region
     with the least nesting becomes the outside (flip.js), and R rearranges from there, in R's worker with its
     helpers. One undo step. Needs workers. */
  function turnInsideOut() {
    if (review) stopReview();                     // (v309)
    if (relaying || band || game.phase === 'place' || !game.edges.length) return;
    ensurePool();
    if (noWorkers) { say('Turning the picture inside out needs workers (the page is open as a file).', true, null, true); return; }
    armed = null; pendingRoom = null; roomSnapshot = false; stroke = null;
    var o = { d0: route.d0, D: route.D, lambda: route.lambda, spotR: SPOT_R, rho: route.D * Math.SQRT2,
              keepShape: !route.rFill, fill: route.rFill, halfStumps: route.smallDead, shape: startShape() };
    startRedrawWorker(o, false, null, true);
  }
  function relayDrawing(kind, fresh) {
    if (review) stopReview();                     // (v309: R, Z, I act on the step reached)
    if (relaying || band || game.phase === 'place' || !game.spots.length || (kind === 'redraw' && route.keepSeeds && !game.edges.length)) return;
    /* R or Z while a move waits for room (v50, Peter 9/24: offer R when the move cannot be made otherwise):
       redraw, then try that move again — from the same region, the marks kept */
    var retry = !fresh && pendingRoom && armed ?   // (A too since v136, Peter)
                { a: armed.a, b: pendingRoom.b, ar: armed, region: D.region(armed.an, armed.region) } : null;
    armed = null; pendingRoom = null; roomSnapshot = false; stroke = null;
    var o = { d0: route.d0, D: route.D, lambda: route.lambda, spotR: SPOT_R, rho: route.D * Math.SQRT2,
              keepShape: kind === 'redraw' && !route.keepSeeds && !route.rFill, fill: kind === 'redraw' && !route.keepSeeds && route.rFill, halfStumps: route.smallDead,
              shape: startShape() }, from = game;   // (halfStumps: for the drawing workers, v212)   // (v211: keepShape, redraw.js)
    if (kind === 'fresh') {
      /* (v270, Peter 11/13: "I thought that Z simply applied R to the FPP configuration. Have we ever tried that?")
         Z is the layout followed by R AS IT IS — by patches, with the picture's shape kept or the area filled as the
         Room menu says for R. Until v269 the layout was followed by a descent of its own (points moved only
         across their curves, none was ever taken out, and it ended at the first drawing that passed), which left the
         layout's long detours standing: his 20-seed game, 27,400 px of curve where R makes 4,600, in twice the time. */
      o.keepShape = !route.rFill; o.fill = route.rFill;
      ensurePool();                               // (finds out whether workers can be had at all)
      if (!noWorkers) {
        relaying = { kind: kind, st: null, start: JSON.stringify(game), t0: Date.now(),
                     before: leastClearanceOf(game, o), retry: retry, fresh: fresh || null };   // (v253: remembered after tidying's measurement)
        freshParallel(relaying, o);
        say(relayWord() + '…   Space stops');
        draw();
        return;
      }
      from = Ly.freshGame(game, fresh ? fresh.mv : null, fresh ? fresh.player : game.player, -1, route.D);   // (the present outside stays outside; FPP whatever the Room menu's Z method — growing runs only on the workers)
      if (!from) return;
    }
    /* (v218, Peter 11/1: the Room menu's A column replaced by "Keep seeds in place") R with that option on is A:
       the initial seeds and those added by hand stay, curves move and the spots made by moves ride along */
    var keep = kind === 'redraw' && route.keepSeeds;
    if (kind === 'redraw') {   // (v275) worth knowing when it happens: R puts such points back inside (redraw.js st.outPoints)
      var outside = 0;
      game.edges.forEach(function (e) { e.pieces.forEach(function (b) { var q = b[3]; if (q[0] < 0 || q[1] < 0 || q[0] > game.W0 || q[1] > game.H0) outside++; }); });
      if (outside) log('R: ' + outside + ' curve point' + (outside === 1 ? '' : 's') + ' outside the window — put back inside first.');
    }
    if (kind === 'redraw') { ensurePool(); if (!noWorkers && startRedrawWorker(o, keep, retry)) return; }   // (v226: R in a worker; on the page's thread only without workers)
    relaying = { kind: kind, keep: keep, st: Rd.createRedraw(from, o, keep), start: JSON.stringify(game), t0: Date.now(),
                 before: Rd.leastClearance(game, o), retry: retry, fresh: fresh || null };
    say(relayWord() + '…   Space stops');
    draw();                                       // the gray background at once, also when not animated
    if (route.animate) requestAnimationFrame(relayFrame); else setTimeout(function () { finishRelaying(true); }, 30);
  }
  /* Z's bar for stopping early (v121: a layout with at least the room of the picture before), in words
     (v181, Peter 10/19: "the first with at least 0 px is taken" said nothing — the picture before is
     measured at its single tightest place, often 0–1 px or less in a crowded picture, and a layout with
     no room is refused anyway): with no room before, the bar is drawing the position at all. */
  /* (v194, Peter's 100-seed game of 10/20: a 38-minute Z at move 116 — the picture before had 3 px against a minimum
     clearance of 6; the best full-size layout had 2.6 px and the bar of 3 was never met, so all 51 layouts were run)
     The bar is the room before only when that is at least the minimum clearance; a picture already below it is
     broken, and the first layout that draws the position at all is taken (zBarOf). */
  function zBarOf(before) { return before >= route.d0 ? before : 0; }
  function zBar(before) {
    var bar = zBarOf(before);
    if (!(bar > 0) || !isFinite(bar)) return 'that draws the position';
    return 'with at least the room before (' + (bar < 1 ? bar.toFixed(1) : Math.round(bar)) + ' px)';
  }
  /* Z on the workers (v118): one job per region of the position (after the move), that region
     outside; each worker takes the next region when it is done. When all are done, or Space stops
     it, the drawing with the largest least clearance is taken.
     ON SCREEN (v119, Peter: after the first job was done the page looked stuck): one running job's
     polylines as they go — first the present outside's; when the job on screen is done, the running
     job that looks most promising NOW, by the least gap between its polylines (each job reports it
     as it goes: the least distance of a point to anything it could hit) — a comparison, no rule of
     its own; the final smooth drawings are not shown until the best is chosen.
     STRAGGLERS (v120, Peter): once half the layouts are done, a layout still running when it has
     taken twice as long as the median finished one did (drawn or failed, v185; the median since v194 — the
     slowest let one layout run 10 minutes alone) is given up (its worker is replaced) — a comparison with
     the others, no time limit of its own. (On his 30-spot game of 9/30, 14 of 50
     layouts ran on for 25 minutes; the cause, a spot pressed onto a curve, is fixed in redraw.js,
     but a layout can still be far slower than the rest.) */
  var drawPool = [];     // the workers that draw afresh (sprouts-draw-worker.js), started on demand, as many as the Workers menu says
  function freshParallel(rl, o) {
    var f = rl.fresh, mv = f ? f.mv : null, player = f ? f.player : game.player, base = JSON.parse(rl.start);
    /* one job per REGION, that region outside; `face` below is the region, `outer` the present outside */
    /* (v270) the w regions with the least nesting, w the number of workers — one layout each, and no others (Peter
       11/13; before: every region in turn, the present outside first, worker after worker) */
    var F = Ly.faces(base, mv), outer = F.outer, order = F.order.slice(0, poolSize());
    /* v141: the page and ALL its workers share Chrome's one 4 GB JavaScript heap (V8 9.2+: one pointer-compression
       cage per process), however much memory the machine has — Peter's 40-spot game of 10/1 died ("Aw, Snap",
       out of memory) 22 s into a Z with 32 drawing and 32 thinking workers. The thinking workers are idle during
       Z: ended (started again for the next move — their tables are small). Not limited (yet): the drawing workers —
       measured at full speed, a layout of that position took 74–107 MB, so 32 should fit, and the crash could not be
       reproduced (Linux Chromium, 32 layouts + 32 thinking: steady at 1.5–1.9 GB); the log watches Z instead. */
    if (!(ai && ai.thinking)) { pool.forEach(function (w) { w.terminate(); }); pool = []; jobs = {}; }
    var n = Math.min(poolSize(), order.length);
    while (drawPool.length > n) drawPool.pop().terminate();
    while (drawPool.length < n) drawPool.push(new Worker('sprouts-draw-worker.js' + version()));
    var par = rl.par = { order: order, outer: outer, next: 0, done: 0, results: [], best: null, workers: n,
                         running: {}, shown: order[0], shows: 1, times: [], givenUp: 0 };   // running: face → { w, gap, t0 }; times: of the finished layouts (not those given up)
    var bar = zBarOf(rl.before);
    par.over = function () { return par.early || par.roundFailed || par.roundDone || par.done === order.length; };
    function finished(m) {
      var j = par.running[m.face];
      if (j) m.secs = (Date.now() - j.t0) / 1000;
      /* v185 (Peter 10/19): the stragglers' comparison counts every layout that came back, drawn or failed — with
         only drawn ones counted, a Z where all failed had nothing to compare with, and one layout ran on for 4
         minutes after the other 19 had failed within 35 s. A layout given up as too slow does not count (its
         time is the limit itself, and would raise it). v194: the times are kept, the comparison is with their
         MEDIAN (was: the slowest — with finished times from 138 to 1754 s the limit was 58 minutes). */
      if (j && !/^given up/.test(m.error || '')) par.times.push(Date.now() - j.t0);
      par.done++; par.results.push(m); delete par.running[m.face];
      /* (v194) a round complete (one layout per worker) with a layout drawn ends Z with the best so far: the others
         are not waited for (before, once any layout had drawn below the bar, every layout was run to the end for the
         roomiest) */
      var drawn = function () { return par.best; };
      if (!m.error && (!par.best || m.clearance > par.best.clearance)) par.best = m;
      /* DONE as soon as a layout is drawn with at least the room of the picture before (v121, Peter:
         "all we wish to accomplish is to draw the picture") — the others are not waited for */
      if (!m.error && !(m.clearance < bar)) { par.early = m; return; }
      /* v183 (Peter 10/19): a whole round failed — as many layouts as there are workers, none drawn — and Z
         gives up: in his 60-seed game every layout failed, 51 of them over 21 minutes (and 79 over 98 the
         night before); the others are not waited for. The comparison is with the round, no time limit. */
      if (par.done >= par.workers && par.done < order.length) { if (drawn()) par.roundDone = true; else par.roundFailed = true; }
      if (m.face === par.shown) showNext();
    }
    function showNext() {                         // the running job with the widest gap now goes on screen
      var pick = null;
      Object.keys(par.running).forEach(function (k) {
        var j = par.running[k];
        if (pick === null || (j.gap || 0) > (par.running[pick].gap || 0)) pick = k;
      });
      par.shown = pick === null ? null : Number(pick);
      if (pick === null) return;
      par.shows++;
      par.running[pick].w.postMessage({ id: par.shown, show: true });
    }
    function give(w) {
      if (par.next >= order.length) return;
      var face = order[par.next++];
      par.running[face] = { w: w, gap: null, t0: Date.now() };
      w.onmessage = function (e) {
        var m = e.data;
        if (relaying !== rl || m.id !== face) return;
        if (m.gap !== undefined) { if (par.running[face]) par.running[face].gap = m.gap; return; }
        if (m.picture) { w.postMessage({ id: m.id, drawn: true }); if (par.shown === face) { game = m.picture; draw(); } return; }   // (drawn, v242: the worker sends the next picture only now)
        m.face = face; finished(m);
        if (par.over()) { finishRelaying(false); return; }
        sayProgress(); give(w);
        if (par.shown === null) showNext();       // (a job just started while none was on screen)
      };
      w.onerror = function (e) {
        e.preventDefault();
        if (relaying !== rl) return;
        log('Script error in a drawing worker: ' + e.message);
        finished({ face: face, error: 'a script error (' + e.message + ')' });
        if (par.over()) finishRelaying(false); else give(w);
      };
      var job = { id: face, game: base, mv: mv, player: player, o: o, show: face === par.shown };
      job.outerFace = face;
      w.postMessage(job);
    }
    function sayProgress() {
      if (relaying !== rl) return;
      var sh = par.shown === null ? '' : par.shown === outer ? '; on screen: the present outside' : '; on screen: the most promising layout still running';
      say(relayWord() + ': ' + par.done + ' of ' + order.length + ' layouts done, the first ' + zBar(rl.before) + ' is taken' +
          (par.best ? ' (the best so far keeps ' + Math.round(par.best.clearance) + ' px)' : '') + sh + ', ' + ((Date.now() - rl.t0) / 1000).toFixed(0) + ' s…   Space stops',
          false, null, false);
    }
    function stragglers() {                       // (see above)
      if (relaying !== rl || 2 * par.done < order.length || !par.times.length) return;
      var sorted = par.times.slice().sort(function (a, b) { return a - b; }), median = sorted[Math.floor(sorted.length / 2)];
      Object.keys(par.running).forEach(function (k) {
        if (relaying !== rl) return;
        var j = par.running[k], face = Number(k);
        if (Date.now() - j.t0 <= 2 * median) return;
        j.w.terminate();
        var w = new Worker('sprouts-draw-worker.js' + version()), at = drawPool.indexOf(j.w);
        if (at >= 0) drawPool[at] = w;
        par.givenUp++;
        finished({ face: face, error: 'given up: it took twice as long as the typical finished layout' });
        if (par.over()) { finishRelaying(false); return; }
        give(w);
        if (par.shown === null) showNext();
      });
    }
    par.timer = setInterval(function () {
      stragglers(); sayProgress();
      /* v141: a watch line every 5 s while Z runs — the log survives a crash, and these say how far it got */
      var secs = Math.round((Date.now() - rl.t0) / 1000);
      if (relaying === rl && secs % 5 === 0 && secs !== par.watched) {
        par.watched = secs;
        log('Watch (Z, ' + secs + ' s): ' + Object.keys(par.running).length + ' layouts running, ' + par.done + ' of ' + order.length + ' done; ' + memoryText() + '.');
      }
    }, 1000);
    drawPool.slice(0, n).forEach(give);
  }
  function outsideOf(g) { var an = E.analyse(g.spots, g.edges); return D.region(an, an.regions.filter(function (x) { return x.key === -1; })[0]).replace(/^the outside region, containing /, 'the region along ').replace(/^the outside region, empty inside/, 'an empty region'); }
  /* The result of Z on the workers, as finishRedraw would give it; a stop (Space) drops the jobs still running. */
  function freshResult(rl) {
    var par = rl.par, all = par.order.length;
    clearInterval(par.timer);
    drawPool.forEach(function (w) { w.terminate(); }); drawPool = [];   // (v141: always — idle, they kept their memory from the thinking workers)
    var fails = par.results.filter(function (m) { return m.error; }), running = Object.keys(par.running).length;
    par.summary = par.results.slice().sort(function (a, b) { return (b.error ? -Infinity : b.clearance) - (a.error ? -Infinity : a.clearance); }).map(function (m) {
      return (m.face === par.outer ? 'the present outside' : 'region ' + (m.face + 1)) + ': ' + (m.error ? (/^given up/.test(m.error) ? 'given up (too slow)' : 'failed') : Math.round(m.clearance) + ' px' + (m.corners ? ', ' + m.corners + ' corner' + (m.corners > 1 ? 's' : '') : '')) +
             (m.secs !== undefined ? ' in ' + Math.round(m.secs) + ' s' : '');
    }).join('; ') + (running ? '; still running when it ended: ' + running + (all - par.next > 0 ? '; not started: ' + (all - par.next) : '') : all - par.next > 0 ? '; not started: ' + (all - par.next) : '');
    /* (v183) why they failed, each reason once with how many layouts gave it — it was not logged at all */
    var whys = {};
    fails.forEach(function (m) { var w = /^given up/.test(m.error) ? 'given up as too slow' : m.error; whys[w] = (whys[w] || 0) + 1; });
    if (fails.length) par.summary += '\n    Why they failed: ' + Object.keys(whys).sort(function (u, v) { return whys[v] - whys[u]; }).map(function (w) { return w + ' (' + whys[w] + ')'; }).join('; ') + '.';
    if (par.early) return par.early;                   
    if (par.best) return par.best;
    /* v185: every layout failed (as in a game where there are no more regions than workers, so the round is all of
       them) is the same news as a failed round, and gets the same message */
    if (par.roundFailed || par.done === all) return { error: (par.roundFailed ? 'the first ' + par.done + ' layouts (one round, one for each worker) all failed, so the others were not tried'
                                                                               : 'all ' + all + ' layouts (the regions with the least nesting outside) failed') + ' — the picture has run out of room. ' +
                                         'More room: smaller spots (Settings → Spot size) or a smaller Minimum clearance (Settings); for the next game, a larger drawing area (Game → Drawing area size: during a game the picture is only scaled)', clearance: -Infinity, outOfRoom: true };
    return { error: par.done ? 'none of the ' + par.done + ' layouts finished so far could be drawn' : 'stopped before any layout was finished',
             clearance: -Infinity };
  }
  function relayWord() { return relaying.flip ? 'Turning the picture inside out' : relaying.kind === 'fresh' ? 'Drawing the picture afresh' + (relaying.fresh ? ', with ' + (relaying.fresh.brief || relaying.fresh.text) : '') : 'Rearranging the drawing'; }
  function relayFrame() {
    if (!relaying) return;
    var st = relaying.st;
    var t = performance.now();                    // it runs to convergence (v51): as many steps as fit in a frame
    do Rd.stepRedraw(st, 1); while (!st.done && performance.now() - t < RELAY_FRAME_MS);
    game = Rd.redrawCurrent(st);
    if (st.done && !smoothAfterFill(relaying)) { finishRelaying(false); return; }
    say(relayWord() + (relaying.smoothing ? ', smoothing' : '') + ': step ' + st.it + ', ' + ((Date.now() - relaying.t0) / 1000).toFixed(0) + ' s…   Space stops');
    draw();
    requestAnimationFrame(relayFrame);
  }
  /* R IN A WORKER (v226, Peter 11/1: "When the system is thinking, sometimes it takes a long time to react to a
     control" — the page's own watchdog put the stalls of 5–19 s on R: its descent steps and its finish, the
     splines and their certificate, ran on the page's thread, which is the only one that sees clicks and keys).
     The whole of R — the descent, the enlarging and smoothing (fillArea, as smoothAfterFill), finishRedraw — runs
     in a worker of its own (sprouts-draw-worker.js, a redraw job); its polylines come back every frame while
     animated and are shown as the game's picture, as relayFrame did; Space terminates it (freezeRelaying);
     the result is finished by finishRelaying as before (rl.result). False when no worker could be started. */
  /* R'S HELPERS (v269; sprouts-draw-worker.js has the whole of it): R's worker asks for n more; each is a worker of the
     same script, kept from one R to the next (rHelpers), and gets one end of a message channel whose other end goes to
     R's worker — never more than one less than the Workers menu says. One that fails is ended and R's worker told. */
  var rHelpers = [];
  function giveHelpers(rl, w, n) {
    var ports = [];
    rl.helpers = rl.helpers || 0;
    while (n-- > 0 && rl.helpers < poolSize() - 1) {
      var i = rl.helpers, h = rHelpers[i], ch = new MessageChannel();
      if (!h) { try { h = rHelpers[i] = new Worker('sprouts-draw-worker.js' + version()); } catch (e) { break; } }
      h.onerror = (function (i, h) { return function (ev) {
        if (ev.preventDefault) ev.preventDefault();
        h.terminate(); if (rHelpers[i] === h) rHelpers[i] = null;
        if (relaying === rl) w.postMessage({ id: 1, helperLost: i, why: (ev.message || 'unknown') + (ev.lineno ? ' (' + String(ev.filename || '').split('/').pop().split('?')[0] + ', line ' + ev.lineno + ')' : '') });
      }; })(i, h);
      h.postMessage({ helper: true, port: ch.port2 }, [ch.port2]);
      ports.push(ch.port1); rl.helpers++;
    }
    if (ports.length) w.postMessage({ id: 1, ports: ports }, ports);
  }
  function startRedrawWorker(o, keep, retry, flip) {
    var w;
    try { w = new Worker('sprouts-draw-worker.js' + version()); } catch (e) { return false; }
    var rl = relaying = { kind: 'redraw', keep: keep, st: null, worker: w, it: 0, start: JSON.stringify(game), t0: Date.now(), small: false,
                          before: null, retry: retry, fresh: null, flip: !!flip };   // (before: measured by the worker too, sent with the result)
    w.onmessage = function (ev) {
      var m = ev.data;
      if (relaying !== rl) return;
      if (m.smoothing) rl.smoothing = true;
      if (m.wantHelpers) { giveHelpers(rl, w, m.wantHelpers); return; }
      if (m.done && m.none) {                      // (v271: nothing to turn inside out)
        w.terminate(); relaying = null; game = JSON.parse(rl.start);
        log('Not turned inside out: ' + m.none + '.');
        say('Not turned inside out: ' + m.none + '.', true); draw();
        return;
      }
      if (m.done) { rl.result = m; rl.before = m.before; w.terminate(); finishRelaying(false); return; }
      if (m.picture) {
        w.postMessage({ id: m.id, drawn: true });   // (v242: the worker sends the next picture only after this one is taken — see sprouts-draw-worker.js)
        rl.it = m.it; game = m.picture;
        say(relayWord() + (rl.smoothing ? ', smoothing' : '') + ': step ' + m.it + ', ' + ((Date.now() - rl.t0) / 1000).toFixed(0) + ' s…   Space stops');
        drawSoon();                                // (at most one drawing a frame, however fast the pictures come)
      }
    };
    w.onerror = function (ev) {
      if (ev.preventDefault) ev.preventDefault();
      if (relaying !== rl) return;
      w.terminate(); relaying = null; game = JSON.parse(rl.start);
      log('Script error in the worker for R: ' + (ev.message || 'unknown') + '.');
      say('Not rearranged: a script error in its worker (see the log).', true); draw();
      if (rl.retry) retryMove(rl.retry, true); else afterRelay(true);
    };
    w.postMessage({ id: 1, redraw: true, game: game, o: o, keep: keep, show: route.animate, before: knownClearance(game), helpers: poolSize() - 1, flip: !!flip });   // (v253: before, when tidying has just measured it; v269: R's helpers — with this worker as many as the Workers menu says)
    say(relayWord() + '…   Space stops');
    draw();
    return true;
  }
  /* SMOOTHING AFTER FILLING THE AREA (v222, Peter 11/1: "let's build in the smoothing step. I did see the
     kinkiness"): when R's descent has ended and R fills the whole area, the polylines are enlarged at once
     (redraw.js fillArea) and, if that enlarged them, a second descent starts from the enlarged picture with the
     seeds kept in place (as Keep seeds in place does: curves move, spots made by moves ride along) — the bending
     and length terms take out the small kinks the enlarging magnified, at the new size. Its end is finished as
     usual (finishRedraw fills again, by the little the smoothing gave back). True when it started. */
  function smoothAfterFill(rl) {
    if (!rl || rl.kind !== 'redraw' || rl.filled || !rl.st || !rl.st.o.fill || rl.st.stuck) return false;
    rl.filled = true;
    if (!Rd.fillArea(rl.st)) return false;
    rl.smoothing = true;
    var o = {}, k;
    for (k in rl.st.o) o[k] = rl.st.o[k];
    o.keepShape = false;
    rl.pre = rl.st; rl.st = Rd.createRedraw(Rd.redrawCurrent(rl.st), o, true);   // (pre: kept in case the smoothing cannot be finished, v233)
    return true;
  }
  function finishRelaying(runToEnd) {
    var rl = relaying, st = rl.st, fresh = rl.kind === 'fresh', par = rl.par;
    if (rl.worker && !rl.result) {                 // (v226) R's worker asked to finish before it has: given up, the picture before kept
      rl.worker.terminate(); relaying = null; game = JSON.parse(rl.start); draw();
      return;
    }
    if (runToEnd && st) { while (!Rd.stepRedraw(st, 50)) { /* on */ } if (smoothAfterFill(rl)) { st = rl.st; while (!Rd.stepRedraw(st, 50)) { /* on */ } } }
    relaying = null;
    var r = par ? freshResult(rl) : rl.result || Rd.finishRedraw(st), not = rl.flip ? 'Not turned inside out: ' : fresh ? 'Not drawn afresh: ' : 'Not rearranged: ';
    /* (v271) turned inside out, R compares its curves with the turned picture it started from, which is squeezed in
       places: here with the picture before — no clearance, and less than it had, is refused */
    if (rl.flip && !r.error && !(r.clearance > 0) && r.clearance < rl.before) r.error = 'the curves came closer than they were';
    if (r.error && rl.pre) { var r0 = Rd.finishRedraw(rl.pre); if (!r0.error) { r = r0; r.unsmoothed = true; } }   // (v233: the smoothing could not be finished — the enlarged picture before it, as the worker does)
    game = JSON.parse(rl.start);
    var snapR = route.snapAfterR && rl.kind === 'redraw' && !rl.flip;   // (soft trial, Peter 12/7: File → Snapshot after every R)
    if (r.error) {
      if (snapR) { draw(); saveSnapshot(); }
      say(not + r.error, true, not + r.error + (par ? '' : ' (least clearance ' + r.clearance.toFixed(1) + ' px)') + (par && par.summary ? '\n    ' + par.summary : '')); draw();
      if (game.phase === 'over') statusEl.textContent += '   —   ' + gameOverText(true);   // (v260: the end-of-game tidying refused — the game is still over)
      if (rl.fresh) rl.fresh.onFail(); else if (rl.retry) retryMove(rl.retry, true); else afterRelay(true);
      return;
    }
    if (rl.smoothing && !r.error) {                // (v222: the spots moved since R began, not since the smoothing began)
      var s0 = JSON.parse(rl.start).spots;
      r.moved = r.game.spots.reduce(function (m, sp, i) { return i < s0.length ? Math.max(m, G.dist([sp.x, sp.y], [s0[i].x, s0[i].y])) : m; }, 0);
    }
    if (rl.fresh) moveStep(); else snapshot(rl.flip ? 'picture turned inside out' : fresh ? 'drawing made afresh' : 'drawing rearranged');   // (v269: a move made in a picture drawn afresh is a move — going back takes it off that picture)
    game = r.game;
    rememberClearance(game, r.clearance);         // (v249: for the next tidying's "before")
    if (game.thin) game.thin = [];                 // (v257: an accepted R or Z tidies every thin curve)
    var fmt = function (c) { return isFinite(c) ? Math.round(c) + ' px' : 'no curves'; };
    var what = rl.flip ? 'Turned the picture inside out (' + outsideOf(r.game) + ' outside; the mean nesting ' + r.flip.from.toFixed(1) + ' before, ' + r.flip.to.toFixed(1) + ' now), then rearranged' :
               fresh ? 'Drew the picture afresh' + (rl.fresh ? ', with the move ' + rl.fresh.text : '') : 'Rearranged the drawing' + (rl.keep ? ' (seeds kept in place)' : r.unsmoothed ? ' (enlarged to fill the area; the smoothing after it could not be finished, so left out)' : rl.smoothing ? ' (enlarged to fill the area, then smoothed)' : '');
    log(what +
        ((par ? par.done === par.order.length || par.early || par.roundDone : rl.result || st.done) ? '' : ' (stopped with Space)') + ': ' + (rl.keep || fresh || rl.flip ? '' : 'spots moved up to ' + Math.round(r.moved) + ' px; ') +
        'least clearance ' + fmt(rl.before) + ' before, ' + fmt(r.clearance) + ' now; ' + ((Date.now() - rl.t0) / 1000).toFixed(1) + ' s' +
        (par ? ' (' + (par.early ? 'the first layout ' + zBar(rl.before) + ', after ' + par.done + ' of ' + par.order.length : (par.roundDone ? 'the best of the first round, ' : '') + par.done + ' of ' + par.order.length + ' layouts') +
               ' on ' + par.workers + ' workers, the regions with the least nesting outside' +
               (par.givenUp ? ', ' + par.givenUp + ' given up as too slow' : '') + '; the best: ' +
               (r.face === par.outer ? 'the present outside kept' : outsideOf(r.game) + ' outside') + ')' :
         '') +
        (r.straight ? '; the smooth curves did not fit: ' + (r.corners ? r.corners + (r.corners > 1 ? ' corners' : ' corner') + ' at a stump and ' : '') + r.straight + (r.straight > 1 ? ' curves' : ' curve') + ' drawn straight (as polylines)' :
         r.corners ? '; the smooth curves did not fit: ' + r.corners + (r.corners > 1 ? ' corners' : ' corner') + ' at a stump' :
         r.dense ? '; drawn close to the polylines (the smooth curves did not fit)' : '') +
        (r.untangled ? '; ' + r.untangled + (r.untangled > 1 ? ' curves' : ' curve') + ' drawn as polylines where the smooth curves crossed or touched others' : '') +   // (v317)
        (r.helpers ? '; ' + r.helped + (r.helped === 1 ? ' box' : ' boxes') + ' descended by ' + r.helpers + (r.helpers > 1 ? ' helpers' : ' helper') + (r.lost ? ' (' + r.lost + ' failed: ' + r.lostWhy + ')' : '') : '') + '.');   // (v269)
    if (par) log('    The layouts (each with another region outside), least clearance: ' + par.summary + '.\n    ' + memoryText() + '.');
    if (snapR) { draw(); saveSnapshot(); }
    if (rl.fresh) {                               // the computer's move, made in the new picture (the two curves are R's, certified)
      var f = rl.fresh;
      marksUsed = null; note = null; browsing = false; redoList = [];   // (the router's leftovers; a move ends browsing, as in commitMove)
      ai = f.a; ai.fresh = true;                  // (v152: aiCommitted checks it, as any move of the computer's — and the other computer's is not sent back)
      afterMoveMade({ a: f.mv.x, b: f.mv.y }, 'drawn afresh, ' + fmt(r.clearance));
      return;
    }
    sayTurn(); draw();
    statusEl.textContent += '   —   ' + (rl.flip ? 'turned inside out' : fresh ? 'drawn afresh' : 'rearranged') + '   (U undoes it)';
    if (rl.retry) retryMove(rl.retry); else afterRelay();
  }
  /* SPACE DURING A, R OR Z (thin branch, Peter 10/31: "the idea of stopping with what you see at that moment
     is the ability to document a weird situation"; before, Space smoothed and certified what was there, or
     took Z's best finished layout, or went back to the picture before — not what was on the screen): the
     picture is kept EXACTLY AS SHOWN — A's and R's polylines at that step, or the Z layout on the screen —
     unsmoothed and unchecked, as the game's picture; the picture before is an undo step (U). The curves
     that cross or touch others are looked for and logged. The ladder and the tidying stop; the computer's
     move that waited is cancelled (between two computers the game stops; Space goes on). */
  function freezeRelaying() {
    var rl = relaying, shown = JSON.parse(JSON.stringify(game)), what = relayWord(), secs = ((Date.now() - rl.t0) / 1000).toFixed(0);
    relaying = null;
    if (rl.par) { clearInterval(rl.par.timer); drawPool.forEach(function (w) { w.terminate(); }); drawPool = []; }
    if (rl.worker) rl.worker.terminate();          // (v226: R's worker)
    if (climb) climb.stopped = true;
    tidyNext = null; aiResume = null;
    if (ai) aiCancel();
    game = JSON.parse(rl.start);
    snapshot('the picture before ' + what.toLowerCase() + ' was stopped');
    game = shown;
    var Th = window.SproutsThin, cross = Th ? Th.crossingCurves(game) : null;
    var named = function (ei) { var e = game.edges[ei]; return e ? (e.a + 1) + '–' + (e.b + 1) : 'the window\'s sides'; };
    log('Stopped (Space): ' + what + (rl.st ? ' at step ' + rl.st.it : rl.worker ? ' at step ' + rl.it : rl.par && rl.par.shown !== null ? ' — the layout on the screen' + (rl.par.shown === rl.par.outer ? ' (the present outside)' : '') : '') +
        ' after ' + secs + ' s: the picture KEPT AS SHOWN (curves not smoothed, not checked; U goes back to the picture before). ' +
        (!cross ? '' : cross.length ? 'Curves that cross or touch others: ' + cross.map(named).join(', ') + '.' : 'No curves cross.'));
    say('Stopped: the picture as it was on the screen' + (cross && cross.length ? ' — curves cross (see the log)' : '') + '.   U goes back to the picture before' + (bothAI() ? ';   Space continues' : ''), !!(cross && cross.length));
    draw();
  }
  /* After R or Z: the computer's move (or the other computer's) that waited for it as a rung of its
     ladder (aiResume: tried again in the new drawing, or on to the next rung if the drawing could not be
     changed — `failed`), else the computer's turn. */
  function afterRelay(failed) {
    if (tidyNext && !aiResume && tidyOn()) return;   // (thin branch: the next tidying step)
    var a = aiResume;
    if (a) {
      aiResume = null;
      if (!a.remote && (!isAI(a.player) || game.player !== a.player || game.moves !== a.atMove)) { maybeAI(); return; }   // (set to Human meanwhile, or the game changed)
      ai = a;
      if (a.halt) a.next = a.rungs.length;        // (Space during the rung: the move tried once more, no further rung)
      if (failed) { a.failed.push(a.text + ' (the drawing could not be changed)'); aiClimb(a); return; }
      aiAgain(a);
      return;
    }
    maybeAI();
  }
  /* The move that waited for room, tried again after a redraw: A armed again
     in the same region (found by its description: regions have no lasting
     identity, the redraw keeps the position), the marks found again by their
     spots, then B as if clicked. The redraw and the move are one undo step,
     as when room is made (roomSnapshot). */
  function retryMove(rt, failed, again) {   // (failed, v152: the redraw failed — the move armed again, on to the next rung; again, v165: D — nothing was redrawn)
    var a = rt.a, A = game.spots[a], pa = [A.x, A.y], an = E.analyse(game.spots, game.edges), p = pa;
    if (A.deg === 2) {                             // a point just off A in that region (12 px, like the side probes)
      p = null;
      for (var k = 0; k < 72 && !p; k++) {
        var q = [pa[0] + 12 * Math.cos(k * Math.PI / 36), pa[1] + 12 * Math.sin(k * Math.PI / 36)], r = an.regionAt(q);
        if (r && D.region(an, r) === rt.region) p = q;
      }
      if (!p) { say('Redrawn, but the region of the move ' + (a + 1) + ' → ' + (rt.b + 1) + ' was not found again (a bug: please save the game).', true); return; }
    }
    var st = { from: a, pts: [p], side: null, targets: {}, planners: {}, dest: -1, loop: false };
    st.obs = R.buildObstacles(game, SPOT_R); st.an = an;
    updateSide(st, p);
    if (!arm(st)) return;
    var re = armFor(game, a, armed.start, rt.ar, armed.obs);
    if (re && re.region.key === armed.region.key) { armed.marks = re.marks; armed.arcMarks = re.arcMarks; armed.markedSpots = rt.ar.markedSpots; }
    if (failed) { pendingRoom = { a: a, b: rt.b, room: null }; draw(); climbOn(); return; }
    if (!armed.targets[rt.b]) { if (!again) log('Redrawn, but there is still no room for ' + (a + 1) + ' → ' + (rt.b + 1) + '.'); explainBlocked(rt.b); return; }   // (v152: and the next rung)
    if (!again) roomSnapshot = true;               // (finishBand takes no snapshot of its own; one U undoes both)
    connectTo(rt.b);
  }

  /* ---------------- moving spots by hand (Ctrl+drag) ----------------
     Peter, 9/23:
     - a spot made by a move with just that move's two curves SLIDES along
       its curve (room.js place; the shape does not change);
     - a spot with no curves moves ANYWHERE IN ITS REGION: it follows the
       pointer while the place is allowed — in the same region, and its disc
       at least the minimum clearance from everything (plain distance ≥ d0 +
       spot radius, as a curve keeps from a spot) — else it stops at the last
       allowed point on the way;
     - a spot with one curve: the first movement decides. Back along the
       curve (the drag's direction has a positive component along the curve
       towards its other end) → it slides back and the curve is SHORTENED;
       otherwise the curve is EXTENDED along the drag, which may go anywhere
       in the region without crossing anything; on release the whole curve is
       relaxed by the band from its other end (keeping its direction there,
       so it still runs smoothly into the other half of its move) and
       refitted. If that fails, nothing changes.
     Every completed drag is its own undo step and is logged. */
  function startSpotDrag(z, p, hint) {
    if (z < 0) { if (hint) say(hint, true); return false; }
    if (route.heroic) { say('Heroic mode: spots are not moved by hand.' + (hint ? '   ' + hint : ''), true); return false; }   // (v68)
    var sp0 = game.spots[z], kind = null;
    if (Rm.slidable(game, z)) kind = 'slide';
    else if (sp0.deg === 0) kind = 'free';
    else if (Rm.oneEdge(game, z)) kind = 'end';
    if (!kind) {
      say('Spot ' + (z + 1) + ' cannot be moved: it has ' + sp0.deg + ' curves' + (sp0.deg === 2 ? ' that are not one curve through it' : '') + '.' +
          (hint ? '   ' + hint : ''), true);
      return false;
    }
    armed = null; pendingRoom = null; roomSnapshot = false;
    slideDrag = { z: z, kind: kind, press: p, before: JSON.stringify(game), orig: [sp0.x, sp0.y], moved: false };
    var an = E.analyse(game.spots, game.edges);
    if (kind === 'slide') slideDrag.sp = Rm.spline(game, z);
    if (kind === 'free' || kind === 'end') {
      var reg = Rm.regionOfSpot(an, z);
      slideDrag.an = an; slideDrag.regKey = reg ? reg.key : null;
      var g2 = JSON.parse(slideDrag.before);
      g2.spots[z].x = -1e6; g2.spots[z].y = -1e6;           // the spot itself is not an obstacle to its own new place
      if (kind === 'end') { slideDrag.one = Rm.oneEdge(game, z); slideDrag.sp = Rm.oriented(game, z); g2.edges.splice(slideDrag.one.e, 1); }
      slideDrag.obs = R.buildObstacles(g2, SPOT_R);
      slideDrag.g2 = g2;
    }
    say(kind === 'slide' ? 'Sliding spot ' + (z + 1) + ' along its curve…' : kind === 'free' ? 'Moving spot ' + (z + 1) + ' within its region…' :
        'Moving spot ' + (z + 1) + ': back along its curve shortens it, away from it extends it…');
    draw();
    return true;
  }
  var PLAIN = { aIdx: -2, bIdx: -2, A: [0, 0], B: [0, 0], rho: 0, spotR: SPOT_R };
  /* Ctrl+click adds a spot with no curves (v35, Peter 9/23) where one fits:
     inside the drawing, in a region, with plain clearance ≥ d0 + SPOT_R from
     every curve, spot and border — what a curve keeps from a spot, the same
     rule a spot with no curves obeys when moved. Where it does not fit, the
     press is too close to something, so it means the nearest spot (Ctrl+drag).
     The spot gets the next number and 3 lives; the turn and the move count
     are unchanged; one undo step; logged. */
  function newSpotRoom(p) {
    if (game.phase !== 'play') return { ok: false };
    if (p[0] < SPOT_R || p[1] < SPOT_R || p[0] > game.W0 - SPOT_R || p[1] > game.H0 - SPOT_R) return { ok: false, why: 'No new spot there: it is outside the drawing.' };
    var an = E.analyse(game.spots, game.edges), r = an.regionAt(p);
    if (!r) return { ok: false, why: 'No new spot there: it is on a curve.' };
    if (game.spots.some(function (s) { return s.x === p[0] && s.y === p[1]; })) return { ok: false, why: 'No new spot there: there is a spot.' };   // (v225: no clearance asked — thin moves, Peter 11/1)
    return { ok: true, an: an, region: r };
  }
  function addSpot(p, fit) {
    armed = null; pendingRoom = null; roomSnapshot = false;
    spotStep();
    firstAt[game.spots.length] = [p[0], p[1], game.W0, game.H0];
    game.spots.push({ x: p[0], y: p[1], deg: 0 });
    game.added = (game.added || 0) + 1;
    var n = game.spots.length;
    log('Spot ' + n + ' added by hand (Ctrl+click), in ' + D.region(fit.an, fit.region) + '.');
    sayTurn(); statusEl.textContent = 'Added spot ' + n + '.   ' + statusEl.textContent;
    draw();
  }
  /* May spot sd.z stand at p (degree 0, or the end of an extension)? */
  function spotAllowed(sd, p) {
    if (p[0] < SPOT_R || p[1] < SPOT_R || p[0] > game.W0 - SPOT_R || p[1] > game.H0 - SPOT_R) return false;
    var r = sd.an.regionAt(p);
    if (!r || r.key !== sd.regKey) return false;
    return R.rObs(sd.obs, PLAIN, p) >= route.d0 + SPOT_R;
  }
  function moveSpotDrag(p) {
    var sd = slideDrag, z = sd.z;
    if (sd.kind === 'slide') {
      Rm.place(game, z, Rm.paramOf(sd.sp, p), 2 * SPOT_R, sd.sp);
    } else if (sd.kind === 'free') {
      var from = [game.spots[z].x, game.spots[z].y], to = p;
      if (!spotAllowed(sd, to)) {                 // the farthest allowed point on the way there
        var lo = 0, hi = 1;
        for (var k = 0; k < 12; k++) { var mid = (lo + hi) / 2; if (spotAllowed(sd, [from[0] + mid * (p[0] - from[0]), from[1] + mid * (p[1] - from[1])])) lo = mid; else hi = mid; }
        to = [from[0] + lo * (p[0] - from[0]), from[1] + lo * (p[1] - from[1])];
      }
      game.spots[z].x = to[0]; game.spots[z].y = to[1];
    } else {                                      // 'end': decided by the first movement
      if (!sd.mode) {
        var d = [p[0] - sd.press[0], p[1] - sd.press[1]];
        if (d[0] === 0 && d[1] === 0) return;
        var L = sd.sp.pieces[sd.sp.pieces.length - 1], back = [L[2][0] - L[3][0], L[2][1] - L[3][1]];   // along the curve, towards its other end
        sd.mode = d[0] * back[0] + d[1] * back[1] > 0 ? 'back' : 'extend';
        sd.trail = [sd.orig.slice()];
      }
      if (sd.mode === 'back') {
        Rm.trimTo(game, z, sd.sp, Rm.paramOf(sd.sp, p), 2 * SPOT_R);
      } else {
        var last = sd.trail[sd.trail.length - 1];
        if (G.dist(p, last) < 1) return;
        var path = G.refinedPolygon(sd.sp.pieces, 0.5, 16).pts.concat(sd.trail.slice(1), [p]);
        if (spotAllowed(sd, p) && !R.polylineCrossesObstacle(sd.obs, [last, p]) && !R.polylineCrossesItself(path)) {
          sd.trail.push(p);
          game.spots[z].x = p[0]; game.spots[z].y = p[1];
        }
      }
    }
    sd.moved = true;
    draw();
  }
  function endSpotDrag() {
    var sd = slideDrag; slideDrag = null;
    if (!sd.moved) { sayTurn(); draw(); return; }
    var z = sd.z, now = game.spots[z], dist = Math.round(G.dist(sd.orig, [now.x, now.y]));
    if (sd.kind === 'end' && sd.mode === 'extend') {
      if (!extendCurve(sd)) { game = JSON.parse(sd.before); draw(); return; }
      history.push(sd.before);
      log('Spot ' + (z + 1) + ' moved ' + dist + ' px by hand; its curve extended.');
    } else {
      history.push(sd.before);
      log(sd.kind === 'slide' ? 'Spot ' + (z + 1) + ' slid along its curve by hand, ' + dist + ' px.' :
          sd.kind === 'free' ? 'Spot ' + (z + 1) + ' moved within its region by hand, ' + dist + ' px.' :
          'Spot ' + (z + 1) + ' slid back along its curve by hand, ' + dist + ' px; the curve shortened.');
    }
    sayTurn(); draw();
  }
  /* The curve of a degree-1 spot, extended along the drag: the old curve plus
     the trail, relaxed by the band from its other end z — with z's port fixed
     in the curve's present direction there — to the spot's new place, then
     refitted and certified. Writes it into `game` and returns true, or says
     why not and returns false. */
  function extendCurve(sd) {
    var z = sd.z, zz = sd.one.z, g2 = sd.g2, sp = sd.sp, trail = sd.trail;
    if (trail.length < 2) return false;
    var ps = trail[trail.length - 1], pz = [g2.spots[zz].x, g2.spots[zz].y];
    g2.spots[z].x = ps[0]; g2.spots[z].y = ps[1];
    var obs = R.buildObstacles(g2, SPOT_R);
    var ctx = { aIdx: zz, bIdx: z, A: pz, B: ps, rho: route.D * Math.SQRT2, spotR: SPOT_R };
    var P = G.resample(G.refinedPolygon(sp.pieces, 0.5, 16).pts.concat(trail.slice(1)), STEP);
    var b0 = sp.pieces[0], t0 = [b0[1][0] - b0[0][0], b0[1][1] - b0[0][1]], tl = Math.sqrt(t0[0] * t0[0] + t0[1] * t0[1]) || 1;
    var dirZ = [t0[0] / tl, t0[1] / tl], n = P.length - 1, sideS = [P[n - 1][0] - ps[0], P[n - 1][1] - ps[1]];
    var saved = game, rt;
    game = g2;                                    // choosePort reads `game`: the spot's new place, without its old curve
    try {
      rt = R.createRoute(obs, ctx, P, { d0: route.d0, D: route.D, lambda: route.lambda }, function (rawA, rawB) {
        var portB = choosePort(z, rawB, sideS, []);
        if (!portB) return 'No room at the new place of spot ' + (z + 1) + '.';
        return { portA: { dir: dirZ, q: 3 * route.d0 }, portB: portB };
      });
      if (rt) R.advance(rt, 2000);
    } finally { game = saved; }
    if (!rt) { say('The extended curve passes through or touches something.', true); return false; }
    if (rt.error) { say(rt.error, true); return false; }
    if (rt.state.rmin < route.d0 - 1e-6) { say('No room for the extended curve: it would come too close to something.', true, 'No room for the extended curve: the closest approach is ' + rt.state.rmin.toFixed(0) + ' px, less than the minimum clearance ' + route.d0 + '.'); return false; }
    var fit = G.fitClamped(G.resample(rt.pts, STEP), rt.dirA, rt.dirB, TOL, { minPiece: 12 });
    var cert = R.certify(obs, ctx, fit.pieces, CERT * route.d0);
    if (!cert.ok) { say('The refitted curve came too close to something. Try again.', true, 'The refitted curve came too close to something (clearance ' + cert.clearance.toFixed(1) + ' px). Try again.'); return false; }
    Rm.writeOriented(game, z, { pieces: fit.pieces, h: fit.h });
    var endP = fit.pieces[fit.pieces.length - 1][3];
    game.spots[z].x = endP[0]; game.spots[z].y = endP[1];
    return true;
  }

  /* M: make room for the move just refused (Room menu). First by SLIDING
     SPOTS (v33): spots made by a move slide along their curve (room.js):
     first the destination, then the start spot, then both. The position with
     the move fitting at the lowest band energy is taken, found by trying the
     move itself (planner and band, trialMove) at the positions nearest first,
     up to the first valley (see room.js slideFor). If no slide makes it fit,
     by MOVING CURVES (v36, room.js moveCurvesFor): the curves in the way are
     pushed apart, each as one C² spline by its de Boor points. Then the move
     is made as if the destination had been clicked again; making room and the
     move are one undo step. `auto`: called by Room → Shift … automatically,
     which uses only the kinds switched on there; M uses both. The work takes
     a few seconds, so the status line says so first, and the background turns
     gray (v65): the work starts after the next frame is painted (a timeout
     from inside requestAnimationFrame runs after that frame's paint). */
  /* What a refusal for lack of room offers by hand: M (not in Heroic mode, v68: no local room-making), R, Z. */
  /* (v232, Peter 11/1: "there is still a spurious message about not being able to make space and try M, R, or Z")
     A refusal for lack of room while Allow thin moves is on: the move is drawn thin next (roomWanted, or the
     computer's aiClimb), so the refusal and its offer of M, R, Z are not said (nor logged) — only a plain line on
     the status row. Still said where the thin drawing of this very move failed before (climb.thinFailed). */
  function refusal(text, detail) {
    var failed = climb && climb.thinFailed && armed && pendingRoom && climb.a === armed.a && climb.b === pendingRoom.b && climb.moves === game.moves;
    if (route.thin && (ai || !failed)) { if (ai) ai.lastWarn = text; say('Drawing it with spots as points and curves thin…'); return; }   // (lastWarn: the computer's record of why the ordinary way failed, aiRefused)
    say(text, true, detail);
  }
  function roomOffer() { return route.heroic ? '   R or Z: redraw and try again' : '   M: make room   —   R or Z: redraw and try again'; }
  /* ---- THE LADDER (v152, Peter 10/7; v191, Peter 10/20) ----
     The three ways of making room for a move that does not fit, in increasing complexity: M (slide spots,
     push curves: makeRoom), R (rearrange the drawing; with Keep seeds in place the seeds stay — what A does,
     v218: the A column went) and Z (draw the picture afresh). The Room
     menu says, separately for a human's moves and the computer's (route.autoHuman, route.autoAI), which of
     them are used AUTOMATICALLY. A human's move (climbOn): when it is refused for lack of room, the steps
     are taken in the order M, R, Z, each at most once for the move, as long as their boxes are
     checked; at the first box NOT checked the ladder stops and offers that step and the ones after it by
     hand (v191: before, unchecked steps were skipped). A step pressed by hand tries the move again, and the
     ladder goes on from there by the same rule. Heroic switches the human's off (and the computer's M: the
     curves drawn by hand have corners, which moving curves cannot handle). The computer's ladder (aiClimb)
     is unchanged: its checked rungs in order, the unchecked ones skipped. */
  var LADDER = ['M', 'R', 'Z'];
  var LADDER_NAME = { M: 'making room', R: 'rearranging', Z: 'drawing afresh' };
  var LADDER_OFFER = { M: 'make room', R: 'rearrange', Z: 'draw afresh' };
  var climb = null;      // the human's ladder for the move waiting for room: { a, b, moves, next (index into LADDER), used, stopped } — new for every click on a destination
  function ladderText(used) { return used.map(function (k) { return LADDER_NAME[k] + ' (' + k + ')'; }).join(', ').replace(/, ([^,]*)$/, ' and $1'); }
  /* the steps from index i on, offered by hand: "R (rearrange) or Z (draw afresh)" */
  function ladderOffer(i) {
    var rest = LADDER.slice(i).filter(function (k) { return !(k === 'M' && route.heroic); });
    return rest.map(function (k) { return k + ' (' + LADDER_OFFER[k] + ')'; }).join(', ').replace(/, ([^,]*)$/, ' or $1');
  }
  /* A step pressed by hand (M, R or Z) while a move waits for room: the ladder goes on after it
     (v191, Peter: "when the user enters an option it should try the last chosen move again" — and then the
     next checked boxes as before). Never back down: a step is used at most once for the move. */
  function byHand(k) {
    if (!climb || !armed || !pendingRoom || climb.a !== armed.a || climb.b !== pendingRoom.b || climb.moves !== game.moves) return;
    climb.next = Math.max(climb.next, LADDER.indexOf(k) + 1);
    if (climb.used.indexOf(k) < 0) climb.used.push(k);
    climb.stopped = false;
  }
  /* A refusal for lack of room, the move armed again (armed, pendingRoom): the computer's move makes room
     here if its M is on (once for the move: aiTry's first round — its other rungs are aiClimb's); a human's
     move climbs the ladder. */
  function roomWanted() {
    if (ai) { if (ai.useM && !ai.mDone) { ai.mDone = true; ai.used.push('M'); makeRoom(); } return; }
    if (route.thin && armed && pendingRoom && !(climb && climb.thinFailed && climb.a === armed.a && climb.b === pendingRoom.b && climb.moves === game.moves)) {   // (thin branch: drawn thin at once)
      var ar0 = armed, b0 = pendingRoom.b, same = climb && climb.a === ar0.a && climb.b === b0 && climb.moves === game.moves;
      /* (v246, Peter 11/7: "let's go with M first") M checked for a human's moves: room made first, once for the
         move; still no room — this again, and the move is drawn thin */
      if (route.autoHuman.M && !route.heroic && !(same && climb.used.indexOf('M') >= 0)) {
        climb = { a: ar0.a, b: b0, moves: game.moves, next: 1, used: ['M'] };
        log('No room for ' + (ar0.a + 1) + ' → ' + (b0 + 1) + ': ' + LADDER_NAME.M + ' (M) automatically, as the Room menu says; drawn thin if that is not enough.');
        makeRoom();
        if (roomBusy) return;
        if (!armed || !pendingRoom) return;
      }
      /* (v315, Peter 12/4: settings 2–5 of "Thin moves in a region that trigger R" for a human's moves too, when the R box
         for humans is checked — before, only the computer's) the region already holds enough untidied thin moves: R first,
         once for the move; the move is tried again in the new picture (relayDrawing's retry), and if it still does not
         fit, it comes back here and is drawn thin */
      var sameR = climb && climb.a === ar0.a && climb.b === b0 && climb.moves === game.moves;
      if (route.delayedTidy && route.autoHuman.R && !route.heroic && !(sameR && climb.used.indexOf('R') >= 0) && thinNear(armed) >= route.tidyAfter) {
        if (!sameR) climb = { a: ar0.a, b: b0, moves: game.moves, next: 0, used: [] };
        climb.used.push('R');
        log('No room for ' + (ar0.a + 1) + ' → ' + (b0 + 1) + ', and its region has ' + thinNear(armed) + ' untidied thin move' + (thinNear(armed) === 1 ? '' : 's') + ': rearranging (R) first (thin moves in a region that trigger R: ' + (route.tidyAfter + 1) + ').');
        relayDrawing('redraw');
        if (relaying) return;
      }
      var usedM = !!(climb && climb.a === ar0.a && climb.b === b0 && climb.moves === game.moves && climb.used.indexOf('M') >= 0);
      thinDraw(armed, pendingRoom.b, function (why) {
        /* not even thin (a marked move the thin router could not route round its marks): the ladder, as before (M not twice) */
        log('Not drawn thin: ' + why + '. The Room menu\'s steps, as before.');
        climb = { a: ar0.a, b: b0, moves: game.moves, next: usedM ? 1 : 0, used: usedM ? ['M'] : [], thinFailed: true };
        climbOn();
      });
      return;
    }
    climbOn();
  }
  /* ---- ALLOW THIN MOVES (thin branch, Peter 10/30: "infinitely small points, and infinitely thin lines,
     with rendering coming afterwards") ----
     With Room → "Allow thin moves" on, a move that does not fit the ordinary way (the band, the minimum
     clearance, the spots' discs) is drawn at once by moves.js thinRoute: a polyline through a triangulation
     of the drawing that crosses and touches nothing, however narrow the way — spots count as points and
     curves as thin there; the picture may show curves merging or crossing spots' discs, the position is
     exact. No ladder but M: if M is checked for the player it makes room first (v246, Peter 11/7: "M first"); R, Z are not used to make the move fit unless the thin drawing fails. Afterwards, if the picture falls short
     of the visual standard (some clearance below the minimum), the steps R, Z checked in the Room menu
     for the player who moved run automatically, in that order, until it does not (tidying, for the eye);
     unchecked, they are there by hand. ar: the armed move, b its destination. */
  var tidyNext = null;                             // the tidying steps still to run after a thin move: { keys }
  /* (v249) THE PICTURE'S LEAST CLEARANCE, REMEMBERED: Rd.leastClearance takes 25 s on the 300-seed picture (measured,
     Node), measured after every thin move. Kept for the picture it was measured on (a
     fingerprint of every spot and every curve's control points); R and Z hand theirs over with their result. */
  var clearMemo = null;
  function pictureFingerprint(g) {
    var h = 2166136261, n = 0;
    function add(x) { var v = Math.round(x * 1024); h = Math.imul(h ^ (v & 0xffff), 16777619); h = Math.imul(h ^ (v >>> 16), 16777619); n++; }
    g.spots.forEach(function (sp) { add(sp.x); add(sp.y); });
    g.edges.forEach(function (e) { add(e.a); add(e.b); (e.pieces || []).forEach(function (b) { b.forEach(function (q) { add(q[0]); add(q[1]); }); }); });
    return (h >>> 0) + ':' + n;
  }
  function leastClearanceOf(g, o) {
    var fp = pictureFingerprint(g);
    if (clearMemo && clearMemo.fp === fp) return clearMemo.c;
    var c = Rd.leastClearance(g, o);
    clearMemo = { fp: fp, c: c };
    return c;
  }
  function rememberClearance(g, c) { if (typeof c === 'number' && !isNaN(c)) clearMemo = { fp: pictureFingerprint(g), c: c }; }
  function knownClearance(g) { return clearMemo && clearMemo.fp === pictureFingerprint(g) ? clearMemo.c : undefined; }
  /* (v253, Peter 11/8: "let's assign the least clearance measurement to a worker. Would it make sense to use more
     than one worker?" — he pressed S while it was measuring and saw nothing for seconds) MEASURED IN WORKERS: the
     curves are shared out over as many workers as the Workers menu allows (each takes every n-th curve: the costs
     even out), the page stays responsive, and the least of their answers is the picture's. cb(c) at once when it is
     known (returns false), else later (returns true). Without workers: here, as before. */
  var measuring = null;                           // the measurement running: { cb }
  /* (v254, the crash of 11/9: the series' 300-seed game died ("Aw, Snap!") at 01:14, just as a measurement began after
     move 670 — the page's heap was 0.5 GB, but every measurement had started 32 new workers and ended them: 476
     measurements in that game alone, over 15,000 workers, each loading all the drawing scripts; the likeliest cause,
     not proven) THE MEASURING WORKERS ARE KEPT and used again; one that fails is replaced. */
  var clearWorkers = [];
  function clearWorker(i) {
    if (!clearWorkers[i]) clearWorkers[i] = new Worker('sprouts-draw-worker.js' + version());
    return clearWorkers[i];
  }
  function measureClearance(g, o, cb) {
    var c = knownClearance(g);
    if (c !== undefined) { cb(c); return false; }
    ensurePool();
    var n = Math.max(1, Math.min(poolSize(), Rm.unitsOf(g).length));
    if (noWorkers) { cb(leastClearanceOf(g, o)); return false; }
    var left = n, least = Infinity, m = measuring = { cb: cb }, t0 = Date.now(), failed = false;
    function done() {
      if (measuring !== m) return;                 // (another measurement took its place)
      measuring = null;
      if (failed) least = Math.min(least, leastClearanceOf(g, o));   // (a share missing: measured here)
      rememberClearance(g, least);
      log('Least clearance measured: ' + (isFinite(least) ? least.toFixed(1) + ' px' : 'no curves') + ', ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s on ' + n + ' workers.');
      cb(least);
    }
    try {
      for (var i = 0; i < n; i++) {
        (function (i) {
          var w = clearWorker(i);
          w.onmessage = function (ev) { if (measuring !== m) return; if (typeof ev.data.clear === 'number') least = Math.min(least, ev.data.clear); if (--left === 0) done(); };
          w.onerror = function (ev) {
            if (ev.preventDefault) ev.preventDefault();
            log('Script error in a worker measuring the clearance: ' + (ev.message || 'unknown') + '.');
            w.terminate(); clearWorkers[i] = null; failed = true;
            if (measuring === m && --left === 0) done();
          };
          w.postMessage({ id: i, clear: true, game: g, o: o, part: i, of: n });
        })(i);
      }
    } catch (e) {
      measuring = null;
      cb(leastClearanceOf(g, o)); return false;
    }
    return true;
  }
  /* (v227, Peter 11/1: the page took seconds to react while a long or enclosing move was routed thin on its
     thread) the routing and the curve in the moves worker (routeAsync, kind 'thin': moves.js thinFor), the page
     busy meanwhile (routeBusy; Space stops it, stopRoute); here only without workers. When it is done: the move
     committed — or onFail(why). */
  function thinDraw(ar, b, onFail) {
    var t0 = Date.now();
    if (routeAsync(ar, b, true, function (res) { thinDone(ar, b, res, t0, onFail); }, 'thin')) return;
    thinDone(ar, b, thinHere(ar, b), t0, onFail);
  }
  function thinHere(ar, b) {
    var res;
    hush++;
    try { res = thinRoute(ar, b); } finally { hush--; }
    return res.path ? { cv: thinCurve(res, ar.a, b) } : { fail: res.fail };
  }
  function thinDone(ar, b, res, t0, onFail) {
    if (!res || !res.cv) { onFail(res && res.fail || 'no curve was found'); return; }
    var a = ar.a, cv = res.cv, box = isAI(game.player) ? route.autoAI : route.autoHuman;
    armed = null; pendingRoom = null; lastTry = null; climb = null;
    if (note && / — drawn the shortest way/.test(note)) note = null;   // (the grid router's verdict on the marks, left from trying first: the thin move honours them — Peter 10/31: "What does it mean it drew the shortest way?")
    tidyNext = { keys: ['R', 'Z'].filter(function (k) { return box[k]; }), ai: isAI(game.player) };
    thinFrom = game.edges.length;                 // (v257: the move's curves, for the list of untidied thin curves — afterMoveMade)
    commitMove(a, b, { pieces: cv.pieces, h: cv.h }, 'drawn thin (spots as points): ' + cv.pieces.length + (cv.smooth ? ' pieces, smooth' : ' straight pieces') + ', clearance ' +
               (cv.clearance >= 0.1 ? cv.clearance.toFixed(1) : cv.clearance.toExponential(1)) + ' px, ' + (Date.now() - t0) + ' ms');
  }
  /* the next tidying step after a thin move, if the picture still falls short of the minimum clearance:
     true when one has started (relaying) */
  /* (v257, Peter 11/9: DELAYED TIDYING, Room menu, for the computer's moves) a thin move is not followed by R;
     its curves go on game.thin, the untidied thin curves (in the game object, so undo and saving keep it). R runs
     before a computer's move that does not fit in a region with an untidied thin curve in it or on its boundary
     (aiClimb: thinNear) — one R tidies them all and makes room for the move — and once at the end of a game between
     two computers. An accepted R or Z empties the list (finishRelaying). */
  var thinFrom = null;
  /* (v277, Peter 11/14) how many untidied thin MOVES lie in the move's region or on its boundary — a thin move's two
     curves count as one (their number, halved and rounded up); R runs when it reaches route.tidyAfter (Room menu:
     "Thin moves in a region that trigger R", shown since v281 as route.tidyAfter + 1; tidyAfter 1 = v257–v276) */
  function thinNear(ar) {
    var thin = game.thin || [], on = {};
    if (!thin.length || !ar || !ar.region) return 0;
    ar.region.boundaries.forEach(function (b) { (b.spots || b).forEach(function (i) { on[i] = true; }); });
    return Math.ceil(thin.filter(function (ei) { var e = game.edges[ei]; return !!e && !!on[e.a] && !!on[e.b]; }).length / 2);
  }
  function tidyOn() {
    if (route.delayedTidy && bothAI() && game.phase === 'over' && game.thin && game.thin.length && !game.endTidied) {   // (also when the last move was drawn thin: its own tidying step is replaced — the 300-seed test of 11/9 ended untidied)
      game.endTidied = true;                       // (once: a refused R does not come back)
      tidyNext = { keys: ['R', 'Z'].filter(function (k) { return route.autoAI[k]; }), ai: true, end: true };
      log('The end of the game: ' + game.thin.length + ' untidied thin curves — tidying once (Delayed tidying).');
    }
    var t = tidyNext;
    if (!t) return false;
    if (route.delayedTidy && !t.end) { tidyNext = null; return false; }   // (v315: a human's thin move too — R comes before a later move, as for the computer's)
    var o = { d0: route.d0, D: route.D, lambda: route.lambda, spotR: SPOT_R, rho: route.D * Math.SQRT2, halfStumps: route.smallDead };
    /* (v249–v250) Tried and WITHDRAWN: tidying only if the thin move left the least clearance smaller than before the
       move. Peter's 100-seed test (11/7, M on): an R was refused after move 49, the picture stayed at its tiny
       clearance, no later thin move made it smaller, and no R ran again — the picture became extreme. (It would have
       saved only 10–13 % of the R time of the 250- and 300-seed games.) */
    if (!t.keys.length) { tidyNext = null; return false; }
    /* (v253) the measurement in workers: the move's turn goes on when it is back (true meanwhile, as for a step that
       has started) */
    var g0 = game, waiting = false, now;
    var pending = measureClearance(game, o, function (cl) {
      if (!waiting) { now = cl; return; }
      if (tidyNext !== t || game !== g0 || relaying) { updateTitle(); maybeAI(); draw(); return; }   // (something else happened meanwhile)
      if (!tidyStep(t, cl)) { sayTurn(); updateTitle(); maybeAI(); draw(); }   // (v273: none needed — the status line no longer stays at "Measuring…", e.g. at the end of a game)
    });
    if (!pending) return tidyStep(t, now);
    waiting = true;
    say('Measuring the least clearance after the thin move…');
    return true;
  }
  function tidyStep(t, cl) {
    if (!(cl < route.d0)) { tidyNext = null; return false; }
    while (t.keys.length) {
      var k = t.keys.shift();
      log('Tidying after a move drawn thin: ' + LADDER_NAME[k] + ' (' + k + ') automatically, as the Room menu says.');
      relayDrawing(k === 'R' ? 'redraw' : 'fresh');
      if (relaying) return true;
    }
    tidyNext = null;
    return false;
  }
  function climbOn() {
    if (!armed || !pendingRoom || route.heroic) return;
    var a = armed.a, b = pendingRoom.b;
    if (!climb || climb.a !== a || climb.b !== b || climb.moves !== game.moves) climb = { a: a, b: b, moves: game.moves, next: 0, used: [] };
    if (climb.stopped) return;                     // (used up, or stopped with Space: a step by hand goes on, byHand)
    while (climb.next < LADDER.length) {
      var k = LADDER[climb.next];
      if (!route.autoHuman[k]) break;              // (v191: the first box not checked stops the ladder; it and the rest are offered below)
      climb.next++;
      climb.used.push(k);
      log('No room for ' + (a + 1) + ' → ' + (b + 1) + ': ' + LADDER_NAME[k] + ' (' + k + ') automatically, as the Room menu says.');
      if (k === 'M') { makeRoom(); if (roomBusy) return; continue; }
      relayDrawing(k === 'R' ? 'redraw' : 'fresh');
      if (relaying) return;
      if (!armed) { climb.stopped = true; return; }   // (Z could not lay the position out: it said why)
    }
    climb.stopped = true;
    if (!climb.used.length) return;                // (stopped at the first box: the refusal's own message offers every step)
    var rest = climb.next < LADDER.length ? '   By hand: ' + ladderOffer(climb.next) + ', each tries the move again' : roomOffer().replace(/try again$/, 'try again by hand');
    say('Still no room for ' + (a + 1) + ' → ' + (b + 1) + ', even after ' + ladderText(climb.used) + '.' + rest + '   —   or click another spot', true);
    draw();
  }
  /* Making room (M by hand, or as the first rung of the ladder — climbOn, roomWanted): in a
     worker since v137 (sprouts-room-worker.js, moves.js roomFor) — it took the page's thread for
     seconds to a minute (Peter's games of 10/1); the page stays responsive meanwhile, gray as busy,
     and Space stops it. Without workers (a page opened as a file) on the page's thread, as before. */
  var movesWorker = null, roomJob = null, routeJob = null, movesJobs = 0;   // (one worker for both, v139: sprouts-room-worker.js)
  function ensureMovesWorker() {
    if (movesWorker) return movesWorker;
    movesWorker = new Worker('sprouts-room-worker.js' + version());
    movesWorker.onmessage = function (e) {
      if (e.data.size) { jobSize(roomJob && e.data.id === roomJob.id ? roomJob : routeJob && e.data.id === routeJob.id ? routeJob : null, e.data.size); return; }
      if (roomJob && e.data.id === roomJob.id) roomJob.done(e.data.res);
      else if (routeJob && e.data.id === routeJob.id) routeJob.done(e.data.res);
    };
    movesWorker.onerror = function (e) {
      e.preventDefault();                           // (logged here, not again by the page's own handler)
      log('Script error in the room worker: ' + e.message);
      if (roomJob) roomJob.done({ fail: true, brief: ['a script error'], why: ['a script error in the worker (' + e.message + ')'] });
      if (routeJob) routeJob.fallback();
    };
    return movesWorker;
  }
  /* Watch lines for the room worker's jobs (v148, Peter's 100-spot crash of 10/2: the page died a minute
     into drawing a move and the log said nothing of what was running). The worker reports the size of
     every grid and parity search it sets up; while a job runs, every 5 s, a line says what it is, how
     long it has run, the latest search and the largest so far — the log survives a crash. */
  function sizeText(z) {
    if (z.what === 'grid') return 'grid ' + z.cells + ' cells of ' + z.cell.toFixed(1) + ' px at clearance ' + (+z.d0.toFixed(2));
    if (z.what === 'parity') return 'parity search under way on ' + z.of + ' cells of ' + z.cell.toFixed(1) + ' px, ' + z.rays + ' rays (' + (1 << z.rays) + ' states a cell)';
    return 'parity search ' + z.cells + ' cells of ' + z.of + ' × ' + (1 << z.rays) + ' = ' + z.states + ' states' + (z.over ? ' — given up: larger than the searches made anyway' : '');
  }
  function jobSize(job, z) {
    if (!job) return;
    job.last = z;
    var w = z.states || z.cells || 0;
    if (!job.peak || w > job.peakW) { job.peak = z; job.peakW = w; }
  }
  function watchJob(job, what) {
    job.t0 = Date.now(); job.what = what;
    job.watch = setInterval(function () {
      var secs = Math.round((Date.now() - job.t0) / 1000);
      if (secs % 5 || secs === job.watched) return;
      job.watched = secs;
      log('Watch (' + what + ', ' + secs + ' s): ' + (job.last ? 'now ' + sizeText(job.last) + '; largest ' + sizeText(job.peak) : 'no search reported yet') + '; ' + memoryText() + '.');
    }, 1000);
  }
  function unwatchJob(job) { if (job && job.watch) { clearInterval(job.watch); job.watch = null; } }
  /* stopped by Space: whatever it still reports is dropped — even an error from scripts it was still loading
     (v139: logged as a script error twice, the page's own handler too, without preventDefault) */
  function dropMovesWorker() {
    var w = movesWorker; movesWorker = null;
    w.onmessage = null; w.onerror = function (e) { e.preventDefault(); };
    w.terminate();
  }
  function makeRoom() {
    if (review) stopReview();                     // (v309)
    if (route.heroic) { say('Heroic mode: curves and spots are not moved locally.   R or Z: redraw' + (pendingRoom && armed ? ' and try again' : ''), true); return; }
    if (!pendingRoom || !armed) { say('Nothing is waiting for room just now.', true); return; }
    say('Making room for ' + (armed.a + 1) + ' → ' + (pendingRoom.b + 1) + '…   Space stops');
    var ar = armed, pr = pendingRoom, b = pr.b;
    var pending = { ghost: pr.ghost || null, clearance: pr.room ? pr.room.clearance : null };
    roomBusy = true; draw();
    var done = function (res) {
      unwatchJob(roomJob); roomJob = null;
      try { if (armed === ar && pendingRoom === pr) makeRoomNow(res, ar, b); }
      finally { roomBusy = false; draw(); if (!relaying) maybeAI(); }   // (a move made at once, not animated, found roomBusy still set)
    };
    if (!noWorkers) {
      try {
        var w = ensureMovesWorker();
        roomJob = { id: ++movesJobs, done: done };
        watchJob(roomJob, 'making room for ' + (ar.a + 1) + ' → ' + (b + 1));
        var msg = { id: roomJob.id, game: game, route: route, spotR: SPOT_R, job: Mk.jobOf(ar, b), spots: true, curves: true, pending: pending };
        window.__lastRoomJob = msg;                  // (v251: the last M job, kept for reproducing a slow one outside the page — Peter's 100-seed test, 11/7: M on 41 → 258 ran for minutes)
        w.postMessage(msg);
        return;
      } catch (e) { movesWorker = null; unwatchJob(roomJob); roomJob = null; log('No room worker (' + e.message + '): room is made on the page\'s own thread.'); }
    }
    requestAnimationFrame(function () {
      setTimeout(function () { done(Mk.roomFor(ar, b, true, true, pending)); }, 0);
    });
  }
  /* Space while room is being made in the worker: the job is dropped (the worker terminated); the
     move stays armed, M tries again. */
  function stopRoom() {
    if (!roomJob) return false;
    dropMovesWorker(); unwatchJob(roomJob); roomJob = null;
    roomBusy = false;
    if (climb) climb.stopped = true;               // (v152: Space stops the ladder too)
    if (ai && ai.rungs) ai.next = ai.rungs.length;
    log('Making room stopped (Space).');
    say('Making room stopped.   M tries again — or click another spot', true);
    draw();
    return true;
  }
  /* The marked route in the worker (v139): markedRoute's barrier search held the page's thread for up to
     5.7 s (headless 30-spot game, Parity vs Parity), several seconds at a stretch when the computer tried
     candidates in a row. The worker rebuilds the armed state (moves.js routeFor) and sends back the route,
     ar.why, the note and the messages, which are shown here unless `hushed` (the computer's tries). Then
     done(mr), the page still busy (routeBusy) until then; Space stops it (stopRoute). False when there is
     no worker — the caller runs markedRoute itself, as before. kind 'lower': explainMarkedNoRoom's search
     for the best way round the marks with less room instead (lowerHere; it took 99 s on the page once):
     done(low). */
  function lowerHere(ar, b) { return Rm.lowerClearance(function (d) { return trialMove(game, ar.a, b, ar.start, { marks: ar, d0: d, phase1: true }); }, route.d0 / 2); }
  function routeAsync(ar, b, hushed, done, kind) {
    kind = kind || 'route';
    if (noWorkers) return false;
    try { var w = ensureMovesWorker(); } catch (e) { movesWorker = null; log('No room worker (' + e.message + '): routes are found on the page\'s own thread.'); return false; }
    var job = Mk.jobOf(ar, b);
    job.encloseNone = !!ar.encloseNone;
    if (kind === 'thin') { job.boundary = ar.boundary; job.seedsAlike = !!ar.seedsAlike; }   // (v227: what the thin router reads besides)
    var finish = function (mr) { unwatchJob(routeJob); routeJob = null; routeBusy = false; draw(); done(mr); };
    routeJob = { id: ++movesJobs, ai: !!ai, ar: ar,
      done: function (res) {
        if (kind === 'thin') { finish(res); return; }
        if (kind === 'route') { ar.why = res.why; note = res.note; }
        if (!hushed) res.said.forEach(function (m) { say(m[0], m[1]); });
        finish(kind === 'route' ? res.mr : res.low);
      },
      fallback: function () {                       // a script error in the worker: here, as without workers
        if (kind === 'thin') { finish(thinHere(ar, b)); return; }
        if (hushed) hush++;
        try { if (kind === 'route') ar.why = null; var r = kind === 'route' ? markedRoute(ar, b) : lowerHere(ar, b); } finally { if (hushed) hush--; }
        finish(r);
      } };
    routeBusy = true; draw();
    watchJob(routeJob, (kind === 'route' ? 'the marked route ' : kind === 'thin' ? 'the move drawn thin, ' : 'a narrower way round the marks, ') + (ar.a + 1) + ' → ' + (b + 1));
    w.postMessage({ id: routeJob.id, kind: kind, game: game, route: route, spotR: SPOT_R, job: job });
    return true;
  }
  /* Space while a route is being found: the job dropped (the worker terminated). By hand the move stays
     armed (click the spot again); the computer's move is cancelled, as Space does while it thinks. */
  function stopRoute() {
    if (!routeJob) return false;
    var wasAI = routeJob.ai;
    dropMovesWorker(); unwatchJob(routeJob); routeJob = null;
    routeBusy = false;
    log('Finding a way stopped (Space).');
    if (wasAI && ai) {
      aiCancel();
      if (aiHalt) maybeAI();
      else say('Computer move cancelled — U, a move of yours, or N lets it move again; or set it to Human.', true);
    } else say('Finding a way stopped.   Click the spot again — or another spot', true);
    draw();
    return true;
  }
  /* The result of roomFor (in the worker or here) applied: the move armed again in the new drawing and
     made — or the refusal said. `ar` is the armed state the room was made for (still armed). */
  function makeRoomNow(res, ar, b) {
    var a = ar.a, g2 = res.fail ? null : res.game, start = res.start, fitted = res.fitted, what = res.what, brief = res.brief, why = res.why;
    if (!g2) {
      say('No room made for ' + (a + 1) + ' → ' + (b + 1) + (brief.length ? ': ' + brief.join('; ') : '') + '.   R or Z: redraw and try again', true,
          'No room made for ' + (a + 1) + ' → ' + (b + 1) + ': ' + why.join('; ') + ', minimum clearance ' + route.d0 + ' px.');
      roomSnapshot = false;                        // (after a redraw's retry, the redraw is its own undo step)
      roomWanted();                                // (the next rung)
      return;
    }
    /* apply: one undo step for making room and the move */
    snapshot(); roomSnapshot = true;
    game = g2;
    log('Made room for ' + (a + 1) + ' → ' + (b + 1) + ': ' + what.join(', ') + '.');
    /* re-arm A from the same side, keep the marks, and connect */
    var marks = { markedSpots: ar.markedSpots };
    var st = { from: a, pts: [start], side: null, targets: {}, planners: {}, dest: -1, loop: false };
    st.obs = R.buildObstacles(game, SPOT_R); st.an = E.analyse(game.spots, game.edges);
    updateSide(st, start);
    pendingRoom = null;
    if (!arm(st)) { draw(); return; }
    var re = armFor(game, a, armed.start, ar, armed.obs);   // the marks, found again by their spots
    if (re && re.region.key === armed.region.key) { armed.marks = re.marks; armed.arcMarks = re.arcMarks; armed.markedSpots = marks.markedSpots; }
    /* v112: and what else says how the move goes — the computer's arc, its side at B (found again in
       the new drawing), a loop round nothing (before, these were lost here) */
    if (ar.mArc) armed.mArc = ar.mArc;
    if (ar.encloseNone) armed.encloseNone = true;
    if (ar.bdir) { armed.bdir = ar.bdir; armed.bsign = ar.bsign; }
    if (ar.bside) armed.bside = arrivalSide(b, ar);
    if (ar.bsideDir) armed.bsideDir = ar.bsideDir;   // (v137: what a worker gets instead of the side test)
    if (fitted) {                                  // moving curves tried the move itself: start from that band (it fitted, round the marks too)
      var ar2 = armed;
      marksUsed = Object.keys(ar2.markedSpots).map(Number).sort(function (x, y) { return x - y; });
      armed = null;
      startRoute(a, b, G.resample(fitted, STEP), ar2.obs);
      return;
    }
    if (!armed.targets[b]) { log('Room was made, but spot ' + (b + 1) + ' is still out of reach from this side.'); explainBlocked(b); return; }   // (v152: and the next rung)
    connectTo(b);
  }

  function sayArmed() {
    var n = Object.keys(armed.targets).length, m = Object.keys(armed.markedSpots).map(Number).sort(function (x, y) { return x - y; });
    var bl = Object.keys(armed.blocked || {}).map(function (i) { return Number(i) + 1; }).sort(function (x, y) { return x - y; });
    var text = 'Click the destination spot (' + n + ' possible' + (bl.length ? '; no room for ' + bl.join(', ') : '') + ')';
    if (m.length) text += '   —   enclosing spot' + (m.length > 1 ? 's ' : ' ') + m.map(function (i) { return i + 1; }).join(', ');
    say(text + '   —   right-click marks spots to enclose   —   click just outside a spot to choose its side   —   Space cancels');
  }

  /* ---------------- marking spots to enclose ----------------

     Between the two clicks, a right-click (or Shift+click) on a spot marks it
     to be enclosed by the new curve (Peter, 9/22): the curve will separate the
     marked spots from the unmarked ones. Marking a spot marks the whole
     boundary it is on (all those spots are on the same side of any curve);
     a spot on A's own boundary is marked alone and says which arc of that
     boundary the curve should enclose. Marking again unmarks. Marked spots are
     drawn as squares. */
  function toggleMark(s) {
    var ar = armed, reg = ar.region;
    if (s < 0) return;
    if (s === ar.a) { say('Spot ' + (s + 1) + ' is the starting spot.', true); return; }
    if (reg.spots.indexOf(s) < 0) { say('Spot ' + (s + 1) + ' is not on the boundary of the region you are using.', true); return; }
    var k = -1;
    reg.boundaries.forEach(function (bd, i) { if (bd.spots.indexOf(s) >= 0) k = i; });
    if (k === ar.boundary) {                      // on A's own boundary: marks just this spot (chooses the arc)
      if (ar.arcMarks[s]) delete ar.arcMarks[s]; else ar.arcMarks[s] = true;
    } else {
      if (ar.marks[k]) delete ar.marks[k]; else ar.marks[k] = true;
    }
    ar.markedSpots = {};
    Object.keys(ar.arcMarks).forEach(function (i) { ar.markedSpots[i] = true; });
    Object.keys(ar.marks).forEach(function (i) { reg.boundaries[i].spots.forEach(function (j) { ar.markedSpots[j] = true; }); });
    sayArmed(); draw();
  }


  /* A loop from spot a back to itself around nothing, made by two clicks on a:
     start from the circle through a that has the most room (moves.js loopStart), then let the band
     settle it. `tried` (v52): the armed click, so that a loop with too little room is armed again and
     room made for it like any other move — also when no circle at all could be started (v181). */
  function loopAround(a, obs, tried) {
    var best = loopStart(game, a, obs);
    if (!best) { lastTry = tried || null; refuseForRoom(a, a, 'No room for a loop at spot ' + (a + 1) + '.', null, null); return; }
    startRoute(a, a, G.resample(best, STEP), obs, tried);
  }

  /* Second click: route from the armed start to spot b and hand over to the band. */
  function connectTo(b) {
    var ar = armed;
    marksUsed = Object.keys(ar.markedSpots).map(Number).sort(function (x, y) { return x - y; });
    if (Object.keys(ar.marks).length || Object.keys(ar.arcMarks).length || ar.encloseNone || ar.mArc) {   // (v112: as aiTry — also the computer's arc and a loop round nothing)
      ar.why = null;
      var g0 = game;
      if (routeAsync(ar, b, false, function (mr) { if (armed === ar && game === g0) connectRouted(ar, b, true, mr); })) { say('Finding a way round the marked spots…   Space stops'); return; }
      connectRouted(ar, b, true, markedRoute(ar, b));
      return;
    }
    connectRouted(ar, b, false);
  }
  /* connectTo's second half (v139: after the marked route, which may come from the worker) */
  function connectRouted(ar, b, marked, mr) {
    if (marked) {
      /* thin branch: marks the grid's router could not honour (no route, or not round the marks) — drawn thin */
      if (route.thin && (!mr ? ar.why !== 'room' : mr.plain && mr.failed)) {
        thinDraw(ar, b, function (tw) {
          note = null;
          say('The move could not be drawn even with spots as points and curves thin: ' + tw + '.', true); draw();
        });
        return;
      }
      if (!mr) {                                  // still armed, marks kept
        if (ar.why !== 'room') { draw(); return; }
        say('No way round the marked spots at the minimum clearance — looking for one with less room…');
        draw();
        roomCheck = true;
        setTimeout(function () { roomCheck = false; if (armed === ar) explainMarkedNoRoom(b); }, 30);
        return;
      }
      /* v140 (Peter): a hand move is drawn as marked or not at all. (v289, Peter 11/17: Enter's "the shortest way anyway"
         taken out — it drew another move than the one marked; with Allow thin moves on, the default, this is not
         reached: the move is drawn thin round the marks, above) */
      if (mr.plain && mr.failed) {
        say('The marks cannot be applied here: ' + String(note || 'no way round them').replace(/ — drawn the shortest way$/, '') +
            '.   Draw the curve by hand, or click another spot — or switch on Room → Allow thin moves, which always honors the marks', true);
        note = null; draw(); return;
      }
      armed = null;
      if (mr.path) { startRoute(ar.a, b, G.resample(mr.path, STEP), ar.obs, { ar: ar }); return; }
    }
    armed = null;
    if (b === ar.a) { loopAround(ar.a, ar.obs, { ar: ar }); return; }
    var B = game.spots[b], pb = [B.x, B.y];
    var path = ar.planner.pathTo(pb, ar.bside);
    if (!path) { say(ar.bside ? 'No route to spot ' + (b + 1) + ' from that side.' : 'No route found.', true); draw(); return; }
    startRoute(ar.a, b, G.resample([ar.spot].concat(path, [pb]), STEP), ar.obs, { ar: ar });
  }

  /* ---------------- freehand stroke ---------------- */

  /* `dest`: the end spot, when the caller has decided it (click-to-connect);
     otherwise the nearest eligible spot within 3·SNAP of the stroke's end. */
  function finishStroke(dest) {
    var st = stroke; stroke = null;
    var a = st.from, A = game.spots[a];
    var reject = function (msg) { say(msg, true); draw(); };
    var b = dest !== undefined ? dest : nearestSpot(st.pts[st.pts.length - 1], function (sp, i) { return i === a ? sp.deg <= 1 : sp.deg < 3; }, 3 * SNAP / view.s);   // (v293: pixels on the screen, as the spots are drawn)
    if (b < 0) return reject('End the curve near a spot with a free connection.');
    var B = game.spots[b], loop = a === b;

    /* Drop the wobble inside the two end spots, cut off any loops the stroke
       makes with itself, then pin the ends to the spot centres. */
    var pa = [A.x, A.y], pb = [B.x, B.y], lo = 0, hi = st.pts.length - 1;   // (v165: cut at the discs' edge, as strokeRoute — was 0.6·SNAP)
    while (lo <= hi && G.dist(st.pts[lo], pa) < SPOT_R) lo++;
    while (hi >= lo && G.dist(st.pts[hi], pb) < SPOT_R) hi--;
    var mid = cutSelfLoops(st.pts.slice(lo, hi + 1));
    if (loop && mid.length < 3) return reject('Too short to be a loop.');
    if (route.heroic) { heroicMove(a, b, [pa].concat(mid, [pb])); return; }   // Room → Heroic: as drawn
    var P = G.resample([pa].concat(mid, [pb]), STEP);
    if (P.length < 3) return reject('Too short.');
    startRoute(a, b, P, R.buildObstacles(game, SPOT_R));
  }

  /* Where a polyline crosses itself, drop the loop: the points between the two
     crossing segments are replaced by the crossing point. Repeated until clean. */
  function cutSelfLoops(pts) {
    for (var guard = 0; guard < 50; guard++) {
      var cut = false;
      for (var i = 1; i < pts.length && !cut; i++) {
        for (var j = i + 2; j < pts.length; j++) {
          if (G.segCross(pts[i - 1], pts[i], pts[j - 1], pts[j])) {
            var x = segIntersection(pts[i - 1], pts[i], pts[j - 1], pts[j]);
            pts = pts.slice(0, i).concat([x], pts.slice(j));
            cut = true; break;
          }
        }
      }
      if (!cut) break;
    }
    return pts;
  }

  /* ---------------- the shared pipeline: polyline -> band -> spline -> move ---------------- */
  /* A move refused for lack of room (v165, Peter 10/14: "We have to offer some actions"): the move armed
     again, M, A, R, Z offered, and the Room menu's ladder climbed (roomWanted), as finishBand does for a band
     that cannot keep the minimum clearance (v39) and a fitted curve that comes too close (v153). `clearance`
     for the room-maker (null: unknown). Without anything to arm again: the message alone. */
  function refuseForRoom(a, b, msg, detail, clearance) {
    var tr = lastTry; lastTry = null;
    if (roomSnapshot) { roomSnapshot = false; msg += ' (The drawing was changed for it, but not enough: U undoes that.)'; }
    if (tr && (tr.ar ? (armed = tr.ar) : arm(tr.st))) {
      pendingRoom = { a: a, b: b, room: { clearance: clearance } };
      refusal(msg + roomOffer() + '   —   D: draw it again   —   or click another spot', detail);
      draw();
      roomWanted();
      return;
    }
    say(msg, true, detail); draw();
  }
  /* D (v165, Peter): draw the move waiting for room again — as clicking its destination again, but in the
     drawing as it is now (armed afresh, as after A or R: retryMove), e.g. after the minimum clearance was
     lowered or a spot moved by hand. The ladder starts anew, as for a click. */
  function drawAgain() {
    if (!armed || !pendingRoom) { say('Nothing to draw again: D tries a move again after it was refused for lack of room.', true); return; }
    climb = null;
    retryMove({ a: armed.a, b: pendingRoom.b, ar: armed, region: D.region(armed.an, armed.region) }, false, true);
  }


  function startRoute(a, b, P, obs, tried) {
    lastTry = tried || null;
    var rt = makeBand(a, b, P, obs);
    if (typeof rt === 'string') {                  // (v165, Peter: offer what can be done — M, A, R, Z — and climb the ladder; a curve crossing something is not about room)
      if (/^The curve crosses/.test(rt)) { lastTry = null; say(rt, true); draw(); return; }
      return refuseForRoom(a, b, rt, null, null);
    }
    band = rt;
    say('Relaxing…');
    if (route.animate) requestAnimationFrame(animateBand); else finishBand();
  }

  function animateBand() {
    if (!band) return;
    R.advance(band, STEPS_PER_FRAME);
    draw();
    if (band.done) finishBand(); else requestAnimationFrame(animateBand);
  }

  function finishBand() {
    var bd = band, mv = bd.move;
    band = null;
    R.advance(bd, 2000);
    /* the refusal for lack of room names no pixels; the log gets them (v63) */
    var TOO_CLOSE = 'No room: the curve would come too close to something.', detail = null;
    var reject = function (msg) { say(msg, true, detail && msg.replace(TOO_CLOSE, detail)); draw(); };
    if (bd.error) return refuseForRoom(mv.a, mv.b, bd.error, null, null);   // (v165: was a bare message)
    if (bd.state.rmin < route.d0 - 1e-6) {
      var msg = TOO_CLOSE;
      detail = 'No room: the closest approach is ' + bd.state.rmin.toFixed(0) + ' px, less than the minimum clearance ' + route.d0 + '.';
      /* v39 (Peter, 9/24: 17 → 1 beside the short curve 1-17): the way was found
         but the band could not keep the minimum clearance — a refusal for lack of
         room like a destination that cannot be reached, so arm the move again and
         offer M, A, R, Z — and climb the ladder (roomWanted; v152: it goes round no
         circles, each rung is used once for the move) */
      var tr = lastTry; lastTry = null;
      if (roomSnapshot) {                         // room was made (or the drawing redrawn) for this very move, and it still does not fit
        roomSnapshot = false;                     // (what was done stays, as its own undo step)
        msg += ' (The drawing was changed for it, but not enough: U undoes that.)';
        if (detail) detail += ' (The drawing was changed for it, but not enough.)';
      }
      if (tr && (tr.ar ? (armed = tr.ar) : arm(tr.st))) {
        pendingRoom = { a: mv.a, b: mv.b, room: { clearance: bd.state.rmin } };
        refusal(msg + roomOffer() + '   —   or click another spot', detail);
        draw();
        roomWanted();
        return;
      }
      return reject(msg);
    }
    var fit = G.fitClamped(G.resample(bd.pts, STEP), bd.dirA, bd.dirB, TOL, { minPiece: 12 });
    var cert = R.certify(mv.obs, mv.ctx, fit.pieces, CERT * route.d0);
    if (!cert.ok) {
      /* v153 (Peter 10/7): a refusal for lack of room too — the move armed again, M, A, R, Z offered and the
         ladder climbed (roomWanted), as for the band's refusal above */
      var tr2 = lastTry; lastTry = null;
      var made2 = roomSnapshot; roomSnapshot = false;
      var msg2 = 'The fitted curve came too close to something.' + (made2 ? ' (The drawing was changed for it, but not enough: U undoes that.)' : '');
      var detail2 = 'The fitted curve came too close to something (clearance ' + cert.clearance.toFixed(1) + ' px, fit within ' + fit.err.toFixed(1) + ' px, ' + fit.pieces.length + ' pieces).' + (made2 ? ' (The drawing was changed for it, but not enough.)' : '');
      if (tr2 && (tr2.ar ? (armed = tr2.ar) : arm(tr2.st))) {
        pendingRoom = { a: mv.a, b: mv.b, room: { clearance: cert.clearance } };
        refusal(msg2 + roomOffer() + '   —   or click another spot', detail2);
        draw();
        roomWanted();
        return;
      }
      var again = ai ? '' : ' Try drawing it again.';   // (a curve drawn by hand: nothing armed to try again; v147: not said to the computer's moves)
      say(msg2 + again, true, detail2 + again); draw(); return;
    }

    commitMove(mv.a, mv.b, fit, fit.pieces.length + ' pieces, clearance ' + Math.min(cert.clearance, bd.state.rmin).toFixed(0) + ' px, ' + bd.iter + ' iterations');
  }

  /* The move a → b along the curve `fit` ({pieces, h}, from a's centre to b's):
     the new spot at half its length, two edges, the turn passes; logged with
     `curveInfo`. Shared by the band (finishBand) and heroic strokes. */
  function commitMove(a, b, fit, curveInfo) {
    var mv = { a: a, b: b };
    var cut = G.splitCurveAtHalf(fit), A = game.spots[mv.a], B = game.spots[mv.b];
    moveStep();                                  // (v269: room made for it, or anything else since the last move, is no undo step of its own any more)
    roomSnapshot = false; browsing = false; redoList = [];   // (v97: a move ends browsing with < >)
    var z = game.spots.length;
    game.spots.push({ x: cut.point[0], y: cut.point[1], deg: 2 });
    game.edges.push({ a: mv.a, b: z, pieces: cut.left.pieces, h: cut.left.h, player: game.player });
    game.edges.push({ a: z, b: mv.b, pieces: cut.right.pieces, h: cut.right.h, player: game.player });
    A.deg += 1; B.deg += 1;
    game.moves += 1;
    game.player = 3 - game.player;
    afterMoveMade(mv, curveInfo);
  }
  /* The bookkeeping once a move is in the game object (its spot and two curves added, the move
     counted, the turn passed): the end of the game, the log, the other computer, the turn line,
     what follows a move. Shared by commitMove and a move made in a picture drawn afresh (Z). */
  function afterMoveMade(mv, curveInfo) {
    if (!E.analyse(game.spots, game.edges).canMove) game.phase = 'over';
    pendingRoom = null; climb = null;
    var line = D.move(gameBefore(game), game, playerName(3 - game.player));   // (described by where its spot lies in the picture without it)
    if (marksUsed && marksUsed.length) line += '\n    Marked to enclose: ' + marksUsed.map(function (i) { return i + 1; }).join(', ') + '.';
    if (note) line += '\n    Note: ' + note + '.';
    line += '\n    Curve: ' + curveInfo + '.';
    line += '\n    ' + countsText().replace(/  /g, ', ') + '.';
    log(line);
    marksUsed = null;
    if (game.phase === 'over') { log(gameOverText().replace(/\s{2,}/g, ' ')); }
    if (net && !(ai && ai.remote)) {               // (v79: my move goes to the other computer; sayTurn says so)
      var desc = netDescribe(mv.a, mv.b);
      net.session.moved(game.moves - 1, desc);
      if (net.role === 1) net.log[game.moves - 1] = { x: desc.x, y: desc.y, inside: desc.inside, key: desc.key, mkey: desc.mkey };
    } else if (net && net.role === 1 && ai && ai.remote) {   // (watch trial: the guest's move, as it sent it)
      var rm = ai.remote; net.log[game.moves - 1] = { x: rm.x, y: rm.y, inside: rm.inside, key: rm.key, mkey: rm.mkey };
    }
    sayTurn(); draw();
    if (note) { statusEl.textContent += '   —   ' + note; statusEl.classList.add('warn'); note = null; }
    var committed = game.moves;
    if (ai) aiCommitted();
    if (game.moves !== committed) return;        // (v79: the other computer's move was drawn as another move and taken back in aiCommitted)
    if (thinFrom !== null) {                      // (v257: this move was drawn thin — its curves on the list)
      if (route.delayedTidy && tidyNext) { game.thin = (game.thin || []).slice(); for (var te = thinFrom; te < game.edges.length; te++) game.thin.push(te); }   // (v315: a human's too)
      thinFrom = null;
    }
    /* (v282, Peter 11/16: "Selecting it means there is an R run after every move, no matter how it is drawn. This is good
       for setting up a quick demo") Room → Thin moves in a region that trigger R: 0 (route.tidyAfter −1) — every move,
       drawn thin or not, is followed by R when the Room menu's R box is checked for whoever made it (Peter: for the
       computer by default, for a human only if checked); R's own step after a thin move is then not needed. Not in play
       over the net (Peter 11/16). */
    var mover = 3 - game.player;
    if (route.tidyAfter < 0 && !relaying && !net && game.edges.length && (isAI(mover) ? route.autoAI : route.autoHuman).R) {
      tidyNext = null; game.thin = [];
      log('R after the move (Room: thin moves in a region that trigger R: 0).');
      relayDrawing('redraw');
      if (relaying) return;
    }
    if (!relaying && tidyOn()) return;            // (thin branch: tidying first; afterRelay goes on)
    if (!relaying) { updateTitle(); maybeAI(); draw(); }   // (the title before the next computer turn begins — it is not updated while busy; the background white again if no computer moves)
  }

  /* The side a click (or a release) at p chooses at spot b: none when p is on
     the spot's disc (as drawn: lit spots are bigger) — then the shortest way. */
  function sideOfClick(b, p) {
    var B = game.spots[b];
    return G.dist(p, [B.x, B.y]) > spotRadius(b) ? sideTest(b, [p[0] - B.x, p[1] - B.y]) : null;
  }


  /* ---------------- commands ---------------- */
  /* F. When the BROWSER is in full screen (F11, or a shortcut started with
     --start-fullscreen) a page cannot leave it — there is no call for that —
     and asking for the page's own full screen on top of it only brings Chrome's
     "press and hold Esc" notice (Peter, 9/28): then F says F11 instead (v105). */
  function browserFull() { return window.matchMedia('(display-mode: fullscreen)').matches || (window.innerWidth === screen.width && window.innerHeight === screen.height); }
  function toggleFullScreen() {
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
    if (browserFull()) { say('The browser is in full screen: press F11 to leave it.', true, null, true); return; }
    document.documentElement.requestFullscreen();
  }
  function togglePolygons() { showPolygons = !showPolygons; document.getElementById('opt-poly').checked = showPolygons; draw(); }
  function toggleNumbers() { route.numbers = !route.numbers; document.getElementById('opt-numbers').checked = route.numbers; draw(); }
  function toggleTriangles() { var el = document.getElementById('opt-triangles'); el.checked = !el.checked; route.triangles = el.checked; draw(); }   // T (v132)
  function toggleDeadNumbers() { var el = document.getElementById('opt-deadnumbers'); el.checked = !el.checked; route.deadNumbers = !el.checked; draw(); }   // G (v133)
  function toggleSeedNumbers() { var el = document.getElementById('opt-seednumbers'); el.checked = !el.checked; route.seedNumbers = !el.checked; draw(); }   // / (v191)
  function toggleSmallDead() { setSmallDead(!route.smallDead); draw(); }   // H (v131)
  /* B (thin branch, Peter 10/31: "a new command that uploads the current screen image without stopping …
     also a json going with that position"): the picture as drawn now, the game as it is now (during A, R
     or Z: the picture on the screen, as Space keeps it) and the log, three files with one time stamp —
     nothing stops, any time (busy or not). */
  function saveSnapshot() {
    var st = stamp();
    log('Snapshot (B): sprouts-snap-' + st + ' .png, .json, -log.txt' + (relaying ? ' — during ' + relayWord().toLowerCase() + (relaying.st ? ', step ' + relaying.st.it : relaying.worker ? ', step ' + relaying.it : '') + ' (the picture on the screen)' : '') + '.');
    savePicture('sprouts-snap-' + st + '.png');
    saveFile('sprouts-snap-' + st + '.json', gameFileParts, 'application/json');
    whenLogReady(function () { saveFile('sprouts-snap-' + st + '-log.txt', function () { return logParts('saved'); }, 'text/plain'); });   // (v308: once the loaded games' lines are in)
  }
  function savePNG() {
    var g = glass;                                // (v223: the picture without the magnifier — B's snapshot keeps it, as on the screen)
    if (g) { glass = null; draw(); }
    savePicture('sprouts-' + stamp() + '.png');
    if (g) { glass = g; draw(); }
  }

  /* SAVING FILES (v236, Peter 11/2: his 300-seed game could not be saved — "please do make the system more robust
     with respect to saving files"). A file's contents are handed to the Blob in PIECES, never joined into one string
     first: Chrome's longest string is about 537 million characters, and the 300-seed game's JSON (the whole game with
     its 909 undo positions, indented) passed that — JSON.stringify threw "Invalid string length" and the save did
     nothing but a line in the log. Every save is logged with its size; one that fails says why in the status line. */
  function saveFile(name, parts, type) {
    var blob;
    try { blob = new Blob(parts(), { type: type }); }
    catch (e) { say('Could not save ' + name + ': ' + e.message + '.', true, null, true); return; }
    download(name, blob);
    log('Saved ' + name + ' (' + sizeText(blob.size) + ').');
  }
  function savePicture(name) {
    canvas.toBlob(function (blob) {
      if (!blob) { say('Could not save ' + name + ': the browser made no image of the drawing.', true, null, true); return; }
      download(name, blob);
      log('Saved ' + name + ' (' + sizeText(blob.size) + ').');
    }, 'image/png');
  }
  function sizeText(n) { return n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1) + ' MB'; }
  function download(name, blob) {
    var link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
  }

  /* A GAME FILE (version 3, v269): the game object — the picture, which holds the moves in the order played —, the
     routing settings, the colors, the players, the drawing area's size, the Random seed if any, and where the seeds
     and the spots added by hand first stood ("first"). No undo history: going back takes the moves off the picture
     (see the undo steps at the top), so a loaded game can be taken back and replayed as the one that saved it.
     Written without indentation, one piece to a line (a header line, then each part on a line of its own), as
     since v236. (Versions 1 and 2 held every earlier position, a line each since v236: 1.5 GB for a 500-seed game.
     They still load — of their history only the first position in play is read, for where the seeds stood.) */
  function gameParts(d) {
    var p = ['{"format":"sprouts-game","version":3'];
    ['game', 'route', 'colours', 'players', 'area', 'seed', 'first'].forEach(function (k) { if (d[k] !== undefined) p.push(',\n' + JSON.stringify(k) + ':' + JSON.stringify(d[k])); });
    p.push('\n}\n');
    return p;
  }
  function gameFileParts() {
    var sv = document.getElementById('opt-seed').value.trim(), seed = sv !== '' && isFinite(Number(sv)) ? Math.floor(Number(sv)) : undefined;   // (v238: the Random seed, if any)
    return gameParts({ game: game, route: route, colours: colours, players: players, area: { w: stage.clientWidth, h: stage.clientHeight }, seed: seed, first: firstAt });
  }
  /* A game file read line by line (v236), for one too long to be read as one string: as gameParts writes it — or wrote
     it until v266, with the undo history, a position a line: of those only the first in play is kept (firstGame). */
  /* progress(percent), if given: called as each further hundredth of the file has been read (Peter, 11/12: a 1.5 GB
     snapshot takes a while — "Loading files, 30% done"); the page gets a moment to show it each time. The bytes are
     counted here, so the text is decoded here too (a TextDecoderStream would hide them). */
  function readGameByLines(file, progress) {
    var data = null, inHistory = false, rest = [], reader = file.stream().getReader(), decoder = new TextDecoder(), got = 0, shown = -1;
    function line(s) {
      s = s.trim();
      if (!s) return;
      if (data === null) { data = JSON.parse(s.replace(/,$/, '}')); return; }               // the header line
      if (inHistory) {
        if (s === ']}') { inHistory = false; return; }
        if (!data.firstGame) { var g = JSON.parse(s.replace(/,$/, '')); if (g.phase !== 'place') data.firstGame = g; }
        return;
      }
      if (s === '"history":[') { inHistory = true; return; }
      if (s === '}') return;                         // (the end of the file)
      var piece = JSON.parse('{' + s.replace(/,$/, '') + '}');
      Object.keys(piece).forEach(function (k) { data[k] = piece[k]; });
    }
    function next() {
      return reader.read().then(function (r) {
        if (r.done) { rest.push(decoder.decode()); line(rest.join('')); return data; }
        got += r.value.byteLength;
        /* (v269) a line is put together from ITS OWN pieces of the chunks (join: a string of its own). Before, the
           chunk was added to what was left over and the whole cut at the line ends — and each line kept, unseen, the
           string it was cut from, with the start of the next line in it: measured on 200 positions of the 500-seed
           game (417 MB), 598 MB held for them; now what the file holds. */
        var segs = decoder.decode(r.value, { stream: true }).split('\n');
        for (var q = 0; q + 1 < segs.length; q++) { rest.push(segs[q]); line(rest.join('')); rest = []; }
        rest.push(segs[segs.length - 1]);
        var pc = Math.floor(100 * got / file.size);
        if (!progress || pc === shown) return next();
        shown = pc; progress(pc);
        return new Promise(function (go) { setTimeout(go, 0); }).then(next);
      });
    }
    return next();
  }
  /* the game handed over by Y (a new window) — an object, not a file */
  function gameData() {
    return { format: 'sprouts-game', version: 3, game: game, route: route, colours: colours,   // (colours: v42)
             players: players, area: { w: stage.clientWidth, h: stage.clientHeight },   // (v185, Peter: the players and the drawing area's size too)
             first: firstAt, steps: history.slice(), why: Object.assign({}, historyWhy) };   // (the undo steps as they are, the pictures since the last move too)
  }
  function saveGame() { saveFile('sprouts-' + stamp() + '.json', gameFileParts, 'application/json'); }
  function loadGame() {
    if (net) { say('No loading while connected: the other computer could not follow (Net → Leave first).', true, null, true); return; }   // (v79)
    var input = document.createElement('input');
    input.type = 'file'; input.accept = '.json,application/json';
    input.addEventListener('change', function () { if (input.files[0]) openFile(input.files[0]); });
    input.click();
  }
  /* a game file read and put in place (Load game; v243 also a file named in the page's address) */
  function openFile(file, then) {
      function use(data) {
        if (!data || data.format !== 'sprouts-game' || !data.game || !data.game.spots) { say('Not a Sprouts game file.', true, null, true); return; }
        useLoaded(data, file.name);
        if (then) then();
      }
      function fail(e) {
        say(e instanceof SyntaxError ? 'Not a JSON file (' + file.name + ', ' + sizeText(file.size) + ').' : 'Could not read ' + file.name + ' (' + sizeText(file.size) + '): ' + e.message + '.', true, null, true);
      }
      /* (v266) LINE BY LINE FIRST (v236: as the game files of v236 on are written — and a file all on one line, as
         before v236, is read whole as its first line), and only what fails that way as one string. v236–v265 asked
         for the whole text first and went line by line when that failed (v262: the 400-seed snapshot, 825 MB, came
         back from text() cut short) — but asking for 1.5 GB as one string does not fail: the page dies of it. */
      readGameByLines(file, function (pc) { statusEl.textContent = 'Loading ' + file.name + ' (' + sizeText(file.size) + '): ' + pc + '% done'; }).then(use, function () {
        file.text().then(function (text) {
          var data;
          try { data = JSON.parse(text); } catch (e) { fail(e); return; }
          use(data);
        }, fail);
      });
  }
  /* (v243, Peter 11/6: the manual's table of games links to them) index.html?game=FILE opens the page with that game
     file loaded, as File → Load game does — a file on the same site, read as a Blob, so a long one is read line by
     line too. A game between two computers then waits for N (useLoaded). */
  function loadFromAddress() {
    var q = new URLSearchParams(location.search), name = q.get('game');
    if (!name) return;
    /* (v261) index.html?game=FILE&replay: the game loaded, then View → Replay the game (the manual's "replay" links) */
    var then = q.has('replay') ? function () { whenIdle(replayCommand); } : null;
    fetch(name).then(function (r) { if (!r.ok) throw new Error('the server answered ' + r.status); return r.blob(); })
      .then(function (blob) { openFile(new File([blob], name.split('/').pop()), then); })
      .catch(function (e) { say('Could not open ' + name + ': ' + e.message + '.', true, null, true); });
  }
  /* A game file's contents put in place (Load game; v166: also the game handed over by Y, `moved`) */
  function useLoaded(data, name, moved) {
    if (review) stopReview();                     // (v309)
    game = data.game; stroke = null; band = null; armed = null; pendingRoom = null; roomSnapshot = false; aiCancel(); aiHalt = false; titleKey = null;
    if (replay) { replay = null; setReplayLabel(); }
    aiHeld = false;                               // (v240: a hold for N left by a menu change before loading — Layout, Spots, a Player — belongs to the game replaced)
    history = data.steps ? data.steps.slice() : stepsOf(game); historyWhy = data.why ? Object.assign({}, data.why) : {}; browsing = false; redoList = [];
    /* where the spots first stood: the file's record; for a file of v266 or before, its first position in play */
    var fg = data.firstGame || (data.history || []).filter(function (g) { return g.phase !== 'place'; })[0];
    firstAt = {};
    if (data.first) Object.keys(data.first).forEach(function (i) { firstAt[i] = data.first[i]; });
    else if (fg) fg.spots.forEach(function (s, i) { firstAt[i] = [s.x, s.y, fg.W0, fg.H0]; });
    if (data.route) applySettings(data.route);
    if (data.colours) applyColours(data.colours);
    if (game.rules) document.getElementById('opt-rules').value = game.rules;
    if (!moved && data.players) applyPlayers(data.players);   // (v185: before, the players were not saved)
    resizeCanvas(); sayTurn();
    if (moved) return;                            // (the caller goes on: the menus, the log, then the computer)
    statusEl.textContent += '   —   loaded ' + name;
    logLoaded(name);
    if (data.players) log('Players from the file: ' + [1, 2].map(function (p) { return 'Player ' + p + ' (' + playerName(p) + ') ' + playerText(p); }).join(', ') + '.');
    /* (v185) the drawing area's size saved with it, as Game → Size sets it (in a tab: inside the window) */
    if (data.area && data.area.w > 0 && data.area.h > 0 && (data.area.w !== stage.clientWidth || data.area.h !== stage.clientHeight)) { sizeKeepsGame = true; applySize(Math.round(data.area.w), Math.round(data.area.h)); }   // (the loaded game is kept, not laid out afresh)
    seedsLoaded = true; document.getElementById('opt-spots').value = Object.keys(originalSpots()).length;   // (v196: N starts a new game from the file's seeds; the Spots field shows their number)
    /* v205 (Peter 10/23): a game loaded in play between two computers used to start
       moving the moment it was loaded, leaving no chance to look at the position. It
       waits instead, and N starts it FROM THE POSITION AS LOADED. (In that one state N
       does not make a new game from the file's seeds, as it does otherwise: there is a
       game in progress to get on with, and the seeds are a key press away after it.)
       v239 (Peter 11/2): also a game loaded BEFORE its first move — N then plays it from the file's seeds as they are
       (before, it started at once; with a seed set, N would have laid out new seeds by the Layout menu). */
    if (bothAI() && game.phase === 'play') {
      aiHalt = true; loadedWaiting = history.length;
      log('Loaded in play, both players computers: waiting — N goes on from this position.');
    }
    /* (v238) the random generator started afresh, as N starts it after laying out the seeds — so a loaded game plays
       the same every time, and a file saved at the start of a seeded game replays N's game. The file's own seed, if it
       has one (saved since v238), is put in Game → Random seed first. */
    if (typeof data.seed === 'number' && isFinite(data.seed)) document.getElementById('opt-seed').value = String(data.seed);
    var sd = reseed();
    if (sd !== null) log('Random seed ' + sd + (typeof data.seed === 'number' ? ' (from the file)' : '') + ': the generator starts afresh.');
    maybeAI();
  }
  /* (v269, Peter 11/12: "can we just omit that and only generate it when we need it for downloading?") THE MOVES OF A
     LOADED GAME ARE NOT WRITTEN INTO THE LOG ON LOADING: a line for every move is worked out from the position before it
     (90 ms a move in his 500-seed game). On loading only the first line is logged; the game as loaded is set aside as
     text, and its lines go in under that first line, with its time. */
  /* (v308, Peter 12/2: Replay of the loaded 800-seed game froze the page for four minutes — 2,034 moves described at
     once, 0.14 s each) THE LINES ARE MADE IN THE BACKGROUND, from the moment of loading: sprouts-log-worker.js
     (describe.js gameLines), the steps shared among as many workers as the Workers menu says, and put in at their
     place in the log (under the first line, with its time) whenever they are ready. Nothing waits for them but what
     needs the whole log: saving it (Save log, a snapshot's log file) and handing it to a new window (Y) — whenLogReady.
     A new game, another file or a replay no longer waits: the lines still go in at their place. Without workers (a
     page opened as a file) they are made on the page's thread when they are needed, as before. */
  var logPending = [];   // { at: where in logLines, t: the time of loading, game (text), n: its steps, lines (when made), done, jobs }
  function logLoaded(name) {
    if (game.phase === 'place') { log('Loaded ' + name + ': ' + game.spots.length + ' spots placed so far.'); return; }
    log('Loaded ' + name + ': started with ' + (game.spots.length - game.moves - (game.added || 0)) + ' spots, ' + rulesName(game.rules) + '. The game so far:');
    var item = { at: logLines.length, t: new Date().toTimeString().slice(0, 8), game: JSON.stringify(game), n: game.moves + (game.added || 0), lines: null, done: 0, names: { 1: playerName(1), 2: playerName(2) } };
    logPending.push(item);
    if (game.phase === 'over') log(gameOverText().replace(/\s{2,}/g, ' '));
    linesInWorkers(item);
  }
  function linesInWorkers(item) {
    if (noWorkers || typeof Worker === 'undefined' || location.protocol === 'file:') return;
    var k = Math.max(1, Math.min(poolSize() || 1, Math.ceil(item.n / 20))), parts = new Array(k), left = k;
    item.jobs = [];
    for (var w = 0; w < k; w++) (function (w) {
      var from = Math.floor(w * item.n / k), to = Math.floor((w + 1) * item.n / k), wk, got = 0;
      try { wk = new Worker('sprouts-log-worker.js' + version()); } catch (e) { item.jobs.forEach(function (j) { j.terminate(); }); item.jobs = null; return; }
      item.jobs.push(wk);
      wk.onmessage = function (e) {
        if (e.data.done !== undefined) { item.done += e.data.done - got; got = e.data.done; return; }
        parts[w] = e.data.lines; item.done += (to - from) - got; got = to - from; wk.terminate();
        if (--left === 0 && logPending.indexOf(item) >= 0) { item.lines = [].concat.apply([], parts); item.jobs = null; flushLog(); }
      };
      wk.onerror = function (e) { e.preventDefault(); log('Script error in the log worker (' + e.message + '): the loaded game\'s moves are written on the page\'s thread when needed.'); if (item.jobs) item.jobs.forEach(function (j) { j.terminate(); }); item.jobs = null; };
      wk.postMessage({ id: w, game: item.game, from: from, to: to, names: item.names });
    })(w);
  }
  /* the lines that are ready put in at their place (the later items' places moved down by as many lines) */
  var logWaiters = [];
  function flushLog() {
    for (var i = 0; i < logPending.length; i++) {
      var p = logPending[i];
      if (!p.lines) continue;
      var out = [];
      p.lines.forEach(function (ln) { ln.split('\n').forEach(function (l, j) { out.push((j ? '         ' : p.t + ' ') + l); }); });
      logLines = logLines.slice(0, p.at).concat(out, logLines.slice(p.at));
      if (areaLogAt >= p.at) areaLogAt += out.length;
      logPending.forEach(function (o) { if (o !== p && o.at >= p.at) o.at += out.length; });
      logPending.splice(i--, 1);
      logDirty = true;
    }
    if (!logPending.length) { var ws = logWaiters; logWaiters = []; ws.forEach(function (f) { f(); }); }
  }
  /* then(): when every loaded game's lines are in the log. Those still being made in workers are waited for (the status
     line counts them); those with no workers are made here and now */
  function whenLogReady(then) {
    logPending.forEach(function (p) { if (!p.lines && !p.jobs) p.lines = D.gameLines(JSON.parse(p.game), 0, p.n, p.names); });
    flushLog();
    if (!logPending.length) { then(); return; }
    logWaiters.push(then);
    var tick = function () {
      if (!logPending.length) return;
      var n = 0, d = 0; logPending.forEach(function (p) { n += p.n; d += Math.min(p.done, p.n); });
      say('Writing the loaded game\'s moves into the log (' + d + ' of ' + n + ')… — what was asked for follows when they are done');
      setTimeout(tick, 1000);
    };
    tick();
  }

  function logParts() {                          // (v308: callers make sure the loaded games' lines are in — whenLogReady)
    var p = ['Sprouts log — ' + document.getElementById('app-version').textContent + ', saved ' + new Date().toString() + '\n\n'];
    logLines.forEach(function (l) { p.push(l, '\n'); });
    return p;
  }
  function saveLog() { whenLogReady(function () { saveFile('sprouts-log-' + stamp() + '.txt', logParts, 'text/plain'); }); }
  function savePreviousLog() {
    if (!previousLog) { say('No log of an earlier session is kept in this browser.', true); return; }
    saveFile('sprouts-log-previous-session-' + stamp() + '.txt', function () { return [previousLog]; }, 'text/plain');
  }
  /* (v323, Peter 12/12) FILE → SAVE THE MOVES AS TEXT: a record of the game — the players, then the moves actually in it,
     in order ("a -> b enclosing x, y-z", describe.js recordLines; a move undone is not in the game, so not in the record;
     a spot added by hand has a line of its own), and how it ended or whose turn it is. Nothing is asked or checked. Each
     move's line needs the position before and after it (0.1 s a move in a large game), so the lines are made in
     workers, as the log's (sprouts-log-worker.js); without workers on the page. */
  function playerLine(p) { return playerName(p) + ': ' + (players[p].name || playerText(p)); }
  function whoName(p) { return players[p].name ? playerName(p) + ' (' + players[p].name + ')' : playerName(p); }
  function saveMoves() {
    if (game.phase === 'place' || !(game.moves + (game.added || 0))) { say('There are no moves to save yet.', true, null, true); return; }
    var g = JSON.parse(JSON.stringify(game)), n = g.moves + (g.added || 0), name = 'sprouts-moves-' + stamp() + '.txt';
    var n0 = g.spots.length - g.moves - (g.added || 0), mine = {}, i;
    for (i = 0; i + 1 < g.edges.length; i += 2) if (g.edges[i].b === g.edges[i + 1].a) mine[g.edges[i].b] = i;
    var head = ['Sprouts — ' + n0 + ' seed' + (n0 === 1 ? '' : 's') + ', ' + rulesName(g.rules) + ' (' + document.getElementById('app-version').textContent + ', ' + new Date().toDateString() + ')',
                playerLine(1), playerLine(2)];
    var tail = g.phase === 'over'
      ? (g.rules === 'misere' ? whoName(g.player) + ' wins (misère): ' + whoName(3 - g.player) + ' made the last move' : whoName(3 - g.player) + ' wins: ' + whoName(g.player) + ' cannot move') + ', after ' + g.moves + ' moves.'
      : 'Game in progress after ' + g.moves + ' moves: ' + whoName(g.player) + ' to move.';
    var finish = function (lines) {
      var out = head.slice(), mv = 0;
      lines.forEach(function (l, k) {
        if (/^spot /.test(l)) { out.push('   ' + l.charAt(0).toUpperCase() + l.slice(1) + '.'); return; }
        var e = g.edges[2 * mv++];
        out.push(mv + '. ' + l + (e && e.player ? '   (' + playerName(e.player) + ')' : ''));
      });
      out.push(tail);
      saveFile(name, function () { return [out.join('\n') + '\n']; }, 'text/plain');
    };
    if (noWorkers || typeof Worker === 'undefined' || location.protocol === 'file:') { finish(D.recordLines(g, 0, n)); return; }
    var k = Math.max(1, Math.min(poolSize() || 1, Math.ceil(n / 20))), parts = new Array(k), left = k, done = 0, text = JSON.stringify(g), t0 = Date.now();
    for (var w = 0; w < k; w++) (function (w) {
      var from = Math.floor(w * n / k), to = Math.floor((w + 1) * n / k), wk = new Worker('sprouts-log-worker.js' + version()), got = 0;
      wk.onmessage = function (e) {
        if (e.data.done !== undefined) { done += e.data.done - got; got = e.data.done; if (Date.now() - t0 > 1000) say('Writing the moves (' + done + ' of ' + n + ')…'); return; }
        done += (to - from) - got; parts[w] = e.data.lines; wk.terminate();
        if (--left === 0) { finish([].concat.apply([], parts)); if (Date.now() - t0 > 1000) sayTurn(); }
      };
      wk.onerror = function (e) { e.preventDefault(); log('Script error in the log worker (' + e.message + ').'); say('Could not save the moves: a script error (see the log).', true, null, true); };
      wk.postMessage({ id: w, game: text, from: from, to: to, record: true });
    })(w);
  }
  function savePosition() { saveFile('sprouts-position-' + stamp() + '.txt', function () { return [D.position(game, playerName) + '\n']; }, 'text/plain'); }

  /* The Settings saved with a game, put back on the sliders and switches (v28,
     Peter 9/23: a loaded game should replay exactly as it was played). The
     sliders' own input handlers set `route`, so the menu and `route` agree. */
  function applySettings(r) {
    function set(id, v) { var el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('input')); }
    if (typeof r.d0 === 'number') set('opt-d0', r.d0);
    if (typeof r.D === 'number') set('opt-D', r.D);
    if (typeof r.lambda === 'number' && r.lambda > 0) set('opt-lambda', Math.log10(r.lambda));
    if (typeof r.spotScale === 'number') set('opt-spotsize', r.spotScale);
    if (typeof r.lineScale === 'number') set('opt-linewidth', r.lineScale);
    if (typeof r.numberScale === 'number') set('opt-numbersize', r.numberScale);
    if (typeof r.glassSize === 'number') set('opt-glasssize', r.glassSize);   // (v223)
    if (typeof r.glassMag === 'number' && r.glassMag > 0) set('opt-glassmag', Math.log10(r.glassMag));
    if (typeof r.reviewMs === 'number') set('opt-reviewms', r.reviewMs);   // (v309)
    if (typeof r.animate === 'boolean') { document.getElementById('opt-animate').checked = r.animate; route.animate = r.animate; }
    if (typeof r.click === 'boolean') { document.getElementById('opt-click').checked = r.click; route.click = r.click; }
    if (typeof r.numbers === 'boolean') { document.getElementById('opt-numbers').checked = r.numbers; route.numbers = r.numbers; }   // (v244)
    if (typeof r.deadNumbers === 'boolean') { document.getElementById('opt-deadnumbers').checked = !r.deadNumbers; route.deadNumbers = r.deadNumbers; }
    if (typeof r.seedNumbers === 'boolean') { document.getElementById('opt-seednumbers').checked = !r.seedNumbers; route.seedNumbers = r.seedNumbers; }
    if (typeof r.smallDead === 'boolean') setSmallDead(r.smallDead);
    if (typeof r.markStopped === 'boolean') { document.getElementById('opt-markstopped').checked = r.markStopped; route.markStopped = r.markStopped; }
    if (typeof r.triangles === 'boolean') { document.getElementById('opt-triangles').checked = r.triangles; route.triangles = r.triangles; }
    /* the Room menu's eight boxes (v152); a file from before has Shift spots / curves automatically, which were M for both */
    var oldM = typeof r.shiftSpots === 'boolean' || typeof r.shiftCurves === 'boolean' ? r.shiftSpots === true || r.shiftCurves === true : null;
    ['autoHuman', 'autoAI'].forEach(function (set) {
      LADDER.forEach(function (k) {
        if (r[set] && typeof r[set][k] === 'boolean') route[set][k] = r[set][k];
        else if (k === 'M' && oldM !== null) route[set].M = oldM;
      });
    });
    setHeroic(r.heroic === true, true);           // (also shows the boxes)
    if (typeof r.tidyAfter === 'number') setTidyAfter(r.tidyAfter);   // (v277)
    else if (typeof r.delayedTidy === 'boolean') setTidyAfter(r.delayedTidy ? 1 : 0);   // (v257–v276: the checkbox)
    if (typeof r.keepSeeds === 'boolean') { route.keepSeeds = r.keepSeeds; document.getElementById('opt-keepseeds').checked = r.keepSeeds; }   // (v218; a file from before keeps the present choice)
    if (typeof r.rFill === 'boolean') { route.rFill = r.rFill; document.getElementById('opt-rspread').checked = r.rFill; }   // (v221: rFill — files of v211–v220 have rSpread, which meant less and was off in all of them: ignored, the present choice kept)
    if (typeof r.thin === 'boolean') { route.thin = r.thin; document.getElementById('opt-thin').checked = r.thin; }   // (thin branch; likewise)
  }
  function stamp() { return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19); }

  var commands = { 'cmd-new': newOrStart, 'cmd-exit': exitPage, 'cmd-undo': undo,
                   'cmd-png': savePNG, 'cmd-snap': saveSnapshot, 'cmd-save': saveGame, 'cmd-load': loadGame, 'cmd-replay': replayCommand, 'cmd-review': reviewCommand,
                   'cmd-log': saveLog, 'cmd-log-prev': savePreviousLog, 'cmd-position': savePosition, 'cmd-moves': saveMoves, 'cmd-area': function () { sayArea(); } };   // (cmd-area: v156, View → Size of the drawing area, as Q)
  /* (v236) Saving goes any time, busy or not, as B always did — it changes nothing; the other commands wait
     while the drawing is busy and now SAY so (before, the click did nothing, silently). */
  var anyTime = { 'cmd-moves': 1, 'cmd-replay': 1, 'cmd-review': 1, 'cmd-png': 1, 'cmd-snap': 1, 'cmd-save': 1, 'cmd-log': 1, 'cmd-log-prev': 1, 'cmd-position': 1 };
  Object.keys(commands).forEach(function (id) {
    document.getElementById(id).addEventListener('click', function () {
      closeMenus();
      if (review && !{ 'cmd-review': 1, 'cmd-png': 1, 'cmd-snap': 1, 'cmd-log': 1, 'cmd-log-prev': 1, 'cmd-area': 1 }[id]) stopReview();   // (v309: what acts on the game acts on the step reached)
      if (anyTime[id] || !(relaying || roomBusy || routeBusy)) commands[id]();
      else say('Busy (' + busyWith() + '): try again when that is finished.', true, null, true);
    });
  });
  /* Help (v142): the keyboard list any time; the guides open in a new tab (target=_blank), the menu closes */
  document.getElementById('cmd-keys').addEventListener('click', function () { closeMenus(); keysOverlay.hidden = false; });
  document.getElementById('cmd-insideout').addEventListener('click', function () { closeMenus(); turnInsideOut(); });
  document.querySelectorAll('.menu-panel a.item').forEach(function (a) { a.addEventListener('click', closeMenus); });

  /* v102 (Peter): before the first move, a change of Layout or Spots in the Game
     menu shows at once (a new game laid out the new way; a computer that moves
     first still waits for N). Spots does not matter for Place by hand. Not
     while connected, nor while a field is half typed (no valid number). */
  function previewLayout(spotsChanged) {
    if (net || game.moves > 0 || relaying || band || roomBusy || routeBusy) return;
    var layout = document.getElementById('opt-layout').value, n = Math.floor(Number(document.getElementById('opt-spots').value));
    if (layout === 'manual' ? spotsChanged : !(n >= 1)) return;
    newGame(undefined, true);
  }
  document.getElementById('opt-layout').addEventListener('change', function () { if (this.value !== 'manual') lastLayout = this.value; previewLayout(false); });
  document.getElementById('opt-spots').addEventListener('input', function () { previewLayout(true); });

  /* ---------------- Game → Size of the drawing area (v162, Peter 10/14) ----------------
     The drawing area made W x H. The window is resized so that the drawing area comes out that size
     (window.resizeTo with the window's frame and the two bars added; Chrome allows it for a window of the
     page's own — an app window, as from Peter's desktop shortcut — and refuses it in an ordinary tab:
     checked in Chromium both ways). If the window did not change (refused, or the browser's own full screen),
     the drawing area itself is given the size inside the window (`fixedArea`, centered, the page's dark
     background around it); resizing the window by hand then lets the area fill the window again. The
     window stays resizable either way. Max square: the largest square the screen has room for (the window's,
     where it cannot be resized). Full screen: as F. Before the first move the spots are laid out afresh for
     the new size (previewLayout); later the picture is only scaled, as by any resize. */
  var fixedArea = null, sizing = false, sizeKeepsGame = false, sizeQuiet = false, sizeSaid = null, sizeShaped = null;   // (sizeShaped, v302: the size asked for when the game's shape made it another)   // (sizeQuiet, v170: Y's own resize names no refusal)   // (sizeKeepsGame, v166: Y's resize lays out nothing afresh)
  var sizeW = document.getElementById('opt-width'), sizeH = document.getElementById('opt-height'), statusbarEl = document.getElementById('statusbar');
  function showSize() {
    if (document.activeElement === sizeW || document.activeElement === sizeH) return;   // (not while one is being typed in)
    var d = drawnArea(); sizeW.value = d[0]; sizeH.value = d[1];
  }
  function setFixed(w, h) {
    fixedArea = w ? { w: w, h: h } : null;
    stage.style.flex = w ? '0 0 auto' : ''; stage.style.width = w ? w + 'px' : ''; stage.style.height = w ? h + 'px' : '';
    stage.style.margin = w ? '0 auto' : '';
  }
  /* whether a new size lays the game out afresh (sized → previewLayout: the same conditions) */
  function willLayOut() {
    if (sizeKeepsGame || net || game.moves > 0 || relaying || band || roomBusy || routeBusy) return false;
    var layout = document.getElementById('opt-layout').value, n = Math.floor(Number(document.getElementById('opt-spots').value));
    return layout !== 'manual' && n >= 1;
  }
  /* the largest area of the game's shape (W0 x H0) inside w x h, in whole pixels */
  function shapeIn(w, h) {
    var s = Math.min(w / game.W0, h / game.H0);
    return [Math.max(1, Math.min(w, Math.round(game.W0 * s))), Math.max(1, Math.min(h, Math.round(game.H0 * s)))];
  }
  function windowRoom() { return { w: window.innerWidth, h: window.innerHeight - menubar.offsetHeight - statusbarEl.offsetHeight }; }
  function applySize(w, h, square) {
    closeMenus();                                 // (like the menus' other commands)
    if (document.fullscreenElement) {             // the page's own full screen is left first
      document.addEventListener('fullscreenchange', function again() { document.removeEventListener('fullscreenchange', again); applySize(w, h, square); });
      document.exitFullscreen(); return;
    }
    setFixed(0);
    var dW = window.outerWidth - stage.clientWidth, dH = window.outerHeight - stage.clientHeight;
    var maxW = screen.availWidth - dW, maxH = screen.availHeight - dH;
    /* (v302, Peter 11/20: the drawing area is where curves can be drawn, and gray beside it "means something did
       not go as intended") when no new layout follows — moves made, a game loaded or carried over by Y, spots
       placed by hand — the game's shape is fixed, and the size asked for becomes the largest area of that shape
       inside it (Max square: inside the screen), so no gray is left beside the picture */
    var kept = !willLayOut(), asked = w + ' x ' + h;
    if (square) { if (kept) { w = maxW; h = maxH; } else w = h = Math.min(maxW, maxH); }
    if (kept) { var f = shapeIn(w, h); w = f[0]; h = f[1]; }
    var tw = Math.min(w, maxW), th = Math.min(h, maxH), before = [window.outerWidth, window.outerHeight];
    if (kept) { f = shapeIn(tw, th); tw = f[0]; th = f[1]; }
    sizeShaped = kept && !square && asked !== w + ' x ' + h ? asked : null;
    sizing = true;
    var x = Math.max(screen.availLeft || 0, Math.min(window.screenX, (screen.availLeft || 0) + screen.availWidth - (tw + dW)));
    var y = Math.max(screen.availTop || 0, Math.min(window.screenY, (screen.availTop || 0) + screen.availHeight - (th + dH)));
    if (x !== window.screenX || y !== window.screenY) window.moveTo(x, y);
    window.resizeTo(tw + dW, th + dH);
    afterResize(function () {
      if (window.outerWidth === before[0] && window.outerHeight === before[1] && (stage.clientWidth !== tw || stage.clientHeight !== th)) {
        var room = windowRoom();                  // refused: the size inside the window
        if (square && !kept) w = h = Math.min(room.w, room.h);
        tw = Math.min(w, room.w); th = Math.min(h, room.h);
        if (kept) { f = shapeIn(tw, th); tw = f[0]; th = f[1]; }
        setFixed(tw, th);
      } else if (stage.clientWidth !== tw || stage.clientHeight !== th) {   // resized, but the frame came out a pixel or so other than measured: once more by the difference
        window.resizeTo(window.outerWidth + tw - stage.clientWidth, window.outerHeight + th - stage.clientHeight);
        afterResize(function () { sized(w, h, tw, th); }); return;
      }
      sized(w, h, tw, th);
    });
  }
  /* the window's resizing takes effect asynchronously: done when no resize event has come for two frames
     in a row after the first one, or when none came at all within the first few frames (refused) */
  function afterResize(then) {
    var quiet = 0, seen = false, frames = 0;
    function onResize() { seen = true; quiet = 0; }
    window.addEventListener('resize', onResize);
    (function tick() {
      frames++; quiet++;
      if ((seen && quiet > 2) || (!seen && frames > 30)) { window.removeEventListener('resize', onResize); sizing = false; then(); return; }
      requestAnimationFrame(tick);
    })();
  }
  function sized(w, h, tw, th) {
    var a = stage.clientWidth, b = stage.clientHeight;
    var short = a < w || b < h;
    log('Size: ' + w + ' x ' + h + ' asked, drawing area ' + a + ' x ' + b + (fixedArea ? ' (inside the window: ' + whyFixed() + ')' : ' (window resized)') + '.' +
        '   Window ' + window.outerWidth + ' x ' + window.outerHeight + ' at ' + window.screenX + ', ' + window.screenY + '; screen room ' + screen.availWidth + ' x ' + screen.availHeight +
        '; display mode ' + (['browser', 'standalone', 'minimal-ui', 'fullscreen'].filter(function (m) { return window.matchMedia('(display-mode: ' + m + ')').matches; })[0] || '?') + '.');
    showSize();
    if (sizeKeepsGame) sizeKeepsGame = false; else previewLayout(false);
    var quiet = sizeQuiet; sizeQuiet = false;
    /* said after the new layout's turn message and the resize's own "Drawing area is …" (the ResizeObserver
       reports in the frame after the change), so that it is what stays on the status line */
    requestAnimationFrame(function () { requestAnimationFrame(function () {
      var shaped = sizeShaped; sizeShaped = null;
      say(areaText() + (shaped ? '   —   the game\'s shape inside the ' + shaped + ' asked for' : '') + (short ? '   —   ' + w + ' x ' + h + ' does not fit: this is the most there is room for' + (fixedArea ? ' in this window' : ' on this screen') : '') +
          (fixedArea && !quiet ? '   —   the window could not be resized: ' + whyFixed() : ''), short || (!!fixedArea && !quiet), null, true);
      sizeSaid = statusEl.textContent;            // (v291: a later resize replaces it — see the ResizeObserver)
    }); });
  }
  /* Why the browser refused to resize the window (v163, Peter 10/14: his game ran in an ordinary tab, opened by
     an internet shortcut). Chrome resizes only a window of the page's own — an app window, whose display mode
     is 'standalone' (a tab's is 'browser'; window.toolbar.visible is true in both: checked in Chromium) — and
     not one in full screen or maximized. */
  function whyFixed() {
    if (browserFull()) return 'Chrome is in full screen (F11 leaves it)';
    if (!ownWindow()) return 'in a browser tab only App mode (Y) allows that';
    if (window.outerWidth >= screen.availWidth && window.outerHeight >= screen.availHeight) return 'the window is maximized (restore it first)';
    return 'the browser refused';
  }
  window.addEventListener('resize', function () { if (!sizing && fixedArea) setFixed(0); });   // (the window resized by hand: the drawing area fills it again)
  /* (v304, Peter 11/30: "In app mode, when I resize the window … before a game has started the shape of the drawing
     window is preserved. … the drawing field fills the available space") the window resized by hand before the first
     move: the spots are laid out afresh in all of it, as Drawing area size does (willLayOut, previewLayout) — once the
     resizing has come to rest (the area unchanged for two frames in a row: a drag resizes many times), and not for a
     loaded game or one carried over by Y (its seeds are the file's), nor while a computer thinks about the first move */
  var refitting = false;
  function refitWanted() {
    return !sizing && !fixedArea && !seedsLoaded && !ai && game.phase === 'play' && willLayOut() &&
           (stage.clientWidth !== game.W0 || stage.clientHeight !== game.H0);
  }
  function refitLater() {
    if (refitting || !refitWanted()) return;
    refitting = true;
    var last = null, same = 0;
    (function tick() {
      var now = stage.clientWidth + ' x ' + stage.clientHeight;
      same = now === last ? same + 1 : 0; last = now;
      if (same < 2) { requestAnimationFrame(tick); return; }
      refitting = false;
      if (refitWanted()) previewLayout(false);
    })();
  }
  function sizeFromFields() {
    var w = Math.round(Number(sizeW.value)), h = Math.round(Number(sizeH.value));
    if (!(w >= 1 && h >= 1)) { say('Width and height must be whole numbers of pixels.', true, null, true); return; }
    sizeW.blur(); sizeH.blur(); applySize(w, h);
  }
  [sizeW, sizeH].forEach(function (f) { f.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); sizeFromFields(); } }); });
  document.getElementById('cmd-size-set').addEventListener('click', sizeFromFields);
  [['cmd-size-1090', 1090, 607], ['cmd-size-1280', 1280, 742], ['cmd-size-1024', 1024, 1024], ['cmd-size-512', 512, 512]].forEach(function (s) {
    document.getElementById(s[0]).addEventListener('click', function () { sizeW.value = s[1]; sizeH.value = s[2]; applySize(s[1], s[2]); });
  });
  document.getElementById('cmd-size-square').addEventListener('click', function () { applySize(0, 0, true); });
  document.getElementById('cmd-size-full').addEventListener('click', function () {
    closeMenus(); setFixed(0);
    if (!document.fullscreenElement && !browserFull()) document.documentElement.requestFullscreen();
  });
  showSize();

  /* Digit keys (Peter, 9/24, v49): 1 … 9 start a new game with that many spots in the Game menu's
     layout (v62, Peter 9/26; before: always a circle), and set its Spots, so N repeats it; 0 (v61; was
     10) a blank window — spots placed by clicking, Enter or N starts. v127 (Peter): 0 sets the menu's
     Layout to Place by hand, and a digit with Place by hand in the menu goes back to the layout used
     before it (Ellipse if none). */
  var lastLayout = 'ellipse';
  function quickGame(n) {
    var sel = document.getElementById('opt-layout');
    if (!n) { if (sel.value !== 'manual') lastLayout = sel.value; sel.value = 'manual'; newGame('manual', false, true); return; }
    if (sel.value === 'manual') sel.value = lastLayout;
    document.getElementById('opt-spots').value = n;
    newGame(undefined, false, true);
  }
  /* N and Game → New game (v127, Peter): while spots are being placed by hand, they start the game
     from those spots (as Enter does); otherwise a new game. */
  /* v205: a loaded game that is waiting (see useLoaded) goes on from where it is — only that: loadedWaiting is the
     history's length when it was loaded (v230, Peter 11/1: after Space had stopped a game between two computers, N
     "simply restarted the game from where it was at the time, not at the beginning" — any stop counted as loaded) */
  var loadedWaiting = null;
  function newOrStart() {
    if (aiHalt && bothAI() && game.phase === 'play' && loadedWaiting === history.length) {   // (v239: also at move 0)
      aiHalt = false; aiHeld = false; loadedWaiting = null; log('Went on from the loaded position (N).'); maybeAI(); return;   // (aiHeld, v240: this N starts it)
    }
    loadedWaiting = null;
    if (game.phase === 'place') startPlay(); else newGame();
  }
  /* X (v99, Peter): close the page. A browser lets a page close itself only
     when the tab was opened straight at it (a desktop shortcut, a link that
     opens a new tab — one entry in its history); otherwise it silently
     refuses, and the status line says what to do instead. */
  function exitPage() {
    if (net) netLeave();
    window.close();
    setTimeout(function () { say('The browser does not let the page close itself here: close the tab with Ctrl+W (or the window with Alt+F4).', true, null, true); }, 300);
  }
  /* K and ? (v142, Peter): the keyboard commands, an overlay on the drawing (index.html
     #keys-overlay); Space or K / ? again closes it. The drawing and whatever runs behind are untouched. */
  var keysOverlay = document.getElementById('keys-overlay');
  function toggleKeys() { keysOverlay.hidden = !keysOverlay.hidden; }
  var keys = { x: exitPage, '<': stepBack, '>': stepForward, arrowleft: stepBack, arrowright: stepForward, n: newOrStart,   // (v288, Peter 11/17: ← and → as < and >)
             u: undo, f: toggleFullScreen, c: togglePolygons, s: toggleNumbers, h: toggleSmallDead, t: toggleTriangles, g: toggleDeadNumbers, '/': toggleSeedNumbers, q: function () { sayArea(); }, y: openOwnWindow, enter: function () { if (game.phase === 'place') startPlay(); }, m: function () { byHand('M'); makeRoom(); }, d: drawAgain, a: toggleKeepSeeds, r: function () { byHand('R'); relayDrawing('redraw'); }, z: function () { byHand('Z'); relayDrawing('fresh'); }, i: turnInsideOut, o: toggleRegions, '?': askHint };
  for (var dk = 0; dk <= 9; dk++) keys[String(dk)] = quickGame.bind(null, dk);
  document.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    var tag = e.target.tagName;
    if (tag === 'SELECT' || (tag === 'INPUT' && /^(text|number)$/.test(e.target.type))) return;   // (v158: only fields that take typing — after a checkbox or slider was clicked the keys work)
    var k = e.key.toLowerCase();
    if (k === 'k') { e.preventDefault(); closeMenus(); toggleKeys(); return; }   // (v142) any time, busy or not; (v324: ? is the hint now)
    if (k === 'b' && keysOverlay.hidden) { e.preventDefault(); saveSnapshot(); return; }   // (thin branch) any time, busy or not
    if (k === 'p' && keysOverlay.hidden) { e.preventDefault(); closeMenus(); savePNG(); return; }   // (v236) likewise
    if (!keysOverlay.hidden) return;              // while the list is shown, the other keys wait (Space closes it, above)
    if (relaying || roomBusy || routeBusy) return;   // (the space bar is handled above; roomBusy, routeBusy: in a worker, v137, v139)
    if ((k === 'arrowleft' || k === 'arrowright') && tag === 'INPUT' && e.target.type === 'range') return;   // (v288: on a slider the arrows move the slider)
    var fn = keys[k];
    if (review && fn) {                           // (v309) < and > step the review; any other command stops it where it is first
      if (k === '<' || k === 'arrowleft') { e.preventDefault(); reviewStep(-1); return; }
      if (k === '>' || k === 'arrowright') { e.preventDefault(); reviewStep(1); return; }
      if (!/^[fcshtg\/qo]$/.test(k)) stopReview();   // (the view's own keys — F C S H T G / Q O — change only how it looks)
    }
    if (fn) { e.preventDefault(); closeMenus(); fn(); }
  });

  /* ---------------- hover texts (v154, Peter 10/11) ----------------
     The menus carry no explanations. Every control (menu titles too) has data-tip="key"; when the pointer
     has rested on it for TIP_WAIT, the entry data-tip-for="key" of index.html's #tips is shown beside its
     menu panel (under a closed menu's title). It goes when the pointer leaves the control, on any press, key
     or wheel, and when the menus close. Disabled controls let the pointer through to their row (style.css). */
  var TIP_WAIT = 2000;   // Peter: two seconds
  var tipBox = document.createElement('div'), tipFor = null, tipTimer = null;
  tipBox.id = 'tip'; tipBox.hidden = true; document.body.appendChild(tipBox);
  function hideTip() { clearTimeout(tipTimer); tipTimer = null; tipFor = null; tipBox.hidden = true; }
  function showTip(el) {
    var src = document.querySelector('#tips [data-tip-for="' + el.dataset.tip + '"]');
    if (!src) return;
    tipBox.innerHTML = src.innerHTML; tipBox.style.left = tipBox.style.top = '0px'; tipBox.hidden = false;   // (measured at the corner: near an edge it would come out narrower)
    var r = el.getBoundingClientRect(), menu = el.closest('.menu'), gap = 6;
    var panel = menu && menu.classList.contains('open') ? menu.querySelector('.menu-panel') : null;
    var w = tipBox.offsetWidth, h = tipBox.offsetHeight, W = window.innerWidth, H = window.innerHeight, x = null, y;
    if (panel) {   // beside the open panel, level with the control (a title: with the panel's top), right if it fits, else left
      var pr = panel.getBoundingClientRect();
      y = panel.contains(el) ? r.top : pr.top;
      if (pr.right + gap + w <= W) x = pr.right + gap; else if (pr.left - gap - w >= 0) x = pr.left - gap - w;
    }
    if (x === null) {   // no room beside it: under the panel (a closed menu's title: under the title), else over it
      var under = panel ? panel.getBoundingClientRect() : r;
      x = r.left; y = under.bottom + gap + h <= H ? under.bottom + gap : r.top - gap - h;
    }
    tipBox.style.left = Math.max(0, Math.min(x, W - w)) + 'px';
    tipBox.style.top = Math.max(0, Math.min(y, H - h)) + 'px';
  }
  document.addEventListener('pointerover', function (e) {
    var el = e.target.closest ? e.target.closest('[data-tip]') : null;
    if (el === tipFor) return;   // (moving within the same control)
    hideTip();
    if (!el || e.pointerType === 'touch') return;
    tipFor = el;
    tipTimer = setTimeout(function () { tipTimer = null; if (tipFor === el && el.getClientRects().length) showTip(el); }, TIP_WAIT);
  });
  document.addEventListener('pointerout', function (e) { if (!e.relatedTarget) hideTip(); });   // (out of the window)
  ['pointerdown', 'keydown', 'wheel'].forEach(function (t) { document.addEventListener(t, hideTip, true); });

  /* ---------------- menus ---------------- */
  function closeMenus() {
    hideTip();
    if (regionUI && regionUI.open) { regionUI.open = false; syncRegionUI(); }   // (v274: the color boxes go with the menu)
    document.querySelectorAll('.menu.open').forEach(function (m) { m.classList.remove('open'); });
  }
  document.querySelectorAll('.menu-title').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      var menu = btn.parentNode, wasOpen = menu.classList.contains('open');
      closeMenus();
      if (!wasOpen) { showTitle(btn); menu.classList.add('open'); placePanel(menu); }
      e.stopPropagation();
    });
  });
  /* v94: the panels are position: fixed (the menu bar scrolls sideways and
     would clip them): under their title, kept inside the window. */
  function placePanel(menu) {
    var panel = menu.querySelector('.menu-panel'), r = menu.querySelector('.menu-title').getBoundingClientRect();
    panel.style.top = r.bottom + 'px';
    panel.style.left = Math.max(0, Math.min(r.left, window.innerWidth - panel.offsetWidth)) + 'px';
  }
  var menubar = document.getElementById('menubar');
  function placeOpen() { document.querySelectorAll('.menu.open').forEach(placePanel); }
  menubar.addEventListener('scroll', placeOpen);   // (an open panel follows its title)
  window.addEventListener('resize', placeOpen);
  /* v295 (Peter 11/17: in a narrow window not all menus could be reached — the bar scrolled with the wheel only,
     and nothing showed it): when the bar holds more than fits, an arrow ‹ or › lies over the end that is cut off.
     A click scrolls to the next title that is hidden on that side, holding the arrow down goes on title by title;
     the wheel still scrolls. The arrows lie over the bar (position: fixed), so its height does not change. A menu
     opened while its title is partly hidden scrolls it into view first (showTitle). */
  var barArrows = ['left', 'right'].map(function (side) {
    var b = document.createElement('button');
    b.className = 'bar-arrow'; b.innerHTML = side === 'left' ? '&lsaquo;' : '&rsaquo;'; b.dataset.side = side;
    document.body.appendChild(b);
    var held = null;
    function stop() { clearTimeout(held); held = null; }
    b.addEventListener('pointerdown', function (e) {
      e.preventDefault(); e.stopPropagation(); closeMenus();
      (function again(first) { barStep(side); held = setTimeout(function () { again(false); }, first ? 400 : 250); })(true);   // (the key-repeat rhythm)
    });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (t) { b.addEventListener(t, stop); });
    b.addEventListener('click', function (e) { e.stopPropagation(); });
    return b;
  });
  function arrowW() { return barArrows[0].offsetWidth || barArrows[1].offsetWidth; }
  function titles() { return [].slice.call(menubar.querySelectorAll('.menu-title')); }
  /* the next title (to the left or right) not fully clear of the arrows, brought fully into view */
  function barStep(side) {
    var r = menubar.getBoundingClientRect(), w = arrowW() || 0, lo = r.left + w, hi = r.right - w;
    var t = titles().map(function (b) { return b.getBoundingClientRect(); });
    if (side === 'left') {
      var cut = t.filter(function (q) { return q.left < lo - 0.5; }).pop();
      menubar.scrollLeft = cut ? menubar.scrollLeft - (lo - cut.left) : 0;
    } else {
      var next = t.filter(function (q) { return q.right > hi + 0.5; })[0];
      menubar.scrollLeft = next ? menubar.scrollLeft + (next.right - hi) : menubar.scrollWidth;
    }
  }
  function showTitle(btn) {
    var r = menubar.getBoundingClientRect(), q = btn.getBoundingClientRect(), w = menubar.scrollWidth > menubar.clientWidth ? arrowW() : 0;
    if (q.left < r.left + w) menubar.scrollLeft -= r.left + w - q.left;
    else if (q.right > r.right - w) menubar.scrollLeft += q.right - (r.right - w);
  }
  function placeArrows() {
    var r = menubar.getBoundingClientRect(), max = menubar.scrollWidth - menubar.clientWidth;
    barArrows.forEach(function (b) {
      var on = max > 0.5 && (b.dataset.side === 'left' ? menubar.scrollLeft > 0.5 : menubar.scrollLeft < max - 0.5);
      b.style.display = on ? 'block' : 'none';
      if (!on) return;
      b.style.top = r.top + 'px'; b.style.height = r.height + 'px';
      b.style.left = (b.dataset.side === 'left' ? r.left : r.right - b.offsetWidth) + 'px';
    });
  }
  menubar.addEventListener('scroll', placeArrows);
  window.addEventListener('resize', placeArrows);
  new ResizeObserver(placeArrows).observe(menubar);
  placeArrows();
  /* the mouse wheel over the bar scrolls it sideways, when there is more than fits */
  [menubar, document.getElementById('statusbar')].forEach(function (bar) {   // (v142: the status line, now a line of its own, too)
    bar.addEventListener('wheel', function (e) {
      if (bar.scrollWidth <= bar.clientWidth || !e.deltaY || e.target.closest('.menu-panel')) return;
      bar.scrollLeft += e.deltaY; e.preventDefault();
    }, { passive: false });
  });
  document.querySelectorAll('.menu-panel').forEach(function (panel) {
    panel.addEventListener('click', function (e) { e.stopPropagation(); });
  });
  document.addEventListener('click', closeMenus);

  var colourPanel = document.getElementById('colour-panel'), colourSelects = {};
  /* The colours saved with a game (v42): put back where the menus offer them. */
  function applyColours(c) {
    Object.keys(colourSelects).forEach(function (role) {
      var cs = colourSelects[role];
      if (!c[role] || ![].some.call(cs.select.options, function (o) { return o.value === c[role]; })) return;
      cs.select.value = c[role]; colours[role] = c[role]; cs.paint();
    });
    if (typeof c.regions === 'boolean') colours.regions = c.regions;   // (v274: files before it keep the page's setting)
    if (Array.isArray(c.regionChecked)) colours.regionChecked = c.regionChecked.slice();
    syncRegionUI();
    sayTurn(); draw();
  }
  COLOUR_ROLES.forEach(function (role) {
    var label = document.createElement('label'), select = document.createElement('select');
    label.className = 'row';
    label.dataset.tip = 'colour-' + role[0];   // (v154: its hover text in index.html #tips)
    label.appendChild(document.createTextNode(role[1]));
    /* each item shows its colour: a colour with bold text in its menu ink (white,
       or black on the light ones), a background pastel with its own colour as text (as in the colour table); so does the
       closed menu, for the colour chosen */
    var list = role[0] === 'background' || role[0] === 'busy' ? BACKGROUNDS : COLOURS, ink = {};
    colourSelects[role[0]] = { select: select, paint: paint };
    list.forEach(function (c) {
      var opt = document.createElement('option');
      opt.value = c[1]; opt.textContent = c[0];
      ink[c[1]] = c[2];
      opt.style.backgroundColor = c[1]; opt.style.color = ink[c[1]]; opt.style.fontWeight = 'bold';
      select.appendChild(opt);
    });
    select.className = 'colour';
    function paint() { select.style.backgroundColor = select.value; select.style.color = ink[select.value]; }
    select.value = colours[role[0]];
    paint();
    select.addEventListener('change', function () { colours[role[0]] = select.value; paint(); syncRegionUI(); sayTurn(); draw(); });
    label.appendChild(select);
    colourPanel.appendChild(label);
    if (role[0] === 'busy') addRegionRows();
  });
  /* (v274) Color regions, under Background while computing: the on/off box; clicking the words shows the Background
     menu's colors as boxes, clicking them again or closing the menu hides them (Peter 11/14); the five in use are
     outlined (regions.js choose) */
  function addRegionRows() {
    var label = document.createElement('div'), box = document.createElement('input'), words = document.createElement('span');
    label.className = 'row region-row'; label.dataset.tip = 'colour-regions';
    words.innerHTML = 'Color regions <kbd>O</kbd> <span class="region-more">&#9662;</span>';
    words.addEventListener('click', function () { regionUI.open = !regionUI.open; syncRegionUI(); placeOpen(); });
    box.type = 'checkbox'; box.id = 'opt-regions';
    box.addEventListener('change', function () { setRegions(box.checked); });
    label.appendChild(words); label.appendChild(box);
    colourPanel.appendChild(label);
    var grid = document.createElement('div');
    grid.className = 'region-grid'; grid.dataset.tip = 'colour-regionpick';
    var picks = BACKGROUNDS.map(function (c) {
      var l = document.createElement('label'), b = document.createElement('input');
      b.type = 'checkbox';
      l.style.backgroundColor = c[1]; l.style.color = c[2];
      l.appendChild(b); l.appendChild(document.createTextNode(c[0]));
      var hex = c[1].toLowerCase();
      b.addEventListener('change', function () {
        var list = (colours.regionChecked || []).filter(function (h) { return h !== hex; });
        if (b.checked) list.push(hex);
        colours.regionChecked = BACKGROUNDS.map(function (x) { return x[1].toLowerCase(); }).filter(function (h) { return list.indexOf(h) >= 0; });
        syncRegionUI(); draw();
      });
      grid.appendChild(l);
      return { hex: hex, box: b, label: l };
    });
    colourPanel.appendChild(grid);
    regionUI = { box: box, grid: grid, picks: picks, words: words, open: false };
    if (!colours.regionChecked) colours.regionChecked = Rg.choose(BACKGROUNDS, [], [colours.background, colours.busy], ONLY_CHECKED);   // the default: the five the rule picks with none checked
    syncRegionUI();
  }

  /* (thin branch, 10/31: the slider starts where the default puts it — route — not where the page's field
     says: a reload keeps the fields as they were, and the defaults seemed not to change) */
  function bindSlider(id, valId, key, show, conv) {
    var input = document.getElementById(id), val = document.getElementById(valId);
    input.value = key === 'lambda' || key === 'glassMag' ? Math.log10(route[key]) : route[key];
    function update() { route[key] = conv(Number(input.value)); val.textContent = show(route[key]); }
    input.addEventListener('input', update);
    update();
  }
  bindSlider('opt-d0', 'val-d0', 'd0', function (v) { return v + ' px'; }, function (v) { return v; });
  bindSlider('opt-D', 'val-D', 'D', function (v) { return v + ' px'; }, function (v) { return v; });
  bindSlider('opt-lambda', 'val-lambda', 'lambda', function (v) { return v.toFixed(2); }, function (v) { return Math.pow(10, v); });
  /* v44 (Peter, 9/24): spot size and curve thickness, half to three times the old ones. The spot
     size is the disc curves keep clear of, so it counts for moves made from now on (curves
     already drawn stay; R adjusts them) */
  bindSlider('opt-spotsize', 'val-spotsize', 'spotScale', function (v) { SPOT_R = SPOT_R0 * v; return (2 * SPOT_R).toFixed(0) + ' px'; }, function (v) { return v; });
  bindSlider('opt-linewidth', 'val-linewidth', 'lineScale', function (v) { LINE_W = LINE_W0 * v; return LINE_W.toFixed(1) + ' px'; }, function (v) { return v; });
  bindSlider('opt-numbersize', 'val-numbersize', 'numberScale', function (v) { NUMBER_PX = NUMBER_PX0 * v; return NUMBER_PX.toFixed(1).replace(/\.0$/, '') + ' px'; }, function (v) { return v; });
  /* (v223) the magnifier: its size (diameter, a share of max(width, height) of the drawing) and magnification (the
     slider in log10, 2× … 1000×) */
  bindSlider('opt-glasssize', 'val-glasssize', 'glassSize', function (v) { return Math.round(100 * v) + '%'; }, function (v) { return v; });
  bindSlider('opt-glassmag', 'val-glassmag', 'glassMag', glassMagText, function (v) { return Math.pow(10, v); });
  bindSlider('opt-reviewms', 'val-reviewms', 'reviewMs', function (v) { return v === 0 ? 'as fast as possible' : v >= 1000 ? '1 s a step' : v + ' ms a step'; }, function (v) { return v; });   // (v309)
  ['opt-glasssize', 'opt-glassmag'].forEach(function (id) { document.getElementById(id).addEventListener('input', function () { if (glass) draw(); }); });
  document.getElementById('opt-glass').addEventListener('change', function (e) { setGlass(e.target.checked ? glass || { x: game.W0 / 2, y: game.H0 / 2 } : null); });
  ['opt-spotsize', 'opt-linewidth', 'opt-numbersize'].forEach(function (id) { document.getElementById(id).addEventListener('input', function () { draw(); }); });
  document.getElementById('opt-animate').addEventListener('change', function (e) { route.animate = e.target.checked; });
  document.getElementById('opt-deadnumbers').addEventListener('change', function (e) { route.deadNumbers = !e.target.checked; draw(); });
  document.getElementById('opt-seednumbers').addEventListener('change', function (e) { route.seedNumbers = !e.target.checked; draw(); });
  document.getElementById('opt-smalldead').addEventListener('change', function (e) { setSmallDead(e.target.checked); draw(); });
  R.setHalfStumps(route.smallDead);
  document.getElementById('opt-markstopped').addEventListener('change', function (e) { route.markStopped = e.target.checked; draw(); });
  document.getElementById('opt-snapr').addEventListener('change', function (e) { route.snapAfterR = e.target.checked; log('Snapshot after every R ' + (e.target.checked ? 'on' : 'off') + '.'); });
  /* v158 (Peter): every View option a checkbox — C, S and F too (before, menu items without a visible state) */
  document.getElementById('opt-poly').addEventListener('change', function (e) { showPolygons = e.target.checked; draw(); });
  document.getElementById('opt-numbers').addEventListener('change', function (e) { route.numbers = e.target.checked; draw(); });
  /* Full screen: the box shows whether the page fills the screen — the page's own full screen (F) or the
     browser's (F11, or Chrome started so); clicking it asks for the change, the box follows what happened */
  var fullBox = document.getElementById('opt-full');
  function showFull() { fullBox.checked = !!document.fullscreenElement || browserFull(); }
  fullBox.addEventListener('change', function () { toggleFullScreen(); showFull(); });
  document.addEventListener('fullscreenchange', showFull);
  window.addEventListener('resize', showFull);
  showFull();
  document.getElementById('opt-triangles').addEventListener('change', function (e) { route.triangles = e.target.checked; draw(); });
  document.getElementById('opt-rules').addEventListener('change', function (e) { game.rules = e.target.value; log('Game mode changed to ' + rulesName(game.rules) + '.'); sayTurn(); });
  document.getElementById('opt-click').addEventListener('change', function (e) { route.click = e.target.checked; if (!route.click && armed) disarm('Cancelled.'); });
  /* The Room menu (v152, Peter 10/7): which rungs of the ladder (LADDER, climbOn, aiClimb) are used
     automatically, for a human's moves and the computer's; and Heroic (v67), which switches the human's
     off and greys them out (v68, Peter 9/26: moving curves assumes smooth splines, and heroic curves have
     corners) — they keep their values, used again when Heroic is off. M, R and Z by hand stay available
     (M not in Heroic mode). */
  function showAuto() {
    LADDER.forEach(function (k) {
      var h = document.getElementById('auto-human-' + k), c = document.getElementById('auto-ai-' + k);
      h.checked = route.autoHuman[k]; h.disabled = route.heroic;
      c.checked = route.autoAI[k];
    });
    document.getElementById('auto-human-row').classList.toggle('disabled', route.heroic);
  }
  function setHeroic(on, quiet) {
    route.heroic = on;
    document.getElementById('opt-heroic').checked = on;
    showAuto();
    if (!quiet) log('Room: heroic (hand-drawn curves kept as drawn; no local room-making; nothing automatic for a human\'s moves) ' + (on ? 'on' : 'off') + '.');
  }
  document.getElementById('opt-heroic').addEventListener('change', function (e) { setHeroic(e.target.checked); });
  /* v211 (Peter 10/30: R spread the picture sideways in a wide area, "it often looks weird"): off, R keeps the
     picture's width-to-height ratio (redraw.js keepShape); on, R may spread it over the whole drawing area */
  document.getElementById('opt-rspread').addEventListener('change', function (e) {
    route.rFill = e.target.checked;
    log('Room: R ' + (route.rFill ? 'fills the whole drawing area' : 'leaves the picture at the size it comes out (keeping its shape)') + '.');
  });
  /* v218 (Peter 11/1): Keep seeds in place — R (by hand, the ladders, tidying) keeps the initial seeds and
     those added by hand where they are, as A does (relayDrawing); replaces the Room menu's A column */
  /* (v277, Peter 11/14: "the number of thin curves … in one region before R is invoked") 0: R after every thin move of
     the computer (Delayed tidying off, v257's checkbox unchecked); k = 1…4: R before a move that does not fit in a region
     already holding k untidied thin moves (1 = the checkbox checked, v257–v276) */
  function setTidyAfter(k) {
    k = Math.max(-1, Math.min(4, Math.round(k)));   // (v282: −1, shown as 0 — R after every move, see afterMoveMade)
    route.tidyAfter = k; route.delayedTidy = k > 0;
    document.getElementById('opt-tidyafter').value = String(k);
  }
  document.getElementById('opt-tidyafter').addEventListener('change', function (e) {
    setTidyAfter(Number(e.target.value));
    log('Room: thin moves in a region that trigger R: ' + (route.tidyAfter + 1) + (route.tidyAfter < 0 ? ' (R after every move, however it was drawn)' : route.tidyAfter ? ' (thin moves are tidied by R only before a move that does not fit in a region with ' + route.tidyAfter + ' untidied thin move' + (route.tidyAfter === 1 ? '' : 's') + ', and at the end)' : ' (R after every thin move that leaves the picture short of the minimum clearance)') + '.');   // (v281, Peter 11/15: shown as 1–5, the thin moves in a region that trigger R — route.tidyAfter + 1; saved files keep tidyAfter)
  });
  function setKeepSeeds(on) {
    route.keepSeeds = on;
    document.getElementById('opt-keepseeds').checked = on;
    log('Room: keep seeds in place ' + (route.keepSeeds ? 'on (R moves the curves, the seeds stay)' : 'off (R may move every spot)') + '.');
  }
  function toggleKeepSeeds() { setKeepSeeds(!route.keepSeeds); say('Keep seeds in place ' + (route.keepSeeds ? 'on' : 'off') + '.'); }   // A (v219, Peter 11/1: "The A key should be a shortcut for turning the option on or off")
  document.getElementById('opt-keepseeds').addEventListener('change', function (e) { setKeepSeeds(e.target.checked); });
  /* thin branch (Peter 10/30): moves always drawn — see thinDraw */
  document.getElementById('opt-thin').checked = route.thin;
  document.getElementById('opt-thin').addEventListener('change', function (e) {
    route.thin = e.target.checked;
    log('Room: allow thin moves (spots as points, curves thin, where a move does not fit otherwise) ' + (route.thin ? 'on' : 'off') + '.');
  });
  LADDER.forEach(function (k) {
    [['autoHuman', 'auto-human-', 'a human'], ['autoAI', 'auto-ai-', 'the computer']].forEach(function (t) {
      document.getElementById(t[1] + k).addEventListener('change', function (e) {
        route[t[0]][k] = e.target.checked;
        log('Room: ' + LADDER_NAME[k] + ' (' + k + ') automatically for ' + t[2] + ' ' + (e.target.checked ? 'on' : 'off') + '.');
      });
    });
  });
  showAuto();

  /* ---------------- the computer's moves (v69) ----------------
     The computer thinks in the position alone (ai.js: regions, boundaries,
     corners — no geometry), chooses a move — from corner i of spot x to a
     corner of spot y, and for a one-boundary move which other boundaries S
     go with the arc from x to y — and only then has the ROUTER draw it, as
     if the human had clicked: x armed from the side of that corner (a probe
     point in the corner's sector, as a drag would give), the boundaries S
     marked, a spot of the arc from x to y marked (or of the other arc, with
     the complement marked), then the marked route (markedRoute) or the plain
     one, then the band. A refusal (no room, a curve too close) climbs the
     computer's ladder (v152: the Room menu's boxes for the computer — see
     aiCommit); the move itself is never changed for one that is easier to draw.
     The standing test (aiCommitted): the drawn position, read off the new
     drawing, must be what apply() predicted — compared without the
     boundaries that have no life left, which may lie on either side. If it
     is another legal move between the same two spots, the router had a
     freedom the marks do not express (the corner it arrives at y by; an
     arc with no spot on it; a plain loop enclosing an isolated spot) and the
     log says what was drawn instead; if it is no legal move at all, that is
     a bug and the status line says so. */
  function kindName(k) { return { human: 'Human', random: 'Random', montecarlo: 'Monte Carlo', parity: 'Fast parity search', sharp: 'Sharp parity search' }[k] || k; }
  function isAI(p) { return !!replay || players[p].kind !== 'human'; }   // (v261: a replay plays both sides)
  function aiCancel() {
    aiResume = null;
    if (ai && ai.timer) clearTimeout(ai.timer);
    if (ai && ai.thinking) { pool.forEach(function (w) { w.terminate(); }); pool = []; jobs = {}; }   // (the workers' answers would only be thrown away)
    var was = !!ai;
    ai = null;
    if (was) draw();                               // (the background no longer gray)
  }
  /* The computer's move, if it is its turn and nothing else is going on.
     A computer set to move first in a game with no move yet waits for N
     (aiHeld, v95, Peter: so the game's settings can still be changed); a
     game started by N or Enter with the computer first begins at once. */
  var aiHeld = false;
  /* Space stops a game between two computers (v125, Peter): the move being
     drawn is finished, no next move starts; Space again continues, N starts a
     new game. Cleared by a new or loaded game, or when a player becomes Human. */
  var aiHalt = false;
  function aiKindName(p) { return replay ? 'replay' : kindName(players[p].kind); }
  function bothAI() { return isAI(1) && isAI(2) && !net; }
  function maybeAI() {
    if (review) return;                           // (v309: the review shows the game; nobody plays meanwhile)
    if (replay && (replay.stopping || game.phase !== 'play' || game.moves >= replay.total) && !(ai || band || relaying || roomBusy || routeBusy || measuring)) replayEnd();
    if (aiHalt && !bothAI()) aiHalt = false;
    if (ai || band || relaying || roomBusy || routeBusy || measuring || stroke || armed || game.phase !== 'play' || !isAI(game.player)) return;
    if (aiHalt) { say('Stopped before move ' + (game.moves + 1) + ' (' + playerName(game.player) + ' to move).   Space continues   —   N starts a new game'); return; }
    if (browsing) { say(playerName(game.player) + ' (' + aiKindName(game.player) + ') waits:   > goes forward, or make its move by hand.'); return; }
    if (aiHeld && game.moves === 0) { say(playerName(game.player) + ' (' + aiKindName(game.player) + ') moves first: press N to start the game.'); return; }
    ai = { player: game.player, timer: setTimeout(aiMove, AI_DELAY) };
    say(playerName(game.player) + ' (' + aiKindName(game.player) + ') to move');
  }
  function aiMove() {
    var a = ai, p = game.player, q = a.hint ? a.as : p;   // (v324) q: whose settings choose — for a hint, the computer opponent's
    a.timer = null;
    a.who = playerName(q) + ' (' + kindName(players[q].kind) + ')' + (a.hint ? ', in ' + playerName(p) + '\'s place,' : '');
    a.an = E.analyse(game.spots, game.edges); a.pos = AI.fromAnalysis(a.an, game.spots);
    var fams = AI.families(a.pos);
    if (!fams.length) { ai = null; log(a.who + ' has no move.'); sayTurn(); return; }   // (cannot happen: the game would be over)
    var kind = players[q].kind, shuffle = function (list) { for (var i = list.length - 1; i > 0; i--) { var j = Math.floor(rng() * (i + 1)), t = list[i]; list[i] = list[j]; list[j] = t; } return list; };
    a.player = p; a.atMove = game.moves; a.here = game.moves + ':' + AI.gameKey(a.pos);
    if (!a.hint && aiStopped && aiStopped.here === a.here) {  // its ladder ran out here before (aiStops): the same move, tried once more in the drawing as it is now
      var s0 = aiStopped;
      a.key = s0.key; a.mx = s0.mx; a.my = s0.my; a.verdict = s0.verdict; a.enc = s0.enc; a.canon = s0.canon; a.text0 = s0.text; a.brief0 = s0.brief;
      log(a.who + ' tries its move ' + s0.text + ' again, in the drawing as it is now (nothing automatic: its ladder ran out here before).');
      aiStart(a, [], null);
      return;
    }
    if (replay && !a.hint) { replayMove(a); return; }
    if (kind === 'random') { aiCommit(a, AI.randomOf(fams[Math.floor(rng() * fams.length)], rng)); return; }   // (v152: one move, as for the other players)
    /* Monte Carlo / parity search: EVERY move (v138: before, one random enclosure per family — Peter's
       11-spot game of 9/30 was lost at move 23, where the one winning move, 8 → 8 enclosing 6, was not
       among the six looked at; and "lost against best play" meant only "every move looked at loses").
       ai.js children with no cap: the enclosures by how many of each kind of interchangeable boundary;
       the positions they lead to are then merged by canonical form — on Peter's 30-spot games ≤ 1626
       moves, ≤ 340 distinct positions. The candidates go to the workers; of the moves tied
       for the best value one is then chosen (aiScore, aiTieBreak — v152) and drawn (aiCommit). The forms
       that tell equal positions apart are computed on the workers too (v122:
       on the page's thread they froze it for minutes on Peter's game of 10/1). */
    a.queue = shuffle(AI.children(a.pos, Infinity));
    a.thinking = true; a.t0 = Date.now(); draw();
    say(a.who + ' is sorting out its ' + a.queue.length + ' moves…');
    canonKeys(a.pos, a.queue, function (keys) {
      if (ai !== a) return;                        // cancelled meanwhile
      var seen = {}, cands = [];
      a.queue.forEach(function (mv, i) { if (!seen[keys[i]]) { seen[keys[i]] = 1; cands.push(mv); } });
      aiScore(a, q, kind, cands);
    });
  }
  /* the canonical forms of the positions after the moves, on the workers (each a share), then done(keys) */
  function canonKeys(pos, moves, done) {
    ensurePool();
    var onPage = function () { setTimeout(function () { done(moves.map(function (mv) { return AI.canonical(AI.apply(pos, mv)); })); }, 30); };
    if (!pool.length || moves.length < 2) { onPage(); return; }
    var n = Math.min(pool.length, moves.length), share = Math.ceil(moves.length / n), keys = new Array(moves.length), left = 0, failed = false;
    for (var w = 0; w < n; w++) {
      var from = w * share, part = moves.slice(from, from + share);
      if (!part.length) continue;
      left++;
      (function (from, id) {
        jobs[id] = { on: function (msg) {
          delete jobs[id];
          if (msg.keys) msg.keys.forEach(function (k, i) { keys[from + i] = k; }); else failed = true;
          if (--left === 0) { if (failed) onPage(); else done(keys); }
        } };
      })(from, ++jobId);
      pool[w].postMessage({ id: jobId, kind: 'keys', pos: pos, moves: part });
    }
  }
  function aiScore(a, p, kind, cands) {
    var pl = players[p], secs = kind === 'montecarlo' ? pl.mcSeconds : pl.parSeconds;
    var opt = { kind: kind, trials: pl.trials, depth: pl.depth, seconds: secs, cap: AI_CAP, misere: game.rules === 'misere', M: AI.bounds(a.pos).M, sharp: kind === 'sharp' };   // (v173: sharp = the longest game itself at the search's leaves)
    var label = kind === 'montecarlo' ? (secs ? secs + ' s of random games for ' : pl.trials + ' random games for each of ') + cands.length + ' moves'
                                      : (secs ? secs + ' s, ' : 'depth ' + pl.depth + ', ') + cands.length + ' moves';
    say(a.who + ' is thinking (' + label + ')…');
    score(a.pos, cands, opt, function (text) {
      if (ai !== a) return;
      say(a.who + ' is thinking (' + label + '): ' + text + ', ' + ((Date.now() - a.t0) / 1000).toFixed(0) + ' s…');
    }, function (scores, info, exact) {
      if (ai !== a) return;                        // cancelled meanwhile
      a.thinking = false;
      var order = cands.map(function (mv, i) { return i; }).sort(function (u, v) { return scores[v] - scores[u] || rng() - 0.5; });
      var best = scores[order[0]], ties = order.filter(function (i) { return scores[i] === best; });
      log(a.who + ' thought for ' + ((Date.now() - a.t0) / 1000).toFixed(1) + ' s (' + label + ', ' + poolSize() + ' worker' + (poolSize() > 1 ? 's' : '') + (noWorkers ? ' wanted, none: on the page' : '') + (info ? '; ' + info : '') + '): best ' +
          (kind === 'montecarlo' ? Math.round(100 * best) + ' % won' : 'value ' + best.toFixed(3)) + (ties.length > 1 ? ', ' + ties.length + ' moves tie' : '') +
          '; the candidates: ' + order.slice(0, 8).map(function (i) { return AI.describe(a.pos, cands[i]) + ' ' + (kind === 'montecarlo' ? Math.round(100 * scores[i]) + '%' : scores[i].toFixed(2)); }).join(', ') + (order.length > 8 ? ', …' : '') + '.');
      /* an exact search knows the outcome (v78, Peter): said after the move, on the status line and in the log */
      if (exact) a.verdict = best > 0 ? 'has a winning position' : 'is lost against best play' + (ties.length === cands.length ? ' (every move loses)' : '');   // (v83: exact also when every candidate was solved by parts, long before the depth reaches M)
      draw();
      var tied = ties.map(function (i) { return cands[i]; });
      if (tied.length === 1) aiCommit(a, tied[0]);
      else if (exact) aiShortest(a, tied, label, best > 0);   // (v263) every one of them wins, or every one loses: random games cannot tell them apart
      else aiTieBreak(a, p, tied, label);
    });
  }
  /* (v263, Peter 11/11: "It certainly makes no sense to do random games to decide on a tie among all winning moves";
     "how about picking the shortest? That's what a human playing with pencil and paper might do"; "when all moves are
     known to be losing let's pick the shortest too") when the search is exact — every tied move wins, or every one
     loses — the one whose curve is estimated shortest — before drawing: each move as it would be
     drawn (easyEnclosure: the interchangeable boundaries nearest), its length about the perimeter of the convex hull of
     its two spots and everything it encloses, less the distance between the two spots (nothing enclosed: that distance;
     a loop: the hull's perimeter). Still tied (equal estimates): at random. */
  function aiShortest(a, tied, label, win) {
    var est = tied.map(function (mv) { var e = easyEnclosure(a.pos, mv); return { mv: e, len: moveLengthEstimate(a.pos, e) }; });
    var least = Math.min.apply(null, est.map(function (x) { return x.len; })), best = est.filter(function (x) { return x.len === least; });
    var pick = best[Math.floor(rng() * best.length)].mv;
    log('    ' + tied.length + ' moves tied for the best (' + label + '), ' + (win ? 'every one a win' : 'every one lost against best play') + ': the shortest taken — estimated lengths: ' +
        est.slice().sort(function (u, v) { return u.len - v.len; }).slice(0, 8).map(function (x) { return AI.describe(a.pos, x.mv) + ' ' + Math.round(x.len) + ' px'; }).join(', ') +
        (est.length > 8 ? ', …' : '') + (best.length > 1 ? '; ' + best.length + ' equally short, one taken at random' : '') + ': ' + AI.describe(a.pos, pick) + '.');
    draw();
    aiCommit(a, pick);
  }
  function moveLengthEstimate(pos, mv) {
    var X = [game.spots[mv.x].x, game.spots[mv.x].y], Y = [game.spots[mv.y].x, game.spots[mv.y].y], pts = [X, Y];
    if (!mv.two) mv.S.forEach(function (k) {         // the enclosed boundaries: their spots and their curves (the ends of their pieces)
      var on = {};
      pos.regions[mv.r].boundaries[k].forEach(function (t) { on[t] = 1; pts.push([game.spots[t].x, game.spots[t].y]); });
      game.edges.forEach(function (e) { if (on[e.a] && on[e.b]) e.pieces.forEach(function (pc) { pts.push(pc[3]); }); });
    });
    var h = hull(pts), per = 0;
    for (var i = 0; i < h.length; i++) per += G.dist(h[i], h[(i + 1) % h.length]);
    return per - G.dist(X, Y);
  }
  function hull(P) {                                  // the convex hull (Andrew's monotone chain), counter-clockwise
    var p = P.slice().sort(function (u, v) { return u[0] - v[0] || u[1] - v[1]; });
    if (p.length < 3) return p;
    function cross(o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }
    var lo = [], up = [], i;
    for (i = 0; i < p.length; i++) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p[i]) <= 0) lo.pop(); lo.push(p[i]); }
    for (i = p.length - 1; i >= 0; i--) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p[i]) <= 0) up.pop(); up.push(p[i]); }
    up.pop(); lo.pop();
    return lo.concat(up);
  }
  /* ONE move, chosen from the position alone (v152, Peter 10/7: "a system by which the AI chooses a move
     using only the current topology, and then, when it has that unique move it makes space if necessary";
     before, every move tied for the best value was tried in turn until one could be drawn — the drawing
     decided). Moves tied for the best value: random games among them alone (Monte Carlo, the player's own
     games or seconds — Players menu; for Parity search the Monte Carlo settings of its menu), the most
     won; still tied: chosen at random. */
  function aiTieBreak(a, p, tied, label) {
    var pl = players[p], opt = { kind: 'montecarlo', trials: pl.trials, seconds: pl.mcSeconds, misere: game.rules === 'misere' };
    var what = (opt.seconds ? opt.seconds + ' s of random games' : opt.trials + ' random games for each') + ' among the ' + tied.length + ' moves tied for the best';
    a.thinking = true; draw();
    say(a.who + ' is breaking a tie (' + what + ')…');
    score(a.pos, tied, opt, function (text) {
      if (ai !== a) return;
      say(a.who + ' is breaking a tie (' + what + '): ' + text + '…');
    }, function (sc, info) {
      if (ai !== a) return;
      a.thinking = false;
      var top = Math.max.apply(null, sc), best = tied.filter(function (mv, i) { return sc[i] === top; });
      var pick = best[Math.floor(rng() * best.length)];
      log('    ' + tied.length + ' moves tied for the best (' + label + '); random games among them (' + (info || what) + '): ' +
          tied.map(function (mv, i) { return AI.describe(a.pos, mv) + ' ' + Math.round(100 * sc[i]) + '%'; }).join(', ') +
          (best.length > 1 ? '; ' + best.length + ' still tied, one taken at random' : '') + ': ' + AI.describe(a.pos, pick) + '.');
      draw();
      aiCommit(a, pick);
    });
  }
  /* ---- the worker pool ---- */
  function poolSize() { return Math.min(workersWanted, workersMax); }
  function version() { var src = document.querySelector('script[src^="ui.js"]').getAttribute('src'); return src.indexOf('?') >= 0 ? src.slice(src.indexOf('?')) : ''; }
  var noWorkers = null;  // why workers cannot be had (a page opened as a file: Chrome allows no Worker from a file:// origin) — then the page's own thread scores, frozen meanwhile
  function ensurePool() {
    var n = poolSize();
    while (pool.length > n) pool.pop().terminate();
    while (pool.length < n && !noWorkers) {
      try {
        var w = new Worker('sprouts-worker.js' + version());
        w.onmessage = function (e) { var j = jobs[e.data.id]; if (j) j.on(e.data); };
        w.onerror = function (e) { log('Script error in a worker: ' + e.message); Object.keys(jobs).forEach(function (id) { jobs[id].on({ scores: null }); }); };
        pool.push(w);
      } catch (e) {
        noWorkers = location.protocol === 'file:' ? 'the page was opened as a file — open it through the web server (http://localhost/sprouts/) for workers' : e.message;
        document.getElementById('workers-title').textContent = 'Workers: none';
        log('No workers: ' + noWorkers + '. The computer thinks on the page\'s own thread instead (the page does not respond meanwhile).');
      }
    }
  }
  /* Score the candidates on the workers: cands are dealt round-robin, each
     worker's answers are put back in place; progress(k done) on the way, then done(scores). */
  /* Score the candidates: done(scores, info) in the end, progress(text) on
     the way.
     - Monte Carlo: EVERY worker gets all the candidates and plays its share
       of the games (opt.trials / workers each) or plays until the deadline
       (opt.seconds); wins and games are summed. Score = share won.
     - Parity search at a fixed depth (opt.depth): the candidates dealt
       round-robin, one job per worker.
     - Parity search with a budget (opt.seconds): ITERATIVE DEEPENING — depth
       1, 2, 3, … each depth on all workers at once with the deadline; the
       last depth that every worker finished decides (values from different
       depths are not comparable). The next depth is started only while the
       time left exceeds what the last one took (each depth takes longer than
       the one before), and not beyond opt.M, the bound on the moves left
       (the search is exact there).
     Without workers the same on the page's own thread (frozen meanwhile). */
  function score(pos, cands, opt, progress, done) {
    ensurePool();
    var solved = function (sc, d) { return !!sc && (d >= opt.M || sc.every(function (v) { return Math.abs(v) === 2; })); };   // (v83: every candidate exact — solved by parts — or the depth reaches M)
    var mc = opt.kind === 'montecarlo', t0 = Date.now(), deadline = opt.seconds ? t0 + 1000 * opt.seconds : null;
    var mcSeed = mc && !deadline && seeded ? Math.floor(rng() * 4294967296) | 0 : null;   // (v306: the random games' base, when the page is seeded)
    var ratio = function (r) { return r.wins.map(function (w, i) { return r.games[i] ? w / r.games[i] : 0; }); };
    var mcInfo = function (r) { return r.games[0] + ' games each'; };
    if (!pool.length) {                            // no workers: on the page's thread, after the gray background has been painted
      setTimeout(function () {
        if (mc) { var r = deadline ? AI.monteCarloTimed(pos, cands, deadline, opt.misere) : AI.monteCarloGames(pos, cands, 0, opt.trials, opt.misere, mcSeed); done(ratio(r), mcInfo(r)); return; }
        if (!deadline) { var c0 = AI.newContext(); c0.sharp = opt.sharp; var sc0 = AI.paritySearch(pos, cands, opt.depth, opt.misere, opt.cap, null, null, c0); done(sc0, solved(sc0, opt.depth) ? 'exact' : null, solved(sc0, opt.depth)); return; }
        var last = null, d = 1, lastD = 0, ctx = AI.newContext(deadline), took = 0;
        ctx.sharp = opt.sharp;
        for (;;) {
          ctx.deadline = d === 1 ? Infinity : deadline; ctx.mxDeadline = deadline; ctx.aborted = false;   // (depth 1 always finishes: a move must be chosen — v123)
          var td = Date.now(), sc = AI.paritySearch(pos, cands, d, opt.misere, opt.cap, null, null, ctx);
          if (!sc) break;
          last = sc; lastD = d; took = Date.now() - td;
          if (solved(sc, d) || deadline - Date.now() <= took) break;
          d++;
        }
        done(last || cands.map(function () { return 0; }), 'depth ' + lastD + (last && lastD < d ? ' (depth ' + d + ' cut short)' : '') + (solved(last, lastD) ? ' — exact' : ''), solved(last, lastD));
      }, 30);
      return;
    }
    /* one round of jobs: job(w) → the message for worker w; onDone(results by worker) */
    function round(n, job, onProgress, onDone) {
      var results = new Array(n), left = n;
      for (var w = 0; w < n; w++) (function (w) {
        var id = ++jobId;
        jobs[id] = { on: function (msg) {
          if (msg.progress !== undefined) { if (onProgress) onProgress(w, msg.progress); return; }
          delete jobs[id]; results[w] = msg;
          if (--left === 0) onDone(results);
        } };
        pool[w].postMessage(Object.assign({ id: id, pos: pos }, job(w)));
      })(w);
    }
    if (mc) {
      /* (v306) worker w plays games w·T/n to (w + 1)·T/n − 1 of every candidate: T games in all, as asked (before, ⌈T/n⌉
         each — 1,024 for 1,000 on 32 workers) */
      var n = pool.length, T = opt.trials;
      round(n, function (w) { return { kind: 'montecarlo', cands: cands, misere: opt.misere, from: Math.floor(w * T / n), to: Math.floor((w + 1) * T / n), seed: mcSeed, deadline: deadline }; }, null, function (res) {
        var wins = cands.map(function () { return 0; }), games = cands.map(function () { return 0; });
        res.forEach(function (r) { if (r.wins) r.wins.forEach(function (w, i) { wins[i] += w; games[i] += r.games[i]; }); });
        done(ratio({ wins: wins, games: games }), games[0] + ' games each');
      });
      if (deadline) { var tick = function () { if (jobs[jobId]) { progress(((Date.now() - t0) / 1000).toFixed(0) + ' s'); setTimeout(tick, 500); } }; setTimeout(tick, 500); }
      return;
    }
    var n2 = Math.min(pool.length, cands.length), parts = [];
    for (var w = 0; w < n2; w++) parts.push([]);
    cands.forEach(function (mv, i) { parts[i % n2].push(i); });
    var gather = function (res) {                  // the workers' scores back in the candidates' order; null if any was cut short
      var sc = new Array(cands.length), nodes = 0, hits = 0, solvedParts = 0;
      for (var w = 0; w < n2; w++) { if (!res[w].scores) return null; res[w].scores.forEach(function (v, k) { sc[parts[w][k]] = v; }); nodes += res[w].nodes; hits += res[w].hits; solvedParts += res[w].solved || 0; }
      sc.nodes = nodes; sc.hits = hits; sc.solved = solvedParts;
      return sc;
    };
    var jobFor = function (depth) { return function (w) { return { kind: 'parity', cands: parts[w].map(function (i) { return cands[i]; }), misere: opt.misere, depth: depth, cap: opt.cap, deadline: depth === 1 ? null : deadline, budget: deadline, sharp: opt.sharp, mxBudget: mxBudget() }; }; };   // (depth 1 always finishes: a move must be chosen — v123)
    var prog = parts.map(function () { return 0; }), onProg = function (w, k) { prog[w] = k; progress((deadline ? 'depth ' + depthNow + ', ' : '') + prog.reduce(function (t, x) { return t + x; }, 0) + ' of ' + cands.length); };
    var depthNow = opt.depth;
    if (!deadline) { round(n2, jobFor(opt.depth), onProg, function (res) { var sc = gather(res); done(sc || cands.map(function () { return 0; }), sc ? sc.nodes + ' nodes, ' + sc.hits + ' table hits, ' + sc.solved + ' parts solved' + (solved(sc, opt.depth) ? ' — exact' : '') : null, solved(sc, opt.depth)); }); return; }
    var last = null, lastInfo = '', took = 0;
    depthNow = 1;
    var next = function () {
      var td = Date.now();
      round(n2, jobFor(depthNow), onProg, function (res) {
        var sc = gather(res);
        if (!sc) { done(last || cands.map(function () { return 0; }), lastInfo + ' (depth ' + depthNow + ' cut short)', false); return; }
        last = sc; took = Date.now() - td; lastInfo = 'depth ' + depthNow + ', ' + sc.nodes + ' nodes, ' + sc.hits + ' table hits, ' + sc.solved + ' parts solved';
        if (solved(sc, depthNow) || deadline - Date.now() <= took) { done(last, lastInfo + (solved(sc, depthNow) ? ' — exact' : ''), solved(sc, depthNow)); return; }
        depthNow++; prog = parts.map(function () { return 0; });
        next();
      });
    };
    next();
  }
  (function () {
    var sel = document.getElementById('opt-workers'), title = document.getElementById('workers-title');
    /* the numbers largest first (v90, Peter) */
    for (var k = workersMax; k >= 1; k--) { var o = document.createElement('option'); o.value = k; o.textContent = k; sel.appendChild(o); }
    sel.value = workersWanted; title.textContent = 'Workers: ' + workersWanted;
    sel.addEventListener('change', function () { workersWanted = Number(sel.value); title.textContent = 'Workers: ' + workersWanted; log('Workers: ' + workersWanted + ' of ' + workersMax + '.'); if (!ai) ensurePool(); });
  })();
  /* THE COMPUTER'S LADDER (v152, Peter 10/7; before: v108–v114, every move tied for the best tried, then R
     once for the position and the thinking all over again, then Z). The move is chosen first, from the
     position alone (aiScore, aiTieBreak), and is then ALWAYS drawn as intended (v111, Peter 9/29), or the
     game stops with a message:
       1. the move in the drawing as it is — making room for it there (M) if the Room menu's M is on for the
          computer (aiTry, roomWanted); if its marks cannot be applied, the shortest way, kept only if that
          is the move (aiCommitted);
       2. not drawn: the next of R and Z switched on for the computer (aiClimb), each once; after R
          the move is found again in the new drawing (aiFind: the spots keep their numbers, the position
          its key) and tried as in 1, without M; Z draws the picture afresh WITH the move (relayDrawing's
          `fresh`);
       3. none left: the game stops (aiStops), said on the status line and in the log. R or Z by hand,
          then the computer tries that move once more (aiStopped: the same position) — or the user takes over.
     The other computer's move (a.remote) climbs the same ladder, with its candidates (netCandidates: the
     move sent, its mirror image) in place of the one move; when the ladder runs out it is refused there
     and taken back. aiCommitted takes back any drawing that is not the intended position. */
  /* (v324, Peter 12/12: "? when issued by a human against an AI tells the human what move the computer would make")
     On a human's turn against a computer player: the computer thinks in the human's place exactly as it would on its
     own turn — the same choice (aiMove, aiScore, aiShortest / aiTieBreak), with ITS Player menu's settings — and stops
     before drawing. The move goes on the status line and in the log (with the verdict when the search was exact: who
     wins against best play), and is marked in the picture — its start ringed, its end dashed, the spots it encloses
     dotted — until the game changes. Nothing is played; Space stops the thinking. */
  function askHint() {
    if (review || replay) { say('No hints while a game is replayed or reviewed.', true); return; }
    if (net) { say('No hints in a game over the net.', true); return; }
    if (game.phase !== 'play') { say(game.phase === 'over' ? 'The game is over: no move to hint at.' : 'A hint needs a game in play.', true); return; }
    var p = game.player, q = 3 - p;
    if (isAI(p)) { say('? gives a hint to a human player on its turn.', true); return; }
    if (!isAI(q)) { say('? asks the computer for a hint: it works when the other player is a computer.', true); return; }
    if (armed || stroke) { say('Finish the move begun, or cancel it with Space, first.', true); return; }
    if (ai || band || measuring || computing()) { say('Busy — ask for a hint when this is done.', true); return; }
    hint = null;
    ai = { player: p, hint: true, as: q, timer: setTimeout(aiMove, 30) };   // (after the gray background has been painted)
    draw();
    say(playerName(q) + ' (' + kindName(players[q].kind) + ') looks for a move in ' + playerName(p) + '\'s place…');
  }
  function showHint(a, mv) {
    var t = AI.describe(a.pos, mv), b = AI.describeBrief(a.pos, mv), v = a.verdict ? playerName(a.player) + ' ' + a.verdict : '';
    hint = { mx: mv.x, my: mv.y, enc: enclosedSpots(a.pos, mv), text: t, atMove: game.moves, hist: history.length };
    ai = null;
    log('Hint for ' + playerName(a.player) + ' at move ' + (game.moves + 1) + ' (' + a.who.replace(/,$/, '') + '): ' + t + (v ? '. ' + v + '.' : '.'));
    draw();
    say('Hint — ' + b + (v ? '   (' + v + ')' : '') + '.   ' + playerName(a.player) + ' to move.');
    maybeAI();                                    // (in case a player was switched to a computer meanwhile)
  }
  function aiRungs() { return LADDER.filter(function (k) { return route.autoAI[k] && !(k === 'M' && route.heroic); }); }   // (no M in Heroic mode: hand-drawn curves have corners)
  function aiCommit(a, mv) {
    var e = easyEnclosure(a.pos, mv);
    if (a.hint) { showHint(a, e); return; }        // (v324) a hint: said and marked, not drawn
    if (e !== mv) log('    ' + a.who + ': ' + AI.describe(a.pos, mv) + ' is drawn as ' + AI.describe(a.pos, e) + ' — the same move (the seeds enclosed are interchangeable; these are the easiest to enclose).');
    mv = e;
    a.key = AI.gameKey(AI.apply(a.pos, mv)); a.mx = mv.x; a.my = mv.y;
    a.enc = enclosedSpots(a.pos, mv); a.canon = AI.canonical(AI.apply(a.pos, mv));
    aiStart(a, aiRungs(), [mv]);
  }
  /* (v178, Peter's 60-seed game of 10/18: "27 → 63 enclosing 61-16, 15, 17, …, 30" — the loop and 15 of the
     44 loose seeds, scattered over the window, could not be drawn) WHICH interchangeable boundaries a move
     encloses (ai.js classesOf: e.g. loose seeds) does not change the game — the search chose how many. The
     drawing picks them: starting from the move's two spots and the boundaries it must enclose, the nearest
     one of a class still wanted is added, then the next nearest to all chosen so far, and so on (a cluster
     round the move). Kept only if the position has the move's canonical form (it has, by the classes; a check). */
  function easyEnclosure(pos, mv) {
    if (mv.two || !mv.S.length) return mv;
    var fam = AI.families(pos).filter(function (f) { return f.r === mv.r && f.j === mv.j && f.i === mv.i && f.j2 === mv.j2 && f.i2 === mv.i2; })[0];
    if (!fam) return mv;
    var classes = AI.classesOf(pos, fam), reg = pos.regions[mv.r], S = [], want = {}, left = {};
    Object.keys(classes).forEach(function (sig) {
      var ks = classes[sig], c = ks.filter(function (k) { return mv.S.indexOf(k) >= 0; }).length;
      if (sig.indexOf('self:') === 0 && c > 0 && c < ks.length) { want[sig] = c; left[sig] = ks.slice(); }
      else ks.forEach(function (k) { if (mv.S.indexOf(k) >= 0) S.push(k); });
    });
    if (!Object.keys(want).length) return mv;
    /* a boundary's points: its spots and its curves (the ends of their pieces) — a loop to be enclosed is
       reached across its near side, not at its spots (Peter's game: the loop 61-16 has both its spots on the
       far side from 27 and 63) */
    var ptsOf = function (k) {
      var bd = reg.boundaries[k], on = {}, out = [];
      bd.forEach(function (t) { on[t] = 1; out.push([game.spots[t].x, game.spots[t].y]); });
      game.edges.forEach(function (e) { if (on[e.a] && on[e.b]) e.pieces.forEach(function (pc) { out.push(pc[3]); }); });
      return out;
    };
    var X0 = [game.spots[mv.x].x, game.spots[mv.x].y], pts = [X0, [game.spots[mv.y].x, game.spots[mv.y].y]], segs = [], kp = {};
    /* the boundaries that must be enclosed, and the way to each from the move's spot: the curve has to go
       there anyway, so what lies beside that way is enclosed at no cost */
    S.forEach(function (k) {
      var q = ptsOf(k), best = null, bd = Infinity;
      q.forEach(function (u) { var d = (u[0] - X0[0]) * (u[0] - X0[0]) + (u[1] - X0[1]) * (u[1] - X0[1]); if (d < bd) { bd = d; best = u; } });
      segs.push([X0, best]);
      pts = pts.concat(q);
    });
    var near = function (k) {                      // the squared distance from boundary k to the nearest point chosen so far
      var best = Infinity, q = kp[k] || (kp[k] = ptsOf(k));
      q.forEach(function (u) {
        pts.forEach(function (p) { var d = (p[0] - u[0]) * (p[0] - u[0]) + (p[1] - u[1]) * (p[1] - u[1]); if (d < best) best = d; });
        segs.forEach(function (g) { var d = G.distPointSeg(u, g[0], g[1]); if (d * d < best) best = d * d; });
      });
      return best;
    };
    for (;;) {
      var pick = null, pd = Infinity;
      Object.keys(want).forEach(function (sig) { if (want[sig] > 0) left[sig].forEach(function (k) { var d = near(k); if (d < pd) { pd = d; pick = [sig, k]; } }); });
      if (!pick) break;
      S.push(pick[1]); want[pick[0]]--; left[pick[0]].splice(left[pick[0]].indexOf(pick[1]), 1);
      pts = pts.concat(kp[pick[1]] || ptsOf(pick[1]));
    }
    var mv2 = AI.expand(fam, S.sort(function (u, v) { return u - v; }));
    if (mv2.S.join(',') === mv.S.join(',')) return mv;
    return AI.canonical(AI.apply(pos, mv2)) === AI.canonical(AI.apply(pos, mv)) ? mv2 : mv;
  }
  function enclosedSpots(pos, mv) { var e = {}; if (!mv.two) mv.S.forEach(function (k) { pos.regions[mv.r].boundaries[k].forEach(function (t) { e[t] = 1; }); }); return e; }
  /* rungs: those of LADDER the move may use; first: the candidates in the drawing as it is (else found) */
  function aiStart(a, rungs, first) {
    /* (thin branch: a move that does not fit is drawn thin — aiClimb — and tidied after; R and Z only if that fails.
       M, if checked, first — v246, Peter 11/7: "let's go with M first"; v215–v245 M was left out with thin moves) */
    a.rungs = rungs; a.used = []; a.failed = [];
    a.useM = rungs[0] === 'M'; a.mDone = false; a.next = a.useM ? 1 : 0;
    aiRound(a, first);
  }
  /* The candidates in the present drawing: the other computer's from what it sent; the computer's one move
     by its spots — the region and corner numbers may differ in a new drawing, the spots keep theirs: for
     each family between the two spots, the boundaries made of enclosed spots (a.enc) on one side, or on the
     other; the one giving the intended position (its key, or its canonical form). Then the easiest
     interchangeable boundaries in the new drawing (easyEnclosure). (v178: before, every way of enclosing
     was tried, at most 2^16 of them — "too many ways to enclose things here" with 44 loose seeds.) */
  function aiFind(a) {
    if (a.remote) return netCandidates(a.pos, a.remote);
    var out = null, enc = a.enc || {};
    AI.families(a.pos).forEach(function (fam) {
      if (out || !((fam.x === a.mx && fam.y === a.my) || (fam.x === a.my && fam.y === a.mx))) return;
      var bds = a.pos.regions[fam.r].boundaries, S = fam.others.filter(function (k) { return bds[k].every(function (t) { return enc[t]; }); });
      [S, fam.others.filter(function (k) { return S.indexOf(k) < 0; })].forEach(function (s) {
        if (out) return;
        var mv = AI.expand(fam, s), q = AI.apply(a.pos, mv);
        if (AI.gameKey(q) === a.key || (a.canon && AI.canonical(q) === a.canon)) out = mv;
      });
    });
    return out ? [easyEnclosure(a.pos, out)] : [];
  }
  function aiRound(a, first) {
    a.queue = first || aiFind(a); a.plain = []; a.second = false; a.plainThin = null; a.plainNote = null;
    if (!a.queue.length) { a.move = null; a.failed.push('the move was not found again in the new drawing'); aiClimb(a); return; }
    aiNext();
  }
  /* after A or R: the move in the new drawing */
  /* (v290) another move between the move's two spots that gives the intended position (its key or its canonical form)
     and has not been tried in this drawing yet — as aiFind, but every family between the spots, not the first */
  function aiEquivalent(a) {
    var cur = a.move;
    if (!cur || a.remote) return null;
    var id = function (mv) { return [mv.r, mv.j, mv.i, mv.j2, mv.i2, (mv.S || []).join('.')].join(':'); };
    var tried = a.equivTried || (a.equivTried = {}), enc = a.enc || {}, out = null;
    tried[id(cur)] = true;
    AI.families(a.pos).forEach(function (fam) {
      if (out || !((fam.x === a.mx && fam.y === a.my) || (fam.x === a.my && fam.y === a.mx))) return;
      var bds = a.pos.regions[fam.r].boundaries, S = fam.others.filter(function (k) { return bds[k].every(function (t) { return enc[t]; }); });
      [S, fam.others.filter(function (k) { return S.indexOf(k) < 0; })].forEach(function (sx) {
        if (out) return;
        var mv = AI.expand(fam, sx), q = AI.apply(a.pos, mv);
        if (!tried[id(mv)] && (AI.gameKey(q) === a.key || (a.canon && AI.canonical(q) === a.canon))) out = mv;
      });
    });
    if (!out) return null;
    tried[id(out)] = true;
    var e = easyEnclosure(a.pos, out);
    tried[id(e)] = true;
    return e;
  }
  function aiAgain(a) {
    a.equivTried = null;                           // (v290: in a new drawing every way may be tried again)
    a.an = E.analyse(game.spots, game.edges); a.pos = AI.fromAnalysis(a.an, game.spots);
    a.useM = false;                                // (M only in the first round)
    aiRound(a);
  }
  /* (v183: an attempt given up leaves no note or marks behind — Peter's hand move 108 was logged with the
     computer's "could not route around the marks") */
  function aiFailed(a, mv, why) {
    note = null; marksUsed = null;
    if (why !== 'plain' || a.second) { a.failed.push(a.text + ' (' + why + ')'); return; }
    a.plain.push(mv);
    if (!a.plainThin && a.thin && a.thin.mv === mv) a.plainThin = { thin: a.thin, text: a.text, brief: a.brief, expect: a.expect };   // (v237: what aiNext draws thin)
  }
  function aiNext() {
    var a = ai;
    while (a.queue.length) {
      var mv = a.queue.shift();
      a.move = mv; a.text = AI.describe(a.pos, mv); a.brief = AI.describeBrief(a.pos, mv); a.expect = AI.gameKey(AI.apply(a.pos, mv));
      a.making = false;
      var why = aiTry(mv, a.second);
      if (!why) { say(a.who + ' plays ' + a.brief + (a.making ? ' — making room for it…' : '…')); return; }
      aiFailed(a, mv, why);
    }
    /* The marks could not be applied. v237 (Peter 11/2: "Could we skip drawing the shortest curve altogether?"): with
       Allow thin moves, the move is drawn thin at once, with its marks — before, the shortest way was drawn first and
       kept only if it happened to be the move; in his 300-seed game it was another move 29 times, each taken back
       (an ordinary drawing, an undo) before the thin one. Without Allow thin moves: the shortest way, kept only if
       that IS the move (aiCommitted). */
    if (!a.second && a.plain.length && route.thin && a.plainThin) {
      var pt = a.plainThin;
      a.thin = pt.thin; a.move = pt.thin.mv; a.text = pt.text; a.brief = pt.brief; a.expect = pt.expect;
      a.plain = []; a.plainThin = null;
      log(a.who + ': the marks of ' + a.text + ' could not be applied' + (a.plainNote ? ' (' + a.plainNote.replace(/ — drawn the shortest way$/, '') + ')' : '') + ': drawn thin.');
      a.plainNote = null;
      say(a.who + ' plays ' + a.brief + '…');
      aiClimb(a); return;
    }
    if (!a.second && a.plain.length) {
      a.second = true; a.queue = a.plain; a.plain = []; aiNext(); return;
    }
    a.second = false;
    aiClimb(a);
  }
  /* The next rung switched on: A or R, then the move again (afterRelay, aiAgain); Z, with the move. */
  function aiClimb(a) {
    /* (v257) Delayed tidying: untidied thin curves in or on the move's region — R first, once for the move
       (aiAgain tries the move again in the new picture; if it still does not fit it comes back here and is drawn thin) */
    if (route.delayedTidy && route.thin && route.autoAI.R && a.thin && a.thin.mv === a.move && !a.thin.tried && !a.preR && thinNear(a.thin.ar) >= route.tidyAfter) {
      a.preR = true;
      log(a.who + ': ' + a.text + ' does not fit, and its region has ' + thinNear(a.thin.ar) + ' untidied thin move' + (thinNear(a.thin.ar) === 1 ? '' : 's') + ': rearranging (R) first (Delayed tidying, R at ' + route.tidyAfter + ').');
      ai = null; a.used.push('R'); aiResume = a;
      relayDrawing('redraw');
      if (relaying) return;
      aiResume = null; ai = a; a.used.pop();
    }
    if (route.thin && a.thin && a.thin.mv === a.move && !a.thin.tried) {   // (thin branch: the move drawn thin)
      a.thin.tried = true; ai = a;
      thinDraw(a.thin.ar, a.thin.y, function (why) {   // (committed: aiCommitted judges it; else the Room menu's checked steps, below)
        ai = a; a.failed.push(a.text + ' (even thin: ' + why + ')');
        /* (v290, Peter 11/17) before anything else, a move that gives the same position (its canonical form) in
           another way — another region or other corners: in the series' 500-seed game 381 → 1489 in a sliver of a
           region could not be drawn even thin (since v290 it can: moves.js, the ends inside the corner), R was refused
           and the game stopped; the retry found the same position as a move in the region next to it and drew it at
           once. (v287 tried "the same move from its other end" instead — built on a wrong reading; it did not help.) */
        var eq = aiEquivalent(a);
        if (eq) {
          log(a.who + ': ' + a.text + ' could not be drawn even thin — trying ' + AI.describe(a.pos, eq) + ', which gives the same position.');
          aiRound(a, [eq]);
          return;
        }
        aiClimb(a);
      });
      return;
    }
    /* (v246, Peter 11/7: "if a thin move cannot be drawn it stops, explains, and asks for manual input" — "of course
       the auto M A and Z should still work if selected") a move that could not be drawn even thin, or was drawn thin
       as another move, goes on to the steps checked in the Room menu for the computer (below), and when none is left
       the game stops: aiStops says why and offers R or Z by hand, or the player set to Human. Before (v215–v245) Z was
       then added whatever the Room menu said — in Peter's 20-seed game of 11/7, with R off for the computer, a Z
       nobody had asked for. */
    while (a.next < a.rungs.length) {
      var k = a.rungs[a.next++];
      if (k === 'M' || (k === 'Z' && !a.move)) continue;   // (M: in the first round only, aiTry)
      ai = null; a.used.push(k);
      if (k === 'Z') {
        var f = { a: a, mv: a.move, player: game.player, text: a.text, brief: a.brief, onFail: function () { ai = a; aiClimb(a); } };
        log(a.who + (a.remote ? ': its move ' + a.sent : '') + ' could not be drawn as intended: ' + a.failed.join('; ') + '. Drawing the picture afresh (Z) with ' + a.text + ', as the Room menu says.');
        relayDrawing('fresh', f);
      } else {
        log(a.who + (a.remote ? ': its move ' + a.sent : '') + ' could not be drawn as intended: ' + a.failed.join('; ') + '. Rearranging the drawing (' + k + ') to try again, as the Room menu says.');
        aiResume = a;
        relayDrawing('redraw');
      }
      if (relaying) return;
      aiResume = null; ai = a; a.used.pop();      // (could not start: the next)
    }
    aiStops(a);
  }
  function aiStops(a) {                            // 3.
    ai = null; note = null; marksUsed = null;
    var after = a.used.length ? ', even after ' + ladderText(a.used) : '';
    if (a.replay) {                                // (v261) the replay pauses before the move; Space tries it again
      aiHalt = true;
      log(a.who + ': move ' + (game.moves + 1) + ' of the game, ' + a.sent + ', could not be drawn here' + after + ': ' + a.failed.join('; ') + '. The replay pauses — R or Z by hand, then Space tries the move again; View → Stop the replay ends it.');
      say('Move ' + (game.moves + 1) + ' of the game, ' + a.sent + ', could not be drawn here' + after + '.   R or Z by hand, then Space tries it again   —   View → Stop the replay ends the replay', true);
      draw();
      return;
    }
    if (a.remote) {                                // the other computer's move (v79): refused there and taken back
      log(a.who + ': its move ' + a.sent + ' could not be drawn here' + after + ': ' + a.failed.join('; ') + (net && net.role === 3 ? '.' : '. It is refused and taken back there.'));
      if (!(net && net.role === 3)) say('The move of the other computer could not be drawn here' + after + '; it was refused and taken back there.', true);
      draw();
      a.done(false, 'no way to draw it' + after);
      return;
    }
    var t0 = a.text || a.text0 || (a.mx + 1) + ' → ' + (a.my + 1);
    aiStopped = { here: a.here, key: a.key, mx: a.mx, my: a.my, enc: a.enc, canon: a.canon, text: t0, brief: a.brief || a.brief0 || t0, verdict: a.verdict, atMove: game.moves, hist: history.length };
    log(a.who + ' cannot draw its move ' + aiStopped.text + ' as intended' + after + ': ' + a.failed.join('; ') + '. The game stops here.');
    say(a.who + ' cannot draw its move ' + aiStopped.brief + ' as intended' + after + ': the game stops here.   R or Z: redraw, and it tries again — or set ' + playerName(game.player) + ' to Human and draw a move by hand', true);
    draw();
  }
  /* A move that ended without a commit — the watch found the page idle
     (nothing relaxing, no room being made) with the move count unchanged: a
     refusal for lack of room, room that could not be made, a curve too close
     — wherever the human would now press M, R or click elsewhere. Any room
     made on the way stays (its own undo step). On to the next move. */
  function aiRefused(why) {
    var a = ai;
    a.failed.push(a.text + ' (' + why + ')');
    armed = null; pendingRoom = null; roomSnapshot = false; lastTry = null; note = null; marksUsed = null;
    aiNext();
  }
  var AI_WATCH_MS = 100;                          // how often the watch looks
  function aiWatch() {
    var a = ai;
    if (!a || a.timer || a.moves0 !== game.moves) return;   // over: cancelled, or committed (aiCommitted clears ai)
    if (band || relaying || roomBusy || routeBusy || roomCheck) { setTimeout(aiWatch, AI_WATCH_MS); return; }
    aiRefused((a.lastWarn || 'refused').replace(/\s{2,}.*$/, ''));
  }
  /* Hand the move to the router. Null when the band has started (or room is
     being made for it); else why not ('plain': the marks cannot be applied —
     with `plain` the shortest way is drawn instead, by the corners the move
     names, and aiCommitted keeps it only if it is the move). */
  function aiTry(mv, plain) {
    var a = ai, an = a.an, pos = a.pos, reg = an.regions[mv.r], x = mv.x, y = mv.y, X = game.spots[x], pa = [X.x, X.y];
    var probe = X.deg === 2 ? cornerProbe(an, reg.boundaries[mv.j], mv.i) : pa;
    var st = { from: x, pts: [probe], side: null, targets: {}, planners: {}, dest: -1, loop: false };
    st.obs = R.buildObstacles(game, SPOT_R); st.an = an;
    hush++;
    try { updateSide(st, probe); var ok = arm(st); } finally { hush--; }
    if (!ok && route.thin) {                       // (thin branch: no room to start the ordinary way — the move is known, drawn thin (aiClimb))
      ok = true;
      armed = { a: x, spot: pa, start: st.side || probe, obs: st.obs, planner: st.planner, targets: {}, blocked: {}, an: an,
                marks: {}, arcMarks: {}, markedSpots: {}, region: reg, boundary: mv.j, thinOnly: true };   // (thinOnly: no planner — nothing for M to make room with, v246)
    }
    if (!ok) return 'cannot start at spot ' + (x + 1);
    var ar = armed; armed = null;
    if (ar.region.key !== reg.key) {
      /* (thin branch: the side probe, 12 px off the spot, can lie beyond a curve drawn thin — the region and
         the boundary are known from the move itself) */
      if (!route.thin) return 'the side of spot ' + (x + 1) + ' was not found';
      ar.region = reg; ar.boundary = mv.j;
    }
    /* (thin branch: loose seeds are interchangeable for the computer's move — moves.js thinMarked.) (v321) Not for a REPLAYED
       move: later moves name the seeds, so the game's own must be enclosed — in the soft trial's replay of the 200-seed
       series game (12/7) move 75, 224 → 264 round the seeds 55 and 158, was drawn thin round two other seeds, taken back
       (v319's check), and the replay paused */
    ar.seedsAlike = !a.replay;
    a.thin = { mv: mv, ar: ar, y: y, tried: false };   // (thin branch: what aiClimb draws thin if the move does not fit)
    var Y0 = game.spots[y];
    if (y !== x && Y0.deg === 2) {                 // y has two corners: arrive by the one the move names (v85, the router's target side; v112: also in the second round — the move is its corners)
      var pby = cornerProbe(an, reg.boundaries[mv.j2], mv.i2);
      ar.bdir = [pby[0] - Y0.x, pby[1] - Y0.y];   // (v112: kept, so that the side can be found again after making room — arrivalSide)
      if (Rm.slidable(game, y)) { var spy = Rm.spline(game, y), pny = Rm.pointAt(spy, spy.u); ar.bsign = ar.bdir[0] * pny.n[0] + ar.bdir[1] * pny.n[1] > 0 ? 1 : -1; }
      ar.bside = sideTest(y, ar.bdir);
    }
    /* (v112: the marks and the arc first — making room, below, tries the move itself with them, and
       draws it with them afterwards; before, a move that needed room was tried and drawn without its
       marks, the shortest way) */
    if (!mv.two) {                                // which boundaries the arc from x to y takes with it
      var bd = pos.regions[mv.r].boundaries[mv.j], W = bd.slice(mv.i).concat(bd.slice(0, mv.i)), pI = (mv.i2 - mv.i + W.length) % W.length;
      var wA = W.slice(1, pI), wB = W.slice(pI + 1);   // the spots strictly inside each arc
      var only = function (arr, other) { return arr.filter(function (s) { return s !== x && s !== y && other.indexOf(s) < 0; }); };   // on that arc alone (a spot on both has no side)
      var arcA = only(wA, wB), arcB = only(wB, wA), S = mv.S, arc = null;
      if (pI > 0) {
        if (arcA.length) arc = arcA[0];
        else if (arcB.length && !mv.S.length) {   // no spot on the arc from x to y: mark the other arc and the complement
          /* (v178: only when nothing is to be enclosed. With boundaries to enclose, they are marked themselves
             with the arc's half-edges (mArc, below), which the barrier route needs — the complement put the
             window's edge on the wrong side: Peter's 60-seed game, 27 → 63 enclosing 61-16 and 14 seeds,
             marked the other 31 and was drawn as another move) */
          arc = arcB[0];
          S = [];
          pos.regions[mv.r].boundaries.forEach(function (b2, k) { if (k !== mv.j && mv.S.indexOf(k) < 0 && b2.some(function (s) { return AI.lives(pos, s) > 0; })) S.push(k); });
        }
        /* v112: the arc that goes with the marked side, exactly — the half-edges from corner i to corner
           i2 (engine names: half-edge k leaves the k-th corner), or the rest when the complement is marked;
           the barrier route (barrierCandidates) needs no spot on it to tell the arcs apart */
        var arcAH = [];
        for (var t = 0; t < pI; t++) arcAH.push((mv.i + t) % W.length);
        ar.mArc = S === mv.S ? arcAH : W.map(function (s, k) { return k; }).filter(function (k) { return arcAH.indexOf(k) < 0; });
      }
      S.forEach(function (k) { ar.marks[k] = true; });
      if (arc !== null) ar.arcMarks[arc] = true;
      /* no spot on either arc and nothing to enclose, in the outside region: the loop must go round NOTHING —
         markedRoute's parity search with every other boundary on the outside's side (v85; before, the shortest way,
         which enclosed whatever lay in it, "the router drew … enclosing 4 instead") */
      if (arc === null && pI > 0 && !S.length && reg.key === -1 && reg.boundaries.length > 1) ar.encloseNone = true;
      Object.keys(ar.arcMarks).forEach(function (i) { ar.markedSpots[i] = true; });
      Object.keys(ar.marks).forEach(function (k) { reg.boundaries[k].spots.forEach(function (j) { ar.markedSpots[j] = true; }); });
    }
    /* reachable, but not by the intended corner: that is room too (v112: before, the second round drew
       it by the other corner — another move) */
    var sided = !!(ar.bside && ar.targets[y] && !ar.planner.reachable([Y0.x, Y0.y], ar.bside));
    if (!ar.targets[y] && !ar.blocked[y]) return 'spot ' + (y + 1) + ' cannot be reached from that side';
    a.moves0 = game.moves; a.lastWarn = null;
    if (!ar.targets[y] || sided) {                 // the rules allow it, the room does not: as for a click — M's machinery, if the computer's M is on (and not used yet for this move)
      if (!a.useM || a.mDone || ar.thinOnly) return 'no room to reach spot ' + (y + 1) + (sided ? ' by the intended corner' : '');
      armed = ar; hush++;
      try { explainBlocked(y); } finally { hush--; }
      if (!roomBusy) { armed = null; pendingRoom = null; return 'no room to reach spot ' + (y + 1) + (sided ? ' by the intended corner' : ''); }
      a.making = true;                             // (explainBlocked's and makeRoom's messages were hushed: aiNext says what the gray means)
      setTimeout(aiWatch, AI_WATCH_MS);
      return null;
    }
    marksUsed = Object.keys(ar.markedSpots).map(Number).sort(function (u, v) { return u - v; });
    if (Object.keys(ar.marks).length || Object.keys(ar.arcMarks).length || ar.encloseNone || ar.mArc) {
      /* v139: the marked route in the worker; aiNext goes on from here when it comes back */
      var moves0 = game.moves;
      if (routeAsync(ar, y, true, function (mr) {
        if (ai !== a || game.moves !== moves0) return;   // (cancelled meanwhile)
        var why = aiRouted(a, mv, plain, ar, true, mr);
        if (!why) { if (a.making) say(a.who + ' plays ' + a.brief + ' — making room for it…'); return; }
        aiFailed(a, mv, why); aiNext();
      })) return null;
      hush++;
      try { var mr = markedRoute(ar, y); } finally { hush--; }
      return aiRouted(a, mv, plain, ar, true, mr);
    }
    return aiRouted(a, mv, plain, ar, false);
  }
  /* v181: the move could not even be started for lack of room (no loop could be started, or the band
     refused its route as too close): M's turn, as when the band ends too close (finishBand) — null when
     room is being made; false when M is off or used (then the reason goes on up the ladder). */
  function aiNoRoom(a, x, y, ar, msg) {
    if (!a.useM || a.mDone || (ar && ar.thinOnly)) return false;
    lastTry = { ar: ar };
    refuseForRoom(x, y, msg, null, null);
    if (!roomBusy) { armed = null; pendingRoom = null; lastTry = null; return false; }
    a.making = true;
    setTimeout(aiWatch, AI_WATCH_MS);
    return null;
  }
  /* aiTry's second half (v139: after the marked route, which may come from the worker): the route, the band.
     Null when the band has started or room is being made; else why not, as aiTry. */
  function aiRouted(a, mv, plain, ar, marked, mr) {
    var x = mv.x, y = mv.y, X = game.spots[x], pa = [X.x, X.y];
    var P, Y = game.spots[y], pb = [Y.x, Y.y];
    if (marked) {
      if (!mr) {
        /* no room round the marks: M's machinery, as for a click (v112: before, the computer gave the move up) */
        if (ar.why === 'room' && a.useM && !a.mDone && !ar.thinOnly) {
          armed = ar;
          var sync = true, started = null, moves0 = game.moves;
          explainMarkedNoRoom(y, true, function (making) {   // (v139: may come back later, from the worker)
            if (sync) { started = making; return; }
            if (ai !== a || game.moves !== moves0) return;
            if (making) { a.making = true; say(a.who + ' plays ' + a.brief + ' — making room for it…'); setTimeout(aiWatch, AI_WATCH_MS); return; }
            armed = null; pendingRoom = null;
            aiFailed(a, mv, 'no room round the marks'); aiNext();
          });
          sync = false;
          if (started === null) return null;      // (the search is in the worker)
          if (started) { a.making = true; setTimeout(aiWatch, AI_WATCH_MS); return null; }
          armed = null; pendingRoom = null;
        }
        return ar.why === 'room' ? 'no room round the marks' : 'no route round the marks';
      }
      if (mr.plain && !plain) { if (!a.plainNote) a.plainNote = note; note = null; return 'plain'; }
      if (mr.plain) log(a.who + ': the marks of ' + a.text + ' could not be applied' + (note ? ' (' + note + ')' : '') + ': drawn the shortest way.');
      if (!mr.plain) P = G.resample(mr.path, STEP);
    }
    if (!P && y === x) {
      var lp = loopStart(game, x, ar.obs);
      if (!lp) return aiNoRoom(a, x, y, ar, 'No room for a loop at spot ' + (x + 1) + '.') === null ? null : 'no room for a loop';
      P = G.resample(lp, STEP);
    } else if (!P) {
      var path = ar.planner.pathTo(pb, ar.bside);   // (v112: by the intended corner of y — v85's target side was set but not passed here)
      if (!path) return 'no route found';
      P = G.resample([pa].concat(path, [pb]), STEP);
    }
    var rt = makeBand(x, y, P, ar.obs);
    if (typeof rt === 'string') return /^No room/.test(rt) && aiNoRoom(a, x, y, ar, rt) === null ? null : rt;
    band = rt; lastTry = { ar: ar };               // (a refusal for lack of room arms again and makes room, as for a click)
    if (route.animate) requestAnimationFrame(animateBand); else setTimeout(finishBand, 0);   // (not synchronous: finishBand may come back here)
    setTimeout(aiWatch, AI_WATCH_MS);
    return null;
  }
  function aiCommitted() {
    var a = ai; ai = null;
    var gotPos = AI.fromAnalysis(E.analyse(game.spots, game.edges), game.spots), got = AI.gameKey(gotPos);
    if (a.remote) {                                // the other computer's move (v79): the drawn position must be the one sent (or its mirror image)
      if ((got === a.remote.key || got === a.remote.mkey) && a.replay && a.remote.enclosed && !replaySameSide(a.remote.enclosed)) {   // (v319: drawn the other way round)
        log('    ' + a.who + ': ' + a.text + ' enclosed other spots than in the game replayed (the other way round, or other seeds); taken back.');
        undoStep();
        a.failed.push(a.text + ' (enclosed other spots than in the game)');
        ai = a; aiNext();
        return;
      }
      if (got === a.remote.key || got === a.remote.mkey) { log('    ' + a.who + ': ' + a.sent + (a.replay ? ' drawn as in the game replayed' : ' drawn as on the other computer') + (a.fresh ? ', in a picture drawn afresh' : '') + '.'); a.done(true); return; }
      log('    ' + a.who + ': ' + a.text + ' was drawn as another move than the one ' + (a.replay ? 'in the game replayed' : 'sent') + ' (' + a.sent + '); taken back.');
      undoStep();                                  // (the move's own snapshot; the log line of the move stays, followed by this one)
      a.failed.push(a.text + ' (drawn as another move)');
      ai = a; aiNext();
      return;
    }
    /* "as intended" = the same game (v111): the intended position exactly, or one with the same
       canonical form (ai.js: what the game depends on — e.g. its mirror image, which the router
       draws where an arc has no spot to say which side is which; the computer itself takes moves
       with the same canonical form for one and the same move) */
    var same = got === a.expect || AI.canonical(gotPos) === AI.canonical(AI.apply(a.pos, a.move));
    if (!same) {                                   // not the intended move (v111): taken back, as for the other computer's moves
      /* which move was drawn (v227: read off the drawing, as aiFind does — the boundaries in the drawn region
         that holds the new spot on one side, or on the other; before, up to 2^16 subsets were tried, each
         keyed in full, which held the page for seconds — 3.4 s in a 30-seed game) */
      var other = null, z = a.pos.n, R1 = gotPos.regions.filter(function (rg) { return rg.boundaries.some(function (bd) { return bd.indexOf(z) >= 0; }); })[0], inR1 = {};
      if (R1) R1.boundaries.forEach(function (bd) { bd.forEach(function (t) { inR1[t] = 1; }); });
      AI.families(a.pos).forEach(function (fam) {
        if (other || !((fam.x === a.move.x && fam.y === a.move.y) || (fam.x === a.move.y && fam.y === a.move.x))) return;
        var bds = a.pos.regions[fam.r].boundaries, S = fam.others.filter(function (k) { return bds[k].every(function (t) { return inR1[t]; }); });
        [S, fam.others.filter(function (k) { return S.indexOf(k) < 0; })].forEach(function (sub) {
          if (other) return;
          var mv = AI.expand(fam, sub);
          if (AI.gameKey(AI.apply(a.pos, mv)) === got) other = AI.describe(a.pos, mv) + ' (corners ' + mv.i + ' → ' + mv.i2 + ')';
        });
      });
      var drawn = other ? other + ', a legal move, not the one intended' : 'NO LEGAL MOVE';
      log('    ' + a.who + ' intended ' + a.text + ' (corners ' + a.move.i + ' → ' + a.move.i2 + '); ' + (a.fresh ? 'drawn afresh as ' : 'the router drew ') + drawn + '; taken back.');
      if (!other) { log('    BUG: the drawn position is no legal move from ' + (a.move.x + 1) + ' to ' + (a.move.y + 1) + '. Please save the game.'); say('The computer\'s move was not drawn as a legal move (a bug: please save the game).', true); }
      undoStep();                                  // (the move's own snapshot; the log line of the move stays, followed by this one)
      a.failed.push(a.text + ' (drawn as another move)');
      ai = a; aiNext();
      return;
    }
    /* the exact verdict — not after the move that ends the game, where the game-over line says it (v100, Peter) */
    if (a.verdict && game.phase !== 'over') { log('    ' + a.who + ' ' + a.verdict + ' (the search saw the whole game).'); statusEl.textContent += '   —   ' + a.who + ' ' + a.verdict; }
    log('    ' + a.who + ' intended ' + a.text + ': drawn as intended' + (a.fresh ? ', in a picture drawn afresh' : '') + (got === a.expect ? '.' : ' (an equivalent position: the same canonical form).'));
  }
  function showPlayerRows(p) {
    var panel = document.getElementById('opt-player' + p).closest('.menu-panel');
    /* (v263, Peter 11/11: "let's have a setting pop up when needed") the random games are also how a parity search breaks
       a tie among moves of equal value (aiTieBreak) — its rows shown for it too, as the games per tied move */
    var kind = players[p].kind, mc = kind === 'montecarlo', par = kind === 'parity' || kind === 'sharp';
    panel.querySelectorAll('.row.montecarlo').forEach(function (r) {   // (v74: all the rows, not the first)
      r.classList.toggle('hidden', !mc && !par);
      var t = r.firstChild, first = r.querySelector('input').id.indexOf('opt-trials') === 0;
      t.nodeValue = first ? (par ? 'Ties: random games per tied move ' : 'Random games per move ') : (par ? '\u2026 or seconds for the tie ' : '\u2026 or seconds per move ');
    });
    panel.querySelectorAll('.row.parity').forEach(function (r) { r.classList.toggle('hidden', players[p].kind !== 'parity' && players[p].kind !== 'sharp'); });   // (v173: fast and sharp share the rows)
  }
  /* A player's kind and parameters into `players` and the Player menu, without the menu's own logging
     (v185: Load game; the caller lets a computer move) */
  function showPlayerFields(p) {
    var o = players[p];
    document.getElementById('opt-player' + p).value = o.kind;
    document.getElementById('opt-trials' + p).value = o.mcSeconds ? '' : o.trials;
    document.getElementById('opt-mcsec' + p).value = o.mcSeconds || '';
    document.getElementById('opt-depth' + p).value = o.parSeconds ? '' : o.depth;
    document.getElementById('opt-parsec' + p).value = o.parSeconds || '';
    document.getElementById('opt-name' + p).value = o.name || '';
    showPlayerRows(p);
  }
  function applyPlayers(ps) {
    var kinds = ['human', 'random', 'montecarlo', 'parity', 'sharp'];
    [1, 2].forEach(function (p) {
      var o = ps[p];
      if (!o || kinds.indexOf(o.kind) < 0) return;
      var num = function (v, least) { return typeof v === 'number' && v >= least ? v : null; };
      players[p] = { kind: o.kind, trials: Math.floor(num(o.trials, 1) || players[p].trials), depth: Math.floor(num(o.depth, 1) || players[p].depth),
                     mcSeconds: num(o.mcSeconds, 0.1), parSeconds: num(o.parSeconds, 0.1), name: typeof o.name === 'string' ? o.name : players[p].name || '' };   // (v323: name; files before it keep the field's)
      showPlayerFields(p);
    });
  }
  function playerText(p) {
    var o = players[p];
    if (o.kind === 'montecarlo') return kindName(o.kind) + (o.mcSeconds ? ', ' + o.mcSeconds + ' s' : ', ' + o.trials + ' games') + ' per move';
    if (o.kind === 'parity' || o.kind === 'sharp') return kindName(o.kind) + (o.parSeconds ? ', ' + o.parSeconds + ' s per move' : ', depth ' + o.depth);
    return kindName(o.kind);
  }
  /* (v323) a player's name, for File → Save the moves as text; over the net it goes to the other computer ('name') */
  [1, 2].forEach(function (p) {
    var f = document.getElementById('opt-name' + p);
    f.addEventListener('change', function () {
      players[p].name = f.value.trim(); f.value = players[p].name;
      log('Player ' + p + ' (' + playerName(p) + ') is called ' + (players[p].name || '— (no name)') + '.');
      if (net && net.role === p && net.session.sendName) net.session.sendName(players[p].name);
      if (net && net.role === 1) netPublish();
    });
  });
  [1, 2].forEach(function (p) {
    var sel = document.getElementById('opt-player' + p);
    var rows = function () { showPlayerRows(p); };
    sel.addEventListener('change', function () {
      players[p].kind = sel.value; rows();
      log('Player ' + p + ' (' + playerName(p) + '): ' + kindName(sel.value) + '.');
      if (sel.value === 'human' && ai && (ai.timer || ai.thinking)) aiCancel();
      if (game.phase === 'play' && game.moves === 0 && !net) { aiHeld = true; if (ai && ai.timer) aiCancel(); }   // (v95: a computer's first move waits for N)
      sayTurn(); maybeAI();
    });
    /* games or seconds, depth or seconds: filling in one empties the other (Peter, 9/27) */
    var pair = function (countId, countKey, secId, secKey, least) {
      var cEl = document.getElementById(countId + p), sEl = document.getElementById(secId + p);
      cEl.addEventListener('input', function () { if (cEl.value === '') return; players[p][countKey] = Math.max(least, Math.floor(Number(cEl.value)) || least); players[p][secKey] = null; sEl.value = ''; });
      sEl.addEventListener('input', function () { if (sEl.value === '') { players[p][secKey] = null; cEl.value = players[p][countKey]; return; } players[p][secKey] = Math.max(0.1, Number(sEl.value) || 0.1); cEl.value = ''; });
    };
    pair('opt-trials', 'trials', 'opt-mcsec', 'mcSeconds', 1);
    pair('opt-depth', 'depth', 'opt-parsec', 'parSeconds', 1);
    /* Same as Player q (v128, Peter): this player's kind and parameters set to the other's */
    document.getElementById('cmd-same' + p).addEventListener('click', function () {
      if (sel.disabled) return;                    // (humans only over the net)
      var q = 3 - p, o = players[q];
      ['trials', 'depth', 'mcSeconds', 'parSeconds'].forEach(function (k) { players[p][k] = o[k]; });
      [['opt-trials', 'trials'], ['opt-mcsec', 'mcSeconds'], ['opt-depth', 'depth'], ['opt-parsec', 'parSeconds']].forEach(function (f) {
        document.getElementById(f[0] + p).value = document.getElementById(f[0] + q).value;
      });
      log('Player ' + p + ' set the same as Player ' + q + '.');
      sel.value = o.kind; sel.dispatchEvent(new Event('change'));   // (logs the kind, shows its rows, and lets a computer move)
    });
    sel.value = players[p].kind;                   // the defaults into the menu
    if (players[p].parSeconds) { document.getElementById('opt-parsec' + p).value = players[p].parSeconds; document.getElementById('opt-depth' + p).value = ''; }
    if (players[p].mcSeconds) { document.getElementById('opt-mcsec' + p).value = players[p].mcSeconds; document.getElementById('opt-trials' + p).value = ''; }
    rows();
  });

  /* ---------------- two computers (menu Net, v79) ----------------
     Peter, 9/27. Host and guest meet in a Firebase room named by a three-
     digit code (net.js: the transport, the protocol, the safeguards; the
     Firebase project is Backgammon's, the rooms `rooms/sprouts<code>` — see net.js). Only the
     moves travel: the other computer's move arrives as its two spots and
     the position it made (ai.js gameKey, and its mirror image's), the moves
     between those spots that make that position are found here (`netCandidates`)
     and handed to the computer players' machinery (`aiNext` → `aiTry` →
     the router; `aiCommitted` checks the drawn position and takes back a
     move the router drew as another one); R once when nothing can be
     drawn, then the move is REFUSED and taken back on the other computer.
     The host is Player 1 and the only one to start games; the guest lays
     the same number of spots out in its own way (all isolated spots are
     alike). Either side undoes; U undoes the last move whoever made it.
     My page is gray (netGray) whenever I cannot move: after my move or undo
     until the other computer has drawn / undone it (the ack), and all through
     the other computer's turn; I take no input meanwhile, nor while the
     other computer's move is being drawn here (netBlock). Two actions at once: the host's wins, the guest's is
     reverted (netRedo keeps what an undo removed). Each computer keeps its
     own picture, settings, colors, A and R. */
  var net = null;        // { session, role (1 host, 2 guest), code, started, kinds (the Player menus before) } while connected
  var netAllow = false;  // the guest's newGame at the host's word (its own N is refused)
  var netRedo = null;    // what my undo took off, kept until it is acknowledged (the host's action may win and put it back)
  /* Backgammon's Firebase project (its web config is meant to be public; the database rules decide what may be written). */
  var FIREBASE_CONFIG = {
    apiKey: 'AIzaSyDhjX4ULNwwHs4etViXMEqmsoDImVR8UBw', authDomain: 'pabg-1b336.firebaseapp.com',
    databaseURL: 'https://pabg-1b336-default-rtdb.firebaseio.com', projectId: 'pabg-1b336', appId: '1:1016658098456:web:41b4fd6992668c2d77c66d'
  };
  var fbDb = null;
  function firebaseDb() {
    if (fbDb) return fbDb;
    if (typeof firebase === 'undefined') { say('The Firebase library did not load (no internet?): no play over the net.', true); return null; }
    try { if (!firebase.apps.length) firebase.initializeApp(FIREBASE_CONFIG); fbDb = firebase.database(); }
    catch (e) { say('Firebase could not be started: ' + e.message, true); return null; }
    return fbDb;
  }
  /* Gray while I cannot move (Peter, 9/27): my action on its way, no game yet, or the other computer's turn. */
  function netGray() { return !!(net && net.role !== 3 && (net.session.waiting || (net.role === 2 && !net.started) || (game.phase === 'play' && game.player !== net.role))); }
  /* Why I may not act now, or null. anyTurn: the action is not a move (undo, moving a spot), so the turn does not matter. */
  function netBlock(anyTurn) {
    if (!net) return null;
    if (net.role === 3) return 'You are watching room ' + net.code + ': only the host and the guest play (Net → Leave to play alone).';
    if (net.session.waiting) return 'Waiting for the other computer…';
    if (net.session.busy || (aiResume && aiResume.remote)) return 'The other computer\'s move is being drawn here — a moment.';
    if (net.role === 2 && !net.started) return 'Waiting for the host to start a game.';
    if (!anyTurn && game.phase === 'play' && game.player !== net.role) return playerName(game.player) + ' on the other computer is to move.';
    return null;
  }
  function mirrorPos(pos) { return { n: pos.n, deg: pos.deg, regions: pos.regions.map(function (r) { return { boundaries: r.boundaries.map(function (b) { return b.slice().reverse(); }) }; }) }; }
  function netKeys() { var pos = AI.fromAnalysis(E.analyse(game.spots, game.edges), game.spots); return { key: AI.gameKey(pos), mkey: AI.gameKey(mirrorPos(pos)) }; }
  function netState() { var k = netKeys(); return { k: game.moves, key: k.key, mkey: k.mkey, fresh: !net.started, name: net.role === 1 || net.role === 2 ? players[net.role].name || '' : '' }; }   // (v323: name — my player's, for the other computer's record)
  /* My move a → b just made, for the other computer: the two spots, the
     spots of one of the two regions it made (a one-boundary move; null for
     two boundaries) without the move's own, and the position's keys. */
  function netDescribe(a, b) {
    var z = game.spots.length - 1, an = E.analyse(game.spots, game.edges), k = netKeys();
    var regs = an.regions.filter(function (r) { return r.spots.indexOf(z) >= 0; });
    var inside = regs.length > 1 ? regs[0].spots.filter(function (s) { return s !== a && s !== b && s !== z; }) : null;
    return { x: a, y: b, inside: inside, key: k.key, mkey: k.mkey };
  }
  /* ---------- View → Replay the game (v261, Peter 11/10) ----------
     A seeded Random game did not repeat across versions: the drawing chooses WHICH interchangeable seeds a move
     encloses (easyEnclosure), and after one such choice the same random numbers picked other moves (the 50-seed
     game of v253 and v260 parted at move 18: 16, 17, 29, 44 enclosed there, 16, 17, 29, 33 here). Replay plays
     the game's OWN moves instead, from its seeds where they first stood: each move is read off the game's final
     picture — moves 1 … m of it, the curves of later moves left out, ARE the position after move m (the picture
     never changes a position) — as the two spots, the spots on one side and the position's keys, the form a
     move takes to the other computer in net play; it is found here by netCandidates and drawn by the computer's
     ladder (aiStart), as the other computer's move is. Both sides play (isAI) while it runs; Space pauses it
     (aiHalt), U takes moves back and the replay goes on from there; View → Stop the replay hands the game to the
     players of the Player menus. The game must not have spots added by hand during play (their numbers would
     sit between the moves' spots). */
  var replay = null;   // { src: the game replayed (its final state), n0: its seeds, total: its moves, stopping }
  function setReplayLabel() { document.getElementById('cmd-replay').textContent = replay ? 'Stop the replay' : 'Replay the game'; }
  function replayCommand() {
    if (replay) {
      replay.stopping = true;
      if (ai && ai.timer) aiCancel();
      if (!(ai || band || relaying || roomBusy || routeBusy || measuring)) maybeAI();
      else say('The replay stops after the move being drawn.', true);
      return;
    }
    if (net) { say('Not while connected to another computer.', true, null, true); return; }
    if (ai || band || relaying || roomBusy || routeBusy || measuring) { say('Busy (' + busyWith() + '): try again when that is finished.', true, null, true); return; }
    if (browsing) { say('Go forward to the end of the game first (>), then replay it.', true, null, true); return; }
    if (game.phase === 'place' || !game.moves) { say('There are no moves to replay: load a game, or play one, first.', true, null, true); return; }
    var src = JSON.parse(JSON.stringify(game)), M = src.moves, n0 = src.spots.length - M, m;
    for (m = 0; m < M; m++) {
      var e1 = src.edges[2 * m], e2 = src.edges[2 * m + 1];
      if (!e1 || !e2 || e1.b !== n0 + m || e2.a !== n0 + m) { say('This game cannot be replayed: spots were added by hand during play.', true, null, true); return; }
    }
    if (src.edges.length !== 2 * M) { say('This game cannot be replayed: its curves do not match its moves.', true, null, true); return; }
    var idx = [];
    for (m = 0; m < n0; m++) idx.push(m);
    var W = stage.clientWidth, H = stage.clientHeight, first = firstPlaces(idx, W, H), noStart = !idx.every(function (i) { return firstAt[i]; });
    game = { W0: W, H0: H, edges: [], player: src.edges[0].player || 1, moves: 0, added: 0, phase: 'play', rules: src.rules || document.getElementById('opt-rules').value,
             spots: idx.map(function (i) { return { x: first[i][0], y: first[i][1], deg: 0 }; }) };
    setFirst();
    history = []; historyWhy = {}; stroke = null; band = null; armed = null; pendingRoom = null; roomSnapshot = false; aiCancel(); aiHeld = false; aiHalt = false; titleKey = null; browsing = false; redoList = [];
    replay = { src: src, n0: n0, total: M, stopping: false };
    setReplayLabel();
    log('Replay: the ' + M + ' moves of the game, from its ' + n0 + ' seeds ' + (noStart ? 'where they are at the end (the game has no record of where they first stood)' : 'where they first stood') +
        ', ' + rulesName(game.rules) + '. Space pauses; View → Stop the replay ends it.');
    resizeCanvas();
    sayTurn();
    maybeAI();
  }
  /* move m + 1 of the game replayed (m = 0, 1, …), read off its final picture as netDescribe describes a move */
  function replayMsg(m) {
    var src = replay.src, z = replay.n0 + m, ed = src.edges.slice(0, 2 * m + 2);
    var sp = src.spots.slice(0, z + 1).map(function (s) { return { x: s.x, y: s.y, deg: 0 }; });
    ed.forEach(function (e) { sp[e.a].deg++; sp[e.b].deg++; });
    var an = E.analyse(sp, ed), pos = AI.fromAnalysis(an, sp), x = ed[2 * m].a, y = ed[2 * m + 1].b;
    var regs = an.regions.filter(function (r) { return r.spots.indexOf(z) >= 0; });
    var inside = regs.length > 1 ? regs[0].spots.filter(function (s) { return s !== x && s !== y && s !== z; }) : null;
    /* (v319) a move that split the OUTSIDE region: which spots the new bounded region holds. On a sphere the two ways
       round are one move (the same key), in the plane they are not — which region is outside — and the replay took the
       first that gave the key: Peter's replay of the 500-seed game (12/7), move 32, 13 → 519, enclosed everything but the
       18 seeds the game had enclosed, the outside became the region of 60 lives, and every picture after looked
       different. aiCommitted checks it. */
    var enclosed = null;
    if (regs.length > 1 && regs.some(function (r) { return r.key === -1; })) enclosed = regs.filter(function (r) { return r.key !== -1; })[0].spots.slice().sort(function (u, v) { return u - v; }).join();
    return { x: x, y: y, inside: inside, enclosed: enclosed, key: AI.gameKey(pos), mkey: AI.gameKey(mirrorPos(pos)), xkey: AI.key(pos), xmkey: AI.key(mirrorPos(pos)) };
  }
  function replayMove(a) {
    var m = game.moves, msg = replayMsg(m), cands = netCandidates(a.pos, msg);
    /* the candidates that make the game's position exactly first (AI.key: with the lifeless boundaries — the game's key ignores
       them, so a loop round a seed beside a dead boundary, or round the dead boundary and nothing, is the same move: the
       10-seed test, move 10, 1 → 1 enclosing nothing or 6) */
    var exact = function (mv) { var k = AI.key(AI.apply(a.pos, mv)); return k === msg.xkey || k === msg.xmkey ? 0 : 1; };
    /* (v319) a move that split the outside region: first the candidates that enclose what the game enclosed — the
       drawing encloses the boundaries a move marks (its S) — so the thin drawing, which is tried for the first
       candidate whose marks cannot be applied, is the right way round */
    var encl = msg.enclosed ? msg.enclosed.split(',').reduce(function (o, t) { o[t] = true; return o; }, {}) : null;
    var side = function (mv) {
      if (!encl) return 0;
      var bds = a.pos.regions[mv.r].boundaries;
      return mv.S.every(function (k) { return bds[k].every(function (t) { return encl[t]; }); }) &&
             bds.every(function (b, k) { return k === mv.j || mv.S.indexOf(k) >= 0 || !b.every(function (t) { return encl[t]; }); }) ? 0 : 1;
    };
    /* (v320) and ONLY those, when there are any: sorted first was not enough — the thin drawing is made for the first
       candidate whose marks cannot be applied, and in the replay of 12/7 move 270 (700 → 304, round 222-754-158 and nine
       seeds) the right one failed for lack of room, a wrong one ("enclosing nothing") was drawn thin, taken back as the
       other way round, and the replay paused */
    if (encl && cands.some(function (mv) { return side(mv) === 0; })) cands = cands.filter(function (mv) { return side(mv) === 0; });
    cands = cands.map(function (mv, i) { return [side(mv), mv.x === msg.x ? 0 : 1, exact(mv), i, mv]; })   // (drawn from the same end as in the game first, as netCandidates has them)
      .sort(function (u, v) { return u[0] - v[0] || u[1] - v[1] || u[2] - v[2] || u[3] - v[3]; }).map(function (t) { return t[4]; });
    a.who = playerName(a.player) + ' (replay)'; a.sent = (msg.x + 1) + ' → ' + (msg.y + 1);
    if (!cands.length) {
      ai = null;
      log('Replay: move ' + (m + 1) + ' of the game, ' + a.sent + ', is not a move here — the positions differ (a bug: please save the game). The replay ends.');
      say('Move ' + (m + 1) + ' of the game replayed is not a move here (a bug: please save the game). The replay ends.', true);
      replay = null; setReplayLabel(); draw();
      return;
    }
    a.remote = msg; a.replay = true; a.done = function () {};
    marksUsed = null; pendingRoom = null; roomSnapshot = false; armed = null;
    aiStart(a, aiRungs(), cands);
  }
  /* (v319) the new spot's bounded region holds the same spots as in the game replayed (see replayMsg) */
  function replaySameSide(enclosed) {
    var z = game.spots.length - 1, an = E.analyse(game.spots, game.edges);
    var r = an.regions.filter(function (rg) { return rg.key !== -1 && rg.spots.indexOf(z) >= 0; })[0];
    return !!r && r.spots.slice().sort(function (u, v) { return u - v; }).join() === enclosed;
  }
  function replayEnd() {
    var r = replay, all = game.moves >= r.total;
    replay = null; setReplayLabel();
    if (all) log('Replay finished: all ' + r.total + ' moves of the game.');
    else log('Replay stopped after move ' + game.moves + ' of ' + r.total + '; the players of the Player menus take over.');
    if (game.phase === 'play' && bothAI()) aiHalt = true;   // (a game replayed only in part: Space goes on with the players as set)
    sayTurn();
  }
  /* ---------- View → Review the game (v309, Peter 12/2) ----------
     The game's own picture shown as it grew: the spots where they are in the present picture, then its steps — the
     moves and the spots added by hand — one after another, each curve as it is in the present picture, the move's spot
     on it in its final place. No routing and no rearranging: the picture after k steps is cut straight from the
     present one (the seeds and the first k steps' spots, the first moves' curves — a picture never changes a
     position). View → Review speed sets the pace, from as fast as possible (a step a frame) to a second a step.
     Space pauses and goes on; < and > step while paused. Stopped by View → Stop the review — or by anything else
     that acts on the game (a key, a click on the drawing, a new game, a file) — it STAYS at the step reached
     (Peter): the game is then that position, the computer players wait as after <, and U and < go back from there. Run
     to the end it is the game as it was, its undo steps and settings untouched. */
  var review = null;   // { src: the game as it was, st: its steps (MOVE / SPOT), k: the steps shown, paused, timer, history, why, halt }
  var reviewRest = null;   // after a review stopped part way: { r, key (the game as it stopped) } — > takes its next step
  function setReviewLabel() { document.getElementById('cmd-review').textContent = review ? 'Stop the review' : 'Review the game'; }
  function reviewCommand() {
    if (review) { stopReview(); return; }
    if (net) { say('Not while connected to another computer.', true, null, true); return; }
    if (replay) { say('A replay is running: View → Stop the replay first.', true, null, true); return; }
    if (ai || band || relaying || roomBusy || routeBusy || measuring) { say('Busy (' + busyWith() + '): try again when that is finished.', true, null, true); return; }
    if (game.phase === 'place' || !(game.moves + (game.added || 0))) { say('There is nothing to review: load a game, or play one, first.', true, null, true); return; }
    aiCancel(); stroke = null; armed = null; pendingRoom = null; roomSnapshot = false;
    review = { src: game, st: D.steps(game), k: 0, paused: false, timer: null, history: history, why: historyWhy, halt: aiHalt, browsing: browsing, redo: redoList };
    setReviewLabel();
    log('Review: the ' + review.st.length + ' steps of the game (' + game.moves + ' moves' + (game.added ? ', ' + game.added + ' spots added by hand' : '') + '), from its seeds where they are in the picture. Space pauses; View → Stop the review ends it.');
    reviewShow(0);
    reviewLater();
  }
  /* the picture after the first k steps of the game reviewed */
  function reviewGame(k, r) {
    var src = r.src, n0 = src.spots.length - src.moves - (src.added || 0), mv = 0, i;
    for (i = 0; i < k; i++) if (r.st[i] === MOVE) mv++;
    if (k >= r.st.length) return src;
    var g = Object.assign({}, src);
    g.spots = src.spots.slice(0, n0 + k).map(function (sp) { return Object.assign({}, sp, { deg: 0 }); });
    g.edges = src.edges.slice(0, 2 * mv);
    g.edges.forEach(function (e) { g.spots[e.a].deg++; g.spots[e.b].deg++; });
    g.moves = mv; g.added = k - mv; g.phase = 'play';
    var next = src.edges[2 * mv];                 // the next move's first curve: whose turn it is
    g.player = next && next.player ? next.player : src.player;
    g.thin = (src.thin || []).filter(function (ei) { return ei < g.edges.length; });
    delete g.endTidied;
    return g;
  }
  function reviewShow(k) {
    var r = review;
    r.k = Math.max(0, Math.min(r.st.length, k));
    game = reviewGame(r.k, r); titleKey = null;
    say('Review: step ' + r.k + ' of ' + r.st.length + (r.paused ? ' (paused)' : '') + '   —   Space ' + (r.paused ? 'goes on' : 'pauses') + (r.paused ? ', < and > step' : '') + '   —   View → Stop the review stays here');
    draw();
  }
  function reviewLater() {
    var r = review;
    if (!r || r.paused || r.timer) return;
    var go = function () { r.timer = null; if (review !== r || r.paused) return; reviewShow(r.k + 1); if (r.k >= r.st.length) reviewEnd(); else reviewLater(); };
    r.timer = route.reviewMs > 0 ? setTimeout(go, route.reviewMs) : requestAnimationFrame(go);
  }
  function reviewHalt() { var r = review; if (r.timer) { clearTimeout(r.timer); cancelAnimationFrame(r.timer); r.timer = null; } }
  function reviewPause() {
    var r = review; r.paused = !r.paused;
    if (r.paused) reviewHalt(); else if (r.k >= r.st.length) { reviewEnd(); return; }
    reviewShow(r.k);
    if (!r.paused) reviewLater();
  }
  function reviewStep(d) { var r = review; if (!r.paused) { r.paused = true; reviewHalt(); } reviewShow(r.k + d); }
  /* run to the end: the game as it was */
  function reviewEnd() {
    var r = review; reviewHalt(); review = null; setReviewLabel();
    game = r.src; history = r.history; historyWhy = r.why; aiHalt = r.halt; browsing = r.browsing; redoList = r.redo; titleKey = null;
    log('Review finished: all ' + r.st.length + ' steps.');
    sayTurn(); draw(); maybeAI();
  }
  /* stopped before the end: the game stays at the step reached */
  function stopReview() {
    var r = review;
    if (!r) return;
    if (r.k >= r.st.length) { reviewEnd(); return; }
    reviewHalt(); review = null; setReviewLabel();
    game = JSON.parse(JSON.stringify(reviewGame(r.k, r)));   // (its own copy: play goes on from it)
    history = r.st.slice(0, r.k); historyWhy = {}; redoList = []; browsing = true; aiHalt = r.halt;
    titleKey = null;
    reviewRest = { r: r, key: gameKey() };          // (> goes on with the review's next steps while nothing else has changed the game)
    log('Review stopped at step ' + r.k + ' of ' + r.st.length + ' (move ' + game.moves + '): the game is that position now.');
    sayTurn(); draw(); maybeAI();
  }
  /* The moves here between the two spots that make the position sent, in
     either direction (the router draws from x; from y it may arrive at x by
     the other corner). One-boundary moves: the other boundaries whose spots
     all lie in `inside` go with the arc — or all the others do (inside may
     name either side). */
  function netCandidates(pos, msg) {
    var out = [], seen = {}, inside = {};
    (msg.inside || []).forEach(function (s) { inside[s] = true; });
    function consider(mv) {
      var id = [mv.x, mv.j, mv.i, mv.j2, mv.i2, mv.S.join('.')].join('/');
      if (seen[id]) return;
      seen[id] = true;
      var k = AI.gameKey(AI.apply(pos, mv));
      if (k === msg.key || k === msg.mkey) out.push(mv);
    }
    AI.families(pos).forEach(function (fam) {
      if (!((fam.x === msg.x && fam.y === msg.y) || (fam.x === msg.y && fam.y === msg.x))) return;
      var Ss = [[]];
      if (fam.j === fam.j2 && msg.inside) {
        var reg = pos.regions[fam.r];
        var S1 = fam.others.filter(function (k) { return reg.boundaries[k].every(function (s) { return inside[s]; }); });
        var S2 = fam.others.filter(function (k) { return S1.indexOf(k) < 0; });
        Ss = [S1, S2];
      } else if (fam.j === fam.j2) return;
      Ss.forEach(function (S) {
        var mv = AI.expand(fam, S);
        consider(mv);
        consider({ r: mv.r, j: mv.j2, i: mv.i2, j2: mv.j, i2: mv.i, x: mv.y, y: mv.x, S: mv.S, two: mv.two });   // from the other end
        if (!mv.two) consider({ r: mv.r, j: mv.j2, i: mv.i2, j2: mv.j, i2: mv.i, x: mv.y, y: mv.x, S: fam.others.filter(function (k) { return S.indexOf(k) < 0; }), two: false });
      });
    });
    out.sort(function (u, v) { return (u.x === msg.x ? 0 : 1) - (v.x === msg.x ? 0 : 1); });   // as sent first
    return out;
  }
  /* Draw the other computer's move here: done(ok, why) when it is drawn (the
     ack) or given up (the refusal). Runs when the page is idle. */
  function netDraw(msg, done) {
    if (game.phase !== 'play' || game.moves !== msg.k) { log('Net: move ' + (msg.k + 1) + ' of the other computer does not fit here (' + game.moves + ' moves, ' + game.phase + ').'); done(false, 'the positions differ'); return; }
    var an = E.analyse(game.spots, game.edges), pos = AI.fromAnalysis(an, game.spots), cands = netCandidates(pos, msg);
    var who = playerName(game.player) + ' on the other computer', sent = (msg.x + 1) + ' → ' + (msg.y + 1);
    if (!cands.length) { log('Net: no move ' + sent + ' here makes the position the other computer sent — the positions differ (a bug: please save the game on both computers).'); say('The other computer\'s move ' + sent + ' does not exist here (a bug: please save the game).', true); done(false, 'no such move here'); return; }
    marksUsed = null; pendingRoom = null; roomSnapshot = false; armed = null;
    ai = { remote: msg, done: done, player: game.player, atMove: game.moves, who: who, sent: sent, an: an, pos: pos };
    aiStart(ai, aiRungs(), cands);   // (v152: the computer's ladder — before, R once, then refused)
  }
  function whenIdle(fn) {
    if (band || relaying || roomBusy || routeBusy || roomCheck || stroke || slideDrag || ai || aiResume) { setTimeout(function () { whenIdle(fn); }, AI_WATCH_MS); return; }
    fn();
  }
  function takeBackMove() { var was = game.moves; do undoStep(); while (history.length && game.moves === was); }
  var netHooks = {
    log: log,
    open: function () { if (!net) return; netTitle(); netStatus('Connected as ' + (net.role === 1 ? 'host' : 'guest') + ', room ' + net.code + '.'); log('Net: the other computer is here (room ' + net.code + ').'); sayTurn(); draw(); },
    close: function () { if (!net) return; netTitle(); netStatus('The other computer has left room ' + net.code + '.'); log('Net: the other computer has left.'); say('The other computer has left.   You can play on alone; Net → Leave closes the room.', true); },
    hello: function (msg) {
      if (typeof msg.name === 'string') netName(msg.name);   // (v323)
      var mine = document.getElementById('app-version').textContent;
      if (msg.ver !== mine) statusEl.textContent = 'The other computer runs ' + msg.ver + ', this one ' + mine + ' — reload the older page (Ctrl+F5).   ' + statusEl.textContent, statusEl.classList.add('warn');   // (happened on the first evening: a tab from before a deploy — Peter, 9/27)
      if (net.role === 1 && msg.fresh) netStartGame();   // a guest without a game (just arrived, or reloaded): give it one
    },
    name: function (msg) { netName(msg.name); },
    game: function (msg) { netNewGame(msg); },
    move: function (msg, done) { whenIdle(function () { netDraw(msg, done); }); },
    undo: function (msg, done) { whenIdle(function () { log('Net: the other computer undoes move ' + msg.k + '.'); undo(true); done(true); }); },
    revert: function (w) {
      if (w.type === 'move') { takeBackMove(); log('Net: my move taken back (the host moved at the same time).'); }
      else if (w.type === 'undo' && netRedo) { redoSteps(netRedo); log('Net: my undo taken back (the host acted at the same time).'); }
      netRedo = null; stroke = null; band = null; armed = null; pendingRoom = null; roomSnapshot = false;
      sayTurn(); draw();
    },
    acked: function () { netRedo = null; sayTurn(); draw(); },
    refused: function (msg) {
      takeBackMove();
      log('Net: the other computer could not draw my move (' + msg.why + '); it is taken back.');
      sayTurn(); draw();
      statusEl.textContent = 'The other computer could not draw your move — it is taken back; play another.   ' + statusEl.textContent; statusEl.classList.add('warn');
    },
    diverged: function (mine, peer) {
      log('Net: the two positions differ after ' + mine.k + ' moves (a bug: please save the game on both computers).\n    here:  ' + mine.key + '\n    there: ' + peer.key);
      say('The two computers disagree about the position (a bug: please save the game on both).', true);
    }
  };
  /* The host has a guest without a game: a game with no moves yet is sent as it is, spots still being placed wait for Enter, anything else starts anew. */
  function netStartGame() {
    if (relaying) finishRelaying(false);
    if (game.phase === 'play' && game.moves === 0 && !band) netGameStarted();
    else if (game.phase === 'place') say('Place the spots and press Enter: the game then starts on both computers.');
    else newGame();
  }
  /* A game began here (newGame, startPlay): the host sends it. */
  function netGameStarted() {
    if (!net || net.role !== 1 || game.phase !== 'play') return;
    net.started = true;
    net.gid = Date.now(); net.n = game.spots.length; net.log = [];   // (watch trial)
    net.session.sendGame(game.spots.length, game.rules);
    log('Net: the game (' + game.spots.length + ' spots, ' + rulesName(game.rules) + ') goes to the guest.');
  }
  /* The guest: the host's game, laid out my way (Place by hand becomes an ellipse). */
  function netNewGame(msg) {
    if (relaying) finishRelaying(false);
    band = null; stroke = null; armed = null; aiCancel();
    document.getElementById('opt-spots').value = msg.n;
    document.getElementById('opt-rules').value = msg.rules === 'misere' ? 'misere' : 'normal';
    var layout = document.getElementById('opt-layout').value;
    if (layout === 'manual') layout = 'ellipse';
    netAllow = true;
    try { newGame(layout); if (game.spots.length !== msg.n || game.phase !== 'play') newGame('random'); } finally { netAllow = false; }
    net.started = true;
    if (game.spots.length !== msg.n || game.phase !== 'play') { log('Net: could not lay out the host\'s ' + msg.n + ' spots here.'); say('Could not lay out the host\'s ' + msg.n + ' spots in a window this size.', true, null, true); return; }
    log('Net: the host started a game: ' + msg.n + ' spots, ' + rulesName(game.rules) + '.');
    sayTurn(); draw();
  }
  function netTitle() { document.getElementById('net-title').textContent = !net ? 'Net' : net.role === 3 ? 'Net: watching' : 'Net: ' + (net.role === 1 ? 'host' : 'guest') + (net.session.connected ? '' : ' (alone)') + (net.watchers ? ' (' + net.watchers + ' watching)' : ''); }   // (the code is in the menu's field, not here — Peter, 9/27)
  function netStatus(text) { document.getElementById('net-status').textContent = text; }
  function netOpen(db, code, role) {
    var first = true, kinds = { 1: players[1].kind, 2: players[2].kind };
    aiCancel();
    [1, 2].forEach(function (p) { var sel = document.getElementById('opt-player' + p); sel.value = 'human'; sel.dispatchEvent(new Event('change')); sel.disabled = true; });   // (humans only over the net)
    net = { role: role, code: code, started: false, kinds: kinds, session: null, db: db, log: [], watchers: 0 };
    if (role === 1) net.stopCount = Nt.countWatchers(db, code, function (n) { if (!net) return; if (n !== net.watchers) log('Net: ' + n + ' watching.'); net.watchers = n; netTitle(); });   // (watch trial)
    net.session = Nt.createSession({
      role: role, version: document.getElementById('app-version').textContent, state: netState,
      connect: function () { if (!first) { try { db.goOffline(); db.goOnline(); } catch (e) {} } first = false; return Nt.firebaseTransport(db, code, role, log); }   // (a rebuild wants a fresh socket)
    }, netHooks);
    netTitle();
    netStatus(role === 1 ? 'Hosting room ' + code + '. Waiting for the guest…' : 'Joining room ' + code + '…');
    log('Net: ' + (role === 1 ? 'hosting' : 'joining') + ' room ' + code + '.');
    say(role === 1 ? 'The room is open: tell the other player the code in the Net menu.   Waiting for the guest…' : 'Joining the room…');
    net.session.start();                           // (may find the other side there at once: its `open` overwrites the lines above)
    draw();
  }
  /* ---------- Spectators (watch trial; Peter 12/3: "Let's let the second and any more guests just be spectators") ----------
     The host keeps the room's STATE current (netPublish, from sayTurn: whatever changed the game — a move here or the
     guest's, an undo on either side, a move refused and taken back — ends with sayTurn): the game's id, its number of
     spots and rules, and its moves as they travel (net.log). A spectator (role 3) follows it (netFollow): a new game is
     laid out its own way, as the guest's is; moves it has not seen are drawn one at a time by netDraw, as the guest
     draws the host's; moves it has that the host no longer has (undone) are taken back. It sends nothing, and takes no
     part: netBlock refuses its clicks, U and N. */
  /* (v323) the other player's name, from the other computer: into its Player menu here */
  function netName(nm) {
    if (!net || (net.role !== 1 && net.role !== 2) || typeof nm !== 'string') return;
    var p = 3 - net.role;
    if (players[p].name === nm) return;
    players[p].name = nm; document.getElementById('opt-name' + p).value = nm;
    log('Net: Player ' + p + ' (' + playerName(p) + ') is called ' + (nm || '— (no name)') + '.');
    if (net.role === 1) netPublish();
  }
  function netPublish() {
    if (!net || net.role !== 1 || !net.started || !net.db) return;
    var st = { gid: net.gid, n: net.n, rules: game.rules, moves: net.log.slice(0, game.moves), names: [players[1].name || '', players[2].name || ''] }, j = JSON.stringify(st);   // (v323: names, for the spectators' records)
    if (j === net.lastPub) return;
    net.lastPub = j;
    Nt.publishState(net.db, net.code, JSON.parse(j));
  }
  function netWatch(db, code) {
    var kinds = { 1: players[1].kind, 2: players[2].kind };
    aiCancel();
    [1, 2].forEach(function (p) { var sel = document.getElementById('opt-player' + p); sel.value = 'human'; sel.dispatchEvent(new Event('change')); sel.disabled = true; });
    var none = function () {};
    net = { role: 3, code: code, started: false, kinds: kinds, db: db, gid: null, seen: [], following: false, state: undefined,
            session: { waiting: null, busy: null, connected: true, peer: null, start: none, leave: none, moved: none, undone: none, sendGame: none } };
    netTitle();
    netStatus('Watching room ' + code + ': someone plays as guest already.');
    log('Net: watching room ' + code + ' (the guest\'s place is taken).');
    say('Someone plays as guest already: you are watching room ' + code + '.   Waiting for the game…');
    net.watcher = Nt.watchRoom(db, code, function (st) { if (!net || net.role !== 3) return; net.state = st; netFollow(); },
      function (present) {
        if (!net || net.role !== 3) return;
        if (!present) { netStatus('The host has left room ' + code + '.'); log('Net: the host has left.'); say('The host has left room ' + code + '.   Net → Leave to play alone.', true); }
        else netStatus('Watching room ' + code + '.');
      });
    draw();
  }
  function netFollow() {
    if (!net || net.role !== 3 || net.following) return;
    var st = net.state;
    if (!st) return;
    if (st.names) [1, 2].forEach(function (p) { var nm = st.names[p - 1] || ''; if (players[p].name !== nm) { players[p].name = nm; document.getElementById('opt-name' + p).value = nm; } });   // (v323)
    if (st.gid !== net.gid) {                      // a new game
      net.gid = st.gid; net.seen = [];
      netNewGame({ n: st.n, rules: st.rules });
      if (!net || game.spots.length !== st.n) return;
    }
    var mv = st.moves || [], p = 0;
    while (p < net.seen.length && p < mv.length && mv[p] && net.seen[p].key === mv[p].key) p++;
    if (game.moves > p) {                          // undone there: taken back here
      while (game.moves > p && history.length) takeBackMove();
      net.seen.length = game.moves;
      log('Net: the game went back to ' + game.moves + ' moves.');
      sayTurn(); draw();
    }
    if (game.moves >= mv.length || game.moves !== net.seen.length || !mv[game.moves]) return;
    var m = mv[game.moves];
    net.following = true;
    whenIdle(function () {
      if (!net || net.role !== 3) return;
      netDraw({ k: game.moves, x: m.x, y: m.y, inside: m.inside || null, key: m.key, mkey: m.mkey }, function (ok) {
        if (!net || net.role !== 3) return;
        net.following = false;
        if (ok) { net.seen.push(m); netFollow(); }
        else say('Move ' + (game.moves + 1) + ' of the game could not be drawn here.   R or Z may make room; the next move there tries again.', true);
      });
    });
  }
  function netHost() {
    if (net) { say('Already connected (Net → Leave first).', true); return; }
    var db = firebaseDb(); if (!db) return;
    var code = Nt.randomCode();
    document.getElementById('opt-code').value = code;
    netStatus('Opening room ' + code + '…');
    Nt.createRoom(db, code).then(function () { if (!net) netOpen(db, code, 1); })
      .catch(function (e) { netStatus('Could not open a room: ' + e.message); log('Net: could not open room ' + code + ': ' + e.message); say('Could not open a room: ' + e.message, true); });
  }
  function netGuest() {
    if (net) { say('Already connected (Net → Leave first).', true); return; }
    var code = document.getElementById('opt-code').value.trim();
    if (!/^\d{3}$/.test(code)) { say('Type the host\'s three-digit code first.', true); return; }
    var db = firebaseDb(); if (!db) return;
    netStatus('Looking for room ' + code + '…');
    Nt.hostPresent(db, code).then(function (yes) {
      if (!yes) { netStatus('No host is waiting in room ' + code + '.'); say('No host is waiting in room ' + code + '.', true); return; }
      return Nt.claimGuest(db, code).then(function (plays) { if (!net) { if (plays) netOpen(db, code, 2); else netWatch(db, code); } });   // (watch trial: someone plays already — watch)
    }).catch(function (e) { netStatus('Could not reach the room: ' + e.message); say('Could not reach the room: ' + e.message, true); });
  }
  function netLeave() {
    if (!net) { say('Not connected.', true); return; }
    var kinds = net.kinds;
    net.session.leave();
    if (net.watcher) net.watcher.close();
    if (net.stopCount) net.stopCount();
    net = null; netRedo = null;
    if (aiResume && aiResume.remote) aiResume = null;
    [1, 2].forEach(function (p) { var sel = document.getElementById('opt-player' + p); sel.disabled = false; sel.value = kinds[p]; sel.dispatchEvent(new Event('change')); });
    netTitle(); netStatus('Not connected.');
    log('Net: left the room.');
    sayTurn(); draw();
  }
  document.getElementById('cmd-host').addEventListener('click', function () { netHost(); });   // (the menu stays open: the code appears in its field)
  document.getElementById('cmd-guest').addEventListener('click', function () { closeMenus(); netGuest(); });
  document.getElementById('cmd-leave').addEventListener('click', function () { closeMenus(); netLeave(); });
  document.getElementById('opt-code').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); closeMenus(); netGuest(); } });

  /* ---------------- start ---------------- */
  /* The size of the drawing area (v143, Peter): the status line's first words are "Welcome to Sprouts.
     Drawing area is W x H" (CSS pixels of the canvas); it says the size again whenever the area changes
     (the window resized, full screen) and on Q. Logged at the start and after each change (v144). */
  var lastArea = null;
  /* (v302, Peter 11/20: "Let's define drawing area to mean the area you can draw curves in") the game's own
     rectangle as shown (W0 x H0 at the view's scale), not the space below the status row (the canvas) — the two
     differ when the window has another shape than the one the game was laid out in, and the message says so */
  function drawnArea() { return [Math.round(game.W0 * view.s), Math.round(game.H0 * view.s)]; }
  function areaText() {
    var d = drawnArea(), cw = stage.clientWidth, ch = stage.clientHeight;
    return 'Drawing area is ' + d[0] + ' x ' + d[1] + (d[0] < cw || d[1] < ch ? ' of the ' + cw + ' x ' + ch +
           ' below the status row (the game was laid out in a window of another shape; N lays out a new game in all of it)' : '');
  }
  function sayArea() { say(areaText(), false, null, true); }
  new ResizeObserver(function () {
    resizeCanvas();
    showSize();   // (v162: Game → Size's fields show the present size)
    refitLater();   // (v304: before the first move the game fills the new area)
    var a = areaText();
    if (a === lastArea) return;
    /* v202 (Peter): the size is the least of what the status line can be saying, and it is always in the
       log and on Q — so it does not take the place of a message the player still needs: the game's last
       word, or a refusal. Chrome's debugging bar appearing and disappearing resizes the area, and the
       result of a finished game was lost that way. */
    /* (v291, Peter 11/17) …but what Size said about the area (does not fit, the window could not be resized) is
       about the area that was: when the area changes again it is out of date, and the new size takes its place */
    var stale = sizeSaid !== null && statusEl.textContent === sizeSaid;
    if (stale || (!(game && game.phase === 'over') && !statusEl.classList.contains('warn')))
      say((lastArea ? '' : 'Welcome to Sprouts.   ') + a, false, null, true);
    if (stale) sizeSaid = null;
    lastArea = a;
    /* and in the log (v144, Peter): at the start and after each change. While a window edge is dragged
       the size changes many times in a row: a new size replaces the line of the one before when nothing
       else was logged in between, so the log keeps only where the resizing ended. */
    if (areaLogAt === logLines.length - 1) logLines.pop();
    log(a + '.');
    areaLogAt = logLines.length - 1;
  }).observe(stage);
  var areaLogAt = -1;   // the log line of the last drawing-area size
  /* The menu titles in the standard twelve colors (v143, Peter), in order from Coral, white text; Help
     keeps Dark red (index.html / style.css), so the others skip it. */
  var menuColours = PALETTE.filter(function (c) { return c[0] !== 'Dark red'; });
  [].filter.call(document.querySelectorAll('.menu-title'), function (t) { return t.id !== 'help-title'; })
    .forEach(function (t, i) { t.style.setProperty('--menu-bg', menuColours[i % menuColours.length][1]); });
  newGame();
  takeOver();
  loadFromAddress();

  /* ---------------- Y: the game in a window of its own (v166, Peter 10/14) ----------------
     A page cannot turn its tab into an app window, but it can open itself in a POPUP window — in any browser,
     without a path to chrome.exe — and a popup is a window the page may resize (Game → Size). The popup has
     no tabs, toolbar or bookmarks, only the browser's read-only address line. Y opens one at the drawing
     area's present size and hands it everything: the game with its undo history, settings and colors (as a
     game file has them), the menus' choices (players, workers, Room boxes …), the log so far and the
     previous session's. The new window takes it over (takeOver) and tells the tab, which closes itself, or —
     where the browser does not let it — becomes a note (?moved, at the top of this file). Checked in Chromium:
     a popup reports toolbar.visible false (a tab true; an app window's display mode is 'standalone'). */
  /* v169 (Peter's Chrome 138, 10/14: his home page's link opened the game in a popup, but Y and the View box did
     nothing — toolbar.visible was true there, so the game took the popup for a tab, opened "its own window"
     under the name 'sprouts' — the popup's OWN name, given by the link — and so reloaded itself, losing the
     game). Now also by name: every window opened for the game (by Y, or by a link with window.open(…, 'sprouts',
     …)) is called 'sprouts'; a tab Y opens has no name. */
  function ownWindow() { return window.name === 'sprouts' || window.matchMedia('(display-mode: standalone)').matches || !!(window.toolbar && !window.toolbar.visible); }
  function menuValues() {
    var out = {};
    document.querySelectorAll('.menu-panel input[id], .menu-panel select[id]').forEach(function (el) {
      if (el.id === 'opt-width' || el.id === 'opt-height' || el.id === 'opt-code' || el.id === 'opt-window' || el.id === 'opt-full') return;   // (opt-window: the switch itself; opt-full shows a state, its change would switch full screen, v170)
      out[el.id] = el.type === 'checkbox' ? el.checked : el.value;
    });
    return out;
  }
  /* v167 (Peter): Y switches back and forth — in a window of its own it hands the game to an ordinary browser
     tab (window.open without features: a tab, in the browser's last ordinary window) and closes the window. */
  function openOwnWindow() {
    closeMenus(); showWindowBox();
    if (net) { say('Not while connected to another computer (Net → Leave first).', true, null, true); return; }
    if (relaying || roomBusy || routeBusy || band) { say('Wait until the drawing is finished, then press Y again.', true, null, true); return; }
    var toOwn = !ownWindow();
    aiCancel();                                   // (the computer thinks again in the new window)
    /* (v308) lines still being made go with the log: the new window makes them (window.open must stay in the key's own handler) */
    logPending.forEach(function (p) { if (p.jobs) p.jobs.forEach(function (j) { j.terminate(); }); p.jobs = null; });
    window.__sproutsHandoff = { data: gameData(), menus: menuValues(), log: logLines.slice(), previous: previousLog, area: [stage.clientWidth, stage.clientHeight], own: toOwn,
                                pending: logPending.map(function (p) { return { at: p.at, t: p.t, game: p.game, n: p.n, names: p.names, lines: p.lines }; }) };
    var w = toOwn ? window.open(location.pathname, 'sprouts', 'popup,width=' + stage.clientWidth + ',height=' + (stage.clientHeight + menubar.offsetHeight + statusbarEl.offsetHeight) +
                                ',left=' + window.screenX + ',top=' + window.screenY)   // (v168, Peter: where the browser window was — its upper left corner. The way back cannot: a tab goes where the browser puts it)
                  : window.open(location.pathname, '_blank');
    if (!w) { window.__sproutsHandoff = null; say('The browser did not open the new ' + (toOwn ? 'window' : 'tab') + ' (are pop-ups blocked for this page?).', true, null, true); maybeAI(); return; }
    say(toOwn ? 'Opening the game in app mode…' : 'Moving the game to a browser tab…', false, null, true);
  }
  /* View → Window of its own: checked while the game has one (the box asks for the switch; it shows the state) */
  var windowBox = document.getElementById('opt-window');
  function showWindowBox() { windowBox.checked = ownWindow(); }
  windowBox.addEventListener('change', function () { openOwnWindow(); });
  showWindowBox();
  /* called by the new window once it has the game */
  window.__sproutsMoved = function () {
    window.__sproutsHandoff = null;
    window.close();                               // (allowed for a window the page opened, or a tab opened on its own: one entry in its history)
    setTimeout(function () { location.replace(location.pathname + '?moved'); }, 300);   // else the note
  };
  function takeOver() {
    var h = null;
    try { h = window.opener && window.opener.__sproutsHandoff; } catch (e) { h = null; }   // (another origin: none)
    if (!h) return;
    Object.keys(h.menus).forEach(function (id) {   // the menus' choices first (each control's own handler does the rest; Spots or Layout
      var el = document.getElementById(id);       // lay out a new game before the first move) — then the game itself
      if (!el) return;
      if (el.type === 'checkbox') { if (el.checked !== h.menus[id]) { el.checked = h.menus[id]; el.dispatchEvent(new Event('change')); } }
      else if (el.value !== String(h.menus[id])) { el.value = h.menus[id]; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); }
    });
    useLoaded(h.data, null, true);
    logLines = h.log.slice(); previousLog = h.previous;   // the log goes on where the tab left it
    logPending = (h.pending || []).map(function (p) { return { at: p.at, t: p.t, game: p.game, n: p.n, names: p.names, lines: p.lines, done: 0 }; });   // (v308)
    logPending.forEach(function (p) { if (!p.lines) linesInWorkers(p); });
    flushLog();
    try { if (previousLog) localStorage.setItem(LOG_PREV, previousLog); } catch (e) { /* nothing kept */ }
    log(h.own ? 'The game moved to app mode (Y).' : 'The game moved back to a browser tab (Y).');
    try { window.opener.__sproutsMoved(); } catch (e) { /* the tab is gone already */ }
    /* v170 (Peter: "typing y changes the size of the drawing area … no options or settings should change"): the
       drawing area keeps its size both ways — the window resized to it, or in a tab (which takes the browser
       window's size) the area set inside it, as Size does there; resizing by hand lets it fill the window again */
    if (stage.clientWidth !== h.area[0] || stage.clientHeight !== h.area[1]) { sizeKeepsGame = true; sizeQuiet = true; applySize(h.area[0], h.area[1]); }
    sayTurn(); maybeAI();
  }
})();
