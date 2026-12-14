/**
 * Vista «documento» (3 oct 2026): qué archivos puede enseñar el panel y cómo se pintan.
 * Espejo de arbrain/server/src/cabina/documento.ts (la herramienta valida antes; esta API vuelve a
 * validar porque es la que lee y escribe). Puro: sin fs, para poder probarlo y usarlo en el cliente.
 */
import { tr } from '@/shared/i18n'
import { conBarras, dentroDe, esAbsolutaPortable } from '@/lib/ruta-portable'
export type TipoDocumento = 'md' | 'txt' | 'html' | 'mermaid' | 'imagen' | 'video' | 'audio' | 'pdf' | 'docx' | 'xlsx' | 'csv' | 'carpeta' | 'codigo' | 'otro'

const EXT: Record<string, TipoDocumento> = {
  md: 'md', markdown: 'md', txt: 'txt', html: 'html', htm: 'html', mmd: 'mermaid', mermaid: 'mermaid',
  png: 'imagen', jpg: 'imagen', jpeg: 'imagen', webp: 'imagen', gif: 'imagen', svg: 'imagen', avif: 'imagen',
  mp4: 'video', webm: 'video', mov: 'video', m4v: 'video',
  docx: 'docx', xlsx: 'xlsx', xlsm: 'xlsx', csv: 'csv', tsv: 'csv',
  pdf: 'pdf', mp3: 'audio', wav: 'audio', m4a: 'audio', aac: 'audio', ogg: 'audio', oga: 'audio', opus: 'audio', flac: 'audio', aif: 'audio', aiff: 'audio',
}
const CODIGO = /^(ts|tsx|js|jsx|mjs|cjs|py|swift|json|jsonc|yaml|yml|toml|sh|zsh|bash|rb|go|rs|java|kt|c|h|cpp|hpp|m|mm|css|scss|sql|plist|xml|lock|env|ini|cfg|conf|vue|svelte|php|lua|dart|r|ipynb)$/

const extDe = (ruta: string) => { const b = ruta.split(/[\\/]/).pop() ?? ''; const i = b.lastIndexOf('.'); return i > 0 ? b.slice(i + 1).toLowerCase() : '' }
export function tipoDocumento(ruta: string): TipoDocumento { const e = extDe(ruta); return EXT[e] ?? (CODIGO.test(e) ? 'codigo' : 'otro') }
export const editable = (t: TipoDocumento) => t === 'md' || t === 'txt'

const CARPETA_VETADA = /^\.(ssh|gnupg|aws|kube|docker)$/
const NOMBRE_VETADO = /^\.env|^\.netrc$|^\.npmrc$|^id_(rsa|ed25519|ecdsa|dsa)|\.(pem|key|p12|pfx|keystore|jks|kdbx)$|credencial|secret|password|contrase/i

/** ¿Alguna parte de la ruta es una carpeta de credenciales o tiene nombre de llave o credencial? Más estricta que `rutaPermitida`, que solo mira el nombre del archivo (también lo usa el explorador, 8 oct 2026) */
export function pareceSecreto(ruta: string): boolean {
  const partes = ruta.split(/[\\/]/).filter(Boolean)
  return partes.some(p => CARPETA_VETADA.test(p) || NOMBRE_VETADO.test(p))
}

/**
 * Normaliza una ruta absoluta sin tocar disco (quita `.` y dobles barras; `..` ya se rechazó). POSIX queda `/…`; Windows
 * (16 nov 2026) queda `C:/…` o `//srv/…` con barras normales (lib/ruta-portable.ts): antes salía `/C:\…` y nada coincidía.
 */
function normal(abs: string) {
  const a = conBarras(abs)
  const unidad = /^[A-Za-z]:\//.exec(a)?.[0] ?? (a.startsWith('//') ? '//' : '/')
  return unidad + a.slice(unidad.length).split('/').filter(p => p && p !== '.').join('/')
}

export interface Raices {
  repo: string; home: string
  /** Discos externos montados del dueño (`/Volumes/<disco>`) como DESTINO de un enlace, solo lectura (3 dic 2026). Solo la
   *  instalación original lo prende (documento-disco.ts, `raices()`); la edición cliente no sale de su cerebro. */
  volumenes?: boolean
}
/** Carpetas del dueño donde viven sus grabaciones, entregas y papeles (8 oct 2026: «ábreme esto» no debe exigir mover el archivo). */
export const CARPETAS_DEL_DUENO = ['Movies', 'Desktop', 'Downloads', 'Documents', 'Pictures', 'Music']
export const permitidas = (r: Raices) => [r.repo, `${r.home}/Developer`, '/tmp', '/private/tmp', ...CARPETAS_DEL_DUENO.map(c => `${r.home}/${c}`)]
/** Contenida en `base`: en Windows con barras normales y sin distinguir mayúsculas (lib/ruta-portable.ts). */
const dentro = dentroDe

