import type { ReactNode } from "react";
import { IconoAlerta, IconoCheck } from "./Iconos";

type Props = {
  error?: string | null;
  guardado?: boolean;
  /** Paso en curso («Subiendo imágenes…»). */
  paso?: string | null;
  /** Hay cambios que aún no se guardan. */
  pendiente?: boolean;
  /** Lo que se muestra cuando no pasa nada. */
  reposo?: ReactNode;
};

/**
 * Resultado del guardado junto al botón: el aviso de arriba queda lejos
 * cuando el formulario es largo y se guarda desde el pie.
 */
export default function EstadoGuardado({ error, guardado, paso, pendiente, reposo }: Props) {
  let contenido: ReactNode = reposo ?? null;
  let clase = "barra-estado";

  if (paso) {
    contenido = (
      <>
        <span className="barra-estado-spinner" aria-hidden="true" />
        {paso}
      </>
    );
  } else if (error) {
    clase += " barra-estado-error";
    contenido = (
      <>
        <IconoAlerta className="icono-inline" />
        {error}
      </>
    );
  } else if (pendiente) {
    clase += " barra-estado-pendiente";
    contenido = "Hay cambios sin guardar.";
  } else if (guardado) {
    clase += " barra-estado-ok";
    contenido = (
      <>
        <IconoCheck className="icono-inline" />
        Cambios guardados.
      </>
    );
  }

  return (
    <p className={clase} aria-live="polite">
      {contenido}
    </p>
  );
}
