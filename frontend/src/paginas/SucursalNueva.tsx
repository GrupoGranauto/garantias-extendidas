import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import Interruptor from "../componentes/Interruptor";
import CampoArchivo from "../componentes/CampoArchivo";
import Alerta from "../componentes/Alerta";
import EstadoGuardado from "../componentes/EstadoGuardado";
import { IconoCheck } from "../componentes/Iconos";
import { useImagen, type Imagen } from "../lib/useImagen";
import { subirImagen } from "../lib/subirImagen";
import { apiFetch } from "../lib/api";

type SucursalCreada = { id: string; nombre: string; subdominio: string; url: string };

const FORMA_SUBDOMINIO = /^[a-z0-9]([a-z0-9-]{1,30}[a-z0-9])$/;

/** Sube el archivo solo si hay uno nuevo. Al crear no hay nada que "quitar" todavía. */
async function valorImagen(imagen: Imagen, subdominio: string, campo: string): Promise<string | null> {
  if (imagen.archivo) return subirImagen(subdominio, campo, imagen.archivo);
  return null;
}

export default function SucursalNueva() {
  const [activa, setActiva] = useState(true);
  const [loginGoogle, setLoginGoogle] = useState(true);
  const [color, setColor] = useState("#493f91");
  const [nombre, setNombre] = useState("");
  const [subdominio, setSubdominio] = useState("");
  const [mensajeCerrado, setMensajeCerrado] = useState("");

  const logo = useImagen(null);
  const logoPanel = useImagen(null);
  const imagenAcceso = useImagen(null);

  const [enviando, setEnviando] = useState(false);
  const [paso, setPaso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creada, setCreada] = useState<SucursalCreada | null>(null);

  function limpiar() {
    setNombre("");
    setSubdominio("");
    setMensajeCerrado("");
    setColor("#493f91");
    setActiva(true);
    setLoginGoogle(true);
    logo.cambiar(null);
    logoPanel.cambiar(null);
    imagenAcceso.cambiar(null);
    setCreada(null);
    setError(null);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (nombre.trim().length < 2) {
      setError("Escribe el nombre de la sucursal.");
      return;
    }
    if (!FORMA_SUBDOMINIO.test(subdominio)) {
      setError("El subdominio necesita entre 3 y 32 caracteres, y no puede empezar ni terminar con guion.");
      return;
    }

    setEnviando(true);

    try {
      setPaso("Subiendo imágenes…");

      const [logo_url, logo_panel_url, imagen_acceso_url] = await Promise.all([
        valorImagen(logo, subdominio, "logo"),
        valorImagen(logoPanel, subdominio, "logo-panel"),
        valorImagen(imagenAcceso, subdominio, "imagen-acceso"),
      ]);

      setPaso("Creando el portal…");

      const respuesta = await apiFetch<SucursalCreada>("/api/admin/sucursales", {
        method: "POST",
        body: JSON.stringify({
          nombre: nombre.trim(),
          subdominio,
          color,
          activa,
          login_google: loginGoogle,
          mensaje_cerrado: mensajeCerrado.trim() || null,
          logo_url,
          logo_panel_url,
          imagen_acceso_url,
        }),
      });

      setCreada(respuesta);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar la sucursal.");
    } finally {
      setEnviando(false);
      setPaso(null);
    }
  }

  // ---------- Confirmación tras crear ----------
  if (creada) {
    const PASOS = [
      {
        titulo: "Definir su base de datos",
        detalle: "Qué información guarda y qué columnas ve el personal.",
        ruta: `/sucursales/${creada.id}/base-datos`,
      },
      {
        titulo: "Conectar WhatsApp",
        detalle: "Para recibir y enviar mensajes desde el portal.",
        ruta: `/sucursales/${creada.id}/whatsapp`,
      },
      {
        titulo: "Dar de alta a sus usuarios",
        detalle: "Cada cuenta pertenece a una sola sucursal y entra por su propia dirección.",
        ruta: "/usuarios/nuevo",
      },
    ];

    return (
      <div className="pagina-formulario suc">
        <nav className="migas" aria-label="Ruta">
          <Link to="/sucursales">Sucursales</Link>
          <span aria-hidden="true">/</span>
          <span>Nueva</span>
        </nav>

        <section className="suc-exito">
          <span className="suc-exito-icono">
            <IconoCheck />
          </span>
          <h1>Sucursal creada</h1>
          <p>
            {creada.nombre} ya tiene su portal. La dirección puede tardar unos minutos en abrir; revísala con
            «Verificar» en el listado.
          </p>
          <a href={creada.url} target="_blank" rel="noreferrer" className="suc-url">
            {creada.url}
          </a>

          <ol className="suc-pasos">
            {PASOS.map((p, i) => (
              <li key={p.ruta}>
                <span className="suc-paso-numero">{i + 1}</span>
                <span className="suc-paso-texto">
                  <strong>{p.titulo}</strong>
                  <span>{p.detalle}</span>
                </span>
                <Link to={p.ruta} className="boton-tenue">
                  Ir
                </Link>
              </li>
            ))}
          </ol>

          <div className="suc-exito-acciones">
            <Link to={`/sucursales/${creada.id}/editar`} className="boton-guardar">
              Configurar sucursal
            </Link>
            <button type="button" className="boton-secundario-claro" onClick={limpiar}>
              Crear otra sucursal
            </button>
            <Link to="/sucursales" className="boton-secundario-claro">
              Ver listado
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="pagina-formulario suc">
      <nav className="migas" aria-label="Ruta">
        <Link to="/sucursales">Sucursales</Link>
        <span aria-hidden="true">/</span>
        <span>Nueva</span>
      </nav>

      <header className="suc-cabecera">
        <div>
          <h1>Nueva sucursal</h1>
          <p>Define cómo se identifica y qué ve su personal al entrar al portal.</p>
        </div>
      </header>

      {error && (
        <div className="aviso-formulario" style={{ paddingTop: 0 }}>
          <Alerta tipo="error">{error}</Alerta>
        </div>
      )}

      {/* ---------- Datos generales ---------- */}
      <section className="seccion">
        <div className="seccion-info">
          <h2>Datos generales</h2>
          <p>Nombre visible y dirección con la que su gente entra al sistema.</p>
        </div>

        <div className="seccion-campos">
          <div className="campo-formulario campo-ancho-medio">
            <label htmlFor="nombre">
              Nombre <span className="obligatorio">*</span>
            </label>
            <input
              id="nombre"
              type="text"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Nissan Hermosillo"
              aria-required="true"
            />
          </div>

          <div className="campo-formulario campo-ancho-medio">
            <div className="campo-cabecera-fila">
              <label htmlFor="subdominio">
                Subdominio <span className="obligatorio">*</span>
              </label>
              <span className="campo-pista">Dirección del portal</span>
            </div>
            <div className="campo-con-sufijo">
              <input
                id="subdominio"
                type="text"
                value={subdominio}
                onChange={(e) =>
                  setSubdominio(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))
                }
                placeholder="hermosillo"
                aria-required="true"
                aria-describedby="subdominio-ayuda"
              />
              <span className="campo-sufijo">.ge.autoinsights.mx</span>
            </div>
            <p className="campo-ayuda" id="subdominio-ayuda">
              Solo minúsculas, números y guiones (3 a 32).{" "}
              <strong>No se puede cambiar después de crear la sucursal.</strong>
            </p>
            <code className="suc-url">
              https://<b>{subdominio || "sucursal"}</b>.ge.autoinsights.mx
            </code>
          </div>
        </div>
      </section>

      {/* ---------- Identidad ---------- */}
      <section className="seccion">
        <div className="seccion-info">
          <h2>Identidad visual</h2>
          <p>Imágenes y color con los que se personaliza el portal de la sucursal. Puedes subirlas después.</p>
        </div>

        <div className="seccion-campos">
          <div className="trio-campos">
            <CampoArchivo etiqueta="Logo" recomendado="PNG transparente" imagen={logo} />
            <CampoArchivo etiqueta="Logo para el menú" recomendado="Versión clara" imagen={logoPanel} />
            <CampoArchivo etiqueta="Fondo de inicio de sesión" recomendado="1920×1080" imagen={imagenAcceso} />
          </div>
          <p className="campo-ayuda">
            El logo sale en la pantalla de inicio de sesión. El del menú va sobre la barra lateral oscura;
            si no subes uno, se usa el logo normal.
          </p>

          <div className="campo-formulario">
            <label htmlFor="color">Color del panel</label>
            <div className="campo-color">
              <input
                id="color"
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
              />
              <input
                type="text"
                className="campo-color-texto"
                value={color.toUpperCase()}
                onChange={(e) => setColor(e.target.value)}
                spellCheck={false}
                aria-label="Código del color"
              />
              <div className="color-muestra">
                <span className="suc-color-boton" style={{ background: color }}>
                  Botón
                </span>
                <span className="suc-color-texto" style={{ color }}>
                  Enlaces y acentos
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ---------- Acceso ---------- */}
      <section className="seccion">
        <div className="seccion-info">
          <h2>Acceso</h2>
          <p>Controla si la sucursal puede entrar y con qué métodos.</p>
        </div>

        <div className="seccion-campos">
          <div className="pareja-campos">
            <div className="opcion">
              <Interruptor etiqueta="Sucursal activa" activo={activa} onChange={setActiva} />
              <p className="campo-ayuda">Apagado, nadie de esta sucursal puede iniciar sesión.</p>
            </div>

            <div className="opcion">
              <Interruptor
                etiqueta="Entrar con Google"
                activo={loginGoogle}
                onChange={setLoginGoogle}
              />
              <p className="campo-ayuda">Además del acceso con correo y contraseña.</p>
            </div>
          </div>

          <div className="campo-formulario">
            <div className="campo-cabecera-fila">
              <label htmlFor="mensaje">Mensaje cuando el acceso está cerrado</label>
              <span className="campo-pista">Se muestra si la sucursal está inactiva</span>
            </div>
            <textarea
              id="mensaje"
              rows={2}
              value={mensajeCerrado}
              onChange={(e) => setMensajeCerrado(e.target.value)}
              placeholder="Ej. Acceso suspendido por mantenimiento. Comunícate con Sistemas."
            />
          </div>
        </div>
      </section>

      <footer className="barra-acciones">
        <EstadoGuardado
          error={error}
          paso={paso}
          reposo={
            <>
              Los campos marcados con <span className="obligatorio">*</span> son obligatorios.
            </>
          }
        />
        <div className="pagina-acciones">
          <Link to="/sucursales" className="boton-secundario-claro">
            Cancelar
          </Link>
          <button type="submit" className="boton-guardar" disabled={enviando}>
            {enviando ? "Guardando…" : "Crear sucursal"}
          </button>
        </div>
      </footer>
    </form>
  );
}
