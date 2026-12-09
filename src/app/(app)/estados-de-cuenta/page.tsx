import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, ExternalLink, FileText, ListChecks, AlertTriangle, Upload } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { dineroClave, fecha } from "@/lib/formato";
import SelectorCuenta from "./SelectorCuenta";

export const metadata: Metadata = { title: "Estados de cuenta" };

type Estado = {
  id: number; archivo_nombre: string; archivo_ruta: string; archivo_tipo: string; estado: string; banco: string | null;
  periodo_inicio: string | null; periodo_fin: string | null; saldo_inicial: number | null; saldo_final: number | null;
  movimientos_importados: number; created_at: string; archivo_huella: string | null;
};

const periodo = (e: Estado) => (e.periodo_inicio && e.periodo_fin ? `${fecha(e.periodo_inicio)} al ${fecha(e.periodo_fin)}` : null);

export default async function EstadosPage(props: PageProps<"/estados-de-cuenta">) {
  const sp = await props.searchParams;
  const supabase = await createClient();
  // Cuentas que tienen estados de cuenta guardados (importados o por importar)
  const [cuentasR, conteoR] = await Promise.all([
    supabase.from("v_saldos_cuentas").select("cuenta_id, nombre, moneda, activa, naturaleza").order("nombre"),
    supabase.from("importaciones").select("cuenta_id").in("estado", ["importado", "leido"]).not("cuenta_id", "is", null).limit(5000),
  ]);
  const cuantos = new Map<number, number>();
  for (const r of conteoR.data ?? []) cuantos.set(Number(r.cuenta_id), (cuantos.get(Number(r.cuenta_id)) ?? 0) + 1);
  const cuentas = ((cuentasR.data ?? []) as { cuenta_id: number; nombre: string; moneda: string; activa: boolean; naturaleza: string | null }[])
    .filter((c) => cuantos.has(Number(c.cuenta_id)));
  const pedida = Number(Array.isArray(sp.cuenta) ? sp.cuenta[0] : sp.cuenta);
  const cuenta = cuentas.find((c) => Number(c.cuenta_id) === pedida) ?? cuentas[0];

  let estados: Estado[] = [];
  const firmas = new Map<string, string>();
  const sistema = new Map<number, { saldo: number | null; movs: number }>();
  if (cuenta) {
    const [estR, concR] = await Promise.all([
      supabase.from("importaciones")
        .select("id, archivo_nombre, archivo_ruta, archivo_tipo, estado, banco, periodo_inicio, periodo_fin, saldo_inicial, saldo_final, movimientos_importados, created_at, archivo_huella")
        .eq("cuenta_id", cuenta.cuenta_id).in("estado", ["importado", "leido"])
        .order("periodo_fin", { ascending: false, nullsFirst: false }).order("created_at", { ascending: false }).limit(300),
      supabase.rpc("conciliacion_estados", { p_cuenta: cuenta.cuenta_id }),
    ]);
    // El mismo archivo importado en dos tandas se muestra una sola vez (con todos sus movimientos)
    const porArchivo = new Map<string, Estado>();
    for (const e of (estR.data ?? []) as Estado[]) {
      const clave = e.archivo_huella ? `${e.archivo_huella}|${e.estado}` : `id${e.id}`;
      const ya = porArchivo.get(clave);
      if (ya) ya.movimientos_importados += e.movimientos_importados;
      else porArchivo.set(clave, { ...e });
    }
    estados = [...porArchivo.values()];
    for (const r of (concR.data ?? []) as { importacion_id: number; saldo_sistema: number | null; movimientos_periodo: number }[]) {
      sistema.set(Number(r.importacion_id), { saldo: r.saldo_sistema === null ? null : Number(r.saldo_sistema), movs: Number(r.movimientos_periodo) });
    }
    // Enlaces temporales (1 hora) para abrir cada PDF
    const rutas = estados.map((e) => e.archivo_ruta);
    if (rutas.length) {
      const { data } = await supabase.storage.from("estados").createSignedUrls(rutas, 60 * 60);
      for (const f of data ?? []) if (f.path && f.signedUrl) firmas.set(f.path, f.signedUrl);
    }
  }
  const tarjeta = cuenta?.naturaleza === "credito";
  // En tarjetas la deuda está en negativo en Smart Account y en positivo en el estado de cuenta
  const enEstado = (s: number) => (tarjeta ? -s : s);
  const m = (n: number) => dineroClave(n, cuenta?.moneda ?? "MXN");

  return (
    <div className="mx-auto max-w-5xl">
      <header className="mb-6">
        <h1 className="text-3xl font-extrabold tracking-tight text-primary">Estados de cuenta</h1>
        <p className="mt-1 text-sm text-muted">Los PDF y XML que importaste, guardados por cuenta. Ábrelos para revisar y compara el saldo del banco con el de Smart Account.</p>
      </header>

      {!cuenta ? (
        <div className="card p-8 text-center">
          <FileText className="mx-auto h-10 w-10 text-muted" aria-hidden />
          <p className="mt-2 text-lg font-semibold">Todavía no hay estados de cuenta guardados</p>
          <p className="mt-1 text-sm text-muted">Se guardan aquí solos cuando los importas.</p>
          <Link href="/importar" className="btn-primary mt-4"><Upload className="h-4 w-4" aria-hidden /> Importar un estado de cuenta</Link>
        </div>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <SelectorCuenta actual={cuenta.cuenta_id} cuentas={cuentas.map((c) => ({ id: Number(c.cuenta_id), nombre: c.nombre, n: cuantos.get(Number(c.cuenta_id)) ?? 0 }))} />
            <Link href="/importar" className="btn-secondary"><Upload className="h-4 w-4" aria-hidden /> Importar otro</Link>
          </div>

          <ul className="space-y-3">
            {estados.map((e) => {
              const s = sistema.get(e.id);
              const saldoSA = s?.saldo === null || s?.saldo === undefined ? null : enEstado(s.saldo);
              const dif = saldoSA !== null && e.saldo_final !== null ? Math.round((saldoSA - Number(e.saldo_final)) * 100) / 100 : null;
              const url = firmas.get(e.archivo_ruta);
              const per = periodo(e);
              return (
                <li key={e.id} className="card p-4 sm:p-5" data-estado-cuenta={e.id}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-lg font-semibold">{per ?? "Sin periodo (consulta del banco)"}</p>
                      <p className="truncate text-sm text-muted">{[e.banco, e.archivo_nombre].filter(Boolean).join(" · ")}</p>
                    </div>
                    {e.estado === "leido" ? (
                      <span className="badge bg-warn-soft text-warn">Pendiente de importar</span>
                    ) : dif === null ? null : Math.abs(dif) < 0.01 ? (
                      <span className="badge bg-ok-soft text-ok"><CheckCircle2 className="mr-1 inline h-4 w-4" aria-hidden />Cuadra con Smart Account</span>
                    ) : (
                      <span className="badge bg-warn-soft text-warn"><AlertTriangle className="mr-1 inline h-4 w-4" aria-hidden />Diferencia {m(Math.abs(dif))}</span>
                    )}
                  </div>

                  {(e.saldo_inicial !== null || e.saldo_final !== null) && (
                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
                      <div><dt className="text-muted">Saldo anterior (banco)</dt><dd className="num font-medium">{e.saldo_inicial === null ? "—" : m(Number(e.saldo_inicial))}</dd></div>
                      <div><dt className="text-muted">Saldo al corte (banco)</dt><dd className="num font-medium">{e.saldo_final === null ? "—" : m(Number(e.saldo_final))}</dd></div>
                      <div><dt className="text-muted">Smart Account al corte</dt><dd className="num font-medium">{saldoSA === null ? "—" : m(saldoSA)}</dd></div>
                      <div><dt className="text-muted">Movimientos</dt><dd className="font-medium">{e.movimientos_importados} importados{s ? ` · ${s.movs} en el periodo` : ""}</dd></div>
                    </dl>
                  )}
                  {dif !== null && Math.abs(dif) >= 0.01 && e.estado === "importado" && (
                    <p className="mt-2 text-sm text-muted">
                      Revisa los movimientos del periodo: puede faltar alguno, haber uno duplicado o capturado en otra cuenta.
                      {" Un movimiento capturado a mano el día del corte a veces el banco lo cobra hasta el estado siguiente."}
                    </p>
                  )}

                  <div className="mt-4 flex flex-wrap gap-2">
                    {url ? (
                      <a href={url} target="_blank" rel="noopener noreferrer" className="btn-primary"><ExternalLink className="h-4 w-4" aria-hidden /> Ver {e.archivo_tipo === "xml" ? "XML" : "PDF"}</a>
                    ) : <span className="text-sm text-muted">No se encontró el archivo.</span>}
                    {e.periodo_inicio && e.periodo_fin && (
                      <Link href={`/transacciones/${cuenta.cuenta_id}?desde=${e.periodo_inicio}&hasta=${e.periodo_fin}`} className="btn-secondary">
                        <ListChecks className="h-4 w-4" aria-hidden /> Movimientos del periodo
                      </Link>
                    )}
                    {e.estado === "leido" && <Link href="/importar" className="btn-secondary"><Upload className="h-4 w-4" aria-hidden /> Terminar de importar</Link>}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
