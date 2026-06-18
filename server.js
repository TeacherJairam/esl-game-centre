/*
 ╔══════════════════════════════════════════════════════════╗
 ║          ESL Game Centre — Multiplayer Server            ║
 ║  Node.js + Express + Socket.io                          ║
 ║  Handles: rooms, chat, voting, party sync, game state   ║
 ╚══════════════════════════════════════════════════════════╝
*/

const express    = require('express');
const http       = require('http');
const { Server } = require('socket.io');
const path       = require('path');

const app    = express();
const server = http.createServer(app);
const io     = new Server(server, {
  cors: { origin: '*', methods: ['GET','POST'] }
});

/* ── Serve the game HTML ── */
app.use(express.static(path.join(__dirname, 'public')));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

/* ════════════════════════════════════════════════
   IN-MEMORY STATE
════════════════════════════════════════════════ */
const players = {};   // socketId → { id, name, emoji, acc, color, bg, coins, level, status }
const parties = {};   // partyCode → { host, maxSize, topic, slots[], started }
const votes   = {};   // roomId → { counts:{gameId:n}, voters:Set }
const chats   = [];   // last 30 global chat messages

function genCode() {
  let code;
  do { code = String(Math.floor(1000 + Math.random() * 9000)); }
  while (parties[code]);
  return code;
}

