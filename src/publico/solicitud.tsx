import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RequestPage } from "./RequestPage";

/**
 * Página pública aparte del CRM. No importar aquí Firebase, los stores, los servicios ni las
 * rutas: así un visitante no carga ni puede abrir nada privado. Lo comprueba aislamiento.test.ts.
 */
createRoot(document.getElementById("root")!).render(<StrictMode><RequestPage /></StrictMode>);
