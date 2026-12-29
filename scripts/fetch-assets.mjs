// Downloads the one third-party asset the site uses, at a pinned revision, into a git-ignored
// cache. Run this once, then `node scripts/prepare-assets.mjs` to build public/models/car.glb.
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";

const cache = "test-artifacts/source-assets";
// KhronosGroup/glTF-Sample-Assets, Models/CarConcept (CC BY 4.0).
const khronos = "90d7ede14c7e280af263824604b427a1ca02cb66";
const base = `https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/${khronos}/Models/CarConcept/glTF`;

async function download(url, destination) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status}: ${url}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.writeFile(destination, buffer);
  return {
    url,
    bytes: buffer.length,
    sha256: createHash("sha256").update(buffer).digest("hex"),
  };
}

const files = [
  await download(
    `${base}/CarConcept.gltf`,
    `${cache}/car-source/CarConcept.gltf`,
  ),
];
const car = JSON.parse(
  await fs.readFile(`${cache}/car-source/CarConcept.gltf`, "utf8"),
);
// The original PNG textures, so the build can resize them without shipping a KTX runtime.
for (const resource of [...car.buffers, ...car.images])
  files.push(
    await download(
      `${base}/${resource.uri}`,
      `${cache}/car-source/${resource.uri}`,
    ),
  );
await fs.writeFile(
  `${cache}/provenance.json`,
  JSON.stringify({ khronos, files }, null, 2),
);
console.log(`Fetched ${files.length} source files at ${khronos}.`);