/** Carpetas de credenciales en cualquier tramo y nombre de llave en el archivo: lo mismo para todas las raíces. */
function vetoCredenciales(abs: string): string | null {
  const partes = conBarras(abs).split('/')
  if (partes.some(p => CARPETA_VETADA.test(p))) return tr('Esa carpeta guarda credenciales: no se muestra.')
  if (NOMBRE_VETADO.test(partes[partes.length - 1] ?? '')) return tr('Ese archivo parece una llave o credencial: no se muestra.')
  return null
}

/** ¿Una ruta absoluta (ya resuelta) está en las raíces permitidas y lejos de credenciales? null = sí. */
export function rutaPermitida(abs: string, r: Raices): string | null {
  if (!permitidas(r).some(b => dentro(abs, b))) return tr('Solo se muestran archivos del repo, de ~/Developer, de /tmp o de las carpetas del dueño (Movies, Desktop, Downloads, Documents, Pictures, Music).')
  return vetoCredenciales(abs)
}

/**
 * Discos externos del dueño (3 dic 2026). El 13 nov un proceso movió prácticas al KINGSTON y dejó en ~/Developer enlaces
 * hacia `/Volumes/KINGSTON/…`; la vista los rechazaba y Levy tuvo que copiar los videos a local. Un enlace cuyo DESTINO
 * real cae en un volumen montado del dueño se lee (nunca se escribe: `soloLectura`). Fuera: los volúmenes del sistema
 * (Recovery, Preboot, VM, Update, Data…), Time Machine y copias de seguridad, que espejan el home entero con lo que la
 * vista no enseña. `Macintosh HD` es un enlace a `/`: su ruta real nunca vive bajo /Volumes. Solo macOS/POSIX.
 */
const VOLUMEN_DEL_SISTEMA = /^(\..*|com\.apple\..*|Macintosh HD.*|Recovery|Preboot|VM|Update|Data|xarts|iSCPreboot|Hardware|.*time ?machine.*)$/i
const COPIA_DE_SEGURIDAD = /^(Backups\.backupdb|.*\.(backup|backupbundle|sparsebundle))$/i
/** `/Volumes/<disco>` si la ruta vive en un disco externo admisible; null si no. Puro: el montaje lo prueba quien lee. */
export function volumenExterno(abs: string): string | null {
  const m = /^\/Volumes\/([^/]+)(?:\/|$)/.exec(abs)
  if (!m || VOLUMEN_DEL_SISTEMA.test(m[1])) return null
  return `/Volumes/${m[1]}`
}

/**
 * ¿El DESTINO real de una ruta (ya pasada por realpath) se puede leer? Lo mismo que `rutaPermitida` y, con
 * `r.volumenes`, también un disco externo del dueño: sin credenciales en ningún tramo ni copias de seguridad.
 * La ruta PEDIDA sigue pasando por `resolverRuta` (raíces de siempre): el disco solo se alcanza por un enlace.
 */
export function destinoPermitido(real: string, r: Raices): string | null {
  const error = rutaPermitida(real, r)
  if (!error || !r.volumenes || !volumenExterno(real)) return error
  if (conBarras(real).split('/').some(p => COPIA_DE_SEGURIDAD.test(p))) return tr('Es una copia de seguridad: no se muestra.')
  return vetoCredenciales(real)
}

/** Lo que vive en un disco externo se muestra pero no se escribe desde el panel. */
export const soloLectura = (real: string) => volumenExterno(real) !== null

/** Relativa al repo, `~/…` o absoluta → absoluta permitida, o un error legible. */
export function resolverRuta(pedida: string, r: Raices): { abs: string } | { error: string } {
  const p = pedida.trim()
  if (!p || p.length > 1000 || p.includes('\0')) return { error: tr('Ruta inválida.') }
  if (p.split(/[\\/]/).includes('..')) return { error: tr('La ruta no puede subir con «..».') }
  const abs = normal(p.startsWith('~/') ? `${r.home}/${p.slice(2)}` : esAbsolutaPortable(p) ? p : `${r.repo}/${p}`)
  const error = rutaPermitida(abs, r)
  return error ? { error } : { abs }
}

/** Hasta dónde puede pedir assets una página HTML: dos carpetas arriba de la suya (los pergaminos
 *  enlazan `../../enactivos/…`), sin pasar de la raíz del proyecto que la contiene. */
export function alcanceDeAssets(absPedida: string, raices: Raices): string {
  // Windows: todo con barras normales para cortar por carpeta (lib/ruta-portable.ts).
  const abs = conBarras(absPedida), r = { repo: conBarras(raices.repo), home: conBarras(raices.home) }
  const dir = abs.slice(0, abs.lastIndexOf('/')) || '/'
  const proyecto = dentro(abs, r.repo) ? r.repo
    : permitidas(r).slice(1).map(b => { if (!dentro(abs, b)) return null; const resto = abs.slice(b.length + 1).split('/'); return resto.length > 1 ? `${b}/${resto[0]}` : b }).find(Boolean) ?? dir
  let alcance = dir
  for (let i = 0; i < 2 && alcance !== proyecto && dentro(alcance, proyecto); i++) alcance = alcance.slice(0, alcance.lastIndexOf('/')) || '/'
  return dentro(alcance, proyecto) ? alcance : proyecto
}
