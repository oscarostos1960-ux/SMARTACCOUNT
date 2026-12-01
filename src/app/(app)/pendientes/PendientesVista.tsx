"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { CheckCircle2, ClipboardPen, Loader2, Mic, RotateCcw, Trash2, Undo2 } from "lucide-react";
import { cambiarEstadoPendiente, eliminarPendiente, guardarTranscripcion, transcribirDeNuevo } from "./actions";

export type Pendiente = {
  id: number;
  creado: string;
  registrado: string | null;
  estado: "pendiente" | "registrado" | "descartado";
  duracion: number | null;
  transcripcion: string | null;
  error: string | null;
  audio: string | null;
  quien: string | null;
  movimiento: { folio: number; cuenta_id: number } | null;
};

const fechaHora = (iso: string) => new Date(iso).toLocaleString("es-MX", {
  timeZone: "America/Mexico_City", weekday: "long", day: "numeric", month: "short", hour: "numeric", minute: "2-digit",
});
const reloj = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export default function PendientesVista({ pendientes, registrados, cuentas, mostrarQuien }: {
  pendientes: Pendiente[];
  registrados: Pendiente[];
  cuentas: { cuenta_id: number; nombre: string }[];
  mostrarQuien: boolean;
}) {
  const [verRegistrados, setVerRegistrados] = useState(false);
  return (
    <div className="space-y-4">
      {pendientes.length === 0 ? (
        <div className="card flex flex-col items-center gap-2 p-8 text-center">
          <CheckCircle2 className="h-10 w-10 text-ok" aria-hidden />
          <p className="text-lg font-semibold">No hay movimientos pendientes de registro</p>
          <p className="text-sm text-muted">En el celular, toca <Mic className="inline h-4 w-4" aria-hidden /> <strong>Grabar</strong> en la barra de abajo y di el gasto; aparecerá aquí.</p>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted" data-total-pendientes>{pendientes.length === 1 ? "1 movimiento por registrar" : `${pendientes.length} movimientos por registrar`}</p>
          {pendientes.map((p) => <Tarjeta key={p.id} p={p} cuentas={cuentas} mostrarQuien={mostrarQuien} />)}
        </>
      )}

      {registrados.length > 0 && (
        <div className="pt-4">
          <button type="button" className="btn-ghost" onClick={() => setVerRegistrados((v) => !v)} aria-expanded={verRegistrados}>
            {verRegistrados ? "Ocultar" : "Ver"} los registrados recientemente ({registrados.length})
          </button>
          {verRegistrados && <div className="mt-3 space-y-3">{registrados.map((p) => <Tarjeta key={p.id} p={p} cuentas={cuentas} mostrarQuien={mostrarQuien} />)}</div>}
        </div>
      )}
    </div>
  );
}

