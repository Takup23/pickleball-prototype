// After a match between friends: swap X accounts, if both sides want to.
// The server shows an account only to people who offered their own.
(function (root) {
  "use strict";
  const PB = root.PB, t = PB.t, key = "pb_x";
  const $ = id => document.getElementById(id);
  const remember = name => {
    try { name ? localStorage.setItem(key,name) : localStorage.removeItem(key); } catch { /* typed again next time */ }
  };

  function createSwap() {
    const dialog = $("swap-dialog"), input = $("swap-name");
    let game = null, problem = "";
    try { input.value = PB.cleanHandle(localStorage.getItem(key)) || ""; } catch { /* blocked */ }

    function draw() {
      const swap = game?.swap, button = $("swap-open");
      // Nothing to offer once the room has closed, but keep what was received.
      button.hidden = !swap || !swap.open && !swap.people.length;
      if (!swap) return;
      const {open, linked, handle:offered, people} = swap, met = people.length > 0;
      button.textContent = t(met ? "Xを見る" : offered && open ? "X交換：待機中" : "X交換");
      button.classList.toggle("primary",met);
      $("swap-title").textContent = t(met ? "Xを交換しました" : "Xを交換");
      $("swap-status").textContent = t(met ? "本人のアカウントか、開いて確かめてください。"
        : !open ? "交換の受付は終わりました。"
        : problem ? problem
        : !linked ? (offered ? "通信が切れました。つなぎ直したら、もう一度相手を待ちます…" : "通信が切れました。つなぎ直しています…")
        : offered ? "相手も「交換する」を押すと、お互いのXが表示されます。"
        : "「交換する」を押した人どうしにだけ、Xを見せ合います。押さなければ何も伝わりません。");
      $("swap-people").replaceChildren(...people.map(({actor,handle}) => {
        const link = document.createElement("a"), who = document.createElement("span"), name = document.createElement("span");
        link.href = "https://x.com/"+handle;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        who.textContent = t(PB.character(actor.look.char).name);
        name.textContent = "@"+handle;
        link.append(who,name);
        return link;
      }));
      const asking = open && !offered && !met;
      $("swap-form").hidden = $("swap-offer").hidden = !asking;
      $("swap-withdraw").hidden = !open || !offered || met;
    }

    input.oninput = () => { if (!input.value.trim()) remember(null); };
    $("swap-open").onclick = () => { problem = ""; draw(); dialog.showModal(); };
    $("swap-close").onclick = () => dialog.close();
    $("swap-withdraw").onclick = () => game.offerHandle(null);
    $("swap-form").onsubmit = event => {
      event.preventDefault();
      const handle = PB.cleanHandle(input.value);
      problem = handle ? "" : "Xのユーザー名（半角の英数字と _ で15字まで）を入れてください。";
      if (!handle) return draw();
      input.value = handle;
      remember(handle);
      game.offerHandle(handle);
    };
    return {
      // Call with the finished match, or null while playing.
      show(finished) {
        if (game) game.onSwap = () => {};
        game = finished?.swap ? finished : null;
        if (game) game.onSwap = draw;
        draw();
      },
    };
  }
  Object.assign(PB,{createSwap});
})(globalThis);
