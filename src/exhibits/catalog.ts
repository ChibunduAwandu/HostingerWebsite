export type Part = { id: string; name: string; family: string };
export type Exhibit = {
  id: "car";
  name: string;
  subtitle: string;
  category: string;
  story: string;
  connection: string;
  credit: string;
  license: string;
  source: string;
  licenseUrl: string;
  size: string;
  parts: Part[];
};
const part = (id: string, name: string, family: string): Part => ({
  id,
  name,
  family,
});
export const exhibit: Exhibit = {
  id: "car",
  name: "Perception in motion.",
  subtitle: "Concept vehicle",
  category: "VISION / AUTONOMY",
  story:
    "A machine is only as capable as its understanding of the world. Look beneath the surface of this concept vehicle.",
  connection:
    "At EcoCar, I integrated driver-assistance systems with C++ and ROS 2 and developed YOLO-based pedestrian tracking. This public concept model illustrates the domain; it is not the EcoCar vehicle.",
  credit: "Eric Chadwick / Darmstadt Graphics Group",
  license: "CC BY 4.0",
  licenseUrl: "https://creativecommons.org/licenses/by/4.0/",
  source:
    "https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept",
  size: "3.21 MB",
  parts: [
    part("chassis", "Chassis & structural panels", "Structure"),
    part("roof", "Roof panel", "Bodywork"),
    part("windshield", "Windshield & wipers", "Bodywork"),
    part("hood", "Hood & headlights", "Bodywork"),
    part("rear", "Rear body & lighting", "Bodywork"),
    part("door-l", "Left door assembly", "Bodywork"),
    part("door-r", "Right door assembly", "Bodywork"),
    part("engine", "Engine assembly", "Powertrain"),
    part("axles", "Axles", "Powertrain"),
    part("cabin", "Cabin & seats", "Interior"),
    part("controls", "Steering & controls", "Interior"),
    part("wheel-fl", "Front left wheel & brake", "Running gear"),
    part("wheel-fr", "Front right wheel & brake", "Running gear"),
    part("wheel-rl", "Rear left wheel & brake", "Running gear"),
    part("wheel-rr", "Rear right wheel & brake", "Running gear"),
  ],
};

/** Every third-party model the site ships: the exhibit above and the arm in the lab. */
export const modelCredits = [
  {
    title: `${exhibit.subtitle} / ${exhibit.credit}`,
    source: exhibit.source,
    license: exhibit.license,
    licenseUrl: exhibit.licenseUrl,
    changes: "converted, grouped, compressed, and staged.",
  },
  {
    title: "Franka Emika Panda / Franka Emika / MuJoCo Menagerie",
    source:
      "https://github.com/google-deepmind/mujoco_menagerie/tree/main/franka_emika_panda",
    license: "Apache 2.0",
    licenseUrl: "/licenses/franka_emika_panda.txt",
    changes: "converted, compressed, and animated for the lab.",
  },
];

// Use source hierarchy, including unnamed tire meshes beneath their wheel nodes.
export function classifyPart(ancestors: string[]): string {
  const name = ancestors.join(" ");
  if (/WheelFrontL/.test(name)) return "wheel-fl";
  if (/WheelFrontR/.test(name)) return "wheel-fr";
  if (/WheelRearL/.test(name)) return "wheel-rl";
  if (/WheelRearR/.test(name)) return "wheel-rr";
  if (/BodyDoorL/.test(name)) return "door-l";
  if (/BodyDoorR/.test(name)) return "door-r";
  if (/BodyRoofPanel/.test(name)) return "roof";
  if (/BodyWindshield/.test(name)) return "windshield";
  if (/BodyHood/.test(name)) return "hood";
  if (/BodyRearPanels/.test(name)) return "rear";
  if (/Engine/.test(name)) return "engine";
  if (/Axles/.test(name)) return "axles";
  if (/InteriorSteering|InteriorDash|InteriorPedal/.test(name))
    return "controls";
  if (/Interior/.test(ancestors[0])) return "cabin";
  return "chassis";
}
