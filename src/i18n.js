import { staticTranslations, quickMessageTranslations } from "./translations.js";

export const SUPPORTED_LOCALES = Object.freeze(["en", "es"]);
export const LOCALE_STORAGE_KEY = "steadlane.locale.v1";
export const DEFAULT_LOCALE = "en";

const TRANSLATABLE_ATTRIBUTES = ["placeholder", "aria-label", "title", "alt"];
const SKIPPED_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "CODE", "PRE", "TEXTAREA"]);

const textOriginals = new WeakMap();
const attributeOriginals = new WeakMap();

function normalizeLocale(value) {
  return typeof value === "string" && SUPPORTED_LOCALES.includes(value) ? value : DEFAULT_LOCALE;
}

export function getLocale() {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return normalizeLocale(window.localStorage.getItem(LOCALE_STORAGE_KEY));
    }
  } catch {
    // Storage can be blocked. English stays the safe default.
  }
  return DEFAULT_LOCALE;
}

export function setLocale(locale) {
  const chosen = normalizeLocale(locale);
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, chosen);
    }
  } catch {
    // Keep the chosen locale in memory for this page when storage is blocked.
  }
  if (typeof document !== "undefined" && document.documentElement) {
    document.documentElement.lang = chosen;
  }
  return chosen;
}

export function t(english, spanish) {
  if (typeof english !== "string") return "";
  return getLocale() === "es" && typeof spanish === "string" ? spanish : english;
}

export function normalizeLookupKey(value) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim();
}

export function translateStaticText(raw, locale = getLocale()) {
  if (typeof raw !== "string" || locale !== "es") return raw;
  const match = raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!match) return raw;
  const key = normalizeLookupKey(match[2]);
  if (!key || !Object.hasOwn(staticTranslations, key)) return raw;
  return `${match[1]}${staticTranslations[key]}${match[3]}`;
}

export function quickMessageText(templateKey) {
  const entry = typeof templateKey === "string" && Object.hasOwn(quickMessageTranslations, templateKey)
    ? quickMessageTranslations[templateKey]
    : null;
  if (getLocale() === "es") return entry?.es || "Mensaje rápido";
  return entry?.en || "Quick message";
}

function shouldSkipElement(element) {
  if (!element || !element.tagName) return true;
  if (SKIPPED_TAGS.has(String(element.tagName).toUpperCase())) return true;
  if (element.getAttribute && element.getAttribute("translate") === "no") return true;
  return Boolean(element.hasAttribute && element.hasAttribute("data-no-i18n"));
}

function localizeElementAttributes(element, locale) {
  if (!element || typeof element.getAttribute !== "function" || typeof element.setAttribute !== "function") return;
  let originals = attributeOriginals.get(element);
  if (!originals) {
    originals = new Map();
    attributeOriginals.set(element, originals);
  }
  for (const attribute of TRANSLATABLE_ATTRIBUTES) {
    const current = element.hasAttribute(attribute) ? element.getAttribute(attribute) : null;
    if (current === null) continue;
    if (!originals.has(attribute)) originals.set(attribute, current);
    const original = originals.get(attribute);
    if (locale !== "es") {
      if (current !== original) element.setAttribute(attribute, original);
      continue;
    }
    const translated = translateStaticText(original, locale);
    if (current !== translated) element.setAttribute(attribute, translated);
  }
}

function localizeTextNode(node, locale) {
  if (!node || typeof node.nodeValue !== "string") return;
  const parent = node.parentElement;
  if (parent && shouldSkipElement(parent)) return;
  if (!textOriginals.has(node)) textOriginals.set(node, node.nodeValue);
  const original = textOriginals.get(node);
  const translated = locale === "es" ? translateStaticText(original, locale) : original;
  if (node.nodeValue !== translated) node.nodeValue = translated;
}

function walk(node, locale) {
  if (!node) return;
  if (node.nodeType === 3) {
    localizeTextNode(node, locale);
    return;
  }
  if (node.nodeType === 1) {
    if (shouldSkipElement(node)) return;
    localizeElementAttributes(node, locale);
    const tag = String(node.tagName || "").toUpperCase();
    if (tag === "TEMPLATE" && node.content) walk(node.content, locale);
  }
  if (node.childNodes && node.childNodes.length) {
    for (const child of Array.from(node.childNodes)) walk(child, locale);
  }
}

export function localizeDocument(root) {
  if (typeof document === "undefined") return;
  const target = root || document.documentElement;
  if (!target) return;
  const locale = getLocale();
  if (document.documentElement) document.documentElement.lang = locale;
  walk(target, locale);
}

function bindLanguageSelect() {
  if (typeof document === "undefined") return;
  const select = document.getElementById("language-select");
  if (!select || typeof select.addEventListener !== "function") return;
  if (select.tagName === "SELECT") select.value = getLocale();
  if (select.dataset?.i18nBound === "true") return;
  if (select.dataset) select.dataset.i18nBound = "true";
  select.addEventListener("change", () => {
    setLocale(select.value);
    if (typeof window !== "undefined" && typeof window.location?.reload === "function") {
      window.location.reload();
    } else {
      localizeDocument();
    }
  });
}

export function initWebI18n() {
  if (typeof document === "undefined") return;
  const apply = () => {
    localizeDocument();
    bindLanguageSelect();
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", apply, { once: true });
  } else {
    apply();
  }
}

if (typeof document !== "undefined") initWebI18n();
