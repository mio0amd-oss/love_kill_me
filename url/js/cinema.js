// بسته سینمایی — ژست‌ها، قفل صفحه، تصویر‌در‌تصویر، حالت سینما، Media Session، تایمر خواب
// ماژول جداگانه (مثل extaudio.js) — بدون دست‌کاری app.js و controls.js
(function () {
  "use strict";
  var $ = Utils.$;
  var video = $("#video");
  var moviEl = $("#moviPlayer");
  var wrap = $("#playerWrap");
  var statusEl = $("#statusText");
  if (!video || !wrap) return;
  // عنصر پخش فعال (ویدیوی معمولی یا movi)؛ همه ژست‌ها و دکمه‌ها روی آن کار می‌کنند
  function media() { try { return (window.__urlPlayerMedia && window.__urlPlayerMedia()) || video; } catch (e) { return video; } }
  function mediaEls() { var a = [video]; if (moviEl) a.push(moviEl); return a; }
  function onMedia(ev, fn) { mediaEls().forEach(function (el) { el.addEventListener(ev, fn); }); }

  function setStatus(msg) { if (statusEl) statusEl.textContent = msg || ""; }

  var ICON_PIP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 7h-8v6h8V7zm2-4H3c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H3V5h18v14z"/></svg>';
  var ICON_LOCK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zM9 8V6c0-1.66 1.34-3 3-3s3 1.34 3 3v2H9z"/></svg>';
  var ICON_CINEMA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4h-4z"/></svg>';

  // ---------- لایه بازخورد ژست (ولوم / روشنایی / جلو / ۲×) ----------
  var overlay = document.createElement("div");
  overlay.className = "gesture-overlay";
  overlay.style.display = "none";
  wrap.appendChild(overlay);
  var overlayTimer = null;
  function showOverlay(html) {
    overlay.innerHTML = html;
    overlay.style.display = "flex";
    overlay.classList.add("show");
    clearTimeout(overlayTimer);
    overlayTimer = setTimeout(function () { overlay.classList.remove("show"); overlay.style.display = "none"; }, 900);
  }

  // ---------- روشنایی (با فیلتر CSS روی ویدیو؛ بدون نیاز به CORS) ----------
  var brightness = 1;
  try { var b0 = parseFloat(localStorage.getItem("urlplayer:brightness")); if (isFinite(b0) && b0 >= 0.3 && b0 <= 1.6) brightness = b0; } catch (e) {}
  function applyBrightness() {
    var f = (brightness === 1) ? "" : "brightness(" + brightness + ")";
    video.style.filter = f;
    if (moviEl) moviEl.style.filter = f;
  }
  applyBrightness();

  // ---------- قفل صفحه ----------
  var locked = false;
  var bigPlayBtn = $("#bigPlayBtn");
  var lockBtn = null;
  function isVideoTarget(t) { return t === video || t === moviEl || (bigPlayBtn && (t === bigPlayBtn || bigPlayBtn.contains(t))); }
  function setLocked(v) {
    locked = v;
    wrap.classList.toggle("locked", v);
    if (lockBtn) { lockBtn.classList.toggle("active", v); lockBtn.title = v ? "باز کردن قفل" : "قفل صفحه"; }
    if (v) showOverlay("🔒 قفل شد");
    else showOverlay("🔓 باز شد");
  }
  // مسدود کردن لمس روی ویدیو وقتی قفل است (capture روی playerWrap، قبل از هندلرهای app.js)
  wrap.addEventListener("pointerdown", function (e) {
    if (locked && isVideoTarget(e.target)) { e.stopPropagation(); e.preventDefault(); }
  }, true);
  wrap.addEventListener("click", function (e) {
    if (locked && isVideoTarget(e.target)) { e.stopPropagation(); e.preventDefault(); }
    else if (suppressNextClick && e.target === video) { e.stopPropagation(); e.preventDefault(); suppressNextClick = false; }
  }, true);
  document.addEventListener("keydown", function (e) {
    if (!locked) return;
    var k = e.key;
    if (k === " " || k.indexOf("Arrow") === 0 || k === "f" || k === "F" || k === "m" || k === "M") { e.stopPropagation(); e.preventDefault(); }
  }, true);

  // ---------- ژست‌ها روی ویدیو: نگه‌داشتن ۲×، سوایپ افقی/عمودی ----------
  var suppressNextClick = false;
  var g = null;
  var savedRate = null;
  var HOLD_MS = 450, MOVE_PX = 12;
  try { video.style.touchAction = "none"; if (moviEl) moviEl.style.touchAction = "none"; } catch (e) {}
  onMedia("pointerdown", function (e) {
    if (locked) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    var rect = media().getBoundingClientRect();
    g = {
      x0: e.clientX, y0: e.clientY, t0: Date.now(), mode: null, moved: false, holdFired: false,
      rect: rect, startVol: media().volume, startBright: brightness, startTime: media().currentTime,
      side: e.clientX < rect.left + rect.width / 2 ? "left" : "right"
    };
    g.holdTimer = setTimeout(function () {
      if (!g || g.moved) return;
      g.holdFired = true; g.mode = "hold";
      savedRate = media().playbackRate;
      media().playbackRate = 2;
      showOverlay("⏩ 2×");
    }, HOLD_MS);
  });
  onMedia("pointermove", function (e) {
    if (!g || g.holdFired) return;
    var dx = e.clientX - g.x0, dy = e.clientY - g.y0;
    if (!g.moved && Math.abs(dx) < MOVE_PX && Math.abs(dy) < MOVE_PX) return;
    if (!g.moved) { g.moved = true; clearTimeout(g.holdTimer); g.mode = Math.abs(dx) > Math.abs(dy) ? "h" : "v"; }
    if (g.mode === "h") {
      if (!isFinite(media().duration) || media().duration <= 0) return;
      var frac = dx / g.rect.width * 0.5; // کشیدن در تمام عرض = نصف طول فیلم
      var t = Math.max(0, Math.min(media().duration, g.startTime + frac * media().duration));
      media().currentTime = t;
      var d = t - g.startTime;
      showOverlay((d >= 0 ? "⏩ +" : "⏪ −") + Utils.formatTime(Math.abs(d)));
    } else if (g.mode === "v") {
      var f = -dy / g.rect.height; // بالا = بیشتر
      if (g.side === "right") {
        var v = Math.max(0, Math.min(1, g.startVol + f));
        media().volume = v;
        var vr = $("#volumeRange"); if (vr) vr.value = v;
        showOverlay("🔊 " + Math.round(v * 100) + "%");
      } else {
        var b = Math.max(0.3, Math.min(1.6, g.startBright + f * 0.8));
        brightness = b; applyBrightness();
        try { localStorage.setItem("urlplayer:brightness", String(b)); } catch (err) {}
        showOverlay("☀️ " + Math.round(b * 100) + "%");
      }
    }
  });
  function endGesture() {
    if (!g) return;
    clearTimeout(g.holdTimer);
    var suppress = false;
    if (g.holdFired) {
      media().playbackRate = (savedRate != null && isFinite(savedRate)) ? savedRate : 1;
      savedRate = null; suppress = true;
    } else if (g.moved) { suppress = true; }
    g = null;
    if (suppress) { suppressNextClick = true; setTimeout(function () { suppressNextClick = false; }, 80); }
  }
  onMedia("pointerup", endGesture);
  onMedia("pointercancel", endGesture);

  // ---------- دکمه‌ها در ردیف دوم کنترل‌ها ----------
  var subRow = document.querySelector(".controls-row.sub");
  function makeIconBtn(id, title, svg) {
    var b = document.createElement("button");
    b.className = "icon"; b.id = id; b.type = "button"; b.title = title;
    b.innerHTML = svg;
    return b;
  }
  if (subRow) {
    // تصویر‌در‌تصویر
    var pipBtn = makeIconBtn("pipBtn", "تصویر در تصویر", ICON_PIP);
    if (!document.pictureInPictureEnabled) pipBtn.style.display = "none";
    pipBtn.addEventListener("click", function () {
      (async function () {
        try {
          if (document.pictureInPictureElement === video) { await document.exitPictureInPicture(); return; }
          if (document.fullscreenElement) {
            var fsBtn = $("#fullscreenBtn"); if (fsBtn) fsBtn.click();
            await new Promise(function (r) { setTimeout(r, 600); });
          }
          await media().requestPictureInPicture();
        } catch (err) { setStatus("تصویر در تصویر در دسترس نیست."); }
      })();
    });
    video.addEventListener("enterpictureinpicture", function () { pipBtn.classList.add("active"); });
    video.addEventListener("leavepictureinpicture", function () { pipBtn.classList.remove("active"); });
    subRow.appendChild(pipBtn);
    // قفل صفحه
    lockBtn = makeIconBtn("lockBtn", "قفل صفحه", ICON_LOCK);
    lockBtn.addEventListener("click", function () { setLocked(!locked); });
    subRow.appendChild(lockBtn);
    // حالت سینما
    var cinemaBtn = makeIconBtn("cinemaBtn", "حالت سینما", ICON_CINEMA);
    cinemaBtn.addEventListener("click", function () {
      var on = document.body.classList.toggle("cinema-mode");
      cinemaBtn.classList.toggle("active", on);
      cinemaBtn.title = on ? "خروج از حالت سینما" : "حالت سینما";
    });
    subRow.appendChild(cinemaBtn);
    // تایمر خواب
    var sleepSel = document.createElement("select");
    sleepSel.id = "sleepSelect"; sleepSel.title = "تایمر خواب";
    sleepSel.innerHTML = '<option value="">⏰ خاموش</option><option value="15">⏰ ۱۵ دقیقه</option><option value="30">⏰ ۳۰ دقیقه</option><option value="60">⏰ ۶۰ دقیقه</option>';
    var sleepTimer = null;
    sleepSel.addEventListener("change", function () {
      if (sleepTimer) { clearTimeout(sleepTimer); sleepTimer = null; }
      var min = parseInt(sleepSel.value, 10);
      if (min > 0) {
        sleepTimer = setTimeout(function () {
          media().pause();
          sleepSel.value = "";
          setStatus("تایمر خواب: پخش متوقف شد.");
        }, min * 60000);
        setStatus("تایمر خواب: بعد از " + min + " دقیقه متوقف می‌شود.");
      } else setStatus("");
    });
    subRow.appendChild(sleepSel);
  }

  // ---------- Media Session: کنترل از صفحه قفل ----------
  if ("mediaSession" in navigator) {
    function updateMediaSession() {
      try {
        var url = media().currentSrc || "";
        var title = "پخش ویدیو";
        if (url) {
          var m = decodeURIComponent(url.split("?")[0]).split("/").pop();
          if (m) title = m.replace(/\.[a-z0-9]{2,5}$/i, "");
        }
        navigator.mediaSession.metadata = new MediaMetadata({ title: title, artist: "پلیر URL", album: "subkazani.ir" });
        navigator.mediaSession.playbackState = media().paused ? "paused" : "playing";
      } catch (e) {}
    }
    try {
      navigator.mediaSession.setActionHandler("play", function () { media().play().catch(function () {}); });
      navigator.mediaSession.setActionHandler("pause", function () { media().pause(); });
      navigator.mediaSession.setActionHandler("previoustrack", function () {
        if (window.__urlPlayerPrev) window.__urlPlayerPrev();
        else if (isFinite(media().duration)) media().currentTime = Math.max(0, media().currentTime - 10);
      });
      navigator.mediaSession.setActionHandler("nexttrack", function () {
        if (window.__urlPlayerNext) window.__urlPlayerNext();
        else if (isFinite(media().duration)) media().currentTime = Math.min(media().duration, media().currentTime + 10);
      });
      navigator.mediaSession.setActionHandler("seekto", function (d) { if (d && isFinite(d.seekTime)) media().currentTime = d.seekTime; });
    } catch (e) {}
    onMedia("loadedmetadata", updateMediaSession);
    onMedia("play", function () { try { navigator.mediaSession.playbackState = "playing"; } catch (e) {} });
    onMedia("pause", function () { try { navigator.mediaSession.playbackState = "paused"; } catch (e) {} });
  }
})();
