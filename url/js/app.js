(function () {
  "use strict";

  const $ = Utils.$;

  const els = {
    urlInput: $("#urlInput"),
    playBtn: $("#playBtn"),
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
    subDelay: $("#subDelay"),
    subtitleLayer: $("#subtitleLayer"),
    subtitleText: $("#subtitleText"),
    errorBox: $("#errorBox"),
    statusText: $("#statusText")
  };

  const state = {
    controller: null,
    subtitles: null,
    subtitleTracks: [],
    activeSubtitleId: null
  };

  function showError(msg, actionHtml) {
    els.errorBox.innerHTML = Utils.escapeHtml(msg) + (actionHtml ? '<div class="action">' + actionHtml + '</div>' : "");
    els.errorBox.classList.add("active");
  }
  function clearError() { els.errorBox.classList.remove("active"); els.errorBox.innerHTML = ""; }
  function setStatus(msg) { els.statusText.textContent = msg || ""; }

  function destroyCurrent() {
    if (state.controller && typeof state.controller.destroy === "function") {
      try { state.controller.destroy(); } catch (e) {}
    }
    state.controller = null;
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
      if (!state.activeSubtitleId) {
        state.activeSubtitleId = track.id;
        state.subtitles.setActive(track.id);
      }
      refreshSubtitleSelect();
      els.subtitleSelect.value = state.activeSubtitleId || "";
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
      const text = await res.text();
      const hint = Utils.extOf(url);
      const label = url.split("/").pop() || "زیرنویس URL";
      await loadSubtitleFromText(text, label, hint);
    } catch (e) {
      showError("بارگذاری زیرنویس از URL ناموفق بود (احتمالاً CORS). " + (e && e.message ? e.message : ""));
    }
  }

  function addSubtitleByFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function (e) {
      const text = e.target.result;
      const hint = file.name.split(".").pop().toLowerCase();
      loadSubtitleFromText(text, file.name, hint);
    };
    reader.onerror = function () { showError("خواندن فایل زیرنویس ناموفق بود."); };
    reader.readAsText(file, "UTF-8");
  }

  async function playVideo(url) {
    clearError();
    if (!Utils.isValidUrl(url)) {
      showError("آدرس وارد شده نامعتبر است. لطفاً یک URL با http یا https وارد کنید.");
      return;
    }
    destroyCurrent();
    els.spinner.classList.add("active");
    setStatus("در حال آماده‌سازی پخش...");
    els.playPauseBtn.textContent = "⏸";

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
          if (list && list.length > 1) {
            populateSelect(els.audioTrack, list, "صوت");
            els.audioTrack.parentElement.style.display = "";
          } else {
            els.audioTrack.innerHTML = "";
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
      }).catch(function (err) {
        els.spinner.classList.remove("active");
        // پخش شروع نشد: دکمه‌ها را به حالت توقف برگردان تا دکمه بزرگ وسط دیده شود
        els.playPauseBtn.textContent = "▶";
        els.bigPlayBtn.classList.remove("hidden");
        if (err && err.name === "NotAllowedError") {
          els.video.muted = true;
          els.muteBtn.textContent = "🔇";
          els.video.play().then(function () {
            setStatus("در حال پخش (بی‌صدا) — برای صدا روی ویدیو بزنید");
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
  }

  function togglePlay() {
    const v = els.video;
    // بدون منبع بارگذاری‌شده play صدا نزن (ویدیوی خالی رویداد play می‌دهد و دکمه بزرگ گم می‌شود)
    if (!v.currentSrc) return;
    if (v.paused) { v.play().catch(function () {}); els.playPauseBtn.textContent = "⏸"; }
    // اگر در حال پخش است ولی بی‌صداست، زدن روی ویدیو اول صدا را برمی‌گرداند، نه توقف
    else if (v.muted) {
      v.muted = false;
      els.muteBtn.textContent = "🔊";
      setStatus("در حال پخش");
    }
    else { v.pause(); els.playPauseBtn.textContent = "▶"; }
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
    els.muteBtn.textContent = v.muted ? "🔇" : "🔊";
  }
  function toggleFullscreen() {
    const el = els.playerWrap;
    if (!document.fullscreenElement) {
      if (el.requestFullscreen) el.requestFullscreen();
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    } else {
      if (document.exitFullscreen) document.exitFullscreen();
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
    // زدن روی خود ویدیو = نمایش کنترل‌ها (اگر پنهان بودند) یا پخش/توقف
    els.video.addEventListener("pointerdown", function () {
      controlsHiddenAtDown = els.controls.classList.contains("hidden");
    });
    els.video.addEventListener("click", handleVideoTap);
    els.video.addEventListener("ended", function () { els.playPauseBtn.textContent = "▶"; els.bigPlayBtn.classList.remove("hidden"); setStatus("پایان"); });
    els.video.addEventListener("play", function () { els.playPauseBtn.textContent = "⏸"; els.bigPlayBtn.classList.add("hidden"); });
    els.video.addEventListener("pause", function () { els.playPauseBtn.textContent = "▶"; els.bigPlayBtn.classList.remove("hidden"); });

    els.playBtn.addEventListener("click", function () { playVideo(els.urlInput.value.trim()); });
    els.urlInput.addEventListener("keydown", function (e) { if (e.key === "Enter") playVideo(els.urlInput.value.trim()); });
    els.playPauseBtn.addEventListener("click", togglePlay);
    // دکمه پخش بزرگ وسط ویدیو — هدف لمسی اصلی در موبایل
    els.bigPlayBtn.addEventListener("click", handleBigPlay);
    els.seekBackBtn.addEventListener("click", function () { seek(-10); });
    els.seekFwdBtn.addEventListener("click", function () { seek(10); });
    els.muteBtn.addEventListener("click", toggleMute);
    els.volume.addEventListener("input", function () { els.video.volume = parseFloat(els.volume.value); });
    els.fullscreenBtn.addEventListener("click", toggleFullscreen);
    els.speed.addEventListener("change", function () { els.video.playbackRate = parseFloat(els.speed.value); });
    els.quality.addEventListener("change", function () {
      if (state.controller) state.controller.setQuality(els.quality.value);
    });
    els.audioTrack.addEventListener("change", function () {
      if (state.controller) state.controller.setAudio(els.audioTrack.value);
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
      if (state.activeSubtitleId === id) {
        state.activeSubtitleId = null;
        state.subtitles.setActive(null);
      }
      refreshSubtitleSelect();
      setStatus("زیرنویس حذف شد.");
    });
    els.subtitleSelect.addEventListener("change", function () {
      const id = els.subtitleSelect.value || null;
      state.activeSubtitleId = id;
      state.subtitles.setActive(id);
      if (id) setStatus("زیرنویس انتخاب شد.");
    });

    // subtitle settings live
    [els.subFontSize, els.subColor, els.subBgColor, els.subBgOpacity, els.subPosition, els.subDelay].forEach(function (el) {
      el.addEventListener("input", applySubtitleSettings);
      el.addEventListener("change", applySubtitleSettings);
    });
    applySubtitleSettings();

    // init settings defaults
    els.subFontSize.value = "1.1";
    els.subColor.value = "#ffffff";
    els.subBgColor.value = "#000000";
    els.subBgOpacity.value = "0.55";
    els.subPosition.value = "bottom";
    els.subDelay.value = "0";

    setStatus("آماده. یک آدرس ویدیو وارد کنید.");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();