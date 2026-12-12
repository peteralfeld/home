/* =========================================================================
   describe.js — Sprouts positions and moves in words, for the log and for
   File → Save position. DOM-free (global SproutsDescribe, or require()).
   Needs engine.js.

   Spots are numbered from 1 as on screen. A BOUNDARY is written as the spots
   met walking once round it, starting at its lowest number: a path 1–7–2 is
   "1-7-2-7" (7 is passed on both sides), an isolated spot is just "5". A
   REGION is written as what bounds it and what it contains: "the region
   bounded by 5-8, containing 1-7-2-7 | 4 (5 lives)", or "the outside
   region, containing …". The engine keeps no lasting identity for a region,
   so a region is always named by its contents.
   ========================================================================= */
(function (root) {
  'use strict';
  var E = root.SproutsEngine || require('./engine.js');

  function num(s) { return String(s + 1); }

  /* The spots met going once round boundary bd of analysis an. */
  function walk(an, bd) {
    if (bd.cycle === undefined) return num(bd.spot);
    var t = an.cycles[bd.cycle].halves.map(function (h) { return h.tail; }), k = 0;
    t.forEach(function (s, i) { if (s < t[k]) k = i; });
    return t.slice(k).concat(t.slice(0, k)).map(num).join('-');
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  /* "the region bounded by …, containing … (n lives)" */
  function region(an, r) {
    var outer = null, inner = [];
    r.boundaries.forEach(function (bd) { if (bd.cycle !== undefined && bd.cycle === r.key) outer = bd; else inner.push(bd); });
    var s = outer ? 'the region bounded by ' + walk(an, outer) : 'the outside region';
    s += inner.length ? ', containing ' + inner.map(function (bd) { return walk(an, bd); }).join(' | ') : ', empty inside';
    return s + ' (' + plural(r.lives, 'life', 'lives') + (r.canMove ? '' : ', no move left') + ')';
  }

  /* The regions in a fixed order: the outside first, then by lowest spot. */
  function ordered(an) {
    function low(r) { return r.spots.length ? Math.min.apply(null, r.spots) : Infinity; }
    return an.regions.slice().sort(function (p, q) {
      if (p.key === -1) return -1;
      if (q.key === -1) return 1;
      return low(p) - low(q);
    });
  }

  function regionOfCycle(an, ci) {
    return an.regions.filter(function (r) { return r.boundaries.some(function (bd) { return bd.cycle === ci; }); })[0];
  }
  function cycleOfHalf(an, id) {
    for (var ci = 0; ci < an.cycles.length; ci++) {
      if (an.cycles[ci].halves.some(function (h) { return h.id === id; })) return ci;
    }
    return -1;
  }

  /* One move in words (several lines): `before` and `after` are game objects ({spots, edges,
     moves}) one move apart; the move appended its new spot z and its two
     edges a→z, z→b last. `name` is the mover's name. */
  function move(before, after, name) {
    var n = after.edges.length, e1 = after.edges[n - 2], e2 = after.edges[n - 1];
    var a = e1.a, z = e1.b, b = e2.b;
    var s = 'Move ' + after.moves + ' (' + name + '): ' + num(a) + ' → ' + num(b) + (a === b ? ' (a loop)' : '') +
            ', new spot ' + num(z) + '. ';
    var an0 = E.analyse(before.spots, before.edges), an1 = E.analyse(after.spots, after.edges);
    var r0 = an0.regionAt([after.spots[z].x, after.spots[z].y]);
    var r1 = regionOfCycle(an1, cycleOfHalf(an1, 2 * (n - 2))), r2 = regionOfCycle(an1, cycleOfHalf(an1, 2 * (n - 2) + 1));
    if (!r0 || !r1 || !r2) return s + '(Could not read the regions.)';
    if (r1 === r2) {
      var bw = function (x) { var bd = r0.boundaries.filter(function (bd) { return bd.spots.indexOf(x) >= 0; })[0]; return bd ? walk(an0, bd) : num(x); };
      return s + 'Joins ' + bw(a) + ' and ' + bw(b) + '; no new region.\n    In ' + region(an0, r0) + '.';
    }
    return s + 'A new region:\n    Splits ' + region(an0, r0) + ' into\n      ' + region(an1, r1) + ' and\n      ' + region(an1, r2) + '.';
  }

  /* The whole position in words. names(p) gives player p's name. */
  var KIND = ['seed', 'sprout', 'link', 'stump'];   // (v158: the manual's terms for degree 0–3)
  function position(game, names) {
    var an = E.analyse(game.spots, game.edges), lines = [], dead = 0;
    game.spots.forEach(function (sp) { if (sp.deg >= 3) dead++; });
    var rules = game.rules === 'misere' ? 'misère play' : 'normal play';
    if (game.phase === 'place') {
      lines.push('Sprouts position: spots being placed (' + game.spots.length + ' so far), ' + rules + '.');
    } else {
      lines.push('Sprouts position after ' + plural(game.moves, 'move', 'moves') + ', ' + rules + '. ' +
                 (game.phase === 'over' ? 'Game over: ' + names(game.player) + ' cannot move.' : names(game.player) + ' to move.'));
      var added = game.added || 0;
      lines.push('Started with ' + plural(game.spots.length - game.moves - added, 'spot', 'spots') +
                 (added ? ', ' + added + ' added by hand' : '') + '; now ' + game.spots.length +
                 ', of which ' + plural(dead, 'stump', 'stumps') + ' (3 curves, no lives).');
    }
    lines.push('');
    lines.push('Regions (a boundary lists the spots met going once round it; a spot can appear twice):');
    ordered(an).forEach(function (r, i) { lines.push('  ' + (i + 1) + '. ' + region(an, r)); });
    lines.push('');
    lines.push('Spots (kind, curves attached, lives left):');
    game.spots.forEach(function (sp, i) {
      lines.push('  ' + num(i) + ': ' + KIND[Math.min(sp.deg, 3)] + ', ' + plural(sp.deg, 'curve', 'curves') + ', ' + (sp.deg >= 3 ? 'no lives' : plural(3 - sp.deg, 'life', 'lives')));
    });
    return lines.join('\n');
  }

  /* (v308) THE LOG LINES OF A GAME'S STEPS — its moves and the spots added by hand, in the order made — from step
     `from` to step `to` − 1 (0 = the first after the start), as ui.js logs them; `names` = { 1: …, 2: … }, the
     players' names. Each step's state is cut straight from the final game (the spots and edges made so far), so any
     range can be done on its own — by several workers at once (sprouts-log-worker.js). Was ui.js writeLoadedMoves,
     on the page's thread: 2,034 moves of an 800-seed game took the page for four minutes (Peter, 12/2). */
  function steps(g) {
    var out = [], mine = {}, e = g.edges, i, n0 = g.spots.length - g.moves - (g.added || 0);
    if (g.phase === 'place') return [];
    for (i = 0; i + 1 < e.length; i += 2) if (e[i].b === e[i + 1].a) mine[e[i].b] = true;
    for (i = n0; i < g.spots.length; i++) out.push(mine[i] ? 'move' : 'spot');
    return out;
  }
  function stateAfter(g, st, k) {                // the game after its first k steps
    var n0 = g.spots.length - g.moves - (g.added || 0), mv = 0;
    for (var i = 0; i < k; i++) if (st[i] === 'move') mv++;
    var edges = g.edges.slice(0, 2 * mv), spots = g.spots.slice(0, n0 + k).map(function (s) { return { x: s.x, y: s.y, deg: 0 }; });
    edges.forEach(function (e) { spots[e.a].deg++; spots[e.b].deg++; });
    return { spots: spots, edges: edges, moves: mv, added: k - mv };
  }
  function gameLines(g, from, to, names, progress) {
    var st = steps(g), out = [], prev = stateAfter(g, st, from);
    for (var k = from; k < to && k < st.length; k++) {
      var cur = stateAfter(g, st, k + 1);
      if (st[k] === 'spot') {
        var an = E.analyse(prev.spots, prev.edges), q = cur.spots[cur.spots.length - 1], r = an.regionAt([q.x, q.y]);
        out.push('Spot ' + cur.spots.length + ' added by hand (Ctrl+click)' + (r ? ', in ' + region(an, r) : '') + '.');
      } else out.push(move(prev, cur, names[g.edges[2 * cur.moves - 1].player] || names[1]));
      prev = cur;
      if (progress) progress(k + 1 - from);
    }
    return out;
  }

  /* (v323, Peter 12/12: File → Save the moves as text — "a -> b enclosing x, y, z") ONE STEP OF THE RECORD: a move as
     "a -> b", and when it splits a region, "enclosing" and what lies inside the new closed curve — the boundaries of the
     new region that is NOT on the old region's outer side, other than the move's own: a seed as its number, a piece as
     its spots ("7-8", each once, walking round it from its lowest). The outer side: the outside, for a move in the
     outside region; else the side of the region's outer boundary. When the move runs along that outer boundary itself
     (both new regions border it), the side with fewer pieces is named (ties: the first). Like the computer's own
     descriptions, "enclosing nothing" when the region had other pieces and none went inside. A spot added by hand:
     "spot N added by hand". */
  function piece(an, bd) {
    var seen = {}, out = [];
    walk(an, bd).split('-').forEach(function (t) { if (!seen[t]) { seen[t] = 1; out.push(t); } });
    return out.join('-');
  }
  function recordLine(before, after) {
    var n = after.edges.length, e1 = after.edges[n - 2], e2 = after.edges[n - 1], a = e1.a, z = e1.b, b = e2.b;
    var s = num(a) + ' -> ' + num(b);
    var an0 = E.analyse(before.spots, before.edges), an1 = E.analyse(after.spots, after.edges);
    var r0 = an0.regionAt([after.spots[z].x, after.spots[z].y]);
    var r1 = regionOfCycle(an1, cycleOfHalf(an1, 2 * (n - 2))), r2 = regionOfCycle(an1, cycleOfHalf(an1, 2 * (n - 2) + 1));
    if (!r0 || !r1 || !r2 || r1 === r2) return s;
    var others = function (r) { return r.boundaries.filter(function (bd) { return bd.spots.indexOf(z) < 0; }); };
    var inner;
    if (r0.key === -1) inner = r1.key === -1 ? r2 : r1;
    else {
      var ob = r0.boundaries.filter(function (bd) { return bd.cycle === r0.key; })[0], touched = ob && (ob.spots.indexOf(a) >= 0 || ob.spots.indexOf(b) >= 0);
      var has = function (r) { return r.boundaries.some(function (bd) { return ob && bd.spots.indexOf(ob.spots[0]) >= 0 && bd.spots.indexOf(z) < 0; }); };
      inner = !ob || touched ? (others(r2).length < others(r1).length ? r2 : r1) : has(r1) ? r2 : r1;
    }
    var list = others(inner).map(function (bd) { return piece(an1, bd); });
    if (list.length) return s + ' enclosing ' + list.join(', ');
    return r0.boundaries.length > 1 ? s + ' enclosing nothing' : s;
  }
  function recordLines(g, from, to, progress) {
    var st = steps(g), out = [], prev = stateAfter(g, st, from);
    for (var k = from; k < to && k < st.length; k++) {
      var cur = stateAfter(g, st, k + 1);
      out.push(st[k] === 'spot' ? 'spot ' + cur.spots.length + ' added by hand' : recordLine(prev, cur));
      prev = cur;
      if (progress) progress(k + 1 - from);
    }
    return out;
  }

  var api = { walk: walk, region: region, move: move, position: position, steps: steps, gameLines: gameLines, recordLines: recordLines };
  root.SproutsDescribe = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : this);
