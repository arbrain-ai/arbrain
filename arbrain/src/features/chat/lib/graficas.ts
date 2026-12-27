// Solo datos acotados. No se interpretan expresiones, opciones de librerías ni HTML.
export type Grafica =
  | { tipo: 'caravana'; p: number; q: number }
  | { tipo: 'grafica'; titulo: string; etiquetas: string[]; valores: number[] }

export function leerGrafica(tipo: string, fuente: string): Grafica | null {
  if (fuente.length > 8192 || !['caravana', 'grafica'].includes(tipo)) return null
  let datos
  try { datos = JSON.parse(fuente.trim() || '{}') } catch { return null }
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) return null
  const solo = (...claves: string[]) => Object.keys(datos).every(k => claves.includes(k))
  if (tipo === 'caravana') {
    const { p = 0.25, q = 0.4 } = datos
    return solo('p', 'q') && [p, q].every(x => Number.isFinite(x) && x >= 0 && x <= 1)
      ? { tipo, p, q } : null
  }
  const { titulo, etiquetas, valores } = datos
  const nombre = (x: unknown) => typeof x === 'string' && !!x.trim() && x.length <= 80
  if (!solo('titulo', 'etiquetas', 'valores') || !nombre(titulo) || !Array.isArray(etiquetas) ||
      !Array.isArray(valores) || valores.length < 2 || valores.length > 100 ||
      !valores.every(x => Number.isFinite(x) && Math.abs(x) <= 1e12) ||
      etiquetas.length !== valores.length || !etiquetas.every(nombre)) return null
  return { tipo: 'grafica', titulo, etiquetas, valores }
}

export const matriz = [[2, -3], [-1, 4]] as const
export const equilibrio = { p: 0.5, q: 0.7, valor: 0.5 }

export function caravana(p: number, q: number) {
  const [[a, b], [c, d]] = matriz
  const norte = q * a + (1 - q) * b, sur = q * c + (1 - q) * d
  const primera = p * a + (1 - p) * c, segunda = p * b + (1 - p) * d
  return { norte, sur, primera, segunda, pago: q * primera + (1 - q) * segunda,
    piso: Math.min(primera, segunda), techo: Math.max(norte, sur) }
}
