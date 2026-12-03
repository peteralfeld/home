/* =========================================================================
   sprouts-log-worker.js — the log lines of a loaded game's moves, off the
   page's thread (v308, Peter 12/2: replaying the loaded 800-seed game froze
   the page for four minutes while 2,034 moves were described). The page
   starts several of these, each with its own range of steps.
   In  { id, game (text), from, to, names }
   Out { id, done: k } now and then; { id, lines } at the end (describe.js gameLines)
   ========================================================================= */
var q = self.location.search;
importScripts('geom.js' + q, 'engine.js' + q, 'describe.js' + q);
self.onmessage = function (e) {
  var d = e.data, g = JSON.parse(d.game), last = 0;
  var lines = self.SproutsDescribe.gameLines(g, d.from, d.to, d.names, function (k) { if (k - last >= 20) { last = k; self.postMessage({ id: d.id, done: k }); } });
  self.postMessage({ id: d.id, lines: lines });
};
