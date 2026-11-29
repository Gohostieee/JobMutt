import React from "react";
import ReactDOM from "react-dom/client";
import App from "./jobs/JobsApp";
import "./index.css";
import { isTauri } from "@tauri-apps/api/core";

if (isTauri()) {
  let disposed = false;
  let stopDocuments: (() => void) | undefined;
  void import("./resume/document-bridge").then(({ startDocumentBridge }) => startDocumentBridge()).then((stop) => {
    if (disposed) stop(); else stopDocuments = stop;
  }).catch(console.error);
  import.meta.hot?.dispose(() => { disposed = true; stopDocuments?.(); });
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
