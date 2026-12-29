import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  CircleGeometry,
  Color,
  InstancedInterleavedBuffer,
  InstancedMesh,
  InterleavedBufferAttribute,
  Matrix4,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  ShaderMaterial,
} from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LabelPool } from "../../world/labels";
import { CORAL, LIME } from "../../world/palette";
import { frame } from "../../world/quality";
import { damp } from "../../world/scroll";
import {
  CAR_FRONT,
  CAR_X,
  perception,
  RANGE,
  sim,
  TRAIL,
  WALKERS,
} from "./sim";

const SEGMENTS = 24; // per person: three short strokes at each of a box's eight corners
const lime = new Color(LIME);
const coral = new Color(CORAL);
const tint = new Color();
const dummy = new Object3D();
const hidden = new Matrix4().makeScale(0, 0, 0);

const fanVertex = /* glsl */ `
  varying vec2 vP;
  void main() {
    vP = position.xy;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const fanFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uTime;
  uniform float uRange;
  varying vec2 vP;
  void main() {
    float r = length(vP);
    float angle = atan(vP.x, vP.y);
    float spread = 0.66;
    float inside = smoothstep(spread, spread - 0.012, abs(angle));
    float edge = smoothstep(0.03, 0.0, abs(abs(angle) - spread + 0.012));
    float rings = smoothstep(0.16, 0.0, abs(mod(r + 5.0, 10.0) - 5.0));
    float ping = exp(-abs(r - mod(uTime * 26.0, uRange + 22.0)) * 0.7);
    float reach = smoothstep(uRange, uRange - 5.0, r) * smoothstep(1.2, 3.5, r);
    float a = inside * reach * (0.008 + rings * 0.13 + ping * 0.11) + edge * reach * 0.22;
    gl_FragColor = vec4(uColor * 1.6, a * uOpacity);
  }
`;

const pathFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uTime;
  uniform float uStop;
  uniform float uLength;
  varying vec2 vP;
  void main() {
    // vP.y runs from 0 at the bumper to uLength ahead; vP.x is metres either side of the lane.
    float ahead = vP.y;
    float side = abs(vP.x);
    float chevron = fract((ahead - side * 0.9) * 0.22 - uTime * 0.9);
    float mark = smoothstep(0.0, 0.08, chevron) * smoothstep(0.34, 0.26, chevron);
    float rail = smoothstep(0.1, 0.0, abs(side - 1.5));
    float limit = min(uStop, uLength);
    float body = smoothstep(limit, limit - 1.5, ahead) * smoothstep(0.0, 1.5, ahead) * smoothstep(1.62, 1.5, side);
    float bar = smoothstep(0.32, 0.0, abs(ahead - uStop)) * smoothstep(1.7, 1.5, side) * step(uStop, uLength);
    float a = body * (0.05 + mark * 0.2 + rail * 0.5) + bar * 0.95;
    gl_FragColor = vec4(uColor * 1.7, a * uOpacity);
  }
