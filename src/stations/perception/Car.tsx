import { Billboard } from "@react-three/drei";
import { useFrame, useLoader } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  Color,
  ConeGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  ShaderMaterial,
  Vector3,
} from "three";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import {
  GLTFLoader,
  type GLTF,
} from "three/examples/jsm/loaders/GLTFLoader.js";
import { CAR_URL, carBytes } from "../../world/carBytes";
import { owner, rig } from "../../world/lights";
import { ICE } from "../../world/palette";
import { boot } from "../../world/quality";
import { CAR_X, sim } from "./sim";

const AXLE = new Vector3(1, 0, 0);
const toCamera = new Vector3();
const WHEEL_RADIUS = 0.384;
const HEADLIGHT_X = 0.62;
const HEADLIGHT_Y = 0.66;
const HEADLIGHT_Z = -2.18;

export const beamVertex = /* glsl */ `
  varying float vAlong;
  varying vec3 vNormalView;
  varying vec3 vView;
  void main() {
    vAlong = uv.y;
    #ifdef USE_INSTANCING
      mat4 local = modelViewMatrix * instanceMatrix;
    #else
      mat4 local = modelViewMatrix;
    #endif
    vec4 mv = local * vec4(position, 1.0);
    vNormalView = normalize(mat3(local) * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
export const beamFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uPower;
  varying float vAlong;
  varying vec3 vNormalView;
  varying vec3 vView;
  void main() {
    // Brightest at the lamp, soft at the silhouette, gone before the far end.
    float body = pow(clamp(abs(dot(normalize(vNormalView + vec3(0.0, 0.0, 1e-5)), vView)), 0.0, 1.0), 1.6);
    float along = clamp(vAlong, 0.0, 1.0);
    float fall = pow(along, 1.7) * smoothstep(0.0, 0.12, along);
    gl_FragColor = vec4(uColor * uPower, body * fall);
  }
`;

/** A soft additive cone of light: used for the lamps and for the headlights. */
export const beamMaterial = (color: string, power: number) =>
  new ShaderMaterial({
    vertexShader: beamVertex,
    fragmentShader: beamFragment,
    uniforms: { uColor: { value: new Color(color) }, uPower: { value: power } },
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    fog: false,
  });

/** A glTF loader that reads the download the page's first script has already started. */
class CarLoader extends GLTFLoader {
  constructor() {
    super();
    this.setMeshoptDecoder(MeshoptDecoder);
  }

  override load(
    url: string,
    onLoad: (gltf: GLTF) => void,
    _onProgress?: (event: ProgressEvent) => void,
    onError?: (error: unknown) => void,
  ) {
    carBytes().then((buffer) => {
      // Anything that is not a model (a host's error page sent as a success, say) makes the
      // parser throw; report it like any other failure, so the page falls back to its words.
      try {
        this.parse(
          buffer,
          url.slice(0, url.lastIndexOf("/") + 1),
          onLoad,
          onError as (event: ErrorEvent) => void,
        );
      } catch (error) {
        onError?.(error);
      }
    }, onError);
  }
}

/**
 * The car. The model is the Khronos "CarConcept" sample (CC BY 4.0, see the credits), with
 * its logos, cabin and engine left out by scripts/prepare-assets.mjs. Here it is repainted
 * for the night behind dark glass, its wheels turn with the distance driven and its brake
 * lights answer the controller.
 */
