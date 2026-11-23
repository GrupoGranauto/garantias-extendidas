import { useEffect, useState, type CSSProperties } from "react";
import Alerta from "../componentes/Alerta";
import Cargador from "../componentes/Cargador";
import { IconoAlerta } from "../componentes/Iconos";
import { apiFetch } from "../lib/api";
import HistorialMasivos from "./HistorialMasivos";
import { usePortal } from "./PortalProvider";

type EtapaActual = { id: string; nombre: string; color: string; tipo: string; tiempo_max_horas: number | null; total: number; horas_promedio: number; fuera_sla: number };
type Reporte = {
  periodo: { desde: string; hasta: string };
  embudo_actual: EtapaActual[];
  flujo: { id: string; nombre: string; tipo: string; entradas: number }[];
  ventas: { ganadas: number; perdidas: number; tasa_cierre: number | null };
  motivos_perdida: { motivo: string; total: number }[];
  por_ejecutivo: {
    ejecutivo: string;
    cartera_abierta: number;
    sin_intentar: number;
    llamadas: number;
    whatsapps: number;
    contactos_efectivos: number;
    tareas_pendientes: number;
    tareas_vencidas: number;
    tareas_hechas: number;
  }[];
};
type FilaEjecutivo = Reporte["por_ejecutivo"][number];
type ColumnaEjecutivo = { clave: Exclude<keyof FilaEjecutivo, "ejecutivo">; texto: string; ayuda?: string };

const dia = (d: Date) => d.toISOString().slice(0, 10);
const n = (v: number) => v.toLocaleString("es-MX");

/** Atajos del periodo: solo llenan Desde y Hasta, con la misma cuenta que el periodo de entrada (30 días). */
const ATAJOS: { clave: string; texto: string; rango: () => [string, string] }[] = [
  { clave: "7d", texto: "7 días", rango: () => [dia(new Date(Date.now() - 6 * 86400000)), dia(new Date())] },
  { clave: "30d", texto: "30 días", rango: () => [dia(new Date(Date.now() - 29 * 86400000)), dia(new Date())] },
  {
    clave: "mes",
    texto: "Este mes",
    rango: () => {
      const hoy = new Date();
      return [dia(new Date(hoy.getFullYear(), hoy.getMonth(), 1)), dia(hoy)];
    },
  },
];

function duracion(horas: number): string {
  if (horas < 1) return "menos de 1 h";
  if (horas < 48) return `${Math.round(horas)} h`;
  return `${Math.round(horas / 24)} d`;
}

/** Columnas de «Por ejecutivo», en dos grupos: lo que hay hoy y lo que se hizo en el periodo. */
const COLUMNAS_HOY: ColumnaEjecutivo[] = [
  { clave: "cartera_abierta", texto: "Cartera abierta" },
  { clave: "sin_intentar", texto: "Sin intentar" },
  { clave: "tareas_pendientes", texto: "Tareas pendientes" },
  { clave: "tareas_vencidas", texto: "Vencidas", ayuda: "Tareas pendientes cuya fecha ya pasó (ya cuentan en «Tareas pendientes»)" },
];
const COLUMNAS_PERIODO: ColumnaEjecutivo[] = [
  { clave: "llamadas", texto: "Llamadas" },
  { clave: "whatsapps", texto: "WhatsApp" },
  { clave: "contactos_efectivos", texto: "Contestó el titular", ayuda: "Llamadas y WhatsApp en los que respondió el titular" },
  { clave: "tareas_hechas", texto: "Tareas hechas" },
];

function Barras({ filas, color, escala }: { filas: { clave: string; etiqueta: string; valor: number; color?: string; nota?: string }[]; color?: string; escala?: number }) {
  // Sin `escala`, la barra más larga es la del valor mayor; con ella, cada barra es su parte de ese total.
  const max = Math.max(1, escala ?? 0, ...filas.map((f) => f.valor));
  return (
    <ul className="rep-barras">
      {filas.map((f) => (
        <li key={f.clave}>
          <span className="rep-barra-etiqueta" title={f.etiqueta}>
            {f.etiqueta}
          </span>
          <span className="rep-barra-pista">
            <span className="rep-barra" style={{ width: `${(f.valor / max) * 100}%`, background: f.color ?? color ?? "var(--gris-400)" } as CSSProperties} />
          </span>
          <span className="rep-barra-valor">{n(f.valor)}</span>
          {f.nota && <span className="rep-barra-nota">{f.nota}</span>}
        </li>
      ))}
    </ul>
  );
}

