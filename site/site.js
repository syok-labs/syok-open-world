(function () {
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
      a.setAttribute('data-tip', 'Opens the Syok sign-in page.');
      who.appendChild(a);
    }
    note.appendChild(who);
  }
})();
