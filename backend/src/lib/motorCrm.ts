import { z } from "zod";
import { getPool } from "./db.js";
import { despacharMasivos } from "./masivos.js";
import { programarPrimerosMensajes } from "./primerMensaje.js";
import { programarSinRespuesta } from "./sinRespuesta.js";
import { programarSeguimientos } from "./seguimiento.js";
import { emitirBroadcast } from "./realtime.js";
import { validarFechaCoherente } from "./entidades.js";
import { ejecutarReglasContrato, iniciarCoberturasVencidas, planificarReglasContrato } from "./reglasContrato.js";
import { vincularConversaciones } from "./vinculoWhatsapp.js";
import { recalcularSiToca } from "./cicloVehiculo.js";
import { calcularSiToca as calcularCampanasSiToca } from "./campanasDefinidas.js";

/**
 * Motor de automatizaciones del CRM: "cuando una oportunidad entra a una etapa -> entonces
 * crea una tarea / una pregunta para el ejecutivo". Lee la bandeja crm_eventos (que llena un
 * trigger de la BD), así que no depende de qué ruta o proceso movió la oportunidad.
 *
 * Idempotente: crm_ejecuciones tiene unicidad (automatización, oportunidad, evento), así que un
 * reintento nunca duplica una tarea. Las automatizaciones de WhatsApp solo se configuran: el
 * envío lo hace el módulo de campañas (campanasEnvio.ts).
 */

/** Columnas de la tabla donde una pregunta puede dejar la respuesta del cliente. */
export const DESTINOS_PREGUNTA = ["comentarios", "fecha_ultimo_contacto", "fecha_compra"] as const;
export type DestinoPregunta = (typeof DESTINOS_PREGUNTA)[number];
const DESTINO_ES_FECHA: Record<DestinoPregunta, boolean> = { comentarios: false, fecha_ultimo_contacto: true, fecha_compra: true };

export const TIPOS_RESPUESTA = ["texto", "opcion", "fecha", "numero", "si_no"] as const;

const horas = z.number().int().min(0).max(24 * 365).nullable().default(null);

/** Opciones del disparador por tiempo; solo se usan cuando el evento es tiempo_en_etapa. */
const disparoTiempo = {
  horas: z.number().int().min(1).max(24 * 365).nullable().default(null),
  solo_sin_contacto: z.boolean().default(false),
  aplicar_a_existentes: z.boolean().default(false),
};

const tareaConfig = z.object({
  titulo: z.string().trim().min(1, "La tarea necesita un título.").max(160),
  descripcion: z.string().trim().max(1000).default(""),
  vence_horas: horas,
  ...disparoTiempo,
});

const preguntaConfig = z
  .object({
    texto: z.string().trim().min(1, "La pregunta necesita su texto.").max(300),
    tipo_respuesta: z.enum(TIPOS_RESPUESTA),
    opciones: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
    campo_destino: z.enum(DESTINOS_PREGUNTA).nullable().default(null),
    obligatoria: z.boolean().default(false),
    vence_horas: horas,
    ...disparoTiempo,
  })
  .superRefine((c, ctx) => {
    if (c.tipo_respuesta === "opcion" && c.opciones.length < 2) {
      ctx.addIssue({ code: "custom", message: "Una pregunta de opción necesita al menos dos opciones." });
    }
    if (c.campo_destino && DESTINO_ES_FECHA[c.campo_destino] && c.tipo_respuesta !== "fecha") {
      ctx.addIssue({ code: "custom", message: "Una columna de fecha solo recibe respuestas de tipo fecha." });
    }
    if (c.campo_destino && !DESTINO_ES_FECHA[c.campo_destino] && c.tipo_respuesta === "fecha") {
      ctx.addIssue({ code: "custom", message: "Una respuesta de fecha debe guardarse en una columna de fecha." });
    }
  });

const whatsappConfig = z.object({
  plantilla_id: z.string().uuid().nullable().default(null),
  retraso_horas: z.number().int().min(0).max(720).default(0),
});

