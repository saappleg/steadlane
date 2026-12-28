import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  DEFAULT_LOCALE,
  LOCALE_STORAGE_KEY,
  SUPPORTED_LOCALES,
  getLocale,
  localizeDocument,
  normalizeLookupKey,
  quickMessageText,
  setLocale,
  t,
  translateStaticText,
} from "../src/i18n.js";
import { quickMessageTranslations, staticTranslations } from "../src/translations.js";

function installLanguageWindow(ctx, initial = {}) {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const store = new Map(Object.entries(initial));
  globalThis.window = {
    localStorage: {
      getItem(key) { return store.has(key) ? store.get(key) : null; },
      setItem(key, value) { store.set(key, String(value)); },
      removeItem(key) { store.delete(key); },
    },
    location: { reload() {} },
  };
  globalThis.document = { documentElement: { lang: "en" } };
  ctx.after(() => {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
    store.clear();
  });
  return store;
}

test("language defaults to English and accepts only supported saved values", (ctx) => {
  const store = installLanguageWindow(ctx);
  assert.deepEqual(SUPPORTED_LOCALES, ["en", "es"]);
  assert.equal(DEFAULT_LOCALE, "en");
  assert.equal(getLocale(), "en");
  assert.equal(t("Plan a ride", "Planifica un viaje"), "Plan a ride");

  setLocale("es");
  assert.equal(store.get(LOCALE_STORAGE_KEY), "es");
  assert.equal(document.documentElement.lang, "es");
  assert.equal(getLocale(), "es");
  assert.equal(t("Plan a ride", "Planifica un viaje"), "Planifica un viaje");

  setLocale("fr");
  assert.equal(getLocale(), "en");
  assert.equal(document.documentElement.lang, "en");
  store.set(LOCALE_STORAGE_KEY, "es-MX");
  assert.equal(getLocale(), "en");
});

test("blocked storage falls back to English without throwing", (ctx) => {
  const originalWindow = globalThis.window;
  globalThis.window = {
    get localStorage() { throw new Error("blocked"); },
  };
  ctx.after(() => {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  });
  assert.equal(getLocale(), "en");
  assert.equal(setLocale("es"), "es");
  assert.equal(getLocale(), "en");
});

test("static lookup preserves whitespace and leaves unknown text alone", (ctx) => {
  installLanguageWindow(ctx, { [LOCALE_STORAGE_KEY]: "es" });
  assert.equal(normalizeLookupKey("  Plan   a ride. "), "Plan a ride.");
  assert.equal(translateStaticText("  Plan a ride. "), "  Planifica un viaje. ");
  assert.equal(translateStaticText("Some user typed text"), "Some user typed text");
  assert.equal(translateStaticText("Plan a ride.", "en"), "Plan a ride.");
  assert.ok(Object.hasOwn(staticTranslations, "Plan a ride."));
});

test("quick message templates translate in both languages with a safe fallback", (ctx) => {
  const store = installLanguageWindow(ctx);
  assert.equal(quickMessageText("at_pickup"), "I'm at the pickup spot.");
  assert.equal(quickMessageText("unknown_key"), "Quick message");
  store.set(LOCALE_STORAGE_KEY, "es");
  assert.equal(quickMessageText("at_pickup"), "Estoy en el punto de recogida.");
  assert.equal(quickMessageText("running_late"), "Voy un poco tarde.");
  assert.equal(quickMessageText("unknown_key"), "Mensaje rápido");
  assert.equal(Object.keys(quickMessageTranslations).length, 8);
  for (const entry of Object.values(quickMessageTranslations)) {
    assert.ok(entry.en && entry.es);
  }
});

test("localizeDocument is safe to call without a browser DOM", () => {
  assert.doesNotThrow(() => localizeDocument());
});

function fakeElement(tag, attributes = {}, children = []) {
  const element = {
    nodeType: 1,
    tagName: tag,
    nodeValue: null,
    childNodes: [],
    parentElement: null,
    attributeMap: new Map(Object.entries(attributes)),
    hasAttribute(name) { return this.attributeMap.has(name); },
    getAttribute(name) { return this.attributeMap.has(name) ? this.attributeMap.get(name) : null; },
    setAttribute(name, value) { this.attributeMap.set(name, String(value)); },
  };
  for (const child of children) {
    child.parentElement = element;
    element.childNodes.push(child);
  }
  return element;
}

function fakeText(value) {
  return { nodeType: 3, nodeValue: value, parentElement: null, childNodes: [] };
}

