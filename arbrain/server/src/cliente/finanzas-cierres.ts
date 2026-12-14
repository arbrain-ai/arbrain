/**
 * Los cierres del mes del alumno (26 nov 2026), una sola regla para la web y el daemon: la sección Finanzas
 * (`arbrain/src/features/finanzas-alumno/modelo.ts` la reexporta) y la rutina «Tus finanzas del mes»
 * (`finanzas-rutina.ts`) leen igual `.claude/memory/project/mi-rumbo/finanzas/AAAA-MM.md`, con el formato de la
 * habilidad finance-os (references/metodo.md › «El cierre del mes»). Lo que el archivo no dice queda en null: nunca se
 * estima. Sin impuestos ni «te queda»: Finanzas es un espejo.
 *
 * Sin imports: la web la toma tal cual.
 */

/** La carpeta única: la misma de Rumbo, de la habilidad Finanzas y de esta sección. Relativa al cerebro. */
export const CARPETA_FINANZAS = '.claude/memory/project/mi-rumbo/finanzas'
export const CARPETA_ESTADOS = `${CARPETA_FINANZAS}/estados`
/** Donde la habilidad dejaba los cierres hasta el 26 nov 2026: se leen si el mes no existe en la carpeta nueva. */
export const CARPETA_ANTERIOR = '.claude/memory/project/finanzas/reportes'
/** La rutina «De Arbrain» del día 1 (server/src/cliente/rutinas-precargadas.ts). */
export const ID_RUTINA_FINANZAS = 'arbrain-finanzas-mes'
export const GITIGNORE_ESTADOS = '# Tus estados de cuenta: solo en esta computadora, nunca en el repositorio.\n*\n!.gitignore\n'

/** Estados de cuenta que se aceptan: PDF y CSV (y las hojas que algunos bancos dan). */
export const EXTENSIONES_ESTADO = ['pdf', 'csv', 'xlsx', 'xls', 'txt'] as const
export const MAX_ESTADO_BYTES = 25 * 1024 * 1024

export const ARCHIVO_MES = /^(\d{4})-(0[1-9]|1[0-2])\.md$/

export interface Renglon { concepto: string; monto: number | null }

export interface MesFinanzas {
  /** AAAA-MM */
  mes: string
  titulo: string
  entro: number | null
  salio: number | null
  /** entró − salió: el que escribe el archivo; si no lo escribe y hay los dos totales, la resta. */
  espacio: number | null
  moneda: string | null
  entradas: Renglon[]
  salidas: Renglon[]
  decision: string[]
  tanteo: string | null
  /** `anterior`: salió de la carpeta de antes (`project/finanzas/reportes/`). */
  origen: 'rumbo' | 'anterior'
}

export interface EstadoSubido { nombre: string; bytes: number; subido: number }

export interface RutinaFinanzas { existe: boolean; activa: boolean; proxima: number | null }


// ── Montos ────────────────────────────────────────────────────────────────────────────────────────────────────────

const MONEDA = /\b(MXN|USD|EUR|COP|ARS|CLP|PEN|GTQ|DOP|BOB|UYU|PYG|CRC|HNL|NIO|VES|CAD|GBP)\b/i

/**
 * El primer monto de un texto: `$32,500`, `32500 MXN`, `-$1,200.50`, `$ 9 000`. Coma o espacio de miles y punto
 * decimal (México); también `32.500,50`. Un texto sin número («sin dato», «pendiente») da null. Puro.
 */
export function parsearMonto(texto: string): number | null {
  const t = texto.replace(/[\u2212\u2013]/g, '-')
  const m = /(-)?\s*\$?\s*(\d{1,3}(?:[ ,\u00a0]\d{3})+(?:\.\d{1,2})?|\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?!\d)/.exec(t)
  if (!m) return null
  const crudo = m[2]
  let n: string
  if (/^\d{1,3}(?:[ ,\u00a0]\d{3})+(?:\.\d{1,2})?$/.test(crudo)) n = crudo.replace(/[ ,\u00a0]/g, '')
  else if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(crudo)) n = crudo.replace(/\./g, '').replace(',', '.')
  else n = crudo.replace(',', '.')
  const v = Number(n)
  if (!Number.isFinite(v)) return null
  return m[1] ? -v : v
}

export const monedaDe = (texto: string): string | null => MONEDA.exec(texto)?.[1]?.toUpperCase() ?? null

// ── El archivo del mes ────────────────────────────────────────────────────────────────────────────────────────────

const sinMarcas = (s: string) => s.replace(/\*\*|`/g, '').trim()

/** Las secciones `## Título` de un markdown, en minúsculas y sin acentos. */
function secciones(md: string): Map<string, string[]> {
  const out = new Map<string, string[]>()
  let actual = ''
  for (const linea of md.split(/\r?\n/)) {
    const h = /^##\s+(.+?)\s*$/.exec(linea)
    if (h) { actual = h[1].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); out.set(actual, []); continue }
    if (actual) out.get(actual)!.push(linea)
  }
  return out
}

const seccion = (s: Map<string, string[]>, ...nombres: string[]) => {
  for (const [k, v] of s) if (nombres.some(n => k.startsWith(n))) return v
  return []
}

