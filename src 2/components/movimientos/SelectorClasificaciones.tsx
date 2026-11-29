"use client";

import { useRef, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { crearClasificacionRapida } from "@/app/(app)/catalogos/rapido";
import type { Clasif } from "./TablaMovimientos";

// Casillas de clasificaciones de un formulario (name="clasificaciones") con alta rápida:
// "+ Nueva" la da de alta sin salir de la ventana y la deja marcada.
export default function SelectorClasificaciones({
  id, clasificaciones, elegidas, puedeCrear = true, className = "",
}: {
  id: string;
  clasificaciones: Clasif[];
  elegidas: Set<string>;
  puedeCrear?: boolean;
  className?: string;
}) {
  const [marcadas, setMarcadas] = useState<Set<string>>(() => new Set(elegidas));
  const [nuevas, setNuevas] = useState<Clasif[]>([]);
  const [escribiendo, setEscribiendo] = useState(false);
  const [texto, setTexto] = useState("");
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState<string>();
  const entrada = useRef<HTMLInputElement>(null);

  const conocidas = new Set(clasificaciones.map((c) => c.id));
  const lista = [...clasificaciones, ...nuevas.filter((c) => !conocidas.has(c.id))]
    .filter((c) => c.activo || marcadas.has(String(c.id)));

  const alternar = (cid: string) => setMarcadas((s) => {
    const n = new Set(s);
    if (n.has(cid)) n.delete(cid); else n.add(cid);
    return n;
  });

  async function agregar() {
    if (texto.trim().length < 2 || creando) return;
    setCreando(true);
    setError(undefined);
    const r = await crearClasificacionRapida(texto);
    setCreando(false);
    if (!r.valor) { setError(r.error ?? "No se pudo dar de alta."); return; }
    const cid = Number(r.valor);
    if (!conocidas.has(cid)) {
      setNuevas((x) => x.some((c) => c.id === cid) ? x : [...x, { id: cid, nombre: r.etiqueta ?? texto.toUpperCase(), color: r.color ?? "#4B5563", activo: true }]);
    }
    setMarcadas((s) => new Set(s).add(String(cid)));
    setTexto("");
    setEscribiendo(false);
  }

  function abrirAlta() {
    setEscribiendo(true);
    setError(undefined);
    setTimeout(() => entrada.current?.focus(), 0);
  }

  if (!lista.length && !puedeCrear) return null;

  return (
    <fieldset className={className}>
      <legend className="label">Clasificaciones</legend>
      <div className="flex flex-wrap items-center gap-2">
        {lista.map((c) => (
          <label key={c.id} className="cursor-pointer">
            <input type="checkbox" name="clasificaciones" value={c.id} checked={marcadas.has(String(c.id))}
              onChange={() => alternar(String(c.id))} className="peer sr-only" />
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-sm peer-checked:border-primary peer-checked:bg-primary-soft peer-checked:text-primary peer-focus-visible:outline-2 peer-focus-visible:outline-primary">
              <span className="h-2 w-2 rounded-full" style={{ background: c.color }} aria-hidden />{c.nombre}
            </span>
          </label>
        ))}
        {puedeCrear && !escribiendo && (
          <button type="button" onClick={abrirAlta}
            className="inline-flex items-center gap-1 rounded-full border border-dashed border-primary px-3 py-1 text-sm text-primary hover:bg-primary-soft">
            <Plus className="h-4 w-4" aria-hidden /> Nueva
          </button>
        )}
      </div>
      {puedeCrear && escribiendo && (
        <div className="mt-2 flex flex-wrap gap-2">
          <label htmlFor={`${id}-nueva`} className="sr-only">Nombre de la nueva clasificación</label>
          <input ref={entrada} id={`${id}-nueva`} type="text" className="input min-w-0 flex-1" placeholder="Nombre de la nueva clasificación"
            value={texto} maxLength={120} onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); void agregar(); }
              if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setEscribiendo(false); setTexto(""); }
            }} />
          <button type="button" className="btn-primary" onClick={() => void agregar()} disabled={creando || texto.trim().length < 2}>
            {creando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />} Agregar
          </button>
          <button type="button" className="btn-ghost" onClick={() => { setEscribiendo(false); setTexto(""); setError(undefined); }}>Cancelar</button>
        </div>
      )}
      {error && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
    </fieldset>
  );
}
