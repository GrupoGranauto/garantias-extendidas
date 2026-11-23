import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import Alerta from "../componentes/Alerta";
import Cargador from "../componentes/Cargador";
import ModalConfirmar from "../componentes/ModalConfirmar";
import BotonCopiar from "../componentes/BotonCopiar";
import EstadoGuardado from "../componentes/EstadoGuardado";
import { IconoBaseDatos, IconoCheck, IconoMas, IconoOjo, IconoXMarca } from "../componentes/Iconos";
import { apiFetch } from "../lib/api";
import { useSucursal } from "./SucursalEditLayout";

type Tipo = "texto" | "entero" | "decimal" | "booleano" | "fecha" | "fecha_hora" | "uuid";
type Origen = "api" | "back";

type CampoServidor = {
  nombre_tecnico: string;
  nombre_visible: string;
  tipo: Tipo;
  longitud: number | null;
  requerido: boolean;
  origen: Origen;
  visible: boolean;
};

type Entidad = {
  configurado: boolean;
  nombre_tecnico?: string;
  nombre_visible?: string;
  columna_ejecutivo?: string | null;
  creado_en?: string;
  campos?: CampoServidor[];
  api_key: string;
};

type FilaCampo = CampoServidor & { clave: string; existente: boolean };

const TIPOS: { valor: Tipo; etiqueta: string }[] = [
  { valor: "texto", etiqueta: "Texto" },
  { valor: "entero", etiqueta: "Número entero" },
  { valor: "decimal", etiqueta: "Decimal" },
  { valor: "booleano", etiqueta: "Sí / No" },
  { valor: "fecha", etiqueta: "Fecha" },
  { valor: "fecha_hora", etiqueta: "Fecha y hora" },
  { valor: "uuid", etiqueta: "Identificador" },
];

const ORIGENES: { valor: Origen; etiqueta: string }[] = [
  { valor: "api", etiqueta: "Sistema (API)" },
  { valor: "back", etiqueta: "Personal" },
];

const EJEMPLO_POR_TIPO: Record<Tipo, unknown> = {
  texto: "texto",
  entero: 0,
  decimal: 0.0,
  booleano: true,
  fecha: "2026-08-01",
  fecha_hora: "2026-08-01T10:30:00Z",
  uuid: "00000000-0000-0000-0000-000000000000",
};

function aNombreTecnico(texto: string): string {
  const normalizado = texto
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

  let slug = "";
  for (const caracter of normalizado) {
    if (/[a-z0-9]/.test(caracter)) slug += caracter;
    else if (/[ \-_./]/.test(caracter)) slug += "_";
  }
  return slug.replace(/_+/g, "_").replace(/^_+|_+$/g, "");
}

