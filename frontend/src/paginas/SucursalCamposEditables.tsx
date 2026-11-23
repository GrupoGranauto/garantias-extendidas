import { useEffect, useState, type CSSProperties, type FormEvent } from "react";
import { Link } from "react-router-dom";
import Alerta from "../componentes/Alerta";
import EstadoGuardado from "../componentes/EstadoGuardado";
import Cargador from "../componentes/Cargador";
import { IconoBaseDatos, IconoCalendario, IconoMas, IconoTareas, IconoXMarca } from "../componentes/Iconos";
import { apiFetch } from "../lib/api";
import { useSucursal } from "./SucursalEditLayout";

type EditorTipo = "texto" | "lista";
type Opcion = { valor: string; color: string };

type CampoServidor = {
  nombre_tecnico: string;
  nombre_visible: string;
  tipo: string;
  editor_tipo: EditorTipo;
  opciones: Opcion[] | null;
};

type Campo = {
  nombre_tecnico: string;
  nombre_visible: string;
  tipo: string;
  editor_tipo: EditorTipo;
  opciones: Opcion[];
};

const COLOR_POR_DEFECTO = "#493f91";

const TIPO_LEGIBLE: Record<string, string> = {
  texto: "Texto",
  entero: "Número entero",
  decimal: "Decimal",
  booleano: "Sí / No",
  fecha: "Fecha",
  fecha_hora: "Fecha y hora",
  uuid: "Identificador",
};