export const automatizacionSchema = z
  .object({
    id: z.string().uuid().optional(),
    evento: z.enum(["entra_etapa", "tiempo_en_etapa"]).default("entra_etapa"),
    tipo: z.enum(["tarea", "pregunta", "whatsapp"]),
    nombre: z.string().trim().min(1, "Cada automatización necesita un nombre.").max(120),
    activa: z.boolean().default(false),
    config: z.record(z.string(), z.unknown()).default({}),
  })
  .transform((a, ctx) => {
    const esquema = a.tipo === "tarea" ? tareaConfig : a.tipo === "pregunta" ? preguntaConfig : whatsappConfig;
    const r = esquema.safeParse(a.config);
    if (!r.success) {
      ctx.addIssue({ code: "custom", message: r.error.issues[0]?.message ?? "Configuración inválida." });
      return z.NEVER;
    }
    if (a.evento === "tiempo_en_etapa") {
      if (a.tipo === "whatsapp") {
        ctx.addIssue({ code: "custom", message: "El envío de WhatsApp solo se dispara al entrar al estado." });
        return z.NEVER;
      }
      if (!(r.data as { horas: number | null }).horas) {
        ctx.addIssue({ code: "custom", message: "Indica después de cuántas horas en el estado se dispara." });
        return z.NEVER;
      }
    }
    return { ...a, config: r.data as Record<string, unknown> };
  });

export type AutomatizacionEntrada = z.output<typeof automatizacionSchema>;

/** Valida y normaliza la respuesta del ejecutivo según el tipo de pregunta. */
export function validarRespuesta(
  config: Record<string, unknown>,
  crudo: unknown,
): { valor: string } | { error: string } {
  const texto = typeof crudo === "string" ? crudo.trim() : crudo === null || crudo === undefined ? "" : String(crudo);
  if (texto === "") return { error: "Escribe la respuesta." };
  switch (config.tipo_respuesta) {
    case "fecha": {
      const error = validarFechaCoherente(texto, "la respuesta");
      return error ? { error } : { valor: texto };
    }
    case "numero":
      return Number.isFinite(Number(texto)) ? { valor: texto } : { error: "La respuesta debe ser un número." };
    case "si_no":
      return texto === "Sí" || texto === "No" ? { valor: texto } : { error: "Responde Sí o No." };
    case "opcion":
      return Array.isArray(config.opciones) && config.opciones.includes(texto)
        ? { valor: texto }
        : { error: "La respuesta no está entre las opciones." };
    default:
      return texto.length <= 1000 ? { valor: texto } : { error: "La respuesta es demasiado larga." };
  }
}

/** Reemplaza {cliente}, {vin}, {campana}, {agencia} por los datos de la oportunidad. */
function rellenar(plantilla: string, datos: Record<string, unknown>): string {
  return plantilla.replace(/\{(cliente|vin|campana|agencia)\}/g, (_m, k: string) => String(datos[k] ?? ""));
}

type AccionTarea = { id: string; tipo: "tarea" | "pregunta"; config: Record<string, unknown> };
type DatosOportunidad = Record<string, unknown> & { ejecutivo: string | null };

type FilaTarea = {
  sucursal_id: string;
  oportunidad_id: string;
  automatizacion_id: string;
  tipo: "tarea" | "pregunta";
  titulo: string;
  descripcion: string | null;
  config: Record<string, unknown>;
  asignado_a: string | null;
  vence_horas: number | null;
};

/** Calcula la fila de tarea que produce una automatización para una oportunidad. */
function armarTarea(sucursalId: string, oportunidadId: string, a: AccionTarea, op: DatosOportunidad): FilaTarea {
  const cfg = a.config;
  const esPregunta = a.tipo === "pregunta";
  return {
    sucursal_id: sucursalId,
    oportunidad_id: oportunidadId,
    automatizacion_id: a.id,
    tipo: a.tipo,
    titulo: rellenar(String(esPregunta ? cfg.texto : cfg.titulo), op),
    descripcion: !esPregunta && cfg.descripcion ? rellenar(String(cfg.descripcion), op) : null,
    config: esPregunta ? cfg : {},
    asignado_a: op.ejecutivo,
    vence_horas: typeof cfg.vence_horas === "number" ? cfg.vence_horas : null,
  };
}

