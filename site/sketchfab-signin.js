// Where Sketchfab sends the person back after signing in (docs/sketchfab.md). It takes what came after "#", wipes it from the address at once,
// and hands it to the open Syok Open World tab over a channel only this site's own pages can hear. Nothing is kept or sent from here.
(function () {
  var came = location.hash || location.search;
  history.replaceState(null, '', location.pathname);
  var status = document.getElementById('signin-status');
  var again = 'This did not reach Syok Open World. Keep it open, press Connect Sketchfab again. You can close this window.';
  if (!came || !('BroadcastChannel' in window)) { status.textContent = again; return; }
  var channel = new BroadcastChannel('syok-sketchfab-signin');
  var late = setTimeout(function () { status.textContent = again; }, 4000);
  channel.onmessage = function (e) {
    if (!e.data || e.data.type !== 'answered') return;
    clearTimeout(late); channel.close();
    status.textContent = (e.data.ok ? 'Sketchfab is connected.' : 'Sketchfab did not connect. Go back and try again.') + ' You can close this window.';
    if (e.data.ok) window.close();
  };
  channel.postMessage({ type: 'returned', fragment: came });
})();
