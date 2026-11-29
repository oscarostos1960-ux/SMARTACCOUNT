// Interpreta un movimiento dictado por voz, por ejemplo:
//   "Cargar a la cuenta de Banorte Cheques, cargo $5,000, Liverpool, sala de tv"
// Busca la cuenta, el proveedor y el concepto en los catálogos (sin IA: es inmediato y no gasta crédito).
// Las palabras clave son opcionales: "cuenta", "cargo"/"abono", "proveedor"/"a favor de", "concepto".

export type ItemCatalogo = { valor: string; etiqueta: string };
export type Coincidencia = { valor: string | null; etiqueta: string | null; dicho: string };
export type Interpretacion = {
  texto: string;
  cuenta: Coincidencia | null;
  tipo: "cargo" | "abono";
  monto: string | null;
  proveedor: Coincidencia | null;
  concepto: Coincidencia | null;
};

const ARTICULOS = new Set(["de", "del", "la", "el", "los", "las", "y", "a", "al", "en", "por", "para"]);
const VACIAS = new Set(["de", "del", "la", "el", "los", "las", "y", "a", "al", "en", "con", "por", "para", "un", "una", "e", "o", "sa", "cv", "s", "c", "v", "rl", "sab", "pesos", "peso", "mxn", "lo", "le", "que", "es", "su", "mi"]);

export function normalizar(s: string) {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9ñ]+/g, " ").trim();
}

// Equivalencias: como se dice ↔ como suele estar escrito en el catálogo
const EQUIVALENCIAS: Record<string, string> = {
  cheques: "ch", cheque: "ch", chequera: "ch", credito: "tc", tdc: "tc", debito: "td",
  television: "tv", tele: "tv", banamex: "banamex", citibanamex: "banamex", scotiabank: "scotia", bancomer: "bbva",
};
const tokens = (s: string) => {
  const t = normalizar(s).replace(/\btarjeta de credito\b/g, "tc").split(" ").filter(Boolean);
  return t.map((x) => EQUIVALENCIAS[x] ?? x);
};
const significativas = (t: string[]) => t.filter((x) => !VACIAS.has(x));

