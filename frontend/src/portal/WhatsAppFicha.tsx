import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Alerta from "../componentes/Alerta";
import Cargador from "../componentes/Cargador";
import { IconoAlerta, IconoChat, IconoMensaje, IconoReloj } from "../componentes/Iconos";
import { apiFetch } from "../lib/api";
import { nombreIdioma } from "../lib/nombres";
import EnviarMasivo from "./EnviarMasivo";
import { useEventosChat } from "./useEventosChat";
import {
  VENTANA_POCA_MS,
  contenidoMensaje,
  estadoVentana24h,
  etiquetaFecha,
  formatearHora,
  formatearRestante,
  iconoEstadoEnvio,
  mapaReacciones,
  type Conversacion,
  type Mensaje,
  type PlantillaDisponible,
} from "./whatsappComun";

type Props = {
  sucursalId: string;
  oportunidadId: string;
  nombre: string;
  esAdmin: boolean;
  /** La pestaña está a la vista: solo así se marca como leída (igual que en Chat, al abrir la conversación). */
  visible: boolean;
  /** Dónde va la caja para escribir (el pie de la ficha). El hilo se pinta donde se monta el componente. */
  destinoPie: HTMLElement | null;
  /** Avisa a la ficha que salió un mensaje (su historial y el resto del portal se recargan). */
  onEnviado: () => void;
};

type Busqueda = { conversacion: Conversacion | null; ajena: boolean };

function mensajeOptimista(texto: string): Mensaje {
  return {
    id: `temp-${crypto.randomUUID()}`,
    wa_message_id: null,
    direccion: "saliente",
    tipo: "texto",
    texto,
    media_url: null,
    media_mime_type: null,
    media_nombre_archivo: null,
    reaccion_emoji: null,
    reaccion_a_wa_message_id: null,
    estado: "enviando",
    error_detalle: null,
    creado_en: new Date().toISOString(),
  };
}

/**
 * El chat de WhatsApp del lead dentro de su ficha: la misma conversación que se ve en Chat, con las mismas
 * reglas (texto libre solo dentro de las 24 h desde el último mensaje del cliente; fuera de ellas, plantilla).
 * Nada sale sin un clic: al abrir solo se leen los mensajes.
 */
