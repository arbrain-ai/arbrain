/**
 * El marcador del modelo del mundo, lado servidor (etapa 2, 2 dic 2026; CONTRATO etapa 2 §4). Lee el laboratorio de la
 * fase 1 (ARBRAIN_MUNDO_LAB, solo lectura) y verifica EN VIVO la prueba del sello con git: nada de lo que dice la vista
 * sobre el sello está escrito a mano; cada cifra sale de git o del archivo en el momento de la lectura.
 *
 *  1. El commit sellado existe en el repo del laboratorio y está en la historia de la rama.
 *  2. El SHA-256 de PREDICCIONES.csv TAL COMO QUEDÓ en ese commit, contra el del archivo de hoy y el anunciado.
 *  3. Ningún commit posterior tocó PREDICCIONES.csv y no hay cambios sin commit.
 *  4. El remoto privado (`origin`): si su rama contiene el commit según el último contacto local (push o fetch). Aquí
 *     NUNCA se hace fetch ni push: lo que no se puede saber sin preguntarle a GitHub se dice así.
 *
 * Solo Node (fs, git); lo importa únicamente la ruta /api/mundo-marcador.
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import { ARCHIVO_REVISION, dirEstado, dirLab, ENTREGA, PREDICCIONES, RESOLUCIONES, SELLO } from './lab.mjs'
import { armarMarcador, etiquetasDeEntrega, leerCsv, prediccionesDe, resolucionesDe, type Marcador, type Revision } from './modelo'

export interface RemotoSello {
  nombre: string
  url: string | null
  /** «dueño/repositorio» si el remoto es de GitHub. */
  repo: string | null
  rama: string
  /** ¿La rama remota contiene el commit sellado, según el último contacto local? null = no se puede saber sin red. */
  tieneCommit: boolean | null
  /** Cuándo habló este repo con el remoto por última vez (reflog de la rama remota) y cómo. */
  ultimoContacto: string | null
  como: string | null
  detalle: string
}

export interface Sello {
  verificado: string
  commit: string
  commitCompleto: string | null
  existe: boolean
  /** Fecha del commit (la pone la máquina que lo hizo; la prueba de un tercero es el remoto). */
  fecha: string | null
  mensaje: string | null
  /** ¿El commit sigue en la historia de HEAD? (si alguien reescribiera la historia, quedaría fuera) */
  enHistoria: boolean | null
  archivo: string
  shaSellado: string | null
  shaActual: string | null
  coincide: boolean | null
  shaAnunciado: string
  /** El SHA del commit sellado (o, sin git, el del archivo) es el que se anunció el día del sello. */
  coincideAnunciado: boolean | null
  /** Commits posteriores al sello que tocaron el archivo (debe estar vacío). */
  cambiosDespues: string[]
  /** El archivo tiene cambios sin commit. */
  sinCommitear: boolean | null
  /** Todo cuadra: existe, está en la historia, mismo SHA en git, en disco y anunciado, nadie lo tocó después. */
  intacto: boolean
  remoto: RemotoSello
  errores: string[]
}

export interface LecturaMarcador {
  leido: string
  lab: { dir: string; existe: boolean }
  marcador: Marcador | null
  sello: Sello | null
  /** La última corrida de la rutina de resoluciones (null si nunca corrió en esta máquina). */
  revision: Revision | null
  errores: string[]
}

const sha256 = (b: Buffer | string) => createHash('sha256').update(b).digest('hex')

function git(lab: string, args: string[], binario = false): Promise<{ ok: boolean; out: string; buf: Buffer; err: string }> {
  return new Promise(resolve => {
    execFile('git', ['-C', lab, ...args], { encoding: 'buffer', maxBuffer: 32 * 1024 * 1024, timeout: 15_000, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' } }, (error, stdout, stderr) => {
      const buf = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout ?? '')
      resolve({ ok: !error, out: binario ? '' : buf.toString('utf8').trim(), buf, err: Buffer.isBuffer(stderr) ? stderr.toString('utf8').trim() : String(stderr ?? '').trim() })
    })
  })
}

