import { tr } from '@/shared/i18n'
import type { ChatMessage, CompactMeta } from '../hooks/useChat'

export const esCompacto = (texto: string) => /^\/compact(?:ar)?(?:\s|$)/i.test(texto.trimStart())

/** compact puede llegar dos veces y antes del cierre, incluso si luego falla.
 * Los históricos antiguos de Claude traen solo la frontera, sin estado terminal. */
export function compactoTerminado(m: Pick<ChatMessage, 'role' | 'compact' | 'streaming' | 'status' | 'terminalStatus' | 'error' | 'diagnostic' | 'nativeSessionId'>) {
  if (m.role !== 'assistant' || !m.compact || m.streaming || m.error || m.diagnostic) return
  if (m.terminalStatus ? m.terminalStatus !== 'completed' : m.streaming === false || m.status) return
  if (m.compact.nativeSessionId && m.nativeSessionId && m.compact.nativeSessionId !== m.nativeSessionId) return
  return m.compact
}

/** Solo las frases fijas de textoResultado de Codex. El separador ya da las cifras.
 * No cambiar el mensaje guardado ni descartar instrucciones o texto adicional. */
export function lecturaCompacto(texto: string, meta?: CompactMeta) {
  if (!meta?.nativeSessionId) return texto
  if (texto.startsWith('El motor confirmó que terminó de compactar, pero no había medición previa del contexto:')) {
    return texto.replace('El motor confirmó que terminó de compactar, pero no había medición previa del contexto: no puedo afirmar cuánto bajó.', tr('Falta la lectura anterior para comparar el uso.'))
  }
  const limite = ' La conversación original se conserva en el motor.'
  const i = texto.indexOf(limite)
  if (i < 0) return texto
  const previo = texto.slice(0, i)
  const estimado = /^El motor confirmó que terminó de compactar\. Antes había [\d,]+ tokens(?: de [\d,]+)?(?:; el motor estima [\d,]+ ahora, pero su estimación no es medición)?\. La caída real se mide con tu próximo mensaje\.$/.test(previo)
  if (!estimado && !/^Contexto compactado y verificado: de [\d,]+ tokens(?: de [\d,]+)? a [\d,]+ \(bajó [\d.]+ %\)\.$/.test(previo)) return texto
  const nota = texto.slice(i + limite.length).trim()
  const instruccion = 'Codex compacta con su propio resumen: las instrucciones extra no se le pueden pasar (thread/compact/start solo recibe el hilo).'
  const semilla = 'En tu próximo mensaje Arbrain le siembra al motor una semilla verificable (tus citas literales con su id y los resultados de herramientas) con lo que la compactación nativa no conserva.'
  return [
    estimado ? tr('El próximo mensaje dará una lectura del uso real.') : tr('Puedes seguir en este hilo.'),
    nota.startsWith(instruccion) && tr('Codex usó su propio resumen sin las instrucciones adicionales.'),
    (nota.startsWith(instruccion) ? nota.slice(instruccion.length).trim() : nota)
      .replace(semilla, tr('Arbrain incluirá citas y resultados de herramientas al continuar.')),
  ].filter(Boolean).join(' ')
}
