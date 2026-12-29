import "@fontsource-variable/archivo/wdth.css";
import "@fontsource-variable/jetbrains-mono/wght.css";
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles/site.css";
import { carBytes } from "./world/carBytes";
import { hasWebGL2 } from "./world/quality";

// The car is most of what a first visit downloads. Asking for it now lets it arrive
// alongside the scene's code instead of after it; the scene reads this same download.
if (hasWebGL2()) carBytes().catch(() => {});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
