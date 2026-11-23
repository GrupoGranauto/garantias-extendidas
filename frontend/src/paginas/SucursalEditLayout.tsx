import { useEffect, useState } from "react";
import { Link, Outlet, useOutletContext, useParams } from "react-router-dom";
import PestanasSucursal from "../componentes/PestanasSucursal";
import Alerta from "../componentes/Alerta";
import Cargador from "../componentes/Cargador";
import { IconoExterno } from "../componentes/Iconos";
import { apiFetch } from "../lib/api";

export type SucursalDetalle = {
  id: string;
  subdominio: string;
  nombre: string;
  color: string;
  activa: boolean;
  login_google: boolean;
  mensaje_cerrado: string | null;
  logo_url: string | null;
  logo_panel_url: string | null;
  imagen_acceso_url: string | null;
};

type Contexto = { sucursal: SucursalDetalle; recargar: () => void };

const DOMINIO = "ge.autoinsights.mx";

/** Cada pestaña (General / WhatsApp / Base de datos) lee la sucursal ya cargada de aquí. */
export function useSucursal(): Contexto {
  return useOutletContext<Contexto>();
}

/**
 * Cabecera + pestañas que NO se desmontan al cambiar de pestaña: solo el
 * <Outlet> (el contenido de cada pestaña) cambia. Así no hay parpadeo de
 * "Cargando…" tapando todo cada vez que se navega entre General/WhatsApp/BD.
 */
export default function SucursalEditLayout() {
  const { id } = useParams<{ id: string }>();
  const [sucursal, setSucursal] = useState<SucursalDetalle | null>(null);
  const [error, setError] = useState<string | null>(null);

  function cargar() {
    if (!id) return;
    apiFetch<SucursalDetalle>(`/api/admin/sucursales/${id}`)
      .then(setSucursal)
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudo cargar la sucursal."));
  }

  useEffect(cargar, [id]);

  const url = sucursal ? `https://${sucursal.subdominio}.${DOMINIO}` : "";

  return (
    <div className="pagina-formulario suc">
      <nav className="migas" aria-label="Ruta">
        <Link to="/sucursales">Sucursales</Link>
        <span aria-hidden="true">/</span>
        <span>{sucursal?.nombre ?? "Editar"}</span>
      </nav>

      <header className="suc-identidad">
        {sucursal ? (
          <>
            <span className="suc-identidad-logo">
              {sucursal.logo_url ? (
                <img src={sucursal.logo_url} alt="" />
              ) : (
                <span style={{ background: sucursal.color }} />
              )}
            </span>
            <div className="suc-identidad-datos">
              <h1>{sucursal.nombre}</h1>
              <div className="suc-identidad-meta">
                <span className={`pastilla pastilla-punto ${sucursal.activa ? "pastilla-bien" : "pastilla-neutral"}`}>
                  {sucursal.activa ? "Activa" : "Inactiva"}
                </span>
                <a href={url} target="_blank" rel="noreferrer" className="suc-enlace-portal">
                  {sucursal.subdominio}.{DOMINIO}
                  <IconoExterno />
                </a>
                <span>{sucursal.login_google ? "Acceso con correo y Google" : "Acceso solo con correo"}</span>
              </div>
            </div>
            <div className="pagina-acciones">
              <a href={url} target="_blank" rel="noreferrer" className="boton-secundario-claro">
                Abrir portal
                <IconoExterno />
              </a>
            </div>
          </>
        ) : (
          <h1 className="suc-identidad-cargando">{error ? "Editar sucursal" : "Cargando sucursal…"}</h1>
        )}
      </header>

      {id && <PestanasSucursal id={id} />}

      {error && (
        <div className="aviso-formulario">
          <Alerta tipo="error">{error}</Alerta>
        </div>
      )}

      {sucursal ? (
        <Outlet context={{ sucursal, recargar: cargar } satisfies Contexto} />
      ) : (
        !error && <Cargador />
      )}
    </div>
  );
}
