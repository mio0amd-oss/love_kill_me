(function (global) {
  "use strict";

  function parseTimeSrt(s) {
    // 00:00:01,234
    const m = s.trim().match(/^(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})$/);
    if (!m) return NaN;
    const h = +m[1], mm = +m[2], ss = +m[3];
    let ms = m[4];
    if (ms.length === 1) ms = ms + "00";
    else if (ms.length === 2) ms = ms + "0";
    return h * 3600 + mm * 60 + ss + parseInt(ms, 10) / 1000;
  }

  function parseTimeVtt(s) {
    s = s.trim();
    // may be mm:ss.xxx or hh:mm:ss.xxx
    const parts = s.split(":");
    let h = 0, m = 0, sec = 0;
    if (parts.length === 3) { h = +parts[0]; m = +parts[1]; sec = parseFloat(parts[2]); }
    else if (parts.length === 2) { m = +parts[0]; sec = parseFloat(parts[1]); }
    else { sec = parseFloat(parts[0]); }
    return h * 3600 + m * 60 + sec;
  }

  function parseTimeAss(s) {
    // h:mm:ss.cc
    const m = s.trim().match(/^(\d+):(\d{2}):(\d{2})\.(\d{2})$/);
    if (!m) return NaN;
    const h = +m[1], mm = +m[2], ss = +m[3];
    const cs = +m[4];
    return h * 3600 + mm * 60 + ss + cs / 100;
  }

  function stripAssTags(text) {
    // remove override blocks {...}
    text = text.replace(/\{[^}]*\}/g, "");
    // convert \N \n \h
    text = text.replace(/\\N/g, "\n");
    text = text.replace(/\\n/g, "\n");
    text = text.replace(/\\h/g, "\u00A0");
    return text.trim();
  }

  function parseSRT(text) {
    const cues = [];
    const blocks = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split(/\n\s*\n/);
    for (const block of blocks) {
      const lines = block.trim().split("\n");
      if (lines.length < 2) continue;
      // find timing line
      let ti = -1;
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].indexOf("-->") !== -1) { ti = i; break; }
      }
      if (ti === -1) continue;
      const m = lines[ti].match(/(.+?)\s*-->\s*(.+?)(?:\s|$)/);
      if (!m) continue;
      const start = parseTimeSrt(m[1]);
      const end = parseTimeSrt(m[2]);
      if (isNaN(start) || isNaN(end)) continue;
      const body = lines.slice(ti + 1).join("\n").trim();
      if (!body) continue;
      cues.push({ start: start, end: end, text: body });
    }
    return cues;
  }

  function parseVTT(text) {
    const cues = [];
    const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
    let i = 0;
    // skip header
    while (i < lines.length && !/^WEBVTT/i.test(lines[i].trim())) i++;
    i++;
    // skip until blank
    while (i < lines.length) {
      // skip NOTE/STYLE/REGION blocks
      const trimmed = lines[i].trim();
      if (trimmed === "") { i++; continue; }
      if (/^(NOTE|STYLE|REGION|X-TIMESTAMP)/i.test(trimmed)) {
        // skip until blank
        while (i < lines.length && lines[i].trim() !== "") i++;
        continue;
      }
      // cue id optional
      if (!lines[i].includes("-->")) {
        // could be id line; skip one
        i++;
        if (i >= lines.length) break;
      }
      if (!lines[i].includes("-->")) { i++; continue; }
      const m = lines[i].match(/(.+?)\s*-->\s*(.+?)(?:\s|$)/);
      if (!m) { i++; continue; }
      const start = parseTimeVtt(m[1]);
      const end = parseTimeVtt(m[2]);
      i++;
      const bodyLines = [];
      while (i < lines.length && lines[i].trim() !== "") {
        bodyLines.push(lines[i]);
        i++;
      }
      const body = bodyLines.join("\n").trim();
      if (!isNaN(start) && !isNaN(end) && body) {
        cues.push({ start: start, end: end, text: body });
      }
    }
    return cues;
  }

  function parseASS(text) {
    const cues = [];
    const lines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
    let format = null;
    let inEvents = false;
    for (const raw of lines) {
      const line = raw.trim();
      if (/^\[Events\]/i.test(line)) { inEvents = true; continue; }
      if (/^\[/.test(line) && !/^\[Events\]/i.test(line)) { inEvents = false; continue; }
      if (!inEvents) continue;
      if (/^Format:/i.test(line)) {
        format = line.slice(7).trim().split(",").map(s => s.trim().toLowerCase());
        continue;
      }
      if (/^Dialogue:/i.test(line)) {
        const rest = line.slice(9).trim(); // after "Dialogue:"
        // split into fields based on format count; text is last
        if (!format) format = ["layer","start","end","style","name","marginl","marginr","marginv","effect","text"];
        const fieldCount = format.length;
        // split by comma, but text may contain commas; need first fieldCount-1 splits
        const parts = [];
        let current = "";
        let count = 0;
        // manual split
        let idx = 0;
        // We'll split on comma until we have fieldCount-1 parts, rest is text
        let pos = 0;
        const arr = [];
        let remaining = rest;
        for (let f = 0; f < fieldCount - 1; f++) {
          const comma = remaining.indexOf(",");
          if (comma === -1) { arr.push(remaining); remaining = ""; break; }
          arr.push(remaining.slice(0, comma));
          remaining = remaining.slice(comma + 1);
        }
        arr.push(remaining);
        // map
        const obj = {};
        format.forEach((name, j) => { obj[name] = (arr[j] != null ? arr[j] : "").trim(); });
        const start = parseTimeAss(obj.start || "");
        const end = parseTimeAss(obj.end || "");
        let txt = obj.text || "";
        txt = stripAssTags(txt);
        if (!isNaN(start) && !isNaN(end) && txt) {
          cues.push({ start: start, end: end, text: txt });
        }
      }
    }
    return cues;
  }

  function detectFormat(text, hint) {
    const h = (hint || "").toLowerCase();
    if (h === "vtt") return "vtt";
    if (h === "ass" || h === "ssa") return "ass";
    if (h === "srt") return "srt";
    const t = text.trim();
    if (/^WEBVTT/i.test(t)) return "vtt";
    if (/\[Script Info\]/i.test(t) || /\[Events\]/i.test(t)) return "ass";
    return "srt";
  }

  function parseSubtitles(text, hint) {
    const fmt = detectFormat(text, hint);
    if (fmt === "vtt") return { format: "vtt", cues: parseVTT(text) };
    if (fmt === "ass") return { format: "ass", cues: parseASS(text) };
    return { format: "srt", cues: parseSRT(text) };
  }

  // Subtitle manager
  function SubtitleManager(containerEl) {
    this.container = containerEl; // the text span parent? We'll set textEl
    this.textEl = containerEl.querySelector(".subtitle-text");
    this.tracks = [];
    this.activeId = null;
    this.delay = 0;
    this.settings = {
      fontSize: 1.5,
      color: "#ffffff",
      bg: "rgba(0,0,0,0.55)",
      position: "bottom"
    };
    // جای دلخواه زیرنویس (درصد نسبت به قاب پلیر) که کاربر با کشیدن انتخاب کرده؛
    // در localStorage می‌ماند تا بعد از رفرش هم سر جایش بماند.
    this.posKey = "urlplayer:subPos";
    this.customPos = null;
    try {
      const saved = JSON.parse(localStorage.getItem(this.posKey) || "null");
      if (saved && typeof saved.x === "number" && typeof saved.y === "number") this.customPos = saved;
    } catch (e) {}
    this.applySettings();
    this._bindDrag();
  }

  SubtitleManager.prototype.addTrack = function (track) {
    track.id = track.id || ("tr_" + Math.random().toString(36).slice(2, 8));
    this.tracks.push(track);
    return track;
  };

  SubtitleManager.prototype.removeTrack = function (id) {
    this.tracks = this.tracks.filter(t => t.id !== id);
    if (this.activeId === id) this.activeId = null;
  };

  SubtitleManager.prototype.setActive = function (id) {
    this.activeId = id || null;
    if (!this.activeId) {
      this.textEl.classList.add("hidden");
      this.textEl.textContent = "";
    }
  };

  SubtitleManager.prototype.getActiveTrack = function () {
    return this.tracks.find(t => t.id === this.activeId) || null;
  };

  SubtitleManager.prototype.setDelay = function (d) {
    this.delay = parseFloat(d) || 0;
  };

  SubtitleManager.prototype.setSettings = function (s) {
    if (s.fontSize != null) this.settings.fontSize = s.fontSize;
    if (s.color != null) this.settings.color = s.color;
    if (s.bg != null) this.settings.bg = s.bg;
    if (s.position != null) {
      // عوض کردن «موقعیت» (بالا/پایین) جای دستی را پاک می‌کند
      if (s.position !== this.settings.position) this.clearCustomPosition();
      this.settings.position = s.position;
    }
    this.applySettings();
  };

  SubtitleManager.prototype.applySettings = function () {
    const el = this.textEl;
    el.style.fontSize = this.settings.fontSize + "rem";
    el.style.color = this.settings.color;
    el.style.background = this.settings.bg;
    // جای لایه: اگر کاربر با کشیدن جا انتخاب کرده همان می‌ماند، وگرنه بالا/پایین
    this.applyPosition();
  };

  // جای لایه زیرنویس: customPos (درصد) بر بالا/پایین پیش‌فرض اولویت دارد
  SubtitleManager.prototype.applyPosition = function () {
    const layer = this.container;
    if (this.customPos) {
      layer.classList.add("custom-pos");
      layer.classList.remove("bottom", "top");
      layer.style.left = this.customPos.x + "%";
      layer.style.top = this.customPos.y + "%";
      layer.style.bottom = "auto";
      layer.style.right = "auto";
      // کادر زیرنویس باید همیشه کامل داخل قاب پخش بماند، هر جایی که کشیده شود
      this._clampToFrame();
    } else {
      layer.classList.remove("custom-pos");
      layer.style.left = "";
      layer.style.top = "";
      layer.style.bottom = "";
      layer.style.right = "";
      layer.classList.remove("bottom", "top");
      layer.classList.add(this.settings.position === "top" ? "top" : "bottom");
      // جای پیش‌فرض پایین: وقتی نوار کنترل‌ها دیده می‌شود، کادر بالای آن بایستد
      // تا نوار پیشرفت و دکمه‌ها زیر کادر قایم نشوند
      if (this.settings.position !== "top") {
        const controls = layer.parentElement && layer.parentElement.querySelector(".controls");
        if (controls && !controls.classList.contains("hidden")) {
          const cr = controls.getBoundingClientRect();
          if (cr.height > 0) layer.style.bottom = (cr.height + 10) + "px";
        }
      }
    }
  };

  // کادر را طوری جابه‌جا می‌کند که هیچ قسمتش از قاب پخش بیرون نزند
  SubtitleManager.prototype._clampToFrame = function () {
    const layer = this.container;
    if (!layer || !this.customPos || !layer.parentElement) return;
    const M = 4; // چند پیکسل فاصله از لبه قاب
    for (let i = 0; i < 2; i++) {
      const wr = layer.parentElement.getBoundingClientRect();
      const lr = layer.getBoundingClientRect();
      if (!wr.width || !wr.height || !lr.width || !lr.height) return;
      // حد پایین = بالای نوار کنترل‌ها وقتی دیده می‌شوند؛ وگرنه پایین قاب
      let bottomLimit = wr.bottom - M;
      const controls = layer.parentElement.querySelector(".controls");
      if (controls && !controls.classList.contains("hidden")) {
        const cr = controls.getBoundingClientRect();
        if (cr.height > 0) bottomLimit = Math.min(bottomLimit, cr.top - M);
      }
      let dx = 0, dy = 0;
      if (lr.left < wr.left + M) dx = (wr.left + M) - lr.left;
      else if (lr.right > wr.right - M) dx = (wr.right - M) - lr.right;
      if (lr.top < wr.top + M) dy = (wr.top + M) - lr.top;
      else if (lr.bottom > bottomLimit) dy = bottomLimit - lr.bottom;
      if (!dx && !dy) return;
      this.customPos.x = Math.max(0, Math.min(100, this.customPos.x + (dx / wr.width) * 100));
      this.customPos.y = Math.max(0, Math.min(100, this.customPos.y + (dy / wr.height) * 100));
      layer.style.left = this.customPos.x + "%";
      layer.style.top = this.customPos.y + "%";
    }
  };

  SubtitleManager.prototype.clearCustomPosition = function () {
    this.customPos = null;
    try { localStorage.removeItem(this.posKey); } catch (e) {}
    this.applyPosition();
  };

  SubtitleManager.prototype.resetPosition = function () {
    this.clearCustomPosition();
  };

  // کشیدن زیرنویس با انگشت/ماوس: نگه‌داشتن روی متن + حرکت؛ دو ضربه = بازگشت به جای پیش‌فرض
  SubtitleManager.prototype._bindDrag = function () {
    const el = this.textEl;
    const layer = this.container;
    const self = this;
    let startX = 0, startY = 0, dragging = false, moved = false, holdTimer = null;

    function wrapRect() {
      return layer.parentElement ? layer.parentElement.getBoundingClientRect() : null;
    }
    function isLocked() {
      const wrap = layer.parentElement;
      return wrap && wrap.classList.contains("locked");
    }
    function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

    el.addEventListener("pointerdown", function (e) {
      if (isLocked()) return;
      if (el.classList.contains("hidden")) return; // متنی روی ویدیو نیست که بشود گرفت
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      startX = e.clientX; startY = e.clientY;
      dragging = false; moved = false;
      // نگه‌داشتن ۳۰۰ میلی‌ثانیه: حلقه راهنما دور متن می‌آید که معلوم شود قابل کشیدن است
      holdTimer = setTimeout(function () {
        if (!moved) el.classList.add("drag-hint");
      }, 300);
    });

    el.addEventListener("pointermove", function (e) {
      if (holdTimer == null && !dragging) return;
      const dx = e.clientX - startX, dy = e.clientY - startY;
      if (!dragging && Math.sqrt(dx * dx + dy * dy) > 8) {
        dragging = true; moved = true;
        el.classList.remove("drag-hint");
        layer.classList.add("dragging");
      }
      if (!dragging) return;
      const r = wrapRect();
      if (!r || r.width === 0) return;
      const x = clamp(((e.clientX - r.left) / r.width) * 100, 6, 94);
      const y = clamp(((e.clientY - r.top) / r.height) * 100, 5, 95);
      self.customPos = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
      self.applyPosition();
      e.preventDefault();
    });

    function endDrag() {
      if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
      el.classList.remove("drag-hint");
      if (dragging) {
        dragging = false;
        layer.classList.remove("dragging");
        try { localStorage.setItem(self.posKey, JSON.stringify(self.customPos)); } catch (err) {}
      }
    }
    el.addEventListener("pointerup", endDrag);
    el.addEventListener("pointercancel", endDrag);

    el.addEventListener("dblclick", function () {
      if (isLocked()) return;
      self.resetPosition();
    });
  };

  SubtitleManager.prototype.update = function (time) {
    const track = this.getActiveTrack();
    if (!track) {
      this.textEl.classList.add("hidden");
      this.textEl.textContent = "";
      return;
    }
    const t = time - this.delay;
    let cue = null;
    for (let i = 0; i < track.cues.length; i++) {
      const c = track.cues[i];
      if (t >= c.start && t <= c.end) { cue = c; break; }
    }
    if (cue) {
      this.textEl.textContent = cue.text;
      this.textEl.classList.remove("hidden");
      // موقعیت را همیشه تازه کن تا جای پیش‌فرض و کادر کشیده‌شده
      // با پنهان/نمایان شدن نوار کنترل‌ها هماهنگ بماند
      this.applyPosition();
    } else {
      this.textEl.classList.add("hidden");
      this.textEl.textContent = "";
    }
  };

  SubtitleManager.prototype.clear = function () {
    this.tracks = [];
    this.activeId = null;
    this.textEl.classList.add("hidden");
    this.textEl.textContent = "";
  };

  // رمزگشایی هوشمند بایت‌های زیرنویس: بعضی فایل‌ها (مثلاً خروجی‌های فارسی) ترکیبی از
  // UTF-8 و UTF-16LE هستند و حتی وسط یک خط انکودینگ عوض می‌شود. بعضی فایل‌ها علاوه بر
  // آن، خرابی سیستماتیک دارند: ی (U+06CC) به‌صورت [D8 AC 06] و ک/گ به‌صورت [C2 A9] و
  // [C2 AF] ذخیره شده‌اند (باقی‌مانده تبدیل اشتباه Windows-1256 به UTF-8). این تابع
  // خط‌به‌خط بایت‌ها را می‌خواند و در هر نقطه بهترین تفسیر (UTF-8 یا UTF-16LE) را
  // انتخاب می‌کند و آن خرابی‌های شناخته‌شده را هم ترمیم می‌کند.
  function decodeSubtitleBytes(buf) {
    var bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    function strip(text) { return text.replace(/\u0000/g, "").replace(/^\uFEFF/, ""); }
    // BOM: فایل سالم با یک انکودینگ
    if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
      return strip(new TextDecoder("utf-8").decode(bytes.subarray(3)));
    }
    if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) {
      return strip(new TextDecoder("utf-16le").decode(bytes.subarray(2)));
    }
    if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) {
      return strip(new TextDecoder("utf-16be").decode(bytes.subarray(2)));
    }
    // نشانه خرابی Windows-1256: «ی» خراب‌شده [D8 AC 06]
    var mangled = false;
    for (var mi = 0; mi + 2 < bytes.length; mi++) {
      if (bytes[mi] === 0xD8 && bytes[mi + 1] === 0xAC && bytes[mi + 2] === 0x06) { mangled = true; break; }
    }
    // تقسیم به خط‌ها روی بایت 0x0A (با مصرف 0x00 بعدی برای newline در UTF-16LE)
    var lines = [], start = 0;
    for (var i = 0; i < bytes.length; i++) {
      if (bytes[i] === 0x0A) {
        var next = (i + 1 < bytes.length) ? bytes[i + 1] : -1;
        if (next === 0x06 || next === 0x20) continue; // 0x0A وسط یک کاراکتر (U+060A یا U+200A)، نه انتهای خط
        var lb = bytes.subarray(start, i);
        if (lb.length >= 2 && lb[lb.length - 2] === 0x0D && lb[lb.length - 1] === 0x00) lb = lb.subarray(0, lb.length - 2);
        else if (lb.length >= 1 && lb[lb.length - 1] === 0x0D) lb = lb.subarray(0, lb.length - 1);
        lines.push(lb);
        if (next === 0x00) i++;
        start = i + 1;
      }
    }
    if (start < bytes.length) lines.push(bytes.subarray(start));
    // بایت‌های بالای مجاز برای واحد UTF-16LE (0x20 را کنار گذاشتیم چون «حرف + فاصله» در
    // متن UTF-8 را می‌خورد و خراب می‌کرد)
    var LE_HI = { 0: 1, 6: 1, 7: 1, 251: 1, 252: 1, 253: 1, 254: 1 };
    function isCont(b) { return b >= 0x80 && b <= 0xBF; }
    var td8 = new TextDecoder("utf-8");
    function decodeLine(lb) {
      var s = "", j = 0;
      while (j < lb.length) {
        var b0 = lb[j], b1 = (j + 1 < lb.length) ? lb[j + 1] : -1;
        var b2 = (j + 2 < lb.length) ? lb[j + 2] : -1;
        var b3 = (j + 3 < lb.length) ? lb[j + 3] : -1;
        // ترمیم «ی» خراب‌شده: [D8 AC 06] یعنی «ی»، نه «ج»
        if (b0 === 0xD8 && b1 === 0xAC && b2 === 0x06) { s += "\u06CC"; j += 3; continue; }
        // ترمیم «ک» و «گ» خراب‌شده — فقط در فایل‌هایی که نشانه خرابی را دارند
        if (mangled && b0 === 0xC2 && b1 === 0xA9) { s += "\u06A9"; j += 2; if (lb[j] === 0x06) j += 1; continue; }
        if (mangled && b0 === 0xC2 && b1 === 0xAF) { s += "\u06AF"; j += 2; if (lb[j] === 0x06) j += 1; continue; }
        // ترمیم «چ» خراب‌شده (U+2020 † همان چ است)
        if (mangled && b0 === 0xE2 && b1 === 0x80 && b2 === 0xA0) { s += "\u0686"; j += 3; continue; }
        if ((b0 === 0xD8 || b0 === 0xD9) && isCont(b1)) { s += td8.decode(lb.subarray(j, j + 2)); j += 2; continue; }
        if (b0 >= 0xC2 && b0 <= 0xDF && isCont(b1)) { s += td8.decode(lb.subarray(j, j + 2)); j += 2; continue; }
        if (b0 >= 0xE0 && b0 <= 0xEF && isCont(b1) && isCont(b2)) { s += td8.decode(lb.subarray(j, j + 3)); j += 3; continue; }
        if (b0 >= 0xF0 && b0 <= 0xF4 && isCont(b1) && isCont(b2) && isCont(b3)) { s += td8.decode(lb.subarray(j, j + 4)); j += 4; continue; }
        if (b1 >= 0 && LE_HI[b1]) { s += String.fromCharCode(b0 | (b1 << 8)); j += 2; continue; }
        if (b0 >= 0x20 && b0 <= 0x7E) { s += String.fromCharCode(b0); j += 1; continue; }
        j += 1; // بایت خراب/ناشناخته: رد شو
      }
      return s;
    }
    var out = [];
    for (var li = 0; li < lines.length; li++) out.push(decodeLine(lines[li]));
    return strip(out.join("\n"));
  }

  global.Subtitles = {
    parseSubtitles: parseSubtitles,
    decodeSubtitleBytes: decodeSubtitleBytes,
    SubtitleManager: SubtitleManager
  };
})(window);