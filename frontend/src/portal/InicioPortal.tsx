import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import Alerta from "../componentes/Alerta";
import Cargador from "../componentes/Cargador";
import {
  IconoAlerta,
  IconoChat,
  IconoCheck,
  IconoDocumento,
  IconoFlecha,
  IconoLlamada,
  IconoReloj,
  IconoTareas,
  IconoUsuarios,
  IconoVistaEmbudo,
} from "../componentes/Iconos";
import { apiFetch } from "../lib/api";
import { nombreCampana } from "../lib/nombres";
import { supabase } from "../lib/supabase";
import FichaOportunidad from "./FichaOportunidad";
import { usePortal } from "./PortalProvider";

type Lead = {
  id: string;
  cliente: string | null;
  campana: string | null;
  estado: string;
  color: string;
  ejecutivo: string | null;
  entro_a_etapa_en: string | null;
  fuera_sla: boolean;
};
type Actividad = {
  tipo: string;
  titulo: string;
  creado_en: string;
  oportunidad_id: string;
  cliente: string | null;
  autor: string | null;
};
type Resumen = {
  cartera_abierta: number;
  sin_intentar: number;
  fuera_sla: number;
  tareas_pendientes: number;
  tareas_vencidas: number;
  tareas_vencen_hoy: number;
  contactos_hoy: number;
  contactos_efectivos_hoy: number;
  ventas_mes: number;
  atender: Lead[];
  atender_total: number;
  embudo: { nombre: string; color: string; total: number }[];
  campanas: { campana: string; total: number }[];
  actividad: Actividad[];
};
type Tarea = {
  id: string;
  tipo: "tarea" | "pregunta";
  titulo: string;
  vence_en: string | null;
  cliente: string | null;
  asignado_a: string | null;
  oportunidad_id: string;
};

const cifra = (v: number) => v.toLocaleString("es-MX");

/** Tiempo transcurrido corto: «12 min», «7 h», «3 d». */
function hace(valor: string | null): string {
  if (!valor) return "";
  const min = Math.max(0, Math.round((Date.now() - new Date(valor).getTime()) / 60000));
  if (min < 60) return `${min} min`;
  const horas = Math.round(min / 60);
  return horas < 48 ? `${horas} h` : `${Math.round(horas / 24)} d`;
}

/**
 * Vencimiento de una tarea para la pastilla: «Vencida hace 10 d» (peligro), «Vence en 5 h» si es dentro de 24 h
 * (aviso) o la fecha. La fecha y hora completas van en el tooltip.
 */
