import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const destination = resolve(root, process.argv[2] ?? "dist");
const files = [
  "src/index.html",
  "src/scripts/app.js",
  "src/scripts/domain.js",
  "src/scripts/locale.js",
  "src/scripts/weekly-summary.js",
  "src/styles/tokens.css",
  "src/styles/base.css",
  "src/styles/components.css",
  "src/styles/screens.css",
  "assets/1.png",
  "assets/2.png",
  "assets/empty-state-sloth.png",
  "assets/activity-confirmed.svg",
  "assets/activity-home.svg",
  "assets/activity-option.svg",
  "assets/activity-time.svg",
  "assets/selection-activity.svg",
  "assets/selection-time.svg",
];
const entries = await Promise.all(files.map(async (file) => {
  const data = await readFile(resolve(root, file));
  return {
    path: file.startsWith("src/") ? file.slice(4) : file,
    data: file.endsWith(".js") ? data.toString("utf8").replaceAll("../assets/", "assets/") : data,
  };
}));

await mkdir(destination);
for (const entry of entries) {
  const target = resolve(destination, entry.path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, entry.data);
}
await writeFile(resolve(destination, ".nojekyll"), "");
console.log(`Prepared ${entries.length + 1} static files in ${destination}. Nothing deployed.`);
