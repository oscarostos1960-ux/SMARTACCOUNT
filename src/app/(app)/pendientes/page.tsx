import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { obtenerPermisos } from "@/lib/auth";
import type { CuentaCorta } from "@/lib/transacciones";
import PendientesVista, { type Pendiente } from "./PendientesVista";

export const metadata: Metadata = { title: "Pendientes de registro" };
// Volver a transcribir una grabación puede tardar unos segundos
export const maxDuration = 120;

export default async function PendientesPage() {
  const permisos = await obtenerPermisos();
  const supabase = await createClient();
  const [pendR, regR, cuentasR, perfilesR] = await Promise.all([
    supabase.from("pendientes_registro").select("*").eq("estado", "pendiente").order("created_at", { ascending: false }).limit(200),
    supabase.from("pendientes_registro").select("*").neq("estado", "pendiente").order("registrado_en", { ascending: false, nullsFirst: false }).limit(20),
    supabase.from("v_saldos_cuentas").select("cuenta_id, nombre, moneda, activa").eq("activa", true).order("nombre"),
    supabase.from("perfiles").select("id, nombre"),
  ]);
  const filas = [...(pendR.data ?? []), ...(regR.data ?? [])];
  // Enlaces temporales (2 horas) para escuchar cada grabación
  const rutas = filas.map((p) => p.audio_ruta as string | null).filter((r): r is string => !!r);
  const { data: firmadas } = rutas.length ? await supabase.storage.from("audios").createSignedUrls(rutas, 2 * 60 * 60) : { data: [] };
  const url = new Map((firmadas ?? []).map((f) => [f.path, f.signedUrl]));
  const nombres = new Map((perfilesR.data ?? []).map((p) => [String(p.id), String(p.nombre ?? "")]));
  // Folio y cuenta del movimiento con que se registró
  const ids = filas.map((p) => p.transaccion_id as number | null).filter((x): x is number => !!x);
  const { data: movs } = ids.length ? await supabase.from("transacciones").select("id, folio, cuenta_id").in("id", ids) : { data: [] };
  const mov = new Map((movs ?? []).map((m) => [Number(m.id), { folio: Number(m.folio), cuenta_id: Number(m.cuenta_id) }]));

  const armar = (p: Record<string, unknown>): Pendiente => ({
    id: Number(p.id),
    creado: String(p.created_at),
    registrado: p.registrado_en ? String(p.registrado_en) : null,
    estado: p.estado as Pendiente["estado"],
    duracion: p.duracion_seg === null ? null : Number(p.duracion_seg),
    transcripcion: (p.transcripcion as string | null) ?? null,
    error: (p.error as string | null) ?? null,
    audio: p.audio_ruta ? url.get(String(p.audio_ruta)) ?? null : null,
    quien: nombres.get(String(p.usuario_id)) || null,
    movimiento: p.transaccion_id ? mov.get(Number(p.transaccion_id)) ?? null : null,
  });
  const cuentas = ((cuentasR.data ?? []) as CuentaCorta[]).filter((c) => permisos.puedeEditar(c.cuenta_id));
  const varios = new Set(filas.map((p) => String(p.usuario_id))).size > 1;

  return (
    <div className="mx-auto max-w-4xl">
      <header className="mb-6">
        <h1 className="text-3xl font-extrabold tracking-tight text-primary">Pendientes de registro</h1>
        <p className="mt-1 text-sm text-muted">Lo que grabaste con el botón “Grabar” del celular. Escucha o lee cada uno y regístralo con calma; al guardar el movimiento sale de esta lista.</p>
      </header>
      <PendientesVista
        pendientes={(pendR.data ?? []).map(armar)}
        registrados={(regR.data ?? []).map(armar)}
        cuentas={cuentas.map((c) => ({ cuenta_id: c.cuenta_id, nombre: c.nombre }))}
        mostrarQuien={varios}
      />
    </div>
  );
}
