import type { Extension, State, Tokenizer } from 'micromark-util-types'
import type { Extension as MdastExtension } from 'mdast-util-from-markdown'
import type { Processor } from 'unified'

declare module 'micromark-util-types' {
  interface TokenTypeMap { formulaChat: 'formulaChat'; saltoFormula: 'saltoFormula'; finFormula: 'finFormula' }
}

// Reconocer en la fase de texto, ANTES de que Markdown consuma \[ y los subíndices.
// Micromark decide los contextos: nunca entramos en código, destinos de enlaces ni HTML.
const dolar = 36, barra = 92
const tokenizar: Tokenizer = function (effects, ok, nok) {
  const anterior = this.previous
  let apertura = '', cuerpo = '', cierre = ''
  const empezar: State = code => {
    if (code === dolar && (anterior === dolar || (anterior && /\d/.test(String.fromCharCode(anterior))))) return nok(code)
    effects.enter('formulaChat')
    apertura = code === dolar ? '$' : '\\'
    effects.consume(code!)
    return segundo
  }
  const segundo: State = code => {
    if (code == null) return nok(code)
    if (apertura === '$' && code !== dolar) {
      if (code < 0 || code === 32) return nok(code)
      cierre = '$'
      return leer(code)
    }
    if (apertura === '\\' && code !== 40 && code !== 91) return nok(code)
    apertura += String.fromCharCode(code)
    cierre = code === dolar ? '$$' : code === 40 ? '\\)' : '\\]'
    effects.consume(code)
    return leer
  }
  const leer: State = code => {
    if (code == null || cuerpo.length > 2048 || code === 96) return nok(code)
    if (code < 0 && (apertura === '$' || apertura === '\\(')) return nok(code)
    const c = code < 0 ? '\n' : String.fromCharCode(code)
    if (c === cierre[0] && !escapado) {
      if (cierre === '$') {
        if (!cuerpo || /\s$/.test(cuerpo) || /^[\d.,\s]+$/.test(cuerpo)) return nok(code)
        effects.consume(code)
        return terminar
      }
      effects.consume(code)
      return par
    }
    escapado = code === barra && !escapado
    cuerpo += c
    // Micromark reparte los eventos por línea y requiere un token hoja por salto.
    if (code < -2) effects.enter('saltoFormula')
    effects.consume(code)
    if (code < -2) effects.exit('saltoFormula')
    return leer
  }
  let escapado = false
  const par: State = code => {
    if (code === cierre.charCodeAt(1)) {
      if (!cuerpo.trim()) return nok(code)
      // También un token hoja al final: la última línea no puede consistir
      // únicamente en el evento de salida de su contenedor.
      effects.enter('finFormula')
      effects.consume(code)
      effects.exit('finFormula')
      return terminar
    }
    cuerpo += cierre[0]
    escapado = cierre[0] === '\\'
    return leer(code)
  }
  const terminar: State = code => {
    if (cierre === '$' && code != null && (code === dolar || (code >= 48 && code <= 57))) return nok(code)
    effects.exit('formulaChat')
    return ok(code)
  }
  return empezar
}

const syntax: Extension = { text: { [barra]: { tokenize: tokenizar }, [dolar]: { tokenize: tokenizar } } }
const mdast: MdastExtension = {
  enter: {
    formulaChat(token) {
      const literal = this.sliceSerialize(token)
      this.enter({ type: 'inlineCode', value: literal, data: { hName: 'span', hProperties: { 'data-tex': literal } } }, token)
    },
  },
  exit: { formulaChat(token) { this.exit(token) } },
}

export function remarkFormulas(this: Processor) {
  const data = this.data()
  ;(data.micromarkExtensions ??= []).push(syntax)
  ;(data.fromMarkdownExtensions ??= []).push(mdast)
}
