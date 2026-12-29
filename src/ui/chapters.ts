/** The journey's chapters, in scroll order. `tall` is the chapter's length in screen heights × 100. */
export const CHAPTERS = [
  { id: "top", label: "Arrival", short: "Start", tall: 170 },
  { id: "perception", label: "Perception", short: "EcoCAR", tall: 300 },
  { id: "platform", label: "Production AI", short: "Apple", tall: 340 },
  { id: "resilience", label: "Resilience", short: "Splunk", tall: 300 },
  { id: "markets", label: "Markets", short: "Vigil", tall: 340 },
  { id: "contact", label: "Contact", short: "Contact", tall: 100 },
] as const;

export const LINKS = {
  resume: "/Chibundu_Awandu_Resume.pdf",
  email: "mailto:chibunduawandu@gmail.com",
  github: "https://github.com/ChibunduAwandu",
  linkedin: "https://www.linkedin.com/in/chibundu-awandu-013a78201/",
  vigil: "https://github.com/ChibunduAwandu/vigil",
};
