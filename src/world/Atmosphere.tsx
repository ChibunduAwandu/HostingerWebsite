import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  FogExp2,
  Mesh,
  Points,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
} from "three";
import { GRADES } from "./palette";
import { frame, TIERS, world } from "./quality";
import { mulberry } from "./random";
import { rig } from "./lights";
import { lerp } from "./scroll";
import { useStore } from "./store";

const grades = GRADES.map((g) => ({
  top: new Color(g.top),
  mid: new Color(g.mid),
  horizon: new Color(g.horizon),
  fog: new Color(g.fog),
  density: g.density,
  dawn: g.dawn,
}));

/** The air right now: sky colours, fog and first light, blended along the journey. */
export const air = {
  top: new Color(),
  mid: new Color(),
  horizon: new Color(),
  fog: new Color(),
  density: 0.012,
  dawn: 0,
};

const skylight = new Color("#9db8ff");

function blendAir(t: number) {
  // Each chapter holds its look while you are in it and hands over during the flight out.
  const i = Math.min(grades.length - 2, Math.max(0, Math.floor(t)));
  const local = t - i;
  const u = Math.min(1, Math.max(0, (local - 0.72) / 0.28));
  const a = grades[i];
  const b = grades[i + 1];
  air.top.lerpColors(a.top, b.top, u);
  air.mid.lerpColors(a.mid, b.mid, u);
  air.horizon.lerpColors(a.horizon, b.horizon, u);
  air.fog.lerpColors(a.fog, b.fog, u);
  air.density = lerp(a.density, b.density, u);
  air.dawn = lerp(a.dawn, b.dawn, u);
}

const skyVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww; // always at the far plane
  }
`;
const skyFragment = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uFog;
  uniform float uDawn;
  varying vec3 vDir;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.2, h));
    col = mix(col, uTop, smoothstep(0.1, 0.7, h));
    // First light, low in the direction of travel.
    float sun = max(0.0, dot(d, normalize(vec3(0.0, 0.02, -1.0))));
    col += uDawn * vec3(1.5, 0.62, 0.26) * (pow(sun, 6.0) * 0.3 + pow(sun, 90.0) * 1.1);
    // Below the horizon the sky hands over to the fog on the ground.
    col = mix(col, uFog, smoothstep(0.035, -0.03, h));
    col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
    gl_FragColor = vec4(col, 1.0);
  }
`;

const starVertex = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  uniform float uTime;
  uniform float uScale;
  varying float vAlpha;
  void main() {
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
    float twinkle = 0.72 + 0.28 * sin(uTime * (0.6 + aPhase) + aPhase * 40.0);
    vAlpha = twinkle * smoothstep(0.02, 0.3, normalize(position).y);
    gl_PointSize = aSize * uScale;
  }
`;
const starFragment = /* glsl */ `
  uniform float uOpacity;
  varying float vAlpha;
  void main() {
    float r = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, r);
    gl_FragColor = vec4(vec3(0.82, 0.9, 1.0) * 1.5, a * a * vAlpha * uOpacity);
  }
`;

const groundVertex = /* glsl */ `
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;
const groundFragment = /* glsl */ `
  uniform vec3 uBase;
  uniform vec3 uLine;
  uniform float uLines;
  uniform float uDawn;
  varying vec3 vWorld;
  #include <fog_pars_fragment>
  float grid(vec2 p, float size) {
    vec2 c = p / size;
    vec2 g = abs(fract(c - 0.5) - 0.5) / fwidth(c);
    return 1.0 - min(min(g.x, g.y), 1.0);
  }
  void main() {
    float d = distance(vWorld.xz, cameraPosition.xz);
    float fine = grid(vWorld.xz, 4.0) * smoothstep(90.0, 20.0, d) * 0.45;
    float coarse = grid(vWorld.xz, 20.0) * smoothstep(320.0, 60.0, d);
    vec3 col = uBase + uLine * (fine + coarse) * uLines;
    gl_FragColor = vec4(col, 1.0);
    #include <fog_fragment>
    // At first light the plain shines back at the sun: a long glint toward the horizon.
    vec3 seen = reflect(normalize(vWorld - cameraPosition), vec3(0.0, 1.0, 0.0));
    float glint = max(0.0, dot(seen, normalize(vec3(0.0, 0.02, -1.0))));
    gl_FragColor.rgb += uDawn * vec3(1.5, 0.62, 0.26) * (pow(glint, 40.0) * 0.5 + pow(glint, 600.0) * 0.9);
  }
`;

const dustVertex = /* glsl */ `
  attribute vec3 aSeed;
  uniform float uTime;
  uniform float uSize;
  varying float vAlpha;
  void main() {
    vec3 box = vec3(64.0, 26.0, 64.0);
    vec3 p = aSeed * box;
    p.y += uTime * 0.1 * (0.4 + aSeed.x);
    p.x += sin(uTime * 0.17 + aSeed.z * 31.0) * 0.8;
    p.z += cos(uTime * 0.13 + aSeed.y * 27.0) * 0.8;
    // Wrap the box around the camera, so there is always dust nearby.
    p = mod(p - cameraPosition, box) - box * 0.5 + cameraPosition;
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float d = -mv.z;
    gl_PointSize = uSize * (0.5 + aSeed.y) / max(d, 0.5);
    vAlpha = smoothstep(0.8, 5.0, d) * smoothstep(34.0, 14.0, d) * (0.2 + 0.8 * aSeed.z);
  }
`;
const dustFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;
  void main() {
    float r = length(gl_PointCoord - 0.5);
    gl_FragColor = vec4(uColor, smoothstep(0.5, 0.05, r) * vAlpha * uOpacity);
  }
