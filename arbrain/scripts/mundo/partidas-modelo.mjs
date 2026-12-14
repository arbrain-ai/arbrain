// El modelo como geógrafo de las partidas (2 dic 2026, etapa 2, nodo REPRODUCTOR). Para cada turno de cada partida, UNA
// llamada a `claude -p` (la suscripción, sin herramientas ni MCP ni settings, desde /tmp) que dice, por cada evento del dado
// y cada hecho de la cronología: el NOMBRE del lugar donde ocurre (nunca coordenadas: las pone el gazetteer), los jugadores
// que toca y, en los eventos, la decisión de un jugador (cita literal) a favor o en contra de que ocurra.
//
// El modelo sale de un solo lugar: `modeloDefault` de arbrain/server/src/cabina/harness/claude.ts (CABINA_MODELO_CLAUDE lo
// cambia). Lo que responde se guarda versionado en partidas-lugares.json con la huella de lo que se le preguntó: la misma
// pregunta no se vuelve a hacer. Tope: 30 llamadas por corrida y 3 a la vez.
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { huella } from './partidas-lib.mjs'

const AQUI = path.dirname(fileURLToPath(import.meta.url))
export const TOPE_LLAMADAS = 30
export const A_LA_VEZ = 3

/** El modelo de la casa, leído del mismo archivo que usa la Cabina (no se repite el nombre aquí). */
export function modeloDefault(env = process.env) {
  if (env.CABINA_MODELO_CLAUDE) return env.CABINA_MODELO_CLAUDE
  const fuente = readFileSync(path.join(AQUI, '../../server/src/cabina/harness/claude.ts'), 'utf8')
  const m = /modeloDefault:\s*env\s*=>\s*env\('CABINA_MODELO_CLAUDE'\)\s*\|\|\s*'([^']+)'/.exec(fuente)
  if (!m) throw new Error('No encontré modeloDefault en server/src/cabina/harness/claude.ts')
  return m[1]
}

export const SISTEMA = `Eres un geógrafo que ubica en un globo los sucesos de una partida simulada de geopolítica (diciembre de 2026 a junio de 2027).
No inventas: solo nombras lugares; las coordenadas las pone un atlas. Respondes solo con JSON válido, sin texto alrededor.`

/** La pregunta de un turno: los jugadores, sus decisiones, el tablero y los sucesos a ubicar (E = dado, C = cronología). */
export function preguntaTurno({ partida, turno, actores, acciones, arbitro }) {
  const l = []
  l.push(`PARTIDA ${partida} · TURNO ${turno.id} (${turno.desde} a ${turno.hasta}).`)
  l.push('', 'JUGADORES (id: nombre):')
  for (const a of actores) l.push(`- ${a.id}: ${a.nombre}`)
  l.push('', 'DECISIONES DE CADA JUGADOR ESTE TURNO (para el campo «jugador»):')
  for (const a of actores) {
    const ds = acciones[a.id]?.decisiones ?? []
    if (!ds.length) continue
    l.push(`[${a.id}]`)
    for (const d of ds) l.push(`- ${d.accion}${d.condicion ? ` (condición: ${d.condicion})` : ''}`)
  }
  l.push('', `ESTADO DEL TABLERO AL CIERRE DEL TURNO (contexto): ${String(arbitro.estado_del_tablero ?? '').replace(/\s+/g, ' ')}`)
  l.push('', 'SUCESOS A UBICAR:')
  for (const [i, e] of (arbitro.eventos_inciertos ?? []).entries()) l.push(`E${i + 1}: ${e.evento} (p=${e.p}; ${e.ocurre ? 'ocurre' : 'no ocurre'})`)
  for (const [i, c] of (arbitro.cronologia ?? []).entries()) l.push(`C${i + 1} (${c.fecha}): ${c.hecho}`)
  l.push('', `Para CADA suceso devuelve un objeto:
{"id":"E1","lugar":"<nombre en español del lugar donde ocurre>","pais":"<ISO3 del país donde está ese lugar, o null si es un mar o un estrecho>","tipo":"ciudad|pais|region|mar|estrecho|isla|lugar","actores":["<ids de los jugadores que el suceso toca>"],"jugador":null}

Reglas del lugar:
- Si el texto nombra dónde ocurre (ciudad, región, mar, estrecho, isla), usa el más específico. Si nombra varios, el de la acción principal (donde cae el dron, donde se firma, donde se reúnen), no el de quien lo comenta.
- Si no nombra ninguno: donde se decide o se celebra. Una decisión de gobierno, la capital de ese gobierno (Washington, Moscú, Pekín, Kiev, Teherán, Jerusalén, Caracas, La Habana, Taipéi, Bruselas, Riad, Doha, Mascate). Una reunión, su sede si el contexto del turno la dice.
- Un suceso que ocurre en todo un país (protestas en varias ciudades, apagón nacional), el país.
- Precios de mercado (WTI, Brent): «Nueva York».
- Escribe los nombres como en un atlas en español: Kiev, Pekín, Mascate, Abu Dabi, Washington, estrecho de Ormuz, mar Rojo.
- Nunca des coordenadas.

Reglas de «jugador» (solo en los E; en los C pon null):
- Si una decisión de un jugador este turno empuja a favor o en contra de que el suceso ocurra, pon {"actor":"<id>","cita":"<fragmento LITERAL de 6 a 25 palabras, copiado tal cual de esa decisión>","sentido":"a_favor|en_contra"}.
- Si varias, la más directa. Si ninguna, null.

Devuelve {"items":[...]} con TODOS los ids (E y C), en orden.`)
  return l.join('\n')
}

