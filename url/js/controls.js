(function (global) {
  "use strict";

  const Controls = {};

  Controls.bindAutoHide = function (container, controlsEl, video) {
    let hideTimer = null;
    function show() {
      controlsEl.classList.remove("hidden");
      clearTimeout(hideTimer);
      if (!video.paused) {
        hideTimer = setTimeout(function () { controlsEl.classList.add("hidden"); }, 3200);
      }
    }
    function scheduleHide() {
      clearTimeout(hideTimer);
      if (!video.paused) {
        hideTimer = setTimeout(function () { controlsEl.classList.add("hidden"); }, 3200);
      }
    }
    container.addEventListener("mousemove", show);
    container.addEventListener("touchstart", show, { passive: true });
    container.addEventListener("mouseleave", scheduleHide);
    video.addEventListener("play", scheduleHide);
    video.addEventListener("pause", function () { controlsEl.classList.remove("hidden"); clearTimeout(hideTimer); });
    controlsEl.classList.remove("hidden");
    return { show: show, hide: function () { controlsEl.classList.add("hidden"); } };
  };

  Controls.bindKeyboard = function (handlers) {
    document.addEventListener("keydown", function (e) {
      const tag = (document.activeElement && document.activeElement.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const key = e.key;
      if (key === " ") { e.preventDefault(); handlers.playPause && handlers.playPause(); }
      else if (key === "ArrowLeft") { e.preventDefault(); handlers.seek && handlers.seek(-10); }
      else if (key === "ArrowRight") { e.preventDefault(); handlers.seek && handlers.seek(10); }
      else if (key === "ArrowUp") { e.preventDefault(); handlers.volume && handlers.volume(0.1); }
      else if (key === "ArrowDown") { e.preventDefault(); handlers.volume && handlers.volume(-0.1); }
      else if (key === "f" || key === "F") { e.preventDefault(); handlers.fullscreen && handlers.fullscreen(); }
      else if (key === "m" || key === "M") { e.preventDefault(); handlers.mute && handlers.mute(); }
    });
  };

  Controls.bindProgress = function (progressEl, video, onSeek) {
    let dragging = false;
    function seekToEvent(e) {
      const rect = progressEl.getBoundingClientRect();
      const x = (e.clientX != null ? e.clientX : (e.touches ? e.touches[0].clientX : 0)) - rect.left;
      const pct = Math.max(0, Math.min(1, x / rect.width));
      if (isFinite(video.duration) && video.duration > 0) {
        // اگر ویدیو تمام شده بود و حالا عقب کشیده شد، پخش را از همان‌جا ادامه بده (مثل یوتیوب)
        const wasEnded = video.ended;
        const t = pct * video.duration;
        video.currentTime = t;
        if (wasEnded) { video.play().catch(function () {}); }
        if (onSeek) onSeek(t, pct);
      }
    }
    function down(e) {
      dragging = true;
      progressEl.classList.add("dragging");
      if (e.preventDefault) e.preventDefault();
      try { if (e.pointerId != null) progressEl.setPointerCapture(e.pointerId); } catch (err) {}
      seekToEvent(e);
    }
    function move(e) { if (dragging) seekToEvent(e); }
    function up() { dragging = false; progressEl.classList.remove("dragging"); }
    if (window.PointerEvent) {
      // Pointer Events: یک مسیر واحد برای لمس و موس — روی کروم اندروید مطمئن‌تر است
      progressEl.addEventListener("pointerdown", down);
      progressEl.addEventListener("pointermove", move);
      progressEl.addEventListener("pointerup", up);
      progressEl.addEventListener("pointercancel", up);
    } else {
      progressEl.addEventListener("mousedown", function (e) { dragging = true; progressEl.classList.add("dragging"); seekToEvent(e); });
      progressEl.addEventListener("touchstart", function (e) { dragging = true; progressEl.classList.add("dragging"); seekToEvent(e); }, { passive: true });
      window.addEventListener("mousemove", function (e) { if (dragging) seekToEvent(e); });
      window.addEventListener("touchmove", function (e) { if (dragging) seekToEvent(e); }, { passive: true });
      window.addEventListener("mouseup", up);
      window.addEventListener("touchend", up);
      window.addEventListener("touchcancel", up);
    }
  };

  global.Controls = Controls;
})(window);