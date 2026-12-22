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
})();