`;

/** Sky, stars, the endless ground, drifting dust, and the fog that ties them together. */
export function Atmosphere() {
  const scene = useThree((s) => s.scene);
  const tier = useStore(world, (s) => s.tier);
  const sky = useRef<Mesh>(null);
  const stars = useRef<Points>(null);
  const ground = useRef<Mesh>(null);
  const dust = useRef<Points>(null);

  const fog = useMemo(() => new FogExp2(GRADES[0].fog, GRADES[0].density), []);
  useEffect(() => {
    scene.fog = fog;
    scene.background = new Color("#000000");
    return () => {
      scene.fog = null;
    };
  }, [scene, fog]);

  const skyMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: skyVertex,
        fragmentShader: skyFragment,
        uniforms: {
          uTop: { value: air.top },
          uMid: { value: air.mid },
          uHorizon: { value: air.horizon },
          uFog: { value: air.fog },
          uDawn: { value: 0 },
        },
        side: BackSide,
        depthWrite: false,
        depthTest: true,
        fog: false,
      }),
    [],
  );

  const starField = useMemo(() => {
    const random = mulberry(7);
    const count = 1400;
    const position = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const phase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const u = random() * Math.PI * 2;
      const y = 0.03 + random() * 0.97;
      const r = Math.sqrt(1 - y * y);
      position.set(
        [Math.cos(u) * r * 100, y * 100, Math.sin(u) * r * 100],
        i * 3,
      );
      size[i] = 1 + Math.pow(random(), 6) * 3.2;
      phase[i] = random();
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(position, 3));
    geometry.setAttribute("aSize", new BufferAttribute(size, 1));
    geometry.setAttribute("aPhase", new BufferAttribute(phase, 1));
    const material = new ShaderMaterial({
      vertexShader: starVertex,
      fragmentShader: starFragment,
      uniforms: {
        uTime: { value: 0 },
        uScale: { value: 1 },
        uOpacity: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      fog: false,
    });
    return { geometry, material };
  }, []);

  const groundMaterial = useMemo(
    () =>
      new ShaderMaterial({
        vertexShader: groundVertex,
        fragmentShader: groundFragment,
        uniforms: UniformsUtils.merge([
          UniformsLib.fog,
          {
            uBase: { value: new Color("#05070c") },
            uLine: { value: new Color("#2b4a78") },
            uLines: { value: 0.5 },
            uDawn: { value: 0 },
          },
        ]),
        fog: true,
      }),
    [],
  );

  const dustField = useMemo(() => {
    const random = mulberry(19);
    const count = TIERS[tier].dust;
    const seed = new Float32Array(count * 3);
    for (let i = 0; i < seed.length; i++) seed[i] = random();
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new BufferAttribute(new Float32Array(count * 3), 3),
    );
    geometry.setAttribute("aSeed", new BufferAttribute(seed, 3));
    const material = new ShaderMaterial({
      vertexShader: dustVertex,
      fragmentShader: dustFragment,
      uniforms: {
        uTime: { value: 0 },
        uSize: { value: 60 },
        uColor: { value: new Color("#9fc4ff") },
        uOpacity: { value: 0.5 },
      },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      fog: false,
    });
    return { geometry, material };
  }, [tier]);

  useFrame(({ camera, viewport, size }) => {
    blendAir(frame.t);
    fog.color.copy(air.fog);
    fog.density = air.density;
    skyMaterial.uniforms.uDawn.value = air.dawn;
    groundMaterial.uniforms.uDawn.value = air.dawn;
    rig.hemi.intensity = 0.34 + air.dawn * 0.5;
    rig.hemi.color.copy(air.horizon).lerp(skylight, 0.55);
    rig.moon.intensity = 0.5 + air.dawn * 0.7;
    rig.moon.position.set(camera.position.x - 30, 60, camera.position.z - 20);
    rig.moon.target.position.set(camera.position.x, 0, camera.position.z - 30);

    sky.current?.position.copy(camera.position);
    stars.current?.position.copy(camera.position);
    starField.material.uniforms.uTime.value = frame.time;
    starField.material.uniforms.uScale.value =
      viewport.dpr * Math.max(1, size.height / 900);
    starField.material.uniforms.uOpacity.value =
      1 - Math.min(1, air.dawn * 1.4);
    if (ground.current) {
      ground.current.position.x = Math.round(camera.position.x / 20) * 20;
      ground.current.position.z = Math.round(camera.position.z / 20) * 20;
    }
    dustField.material.uniforms.uTime.value = frame.time;
    dustField.material.uniforms.uSize.value =
      34 * viewport.dpr * (size.height / 900);
  });

  return (
    <>
      <mesh
        ref={sky}
        material={skyMaterial}
        frustumCulled={false}
        renderOrder={-10}
      >
        <sphereGeometry args={[100, 32, 16]} />
      </mesh>
      <points
        ref={stars}
        geometry={starField.geometry}
        material={starField.material}
        frustumCulled={false}
        renderOrder={-9}
      />
      <mesh
        ref={ground}
        material={groundMaterial}
        rotation-x={-Math.PI / 2}
        position-y={-0.02}
      >
        <planeGeometry args={[2400, 2400]} />
      </mesh>
      <points
        ref={dust}
        geometry={dustField.geometry}
        material={dustField.material}
        frustumCulled={false}
      />
    </>
  );
}
