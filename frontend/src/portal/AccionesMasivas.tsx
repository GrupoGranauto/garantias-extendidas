import { useState } from "react";
import { IconoFlecha, IconoMensaje, IconoTareas, IconoUsuarios, IconoXMarca } from "../componentes/Iconos";
import { apiFetch } from "../lib/api";

type Opcion = { valor: string; color: string; tipo?: string };

type Props = {
  sucursalId: string;
  ids: string[];
  etapas: Opcion[];
  motivos: Opcion[];
  ejecutivos: Opcion[];
  /** Termina una acción: recarga y muestra el mensaje. */
  onListo: (mensaje: string) => void;
  onError: (mensaje: string) => void;
  onLimpiar: () => void;
  /** Filas que cumplen el filtro actual: si son más que las elegidas, se ofrece elegirlas todas. */
  total?: number;
  onElegirTodas?: () => void;
  /** Solo el admin: manda una plantilla de WhatsApp a las filas elegidas. */
  onEnviarPlantilla?: () => void;
};

type Panel = "etapa" | "ejecutivo" | "tarea" | null;

/**
 * Barra de acciones sobre las filas elegidas: cambiar de etapa, reasignar ejecutivo o crear una tarea
 * para cada una. Se aplica todo o nada; las filas que el usuario no puede tocar, o que están en «Baja» y la acción no
 * les aplica, se cuentan como omitidas.
 * El admin además puede mandarles una plantilla de WhatsApp (masivo).
 */
