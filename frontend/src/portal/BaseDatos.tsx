import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import Alerta from "../componentes/Alerta";
import Cargador from "../componentes/Cargador";
import Flotante from "../componentes/Flotante";
import {
  IconoAlerta,
  IconoBuscar,
  IconoCheck,
  IconoChevron,
  IconoFiltro,
  IconoMensaje,
  IconoPaneles,
  IconoVistaEmbudo,
  IconoVistaTabla,
  IconoXMarca,
} from "../componentes/Iconos";
import { apiFetch } from "../lib/api";
import { SECCIONES, type CampoPanel, type ItemPanel } from "../lib/panel";
import { supabase } from "../lib/supabase";
import Embudo from "./Embudo";
import EditorTarjeta from "./EditorTarjeta";
import FichaOportunidad from "./FichaOportunidad";
import AccionesMasivas from "./AccionesMasivas";
import EnviarMasivo from "./EnviarMasivo";
import MasivosEnCurso from "./MasivosEnCurso";
import MenuVistas from "./MenuVistas";
import PanelFiltros, { type ValorKpi, type Visibilidad } from "./PanelFiltros";
import {
  alternarBoton,
  aParametros,
  aplicarFecha,
  cambiarSeleccion,
  difiereDelInicio,
  estadoInicial,
  hayFiltrosActivos,
  limpiarFecha,
  type EstadoPanel,
} from "./estadoPanel";
import { usePortal } from "./PortalProvider";

type Tipo = "texto" | "entero" | "decimal" | "booleano" | "fecha" | "fecha_hora" | "uuid";

function iniciales(nombre: unknown): string {
  const partes = String(nombre ?? "").trim().split(/\s+/).filter(Boolean);
  return ((partes[0]?.[0] ?? "") + (partes[1]?.[0] ?? "")).toUpperCase() || "?";
}
type Origen = "api" | "back";
type Opcion = { valor: string; color: string; tipo?: string };

/** Filtro activo sobre una columna: valores exactos (varios = OR) y/o rango de fechas. */
type FiltroUI = { columna: string; valores: string[]; desde: string; hasta: string };
type Orden = { columna: string; dir: "asc" | "desc" };

const LIMITE = 200;

type CampoServidor = {
  nombre_tecnico: string;
  nombre_visible: string;
  tipo: Tipo;
  posicion: number;
  origen: Origen;
  editor_tipo: "texto" | "lista";
  opciones: Opcion[] | null;
};

type Fila = Record<string, unknown>;

type Respuesta =
  | { configurado: false }
  | {
      configurado: true;
      nombre_visible: string;
      /** La sucursal tiene embudo (modelo CRM): se ofrece la vista de tablero. */
      embudo?: boolean;
      campos: CampoServidor[];
      filas: Fila[];
      total: number;
      /** Valor de cada KPI del panel, calculado en el servidor dentro de los filtros activos. */
      kpis?: { id: string; valor: number | null; error?: string }[];
      pagina: number;
      limite: number;
    };

const VISIBILIDAD_INICIAL: Visibilidad = { filtros: true, insights: true, rapidos: true };

/** Cómo se llama cada bloque del panel para el personal (en la plataforma tienen nombres de configuración). */
const TEXTO_BLOQUE: Record<keyof Visibilidad, { titulo: string; descripcion: string }> = {
  filtros: { titulo: "Filtros", descripcion: "Búsqueda y listas para filtrar" },
  insights: { titulo: "Indicadores", descripcion: "Conteos de arriba (pendientes, contactados…)" },
  rapidos: { titulo: "Filtros rápidos", descripcion: "Botones para filtrar en un clic" },
};

function leerVisibilidad(sucursalId: string): Visibilidad {
  try {
    const crudo = localStorage.getItem(`portal.panel.visibilidad.${sucursalId}`);
    return crudo ? { ...VISIBILIDAD_INICIAL, ...(JSON.parse(crudo) as Partial<Visibilidad>) } : VISIBILIDAD_INICIAL;
  } catch {
    return VISIBILIDAD_INICIAL;
  }
}

function formatearValor(valor: unknown, tipo: Tipo): string {
  if (valor === null || valor === undefined || valor === "") return "—";
  if (tipo === "booleano") return valor ? "Sí" : "No";
  if (tipo === "fecha") {
    const s = String(valor);
    // Puede venir como 'YYYY-MM-DD' o como ISO completo (según la columna).
    const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + "T00:00:00") : new Date(s);
    return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString();
  }
  if (tipo === "fecha_hora") {
    const d = new Date(String(valor));
    return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString();
  }
  return String(valor);
}

