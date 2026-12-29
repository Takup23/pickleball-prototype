// Matchmaking and the authoritative match, free of any Cloudflare API so that
// tests can drive them directly. worker/index.mjs supplies sockets and timers.
import sim from "../js/sim.js";
import roster from "../js/roster.js";
const {Game} = sim, {character, cleanLook, randomLook, cleanHandle} = roster;

export const seatsFor = mode => mode === "doubles" ? 4 : 2;
// Two people in a doubles match face each other, each with a CPU partner.
const order = {singles:[["P",0],["C",0]], doubles:[["P",0],["C",0],["P",1],["C",1]]};

export class Queue {
  // openRoom(mode, looks) resolves to one {room, token} ticket per look.
  constructor({openRoom, wait = 12000}) {
    this.openRoom = openRoom;
    this.wait = wait;
    this.waiting = [];
  }
  join(client, {mode, look} = {}) {
    if (mode !== "singles" && mode !== "doubles") return client.close();
    if (this.waiting.length >= 500) return this.giveUp({client});
    const entry = {client, mode, look:cleanLook(look)};
    this.waiting.push(entry);
    entry.timer = setTimeout(() => this.expire(entry), this.wait);
    const group = this.waiting.filter(e => e.mode === mode);
    this.announce(mode);
    if (group.length >= seatsFor(mode)) return this.start(group.slice(0,seatsFor(mode)));
  }
  leave(client) {
    const entry = this.waiting.find(e => e.client === client);
    if (!entry) return;
    this.remove(entry);
    this.announce(entry.mode);
  }
  remove(entry) {
    clearTimeout(entry.timer);
    this.waiting = this.waiting.filter(e => e !== entry);
  }
  announce(mode) {
    const group = this.waiting.filter(e => e.mode === mode);
    for (const {client} of group) client.send({t:"wait", found:group.length, need:seatsFor(mode)});
  }
  expire(entry) {
    const group = this.waiting.filter(e => e.mode === entry.mode);
    // A doubles match can start short-handed; CPUs take the empty seats.
    if (group.length >= 2) return this.start(group);
    this.remove(entry);
    this.giveUp(entry);
  }
  giveUp({client}) {
    client.send({t:"cpu"});
    client.close();
  }
  async start(entries) {
    entries.forEach(entry => this.remove(entry));
    try {
      const tickets = await this.openRoom(entries[0].mode, entries.map(e => e.look));
      entries.forEach(({client},i) => { client.send({t:"match", ...tickets[i]}); client.close(); });
    } catch {
      entries.forEach(entry => this.giveUp(entry));
    }
  }
}

// "s" or "d" for the mode, then ten characters that nobody will guess.
export const partyCode = /^[sd][a-z2-9]{10}$/;

// The waiting room behind an invitation link. Anyone with the link may enter.
// It starts once everybody present has agreed to the current line-up.
export class Party {
  // openRoom(mode, looks, friends) as for Queue, except that a null look is a
  // CPU seat and `friends` is true: only these matches may swap X accounts.
  constructor({mode, openRoom, limit = 20*60*1000}) {
    this.mode = mode;
    this.openRoom = openRoom;
    this.limit = limit;
    this.members = [];
  }
  get teamSize() { return seatsFor(this.mode)/2; }
  team(side) { return this.members.filter(m => m.side === side); }
  // `key` recognises a phone that comes back after its connection dropped.
  join(client, {look, key} = {}) {
    key = typeof key === "string" && key.length <= 40 ? key : null;
    const old = key && this.members.find(m => m.key === key);
    if (!old && this.members.length >= seatsFor(this.mode)) {
      client.send({t:"full"});
      return client.close();
    }
    const side = old ? old.side : this.team("P").length <= this.team("C").length ? "P" : "C";
    const member = {client, key, side, look:cleanLook(look), ready:false};
    if (old) {
      clearTimeout(old.timer);
      this.members[this.members.indexOf(old)] = member;
      old.client.close();
    } else this.members.push(member);
    // Do not keep a forgotten tab, and the server behind it, running for ever.
    member.timer = setTimeout(() => {
      client.send({t:"expired"});
      this.leave(client);
      client.close();
    },this.limit);
    this.changed();
  }
  leave(client) {
    const member = this.members.find(m => m.client === client);
    if (!member) return;
    clearTimeout(member.timer);
    this.members = this.members.filter(m => m !== member);
    this.changed();
  }
  receive(client, message) {
    const member = this.members.find(m => m.client === client);
    if (!member || !message) return;
    if (message.t === "ready") {
      member.ready = message.ready === true && this.members.length > 1;
      if (this.members.length > 1 && this.members.every(m => m.ready)) return this.start();
      this.announce();
    } else if (message.t === "team") {
      const other = member.side === "P" ? "C" : "P";
      if (this.team(other).length >= this.teamSize) return;
      member.side = other;
      this.changed();
    }
  }
  // A different line-up needs everyone's agreement again.
  changed() {
    for (const m of this.members) m.ready = false;
    this.announce();
  }
  announce() {
    for (const {client} of this.members) client.send({t:"party", mode:this.mode,
      members:this.members.map(m => ({look:m.look, side:m.side, ready:m.ready, you:m.client === client}))});
  }
  async start() {
    const members = this.members, used = {P:0,C:0};
    this.members = [];
    for (const m of members) { clearTimeout(m.timer); m.index = used[m.side]++; }
    const seats = order[this.mode].map(([side,index]) => members.find(m => m.side === side && m.index === index));
    try {
      const tickets = await this.openRoom(this.mode, seats.map(m => m ? m.look : null), true);
      seats.forEach((m,i) => m?.client.send({t:"match", ...tickets[i]}));
    } catch {
      for (const {client} of members) client.send({t:"error"});
    }
    for (const {client} of members) client.close();
  }
}

