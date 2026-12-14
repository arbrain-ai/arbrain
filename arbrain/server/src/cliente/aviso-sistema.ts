/**
 * Aviso del sistema cuando Levy espera un clic (0.2.15, A6 del diagnóstico del 29 oct 2026). En el video de un fundador la
 * tarjeta esperaba 90 s mientras Arbrain estaba tapada por WhatsApp: nadie la vio y «caducó». Ahora, al crear una
 * pendiente (o al pasarla a la cola) el daemon manda una notificación nativa, que llega aunque la ventana esté tapada o
 * minimizada: macOS por `osascript` (Centro de notificaciones), Windows por un toast de PowerShell, Linux por
 * `notify-send`. Una por confirmación, y nunca más de una cada pocos segundos. Si el sistema no tiene cómo avisar, no
 * pasa nada: la tarjeta y la cola siguen ahí. Instalación del dueño: no se usa para las tarjetas (sus avisos van por la
 * campana).
 * 24 nov 2026: también lo usa el aviso de fin de turno (chat-runtime/aviso-turno.ts), en ambas ediciones, con `etiqueta`
 * (Windows y Linux reemplazan el aviso anterior de la misma conversación en vez de amontonarlo) y sin sonido salvo
 * cuando Levy pregunta.
 */
import { spawn } from 'node:child_process'
import { esEdicionCliente } from '../edicion.js'

export interface ComandoAviso { cmd: string; args: string[] }
/** `etiqueta`: avisos con la misma etiqueta se reemplazan (Windows: Tag del toast; Linux: pista de pila). macOS por
 *  osascript no sabe reemplazar: ahí lo evita la regla de una por conversación (aviso-turno.ts). `sonido`: por defecto sí. */
export interface ExtrasAviso { etiqueta?: string; sonido?: boolean }

const limpio = (t: string, max: number) => t.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
/** Dentro de una cadena de AppleScript: comillas y barras escapadas. */
const applescript = (t: string) => t.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
/** Dentro de un literal de PowerShell con comillas simples: la comilla simple se duplica. PowerShell también cierra esas
 *  cadenas con las comillas tipográficas ‘ ’ ‚ ‛ (18 nov 2026, hallado al revisar los parches de un fundador): un texto del
 *  modelo con «don’t» rompía el aviso y abría la puerta a inyectar PowerShell. Se vuelven rectas y luego se duplican. */
const ps = (t: string) => t.replace(/[\u2018\u2019\u201A\u201B]/g, "'").replace(/'/g, "''")

/** El comando nativo para avisar, o null si la plataforma no tiene uno. Puro. */
export function comandoAviso(titulo: string, cuerpo: string, plataforma: string = process.platform, extras: ExtrasAviso = {}): ComandoAviso | null {
  const t = limpio(titulo, 80), c = limpio(cuerpo, 200)
  const sonido = extras.sonido !== false
  // Etiqueta: solo letras, números, guion, guion bajo y dos puntos (viaja dentro de comandos); Windows acepta 64.
  const etiqueta = (extras.etiqueta ?? '').replace(/[^A-Za-z0-9_:-]/g, '').slice(0, 64)
  if (plataforma === 'darwin') return { cmd: 'osascript', args: ['-e', `display notification "${applescript(c)}" with title "${applescript(t)}"${sonido ? ' sound name "Glass"' : ''}`] }
  if (plataforma === 'win32') {
    const guion = [
      '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null',
      '[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null',
      `$t = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)`,
      `$n = $t.GetElementsByTagName('text'); $n.Item(0).AppendChild($t.CreateTextNode('${ps(t)}')) | Out-Null; $n.Item(1).AppendChild($t.CreateTextNode('${ps(c)}')) | Out-Null`,
      ...(sonido ? [] : [`$a = $t.CreateElement('audio'); $a.SetAttribute('silent', 'true'); $t.DocumentElement.AppendChild($a) | Out-Null`]),
      `$x = [Windows.UI.Notifications.ToastNotification]::new($t)`,
      ...(etiqueta ? [`$x.Tag = '${etiqueta}'; $x.Group = 'Arbrain'`] : []),
      `[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('Arbrain').Show($x)`,
    ].join('; ')
    return { cmd: 'powershell', args: ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', guion] }
  }
  if (plataforma === 'linux') return { cmd: 'notify-send', args: ['-a', 'Arbrain', ...(etiqueta ? ['-h', `string:x-canonical-private-synchronous:${etiqueta}`, '-h', `string:x-dunst-stack-tag:${etiqueta}`] : []), t, c] }
  return null
}

const avisadas = new Set<string>()
let ultimo = 0
const SILENCIO_MS = 3_000

/**
 * Manda el aviso (una vez por `clave`, y no más de uno cada `SILENCIO_MS`). Devuelve qué hizo. `correr` se inyecta en
 * pruebas; por defecto lanza el comando sin esperar ni mirar su salida (un fallo nunca toca el turno).
 */
export function avisarSistema(clave: string, titulo: string, cuerpo: string, op: { plataforma?: string; correr?: (c: ComandoAviso) => void; ahora?: number; cliente?: boolean; /** false = sin los 3 s entre avisos (cada conversación ya trae su propia regla). */ silencio?: boolean } & ExtrasAviso = {}): 'enviado' | 'repetido' | 'silencio' | 'sin_como' | 'no_cliente' {
  if (!(op.cliente ?? esEdicionCliente())) return 'no_cliente'
  if (avisadas.has(clave)) return 'repetido'
  const ahora = op.ahora ?? Date.now()
  if (op.silencio !== false && ahora - ultimo < SILENCIO_MS) return 'silencio'
  const c = comandoAviso(titulo, cuerpo, op.plataforma, { etiqueta: op.etiqueta, sonido: op.sonido })
  if (!c) return 'sin_como'
  if (avisadas.size > 500) avisadas.clear()
  avisadas.add(clave)
  ultimo = ahora
  try {
    (op.correr ?? ((x: ComandoAviso) => { const h = spawn(x.cmd, x.args, { stdio: 'ignore', detached: true, windowsHide: true }); h.on('error', () => {}); h.unref() }))(c)
  } catch { /* sin cómo avisar: la tarjeta sigue en la app */ }
  return 'enviado'
}

/** Solo pruebas. */
export function _avisoSistemaParaPruebas(): void { avisadas.clear(); ultimo = 0 }
