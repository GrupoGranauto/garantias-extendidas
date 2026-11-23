import { useState } from "react";

/** Copia un texto al portapapeles y confirma con «Copiado» un momento. */
export default function BotonCopiar({ texto, etiqueta = "Copiar" }: { texto: string; etiqueta?: string }) {
  const [copiado, setCopiado] = useState(false);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1500);
    } catch {
      // portapapeles bloqueado: no hay mucho más que hacer
    }
  }

  return (
    <button type="button" className="boton-tenue" onClick={copiar}>
      {copiado ? "Copiado" : etiqueta}
    </button>
  );
}
