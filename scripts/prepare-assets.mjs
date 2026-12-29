// Builds public/models/car.glb from the Khronos "CarConcept" sample (see fetch-assets.mjs).
//
// What is changed, and why:
//  - The Khronos and 3D Commerce logos are taken off the model (number plate, wheel and trim
//    emblems, tyre walls). The model is CC BY 4.0; the marks on it are not part of that licence.
//  - The cabin and the engine are left out: the scene shows the car at night behind dark glass.
//  - The two alternative paint schemes are left out: the scene repaints the body itself.
//  - Textures are resized to 1024 px WebP and the geometry is Meshopt-compressed.
import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import {
  dedup,
  meshopt,
  prune,
  textureCompress,
  weld,
} from "@gltf-transform/functions";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";
import sharp from "sharp";

const source = "test-artifacts/source-assets/car-source/CarConcept.gltf";
const destination = "public/models/car.glb";

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    "meshopt.encoder": MeshoptEncoder,
    "meshopt.decoder": MeshoptDecoder,
  });
const doc = await io.read(source);
const root = doc.getRoot();

// The cabin, the engine and the number plate.
const hidden = /^Interior|^Engine$|^BodyHoodInterior|^License Plate$/;
let removed = 0;
for (const node of root.listNodes())
  if (hidden.test(node.getName())) {
    node.dispose();
    removed++;
  }

// The alternative paint schemes, and then whatever only they were using: an extension's data
// outlives its material, and would keep the pearl paint's thickness map in the file.
for (const extension of root.listExtensionsUsed())
  if (extension.extensionName === "KHR_materials_variants") extension.dispose();
await doc.transform(prune());
for (const extension of root.listExtensionsUsed()) {
  for (const property of extension.listProperties())
    if (property.listParents().length === 0) property.dispose();
  if (extension.listProperties().length === 0) extension.dispose();
}

// The marks. A material that glowed with the logo stops glowing; the tyre wall, which took its
// colour and its lettering from the logo sheets, becomes plain rubber like the tread.
const marks = /^(Khronos_C|Tireside_C|Tireside_N)\.png$/;
const tread = root.listMaterials().find((m) => m.getName() === "Tiretread");
for (const texture of root.listTextures()) {
  if (!marks.test(path.basename(texture.getURI()))) continue;
  for (const material of root.listMaterials()) {
    if (material.getEmissiveTexture() === texture)
      material.setEmissiveFactor([0, 0, 0]);
    if (material.getBaseColorTexture() === texture && tread)
      material
        .setBaseColorFactor(tread.getBaseColorFactor())
        .setRoughnessFactor(tread.getRoughnessFactor())
        .setMetallicFactor(tread.getMetallicFactor());
  }
  texture.dispose();
}

await doc.transform(
  prune(),
  dedup(),
  weld(),
  textureCompress({
    encoder: sharp,
    targetFormat: "webp",
    resize: [1024, 1024],
    quality: 82,
  }),
  meshopt({ encoder: MeshoptEncoder, level: "medium" }),
);

const left = root.listTextures().map((texture) => texture.getURI());
if (left.some((uri) => marks.test(path.basename(uri))))
  throw new Error("A logo texture is still in the model.");

await fs.mkdir(path.dirname(destination), { recursive: true });
await io.write(destination, doc);
const bytes = await fs.readFile(destination);
console.log(
  `car.glb: ${(bytes.length / 1024 / 1024).toFixed(2)} MB, ${root.listMeshes().length} meshes, ` +
    `${root.listTextures().length} textures, ${removed} nodes left out, ` +
    `sha256 ${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}…`,
);
