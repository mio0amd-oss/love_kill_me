(function (global) {
  "use strict";

  const Utils = {};

  Utils.$ = function (sel, root) { return (root || document).querySelector(sel); };
  Utils.$$ = function (sel, root) { return Array.from((root || document).querySelectorAll(sel)); };

  Utils.formatTime = function (sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    const pad = (n) => (n < 10 ? "0" + n : "" + n);
    if (h > 0) return h + ":" + pad(m) + ":" + pad(s);
    return pad(m) + ":" + pad(s);
  };

  Utils.escapeHtml = function (v) {
    return String(v == null ? "" : v).replace(/[&<>'"]/g, function (ch) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[ch];
    });
  };

  Utils.isValidUrl = function (value) {
    try {
      const u = new URL(value.trim());
      return u.protocol === "http:" || u.protocol === "https:";
    } catch (e) {
      return false;
    }
  };

  Utils.extOf = function (url) {
    try {
      const u = new URL(url);
      const path = u.pathname.toLowerCase();
      const m = path.match(/\.([a-z0-9]{2,5})(?:$|\?)/);
      return m ? m[1] : "";
    } catch (e) {
      const m = String(url).toLowerCase().match(/\.([a-z0-9]{2,5})(?:$|\?)/);
      return m ? m[1] : "";
    }
  };

  Utils.loadScript = function (src) {
    return new Promise(function (resolve, reject) {
      if (document.querySelector('script[data-src="' + src + '"]')) {
        // already loading/loaded
        const existing = document.querySelector('script[data-src="' + src + '"]');
        if (existing.dataset.loaded === "1") return resolve();
        existing.addEventListener("load", function () { resolve(); });
        existing.addEventListener("error", function () { reject(new Error("script load failed: " + src)); });
        return;
      }
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.dataset.src = src;
      s.onload = function () { s.dataset.loaded = "1"; resolve(); };
      s.onerror = function () { reject(new Error("script load failed: " + src)); };
      document.head.appendChild(s);
    });
  };

  Utils.loadCss = function (href) {
    if (document.querySelector('link[data-href="' + href + '"]')) return;
    const l = document.createElement("link");
    l.rel = "stylesheet";
    l.href = href;
    l.dataset.href = href;
    document.head.appendChild(l);
  };

  Utils.debounce = function (fn, wait) {
    let t;
    return function () {
      const ctx = this, args = arguments;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(ctx, args); }, wait);
    };
  };

  Utils.uid = function () { return "id_" + Math.random().toString(36).slice(2, 10); };

  global.Utils = Utils;
})(window);