/** «https://github.com/dueno/repo.git» o «git@github.com:dueno/repo» → «dueno/repo». */
export function repoDeUrl(url: string | null): string | null {
  const m = url ? /github\.com[:/]+([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/i.exec(url) : null
  return m ? m[1] : null
}

/** Sin credenciales en lo que se muestra: «https://usuario:token@host/…» → «https://host/…». */
const sinCredenciales = (url: string) => url.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^@/]+@/i, '$1')

export async function verificarSello(lab: string, o: { commit?: string; archivo?: string; shaAnunciado?: string; remoto?: string; rama?: string } = {}): Promise<Sello> {
  const commit = o.commit ?? SELLO.commit, archivo = o.archivo ?? SELLO.archivo, shaAnunciado = o.shaAnunciado ?? SELLO.sha256Anunciado
  const nombreRemoto = o.remoto ?? SELLO.remoto, rama = o.rama ?? SELLO.rama
  const errores: string[] = []
  const s: Sello = {
    verificado: new Date().toISOString(), commit, commitCompleto: null, existe: false, fecha: null, mensaje: null, enHistoria: null, archivo,
    shaSellado: null, shaActual: null, coincide: null, shaAnunciado, coincideAnunciado: null, cambiosDespues: [], sinCommitear: null, intacto: false,
    remoto: { nombre: nombreRemoto, url: null, repo: null, rama, tieneCommit: null, ultimoContacto: null, como: null, detalle: '' }, errores,
  }
  // El archivo de hoy, siempre (aunque git falle).
  try { s.shaActual = sha256(await readFile(path.join(lab, archivo))) } catch { errores.push(`No pude leer ${archivo} en el laboratorio.`) }
  const anunciado = () => { const sha = s.shaSellado ?? s.shaActual; s.coincideAnunciado = sha ? sha === shaAnunciado : null }
  anunciado()

  const rev = await git(lab, ['rev-parse', '--verify', '--quiet', `${commit}^{commit}`])
  if (!rev.ok || !/^[0-9a-f]{40,64}$/.test(rev.out)) {
    errores.push(rev.err.includes('not a git repository') ? 'La carpeta del laboratorio no es un repositorio de git.' : `El commit ${commit} no existe en el repo del laboratorio.`)
    return s
  }
  s.commitCompleto = rev.out
  s.existe = true
  const [info, blob, historia, despues, estado, url] = await Promise.all([
    git(lab, ['show', '-s', '--format=%cI%x00%s', rev.out]),
    git(lab, ['cat-file', 'blob', `${rev.out}:${archivo}`], true),
    git(lab, ['merge-base', '--is-ancestor', rev.out, 'HEAD']),
    git(lab, ['log', '--format=%h', `${rev.out}..HEAD`, '--', archivo]),
    git(lab, ['status', '--porcelain', '--', archivo]),
    git(lab, ['remote', 'get-url', nombreRemoto]),
  ])
  if (info.ok) { const [fecha, ...msg] = info.out.split('\0'); s.fecha = fecha || null; s.mensaje = msg.join('\0') || null }
  if (blob.ok) s.shaSellado = sha256(blob.buf)
  else errores.push(`${archivo} no está en el commit ${commit}.`)
  s.enHistoria = historia.ok
  s.cambiosDespues = despues.ok ? despues.out.split('\n').filter(Boolean) : []
  s.sinCommitear = estado.ok ? estado.out.length > 0 : null
  if (s.shaSellado && s.shaActual) s.coincide = s.shaSellado === s.shaActual
  anunciado()

  // El remoto: solo lo que este repo ya sabe (refs de seguimiento y su reflog). Sin red.
  const r = s.remoto
  if (url.ok && url.out) { r.url = sinCredenciales(url.out); r.repo = repoDeUrl(url.out) }
  const ref = `refs/remotes/${nombreRemoto}/${rama}`
  const tiene = await git(lab, ['rev-parse', '--verify', '--quiet', ref])
  if (!url.ok) r.detalle = `El repo del laboratorio no tiene el remoto «${nombreRemoto}».`
  else if (!tiene.ok) r.detalle = `Este repo nunca ha hablado con ${r.repo ?? r.url} (no hay ${nombreRemoto}/${rama}): no sé si lo tiene sin preguntarle a GitHub.`
  else {
    const [contiene, log] = await Promise.all([
      git(lab, ['merge-base', '--is-ancestor', rev.out, ref]),
      git(lab, ['reflog', 'show', '-n1', '--date=iso-strict', '--format=%gd%x09%gs', ref]),
    ])
    r.tieneCommit = contiene.ok
    const m = /@\{([^}]+)\}\t(.*)$/.exec(log.out)
    if (m) { r.ultimoContacto = m[1]; r.como = /push/i.test(m[2]) ? 'push' : /fetch|pull/i.test(m[2]) ? 'fetch' : m[2] }
    r.detalle = r.tieneCommit
      ? `${nombreRemoto}/${rama} contiene ${commit} según el último contacto local${r.como ? ` (${r.como})` : ''}; no lo consulto en vivo para no usar credenciales.`
      : `${nombreRemoto}/${rama} NO contiene ${commit} según el último contacto local.`
  }
  s.intacto = !!(s.existe && s.enHistoria && s.coincide && s.coincideAnunciado && !s.cambiosDespues.length && s.sinCommitear === false)
  return s
}

