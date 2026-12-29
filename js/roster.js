// Characters (how someone plays) and avatars (how someone looks).
// Shared by the browser, the match server and the tests: no DOM, no Three.js.
(function (root) {
  "use strict";
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // A skill turns the player's own shot into a signature shot. `shot` is always
  // expressed from the hitter's side: -z is towards the opponent.
  const skills = {
    pacificDrive: {
      name: "パシフィックドライブ", hint: "奥へ突き刺さる高速トップスピン", distance: 21, color: 0xff8533,
      apply: shot => ({...shot, kind:"drive", power:1, speed:26, T:95, S:shot.S*.4,
        target:{x:clamp(shot.target.x,-2.55,2.55), z:-5.65},
        speeds:[26,24,22,20,18,16,14,12,10,8]}),
    },
    thunderFlat: {
      name: "サンダーフラット", hint: "回転の少ない最速の一撃", distance: 24, color: 0xffe14a,
      apply: shot => ({...shot, kind:"smash", power:1, speed:30, T:55, S:0,
        target:{x:clamp(shot.target.x,-2.2,2.2), z:-5.2},
        speeds:[30,28,26,24,22,20,18,16,14,12,10,8]}),
    },
    mirageAngle: {
      name: "ミラージュアングル", hint: "サイドへ鋭く逃げる角度ショット", distance: 14, color: 0x58e6ff,
      apply: shot => ({...shot, kind:"drive", power:.8, speed:13, T:70, S:0,
        target:{x:(shot.target.x<0?-1:1)*2.6, z:-3.1},
        speeds:[16,15,14,13,12,11,10,9,8,7]}),
    },
    rippleDrop: {
      name: "さざなみドロップ", hint: "ネット際で勢いが消えるドロップ", distance: 15, color: 0x7dffd0,
      apply: shot => ({...shot, kind:"drop", power:.3, speed:6.5, T:-30, S:0,
        target:{x:clamp(shot.target.x,-2.5,2.5), z:-1.05}}),
    },
    moonLob: {
      name: "ムーンロブ", hint: "高く弾んで奥へ逃げ、返球を乱すロブ", distance: 12, color: 0xc7b4ff,
      pressure: 2.7, // An awkward ball: whoever returns it aims this much less precisely.
      apply: shot => ({...shot, kind:"lob", power:.7, speed:9, T:180, S:(shot.target.x<0?1:-1)*180,
        target:{x:(shot.target.x<0?-1:1)*2.3, z:-5.8}}),
    },
    snakeCurve: {
      name: "スネークカーブ", hint: "大きく曲がるサイドスピン", distance: 15, color: 0xff6fb5,
      apply: shot => ({...shot, kind:"drive", power:.9, speed:18, T:45,
        S:(shot.target.x<0?-1:1)*110,
        target:{x:clamp(shot.target.x,-2.1,2.1), z:-5.1},
        speeds:[23,22,21,20,19,18,17,16,15,14,13,12,11,10,9,8]}),
    },
  };

  const options = {
    skin: {label:"肌", values:[0xf6d3b8,0xe8b48c,0xd0925f,0xb0703f,0x85502e,0x573320]},
    build: {label:"体格", values:["slim","standard","strong"], names:["スリム","標準","がっしり"]},
    hair: {label:"髪型", values:["short","bob","ponytail","bun","buzz","curly"],
      names:["ショート","ボブ","ポニーテール","おだんご","ベリーショート","カーリー"]},
    hairColor: {label:"髪色", values:[0x1d1718,0x4a2e20,0x8a5a32,0xd2a860,0xa8432b,0x9aa3ad,0x3d6fb8,0xd77aa6]},
    head: {label:"頭", values:["none","cap","visor","band"], names:["なし","キャップ","バイザー","ヘアバンド"]},
    eyewear: {label:"メガネ", values:["none","glasses","shades"], names:["なし","メガネ","サングラス"]},
    top: {label:"ウェア", values:[0xfffdf3,0xff542e,0x1f7ae0,0x14a38b,0xf2b91d,0x8a4fd3,0xe84d8a,0x24303c]},
    bottom: {label:"ボトムス", values:["shorts","skirt"], names:["ショーツ","スカート"]},
    bottomColor: {label:"ボトムス色", values:[0x102440,0xfffdf3,0x2b2f36,0x0d6e74,0x7c2436]},
    accent: {label:"パドル・小物", values:[0xcdff17,0xff8a1f,0x2fd6ff,0xff4f8b,0xffffff,0x9b6bff]},
  };

  // Multipliers around 1. Keep the four totals close to 4 so no pick is simply best.
  // `spin` bends that player's curved swipes further.
  const characters = [
    {id:"nagi", name:"ナギ", style:"オールラウンド", number:"07", skill:"pacificDrive",
      about:"攻守のバランスがよく、最初の一人におすすめ。",
      stats:{speed:1,power:1,control:1,reach:1},
      avatar:{skin:0xd0925f,build:"standard",hair:"short",hairColor:0x1d1718,head:"cap",eyewear:"none",
        top:0xfffdf3,bottom:"shorts",bottomColor:0x102440,accent:0xcdff17}},
    {id:"ren", name:"レン", style:"パワー", number:"12", skill:"thunderFlat",
      about:"球は抜群に速いが、足は遅めでコースも荒い。",
      stats:{speed:.92,power:1.26,control:.84,reach:.98},
      avatar:{skin:0xe8b48c,build:"strong",hair:"buzz",hairColor:0x4a2e20,head:"none",eyewear:"none",
        top:0xff542e,bottom:"shorts",bottomColor:0x2b2f36,accent:0xff8a1f}},
    {id:"sora", name:"ソラ", style:"スピード", number:"21", skill:"mirageAngle",
      about:"どんな球にも追いつく俊足。球の威力は控えめ。",
      stats:{speed:1.24,power:.86,control:.96,reach:.94},
      avatar:{skin:0xf6d3b8,build:"slim",hair:"ponytail",hairColor:0x8a5a32,head:"visor",eyewear:"none",
        top:0x1f7ae0,bottom:"skirt",bottomColor:0xfffdf3,accent:0x2fd6ff}},
    {id:"mio", name:"ミオ", style:"コントロール", number:"03", skill:"rippleDrop",
      about:"狙いは誰よりも正確。遠い球には届きにくい。",
      stats:{speed:.97,power:.9,control:1.26,reach:.87},
      avatar:{skin:0xe8b48c,build:"slim",hair:"bob",hairColor:0x1d1718,head:"none",eyewear:"glasses",
        top:0x14a38b,bottom:"skirt",bottomColor:0x102440,accent:0xffffff}},
    {id:"kai", name:"カイ", style:"ディフェンス", number:"34", skill:"moonLob",
      about:"長い腕で遠い球も拾い、ロブで相手を崩す。",
      stats:{speed:.94,power:.94,control:.96,reach:1.2},
      avatar:{skin:0x85502e,build:"strong",hair:"curly",hairColor:0x1d1718,head:"band",eyewear:"none",
        top:0xf2b91d,bottom:"shorts",bottomColor:0x0d6e74,accent:0xcdff17}},
    {id:"hana", name:"ハナ", style:"スピン", number:"18", skill:"snakeCurve",
      about:"スワイプを曲げると、普段の球も大きく曲がる。",
      stats:{speed:1.06,power:.98,control:1.04,reach:.92,spin:1.9},
      avatar:{skin:0xb0703f,build:"standard",hair:"bun",hairColor:0x4a2e20,head:"none",eyewear:"none",
        top:0xe84d8a,bottom:"shorts",bottomColor:0xfffdf3,accent:0xff4f8b}},
  ];
  const character = id => characters.find(c => c.id === id) || characters[0];

  // Looks arrive from localStorage and from other players: keep known values only.
  function cleanLook(look) {
    const base = character(look && look.char), avatar = {...base.avatar};
    const given = look && typeof look.avatar === "object" && look.avatar || {};
    for (const key of Object.keys(options)) {
      if (options[key].values.includes(given[key])) avatar[key] = given[key];
    }
    return {char:base.id, avatar};
  }
  function randomLook(rng, taken = []) {
    const free = characters.filter(c => !taken.includes(c.id));
    const pool = free.length ? free : characters;
    return cleanLook({char:pool[Math.floor(rng()*pool.length)].id});
  }

  // An X user name, typed with or without "@" or pasted as a profile link.
  // Returns the bare name, or null. It cannot tell whose account it is.
  function cleanHandle(text) {
    if (typeof text !== "string" || text.length > 200) return null;
    const name = text.normalize("NFKC").trim()
      .replace(/^(https?:\/\/)?(www\.|mobile\.)?(x|twitter)\.com\//i,"").replace(/^@/,"").replace(/[/?#].*$/,"");
    return /^[A-Za-z0-9_]{1,15}$/.test(name) ? name : null;
  }

  const api = {skills, options, characters, character, cleanLook, randomLook, cleanHandle};
  root.PB = Object.assign(root.PB || {}, api);
  if (typeof module === "object" && module.exports) module.exports = api;
})(globalThis);
