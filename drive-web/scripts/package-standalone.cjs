const { cpSync, existsSync } = require("node:fs");
const { join } = require("node:path");

const root = join(__dirname, "..");
const target = join(root, ".next", "standalone");
for (const asset of ["offline.html", "rwz-worker.js", "rwz-offline.css", "rwz-offline.js"]) {
  if (!existsSync(join(root, "public", asset))) throw new Error("Arquivo offline ausente: " + asset);
}
for (const directory of ["public", ".next/static"]) {
  cpSync(join(root, directory), join(target, directory), { recursive: true });
}
