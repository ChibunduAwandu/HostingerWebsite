import { useSyncExternalStore } from "react";

type Listener = () => void;

/** A minimal store that both the page and the 3D scene (a separate React root) can read. */
export function createStore<T extends object>(initial: T) {
  let state = initial;
  const listeners = new Set<Listener>();
  return {
    get: () => state,
    set(patch: Partial<T> | ((current: T) => Partial<T>)) {
      const next = typeof patch === "function" ? patch(state) : patch;
      let changed = false;
      for (const key in next)
        if (!Object.is(next[key], state[key])) {
          changed = true;
          break;
        }
      if (!changed) return;
      state = { ...state, ...next };
      listeners.forEach((listener) => listener());
    },
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type Store<T extends object> = ReturnType<typeof createStore<T>>;

/** Subscribe to one field (or any value the selector returns by reference). */
export function useStore<T extends object, S>(
  store: Store<T>,
  selector: (state: T) => S,
): S {
  return useSyncExternalStore(
    store.subscribe,
    () => selector(store.get()),
    () => selector(store.get()),
  );
}
