import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Interruptor from "../componentes/Interruptor";
import Alerta from "../componentes/Alerta";
import Cargador from "../componentes/Cargador";
import ModalConfirmar from "../componentes/ModalConfirmar";
import { IconoBuscar, IconoExterno, IconoGrupos, IconoMas, IconoRecargar, IconoXMarca } from "../componentes/Iconos";
import { apiFetch } from "../lib/api";

type Sucursal = {
  id: string;
  subdominio: string;
  nombre: string;
  color: string;
  logo_url: string | null;
  activa: boolean;
  login_google: boolean;
  creado_en: string;
};

type Diagnostico = {
  host: string;
  dns: { resuelve: boolean };
  https: { responde: boolean };
  listo: boolean;
};

type Filtro = "todas" | "activas" | "inactivas";

const DOMINIO = "ge.autoinsights.mx";

export default function SucursalesListado() {
  const [sucursales, setSucursales] = useState<Sucursal[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cambiando, setCambiando] = useState<string | null>(null);
  const [diagnosticos, setDiagnosticos] = useState<Record<string, Diagnostico | "cargando" | "error">>(
    {},
  );
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [porDesactivar, setPorDesactivar] = useState<Sucursal | null>(null);

  function cargar() {
    apiFetch<{ sucursales: Sucursal[] }>("/api/admin/sucursales")
      .then((r) => setSucursales(r.sucursales))
      .catch((e: Error) => setError(e.message));
  }

  useEffect(cargar, []);

  async function alternarActiva(sucursal: Sucursal) {
    const nuevoValor = !sucursal.activa;
    setCambiando(sucursal.id);

    // Optimista: se ve el cambio de inmediato, se revierte si falla
    setSucursales((previas) =>
      previas?.map((s) => (s.id === sucursal.id ? { ...s, activa: nuevoValor } : s)) ?? null,
    );

    try {
      await apiFetch(`/api/admin/sucursales/${sucursal.id}/activa`, {
        method: "PATCH",
        body: JSON.stringify({ activa: nuevoValor }),
      });
    } catch (err) {
      setSucursales((previas) =>
        previas?.map((s) => (s.id === sucursal.id ? { ...s, activa: sucursal.activa } : s)) ?? null,
      );
      setError(err instanceof Error ? err.message : "No se pudo actualizar la sucursal.");
    } finally {
      setCambiando(null);
    }
  }

  /** Apagar deja fuera a todo su personal: se confirma. Encender es directo. */
  function pedirCambio(sucursal: Sucursal) {
    if (sucursal.activa) setPorDesactivar(sucursal);
    else alternarActiva(sucursal);
  }

  async function verificarDNS(sucursal: Sucursal) {
    setDiagnosticos((previos) => ({ ...previos, [sucursal.id]: "cargando" }));
    try {
      const resultado = await apiFetch<Diagnostico>(
        `/api/admin/sucursales/${sucursal.subdominio}/diagnostico`,
      );
      setDiagnosticos((previos) => ({ ...previos, [sucursal.id]: resultado }));
    } catch {
      setDiagnosticos((previos) => ({ ...previos, [sucursal.id]: "error" }));
    }
  }

  const total = sucursales?.length ?? 0;
  const activas = sucursales?.filter((s) => s.activa).length ?? 0;
  const texto = busqueda.trim().toLowerCase();
  const visibles = (sucursales ?? []).filter(
    (s) =>
      (filtro === "todas" || (filtro === "activas" ? s.activa : !s.activa)) &&
      (!texto || s.nombre.toLowerCase().includes(texto) || s.subdominio.includes(texto)),
  );

  const FILTROS: { valor: Filtro; etiqueta: string; conteo: number }[] = [
    { valor: "todas", etiqueta: "Todas", conteo: total },
    { valor: "activas", etiqueta: "Activas", conteo: activas },
    { valor: "inactivas", etiqueta: "Inactivas", conteo: total - activas },
  ];

  return (
    <div className="pagina-formulario suc suc-ancha">
      <header className="suc-cabecera">
        <div>
          <h1>Sucursales</h1>
          <p>Cada sucursal tiene su propio portal, con su dirección, su imagen y sus usuarios.</p>
        </div>
        <div className="pagina-acciones">
          <Link to="/sucursales/nueva" className="boton-guardar">
            <IconoMas />
            Nueva sucursal
          </Link>
        </div>
      </header>

      {error && (
        <div className="aviso-formulario" style={{ paddingTop: 0, marginBottom: 12 }}>
          <Alerta tipo="error">{error}</Alerta>
        </div>
      )}

      {!sucursales && !error && <Cargador />}

      {sucursales && sucursales.length === 0 && (
        <div className="marcador">
          <span className="suc-marcador-icono">
            <IconoGrupos />
          </span>
          <strong>Todavía no hay sucursales</strong>
          <span>Da de alta la primera para que su personal tenga su propio portal.</span>
          <Link to="/sucursales/nueva" className="boton-guardar">
            <IconoMas />
            Nueva sucursal
          </Link>
        </div>
      )}

      {sucursales && sucursales.length > 0 && (
        <>
          <div className="suc-barra">
            <label className="tabla-buscar">
              <IconoBuscar />
              <input
                type="text"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar por nombre o dirección"
                aria-label="Buscar sucursal"
              />
              {busqueda && (
                <button
                  type="button"
                  className="tabla-buscar-limpiar"
                  onClick={() => setBusqueda("")}
                  aria-label="Limpiar búsqueda"
                >
                  <IconoXMarca className="icono-inline" />
                </button>
              )}
            </label>

            <div className="suc-segmento" role="group" aria-label="Filtrar por estado">
              {FILTROS.map((f) => (
                <button
                  key={f.valor}
                  type="button"
                  aria-pressed={filtro === f.valor}
                  onClick={() => setFiltro(f.valor)}
                >
                  {f.etiqueta}
                  <span className="suc-segmento-conteo">{f.conteo}</span>
                </button>
              ))}
            </div>

            <div className="suc-barra-fin">
              <button
                type="button"
                className="boton-tenue"
                onClick={() => visibles.forEach((s) => verificarDNS(s))}
                disabled={visibles.length === 0}
              >
                <IconoRecargar />
                Verificar portales
              </button>
            </div>
          </div>

          <div className="tabla-envoltura">
            <table className="tabla suc-tabla">
              <thead>
                <tr>
                  <th>Sucursal</th>
                  <th>Acceso</th>
                  <th>Portal</th>
                  <th>Estado</th>
                  <th className="col-acciones">
                    <span className="sr-solo">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibles.length === 0 && (
                  <tr className="suc-vacio-fila">
                    <td colSpan={5}>Ninguna sucursal coincide con la búsqueda.</td>
                  </tr>
                )}
                {visibles.map((s) => {
                  const diag = diagnosticos[s.id];
                  const url = `https://${s.subdominio}.${DOMINIO}`;
                  return (
                    <tr key={s.id} className={s.activa ? undefined : "fila-inactiva"}>
                      <td>
                        <div className="suc-celda">
                          <span className="miniatura-logo">
                            {s.logo_url ? (
                              <img src={s.logo_url} alt="" />
                            ) : (
                              <span className="miniatura-logo-hueco" style={{ background: s.color }} />
                            )}
                          </span>
                          <div className="suc-celda-textos">
                            <Link to={`/sucursales/${s.id}/editar`} className="suc-celda-nombre">
                              {s.nombre}
                            </Link>
                            <a href={url} target="_blank" rel="noreferrer" className="suc-celda-url">
                              <span
                                className="color-punto"
                                style={{ background: s.color }}
                                title={`Color ${s.color.toUpperCase()}`}
                              />
                              {s.subdominio}.{DOMINIO}
                              <IconoExterno />
                            </a>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="suc-acceso">{s.login_google ? "Correo y Google" : "Solo correo"}</span>
                      </td>
                      <td>
                        <div className="suc-portal">
                          {!diag && (
                            <button
                              type="button"
                              className="boton-tenue"
                              onClick={() => verificarDNS(s)}
                              disabled={cambiando === s.id}
                            >
                              Verificar
                            </button>
                          )}
                          {diag === "cargando" && (
                            <span className="pastilla pastilla-neutral">
                              <span className="suc-spinner" aria-hidden="true" />
                              Consultando
                            </span>
                          )}
                          {diag === "error" && <span className="pastilla pastilla-mal pastilla-punto">Sin respuesta</span>}
                          {diag && diag !== "cargando" && diag !== "error" && (
                            <span
                              className={`pastilla pastilla-punto ${diag.listo ? "pastilla-bien" : "pastilla-pendiente"}`}
                              title={diag.listo ? undefined : "La dirección todavía no apunta al portal. Puede tardar unos minutos."}
                            >
                              {diag.listo ? "En línea" : !diag.dns.resuelve ? "DNS pendiente" : "HTTPS pendiente"}
                            </span>
                          )}
                          {diag && diag !== "cargando" && (
                            <button
                              type="button"
                              className="boton-tenue boton-icono-sm"
                              onClick={() => verificarDNS(s)}
                              aria-label={`Volver a verificar ${s.nombre}`}
                              title="Volver a verificar"
                            >
                              <IconoRecargar />
                            </button>
                          )}
                        </div>
                      </td>
                      <td>
                        <div className="celda-estado">
                          <Interruptor
                            etiqueta={s.activa ? "Activa" : "Inactiva"}
                            activo={s.activa}
                            onChange={() => pedirCambio(s)}
                          />
                        </div>
                      </td>
                      <td className="col-acciones">
                        <Link to={`/sucursales/${s.id}/editar`} className="boton-tenue">
                          Editar
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      <ModalConfirmar
        abierto={porDesactivar !== null}
        titulo={`Desactivar ${porDesactivar?.nombre ?? "sucursal"}`}
        mensaje="Nadie de esta sucursal podrá iniciar sesión hasta que la actives de nuevo; verán el mensaje de acceso cerrado."
        textoConfirmar="Desactivar"
        peligro
        onConfirmar={() => {
          if (porDesactivar) alternarActiva(porDesactivar);
          setPorDesactivar(null);
        }}
        onCancelar={() => setPorDesactivar(null)}
      />
    </div>
  );
}
