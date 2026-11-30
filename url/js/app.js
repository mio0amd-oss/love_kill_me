(function () {
  "use strict";

  const $ = Utils.$;

  const els = {
    urlInput: $("#urlInput"),
    playBtn: $("#playBtn"),
    videoFile: $("#videoFile"),
    playerWrap: $("#playerWrap"),
    video: $("#video"),
    bigPlayBtn: $("#bigPlayBtn"),
    spinner: $("#spinner"),
    controls: $("#controls"),
    progress: $("#progress"),
    buffered: $("#bufferedBar"),
    played: $("#playedBar"),
    progressThumb: $("#progressThumb"),
    time: $("#timeDisplay"),
    playPauseBtn: $("#playPauseBtn"),
    seekBackBtn: $("#seekBackBtn"),
    seekFwdBtn: $("#seekFwdBtn"),
    muteBtn: $("#muteBtn"),
    volume: $("#volumeRange"),
    fullscreenBtn: $("#fullscreenBtn"),
    speed: $("#speedSelect"),
    quality: $("#qualitySelect"),
    audioTrack: $("#audioTrackSelect"),
    ccBtn: $("#ccBtn"),
    subtitleSelect: $("#subtitleSelect"),
    subtitleUrl: $("#subtitleUrl"),
    subtitleFile: $("#subtitleFile"),
    addSubtitleBtn: $("#addSubtitleBtn"),
    removeSubtitleBtn: $("#removeSubtitleBtn"),
    subFontSize: $("#subFontSize"),
    subColor: $("#subColor"),
    subBgColor: $("#subBgColor"),
    subBgOpacity: $("#subBgOpacity"),
    subPosition: $("#subPosition"),
    subPosResetBtn: $("#subPosResetBtn"),
    subDelay: $("#subDelay"),
    subtitleLayer: $("#subtitleLayer"),
    subtitleText: $("#subtitleText"),
    errorBox: $("#errorBox"),
    statusText: $("#statusText"),
    resumeBar: $("#resumeBar"),
    resumeText: $("#resumeText"),
    resumeBtn: $("#resumeBtn"),
    resumeDismissBtn: $("#resumeDismissBtn"),
    openVlcBtn: $("#openVlcBtn"),
    openMxBtn: $("#openMxBtn"),
    subtitleCard: $("#subtitleCard"),
    subtitleToggle: $("#subtitleToggle")
  };

  // آیکون‌های یکدست SVG برای دکمه‌های کنترل (به‌جای ایموجی)
  const ICONS = {
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
    mute: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 5V4L7 9H3z"/><path d="M16.5 8.5a5 5 0 0 1 0 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M19 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    unmute: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9v6h4l5 5V4L7 9H3z"/><path d="M16 9l6 6M22 9l-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    fs: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"/></svg>',
    fsExit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"/></svg>'
  };

  // نام نمایشی زبان صوت (fa → فارسی، en → English، ja → 日本語 و...)
  function langName(code) {
    if (!code) return "";
    const c = String(code).toLowerCase().split("-")[0].split("_")[0];
    const map = { fa: "فارسی", per: "فارسی", fas: "فارسی", en: "English", eng: "English", ja: "日本語", jpn: "日本語", ar: "العربية", ara: "العربية", fr: "Français", fre: "Français", fra: "Français", de: "Deutsch", ger: "Deutsch", deu: "Deutsch", es: "Español", spa: "Español", it: "Italiano", ita: "Italiano", ru: "Русский", rus: "Русский", zh: "中文", chi: "中文", zho: "中文", ko: "한국어", kor: "한국어", hi: "हिन्दी", hin: "हिन्दी", tr: "Türkçe", tur: "Türkçe", pt: "Português", por: "Português", nl: "Nederlands", nld: "Nederlands", pl: "Polski", pol: "Polski", sv: "Svenska", swe: "Svenska", uk: "Українська", ukr: "Українська" };
    return map[c] || "";
  }

  const state = {
    controller: null,
    subtitles: null,
    subtitleTracks: [],
    activeSubtitleId: null,
    currentUrl: "",
    resumeAt: 0,
    lastSavedAt: 0,
    // صوت‌های داخلی فایل (فقط بعضی مرورگرها آن را پر می‌کنند؛ کروم برای فایل مستقیم معمولاً خالی است)
    nativeAudio: null
  };

  function showError(msg, actionHtml) {
    els.errorBox.innerHTML = Utils.escapeHtml(msg) + (actionHtml ? '<div class="action">' + actionHtml + '</div>' : "");
    els.errorBox.classList.add("active");
  }
  function clearError() { els.errorBox.classList.remove("active"); els.errorBox.innerHTML = ""; }
  function setStatus(msg) { els.statusText.textContent = msg || ""; }

  // باز کردن لینک در برنامه‌های پخش (VLC/MX Player) — آن‌ها صوت‌های فایل را می‌بینند و تعویض می‌کنند
  function openInExternalApp(pkg, storeId) {
    const url = els.urlInput.value.trim();
    if (!Utils.isValidUrl(url)) { showError("اول آدرس ویدیو را وارد کنید."); return; }
    const m = url.match(/^(https?):\/\/(.+)$/);
    if (!m) { showError("آدرس نامعتبر است."); return; }
    const fallback = "https://play.google.com/store/apps/details?id=" + storeId;
    window.location.href = "intent://" + m[2] + "#Intent;scheme=" + m[1] + ";package=" + pkg + ";S.browser_fallback_url=" + fallback + ";end";
  }
  const RESUME_KEY = "urlplayer:last";
  function readSavedPosition() {
    try {
      const raw = localStorage.getItem(RESUME_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function savePosition() {
    try {
      const v = els.video;
      // فایل‌های لوکال (blob:) بعد از رفرش از بین می‌روند؛ جایشان را ذخیره نکن
      if (!state.currentUrl || state.currentUrl.indexOf("blob:") === 0) return;
      if (!isFinite(v.duration) || v.duration <= 0) return;
      // اول فیلم یا نزدیک پایان: جای ذخیره‌شده قبلی را پاک کن
      if (v.currentTime < 5 || v.currentTime >= v.duration - 5) { clearSavedPosition(); return; }
      localStorage.setItem(RESUME_KEY, JSON.stringify({ url: state.currentUrl, t: v.currentTime, d: v.duration, at: Date.now() }));
    } catch (e) {}
  }
  function clearSavedPosition() {
    try {
      const saved = readSavedPosition();
      if (saved && saved.url === state.currentUrl) localStorage.removeItem(RESUME_KEY);
    } catch (e) {}
  }
  function maybeShowResume(url) {
    try { els.resumeBar.classList.add("hidden"); } catch (e) {}
    const saved = readSavedPosition();
    if (!saved || saved.url !== url) return;
    if (!isFinite(saved.t) || saved.t < 10) return;
    if (!isFinite(saved.d) || saved.t >= saved.d - 10) return;
    // اگر همین‌جا هستیم، نوار ادامه را نشان نده
    if (isFinite(els.video.currentTime) && Math.abs(saved.t - els.video.currentTime) < 5) return;
    state.resumeAt = saved.t;
    els.resumeText.textContent = "آخرین بار تا " + Utils.formatTime(saved.t) + " دیده بودی — ادامه بدهم؟";
    els.resumeBar.classList.remove("hidden");
  }

  function destroyCurrent() {
    if (state.controller && typeof state.controller.destroy === "function") {
      try { state.controller.destroy(); } catch (e) {}
    }
    state.controller = null;
    // اگر فیلم قبلی فایل لوکال بود، آدرس موقتش را آزاد کن
    if (state.currentUrl && state.currentUrl.indexOf("blob:") === 0) {
      try { URL.revokeObjectURL(state.currentUrl); } catch (e) {}
    }
    // reset video
    try { els.video.pause(); } catch (e) {}
    els.video.removeAttribute("src");
    try { els.video.load(); } catch (e) {}
  }

  function populateSelect(sel, items, placeholder) {
    sel.innerHTML = "";
    const opt0 = document.createElement("option");
    opt0.value = "";
    opt0.textContent = placeholder || "—";
    sel.appendChild(opt0);
    items.forEach(function (it) {
      const o = document.createElement("option");
      o.value = it.index != null ? it.index : it.id;
      o.textContent = it.label;
      sel.appendChild(o);
    });
  }

  function refreshSubtitleSelect() {
    els.subtitleSelect.innerHTML = "";
    const none = document.createElement("option");
    none.value = "";
    none.textContent = "بدون زیرنویس";
    els.subtitleSelect.appendChild(none);
    state.subtitleTracks.forEach(function (tr) {
      const o = document.createElement("option");
      o.value = tr.id;
      o.textContent = tr.label + " (" + tr.cues.length + " cue)";
      els.subtitleSelect.appendChild(o);
    });
    if (state.activeSubtitleId) els.subtitleSelect.value = state.activeSubtitleId;
  }

  // دکمه CC در ردیف کنترل‌ها: چرخه بین زیرنویس‌ها (خاموش ← تراک ۱ ← تراک ۲ ← ...)
  function updateCcBtn() {
    if (!els.ccBtn) return;
    const on = !!state.activeSubtitleId;
    els.ccBtn.classList.toggle("active", on);
    const tr = state.subtitleTracks.find(function (t) { return t.id === state.activeSubtitleId; });
    els.ccBtn.title = on ? ("زیرنویس: " + (tr ? tr.label : "")) : "زیرنویس (خاموش)";
  }
  function cycleSubtitle() {
    if (!state.subtitleTracks.length) { setStatus("هنوز زیرنویسی اضافه نشده است."); return; }
    let idx = state.subtitleTracks.findIndex(function (t) { return t.id === state.activeSubtitleId; });
    idx = (idx + 1) % (state.subtitleTracks.length + 1); // آخرین مرحله = خاموش
    const next = (idx >= state.subtitleTracks.length) ? null : state.subtitleTracks[idx];
    state.activeSubtitleId = next ? next.id : null;
    state.subtitles.setActive(state.activeSubtitleId);
    els.subtitleSelect.value = state.activeSubtitleId || "";
    updateCcBtn();
    if (next) setStatus("زیرنویس: " + next.label);
    else setStatus("زیرنویس خاموش شد.");
  }

  function applySubtitleSettings() {
    const opacity = parseFloat(els.subBgOpacity.value) || 0.55;
    const hex = els.subBgColor.value || "#000000";
    // convert hex to rgba
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    const bg = "rgba(" + r + "," + g + "," + b + "," + opacity + ")";
    state.subtitles.setSettings({
      fontSize: parseFloat(els.subFontSize.value),
      color: els.subColor.value,
      bg: bg,
      position: els.subPosition.value
    });
    state.subtitles.setDelay(parseFloat(els.subDelay.value) || 0);
  }

  async function loadSubtitleFromText(text, label, hint) {
    try {
      const parsed = Subtitles.parseSubtitles(text, hint);
      if (!parsed.cues || !parsed.cues.length) {
        showError("زیرنویس معتبری یافت نشد یا فرمت پشتیبانی نمی‌شود.");
        return;
      }
      const track = { id: Utils.uid(), label: label || "زیرنویس", cues: parsed.cues, format: parsed.format };
      state.subtitleTracks.push(track);
      // مهم: تراک باید به مدیر زیرنویس هم داده شود، وگرنه لایه روی ویدیو هیچ‌وقت چیزی نشان نمی‌دهد
      state.subtitles.addTrack(track);
      if (!state.activeSubtitleId) {
        state.activeSubtitleId = track.id;
        state.subtitles.setActive(track.id);
      }
      refreshSubtitleSelect();
      els.subtitleSelect.value = state.activeSubtitleId || "";
      updateCcBtn();
      setStatus("زیرنویس اضافه شد: " + track.label + " (" + track.cues.length + " خط)");
    } catch (e) {
      showError("خطا در بارگذاری زیرنویس: " + (e && e.message ? e.message : e));
    }
  }

  async function addSubtitleByUrl() {
    const url = els.subtitleUrl.value.trim();
    if (!Utils.isValidUrl(url)) { showError("آدرس زیرنویس نامعتبر است."); return; }
    setStatus("در حال بارگذاری زیرنویس...");
    try {
      const res = await fetch(url, { mode: "cors", cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const buf = await res.arrayBuffer();
      const text = (typeof Subtitles.decodeSubtitleBytes === "function")
        ? Subtitles.decodeSubtitleBytes(buf)
        : new TextDecoder("utf-8").decode(buf);
      const hint = Utils.extOf(url);
      const label = url.split("/").pop() || "زیرنویس URL";
      await loadSubtitleFromText(text, label, hint);
    } catch (e) {
      showError("بارگذاری زیرنویس از URL ناموفق بود (احتمالاً CORS). اگر نشد، فایل را دانلود کن و از «انتخاب فایل» اضافه کن. " + (e && e.message ? e.message : ""));
    }
  }

  function addSubtitleByFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function (e) {
      const buf = e.target.result;
      const text = (typeof Subtitles.decodeSubtitleBytes === "function")
        ? Subtitles.decodeSubtitleBytes(buf)
        : new TextDecoder("utf-8").decode(buf);
      const hint = file.name.split(".").pop().toLowerCase();
      loadSubtitleFromText(text, file.name, hint);
    };
    reader.onerror = function () { showError("خواندن فایل زیرنویس ناموفق بود."); };
    reader.readAsArrayBuffer(file);
  }

  async function playVideo(url) {
    clearError();
    if (!Utils.isValidUrl(url) && url.indexOf("blob:") !== 0) {
      showError("آدرس وارد شده نامعتبر است. لطفاً یک URL با http یا https وارد کنید.");
      return;
    }
    destroyCurrent();
    state.currentUrl = url;
    state.nativeAudio = null;
    els.audioTrack.innerHTML = "";
    els.audioTrack.parentElement.classList.remove("multi-audio");
    try { els.resumeBar.classList.add("hidden"); } catch (e) {}
    els.spinner.classList.add("active");
    setStatus("در حال آماده‌سازی پخش...");
    els.playPauseBtn.innerHTML = ICONS.pause;

    try {
      const controller = await Streaming.play(els.video, url, {
        onStatus: function (m) { setStatus(m); },
        onError: function (m) { showError(m); },
        onQualities: function (list) {
          populateSelect(els.quality, list, "کیفیت");
          // set first (auto/highest) selected
          if (list && list.length) els.quality.value = list[0].index;
        },
        onAudioTracks: function (list) {
          els.audioTrack.innerHTML = "";
          els.audioTrack.parentElement.classList.remove("multi-audio");
          state.nativeAudio = null;
          if (list && list.length > 1) {
            const mapped = list.map(function (t) {
              return { index: t.index, label: langName(t.lang) || t.label || ("صوت " + (t.index + 1)), lang: t.lang };
            });
            populateSelect(els.audioTrack, mapped, "صوت");
            els.audioTrack.parentElement.classList.add("multi-audio");
          } else {
            const o = document.createElement("option");
            o.value = "";
            o.textContent = "پیش‌فرض";
            els.audioTrack.appendChild(o);
          }
        },
        onBuffering: function (b) {
          if (b) {
            els.spinner.classList.add("active");
            if (!els.video.paused) setStatus("در حال بافر...");
          } else {
            els.spinner.classList.remove("active");
            if (!els.video.paused) setStatus("در حال پخش");
          }
        }
      });
      state.controller = controller;
      // پخش را واقعاً شروع کن (برای native و DASH قبلاً play صدا زده نمی‌شد).
      // اگر مرورگر پخش با صدا را بدون ژست کاربر رد کرد، بی‌صدا تلاش کن و به کاربر بگو.
      els.video.play().then(function () {
        els.spinner.classList.remove("active");
        setStatus("در حال پخش");
        maybeShowResume(url);
      }).catch(function (err) {
        els.spinner.classList.remove("active");
        // پخش شروع نشد: دکمه‌ها را به حالت توقف برگردان تا دکمه بزرگ وسط دیده شود
        els.playPauseBtn.innerHTML = ICONS.play;
        els.bigPlayBtn.classList.remove("hidden");
        if (err && err.name === "NotAllowedError") {
          els.video.muted = true;
          els.muteBtn.innerHTML = ICONS.unmute;
          els.video.play().then(function () {
            setStatus("در حال پخش (بی‌صدا) — برای صدا روی ویدیو بزنید");
            maybeShowResume(url);
          }).catch(function () {
            showError("مرورگر اجازه پخش نداد. روی ویدیو بزنید تا پخش شود.");
            setStatus("");
          });
        } else {
          showError("پخش شروع نشد: " + (err && err.message ? err.message : err));
          setStatus("");
        }
      });
    } catch (e) {
      els.spinner.classList.remove("active");
      showError("پخش شروع نشد: " + (e && e.message ? e.message : e));
      setStatus("");
    }
  }

  // پخش فایل ویدیوی دانلودشده از گوشی (بدون نیاز به آدرس اینترنتی)
  function playVideoFile(file) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    els.urlInput.value = file.name;
    playVideo(url);
  }

  function updateProgress() {
    const v = els.video;
    if (!isFinite(v.duration) || v.duration <= 0) return;
    const pct = (v.currentTime / v.duration) * 100;
    els.played.style.width = pct + "%";
    if (els.progressThumb) els.progressThumb.style.left = pct + "%";
    // buffered
    try {
      if (v.buffered && v.buffered.length) {
        const end = v.buffered.end(v.buffered.length - 1);
        els.buffered.style.width = ((end / v.duration) * 100) + "%";
      }
    } catch (e) {}
    els.time.textContent = Utils.formatTime(v.currentTime) + " / " + Utils.formatTime(v.duration);
    if (state.subtitles) state.subtitles.update(v.currentTime);
    // جای فیلم را هر چند ثانیه ذخیره کن تا «ادامه پخش» کار کند
    const now = Date.now();
    if (now - state.lastSavedAt > 5000) { state.lastSavedAt = now; savePosition(); }
  }

  function togglePlay() {
    const v = els.video;
    // بدون منبع بارگذاری‌شده play صدا نزن (ویدیوی خالی رویداد play می‌دهد و دکمه بزرگ گم می‌شود)
    if (!v.currentSrc) return;
    if (v.paused) { v.play().catch(function () {}); els.playPauseBtn.innerHTML = ICONS.pause; }
    // اگر در حال پخش است ولی بی‌صداست، زدن روی ویدیو اول صدا را برمی‌گرداند، نه توقف
    else if (v.muted) {
      v.muted = false;
      els.muteBtn.innerHTML = ICONS.mute;
      setStatus("در حال پخش");
    }
    else { v.pause(); els.playPauseBtn.innerHTML = ICONS.play; }
  }
  // دکمه بزرگ وسط و زدن روی ویدیو: اگر هنوز چیزی بارگذاری نشده ولی آدرس در باکس هست، همان را پخش کن
  function handleBigPlay() {
    const v = els.video;
    if (!v.currentSrc) {
      const url = els.urlInput.value.trim();
      if (url) { playVideo(url); return; }
    }
    togglePlay();
  }
  // زدن روی خود ویدیو: اگر کنترل‌ها پنهان بودند، فقط آن‌ها را نشان بده و پخش را عوض نکن؛
  // در غیر این صورت پخش/توقف (مثل یوتیوب)
  let controlsHiddenAtDown = false;
  function handleVideoTap() {
    if (controlsHiddenAtDown) return;
    handleBigPlay();
  }
  // دابل‌تپ روی نیمه چپ/راست ویدیو: ۱۰ ثانیه عقب/جلو (مثل یوتیوب در موبایل)
  // تک‌تپ کمی (۲۸۰ میلی‌ثانیه) صبر می‌کند تا معلوم شود دابل‌تپ است یا نه
  let lastTap = { t: 0, side: 0 };
  let tapTimer = null;
  function onVideoTap(e) {
    const now = Date.now();
    const rect = els.video.getBoundingClientRect();
    const x = (e.clientX != null ? e.clientX : rect.left + rect.width / 2);
    const side = x < rect.left + rect.width * 0.35 ? -1 : (x > rect.left + rect.width * 0.65 ? 1 : 0);
    if (now - lastTap.t < 300 && side !== 0 && side === lastTap.side) {
      clearTimeout(tapTimer); tapTimer = null;
      lastTap.t = 0;
      seek(side * 10);
      els.controls.classList.remove("hidden");
      return;
    }
    lastTap = { t: now, side: side };
    clearTimeout(tapTimer);
    tapTimer = setTimeout(function () { handleVideoTap(); }, 280);
  }
  function seek(delta) {
    const v = els.video;
    if (isFinite(v.duration)) {
      v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + delta));
    }
  }
  function setVolume(delta) {
    const v = els.video;
    v.volume = Math.max(0, Math.min(1, v.volume + delta));
    els.volume.value = v.volume;
  }
  function toggleMute() {
    const v = els.video;
    v.muted = !v.muted;
    els.muteBtn.innerHTML = v.muted ? ICONS.unmute : ICONS.mute;
  }
  // تمام‌صفحه درست در موبایل: روی گوشی به حالت افقی می‌چرخد تا ویدیو بزرگ دیده شود
  function lockLandscape() {
    try {
      if (screen.orientation && screen.orientation.lock) {
        const p = screen.orientation.lock("landscape");
        if (p && p.catch) p.catch(function () {});
      }
    } catch (e) {}
  }
  function unlockOrientation() {
    try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) {}
  }
  function syncFullscreenBtn() {
    const on = !!(document.fullscreenElement || document.webkitFullscreenElement);
    els.fullscreenBtn.innerHTML = on ? ICONS.fsExit : ICONS.fs;
    if (on) lockLandscape();
    else unlockOrientation();
  }
  // خروج از تمام‌صفحه: اول جهت را به عمودی برمی‌گردانیم (تا وقتی هنوز تمام‌صفحه‌ایم قفل جهت مجاز است)،
  // بعد خارج می‌شویم تا صفحه در حالت افقی گیر نکند
  function exitFullscreen() {
    try {
      if (screen.orientation && screen.orientation.lock) {
        const p = screen.orientation.lock("portrait");
        if (p && p.catch) p.catch(function () {});
      }
    } catch (e) {}
    setTimeout(function () {
      try {
        if (document.exitFullscreen) { const p = document.exitFullscreen(); if (p && p.catch) p.catch(function () {}); }
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      } catch (e) {}
      setTimeout(unlockOrientation, 600);
    }, 300);
  }
  function toggleFullscreen() {
    const el = els.playerWrap;
    const on = !!(document.fullscreenElement || document.webkitFullscreenElement);
    if (!on) {
      try {
        let req = null;
        if (el.requestFullscreen) req = el.requestFullscreen();
        else if (el.webkitRequestFullscreen) req = el.webkitRequestFullscreen();
        if (req && req.catch) req.catch(function () { setStatus("تمام‌صفحه در دسترس نیست."); });
      } catch (e) { setStatus("تمام‌صفحه در دسترس نیست."); }
      lockLandscape();
    } else {
      exitFullscreen();
    }
  }

  function init() {
    state.subtitles = new Subtitles.SubtitleManager(els.subtitleLayer);
    els.subtitleLayer.querySelector(".subtitle-text") || (els.subtitleText);
    // ensure subtitle text element reference
    state.subtitles.textEl = els.subtitleText;
    state.subtitles.container = els.subtitleLayer;
    state.subtitles.applySettings();

    Controls.bindAutoHide(els.playerWrap, els.controls, els.video);
    Controls.bindKeyboard({
      playPause: togglePlay,
      seek: seek,
      volume: setVolume,
      fullscreen: toggleFullscreen,
      mute: toggleMute
    });
    Controls.bindProgress(els.progress, els.video, function (t, pct) {
      // بازخورد فوری هنگام کشیدن نوار، بدون انتظار برای timeupdate
      els.played.style.width = (pct * 100) + "%";
      if (els.progressThumb) els.progressThumb.style.left = (pct * 100) + "%";
      if (isFinite(els.video.duration)) {
        els.time.textContent = Utils.formatTime(t) + " / " + Utils.formatTime(els.video.duration);
      }
    });

    // events
    els.video.addEventListener("timeupdate", updateProgress);
    els.video.addEventListener("loadedmetadata", updateProgress);
    // اگر مرورگر صوت‌های داخلی فایل را نشان داد (مثل سافاری)، انتخاب صوت را فعال کن
    els.video.addEventListener("loadedmetadata", function () {
      try {
        const at = els.video.audioTracks;
        if (at && at.length > 1) {
          state.nativeAudio = at;
          const list = [];
          for (let i = 0; i < at.length; i++) {
            list.push({ index: i, label: langName(at[i].language) || at[i].label || ("صوت " + (i + 1)), lang: at[i].language });
          }
          populateSelect(els.audioTrack, list, "صوت");
          els.audioTrack.parentElement.classList.add("multi-audio");
          for (let i = 0; i < at.length; i++) { if (at[i].enabled) els.audioTrack.value = String(i); }
        }
      } catch (e) {}
    });
    // زدن روی خود ویدیو = نمایش کنترل‌ها (اگر پنهان بودند) یا پخش/توقف؛ دابل‌تپ کنارها = ۱۰ ثانیه عقب/جلو
    els.video.addEventListener("pointerdown", function () {
      controlsHiddenAtDown = els.controls.classList.contains("hidden");
    });
    els.video.addEventListener("click", onVideoTap);
    els.video.addEventListener("ended", function () { els.playPauseBtn.innerHTML = ICONS.play; els.bigPlayBtn.classList.remove("hidden"); setStatus("پایان"); clearSavedPosition(); });
    els.video.addEventListener("play", function () { els.playPauseBtn.innerHTML = ICONS.pause; els.bigPlayBtn.classList.add("hidden"); });
    els.video.addEventListener("pause", function () { els.playPauseBtn.innerHTML = ICONS.play; els.bigPlayBtn.classList.remove("hidden"); savePosition(); });
    document.addEventListener("fullscreenchange", syncFullscreenBtn);
    document.addEventListener("webkitfullscreenchange", syncFullscreenBtn);

    els.playBtn.addEventListener("click", function () { playVideo(els.urlInput.value.trim()); });
    if (els.videoFile) els.videoFile.addEventListener("change", function () {
      if (els.videoFile.files && els.videoFile.files[0]) { playVideoFile(els.videoFile.files[0]); els.videoFile.value = ""; }
    });
    if (els.openVlcBtn) els.openVlcBtn.addEventListener("click", function () { openInExternalApp("org.videolan.vlc", "org.videolan.vlc"); });
    if (els.openMxBtn) els.openMxBtn.addEventListener("click", function () { openInExternalApp("com.mxtech.videoplayer.ad", "com.mxtech.videoplayer.ad"); });
    els.urlInput.addEventListener("keydown", function (e) { if (e.key === "Enter") playVideo(els.urlInput.value.trim()); });
    els.playPauseBtn.addEventListener("click", togglePlay);
    // دکمه پخش بزرگ وسط ویدیو — هدف لمسی اصلی در موبایل
    els.bigPlayBtn.addEventListener("click", handleBigPlay);
    els.seekBackBtn.addEventListener("click", function () { seek(-10); });
    els.seekFwdBtn.addEventListener("click", function () { seek(10); });
    els.muteBtn.addEventListener("click", toggleMute);
    els.volume.addEventListener("input", function () { els.video.volume = parseFloat(els.volume.value); });
    els.fullscreenBtn.addEventListener("click", toggleFullscreen);
    if (els.resumeBtn) els.resumeBtn.addEventListener("click", function () {
      els.resumeBar.classList.add("hidden");
      if (state.resumeAt > 0 && isFinite(els.video.duration)) {
        els.video.currentTime = Math.min(state.resumeAt, els.video.duration - 1);
        if (els.video.paused) els.video.play().catch(function () {});
      }
    });
    if (els.resumeDismissBtn) els.resumeDismissBtn.addEventListener("click", function () {
      els.resumeBar.classList.add("hidden");
      clearSavedPosition();
    });
    els.speed.addEventListener("change", function () { els.video.playbackRate = parseFloat(els.speed.value); });
    els.quality.addEventListener("change", function () {
      if (state.controller) state.controller.setQuality(els.quality.value);
    });
    els.audioTrack.addEventListener("change", function () {
      const idx = els.audioTrack.value;
      if (idx === "" || idx == null) return;
      if (state.controller && state.controller.engine !== "native") {
        state.controller.setAudio(idx);
      } else if (state.nativeAudio) {
        for (let i = 0; i < state.nativeAudio.length; i++) {
          try { state.nativeAudio[i].enabled = (i === parseInt(idx, 10)); } catch (e) {}
        }
      }
    });

    els.addSubtitleBtn.addEventListener("click", function () {
      if (els.subtitleUrl.value.trim()) addSubtitleByUrl();
      else if (els.subtitleFile.files && els.subtitleFile.files[0]) addSubtitleByFile(els.subtitleFile.files[0]);
      else showError("ابتدا یک فایل زیرنویس انتخاب کنید یا آدرس URL وارد کنید.");
    });
    els.subtitleFile.addEventListener("change", function () {
      if (els.subtitleFile.files && els.subtitleFile.files[0]) addSubtitleByFile(els.subtitleFile.files[0]);
    });
    els.removeSubtitleBtn.addEventListener("click", function () {
      const id = els.subtitleSelect.value;
      if (!id) return;
      const idx = state.subtitleTracks.findIndex(t => t.id === id);
      if (idx !== -1) state.subtitleTracks.splice(idx, 1);
      state.subtitles.removeTrack(id);
      if (state.activeSubtitleId === id) {
        state.activeSubtitleId = null;
        state.subtitles.setActive(null);
      }
      refreshSubtitleSelect();
      updateCcBtn();
      setStatus("زیرنویس حذف شد.");
    });
    els.subtitleSelect.addEventListener("change", function () {
      const id = els.subtitleSelect.value || null;
      state.activeSubtitleId = id;
      state.subtitles.setActive(id);
      updateCcBtn();
      if (id) setStatus("زیرنویس انتخاب شد.");
    });
    if (els.ccBtn) els.ccBtn.addEventListener("click", cycleSubtitle);

    // subtitle settings live
    [els.subFontSize, els.subColor, els.subBgColor, els.subBgOpacity, els.subPosition, els.subDelay].forEach(function (el) {
      el.addEventListener("input", applySubtitleSettings);
      el.addEventListener("change", applySubtitleSettings);
    });
    applySubtitleSettings();

    // برگرداندن جای دستی زیرنویس به حالت پیش‌فرض
    if (els.subPosResetBtn) els.subPosResetBtn.addEventListener("click", function () {
      state.subtitles.resetPosition();
      setStatus("جای زیرنویس به حالت پیش‌فرض برگشت.");
    });

    // init settings defaults
    els.subFontSize.value = "1.5";
    els.subColor.value = "#ffffff";
    els.subBgColor.value = "#000000";
    els.subBgOpacity.value = "0.55";
    els.subPosition.value = "bottom";
    els.subDelay.value = "0";

    // کارت زیرنویس قابل جمع شدن است؛ در موبایل پیش‌فرض جمع‌شده و هنگام پیوستن به اتاق هم جمع می‌شود
    function setSubtitleCollapsed(collapsed) {
      if (!els.subtitleCard) return;
      els.subtitleCard.classList.toggle("collapsed", collapsed);
      if (els.subtitleToggle) els.subtitleToggle.textContent = collapsed ? "▼ باز کردن" : "▲ بستن";
    }
    if (els.subtitleToggle) els.subtitleToggle.addEventListener("click", function () {
      setSubtitleCollapsed(!(els.subtitleCard && els.subtitleCard.classList.contains("collapsed")));
    });
    if (window.innerWidth <= 640) setSubtitleCollapsed(true);
    window.collapseSubtitleCard = function () { setSubtitleCollapsed(true); };

    setStatus("آماده. یک آدرس ویدیو وارد کنید.");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();