import React from "react";
import ReactDOM from "react-dom/client";
import "../client/src/index.css";
import "./bridge";
import App from "../client/src/App.jsx";
import Overlay from "../client/src/shell/Overlay.jsx";

// Aynı sayfa iki pencerede açılır: ana uygulama ve oyun içi kaplama (#overlay).
const Root = window.location.hash === "#overlay" ? Overlay : App;

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
