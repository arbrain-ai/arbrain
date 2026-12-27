import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TurnRecord } from './journal.js'
import { claudeConfigDir, mungeProjectDir, transcriptPath } from './claude-transcript.js'

/**
 * «Crear conversación desde aquí» (22 dic 2026), lado Claude: dónde cortar la sesión nativa para que la copia recuerde
 * hasta un turno, incluida su respuesta, y cómo sembrar una sesión nueva cuando ese corte no existe.
 */

export interface MensajeVisible { role: 'user' | 'assistant'; content: string; adjuntos?: string }

type Entrada = { type?: string; uuid?: string; parentUuid?: string | null; logicalParentUuid?: string | null; isSidechain?: boolean; isMeta?: boolean; isCompactSummary?: boolean; message?: { content?: unknown } }

const bloques = (e: Entrada): Array<{ type?: string; text?: string }> => {
  const c = e.message?.content
  return typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : []
}
const textoDe = (e: Entrada) => bloques(e).filter(b => b.type === 'text').map(b => b.text ?? '').join('\n').trim()
/** Un mensaje que abre otro turno: ni resultado de herramienta, ni nota del CLI, ni el aviso de interrupción. */
const abreTurno = (e: Entrada) => e.type === 'user' && !e.isMeta && !e.isCompactSummary
  && !bloques(e).some(b => b.type === 'tool_result') && !textoDe(e).startsWith('[Request interrupted')

export function textoFinal(turn: Pick<TurnRecord, 'snapshot'>): string {
  const s = (turn.snapshot ?? {}) as { state?: { text?: unknown }; text?: unknown }
  const t = s.state?.text ?? s.text
  return typeof t === 'string' ? t.trim() : ''
}

/**
 * Último mensaje (uuid) del turno en su transcript, o null si no se puede confirmar. El inicio es el uuid que Arbrain
 * le puso al mensaje (`native_turn_id`); sin él, la única respuesta con el texto final del turno. Se exige que lo
 * cortado cuelgue del inicio y contenga esa respuesta: ante la duda no hay corte (se siembra desde lo visible).
 */
export function corteEnTranscript(jsonl: string, turn: Pick<TurnRecord, 'nativeTurnId' | 'snapshot' | 'status'>, inyectados: readonly string[] = []): string | null {
  const todas: Entrada[] = []
  for (const linea of jsonl.split('\n')) {
    if (!linea.trim()) continue
    try { const e = JSON.parse(linea) as Entrada; if (typeof e.uuid === 'string' && !e.isSidechain) todas.push(e) } catch { /* línea a medio escribir */ }
  }
  const final = textoFinal(turn)
  let inicio = turn.nativeTurnId ? todas.findIndex(e => e.uuid === turn.nativeTurnId) : -1
  if (inicio < 0) {
    if (!final) return null
    const iguales = todas.flatMap((e, i) => e.type === 'assistant' && textoDe(e) === final ? [i] : [])
    if (iguales.length !== 1) return null
    inicio = iguales[0]
  }
  const propios = new Set(inyectados)
  let fin = todas.findIndex((e, i) => i > inicio && abreTurno(e) && !propios.has(e.uuid!))
  if (fin < 0) fin = todas.length
  const tramo = todas.slice(inicio, fin).filter(e => e.type === 'user' || e.type === 'assistant')
  const respuesta = tramo.filter(e => e.type === 'assistant').map(textoDe).filter(Boolean).at(-1) ?? ''
  if (final ? !respuesta || !(final.includes(respuesta) || respuesta.includes(final)) : turn.status === 'completed' && !respuesta) return null
  const porId = new Map(todas.map(e => [e.uuid!, e]))
  const raiz = todas[inicio].uuid!
  const cuelga = (e: Entrada) => {
    const vistos = new Set<string>()
    for (let x: Entrada | undefined = e; x?.uuid && !vistos.has(x.uuid); x = porId.get(x.parentUuid ?? x.logicalParentUuid ?? '')) {
      if (x.uuid === raiz) return true
      vistos.add(x.uuid)
    }
    return false
  }
  const ultimo = tramo.at(-1)
  return ultimo && cuelga(ultimo) ? ultimo.uuid! : null
}

export function puntoDeCorteClaude(turn: TurnRecord, configDir: string | undefined, inyectados: readonly string[] = []): string | null {
  if (!turn.nativeThreadId) return null
  const archivo = transcriptPath(turn.nativeThreadId, undefined, configDir ?? claudeConfigDir())
  return archivo ? corteEnTranscript(readFileSync(archivo, 'utf8'), turn, inyectados) : null
}

// ─── Siembra: contexto fiel a lo visible cuando no hay corte nativo ──────────

/** Tope de lo que se siembra (~100 mil tokens). Más que eso no cabría completo y la copia aparentaría memoria. */
export const TOPE_SEMILLA = 400_000
export const NOTA_SEMILLA = '[Context: Arbrain creó esta conversación desde un punto de otra. Lo que sigue son sus mensajes visibles hasta ese punto, tal cual. Los resultados de herramientas y el razonamiento de entonces no están: si los necesitas, vuelve a consultarlos.]'

/** Los mensajes con contenido, en orden, con sus adjuntos nombrados. */
export function mensajesSembrables(lista: readonly MensajeVisible[]): Array<{ role: 'user' | 'assistant'; texto: string }> {
  return lista.flatMap(m => {
    const texto = [m.content.trim() ? m.content : '', m.adjuntos ? `[Adjuntos: ${m.adjuntos.split('\n').filter(Boolean).join(' ')}]` : ''].filter(Boolean).join('\n\n')
    return texto ? [{ role: m.role, texto }] : []
  })
}

/** Escribe una sesión nueva de Claude Code con esos mensajes. No lee ni toca ninguna otra sesión. */
export async function sembrarClaude(lista: readonly MensajeVisible[], o: { configDir: string | undefined; cwd: string; title: string }): Promise<string> {
  const sessionId = randomUUID(), cwd = realpathSync(o.cwd)
  let parentUuid: string | null = null, reloj = Date.now()
  const lineas: object[] = [{ type: 'custom-title', customTitle: o.title, sessionId }]
  for (const m of [{ role: 'user' as const, texto: NOTA_SEMILLA }, ...mensajesSembrables(lista)]) {
    const uuid = randomUUID()
    lineas.push({
      parentUuid, isSidechain: false, userType: 'external', cwd, sessionId, version: '2.0.0', type: m.role, uuid, timestamp: new Date(reloj++).toISOString(),
      message: m.role === 'user' ? { role: 'user', content: m.texto } : {
        id: `msg_${uuid.replaceAll('-', '')}`, type: 'message', role: 'assistant', model: 'arbrain-historial',
        content: [{ type: 'text', text: m.texto }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 0, output_tokens: 0 },
      },
    })
    parentUuid = uuid
  }
  const carpeta = join(o.configDir ?? claudeConfigDir(), 'projects', mungeProjectDir(cwd))
  mkdirSync(carpeta, { recursive: true })
  writeFileSync(join(carpeta, `${sessionId}.jsonl`), lineas.map(l => JSON.stringify(l)).join('\n') + '\n', { flag: 'wx', mode: 0o600 })
  return sessionId
}
