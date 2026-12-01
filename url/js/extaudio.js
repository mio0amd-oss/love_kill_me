// صوت خارجی (دوبله جدا) برای پلیر URL — نسخه آماده نصب v20261130-12
//
// چرا این فایل جدا نوشته شده:
// - کروم اندروید صوت‌های داخلی فایل مستقیم MKV/MP4 را به پلیر وب نمی‌دهد
//   (video.audioTracks فقط در سافاری کار می‌کند) و هاست فایل‌های Mer
//   (free-dl2.myalphadl.com) هدر CORS نمی‌فرستد، پس movi-player هم
//   نمی‌تواند بایت‌های MKV را بخواند. راهی که می‌ماند: دوبله به‌صورت
//   فایل صوتی جدا (لینک یا فایل روی گوشی) که با یک <audio> ساده هم‌زمان
//   با ویدیو پخش شود. پخش با <audio> معمولی به CORS نیاز ندارد.
// - این ماژول drop-in است: هیچ تغییری در app.js و controls.js لازم نیست.
//   فقط به رویدادهای خودِ عنصر <video> گوش می‌دهد (play/pause/seeked/
//   timeupdate/ratechange/volumechange/ended/loadedmetadata) و صوت خارجی
//   را با آن همگام می‌کند. پس اسکراب نوار پیشرفت، دابل‌تپ ۱۰ ثانیه‌ای،
//   دکمه‌های جلو/عقب، سرعت پخش، ولوم و بی‌صدا — همه خودکار همگام می‌شوند.
//
// نصب (یک بچ، بدون پرامپت اضافه):
// 1) این فایل را در ریپوی love_kill_me زیر url/js/extaudio.js آپلود کن.
// 2) در url/index.html بعد از خط <script src="js/app.js..."> یک خط اضافه کن:
//      <script src="js/extaudio.js?v=20261130-12"></script>
// 3) نسخه (?v=...) همه فایل‌های CSS/JS را به 20261130-12 ببر (درس قبلی:
//    اگر نسخه عوض نشود مرورگر گوشی فایل کش‌شده قدیمی را نگه می‌دارد).
// 4) چند دقیقه صبر کن تا Pages CDN فایل تازه را بدهد، بعد با لینک
//    Porco Rosso + یک فایل صوتی تست روی گوشی Mer چک کن.
//
// تست روی گوشی (دست Mer): لینک فیلم را پخش کن، بعد در کارت «صوت خارجی»
// لینک فایل صوتی دوبله را بده یا فایل را انتخاب کن و «افزودن صوت خارجی»
// را بزن. صدای اصلی فیلم باید قطع و دوبله شنیده شود؛ با کشیدن نوار
// پیشرفت، دوبله هم باید همان‌جا ادامه بدهد. اگر دوبله جلو/عقب بود،
/// «تاخیر صوت» را با ۰٫۵± قدم‌قدم عوض کن.

