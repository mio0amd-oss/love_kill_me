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
      fontSize: 1.1,
      color: "#ffffff",
      bg: "rgba(0,0,0,0.55)",
      position: "bottom"
    };
    this.applySettings();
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
    if (s.position != null) this.settings.position = s.position;
    this.applySettings();
  };

  SubtitleManager.prototype.applySettings = function () {
    const el = this.textEl;
    el.style.fontSize = this.settings.fontSize + "rem";
    el.style.color = this.settings.color;
    el.style.background = this.settings.bg;
    // position handled by parent layer class
    const layer = this.container;
    layer.classList.remove("bottom", "top");
    layer.classList.add(this.settings.position === "top" ? "top" : "bottom");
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

  global.Subtitles = {
    parseSubtitles: parseSubtitles,
    SubtitleManager: SubtitleManager
  };
})(window);