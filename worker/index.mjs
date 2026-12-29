// Cloudflare entry point. Static files are served before this Worker runs;
// it only answers /api/queue, /api/party/<code> and /api/room/<id>.
import {DurableObject} from "cloudflare:workers";
import {Queue, Party, Match, partyCode} from "./match.mjs";

// Browsers always send Origin. Accept our own pages and the Capacitor shells
// (iOS, then Android), so that other sites cannot use the match server.
const appOrigins = ["capacitor://localhost", "https://localhost"];
function allowed(request) {
  const origin = request.headers.get("Origin") ?? "";
  if (appOrigins.includes(origin)) return true;
  try { return new URL(origin).host === new URL(request.url).host; } catch { return false; }
}

function client(socket) {
  return {
    send(message) { try { socket.send(JSON.stringify(message)); } catch { /* already closed */ } },
    close() { try { socket.close(1000); } catch { /* already closed */ } },
  };
}
function parse(event) {
  if (typeof event.data !== "string" || event.data.length > 1500) return null;
  try { return JSON.parse(event.data); } catch { return null; }
}
function upgrade(attach) {
  const [near, far] = Object.values(new WebSocketPair());
  far.accept();
  attach(far);
  return new Response(null, {status:101, webSocket:near});
}

// One "global" object holds the random queue. Every invitation has its own.
export class Matchmaker extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.openRoom = async (mode, looks, friends = false) => {
      const id = env.ROOMS.newUniqueId();
      const tickets = looks.map(look => look && {look, token:crypto.randomUUID()});
      await env.ROOMS.get(id).open({mode, tickets, friends});
      return tickets.map(ticket => ticket && {room:id.toString(), token:ticket.token});
    };
    this.queue = new Queue({wait:Number(env.QUEUE_WAIT_MS) || undefined, openRoom:this.openRoom});
  }
  async fetch(request) {
    const code = new URL(request.url).pathname.match(/^\/api\/party\/(.+)$/)?.[1];
    return code ? this.enterParty(code) : this.enterQueue();
  }
  enterParty(code) {
    this.party ??= new Party({mode:code[0] === "d" ? "doubles" : "singles", openRoom:this.openRoom});
    return upgrade(socket => {
      const player = client(socket);
      let count = 0;
      socket.addEventListener("message", event => {
        const message = parse(event);
        if (++count > 500) player.close();
        else if (count > 1) this.party.receive(player, message);
        else if (message?.t === "join") this.party.join(player, message);
        else player.close();
      });
      const leave = () => this.party.leave(player);
      socket.addEventListener("close", leave);
      socket.addEventListener("error", leave);
    });
  }
  enterQueue() {
    return upgrade(socket => {
      const player = client(socket);
      let joined = false;
      socket.addEventListener("message", event => {
        const message = parse(event);
        if (joined || message?.t !== "join") return;
        joined = true;
        this.queue.join(player, message);
      });
      const leave = () => this.queue.leave(player);
      socket.addEventListener("close", leave);
      socket.addEventListener("error", leave);
    });
  }
}

export class MatchRoom extends DurableObject {
  async open(setup) {
    await this.ctx.storage.put("setup", setup);
    // Clears the room even if nobody ever connects.
    await this.ctx.storage.setAlarm(Date.now()+30*60*1000);
  }
  async alarm() {
    this.stop();
    await this.ctx.storage.deleteAll();
  }
  async fetch(request) {
    if (!this.match) {
      const setup = await this.ctx.storage.get("setup");
      if (!setup) return new Response("Match not found", {status:404});
      // Another player may have connected while storage was being read.
      if (!this.match) {
        this.match = new Match({...setup, seed:crypto.getRandomValues(new Uint32Array(1))[0]});
        this.start();
      }
    }
    const token = new URL(request.url).searchParams.get("token");
    return upgrade(socket => {
      const player = client(socket), seat = this.match.connect(token, player);
      if (!seat) return;
      let budget = 60, last = Date.now();
      socket.addEventListener("message", event => {
        const now = Date.now();
        budget = Math.min(60,budget+(now-last)*.04)-1;
        last = now;
        if (budget > 0) this.match.receive(seat, parse(event));
        else budget = 0;
      });
      const leave = () => this.match.disconnect(seat, player);
      socket.addEventListener("close", leave);
      socket.addEventListener("error", leave);
    });
  }
  start() {
    let last = Date.now();
    this.timer = setInterval(() => {
      const now = Date.now();
      this.match.tick(Math.min(.5,(now-last)/1000));
      last = now;
      // Only the swap is left. Should this object restart, it must not begin
      // the match again for a phone that reconnects.
      if (this.match.final && !this.cleared) {
        this.cleared = true;
        this.ctx.waitUntil(this.ctx.storage.deleteAll());
      }
      if (this.match.done) {
        this.stop();
        this.ctx.waitUntil(this.ctx.storage.deleteAll());
      }
    }, 33);
  }
  stop() {
    clearInterval(this.timer);
    for (const seat of this.match?.seats ?? []) seat.client?.close();
  }
}

export default {
  async fetch(request, env) {
    const {pathname} = new URL(request.url);
    const room = pathname.match(/^\/api\/room\/([0-9a-f]{64})$/);
    const party = pathname.match(/^\/api\/party\/([^/]+)$/);
    if (pathname !== "/api/queue" && !room && !(party && partyCode.test(party[1]))) return new Response("Not found", {status:404});
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected WebSocket", {status:426});
    if (!allowed(request)) return new Response("Forbidden", {status:403});
    if (!room) {
      const name = party ? "party:"+party[1] : "global";
      return env.MATCHMAKER.get(env.MATCHMAKER.idFromName(name)).fetch(request);
    }
    let id;
    try { id = env.ROOMS.idFromString(room[1]); } catch { return new Response("Not found", {status:404}); }
    return env.ROOMS.get(id).fetch(request);
  },
};
