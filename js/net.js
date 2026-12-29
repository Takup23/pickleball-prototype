// Online play: find opponents, then mirror the match that the server runs.
(function (root) {
  "use strict";
  const PB = root.PB || {...require("./roster.js"), ...require("./sim.js")};
  const {Game, clamp} = PB;

  // The website talks to its own origin. Packaged apps are not served from it.
  function serverBase(location) {
    if (/^https?:$/.test(location.protocol) && location.port !== "" || location.hostname === "pickleball.solovate.co")
      return location.origin.replace(/^http/,"ws");
    if (location.protocol === "capacitor:" || location.hostname === "localhost") return "wss://pickleball.solovate.co";
    return null;
  }

  // Resolves to {socketUrl} when people were found, or {cpu:true, reason}.
  function findMatch({base, mode, look, onStatus = () => {}, limit = 16000}) {
    let finish, socket, timer, settled = false;
    const promise = new Promise(resolve => finish = result => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { socket?.close(); } catch { /* never opened */ }
      resolve(result);
    });
    const offline = () => finish({cpu:true, reason:"offline"});
    if (!base) offline();
    else {
      timer = setTimeout(offline, limit);
      try {
        socket = new WebSocket(base+"/api/queue");
        socket.onopen = () => socket.send(JSON.stringify({t:"join", mode, look}));
        socket.onmessage = event => {
          const m = JSON.parse(event.data);
          if (m.t === "wait") onStatus(m);
          else if (m.t === "cpu") finish({cpu:true, reason:"nobody"});
          else if (m.t === "match") finish({socketUrl:base+"/api/room/"+m.room+"?token="+m.token});
        };
        socket.onerror = socket.onclose = offline;
      } catch { offline(); }
    }
    return {promise, cancel:() => finish({cancelled:true}), skip:() => finish({cpu:true, reason:"skipped"})};
  }

  // Invitations. The first letter of the code is the mode, so that a link alone
  // is enough to open the same waiting room, whoever gets there first.
  const partyPattern = /^[sd][a-z2-9]{10}$/;
  function newPartyCode(mode, random = n => crypto.getRandomValues(new Uint8Array(n))) {
    const letters = "abcdefghijkmnpqrstuvwxyz23456789";     // 32, without l and o
    return (mode === "doubles" ? "d" : "s")+[...random(10)].map(v => letters[v%32]).join("");
  }
  const partyMode = code => code[0] === "d" ? "doubles" : "singles";
  const partyLink = (base, code) => base.replace(/^ws/,"http")+"/?room="+code;

  // Waits in the room. Resolves to {socketUrl}, {cancelled:true} or {reason}.
  // Sending the link means leaving the browser, which often drops the
  // connection, so keep coming back until the player leaves.
  function joinParty({base, code, look, onState = () => {}, onLink = () => {}, patience = 8000}) {
    const key = Math.random().toString(36).slice(2)+Math.random().toString(36).slice(2);
    let finish, socket, retry, settled = false, entered = false, tries = 0;
    const send = message => { if (socket?.readyState === 1) socket.send(JSON.stringify(message)); };
    const promise = new Promise(resolve => finish = result => {
      if (settled) return;
      settled = true;
      clearTimeout(retry); clearTimeout(timer);
      const last = socket;
      socket = null;
      try { last?.close(); } catch { /* never opened */ }
      resolve(result);
    });
    const timer = setTimeout(() => { if (!entered) finish({reason:"offline"}); },patience);
    function open() {
      clearTimeout(retry);
      let mine;
      try { mine = socket = new WebSocket(base+"/api/party/"+code); } catch { return finish({reason:"offline"}); }
      mine.onopen = () => { if (mine === socket) send({t:"join",look,key}); };
      mine.onmessage = event => {
        if (mine !== socket) return;
        const m = JSON.parse(event.data);
        if (m.t === "party") {
          if (tries && entered) onLink(true);
          entered = true; tries = 0;
          onState(m);
        } else if (m.t === "match") finish({socketUrl:base+"/api/room/"+m.room+"?token="+m.token});
        else if (["full","expired","error"].includes(m.t)) finish({reason:m.t});
      };
      mine.onclose = () => {
        if (settled || mine !== socket) return;
        if (++tries === 1 && entered) onLink(false);
        retry = setTimeout(open,Math.min(5000,500*tries));
      };
    }
    if (base) open(); else finish({reason:"offline"});
    return {promise, cancel:() => finish({cancelled:true}),
      ready:ready => send({t:"ready",ready}), switchTeam:() => send({t:"team"}),
      // Call when the page is visible again: do not sit out the retry delay.
      resume() { if (!settled && socket && socket.readyState > 1) open(); }};
  }

  // The local player is always P[0] on their own screen. Turning the court by
  // 180 degrees and swapping sides gives every seat that same view.
  function viewFrom(side, index) {
    const f = side === "P" ? 1 : -1;
    const flip = s => s && (f === 1 ? s : s === "P" ? "C" : "P");
    return {f, side:flip, index:(s,i) => s === side ? i^index : i};
  }

  class RemoteGame extends Game {
    static delay = .1;
    constructor(hello, {send, now = () => performance.now()/1000}) {
      const view = viewFrom(hello.side, hello.index), players = {P:[],C:[]};
      for (const seat of hello.seats) {
        const {stats, skill} = PB.character(seat.look.char);
        players[view.side(seat.side)][view.index(seat.side,seat.index)] =
          {look:seat.look, stats, skill:PB.skills[skill], human:!seat.cpu};
      }
      super({doubles:hello.mode === "doubles", players, volleyMode:1});
      this.online = true;
      this.view = view;
      this.seats = hello.seats.map(s => this.sides[view.side(s.side)][view.index(s.side,s.index)]);
      this.seats.forEach((actor,i) => actor.person = !hello.seats[i].cpu);
      this.send = send;
      this.now = now;
      this.buffer = [];
      this.offset = null;
      this.sentStick = {x:0,z:0};
      this.sentAt = 0;
      this.sentMode = null;
      this.ended = false;
      // Swapping X accounts after a match with friends; null when not offered.
      this.swap = hello.swap ? {open:true, linked:true, handle:null, people:[]} : null;
      this.onSwap = () => {};
      this.events = [];
    }
    receive(state) {
      const lag = state.T-this.now();
      // Follow the fastest packets, drifting slowly in case the clocks differ.
      this.offset = this.offset === null ? lag : Math.max(this.offset-.0005, lag);
      this.buffer.push(state);
      // A hidden tab stops drawing. Drop old frames but never their events.
      if (this.buffer.length > 90) {
        const old = this.buffer.shift();
        this.buffer[0].e = [...old.e, ...this.buffer[0].e];
      }
    }
    // Offer our own X account, or take the offer back with null.
    offerHandle(handle) {
      if (!this.swap?.open) return;
      this.swap.handle = handle;
      this.send({t:"swap", x:handle});
      this.onSwap();
    }
    // Links are built from these names, so check them again. Someone who has
    // left stays on the list: both had already agreed.
    receiveSwap({people}) {
      if (!this.swap) return;
      for (const {seat,x} of people) {
        const actor = this.seats[seat], handle = PB.cleanHandle(x);
        if (!actor || !handle) continue;
        this.swap.people = [...this.swap.people.filter(p => p.actor !== actor), {actor,handle}];
      }
      this.onSwap();
    }
    // The server forgets an offer when the connection drops, so repeat ours.
    linkSwap(linked) {
      if (!this.swap?.open) return;
      this.swap.linked = linked;
      if (linked && this.swap.handle) this.send({t:"swap", x:this.swap.handle});
      this.onSwap();
    }
    endSwap() {
      if (!this.swap?.open) return;
      this.swap.open = false;
      this.onSwap();
    }
    playerSwipe(gesture) {
      if (-gesture.dy < 10) return false;
      if (!(this.stage === "live" || this.stage === "serveWait" && this.server === this.P)) return false;
      this.send({t:"swipe", ...gesture});
      return true;
    }
    // The server decides; guessing here could disagree with it.
    claimant(side) { return this.claim?.side === side ? this.claim : null; }
    next() {}
    newGame() {}
    update(dt) {
      this.sendInput();
      if (this.offset === null) return;
      const time = this.now()+this.offset-RemoteGame.delay, buffer = this.buffer;
      while (buffer.length && buffer[0].T <= time) this.apply(this.current = buffer.shift());
      const from = this.current;
      if (!from) return;
      this.t = time;
      const to = buffer[0];
      const moved = to && to.e.some(e => e.type === "serveReady");
      const k = to && !moved ? clamp((time-from.T)/(to.T-from.T),0,1) : 0;
      const mix = (a,b) => k ? a+(b-a)*k : a, f = this.view.f, ball = this.ball;
      const b = from.b, c = k ? to.b : b;
      ball.x = f*mix(b[0],c[0]); ball.y = mix(b[1],c[1]); ball.z = f*mix(b[2],c[2]);
      this.seats.forEach((actor,i) => {
        const p = from.p[i], q = k ? to.p[i] : p;
        actor.swing = Math.max(0,p[2]-Math.max(0,time-from.T));
        if (actor === this.P && this.isManual(actor) && this.stage !== "toss") return;
        actor.x = f*mix(p[0],q[0]);
        actor.z = f*mix(p[1],q[1]);
      });
      if (this.isManual(this.P)) this.predict(dt);
      if (this.stage === "serveWait" || this.stage === "toss") this.placeServeBall(this.toss?.progress ?? 0);
    }
    // Move our own player at once, then ease toward the server's position.
    predict(dt) {
      if (this.stage !== "live" && this.stage !== "serveWait") return;
      const me = this.P, latest = this.buffer.at(-1) || this.current;
      const [x,z] = latest.p[this.seats.indexOf(me)].map(v => v*this.view.f);
      for (this.acc += Math.min(dt,.1); this.acc >= PB.tick; this.acc -= PB.tick) this.moveManual(me);
      const dx = x-me.x, dz = z-me.z, far = Math.hypot(dx,dz) > 1.8;
      const pull = far ? 1 : 1-Math.exp(-dt*(this.stick.x || this.stick.z ? 2 : 9));
      me.x += dx*pull;
      me.z += dz*pull;
    }
    apply(s) {
      const {rules, view} = this, f = view.f, b = s.b;
      const pair = ([p,c]) => f === 1 ? {P:p,C:c} : {P:c,C:p};
      this.stage = s.stage;
      this.toss = s.toss === null ? null : {progress:s.toss};
      Object.assign(this.ball,{x:f*b[0],y:b[1],z:f*b[2],vx:f*b[3],vy:b[4],vz:f*b[5],wx:f*b[6],wy:b[7],wz:f*b[8]});
      rules.score = pair(s.r.score);
      rules.server = view.side(s.r.server);
      rules.serverIndex = view.index(s.r.server,s.r.serverIndex);
      rules.serverNumber = s.r.serverNumber;
      if (this.doubles) rules.right = pair([view.index("P",s.r.right[0]),view.index("C",s.r.right[1])]);
      rules.hits = s.r.hits;
      rules.bounces = s.r.bounces;
      rules.lastHitter = view.side(s.r.last);
      this.lastHitTime = s.h;
      this.claim = s.c && this.sides[view.side(s.c[0])][view.index(...s.c)];
      this.seats.forEach((actor,i) => {
        const p = s.p[i];
        actor.charge = p[3];
        actor.human = p[4] === 1;
        actor.stroke = p[5] ? {kind:p[5][0],side:p[5][1],height:p[5][2]} : null;
      });
      for (const event of s.e) this.events.push(this.localEvent(event,s));
      if (s.e.some(e => e.type === "serveReady")) {
        const [x,z] = s.p[this.seats.indexOf(this.P)];
        this.P.x = f*x; this.P.z = f*z;
      }
      if (s.stage === "gameOver") this.ended = true;
    }
    localEvent(event) {
      const e = {...event}, {view, rules} = this;
      if (e.type === "serveReady") return {...e, ...rules.preServe(), box:rules.serviceBox()};
      if (e.who) { e.by = view.index(e.who,e.by); e.who = view.side(e.who); }
      if (e.type === "bounce") { e.x *= view.f; e.z *= view.f; }
      if (e.type === "point") {
        for (const key of ["winner","faulter","nextServer","gameWinner"]) e[key] = view.side(e[key]);
        if (view.f === -1) e.score = {P:e.score.C,C:e.score.P};
      }
      return e;
    }
    sendInput() {
      const now = this.now(), {x,z} = this.stick, sent = this.sentStick;
      if (this.sentMode !== this.manual) this.send({t:"mode",manual:this.sentMode = this.manual});
      const stopped = !x && !z && (sent.x || sent.z);
      if (stopped || (x !== sent.x || z !== sent.z) && now-this.sentAt > .05
          || (x || z) && now-this.sentAt > 1) {
        this.sentStick = {x,z};
        this.sentAt = now;
        this.send({t:"stick", x:Math.round(x*100)/100, z:Math.round(z*100)/100});
      }
    }
  }

  // Opens the room and resolves to a RemoteGame, or null if it cannot be reached.
  // A dropped connection is retried while the match lasts; `onLost` fires once.
  // After a match with friends it is retried quietly while they may swap.
  const swapFor = 125000;    // a little longer than Match.swapFor
  function joinRoom(url, {onLost = () => {}, onLink = () => {}} = {}) {
    return new Promise(resolve => {
      let socket, retry, game = null, closed = false, tries = 0, swapUntil = 0;
      const send = message => { if (socket.readyState === 1) socket.send(JSON.stringify(message)); };
      const timer = setTimeout(() => { if (!game) { closed = true; socket.close(); resolve(null); } }, 6000);
      function open() {
        clearTimeout(retry);
        const mine = socket = new WebSocket(url);
        socket.onmessage = event => {
          if (mine !== socket || closed && !swapUntil) return;
          const m = JSON.parse(event.data);
          if (m.t === "hello") {
            if (swapUntil) game.linkSwap(true);
            else if (game) { game.sentMode = null; if (tries) onLink(true); }
            else {
              game = new RemoteGame(m,{send});
              game.leave = () => {
                closed = true; swapUntil = 0;
                clearTimeout(retry);
                send({t:"bye"});
                socket.close();
                game.endSwap();
              };
              // Call when the page is visible again. A socket that slept in the
              // background can look open and be dead, so take a new one.
              game.resume = () => {
                if (!swapUntil || !game.swap?.open || socket.readyState === 0) return;
                const old = socket;
                open();
                old.close();
              };
              clearTimeout(timer);
              resolve(game);
            }
            tries = 0;
          } else if (m.t === "s") {
            if (swapUntil) return;         // the result is already on screen
            game?.receive(m);
            if (m.stage !== "gameOver") return;
            if (game?.swap) swapUntil = Date.now()+swapFor;
            else closed = true;
          } else if (m.t === "swap") game?.receiveSwap(m);
        };
        socket.onclose = event => {
          if (closed || mine !== socket) return;
          if (swapUntil) {
            // 1000 is the server closing the room, not a lost connection.
            if (event.code === 1000 || Date.now() > swapUntil) { closed = true; return game.endSwap(); }
            game.linkSwap(false);
            retry = setTimeout(open,Math.min(5000,700*++tries));
            return;
          }
          if (!game) { closed = true; clearTimeout(timer); return resolve(null); }
          if (++tries > 4) { closed = true; return onLost(); }
          onLink(false);
          retry = setTimeout(() => { if (!closed) open(); }, 700*tries);
        };
      }
      open();
    });
  }

  const api = {partyPattern, newPartyCode, partyMode, partyLink, joinParty, serverBase, findMatch, joinRoom, RemoteGame, viewFrom};
  root.PB = Object.assign(root.PB || {}, PB, api);
  if (typeof module === "object" && module.exports) module.exports = api;
})(globalThis);
