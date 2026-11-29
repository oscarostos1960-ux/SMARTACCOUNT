"use server";

import { createClient } from "@/lib/supabase/server";
import { obtenerPermisos } from "@/lib/auth";
import { cargarCatalogosMovimiento } from "@/lib/catalogos-movimiento";
import { buscarParecidos, interpretarDictado, type Interpretacion, type ItemCatalogo } from "@/lib/dictado";

// Interpreta lo dictado por voz contra los catálogos del espacio (cuentas donde puede capturar,
// proveedores y conceptos activos). No usa IA: es inmediato y no gasta crédito.
export async function interpretarVoz(texto: string): Promise<Interpretacion | { error: string }> {
  const limpio = String(texto ?? "").replace(/\s+/g, " ").trim().slice(0, 500);
  if (limpio.length < 2) return { error: "No se escuchó nada. Intenta de nuevo." };
  const permisos = await obtenerPermisos();
  if (!permisos.algunaEditable) return { error: "No tienes permiso para registrar movimientos." };
  const supabase = await createClient();
  const [cuentasR, catalogos] = await Promise.all([
    supabase.from("cuentas").select("id, nombre").eq("activa", true).order("nombre"),
    cargarCatalogosMovimiento(supabase),
  ]);
  const cuentas = (cuentasR.data ?? [])
    .filter((c) => permisos.puedeEditar(Number(c.id)))
    .map((c) => ({ valor: String(c.id), etiqueta: String(c.nombre) }));
  return interpretarDictado(limpio, {
    cuentas,
    proveedores: catalogos.proveedores.filter((x) => x.activo),
    conceptos: catalogos.conceptos.filter((x) => x.activo),
  });
}

// Para corregir lo dictado: busca en proveedores o conceptos activos lo que se parece a lo escrito
export async function buscarEnCatalogo(cual: "proveedor" | "concepto", texto: string): Promise<ItemCatalogo[]> {
  const limpio = String(texto ?? "").trim().slice(0, 120);
  if (limpio.length < 2) return [];
  const permisos = await obtenerPermisos();
  if (!permisos.algunaEditable) return [];
  const catalogos = await cargarCatalogosMovimiento(await createClient());
  const lista = (cual === "proveedor" ? catalogos.proveedores : catalogos.conceptos).filter((x) => x.activo);
  return buscarParecidos(limpio, lista);
}
