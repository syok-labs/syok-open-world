(function () {
  var root = document.documentElement;
  var btn = document.getElementById('theme-toggle');
  var saved = null;
  try { saved = localStorage.getItem('syok-ow-theme'); } catch (e) {}
  function apply(t) {
    root.setAttribute('data-theme', t);
    btn.textContent = t === 'dark' ? 'Light theme' : 'Dark theme';
    btn.setAttribute('aria-pressed', String(t === 'light'));
  }
  apply(saved === 'light' ? 'light' : 'dark');
  btn.addEventListener('click', function () {
    var t = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    apply(t);
    try { localStorage.setItem('syok-ow-theme', t); } catch (e) {}
  });
  // Show whether this browser is signed in to Syok AI, after the existing note text (which stays as it is).
  var note = document.getElementById('account-note');
  var bridge = window.SyokOpenWorldBridge;
  if (note && bridge && typeof bridge.signedIn === 'function') {
    var who = document.createElement('span');
    who.id = 'account-state';
    who.appendChild(document.createTextNode(' '));
    if (bridge.signedIn()) {
      who.appendChild(document.createTextNode('Signed in'));
    } else {
      var a = document.createElement('a');
      a.href = bridge.signInUrl();
      a.textContent = 'Sign in to Syok';
      who.appendChild(a);
    }
    note.appendChild(who);
  }
})();
