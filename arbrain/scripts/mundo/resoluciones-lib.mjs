// @ts-check
/**
 * La rutina de resoluciones del marcador (etapa 2 del modelo del mundo, 2 dic 2026; CONTRATO etapa 2 §4). La corre
 * resoluciones.mjs (a mano o como rutina diaria del Studio); aquí vive todo para poder probarlo sin red ni fechas reales.
 *
 * Para cada pregunta de la fase 1 cuya fecha ya pasó y que aún no tiene resultado, lee su mercado en la API pública de
 * Polymarket (gamma, sin llave) y:
 *   - si el mercado resolvió limpio (cerrado, UMA «resolved», precios 1/0), escribe `id,resultado,fecha,fuente` en
 *     RESOLUCIONES.csv: 1 (SÍ), 0 (NO) o `anulada` (resolución 50-50, la forma en que Polymarket anula);
 *   - si no ha resuelto, no escribe nada;
 *   - si el criterio, el título, el slug o las salidas del mercado ya no son los que se sellaron (motor/preguntas.json), NO
 *     adivina: lo anota para revisión a mano (DIR_MUNDO/marcador/revision.json y la salida de la corrida).
 * Cada actualización real deja un commit local del laboratorio con SOLO RESOLUCIONES.csv (sin push). Nunca reescribe una
 * resolución que ya existe. PREDICCIONES.csv jamás se escribe: todo lo que este módulo escribe en el laboratorio pasa por
 * `escribirEnLab`, que solo acepta RESOLUCIONES.csv, y la corrida compara el SHA-256 de PREDICCIONES.csv antes y después.
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { ARCHIVO_REVISION, PREDICCIONES, PREGUNTAS_JSON, RESOLUCIONES, SELLO, dirEstado, dirLab } from '../../src/features/mundo/marcador/lab.mjs'

export const API_POR_DEFECTO = 'https://gamma-api.polymarket.com'
/** La API de Polymarket (se puede apuntar a un servidor falso para ensayos: ARBRAIN_POLYMARKET_API). */
export const apiBase = (env = process.env) => (env.ARBRAIN_POLYMARKET_API || API_POR_DEFECTO).replace(/\/+$/, '')
export const urlMercado = (/** @type {string} */ slug, base = API_POR_DEFECTO) => `${base}/markets?slug=${encodeURIComponent(slug)}`

const sha256 = (/** @type {Buffer|string} */ b) => createHash('sha256').update(b).digest('hex')

// ── CSV, línea por línea (lo que no se toca queda byte por byte) ──

/** Los campos de UNA línea CSV (comillas dobles RFC 4180). */
export function camposCsv(/** @type {string} */ linea) {
  /** @type {string[]} */ const out = []
  let campo = '', comillas = false
  for (let i = 0; i < linea.length; i++) {
    const c = linea[i]
    if (comillas) { if (c === '"') { if (linea[i + 1] === '"') { campo += '"'; i++ } else comillas = false } else campo += c } else if (c === '"') comillas = true
    else if (c === ',') { out.push(campo); campo = '' } else campo += c
  }
  out.push(campo)
  return out
}
export const campoCsv = (/** @type {string} */ v) => /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v

/** Las líneas con su fin de línea (para reescribir solo las que cambian). */
const lineas = (/** @type {string} */ t) => t.match(/[^\n]*\n|[^\n]+$/g) ?? []
const sinFin = (/** @type {string} */ l) => l.replace(/\r?\n$/, '')

/** id → resultado ('' pendiente) de RESOLUCIONES.csv. */
export function leerResoluciones(/** @type {string} */ texto) {
  const ls = lineas(texto.replace(/^﻿/, ''))
  const enc = camposCsv(sinFin(ls[0] ?? ''))
  const iId = enc.indexOf('id'), iRes = enc.indexOf('resultado')
  /** @type {Map<string, string>} */ const m = new Map()
  for (const l of ls.slice(1)) {
    const f = camposCsv(sinFin(l))
    if (f[iId]?.trim()) m.set(f[iId].trim(), (f[iRes] ?? '').trim())
  }
  return m
}

/**
 * RESOLUCIONES.csv con las resoluciones nuevas. Solo toca la línea de cada id con resultado VACÍO; una resolución que ya
 * existe no se reescribe nunca. Un id sin fila se agrega al final. Las demás líneas quedan idénticas.
 * @param {string} texto
 * @param {{id: string, resultado: string, fecha: string, fuente: string}[]} cambios
 */
