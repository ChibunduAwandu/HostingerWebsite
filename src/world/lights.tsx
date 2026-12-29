import { useFrame, useThree } from "@react-three/fiber";
import { useEffect } from "react";
import {
  DirectionalLight,
  HemisphereLight,
  Object3D,
  PointLight,
  SpotLight,
} from "three";
import { frame } from "./quality";

/**
 * One fixed set of lights for the whole world. Changing how many lights a scene has makes
 * the renderer rebuild every lit material, so the stations borrow these instead of adding
 * their own: whichever station the camera is at positions and colours them each frame.
 */
export const rig = {
  hemi: new HemisphereLight("#8fb4ff", "#0a0c14", 0.5),
  moon: new DirectionalLight("#9fc0ff", 0.6),
  points: Array.from({ length: 6 }, () => new PointLight("#ffffff", 0, 30, 2)),
  spots: Array.from({ length: 2 }, () => {
    const spot = new SpotLight("#ffffff", 0, 60, 0.5, 0.7, 1.6);
    spot.target = new Object3D();
    return spot;
  }),
};

/** The chapter whose station currently owns the borrowed lights. */
export const owner = () => Math.max(0, Math.floor(frame.t + 0.05));

export function LightRig() {
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const all = [
      rig.hemi,
      rig.moon,
      rig.moon.target,
      ...rig.points,
      ...rig.spots,
      ...rig.spots.map((s) => s.target),
    ];
    all.forEach((object) => scene.add(object));
    return () => all.forEach((object) => scene.remove(object));
  }, [scene]);

  // Dim everything first; the station that owns the lights sets them again later this frame.
  useFrame(() => {
    for (const light of rig.points) light.intensity = 0;
    for (const light of rig.spots) light.intensity = 0;
  }, -8);
  return null;
}
