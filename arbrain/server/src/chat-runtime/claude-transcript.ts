import { createReadStream, existsSync, readdirSync } from 'fs'
import { createInterface } from 'readline'
import { homedir } from 'os'
import { join } from 'path'

/**
 * Reader of Claude Code session transcripts (<configDir>/projects/<munged cwd>/<sessionId>.jsonl).
 *
 * Equivalent to the SDK's `getSessionMessages` for the main chain, with one
 * difference that matters for a daemon serving several accounts at once: the
 * config dir is a PARAMETER instead of `process.env.CLAUDE_CONFIG_DIR`, so a
 * read for `bro` never mutates the process environment under a concurrent
 * `default` turn. Keeps file order (chronological), returns user/assistant
 * entries of the main chain, never follows links: a transcript is data.
 */
export interface TranscriptMessage {
  type: 'user' | 'assistant' | 'system'
  uuid: string
  parentUuid: string | null
  sessionId?: string
  timestamp?: string
  isSidechain?: boolean
  message?: unknown
  [key: string]: unknown
}

/** Same encoding Claude Code applies to the working directory of a project. */
export function mungeProjectDir(dir: string): string {
  return dir.replace(/[^a-zA-Z0-9]/g, '-')
}

export function claudeConfigDir(): string {
  return process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')
}

/** Path of the transcript when it lives under `dir`; otherwise the first project that holds it. */
export function transcriptPath(sessionId: string, dir?: string, configDir = claudeConfigDir()): string | null {
  if (!/^[0-9a-f-]{36}$/i.test(sessionId)) return null
  const projects = join(configDir, 'projects')
  if (dir) {
    const candidate = join(projects, mungeProjectDir(dir), `${sessionId}.jsonl`)
    if (existsSync(candidate)) return candidate
  }
  let entries: string[] = []
  try { entries = readdirSync(projects) } catch { return null }
  for (const name of entries) {
    const candidate = join(projects, name, `${sessionId}.jsonl`)
    if (existsSync(candidate)) return candidate
  }
  return null
}

export async function readTranscriptFile(file: string, options: { includeSystemMessages?: boolean } = {}): Promise<TranscriptMessage[]> {
  const messages: TranscriptMessage[] = []
  const reader = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity })
  for await (const line of reader) {
    if (!line.trim()) continue
    let entry: Record<string, unknown>
    try { entry = JSON.parse(line) as Record<string, unknown> } catch { continue }
    const type = entry.type
    if (type !== 'user' && type !== 'assistant' && !(options.includeSystemMessages && type === 'system')) continue
    if (entry.isSidechain === true) continue
    if (typeof entry.uuid !== 'string') continue
    messages.push({ ...entry, type, uuid: entry.uuid, parentUuid: typeof entry.parentUuid === 'string' ? entry.parentUuid : null } as TranscriptMessage)
  }
  return messages
}

export interface TurnCheckpoint { found: boolean; readable: boolean; checkpointUuid?: string }

/**
 * Punto de corte anterior a un turno: la entrada de usuario o asistente que lo precede en su propia cadena (`parentUuid`).
 * El uuid del mensaje es el `turnId` del chat. Un turno de Live no lleva ese uuid: se acepta solo si UNA entrada con ese
 * texto cae dentro del tiempo del turno. Sin entrada previa → `checkpointUuid` ausente (era la primera).
 */
export async function locateTurnCheckpoint(file: string | null, turn: { uuid: string; texto: string; desde: number; hasta: number }): Promise<TurnCheckpoint> {
  if (!file) return { found: false, readable: false }
  type Entry = { type?: string; uuid: string; parentUuid?: string | null; isMeta?: boolean; timestamp?: string; message?: { content?: unknown } }
  const entries = new Map<string, Entry>()
  const reader = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity })
  for await (const line of reader) {
    let entry: Entry & { isSidechain?: boolean }
    try { entry = JSON.parse(line) } catch { continue }
    if (!entry || typeof entry.uuid !== 'string' || entry.isSidechain === true || entries.has(entry.uuid)) continue
    entries.set(entry.uuid, entry)
  }
  if (!entries.size) return { found: false, readable: false }
  let target = entries.get(turn.uuid)
  if (target && target.type !== 'user') return { found: false, readable: false }
  if (!target && turn.texto.trim()) {
    const texto = turn.texto.trim()
    const candidatos = [...entries.values()].filter(e => {
      const at = Date.parse(e.timestamp ?? '')
      if (e.type !== 'user' || e.isMeta || !(at >= turn.desde && at <= turn.hasta)) return false
      const c = e.message?.content
      const t = typeof c === 'string' ? c : Array.isArray(c) ? c.filter(b => b?.type === 'text').map(b => b.text ?? '').join('\n') : ''
      const i = t.indexOf(texto)
      return i >= 0 && (i === 0 || t.slice(0, i).endsWith('\n\n')) && (i + texto.length === t.trimEnd().length || t.startsWith('\n\n', i + texto.length))
    })
    if (candidatos.length > 1) return { found: false, readable: false }
    target = candidatos[0]
  }
  if (!target) return { found: false, readable: true }
  const seen = new Set([target.uuid])
  for (let parent = target.parentUuid; parent;) {
    const e = entries.get(parent)
    // Cadena rota: no se supone que era la primera entrada.
    if (!e || seen.has(e.uuid)) return { found: false, readable: false }
    if (e.type === 'user' || e.type === 'assistant') return { found: true, readable: true, checkpointUuid: e.uuid }
    seen.add(e.uuid); parent = e.parentUuid
  }
  return { found: true, readable: true }
}

/** Drop-in for the SDK's getSessionMessages: `[]` when the session does not exist. */
export async function readSessionMessages(sessionId: string, options: { dir?: string; includeSystemMessages?: boolean; configDir?: string } = {}): Promise<TranscriptMessage[]> {
  const file = transcriptPath(sessionId, options.dir, options.configDir)
  if (!file) return []
  return readTranscriptFile(file, options)
}
