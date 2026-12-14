/**
 * Finanzas del alumno en disco (26 nov 2026): lee los cierres de su cerebro y guarda los estados de cuenta que sube.
 * Solo dentro de `<cerebro>/.claude/memory/project/mi-rumbo/finanzas/` (y, para leer, la carpeta de antes). Nunca pisa
 * ni borra un archivo: un estado con el mismo nombre se guarda con `-2`, `-3`…
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ARCHIVO_MES, CARPETA_ANTERIOR, CARPETA_ESTADOS, CARPETA_FINANZAS, GITIGNORE_ESTADOS, MAX_ESTADO_BYTES, juntarMeses, leerMes,
  nombreEstadoSeguro, type EstadoSubido, type MesFinanzas,
} from './modelo'
import { tr } from '@/shared/i18n'

function mesesDe(dir: string, origen: MesFinanzas['origen']): MesFinanzas[] {
  let nombres: string[] = []
  try { nombres = readdirSync(dir) } catch { return [] }
  const out: MesFinanzas[] = []
  for (const n of nombres) {
    const m = ARCHIVO_MES.exec(n)
    if (!m) continue
    try { out.push(leerMes(`${m[1]}-${m[2]}`, readFileSync(join(dir, n), 'utf8'), origen)) } catch { /* ilegible: se omite */ }
  }
  return out
}

export function leerEstados(raiz: string): EstadoSubido[] {
  const dir = join(raiz, CARPETA_ESTADOS)
  let nombres: string[] = []
  try { nombres = readdirSync(dir) } catch { return [] }
  const out: EstadoSubido[] = []
  for (const n of nombres) {
    if (n.startsWith('.') || !nombreEstadoSeguro(n)) continue
    try {
      const s = statSync(join(dir, n))
      if (s.isFile()) out.push({ nombre: n, bytes: s.size, subido: Math.round(s.mtimeMs) })
    } catch { /* desapareció */ }
  }
  return out.sort((a, b) => b.subido - a.subido)
}

/** Los meses (carpeta de Rumbo primero; la de antes solo llena huecos) y los estados subidos. */
export function leerFinanzas(raiz: string): { carpeta: string; meses: MesFinanzas[]; estados: EstadoSubido[] } {
  return {
    carpeta: CARPETA_FINANZAS,
    meses: juntarMeses(mesesDe(join(raiz, CARPETA_FINANZAS), 'rumbo'), mesesDe(join(raiz, CARPETA_ANTERIOR), 'anterior')),
    estados: leerEstados(raiz),
  }
}

export class EstadoRechazado extends Error {
  constructor(readonly status: number, readonly code: string, mensaje: string) { super(mensaje) }
}

/** La carpeta de estados con su `.gitignore` (lo de dentro nunca viaja al repositorio). Devuelve su ruta absoluta. */
export function prepararEstados(raiz: string): string {
  const dir = join(raiz, CARPETA_ESTADOS)
  mkdirSync(dir, { recursive: true })
  const gi = join(dir, '.gitignore')
  if (!existsSync(gi)) writeFileSync(gi, GITIGNORE_ESTADOS, 'utf8')
  return dir
}

/** Guarda un estado de cuenta tal cual. Devuelve el nombre con el que quedó. */
export function guardarEstado(raiz: string, archivo: { nombre: string; bytes: Uint8Array }): string {
  const seguro = nombreEstadoSeguro(archivo.nombre)
  if (!seguro) throw new EstadoRechazado(400, 'tipo_invalido', tr('Sube tu estado de cuenta en PDF o CSV (también Excel o texto).'))
  if (!archivo.bytes.byteLength) throw new EstadoRechazado(400, 'vacio', tr('El archivo llegó vacío.'))
  if (archivo.bytes.byteLength > MAX_ESTADO_BYTES) throw new EstadoRechazado(413, 'demasiado_grande', tr('El archivo pesa {mb} MB y el máximo es 25 MB.', { mb: (archivo.bytes.byteLength / 1048576).toFixed(1) }))
  const dir = prepararEstados(raiz)
  const punto = seguro.lastIndexOf('.')
  let nombre = seguro
  for (let i = 2; existsSync(join(dir, nombre)); i++) nombre = `${seguro.slice(0, punto)}-${i}${seguro.slice(punto)}`
  writeFileSync(join(dir, nombre), archivo.bytes, { flag: 'wx' })
  return nombre
}