function vencimiento(valor: string | null): { texto: string; completo: string; tono: "tarde" | "pronto" | "normal" } | null {
  if (!valor) return null;
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return null;
  const completo = d.toLocaleString("es-MX", { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
  const falta = Math.round((d.getTime() - Date.now()) / 60000);
  if (falta < 0) return { texto: `Vencida hace ${hace(valor)}`, completo, tono: "tarde" };
  if (falta < 60) return { texto: `Vence en ${falta} min`, completo, tono: "pronto" };
  if (falta < 24 * 60) return { texto: `Vence en ${Math.round(falta / 60)} h`, completo, tono: "pronto" };
  return { texto: `Vence ${d.toLocaleDateString("es-MX", { day: "numeric", month: "short" })}`, completo, tono: "normal" };
}

function saludo(): string {
  const h = new Date().getHours();
  return h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches";
}

function hoy(): string {
  const texto = new Date().toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Hermosillo" });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

function iniciales(nombre: string | null): string {
  const partes = (nombre ?? "").trim().split(/\s+/).filter(Boolean);
  return ((partes[0]?.[0] ?? "") + (partes[1]?.[0] ?? "")).toUpperCase() || "?";
}

function iconoActividad(tipo: string): ReactNode {
  if (tipo === "llamada") return <IconoLlamada />;
  if (tipo === "whatsapp" || tipo === "mensaje_entrante" || tipo === "ahora_no") return <IconoChat />;
  if (tipo === "estado") return <IconoVistaEmbudo />;
  if (tipo === "tarea") return <IconoTareas />;
  return <IconoDocumento />;
}

type Indicador = { etiqueta: string; valor: number; nota?: string; ayuda?: string; alerta?: boolean; a: string; icono: ReactNode };

/** Banda de indicadores. Ícono neutro; en alerta el ícono pasa a IconoAlerta y el número a color de peligro. */
function GrupoIndicadores({ titulo, lista }: { titulo: string; lista: Indicador[] }) {
  return (
    <div className="ini-kpi-grupo" role="group" aria-label={titulo}>
      <span className="ini-sobretitulo" aria-hidden="true">
        {titulo}
      </span>
      <div className="ini-kpi-banda">
        {lista.map((i) => (
          <Link key={i.etiqueta} to={i.a} className={`ini-kpi${i.alerta ? " ini-kpi-alerta" : ""}`} title={i.ayuda}>
            <span className="ini-kpi-etiqueta">
              {i.alerta ? <IconoAlerta /> : i.icono}
              {i.etiqueta}
            </span>
            <strong className="ini-kpi-valor">{cifra(i.valor)}</strong>
            {i.nota && <small className="ini-kpi-nota">{i.nota}</small>}
          </Link>
        ))}
      </div>
    </div>
  );
}

/**
 * Inicio del portal. Arriba, los números del día en dos bandas (lo que hay que atender y los resultados); a la
 * izquierda las tareas por atender y los leads que esperan contacto (abren su ficha) y lo último que pasó; a la
 * derecha, la cartera por estado y campaña.
 */
export default function InicioPortal() {
  const { portal } = usePortal();
  const sucursalId = portal!.id;
  const base = `/api/admin/sucursales/${sucursalId}/crm`;

  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [tareas, setTareas] = useState<Tarea[]>([]);
  const [nombre, setNombre] = useState<string | null>(null);
  const [fichaId, setFichaId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(() => {
    Promise.all([apiFetch<Resumen>(`${base}/resumen`), apiFetch<{ tareas: Tarea[] }>(`${base}/tareas?estado=pendiente`)])
      .then(([r, t]) => {
        setResumen(r);
        setTareas(t.tareas.slice(0, 4));
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudo cargar el resumen."));
  }, [base]);

  useEffect(cargar, [cargar]);

  useEffect(() => {
    apiFetch<{ nombre: string | null }>("/api/perfil")
      .then((p) => setNombre(p.nombre?.split(" ")[0] ?? null))
      .catch(() => {});
  }, []);

  const cargarRef = useRef(cargar);
  cargarRef.current = cargar;
  useEffect(() => {
    const canal = supabase
      .channel(`datos:${sucursalId}`)
      .on("broadcast", { event: "tareas" }, () => cargarRef.current())
      .on("broadcast", { event: "refresh" }, () => cargarRef.current())
      .subscribe();
    return () => {
      void supabase.removeChannel(canal);
    };
  }, [sucursalId]);

  if (error) return <Alerta tipo="error">{error}</Alerta>;
  if (!resumen) return <Cargador />;

  // Las tareas vencidas y las pendientes van en un solo recuadro: el número es lo vencido y la nota da el total.
  const porAtender: Indicador[] = [
    {
      etiqueta: "Tareas vencidas",
      valor: resumen.tareas_vencidas,
      alerta: resumen.tareas_vencidas > 0,
      nota: `de ${cifra(resumen.tareas_pendientes)} pendientes${resumen.tareas_vencen_hoy > 0 ? ` · ${cifra(resumen.tareas_vencen_hoy)} vencen en 24 h` : ""}`,
      a: "/tareas",
      icono: <IconoTareas />,
    },
    {
      etiqueta: "Sin intentar contactar",
      valor: resumen.sin_intentar,
      ayuda: "Leads abiertos sin ninguna llamada ni WhatsApp",
      a: "/base-datos",
      icono: <IconoUsuarios />,
    },
    {
      etiqueta: "Fuera de tiempo",
      valor: resumen.fuera_sla,
      alerta: resumen.fuera_sla > 0,
      ayuda: "Leads que ya pasaron el tiempo máximo de su estado",
      a: "/base-datos",
      icono: <IconoReloj />,
    },
  ];
  const resultados: Indicador[] = [
    {
      etiqueta: "Contactos de hoy",
      valor: resumen.contactos_hoy,
      nota: `${cifra(resumen.contactos_efectivos_hoy)} ${resumen.contactos_efectivos_hoy === 1 ? "contestó" : "contestaron"}`,
      a: "/base-datos",
      icono: <IconoLlamada />,
    },
    { etiqueta: "Ventas del mes", valor: resumen.ventas_mes, a: "/base-datos", icono: <IconoCheck /> },
  ];

  const abiertos = resumen.embudo.reduce((suma, e) => suma + e.total, 0);
  const mayorCampana = Math.max(1, ...resumen.campanas.map((c) => c.total));
  const pendientesDelDia = [
    resumen.atender_total > 0 && `${cifra(resumen.atender_total)} ${resumen.atender_total === 1 ? "lead espera" : "leads esperan"} contacto`,
    resumen.tareas_vencidas > 0 && `${cifra(resumen.tareas_vencidas)} ${resumen.tareas_vencidas === 1 ? "tarea vencida" : "tareas vencidas"}`,
  ].filter(Boolean);

  return (
    <div className="pagina-formulario inicio pt-inicio pantalla-fija">
      <header className="ini-encabezado">
        <h2 className="ini-saludo">
          {saludo()}
          {nombre ? `, ${nombre}` : ""}
        </h2>
        <p>
          {hoy()} · {pendientesDelDia.length > 0 ? pendientesDelDia.join(" · ") : "Todo al día"}
        </p>
      </header>

      <section className="ini-kpis" aria-label="Indicadores del día">
        <GrupoIndicadores titulo="Por atender" lista={porAtender} />
        <GrupoIndicadores titulo="Resultados" lista={resultados} />
      </section>

      <div className="ini-rejilla">
        <div className="ini-columna">
          <section className="ini-tarjeta" aria-labelledby="ini-tareas-titulo">
            <div className="ini-cab">
              <h3 id="ini-tareas-titulo">
                Tareas por atender
                <span className="ini-contador">{cifra(resumen.tareas_pendientes)}</span>
              </h3>
              <Link to="/tareas" className="ini-enlace">
                Ver todas
                <IconoFlecha />
              </Link>
            </div>

            {tareas.length === 0 ? (
              <p className="ini-vacio">
                <IconoCheck />
                No hay tareas pendientes.
              </p>
            ) : (
              <ul className="ini-tareas">
                {tareas.map((t) => {
                  const v = vencimiento(t.vence_en);
                  const detalle = [t.titulo, t.tipo === "pregunta" ? "Pregunta" : null, t.asignado_a].filter(Boolean).join(" · ");
                  return (
                    <li key={t.id}>
                      <button type="button" className="ini-tarea" onClick={() => setFichaId(t.oportunidad_id)}>
                        <span className="ini-avatar" aria-hidden="true">
                          {iniciales(t.cliente)}
                        </span>
                        <span className="ini-tarea-texto">
                          <strong>{t.cliente ?? "Sin nombre"}</strong>
                          <small>{detalle}</small>
                        </span>
                        {v && (
                          <span className={`ini-pastilla ini-pastilla-${v.tono}`} title={v.completo}>
                            {v.tono === "tarde" && <IconoAlerta />}
                            {v.texto}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="ini-tarjeta" aria-labelledby="ini-leads-titulo">
            <div className="ini-cab">
              <div className="ini-cab-texto">
                <h3 id="ini-leads-titulo">
                  Leads esperando contacto
                  <span className="ini-contador">{cifra(resumen.atender_total)}</span>
                </h3>
                <p>Sin intentar o fuera de tiempo. Los fuera de tiempo van primero.</p>
              </div>
              <Link to="/base-datos" className="ini-enlace">
                Ver en Leads
                <IconoFlecha />
              </Link>
            </div>

            {resumen.atender.length === 0 ? (
              <p className="ini-vacio">
                <IconoCheck />
                Ningún lead espera contacto: todos tienen intento y van a tiempo.
              </p>
            ) : (
              <div className="ini-tabla">
                <div className="ini-tabla-cab" aria-hidden="true">
                  <span>Cliente</span>
                  <span>Campaña</span>
                  <span>Estado del lead</span>
                  <span>Ejecutivo</span>
                  <span>Esperando</span>
                </div>
                {resumen.atender.map((l) => (
                  <button key={l.id} type="button" className="ini-tabla-fila" onClick={() => setFichaId(l.id)}>
                    <span className="ini-cliente">
                      <span className="ini-avatar" aria-hidden="true">
                        {iniciales(l.cliente)}
                      </span>
                      <strong>{l.cliente ?? "Sin nombre"}</strong>
                    </span>
                    <span>{l.campana ? <span className="ini-chip">{nombreCampana(l.campana)}</span> : "—"}</span>
                    <span className="ini-estado" style={{ "--etapa": l.color } as CSSProperties}>
                      {l.estado}
                    </span>
                    <span className="ini-ejecutivo">{l.ejecutivo ?? "Sin asignar"}</span>
                    <span className="ini-espera">
                      {l.fuera_sla ? (
                        <span className="ini-pastilla ini-pastilla-tarde">
                          <IconoAlerta />
                          Fuera de tiempo
                        </span>
                      ) : (
                        <span className="ini-pastilla ini-pastilla-normal">Sin intentar</span>
                      )}
                      <small>{hace(l.entro_a_etapa_en)}</small>
                    </span>
                  </button>
                ))}
              </div>
            )}
            {resumen.atender_total > resumen.atender.length && (
              <p className="ini-pie">
                Se muestran los {resumen.atender.length} más urgentes de {cifra(resumen.atender_total)}.
              </p>
            )}
          </section>
        </div>

        <div className="ini-columna">
          <section className="ini-tarjeta" aria-labelledby="ini-embudo-titulo">
            <div className="ini-cab">
              <h3 id="ini-embudo-titulo">Embudo</h3>
              <span className="ini-meta">
                {cifra(abiertos)} {abiertos === 1 ? "lead abierto" : "leads abiertos"}
              </span>
            </div>
            <div className="ini-segmentos" role="img" aria-label="Leads abiertos por estado">
              {abiertos === 0 ? (
                <span className="ini-segmento-vacio" />
              ) : (
                resumen.embudo
                  .filter((e) => e.total > 0)
                  .map((e) => <span key={e.nombre} style={{ flexGrow: e.total, background: e.color }} title={`${e.nombre}: ${e.total}`} />)
              )}
            </div>
            <ul className="ini-leyenda">
              {resumen.embudo.map((e) => (
                <li key={e.nombre} className={e.total === 0 ? "ini-leyenda-cero" : undefined}>
                  <span className="ini-leyenda-punto" style={{ background: e.total === 0 ? undefined : e.color }} />
                  <span className="ini-leyenda-nombre">{e.nombre}</span>
                  <strong>{cifra(e.total)}</strong>
                  <small>{abiertos > 0 ? `${Math.round((e.total / abiertos) * 100)}%` : "—"}</small>
                </li>
              ))}
            </ul>
          </section>

          <section className="ini-tarjeta" aria-labelledby="ini-campanas-titulo">
            <div className="ini-cab">
              <h3 id="ini-campanas-titulo">Leads por campaña</h3>
              <span className="ini-meta">Abiertos</span>
            </div>
            {resumen.campanas.length === 0 ? (
              <p className="ini-nota">No hay leads abiertos en campaña.</p>
            ) : (
              <ul className="ini-campanas">
                {resumen.campanas.map((c) => (
                  <li key={c.campana}>
                    <span className="ini-campana-nombre">{nombreCampana(c.campana)}</span>
                    <span className="ini-campana-barra" aria-hidden="true">
                      <span style={{ width: `${(c.total / mayorCampana) * 100}%` }} />
                    </span>
                    <strong>{cifra(c.total)}</strong>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="ini-tarjeta" aria-labelledby="ini-actividad-titulo">
            <div className="ini-cab">
              <h3 id="ini-actividad-titulo">Actividad reciente</h3>
              <span className="ini-meta">Últimos 7 días</span>
            </div>
            {resumen.actividad.length === 0 ? (
              <p className="ini-nota">Sin movimiento en la cartera esta semana. Aquí aparecerán las llamadas, los WhatsApp y los cambios de estado.</p>
            ) : (
              <ul className="ini-actividad">
                {resumen.actividad.map((a, i) => (
                  <li key={`${a.oportunidad_id}-${a.creado_en}-${i}`}>
                    <button type="button" className="ini-actividad-fila" onClick={() => setFichaId(a.oportunidad_id)}>
                      <span className="ini-actividad-icono">{iconoActividad(a.tipo)}</span>
                      <span className="ini-actividad-texto">
                        <strong>{a.cliente ?? "Sin nombre"}</strong> · {a.titulo}
                        {a.autor && <small>{a.autor}</small>}
                      </span>
                      <span className="ini-actividad-cuando">{hace(a.creado_en)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {fichaId && <FichaOportunidad sucursalId={sucursalId} oportunidadId={fichaId} onCerrar={() => setFichaId(null)} onCambio={cargar} />}
    </div>
  );
}
