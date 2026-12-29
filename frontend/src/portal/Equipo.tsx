import { Fragment, useEffect, useId, useState } from "react";
import Alerta from "../componentes/Alerta";
import Cargador from "../componentes/Cargador";
import EstadoGuardado from "../componentes/EstadoGuardado";
import Interruptor from "../componentes/Interruptor";
import { IconoAlerta, IconoChevron, IconoXMarca } from "../componentes/Iconos";
import { apiFetch } from "../lib/api";
import { usePortal } from "./PortalProvider";

type Estado = {
  roster: string[];
  exigir_evidencia_venta: boolean;
  carga: { ejecutivo: string; abiertas: number; tareas_pendientes: number }[];
};
type Corrida = {
  modo: "simulacion" | "real";
  estado: "ok" | "error";
  filas_fuente: number;
  activas_fuente: number;
  nuevas: number;
  actualizadas: number;
  migradas: number;
  cerradas: number;
  conflictos: number;
  mensaje: string | null;
  creado_en: string;
};
type EstadoSync = {
  habilitada: boolean;
  corridas: Corrida[];
  ultima_real: string | null;
  corrio_hoy: boolean;
  alerta: string | null;
  fuente_actualizada_en: string | null;
  es_prueba?: boolean;
};
type ResumenSync = {
  modo: "simulacion" | "real";
  activasFuente: number;
  nuevas: number;
  actualizadas: number;
  migradas: number;
  cerradas: number;
  sinCambio: number;
  conflictos: string[];
};

/** Postgres entrega «2026-10-03 16:30:05.05+00» (sin T y con zona corta); se normaliza a ISO antes de leerla. */
const aIso = (v: string): string => {
  if (v.includes("T") || v.endsWith("Z")) return v;
  const base = v.replace(" ", "T");
  const zona = base.match(/([+-]\d{2})(:?\d{2})?$/);
  if (!zona) return base + "Z";
  return zona[2] ? base : `${base}:00`;
};

