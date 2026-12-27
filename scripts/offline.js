import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import sharp from "sharp";
import { createHash } from "node:crypto";
for (const n of [192, 512]) {
  await sharp("public/ball.svg", { density: 1200 })
    .resize(n, n, { fit: "contain", background: "white" })
    .flatten({ background: "white" })
    .png()
    .toFile("dist/icon-" + n + ".png");
}
const paths = readdirSync("dist", { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map(
    (f) =>
      f.parentPath.replaceAll("\\", "/").split("dist").at(-1) + "/" + f.name,
  );
const hash = createHash("sha256");
for (const path of paths) hash.update(readFileSync("dist" + path));
writeFileSync(
  "dist/sw.js",
  'const cacheName="krikbuzz-' +
    hash.digest("hex").slice(0, 16) +
    '";\nconst paths=' +
    JSON.stringify(["/", ...paths]) +
    ";\n" +
    readFileSync("src/sw.js", "utf8"),
);
