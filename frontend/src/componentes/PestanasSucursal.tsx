import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { IconoBaseDatos, IconoChat, IconoFiltro, IconoGrupos, IconoTareas } from "./Iconos";

type Props = { id: string };

/** En el orden en que se arma una sucursal: lo que depende de la Base de datos va después. */
const PESTANAS: { etiqueta: string; sufijo: string; icono: ReactNode }[] = [
  { etiqueta: "General", sufijo: "editar", icono: <IconoGrupos /> },
  { etiqueta: "Base de datos", sufijo: "base-datos", icono: <IconoBaseDatos /> },
  { etiqueta: "Captura del personal", sufijo: "campos", icono: <IconoTareas /> },
  { etiqueta: "Filtros y KPIs", sufijo: "panel", icono: <IconoFiltro /> },
  { etiqueta: "WhatsApp", sufijo: "whatsapp", icono: <IconoChat /> },
];

export default function PestanasSucursal({ id }: Props) {
  return (
    <nav className="pestanas" aria-label="Secciones de la sucursal">
      {PESTANAS.map((p) => (
        <NavLink
          key={p.sufijo}
          to={`/sucursales/${id}/${p.sufijo}`}
          className={({ isActive }) => `pestana${isActive ? " pestana-activa" : ""}`}
        >
          {p.icono}
          {p.etiqueta}
        </NavLink>
      ))}
    </nav>
  );
}
