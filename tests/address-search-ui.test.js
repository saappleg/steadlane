import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = (name) => readFile(new URL(`../${name}`, import.meta.url), "utf8");

test("every address field has its own hidden full-search button and live status", async () => {
  const html = await source("index.html");
  for (const field of ["pickup", "destination", "stop-1", "stop-2", "stop-3"]) {
    assert.match(html, new RegExp(`<button id="${field}-full-search"[^>]+type="button"[^>]+ hidden>`));
    assert.match(html, new RegExp(`<p id="${field}-search-status"[^>]+role="status"[^>]+aria-atomic="true"`));
  }
});

test("PWA precaches the same address-search assets referenced by the page", async () => {
  const [html, cache] = await Promise.all([source("index.html"), source("service-worker.js")]);
  for (const name of ["app.js", "styles.css"]) {
    const path = html.match(new RegExp(`/src/${name.replace(".", "\\.")}\\?v=\\d+`))?.[0];
    assert.ok(path, `versioned ${name} in app shell`);
    assert.ok(cache.includes(`"${path}"`), `the cache includes ${path}`);
  }
});