const INSERTAR_TAREAS = `INSERT INTO crm_tareas (sucursal_id, oportunidad_id, automatizacion_id, tipo, titulo, descripcion, config, asignado_a, vence_en)
  SELECT r.sucursal_id, r.oportunidad_id, r.automatizacion_id, r.tipo, r.titulo, r.descripcion, r.config, r.asignado_a,
         CASE WHEN r.vence_horas IS NULL THEN NULL ELSE now() + make_interval(hours => r.vence_horas) END
    FROM jsonb_to_recordset($1::jsonb) AS r(sucursal_id uuid, oportunidad_id uuid, automatizacion_id uuid, tipo text,
         titulo text, descripcion text, config jsonb, asignado_a text, vence_horas int)`;

/** Crea la tarea o pregunta de una automatización para el ejecutivo de la oportunidad. */
async function crearTarea(
  cliente: { query: (sql: string, params?: unknown[]) => Promise<unknown> },
  sucursalId: string,
  oportunidadId: string,
  a: AccionTarea,
  op: DatosOportunidad,
): Promise<void> {
  await cliente.query(INSERTAR_TAREAS, [JSON.stringify([armarTarea(sucursalId, oportunidadId, a, op)])]);
}

const MAX_INTENTOS = 5;

/**
 * Procesa hasta `maximo` eventos pendientes, en lotes: cada lote es UNA transacción que reclama sus
 * eventos con SKIP LOCKED (varios procesos no se pisan) y trata cada evento dentro de un savepoint,
 * así uno que falle se anota y no tumba a los demás del lote. Antes era una transacción por evento.
 */
