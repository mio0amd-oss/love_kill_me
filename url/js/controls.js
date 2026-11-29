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
      const x = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left;
      const pct = Math.max(0, Math.min(1, x / rect.width));
      if (isFinite(video.duration) && video.duration > 0) {
        const t = pct * video.duration;
        video.currentTime = t;
        if (onSeek) onSeek(t);
      }
    }
    progressEl.addEventListener("mousedown", function (e) { dragging = true; seekToEvent(e); });
    progressEl.addEventListener("touchstart", function (e) { dragging = true; seekToEvent(e); }, { passive: true });
    window.addEventListener("mousemove", function (e) { if (dragging) seekToEvent(e); });
    window.addEventListener("touchmove", function (e) { if (dragging) seekToEvent(e); }, { passive: true });
    window.addEventListener("mouseup", function () { dragging = false; });
    window.addEventListener("touchend", function () { dragging = false; });
  };

  global.Controls = Controls;
})(window);