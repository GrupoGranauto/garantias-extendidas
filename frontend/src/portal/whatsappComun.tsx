import type { ReactNode } from "react";
import {
  IconoAlerta,
  IconoCamara,
  IconoCheck,
  IconoDobleCheck,
  IconoDocumento,
  IconoEmoji,
  IconoMensaje,
  IconoMicrofono,
  IconoReloj,
  IconoUbicacion,
  IconoUsuarios,
  IconoVideollamada,
} from "../componentes/Iconos";
import { formatoWhatsApp } from "../lib/formatoWhatsApp";

/* Piezas del chat de WhatsApp que usan la pantalla Chat y la ficha del lead. */

export type Conversacion = {
  id: string;
  wa_id: string;
  nombre_contacto: string | null;
  ultimo_mensaje_en: string | null;
  ultimo_mensaje_tipo: string | null;
  ultimo_mensaje_texto: string | null;
  ultimo_mensaje_direccion: "entrante" | "saliente" | null;
  ultimo_mensaje_estado: string | null;
  ultimo_mensaje_cliente_en: string | null;
  no_leidos: number;
  resuelto: boolean;
  creado_en: string;
  /** A quién corresponde en la base cargada en la web (por teléfono), si coincide. */
  lead: {
    nombre: string | null;
    oportunidad_id: string | null;
    campana: string | null;
    etapa: string | null;
    ejecutivo: string | null;
    baja: boolean;
  } | null;
};

export type Mensaje = {
  id: string;
  wa_message_id: string | null;
  direccion: "entrante" | "saliente";
  tipo: string;
  texto: string | null;
  media_url: string | null;
  media_mime_type: string | null;
  media_nombre_archivo: string | null;
  reaccion_emoji: string | null;
  reaccion_a_wa_message_id: string | null;
  estado: string;
  error_detalle: string | null;
  creado_en: string;
};

export type PlantillaDisponible = { id: string; nombre: string; nombre_tecnico: string; idioma: string; preview: string };

export function formatearHora(valor: string | null): string {
  if (!valor) return "";
  return new Date(valor).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
}

export const VENTANA_24H_MS = 24 * 60 * 60 * 1000;

/**
 * Ventana de 24h de WhatsApp: solo se puede mandar texto/imagen libre dentro
 * de las 24h desde el último mensaje del CLIENTE. Pasadas, solo se reabre
 * si el cliente vuelve a escribir — no por tiempo — o se manda una plantilla.
 */
export function estadoVentana24h(ultimoMensajeClienteEn: string | null): { cerrada: boolean; restanteMs: number } {
  if (!ultimoMensajeClienteEn) return { cerrada: true, restanteMs: 0 };
  const restanteMs = VENTANA_24H_MS - (Date.now() - new Date(ultimoMensajeClienteEn).getTime());
  return { cerrada: restanteMs <= 0, restanteMs };
}

/** «5 h 12 min», o solo «12 min» en la última hora. */
export function formatearRestante(ms: number): string {
  const horas = Math.floor(ms / 3600000);
  const minutos = Math.floor((ms % 3600000) / 60000);
  return horas > 0 ? `${horas} h ${minutos} min` : `${minutos} min`;
}

/** Con menos de 2 h de ventana la pastilla pasa de informativa a aviso. */
export const VENTANA_POCA_MS = 2 * 60 * 60 * 1000;

export function diasDesdeHoy(fecha: Date): number {
  const hoy = new Date();
  const inicioHoy = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const inicioFecha = new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate());
  return Math.round((inicioHoy.getTime() - inicioFecha.getTime()) / 86400000);
}

