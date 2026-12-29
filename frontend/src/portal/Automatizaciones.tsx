import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import Alerta from "../componentes/Alerta";
import Cargador from "../componentes/Cargador";
import EstadoGuardado from "../componentes/EstadoGuardado";
import Interruptor from "../componentes/Interruptor";
import { IconoAlerta, IconoCheck, IconoXMarca } from "../componentes/Iconos";
import { apiFetch } from "../lib/api";
import EtapasVehiculo from "./EtapasVehiculo";
import DefinirCampanas from "./DefinirCampanas";
import PrimerMensajeAutomatico from "./PrimerMensajeAutomatico";
import SinRespuestaLlamada from "./SinRespuestaLlamada";
import SeguimientoContactado from "./SeguimientoContactado";
import ReglasContrato from "./ReglasContrato";
import { usePortal } from "./PortalProvider";

type TipoAuto = "tarea" | "pregunta" | "whatsapp";
/** Lo que se configura aquí: tareas y preguntas para el ejecutivo. Los mensajes de WhatsApp los manda el admin a mano. */
type Pestana = "tarea" | "pregunta";
type Cfg = Record<string, unknown>;

type Evento = "entra_etapa" | "tiempo_en_etapa";
type Automatizacion = { id?: string; clave: string; evento: Evento; tipo: TipoAuto; nombre: string; activa: boolean; config: Cfg };
type EtapaApi = {
  id: string;
  nombre: string;
  color: string;
  tipo: "abierta" | "ganada" | "perdida";
  tiempo_max_horas: number | null;
  automatizaciones: { id: string; evento: Evento; tipo: TipoAuto; nombre: string; activa: boolean; config: Cfg }[];
};
type Respuesta = {
  etapas: EtapaApi[];
  destinos: { nombre_tecnico: string; nombre_visible: string; tipo: string }[];
  tipos_respuesta: string[];
  /** De dónde salen las campañas: «bigquery» (base maestra) o «web» (reglas de «Definir campañas»). */
  campanas_fuente: "bigquery" | "web";
};

const PESTANAS: { tipo: Pestana; titulo: string; ayuda: string; vacio: string }[] = [
  {
    tipo: "tarea",
    titulo: "Tareas",
    ayuda: "Cada tarea se le asigna sola al ejecutivo encargado del lead: al entrar al estado o después del tiempo que elijas.",
    vacio: "Sin tareas automáticas en este estado.",
  },
  {
    tipo: "pregunta",
    titulo: "Preguntas",
    ayuda: "Preguntas que el ejecutivo debe hacerle al cliente. La respuesta puede quedar registrada en una columna de la tabla.",
    vacio: "Sin preguntas en este estado.",
  },
];

const ETIQUETA_RESPUESTA: Record<string, string> = {
  texto: "Texto libre",
  opcion: "Una opción de una lista",
  fecha: "Fecha",
  numero: "Número",
  si_no: "Sí / No",
};

// Apartados: el primer mensaje automático, el mensaje por llamadas sin respuesta, el seguimiento de los «Contactado», las
// reglas del contrato (pago y póliza), las automatizaciones por estado, las etapas del vehículo y, si la web define las
// campañas, «Definir campañas».
type Apartado = "primer" | "sin_respuesta" | "seguimiento" | "contrato" | "etapas" | "vehiculo" | "definir";

/** Los apartados agrupados por lo que hacen: mensajes que salen solos, tareas para el equipo y catálogos. */
const GRUPOS: { titulo: string; apartados: { id: Apartado; nombre: string }[] }[] = [
  {
    titulo: "Mensajes automáticos de WhatsApp",
    apartados: [
      { id: "primer", nombre: "Primer mensaje" },
      { id: "sin_respuesta", nombre: "Sin respuesta a la llamada" },
      { id: "seguimiento", nombre: "Seguimiento" },
      { id: "contrato", nombre: "Contrato" },
    ],
  },
  { titulo: "Tareas automáticas", apartados: [{ id: "etapas", nombre: "Tareas por estado" }] },
  {
    titulo: "Catálogos",
    apartados: [
      { id: "vehiculo", nombre: "Etapas del vehículo" },
      { id: "definir", nombre: "Definir campañas" },
    ],
  },
];

let contador = 0;
const nuevaClave = () => `n${++contador}`;