function distancia(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

// ¿Dos palabras son "la misma" aunque el dictado la haya escrito un poco distinto?
function parecidas(a: string, b: string) {
  if (a === b) return true;
  if (/\d/.test(a) || /\d/.test(b)) return a === b;
  const corta = a.length < b.length ? a : b, larga = a.length < b.length ? b : a;
  if (corta.length >= 4 && larga.startsWith(corta)) return true;
  if (corta.length >= 5) return distancia(a, b) <= (corta.length >= 8 ? 2 : 1);
  return false;
}

// Qué tanto se parece lo dicho a un elemento del catálogo (0 a 1)
export function parecido(dicho: string[], item: string[]) {
  if (!dicho.length || !item.length) return 0;
  if (dicho.join("") === item.join("")) return 1;
  // Escrito junto, sin artículos: "sala de tv" = "SALA DE T.V."
  const junto = (t: string[]) => t.filter((x) => !ARTICULOS.has(x)).join("");
  if (junto(dicho) && junto(dicho) === junto(item)) return 0.99;
  const d = significativas(dicho), it = significativas(item);
  if (!d.length || !it.length) return 0;
  const usadas = new Set<number>();
  let iguales = 0;
  for (const x of it) {
    const k = d.findIndex((y, i) => !usadas.has(i) && parecidas(x, y));
    if (k >= 0) { usadas.add(k); iguales++; }
  }
  if (!iguales) return 0;
  const precision = iguales / d.length, cobertura = iguales / it.length;
  return (2 * precision * cobertura) / (precision + cobertura);
}

type Preparado = ItemCatalogo & { t: string[] };
const preparar = (lista: ItemCatalogo[]): Preparado[] => lista.map((x) => ({ ...x, t: tokens(x.etiqueta) }));

// Búsqueda para corregir: los elementos que más se parecen a lo escrito (contiene, empieza con, o parecido)
export function buscarParecidos(texto: string, lista: ItemCatalogo[], cuantos = 8): ItemCatalogo[] {
  const t = tokens(texto), plano = normalizar(texto);
  if (!plano) return [];
  return preparar(lista)
    .map((x) => {
      const n = normalizar(x.etiqueta);
      const p = n === plano ? 1 : n.startsWith(plano) ? 0.97 : n.includes(plano) ? 0.93
        : Math.max(parecido(t, x.t), significativas(t).some((w) => w.length >= 3 && n.includes(w)) ? 0.5 : 0);
      return { x, p };
    })
    .filter((r) => r.p >= 0.34)
    .sort((a, b) => b.p - a.p || a.x.etiqueta.length - b.x.etiqueta.length)
    .slice(0, cuantos)
    .map((r) => ({ valor: r.x.valor, etiqueta: r.x.etiqueta }));
}

function mejor(dicho: string[], lista: Preparado[]) {
  let res: { item: Preparado; p: number } | null = null;
  for (const item of lista) {
    const p = parecido(dicho, item.t);
    if (p > (res?.p ?? 0) || (res && p === res.p && item.t.length < res.item.t.length)) res = { item, p };
  }
  return res;
}

// ---------- Importe: "$5,000", "5000", "5 mil", "cinco mil quinientos" ----------
const UNIDADES: Record<string, number> = {
  cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19,
  veinte: 20, veintiun: 21, veintiuno: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26,
  veintisiete: 27, veintiocho: 28, veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70,
  ochenta: 80, noventa: 90, cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300, trescientas: 300,
  cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500, seiscientos: 600, seiscientas: 600,
  setecientos: 700, setecientas: 700, ochocientos: 800, ochocientas: 800, novecientos: 900, novecientas: 900,
};

// Junta palabras de número seguidas ("cinco mil quinientos") y las vuelve cifra ("5500")
function numerosEnLetra(t: string[]) {
  const out: string[] = [];
  let i = 0;
  while (i < t.length) {
    const esNum = (x: string) => x in UNIDADES || x === "mil" || x === "millon" || x === "millones" || /^\d+$/.test(x);
    if (!esNum(t[i]) || (t[i] === "y")) { out.push(t[i]); i++; continue; }
    let total = 0, actual = 0, j = i, alguno = false;
    while (j < t.length && (esNum(t[j]) || (t[j] === "y" && alguno && j + 1 < t.length && t[j + 1] in UNIDADES))) {
      const x = t[j];
      if (x === "y") { j++; continue; }
      alguno = true;
      if (/^\d+$/.test(x)) actual += Number(x);
      else if (x === "mil") { actual = (actual || 1) * 1000; total += actual; actual = 0; }
      else if (x === "millon" || x === "millones") { actual = (actual || 1) * 1_000_000; total += actual; actual = 0; }
      else actual += UNIDADES[x];
      j++;
    }
    out.push(String(total + actual));
    i = j;
  }
  return out;
}

const PALABRAS_CARGO = ["cargo", "cargar", "carga", "cargale", "cargue", "gasto", "pago", "pague", "retiro", "compra"];
const PALABRAS_ABONO = ["abono", "abonar", "abona", "abonale", "deposito", "depositar", "ingreso", "entrada", "cobro", "cobre", "reembolso", "devolucion"];

export function interpretarDictado(
  texto: string,
  catalogos: { cuentas: ItemCatalogo[]; proveedores: ItemCatalogo[]; conceptos: ItemCatalogo[] },
): Interpretacion {
  const res: Interpretacion = { texto, cuenta: null, tipo: "cargo", monto: null, proveedor: null, concepto: null };

  // 1) Importe en cifra, antes de normalizar ("$5,000.50" → 5000.50; "5 000" → 5000)
  let crudo = texto.replace(/(\d)[,\s](?=\d{3}\b)/g, "$1");
  const mDec = crudo.match(/\$?\s*(\d+(?:\.\d{1,2})?)\s*(mil\b)?/i);
  let monto: number | null = null;
  if (mDec) {
    monto = Number(mDec[1]) * (mDec[2] ? 1000 : 1);
    crudo = crudo.replace(mDec[0], " ");
  }

  // 2) Palabras, con los números en letra convertidos a cifra
  let t = numerosEnLetra(tokens(crudo));
  if (monto === null) {
    const k = t.findIndex((x) => /^\d+$/.test(x) && Number(x) > 0);
    if (k >= 0) { monto = Number(t[k]); t.splice(k, 1); }
  }
  if (monto !== null && monto > 0) res.monto = String(Math.round(monto * 100) / 100);

  // 3) Cargo o abono
  if (t.some((x) => PALABRAS_ABONO.includes(x))) res.tipo = "abono";
  t = t.filter((x) => !PALABRAS_CARGO.includes(x) && !PALABRAS_ABONO.includes(x) && x !== "pesos" && x !== "peso");

  // 4) Partes marcadas con palabra clave: "cuenta ...", "proveedor ...", "concepto ..."
  const claves: Record<string, "cuenta" | "proveedor" | "concepto"> = {
    cuenta: "cuenta", tarjeta: "cuenta", proveedor: "proveedor", beneficiario: "proveedor", favor: "proveedor", concepto: "concepto",
  };
  const partes: Record<string, string[]> = {};
  const libres: string[][] = [[]];
  let actual: string | null = null;
  for (const x of t) {
    if (claves[x] && !(x === "tarjeta" && actual === "cuenta")) {
      actual = claves[x];
      partes[actual] = [];
      continue;
    }
    if (actual) partes[actual].push(x);
    else libres[libres.length - 1].push(x);
  }
  // Lo que viene después de una parte marcada y que no le corresponde se reparte abajo
  const cuentas = preparar(catalogos.cuentas), proveedores = preparar(catalogos.proveedores), conceptos = preparar(catalogos.conceptos);

  // 5) Cuenta: la parte marcada o, si no, el mejor tramo del texto
  let resto = [...libres.flat()];
  if (partes.cuenta) {
    // La parte de "cuenta" puede traer también el proveedor y el concepto si no se marcaron: se toma el mejor tramo inicial
    const pc = partes.cuenta;
    let elegido: { item: Preparado; p: number; n: number } | null = null;
    for (let n = 1; n <= Math.min(pc.length, 6); n++) {
      const m = mejor(pc.slice(0, n), cuentas);
      if (m && m.p >= 0.5 && (!elegido || m.p > elegido.p + 0.001)) elegido = { ...m, n };
    }
    if (elegido) {
      res.cuenta = { valor: elegido.item.valor, etiqueta: elegido.item.etiqueta, dicho: pc.slice(0, elegido.n).join(" ") };
      resto = [...pc.slice(elegido.n), ...resto];
    } else {
      res.cuenta = { valor: null, etiqueta: null, dicho: pc.join(" ") };
    }
  } else {
    let elegido: { item: Preparado; p: number; i: number; n: number } | null = null;
    for (let i = 0; i < resto.length; i++)
      for (let n = 1; n <= Math.min(5, resto.length - i); n++) {
        const m = mejor(resto.slice(i, i + n), cuentas);
        if (m && m.p >= 0.8 && (!elegido || m.p > elegido.p + 0.001)) elegido = { ...m, i, n };
      }
    if (elegido) {
      res.cuenta = { valor: elegido.item.valor, etiqueta: elegido.item.etiqueta, dicho: resto.slice(elegido.i, elegido.i + elegido.n).join(" ") };
      resto = [...resto.slice(0, elegido.i), ...resto.slice(elegido.i + elegido.n)];
    }
  }

  // 6) Proveedor y concepto
  const encontrar = (dicho: string[], lista: Preparado[], minimo = 0.6): Coincidencia | null => {
    if (!significativas(dicho).length) return null;
    const m = mejor(dicho, lista);
    return m && m.p >= minimo
      ? { valor: m.item.valor, etiqueta: m.item.etiqueta, dicho: dicho.join(" ") }
      : { valor: null, etiqueta: null, dicho: dicho.join(" ") };
  };
  if (partes.proveedor) res.proveedor = encontrar(partes.proveedor, proveedores);
  if (partes.concepto) res.concepto = encontrar(partes.concepto, conceptos);

  // Se quitan palabras sueltas al inicio y al final que no aportan ("a la", "de", "por")
  while (resto.length && VACIAS.has(resto[0])) resto.shift();
  while (resto.length && VACIAS.has(resto[resto.length - 1])) resto.pop();

  if (resto.length) {
    if (!res.proveedor && !res.concepto) {
      // Se prueba cada forma de partir lo que sobra en "proveedor | concepto" y se queda la que mejor coincide
      let mejorCorte = { p: -1, i: resto.length, prov: null as Coincidencia | null, conc: null as Coincidencia | null };
      for (let i = 0; i <= resto.length; i++) {
        const izq = resto.slice(0, i), der = resto.slice(i);
        const mp = izq.length ? mejor(izq, proveedores) : null;
        const mc = der.length ? mejor(der, conceptos) : null;
        const pp = mp && mp.p >= 0.6 ? mp.p : 0, pcon = mc && mc.p >= 0.6 ? mc.p : 0;
        const p = pp + pcon;
        if (p > mejorCorte.p + 0.001) {
          mejorCorte = {
            p, i,
            prov: izq.length ? (pp ? { valor: mp!.item.valor, etiqueta: mp!.item.etiqueta, dicho: izq.join(" ") } : null) : null,
            conc: der.length ? (pcon ? { valor: mc!.item.valor, etiqueta: mc!.item.etiqueta, dicho: der.join(" ") } : null) : null,
          };
        }
      }
      const i = mejorCorte.i;
      const izq = resto.slice(0, i), der = resto.slice(i);
      if (mejorCorte.p <= 0) {
        // Nada coincide: la primera palabra es el proveedor y lo demás el concepto
        res.proveedor = { valor: null, etiqueta: null, dicho: resto.slice(0, 1).join(" ") };
        if (resto.length > 1) res.concepto = { valor: null, etiqueta: null, dicho: resto.slice(1).join(" ") };
      } else {
        res.proveedor = mejorCorte.prov ?? (izq.length ? { valor: null, etiqueta: null, dicho: izq.join(" ") } : null);
        res.concepto = mejorCorte.conc ?? (der.length ? { valor: null, etiqueta: null, dicho: der.join(" ") } : null);
      }
    } else if (!res.proveedor) {
      res.proveedor = encontrar(resto, proveedores);
    } else if (!res.concepto) {
      res.concepto = encontrar(resto, conceptos);
    }
  }
  return res;
}
