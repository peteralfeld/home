/* =========================================================================
   redraw.js — "Redraw from scratch" (Peter, 9/24: the nuclear option): lay
   the whole drawing out anew, SPOTS INCLUDED, when local repair (sliding
   spots, moving curves, adjusting) cannot make room. DOM-free (global
   SproutsRedraw, or require()). Needs geom.js, engine.js, room.js.

   Every curve becomes a polyline: its end spots and points along it about D
   apart. Spots and points then move together to the MINIMUM of one energy —
   the energy a curve minimises when it is drawn (the band, relax.js), for all
   curves at once (v51; Peter, 9/24: A and R should work like the curves do):
     E = LENGTH Σ length                   + λ Σ_points w · Σ_near φ   (+ room by lives, below)
       + D² Σ θ²/ℓ                           bending (the elastic energy ∫κ² ds:
                                             a bend tighter than D costs more
                                             than its length)
       + D Σ (θ − 2π/k)²                     equal angles at a spot with k curves
                                             (straight through 2, 120° for 3)
       + D Σ (t·n)²                          a move's spot with a third curve: it
                                             leaves at right angles (v48)
       + spacing                             points evenly spread along a curve
                                             (moves them only along it)
   w = a point's share of its curve's length; "near" = each other curve once
   (its nearest point), the curve itself where it comes back (closer than
   0.75 × the arc between, as in the band), each spot, the window's sides.
   φ(r) = ((1/r − 1/H) / (1/c − 1/H))²: 1 at the comfort distance c, like (c/r)² closer
   in, falling smoothly to 0 at the horizon H = HORIZON · c (v190; v51–v189: H = 256 px for
   every c, where most of the work went to distances that barely counted). With HORIZON 1:
   φ(r) = (c/r − 1)², 0 at c.
   c = 2 d0 everywhere — the curves need only stay apart, each keeping the minimum
   clearance from the middle between them — and the window's sides the same
   (v207; v51–v206: 2 D across a region that still has a move and along the window's
   sides when the outside has one, D, later 2 d0, across a dead one). A spot
   counts as a stretch D of curve (this places a spot with no curves).
       − π (D/2)² Σ lives · log(area)        ROOM BY LIVES (v52): each region with a
                                             move left pushes out in proportion to its
                                             lives; each life is worth a disc of radius
                                             D/2 (v207; D before)
   (v45–v50 had this pressure against a weak tension, κ = 0.03: curves wound
   into mazes to gain area; v51 dropped it and live regions were squeezed.)
   THE COMPACT ENERGY (v207, Peter 10/29: "having short curves will use space more
   efficiently"): LENGTH = 10, comfort 2 d0 everywhere, room by lives a quarter.
   Before, comfort across a live region was 2 D = 80 px with the horizon at 160, so
   in a big picture nearly every point sat in several curves' repulsion at once:
   the drawings inflated (43,000 px of curve in the 60-seed game at move 87, tongues
   that grew — the bending term rewards longer segments at a fixed turn — and R could
   find no descending step at all, 266 steps for 1.8 px). Measured on that position
   (.z/compact-1029): neither a heavier length nor the short comfort alone moves it;
   together R finishes (9 px) with 27,600 px of curve and the stuck move fits with 22
   px to spare; the room term at a quarter keeps live regions open (at 0 the splines
   cross). Played on from there, Random vs Random: the page's energy stuck at move 97,
   this one played to the end (147 moves, M 6 of 8, R 2 of 2, Z never).
   Descent: L-BFGS with a line search on E itself, run until the drawing no
   longer changes visibly — the last stretch of steps moved nothing by a pixel,
   or gained less than a pixel's worth of energy a step (v54; v51–v53 ran
   on to the rounding of the arithmetic, thousands of steps for nothing anyone
   sees; v45–v50 took 300 steps of a cooling size: where they stopped was
   arbitrary). When a curve's length no longer suits its number of points,
   it is re-spaced and the descent goes on (v53: unless the new points would
   cross — the position text alone cannot see two curves crossing twice).
   With the spots fixed (A, v53) the points move only ACROSS their curves and
   are spread evenly along them again after every step: the crowding is
   charged per point, so otherwise the descent slides points out of crowded
   stretches, and the smooth curve through the sparse points that are left
   wanders across a neighbour. R keeps the descent as it was (v52).
   NOTHING CAN CROSS: each vertex moves at most a third of its distance to
   anything it could hit (every segment not its own, the window), so no vertex
   reaches a segment during a step (PrEd, Bertault 2000). The position
   therefore cannot change; the engine's description is compared at the end
   anyway (the invariant).
   Finally each curve (a move's two curves as one) is the clamped C² spline
   THROUGH its points, cut at its move's spot, and every curve is certified. A
   curve whose pieces suit its length keeps its knots as its points, so a
   second press starts where the first ended and changes nothing.

   Tried first and dropped (9/24): starting from TUTTE's barycentric layout of
   the position's map, augmented into a triangulation (frame, ties between
   the boundaries of a region, a vertex per face corner) — a genuinely fresh
   start in which any region could have become the outer one. It is exact
   in theory and useless in practice here: nested positions crowd it
   exponentially — least gaps of 1e-7 to 1e-10 px in 13–20-spot games, beyond
   what doubles can hold, so it crossed itself — and where it was valid the
   start from the present picture ended with more room anyway.
   ========================================================================= */
