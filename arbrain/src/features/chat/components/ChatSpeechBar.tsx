'use client'
import { usaDobleOption } from '@/features/chat/lib/doble-option'
import { tr } from '@/shared/i18n'
import { useEffect, useSyncExternalStore, type ComponentProps, type RefObject } from 'react'
import { SkipBack, SkipForward, Play, Pause, X } from 'lucide-react'
import { chatSpeech, type SpeechState } from '../lib/chat-speech'
import { avisoGroqMostrado, avisoGroqVisible, cerrarAvisoGroq, suscribirAvisoGroq } from '../lib/aviso-groq-lector'
import { MARCA_DESDE_MIC } from '@/features/primer-arranque/lib/llaves'
import { useAjustes } from '@/shared/stores/ajustes-store'
import {
  AudioBarFrame,
  BTN_CERRAR,
  BTN_PLAY,
  BTN_SALTO,
  TXT_CONTADOR,
} from './AudioBarChrome'
import { ConservaRenglon } from './ConservaRenglon'
import { PastillaLector } from './PastillaLector'
import { VelocidadAudio } from './VelocidadAudio'

// Referencia ESTABLE para SSR y estado inactivo (Object.is en useSyncExternalStore).
const INACTIVE: SpeechState = { active: false, id: null, paused: false, rate: 1, idx: 0, total: 0, despierto: false, resumen: false, siguiendo: true }

/** Lo que la barra dice además de sus controles: la llave gratis de Groq (una vez) o que la pantalla se va a dormir. */
export type AvisoLector = 'groq' | 'pantalla' | null

// El aviso de pantalla solo importa donde la pantalla se duerme sola a los segundos:
// el teléfono. En escritorio sería ruido (y ahí la API tampoco hace falta).
const tactil = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches

/**
 * Cómo se presenta en el chat principal, con la tecla de reproducir que le toca. Con `hilo` es la pastilla que flota
 * (tableta y escritorio). Con `lugar`, la barra fija del teléfono (LectorFijo): dice sobre qué se ve, para que al pasar
 * del chat a una pestaña y volver el hilo quede en el mismo renglón. La ventana nativa y los demás usos no pasan nada y
 * conservan el marco simple.
 */
export type MarcoLector = { tecla: string } & ({ hilo: RefObject<HTMLElement | null> } | { lugar: 'chat' | 'pestana' })

export function ChatSpeechBar({ marco }: { marco?: MarcoLector } = {}) {
  const state = useSyncExternalStore(
    (cb) => (chatSpeech ? chatSpeech.subscribe(cb) : () => {}),
    () => (chatSpeech ? chatSpeech.getState() : INACTIVE),
    () => INACTIVE,
  )

  const avisoGroq = useSyncExternalStore(suscribirAvisoGroq, avisoGroqVisible, () => false)
  // Un documento del panel lleva sus controles en su propia pestaña (lo que vive en el panel no se pinta otra vez en el chat).
  const visible = !!chatSpeech && state.active && !state.id?.startsWith('doc:')
  // El aviso de Groq se dice una vez: queda anotado cuando esta barra lo pinta y se va al cerrar el lector.
  const pintaAviso = avisoGroq && visible
  useEffect(() => { if (pintaAviso) avisoGroqMostrado() }, [pintaAviso])
  useEffect(() => { if (!state.active) cerrarAvisoGroq() }, [state.active])

  const aviso: AvisoLector = avisoGroq ? 'groq' : !state.paused && !state.despierto && tactil() ? 'pantalla' : null
  return <>
    {marco && 'lugar' in marco && <ConservaRenglon clave={visible ? `${marco.lugar} ${aviso}` : ''} />}
    {visible && <BarraDelLector state={state} aviso={aviso} marco={marco} />}
  </>
}

/**
 * Lo que se pinta con el lector activo; puro (sin el motor) para el test. Tocar el texto no cambia nada de aquí: en iPhone,
 * lo que aparece bajo el dedo en el pointerdown se traga el clic (5 nov 2026, el botón «Seguir» de 74ed06648; ver
 * tests/chat/lector-toque-lee.test.ts). Si la mano movió el hilo, lo re-engancha tocar un párrafo o anterior/siguiente.
 */