/** Colorea un JSON como lo haría una consola: claves, cadenas y literales en tonos distintos. */
function resaltarJson(json: string) {
  const patron = /("(\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\btrue\b|\bfalse\b|\bnull\b|-?\d+(\.\d+)?([eE][+-]?\d+)?)/g;
  const partes: ReactNode[] = [];
  let ultimo = 0;
  let indice = 0;
  let m: RegExpExecArray | null;

  while ((m = patron.exec(json))) {
    if (m.index > ultimo) partes.push(json.slice(ultimo, m.index));

    const texto = m[0];
    let clase = "tok-numero";
    if (texto.startsWith('"')) clase = /:\s*$/.test(texto) ? "tok-clave" : "tok-cadena";
    else if (texto === "true" || texto === "false") clase = "tok-booleano";
    else if (texto === "null") clase = "tok-nulo";

    partes.push(
      <span key={indice++} className={clase}>
        {texto}
      </span>,
    );
    ultimo = patron.lastIndex;
  }
  if (ultimo < json.length) partes.push(json.slice(ultimo));
  return partes;
}

function nuevaFila(): FilaCampo {
  return {
    clave: crypto.randomUUID(),
    existente: false,
    nombre_tecnico: "",
    nombre_visible: "",
    tipo: "texto",
    longitud: null,
    requerido: false,
    origen: "api",
    visible: true,
  };
}

export default function SucursalBaseDatos() {
  const { sucursal } = useSucursal();

  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [entidad, setEntidad] = useState<Entidad | null>(null);
  const [editando, setEditando] = useState(false);
  const [guardado, setGuardado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [confirmacion, setConfirmacion] = useState<"eliminar" | "regenerar" | null>(null);
  const [enviandoConfirmacion, setEnviandoConfirmacion] = useState(false);
  const [verKey, setVerKey] = useState(false);

  const [nombreVisible, setNombreVisible] = useState("");
  const [nombreTecnico, setNombreTecnico] = useState("");
  const [columnaEjecutivo, setColumnaEjecutivo] = useState<string>("");
  const [campos, setCampos] = useState<FilaCampo[]>([]);

  function cargar() {
    apiFetch<Entidad>(`/api/admin/sucursales/${sucursal.id}/entidad`)
      .then((data) => {
        setEntidad(data);
        if (!data.configurado) iniciarFormularioVacio();
      })
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudo cargar la entidad."))
      .finally(() => setCargando(false));
  }

  useEffect(cargar, [sucursal.id]);

  function iniciarFormularioVacio() {
    setNombreVisible("");
    setNombreTecnico("");
    setColumnaEjecutivo("");
    setCampos([nuevaFila()]);
    setEditando(false);
  }

  function iniciarEdicion() {
    if (!entidad?.configurado) return;
    setNombreVisible(entidad.nombre_visible ?? "");
    setNombreTecnico(entidad.nombre_tecnico ?? "");
    setColumnaEjecutivo(entidad.columna_ejecutivo ?? "");
    setCampos(
      (entidad.campos ?? []).map((campo) => ({ ...campo, clave: crypto.randomUUID(), existente: true })),
    );
    setEditando(true);
    setGuardado(false);
  }

  function cambiarNombreVisible(valor: string) {
    setNombreVisible(valor);
    // El nombre técnico sigue al visible mientras no exista ya la entidad
    if (!entidad?.configurado) setNombreTecnico(aNombreTecnico(valor));
  }

  function agregarCampo() {
    setCampos((previos) => [...previos, nuevaFila()]);
  }

  function quitarCampo(clave: string) {
    setCampos((previos) => previos.filter((c) => c.clave !== clave));
  }

  function actualizarCampo(clave: string, cambios: Partial<FilaCampo>) {
    setCampos((previos) =>
      previos.map((campo) => {
        if (campo.clave !== clave) return campo;
        const actualizado = { ...campo, ...cambios };
        // El nombre técnico del campo sigue al visible mientras sea un campo nuevo
        if ("nombre_visible" in cambios && !campo.existente) {
          actualizado.nombre_tecnico = aNombreTecnico(cambios.nombre_visible ?? "");
        }
        return actualizado;
      }),
    );
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (nombreVisible.trim().length < 2) {
      setError("Escribe el nombre de la entidad.");
      return;
    }
    if (campos.length === 0) {
      setError("Agrega al menos un campo.");
      return;
    }
    for (const campo of campos) {
      if (!campo.nombre_visible.trim()) {
        setError("Todos los campos necesitan un nombre visible.");
        return;
      }
    }

    setEnviando(true);
    try {
      await apiFetch(`/api/admin/sucursales/${sucursal.id}/entidad`, {
        method: "PUT",
        body: JSON.stringify({
          nombre_visible: nombreVisible.trim(),
          nombre_tecnico: nombreTecnico.trim(),
          columna_ejecutivo: columnaEjecutivo || null,
          campos: campos.map(({ clave: _clave, existente: _existente, ...campo }) => ({
            ...campo,
            nombre_visible: campo.nombre_visible.trim(),
            nombre_tecnico: campo.nombre_tecnico.trim(),
          })),
        }),
      });

      setEditando(false);
      setGuardado(true);
      cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar la entidad.");
    } finally {
      setEnviando(false);
    }
  }

  async function eliminarEntidad() {
    setEnviandoConfirmacion(true);
    try {
      await apiFetch(`/api/admin/sucursales/${sucursal.id}/entidad`, { method: "DELETE" });
      setConfirmacion(null);
      cargar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo eliminar la entidad.");
      setConfirmacion(null);
    } finally {
      setEnviandoConfirmacion(false);
    }
  }

  async function regenerarApiKey() {
    setEnviandoConfirmacion(true);
    try {
      const { api_key } = await apiFetch<{ api_key: string }>(
        `/api/admin/sucursales/${sucursal.id}/entidad/api-key/regenerar`,
        { method: "POST" },
      );
      setEntidad((previa) => (previa ? { ...previa, api_key } : previa));
      setConfirmacion(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo regenerar la API key.");
      setConfirmacion(null);
    } finally {
      setEnviandoConfirmacion(false);
    }
  }

  if (cargando) {
    return <Cargador />;
  }

  if (entidad?.configurado && entidad.nombre_tecnico === "crm_v_oportunidades") {
    return (
      <div className="suc-info">
        <span className="suc-marcador-icono">
          <IconoBaseDatos />
        </span>
        <div>
          <strong>Esta sucursal usa el modelo del CRM</strong>
          <p>
            Contactos, vehículos, oportunidades, etapas e historial tienen su propia estructura y se cargan
            automáticamente desde la fuente de datos del grupo. Sus columnas ya no se definen aquí.
          </p>
        </div>
      </div>
    );
  }

  const mostrarFormulario = !entidad?.configurado || editando;
  const origenApiUrl = `${window.location.origin}/api/entidades/${sucursal.id}`;
  const camposApi = (entidad?.campos ?? []).filter((c) => c.origen !== "back");
  const etiquetaTipo = (tipo: Tipo) => TIPOS.find((t) => t.valor === tipo)?.etiqueta ?? tipo;
  const cuerpoEjemplo = JSON.stringify(
    Object.fromEntries(camposApi.map((c) => [c.nombre_tecnico, EJEMPLO_POR_TIPO[c.tipo]])),
    null,
    2,
  );

  return (
    <>
      <p className="pestana-descripcion">
        Define la información principal de esta sucursal (por ejemplo, sus garantías o citas): cada campo es una
        columna de su tabla, lista para recibir datos por API.
      </p>

      {error && (
        <div className="aviso-formulario">
          <Alerta tipo="error">{error}</Alerta>
        </div>
      )}
      {guardado && !mostrarFormulario && (
        <div className="aviso-formulario">
          <Alerta tipo="ok">Cambios guardados.</Alerta>
        </div>
      )}

      {/* ---------- Resumen de la entidad ya creada ---------- */}
      {entidad?.configurado && !editando && (
        <section className="seccion">
          <div className="seccion-info">
            <h2>Estructura</h2>
            <p>Solo una por sucursal. Edítala para agregar o ajustar campos.</p>
          </div>
          <div className="seccion-campos">
            <div className="suc-entidad">
              <div>
                <strong>{entidad.nombre_visible}</strong>
                <div className="tarjeta-entidad-meta">
                  <code>{entidad.nombre_tecnico}</code>
                  <span>
                    {(entidad.campos ?? []).length} campos
                    {entidad.creado_en &&
                      ` · creada el ${new Date(entidad.creado_en).toLocaleDateString("es-MX", { dateStyle: "medium" })}`}
                  </span>
                </div>
              </div>
              <button type="button" className="boton-secundario-claro" onClick={iniciarEdicion}>
                Editar estructura
              </button>
            </div>

            {(entidad.campos ?? []).length > 0 && (
              <div className="suc-tabla-mini-envoltura">
                <table className="suc-tabla-mini">
                  <thead>
                    <tr>
                      <th>Campo</th>
                      <th>Nombre interno</th>
                      <th>Tipo</th>
                      <th>Quién lo llena</th>
                      <th>Obligatorio</th>
                      <th>Visible</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(entidad.campos ?? []).map((c) => (
                      <tr key={c.nombre_tecnico}>
                        <td>{c.nombre_visible}</td>
                        <td>
                          <code>{c.nombre_tecnico}</code>
                        </td>
                        <td>{etiquetaTipo(c.tipo)}</td>
                        <td>{c.origen === "back" ? "Personal" : "Sistema (API)"}</td>
                        <td>{c.requerido ? <SiNo si /> : <SiNo />}</td>
                        <td>{c.visible ? <SiNo si /> : <SiNo />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {entidad.columna_ejecutivo && (
              <p className="campo-ayuda">
                Los leads y chats se asignan por la columna <code>{entidad.columna_ejecutivo}</code>.
              </p>
            )}
          </div>
        </section>
      )}

      {/* ---------- Formulario: crear o editar ---------- */}
      {mostrarFormulario && (
        <form onSubmit={onSubmit}>
          <section className="seccion">
            <div className="seccion-info">
              <h2>{editando ? "Editar estructura" : "1 · Nómbrala"}</h2>
              <p>El nombre interno se genera solo; puedes ajustarlo. Al editar, el nombre de la tabla no cambia.</p>
            </div>
            <div className="seccion-campos">
              <div className="pareja-campos">
                <div className="campo-formulario">
                  <label htmlFor="entidad-nombre">
                    Nombre visible <span className="obligatorio">*</span>
                  </label>
                  <input
                    id="entidad-nombre"
                    type="text"
                    value={nombreVisible}
                    onChange={(e) => cambiarNombreVisible(e.target.value)}
                    placeholder="Citas"
                    aria-required="true"
                  />
                </div>
                <div className="campo-formulario">
                  <label htmlFor="entidad-tecnico">Nombre interno (tabla)</label>
                  <input
                    id="entidad-tecnico"
                    type="text"
                    value={nombreTecnico}
                    disabled={Boolean(entidad?.configurado)}
                    onChange={(e) => setNombreTecnico(aNombreTecnico(e.target.value))}
                    className="suc-mono"
                  />
                </div>
              </div>
            </div>
          </section>

          <section className="seccion">
            <div className="seccion-info">
              <h2>2 · Define los campos</h2>
              <p>
                Cada campo es una columna. «Sistema» lo llena la API; «Personal» se captura a mano en el portal. El id,
                las fechas y la auditoría se agregan solos.
              </p>
            </div>
            <div className="seccion-campos">
              <div className="suc-campos-lista">
                {campos.length > 0 && (
                  <div className="fila-campo-entidad fila-campo-cabecera" aria-hidden="true">
                    <span>Nombre visible</span>
                    <span>Nombre interno</span>
                    <span>Tipo</span>
                    <span>Quién lo llena</span>
                    <span>Obligatorio</span>
                    <span>Visible</span>
                    <span />
                  </div>
                )}

                {campos.map((campo, i) => (
                  <div className="fila-campo-entidad" key={campo.clave}>
                    <input
                      type="text"
                      value={campo.nombre_visible}
                      onChange={(e) => actualizarCampo(campo.clave, { nombre_visible: e.target.value })}
                      placeholder="Nombre del campo"
                      aria-label={`Nombre visible del campo ${i + 1}`}
                    />
                    <input
                      type="text"
                      value={campo.nombre_tecnico}
                      disabled={campo.existente}
                      onChange={(e) => actualizarCampo(campo.clave, { nombre_tecnico: aNombreTecnico(e.target.value) })}
                      placeholder="nombre_interno"
                      className="suc-mono"
                      aria-label={`Nombre interno del campo ${i + 1}`}
                    />
                    <select
                      value={campo.tipo}
                      onChange={(e) => actualizarCampo(campo.clave, { tipo: e.target.value as Tipo })}
                      aria-label={`Tipo del campo ${i + 1}`}
                    >
                      {TIPOS.map((t) => (
                        <option key={t.valor} value={t.valor}>
                          {t.etiqueta}
                        </option>
                      ))}
                    </select>
                    <select
                      value={campo.origen}
                      onChange={(e) => {
                        const origen = e.target.value as Origen;
                        // Un campo de origen Back se llena después, a mano: nunca puede ser obligatorio.
                        actualizarCampo(campo.clave, origen === "back" ? { origen, requerido: false } : { origen });
                      }}
                      aria-label={`Quién llena el campo ${i + 1}`}
                    >
                      {ORIGENES.map((o) => (
                        <option key={o.valor} value={o.valor}>
                          {o.etiqueta}
                        </option>
                      ))}
                    </select>
                    <label className="campo-check-inline">
                      <input
                        type="checkbox"
                        checked={campo.requerido}
                        disabled={campo.origen === "back"}
                        onChange={(e) => actualizarCampo(campo.clave, { requerido: e.target.checked })}
                      />
                      Obligatorio
                    </label>
                    <label className="campo-check-inline" title="Si se desmarca, la columna no se muestra en el portal de la sucursal">
                      <input
                        type="checkbox"
                        checked={campo.visible}
                        onChange={(e) => actualizarCampo(campo.clave, { visible: e.target.checked })}
                      />
                      Visible
                    </label>
                    <button
                      type="button"
                      className="boton-tenue boton-peligro boton-icono-sm"
                      onClick={() => quitarCampo(campo.clave)}
                      aria-label={`Quitar campo ${i + 1}`}
                    >
                      <IconoXMarca />
                    </button>
                  </div>
                ))}
              </div>

              {campos.length === 0 && (
                <div className="marcador" style={{ minHeight: "auto", padding: "16px 14px", marginTop: 0 }}>
                  <span>
                    Aún no agregas campos. Usa «Agregar campo» para empezar (por ejemplo: Cliente, Teléfono,
                    Fecha, Servicio).
                  </span>
                </div>
              )}

              <div className="suc-agregar">
                <button type="button" className="boton-tenue" onClick={agregarCampo}>
                  <IconoMas />
                  Agregar campo
                </button>
              </div>
            </div>
          </section>

          <section className="seccion">
            <div className="seccion-info">
              <h2>3 · Campo del Ejecutivo</h2>
              <p>
                Qué columna identifica al ejecutivo responsable. Se usa para asignar leads y chats a cada
                asesor. Opcional: si no eliges, todos ven todo.
              </p>
            </div>
            <div className="seccion-campos">
              <div className="campo-formulario campo-ancho-medio">
                <label htmlFor="columna-ejecutivo">Columna de Ejecutivo</label>
                <select
                  id="columna-ejecutivo"
                  value={columnaEjecutivo}
                  onChange={(e) => setColumnaEjecutivo(e.target.value)}
                >
                  <option value="">— Sin asignación por ejecutivo —</option>
                  {campos
                    .filter((c) => c.tipo === "texto" && c.nombre_tecnico.trim())
                    .map((c) => (
                      <option key={c.clave} value={c.nombre_tecnico}>
                        {c.nombre_visible || c.nombre_tecnico}
                      </option>
                    ))}
                </select>
              </div>
            </div>
          </section>

          <footer className="barra-acciones">
            <EstadoGuardado
              error={error}
              reposo={
                <>
                  Los campos marcados con <span className="obligatorio">*</span> son obligatorios.
                </>
              }
            />
            <div className="pagina-acciones">
              {editando && (
                <button type="button" className="boton-secundario-claro" onClick={() => setEditando(false)}>
                  Cancelar
                </button>
              )}
              <button type="submit" className="boton-guardar" disabled={enviando}>
                {enviando ? "Guardando…" : editando ? "Guardar cambios" : "Crear estructura"}
              </button>
            </div>
          </footer>
        </form>
      )}

      {/* ---------- Inserción vía API ---------- */}
      {entidad?.configurado && !editando && (
        <section className="seccion">
          <div className="seccion-info">
            <h2>Insertar registros vía API</h2>
            <p>Copia cada parte en su lugar de Postman. Cada botón copia exactamente lo que se pega.</p>
          </div>
          <div className="seccion-campos">
            <div className="campo-formulario">
              <label htmlFor="api-url">URL (un registro)</label>
              <div className="suc-endpoint">
                <span className="suc-metodo">POST</span>
                <input id="api-url" type="text" readOnly value={`${origenApiUrl}/registros`} />
                <BotonCopiar texto={`${origenApiUrl}/registros`} />
              </div>
            </div>

            <div className="campo-formulario">
              <label htmlFor="api-lote">URL (lote, hasta 5000)</label>
              <div className="suc-endpoint">
                <span className="suc-metodo">POST</span>
                <input id="api-lote" type="text" readOnly value={`${origenApiUrl}/registros/lote`} />
                <BotonCopiar texto={`${origenApiUrl}/registros/lote`} />
              </div>
              <p className="campo-ayuda">Mismo método y key. El cuerpo es un arreglo JSON de registros: [ {"{…}"}, {"{…}"} ].</p>
            </div>

            <div className="campo-formulario">
              <label htmlFor="api-key">API Key (header X-Api-Key)</label>
              <div className="suc-llave">
                <input id="api-key" type={verKey ? "text" : "password"} readOnly value={entidad.api_key} />
                <button
                  type="button"
                  className="boton-tenue boton-icono-sm"
                  onClick={() => setVerKey((v) => !v)}
                  aria-label={verKey ? "Ocultar API key" : "Mostrar API key"}
                  title={verKey ? "Ocultar" : "Mostrar"}
                >
                  <IconoOjo abierto={!verKey} />
                </button>
                <BotonCopiar texto={entidad.api_key} etiqueta="Copiar" />
                <button type="button" className="boton-tenue boton-peligro" onClick={() => setConfirmacion("regenerar")}>
                  Regenerar
                </button>
              </div>
              <p className="campo-ayuda">
                Es la credencial de esta sucursal. No caduca hasta que la regeneres; no la compartas.
              </p>
            </div>

            <div className="campo-formulario">
              <div className="campo-cabecera-fila">
                <label>Body (raw → JSON)</label>
                <BotonCopiar texto={cuerpoEjemplo} />
              </div>
              <pre className="bloque-codigo" aria-label="Ejemplo del cuerpo JSON">
                {resaltarJson(cuerpoEjemplo)}
              </pre>
            </div>
          </div>
        </section>
      )}

      {/* ---------- Zona de riesgo ---------- */}
      {entidad?.configurado && !editando && (
        <section className="seccion">
          <div className="seccion-info">
            <h2>Zona de riesgo</h2>
            <p>Acciones que no se pueden deshacer.</p>
          </div>
          <div className="seccion-campos suc-riesgo">
            <div className="suc-riesgo-fila">
              <div>
                <strong>Eliminar estructura</strong>
                <span>Borra la tabla «{entidad.nombre_tecnico}» y todos sus datos.</span>
              </div>
              <button type="button" className="boton-tenue boton-peligro" onClick={() => setConfirmacion("eliminar")}>
                Eliminar
              </button>
            </div>
          </div>
        </section>
      )}

      <ModalConfirmar
        abierto={confirmacion === "eliminar"}
        titulo="Eliminar entidad"
        mensaje={`¿Eliminar «${entidad?.nombre_visible}» y su tabla «${entidad?.nombre_tecnico}»? Se perderán todos sus datos y no se puede deshacer.`}
        textoConfirmar="Eliminar"
        peligro
        enviando={enviandoConfirmacion}
        onConfirmar={eliminarEntidad}
        onCancelar={() => setConfirmacion(null)}
      />

      <ModalConfirmar
        abierto={confirmacion === "regenerar"}
        titulo="Regenerar API key"
        mensaje="Se generará una nueva API key y la anterior dejará de funcionar de inmediato. Tendrás que actualizarla donde la uses."
        textoConfirmar="Regenerar"
        peligro
        enviando={enviandoConfirmacion}
        onConfirmar={regenerarApiKey}
        onCancelar={() => setConfirmacion(null)}
      />
    </>
  );
}

/** Marca de sí/no para la tabla de solo lectura. */
function SiNo({ si }: { si?: boolean }) {
  return si ? (
    <span className="suc-si" aria-label="Sí">
      <IconoCheck />
    </span>
  ) : (
    <span className="suc-no" aria-label="No">
      —
    </span>
  );
}
