/**
 * Estado de una lectura de `useReading`, sin ambigüedad (24 nov 2026). Daniel, 09:20: la pestaña Ideas se quedó para
 * siempre en «Leyendo…». La pantalla decidía «leyendo» con `!data`, así que un pedido que FALLÓ (el Studio no contestó
 * a tiempo: en la app de escritorio los pedidos a 127.0.0.1:3300 comparten 6 conexiones y las terminales y el chat en
 * vivo las ocupan; el séptimo espera en cola hasta su tope) se veía igual que uno en vuelo, y nada lo volvía a pedir.
 * Aquí: «leyendo» solo mientras hay un pedido; un fallo es «error» con su motivo en palabras y se reintenta solo.
 * Puro (sin React) para poder probarlo.
 */
export type EstadoLectura = 'sin-dueno' | 'leyendo' | 'error' | 'lista'

export function estadoLectura({ conDueno, data, error, loading }: { conDueno: boolean; data: unknown; error: string | null; loading: boolean }): EstadoLectura {
  if (data != null) return 'lista'
  if (!conDueno) return 'sin-dueno'
  if (loading) return 'leyendo'
  return error ? 'error' : 'leyendo'
}

/** Espera antes del reintento n (0, 1, 2…): rápido al principio, luego cada minuto, sin rendirse. */
export const esperaReintento = (n: number) => [3_000, 10_000, 30_000][n] ?? 60_000

/** El motivo de un fallo de red en palabras del dueño (WebKit y Chromium nombran distinto el mismo tope). */
export function motivoLectura(error: string | null): string {
  const e = (error ?? '').trim()
  if (!e) return 'No se pudo leer.'
  if (/abort|timed? ?out|timeout/i.test(e)) return 'El Studio no contestó a tiempo.'
  if (/load failed|failed to fetch|network ?error|networkerror/i.test(e)) return 'Sin conexión con el Studio.'
  return e
}