/** Los renglones `- concepto: monto` de una sección; una línea de plantilla con «·» trae varios. Sin las transferencias. */
function renglones(lineas: string[]): Renglon[] {
  const out: Renglon[] = []
  for (const l of lineas) {
    const b = /^\s*[-*]\s+(.+)$/.exec(l)
    if (!b) continue
    const cuerpo = sinMarcas(b[1])
    // «(pago a la tarjeta … = transferencia, no gasto)» no es una salida: es dinero que se mueve entre tus cuentas.
    if (cuerpo.startsWith('(') || /transferencia/i.test(cuerpo)) continue
    for (const parte of cuerpo.split(/\s+·\s+/)) {
      // Un hueco de la plantilla («renta ______») no es un renglón.
      if (parte.includes('__')) continue
      const m = /^(.*?)(?:\s*[:=]\s*|\s+)([-\u2212]?\s*\$?\s*[\d][\d.,\s ]*(?:\s*[A-Z]{3})?)\s*$/.exec(parte.trim())
      if (m && m[1].trim()) out.push({ concepto: m[1].replace(/[:\s]+$/, '').trim(), monto: parsearMonto(m[2]) })
      else if (parte.trim()) out.push({ concepto: parte.replace(/:\s*$/, '').trim(), monto: null })
    }
  }
  return out
}

function totalDe(md: string, re: RegExp): { n: number | null; moneda: string | null } | null {
  const m = re.exec(md)
  if (!m) return null
  const valor = sinMarcas(m[1]).split('(')[0]
  return { n: parsearMonto(valor), moneda: monedaDe(valor) }
}

/** Lee un cierre del mes. Lo que el archivo no dice queda en null: nunca se estima. Puro. */
export function leerMes(mes: string, md: string, origen: MesFinanzas['origen'] = 'rumbo'): MesFinanzas {
  const s = secciones(md)
  const titulo = sinMarcas(/^#\s+(.+)$/m.exec(md)?.[1] ?? '')
  const entro = totalDe(md, /total\s+(?:de\s+)?(?:lo\s+que\s+)?entr[oó]\s*[:=]\s*([^\n]+)/i)
  const salio = totalDe(md, /total\s+(?:de\s+)?(?:lo\s+que\s+)?sali[oó]\s*[:=]\s*([^\n]+)/i)
  const resta = totalDe(md, /entr[oó]\s*[-−–]\s*sali[oó]\s*=\s*([^\n]+)/i)
  const moneda = entro?.moneda ?? salio?.moneda ?? resta?.moneda ?? null
  const e = entro?.n ?? null, sa = salio?.n ?? null
  const espacio = resta?.n ?? (e !== null && sa !== null ? Math.round((e - sa) * 100) / 100 : null)
  const tanteo = /tanteo(?:\s+previo)?\s*:\s*«([^»]+)»/i.exec(md)?.[1]?.trim() ?? null
  const decision = seccion(s, 'mi decision', 'decision')
    .map(l => /^\s*[-*]\s+(.+)$/.exec(l)?.[1]).filter((x): x is string => !!x).map(sinMarcas).filter(x => x && !/^_+$/.test(x))
  return {
    mes, titulo, entro: e, salio: sa, espacio, moneda,
    entradas: renglones(seccion(s, 'entro', 'lo que entro', 'ingresos')),
    salidas: renglones(seccion(s, 'salio', 'lo que salio', 'gastos')),
    decision, tanteo, origen,
  }
}

/** Los meses, del más nuevo al más viejo; si un mes existe en las dos carpetas, manda el de la carpeta de Rumbo. Puro. */
export function juntarMeses(nuevos: MesFinanzas[], anteriores: MesFinanzas[]): MesFinanzas[] {
  const por = new Map<string, MesFinanzas>()
  for (const m of anteriores) por.set(m.mes, m)
  for (const m of nuevos) por.set(m.mes, m)
  return [...por.values()].sort((a, b) => b.mes.localeCompare(a.mes))
}

/** Cómo cambió el espacio contra el mes anterior: solo si los dos lo tienen. Puro. */
export function cambioEspacio(meses: MesFinanzas[], i: number): number | null {
  const a = meses[i]?.espacio, b = meses[i + 1]?.espacio
  return a === null || a === undefined || b === null || b === undefined ? null : Math.round((a - b) * 100) / 100
}

/** El mes que toca cerrar hoy: el anterior al de `hoy` (AAAA-MM-DD). Puro. */
export function mesPorCerrar(hoy: string): string {
  const [a, m] = hoy.split('-').map(Number)
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`
}

/** Un nombre de archivo que se puede guardar tal cual: sin rutas, sin caracteres raros, con su extensión. Puro. */
export function nombreEstadoSeguro(nombre: string): string | null {
  const base = nombre.split(/[\\/]/).pop() ?? ''
  const punto = base.lastIndexOf('.')
  if (punto <= 0) return null
  const ext = base.slice(punto + 1).toLowerCase()
  if (!(EXTENSIONES_ESTADO as readonly string[]).includes(ext)) return null
  const raiz = base.slice(0, punto).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80)
  return `${raiz || 'estado'}.${ext}`
}

