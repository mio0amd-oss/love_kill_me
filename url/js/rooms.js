// اتاق گفتگو — سروری (MQTT روی WebSocket)
//
// چرا MQTT: گیتهاب‌پیجز فقط فایل استاتیک سرو می‌کند و نمی‌تواند سرور
// اجرا کند؛ و PeerJS هم روی گوشی‌ها جواب نداد (با لینک دعوت هم نمی‌شد
// وارد اتاق شد). پس اتاق‌ها از یک بروکر عمومی MQTT روی WebSocket امن
// استفاده می‌کنند: پیام‌ها، اعضا و همگام‌سازی ویدیو از سرور رد می‌شود،
// بدون اینکه سرورِ خودمان لازم باشد. اتاق با پیام‌های retained روی
// بروکر زنده می‌ماند؛ حتی اگر سازنده‌اش آفلاین شود، بقیه می‌توانند
// ادامه دهند و میزبان جدید از بین اعضا انتخاب می‌شود. آخرین نفری که
// اتاق را ترک کند، اتاق را کامل پاک می‌کند.
(function () {
  "use strict";

  const $ = Utils.$;

  const els = {
    userName: null,
    roomName: null,
    roomType: null,
    roomPassword: null,
    createRoomBtn: null,
    joinRoomId: null,
    joinRoomPassword: null,
    joinRoomBtn: null,
    roomStatus: null,
    currentRoomPanel: null,
    currentRoomName: null,
    currentRoomType: null,
    currentRoomHost: null,
    currentRoomCount: null,
    inviteLink: null,
    copyInviteBtn: null,
    membersList: null,
    chatMessages: null,
    chatInput: null,
    sendChatBtn: null,
    leaveRoomBtn: null,
    hostControls: null,
    roomsCard: null,
    roomsToggle: null,
    miniChat: null,
    miniChatHeader: null,
    miniChatTitle: null,
    livePublicRooms: null,
    miniChatCloseBtn: null,
    miniChatJoin: null,
    miniChatRoomInput: null,
    miniChatJoinBtn: null,
    miniChatMsgsSlot: null,
    miniChatInputSlot: null,
    chatInputRow: null
  };

  const state = {
    client: null,          // Paho MQTT client
    brokerIdx: 0,
    connecting: false,
    myClientId: null,
    isHost: false,
    amMuted: false,
    hostId: null,          // شناسه میزبان فعلی اتاق
    currentRoom: null,     // {name, type, hostName, isHost, _password}
    members: new Map(),    // clientId -> {id, name, at, muted}
    messages: [],
    seenMsgIds: new Set(),
    myMsgIds: [],          // شناسه پیام‌های retained شناخته‌شده (برای پاک‌سازی اتاق)
    userName: "کاربر",
    applyingRemoteSync: false,
    lastSyncTs: 0,
    loadingHistory: false,
    loadingTimer: null,
    joinWait: null,        // {name, type, password, asCreate, gotInfo, info, timer, joinTimer}
    heartbeatTimer: null,
    pruneTimer: null,
    roomBase: null,        // پیشوند تاپیک اتاق فعلی
    roomInfo: null,        // اطلاعات retained اتاق (name/type/createdAt)
    abandonCheckTimer: null,
    roomState: null,       // آخرین وضعیت پخش retained اتاق (/state)
    lastStateVersion: null,
    stateVersion: 0,
    stateTimer: null,      // انتشار دوره‌ای وضعیت (فقط میزبان)
    roomRate: 1,
    lastSeekSent: null,    // {time, at} — حذف تکرار seeked/seeking برای یک زمان
    lastLoadAttempt: null, // {url, at} — آخرین باری که ویدیوی میزبان را بارگذاری کردیم
    pendingStateData: null, // تازه‌ترین وضعیت رسیده، وقتی بارگذاری ویدیو هنوز تمام نشده
    iAmHostEver: false,    // این گوشی در این اتاق میزبان شده؛ هیچ‌وقت وضعیت پخش دیگری را اعمال نمی‌کند
    lastRemoteSeek: null,  // {time, at} — آخرین seek اعمال‌شده از روی دستور میزبان
    lastRemoteApplyAt: 0,  // آخرین باری که وضعیت میزبان روی پخش اعمال شد
    lastSeekAppliedAt: 0,  // آخرین باری که یک seek از راه دور واقعاً اعمال شد (برای ادغام seekهای پشت سر هم)
    pendingSeekTarget: null, // {time, playing, rate} — تازه‌ترین seek معلقِ ادغام‌شده
    pendingSeekTimer: null,
    remotePlayPending: false,  // play از راه دور در راه است؛ رویداد play بعدی پژواک است نه دستور کاربر
    remotePausePending: false, // pause از راه دور در راه است؛ رویداد pause بعدی پژواک است
    syncGen: 0, // نسل همگام‌سازی؛ با هر ورود/خروج عوض می‌شود تا تایمرهای قدیمی روی ویدیوی جدید اثر نکنند
    directory: new Map() // اتاق‌های عمومی باز (فهرست مشترک روی بروکر)
  };

  const MAX_MESSAGES = 200;
  const MAX_MSG_LEN = 500;
  const MAX_NAME_LEN = 30;
  const RATE_WINDOW_MS = 10000;
  const RATE_MAX = 6;
  // اتاقی که ۱۵ دقیقه هیچ‌کس توش نباشد حذف می‌شود (قانون ارباب)
  const EMPTY_DELETE_MS = 15 * 60 * 1000;
  const rateBuckets = new Map(); // clientId -> timestamps[]

  const BROKERS = [
    // Eclipse اول است چون روی پورت ۴۴۳ (پورت استاندارد HTTPS) کار می‌کند و
    // از فایروال‌ها و شبکه‌های محدود راحت‌تر رد می‌شود؛ EMQX و HiveMQ پشتیبان‌اند.
    { host: "mqtt.eclipseprojects.io", port: 443, path: "/mqtt" },
    { host: "broker.emqx.io", port: 8084, path: "/mqtt" },
    { host: "broker.hivemq.com", port: 8884, path: "/mqtt" }
  ];
  const TOPIC_ROOT = "urlplayer/v1/rooms/";
  const DIRECTORY_ROOT = "urlplayer/v1/directory/";
  const DIRECTORY_STALE_MS = 120000; // ورودی دایرکتوری که ۲ دقیقه تازه نشده باشد، قدیمی است
  const BROKER_IDX_KEY = "urlplayer:brokerIdx";
  const HEARTBEAT_MS = 25000;
  const PRUNE_AFTER_MS = 90000;

  let toastTimer = null;
  let rateRestoreTimer = null;  // برگرداندن سرعت به نرخ اتاق بعد از اصلاح نرم اختلاف
  var mediaLoadPending = null;  // {url, timer} — بارگذاری ویدیوی میزبان برای تازه‌وارد

  // ---------- پنل چت کوچک روی فیلم ----------
  const MINI_CHAT_POS_KEY = "urlplayer:miniChatPos";
  const MINI_CHAT_SIZE_KEY = "urlplayer:miniChatSize";
  var miniChatOpen = false;
  var miniChatPos = null; // {x, y} درصد نسبت به playerWrap
  var chatHome = null;    // جای اصلی پیام‌ها و ردیف ورودی در کارت اتاق
  try { miniChatPos = JSON.parse(localStorage.getItem(MINI_CHAT_POS_KEY) || "null"); } catch (e) { miniChatPos = null; }

  function setStatus(msg) {
    if (els.roomStatus) els.roomStatus.textContent = msg || "";
    var mini = document.getElementById("miniChatStatus");
    if (mini) mini.textContent = msg || "";
  }

  // ---------- شناسه قطعی اتاق از روی نام (برای تاپیک MQTT) ----------
  function hashName(str) {
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    const s = String(str).trim().toLowerCase();
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
      h2 = Math.imul(h2 ^ (c + 0x9e3779b9), 16777619) >>> 0;
    }
    return (h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0")).slice(0, 10);
  }
  function topicBase(name) { return TOPIC_ROOT + hashName(name); }

  function sanitizeName(n) {
    n = (n == null ? "" : String(n)).trim().replace(/[\r\n]/g, " ");
    if (!n) n = "کاربر";
    return n.slice(0, MAX_NAME_LEN);
  }
  function sanitizeText(t) {
    t = (t == null ? "" : String(t)).trim().replace(/[\u0000-\u001F\u007F]/g, "");
    return t.slice(0, MAX_MSG_LEN);
  }
  function newId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  function rateOk(clientId) {
    const arr = rateBuckets.get(clientId) || [];
    const cutoff = Date.now() - RATE_WINDOW_MS;
    const recent = arr.filter(t => t > cutoff);
    if (recent.length >= RATE_MAX) { rateBuckets.set(clientId, recent); return false; }
    recent.push(Date.now());
    rateBuckets.set(clientId, recent);
    return true;
  }

  // ---------- فهرست عمومی اتاق‌های باز ----------
  function directoryTopic(name) { return DIRECTORY_ROOT + hashName(name); }
  // هر عضو اتاق عمومی (نه فقط میزبان) ورودی دایرکتوری را تازه می‌کند تا
  // با رفتن میزبان هم اتاق از فهرست نیفتد؛ اتاق خصوصی هرگز اینجا نمی‌آید
  function publishDirectoryEntry() {
    if (!state.currentRoom || !state.roomBase) return;
    if (state.currentRoom.type === "private") return;
    publish(directoryTopic(state.currentRoom.name), {
      name: state.currentRoom.name,
      members: Math.max(1, state.members.size),
      createdAt: (state.roomInfo && state.roomInfo.createdAt) || Date.now(),
      updatedAt: Date.now()
    }, true, 1);
  }
  function onDirectory(hash, data) {
    if (!hash) return;
    if (!data || !data.name) state.directory.delete(hash);
    // تازگی ورودی را با ساعت همین گوشی بسنج، نه ساعت فرستنده
    else state.directory.set(hash, { name: data.name, members: data.members, createdAt: data.createdAt, updatedAt: Date.now() });
    renderDirectory();
  }
  function renderDirectory() {
    if (!els.livePublicRooms) return;
    const now = Date.now();
    const list = Array.from(state.directory.values())
      .filter(function (e) { return e && e.name && e.updatedAt && now - e.updatedAt <= DIRECTORY_STALE_MS; })
      .sort(function (a, b) { return (b.members || 0) - (a.members || 0); });
    els.livePublicRooms.innerHTML = "";
    if (!list.length) {
      els.livePublicRooms.innerHTML = '<div class="hint">الان اتاق عمومی بازی نیست — با «ایجاد اتاق» یکی بساز تا اینجا دیده شود.</div>';
      return;
    }
    list.forEach(function (e) {
      const div = document.createElement("div");
      div.className = "room-card";
      div.innerHTML =
        '<div class="room-card-title">' + Utils.escapeHtml(e.name) + '</div>' +
        '<div class="room-card-meta">عمومی • 👥 ' + (e.members || 1) + ' نفر</div>' +
        '<div class="row" style="margin-top:8px;"><button class="btn small">پیوستن</button></div>';
      div.querySelector("button").addEventListener("click", function () { joinRoomByName(e.name, "", "public"); });
      els.livePublicRooms.appendChild(div);
    });
  }
  // وصل شدن به بروکر فقط برای دیدن فهرست (بدون ورود به اتاق)
  function connectDirectory() {
    if (!mqttReady()) return;
    if (state.client && state.client.isConnected()) {
      try { state.client.subscribe(DIRECTORY_ROOT + "+"); } catch (e) {}
      renderDirectory();
      return;
    }
    connectToBroker(function () {
      try { state.client.subscribe(DIRECTORY_ROOT + "+"); } catch (e) {}
      renderDirectory();
    });
  }

  // ---------- رندر اتاق و پیام‌ها ----------
  function memberList() {
    const list = Array.from(state.members.values()).map(function (m) {
      return { peerId: m.id, name: m.name, isHost: m.id === state.hostId, muted: !!m.muted };
    });
    list.sort(function (a, b) { return (b.isHost ? 1 : 0) - (a.isHost ? 1 : 0); });
    return list;
  }
  function renderMembers() {
    if (!els.membersList) return;
    els.membersList.innerHTML = "";
    memberList().forEach(function (m) {
      const div = document.createElement("div");
      div.className = "member-item" + (m.isHost ? " host" : "") + (m.muted ? " muted" : "");
      let actions = "";
      if (state.currentRoom && state.currentRoom.isHost && !m.isHost) {
        actions = '<div class="member-actions">' +
          '<button class="btn small ghost" data-mute="' + m.peerId + '">' + (m.muted ? "فعال" : "بی‌صدا") + '</button>' +
          '<button class="btn small ghost" data-remove="' + m.peerId + '">حذف</button>' +
          '</div>';
      }
      div.innerHTML =
        '<div class="member-name">' + Utils.escapeHtml(m.name) + (m.isHost ? ' <span class="host-badge">میزبان</span>' : '') + (m.muted ? ' <span class="muted-badge">بی‌صدا</span>' : '') + '</div>' +
        actions;
      const muteBtn = div.querySelector("[data-mute]");
      if (muteBtn) muteBtn.addEventListener("click", function () { toggleMute(m.peerId); });
      const removeBtn = div.querySelector("[data-remove]");
      if (removeBtn) removeBtn.addEventListener("click", function () {
        if (!confirm("این کاربر حذف شود؟")) return;
        kickMember(m.peerId);
      });
      els.membersList.appendChild(div);
    });
  }
  function updateRoomHeader() {
    if (!state.currentRoom) return;
    if (els.currentRoomName) els.currentRoomName.textContent = state.currentRoom.name;
    if (els.currentRoomType) els.currentRoomType.textContent = state.currentRoom.type === "private" ? "خصوصی" : "عمومی";
    let hostName = state.currentRoom.hostName || "";
    if (state.hostId) {
      const h = state.members.get(state.hostId);
      if (h) hostName = h.name;
    }
    if (els.currentRoomHost) els.currentRoomHost.textContent = hostName;
    if (els.currentRoomCount) els.currentRoomCount.textContent = state.members.size;
    if (els.inviteLink) els.inviteLink.value = window.location.origin + window.location.pathname + "?room=" + encodeURIComponent(state.currentRoom.name);
    if (els.hostControls) els.hostControls.style.display = state.currentRoom.isHost ? "" : "none";
  }
  function renderCurrentRoom() {
    if (!els.currentRoomPanel) return;
    els.currentRoomPanel.style.display = "";
    updateRoomHeader();
  }
  function hideCurrentRoom() {
    if (els.currentRoomPanel) els.currentRoomPanel.style.display = "none";
    if (els.chatMessages) els.chatMessages.innerHTML = "";
    if (els.membersList) els.membersList.innerHTML = "";
  }
  function appendMessage(msg) {
    if (!els.chatMessages) return;
    const div = document.createElement("div");
    div.className = "chat-msg" + (msg.system ? " system" : "") + (msg.senderId === state.myClientId ? " mine" : "");
    div.setAttribute("data-msg-id", msg.id);
    const time = new Date(msg.timestamp).toLocaleTimeString("fa-IR");
    let html = "";
    if (!msg.system) {
      html += '<div class="msg-meta"><span class="msg-name">' + Utils.escapeHtml(msg.senderName) + '</span><span class="msg-time">' + time + '</span></div>';
    }
    html += '<div class="msg-text">' + Utils.escapeHtml(msg.text) + '</div>';
    if (state.currentRoom && state.currentRoom.isHost && !msg.system && msg.senderId !== state.myClientId) {
      html += '<div class="msg-actions"><button class="btn small ghost" data-del="' + msg.id + '">حذف</button></div>';
    }
    div.innerHTML = html;
    const delBtn = div.querySelector("[data-del]");
    if (delBtn) delBtn.addEventListener("click", function () { deleteMessage(msg.id); });
    els.chatMessages.appendChild(div);
    els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
  }
  function appendSystem(text) {
    appendMessage({ id: "sys_" + Date.now(), system: true, senderName: "سیستم", text: text, timestamp: Date.now() });
  }
  function renderMessages(scroll) {
    if (!els.chatMessages) return;
    els.chatMessages.innerHTML = "";
    state.messages.forEach(appendMessage);
    if (scroll) els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
  }
  function pushHistory(msg) {
    state.messages.push(msg);
    if (state.messages.length > MAX_MESSAGES) state.messages.shift();
  }

  // ---------- اعلان پیام در فول‌اسکرین (بالا راست، فونت کوچک) ----------
  function showChatToast(name, text) {
    const toast = document.getElementById("chatToast");
    if (!toast) return;
    const isFs = !!(document.fullscreenElement || document.webkitFullscreenElement);
    if (!isFs) return;
    toast.innerHTML = "<b>" + Utils.escapeHtml(name) + ":</b> " + Utils.escapeHtml(String(text).slice(0, 80));
    toast.classList.remove("hidden");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.classList.add("hidden"); }, 5000);
  }

  // ---------- دکمه چت روی ویدیو: با نوار کنترل می‌آید و می‌رود، با پیام تازه پررنگ‌تر می‌شود ----------
  var unreadChatCount = 0;
  var chatFabNotifyTimer = null;
  function notifyChatFab() {
    var fab = document.getElementById("chatFab");
    var badge = document.getElementById("chatFabBadge");
    if (!fab) return;
    unreadChatCount++;
    if (badge) {
      badge.textContent = unreadChatCount > 9 ? "9+" : String(unreadChatCount);
      badge.classList.remove("hidden");
    }
    fab.classList.add("notify");
    if (chatFabNotifyTimer) clearTimeout(chatFabNotifyTimer);
    chatFabNotifyTimer = setTimeout(function () {
      fab.classList.remove("notify");
      chatFabNotifyTimer = null;
    }, 5000);
  }
  function resetChatFab() {
    unreadChatCount = 0;
    var fab = document.getElementById("chatFab");
    var badge = document.getElementById("chatFabBadge");
    if (badge) badge.classList.add("hidden");
    if (fab) fab.classList.remove("notify");
    if (chatFabNotifyTimer) { clearTimeout(chatFabNotifyTimer); chatFabNotifyTimer = null; }
  }
  function openChatFromFab() {
    resetChatFab();
    openMiniChat();
  }
  // پنل کوچک همان‌جا روی فیلم باز می‌شود؛ بدون خروج از تمام‌صفحه و بدون اسکرول
  function openMiniChat() {
    var wrap = document.getElementById("playerWrap");
    if (wrap && wrap.classList.contains("locked")) return;
    if (!els.miniChat) return;
    miniChatOpen = true;
    // پیام‌ها و ردیف ورودی را از کارت اتاق به داخل پنل منتقل کن (همان عنصرها، نه کپی)
    if (els.chatMessages && els.miniChatMsgsSlot) els.miniChatMsgsSlot.appendChild(els.chatMessages);
    if (els.chatInputRow && els.miniChatInputSlot) els.miniChatInputSlot.appendChild(els.chatInputRow);
    els.miniChat.classList.remove("hidden");
    var fab = document.getElementById("chatFab");
    if (fab) fab.style.display = "none";
    syncMiniChat();
    applyMiniChatPosition();
    applyMiniChatSize();
  }
  function closeMiniChat() {
    miniChatOpen = false;
    // پیام‌ها و ردیف ورودی را به جای اولشان در کارت اتاق برگردان
    if (chatHome) {
      if (els.chatMessages && chatHome.msgParent) chatHome.msgParent.insertBefore(els.chatMessages, chatHome.msgNext);
      if (els.chatInputRow && chatHome.rowParent) chatHome.rowParent.insertBefore(els.chatInputRow, chatHome.rowNext);
    }
    if (els.miniChat) els.miniChat.classList.add("hidden");
    var fab = document.getElementById("chatFab");
    if (fab) fab.style.display = "";
  }
  function syncMiniChat() {
    if (!els.miniChat || !miniChatOpen) return;
    var inRoom = !!state.currentRoom;
    if (els.miniChatTitle) els.miniChatTitle.textContent = inRoom ? state.currentRoom.name : "گفتگو";
    if (els.miniChatJoin) els.miniChatJoin.style.display = inRoom ? "none" : "";
    if (els.miniChatMsgsSlot) els.miniChatMsgsSlot.style.display = inRoom ? "" : "none";
    if (els.miniChatInputSlot) els.miniChatInputSlot.style.display = inRoom ? "" : "none";
    if (inRoom && els.chatMessages) els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
  }
  // اندازه ذخیره‌شده پنل (درصد از قاب پخش) — با کشیدن لبه‌ها عوض می‌شود؛
  // مقدار قدیمی "large"/"small" دکمه ⤢ نادیده گرفته می‌شود
  function applyMiniChatSize() {
    if (!els.miniChat) return;
    var s = null;
    try { s = JSON.parse(localStorage.getItem(MINI_CHAT_SIZE_KEY) || "null"); } catch (e) {}
    if (s && isFinite(s.w) && isFinite(s.h)) {
      els.miniChat.style.width = Math.max(10, Math.min(98, s.w)) + "%";
      els.miniChat.style.height = Math.max(10, Math.min(98, s.h)) + "%";
    }
  }
  // تغییر اندازه با کشیدن لبه‌ها و گوشه‌ها — با موس (دسکتاپ) و انگشت (موبایل)
  // یکی است، چون Pointer Events هر دو را می‌گیرد؛ به هر اندازه دلخواه
  function bindMiniChatResize() {
    var panel = els.miniChat;
    var wrap = document.getElementById("playerWrap");
    if (!panel || !wrap) return;
    ["n", "s", "e", "w", "ne", "nw", "se", "sw"].forEach(function (d) {
      var h = document.createElement("div");
      h.className = "mini-chat-resize " + d;
      h.dataset.dir = d;
      panel.appendChild(h);
    });
    var MIN_W = 180, MIN_H = 120, MARGIN = 4;
    function isLocked() { return wrap.classList.contains("locked"); }
    panel.querySelectorAll(".mini-chat-resize").forEach(function (handle) {
      handle.addEventListener("pointerdown", function (e) {
        if (isLocked() || !miniChatOpen) return;
        e.stopPropagation();
        e.preventDefault();
        try { handle.setPointerCapture(e.pointerId); } catch (err) {}
        // جای فعلی پنل را به left/top پیکسلی تبدیل کن تا کشیدن لبه چپ/بالا هم درست کار کند
        var wr = wrap.getBoundingClientRect();
        var pr = panel.getBoundingClientRect();
        panel.style.left = (pr.left - wr.left) + "px";
        panel.style.top = (pr.top - wr.top) + "px";
        panel.style.right = "auto";
        panel.style.bottom = "auto";
        panel.style.width = pr.width + "px";
        panel.style.height = pr.height + "px";
        var dir = handle.dataset.dir;
        var st = { dir: dir, x: e.clientX, y: e.clientY, left: pr.left - wr.left, top: pr.top - wr.top, w: pr.width, h: pr.height, wrapW: wr.width, wrapH: wr.height };
        function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
        function move(ev) {
          var dx = ev.clientX - st.x, dy = ev.clientY - st.y;
          var left = st.left, top = st.top, w = st.w, h = st.h;
          if (st.dir.indexOf("e") !== -1) w = st.w + dx;
          if (st.dir.indexOf("s") !== -1) h = st.h + dy;
          if (st.dir.indexOf("w") !== -1) { w = st.w - dx; left = st.left + dx; }
          if (st.dir.indexOf("n") !== -1) { h = st.h - dy; top = st.top + dy; }
          // کمترین اندازه برای اینکه هنوز قابل استفاده بماند؛ بیشترین اندازه
          // تقریباً کل قاب — دید کاربر را محدود نمی‌کنیم
          if (w < MIN_W) { if (st.dir.indexOf("w") !== -1) left -= (MIN_W - w); w = MIN_W; }
          if (h < MIN_H) { if (st.dir.indexOf("n") !== -1) top -= (MIN_H - h); h = MIN_H; }
          if (left < MARGIN) { if (st.dir.indexOf("w") !== -1) w -= (MARGIN - left); left = MARGIN; }
          if (top < MARGIN) { if (st.dir.indexOf("n") !== -1) h -= (MARGIN - top); top = MARGIN; }
          if (left + w > st.wrapW - MARGIN) w = st.wrapW - MARGIN - left;
          if (top + h > st.wrapH - MARGIN) h = st.wrapH - MARGIN - top;
          if (w < MIN_W) w = MIN_W;
          if (h < MIN_H) h = MIN_H;
          panel.style.left = left + "px";
          panel.style.top = top + "px";
          panel.style.width = w + "px";
          panel.style.height = h + "px";
          if (ev.preventDefault) ev.preventDefault();
        }
        function up() {
          handle.removeEventListener("pointermove", move);
          handle.removeEventListener("pointerup", up);
          handle.removeEventListener("pointercancel", up);
          // جای و اندازه را به درصد ذخیره کن تا بعد از رفرش و چرخش گوشی هم بماند
          var wr2 = wrap.getBoundingClientRect();
          var pr2 = panel.getBoundingClientRect();
          if (wr2.width && wr2.height) {
            miniChatPos = { x: Math.round(((pr2.left - wr2.left) / wr2.width) * 1000) / 10, y: Math.round(((pr2.top - wr2.top) / wr2.height) * 1000) / 10 };
            panel.style.left = miniChatPos.x + "%";
            panel.style.top = miniChatPos.y + "%";
            panel.style.width = (Math.round((pr2.width / wr2.width) * 1000) / 10) + "%";
            panel.style.height = (Math.round((pr2.height / wr2.height) * 1000) / 10) + "%";
            try {
              localStorage.setItem(MINI_CHAT_POS_KEY, JSON.stringify(miniChatPos));
              localStorage.setItem(MINI_CHAT_SIZE_KEY, JSON.stringify({
                w: Math.round((pr2.width / wr2.width) * 1000) / 10,
                h: Math.round((pr2.height / wr2.height) * 1000) / 10
              }));
            } catch (err) {}
          }
        }
        handle.addEventListener("pointermove", move);
        handle.addEventListener("pointerup", up);
        handle.addEventListener("pointercancel", up);
      });
    });
  }
  // جای پیش‌فرض: پایین‌راست، بالای نوار کنترل (مثل دکمه چت)؛ یا جای ذخیره‌شده
  function applyMiniChatPosition() {
    if (!els.miniChat) return;
    if (miniChatPos) {
      els.miniChat.style.left = miniChatPos.x + "%";
      els.miniChat.style.top = miniChatPos.y + "%";
      els.miniChat.style.right = "auto";
      els.miniChat.style.bottom = "auto";
      return;
    }
    els.miniChat.style.left = "";
    els.miniChat.style.top = "";
    els.miniChat.style.right = "12px";
    var controls = document.getElementById("controls");
    els.miniChat.style.bottom = ((controls ? controls.offsetHeight : 120) + 10) + "px";
  }
  function resetMiniChatPosition() {
    miniChatPos = null;
    try { localStorage.removeItem(MINI_CHAT_POS_KEY); } catch (e) {}
    // دابل‌کلیک روی هدر، اندازه را هم به پیش‌فرض برمی‌گرداند
    try { localStorage.removeItem(MINI_CHAT_SIZE_KEY); } catch (e) {}
    if (els.miniChat) { els.miniChat.style.width = ""; els.miniChat.style.height = ""; }
    applyMiniChatPosition();
  }
  // کشیدن پنل از روی هدر — همان الگوی زیرنویس: Pointer Events، آستانه ۸px، موقعیت درصدی
  function bindMiniChatDrag() {
    var header = els.miniChatHeader;
    var panel = els.miniChat;
    var wrap = document.getElementById("playerWrap");
    if (!header || !panel || !wrap) return;
    var startX = 0, startY = 0, offX = 0, offY = 0, dragging = false;
    function isLocked() { return wrap.classList.contains("locked"); }
    function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
    header.addEventListener("pointerdown", function (e) {
      if (isLocked() || !miniChatOpen) return;
      if (e.target.closest("button")) return;
      // بدون preventDefault اینجا: جلوگیری از pointerdown باعث می‌شود
      // کلیک و دابل‌کلیک روی هدر اصلاً ساخته نشوند (باگ v31)
      try { header.setPointerCapture(e.pointerId); } catch (err) {}
      var r = panel.getBoundingClientRect();
      startX = e.clientX; startY = e.clientY;
      offX = e.clientX - r.left; offY = e.clientY - r.top;
      dragging = false;
    });
    header.addEventListener("pointermove", function (e) {
      var dx = e.clientX - startX, dy = e.clientY - startY;
      if (!dragging && Math.sqrt(dx * dx + dy * dy) > 8) { dragging = true; e.preventDefault(); }
      if (!dragging) return;
      var wr = wrap.getBoundingClientRect();
      var pr = panel.getBoundingClientRect();
      if (!wr.width || !wr.height) return;
      // کادر پنل کامل داخل قاب بماند و زیر نوار کنترل‌های دیده‌شده نرود
      var maxLeft = Math.max(0, wr.width - pr.width - 4);
      var maxTop = wr.height - pr.height - 4;
      var controls = wrap.querySelector(".controls");
      if (controls && !controls.classList.contains("hidden")) {
        var cr = controls.getBoundingClientRect();
        if (cr.height > 0) maxTop = Math.min(maxTop, cr.top - wr.top - pr.height - 4);
      }
      var left = clamp(e.clientX - offX - wr.left, 4, Math.max(4, maxLeft));
      var top = clamp(e.clientY - offY - wr.top, 4, Math.max(4, maxTop));
      miniChatPos = { x: Math.round((left / wr.width) * 1000) / 10, y: Math.round((top / wr.height) * 1000) / 10 };
      panel.style.left = miniChatPos.x + "%";
      panel.style.top = miniChatPos.y + "%";
      panel.style.right = "auto";
      panel.style.bottom = "auto";
      e.preventDefault();
    });
    function endDrag() {
      if (dragging) {
        dragging = false;
        try { localStorage.setItem(MINI_CHAT_POS_KEY, JSON.stringify(miniChatPos)); } catch (err) {}
      }
    }
    header.addEventListener("pointerup", endDrag);
    header.addEventListener("pointercancel", endDrag);
    header.addEventListener("dblclick", function () {
      if (isLocked()) return;
      resetMiniChatPosition();
    });
  }
  // پیوستن از داخل پنل (اتاق عمومی): از همان مسیر عمومی دکمه پیوستن کارت استفاده می‌شود
  function joinFromMiniChat() {
    var name = els.miniChatRoomInput ? els.miniChatRoomInput.value.trim() : "";
    if (!name) { if (els.miniChatRoomInput) els.miniChatRoomInput.focus(); return; }
    if (els.joinRoomId) els.joinRoomId.value = name;
    if (els.joinRoomBtn) els.joinRoomBtn.click();
  }

  // ---------- ابزار MQTT ----------
  function mqttReady() {
    if (typeof Paho === "undefined" || !Paho.Client) {
      setStatus("کتابخانه MQTT بارگذاری نشده است؛ صفحه را تازه کنید.");
      return false;
    }
    return true;
  }
  function newClientId() {
    return "urlp-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }
  function publish(topic, obj, retained, qos) {
    if (!state.client || !state.client.isConnected()) return false;
    try {
      const msg = new Paho.Message(obj == null ? "" : JSON.stringify(obj));
      msg.destinationName = topic;
      msg.qos = (qos == null ? (retained ? 1 : 0) : qos);
      msg.retained = !!retained;
      state.client.send(msg);
      return true;
    } catch (e) { return false; }
  }
  function clearRetained(topic) { publish(topic, null, true, 1); }

  function connectToBroker(onReady, onFail) {
    if (!mqttReady()) { if (onFail) onFail(); return; }
    if (state.client && state.client.isConnected()) { if (onReady) onReady(); return; }
    if (state.connecting) return;
    state.connecting = true;
    state.brokerIdx = 0;
    // بروکری که دفعه قبل کار کرد را اول امتحان کن تا دو گوشی روی دو بروکر
    // مختلف نیفتند و اتاق‌های هم را نبینند
    try { const saved = parseInt(localStorage.getItem(BROKER_IDX_KEY) || "0", 10); if (saved >= 0 && saved < BROKERS.length) state.brokerIdx = saved; } catch (e) {}
    tryNextBroker(onReady, onFail);
  }
  function tryNextBroker(onReady, onFail) {
    if (state.brokerIdx >= BROKERS.length) {
      state.connecting = false;
      setStatus("ارتباط با سرور اتاق‌ها برقرار نشد. اینترنت را چک کنید و دوباره تلاش کنید.");
      if (onFail) onFail();
      return;
    }
    const b = BROKERS[state.brokerIdx];
    setStatus("در حال اتصال به سرور اتاق‌ها (" + b.host + ")...");
    let client;
    try {
      state.myClientId = newClientId();
      client = new Paho.Client(b.host, b.port, b.path, state.myClientId);
    } catch (e) {
      state.brokerIdx++;
      tryNextBroker(onReady, onFail);
      return;
    }
    state.client = client;
    client.onConnectionLost = function () {
      state.connecting = false;
      if (state.currentRoom) setStatus("اتصال به سرور قطع شد؛ در حال تلاش دوباره...");
    };
    client.onMessageArrived = onMqttMessage;
    client.onConnected = function () {
      // وصل دوباره: حضور و ادعای میزبانی را تازه کن (اشتراک‌ها را Paho خودش برمی‌گرداند)
      if (state.currentRoom) {
        publishMyPresence();
        if (state.isHost) { publishHostClaim(); publishRoomInfo(); }
      }
    };
    client.connect({
      useSSL: true,
      timeout: 10,
      keepAliveInterval: 30,
      reconnect: true,
      onSuccess: function () {
        state.connecting = false;
        try { localStorage.setItem(BROKER_IDX_KEY, String(state.brokerIdx)); } catch (e) {}
        if (onReady) onReady();
      },
      onFailure: function () {
        state.brokerIdx++;
        tryNextBroker(onReady, onFail);
      }
    });
  }
  function disconnectClient() {
    softDisconnect();
    try { if (state.client) state.client.disconnect(); } catch (e) {}
    state.client = null;
    state.connecting = false;
  }
  // قطع نرم: تایمرها و وضعیت اتاق را پاک کن ولی اتصال بروکر را نگه دار تا
  // پیوستن بعدی (و فهرست عمومی) نیاز به وصل دوباره نداشته باشد — اتصال از
  // اولِ باز شدن صفحه برقرار است و پیوستن فقط اشتراک عوض می‌کند
  function softDisconnect() {
    stopHeartbeat();
    if (state.stateTimer) { clearInterval(state.stateTimer); state.stateTimer = null; }
    if (state.loadingTimer) { clearTimeout(state.loadingTimer); state.loadingTimer = null; }
    if (state.abandonCheckTimer) { clearTimeout(state.abandonCheckTimer); state.abandonCheckTimer = null; }
    if (state.joinWait) {
      if (state.joinWait.timer) clearTimeout(state.joinWait.timer);
      if (state.joinWait.joinTimer) clearTimeout(state.joinWait.joinTimer);
      state.joinWait = null;
    }
    state.connecting = false;
    state.roomBase = null;
  }
  function subscribeAll(base) {
    const c = state.client;
    if (!c || !c.isConnected()) return;
    [base + "/info", base + "/host", base + "/members/+", base + "/chat/+",
     base + "/control", base + "/joinreq", base + "/joinres/" + state.myClientId,
     base + "/sync", base + "/state"].forEach(function (f) {
      try { c.subscribe(f, { qos: 1 }); } catch (e) {}
    });
      // فهرست عمومی اتاق‌ها (مستقل از اتاق فعلی) را هم همیشه دنبال کن
    try { c.subscribe(DIRECTORY_ROOT + "+"); } catch (e) {}
  }

  // ---------- مسیریاب پیام‌های MQTT ----------
  function onMqttMessage(message) {
    const topic = message.destinationName || "";
    // پیام‌های فهرست عمومی اتاق‌ها (پیشوند جدا از اتاق فعلی)
    if (topic.indexOf(DIRECTORY_ROOT) === 0) {
      let data = null;
      const raw = message.payloadString;
      if (raw) { try { data = JSON.parse(raw); } catch (e) { data = null; } }
      return onDirectory(topic.slice(DIRECTORY_ROOT.length), data);
    }
    const base = state.roomBase;
    if (!base || topic.indexOf(base) !== 0) return;
    const rest = topic.slice(base.length + 1);
    let data = null;
    const raw = message.payloadString;
    if (raw) { try { data = JSON.parse(raw); } catch (e) { data = null; } }
    if (rest === "info") return onInfo(data);
    if (rest === "host") return onHost(data);
    if (rest === "state") return onState(data);
    if (rest.indexOf("members/") === 0) return onMember(rest.slice(8), data);
    if (rest.indexOf("chat/") === 0) return onChat(rest.slice(5), data);
    if (rest === "control") return onControl(data);
    if (rest === "joinreq") return onJoinReq(data);
    if (rest.indexOf("joinres/") === 0) return onJoinRes(data);
    if (rest === "sync") return onSync(data);
  }

  // ---------- حذف اتاق‌های خالیِ قدیمی (بعد از ۱۵ دقیقه بدون عضو) ----------
  // عضو «زنده» یعنی ضربان (heartbeat) او در ۹۰ ثانیه اخیر رسیده باشد.
  function liveMemberCount() {
    const now = Date.now();
    let n = 0;
    state.members.forEach(function (m) { if ((m.seenAt || m.at) && now - (m.seenAt || m.at) <= PRUNE_AFTER_MS) n++; });
    return n;
  }
  // آخرین فعالیت اتاق: ساخت، آخرین ضربان عضو، یا آخرین پیام
  function roomLastActivity() {
    let last = 0;
    if (state.roomInfo && state.roomInfo.createdAt) last = Math.max(last, state.roomInfo.createdAt);
    state.members.forEach(function (m) { var t = m.seenAt || m.at; if (t) last = Math.max(last, t); });
    state.messages.forEach(function (m) { if (m.timestamp) last = Math.max(last, m.timestamp); });
    return last;
  }
  // اتاق متروکه است اگر هیچ عضو زنده‌ای نداشته باشد و از آخرین فعالیتش ۱۵ دقیقه گذشته باشد
  function isRoomAbandoned() {
    if (liveMemberCount() > 0) return false;
    const last = roomLastActivity();
    if (!last) return false;
    return Date.now() - last > EMPTY_DELETE_MS;
  }
  // پاک کردن همه پیام‌های retained اتاق از روی بروکر (info/host/members/chat)
  function deleteRoomTopics(base, name) {
    if (!base) return;
    clearRetained(base + "/info");
    clearRetained(base + "/host");
    clearRetained(base + "/state");
    if (name) clearRetained(directoryTopic(name));
    state.members.forEach(function (m, id) { clearRetained(base + "/members/" + id); });
    const chatIds = new Set(state.myMsgIds);
    state.messages.forEach(function (m) { if (m.id) chatIds.add(m.id); });
    chatIds.forEach(function (id) { clearRetained(base + "/chat/" + id); });
  }

  function onInfo(data) {
    if (!state.joinWait) return;
    if (data && data.name) {
      state.joinWait.gotInfo = true;
      if (state.joinWait.timer) { clearTimeout(state.joinWait.timer); state.joinWait.timer = null; }
      state.joinWait.info = data;
      state.roomInfo = data;
      proceedAfterInfo();
    }
  }
  function proceedAfterInfo() {
    const w = state.joinWait;
    if (!w || !w.info) return;
    // پیام‌های retained اعضا و چت ممکن است کمی بعد از info برسند؛ ۱٫۵ ثانیه
    // صبر می‌کنیم تا معلوم شود اتاق واقعاً خالی و قدیمی است یا نه.
    if (state.abandonCheckTimer) clearTimeout(state.abandonCheckTimer);
    state.abandonCheckTimer = setTimeout(function () {
      state.abandonCheckTimer = null;
      const ww = state.joinWait;
      if (!ww || !ww.info) return;
      // اگر فهرست عمومی همین اتاق را تازه تبلیغ می‌کند، کسی زنده توش است؛
      // حتی اگر پیام حضورش هنوز نرسیده باشد، اتاق را حذف نکن (باگ زامبی)
      const dirEntry = state.directory.get(hashName(ww.name));
      const dirFresh = !!(dirEntry && dirEntry.updatedAt && Date.now() - dirEntry.updatedAt <= DIRECTORY_STALE_MS);
      if (isRoomAbandoned() && !dirFresh) {
        // اتاق ۱۵ دقیقه است که هیچ‌کس توش نیست: کامل حذفش کن
        deleteRoomTopics(state.roomBase, ww.name);
        if (ww.asCreate) {
          // سازنده می‌خواست اتاق را بسازد: بعد از پاک کردن بقایای قدیمی، تازه بساز
          state.joinWait = null;
          publish(state.roomBase + "/info", { name: ww.name, type: ww.type, hostId: state.myClientId, createdAt: Date.now() }, true, 1);
          state.roomInfo = { name: ww.name, type: ww.type, hostId: state.myClientId, createdAt: Date.now() };
          publishHostClaim();
          enterRoom(ww.name, ww.type, true, ww.password);
        } else {
          setStatus("اتاق «" + ww.name + "» بعد از ۱۵ دقیقه خالی بودن حذف شد.");
          cleanupJoin();
        }
        return;
      }
      if (ww.asCreate) {
        setStatus("اتاق «" + ww.name + "» از قبل وجود دارد؛ به آن می‌پیوندم...");
        finishJoin(ww.name, ww.info.type, ww.password);
      } else {
        finishJoin(ww.name, ww.info.type, ww.password);
      }
    }, 1500);
  }
  function finishJoin(name, type, password) {
    const w = state.joinWait;
    if (type === "private") {
      setStatus("اتاق خصوصی است؛ در حال بررسی رمز...");
      publish(state.roomBase + "/joinreq", { clientId: state.myClientId, name: state.userName, pw: password || "" }, false, 0);
      if (w) {
        w.joinTimer = setTimeout(function () {
          setStatus("میزبان اتاق پاسخ نداد. شاید میزبان آفلاین است؛ دوباره تلاش کنید.");
          cleanupJoin();
        }, 10000);
      }
      return;
    }
    enterRoom(name, type, false, password);
  }
  function onJoinRes(data) {
    const w = state.joinWait;
    if (!w || !w.joinTimer) return;
    clearTimeout(w.joinTimer); w.joinTimer = null;
    if (data && data.ok) {
      enterRoom(w.name, (w.info && w.info.type) || "private", false, w.password);
    } else {
      setStatus((data && data.reason) || "پیوستن ناموفق بود.");
      cleanupJoin();
    }
  }
  function onJoinReq(data) {
    if (!state.isHost || !state.currentRoom || !data || !data.clientId) return;
    const ok = state.currentRoom.type !== "private" || (data.pw || "") === (state.currentRoom._password || "");
    publish(state.roomBase + "/joinres/" + data.clientId, { ok: ok, reason: ok ? "" : "رمز عبور اشتباه است یا دسترسی ندارید." }, false, 0);
  }

  function onHost(data) {
    if (data && data.id) {
      const wasHost = state.isHost;
      const prevHost = state.hostId;
      state.hostId = data.id;
      // میزبان عوض شد: نسخه‌بندی وضعیت از اول شروع می‌شود
      if (prevHost !== data.id) { state.lastStateVersion = null; state.roomState = null; }
      state.isHost = (data.id === state.myClientId);
      if (state.isHost) state.iAmHostEver = true;
      else if (wasHost) {
        // میزبانی را به دیگری دادم (مثلاً او پخش را دست زد): حالا دنبال‌کننده‌ام،
        // وگرنه دستور میزبان جدید را هیچ‌وقت قبول نمی‌کردم
        state.iAmHostEver = false;
      }
      if (state.currentRoom) {
        state.currentRoom.isHost = state.isHost;
        state.currentRoom.hostName = data.name || state.currentRoom.hostName;
        updateRoomHeader();
        renderMembers();
        if (state.isHost && !wasHost) setStatus("شما میزبان اتاق شدید.");
      }
    } else {
      state.hostId = null;
      if (state.isHost) state.isHost = false;
      if (state.currentRoom) {
        state.currentRoom.isHost = false;
        updateRoomHeader();
        renderMembers();
        maybeClaimHost();
      }
    }
  }
  function publishHostClaim() {
    if (!state.currentRoom || !state.roomBase) return;
    publish(state.roomBase + "/host", { id: state.myClientId, name: state.userName }, true, 1);
    state.hostId = state.myClientId;
    state.isHost = true;
    state.iAmHostEver = true;
    state.lastRemoteApplyAt = 0;
    state.lastRemoteSeek = null;
    state.currentRoom.isHost = true;
    state.currentRoom.hostName = state.userName;
    updateRoomHeader();
    renderMembers();
  }
  // کنترل پخش دست کسی است که آخرین بار آن را دست زده: اگر عضو هستم و خودم
  // پخش را تغییر دادم، میزبان می‌شوم تا دستورم به همه برسد
  function takeHostControl() {
    if (!state.currentRoom || !state.roomBase || state.isHost) return;
    publishHostClaim();
    if (state.roomInfo) state.roomInfo.hostId = state.myClientId;
    publishRoomInfo();
    setStatus("کنترل پخش دست شما افتاد.");
  }
  function maybeClaimHost() {
    if (!state.currentRoom || state.isHost) return;
    let oldest = null;
    state.members.forEach(function (m) {
      if (!oldest || m.at < oldest.at) oldest = m;
    });
    if (!oldest || oldest.id !== state.myClientId) return;
    setTimeout(function () {
      if (!state.currentRoom || state.isHost || state.hostId) return;
      publishHostClaim();
      publishRoomInfo();
      setStatus("میزبان قبلی رفت؛ شما میزبان اتاق شدید.");
    }, 600 + Math.random() * 900);
  }

  function onMember(clientId, data) {
    if (!data) {
      const was = state.members.get(clientId);
      state.members.delete(clientId);
      if (was && state.currentRoom) { renderMembers(); updateRoomHeader(); }
      if (clientId === state.hostId) {
        state.hostId = null;
        if (state.currentRoom) maybeClaimHost();
      }
      return;
    }
    const isNew = !state.members.has(clientId);
    // seenAt = زمان رسیدن پیام به همین گوشی؛ ساعت فرستنده ممکن است جلو/عقب
    // باشد و اگر at او را برای زنده بودن حساب کنیم، با اختلاف ساعت چند
    // دقیقه‌ای عضو زنده را مرده می‌بینیم و میزبان را عوض می‌کنیم
    state.members.set(clientId, { id: clientId, name: data.name || "کاربر", at: data.at || Date.now(), seenAt: Date.now(), muted: !!data.muted });
    if (state.currentRoom) { renderMembers(); updateRoomHeader(); }
    if (isNew && state.isHost && clientId !== state.myClientId) {
      hostSay(data.name + " به اتاق پیوست.");
      const info2 = currentMediaInfo();
      if (info2.video && info2.src) sendLocalSync(info2.video.paused ? "pause" : "play");
    }
  }

  function onChat(msgId, data) {
    if (!data) {
      const m = state.messages.find(function (x) { return x.id === msgId; });
      if (m) { m.deleted = true; m.text = "پیام توسط میزبان حذف شد."; }
      const el = document.querySelector('[data-msg-id="' + msgId + '"] .msg-text');
      if (el) el.textContent = "پیام توسط میزبان حذف شد.";
      return;
    }
    if (!data.id || state.seenMsgIds.has(data.id)) return;
    state.seenMsgIds.add(data.id);
    if (state.myMsgIds.indexOf(data.id) === -1) state.myMsgIds.push(data.id);
    if (state.myMsgIds.length > MAX_MESSAGES * 2) state.myMsgIds = state.myMsgIds.slice(-MAX_MESSAGES);
    const msg = { id: data.id, senderId: data.senderId, senderName: data.senderName || "کاربر", text: String(data.text || ""), timestamp: Date.now(), system: !!data.system, deleted: false };
    pushHistory(msg);
    if (state.loadingHistory) return;
    appendMessage(msg);
    if (!msg.system && msg.senderId !== state.myClientId) { showChatToast(msg.senderName, msg.text); if (!miniChatOpen) notifyChatFab(); }
  }

  function onControl(data) {
    if (!data || !data.type) return;
    if (data.type === "del") {
      const m = state.messages.find(function (x) { return x.id === data.id; });
      if (m) { m.deleted = true; m.text = "پیام توسط میزبان حذف شد."; }
      const el = document.querySelector('[data-msg-id="' + data.id + '"] .msg-text');
      if (el) el.textContent = "پیام توسط میزبان حذف شد.";
    } else if (data.type === "mute") {
      const m = state.members.get(data.target);
      if (m) m.muted = !!data.muted;
      if (data.target === state.myClientId) {
        state.amMuted = !!data.muted;
        setStatus(state.amMuted ? "میزبان شما را بی‌صدا کرد." : "میزبان دوباره شما را فعال کرد.");
        publishMyPresence();
      }
      renderMembers();
    } else if (data.type === "kick") {
      if (data.target === state.myClientId) {
        appendSystem(data.reason || "از اتاق حذف شدید.");
        setStatus(data.reason || "از اتاق حذف شدید.");
        leaveRoom(true);
      } else {
        state.members.delete(data.target);
        renderMembers(); updateRoomHeader();
      }
    }
  }

  function onSync(data) {
    // میزبان (یا کسی که دارد اتاق می‌سازد) هیچ‌وقت از کسی دستور پخش نمی‌گیرد؛
    // وگرنه دستور عضو، میزبان را عقب می‌کشید و میزبان دوباره عضو را جلو می‌برد (پینگ‌پنگ)
    if (state.iAmHostEver || (state.joinWait && state.joinWait.asCreate)) return;
    if (!data || !data.senderId || data.senderId === state.myClientId) return;
    if (state.hostId && data.senderId !== state.hostId) return;
    if (data.ts && data.ts < state.lastSyncTs) return; // < نه <=: دو seek در یک میلی‌ثانیه نباید دومی را بیندازد
    state.lastSyncTs = data.ts || Date.now();
    applyRemoteSync(data.action, data.time || 0);
  }

  // ---------- حضور (heartbeat + هرس اعضایی که رفتند) ----------
  function publishMyPresence() {
    if (!state.currentRoom || !state.roomBase) return;
    publish(state.roomBase + "/members/" + state.myClientId,
      { id: state.myClientId, name: state.userName, at: Date.now(), muted: !!state.amMuted }, true, 1);
  }
  // اطلاعات اتاق (/info) را دوباره منتشر کن — اگر janitor اشتباهی آن را پاک
  // کرده باشد، اتاق «زامبی» می‌شود: در فهرست دیده می‌شود ولی کسی نمی‌تواند
  // به آن بپیوندد، چون پیوستن به /info نیاز دارد. میزبان با هر heartbeat آن
  // را تازه می‌کند تا اتاق خودش را ترمیم کند.
  function publishRoomInfo() {
    if (!state.currentRoom || !state.roomBase) return;
    const info = state.roomInfo || { name: state.currentRoom.name, type: state.currentRoom.type || "public", hostId: state.myClientId, createdAt: Date.now() };
    publish(state.roomBase + "/info", { name: info.name, type: info.type || "public", hostId: info.hostId || state.myClientId, createdAt: info.createdAt || Date.now() }, true, 1);
  }
  function startHeartbeat() {
    stopHeartbeat();
    state.heartbeatTimer = setInterval(function () {
      if (!state.currentRoom) return;
      publishMyPresence();
      publishDirectoryEntry();
      if (state.isHost) publishRoomInfo();
    }, HEARTBEAT_MS);
    state.pruneTimer = setInterval(function () {
      if (!state.currentRoom) return;
      const now = Date.now();
      let changed = false;
      let hostGone = false;
      state.members.forEach(function (m, id) {
        if (id !== state.myClientId && now - (m.seenAt || m.at) > PRUNE_AFTER_MS) {
          state.members.delete(id);
          changed = true;
          if (id === state.hostId) { state.hostId = null; hostGone = true; }
        }
      });
      if (changed) { renderMembers(); updateRoomHeader(); }
      if (hostGone) maybeClaimHost();
    }, 20000);
  }
  function stopHeartbeat() {
    if (state.heartbeatTimer) { clearInterval(state.heartbeatTimer); state.heartbeatTimer = null; }
    if (state.pruneTimer) { clearInterval(state.pruneTimer); state.pruneTimer = null; }
  }

  // ---------- ساخت / پیوستن / ورود ----------
  function enterRoom(name, type, asHost, password) {
    state.joinWait = null;
    state.syncGen++;
    state.currentRoom = { name: name, type: type, hostName: asHost ? state.userName : "", isHost: asHost, _password: password || "" };
    state.isHost = asHost;
    if (asHost) state.iAmHostEver = true;
    publishMyPresence();
    state.loadingHistory = true;
    if (state.loadingTimer) clearTimeout(state.loadingTimer);
    // وضعیت پخش را همان لحظه اعمال کن — ویدیو نباید منتظر تاریخچه چت بماند
    // (اگر وضعیت زودتر رسیده بود، onState موقع joinWait از قبل لود را شروع کرده است)
    if (state.roomState) applyRoomState(state.roomState);
    state.loadingTimer = setTimeout(function () {
      state.loadingHistory = false;
      state.messages.sort(function (a, b) { return a.timestamp - b.timestamp; });
      renderMessages(true);
      // اگر اتاق میزبانی ندارد (مثلاً اطلاعات قدیمی مانده)، قدیمی‌ترین عضو میزبان می‌شود
      if (!state.hostId) maybeClaimHost();
    }, 800);
    renderCurrentRoom();
    renderMembers();
    renderMessages(true);
    setStatus(asHost ? ("اتاق «" + name + "» ساخته شد. شما میزبان هستید.") : ("به اتاق «" + name + "» پیوستید."));
    if (asHost) appendSystem(state.userName + " اتاق را ایجاد کرد.");
    if (window.collapseSubtitleCard) { try { window.collapseSubtitleCard(); } catch (e) {} }
    // وقتی پنل کوچک باز است (مثلاً در تمام‌صفحه)، صفحه را به کارت اتاق اسکرول نکن
    if (!miniChatOpen && !document.fullscreenElement && !document.webkitFullscreenElement && els.roomsCard) { try { els.roomsCard.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch (e) {} }
    if (miniChatOpen) syncMiniChat();
    startHeartbeat();
    // انتشار دوره‌ای وضعیت پخش (فقط میزبان می‌فرستد؛ بقیه فقط گوش می‌دهند)
    if (state.stateTimer) clearInterval(state.stateTimer);
    state.stateTimer = setInterval(function () { if (state.currentRoom && state.isHost) publishState(); }, 2000);
    if (asHost) publishState();
    publishDirectoryEntry();
  }
  function cleanupJoin() {
    softDisconnect();
    resetRoomState();
  }

  function createRoom() {
    if (!mqttReady()) return;
    const name = (els.roomName && els.roomName.value.trim()) ? els.roomName.value.trim() : "اتاق جدید";
    const type = (els.roomType && els.roomType.value) || "public";
    const password = (els.roomPassword && els.roomPassword.value) ? els.roomPassword.value : "";
    if (type === "private" && !password) { setStatus("برای اتاق خصوصی رمز عبور الزامی است."); return; }
    state.userName = sanitizeName(els.userName ? els.userName.value : state.userName);
    if (els.userName) els.userName.value = state.userName;
    if (state.currentRoom) leaveRoom(true);
    softDisconnect();
    setStatus("در حال ایجاد اتاق «" + name + "»...");
    connectToBroker(function () {
      const base = topicBase(name);
      state.roomBase = base;
      subscribeAll(base);
      state.joinWait = { name: name, type: type, password: password, asCreate: true, gotInfo: false, info: null, timer: null, joinTimer: null };
      state.joinWait.timer = setTimeout(function () {
        const w = state.joinWait;
        if (!w || w.gotInfo) return;
        state.joinWait = null;
        const info = { name: name, type: type, hostId: state.myClientId, createdAt: Date.now() };
        publish(base + "/info", info, true, 1);
        state.roomInfo = info;
        publishHostClaim();
        enterRoom(name, type, true, password);
      }, 1000);
    });
  }

  function joinRoomByName(name, password, typeHint, retry) {
    if (!mqttReady()) return;
    name = (name || "").trim();
    if (!name) { setStatus("نام اتاق را وارد کنید."); return; }
    state.userName = sanitizeName(els.userName ? els.userName.value : state.userName);
    if (els.userName) els.userName.value = state.userName;
    if (state.currentRoom) leaveRoom(true);
    softDisconnect();
    setStatus("در حال پیوستن به اتاق «" + name + "»...");
    connectToBroker(function () {
      const base = topicBase(name);
      state.roomBase = base;
      subscribeAll(base);
      state.joinWait = { name: name, type: "public", password: password || "", asCreate: false, gotInfo: false, info: null, timer: null, joinTimer: null };
      state.joinWait.timer = setTimeout(function () {
        const w = state.joinWait;
        if (!w || w.gotInfo) return;
        const dirEntry = state.directory.get(hashName(name));
        const dirFresh = !!(dirEntry && dirEntry.updatedAt && Date.now() - dirEntry.updatedAt <= DIRECTORY_STALE_MS);
        if (dirFresh) {
          // اتاق در فهرست هست ولی اطلاعاتش نرسید (اتاق زامبیِ در حال ترمیم):
          // ورودی فهرست را پاک نکن؛ چند ثانیه دیگر دوباره «پیوستن» را بزن
          setStatus("اتاق «" + name + "» در فهرست هست ولی اطلاعاتش خوانده نشد؛ چند ثانیه دیگر دوباره «پیوستن» را بزن.");
          cleanupJoin();
          return;
        }
        if ((retry || 0) < 2) {
          // شاید اتاق روی بروکر دیگری ساخته شده (دو گوشی روی دو سرور
          // مختلف افتاده‌اند)؛ سرور بعدی را امتحان کن
          setStatus("اتاق «" + name + "» پیدا نشد؛ در حال امتحان سرور دیگر...");
          const next = (state.brokerIdx + 1) % BROKERS.length;
          try { localStorage.setItem(BROKER_IDX_KEY, String(next)); } catch (e) {}
          disconnectClient();
          const r = (retry || 0) + 1;
          setTimeout(function () { joinRoomByName(name, password, typeHint, r); }, 300);
          return;
        }
        setStatus("اتاق «" + name + "» یافت نشد. اگر می‌خواهید آن را بسازید، روی «ایجاد اتاق» بزنید.");
        clearRetained(directoryTopic(name));
        cleanupJoin();
      }, 3000);
    });
  }

  // ---------- خروج / حذف اتاق ----------
  function leaveRoom(silent) {
    const room = state.currentRoom;
    if (!room) { resetRoomState(); return; }
    const wasHost = state.isHost;
    const membersCount = state.members.size;
    const base = state.roomBase;
    if (base) {
      clearRetained(base + "/members/" + state.myClientId);
      if (wasHost) clearRetained(base + "/host");
      if (membersCount <= 1) {
        clearRetained(base + "/info");
        clearRetained(base + "/host");
        clearRetained(base + "/state");
        clearRetained(directoryTopic(room.name));
        state.myMsgIds.slice().forEach(function (id) { clearRetained(base + "/chat/" + id); });
      }
    }
    softDisconnect();
    if (!silent) {
      if (membersCount <= 1) setStatus("اتاق «" + room.name + "» حذف شد.");
      else setStatus("از اتاق خارج شدید.");
    }
    resetRoomState();
  }
  function resetRoomState() {
    stopHeartbeat();
    if (state.stateTimer) { clearInterval(state.stateTimer); state.stateTimer = null; }
    if (rateRestoreTimer) { clearTimeout(rateRestoreTimer); rateRestoreTimer = null; }
    if (mediaLoadPending && mediaLoadPending.timer) { clearInterval(mediaLoadPending.timer); mediaLoadPending = null; }
    state.roomState = null;
    state.lastStateVersion = null;
    state.pendingStateData = null;
    state.lastSeekSent = null;
    if (state.pendingSeekTimer) { clearTimeout(state.pendingSeekTimer); state.pendingSeekTimer = null; }
    state.pendingSeekTarget = null;
    state.lastSeekAppliedAt = 0;
    state.remotePlayPending = false;
    state.remotePausePending = false;
    state.syncGen++;
    state.iAmHostEver = false;
    state.lastRemoteSeek = null;
    state.lastRemoteApplyAt = 0;
    state.roomRate = 1;
    state.currentRoom = null;
    state.isHost = false;
    state.amMuted = false;
    state.hostId = null;
    state.roomInfo = null;
    state.messages = [];
    state.seenMsgIds = new Set();
    state.myMsgIds = [];
    state.members.clear();
    state.lastSyncTs = 0;
    state.loadingHistory = false;
    if (state.loadingTimer) { clearTimeout(state.loadingTimer); state.loadingTimer = null; }
    if (state.abandonCheckTimer) { clearTimeout(state.abandonCheckTimer); state.abandonCheckTimer = null; }
    hideCurrentRoom();
    if (miniChatOpen) syncMiniChat();
  }

  // ---------- پیام ----------
  function hostSay(text) {
    const msg = { id: newId(), system: true, senderName: "سیستم", text: text, timestamp: Date.now() };
    if (!state.seenMsgIds.has(msg.id)) {
      state.seenMsgIds.add(msg.id);
      pushHistory(msg);
      appendMessage(msg);
    }
    if (state.roomBase) {
      publish(state.roomBase + "/chat/" + msg.id,
        { id: msg.id, senderId: state.myClientId, senderName: "سیستم", text: text, ts: msg.timestamp, system: true }, false, 0);
    }
  }
  function sendMessage() {
    if (!state.currentRoom) return;
    const text = (els.chatInput && els.chatInput.value) ? els.chatInput.value.trim() : "";
    if (!text) return;
    const clean = sanitizeText(text);
    if (!clean) return;
    if (state.amMuted) { setStatus("شما بی‌صدا (mute) شده‌اید."); return; }
    if (!rateOk(state.myClientId)) { setStatus("پیام‌ها خیلی سریع ارسال می‌شوند. کمی صبر کنید."); return; }
    const msg = { id: newId(), senderId: state.myClientId, senderName: state.userName, text: clean, timestamp: Date.now(), deleted: false };
    if (!state.seenMsgIds.has(msg.id)) {
      state.seenMsgIds.add(msg.id);
      state.myMsgIds.push(msg.id);
      pushHistory(msg);
      appendMessage(msg);
    }
    if (state.roomBase) {
      publish(state.roomBase + "/chat/" + msg.id,
        { id: msg.id, senderId: msg.senderId, senderName: msg.senderName, text: msg.text, ts: msg.timestamp }, true, 1);
    }
    if (els.chatInput) els.chatInput.value = "";
    resetChatFab();
  }

  // ---------- مدیریت میزبان ----------
  function toggleMute(peerId) {
    if (!state.isHost) return;
    const m = state.members.get(peerId);
    if (!m || peerId === state.myClientId) return;
    const muted = !m.muted;
    publish(state.roomBase + "/control", { type: "mute", target: peerId, muted: muted }, false, 0);
    m.muted = muted;
    renderMembers();
    hostSay(m.name + (muted ? " بی‌صدا شد." : " دوباره فعال شد."));
  }
  function kickMember(peerId) {
    if (!state.isHost) return;
    const m = state.members.get(peerId);
    if (!m || peerId === state.myClientId) return;
    publish(state.roomBase + "/control", { type: "kick", target: peerId, reason: "توسط میزبان از اتاق حذف شدید." }, false, 0);
    clearRetained(state.roomBase + "/members/" + peerId);
    state.members.delete(peerId);
    renderMembers(); updateRoomHeader();
  }
  function deleteMessage(messageId) {
    if (!state.isHost) return;
    const m = state.messages.find(function (x) { return x.id === messageId; });
    if (!m) return;
    m.deleted = true;
    m.text = "پیام توسط میزبان حذف شد.";
    publish(state.roomBase + "/control", { type: "del", id: messageId }, false, 0);
    clearRetained(state.roomBase + "/chat/" + messageId);
    const el = document.querySelector('[data-msg-id="' + messageId + '"] .msg-text');
    if (el) el.textContent = m.text;
  }

  // ---------- همگام‌سازی ویدیو ----------
  function sendLocalSync(action) {
    if (!state.currentRoom || !state.roomBase) return;
    const info = currentMediaInfo();
    if (!info.video || !info.src) return;
    // seeked و seeking هر دو صدا زده می‌شوند (seeking همان لحظه تغییر
    // currentTime می‌آید و برای movi که seek را ناهمگام انجام می‌دهد
    // مطمئن‌تر است)؛ تکرارِ همان زمان را نفرست
    const t = info.video.currentTime || 0;
    // پژواک دستور از راه دور را نفرست: اگر همین چند ثانیه پیش با دستور
    // میزبان seek یا play/pause شدیم، رویداد دیررسِ همان تغییر را پس نفرست؛
    // وگرنه عضو میزبان را عقب می‌کشید و میزبان دوباره عضو را جلو می‌برد.
    // (پرچم ۳۰۰ میلی‌ثانیه‌ای قبلی برای seek کندِ فایل راه‌دور کم بود)
    if (action === "seek") {
      if (!state.isHost && state.lastRemoteSeek && Date.now() - state.lastRemoteSeek.at < 5000 && Math.abs(t - state.lastRemoteSeek.time) < 1.5) return;
      if (state.lastSeekSent && Math.abs(t - state.lastSeekSent.time) < 0.5 && Date.now() - state.lastSeekSent.at < 800) return;
      state.lastSeekSent = { time: t, at: Date.now() };
    }
    // (پژواک play/pause از راه دور با پرچم‌های remotePlayPending و
    // remotePausePending گرفته می‌شود، نه با پنجره زمانی — وگرنه دستور
    // واقعی کاربر تا چند ثانیه بعد از هر دستور میزبان خورده می‌شد)
    // کنترل پخش دست کسی است که آخرین بار آن را دست زده
    if (!state.isHost) takeHostControl();
    publish(state.roomBase + "/sync", { senderId: state.myClientId, action: action, time: t, ts: Date.now() }, false, 0);
    if (state.isHost) publishState(); // وضعیت retained را هم همان لحظه تازه کن
  }
  // ---------- همگام‌سازی Watch Party (مرحله اول) ----------
  // وضعیت مرجع پخش روی تاپیک retained /state است و فقط میزبان آن را می‌فرستد؛
  // بقیه اعضا وضعیت را می‌گیرند و اختلاف زمانی را اصلاح می‌کنند.
  function currentMediaInfo() {
    var video = (window.__urlPlayerMedia && window.__urlPlayerMedia()) || document.getElementById("video");
    // هویت ویدیو = آدرس اصلی‌ای که کاربر وارد کرده، نه آدرس واسط (پروکسی
    // ورکر یا لینک مستقیم)؛ وگرنه دو گوشی برای یک فیلم دو هویت متفاوت
    // می‌سازند و تازه‌وارد مدام ویدیو را از اول بارگذاری می‌کند
    var src = "";
    try { if (window.__urlPlayerCurrentUrl) src = window.__urlPlayerCurrentUrl() || ""; } catch (e) {}
    if (!src) { try { src = (video && (video.currentSrc || video.src)) || ""; } catch (e) {} }
    if (!src) {
      var u = document.getElementById("urlInput");
      if (u) src = u.value.trim();
    }
    return { src: src, video: video };
  }
  function mediaElement() {
    return (window.__urlPlayerMedia && window.__urlPlayerMedia()) || document.getElementById("video");
  }
  // ویدیو آماده است؟ برای یوتیوب، قاب فعال کافی است؛ برای movi/native،
  // داشتن src و (readyState>=1 یا duration مشخص یا currentTime>0).
  // توجه: readyState خودِ movi تا وقتی پخش‌کننده‌اش در حالت loading است ۰ است.
  function mediaReady() {
    var wrap = document.getElementById("playerWrap");
    if (wrap && wrap.classList.contains("yt-active")) return true;
    var video = mediaElement();
    if (!video) return false;
    var src = "";
    try { src = video.currentSrc || video.src || ""; } catch (e) {}
    if (!src) return false;
    var rs = 0; try { rs = video.readyState || 0; } catch (e) {}
    if (rs >= 1) return true;
    var dur = NaN; try { dur = video.duration; } catch (e) {}
    if (isFinite(dur) && dur > 0) return true;
    try { if (video.currentTime > 0) return true; } catch (e) {}
    return false;
  }
  function mediaIdOf(src) {
    if (!src) return "";
    if (src.indexOf("blob:") === 0) return "local";
    return hashName(src);
  }
  // انتشار وضعیت فعلی (فقط میزبان)؛ retained تا تازه‌وارد فوراً آن را بگیرد
  function publishState() {
    if (!state.currentRoom || !state.roomBase || !state.isHost) return;
    var info = currentMediaInfo();
    if (!info.src || !info.video) return; // هنوز ویدیویی باز نشده؛ چیزی برای همگام کردن نیست
    state.stateVersion = (state.stateVersion || 0) + 1;
    publish(state.roomBase + "/state", {
      v: state.stateVersion,
      senderId: state.myClientId,
      mediaId: mediaIdOf(info.src),
      url: info.src.indexOf("blob:") === 0 ? "" : info.src,
      playing: !info.video.paused,
      position: info.video.currentTime || 0,
      rate: info.video.playbackRate || 1,
      updatedAt: Date.now()
    }, true, 1);
  }
  function onState(data) {
    if (!data) return;
    if (state.iAmHostEver || (state.joinWait && state.joinWait.asCreate)) return; // میزبان/سازنده دنباله‌رو نیست
    if (data.senderId === state.myClientId) return; // پیام خودم
    if (!state.currentRoom && !state.joinWait) return; // به این اتاق مربوط نیست
    if (state.hostId && data.senderId !== state.hostId) return; // فقط وضعیت میزبان معتبر است
    if (data.v != null) {
      if (state.lastStateVersion != null && data.v <= state.lastStateVersion) return; // پیام قدیمی
      state.lastStateVersion = data.v;
    }
    state.roomState = data;
    state.roomState.at = Date.now(); // زمان رسیدن (ساعت همین گوشی) برای تشخیص تازه‌ترین وضعیت
    if (!state.currentRoom) {
      // هنوز وارد اتاق نشده‌ام، ولی ویدیوی میزبان را همان لحظه شروع کن تا
      // لودش با دست‌به‌دست شدنِ اتاق هم‌زمان شود، نه بعد از آن؛ فقط برای
      // اتاق عمومی (خصوصی اول باید میزبان قبول کند)
      if (state.joinWait && state.joinWait.info && state.joinWait.info.type !== "private") applyRoomState(data);
      return;
    }
    applyRoomState(data);
  }
  // اعمال وضعیت اتاق: اول مطمئن شو همان ویدیو باز است، بعد زمان/پخش را اصلاح کن
  function applyRoomState(data) {
    if (!data || !data.mediaId) return;
    ensureSameMedia(data, function (latest) { applyPlaybackState(latest || data); });
  }
  function ensureSameMedia(data, cb) {
    var info = currentMediaInfo();
    var myId = mediaIdOf(info.src);
    if (!data.mediaId || data.mediaId === myId) { cb(data); return; }
    if (!data.url) { setStatus("میزبان یک فایل محلی می‌بیند؛ همان ویدیو را باز کن تا همگام شوی."); return; }
    // همان ویدیو در حال بارگذاری است: وضعیت تازه را نگه دار تا وقتی بارگذاری
    // تمام شد، تازه‌ترین وضعیت اعمال شود، نه وضعیت قدیمیِ لحظه شروع
    if (mediaLoadPending && mediaLoadPending.url === data.url) { state.pendingStateData = data; return; }
    // همین URL را همین اواخر یک بار بارگذاری کرده‌ایم و ویدیو هم باز است
    // (مثلاً یک گوشی از پروکسی و دیگری مستقیم باز کرده ولی فیلم همان است):
    // دوباره از اول بارگذاری نکن — این همان حلقه‌ای بود که تازه‌وارد را
    // برای همیشه در لودینگ نگه می‌داشت. فقط صبر کن تا آماده شود.
    if (state.lastLoadAttempt && state.lastLoadAttempt.url === data.url &&
        Date.now() - state.lastLoadAttempt.at < 60000 && mediaReady()) {
      state.pendingStateData = data;
      waitForMediaReady(function () {
        var latest = state.pendingStateData || data;
        state.pendingStateData = null;
        var curId = mediaIdOf(currentMediaInfo().src);
        if (curId && latest.mediaId && curId !== latest.mediaId) return;
        cb(latest);
      });
      return;
    }
    var input = document.getElementById("urlInput");
    var btn = document.getElementById("playBtn");
    if (!input || !btn) return;
    setStatus("در حال باز کردن ویدیوی میزبان...");
    input.value = data.url;
    try { btn.click(); } catch (e) { return; }
    state.lastLoadAttempt = { url: data.url, at: Date.now() };
    state.pendingStateData = data;
    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      if (mediaReady() || tries >= 40) {
        clearInterval(timer);
        if (mediaLoadPending && mediaLoadPending.timer === timer) mediaLoadPending = null;
        var latest = state.pendingStateData || data;
        state.pendingStateData = null;
        // اگر تا الان ویدیوی دیگری باز شده (میزبان فیلم را عوض کرده)،
        // وضعیت قدیمی را روی فیلم جدید اعمال نکن
        var curId = mediaIdOf(currentMediaInfo().src);
        if (curId && latest.mediaId && curId !== latest.mediaId) return;
        // حتی اگر بعد از ۲۰ ثانیه هنوز آماده نبود، وضعیت را دور نینداز:
        // applyPlaybackState خودش تا آمدن متادیتا صبر می‌کند
        cb(latest);
      }
    }, 500);
    mediaLoadPending = { url: data.url, timer: timer };
  }
  // صبر تا آماده شدن مدیا (متادیتا)، بعد فراخوانی cb — یک‌بار، با تایم‌اوت ۸ ثانیه
  function waitForMediaReady(cb) {
    if (mediaReady()) { cb(); return; }
    var video = mediaElement();
    var done = false;
    var finish = function () { if (done) return; done = true; cb(); };
    if (video) {
      var onMeta = function () { try { video.removeEventListener("loadedmetadata", onMeta); } catch (e) {} finish(); };
      try { video.addEventListener("loadedmetadata", onMeta); } catch (e) {}
      setTimeout(function () { try { video.removeEventListener("loadedmetadata", onMeta); } catch (e) {} finish(); }, 8000);
    } else setTimeout(finish, 1000);
  }
  // اصلاح اختلاف زمانی: کمتر از ۰٫۲۵ ثانیه هیچ‌کاری نکن؛ ۰٫۲۵ تا ۱٫۵ ثانیه
  // سرعت را کمی تغییر بده؛ بیشتر از ۱٫۵ ثانیه مستقیم seek کن
  function applyPlaybackState(data) {
    if (state.iAmHostEver) return; // میزبان هیچ‌وقت وضعیت پخش دیگری را اعمال نمی‌کند
    var gen0 = state.syncGen;
    var video = mediaElement();
    if (!video) return;
    // یوتیوب با iframe خودش پخش می‌شود و از بیرون قابل seek/pause نیست
    var wrap = document.getElementById("playerWrap");
    if (wrap && wrap.classList.contains("yt-active")) return;
    // هنوز چیزی بارگذاری نشده؛ چیزی برای اصلاح نیست
    var hasSrc = false;
    try { hasSrc = !!(video.currentSrc || video.src); } catch (e) {}
    if (!hasSrc) return;
    var playing = !!data.playing;
    // اگر هنوز متادیتا نیامده، پخش/توقف را همین لحظه اعمال کن (حتی قبل از
    // متادیتا)؛ فقط seek نیاز به متادیتا دارد و تا آماده شدن صبر می‌کند —
    // وگرنه دستور pause میزبان تا چند ثانیه روی عضو اثر نمی‌کرد
    if (!mediaReady()) {
      try {
        if (playing && video.paused) {
          state.remotePlayPending = true;
          var p0 = video.play();
          if (p0 && p0.catch) p0.catch(function () { state.remotePlayPending = false; });
        } else if (!playing && !video.paused) {
          state.remotePausePending = true;
          video.pause();
        }
      } catch (e) {}
      var v = video;
      var done = false;
      var retry = function () {
        if (done) return; done = true;
        if (gen0 !== state.syncGen) return; // تا الان از اتاق خارج شده‌ام یا اتاق دیگری باز کرده‌ام
        // تازه‌ترین وضعیت را اعمال کن (نه لزوماً همان داده‌ای که این اعمال را شروع کرد)
        var next = state.roomState;
        if (!next || (data.at || 0) > (next.at || 0)) next = data;
        applyPlaybackState(next || data);
      };
      var onMeta = function () { try { v.removeEventListener("loadedmetadata", onMeta); } catch (e) {} retry(); };
      try { v.addEventListener("loadedmetadata", onMeta); } catch (e) {}
      setTimeout(function () { try { v.removeEventListener("loadedmetadata", onMeta); } catch (e) {} retry(); }, 8000);
      return;
    }
    var rate = (isFinite(data.rate) && data.rate > 0) ? data.rate : 1;
    var target = data.position || 0;
    if (playing && data.updatedAt) {
      var elapsed = (Date.now() - data.updatedAt) / 1000;
      if (elapsed > 0 && elapsed < 10) target += elapsed * rate; // جبران تأخیر رسیدن پیام
    }
    var drift = target - (video.currentTime || 0);
    var adrift = Math.abs(drift);
    state.roomRate = rate;
    state.applyingRemoteSync = true;
    state.lastRemoteApplyAt = Date.now();
    try {
      if (adrift > 1.5) {
        var nowMs = Date.now();
        if (nowMs - (state.lastSeekAppliedAt || 0) < 700) {
          // seek پشت سر هم (مثلاً کشیدن نوار پیشرفت): فقط تازه‌ترین هدف را
          // نگه دار و ۲۵۰ میلی‌ثانیه بعد از آخرین دستور اعمال کن تا ویدیو
          // با هر seek وسطی دوباره بافر نکند و عقب نیفتد
          state.pendingSeekTarget = { time: target, playing: playing, rate: rate };
          if (state.pendingSeekTimer) clearTimeout(state.pendingSeekTimer);
          state.pendingSeekTimer = setTimeout(function () {
            state.pendingSeekTimer = null;
            if (gen0 !== state.syncGen) return; // تا الان اتاق عوض شده
            var p = state.pendingSeekTarget; state.pendingSeekTarget = null;
            if (!p) return;
            var v2 = mediaElement();
            if (!v2 || !mediaReady()) return;
            state.lastSeekAppliedAt = Date.now();
            state.lastRemoteSeek = { time: p.time, at: Date.now() };
            try { v2.currentTime = p.time; } catch (e) {}
            if (p.playing && v2.paused) { var pp = v2.play(); if (pp && pp.catch) pp.catch(function () {}); }
            else if (!p.playing && !v2.paused) { try { v2.pause(); } catch (e) {} }
          }, 250);
        } else {
          state.lastSeekAppliedAt = nowMs;
          state.lastRemoteSeek = { time: target, at: nowMs };
          try { video.currentTime = target; } catch (e) {}
          // اگر seek واقعاً اعمال نشد (مثلاً movi هنوز در حال بافر بود)،
          // ۱٫۵ ثانیه بعد یک بار دیگر تلاش کن — فقط با وضعیتی که بعد از
          // این دستور رسیده باشد، وگرنه عضو را به تایم قدیمی برمی‌گرداند
          (function (appliedTarget, appliedLocalAt, appliedPlaying, appliedRate) {
            setTimeout(function () {
              if (gen0 !== state.syncGen) return; // تا الان اتاق عوض شده
              var v2 = mediaElement();
              if (!v2 || !mediaReady()) return;
              var t2 = appliedTarget;
              if (appliedPlaying) t2 += 1.5 * appliedRate;
              var rs = state.roomState;
              if (rs && rs.at && rs.at > appliedLocalAt && isFinite(rs.position)) {
                t2 = rs.position || 0;
                if (rs.playing && rs.updatedAt) {
                  var el2 = (Date.now() - rs.updatedAt) / 1000;
                  if (el2 > 0 && el2 < 10) t2 += el2 * (rs.rate || 1);
                }
              }
              if (Math.abs(t2 - (v2.currentTime || 0)) > 2) { try { v2.currentTime = t2; } catch (e) {} }
            }, 1500);
          })(target, nowMs, playing, rate);
        }
      } else if (adrift > 0.25) {
        var nudged = rate * (1 + Math.max(-0.05, Math.min(0.05, drift * 0.08)));
        try { video.playbackRate = nudged; } catch (e) {}
        if (rateRestoreTimer) clearTimeout(rateRestoreTimer);
        rateRestoreTimer = setTimeout(function () {
          var v2 = (window.__urlPlayerMedia && window.__urlPlayerMedia()) || document.getElementById("video");
          if (v2) { try { v2.playbackRate = state.roomRate || 1; } catch (e) {} }
        }, 4000);
      } else {
        try { if (video.playbackRate !== rate) video.playbackRate = rate; } catch (e) {}
      }
      if (playing && video.paused) {
        state.remotePlayPending = true;
        var p = video.play();
        if (p && p.catch) p.catch(function () { state.remotePlayPending = false; });
      } else if (!playing && !video.paused) {
        state.remotePausePending = true;
        try { video.pause(); } catch (e) {}
      }
    } catch (e) {}
    setTimeout(function () { state.applyingRemoteSync = false; }, 300);
  }
  function applyRemoteSync(action, time) {
    // رویداد فوری قدیمی (/sync) را هم از همان اصلاح اختلاف عبور بده
    var video = (window.__urlPlayerMedia && window.__urlPlayerMedia()) || document.getElementById("video");
    var playing = action === "play" ? true : action === "pause" ? false : (video ? !video.paused : true);
    applyPlaybackState({ playing: playing, position: time || 0, rate: state.roomRate || 1, updatedAt: Date.now(), at: Date.now() });
  }
  function bindVideoSync() {
    [document.getElementById("video"), document.getElementById("moviPlayer")].forEach(function (video) {
      if (!video || video._roomsSyncBound) return;
      video._roomsSyncBound = true;
      // پژواک play/pause از راه دور را با پرچم بگیر، نه با پنجره زمانی:
      // اگر play از راه دور در راه بود، رویداد play بعدی پژواک همان است
      video.addEventListener("play", function () {
        state.remotePausePending = false;
        if (state.remotePlayPending) { state.remotePlayPending = false; return; }
        if (!state.applyingRemoteSync) sendLocalSync("play");
      });
      video.addEventListener("pause", function () {
        state.remotePlayPending = false;
        if (state.remotePausePending) { state.remotePausePending = false; return; }
        if (!state.applyingRemoteSync) sendLocalSync("pause");
      });
      video.addEventListener("seeked", function () { if (!state.applyingRemoteSync) sendLocalSync("seek"); });
      // seeking همان لحظه تغییر currentTime می‌آید (قبل از کامل شدن seek)؛
      // برای movi که seek را ناهمگام انجام می‌دهد مطمئن‌تر از seeked است
      video.addEventListener("seeking", function () { if (!state.applyingRemoteSync) sendLocalSync("seek"); });
      video.addEventListener("ratechange", function () { if (!state.applyingRemoteSync && state.isHost && state.currentRoom) publishState(); });
      video.addEventListener("loadedmetadata", function () { if (state.isHost && state.currentRoom) publishState(); });
    });
  }

  // ---------- اتصال UI ----------
  function bind() {
    els.userName = $("#chatUserName");
    els.roomName = $("#roomName");
    els.roomType = $("#roomType");
    els.roomPassword = $("#roomPassword");
    els.createRoomBtn = $("#createRoomBtn");
    els.livePublicRooms = $("#livePublicRooms");
    els.joinRoomId = $("#joinRoomId");
    els.joinRoomPassword = $("#joinRoomPassword");
    els.joinRoomBtn = $("#joinRoomBtn");
    els.roomStatus = $("#roomStatus");
    els.currentRoomPanel = $("#currentRoomPanel");
    els.currentRoomName = $("#currentRoomName");
    els.currentRoomType = $("#currentRoomType");
    els.currentRoomHost = $("#currentRoomHost");
    els.currentRoomCount = $("#currentRoomCount");
    els.inviteLink = $("#inviteLink");
    els.copyInviteBtn = $("#copyInviteBtn");
    els.membersList = $("#membersList");
    els.chatMessages = $("#chatMessages");
    els.chatInput = $("#chatInput");
    els.sendChatBtn = $("#sendChatBtn");
    els.leaveRoomBtn = $("#leaveRoomBtn");
    els.hostControls = $("#hostControls");
    els.roomsCard = $("#roomsCard");
    els.roomsToggle = $("#roomsToggle");

    if (els.roomsCard && window.innerWidth <= 640) els.roomsCard.classList.add("collapsed");
    if (els.roomsToggle) {
      els.roomsToggle.textContent = (els.roomsCard && els.roomsCard.classList.contains("collapsed")) ? "▼ باز کردن" : "▲ بستن";
      els.roomsToggle.addEventListener("click", function () {
        if (!els.roomsCard) return;
        els.roomsCard.classList.toggle("collapsed");
        els.roomsToggle.textContent = els.roomsCard.classList.contains("collapsed") ? "▼ باز کردن" : "▲ بستن";
      });
    }

    if (els.userName) {
      const savedName = localStorage.getItem("chatUserName");
      if (savedName) els.userName.value = savedName;
    }

    if (els.createRoomBtn) els.createRoomBtn.addEventListener("click", createRoom);
    if (els.joinRoomBtn) els.joinRoomBtn.addEventListener("click", function () {
      const name = els.joinRoomId ? els.joinRoomId.value.trim() : "";
      const pw = els.joinRoomPassword ? els.joinRoomPassword.value : "";
      if (!name) { setStatus("نام اتاق را وارد کنید."); return; }
      joinRoomByName(name, pw);
    });
    if (els.sendChatBtn) els.sendChatBtn.addEventListener("click", sendMessage);
    if (els.chatInput) els.chatInput.addEventListener("keydown", function (e) { if (e.key === "Enter") sendMessage(); });
    // دکمه چت روی ویدیو: باز کردن کارت اتاق؛ جایش بالای نوار کنترل تنظیم می‌شود
    var chatFab = document.getElementById("chatFab");
    if (chatFab) {
      chatFab.addEventListener("click", function (e) { e.stopPropagation(); openChatFromFab(); });
      var positionChatFab = function () {
        var controls = document.getElementById("controls");
        if (controls) chatFab.style.bottom = (controls.offsetHeight + 10) + "px";
      };
      positionChatFab();
      window.addEventListener("resize", positionChatFab);
      document.addEventListener("fullscreenchange", positionChatFab);
      document.addEventListener("webkitfullscreenchange", positionChatFab);
    }
    // پنل چت کوچک روی فیلم
    els.miniChat = $("#miniChat");
    els.miniChatHeader = $("#miniChatHeader");
    els.miniChatTitle = $("#miniChatTitle");
    els.miniChatCloseBtn = $("#miniChatCloseBtn");
    els.miniChatJoin = $("#miniChatJoin");
    els.miniChatRoomInput = $("#miniChatRoomInput");
    els.miniChatJoinBtn = $("#miniChatJoinBtn");
    els.miniChatMsgsSlot = $("#miniChatMsgsSlot");
    els.miniChatInputSlot = $("#miniChatInputSlot");
    els.chatInputRow = $("#chatInputRow");
    if (els.chatMessages && els.chatInputRow) {
      chatHome = {
        msgParent: els.chatMessages.parentNode, msgNext: els.chatMessages.nextSibling,
        rowParent: els.chatInputRow.parentNode, rowNext: els.chatInputRow.nextSibling
      };
    }
    applyMiniChatSize();
    if (els.miniChat) {
      // لمس پنل نباید ویدیو را pause کند (هندلرهای پخش روی خود ویدیو هستند)
      els.miniChat.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
      els.miniChat.addEventListener("pointerup", function (e) { e.stopPropagation(); });
      els.miniChat.addEventListener("touchend", function (e) { e.stopPropagation(); });
      els.miniChat.addEventListener("click", function (e) { e.stopPropagation(); });
      var repositionMiniChat = function () { if (miniChatOpen && !miniChatPos) applyMiniChatPosition(); };
      window.addEventListener("resize", repositionMiniChat);
      document.addEventListener("fullscreenchange", repositionMiniChat);
      document.addEventListener("webkitfullscreenchange", repositionMiniChat);
    }
    if (els.miniChatCloseBtn) els.miniChatCloseBtn.addEventListener("click", function (e) { e.stopPropagation(); closeMiniChat(); });
    if (els.miniChatJoinBtn) els.miniChatJoinBtn.addEventListener("click", joinFromMiniChat);
    if (els.miniChatRoomInput) els.miniChatRoomInput.addEventListener("keydown", function (e) { if (e.key === "Enter") joinFromMiniChat(); });
    bindMiniChatDrag();
    bindMiniChatResize();

    if (els.leaveRoomBtn) els.leaveRoomBtn.addEventListener("click", function () { leaveRoom(false); });
    if (els.copyInviteBtn) els.copyInviteBtn.addEventListener("click", function () {
      if (!els.inviteLink) return;
      els.inviteLink.select();
      try { document.execCommand("copy"); setStatus("لینک دعوت کپی شد."); } catch (e) { setStatus("کپی ناموفق بود."); }
    });
    if (els.userName) els.userName.addEventListener("change", function () { localStorage.setItem("chatUserName", els.userName.value); state.userName = sanitizeName(els.userName.value); });

    if (els.roomType) els.roomType.addEventListener("change", function () {
      const pwField = $("#roomPasswordWrap");
      if (pwField) pwField.style.display = els.roomType.value === "private" ? "" : "none";
    });

    renderDirectory();
    connectDirectory();
    bindVideoSync();
    setStatus("اتاق‌ها روی سرور کار می‌کنند — نام اتاق را بنویسید یا از لینک دعوت استفاده کنید.");

    // پیوستن خودکار از لینک دعوت ?room=نام اتاق
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get("room");
    if (roomParam) {
      setTimeout(function () { joinRoomByName(roomParam, ""); }, 600);
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})();
