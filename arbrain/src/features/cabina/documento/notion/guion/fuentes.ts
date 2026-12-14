/**
 * Lo que el guion cita de fuera (fase 4, 7 dic 2026): frases textuales del diario y de las estrellas, y datos del BI.
 * Puro: lo usan `GET /api/cabina/guion/cita` y `/dato`, y lo prueba tests/cabina/documento-notion-fase34.test.ts.
 * Regla: nunca parafrasear ni inventar. Una cita es la oración completa, con sus palabras; un dato sin fuente es «sin dato».
 */

/**
 * La oración de `linea` que contiene `q` (sin distinguir mayúsculas ni acentos), textual. Una línea corta (≤ 280) se da
 * entera; una larga, solo su oración. Se quitan solo los marcadores de bloque (`- `, `> `, `1. `), nunca palabras.
 */
export function fraseCon(linea: string, q: string): string | null {
  const l = linea.replace(/^\s*(?:>\s*)*(?:[-*+]\s+|\d+[.)]\s+)?(?:\[[ xX]\]\s+)?/, '').trimEnd()
  const plano = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  // Quitar acentos con NFD cambia longitudes: se busca carácter a carácter sobre una versión alineada.
  const alineado = [...l].map(c => plano(c) || c)
  const texto = alineado.join('')
  const i = texto.indexOf(plano(q))
  if (i < 0 || !q.trim()) return null
  if (l.length <= 280) return l.trim()
  // Índice de carácter → índice en el arreglo alineado.
  let pos = 0, k = 0
  while (k < alineado.length && pos + alineado[k].length <= i) { pos += alineado[k].length; k++ }
  const chars = [...l]
  let a = k, b = k
  while (a > 0 && !/[.!?…]/.test(chars[a - 1])) a--
  while (b < chars.length && !/[.!?…]/.test(chars[b])) b++
  while (b < chars.length && /[.!?…»"”)]/.test(chars[b])) b++
  return chars.slice(a, b).join('').trim()
}

/** Fecha de una fuente: la del nombre (AAAA-MM-DD o AAAAMMDD) o null. */
export function fechaDeRuta(ruta: string): string | null {
  const n = ruta.split('/').pop() ?? ruta
  const m = /(20\d{2})-?(\d{2})-?(\d{2})/.exec(n)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null
}

type Punto = { fecha: string; valor: number | null }
type DatosBI =
  | { forma: 'serie'; puntos: Punto[] }
  | { forma: 'barras'; barras: { valor: number }[]; resto?: { valor: number }; total?: number }
  | { forma: 'embudo'; pasos: unknown[] }

/**
 * Una respuesta del BI → un solo número para el guion. Serie: la suma de la ventana si se acumula; si es un saldo o un
 * promedio (`acumulable` false), el último día medido. Barras: su total. Embudo: no se reduce a un número (null).
 * Sin días medidos → null («sin dato»), nunca 0.
 */
export function valorDeDatos(datos: DatosBI, ventana: number, acumulable: boolean): { valor: number; como: 'total' | 'ultimo'; hasta?: string } | null {
  if (datos.forma === 'serie') {
    const vis = datos.puntos.slice(Math.max(0, datos.puntos.length - ventana)).filter(p => p.valor !== null && Number.isFinite(p.valor)) as { fecha: string; valor: number }[]
    if (!vis.length) return null
    const ult = vis[vis.length - 1]
    return acumulable ? { valor: vis.reduce((s, p) => s + p.valor, 0), como: 'total', hasta: ult.fecha } : { valor: ult.valor, como: 'ultimo', hasta: ult.fecha }
  }
  if (datos.forma === 'barras') {
    if (!datos.barras.length && !datos.resto) return null
    const total = datos.total ?? datos.barras.reduce((s, b) => s + b.valor, 0) + (datos.resto?.valor ?? 0)
    return Number.isFinite(total) ? { valor: total, como: 'total' } : null
  }
  return null
}