/** El JSON de la respuesta (aunque venga entre ``` o con texto alrededor). */
export function extraerJson(texto) {
  const t = String(texto ?? '')
  const m = /```(?:json)?\s*([\s\S]*?)```/.exec(t)
  const cand = m ? m[1] : t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)
  return JSON.parse(cand)
}

/** Los items de la respuesta por id, filtrados a la forma esperada. */
export function itemsPorId(resp) {
  const out = {}
  for (const it of resp?.items ?? []) {
    if (!it || typeof it.id !== 'string' || !/^[EC]\d+$/.test(it.id)) continue
    out[it.id] = {
      lugar: typeof it.lugar === 'string' && it.lugar.trim() ? it.lugar.trim() : null,
      pais: typeof it.pais === 'string' && /^[A-Za-z]{3}$/.test(it.pais) ? it.pais.toUpperCase() : null,
      tipo: typeof it.tipo === 'string' ? it.tipo : null,
      actores: Array.isArray(it.actores) ? it.actores.filter(a => typeof a === 'string') : [],
      jugador: it.jugador && typeof it.jugador === 'object' && typeof it.jugador.actor === 'string' && typeof it.jugador.cita === 'string'
        ? { actor: it.jugador.actor, cita: it.jugador.cita, sentido: it.jugador.sentido } : null,
    }
  }
  return out
}

/** Una llamada aislada a `claude -p`. Devuelve { respuesta, segundos, uso, costo } o lanza (con el aviso de límite si lo hay). */
export function llamar({ sistema, usuario, modelo, effort = 'medium', tope = 900_000 }) {
  return new Promise((resolve, reject) => {
    const t0 = Date.now()
    const args = ['-p', '--model', modelo, '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--no-session-persistence', '--effort', effort, '--output-format', 'json', '--system-prompt', sistema]
    const hijo = spawn('claude', args, { cwd: '/tmp', stdio: ['pipe', 'pipe', 'pipe'] })
    let out = '', err = ''
    const t = setTimeout(() => { hijo.kill('SIGTERM'); reject(new Error(`tope de ${tope / 1000} s`)) }, tope)
    hijo.stdout.on('data', d => { out += d })
    hijo.stderr.on('data', d => { err += d })
    hijo.on('error', e => { clearTimeout(t); reject(e) })
    hijo.on('close', codigo => {
      clearTimeout(t)
      const limite = /usage limit|rate limit|limit reached|límite de uso/i.test(out + err)
      if (limite) return reject(Object.assign(new Error(`aviso de límite de uso: ${(out + err).slice(0, 300)}`), { limite: true }))
      try {
        const j = JSON.parse(out)
        if (j.is_error) throw new Error(String(j.result ?? 'error').slice(0, 300))
        resolve({ respuesta: extraerJson(j.result), segundos: Math.round((Date.now() - t0) / 100) / 10, uso: j.usage ?? null, costo: j.total_cost_usd ?? null })
      } catch (e) {
        reject(new Error(`código ${codigo}: ${e.message} · ${err.slice(0, 200)} · ${out.slice(0, 200)}`))
      }
    })
    hijo.stdin.end(usuario)
  })
}

/**
 * Corre las preguntas que falten en el caché, 3 a la vez y no más de `tope`. `guardar(clave, registro)` se llama tras cada
 * respuesta (el caché queda escrito aunque la corrida se corte). Se detiene al primer aviso de límite de uso.
 */
export async function correrFaltantes(pendientes, { modelo, guardar, tope = TOPE_LLAMADAS, aLaVez = A_LA_VEZ, log = console.log }) {
  const cola = pendientes.slice(0, tope)
  const resumen = { pedidas: cola.length, hechas: 0, fallidas: [], omitidas: Math.max(0, pendientes.length - tope), limite: false }
  let i = 0
  const trabajador = async () => {
    while (i < cola.length && !resumen.limite) {
      const p = cola[i++]
      try {
        log(`[partidas] modelo · ${p.clave} …`)
        const r = await llamar({ sistema: SISTEMA, usuario: p.pregunta, modelo })
        const registro = { clave: p.clave, huella: huella(SISTEMA + '\n' + p.pregunta), modelo, fecha_utc: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), segundos: r.segundos, costo_lista_usd: r.costo, items: itemsPorId(r.respuesta) }
        await guardar(p.clave, registro)
        resumen.hechas++
        log(`[partidas] modelo · ${p.clave} listo en ${r.segundos} s (${Object.keys(registro.items).length} sucesos)`)
      } catch (e) {
        if (e.limite) resumen.limite = true
        resumen.fallidas.push(`${p.clave}: ${e.message.slice(0, 200)}`)
        log(`[partidas] modelo · ${p.clave} FALLÓ: ${e.message.slice(0, 200)}`)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(aLaVez, cola.length) }, trabajador))
  return resumen
}
