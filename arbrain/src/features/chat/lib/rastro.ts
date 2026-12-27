/**
 * El rastro del turno de Levy (25 oct 2026, «respuesta primero, rastro plegado»).
 *
 * Principio: el rastro es para AUDITAR, no para leer. Los avances y la respuesta se conservan.
 * La línea de actividad abre el registro público de herramientas y al terminar muestra un resumen.
 *
 * Aquí vive la parte pura (sin React, sin red, sin modelo): agrupar las herramientas consecutivas por intención
 * («Revisó el calendario · 5 comandos»), la línea viva y el conteo de pasos. Todo determinista y en español: una
 * `description` de Bash en inglés nunca llega a la etiqueta; cae a la familia derivada del comando o la ruta.
 */
import type { ChatMessage, ToolCall, ToolOutput } from '../hooks/useChat'
import { esDelegacion, esHerramientaCabina, verboDe } from '@/features/cabina/model'
import { esViva } from './tareas-turno'
import { pedidoDeInput } from '@/features/manos/lib/encargos'
import { tr, trn, trMarca, trMarcas } from '@/shared/i18n'

export type EstadoPaso = 'corriendo' | 'error' | 'listo'

export interface LlamadaRastro {
  tool: ToolCall
  input?: string
  output?: ToolOutput
  estado: EstadoPaso
  /** Frase de catálogo apta para la línea de actividad y su registro. */
  accion: string
  /** Lo que hizo esta llamada sola, en español (para la lista al abrir el grupo). */
  etiqueta: string
  /** Detalle corto (comando, archivo, búsqueda) en gris. */
  detalle: string | null
  /** ¿La etiqueta dice algo propio de esta llamada (su descripción en español, su archivo) o es la del grupo? */
  especifica: boolean
  /** Qué es, en una palabra: «Comando», «Archivo», «Búsqueda», «Paso». */
  unidad: string
}

export interface GrupoRastro {
  /** Llave estable del grupo (para React): id de su primera llamada. */
  id: string
  /** La intención compartida: misma clave = mismo renglón cuando son consecutivas. */
  clave: string
  llamadas: LlamadaRastro[]
  estado: EstadoPaso
  /** «Revisó el calendario» al terminar; «Revisando el calendario…» mientras corre. */
  etiqueta: string
  /** «5 comandos», «3 archivos»; `null` si es una sola llamada. */
  cuenta: string | null
  /** Subagentes y workflows: en el chat se mencionan, el detalle vive en el Taller. */
  agente: boolean
}

/** Herramientas que no son pasos de Levy hacia Daniel (descubrir herramientas). Mismo criterio que ChatPanel. */
export const HERRAMIENTAS_INTERNAS = new Set(['ToolSearch'])

/**
 * ¿Esta llamada entra al rastro? Las vistas de la Cabina se pintan aparte (son respuesta, no rastro), salvo la que FALLÓ
 * (3 dic 2026, Daniel: «resuelve esto no debio pasar»): Levy ya recibe el error en la herramienta y suele reintentar; en
 * el hilo se cuenta el fallo, sin exponer su diagnóstico técnico.
 */
export const entraAlRastro = (toolName: string, output?: Pick<ToolOutput, 'isError'>) =>
  (!esHerramientaCabina(toolName) || !!output?.isError) && !HERRAMIENTAS_INTERNAS.has(toolName)

// ─── Idioma y conjugación ───────────────────────────────────────────────────

const PALABRAS_ES = /\b(el|la|los|las|de|del|que|y|en|para|con|por|una?|su|sus|al|se|sin|qué|dónde|cómo|cuál|cuándo|hoy|mañana|ayer|desde|hasta|entre|mi|tu|lo)\b/gi
const PALABRAS_EN = /\b(the|and|of|to|for|with|in|on|from|into|all|any|this|that|its|is|are|was|be|by|how|where|what|which|check|find|list|read|search|locate|inspect|show|get|run|fetch|create|update|regenerate|register|index|verify|test|build|install|count|look|open|grep|dump|print|compare|scan|confirm|kill|start|stop|restart|query|load|save|write|copy|move|remove|delete|add|set|wait|retry|capture|take|render|debug|trace|probe|append|rebase|revert|rerun|smoke|show|wire|wiring|refactor|fix|patch|pull|push|commit|deploy|ensure|extract|parse|dry|session|entry|new|old|file|files|and|code)\b/gi
const ACENTOS = /[áéíóúñ¿¡]/i

/** ¿El texto está en español? Heurística de palabras frecuentes; sin evidencia, no. */
export function esEspanol(texto: string): boolean {
  const t = texto.trim()
  if (!t) return false
  const es = (t.match(PALABRAS_ES)?.length ?? 0) + (ACENTOS.test(t) ? 1 : 0) + (infinitivo(t.split(/\s+/)[0]) ? 1 : 0)
  const en = t.match(PALABRAS_EN)?.length ?? 0
  return es > en
}

/** Verbos frecuentes cuyo pasado (3.ª persona) o gerundio no salen de la regla. */
const IRREGULARES: Record<string, [string, string]> = {
  ver: ['Vio', 'Viendo'], ir: ['Fue', 'Yendo'], dar: ['Dio', 'Dando'], hacer: ['Hizo', 'Haciendo'], poner: ['Puso', 'Poniendo'],
  traer: ['Trajo', 'Trayendo'], decir: ['Dijo', 'Diciendo'], pedir: ['Pidió', 'Pidiendo'], seguir: ['Siguió', 'Siguiendo'],
  obtener: ['Obtuvo', 'Obteniendo'], tener: ['Tuvo', 'Teniendo'], mantener: ['Mantuvo', 'Manteniendo'], componer: ['Compuso', 'Componiendo'],
  proponer: ['Propuso', 'Proponiendo'], elegir: ['Eligió', 'Eligiendo'], corregir: ['Corrigió', 'Corrigiendo'], repetir: ['Repitió', 'Repitiendo'],
  medir: ['Midió', 'Midiendo'], servir: ['Sirvió', 'Sirviendo'], convertir: ['Convirtió', 'Convirtiendo'], venir: ['Vino', 'Viniendo'],
  oír: ['Oyó', 'Oyendo'], saber: ['Supo', 'Sabiendo'], querer: ['Quiso', 'Queriendo'], poder: ['Pudo', 'Pudiendo'], estar: ['Estuvo', 'Estando'],
  dormir: ['Durmió', 'Durmiendo'], sentir: ['Sintió', 'Sintiendo'], preferir: ['Prefirió', 'Prefiriendo'], advertir: ['Advirtió', 'Advirtiendo'],
  conseguir: ['Consiguió', 'Consiguiendo'], despedir: ['Despidió', 'Despidiendo'], impedir: ['Impidió', 'Impidiendo'], vestir: ['Vistió', 'Vistiendo'],
}

/** Palabras en -ar/-er/-ir que NO son verbos (para no conjugar «Lugar de…», «Bar», «Mujer»). */
const NO_VERBOS = new Set(['lugar', 'mar', 'bar', 'par', 'hogar', 'altar', 'collar', 'dólar', 'militar', 'popular', 'similar', 'particular', 'mujer', 'ayer', 'placer', 'poder', 'deber', 'taller', 'cráter', 'carácter', 'láser', 'póster', 'porvenir', 'elixir', 'faquir', 'nadir', 'tapir'])

/** «revisar» → la raíz y su conjugación; `null` si la palabra no parece infinitivo español. */
function infinitivo(palabra: string | undefined): [string, string] | null {
  if (!palabra) return null
  const w = palabra.toLowerCase().replace(/[^a-záéíóúñü]/g, '')
  if (w.length < 2 || NO_VERBOS.has(w)) return null
  if (IRREGULARES[w]) return IRREGULARES[w]
  // Pronombre enclítico: «revisarlo», «leerlas» → se conjuga el verbo y se deja el pronombre aparte (raro, se omite).
  const m = /^(.+?)(ar|er|ir)$/.exec(w)
  if (!m) return null
  const [, raiz, fin] = m
  if (raiz.length < 2) return null
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
  if (fin === 'ar') return [cap(`${raiz}ó`), cap(`${raiz}ando`)]
  // leer, creer, construir, incluir: raíz que acaba en vocal → «-yó», «-yendo».
  if (/[aeou]$/.test(raiz)) return [cap(`${raiz}yó`), cap(`${raiz}yendo`)]
  return [cap(`${raiz}ió`), cap(`${raiz}iendo`)]
}

