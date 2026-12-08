"use client";

import { useRouter } from "next/navigation";

// Cambia la cuenta cuyos estados de cuenta se muestran
export default function SelectorCuenta({ actual, cuentas }: { actual: number; cuentas: { id: number; nombre: string; n: number }[] }) {
  const router = useRouter();
  return (
    <div className="min-w-[16rem]">
      <label htmlFor="estados-cuenta" className="label">Cuenta</label>
      <select id="estados-cuenta" className="input text-base" value={actual} onChange={(e) => router.push(`/estados-de-cuenta?cuenta=${e.target.value}`)}>
        {cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre} ({c.n})</option>)}
      </select>
    </div>
  );
}
