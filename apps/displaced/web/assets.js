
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
    loadPackage({"files": [{"filename": "/assets/fonts/DejaVuSans.ttf", "start": 0, "end": 759676}, {"filename": "/assets/maps/caves.json", "start": 759676, "end": 760217}, {"filename": "/assets/maps/caves_wormhole.json", "start": 760217, "end": 760938}, {"filename": "/assets/maps/cow.json", "start": 760938, "end": 761852}, {"filename": "/assets/maps/empty.json", "start": 761852, "end": 762056}, {"filename": "/assets/maps/hump.json", "start": 762056, "end": 764667}, {"filename": "/assets/maps/physics_test.json", "start": 764667, "end": 765241}, {"filename": "/assets/maps/plane_flat.json", "start": 765241, "end": 765868}, {"filename": "/assets/maps/plane_surface.json", "start": 765868, "end": 766606}, {"filename": "/assets/maps/sphere_test.json", "start": 766606, "end": 766918}, {"filename": "/assets/maps/story.json", "start": 766918, "end": 768558}, {"filename": "/assets/maps/surface_test.json", "start": 768558, "end": 769053}, {"filename": "/assets/maps/wormhole.json", "start": 769053, "end": 771137}, {"filename": "/assets/objects/ball.svg", "start": 771137, "end": 771641}, {"filename": "/assets/objects/blob.svg", "start": 771641, "end": 771990}, {"filename": "/assets/objects/block.svg", "start": 771990, "end": 772391}, {"filename": "/assets/objects/caves.svg", "start": 772391, "end": 810183}, {"filename": "/assets/objects/cow_shrine.svg", "start": 810183, "end": 812489}, {"filename": "/assets/objects/crate.svg", "start": 812489, "end": 812851}, {"filename": "/assets/objects/door_green.svg", "start": 812851, "end": 813304}, {"filename": "/assets/objects/door_red.svg", "start": 813304, "end": 813755}, {"filename": "/assets/objects/gem_ball.svg", "start": 813755, "end": 814208}, {"filename": "/assets/objects/gold_ball.svg", "start": 814208, "end": 814683}, {"filename": "/assets/objects/lamp.svg", "start": 814683, "end": 815075}, {"filename": "/assets/objects/orb.svg", "start": 815075, "end": 815854}, {"filename": "/assets/objects/panel.svg", "start": 815854, "end": 816272}, {"filename": "/assets/objects/pebble.svg", "start": 816272, "end": 816719}, {"filename": "/assets/objects/physics_arena.svg", "start": 816719, "end": 817573}, {"filename": "/assets/objects/plank.svg", "start": 817573, "end": 817926}, {"filename": "/assets/objects/player.svg", "start": 817926, "end": 830014}, {"filename": "/assets/objects/ruin.svg", "start": 830014, "end": 831465}, {"filename": "/assets/objects/small_marble.svg", "start": 831465, "end": 831950}, {"filename": "/assets/objects/solid.svg", "start": 831950, "end": 832353}, {"filename": "/assets/objects/story_beacon.svg", "start": 832353, "end": 832678}, {"filename": "/assets/objects/story_brazier.svg", "start": 832678, "end": 833169}, {"filename": "/assets/objects/story_caves.svg", "start": 833169, "end": 868217}, {"filename": "/assets/objects/story_facility.svg", "start": 868217, "end": 900645}, {"filename": "/assets/objects/test_triangle.svg", "start": 900645, "end": 901082}, {"filename": "/assets/surfaces/README.md", "start": 901082, "end": 904505}, {"filename": "/assets/surfaces/blub.obj", "start": 904505, "end": 1717170}, {"filename": "/assets/surfaces/bob.obj", "start": 1717170, "end": 2652906}, {"filename": "/assets/surfaces/caves_wormhole.obj", "start": 2652906, "end": 4225404}, {"filename": "/assets/surfaces/cube.obj", "start": 4225404, "end": 4266239}, {"filename": "/assets/surfaces/disk.obj", "start": 4266239, "end": 4298383}, {"filename": "/assets/surfaces/hump.obj", "start": 4298383, "end": 7490918}, {"filename": "/assets/surfaces/icosphere.obj", "start": 7490918, "end": 8053067}, {"filename": "/assets/surfaces/plane.obj", "start": 8053067, "end": 8080124}, {"filename": "/assets/surfaces/spot.obj", "start": 8080124, "end": 8410748}, {"filename": "/assets/surfaces/spot_smooth.obj", "start": 8410748, "end": 9785346}, {"filename": "/assets/surfaces/spot_smoother.obj", "start": 9785346, "end": 15648326}, {"filename": "/assets/surfaces/story_world.obj", "start": 15648326, "end": 19042028}, {"filename": "/assets/surfaces/torus.obj", "start": 19042028, "end": 19163792}, {"filename": "/assets/surfaces/wormhole.obj", "start": 19163792, "end": 21257068}, {"filename": "/assets/textures/amber_crystal.json", "start": 21257068, "end": 21257297}, {"filename": "/assets/textures/beacon_amber.json", "start": 21257297, "end": 21257530}, {"filename": "/assets/textures/beacon_blue.json", "start": 21257530, "end": 21257718}, {"filename": "/assets/textures/beacon_green.json", "start": 21257718, "end": 21257907}, {"filename": "/assets/textures/beacon_red.json", "start": 21257907, "end": 21258093}, {"filename": "/assets/textures/beacon_white.json", "start": 21258093, "end": 21258327}, {"filename": "/assets/textures/brick.json", "start": 21258327, "end": 21258654}, {"filename": "/assets/textures/bronze.json", "start": 21258654, "end": 21259128}, {"filename": "/assets/textures/crust.json", "start": 21259128, "end": 21259594}, {"filename": "/assets/textures/crystal.json", "start": 21259594, "end": 21259780}, {"filename": "/assets/textures/darkEmitter.json", "start": 21259780, "end": 21259979}, {"filename": "/assets/textures/door.json", "start": 21259979, "end": 21260346}, {"filename": "/assets/textures/emitter.json", "start": 21260346, "end": 21260530}, {"filename": "/assets/textures/gem.json", "start": 21260530, "end": 21260897}, {"filename": "/assets/textures/gem_amber.json", "start": 21260897, "end": 21261096}, {"filename": "/assets/textures/gem_vein.json", "start": 21261096, "end": 21261319}, {"filename": "/assets/textures/glow_mushroom.json", "start": 21261319, "end": 21261508}, {"filename": "/assets/textures/gold.json", "start": 21261508, "end": 21262155}, {"filename": "/assets/textures/green_glass.json", "start": 21262155, "end": 21262718}, {"filename": "/assets/textures/grime_glass.json", "start": 21262718, "end": 21263128}, {"filename": "/assets/textures/lab_wall.json", "start": 21263128, "end": 21263524}, {"filename": "/assets/textures/lamp.json", "start": 21263524, "end": 21263706}, {"filename": "/assets/textures/lamp_cool.json", "start": 21263706, "end": 21263937}, {"filename": "/assets/textures/laser.json", "start": 21263937, "end": 21264168}, {"filename": "/assets/textures/magma.json", "start": 21264168, "end": 21264576}, {"filename": "/assets/textures/marble.json", "start": 21264576, "end": 21264990}, {"filename": "/assets/textures/mirror.json", "start": 21264990, "end": 21265174}, {"filename": "/assets/textures/mirror_post.json", "start": 21265174, "end": 21265362}, {"filename": "/assets/textures/mushroom_cap.json", "start": 21265362, "end": 21265737}, {"filename": "/assets/textures/obsidian.json", "start": 21265737, "end": 21266374}, {"filename": "/assets/textures/orb.json", "start": 21266374, "end": 21266567}, {"filename": "/assets/textures/plaster_warm.json", "start": 21266567, "end": 21267029}, {"filename": "/assets/textures/player_eye.json", "start": 21267029, "end": 21267482}, {"filename": "/assets/textures/player_skin.json", "start": 21267482, "end": 21268047}, {"filename": "/assets/textures/red_glass.json", "start": 21268047, "end": 21268608}, {"filename": "/assets/textures/rock.json", "start": 21268608, "end": 21269223}, {"filename": "/assets/textures/stone_block.json", "start": 21269223, "end": 21269684}, {"filename": "/assets/textures/tile_teal.json", "start": 21269684, "end": 21270350}, {"filename": "/assets/textures/torch.json", "start": 21270350, "end": 21270532}, {"filename": "/assets/textures/true_mirror.json", "start": 21270532, "end": 21270724}, {"filename": "/assets/textures/wall.json", "start": 21270724, "end": 21271220}, {"filename": "/assets/textures/window_glass.json", "start": 21271220, "end": 21271673}, {"filename": "/wgsl/03796800ceeba2c8.wgsl", "start": 21271673, "end": 21310897}, {"filename": "/wgsl/2b2a6db2b3e7dc29.wgsl", "start": 21310897, "end": 21496470}, {"filename": "/wgsl/43c6f56302070904.wgsl", "start": 21496470, "end": 21733189}, {"filename": "/wgsl/580f46c582f97c35.wgsl", "start": 21733189, "end": 21767180}, {"filename": "/wgsl/5812c0fb0173f736.wgsl", "start": 21767180, "end": 21791792}, {"filename": "/wgsl/6d7c8a44cdb78c69.wgsl", "start": 21791792, "end": 22018650}, {"filename": "/wgsl/78cd5658d30c0808.wgsl", "start": 22018650, "end": 22026826}, {"filename": "/wgsl/9f0b3692a464a95f.wgsl", "start": 22026826, "end": 22118847}, {"filename": "/wgsl/c8a3f39f5dd3ff72.wgsl", "start": 22118847, "end": 22228778}, {"filename": "/wgsl/d78b19e27b2dc837.wgsl", "start": 22228778, "end": 22335522}, {"filename": "/wgsl/dbb5f4f6750dbf53.wgsl", "start": 22335522, "end": 22514164}, {"filename": "/wgsl/dc6b13fcf2267213.wgsl", "start": 22514164, "end": 22720275}, {"filename": "/wgsl/f3c972d19fc1f79c.wgsl", "start": 22720275, "end": 22832959}, {"filename": "/wgsl/ff0e05b3794dbc76.wgsl", "start": 22832959, "end": 22918978}], "remote_package_size": 22918978});

  })();
