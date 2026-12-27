'use client'
/**
 * Selector de modelos del chat al estilo T3 Code (11 dic 2026). Daniel: «copia la uiux de ellos especificamente para
 * esto… usa las mejores practicas de t3 code».
 *
 * Estructura copiada de T3 Code (MIT, © 2026 T3 Tools Inc., ver LICENSE-T3CODE.txt; apps/web/src/components/chat/ProviderModelPicker.tsx,
 * ModelPickerSidebar.tsx, ModelPickerContent.tsx, ModelListRow.tsx, ComposerModelEffort.tsx):
 *   - riel vertical de proveedores (arnés + cuenta) con Favoritos arriba y un indicador que se desliza;
 *   - búsqueda arriba con foco al abrir; al escribir se esconde el riel y se busca en todos los proveedores;
 *   - lista de modelos del proveedor, favoritos con estrella, ⌘1–9 para saltar;
 *   - columna de esfuerzo acoplada a la derecha con los niveles que anuncia el modelo elegido; elegir un modelo
 *     lleva el foco ahí y el panel sigue abierto hasta Esc o clic fuera; una sola altura fija para no saltar;
 *   - pie con la velocidad (Estándar / Rápido) a un clic y Ultracode cuando aplica.
 * Teclado (docs/user/keybindings.md de T3): ⌘⇧M abre; ↑↓ Enter; ←/⇧Tab al riel; → a los niveles; ⌘⇧↑↓ cambia de
 * proveedor; Esc cierra. La piel es la de Arbrain y el texto en español.
 *
 * Cambio de proveedor a mitad de conversación: T3 bloquea los proveedores que no pueden continuar el hilo. Aquí
 * tampoco se puede (cada cuenta guarda su transcript), así que elegirlos abre una conversación NUEVA en ese
 * proveedor y el panel lo dice antes de tocarlo. Nunca un cambio que se ignore en silencio.
 */
import { tr } from '@/shared/i18n'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react'
import { Check, Loader2, MessageSquarePlus, Search, SlidersHorizontal, Star, Zap, Workflow, CircleAlert, Copy } from 'lucide-react'
import { useAjustes } from '@/shared/stores/ajustes-store'
import { PopoverAnclado } from '@/shared/components/PopoverAnclado'
import { esEdicionCliente } from '@/lib/edicion'
import { PermisosEnModelo } from '@/features/seguridad/components/PermisosEnModelo'
import { formatoUsd } from '@/features/modelo/catalogo-modelos'
import { effortLabel } from '../lib/effort-labels'
import {
  FAVORITOS, cabeEnConversacion, claveModelo, esfuerzoEfectivo, filasVisibles, leerFavoritos, listoParaElegir, modeloDelEspacio,
  nombreProveedor, pestanaInicial, pestanaVecina, proveedorDelEspacio, ventanaCorta, type Fila, type ModeloProveedor, type Pestana, type Proveedor,
} from '../lib/proveedores'
import { useProveedores } from '../stores/proveedores-store'
import { IconoProveedor } from './IconoProveedor'
import css from './selector-modelos.module.css'

const EDICION_CLIENTE = esEdicionCliente()
const CLAVE_FAVORITOS = 'chat:modelos-favoritos'
const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const MOD = MAC ? '⌘' : 'Ctrl+'

interface Props {
  ancla?: RefObject<HTMLElement | null>
  onClose: () => void
  /** Espacio del chat de la conversación abierta (default, bro, codex, yt, deepseek…). */
  espacio: string
  modeloActual: string | null
  esfuerzoActual: string | null
  rapido: boolean
  ultracode: boolean
  conversacionConMensajes: boolean
  /** ⌘⇧E o /effort: abre con el foco en los niveles (T3: openTarget 'effort'). */
  enfocar?: 'modelo' | 'esfuerzo'
  onModelo: (p: Proveedor, m: ModeloProveedor) => void
  onEsfuerzo: (nivel: string) => void
  onVelocidad: (rapido: boolean) => void
  onUltracode: (on: boolean) => void
}

