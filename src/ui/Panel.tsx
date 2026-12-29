import {
  createContext,
  useContext,
  useId,
  useState,
  type ReactNode,
} from "react";

const PanelContext = createContext<{
  open: boolean;
  toggle: () => void;
  id: string;
} | null>(null);

/**
 * A station's words and controls. On a tall, wide screen everything is shown. Where there is
 * less room the long copy folds away so the scene keeps most of the screen and the controls stay
 * in reach: on a laptop-sized window only the note does, behind its own button; on a phone, or in
 * a short window, the paragraph and the note both do, behind one. The stylesheet decides which.
 */
export function Panel({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="panel" data-ui data-open={open}>
      <PanelContext.Provider
        value={{ open, toggle: () => setOpen((value) => !value), id }}
      >
        {children}
      </PanelContext.Provider>
    </div>
  );
}

/** The paragraph that says what the work was, and the button that unfolds it on a small screen. */
export function Lede({ children }: { children: ReactNode }) {
  const panel = useContext(PanelContext);
  return (
    <>
      {panel && (
        <button
          type="button"
          className="more"
          aria-expanded={panel.open}
          aria-controls={panel.id}
          onClick={panel.toggle}
        >
          {panel.open ? "Show less" : "About this work"}
        </button>
      )}
      <p className="lede" id={panel?.id}>
        {children}
      </p>
    </>
  );
}

/**
 * How to play with the scene, and what in it is illustration. It is the first thing to give way
 * when a window is not tall enough for everything.
 */
export function Note({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button
        type="button"
        className="more more--note"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? "Hide the note" : "About this scene"}
      </button>
      <p className="note" id={id} data-open={open}>
        {children}
      </p>
    </>
  );
}

/** The right word for pointing at the scene: "click" with a mouse, "tap" with a finger. */
export function Click() {
  return (
    <>
      <span className="by-mouse">click</span>
      <span className="by-touch">tap</span>
    </>
  );
}
