// Apps such as X open links in a browser of their own, which often stays
// upright whatever the phone does. A page cannot change that, so offer a way
// out to a real browser, where the game can be played sideways.
(function (root) {
  "use strict";
  const $ = id => document.getElementById(id);

  // The app whose built-in browser this is, "アプリ" if only that much is known,
  // or null for an ordinary browser.
  function inAppBrowser(agent) {
    const known = [[/Twitter/i,"X"],[/\bLine\//,"LINE"],[/Instagram/,"Instagram"],[/\bFBA[NV]\//,"Facebook"]];
    const name = known.find(([pattern]) => pattern.test(agent))?.[1];
    if (name) return name;
    // Real iOS browsers all say Safari; Android marks embedded pages "wv".
    return /iPhone|iPad/.test(agent) && !/Safari\//.test(agent) || /; wv\)/.test(agent) ? "アプリ" : null;
  }

  // An address that leaves the app. None of these is certain to work: only
  // LINE documents its own, and Safari's is not documented by Apple.
  function outsideLink(url, app, agent) {
    if (app === "LINE") {
      const link = new URL(url);
      link.searchParams.set("openExternalBrowser","1");
      return link.href;
    }
    const [, scheme, rest] = url.match(/^(https?):\/\/([^#]*)/);
    if (/Android/.test(agent))
      return "intent://"+rest+"#Intent;scheme="+scheme+";action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end";
    return "x-safari-"+scheme+"://"+rest;
  }

  // link() returns the address to continue from, with any invitation in it.
  function setUpRotateGuide(link) {
    const t = root.PB.t, agent = navigator.userAgent, android = /Android/.test(agent);
    // Our own app, once there is one, is also an embedded page.
    const app = root.Capacitor || navigator.standalone ? null : inAppBrowser(agent);
    const browser = android ? t("ブラウザ") : "Safari", say = text => { $("rotate-status").textContent = text; };
    $("rotate-guide").classList.toggle("in-app",!!app);
    $("rotate-help").open = !!app;
    $("rotate-open").hidden = !app;
    $("rotate-open").textContent = t("{browser}で開いて横で遊ぶ",{browser});
    $("rotate-steps").textContent = app
      ? t("{app}の中では、横にしても回転しないことがあります。",{app:t(app)})
      : t("XやLINEなどの中で開いているときは、リンクをコピーして{browser}で開いてください。画面の向きのロックも確認してください。",
        {browser:android ? "Chrome" : "Safari"});
    $("rotate-open").onclick = () => {
      say("");
      location.href = outsideLink(link(),app,agent);
      setTimeout(() => {
        if (!document.hidden) say(t("開かないときは「リンクをコピー」を押して、{browser}に貼り付けてください。",{browser}));
      },1500);
    };
    $("rotate-copy").onclick = async () => {
      const url = link(), field = $("rotate-link");
      try {
        await navigator.clipboard.writeText(url);
        field.hidden = true;
        say(t("コピーしました。{browser}のアドレス欄に貼り付けてください。",{browser}));
      } catch {
        field.hidden = false;
        field.value = url;
        field.select();
        say(t("上のリンクを長押ししてコピーしてください。"));
      }
    };
  }
  root.PB = Object.assign(root.PB || {}, {inAppBrowser, outsideLink, setUpRotateGuide});
  if (typeof module === "object" && module.exports) module.exports = {inAppBrowser, outsideLink};
})(globalThis);
