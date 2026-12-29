// Ball physics, rules, CPU players and the match state machine.
// Shared by the browser, the match server and the tests: no DOM, no Three.js.
// Side "P" plays from z>0 and side "C" from z<0. Each side has one or two actors.
(function (root) {
  "use strict";
var xt = {
    halfW: 3.048,
    halfL: 6.7056000000000004,
    kitchen: 2.1336,
    netPost: 0.9144,
    netCenter: 0.8635999999999999,
    postX: 3.348,
  },
  nn = { r: 0.037, m: 0.026 },
  pn = 1 / 240;
var P0 = 9.81,
  uu = 1.2,
  I0 = 0.5,
  du = Math.PI * nn.r * nn.r,
  L0 = (0.5 * uu * I0 * du) / nn.m,
  Gl = (0.5 * uu * du * nn.r) / nn.m,
  D0 = 0.15,
  hu = 0.64,
  N0 = 0.4,
  U0 = 0.4;
function Hl(i = {}) {
  return { x: 0, y: 1, z: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, ...i };
}
var F0 = (i) => ({ ...i });
function ro(i) {
  let t = Math.min(1, Math.abs(i) / xt.postX);
  return xt.netCenter + (xt.netPost - xt.netCenter) * t;
}
function Js(i, t = pn) {
  let e = Math.hypot(i.vx, i.vy, i.vz),
    n = L0 * e,
    s = -n * i.vx + Gl * (i.wy * i.vz - i.wz * i.vy),
    r = -P0 - n * i.vy + Gl * (i.wz * i.vx - i.wx * i.vz),
    a = -n * i.vz + Gl * (i.wx * i.vy - i.wy * i.vx);
  ((i.vx += s * t), (i.vy += r * t), (i.vz += a * t));
  let o = i.x,
    c = i.y,
    l = i.z;
  ((i.x += i.vx * t), (i.y += i.vy * t), (i.z += i.vz * t));
  let h = Math.exp(-D0 * t);
  if (
    ((i.wx *= h),
    (i.wy *= h),
    (i.wz *= h),
    (l > 0 && i.z <= 0) || (l < 0 && i.z >= 0))
  ) {
    let p = l / (l - i.z),
      u = o + (i.x - o) * p,
      m = c + (i.y - c) * p;
    if (Math.abs(u) <= xt.postX && m - nn.r < ro(u))
      return (
        (i.x = u),
        (i.y = Math.max(m, nn.r)),
        (i.z = (l > 0 ? 1 : -1) * 0.04),
        (i.vz = 0),
        (i.vx *= 0.2),
        (i.vy = Math.min(i.vy, 0)),
        { type: "net", x: u, y: m, from: l > 0 ? "P" : "C" }
      );
  }
  if (i.y <= nn.r && i.vy < 0) {
    let p = -i.vy,
      u = nn.r,
      m = i.vx + i.wz * u,
      g = i.vz - i.wx * u,
      v = Math.hypot(m, g);
    if (((i.y = u), (i.vy = hu * p), v > 1e-6)) {
      let f = Math.min(N0 * (1 + hu) * p, U0 * v),
        d = -m / v,
        M = -g / v;
      ((i.vx += f * d),
        (i.vz += f * M),
        (i.wx += (1.5 / u) * f * -M),
        (i.wz += (1.5 / u) * f * d));
    }
    if (p > 0.2) return { type: "bounce", x: i.x, z: i.z, vn: p };
    i.vy = 0;
  }
  return null;
}
function fu(i, t = 2.5) {
  let e = F0(i),
    n = [],
    s = 0,
    r = Math.round(t / pn);
  for (let a = 0; a < r; a++) {
    let o = Js(e);
    if (
      (o && o.type === "bounce" && s++,
      a % 4 === 0 &&
        n.push({
          t: a * pn,
          x: e.x,
          y: e.y,
          z: e.z,
          vx: e.vx,
          vy: e.vy,
          vz: e.vz,
          nb: s,
        }),
      o && o.type === "net")
    ) {
      n.netHit = !0;
      break;
    }
  }
  return n;
}
function O0(i, t, e, n, s, r) {
  let a = Math.sin(e),
    o = Math.cos(e),
    c = Hl({
      x: i.x,
      y: i.y,
      z: i.z,
      vx: t * Math.cos(n) * a,
      vy: t * Math.sin(n),
      vz: t * Math.cos(n) * o,
      wx: s * o,
      wy: r,
      wz: -s * a,
    });
  for (let l = 0; l < 960; l++) {
    let h = Js(c);
    if (h) {
      if (h.type === "net") return { landed: !1, net: !0 };
      if (h.type === "bounce")
        return Math.sign(h.z) === Math.sign(i.z)
          ? { landed: !1, own: !0 }
          : { landed: !0, x: h.x, z: h.z };
    }
  }
  return { landed: !1 };
}
function B0(i, t, e, n, s, r) {
  let a = (n * Math.PI) / 180,
    o = Math.sin(e),
    c = Math.cos(e);
  return {
    vx: t * Math.cos(a) * o,
    vy: t * Math.sin(a),
    vz: t * Math.cos(a) * c,
    wx: s * c,
    wy: r,
    wz: -s * o,
  };
}
function ao({
  from: i,
  target: t,
  speed: e,
  T: n = 0,
  S: s = 0,
  degOffset: r = 0,
  maxSpeed: a = 30,
  lob = false,
  speeds,
}) {
  let o = Math.atan2(t.x - i.x, t.z - i.z),
    c = o,
    l = null,
    h = [1, 1.2, 1.45, 1.75, 2.1, 2.5, 0.8, 0.65, 0.5, 16/e, 20/e].map((u) => Math.min(e * u, a));
  // Sample steeper launch angles for lobs, using the same drag and spin model.
  if (lob) h = [11,12,13,14,15,16,17,18,19,20];
  for (let u of speeds ?? h) {
    for (let m = 0; m < 3; m++) {
      let g = null;
      for (let v = lob ? 34 : -6; v <= (lob ? 72 : 42); v += speeds ? 1 : 2) {
        if (u * Math.sin(v * Math.PI / 180) > (lob ? 12 : 7.25)) break;
        let f = O0(i, u, o, (v * Math.PI) / 180, n, s);
        if (!f.landed) continue;
        let d = Math.hypot(f.x - t.x, f.z - t.z),
          M = d + (lob ? .035*Math.abs(v-49) : .012*v);
        (!g || M < g.score) &&
          (g = { score: M, err: d, deg: v, az: o, speed: u, lx: f.x, lz: f.z });
      }
      if (!g) break;
      ((!l || g.score < l.score) && (l = g),
        (o += c - Math.atan2(g.lx - i.x, g.lz - i.z)));
    }
    if (l && l.err < 0.55) break;
  }
  return l
    ? {
        ...B0(i, l.speed, l.az, l.deg + r, n, s),
        err: l.err,
        az: l.az,
        deg: l.deg + r,
        speed: l.speed,
        landing: { x: l.lx, z: l.lz },
      }
    : null;
}
var mn = nn.r,
  $s = (i) => (i === "P" ? "C" : "P"),
  z0 = {
    net: {
      title: "ネット",
      why: "ボールがネットに当たって越えなかった",
      rule: "ネットの上を越えて相手コートに入れます。（本物ではネットに触れて入ったサーブはやり直しになる場合があり、このプロトタイプでは簡略化してフォルトにしています）",
    },
    out: {
      title: "アウト",
      why: "ボールがコートの外に落ちた",
      rule: "ラインの上に触れていればイン。ラインの外に落ちたらアウトです。",
    },
    ownSide: {
      title: "自分のコートに落ちた",
      why: "ボールがネットまで届かず、自分のコートに落ちた",
      rule: "打ったボールは相手コートに入れます。",
    },
    serveOut: {
      title: "サーブがアウト",
      why: "サーブがコートの外に落ちた",
      rule: "サーブは対角線（クロス）のサービスコートに入れます。ラインの上はイン。",
    },
    serveKitchen: {
      title: "サーブがキッチンに入った",
      why: "サーブがキッチン（ノンボレーゾーン）に落ちた",
      rule: "サーブはキッチンとキッチンのラインを越えて、奥のサービスコートに入れます。",
    },
    serveWrongCourt: {
      title: "サーブが対角ではない",
      why: "サーブが対角（クロス）のサービスコートに入らなかった",
      rule: "サーブは自分と対角線の位置にあるサービスコートへ。センターラインの反対側です。",
    },
    doubleBounce: {
      title: "ツーバウンド",
      why: "ボールが自分のコートで2回バウンドした（打ち返せなかった）",
      rule: "ボールは1回までしかバウンドできません。2回目のバウンドの前に打ち返します。",
    },
    twoBounceReturn: {
      title: "2バウンドルール",
      why: "サーブをバウンドさせずに打ち返した（ボレー）",
      rule: "2バウンドルール：サーブ後のリターンは一度バウンドさせてから打ちます。",
    },
    twoBounceServer: {
      title: "2バウンドルール",
      why: "リターンをバウンドさせずに打った（ボレー）",
      rule: "2バウンドルール：サーブ側も、リターンを一度バウンドさせてから打ちます。ここまでの2回はバウンド後にだけ打てます。",
    },
    kitchenVolley: {
      title: "キッチン内でノーバウンド返球",
      why: "キッチン（線を含む）の中に立ったまま、バウンドする前のボールを打った",
      rule: "キッチン内でノーバウンド返球＝フォルト。キッチンの外から打つか、バウンドしてからなら、キッチンに入って打ってよい。",
    },
  },
  oo = class {
    constructor({ firstServer: t = "P", target: e = 11, winBy: n = 2, doubles = false } = {}) {
      this.doubles = doubles;
      ((this.target = e),
        (this.winBy = n),
        (this.firstServer = t),
        this.reset());
    }
    reset() {
      ((this.score = { P: 0, C: 0 }),
        (this.server = this.firstServer),
        (this.gameWinner = null),
        (this.pointNo = 0),
        // Doubles opens at 0-0-2: the first team only gets one server.
        (this.serverNumber = 2),
        (this.serverIndex = 0),
        // Which teammate currently stands in the right-hand court.
        (this.right = { P: 0, C: 0 }),
        this.startPoint());
    }
    startPoint() {
      ((this.phase = "serve"),
        (this.hits = 0),
        (this.lastHitter = null),
        (this.bounces = 0),
        (this.last = null));
    }
    get receiver() {
      return $s(this.server);
    }
    get receiverIndex() {
      if (!this.doubles) return 0;
      const right = this.right[this.receiver];
      return this.serverSide() === "right" ? right : 1 - right;
    }
    serverSide() {
      if (this.doubles)
        return this.right[this.server] === this.serverIndex ? "right" : "left";
      return this.score[this.server] % 2 === 0 ? "right" : "left";
    }
    serverX() {
      return (
        ((this.server === "P" ? 1 : -1) *
          (this.serverSide() === "right" ? 1 : -1) *
          xt.halfW) /
        2
      );
    }
    receiverX() {
      return (-Math.sign(this.serverX()) * xt.halfW) / 2;
    }
    serviceBox() {
      let t = -Math.sign(this.serverX()),
        e = t > 0 ? -mn : -xt.halfW - mn,
        n = t > 0 ? xt.halfW + mn : mn;
      return this.server === "P"
        ? { xmin: e, xmax: n, zmin: -xt.halfL - mn, zmax: -xt.kitchen - mn }
        : { xmin: e, xmax: n, zmin: xt.kitchen + mn, zmax: xt.halfL + mn };
    }
    preServe() {
      let t = this.score[this.server],
        e = this.score[this.receiver];
      return {
        server: this.server,
        serverScore: t,
        receiverScore: e,
        call: t + "-" + e + (this.doubles ? "-" + this.serverNumber : ""),
        serverIndex: this.serverIndex,
        serverNumber: this.serverNumber,
        side: this.serverSide(),
      };
    }
    serve(t) {
      return this.phase !== "serve" || t !== this.server
        ? !1
        : ((this.phase = "rally"),
          (this.hits = 1),
          (this.lastHitter = t),
          (this.bounces = 0),
          !0);
    }
    hit(t, e) {
      if (this.phase !== "rally") return null;
      let n = this.bounces === 0,
        s = null;
      return (
        n &&
          (this.hits === 1
            ? (s = "twoBounceReturn")
            : this.hits === 2
              ? (s = "twoBounceServer")
              : Math.abs(e.z) <= xt.kitchen && (s = "kitchenVolley")),
        s
          ? this.fault(t, s)
          : (this.hits++, (this.lastHitter = t), (this.bounces = 0), null)
      );
    }
    ballBounce(t, e) {
      if (this.phase !== "rally") return null;
      let n = e > 0 ? "P" : "C";
      if (this.bounces >= 1)
        return this.award(
          this.lastHitter,
          "doubleBounce",
          this.receiver_of(this.lastHitter),
        );
      if (n === this.lastHitter) return this.fault(this.lastHitter, "ownSide");
      let s = Math.abs(t) <= xt.halfW + mn && Math.abs(e) <= xt.halfL + mn;
      if (this.hits === 1) {
        let r = this.serviceBox();
        return t >= r.xmin && t <= r.xmax && e >= r.zmin && e <= r.zmax
          ? ((this.bounces = 1), null)
          : s
            ? Math.abs(e) <= xt.kitchen + mn
              ? this.fault(this.server, "serveKitchen")
              : this.fault(this.server, "serveWrongCourt")
            : this.fault(this.server, "serveOut");
      }
      return s
        ? ((this.bounces = 1), null)
        : this.fault(this.lastHitter, "out");
    }
    receiver_of(t) {
      return $s(t);
    }
    ballNet() {
      return this.phase !== "rally" ? null : this.fault(this.lastHitter, "net");
    }
    timeout() {
      return this.phase !== "rally"
        ? null
        : this.award(this.lastHitter, "doubleBounce", $s(this.lastHitter));
    }
    fault(t, e) {
      return this.award($s(t), e, t);
    }
    award(t, e, n) {
      this.phase = "over";
      let s = t === this.server,
        r;
      (s
        ? (this.score[t]++, (r = "point"),
          this.doubles && (this.right[t] = 1 - this.right[t]))
        : this.doubles && this.serverNumber === 1
          ? ((this.serverNumber = 2), (this.serverIndex = 1 - this.serverIndex), (r = "secondServer"))
          : ((this.server = t), (r = "sideout"),
            this.doubles && ((this.serverNumber = 1), (this.serverIndex = this.right[t]))),
        this.pointNo++);
      let a = this.score,
        o = !1;
      for (let c of ["P", "C"])
        a[c] >= this.target &&
          a[c] - a[$s(c)] >= this.winBy &&
          ((o = !0), (this.gameWinner = c));
      return (
        o && (this.phase = "gameOver"),
        (this.last = {
          winner: t,
          faulter: n,
          key: e,
          kind: r,
          ...z0[e],
          score: { ...a },
          nextServer: this.server,
          gameOver: o,
          gameWinner: this.gameWinner,
        }),
        this.last
      );
    }
    nextPoint() {
      this.phase === "over" && this.startPoint();
    }
  };
var Hn = {
  easy: {
    name: "かんたん",
    react: 0.5,
    speed: 3.6,
    sigma: 1.1,
    errP: 0.16,
    volleyP: 0,
    dropP: 0.15,
  },
  normal: {
    name: "ふつう",
    react: 0.3,
    speed: 4.9,
    sigma: 0.65,
    errP: 0.08,
    volleyP: 0.3,
    dropP: 0.35,
  },
  hard: {
    name: "むずかしい",
    react: 0.16,
    speed: 6.2,
    sigma: 0.3,
    errP: 0.03,
    volleyP: 0.65,
    dropP: 0.45,
  },
};
function pu(
  i,
  { side: t, bounced: e, allowVolley: n, avoidKitchen: s, from: r, speed: a },
) {
  let o = t === "P" ? 1 : -1,
    c = e ? 1 : 0;
  if (n && !e)
    for (let l of i) {
      if (l.nb > 0) break;
      if (
        !(l.z * o <= 0.4) &&
        !(s && Math.abs(l.z) < xt.kitchen + 0.5) &&
        l.y >= 0.55 &&
        l.y <= 1.35 &&
        l.vy <= 0.5
      )
        return { ...l, type: "volley" };
    }
  if (r && a) {
    for (let l of i)
      if (
        !(l.nb + c < 1 || l.z * o <= 0.2) &&
        !(l.y < 0.4 || l.y > 1.25) &&
        Math.hypot(l.x - r.x, l.z - r.z) - 0.7 <= a * l.t + 0.3
      )
        return { ...l, type: "bounce" };
  }
  for (let l of i)
    if (!(l.nb + c < 1) && !(l.z * o <= 0.2) && l.vy <= 0.05 && l.y <= 1.2)
      return { ...l, type: "bounce" };
  return null;
}
function Ti(i) {
  let t = Math.max(i(), 1e-9),
    e = i();
  return Math.sqrt(-2 * Math.log(t)) * Math.cos(2 * Math.PI * e);
}
function mu({ level: i, rng: t, from: e, opp: n, control = 1 }) {
  if (n.z < 3.1 && t() < ({easy:.08,normal:.32,hard:.58})[i]) {
    return {target:{x:n.x>0?-1.5:1.5,z:5.8},speed:13,T:0,S:0,kind:"lob"};
  }
  let s = Hn[i],
    r;
  Math.abs(e.z) < 3.4 ? (r = "dink") : (r = t() < s.dropP ? "drop" : "drive");
  let a,
    o,
    c,
    l = 0;
  r === "dink"
    ? ((a = 0.6 + t() * 1.3), (o = 4.8), (c = -15))
    : r === "drop"
      ? ((a = 0.8 + t() * 1.3), (o = 6.5), (c = -10))
      : ((a = 4 + t() * 2.1), (o = 10 + t() * 4), (c = 25 + t() * 15));
  let h;
  (i === "hard"
    ? ((h =
        Math.abs(n.x) < 0.4
          ? (t() < 0.5 ? -1 : 1) * (1.6 + t() * 0.8)
          : -Math.sign(n.x) * (1.3 + t() * 1.2)),
      (l = (t() - 0.5) * 40))
    : i === "normal"
      ? (h = (t() - 0.5) * 4.4)
      : (h = (t() - 0.5) * 2.4),
    (h += Ti(t) * s.sigma / control),
    (a += Ti(t) * s.sigma * 0.8 / control));
  let p = !1;
  return (
    t() < s.errP / Math.sqrt(control) &&
      (t() < 0.5
        ? (h = (t() < 0.5 ? -1 : 1) * (xt.halfW + 0.5 + t() * 0.8))
        : (p = !0)),
    { target: { x: h, z: a }, speed: o, T: c, S: l, forceNet: p, kind: r }
  );
}
function gu({ level: i, rng: t, box: e }) {
  let n = Hn[i],
    s = (e.xmin + e.xmax) / 2,
    r = (e.zmin + e.zmax) / 2,
    a = s + Ti(t) * n.sigma * 0.7,
    o = r + Ti(t) * n.sigma * 0.7,
    c = !1;
  return (
    t() < n.errP * 0.8 &&
      (t() < 0.5 ? (o = e.zmax > 0 ? e.zmax + 1.2 : e.zmin - 1.2) : (c = !0)),
    { target: { x: a, z: o }, speed: 12 + t() * 3, T: 0, S: 0, forceNet: c }
  );
}
function k0(i) {
  return function () {
    ((i |= 0), (i = (i + 1831565813) | 0));
    let t = Math.imul(i ^ (i >>> 15), 1 | i);
    return (
      (t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t),
      ((t ^ (t >>> 14)) >>> 0) / 4294967296
    );
  };
}
var Vn = (i, t, e) => Math.max(t, Math.min(e, i)),
  xu = 1.15,
  Vl = Math.PI / 180;
function _u(i, { isServe: t, from: e, reach: n = 0, running = 0, height = 0, spread = 1, power = 1, spin = 1, rng: s }) {
  let r = i.H || 800,
    a = Math.hypot(i.dx, i.dy),
    o = Vn(a / (0.5 * r), 0, 1),
    c = a / Math.max(i.dur, 0.05),
    l = Vn((c - 300) / 2700, 0, 1),
    h = Vn(0.4 * o + 0.6 * l, 0, 1),
    p = Vn(Math.atan2(i.dx, -i.dy), -50 * Vl, 50 * Vl),
    u = Vn(e.x * 0.35 + (p / (40 * Vl)) * 2.9, -3.6, 3.6),
    m = -(t ? 2.8 + 3.6 * h : 1 + 5.4 * h),
    g = t ? 10 + 8 * h : 5 + 15 * h,
    v = t ? 0 : (h - 0.45) * 90,
    f = t ? 0 : -Vn(i.curv * 3, -1, 1) * 55 * spin,
    d = t
      ? 0.1
      : 0.1 +
        0.45 * Math.pow(Vn(n / xu, 0, 1), 2) +
        (h > 0.85 ? (0.3 * (h - 0.85)) / 0.15 : 0);
  let kind;
  if (!t) {
    d += running * .24;
    if (o < .44) {
      kind = "drop"; m = -1.45; g = 7; v = -14;
    } else if (i.dur >= .48 && o >= .62) {
      kind = "lob"; m = -5.75; g = 13; v = 0;
    } else if (height >= 1.22 && h >= .72) {
      kind = "smash"; g = 23; v = 42; m = -4.8;
    } else {
      kind = "drive";
    }
  }
  return (
    (d *= spread),
    (g *= power),
    (u += Ti(s) * d),
    (m += Ti(s) * d),
    {
      target: { x: u, z: m },
      speed: g,
      T: v,
      S: f,
      power: h,
      sigma: d,
      kind,
      forceNet: !1,
    }
  );
}
const serveDuration = .35;
const serveHold = {x:-.43,y:1.32,z:-.46};
const serveContact = {x:.64,y:1.06,z:-.3};
const neutral = {speed:1,power:1,control:1,reach:1};
const forward = side => side === "P" ? 1 : -1;
const pacificDrive = (root.PB && root.PB.skills || require("./roster.js").skills).pacificDrive;

// CPU shot selection for doubles. `me` and `opponents` are seen from the
// hitter's side (me.z>0, opponents z<0), and so is the returned target.
const doublesAI = {
  easy: {volley:.55, lob:.05, attack:.35, noise:2.2},
  normal: {volley:.82, lob:.08, attack:.6, noise:1.3},
  hard: {volley:.95, lob:.1, attack:.85, noise:.6},
};
function doublesShot({level, rng, me, opponents, height, hits, stats}) {
  const base = Hn[level], ai = doublesAI[level];
  const near = me.z < 3.7, atNet = opponents.every(o => o.z > -3.3);
  let kind, speed, T, depth;
  if (near && height > 1.05 && rng() < ai.attack) {
    kind = "smash"; speed = 14 + rng()*5; T = 35; depth = 3.6 + rng()*1.6;
  } else if (hits > 2 && atNet && rng() < ai.lob) {
    kind = "lob"; speed = 13; T = 0; depth = 5.6;
  } else if (near) {
    if (rng() < .8) { kind = "dink"; speed = 4.8; T = -15; depth = .75 + rng()*.95; }
    else { kind = "drive"; speed = 10 + rng()*2; T = 40; depth = 4 + rng()*1.2; }
  } else if (hits === 2 ? rng() < .6 : hits > 2 && rng() < base.dropP) {
    kind = "drop"; speed = 6.5; T = -10; depth = .9 + rng()*1.1;
  } else {
    kind = "drive"; speed = 10.5 + rng()*4; T = 25 + rng()*15; depth = (hits === 1 ? 4.8 : 4.2) + rng()*1.3;
  }
  // Prefer the widest gap between the two opponents, less reliably at lower levels.
  let x = 0, best = -Infinity;
  for (const option of [-2.3,-1.2,0,1.2,2.3]) {
    const gap = Math.min(...opponents.map(o => Math.abs(o.x-option)));
    const score = gap + (rng()-.5)*2*ai.noise - Math.abs(option-me.x)*.08;
    if (score > best) { best = score; x = option; }
  }
  const spread = base.sigma*.55/stats.control;
  x += Ti(rng)*spread;
  depth += Ti(rng)*spread*.6;
  let forceNet = false;
  if (rng() < base.errP/Math.sqrt(stats.control)) {
    if (rng() < .5) x = (rng() < .5 ? -1 : 1)*(xt.halfW+.4+rng()*.6);
    else forceNet = true;
  }
  return {target:{x, z:-depth}, speed:speed*stats.power, T, S:0, kind, forceNet};
}

class Game {
  landscape = false;
  widePortrait = false;
  constructor({
    level = "normal", seed = 1, volleyOn = false, volleyMode = null, autoPlayer = false,
    firstServer = "P", skill = pacificDrive, doubles = false,
    // Optional [{stats, skill, human, look}] per side. Only P[0] is human by default.
    players = {},
    // Seconds a human server may hold the ball before it is served for them.
    serveClock = Infinity,
  } = {}) {
    this.level = level;
    this.rng = k0(seed);
    this.volleyMode = volleyMode ?? (volleyOn ? 1 : 0);
    this.autoPlayer = autoPlayer;
    this.doubles = doubles;
    this.serveClock = serveClock;
    this.rules = new oo({firstServer, target:5, winBy:1, doubles});
    this.events = [];
    this.t = 0;
    this.acc = 0;
    this.sides = {P:[], C:[]};
    for (const side of ["P","C"]) for (let index = 0; index < (doubles ? 2 : 1); index++) {
      const given = players[side]?.[index] || {};
      const local = side === "P" && index === 0;
      this.sides[side].push({
        side, index, x:0, z:6.2*forward(side), swing:0, stroke:null,
        stick:{x:0,z:0}, pending:null, charge:0, lane:1,
        human:given.human ?? local,
        // Set for players on other devices. The local player's own mode comes
        // from the screen shape and difficulty instead.
        manualInput:null,
        stats:given.stats || neutral, skill:given.skill || (local ? skill : pacificDrive),
        look:given.look || null,
      });
    }
    this.actors = [...this.sides.P, ...this.sides.C];
    [this.P] = this.sides.P;
    [this.C] = this.sides.C;
    this.ball = Hl();
    this.setupPoint();
  }
  // Shorthand for the local player, used by the HUD.
  get skill() { return this.P.skill; }
  get charge() { return this.P.charge; }
  set charge(value) { this.P.charge = value; }
  get pending() { return this.P.pending; }
  set pending(value) { this.P.pending = value; }
  get stick() { return this.P.stick; }
  get manual() {
    return (this.landscape || this.widePortrait) && !this.autoPlayer && this.level !== "easy";
  }
  get timingWindow() { return this.windowFor(this.P); }
  isManual(actor) {
    return actor.human && (actor.manualInput ?? (actor === this.P && this.manual));
  }
  windowFor(actor) {
    return this.isManual(actor) ? (this.level === "hard" ? .24 : .55) : 1.6;
  }
  get server() { return this.sides[this.rules.server][this.rules.serverIndex]; }
  get receiver() { return this.sides[this.rules.receiver][this.rules.receiverIndex]; }
  setStick(x,z,actor = this.P) {
    const scale = Math.max(1, Math.hypot(x,z));
    actor.stick = {x:x/scale,z:z/scale};
  }
  // Sticks and swipes are relative to the player's own view of the court.
  moveManual(actor = this.P) {
    const f = forward(actor.side), input = actor.stick;
    const serving = this.stage === "serveWait" && this.server === actor;
    const speed = serving ? 2.6 : 5.8*actor.stats.speed;
    let x = actor.x*f + input.x*speed*pn, z = actor.z*f + input.z*speed*pn;
    if (serving) {
      const side = Math.sign(this.rules.serverX()*f);
      actor.x = f*side*Vn(x*side,.25,xt.halfW-.25);
      actor.z = f*Vn(z,6.9,7.5);
      return;
    }
    actor.x = f*x; actor.z = f*z;
    // Small final step toward a reachable return, never take over the rally.
    if (this.level === "normal" && !input.x && !input.z && actor.pending
        && this.rules.lastHitter !== actor.side
        && Math.hypot(this.ball.x-actor.x,this.ball.z-actor.z)<1.65 && this.ball.y<2) {
      const safeZ = z>xt.kitchen ? xt.kitchen+.04 : .45;
      this.approach(actor,this.ball.x,f*Math.max(safeZ,this.ball.z*f+.35),2.6);
    }
    actor.x = Vn(actor.x,-4.05,4.05);
    actor.z = f*Vn(actor.z*f,.45,7.5);
  }
  setLevel(level) { this.level = level; }
  drain() {
    const events = this.events;
    this.events = [];
    return events;
  }
  emit(event) { this.events.push({t:this.t, ...event}); }
  newGame() {
    for (const actor of this.actors) actor.charge = 0;
    this.rules.reset();
    this.setupPoint();
    this.emit({type:"newGame"});
  }
  setupPoint() {
    const rules = this.rules;
    rules.startPoint();
    this.toss = null;
    this.stage = "serveWait";
    this.lastHitTime = this.t;
    this.cpuVolley = false;
    this.claim = null;
    this.pressure = 1;
    for (const actor of this.actors)
      Object.assign(actor, {swing:0, stroke:null, pending:null, planT:-1, plan:null});
    const server = this.server, receiver = this.receiver;
    Object.assign(server, {x:rules.serverX(), z:6.9*forward(server.side)});
    Object.assign(receiver, {x:rules.receiverX(), z:6.2*forward(receiver.side)});
    if (this.doubles) {
      // The server's partner waits back for the two-bounce rule. The
      // receiver's partner already holds the kitchen line.
      Object.assign(this.partner(server), {x:-server.x, z:6*forward(server.side)});
      Object.assign(this.partner(receiver), {x:-receiver.x, z:2.7*forward(receiver.side)});
      this.setLanes();
    }
    this.cpuServeAt = this.t + 1.8;
    this.autoServeAt = this.t + 1.2;
    this.serveBy = this.t + this.serveClock;
    this.placeServeBall(0);
    this.emit({type:"serveReady", ...rules.preServe(), box:rules.serviceBox()});
  }
  partner(actor) { return this.sides[actor.side][1-actor.index]; }
  setLanes() {
    for (const [a,b] of Object.values(this.sides)) {
      a.lane = a.x >= b.x ? 1 : -1;
      b.lane = -a.lane;
    }
  }
  placeServeBall(fraction) {
    const server = this.server, f = forward(server.side);
    Object.assign(this.ball, {
      x:server.x + f*(serveHold.x + (serveContact.x-serveHold.x)*fraction),
      y:serveHold.y + (serveContact.y-serveHold.y)*fraction
         + .5*P0*serveDuration**2*fraction*(1-fraction),
      z:server.z + f*(serveHold.z + (serveContact.z-serveHold.z)*fraction),
      vx:0, vy:0, vz:0, wx:0, wy:0, wz:0,
    });
  }
  next() {
    if (this.stage === "pointOver") { this.rules.nextPoint(); this.setupPoint(); }
    else if (this.stage === "gameOver") this.newGame();
  }
  // Read a swipe from the player's own view, then turn it onto the court.
  swipeShot(gesture, actor, options) {
    const f = forward(actor.side), {stats} = actor;
    return this.face(_u(gesture, {...options, from:{x:actor.x*f,z:actor.z*f},
      spread:options.spread ?? (options.isServe ? 1 : this.pressure)/stats.control, power:options.isServe ? 1 : stats.power, spin:stats.spin, rng:this.rng}), f);
  }
  face(shot, f) {
    return f === 1 ? shot : {...shot, target:{x:-shot.target.x, z:-shot.target.z}};
  }
  playerSwipe(gesture, actor = this.P) {
    if (-gesture.dy < 10) return false;
    if (this.stage === "serveWait" && this.server === actor) {
      this.beginServe(actor.side, this.swipeShot(gesture, actor, {isServe:true}));
      return true;
    }
    if (this.stage !== "live") return false;
    actor.pending = {g:gesture, t:this.t};
    return true;
  }
  launch(side, shot) {
    const n = this.ball;
    const from = {x:n.x, y:Math.max(n.y,.3), z:n.z};
    const degOffset = shot.forceNet ? -9 : 0;
    let r = ao({from, target:shot.target, speed:shot.speed, T:shot.T, S:shot.S,
      lob:shot.kind === "lob", speeds:shot.speeds, degOffset});
    r ||= ao({from, target:shot.target, speed:shot.speed, degOffset});
    for (let i = 1; !r && i <= 3; i++) {
      const longer = (from.z > 0 ? -1 : 1)*.8*i;
      r = ao({from, target:{x:shot.target.x,z:shot.target.z+longer}, speed:shot.speed, degOffset});
    }
    n.y = from.y;
    if (r) {
      Object.assign(n, {vx:r.vx, vy:r.vy, vz:r.vz, wx:r.wx, wy:r.wy, wz:r.wz});
      return r;
    }
    Object.assign(n, {vx:0, vy:3, vz:-forward(side), wx:0, wy:0, wz:0});
    return null;
  }
  beginServe(who, shot) {
    this.stage = "toss";
    this.toss = {who, shot, progress:0};
  }
  doServe(side, shot) {
    if (!this.rules.serve(side)) return;
    this.stage = "live";
    this.lastHitTime = this.t;
    const flight = this.launch(side, shot), server = this.server;
    server.swing = .3;
    this.emit({type:"serve", who:side, by:server.index,
      power:shot.power ?? Vn((shot.speed-7)/5,0,1),
      target:shot.target, landing:flight && flight.landing});
    this.cpuVolley = false;
    this.claim = null;
  }
  // Racket meets ball: turn the intended shot into the one that flies.
  strikeBall(actor, shot, special) {
    const f = forward(actor.side);
    if (special) {
      shot = this.face(special.apply(this.face(shot,f)),f);
      actor.charge = 0;
    }
    if (shot.kind === "drop" && !special && Math.abs(actor.z) < 3.4)
      shot = {...shot, kind:"dink", speed:4.8, T:-15};
    // Keep contact fixed through follow-through, even as the ball flies away.
    actor.stroke = {kind:shot.kind, side:Vn((this.ball.x-actor.x)*f,-.62,.72), height:this.ball.y};
    const flight = this.launch(actor.side, shot);
    actor.swing = .3;
    return {shot, flight};
  }
  // `who` may be a side for singles callers, or the actor who made contact.
  doHit(who, shot) {
    const actor = typeof who === "string" ? this.sides[who][0] : who;
    const side = actor.side, rules = this.rules;
    const volley = rules.bounces === 0;
    const fault = rules.hit(side, {z:actor.z});
    const special = actor.human && !fault && actor.charge >= 1 ? actor.skill : null;
    let flight;
    ({shot, flight} = this.strikeBall(actor, shot, special));
    this.pressure = special?.pressure ?? 1;
    this.lastHitTime = this.t;
    this.claim = null;
    for (const a of this.actors) a.pending = null;
    this.emit({type:"hit", who:side, by:actor.index, volley, special,
      power:shot.power ?? Vn((shot.speed-5)/10,0,1),
      kind:shot.kind, T:shot.T, S:shot.S, landing:flight && flight.landing});
    if (this.doubles) {
      this.cpuVolley = this.rng() < doublesAI[this.level].volley;
      for (const a of this.actors) a.planT = -1;
      this.setLanes();
    } else if (side === "P") this.cpuVolley = this.rng() < Hn[this.level].volleyP;
    if (fault) this.endPoint(fault);
  }
  endPoint(result) {
    this.stage = result.gameOver ? "gameOver" : "pointOver";
    for (const actor of this.actors) actor.pending = null;
    this.emit({type:"point", ...result});
  }
  update(dt) {
    for (this.acc += Math.min(dt,.1); this.acc >= pn;) {
      this.acc -= pn;
      this.step();
    }
  }
  step() {
    this.t += pn;
    if (this.toss) {
      const toss = this.toss;
      toss.progress = Math.min(1,toss.progress + pn/serveDuration);
      this.placeServeBall(toss.progress);
      if (toss.progress >= 1-1e-9) {
        this.toss = null;
        this.doServe(toss.who,toss.shot);
      }
      return;
    }
    const rules = this.rules;
    for (const actor of this.actors) actor.swing = Math.max(0,actor.swing-pn);
    if (this.stage === "serveWait") {
      for (const actor of this.actors) if (this.isManual(actor)) this.moveManual(actor);
      this.placeServeBall(0);
      const server = this.server;
      if (server === this.P && server.human && this.autoPlayer) {
        if (this.t < this.autoServeAt) return;
        const box = rules.serviceBox();
        const aim = (((box.xmin+box.xmax)/2 - server.x*.35)/2.9)*36;
        this.playerSwipe({dx:aim*3, dy:-300, dur:.5, curv:0, H:800});
      } else if (this.t >= (server.human ? this.serveBy : this.cpuServeAt)) {
        this.beginServe(server.side, gu({level:this.level, rng:this.rng, box:rules.serviceBox()}));
      }
      return;
    }
    this.movePlayers();
    if (this.stage !== "live") { Js(this.ball); return; }
    const contact = Js(this.ball);
    let result = null;
    if (contact?.type === "bounce") {
      this.emit({type:"bounce", x:contact.x, z:contact.z, vn:contact.vn});
      result = rules.ballBounce(contact.x, contact.z);
    } else if (contact?.type === "net") {
      this.emit({type:"net"});
      result = rules.ballNet();
    }
    if (result) this.endPoint(result);
    if (this.stage === "live") {
      this.tryHits();
      if (this.t - this.lastHitTime > 9) {
        const timeout = rules.timeout();
        if (timeout) this.endPoint(timeout);
      }
    }
  }
  inReach(actor) {
    const ball = this.ball;
    return Math.hypot(ball.x-actor.x,ball.z-actor.z) < xu*actor.stats.reach && ball.y > .05 && ball.y < 1.9;
  }
  tryHits() {
    const rules = this.rules;
    for (const actor of this.actors) {
      if (rules.lastHitter === actor.side || this.ball.z*forward(actor.side) <= 0) continue;
      // Only the diagonal receiver may return a serve.
      if (rules.hits === 1 && actor !== this.receiver) continue;
      const hit = this.inReach(actor) && (actor.human ? this.tryHuman(actor) : this.tryCpu(actor));
      if (hit) return;
    }
    for (const actor of this.actors)
      if (actor.pending && this.t - actor.pending.t >= this.windowFor(actor)) actor.pending = null;
  }
  tryHuman(actor) {
    const rules = this.rules, ball = this.ball;
    if (!actor.pending && this.autoPlayer && this.claimant(actor.side) === actor &&
        (rules.bounces >= 1 || (this.volleyMode > 0 && rules.hits >= 3 &&
          (this.volleyMode === 2 || Math.abs(actor.z) > xt.kitchen+.05))) &&
        ((ball.y >= .4 && ball.y < 1.3) || (ball.vy <= .1 && ball.y > .1)))
      actor.pending = {g:{dx:(this.rng()-.5)*(this.rng()<.25?700:140), dy:-(250+this.rng()*250),
        dur:.3+this.rng()*.4, curv:(this.rng()-.5)*.2, H:800}, t:this.t};
    if (!actor.pending || this.mustBounce || this.t - actor.pending.t >= this.windowFor(actor)) return false;
    this.doHit(actor, this.pendingShot(actor));
    return true;
  }
  // The person's swipe is kept until the ball has bounced.
  get mustBounce() {
    return this.rules.bounces === 0 &&
      (this.volleyMode === 0 || (this.volleyMode === 1 && this.rules.hits < 3));
  }
  pendingShot(actor, options) {
    const ball = this.ball;
    return this.swipeShot(actor.pending.g, actor, {
      isServe:false, reach:Math.hypot(ball.x-actor.x,ball.z-actor.z)/actor.stats.reach, height:ball.y,
      running:this.isManual(actor) ? Math.hypot(actor.stick.x,actor.stick.z) : 0, ...options,
    });
  }
  tryCpu(actor) {
    const rules = this.rules, ball = this.ball, f = forward(actor.side);
    if (this.t - this.lastHitTime <= Hn[this.level].react*.5 || this.claimant(actor.side) !== actor) return false;
    const bounced = rules.bounces >= 1;
    const playable = bounced
      ? (ball.y >= .4 && ball.y < 1.3) || (ball.vy <= .1 && ball.y > .1)
      : this.cpuVolley && rules.hits >= 3 && Math.abs(actor.z) > xt.kitchen+.3
        && ball.y > .5 && ball.y < (this.doubles ? 1.8 : 1.5) && ball.vy <= .5;
    if (!playable) return false;
    const seen = p => ({x:p.x*f,z:p.z*f});
    const other = actor.side === "P" ? "C" : "P";
    let shot;
    if (this.doubles) {
      shot = this.face(doublesShot({level:this.level, rng:this.rng, me:seen(actor),
        opponents:this.sides[other].map(seen), height:ball.y, hits:rules.hits,
        stats:{...actor.stats, control:actor.stats.control/this.pressure}}),f);
    } else {
      // The original singles CPU aims toward +z.
      shot = mu({level:this.level, rng:this.rng, control:actor.stats.control/this.pressure,
        from:{x:-actor.x*f,z:-actor.z*f}, opp:{x:-this.sides[other][0].x*f,z:-this.sides[other][0].z*f}});
      shot = {...this.face(shot,-f), speed:shot.speed*actor.stats.power};
    }
    this.doHit(actor, shot);
    return true;
  }
  // Who should take the incoming ball. Decided once per shot, so teammates
  // neither collide nor both leave it.
  claimant(side) {
    if (!this.doubles) return this.sides[side][0];
    if (this.rules.hits === 1) return this.receiver;
    if (this.claim?.side === side) return this.claim;
    const human = this.sides[side].find(a => a.human), mate = this.sides[side].find(a => !a.human);
    if (human && mate) return this.claim = this.leaveToMate(human,mate) ? mate : human;
    let best = null, cost = Infinity;
    for (const actor of this.sides[side]) {
      const spot = this.plan(actor);
      const at = spot || this.ball;
      // A small preference for one's own half settles balls down the middle.
      const distance = Math.hypot(at.x-actor.x,at.z-actor.z)
        - (Math.sign(at.x) === actor.lane ? .5 : 0);
      if (distance < cost) { cost = distance; best = actor; }
    }
    return this.claim = best;
  }
  // A CPU teammate is there to help: the person gets everything down the middle.
  // The CPU takes balls clearly nearer its own side, or out of the person's reach.
  leaveToMate(human, mate) {
    const at = this.plan(human) || this.ball;
    if (Math.abs(at.x-human.x) > Math.abs(at.x-mate.x)+1) return true;
    const late = (actor, spot, reaction) => Math.hypot(spot.x-actor.x,spot.z-actor.z)
      - xu*actor.stats.reach > this.speedOf(actor)*Math.max(0,spot.t-reaction);
    const cover = this.plan(mate);
    return Boolean(at.t !== undefined && late(human,at,.25) && cover && !late(mate,cover,Hn[this.level].react));
  }
  speedOf(actor) {
    return (actor.human ? 5.8 : Hn[this.level].speed)*actor.stats.speed;
  }
  movePlayers() {
    const live = this.stage === "live";
    for (const actor of this.actors) {
      const {x:startX,z:startZ} = actor;
      if (!this.isManual(actor)) this.moveAuto(actor);
      else if (live) this.moveManual(actor);
      if (live && actor.human && actor.charge < 1) {
        const distance = Math.hypot(actor.x-startX,actor.z-startZ);
        actor.charge = Math.min(1,actor.charge + distance/actor.skill.distance);
      }
    }
  }
  // Hold position between points, chase when it is our ball, else recover.
  moveAuto(actor) {
    const rules = this.rules, live = this.stage === "live", f = forward(actor.side);
    const incoming = live && rules.lastHitter !== actor.side;
    let x = actor.x, z = actor.z*f;
    const mine = incoming && this.claimant(actor.side) === actor;
    const reacting = !actor.human && this.t - this.lastHitTime <= Hn[this.level].react;
    const spot = mine && !reacting ? this.plan(actor) : null;
    if (spot) {
      x = spot.x; z = Math.min(spot.z*f+.5,7.4);
    } else if (live && this.doubles) {
      const waitBack = actor.side === rules.server && rules.hits < 3;
      x = actor.lane*1.45 + Vn(this.ball.x*.22,-.75,.75);
      z = waitBack ? 5.7 : this.level === "easy" ? 3.3 : 2.75;
    } else if (live && actor.human) {
      x = Vn(this.ball.x*.25,-1.5,1.5);
      z = this.volleyMode > 0 ? 3.6 : 5.6;
    } else if (live) {
      x = mine && !reacting ? actor.x : incoming ? 0 : Vn(this.ball.x*.25,-1.5,1.5);
      z = 5.2;
    }
    this.approach(actor,x,z*f,this.speedOf(actor));
  }
  plan(actor) {
    if (actor.plan && this.t - actor.planT < .08) return actor.plan;
    const rules = this.rules;
    actor.planT = this.t;
    return actor.plan = pu(fu(this.ball,2.6), {
      side:actor.side, bounced:rules.bounces >= 1,
      allowVolley:rules.hits >= 3 && (actor.human ? this.volleyMode > 0 : this.cpuVolley),
      avoidKitchen:!actor.human || this.volleyMode === 1,
      from:actor, speed:this.speedOf(actor),
    });
  }
  approach(actor, x, z, speed) {
    const dx = x-actor.x, dz = z-actor.z, distance = Math.hypot(dx,dz);
    if (distance < 1e-4) return;
    const step = Math.min(distance,speed*pn);
    actor.x += dx/distance*step;
    actor.z += dz/distance*step;
  }
}

  const api = {
    Game, Rules:oo, court:xt, ballSize:nn, tick:pn, levels:Hn,
    stepBall:Js, copyBall:F0, netHeight:ro, clamp:Vn, serveHold, serveContact, seededRandom:k0,
  };
  root.PB = Object.assign(root.PB || {}, api);
  if (typeof module === "object" && module.exports) module.exports = api;
})(globalThis);