export default function WhatsAppFicha({ sucursalId, oportunidadId, nombre, esAdmin, visible, destinoPie, onEnviado }: Props) {
  // undefined = buscando
  const [busqueda, setBusqueda] = useState<Busqueda | undefined>(undefined);
  const [errorBusqueda, setErrorBusqueda] = useState<string | null>(null);
  const [mensajes, setMensajes] = useState<Mensaje[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [borrador, setBorrador] = useState("");
  const [plantillas, setPlantillas] = useState<PlantillaDisponible[] | null>(null);
  const [verPlantillas, setVerPlantillas] = useState(false);
  const [enviandoPlantilla, setEnviandoPlantilla] = useState(false);
  const [masivo, setMasivo] = useState(false);
  const [avisoMasivo, setAvisoMasivo] = useState<string | null>(null);
  const [, forzarRecalculoVentana] = useState(0);
  const hiloRef = useRef<HTMLDivElement>(null);
  const conversacion = busqueda?.conversacion ?? null;
  const conversacionRef = useRef<Conversacion | null>(null);
  conversacionRef.current = conversacion;
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  // El modal del masivo depende de este arreglo: uno nuevo en cada render lo reiniciaría.
  const ids = useMemo(() => [oportunidadId], [oportunidadId]);

  const base = `/api/admin/sucursales/${sucursalId}/whatsapp/conversaciones`;

  /** La conversación del lead (por su contacto o su teléfono), aunque el cliente todavía no haya contestado. */
  function buscar() {
    apiFetch<Busqueda>(`${base}/por-oportunidad/${oportunidadId}`)
      .then((r) => {
        setBusqueda(r);
        setErrorBusqueda(null);
      })
      .catch((err) => setErrorBusqueda(err instanceof Error ? err.message : "No se pudo cargar la conversación."));
  }

  function cargarMensajes(id: string) {
    apiFetch<Mensaje[]>(`${base}/${id}/mensajes`)
      .then((lista) => {
        setMensajes(lista);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudieron cargar los mensajes."));
  }

  function marcarLeido(id: string) {
    apiFetch(`${base}/${id}/leido`, { method: "POST" }).catch(() => {
      // no es crítico si falla marcar como leído
    });
  }

  useEffect(buscar, [sucursalId, oportunidadId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    apiFetch<PlantillaDisponible[]>(`/api/admin/sucursales/${sucursalId}/whatsapp/plantillas-disponibles`)
      .then(setPlantillas)
      .catch(() => setPlantillas([]));
  }, [sucursalId]);

  const idConversacion = conversacion?.id;
  useEffect(() => {
    if (!idConversacion) return;
    setMensajes(null);
    cargarMensajes(idConversacion);
  }, [idConversacion]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leída solo cuando de verdad se está viendo: con la pestaña oculta no se toca el contador del equipo.
  const noLeidos = conversacion?.no_leidos ?? 0;
  useEffect(() => {
    if (visible && idConversacion && noLeidos > 0) marcarLeido(idConversacion);
  }, [visible, idConversacion, noLeidos]); // eslint-disable-line react-hooks/exhaustive-deps

  // La ventana de 24 h se recalcula cada minuto.
  useEffect(() => {
    const intervalo = setInterval(() => forzarRecalculoVentana((n) => n + 1), 60000);
    return () => clearInterval(intervalo);
  }, []);

  // Al cambiar los mensajes o volver a la pestaña, el hilo baja al último.
  useEffect(() => {
    const el = hiloRef.current;
    if (el && visible) el.scrollTop = el.scrollHeight;
  }, [mensajes, visible]);

  // Tiempo real. Con conversación: solo la suya. Sin ella: se vuelve a buscar (con un respiro) por si es la primera vez.
  const reBuscarRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (reBuscarRef.current) clearTimeout(reBuscarRef.current);
  }, []);
  useEventosChat(sucursalId, (evento) => {
    const actual = conversacionRef.current;
    if (actual) {
      if (evento.conversacionId !== actual.id) return;
      cargarMensajes(actual.id);
      if (evento.tipo !== "estado_actualizado") buscar(); // la ventana de 24 h pudo cambiar
      if (evento.tipo === "mensaje_entrante" && visibleRef.current) marcarLeido(actual.id);
      return;
    }
    if (evento.tipo === "estado_actualizado") return;
    if (reBuscarRef.current) clearTimeout(reBuscarRef.current);
    reBuscarRef.current = setTimeout(buscar, 1500);
  });

  async function enviarPlantilla(p: PlantillaDisponible) {
    if (!conversacion) return;
    const optimista = mensajeOptimista(`Plantilla: ${p.nombre}`);
    setMensajes((prev) => [...(prev ?? []), optimista]);
    setVerPlantillas(false);
    setEnviandoPlantilla(true);
    try {
      const mensaje = await apiFetch<Mensaje>(`${base}/${conversacion.id}/plantilla`, {
        method: "POST",
        body: JSON.stringify({ plantilla_id: p.id }),
      });
      setMensajes((prev) => (prev ?? []).map((m) => (m.id === optimista.id ? mensaje : m)));
      onEnviado();
    } catch (err) {
      const detalle = err instanceof Error ? err.message : "No se pudo enviar la plantilla.";
      setMensajes((prev) => (prev ?? []).map((m) => (m.id === optimista.id ? { ...m, estado: "fallido", error_detalle: detalle } : m)));
      setError(detalle);
    } finally {
      setEnviandoPlantilla(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!conversacion) return;
    const texto = borrador.trim();
    if (!texto) return;
    const optimista = mensajeOptimista(texto);
    setMensajes((prev) => [...(prev ?? []), optimista]);
    setBorrador("");
    try {
      const mensaje = await apiFetch<Mensaje>(`${base}/${conversacion.id}/mensajes`, {
        method: "POST",
        body: JSON.stringify({ texto }),
      });
      setMensajes((prev) => (prev ?? []).map((m) => (m.id === optimista.id ? mensaje : m)));
      onEnviado();
    } catch (err) {
      const detalle = err instanceof Error ? err.message : "No se pudo enviar el mensaje.";
      setMensajes((prev) => (prev ?? []).map((m) => (m.id === optimista.id ? { ...m, estado: "fallido", error_detalle: detalle } : m)));
      setError(detalle);
    }
  }

  // Primera búsqueda fallida: error con reintento. Si falla una recarga, se conserva lo que ya se ve.
  if (busqueda === undefined) {
    if (errorBusqueda) {
      return (
        <div className="fx-wa-error">
          <Alerta tipo="error">{errorBusqueda}</Alerta>
          <button type="button" className="boton-secundario-claro" onClick={buscar}>
            Reintentar
          </button>
        </div>
      );
    }
    return <Cargador />;
  }

  // ---------- Sin conversación todavía (o la atiende otro ejecutivo) ----------
  if (!conversacion) {
    const texto = busqueda.ajena
      ? "Este cliente ya tiene conversación, pero la atiende otro ejecutivo."
      : esAdmin
        ? "Para escribirle primero hace falta una plantilla aprobada. Al mandarla, la conversación aparece aquí."
        : "Aparece aquí en cuanto el cliente escriba o se le mande una plantilla. La primera plantilla la manda el administrador.";
    return (
      <>
        <div className="fx-wa-vacio">
          <span className="fx-wa-vacio-icono">
            <IconoChat />
          </span>
          <div className="fx-wa-vacio-texto">
            <strong>{busqueda.ajena ? "Conversación de otro ejecutivo" : "Todavía no hay conversación de WhatsApp con este lead"}</strong>
            <p>{texto}</p>
          </div>
        </div>
        {avisoMasivo && <Alerta tipo="ok">{avisoMasivo}</Alerta>}
        {destinoPie &&
          createPortal(
            <div className="fx-wa-composer">
              <textarea
                className="auto-input"
                rows={3}
                disabled
                placeholder={busqueda.ajena ? "La conversación la atiende otro ejecutivo" : "Todavía no hay conversación: el primer mensaje tiene que ser una plantilla"}
                aria-label="Mensaje de WhatsApp"
              />
              <div className="fx-wa-composer-acciones">
                {esAdmin && !busqueda.ajena && (
                  <button type="button" className="boton-guardar" onClick={() => setMasivo(true)}>
                    <IconoMensaje />
                    Enviar plantilla
                  </button>
                )}
              </div>
            </div>,
            destinoPie,
          )}
        {masivo && (
          <EnviarMasivo
            sucursalId={sucursalId}
            ids={ids}
            descripcion={`Se manda a ${nombre}.`}
            onCerrar={() => setMasivo(false)}
            onEnviado={(m) => {
              setMasivo(false);
              setAvisoMasivo(m);
              onEnviado();
              buscar();
            }}
          />
        )}
      </>
    );
  }

  // ---------- Conversación ----------
  const ventana = estadoVentana24h(conversacion.ultimo_mensaje_cliente_en);
  const reacciones = mensajes ? mapaReacciones(mensajes) : {};
  const elementos: ReactNode[] = [];
  let diaAnterior: string | null = null;
  for (const m of (mensajes ?? []).filter((x) => x.tipo !== "reaccion")) {
    const dia = new Date(m.creado_en).toDateString();
    if (dia !== diaAnterior) {
      elementos.push(
        <div key={`fecha-${dia}`} className="chat-separador-fecha">
          <span>{etiquetaFecha(m.creado_en)}</span>
        </div>,
      );
      diaAnterior = dia;
    }
    const emoji = m.wa_message_id ? reacciones[m.wa_message_id] : undefined;
    elementos.push(
      <div key={m.id} className={`chat-burbuja chat-burbuja-${m.direccion}`}>
        {contenidoMensaje(m, () => hiloRef.current?.scrollTo({ top: hiloRef.current.scrollHeight }), (url) => window.open(url, "_blank", "noreferrer"))}
        {emoji && <span className="chat-burbuja-reaccion">{emoji}</span>}
        <div className="chat-burbuja-remate">
          <span>{formatearHora(m.creado_en)}</span>
          {m.direccion === "saliente" && iconoEstadoEnvio(m.estado, m.error_detalle)}
        </div>
        {m.direccion === "saliente" && m.estado === "fallido" && m.error_detalle && <div className="chat-burbuja-motivo">Motivo: {m.error_detalle}</div>}
      </div>,
    );
  }

  const pie = (
    <>
      {verPlantillas && (
        <div className="fx-wa-plantillas" id={`fx-wa-plantillas-${oportunidadId}`}>
          <div className="fx-wa-plantillas-cab">
            <strong>Plantillas aprobadas</strong>
            <span>Se envía en cuanto la tocas.</span>
          </div>
          {plantillas === null && <p className="ficha-ayuda">Cargando plantillas…</p>}
          {plantillas?.length === 0 && <p className="ficha-ayuda">Sin plantillas listas para enviar así.</p>}
          {plantillas?.map((p) => (
            <button key={p.id} type="button" className="fx-wa-plantilla" disabled={enviandoPlantilla} onClick={() => enviarPlantilla(p)}>
              <strong>{p.nombre}</strong>
              <span>{p.preview}</span>
              <small>{nombreIdioma(p.idioma)}</small>
            </button>
          ))}
        </div>
      )}

      <form className="fx-wa-composer" onSubmit={onSubmit}>
        <textarea
          className="auto-input"
          rows={3}
          value={borrador}
          onChange={(e) => setBorrador(e.target.value)}
          onKeyDown={(e) => {
            // Enter manda, como en Chat; Mayús + Enter hace salto de línea.
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder={ventana.cerrada ? "Fuera de las 24 h solo se puede mandar una plantilla" : "Escribe un mensaje de WhatsApp"}
          disabled={ventana.cerrada}
          aria-label="Mensaje de WhatsApp"
        />
        <div className="fx-wa-composer-acciones">
          <button
            type="button"
            className={ventana.cerrada && !verPlantillas ? "boton-guardar" : "boton-secundario-claro"}
            aria-expanded={verPlantillas}
            aria-controls={`fx-wa-plantillas-${oportunidadId}`}
            onClick={() => setVerPlantillas((v) => !v)}
          >
            <IconoMensaje />
            Plantilla
          </button>
          {!ventana.cerrada && <span className="fx-wa-composer-pista">Enter envía · Mayús + Enter, salto de línea</span>}
          <button type="submit" className={ventana.cerrada ? "boton-secundario-claro" : "boton-guardar"} disabled={ventana.cerrada || !borrador.trim()}>
            Enviar
          </button>
        </div>
      </form>
    </>
  );

  return (
    <div className="fx-wa">
      <div className="fx-wa-estado">
        {ventana.cerrada ? (
          <span className="pastilla fx-wa-pastilla fx-wa-pastilla-cerrada">
            <IconoAlerta />
            {conversacion.ultimo_mensaje_cliente_en ? "Pasaron más de 24 h: solo plantillas" : "El cliente no ha escrito: solo plantillas"}
          </span>
        ) : (
          <span className={`pastilla fx-wa-pastilla${ventana.restanteMs < VENTANA_POCA_MS ? " fx-wa-pastilla-poca" : ""}`}>
            <IconoReloj />
            Puedes escribirle libremente por {formatearRestante(ventana.restanteMs)}
          </span>
        )}
        {conversacion.lead?.baja && <span className="pastilla fx-wa-pastilla-baja">En baja</span>}
      </div>

      {errorBusqueda && <Alerta tipo="error">{errorBusqueda}</Alerta>}
      {error && <Alerta tipo="error">{error}</Alerta>}

      <div className="fx-wa-hilo" ref={hiloRef} role="log" aria-live="polite" aria-label="Mensajes de WhatsApp">
        {!mensajes && <Cargador />}
        {mensajes && elementos.length === 0 && <p className="ficha-ayuda">Sin mensajes todavía.</p>}
        {elementos}
      </div>

      {destinoPie && createPortal(pie, destinoPie)}
    </div>
  );
}
