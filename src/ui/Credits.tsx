import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { LINKS } from "./chapters";

/** What is real, what is illustration, and whose work the scene builds on. */
export function Credits({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
  }, []);
  // Closing the dialog itself (rather than just removing it) lets the browser hand focus back
  // to the button that opened it; its close event then tells the page, which makes sure of it.
  const close = () => dialog.current?.close();
  return (
    <dialog
      ref={dialog}
      className="credits"
      data-ui
      aria-labelledby="credits-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === dialog.current) close();
      }}
    >
      <div className="credits__body">
        <button
          type="button"
          className="credits__close"
          onClick={close}
          aria-label="Close credits"
        >
          <X size={18} aria-hidden="true" />
        </button>
        <p className="eyebrow">Credits and notes</p>
        <h2 id="credits-title" className="title title--small">
          What is real here, and what is illustration.
        </h2>
        <p>
          The four scenes are illustrations of systems I have worked on. They
          are drawn for this page and are not recordings of Apple, Splunk or
          EcoCAR systems; the street, the gateway and the server hall contain no
          data from those projects. Figures quoted in the text are the ones in
          my résumé.
        </p>

        <h3>Station by station</h3>
        <ul>
          <li>
            <b>Perception.</b> The street is a small simulation written for this
            page. The boxes, confidence scores and track numbers come from that
            simulation, not from a neural network, and it is not the EcoCAR
            vehicle's software.
          </li>
          <li>
            <b>Production AI.</b> The gateway shows the shape of the work, one
            workflow answering both applications and an AI agent. It shows no
            Apple systems, names, traffic or data; the request counts are
            generated here.
          </li>
          <li>
            <b>Resilience.</b> The hall's 48 servers stand in for the 40+ in my
            résumé. The outages, the rerouting and the fix are simulated.
          </li>
          <li>
            <b>Markets.</b> This one is the exception. Its alerts and its Merkle
            proofs come from the example report published in the{" "}
            <a href={LINKS.vigil} target="_blank" rel="noreferrer">
              Vigil repository
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            , and the proof you run is computed in your browser. The skyline is
            an illustration of order-book depth, not the recorded book.
          </li>
        </ul>

        <h3>About Vigil</h3>
        <p>
          Report hashes and Merkle proofs can be registered through a Solidity
          smart contract, giving a tamper-evident record that a command-line
          tool verifies. This example was not anchored on a public chain.
        </p>
        <p>
          Vigil is a personal research prototype built around Optiver's Ready
          Trader Go exchange simulator. It is not affiliated with or endorsed by
          Optiver. The market is simulated; alerts are review signals, not
          determinations of misconduct or regulatory compliance, and the rules
          cited are an engineering cross-reference, not legal advice.
        </p>

        <h3>Assets</h3>
        <ul>
          <li>
            Car: “CarConcept”, © 2024 Darmstadt Graphics Group GmbH, Eric
            Chadwick, from the Khronos glTF Sample Assets,{" "}
            <a href="/licenses/CC-BY-4.0.txt" target="_blank" rel="noreferrer">
              CC BY 4.0
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            . Changed for this page: logos, number plate, cabin and engine
            removed, repainted and compressed. No manufacturer or Khronos
            endorsement is implied.
          </li>
          <li>
            Everything else in the world (street, buildings, people, gateway,
            servers, order book, sky) is generated in code.
          </li>
          <li>Type: Archivo and JetBrains Mono, SIL Open Font License.</li>
          <li>
            Built with three.js, React Three Fiber, drei and postprocessing.
          </li>
        </ul>
        <p>
          <a
            href="/licenses/ASSET-CREDITS.txt"
            target="_blank"
            rel="noreferrer"
          >
            Full asset credits and licences
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </p>
        <p className="credits__small">
          Apple, Splunk, General Motors, Optiver and IMC are named as employers,
          sponsors or competition organisers. This site is not affiliated with
          or endorsed by any of them.
        </p>
      </div>
    </dialog>
  );
}
