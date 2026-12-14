/**
 * Publica lo que producen los crons en el servidor (Studio desde el 24 sep 2026) sin tocar el índice de nadie.
 *
 * Frente B de la corrección del regulador (14 dic 2026, auditoría 04 A04-01 y 05 A05-02):
 *  - Cada job declara SUS rutas (`RUTAS_POR_JOB`). Ya no hay rutas genéricas que barran lo que otro dejó: la memoria
 *    (`.claude/memory/`) salió de la lista y se versiona solo con commits `memoria:` de la conversación o de sync-bajada.
 *  - Un commit manual sin publicar ya no congela el deploy en silencio: pasadas 2 h desde el commit, autoCommit
 *    integra origin (fast-forward o merge sin choques) y publica todo. Antes de las 2 h el autor tiene su turno.
 *  - Con choques no publica nada y deja UNA excepción en la bitácora (`store/bitacora/autocommit.jsonl`), nunca un push
 *    al teléfono. Un bloqueo que dura más de 2 h también deja su excepción, una por incidente.
 */
import { execFileSync } from 'child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'fs'
import { fileURLToPath } from 'url'
import { join } from 'path'
import { logger } from './logger.js'
import { esEdicionCliente } from './edicion.js'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

/** Rutas que cualquier job puede publicar: punteros y legado, nunca memoria. */
const COMUNES = [
  'arbrain/server/scripts/analytics/autoresearch_levy_results.tsv',
  'arbrain/server/scripts/analytics/autoresearch_sensei_results.tsv',
  'arbrain/server/scripts/analytics/autoresearch_trinity_results.tsv',
  'negocio/saas-factory-community',
]
// Transcripts del Cuartel de YouTube: desde el 14 dic 2026 (frente F, política de git) se escriben en
// arbrain/server/store/cuartel/transcripts/ (ignorado, copiado a KINGSTON y Drive por respaldo_fuera.sh) y ningún cron los
// publica. Antes cuartel-sensor metía +3 M de líneas de texto ajeno en 30 días. En git quedan índices y síntesis.
/** Lo que cada job escribe y le toca publicar. Un job nuevo que produce en git se declara aquí (y en system-map.md). */
export const RUTAS_POR_JOB: Record<string, readonly (string | RegExp)[]> = {
  'knowledge-compile': ['.claude/knowledge/'],
  // embudos-estudio (v84): la huella, los cambios y el estado de cada domingo.
  'embudos-estudio': ['contenido/youtube/intel/embudos/huellas/', 'contenido/youtube/intel/embudos/cambios/',
    'contenido/youtube/intel/embudos/datos/estado-semanal.json'],
  // embudos-vivo (v89): la capa viva de Competidores.
  'embudos-vivo': ['contenido/youtube/intel/embudos/datos/vivo.json'],
  // laboratorios-vigilante y pagina-lunes (v86).
  'laboratorios-vigilante': ['contenido/youtube/intel/frontera/laboratorios/'],
  'pagina-lunes': ['contenido/youtube/lunes/'],
  // calificador-predicciones (v94): el libro de veredictos (solo agregar) y el marcador del frente IA.
  'calificador-predicciones': ['contenido/biblioteca/frontera/ia/CALIFICACIONES.jsonl', 'contenido/biblioteca/frontera/ia/MARCADOR.md'],
  // cuartel-juego (06:45): el meta del mercado en palabras.
  'cuartel-juego': ['contenido/youtube/intel/meta-del-mercado.md'],
  // Gobierno del cerebro (frente C, v93): el reporte semanal, su orden de trabajo, el tablero y el manifiesto de órganos
  // quedan versionados (antes los reportes del os-audit se quedaban sin commit). La memoria que toca el reparador la
  // commitea él mismo como `memoria(reparador)`, nunca aquí.
  'os-audit': ['.claude/audits/', '.claude/organos.json'],
  'reparador': ['.claude/audits/', '.claude/organos.json', '.claude/MAPA.md'],
  'metabolismo': ['.claude/audits/'],
}
// Host that publishes cron outputs: the Arbrain server (Mini until 24 sep 2026, Studio since).
// Keep in sync with SERVER_SLUG in arbrain/server/scripts/server_host.py.
export const PUBLISHER_SLUG = 'studio'
/**
 * Tope por corrida (14 dic 2026, frente F): un cron que escribe más de 1 MB o más de 50 archivos no publica en git;
 * lo suyo se queda sin commit, deja una excepción en la bitácora y debe escribir en `store/` con su índice en git.
 * Lo ya commiteado (de otros) se sigue publicando.
 */
export const TOPE_ARCHIVOS = 50
export const TOPE_BYTES = 1024 * 1024
/** Gracia para que el autor de un commit manual lo publique él (14 dic 2026: «con más de 2 h, publica todo»). */
export const GRACIA_MANUAL_MS = 2 * 3600_000

