/** Where the car model lives, and one download of it shared by whoever asks. */
export const CAR_URL = "/models/car.glb";

let bytes: Promise<ArrayBuffer> | null = null;

/**
 * The car is most of what a first visit downloads. The page's first script asks for it at
 * once, so it arrives alongside the scene's code instead of after it, and the scene's loader
 * then reads the same download. (A preload link does this in Chrome, but Safari fetches a
 * preloaded file a second time when the loader asks for it.)
 */
export function carBytes(): Promise<ArrayBuffer> {
  bytes ??= fetch(CAR_URL).then((response) => {
    if (!response.ok) throw new Error(`${CAR_URL}: ${response.status}`);
    return response.arrayBuffer();
  });
  return bytes;
}
