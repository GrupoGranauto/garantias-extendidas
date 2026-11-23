import { useState } from "react";
import Alerta from "../componentes/Alerta";
import { apiFetch } from "../lib/api";

type Opcion = { valor: string; etiqueta: string; color?: string };
export type CatalogoReglas = { campanas: Opcion[]; estados: Opcion[]; resultados: Opcion[]; etapas_vehiculo: Opcion[] };
export type Reglas = { campanas: string[]; estados: string[]; resultados: string[]; etapas_vehiculo: string[] };

export const SIN_REGLAS: Reglas = { campanas: [], estados: [], resultados: [], etapas_vehiculo: [] };

const GRUPOS: { clave: keyof Reglas; titulo: string; vacio: string }[] = [
  { clave: "campanas", titulo: "Campañas", vacio: "Sin campaña marcada, la plantilla es general: sirve para cualquiera." },
  { clave: "estados", titulo: "Estado del lead", vacio: "Sin marcar, cualquier estado." },
  { clave: "resultados", titulo: "Resultado BDC", vacio: "Sin marcar, cualquier resultado." },
  { clave: "etapas_vehiculo", titulo: "Etapa del vehículo", vacio: "Sin marcar, cualquier etapa." },
];

/**
 * «12 meses · Por contactar» o «General · cualquier estado», más el resultado y la etapa del vehículo si los tiene.
 * Con sinCampana se omite la campaña (el listado ya la pone como encabezado del grupo).
 */
export function resumenReglas(r: Reglas | undefined, c: CatalogoReglas, modo: { sinCampana?: boolean } = {}): string {
  const reglas = r ?? SIN_REGLAS;
  const nombres = (valores: string[], opciones: Opcion[]) => valores.map((v) => opciones.find((o) => o.valor === v)?.etiqueta ?? v).join(", ");
  const texto = [
    modo.sinCampana ? null : reglas.campanas.length > 0 ? nombres(reglas.campanas, c.campanas) : "General",
    reglas.estados.length > 0 ? nombres(reglas.estados, c.estados) : "cualquier estado",
    reglas.resultados.length > 0 ? `Resultado: ${nombres(reglas.resultados, c.resultados)}` : null,
    reglas.etapas_vehiculo.length > 0 ? `Vehículo: ${nombres(reglas.etapas_vehiculo, c.etapas_vehiculo)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return modo.sinCampana ? texto.charAt(0).toUpperCase() + texto.slice(1) : texto;
}

type Props = {
  sucursalId: string;
  plantilla: { id: string; nombre: string };
  catalogo: CatalogoReglas;
  inicial: Reglas | undefined;
  onCerrar: () => void;
  onGuardado: (r: Reglas) => void;
};

/**
 * A quién se le puede mandar una plantilla en un masivo: sus campañas, estados del lead, Resultado BDC y etapa del
 * vehículo. Al enviar, a quien no le corresponde se le omite.
 */
export default function ReglasPlantilla({ sucursalId, plantilla, catalogo, inicial, onCerrar, onGuardado }: Props) {
  const [reglas, setReglas] = useState<Reglas>(inicial ?? SIN_REGLAS);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const alternar = (clave: keyof Reglas, valor: string) =>
    setReglas((r) => ({ ...r, [clave]: r[clave].includes(valor) ? r[clave].filter((v) => v !== valor) : [...r[clave], valor] }));

  async function guardar() {
    setGuardando(true);
    setError(null);
    try {
      await apiFetch(`/api/admin/sucursales/${sucursalId}/crm/masivos/plantillas/${plantilla.id}/reglas`, { method: "PUT", body: JSON.stringify(reglas) });
      onGuardado(reglas);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar.");
      setGuardando(false);
    }
  }

  return (
    <div className="modal-fondo" onClick={guardando ? undefined : onCerrar}>
      <div
        className="modal-tarjeta reglas-modal pt-reglas"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reglas-titulo reglas-plantilla"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="pt-reglas-cabecera">
          <h2 id="reglas-titulo">A quién se manda</h2>
          <span id="reglas-plantilla" className="pt-reglas-plantilla">{plantilla.nombre}</span>
          <p>En un envío masivo, esta plantilla solo les llega a los leads que cumplan todo lo que marques aquí. A los demás se les omite.</p>
        </header>

        {/* Solo el cuerpo se desplaza: el título y los botones quedan siempre a la vista */}
        <div className="pt-reglas-cuerpo">
          {GRUPOS.map((g) => (
            <fieldset key={g.clave} className="reglas-grupo pt-reglas-grupo">
              <legend>
                {g.titulo}
                {reglas[g.clave].length > 0 && <span className="pt-reglas-conteo">{reglas[g.clave].length} marcadas</span>}
              </legend>
              {catalogo[g.clave].length === 0 ? (
                <small>No hay opciones en este grupo.</small>
              ) : (
                <div className="reglas-opciones">
                  {catalogo[g.clave].map((o) => (
                    <label key={o.valor} className={`reglas-opcion${reglas[g.clave].includes(o.valor) ? " reglas-opcion-activa" : ""}`}>
                      <input type="checkbox" checked={reglas[g.clave].includes(o.valor)} onChange={() => alternar(g.clave, o.valor)} disabled={guardando} />
                      {o.etiqueta}
                    </label>
                  ))}
                </div>
              )}
              {reglas[g.clave].length === 0 && <small>{g.vacio}</small>}
            </fieldset>
          ))}

          {error && <Alerta tipo="error">{error}</Alerta>}
        </div>

        <footer className="pt-reglas-pie">
          {/* Lo que quedaría guardado, en una línea, para revisarlo antes de guardar */}
          <p className="pt-reglas-resumen">
            <strong>Se manda a:</strong> {resumenReglas(reglas, catalogo)}
          </p>
          <div className="modal-acciones pt-reglas-acciones">
            <button type="button" className="boton-secundario-claro" onClick={onCerrar} disabled={guardando}>
              Cancelar
            </button>
            <button type="button" className="boton-guardar" onClick={guardar} disabled={guardando}>
              {guardando ? "Guardando…" : "Guardar"}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
