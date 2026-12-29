import { useFrame, useThree } from "@react-three/fiber";
import {
  BlendFunction,
  BloomEffect,
  ChromaticAberrationEffect,
  EffectComposer,
  EffectPass,
  NoiseEffect,
  RenderPass,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from "postprocessing";
import { useEffect, useMemo } from "react";
import { HalfFloatType, Vector2 } from "three";
import { TIERS, world } from "./quality";
import { useStore } from "./store";

/** Glow on anything brighter than white, a soft vignette, a trace of grain, filmic tone mapping. */
export function Effects() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const tier = useStore(world, (s) => s.tier);

  const composer = useMemo(() => {
    const settings = TIERS[tier];
    const composer = new EffectComposer(gl, {
      frameBufferType: HalfFloatType,
      multisampling: Math.min(settings.samples, gl.capabilities.maxSamples),
    });
    composer.addPass(new RenderPass(scene, camera));
    const effects = [];
    if (settings.bloom)
      effects.push(
        new BloomEffect({
          mipmapBlur: true,
          luminanceThreshold: 1,
          luminanceSmoothing: 0.18,
          intensity: 0.85,
          radius: 0.78,
          levels: tier === "low" ? 5 : 7,
        }),
      );
    if (tier !== "low")
      effects.push(
        new ChromaticAberrationEffect({
          offset: new Vector2(0.0007, 0.0007),
          radialModulation: true,
          modulationOffset: 0.42,
        }),
      );
    effects.push(new VignetteEffect({ offset: 0.3, darkness: 0.66 }));
    if (settings.grain) {
      // Grain also hides the banding that dark gradients show on 8-bit screens.
      const grain = new NoiseEffect({ blendFunction: BlendFunction.ADD });
      grain.blendMode.opacity.value = 0.016;
      effects.push(grain);
    }
    effects.push(new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }));
    composer.addPass(new EffectPass(camera, ...effects));
    return composer;
  }, [gl, scene, camera, tier]);

  useEffect(() => {
    composer.setSize(size.width, size.height);
  }, [composer, size, dpr]);
  useEffect(() => () => composer.dispose(), [composer]);

  useFrame((_, delta) => composer.render(delta), 1);
  return null;
}