export function Car({ light }: { light: () => number }) {
  const { scene } = useLoader(CarLoader, CAR_URL);
  const body = useRef<Group>(null);
  useEffect(() => {
    boot.car = true;
  }, []);

  const car = useMemo(() => {
    const paint = new MeshPhysicalMaterial({
      color: "#c3cfdd",
      metalness: 0.92,
      roughness: 0.34,
      clearcoat: 1,
      clearcoatRoughness: 0.07,
      envMapIntensity: 1.25,
    });
    const trim = new MeshStandardMaterial({
      color: "#06080b",
      metalness: 0.75,
      roughness: 0.22,
      envMapIntensity: 1.2,
    });
    const glass = new MeshStandardMaterial({
      color: "#03060a",
      metalness: 1,
      roughness: 0.05,
      envMapIntensity: 1.9,
    });
    const head = new MeshBasicMaterial({
      color: new Color(ICE).multiplyScalar(9),
      toneMapped: false,
    });
    const brake = new MeshBasicMaterial({
      color: "#ff1a22",
      toneMapped: false,
    });
    const signal = new MeshBasicMaterial({
      color: new Color("#ff7a1a").multiplyScalar(0.35),
      toneMapped: false,
    });
    const wheels: Object3D[] = [];
    scene.traverse((object) => {
      if (/^Wheel(Front|Rear)[LR]$/.test(object.name)) wheels.push(object);
      const mesh = object as Mesh;
      if (!mesh.isMesh) return;
      const material = mesh.material as MeshStandardMaterial;
      const name = material.name;
      if (name.startsWith("Paint 1")) mesh.material = paint;
      else if (name.startsWith("Paint 2")) mesh.material = trim;
      else if (name === "Glass") mesh.material = glass;
      else if (name === "Headlight") mesh.material = head;
      else if (name === "Brakelight") mesh.material = brake;
      else if (name === "Signallight") mesh.material = signal;
      else if ("envMapIntensity" in material) material.envMapIntensity = 0.9;
    });
    const cone = new ConeGeometry(4.2, 34, 28, 1, true);
    cone.translate(0, -17, 0);
    return {
      wheels,
      brake,
      cone,
      beam: beamMaterial(ICE, 0.2),
      shadow: new ShaderMaterial({
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vec2 p = abs(vUv - 0.5) * 2.0;
            float d = max(p.x, p.y * 0.98);
            float a = smoothstep(1.0, 0.45, d) * smoothstep(1.0, 0.6, length(p * vec2(0.9, 0.8)));
            gl_FragColor = vec4(0.0, 0.0, 0.0, a * 0.86);
          }
        `,
        transparent: true,
        depthWrite: false,
      }),
      glare: new ShaderMaterial({
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uPower;
          varying vec2 vUv;
          void main() {
            vec2 p = (vUv - 0.5) * 2.0;
            float r = length(p);
            float core = exp(-r * r * 26.0);
            float halo = exp(-r * 4.2) * 0.22;
            float streak = exp(-abs(p.y) * 46.0) * exp(-abs(p.x) * 2.6) * 0.55;
            float a = (core + halo + streak) * smoothstep(1.0, 0.7, r);
            gl_FragColor = vec4(vec3(0.78, 0.9, 1.0) * uPower, a);
          }
        `,
        uniforms: { uPower: { value: 0 } },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        fog: false,
      }),
      tail: new ShaderMaterial({
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uPower;
          varying vec2 vUv;
          void main() {
            vec2 p = (vUv - 0.5) * 2.0;
            float a = pow(max(0.0, 1.0 - length(p)), 2.0);
            gl_FragColor = vec4(vec3(1.0, 0.08, 0.1) * uPower, a);
          }
        `,
        uniforms: { uPower: { value: 0.3 } },
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        fog: false,
      }),
    };
  }, [scene]);

  useFrame(({ camera }) => {
    // How squarely the headlights face the lens: 1 head-on, 0 from the side or behind.
    toCamera.set(
      camera.position.x - CAR_X,
      camera.position.y - HEADLIGHT_Y,
      camera.position.z - HEADLIGHT_Z,
    );
    const facing = Math.max(0, -toCamera.normalize().z);
    car.glare.uniforms.uPower.value = Math.pow(facing, 2.5) * 2.1;
    const spin = sim.travelled / WHEEL_RADIUS;
    for (const wheel of car.wheels)
      wheel.quaternion.setFromAxisAngle(AXLE, spin);
    car.brake.color.setRGB(1, 0.07, 0.1).multiplyScalar(1.5 + sim.braking * 9);
    car.tail.uniforms.uPower.value = 0.25 + sim.braking * 1.5;
    if (body.current) {
      // The nose dips a little under braking, and the body is never perfectly still.
      const pace = sim.speed / 11;
      body.current.rotation.x = -0.014 * sim.braking * (0.3 + pace);
      body.current.position.y = Math.sin(sim.travelled * 0.9) * 0.006 * pace;
    }
    if (owner() <= 1) {
      const power = light();
      rig.spots.forEach((spot, i) => {
        const side = i === 0 ? -1 : 1;
        spot.position.set(
          CAR_X + side * HEADLIGHT_X,
          HEADLIGHT_Y + 0.1,
          HEADLIGHT_Z,
        );
        spot.target.position.set(CAR_X + side * 1.1, -0.6, -36);
        spot.color.set(ICE);
        spot.angle = 0.36;
        spot.penumbra = 0.85;
        spot.distance = 80;
        spot.decay = 1.5;
        spot.intensity = 520 * power;
      });
    }
  });

  return (
    <group position={[CAR_X, 0, 0]}>
      <group ref={body} rotation-y={Math.PI}>
        <primitive object={scene} />
      </group>
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          geometry={car.cone}
          material={car.beam}
          position={[side * HEADLIGHT_X, HEADLIGHT_Y, HEADLIGHT_Z]}
          rotation={[Math.PI / 2 - 0.04, 0, side * -0.02]}
          renderOrder={4}
          frustumCulled={false}
        />
      ))}
      {[-1, 1].map((side) => (
        <Billboard
          key={side}
          position={[side * HEADLIGHT_X, HEADLIGHT_Y, HEADLIGHT_Z - 0.12]}
        >
          <mesh material={car.glare} renderOrder={9}>
            <planeGeometry args={[4.4, 4.4]} />
          </mesh>
        </Billboard>
      ))}
      <mesh
        material={car.shadow}
        rotation-x={-Math.PI / 2}
        position={[0, 0.02, 0.2]}
        renderOrder={1}
      >
        <planeGeometry args={[3.5, 6]} />
      </mesh>
      <mesh
        material={car.tail}
        rotation-x={-Math.PI / 2}
        position={[0, 0.03, 3.6]}
        renderOrder={2}
      >
        <planeGeometry args={[5.5, 5]} />
      </mesh>
    </group>
  );
}

useLoader.preload(CarLoader, CAR_URL);