export function aplicarResoluciones(texto, cambios) {
  const ls = lineas(texto)
  const enc = camposCsv(sinFin(ls[0]?.replace(/^﻿/, '') ?? ''))
  const col = /** @type {const} */ (['id', 'resultado', 'fecha', 'fuente']).map(k => enc.indexOf(k))
  if (col.some(i => i < 0)) throw new Error(`${RESOLUCIONES} no tiene las columnas id,resultado,fecha,fuente.`)
  const [iId, iRes, iFecha, iFuente] = col
  const pendientes = new Map(cambios.map(c => [c.id, c]))
  const fin = ls.find(l => l.endsWith('\r\n')) ? '\r\n' : '\n'
  const out = ls.map((l, k) => {
    if (k === 0) return l
    const f = camposCsv(sinFin(l))
    const c = pendientes.get(f[iId]?.trim())
    if (!c) return l
    pendientes.delete(c.id)
    if ((f[iRes] ?? '').trim()) return l
    while (f.length < enc.length) f.push('')
    f[iRes] = c.resultado; f[iFecha] = c.fecha; f[iFuente] = c.fuente
    return f.map(campoCsv).join(',') + (l.endsWith('\n') ? (l.endsWith('\r\n') ? '\r\n' : '\n') : '')
  })
  let t = out.join('')
  for (const c of pendientes.values()) {
    const f = enc.map(() => ''); f[iId] = c.id; f[iRes] = c.resultado; f[iFecha] = c.fecha; f[iFuente] = c.fuente
    t += (t && !t.endsWith('\n') ? fin : '') + f.map(campoCsv).join(',') + fin
  }
  return t
}

// ── El mercado ──

/** El momento en que la pregunta llega a su fecha: el cierre del contrato (motor/preguntas.json) o, sin él, el fin del día en
 *  Nueva York (11:59 PM ET cae antes de las 05:00 UTC del día siguiente todo el año). */
export function cierreDe(/** @type {{cierre_mercado_utc?: string, fecha_resolucion: string}} */ q) {
  const c = q.cierre_mercado_utc ? Date.parse(q.cierre_mercado_utc) : NaN
  if (Number.isFinite(c)) return new Date(c)
  return new Date(Date.parse(`${q.fecha_resolucion}T05:00:00Z`) + 86_400_000)
}
export const yaPaso = (/** @type {any} */ q, /** @type {Date} */ ahora) => ahora.getTime() >= cierreDe(q).getTime()

