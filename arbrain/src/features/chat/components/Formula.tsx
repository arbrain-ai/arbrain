'use client'
import { memo, useLayoutEffect, useRef } from 'react'
import { tr } from '@/shared/i18n'
import katex from 'katex'

// MathML nativo en un árbol separado. El lector de la conversación camina textContent
// y calcula offsets sobre el DOM ligero: solo encuentra «fórmula», nunca TeX duplicado,
// anotaciones ni los glifos que dibujan una fracción. El lector de pantalla recibe MathML.
export const Formula = memo(function Formula({ literal }: { literal: string }) {
  const host = useRef<HTMLSpanElement>(null)
  const bloque = literal.startsWith('$$') || literal.startsWith('\\[')
  useLayoutEffect(() => {
    const el = host.current!
    const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' })
    const caja = document.createElement('span')
    const n = literal.startsWith('$') && !bloque ? 1 : 2
    try {
      katex.render(literal.slice(n, -n), caja, {
        displayMode: bloque, output: 'mathml', trust: false, throwOnError: true,
        strict: 'error', maxSize: 12, maxExpand: 300,
      })
    } catch {
      caja.textContent = literal
    }
    root.replaceChildren(caja)
  }, [literal, bloque])
  return <span ref={host} data-formula={bloque ? 'bloque' : 'linea'} title={literal}
    className={bloque ? 'block max-w-full overflow-x-auto py-3 text-center' : 'inline-block max-w-full overflow-x-auto align-middle'}
  >{tr('fórmula')}</span>
})
