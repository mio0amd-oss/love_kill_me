const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const PORT = process.env.PORT || 3001;
const MAX_MESSAGES = 200;
const MAX_MSG_LEN = 500;
const MAX_NAME_LEN = 30;
const RATE_WINDOW_MS = 10000;
const RATE_MAX = 6;

const rooms = new Map(); // id -> room
const socketRoom = new Map(); // socketId -> roomId
const socketUser = new Map(); // socketId -> {name}
const rateBuckets = new Map(); // socketId -> timestamps[]

function hashPassword(pw, salt) {
  return crypto.createHash("sha256").update(salt + ":" + pw).digest("hex");
}
function newId() { return crypto.randomBytes(8).toString("hex"); }
function now() { return Date.now(); }
function sanitizeName(n) {
  n = (n == null ? "" : String(n)).trim().replace(/[\r\n]/g, " ");
  if (!n) n = "کاربر";
  return n.slice(0, MAX_NAME_LEN);
}
function sanitizeText(t) {
  t = (t == null ? "" : String(t)).trim();
  t = t.replace(/[\u0000-\u001F\u007F]/g, "");
  return t.slice(0, MAX_MSG_LEN);
}
function rateOk(socketId) {
  const arr = rateBuckets.get(socketId) || [];
  const cutoff = now() - RATE_WINDOW_MS;
  const recent = arr.filter(t => t > cutoff);
  if (recent.length >= RATE_MAX) { rateBuckets.set(socketId, recent); return false; }
  recent.push(now());
  rateBuckets.set(socketId, recent);
  return true;
}

function publicRoomInfo(room) {
  return {
    id: room.id,
    name: room.name,
    type: room.type,
    hostId: room.hostId,
    hostName: room.hostName,
    memberCount: room.members.size,
    createdAt: room.createdAt
  };
}

function broadcastRooms(io) {
  const list = Array.from(rooms.values())
    .filter(r => r.type === "public")
    .map(publicRoomInfo);
  io.emit("rooms:list", list);
}

function memberList(room) {
  return Array.from(room.members.entries()).map(([sid, m]) => ({
    socketId: sid,
    name: m.name,
    isHost: sid === room.hostId,
    muted: !!m.muted
  }));
}

function systemMessage(room, text) {
  const msg = { id: newId(), system: true, senderName: "سیستم", text: text, timestamp: now() };
  room.messages.push(msg);
  if (room.messages.length > MAX_MESSAGES) room.messages.shift();
  return msg;
}

function leaveRoom(io, socket, reason) {
  const roomId = socketRoom.get(socket.id);
  if (!roomId) return;
  const room = rooms.get(roomId);
  socketRoom.delete(socket.id);
  socket.leave(roomId);
  if (!room) return;
  const member = room.members.get(socket.id);
  const name = member ? member.name : (socketUser.get(socket.id) || {}).name || "کاربر";
  room.members.delete(socket.id);
  if (room.members.size === 0) {
    rooms.delete(roomId);
    broadcastRooms(io);
    return;
  }
  // host transfer
  if (room.hostId === socket.id) {
    const next = room.members.keys().next().value;
    room.hostId = next;
    const nm = room.members.get(next);
    room.hostName = nm ? nm.name : room.hostName;
    io.to(roomId).emit("room:hostChanged", { hostId: room.hostId, hostName: room.hostName });
  }
  const msg = systemMessage(room, name + " از اتاق خارج شد." + (reason ? " (" + reason + ")" : ""));
  io.to(roomId).emit("room:memberLeft", { socketId: socket.id, name: name });
  io.to(roomId).emit("chat:newMessage", msg);
  io.to(roomId).emit("room:members", memberList(room));
  io.to(roomId).emit("room:info", publicRoomInfo(room));
  broadcastRooms(io);
}

const server = http.createServer((req, res) => {
  // minimal health endpoint
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("OK");
    return;
  }
  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not found");
});
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] },
  transports: ["websocket", "polling"]
});