function Tarjeta({ p, cuentas, mostrarQuien }: { p: Pendiente; cuentas: { cuenta_id: number; nombre: string }[]; mostrarQuien: boolean }) {
  const [texto, setTexto] = useState(p.transcripcion ?? "");
  const [guardado, setGuardado] = useState(p.transcripcion ?? "");
  const [cuenta, setCuenta] = useState("");
  // Propone la última cuenta usada (se lee ya en el navegador para no desfasar la página)
  useEffect(() => {
    const t = setTimeout(() => { try { setCuenta((c) => c || localStorage.getItem("sa-ultima-cuenta") || ""); } catch { /* sin almacenamiento */ } }, 0);
    return () => clearTimeout(t);
  }, []);
  const [confirmar, setConfirmar] = useState(false);
  const [error, setError] = useState<string | undefined>(p.estado === "pendiente" ? p.error ?? undefined : undefined);
  const [trabajando, iniciar] = useTransition();
  const pendiente = p.estado === "pendiente";

  const accion = (fn: () => Promise<{ error?: string; transcripcion?: string | null }>) => iniciar(async () => {
    setError(undefined);
    const r = await fn();
    if (r.error) setError(r.error);
    if (r.transcripcion !== undefined && r.transcripcion !== null) { setTexto(r.transcripcion); setGuardado(r.transcripcion); }
  });

  const guardarTexto = () => { if (texto !== guardado) { setGuardado(texto); accion(() => guardarTranscripcion(p.id, texto)); } };
  const cuentaValida = cuentas.some((c) => String(c.cuenta_id) === cuenta);

  return (
    <article className={`card p-4 sm:p-5 ${pendiente ? "" : "opacity-80"}`} data-pendiente={p.id}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold capitalize">{fechaHora(p.creado)}</p>
        <p className="text-sm text-muted">
          {p.duracion !== null && <>Duración {reloj(p.duracion)}</>}
          {mostrarQuien && p.quien && <> · {p.quien}</>}
        </p>
      </div>

      {p.audio ? (
        <audio controls preload="none" src={p.audio} className="mt-3 w-full" aria-label="Escuchar la grabación" />
      ) : (
        <p className="mt-3 text-sm text-muted">Sin grabación.</p>
      )}

      <label htmlFor={`t-${p.id}`} className="label mt-3">Transcripción</label>
      <textarea id={`t-${p.id}`} rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} onBlur={guardarTexto}
        className="input text-base" placeholder={p.error ? "No se pudo transcribir: escucha el audio o vuelve a intentarlo." : "Sin transcripción"} readOnly={!pendiente} />
      {error && <p role="alert" className="mt-1 text-sm text-warn">{error}</p>}

      {pendiente ? (
        <div className="mt-4 flex flex-wrap items-end gap-2">
          <div className="min-w-[14rem] flex-1">
            <label htmlFor={`c-${p.id}`} className="label">Registrar en la cuenta</label>
            <select id={`c-${p.id}`} value={cuentaValida ? cuenta : ""} onChange={(e) => setCuenta(e.target.value)} className="input">
              <option value="">— Elige la cuenta —</option>
              {cuentas.map((c) => <option key={c.cuenta_id} value={c.cuenta_id}>{c.nombre}</option>)}
            </select>
          </div>
          {cuentaValida ? (
            <Link href={`/transacciones/${cuenta}?nuevo=1&pendiente=${p.id}`} className="btn-primary" onClick={() => { guardarTexto(); try { localStorage.setItem("sa-ultima-cuenta", cuenta); } catch { /* sin almacenamiento */ } }}>
              <ClipboardPen className="h-4 w-4" aria-hidden /> Registrar
            </Link>
          ) : (
            <button type="button" className="btn-primary" disabled title="Primero elige la cuenta"><ClipboardPen className="h-4 w-4" aria-hidden /> Registrar</button>
          )}
          <button type="button" className="btn-secondary" onClick={() => accion(() => cambiarEstadoPendiente(p.id, "registrado"))} disabled={trabajando}
            title="Ya lo registraste por otro lado (por ejemplo, al importar el estado de cuenta)">
            <CheckCircle2 className="h-4 w-4" aria-hidden /> Ya está registrado
          </button>
          {(!p.transcripcion || p.error) && p.audio && (
            <button type="button" className="btn-ghost" onClick={() => accion(() => transcribirDeNuevo(p.id))} disabled={trabajando}>
              {trabajando ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RotateCcw className="h-4 w-4" aria-hidden />} Transcribir de nuevo
            </button>
          )}
          {confirmar ? (
            <span className="flex items-center gap-2">
              <span className="text-sm">¿Eliminar grabación?</span>
              <button type="button" className="btn-danger" onClick={() => accion(() => eliminarPendiente(p.id))} disabled={trabajando}>Sí, eliminar</button>
              <button type="button" className="btn-ghost" onClick={() => setConfirmar(false)}>No</button>
            </span>
          ) : (
            <button type="button" className="btn-ghost text-danger" onClick={() => setConfirmar(true)}><Trash2 className="h-4 w-4" aria-hidden /> Eliminar</button>
          )}
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <span className="text-ok">
            <CheckCircle2 className="mr-1 inline h-4 w-4" aria-hidden />
            {p.estado === "descartado" ? "Descartado" : "Registrado"}{p.registrado && <> el {fechaHora(p.registrado)}</>}
          </span>
          {p.movimiento && <Link className="text-primary underline" href={`/transacciones/${p.movimiento.cuenta_id}`}>Movimiento folio {p.movimiento.folio}</Link>}
          <button type="button" className="btn-ghost" onClick={() => accion(() => cambiarEstadoPendiente(p.id, "pendiente"))} disabled={trabajando}>
            <Undo2 className="h-4 w-4" aria-hidden /> Regresar a pendientes
          </button>
        </div>
      )}
    </article>
  );
}