const cuando = (v: string | null) => {
  if (!v) return "—";
  const d = new Date(aIso(v));
  return Number.isNaN(d.getTime()) ? v : d.toLocaleString("es-MX", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
};

/** Conteo con separador de miles; las corridas viejas pueden traer nulos. */
const num = (n: number | null | undefined) => (n ?? 0).toLocaleString("es-MX");

/** Iniciales para el avatar: primera letra del primer nombre y del último apellido. */
const iniciales = (nombre: string) => {
  const partes = nombre.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return "?";
  const ultima = partes.length > 1 ? partes[partes.length - 1][0] : "";
  return (partes[0][0] + ultima).toUpperCase();
};

/**
 * Sincronización de la base de clientes: cuándo corrió por última vez, si la fuente está al día y botones para
 * simular (no escribe nada) o aplicar. Solo muestra conteos: nunca datos de clientes.
 * Va al final de la pantalla: es mantenimiento, no el trabajo diario del equipo.
 */
function TarjetaSincronizacion({ sucursalId }: { sucursalId: string }) {
  const base = `/api/admin/sucursales/${sucursalId}/crm/sincronizacion`;
  const [estado, setEstado] = useState<EstadoSync | null>(null);
  const [resumen, setResumen] = useState<ResumenSync | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trabajando, setTrabajando] = useState(false);

  function cargar() {
    apiFetch<EstadoSync>(base)
      .then(setEstado)
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudo leer el estado."));
  }
  useEffect(cargar, [sucursalId]);

  async function correr(aplicar: boolean) {
    setTrabajando(true);
    setError(null);
    setResumen(null);
    try {
      setResumen(await apiFetch<ResumenSync>(base, { method: "POST", body: JSON.stringify({ aplicar }) }));
      if (aplicar) cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo sincronizar.");
    } finally {
      setTrabajando(false);
    }
  }

  if (!estado || !estado.habilitada) return null;

  // Pastilla de salud: con alerta pide revisión; si ya corrió hoy está al día; antes de la corrida del día, neutral.
  const salud = estado.alerta
    ? { clase: "pastilla-mal", texto: "Requiere atención" }
    : estado.corrio_hoy
      ? { clase: "pastilla-bien", texto: "Al día" }
      : { clase: "pastilla-neutral", texto: "Pendiente de hoy" };

  return (
    <section className="rep-tarjeta pt-equipo-tarjeta pt-equipo-sync">
      <div className="pt-equipo-sync-cab">
        <div className="pt-equipo-sync-estado">
          <h3>Base de clientes</h3>
          <p className="pt-equipo-sync-linea">
            <span className={`pastilla ${salud.clase}`}>{salud.texto}</span>
            <span>
              Última sincronización completa: <strong>{cuando(estado.ultima_real)}</strong>
              {estado.corrio_hoy ? " (hoy)" : ""}
            </span>
            <span>
              La base se actualizó: <strong>{cuando(estado.fuente_actualizada_en)}</strong>
            </span>
          </p>
        </div>
        <div className="pt-equipo-acciones">
          <button type="button" className="boton-secundario-claro" disabled={trabajando} onClick={() => correr(false)}>
            {trabajando ? "Calculando…" : "Probar sin aplicar"}
          </button>
          <button
            type="button"
            className="boton-guardar"
            disabled={trabajando}
            onClick={() => {
              if (window.confirm("Se aplicarán los cambios de la base de clientes: oportunidades nuevas, cierres y actualizaciones. ¿Continuar?")) void correr(true);
            }}
          >
            Sincronizar ahora
          </button>
        </div>
      </div>

      {estado.es_prueba && (
        <Alerta tipo="info">
          Modo de pruebas: esta sucursal usa una base de clientes de prueba, no la cartera real.
        </Alerta>
      )}
      {estado.alerta && (
        <Alerta tipo="error">
          <IconoAlerta className="icono-inline" />
          {estado.alerta}
        </Alerta>
      )}
      {error && (
        <Alerta tipo="error">
          <IconoAlerta className="icono-inline" />
          {error}
        </Alerta>
      )}
      {resumen && (
        <Alerta tipo={resumen.conflictos.length > 0 ? "error" : "ok"}>
          {resumen.modo === "real" ? "Sincronizado" : "Prueba sin aplicar"}: {num(resumen.activasFuente)} activas en la base, {num(resumen.nuevas)} nuevas,{" "}
          {num(resumen.actualizadas)} actualizadas, {num(resumen.migradas)} cambiaron de campaña y {num(resumen.cerradas)} cerradas.
        </Alerta>
      )}

      <p className="rep-ayuda">
        Se actualiza sola cada día entre las 08:30 y las 09:00 (hora de Hermosillo), en cuanto la base del día está lista.
      </p>

      {estado.corridas.length > 0 && (
        <details className="pt-equipo-historial">
          <summary>
            <IconoChevron className="icono-inline pt-equipo-historial-flecha" />
            Ver historial ({estado.corridas.length})
          </summary>
          <div className="tabla-envoltura pt-equipo-envoltura">
            <table className="tabla pt-equipo-tabla">
              <thead>
                <tr>
                  <th>Cuándo</th>
                  <th>Tipo</th>
                  <th>Resultado</th>
                  <th className="pt-equipo-num">Nuevas</th>
                  <th className="pt-equipo-num">Actualizadas</th>
                  <th className="pt-equipo-num" title="Oportunidades que pasaron a otra campaña (por ejemplo, de 6 a 5 meses)">
                    Cambio de campaña
                  </th>
                  <th className="pt-equipo-num">Cerradas</th>
                </tr>
              </thead>
              <tbody>
                {estado.corridas.map((c, i) => (
                  <tr key={i} title={c.mensaje ?? undefined}>
                    <td>{cuando(c.creado_en)}</td>
                    <td>{c.modo === "real" ? "Aplicada" : "Prueba"}</td>
                    <td>
                      <span className={`pastilla ${c.estado === "ok" ? "pastilla-bien" : "pastilla-mal"}`}>
                        {c.estado === "ok" ? "Correcta" : "Detenida"}
                      </span>
                    </td>
                    <td className="pt-equipo-num">{num(c.nuevas)}</td>
                    <td className="pt-equipo-num">{num(c.actualizadas)}</td>
                    <td className="pt-equipo-num">{num(c.migradas)}</td>
                    <td className="pt-equipo-num">{num(c.cerradas)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}

type Simulacion = { total: number; destinos: { ejecutivo: string; cantidad: number }[]; aplicado: boolean };

/**
 * Equipo comercial: quién recibe las oportunidades nuevas (roster), cuánta cartera lleva cada
 * ejecutivo, y reasignación de cartera cuando alguien se ausenta. También las reglas del embudo.
 */
export default function Equipo() {
  const { portal } = usePortal();
  const sucursalId = portal!.id;
  const base = `/api/admin/sucursales/${sucursalId}/crm/equipo`;

  const [estado, setEstado] = useState<Estado | null>(null);
  const [roster, setRoster] = useState<string[]>([]);
  const [nuevo, setNuevo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);
  const [guardando, setGuardando] = useState(false);

  const [de, setDe] = useState<string | null>(null);
  const [a, setA] = useState("");
  const [simulacion, setSimulacion] = useState<Simulacion | null>(null);

  const idSugerencias = useId();
  const idDestino = useId();

  function cargar() {
    apiFetch<Estado>(base)
      .then((e) => {
        setEstado(e);
        setRoster(e.roster);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudo cargar el equipo."));
  }
  useEffect(cargar, [sucursalId]);

  const rosterSucio = estado ? JSON.stringify(estado.roster) !== JSON.stringify(roster) : false;

  async function guardar(cambios: { roster?: string[]; exigir_evidencia_venta?: boolean }, texto: string) {
    setGuardando(true);
    setAviso(null);
    try {
      await apiFetch(base, { method: "PUT", body: JSON.stringify(cambios) });
      setAviso({ tipo: "ok", texto });
      cargar();
    } catch (err) {
      setAviso({ tipo: "error", texto: err instanceof Error ? err.message : "No se pudo guardar." });
    } finally {
      setGuardando(false);
    }
  }

  function agregar() {
    const n = nuevo.trim();
    if (n && !roster.includes(n)) setRoster([...roster, n]);
    setNuevo("");
  }

  async function reasignar(simular: boolean) {
    if (!de) return;
    setGuardando(true);
    setAviso(null);
    try {
      const r = await apiFetch<Simulacion>(`${base}/reasignar`, { method: "POST", body: JSON.stringify({ de, a: a || null, simular }) });
      if (simular) {
        setSimulacion(r);
      } else {
        setSimulacion(null);
        setDe(null);
        setAviso({ tipo: "ok", texto: `Se reasignaron ${r.total} oportunidades.` });
        cargar();
      }
    } catch (err) {
      setAviso({ tipo: "error", texto: err instanceof Error ? err.message : "No se pudo reasignar." });
    } finally {
      setGuardando(false);
    }
  }

  if (error) return <Alerta tipo="error">{error}</Alerta>;
  if (!estado) return <Cargador />;

  // Derivados de lo que ya llegó: cartera de cada nombre, sugerencias para el input y totales de la tabla.
  const abiertasDe = new Map(estado.carga.map((c) => [c.ejecutivo, c.abiertas]));
  const sugerencias = estado.carga.map((c) => c.ejecutivo).filter((n) => !roster.includes(n));
  const escrito = nuevo.trim().toLocaleLowerCase("es-MX");
  // Un error de dedo deja a alguien sin oportunidades: se avisa cuando ningún ejecutivo con cartera empieza así.
  const sinCartera = escrito !== "" && !estado.carga.some((c) => c.ejecutivo.toLocaleLowerCase("es-MX").startsWith(escrito));
  const totalAbiertas = estado.carga.reduce((s, c) => s + c.abiertas, 0);
  const totalTareas = estado.carga.reduce((s, c) => s + c.tareas_pendientes, 0);

  return (
    <div className="pagina-formulario pt-equipo pantalla-fija">
      <p className="pt-equipo-descripcion">
        Define quién recibe las oportunidades nuevas, reparte la cartera cuando alguien se ausenta y fija las reglas del embudo.
      </p>
      {aviso && (
        <Alerta tipo={aviso.tipo}>
          {aviso.tipo === "error" && <IconoAlerta className="icono-inline" />}
          {aviso.texto}
        </Alerta>
      )}

      <div className="pantalla-fija-cuerpo">
        <div className="pt-equipo-rejilla">
          <section className="rep-tarjeta pt-equipo-tarjeta pt-equipo-cartera">
            <div className="pt-equipo-cab">
              <h3>Cartera por ejecutivo</h3>
              <p>Oportunidades abiertas y tareas pendientes de cada quien. Si alguien se ausenta, reasigna su cartera.</p>
            </div>
            <div className="tabla-envoltura pt-equipo-envoltura">
              <table className="tabla pt-equipo-tabla">
                <thead>
                  <tr>
                    <th>Ejecutivo</th>
                    <th className="pt-equipo-num">Abiertas</th>
                    <th className="pt-equipo-num">Tareas pendientes</th>
                    <th className="pt-equipo-col-accion">
                      <span className="pt-equipo-oculto">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {estado.carga.map((c) => {
                    const elegido = de === c.ejecutivo;
                    return (
                      <Fragment key={c.ejecutivo}>
                        <tr className={elegido ? "pt-equipo-fila-elegida" : undefined}>
                          <td>
                            <span className="pt-equipo-ejecutivo">
                              <span className="pt-equipo-avatar" aria-hidden="true">
                                {iniciales(c.ejecutivo)}
                              </span>
                              <span className="pt-equipo-ejecutivo-nombre">{c.ejecutivo}</span>
                              {estado.roster.includes(c.ejecutivo) && <span className="pastilla pastilla-neutral">Recibe nuevas</span>}
                            </span>
                          </td>
                          <td className="pt-equipo-num">{num(c.abiertas)}</td>
                          <td className="pt-equipo-num">{num(c.tareas_pendientes)}</td>
                          <td className="pt-equipo-col-accion">
                            <button
                              type="button"
                              className="boton-tenue"
                              disabled={c.abiertas === 0}
                              aria-expanded={elegido}
                              onClick={() => {
                                setDe(c.ejecutivo);
                                setA("");
                                setSimulacion(null);
                              }}
                            >
                              Reasignar cartera
                            </button>
                          </td>
                        </tr>

                        {elegido && (
                          <tr className="pt-equipo-fila-reasignar">
                            <td colSpan={4}>
                              <div className="pt-equipo-reasignar">
                                <div className="pt-equipo-reasignar-cab">
                                  <strong>Reasignar la cartera abierta de {de}</strong>
                                  <span>
                                    {num(c.abiertas)} oportunidades abiertas; se mueven con sus tareas pendientes.
                                  </span>
                                </div>
                                <div className="pt-equipo-reasignar-controles">
                                  <label htmlFor={idDestino}>Pasar a</label>
                                  <select
                                    id={idDestino}
                                    className="auto-input pt-equipo-destino"
                                    value={a}
                                    onChange={(e) => {
                                      setA(e.target.value);
                                      setSimulacion(null);
                                    }}
                                  >
                                    <option value="">Repartir de forma equilibrada entre el resto del equipo</option>
                                    {estado.roster
                                      .filter((n) => n !== de)
                                      .map((n) => (
                                        <option key={n} value={n}>
                                          Pasar todo a {n}
                                        </option>
                                      ))}
                                  </select>
                                  <div className="pt-equipo-acciones">
                                    <button type="button" className="boton-tenue" onClick={() => setDe(null)}>
                                      Cancelar
                                    </button>
                                    <button type="button" className="boton-secundario-claro" disabled={guardando} onClick={() => reasignar(true)}>
                                      Ver qué pasaría
                                    </button>
                                  </div>
                                </div>

                                {simulacion && (
                                  <div className="pt-equipo-simulacion">
                                    <p>
                                      Se moverían <strong>{num(simulacion.total)}</strong> oportunidades (con sus tareas pendientes):
                                    </p>
                                    <ul>
                                      {simulacion.destinos.map((d) => (
                                        <li key={d.ejecutivo}>
                                          <span>{d.ejecutivo}</span>
                                          <span className="pt-equipo-num">{num(d.cantidad)}</span>
                                        </li>
                                      ))}
                                    </ul>
                                    <div className="pt-equipo-acciones">
                                      <button
                                        type="button"
                                        className="boton-guardar"
                                        disabled={guardando || simulacion.total === 0}
                                        onClick={() => reasignar(false)}
                                      >
                                        Confirmar reasignación
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                  {estado.carga.length === 0 && (
                    <tr>
                      <td colSpan={4} className="pt-equipo-tabla-vacia">
                        Todavía no hay cartera asignada a ningún ejecutivo.
                      </td>
                    </tr>
                  )}
                </tbody>
                {estado.carga.length > 1 && (
                  <tfoot>
                    <tr>
                      <td>Total</td>
                      <td className="pt-equipo-num">{num(totalAbiertas)}</td>
                      <td className="pt-equipo-num">{num(totalTareas)}</td>
                      <td />
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </section>

          <div className="pt-equipo-columna">
            <section className="rep-tarjeta pt-equipo-tarjeta">
              <div className="pt-equipo-cab">
                <h3>Reciben oportunidades nuevas</h3>
                <p>Cada oportunidad nueva se asigna al ejecutivo de esta lista con menos cartera abierta.</p>
              </div>
              <ul className="pt-equipo-roster">
                {roster.map((n) => (
                  <li key={n}>
                    <span className="pt-equipo-avatar" aria-hidden="true">
                      {iniciales(n)}
                    </span>
                    <span className="pt-equipo-roster-nombre">
                      {n}
                      <small>
                        {abiertasDe.has(n) ? `${num(abiertasDe.get(n))} abiertas` : "Sin cartera todavía"}
                        {!estado.roster.includes(n) ? " · sin guardar" : ""}
                      </small>
                    </span>
                    <button type="button" className="auto-quitar" aria-label={`Quitar a ${n}`} onClick={() => setRoster(roster.filter((x) => x !== n))}>
                      <IconoXMarca className="icono-inline" />
                    </button>
                  </li>
                ))}
                {roster.length === 0 && (
                  <li className="pt-equipo-roster-vacio">
                    <IconoAlerta className="icono-inline" />
                    Sin ejecutivos: las oportunidades nuevas no se podrán asignar.
                  </li>
                )}
              </ul>
              <div className="pt-equipo-agregar">
                <input
                  type="text"
                  className="auto-input"
                  placeholder="Nombre del ejecutivo"
                  aria-label="Nombre del ejecutivo que se agrega"
                  list={idSugerencias}
                  maxLength={80}
                  value={nuevo}
                  onChange={(e) => setNuevo(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && agregar()}
                />
                <datalist id={idSugerencias}>
                  {sugerencias.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
                <button type="button" className="boton-secundario-claro" onClick={agregar} disabled={nuevo.trim() === ""}>
                  Agregar
                </button>
              </div>
              {sinCartera && (
                <p className="pt-equipo-pista">
                  <IconoAlerta className="icono-inline" />
                  Este nombre no tiene cartera. Revisa que esté escrito igual que en la base de clientes.
                </p>
              )}
              <div className="pt-equipo-pie">
                <EstadoGuardado pendiente={rosterSucio} reposo="Sin cambios por guardar." />
                <button type="button" className="boton-guardar" disabled={!rosterSucio || guardando} onClick={() => guardar({ roster }, "Equipo guardado.")}>
                  Guardar equipo
                </button>
              </div>
            </section>

            <section className="rep-tarjeta pt-equipo-tarjeta">
              <div className="pt-equipo-cab">
                <h3>Reglas del embudo</h3>
                <p>Se guarda al cambiar.</p>
              </div>
              <Interruptor
                etiqueta="Exigir certificado entregado para marcar una venta"
                activo={estado.exigir_evidencia_venta}
                onChange={(v) => guardar({ exigir_evidencia_venta: v }, v ? "Ahora una venta exige evidencia." : "Ya no se exige evidencia para vender.")}
              />
              <p className="rep-ayuda">
                Con la regla activa, un lead solo pasa a un estado de venta si su contrato llegó a «Certificado entregado» (o «Cobertura
                iniciada»). Una venta es pago y certificado, no interés.
              </p>
            </section>
          </div>
        </div>

        <TarjetaSincronizacion sucursalId={sucursalId} />
      </div>
    </div>
  );
}
