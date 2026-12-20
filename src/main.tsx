import React from "react";
import ReactDOM from "react-dom/client";
import { resolveCurrentWindowKind } from "./lib/tauri";
import { BubbleWindow } from "./windows/BubbleWindow";
import { PanelWindow } from "./windows/PanelWindow";
import { SnipOverlayWindow } from "./windows/SnipOverlayWindow";
import "./styles/index.css";

const windowKind = resolveCurrentWindowKind();

function RootWindowRouter() {
  switch (windowKind) {
    case "panel":
      return <PanelWindow />;
    case "snip_overlay":
      return <SnipOverlayWindow />;
    case "bubble":
    default:
      return <BubbleWindow />;
  }
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <RootWindowRouter />
  </React.StrictMode>
);