`;

/**
 * What the car sees, drawn over the street: a box and a track number on every person
 * in range, the ground they have covered, the sensor's reach, and the path the car
 * plans to take, which turns red and stops short when someone is in the way.
 */
export function Overlay({ strength }: { strength: () => number }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const trails = useRef<InstancedMesh>(null);
  const shown = useRef(0);
  const alarm = useRef(0);

  const lines = useMemo(() => {
    const geometry = new LineSegmentsGeometry();
    const count = WALKERS * SEGMENTS;
    geometry.setPositions(new Float32Array(count * 6));
    geometry.setColors(new Float32Array(count * 6));
    const material = new LineMaterial({
      linewidth: 2,
      vertexColors: true,
      transparent: true,
      depthTest: false,
      blending: AdditiveBlending,
      toneMapped: false,
      fog: false,
    });
    const object = new LineSegments2(geometry, material);
    object.frustumCulled = false;
    object.renderOrder = 8;
    return {
      object,
      material,
      position: (
        geometry.attributes.instanceStart as InterleavedBufferAttribute
      ).data as InstancedInterleavedBuffer,
      color: (
        geometry.attributes.instanceColorStart as InterleavedBufferAttribute
      ).data as InstancedInterleavedBuffer,
    };
  }, []);

  const ground = useMemo(() => {
    const fan = new ShaderMaterial({
      vertexShader: fanVertex,
      fragmentShader: fanFragment,
      uniforms: {
        uColor: { value: new Color(LIME) },
        uOpacity: { value: 0 },
        uTime: { value: 0 },
        uRange: { value: RANGE },
      },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      fog: false,
    });
    const path = new ShaderMaterial({
      vertexShader: fanVertex,
      fragmentShader: pathFragment,
      uniforms: {
        uColor: { value: new Color(LIME) },
        uOpacity: { value: 0 },
        uTime: { value: 0 },
        uStop: { value: 1000 },
        uLength: { value: 44 },
      },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      fog: false,
    });
    // Geometry in the shader's own frame: x across, y ahead of the bumper.
    const fanGeometry = new PlaneGeometry(RANGE * 2, RANGE).translate(
      0,
      RANGE / 2,
      0,
    );
    const pathGeometry = new PlaneGeometry(3.6, 44).translate(0, 22, 0);
    const dot = new CircleGeometry(0.085, 10).rotateX(-Math.PI / 2);
    const dotMaterial = new MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
      fog: false,
    });
    return { fan, path, fanGeometry, pathGeometry, dot, dotMaterial };
  }, []);

  const labels = useMemo(() => new LabelPool("track", 12), []);
  useEffect(() => () => labels.dispose(), [labels]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1);
    const want = perception.get().overlay ? strength() : 0;
    shown.current = damp(shown.current, want, 5, dt);
    const on = shown.current;
    alarm.current = damp(alarm.current, sim.stopAt < 60 ? 1 : 0, 6, dt);

    lines.object.visible = on > 0.01;
    ground.fan.uniforms.uOpacity.value = on;
    ground.fan.uniforms.uTime.value = frame.time;
    ground.path.uniforms.uOpacity.value = on;
    ground.path.uniforms.uTime.value = frame.time;
    ground.path.uniforms.uStop.value =
      sim.stopAt < 60 ? Math.max(0.4, sim.stopAt) : 1000;
    ground.path.uniforms.uColor.value.copy(lime).lerp(coral, alarm.current);

    labels.begin();
    const position = lines.position.array as Float32Array;
    const color = lines.color.array as Float32Array;
    const trail = trails.current;
    let cursor = 0;

    for (let i = 0; i < WALKERS; i++) {
      const w = sim.walkers[i];
      const seen = w.alive ? w.seen * on : 0;
      const base = i * SEGMENTS * 6;
      if (seen < 0.02) {
        position.fill(-1000, base, base + SEGMENTS * 6);
      } else {
        const grow = 0.55 + 0.45 * seen;
        const hx = 0.46 * w.height * grow;
        const hy = 0.96 * w.height;
        const cy = hy + 0.02;
        tint
          .copy(w.hazard ? coral : lime)
          .multiplyScalar((w.hazard ? 2.6 : 1.9) * seen);
        let k = base;
        for (let c = 0; c < 8; c++) {
          const sx = c & 1 ? 1 : -1;
          const sy = c & 2 ? 1 : -1;
          const sz = c & 4 ? 1 : -1;
          const x = w.x + sx * hx;
          const y = cy + sy * hy * grow;
          const z = w.z + sz * hx;
          // One short stroke along each edge that meets at this corner.
          for (let axis = 0; axis < 3; axis++) {
            position[k] = x;
            position[k + 1] = y;
            position[k + 2] = z;
            position[k + 3] = x - (axis === 0 ? sx * hx * 0.56 : 0);
            position[k + 4] = y - (axis === 1 ? sy * hy * 0.3 : 0);
            position[k + 5] = z - (axis === 2 ? sz * hx * 0.56 : 0);
            color[k] = color[k + 3] = tint.r;
            color[k + 1] = color[k + 4] = tint.g;
            color[k + 2] = color[k + 5] = tint.b;
            k += 6;
          }
        }
        if (seen > 0.35) {
          const metres = Math.hypot(w.x - CAR_X, w.z + CAR_FRONT);
          labels.put(
            camera,
            size.width,
            size.height,
            w.x - hx,
            cy + hy + 0.12,
            w.z,
            `<b>PED ${String(w.id).padStart(2, "0")}</b><i>${w.confidence.toFixed(2)} · ${metres.toFixed(0)} m</i>`,
            Math.min(1, (seen - 0.35) * 3),
            w.hazard ? "warn" : "",
          );
        }
      }

      // Where this person has been, as dots on the road that stay where they were left.
      if (trail)
        for (let j = 0; j < TRAIL; j++) {
          if (!w.alive || j >= w.trailCount || seen < 0.02) {
            trail.setMatrixAt(cursor++, hidden);
            continue;
          }
          const fade = (1 - j / TRAIL) * seen;
          dummy.position.set(
            w.trail[j * 2],
            0.035,
            w.trail[j * 2 + 1] + sim.travelled,
          );
          dummy.scale.setScalar(0.6 + fade * 0.6);
          dummy.updateMatrix();
          trail.setMatrixAt(cursor, dummy.matrix);
          trail.setColorAt(
            cursor,
            tint.copy(w.hazard ? coral : lime).multiplyScalar(fade * 1.4),
          );
          cursor++;
        }
    }
    lines.position.needsUpdate = true;
    lines.color.needsUpdate = true;
    if (trail) {
      trail.instanceMatrix.needsUpdate = true;
      if (trail.instanceColor) trail.instanceColor.needsUpdate = true;
    }
    labels.end();
  });

  return (
    <group>
      <primitive object={lines.object} />
      <instancedMesh
        ref={trails}
        args={[ground.dot, ground.dotMaterial, WALKERS * TRAIL]}
        frustumCulled={false}
        renderOrder={6}
      />
      {/* Both planes lie flat: their y axis points up the road, away from the bumper. */}
      <mesh
        geometry={ground.fanGeometry}
        material={ground.fan}
        position={[CAR_X, 0.03, -CAR_FRONT + 0.4]}
        rotation-x={-Math.PI / 2}
        renderOrder={5}
      />
      <mesh
        geometry={ground.pathGeometry}
        material={ground.path}
        position={[CAR_X, 0.04, -CAR_FRONT]}
        rotation-x={-Math.PI / 2}
        renderOrder={5}
      />
    </group>
  );
}
