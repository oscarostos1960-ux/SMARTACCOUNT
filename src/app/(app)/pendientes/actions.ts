"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { obtenerPermisos } from "@/lib/auth";
import { transcribirAudio } from "@/lib/transcribir";

type Resultado = { id?: number; transcripcion?: string | null; error?: string };

// Transcribe la grabación guardada y deja el texto (o el error) en el pendiente
async function transcribir(supabase: Awaited<ReturnType<typeof createClient>>, id: number, ruta: string): Promise<Resultado> {
  const { data: archivo, error: e1 } = await supabase.storage.from("audios").download(ruta);
  if (e1 || !archivo) {
    await supabase.from("pendientes_registro").update({ error: "No se pudo leer la grabación." }).eq("id", id);
    return { id, error: "La grabación se guardó, pero no se pudo leer para transcribirla." };
  }
  try {
    const texto = await transcribirAudio(new Uint8Array(await archivo.arrayBuffer()));
    await supabase.from("pendientes_registro").update({ transcripcion: texto || null, error: texto ? null : "No se distinguieron palabras." }).eq("id", id);
    return { id, transcripcion: texto || null, error: texto ? undefined : "La grabación se guardó, pero no se distinguieron palabras." };
  } catch (e) {
    const msg = e instanceof Error ? e.message.slice(0, 200) : "error desconocido";
    console.error("No se pudo transcribir el pendiente", id, msg);
    await supabase.from("pendientes_registro").update({ error: `No se pudo transcribir (${msg}).` }).eq("id", id);
    return { id, error: "La grabación se guardó, pero no se pudo transcribir. Podrás escucharla en Pendientes de registro." };
  }
}

// Después de subir el audio desde el celular: crea el pendiente y lo transcribe
export async function guardarPendiente(ruta: string, tipo: string, duracion: number): Promise<Resultado> {
  const permisos = await obtenerPermisos();
  if (!permisos.algunaEditable) return { error: "No tienes permiso para registrar movimientos." };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || !String(ruta).startsWith(`${user.id}/`) || ruta.includes("..")) return { error: "Grabación no válida." };
  const { data, error } = await supabase.from("pendientes_registro").insert({
    audio_ruta: ruta,
    audio_tipo: String(tipo || "").slice(0, 60) || null,
    duracion_seg: Number.isFinite(duracion) ? Math.max(0, Math.round(duracion)) : null,
  }).select("id").single();
  if (error || !data) return { error: `No se pudo guardar (${error?.message ?? "sin respuesta"}).` };
  const r = await transcribir(supabase, Number(data.id), ruta);
  revalidatePath("/pendientes");
  return r;
}

export async function transcribirDeNuevo(id: number): Promise<Resultado> {
  const supabase = await createClient();
  const { data } = await supabase.from("pendientes_registro").select("audio_ruta").eq("id", id).maybeSingle();
  if (!data?.audio_ruta) return { error: "No se encontró la grabación." };
  const r = await transcribir(supabase, id, String(data.audio_ruta));
  revalidatePath("/pendientes");
  return r;
}

export async function guardarTranscripcion(id: number, texto: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("pendientes_registro")
    .update({ transcripcion: String(texto ?? "").slice(0, 4000).trim() || null }).eq("id", id);
  revalidatePath("/pendientes");
  return error ? { error: error.message } : {};
}

export async function cambiarEstadoPendiente(id: number, estado: "pendiente" | "registrado" | "descartado") {
  if (!["pendiente", "registrado", "descartado"].includes(estado)) return { error: "Estado no válido." };
  const supabase = await createClient();
  const { error } = await supabase.from("pendientes_registro").update({
    estado,
    registrado_en: estado === "pendiente" ? null : new Date().toISOString(),
    ...(estado === "pendiente" ? { transaccion_id: null } : {}),
  }).eq("id", id);
  revalidatePath("/pendientes");
  revalidatePath("/", "layout");
  return error ? { error: error.message } : {};
}

export async function eliminarPendiente(id: number) {
  const supabase = await createClient();
  const { data } = await supabase.from("pendientes_registro").select("audio_ruta").eq("id", id).maybeSingle();
  if (!data) return { error: "No se encontró." };
  const { error } = await supabase.from("pendientes_registro").delete().eq("id", id);
  if (error) return { error: error.message };
  if (data.audio_ruta) await supabase.storage.from("audios").remove([String(data.audio_ruta)]);
  revalidatePath("/pendientes");
  revalidatePath("/", "layout");
  return {};
}
