import React from "react";
import ReactDOM from "react-dom/client";
import "../client/src/index.css";
import "./bridge";
import App from "../client/src/App.jsx";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
