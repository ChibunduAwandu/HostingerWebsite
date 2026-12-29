import { Camera, Vector3 } from "three";
import { frame } from "./quality";

const v = new Vector3();

type Box = { x0: number; y0: number; x1: number; y1: number };

/**
 * Text pinned to points in the scene. Drawn as ordinary HTML over the canvas so it stays
 * sharp at any size; the layer is decorative (every fact is also in the panels), so it is
 * hidden from assistive technology.
 *
 * A `tidy` pool places each caption beside its point and moves it out of the way of the
 * captions placed before it. Tones: "left" sets a caption to the left of its point, "under"
 * below it.
 */
export class LabelPool {
  private nodes: HTMLDivElement[] = [];
  private sizes: { w: number; h: number }[] = [];
  private boxes: Box[] = [];
  private used = 0;
  private host: HTMLElement | null;

  constructor(
    private kind: string,
    count: number,
    private tidy = false,
  ) {
    this.host = document.getElementById("labels");
    for (let i = 0; i < count; i++) {
      const node = document.createElement("div");
      node.className = `label label--${kind}`;
      node.style.opacity = "0";
      this.host?.appendChild(node);
      this.nodes.push(node);
      this.sizes.push({ w: 0, h: 0 });
    }
  }

  /** Call once at the start of a frame, then `put` each label that should show. */
  begin() {
    this.used = 0;
    this.boxes.length = 0;
  }

  put(
    camera: Camera,
    width: number,
    height: number,
    x: number,
    y: number,
    z: number,
    html: string,
    opacity = 1,
    tone = "",
  ) {
    const index = this.used;
    const node = this.nodes[index];
    if (!node) return;
    v.set(x, y, z).project(camera);
    if (v.z > 1 || v.z < -1 || Math.abs(v.x) > 1.1 || Math.abs(v.y) > 1.1)
      return;
    this.used++;
    let px = (v.x * 0.5 + 0.5) * width;
    let py = (-v.y * 0.5 + 0.5) * height;
    const size = this.sizes[index];
    if (node.dataset.html !== html) {
      node.dataset.html = html;
      node.innerHTML = html;
      size.w = 0;
    }
    if (node.dataset.tone !== tone) {
      node.dataset.tone = tone;
      size.w = 0;
    }
    if (this.tidy) {
      if (!size.w) {
        size.w = node.offsetWidth;
        size.h = node.offsetHeight;
      }
      // A caption that would run up under the header hangs below its point instead.
      const under = tone.includes("under") || py - size.h - 12 < frame.labelTop;
      px += tone.includes("left") ? -size.w - 12 : 12;
      py += under ? 12 : -size.h - 12;
      // A caption stays whole: it slides along the edge of the screen rather than being cut by it.
      px = Math.max(8, Math.min(width - size.w - 8, px));
      // Step away from captions already placed, a few times in case of a pile-up.
      for (let pass = 0; pass < 4 && opacity > 0.02; pass++) {
        const hit = this.boxes.find(
          (box) =>
            px < box.x1 + 6 &&
            px + size.w > box.x0 - 6 &&
            py < box.y1 + 4 &&
            py + size.h > box.y0 - 4,
        );
        if (!hit) break;
        py = under ? hit.y1 + 5 : hit.y0 - size.h - 5;
      }
      // One that would run into the sheet of words, or under a card, is left out.
      if (py + size.h > frame.labelBottom) opacity = 0;
      for (const card of frame.labelAvoid)
        if (
          px < card.x1 + 6 &&
          px + size.w > card.x0 - 6 &&
          py < card.y1 + 6 &&
          py + size.h > card.y0 - 6
        )
          opacity = 0;
      if (opacity > 0.02)
        this.boxes.push({ x0: px, y0: py, x1: px + size.w, y1: py + size.h });
    }
    node.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
    node.style.opacity = opacity.toFixed(2);
  }

  /** Hide the labels that were not placed this frame. */
  end() {
    for (let i = this.used; i < this.nodes.length; i++)
      if (this.nodes[i].style.opacity !== "0")
        this.nodes[i].style.opacity = "0";
  }

  dispose() {
    this.nodes.forEach((node) => node.remove());
    this.nodes = [];
  }
}
