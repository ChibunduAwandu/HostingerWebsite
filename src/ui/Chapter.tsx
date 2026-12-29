import type { CSSProperties, ReactNode } from "react";
import { CHAPTERS } from "./chapters";

/**
 * One chapter of the journey: a tall stretch of page whose content stays pinned to the
 * screen while the camera moves through the matching part of the world behind it.
 */
export function Chapter({
  index,
  accent,
  register,
  children,
  className = "",
}: {
  index: number;
  accent: string;
  register: (index: number) => (node: HTMLElement | null) => void;
  children: ReactNode;
  className?: string;
}) {
  const chapter = CHAPTERS[index];
  return (
    <section
      ref={register(index)}
      className={`chapter ${className}`}
      data-chapter={index}
      aria-labelledby={`${chapter.id}-title`}
      style={{ "--tall": chapter.tall, "--accent": accent } as CSSProperties}
    >
      <span id={chapter.id} className="chapter__anchor" />
      <div className="chapter__stick">
        {/* On a wide screen this box does not exist for layout; on a tall one it is the sheet under the scene. */}
        <div className="chapter__sheet">{children}</div>
      </div>
    </section>
  );
}
