(function () {
  "use strict";

  const $ = Utils.$;

  const els = {
    serverUrl: null,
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
    roomsToggle: null,
    connectChatBtn: null
  };

  const state = {
    socket: null,
    connected: false,
    userName: "کاربر",
    serverUrl: "",
    currentRoom: null, // {id,name,type,hostId,hostName,isHost}
    messages: [],
    members: [],
    mutedMap: {}
  };

  function setStatus(msg) { if (els.roomStatus) els.roomStatus.textContent = msg || ""; }

  function getServerUrl() {
    let v = els.serverUrl ? els.serverUrl.value.trim() : "";
    if (!v) v = localStorage.getItem("chatServerUrl") || "";
    if (!v) v = "http://localhost:3001";
    return v.replace(/\/$/, "");
  }

  function saveServerUrl() {
    const v = getServerUrl();
    localStorage.setItem("chatServerUrl", v);
    state.serverUrl = v;
  }

  function connect() {
    saveServerUrl();
    if (state.socket) { try { state.socket.disconnect(); } catch (e) {} }
    setStatus("در حال اتصال به سرور گفتگو...");
    try {
      state.socket = io(state.serverUrl, { transports: ["websocket", "polling"], reconnection: true });
    } catch (e) {
      setStatus("کتابخانه Socket.IO بارگذاری نشده است.");
      return;
    }
    const s = state.socket;
    s.on("connect", function () {
      state.connected = true;
      setStatus("متصل شد. " + s.id);
      s.emit("getRooms");
    });
    s.on("disconnect", function () {
      state.connected = false;
      setStatus("اتصال قطع شد. در حال تلاش برای اتصال مجدد...");
    });
    s.on("reconnect", function () {
      setStatus("اتصال مجدد برقرار شد.");
      if (state.currentRoom) {
        // rejoin
        s.emit("room:join", {
          roomId: state.currentRoom.id,
          password: state.currentRoom._password || "",
          userName: state.userName
        }, function (res) {
          if (!res || !res.ok) setStatus(res && res.error ? res.error : "اتصال مجدد ناموفق.");
        });
      } else {
        s.emit("getRooms");
      }
    });
    s.on("rooms:list", function (list) { renderPublicRooms(list || []); });
    s.on("room:joined", function (payload) {
      state.currentRoom = {
        id: payload.room.id,
        name: payload.room.name,
        type: payload.room.type,
        hostId: payload.room.hostId,
        hostName: payload.room.hostName,
        isHost: !!payload.isHost,
        _password: state._lastPassword || ""
      };
      state._lastPassword = "";
      // fix hostId from payload.room maybe
      if (payload.room.hostId) state.currentRoom.hostId = payload.room.hostId;
      state.members = payload.members || [];
      state.messages = payload.messages || [];
      renderCurrentRoom();
      renderMembers();
      renderMessages(true);
      setStatus("به اتاق «" + state.currentRoom.name + "» پیوستید.");
      // هنگام پیوستن به اتاق، کارت زیرنویس جمع می‌شود تا گفتگو جا باز کند
      if (window.collapseSubtitleCard) { try { window.collapseSubtitleCard(); } catch (e) {} }
      if (els.roomsCard) { try { els.roomsCard.scrollIntoView({ behavior: "smooth", block: "nearest" }); } catch (e) {} }
    });
    s.on("room:memberJoined", function (info) {
      appendSystem(info.name + " به اتاق پیوست.");
    });
    s.on("room:memberLeft", function (info) {
      appendSystem((info && info.name ? info.name : "کاربر") + " از اتاق خارج شد.");
    });
    s.on("room:members", function (list) {
      state.members = list || [];
      renderMembers();
      updateRoomHeader();
    });
    s.on("room:hostChanged", function (info) {
      if (state.currentRoom) {
        state.currentRoom.hostId = info.hostId;
        state.currentRoom.hostName = info.hostName;
        state.currentRoom.isHost = (info.hostId === s.id);
      }
      appendSystem("میزبانی به " + info.hostName + " منتقل شد.");
      renderMembers();
      updateRoomHeader();
    });
    s.on("room:info", function (info) {
      if (state.currentRoom) {
        state.currentRoom.name = info.name;
        state.currentRoom.memberCount = info.memberCount;
      }
      updateRoomHeader();
    });
    s.on("room:kicked", function (info) {
      appendSystem(info && info.reason ? info.reason : "از اتاق حذف شدید.");
      state.currentRoom = null;
      hideCurrentRoom();
      s.emit("getRooms");
    });
    s.on("chat:newMessage", function (msg) {
      state.messages.push(msg);
      if (state.messages.length > 200) state.messages.shift();
      appendMessage(msg);
    });
    s.on("chat:messageDeleted", function (info) {
      const m = state.messages.find(x => x.id === info.messageId);
      if (m) { m.deleted = true; m.text = info.text || "پیام حذف شد."; }
      const el = document.querySelector('[data-msg-id="' + info.messageId + '"] .msg-text');
      if (el) el.textContent = info.text || "پیام حذف شد.";
    });
  }

  function renderPublicRooms(list) {
    if (!els.publicRooms) return;
    els.publicRooms.innerHTML = "";
    if (!list.length) {
      els.publicRooms.innerHTML = '<div class="hint">اتاق عمومی فعالی وجود ندارد.</div>';
      return;
    }
    list.forEach(function (r) {
      const div = document.createElement("div");
      div.className = "room-card";
      div.innerHTML =
        '<div class="room-card-title">' + Utils.escapeHtml(r.name) + '</div>' +
        '<div class="room-card-meta">میزبان: ' + Utils.escapeHtml(r.hostName) + ' • اعضا: ' + r.memberCount + '</div>' +
        '<div class="row" style="margin-top:8px;">' +
        '<button class="btn small" data-join="' + r.id + '">پیوستن</button>' +
        '</div>';
      const btn = div.querySelector("button");
      btn.addEventListener("click", function () {
        const pw = (els.joinRoomPassword && els.joinRoomPassword.value) ? els.joinRoomPassword.value : "";
        joinRoom(r.id, pw);
      });
      els.publicRooms.appendChild(div);
    });
  }

  function joinRoom(roomId, password) {
    if (!state.connected) { setStatus("ابتدا به سرور متصل شوید."); return; }
    state.userName = sanitizeNameLocal(els.userName ? els.userName.value : state.userName);
    if (els.userName) els.userName.value = state.userName;
    state._lastPassword = password || "";
    state.socket.emit("room:join", {
      roomId: roomId,
      password: password || "",
      userName: state.userName
    }, function (res) {
      if (!res || !res.ok) setStatus(res && res.error ? res.error : "پیوستن ناموفق بود.");
    });
  }

  function sanitizeNameLocal(n) {
    n = (n == null ? "" : String(n)).trim();
    if (!n) n = "کاربر";
    return n.slice(0, 30);
  }

  function createRoom() {
    if (!state.connected) { setStatus("ابتدا به سرور متصل شوید."); return; }
    const name = (els.roomName && els.roomName.value.trim()) ? els.roomName.value.trim() : "اتاق جدید";
    const type = (els.roomType && els.roomType.value) || "public";
    const password = (els.roomPassword && els.roomPassword.value) ? els.roomPassword.value : "";
    if (type === "private" && !password) { setStatus("برای اتاق خصوصی رمز عبور الزامی است."); return; }
    state.userName = sanitizeNameLocal(els.userName ? els.userName.value : state.userName);
    if (els.userName) els.userName.value = state.userName;
    if (type === "private") state.currentRoom = state.currentRoom || {};
    state._lastPassword = password || "";
    state.socket.emit("room:create", {
      name: name,
      type: type,
      password: password,
      userName: state.userName
    }, function (res) {
      if (!res || !res.ok) setStatus(res && res.error ? res.error : "ایجاد اتاق ناموفق بود.");
      else {
        if (els.roomPassword) els.roomPassword.value = "";
      }
    });
  }

  function leaveRoom() {
    if (state.socket && state.currentRoom) {
      state.socket.emit("room:leave");
    }
    state.currentRoom = null;
    state.messages = [];
    state.members = [];
    hideCurrentRoom();
    if (state.socket) state.socket.emit("getRooms");
    setStatus("از اتاق خارج شدید.");
  }

  function sendMessage() {
    if (!state.currentRoom || !state.socket) return;
    const text = (els.chatInput && els.chatInput.value) ? els.chatInput.value.trim() : "";
    if (!text) return;
    state.socket.emit("chat:message", { text: text }, function (res) {
      if (res && !res.ok) setStatus(res.error || "ارسال ناموفق.");
      else if (els.chatInput) els.chatInput.value = "";
    });
  }

  function appendMessage(msg) {
    if (!els.chatMessages) return;
    const div = document.createElement("div");
    div.className = "chat-msg" + (msg.system ? " system" : "") + (msg.senderId === (state.socket && state.socket.id) ? " mine" : "");
    div.setAttribute("data-msg-id", msg.id);
    const time = new Date(msg.timestamp).toLocaleTimeString("fa-IR");
    let html = "";
    if (!msg.system) {
      html += '<div class="msg-meta"><span class="msg-name">' + Utils.escapeHtml(msg.senderName) + '</span><span class="msg-time">' + time + '</span></div>';
    }
    html += '<div class="msg-text">' + Utils.escapeHtml(msg.text) + '</div>';
    if (state.currentRoom && state.currentRoom.isHost && !msg.system && msg.senderId !== (state.socket && state.socket.id)) {
      html += '<div class="msg-actions"><button class="btn small ghost" data-del="' + msg.id + '">حذف</button></div>';
    }
    div.innerHTML = html;
    const delBtn = div.querySelector("[data-del]");
    if (delBtn) {
      delBtn.addEventListener("click", function () {
        if (state.socket) state.socket.emit("chat:delete", { messageId: msg.id }, function (res) {
          if (res && !res.ok) setStatus(res.error || "حذف ناموفق.");
        });
      });
    }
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

  function renderMembers() {
    if (!els.membersList) return;
    els.membersList.innerHTML = "";
    state.members.forEach(function (m) {
      const div = document.createElement("div");
      div.className = "member-item" + (m.isHost ? " host" : "") + (m.muted ? " muted" : "");
      let actions = "";
      if (state.currentRoom && state.currentRoom.isHost && !m.isHost) {
        actions = '<div class="member-actions">' +
          '<button class="btn small ghost" data-mute="' + m.socketId + '">' + (m.muted ? "فعال" : "بی‌صدا") + '</button>' +
          '<button class="btn small ghost" data-remove="' + m.socketId + '">حذف</button>' +
          '<button class="btn small ghost" data-transfer="' + m.socketId + '">میزبانی</button>' +
          '</div>';
      }
      div.innerHTML =
        '<div class="member-name">' + Utils.escapeHtml(m.name) + (m.isHost ? ' <span class="host-badge">میزبان</span>' : '') + (m.muted ? ' <span class="muted-badge">بی‌صدا</span>' : '') + '</div>' +
        actions;
      const muteBtn = div.querySelector("[data-mute]");
      if (muteBtn) muteBtn.addEventListener("click", function () {
        state.socket.emit("room:mute", { targetSocketId: m.socketId }, function (res) {
          if (res && !res.ok) setStatus(res.error || "خطا.");
        });
      });
      const removeBtn = div.querySelector("[data-remove]");
      if (removeBtn) removeBtn.addEventListener("click", function () {
        if (!confirm("این کاربر حذف شود؟")) return;
        state.socket.emit("room:remove", { targetSocketId: m.socketId }, function (res) {
          if (res && !res.ok) setStatus(res.error || "خطا.");
        });
      });
      const transferBtn = div.querySelector("[data-transfer]");
      if (transferBtn) transferBtn.addEventListener("click", function () {
        if (!confirm("میزبانی منتقل شود؟")) return;
        state.socket.emit("room:transfer", { targetSocketId: m.socketId }, function (res) {
          if (res && !res.ok) setStatus(res.error || "خطا.");
        });
      });
      els.membersList.appendChild(div);
    });
  }

  function updateRoomHeader() {
    if (!state.currentRoom) return;
    if (els.currentRoomName) els.currentRoomName.textContent = state.currentRoom.name;
    if (els.currentRoomType) els.currentRoomType.textContent = state.currentRoom.type === "private" ? "خصوصی" : "عمومی";
    if (els.currentRoomHost) els.currentRoomHost.textContent = state.currentRoom.hostName || "";
    if (els.currentRoomCount) els.currentRoomCount.textContent = state.members.length;
    if (els.inviteLink) els.inviteLink.value = window.location.origin + window.location.pathname + "?room=" + encodeURIComponent(state.currentRoom.id) + (state.currentRoom.type === "private" ? "&pw=1" : "");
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

  function bind() {
    // bind els
    els.serverUrl = $("#chatServerUrl");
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
    els.connectChatBtn = $("#connectChatBtn");

    // اتاق گفتگو در موبایل پیش‌فرض جمع‌شده تا صفحه خلوت بماند
    if (els.roomsCard && window.innerWidth <= 640) els.roomsCard.classList.add("collapsed");
    if (els.roomsToggle) {
      els.roomsToggle.textContent = (els.roomsCard && els.roomsCard.classList.contains("collapsed")) ? "▼ باز کردن" : "▲ بستن";
      els.roomsToggle.addEventListener("click", function () {
        if (!els.roomsCard) return;
        els.roomsCard.classList.toggle("collapsed");
        els.roomsToggle.textContent = els.roomsCard.classList.contains("collapsed") ? "▼ باز کردن" : "▲ بستن";
      });
    }
    if (els.connectChatBtn) els.connectChatBtn.addEventListener("click", function () { connect(); });

    if (els.serverUrl) {
      const saved = localStorage.getItem("chatServerUrl");
      if (saved) els.serverUrl.value = saved;
      else els.serverUrl.value = "http://localhost:3001";
    }
    if (els.userName) {
      const savedName = localStorage.getItem("chatUserName");
      if (savedName) els.userName.value = savedName;
    }

    if (els.createRoomBtn) els.createRoomBtn.addEventListener("click", createRoom);
    if (els.refreshRoomsBtn) els.refreshRoomsBtn.addEventListener("click", function () { if (state.socket) state.socket.emit("getRooms"); });
    if (els.joinRoomBtn) els.joinRoomBtn.addEventListener("click", function () {
      const id = els.joinRoomId ? els.joinRoomId.value.trim() : "";
      const pw = els.joinRoomPassword ? els.joinRoomPassword.value : "";
      if (!id) { setStatus("شناسه اتاق را وارد کنید."); return; }
      joinRoom(id, pw);
    });
    if (els.sendChatBtn) els.sendChatBtn.addEventListener("click", sendMessage);
    if (els.chatInput) els.chatInput.addEventListener("keydown", function (e) { if (e.key === "Enter") sendMessage(); });
    if (els.leaveRoomBtn) els.leaveRoomBtn.addEventListener("click", leaveRoom);
    if (els.copyInviteBtn) els.copyInviteBtn.addEventListener("click", function () {
      if (!els.inviteLink) return;
      els.inviteLink.select();
      try { document.execCommand("copy"); setStatus("لینک دعوت کپی شد."); } catch (e) { setStatus("کپی ناموفق بود."); }
    });
    if (els.userName) els.userName.addEventListener("change", function () { localStorage.setItem("chatUserName", els.userName.value); state.userName = sanitizeNameLocal(els.userName.value); });
    if (els.serverUrl) els.serverUrl.addEventListener("change", function () { saveServerUrl(); });

    // room type toggle
    if (els.roomType) els.roomType.addEventListener("change", function () {
      const pwField = $("#roomPasswordWrap");
      if (pwField) pwField.style.display = els.roomType.value === "private" ? "" : "none";
    });

    // auto join from URL param
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get("room");
    if (roomParam) {
      // delay join until connected
      const tryJoin = setInterval(function () {
        if (state.connected) {
          clearInterval(tryJoin);
          joinRoom(roomParam, "");
        }
      }, 500);
    }

    // اتصال خودکار فقط وقتی آدرس ذخیره‌شده هست یا صفحه روی همان دستگاه سرو می‌شود؛
    // روی گوشی، localhost بی‌فایده تلاش می‌کند و باتری می‌خورد
    const savedUrl = localStorage.getItem("chatServerUrl");
    const host = window.location.hostname;
    if (savedUrl || host === "localhost" || host === "127.0.0.1" || host === "") connect();
    else setStatus("برای گفتگو، آدرس سرور را وارد و روی «اتصال» بزنید.");
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})();