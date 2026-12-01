"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, Mic, Square, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { guardarPendiente } from "@/app/(app)/pendientes/actions";

// Graba un movimiento por voz y lo deja en "Pendientes de registro" con su transcripción.
// No intenta llenar la captura: se registra después, con calma, en la computadora.
type Fase = "pidiendo" | "grabando" | "guardando" | "listo" | "error";
const MAXIMO_SEG = 5 * 60;

function tipoGrabacion() {
  if (typeof MediaRecorder === "undefined") return "";
  return ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
}
const extension = (tipo: string) => (tipo.includes("mp4") ? "m4a" : tipo.includes("ogg") ? "ogg" : "webm");
const reloj = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export default function GrabarPendiente({ onCerrar }: { onCerrar: () => void }) {
  const [fase, setFase] = useState<Fase>("pidiendo");
  const [segundos, setSegundos] = useState(0);
  const [error, setError] = useState<string>();
  const [aviso, setAviso] = useState<string>();
  const [texto, setTexto] = useState<string | null>(null);
  const grabadora = useRef<MediaRecorder | null>(null);
  const flujo = useRef<MediaStream | null>(null);
  const partes = useRef<Blob[]>([]);
  const inicio = useRef(0);
  const cancelado = useRef(false);

  function soltarMicrofono() {
    flujo.current?.getTracks().forEach((t) => t.stop());
    flujo.current = null;
  }

  async function empezar() {
    setError(undefined); setAviso(undefined); setTexto(null); setSegundos(0);
    cancelado.current = false;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setFase("error"); setError("Este navegador no permite grabar audio. Abre Smart Account en Chrome."); return;
    }
    setFase("pidiendo");
    try {
      flujo.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      setFase("error"); setError("No hay permiso para usar el micrófono. Actívalo en los permisos del sitio (candado junto a la dirección) e intenta de nuevo."); return;
    }
    const tipo = tipoGrabacion();
    const g = new MediaRecorder(flujo.current, tipo ? { mimeType: tipo } : undefined);
    partes.current = [];
    g.ondataavailable = (e) => { if (e.data.size) partes.current.push(e.data); };
    g.onstop = () => { soltarMicrofono(); if (!cancelado.current) void guardar(g.mimeType || tipo); };
    g.onstart = () => { inicio.current = Date.now(); setFase("grabando"); };
    grabadora.current = g;
    g.start(1000);
  }

  function terminar() {
    if (grabadora.current?.state === "recording") grabadora.current.stop();
  }

  function cancelar() {
    cancelado.current = true;
    if (grabadora.current?.state === "recording") grabadora.current.stop();
    soltarMicrofono();
    onCerrar();
  }

  async function guardar(mime: string) {
    const duracion = (Date.now() - inicio.current) / 1000;
    const tipo = (mime || "audio/webm").split(";")[0];
    const audio = new Blob(partes.current, { type: tipo });
    if (duracion < 1 || audio.size < 1000) { setFase("error"); setError("La grabación quedó vacía. Habla después de que empiece el reloj y toca el botón rojo al terminar."); return; }
    setFase("guardando");
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setFase("error"); setError("Tu sesión terminó. Vuelve a entrar e intenta de nuevo."); return; }
    const ruta = `${user.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extension(tipo)}`;
    const { error: e } = await supabase.storage.from("audios").upload(ruta, audio, { contentType: tipo, upsert: false });
    if (e) { setFase("error"); setError(`No se pudo subir la grabación (${e.message}). Revisa tu conexión e intenta de nuevo.`); return; }
    const r = await guardarPendiente(ruta, tipo, duracion);
    if (!r.id) { setFase("error"); setError(r.error ?? "No se pudo guardar."); return; }
    setTexto(r.transcripcion ?? null);
    setAviso(r.error);
    setFase("listo");
  }

  // Al abrir, empieza a grabar de una vez
  useEffect(() => {
    const t = setTimeout(() => void empezar(), 0);
    return () => { clearTimeout(t); cancelado.current = true; if (grabadora.current?.state === "recording") grabadora.current.stop(); soltarMicrofono(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reloj de la grabación (y corte automático a los 5 minutos)
  useEffect(() => {
    if (fase !== "grabando") return;
    const t = setInterval(() => {
      const s = Math.floor((Date.now() - inicio.current) / 1000);
      setSegundos(s);
      if (s >= MAXIMO_SEG) terminar();
    }, 250);
    return () => clearInterval(t);
  }, [fase]);

  return (
    <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Grabar movimiento" data-grabar>
      <div className="absolute inset-0 bg-black/40" onClick={fase === "grabando" || fase === "guardando" ? undefined : onCerrar} />
      <div className="absolute inset-x-0 bottom-0 max-h-[92dvh] overflow-y-auto rounded-t-2xl bg-surface p-5 shadow-xl"
        style={{ paddingBottom: "calc(1.25rem + env(safe-area-inset-bottom))" }}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Grabar movimiento</h2>
          {fase !== "guardando" && (
            <button className="btn-ghost p-2" onClick={fase === "grabando" ? cancelar : onCerrar} aria-label="Cerrar"><X className="h-5 w-5" aria-hidden /></button>
          )}
        </div>

        {(fase === "pidiendo" || fase === "grabando") && (
          <div className="flex flex-col items-center gap-3 py-2 text-center">
            <p className="text-base text-muted">Di la cuenta, el importe, a quién y por qué.<br />Por ejemplo: <em>“Banorte cheques, 5,000 pesos a Liverpool por la sala de TV”</em>.</p>
            <button type="button" onClick={terminar} disabled={fase !== "grabando"} aria-label="Terminar y guardar"
              className={`flex h-24 w-24 items-center justify-center rounded-full text-white shadow-lg ${fase === "grabando" ? "animate-pulse bg-danger" : "bg-primary opacity-60"}`}>
              {fase === "grabando" ? <Square className="h-9 w-9 fill-current" aria-hidden /> : <Mic className="h-10 w-10" aria-hidden />}
            </button>
            <p className="num text-3xl font-semibold" aria-live="polite">{fase === "grabando" ? reloj(segundos) : "…"}</p>
            <p className="text-base">{fase === "grabando" ? "Grabando. Toca el botón rojo cuando termines." : "Preparando el micrófono…"}</p>
            {fase === "grabando" && <button type="button" className="btn-ghost" onClick={cancelar}>Cancelar sin guardar</button>}
          </div>
        )}

        {fase === "guardando" && (
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <Loader2 className="h-10 w-10 animate-spin text-primary" aria-hidden />
            <p className="text-lg">Guardando y transcribiendo…</p>
            <p className="text-sm text-muted">No cierres esta ventana.</p>
          </div>
        )}

        {fase === "listo" && (
          <div className="py-2">
            <p className="flex items-center gap-2 text-lg font-semibold text-ok"><CheckCircle2 className="h-6 w-6" aria-hidden /> Guardado en pendientes</p>
            {texto && (
              <div className="mt-3 rounded-xl border border-border bg-surface-2 p-3">
                <p className="text-sm text-muted">Transcripción</p>
                <p className="mt-1 text-lg">{texto}</p>
              </div>
            )}
            {aviso && <p className="mt-3 text-sm text-warn">{aviso}</p>}
            <p className="mt-3 text-sm text-muted">Lo registras después en <strong>Pendientes de registro</strong>, donde puedes escuchar el audio.</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" className="btn-primary justify-center py-3 text-base" onClick={() => void empezar()}><Mic className="h-5 w-5" aria-hidden /> Grabar otro</button>
              <button type="button" className="btn-secondary justify-center py-3 text-base" onClick={onCerrar}>Listo</button>
            </div>
            <Link href="/pendientes" onClick={onCerrar} className="mt-3 block text-center text-sm text-primary underline">Ver pendientes de registro</Link>
          </div>
        )}

        {fase === "error" && (
          <div className="py-2">
            <p role="alert" className="text-base text-danger">{error}</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" className="btn-primary justify-center py-3 text-base" onClick={() => void empezar()}><Mic className="h-5 w-5" aria-hidden /> Intentar de nuevo</button>
              <button type="button" className="btn-secondary justify-center py-3 text-base" onClick={onCerrar}>Cerrar</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
