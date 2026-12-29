import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Alerta from "../componentes/Alerta";
import Cargador from "../componentes/Cargador";
import { IconoBuscar, IconoMas, IconoRecargar, IconoXMarca } from "../componentes/Iconos";
import ModalConfirmar from "../componentes/ModalConfirmar";
import { apiFetch } from "../lib/api";
import { nombreCampana, nombreIdioma } from "../lib/nombres";
import { usePortal } from "./PortalProvider";
import ReglasPlantilla, { resumenReglas, type CatalogoReglas, type Reglas } from "./ReglasPlantilla";

type Estado = "borrador" | "pendiente" | "aprobada" | "rechazada" | "pausada" | "deshabilitada";

type Plantilla = {
  id: string;
  nombre: string;
  nombre_tecnico: string;
  idioma: string;
  categoria: "marketing" | "utility" | "authentication";
  estado: Estado;
  motivo_rechazo: string | null;
  creado_en: string;
};

const ETIQUETA_ESTADO: Record<Estado, string> = {
  borrador: "Borrador",
  pendiente: "En revisión",
  aprobada: "Aprobada",
  rechazada: "Rechazada",
  pausada: "Pausada",
  deshabilitada: "Deshabilitada",
};

const ETIQUETA_CATEGORIA: Record<Plantilla["categoria"], string> = {
  marketing: "Marketing",
  utility: "Utilidad",
  authentication: "Autenticación",
};

const PASTILLA_ESTADO: Record<Estado, string> = {
  borrador: "neutral",
  pendiente: "pendiente",
  aprobada: "bien",
  rechazada: "mal",
  pausada: "pendiente",
  deshabilitada: "neutral",
};

// Orden de los filtros por estado; solo se pintan los que hay.
const ORDEN_ESTADOS: Estado[] = ["aprobada", "pendiente", "borrador", "rechazada", "pausada", "deshabilitada"];

const GRUPO_GENERAL = "__general";

type Grupo = { clave: string; titulo: string; nota: string | null; filas: Plantilla[]; orden: number[] };