const casa = (p: string | RegExp, path: string) => typeof p === 'string'
  ? (p.endsWith('/') ? path.startsWith(p) : path === p)
  : p.test(path)
/** ¿Este job puede publicar esta ruta? Nada de `.claude/memory/`, de nadie. */
export const allowed = (path: string, jobId: string) => !path.startsWith('.claude/memory/')
  && (COMUNES.some(p => casa(p, path)) || (RUTAS_POR_JOB[jobId] ?? []).some(p => casa(p, path)))

// Automáticos: `auto(<job>):`, `hipocampo:` y `memoria(<máquina o job>):` (sync-bajada, el reparador del frente C).
// `memoria:` a secas es de una conversación: manual, espera a su autor.
const esAuto = (m: string) => /^auto\([^\n]*\): /m.test(m) || /^hipocampo: /m.test(m) || /^memoria\([^)\n]+\): /m.test(m)

export interface OpcionesPublicar {
  ahora?: number
  graciaMs?: number
  /** Excepciones (choques al integrar): a la bitácora, nunca al teléfono. */
  excepcion?: (e: { tipo: string; detalle: string; jobId: string }) => void
}

/** Injectable root supports real Git integration tests, never shell interpolation. */
export function publishCronChanges(root: string, jobId: string, o: OpcionesPublicar = {}): string {
  const ahora = o.ahora ?? Date.now()
  const gracia = o.graciaMs ?? GRACIA_MANUAL_MS
  const git = (args: string[], cwd = root) => execFileSync('git', args, {
    cwd, encoding: 'utf8', timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'],
  }).trimEnd()
  const staged = () => git(['diff', '--cached', '--name-only', '-z']).split('\0').filter(Boolean)
  // Even an unrelated staged file is owned by its author. Leave the entire index alone.
  if (staged().length) return 'blocked: existing staged changes'
  if (git(['diff', '--name-only', '--diff-filter=U'])) return 'blocked: unresolved conflicts'
  const branch = git(['symbolic-ref', '--quiet', '--short', 'HEAD'])
  git(['fetch', '--quiet', 'origin', `refs/heads/${branch}:refs/remotes/origin/${branch}`])
  const upstream = `refs/remotes/origin/${branch}`
  const cuenta = () => git(['rev-list', '--left-right', '--count', `HEAD...${upstream}`]).split(/\s+/).map(Number)
  const antes = cuenta()
  if (!antes[0] && antes[1]) git(['merge', '--ff-only', '--quiet', upstream])

  // NUL-delimited name lists handle spaces, newlines and shell metacharacters literally.
  // A different cron may finish while the compiler is still writing its wiki.
  // Defer wiki publication while the compiler lock is present.
  const publishable = (path: string) => allowed(path, jobId) && !(path.startsWith('.claude/knowledge/')
    && existsSync(join(root, '.claude/hooks/tmp/compile.lock')))
  const files = [...new Set([
    ...git(['diff', '--no-renames', '--name-only', '-z', 'HEAD']).split('\0'),
    ...git(['ls-files', '--others', '--exclude-standard', '-z']).split('\0'),
  ].filter(Boolean))].filter(publishable)
  if (files.includes('negocio/saas-factory-community')) {
    const sub = join(root, 'negocio/saas-factory-community')
    const head = git(['rev-parse', 'HEAD'], sub)
    git(['fetch', '--quiet', 'origin'], sub)
    // Fetchable remote history is the proof, not the existence of a local upstream.
    if (!git(['for-each-ref', `--contains=${head}`, '--format=%(refname)', 'refs/remotes/origin/'], sub)) {
      return 'blocked: submodule commit is not published on origin'
    }
  }
  const bytes = files.reduce((t, f) => {
    try { const st = statSync(join(root, f)); return t + (st.isFile() ? st.size : 0) } catch { return t }
  }, 0)
  let excedido = ''
  if (files.length > TOPE_ARCHIVOS || bytes > TOPE_BYTES) {
    excedido = `${files.length} archivo(s), ${(bytes / 1048576).toFixed(1)} MB (tope ${TOPE_ARCHIVOS} y ${TOPE_BYTES / 1048576} MB)`
    o.excepcion?.({ tipo: 'salida-grande', jobId, detalle: `${excedido}: no se publica en git; debe ir a store/` })
    files.length = 0
  }
  if (files.length) {
    if (staged().length) return 'blocked: index changed during fetch'
    git(['add', '--', ...files])
    const actual = staged()
    if (actual.some(path => !publishable(path))) return 'blocked: index changed concurrently; preserved'
    if (actual.length) {
      // --only excludes concurrent staging outside this explicit list. No global reset on failure.
      git(['commit', '--only', '-m', `auto(${jobId}): ${actual.length} file(s) updated`,
        '-m', 'Generated by claudeclaw scheduler.', '--', ...actual])
    }
  }
  const [locales, remotos] = cuenta()
  if (!locales) return excedido ? `skipped: output too big for git (${excedido})` : 'up-to-date'

  // Commits manuales: el autor tiene 2 h para publicarlos; después se publican con todo lo demás.
  const manuales = git(['log', '--format=%ct%x01%B%x00', `${upstream}..HEAD`]).split('\0')
    .map(s => s.trim()).filter(Boolean)
    .map(s => { const [t, ...m] = s.split('\x01'); return { en: Number(t) * 1000, mensaje: m.join('\x01') } })
    .filter(c => !esAuto(c.mensaje))
  if (manuales.length) {
    const masViejo = Math.min(...manuales.map(c => c.en))
    if (ahora - masViejo < gracia) return 'blocked: unpublished manual commits await their author (<2h)'
  }

  // Divergencia: se integra origin con un merge que no choca; si choca, no se publica nada.
  if (remotos) {
    const choque = (() => {
      try { git(['merge-tree', '--write-tree', '--quiet', 'HEAD', upstream]); return false } catch { return true }
    })()
    if (choque) {
      o.excepcion?.({ tipo: 'choque', jobId, detalle: `main y origin/${branch} chocan al integrar (${locales} local(es), ${remotos} remoto(s)); no se publicó` })
      return 'blocked: diverged with conflicts; exception logged'
    }
    try {
      git(['merge', '--no-edit', '--quiet', '-m', `auto(${jobId}): integra origin/${branch} sin choques`, upstream])
    } catch (err) {
      // El merge se niega antes de tocar nada si pisaría cambios locales sin commit: queda todo como estaba.
      o.excepcion?.({ tipo: 'merge-rechazado', jobId, detalle: String((err as Error & { stderr?: string }).stderr ?? err).slice(0, 300) })
      return 'blocked: merge would touch local changes; exception logged'
    }
  }
  const pending = Number(git(['rev-list', '--count', `${upstream}..HEAD`]))
  git(['push', 'origin', `HEAD:refs/heads/${branch}`])
  return `published ${pending} commit(s)${manuales.length ? ` (incl. ${manuales.length} manual >2h)` : ''}`
}

