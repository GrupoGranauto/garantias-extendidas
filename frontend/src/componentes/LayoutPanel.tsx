import { useEffect, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { NAVEGACION, type Grupo, type Seccion } from "../navegacion";
import BarraLateral, { type PerfilLateral } from "./BarraLateral";
import { IconoMenu } from "./Iconos";

const CLAVE_COLAPSADA = "panel.lateral.colapsada";

function leerColapsada(): boolean {
  try {
    return localStorage.getItem(CLAVE_COLAPSADA) === "1";
  } catch {
    return false; // modo privado o almacenamiento bloqueado
  }
}

type Props = {
  grupos?: Grupo[];
  logo?: string | null;
  logoAlt?: string;
  perfil?: PerfilLateral | null;
  /** Pinta en la barra superior el nombre de la pantalla actual (portal de sucursal). */
  tituloEnBarra?: boolean;
};

/** Sección del menú que corresponde a la ruta: "/" solo cuenta exacta. */
function seccionDeRuta(grupos: Grupo[], pathname: string): Seccion | undefined {
  return grupos
    .flatMap((g) => g.secciones)
    .find((s) => (s.ruta === "/" ? pathname === "/" : s.ruta ? pathname.startsWith(s.ruta) : false));
}

/** Subpantallas que no están en el menú: se muestran como migas bajo su sección. */
function subtitulo(pathname: string): string | null {
  if (pathname === "/plantillas/nueva") return "Nueva plantilla";
  if (/^\/plantillas\/[^/]+\/editar$/.test(pathname)) return "Editar plantilla";
  return null;
}

/**
 * Mismo layout para el panel de plataforma y el portal de sucursal: cambia
 * el menú (`grupos`) y, si se pasa, la marca (`logo`) — el portal usa el
 * logo que la sucursal configuró para su panel, no el de Auto Insights.
 */
export default function LayoutPanel({ grupos, logo, logoAlt, perfil, tituloEnBarra }: Props) {
  const { salir } = useAuth();
  const { pathname } = useLocation();
  const seccion = tituloEnBarra ? seccionDeRuta(grupos ?? NAVEGACION, pathname) : undefined;
  const sub = seccion ? subtitulo(pathname) : null;

  const [colapsada, setColapsada] = useState(leerColapsada);
  const [abiertaMovil, setAbiertaMovil] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(CLAVE_COLAPSADA, colapsada ? "1" : "0");
    } catch {
      // sin persistencia; no afecta el funcionamiento
    }
  }, [colapsada]);

  return (
    <div className={colapsada ? "panel panel-colapsado" : "panel"}>
      <BarraLateral
        colapsada={colapsada}
        abierta={abiertaMovil}
        onNavegar={() => setAbiertaMovil(false)}
        grupos={grupos}
        perfil={perfil}
        onSalir={salir}
        {...(logo ? { logoExpandido: logo, logoAlt } : {})}
      />

      {abiertaMovil && (
        <div className="panel-velo" onClick={() => setAbiertaMovil(false)} aria-hidden="true" />
      )}

      <div className="panel-cuerpo">
        <header className="panel-topbar">
          <button
            type="button"
            className="boton-icono"
            onClick={() => setColapsada((v) => !v)}
            aria-label={colapsada ? "Expandir menú" : "Colapsar menú"}
          >
            <IconoMenu />
          </button>

          <button
            type="button"
            className="boton-icono solo-movil"
            onClick={() => setAbiertaMovil(true)}
            aria-label="Abrir menú"
          >
            <IconoMenu />
          </button>

          {seccion && (
            <h1 className="topbar-titulo">
              {seccion.icono}
              {sub && seccion.ruta ? (
                <span className="topbar-migas">
                  <Link to={seccion.ruta}>{seccion.etiqueta}</Link>
                  <span aria-hidden="true">/</span>
                  <strong>{sub}</strong>
                </span>
              ) : (
                seccion.etiqueta
              )}
            </h1>
          )}
        </header>

        <main className="panel-contenido">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
