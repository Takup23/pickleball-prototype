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
  // The second part makes LINE open its phone's own browser, which can turn sideways.
  const partyLink = (base, code) => base.replace(/^ws/,"http")+"/?room="+code+"&openExternalBrowser=1";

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

  // The server judges a swipe when it arrives, so a ball drawn late cannot be
  // hit. While the ball is coming to this player it is therefore drawn ahead, at
  // the moment on the server when a swipe made now will arrive. The flight is
  // known until someone hits it. This player's own steps and strokes are shown at
  // once as well; the server still decides, and its answer is blended in.
  // Everything else is drawn `delay` late, which hides uneven packets.
  class RemoteGame extends Game {
    static delay = .1;
    static furthest = .4;      // seconds the ball may be drawn ahead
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
      this.history = [];       // received states of the last second
      this.shift = -RemoteGame.delay;
      this.trips = [];         // recent round trips in seconds
      this.trip = this.quickest = .1;
      this.ahead = .12;
      this.pingAt = -1;
      this.trail = [];         // where we showed ourselves, by arrival time
      this.strike = null;      // our stroke, until the server confirms it
      this.guessed = {hit:false, bounces:0};   // events shown before the server's
      this.bounced = {h:null, n:0};
      this.error = {x:0,y:0,z:0};
      this.guessing = false;   // is the ball drawn past what we were told?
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
      this.history.push(state);
      while (this.history[0].T < state.T-1) this.history.shift();
      this.reconcile(state);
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
      if (this.stage === "live" && !this.strike)
        this.P.pending = {g:gesture, t:this.now()+(this.offset ?? 0)+this.quickest-.016};    // the server steps every 33 ms
      return true;
    }
    receivePong({n}) {
      const trip = this.now()-n;
      if (!(trip >= 0 && trip < 5)) return;
      this.trips.push(trip);
      if (this.trips.length > 12) this.trips.shift();
      const sorted = [...this.trips].sort((a,b) => a-b), at = k => sorted[Math.floor((sorted.length-1)*k)];
      this.trip = at(.5);
      this.quickest = sorted[0];
      // A swipe that arrives early waits for the ball, a late one misses it.
      this.ahead = clamp(at(.8)+.03,.03,RemoteGame.furthest);
    }
    // In doubles the server decides whose ball it is; guessing could disagree.
    claimant(side) {
      if (!this.doubles) return this.sides[side][0];
      return this.claim?.side === side ? this.claim : null;
    }
    next() {}
    newGame() {}
    update(dt) {
      this.sendInput();
      if (this.offset === null) return;
      const base = this.now()+this.offset, buffer = this.buffer;
      const want = this.incoming() ? this.ahead : -RemoteGame.delay, before = this.time ?? -Infinity;
      this.shift += clamp(want-this.shift,-.35*dt,.45*dt);
      const newest = this.history.at(-1).T;
      const time = this.time = Math.max(before,Math.min(base+this.shift,newest+.6));
      let surprise = false;
      while (buffer.length && buffer[0].T <= time) {
        const next = buffer.shift();
        surprise ||= this.guessing && next.h !== this.current.h;
        this.apply(this.current = next);
      }
      if (!this.current) return;
      this.t = time;
      this.showActors(Math.min(time,base-.05),dt);
      this.predict(dt,base);
      const shown = {x:this.ball.x,y:this.ball.y,z:this.ball.z};
      if (this.stage === "serveWait" || this.stage === "toss") {
        this.strike = this.placed = this.shown = null;
        this.error = {x:0,y:0,z:0};
        return this.placeServeBall(this.toss?.progress ?? 0);
      }
      const struck = this.strike;
      if (struck && (this.history.at(-1).h !== struck.h || this.stage !== "live" || base > struck.until)) {
        this.strike = null;
        surprise = true;
      }
      this.placeBall(time);
      // Never let the ball jump when the server's version replaces a guess.
      const {ball, error} = this, last = this.shown || shown, old = this.placed;
      const speed = Math.hypot(ball.vx,ball.vy,ball.vz);
      if (old && Math.hypot(ball.x-old.x,ball.y-old.y,ball.z-old.z) > Math.max(speed,old.speed)*(time-before)+.2) surprise = true;
      this.placed = {x:ball.x,y:ball.y,z:ball.z,speed};
      for (const axis of ["x","y","z"]) {
        error[axis] = surprise ? last[axis]-ball[axis] : error[axis]*Math.exp(-dt*6);
        ball[axis] += error[axis];
      }
      ball.y = Math.max(ball.y,PB.ballSize?.r ?? .037);
      this.shown = {x:ball.x,y:ball.y,z:ball.z};
      this.tryStrike(base);
    }
    // Is the ball on its way to this player, as far as the server has told us?
    incoming() {
      const s = this.history.at(-1);
      if (this.strike || !s || s.stage !== "live" || this.view.side(s.r.last) !== "C") return false;
      return !s.c || this.sides[this.view.side(s.c[0])][this.view.index(...s.c)] === this.P;
    }
    // The two received states around a moment.
    around(time) {
      const h = this.history;
      let i = h.length-1;
      while (i > 0 && h[i].T > time) i--;
      const from = h[i], to = h[i+1];
      const k = to && !to.e.some(e => e.type === "serveReady") ? clamp((time-from.T)/(to.T-from.T),0,1) : 0;
      return {from, to:k ? to : from, k};
    }
    showActors(time, dt) {
      const {from, to, k} = this.around(time), f = this.view.f, mix = (a,b) => a+(b-a)*k;
      this.seats.forEach((actor,i) => {
        const p = from.p[i], q = to.p[i], x = f*mix(p[0],q[0]), z = f*mix(p[1],q[1]);
        if (actor === this.P) {
          actor.swing = Math.max(0,actor.swing-dt);
          if (this.leading) return;
          const pull = this.stage === "toss" ? 1 : 1-Math.exp(-dt*10);
          actor.x += (x-actor.x)*pull;
          actor.z += (z-actor.z)*pull;
          return;
        }
        actor.x = x; actor.z = z;
        actor.swing = Math.max(0,p[2]-Math.max(0,time-from.T));
        actor.stroke = p[5] ? {kind:p[5][0],side:p[5][1],height:p[5][2]} : null;
      });
    }
    // Do we move our own player here, before the server's answer?
    get leading() {
      return this.P.human && (this.stage === "live" || this.stage === "serveWait" && this.isManual(this.P));
    }
    predict(dt, base) {
      if (!this.leading) { this.trail = []; return; }
      const me = this.P;
      for (this.acc += Math.min(dt,.1); this.acc >= PB.tick; this.acc -= PB.tick)
        this.isManual(me) ? this.moveManual(me) : this.moveAuto(me);
      this.trail.push({T:base+this.trip,x:me.x,z:me.z});
      if (this.trail.length > 120) this.trail.shift();
    }
    // The server's position answers inputs sent a round trip ago. Compare it with
    // where we were then, not with where we are now.
    reconcile(s) {
      const {trail, view, P:me} = this;
      if (!trail.length || s.T < trail[0].T || !this.leading) return;
      let i = trail.length-1;
      while (i > 0 && trail[i].T > s.T) i--;
      const [x,z] = s.p[this.seats.indexOf(me)], dx = x*view.f-trail[i].x, dz = z*view.f-trail[i].z;
      const part = Math.hypot(dx,dz) > 1.8 ? 1 : .15;
      for (const spot of [me,...trail]) { spot.x += dx*part; spot.z += dz*part; }
    }
    fromServer(b) {
      const f = this.view.f;
      return {x:f*b[0],y:b[1],z:f*b[2],vx:f*b[3],vy:b[4],vz:f*b[5],wx:f*b[6],wy:b[7],wz:f*b[8]};
    }
    placeBall(time) {
      const {ball, rules, strike} = this, newest = this.history.at(-1);
      const fly = seconds => {
        let bounces = 0, spot = null;
        for (let n = Math.round(seconds/PB.tick); n > 0; n--) {
          const e = PB.stepBall(ball);
          if (e?.type === "bounce") { bounces++; spot = e; }
        }
        return {bounces, spot};
      };
      if (strike) {
        this.guessing = true;
        Object.assign(ball,strike.ball);
        fly(time-strike.T);
        rules.lastHitter = "P";
        rules.bounces = 0;
        rules.hits = strike.hits;
        return;
      }
      this.guessing = time > newest.T;
      if (!this.guessing) {
        const {from, to, k} = this.around(time), a = this.fromServer(from.b), b = this.fromServer(to.b);
        Object.assign(ball,a);
        for (const axis of ["x","y","z"]) ball[axis] += (b[axis]-a[axis])*k;
        return;
      }
      Object.assign(ball,this.fromServer(newest.b));
      const {bounces, spot} = fly(time-newest.T);
      if (newest.stage !== "live") return;
      rules.bounces = newest.r.bounces+bounces;
      if (this.bounced.h !== newest.h) this.bounced = {h:newest.h, n:newest.r.bounces};
      if (spot && rules.bounces > this.bounced.n) {
        this.bounced.n = rules.bounces;
        this.guessed.bounces++;
        this.events.push({type:"bounce",t:this.t,x:spot.x,z:spot.z,vn:spot.vn});
      }
    }
    // Show our stroke at the moment the server should find it, without its
    // random spread. A wrong guess ends when the server does not confirm it.
    tryStrike(base) {
      const {P:me, rules, ball} = this, swipe = me.pending;
      if (!swipe) return;
      if (this.t-swipe.t >= this.windowFor(me)) { me.pending = null; return; }
      if (this.stage !== "live" || this.strike || rules.lastHitter !== "C" || rules.bounces > 1 || ball.z <= 0) return;
      if (this.t < swipe.t-.02 || this.mustBounce || !this.inReach(me)) return;
      if (rules.hits === 1 && this.receiver !== me) return;
      const special = me.charge >= 1 ? me.skill : null, volley = rules.bounces === 0;
      const {shot, flight} = this.strikeBall(me,this.pendingShot(me,{spread:0}),special);
      me.pending = null;
      this.error = {x:0,y:0,z:0};
      this.strike = {T:this.t, h:this.history.at(-1).h, ball:{...ball}, hits:rules.hits+1, until:base+this.ahead+.3};
      this.guessed.hit = true;
      this.events.push({type:"hit", t:this.t, who:"P", by:0, volley, special,
        power:shot.power ?? 0, kind:shot.kind, T:shot.T, S:shot.S, landing:flight && flight.landing});
    }
    apply(s) {
      const {rules, view} = this, f = view.f;
      const pair = ([p,c]) => f === 1 ? {P:p,C:c} : {P:c,C:p};
      this.stage = s.stage;
      this.toss = s.toss === null ? null : {progress:s.toss};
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
      });
      for (const event of s.e) {
        const e = this.localEvent(event);
        if (!this.alreadyShown(e,s)) this.events.push(e);
      }
      if (s.e.some(e => e.type === "serveReady")) {
        const [x,z] = s.p[this.seats.indexOf(this.P)];
        Object.assign(this.P,{x:f*x,z:f*z,swing:0,pending:null});
        this.trail = [];
      }
      if (s.stage === "gameOver") this.ended = true;
    }
    // Our own stroke and some bounces were shown ahead of the server.
    alreadyShown(e, s) {
      const {guessed, P:me} = this;
      if (e.type === "bounce" && guessed.bounces) { guessed.bounces--; return true; }
      if (e.type === "serveReady" || e.type === "serve") Object.assign(guessed,{hit:false,bounces:0});
      if (e.type === "bounce" && this.bounced.h === s.h) this.bounced.n++;
      if (e.type !== "hit" && e.type !== "serve") return false;
      guessed.bounces = 0;
      if (e.who !== "P" || e.by) { guessed.hit = false; return false; }
      me.pending = null;
      if (e.type === "hit" && guessed.hit) { guessed.hit = false; return true; }
      const p = s.p[this.seats.indexOf(me)];
      me.swing = .3;
      me.stroke = p[5] ? {kind:p[5][0],side:p[5][1],height:p[5][2]} : null;
      return false;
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
      if (!this.ended && now >= this.pingAt) {
        this.pingAt = now+(this.trips.length < 5 ? .15 : .5);
        this.send({t:"ping", n:now});
      }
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
          } else if (m.t === "pong") game?.receivePong(m);
          else if (m.t === "swap") game?.receiveSwap(m);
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
