import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import {
  BufferAttribute,
  BufferGeometry,
  Camera,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  Plane,
  Scene,
  ShaderMaterial,
  Texture,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
  type ColorRepresentation,
} from "three";
import { world } from "./quality";
import { useStore } from "./store";

/**
 * One reflection for every polished floor in the world. All of them lie on the ground plane
 * (y = 0), so the scene is drawn once from underneath, blurred, and shared: the street, the
 * gateway platform, the server hall and the boulevard all read from the same picture.
 * Nothing is drawn unless a floor that is on screen asks for it that frame.
 */
const targetOptions = {
  minFilter: LinearFilter,
  magFilter: LinearFilter,
  type: HalfFloatType,
};
const sharp = new WebGLRenderTarget(512, 512, targetOptions);
const soft = new WebGLRenderTarget(256, 256, {
  ...targetOptions,
  depthBuffer: false,
});
const scratch = new WebGLRenderTarget(256, 256, {
  ...targetOptions,
  depthBuffer: false,
});

/** A soft copy of the reflection for rough ground: two passes of a separable blur at half size. */
const blur = (() => {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
  );
  geometry.setAttribute(
    "uv",
    new BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2),
  );
  const material = new ShaderMaterial({
    uniforms: {
      tMap: { value: null as Texture | null },
      uStep: { value: new Vector2() },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tMap;
      uniform vec2 uStep;
      varying vec2 vUv;
      void main() {
        vec3 c = texture2D(tMap, vUv).rgb * 0.227027;
        c += texture2D(tMap, vUv + uStep * 1.384615).rgb * 0.316216;
        c += texture2D(tMap, vUv - uStep * 1.384615).rgb * 0.316216;
        c += texture2D(tMap, vUv + uStep * 3.230769).rgb * 0.070270;
        c += texture2D(tMap, vUv - uStep * 3.230769).rgb * 0.070270;
        gl_FragColor = vec4(c, 1.0);
      }
    `,
    depthTest: false,
    depthWrite: false,
  });
  const screen = new Mesh(geometry, material);
  screen.frustumCulled = false;
  const scene = new Scene();
  scene.add(screen);
  const camera = new Camera();
  const pass = (
    gl: WebGLRenderer,
    from: WebGLRenderTarget,
    to: WebGLRenderTarget,
    x: number,
    y: number,
  ) => {
    material.uniforms.tMap.value = from.texture;
    material.uniforms.uStep.value.set(x, y);
    gl.setRenderTarget(to);
    gl.render(scene, camera);
  };
  // Wider down the screen than across: lights smear towards the viewer, as on wet ground.
  return (gl: WebGLRenderer) => {
    pass(gl, sharp, scratch, 0.0022, 0);
    pass(gl, scratch, soft, 0, 0.006);
    pass(gl, soft, scratch, 0.005, 0);
    pass(gl, scratch, soft, 0, 0.014);
    material.uniforms.tMap.value = null;
  };
})();

export const mirror = {
  /** Set by a floor each frame it is in view; cleared once the reflection has been drawn. */
  wanted: false,
  floors: new Set<Object3D>(),
  matrix: new Matrix4(),
};

/** Objects on this layer are drawn for the visitor but left out of reflections. */
export const UNREFLECTED = 1;

export type FloorLook = {
  color: ColorRepresentation;
  roughness?: number;
  metalness?: number;
  roughnessMap?: Texture;
  normalMap?: Texture;
  normalScale?: number;
  envMapIntensity?: number;
  /** How bright the reflection is head-on and at a glancing angle. */
  strength?: number;
  base?: number;
  /** How much rough patches blur the reflection (0 = always sharp). */
  blur?: number;
  /** How much rough patches lose the reflection altogether (0 = none, 1 = fully matte). */
  dry?: number;
  /** How far the surface's bumps push the reflection about. */
  ripple?: number;
};

/**
 * Fine bumps, such as the grain of wet asphalt, are smaller than a pixel a few metres from
 * the camera, and unfiltered they glitter and crawl as the road moves. This widens the
 * highlight by how sharply the surface turns from one pixel to the next, so distant grain
 * becomes a sheen and only the grain at the camera's feet still glints.
 */
const calmHighlights = (fragmentShader: string) =>
  fragmentShader.replace(
    "#include <lights_physical_fragment>",
    /* glsl */ `#include <lights_physical_fragment>
    #ifdef USE_NORMALMAP
    {
      vec3 turnX = dFdx(normal);
      vec3 turnY = dFdy(normal);
      float spread = min(0.5 * (dot(turnX, turnX) + dot(turnY, turnY)), 0.3);
      float rough = material.roughness * material.roughness;
      material.roughness = sqrt(sqrt(min(1.0, rough * rough + spread)));
    }
    #endif`,
  );

class FloorMaterial extends MeshStandardMaterial {
  private look = {
    tMirror: { value: sharp.texture },
    tMirrorSoft: { value: soft.texture },
    uMirrorMatrix: { value: mirror.matrix },
    uMirror: { value: new Vector4(1, 0.06, 1, 0.6) },
    uRipple: { value: 0.012 },
  };

  constructor(look: FloorLook) {
    super({
      color: look.color,
      roughness: look.roughness ?? 1,
      metalness: look.metalness ?? 0,
      envMapIntensity: look.envMapIntensity ?? 0.3,
    });
    if (look.roughnessMap) this.roughnessMap = look.roughnessMap;
    if (look.normalMap) {
      this.normalMap = look.normalMap;
      this.normalScale = new Vector2(
        look.normalScale ?? 0.2,
        look.normalScale ?? 0.2,
      );
    }
    this.look.uMirror.value.set(
      look.strength ?? 1,
      look.base ?? 0.06,
      look.blur ?? 1,
      look.dry ?? 0.6,
    );
    this.look.uRipple.value = look.ripple ?? 0.012;
  }

  onBeforeCompile(
    shader: Parameters<MeshStandardMaterial["onBeforeCompile"]>[0],
  ) {
    Object.assign(shader.uniforms, this.look);
    shader.vertexShader = shader.vertexShader
      .replace(
        "void main() {",
        /* glsl */ `uniform mat4 uMirrorMatrix;
        varying vec4 vMirror;
        void main() {`,
      )
      .replace(
        "#include <project_vertex>",
        /* glsl */ `#include <project_vertex>
        vMirror = uMirrorMatrix * modelMatrix * vec4(transformed, 1.0);`,
      );
    shader.fragmentShader = calmHighlights(shader.fragmentShader)
      .replace(
        "void main() {",
        /* glsl */ `uniform sampler2D tMirror;
        uniform sampler2D tMirrorSoft;
        uniform vec4 uMirror;
        uniform float uRipple;
        varying vec4 vMirror;
        void main() {`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `#include <emissivemap_fragment>
        {
          vec2 mirrorUv = vMirror.xy / vMirror.w;
          #ifdef USE_NORMALMAP
            mirrorUv += (texture2D(normalMap, vNormalMapUv).xy * 2.0 - 1.0) * uRipple;
          #endif
          vec3 crisp = texture2D(tMirror, mirrorUv).rgb;
          vec3 hazy = texture2D(tMirrorSoft, mirrorUv).rgb;
          vec3 seen = mix(crisp, hazy, clamp(roughnessFactor * uMirror.z, 0.0, 1.0));
          // A floor mirrors more at a glancing angle, and wet patches more than dry ones.
          float facing = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
          float glance = uMirror.y + (1.0 - uMirror.y) * pow(1.0 - facing, 3.0);
          float wet = 1.0 - smoothstep(0.3, 0.95, roughnessFactor) * uMirror.w;
          totalEmissiveRadiance += seen * glance * wet * uMirror.x;
        }`,
      );
  }

  customProgramCacheKey() {
    return "floor";
  }
}

function plain(look: FloorLook) {
  const material = new MeshStandardMaterial({
    color: look.color,
    roughness: look.roughness ?? 1,
    metalness: look.metalness ?? 0,
    envMapIntensity: look.envMapIntensity ?? 0.3,
  });
  if (look.roughnessMap) material.roughnessMap = look.roughnessMap;
  if (look.normalMap) {
    material.normalMap = look.normalMap;
    material.normalScale = new Vector2(
      look.normalScale ?? 0.2,
      look.normalScale ?? 0.2,
    );
    material.onBeforeCompile = (shader) => {
      shader.fragmentShader = calmHighlights(shader.fragmentShader);
    };
  }
  return material;
}

/** A polished piece of ground. `when` says whether it is in view this frame. */
export function Floor({
  width,
  depth,
  position,
  when,
  look,
  children,
}: {
  width: number;
  depth: number;
  position: [number, number, number];
  when: () => boolean;
  look: FloorLook;
  children?: React.ReactNode;
}) {
  const mesh = useRef<Mesh>(null);
  const reflecting = useStore(world, (s) => s.tier !== "low");
  // The look is fixed for the life of the floor; only the tier swaps the material.
  const material = useMemo(
    () => (reflecting ? new FloorMaterial(look) : plain(look)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reflecting],
  );
  useEffect(() => () => material.dispose(), [material]);
  // Registered before the first frame is drawn: a floor must never be in its own reflection.
  useLayoutEffect(() => {
    const floor = mesh.current;
    if (!floor) return;
    mirror.floors.add(floor);
    return () => {
      mirror.floors.delete(floor);
    };
  }, []);
  useFrame(() => {
    if (reflecting && when()) mirror.wanted = true;
  });
  return (
    <mesh
      ref={mesh}
      material={material}
      rotation-x={-Math.PI / 2}
      position={position}
    >
      <planeGeometry args={[width, depth]} />
      {children}
    </mesh>
  );
}

const UP = new Vector3(0, 1, 0);
const ORIGIN = new Vector3(0, 0, 0);
const eye = new Vector3();
const ahead = new Vector3();
const rotation = new Matrix4();
const plane = new Plane();
const clip = new Vector4();
const q = new Vector4();
const shown: boolean[] = [];

/** Draws the shared reflection, when one is wanted. */
export function Mirror() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const tier = useStore(world, (s) => s.tier);
  const under = useMemo(() => new PerspectiveCamera(), []);

  useEffect(() => {
    const resolution = tier === "high" ? 1024 : 512;
    sharp.setSize(resolution, resolution);
    soft.setSize(resolution / 2, resolution / 2);
    scratch.setSize(resolution / 2, resolution / 2);
  }, [tier]);

  useEffect(() => {
    camera.layers.enable(UNREFLECTED);
  }, [camera]);

  useFrame(() => {
    const wanted = mirror.wanted;
    mirror.wanted = false;
    if (!wanted || tier === "low") return;
    camera.updateMatrixWorld();
    eye.setFromMatrixPosition(camera.matrixWorld);
    if (eye.y <= 0.05) return;

    // The same camera, mirrored through the ground.
    rotation.extractRotation(camera.matrixWorld);
    ahead.set(0, 0, -1).applyMatrix4(rotation).add(eye);
    under.position.set(eye.x, -eye.y, eye.z);
    under.up.set(0, 1, 0).applyMatrix4(rotation).reflect(UP);
    under.lookAt(ahead.x, -ahead.y, ahead.z);
    under.far = (camera as PerspectiveCamera).far;
    under.updateMatrixWorld();
    under.projectionMatrix.copy(camera.projectionMatrix);
    // A mirrored view is flipped left to right, so an off-centre lens has to be flipped too.
    under.projectionMatrix.elements[8] *= -1;

    mirror.matrix.set(
      0.5,
      0,
      0,
      0.5,
      0,
      0.5,
      0,
      0.5,
      0,
      0,
      0.5,
      0.5,
      0,
      0,
      0,
      1,
    );
    mirror.matrix.multiply(under.projectionMatrix);
    mirror.matrix.multiply(under.matrixWorldInverse);

    // Cut the view off at the ground, so nothing below it is drawn (Lengyel's oblique near plane).
    plane
      .setFromNormalAndCoplanarPoint(UP, ORIGIN)
      .applyMatrix4(under.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const p = under.projectionMatrix.elements;
    q.x = (Math.sign(clip.x) + p[8]) / p[0];
    q.y = (Math.sign(clip.y) + p[9]) / p[5];
    q.z = -1;
    q.w = (1 + p[10]) / p[14];
    clip.multiplyScalar(2 / clip.dot(q));
    p[2] = clip.x;
    p[6] = clip.y;
    p[10] = clip.z + 1;
    p[14] = clip.w;

    // A floor cannot be drawn into the picture it is reading from.
    let i = 0;
    for (const floor of mirror.floors) {
      shown[i++] = floor.visible;
      floor.visible = false;
    }
    const before = gl.getRenderTarget();
    gl.setRenderTarget(sharp);
    gl.clear();
    gl.render(scene, under);
    blur(gl);
    gl.setRenderTarget(before);
    i = 0;
    for (const floor of mirror.floors) floor.visible = shown[i++];
  }, 0.5);

  return null;
}
