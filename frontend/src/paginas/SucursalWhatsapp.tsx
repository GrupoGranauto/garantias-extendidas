import { useEffect, useState, type FormEvent } from "react";
import Interruptor from "../componentes/Interruptor";
import Alerta from "../componentes/Alerta";
import BotonCopiar from "../componentes/BotonCopiar";
import EstadoGuardado from "../componentes/EstadoGuardado";
import Cargador from "../componentes/Cargador";
import { apiFetch } from "../lib/api";
import { useSucursal } from "./SucursalEditLayout";

type ConfigWhatsapp = {
  configurado: boolean;
  app_id?: string | null;
  waba_id?: string | null;
  phone_number_id?: string | null;
  numero_telefono?: string | null;
  webhook_verify_token?: string | null;
  columna_telefono?: string | null;
  activo?: boolean;
  tiene_access_token?: boolean;
  tiene_app_secret?: boolean;
};

type CampoEntidad = { nombre_tecnico: string; nombre_visible: string };
type EntidadInfo = { configurado: boolean; campos?: CampoEntidad[] };

const DOMINIO = "ge.autoinsights.mx";

export default function SucursalWhatsapp() {
  const { sucursal } = useSucursal();

  const [cargando, setCargando] = useState(true);

  const [appId, setAppId] = useState("");
  const [wabaId, setWabaId] = useState("");
  const [phoneNumberId, setPhoneNumberId] = useState("");
  const [numeroTelefono, setNumeroTelefono] = useState("");
  const [verifyToken, setVerifyToken] = useState("");
  const [columnaTelefono, setColumnaTelefono] = useState("");
  const [campos, setCampos] = useState<CampoEntidad[]>([]);
  const [activo, setActivo] = useState(true);

  const [accessToken, setAccessToken] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const [tieneAccessToken, setTieneAccessToken] = useState(false);
  const [tieneAppSecret, setTieneAppSecret] = useState(false);

  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guardado, setGuardado] = useState(false);

  useEffect(() => {
    apiFetch<ConfigWhatsapp>(`/api/admin/sucursales/${sucursal.id}/whatsapp`)
      .then((c) => {
        if (c.configurado) {
          setAppId(c.app_id ?? "");
          setWabaId(c.waba_id ?? "");
          setPhoneNumberId(c.phone_number_id ?? "");
          setNumeroTelefono(c.numero_telefono ?? "");
          setVerifyToken(c.webhook_verify_token ?? "");
          setColumnaTelefono(c.columna_telefono ?? "");
          setActivo(c.activo ?? true);
          setTieneAccessToken(Boolean(c.tiene_access_token));
          setTieneAppSecret(Boolean(c.tiene_app_secret));
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : "No se pudo cargar la configuración."))
      .finally(() => setCargando(false));

    apiFetch<EntidadInfo>(`/api/admin/sucursales/${sucursal.id}/entidad`)
      .then((info) => setCampos(info.configurado ? (info.campos ?? []) : []))
      .catch(() => {
        // sin Base de Datos configurada: el selector queda vacío, no es un error del formulario
      });
  }, [sucursal.id]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (phoneNumberId.trim().length === 0) {
      setError("El Phone Number ID es obligatorio.");
      return;
    }

    setEnviando(true);
    setGuardado(false);

    try {
      const cuerpo: Record<string, unknown> = {
        app_id: appId.trim() || null,
        waba_id: wabaId.trim() || null,
        phone_number_id: phoneNumberId.trim(),
        numero_telefono: numeroTelefono.trim() || null,
        webhook_verify_token: verifyToken.trim() || null,
        columna_telefono: columnaTelefono || null,
        activo,
      };
      // Los secretos solo se mandan si el usuario escribió uno nuevo
      if (accessToken.trim()) cuerpo.access_token = accessToken.trim();
      if (appSecret.trim()) cuerpo.app_secret = appSecret.trim();

      await apiFetch(`/api/admin/sucursales/${sucursal.id}/whatsapp`, {
        method: "PUT",
        body: JSON.stringify(cuerpo),
      });

      if (accessToken.trim()) {
        setTieneAccessToken(true);
        setAccessToken("");
      }
      if (appSecret.trim()) {
        setTieneAppSecret(true);
        setAppSecret("");
      }
      setGuardado(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar la configuración.");
    } finally {
      setEnviando(false);
    }
  }

  if (cargando) {
    return <Cargador />;
  }

  const urlWebhook = `https://${sucursal.subdominio}.${DOMINIO}/api/webhooks/whatsapp`;
  const columnaVisible = campos.find((c) => c.nombre_tecnico === columnaTelefono)?.nombre_visible;

  return (
    <form onSubmit={onSubmit}>
      <p className="pestana-descripcion">Datos de la cuenta de Meta para recibir y enviar mensajes de esta sucursal.</p>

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

      {/* ---------- Estado ---------- */}
      <section className="seccion">
        <div className="seccion-info">
          <h2>Estado</h2>
          <p>Si la integración está encendida y qué falta por configurar.</p>
        </div>

        <div className="seccion-campos">
          <div className="opcion">
            <Interruptor etiqueta="Integración activa" activo={activo} onChange={setActivo} />
            <p className="campo-ayuda">Apagado, los mensajes entrantes se ignoran para esta sucursal.</p>
          </div>

          <div className="suc-resumen" aria-label="Resumen de la configuración">
            <span className={`pastilla pastilla-punto ${phoneNumberId.trim() ? "pastilla-bien" : "pastilla-pendiente"}`}>
              <strong>Número</strong>
              {numeroTelefono.trim() || (phoneNumberId.trim() ? "Configurado" : "Falta")}
            </span>
            <span className={`pastilla pastilla-punto ${tieneAccessToken ? "pastilla-bien" : "pastilla-pendiente"}`}>
              <strong>Access Token</strong>
              {tieneAccessToken ? "Guardado" : "Falta"}
            </span>
            <span className={`pastilla pastilla-punto ${tieneAppSecret ? "pastilla-bien" : "pastilla-pendiente"}`}>
              <strong>App Secret</strong>
              {tieneAppSecret ? "Guardado" : "Falta"}
            </span>
            <span className={`pastilla pastilla-punto ${columnaTelefono ? "pastilla-bien" : "pastilla-neutral"}`}>
              <strong>Columna de teléfono</strong>
              {columnaVisible ?? (columnaTelefono || "Sin configurar")}
            </span>
          </div>
        </div>
      </section>

      {/* ---------- Identificadores ---------- */}
      <section className="seccion">
        <div className="seccion-info">
          <h2>Cuenta de Meta</h2>
          <p>Se obtienen desde WhatsApp Manager, dentro de la app de Meta for Developers.</p>
        </div>

        <div className="seccion-campos">
          <div className="campo-formulario">
            <div className="campo-cabecera-fila">
              <label htmlFor="phone-number-id">
                Phone Number ID <span className="obligatorio">*</span>
              </label>
              <span className="campo-pista">ID del número</span>
            </div>
            <input
              id="phone-number-id"
              type="text"
              value={phoneNumberId}
              onChange={(e) => setPhoneNumberId(e.target.value)}
              placeholder="ID del número dentro de la WABA"
              spellCheck={false}
              aria-required="true"
            />
          </div>

          <div className="pareja-campos">
            <div className="campo-formulario">
              <div className="campo-cabecera-fila">
                <label htmlFor="waba-id">WABA ID</label>
                <span className="campo-pista">Cuenta de WhatsApp Business</span>
              </div>
              <input
                id="waba-id"
                type="text"
                value={wabaId}
                onChange={(e) => setWabaId(e.target.value)}
                placeholder="ID de la cuenta de WhatsApp Business"
                spellCheck={false}
              />
            </div>

            <div className="campo-formulario">
              <div className="campo-cabecera-fila">
                <label htmlFor="app-id">App ID</label>
                <span className="campo-pista">App de Meta for Developers</span>
              </div>
              <input
                id="app-id"
                type="text"
                value={appId}
                onChange={(e) => setAppId(e.target.value)}
                placeholder="ID de la app de Meta for Developers"
                spellCheck={false}
                aria-describedby="app-id-ayuda"
              />
              <p className="campo-ayuda" id="app-id-ayuda">
                Hace falta para subir imágenes, videos o documentos de muestra en las plantillas.
              </p>
            </div>
          </div>

          <div className="campo-formulario campo-ancho-medio">
            <label htmlFor="numero">Número de teléfono</label>
            <input
              id="numero"
              type="text"
              value={numeroTelefono}
              onChange={(e) => setNumeroTelefono(e.target.value)}
              placeholder="+52 662 000 0000"
            />
            <p className="campo-ayuda">Solo para identificarlo en el panel; no afecta el envío.</p>
          </div>
        </div>
      </section>

      {/* ---------- Credenciales ---------- */}
      <section className="seccion">
        <div className="seccion-info">
          <h2>Credenciales</h2>
          <p>Se guardan cifradas y nunca se muestran de nuevo. Déjalas vacías para conservar la actual.</p>
        </div>

        <div className="seccion-campos">
          <div className="pareja-campos">
            <div className="campo-formulario">
              <div className="campo-cabecera-fila">
                <label htmlFor="access-token">Access Token</label>
                {tieneAccessToken && <span className="pastilla pastilla-bien">Guardado</span>}
              </div>
              <input
                id="access-token"
                type="password"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder={tieneAccessToken ? "Escribe uno nuevo solo para reemplazarlo" : "Token permanente de la app"}
                autoComplete="off"
                spellCheck={false}
              />
            </div>

            <div className="campo-formulario">
              <div className="campo-cabecera-fila">
                <label htmlFor="app-secret">App Secret</label>
                {tieneAppSecret && <span className="pastilla pastilla-bien">Guardado</span>}
              </div>
              <input
                id="app-secret"
                type="password"
                value={appSecret}
                onChange={(e) => setAppSecret(e.target.value)}
                placeholder={tieneAppSecret ? "Escribe uno nuevo solo para reemplazarlo" : "Para validar la firma del webhook"}
                autoComplete="off"
                spellCheck={false}
              />
            </div>
          </div>
        </div>
      </section>

      {/* ---------- Plantillas automáticas ---------- */}
      <section className="seccion">
        <div className="seccion-info">
          <h2>Plantillas automáticas</h2>
          <p>Para mandar plantillas con "/" desde el chat, llenando sus variables solas.</p>
        </div>

        <div className="seccion-campos">
          <div className="campo-formulario campo-ancho-medio">
            <label htmlFor="columna-telefono">Columna de teléfono</label>
            <select id="columna-telefono" value={columnaTelefono} onChange={(e) => setColumnaTelefono(e.target.value)}>
              <option value="">Sin configurar</option>
              {campos.map((c) => (
                <option key={c.nombre_tecnico} value={c.nombre_tecnico}>
                  {c.nombre_visible}
                </option>
              ))}
            </select>
            <p className="campo-ayuda">
              Cuál campo de la Base de Datos de esta sucursal guarda el teléfono del contacto — para cruzarlo con el
              número de WhatsApp y llenar las variables de las plantillas automáticamente.
              {campos.length === 0 && " Esta sucursal todavía no tiene Base de Datos configurada."}
            </p>
          </div>
        </div>
      </section>

      {/* ---------- Webhook ---------- */}
      <section className="seccion">
        <div className="seccion-info">
          <h2>Webhook</h2>
          <p>Regístralo en Meta &gt; WhatsApp &gt; Configuración, junto con el verify token.</p>
        </div>

        <div className="seccion-campos">
          <div className="campo-formulario">
            <div className="campo-cabecera-fila">
              <label htmlFor="url-webhook">URL de callback</label>
              <BotonCopiar texto={urlWebhook} />
            </div>
            <input id="url-webhook" type="text" value={urlWebhook} readOnly className="suc-mono" />
          </div>

          <div className="campo-formulario">
            <label htmlFor="verify-token">Webhook Verify Token</label>
            <input
              id="verify-token"
              type="text"
              value={verifyToken}
              onChange={(e) => setVerifyToken(e.target.value)}
              placeholder="Un texto que tú inventas y repites en Meta"
              spellCheck={false}
            />
            <p className="campo-ayuda">Debe ser exactamente el mismo valor que captures en el panel de Meta.</p>
          </div>
        </div>
      </section>

      <footer className="barra-acciones">
        <EstadoGuardado
          error={error}
          guardado={guardado}
          reposo={
            <>
              Los campos marcados con <span className="obligatorio">*</span> son obligatorios.
            </>
          }
        />
        <div className="pagina-acciones">
          <button type="submit" className="boton-guardar" disabled={enviando}>
            {enviando ? "Guardando…" : "Guardar configuración"}
          </button>
        </div>
      </footer>
    </form>
  );
}
