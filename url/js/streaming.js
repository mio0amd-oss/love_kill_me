(function (global) {
  "use strict";

  const Streaming = {};

  async function ensureHls() {
    if (global.Hls) return;
    await Utils.loadScript("libraries/hls.min.js");
    if (!global.Hls) throw new Error("HLS library failed to load");
  }

  async function ensureShaka() {
    if (global.shaka) return;
    await Utils.loadScript("libraries/shaka-player.compiled.js");
    if (!global.shaka) throw new Error("Shaka library failed to load");
    try { global.shaka.polyfill.installAll(); } catch (e) {}
  }

  async function fetchSnippet(url) {
    try {
      const res = await fetch(url, { method: "HEAD", mode: "cors", cache: "no-store" });
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (ct) return { contentType: ct, text: "" };
    } catch (e) {}
    try {
      const controller = new AbortController();
      const to = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(url, {
        method: "GET",
        mode: "cors",
        cache: "no-store",
        headers: { Range: "bytes=0-2047" },
        signal: controller.signal
      });
      clearTimeout(to);
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      const text = await res.text();
      return { contentType: ct, text: text.slice(0, 2048) };
    } catch (e) {
      return { contentType: "", text: "" };
    }
  }

  async function detectType(url) {
    const ext = Utils.extOf(url);
    if (ext === "m3u8") return "hls";
    if (ext === "mpd") return "dash";
    if (["mp4", "m4v", "webm", "ogg", "ogv", "mov", "mkv", "m4a", "mp3"].includes(ext)) return "native";

    const info = await fetchSnippet(url);
    const ct = info.contentType;
    const t = info.text.toLowerCase();
    if (ct.includes("mpegurl") || ct.includes("m3u8") || t.includes("#extm3u")) return "hls";
    if (ct.includes("dash+xml") || ct.includes("mpd") || t.includes("<mpd")) return "dash";
    if (ct.startsWith("video/") || ct.startsWith("audio/")) return "native";
    // last resort: try native
    return "native";
  }

  function makeController(video, engine, extras) {
    return Object.assign({
      engine: engine,
      destroy: function () {},
      setQuality: function () {},
      setAudio: function () {},
      getQualities: function () { return []; },
      getAudioTracks: function () { return []; }
    }, extras || {});
  }

  async function play(video, url, opts) {
    opts = opts || {};
    const onStatus = opts.onStatus || function () {};
    const onError = opts.onError || function () {};
    const onQualities = opts.onQualities || function () {};
    const onAudioTracks = opts.onAudioTracks || function () {};
    const onBuffering = opts.onBuffering || function () {};

    const type = await detectType(url);
    onStatus("نوع رسانه: " + type);

    if (type === "hls") {
      try { await ensureHls(); } catch (e) { onError("بارگذاری کتابخانه HLS ناموفق بود."); throw e; }
      if (!global.Hls || !global.Hls.isSupported()) {
        // fallback native
        video.src = url;
        video.load();
        return makeController(video, "native-hls", {
          engine: "native",
          destroy: function () { video.removeAttribute("src"); video.load(); }
        });
      }
      const Hls = global.Hls;
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        backBufferLength: 60,
        maxBufferLength: 60,
        maxMaxBufferLength: 120,
        startLevel: -1
      });
      let qualities = [];
      let audioTracks = [];

      hls.loadSource(url);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, function (event, data) {
        qualities = (hls.levels || []).map(function (l, i) {
          return { index: i, label: (l.height ? l.height + "p" : "کیفیت " + (i + 1)), height: l.height || 0, bitrate: l.bitrate || 0 };
        }).sort(function (a, b) { return (b.height - a.height) || (b.bitrate - a.bitrate); });
        // حذف کیفیت‌های تکراری با همان ارتفاع (فقط بالاترین بیت‌ریت هر ارتفاع می‌ماند)
        const seenHeights = {};
        qualities = qualities.filter(function (q) {
          if (!q.height) return true;
          if (seenHeights[q.height]) return false;
          seenHeights[q.height] = true;
          return true;
        });
        if (!qualities.length) qualities = [{ index: "auto", label: "خودکار", height: 0, bitrate: 0 }];
        else qualities.unshift({ index: "auto", label: "خودکار", height: 0, bitrate: 0 });
        audioTracks = (hls.audioTracks || []).map(function (t, i) {
          return { index: i, label: t.name || t.lang || ("صوت " + (i + 1)), lang: t.lang };
        });
        onQualities(qualities);
        onAudioTracks(audioTracks);
        onStatus("مانیفست HLS بارگذاری شد.");
        video.play().catch(function () {});
      });

      hls.on(Hls.Events.LEVEL_SWITCHED, function (event, data) {
        onStatus("کیفیت: " + (hls.levels && hls.levels[data.level] ? hls.levels[data.level].height + "p" : "خودکار"));
      });

      hls.on(Hls.Events.ERROR, function (event, data) {
        if (data && data.fatal) {
          let msg = "خطای پخش HLS.";
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) msg = "خطای شبکه در پخش HLS. تلاش برای بازیابی...";
          else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) msg = "خطای رسانه در HLS. تلاش برای بازیابی...";
          onError(msg);
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            try { hls.startLoad(); } catch (e) {}
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
            try { hls.recoverMediaError(); } catch (e) {}
          } else {
            destroy();
          }
        }
      });

      function destroy() {
        try { hls.destroy(); } catch (e) {}
        try { video.removeAttribute("src"); video.load(); } catch (e) {}
      }

      const controller = {
        engine: "hls",
        destroy: destroy,
        setQuality: function (index) {
          if (index === -1 || index === "auto") hls.currentLevel = -1;
          else hls.currentLevel = parseInt(index, 10);
        },
        setAudio: function (index) {
          hls.audioTrack = parseInt(index, 10);
        },
        getQualities: function () { return qualities; },
        getAudioTracks: function () { return audioTracks; }
      };
      // buffering events
      video.addEventListener("waiting", function () { onBuffering(true); });
      video.addEventListener("playing", function () { onBuffering(false); });
      video.addEventListener("canplay", function () { onBuffering(false); });
      return controller;
    }

    if (type === "dash") {
      try { await ensureShaka(); } catch (e) { onError("بارگذاری کتابخانه DASH ناموفق بود."); throw e; }
      const shaka = global.shaka;
      if (!shaka || !shaka.Player || !shaka.Player.isBrowserSupported()) {
        video.src = url;
        video.load();
        return makeController(video, "native", {
          engine: "native",
          destroy: function () { video.removeAttribute("src"); video.load(); }
        });
      }
      const player = new shaka.Player(video);
      let qualities = [];
      let audioTracks = [];

      player.addEventListener("error", function (event) {
        const e = event.detail || {};
        onError("خطای DASH: " + (e.message || e.code || "نامشخص"));
      });

      try {
        await player.load(url);
      } catch (e) {
        onError("بارگذاری DASH ناموفق: " + (e && e.message ? e.message : e));
        try { player.destroy(); } catch (x) {}
        throw e;
      }

      function refreshTracks() {
        const variants = player.getVariantTracks() || [];
        const seen = {};
        qualities = [];
        variants.forEach(function (v) {
          if (v.type !== "video" && !v.height) return;
          const key = (v.height || 0) + "_" + (v.bandwidth || 0);
          if (seen[key]) return;
          seen[key] = true;
        });
        // build unique by height
        const byHeight = {};
        variants.forEach(function (v) {
          if (!v.height) return;
          if (!byHeight[v.height] || (v.bandwidth || 0) > (byHeight[v.height].bandwidth || 0)) {
            byHeight[v.height] = v;
          }
        });
        qualities = Object.keys(byHeight).map(function (h) {
          return { index: h, label: h + "p", height: +h, track: byHeight[h] };
        }).sort(function (a, b) { return b.height - a.height; });
        if (!qualities.length) qualities = [{ index: "auto", label: "خودکار", height: 0, track: null }];
        else qualities.unshift({ index: "auto", label: "خودکار", height: 0, track: null });
        onQualities(qualities);

        const langs = player.getAudioLanguages ? player.getAudioLanguages() : [];
        audioTracks = (langs.length ? langs : [""]).map(function (l, i) {
          return { index: i, label: l || ("صوت " + (i + 1)), lang: l };
        });
        onAudioTracks(audioTracks);
      }
      refreshTracks();

      video.addEventListener("waiting", function () { onBuffering(true); });
      video.addEventListener("playing", function () { onBuffering(false); });
      video.addEventListener("canplay", function () { onBuffering(false); });

      const controller = {
        engine: "dash",
        destroy: function () {
          try { player.destroy(); } catch (e) {}
          try { video.removeAttribute("src"); video.load(); } catch (e) {}
        },
        setQuality: function (index) {
          if (index === -1 || index === "auto") {
            player.configure("abr.enabled", true);
            return;
          }
          const q = qualities.find(function (x) { return String(x.index) === String(index); });
          if (!q || !q.track) return;
          player.configure("abr.enabled", false);
          try { player.selectVariantTrack(q.track, true); } catch (e) {}
        },
        setAudio: function (index) {
          const at = audioTracks[index];
          if (at && at.lang) {
            try { player.selectAudioLanguage(at.lang); } catch (e) {}
          }
        },
        getQualities: function () { return qualities; },
        getAudioTracks: function () { return audioTracks; }
      };
      onStatus("مانیفست DASH بارگذاری شد.");
      return controller;
    }

    // native
    video.src = url;
    video.load();
    video.addEventListener("error", function () {
      const err = video.error;
      let msg = "خطای پخش رسانه.";
      if (err) {
        if (err.code === 1) msg = "بارگذاری لغو شد.";
        else if (err.code === 2) msg = "خطای شبکه.";
        else if (err.code === 3) msg = "خطای رمزگشایی (کدک پشتیبانی نمی‌شود).";
        else if (err.code === 4) msg = "فرمت پشتیبانی نمی‌شود یا منبع نامعتبر است.";
      }
      onError(msg);
    });
    video.addEventListener("waiting", function () { onBuffering(true); });
    video.addEventListener("playing", function () { onBuffering(false); });
    video.addEventListener("canplay", function () { onBuffering(false); });

    return makeController(video, "native", {
      engine: "native",
      destroy: function () { video.removeAttribute("src"); video.load(); },
      setQuality: function () {},
      setAudio: function () {},
      getQualities: function () { return [{ index: -1, label: "خودکار", height: 0 }]; },
      getAudioTracks: function () { return []; }
    });
  }

  Streaming.detectType = detectType;
  Streaming.play = play;
  global.Streaming = Streaming;
})(window);