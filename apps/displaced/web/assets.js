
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
Module['FS_createPath']("/", "wgsl", true, true);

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
    loadPackage({"files": [{"filename": "/assets/fonts/DejaVuSans.ttf", "start": 0, "end": 759676}, {"filename": "/assets/maps/caves.json", "start": 759676, "end": 760217}, {"filename": "/assets/maps/caves_wormhole.json", "start": 760217, "end": 760938}, {"filename": "/assets/maps/cow.json", "start": 760938, "end": 761852}, {"filename": "/assets/maps/empty.json", "start": 761852, "end": 762056}, {"filename": "/assets/maps/hump.json", "start": 762056, "end": 764667}, {"filename": "/assets/maps/physics_test.json", "start": 764667, "end": 765241}, {"filename": "/assets/maps/plane_flat.json", "start": 765241, "end": 765868}, {"filename": "/assets/maps/plane_surface.json", "start": 765868, "end": 766606}, {"filename": "/assets/maps/sphere_test.json", "start": 766606, "end": 766918}, {"filename": "/assets/maps/surface_test.json", "start": 766918, "end": 767413}, {"filename": "/assets/maps/wormhole.json", "start": 767413, "end": 769497}, {"filename": "/assets/objects/ball.svg", "start": 769497, "end": 770001}, {"filename": "/assets/objects/blob.svg", "start": 770001, "end": 770350}, {"filename": "/assets/objects/block.svg", "start": 770350, "end": 770751}, {"filename": "/assets/objects/caves.svg", "start": 770751, "end": 808543}, {"filename": "/assets/objects/cow_shrine.svg", "start": 808543, "end": 810849}, {"filename": "/assets/objects/crate.svg", "start": 810849, "end": 811211}, {"filename": "/assets/objects/gem_ball.svg", "start": 811211, "end": 811664}, {"filename": "/assets/objects/gold_ball.svg", "start": 811664, "end": 812139}, {"filename": "/assets/objects/lamp.svg", "start": 812139, "end": 812531}, {"filename": "/assets/objects/orb.svg", "start": 812531, "end": 813310}, {"filename": "/assets/objects/pebble.svg", "start": 813310, "end": 813757}, {"filename": "/assets/objects/physics_arena.svg", "start": 813757, "end": 814611}, {"filename": "/assets/objects/plank.svg", "start": 814611, "end": 814964}, {"filename": "/assets/objects/player.svg", "start": 814964, "end": 827052}, {"filename": "/assets/objects/ruin.svg", "start": 827052, "end": 828503}, {"filename": "/assets/objects/small_marble.svg", "start": 828503, "end": 828988}, {"filename": "/assets/objects/solid.svg", "start": 828988, "end": 829391}, {"filename": "/assets/objects/test_triangle.svg", "start": 829391, "end": 829828}, {"filename": "/assets/surfaces/README.md", "start": 829828, "end": 833251}, {"filename": "/assets/surfaces/blub.obj", "start": 833251, "end": 1645916}, {"filename": "/assets/surfaces/bob.obj", "start": 1645916, "end": 2581652}, {"filename": "/assets/surfaces/caves_wormhole.obj", "start": 2581652, "end": 4154150}, {"filename": "/assets/surfaces/cube.obj", "start": 4154150, "end": 4194985}, {"filename": "/assets/surfaces/disk.obj", "start": 4194985, "end": 4227129}, {"filename": "/assets/surfaces/hump.obj", "start": 4227129, "end": 7419664}, {"filename": "/assets/surfaces/icosphere.obj", "start": 7419664, "end": 7981813}, {"filename": "/assets/surfaces/plane.obj", "start": 7981813, "end": 8008870}, {"filename": "/assets/surfaces/spot.obj", "start": 8008870, "end": 8339494}, {"filename": "/assets/surfaces/spot_smooth.obj", "start": 8339494, "end": 9714092}, {"filename": "/assets/surfaces/spot_smoother.obj", "start": 9714092, "end": 15577072}, {"filename": "/assets/surfaces/torus.obj", "start": 15577072, "end": 15698836}, {"filename": "/assets/surfaces/wormhole.obj", "start": 15698836, "end": 17792112}, {"filename": "/assets/textures/amber_crystal.json", "start": 17792112, "end": 17792241}, {"filename": "/assets/textures/brick.json", "start": 17792241, "end": 17792468}, {"filename": "/assets/textures/crust.json", "start": 17792468, "end": 17792835}, {"filename": "/assets/textures/crystal.json", "start": 17792835, "end": 17792920}, {"filename": "/assets/textures/darkEmitter.json", "start": 17792920, "end": 17793020}, {"filename": "/assets/textures/emitter.json", "start": 17793020, "end": 17793105}, {"filename": "/assets/textures/gem.json", "start": 17793105, "end": 17793371}, {"filename": "/assets/textures/gem_amber.json", "start": 17793371, "end": 17793471}, {"filename": "/assets/textures/gem_vein.json", "start": 17793471, "end": 17793594}, {"filename": "/assets/textures/glow_mushroom.json", "start": 17793594, "end": 17793684}, {"filename": "/assets/textures/gold.json", "start": 17793684, "end": 17794230}, {"filename": "/assets/textures/grime_glass.json", "start": 17794230, "end": 17794502}, {"filename": "/assets/textures/lamp.json", "start": 17794502, "end": 17794584}, {"filename": "/assets/textures/laser.json", "start": 17794584, "end": 17794715}, {"filename": "/assets/textures/magma.json", "start": 17794715, "end": 17795026}, {"filename": "/assets/textures/marble.json", "start": 17795026, "end": 17795338}, {"filename": "/assets/textures/mirror.json", "start": 17795338, "end": 17795421}, {"filename": "/assets/textures/mirror_post.json", "start": 17795421, "end": 17795509}, {"filename": "/assets/textures/mushroom_cap.json", "start": 17795509, "end": 17795785}, {"filename": "/assets/textures/obsidian.json", "start": 17795785, "end": 17796322}, {"filename": "/assets/textures/orb.json", "start": 17796322, "end": 17796416}, {"filename": "/assets/textures/player_eye.json", "start": 17796416, "end": 17796732}, {"filename": "/assets/textures/player_skin.json", "start": 17796732, "end": 17797159}, {"filename": "/assets/textures/rock.json", "start": 17797159, "end": 17797674}, {"filename": "/assets/textures/stone_block.json", "start": 17797674, "end": 17798033}, {"filename": "/assets/textures/torch.json", "start": 17798033, "end": 17798116}, {"filename": "/assets/textures/true_mirror.json", "start": 17798116, "end": 17798206}, {"filename": "/assets/textures/wall.json", "start": 17798206, "end": 17798602}, {"filename": "/assets/textures/window_glass.json", "start": 17798602, "end": 17798915}, {"filename": "/wgsl/04128d049603376a.wgsl", "start": 17798915, "end": 17908624}, {"filename": "/wgsl/490571160b3b1b95.wgsl", "start": 17908624, "end": 18009919}, {"filename": "/wgsl/535f11748c8cd082.wgsl", "start": 18009919, "end": 18240746}, {"filename": "/wgsl/5fa9a84f2c4c69db.wgsl", "start": 18240746, "end": 18423424}, {"filename": "/wgsl/62ac0e27b475c8fe.wgsl", "start": 18423424, "end": 18459941}, {"filename": "/wgsl/85dd8ad2eb599510.wgsl", "start": 18459941, "end": 18481444}, {"filename": "/wgsl/865d459f8b6e533e.wgsl", "start": 18481444, "end": 18487122}, {"filename": "/wgsl/936fd29fbc72831f.wgsl", "start": 18487122, "end": 18519933}, {"filename": "/wgsl/992e835014f7991b.wgsl", "start": 18519933, "end": 18743981}, {"filename": "/wgsl/a6a276033d616554.wgsl", "start": 18743981, "end": 18852708}, {"filename": "/wgsl/b79da904a7af8550.wgsl", "start": 18852708, "end": 18938430}, {"filename": "/wgsl/b9be12d33a1ed88d.wgsl", "start": 18938430, "end": 19030154}, {"filename": "/wgsl/e2a6ad102db27959.wgsl", "start": 19030154, "end": 19208684}, {"filename": "/wgsl/f8c86b6eff440f19.wgsl", "start": 19208684, "end": 19413777}], "remote_package_size": 19413777});

  })();
