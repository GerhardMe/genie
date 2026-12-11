// What this browser offers a GPU port: WebGPU (its adapter and the limits the
// ray tracer needs: 14 storage buffers in a pass, 64-wide workgroups with
// shared memory), WebGL2, and threads. Shown under the top buttons while
// Debug is on, so the phone can tell what a port could use.
(function () {
  'use strict';
  const box = document.createElement('div');
  box.id = 'gpuinfo';
  box.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:6;display:none;max-width:60vw;' +
    'font:11px ui-monospace,monospace;color:#9fb0c8;background:rgba(10,12,18,.8);padding:6px 8px;' +
    'border-radius:6px;white-space:pre-wrap;pointer-events:none';
  const lines = [];
  const put = s => { lines.push(s); box.textContent = lines.join('\n'); };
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
  // Debug (G) shows it.
  let on = false;
  window.addEventListener('keydown', e => {
    if (e.code === 'KeyG') { on = !on; box.style.display = on ? 'block' : 'none'; }
  });
})();