export async function procesarEventosCrm(maximo = 500, tamanoLote = 50): Promise<{ procesados: number; tareas: number }> {
  const pool = getPool();
  let procesados = 0;
  let tareas = 0;
  const sucursalesAfectadas = new Set<string>();

  while (procesados < maximo) {
    const cliente = await pool.connect();
    let atendidos = 0;
    try {
      await cliente.query("BEGIN");
      const { rows: eventos } = await cliente.query(
        `SELECT id, sucursal_id, oportunidad_id, datos FROM crm_eventos
          WHERE procesado_en IS NULL AND intentos < $1
          ORDER BY creado_en LIMIT $2 FOR UPDATE SKIP LOCKED`,
        [MAX_INTENTOS, tamanoLote],
      );
      if (eventos.length === 0) {
        await cliente.query("ROLLBACK");
        break;
      }

      // Una sola lectura de las oportunidades del lote y de las automatizaciones de sus etapas destino. «Bloqueada»: pidió
      // no ser contactada, es un número equivocado / no contactable, o tiene una supresión vigente (por VIN o teléfono).
      const ids = [...new Set(eventos.map((e) => e.oportunidad_id as string))];
      const { rows: ops } = await cliente.query(
        `SELECT v.id, v.cliente, v.vin, v.campana, v.agencia, v.ejecutivo, v.etapa_id, v.estado_fuente,
                (v.no_contactar OR o.estado_contacto IN ('baja', 'no_contactable') OR crm_supresion_de_lead(o.id) IS NOT NULL) AS bloqueada
           FROM crm_v_oportunidades v JOIN crm_oportunidades o ON o.id = v.id WHERE v.id = ANY($1::uuid[])`,
        [ids],
      );
      const opPorId = new Map(ops.map((o) => [o.id as string, o]));
      const destinos = [...new Set(eventos.map((e) => (e.datos as { etapa_destino?: string }).etapa_destino).filter(Boolean))] as string[];
      const { rows: acciones } = await cliente.query(
        `SELECT id, etapa_id, tipo, config FROM crm_automatizaciones
          WHERE etapa_id = ANY($1::uuid[]) AND evento = 'entra_etapa' AND activa AND tipo IN ('tarea', 'pregunta')
          ORDER BY orden, creado_en`,
        [destinos],
      );

      // Camino rápido: todo el lote en 3 sentencias (ejecuciones, tareas, eventos).
      await cliente.query("SAVEPOINT lote");
      try {
        const candidatos: { a: (typeof acciones)[number]; evento: (typeof eventos)[number]; op: (typeof ops)[number] }[] = [];
        for (const evento of eventos) {
          const destino = (evento.datos as { etapa_destino?: string }).etapa_destino;
          const op = opPorId.get(evento.oportunidad_id as string);
          if (op && destino && op.etapa_id === destino && op.estado_fuente === "ACTIVA" && !op.bloqueada) {
            for (const a of acciones.filter((x) => x.etapa_id === destino)) candidatos.push({ a, evento, op });
          }
        }
        if (candidatos.length > 0) {
          const { rows: nuevas } = await cliente.query(
            `INSERT INTO crm_ejecuciones (automatizacion_id, oportunidad_id, evento_id)
             SELECT * FROM unnest($1::uuid[], $2::uuid[], $3::uuid[]) ON CONFLICT DO NOTHING RETURNING automatizacion_id, evento_id`,
            [candidatos.map((c) => c.a.id), candidatos.map((c) => c.evento.oportunidad_id), candidatos.map((c) => c.evento.id)],
          );
          const claves = new Set(nuevas.map((r) => `${r.automatizacion_id}|${r.evento_id}`));
          const filas = candidatos
            .filter((c) => claves.has(`${c.a.id}|${c.evento.id}`))
            .map((c) => armarTarea(c.evento.sucursal_id as string, c.evento.oportunidad_id as string, c.a, c.op));
          if (filas.length > 0) await cliente.query(INSERTAR_TAREAS, [JSON.stringify(filas)]);
          tareas += filas.length;
          for (const f of filas) sucursalesAfectadas.add(f.sucursal_id);
        }
        await cliente.query(`UPDATE crm_eventos SET procesado_en = now(), error = NULL WHERE id = ANY($1::uuid[])`, [eventos.map((e) => e.id)]);
        await cliente.query("RELEASE SAVEPOINT lote");
        atendidos = eventos.length;
        await cliente.query("COMMIT");
        procesados += atendidos;
        continue;
      } catch {
        // Algo del lote falló: se deshace y se reintenta evento por evento para aislar al que falla.
        await cliente.query("ROLLBACK TO SAVEPOINT lote");
      }

      for (const evento of eventos) {
        await cliente.query("SAVEPOINT evento");
        try {
          const destino = (evento.datos as { etapa_destino?: string }).etapa_destino;
          const op = opPorId.get(evento.oportunidad_id as string);
          // Solo cuenta si la oportunidad sigue activa y aún está en esa etapa (no se crean tareas viejas), y nunca para
          // quien pidió no ser contactado, un número equivocado o un lead con supresión vigente.
          if (op && destino && op.etapa_id === destino && op.estado_fuente === "ACTIVA" && !op.bloqueada) {
            for (const a of acciones.filter((x) => x.etapa_id === destino)) {
              const { rowCount } = await cliente.query(
                `INSERT INTO crm_ejecuciones (automatizacion_id, oportunidad_id, evento_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
                [a.id, evento.oportunidad_id, evento.id],
              );
              if (!rowCount) continue; // ya se ejecutó para este evento
              await crearTarea(cliente, evento.sucursal_id as string, evento.oportunidad_id as string, a, op);
              tareas++;
              sucursalesAfectadas.add(evento.sucursal_id as string);
            }
          }
          await cliente.query(`UPDATE crm_eventos SET procesado_en = now(), error = NULL WHERE id = $1`, [evento.id]);
          await cliente.query("RELEASE SAVEPOINT evento");
          atendidos++;
        } catch (err) {
          await cliente.query("ROLLBACK TO SAVEPOINT evento");
          // Solo el mensaje técnico, recortado: nunca datos de clientes.
          const mensaje = (err instanceof Error ? err.message : String(err)).slice(0, 300);
          await cliente.query(`UPDATE crm_eventos SET intentos = intentos + 1, error = $2 WHERE id = $1`, [evento.id, mensaje]);
          console.error("[motor-crm] error procesando un evento");
        }
      }
      await cliente.query("COMMIT");
      procesados += atendidos;
    } catch {
      await cliente.query("ROLLBACK").catch(() => {});
      console.error("[motor-crm] fallo un lote de eventos");
      break;
    } finally {
      cliente.release();
    }
    // Un lote donde todo falló no se repite en caliente: queda para la siguiente vuelta.
    if (atendidos === 0) break;
  }

  for (const s of sucursalesAfectadas) emitirBroadcast(`datos:${s}`, "tareas", {});
  return { procesados, tareas };
}

/**
 * Reglas por tiempo ("después de N horas en la etapa"). Revisa las oportunidades activas que ya
 * cumplieron el plazo y aún no tienen la tarea de ese ciclo (el ciclo es el instante en que
 * entraron a la etapa: si salen y vuelven, la regla puede correr otra vez). El ciclo viaja como texto: un Date de JavaScript
 * pierde los microsegundos, el NOT EXISTS nunca lo reconocía y las primeras 200 oportunidades tapaban a las demás. Con
 * `solo_sin_contacto`, no dispara si ya hubo una llamada o WhatsApp desde que entró. Nunca dispara para
 * quien pidió no ser contactado, un número equivocado / no contactable o un lead con supresión vigente.
 */
export async function procesarReglasPorTiempo(maximo = 200): Promise<number> {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT a.id AS aid, a.tipo, a.config, a.sucursal_id, o.id AS oid, o.entro_a_etapa_en::text AS ciclo,
            v.cliente, v.vin, v.campana, v.agencia, v.ejecutivo
       FROM crm_automatizaciones a
       JOIN crm_oportunidades o ON o.etapa_id = a.etapa_id AND o.estado_cartera = 'ACTIVA' AND o.estado = 'abierta'
                               AND o.estado_contacto NOT IN ('baja', 'no_contactable')
       JOIN crm_v_oportunidades v ON v.id = o.id AND NOT v.no_contactar
      WHERE a.activa AND a.evento = 'tiempo_en_etapa' AND a.tipo IN ('tarea', 'pregunta')
        AND crm_supresion_de_lead(o.id) IS NULL
        AND o.entro_a_etapa_en + make_interval(hours => (a.config->>'horas')::int) <= now()
        AND (coalesce((a.config->>'aplicar_a_existentes')::boolean, false) OR o.entro_a_etapa_en >= a.activa_desde)
        AND (NOT coalesce((a.config->>'solo_sin_contacto')::boolean, false) OR NOT EXISTS (
              SELECT 1 FROM crm_actividades x
               WHERE x.oportunidad_id = o.id AND x.tipo IN ('llamada', 'whatsapp') AND coalesce(x.detalle->>'origen', '') <> 'migracion'
                 AND x.creado_en >= o.entro_a_etapa_en))
        AND NOT EXISTS (SELECT 1 FROM crm_ejecuciones e WHERE e.automatizacion_id = a.id AND e.oportunidad_id = o.id AND e.ciclo = o.entro_a_etapa_en)
      ORDER BY o.entro_a_etapa_en, o.id
      LIMIT $1`,
    [maximo],
  );

  let creadas = 0;
  const sucursales = new Set<string>();
  for (const r of rows) {
    const cliente = await pool.connect();
    try {
      await cliente.query("BEGIN");
      const { rowCount } = await cliente.query(
        `INSERT INTO crm_ejecuciones (automatizacion_id, oportunidad_id, ciclo) VALUES ($1, $2, $3::timestamptz) ON CONFLICT DO NOTHING`,
        [r.aid, r.oid, r.ciclo],
      );
      if (rowCount) {
        await crearTarea(cliente, r.sucursal_id, r.oid, { id: r.aid, tipo: r.tipo, config: r.config }, r);
        creadas++;
        sucursales.add(r.sucursal_id as string);
      }
      await cliente.query("COMMIT");
    } catch {
      await cliente.query("ROLLBACK").catch(() => {});
      console.error("[motor-crm] error en una regla por tiempo");
    } finally {
      cliente.release();
    }
  }
  for (const sid of sucursales) emitirBroadcast(`datos:${sid}`, "tareas", {});
  return creadas;
}

/**
 * Bajas escritas por WhatsApp (últimos 7 días) que no alcanzaron a registrarse —el webhook falló a la mitad, por ejemplo—:
 * quedan como supresión del teléfono. Devuelve cuántas recuperó.
 */
export async function reconciliarBajas(): Promise<number> {
  const { rows } = await getPool().query(`SELECT crm_reconciliar_bajas() AS n`);
  const n = (rows[0]?.n as number | undefined) ?? 0;
  if (n > 0) console.log(`[motor-crm] ${n} baja(s) de WhatsApp recuperada(s)`);
  return n;
}

let temporizador: NodeJS.Timeout | null = null;
let corriendo = false;

/** Arranca el motor en este proceso: revisa la bandeja cada pocos segundos. */
export function iniciarMotorCrm(cadaMs = 5000): void {
  if (temporizador) return;
  let vuelta = 0;
  temporizador = setInterval(() => {
    if (corriendo) return;
    corriendo = true;
    vuelta++;
    const porTiempo = vuelta % Math.max(1, Math.round(60000 / cadaMs)) === 0;
    // También en la primera vuelta: al arrancar (o tras un despliegue) no se esperan diez minutos con una baja sin registrar.
    const reconciliar = vuelta === 1 || vuelta % Math.max(1, Math.round(600000 / cadaMs)) === 0;
    procesarEventosCrm()
      .then(async (r) => {
        // Cada etapa falla por separado y deja su mensaje: un problema al planificar no debe dejar sin despachar lo que ya
        // estaba programado, ni esconderse detrás de un aviso genérico.
        const etapa = async <T>(nombre: string, trabajo: () => Promise<T>, vacio: T): Promise<T> => {
          try {
            return await trabajo();
          } catch (err) {
            console.error(`[motor-crm] falló «${nombre}»:`, err instanceof Error ? err.message : err);
            return vacio;
          }
        };
        // Antes que todo lo que manda mensajes: una baja que se escapó del webhook frena lo que sigue en esta misma vuelta.
        if (reconciliar) await etapa("reconciliar bajas", reconciliarBajas, 0);
        const extra = porTiempo ? await etapa("reglas por tiempo", procesarReglasPorTiempo, 0) : 0;
        if (porTiempo) {
          // Conversaciones que escribieron antes de estar en la base: se ligan en cuanto aparece su contacto.
          await etapa("vincular conversaciones", vincularConversaciones, 0);
          // Con el paso de los meses los vehículos cambian de etapa solos: se recalcula una vez al día.
          await etapa("etapas del vehículo", recalcularSiToca, 0);
          // Las campañas que define el usuario se calculan una vez al día, a la hora que eligió.
          await etapa("cálculo de campañas", calcularCampanasSiToca, 0);
          // Pago y cierre: tareas por tiempo en un estado del contrato y cobertura automática. No mandan mensajes.
          await etapa("planificar reglas del contrato", planificarReglasContrato, 0);
          await etapa("ejecutar reglas del contrato", ejecutarReglasContrato, 0);
          await etapa("cobertura automática", iniciarCoberturasVencidas, 0);
        }
        // Lo automático de WhatsApp: el primer mensaje de cada campaña (una vez al día, en sus días y desde su hora), el
        // mensaje por llamadas sin respuesta (sale al registrar la llamada; aquí solo se repasan, cada 15 minutos, los que se
        // tuvieron que posponer) y el seguimiento de los «Contactado» (cada 15 minutos, a quien ya le pasó la espera desde su
        // última interacción). Los demás masivos los arma el admin a mano. Todos se despachan en cada vuelta.
        if (porTiempo) await etapa("primer mensaje automático", programarPrimerosMensajes, 0);
        if (porTiempo) await etapa("sin respuesta a la llamada", programarSinRespuesta, 0);
        if (porTiempo) await etapa("seguimiento de contactados", programarSeguimientos, 0);
        await etapa("despachar masivos", despacharMasivos, 0);
        if (r.tareas + extra > 0) console.log(`[motor-crm] ${r.tareas + extra} tarea(s) creada(s)`);
      })
      .catch(() => console.error("[motor-crm] fallo la revisión de la bandeja"))
      .finally(() => {
        corriendo = false;
      });
  }, cadaMs);
  temporizador.unref();
}