/** 'YYYY-MM-DDTHH:mm' en hora local para <input type="datetime-local">, desde un ISO. */
function aFechaHoraLocal(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 'YYYY-MM-DD' para <input type="date">, desde una fecha o datetime. */
function aValorFecha(valor: unknown): string {
  if (!valor) return "";
  return String(valor).slice(0, 10);
}

const HOY = new Date().toISOString().slice(0, 10);

function Chip({ texto, color }: { texto: string; color: string }) {
  return (
    <span className="etiqueta-chip" style={{ "--chip": color } as CSSProperties}>
      {texto}
    </span>
  );
}

/** Desplegable de etiquetas: cada opción muestra su propio color; el menú va en
 *  position:fixed para que no lo corte el scroll de la tabla. */
function SelectEtiqueta({
  valor,
  opciones,
  onChange,
}: {
  valor: string;
  opciones: Opcion[];
  onChange: (v: string) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const alClic = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setAbierto(false);
    };
    // Cerrar al hacer scroll FUERA del menú (scroll de la página/tabla), pero
    // no cuando el scroll ocurre dentro del propio menú.
    const alScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return;
      setAbierto(false);
    };
    const cerrar = () => setAbierto(false);
    document.addEventListener("mousedown", alClic);
    window.addEventListener("scroll", alScroll, true);
    window.addEventListener("resize", cerrar);
    return () => {
      document.removeEventListener("mousedown", alClic);
      window.removeEventListener("scroll", alScroll, true);
      window.removeEventListener("resize", cerrar);
    };
  }, [abierto]);

  function alternar() {
    if (abierto) {
      setAbierto(false);
      return;
    }
    const r = btnRef.current!.getBoundingClientRect();
    setPos({ top: r.bottom + 4, left: r.left, width: Math.max(r.width, 190) });
    setAbierto(true);
  }

  const sel = opciones.find((o) => o.valor === valor);
  return (
    <>
      <button ref={btnRef} type="button" className="etq-select" onClick={alternar}>
        {sel ? <Chip texto={sel.valor} color={sel.color} /> : <span className="etq-select-vacio">—</span>}
        <IconoChevron className="etq-select-flecha" />
      </button>
      {abierto && pos && (
        <div ref={menuRef} className="etq-menu" style={{ top: pos.top, left: pos.left, minWidth: pos.width }}>
          {opciones.map((o) => (
            <button
              key={o.valor}
              type="button"
              className="etq-menu-op"
              onClick={() => {
                onChange(o.valor);
                setAbierto(false);
              }}
            >
              <Chip texto={o.valor} color={o.color} />
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** Texto a mostrar para un valor crudo de filtro (los booleanos llegan como 'true'/'false'). */
function valorVisible(valor: string, campo: CampoServidor): string {
  if (campo.tipo === "booleano") return valor === "true" ? "Sí" : "No";
  return valor;
}

function fechaCorta(valor: string): string {
  if (!valor) return "…";
  const d = new Date(valor + "T00:00:00");
  return Number.isNaN(d.getTime()) ? valor : d.toLocaleDateString();
}

function resumenFiltro(campo: CampoServidor, f: FiltroUI): string {
  if (f.desde || f.hasta) return `${fechaCorta(f.desde)} – ${fechaCorta(f.hasta)}`;
  if (f.valores.length === 1) return valorVisible(f.valores[0], campo);
  return `${f.valores.length} valores`;
}

/** Panel flotante para crear o editar un filtro: primero la columna, luego sus valores o un rango de fechas. */
function PanelFiltro({
  sucursalId,
  campos,
  inicial,
  yaFiltradas,
  onAplicar,
  onCerrar,
}: {
  sucursalId: string;
  campos: CampoServidor[];
  inicial: FiltroUI | null;
  yaFiltradas: string[];
  onAplicar: (f: FiltroUI) => void;
  onCerrar: () => void;
}) {
  const [columna, setColumna] = useState<string | null>(inicial?.columna ?? null);
  const [valores, setValores] = useState<string[] | null>(null);
  const [errorValores, setErrorValores] = useState(false);
  const [sel, setSel] = useState<string[]>(inicial?.valores ?? []);
  const [desde, setDesde] = useState(inicial?.desde ?? "");
  const [hasta, setHasta] = useState(inicial?.hasta ?? "");
  const [buscar, setBuscar] = useState("");
  const panelRef = useRef<HTMLDivElement>(null);

  const campo = campos.find((c) => c.nombre_tecnico === columna) ?? null;
  const esFecha = campo?.tipo === "fecha" || campo?.tipo === "fecha_hora";

  useEffect(() => {
    const alClic = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) onCerrar();
    };
    document.addEventListener("mousedown", alClic);
    return () => document.removeEventListener("mousedown", alClic);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!campo || esFecha) return;
    setErrorValores(false);
    if (campo.tipo === "booleano") {
      setValores(["true", "false"]);
      return;
    }
    setValores(null);
    apiFetch<{ valores: string[] }>(
      `/api/admin/sucursales/${sucursalId}/entidad/registros/valores?columna=${encodeURIComponent(campo.nombre_tecnico)}`,
    )
      .then((r) => setValores(r.valores))
      .catch(() => setErrorValores(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columna]);

  const visibles = (valores ?? []).filter((v) =>
    valorVisible(v, campo!).toLowerCase().includes(buscar.trim().toLowerCase()),
  );
  const puedeAplicar = esFecha ? Boolean(desde || hasta) : sel.length > 0;

  function alternar(v: string) {
    setSel((prev) => (prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v]));
  }

  return (
    <div ref={panelRef} className="filtro-panel">
      {!campo ? (
        <>
          <div className="filtro-titulo">Filtrar por</div>
          <div className="filtro-lista">
            {campos
              .filter((c) => !yaFiltradas.includes(c.nombre_tecnico))
              .map((c) => (
                <button key={c.nombre_tecnico} type="button" className="filtro-op" onClick={() => setColumna(c.nombre_tecnico)}>
                  {c.nombre_visible}
                </button>
              ))}
          </div>
        </>
      ) : (
        <>
          <div className="filtro-titulo">
            {!inicial && (
              <button
                type="button"
                className="filtro-volver"
                aria-label="Cambiar de columna"
                onClick={() => {
                  setColumna(null);
                  setSel([]);
                  setDesde("");
                  setHasta("");
                  setBuscar("");
                }}
              >
                <IconoChevron />
              </button>
            )}
            {campo.nombre_visible}
          </div>

          {esFecha ? (
            <div className="filtro-fechas">
              <label>
                Desde
                <input type="date" value={desde} max={hasta || undefined} onChange={(e) => setDesde(e.target.value)} />
              </label>
              <label>
                Hasta
                <input type="date" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} />
              </label>
            </div>
          ) : (
            <>
              <input
                type="text"
                className="filtro-buscar"
                placeholder="Buscar valor…"
                value={buscar}
                onChange={(e) => setBuscar(e.target.value)}
              />
              <div className="filtro-lista">
                {valores === null && !errorValores && <div className="filtro-vacio">Cargando…</div>}
                {errorValores && <div className="filtro-vacio">No se pudieron cargar los valores.</div>}
                {valores !== null && visibles.length === 0 && <div className="filtro-vacio">Sin coincidencias.</div>}
                {visibles.map((v) => {
                  const color = campo.editor_tipo === "lista" ? (campo.opciones ?? []).find((o) => o.valor === v)?.color : undefined;
                  return (
                    <label key={v} className="filtro-check">
                      <input type="checkbox" checked={sel.includes(v)} onChange={() => alternar(v)} />
                      {color ? <Chip texto={v} color={color} /> : <span>{valorVisible(v, campo)}</span>}
                    </label>
                  );
                })}
              </div>
              {valores !== null && valores.length >= 200 && (
                <div className="filtro-nota">Se muestran 200 valores. Para más, usa la búsqueda de la tabla.</div>
              )}
            </>
          )}

          <div className="filtro-acciones">
            <button type="button" className="boton-secundario-claro" onClick={onCerrar}>
              Cancelar
            </button>
            <button
              type="button"
              className="boton-guardar"
              disabled={!puedeAplicar}
              onClick={() =>
                onAplicar({
                  columna: campo.nombre_tecnico,
                  valores: esFecha ? [] : sel,
                  desde: esFecha ? desde : "",
                  hasta: esFecha ? hasta : "",
                })
              }
            >
              Aplicar
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** Los datos de la entidad de la sucursal. Los campos que captura la app son editables. */
export default function BaseDatos() {
  const { portal } = usePortal();
  const sucursalId = portal!.id;

  const [pagina, setPagina] = useState(1);
  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Borradores de texto mientras se escribe (se confirman al salir/Enter).
  const [borradores, setBorradores] = useState<Record<string, string>>({});
  // Notificación flotante (abajo a la izquierda) de guardado / error.
  const [aviso, setAviso] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);
  const avisoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function mostrarAviso(tipo: "ok" | "error", texto: string) {
    setAviso({ tipo, texto });
    if (avisoTimer.current) clearTimeout(avisoTimer.current);
    avisoTimer.current = setTimeout(() => setAviso(null), tipo === "ok" ? 2200 : 4000);
  }

  // Búsqueda, filtros y orden: viven en el servidor (la tabla pagina de 200 en 200).
  const [busqueda, setBusqueda] = useState("");
  const [busquedaAplicada, setBusquedaAplicada] = useState("");
  const [filtros, setFiltros] = useState<FiltroUI[]>([]);
  const [orden, setOrden] = useState<Orden | null>(null);
  const [cargando, setCargando] = useState(false);
  const [panel, setPanel] = useState<{ abierto: boolean; editar: FiltroUI | null }>({ abierto: false, editar: null });
  // Descarta respuestas atrasadas si el usuario cambia de filtro antes de que llegue la anterior.
  const solicitud = useRef(0);

  // ---- Panel de filtrado configurable (búsquedas, desplegables, KPIs y botones rápidos) ----
  // null = todavía no se sabe si la sucursal tiene panel; la primera carga espera a saberlo
  // para que el filtro principal ya esté puesto y no se pida la tabla dos veces.
  const [itemsPanel, setItemsPanel] = useState<ItemPanel[] | null>(null);
  const [estadoP, setEstadoP] = useState<EstadoPanel>(() => estadoInicial([]));
  const [escritos, setEscritos] = useState<Record<string, string>>({});
  const [visibilidad, setVisibilidad] = useState<Visibilidad>(() => leerVisibilidad(sucursalId));
  const [menuVisibilidad, setMenuVisibilidad] = useState(false);
  const visibilidadRef = useRef<HTMLButtonElement>(null);
  // La vista de la tarjeta del embudo la configura un admin de la sucursal (la ven todos).
  const [esAdmin, setEsAdmin] = useState(false);
  const [editorTarjeta, setEditorTarjeta] = useState(false);
  useEffect(() => {
    apiFetch<{ rol: string }>("/api/perfil")
      .then((p) => setEsAdmin(p.rol === "admin"))
      .catch(() => setEsAdmin(false));
  }, []);

  // Vista: tabla o embudo (tablero por etapas). Se recuerda por sucursal.
  const [vista, setVista] = useState<"tabla" | "embudo">(() => {
    try {
      return localStorage.getItem(`portal.vista.${sucursalId}`) === "embudo" ? "embudo" : "tabla";
    } catch {
      return "tabla";
    }
  });
  const [refrescos, setRefrescos] = useState(0);
  // Ficha de oportunidad abierta (clic en un cliente de la tabla o en una tarjeta del embudo).
  const [fichaId, setFichaId] = useState<string | null>(null);
  // Filas elegidas con la casilla (acciones masivas).
  const [seleccion, setSeleccion] = useState<string[]>([]);
  // Masivo de WhatsApp (solo el admin): a quién va (las filas elegidas o, si no hay, todas las del filtro) y el aviso de
  // cómo va.
  const [masivo, setMasivo] = useState<{ ids: string[]; descripcion: string } | null>(null);
  const [refrescoMasivos, setRefrescoMasivos] = useState(0);

  /** Abre el masivo: para las filas elegidas, o para todas las que cumplen el filtro si no se eligió ninguna. */
  async function abrirMasivo() {
    // Lo elegido con las casillas solo cuenta en la tabla; en el embudo va a todo el filtro.
    if (seleccion.length > 0 && vista === "tabla") {
      setMasivo({ ids: seleccion, descripcion: `${seleccion.length.toLocaleString("es-MX")} ${seleccion.length === 1 ? "fila elegida" : "filas elegidas"}.` });
      return;
    }
    try {
      const r = await apiFetch<{ ids: string[]; total: number }>(`/api/admin/sucursales/${sucursalId}/entidad/registros/ids?${parametrosFiltro().toString()}`);
      if (r.ids.length === 0) {
        mostrarAviso("error", "No hay filas con el filtro actual.");
        return;
      }
      setMasivo({
        ids: r.ids,
        descripcion:
          r.total > r.ids.length
            ? `Las primeras ${r.ids.length.toLocaleString("es-MX")} de ${r.total.toLocaleString("es-MX")} filas del filtro actual.`
            : `Las ${r.ids.length.toLocaleString("es-MX")} filas del filtro actual. Para mandarlo solo a algunas, márcalas primero en la tabla.`,
      });
    } catch (err) {
      mostrarAviso("error", err instanceof Error ? err.message : "No se pudieron leer las filas del filtro.");
    }
  }

  /** Elige TODAS las filas que cumplen el filtro y la búsqueda actuales, no solo las de la página. */
  async function elegirTodasDelFiltro() {
    try {
      const r = await apiFetch<{ ids: string[]; total: number }>(`/api/admin/sucursales/${sucursalId}/entidad/registros/ids?${parametrosFiltro().toString()}`);
      setSeleccion(r.ids);
      if (r.total > r.ids.length) mostrarAviso("error", `Se eligieron las primeras ${r.ids.length.toLocaleString("es-MX")} de ${r.total.toLocaleString("es-MX")}.`);
    } catch (err) {
      mostrarAviso("error", err instanceof Error ? err.message : "No se pudieron elegir las filas del filtro.");
    }
  }
  function elegirVista(v: "tabla" | "embudo") {
    setVista(v);
    try {
      localStorage.setItem(`portal.vista.${sucursalId}`, v);
    } catch {
      // sin persistencia; no afecta el funcionamiento
    }
  }

  // Atajo: "/" lleva el cursor a la búsqueda (como en otras herramientas), salvo si ya se está escribiendo.
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const caja = document.querySelector<HTMLInputElement>(".pf-busqueda input, .tabla-buscar input");
      if (caja) {
        e.preventDefault();
        caja.focus();
      }
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, []);

  const hayPanel = (itemsPanel?.length ?? 0) > 0;
  const campos: CampoPanel[] = datos?.configurado ? datos.campos : [];

  function cargarPanel() {
    apiFetch<{ items: ItemPanel[] }>(`/api/admin/sucursales/${sucursalId}/entidad/registros/panel`)
      .then(({ items }) => {
        setItemsPanel(items);
        setEstadoP(estadoInicial(items));
        setEscritos({});
        setPagina(1);
      })
      .catch(() => {
        // Sin panel no se bloquea la tabla: cae a la barra de filtros genérica.
        setItemsPanel([]);
      });
  }

  useEffect(cargarPanel, [sucursalId]);

  /** Parámetros de consulta comunes a la tabla y a las opciones de cada desplegable. */
  function parametrosFiltro(excluirId?: string): URLSearchParams {
    const p = new URLSearchParams();
    const delPanel = aParametros(estadoP, itemsPanel ?? [], excluirId);
    const genericos = filtros.map((f) => ({
      c: f.columna,
      ...(f.valores.length ? { v: f.valores } : {}),
      ...(f.desde ? { d: f.desde } : {}),
      ...(f.hasta ? { h: f.hasta } : {}),
    }));
    const todos = [...genericos, ...delPanel.filtros];
    if (todos.length > 0) p.set("filtros", JSON.stringify(todos));
    for (const q of [busquedaAplicada, ...delPanel.q]) if (q) p.append("q", q);
    if (delPanel.botones.length > 0) p.set("botones", delPanel.botones.join(","));
    return p;
  }

  function cargar() {
    if (itemsPanel === null) return; // espera a conocer el panel
    const id = ++solicitud.current;
    setCargando(true);
    const p = parametrosFiltro();
    p.set("pagina", String(pagina));
    // En el embudo la tabla no se dibuja: solo hacen falta el total y los KPIs.
    p.set("limite", String(vista === "embudo" ? 1 : LIMITE));
    if (orden) {
      p.set("orden", orden.columna);
      p.set("dir", orden.dir);
    }
    apiFetch<Respuesta>(`/api/admin/sucursales/${sucursalId}/entidad/registros?${p.toString()}`)
      .then((d) => {
        if (id !== solicitud.current) return;
        setDatos(d);
        setError(null);
      })
      .catch((err) => {
        if (id !== solicitud.current) return;
        setError(err instanceof Error ? err.message : "No se pudo cargar la información.");
      })
      .finally(() => {
        if (id === solicitud.current) setCargando(false);
      });
  }

  useEffect(cargar, [sucursalId, pagina, busquedaAplicada, filtros, orden, estadoP, itemsPanel, vista]);

  // Búsquedas del panel con retardo: se aplican cuando el usuario deja de escribir.
  useEffect(() => {
    const t = setTimeout(() => {
      setEstadoP((prev) => {
        const mismas =
          Object.keys({ ...prev.busquedas, ...escritos }).every((k) => (prev.busquedas[k] ?? "") === (escritos[k] ?? "")) ;
        return mismas ? prev : { ...prev, busquedas: { ...escritos } };
      });
      setPagina(1);
    }, 350);
    return () => clearTimeout(t);
  }, [escritos]);

  useEffect(() => {
    try {
      localStorage.setItem(`portal.panel.visibilidad.${sucursalId}`, JSON.stringify(visibilidad));
    } catch {
      // sin persistencia; no afecta el funcionamiento
    }
  }, [visibilidad, sucursalId]);

  // Búsqueda con retardo: espera a que el usuario deje de escribir.
  useEffect(() => {
    const t = setTimeout(() => {
      const limpio = busqueda.trim();
      if (limpio !== busquedaAplicada) {
        setBusquedaAplicada(limpio);
        setPagina(1);
      }
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [busqueda]);

  // Tiempo real: si otra persona edita la tabla, se refresca en vivo con los mismos filtros.
  const cargarRef = useRef(cargar);
  cargarRef.current = cargar;
  const cargarPanelRef = useRef(cargarPanel);
  cargarPanelRef.current = cargarPanel;
  useEffect(() => {
    const canal = supabase
      .channel(`datos:${sucursalId}`)
      .on("broadcast", { event: "refresh" }, () => {
        cargarRef.current();
        setRefrescos((n) => n + 1);
      })
      // El admin cambió la configuración del panel: se recarga sin refrescar la página.
      .on("broadcast", { event: "panel" }, () => cargarPanelRef.current())
      .subscribe();
    return () => {
      void supabase.removeChannel(canal);
    };
  }, [sucursalId]);

  function aplicarFiltro(f: FiltroUI) {
    setFiltros((prev) => [...prev.filter((x) => x.columna !== f.columna), f]);
    setPagina(1);
    setPanel({ abierto: false, editar: null });
  }

  function quitarFiltro(columna: string) {
    setFiltros((prev) => prev.filter((x) => x.columna !== columna));
    setPagina(1);
  }

  /** Quita filtros, búsqueda y orden, y deja el panel como al abrirlo: solo con el filtro principal. */
  /** Foto de lo que el usuario tiene puesto, para guardarla como vista. */
  function capturarVista(): Record<string, unknown> {
    return { filtros, busqueda: busquedaAplicada, orden, estado: estadoP, vista };
  }

  /** Aplica una vista guardada. Se lee con cuidado: una vista vieja no debe romper la pantalla. */
  function aplicarVista(c: Record<string, unknown>) {
    const base = estadoInicial(itemsPanel ?? []);
    const e = (c.estado ?? {}) as Partial<EstadoPanel>;
    const estado: EstadoPanel = {
      busquedas: typeof e.busquedas === "object" && e.busquedas ? e.busquedas : base.busquedas,
      seleccion: typeof e.seleccion === "object" && e.seleccion ? e.seleccion : base.seleccion,
      fechas: typeof e.fechas === "object" && e.fechas ? e.fechas : base.fechas,
      botones: Array.isArray(e.botones) ? e.botones.filter((x) => (itemsPanel ?? []).some((i) => i.id === x)) : base.botones,
    };
    setFiltros(Array.isArray(c.filtros) ? (c.filtros as FiltroUI[]) : []);
    const texto = typeof c.busqueda === "string" ? c.busqueda : "";
    setBusqueda(texto);
    setBusquedaAplicada(texto);
    setOrden(c.orden && typeof c.orden === "object" ? (c.orden as Orden) : null);
    setEstadoP(estado);
    setEscritos({ ...estado.busquedas });
    if (c.vista === "embudo" || c.vista === "tabla") elegirVista(c.vista);
    setPagina(1);
  }

  function limpiarTodo() {
    setFiltros([]);
    setOrden(null);
    setBusqueda("");
    setBusquedaAplicada("");
    setEstadoP(estadoInicial(itemsPanel ?? []));
    setEscritos({});
    setPagina(1);
  }

  // ---- Acciones del panel ----
  const itemsActuales = itemsPanel ?? [];

  function alPulsarBoton(id: string) {
    setEstadoP((prev) => alternarBoton(prev, itemsActuales, campos, id));
    setPagina(1);
  }
  function alElegir(id: string, valores: string[]) {
    setEstadoP((prev) => cambiarSeleccion(prev, id, valores));
    setPagina(1);
  }
  function alAplicarFecha(id: string, desde: string, hasta: string) {
    setEstadoP((prev) => aplicarFecha(prev, itemsActuales, campos, id, desde, hasta));
    setPagina(1);
  }
  function alLimpiarFecha(id: string) {
    setEstadoP((prev) => limpiarFecha(prev, id));
    setPagina(1);
  }

  /** Opciones de un desplegable: lo que dejan pasar los demás filtros (no el suyo). */
  async function cargarValores(item: ItemPanel): Promise<string[]> {
    const p = parametrosFiltro(item.id);
    p.set("columna", item.columna ?? "");
    const r = await apiFetch<{ valores: string[] }>(
      `/api/admin/sucursales/${sucursalId}/entidad/registros/valores?${p.toString()}`,
    );
    return r.valores;
  }

  const kpis: Record<string, ValorKpi> = Object.fromEntries(
    (datos?.configurado ? (datos.kpis ?? []) : []).map((k) => [k.id, { valor: k.valor, error: k.error }]),
  );

  /** Orden por columna: ascendente, luego descendente, luego sin orden. */
  function alternarOrden(columna: string) {
    setOrden((prev) =>
      !prev || prev.columna !== columna
        ? { columna, dir: "asc" }
        : prev.dir === "asc"
          ? { columna, dir: "desc" }
          : null,
    );
    setPagina(1);
  }

  const hayCriterios =
    filtros.length > 0 || busquedaAplicada !== "" || orden !== null || (hayPanel && hayFiltrosActivos(estadoP));

  const puedeLimpiar =
    filtros.length > 0 || busquedaAplicada !== "" || orden !== null || (hayPanel && difiereDelInicio(estadoP, itemsPanel ?? []));

  const clave = (rowId: string, campo: string) => `${rowId}::${campo}`;

  /** Guarda un solo campo al instante (estilo hoja de cálculo). Optimista. */
  async function guardarCampo(rowId: string, campo: string, valor: string, valorPrevio: string) {
    if (valor === valorPrevio) return;
    // Optimista: refleja ya en la tabla y avisa al instante.
    setDatos((prev) => {
      if (!prev || !prev.configurado) return prev;
      return { ...prev, filas: prev.filas.map((f) => (String(f.id) === rowId ? { ...f, [campo]: valor } : f)) };
    });
    mostrarAviso("ok", "Cambio guardado");
    try {
      await apiFetch(`/api/admin/sucursales/${sucursalId}/entidad/registros/${rowId}`, {
        method: "PATCH",
        body: JSON.stringify({ [campo]: valor }),
      });
    } catch (err) {
      // Revertir si falla.
      setDatos((prev) => {
        if (!prev || !prev.configurado) return prev;
        return { ...prev, filas: prev.filas.map((f) => (String(f.id) === rowId ? { ...f, [campo]: valorPrevio } : f)) };
      });
      mostrarAviso("error", err instanceof Error ? err.message : "Error de red: no se guardó el cambio.");
    }
  }

  function valorOriginal(fila: Fila, campo: CampoServidor): string {
    const original = fila[campo.nombre_tecnico];
    if (campo.tipo === "fecha") return aValorFecha(original);
    return original === null || original === undefined ? "" : String(original);
  }

  function celdaEditable(fila: Fila, campo: CampoServidor) {
    const id = String(fila.id);
    const original = valorOriginal(fila, campo);

    if (campo.tipo === "fecha") {
      // Se guarda al salir del campo: mientras se teclea, el navegador entrega años a medias («0002»).
      return (
        <input
          key={original}
          type="date"
          className="celda-editar"
          defaultValue={original}
          min="2000-01-01"
          max={HOY}
          onBlur={(e) => {
            if (e.target.validity.badInput) {
              e.target.value = original;
              mostrarAviso("error", "La fecha está incompleta: no se guardó.");
              return;
            }
            guardarCampo(id, campo.nombre_tecnico, e.target.value, original);
          }}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
      );
    }
    if (campo.tipo === "booleano") {
      return (
        <select className="celda-editar" value={original} onChange={(e) => guardarCampo(id, campo.nombre_tecnico, e.target.value, original)}>
          {original === "" && <option value="">—</option>}
          <option value="true">Sí</option>
          <option value="false">No</option>
        </select>
      );
    }
    if (campo.tipo === "fecha_hora") {
      // Se guarda al salir del campo: mientras se escribe la fecha llega incompleta.
      return (
        <input
          key={original}
          type="datetime-local"
          className="celda-editar"
          defaultValue={aFechaHoraLocal(original)}
          max="2100-12-31T23:59"
          onBlur={(e) => {
            if (e.target.value === aFechaHoraLocal(original)) return;
            const d = e.target.value ? new Date(e.target.value) : null;
            if (e.target.validity.badInput || (d && (Number.isNaN(d.getTime()) || d.getFullYear() > 2100))) {
              e.target.value = aFechaHoraLocal(original);
              mostrarAviso("error", "La fecha y hora no es válida: no se guardó.");
              return;
            }
            guardarCampo(id, campo.nombre_tecnico, d ? d.toISOString() : "", original);
          }}
        />
      );
    }
    if (campo.tipo === "texto" && campo.editor_tipo === "lista") {
      return (
        <SelectEtiqueta
          valor={original}
          opciones={campo.opciones ?? []}
          onChange={(v) => guardarCampo(id, campo.nombre_tecnico, v, original)}
        />
      );
    }
    // Texto libre: borrador mientras escribe; se guarda al salir o con Enter.
    const k = clave(id, campo.nombre_tecnico);
    const enEdicion = borradores[k] !== undefined ? borradores[k] : original;
    const confirmar = () => {
      setBorradores((prev) => {
        const copia = { ...prev };
        delete copia[k];
        return copia;
      });
      guardarCampo(id, campo.nombre_tecnico, enEdicion, original);
    };
    return (
      <input
        type="text"
        className="celda-editar"
        value={enEdicion}
        onChange={(e) => setBorradores((prev) => ({ ...prev, [k]: e.target.value }))}
        onBlur={confirmar}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") {
            setBorradores((prev) => {
              const copia = { ...prev };
              delete copia[k];
              return copia;
            });
            e.currentTarget.blur();
          }
        }}
      />
    );
  }

  const selectorVista = datos?.configurado && datos.embudo ? (
    <div className="vista-selector" role="group" aria-label="Vista">
      <button
        type="button"
        className={`vista-opcion${vista === "tabla" ? " vista-opcion-activa" : ""}`}
        aria-pressed={vista === "tabla"}
        onClick={() => elegirVista("tabla")}
      >
        <IconoVistaTabla className="icono-inline" />
        Tabla
      </button>
      <button
        type="button"
        className={`vista-opcion${vista === "embudo" ? " vista-opcion-activa" : ""}`}
        aria-pressed={vista === "embudo"}
        onClick={() => elegirVista("embudo")}
      >
        <IconoVistaEmbudo className="icono-inline" />
        Embudo
      </button>
    </div>
  ) : null;

  const enTabla = vista === "tabla" || !(datos?.configurado && datos.embudo);

  const botonTarjeta =
    !enTabla && esAdmin ? (
      <button type="button" className="boton-secundario-claro pf-accion" onClick={() => setEditorTarjeta(true)}>
        Vista de la tarjeta
      </button>
    ) : null;

  // Masivo de WhatsApp, a la vista en la barra: a las filas elegidas o, si no hay, a todas las del filtro.
  const botonMasivo =
    esAdmin && datos?.configurado && datos.embudo ? (
      <button
        type="button"
        className="boton-guardar pf-accion"
        disabled={datos.total === 0}
        title="Manda una plantilla de WhatsApp a las filas elegidas o, si no eliges ninguna, a todas las del filtro."
        onClick={abrirMasivo}
      >
        <IconoMensaje className="icono-inline" />
        {enTabla && seleccion.length > 0 ? `Enviar WhatsApp a ${seleccion.length.toLocaleString("es-MX")}` : "Enviar WhatsApp"}
      </button>
    ) : null;

  const menuVistas = datos?.configurado && datos.embudo ? (
    <MenuVistas sucursalId={sucursalId} capturar={capturarVista} aplicar={aplicarVista} onError={(m) => mostrarAviso("error", m)} />
  ) : null;

  // Con filas elegidas en la tabla, el masivo ya está en la barra de la selección: no se repite arriba.
  const masivoEnSeleccion = enTabla && seleccion.length > 0;
  const campoOrden = orden && datos?.configurado ? datos.campos.find((c) => c.nombre_tecnico === orden.columna) : undefined;

  // El embudo ocupa lo que queda de pantalla debajo de la cabecera: así solo se desplazan sus columnas.
  const mostrarEmbudo = Boolean(datos?.configurado && !enTabla);
  const raizRef = useRef<HTMLDivElement>(null);
  const embudoRef = useRef<HTMLDivElement>(null);
  const [inicioEmbudo, setInicioEmbudo] = useState<number | null>(null);
  useLayoutEffect(() => {
    const raiz = raizRef.current;
    const el = embudoRef.current;
    if (!mostrarEmbudo || !raiz || !el) return;
    const medir = () => setInicioEmbudo(Math.round(el.getBoundingClientRect().top + window.scrollY));
    medir();
    const obs = new ResizeObserver(medir);
    obs.observe(raiz);
    window.addEventListener("resize", medir);
    return () => {
      obs.disconnect();
      window.removeEventListener("resize", medir);
    };
  }, [mostrarEmbudo]);

  const campoOpciones = (nombre: string): Opcion[] =>
    (datos?.configurado ? datos.campos.find((c) => c.nombre_tecnico === nombre)?.opciones : null) ?? [];
  const idsFilas = datos?.configurado ? datos.filas.map((f) => String(f.id)) : [];
  const todasMarcadas = idsFilas.length > 0 && idsFilas.every((i) => seleccion.includes(i));
  const alternarFila = (id: string) => setSeleccion((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  return (
    <div ref={raizRef} className="pagina-formulario pt-base-datos">
      {error && (
        <div className="aviso-formulario">
          <Alerta tipo="error">{error}</Alerta>
        </div>
      )}

      {!datos && !error && <Cargador />}

      {datos && !datos.configurado && (
        <div className="marcador">
          <strong>Todavía no hay leads para tu sucursal</strong>
          <span>Cuando el administrador de la plataforma dé de alta tu base, aparecerán aquí.</span>
        </div>
      )}

      {/* Panel de filtrado configurado por el admin: filtros, KPIs y botones rápidos. */}
      {datos?.configurado && hayPanel && (
        <>
          <PanelFiltros
            items={itemsActuales}
            campos={campos}
            estado={estadoP}
            escritos={escritos}
            kpis={kpis}
            visibilidad={visibilidad}
            onEscribir={(id, texto) => setEscritos((prev) => ({ ...prev, [id]: texto }))}
            onSeleccion={alElegir}
            onAplicarFecha={alAplicarFecha}
            onLimpiarFecha={alLimpiarFecha}
            onBoton={alPulsarBoton}
            cargarValores={cargarValores}
            puedeLimpiar={puedeLimpiar}
            onLimpiar={limpiarTodo}
            conteo={
              <>
              <span className="pf-conteo">
                <strong>{datos.total.toLocaleString("es-MX")}</strong>{" "}
                {datos.embudo ? (datos.total === 1 ? "lead" : "leads") : datos.total === 1 ? "registro" : "registros"}
              </span>
              {enTabla && orden && (
                <button
                  type="button"
                  className="bd-chip-orden"
                  aria-label={`Quitar orden${campoOrden ? ` por ${campoOrden.nombre_visible}` : ""}`}
                  onClick={() => setOrden(null)}
                >
                  Orden: {campoOrden?.nombre_visible ?? orden.columna} ({orden.dir === "asc" ? "ascendente" : "descendente"})
                  <IconoXMarca className="icono-inline" />
                </button>
              )}
              </>
            }
            acciones={
              <>
              {menuVistas}
              {selectorVista}
              <button
                ref={visibilidadRef}
                type="button"
                className="boton-secundario-claro pf-accion"
                aria-expanded={menuVisibilidad}
                onClick={() => setMenuVisibilidad((v) => !v)}
              >
                <IconoPaneles className="icono-inline" />
                Personalizar
                <IconoChevron className="icono-inline" />
              </button>
              {menuVisibilidad && (
                <Flotante
                  ancla={visibilidadRef}
                  onCerrar={() => setMenuVisibilidad(false)}
                  anchoMinimo={300}
                  className="pf-visibilidad pt-base-datos bd-personalizar"
                >
                  {!enTabla && esAdmin && (
                    <div className="bd-personalizar-grupo">
                      <div className="pf-visibilidad-titulo">Tarjeta del embudo</div>
                      <button
                        type="button"
                        className="bd-personalizar-opcion"
                        onClick={() => {
                          setMenuVisibilidad(false);
                          setEditorTarjeta(true);
                        }}
                      >
                        <strong>Diseño de la tarjeta</strong>
                        <small>Elige qué datos se ven en cada tarjeta. Lo ve toda la sucursal.</small>
                      </button>
                    </div>
                  )}
                  <div className="pf-visibilidad-titulo">Mostrar u ocultar bloques</div>
                  <div className="pf-visibilidad-ayuda">Solo cambia lo que ves tú en este navegador.</div>
                  {SECCIONES.map((s) => (
                    <label key={s.clave} className="pf-visibilidad-fila">
                      <span>
                        <strong>{TEXTO_BLOQUE[s.clave]?.titulo ?? s.titulo}</strong>
                        <small>{TEXTO_BLOQUE[s.clave]?.descripcion ?? s.descripcion}</small>
                      </span>
                      <span className="pf-interruptor">
                        <input
                          type="checkbox"
                          checked={visibilidad[s.clave]}
                          onChange={(e) => setVisibilidad((v) => ({ ...v, [s.clave]: e.target.checked }))}
                        />
                        <span />
                      </span>
                    </label>
                  ))}
                </Flotante>
              )}
              {botonMasivo && !masivoEnSeleccion && (
                <>
                  <span className="bd-divisor" aria-hidden="true" />
                  {botonMasivo}
                </>
              )}
              </>
            }
          />
        </>
      )}

      {/* Barra genérica (búsqueda y filtros por columna): solo si la sucursal no tiene panel. */}
      {datos?.configurado && itemsPanel !== null && !hayPanel && (
        <div className="tabla-barra">
          {selectorVista}
          {botonTarjeta}
          {menuVistas}
          <label className="tabla-buscar">
            <IconoBuscar className="icono-inline" />
            <input
              type="text"
              placeholder="Buscar en la tabla…"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
            />
            {busqueda && (
              <button type="button" className="tabla-buscar-limpiar" aria-label="Borrar búsqueda" onClick={() => setBusqueda("")}>
                <IconoXMarca className="icono-inline" />
              </button>
            )}
          </label>

          <div className="filtro-ancla">
            <button
              type="button"
              className="boton-secundario-claro boton-con-icono"
              onClick={() => setPanel((p) => ({ abierto: !p.abierto || p.editar !== null, editar: null }))}
            >
              <IconoFiltro className="icono-inline" />
              Filtros{filtros.length > 0 ? ` (${filtros.length})` : ""}
            </button>
            {panel.abierto && (
              <PanelFiltro
                key={panel.editar?.columna ?? "nuevo"}
                sucursalId={sucursalId}
                campos={datos.campos}
                inicial={panel.editar}
                yaFiltradas={filtros.map((f) => f.columna)}
                onAplicar={aplicarFiltro}
                onCerrar={() => setPanel({ abierto: false, editar: null })}
              />
            )}
          </div>

          {filtros.map((f) => {
            const campo = datos.campos.find((c) => c.nombre_tecnico === f.columna);
            if (!campo) return null;
            return (
              <span key={f.columna} className="filtro-pill">
                <button
                  type="button"
                  className="filtro-pill-texto"
                  onClick={() => setPanel({ abierto: true, editar: f })}
                >
                  <strong>{campo.nombre_visible}:</strong> {resumenFiltro(campo, f)}
                </button>
                <button type="button" className="filtro-pill-quitar" aria-label={`Quitar filtro de ${campo.nombre_visible}`} onClick={() => quitarFiltro(f.columna)}>
                  <IconoXMarca className="icono-inline" />
                </button>
              </span>
            );
          })}

          {hayCriterios && (
            <button type="button" className="boton-tenue" onClick={limpiarTodo}>
              Limpiar
            </button>
          )}
        </div>
      )}

      {/* Cómo van los masivos: arriba de los datos, para que se vea también con el embudo. */}
      {esAdmin && datos?.configurado && datos.embudo && <MasivosEnCurso sucursalId={sucursalId} refresco={refrescoMasivos} />}

      {datos?.configurado && enTabla && datos.filas.length === 0 && (
        <div className="marcador">
          {hayCriterios ? (
            <>
              <strong>Sin resultados</strong>
              <span>Ningún registro coincide con la búsqueda o los filtros aplicados.</span>
              <button type="button" className="boton-secundario-claro" onClick={limpiarTodo}>
                Limpiar filtros
              </button>
            </>
          ) : (
            <>
              <strong>{datos.nombre_visible}</strong>
              <span>Todavía no hay registros.</span>
            </>
          )}
        </div>
      )}

      {datos?.configurado && !enTabla && (
        <div
          ref={embudoRef}
          className="bd-embudo"
          style={inicioEmbudo !== null ? ({ "--alto-cabecera-bd": `${inicioEmbudo}px` } as CSSProperties) : undefined}
        >
          <Embudo
            sucursalId={sucursalId}
            parametros={parametrosFiltro}
            version={`${parametrosFiltro().toString()}|${refrescos}`}
            onAviso={mostrarAviso}
            onAbrir={setFichaId}
          />
        </div>
      )}

      {datos?.configurado && enTabla && datos.embudo && seleccion.length > 0 && (
        <AccionesMasivas
          sucursalId={sucursalId}
          ids={seleccion}
          total={datos.total}
          onElegirTodas={elegirTodasDelFiltro}
          onEnviarPlantilla={esAdmin ? abrirMasivo : undefined}
          etapas={campoOpciones("etapa_embudo")}
          motivos={campoOpciones("motivo_perdida")}
          ejecutivos={campoOpciones("ejecutivo")}
          onLimpiar={() => setSeleccion([])}
          onError={(m) => mostrarAviso("error", m)}
          onListo={(m) => {
            mostrarAviso("ok", m);
            setSeleccion([]);
            cargarRef.current();
            setRefrescos((n) => n + 1);
          }}
        />
      )}

      {datos?.configurado && enTabla && datos.filas.length > 0 && (
        <>
          <div className={`tabla-envoltura${cargando ? " tabla-cargando" : ""}`}>
            <table className="tabla tabla-datos">
              <thead>
                <tr>
                  {datos.embudo && (
                    <th className="col-casilla">
                      <input
                        type="checkbox"
                        aria-label="Elegir todas las filas de esta página"
                        checked={todasMarcadas}
                        onChange={() => setSeleccion(todasMarcadas ? seleccion.filter((i) => !idsFilas.includes(i)) : [...new Set([...seleccion, ...idsFilas])])}
                      />
                    </th>
                  )}
                  {datos.campos.map((c) => {
                    const ordenada = orden?.columna === c.nombre_tecnico ? orden.dir : null;
                    return (
                      <th
                        key={c.nombre_tecnico}
                        className={c.origen === "back" ? "col-editable" : undefined}
                        aria-sort={ordenada === "asc" ? "ascending" : ordenada === "desc" ? "descending" : "none"}
                      >
                        <button type="button" className="th-orden" onClick={() => alternarOrden(c.nombre_tecnico)}>
                          {c.nombre_visible}
                          <IconoChevron className={`th-flecha${ordenada ? ` th-flecha-${ordenada}` : ""}`} />
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {datos.filas.map((fila) => {
                  const id = String(fila.id);
                  return (
                    <tr key={id} className={seleccion.includes(id) ? "fila-elegida" : undefined}>
                      {datos.embudo && (
                        <td className="col-casilla">
                          <input type="checkbox" aria-label="Elegir esta fila" checked={seleccion.includes(id)} onChange={() => alternarFila(id)} />
                        </td>
                      )}
                      {datos.campos.map((c) => (
                        <td key={c.nombre_tecnico} className={c.origen === "back" ? "col-editable" : undefined}>
                          {c.nombre_tecnico === "cliente" && datos.embudo ? (
                            <button type="button" className="celda-enlace celda-cliente" onClick={() => setFichaId(id)}>
                              <span className="celda-avatar">{iniciales(fila.cliente)}</span>
                              <span className="celda-cliente-nombre" title={formatearValor(fila.cliente, "texto")}>
                                {formatearValor(fila.cliente, "texto")}
                              </span>
                            </button>
                          ) : c.origen === "back"
                            ? celdaEditable(fila, c)
                            : c.tipo === "texto" && c.editor_tipo === "lista"
                              ? (() => {
                                  const v = fila[c.nombre_tecnico];
                                  const color = (c.opciones ?? []).find((o) => o.valor === v)?.color;
                                  return v && color ? <Chip texto={String(v)} color={color} /> : formatearValor(v, c.tipo);
                                })()
                              : formatearValor(fila[c.nombre_tecnico], c.tipo)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <footer className="barra-acciones">
            <p>
              {(datos.pagina - 1) * datos.limite + 1}–{Math.min(datos.pagina * datos.limite, datos.total)} de {datos.total}
            </p>
            <div className="pagina-acciones">
              <button
                type="button"
                className="boton-secundario-claro"
                disabled={pagina <= 1}
                onClick={() => setPagina((p) => p - 1)}
              >
                Anterior
              </button>
              <button
                type="button"
                className="boton-secundario-claro"
                disabled={datos.pagina * datos.limite >= datos.total}
                onClick={() => setPagina((p) => p + 1)}
              >
                Siguiente
              </button>
            </div>
          </footer>
        </>
      )}

      {fichaId && (
        <FichaOportunidad
          sucursalId={sucursalId}
          oportunidadId={fichaId}
          onCerrar={() => setFichaId(null)}
          onCambio={() => {
            cargarRef.current();
            setRefrescos((n) => n + 1);
          }}
        />
      )}

      {masivo && (
        <EnviarMasivo
          sucursalId={sucursalId}
          ids={masivo.ids}
          descripcion={masivo.descripcion}
          onCerrar={() => setMasivo(null)}
          onEnviado={(m) => {
            setMasivo(null);
            setSeleccion([]);
            mostrarAviso("ok", m);
            setRefrescoMasivos((n) => n + 1);
          }}
        />
      )}

      {editorTarjeta && (
        <EditorTarjeta
          sucursalId={sucursalId}
          onCerrar={() => setEditorTarjeta(false)}
          onGuardado={() => {
            setEditorTarjeta(false);
            setRefrescos((n) => n + 1);
            mostrarAviso("ok", "Diseño de la tarjeta guardado");
          }}
        />
      )}

      {aviso && (
        <div className={`aviso-flotante aviso-flotante-${aviso.tipo}`} role="status">
          {aviso.tipo === "ok" ? <IconoCheck className="icono-inline" /> : <IconoAlerta className="icono-inline" />}
          {aviso.texto}
        </div>
      )}
    </div>
  );
}