function sanitize(str, maxLen = 30) {
  return String(str || '').replace(/[<>"'`]/g, '').slice(0, maxLen);
}

function broadcastOnlinePlayers() {
  const list = Object.values(players).map(p => ({
    id: p.id, name: p.name, emoji: p.emoji,
    acc: p.acc, color: p.color, status: p.status
  }));
  io.emit('online_players', list);
}

function broadcastParty(code) {
  const party = parties[code];
  if (!party) return;
  io.to(code).emit('party_update', {
    code,
    host:    party.host,
    maxSize: party.maxSize,
    topic:   party.topic,
    slots:   party.slots,
    started: party.started
  });
}

/* ════════════════════════════════════════════════
   CONNECTION
════════════════════════════════════════════════ */
io.on('connection', socket => {
  console.log(`[+] Connected: ${socket.id}`);

  /* ── JOIN / REGISTER ── */
  socket.on('player_join', data => {
    players[socket.id] = {
      id:     socket.id,
      name:   sanitize(data.name, 14) || 'Player',
      emoji:  sanitize(data.emoji, 4) || '🧗',
      acc:    sanitize(data.acc, 4)   || '',
      color:  sanitize(data.color, 8) || '#7C4DFF',
      bg:     sanitize(data.bg, 8)    || '#EDE7F6',
      coins:  Number(data.coins)      || 340,
      level:  Number(data.level)      || 1,
      status: 'idle',
      partyCode: null
    };
    // send recent chat history
    socket.emit('chat_history', chats.slice(-20));
    broadcastOnlinePlayers();
    console.log(`[JOIN] ${players[socket.id].name}`);
  });

  /* ── AVATAR UPDATE ── */
  socket.on('update_avatar', data => {
    const p = players[socket.id];
    if (!p) return;
    p.emoji = sanitize(data.emoji, 4);
    p.acc   = sanitize(data.acc, 4);
    p.color = sanitize(data.color, 8);
    p.bg    = sanitize(data.bg, 8);
    broadcastOnlinePlayers();
    // update their slot in any party
    if (p.partyCode && parties[p.partyCode]) {
      const slot = parties[p.partyCode].slots.find(s => s && s.id === socket.id);
      if (slot) { slot.emoji = p.emoji; slot.acc = p.acc; slot.color = p.color; }
      broadcastParty(p.partyCode);
    }
  });

  /* ════════════════════════════════════════════
     GLOBAL CHAT
  ════════════════════════════════════════════ */
  socket.on('global_chat', msg => {
    const p = players[socket.id];
    if (!p) return;
    const payload = {
      id:    socket.id,
      name:  p.name,
      emoji: p.emoji,
      color: p.color,
      text:  sanitize(msg, 100),
      ts:    Date.now()
    };
    chats.push(payload);
    if (chats.length > 30) chats.shift();
    io.emit('global_chat', payload);
  });

  /* ════════════════════════════════════════════
     PARTY SYSTEM
  ════════════════════════════════════════════ */

  /* CREATE */
  socket.on('create_party', ({ maxSize, topic }) => {
    const p = players[socket.id];
    if (!p) return;
    // leave any existing party first
    leaveParty(socket);
    const code = genCode();
    parties[code] = {
      host:    socket.id,
      maxSize: Math.min(Math.max(Number(maxSize)||4, 2), 25),
      topic:   sanitize(topic, 20) || 'mixed',
      slots:   new Array(25).fill(null),
      started: false
    };
    // put host in slot 0
    parties[code].slots[0] = {
      id: socket.id, name: p.name, emoji: p.emoji,
      acc: p.acc, color: p.color, ready: true, isHost: true, isBot: false
    };
    p.partyCode = code; p.status = 'party';
    socket.join(code);
    socket.emit('party_created', { code });
    broadcastParty(code);
    broadcastOnlinePlayers();
    console.log(`[PARTY] ${p.name} created room ${code}`);
  });

  /* JOIN */
  socket.on('join_party', ({ code }) => {
    const p = players[socket.id];
    if (!p) return;
    const party = parties[code];
    if (!party) { socket.emit('party_error', 'Room not found!'); return; }
    if (party.started) { socket.emit('party_error', 'Game already started!'); return; }
    const filled = party.slots.filter(Boolean).length;
    if (filled >= party.maxSize) { socket.emit('party_error', 'Party is full!'); return; }
    leaveParty(socket);
    // find first empty slot
    const idx = party.slots.findIndex((s, i) => !s && i < party.maxSize);
    party.slots[idx] = {
      id: socket.id, name: p.name, emoji: p.emoji,
      acc: p.acc, color: p.color, ready: false, isHost: false, isBot: false
    };
    p.partyCode = code; p.status = 'party';
    socket.join(code);
    socket.emit('party_joined', { code, isHost: false });
    broadcastParty(code);
    broadcastOnlinePlayers();
    // notify host
    io.to(party.host).emit('player_joined_party', { name: p.name, emoji: p.emoji });
    console.log(`[PARTY] ${p.name} joined room ${code}`);
  });

  /* READY TOGGLE */
  socket.on('party_ready', ({ ready }) => {
    const p = players[socket.id];
    if (!p || !p.partyCode) return;
    const party = parties[p.partyCode];
    if (!party) return;
    const slot = party.slots.find(s => s && s.id === socket.id);
    if (slot) { slot.ready = Boolean(ready); broadcastParty(p.partyCode); }
  });

  /* CHANGE TOPIC (host only) */
  socket.on('party_topic', ({ topic }) => {
    const p = players[socket.id];
    if (!p || !p.partyCode) return;
    const party = parties[p.partyCode];
    if (!party || party.host !== socket.id) return;
    party.topic = sanitize(topic, 20);
    broadcastParty(p.partyCode);
  });

  /* CHANGE MAX SIZE (host only) */
  socket.on('party_size', ({ maxSize }) => {
    const p = players[socket.id];
    if (!p || !p.partyCode) return;
    const party = parties[p.partyCode];
    if (!party || party.host !== socket.id) return;
    party.maxSize = Math.min(Math.max(Number(maxSize)||4, 2), 25);
    // trim slots that are now outside the new size
    for (let i = party.maxSize; i < 25; i++) {
      if (party.slots[i]) {
        // kick that player back
        const kickId = party.slots[i].id;
        party.slots[i] = null;
        if (kickId) {
          if (players[kickId]) { players[kickId].partyCode = null; players[kickId].status = 'idle'; }
          io.to(kickId).emit('party_kicked', 'Host reduced party size');
        }
      }
    }
    broadcastParty(p.partyCode);
  });

  /* INVITE */
  socket.on('invite_player', ({ targetId }) => {
    const p = players[socket.id];
    if (!p || !p.partyCode) return;
    const party = parties[p.partyCode];
    if (!party || party.host !== socket.id) return;
    const target = players[targetId];
    if (!target || target.status !== 'idle') return;
    io.to(targetId).emit('party_invite', {
      code:       p.partyCode,
      fromName:   p.name,
      fromEmoji:  p.emoji,
      topic:      party.topic
    });
  });

  /* SEND PARTY CHAT */
  socket.on('party_chat', msg => {
    const p = players[socket.id];
    if (!p || !p.partyCode) return;
    io.to(p.partyCode).emit('party_chat', {
      id: socket.id, name: p.name, emoji: p.emoji,
      color: p.color, text: sanitize(msg, 100)
    });
  });

  /* START GAME (host only) */
  socket.on('start_game', ({ gameId }) => {
    const p = players[socket.id];
    if (!p || !p.partyCode) return;
    const party = parties[p.partyCode];
    if (!party || party.host !== socket.id) return;
    party.started = true;
    // fill empty slots within maxSize with bot placeholders
    const BOTS = ['Blaze🦊','Nova🐯','Rex🐻','Pingu🐧','Comet🐼','Frost❄️','Zap💥','Mochi🐱'];
    let bi = 0;
    for (let i = 0; i < party.maxSize; i++) {
      if (!party.slots[i]) {
        const bname = BOTS[bi % BOTS.length].replace(/[^\x00-\x7F]+/, '');
        const bemoji = BOTS[bi % BOTS.length].replace(/[a-zA-Z]/g, '');
        party.slots[i] = { id: null, name: `Bot_${bi+1}`, emoji: '🤖', color: '#888', ready: true, isHost: false, isBot: true };
        bi++;
      }
    }
    io.to(p.partyCode).emit('game_starting', {
      gameId:  sanitize(gameId, 30) || 'lava',
      topic:   party.topic,
      slots:   party.slots.filter(Boolean),
      code:    p.partyCode
    });
    broadcastParty(p.partyCode);
    console.log(`[GAME] Room ${p.partyCode} starting ${gameId}`);
  });

  /* LEAVE PARTY (explicit) */
  socket.on('leave_party', () => leaveParty(socket));

  /* ════════════════════════════════════════════
     VOTE SYSTEM
  ════════════════════════════════════════════ */
  socket.on('cast_vote', ({ roomId, gameId }) => {
    roomId = sanitize(roomId, 10) || 'global';
    if (!votes[roomId]) votes[roomId] = { counts: {}, voters: new Set() };
    if (votes[roomId].voters.has(socket.id)) return; // already voted
    votes[roomId].voters.add(socket.id);
    votes[roomId].counts[gameId] = (votes[roomId].counts[gameId] || 0) + 1;
    io.to(roomId === 'global' ? [...io.sockets.adapter.rooms.get('global') || []] : roomId)
      .emit('vote_update', { counts: votes[roomId].counts });
    io.emit('vote_update', { counts: votes[roomId].counts }); // broadcast to all for global
  });

  socket.on('reset_vote', ({ roomId }) => {
    roomId = sanitize(roomId, 10) || 'global';
    votes[roomId] = { counts: {}, voters: new Set() };
    io.emit('vote_reset');
  });

  /* ════════════════════════════════════════════
     GAME EVENTS (position sync)
  ════════════════════════════════════════════ */
  socket.on('game_move', data => {
    const p = players[socket.id];
    if (!p || !p.partyCode) return;
    // relay to everyone else in the party
    socket.to(p.partyCode).emit('player_moved', {
      id: socket.id,
      x:  Number(data.x), y: Number(data.y)
    });
  });

  socket.on('player_hit_lava', data => {
    const p = players[socket.id];
    if (!p || !p.partyCode) return;
    io.to(p.partyCode).emit('player_hit_lava', { id: socket.id, lives: Number(data.lives) });
  });

  socket.on('player_eliminated', () => {
    const p = players[socket.id];
    if (!p || !p.partyCode) return;
    io.to(p.partyCode).emit('player_eliminated', { id: socket.id, name: p.name });
  });

  socket.on('game_score', ({ score }) => {
    const p = players[socket.id];
    if (!p || !p.partyCode) return;
    io.to(p.partyCode).emit('score_update', { id: socket.id, name: p.name, score: Number(score) });
  });

  /* ════════════════════════════════════════════
     DISCONNECT
  ════════════════════════════════════════════ */
  socket.on('disconnect', () => {
    const p = players[socket.id];
    leaveParty(socket);
    delete players[socket.id];
    broadcastOnlinePlayers();
    if (p) console.log(`[-] Disconnected: ${p.name}`);
  });

  /* ── HELPER: leave party cleanly ── */
  function leaveParty(sock) {
    const p = players[sock.id];
    if (!p || !p.partyCode) return;
    const code = p.partyCode;
    const party = parties[code];
    if (!party) { p.partyCode = null; return; }

    // remove from slots
    const idx = party.slots.findIndex(s => s && s.id === sock.id);
    if (idx !== -1) party.slots[idx] = null;

    sock.leave(code);
    p.partyCode = null;
    p.status = 'idle';

    // if host left, assign next human or close room
    if (party.host === sock.id) {
      const nextSlot = party.slots.find(s => s && !s.isBot);
      if (nextSlot) {
        party.host = nextSlot.id;
        nextSlot.isHost = true;
        io.to(nextSlot.id).emit('promoted_host', { code });
        broadcastParty(code);
      } else {
        // no humans left — close room
        delete parties[code];
        io.to(code).emit('party_closed', 'Host left and no players remain.');
        return;
      }
    } else {
      broadcastParty(code);
    }
    broadcastOnlinePlayers();
  }
});

/* ════════════════════════════════════════════════
   HEALTH CHECK
════════════════════════════════════════════════ */
app.get('/health', (req, res) => {
  res.json({
    status:  'ok',
    players: Object.keys(players).length,
    parties: Object.keys(parties).length,
    uptime:  Math.round(process.uptime()) + 's'
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`✅ ESL Game Centre server running on port ${PORT}`));
