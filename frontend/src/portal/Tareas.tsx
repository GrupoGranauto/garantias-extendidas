import { useCallback, useEffect, useRef, useState } from "react";
import Alerta from "../componentes/Alerta";
import Cargador from "../componentes/Cargador";
import { IconoCheck, IconoLlamada, IconoReloj } from "../componentes/Iconos";
import { apiFetch } from "../lib/api";
import { nombreCampana } from "../lib/nombres";
import { supabase } from "../lib/supabase";
import FichaOportunidad from "./FichaOportunidad";
import { usePortal } from "./PortalProvider";

type Tarea = {
  id: string;
  tipo: "tarea" | "pregunta";
  titulo: string;
  descripcion: string | null;
  config: Record<string, unknown>;
  asignado_a: string | null;
  vence_en: string | null;
  estado: "pendiente" | "hecha" | "cancelada";
  respuesta: string | null;
  completada_en: string | null;
  cierre_automatico: "contacto" | "lead_cerrado" | "baja" | "numero_equivocado" | null;
  oportunidad_id: string;
  cliente: string | null;
  telefono_principal: string | null;
  etapa_embudo: string | null;
  vin: string | null;
  campana: string | null;
  agencia: string | null;
};

type Filtro = "pendiente" | "hecha";

/** Grupos de la bandeja de pendientes, en el orden en que se atienden. */
type Grupo = "vencidas" | "hoy" | "proximas" | "sin_fecha";
const GRUPOS: { clave: Grupo; titulo: string }[] = [
  { clave: "vencidas", titulo: "Vencidas" },
  { clave: "hoy", titulo: "Vencen hoy" },
  { clave: "proximas", titulo: "Próximas" },
  { clave: "sin_fecha", titulo: "Sin fecha" },
];

const fechaValida = (valor: string | null) => {
  if (!valor) return null;
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? null : d;
};
const mismoDia = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const dia = (d: Date) => d.toLocaleDateString("es-MX", { day: "numeric", month: "short" });
const hora = (d: Date) => d.toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" });

/** En qué grupo cae la tarea y cómo se dice su vencimiento («Vencida · 17 oct», «Vence hoy · 6:58 p.m.»). */
function vencimiento(valor: string | null, ahora: Date): { grupo: Grupo; texto: string; completo: string } {
  const d = fechaValida(valor);
  if (!d) return { grupo: "sin_fecha", texto: "", completo: "Sin fecha de vencimiento" };
  const completo = `${dia(d)}, ${hora(d)}`;
  const hoy = mismoDia(d, ahora);
  if (d.getTime() < ahora.getTime()) return { grupo: "vencidas", texto: `Vencida · ${hoy ? hora(d) : dia(d)}`, completo: `Venció: ${completo}` };
  if (hoy) return { grupo: "hoy", texto: `Vence hoy · ${hora(d)}`, completo: `Vence: ${completo}` };
  const manana = new Date(ahora);
  manana.setDate(manana.getDate() + 1);
  return { grupo: "proximas", texto: mismoDia(d, manana) ? `Mañana · ${hora(d)}` : dia(d), completo: `Vence: ${completo}` };
}

/**
 * Bandeja de tareas y preguntas del ejecutivo (las crean las automatizaciones por etapa). Tocar una tarea abre la ficha
 * del cliente. Se cierran solas al registrar una llamada o un WhatsApp, al vender o perder el lead y con la baja.
 */