/** Minúsculas y sin acentos, para que «poliza» encuentre «Póliza». */
function normalizar(texto: string): string {
  return texto.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

/**
 * Plantillas de WhatsApp de esta sucursal. Vive en el portal de la sucursal, no en el panel de plataforma. Con CRM, el admin
 * define además a quién se le puede mandar cada una en un masivo (campaña, estado del lead, resultado, etapa del vehículo).
 */
export default function PlantillasListado() {
  const { portal } = usePortal();
  const sucursalId = portal!.id;

  const [plantillas, setPlantillas] = useState<Plantilla[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sincronizando, setSincronizando] = useState(false);
  const [enviandoId, setEnviandoId] = useState<string | null>(null);
  const [porEliminar, setPorEliminar] = useState<Plantilla | null>(null);
  const [eliminando, setEliminando] = useState(false);
  // A quién se manda cada plantilla en un masivo. Solo si el grupo tiene CRM y quien entra es admin; si no, no se muestra.
  const [reglas, setReglas] = useState<{ catalogo: CatalogoReglas; reglas: Record<string, Reglas> } | null>(null);
  const [editandoReglas, setEditandoReglas] = useState<Plantilla | null>(null);
  // Solo de presentación: búsqueda y filtro por estado en el navegador, sin tocar lo que llega de la API.
  const [busqueda, setBusqueda] = useState("");
  const [filtroEstado, setFiltroEstado] = useState<Estado | null>(null);

  useEffect(() => {
    apiFetch<{ catalogo: CatalogoReglas; reglas: Record<string, Reglas> }>(`/api/admin/sucursales/${sucursalId}/crm/masivos/reglas`)
      .then(setReglas)
      .catch(() => setReglas(null));
  }, [sucursalId]);

  function cargar() {
    apiFetch<Plantilla[]>(`/api/admin/sucursales/${sucursalId}/plantillas`)
      .then(setPlantillas)
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudieron cargar las plantillas."));
  }

  useEffect(cargar, [sucursalId]);

  const [avisoSync, setAvisoSync] = useState<string | null>(null);

  async function sincronizar() {
    setAvisoSync(null);
    setSincronizando(true);
    setError(null);
    try {
      const r = await apiFetch<{ actualizadas: number; importadas: number }>(`/api/admin/sucursales/${sucursalId}/plantillas/sync`, { method: "POST" });
      setAvisoSync(
        r.importadas > 0
          ? `Se importaron ${r.importadas} plantilla(s) que ya existían en Meta. Liga sus variables a datos de la base para poder usarlas en campañas.`
          : r.actualizadas > 0
            ? `Se actualizaron ${r.actualizadas} plantilla(s) con el estado y la categoría que tienen en Meta.`
            : "Todo está al día con Meta.",
      );
      cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo sincronizar con Meta.");
    } finally {
      setSincronizando(false);
    }
  }

  async function enviarARevision(plantilla: Plantilla) {
    setEnviandoId(plantilla.id);
    setError(null);
    try {
      await apiFetch(`/api/admin/sucursales/${sucursalId}/plantillas/${plantilla.id}/enviar`, { method: "POST" });
      cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo enviar la plantilla a revisión.");
    } finally {
      setEnviandoId(null);
    }
  }

  async function eliminar() {
    if (!porEliminar) return;
    setEliminando(true);
    try {
      await apiFetch(`/api/admin/sucursales/${sucursalId}/plantillas/${porEliminar.id}`, { method: "DELETE" });
      setPlantillas((previas) => previas?.filter((p) => p.id !== porEliminar.id) ?? null);
      setPorEliminar(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo eliminar la plantilla.");
      setPorEliminar(null);
    } finally {
      setEliminando(false);
    }
  }

  const visibles = useMemo(() => {
    if (!plantillas) return [];
    const q = normalizar(busqueda.trim());
    return plantillas.filter(
      (p) =>
        (!filtroEstado || p.estado === filtroEstado) &&
        (!q || normalizar(p.nombre).includes(q) || p.nombre_tecnico.toLowerCase().includes(q)),
    );
  }, [plantillas, busqueda, filtroEstado]);

  const conteoEstados = useMemo(() => {
    const conteo = new Map<Estado, number>();
    for (const p of plantillas ?? []) conteo.set(p.estado, (conteo.get(p.estado) ?? 0) + 1);
    return ORDEN_ESTADOS.filter((e) => conteo.has(e)).map((e) => ({ estado: e, total: conteo.get(e)! }));
  }, [plantillas]);

  // Si todas están en el mismo idioma, no se repite en cada fila: se dice una vez arriba de la tabla.
  const idiomas = new Set((plantillas ?? []).map((p) => p.idioma));
  const idiomaUnico = idiomas.size === 1 ? [...idiomas][0] : null;

  // Con reglas, las filas se agrupan por campaña (según «A quién se manda»); las generales van al final.
  const grupos = useMemo<Grupo[]>(() => {
    if (!reglas) return [{ clave: "todas", titulo: "", nota: null, filas: visibles, orden: [] }];
    const catalogo = reglas.catalogo.campanas;
    const posicion = (valor: string) => {
      const i = catalogo.findIndex((o) => o.valor === valor);
      return i === -1 ? catalogo.length : i;
    };
    const mapa = new Map<string, Grupo>();
    for (const p of visibles) {
      const campanas = [...(reglas.reglas[p.id]?.campanas ?? [])].sort((a, b) => posicion(a) - posicion(b));
      const clave = campanas.length > 0 ? campanas.join("|") : GRUPO_GENERAL;
      let grupo = mapa.get(clave);
      if (!grupo) {
        grupo =
          campanas.length > 0
            ? {
                clave,
                titulo: campanas.map((v) => catalogo.find((o) => o.valor === v)?.etiqueta ?? nombreCampana(v)).join(", "),
                nota: null,
                filas: [],
                orden: campanas.map(posicion),
              }
            : { clave, titulo: "Generales", nota: "Sirven para cualquier campaña", filas: [], orden: [Number.MAX_SAFE_INTEGER] };
        mapa.set(clave, grupo);
      }
      grupo.filas.push(p);
    }
    return [...mapa.values()].sort((a, b) => {
      for (let i = 0; i < Math.min(a.orden.length, b.orden.length); i++) if (a.orden[i] !== b.orden[i]) return a.orden[i] - b.orden[i];
      return a.orden.length - b.orden.length;
    });
  }, [visibles, reglas]);

  const columnas = 4 + (idiomaUnico ? 0 : 1) + (reglas ? 1 : 0);
  const hayFiltros = busqueda.trim() !== "" || filtroEstado !== null;

  function quitarFiltros() {
    setBusqueda("");
    setFiltroEstado(null);
  }

  const textoTotal = plantillas
    ? hayFiltros
      ? `${visibles.length} de ${plantillas.length}`
      : `${plantillas.length} ${plantillas.length === 1 ? "plantilla" : "plantillas"}`
    : "";

  return (
    <div className="pagina-formulario pt-plantillas pantalla-fija">
      <div className="pt-barra">
        <p className="pt-descripcion">Mensajes de WhatsApp que Meta revisa y aprueba. Solo con ellos puedes escribirle primero a un cliente.</p>
        <div className="pt-barra-acciones">
          <button
            type="button"
            className="boton-secundario-claro"
            onClick={sincronizar}
            disabled={sincronizando}
            title="Trae de Meta el estado de aprobación de cada plantilla y las que se hayan dado de alta allá"
          >
            <IconoRecargar className={sincronizando ? "pt-girando" : undefined} />
            {sincronizando ? "Actualizando…" : "Actualizar desde Meta"}
          </button>
          <Link to="/plantillas/nueva" className="boton-guardar">
            <IconoMas />
            Nueva plantilla
          </Link>
        </div>
      </div>

      {avisoSync && (
        <div className="aviso-formulario pt-aviso">
          <Alerta tipo="ok">{avisoSync}</Alerta>
        </div>
      )}

      {error && (
        <div className="aviso-formulario pt-aviso">
          <Alerta tipo="error">{error}</Alerta>
        </div>
      )}

      {!plantillas && !error && <Cargador />}

      {plantillas && plantillas.length === 0 && (
        <div className="marcador pt-vacio">
          <strong>Todavía no hay plantillas</strong>
          <span>Da de alta la primera con «Nueva plantilla», o trae las que ya tengas en Meta con «Actualizar desde Meta».</span>
        </div>
      )}

      {plantillas && plantillas.length > 0 && (
        <div className="pt-filtros">
          <label className="tabla-buscar pt-buscar">
            <IconoBuscar />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por nombre"
              aria-label="Buscar plantilla por nombre"
            />
            {busqueda && (
              <button type="button" className="tabla-buscar-limpiar" onClick={() => setBusqueda("")} aria-label="Borrar búsqueda">
                <IconoXMarca />
              </button>
            )}
          </label>

          {conteoEstados.length > 1 && (
            <div className="pt-chips" role="group" aria-label="Filtrar por estado">
              <button
                type="button"
                className={`pt-chip${filtroEstado === null ? " pt-chip-activo" : ""}`}
                aria-pressed={filtroEstado === null}
                onClick={() => setFiltroEstado(null)}
              >
                Todas <span className="pt-chip-total">{plantillas.length}</span>
              </button>
              {conteoEstados.map(({ estado, total }) => (
                <button
                  key={estado}
                  type="button"
                  className={`pt-chip${filtroEstado === estado ? " pt-chip-activo" : ""}`}
                  aria-pressed={filtroEstado === estado}
                  onClick={() => setFiltroEstado(filtroEstado === estado ? null : estado)}
                >
                  {ETIQUETA_ESTADO[estado]} <span className="pt-chip-total">{total}</span>
                </button>
              ))}
            </div>
          )}

          <span className="pt-total">
            {textoTotal}
            {idiomaUnico && <> · todas en {nombreIdioma(idiomaUnico)}</>}
          </span>
        </div>
      )}

      {plantillas && plantillas.length > 0 && visibles.length === 0 && (
        <div className="marcador pt-vacio">
          <strong>Ninguna plantilla coincide</strong>
          <span>Prueba con otro nombre o quita el filtro de estado.</span>
          <button type="button" className="boton-tenue" onClick={quitarFiltros}>
            Quitar filtros
          </button>
        </div>
      )}

      {plantillas && visibles.length > 0 && (
        <div className="pantalla-fija-lista">
          <div className="tabla-envoltura pt-envoltura">
            <table className="tabla pt-tabla">
              <thead>
                <tr>
                  <th className="pt-col-nombre">Nombre</th>
                  {!idiomaUnico && <th>Idioma</th>}
                  <th>Categoría</th>
                  <th>Estado</th>
                  {reglas && <th>A quién se manda</th>}
                  <th className="pt-col-acciones">
                    <span className="pt-oculto">Acciones</span>
                  </th>
                </tr>
              </thead>
              {grupos.map((g) => (
                <tbody key={g.clave}>
                  {g.titulo && (
                    <tr className="pt-grupo">
                      <th colSpan={columnas} scope="colgroup">
                        <span className="pt-grupo-titulo">{g.titulo}</span>
                        <span className="pt-grupo-total">{g.filas.length}</span>
                        {g.nota && <span className="pt-grupo-nota">{g.nota}</span>}
                      </th>
                    </tr>
                  )}
                  {g.filas.map((p) => (
                    <tr key={p.id}>
                      <td className="pt-nombre">
                        <span className="pt-nombre-visible">{p.nombre}</span>
                        <code className="pt-nombre-tecnico" title="Nombre con el que está dada de alta en Meta">
                          {p.nombre_tecnico}
                        </code>
                      </td>
                      {!idiomaUnico && <td className="pt-secundario">{nombreIdioma(p.idioma)}</td>}
                      <td className="pt-secundario">{ETIQUETA_CATEGORIA[p.categoria]}</td>
                      <td className="pt-estado">
                        <span className={`pastilla pastilla-${PASTILLA_ESTADO[p.estado]}`}>{ETIQUETA_ESTADO[p.estado]}</span>
                        {p.estado === "rechazada" && p.motivo_rechazo && <p className="pt-motivo">{p.motivo_rechazo}</p>}
                      </td>
                      {reglas && (
                        <td className="pt-celda-reglas">
                          {/* La campaña ya va en el encabezado del grupo; aquí solo el resto de las condiciones */}
                          {resumenReglas(reglas.reglas[p.id], reglas.catalogo, { sinCampana: true })}
                        </td>
                      )}
                      <td className="pt-acciones">
                        <div className="pt-acciones-fila">
                          {(p.estado === "borrador" || p.estado === "rechazada") && (
                            <>
                              <Link to={`/plantillas/${p.id}/editar`} className="boton-tenue">
                                Editar
                              </Link>
                              <button
                                type="button"
                                className="boton-tenue"
                                onClick={() => enviarARevision(p)}
                                disabled={enviandoId === p.id}
                              >
                                {enviandoId === p.id ? "Enviando…" : "Enviar a revisión"}
                              </button>
                            </>
                          )}
                          {p.estado === "aprobada" && (
                            <Link
                              to={`/plantillas/${p.id}/editar`}
                              className="boton-tenue"
                              title="Ver la plantilla y ligar sus variables a datos del lead"
                            >
                              Ver y ligar variables
                            </Link>
                          )}
                          {reglas && (
                            <button
                              type="button"
                              className="boton-tenue"
                              onClick={() => setEditandoReglas(p)}
                              title="Elegir a qué leads se les puede mandar en un envío masivo"
                            >
                              A quién
                            </button>
                          )}
                          <button
                            type="button"
                            className="boton-tenue boton-peligro pt-eliminar"
                            onClick={() => setPorEliminar(p)}
                            aria-label={`Eliminar «${p.nombre}»`}
                          >
                            Eliminar
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        </div>
      )}

      {editandoReglas && reglas && (
        <ReglasPlantilla
          sucursalId={sucursalId}
          plantilla={editandoReglas}
          catalogo={reglas.catalogo}
          inicial={reglas.reglas[editandoReglas.id]}
          onCerrar={() => setEditandoReglas(null)}
          onGuardado={(r) => {
            setReglas((x) => (x ? { ...x, reglas: { ...x.reglas, [editandoReglas.id]: r } } : x));
            setEditandoReglas(null);
          }}
        />
      )}

      <ModalConfirmar
        abierto={porEliminar !== null}
        titulo="Eliminar plantilla"
        mensaje={`¿Eliminar «${porEliminar?.nombre}»? Si ya se envió a Meta, también se borra allá.`}
        textoConfirmar="Eliminar"
        peligro
        enviando={eliminando}
        onConfirmar={eliminar}
        onCancelar={() => setPorEliminar(null)}
      />
    </div>
  );
}
