'use client'
/**
 * Ensayo grabado (fase 4, 7 dic 2026): se sube el audio de un ensayo (crudo, en trozos de ≤ 20 MB como pide el contrato),
 * se espera su transcripción y, debajo de cada párrafo, se marca lo dicho igual, lo improvisado y lo omitido
 * (`diferencias`). «Traer al texto» reemplaza SOLO ese tramo del párrafo con lo que se dijo, por un comando del editor:
 * es la voz del dueño y su clic. Nada más cambia el .md. El último ensayo de cada guion se recuerda en este equipo.
 */
import { useEffect, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { Decoration } from '@tiptap/pm/view'
import { Mic, Upload, X } from 'lucide-react'
import { tr } from '@/shared/i18n'
import { textoLimpio } from '../../../limpio'
import { alinear, diferencias, textoEntre, type Segmento } from '../../guion/alinear'
import { bloquesDe, elemento, ponerCapa, textoDe } from './capas'
import { AUDIO_MAX, emparejarParrafos, extAudio, recortarBordes, reemplazosEnsayo, trozos, urlEnsayo } from './logica'
import s from './f34.module.css'

type EstadoServidor = 'transcribiendo' | 'listo' | 'error' | 'sin transcripcion'
type Estado = { fase: 'nada' } | { fase: 'subiendo'; hecho: number } | { fase: 'esperando'; audio: string } | { fase: 'error'; mensaje: string }
  | { fase: 'listo'; audio: string; dicho: Map<string, string>; total: number; dichos: number }

const llave = (ruta: string) => `arbrain.ensayo:${ruta}`
const claveBloque = (mdId: string | null, i: number) => mdId ?? `#${i}`

export function Ensayo({ editor, ruta, texto, cerrar }: { editor: Editor | null; ruta: string; texto: string; cerrar: () => void }) {
  const [estado, setEstado] = useState<Estado>({ fase: 'nada' })
  const archivo = useRef<HTMLInputElement>(null)
  const textoRef = useRef(texto); textoRef.current = texto

  const repartir = (audio: string, segmentos: Segmento[]) => {
    if (!editor) return
    const parrafos = textoLimpio(textoRef.current).split('\n\n').filter(Boolean)
    const al = alinear(parrafos, segmentos)
    const bloques = bloquesDe(editor.state.doc)
    const pares = emparejarParrafos(parrafos, bloques.map(b => (b.nodo.isTextblock ? textoDe(b.nodo) : '')))
    const dicho = new Map<string, string>()
    pares.forEach((j, k) => { const a = al[k]; if (j != null && a.inicio != null && a.fin != null) dicho.set(claveBloque(bloques[j].mdId, j), textoEntre(segmentos, a.inicio, a.fin)) })
    setEstado({ fase: 'listo', audio, dicho, total: parrafos.length, dichos: al.filter(a => a.inicio != null).length })
  }

  // sondeo de la transcripción
  useEffect(() => {
    if (estado.fase !== 'esperando') return
    let vivo = true, t: ReturnType<typeof setTimeout>
    const sondear = async () => {
      try {
        const r = await fetch(`/api/cabina/guion/ensayo?audio=${encodeURIComponent(estado.audio)}`, { cache: 'no-store' })
        const b = await r.json() as { estado?: EstadoServidor; segmentos?: Segmento[]; error?: string }
        if (!vivo) return
        if (b.estado === 'listo' && b.segmentos) { repartir(estado.audio, b.segmentos); return }
        if (b.estado === 'error' || b.estado === 'sin transcripcion' || b.error) { setEstado({ fase: 'error', mensaje: b.error ?? tr('La transcripción del ensayo falló.') }); return }
      } catch { /* se reintenta */ }
      if (vivo) t = setTimeout(sondear, 4000)
    }
    void sondear()
    return () => { vivo = false; clearTimeout(t) }
  }, [estado])

  // el último ensayo de este guion
  useEffect(() => {
    if (!editor) return
    try { const a = localStorage.getItem(llave(ruta)); if (a) setEstado({ fase: 'esperando', audio: a }) } catch { /* nada */ }
  }, [ruta, editor])

  const subir = async (f: File) => {
    if (f.size > AUDIO_MAX) { setEstado({ fase: 'error', mensaje: tr('El audio pasa de 200 MB.') }); return }
    const partes = trozos(f.size)
    const ext = extAudio(f.name, f.type)
    let subida: string | null = null, recibidos = 0
    setEstado({ fase: 'subiendo', hecho: 0 })
    try {
      for (let i = 0; i < partes.length; i++) {
        const [a, b] = partes[i]
        const r = await fetch(urlEnsayo(ruta, ext, i, partes.length, subida, recibidos), { method: 'POST', body: f.slice(a, b), headers: { 'Content-Type': 'application/octet-stream' } })
        const j = await r.json().catch(() => ({})) as { subida?: string; recibidos?: number; audio?: string; error?: string }
        if (!r.ok) throw new Error(j.error ?? tr('No se pudo subir el audio ({estado}).', { estado: r.status }))
        if (j.subida) subida = j.subida
        recibidos = j.recibidos ?? b
        setEstado({ fase: 'subiendo', hecho: b / f.size })
        if (j.audio) { try { localStorage.setItem(llave(ruta), j.audio) } catch { /* nada */ } setEstado({ fase: 'esperando', audio: j.audio }); return }
      }
      throw new Error(tr('El servidor no devolvió el audio.'))
    } catch (e) { setEstado({ fase: 'error', mensaje: e instanceof Error ? e.message : tr('No se pudo subir el audio.') }) }
  }

  // la capa: debajo de cada párrafo, lo dicho contra lo escrito
  useEffect(() => {
    if (!editor) return
    if (estado.fase !== 'listo') { ponerCapa(editor, 'ensayo', null); return }
    ponerCapa(editor, 'ensayo', {
      construir: doc => bloquesDe(doc).flatMap(b => {
        const dicho = estado.dicho.get(claveBloque(b.mdId, b.i))
        if (dicho == null || !b.nodo.isTextblock) return []
        const escrito = textoDe(b.nodo)
        const tramos = recortarBordes(diferencias(escrito, dicho))
        if (!tramos.some(t => t.tipo !== 'igual')) return []
        const reemplazos = reemplazosEnsayo(escrito, tramos)
        const fin = b.pos + b.nodo.nodeSize - 1
        return [Decoration.widget(fin, () => {
          const caja = elemento('span', s.ensayo, { 'data-ensayo': '' })
          tramos.forEach((t, i) => {
            caja.appendChild(elemento('span', s.tramo, { 'data-tramo': t.tipo }, t.texto))
            const r = reemplazos.get(i)
            if (!r) return
            const boton = elemento('button', s.traer, { type: 'button', title: tr('Reemplaza solo este tramo del párrafo con lo que dijiste') }, tr('Traer al texto'))
            boton.addEventListener('mousedown', ev => ev.preventDefault())
            boton.addEventListener('click', ev => {
              ev.preventDefault(); ev.stopPropagation()
              const st = editor.state
              const desde = b.pos + 1 + r.desde, hasta = b.pos + 1 + r.hasta
              if (st.doc.nodeAt(b.pos) !== b.nodo) return   // el párrafo cambió: la capa se rehace sola
              editor.view.dispatch(st.tr.insertText(r.texto, desde, hasta))
            })
            caja.appendChild(boton)
          })
          caja.insertBefore(elemento('span', s.ensayoRotulo, {}, tr('Ensayo')), caja.firstChild)
          return caja
        }, { side: 1, key: `ensayo-${b.pos}-${escrito.length}-${tramos.length}-${escrito.slice(0, 24)}`, ignoreSelection: true, stopEvent: () => true })]
      }),
    })
  }, [editor, estado])
  useEffect(() => () => ponerCapa(editor, 'ensayo', null), [editor])

  return <div className={s.panel} data-ensayo-panel>
    <div className={s.panelCabeza}><Mic size={14} aria-hidden /><b>{tr('Ensayo grabado')}</b>
      <button type="button" className={s.botonIcono} onClick={cerrar} aria-label={tr('Cerrar')}><X size={14} aria-hidden /></button></div>
    <input ref={archivo} type="file" accept="audio/*,video/*,.m4a,.mp3,.wav,.webm,.ogg,.mp4,.mov" hidden onChange={ev => { const f = ev.target.files?.[0]; ev.target.value = ''; if (f) void subir(f) }} />
    <div className={s.fila}>
      <button type="button" className={s.boton} onClick={() => archivo.current?.click()} disabled={estado.fase === 'subiendo'} data-ensayo-subir>
        <Upload size={14} aria-hidden />{estado.fase === 'listo' ? tr('Subir otro ensayo') : tr('Subir audio del ensayo')}
      </button>
      {(estado.fase === 'listo' || estado.fase === 'esperando') && <button type="button" className={s.botonFantasma}
        onClick={() => { try { localStorage.removeItem(llave(ruta)) } catch { /* nada */ } setEstado({ fase: 'nada' }) }}>{tr('Quitar marcas')}</button>}
    </div>
    {estado.fase === 'subiendo' && <p className={s.vacio}><progress className={s.progreso} value={estado.hecho} max={1} /> {tr('Subiendo… {p} %', { p: Math.round(estado.hecho * 100) })}</p>}
    {estado.fase === 'esperando' && <p className={s.vacio}>{tr('Transcribiendo el ensayo… (puede tardar unos minutos)')}</p>}
    {estado.fase === 'error' && <p className={s.error} role="alert">{estado.mensaje}</p>}
    {estado.fase === 'listo' && <p className={s.nota}>{tr('{n} de {total} párrafos se dijeron. Verde: improvisado; tachado: omitido.', { n: estado.dichos, total: estado.total })}</p>}
  </div>
}