export default function Tareas() {
  const { portal } = usePortal();
  const sucursalId = portal!.id;

  const [filtro, setFiltro] = useState<Filtro>("pendiente");
  const [tareas, setTareas] = useState<Tarea[] | null>(null);
  const [pendientes, setPendientes] = useState(0);
  const [ejecutivos, setEjecutivos] = useState<string[]>([]);
  const [ejecutivo, setEjecutivo] = useState("");
  const [fichaId, setFichaId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [respuestas, setRespuestas] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState<string | null>(null);
  const [errorTarea, setErrorTarea] = useState<{ id: string; texto: string } | null>(null);

  const cargar = useCallback(() => {
    const porEjecutivo = ejecutivo ? `&ejecutivo=${encodeURIComponent(ejecutivo)}` : "";
    apiFetch<{ tareas: Tarea[]; pendientes: number; ejecutivos: string[] }>(`/api/admin/sucursales/${sucursalId}/crm/tareas?estado=${filtro}${porEjecutivo}`)
      .then((d) => {
        setTareas(d.tareas);
        setPendientes(d.pendientes);
        setEjecutivos(d.ejecutivos ?? []);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudieron cargar las tareas."));
  }, [sucursalId, filtro, ejecutivo]);

  useEffect(cargar, [cargar]);

  const cargarRef = useRef(cargar);
  cargarRef.current = cargar;
  useEffect(() => {
    const canal = supabase
      .channel(`datos:${sucursalId}`)
      .on("broadcast", { event: "tareas" }, () => cargarRef.current())
      .subscribe();
    return () => {
      void supabase.removeChannel(canal);
    };
  }, [sucursalId]);

  async function accion(t: Tarea, tipo: "completar" | "cancelar") {
    setEnviando(t.id);
    setErrorTarea(null);
    try {
      await apiFetch(`/api/admin/sucursales/${sucursalId}/crm/tareas/${t.id}/${tipo}`, {
        method: "POST",
        body: JSON.stringify(tipo === "completar" ? { respuesta: respuestas[t.id] ?? null } : {}),
      });
      setTareas((prev) => prev?.filter((x) => x.id !== t.id) ?? prev);
      setPendientes((n) => Math.max(0, n - 1));
    } catch (err) {
      setErrorTarea({ id: t.id, texto: err instanceof Error ? err.message : "No se pudo guardar." });
    } finally {
      setEnviando(null);
    }
  }

  function entradaRespuesta(t: Tarea) {
    const tipo = String(t.config.tipo_respuesta ?? "texto");
    const valor = respuestas[t.id] ?? "";
    const poner = (v: string) => setRespuestas((r) => ({ ...r, [t.id]: v }));
    if (tipo === "opcion") {
      const opciones = Array.isArray(t.config.opciones) ? (t.config.opciones as string[]) : [];
      return (
        <select className="pt-tareas-respuesta" aria-label="Respuesta del cliente" value={valor} onChange={(e) => poner(e.target.value)}>
          <option value="">Elige una opción</option>
          {opciones.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
    }
    if (tipo === "si_no") {
      return (
        <select className="pt-tareas-respuesta" aria-label="Respuesta del cliente" value={valor} onChange={(e) => poner(e.target.value)}>
          <option value="">Elige</option>
          <option value="Sí">Sí</option>
          <option value="No">No</option>
        </select>
      );
    }
    if (tipo === "fecha") {
      return (
        <input
          type="date"
          className="pt-tareas-respuesta"
          aria-label="Respuesta del cliente"
          min="2000-01-01"
          max={new Date().toISOString().slice(0, 10)}
          value={valor}
          onChange={(e) => poner(e.target.value)}
        />
      );
    }
    return (
      <input
        type={tipo === "numero" ? "number" : "text"}
        className="pt-tareas-respuesta"
        aria-label="Respuesta del cliente"
        placeholder="Respuesta del cliente"
        value={valor}
        onChange={(e) => poner(e.target.value)}
      />
    );
  }

  const ahora = new Date();
  // Con el filtro puesto (o si el ejecutivo solo ve las suyas) el nombre se repetiría en cada fila.
  const mostrarEjecutivo = !ejecutivo && ejecutivos.length > 0;

  function fila(t: Tarea) {
    const v = vencimiento(t.vence_en, ahora);
    const esPregunta = t.tipo === "pregunta";
    // La pastilla solo distingue los tipos especiales; la tarea común no la lleva.
    const tipo = esPregunta ? "Pregunta" : t.config.llamada === true ? "Llamada" : t.config.contrato === true ? "Contrato" : null;
    const meta = [t.telefono_principal, t.etapa_embudo, nombreCampana(t.campana), t.agencia, mostrarEjecutivo ? t.asignado_a : null].filter(Boolean).join(" · ");
    const completada = fechaValida(t.completada_en);
    const abrir = () => setFichaId(t.oportunidad_id);

    return (
      <li key={t.id} className="pt-tareas-fila">
        <div
          className="pt-tareas-principal"
          role="button"
          tabIndex={0}
          title="Abrir la ficha del cliente"
          onClick={abrir}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              abrir();
            }
          }}
        >
          <span className="pt-tareas-linea">
            <strong className="pt-tareas-cliente">{t.cliente ?? "Sin nombre"}</strong>
            {tipo && <span className="pt-tareas-tipo">{tipo}</span>}
          </span>
          <span className="pt-tareas-que">
            <span className="pt-tareas-que-titulo">{t.titulo}</span>
            {t.descripcion ? ` · ${t.descripcion}` : ""}
          </span>
          {(meta || t.vin) && (
            <span className="pt-tareas-meta">
              {meta}
              {meta && t.vin ? " · " : ""}
              {t.vin && <span className="pt-tareas-vin">{t.vin}</span>}
            </span>
          )}
          {filtro === "hecha" && t.respuesta && <span className="pt-tareas-nota">Respuesta: {t.respuesta}</span>}
          {filtro === "hecha" && t.cierre_automatico === "contacto" && <span className="pt-tareas-nota">Se cerró sola al registrar una llamada o un WhatsApp.</span>}
        </div>

        <div className="pt-tareas-cuando">
          {filtro === "pendiente" && v.texto && (
            <span
              className={`pt-tareas-vence${v.grupo === "vencidas" ? " pt-tareas-vence-tarde" : v.grupo === "hoy" ? " pt-tareas-vence-hoy" : ""}`}
              title={v.completo}
            >
              {(v.grupo === "vencidas" || v.grupo === "hoy") && <IconoReloj />}
              {v.texto}
            </span>
          )}
          {filtro === "hecha" && completada && (
            <span className="pt-tareas-hecha-el" title={v.completo}>
              <IconoCheck />
              Hecha · {dia(completada)}, {hora(completada)}
            </span>
          )}
        </div>

        <div className="pt-tareas-acciones">
          {filtro === "pendiente" && (
            <>
              {t.config.llamada === true && t.telefono_principal && (
                <a className="boton-secundario-claro pt-tareas-boton" href={`tel:${t.telefono_principal.replace(/[^\d+]/g, "")}`}>
                  <IconoLlamada />
                  Llamar
                </a>
              )}
              {esPregunta && entradaRespuesta(t)}
              <button type="button" className="boton-secundario-claro pt-tareas-boton pt-tareas-hecha" disabled={enviando === t.id} onClick={() => accion(t, "completar")}>
                <IconoCheck />
                {esPregunta ? "Registrar" : "Hecha"}
              </button>
              <button
                type="button"
                className="boton-tenue pt-tareas-descartar"
                title="Quita la tarea de pendientes sin marcarla como hecha. El lead no cambia."
                disabled={enviando === t.id}
                onClick={() => accion(t, "cancelar")}
              >
                Descartar
              </button>
            </>
          )}
        </div>

        {errorTarea?.id === t.id && (
          <div className="pt-tareas-error">
            <Alerta tipo="error">{errorTarea.texto}</Alerta>
          </div>
        )}
      </li>
    );
  }

  // Pendientes se agrupan por urgencia; dentro de cada grupo se respeta el orden del servidor. Hechas va en una sola lista.
  const grupos =
    filtro === "pendiente" && tareas
      ? GRUPOS.map((g) => ({ ...g, tareas: tareas.filter((t) => vencimiento(t.vence_en, ahora).grupo === g.clave) })).filter((g) => g.tareas.length > 0)
      : [];

  return (
    <div className="pagina-formulario pt-tareas pantalla-fija">
      <p className="pt-tareas-intro">
        Se crean solas cuando un lead entra a un estado con automatizaciones. Se cierran al registrar una llamada o un WhatsApp, al vender o perder el lead, o
        con la baja.
      </p>

      <div className="pt-tareas-barra">
        <div className="vista-selector pt-tareas-vista" role="group" aria-label="Estado de las tareas">
          <button
            type="button"
            className={`vista-opcion pt-tareas-segmento${filtro === "pendiente" ? " vista-opcion-activa" : ""}`}
            aria-pressed={filtro === "pendiente"}
            onClick={() => setFiltro("pendiente")}
          >
            Pendientes
            {pendientes > 0 && <span className="pt-tareas-cuenta">{pendientes}</span>}
          </button>
          <button
            type="button"
            className={`vista-opcion pt-tareas-segmento${filtro === "hecha" ? " vista-opcion-activa" : ""}`}
            aria-pressed={filtro === "hecha"}
            onClick={() => setFiltro("hecha")}
          >
            Hechas
          </button>
        </div>
        {ejecutivos.length > 0 && (
          <select className="pt-tareas-ejecutivo" aria-label="Ejecutivo" value={ejecutivo} onChange={(e) => setEjecutivo(e.target.value)}>
            <option value="">Todos los ejecutivos</option>
            {ejecutivos.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Al cambiar de Pendientes a Hechas, la lista empieza desde arriba. */}
      <div key={filtro} className="pantalla-fija-cuerpo">
        {error && <Alerta tipo="error">{error}</Alerta>}
        {!tareas && !error && <Cargador />}

        {tareas && tareas.length === 0 && (
          <div className="marcador">
            <strong>{filtro === "pendiente" ? "No hay tareas pendientes" : "Todavía no hay tareas hechas"}</strong>
            <span>Las tareas aparecen cuando un lead entra a un estado con automatizaciones activas.</span>
          </div>
        )}

        {filtro === "pendiente" && tareas && pendientes > tareas.length && (
          <p className="pt-tareas-aviso">
            Se muestran las primeras {tareas.length} de {pendientes} pendientes.
          </p>
        )}

        {grupos.map((g) => (
          <section key={g.clave} className="pt-tareas-grupo" aria-labelledby={`pt-tareas-grupo-${g.clave}`}>
            <h2 id={`pt-tareas-grupo-${g.clave}`} className={`pt-tareas-grupo-cab pt-tareas-grupo-${g.clave}`}>
              {g.titulo}
              <span className="pt-tareas-grupo-cuenta">{g.tareas.length}</span>
            </h2>
            <ul className="pt-tareas-lista">{g.tareas.map(fila)}</ul>
          </section>
        ))}

        {filtro === "hecha" && tareas && tareas.length > 0 && (
          <section className="pt-tareas-grupo pt-tareas-grupo-plano" aria-label="Tareas hechas">
            <ul className="pt-tareas-lista">{tareas.map(fila)}</ul>
          </section>
        )}
      </div>

      {fichaId && <FichaOportunidad sucursalId={sucursalId} oportunidadId={fichaId} onCerrar={() => setFichaId(null)} onCambio={cargar} />}
    </div>
  );
}
