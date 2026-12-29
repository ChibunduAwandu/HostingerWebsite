import { ArrowDown, ArrowUpRight, Github, Linkedin, Mail } from "lucide-react";
import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { MarketPanel } from "./stations/markets/MarketPanel";
import { PerceptionPanel } from "./stations/perception/PerceptionPanel";
import { PlatformPanel } from "./stations/platform/PlatformPanel";
import { ResiliencePanel } from "./stations/resilience/ResiliencePanel";
import { Chapter } from "./ui/Chapter";
import { CHAPTERS, LINKS } from "./ui/chapters";
import { Credits } from "./ui/Credits";
import { Hint } from "./ui/Hint";
import { useRaf } from "./ui/hooks";
import { Hud } from "./ui/Hud";
import { Intro } from "./ui/Intro";
import { AMBER, CYAN, ICE, LIME, MINT, VIOLET } from "./world/palette";
import { frame, hasWebGL2, world } from "./world/quality";
import { clamp01, goTo, smooth, watchChapters } from "./world/scroll";
import { useStore } from "./world/store";

const World = lazy(() => import("./world/World"));

/** If the 3D scene fails for any reason, the page carries on without it. */
class SceneBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    world.set({ webgl: "none" });
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export default function App() {
  const chapters = useRef<HTMLElement[]>([]);
  const [credits, setCredits] = useState(false);
  // Safari does not focus a button that is clicked with the mouse, so a dialog cannot hand
  // focus back by itself there: the page remembers what opened the credits.
  const creditsOpener = useRef<HTMLElement | null>(null);
  const webgl = useStore(world, (s) => s.webgl);

  const register = useCallback(
    (index: number) => (node: HTMLElement | null) => {
      if (node) chapters.current[index] = node;
    },
    [],
  );

  useEffect(() => {
    if (!hasWebGL2()) world.set({ webgl: "none" });
    const stop = watchChapters(chapters.current);

    // Panels, controls and (on an upright screen) the whole sheet under the scene.
    const overUi = (event: PointerEvent) =>
      Boolean(
        (event.target as Element | null)?.closest?.(
          "[data-ui], .chapter__sheet",
        ),
      );
    const move = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      frame.px = (event.clientX / window.innerWidth) * 2 - 1;
      frame.py = (event.clientY / window.innerHeight) * 2 - 1;
      frame.overUi = overUi(event);
    };
    const down = (event: PointerEvent) => {
      frame.overUi = overUi(event);
    };
    // Tabbing into a chapter that is off screen brings it into view.
    const focus = (event: FocusEvent) => {
      const chapter = (event.target as Element | null)?.closest?.(
        "[data-chapter]",
      );
      if (!chapter) return;
      const index = Number((chapter as HTMLElement).dataset.chapter);
      if (Math.abs(frame.target - (index + 0.42)) > 0.3 && index !== 0)
        goTo(index);
    };
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    const reduced = () => world.set({ motion: !reduce.matches });
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", down, {
      passive: true,
      capture: true,
    });
    document.addEventListener("focusin", focus);
    reduce.addEventListener("change", reduced);
    return () => {
      stop();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerdown", down, { capture: true });
      document.removeEventListener("focusin", focus);
      reduce.removeEventListener("change", reduced);
    };
  }, []);

  // Each chapter's content fades in once the camera has arrived and out as it leaves.
  const sheetTop = useRef("");
  const lines = useMemo(() => document.createRange(), []);
  useRaf(() => {
    const live = world.get().webgl !== "none";
    const t = live ? frame.t : frame.target;
    // On an upright screen the scene's captions keep to the space between the header and the
    // sheet of words.
    let top = "100vh";
    // (Everywhere they stay below the header, which carries the page's own controls.)
    frame.labelTop = 76;
    frame.labelBottom = Infinity;
    const current =
      chapters.current[
        Math.min(CHAPTERS.length - 1, Math.max(0, Math.floor(t + 0.08)))
      ];
    const shown = current?.hasAttribute("data-live") ? current : null;
    if (window.innerWidth / window.innerHeight < 1.2) {
      const sheet = shown?.querySelector(".chapter__sheet");
      if (sheet) {
        const edge = Math.round(sheet.getBoundingClientRect().top);
        top = `${edge}px`;
        frame.labelBottom = edge + 8;
      }
    }
    // What lies over the scene: a caption never shows half hidden behind a card, or tangled in
    // the station's own words (each line of the title, and the blocks under it).
    let cards = 0;
    const avoid = (rect: DOMRect) => {
      if (!rect.width) return;
      const box = (frame.labelAvoid[cards++] ??= {
        x0: 0,
        y0: 0,
        x1: 0,
        y1: 0,
      });
      box.x0 = rect.left;
      box.y0 = rect.top;
      box.x1 = rect.right;
      box.y1 = rect.bottom;
    };
    if (shown) {
      for (const card of shown.querySelectorAll(".evidence, .telemetry"))
        avoid(card.getBoundingClientRect());
      for (const heading of shown.querySelectorAll(
        ".panel .eyebrow, .panel .title",
      )) {
        lines.selectNodeContents(heading);
        for (const line of lines.getClientRects()) avoid(line);
      }
      for (const block of shown.querySelectorAll(
        ".panel .lede, .panel .readouts, .panel .actions, .panel .note",
      ))
        avoid(block.getBoundingClientRect());
    }
    frame.labelAvoid.length = cards;
    if (sheetTop.current !== top) {
      sheetTop.current = top;
      document.documentElement.style.setProperty("--sheet-top", top);
    }
    chapters.current.forEach((node, index) => {
      const local = t - index;
      let show: number;
      if (index === 0) show = smooth((0.42 - local) / 0.3);
      else if (index === CHAPTERS.length - 1)
        show = smooth((local + 0.22) / 0.2);
      else
        show = Math.min(
          smooth((local - 0.02) / 0.12),
          smooth((0.86 - local) / 0.1),
        );
      show = clamp01(show);
      const text = show.toFixed(3);
      if (node.dataset.show !== text) {
        node.dataset.show = text;
        node.style.setProperty("--show", text);
        node.toggleAttribute("data-live", show > 0.5);
      }
    });
  });

  return (
    <>
      <a className="skip" href="#content">
        Skip to content
      </a>
      <div className={`stage stage--${webgl}`} aria-hidden="true">
        {webgl !== "none" && (
          <SceneBoundary>
            <Suspense fallback={null}>
              <World />
            </Suspense>
          </SceneBoundary>
        )}
        <div id="labels" />
      </div>

      <Hud
        onCredits={(opener) => {
          creditsOpener.current = opener;
          setCredits(true);
        }}
      />

      <main id="content">
        <Chapter
          index={0}
          accent={ICE}
          register={register}
          className="chapter--arrival"
        >
          <div className="hero">
            <p className="eyebrow">Software Engineer at Apple · Austin, TX</p>
            <h1 id="top-title" className="hero__name" tabIndex={-1}>
              <span>Chibundu</span>
              <span>Awandu</span>
            </h1>
            <p className="hero__lede">
              I build backend systems for AI products. This is a drive through
              four systems I have worked on. Each one is running, and each one
              answers back.
            </p>
            <div className="actions" data-ui>
              <button
                type="button"
                className="btn btn--on"
                onClick={() => goTo(1)}
              >
                Start the drive
                <ArrowDown size={15} aria-hidden="true" />
              </button>
              <a
                className="btn"
                href={LINKS.resume}
                target="_blank"
                rel="noreferrer"
              >
                Skip to the résumé
                <ArrowUpRight size={15} aria-hidden="true" />
                <span className="sr-only"> (PDF, opens in a new tab)</span>
              </a>
            </div>
          </div>
          <p className="cue" aria-hidden="true">
            Scroll
          </p>
        </Chapter>

        <Chapter
          index={1}
          accent={LIME}
          register={register}
          className="chapter--station"
        >
          <PerceptionPanel />
        </Chapter>

        <Chapter
          index={2}
          accent={VIOLET}
          register={register}
          className="chapter--station"
        >
          <PlatformPanel />
        </Chapter>

        <Chapter
          index={3}
          accent={MINT}
          register={register}
          className="chapter--station"
        >
          <ResiliencePanel />
        </Chapter>

        <Chapter
          index={4}
          accent={CYAN}
          register={register}
          className="chapter--station"
        >
          <MarketPanel />
        </Chapter>

        <Chapter
          index={5}
          accent={AMBER}
          register={register}
          className="chapter--contact"
        >
          <div className="outro" data-ui>
            <p className="eyebrow">First light</p>
            <h2
              id="contact-title"
              className="hero__name hero__name--outro"
              tabIndex={-1}
            >
              <span>Let's talk</span>
              <span>engineering.</span>
            </h2>
            <div className="actions">
              <a className="btn btn--on" href={LINKS.email}>
                <Mail size={15} aria-hidden="true" />
                Email me
              </a>
              <a
                className="btn"
                href={LINKS.resume}
                target="_blank"
                rel="noreferrer"
              >
                Résumé
                <ArrowUpRight size={15} aria-hidden="true" />
                <span className="sr-only"> (PDF, opens in a new tab)</span>
              </a>
              <a
                className="btn"
                href={LINKS.github}
                target="_blank"
                rel="noreferrer"
              >
                <Github size={15} aria-hidden="true" />
                GitHub
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
              <a
                className="btn"
                href={LINKS.linkedin}
                target="_blank"
                rel="noreferrer"
              >
                <Linkedin size={15} aria-hidden="true" />
                LinkedIn
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </div>
            <dl className="facts">
              <div>
                <dt>Education</dt>
                <dd>
                  B.S. Computer Engineering, Bethune-Cookman University. Summa
                  Cum Laude, 4.0 GPA.
                </dd>
              </div>
              <div>
                <dt>Trading competitions</dt>
                <dd>
                  Optiver Ready Trader Go (2023) and IMC Prosperity (2023,
                  2025), as a participant.
                </dd>
              </div>
            </dl>
          </div>
        </Chapter>
      </main>

      <Hint />
      <Intro />
      {credits && (
        <Credits
          onClose={() => {
            setCredits(false);
            creditsOpener.current?.focus();
          }}
        />
      )}
    </>
  );
}