export default function AccionesMasivas({
  sucursalId,
  ids,
  etapas,
  motivos,
  ejecutivos,
  onListo,
  onError,
  onLimpiar,
  total,
  onElegirTodas,
  onEnviarPlantilla,
}: Props) {
  const [panel, setPanel] = useState<Panel>(null);
  const [etapa, setEtapa] = useState(etapas[0]?.valor ?? "");
  const [motivo, setMotivo] = useState("");
  const [ejecutivo, setEjecutivo] = useState(ejecutivos[0]?.valor ?? "");
  const [titulo, setTitulo] = useState("");
  const [horas, setHoras] = useState("24");
  const [enviando, setEnviando] = useState(false);

  const esPerdida = etapas.find((e) => e.valor === etapa)?.tipo === "perdida";

  async function aplicar(accion: Record<string, unknown>, verbo: string) {
    setEnviando(true);
    try {
      // `aviso` dice por qué se dejaron fuera los leads en «Baja» (ya cuentan en omitidas).
      const r = await apiFetch<{ afectadas: number; omitidas: number; aviso?: string | null }>(`/api/admin/sucursales/${sucursalId}/crm/masivo`, {
        method: "POST",
        body: JSON.stringify({ ids, accion }),
      });
      onListo(`${verbo}: ${r.afectadas}${r.omitidas > 0 ? ` (${r.omitidas} omitidas)` : ""}${r.aviso ? `. ${r.aviso}` : ""}`);
      setPanel(null);
      setTitulo("");
    } catch (err) {
      onError(err instanceof Error ? err.message : "No se pudo aplicar la acción.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="masivo" role="region" aria-label="Acciones sobre la selección">
      <div className="masivo-fila">
        <strong className="bd-masivo-conteo">
          {ids.length.toLocaleString("es-MX")} {ids.length === 1 ? "seleccionada" : "seleccionadas"}
        </strong>
        {onElegirTodas && total !== undefined && total > ids.length && (
          <button type="button" className="boton-tenue" onClick={onElegirTodas}>
            Elegir las {total.toLocaleString("es-MX")} del filtro
          </button>
        )}
        <span className="bd-divisor" aria-hidden="true" />
        <div className="bd-masivo-acciones" role="group" aria-label="Qué hacer con la selección">
          <button
            type="button"
            className={`boton-secundario-claro bd-masivo-accion${panel === "etapa" ? " bd-masivo-accion-activa" : ""}`}
            aria-expanded={panel === "etapa"}
            onClick={() => setPanel(panel === "etapa" ? null : "etapa")}
          >
            <IconoFlecha className="icono-inline" />
            Cambiar estado del lead
          </button>
          <button
            type="button"
            className={`boton-secundario-claro bd-masivo-accion${panel === "ejecutivo" ? " bd-masivo-accion-activa" : ""}`}
            aria-expanded={panel === "ejecutivo"}
            onClick={() => setPanel(panel === "ejecutivo" ? null : "ejecutivo")}
          >
            <IconoUsuarios className="icono-inline" />
            Reasignar
          </button>
          <button
            type="button"
            className={`boton-secundario-claro bd-masivo-accion${panel === "tarea" ? " bd-masivo-accion-activa" : ""}`}
            aria-expanded={panel === "tarea"}
            onClick={() => setPanel(panel === "tarea" ? null : "tarea")}
          >
            <IconoTareas className="icono-inline" />
            Crear tarea
          </button>
        </div>
        <span className="bd-masivo-espacio" />
        {onEnviarPlantilla && (
          <button type="button" className="boton-guardar bd-masivo-whatsapp" onClick={onEnviarPlantilla}>
            <IconoMensaje className="icono-inline" />
            Enviar WhatsApp a {ids.length.toLocaleString("es-MX")}
          </button>
        )}
        <button type="button" className="boton-tenue" onClick={onLimpiar}>
          <IconoXMarca className="icono-inline" />
          Quitar selección
        </button>
      </div>

      {panel === "etapa" && (
        <div className="masivo-fila bd-masivo-panel">
          <select className="auto-input" value={etapa} onChange={(e) => setEtapa(e.target.value)} aria-label="Estado del lead destino">
            {etapas.map((e) => (
              <option key={e.valor} value={e.valor}>
                {e.valor}
              </option>
            ))}
          </select>
          {esPerdida && (
            <select className="auto-input" value={motivo} onChange={(e) => setMotivo(e.target.value)} aria-label="Motivo de pérdida">
              <option value="">Sin motivo</option>
              {motivos.map((m) => (
                <option key={m.valor} value={m.valor}>
                  {m.valor}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className="boton-guardar"
            disabled={enviando || !etapa}
            onClick={() => aplicar({ accion: "etapa", etapa, motivo: esPerdida && motivo ? motivo : null }, "Movidas")}
          >
            Mover {ids.length.toLocaleString("es-MX")}
          </button>
        </div>
      )}

      {panel === "ejecutivo" && (
        <div className="masivo-fila bd-masivo-panel">
          <select className="auto-input" value={ejecutivo} onChange={(e) => setEjecutivo(e.target.value)} aria-label="Ejecutivo destino">
            {ejecutivos.map((e) => (
              <option key={e.valor} value={e.valor}>
                {e.valor}
              </option>
            ))}
          </select>
          <button type="button" className="boton-guardar" disabled={enviando || !ejecutivo} onClick={() => aplicar({ accion: "ejecutivo", ejecutivo }, "Reasignadas")}>
            Reasignar {ids.length.toLocaleString("es-MX")}
          </button>
        </div>
      )}

      {panel === "tarea" && (
        <div className="masivo-fila bd-masivo-panel">
          <input type="text" className="auto-input masivo-titulo" placeholder="Título de la tarea" maxLength={160} value={titulo} onChange={(e) => setTitulo(e.target.value)} />
          <input type="number" min={0} className="auto-input masivo-horas" placeholder="Horas" value={horas} onChange={(e) => setHoras(e.target.value)} aria-label="Vence en horas" />
          <button
            type="button"
            className="boton-guardar"
            disabled={enviando || titulo.trim() === ""}
            onClick={() => aplicar({ accion: "tarea", titulo: titulo.trim(), vence_horas: horas === "" ? null : Math.max(0, Math.floor(Number(horas))) }, "Tareas creadas")}
          >
            Crear {ids.length.toLocaleString("es-MX")}
          </button>
        </div>
      )}
    </div>
  );
}
