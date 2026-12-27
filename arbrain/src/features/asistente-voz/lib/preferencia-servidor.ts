import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dirConfigArbrain } from '@/lib/rutas-instalacion'
import { ARCHIVO_IDIOMAS_VOZ, normalizarPreferenciaVoz, type PreferenciaVoz } from './asistente'

type Env = Record<string, string | undefined>

export function rutaPreferenciaVoz(env: Env = process.env): string {
  return join(dirConfigArbrain(env), ARCHIVO_IDIOMAS_VOZ)
}

export function leerPreferenciaVoz(env: Env = process.env): PreferenciaVoz | null {
  try {
    return normalizarPreferenciaVoz(JSON.parse(readFileSync(rutaPreferenciaVoz(env), 'utf8').replace(/^﻿/, '')))
  } catch {
    return null
  }
}

export function guardarPreferenciaVoz(p: { idiomas: readonly unknown[]; pendiente?: boolean }, env: Env = process.env): PreferenciaVoz {
  const limpia = normalizarPreferenciaVoz(p)
  if (!limpia) throw new Error('preferencia de voz vacía')
  const dir = dirConfigArbrain(env)
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 })
  const destino = join(dir, ARCHIVO_IDIOMAS_VOZ)
  const tmp = `${destino}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify({ ...limpia, fecha: new Date().toISOString() }, null, 1)}\n`, { mode: 0o644 })
  renameSync(tmp, destino)
  return limpia
}
