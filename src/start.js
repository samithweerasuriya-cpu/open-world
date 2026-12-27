/*
 * Runs before the game: is this a device and a browser that can play it? Then download with a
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
    if (window.console) console.error(error);
    message('Download failed', 'Part of the game could not be downloaded. Check your connection and try again.', 'Try again', function () {
      location.reload();
    });
  }

  function download() {
    var sizes = JSON.parse(document.getElementById('file-sizes').textContent);
    var main = JSON.parse(document.querySelector('script[type="importmap"]').textContent).imports['./src/main.js'];
    var files = Object.keys(sizes);
    var total = 0;
    var loaded = 0;
    var stopped = false; // one file failed: the others must not write over the message
    files.forEach(function (file) { total += sizes[file]; });
    bar.hidden = false;

    function add(bytes) {
      if (stopped) return;
      loaded += bytes;
      var share = Math.min(1, loaded / total);
      progress(share * DOWNLOAD_SHARE);
      status.textContent = 'Loading the game… ' + Math.round(share * 100) + '%';
    }

    // Read to the end so the browser keeps the file; the modules then come from its cache.
    function get(file) {
      return fetch(file).then(function (response) {
        if (!response.ok) throw new Error(file + ': ' + response.status);
        if (!response.body) return response.arrayBuffer().then(function (data) { add(data.byteLength); });
        var reader = response.body.getReader();
        function next() {
          return reader.read().then(function (part) {
            if (part.done) return undefined;
            add(part.value.length);
            return next();
          });
        }
        return next();
      });
    }

    add(0);
    Promise.all(files.map(get)).then(function () {
      status.textContent = 'Building the city…';
      var script = document.createElement('script');
      script.type = 'module';
      script.src = main;
      script.onerror = function () { failed(new Error('Could not load ' + main)); };
      document.body.appendChild(script);
    }).catch(function (error) {
      stopped = true;
      failed(error);
    });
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
    building: function (share) { progress(DOWNLOAD_SHARE + share * (1 - DOWNLOAD_SHARE)); },
    finished: function () { bar.hidden = true; }
  };

  if (isTouchOnly()) {
    message('A computer is needed', 'This game does not have touch controls yet. Please open it on a computer with a keyboard and mouse.',
      'I have a keyboard and mouse', start);
  } else start();
})();
