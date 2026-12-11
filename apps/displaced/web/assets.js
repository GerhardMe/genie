
  var Module = typeof Module !== 'undefined' ? Module : {};

  if (!Module['expectedDataFileDownloads']) Module['expectedDataFileDownloads'] = 0;
  Module['expectedDataFileDownloads']++;
  (() => {
    // Do not attempt to redownload the virtual filesystem data when in a pthread or a Wasm Worker context.
    var isPthread = typeof ENVIRONMENT_IS_PTHREAD !== 'undefined' && ENVIRONMENT_IS_PTHREAD;
    var isWasmWorker = typeof ENVIRONMENT_IS_WASM_WORKER !== 'undefined' && ENVIRONMENT_IS_WASM_WORKER;
    if (isPthread || isWasmWorker) return;
    var isNode = globalThis.process && globalThis.process.versions && globalThis.process.versions.node && globalThis.process.type != 'renderer';
    async function loadPackage(metadata) {

      var PACKAGE_PATH = '';
      if (typeof window === 'object') {
        PACKAGE_PATH = window['encodeURIComponent'](window.location.pathname.substring(0, window.location.pathname.lastIndexOf('/')) + '/');
      } else if (typeof process === 'undefined' && typeof location !== 'undefined') {
        // web worker
        PACKAGE_PATH = encodeURIComponent(location.pathname.substring(0, location.pathname.lastIndexOf('/')) + '/');
      }
      var PACKAGE_NAME = 'assets.data';
      var REMOTE_PACKAGE_BASE = 'assets.data';
      var REMOTE_PACKAGE_NAME = Module['locateFile'] ? Module['locateFile'](REMOTE_PACKAGE_BASE, '') : REMOTE_PACKAGE_BASE;
      var REMOTE_PACKAGE_SIZE = metadata['remote_package_size'];

      async function fetchRemotePackage(packageName, packageSize) {
        if (isNode) {
          var contents = require('fs').readFileSync(packageName);
          return new Uint8Array(contents).buffer;
        }
        if (!Module['dataFileDownloads']) Module['dataFileDownloads'] = {};
        try {
          var response = await fetch(packageName);
        } catch (e) {
          throw new Error(`Network Error: ${packageName}`, {e});
        }
        if (!response.ok) {
          throw new Error(`${response.status}: ${response.url}`);
        }

        const chunks = [];
        const headers = response.headers;
        const total = Number(headers.get('Content-Length') || packageSize);
        let loaded = 0;

        Module['setStatus'] && Module['setStatus']('Downloading data...');
        const reader = response.body.getReader();

        while (1) {
          var {done, value} = await reader.read();
          if (done) break;
          chunks.push(value);
          loaded += value.length;
          Module['dataFileDownloads'][packageName] = {loaded, total};

          let totalLoaded = 0;
          let totalSize = 0;

          for (const download of Object.values(Module['dataFileDownloads'])) {
            totalLoaded += download.loaded;
            totalSize += download.total;
          }

          Module['setStatus'] && Module['setStatus'](`Downloading data... (${totalLoaded}/${totalSize})`);
        }

        const packageData = new Uint8Array(chunks.map((c) => c.length).reduce((a, b) => a + b, 0));
        let offset = 0;
        for (const chunk of chunks) {
          packageData.set(chunk, offset);
          offset += chunk.length;
        }
        return packageData.buffer;
      }

      var fetchPromise;
      var fetched = Module['getPreloadedPackage'] && Module['getPreloadedPackage'](REMOTE_PACKAGE_NAME, REMOTE_PACKAGE_SIZE);

      if (!fetched) {
        // Note that we don't use await here because we want to execute the
        // the rest of this function immediately.
        fetchPromise = fetchRemotePackage(REMOTE_PACKAGE_NAME, REMOTE_PACKAGE_SIZE);
      }

    async function runWithFS(Module) {

      function assert(check, msg) {
        if (!check) throw new Error(msg);
      }
Module['FS_createPath']("/", "assets", true, true);
Module['FS_createPath']("/assets", "fonts", true, true);
Module['FS_createPath']("/assets", "maps", true, true);
Module['FS_createPath']("/assets", "objects", true, true);
Module['FS_createPath']("/assets", "surfaces", true, true);
Module['FS_createPath']("/assets", "textures", true, true);

      async function processPackageData(arrayBuffer) {
        assert(arrayBuffer, 'Loading data file failed.');
        assert(arrayBuffer.constructor.name === ArrayBuffer.name, 'bad input to processPackageData ' + arrayBuffer.constructor.name);
        var byteArray = new Uint8Array(arrayBuffer);
        var curr;
        // Reuse the bytearray from the XHR as the source for file reads.
          for (var file of metadata['files']) {
            var name = file['filename'];
            var data = byteArray.subarray(file['start'], file['end']);
            // canOwn this data in the filesystem, it is a slice into the heap that will never change
        Module['FS_createDataFile'](name, null, data, true, true, true);
          }
          Module['removeRunDependency']('datafile_assets.data');
      }
      Module['addRunDependency']('datafile_assets.data');

      if (!Module['preloadResults']) Module['preloadResults'] = {};

      Module['preloadResults'][PACKAGE_NAME] = {fromCache: false};
      if (!fetched) {
        fetched = await fetchPromise;
      }
      await processPackageData(fetched);

    }
    // Detect whether the module JS file has already been loaded.
    if (Module['FS_createPath']) {
      runWithFS(Module);
    } else {
      if (!Module['preRun']) Module['preRun'] = [];
      Module['preRun'].push(runWithFS); // FS is not initialized yet, wait for it
    }

    }
    loadPackage({"files": [{"filename": "/assets/fonts/DejaVuSans.ttf", "start": 0, "end": 759676}, {"filename": "/assets/maps/caves.json", "start": 759676, "end": 760217}, {"filename": "/assets/maps/cow.json", "start": 760217, "end": 761131}, {"filename": "/assets/maps/empty.json", "start": 761131, "end": 761335}, {"filename": "/assets/maps/hump.json", "start": 761335, "end": 763946}, {"filename": "/assets/maps/physics_test.json", "start": 763946, "end": 764520}, {"filename": "/assets/maps/plane_flat.json", "start": 764520, "end": 765147}, {"filename": "/assets/maps/plane_surface.json", "start": 765147, "end": 765885}, {"filename": "/assets/maps/sphere_test.json", "start": 765885, "end": 766197}, {"filename": "/assets/maps/surface_test.json", "start": 766197, "end": 766692}, {"filename": "/assets/maps/wormhole.json", "start": 766692, "end": 768776}, {"filename": "/assets/objects/ball.svg", "start": 768776, "end": 769280}, {"filename": "/assets/objects/blob.svg", "start": 769280, "end": 769629}, {"filename": "/assets/objects/block.svg", "start": 769629, "end": 770030}, {"filename": "/assets/objects/caves.svg", "start": 770030, "end": 807822}, {"filename": "/assets/objects/cow_shrine.svg", "start": 807822, "end": 810128}, {"filename": "/assets/objects/crate.svg", "start": 810128, "end": 810490}, {"filename": "/assets/objects/gem_ball.svg", "start": 810490, "end": 810943}, {"filename": "/assets/objects/gold_ball.svg", "start": 810943, "end": 811418}, {"filename": "/assets/objects/lamp.svg", "start": 811418, "end": 811810}, {"filename": "/assets/objects/orb.svg", "start": 811810, "end": 812589}, {"filename": "/assets/objects/pebble.svg", "start": 812589, "end": 813036}, {"filename": "/assets/objects/physics_arena.svg", "start": 813036, "end": 813890}, {"filename": "/assets/objects/plank.svg", "start": 813890, "end": 814243}, {"filename": "/assets/objects/player.svg", "start": 814243, "end": 826331}, {"filename": "/assets/objects/ruin.svg", "start": 826331, "end": 827782}, {"filename": "/assets/objects/small_marble.svg", "start": 827782, "end": 828267}, {"filename": "/assets/objects/solid.svg", "start": 828267, "end": 828670}, {"filename": "/assets/objects/test_triangle.svg", "start": 828670, "end": 829107}, {"filename": "/assets/surfaces/README.md", "start": 829107, "end": 832072}, {"filename": "/assets/surfaces/blub.obj", "start": 832072, "end": 1644737}, {"filename": "/assets/surfaces/bob.obj", "start": 1644737, "end": 2580473}, {"filename": "/assets/surfaces/cube.obj", "start": 2580473, "end": 2621308}, {"filename": "/assets/surfaces/disk.obj", "start": 2621308, "end": 2653452}, {"filename": "/assets/surfaces/hump.obj", "start": 2653452, "end": 5845987}, {"filename": "/assets/surfaces/icosphere.obj", "start": 5845987, "end": 6408136}, {"filename": "/assets/surfaces/plane.obj", "start": 6408136, "end": 6435193}, {"filename": "/assets/surfaces/spot.obj", "start": 6435193, "end": 6765817}, {"filename": "/assets/surfaces/spot_smooth.obj", "start": 6765817, "end": 8140415}, {"filename": "/assets/surfaces/spot_smoother.obj", "start": 8140415, "end": 14003395}, {"filename": "/assets/surfaces/torus.obj", "start": 14003395, "end": 14125159}, {"filename": "/assets/surfaces/wormhole.obj", "start": 14125159, "end": 16218435}, {"filename": "/assets/textures/amber_crystal.json", "start": 16218435, "end": 16218564}, {"filename": "/assets/textures/brick.json", "start": 16218564, "end": 16218791}, {"filename": "/assets/textures/crust.json", "start": 16218791, "end": 16219158}, {"filename": "/assets/textures/crystal.json", "start": 16219158, "end": 16219243}, {"filename": "/assets/textures/darkEmitter.json", "start": 16219243, "end": 16219343}, {"filename": "/assets/textures/emitter.json", "start": 16219343, "end": 16219428}, {"filename": "/assets/textures/gem.json", "start": 16219428, "end": 16219694}, {"filename": "/assets/textures/gem_amber.json", "start": 16219694, "end": 16219794}, {"filename": "/assets/textures/gem_vein.json", "start": 16219794, "end": 16219917}, {"filename": "/assets/textures/glow_mushroom.json", "start": 16219917, "end": 16220007}, {"filename": "/assets/textures/gold.json", "start": 16220007, "end": 16220553}, {"filename": "/assets/textures/grime_glass.json", "start": 16220553, "end": 16220825}, {"filename": "/assets/textures/lamp.json", "start": 16220825, "end": 16220907}, {"filename": "/assets/textures/laser.json", "start": 16220907, "end": 16221038}, {"filename": "/assets/textures/magma.json", "start": 16221038, "end": 16221349}, {"filename": "/assets/textures/marble.json", "start": 16221349, "end": 16221661}, {"filename": "/assets/textures/mirror.json", "start": 16221661, "end": 16221744}, {"filename": "/assets/textures/mirror_post.json", "start": 16221744, "end": 16221832}, {"filename": "/assets/textures/mushroom_cap.json", "start": 16221832, "end": 16222108}, {"filename": "/assets/textures/obsidian.json", "start": 16222108, "end": 16222645}, {"filename": "/assets/textures/orb.json", "start": 16222645, "end": 16222739}, {"filename": "/assets/textures/player_eye.json", "start": 16222739, "end": 16223055}, {"filename": "/assets/textures/player_skin.json", "start": 16223055, "end": 16223482}, {"filename": "/assets/textures/rock.json", "start": 16223482, "end": 16223997}, {"filename": "/assets/textures/stone_block.json", "start": 16223997, "end": 16224356}, {"filename": "/assets/textures/torch.json", "start": 16224356, "end": 16224439}, {"filename": "/assets/textures/true_mirror.json", "start": 16224439, "end": 16224529}, {"filename": "/assets/textures/wall.json", "start": 16224529, "end": 16224925}, {"filename": "/assets/textures/window_glass.json", "start": 16224925, "end": 16225238}], "remote_package_size": 16225238});

  })();
