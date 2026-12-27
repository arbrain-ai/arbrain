'use client'

import { tr } from '@/shared/i18n'
import { useRef, useCallback } from 'react'
import { Play, Pause, RotateCcw, RotateCw, X } from 'lucide-react'
import { useAudio } from '../contexts/AudioContext'
import {
  AudioBarFrame,
  BTN_CERRAR,
  BTN_PLAY,
  BTN_SALTO,
  TXT_CONTADOR,
} from './AudioBarChrome'
import { VelocidadAudio } from './VelocidadAudio'
import { ConservaRenglon } from './ConservaRenglon'
import { useIsMobile } from '@/shared/hooks/useMediaQuery'
import botonEnviar from './boton-enviar.module.css'

function fmt(s: number) {
  if (!isFinite(s) || s < 0) return '0:00'
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
}

/**
 * Barra del audio de un mensaje (1 oct 2026: mismo marco que ChatSpeechBar, AudioBarChrome).
 * tiempo a la izquierda · velocidad, −15, ▶ (en el eje del hilo), +15 · ✕ a la derecha ·
 * progreso arrastrable como línea fina a todo el ancho. En el teléfono se ve y se comporta como el lector (LectorFijo).
 */
export function GlobalAudioBar() {
  const { state, toggle, skip, setSpeed, seekTo, reset } = useAudio()
  const telefono = useIsMobile()
  const barRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)

  const handleSeek = useCallback(
    (clientX: number) => {
      const bar = barRef.current
      if (!bar || !state.duration) return
      const rect = bar.getBoundingClientRect()
      const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
      seekTo(pct * state.duration)
    },
    [state.duration, seekTo],
  )

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      draggingRef.current = true
      handleSeek(e.clientX)
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    },
    [handleSeek],
  )

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!draggingRef.current) return
      handleSeek(e.clientX)
    },
    [handleSeek],
  )

  const onPointerUp = useCallback(() => {
    draggingRef.current = false
  }, [])

  // Only render when audio is active
  const visible = !!state.messageId && state.duration > 0
  const renglon = telefono && <ConservaRenglon clave={visible ? 'audio' : ''} />
  if (!visible) return renglon || null

  const pct =
    state.duration > 0 ? (state.currentTime / state.duration) * 100 : 0

  return <>
    {renglon}
    <AudioBarFrame fija={telefono ? tr('Nota de voz') : undefined}
      izquierda={
        <span className={TXT_CONTADOR}>
          {fmt(state.currentTime)}
          {/* En 390 px el carril izquierdo mide ~50 px: solo el tiempo transcurrido. */}
          <span className="max-sm:hidden"> / {fmt(state.duration)}</span>
        </span>
      }
      velocidad={<VelocidadAudio valor={state.playbackRate} elegir={setSpeed} />}
      controles={
        <>
          <button onClick={() => skip(-15)} className={BTN_SALTO} title="-15s">
            <RotateCcw size={18} />
          </button>
          <button onClick={toggle} className={telefono ? botonEnviar.enviar : BTN_PLAY} aria-label={state.isPlaying ? tr('Pausar') : tr('Reproducir')}>
            {state.isPlaying ? (
              <Pause size={20} className="fill-current" />
            ) : (
              <Play size={20} className="fill-current ml-0.5" />
            )}
          </button>
          <button onClick={() => skip(15)} className={BTN_SALTO} title="+15s">
            <RotateCw size={18} />
          </button>
        </>
      }
      derecha={
        <button onClick={reset} className={BTN_CERRAR} title={tr('Cerrar')}>
          <X size={18} />
        </button>
      }
      /* Línea de progreso a todo el ancho en el borde inferior. La zona de arrastre mide
         16 px (antes 24) para no comerse los botones; la línea crece al pasar el cursor. */
      progreso={
        <div
          ref={barRef}
          className="group/seek absolute inset-x-0 bottom-0 flex h-4 cursor-pointer touch-none items-end"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <div className="relative h-[3px] w-full bg-card-active transition-[height] group-hover/seek:h-1.5">
            <div
              className="absolute inset-y-0 left-0 rounded-r-full bg-gradient-to-r from-brand to-brand-ink"
              style={{ width: `${pct}%`, transition: draggingRef.current ? 'none' : 'width 150ms' }}
            />
            <div
              className="absolute top-1/2 h-3 w-3 -translate-y-1/2 rounded-full bg-brand-ink opacity-0 shadow-[0_0_6px_rgba(140,39,241,0.5)] transition-opacity group-hover/seek:opacity-100"
              style={{ left: `calc(${pct}% - 6px)` }}
            />
          </div>
        </div>
      }
    />
  </>
}
