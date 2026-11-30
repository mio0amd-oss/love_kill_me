// صف پخش + ادامه تماشا — ماژول جداگانه (مثل extaudio.js)، بدون دست‌کاری app.js
(function () {
  "use strict";
  var $ = Utils.$;
  var video = $("#video"), urlInput = $("#urlInput"), playBtn = $("#playBtn");
  var moviEl = $("#moviPlayer");
  var wrap = $("#playerWrap");
  if (!video || !playBtn) return;
  // عنصر پخش فعال (ویدیوی معمولی یا movi)
  function media() { try { return (window.__urlPlayerMedia && window.__urlPlayerMedia()) || video; } catch (e) { return video; } }
  function onMedia(ev, fn) { [video, moviEl].forEach(function (el) { if (el) el.addEventListener(ev, fn); }); }

  var QUEUE_KEY = "urlplayer:queue", HIST_KEY = "urlplayer:history";
  function loadJSON(k, fallback) { try { var v = JSON.parse(localStorage.getItem(k)); return (v && typeof v === "object") ? v : fallback; } catch (e) { return fallback; } }
  function saveJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function titleOf(url) {
    try {
      var s = decodeURIComponent(String(url).split("?")[0]).split("/").pop() || String(url);
      s = s.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[\._\-+]+/g, " ").trim();
      return s || String(url);
    } catch (e) { return String(url); }
  }
  function faNum(x) { var fa = "۰۱۲۳۴۵۶۷۸۹"; return String(x).split("").map(function (c) { return fa[+c] || c; }).join(""); }

  var queue = loadJSON(QUEUE_KEY, []);
  var history = loadJSON(HIST_KEY, []);
  var currentQueueUrl = "";
  var pendingSeek = null;
  var countdown = null;

  // ---------- کارت صف پخش ----------
  var queueCard = document.createElement("section");
  queueCard.className = "card"; queueCard.id = "queueCard";
  queueCard.innerHTML =
    '<div class="row" style="justify-content:space-between;margin-bottom:10px;">' +
    '<h3>صف پخش</h3><div class="row" style="gap:6px;">' +
    '<button class="btn small" id="queuePrevBtn" title="قبلی">⏮</button>' +
    '<button class="btn small" id="queueNextBtn" title="بعدی">⏭</button></div></div>' +
    '<div id="queueList" class="queue-list"></div>' +
    '<div class="hint" id="queueHint">آدرس را در باکس بالا بنویسید و «➕ صف» را بزنید؛ ویدیوها پشت سر هم پخش می‌شوند.</div>';
  // کارت‌ها زیر پلیر می‌نشینند، نه بالای آن
  if (wrap && wrap.parentNode) wrap.parentNode.insertBefore(queueCard, wrap.nextSibling);

  var addBtn = document.createElement("button");
  addBtn.className = "btn"; addBtn.id = "addQueueBtn"; addBtn.type = "button";
  addBtn.textContent = "➕ صف"; addBtn.title = "افزودن به صف پخش";
  if (playBtn.parentNode) playBtn.parentNode.insertBefore(addBtn, playBtn.nextSibling);

  function renderQueue() {
    var list = $("#queueList"); if (!list) return;
    list.innerHTML = "";
    if (!queue.length) { list.innerHTML = '<div class="hint">صف خالی است.</div>'; return; }
    queue.forEach(function (it, i) {
      var row = document.createElement("div");
      row.className = "queue-item" + (it.url === currentQueueUrl ? " current" : "");
      row.innerHTML = '<span class="q-index">' + faNum(i + 1) + '</span>' +
        '<span class="q-title">' + Utils.escapeHtml(it.title) + '</span>' +
        '<button class="btn small q-play" title="پخش">▶</button>' +
        '<button class="btn small ghost q-del" title="حذف">×</button>';
      row.querySelector(".q-play").addEventListener("click", function () { playQueueIndex(i); });
      row.querySelector(".q-del").addEventListener("click", function () { queue.splice(i, 1); saveJSON(QUEUE_KEY, queue); renderQueue(); });
      row.querySelector(".q-title").addEventListener("click", function () { playQueueIndex(i); });
      list.appendChild(row);
    });
  }
  function playQueueIndex(i) {
    var it = queue[i]; if (!it) return;
    currentQueueUrl = it.url;
    cancelCountdown();
    if (urlInput) urlInput.value = it.url;
    playBtn.click();
    renderQueue();
  }
  function playUrl(url) {
    currentQueueUrl = url;
    cancelCountdown();
    if (urlInput) urlInput.value = url;
    playBtn.click();
  }
  function nextInQueue() {
    if (!queue.length) return null;
    var idx = -1;
    for (var i = 0; i < queue.length; i++) { if (queue[i].url === currentQueueUrl) { idx = i; break; } }
    if (idx === -1) {
      // پخش مستقیم (نه از صف): اولین آیتم صف که همان ویدیوی در حال پخش نباشد
      var src = media().currentSrc || "";
      for (var j = 0; j < queue.length; j++) { if (queue[j].url !== src) return queue[j]; }
      return null;
    }
    return queue[idx + 1] || null;
  }
  function prevInQueue() {
    if (!queue.length) return null;
    var idx = -1;
    for (var i = 0; i < queue.length; i++) { if (queue[i].url === currentQueueUrl) { idx = i; break; } }
    if (idx <= 0) return null;
    return queue[idx - 1];
  }
  window.__urlPlayerNext = function () { var n = nextInQueue(); if (n) playQueueIndex(queue.indexOf(n)); };
  window.__urlPlayerPrev = function () { var p = prevInQueue(); if (p) playQueueIndex(queue.indexOf(p)); };

  // ---------- شمارش معکوس پخش خودکار قسمت بعد ----------
  var cd = document.createElement("div");
  cd.className = "countdown-overlay"; cd.style.display = "none";
  if (wrap) wrap.appendChild(cd);
  function cancelCountdown() {
    if (countdown) { clearInterval(countdown.timer); countdown = null; }
    cd.style.display = "none";
  }
  function showCountdown(next) {
    var n = 10;
    cd.innerHTML = '<div class="cd-box"><div class="cd-title">قسمت بعد: ' + Utils.escapeHtml(next.title) + '</div>' +
      '<div class="cd-num" id="cdNum">' + faNum(n) + '</div>' +
      '<div class="row" style="justify-content:center;"><button class="btn small primary" id="cdPlay">پخش الآن</button>' +
      '<button class="btn small ghost" id="cdCancel">لغو</button></div></div>';
    cd.style.display = "flex";
    $("#cdPlay").addEventListener("click", function () { cancelCountdown(); playQueueIndex(queue.indexOf(next)); });
    $("#cdCancel").addEventListener("click", cancelCountdown);
    countdown = { timer: setInterval(function () {
      n -= 1;
      if (n <= 0) { cancelCountdown(); playQueueIndex(queue.indexOf(next)); return; }
      var el = $("#cdNum"); if (el) el.textContent = faNum(n);
    }, 1000) };
  }
  onMedia("ended", function () {
    var next = nextInQueue();
    if (next) showCountdown(next);
  });
  onMedia("loadstart", cancelCountdown);
  // اگر کاربر دستی آدرس دیگری پخش کرد، هایلایت صف را پاک کن
  playBtn.addEventListener("click", function () {
    var u = urlInput ? urlInput.value.trim() : "";
    if (u && u !== currentQueueUrl) {
      var inQ = false;
      for (var i = 0; i < queue.length; i++) { if (queue[i].url === u) { inQ = true; break; } }
      if (inQ) { currentQueueUrl = u; renderQueue(); } // پخش مستقیمِ ویدیویی که در صف هست: هایلایت و «بعدی» درست کار کنند
      else { currentQueueUrl = ""; renderQueue(); }
    }
  });

  // ---------- کارت ادامه تماشا + علاقه‌مندی ----------
  var histCard = document.createElement("section");
  histCard.className = "card"; histCard.id = "historyCard";
  histCard.innerHTML = '<h3 style="margin-bottom:10px;">ادامه تماشا</h3><div id="historyList" class="history-list"></div>';
  if (queueCard.parentNode) queueCard.parentNode.insertBefore(histCard, queueCard.nextSibling);

  function renderHistory() {
    var list = $("#historyList"); if (!list) return;
    list.innerHTML = "";
    var sorted = history.slice().sort(function (a, b) { return ((b.fav ? 1 : 0) - (a.fav ? 1 : 0)) || (b.at - a.at); });
    if (!sorted.length) { list.innerHTML = '<div class="hint">هنوز چیزی تماشا نکرده‌اید.</div>'; return; }
    sorted.forEach(function (it) {
      var pct = (isFinite(it.d) && it.d > 0) ? Math.max(0, Math.min(100, it.t / it.d * 100)) : 0;
      var row = document.createElement("div");
      row.className = "history-item";
      row.innerHTML = '<button class="btn small hist-fav" title="علاقه‌مندی">' + (it.fav ? "♥" : "♡") + '</button>' +
        '<span class="h-info"><span class="h-title">' + Utils.escapeHtml(it.title) + '</span>' +
        '<span class="h-bar"><span class="h-fill" style="width:' + pct + '%"></span></span>' +
        '<span class="h-time">' + Utils.formatTime(it.t) + " / " + Utils.formatTime(it.d) + '</span></span>' +
        '<button class="btn small primary hist-play" title="ادامه">▶</button>' +
        '<button class="btn small ghost hist-del" title="حذف">×</button>';
      row.querySelector(".hist-fav").addEventListener("click", function () { it.fav = !it.fav; saveJSON(HIST_KEY, history); renderHistory(); });
      row.querySelector(".hist-del").addEventListener("click", function () { history = history.filter(function (x) { return x.url !== it.url; }); saveJSON(HIST_KEY, history); renderHistory(); });
      row.querySelector(".hist-play").addEventListener("click", function () { resumeHistory(it); });
      row.querySelector(".h-title").addEventListener("click", function () { resumeHistory(it); });
      list.appendChild(row);
    });
  }
  function resumeHistory(it) {
    pendingSeek = { url: it.url, t: it.t };
    playUrl(it.url);
  }
  onMedia("loadedmetadata", function () {
    if (pendingSeek && media().currentSrc === pendingSeek.url && isFinite(media().duration) && pendingSeek.t < media().duration - 1 && pendingSeek.t > 0) {
      media().currentTime = pendingSeek.t;
    }
    pendingSeek = null;
    renderQueue();
  });
  var lastHistSave = 0;
  function recordHistory() {
    var src = media().currentSrc || "";
    if (!src || src.indexOf("blob:") === 0) return;
    if (!isFinite(media().duration) || media().duration <= 0) return;
  var finished = media().ended || media().currentTime >= media().duration - 1;
    if (media().duration < 60 && media().currentTime < 30 && media().currentTime < media().duration * 0.5 && !finished) return; // کلیپ کوتاه را فقط اگر نصفه یا کامل دیده شده باشد ذخیره کن
    var now = Date.now();
    if (now - lastHistSave < 5000 && !media().paused) return;
    lastHistSave = now;
    var t = media().currentTime; // ویدیوی تمام‌شده با همان زمان پایان ذخیره می‌شود تا نوار پیشرفت پر نشان داده شود؛ ادامه‌دادن آن از اول شروع می‌شود (نگه‌بان pendingSeek)
    var ex = null;
    for (var i = 0; i < history.length; i++) { if (history[i].url === src) { ex = history[i]; break; } }
    if (ex) { ex.t = t; ex.d = media().duration; ex.at = now; }
    else {
      history.unshift({ url: src, title: titleOf(src), t: t, d: media().duration, at: now, fav: false });
      if (history.length > 10) history.length = 10;
    }
    saveJSON(HIST_KEY, history);
    renderHistory();
  }
  onMedia("timeupdate", recordHistory);
  onMedia("pause", recordHistory);
  onMedia("ended", function () { recordHistory(); });

  // ---------- دکمه‌ها ----------
  addBtn.addEventListener("click", function () {
    var statusEl = $("#statusText");
    var url = (urlInput ? urlInput.value.trim() : "") || (media().currentSrc || "");
    if (!Utils.isValidUrl(url)) { if (statusEl) statusEl.textContent = "اول آدرس ویدیو را وارد کنید."; return; }
    for (var i = 0; i < queue.length; i++) { if (queue[i].url === url) { if (statusEl) statusEl.textContent = "این ویدیو در صف هست."; return; } }
    queue.push({ url: url, title: titleOf(url) });
    if (queue.length > 20) queue.shift();
    saveJSON(QUEUE_KEY, queue); renderQueue();
    if (statusEl) statusEl.textContent = "به صف اضافه شد: " + titleOf(url);
  });
  var qp = $("#queuePrevBtn"); if (qp) qp.addEventListener("click", function () { window.__urlPlayerPrev(); });
  var qn = $("#queueNextBtn"); if (qn) qn.addEventListener("click", function () { window.__urlPlayerNext(); });

  renderQueue();
  renderHistory();
})();
