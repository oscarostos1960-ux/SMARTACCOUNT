"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Mic, MicOff, Pencil, Plus, RotateCcw, Search, X } from "lucide-react";
import { buscarEnCatalogo, interpretarVoz } from "@/app/(app)/transacciones/dictado";
import { crearConceptoRapido, crearProveedorRapido } from "@/app/(app)/catalogos/rapido";
import type { Coincidencia, Interpretacion, ItemCatalogo } from "@/lib/dictado";
import type { CuentaRapida } from "./BarraMovil";

// Reconocimiento de voz del navegador (Chrome en Android lo trae; se escribe en español de México)
type Reconocedor = {
  lang: string; continuous: boolean; interimResults: boolean;
  start: () => void; stop: () => void; abort: () => void;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};
function crearReconocedor(): Reconocedor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Reconocedor; webkitSpeechRecognition?: new () => Reconocedor };
  const C = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return C ? new C() : null;
}

const EJEMPLO = "Banorte cheques, cargo 5,000, Liverpool, sala de TV";

export default function DictadoMovil({ cuentas, esTitular, onCerrar }: {
  cuentas: CuentaRapida[];
  esTitular: boolean;
  onCerrar: () => void;
}) {
  const router = useRouter();
  const [escuchando, setEscuchando] = useState(false);
  const [texto, setTexto] = useState("");
  const [parcial, setParcial] = useState("");
  const [error, setError] = useState<string>();
  const [sinVoz, setSinVoz] = useState(false);
  const [interpretando, setInterpretando] = useState(false);
  const [r, setR] = useState<Interpretacion | null>(null);
  const [cuenta, setCuenta] = useState("");
  const [tipo, setTipo] = useState<"cargo" | "abono">("cargo");
  const [monto, setMonto] = useState("");
  const [proveedor, setProveedor] = useState<Coincidencia | null>(null);
  const [concepto, setConcepto] = useState<Coincidencia | null>(null);
  const [editando, setEditando] = useState<{ proveedor: boolean; concepto: boolean }>({ proveedor: false, concepto: false });
  const rec = useRef<Reconocedor | null>(null);
  const acumulado = useRef("");

  async function interpretar(t: string) {
    if (t.trim().length < 2) return;
    setInterpretando(true);
    setError(undefined);
    const res = await interpretarVoz(t);
    setInterpretando(false);
    if ("error" in res) { setError(res.error); return; }
    setR(res);
    setCuenta(res.cuenta?.valor ?? (cuentas.length === 1 ? String(cuentas[0].cuenta_id) : ""));
    setTipo(res.tipo);
    setMonto(res.monto ?? "");
    setProveedor(res.proveedor);
    setConcepto(res.concepto);
    setEditando({ proveedor: false, concepto: false });
  }

  function escuchar() {
    const x = crearReconocedor();
    if (!x) { setSinVoz(true); return; }
    rec.current?.abort();
    rec.current = x;
    acumulado.current = "";
    x.lang = "es-MX";
    x.continuous = false;
    x.interimResults = true;
    x.onresult = (e) => {
      let interino = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) acumulado.current = `${acumulado.current} ${res[0].transcript}`.trim();
        else interino += res[0].transcript;
      }
      setParcial(interino);
      setTexto(`${acumulado.current} ${interino}`.trim());
    };
    x.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") setError("El navegador no dio permiso de usar el micrófono. Actívalo en los permisos del sitio o escribe abajo.");
      else if (e.error === "no-speech") setError("No se escuchó nada. Toca el micrófono e intenta de nuevo.");
      else if (e.error !== "aborted") setError("No se pudo usar el micrófono. Puedes escribir abajo.");
    };
    x.onend = () => {
      setEscuchando(false);
      setParcial("");
      if (acumulado.current) void interpretar(acumulado.current);
    };
    setError(undefined);
    setR(null);
    setTexto("");
    try {
      x.start();
      setEscuchando(true);
    } catch {
      setSinVoz(true);
    }
  }

  // Al abrir, empieza a escuchar de una vez
  useEffect(() => {
    const t = setTimeout(escuchar, 0);
    return () => { clearTimeout(t); rec.current?.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function continuar() {
    if (!cuenta) { setError("Elige la cuenta."); return; }
    const q = new URLSearchParams({ nuevo: "1", voz: "1", tipo });
    if (monto) q.set("monto", monto);
    if (proveedor?.valor) q.set("prov", proveedor.valor);
    if (concepto?.valor) q.set("conc", concepto.valor);
    q.set("dicho", texto.slice(0, 300));
    try { localStorage.setItem("sa-ultima-cuenta", cuenta); } catch { /* sin almacenamiento */ }
    onCerrar();
    router.push(`/transacciones/${cuenta}?${q.toString()}`);
  }

  const fila = (etiqueta: string, c: Coincidencia | null, cual: "proveedor" | "concepto") => {
    const elegir = (x: Coincidencia | null) => {
      if (cual === "proveedor") setProveedor(x); else setConcepto(x);
      setEditando((e) => ({ ...e, [cual]: false }));
    };
    const abierto = editando[cual] || (c !== null && !c.valor);
    return (
      <div className="py-2.5">
        <p className="text-sm text-muted">{etiqueta}</p>
        {!abierto && (!c ? (
          <div className="flex items-center justify-between gap-2">
            <p className="text-base text-muted">— (lo puedes elegir después)</p>
            <button type="button" className="btn-ghost" onClick={() => setEditando((e) => ({ ...e, [cual]: true }))}><Search className="h-4 w-4" aria-hidden /> Buscar</button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <p className="flex min-w-0 items-center gap-1.5 text-lg font-semibold"><Check className="h-5 w-5 shrink-0 text-ok" aria-hidden /><span className="truncate">{c.etiqueta}</span></p>
            <button type="button" className="btn-ghost shrink-0" onClick={() => setEditando((e) => ({ ...e, [cual]: true }))}><Pencil className="h-4 w-4" aria-hidden /> Cambiar</button>
          </div>
        ))}
        {abierto && (
          <CorregirCampo key={`${cual}-${c?.dicho ?? ""}`} cual={cual} dicho={c?.dicho ?? ""} noEncontrado={!!c && !c.valor}
            esTitular={esTitular} onElegir={elegir} onCancelar={c?.valor ? () => setEditando((e) => ({ ...e, [cual]: false })) : undefined} />
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Dictar movimiento" data-dictado>
      <div className="absolute inset-0 bg-black/40" onClick={onCerrar} />
      <div className="absolute inset-x-0 bottom-0 max-h-[92dvh] overflow-y-auto rounded-t-2xl bg-surface p-4 shadow-xl"
        style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Dictar movimiento</h2>
          <button className="btn-ghost p-2" onClick={onCerrar} aria-label="Cerrar"><X className="h-5 w-5" aria-hidden /></button>
        </div>

        {/* Micrófono */}
        <div className="flex flex-col items-center gap-2 py-2">
          <button type="button" onClick={() => (escuchando ? rec.current?.stop() : escuchar())} disabled={sinVoz}
            aria-label={escuchando ? "Terminar de dictar" : "Dictar"}
            className={`flex h-20 w-20 items-center justify-center rounded-full text-white shadow-lg ${escuchando ? "animate-pulse bg-danger" : "bg-primary"} disabled:opacity-40`}>
            {sinVoz ? <MicOff className="h-9 w-9" aria-hidden /> : <Mic className="h-9 w-9" aria-hidden />}
          </button>
          <p className="text-center text-base" aria-live="polite">
            {sinVoz ? "Este navegador no permite dictar aquí. Usa el micrófono del teclado en el cuadro de abajo."
              : escuchando ? "Te escucho… toca el botón rojo cuando termines."
              : r ? "Toca el micrófono para volver a dictar." : "Toca el micrófono y di, por ejemplo:"}
          </p>
          {!r && !escuchando && !sinVoz && <p className="text-center text-sm italic text-muted">“{EJEMPLO}”</p>}
        </div>

        {/* Lo que se escuchó (se puede corregir a mano) */}
        <label htmlFor="dictado-texto" className="label">Lo que dijiste</label>
        <textarea id="dictado-texto" rows={2} value={texto} onChange={(e) => setTexto(e.target.value)}
          className={`input text-base ${parcial ? "text-muted" : ""}`} placeholder={EJEMPLO} />
        {!escuchando && (
          <button type="button" className="btn-secondary mt-2 w-full justify-center" onClick={() => void interpretar(texto)} disabled={interpretando || texto.trim().length < 2}>
            {interpretando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RotateCcw className="h-4 w-4" aria-hidden />}
            {r ? "Volver a acomodar con este texto" : "Acomodar"}
          </button>
        )}
        {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}

        {/* Resultado */}
        {r && !escuchando && (
          <div className="mt-4 divide-y divide-border rounded-xl border border-border px-3" data-resultado-dictado>
            <div className="py-2.5">
              <label htmlFor="dictado-cuenta" className="text-sm text-muted">Cuenta</label>
              <select id="dictado-cuenta" value={cuenta} onChange={(e) => setCuenta(e.target.value)} className="input mt-1 text-base font-semibold">
                <option value="">— Elige la cuenta —</option>
                {cuentas.map((c) => <option key={c.cuenta_id} value={c.cuenta_id}>{c.nombre}</option>)}
              </select>
              {!r.cuenta?.valor && r.cuenta?.dicho && <p className="mt-1 text-sm text-warn">No encontré la cuenta “{r.cuenta.dicho}”: elígela de la lista.</p>}
            </div>
            <div className="grid grid-cols-2 gap-3 py-2.5">
              <div>
                <p className="text-sm text-muted">Tipo</p>
                <div className="mt-1 grid grid-cols-2 gap-1 rounded-lg border border-border p-1">
                  {(["cargo", "abono"] as const).map((t) => (
                    <button key={t} type="button" onClick={() => setTipo(t)} aria-pressed={tipo === t}
                      className={`rounded-md px-2 py-1.5 text-base ${tipo === t ? (t === "cargo" ? "bg-danger-soft font-semibold text-danger" : "bg-ok-soft font-semibold text-ok") : ""}`}>
                      {t === "cargo" ? "Cargo" : "Abono"}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label htmlFor="dictado-monto" className="text-sm text-muted">Importe</label>
                <input id="dictado-monto" inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} className="input num mt-1 text-right text-lg font-semibold" placeholder="0.00" />
              </div>
            </div>
            {fila("A favor de (proveedor)", proveedor, "proveedor")}
            {fila("Concepto", concepto, "concepto")}
            <p className="py-2.5 text-sm text-muted">Fecha: hoy. Lo demás lo puedes completar después.</p>
          </div>
        )}

        {r && !escuchando && (
          <button type="button" className="btn-primary mt-4 w-full justify-center py-3 text-base" onClick={continuar} disabled={!cuenta} data-continuar-dictado>
            Continuar y revisar
          </button>
        )}
      </div>
    </div>
  );
}

// Corregir proveedor o concepto: sugerencias parecidas a lo dictado, buscador para escribir
// otro nombre, alta rápida con el texto corregido, o dejarlo vacío.
function CorregirCampo({ cual, dicho, noEncontrado, esTitular, onElegir, onCancelar }: {
  cual: "proveedor" | "concepto";
  dicho: string;
  noEncontrado: boolean;
  esTitular: boolean;
  onElegir: (c: Coincidencia | null) => void;
  onCancelar?: () => void;
}) {
  const [texto, setTexto] = useState(dicho);
  const [resultados, setResultados] = useState<ItemCatalogo[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState<string>();
  const plural = cual === "proveedor" ? "proveedores" : "conceptos";

  // Busca mientras escribe (con una pequeña pausa para no buscar en cada letra)
  useEffect(() => {
    let vivo = true;
    const t = setTimeout(async () => {
      if (texto.trim().length < 2) { setResultados(null); return; }
      setBuscando(true);
      const r = await buscarEnCatalogo(cual, texto);
      if (!vivo) return;
      setBuscando(false);
      setResultados(r);
    }, 300);
    return () => { vivo = false; clearTimeout(t); };
  }, [texto, cual]);

  async function alta() {
    if (texto.trim().length < 2) return;
    setCreando(true);
    setError(undefined);
    const r = await (cual === "proveedor" ? crearProveedorRapido : crearConceptoRapido)(texto);
    setCreando(false);
    if (!r.valor) { setError(r.error ?? "No se pudo dar de alta."); return; }
    onElegir({ valor: r.valor, etiqueta: r.etiqueta ?? texto.toUpperCase(), dicho: texto });
  }

  const exacto = resultados?.some((x) => x.etiqueta.trim().toUpperCase() === texto.trim().toUpperCase());

  return (
    <div className="mt-1" data-corregir={cual}>
      {noEncontrado && texto === dicho && (
        <p className="mb-1.5 text-sm text-warn">“{dicho}” no está tal cual en tus {plural}. Elige uno parecido, corrige el texto o dalo de alta.</p>
      )}
      <label htmlFor={`corregir-${cual}`} className="sr-only">Buscar en {plural}</label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden />
        <input id={`corregir-${cual}`} type="search" value={texto} onChange={(e) => setTexto(e.target.value)} enterKeyHint="search"
          className="input pl-9 text-base" placeholder={`Buscar en ${plural}…`} autoComplete="off" />
        {buscando && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted" aria-hidden />}
      </div>
      {resultados && (
        resultados.length ? (
          <ul className="mt-1.5 divide-y divide-border rounded-lg border border-border" aria-label={`${plural} parecidos`}>
            {resultados.map((x) => (
              <li key={x.valor}>
                <button type="button" className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-base hover:bg-primary-soft"
                  onClick={() => onElegir({ valor: x.valor, etiqueta: x.etiqueta, dicho: texto })}>
                  <Check className="h-4 w-4 shrink-0 text-muted" aria-hidden />{x.etiqueta}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1.5 text-sm text-muted">No hay {plural} parecidos a “{texto}”.</p>
        )
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {esTitular && !exacto && texto.trim().length >= 2 && (
          <button type="button" className="btn-secondary" onClick={() => void alta()} disabled={creando}>
            {creando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Plus className="h-4 w-4" aria-hidden />}
            Dar de alta “{texto.trim().toUpperCase()}”
          </button>
        )}
        <button type="button" className="btn-ghost" onClick={() => onElegir(null)}>Dejarlo vacío</button>
        {onCancelar && <button type="button" className="btn-ghost" onClick={onCancelar}>Cancelar</button>}
      </div>
      {error && <p role="alert" className="mt-1 text-sm text-danger">{error}</p>}
    </div>
  );
}