test("localizeDocument translates text, attributes, and template content, then restores English", (ctx) => {
  const store = installLanguageWindow(ctx, { [LOCALE_STORAGE_KEY]: "es" });
  const heading = fakeElement("H2", {}, [fakeText("  Plan a ride.  ")]);
  const input = fakeElement("INPUT", { placeholder: "Where should we take you?", "aria-label": "Pickup suggestions" });
  const code = fakeElement("CODE", {}, [fakeText("Plan a ride.")]);
  const templateText = fakeText("Save place");
  const template = fakeElement("TEMPLATE");
  template.content = { nodeType: 11, childNodes: [Object.assign(templateText, { parentElement: null })] };
  const root = fakeElement("BODY", {}, [heading, input, code, template]);
  globalThis.document = { documentElement: root, getElementById: () => null };

  localizeDocument(root);
  assert.equal(root.lang, "es");
  assert.equal(heading.childNodes[0].nodeValue, "  Planifica un viaje.  ");
  assert.equal(input.getAttribute("placeholder"), "¿A dónde te llevamos?");
  assert.equal(input.getAttribute("aria-label"), "Sugerencias de recogida");
  assert.equal(code.childNodes[0].nodeValue, "Plan a ride.");
  assert.equal(template.content.childNodes[0].nodeValue, "Guardar lugar");

  store.set(LOCALE_STORAGE_KEY, "en");
  localizeDocument(root);
  assert.equal(root.lang, "en");
  assert.equal(heading.childNodes[0].nodeValue, "  Plan a ride.  ");
  assert.equal(input.getAttribute("placeholder"), "Where should we take you?");
  assert.equal(template.content.childNodes[0].nodeValue, "Save place");
});

test("data-no-i18n keeps the language selector and its option names untranslated", (ctx) => {
  const store = installLanguageWindow(ctx, { [LOCALE_STORAGE_KEY]: "es" });
  const englishOption = fakeElement("OPTION", { value: "en" }, [fakeText("English")]);
  const spanishOption = fakeElement("OPTION", { value: "es" }, [fakeText("Español")]);
  const select = fakeElement("SELECT", { id: "language-select", "aria-label": "Language", "data-no-i18n": "" }, [englishOption, spanishOption]);
  const label = fakeElement("LABEL", { for: "language-select" }, [fakeText("Language")]);
  const heading = fakeElement("H1", {}, [fakeText("Plan a ride")]);
  const root = fakeElement("BODY", {}, [label, select, heading]);
  globalThis.document = { documentElement: root, getElementById: () => null };

  localizeDocument(root);
  assert.equal(label.childNodes[0].nodeValue, "Idioma");
  assert.equal(heading.childNodes[0].nodeValue, "Planifica un viaje");
  assert.equal(englishOption.childNodes[0].nodeValue, "English");
  assert.equal(spanishOption.childNodes[0].nodeValue, "Español");
  assert.equal(select.getAttribute("aria-label"), "Language");
  store.clear();
});

const PUBLIC_PAGES = ["index.html", "privacy.html", "terms.html", "404.html"];
const pageSource = (name) => readFile(new URL(`../${name}`, import.meta.url), "utf8");
const TRANSLATABLE_ATTRIBUTES = ["placeholder", "aria-label", "title", "alt"];
const SKIPPED_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "CODE", "PRE", "TEXTAREA"]);
const INVARIANT_TEXT = new Set([
  "—", ".", "→", "★", "0",
  "steadlane", "Steadlane",
  "support@steadlane.now", "privacy@steadlane.now",
]);

function decodeHtml(value) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function normalizeText(value) {
  return value.replace(/\s+/g, " ").trim();
}