(function (root) {
  'use strict';
  var G = root.SproutsGeom || require('./geom.js');
  var E = root.SproutsEngine || require('./engine.js'), Eng = E;
  var Rm = root.SproutsRoom || require('./room.js');
  var Th = root.SproutsThin || require('./thin.js');   // (v316: the final check that no two curves cross or touch; v317 untangles them)
  var Rx = root.SproutsRelax || require('./relax.js');

  /* (v190, Peter 10/20: "set the horizon to the comfort distance rather than 256 px") HORIZON comfort distances:
     a term with comfort c reaches out to HORIZON · c, and the grid's cells are HORIZON · 2 D (the largest comfort),
     so the cells next to a vertex's own hold everything it can feel (v51–v189: 256 px, cells of 64, nine rings —
     81 cells a vertex; now 9). HORIZON 1: φ = (c/r − 1)², 0 at c; above 1: the old φ with its horizon there. */
  var HORIZON = 2;
  var SELF_RATIO = 0.75;      // a curve crowds itself where two parts are closer than this × the arc between (relax.js)
  var RAMP = 0.9;             // … fully; the crowding fades out between RAMP and 1 of that ratio (smooth, not a switch:
                              //  the descent stuck on the switch — Z, 9/30; v53 had found the same)
  var ONE = [1, 0, 0];
  var LENGTH = 10;            // the weight of a curve's length against the rest (v207: see the top; 1 before)
  /* the weight of a self term at distance d with arc `sig` between: 1 below RAMP · SELF_RATIO · sig, 0 above
     SELF_RATIO · sig, a smoothstep between; returns [ψ, ∂ψ/∂d, ∂ψ/∂sig] */
  function selfWeight(d, sig) {
    var x = d / (SELF_RATIO * sig);
    if (!(x < 1)) return [0, 0, 0];
    if (x <= RAMP) return ONE;
    var t = (1 - x) / (1 - RAMP), dpsi = 6 * t * (1 - t) / (1 - RAMP);   // dψ/dt · dt/dx = −dψ/dx
    return [t * t * (3 - 2 * t), -dpsi / (SELF_RATIO * sig), dpsi * x / sig];
  }

  /* A move's two curves, x → z and z → y, are ONE curve through its spot z
     (Peter, 9/24: "the curve from 2 to 3 through 4 should be smooth") —
     whatever else meets z. (room.js unitsOf joins them only while z has no
     third curve, since only then can z slide along them: v46 drew them
     apart once z had one, with a corner at z.) Edges come in move pairs
     2m, 2m + 1; anything else stays a curve of its own. [{edges, a, b, z}] */
  function moveUnits(game) {
    var out = [], e = game.edges;
    for (var i = 0; i < e.length; i++) {
      if (i % 2 === 0 && i + 1 < e.length && e[i].b === e[i + 1].a) { out.push({ edges: [i, i + 1], a: e[i].a, b: e[i + 1].b, z: e[i].b }); i++; }
      else out.push({ edges: [i], a: e[i].a, b: e[i].b, z: -1 });
    }
    return out;
  }

  /* o: { d0, D, spotR, rho }; fixSpots: the spots stay where they are (Room → Adjust
     the drawing, v46) — except a move's own spot, which lies on its move's curve and
     moves with it (v48: also once it has a third curve).
     The state for stepRedraw / redrawCurrent / finishRedraw. */
  /* The fewest points inside edge e: none — a curve shorter than D is drawn straight (or through
     its move's spot) — except that a loop's two edges need one each, so that the loop encloses
     something. (v46–v52 put at least 2 on every edge, for the control polygon of v46, which v51
     no longer uses: on the 32 px curve 10-11-9 of Peter's before.json (9/25) that made legs of
     5 px, and a point 2 px from a leg of its own curve then counted as crowding of its own curve —
     an energy step of 10⁴ when it switched on, which no line search gets past: A stalled; v53.) */
  function leastPoints(game, ei) {
    var e = game.edges, m = ei - ei % 2;
    return m + 1 < e.length && e[m].b === e[m + 1].a && e[m].a === e[m + 1].b ? 1 : 0;
  }
  /* THE START MUST BE THE POSITION (Peter 10/31, his thin-branch game: R refused "would not be the same
     position" — measured: at step 0 already two loops crossed what they enclosed): a curve's points are
     taken about D apart along it, and where it winds closer to something than its chords cut corners, a
     chord crosses a neighbour, or passes a spot on its other side, and the descent (which keeps the
     polylines apart, never brings them back) cannot undo it. So the start is checked — no two chords cross,
     and the position of the polylines is the drawing's — and a chord at fault gets a point halfway along the
     curve between its ends (a first try with every curve's points twice as dense measured 2380 points, too
     many for the descent); where the polygon the points are taken on is itself too coarse for that (no vertex
     of it between the chord's ends), the polygon is made four times closer to its curve on that piece, down to
     1e-9 px (the arithmetic, as in thin.js). A curve that winds through no tight place keeps its points as before. */
  function createRedraw(game, o, fixSpots, evenly) {
    var spec = game.edges.map(function () { return null; }), st = createAt(game, o, fixSpots, spec, evenly);
    for (;;) {
      var bad = startFaults(st, spec), changed = false;
      if (!bad) return st;
      var byEdge = {};
      bad.forEach(function (c) { (byEdge[c[0]] = byEdge[c[0]] || {})[c[1]] = 1; });
      Object.keys(byEdge).forEach(function (k) {
        var ei = Number(k), sp = spec[ei];
        if (!sp) {                                  // (from now on by fractions of its length: as many as it has points now)
          var n = st.paths[ei].length - 2, F = [];
          for (var q = 1; q <= n; q++) F.push(q / (n + 1));
          sp = spec[ei] = { lv: null, F: F };
        }
        var all = [0].concat(sp.F, [1]), poly = polyOf(game.edges[ei], sp), raise = {}, out = [0];
        for (var jj = 0; jj + 1 < all.length; jj++) {
          if (byEdge[ei][jj]) {
            var f0 = all[jj], f1 = all[jj + 1], inside = poly.S.some(function (x) { return x > f0 * poly.L && x < f1 * poly.L; });
            if (inside) { out.push((f0 + f1) / 2); changed = true; }
            else {                                  // the piece whose polygon leg holds the chord's stretch
              var q = 1;
              while (q < poly.S.length - 1 && poly.S[q] < f1 * poly.L) q++;
              raise[poly.pc[q]] = true;
            }
          }
          out.push(all[jj + 1]);
        }
        sp.F = out.slice(1, -1);
        Object.keys(raise).forEach(function (i) {
          sp.lv = sp.lv || [];
          var l = sp.lv[i] || 0;
          if (START_EPS / Math.pow(4, l + 1) >= 1e-9) { sp.lv[i] = l + 1; changed = true; }
        });
      });
      if (!changed) return st;                      // (as before: the descent and the check at the end tell)
      var halvedAll = st.halvedAll || bad.length === st.segs.length;   // (v243: see startFaults)
      st = createAt(game, o, fixSpots, spec, evenly); st.halvedAll = halvedAll;
    }
  }
  var START_EPS = 0.5;                              // the polygon a curve's points are taken along, at first
  /* the polygon, its arc length at each vertex, its length, and the piece each vertex comes from. sp.lv: the levels
     by piece (v278: LOCAL — only the pieces where a chord's stretch lay on one polygon leg are made closer; v243–v277
     raised the whole curve: Peter's k = 4 game of 11/15, one curve 877 pieces → 10.6 M points, 1 GB, Aw, Snap) */
  function polyOf(e, sp) {
    var lv = sp && sp.lv, pts = [e.pieces[0][0]], pc = [0], S = [0], i;
    for (i = 0; i < e.pieces.length; i++) {
      var r = G.refinedPolygon([e.pieces[i]], START_EPS / Math.pow(4, (lv && lv[i]) || 0), 16).pts;
      for (var j = 1; j < r.length; j++) { pts.push(r[j]); pc.push(i); }
    }
    for (i = 1; i < pts.length; i++) S.push(S[i - 1] + G.dist(pts[i], pts[i - 1]));
    return { pts: pts, pc: pc, S: S, L: S[S.length - 1] };
  }
  /* null if the start is the drawing's position with no chords crossing; else the chords to cut, [edge, k]
     (the k-th chord of the edge's path): those that cross another chord — or, if the position differs
     without a crossing, those with a spot between them and their curve (spotsAcross), else every chord */
  function startFaults(st, spec) {
    var P = st.P, segs = st.segs, cells = new Map(), CELL = 2 * st.o.D, bad = [];
    function chordOf(k) {
      var u = st.units[st.segLine[k]], e0 = u.edges[0], n0 = st.paths[e0].length - 1;
      return u.edges.length === 2 && st.segK[k] >= n0 ? [u.edges[1], st.segK[k] - n0] : [e0, st.segK[k]];
    }
    for (var k = 0; k < segs.length; k++) {
      var a = segs[k][0], b = segs[k][1];
      var x0 = Math.floor(Math.min(P[a][0], P[b][0]) / CELL), x1 = Math.floor(Math.max(P[a][0], P[b][0]) / CELL);
      var y0 = Math.floor(Math.min(P[a][1], P[b][1]) / CELL), y1 = Math.floor(Math.max(P[a][1], P[b][1]) / CELL);
      for (var cx = x0; cx <= x1; cx++) for (var cy = y0; cy <= y1; cy++) {
        var ck = cx * 65536 + cy, lst = cells.get(ck);
        if (!lst) { cells.set(ck, [k]); continue; }
        for (var i = 0; i < lst.length; i++) {
          var c = segs[lst[i]][0], d = segs[lst[i]][1];
          if (a === c || a === d || b === c || b === d) continue;
          if (G.segCross(P[a], P[b], P[c], P[d])) { bad.push(chordOf(k)); bad.push(chordOf(lst[i])); }
        }
        lst.push(k);
      }
    }
    if (bad.length) return bad;
    if (Rm.positionKey(redrawCurrent(st)) === st.key0) return null;
    bad = spotsAcross(st, spec);
    if (bad.length) return bad;
    /* (v243) every chord is halved ONCE per start, no more: on the picture after move 122 of the trial series' 50-seed
       game (11/6) the position differed with no chord crossing round after round, every chord was halved each time,
       and a re-spacing went from 2,000 points to 484,615 — one step of R took 233 s (the whole R 187 s on Peter's
       machine against 3–10 s for its neighbours). Halved once and still different, the start is taken as it is: the
       descent keeps it apart, and the check at the end (finishRedraw) refuses a changed position, as for a start that
       could not be refined further. That R: 33 s instead of 245 (Node), the position kept, clearance 1.45 against 0.94. */
    if (st.halvedAll) return null;
    for (k = 0; k < segs.length; k++) bad.push(chordOf(k));
    return bad;
  }
  /* (v244) The chords with a spot between them and their curve: the spot is on the other side of the chord than of
     the curve, so the start is another position though no chords cross. Found in the trial series' 50-seed game
     (11/6): after move 49 (88 → 93, drawn thin) the seed 2 lay so close to the new curve that its chord passed on
     the seed's other side; halving every chord once did not bring it back, the descent ran from the wrong start and
     the check at the end refused R four times in a row (21–33 s each). A chord's lens is the chord closed by its arc
     (the curve's polygon between the chord's ends); a spot inside it, other than the curve's own ends, is across. */
  function spotsAcross(st, spec) {
    var g = st.game, P = st.P, bad = [];
    g.edges.forEach(function (e, ei) {
      var path = st.paths[ei], sp = spec[ei], F = sp ? sp.F : [], n = path.length - 2, q;
      if (!sp) for (q = 1; q <= n; q++) F.push(q / (n + 1));
      var all = [0].concat(F, [1]), poly = polyOf(e, sp);
      for (var j = 0; j + 1 < path.length; j++) {
        var lens = [P[path[j]]], x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (q = 0; q < poly.pts.length; q++) if (poly.S[q] > all[j] * poly.L && poly.S[q] < all[j + 1] * poly.L) lens.push(poly.pts[q]);
        lens.push(P[path[j + 1]]);
        if (lens.length < 3) continue;
        lens.forEach(function (p) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); });
        for (var s = 0; s < st.nS; s++) {
          if (s === e.a || s === e.b) continue;
          var X = g.spots[s].x, Y = g.spots[s].y;
          if (X < x0 || X > x1 || Y < y0 || Y > y1) continue;
          if (G.pointInPolygon([X, Y], lens)) { bad.push([ei, j]); break; }
        }
      }
    });
    return bad;
  }
  function createAt(game, o, fixSpots, spec, evenly) {
    var nS = game.spots.length, an = E.analyse(game.spots, game.edges), i;
    var P = game.spots.map(function (s) { return [s.x, s.y]; });
    /* paths[e]: the vertex indices along edge e, from e.a to e.b (spec[e]: its points at these fractions of
       its length, on its polygon of that level — see createRedraw) */
    var paths = game.edges.map(function (e, ei) {
      var sp = spec[ei], pl = polyOf(e, sp), pts = pl.pts, S = pl.S;
      if (sp) {
        var pth = [e.a], q0 = 1;
        sp.F.forEach(function (f) {
          var at = f * pl.L;
          while (q0 < S.length - 1 && S[q0] < at) q0++;
          var t0 = (at - S[q0 - 1]) / ((S[q0] - S[q0 - 1]) || 1), a0 = pts[q0 - 1], a1 = pts[q0];
          pth.push(P.length); P.push([a0[0] + t0 * (a1[0] - a0[0]), a0[1] + t0 * (a1[1] - a0[1])]);
        });
        pth.push(e.b);
        return pth;
      }
      var L = S[S.length - 1], x = L / o.D, path = [e.a], q = 1, least = leastPoints(game, ei);
      /* a curve whose pieces already number one of the two counts nearest L / D (as every curve R
         or A drew does: it goes through its points) keeps its knots as its points — so a second
         press starts exactly where the first ended (v51) */
      var nk = e.pieces.length - 1, xk = 0;          // (counted along the knots, as respace counts)
      for (var j1 = 0; j1 < e.pieces.length; j1++) xk += G.dist(e.pieces[j1][0], e.pieces[j1][3]) / o.D;
      if (!evenly && nk >= least && (nk === Math.max(least, Math.floor(xk)) || nk === Math.max(least, Math.ceil(xk)))) {   // (evenly, v280: spreadEvenly)
        for (var j0 = 0; j0 < nk; j0++) { path.push(P.length); P.push(e.pieces[j0][3].slice()); }
        path.push(e.b);
        return path;
      }
      var k = Math.max(least, Math.round(x));
      for (var j = 1; j <= k; j++) {                // at exactly j/(k+1) of the length (a snap to the polygon's
        var at = L * j / (k + 1);                   //  vertices put points ON the end spot of a short curve)
        while (q < S.length - 1 && S[q] < at) q++;
        var t = (at - S[q - 1]) / ((S[q] - S[q - 1]) || 1), p0 = pts[q - 1], p1 = pts[q];
        path.push(P.length); P.push([p0[0] + t * (p1[0] - p0[0]), p0[1] + t * (p1[1] - p0[1])]);
      }
      path.push(e.b);
      return path;
    });
    var segs = [];
    paths.forEach(function (p) { for (var t = 1; t < p.length; t++) segs.push([p[t - 1], p[t]]); });
    var units = moveUnits(game);
    var lines = units.map(function (u) {
      var ln = paths[u.edges[0]].slice();
      if (u.edges.length === 2) ln = ln.concat(paths[u.edges[1]].slice(1));
      return ln;
    });
    var comfort = 2 * o.d0;                             // the room each curve wants on each side (v207: see the top; v51–v206 by the region there)
    /* for each point inside a curve: its line u and its place k there; for each segment its
       line and place; for each line where its own spots lie on it */
    var vinfo = new Array(P.length), segLine = [], segK = [], segs2 = [], spotAt = [];
    lines.forEach(function (ln, u) {
      var at = {};
      ln.forEach(function (v, k) {
        if (v < nS) (at[v] = at[v] || []).push(k);
        else vinfo[v] = { u: u, k: k };
        if (k > 0) { segs2.push([ln[k - 1], v]); segLine.push(u); segK.push(k - 1); }
      });
      spotAt.push(at);
    });
    segs = segs2;
    function cycleVerts(ci) {
      var out = [];
      an.cycles[ci].halves.forEach(function (h) {
        var p = paths[h.edge].slice();
        if (h.id & 1) p.reverse();
        out = out.concat(p.slice(0, p.length - 1));
      });
      return out;
    }
    var regions = an.regions.map(function (r) {
      return { lives: r.canMove ? r.lives : 0, outside: r.key === -1,
               cycles: r.boundaries.filter(function (bd) { return bd.cycle !== undefined; }).map(function (bd) { return cycleVerts(bd.cycle); }) };
    });
    var fixed = new Uint8Array(P.length);
    if (fixSpots) {
      for (i = 0; i < nS; i++) fixed[i] = 1;
      units.forEach(function (u) { if (u.z >= 0) fixed[u.z] = 0; });   // a move's spot lies on its curve and moves with it
    }
    /* at a move's spot with a third curve: [z, the point before z, the point after z, the third curve's first point] */
    var tees = [];
    units.forEach(function (u) {
      if (u.z < 0 || game.spots[u.z].deg < 3) return;
      paths.forEach(function (p, k) {
        if (k === u.edges[0] || k === u.edges[1]) return;
        if (p[0] === u.z) tees.push([u.z, paths[u.edges[0]][paths[u.edges[0]].length - 2], paths[u.edges[1]][1], p[1]]);
        else if (p[p.length - 1] === u.z) tees.push([u.z, paths[u.edges[0]][paths[u.edges[0]].length - 2], paths[u.edges[1]][1], p[p.length - 2]]);
      });
    });
    /* at every other spot with two or more curve ends (original and hand-added spots): its ends'
       first points, in order round the spot (the order cannot change: nothing crosses) */
    var zs = {}, corners = [];
    units.forEach(function (u) { if (u.z >= 0) zs[u.z] = true; });
    for (i = 0; i < nS; i++) {
      if (zs[i]) continue;
      var nb = [];
      paths.forEach(function (p) { if (p[0] === i) nb.push(p[1]); if (p[p.length - 1] === i) nb.push(p[p.length - 2]); });
      if (nb.length < 2) continue;
      nb.sort(function (u, v) { return Math.atan2(P[u][1] - P[i][1], P[u][0] - P[i][0]) - Math.atan2(P[v][1] - P[i][1], P[v][0] - P[i][0]); });
      corners.push({ s: i, nb: nb });
    }
    var st = { game: game, o: o, key0: Rm.positionKey(game), corners: corners, regions: regions, fixSpots: !!fixSpots, comfort: comfort, vinfo: vinfo, segLine: segLine, segK: segK, spotAt: spotAt, P: P, nS: nS, paths: paths, segs: segs, lines: lines, units: units, fixed: fixed, tees: tees,
               box: [0, 0, game.W0, game.H0], it: 0, done: false, spotR: o.spotR || 0 };
    /* KEEP THE SHAPE (v211, o.keepShape — R unless Room → "R fills the whole area" (v221; "R spreads to the whole area" v211–v220) is on; Peter 10/30: R
       spread the picture sideways in a wide drawing area, "it often looks weird"). Nothing in the energy
       stretches: the live regions' room pushes outward and the area's sides are the only limit, so in a wide
       area the picture grows sideways. Here the limit is a box of the PICTURE'S OWN width-to-height ratio
       instead — the picture's bounding box with the comfort the sides ask for (plus a spot's radius), enlarged
       evenly as far as the drawing area allows, centered on the picture and moved into the area where it
       sticks out (a side longer than the area's is cut to it). The picture lies inside it as it lies inside
       the area: R may enlarge it evenly, not stretch it. */
    if (o.keepShape && P.length) {
      var bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity, mg = comfort + (o.spotR || 0);
      P.forEach(function (q) { if (q[0] < bx0) bx0 = q[0]; if (q[0] > bx1) bx1 = q[0]; if (q[1] < by0) by0 = q[1]; if (q[1] > by1) by1 = q[1]; });
      /* (v301, Peter 11/19) the box's SHAPE is the game's starting layout's (o.shape: where the seeds first stood —
         ui.js startShape; none: the area's), enlarged evenly as far as the area allows, and never smaller than the
         picture as it is. Taken from the picture as it was when R started (v211–v300), the box could only narrow: once
         the picture touched the top and bottom, no R could make it wider again, and a strip it had left along a side
         stayed empty for the rest of the game (his 1000-seed game: x from 0 to 96 of 2560). */
      var pw = bx1 - bx0 + 2 * mg, ph = by1 - by0 + 2 * mg, sh = o.shape;
      var sw = sh ? sh[2] - sh[0] + 2 * mg : game.W0, shh = sh ? sh[3] - sh[1] + 2 * mg : game.H0, sc = Math.min(game.W0 / sw, game.H0 / shh);
      var bw = Math.min(game.W0, Math.max(pw, sc * sw)), bh = Math.min(game.H0, Math.max(ph, sc * shh));
      var cx = Math.min(Math.max((bx0 + bx1) / 2, bw / 2), game.W0 - bw / 2), cy = Math.min(Math.max((by0 + by1) / 2, bh / 2), game.H0 - bh / 2);
      st.box = [cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2];
    }
    /* (v275) A CURVE POINT OUTSIDE THE WINDOW (or the box) is put back just inside it. Its energy was infinite (every
       point inside the window, below), so no step that kept it could ever be taken: Peter's 600-seed game of 11/14,
       point 1368 of the curve 551–815 at y = −2.2 — the R by patches went on and on, and an R that finished
       accepted the curve 1.8 px past the top edge. Inside, the window's sides push it in like any curve point near them.
       st.outPoints counts them (the page itself logs curve points outside the window when R starts). */
    st.outPoints = 0;
    for (var oi = nS; oi < P.length; oi++) {
      if (fixed && fixed[oi]) continue;
      var bxq = st.box, inset = 0.01, qx = Math.min(Math.max(P[oi][0], bxq[0] + inset), bxq[2] - inset), qy = Math.min(Math.max(P[oi][1], bxq[1] + inset), bxq[3] - inset);
      if (qx !== P[oi][0] || qy !== P[oi][1]) { P[oi][0] = qx; P[oi][1] = qy; st.outPoints++; }
    }
    /* each spot's radius (st.rad: the Settings' size, half for a stump with Stumps half size, v212 — relax.js
       fullRadius) */
    var target = o.spotR || 0;
    st.rad = new Float64Array(nS);
    for (i = 0; i < nS; i++) st.rad[i] = Rx.fullRadius(game.spots[i], target);
    return st;
  }

  /* The energy at P (see the top). With g and cap: its gradient into g (n × [x, y]) and
     cap[i] = how far vertex i may move this step (PrEd: a third of its distance to anything it
     could hit — every segment not its own, the window's sides — counted up to the horizon H:
     beyond it a third of H keeps it clear whatever the other side does). Segments are found
     through a grid of cells of size H, one ring round each vertex's own. */
  function evaluate(st, P, g, cap) {
    var n = P.length, o = st.o, D = o.D, lam = o.lambda === undefined ? 1 : o.lambda, box = st.box, E = 0, i, k;
    var segs = st.segs, lines = st.lines, vinfo = st.vinfo, rad = st.rad, KH = HORIZON, H = KH * 2 * D, CELL = H;
    var pt = st.patch || null, held = st.fixed;      // (v269) a patch: only what its free points can change — see setPatch
    /* φ for a comfort distance c: (c/r − 1)², growing like (c/r)² towards 0, falling smoothly (with its slope) to 0 at c */
    /* r is a distance less a pad (a spot's radius, where a spot is measured; else 0). Where r is
       below EPS (a pixel) φ goes on as φ of r' = EPS · d / (EPS + pad), d = r + pad the plain
       distance: continuous at r = EPS, finite where a curve runs through a spot's disc (a fresh
       layout, Z, starts so), and INFINITE as d → 0 — a barrier. (v113–v119 went on LINEARLY below
       EPS, finite even at d = 0: on Peter's 30-spot game of 9/30 the descent from a fresh layout
       pressed spot 76 onto a curve until 4e-14 px apart, where PrEd holds a point for good — 14 of
       50 layouts crawled on for 25 minutes and more. v120.) */
    var EPS = 1;
    function phi0(r, c) { var Hc = KH * c; if (r >= Hc) return 0; if (KH === 1) { var q = c / r - 1; return q * q; } var h1 = 1 / Hc, q2 = (1 / r - h1) / (1 / c - h1); return q2 * q2; }
    function phi01(r, c) { var Hc = KH * c; if (r >= Hc) return 0; if (KH === 1) { var q = c / r - 1; return -2 * q * c / (r * r); } var h1 = 1 / Hc, den = 1 / c - h1, q2 = (1 / r - h1) / den; return -2 * q2 / (den * r * r); }
    function phi(r, c, pad) { if (r >= EPS) return phi0(r, c); pad = pad || 0; return phi0(EPS * (r + pad) / (EPS + pad), c); }
    function phi1(r, c, pad) { if (r >= EPS) return phi01(r, c); pad = pad || 0; return phi01(EPS * (r + pad) / (EPS + pad), c) * EPS / (EPS + pad); }
    /* (a patch: only its free points' gradient and cap are ever read — the rest of g and cap is left as it is) */
    if (g && pt) for (i = 0; i < pt.free.length; i++) { g[pt.free[i]][0] = 0; g[pt.free[i]][1] = 0; cap[pt.free[i]] = H; }
    else if (g) for (i = 0; i < n; i++) { g[i][0] = 0; g[i][1] = 0; cap[i] = H; }
    function push(v, fx, fy) { g[v][0] += fx; g[v][1] += fy; }
    /* f · ∇(arc length of legs kFrom … kTo−1 of a line): ± the unit vector of each leg at its ends */
    function pushArc(arc, f) {
      var ln = lines[arc[0]];
      for (var j = arc[1]; j < arc[2]; j++) {
        var a1 = ln[j], b1 = ln[j + 1], ex = P[b1][0] - P[a1][0], ey = P[b1][1] - P[a1][1], el = Math.sqrt(ex * ex + ey * ey) || 1e-12;
        push(b1, f * ex / el, f * ey / el); push(a1, -f * ex / el, -f * ey / el);
      }
    }
    /* ROOM BY LIVES: −W Σ lives · log(area) over the regions that still have a move (the outside's
       area also gets the window's), W = π (D/2)² — each life is worth a disc of radius D/2 (v207; D
       before, against the 2 D comfort — see the top): a region's
       pressure, W · lives / area per unit of boundary, meets the pull of its curves' length where
       its area is about W · lives. (v45–v50 had it against a weak tension, κ = 0.03, and curves
       wound into mazes to gain area; v51 dropped it and live regions got squeezed — Peter, 9/24:
       "shouldn't that region be much larger? It has three lives left!") */
    var PW = Math.PI * D * D / 4;
    for (var rq = 0; pt && rq < pt.regions.length; rq++) {   // a patch: the area as its fixed part + the edges that can move
      var rgp = st.regions[pt.regions[rq]], le = pt.redges[rq], Ap = pt.A0[rq], tr = pt.rtri[rq];
      for (var eq = 0; eq < le.length; eq += 2) Ap += (P[le[eq]][0] * P[le[eq + 1]][1] - P[le[eq + 1]][0] * P[le[eq]][1]) / 2;
      if (!(Ap > 0)) return Infinity;
      E -= PW * rgp.lives * Math.log(Ap);
      if (!g) continue;
      var fpp = -PW * rgp.lives / Ap / 2;
      for (eq = 0; eq < tr.length; eq += 3) { g[tr[eq + 1]][0] += fpp * (P[tr[eq + 2]][1] - P[tr[eq]][1]); g[tr[eq + 1]][1] += fpp * (P[tr[eq]][0] - P[tr[eq + 2]][0]); }
    }
    for (var ri = 0; !pt && ri < st.regions.length; ri++) {
      var rg = st.regions[ri];
      if (!rg.lives) continue;
      var A = rg.outside ? (box[2] - box[0]) * (box[3] - box[1]) : 0;
      rg.cycles.forEach(function (c) { A += Eng.signedArea(c.map(function (v) { return P[v]; })); });
      if (!(A > 0)) return Infinity;
      E -= PW * rg.lives * Math.log(A);
      if (!g) continue;
      var fp = -PW * rg.lives / A / 2;
      rg.cycles.forEach(function (c) {
        for (var q = 0, m = c.length; q < m; q++) {
          var pv = P[c[(q + m - 1) % m]], nx = P[c[(q + 1) % m]];
          g[c[q]][0] += fp * (nx[1] - pv[1]); g[c[q]][1] += fp * (pv[0] - nx[0]);
        }
      });
    }
    /* arc length along each line (for the self rule) */
    var S = [];
    function arcOf(li) {                            // (a patch asks for few of them: made when first wanted)
      var s = S[li];
      if (s) return s;
      var ln = lines[li]; s = S[li] = [0];
      for (var t = 1; t < ln.length; t++) s.push(s[t - 1] + G.dist(P[ln[t]], P[ln[t - 1]]));
      return s;
    }
    /* LENGTH, and even spacing of the points along each curve (a gauge: it only moves them along) */
    (pt ? pt.paths : st.paths).forEach(function (p) {
      var m = p.length - 1, L = 0, ls = [], us = [], t;
      for (t = 0; t < m; t++) {
        var vx = P[p[t + 1]][0] - P[p[t]][0], vy = P[p[t + 1]][1] - P[p[t]][1], l = Math.sqrt(vx * vx + vy * vy) || 1e-12;
        ls.push(l); us.push([vx / l, vy / l]); L += l;
      }
      var mu = L / m, v2 = 0;
      for (t = 0; t < m; t++) v2 += (ls[t] - mu) * (ls[t] - mu);
      E += LENGTH * L + v2 / mu;
      if (!g) return;
      for (t = 0; t < m; t++) {
        var c = LENGTH + 2 * (ls[t] - mu) / mu - v2 / (mu * mu * m);
        push(p[t + 1], c * us[t][0], c * us[t][1]); push(p[t], -c * us[t][0], -c * us[t][1]);
      }
    });
    /* (v322, Peter 12/7) ANOTHER CURVE COUNTED BY ITS STRETCHES. Until now each other curve counted once, at the
       segment that crowds most — and inside a U-turn of one curve (a tongue) a point halfway between the two strands
       sits on a crease: the energy there is φ of the NEARER strand, a V along the midline, its gradient one-sided, and
       no step lowers the energy (measured on Peter's move-337 picture of 12/7: the seeds 297, 292, 347, 341 within
       0.001–0.03 px of their finger's midline, every box at the finger's end refusing its first step, while pulling
       the finger back lowers the energy by 101 a pixel). Now: along the other curve the distance d(s) has local minima
       (one per stretch that comes near) and local maxima between them; the curve counts Σ φ(minima) − Σ φ(maxima).
       Where one stretch is near, that is the old term exactly; inside a U-turn both strands count, smoothly; where two
       stretches merge (a minimum, the maximum between and the other minimum meet) the sum changes continuously. On a
       segment d is convex, so a minimum is a segment's nearest point (inside it, or a vertex both neighbours approach),
       a maximum a vertex both neighbours leave. Returns [sign, distance, a, b, t, …]: the point a + t (b − a). */
    /* (the stretches' work in flat buffers, made once an evaluation and reused point after point: mN entries of the
       point in hand — curve, leg, segment, distance, t — and the terms found from them, nT of them; v2 of the trial
       made two arrays and an object for every point and curve, and late in a 500-seed game R took 4–5× v318's time a
       box) */
    var mCap = 64, mV = new Int32Array(mCap), mKa = new Int32Array(mCap), mK = new Int32Array(mCap), mD = new Float64Array(mCap), mT = new Float64Array(mCap), mO = new Int32Array(mCap), mN = 0;
    var tCap = 64, tS = new Int8Array(tCap), tD = new Float64Array(tCap), tA = new Int32Array(tCap), tB = new Int32Array(tCap), tT = new Float64Array(tCap), nT = 0;
    function mAdd(v, ka, k, dd, t) {
      if (mN === mCap) {
        mCap *= 2;
        var gr = function (A, T) { var B = new T(mCap); B.set(A); return B; };
        mV = gr(mV, Int32Array); mKa = gr(mKa, Int32Array); mK = gr(mK, Int32Array); mD = gr(mD, Float64Array); mT = gr(mT, Float64Array); mO = new Int32Array(mCap);
      }
      mV[mN] = v; mKa[mN] = ka; mK[mN] = k; mD[mN] = dd; mT[mN] = t; mN++;
    }
    function tAdd(sg, d, a, b, t) {
      if (nT === tCap) {
        tCap *= 2;
        var gr = function (A, T) { var B = new T(tCap); B.set(A); return B; };
        tS = gr(tS, Int8Array); tD = gr(tD, Float64Array); tA = gr(tA, Int32Array); tB = gr(tB, Int32Array); tT = gr(tT, Float64Array);
      }
      tS[nT] = sg; tD[nT] = d; tA[nT] = a; tB[nT] = b; tT[nT] = t; nT++;
    }
    function stretches(y) {                         // the terms of the point y from its mN entries (all curves at once)
      nT = 0;
      var j, q;
      for (j = 0; j < mN; j++) {                     // sorted by curve, then leg (insertion sort: a handful of entries)
        var e = j, v0 = mV[j], k0 = mKa[j];
        for (q = j - 1; q >= 0 && (mV[mO[q]] > v0 || (mV[mO[q]] === v0 && mKa[mO[q]] > k0)); q--) mO[q + 1] = mO[q];
        mO[q + 1] = e;
      }
      for (j = 0; j < mN; j++) {
        var o = mO[j], v = mV[o], ka = mKa[o], k1 = mK[o], dd1 = mD[o], t1 = mT[o], pa = segs[k1][0], pb = segs[k1][1];
        var pr = j > 0 && mV[mO[j - 1]] === v && mKa[mO[j - 1]] === ka - 1 ? mO[j - 1] : -1;
        var nx = j + 1 < mN && mV[mO[j + 1]] === v && mKa[mO[j + 1]] === ka + 1 ? mO[j + 1] : -1;
        if (t1 > 0 && t1 < 1) tAdd(1, dd1, pa, pb, t1);
        else if (t1 === 0) { if (pr < 0 || mT[pr] === 1) tAdd(1, dd1, pa, pb, 0); }   // at the segment's first vertex: a minimum if the one before comes to it too
        else if (nx < 0) tAdd(1, dd1, pa, pb, 1);    // (t 1, nothing after it near or the line's end: a minimum)
        /* the vertex after this segment: a maximum when this segment's nearest point is before it and the next one's after */
        if (nx >= 0 && t1 < 1 && mT[nx] > 0) {
          var vv = lines[v][ka + 1], ex = P[y][0] - P[vv][0], ey = P[y][1] - P[vv][1], dv = Math.sqrt(ex * ex + ey * ey);
          if (dv > 0) tAdd(-1, dv, vv, vv, 0);
        }
      }
    }
    /* the grid */
    var cells = new Map();
    for (var kq = 0, nk = pt ? pt.segs.length : segs.length; kq < nk; kq++) {
      k = pt ? pt.segs[kq] : kq;
      var a = segs[k][0], b = segs[k][1];
      var x0 = Math.floor(Math.min(P[a][0], P[b][0]) / CELL), x1 = Math.floor(Math.max(P[a][0], P[b][0]) / CELL);
      var y0 = Math.floor(Math.min(P[a][1], P[b][1]) / CELL), y1 = Math.floor(Math.max(P[a][1], P[b][1]) / CELL);
      for (var cx = x0; cx <= x1; cx++) for (var cy = y0; cy <= y1; cy++) {
        var ck = cx * 65536 + cy, lst = cells.get(ck);
        if (!lst) cells.set(ck, lst = []);
        lst.push(k);
      }
    }
    /* seen[k] = the stamp of the point that last met segment k: this evaluation's number × n + the point
       (v54: v45–v53 reset the marks after every point, O(points × segments) per evaluation) */
    var seen = st.seen || (st.seen = new Float64Array(segs.length)), stampBase = (st.evals = (st.evals || 0) + 1) * n;
    var nL = lines.length, bestD = new Float64Array(nL), bestK = new Int32Array(nL), bestT = new Float64Array(nL), bestW = new Array(nL), bestA = new Array(nL), bestS = new Float64Array(nL), mark = new Int32Array(nL).fill(-1), touched = [];
    var RING = 1, cB = st.comfort;
    for (var yq = 0, ny = pt ? pt.active.length : n; yq < ny; yq++) {
      var y = pt ? pt.active[yq] : yq;
      var X = Math.floor(P[y][0] / CELL), Y = Math.floor(P[y][1] / CELL), vi = vinfo[y], u = vi ? vi.u : -1, Su = vi ? arcOf(u) : null, sy = vi ? Su[vi.k] : 0;
      touched.length = 0; mN = 0;
      var mLim = KH * st.comfort + (vi ? 0 : rad[y]);   // (beyond it φ is 0: a minimum or maximum there counts nothing, and leaving it out changes no nearer one's kind)
      for (var dx = -RING; dx <= RING; dx++) for (var dy = -RING; dy <= RING; dy++) {
        var list = cells.get((X + dx) * 65536 + Y + dy);
        if (!list) continue;
        for (var li = 0; li < list.length; li++) {
          k = list[li];
          if (seen[k] === stampBase + y) continue;
          seen[k] = stampBase + y;
          a = segs[k][0]; b = segs[k][1];
          if (y === a || y === b) continue;
          var vx = P[b][0] - P[a][0], vy = P[b][1] - P[a][1], L2 = vx * vx + vy * vy;
          var t = L2 > 0 ? Math.max(0, Math.min(1, ((P[y][0] - P[a][0]) * vx + (P[y][1] - P[a][1]) * vy) / L2)) : 0;
          var ux = P[y][0] - P[a][0] - t * vx, uy = P[y][1] - P[a][1] - t * vy, dd = Math.sqrt(ux * ux + uy * uy);
          if (!(dd > 0)) return Infinity;
          if (g) { if (dd < cap[y]) cap[y] = dd; if (dd < cap[a]) cap[a] = dd; if (dd < cap[b]) cap[b] = dd; }
          if (dd >= H) continue;
          var v = st.segLine[k];
          var ka, s0, s1, sig, wt = ONE, arc = null;
          if (!vi) {                                // a spot: the other curves, and its own where it has come back
            if (y >= st.nS) continue;
            var own = st.spotAt[v][y];
            if (own !== undefined) {                // (Z, 9/30: a curve's far part passed 0.06 px from its own spot
              ka = st.segK[k]; s0 = arcOf(v)[ka]; s1 = arcOf(v)[ka + 1]; sig = Infinity;   //  between two of its points — the points'
              for (var oi = 0; oi < own.length; oi++) {                            //  term below never saw the segment)
                var sp = arcOf(v)[own[oi]], sg1 = sp < s0 ? s0 - sp : sp > s1 ? sp - s1 : 0;
                if (sg1 < sig) { sig = sg1; arc = sp < s0 ? [v, own[oi], ka] : [v, ka + 1, own[oi]]; }
              }
              wt = selfWeight(dd, sig);
              if (!wt[0]) continue;
            }
          } else if (v === u) {                     // its own curve: only where it has come back (as in the band)
            ka = st.segK[k]; s0 = Su[ka]; s1 = Su[ka + 1];
            sig = sy < s0 ? s0 - sy : sy > s1 ? sy - s1 : 0;
            arc = sy < s0 ? [v, vi.k, ka] : [v, ka + 1, vi.k];
            wt = selfWeight(dd, sig);
            if (!wt[0]) continue;
          }
          /* of a line's segments the one that crowds most: the nearest, weighted by ψ for the
             curve's own — the nearest alone jumped when it changed to a segment of another weight
             (a hairpin of 14-42 in Peter's 30-spot game, 9/30: E rose 260 for a step of 1e-6 px) */
          if (wt === ONE) {                          // (v322) another curve: kept by its stretches, below
            if (dd < mLim) mAdd(v, st.segK[k], k, dd, t);
            continue;
          }
          var score = wt[0] / (dd * dd);
          if (mark[v] !== y) { mark[v] = y; bestS[v] = -1; touched.push(v); }
          if (score > bestS[v]) { bestS[v] = score; bestD[v] = dd; bestK[v] = k; bestT[v] = t; bestW[v] = wt; bestA[v] = arc; }
        }
      }
      if (!vi) {
        /* a SPOT against the curves near it (not its own), each once: λ D φ — a spot counts as a
           stretch D of curve */
        for (var tj = 0; tj < touched.length; tj++) {
          v = touched[tj]; k = bestK[v]; t = bestT[v]; a = segs[k][0]; b = segs[k][1];
          var rr = bestD[v] - rad[y];             // (inside the disc, rr ≤ 0: see phi — a fresh layout (Z)
          if (!(bestD[v] > 0)) return Infinity;  //  starts with curves through spots' discs)
          var sxv = P[b][0] - P[a][0], syv = P[b][1] - P[a][1], qx0 = P[a][0] + t * sxv, qy0 = P[a][1] + t * syv, cc = st.comfort;
          var wS = bestW[v];
          E += lam * D * wS[0] * phi(rr, cc, rad[y]);
          if (!g) continue;
          var ff = lam * D * (wS[0] * phi1(rr, cc, rad[y]) + wS[1] * phi(rr, cc, rad[y])) / bestD[v], ffx = ff * (P[y][0] - qx0), ffy = ff * (P[y][1] - qy0);
          push(y, ffx, ffy); push(a, -ffx * (1 - t), -ffy * (1 - t)); push(b, -ffx * t, -ffy * t);
          if (wS[2]) pushArc(bestA[v], lam * D * wS[2] * phi(rr, cc, rad[y]));
        }
        if (mN) stretches(y);
        for (var tq = 0; mN && tq < nT; tq++) {
          var sgn = tS[tq], dS = tD[tq], aS = tA[tq], bS = tB[tq], tSS = tT[tq], rS = dS - rad[y];
          E += sgn * lam * D * phi(rS, st.comfort, rad[y]);
          if (!g) continue;
          var qxS = P[aS][0] + tSS * (P[bS][0] - P[aS][0]), qyS = P[aS][1] + tSS * (P[bS][1] - P[aS][1]);
          var fS = sgn * lam * D * phi1(rS, st.comfort, rad[y]) / dS, fxS = fS * (P[y][0] - qxS), fyS = fS * (P[y][1] - qyS);
          push(y, fxS, fyS); push(aS, -fxS * (1 - tSS), -fyS * (1 - tSS)); push(bS, -fxS * tSS, -fyS * tSS);
        }
        continue;
      }
      /* CROWDING at this point: λ w Σ φ over what is near — each other curve once (its nearest
         point), its own where it comes back, each spot, the window's sides */
      var ln = lines[u], pv = P[ln[vi.k - 1]], nx = P[ln[vi.k + 1]], py = P[y];
      var la = G.dist(py, pv), lb = G.dist(nx, py), w = (la + lb) / 2;
      var c = st.comfort, Phi = 0;
      for (var ti = 0; ti < touched.length; ti++) {
        v = touched[ti]; var r = bestD[v]; k = bestK[v]; t = bestT[v]; a = segs[k][0]; b = segs[k][1];
        var qx = P[a][0] + t * (P[b][0] - P[a][0]), qy = P[a][1] + t * (P[b][1] - P[a][1]);
        var wC = bestW[v];
        Phi += wC[0] * phi(r, c);
        if (!g) continue;
        var f = lam * w * (wC[0] * phi1(r, c) + wC[1] * phi(r, c)) / r, fx = f * (py[0] - qx), fy = f * (py[1] - qy);
        push(y, fx, fy); push(a, -fx * (1 - t), -fy * (1 - t)); push(b, -fx * t, -fy * t);
        if (wC[2]) pushArc(bestA[v], lam * w * wC[2] * phi(r, c));
      }
      if (mN) stretches(y);
      for (var tq2 = 0; mN && tq2 < nT; tq2++) {
        var sg2 = tS[tq2], d2 = tD[tq2], a2 = tA[tq2], b2 = tB[tq2], t2 = tT[tq2];
        Phi += sg2 * phi(d2, c);
        if (!g) continue;
        var qx2 = P[a2][0] + t2 * (P[b2][0] - P[a2][0]), qy2 = P[a2][1] + t2 * (P[b2][1] - P[a2][1]);
        var f2 = sg2 * lam * w * phi1(d2, c) / d2, fx2 = f2 * (py[0] - qx2), fy2 = f2 * (py[1] - qy2);
        push(y, fx2, fy2); push(a2, -fx2 * (1 - t2), -fy2 * (1 - t2)); push(b2, -fx2 * t2, -fy2 * t2);
      }
      for (var sq = 0, nsq = pt ? pt.spots.length : st.nS; sq < nsq; sq++) {
        var s = pt ? pt.spots[sq] : sq;
        var sx = P[s][0] - py[0], sy2 = P[s][1] - py[1], ds = Math.sqrt(sx * sx + sy2 * sy2), rs = ds - rad[s], pad = rad[s];
        if (rs >= H) continue;
        var own = st.spotAt[u][s], wP = ONE;        // its own curve's spots: only where it has come back
        if (own !== undefined) {
          rs = ds; pad = 0;                         // (from the centre: a short curve's points lie within a spot's radius of its ends)
          var sg = Infinity, arcP = null;
          for (var oi = 0; oi < own.length; oi++) {
            var ko = own[oi], sg1 = Math.abs(sy - Su[ko]);
            if (sg1 < sg) { sg = sg1; arcP = ko < vi.k ? [u, ko, vi.k] : [u, vi.k, ko]; }
          }
          wP = selfWeight(rs, sg);
          if (!wP[0]) continue;
        }
        if (!(ds > 0)) return Infinity;
        Phi += wP[0] * phi(rs, c, pad);
        if (!g) continue;
        f = lam * w * (wP[0] * phi1(rs, c, pad) + wP[1] * phi(rs, c, pad)) / ds; fx = -f * sx; fy = -f * sy2;   // (drs/dy = dds/dy)
        push(y, fx, fy); push(s, -fx, -fy);
        if (wP[2]) pushArc(arcP, lam * w * wP[2] * phi(rs, c, pad));
      }
      var walls = [py[0] - box[0], box[2] - py[0], py[1] - box[1], box[3] - py[1]];
      for (var wi = 0; wi < 4; wi++) {
        if (!(walls[wi] > 0)) return Infinity;
        Phi += phi(walls[wi], cB);
        if (!g) continue;
        f = lam * w * phi1(walls[wi], cB);
        push(y, wi === 0 ? f : wi === 1 ? -f : 0, wi === 2 ? f : wi === 3 ? -f : 0);
      }
      E += lam * w * Phi;
      if (g) {                                      // w's own gradient
        var fw = lam * Phi / 2, ax = (py[0] - pv[0]) / (la || 1e-12), ay = (py[1] - pv[1]) / (la || 1e-12), bx = (nx[0] - py[0]) / (lb || 1e-12), by = (nx[1] - py[1]) / (lb || 1e-12);
        push(y, fw * (ax - bx), fw * (ay - by)); push(ln[vi.k - 1], -fw * ax, -fw * ay); push(ln[vi.k + 1], fw * bx, fw * by);
      }
    }
    /* BENDING: D² Σ |second difference|² / ℓ³ ≈ D² Σ θ² / ℓ = D² ∫ κ² ds, the elastic energy: a bend
       tighter than D costs more than its length (ℓ the mean of the two legs) */
    var cBend = D * D;
    var q;
    for (var li2 = 0, nb2 = pt ? pt.bends.length / 2 : lines.length; li2 < nb2; li2++) {
      var L3 = lines[pt ? pt.bends[2 * li2] : li2];
      for (q = pt ? pt.bends[2 * li2 + 1] : 1; pt ? q === pt.bends[2 * li2 + 1] : q + 1 < L3.length; q++) {
        var p0 = P[L3[q - 1]], p1 = P[L3[q]], p2 = P[L3[q + 1]];
        var ax2 = p1[0] - p0[0], ay2 = p1[1] - p0[1], bx2 = p2[0] - p1[0], by2 = p2[1] - p1[1];
        var lA = Math.sqrt(ax2 * ax2 + ay2 * ay2), lB = Math.sqrt(bx2 * bx2 + by2 * by2), ell = (lA + lB) / 2;
        if (!(ell > 0)) return Infinity;
        var sx2 = bx2 - ax2, sy3 = by2 - ay2, s2 = sx2 * sx2 + sy3 * sy3, e3 = ell * ell * ell;
        E += cBend * s2 / e3;
        if (!g) continue;
        var c2 = 2 * cBend / e3, c3 = -3 * cBend * s2 / (e3 * ell) / 2;
        var uax = lA > 0 ? ax2 / lA : 0, uay = lA > 0 ? ay2 / lA : 0, ubx = lB > 0 ? bx2 / lB : 0, uby = lB > 0 ? by2 / lB : 0;
        push(L3[q - 1], c2 * sx2 - c3 * uax, c2 * sy3 - c3 * uay);
        push(L3[q], -2 * c2 * sx2 + c3 * (uax - ubx), -2 * c2 * sy3 + c3 * (uay - uby));
        push(L3[q + 1], c2 * sx2 + c3 * ubx, c2 * sy3 + c3 * uby);
      }
    }
    /* a T at a move's spot with a third curve (v48): D Σ (t·n)² over the two halves' first legs n,
       t the third curve's — it leaves at right angles */
    var tees = pt ? pt.tees : st.tees, corners = pt ? pt.corners : st.corners;
    for (var tI = 0; tI < tees.length; tI++) {
      var T = tees[tI], z = P[T[0]], tv = [P[T[3]][0] - z[0], P[T[3]][1] - z[1]], tln = Math.sqrt(tv[0] * tv[0] + tv[1] * tv[1]) || 1e-9, tu = [tv[0] / tln, tv[1] / tln];
      for (var hh = 1; hh <= 2; hh++) {
        var vv = T[hh], Lg = [P[vv][0] - z[0], P[vv][1] - z[1]], ll = Math.sqrt(Lg[0] * Lg[0] + Lg[1] * Lg[1]) || 1e-9, nu = [Lg[0] / ll, Lg[1] / ll];
        var cs = tu[0] * nu[0] + tu[1] * nu[1];
        E += D * cs * cs;
        if (!g) continue;
        var ft = 2 * D * cs;
        var gT = [ft * (nu[0] - cs * tu[0]) / tln, ft * (nu[1] - cs * tu[1]) / tln], gL = [ft * (tu[0] - cs * nu[0]) / ll, ft * (tu[1] - cs * nu[1]) / ll];
        push(T[3], gT[0], gT[1]); push(vv, gL[0], gL[1]); push(T[0], -gT[0] - gL[0], -gT[1] - gL[1]);
      }
    }
    /* ANGLES at a spot (Peter's cusp at 7, 9/24): the curves leave it at equal angles — straight
       through a spot with two, 120° apart with three: D Σ (θ − 2π/k)² over the k angles between
       neighbouring first legs */
    for (var ci = 0; ci < corners.length; ci++) {
      var C = corners[ci], sp = C.s, kk = C.nb.length, want = 2 * Math.PI / kk;
      for (q = 0; q < kk; q++) {
        var U = C.nb[q], W = C.nb[(q + 1) % kk];
        var uxx = P[U][0] - P[sp][0], uyy = P[U][1] - P[sp][1], wx = P[W][0] - P[sp][0], wy = P[W][1] - P[sp][1];
        var th = Math.atan2(uxx * wy - uyy * wx, uxx * wx + uyy * wy);
        if (th <= 0) th += 2 * Math.PI;
        E += D * (th - want) * (th - want);
        if (!g) continue;
        var fa = 2 * D * (th - want), u2 = uxx * uxx + uyy * uyy, w2 = wx * wx + wy * wy;
        var gux = fa * uyy / u2, guy = -fa * uxx / u2, gwx = -fa * wy / w2, gwy = fa * wx / w2;
        push(U, gux, guy); push(W, gwx, gwy); push(sp, -gux - gwx, -guy - gwy);
      }
    }
    /* SPOTS against spots and the window's sides (a spot counts as a stretch D of curve: this is
       what places a spot with no curves). Between the DISCS (v190; was centre to centre — with spots 27.6 px
       across, two seeds whose discs touched were still 28 px apart by that measure and hardly pushed: Peter's
       100-seed game of 10/20, where no curve could pass between seeds 30 and 7; v188 added a second term,
       between the discs, for pairs with a seed, now this one) */
    for (var iq = 0, nsp = pt ? pt.spots.length : st.nS; iq < nsp; iq++) {
      i = pt ? pt.spots[iq] : iq;
      for (var jq = iq + 1; jq < nsp; jq++) {
        var j = pt ? pt.spots[jq] : jq;
        if (pt && held[i] && held[j]) continue;
        var dij = G.dist(P[i], P[j]), padij = st.game.spots[i].deg > 0 && st.game.spots[j].deg > 0 ? 0 : rad[i] + rad[j], rij = dij - padij;
        if (!(dij > 0)) return Infinity;
        if (g) { if (dij < cap[i]) cap[i] = dij; if (dij < cap[j]) cap[j] = dij; }
        if (rij >= KH * D) continue;
        E += lam * D * phi(rij, D, padij);
        if (!g) continue;
        var fs = lam * D * phi1(rij, D, padij) / dij, qx2 = fs * (P[i][0] - P[j][0]), qy2 = fs * (P[i][1] - P[j][1]);
        push(i, qx2, qy2); push(j, -qx2, -qy2);
      }
      /* (v228) a spot whose disc reaches over the window's side — its centre still inside — counts like a curve
         through a disc (phi's pad): finite, pushing it in. Before, the energy was infinite there and R could not
         take a single step: Peter's 200-seed game of 11/1 on v226, a thin move put spot 381 at 3.4 px from the top
         (its radius 6.6) at move 181, and every R from then on was refused after minutes. */
      if (pt && held[i]) continue;
      var ri = rad[i], ws = [P[i][0] - box[0] - ri, box[2] - P[i][0] - ri, P[i][1] - box[1] - ri, box[3] - P[i][1] - ri];
      for (wi = 0; wi < 4; wi++) {
        if (!(ws[wi] + ri > 0)) return Infinity;
        E += lam * D * phi(ws[wi], cB, ri);
        if (!g) continue;
        f = lam * D * phi1(ws[wi], cB, ri);
        push(i, wi === 0 ? f : wi === 1 ? -f : 0, wi === 2 ? f : wi === 3 ? -f : 0);
      }
    }
    /* every point inside the window */
    for (var wq = 0, nw = pt ? pt.free.length : n; wq < nw; wq++) {
      i = pt ? pt.free[wq] : wq;
      var wl = P[i][0] - box[0], wr = box[2] - P[i][0], wt = P[i][1] - box[1], wb = box[3] - P[i][1];
      if (!(wl > 0 && wr > 0 && wt > 0 && wb > 0)) return Infinity;
      if (g) cap[i] = Math.min(cap[i], wl, wr, wt, wb);
      if (g && pt) cap[i] = Math.min(cap[i], P[i][0] - pt.box[0], pt.box[2] - P[i][0], P[i][1] - pt.box[1], pt.box[3] - P[i][1]);   // a patch's points stay in its box
    }
    return E;
  }

  /* One descent step: L-BFGS (the last MEM steps) on the free vertices, the step cut back
     uniformly until no vertex moves more than a third of its cap (so nothing can cross), then
     halved until the energy falls (Armijo). When no step lowers the energy, even along the plain
     gradient, the drawing has converged (v51: before, a fixed 300 steps with a cooling step size
     — where it stopped was arbitrary, and each press of R or A went on further). */
  /* Slide the inner points of each edge along its polyline Q towards even spacing: every point
     of the edge by the same fraction of the way (measured along the polyline, so that their order
     is kept — moving each as far as it could reorder them and fold the curve), the fraction the
     largest that keeps each within what is left of its third of the cap after the step from P,
     so that nothing can cross. */
  function even(st, P, Q) {
    st.paths.forEach(function (p) {
      var m = p.length - 1, S = [0], t;
      if (m < 2) return;
      for (t = 1; t <= m; t++) S.push(S[t - 1] + G.dist(Q[p[t]], Q[p[t - 1]]));
      var L = S[m];
      if (!(L > 0)) return;
      function at(a) {                             // the point of the polyline at arc length a
        var q = 1;
        while (q < m && S[q] < a) q++;
        var f = (a - S[q - 1]) / ((S[q] - S[q - 1]) || 1), A = Q[p[q - 1]], B = Q[p[q]];
        return [A[0] + f * (B[0] - A[0]), A[1] + f * (B[1] - A[1])];
      }
      var frac = 1;
      for (t = 1; t < m; t++) {
        var i = p[t], T = at(L * t / m), dl = G.dist(T, Q[i]);
        if (!(dl > 0)) continue;
        var room = st.fixed[i] ? 0 : st.cap[i] / 3 - G.dist(Q[i], P[i]);
        frac = Math.min(frac, Math.max(0, room) / dl);
      }
      if (!(frac > 0)) return;
      var moved = [];
      for (t = 1; t < m; t++) moved.push(at((1 - frac) * S[t] + frac * L * t / m));
      for (t = 1; t < m; t++) { Q[p[t]][0] = moved[t - 1][0]; Q[p[t]][1] = moved[t - 1][1]; }
    });
  }
  var MEM = 8;
  /* THE PUSH SMOOTHED ALONG THE CURVES (v241; built on the sobolev branch, Peter 11/2: "Later stumps and tongues move very slowly, and
     eventually, in a large game they seem to stay put"). Pulling in a tongue or sliding a stump along its curves moves
     a long strand of points together, but the energy pulls only at its end (on a straight stretch the pulls on a
     point cancel); with one step scale for all points that pull travels back along the strand a point at a time, so
     the steps needed grow with the square of the strand's points, and the stop rule ends R first. Measured in Node:
     the 200-seed picture at move 344 — R stopped after 42 steps with the tongue's seed at x 45; smoothed, 726 steps,
     the seed at 850, the curves 64,146 → 54,030 px. Remedy, the Sobolev (H¹) gradient: L-BFGS's starting matrix is
     c (I + βL)⁻¹ instead of c I, L the graph Laplacian of the polylines (consecutive points of a curve, curves joined
     at their spots), c the preconditioned Barzilai–Borwein scale s·y / y·(I + βL)⁻¹y. A pull at a tongue's tip then
     moves the whole strand in one step. It changes how R steps, not the energy R lowers. Only when the spots may
     move (R): with the seeds kept (A, the smoothing after the area is filled) the points
     move across their curves and are spread again — there it made A slower (14-02-36 15 → 26 s) and is left out.
     SMOOTH_BETA: the strength, about √β point spacings along a curve (β 100: ten spacings, ≈ 10 D); 10, 100 and 1000
     all pulled the tongue in, 100 went furthest. */
  var SMOOTH_BETA = 100;
  function smoothing(st) { return st.fixSpots ? 0 : SMOOTH_BETA; }
  /* x = (I + βL)⁻¹ v on the free points (fixed points held at 0), per coordinate; conjugate gradients with
     Jacobi's preconditioner (I + βL is symmetric positive definite, its diagonal 1 + β · a point's degree) */
  function smoothAlong(st, v) {
    var F = st.F, m = F.length, beta = smoothing(st), x = new Float64Array(2 * m), sm = st.Fsm, i, k;
    if (!sm) {                                      // (built again when the free points or the segments change: descend clears it)
      var loc = new Int32Array(st.P.length).fill(-1), deg = new Float64Array(m), pairs = [], segs = st.segs;
      for (i = 0; i < m; i++) loc[F[i]] = i;
      for (k = 0; k < segs.length; k++) {
        var la = loc[segs[k][0]], lb = loc[segs[k][1]];
        if (la >= 0) deg[la]++;
        if (lb >= 0) deg[lb]++;
        if (la >= 0 && lb >= 0) pairs.push(la, lb);
      }
      sm = st.Fsm = { deg: deg, pairs: Int32Array.from(pairs) };
    }
    var dg = sm.deg, pr = sm.pairs;
    function mul(u, out) {                         // out = (I + βL) u
      for (var j = 0; j < 2 * m; j++) out[j] = (1 + beta * dg[j >> 1]) * u[j];
      for (var t = 0; t < pr.length; t += 2) {
        var a = pr[t], b = pr[t + 1];
        out[2 * a] -= beta * u[2 * b]; out[2 * a + 1] -= beta * u[2 * b + 1];
        out[2 * b] -= beta * u[2 * a]; out[2 * b + 1] -= beta * u[2 * a + 1];
      }
    }
    var r = new Float64Array(2 * m), z = new Float64Array(2 * m), p = new Float64Array(2 * m), q = new Float64Array(2 * m), rz = 0, r0 = 0;
    for (i = 0; i < 2 * m; i++) { r[i] = v[i]; z[i] = r[i] / (1 + beta * dg[i >> 1]); p[i] = z[i]; rz += r[i] * z[i]; r0 += r[i] * r[i]; }
    if (!(r0 > 0)) return x;
    for (var it = 0; it < 2 * m; it++) {
      mul(p, q);
      var pq = 0;
      for (i = 0; i < 2 * m; i++) pq += p[i] * q[i];
      var al = rz / pq, rr = 0;
      for (i = 0; i < 2 * m; i++) { x[i] += al * p[i]; r[i] -= al * q[i]; rr += r[i] * r[i]; }
      if (rr < 1e-16 * r0) break;                  // (to the arithmetic's precision, relative to the push)
      var rz2 = 0;
      for (i = 0; i < 2 * m; i++) { z[i] = r[i] / (1 + beta * dg[i >> 1]); rz2 += r[i] * z[i]; }
      var bb = rz2 / rz; rz = rz2;
      for (i = 0; i < 2 * m; i++) p[i] = z[i] + bb * p[i];
    }
    return x;
  }
  function descend(st) {
    var P = st.P, n = P.length, i, k, q, beta = smoothing(st);
    if (!st.g) {
      /* (v269) The vectors of the descent hold the FREE points only (st.F), and the trial positions, gradients and
         caps are kept from step to step (st.Q; st.gA / gB, st.capA / capB, the one not in use takes the trial): a
         patch's step no longer costs what the whole picture holds. Measured on a 150-seed picture by patches before
         this: 38 % of the time went to clearing away each step's arrays. */
      var F0 = [];
      for (i = 0; i < n; i++) if (!st.fixed[i]) F0.push(i);
      st.F = Int32Array.from(F0); st.Fsm = null;
      if (!st.Q || st.Q.length !== n) {
        st.Q = P.map(function (p) { return p.slice(); });
        st.gA = P.map(function () { return [0, 0]; }); st.gB = P.map(function () { return [0, 0]; }); st.capA = new Float64Array(n); st.capB = new Float64Array(n);
      } else for (i = 0; i < n; i++) { st.Q[i][0] = P[i][0]; st.Q[i][1] = P[i][1]; }
      st.g = st.gA; st.cap = st.capA;
      st.E = evaluate(st, P, st.g, st.cap); st.S = []; st.Y = []; st.MY = [];
      if (st.E0 === undefined) st.E0 = st.E;
    }
    var g = st.g, F = st.F, m = F.length, gv = new Float64Array(2 * m);
    /* With the spots fixed (A, v53): a curve's points move only ACROSS their curve — the part of
       the gradient along it is dropped, as the band does (relax.js, v8). The quadrature charges
       crowding per point, so it rewards points for sliding out of crowded stretches: with the
       spots fixed that left 120–180 px legs on curves meant to have a point every D (Peter's
       before.json, 9/25), and the smooth curve through such sparse points crossed its neighbour.
       R keeps v52's descent, which Peter is happy with; whether it should have this too is open. */
    function across(vec, Q) {
      if (!st.fixSpots) return;
      for (var yq = 0; yq < m; yq++) {
        var y = F[yq], vi = st.vinfo[y];
        if (!vi) continue;
        var ln = st.lines[vi.u], a = Q[ln[vi.k - 1]], b = Q[ln[vi.k + 1]];
        var tx = b[0] - a[0], ty = b[1] - a[1], tl = Math.sqrt(tx * tx + ty * ty);
        if (!(tl > 0)) continue;
        var s = (vec[2 * yq] * tx + vec[2 * yq + 1] * ty) / (tl * tl);
        vec[2 * yq] -= s * tx; vec[2 * yq + 1] -= s * ty;
      }
    }
    for (q = 0; q < m; q++) { gv[2 * q] = g[F[q]][0]; gv[2 * q + 1] = g[F[q]][1]; }
    across(gv, P);
    function dot(u, v) { var s = 0; for (var j = 0; j < u.length; j++) s += u[j] * v[j]; return s; }
    for (var attempt = 0; attempt < 2; attempt++) {
      var d = Float64Array.from(gv), al = [];     // two-loop recursion: d = −H g
      for (k = st.S.length - 1; k >= 0; k--) {
        var rho = 1 / dot(st.Y[k], st.S[k]), a = rho * dot(st.S[k], d);
        al[k] = [a, rho];
        for (i = 0; i < d.length; i++) d[i] -= a * st.Y[k][i];
      }
      if (beta > 0) {                              // (v241) H0 = c (I + βL)⁻¹ — see SMOOTH_BETA
        d = smoothAlong(st, d);
        if (st.S.length) {
          var lst = st.S.length - 1, c0 = dot(st.S[lst], st.Y[lst]) / dot(st.Y[lst], st.MY[lst]);
          for (i = 0; i < d.length; i++) d[i] *= c0;
        }
      } else if (st.S.length) {
        var last = st.S.length - 1, gam = dot(st.S[last], st.Y[last]) / dot(st.Y[last], st.Y[last]);
        for (i = 0; i < d.length; i++) d[i] *= gam;
      }
      for (k = 0; k < st.S.length; k++) {
        var bb = al[k][1] * dot(st.Y[k], d);
        for (i = 0; i < d.length; i++) d[i] += st.S[k][i] * (al[k][0] - bb);
      }
      for (i = 0; i < d.length; i++) d[i] = -d[i];
      var slope = dot(gv, d);
      if (!(slope < 0)) { st.S = []; st.Y = []; st.MY = []; continue; }
      /* each vertex's move is clipped to a third of its cap (so nothing can cross); the first
         step without memory goes as far as the largest cap allows */
      var dmax = 0;
      for (q = 0; q < m; q++) dmax = Math.max(dmax, Math.sqrt(d[2 * q] * d[2 * q] + d[2 * q + 1] * d[2 * q + 1]));
      if (!(dmax > 0)) break;
      var alpha = st.S.length ? 1 : 2 * st.o.D / 3 / dmax, Q = st.Q, En = Infinity, gT = null, capT = null;
      for (var h = 0; h < 60; h++) {
        var gd = 0, far = 0, clipped = false;
        for (q = 0; q < m; q++) {
          i = F[q];
          var mx = alpha * d[2 * q], my = alpha * d[2 * q + 1], ml = Math.sqrt(mx * mx + my * my), lim = st.cap[i] / 3;
          if (ml > lim) { mx *= lim / ml; my *= lim / ml; clipped = true; }
          Q[i][0] = P[i][0] + mx; Q[i][1] = P[i][1] + my;
          gd += gv[2 * q] * mx + gv[2 * q + 1] * my;
          far = Math.max(far, Math.abs(mx) + Math.abs(my));
        }
        /* A step that moves no point by a 3·MEM-th of a pixel is no step: 3·MEM of them together would
           not move a point by the pixel the stop rule below asks for (v107). v51–v106 halved on, up
           to 60 times: near convergence 40–45 energy evaluations per step for moves of 1e-11 px —
           on Peter's game of 9/29 (63 spots) 2100 of R's 3600 evaluations, 17 of its 30 s. */
        /* (v260) …and that would gain less than a pixel's worth of energy (LENGTH) a step over the same 3·MEM steps: where
           curves are a fraction of a pixel apart the energy is so steep that only moves of thousandths of a pixel lower it,
           each still gaining hundreds. Peter's 10-seed game of 11/9, the final position: three curves between spots 6 and 32,
           a quarter of a pixel apart, the descent stopped after 2 steps with E at 209,000 and R was refused; now 591 steps,
           E 40,000, the curves 3.8 px apart, accepted. */
        if (far * 3 * MEM < 1 && -gd * 3 * MEM < LENGTH) { if (h === 0 && clipped && !st.S.length) st.clipStuck = true; En = Infinity; break; }   // (clipStuck, v229: see stepRedraw)
        /* (v231) the trial with its gradient: when it is taken (and its points are not spread again, as A
           does), that gradient is the next step's — before, it was evaluated a second time right after. Measured
           on Peter's 200-seed picture at move 221: 1.18 trials a step, the gradient evaluation as dear as a trial —
           R 446 s, of it 223 s gradients and 215 s trials. */
        gT = st.g === st.gA ? st.gB : st.gA; capT = st.cap === st.capA ? st.capB : st.capA;
        En = evaluate(st, Q, gT, capT);
        if (En <= st.E + 1e-4 * gd && En < st.E) break;
        alpha /= 2;
      }
      if (!(En < st.E)) { if (st.S.length) { st.S = []; st.Y = []; st.MY = []; continue; } break; }
      /* With the spots fixed the points of each curve are then spread evenly along its polyline
         again (v53). They move only across their curve (`across`), but "across" is across the
         chord between a point's neighbours, and where the polyline bends the points still drift
         apart or together — 14 → 89 px legs on a 40 px spacing were seen. The energy is that of
         the spread points. */
      if (st.fixSpots) even(st, P, Q);
      /* DONE when the last 3 · MEM steps (time for L-BFGS to learn the curvature afresh twice over)
         together moved no point by a whole pixel — the smallest change that can be seen — or
         gained less than a pixel's worth of energy a step: LENGTH a step, a curve one pixel shorter (v233; v54–v232
         asked for less than ONE a step, a pixel's worth when the length weighed 1, a tenth of one since v207's
         LENGTH = 10 — Peter 11/1: "That sounds rather conservative". His own rule — no point moving a pixel in ONE
         step — stopped R at step 1 on near-touching pictures, and in a 25-seed game 4 R's were refused; this one:
         R 10–40 % faster (14-02-36 7.6 → 7.1 s, with the seeds kept 13.8 → 10.6 s; move 221 235 → 187 s), the
         energy within 0.3 %, no refusal in that game). (v54; Peter, 9/26: "stopping at good looking
         configurations rather than going 10 times longer with little or no improvement is actually
         preferable". v51–v53 asked for a tenth of a pixel, or a gain down at the arithmetic's
         rounding, and ran thousands of steps for changes nobody sees: 7016 → 946 steps on the
         20-05-56 fixture for the same picture. A rule relative to the run's own gain — less than a
         hundredth of it — stopped 2–3 times sooner still, but a second press then went on to move
         spots 70–130 px: the drawing was not at rest.) A second press now moves spots a few px at most. */
      var mv = 0;
      for (q = 0; q < m; q++) { i = F[q]; mv = Math.max(mv, Math.abs(Q[i][0] - P[i][0]) + Math.abs(Q[i][1] - P[i][1])); }
      var hist = st.hist || (st.hist = []);
      hist.push([st.E - En, mv]);
      if (hist.length > 3 * MEM) hist.shift();
      var tot = 0, far = 0; hist.forEach(function (x) { tot += x[0]; far += x[1]; });
      if (hist.length === 3 * MEM && (far < 1 || tot < 3 * MEM * LENGTH)) {
        if (st.confirmed) return false;
        st.confirmed = true;                        // once more with L-BFGS's memory cleared: a fresh start (a second
        st.S = []; st.Y = []; st.MY = []; st.hist = []; return true;   //  press) must find nothing more either (v52)
      }
      var tiny = st.E - En < 1000 * 2.2e-16 * Math.abs(st.E);
      var g2 = gT, cap2 = capT;
      if (st.fixSpots) { g2 = Q.map(function () { return [0, 0]; }); cap2 = new Float64Array(n); En = evaluate(st, Q, g2, cap2); }   // (the points were spread again: their own gradient)
      var sv = new Float64Array(2 * m), yv = new Float64Array(2 * m), g2v = new Float64Array(2 * m);
      for (q = 0; q < m; q++) { g2v[2 * q] = g2[F[q]][0]; g2v[2 * q + 1] = g2[F[q]][1]; }
      across(g2v, Q);
      for (q = 0; q < m; q++) {
        i = F[q];
        sv[2 * q] = Q[i][0] - P[i][0]; sv[2 * q + 1] = Q[i][1] - P[i][1];
        yv[2 * q] = g2v[2 * q] - gv[2 * q]; yv[2 * q + 1] = g2v[2 * q + 1] - gv[2 * q + 1];
        P[i][0] = Q[i][0]; P[i][1] = Q[i][1];
      }
      if (tiny) { st.S = []; st.Y = []; st.MY = []; }   // a tiny gain along L-BFGS's direction: try the plain gradient next
      else if (dot(sv, yv) > 0) {
        st.S.push(sv); st.Y.push(yv); (st.MY = st.MY || []).push(beta > 0 ? smoothAlong(st, yv) : null);   // (MY: (I + βL)⁻¹ y, for c)
        if (st.S.length > MEM) { st.S.shift(); st.Y.shift(); st.MY.shift(); }
      }
      st.g = g2; st.cap = cap2; st.E = En;
      return true;
    }
    return false;                                   // no step lowers the energy: converged
  }

  /* Converged on this discretization: are the points still about D apart? A curve that grew
     or shrank gets a point every ≈ D again (as createRedraw spaces them) and the descent goes on;
     when no curve needs a different number of points, it is done — and a second press, which
     spaces them the same way, starts where this one ended. */
  function respace(st) {
    var need = false;
    st.paths.forEach(function (p, e) {
      var L = 0;
      for (var t = 1; t < p.length; t++) L += G.dist(st.P[p[t]], st.P[p[t - 1]]);
      var k = p.length - 2, x = L / st.o.D, least = leastPoints(st.game, e);   // keep k while it is one of the two counts nearest L / D
      if (k !== Math.max(least, Math.floor(x)) && k !== Math.max(least, Math.ceil(x))) need = true;
    });
    if (!need) return false;
    /* (v248) from the smooth curves only if THEY are the position: in a crowded picture (Peter's 300-seed game, 11/7)
       a spline through the points swung across a curve's start at a spot — the splines were another position,
       createRedraw could not make its start match it, halved every chord (v243) and, by chance, came back with the
       right position at twice the points; the next re-spacing halved the count again, and so on: 4,590 ↔ 9,600
       points every 100 s, each count new, so the counts below never repeated — R ran 20 minutes moving spots 15 px.
       Otherwise from the polylines, as where the splines' points would cross (below). Node, the position before
       that game's R after move 719: descent 661 s and 16 re-spacings → 27 s and one; clearance 0.05 → 1.03 px. */
    var sg = finishWith(st, false, true).game;
    var ns = createRedraw(Rm.positionKey(sg) === st.key0 ? sg : redrawCurrent(st), st.o, st.fixSpots);
    /* in a tight place the new points would cross: then take them ON the present polylines
       instead (v106) — the descent kept those clear of each other (PrEd), so points anywhere on
       them cannot cross. (Points from the smooth splines, as before, where they do not cross: the
       fixtures' pictures stay as they were — from the polylines they came out up to 2 px tighter.)
       On Peter's game of 9/29 (63 spots) a curve that had grown from 70 to 294 px with no point
       inside could not be re-spaced from its spline, and R was refused. */
    if (polylinesCross(ns)) ns = createRedraw(redrawCurrent(st), st.o, st.fixSpots);
    /* if even those cross, or the position changed: keep the present points. (Two curves crossing each other
       twice leave the rotation system at every spot as it was, so the position text alone did not
       see it — Peter's before.json, 9/25: A went on with two curves crossed and was refused at the
       end; v53) */
    if (Rm.positionKey(redrawCurrent(ns)) !== st.key0 || polylinesCross(ns)) return false;
    /* counts met before: they flip back and forth (a curve's length at a whole number of D) — stop
       here. (v51 stopped after 8 re-spacings, which a drawing that grows a lot can need; v52) */
    var counts = ns.paths.map(function (p) { return p.length; }).join(',');
    st.counts = st.counts || {};
    if (st.counts[counts]) return false;
    st.counts[counts] = true;
    ['P', 'regions', 'paths', 'segs', 'lines', 'units', 'fixed', 'tees', 'corners', 'comfort', 'vinfo', 'segLine', 'segK', 'spotAt'].forEach(function (k) { st[k] = ns[k]; });
    if (st.fixSpots) st.game.spots.forEach(function (s, i) { if (st.fixed[i]) { st.P[i][0] = s.x; st.P[i][1] = s.y; } });
    st.g = null; st.seen = null; st.hist = null; st.confirmed = false; st.respaced = (st.respaced || 0) + 1;
    return true;
  }

  /* (v280, Peter 11/15: R left tongues that a second R by hand pulled in at once) WHY: during R the points slide along
     their curves and bunch; in that state no box can step (on the 300-seed picture of 11/15 all 51 boxes of a further
     round took no step), and re-spacing (respace) re-takes the points only when a curve's COUNT must change. What a
     second R brings is its start: every curve's points taken evenly along it again — the same as taking them evenly
     along the polylines as they are (measured: the same start to the last bit, E 1,589,348 → 1,597,833, and then down
     to 1,562,095 — the first R's rounds, continued five more times, had gained 5). So when the rounds have gone quiet,
     the points are spread evenly and the rounds go on; again as long as the cycle before gained at least a pixel's
     worth of energy (LENGTH) for every move's curve in the picture — on average each curve a pixel shorter. On that
     picture the cycles went on gaining for 20 minutes (30,000, then 6,000, 5,000, … 2,000 a cycle); a pixel a curve
     stops after the second. A cycle that ends no lower than the one before is undone: the picture is the best
     cycle's end. */
  var EVEN_KEYS = ['P', 'regions', 'paths', 'segs', 'lines', 'units', 'fixed', 'tees', 'corners', 'comfort', 'vinfo', 'segLine', 'segK', 'spotAt'];
  function endOfRounds(st) {
    var E = evaluate(st, st.P, null, null);
    if (st.evenE !== undefined && !(E < st.evenE)) {   // no lower than the cycle before: back to where that one ended
      var sv = st.evenSave;
      EVEN_KEYS.forEach(function (k) { st[k] = sv[k]; });
      st.g = null; st.seen = null; st.hist = null; st.confirmed = false; st.Fsm = null; st.respaced = (st.respaced || 0) + 1;
      st.evenSave = null; st.prDone = true;
      return;
    }
    if (st.evenE !== undefined && st.evenE - E < LENGTH * st.units.length) { st.evenSave = null; st.prDone = true; return; }   // (lower, but by less than a pixel a curve: kept, and done)
    st.evenE = E;
    var ns = createRedraw(redrawCurrent(st), st.o, st.fixSpots, true);
    if (Rm.positionKey(redrawCurrent(ns)) !== st.key0 || polylinesCross(ns)) { st.evenSave = null; st.prDone = true; return; }
    var save = {};
    EVEN_KEYS.forEach(function (k) { save[k] = st[k]; st[k] = ns[k]; });
    st.evenSave = save; st.evenCycles = (st.evenCycles || 0) + 1; st.prQuiet = 0;
    st.g = null; st.seen = null; st.hist = null; st.confirmed = false; st.Fsm = null; st.respaced = (st.respaced || 0) + 1;
  }
  /* Do any two segments of the polylines cross (segments with a common end excepted)? Found
     through a grid of cells the size of the horizon (any size would do: it only finds the candidates). */
  function polylinesCross(st) {
    var P = st.P, segs = st.segs, cells = new Map(), CELL = 2 * st.o.D;
    for (var k = 0; k < segs.length; k++) {
      var a = segs[k][0], b = segs[k][1], hit = false;
      var x0 = Math.floor(Math.min(P[a][0], P[b][0]) / CELL), x1 = Math.floor(Math.max(P[a][0], P[b][0]) / CELL);
      var y0 = Math.floor(Math.min(P[a][1], P[b][1]) / CELL), y1 = Math.floor(Math.max(P[a][1], P[b][1]) / CELL);
      for (var cx = x0; cx <= x1 && !hit; cx++) for (var cy = y0; cy <= y1 && !hit; cy++) {
        var ck = cx * 65536 + cy, lst = cells.get(ck);
        if (!lst) { cells.set(ck, [k]); continue; }
        for (var i = 0; i < lst.length && !hit; i++) {
          var c = segs[lst[i]][0], d = segs[lst[i]][1];
          if (a === c || a === d || b === c || b === d) continue;
          if (G.segCross(P[a], P[b], P[c], P[d])) hit = true;
        }
        lst.push(k);
      }
      if (hit) return true;
    }
    return false;
  }
  /* (v229, Peter's 200-seed game of 11/1) NEAR-TOUCHING POINTS PUSHED APART before R's descent: where a thin move
     left a curve 0.0007 px from a spot's centre, that point's push dwarfed every other (1e15 against a median of
     12), the descent's first step was scaled to it and clipped to a third of its gap, nothing moved, and R ended
     at step 0. So first every free point whose cap (its distance to anything it could hit) is too small for the
     descent's own smallest step — a third of it below 1/(3·MEM) px, the "no step" rule — is moved a third of
     its cap away from what pushes it (all at once: each by at most a third of its cap, so nothing crosses), round
     after round while the energy falls. */
  function separate(st) {
    var P = st.P, n = P.length, free = st.fixed, rounds = 0;
    for (;;) {
      var g = P.map(function () { return [0, 0]; }), cap = new Float64Array(n), E = evaluate(st, P, g, cap), mv = [], i;
      if (!isFinite(E)) break;
      for (i = 0; i < n; i++) if (!free[i] && cap[i] * MEM < 1 && (g[i][0] || g[i][1])) mv.push(i);
      if (!mv.length) break;
      var Q = P.map(function (p) { return p.slice(); });
      mv.forEach(function (i) { var l = Math.sqrt(g[i][0] * g[i][0] + g[i][1] * g[i][1]); Q[i][0] -= g[i][0] / l * cap[i] / 3; Q[i][1] -= g[i][1] / l * cap[i] / 3; });
      if (!(evaluate(st, Q, null) < E)) break;
      mv.forEach(function (i) { P[i][0] = Q[i][0]; P[i][1] = Q[i][1]; });
      rounds++;
    }
    st.g = null;                                    // (the descent starts from the moved points)
    st.separated = rounds;
    return rounds;
  }
  /* ---------------- R BY PATCHES (v269) ----------------
     One step scale, one memory and one stop rule for the whole picture: the stiffest place anywhere set the step for
     every point, and the more places, the stiffer the stiffest (measured 11/12: the scale 1.4 at 1,700 points, 0.06 at
     5,900, 0.0015 at 7,700, where R stopped after 3 steps with 936 points still pulled and two tongues of 790 and
     760 px left). But a point feels only what is within the energy's reach H, so the picture is many nearly
     independent problems. A PATCH is a box of the picture: its points move, everything else stands still, and the
     descent in it is the same descent with its own scale, memory and stop rule.
     - The grid: boxes at least 2 H wide and high (narrower, a box has no inside of its own), as many as the
       picture's bounding box holds; a picture smaller than 4 H either way is one box, and R runs as it always did.
     - A point is FREE in a box when it and the points next to it along its curves are inside. So every segment that
       moves lies in its box, and with the cap below (a point never leaves its box) the moving segments of two boxes
       cannot meet — whatever the other boxes do. Points at a box's sides wait for a later round: the grid is
       shifted by half a box, across, down and both, round after round, and every point with legs shorter than a
       quarter box is free in one of the four.
     - evaluate() with st.patch looks only at what the free points can change (the lists made here), so a step costs
       what the patch holds, not the picture. What it leaves out is CONSTANT while the patch's points move in their
       box, so differences of E — all the descent uses — are those of the whole energy (patch-test.js checks them
       against the whole evaluate). It rests on: the comfort distance below a third of H (2 c / (1 − RAMP·…) < H:
       a curve's own parts crowd it only where the arc between is short), which holds by a wide margin (c = 2 d0).
     - A round visits every box once; each runs to its own stop. Then the curves are re-spaced, and the next round
       shifts. After four rounds running in which no point moved a pixel the patches are done, and the descent of
       the whole picture has the last word (it finds nothing left to do, or little). */
  function patchGrid(st) {
    var P = st.P, H = HORIZON * 2 * st.o.D, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (var i = 0; i < P.length; i++) { if (P[i][0] < x0) x0 = P[i][0]; if (P[i][0] > x1) x1 = P[i][0]; if (P[i][1] < y0) y0 = P[i][1]; if (P[i][1] > y1) y1 = P[i][1]; }
    var nx = Math.max(1, Math.floor((x1 - x0) / (2 * H))), ny = Math.max(1, Math.floor((y1 - y0) / (2 * H)));
    return { x0: x0, y0: y0, x1: x1, y1: y1, nx: nx, ny: ny, sx: (x1 - x0) / nx, sy: (y1 - y0) / ny };
  }
  /* THE BOXES OF A ROUND IN FOUR PASSES (v269, for the workers). A box's descent starts from the picture as it was
     when its PASS began, and what it moved is put into the picture only when the pass is over; the boxes of a pass
     are those of one colour of a checkerboard in twos (column and row both even, …), so no two of them are
     neighbours — a whole box, 2 H or more, lies between. Then it does not matter who descends a box or when: the
     worker in charge or a helper, one after the other or all at once, the picture after the pass is the same to the
     last bit. Not neighbours for the ENERGY's sake: what two such boxes move is further apart than the energy
     reaches, so each lowering its own lowers the whole (two neighbours at once could raise it). Nothing can cross
     in any case — a box's points stay inside it. */
  function startRound(st, round, quiet) {
    var gr = patchGrid(st);
    if (gr.nx * gr.ny < 2) return null;
    var ox = round % 4 === 1 || round % 4 === 2 ? 0.5 : 0, oy = round % 4 === 1 || round % 4 === 3 ? 0.5 : 0, boxes = [], passes = [[], [], [], []];
    for (var i = 0; i < gr.nx + (ox ? 1 : 0); i++) for (var j = 0; j < gr.ny + (oy ? 1 : 0); j++) {
      var a = i - ox, b = j - oy;
      passes[i % 2 * 2 + j % 2].push(boxes.length);
      boxes.push([a <= 0 ? -Infinity : gr.x0 + a * gr.sx, b <= 0 ? -Infinity : gr.y0 + b * gr.sy,
                  a + 1 >= gr.nx ? Infinity : gr.x0 + (a + 1) * gr.sx, b + 1 >= gr.ny ? Infinity : gr.y0 + (b + 1) * gr.sy]);
    }
    return { round: round, quiet: quiet, boxes: boxes, passes: passes.filter(function (p) { return p.length; }), pass: 0, res: [], out: [], cur: -1, steps: 0,
             grid: gr, fixed0: Uint8Array.from(st.fixed), P0: st.P.map(function (p) { return p.slice(); }), E0: evaluate(st, st.P, null, null), it0: st.it };
  }
  /* The lists for one box (see above); false when no point is free in it. */
  function setPatch(st, bx, fixed0) {
    var P = st.P, n = P.length, H = HORIZON * 2 * st.o.D, segs = st.segs, i, k, q;
    var inb = new Uint8Array(n), free = new Uint8Array(n), any = false;
    for (i = 0; i < n; i++) inb[i] = P[i][0] > bx[0] && P[i][0] < bx[2] && P[i][1] > bx[1] && P[i][1] < bx[3] ? 1 : 0;
    for (i = 0; i < n; i++) free[i] = inb[i] && !fixed0[i] ? 1 : 0;
    for (k = 0; k < segs.length; k++) if (!inb[segs[k][0]] || !inb[segs[k][1]]) { free[segs[k][0]] = 0; free[segs[k][1]] = 0; }
    for (i = 0; i < n; i++) if (free[i]) { any = true; break; }
    if (!any) return false;
    var pt = { box: bx, active: [], segs: [], spots: [], paths: [], regions: [], A0: [], redges: [], rtri: [], bends: [], tees: [], corners: [] };
    /* ACTIVE: the points whose own terms can change — the free ones, and those near enough to the box to feel what
       moves in it: within the reach of φ (HORIZON · comfort, + a radius for a spot), or within the arc over which a
       curve's own parts still count (that reach / (RAMP · SELF_RATIO)). The segments: all in the 3 × 3 cells of an
       active point, as the whole evaluate would look them up (a free point's cap needs them all). The spots: within
       H of the box (a cap never looks further). */
    var maxRad = 0, cells = {};
    for (i = 0; i < st.nS; i++) if (st.rad[i] > maxRad) maxRad = st.rad[i];
    var reach = HORIZON * st.comfort, ha = Math.max(reach / (RAMP * SELF_RATIO), reach + maxRad);
    function off(p) { var dx = p[0] < bx[0] ? bx[0] - p[0] : p[0] > bx[2] ? p[0] - bx[2] : 0, dy = p[1] < bx[1] ? bx[1] - p[1] : p[1] > bx[3] ? p[1] - bx[3] : 0; return Math.sqrt(dx * dx + dy * dy); }
    for (i = 0; i < n; i++) if (free[i] || off(P[i]) < ha) {
      pt.active.push(i);
      var X = Math.floor(P[i][0] / H), Y = Math.floor(P[i][1] / H);
      for (var dx = -1; dx <= 1; dx++) for (var dy = -1; dy <= 1; dy++) cells[(X + dx) * 65536 + Y + dy] = true;
    }
    for (k = 0; k < segs.length; k++) {
      var a = P[segs[k][0]], b = P[segs[k][1]], hit = false;
      for (var sx = Math.floor(Math.min(a[0], b[0]) / H); !hit && sx <= Math.floor(Math.max(a[0], b[0]) / H); sx++)
        for (var sy = Math.floor(Math.min(a[1], b[1]) / H); !hit && sy <= Math.floor(Math.max(a[1], b[1]) / H); sy++) hit = cells[sx * 65536 + sy] === true;
      if (hit) pt.segs.push(k);
    }
    for (i = 0; i < st.nS; i++) if (off(P[i]) < H + maxRad) pt.spots.push(i);
    st.paths.forEach(function (p) { for (var t = 0; t < p.length; t++) if (free[p[t]]) { pt.paths.push(p); return; } });
    st.regions.forEach(function (rg, ri) {
      if (!rg.lives) return;
      var le = [], tr = [], A = rg.outside ? (st.box[2] - st.box[0]) * (st.box[3] - st.box[1]) : 0;
      rg.cycles.forEach(function (c) {
        A += Eng.signedArea(c.map(function (v) { return P[v]; }));
        for (var q2 = 0, m = c.length; q2 < m; q2++) {
          var pv = c[(q2 + m - 1) % m], cu = c[q2], nx = c[(q2 + 1) % m];
          if (free[pv] || free[cu]) { le.push(pv, cu); A -= (P[pv][0] * P[cu][1] - P[cu][0] * P[pv][1]) / 2; }
          if (free[cu]) tr.push(pv, cu, nx);
        }
      });
      if (!le.length) return;
      pt.regions.push(ri); pt.A0.push(A); pt.redges.push(le); pt.rtri.push(tr);
    });
    st.lines.forEach(function (ln, li) { for (q = 1; q + 1 < ln.length; q++) if (free[ln[q - 1]] || free[ln[q]] || free[ln[q + 1]]) pt.bends.push(li, q); });
    pt.tees = st.tees.filter(function (T) { return free[T[0]] || free[T[1]] || free[T[2]] || free[T[3]]; });
    pt.corners = st.corners.filter(function (C) { return free[C.s] || C.nb.some(function (v) { return free[v]; }); });
    var fl = [];
    for (i = 0; i < n; i++) { st.fixed[i] = free[i] ? 0 : 1; if (free[i]) fl.push(i); }
    pt.free = Int32Array.from(fl);
    st.patch = pt;
    return true;
  }
  function clearPatch(st, fixed0) { st.patch = null; st.clipStuck = false; for (var i = 0; i < fixed0.length; i++) st.fixed[i] = fixed0[i]; st.g = null; st.S = []; st.Y = []; st.MY = []; st.hist = null; st.confirmed = false; }
  /* One box's descent: boxBegin (false when no point is free in it), descend() until it returns false, boxEnd — which
     gives what the box moved ({ free: the points, xy: where they are now, steps }) and puts the points back where
     the pass found them. */
  function boxBegin(st, bx, fixed0) {
    if (!setPatch(st, bx, fixed0)) return false;
    var F = st.patch.free, xy = new Float64Array(2 * F.length);
    for (var q = 0; q < F.length; q++) { xy[2 * q] = st.P[F[q]][0]; xy[2 * q + 1] = st.P[F[q]][1]; }
    st.patch.xy0 = xy;
    st.g = null; st.S = []; st.Y = []; st.MY = []; st.hist = null; st.confirmed = false;
    return true;
  }
  function boxEnd(st, fixed0, steps) {
    var F = st.patch.free, xy0 = st.patch.xy0, xy = new Float64Array(2 * F.length), P = st.P;
    for (var q = 0; q < F.length; q++) { var p = P[F[q]]; xy[2 * q] = p[0]; xy[2 * q + 1] = p[1]; p[0] = xy0[2 * q]; p[1] = xy0[2 * q + 1]; }
    clearPatch(st, fixed0);
    return { free: F, xy: xy, steps: steps };
  }
  var NOBOX = { free: new Int32Array(0), xy: new Float64Array(0), steps: 0 };
  /* One step of the box in hand (true), or the bookkeeping between two boxes, two passes or two rounds (false).
     The box taken next is one nobody has yet (pr.out: handed to a helper by the worker in charge); when every box
     left is with a helper, one of those — whichever is done first counts, and both come to the same. So a helper
     that never answers costs its box's time, not the picture, and with no helpers at all the boxes are simply done
     one after the other. */
  function patchStep(st) {
    var pr = st.pr, i, q;
    if (!pr) {
      pr = st.pr = startRound(st, st.prRound || 0, st.prQuiet || 0);
      if (!pr) { st.prDone = true; return false; }
    }
    var list = pr.passes[pr.pass];
    if (pr.cur >= 0 && pr.res[pr.cur]) { boxEnd(st, pr.fixed0, 0); st.it -= pr.steps; pr.cur = -1; }   // a helper was first with the box in hand
    if (pr.cur < 0) {
      var next = -1;
      for (i = 0; i < list.length && next < 0; i++) if (!pr.res[list[i]] && !pr.out[list[i]]) next = list[i];
      for (i = 0; i < list.length && next < 0; i++) if (!pr.res[list[i]]) next = list[i];
      if (next < 0) {                               // the pass is over: what its boxes moved goes into the picture
        list.forEach(function (k) {
          var r = pr.res[k];
          for (q = 0; q < r.free.length; q++) { st.P[r.free[q]][0] = r.xy[2 * q]; st.P[r.free[q]][1] = r.xy[2 * q + 1]; }
          if (!r.own) st.it += r.steps;             // (the steps made here were counted as they were made)
        });
        pr.pass++; pr.res = []; pr.out = []; pr.flat = null;
        if (pr.pass < pr.passes.length) return false;
        clearPatch(st, pr.fixed0);                  // the round is over
        var far = 0;
        for (i = 0; i < st.P.length; i++) far = Math.max(far, Math.abs(st.P[i][0] - pr.P0[i][0]) + Math.abs(st.P[i][1] - pr.P0[i][1]));
        /* a QUIET round, by the descent's own measure: no point moved a pixel, or the whole energy fell by less than
           a pixel's worth (LENGTH) a step */
        var gain = pr.E0 - evaluate(st, st.P, null, null);
        st.prRound = pr.round + 1; st.prQuiet = far < 1 || gain < LENGTH * (st.it - pr.it0) ? pr.quiet + 1 : 0; st.pr = null;
        /* (v322, 12/7) re-spaced or not, a quiet round counts: a re-spacing used to start the count of quiet rounds afresh, and
           with the stretches term curves sit at the edge of their point count often enough that one curve or another tipped
           over every few rounds — R on the 200-seed game's picture after move 464: 21 rounds, 118 s (one thread) for nothing to
           be seen, the points 2,903 → 2,904 → 2,901 → 2,902 …; now 8 rounds, 52 s. On Peter's move-337 picture R now ends by
           itself after 84 rounds (6 min, one thread) at 49,552 px of curve, where it crept on for half an hour before. The price (Peter chose it, 12/7): R may stop with a
           few pixels left — on the 14-02-36 fixture a second R moves a spot 10.9 px (0.3 with the old rule); a middle way, a
           fresh count only when a curve gets a point count new in this R, brought the long tail back (21 rounds again) */
        respace(st);
        if (st.prQuiet >= 4) endOfRounds(st);
        return false;
      }
      if (!boxBegin(st, pr.boxes[next], pr.fixed0)) { pr.res[next] = NOBOX; return false; }
      pr.cur = next; pr.steps = 0;
    }
    if (descend(st)) { pr.steps++; return true; }
    var r = boxEnd(st, pr.fixed0, pr.steps);
    r.own = true; pr.res[pr.cur] = r; pr.cur = -1;
    return false;
  }
  /* FOR THE WORKERS (sprouts-draw-worker.js). The worker in charge runs stepRedraw as ever; between its slices it
     asks patchPass for the pass in hand, marks the boxes it hands to helpers in .out, and gives their answers to
     patchTake. A helper holds helperState's copy of the state (again after every re-spacing: st.respaced), and for a
     box takes the pass's picture (helperBox: flat, x and y of every point), then descends as above. */
  function patchPass(st) {
    var pr = st.pr;
    return pr && byPatches(st) ? { round: pr.round, pass: pr.pass, list: pr.passes[pr.pass], boxes: pr.boxes, res: pr.res, out: pr.out, cur: pr.cur, fixed0: pr.fixed0 } : null;
  }
  function patchTake(st, round, pass, k, r) {
    var pr = st.pr;
    if (pr && pr.round === round && pr.pass === pass && !pr.res[k]) pr.res[k] = r;
  }
  var NOT_SENT = { game: 1, key0: 1, pr: 1, patch: 1, Q: 1, gA: 1, gB: 1, capA: 1, capB: 1, g: 1, cap: 1, S: 1, Y: 1, MY: 1, hist: 1, seen: 1, counts: 1, best: 1, F: 1, Fsm: 1, evenSave: 1 };
  function helperState(st) {                        // (of the game the energy asks only whether a spot has curves: the rest, megabytes in a large game, stays here)
    var h = { game: { spots: st.game.spots.map(function (s) { return { deg: s.deg }; }) } };
    for (var k in st) if (!NOT_SENT[k]) h[k] = st[k];
    return h;
  }
  function flatPoints(st) {                         // the picture as the pass in hand found it (the box in hand here put back), made once a pass
    var pr = st.pr, n = st.P.length, f = pr.flat, pt = st.patch;
    if (f) return f;
    f = pr.flat = new Float64Array(2 * n);
    for (var i = 0; i < n; i++) { f[2 * i] = st.P[i][0]; f[2 * i + 1] = st.P[i][1]; }
    for (var q = 0; pt && pt.xy0 && q < pt.free.length; q++) { f[2 * pt.free[q]] = pt.xy0[2 * q]; f[2 * pt.free[q] + 1] = pt.xy0[2 * q + 1]; }
    return f;
  }
  function helperBox(hst, bx, fixed0, flat) {
    for (var i = 0; i < hst.P.length; i++) { hst.P[i][0] = flat[2 * i]; hst.P[i][1] = flat[2 * i + 1]; }
    for (i = 0; i < fixed0.length; i++) hst.fixed[i] = fixed0[i];
    return boxBegin(hst, bx, fixed0);
  }
  function byPatches(st) { return !st.fixSpots && st.o.patches !== false && !st.prDone; }
  function stepRedraw(st, count) {
    if (st.separated === undefined) separate(st);
    while (count-- > 0 && !st.done) {
      if (byPatches(st)) { if (patchStep(st)) st.it++; continue; }
      if (descend(st)) st.it++;
      /* (v229, Peter: "give up at once when R cannot move") the first step moved nothing because one point,
         clipped to its tiny gap, ruled it (clipStuck): nothing to re-space or finish — the picture is as it was,
         and finishRedraw says so at once instead of making its curves for minutes */
      else if (st.it === 0 && st.clipStuck) { st.stuck = true; st.done = true; }
      else if (!respace(st)) st.done = true;
    }
    return st.done;
  }
  /* The drawing as it is now, curves as their polylines (for the animation). */
  function redrawCurrent(st) {
    var g = JSON.parse(JSON.stringify(st.game)), P = st.P, pr = st.pr;
    if (pr && pr.res.some(function (r) { return r && r.free.length; })) {   // (v269) with what the boxes done in this pass have moved, though it is not in st.P yet
      P = P.map(function (p) { return p.slice(); });
      pr.res.forEach(function (r) { for (var q = 0; r && q < r.free.length; q++) { P[r.free[q]][0] = r.xy[2 * q]; P[r.free[q]][1] = r.xy[2 * q + 1]; } });
    }
    g.spots.forEach(function (s, i) { s.x = P[i][0]; s.y = P[i][1]; });
    g.edges.forEach(function (e, k) { e.pieces = E.polylinePieces(st.paths[k].map(function (v) { return P[v]; })); });
    return g;
  }

  function unit(v) { var l = Math.sqrt(v[0] * v[0] + v[1] * v[1]) || 1; return [v[0] / l, v[1] / l]; }
  /* A curve with no corners (Peter, 9/24: "we should not have sharp corners in a curve"): the
     clamped C² spline THROUGH the converged polyline (chord-length knots), leaving and arriving
     along its end legs (or dirA / dirB). The bending energy has already smoothed the polyline, so
     the spline turns gently between its points; and since it passes through them, a second press
     starts from the polyline the first one ended with (v51; v46–v50 took the polyline as the
     CONTROL POLYGON, which rounds its corners inwards — every press started somewhere else). */
  function smoothCurve(Q, dirA, dirB, dense) {
    if (dense) {                                    // also through the middle of every leg (true), or through points
      var R = [Q[0]];                               //  splitting every leg into parts no longer than `dense`: it hugs the polyline
      for (var j = 1; j < Q.length; j++) {
        var parts = dense === true ? 2 : Math.ceil(G.dist(Q[j - 1], Q[j]) / dense);
        for (var f = 1; f < parts; f++) R.push([Q[j - 1][0] + f / parts * (Q[j][0] - Q[j - 1][0]), Q[j - 1][1] + f / parts * (Q[j][1] - Q[j - 1][1])]);
        R.push(Q[j]);
      }
      Q = R;
    }
    var n = Q.length;
    return G.interpolate(Q, dirA || unit([Q[1][0] - Q[0][0], Q[1][1] - Q[0][1]]),
                         dirB || unit([Q[n - 1][0] - Q[n - 2][0], Q[n - 1][1] - Q[n - 2][1]]));
  }
  /* The splines: each unit's smooth curve. A move's spot z with only the
     move's two curves rides on it: it goes where the curve passes nearest it,
     cut there, so the two curves join C² and z can still slide. A spot z with
     a third curve stays where it is, and the two halves are drawn separately
     through it with ONE tangent there — halfway between the legs arriving and leaving
     — so the move's curve has no corner at z (C¹). Then the checks.
     Returns { game, error, moved (largest spot move, px), clearance (least certified, px) }. */
  /* FILL THE AREA (v220, o.fill — R with its spots free; Peter 11/1: "there is an option to have R fill the entire
     drawing space. It does not seem to work … R rendered the position small regardless of the setting"). The
     energy has nothing that makes a picture large: once no region has a move, nothing pushes outward and the
     length term (v207) pulls the picture together, so the box (keepShape, or the whole area) was a limit that
     was never reached. So before the splines are made the polylines are scaled up to the area, less the margin
     the sides ask for (comfort + a spot's radius), by one factor per direction (v221, Peter: off — the picture as
     R leaves it — and on, the default, are the two choices; v220 also enlarged evenly when off). Never down (a factor below 1 leaves that direction as it is). Scaling up by factors >= 1 moves
     no point across anything and shortens no distance, so the position and every clearance are kept; the spots
     keep their size. True when it enlarged the picture. (v222, Peter: the enlarged curves were kinky — the
     descent's small kinks magnified; the page then smooths them by a second descent with the seeds kept,
     ui.js smoothAfterFill, and calls this first.) */
  function fillArea(st) {
    var o = st.o, P = st.P, W = st.game.W0, H = st.game.H0, mg = st.comfort + (o.spotR || 0);
    if (!o.fill || !P.length) return false;
    /* (v229, Peter agreed 11/1) ROOM FOR THE OUTSIDE: while the outside region still has a move, the margin also
       leaves it the area R's room-by-lives gives a region — π (D/2)² for each of its lives — as a band round the
       picture (W·H − (W − 2e)(H − 2e) = that area). Filled to the very edge, the outside was a thin strip along the
       window's sides and thin moves there ran along the edge (spot 381 at 3.4 px from it, in Peter's 200-seed game
       of 11/1). A finished game, whose outside has no move, still fills the window. */
    var out = st.regions.filter(function (rg) { return rg.outside; })[0];
    if (out && out.lives > 0) {
      var Aw = Math.PI * o.D * o.D / 4 * out.lives, Wi = W - 2 * mg, Hi = H - 2 * mg, disc = (Wi + Hi) * (Wi + Hi) - 4 * Aw;
      mg += disc > 0 ? ((Wi + Hi) - Math.sqrt(disc)) / 4 : Math.min(Wi, Hi) / 4;   // (more than the window holds: a quarter of it)
    }
    var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    P.forEach(function (q) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; });
    var sx = x1 > x0 ? (W - 2 * mg) / (x1 - x0) : 1, sy = y1 > y0 ? (H - 2 * mg) / (y1 - y0) : 1;
    sx = Math.max(1, sx); sy = Math.max(1, sy);
    if (sx === 1 && sy === 1) return false;
    /* each direction scaled about the picture's center, which then moves only as far as the margins need */
    var cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hw = sx * (x1 - x0) / 2, hh = sy * (y1 - y0) / 2;
    var nx = Math.min(Math.max(cx, mg + hw), W - mg - hw), ny = Math.min(Math.max(cy, mg + hh), H - mg - hh);
    if (2 * hw > W - 2 * mg) nx = W / 2;
    if (2 * hh > H - 2 * mg) ny = H / 2;
    P.forEach(function (q) { q[0] = nx + sx * (q[0] - cx); q[1] = ny + sy * (q[1] - cy); });
    return true;
  }
  /* (v269) "TOO CLOSE" BY COMPARISON. A drawing was refused when any curve had no clearance left — one curve of
     2,163 threw the whole of R away, though moves drawn thin leave such curves all the time and R had not made that
     one any worse (Peter's 500-seed game of 11/11–12: 116 R's refused, 18 of 21 hours). Now a curve without clearance
     counts against the new drawing only if it has LESS than it had before; the least clearance is reported as ever.
     worse(): those curves (their edges), measured against the drawing R started from.
     (v287, Peter 11/17) …and less than the TIGHTEST curve of that drawing had: compared curve by curve, one loop that
     ended 1.4 px tighter (−6.7 px against −5.3) threw away an R that had cleared 176 other curves, the worst of them
     78 px short (the series' 500-seed game of 11/17, move 1104 — the game stopped). An R whose every curve has at
     least the clearance the tightest one had before makes the picture no worse anywhere than it already was; one
     that leaves a curve tighter than that still is refused (a picture that had room everywhere: any curve without). */
  var beforeOf = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function certsOf(g, o) { var obs = Rm.allObstacles(g, o), c = {}; Rm.unitsOf(g).forEach(function (u) { c[u.edges.join(',')] = Rm.certOf(g, u, o, obs); }); return c; }
  function worse(st, g) {
    var was = beforeOf && beforeOf.get(st.game);
    if (!was) { was = certsOf(st.game, st.o); if (beforeOf) beforeOf.set(st.game, was); }
    var least = Infinity;
    Object.keys(was).forEach(function (k) { if (was[k] < least) least = was[k]; });
    var now = certsOf(g, st.o), out = [];
    Object.keys(now).forEach(function (k) { if (!(now[k] > 0) && now[k] < was[k] && now[k] < least) out.push(k.split(',').map(Number)); });
    return out;
  }
  /* (v269) REPAIR. When the last fallback still leaves curves worse than they were, each of them gets a descent of
     its own — a patch (see R BY PATCHES) holding the curve and what is within the energy's reach H of it — and the
     drawing is finished again; for as long as that leaves fewer of them. A place that fails costs its own
     neighbourhood, not the picture. */
  function repair(st, failing) {
    var H = HORIZON * 2 * st.o.D, fixed0 = Uint8Array.from(st.fixed), steps = 0;
    failing.forEach(function (edges) {
      var bx = [Infinity, Infinity, -Infinity, -Infinity];
      edges.forEach(function (ei) { st.paths[ei].forEach(function (v) { var p = st.P[v]; bx[0] = Math.min(bx[0], p[0] - H); bx[1] = Math.min(bx[1], p[1] - H); bx[2] = Math.max(bx[2], p[0] + H); bx[3] = Math.max(bx[3], p[1] + H); }); });
      if (!setPatch(st, bx, fixed0)) return;
      st.g = null; st.S = []; st.Y = []; st.MY = []; st.hist = null; st.confirmed = false;
      while (descend(st)) steps++;
      clearPatch(st, fixed0);
    });
    return steps;
  }
  /* (v317) R's result with no curves that cross or touch. Two curves can touch, or cross and cross back, without the
     position (and its key) changing: the descent moves a point at most a third of the way to anything it could hit, so
     points of two curves can close in on each other step by step without ever crossing, and the smooth curves fitted
     through such points then cross on a scale of 1e-7 px. The series' 500-seed game of 12/5 (v315) stopped at move
     1163 so: 1579–148 and 1579–1643 met 2e-7 px apart, and 1559 → 1563 could not be drawn even thin, since a picture
     whose curves cross cannot be triangulated (thin.js). v316 refused such an R altogether, and in the 500-seed game
     of 12/6 that threw away eight R runs, the last at the end of the game. Now the curves that cross (thin.js
     crossingCurves) are drawn as the descent's polylines, which it kept apart — their whole units, straight pieces
     through their points, as the "drawn straight" fallback does — and again for any curve that then crosses one of
     them. R is refused only if curves still cross and the picture it started from had none. */
  function finishRedraw(st) {
    var r = finishRedraw0(st);
    if (r.error || !r.game) return r;
    var cr = Th.crossingCurves(r.game);
    if (!cr.length) return r;
    var unitOf = [], done = {}, n = 0;
    st.units.forEach(function (u, ui) { u.edges.forEach(function (ei) { unitOf[ei] = ui; }); });
    var g = r.game;
    while (cr.length && cr[0] >= 0) {
      var more = false;
      cr.forEach(function (ei) {
        var ui = unitOf[ei];
        if (ui === undefined || done[ui]) return;
        done[ui] = true; more = true; n++;
        var u = st.units[ui];
        u.edges.forEach(function (e) {
          var pc = E.polylinePieces(st.paths[e].map(function (v) { return st.P[v]; }));
          g.edges[e].pieces = pc; g.edges[e].h = pc.map(function (b) { return G.dist(b[0], b[3]); });
        });
        if (u.z >= 0) { g.spots[u.z].x = st.P[u.z][0]; g.spots[u.z].y = st.P[u.z][1]; }   // (the polylines pass through it)
      });
      if (!more) break;
      cr = Th.crossingCurves(g);
    }
    if (cr.length || Rm.positionKey(g) !== st.key0) {
      if (cleanStart(st)) return { game: g, error: 'two curves would cross or touch', moved: r.moved, clearance: leastClearance(g, st.o) };
      return r;                                     // (the picture R started from had such curves too: R not thrown away for them)
    }
    r.clearance = leastClearance(g, st.o); r.untangled = n;
    return r;
  }
  function finishRedraw0(st) {
    if (st.stuck) return { game: st.game, error: 'it could not move the drawing at all (a curve passes too close to a spot or to another curve)', moved: 0, clearance: leastClearance(st.game, st.o) };   // (v229)
    fillArea(st);
    var rf = finishSized(st);
    if (!rf.error || !rf.failing || st.fixSpots) return rf;
    for (var left = rf.failing.length, repaired = 0; ;) {
      repaired += repair(st, rf.failing);
      var rn = finishSized(st);
      if (!rn.error) { rn.repaired = repaired; return rn; }
      if (!rn.failing || rn.failing.length >= left) return rn;
      left = rn.failing.length; rf = rn;
    }
  }
  function finishSized(st) {
    var r = finishWith(st, false);
    if (!r.error) return r;
    var r2 = finishWith(st, true);                  // tight places: the splines also through the legs' middles —
    if (!r2.error && leastRadius(r2.game) >= st.o.spotR) { r2.dense = true; return r2; }   //  unless that bends a curve tighter than a spot
    /* v106 (Peter's game of 9/29): the descent charges crowding per point, so points drain out of
       crowded stretches — legs of 100–230 px on a spacing D of 40, or three points within 3 px and
       then one leg of 90 — and a spline through such points wanders off its polyline, which is the
       part the descent kept clear. So: the points spread evenly along each curve's polyline again
       (the polyline unchanged), and the spline also through points splitting every leg into parts
       no longer than D — it hugs the polyline. */
    var ev = evenly(st);
    var r3 = finishWith(ev, st.o.D);
    if (!r3.error && leastRadius(r3.game) >= st.o.spotR) { r3.dense = true; return r3; }
    /* Last: where a move's spot has a third curve, its two halves may meet at a corner there (each
       leaves along its own leg) instead of with one tangent. At a sharp corner of the polyline at
       such a spot the one tangent (halfway between the legs) points along the third curve or back
       into the corner, and the curve hooks (9/29: 43-51-7 at 51, 36-38-1 at 38). */
    /* (v305) a curve FAILS here when it comes too close to something or, as r2 and r3 are judged, bends tighter than a
       spot — before, only the first: Peter's 17-spot game of 11/30, where r3 kept every curve clear (1.6 px) but 16 → 11,
       18 px between two spots with three curves each, turned at a radius of 2.1 px; no curve came too close, so
       neither the corners nor the straight curves below were tried, and R was refused as "came too close" (r's
       reason, the first try's) */
    function fails(gm, u, obs) { return Rm.certOf(gm, u, st.o, obs) <= 0 || leastRadius(gm, u.edges) < st.o.spotR; }
    var corners = {}, r4 = r3;
    for (;;) {                                      // corners only at the spots where the curves that fail meet
      var more = false, obs4 = Rm.allObstacles(r4.game, st.o);
      Rm.unitsOf(r4.game).forEach(function (u) {
        if (!fails(r4.game, u, obs4)) return;
        ev.units.forEach(function (w) { if (w.z >= 0 && (w.z === u.a || w.z === u.b || w.z === u.z) && !corners[w.z]) { corners[w.z] = true; more = true; } });   // (v259: also the failing move's own spot)
      });
      if (!more) break;
      r4 = finishWith(ev, st.o.D, false, corners);
      if (!r4.error && leastRadius(r4.game) >= st.o.spotR) { r4.dense = true; r4.corners = Object.keys(corners).length; return r4; }
    }
    /* (v259) Very last: the units that still fail are drawn as their polylines (straight pieces through their points,
       corners and all) — the descent kept the polylines apart, so the picture is the position with positive
       clearance, a few curves angular instead of the whole R thrown away. The series' 150-seed game of 11/9 stopped
       at move 302 after R was refused twice (a loop 144-424-144 still 0.2 px short after the corners); that R is now
       accepted, clearance 0.6 px, one curve straight. In the 20-seed game all 8 refused R's are accepted so. */
    var straight = {}, r5 = r4;
    for (;;) {
      var more5 = false, obs5 = Rm.allObstacles(r5.game, st.o);
      Rm.unitsOf(r5.game).forEach(function (u) {
        if (!fails(r5.game, u, obs5)) return;
        ev.units.forEach(function (w, wi) { if (!straight[wi] && w.edges.some(function (ei) { return u.edges.indexOf(ei) >= 0; })) { straight[wi] = true; more5 = true; } });
      });
      if (!more5) break;
      r5 = finishWith(ev, st.o.D, false, corners, straight);
      if (!r5.error && leastRadius(r5.game) >= st.o.spotR) { r5.dense = true; r5.corners = Object.keys(corners).length; r5.straight = Object.keys(straight).length; return r5; }
    }
    if (Rm.positionKey(r5.game) === st.key0) r.failing = worse(st, r5.game);   // (v269: for the repair — finishRedraw)
    return r;
  }
  /* A copy of the state with each edge's points spread evenly along its polyline, as many as
     createRedraw would give it; the polylines, the position and everything else are as in st. */
  function evenly(st) {
    var g = redrawCurrent(st), D = st.o.D, polylines = [];
    g.edges.forEach(function (e, ei) {
      var Q = st.paths[ei].map(function (v) { return st.P[v]; }), S = [0], t, q = 1;
      polylines.push(Q.map(function (p) { return p.slice(); }));
      for (t = 1; t < Q.length; t++) S.push(S[t - 1] + G.dist(Q[t], Q[t - 1]));
      var L = S[S.length - 1], k = Math.max(leastPoints(st.game, ei), Math.round(L / D)), out = [Q[0]];
      for (var j = 1; j <= k; j++) {
        var at = L * j / (k + 1);
        while (q < S.length - 1 && S[q] < at) q++;
        var f = (at - S[q - 1]) / ((S[q] - S[q - 1]) || 1);
        out.push([Q[q - 1][0] + f * (Q[q][0] - Q[q - 1][0]), Q[q - 1][1] + f * (Q[q][1] - Q[q - 1][1])]);
      }
      out.push(Q[Q.length - 1]);
      e.pieces = E.polylinePieces(out);            // (createRedraw keeps these points: their number is the one it wants)
    });
    var ns = createRedraw(g, st.o, st.fixSpots);
    ns.key0 = st.key0; ns.game = st.game;           // measured against the drawing R started from
    ns.polylines = polylines;                       // the descent's own polylines, for the curves drawn straight (finishWith)
    return ns;
  }
  /* The least radius of curvature over all curves, sampled (41 points a piece). */
  function leastRadius(g, only) {                // (v305: only — the edges to measure, e.g. a unit's; all when absent)
    var best = Infinity;
    g.edges.forEach(function (e, ei) {
      if (only && only.indexOf(ei) < 0) return;
      e.pieces.forEach(function (b) {
        for (var k = 0; k <= 40; k++) {
          var t = k / 40, d1 = [], d2 = [];
          for (var c = 0; c < 2; c++) {
            d1[c] = 3 * ((1 - t) * (1 - t) * (b[1][c] - b[0][c]) + 2 * (1 - t) * t * (b[2][c] - b[1][c]) + t * t * (b[3][c] - b[2][c]));
            d2[c] = 6 * ((1 - t) * (b[2][c] - 2 * b[1][c] + b[0][c]) + t * (b[3][c] - 2 * b[2][c] + b[1][c]));
          }
          var sp = Math.sqrt(d1[0] * d1[0] + d1[1] * d1[1]), cr = Math.abs(d1[0] * d2[1] - d1[1] * d2[0]);
          if (cr > 0) best = Math.min(best, sp * sp * sp / cr);
        }
      });
    });
    return best;
  }
  /* (v316) whether the picture R started from has no curves that cross or touch (thin.js crossingCurves), worked out
     once per picture */
  var cleanOf = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function cleanStart(st) {
    var g0 = st.game, c = cleanOf ? cleanOf.get(g0) : undefined;
    if (c === undefined) { c = Th.crossingCurves(g0).length === 0; if (cleanOf) cleanOf.set(g0, c); }
    return c;
  }
  function finishWith(st, dense, unchecked, corners, straight) {
    var o = st.o, g = JSON.parse(JSON.stringify(st.game)), P = st.P;
    g.spots.forEach(function (s, i) { s.x = P[i][0]; s.y = P[i][1]; });
    /* At a spot with just two curve ends (not a move's own spot) the curve runs smoothly THROUGH
       it: each end leaves along the direction halfway between its own first leg and the reverse of
       the other's, so the two meet with one tangent (C¹) — before, each left along its own first
       leg, and the angle the energy left between them showed as a kink (the loop at 4, 9/24). */
    var through = {};
    st.corners.forEach(function (C) {
      if (C.nb.length !== 2) return;
      var u0 = unit([P[C.nb[0]][0] - P[C.s][0], P[C.nb[0]][1] - P[C.s][1]]), u1 = unit([P[C.nb[1]][0] - P[C.s][0], P[C.nb[1]][1] - P[C.s][1]]);
      through[C.s + ':' + C.nb[0]] = unit([u0[0] - u1[0], u0[1] - u1[1]]); through[C.s + ':' + C.nb[1]] = unit([u1[0] - u0[0], u1[1] - u0[1]]);
    });
    /* (v256) keyed by the spot AND its neighbour: keyed by the neighbour alone, a spot that was the neighbour of two
       such spots — a move's spot whose two curves are single chords, between two links (Peter's trial 300-seed game,
       11/9: 194 – 409 – 129) — took the direction of whichever came last, and the curve 409 → 129 arrived at 129
       backwards: a hairpin at the spot, its clearance by angle −7.8 px, and R refused four times in a row (each a
       minute or more). That R now: accepted, clearance 11.1 px. Pictures without such a spot: identical. */
    function ends(ln) {                             // [leaving the first spot, arriving at the last], or null for the first leg
      var a = through[ln[0] + ':' + ln[1]], b = through[ln[ln.length - 1] + ':' + ln[ln.length - 2]];
      return [ln[0] < st.nS && a ? a : null, ln[ln.length - 1] < st.nS && b ? [-b[0], -b[1]] : null];
    }
    st.units.forEach(function (u, ui) {
      if (straight && straight[ui]) {               // (v259) the unit as its polyline: straight pieces through its points
        /* (v265) through the DESCENT's points (st.polylines, kept by evenly), which is the polyline the descent kept
           clear. v259–v264 drew it through evenly's points, and their chords cut the polyline's corners: in Peter's
           500-seed game three curves join the stumps 301 and 1363, and the outer two, drawn "straight", passed 1 px
           too close to the middle one's spot 1376 — where the descent's polylines had 1.6 px to spare. */
        u.edges.forEach(function (ei) {
          var pc = E.polylinePieces(st.polylines ? st.polylines[ei] : st.paths[ei].map(function (v) { return P[v]; }));
          g.edges[ei].pieces = pc; g.edges[ei].h = pc.map(function (b) { return G.dist(b[0], b[3]); });
        });
        return;
      }
      var dd = ends(st.lines[ui]);
      var c = u.edges.length === 1 || Rm.slidable(st.game, u.z) ? smoothCurve(st.lines[ui].map(function (v) { return P[v]; }), dd[0], dd[1], dense) : null;
      if (u.edges.length === 1) { g.edges[u.edges[0]].pieces = c.pieces; g.edges[u.edges[0]].h = c.h; return; }
      if (!Rm.slidable(st.game, u.z)) { throughSpot(g, u, st.lines[ui].map(function (v) { return P[v]; }), st.paths[u.edges[0]].length - 1, dense, dd, !!(corners && corners[u.z])); return; }
      var Hc = 0; c.h.forEach(function (x) { Hc += x; });
      var sp = { pieces: c.pieces, h: c.h, H: Hc };
      var m = Math.min(2 * o.spotR, Hc / 3);        // kept off the ends: two spot radii, or a third on a short curve
      var uz = Math.min(Hc - m, Math.max(m, Rm.paramOf(sp, P[u.z])));
      var cc = Rm.cut(sp, uz), e1 = g.edges[u.edges[0]], e2 = g.edges[u.edges[1]];
      e1.pieces = cc.left.pieces; e1.h = cc.left.h; e2.pieces = cc.right.pieces; e2.h = cc.right.h;
      g.spots[u.z].x = cc.point[0]; g.spots[u.z].y = cc.point[1];
    });
    if (unchecked) return { game: g };
    var moved = 0;
    g.spots.forEach(function (s, i) { moved = Math.max(moved, G.dist([s.x, s.y], [st.game.spots[i].x, st.game.spots[i].y])); });
    var clearance = leastClearance(g, o), error = null;
    if (Rm.positionKey(g) !== st.key0)
      error = Rm.positionKey(redrawCurrent(st)) === st.key0 ?
              'the smooth curves would cross where the drawing is too tight' + (st.fixSpots ? ' with the spots fixed — R moves them too' : '') :
              'the new drawing would not be the same position (a bug: please save the game)';
    else if (!(clearance > 0) && worse(st, g).length) error = 'a curve came too close to something' + (st.fixSpots ? ': too tight with the spots fixed — R moves them too' : '');
    return { game: g, error: error, moved: moved, clearance: clearance };
  }

  /* A move's two halves through its spot, Q[k] = z, with one tangent at z. */
  function throughSpot(g, u, Q, k, dense, dd, corner) {
    var z = Q[k], a = unit([z[0] - Q[k - 1][0], z[1] - Q[k - 1][1]]), b = unit([Q[k + 1][0] - z[0], Q[k + 1][1] - z[1]]);
    var d = unit([a[0] + b[0], a[1] + b[1]]);      // halfway between arriving and leaving
    var left = smoothCurve(Q.slice(0, k + 1), dd[0], corner ? a : d, dense), right = smoothCurve(Q.slice(k), corner ? b : d, dd[1], dense);
    g.edges[u.edges[0]].pieces = left.pieces; g.edges[u.edges[0]].h = left.h;
    g.edges[u.edges[1]].pieces = right.pieces; g.edges[u.edges[1]].h = right.h;
  }

  /* The least certified clearance of a drawing's curves (for the log: before and after). part, of (v253): only the
     curves numbered part, part + of, part + 2·of, … — the page splits the work over several workers (ui
     measureClearance) and takes the least of their answers. */
  function leastClearance(game, o, part, of) {
    var c = Infinity, obs = Rm.allObstacles(game, o);   // (v255: built once for every curve)
    Rm.unitsOf(game).forEach(function (u, i) { if (!of || i % of === part) c = Math.min(c, Rm.certOf(game, u, o, obs)); });
    return c;
  }

  var api = { createRedraw: createRedraw, stepRedraw: stepRedraw, redrawCurrent: redrawCurrent, finishRedraw: finishRedraw, fillArea: fillArea,
              leastClearance: leastClearance, leastRadius: leastRadius, evaluate: evaluate, setPatch: setPatch, clearPatch: clearPatch, patchGrid: patchGrid, startRound: startRound,
              descend: descend, boxEnd: boxEnd, patchPass: patchPass, patchTake: patchTake, helperState: helperState, helperBox: helperBox, flatPoints: flatPoints };
  root.SproutsRedraw = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : this);