(function () {
  "use strict";

  var video = document.getElementById("video");
  var playerWrap = document.getElementById("playerWrap");
  var subtitleCard = document.getElementById("subtitleCard");
  if (!video) return; // بدون ویدیو کاری نیست

  var $ = (window.Utils && Utils.$) || function (s) { return document.querySelector(s); };
  var isValidUrl = (window.Utils && Utils.isValidUrl) || function (v) {
    try { var u = new URL(v); return u.protocol === "http:" || u.protocol === "https:"; } catch (e) { return false; }
  };
  var formatTime = (window.Utils && Utils.formatTime) || function (s) {
    s = Math.max(0, Math.floor(s || 0));
    var m = Math.floor(s / 60), ss = s % 60;
    return (m < 10 ? "0" + m : m) + ":" + (ss < 10 ? "0" + ss : ss);
  };

  // عنصر صوت خارجی — مخفی؛ بدون crossorigin (پخش معمولی به CORS نیاز ندارد)
  var audio = document.createElement("audio");
  audio.id = "extAudio";
  audio.preload = "auto";
  audio.style.display = "none";
  (playerWrap || document.body).appendChild(audio);

  var state = {
    active: false,      // صوت خارجی فعال است؟
    label: "",          // نام نمایشی فایل صوتی
    offset: 0,          // تاخیر صوت نسبت به ویدیو (ثانیه)؛ extTime = videoTime + offset
    objectUrl: null,    // اگر از فایل محلی آمد، اینجا نگه داشته می‌شود تا revoke شود
    extMutedNote: false
  };

  var forcingMute = false; // وقتی خودمان video.muted را true می‌کنیم تا صدای اصلی قطع شود
  var syncingVolume = false;
  var lastDriftCheck = 0;

  // ---------- ساخت کارت UI (بعد از کارت زیرنویس، وگرنه بعد از پلیر) ----------
  var card = document.createElement("section");
  card.className = "card ext-audio-card";
  card.id = "extAudioCard";

  var headRow = document.createElement("div");
  headRow.className = "row";
  headRow.style.cssText = "justify-content:space-between;margin-bottom:10px;";
  var title = document.createElement("h3");
  title.textContent = "🎧 صوت خارجی (دوبله)";
  headRow.appendChild(title);
  var toggleBtn = document.createElement("button");
  toggleBtn.className = "btn small ghost";
  toggleBtn.id = "extAudioToggle";
  toggleBtn.textContent = "▲ بستن";
  headRow.appendChild(toggleBtn);
  card.appendChild(headRow);

  var body = document.createElement("div");
  body.className = "ext-audio-body";
  body.id = "extAudioBody";
  card.appendChild(body);

  var hint = document.createElement("div");
  hint.className = "hint";
  hint.textContent = "اگر دوبله فارسی را جدا داری (فایل صوتی یا لینک)، اینجا اضافه کن؛ هم‌زمان با فیلم پخش می‌شود و صدای اصلی فیلم قطع می‌شود. برای فایل‌های MKV که کروم صوت داخلی‌شان را عوض نمی‌کند، همین راه‌حل است.";
  body.appendChild(hint);

  var row = document.createElement("div");
  row.className = "row";
  row.style.marginTop = "10px";
  var urlInput = document.createElement("input");
  urlInput.type = "url";
  urlInput.id = "extAudioUrl";
  urlInput.placeholder = "آدرس فایل صوتی دوبله (mp3/m4a/aac/ogg...)";
  urlInput.autocomplete = "off";
  urlInput.style.cssText = "flex:1;min-width:200px;padding:8px;border-radius:8px;border:1px solid var(--border);background:rgba(0,0,0,.35);color:var(--text);direction:ltr;";
  row.appendChild(urlInput);
  var fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.id = "extAudioFile";
  fileInput.accept = "audio/*,.mp3,.m4a,.aac,.ogg,.opus,.wav,.flac";
  row.appendChild(fileInput);
  body.appendChild(row);

  var row2 = document.createElement("div");
  row2.className = "row";
  row2.style.marginTop = "10px";
  var offsetLabel = document.createElement("label");
  offsetLabel.textContent = "تاخیر صوت (ثانیه):";
  row2.appendChild(offsetLabel);
  var offsetInput = document.createElement("input");
  offsetInput.type = "number";
  offsetInput.id = "extAudioOffset";
  offsetInput.step = "0.1";
  offsetInput.value = "0";
  offsetInput.style.cssText = "width:80px;padding:8px;border-radius:8px;border:1px solid var(--border);background:rgba(0,0,0,.35);color:var(--text);direction:ltr;";
  row2.appendChild(offsetInput);
  var addBtn = document.createElement("button");
  addBtn.className = "btn small primary";
  addBtn.id = "extAudioAddBtn";
  addBtn.textContent = "افزودن صوت خارجی";
  row2.appendChild(addBtn);
  var removeBtn = document.createElement("button");
  removeBtn.className = "btn small ghost";
  removeBtn.id = "extAudioRemoveBtn";
  removeBtn.textContent = "حذف صوت";
  row2.appendChild(removeBtn);
  body.appendChild(row2);

  var statusEl = document.createElement("div");
  statusEl.className = "hint";
  statusEl.id = "extAudioStatus";
  statusEl.style.marginTop = "8px";
  body.appendChild(statusEl);

  if (subtitleCard && subtitleCard.parentNode) {
    subtitleCard.parentNode.insertBefore(card, subtitleCard.nextSibling);
  } else if (playerWrap && playerWrap.parentNode) {
    playerWrap.parentNode.insertBefore(card, playerWrap.nextSibling);
  } else {
    document.body.appendChild(card);
  }

  // باز/بسته شدن کارت، مثل کارت زیرنویس و اتاق‌ها (در گوشی از اول بسته است)
  function setExtAudioCollapsed(collapsed) {
    card.classList.toggle("collapsed", collapsed);
    toggleBtn.textContent = collapsed ? "▼ باز کردن" : "▲ بستن";
  }
  toggleBtn.addEventListener("click", function () {
    setExtAudioCollapsed(!card.classList.contains("collapsed"));
  });
  if (window.innerWidth <= 640) setExtAudioCollapsed(true);

  function setStatus(msg) { statusEl.textContent = msg || ""; }

  // ---------- همگام‌سازی ----------
  function targetTime() {
    var t = video.currentTime + state.offset;
    if (isFinite(audio.duration) && audio.duration > 0) t = Math.min(t, audio.duration);
    return Math.max(0, t);
  }

  function syncExt(force) {
    if (!state.active) return;
    if (!isFinite(video.currentTime)) return;
    var target = targetTime();
    if (!force && isFinite(audio.currentTime) && Math.abs(audio.currentTime - target) < 0.4) return;
    try { audio.currentTime = target; } catch (e) {}
  }

  function activate(label) {
    state.active = true;
    state.label = label || "صوت خارجی";
    audio.volume = video.volume;
    audio.playbackRate = video.playbackRate || 1;
    // صدای اصلی فیلم را قطع کن تا فقط دوبله شنیده شود (با پرچم، تا
    // هندلر volumechange آن را با بی‌صدا شدنِ دوبله اشتباه نگیرد)
    forcingMute = true;
    try { video.muted = true; } catch (e) {}
    forcingMute = false;
    audio.muted = false;
    syncExt(true);
    if (!video.paused) {
      var p = audio.play();
      if (p && p.catch) p.catch(function (err) {
        if (err && err.name === "NotAllowedError") {
          audio.muted = true;
          audio.play().catch(function () {});
          setStatus("صوت خارجی بی‌صدا شروع شد — روی ویدیو بزن تا صدا بیاید.");
          return;
        }
        setStatus("صوت خارجی پخش نشد: " + (err && err.message ? err.message : err));
      });
    }
    setStatus("صوت خارجی فعال شد: " + state.label + " — صدای اصلی فیلم قطع شد.");
  }

  function deactivate(restoreVideoAudio) {
    state.active = false;
    try { audio.pause(); } catch (e) {}
    try { audio.removeAttribute("src"); audio.load(); } catch (e) {}
    if (state.objectUrl) { try { URL.revokeObjectURL(state.objectUrl); } catch (e) {} state.objectUrl = null; }
    if (restoreVideoAudio !== false) { try { video.muted = false; } catch (e) {} }
    urlInput.value = "";
    fileInput.value = "";
    setStatus("");
  }

  // ---------- افزودن صوت: لینک یا فایل ----------
  addBtn.addEventListener("click", function () {
    var file = fileInput.files && fileInput.files[0];
    if (file) {
      if (state.objectUrl) { try { URL.revokeObjectURL(state.objectUrl); } catch (e) {} }
      state.objectUrl = URL.createObjectURL(file);
      audio.src = state.objectUrl;
      activate(file.name);
      return;
    }
    var url = urlInput.value.trim();
    if (!isValidUrl(url)) { setStatus("اول آدرس فایل صوتی را وارد کن یا یک فایل انتخاب کن."); return; }
    if (state.objectUrl) { try { URL.revokeObjectURL(state.objectUrl); } catch (e) {} state.objectUrl = null; }
    audio.src = url;
    var name = url.split("/").pop().split("?")[0] || "صوت خارجی";
    try { name = decodeURIComponent(name); } catch (e) {}
    activate(name);
  });

  fileInput.addEventListener("change", function () {
    if (fileInput.files && fileInput.files[0]) addBtn.click();
  });

  removeBtn.addEventListener("click", function () {
    if (!state.active && !audio.src) { setStatus("صوت خارجی‌ای فعال نیست."); return; }
    deactivate(true);
    setStatus("صوت خارجی حذف شد؛ صدای اصلی فیلم برگشت.");
  });

  offsetInput.addEventListener("input", function () {
    state.offset = parseFloat(offsetInput.value) || 0;
    syncExt(true);
  });

  // ---------- گوش دادن به ویدیو: همه کنترل‌های موجود خودکار همگام می‌شوند ----------
  video.addEventListener("play", function () {
    if (!state.active) return;
    syncExt(true);
    var p = audio.play();
    if (p && p.catch) p.catch(function (err) {
      if (err && err.name === "NotAllowedError") {
        audio.muted = true;
        audio.play().catch(function () {});
        setStatus("صوت خارجی بی‌صدا شروع شد — روی ویدیو بزن تا صدا بیاید.");
      }
    });
  });

  video.addEventListener("pause", function () {
    if (!state.active) return;
    try { audio.pause(); } catch (e) {}
  });

  video.addEventListener("seeked", function () { syncExt(true); });

  video.addEventListener("loadedmetadata", function () { syncExt(true); });

  audio.addEventListener("loadedmetadata", function () { syncExt(true); });

  video.addEventListener("ratechange", function () {
    if (!state.active) return;
    try { audio.playbackRate = video.playbackRate || 1; } catch (e) {}
  });

  // ولوم و بی‌صدا: دکمه بی‌صدا و اسلایدر ولومِ خودِ پلیر، دوبله را هم کنترل می‌کنند.
  // video.muted همیشه true نگه داشته می‌شود تا صدای اصلی شنیده نشود؛
  // وضعیت واقعی بی‌صدا از روی همان تغییری که کاربر زده خوانده می‌شود.
  video.addEventListener("volumechange", function () {
    if (!state.active || syncingVolume) return;
    syncingVolume = true;
    try {
      audio.volume = video.volume;
      if (!forcingMute) audio.muted = video.muted;
      if (!video.muted) {
        forcingMute = true;
        try { video.muted = true; } catch (e) {}
        forcingMute = false;
      }
    } finally { syncingVolume = false; }
  });

  // اصلاح انحراف تدریجی (مثلاً بعد از بافر): هر ثانیه چک کن
  video.addEventListener("timeupdate", function () {
    if (!state.active || video.paused) return;
    var now = Date.now();
    if (now - lastDriftCheck < 1000) return;
    lastDriftCheck = now;
    if (isFinite(audio.currentTime) && Math.abs(audio.currentTime - targetTime()) > 0.6) syncExt(true);
  });

  video.addEventListener("ended", function () {
    if (!state.active) return;
    try { audio.pause(); audio.currentTime = Math.max(0, state.offset); } catch (e) {}
  });
})();
