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
