import { Fragment, useEffect, useState } from "react";
import Alerta from "../componentes/Alerta";
import Cargador from "../componentes/Cargador";
import { IconoChevron } from "../componentes/Iconos";
import { apiFetch } from "../lib/api";
import { cuandoMasivo, type Masivo } from "./MasivosEnCurso";

type Destinatario = {
  oportunidad_id: string;
  cliente: string | null;
  telefono: string | null;
  vin: string | null;
  estado: string;
  motivo: string | null;
  motivo_texto: string | null;
  error: string | null;
  enviado_en: string | null;
};

const ESTADO_MASIVO: Record<Masivo["estado"], string> = { enviando: "Enviando", terminado: "Terminado", detenido: "Detenido" };
/** Tono de la pastilla de cada estado del masivo (detenido es un aviso, no un error). */
const TONO_MASIVO: Record<Masivo["estado"], string> = { enviando: "info", terminado: "neutral", detenido: "aviso" };
const ESTADO_ENVIO: Record<string, string> = {
  pendiente: "En cola",
  enviado: "Enviado",
  entregado: "Entregado",
  leido: "Leído",
  fallido: "Fallido",
  omitido: "Omitido",
};

const pct = (n: number, de: number) => (de > 0 ? `${Math.round((n * 100) / de)}%` : "—");

/** Los masivos del grupo: quién los mandó, cuántos salieron, se entregaron y se leyeron, y el detalle de cada persona. */
export default function HistorialMasivos({ sucursalId }: { sucursalId: string }) {
  const base = `/api/admin/sucursales/${sucursalId}/crm/masivos`;
  const [masivos, setMasivos] = useState<Masivo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<Destinatario[] | null>(null);

  useEffect(() => {
    apiFetch<{ masivos: Masivo[] }>(base)
      .then((d) => setMasivos(d.masivos))
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudieron cargar los masivos."));
  }, [base]);

  useEffect(() => {
    setDetalle(null);
    if (!abierto) return;
    let vigente = true;
    apiFetch<{ destinatarios: Destinatario[] }>(`${base}/${abierto}/destinatarios`)
      .then((d) => vigente && setDetalle(d.destinatarios))
      .catch(() => vigente && setDetalle([]));
    return () => {
      vigente = false;
    };
  }, [base, abierto]);

  if (error) return <Alerta tipo="error">{error}</Alerta>;
  if (!masivos) return <Cargador />;
  if (masivos.length === 0)
    return (
      <div className="marcador">
        <strong>Todavía no hay masivos</strong>
        <span>Se mandan desde Leads: elige las filas y usa «Enviar WhatsApp».</span>
      </div>
    );

  return (
    <div className="tabla-envoltura">
      <table className="tabla masivos-tabla">
        <thead>
          <tr>
            <th>Fecha</th>
            <th>Plantilla</th>
            <th>Lo mandó</th>
            <th>Estado</th>
            <th className="num">Enviados</th>
            <th className="num">Entregados</th>
            <th className="num">Leídos</th>
            <th className="num">Fallidos</th>
            <th className="num">Omitidos</th>
            <th className="masivos-col-abrir">
              <span className="masivos-oculto">Detalle</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {masivos.map((m) => (
            <Fragment key={m.id}>
              <tr className="masivos-fila" onClick={() => setAbierto(abierto === m.id ? null : m.id)} aria-expanded={abierto === m.id}>
                <td>{cuandoMasivo(m.creado_en)}</td>
                <td>{m.plantilla_nombre}</td>
                <td>{m.automatico ? `Automático · ${m.campana_etiqueta ?? "primer mensaje"}` : (m.creado_por ?? "—")}</td>
                <td>
                  <span className={`masivos-pastilla masivos-pastilla-${TONO_MASIVO[m.estado]}`}>{ESTADO_MASIVO[m.estado]}</span>
                  {m.estado === "enviando" && m.pendientes > 0 && <span className="masivos-cola">{m.pendientes.toLocaleString("es-MX")} en cola</span>}
                </td>
                <td className="num">{m.enviados.toLocaleString("es-MX")}</td>
                <td className="num">
                  {m.entregados.toLocaleString("es-MX")} <small className="masivos-pct">{pct(m.entregados, m.enviados)}</small>
                </td>
                <td className="num">
                  {m.leidos.toLocaleString("es-MX")} <small className="masivos-pct">{pct(m.leidos, m.enviados)}</small>
                </td>
                <td className={`num${m.fallidos > 0 ? " masivos-fallidos" : ""}`}>{m.fallidos.toLocaleString("es-MX")}</td>
                <td className="num">{m.omitidos.toLocaleString("es-MX")}</td>
                <td className="masivos-col-abrir">
                  <IconoChevron className="masivos-chevron" />
                </td>
              </tr>
              {abierto === m.id && (
                <tr className="masivos-detalle">
                  <td colSpan={10}>
                    {m.nota && <Alerta tipo="error">No se pudo enviar: {m.nota}</Alerta>}
                    {(m.omitidos_resumen ?? []).length > 0 && (
                      <p className="masivos-resumen">
                        Omitidos: {(m.omitidos_resumen ?? []).map((o) => `${o.n.toLocaleString("es-MX")} (${o.texto})`).join(" · ")}. Se revisan otra
                        vez el siguiente día permitido.
                      </p>
                    )}
                    {!detalle ? (
                      <Cargador />
                    ) : (
                      <ul className="masivos-destinatarios">
                        {detalle.map((d) => (
                          <li key={d.oportunidad_id}>
                            <span className={`masivos-estado masivos-estado-${d.estado}`}>{ESTADO_ENVIO[d.estado] ?? d.estado}</span>
                            <span>{d.cliente ?? "Sin nombre"}</span>
                            <span className="masivos-dato">{[d.telefono, d.vin].filter(Boolean).join(" · ")}</span>
                            {(d.motivo_texto || d.error) && <span className="masivos-dato">{d.estado === "omitido" ? d.motivo_texto : d.error}</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}