const leerTexto = (ruta: string) => readFile(ruta, 'utf8').catch(() => null)

/** Hoy, fecha civil del dueño (la zona de México; el marcador cuenta días, no horas). */
export function hoyCivil(ahora = new Date(), zona = 'America/Mexico_City'): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora)
}

/** «/Users/x/Developer/labs/…» → «~/Developer/labs/…» (lo que se muestra; nunca la ruta con el usuario). */
export const rutaVisible = (ruta: string, casa = homedir()) => ruta === casa || ruta.startsWith(casa + path.sep) ? `~${ruta.slice(casa.length)}` : ruta

export async function leerRevision(env = process.env): Promise<Revision | null> {
  const t = await leerTexto(path.join(dirEstado(env), ARCHIVO_REVISION))
  if (!t) return null
  try {
    const v = JSON.parse(t) as Revision
    return typeof v?.revisado === 'string' && v.preguntas && typeof v.preguntas === 'object' ? v : null
  } catch { return null }
}

/**
 * `ARBRAIN_MUNDO_HOY` (solo ensayos, junto con un ARBRAIN_MUNDO_LAB de prueba): la fecha con la que se cuenta «hoy», para
 * ver un laboratorio con resoluciones simuladas en su fecha. Sin ella, hoy es hoy.
 */
export async function leerMarcador(o: { lab?: string; ahora?: Date; env?: NodeJS.ProcessEnv } = {}): Promise<LecturaMarcador> {
  const env = o.env ?? process.env
  const lab = o.lab ?? dirLab(env)
  const errores: string[] = []
  const ensayo = env.ARBRAIN_MUNDO_HOY ? new Date(env.ARBRAIN_MUNDO_HOY) : null
  if (!o.ahora && ensayo && !Number.isNaN(ensayo.getTime())) { o = { ...o, ahora: ensayo }; errores.push(`Ensayo: hoy cuenta como ${hoyCivil(ensayo)} (ARBRAIN_MUNDO_HOY).`) }
  const leido = (o.ahora ?? new Date()).toISOString()
  const existe = await stat(lab).then(x => x.isDirectory()).catch(() => false)
  const base: LecturaMarcador = { leido, lab: { dir: rutaVisible(lab), existe }, marcador: null, sello: null, revision: null, errores }
  if (!existe) { errores.push(`No encuentro el laboratorio en ${rutaVisible(lab)} (se configura con ARBRAIN_MUNDO_LAB).`); return base }
  const [pred, res, entrega, revision, sello] = await Promise.all([
    leerTexto(path.join(lab, PREDICCIONES)), leerTexto(path.join(lab, RESOLUCIONES)), leerTexto(path.join(lab, ENTREGA)), leerRevision(env), verificarSello(lab),
  ])
  base.sello = sello
  base.revision = revision
  if (pred == null) { errores.push(`No pude leer ${PREDICCIONES}.`); return base }
  if (res == null) errores.push(`No pude leer ${RESOLUCIONES}: todo cuenta como pendiente.`)
  const { predicciones, errores: malas } = prediccionesDe(leerCsv(pred))
  errores.push(...malas)
  base.marcador = armarMarcador({
    predicciones, resoluciones: resolucionesDe(res ? leerCsv(res) : []), hoy: hoyCivil(o.ahora), etiquetas: entrega ? etiquetasDeEntrega(entrega) : {}, revision,
  })
  return base
}
