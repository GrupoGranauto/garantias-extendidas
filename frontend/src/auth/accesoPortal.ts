type Cuenta = { rol: string; sucursal_id: string | null; activo: boolean };

/**
 * Quién entra a cada dirección. La usan el inicio de sesión con contraseña, el de Google y la guardia de
 * rutas, para que los tres digan lo mismo; el servidor aplica la misma regla en requireAccesoSucursal.
 *
 *  - Dominio raíz (portalId null): solo el administrador de plataforma.
 *  - Portal de una sucursal: su propia gente y el administrador de plataforma.
 */
export function puedeEntrar(cuenta: Cuenta | null | undefined, portalId: string | null): boolean {
  if (!cuenta?.activo) return false;
  if (cuenta.sucursal_id === null) return cuenta.rol === "admin";
  return cuenta.sucursal_id === portalId;
}
