// What this browser offers the GPU ray tracer: WebGPU (its adapter and the
// limits the tracer needs: 6 storage buffers in a pass after merging, 64-wide
// workgroups with shared memory), WebGL2, threads, and which ray tracer runs
// (CPU or WebGPU). Shown under the top buttons while Debug is on.
(function () {
  'use strict';
  const box = document.createElement('div');
  box.id = 'gpuinfo';
  box.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:6;display:none;max-width:60vw;' +
    'font:11px ui-monospace,monospace;color:#9fb0c8;background:rgba(10,12,18,.8);padding:6px 8px;' +
    'border-radius:6px;white-space:pre-wrap;pointer-events:none';
  const lines = [];
  let last = ''; // which ray tracer runs (below), the last line
  const show = () => { box.textContent = lines.concat(last ? [last] : []).join('\n'); };
  const put = s => { lines.push(s); show(); };
  document.addEventListener('DOMContentLoaded', () => document.body.appendChild(box));
  put('threads: ' + (typeof SharedArrayBuffer !== 'undefined' && self.crossOriginIsolated ? 'yes' : 'no') +
      ', cores ' + (navigator.hardwareConcurrency || '?'));
  // JIT: GrapheneOS can turn JavaScript JIT off for an app's WebView (Settings > Apps > the app),
  // and then WebAssembly runs in an interpreter, many times slower. A tiny WebAssembly loop tells:
  // 20 million rounds take some 20-60 ms compiled, a second or more interpreted.
  try {
    const bytes = new Uint8Array([0,0x61,0x73,0x6d,1,0,0,0, 1,6,1,0x60,1,0x7f,1,0x7f, 3,2,1,0, 7,5,1,1,0x66,0,0,
      0x0a,0x23,1,0x21, 1,1,0x7f, 2,0x40, 3,0x40, 0x20,0,0x45,0x0d,1, 0x20,1,0x20,0,0x6a,0x21,1,
      0x20,0,0x41,1,0x6b,0x21,0, 0x0c,0, 0x0b,0x0b, 0x20,1,0x0b]); // f(n): the sum n + (n-1) + ... + 1
    const f = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.f;
    f(1000);
    const t0 = performance.now();
    f(2e7);
    const ms = performance.now() - t0;
    window.__wasmProbeMs = ms;
    put('JIT: ' + (ms < 250 ? 'on' : 'OFF? WebAssembly looks interpreted: allow JavaScript JIT for this app ' +
        '(Android Settings > Apps > Displaced)') + ' (' + ms.toFixed(0) + ' ms probe)');
  } catch (e) { put('JIT: probe failed ' + e.message); }
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    put('WebGL2: ' + (gl ? 'yes' : 'no'));
  } catch (e) { put('WebGL2: error ' + e.message); }
  if (!navigator.gpu) put('WebGPU: no (navigator.gpu missing)');
  else navigator.gpu.requestAdapter().then(a => {
    if (!a) { put('WebGPU: no adapter'); return; }
    const i = a.info || {};
    const L = a.limits;
    put('WebGPU: yes, ' + [i.vendor, i.architecture, i.device, i.description].filter(Boolean).join(' ') +
        (a.isFallbackAdapter ? ' (fallback)' : ''));
    put('  storage buffers/stage ' + L.maxStorageBuffersPerShaderStage +
        ', buffer ' + Math.round(L.maxStorageBufferBindingSize / 1048576) + ' MB' +
        ', workgroup mem ' + L.maxComputeWorkgroupStorageSize +
        ', invocations ' + L.maxComputeInvocationsPerWorkgroup);
    put('  features: ' + [...a.features].join(' '));
  }).catch(e => put('WebGPU: error ' + e.message));
  // Which ray tracer runs: the game's WebGPU compute counts its dispatches and reads each
  // frame (Module.webgpuStats, platform/webgpu_compute.js); none in a frame: the CPU traced.
  const tracer = () => {
    const st = window.Module && Module.webgpuStats;
    let t;
    if (!window.Module || !Module.webgpuDevice) t = 'CPU (no WebGPU device: ' + (window.__webgpuStatus || '?') + ')';
    else if (!st) t = 'CPU (WebGPU not taken up)';
    else if (st.failed) t = 'CPU (WebGPU failed, see the console)';
    else if (st.dispatches > 0) t = 'WebGPU (' + st.dispatches + ' dispatches a frame, ' + st.waitMs.toFixed(1) + ' ms waiting)';
    else t = 'CPU (WebGPU ready)';
    // Without threads the CPU ray tracer also runs in trace workers (index.html; Module.traceStatus
    // from the engine's lockstep: those in step trace a share of the columns).
    const tw = window.Module && Module.traceWorkers;
    if (tw && t.startsWith('CPU')) {
      const s = Module.traceStatus || {live: 0, loading: tw.length};
      t += ', with ' + s.live + ' of ' + tw.length + ' trace workers' + (s.loading ? ' (' + s.loading + ' loading)' : '');
    }
    last = 'ray tracer: ' + t;
    show();
  };
  // Debug (G) shows it.
  let on = false, timer = 0;
  window.addEventListener('keydown', e => {
    if (e.code === 'KeyG') {
      on = !on;
      box.style.display = on ? 'block' : 'none';
      clearInterval(timer);
      if (on) { tracer(); timer = setInterval(tracer, 500); }
    }
  });
})();