export function SelectorModelos(props: Props) {
  const { espacio, conversacionConMensajes, onClose } = props
  const { proveedores, estado, error, cargar } = useProveedores()
  const lista = useMemo(() => proveedores ?? [], [proveedores])
  // T3 pide el catálogo fresco en cada apertura; mientras llega, se ve lo último leído.
  useEffect(() => { void cargar() }, [cargar])

  const [favoritos, setFavoritos] = useState<Set<string>>(() => typeof window === 'undefined' ? new Set() : leerFavoritos(localStorage.getItem(CLAVE_FAVORITOS)))
  const alternarFavorito = (clave: string) => setFavoritos(prev => {
    const next = new Set(prev)
    if (!next.delete(clave)) next.add(clave)
    try { localStorage.setItem(CLAVE_FAVORITOS, JSON.stringify([...next])) } catch { /* sin storage */ }
    return next
  })

  const activo = proveedorDelEspacio(lista, espacio)
  const modeloActivo = modeloDelEspacio(activo, espacio, props.modeloActual)
  // Lo elegido en este panel (optimista): manda la columna de esfuerzo hasta que el chat confirme.
  const [elegido, setElegido] = useState<{ proveedor: string; modelo: string } | null>(null)
  const filaElegida = useMemo(() => {
    const p = elegido ? lista.find(x => x.id === elegido.proveedor) : activo
    const m = elegido ? p?.modelos.find(x => x.id === elegido.modelo) : modeloActivo
    return p && m ? { proveedor: p, modelo: m } : null
  }, [elegido, lista, activo, modeloActivo])

  const [pestana, setPestana] = useState<Pestana | null>(null)
  // La pestaña inicial se decide cuando llega la primera lista (T3: el proveedor activo, o Favoritos).
  useEffect(() => { if (pestana === null && lista.length) setPestana(pestanaInicial(lista, espacio, favoritos, conversacionConMensajes)) }, [lista, pestana, espacio, favoritos, conversacionConMensajes])
  const pestanaActual = pestana ?? FAVORITOS

  const [consulta, setConsulta] = useState('')
  const buscando = consulta.trim().length > 0
  const filas = useMemo(() => filasVisibles(lista, pestanaActual, consulta, favoritos), [lista, pestanaActual, consulta, favoritos])
  const [resaltada, setResaltada] = useState(0)
  useEffect(() => {
    const i = filas.findIndex(f => filaElegida && f.proveedor.id === filaElegida.proveedor.id && f.modelo.id === filaElegida.modelo.id)
    setResaltada(i >= 0 && !buscando ? i : 0)
    // Solo al cambiar de pestaña o de búsqueda: el resaltado no salta mientras se navega con flechas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pestanaActual, consulta, lista])

  const panelRef = useRef<HTMLDivElement>(null)
  const buscadorRef = useRef<HTMLInputElement>(null)
  const listaRef = useRef<HTMLUListElement>(null)
  const columnaRef = useRef<HTMLDivElement>(null)
  const rielRef = useRef<HTMLDivElement>(null)

  const enfocarEsfuerzo = () => {
    const col = columnaRef.current
    const fila = col?.querySelector<HTMLElement>('[data-nivel][aria-checked="true"]') ?? col?.querySelector<HTMLElement>('[data-nivel]')
    fila?.focus({ preventScroll: true })
    return !!fila
  }
  const enfocarBuscador = () => buscadorRef.current?.focus({ preventScroll: true })
  const enfocarRiel = () => rielRef.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus() ?? rielRef.current?.querySelector<HTMLElement>('button')?.focus()

  // Foco al abrir o cambiar entre los dos botones de la barra: la búsqueda (en táctil, nada, para no subir el teclado), o los niveles si se pidió esfuerzo.
  useLayoutEffect(() => {
    if (props.enfocar === 'esfuerzo') {
      const frame = requestAnimationFrame(() => { if (!enfocarEsfuerzo()) enfocarBuscador() })
      return () => cancelAnimationFrame(frame)
    }
    if (typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches) return
    enfocarBuscador()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.enfocar])

  // Clic fuera cierra (el chip que lo abre alterna por su cuenta).
  useEffect(() => {
    const fuera = (e: MouseEvent) => {
      const t = e.target as Node
      if (panelRef.current && !panelRef.current.contains(t) && !props.ancla?.current?.contains(t)) onClose()
    }
    document.addEventListener('mousedown', fuera)
    return () => document.removeEventListener('mousedown', fuera)
  }, [onClose, props.ancla])

  const elegir = (f: Fila) => {
    if (!f.modelo.espacio) return
    setElegido({ proveedor: f.proveedor.id, modelo: f.modelo.id })
    setConsulta('')
    setPestana(f.proveedor.id)
    props.onModelo(f.proveedor, f.modelo)
    // T3: elegir un modelo lleva el foco a sus niveles; la columna se pinta con el modelo nuevo en el siguiente cuadro.
    requestAnimationFrame(() => { if (!enfocarEsfuerzo()) enfocarBuscador() })
  }

  const cambiarPestana = (p: Pestana, foco = true) => {
    setPestana(p)
    setConsulta('')
    if (foco && !(typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches)) requestAnimationFrame(enfocarBuscador)
  }

  // Atajos del panel en captura (T3: WindowKeyDownListener): mandan sobre el composer mientras está abierto.
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.isComposing || e.defaultPrevented) return
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); return }
      const mod = MAC ? e.metaKey : e.ctrlKey
      if (mod && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault(); e.stopPropagation()
        cambiarPestana(pestanaVecina(lista, pestanaActual, e.key === 'ArrowDown' ? 1 : -1))
        return
      }
      if (mod && !e.shiftKey && !e.altKey && /^[1-9]$/.test(e.key)) {
        const f = filas.filter(x => x.modelo.espacio)[Number(e.key) - 1]
        if (!f) return
        e.preventDefault(); e.stopPropagation()
        elegir(f)
      }
    }
    window.addEventListener('keydown', tecla, true)
    return () => window.removeEventListener('keydown', tecla, true)
  })

  useEffect(() => { listaRef.current?.querySelector<HTMLElement>(`[data-indice="${resaltada}"]`)?.scrollIntoView({ block: 'nearest' }) }, [resaltada])

  const teclaBuscador = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget
    if (e.key === 'ArrowDown') { e.preventDefault(); setResaltada(i => Math.min(filas.length - 1, i + 1)); return }
    if (e.key === 'ArrowUp') { e.preventDefault(); setResaltada(i => Math.max(0, i - 1)); return }
    if (e.key === 'Enter') { e.preventDefault(); const f = filas[resaltada]; if (f) elegir(f); return }
    // ← al inicio del texto (o ⇧Tab) va al riel; → al final del texto, a los niveles.
    if ((e.key === 'ArrowLeft' && el.selectionStart === 0 && el.selectionEnd === 0) || (e.key === 'Tab' && e.shiftKey)) {
      if (!buscando) { e.preventDefault(); enfocarRiel() }
      return
    }
    if (e.key === 'ArrowRight' && el.selectionStart === el.value.length) { if (enfocarEsfuerzo()) e.preventDefault() }
  }

  const teclaRiel = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const botones = [...(rielRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
    const i = botones.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      botones[Math.max(0, Math.min(botones.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus()
      return
    }
    if (e.key === 'ArrowRight') { e.preventDefault(); enfocarBuscador() }
  }

  // T3 (moveBetweenRows): ↑↓ entre niveles, una letra salta al nivel que empieza así, ← vuelve a la búsqueda.
  const teclaColumna = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); enfocarBuscador(); return }
    const niveles = [...(columnaRef.current?.querySelectorAll<HTMLButtonElement>('[data-nivel]:not(:disabled)') ?? [])]
    const i = niveles.indexOf(document.activeElement as HTMLButtonElement)
    const flecha = e.key === 'ArrowDown' || e.key === 'ArrowUp'
    if (!flecha && (e.key.length !== 1 || e.metaKey || e.ctrlKey || e.altKey || !e.key.trim())) return
    const siguiente = flecha
      ? niveles[Math.max(0, Math.min(niveles.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]
      : [...niveles.slice(i + 1), ...niveles.slice(0, i + 1)].find(n => n.dataset.nivel?.toLowerCase().startsWith(e.key.toLowerCase()))
    if (!siguiente) return
    e.preventDefault()
    siguiente.focus()
  }

  // ── Pintado ──
  const proveedorPestana = pestanaActual === FAVORITOS ? null : lista.find(p => p.id === pestanaActual) ?? null
  const cargando = !proveedores && (estado === 'cargando' || estado === 'vacio')
  const modeloColumna = filaElegida?.modelo ?? null
  const esfuerzo = esfuerzoEfectivo(modeloColumna, props.esfuerzoActual)
  // En la pestaña de otro proveedor lo dice el aviso de arriba (una vez); en la búsqueda, que mezcla proveedores, cada fila.
  const nuevaConversacion = (m: ModeloProveedor) => conversacionConMensajes && !cabeEnConversacion(m, espacio)
  const atajos = filas.filter(f => f.modelo.espacio).slice(0, 9).map(f => f.clave)
  const ultracodeAplica = !!filaElegida && filaElegida.proveedor.harness === 'claude' && filaElegida.proveedor.facturacion === 'suscripcion' && cabeEnConversacion(filaElegida.modelo, espacio)

  return (
    <PopoverAnclado ancla={props.ancla} panelRef={panelRef} ancho={560} altoMax={460} role="dialog" aria-label={tr('Elegir proveedor, modelo y esfuerzo')}
      aria-busy={cargando} data-selector-modelos className={css.panel}>
      <div className={css.cuerpo}>
        {!buscando && lista.length > 0 && (
          <Riel refRiel={rielRef} lista={lista} pestana={pestanaActual} activo={activo?.id ?? null} onPestana={p => cambiarPestana(p)} onKeyDown={teclaRiel} />
        )}

        <div className={css.columnaLista}>
          <div className={css.buscador}>
            <Search size={14} aria-hidden className={css.lupa} />
            <input ref={buscadorRef} value={consulta} onChange={e => setConsulta(e.target.value)} onKeyDown={teclaBuscador}
              placeholder={tr('Buscar modelos…')} aria-label={tr('Buscar modelos')} role="combobox" aria-expanded aria-controls="selector-modelos-lista"
              aria-activedescendant={filas[resaltada] ? `modelo-${resaltada}` : undefined} spellCheck={false} autoComplete="off" />
          </div>

          {proveedorPestana && conversacionConMensajes && activo && proveedorPestana.id !== activo.id && listoParaElegir(proveedorPestana) && !buscando && (
            <p className={css.avisoNueva}><MessageSquarePlus size={12} aria-hidden />
              {tr('Elegir aquí abre una conversación nueva en {proveedor}; esta sigue en {actual}.', { proveedor: nombreProveedor(proveedorPestana), actual: nombreProveedor(activo) })}</p>
          )}

          {cargando ? (
            <div className={css.vacio}><Loader2 size={14} className="animate-spin" /> {tr('Leyendo proveedores…')}</div>
          ) : (
            <ul ref={listaRef} id="selector-modelos-lista" role="listbox" aria-label={tr('Modelos')} className={css.lista} data-popover-scroll>
              {filas.map((f, i) => (
                <FilaModelo key={f.clave} fila={f} indice={i} resaltada={i === resaltada} buscando={buscando}
                  elegida={!!filaElegida && filaElegida.proveedor.id === f.proveedor.id && filaElegida.modelo.id === f.modelo.id}
                  nueva={buscando && nuevaConversacion(f.modelo)} atajo={atajos.indexOf(f.clave)} onResaltar={() => setResaltada(i)}
                  onElegir={() => elegir(f)} onFavorito={() => alternarFavorito(f.clave)} />
              ))}
              {!filas.length && (
                <li className={css.vacio} role="presentation">
                  {buscando ? tr('Ningún modelo coincide con «{q}».', { q: consulta.trim() })
                    : pestanaActual === FAVORITOS ? tr('Marca con la estrella los modelos que más usas.')
                    : proveedorPestana && !proveedorPestana.estado.conectado ? null : tr('Este proveedor no tiene modelos encendidos.')}
                </li>
              )}
            </ul>
          )}

          {!buscando && proveedorPestana && <AvisoProveedor p={proveedorPestana} lista={lista} onClose={onClose} />}
          {!proveedores && error && <p className={css.aviso}><CircleAlert size={12} aria-hidden /> {tr(error)}</p>}
          {estado === 'viejo' && <p className={css.aviso}>{tr('El servidor del chat corre una versión anterior: los proveedores llegan cuando se reinicie.')}</p>}
        </div>

        <div ref={columnaRef} className={css.columnaEsfuerzo} data-selector-esfuerzo onKeyDown={teclaColumna}>
          <div className={css.cabezaEsfuerzo}>
            <span>{tr('Esfuerzo')}</span>
            <span className={css.modeloCabeza}>{modeloColumna?.nombre ?? ''}</span>
          </div>
          <div role="radiogroup" aria-label={tr('Esfuerzo')} className={css.niveles}>
            {modeloColumna && modeloColumna.esfuerzos.length > 0 ? modeloColumna.esfuerzos.map(nivel => {
              const marcado = nivel === esfuerzo
              return (
                <button key={nivel} type="button" role="radio" aria-checked={marcado} data-nivel={effortLabel(nivel)}
                  tabIndex={marcado || (!esfuerzo && nivel === modeloColumna.esfuerzos[0]) ? 0 : -1}
                  className={css.nivel} onClick={() => props.onEsfuerzo(nivel)}>
                  <span className="min-w-0 flex-1 truncate">{effortLabel(nivel)}</span>
                  {marcado ? <Check size={14} aria-hidden /> : nivel === modeloColumna.esfuerzoDefault ? <span className={css.porDefecto}>{tr('Default')}</span> : null}
                </button>
              )
            }) : <p className={css.sinNiveles}>{modeloColumna ? tr('Este modelo no anuncia niveles de esfuerzo.') : tr('Elige un modelo.')}</p>}
          </div>
        </div>
      </div>

      <div className={css.pie}>
        {modeloColumna?.velocidades && modeloColumna.velocidades.length > 1 && cabeEnConversacion(modeloColumna, espacio) && (
          <div role="radiogroup" aria-label={tr('Velocidad')} className={css.segmentado}>
            {modeloColumna.velocidades.map(v => {
              const marcado = (v.id === 'fast') === props.rapido
              return (
                <button key={v.id} type="button" role="radio" aria-checked={marcado} data-marcado={marcado || undefined} className={css.segmento}
                  onClick={() => { if (!marcado) props.onVelocidad(v.id === 'fast') }}>
                  {v.id === 'fast' && <Zap size={11} aria-hidden />}{v.nombre}
                </button>
              )
            })}
          </div>
        )}
        {ultracodeAplica && (
          <button type="button" aria-pressed={props.ultracode} data-marcado={props.ultracode || undefined} className={`${css.segmentado} ${css.segmento}`}
            title={tr('Ultracode: muy alto + orquestación con subagentes en cada turno')} onClick={() => props.onUltracode(!props.ultracode)}>
            <Workflow size={11} aria-hidden />Ultracode
          </button>
        )}
        {EDICION_CLIENTE && <PermisosEnModelo onClose={onClose} />}
        <span className={css.teclas} aria-hidden><kbd>↑↓</kbd> <kbd>←→</kbd> <kbd>{MOD}1–9</kbd> <kbd>Esc</kbd></span>
        <button type="button" onClick={() => { onClose(); useAjustes.getState().abrir('modelo') }} className={css.mas}>
          <SlidersHorizontal size={11} aria-hidden /> {tr('Más modelos')}
        </button>
      </div>
    </PopoverAnclado>
  )
}

function Riel({ refRiel, lista, pestana, activo, onPestana, onKeyDown }: { refRiel: RefObject<HTMLDivElement | null>; lista: Proveedor[]; pestana: Pestana; activo: string | null; onPestana: (p: Pestana) => void; onKeyDown: (e: ReactKeyboardEvent<HTMLDivElement>) => void }) {
  const contenidoRef = useRef<HTMLDivElement>(null)
  const [indicador, setIndicador] = useState<number | null>(null)
  // T3: el indicador del proveedor elegido se mide del DOM y se desliza con `top`.
  useLayoutEffect(() => {
    const el = contenidoRef.current?.querySelector<HTMLElement>(`[data-pestana="${CSS.escape(pestana)}"]`)
    setIndicador(el ? el.offsetTop + el.offsetHeight / 2 - 10 : null)
  }, [pestana, lista])
  const separadorPorUso = lista.findIndex(p => p.facturacion === 'por-uso')
  return (
    <div ref={refRiel} className={css.riel} role="toolbar" aria-orientation="vertical" aria-label={tr('Proveedores')} onKeyDown={onKeyDown}>
      <div ref={contenidoRef} className={css.rielContenido}>
        {indicador !== null && <span className={css.indicador} style={{ top: indicador }} aria-hidden />}
        <button type="button" data-pestana={FAVORITOS} aria-pressed={pestana === FAVORITOS} className={css.rielBoton} title={tr('Favoritos')} aria-label={tr('Favoritos')}
          tabIndex={pestana === FAVORITOS ? 0 : -1} onClick={() => onPestana(FAVORITOS)}>
          <Star size={18} aria-hidden className={css.estrellaRiel} />
        </button>
        <span className={css.rielSeparador} aria-hidden />
        {lista.map((p, i) => {
          const listo = listoParaElegir(p)
          const titulo = listo ? `${nombreProveedor(p)}${p.estado.plan ? ` · ${p.estado.plan}` : ''}${p.estado.detalle ? ` · ${p.estado.detalle}` : ''}`
            : tr('{proveedor}: no disponible. {motivo}', { proveedor: nombreProveedor(p), motivo: p.estado.detalle ?? '' })
          return (
            <span key={p.id} className="contents">
              {i === separadorPorUso && <span className={css.rielSeparador} aria-hidden title={tr('Pago por uso')} />}
              <button type="button" data-pestana={p.id} aria-pressed={pestana === p.id} data-apagado={!listo || undefined}
                className={css.rielBoton} title={titulo} aria-label={titulo} tabIndex={pestana === p.id ? 0 : -1} onClick={() => onPestana(p.id)}>
                <IconoProveedor proveedor={p} tamano={20} conAlias />
                {p.id === activo && <span className={css.puntoActivo} aria-hidden />}
              </button>
            </span>
          )
        })}
      </div>
    </div>
  )
}

function FilaModelo({ fila, indice, resaltada, elegida, buscando, nueva, atajo, onResaltar, onElegir, onFavorito }: {
  fila: Fila; indice: number; resaltada: boolean; elegida: boolean; buscando: boolean; nueva: boolean; atajo: number
  onResaltar: () => void; onElegir: () => void; onFavorito: () => void
}) {
  const { proveedor: p, modelo: m } = fila
  const ventana = ventanaCorta(m.ventana)
  const precio = p.facturacion === 'por-uso' && m.precio && (m.precio.entrada != null || m.precio.salida != null) ? `${formatoUsd(m.precio.entrada)} / ${formatoUsd(m.precio.salida)}` : null
  const detalle = [m.descripcion, ventana && tr('ventana {v}', { v: ventana })].filter(Boolean).join(' · ')
  return (
    <li id={`modelo-${indice}`} role="option" aria-selected={elegida} data-indice={indice} data-resaltada={resaltada || undefined}
      className={css.fila} onMouseMove={() => { if (!resaltada) onResaltar() }} onMouseDown={e => e.preventDefault()} onClick={onElegir} title={detalle || undefined}>
      <IconoProveedor proveedor={p} tamano={16} conAlias={buscando} />
      <span className={css.filaTexto}>
        <span className={css.nombre}>{m.nombre}<span className="sr-only">, {nombreProveedor(p)}</span></span>
        {elegida && <Check size={14} aria-hidden className={css.check} />}
        {buscando && <span className={css.subProveedor}>{nombreProveedor(p)}</span>}
        {nueva && <span className={css.chipNueva} title={tr('Otro proveedor: abre una conversación nueva')}><MessageSquarePlus size={10} aria-hidden />{tr('nueva')}</span>}
      </span>
      {precio && <span className={css.precio} title={tr('USD por millón de tokens: entrada / salida')}>{precio}</span>}
      <button type="button" className={css.estrella} data-favorito={fila.favorito || undefined} tabIndex={-1}
        aria-label={fila.favorito ? tr('Quitar de favoritos') : tr('Agregar a favoritos')} title={fila.favorito ? tr('Quitar de favoritos') : tr('Agregar a favoritos')}
        onClick={e => { e.stopPropagation(); onFavorito() }}>
        <Star size={12} aria-hidden />
      </button>
      {atajo >= 0 && <kbd className={css.atajo}>{MOD}{atajo + 1}</kbd>}
    </li>
  )
}

/** Estado real del proveedor elegido en el riel (T3: ModelPickerProviderNotices): por qué no está, o qué hay que saber. */
function AvisoProveedor({ p, lista, onClose }: { p: Proveedor; lista: Proveedor[]; onClose: () => void }) {
  if (!p.estado.conectado) {
    return (
      <div className={css.avisoProveedor} role="status">
        <p><CircleAlert size={12} aria-hidden /> {tr('{proveedor} no está disponible.', { proveedor: nombreProveedor(p) })} {p.estado.detalle ? tr(p.estado.detalle) : ''}</p>
        {p.estado.accion?.comando && (
          <button type="button" className={css.accion} onClick={() => { void navigator.clipboard?.writeText(p.estado.accion!.comando!); onClose() }}>
            <Copy size={11} aria-hidden /> {tr(p.estado.accion.etiqueta)} · <code>{p.estado.accion.comando}</code>
          </button>
        )}
      </div>
    )
  }
  const gemela = p.mismaCuentaQue ? lista.find(x => x.id === p.mismaCuentaQue) : null
  const plan = [p.estado.plan, p.estado.detalle].filter(Boolean).join(' · ')
  return (
    <div className={css.avisoProveedor} data-tipo={p.facturacion}>
      <p className={css.estadoLinea}><span className={css.puntoConectado} aria-hidden />{plan || tr('Conectado')}</p>
      {gemela && <p>{tr('Misma cuenta que {otra}: las dos carpetas tienen el mismo login.', { otra: nombreProveedor(gemela) })}</p>}
    </div>
  )
}