function extractTranslatableStrings(html) {
  const found = [];
  let source = html.replace(/<!--[\s\S]*?-->/g, "");
  source = source.replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  source = source.replace(/<([a-zA-Z][a-zA-Z0-9-]*)\b[^>]*\bdata-no-i18n\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "");
  const stack = [];
  const token = /<[^>]+>/g;
  let last = 0;
  let match;
  const considerText = (raw) => {
    if (stack.some((tag) => SKIPPED_TAGS.has(tag))) return;
    const key = normalizeText(decodeHtml(raw));
    if (key) found.push(key);
  };
  while ((match = token.exec(source))) {
    considerText(source.slice(last, match.index));
    last = token.lastIndex;
    const tag = match[0];
    if (/^<\//.test(tag)) {
      const name = tag.match(/^<\/([a-zA-Z0-9-]+)/)?.[1]?.toUpperCase();
      const index = name ? stack.lastIndexOf(name) : -1;
      if (index >= 0) stack.length = index;
      continue;
    }
    if (/^<!/.test(tag)) continue;
    const name = tag.match(/^<([a-zA-Z0-9-]+)/)?.[1]?.toUpperCase();
    if (!name) continue;
    if (!stack.some((tagName) => SKIPPED_TAGS.has(tagName)) && !SKIPPED_TAGS.has(name)) {
      for (const attribute of TRANSLATABLE_ATTRIBUTES) {
        const value = tag.match(new RegExp(`\\b${attribute}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i"));
        if (!value) continue;
        const key = normalizeText(decodeHtml(value[2] ?? value[3] ?? ""));
        if (key) found.push(key);
      }
    }
    const selfClosing = /\/>$/.test(tag) || ["AREA", "BASE", "BR", "COL", "EMBED", "HR", "IMG", "INPUT", "LINK", "META", "PARAM", "SOURCE", "TRACK", "WBR"].includes(name);
    if (!selfClosing) stack.push(name);
  }
  considerText(source.slice(last));
  return found;
}

test("every static text node and translatable attribute on public pages has a Spanish translation", async () => {
  assert.ok(Object.keys(staticTranslations).length >= 660);
  for (const key of Object.keys(staticTranslations)) {
    assert.ok(typeof staticTranslations[key] === "string" && staticTranslations[key].trim().length > 0, `empty translation for ${key}`);
  }
  for (const page of PUBLIC_PAGES) {
    const html = await pageSource(page);
    const missing = [...new Set(extractTranslatableStrings(html))]
      .filter((key) => !Object.hasOwn(staticTranslations, key) && !INVARIANT_TEXT.has(key));
    assert.deepEqual(missing, [], `${page} has untranslated static strings`);
  }
});

test("every public page has one accessible language selector with native language names", async () => {
  for (const page of PUBLIC_PAGES) {
    const html = await pageSource(page);
    assert.equal((html.match(/id="language-select"/g) || []).length, 1, `${page} has one language select`);
    assert.match(html, /<label[^>]+for="language-select"[^>]*>Language<\/label>/);
    assert.match(html, /<select id="language-select"[^>]+aria-label="Language"[^>]*>/);
    assert.match(html, /<option value="en" data-no-i18n>English<\/option>/);
    assert.match(html, /<option value="es" data-no-i18n>Español<\/option>/);
    assert.doesNotMatch(html, /onchange=|oninput=/i, `${page} has no inline language handler`);
  }
  const privacy = await pageSource("privacy.html");
  const terms = await pageSource("terms.html");
  const notFound = await pageSource("404.html");
  assert.match(privacy, /<script type="module" src="\.\/src\/i18n-page\.js"><\/script>/);
  assert.match(terms, /<script type="module" src="\.\/src\/i18n-page\.js"><\/script>/);
  assert.match(notFound, /<script type="module" src="\/src\/i18n-page\.js"><\/script>/);
});

test("web asset versions and service worker precache match the release", async () => {
  const [index, sw, oldSw] = await Promise.all([pageSource("index.html"), pageSource("service-worker.js"), pageSource("privacy.html")]);
  assert.match(index, /<script type="module" src="\.\/src\/app\.js\?v=45"><\/script>/);
  assert.match(index, /href="\.\/src\/styles\.css\?v=32"/);
  assert.match(oldSw, /href="\.\/src\/styles\.css\?v=32"/);
  assert.ok(sw.includes('const CACHE_NAME = "steadlane-shell-v46";'));
  for (const asset of [
    '"/src/app.js?v=45"',
    '"/src/booking-api.js?v=30"',
    '"/src/map.js?v=35"',
    '"/src/styles.css?v=32"',
    '"/src/i18n.js"',
    '"/src/translations.js"',
    '"/src/i18n-page.js"',
  ]) {
    assert.ok(sw.includes(asset), `service worker precaches ${asset}`);
  }
  for (const page of PUBLIC_PAGES) {
    const html = await pageSource(page);
    assert.match(html, /\/src\/styles\.css\?v=32"/, `${page} uses styles.css v32`);
  }
  assert.match(await pageSource("404.html"), /href="\/src\/styles\.css\?v=32"/);
});

test("every browser module loaded by the app shell is public in .assetsignore", async () => {
  const [sw, assets] = await Promise.all([pageSource("service-worker.js"), pageSource(".assetsignore")]);
  const allowed = new Set(assets.split(/\r?\n/).map((line) => line.trim()));
  const shellBlock = sw.match(/const APP_SHELL = \[([\s\S]*?)\];/);
  assert.ok(shellBlock, "service worker has an APP_SHELL list");
  const pending = new Set(
    [...shellBlock[1].matchAll(/"\/src\/([a-z0-9-]+\.js)(?:\?v=\d+)?"/g)].map((match) => match[1]),
  );
  const seen = new Set();
  while (pending.size) {
    const file = pending.values().next().value;
    pending.delete(file);
    if (seen.has(file)) continue;
    seen.add(file);
    const source = await pageSource(`src/${file}`);
    for (const match of source.matchAll(/(?:from\s+|import\s*)"\.\/([a-z0-9-]+\.js)(?:\?v=\d+)?"/g)) {
      if (!seen.has(match[1])) pending.add(match[1]);
    }
  }
  assert.ok(seen.size >= 8, "app shell module set is found");
  for (const file of seen) {
    assert.ok(allowed.has(`!src/${file}`), `.assetsignore publishes src/${file}`);
  }
});

test("all eight ride quick-message templates have English and Spanish copy", () => {
  assert.deepEqual(Object.keys(quickMessageTranslations).sort(), [
    "at_door", "at_pickup", "coming_out", "on_my_way", "rideshare_zone", "running_late", "two_minutes", "waiting",
  ].sort());
});