const number = (value, lo, hi) => Number.isFinite(value) ? Math.max(lo,Math.min(hi,value)) : null;
const round = value => Math.round(value*1000)/1000;

export class Match {
  static idleAfter = 30;     // seconds without input before a CPU plays on
  static joinWithin = 7;     // seconds to wait for everyone's connection
  static pointPause = 3.4;
  static swapFor = 120;      // seconds friends may swap X accounts afterwards
  // One ticket per seat in `order`; a missing one is a CPU.
  constructor({mode, tickets, friends = false, seed = 1}) {
    const doubles = mode === "doubles", rng = sim.seededRandom(seed);
    this.mode = mode;
    this.friends = friends;
    const taken = tickets.filter(Boolean).map(t => t.look.char);
    const players = {P:[],C:[]};
    this.seats = order[mode].map(([side,index],i) => {
      const ticket = tickets[i];
      const look = ticket ? cleanLook(ticket.look) : randomLook(rng,taken);
      if (!ticket) taken.push(look.char);
      const {stats,skill} = character(look.char);
      players[side][index] = {look, stats, skill:roster.skills[skill], human:false};
      return {side, index, look, token:ticket?.token, client:null, idle:0, handle:null, met:new Map(), left:false};
    });
    this.game = new Game({doubles, players, level:"normal", volleyMode:1, seed,
      firstServer:rng()<.5?"P":"C", serveClock:12});
    for (const seat of this.seats) seat.actor = this.game.sides[seat.side][seat.index];
    this.started = false;
    this.done = false;    // the room can close
    this.final = null;    // the last snapshot, while friends may still swap
    this.clock = 0;       // seconds since the room opened
    this.pauseUntil = 0;
    this.emptySince = 0;
  }
  connect(token, client) {
    const seat = token && this.seats.find(s => s.token === token);
    if (!seat || this.done) { client.close(); return null; }
    seat.client?.close();
    seat.client = client;
    seat.idle = 0;
    seat.actor.human = true;
    // Until the client says otherwise, move the player automatically.
    seat.actor.manualInput ??= false;
    client.send({t:"hello", mode:this.mode, swap:this.friends, side:seat.side, index:seat.index,
      seats:this.seats.map(({side,index,look,token}) => ({side,index,look,cpu:!token}))});
    if (this.final) {
      client.send(this.final);
      // A phone in the background may have missed the swap it agreed to.
      this.tellMet(seat);
    }
    return seat;
  }
  disconnect(seat, client) {
    if (seat.client !== client) return;
    seat.client = null;
    seat.handle = null;
    this.release(seat);
  }
  release(seat) {
    Object.assign(seat.actor, {human:false, pending:null, stick:{x:0,z:0}});
  }
  receive(seat, message) {
    const {game} = this, {actor} = seat;
    if (!message || typeof message !== "object") return;
    if (message.t === "ping") {
      // Lets the client measure how far ahead it has to show the ball.
      if (Number.isFinite(message.n)) seat.client?.send({t:"pong", n:message.n});
    } else if (message.t === "bye") {
      // Leaving on purpose, unlike a dropped connection, is for good.
      seat.left = true;
      seat.handle = null;
    } else if (this.final) {
      if (message.t === "swap") this.swap(seat, cleanHandle(message.x));
    } else if (message.t === "mode") actor.manualInput = message.manual === true;
    else if (message.t === "stick") {
      const x = number(message.x,-1,1), z = number(message.z,-1,1);
      if (x === null || z === null) return;
      game.setStick(x,z,actor);
      if (x || z) this.wake(seat);
    } else if (message.t === "swipe") {
      const gesture = {dx:number(message.dx,-4000,4000), dy:number(message.dy,-4000,4000),
        dur:number(message.dur,.05,5), curv:number(message.curv,-2,2), H:number(message.H,200,4000)};
      if (Object.values(gesture).includes(null)) return;
      this.wake(seat);
      if (this.started) game.playerSwipe(gesture,actor);
    }
  }
  // Only people who offer their own X account see the others' who did the same.
  // Offers are kept in memory, never in storage, and nobody is told of an
  // unanswered one. A null handle takes the offer back. A dropped connection
  // also ends the offer; the client repeats it when it is back.
  swap(seat, handle) {
    seat.handle = handle;
    if (!handle) return;
    for (const other of this.seats) {
      if (other === seat || !other.handle || !other.client) continue;
      seat.met.set(this.seats.indexOf(other),other.handle);
      other.met.set(this.seats.indexOf(seat),handle);
      this.tellMet(other);
    }
    this.tellMet(seat);
  }
  tellMet({client, met}) {
    if (met.size) client.send({t:"swap", people:[...met].map(([seat,x]) => ({seat,x}))});
  }
  get staying() { return this.seats.filter(s => s.token && !s.left).length; }
  finish() {
    this.done = true;
    for (const seat of this.seats) { seat.handle = null; seat.met.clear(); }
  }
  wake(seat) {
    seat.idle = 0;
    seat.actor.human = true;
  }
  get people() { return this.seats.filter(s => s.client).length; }
  tick(dt) {
    if (this.done) return;
    this.clock += dt;
    if (this.final) {
      // Wait for dropped connections, and after a swap for anyone who may not
      // have received it, even if the other person has left.
      const needed = this.seats.some(s => s.met.size) ? 1 : 2;
      if (this.staying < needed || this.clock > this.closeAt) this.finish();
      return;
    }
    if (this.people) this.emptySince = this.clock;
    else if (this.clock-this.emptySince > 10) { this.done = true; return; }
    if (!this.started) {
      const missing = this.seats.some(s => s.token && !s.client);
      if (missing && this.clock < Match.joinWithin) return;
      this.started = true;
      this.pauseUntil = this.clock+2.5;       // time for the line-up card
      this.game.setupPoint();
    }
    const {game} = this;
    if (this.clock >= this.pauseUntil) {
      if (game.stage === "pointOver") game.next();
      for (let left = dt; left > 0; left -= .1) game.update(Math.min(left,.1));
      if (game.stage === "live" || game.stage === "serveWait") for (const seat of this.seats) {
        if (!seat.client || !seat.actor.human) continue;
        seat.idle += dt;
        if (seat.idle > Match.idleAfter) this.release(seat);
      }
    }
    const state = this.snapshot();
    if (state.e.some(e => e.type === "point")) this.pauseUntil = this.clock+Match.pointPause;
    for (const seat of this.seats) seat.client?.send(state);
    if (game.stage !== "gameOver") return;
    if (this.friends && this.people && this.staying > 1) {
      this.final = state;
      this.closeAt = this.clock+Match.swapFor;
    } else this.done = true;
  }
  snapshot() {
    const g = this.game, {ball:b, rules:r} = g;
    const claim = g.doubles && g.stage === "live" ? g.claimant(r.receiver_of(r.lastHitter)) : null;
    return {t:"s", T:round(this.clock), stage:g.stage, toss:g.toss ? round(g.toss.progress) : null,
      b:[b.x,b.y,b.z,b.vx,b.vy,b.vz,b.wx,b.wy,b.wz].map(round),
      p:this.seats.map(({actor:a}) => [round(a.x),round(a.z),round(a.swing),round(a.charge),a.human?1:0,
        a.stroke ? [a.stroke.kind,round(a.stroke.side),round(a.stroke.height)] : 0]),
      r:{score:[r.score.P,r.score.C], server:r.server, serverIndex:r.serverIndex, serverNumber:r.serverNumber,
        right:[r.right.P,r.right.C], hits:r.hits, bounces:r.bounces, last:r.lastHitter},
      h:round(g.lastHitTime),
      // Whose ball it is, for the "yours / partner's" hint in doubles.
      c:claim && [claim.side,claim.index],
      e:g.drain()};
  }
}
