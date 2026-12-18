// WebGL context-loss guard. Safari (and phones) drop a page's WebGL context when the GPU is
// under memory pressure, the tab was in the background, or the system switches graphics cards.
// three.js rebuilds its state when the browser restores the context, but the canvas stays
// black until then, and Safari sometimes never restores it. This shows a short notice while
// the context is gone, lets the game rebuild what three.js cannot (render-target textures
// such as PMREM environment maps), and offers a reload if the browser gives up.
//   guardContext(renderer.domElement, { onRestore: () => rebuildEnvMaps() });

export function guardContext(canvas, { onRestore = null, reloadAfter = 4000 } = {}) {
  if (!canvas || canvas.__glGuard) return;
  canvas.__glGuard = true;
  let note = null, timer = 0;
  const show = (html) => {
    if (!note) {
      note = document.createElement('div');
      note.setAttribute('role', 'status');
      note.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:9999;' +
        'background:rgba(10,14,30,.92);color:#fff;font:600 18px system-ui,sans-serif;padding:18px 24px;' +
        'border-radius:14px;text-align:center;box-shadow:0 10px 40px rgba(0,0,0,.5);max-width:80vw';
      document.body.appendChild(note);
    }
    note.innerHTML = html;
    const b = note.querySelector('button');
    if (b) b.addEventListener('click', () => location.reload());
  };
  const hide = () => { if (note) { note.remove(); note = null; } clearTimeout(timer); };
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault(); // tells the browser we want the context back
    console.warn('WebGL context lost');
    show('Graphics reset by the browser, restoring…');
    clearTimeout(timer);
    timer = setTimeout(() => show('The browser turned off graphics for this tab.<br><br>' +
      '<button style="font:inherit;padding:8px 18px;border-radius:10px;border:0;background:#ffd43b;color:#111;cursor:pointer">Reload</button>'), reloadAfter);
  }, false);
  canvas.addEventListener('webglcontextrestored', () => {
    console.warn('WebGL context restored');
    hide();
    try { if (onRestore) onRestore(); } catch (err) { console.error(err); }
  }, false);
}
