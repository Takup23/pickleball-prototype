// Every Japanese phrase that can reach the screen needs an English one.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
const {english, pickLanguage} = createRequire(import.meta.url)("../js/i18n.js");
const read = path => readFileSync(new URL("../"+path,import.meta.url),"utf8");
const japanese = /[\u3040-\u30ff\u3400-\u9fff]/;

assert.equal(pickLanguage(null,"ja"),"ja");
assert.equal(pickLanguage(null,"ja-JP"),"ja");
assert.equal(pickLanguage(null,"en-US"),"en");
assert.equal(pickLanguage(null,"zh-TW"),"en");
assert.equal(pickLanguage(null,undefined),"en");
assert.equal(pickLanguage("ja","fr"),"ja");
assert.equal(pickLanguage("en","ja"),"en");
assert.equal(pickLanguage("xx","ja"),"ja");

const used = new Set();
const need = (text, where) => {
  assert.ok(Object.hasOwn(english,text),where+": no English for "+JSON.stringify(text));
  used.add(text);
};
const page = read("index.html"), body = page.indexOf("<body>"), script = page.indexOf("<script>PB.translatePage()");
assert.ok(body > 0 && script > body);

// Phrases in code are whole string literals.
const sources = readdirSync(new URL("../js/",import.meta.url)).filter(f => f !== "i18n.js").map(f => ["js/"+f,read("js/"+f)]);
for (const [file, code] of [...sources,["index.html script",page.slice(script)]])
  for (const line of code.split("\n")) {
    // `short` is a sound name that no screen shows.
    if (/^\s*(\/\/|short:)/.test(line)) continue;
    for (const [literal] of line.matchAll(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g))
      if (japanese.test(literal)) need(literal[0] === '"' ? JSON.parse(literal) : literal.slice(1,-1),file);
      else if (literal[0] === '"' && Object.hasOwn(english,literal.slice(1,-1))) used.add(literal.slice(1,-1));
  }

// Phrases in markup: whole marked-up sentences first, then plain text and attributes.
need(page.match(/<title>(.*)<\/title>/)[1],"title");
let markup = page.slice(body,script);
for (const text of Object.keys(english).filter(k => k.includes("<")))
  if (markup.includes(">"+text+"<")) { used.add(text); markup = markup.replaceAll(">"+text+"<","><"); }
for (const [, text] of markup.matchAll(/>([^<>]+)</g)) if (japanese.test(text) || Object.hasOwn(english,text.trim())) need(text.trim(),"markup");
for (const [, name, text] of markup.matchAll(/([\w-]+)="([^"]*)"/g)) if (japanese.test(text)) {
  assert.ok(["aria-label","placeholder"].includes(name),name+" is not translated");
  need(text,"markup");
}

const slots = text => [...new Set(text.match(/\{\w+\}/g))].sort().join();
for (const [key, text] of Object.entries(english)) {
  assert.ok(used.has(key),"unused translation: "+key);
  assert.ok(text && !japanese.test(text),"not English: "+text);
  assert.equal(slots(text),slots(key),"placeholders differ: "+key);
}
console.log("Translations passed ("+used.size+" phrases)");
