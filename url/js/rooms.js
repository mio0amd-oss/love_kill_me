// اتاق گفتگو — همتا‌به‌همتا (بدون سرور)
//
// چرا PeerJS: گیتهاب‌پیجز فقط فایل استاتیک سرو می‌کند و نمی‌تواند
// سرور Socket.IO اجرا کند؛ localhost هم فقط روی همان دستگاه در دسترس
// است. پس اتاق‌ها مستقیم بین مرورگرها وصل می‌شوند: سیگنالینگ اولیه
// را سرویس عمومی رایگان PeerJS (0.peerjs.com) انجام می‌دهد و بعد
// پیام‌ها و همگام‌سازی ویدیو مستقیم بین اعضا ردوبدل می‌شود.
// شناسه اتاق از نام اتاق ساخته می‌شود (قطعی و یکتا)؛ هرکس نام اتاق
// را بداند می‌تواند با همان صفحه (روی گیتهاب‌پیجز) به آن بپیوندد.
// میزبان، همان مرورگری است که اتاق را ساخته؛ اگر میزبان برود اتاق
// بسته می‌شود و هرکس می‌تواند با همان نام دوباره آن را بسازد.
(function () {
  "use strict";

  const $ = Utils.$;

  const els = {
    userName: null,
    roomName: null,
    roomType: null,
    roomPassword: null,
    createRoomBtn: null,
    refreshRoomsBtn: null,
    publicRooms: null,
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
    roomsToggle: null
  };

  const state = {
    peer: null,          // PeerJS peer خودم
    myPeerId: null,
    isHost: false,
    hostConn: null,      // (عضو) اتصال به میزبان
    members: new Map(),  // (میزبان) peerId -> {name, muted, conn}
    conns: new Map(),    // (میزبان) peerId -> DataConnection
    currentRoom: null,   // {id, name, type, hostId, hostName, isHost, _password}
    messages: [],
    userName: "کاربر",
    applyingRemoteSync: false,
    joinTimer: null
  };

  const MAX_MESSAGES = 200;
  const MAX_MSG_LEN = 500;
  const MAX_NAME_LEN = 30;
  const RATE_WINDOW_MS = 10000;
  const RATE_MAX = 6;
  const rateBuckets = new Map(); // peerId -> timestamps[]

  function setStatus(msg) { if (els.roomStatus) els.roomStatus.textContent = msg || ""; }

  // ---------- شناسه قطعی اتاق از روی نام ----------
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
  function roomPeerId(name) { return "urlplayer-r-" + hashName(name); }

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
  function rateOk(peerId) {
    const arr = rateBuckets.get(peerId) || [];
    const cutoff = Date.now() - RATE_WINDOW_MS;
    const recent = arr.filter(t => t > cutoff);
    if (recent.length >= RATE_MAX) { rateBuckets.set(peerId, recent); return false; }
    recent.push(Date.now());
    rateBuckets.set(peerId, recent);
    return true;
  }

  // ---------- اتاق‌های اخیر (جای فهرست عمومی سرور) ----------
  function getRecentRooms() {
    try { return JSON.parse(localStorage.getItem("urlplayer:recentRooms") || "[]"); } catch (e) { return []; }
  }
  function rememberRoom(name, type) {
    try {
      let list = getRecentRooms().filter(r => r.name !== name);
      list.unshift({ name: name, type: type || "public", at: Date.now() });
      list = list.slice(0, 8);
      localStorage.setItem("urlplayer:recentRooms", JSON.stringify(list));
    } catch (e) {}
  }
  function renderRecentRooms() {
    if (!els.publicRooms) return;
    const list = getRecentRooms();
    els.publicRooms.innerHTML = "";
    if (!list.length) {
      els.publicRooms.innerHTML = '<div class="hint">هنوز اتاقی نساخته‌اید یا به اتاقی نپیوسته‌اید. نام اتاق را بنویسید و بپیوندید.</div>';
      return;
    }
    list.forEach(function (r) {
      const div = document.createElement("div");
      div.className = "room-card";
      div.innerHTML =
        '<div class="room-card-title">' + Utils.escapeHtml(r.name) + '</div>' +
        '<div class="room-card-meta">' + (r.type === "private" ? "خصوصی" : "عمومی") + '</div>' +
        '<div class="row" style="margin-top:8px;">' +
        '<button class="btn small">پیوستن</button>' +
        '</div>';
      div.querySelector("button").addEventListener("click", function () {
        const pw = (els.joinRoomPassword && els.joinRoomPassword.value) ? els.joinRoomPassword.value : "";
        joinRoomByName(r.name, pw, r.type);
      });
      els.publicRooms.appendChild(div);
    });
  }

  // ---------- رندر اتاق و پیام‌ها ----------
  function memberList() {
    return Array.from(state.members.entries()).map(([peerId, m]) => ({
      peerId: peerId,
      name: m.name,
      isHost: peerId === state.myPeerId,
      muted: !!m.muted
    }));
  }
  function renderMembers() {
    if (!els.membersList) return;
    els.membersList.innerHTML = "";
    const list = state.isHost ? memberList() : (state.membersListCache || []);
    list.forEach(function (m) {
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
    if (els.currentRoomHost) els.currentRoomHost.textContent = state.currentRoom.hostName || "";
    if (els.currentRoomCount) els.currentRoomCount.textContent = state.isHost ? state.members.size : (state.membersListCache || []).length;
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
    div.className = "chat-msg" + (msg.system ? " system" : "") + (msg.senderId === state.myPeerId ? " mine" : "");
    div.setAttribute("data-msg-id", msg.id);
    const time = new Date(msg.timestamp).toLocaleTimeString("fa-IR");
    let html = "";
    if (!msg.system) {
      html += '<div class="msg-meta"><span class="msg-name">' + Utils.escapeHtml(msg.senderName) + '</span><span class="msg-time">' + time + '</span></div>';
    }
    html += '<div class="msg-text">' + Utils.escapeHtml(msg.text) + '</div>';
    if (state.currentRoom && state.currentRoom.isHost && !msg.system && msg.senderId !== state.myPeerId) {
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

  // ---------- ابزار Peer ----------
  function peerReady() {
    if (typeof Peer === "undefined") {
      setStatus("کتابخانه PeerJS بارگذاری نشده است؛ صفحه را تازه کنید.");
      return false;
    }
    return true;
  }
  function destroyPeer() {
    if (state.joinTimer) { clearTimeout(state.joinTimer); state.joinTimer = null; }
    try { if (state.hostConn) state.hostConn.close(); } catch (e) {}
    state.hostConn = null;
    try {
      state.conns.forEach(function (c) { try { c.close(); } catch (e) {} });
    } catch (e) {}
    state.conns.clear();
    state.members.clear();
    try { if (state.peer) state.peer.destroy(); } catch (e) {}
    state.peer = null;
    state.myPeerId = null;
  }
  function resetRoomState() {
    state.currentRoom = null;
    state.isHost = false;
    state.messages = [];
    state.membersListCache = [];
    hideCurrentRoom();
  }

  // ---------- میزبان ----------
  function broadcast(data, exceptPeerId) {
    state.conns.forEach(function (conn, peerId) {
      if (peerId === exceptPeerId) return;
      try { if (conn.open) conn.send(data); } catch (e) {}
    });
  }
  function broadcastMembers() {
    const list = memberList();
    broadcast({ type: "members", members: list });
    state.membersListCache = list;
    renderMembers();
    updateRoomHeader();
  }
  function hostSay(text) {
    const msg = { id: newId(), system: true, senderName: "سیستم", text: text, timestamp: Date.now() };
    pushHistory(msg);
    broadcast({ type: "chat-new", msg: msg });
    appendMessage(msg);
  }

  function createRoom() {
    if (!peerReady()) return;
    const name = (els.roomName && els.roomName.value.trim()) ? els.roomName.value.trim() : "اتاق جدید";
    const type = (els.roomType && els.roomType.value) || "public";
    const password = (els.roomPassword && els.roomPassword.value) ? els.roomPassword.value : "";
    if (type === "private" && !password) { setStatus("برای اتاق خصوصی رمز عبور الزامی است."); return; }
    state.userName = sanitizeName(els.userName ? els.userName.value : state.userName);
    if (els.userName) els.userName.value = state.userName;
    if (state.currentRoom) leaveRoom(true);
    destroyPeer();
    setStatus("در حال ایجاد اتاق «" + name + "»...");
    const id = roomPeerId(name);
    let peer;
    try { peer = new Peer(id); } catch (e) { setStatus("ایجاد اتاق ناموفق بود."); return; }
    state.peer = peer;
    peer.on("open", function (pid) {
      state.myPeerId = pid;
      state.isHost = true;
      state.currentRoom = { id: id, name: name, type: type, hostId: pid, hostName: state.userName, isHost: true, _password: password };
      state.members.set(pid, { name: state.userName, muted: false, conn: null });
      state.messages = [];
      renderCurrentRoom();
      renderMembers();
      renderMessages(true);
      rememberRoom(name, type);
      renderRecentRooms();
      setStatus("اتاق «" + name + "» ساخته شد. شما میزبان هستید.");
      hostSay(state.userName + " اتاق را ایجاد کرد.");
      if (window.collapseSubtitleCard) { try { window.collapseSubtitleCard(); } catch (e) {} }
      if (els.roomsCard) { try { els.roomsCard.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch (e) {} }
    });
    peer.on("connection", function (conn) { handleIncomingConnection(conn); });
    peer.on("error", function (err) {
      if (err && err.type === "unavailable-id") {
        // اتاق از قبل وجود دارد؛ به‌جای ساختن، به آن بپیوند
        setStatus("اتاق «" + name + "» از قبل وجود دارد؛ به آن می‌پیوندم...");
        destroyPeer();
        joinRoomByName(name, password, type);
      } else if (err && (err.type === "network" || err.type === "server-error" || err.type === "socket-error")) {
        setStatus("ارتباط با شبکه همتا برقرار نشد. اینترنت را چک کنید و دوباره تلاش کنید.");
      }
    });
  }

  function handleIncomingConnection(conn) {
    let helloTimer = setTimeout(function () { try { conn.close(); } catch (e) {} }, 15000);
    conn.on("data", function (data) {
      if (!data || typeof data !== "object") return;
      if (data.type === "hello") {
        clearTimeout(helloTimer);
        const memberName = sanitizeName(data.name);
        const room = state.currentRoom;
        if (!room || !state.isHost) { try { conn.close(); } catch (e) {} return; }
        if (room.type === "private" && (data.password || "") !== (room._password || "")) {
          try { conn.send({ type: "join-denied", error: "رمز عبور اشتباه است یا دسترسی ندارید." }); } catch (e) {}
          setTimeout(function () { try { conn.close(); } catch (e) {} }, 300);
          return;
        }
        const peerId = conn.peer;
        state.members.set(peerId, { name: memberName, muted: false, conn: conn });
        state.conns.set(peerId, conn);
        const video = document.getElementById("video");
        try {
          conn.send({
            type: "joined",
            room: { id: room.id, name: room.name, type: room.type, hostId: state.myPeerId, hostName: state.userName },
            members: memberList(),
            messages: state.messages.slice(-50),
            isHost: false,
            yourId: peerId,
            video: video ? { time: video.currentTime || 0, paused: video.paused } : { time: 0, paused: true }
          });
        } catch (e) {}
        broadcastMembers();
        hostSay(memberName + " به اتاق پیوست.");
        wireMemberConnection(conn, peerId);
      } else if (data.type === "chat") {
        const m = state.members.get(conn.peer);
        if (!m) return;
        if (m.muted) { try { conn.send({ type: "chat-error", error: "شما بی‌صدا (mute) شده‌اید." }); } catch (e) {} return; }
        if (!rateOk(conn.peer)) { try { conn.send({ type: "chat-error", error: "پیام‌ها خیلی سریع ارسال می‌شوند. کمی صبر کنید." }); } catch (e) {} return; }
        const text = sanitizeText(data.text);
        if (!text) return;
        const msg = { id: newId(), senderId: conn.peer, senderName: m.name, text: text, timestamp: Date.now(), deleted: false };
        pushHistory(msg);
        broadcast({ type: "chat-new", msg: msg });
        appendMessage(msg);
      } else if (data.type === "sync") {
        // عضو پخش/توقف/جلو را عوض کرد؛ به بقیه برسان
        broadcast({ type: "sync", action: data.action, time: data.time || 0, by: conn.peer }, conn.peer);
      }
    });
    conn.on("close", function () {
      clearTimeout(helloTimer);
      memberDisconnected(conn.peer);
    });
    conn.on("error", function () { memberDisconnected(conn.peer); });
  }

  function wireMemberConnection(conn, peerId) {
    // پیام‌های بعدی همان اتصال، در handleIncomingConnection خوانده می‌شوند؛
    // اینجا فقط قطع شدن را جداگانه هم می‌گیریم تا اگر hello دیر رسید جا نماند
    conn.on("close", function () { memberDisconnected(peerId); });
  }

  function memberDisconnected(peerId) {
    if (!state.isHost) return;
    const m = state.members.get(peerId);
    if (!m) return;
    state.members.delete(peerId);
    state.conns.delete(peerId);
    hostSay((m.name || "کاربر") + " از اتاق خارج شد.");
    broadcastMembers();
  }

  function toggleMute(peerId) {
    if (!state.isHost) return;
    const m = state.members.get(peerId);
    if (!m || peerId === state.myPeerId) return;
    m.muted = !m.muted;
    state.members.set(peerId, m);
    try { const c = state.conns.get(peerId); if (c && c.open) c.send({ type: "muted", muted: m.muted }); } catch (e) {}
    hostSay(m.name + (m.muted ? " بی‌صدا شد." : " دوباره فعال شد."));
    broadcastMembers();
  }
  function kickMember(peerId) {
    if (!state.isHost) return;
    const m = state.members.get(peerId);
    if (!m || peerId === state.myPeerId) return;
    try { const c = state.conns.get(peerId); if (c && c.open) c.send({ type: "kicked", reason: "توسط میزبان از اتاق حذف شدید." }); } catch (e) {}
    setTimeout(function () {
      try { const c = state.conns.get(peerId); if (c) c.close(); } catch (e) {}
      memberDisconnected(peerId);
    }, 300);
  }
  function deleteMessage(messageId) {
    if (!state.isHost) return;
    const m = state.messages.find(x => x.id === messageId);
    if (!m) return;
    m.deleted = true;
    m.text = "پیام توسط میزبان حذف شد.";
    broadcast({ type: "chat-deleted", messageId: messageId, text: m.text });
    const el = document.querySelector('[data-msg-id="' + messageId + '"] .msg-text');
    if (el) el.textContent = m.text;
  }

  // ---------- عضو (پیوستن) ----------
  function joinRoomByName(name, password, typeHint) {
    if (!peerReady()) return;
    name = (name || "").trim();
    if (!name) { setStatus("نام اتاق را وارد کنید."); return; }
    state.userName = sanitizeName(els.userName ? els.userName.value : state.userName);
    if (els.userName) els.userName.value = state.userName;
    if (state.currentRoom) leaveRoom(true);
    destroyPeer();
    setStatus("در حال پیوستن به اتاق «" + name + "»...");
    const id = roomPeerId(name);
    let peer;
    try { peer = new Peer(); } catch (e) { setStatus("پیوستن ناموفق بود."); return; }
    state.peer = peer;
    let joined = false;
    state.joinTimer = setTimeout(function () {
      if (!joined) { setStatus("اتاق پاسخ نداد. شاید میزبان آفلاین است؛ دوباره تلاش کنید."); destroyPeer(); resetRoomState(); }
    }, 15000);
    peer.on("open", function (pid) {
      state.myPeerId = pid;
      let conn;
      try { conn = peer.connect(id, { metadata: { name: state.userName }, reliable: true }); } catch (e) { setStatus("پیوستن ناموفق بود."); return; }
      state.hostConn = conn;
      conn.on("open", function () {
        try { conn.send({ type: "hello", name: state.userName, password: password || "" }); } catch (e) {}
      });
      conn.on("data", function (data) {
        if (!data || typeof data !== "object") return;
        if (data.type === "joined") {
          joined = true;
          if (state.joinTimer) { clearTimeout(state.joinTimer); state.joinTimer = null; }
          state.isHost = false;
          state.currentRoom = { id: data.room.id, name: data.room.name, type: data.room.type, hostId: data.room.hostId, hostName: data.room.hostName, isHost: false };
          state.myPeerId = data.yourId || state.myPeerId;
          state.membersListCache = data.members || [];
          state.messages = data.messages || [];
          renderCurrentRoom();
          renderMembers();
          renderMessages(true);
          rememberRoom(data.room.name, data.room.type);
          renderRecentRooms();
          setStatus("به اتاق «" + data.room.name + "» پیوستید.");
          if (window.collapseSubtitleCard) { try { window.collapseSubtitleCard(); } catch (e) {} }
          if (els.roomsCard) { try { els.roomsCard.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch (e) {} }
          if (data.video) applyRemoteSync(data.video.paused ? "pause" : "play", data.video.time || 0);
        } else if (data.type === "join-denied") {
          setStatus(data.error || "پیوستن ناموفق بود.");
          destroyPeer();
          resetRoomState();
        } else if (data.type === "members") {
          state.membersListCache = data.members || [];
          renderMembers();
          updateRoomHeader();
        } else if (data.type === "chat-new") {
          pushHistory(data.msg);
          appendMessage(data.msg);
        } else if (data.type === "chat-deleted") {
          const m = state.messages.find(x => x.id === data.messageId);
          if (m) { m.deleted = true; m.text = data.text || "پیام حذف شد."; }
          const el = document.querySelector('[data-msg-id="' + data.messageId + '"] .msg-text');
          if (el) el.textContent = data.text || "پیام حذف شد.";
        } else if (data.type === "muted") {
          setStatus(data.muted ? "میزبان شما را بی‌صدا کرد." : "میزبان دوباره شما را فعال کرد.");
        } else if (data.type === "kicked") {
          appendSystem(data.reason || "از اتاق حذف شدید.");
          setStatus(data.reason || "از اتاق حذف شدید.");
          destroyPeer();
          resetRoomState();
        } else if (data.type === "host-left") {
          appendSystem("میزبان اتاق را ترک کرد؛ اتاق بسته شد.");
          setStatus("میزبان اتاق را ترک کرد؛ اتاق بسته شد.");
          destroyPeer();
          resetRoomState();
        } else if (data.type === "sync") {
          applyRemoteSync(data.action, data.time || 0);
        } else if (data.type === "chat-error") {
          setStatus(data.error || "ارسال ناموفق.");
        }
      });
      conn.on("close", function () {
        if (joined) {
          setStatus("اتصال به اتاق قطع شد.");
          destroyPeer();
          resetRoomState();
        }
      });
      conn.on("error", function () {
        if (!joined) { setStatus("اتاق یافت نشد. شاید میزبان آفلاین است؛ یا نام اتاق را اشتباه نوشته‌اید."); destroyPeer(); resetRoomState(); }
      });
    });
    peer.on("error", function (err) {
      if (err && err.type === "peer-unavailable" && !joined) {
        setStatus("اتاق «" + name + "» یافت نشد. اگر می‌خواهید آن را بسازید، روی «ایجاد اتاق» بزنید.");
        destroyPeer();
        resetRoomState();
      } else if (err && (err.type === "network" || err.type === "server-error" || err.type === "socket-error")) {
        if (!joined) { setStatus("ارتباط با شبکه همتا برقرار نشد. اینترنت را چک کنید و دوباره تلاش کنید."); destroyPeer(); resetRoomState(); }
      }
    });
  }

  // ---------- خروج / حذف اتاق ----------
  function leaveRoom(silent) {
    if (state.isHost && state.currentRoom) {
      // میزبان که برود اتاق حذف می‌شود
      try { broadcast({ type: "host-left" }); } catch (e) {}
      setTimeout(function () { destroyPeer(); }, 200);
      if (!silent) setStatus("اتاق «" + state.currentRoom.name + "» حذف شد.");
    } else {
      if (state.hostConn) { try { state.hostConn.close(); } catch (e) {} }
      destroyPeer();
      if (!silent) setStatus("از اتاق خارج شدید.");
    }
    resetRoomState();
    renderRecentRooms();
  }

  // ---------- پیام ----------
  function sendMessage() {
    if (!state.currentRoom) return;
    const text = (els.chatInput && els.chatInput.value) ? els.chatInput.value.trim() : "";
    if (!text) return;
    const clean = sanitizeText(text);
    if (!clean) return;
    if (state.isHost) {
      if (!rateOk(state.myPeerId)) { setStatus("پیام‌ها خیلی سریع ارسال می‌شوند. کمی صبر کنید."); return; }
      const msg = { id: newId(), senderId: state.myPeerId, senderName: state.userName, text: clean, timestamp: Date.now(), deleted: false };
      pushHistory(msg);
      broadcast({ type: "chat-new", msg: msg });
      appendMessage(msg);
      if (els.chatInput) els.chatInput.value = "";
    } else if (state.hostConn && state.hostConn.open) {
      try {
        state.hostConn.send({ type: "chat", text: clean });
        if (els.chatInput) els.chatInput.value = "";
      } catch (e) { setStatus("ارسال ناموفق."); }
    } else {
      setStatus("به اتاق متصل نیستید.");
    }
  }

  // ---------- همگام‌سازی ویدیو ----------
  function sendLocalSync(action) {
    if (!state.currentRoom) return;
    const video = document.getElementById("video");
    if (!video || !video.currentSrc) return;
    const payload = { type: "sync", action: action, time: video.currentTime || 0 };
    if (state.isHost) broadcast(payload);
    else if (state.hostConn && state.hostConn.open) {
      try { state.hostConn.send(payload); } catch (e) {}
    }
  }
  function applyRemoteSync(action, time) {
    const video = document.getElementById("video");
    if (!video || !video.currentSrc) return;
    state.applyingRemoteSync = true;
    try {
      if (isFinite(time) && Math.abs(video.currentTime - time) > 1.5) {
        try { video.currentTime = time; } catch (e) {}
      }
      if (action === "play") {
        const p = video.play();
        if (p && p.catch) p.catch(function () {});
      } else if (action === "pause") {
        try { video.pause(); } catch (e) {}
      }
    } catch (e) {}
    setTimeout(function () { state.applyingRemoteSync = false; }, 300);
  }
  function bindVideoSync() {
    const video = document.getElementById("video");
    if (!video || video._roomsSyncBound) return;
    video._roomsSyncBound = true;
    video.addEventListener("play", function () { if (!state.applyingRemoteSync) sendLocalSync("play"); });
    video.addEventListener("pause", function () { if (!state.applyingRemoteSync) sendLocalSync("pause"); });
    video.addEventListener("seeked", function () { if (!state.applyingRemoteSync) sendLocalSync("seek"); });
  }

  // ---------- اتصال UI ----------
  function bind() {
    els.userName = $("#chatUserName");
    els.roomName = $("#roomName");
    els.roomType = $("#roomType");
    els.roomPassword = $("#roomPassword");
    els.createRoomBtn = $("#createRoomBtn");
    els.refreshRoomsBtn = $("#refreshRoomsBtn");
    els.publicRooms = $("#publicRooms");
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
    if (els.refreshRoomsBtn) els.refreshRoomsBtn.addEventListener("click", renderRecentRooms);
    if (els.joinRoomBtn) els.joinRoomBtn.addEventListener("click", function () {
      const name = els.joinRoomId ? els.joinRoomId.value.trim() : "";
      const pw = els.joinRoomPassword ? els.joinRoomPassword.value : "";
      if (!name) { setStatus("نام اتاق را وارد کنید."); return; }
      joinRoomByName(name, pw);
    });
    if (els.sendChatBtn) els.sendChatBtn.addEventListener("click", sendMessage);
    if (els.chatInput) els.chatInput.addEventListener("keydown", function (e) { if (e.key === "Enter") sendMessage(); });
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

    renderRecentRooms();
    bindVideoSync();
    setStatus("اتاق‌ها بدون سرور کار می‌کنند — کافی است همین صفحه را باز کنید.");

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
