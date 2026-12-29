import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import {
  CapsuleGeometry,
  Color,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
} from "three";
import { sim, WALKERS } from "./sim";

/**
 * The people on the street. Each is a jointed figure (head, torso, two arms, two legs)
 * posed every frame from a simple walking cycle, and all of them are drawn in three
 * draw calls. There is no model file: the figures are built from capsules and spheres.
 */

const LIMBS = 10; // per person: 2 × (upper arm, forearm, thigh, shin, foot)
const TONES = ["#b9c2d0", "#8f9db5", "#c9b79c", "#9a7f86", "#7f9c98"].map(
  (hex) => new Color(hex),
);

const Y = new Vector3(0, 1, 0);
const from = new Vector3();
const to = new Vector3();
const dir = new Vector3();
const mid = new Vector3();
const quat = new Quaternion();
const scale = new Vector3();
const matrix = new Matrix4();
const fwd = new Vector3();
const side = new Vector3();
const upv = new Vector3();
const tint = new Color();
const hidden = new Matrix4().makeScale(0, 0, 0);

export function People() {
  const heads = useRef<InstancedMesh>(null);
  const torsos = useRef<InstancedMesh>(null);
  const limbs = useRef<InstancedMesh>(null);

  const { sphere, capsule, material } = useMemo(() => {
    const material = new MeshStandardMaterial({
      roughness: 0.82,
      metalness: 0,
    });
    // Nobody looms into the lens: a figure the camera comes right up to, as it can while it
    // swings round over the pavement, dissolves instead (a dither, so nothing needs sorting).
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <clipping_planes_fragment>",
        /* glsl */ `#include <clipping_planes_fragment>
        float nearness = smoothstep(2.4, 4.2, length(vViewPosition));
        if (nearness < fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))))
          discard;`,
      );
    };
    return {
      sphere: new SphereGeometry(0.5, 14, 10),
      // A unit capsule, two units tall and one across; stretched per limb.
      capsule: new CapsuleGeometry(0.5, 1, 4, 10),
      material,
    };
  }, []);

  useFrame(() => {
    const h = heads.current;
    const t = torsos.current;
    const l = limbs.current;
    if (!h || !t || !l) return;

    for (let i = 0; i < WALKERS; i++) {
      const w = sim.walkers[i];
      if (!w.alive) {
        h.setMatrixAt(i, hidden);
        t.setMatrixAt(i, hidden);
        for (let k = 0; k < LIMBS; k++) l.setMatrixAt(i * LIMBS + k, hidden);
        continue;
      }
      const s = w.height;
      const speed = w.wait > 0 ? 0 : Math.hypot(w.vx, w.vz);
      const stride = Math.min(1, speed / 1.2);
      const heading =
        speed > 0.01
          ? Math.atan2(w.vx, w.vz)
          : w.vx >= 0
            ? Math.PI / 2
            : -Math.PI / 2;
      fwd.set(Math.sin(heading), 0, Math.cos(heading));
      side.set(Math.cos(heading), 0, -Math.sin(heading));
      const bob = Math.abs(Math.sin(w.gait)) * 0.035 * stride * s;
      const hip = 0.92 * s + bob - 0.02 * stride;
      const lean = 0.06 * stride;

      // Local point (across, up, forward) → world.
      const place = (
        out: Vector3,
        across: number,
        up: number,
        forward: number,
      ) =>
        out.set(
          w.x + side.x * across + fwd.x * forward,
          up,
          w.z + side.z * across + fwd.z * forward,
        );
      // A rounded limb between two points.
      const limb = (index: number, thickness: number) => {
        dir.subVectors(to, from);
        const length = dir.length();
        mid.addVectors(from, to).multiplyScalar(0.5);
        quat.setFromUnitVectors(Y, dir.normalize());
        scale.set(thickness, (length + thickness * 0.7) / 2, thickness);
        l.setMatrixAt(index, matrix.compose(mid, quat, scale));
      };

      tint.copy(TONES[w.tone]);
      // Torso: wider than it is deep, leaning slightly into the walk.
      upv.set(fwd.x * lean, 1, fwd.z * lean).normalize();
      matrix.makeBasis(side, upv, fwd);
      quat.setFromRotationMatrix(matrix);
      place(mid, 0, hip + 0.29 * s, lean * 0.29);
      scale.set(0.37 * s, 0.33 * s, 0.22 * s);
      t.setMatrixAt(i, matrix.compose(mid, quat, scale));
      t.setColorAt(i, tint);

      place(mid, 0, hip + 0.72 * s, lean * 0.7 + 0.01);
      scale.set(0.2 * s, 0.235 * s, 0.215 * s);
      h.setMatrixAt(i, matrix.compose(mid, quat, scale));
      h.setColorAt(i, tint);

      for (let leg = 0; leg < 2; leg++) {
        const sign = leg === 0 ? -1 : 1;
        const phase = w.gait + (leg === 0 ? 0 : Math.PI);
        const swing = Math.sin(phase) * 0.52 * stride;
        const knee = (0.12 + 0.78 * Math.max(0, Math.cos(phase))) * stride;
        const base = i * LIMBS + leg * 5;

        // Leg: hip → knee → ankle → toe.
        place(from, sign * 0.095 * s, hip, 0);
        place(
          to,
          sign * 0.095 * s,
          hip - Math.cos(swing) * 0.44 * s,
          Math.sin(swing) * 0.44 * s,
        );
        limb(base, 0.155 * s);
        const kx = Math.sin(swing) * 0.44 * s;
        const ky = hip - Math.cos(swing) * 0.44 * s;
        const shin = swing - knee;
        const ax = kx + Math.sin(shin) * 0.44 * s;
        const ay = Math.max(0.07 * s, ky - Math.cos(shin) * 0.44 * s);
        place(from, sign * 0.095 * s, ky, kx);
        place(to, sign * 0.095 * s, ay, ax);
        limb(base + 1, 0.125 * s);
        place(from, sign * 0.095 * s, ay - 0.02 * s, ax - 0.03 * s);
        place(
          to,
          sign * 0.095 * s,
          Math.max(0.045 * s, ay - 0.045 * s),
          ax + 0.16 * s,
        );
        limb(base + 2, 0.095 * s);

        // Arm: shoulder → elbow → wrist, swinging against the leg on the same side.
        const reach = -Math.sin(phase) * 0.46 * stride;
        const bend = 0.22 + 0.3 * Math.max(0, -Math.sin(phase)) * stride;
        const shoulder = hip + 0.5 * s;
        place(from, sign * 0.215 * s, shoulder, lean * 0.5);
        const ex = lean * 0.5 + Math.sin(reach) * 0.29 * s;
        const ey = shoulder - Math.cos(reach) * 0.29 * s;
        place(to, sign * 0.225 * s, ey, ex);
        limb(base + 3, 0.105 * s);
        place(from, sign * 0.225 * s, ey, ex);
        place(
          to,
          sign * 0.215 * s,
          ey - Math.cos(reach + bend) * 0.27 * s,
          ex + Math.sin(reach + bend) * 0.27 * s,
        );
        limb(base + 4, 0.09 * s);

        // Trousers a shade darker than the coat.
        tint.copy(TONES[w.tone]).multiplyScalar(0.42);
        l.setColorAt(base, tint);
        l.setColorAt(base + 1, tint);
        l.setColorAt(base + 2, tint.multiplyScalar(0.5));
        tint.copy(TONES[w.tone]);
        l.setColorAt(base + 3, tint);
        l.setColorAt(base + 4, tint);
      }
    }
    h.instanceMatrix.needsUpdate = true;
    t.instanceMatrix.needsUpdate = true;
    l.instanceMatrix.needsUpdate = true;
    if (h.instanceColor) h.instanceColor.needsUpdate = true;
    if (t.instanceColor) t.instanceColor.needsUpdate = true;
    if (l.instanceColor) l.instanceColor.needsUpdate = true;
  });

  return (
    <>
      <instancedMesh
        ref={heads}
        args={[sphere, material, WALKERS]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={torsos}
        args={[capsule, material, WALKERS]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={limbs}
        args={[capsule, material, WALKERS * LIMBS]}
        frustumCulled={false}
      />
    </>
  );
}
