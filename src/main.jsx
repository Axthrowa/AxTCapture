import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import "./bridge";
import App from "./App.jsx";
import Overlay from "./shell/Overlay.jsx";
import ErrorBoundary from "./shell/ErrorBoundary.jsx";
import { installDevLog } from "./lib/devlog";

installDevLog();

// Aynı sayfa iki pencerede açılır: ana uygulama ve oyun içi kaplama (#overlay).
const Root = window.location.hash === "#overlay" ? Overlay : App;

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  </React.StrictMode>
);
