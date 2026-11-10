import { ZONA_ENVIOS } from "./campanasLogica.js";

/**
 * Para los repasos de los mensajes automáticos de un paso (sin respuesta a la llamada y seguimiento): lo que hoy no puede salir
 * no se trae, para que no ocupe para siempre los primeros lugares del LIMIT y deje fuera a los demás. Usa los alias `cfg`
 * (configuración de la campaña, con sucursal_id, plantilla_id y telefonos_prueba) y `k` (contacto del lead).
 *  - La plantilla sigue aprobada en Meta y WhatsApp está activo en la sucursal.
 *  - El teléfono no recibió ya un mensaje hoy ni tiene uno en cola (en modo prueba no cuenta: los teléfonos de prueba no
 *    tienen límite de uno al día).
 */
export const SQL_PUEDE_SALIR_HOY = `EXISTS (SELECT 1 FROM whatsapp_plantillas wp WHERE wp.id = cfg.plantilla_id AND wp.estado = 'aprobada')
   AND EXISTS (SELECT 1 FROM whatsapp_config wc WHERE wc.sucursal_id = cfg.sucursal_id AND wc.activo)
   AND (cardinality(cfg.telefonos_prueba) > 0 OR NOT EXISTS (
     SELECT 1 FROM crm_envios e2
       JOIN crm_oportunidades o2 ON o2.id = e2.oportunidad_id
       JOIN crm_contactos k2 ON k2.id = o2.contacto_id
      WHERE e2.sucursal_id = cfg.sucursal_id AND crm_tel10(k2.telefono) = crm_tel10(k.telefono)
        AND ((e2.estado IN ('enviado', 'entregado', 'leido')
              AND (e2.enviado_en AT TIME ZONE '${ZONA_ENVIOS}')::date = (now() AT TIME ZONE '${ZONA_ENVIOS}')::date)
             OR (e2.estado = 'pendiente' AND e2.masivo_id IS NOT NULL))))`;
