import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";
import "./estilos/auth.css";
import "./estilos/panel.css";
import "./estilos/formulario.css";
import "./estilos/sucursales.css";
import "./estilos/portal/inicio.css";
import "./estilos/portal/chat.css";
import "./estilos/portal/base-datos.css";
import "./estilos/portal/tareas.css";
import "./estilos/portal/reportes.css";
import "./estilos/portal/automatizaciones.css";
import "./estilos/portal/equipo.css";
import "./estilos/portal/plantillas.css";
import "./estilos/portal/ficha.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
