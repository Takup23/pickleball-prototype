// The screen before a match: character, avatar, mode, matchmaking and line-up.
// It only handles choices and markup; index.html owns the 3D scene and matches.
(function (root) {
  "use strict";
  const PB = root.PB, t = PB.t, key = "pb_player";
  const $ = id => document.getElementById(id);
  const css = hex => "#"+hex.toString(16).padStart(6,"0");
  const make = (tag, className, text) => {
    const e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const statNames = {speed:"スピード",power:"パワー",control:"コントロール",reach:"リーチ"};

  function load() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(key)) || {}; } catch { /* first visit or blocked */ }
    const avatars = {};
    for (const c of PB.characters)
      avatars[c.id] = PB.cleanLook({char:c.id,avatar:saved.avatars?.[c.id]}).avatar;
    return {char:PB.character(saved.char).id, avatars, mode:saved.mode === "doubles" ? "doubles" : "singles"};
  }

  function createLobby({onLook, onStart, onRules, onPhoto}) {
    const prefs = load(), lobby = $("lobby");
    const save = () => { try { localStorage.setItem(key,JSON.stringify(prefs)); } catch { /* choices last for this visit */ } };
    const look = () => ({char:prefs.char, avatar:{...prefs.avatars[prefs.char]}});

    const cards = PB.characters.map(c => {
      const b = make("button","char-card");
      b.dataset.char = c.id;
      const photo = make("canvas"); photo.width = photo.height = 128;
      b.append(photo,make("b","",t(c.name)),make("small","",t(c.style)));
      b.onclick = () => { prefs.char = c.id; changed(); };
      $("char-grid").append(b);
      return b;
    });
    const rows = Object.entries(PB.options).map(([name,{label,values,names}]) => {
      const row = make("div","avatar-row"), choices = make("div","choices");
      choices.setAttribute("role","group");
      choices.setAttribute("aria-label",t(label));
      const buttons = values.map((value,i) => {
        const b = make("button",names ? "chip" : "swatch",names && t(names[i]));
        if (!names) { b.style.setProperty("--c",css(value)); b.setAttribute("aria-label",t(label)+" "+(i+1)); }
        b.onclick = () => { prefs.avatars[prefs.char][name] = value; changed(); };
        choices.append(b);
        return [value,b];
      });
      row.append(make("span","",t(label)),choices);
      $("avatar-rows").append(row);
      return {name,buttons};
    });

    function draw() {
      const c = PB.character(prefs.char), avatar = prefs.avatars[prefs.char], skill = PB.skills[c.skill];
      for (const b of cards) b.setAttribute("aria-pressed",String(b.dataset.char === c.id));
      for (const {name,buttons} of rows) for (const [value,b] of buttons)
        b.setAttribute("aria-pressed",String(avatar[name] === value));
      $("char-name").textContent = t(c.name);
      $("char-style").textContent = t(c.style);
      $("char-about").textContent = t(c.about);
      $("char-skill").textContent = "⚡ "+t(skill.name);
      $("char-skill-hint").textContent = t(skill.hint);
      $("char-stats").replaceChildren(...Object.entries(statNames).map(([stat,label]) => {
        const line = make("div"), bar = make("i"), fill = make("span");
        // .84 to 1.26 spans the whole roster.
        fill.style.width = Math.round((c.stats[stat]-.7)/.56*100)+"%";
        bar.append(fill);
        line.append(make("span","",t(label)),bar);
        return line;
      }));
      for (const b of $("mode").children) b.setAttribute("aria-pressed",String(b.dataset.mode === prefs.mode));
    }
    const photo = id => cards.find(b => b.dataset.char === id).querySelector("canvas");
    function changed() { save(); draw(); onLook(look()); onPhoto(look(),photo(prefs.char)); }

    for (const b of $("mode").children) b.onclick = () => { prefs.mode = b.dataset.mode; save(); draw(); };
    for (const b of $("lobby-tabs").children) b.onclick = () => {
      for (const other of $("lobby-tabs").children) other.setAttribute("aria-selected",String(other === b));
      $("tab-char").hidden = b.dataset.tab !== "char";
      $("tab-avatar").hidden = b.dataset.tab !== "avatar";
      $("lobby-scroll").scrollTop = 0;
    };
    $("avatar-reset").onclick = () => {
      prefs.avatars[prefs.char] = {...PB.character(prefs.char).avatar};
      changed();
    };
    $("avatar-random").onclick = () => {
      for (const [name,{values}] of Object.entries(PB.options))
        prefs.avatars[prefs.char][name] = values[Math.floor(Math.random()*values.length)];
      changed();
    };
    $("play-random").onclick = () => onStart("random");
    $("play-cpu").onclick = () => onStart("cpu");
    $("play-friend").onclick = () => onStart("friend");
    $("lobby-rules").onclick = onRules;

    function person(look, tag) {
      const c = PB.character(look.char), card = make("div","person");
      const photo = make("canvas"); photo.width = photo.height = 128;
      onPhoto(look,photo,true);
      card.append(photo,make("b","",t(c.name)),make("small","",tag));
      return card;
    }

    let clock = 0;
    const api = {
      prefs, look,
      get open() { return !lobby.hidden; },
      show() { lobby.hidden = false; document.body.classList.add("in-lobby"); draw(); onLook(look()); },
      hide() { lobby.hidden = true; document.body.classList.remove("in-lobby"); },
      // `search` is the handle from PB.findMatch, or null when done.
      searching(search) {
        clearInterval(clock);
        $("matching").hidden = !search;
        $("lobby-panel").inert = !!search;
        if (!search) return;
        const began = Date.now();
        const tick = () => { $("matching-time").textContent = t("{n}秒",{n:Math.floor((Date.now()-began)/1000)}); };
        tick();
        clock = setInterval(tick,500);
        api.found(1,prefs.mode === "doubles" ? 4 : 2);
        $("matching-skip").onclick = search.skip;
        $("matching-cancel").onclick = search.cancel;
        $("matching-skip").focus();
      },
      found(found,need) {
        $("matching-count").textContent = t("{found} / {need}人",{found,need});
      },
      // An invitation that has not been given up yet: the button leads back to it.
      invited(code) {
        const button = $("play-friend");
        button.textContent = t(code ? "友達の部屋に入る" : "友達と対戦");
        button.classList.toggle("primary",!!code);
        $("play-random").classList.toggle("primary",!code);
      },
      // `room` is the handle from PB.joinParty plus share() and leave(), or null.
      party(room, mode) {
        $("party").hidden = !room;
        $("lobby-panel").inert = !!room;
        if (!room) return;
        $("party-title").textContent = t("友達と対戦（{form}）",{form:t(mode === "doubles" ? "ダブルス" : "シングルス")});
        $("party-teams").replaceChildren();
        $("party-status").textContent = t("部屋につないでいます…");
        $("party-link").hidden = true;
        $("party-share").onclick = room.share;
        $("party-ready").onclick = () => room.ready($("party-ready").getAttribute("aria-pressed") !== "true");
        $("party-team").onclick = room.switchTeam;
        $("party-change").onclick = room.cancel;
        $("party-leave").onclick = room.leave;
        for (const id of ["party-ready","party-team"]) $(id).disabled = true;
        $("party-share").focus();
      },
      partyState({mode, members}) {
        const me = members.find(m => m.you), size = mode === "doubles" ? 2 : 1;
        const alone = members.length < 2, waiting = members.filter(m => !m.ready && !m.you).length;
        const team = side => {
          const box = make("div","team"), here = members.filter(m => m.side === side);
          for (const m of here) box.append(person(m.look,t(m.you ? "あなた" : "友達")+(m.ready ? " ✓OK" : "")));
          for (let i = here.length; i < size; i++) {
            const empty = make("div","person empty");
            empty.append(make("i","","?"),make("b","",size === 2 && !alone ? "CPU" : t("空席")));
            box.append(empty);
          }
          return box;
        };
        const other = me.side === "P" ? "C" : "P";
        $("party-teams").replaceChildren(team(me.side),make("strong","","VS"),team(other));
        $("party-status").textContent = alone ? t(size === 2 ? "招待リンクを友達に送ってください。2〜4人で遊べます" : "招待リンクを友達に送ってください。")
          : me.ready ? t("ほかの人の準備を待っています（あと{n}人）",{n:waiting})
          : t(size === 2 && members.length < 4 ? "全員が「準備OK」を押すと始まります。空席にはCPUが入ります" : "全員が「準備OK」を押すと始まります");
        const ready = $("party-ready");
        ready.disabled = alone;
        ready.setAttribute("aria-pressed",String(me.ready));
        ready.textContent = t(me.ready ? "準備を取り消す" : "準備OK");
        ready.classList.toggle("primary",!alone && !me.ready);
        $("party-share").classList.toggle("primary",alone);
        $("party-share").disabled = members.length >= size*2;
        $("party-team").hidden = size === 1;
        $("party-team").disabled = members.filter(m => m.side === other).length >= size;
      },
      partyNotice(text) { $("party-status").textContent = text; },
      // Shown when neither sharing nor copying is possible.
      partyLink(url) {
        $("party-link").hidden = false;
        $("party-link").value = url;
        $("party-link").select();
      },
      // Introduce everyone. Resolves when it closes, by itself or by a tap.
      versus(sides, seconds = 2.4) {
        const card = $("versus");
        card.replaceChildren(...["P","C"].flatMap((side,i) => {
          const team = make("div","team "+(i ? "away" : "home"));
          for (const {look,tag} of sides[side]) team.append(person(look,tag));
          return i ? [make("strong","","VS"),team] : [team];
        }));
        card.hidden = false;
        return new Promise(resolve => {
          const close = () => { clearTimeout(timer); card.hidden = true; card.onclick = null; resolve(); };
          const timer = setTimeout(close,seconds*1000);
          card.onclick = close;
        });
      },
    };
    draw();
    for (const c of PB.characters) onPhoto({char:c.id,avatar:prefs.avatars[c.id]},photo(c.id));
    return api;
  }
  Object.assign(PB,{createLobby});
})(globalThis);
