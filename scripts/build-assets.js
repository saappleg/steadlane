import { cp, mkdir, rm } from "node:fs/promises";

// Copy only intentional browser assets into Wrangler's upload directory.
// Never point Cloudflare static assets at the repository root.
const root = new URL("../", import.meta.url);
const output = new URL("../public/", import.meta.url);

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const file of ["index.html", "manifest.webmanifest", "service-worker.js", "_headers"]) {
  await cp(new URL(file, root), new URL(file, output));
}
await mkdir(new URL("src/", output), { recursive: true });
for (const file of ["app.js", "auth.js", "booking-api.js", "map.js", "pricing.js", "styles.css"]) {
  await cp(new URL(`src/${file}`, root), new URL(`src/${file}`, output));
}
await cp(new URL("assets/", root), new URL("assets/", output), { recursive: true });