export function nombreDia(fecha: Date): string {
  const texto = fecha.toLocaleDateString("es-MX", { weekday: "long" });
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** Etiqueta de día para separadores del hilo: "Hoy", "Ayer", nombre del día (última semana) o fecha completa. */
export function etiquetaFecha(valor: string): string {
  const fecha = new Date(valor);
  const diff = diasDesdeHoy(fecha);
  if (diff <= 0) return "Hoy";
  if (diff === 1) return "Ayer";
  if (diff < 7) return nombreDia(fecha);
  return fecha.toLocaleDateString("es-MX", { day: "2-digit", month: "2-digit", year: "numeric" });
}



export const ETIQUETAS_TIPO: Record<string, string> = {
  imagen: "Foto",
  video: "Video",
  audio: "Audio",
  documento: "Documento",
  sticker: "Sticker",
  ubicacion: "Ubicación",
  contacto: "Contacto",
  reaccion: "Reacción",
  sistema: "Mensaje",
};

export const ICONO_TIPO: Record<string, (props: { className?: string }) => ReactNode> = {
  imagen: IconoCamara,
  video: IconoVideollamada,
  audio: IconoMicrofono,
  documento: IconoDocumento,
  sticker: IconoEmoji,
  ubicacion: IconoUbicacion,
  contacto: IconoUsuarios,
  reaccion: IconoEmoji,
  sistema: IconoMensaje,
};

/** Ícono + etiqueta para un tipo de mensaje que no es texto (sin emojis). */
export function TipoMensaje({ tipo }: { tipo: string | null }) {
  if (!tipo) return null;
  const Icono = ICONO_TIPO[tipo];
  const etiqueta = ETIQUETAS_TIPO[tipo] ?? tipo;
  return (
    <span className="chat-tipo-preview">
      {Icono && <Icono className="icono-inline" />}
      {etiqueta}
    </span>
  );
}

export function iconoEstadoEnvio(estado: string, errorDetalle?: string | null): ReactNode {
  if (estado === "fallido") {
    return (
      <span className="chat-burbuja-error" title={errorDetalle ?? "No se pudo enviar"} role="img" aria-label="No se pudo enviar">
        <IconoAlerta />
      </span>
    );
  }
  if (estado === "enviando") {
    return (
      <span className="chat-burbuja-estado" title="Enviando…">
        <IconoReloj />
      </span>
    );
  }
  if (estado === "enviado") {
    return (
      <span className="chat-burbuja-estado" title="Enviado">
        <IconoCheck />
      </span>
    );
  }
  if (estado === "entregado") {
    return (
      <span className="chat-burbuja-estado" title="Entregado">
        <IconoDobleCheck />
      </span>
    );
  }
  if (estado === "leido") {
    return (
      <span className="chat-burbuja-estado chat-burbuja-estado-leido" title="Leído">
        <IconoDobleCheck />
      </span>
    );
  }
  return null;
}


/** Del listado plano de mensajes, arma un mapa wa_message_id -> emoji con la última reacción de cada uno (vacío = se quitó). */
export function mapaReacciones(mensajes: Mensaje[]): Record<string, string> {
  const mapa: Record<string, string> = {};
  for (const m of mensajes) {
    if (m.tipo !== "reaccion" || !m.reaccion_a_wa_message_id) continue;
    if (m.reaccion_emoji) mapa[m.reaccion_a_wa_message_id] = m.reaccion_emoji;
    else delete mapa[m.reaccion_a_wa_message_id];
  }
  return mapa;
}

export function contenidoMensaje(m: Mensaje, onMediaLoad: () => void, onAbrirImagen: (url: string) => void): ReactNode {
  if (m.tipo === "imagen" && m.media_url) {
    return (
      <>
        <img
          src={m.media_url}
          alt=""
          className="chat-media-imagen"
          onLoad={onMediaLoad}
          onClick={() => onAbrirImagen(m.media_url!)}
        />
        {m.texto && <div className="chat-burbuja-texto">{formatoWhatsApp(m.texto)}</div>}
      </>
    );
  }
  if (m.tipo === "video" && m.media_url) {
    return (
      <>
        <video src={m.media_url} controls className="chat-media-video" onLoadedMetadata={onMediaLoad} />
        {m.texto && <div className="chat-burbuja-texto">{formatoWhatsApp(m.texto)}</div>}
      </>
    );
  }
  if (m.tipo === "audio" && m.media_url) {
    return <audio src={m.media_url} controls className="chat-media-audio" onLoadedMetadata={onMediaLoad} />;
  }
  if (m.tipo === "sticker" && m.media_url) {
    return (
      <img
        src={m.media_url}
        alt=""
        className="chat-media-sticker"
        onLoad={onMediaLoad}
        onClick={() => onAbrirImagen(m.media_url!)}
      />
    );
  }
  if (m.tipo === "documento" && m.media_url) {
    return (
      <a href={m.media_url} target="_blank" rel="noreferrer" className="chat-media-documento">
        <IconoDocumento />
        <span>{m.media_nombre_archivo ?? "Documento"}</span>
      </a>
    );
  }
  return (
    <div className="chat-burbuja-texto">
      {m.tipo === "texto" && m.texto ? formatoWhatsApp(m.texto) : <TipoMensaje tipo={m.tipo} />}
    </div>
  );
}