// ───────────────────── bitácora de excepciones (nunca la campana ni el teléfono) ─────────────────────

const STORE = () => process.env.CLAUDECLAW_STORE_DIR || join(ROOT, 'arbrain/server/store')
export function anotarExcepcion(e: Record<string, unknown>, dir = join(STORE(), 'bitacora')): void {
  try {
    mkdirSync(dir, { recursive: true })
    appendFileSync(join(dir, 'autocommit.jsonl'), JSON.stringify({ ts: new Date().toISOString(), ...e }) + '\n')
  } catch { /* la bitácora nunca tumba la publicación */ }
}

/** Seguimiento de un bloqueo: una excepción por incidente cuando dura más de 2 h. */
export class SeguidorBloqueo {
  private desde: number | null = null
  private avisado = false
  constructor(private umbralMs = GRACIA_MANUAL_MS) {}
  /** Devuelve true la primera vez que el bloqueo pasa del umbral. */
  registrar(resultado: string, ahora = Date.now()): boolean {
    if (!resultado.startsWith('blocked:')) { this.desde = null; this.avisado = false; return false }
    this.desde ??= ahora
    if (this.avisado || ahora - this.desde < this.umbralMs) return false
    this.avisado = true
    return true
  }
  get bloqueadoDesde() { return this.desde }
}

const seguidor = new SeguidorBloqueo()
let publishing = false
export async function autoCommitCronChanges(jobId: string): Promise<void> {
  if (publishing) return
  publishing = true
  try {
    // Edición cliente (AUDITORIA I10): el repo de la persona es suyo; nunca se publica nada solo.
    if (esEdicionCliente()) return
    if (readFileSync(join(ROOT, '.claude/hooks/.host-slug'), 'utf8').trim() !== PUBLISHER_SLUG) return
    const result = publishCronChanges(ROOT, jobId, { excepcion: e => anotarExcepcion({ evento: 'autocommit-excepcion', ...e }) })
    if (seguidor.registrar(result)) {
      anotarExcepcion({ evento: 'autocommit-bloqueado-2h', jobId, result, desde: new Date(seguidor.bloqueadoDesde!).toISOString() })
    }
    if (result.startsWith('blocked:')) logger.warn({ jobId, result }, 'auto-commit: attention required')
    else logger.info({ jobId, result }, 'auto-commit: publication checked')
  } catch (err) {
    logger.error({ jobId, err }, 'auto-commit: publication failed; files/index preserved for retry')
  } finally { publishing = false }
}
