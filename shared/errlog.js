// Hub side of the error recorder (the recording itself is part 7 of shared/safety.js).
//   <script src="shared/errlog.js"></script>  +  <button id="errchip" hidden> + <div id="errnote" hidden>
// When this device has saved error notes, a ⚠ chip appears in the hub's top bar. One tap copies
// a plain-text report to the clipboard to paste into a message, and a short note says so. Nothing
// is sent by this page. The chip turns into ✓; tapping that forgets the notes. window.ErrLog.report() returns the
// same text (handy in a console or a test).
(function () {
  const KEY = 'bbp.errlog.v1';
  const read = () => {
    try { const l = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(l) ? l.filter((o) => o && o.m) : []; }
    catch (e) { return []; }
  };
  const when = (t) => { try { return new Date(t).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'; } catch (e) { return '?'; } };
  const report = () => {
    const list = read();
    const head = [
      'Game Night error report (' + list.length + (list.length === 1 ? ' problem)' : ' problems)'),
      'Device: ' + navigator.userAgent,
      'Screen: ' + innerWidth + 'x' + innerHeight + (navigator.maxTouchPoints ? ', touch' : '') + (navigator.standalone || matchMedia('(display-mode: standalone)').matches ? ', Home Screen app' : ''),
      '',
    ];
    const body = list.slice().reverse().map((o, i) => [
      (i + 1) + '. ' + when(o.t) + '  ' + o.p + '  (' + o.k + (o.n > 1 ? ', ' + o.n + ' times' : '') + ', window ' + o.v + ')',
      '   ' + o.m + (o.at ? '  at ' + o.at : ''),
      o.s ? o.s.split('\n').map((l) => '     ' + l.trim()).join('\n') : null,
    ].filter(Boolean).join('\n'));
    return head.concat(body).join('\n');
  };
  const copy = async (text) => {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* older Safari, or no permission */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-999px;top:0;font-size:16px';
      document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
      const ok = document.execCommand('copy'); ta.remove(); return ok;
    } catch (e) { return false; }
  };
  const clear = () => { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } };
  window.ErrLog = { read, report, copy, clear };

  const chip = document.getElementById('errchip'), noteEl = document.getElementById('errnote');
  if (!chip) return;
  let copied = false, hideT = 0;
  const say = (text) => {
    if (!noteEl) return;
    clearTimeout(hideT);
    noteEl.textContent = text; noteEl.hidden = !text;
    if (text) hideT = setTimeout(() => { noteEl.hidden = true; }, 7000);
  };
  const paint = () => {
    const n = read().length;
    chip.hidden = !n;
    if (!n) { copied = false; return; }
    chip.textContent = copied ? '✓' : '⚠';
    const what = n + (n === 1 ? ' problem' : ' problems');
    chip.title = copied ? 'Forget the saved problems on this device' : what + ' saved on this device. Tap to copy a report to paste into a message. Nothing is sent by itself.';
    chip.setAttribute('aria-label', copied ? 'Clear saved problems' : 'Copy error report, ' + what);
  };
  chip.addEventListener('click', async () => {
    if (copied) { clear(); paint(); say('Saved problems cleared.'); return; }
    const n = read().length;
    copied = await copy(report());
    paint();
    say(copied ? 'Copied ' + n + (n === 1 ? ' problem' : ' problems') + '. Paste it to Claude. Tap ✓ to clear.' : 'Could not copy. Tap ⚠ to try again.');
  });
  window.addEventListener('gn-errlog', () => { copied = false; paint(); });
  window.addEventListener('pageshow', paint);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') paint(); });
  paint();
})();
