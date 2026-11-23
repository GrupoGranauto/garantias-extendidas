import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import Alerta from "../componentes/Alerta";
import Cargador from "../componentes/Cargador";
import {
  IconoAlerta,
  IconoBuscar,
  IconoChat,
  IconoCheck,
  IconoClip,
  IconoDocumento,
  IconoFlecha,
  IconoMensaje,
  IconoReloj,
  IconoXMarca,
} from "../componentes/Iconos";
import { apiFetch } from "../lib/api";
import { nombreCampana, nombreIdioma } from "../lib/nombres";
import { usePortal } from "./PortalProvider";
import { useEventosChat } from "./useEventosChat";
import {
  VENTANA_POCA_MS,
  TipoMensaje,
  contenidoMensaje,
  estadoVentana24h,
  etiquetaFecha,
  diasDesdeHoy,
  formatearHora,
  formatearRestante,
  iconoEstadoEnvio,
  mapaReacciones,
  type Conversacion,
  type Mensaje,
  type PlantillaDisponible,
} from "./whatsappComun";
import { useRealtimeChat } from "./useRealtimeChat";
import FichaOportunidad from "./FichaOportunidad";


function etiquetaConversacion(c: Conversacion): string {
  // El nombre de la base cargada manda sobre el nombre del perfil de WhatsApp.
  return c.lead?.nombre?.trim() || c.nombre_contacto?.trim() || c.wa_id;
}

function iniciales(texto: string): string {
  const limpio = texto.trim();
  return limpio ? limpio.charAt(0).toUpperCase() : "?";
}

/** «Campaña 12 meses · Contactado · Ana» (en la lista va sin la palabra «Campaña» para que quepa). */
function textoLead(lead: NonNullable<Conversacion["lead"]>, conPrefijo: boolean): string {
  const campana = nombreCampana(lead.campana);
  return [campana && (conPrefijo ? `Campaña ${campana}` : campana), lead.etapa, lead.ejecutivo].filter(Boolean).join(" · ");
}

/** Hora en la tarjeta de la lista: la hora si es de hoy, si no la misma etiqueta de día que el separador del hilo. */
function formatearHoraLista(valor: string | null): string {
  if (!valor) return "";
  const fecha = new Date(valor);
  if (diasDesdeHoy(fecha) <= 0) return fecha.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
  return etiquetaFecha(valor);
}

/** Línea de previsualización en el listado de conversaciones: texto si es texto, ícono + etiqueta si no. */
function previewConversacion(c: Conversacion): ReactNode {
  if (!c.ultimo_mensaje_tipo) return c.wa_id;
  if (c.ultimo_mensaje_texto) return c.ultimo_mensaje_texto;
  return <TipoMensaje tipo={c.ultimo_mensaje_tipo} />;
}

