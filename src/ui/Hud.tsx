import { ArrowUpRight, Info, Pause, Play } from "lucide-react";
import { world } from "../world/quality";
import { goTo } from "../world/scroll";
import { useStore } from "../world/store";
import { CHAPTERS, LINKS } from "./chapters";

/** The fixed frame around the journey: who this is, where you are, and the way out to the résumé. */
export function Hud({
  onCredits,
}: {
  onCredits: (opener: HTMLElement) => void;
}) {
  const chapter = useStore(world, (s) => s.chapter);
  const motion = useStore(world, (s) => s.motion);
  const live = useStore(world, (s) => s.webgl !== "none");

  return (
    <>
      <header className="hud hud--top" data-ui>
        <a
          className="brand"
          href="#top"
          onClick={(event) => {
            event.preventDefault();
            goTo(0, 0);
          }}
        >
          <span className="brand__mark" aria-hidden="true">
            CA
          </span>
          <span className="brand__name">
            Chibundu Awandu
            <small>Software Engineer · Austin, TX</small>
          </span>
        </a>
        {/* On a narrow screen the two switches are drawn as icons; their names stay for
            screen readers. The way out to the résumé is always spelled out. */}
        <div className="hud__tools">
          {live && (
            <button
              type="button"
              className="chip"
              onClick={() => world.set({ motion: !motion })}
            >
              {motion ? (
                <Pause size={14} aria-hidden="true" />
              ) : (
                <Play size={14} aria-hidden="true" />
              )}
              <span className="chip__label">
                {motion ? "Pause motion" : "Play motion"}
              </span>
            </button>
          )}
          <button
            type="button"
            className="chip"
            onClick={(event) => onCredits(event.currentTarget)}
          >
            <Info size={14} aria-hidden="true" />
            <span className="chip__label">Credits</span>
          </button>
          <a
            className="pill pill--solid"
            href={LINKS.resume}
            target="_blank"
            rel="noreferrer"
          >
            Résumé
            <ArrowUpRight size={15} aria-hidden="true" />
            <span className="sr-only"> (PDF, opens in a new tab)</span>
          </a>
        </div>
      </header>

      <nav className="rail" aria-label="Stations" data-ui>
        <ol>
          {CHAPTERS.map((item, index) => (
            <li key={item.id}>
              <a
                href={`#${item.id}`}
                aria-current={chapter === index ? "step" : undefined}
                onClick={(event) => {
                  event.preventDefault();
                  goTo(index, index === 0 ? 0 : 0.42);
                  document
                    .getElementById(`${item.id}-title`)
                    ?.focus({ preventScroll: true });
                }}
              >
                <span className="rail__label">{item.label}</span>
                <span className="rail__number" aria-hidden="true">
                  {String(index).padStart(2, "0")}
                </span>
              </a>
            </li>
          ))}
        </ol>
      </nav>
    </>
  );
}
