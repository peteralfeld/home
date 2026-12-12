/* =========================================================================
   sprouts-log-worker.js — the log lines of a loaded game's moves, off the
   page's thread (v308, Peter 12/2: replaying the loaded 800-seed game froze
   the page for four minutes while 2,034 moves were described). The page
   starts several of these, each with its own range of steps.
   In  { id, game (text), from, to, names, record (v323: the lines of File → Save the moves as text instead) }
   Out { id, done: k } now and then; { id, lines } at the end (describe.js gameLines)
   ========================================================================= */
var q = self.location.search;
importScripts('geom.js' + q, 'engine.js' + q, 'describe.js' + q);
self.onmessage = function (e) {
  var d = e.data, g = JSON.parse(d.game), last = 0;
  var tick = function (k) { if (k - last >= 20) { last = k; self.postMessage({ id: d.id, done: k }); } };
  var lines = d.record ? self.SproutsDescribe.recordLines(g, d.from, d.to, tick) : self.SproutsDescribe.gameLines(g, d.from, d.to, d.names, tick);   // (v323: record — File → Save the moves as text)
  self.postMessage({ id: d.id, lines: lines });
};
