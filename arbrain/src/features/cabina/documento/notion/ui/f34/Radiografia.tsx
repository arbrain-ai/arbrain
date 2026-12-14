'use client'
/**
 * Radiografía de un referente (fase 4, 7 dic 2026): se elige un transcript del corpus intel
 * (`contenido/youtube/intel/<canal>/transcripts/*.md`, `parsearTranscriptIntel`) y se parte en los 8 tiempos del guion,
 * con sus marcas de tiempo. Cada tiempo empieza en la misma fracción del video que en tu guion (si el guion trae esa
 * sección) o en la marca de la plantilla. Solo lee: no toca el guion.
 */
import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, ScanLine } from 'lucide-react'
import { tr } from '@/shared/i18n'
import { textoLimpio } from '../../../limpio'
import { parsearTranscriptIntel, type Segmento } from '../../guion/alinear'
import { secciones, type IdTiempo } from '../../guion/critico'
import { contarPalabras, mmss, radiografia } from './logica'
import s from './f34.module.css'

const CORPUS = 'contenido/youtube/intel'
/** Los 8 tiempos de la plantilla (los mismos nombres que `TIEMPOS` de critico.ts), en el idioma de la interfaz. */
const nombreTiempo = (id: IdTiempo): string => ({
  gancho: tr('Gancho'), historia: tr('Tu historia'), prueba: tr('La prueba en pantalla'), cuerpo: tr('Cuerpo'),
  cta: tr('CTA escondido'), matiz: tr('Matiz honesto'), numeros: tr('Números duros'), cierre: tr('Cierre'),
})[id]
interface Entrada { nombre: string; ruta: string; tipo: 'carpeta' | 'archivo' }

async function listar(dir: string): Promise<{ raiz: string; entradas: Entrada[] } | null> {
  try {
    const r = await fetch(`/api/cabina/explorador?dir=${encodeURIComponent(dir)}`, { cache: 'no-store' })
    if (!r.ok) return null
    const b = await r.json() as { raiz?: { ruta: string }; entradas?: Entrada[] }
    return { raiz: b.raiz?.ruta?.replace(/\/+$/, '') ?? '', entradas: b.entradas ?? [] }
  } catch { return null }
}

export function Radiografia({ texto }: { texto: string }) {
  const [canales, setCanales] = useState<Entrada[] | null | 'sin'>(null)
  const [canal, setCanal] = useState('')
  const [archivos, setArchivos] = useState<{ raiz: string; entradas: Entrada[] } | null>(null)
  const [elegido, setElegido] = useState<{ nombre: string; segmentos: Segmento[] } | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => { void listar(CORPUS).then(l => setCanales(l ? l.entradas.filter(e => e.tipo === 'carpeta') : 'sin')) }, [])
  useEffect(() => {
    setArchivos(null); setElegido(null)
    if (!canal) return
    void listar(`${CORPUS}/${canal}/transcripts`).then(l => setArchivos(l ? { raiz: l.raiz, entradas: l.entradas.filter(e => e.tipo === 'archivo' && /\.md$/i.test(e.nombre)) } : { raiz: '', entradas: [] }))
  }, [canal])

  const abrir = async (e: Entrada) => {
    if (!archivos) return
    setCargando(true); setError(null)
    try {
      const ruta = archivos.raiz ? `${archivos.raiz}/${e.ruta}` : e.ruta
      const r = await fetch(`/api/cabina/documento?ruta=${encodeURIComponent(ruta)}`, { cache: 'no-store' })
      const b = await r.json() as { texto?: string; error?: string }
      if (!r.ok || typeof b.texto !== 'string') throw new Error(b.error ?? tr('No se pudo leer el transcript.'))
      const segmentos = parsearTranscriptIntel(b.texto)
      if (!segmentos.length) throw new Error(tr('Ese transcript no trae marcas de tiempo.'))
      setElegido({ nombre: e.nombre.replace(/\.md$/i, ''), segmentos })
    } catch (err) { setError(err instanceof Error ? err.message : tr('No se pudo leer el transcript.')) }
    finally { setCargando(false) }
  }

  const cortes = useMemo(() => {
    if (!elegido) return []
    return radiografia(elegido.segmentos, secciones(texto), contarPalabras(textoLimpio(texto)))
  }, [elegido, texto])

  if (canales === 'sin') return <p className={s.vacio}>{tr('No encontré el corpus de referentes ({ruta}).', { ruta: CORPUS })}</p>
  return <div className={s.radiografia} data-radiografia>
    <div className={s.radioElegir}>
      <select className={s.propEntrada} value={canal} onChange={ev => setCanal(ev.target.value)} aria-label={tr('Canal del referente')}>
        <option value="">{canales ? tr('Elige un canal…') : tr('Cargando canales…')}</option>
        {Array.isArray(canales) && canales.map(c => <option key={c.ruta} value={c.nombre}>{c.nombre}</option>)}
      </select>
      {archivos && (archivos.entradas.length
        ? <select className={s.propEntrada} value="" onChange={ev => { const e = archivos.entradas.find(x => x.ruta === ev.target.value); if (e) void abrir(e) }} aria-label={tr('Transcript')}>
            <option value="">{elegido ? elegido.nombre : tr('Elige un video…')}</option>
            {archivos.entradas.map(e => <option key={e.ruta} value={e.ruta}>{e.nombre.replace(/\.md$/i, '')}</option>)}
          </select>
        : <p className={s.vacio}>{tr('Ese canal no tiene transcripts.')}</p>)}
    </div>
    {cargando && <p className={s.vacio}>{tr('Leyendo el transcript…')}</p>}
    {error && <p className={s.error} role="alert">{error}</p>}
    {elegido && !cargando && <>
      <p className={s.radioTitulo}><ScanLine size={14} aria-hidden />{elegido.nombre}<small>{mmss(Math.max(...elegido.segmentos.map(x => x.fin)))}</small></p>
      <ol className={s.radioLista}>{cortes.map(c => <Corte key={c.id} c={c} />)}</ol>
      <p className={s.nota}>{tr('Cada tiempo empieza donde empieza en tu guion (o en la marca de la plantilla si tu guion no lo trae).')}</p>
    </>}
  </div>
}

function Corte({ c }: { c: ReturnType<typeof radiografia>[number] }) {
  const [abierto, setAbierto] = useState(false)
  return <li className={s.radioCorte} data-tiempo={c.id}>
    <button type="button" className={s.radioCabeza} aria-expanded={abierto} onClick={() => setAbierto(!abierto)}>
      {abierto ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
      <b>{nombreTiempo(c.id)}</b>
      <span className={s.marca}>{mmss(c.inicio)}–{mmss(c.fin)}</span>
      <small className={s.origen}>{c.origen === 'guion' ? tr('tu guion') : tr('plantilla')}</small>
    </button>
    {!abierto && c.texto && <p className={s.radioResumen}>{c.texto.slice(0, 160)}{c.texto.length > 160 ? '…' : ''}</p>}
    {abierto && (c.segmentos.length
      ? <ul className={s.radioSegs}>{c.segmentos.map((g, i) => <li key={i}><span className={s.marca}>{mmss(g.inicio)}</span>{g.texto}</li>)}</ul>
      : <p className={s.vacio}>{tr('Nada en este tramo.')}</p>)}
  </li>
}