export function BarraDelLector({ state, aviso = null, marco }: { state: SpeechState; aviso?: AvisoLector; marco?: MarcoLector }) {
  const pct = state.total > 0 ? ((state.idx + 1) / state.total) * 100 : 0

  return (
    <MarcoDelLector marco={marco}
      izquierda={
        <span className={TXT_CONTADOR} title={tr('Párrafo')}>
          {state.idx + 1}/{state.total}
        </span>
      }
      velocidad={<VelocidadAudio valor={state.rate} elegir={v => chatSpeech.fijarVelocidad(v)} />}
      controles={
        <>
          <button
            onClick={() => chatSpeech.prev()}
            className={BTN_SALTO}
            title={tr('Párrafo anterior')}
          >
            <SkipBack size={18} />
          </button>
          <button
            onClick={() => chatSpeech.pauseResume()}
            className={marco?.tecla ?? BTN_PLAY}
            title={state.paused ? (usaDobleOption ? tr('Reanudar (⌥ ⌥)') : tr('Reanudar (Ctrl+Espacio)')) : (usaDobleOption ? tr('Pausar (⌥ ⌥)') : tr('Pausar (Ctrl+Espacio)'))}
          >
            {state.paused ? (
              <Play size={20} className="fill-current ml-0.5" />
            ) : (
              <Pause size={20} className="fill-current" />
            )}
          </button>
          <button
            onClick={() => chatSpeech.next()}
            className={BTN_SALTO}
            title={tr('Párrafo siguiente')}
          >
            <SkipForward size={18} />
          </button>
        </>
      }
      derecha={
        <button onClick={() => chatSpeech.stop()} className={BTN_CERRAR} title={tr('Cerrar')}>
          <X size={18} />
        </button>
      }
      /* Progreso por párrafos (no interactivo: la voz no es scrubbeable) */
      progreso={
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-card-active">
          <div
            className="h-full rounded-r-full bg-gradient-to-r from-brand to-brand-ink"
            style={{ width: `${pct}%`, transition: 'width 200ms' }}
          />
        </div>
      }
      /* Si no se pudo retener la pantalla (Modo de Bajo Consumo la niega, y navegadores
         viejos no traen la API), iOS la va a dormir sola en cuanto dejes de tocar — y
         con ella el JS que mueve el resaltado. La voz sigue, el naranja se queda. Se
         avisa para que no parezca que el lector se rompió. */
      aviso={
        // LemonFox sin llave de Groq (29 oct 2026): una vez, cómo hacer que el resaltado siga la voz exacto. Mismo camino
        // que el micrófono sin llave: la marca de sesión hace que Ajustes › Voz salude con el porqué.
        aviso === 'groq' ? (
          <div className="chat-prose flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 pb-2.5 text-center" role="status">
            <p className="text-[11px] leading-snug text-muted">
              {tr('Con una llave gratis de Groq, el resaltado sigue la voz palabra por palabra. Créala en console.groq.com/keys y pégala en Arbrain › Ajustes › Voz (nunca en el chat).')}
            </p>
            <span className="flex gap-2">
              <button
                type="button"
                className="text-[11px] font-medium text-brand-ink hover:underline"
                onClick={() => {
                  try { sessionStorage.setItem(MARCA_DESDE_MIC, 'lector') } catch { /* sin storage */ }
                  cerrarAvisoGroq()
                  useAjustes.getState().abrir('voz')
                }}
              >
                {tr('Abrir Ajustes › Voz')}
              </button>
              <button type="button" className="text-[11px] text-muted hover:text-foreground/75" onClick={cerrarAvisoGroq}>
                {tr('Ahora no')}
              </button>
            </span>
          </div>
        ) : aviso === 'pantalla' ? (
          <div className="chat-prose px-4 pb-2.5 text-center">
            <p className="text-[10px] text-amber-500/80 leading-snug">
              {tr('No pude mantener la pantalla encendida (¿Modo de Bajo Consumo?). Si se apaga, la voz sigue pero el resaltado se queda atrás.')}
            </p>
          </div>
        ) : null
      }
    />
  )
}

function MarcoDelLector({ marco, ...partes }: ComponentProps<typeof AudioBarFrame> & { marco?: MarcoLector }) {
  if (marco && 'hilo' in marco) return <PastillaLector hilo={marco.hilo} {...partes} />
  return <AudioBarFrame fija={marco && tr('Lectura')} {...partes} />
}