/**
 * Reporte del embudo: dónde está la cartera, qué se movió en el periodo y cómo trabaja cada ejecutivo. El admin ve además
 * sus masivos de WhatsApp.
 */
export default function Reportes() {
  const { portal } = usePortal();
  const sucursalId = portal!.id;

  const [desde, setDesde] = useState(() => dia(new Date(Date.now() - 29 * 86400000)));
  const [hasta, setHasta] = useState(() => dia(new Date()));
  const [datos, setDatos] = useState<Reporte | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [esAdmin, setEsAdmin] = useState(false);
  const [vista, setVista] = useState<"embudo" | "masivos">(() => {
    try {
      return sessionStorage.getItem("portal.reportes.vista") === "masivos" ? "masivos" : "embudo";
    } catch {
      return "embudo";
    }
  });
  const elegirVista = (v: "embudo" | "masivos") => {
    setVista(v);
    try {
      sessionStorage.setItem("portal.reportes.vista", v);
    } catch {
      // sin persistencia; no afecta el funcionamiento
    }
  };
  useEffect(() => {
    apiFetch<{ rol: string }>("/api/perfil")
      .then((p) => setEsAdmin(p.rol === "admin"))
      .catch(() => setEsAdmin(false));
  }, []);
  const verMasivos = esAdmin && vista === "masivos";

  useEffect(() => {
    if (desde > hasta) {
      setError("La fecha inicial no puede ser posterior a la final.");
      return;
    }
    setCargando(true);
    apiFetch<Reporte>(`/api/admin/sucursales/${sucursalId}/crm/reportes/embudo?desde=${desde}&hasta=${hasta}`)
      .then((d) => {
        setDatos(d);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudo cargar el reporte."))
      .finally(() => setCargando(false));
  }, [sucursalId, desde, hasta]);

  const abiertas = datos?.embudo_actual.filter((e) => e.tipo === "abierta") ?? [];
  const totalAbiertas = abiertas.reduce((s, e) => s + e.total, 0);
  const fueraSla = abiertas.reduce((s, e) => s + e.fuera_sla, 0);
  const colorEtapa = (id: string) => datos?.embudo_actual.find((e) => e.id === id)?.color;
  const totalMotivos = datos?.motivos_perdida.reduce((s, m) => s + m.total, 0) ?? 0;
  const ejecutivos = datos?.por_ejecutivo ?? [];
  const suma = (clave: ColumnaEjecutivo["clave"]) => ejecutivos.reduce((s, e) => s + e[clave], 0);
  const cargandoClase = cargando ? " tabla-cargando" : "";

  // El selector de fechas vive en la cabecera del periodo; si el reporte nunca cargó, se queda arriba para poder cambiarlo.
  const rango = (
    <div className="rep-rango" role="group" aria-label="Periodo">
      <div className="vista-selector rep-atajos" role="group" aria-label="Atajos de periodo">
        {ATAJOS.map((a) => {
          const [d, h] = a.rango();
          const activo = d === desde && h === hasta;
          return (
            <button
              key={a.clave}
              type="button"
              aria-pressed={activo}
              className={`vista-opcion${activo ? " vista-opcion-activa" : ""}`}
              onClick={() => {
                setDesde(d);
                setHasta(h);
              }}
            >
              {a.texto}
            </button>
          );
        })}
      </div>
      <div className="rep-fechas">
        <input type="date" className="auto-input rep-fecha" aria-label="Desde" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} />
        <span className="rep-fechas-guion" aria-hidden="true">
          –
        </span>
        <input type="date" className="auto-input rep-fecha" aria-label="Hasta" value={hasta} min={desde} max={dia(new Date())} onChange={(e) => setHasta(e.target.value)} />
      </div>
    </div>
  );

  return (
    <div className="pagina-formulario pt-reportes">
      {(esAdmin || (!verMasivos && !datos && error)) && (
        <div className="rep-cabecera">
          {esAdmin && (
            <div className="pestanas rep-pestanas" role="tablist" aria-label="Reporte">
              <button type="button" role="tab" aria-selected={!verMasivos} className={`pestana rep-pestana${!verMasivos ? " pestana-activa" : ""}`} onClick={() => elegirVista("embudo")}>
                Embudo
              </button>
              <button type="button" role="tab" aria-selected={verMasivos} className={`pestana rep-pestana${verMasivos ? " pestana-activa" : ""}`} onClick={() => elegirVista("masivos")}>
                Envíos masivos
              </button>
            </div>
          )}
          {!verMasivos && !datos && error && rango}
        </div>
      )}

      {verMasivos && (
        <section className="rep-tarjeta">
          <div className="rep-tarjeta-cab">
            <h3>Envíos masivos de WhatsApp</h3>
            <p className="rep-ayuda">Toca una fila para ver a quién se le mandó y en qué quedó cada mensaje.</p>
          </div>
          <HistorialMasivos sucursalId={sucursalId} />
        </section>
      )}

      {!verMasivos && error && <Alerta tipo="error">{error}</Alerta>}
      {!verMasivos && !datos && !error && <Cargador />}

      {!verMasivos && datos && (
        <div className="rep">
          {/* Hoy: no depende de las fechas. */}
          <section className="rep-bloque" aria-labelledby="rep-hoy-titulo">
            <div className="rep-bloque-cab">
              <div>
                <h2 id="rep-hoy-titulo">Hoy</h2>
                <p>Cómo está la cartera en este momento. No cambia con las fechas.</p>
              </div>
            </div>
            <div className={`rep-hoy${cargandoClase}`}>
              <div className="rep-kpis rep-kpis-columna">
                <div className="rep-kpi">
                  <span className="rep-kpi-etiqueta">Cartera abierta</span>
                  <strong>{n(totalAbiertas)}</strong>
                  <small className="rep-kpi-nota">Leads activos sin cerrar</small>
                </div>
                <div className={`rep-kpi${fueraSla > 0 ? " rep-kpi-alerta" : ""}`}>
                  <span className="rep-kpi-etiqueta">
                    {fueraSla > 0 && <IconoAlerta className="rep-kpi-icono" />}
                    Fuera de tiempo
                  </span>
                  <strong>{n(fueraSla)}</strong>
                  <small className="rep-kpi-nota">Llevan más del tiempo máximo en su estado</small>
                </div>
              </div>

              <section className="rep-tarjeta">
                <div className="rep-tarjeta-cab">
                  <h3>Embudo actual</h3>
                  <p className="rep-ayuda">Leads en cada estado y cuánto llevan ahí en promedio.</p>
                </div>
                <Barras
                  filas={datos.embudo_actual.map((e) => ({
                    clave: e.id,
                    etiqueta: e.nombre,
                    valor: e.total,
                    color: e.color,
                    nota: e.tipo === "abierta" && e.total > 0 ? `${duracion(e.horas_promedio)} en promedio${e.fuera_sla > 0 ? ` · ${n(e.fuera_sla)} fuera de tiempo` : ""}` : undefined,
                  }))}
                />
              </section>
            </div>
          </section>

          {/* En el periodo: todo lo que cambia con Desde y Hasta. */}
          <section className="rep-bloque" aria-labelledby="rep-periodo-titulo">
            <div className="rep-bloque-cab">
              <div>
                <h2 id="rep-periodo-titulo">En el periodo</h2>
                <p>Ventas, actividad y movimientos entre las fechas que elijas.</p>
              </div>
              {rango}
            </div>

            <div className={`rep-periodo${cargandoClase}`}>
              <div className="rep-kpis">
                <div className="rep-kpi">
                  <span className="rep-kpi-etiqueta">Ventas</span>
                  <strong>{n(datos.ventas.ganadas)}</strong>
                </div>
                <div className="rep-kpi">
                  <span className="rep-kpi-etiqueta">Perdidas</span>
                  <strong>{n(datos.ventas.perdidas)}</strong>
                </div>
                <div className="rep-kpi">
                  <span className="rep-kpi-etiqueta">Tasa de cierre</span>
                  <strong>{datos.ventas.tasa_cierre === null ? "—" : `${datos.ventas.tasa_cierre}%`}</strong>
                  <small className="rep-kpi-nota">Ventas ÷ (ventas + perdidas)</small>
                </div>
              </div>

              <section className="rep-tarjeta">
                <div className="rep-tarjeta-cab">
                  <h3>Por ejecutivo</h3>
                </div>
                <div className="tabla-envoltura">
                  <table className="tabla rep-tabla">
                    <thead>
                      <tr>
                        <th rowSpan={2} className="rep-col-nombre">
                          Ejecutivo
                        </th>
                        <th colSpan={COLUMNAS_HOY.length} className="rep-grupo">
                          Hoy
                        </th>
                        <th colSpan={COLUMNAS_PERIODO.length} className="rep-grupo rep-grupo-inicio">
                          En el periodo
                        </th>
                      </tr>
                      <tr>
                        {COLUMNAS_HOY.map((c) => (
                          <th key={c.clave} className="num" title={c.ayuda}>
                            {c.texto}
                          </th>
                        ))}
                        {COLUMNAS_PERIODO.map((c, i) => (
                          <th key={c.clave} className={`num${i === 0 ? " rep-grupo-inicio" : ""}`} title={c.ayuda}>
                            {c.texto}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {ejecutivos.length === 0 && (
                        <tr>
                          <td colSpan={1 + COLUMNAS_HOY.length + COLUMNAS_PERIODO.length} className="rep-tabla-vacia">
                            Todavía no hay ejecutivos con cartera asignada.
                          </td>
                        </tr>
                      )}
                      {ejecutivos.map((e) => (
                        <tr key={e.ejecutivo}>
                          <td className="rep-col-nombre">{e.ejecutivo}</td>
                          {COLUMNAS_HOY.map((c) => (
                            <td key={c.clave} className={`num${c.clave === "tareas_vencidas" && e.tareas_vencidas > 0 ? " rep-celda-alerta" : ""}`}>
                              {n(e[c.clave])}
                            </td>
                          ))}
                          {COLUMNAS_PERIODO.map((c, i) => (
                            <td key={c.clave} className={`num${i === 0 ? " rep-grupo-inicio" : ""}`}>
                              {n(e[c.clave])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                    {ejecutivos.length > 1 && (
                      <tfoot>
                        <tr>
                          <td className="rep-col-nombre">Total</td>
                          {COLUMNAS_HOY.map((c) => (
                            <td key={c.clave} className={`num${c.clave === "tareas_vencidas" && suma("tareas_vencidas") > 0 ? " rep-celda-alerta" : ""}`}>
                              {n(suma(c.clave))}
                            </td>
                          ))}
                          {COLUMNAS_PERIODO.map((c, i) => (
                            <td key={c.clave} className={`num${i === 0 ? " rep-grupo-inicio" : ""}`}>
                              {n(suma(c.clave))}
                            </td>
                          ))}
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
                <p className="rep-ayuda">
                  «Hoy» es la foto de este momento. «En el periodo» cuenta las llamadas y WhatsApp registrados en la ficha de cada lead entre estas fechas
                  (sin el historial importado de la operación anterior) y las tareas que se completaron en esas fechas.
                </p>
              </section>

              <div className="rep-rejilla">
                <section className="rep-tarjeta">
                  <div className="rep-tarjeta-cab">
                    <h3>Movimientos</h3>
                    <p className="rep-ayuda">Leads que entraron a cada estado por una acción del equipo o una automatización.</p>
                  </div>
                  {datos.flujo.length === 0 ? (
                    <p className="auto-vacio">Sin movimientos en estas fechas.</p>
                  ) : (
                    <Barras filas={datos.flujo.map((f) => ({ clave: f.id, etiqueta: f.nombre, valor: f.entradas, color: colorEtapa(f.id) }))} />
                  )}
                </section>

                <section className="rep-tarjeta">
                  <div className="rep-tarjeta-cab">
                    <h3>Motivos de pérdida</h3>
                    <p className="rep-ayuda">Cada barra es su parte del total de perdidas en estas fechas.</p>
                  </div>
                  {datos.motivos_perdida.length === 0 ? (
                    <p className="auto-vacio">Sin pérdidas en estas fechas.</p>
                  ) : (
                    <Barras
                      color="color-mix(in srgb, var(--peligro) 55%, #fff)"
                      escala={totalMotivos}
                      filas={datos.motivos_perdida.map((m) => ({ clave: m.motivo, etiqueta: m.motivo, valor: m.total }))}
                    />
                  )}
                </section>
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
