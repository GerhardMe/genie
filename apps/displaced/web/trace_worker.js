// A trace worker: the one-thread game (game-st) again, without a window (--trace-worker), in a Web
// Worker. It loads the same map as the page's game, at the same time, then steps the same world with
// the page's input in lockstep and traces a share of the eyes' columns each frame (the engine's
// lockstep.hpp; its platform/trace_workers.js carries the messages). index.html starts it with
// {start: {index, args, env}}: the page's map argument and the game's environment (DISPLACED_*).
// If the game cannot load, the page hears {error} and goes on without this worker.
self.onmessage = function (e) {
  'use strict';
  var start = e.data && e.data.start;
  if (!start) return;
  self.onmessage = null; // the game takes the page's messages from its first reply on
  var tag = '[trace worker ' + start.index + '] ';
  var failed = false;
  function fail(what) {
    if (failed) return;
    failed = true;
    postMessage({error: tag + what});
  }
  self.Module = {
    arguments: ['--trace-worker'].concat(start.args || []),
    preRun: [function () {
      for (var k in start.env) ENV[k] = String(start.env[k]);
    }],
    print: function (t) { console.log(tag + t); },
    printErr: function (t) { console.log(tag + t); },
    onAbort: function (what) { fail('aborted: ' + what); },
  };
  self.addEventListener('error', function (ev) { fail(ev.message || String(ev.error || ev)); });
  self.addEventListener('unhandledrejection', function (ev) { fail(String(ev.reason && (ev.reason.stack || ev.reason))); });
  try {
    importScripts('assets.js', 'game-st.js');
  } catch (err) {
    fail('could not load: ' + (err && err.message || err));
  }
};