/** Chat de WhatsApp de la sucursal: conversaciones a la izquierda, hilo a la derecha. Tiempo real por SSE. */
export default function Chat() {
  const { portal } = usePortal();
  const sucursalId = portal!.id;
  // Ficha de la oportunidad a la que corresponde la conversación abierta.
  const [fichaId, setFichaId] = useState<string | null>(null);

  const [conversaciones, setConversaciones] = useState<Conversacion[] | null>(null);
  const [errorLista, setErrorLista] = useState<string | null>(null);
  const [vista, setVista] = useState<"activas" | "no_leidos" | "resueltas">("activas");
  const [busqueda, setBusqueda] = useState("");
  const [resolviendo, setResolviendo] = useState(false);
  const [seleccionadaId, setSeleccionadaId] = useState<string | null>(null);
  const seleccionadaIdRef = useRef<string | null>(null);
  useEffect(() => {
    seleccionadaIdRef.current = seleccionadaId;
  }, [seleccionadaId]);

  const [mensajes, setMensajes] = useState<Mensaje[] | null>(null);
  const [errorHilo, setErrorHilo] = useState<string | null>(null);

  const [borrador, setBorrador] = useState("");
  const [imagenAdjunta, setImagenAdjunta] = useState<File | null>(null);
  const [imagenVista, setImagenVista] = useState<string | null>(null);
  const [plantillas, setPlantillas] = useState<PlantillaDisponible[] | null>(null);
  const [enviandoPlantilla, setEnviandoPlantilla] = useState(false);
  const [, forzarRecalculoVentana] = useState(0);

  useEffect(() => {
    const intervalo = setInterval(() => forzarRecalculoVentana((n) => n + 1), 60000);
    return () => clearInterval(intervalo);
  }, []);

  const finHiloRef = useRef<HTMLDivElement>(null);
  const archivoInputRef = useRef<HTMLInputElement>(null);
  const borradorInputRef = useRef<HTMLInputElement>(null);

  /** Botón «Plantilla»: hace lo mismo que escribir "/" (abre el selector) y deja el cursor listo para filtrar. */
  function abrirPlantillas() {
    setBorrador("/");
    borradorInputRef.current?.focus();
  }

  function cargarConversaciones() {
    const resueltas = vista === "resueltas" ? "true" : "false";
    const noLeidos = vista === "no_leidos" ? "&no_leidos=true" : "";
    apiFetch<Conversacion[]>(
      `/api/admin/sucursales/${sucursalId}/whatsapp/conversaciones?resueltas=${resueltas}${noLeidos}`,
    )
      .then((lista) => {
        setConversaciones(lista);
        setErrorLista(null);
      })
      .catch((err) => setErrorLista(err instanceof Error ? err.message : "No se pudieron cargar las conversaciones."));
  }

  useEffect(() => {
    setSeleccionadaId(null);
    cargarConversaciones();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sucursalId, vista]);

  useEffect(() => {
    apiFetch<PlantillaDisponible[]>(`/api/admin/sucursales/${sucursalId}/whatsapp/plantillas-disponibles`)
      .then(setPlantillas)
      .catch(() => setPlantillas([]));
  }, [sucursalId]);

  async function alternarResuelto() {
    if (!seleccionadaId) return;
    setResolviendo(true);
    try {
      await apiFetch(`/api/admin/sucursales/${sucursalId}/whatsapp/conversaciones/${seleccionadaId}/resolver`, {
        method: "POST",
        body: JSON.stringify({ resuelto: vista !== "resueltas" }),
      });
      setSeleccionadaId(null);
      cargarConversaciones();
    } catch (err) {
      setErrorHilo(err instanceof Error ? err.message : "No se pudo actualizar la conversación.");
    } finally {
      setResolviendo(false);
    }
  }

  function cargarMensajes(id: string) {
    apiFetch<Mensaje[]>(`/api/admin/sucursales/${sucursalId}/whatsapp/conversaciones/${id}/mensajes`)
      .then((lista) => {
        setMensajes(lista);
        setErrorHilo(null);
      })
      .catch((err) => setErrorHilo(err instanceof Error ? err.message : "No se pudieron cargar los mensajes."));
  }

  useEffect(() => {
    if (!seleccionadaId) {
      setMensajes(null);
      return;
    }
    setMensajes(null);
    cargarMensajes(seleccionadaId);
    apiFetch(`/api/admin/sucursales/${sucursalId}/whatsapp/conversaciones/${seleccionadaId}/leido`, { method: "POST" }).catch(
      () => {
        // no es crítico si falla marcar como leído
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seleccionadaId, sucursalId]);

  useEventosChat(sucursalId, (evento) => {
    cargarConversaciones();
    if (evento.conversacionId === seleccionadaIdRef.current) {
      cargarMensajes(evento.conversacionId);
      if (evento.tipo === "mensaje_entrante") {
        apiFetch(`/api/admin/sucursales/${sucursalId}/whatsapp/conversaciones/${evento.conversacionId}/leido`, {
          method: "POST",
        }).catch(() => {
          // no es crítico si falla marcar como leído
        });
      }
    }
  });

  // Supabase Realtime: mantiene la lista en vivo entre asesores (y si cambia el
  // dueño de un chat suelto, le desaparece a los demás al instante).
  useRealtimeChat(sucursalId, () => {
    cargarConversaciones();
    const sel = seleccionadaIdRef.current;
    if (sel) cargarMensajes(sel);
  });

  function desplazarAlFinal() {
    finHiloRef.current?.scrollIntoView({ block: "end" });
  }

  useEffect(() => {
    desplazarAlFinal();
  }, [mensajes]);

  function seleccionar(id: string) {
    setSeleccionadaId(id);
    setConversaciones((prev) => (prev ? prev.map((c) => (c.id === id ? { ...c, no_leidos: 0 } : c)) : prev));
  }

  function leerComoBase64(archivo: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const lector = new FileReader();
      lector.onload = () => resolve(String(lector.result));
      lector.onerror = () => reject(new Error("No se pudo leer el archivo."));
      lector.readAsDataURL(archivo);
    });
  }

  async function enviarPlantilla(plantilla: PlantillaDisponible) {
    if (!seleccionadaId) return;
    setBorrador("");

    const tempId = `temp-${crypto.randomUUID()}`;
    const optimista: Mensaje = {
      id: tempId,
      wa_message_id: null,
      direccion: "saliente",
      tipo: "texto",
      texto: `Plantilla: ${plantilla.nombre}`,
      media_url: null,
      media_mime_type: null,
      media_nombre_archivo: null,
      reaccion_emoji: null,
      reaccion_a_wa_message_id: null,
      estado: "enviando",
      error_detalle: null,
      creado_en: new Date().toISOString(),
    };
    setMensajes((prev) => [...(prev ?? []), optimista]);
    setEnviandoPlantilla(true);

    try {
      const mensaje = await apiFetch<Mensaje>(
        `/api/admin/sucursales/${sucursalId}/whatsapp/conversaciones/${seleccionadaId}/plantilla`,
        { method: "POST", body: JSON.stringify({ plantilla_id: plantilla.id }) },
      );
      setMensajes((prev) => (prev ?? []).map((m) => (m.id === tempId ? mensaje : m)));
      cargarConversaciones();
    } catch (err) {
      const detalle = err instanceof Error ? err.message : "No se pudo enviar la plantilla.";
      setMensajes((prev) => (prev ?? []).map((m) => (m.id === tempId ? { ...m, estado: "fallido", error_detalle: detalle } : m)));
      setErrorHilo(detalle);
    } finally {
      setEnviandoPlantilla(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!seleccionadaId) return;
    if (borrador.startsWith("/")) return; // se manda desde el picker de plantillas, no como texto
    const texto = borrador.trim();
    const archivo = imagenAdjunta;
    if (!texto && !archivo) return;

    const tempId = `temp-${crypto.randomUUID()}`;
    const optimista: Mensaje = {
      id: tempId,
      wa_message_id: null,
      direccion: "saliente",
      tipo: archivo ? "imagen" : "texto",
      texto: texto || null,
      media_url: archivo ? URL.createObjectURL(archivo) : null,
      media_mime_type: archivo?.type ?? null,
      media_nombre_archivo: null,
      reaccion_emoji: null,
      reaccion_a_wa_message_id: null,
      estado: "enviando",
      error_detalle: null,
      creado_en: new Date().toISOString(),
    };

    setMensajes((prev) => [...(prev ?? []), optimista]);
    setBorrador("");
    setImagenAdjunta(null);
    if (archivoInputRef.current) archivoInputRef.current.value = "";

    try {
      let mensaje: Mensaje;
      if (archivo) {
        const contenido_base64 = await leerComoBase64(archivo);
        mensaje = await apiFetch<Mensaje>(
          `/api/admin/sucursales/${sucursalId}/whatsapp/conversaciones/${seleccionadaId}/media`,
          {
            method: "POST",
            body: JSON.stringify({
              nombre_archivo: archivo.name,
              tipo_mime: archivo.type,
              contenido_base64,
              caption: texto || undefined,
            }),
          },
        );
      } else {
        mensaje = await apiFetch<Mensaje>(
          `/api/admin/sucursales/${sucursalId}/whatsapp/conversaciones/${seleccionadaId}/mensajes`,
          { method: "POST", body: JSON.stringify({ texto }) },
        );
      }
      setMensajes((prev) => (prev ?? []).map((m) => (m.id === tempId ? mensaje : m)));
      cargarConversaciones();
    } catch (err) {
      const detalle = err instanceof Error ? err.message : "No se pudo enviar el mensaje.";
      setMensajes((prev) => (prev ?? []).map((m) => (m.id === tempId ? { ...m, estado: "fallido", error_detalle: detalle } : m)));
      setErrorHilo(detalle);
    }
  }

  const seleccionada = conversaciones?.find((c) => c.id === seleccionadaId) ?? null;
  const ventana = estadoVentana24h(seleccionada?.ultimo_mensaje_cliente_en ?? null);

  const mostrarPickerPlantillas = borrador.startsWith("/");
  const plantillasFiltradas = mostrarPickerPlantillas
    ? (plantillas ?? []).filter((p) => p.nombre.toLowerCase().includes(borrador.slice(1).trim().toLowerCase()))
    : [];

  const conversacionesFiltradas = (conversaciones ?? []).filter((c) => {
    const texto = busqueda.trim().toLowerCase();
    if (!texto) return true;
    return etiquetaConversacion(c).toLowerCase().includes(texto) || c.wa_id.includes(texto);
  });
  const totalNoLeidos = conversacionesFiltradas.reduce((suma, c) => suma + (c.no_leidos > 0 ? 1 : 0), 0);

  // Texto del estado vacío de la lista según la pestaña (sin esto, «No leídos» vacío parecía un error).
  const vacioLista =
    vista === "no_leidos"
      ? { titulo: "Estás al día", texto: "No hay conversaciones con mensajes sin leer." }
      : vista === "resueltas"
        ? { titulo: "Sin conversaciones resueltas", texto: "Las que marques como resueltas aparecerán aquí." }
        : { titulo: "Sin conversaciones todavía", texto: "Cuando un cliente escriba por WhatsApp, aparecerá aquí." };

  const PESTANAS: { clave: typeof vista; texto: string }[] = [
    { clave: "activas", texto: "Activas" },
    { clave: "no_leidos", texto: "No leídos" },
    { clave: "resueltas", texto: "Resueltas" },
  ];

  return (
    // pt-chat-con-hilo: en pantallas chicas se muestra la lista o el hilo, no los dos.
    <div className={`chat-inbox pt-chat${seleccionada ? " pt-chat-con-hilo" : ""}`}>
      <aside className="chat-lista">
        <header className="chat-lista-cabecera">
          <label className="tabla-buscar pt-chat-buscar">
            <IconoBuscar />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por nombre o teléfono"
              aria-label="Buscar conversación"
            />
          </label>
          <div className="chat-tabs" role="tablist" aria-label="Filtrar conversaciones">
            {PESTANAS.map((p) => (
              <button
                key={p.clave}
                type="button"
                role="tab"
                aria-selected={vista === p.clave}
                className={`chat-tab${vista === p.clave ? " chat-tab-activo" : ""}`}
                onClick={() => setVista(p.clave)}
              >
                {p.texto}
              </button>
            ))}
          </div>
        </header>

        {conversaciones && conversaciones.length > 0 && (
          <div className="chat-lista-contador pt-chat-contador">
            <span>
              {conversacionesFiltradas.length} {conversacionesFiltradas.length === 1 ? "conversación" : "conversaciones"}
            </span>
            {totalNoLeidos > 0 && <span className="pt-chat-contador-sin-leer">{totalNoLeidos} sin leer</span>}
          </div>
        )}

        {errorLista && (
          <div className="aviso-formulario">
            <Alerta tipo="error">{errorLista}</Alerta>
          </div>
        )}

        {!conversaciones && !errorLista && <Cargador />}

        {conversaciones && conversaciones.length === 0 && (
          <div className="marcador">
            <strong>{vacioLista.titulo}</strong>
            <span>{vacioLista.texto}</span>
          </div>
        )}

        {conversaciones && conversaciones.length > 0 && conversacionesFiltradas.length === 0 && (
          <p className="pt-chat-sin-resultados">Ninguna conversación coincide con «{busqueda.trim()}».</p>
        )}

        <div className="chat-lista-items">
          {conversacionesFiltradas.map((c) => {
            const lineaLead = c.lead ? textoLead(c.lead, false) : "";
            return (
              <button
                key={c.id}
                type="button"
                className={`chat-item${c.id === seleccionadaId ? " chat-item-activo" : ""}${c.no_leidos > 0 ? " pt-chat-item-sin-leer" : ""}`}
                aria-current={c.id === seleccionadaId ? "true" : undefined}
                onClick={() => seleccionar(c.id)}
              >
                <span className="chat-item-avatar">{iniciales(etiquetaConversacion(c))}</span>
                <span className="chat-item-datos">
                  <span className="chat-item-fila">
                    <strong>{etiquetaConversacion(c)}</strong>
                    <span className="chat-item-hora">{formatearHoraLista(c.ultimo_mensaje_en)}</span>
                  </span>
                  <span className="chat-item-fila">
                    <span className="chat-item-telefono">
                      {c.ultimo_mensaje_direccion === "saliente" &&
                        c.ultimo_mensaje_estado &&
                        iconoEstadoEnvio(c.ultimo_mensaje_estado)}
                      {previewConversacion(c)}
                    </span>
                    {c.no_leidos > 0 && (
                      <span className="chat-item-badge" aria-label={`${c.no_leidos} sin leer`}>
                        {c.no_leidos}
                      </span>
                    )}
                  </span>
                  {c.lead && (lineaLead || c.lead.baja) && (
                    <span className="pt-chat-item-lead" title={textoLead(c.lead, true)}>
                      {c.lead.baja && <span className="pt-chat-chip pt-chat-chip-baja">En baja</span>}
                      {lineaLead && <span className="pt-chat-item-lead-texto">{lineaLead}</span>}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      <section className="chat-hilo-panel">
        {!seleccionada ? (
          <div className="chat-hilo-vacio pt-chat-vacio">
            <IconoChat className="pt-chat-vacio-icono" />
            <strong>Elige una conversación</strong>
            <span>Aquí verás los mensajes y podrás responder.</span>
          </div>
        ) : (
          <>
            <header className="chat-hilo-cabecera pt-chat-cabecera">
              {/* Solo se ve en pantallas chicas, donde el hilo tapa la lista. */}
              <button
                type="button"
                className="pt-chat-volver"
                onClick={() => setSeleccionadaId(null)}
                aria-label="Volver a las conversaciones"
              >
                <IconoFlecha />
                <span>Volver</span>
              </button>
              <span className="chat-item-avatar">{iniciales(etiquetaConversacion(seleccionada))}</span>
              <div className="chat-hilo-cabecera-datos">
                <strong>{etiquetaConversacion(seleccionada)}</strong>
                <p>{seleccionada.wa_id}</p>
                {seleccionada.lead ? (
                  <p className="chat-lead pt-chat-lead">
                    {seleccionada.lead.baja && <span className="pt-chat-chip pt-chat-chip-baja">En baja</span>}
                    <span>{textoLead(seleccionada.lead, true)}</span>
                  </p>
                ) : (
                  <p className="chat-lead chat-lead-sin pt-chat-lead">Este número no está en la cartera.</p>
                )}
              </div>
              <div className="pt-chat-cabecera-acciones">
                {!ventana.cerrada && (
                  <span
                    className={`pt-chat-ventana${ventana.restanteMs < VENTANA_POCA_MS ? " pt-chat-ventana-poca" : ""}`}
                    title="Hasta 24 h después del último mensaje del cliente puedes mandarle texto e imágenes."
                  >
                    <IconoReloj />
                    Puedes escribirle libremente por {formatearRestante(ventana.restanteMs)}
                  </span>
                )}
                {seleccionada.lead?.oportunidad_id && (
                  <button
                    type="button"
                    className="boton-secundario-claro pt-chat-accion"
                    onClick={() => setFichaId(seleccionada.lead!.oportunidad_id)}
                  >
                    <IconoDocumento />
                    Ver ficha
                  </button>
                )}
                <button type="button" className="boton-tenue pt-chat-accion" onClick={alternarResuelto} disabled={resolviendo}>
                  {!resolviendo && vista !== "resueltas" && <IconoCheck />}
                  {resolviendo ? "Guardando…" : vista === "resueltas" ? "Reabrir" : "Marcar como resuelta"}
                </button>
              </div>
            </header>

            {errorHilo && (
              <div className="aviso-formulario">
                <Alerta tipo="error">{errorHilo}</Alerta>
              </div>
            )}

            <div className="chat-hilo-mensajes">
              {!mensajes && !errorHilo && <Cargador />}

              {mensajes &&
                (() => {
                  const reacciones = mapaReacciones(mensajes);
                  const visibles = mensajes.filter((m) => m.tipo !== "reaccion");
                  const elementos: ReactNode[] = [];
                  let diaAnterior: string | null = null;

                  for (const m of visibles) {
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
                        {contenidoMensaje(m, desplazarAlFinal, setImagenVista)}
                        {emoji && <span className="chat-burbuja-reaccion">{emoji}</span>}
                        <div className="chat-burbuja-remate">
                          <span>{formatearHora(m.creado_en)}</span>
                          {m.direccion === "saliente" && iconoEstadoEnvio(m.estado, m.error_detalle)}
                        </div>
                        {m.direccion === "saliente" && m.estado === "fallido" && m.error_detalle && (
                          <div className="chat-burbuja-motivo">Motivo: {m.error_detalle}</div>
                        )}
                      </div>,
                    );
                  }

                  return elementos;
                })()}
              <div ref={finHiloRef} />
            </div>

            <form className="chat-composer" onSubmit={onSubmit}>
              {ventana.cerrada && (
                <div className="chat-ventana-cerrada pt-chat-ventana-cerrada">
                  <IconoAlerta className="pt-chat-ventana-cerrada-icono" />
                  <div className="pt-chat-ventana-cerrada-texto">
                    <strong>
                      {seleccionada.ultimo_mensaje_cliente_en
                        ? "Pasaron más de 24 h desde el último mensaje del cliente."
                        : "El cliente todavía no te ha escrito."}
                    </strong>
                    <span>
                      Solo puedes mandar una plantilla aprobada. Podrás escribir libremente cuando{" "}
                      {etiquetaConversacion(seleccionada)} te vuelva a escribir.
                    </span>
                  </div>
                  {/* Con el selector ya abierto, el botón sobra (y así no hay dos botones principales). */}
                  {!mostrarPickerPlantillas && (
                    <button type="button" className="boton-guardar pt-chat-ventana-cerrada-boton" onClick={abrirPlantillas}>
                      <IconoMensaje />
                      Elegir plantilla
                    </button>
                  )}
                </div>
              )}
              {mostrarPickerPlantillas && (
                <div className="chat-plantillas-picker">
                  <div className="pt-chat-picker-cabecera">
                    <strong>Plantillas aprobadas</strong>
                    <span>
                      Se envía a {etiquetaConversacion(seleccionada)} en cuanto das clic. Escribe después de «/» para
                      filtrar.
                    </span>
                  </div>
                  {plantillas === null && <div className="chat-plantillas-picker-vacio">Cargando plantillas…</div>}
                  {plantillas !== null && plantillasFiltradas.length === 0 && (
                    <div className="chat-plantillas-picker-vacio">Sin plantillas listas para enviar así.</div>
                  )}
                  {plantillasFiltradas.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="chat-plantillas-picker-item"
                      disabled={enviandoPlantilla}
                      onClick={() => enviarPlantilla(p)}
                    >
                      <span className="chat-plantillas-picker-item-cabecera">
                        <strong>{p.nombre}</strong>
                        <span>{nombreIdioma(p.idioma)}</span>
                      </span>
                      {p.preview && <span className="chat-plantillas-picker-item-preview">{p.preview}</span>}
                    </button>
                  ))}
                </div>
              )}
              {imagenAdjunta && (
                <div className="chat-adjunto">
                  <img src={URL.createObjectURL(imagenAdjunta)} alt="" />
                  <span>{imagenAdjunta.name}</span>
                  <button
                    type="button"
                    className="chat-adjunto-quitar"
                    onClick={() => {
                      setImagenAdjunta(null);
                      if (archivoInputRef.current) archivoInputRef.current.value = "";
                    }}
                  >
                    <IconoXMarca />
                  </button>
                </div>
              )}
              <div className="chat-composer-fila">
                <input
                  ref={archivoInputRef}
                  type="file"
                  accept="image/jpeg,image/png"
                  className="chat-adjunto-input"
                  onChange={(e) => setImagenAdjunta(e.target.files?.[0] ?? null)}
                />
                <button
                  type="button"
                  className="chat-adjunto-boton"
                  onClick={() => archivoInputRef.current?.click()}
                  disabled={ventana.cerrada}
                  title={ventana.cerrada ? "Con la ventana de 24 h cerrada no se pueden mandar imágenes" : "Adjuntar imagen"}
                  aria-label="Adjuntar imagen"
                >
                  <IconoClip />
                </button>
                <button
                  type="button"
                  className="boton-tenue pt-chat-boton-plantilla"
                  onClick={abrirPlantillas}
                  title="Mandar una plantilla aprobada (también puedes escribir «/»)"
                  aria-label="Plantilla"
                >
                  <IconoMensaje />
                  <span className="pt-chat-boton-plantilla-texto">Plantilla</span>
                </button>
                <input
                  ref={borradorInputRef}
                  type="text"
                  className="pt-chat-borrador"
                  value={borrador}
                  onChange={(e) => setBorrador(e.target.value)}
                  aria-label="Mensaje"
                  placeholder={
                    ventana.cerrada
                      ? "Solo plantillas: usa el botón Plantilla o escribe «/»"
                      : imagenAdjunta
                        ? "Escribe un pie de foto (opcional)…"
                        : "Escribe un mensaje…"
                  }
                />
                <button
                  type="submit"
                  className="boton-guardar pt-chat-enviar"
                  disabled={(!borrador.trim() && !imagenAdjunta) || (ventana.cerrada && !mostrarPickerPlantillas)}
                >
                  Enviar
                </button>
              </div>
            </form>
          </>
        )}
      </section>

      {imagenVista && (
        <div className="chat-visor" onClick={() => setImagenVista(null)}>
          <button type="button" className="chat-visor-cerrar" onClick={() => setImagenVista(null)}>
            <IconoXMarca />
          </button>
          <img src={imagenVista} alt="" onClick={(e) => e.stopPropagation()} />
        </div>
      )}

      {fichaId && <FichaOportunidad sucursalId={sucursalId} oportunidadId={fichaId} onCerrar={() => setFichaId(null)} onCambio={() => {}} />}
    </div>
  );
}