io.on("connection", (socket) => {
  socketUser.set(socket.id, { name: "کاربر" });

  socket.on("getRooms", () => {
    const list = Array.from(rooms.values()).filter(r => r.type === "public").map(publicRoomInfo);
    socket.emit("rooms:list", list);
  });

  socket.on("room:create", (data, cb) => {
    try {
      data = data || {};
      const name = sanitizeName(data.name || "اتاق جدید");
      const type = data.type === "private" ? "private" : "public";
      const userName = sanitizeName(data.userName);
      socketUser.set(socket.id, { name: userName });
      // leave previous
      leaveRoom(io, socket, "تغییر اتاق");

      const salt = crypto.randomBytes(8).toString("hex");
      const passwordHash = (type === "private" && data.password) ? hashPassword(String(data.password), salt) : null;
      const room = {
        id: newId(),
        name: name,
        type: type,
        salt: salt,
        passwordHash: passwordHash,
        hostId: socket.id,
        hostName: userName,
        members: new Map(),
        messages: [],
        createdAt: now()
      };
      room.members.set(socket.id, { name: userName, muted: false, joinedAt: now() });
      rooms.set(room.id, room);
      socketRoom.set(socket.id, room.id);
      socket.join(room.id);

      const info = publicRoomInfo(room);
      socket.emit("room:joined", {
        room: Object.assign({}, info, { type: room.type }),
        members: memberList(room),
        messages: room.messages,
        isHost: true
      });
      const msg = systemMessage(room, userName + " اتاق را ایجاد کرد.");
      io.to(room.id).emit("chat:newMessage", msg);
      io.to(room.id).emit("room:members", memberList(room));
      broadcastRooms(io);
      if (typeof cb === "function") cb({ ok: true, roomId: room.id });
    } catch (e) {
      if (typeof cb === "function") cb({ ok: false, error: "خطا در ایجاد اتاق." });
    }
  });

  socket.on("room:join", (data, cb) => {
    try {
      data = data || {};
      const roomId = String(data.roomId || "").trim();
      const room = rooms.get(roomId);
      if (!room) {
        if (typeof cb === "function") cb({ ok: false, error: "اتاق یافت نشد." });
        return;
      }
      const userName = sanitizeName(data.userName);
      socketUser.set(socket.id, { name: userName });

      if (room.type === "private") {
        if (!data.password || hashPassword(String(data.password), room.salt) !== room.passwordHash) {
          if (typeof cb === "function") cb({ ok: false, error: "رمز عبور اشتباه است یا دسترسی ندارید." });
          return;
        }
      }

      leaveRoom(io, socket, "تغییر اتاق");

      room.members.set(socket.id, { name: userName, muted: false, joinedAt: now() });
      socketRoom.set(socket.id, room.id);
      socket.join(room.id);

      const isHost = room.hostId === socket.id;
      socket.emit("room:joined", {
        room: Object.assign({}, publicRoomInfo(room), { type: room.type }),
        members: memberList(room),
        messages: room.messages,
        isHost: isHost
      });
      const msg = systemMessage(room, userName + " به اتاق پیوست.");
      io.to(room.id).emit("chat:newMessage", msg);
      io.to(room.id).emit("room:memberJoined", { socketId: socket.id, name: userName });
      io.to(room.id).emit("room:members", memberList(room));
      io.to(room.id).emit("room:info", publicRoomInfo(room));
      broadcastRooms(io);
      if (typeof cb === "function") cb({ ok: true, roomId: room.id });
    } catch (e) {
      if (typeof cb === "function") cb({ ok: false, error: "خطا در پیوستن به اتاق." });
    }
  });

  socket.on("room:leave", () => {
    leaveRoom(io, socket, "خروج داوطلبانه");
  });

  socket.on("chat:message", (data, cb) => {
    try {
      const roomId = socketRoom.get(socket.id);
      if (!roomId) { if (typeof cb === "function") cb({ ok: false, error: "ابتدا به اتاق بپیوندید." }); return; }
      const room = rooms.get(roomId);
      if (!room) { if (typeof cb === "function") cb({ ok: false, error: "اتاق وجود ندارد." }); return; }
      const member = room.members.get(socket.id);
      if (!member) { if (typeof cb === "function") cb({ ok: false, error: "عضو اتاق نیستید." }); return; }
      if (member.muted) { if (typeof cb === "function") cb({ ok: false, error: "شما بی‌صدا (mute) شده‌اید." }); return; }
      if (!rateOk(socket.id)) { if (typeof cb === "function") cb({ ok: false, error: "پیام‌ها خیلی سریع ارسال می‌شوند. کمی صبر کنید." }); return; }

      const text = sanitizeText(data && data.text);
      if (!text) { if (typeof cb === "function") cb({ ok: false, error: "پیام خالی است." }); return; }

      const msg = {
        id: newId(),
        roomId: roomId,
        senderId: socket.id,
        senderName: member.name,
        text: text,
        timestamp: now(),
        deleted: false
      };
      room.messages.push(msg);
      if (room.messages.length > MAX_MESSAGES) room.messages.shift();
      io.to(roomId).emit("chat:newMessage", msg);
      if (typeof cb === "function") cb({ ok: true });
    } catch (e) {
      if (typeof cb === "function") cb({ ok: false, error: "خطا در ارسال پیام." });
    }
  });

  socket.on("chat:delete", (data, cb) => {
    try {
      const roomId = socketRoom.get(socket.id);
      const room = roomId ? rooms.get(roomId) : null;
      if (!room) { if (typeof cb === "function") cb({ ok: false, error: "اتاق یافت نشد." }); return; }
      if (room.hostId !== socket.id) { if (typeof cb === "function") cb({ ok: false, error: "فقط میزبان می‌تواند پیام را حذف کند." }); return; }
      const msgId = data && data.messageId;
      const idx = room.messages.findIndex(m => m.id === msgId);
      if (idx === -1) { if (typeof cb === "function") cb({ ok: false, error: "پیام یافت نشد." }); return; }
      room.messages[idx].deleted = true;
      room.messages[idx].text = "پیام توسط میزبان حذف شد.";
      io.to(roomId).emit("chat:messageDeleted", { messageId: msgId, text: room.messages[idx].text });
      if (typeof cb === "function") cb({ ok: true });
    } catch (e) {
      if (typeof cb === "function") cb({ ok: false, error: "خطا در حذف پیام." });
    }
  });

  socket.on("room:mute", (data, cb) => {
    try {
      const roomId = socketRoom.get(socket.id);
      const room = roomId ? rooms.get(roomId) : null;
      if (!room || room.hostId !== socket.id) { if (typeof cb === "function") cb({ ok: false, error: "دسترسی ندارید." }); return; }
      const target = data && data.targetSocketId;
      if (!room.members.has(target) || target === room.hostId) { if (typeof cb === "function") cb({ ok: false, error: "کاربر معتبر نیست." }); return; }
      const m = room.members.get(target);
      m.muted = !m.muted;
      room.members.set(target, m);
      const msg = systemMessage(room, (m.name) + (m.muted ? " بی‌صدا شد." : " دوباره فعال شد."));
      io.to(roomId).emit("chat:newMessage", msg);
      io.to(roomId).emit("room:members", memberList(room));
      if (typeof cb === "function") cb({ ok: true, muted: m.muted });
    } catch (e) {
      if (typeof cb === "function") cb({ ok: false, error: "خطا." });
    }
  });

  socket.on("room:remove", (data, cb) => {
    try {
      const roomId = socketRoom.get(socket.id);
      const room = roomId ? rooms.get(roomId) : null;
      if (!room || room.hostId !== socket.id) { if (typeof cb === "function") cb({ ok: false, error: "دسترسی ندارید." }); return; }
      const target = data && data.targetSocketId;
      if (!room.members.has(target) || target === room.hostId) { if (typeof cb === "function") cb({ ok: false, error: "کاربر معتبر نیست." }); return; }
      const targetSocket = io.sockets.sockets.get(target);
      if (targetSocket) {
        io.to(target).emit("room:kicked", { reason: "توسط میزبان از اتاق حذف شدید." });
        leaveRoom(io, targetSocket, "حذف توسط میزبان");
      }
      if (typeof cb === "function") cb({ ok: true });
    } catch (e) {
      if (typeof cb === "function") cb({ ok: false, error: "خطا." });
    }
  });

  socket.on("room:transfer", (data, cb) => {
    try {
      const roomId = socketRoom.get(socket.id);
      const room = roomId ? rooms.get(roomId) : null;
      if (!room || room.hostId !== socket.id) { if (typeof cb === "function") cb({ ok: false, error: "دسترسی ندارید." }); return; }
      const target = data && data.targetSocketId;
      if (!room.members.has(target)) { if (typeof cb === "function") cb({ ok: false, error: "کاربر معتبر نیست." }); return; }
      room.hostId = target;
      room.hostName = room.members.get(target).name;
      const msg = systemMessage(room, "میزبانی به " + room.hostName + " منتقل شد.");
      io.to(roomId).emit("chat:newMessage", msg);
      io.to(roomId).emit("room:hostChanged", { hostId: room.hostId, hostName: room.hostName });
      io.to(roomId).emit("room:members", memberList(room));
      if (typeof cb === "function") cb({ ok: true });
    } catch (e) {
      if (typeof cb === "function") cb({ ok: false, error: "خطا." });
    }
  });

  socket.on("disconnect", () => {
    leaveRoom(io, socket, "قطع اتصال");
    socketUser.delete(socket.id);
    rateBuckets.delete(socket.id);
  });
});

server.listen(PORT, () => {
  console.log("Rooms server listening on port " + PORT);
});