const normalizar = (/** @type {unknown} */ s) => String(s ?? '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim()
const listaJson = (/** @type {unknown} */ v) => { try { const x = typeof v === 'string' ? JSON.parse(v) : v; return Array.isArray(x) ? x.map(String) : [] } catch { return [] } }

/** Qué cambió del mercado contra lo sellado; vacío si es el mismo contrato con el mismo criterio. */
export function diferenciasDeCriterio(/** @type {any} */ m, /** @type {any} */ q) {
  const d = []
  if (m.slug !== q.market_slug) d.push(`el slug es «${m.slug}», no «${q.market_slug}»`)
  if (normalizar(m.question) !== normalizar(q.pregunta_original)) d.push(`el título dice «${m.question}»`)
  if (normalizar(m.description) !== normalizar(q.criterio_original)) {
    const a = normalizar(q.criterio_original), b = normalizar(m.description)
    let i = 0
    while (i < a.length && a[i] === b[i]) i++
    d.push(`el texto del criterio cambió desde el carácter ${i} («…${b.slice(Math.max(0, i - 20), i + 60)}…»)`)
  }
  const salidas = listaJson(m.outcomes)
  if (salidas.length !== 2 || salidas[0] !== 'Yes' || salidas[1] !== 'No') d.push(`las salidas son ${JSON.stringify(salidas)}`)
  return d
}

/** «2026-12-31 20:31:07+00» o ISO → «2026-12-31» (fecha UTC); null si no se entiende. */
export function fechaDe(/** @type {unknown} */ v) {
  if (typeof v !== 'string' || !v.trim()) return null
  let t = v.trim().replace(' ', 'T')
  if (/[+-]\d{2}$/.test(t)) t += ':00'
  const n = Date.parse(t)
  return Number.isFinite(n) ? new Date(n).toISOString().slice(0, 10) : null
}

/**
 * Lo que dice el mercado de esta pregunta.
 * @returns {{ estado: 'resuelta', resultado: '1'|'0'|'anulada', fecha: string|null, detalle: string } | { estado: 'abierto' | 'revisar', detalle: string }}
 */
export function interpretarMercado(/** @type {any} */ m, /** @type {any} */ q) {
  if (!m || typeof m !== 'object') return { estado: 'revisar', detalle: `Polymarket no devolvió el mercado «${q.market_slug}»: revísalo a mano.` }
  const dif = diferenciasDeCriterio(m, q)
  if (dif.length) return { estado: 'revisar', detalle: `El mercado ya no es el que se selló (${dif.join('; ')}). No lo califico solo: revísalo a mano.` }
  const uma = String(m.umaResolutionStatus ?? '').toLowerCase()
  if (m.closed !== true || uma !== 'resolved') {
    return { estado: 'abierto', detalle: m.closed === true ? `cerrado, esperando la resolución oficial (UMA: ${uma || 'sin propuesta'})` : 'el mercado sigue abierto' }
  }
  const [pSi, pNo] = listaJson(m.outcomePrices).map(Number)
  const fecha = fechaDe(m.closedTime) ?? fechaDe(m.umaEndDate) ?? null
  if (pSi === 1 && pNo === 0) return { estado: 'resuelta', resultado: '1', fecha, detalle: 'Polymarket resolvió SÍ' }
  if (pSi === 0 && pNo === 1) return { estado: 'resuelta', resultado: '0', fecha, detalle: 'Polymarket resolvió NO' }
  if (pSi === 0.5 && pNo === 0.5) return { estado: 'resuelta', resultado: 'anulada', fecha, detalle: 'Polymarket la resolvió 50-50 (anulada): queda fuera del puntaje' }
  return { estado: 'revisar', detalle: `Resolvió con precios ${m.outcomePrices}: no es un sí ni un no limpio. Revísalo a mano.` }
}

// ── El laboratorio ──

/** La ÚNICA puerta de escritura al laboratorio: solo RESOLUCIONES.csv. Cualquier otro nombre (PREDICCIONES.csv sobre todo) lanza. */
export function escribirEnLab(/** @type {string} */ lab, /** @type {string} */ nombre, /** @type {string} */ contenido) {
  const destino = path.resolve(lab, nombre)
  if (destino !== path.resolve(lab, RESOLUCIONES)) throw new Error(`La rutina solo escribe ${RESOLUCIONES}; se negó a escribir ${nombre}.`)
  fs.writeFileSync(destino, contenido, 'utf8')
}

const git = (/** @type {string} */ lab, /** @type {string[]} */ args) => execFileSync('git', ['-C', lab, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }).trim()
const gitOk = (/** @type {string} */ lab, /** @type {string[]} */ args) => { try { return git(lab, args) } catch { return null } }

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const fechaLegible = (/** @type {Date|string} */ d) => { const s = typeof d === 'string' ? d : d.toISOString().slice(0, 10); const [a, m, dd] = s.split('-'); return `${Number(dd)} ${MESES[Number(m) - 1]} ${a}` }
const PALABRA = /** @type {Record<string,string>} */ ({ '1': 'SÍ', '0': 'NO', anulada: 'anulada' })

/**
 * Una corrida. `fetch`, `ahora`, `env` y `lab` se inyectan en las pruebas.
 * @param {{ lab?: string, ahora?: Date, seco?: boolean, antes?: boolean, env?: NodeJS.ProcessEnv, fetch?: typeof globalThis.fetch, timeoutMs?: number }} [o]
 */
export async function correr(o = {}) {
  const env = o.env ?? process.env
  const lab = o.lab ?? dirLab(env)
  const ahora = o.ahora ?? new Date()
  const base = apiBase(env)
  const pedir = o.fetch ?? globalThis.fetch
  /** @type {{ lab: string, ahora: string, seco: boolean, escritas: {id: string, resultado: string, fecha: string, fuente: string, detalle: string}[], revisar: {id: string, detalle: string}[], abiertas: {id: string, detalle: string}[], espera: string[], yaResueltas: string[], errores: string[], commit: string | null, sello: string | null, lineas: string[], preguntas: Record<string, {estado: string, detalle: string}> }} */
  const inf = { lab, ahora: ahora.toISOString(), seco: !!o.seco, escritas: [], revisar: [], abiertas: [], espera: [], yaResueltas: [], errores: [], commit: null, sello: null, lineas: [], preguntas: {} }
  const decir = (/** @type {string} */ t) => inf.lineas.push(t)

  const leer = (/** @type {string} */ n) => fs.readFileSync(path.join(lab, n))
  let preguntas, textoRes, shaAntes
  try {
    preguntas = JSON.parse(leer(PREGUNTAS_JSON).toString('utf8'))
    textoRes = leer(RESOLUCIONES).toString('utf8')
    shaAntes = sha256(leer(PREDICCIONES))
  } catch (e) {
    inf.errores.push(`No pude leer el laboratorio en ${lab}: ${e instanceof Error ? e.message : e}`)
    decir(inf.errores[0])
    return inf
  }
  if (!Array.isArray(preguntas) || !preguntas.length) { inf.errores.push(`${PREGUNTAS_JSON} no trae preguntas.`); decir(inf.errores[0]); return inf }
  const actuales = leerResoluciones(textoRes)
  decir(`Marcador · rutina de resoluciones · ${ahora.toISOString().replace('T', ' ').slice(0, 16)} UTC${o.seco ? ' · en seco: no escribo nada' : ''}`)

  // 1) Qué toca revisar.
  /** @type {any[]} */ const toca = []
  for (const q of preguntas) {
    const r = actuales.get(q.id) ?? ''
    if (r) { inf.yaResueltas.push(q.id); inf.preguntas[q.id] = { estado: 'resuelta', detalle: `ya tiene resultado (${PALABRA[r] ?? r})` }; continue }
    if (o.antes || yaPaso(q, ahora)) toca.push(q)
    else { inf.espera.push(q.id); inf.preguntas[q.id] = { estado: 'espera', detalle: `su fecha es el ${fechaLegible(q.fecha_resolucion)}` } }
  }
  if (!toca.length) {
    const pend = preguntas.filter(q => inf.espera.includes(q.id)).sort((a, b) => cierreDe(a).getTime() - cierreDe(b).getTime())
    if (pend.length) {
      const primera = pend[0].fecha_resolucion
      decir(`Hoy ninguna pregunta pendiente ha llegado a su fecha (${inf.yaResueltas.length} de ${preguntas.length} ya tienen resultado). La siguiente cierra el ${fechaLegible(primera)} (${pend.filter(q => q.fecha_resolucion === primera).map(q => q.id).join(', ')}).`)
    } else decir(`Las ${preguntas.length} preguntas ya tienen resultado: no queda nada que revisar.`)
  }

  // 2) El mercado de cada una.
  /** @type {{id: string, resultado: string, fecha: string, fuente: string, detalle: string}[]} */ const nuevas = []
  for (const q of toca) {
    const url = urlMercado(q.market_slug, base)
    let datos
    try {
      const r = await pedir(url, { headers: { Accept: 'application/json', 'User-Agent': 'arbrain-marcador' }, signal: AbortSignal.timeout(o.timeoutMs ?? 15_000) })
      if (!r.ok) throw new Error(`respondió ${r.status}`)
      datos = await r.json()
    } catch (e) {
      const d = `no pude leer su mercado en Polymarket (${e instanceof Error ? e.message : e})`
      inf.errores.push(`${q.id}: ${d}`); inf.preguntas[q.id] = { estado: 'error', detalle: d }; decir(`${q.id}: ${d}.`)
      continue
    }
    const m = Array.isArray(datos) ? datos.find(x => x?.slug === q.market_slug) ?? datos[0] : datos
    const v = interpretarMercado(m, q)
    if (v.estado === 'resuelta') {
      const fecha = v.fecha ?? ahora.toISOString().slice(0, 10)
      nuevas.push({ id: q.id, resultado: v.resultado, fecha, fuente: url, detalle: v.detalle })
      inf.preguntas[q.id] = { estado: o.seco ? 'por-escribir' : 'escrita', detalle: `${v.detalle} (${fecha})` }
      decir(`${q.id}: ${PALABRA[v.resultado]} · ${v.detalle} el ${fechaLegible(fecha)} → ${o.seco ? 'la escribiría' : 'a RESOLUCIONES.csv'}.`)
    } else if (v.estado === 'abierto') {
      inf.abiertas.push({ id: q.id, detalle: v.detalle }); inf.preguntas[q.id] = { estado: 'abierta', detalle: v.detalle }
      decir(`${q.id}: ${v.detalle}; no escribo nada.`)
    } else {
      inf.revisar.push({ id: q.id, detalle: v.detalle }); inf.preguntas[q.id] = { estado: 'revisar', detalle: v.detalle }
      decir(`${q.id}: PARA REVISAR A MANO · ${v.detalle}`)
    }
  }

  // 3) Escribir (solo RESOLUCIONES.csv) y dejar el commit local.
  if (nuevas.length && !o.seco) {
    const sucio = gitOk(lab, ['status', '--porcelain', '--', RESOLUCIONES])
    if (sucio == null) inf.errores.push('El laboratorio no es un repositorio de git: no escribo una resolución sin dejar su commit.')
    else if (sucio) inf.errores.push(`${RESOLUCIONES} tiene cambios sin commit: no escribo encima. Revísalos y vuelve a correr.`)
    else {
      escribirEnLab(lab, RESOLUCIONES, aplicarResoluciones(textoRes, nuevas))
      inf.escritas.push(...nuevas)
      const titulo = `Resoluciones al ${fechaLegible(ahora)}: ${nuevas.map(n => `${n.id} ${PALABRA[n.resultado]}`).join(', ')} (Polymarket)`
      const cuerpo = [
        ...nuevas.map(n => `${n.id} = ${n.resultado} · ${n.detalle} · cierre ${n.fecha} · ${n.fuente}`),
        '',
        `Rutina mundo-resoluciones (arbrain/scripts/mundo/resoluciones.mjs), ${ahora.toISOString()}. Solo ${RESOLUCIONES}; ${PREDICCIONES} no se toca.`,
      ].join('\n')
      try {
        git(lab, ['commit', '--only', '-m', titulo, '-m', cuerpo, '--', RESOLUCIONES])
        inf.commit = git(lab, ['rev-parse', '--short', 'HEAD'])
        const tocados = git(lab, ['show', '--name-only', '--format=', 'HEAD']).split('\n').filter(Boolean)
        if (tocados.length !== 1 || tocados[0] !== RESOLUCIONES) inf.errores.push(`El commit ${inf.commit} tocó ${tocados.join(', ')}: revísalo.`)
        decir(`Commit ${inf.commit} en el laboratorio: «${titulo}» (sin push).`)
      } catch (e) {
        inf.errores.push(`Escribí ${RESOLUCIONES} pero el commit falló: ${e instanceof Error ? e.message.split('\n')[0] : e}`)
      }
    }
  }
  if (o.seco) decir(nuevas.length ? `En seco: habría escrito ${nuevas.length} ${nuevas.length === 1 ? 'resolución' : 'resoluciones'}; no escribí nada.` : 'En seco: no escribí nada.')
  else if (!inf.escritas.length) {
    decir('No escribí nada.')
    // Lo que iba a escribirse y no se pudo no queda como «escrita».
    for (const n of nuevas) inf.preguntas[n.id] = { estado: 'error', detalle: `resolvió (${PALABRA[n.resultado]}) pero no la escribí: ${inf.errores.at(-1) ?? 'error'}` }
  }

  // 4) El sello, de paso: PREDICCIONES.csv igual antes y después, y contra el commit sellado.
  const shaDespues = sha256(leer(PREDICCIONES))
  if (shaDespues !== shaAntes) inf.errores.push(`¡${PREDICCIONES} cambió durante la corrida! Esto no debe pasar nunca: revísalo.`)
  const blob = (() => { try { return execFileSync('git', ['-C', lab, 'cat-file', 'blob', `${SELLO.commit}:${PREDICCIONES}`], { stdio: ['ignore', 'pipe', 'ignore'] }) } catch { return null } })()
  inf.sello = blob ? (sha256(blob) === shaDespues ? 'intacto' : 'distinto') : 'sin-commit'
  decir(inf.sello === 'intacto' ? `Sello: ${PREDICCIONES} idéntico al del commit ${SELLO.commit} (${shaDespues.slice(0, 8)}…${shaDespues.slice(-4)}).`
    : inf.sello === 'distinto' ? `Sello: ¡${PREDICCIONES} NO coincide con el del commit ${SELLO.commit}!` : `Sello: no encontré el commit ${SELLO.commit} en el laboratorio.`)
  for (const e of inf.errores) if (!inf.lineas.some(l => l.includes(e))) decir(`Error: ${e}`)

  // 5) Lo que la vista lee (fuera del laboratorio). En seco no se escribe nada.
  if (!o.seco) {
    try {
      const dir = dirEstado(env)
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, ARCHIVO_REVISION), JSON.stringify({ revisado: inf.ahora, commit: inf.commit, sello: inf.sello, preguntas: inf.preguntas, errores: inf.errores }, null, 2) + '\n', 'utf8')
    } catch (e) { inf.errores.push(`No pude guardar el estado de la rutina: ${e instanceof Error ? e.message : e}`) }
  }
  return inf
}