export default function SucursalCamposEditables() {
  const { sucursal } = useSucursal();

  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [guardado, setGuardado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [configurado, setConfigurado] = useState(true);
  const [campos, setCampos] = useState<Campo[]>([]);

  useEffect(() => {
    apiFetch<{ configurado: boolean; campos: CampoServidor[] }>(
      `/api/admin/sucursales/${sucursal.id}/entidad/campos-editables`,
    )
      .then((r) => {
        setConfigurado(r.configurado);
        setCampos(
          (r.campos ?? []).map((c) => ({
            nombre_tecnico: c.nombre_tecnico,
            nombre_visible: c.nombre_visible,
            tipo: c.tipo,
            editor_tipo: c.editor_tipo ?? "texto",
            opciones: c.opciones ?? [],
          })),
        );
      })
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudo cargar la configuración."))
      .finally(() => setCargando(false));
  }, [sucursal.id]);

  function actualizar(nombre: string, cambios: Partial<Campo>) {
    setCampos((prev) => prev.map((c) => (c.nombre_tecnico === nombre ? { ...c, ...cambios } : c)));
    setGuardado(false);
  }

  function agregarOpcion(nombre: string) {
    setCampos((prev) =>
      prev.map((c) =>
        c.nombre_tecnico === nombre
          ? { ...c, opciones: [...c.opciones, { valor: "", color: COLOR_POR_DEFECTO }] }
          : c,
      ),
    );
  }

  function cambiarOpcion(nombre: string, indice: number, cambios: Partial<Opcion>) {
    setCampos((prev) =>
      prev.map((c) =>
        c.nombre_tecnico === nombre
          ? { ...c, opciones: c.opciones.map((o, i) => (i === indice ? { ...o, ...cambios } : o)) }
          : c,
      ),
    );
  }

  function quitarOpcion(nombre: string, indice: number) {
    setCampos((prev) =>
      prev.map((c) =>
        c.nombre_tecnico === nombre ? { ...c, opciones: c.opciones.filter((_, i) => i !== indice) } : c,
      ),
    );
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    // Solo los campos de texto se configuran; las fechas usan calendario fijo.
    const texto = campos.filter((c) => c.tipo === "texto");
    for (const c of texto) {
      if (c.editor_tipo === "lista") {
        if (c.opciones.length === 0) {
          setError(`"${c.nombre_visible}" es lista pero no tiene opciones.`);
          return;
        }
        if (c.opciones.some((o) => !o.valor.trim())) {
          setError(`"${c.nombre_visible}" tiene una opción sin texto.`);
          return;
        }
      }
    }

    setEnviando(true);
    try {
      await apiFetch(`/api/admin/sucursales/${sucursal.id}/entidad/campos-editables`, {
        method: "PUT",
        body: JSON.stringify({
          campos: texto.map((c) => ({
            nombre_tecnico: c.nombre_tecnico,
            editor_tipo: c.editor_tipo,
            opciones: c.editor_tipo === "lista" ? c.opciones.map((o) => ({ valor: o.valor.trim(), color: o.color })) : [],
          })),
        }),
      });
      setGuardado(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setEnviando(false);
    }
  }

  if (cargando) return <Cargador />;

  return (
    <form onSubmit={onSubmit}>
      <p className="pestana-descripcion">
        Define cómo se capturan en la tabla los campos que llena el personal (no los que vienen de la fuente).
        Las fechas siempre usan calendario; los de texto pueden ser texto libre o una lista de opciones con color.
      </p>

      {error && (
        <div className="aviso-formulario">
          <Alerta tipo="error">{error}</Alerta>
        </div>
      )}
      {guardado && (
        <div className="aviso-formulario">
          <Alerta tipo="ok">Configuración guardada.</Alerta>
        </div>
      )}

      {!configurado && (
        <div className="marcador">
          <span className="suc-marcador-icono">
            <IconoBaseDatos />
          </span>
          <strong>Primero define la base de datos</strong>
          <span>Crea su estructura en la pestaña «Base de datos» para poder configurar cómo se captura cada campo.</span>
          <Link to={`/sucursales/${sucursal.id}/base-datos`} className="boton-tenue">
            Ir a Base de datos
          </Link>
        </div>
      )}

      {configurado && campos.length === 0 && (
        <div className="marcador">
          <span className="suc-marcador-icono">
            <IconoTareas />
          </span>
          <strong>No hay campos que capture el personal</strong>
          <span>Todos los campos de esta base de datos vienen de la fuente (origen «API»).</span>
        </div>
      )}

      {campos.length > 0 && (
        <section className="seccion">
          <div className="seccion-info">
            <h2>Campos del personal</h2>
            <p>Los de texto pueden ser libres o una lista con colores; los demás tipos no se configuran.</p>
          </div>
          <div className="seccion-campos suc-lista">
            {campos.map((campo) => (
              <div className="suc-lista-fila" key={campo.nombre_tecnico}>
                <div className="suc-lista-dato">
                  <strong>{campo.nombre_visible}</strong>
                  <code>{campo.nombre_tecnico}</code>
                </div>
                <span className="pastilla pastilla-neutral">{TIPO_LEGIBLE[campo.tipo] ?? campo.tipo}</span>

                {campo.tipo === "fecha" ? (
                  <span className="suc-lista-fijo" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <IconoCalendario className="icono-inline" /> Se edita con calendario
                  </span>
                ) : campo.tipo !== "texto" ? (
                  <span className="suc-lista-fijo">Se edita directo, sin configuración</span>
                ) : (
                  <select
                    id={`tipo-${campo.nombre_tecnico}`}
                    value={campo.editor_tipo}
                    onChange={(e) => actualizar(campo.nombre_tecnico, { editor_tipo: e.target.value as EditorTipo })}
                    aria-label={`Cómo se captura ${campo.nombre_visible}`}
                  >
                    <option value="texto">Texto libre</option>
                    <option value="lista">Lista desplegable</option>
                  </select>
                )}

                {campo.tipo === "texto" && campo.editor_tipo === "lista" && (
                  <div className="suc-opciones">
                    <span className="suc-opciones-titulo">Opciones de la lista</span>
                    {campo.opciones.length === 0 && (
                      <p className="campo-ayuda">Agrega al menos una opción para poder guardar.</p>
                    )}
                    {campo.opciones.map((op, i) => (
                      <div className="suc-opcion-fila" key={i}>
                        <input
                          type="color"
                          value={op.color}
                          onChange={(e) => cambiarOpcion(campo.nombre_tecnico, i, { color: e.target.value })}
                          title="Color de la etiqueta"
                          aria-label={`Color de la opción ${i + 1}`}
                        />
                        <input
                          type="text"
                          value={op.valor}
                          onChange={(e) => cambiarOpcion(campo.nombre_tecnico, i, { valor: e.target.value })}
                          placeholder="Nombre de la opción"
                          aria-label={`Nombre de la opción ${i + 1}`}
                        />
                        <span className="etiqueta-chip" style={{ "--chip": op.color } as CSSProperties}>
                          {op.valor || "Ejemplo"}
                        </span>
                        <button
                          type="button"
                          className="boton-tenue boton-peligro boton-icono-sm"
                          onClick={() => quitarOpcion(campo.nombre_tecnico, i)}
                          aria-label={`Quitar opción ${i + 1}`}
                        >
                          <IconoXMarca />
                        </button>
                      </div>
                    ))}
                    <div className="suc-agregar">
                      <button type="button" className="boton-tenue" onClick={() => agregarOpcion(campo.nombre_tecnico)}>
                        <IconoMas />
                        Agregar opción
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {configurado && campos.some((c) => c.tipo === "texto") && (
        <footer className="barra-acciones">
          <EstadoGuardado error={error} guardado={guardado} />
          <div className="pagina-acciones">
            <button type="submit" className="boton-guardar" disabled={enviando}>
              {enviando ? "Guardando…" : "Guardar cambios"}
            </button>
          </div>
        </footer>
      )}
    </form>
  );
}