function configInicial(tipo: Pestana): Cfg {
  if (tipo === "tarea") return { titulo: "", descripcion: "", vence_horas: 24, horas: null, solo_sin_contacto: false, aplicar_a_existentes: false };
  return { texto: "", tipo_respuesta: "texto", opciones: [], campo_destino: null, obligatoria: false, vence_horas: null, horas: null, solo_sin_contacto: false, aplicar_a_existentes: false };
}

function aLocal(a: EtapaApi["automatizaciones"][number]): Automatizacion {
  return { ...a, clave: a.id };
}

/**
 * Automatizaciones por etapa: "Cuando una oportunidad entra a esta etapa → entonces…".
 * Lo que se guarda aquí lo ejecuta el motor del servidor: tareas y preguntas para el
 * ejecutivo encargado. No hay envíos automáticos de WhatsApp: los manda el admin a mano.
 */
export default function Automatizaciones() {
  const { portal } = usePortal();
  const sucursalId = portal!.id;

  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [etapaId, setEtapaId] = useState<string | null>(null);
  const [pestana, setPestana] = useState<Pestana>("tarea");
  const [borradores, setBorradores] = useState<Record<string, Automatizacion[]>>({});
  const [sucias, setSucias] = useState<Set<string>>(new Set());
  const [guardando, setGuardando] = useState(false);
  // «de» solo dice dónde se muestra el aviso: el del tiempo máximo va junto a su campo, el de las tareas al pie.
  const [aviso, setAviso] = useState<{ tipo: "ok" | "error"; texto: string; de?: "tiempo" } | null>(null);
  const [sla, setSla] = useState<Record<string, string>>({});
  const [apartadoElegido, setApartado] = useState<Apartado>(() => {
    try {
      const guardado = sessionStorage.getItem("portal.automatizaciones.apartado");
      return guardado === "primer" || guardado === "sin_respuesta" || guardado === "seguimiento" || guardado === "contrato" || guardado === "vehiculo" || guardado === "definir"
        ? guardado
        : "etapas";
    } catch {
      return "etapas";
    }
  });
  // «Definir campañas» solo existe cuando la web define las campañas; si vienen de la base maestra, no se muestra.
  const definirVisible = datos?.campanas_fuente === "web";
  const apartado: Apartado = apartadoElegido === "definir" && !definirVisible ? "etapas" : apartadoElegido;
  const elegirApartado = (a: Apartado) => {
    setApartado(a);
    try {
      sessionStorage.setItem("portal.automatizaciones.apartado", a);
    } catch {
      // sin persistencia; no afecta el funcionamiento
    }
  };
  // Navegación en tres grupos rotulados; cada grupo es una fila de pestañas subrayadas.
  const apartados = (
    <nav className="pt-auto-nav" aria-label="Apartados de automatizaciones">
      {GRUPOS.map((g) => (
        <div key={g.titulo} className="pt-auto-nav-grupo" role="group" aria-label={g.titulo}>
          <span className="pt-auto-nav-titulo" aria-hidden="true">
            {g.titulo}
          </span>
          <div className="pt-auto-nav-opciones">
            {g.apartados
              .filter((a) => a.id !== "definir" || definirVisible)
              .map((a) => (
                <button
                  key={a.id}
                  type="button"
                  aria-current={apartado === a.id ? "true" : undefined}
                  className={`pt-auto-nav-opcion${apartado === a.id ? " pt-auto-nav-opcion-activa" : ""}`}
                  onClick={() => elegirApartado(a.id)}
                >
                  {a.nombre}
                </button>
              ))}
          </div>
        </div>
      ))}
    </nav>
  );

  async function guardarSla(e: EtapaApi) {
    const texto = (sla[e.id] ?? String(e.tiempo_max_horas ?? "")).trim();
    const horas = texto === "" ? null : Number(texto);
    if (horas !== null && (!Number.isInteger(horas) || horas < 1)) {
      setAviso({ tipo: "error", texto: "El tiempo máximo debe ser un número entero de horas, o vacío para no tener límite.", de: "tiempo" });
      return;
    }
    try {
      await apiFetch(`/api/admin/sucursales/${sucursalId}/crm/etapas/${e.id}/sla`, { method: "PUT", body: JSON.stringify({ tiempo_max_horas: horas }) });
      setDatos((d) => (d ? { ...d, etapas: d.etapas.map((x) => (x.id === e.id ? { ...x, tiempo_max_horas: horas } : x)) } : d));
      setSla((s) => {
        const copia = { ...s };
        delete copia[e.id];
        return copia;
      });
      setAviso({ tipo: "ok", texto: horas === null ? "Sin tiempo máximo en este estado." : `Tiempo máximo: ${horas} h.`, de: "tiempo" });
    } catch (err) {
      setAviso({ tipo: "error", texto: err instanceof Error ? err.message : "No se pudo guardar el tiempo máximo.", de: "tiempo" });
    }
  }

  function cargar() {
    apiFetch<Respuesta>(`/api/admin/sucursales/${sucursalId}/crm/automatizaciones`)
      .then((d) => {
        setDatos(d);
        setBorradores(Object.fromEntries(d.etapas.map((e) => [e.id, e.automatizaciones.map(aLocal)])));
        setSucias(new Set());
        setEtapaId((actual) => actual ?? d.etapas[0]?.id ?? null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudo cargar."));
  }
  useEffect(cargar, [sucursalId]);

  const etapa = datos?.etapas.find((e) => e.id === etapaId) ?? null;
  const items = etapaId ? (borradores[etapaId] ?? []) : [];
  const delTipo = useMemo(() => items.filter((i) => i.tipo === pestana), [items, pestana]);
  const sucia = etapaId ? sucias.has(etapaId) : false;

  function cambiar(fn: (prev: Automatizacion[]) => Automatizacion[]) {
    if (!etapaId) return;
    setBorradores((b) => ({ ...b, [etapaId]: fn(b[etapaId] ?? []) }));
    setSucias((s) => new Set(s).add(etapaId));
    setAviso(null);
  }
  const actualizar = (clave: string, cambios: Partial<Automatizacion>) =>
    cambiar((prev) => prev.map((i) => (i.clave === clave ? { ...i, ...cambios } : i)));
  const actualizarCfg = (clave: string, cambios: Cfg) =>
    cambiar((prev) => prev.map((i) => (i.clave === clave ? { ...i, config: { ...i.config, ...cambios } } : i)));

  function agregar() {
    cambiar((prev) => [...prev, { clave: nuevaClave(), evento: "entra_etapa", tipo: pestana, nombre: "", activa: false, config: configInicial(pestana) }]);
  }

  async function guardar() {
    if (!etapaId) return;
    setGuardando(true);
    setAviso(null);
    try {
      await apiFetch(`/api/admin/sucursales/${sucursalId}/crm/automatizaciones/${etapaId}`, {
        method: "PUT",
        body: JSON.stringify({
          items: items.map((i) => ({ ...(i.id ? { id: i.id } : {}), evento: i.evento, tipo: i.tipo, nombre: i.nombre, activa: i.activa, config: i.config })),
        }),
      });
      cargar();
      setAviso({ tipo: "ok", texto: "Cambios guardados." });
    } catch (err) {
      setAviso({ tipo: "error", texto: err instanceof Error ? err.message : "No se pudo guardar." });
    } finally {
      setGuardando(false);
    }
  }

  // Cada apartado se pinta debajo de la misma navegación.
  function vistaEstados(): ReactNode {
    const cabecera = (
      <header className="pt-auto-cab">
        <h2>Tareas por estado</h2>
        <p>Tareas y preguntas que se crean solas para el ejecutivo encargado cuando un lead entra a un estado o lleva tiempo en él.</p>
      </header>
    );
    if (error) {
      return (
        <>
          {cabecera}
          <Alerta tipo="error">{error}</Alerta>
        </>
      );
    }
    if (!datos) {
      return (
        <>
          {cabecera}
          <Cargador />
        </>
      );
    }

    const info = PESTANAS.find((p) => p.tipo === pestana)!;
    const cuenta = (e: EtapaApi) => (borradores[e.id] ?? []).length;
    const avisoTiempo = aviso?.de === "tiempo" ? aviso : null;
    const avisoTareas = aviso && aviso.de !== "tiempo" ? aviso : null;
    // El tiempo escrito y aún sin guardar (solo para avisarlo junto al campo).
    const tiempoSucio = etapa ? sla[etapa.id] !== undefined && sla[etapa.id].trim() !== String(etapa.tiempo_max_horas ?? "") : false;

    return (
      <>
        {cabecera}

        <div className="auto">
          <nav className="auto-etapas" aria-label="Estados del lead">
            {datos.etapas.map((e) => (
              <button
                key={e.id}
                type="button"
                className={`auto-etapa${e.id === etapaId ? " auto-etapa-activa" : ""}`}
                aria-current={e.id === etapaId ? "true" : undefined}
                style={{ "--etapa": e.color } as CSSProperties}
                onClick={() => setEtapaId(e.id)}
              >
                <span className="auto-etapa-punto" />
                <span className="auto-etapa-nombre">{e.nombre}</span>
                {cuenta(e) > 0 && <span className="auto-etapa-cuenta">{cuenta(e)}</span>}
                {sucias.has(e.id) && <span className="auto-etapa-sucia" role="img" aria-label="Cambios sin guardar" title="Cambios sin guardar" />}
              </button>
            ))}
          </nav>

          {etapa && (
            <section className="auto-panel">
              <header className="auto-panel-cab">
                <h3 className="pt-auto-estado">
                  Cuando un lead está en
                  <span className="pt-auto-estado-chip" style={{ "--etapa": etapa.color } as CSSProperties}>
                    <span className="pt-auto-estado-punto" aria-hidden="true" />
                    {etapa.nombre}
                  </span>
                </h3>
              </header>

              {etapa.tipo === "abierta" && (
                <div className="pt-auto-tiempo">
                  <div className="pt-auto-tiempo-texto">
                    <h4>Tiempo máximo en este estado</h4>
                    <p>Pasado ese tiempo, el lead aparece como fuera de tiempo en el embudo y en los reportes.</p>
                    <p className="pt-auto-tiempo-nota">Se guarda aparte de las tareas, con su propio botón.</p>
                  </div>
                  <div className="pt-auto-tiempo-campo">
                    <label className="auto-campo">
                      <span>Horas</span>
                      <input
                        type="number"
                        min={1}
                        className="auto-input"
                        placeholder="Sin límite"
                        value={sla[etapa.id] ?? (etapa.tiempo_max_horas ?? "")}
                        onChange={(e) => setSla((s) => ({ ...s, [etapa.id]: e.target.value }))}
                      />
                    </label>
                    <button type="button" className="boton-secundario-claro" onClick={() => guardarSla(etapa)}>
                      Guardar tiempo
                    </button>
                  </div>
                  {avisoTiempo?.tipo === "error" ? (
                    <p className="barra-estado barra-estado-error pt-auto-tiempo-estado" aria-live="polite">
                      <IconoAlerta className="icono-inline" />
                      {avisoTiempo.texto}
                    </p>
                  ) : tiempoSucio ? (
                    <p className="barra-estado barra-estado-pendiente pt-auto-tiempo-estado" aria-live="polite">
                      Tiempo sin guardar.
                    </p>
                  ) : avisoTiempo ? (
                    <p className="barra-estado barra-estado-ok pt-auto-tiempo-estado" aria-live="polite">
                      <IconoCheck className="icono-inline" />
                      {avisoTiempo.texto}
                    </p>
                  ) : null}
                </div>
              )}

              <div className="auto-pestanas" role="tablist">
                {PESTANAS.map((p) => {
                  const n = items.filter((i) => i.tipo === p.tipo).length;
                  return (
                    <button
                      key={p.tipo}
                      type="button"
                      role="tab"
                      aria-selected={pestana === p.tipo}
                      className={`auto-pestana${pestana === p.tipo ? " auto-pestana-activa" : ""}`}
                      onClick={() => setPestana(p.tipo)}
                    >
                      {p.titulo}
                      {n > 0 && <span className="auto-pestana-n">{n}</span>}
                    </button>
                  );
                })}
              </div>
              <p className="pt-auto-pestana-ayuda">{info.ayuda}</p>

              {delTipo.length === 0 && <p className="auto-vacio">{info.vacio}</p>}

              {delTipo.map((a) => (
                <article key={a.clave} className="auto-tarjeta">
                  <div className="auto-tarjeta-cab">
                    <input
                      type="text"
                      className="auto-input auto-nombre"
                      placeholder="Nombre para reconocerla"
                      aria-label="Nombre de la automatización"
                      value={a.nombre}
                      maxLength={120}
                      onChange={(e) => actualizar(a.clave, { nombre: e.target.value })}
                    />
                    <Interruptor etiqueta={a.activa ? "Encendida" : "Apagada"} activo={a.activa} onChange={(v) => actualizar(a.clave, { activa: v })} />
                    <button
                      type="button"
                      className="auto-quitar"
                      aria-label="Quitar automatización"
                      onClick={() => cambiar((prev) => prev.filter((i) => i.clave !== a.clave))}
                    >
                      <IconoXMarca className="icono-inline" />
                    </button>
                  </div>

                  <Disparo
                    evento={a.evento}
                    cfg={a.config}
                    onEvento={(evento) => actualizar(a.clave, { evento })}
                    onCfg={(c) => actualizarCfg(a.clave, c)}
                  />

                  {a.tipo === "tarea" && <EditorTarea cfg={a.config} onCambio={(c) => actualizarCfg(a.clave, c)} />}
                  {a.tipo === "pregunta" && (
                    <EditorPregunta cfg={a.config} destinos={datos.destinos} onCambio={(c) => actualizarCfg(a.clave, c)} />
                  )}
                </article>
              ))}

              <button type="button" className="boton-secundario-claro auto-agregar" onClick={agregar}>
                Agregar {pestana === "tarea" ? "tarea" : "pregunta"}
              </button>

              {/* El guardado de las tareas y preguntas de este estado, pegado al pie mientras se edita. */}
              <footer className="pt-auto-pie">
                <EstadoGuardado
                  error={avisoTareas?.tipo === "error" ? avisoTareas.texto : null}
                  guardado={avisoTareas?.tipo === "ok"}
                  pendiente={sucia}
                  reposo="Sin cambios por guardar."
                />
                <button type="button" className="boton-guardar" disabled={!sucia || guardando} onClick={guardar}>
                  {guardando ? "Guardando…" : "Guardar cambios"}
                </button>
              </footer>
            </section>
          )}
        </div>
      </>
    );
  }

  let contenido: ReactNode;
  if (apartado === "definir") contenido = <DefinirCampanas />;
  else if (apartado === "primer") contenido = <PrimerMensajeAutomatico />;
  else if (apartado === "sin_respuesta") contenido = <SinRespuestaLlamada />;
  else if (apartado === "seguimiento") contenido = <SeguimientoContactado />;
  else if (apartado === "contrato") contenido = <ReglasContrato />;
  else if (apartado === "vehiculo") contenido = <EtapasVehiculo />;
  else contenido = vistaEstados();

  return (
    <div className="pagina-formulario pt-automatizaciones pantalla-fija">
      {apartados}
      {/* Al cambiar de apartado, el contenido empieza desde arriba. */}
      <div key={apartado} className="pantalla-fija-cuerpo">
        {contenido}
      </div>
    </div>
  );
}

function CampoHoras({ valor, onChange, etiqueta }: { valor: unknown; onChange: (v: number | null) => void; etiqueta: string }) {
  return (
    <label className="auto-campo">
      <span>{etiqueta}</span>
      <input
        type="number"
        min={0}
        className="auto-input"
        placeholder="Sin plazo"
        value={typeof valor === "number" ? valor : ""}
        onChange={(e) => onChange(e.target.value === "" ? null : Math.max(0, Math.floor(Number(e.target.value))))}
      />
    </label>
  );
}

function EditorTarea({ cfg, onCambio }: { cfg: Cfg; onCambio: (c: Cfg) => void }) {
  return (
    <div className="auto-cuerpo">
      <label className="auto-campo auto-campo-ancho">
        <span>Título de la tarea</span>
        <input
          type="text"
          className="auto-input"
          placeholder="Ej. Llamar a {cliente}"
          maxLength={160}
          value={String(cfg.titulo ?? "")}
          onChange={(e) => onCambio({ titulo: e.target.value })}
        />
        <small>Puedes usar {"{cliente}"}, {"{vin}"}, {"{campana}"} y {"{agencia}"}.</small>
      </label>
      <label className="auto-campo auto-campo-ancho">
        <span>Descripción (opcional)</span>
        <textarea
          className="auto-input"
          rows={2}
          maxLength={1000}
          value={String(cfg.descripcion ?? "")}
          onChange={(e) => onCambio({ descripcion: e.target.value })}
        />
      </label>
      <CampoHoras etiqueta="Plazo para hacerla (horas desde que se crea)" valor={cfg.vence_horas} onChange={(v) => onCambio({ vence_horas: v })} />
    </div>
  );
}

function EditorPregunta({
  cfg,
  destinos,
  onCambio,
}: {
  cfg: Cfg;
  destinos: Respuesta["destinos"];
  onCambio: (c: Cfg) => void;
}) {
  const tipo = String(cfg.tipo_respuesta ?? "texto");
  const opciones = Array.isArray(cfg.opciones) ? (cfg.opciones as string[]) : [];
  const esFecha = tipo === "fecha";
  // Una respuesta de fecha solo va a columnas de fecha, y el resto a las de texto.
  const posibles = destinos.filter((d) => (d.tipo === "fecha") === esFecha);

  return (
    <div className="auto-cuerpo">
      <label className="auto-campo auto-campo-ancho">
        <span>Pregunta para el cliente</span>
        <input
          type="text"
          className="auto-input"
          placeholder="Ej. ¿Qué cobertura le interesa?"
          maxLength={300}
          value={String(cfg.texto ?? "")}
          onChange={(e) => onCambio({ texto: e.target.value })}
        />
      </label>
      <label className="auto-campo">
        <span>Tipo de respuesta</span>
        <select
          className="auto-input"
          value={tipo}
          onChange={(e) => {
            const nuevo = e.target.value;
            // Cambiar de fecha a otro tipo (o al revés) invalida la columna elegida.
            onCambio({ tipo_respuesta: nuevo, campo_destino: (nuevo === "fecha") === esFecha ? cfg.campo_destino : null });
          }}
        >
          {Object.entries(ETIQUETA_RESPUESTA).map(([v, t]) => (
            <option key={v} value={v}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <label className="auto-campo">
        <span>Guardar la respuesta en</span>
        <select
          className="auto-input"
          value={String(cfg.campo_destino ?? "")}
          onChange={(e) => onCambio({ campo_destino: e.target.value || null })}
        >
          <option value="">No guardar en la tabla</option>
          {posibles.map((d) => (
            <option key={d.nombre_tecnico} value={d.nombre_tecnico}>
              {d.nombre_visible}
            </option>
          ))}
        </select>
      </label>
      {tipo === "opcion" && (
        <label className="auto-campo auto-campo-ancho">
          <span>Opciones (una por línea)</span>
          <textarea
            className="auto-input"
            rows={3}
            value={opciones.join("\n")}
            onChange={(e) =>
              onCambio({ opciones: e.target.value.split("\n").map((o) => o.trim()).filter((o) => o !== "").slice(0, 20) })
            }
          />
        </label>
      )}
      <CampoHoras etiqueta="Plazo para responderla (horas desde que se crea)" valor={cfg.vence_horas} onChange={(v) => onCambio({ vence_horas: v })} />
      <div className="auto-campo auto-campo-casilla">
        <Interruptor etiqueta="Respuesta obligatoria" activo={cfg.obligatoria === true} onChange={(v) => onCambio({ obligatoria: v })} />
      </div>
    </div>
  );
}

/** Cuándo se dispara: al entrar a la etapa, o después de un tiempo en ella (recontacto, seguimiento). */
function Disparo({
  evento,
  cfg,
  onEvento,
  onCfg,
}: {
  evento: Evento;
  cfg: Cfg;
  onEvento: (e: Evento) => void;
  onCfg: (c: Cfg) => void;
}) {
  return (
    <div className="auto-cuerpo auto-disparo">
      <label className="auto-campo">
        <span>Cuándo se crea</span>
        <select className="auto-input" value={evento} onChange={(e) => onEvento(e.target.value as Evento)}>
          <option value="entra_etapa">Al entrar al estado</option>
          <option value="tiempo_en_etapa">Después de un tiempo en el estado</option>
        </select>
      </label>
      {evento === "tiempo_en_etapa" && (
        <>
          <label className="auto-campo">
            <span>Horas en el estado</span>
            <input
              type="number"
              min={1}
              className="auto-input"
              placeholder="Ej. 24"
              value={typeof cfg.horas === "number" ? cfg.horas : ""}
              onChange={(e) => onCfg({ horas: e.target.value === "" ? null : Math.max(1, Math.floor(Number(e.target.value))) })}
            />
          </label>
          <div className="auto-campo auto-campo-casilla">
            <Interruptor etiqueta="Solo si nadie ha contactado al cliente desde que entró" activo={cfg.solo_sin_contacto === true} onChange={(v) => onCfg({ solo_sin_contacto: v })} />
          </div>
          <div className="auto-campo auto-campo-casilla">
            <Interruptor etiqueta="Aplicar también a los que ya están en el estado" activo={cfg.aplicar_a_existentes === true} onChange={(v) => onCfg({ aplicar_a_existentes: v })} />
          </div>
          {cfg.aplicar_a_existentes === true && (
            <p className="auto-campo-ancho pt-auto-cuidado">
              <IconoAlerta className="icono-inline" />
              Cuidado: se creará una tarea por cada lead que ya esté en el estado y lleve ese tiempo.
            </p>
          )}
        </>
      )}
    </div>
  );
}
