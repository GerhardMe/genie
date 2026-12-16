// A trace worker: the one-thread game (game-st) again, without a window (--trace-worker), in a Web
// Worker. index.html starts it with {start: {index, env}} (the game's environment, DISPLACED_*): it
// takes the assets and compiles the game at once, while the page's game starts (and shows its title
// screen). Once that game knows what it plays it launches this one with {run: args} (the engine's
// tw_launch: --trace-worker and the map, or --story level:checkpoint), with the game's saved files
// (its .cache folder, IndexedDB: the compiled maps) read first. It then loads the same map at the
// same time as the page's game, steps the same world with the page's input in lockstep and traces a
// share of the eyes' columns each frame (the engine's lockstep.hpp; its platform/trace_workers.js
// carries the messages from its first reply on). It never writes the files back, and opens no sound.
// If the game cannot load, the page hears {error} and goes on without this worker.
self.onmessage = function (e) {
  'use strict';
  var start = e.data && e.data.start;
  if (!start) return;
  var tag = '[trace worker ' + start.index + '] ';
  var failed = false, ready = false, runArgs = null;
  function fail(what) {
    if (failed) return;
    failed = true;
    postMessage({error: tag + what});
  }
  // Launched (the game's arguments) once the game is compiled and its files read.
  function run() {
    if (failed || !ready || !runArgs) return;
    var args = runArgs;
    runArgs = null;
    self.onmessage = null; // the game takes the page's messages from its first reply on
    try {
      Module.callMain(args);
    } catch (err) {
      if (!(err && err.name === 'ExitStatus')) fail('failed: ' + (err && err.message || err));
    }
  }
  self.onmessage = function (m) {
    if (m.data && m.data.run) { runArgs = m.data.run; run(); }
  };
  self.Module = {
    noInitialRun: true,
    preRun: [function () {
      for (var k in start.env) ENV[k] = String(start.env[k]);
      // The game's saved files, read only (the page's game keeps them).
      try {
        FS.mkdir('/.cache');
        FS.mount(IDBFS, {}, '/.cache');
        addRunDependency('displaced-files');
        FS.syncfs(true, function () { removeRunDependency('displaced-files'); });
      } catch (err) { console.log(tag + 'no saved files (' + err + ')'); }
    }],
    onRuntimeInitialized: function () { ready = true; run(); },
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
