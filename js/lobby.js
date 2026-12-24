// The screen before a match: character, avatar, mode, matchmaking and line-up.
// It only handles choices and markup; index.html owns the 3D scene and matches.
(function (root) {
  "use strict";
  const PB = root.PB, key = "pb_player";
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
      b.append(photo,make("b","",c.name),make("small","",c.style));
      b.onclick = () => { prefs.char = c.id; changed(); };
      $("char-grid").append(b);
      return b;
    });
    const rows = Object.entries(PB.options).map(([name,{label,values,names}]) => {
      const row = make("div","avatar-row"), choices = make("div","choices");
      choices.setAttribute("role","group");
      choices.setAttribute("aria-label",label);
      const buttons = values.map((value,i) => {
        const b = make("button",names ? "chip" : "swatch",names?.[i]);
        if (!names) { b.style.setProperty("--c",css(value)); b.setAttribute("aria-label",label+" "+(i+1)); }
        b.onclick = () => { prefs.avatars[prefs.char][name] = value; changed(); };
        choices.append(b);
        return [value,b];
      });
      row.append(make("span","",label),choices);
      $("avatar-rows").append(row);
      return {name,buttons};
    });

    function draw() {
      const c = PB.character(prefs.char), avatar = prefs.avatars[prefs.char], skill = PB.skills[c.skill];
      for (const b of cards) b.setAttribute("aria-pressed",String(b.dataset.char === c.id));
      for (const {name,buttons} of rows) for (const [value,b] of buttons)
        b.setAttribute("aria-pressed",String(avatar[name] === value));
      $("char-name").textContent = c.name;
      $("char-style").textContent = c.style;
      $("char-about").textContent = c.about;
      $("char-skill").textContent = "⚡ "+skill.name;
      $("char-skill-hint").textContent = skill.hint;
      $("char-stats").replaceChildren(...Object.entries(statNames).map(([stat,label]) => {
        const line = make("div"), bar = make("i"), fill = make("span");
        // .85 to 1.15 spans the whole roster.
        fill.style.width = Math.round((c.stats[stat]-.8)/.36*100)+"%";
        bar.append(fill);
        line.append(make("span","",label),bar);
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
    $("lobby-rules").onclick = onRules;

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
        const tick = () => { $("matching-time").textContent = Math.floor((Date.now()-began)/1000)+"秒"; };
        tick();
        clock = setInterval(tick,500);
        api.found(1,prefs.mode === "doubles" ? 4 : 2);
        $("matching-skip").onclick = search.skip;
        $("matching-cancel").onclick = search.cancel;
        $("matching-skip").focus();
      },
      found(found,need) {
        $("matching-count").textContent = found+" / "+need+"人";
      },
      // Introduce everyone. Resolves when it closes, by itself or by a tap.
      versus(sides, seconds = 2.4) {
        const card = $("versus");
        card.replaceChildren(...["P","C"].flatMap((side,i) => {
          const team = make("div","team "+(i ? "away" : "home"));
          for (const {look,tag} of sides[side]) {
            const c = PB.character(look.char), person = make("div","person");
            const photo = make("canvas"); photo.width = photo.height = 128;
            onPhoto(look,photo,true);
            person.append(photo,make("b","",c.name),make("small","",tag));
            team.append(person);
          }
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
