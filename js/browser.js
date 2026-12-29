// Apps such as X open links in a browser of their own, which often stays
// upright whatever the phone does. A page cannot change that, so tell people
// how to reach their real browser.
(function (root) {
  "use strict";
  const $ = id => document.getElementById(id);

  // The app whose built-in browser this is, or null for an ordinary browser.
  function inAppBrowser(agent) {
    const known = [[/Twitter/i,"X"],[/\bLine\//,"LINE"],[/Instagram/,"Instagram"],[/\bFBA[NV]\//,"Facebook"]];
    return known.find(([pattern]) => pattern.test(agent))?.[1] ?? null;
  }

  // link() returns the address to continue from, with any invitation in it.
  function setUpRotateGuide(link) {
    const agent = navigator.userAgent, app = inAppBrowser(agent);
    const browser = /Android/.test(agent) ? "Chrome" : "Safari";
    $("rotate-guide").classList.toggle("in-app",!!app);
    $("rotate-help").open = !!app;
    $("rotate-steps").textContent = (app ? app+"の中のブラウザ" : "XやLINEなどの中のブラウザ")+
      "は、横にしても回転しないことがあります。リンクをコピーして、"+browser+"で開いてください。";
    if (app) {
      $("rotate-title").textContent = "横画面で遊ぶなら"+browser+"で";
      $("rotate-tip").textContent = "スマホを横にして回転すれば、このまま始まります。";
    } else $("rotate-steps").textContent += "画面の向きのロックも確認してください。";
    $("rotate-copy").onclick = async () => {
      const url = link(), field = $("rotate-link");
      try {
        await navigator.clipboard.writeText(url);
        field.hidden = true;
        $("rotate-copied").textContent = "コピーしました。"+browser+"のアドレス欄に貼り付けてください。";
      } catch {
        field.hidden = false;
        field.value = url;
        field.select();
        $("rotate-copied").textContent = "上のリンクを長押ししてコピーしてください。";
      }
    };
  }
  root.PB = Object.assign(root.PB || {}, {inAppBrowser, setUpRotateGuide});
  if (typeof module === "object" && module.exports) module.exports = {inAppBrowser};
})(globalThis);
