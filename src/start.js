/*
 * Runs before the game: can this browser play it, and is it a phone? Then download with a
 * loading bar and start. A classic script in old syntax, so that old browsers can still read it
 * and show the message. Nothing large is fetched before the checks have passed.
 */
(function () {
  'use strict';
  var DOWNLOAD_SHARE = 0.6; // of the bar; the rest is building the city
  var status = document.getElementById('overlay-status');
  var bar = document.getElementById('loading');
  var fill = document.getElementById('loading-bar');

  function progress(share) {
    var percent = Math.round(share * 100);
    fill.style.transform = 'scaleX(' + share + ')';
    bar.setAttribute('aria-valuenow', percent);
    return percent;
  }

  function message(title, text, button, action) {
    bar.hidden = true;
    status.textContent = title;
    var panel = status.parentNode;
    var old = document.getElementById('start-message');
    if (old) panel.removeChild(old);
    var box = document.createElement('div');
    box.id = 'start-message';
    var paragraph = document.createElement('p');
    paragraph.className = 'message';
    paragraph.appendChild(document.createTextNode(text));
    box.appendChild(paragraph);
    if (button) {
      var element = document.createElement('button');
      element.type = 'button';
      element.appendChild(document.createTextNode(button));
      element.onclick = function () {
        panel.removeChild(box);
        action();
      };
      box.appendChild(element);
    }
    panel.appendChild(box);
  }

  /** Touch, and nothing precise to point with. A laptop with a touch screen has a touchpad too. */
  function isTouchOnly() {
    var touch = navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
    return touch && !(window.matchMedia && window.matchMedia('(any-pointer: fine)').matches);
  }

  function isModern() {
    return typeof WebAssembly === 'object' && typeof window.fetch === 'function' && typeof Promise === 'function' &&
      typeof HTMLScriptElement.supports === 'function' && HTMLScriptElement.supports('importmap');
  }

  function hasGraphics() {
    try {
      var gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return false;
      var lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext(); // browsers allow only a few at a time
      return true;
    } catch (error) {
      return false;
    }
  }

  function failed(error) {
    stopped = true;
    if (window.console) console.error(error);
    message('Could not start the game', 'Part of the game failed to load. Check your connection and try again.', 'Try again', function () {
      location.reload();
    });
  }

  var stopped = false; // Ignore late preload events once building starts or loading fails.
  function download() {
    var sizes = JSON.parse(document.getElementById('file-sizes').textContent);
    window.gameLoader.entry = JSON.parse(document.querySelector('script[type="importmap"]').textContent).imports['./src/main.js'];
    var files = Object.keys(sizes);
    var total = 0;
    var loaded = 0;

    files.forEach(function (file) { total += sizes[file]; });
    bar.hidden = false;

    function add(bytes) {
      if (stopped) return;
      loaded += bytes;
      var share = Math.min(1, loaded / total);
      progress(share * DOWNLOAD_SHARE);
      status.textContent = 'Loading the game… ' + Math.round(share * 100) + '%';
    }

    // Populate the module map directly. A separate fetch pass downloads the graph
    // twice on no-store servers. Older browsers can load the entry on its own.
    function preload(file) {
      var link = document.createElement('link');
      link.rel = 'modulepreload';
      link.href = file;
      link.onload = function () { add(sizes[file]); };
      document.head.appendChild(link);
    }

    add(0);
    var rel = document.createElement('link').relList;
    if (rel && rel.supports && rel.supports('modulepreload')) files.forEach(preload);
    var script = document.createElement('script');
    script.type = 'module';
    // Keep import() inside the module so old browsers can still parse this loader.
    // The import map selects the stamped entry. The promise also catches syntax
    // and evaluation errors that do not fire a script element's error event.
    script.textContent = 'import(window.gameLoader.entry).catch(window.gameLoader.failed);';
    document.body.appendChild(script);
  }

  function start() {
    if (!isModern()) {
      message('This browser is too old', 'The game needs a newer browser. Update this one, or open the page in another browser on a computer.');
    } else if (!hasGraphics()) {
      message('3D graphics are not available',
        'The game needs WebGL 2. Turn on hardware acceleration in the browser settings, update the graphics driver, or try another browser.');
    } else download();
  }

  /** The game reports back here while it builds the city. */
  window.gameLoader = {
    phone: isTouchOnly(), // touch controls, and nothing heavier than a phone can take
    failed: failed,
    building: function (share) {
      if (!stopped) status.textContent = 'Building the city…';
      stopped = true;
      progress(DOWNLOAD_SHARE + share * (1 - DOWNLOAD_SHARE));
    },
    finished: function () { bar.hidden = true; }
  };

  if (window.gameLoader.phone) document.body.setAttribute('data-phone', '');
  start();
})();