export interface Frase { pasado: string; presente: string }

/**
 * Una descripción en español → su forma en pasado y en presente. «Leer la agenda de hoy» → «Leyó la agenda de hoy» /
 * «Leyendo la agenda de hoy». Si no empieza con un infinitivo («Resumen de eventos»), queda igual en los dos.
 * En inglés o vacía → `null` (no se usa como etiqueta).
 */
export function fraseDeDescripcion(descripcion: string | undefined | null): Frase | null {
  const d = (descripcion ?? '').replace(/\s+/g, ' ').trim().replace(/[.:;]+$/, '')
  if (!d || d.length > 140 || !esEspanol(d)) return null
  const [primera, ...resto] = d.split(' ')
  const conj = infinitivo(primera)
  const cola = resto.join(' ')
  if (!conj) { const igual = d.charAt(0).toUpperCase() + d.slice(1); return { pasado: igual, presente: igual } }
  return { pasado: [conj[0], cola].filter(Boolean).join(' '), presente: [conj[1], cola].filter(Boolean).join(' ') }
}

// ─── De qué trata cada llamada ──────────────────────────────────────────────

/** Una ruta o un comando → la zona del cerebro que toca, en palabras. `null` si no se reconoce. */
export function zonaDe(texto: string): string | null {
  const t = texto
  if (/\.claude\/memory\b|MEMORY[-\w]*\.md/.test(t)) return trMarca('la memoria')
  if (/\.claude\/skills\b|SKILL\.md/.test(t)) return trMarca('las skills')
  if (/\.claude\/(daily|diario)\b/.test(t)) return trMarca('el diario')
  if (/\.claude\/(plan|now\.md)/.test(t)) return trMarca('el plan')
  if (/\/logs?\/|\.log\b|\.janitor\.log/.test(t)) return trMarca('los registros')
  if (/workspace\/uploads\//.test(t)) return trMarca('tus adjuntos')
  if (/arbrain\/agent-server\b/.test(t)) return trMarca('el motor de Levy')
  if (/arbrain\/server\b/.test(t)) return trMarca('el código del servidor')
  if (/arbrain\/(src|tests|scripts)\b/.test(t)) return trMarca('el código de la app')
  if (/contenido\/youtube\b/.test(t)) return trMarca('el material de YouTube')
  if (/\bdocs\//.test(t)) return trMarca('los documentos')
  const app = /Developer\/software\/([\w.-]+)/.exec(t)?.[1]
  if (app) return tr('la app {app}', { app })
  if (/(^|\s|'|")\/tmp\//.test(t)) return trMarca('los archivos temporales')
  if (/artificial-brain\/arbrain\b/.test(t)) return trMarca('el código de Arbrain')
  if (/artificial-brain\b|business-os\b/.test(t)) return trMarca('el cerebro')
  return null
}

/** Una zona en el idioma activo al pintar («la memoria» → «memory»). La zona en español sigue siendo la llave del grupo. */
const zonaTr = (zona: string) => { const app = /^la app (.+)$/.exec(zona)?.[1]; return app ? tr('la app {app}', { app }) : tr(zona) }
/** «de el código» → «del código» (contracción del español; en inglés no aparece). */
const contraer = (texto: string) => texto.replace(/\bde el /, 'del ')

const nombreArchivo = (ruta: string) => ruta.split('/').filter(Boolean).at(-1) ?? ruta

/** Lo que importa de un comando: sin `cd …&&` ni variables de entorno delante. */
function nucleoComando(cmd: string): string {
  let c = cmd.trim(), antes = ''
  // Prefijos que no dicen qué hace: `cd x &&`, `set -a; source .env; set +a;`, `set -e`, variables de entorno.
  while (c !== antes) {
    antes = c
    c = c.replace(/^(for|while)\s[^;\n]+[;\n]\s*do\s+/, '').replace(/^(cd\s+\S+|set\s+[-+]\w+|source\s+\S+(\s+2>\/dev\/null)?|\.\s+\S+|export\s+\S+)\s*(&&|;|\n)\s*/, '')
      .replace(/^[A-Z_][A-Z0-9_]*=\S*\s+/, '').trim()
  }
  return c
}

interface Intencion {
  clave: string
  pasado: string
  presente: string
  unidad: [string, string]
  agente?: boolean
  /** Lo específico de esta llamada (de su descripción en español o de su objetivo). */
  propia?: Frase | null
  detalle: string | null
}

const COMANDO: [string, string] = trMarcas(['comando', 'comandos'])
const ARCHIVO: [string, string] = trMarcas(['archivo', 'archivos'])
const PASO: [string, string] = trMarcas(['paso', 'pasos'])
const BUSQUEDA: [string, string] = trMarcas(['búsqueda', 'búsquedas'])

const corto = (s: string, max: number) => s.length > max ? `${s.slice(0, max - 1)}…` : s

/** Familias de comandos de Bash, en orden: la primera que reconoce el comando (o su descripción) manda. */
const FAMILIAS_BASH: { re: RegExp; clave: string; pasado: string; presente: string }[] = [
  { re: /\b(vitest|jest|pytest|playwright|tsx --test|node --test|npm (run )?test|pnpm test|npm run e2e)\b/, clave: 'pruebas', pasado: trMarca('Corrió las pruebas'), presente: trMarca('Corriendo las pruebas') },
  { re: /\b(tsc|typecheck|eslint|npm run lint)\b/, clave: 'tipos', pasado: trMarca('Revisó los tipos'), presente: trMarca('Revisando los tipos') },
  { re: /\b(next build|npm run build|vite build|npm run desktop|xcodebuild|cargo build)\b/, clave: 'compilar', pasado: trMarca('Compiló la app'), presente: trMarca('Compilando la app') },
  { re: /mc-event\.py|gog\s+calendar|scripts\/calendar\/|calendar\/v3/, clave: 'calendario', pasado: trMarca('Revisó el calendario'), presente: trMarca('Revisando el calendario') },
  { re: /api\.todoist|todoist\.com|scripts\/\S*todoist|todoist[-_][\w-]*\.(py|sh|ts)/i, clave: 'todoist', pasado: trMarca('Revisó Todoist'), presente: trMarca('Revisando Todoist') },
  { re: /gog\s+(gmail|mail)|gmail\.googleapis/i, clave: 'correo', pasado: trMarca('Revisó el correo'), presente: trMarca('Revisando el correo') },
  { re: /gog\s+drive|drive\.google|googleapis\.com\/drive/i, clave: 'drive', pasado: trMarca('Revisó Drive'), presente: trMarca('Revisando Drive') },
  { re: /\b(psql|supabase|sqlite3|rest\/v1)\b/, clave: 'base', pasado: trMarca('Consultó la base de datos'), presente: trMarca('Consultando la base de datos') },
  { re: /\bgit\s+(commit|push|merge|rebase|cherry-pick)\b/, clave: 'git-guardar', pasado: trMarca('Guardó los cambios en Git'), presente: trMarca('Guardando los cambios en Git') },
  { re: /\b(git|gh)\s/, clave: 'git', pasado: trMarca('Revisó el repositorio'), presente: trMarca('Revisando el repositorio') },
  { re: /\b(df|du)\s|janitor|diskutil/, clave: 'disco', pasado: trMarca('Revisó el disco'), presente: trMarca('Revisando el disco') },
  { re: /\b(ps|pgrep|pkill|kill|launchctl|lsof|top|vm_stat|memory_pressure)\b/, clave: 'procesos', pasado: trMarca('Revisó los procesos'), presente: trMarca('Revisando los procesos') },
  { re: /\b(npm (i|install|ci)|pnpm (i|install|add)|brew install|pip3? install)\b/, clave: 'instalar', pasado: trMarca('Instaló dependencias'), presente: trMarca('Instalando dependencias') },
  { re: /\bcurl\b|https?:\/\//, clave: 'servicio', pasado: trMarca('Consultó un servicio'), presente: trMarca('Consultando un servicio') },
]

/** Cuántas de FAMILIAS_BASH ganan aunque el comando empiece leyendo (pruebas … base de datos). */
const FUERTES = 8

/** Comandos que solo leen archivos: se agrupan por zona con Read, Grep y Glob («Revisó la memoria · 4 pasos»). */
const SOLO_LECTURA = /^(cat|ls|echo|printf|pdftotext|grep|rg|find|head|tail|sed\s+-n|wc|stat|file|tree|jq|less|awk|sort|uniq|diff|readlink|realpath|basename|dirname|test|\[)\b/

function intencionBash(input: Record<string, unknown> | null, crudo: string | undefined): Intencion {
  const cmd = typeof input?.command === 'string' ? input.command : (/"command"\s*:\s*"([^"]*)/.exec(crudo ?? '')?.[1] ?? '')
  const desc = typeof input?.description === 'string' ? input.description : (/"description"\s*:\s*"([^"]*)/.exec(crudo ?? '')?.[1] ?? '')
  const nucleo = nucleoComando(cmd)
  const propia = fraseDeDescripcion(desc)
  const detalle = nucleo ? corto(nucleo.replace(/\s+/g, ' '), 90) : null
  const base = { unidad: COMANDO, propia, detalle }
  const zona = zonaDe(cmd)
  const familia = (f: typeof FAMILIAS_BASH[number]): Intencion => ({ ...base, clave: `bash:${f.clave}`, pasado: tr(f.pasado), presente: tr(f.presente) })
  // Primero las familias que nombran un servicio o una verificación (pruebas, calendario, correo…); luego, si el
  // comando empieza leyendo archivos, es una lectura aunque al final mire `git status`; luego el resto.
  const fuertes = FAMILIAS_BASH.slice(0, FUERTES)
  for (const f of fuertes) if (f.re.test(nucleo)) return familia(f)
  if (SOLO_LECTURA.test(nucleo)) {
    return zona
      ? { ...base, clave: `leer:${zona}`, pasado: tr('Revisó {zona}', { zona: zonaTr(zona) }), presente: tr('Revisando {zona}', { zona: zonaTr(zona) }) }
      : { ...base, clave: 'leer:archivos', pasado: tr('Revisó archivos'), presente: tr('Revisando archivos') }
  }
  for (const f of FAMILIAS_BASH.slice(FUERTES)) if (f.re.test(nucleo)) return familia(f)
  const carpeta = /scripts\/([\w-]+)/.exec(cmd)?.[1]
  if (/^(python3?|node|tsx|bash|sh|zsh|npx)\s/.test(nucleo) && (carpeta || zona)) {
    const lugar = carpeta ?? zonaTr(zona!)
    return { ...base, clave: `script:${carpeta ?? zona}`, pasado: contraer(tr('Corrió scripts de {lugar}', { lugar })), presente: contraer(tr('Corriendo un script de {lugar}', { lugar })) }
  }
  return { ...base, clave: 'bash:otro', pasado: tr('Corrió comandos'), presente: tr('Corriendo un comando') }
}

/** Servidores MCP conocidos, en palabras de Daniel. */
const MCP: Record<string, { pasado: string; presente: string; clave?: string }> = {
  supabase: { pasado: trMarca('Consultó la base de datos'), presente: trMarca('Consultando la base de datos'), clave: 'bash:base' },
  polar: { pasado: trMarca('Consultó Polar'), presente: trMarca('Consultando Polar') },
  claude_ai_Gmail: { pasado: trMarca('Revisó el correo'), presente: trMarca('Revisando el correo'), clave: 'bash:correo' },
  gmail: { pasado: trMarca('Revisó el correo'), presente: trMarca('Revisando el correo'), clave: 'bash:correo' },
  claude_ai_Google_Calendar: { pasado: trMarca('Revisó el calendario'), presente: trMarca('Revisando el calendario'), clave: 'bash:calendario' },
  google_calendar: { pasado: trMarca('Revisó el calendario'), presente: trMarca('Revisando el calendario'), clave: 'bash:calendario' },
  claude_ai_Google_Drive: { pasado: trMarca('Revisó Drive'), presente: trMarca('Revisando Drive'), clave: 'bash:drive' },
  google: { pasado: trMarca('Usó Google'), presente: trMarca('Usando Google') },
  'google-workspace': { pasado: trMarca('Usó Google'), presente: trMarca('Usando Google') },
  claude_ai_vidIQ_for_Claude: { pasado: trMarca('Consultó YouTube'), presente: trMarca('Consultando YouTube') },
  claude_ai_Canva: { pasado: trMarca('Trabajó en Canva'), presente: trMarca('Trabajando en Canva') },
  claude_ai_Claude_Docs: { pasado: trMarca('Trabajó en un documento'), presente: trMarca('Trabajando en un documento') },
  claude_ai_Notion: { pasado: trMarca('Revisó Notion'), presente: trMarca('Revisando Notion') },
  claude_ai_Linear: { pasado: trMarca('Revisó Linear'), presente: trMarca('Revisando Linear') },
  claude_ai_Fireflies: { pasado: trMarca('Revisó las reuniones grabadas'), presente: trMarca('Revisando las reuniones grabadas') },
  'claude-in-chrome': { pasado: trMarca('Usó el navegador'), presente: trMarca('Usando el navegador'), clave: 'manos:web' },
  todoist: { pasado: trMarca('Revisó Todoist'), presente: trMarca('Revisando Todoist'), clave: 'bash:todoist' },
}

/** `mcp__servidor__herramienta` (Claude) o `servidor_herramienta` (Codex, solo para los servidores propios). */
function partesMcp(toolName: string): [string, string] | null {
  const m = /^mcp__(.+?)__(.+)$/.exec(toolName)
  if (m) return [m[1], m[2]]
  const c = /^(cabina|manos)_(.+)$/.exec(toolName)
  return c ? [c[1], c[2]] : null
}

const servidorLegible = (s: string) => s.replace(/^claude_ai_/, '').replace(/_for_Claude$/, '').replace(/[_-]+/g, ' ').trim()

function str(o: Record<string, unknown> | null, ...campos: string[]): string | null {
  for (const c of campos) { const v = o?.[c]; if (typeof v === 'string' && v.trim()) return v.trim() }
  return null
}

function intencionDe(tool: ToolCall, crudo: string | undefined): Intencion {
  let input: Record<string, unknown> | null = null
  try { const v = crudo ? JSON.parse(crudo) : null; input = v && typeof v === 'object' && !Array.isArray(v) ? v : null } catch { /* JSON parcial mientras llega */ }
  // Con el JSON aún parcial (llega por deltas), el campo se rescata del texto crudo.
  const campo = (c: string) => str(input, c) ?? new RegExp(`"${c}"\\s*:\\s*"([^"]*)`, 's').exec(crudo ?? '')?.[1] ?? null
  const n = tool.toolName

  if (n === 'Bash' || n === 'BashOutput' || n === 'shell' || n === 'exec_command' || n === 'PowerShell') return intencionBash(input, crudo)

  if (n === 'Read' || n === 'Grep' || n === 'Glob' || n === 'LS' || n === 'NotebookRead') {
    const ruta = campo('file_path') ?? campo('path') ?? ''
    const patron = campo('pattern')
    const zona = zonaDe(ruta) ?? (patron ? zonaDe(patron) : null)
    const unidad = n === 'Read' ? ARCHIVO : BUSQUEDA
    const detalle = n === 'Read' ? (ruta ? ruta.split('/').slice(-2).join('/') : null) : (patron ? corto(patron, 60) : null)
    const buscado = patron ? corto(patron, 40) : ''
    const propia: Frase | null = n === 'Read' && zona === 'tus adjuntos' ? { pasado: tr('Miró tu adjunto'), presente: tr('Mirando tu adjunto') }
      : n === 'Read' && ruta ? { pasado: tr('Leyó {archivo}', { archivo: nombreArchivo(ruta) }), presente: tr('Leyendo {archivo}', { archivo: nombreArchivo(ruta) }) }
      : n === 'Grep' && patron ? (zona
        ? { pasado: tr('Buscó «{patron}» en {zona}', { patron: buscado, zona: zonaTr(zona) }), presente: tr('Buscando «{patron}» en {zona}', { patron: buscado, zona: zonaTr(zona) }) }
        : { pasado: tr('Buscó «{patron}»', { patron: buscado }), presente: tr('Buscando «{patron}»', { patron: buscado }) })
      : null
    return zona
      ? { clave: `leer:${zona}`, pasado: tr('Revisó {zona}', { zona: zonaTr(zona) }), presente: tr('Revisando {zona}', { zona: zonaTr(zona) }), unidad, propia, detalle }
      : { clave: 'leer:archivos', pasado: n === 'Read' ? tr('Leyó archivos') : tr('Buscó en los archivos'), presente: n === 'Read' ? tr('Leyendo archivos') : tr('Buscando en los archivos'), unidad, propia, detalle }
  }

  if (n === 'Edit' || n === 'Write' || n === 'MultiEdit' || n === 'NotebookEdit') {
    const ruta = campo('file_path') ?? campo('notebook_path') ?? ''
    const zona = zonaDe(ruta)
    const archivo = nombreArchivo(ruta)
    const propia = ruta ? (n === 'Write'
      ? { pasado: tr('Escribió {archivo}', { archivo }), presente: tr('Escribiendo {archivo}', { archivo }) }
      : { pasado: tr('Editó {archivo}', { archivo }), presente: tr('Editando {archivo}', { archivo }) }) : null
    return { clave: `editar:${zona ?? 'archivos'}`, pasado: zona ? tr('Editó {zona}', { zona: zonaTr(zona) }) : tr('Editó archivos'), presente: zona ? tr('Editando {zona}', { zona: zonaTr(zona) }) : tr('Editando archivos'), unidad: ARCHIVO, propia, detalle: ruta ? ruta.split('/').slice(-2).join('/') : null }
  }

  if (n === 'WebSearch' || n === 'WebFetch') {
    const q = campo('query'), url = campo('url')
    let host: string | null = null
    try { host = url ? new URL(url).hostname.replace(/^www\./, '') : null } catch { host = null }
    const propia = n === 'WebSearch' && q ? { pasado: tr('Buscó «{patron}»', { patron: corto(q, 48) }), presente: tr('Buscando «{patron}»', { patron: corto(q, 48) }) }
      : host ? { pasado: tr('Leyó {archivo}', { archivo: host }), presente: tr('Leyendo {archivo}', { archivo: host }) } : null
    return { clave: 'web', pasado: tr('Investigó en la web'), presente: tr('Investigando en la web'), unidad: n === 'WebSearch' ? BUSQUEDA : trMarcas(['página', 'páginas']), propia, detalle: q ? corto(q, 60) : url ? corto(url, 60) : null }
  }

  if (n === 'Agent' || n === 'Task' || n === 'Workflow') {
    const d = campo('description') ?? campo('name')
    return { clave: 'agentes', pasado: tr('Delegó en agentes'), presente: tr('Delegando en un agente'), unidad: trMarcas(['agente', 'agentes']), agente: true, propia: d ? { pasado: tr('Delegó: {tarea}', { tarea: corto(d, 60) }), presente: tr('Delegando: {tarea}', { tarea: corto(d, 60) }) } : null, detalle: d ? corto(d, 60) : null }
  }
  if (n === 'SendMessage' || n === 'TaskStop' || n === 'TaskOutput') {
    return { clave: 'agentes', pasado: tr('Coordinó a sus agentes'), presente: tr('Coordinando a sus agentes'), unidad: PASO, agente: true, propia: null, detalle: null }
  }
  if (n === 'TodoWrite') return { clave: 'plan', pasado: tr('Ordenó su plan'), presente: tr('Ordenando su plan'), unidad: trMarcas(['cambio', 'cambios']), propia: null, detalle: null }
  if (n === 'Skill') {
    const s = campo('skill') ?? campo('name')
    return { clave: 'skill', pasado: tr('Consultó skills'), presente: tr('Consultando una skill'), unidad: trMarcas(['skill', 'skills']), propia: s ? { pasado: tr('Consultó la skill {skill}', { skill: s }), presente: tr('Consultando la skill {skill}', { skill: s }) } : null, detalle: s }
  }
  if (n === 'AskUserQuestion') return { clave: 'pregunta', pasado: tr('Te hizo una pregunta'), presente: tr('Preparando una pregunta'), unidad: trMarcas(['pregunta', 'preguntas']), propia: null, detalle: null }

  // Una vista de la Cabina solo llega al rastro si falló (entraAlRastro): se nombra lo que intentó, con la ruta de detalle.
  const cabina = verboDe(n)
  if (cabina) {
    const detalle = campo('ruta') ?? campo('vista') ?? campo('destino')
    return cabina === 'mostrar'
      ? { clave: 'cabina:mostrar', pasado: tr('Intentó mostrar una vista'), presente: tr('Preparando una vista'), unidad: trMarcas(['vista', 'vistas']), propia: null, detalle: detalle ? corto(detalle, 70) : null }
      : { clave: 'cabina:abrir', pasado: tr('Intentó llevarte a una sección'), presente: tr('Preparando la navegación'), unidad: PASO, propia: null, detalle: detalle ? corto(detalle, 70) : null }
  }

  const mcp = partesMcp(n)
  if (mcp) {
    const [servidor, herramienta] = mcp
    const primero = (() => { const m = /"[^"]+"\s*:\s*"([^"]{1,80})/.exec(crudo ?? ''); return m ? corto(m[1], 60) : null })()
    if (servidor === 'cabina') {
      if (/^(delegar|retomar|cerrar|detener|atender)$/.test(herramienta)) {
        const nombre = campo('nombre')
        const verbos: Record<string, [string, string]> = { delegar: [tr('Delegó en agentes'), tr('Delegando en un agente')], retomar: [tr('Retomó a un agente'), tr('Retomando a un agente')], cerrar: [tr('Cerró agentes'), tr('Cerrando un agente')], detener: [tr('Detuvo a un agente'), tr('Deteniendo a un agente')], atender: [tr('Atendió a sus agentes'), tr('Atendiendo a sus agentes')] }
        const [p, pr] = verbos[herramienta]
        return { clave: 'agentes', pasado: p, presente: pr, unidad: herramienta === 'delegar' ? trMarcas(['agente', 'agentes']) : PASO, agente: true, propia: herramienta === 'delegar' && nombre ? { pasado: tr('Delegó: {tarea}', { tarea: corto(nombre, 60) }), presente: tr('Delegando: {tarea}', { tarea: corto(nombre, 60) }) } : null, detalle: nombre ? corto(nombre, 60) : primero }
      }
      if (herramienta === 'despertador') return { clave: 'cabina:despertador', pasado: tr('Programó un despertador'), presente: tr('Programando un despertador'), unidad: trMarcas(['despertador', 'despertadores']), propia: null, detalle: primero }
      return { clave: 'cabina', pasado: tr('Usó la Cabina'), presente: tr('Usando la Cabina'), unidad: PASO, propia: null, detalle: primero }
    }
    if (servidor === 'manos') {
      if (herramienta === 'encargar') {
        const pedido = campo('pedido')
        return { clave: 'manos:encargar', pasado: tr('Encargó una tarea en pantalla'), presente: tr('Haciendo una tarea en pantalla'), unidad: trMarcas(['encargo', 'encargos']), propia: null, detalle: pedido ? corto(pedido, 70) : primero }
      }
      if (/^web_/.test(herramienta)) return { clave: 'manos:web', pasado: tr('Navegó en la web'), presente: tr('Navegando en la web'), unidad: PASO, propia: null, detalle: campo('url') ?? primero }
      return { clave: 'manos:pantalla', pasado: tr('Operó la computadora'), presente: tr('Operando la computadora'), unidad: PASO, propia: null, detalle: primero }
    }
    const conocido = Object.hasOwn(MCP, servidor) ? MCP[servidor] : undefined
    if (conocido) return { clave: conocido.clave ?? `mcp:${servidor}`, pasado: tr(conocido.pasado), presente: tr(conocido.presente), unidad: PASO, propia: null, detalle: primero }
    const legible = servidorLegible(servidor)
    return { clave: `mcp:${servidor}`, pasado: tr('Usó {herramienta}', { herramienta: legible }), presente: tr('Usando {herramienta}', { herramienta: legible }), unidad: PASO, propia: null, detalle: primero }
  }

  return { clave: `tool:${n}`, pasado: tr('Usó {herramienta}', { herramienta: n }), presente: tr('Usando {herramienta}', { herramienta: n }), unidad: PASO, propia: null, detalle: null }
}

// ─── Agrupar ────────────────────────────────────────────────────────────────

const plural = (n: number, [uno, varios]: [string, string]) => `${n} ${tr(n === 1 ? uno : varios)}`

function estadoDe(tool: ToolCall, output: ToolOutput | undefined): EstadoPaso {
  if (output?.isError || /^(denied|interrupted|cancelled)$/.test(output?.kind ?? '')) return 'error'
  return !output && tool.status === 'running' ? 'corriendo' : 'listo'
}

/** Lecturas y ediciones seguidas se funden aunque cambien de carpeta: la intención es la misma (investigar, editar). */
const fusionDe = (clave: string) => /^(leer|editar):/.test(clave) ? clave.split(':')[0] : clave
const zonaDeClave = (clave: string) => { const z = clave.split(':').slice(1).join(':'); return z && z !== 'archivos' ? z : null }

/** «la memoria» · «la memoria y las skills» · «la memoria, las skills y más». */
function listaZonas(todas: string[]): string {
  // «el código del servidor» + «el código de la app» = el mismo repositorio: se dice una vez.
  const codigo = todas.filter(z => z.startsWith('el código'))
  const zonas = codigo.length > 1 ? [...todas.filter(z => !z.startsWith('el código')), trMarca('el código de Arbrain')] : todas
  if (zonas.length <= 1) return zonas[0] ? zonaTr(zonas[0]) : tr('archivos')
  if (zonas.length === 2) return tr('{a} y {b}', { a: zonaTr(zonas[0]), b: zonaTr(zonas[1]) })
  return tr('{a}, {b} y más', { a: zonaTr(zonas[0]), b: zonaTr(zonas[1]) })
}

/** Las herramientas del turno, en orden, agrupadas por intención cuando son consecutivas. */
export function agruparHerramientas(msg: Pick<ChatMessage, 'toolCalls' | 'toolInputs' | 'toolOutputs'>): GrupoRastro[] {
  const grupos: { clave: string; intenciones: Intencion[]; llamadas: LlamadaRastro[] }[] = []
  for (const tool of msg.toolCalls ?? []) {
    const output = msg.toolOutputs?.[tool.toolId]
    if (!entraAlRastro(tool.toolName, output)) continue
    const input = msg.toolInputs?.[tool.toolId]
    const it = intencionDe(tool, input)
    const estado = estadoDe(tool, output)
    const llamada: LlamadaRastro = {
      tool, input, output, estado, accion: accionPublica(tool, it), detalle: it.detalle, especifica: !!it.propia,
      unidad: tr(it.unidad[0]).charAt(0).toUpperCase() + tr(it.unidad[0]).slice(1),
      etiqueta: estado === 'corriendo' ? (it.propia?.presente ?? it.presente) : (it.propia?.pasado ?? it.pasado),
    }
    const clave = fusionDe(it.clave)
    const ultimo = grupos.at(-1)
    if (ultimo && ultimo.clave === clave) { ultimo.intenciones.push(it); ultimo.llamadas.push(llamada) }
    else grupos.push({ clave, intenciones: [it], llamadas: [llamada] })
  }
  return grupos.map(({ clave, intenciones, llamadas }) => {
    const estado: EstadoPaso = llamadas.some(l => l.estado === 'corriendo') ? 'corriendo' : llamadas.some(l => l.estado === 'error') ? 'error' : 'listo'
    const n = llamadas.length
    const primera = intenciones[0]
    // Base del grupo: la de su primera llamada, o la lista de carpetas si es una lectura/edición que recorrió varias.
    let base: Frase = { pasado: primera.pasado, presente: primera.presente }
    if ((clave === 'leer' || clave === 'editar') && n > 1) {
      const zonas = [...new Set(intenciones.map(i => zonaDeClave(i.clave)).filter((z): z is string => !!z))]
      const lista = listaZonas(zonas)
      base = clave === 'leer'
        ? { pasado: tr('Revisó {zona}', { zona: lista }), presente: tr('Revisando {zona}', { zona: lista }) }
        : { pasado: tr('Editó {zona}', { zona: lista }), presente: tr('Editando {zona}', { zona: lista }) }
    }
    let etiqueta: string
    if (estado === 'corriendo') {
      const it = intenciones[llamadas.findIndex(l => l.estado === 'corriendo')]
      // Mientras corre, lo específico de la llamada en curso dice más (si tiene descripción en español o archivo).
      etiqueta = `${it.propia?.presente ?? (n === 1 ? it.presente : base.presente)}…`
    } else if (n === 1) {
      etiqueta = primera.propia?.pasado ?? primera.pasado
    } else if (clave === 'bash:otro' && primera.propia) {
      // Comandos sin familia conocida: la descripción en español de Levy dice más que «Corrió comandos».
      etiqueta = primera.propia.pasado
    } else {
      etiqueta = base.pasado
    }
    const unidades = new Set(intenciones.map(i => i.unidad.join('|')))
    const unidad = unidades.size === 1 ? primera.unidad : PASO
    return {
      id: llamadas[0].tool.toolId, clave, llamadas, estado, etiqueta,
      cuenta: n > 1 ? plural(n, unidad) : null,
      agente: !!primera.agente,
    }
  })
}

// ─── Razonamiento ───────────────────────────────────────────────────────────

const RE_THINKING = /<!--thinking-->([\s\S]*?)(?:<!--\/thinking-->|$)/g

/**
 * Separa el razonamiento de la respuesta. Las sesiones CLI recargadas traen el pensamiento fundido en `content`
 * como `<!--thinking-->…<!--/thinking-->`: va al rastro plegado, no encima de la respuesta. El texto queda intacto.
 */
export function separarRazonamiento(msg: Pick<ChatMessage, 'content' | 'thinking'>): { razonamiento: string; respuesta: string } {
  const partes: string[] = []
  if (msg.thinking?.trim()) partes.push(msg.thinking.trim())
  const respuesta = (msg.content ?? '').replace(RE_THINKING, (_, t: string) => { if (t.trim()) partes.push(t.trim()); return '' })
  return { razonamiento: partes.join('\n\n'), respuesta: respuesta.replace(/^\s*\n+/, '').replace(/\n{3,}/g, '\n\n') }
}

// ─── Conteo, agentes y línea viva ───────────────────────────────────────────

/** Pasos del turno = llamadas que se pueden auditar en el rastro (sin las vistas de la Cabina ni las internas). */
export function contarPasos(msg: Pick<ChatMessage, 'toolCalls'> & Partial<Pick<ChatMessage, 'toolOutputs'>>): number {
  return (msg.toolCalls ?? []).filter(t => entraAlRastro(t.toolName, msg.toolOutputs?.[t.toolId])).length
}

/** «2 pasos» · «1 paso». */
export const textoPasos = (n: number) => plural(n, PASO)

const LLAMA_AGENTE = /^(Agent|Task|Workflow)$|^mcp__cabina__(delegar|retomar)$|^cabina_(delegar|retomar)$/

/** Agentes que trabajan ahora para este turno: tareas vivas del SDK, o, si no hay, llamadas de delegar en curso. */
export function agentesTrabajando(msg: Pick<ChatMessage, 'tasks' | 'toolCalls'>): number {
  const tareas = (msg.tasks ?? []).filter(esViva).length
  if (tareas) return tareas
  return (msg.toolCalls ?? []).filter(t => t.status === 'running' && LLAMA_AGENTE.test(t.toolName)).length
}

/** «2 agentes trabajando» · «1 agente trabajando». */
export const textoAgentes = (n: number) => trn(n, '{n} agente trabajando', '{n} agentes trabajando')

/** Solo frases del catálogo. La descripción, los nombres libres, la ruta y el comando pueden contener secretos. */
function accionPublica(tool: ToolCall, intencion: Intencion): string {
  const n = tool.toolName
  if (n === 'ImageGeneration') return tr('Generando una imagen')
  if (n === 'ViewImage' || n === 'view_image') return tr('Revisando una imagen')
  if (n === 'apply_patch' || n === 'ApplyPatch') return tr('Editando archivos')
  if (n === 'web_search') return tr('Investigando en la web')
  if (n === 'Write') return tr('Escribiendo archivo')
  if (n === 'Grep') return tr('Buscando en el código')
  if (n === 'Glob') return tr('Buscando archivos')
  if (n === 'Read') return tr('Leyendo archivos')
  if (n === 'Bash' || n === 'BashOutput' || n === 'shell' || n === 'exec_command' || n === 'PowerShell') {
    const clave = intencion.clave
    const familia = FAMILIAS_BASH.find(f => clave === 'bash:' + f.clave)
    if (familia) return tr(familia.presente)
    return clave.startsWith('leer:') ? tr('Revisando archivos') : tr('Corriendo un comando')
  }
  const mcp = partesMcp(n)
  if (mcp && !['manos', 'cabina'].includes(mcp[0]) && !Object.hasOwn(MCP, mcp[0])) return tr('Usando una herramienta')
  if (intencion.clave.startsWith('tool:')) return tr('Usando una herramienta')
  // Incluso una zona puede contener el nombre libre de una app.
  return intencionDe(tool, undefined).presente
}

/**
 * Una línea en español de qué hace Levy AHORA. Del grupo en curso si hay herramienta corriendo; si escribe, lo dice;
 * si solo piensa, «Pensando cómo responder» (o «el siguiente paso» si ya usó herramientas). Nunca texto del SDK.
 */
export function lineaViva(msg: Pick<ChatMessage, 'toolCalls' | 'toolInputs' | 'toolOutputs' | 'content' | 'status' | 'tasks' | 'streaming' | 'questionPrompts'> & { thinking?: string }, pasos?: readonly { estado: string; accion: string }[]): string {
  if (msg.questionPrompts?.some(q => q.status === 'pending')) return tr('Esperando tu respuesta')
  if (msg.status === 'compacting') return tr('Compactando el contexto')
  const acciones = pasos ?? agruparHerramientas(msg).flatMap(g => g.llamadas)
  const enCurso = acciones.findLast(a => a.estado === 'corriendo')
  if (enCurso) return enCurso.accion
  const respuesta = separarRazonamiento({ content: msg.content ?? '' }).respuesta.trim()
  if (respuesta) return tr('Escribiendo la respuesta')
  const agentes = agentesTrabajando(msg)
  if (agentes) return agentes === 1 ? tr('Esperando a su agente') : tr('Esperando a sus {n} agentes', { n: agentes })
  return acciones.length ? tr('Pensando el siguiente paso') : tr('Pensando cómo responder')
}

/** ¿Hay algo que poner en «Cómo lo hice»? (razonamiento, plan, herramientas, tareas o resúmenes del SDK). */
export function hayRastro(msg: Pick<ChatMessage, 'content' | 'thinking' | 'toolCalls' | 'todos' | 'tasks' | 'toolSummaries'> & Partial<Pick<ChatMessage, 'toolOutputs'>>): boolean {
  return !!separarRazonamiento(msg).razonamiento
    || contarPasos(msg) > 0
    || !!msg.todos?.length || !!msg.tasks?.length || !!msg.toolSummaries?.length
}

// ─── Cronología: razonamiento y herramientas intercalados (25 oct 2026, 08:39) ──────────────────────────────────────
//
// Daniel: «un toggle simple "Razonamiento" ARRIBA del mensaje que al abrirse muestre el razonamiento y las herramientas
// en su lugar cronológico correcto». `thinking` es un solo string acumulado: la cronología guarda offsets sobre él (no
// duplica texto) y el id de cada herramienta, en el orden en que llegaron. La graban useChat (en vivo) y el servidor
// (snapshot persistido). Turnos viejos sin cronología: el razonamiento entero primero y luego las herramientas.

// Texto (15 dic 2026, turno estilo T3): cada bloque de texto de Levy es su propio paso, con su texto dentro. No son offsets
// sobre `content` porque al terminar `content` pasa a ser solo el texto final (el `result` del SDK trae el último bloque):
// sin esto, los textos intermedios se perdían o se pegaban sin espacio («Ahora lo configuro.Lo configuro: …»).
export type PasoCronologia =
  | { tipo: 'pensamiento'; desde: number; hasta: number }
  | { tipo: 'herramienta'; toolId: string }
  | { tipo: 'texto'; texto: string }

/** Anota `largo` caracteres de pensamiento que empiezan en `desde`; si siguen al último tramo de pensamiento, lo alarga. */
export function anotarPensamiento(c: PasoCronologia[], desde: number, largo: number): void {
  if (largo <= 0) return
  const ultimo = c[c.length - 1]
  if (ultimo?.tipo === 'pensamiento' && ultimo.hasta === desde) ultimo.hasta = desde + largo
  else c.push({ tipo: 'pensamiento', desde, hasta: desde + largo })
}

/** Anota el arranque de una herramienta (una sola vez por id). */
export function anotarHerramienta(c: PasoCronologia[], toolId: string): void {
  if (!c.some(p => p.tipo === 'herramienta' && p.toolId === toolId)) c.push({ tipo: 'herramienta', toolId })
}

/** Separador entre bloques de texto: el texto acumulado ya trae algo y no termina en salto de párrafo. */
const SEPARADOR = '\n\n'

/**
 * Anota un trozo de texto de Levy y devuelve lo que se suma al texto acumulado del turno. Si el último paso es texto, lo
 * alarga; si no (vino de una herramienta o de pensar), abre un bloque nuevo y, si ya había texto, le antepone un salto de
 * párrafo: así el texto vivo nunca pega dos bloques («configuro.Lo configuro»). El paso se reemplaza, no se muta: las
 * copias de la cronología que ya pintó React no cambian por debajo.
 */
export function anotarTexto(c: PasoCronologia[], delta: string, acumulado: string): string {
  if (!delta) return ''
  const ultimo = c[c.length - 1]
  if (ultimo?.tipo === 'texto') { c[c.length - 1] = { tipo: 'texto', texto: ultimo.texto + delta }; return delta }
  c.push({ tipo: 'texto', texto: delta })
  const pegado = !acumulado || /\n\s*\n\s*$/.test(acumulado) || /^\s*\n\s*\n/.test(delta)
  return pegado ? delta : SEPARADOR + delta
}

export type Tramo = { tipo: 'pensamiento'; texto: string } | { tipo: 'herramientas'; grupos: GrupoRastro[] } | { tipo: 'texto'; texto: string }

/**
 * La línea de tiempo del turno: pensamiento → herramientas → pensamiento… en el orden real. Dentro de cada tramo de
 * herramientas seguidas se mantiene la agrupación por intención. Sin cronología (turnos viejos, sesiones CLI con el
 * razonamiento fundido en `content`): el razonamiento entero primero y luego las herramientas, sin inventar orden.
 */
export function lineaDeTiempo(msg: Partial<Pick<ChatMessage, 'content' | 'thinking' | 'toolCalls' | 'toolInputs' | 'toolOutputs' | 'cronologia'>>): Tramo[] {
  const tramos: Tramo[] = []
  const pensar = (texto: string) => {
    const t = texto.trim()
    if (!t) return
    const ultimo = tramos[tramos.length - 1]
    if (ultimo?.tipo === 'pensamiento') ultimo.texto += `\n\n${t}`
    else tramos.push({ tipo: 'pensamiento', texto: t })
  }
  // Dos bloques de texto quedan juntos solo si lo que los separaba no entra al rastro (una vista de la Cabina): un párrafo.
  const escribir = (texto: string) => {
    const t = separarRazonamiento({ content: texto }).respuesta.trim()
    if (!t) return
    const ultimo = tramos[tramos.length - 1]
    if (ultimo?.tipo === 'texto') ultimo.texto += `\n\n${t}`
    else tramos.push({ tipo: 'texto', texto: t })
  }
  const llamadas = msg.toolCalls ?? []
  const porId = new Map(llamadas.map(t => [t.toolId, t]))
  const herramientas = (ids: string[]) => {
    const grupos = agruparHerramientas({ ...msg, toolCalls: ids.map(id => porId.get(id)!).filter(Boolean) })
    if (grupos.length) tramos.push({ tipo: 'herramientas', grupos })
  }
  // Razonamiento fundido en `content` (sesiones CLI recargadas): siempre sin cronología, va primero.
  const fundido = separarRazonamiento({ content: msg.content ?? '' }).razonamiento
  const thinking = msg.thinking ?? ''
  const cron = msg.cronologia ?? []
  if (!cron.length) {
    pensar(fundido); pensar(thinking); herramientas(llamadas.map(t => t.toolId))
    return tramos
  }
  pensar(fundido)
  const usadas = new Set<string>()
  let pendientes: string[] = []
  let leido = 0
  for (const paso of cron) {
    if (paso.tipo === 'herramienta') {
      if (porId.has(paso.toolId) && !usadas.has(paso.toolId)) { pendientes.push(paso.toolId); usadas.add(paso.toolId) }
      continue
    }
    if (paso.tipo === 'texto') {
      if (!paso.texto?.trim()) continue
      if (pendientes.length) { herramientas(pendientes); pendientes = [] }
      escribir(paso.texto)
      continue
    }
    if (paso.tipo !== 'pensamiento') continue
    const desde = Math.max(0, Math.min(paso.desde, thinking.length)), hasta = Math.max(desde, Math.min(paso.hasta, thinking.length))
    if (hasta <= desde) continue
    if (pendientes.length) { herramientas(pendientes); pendientes = [] }
    pensar(thinking.slice(desde, hasta))
    leido = Math.max(leido, hasta)
  }
  // Lo que llegó antes de grabar la cronología no convierte la respuesta en avance.
  const final = cron.at(-1)?.tipo === 'texto' && tramos.at(-1)?.tipo === 'texto' ? tramos.pop() : undefined
  pendientes.push(...llamadas.map(t => t.toolId).filter(id => !usadas.has(id)))
  if (pendientes.length) herramientas(pendientes)
  if (leido < thinking.length) pensar(thinking.slice(leido))
  if (final) tramos.push(final)
  return tramos
}

// ─── El turno plegado, estilo T3 (15 dic 2026, Daniel: «Si me gusta… lo que propones») ─────────────────────────────────
//
// La separación sirve también a voz y copia. Solo actividadPublica proyecta el trabajo visible.

export interface TurnoPlegado {
  /** Cronología previa a la respuesta. No se debe mostrar en crudo. */
  trabajo: Tramo[]
  /** La respuesta: el texto final. En vivo, el bloque que se escribe después del último paso (puede ser el final). */
  respuesta: string
}

type TurnoParaPlegar = Partial<Pick<ChatMessage, 'content' | 'thinking' | 'toolCalls' | 'toolInputs' | 'toolOutputs' | 'cronologia' | 'streaming' | 'runtimeItems'>>

// El texto del tramo llega recortado. El acumulado puede conservar espacios antes del salto.
const empiezaConBloque = (texto: string, bloque: string) =>
  texto === bloque || (texto.startsWith(bloque) && /^\s*\n\s*\n/.test(texto.slice(bloque.length)))

/** Codex puede concatenar varios mensajes sin una herramienta intermedia. La fase nativa
 * solo identifica bloques completos del texto público, nunca aporta contenido a la vista.
 * Las llaves del snapshot no tienen orden y cada coincidencia se consume una sola vez. */
function separarAvances(trabajo: Tramo[], cola: string, items: ChatMessage['runtimeItems']): string {
  if (!cola || !items) return cola
  const avances = Object.values(items)
    .filter(i => i?.kind === 'agentMessage' && i.phase === 'commentary' && typeof i.text === 'string')
    .map(i => separarRazonamiento({ content: String(i.text) }).respuesta.trim()).filter(Boolean)
    .sort((a, b) => b.length - a.length)
  if (!avances.length) return cola
  const consumir = (texto: string, agregar: boolean) => {
    while (texto) {
      const indice = avances.findIndex(a => empiezaConBloque(texto, a))
      if (indice < 0) break
      const [avance] = avances.splice(indice, 1)
      if (agregar) trabajo.push({ tipo: 'texto', texto: texto.slice(0, avance.length) })
      texto = texto.slice(avance.length).trimStart()
    }
    return texto
  }
  for (const t of trabajo) if (t.tipo === 'texto') consumir(t.texto, false)
  return consumir(cola, true)
}

/**
 * Parte el turno en trabajo (plegable) y respuesta. Sin pasos de texto (turnos de antes del 15 dic, sesiones CLI) la
 * respuesta es `content` entero, como siempre. Con ellos: la cola de textos tras el último paso que no es texto es la
 * respuesta; en vivo, tal cual llega. Terminado manda `content` (lo que se guardó, se copia y se escucha); si trae al
 * principio los textos intermedios (Codex los une en su resultado) se quitan, porque ya viven en el trabajo. Un turno
 * nunca queda en blanco: si no queda respuesta, el último texto que Levy dijo sale del pliegue y la es.
 */
export function plegarTurno(msg: TurnoParaPlegar): TurnoPlegado {
  const tramos = lineaDeTiempo(msg)
  const base = separarRazonamiento({ content: msg.content ?? '' }).respuesta
  if (!tramos.some(t => t.tipo === 'texto')) return { trabajo: tramos, respuesta: base }
  let corte = tramos.length
  while (corte > 0 && tramos[corte - 1].tipo === 'texto') corte--
  const trabajo = tramos.slice(0, corte)
  const textoFinal = tramos.slice(corte).map(t => t.tipo === 'texto' ? t.texto : '').join(SEPARADOR)
  const cola = separarAvances(trabajo, textoFinal, msg.runtimeItems)
  if (msg.streaming) return { trabajo, respuesta: cola }
  let respuesta = base.trim()
  for (const t of trabajo) {
    if (t.tipo !== 'texto') continue
    const r = respuesta.trimStart()
    if (r === cola) break
    if (empiezaConBloque(r, t.texto)) respuesta = r.slice(t.texto.length)
  }
  respuesta = respuesta.trim() || cola
  if (!respuesta) {
    const ultimo = trabajo.map(t => t.tipo).lastIndexOf('texto')
    if (ultimo >= 0) { const [t] = trabajo.splice(ultimo, 1); respuesta = t.tipo === 'texto' ? t.texto : '' }
  }
  return { trabajo, respuesta }
}

/** ¿Hay algo que plegar? Pensamiento, textos intermedios, herramientas, plan, tareas o resúmenes del SDK. */
export function hayTrabajo(msg: TurnoParaPlegar & Partial<Pick<ChatMessage, 'todos' | 'tasks' | 'toolSummaries'>>, plegado = plegarTurno(msg)): boolean {
  return plegado.trabajo.length > 0 || !!msg.todos?.length || !!msg.tasks?.length || !!msg.toolSummaries?.length
}

// ─── Un ícono por tipo de acción (mapa de T3 Code) ───────────────────────────────────────────────────────────────────
//
// comando = Terminal · leer = Eye · editar = SquarePen · web = Globe · buscar en código = Search · subagente = Bot ·
// razonamiento = Brain · mezcla = Hammer · otro = Wrench · tareas = ListTodo · error = CircleAlert. La etiqueta sigue
// siendo la nuestra, por intención y en español («Revisó el calendario · 5 comandos»); el ícono dice QUÉ tipo de acción.

export type TipoAccion = 'comando' | 'leer' | 'editar' | 'web' | 'buscar' | 'agente' | 'razonamiento' | 'mezcla' | 'otro' | 'tareas' | 'error'

const BUSCA = /^(grep|rg|ag|ack|find|fd|locate)\b/
const NOMBRES_AGENTE = /^(Agent|Task|Workflow|SendMessage|TaskStop|TaskOutput)$/

/** Qué tipo de acción es una llamada (sin mirar si falló). */
export function tipoDeLlamada(l: Pick<LlamadaRastro, 'tool' | 'input'>): TipoAccion {
  const n = l.tool.toolName
  if (n === 'Bash' || n === 'BashOutput' || n === 'shell' || n === 'exec_command' || n === 'PowerShell') {
    let input: Record<string, unknown> | null = null
    try { const v = l.input ? JSON.parse(l.input) : null; input = v && typeof v === 'object' ? v : null } catch { /* parcial */ }
    const cmd = typeof input?.command === 'string' ? input.command : (/"command"\s*:\s*"([^"]*)/.exec(l.input ?? '')?.[1] ?? '')
    const nucleo = nucleoComando(cmd)
    if (BUSCA.test(nucleo)) return 'buscar'
    if (SOLO_LECTURA.test(nucleo)) return 'leer'
    return 'comando'
  }
  if (n === 'Read' || n === 'NotebookRead' || n === 'LS' || n === 'ViewImage' || n === 'view_image') return 'leer'
  if (n === 'Grep' || n === 'Glob') return 'buscar'
  if (n === 'Edit' || n === 'Write' || n === 'MultiEdit' || n === 'NotebookEdit' || n === 'apply_patch' || n === 'ApplyPatch') return 'editar'
  if (n === 'WebSearch' || n === 'WebFetch' || n === 'web_search') return 'web'
  if (n === 'TodoWrite') return 'tareas'
  if (NOMBRES_AGENTE.test(n)) return 'agente'
  const mcp = partesMcp(n)
  if (mcp) {
    const [servidor, herramienta] = mcp
    if (servidor === 'cabina' && /^(delegar|retomar|cerrar|detener|atender)$/.test(herramienta)) return 'agente'
    if ((servidor === 'manos' && /^web_/.test(herramienta)) || servidor === 'claude-in-chrome') return 'web'
  }
  return 'otro'
}

/** El tipo de un grupo: el de sus llamadas si es uno solo, «mezcla» si combina varios; «error» si falló. */
export function tipoDeGrupo(g: Pick<GrupoRastro, 'llamadas' | 'estado' | 'agente'>): TipoAccion {
  if (g.estado === 'error') return 'error'
  if (g.agente) return 'agente'
  const tipos = new Set(g.llamadas.map(tipoDeLlamada))
  return tipos.size === 1 ? [...tipos][0] : tipos.size ? 'mezcla' : 'otro'
}

// ─── Delegación: una línea, no una tarjeta (27 oct 2026) ────────────────────────────────────────────────────────────
//
// Daniel (18:17, con captura): «mandaste subagentes, me queda claro, pero eso se ve en prima de tool usage dentro de tu
// razonamiento». Al delegar, el chat dice «Lanzó 2 subagentes · Goal UX, Harness» con un punto de estado y un clic al
// Taller. La tarjeta grande de Trabajos queda para cuando él la pide (ver Cabina › CabinaDelMensaje).

export interface Delegados { nombres: string[]; estado: EstadoPaso; total: number }

/**
 * Los subagentes que Levy lanzó en este turno (cabina delegar, o Agent/Task del SDK), con su estado de lanzamiento.
 * Cuenta solo los que nacieron o siguen naciendo (2 nov 2026, Daniel: «veo que estás delegando a cuatro subagentes pero no
 * los veo»): la tarjeta decía «Lanzando 3» cuando dos llamadas fallaron por validación y la tercera repetía a la primera.
 * Un intento fallido o cancelado no suma, y el mismo nombre lanzado dos veces es un subagente. Si ninguno nació, es error.
 */
export function delegadosDe(msg: Pick<ChatMessage, 'toolCalls' | 'toolInputs' | 'toolOutputs'>): Delegados | null {
  const llamadas = (msg.toolCalls ?? []).filter(t => esDelegacion(t.toolName))
  if (!llamadas.length) return null
  const vivos = new Map<string, EstadoPaso>()
  let sinNombre = 0, fallidas = 0, lanzandoSinNombre = false
  for (const t of llamadas) {
    const estado = estadoDe(t, msg.toolOutputs?.[t.toolId])
    if (estado === 'error') { fallidas++; continue }
    const crudo = msg.toolInputs?.[t.toolId]
    let input: Record<string, unknown> | null = null
    try { const v = crudo ? JSON.parse(crudo) : null; input = v && typeof v === 'object' && !Array.isArray(v) ? v : null } catch { /* parcial */ }
    const nombre = str(input, 'nombre', 'description', 'name') ?? /"(?:nombre|description)"\s*:\s*"([^"]*)/.exec(crudo ?? '')?.[1] ?? null
    // «Goal UX: que la meta no entierre respuestas» → «Goal UX»: el nombre corto, el encargo completo vive en el Taller.
    if (!nombre) {
      // Mientras llegan los argumentos, la llamada sigue en curso aunque aún no tenga nombre.
      sinNombre++
      if (estado === 'corriendo') lanzandoSinNombre = true
      continue
    }
    const clave = corto(nombre.split(/[:·—(]/)[0].trim() || nombre, 28)
    // El repetido que ya nació manda sobre el que sigue en vuelo: «Lanzó», no «Lanzando».
    if (vivos.get(clave) !== 'listo') vivos.set(clave, estado)
  }
  const total = vivos.size + sinNombre
  if (!total) return { nombres: [], estado: 'error', total: fallidas }
  const estado: EstadoPaso = lanzandoSinNombre || [...vivos.values()].includes('corriendo') ? 'corriendo' : 'listo'
  return { nombres: [...vivos.keys()], estado, total }
}

/** «Lanzó 2 subagentes · Goal UX, Harness» · «Lanzando un subagente · Goal UX». */
export function textoDelegados(d: Delegados): string {
  const verbo = d.estado === 'corriendo' ? (d.total === 1 ? tr('Lanzando un subagente') : tr('Lanzando {n} subagentes', { n: d.total }))
    : d.estado === 'error' ? (d.total === 1 ? tr('No pudo lanzar el subagente') : tr('No pudo lanzar los {n} subagentes', { n: d.total }))
    : d.total === 1 ? tr('Lanzó un subagente') : tr('Lanzó {n} subagentes', { n: d.total })
  const nombres = d.nombres.length > 3 ? [...d.nombres.slice(0, 3), tr('{n} más', { n: d.nombres.length - 3 })] : d.nombres
  return nombres.length ? `${verbo} · ${nombres.join(', ')}` : verbo
}

// ─── Encargos de las manos en vivo (5 nov 2026) ─────────────────────────────────────────────────────────────────────
//
// Daniel, viendo a las manos subir un banner por minutos sin saber cuánto llevaban: «incluso si pudieras poner un
// temporizador». Mientras la fila «Haciendo una tarea en pantalla» corre, el chat le pone reloj, paso y freno
// (components/EncargoEnVivo). Aquí solo se dice qué llamadas a `encargar` siguen en curso y con qué pedido.

export interface EncargoCorriendo { toolId: string; pedido: string | null }

/** Las llamadas a `manos › encargar` en curso del turno, en orden, con el pedido de su input. */
export function encargosCorriendo(grupos: GrupoRastro[]): EncargoCorriendo[] {
  return grupos.filter(g => g.clave === 'manos:encargar').flatMap(g => g.llamadas)
    .filter(l => l.estado === 'corriendo')
    .map(l => ({ toolId: l.tool.toolId, pedido: pedidoDeInput(l.input) }))
}
