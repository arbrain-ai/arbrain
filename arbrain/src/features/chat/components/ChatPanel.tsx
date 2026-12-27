'use client'

import { tr, trn, trMarca, localeIntl } from '@/shared/i18n'
import { useMejora } from '@/features/mejoras/lib/mejoras-store'
import { AccesoConversaciones, CuentaChat, EspacioChat, miniatura, useExplorador } from './Explorar'
import { GaleriaChat } from './GaleriaChat'
import { VistaDelChat } from './VistaDelChat'
import './espacio-chat.css'
import { FileAttachmentCard } from './FileAttachmentCard'
import { LevyFace } from './LevyFace'
import { Retrato } from '@/shared/components/Retrato'
import type { LiveChatController } from '@/features/live/controller'
import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, KeyboardEvent, useCallback, memo, startTransition, useMemo, useSyncExternalStore, type ReactNode } from 'react'
import { ChartSpline, Plus, ArrowUp, AlertCircle, Copy, Check, Clock, ChevronDown, ImageIcon, X, ShieldAlert, Pencil, GitBranch, Undo2, FileText, AlarmClock, BellRing, Sparkles, Mic, MessagesSquare } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useLayoutStore } from '@/shared/stores/layout-store'
import { tocaLeerAhora } from '@/shared/lib/reposo'
import { useAuth } from '@/hooks/useAuth'
import { DespertadoresAviso } from './DespertadoresAviso'
import { ChatDraftStatus } from './ChatDraftStatus'
import {ImageAttachmentCard} from './ImageAttachmentCard'
import { TextAttachmentTray, UserMessageText } from './TextAttachmentCard'
import { ACCEPT_AUDIO, adjuntosDeAudio, esArchivoDeAudio, subirYTranscribirAudio, textoFase, type FaseAudio } from '../lib/audio-adjunto'
import { copyableUserText, decodeTextAttachments, encodeTextAttachments, isLongText, pastedTextFile, presentUserText, textAttachmentError, textMessageTitle, type TextAttachment } from '../lib/text-attachments'
import { clipboardImages, localImagePath, readPastedImage } from '../lib/image-paste'
import { esArchivoDeImagen, prepararImagen } from '../lib/image-prepare'
import { ErrorImagen, LIMITE_SUBIDA_BYTES, formatoBytes, mensajeFallosSubida, subirImagen, PERFIL_DATOS_MOVILES, PERFIL_NORMAL, type FalloSubida } from '../lib/image-upload'
import { esTelefonoAhora, useIsMobile } from '@/shared/hooks/useMediaQuery'
import { ACCEPT_DOCUMENTOS, esDocumentoAceptado, esUrlDeDocumento, mensajePorDefecto, nombreDesdeUrl, separarAdjuntos, urlPublicaDeStorage } from '../lib/adjuntos'
import composerUI from './composer-ui.module.css'
import botonEnviar from './boton-enviar.module.css'
import {resizeComposer} from '../lib/composer-size'
import {useComposerDraft} from '../hooks/useComposerDraft'
import {composerDraftKey,composerDrafts} from '../lib/composer-drafts'
import { salidaDelEnvio } from '../lib/envio-tras-moverse'
import { useChat, ChatMessage, ToolCall, TurnExtras } from '../hooks/useChat'
import { useChatHistory, ChatSession, PersistedMessage } from '../hooks/useChatHistory'
import { cacheSnapshot, getCachedSnapshot, isOnline } from '@/lib/local-first'
import { saveChatView, getChatView, dropChatView } from '../stores/chat-view-cache'
import { ChatSessions } from './ChatSessions'
import { useRecientesStore, recientes } from '../stores/recientes-store'
import dynamic from 'next/dynamic'
import { ImageLightbox, stripThinking } from './MarkdownMessage'
import { devolverAlComposer } from '../lib/fila-edicion'
import { proyectarVersiones, vinculoEdicion } from '../lib/versiones-mensaje'
import { cierreDelTurno, claveDeEdicion, desenlaceEdicion, editaA, esEditable, objetivoDeEdicion, ocurrenciaDesdeElFinal, pareceComando, respuestaDe, SIN_EDICION, terminarAntesDeEditar, ultimoEditable } from '../lib/edicion-mensaje'
import { confirmStopped } from '../lib/cancel-confirmation'
import { bifurcar } from '../lib/acciones-conversacion'
import { tieneMenu } from '../lib/atajos-conversacion'
import { archivosTocados, edicionesDelTurno } from '../lib/diff-edicion'
import { actividadPublica } from '../lib/turno-vivo'
import { EditorMensaje, type FaseEdicion } from './EditorMensaje'
import { AvisoVersionAnterior, NavegadorVersiones } from './VersionesMensaje'
import edicionUI from './edicion-mensaje.module.css'
import { ImagenRapida, useMetaImagen } from '@/shared/components/ImagenRapida'
import { esStorageOptimizable } from '@/lib/imagenes/variantes'
import { LazyMessage } from './LazyMessage'
import { useFueraDeVista } from '../hooks/useFueraDeVista'
import { cancelarDeslizamiento, deslizando, deslizarScroll, escalaRect, fijarScroll, observarDireccion } from '../lib/desplazar'
import { HILO_ACOMODADO, alFinalDelHilo, puntoDeLectura, sigueAlFinal, volverAlPunto, type PuntoLectura } from '../lib/punto-lectura'
import { HiloSeguro } from './HiloSeguro'
import { curarHilo, despuesDePintar, medirHilo, reportarHilo } from '../lib/hilo-vigia'
import { vigilarRueda } from '../lib/rueda-vigia'
const MarkdownMessage = dynamic(
  () => import('./MarkdownMessage').then((m) => m.MarkdownMessage),
  { ssr: false }
)
import { AudioButton } from './AudioButton'
import { ChatSpeechBar } from './ChatSpeechBar'
import { chatSpeech } from '../lib/chat-speech'
import { LectorPosicion } from './LectorPosicion'
import { TtsProbeOverlay } from './TtsProbeOverlay'
import { VoiceInput } from './VoiceInput'
import { EVENTO_ENVIAR_AL_DETENER, leerEnviarAlDetener, unirAlBorrador } from '../lib/nota-voz-borrador'
import { useLlaveVoz } from '../lib/voz-cliente'
import { MARCA_DESDE_MIC } from '@/features/primer-arranque/lib/llaves'
import { BotonReintentar } from './BotonReintentar'
import { useAjustes } from '@/shared/stores/ajustes-store'
import { WaveformPlayer } from './WaveformPlayer'
import { GlobalAudioBar } from './GlobalAudioBar'
import { CommandPalette, iconoDeComando } from './CommandPalette'
import { comandoDeMensaje, filtrarComandos, pideArgumentos, textoRelleno } from '../lib/command-catalog'
import { useCommandCatalog } from '../hooks/useCommandCatalog'
import { useCommandStore } from '../stores/command-store'
import { SelectorModelos } from './SelectorModelos'
import { useProveedores } from '../stores/proveedores-store'
import { espacioDeInicio, modeloDelEspacio, proveedorDelEspacio, recuerdaModelo, type ModeloProveedor, type Proveedor } from '../lib/proveedores'
import { effortLabel } from '../lib/effort-labels'
import { nombreProveedor } from '../lib/proveedores'

const MAC_TECLADO = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const MAC_ATAJO = MAC_TECLADO ? '⌘⇧M' : 'Ctrl+Shift+M'
import { PopoverAnclado } from '@/shared/components/PopoverAnclado'
import { PuntoAutonomo } from '@/features/seguridad/components/PermisosEnModelo'
import { esEspacioClaude } from '@/shared/lib/espacios-chat'
import { type EffortStop } from './EffortSlider'
import { compactoTerminado, esCompacto, lecturaCompacto } from '../lib/compacto'
import { CompactSeparator, Hilo } from './CompactSeparator'
import { DateSeparator } from './DateSeparator'
import { BurbujaUsuario, CopyBtn, NotasInyectadas, PieUsuario } from './MensajeUsuario'
import { LineaFija, LineaReenganche, Razonamiento } from './RastroTurno'
import { turnoSinEnganchar } from '../lib/turno-sin-enganchar'
import { esEspera, suscribirTurnosActivos, turnosActivos, versionTurnosActivos } from '../lib/turnos-activos'
import { CambiosTurno } from './CambiosTurno'
import { ChipMeta, VueltasMeta } from './MetaTurno'
import { metaVigente, type EstadoMeta } from '../lib/meta'
import { plegarTurno } from '../lib/rastro'
import { CabinaDelMensaje, CabinaProvider } from '@/features/cabina/Cabina'
import { esHerramientaCabina } from '@/features/cabina/model'
import { esPrimerMontajeDelChat, sesionDeEnlaceVigente } from '@/features/chat/lib/conversacion-al-abrir'
import { AgentesTrabajando } from '@/features/cabina/panel/AgentesTrabajando'
import { atenderEditor } from '@/features/editor/al-chat'
import { useColaMensajes } from '../hooks/useColaMensajes'
import { useTituloTrasComando } from '../hooks/useTituloTrasComando'
import { titularTrasComando } from '../lib/acciones-conversacion'
import { tituloEnVivo } from '../lib/titulo-comando'
import { SalidaDeFila, turnoVivoEnServidor, type EstadoSalida } from '../lib/fila-salida'
import { FilaServidor, cuerpoDelPendiente, type EstadoItemServidor } from '../lib/fila-servidor'
import { hiloLimpio } from '../lib/hilo-limpio'
import { partirEnNotas, plegarInyectadas, puedeInyectar } from '../lib/inyecciones'
import { ordenarPorTurno } from '../lib/orden-turnos'
import { hayNoVisto } from '../lib/session-status'
import { EVENTO_CAMBIO_SESION, type CambioSesion } from '../lib/cambios-sesion'
import { fueAMano, olvidarAMano } from '../lib/no-leida-a-mano'
import { botonDelComposer, destinoDelEnvio, detenerArmado, GRACIA_DETENER_MS, repiteTurnoEnCurso } from '../lib/envio-chat'
import { ColaMensajes } from './ColaMensajes'
import { QuestionCards } from './QuestionCard'
import { CajaSiguiente } from './CajaSiguiente'
import { TarjetaLlave } from './TarjetaLlave'
import { tarjetasLlaveDe } from '../lib/tarjeta-llave'
import { SaludServidorAviso } from './SaludServidorAviso'
import { cajaSiguienteDe, recomendadaDe } from '../lib/caja-siguiente'
import { TarjetasDelTurno } from './TarjetaComando'
import { ColaDelHilo } from '@/features/permisos/components/ColaDeAprobaciones'
import { HabitChecklist } from '@/features/sistema/components/HabitChecklist'
import { localDate } from '@/features/sistema/types'
import { ContextoChip, ContextoDetalle } from './ContextoChip'
import { ChipModelo, VARIANTE_BARRA } from './BarraCaja'
import { contextoDeConversacion, detalleTurno } from '../lib/contexto-conversacion'
import { AudioProvider } from '../contexts/AudioContext'
import { modelDisplayName } from '../stores/model-store'
import { bannerCuenta, useAccountStore, toChatAccount, CHAT_TABS, type ChatTab } from '../stores/account-store'
import { usePreferenciaMotor } from '@/features/modelo/preferencia-store'
import { useCatalogoModelos } from '@/features/modelo/catalogo-store'
import { inicioDeChatNuevo, espacioVigente } from '@/features/modelo/modelo-inicial'
import { useChatPrefsStore } from '../stores/chat-prefs-store'
import { esEdicionCliente } from '@/lib/edicion'
import { NOMBRE_SIN_DAR, PEDIDOS_BIENVENIDA, soloBienvenida } from '@/features/primer-arranque/textos/bienvenida'
import { BarraTour, type MensajeTour } from '@/features/primer-arranque/components/BarraTour'
import { esFaltaLlave, esLlaveRechazada, turnoSinCredito } from '@/features/primer-arranque/lib/sin-saldo'
import { LlaveEnChat } from '@/features/primer-arranque/components/LlaveEnChat'
import { RecargaEnChat } from '@/features/primer-arranque/components/RecargaEnChat'
import { EVENTO_BORRADOR_CHAT } from '@/features/cabina/documento/comentarios'

/** Lo que Levy no leyó al detenerlo: vuelve a la fila en pausa por id, con sus fotos. */
type SinLeer = Array<{ id: string; texto: string; imagenes?: string[] }>

const EDICION_CLIENTE = esEdicionCliente()

// ─── Copy button: vive en MensajeUsuario (lo comparten la burbuja del dueño y la de Levy) ────────────────────────

// El tercer botón del footer (📖 "Abrir en lector") murió el 15 jul 2026. Abría el mensaje
// en un overlay de texto plano para que el Speak Screen de iOS pudiera leerlo sin tragarse
// el sidebar y las tools. Era un parche de cuando no teníamos lectura propia: hoy el botón
// 🔊 lee el mensaje con la voz del dispositivo y resalta la palabra. Dos lectores para lo
// mismo era UX peor, no mejor. Se fueron con él ReaderOverlay y markdown-to-plaintext.

// ─── User image attachment (reuses lightbox from MarkdownMessage) ─────────────

// Miniaturas CUADRADAS fuera de la burbuja, alineadas a la derecha (1 oct 2026, Daniel: «no me gusta que se vean
// así rectangulares»). Antes iban dentro de la burbuja: una sola estiraba la burbuja a todo el ancho y varias
// quedaban en franjas panorámicas de 96 px de alto. El recorte cuadrado es solo la vista; el clic abre la imagen
// completa en el lightbox.
function UserImageAttachment({ src }: { src: string }) {
  const explorar = useExplorador()
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null)
  // Support multiple URLs separated by newline (los documentos se pintan aparte, como tarjeta)
  const urls = separarAdjuntos(src).imagenes
  if (urls.length === 0) return null

  return (
    <>
      <div className="mb-1.5 flex max-w-[85%] md:max-w-[75%] flex-wrap justify-end gap-1.5">
        {urls.map((url, i) => (
          <button
            key={i}
            data-explorar
            type="button"
            {...miniatura(explorar, { url, nombre: tr('Imagen {n}', { n: i + 1 }) }, () => setLightboxUrl(url))}
            aria-label={tr('Abrir imagen {n}', { n: i + 1 })}
            className="group/img relative block size-24 md:size-32 shrink-0 overflow-hidden rounded-xl border border-border bg-card cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
          >
            <MiniaturaAdjunta url={url} alt={tr('Imagen {n}', { n: i + 1 })} />
            <div className="absolute inset-0 bg-black/0 group-hover/img:bg-black/20 transition-colors flex items-center justify-center">
              <span className="opacity-0 group-hover/img:opacity-100 transition-opacity text-foreground/85">
                <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" x2="16.65" y1="21" y2="16.65"/><line x1="11" x2="11" y1="8" y2="14"/><line x1="8" x2="14" y1="11" y2="11"/></svg>
              </span>
            </div>
          </button>
        ))}
      </div>
      {lightboxUrl && <ImageLightbox src={lightboxUrl} alt={tr('Imagen adjunta')} onClose={() => setLightboxUrl(null)} />}
    </>
  )
}

// Miniatura a su tamaño real (5 oct 2026): una foto de 4 MB del teléfono se pedía entera para un cuadro de 128 px.
// Si el adjunto vive en Storage, va la variante AVIF de 1x/2x con placeholder; si no, la URL tal cual.
function MiniaturaAdjunta({ url, alt }: { url: string; alt: string }) {
  const { meta } = useMetaImagen(esStorageOptimizable(url) ? { url } : null)
  const clase = 'size-full object-cover transition-transform duration-200 group-hover/img:scale-[1.03]'
  return meta
    ? <ImagenRapida meta={meta} alt={alt} ajuste="cover" lazy className={clase} />
    : <img src={url} alt={alt} className={clase} loading="lazy" />
}

// ─── Documentos enviados por el usuario (PDF, Word, Excel…) ──────────────────
function UserDocumentAttachments({ src }: { src: string }) {
  const docs = separarAdjuntos(src).documentos
  if (docs.length === 0) return null
  return (
    <div className="mb-1.5 flex w-full max-w-[85%] md:max-w-[75%] flex-col items-end gap-1">
      {docs.map((url, i) => (
        <div key={i} className="w-full max-w-72">
          <FileAttachmentCard attachment={{ url, filename: nombreDesdeUrl(url), mimeType: 'application/octet-stream' }} />
        </div>
      ))}
    </div>
  )
}

// Documento en la caja, antes de enviar.
function DocumentoPendiente({ nombre, bytes, onRemove }: { nombre: string; bytes?: number; onRemove: () => void }) {
  return (
    <div className="relative my-2 flex max-w-60 items-center gap-2 rounded-xl border border-border bg-card py-2 pl-2.5 pr-10">
      <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-primary/15 bg-primary/10"><FileText size={16} className="text-primary" /></div>
      <div className="min-w-0">
        <p className="truncate text-[length:var(--tam-paso)] font-medium text-foreground/85">{nombre}</p>
        {bytes != null && <p className="text-[length:var(--tam-texto-meta)] text-muted/80">{formatoBytes(bytes)}</p>}
      </div>
      <button type="button" className="absolute right-1 top-1/2 -translate-y-1/2 flex size-8 items-center justify-center rounded-full border border-border bg-card" aria-label={tr('Quitar {nombre}', { nombre })} onClick={onRemove}><X size={16} /></button>
    </div>
  )
}

// «+» del composer: un menú con las formas de adjuntar. Desde el 15 dic 2026 es un círculo de tinta (BarraCaja), sin bisel.
export function MenuAdjuntar({ disabled, onFotos, onDocumentos, onAudio, onConsejo }: { disabled: boolean; onFotos: () => void; onDocumentos: () => void; onAudio: () => void; onConsejo?: () => void }) {
  const explorar = useExplorador()
  const [abierto, setAbierto] = useState(false)
  const raiz = useRef<HTMLDivElement>(null)
  const boton = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!abierto) return
    // El menú vive en un portal (PopoverAnclado): «dentro» es el botón o el menú.
    const fuera = (e: Event) => { const t = e.target as Node; if (!raiz.current?.contains(t) && !menu.current?.contains(t)) setAbierto(false) }
    const opciones = () => Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]') ?? [])
    opciones()[0]?.focus({ preventScroll: true })
    const tecla = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Tab' || e.key === 'Escape') {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation() }
        setAbierto(false)
        boton.current?.focus({ preventScroll: true })
        return
      }
      const items = opciones()
      if (!items.length || e.altKey || e.metaKey || e.ctrlKey) return
      const i = items.indexOf(document.activeElement as HTMLButtonElement)
      const destinos: Record<string, number> = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: items.length - 1 }
      if (!Object.hasOwn(destinos, e.key)) return
      e.preventDefault()
      e.stopPropagation()
      items[(destinos[e.key] + items.length) % items.length]?.focus()
    }
    document.addEventListener('pointerdown', fuera)
    document.addEventListener('focusin', fuera)
    document.addEventListener('keydown', tecla, true)
    return () => {
      document.removeEventListener('pointerdown', fuera)
      document.removeEventListener('focusin', fuera)
      document.removeEventListener('keydown', tecla, true)
    }
  }, [abierto])
  const elegir = (accion: () => void) => { setAbierto(false); boton.current?.focus({ preventScroll: true }); accion() }
  const opcion = 'flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-[13px] text-foreground/90 hover:bg-card-hover focus:outline-none focus-visible:bg-card-hover'
  return (
    <div ref={raiz} className="relative shrink-0">
      <button
        ref={boton}
        type="button"
        onClick={() => setAbierto(v => !v)}
        onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); setAbierto(true) } }}
        disabled={disabled}
        title={tr('Adjuntar')}
        aria-label={tr('Adjuntar fotos, documentos o audio')}
        aria-haspopup="menu"
        aria-expanded={abierto}
        className={composerUI.adjuntar}
      >
        <Plus size={18} strokeWidth={1.75} className={`transition-transform duration-150 ${abierto ? 'rotate-45' : ''}`} />
      </button>
      {abierto && (
        <PopoverAnclado ancla={boton} panelRef={menu} ancho={264} role="menu" data-menu-adjuntar aria-label={tr('Adjuntar')} className="rounded-xl border border-border bg-card p-1 shadow-xl overflow-y-auto overscroll-contain">
          <button type="button" role="menuitem" className={opcion} onClick={() => elegir(onFotos)}>
            <ImageIcon size={16} className="shrink-0 text-primary" />
            <span>{tr('Fotos e imágenes')}</span>
          </button>
          <button type="button" role="menuitem" className={opcion} onClick={() => elegir(onDocumentos)}>
            <FileText size={16} className="shrink-0 text-primary" />
            <span className="flex flex-col"><span>{tr('Documentos')}</span><span className="text-[11px] text-muted">{tr('PDF, Word, Excel, CSV, texto')}</span></span>
          </button>
          {/* Notas de voz (11 dic 2026): el audio se sube y se transcribe solo; Levy recibe el texto. */}
          <button type="button" role="menuitem" className={opcion} onClick={() => elegir(onAudio)}>
            <Mic size={16} className="shrink-0 text-primary" />
            <span className="flex flex-col"><span>{tr('Nota de voz o audio')}</span><span className="text-[11px] text-muted">{tr('m4a, mp3, wav, ogg · se transcribe solo')}</span></span>
          </button>
          {explorar && !explorar.seleccion && <button type="button" role="menuitem" className={opcion}
            onClick={() => elegir(() => { boton.current?.focus(); explorar.abrir({ id: 'demo' }) })}>
            <ChartSpline size={16} className="shrink-0 text-primary" />
            <span>{tr('Simular la caravana')}</span>
          </button>}
          {onConsejo && (
            <button type="button" role="menuitem" className={`${opcion} border-t border-border-subtle`} onClick={() => elegir(onConsejo)}>
              <Sparkles size={16} className="shrink-0 text-primary" />
              <span className="flex flex-col"><span>Pedir consejo a dos modelos</span><span className="text-[11px] text-muted">Claude + OpenAI</span></span>
            </button>
          )}
        </PopoverAnclado>
      )}
    </div>
  )
}

// ─── File attachment card (non-audio files) ──────────────────────────────────

// ─── Message bubble ───────────────────────────────────────────────────────────
// Layout fase 2 paso 3 (modelo Claude iOS): el USER lleva burbuja neutra sutil a
// la derecha; el ASSISTANT es texto plano a TODO el ancho — sin caja y sin avatar
// por mensaje (la identidad de Levy vive en el header). Metadata (hora, copy,
// audio, usage) se revela on-hover en desktop y queda visible en móvil.

// Botón detener: ms para que "mantener presionado" dispare el rollback total.
// Debe coincidir con la duración de la animación .msg-stop-ring (globals.css).
const HOLD_STOP_MS = 1100

interface MessageBubbleProps {
  leyendoDesde?: number
  msg: ChatMessage
  /** true solo para mensajes recién llegados — dispara la animación de entrada */
  isFresh?: boolean
  onAnswerQuestion?: (requestId: string, answers: Record<string, string> | null) => Promise<boolean>
  /** texto del user msg anterior — habilita "Reintentar" en burbujas de error */
  retryText?: string
  onRetry?: (text: string) => void
  /** estado de la conexión del teléfono (no de la actividad del agente): solo importa mientras este mensaje sigue en vuelo */
  connection?: 'online' | 'offline' | 'reconnecting'
  /** Corregir este mensaje en su burbuja: abre el editor, no detiene ni borra nada. */
  onEdit?: (msg: ChatMessage) => void
  /** El editor, cuando este mensaje se está corrigiendo: ocupa el lugar del texto en la misma burbuja. */
  editor?: ReactNode
  /** Este mensaje tiene versiones: cuál se ve (base cero), de cuántas, y cómo ir a otra. */
  version?: { indice: number; total: number; raiz: string; onIr: (raiz: string, indice: number) => void }
  /** Conversación aparte con todo hasta la respuesta de este turno, incluida. */
  onCrearConversacion?: (turnId: string) => void
  /** La conversación abierta: la tarjeta de llave segura le dice al servidor dónde está el pedido. */
  conversacion?: string | null
}

export const MessageBubble = memo(function MessageBubble({ msg, leyendoDesde, isFresh = false, onAnswerQuestion, retryText, onRetry, onEdit, editor, version, onCrearConversacion, connection = 'online', conversacion }: MessageBubbleProps) {
  const isUser = msg.role === 'user'
  const isVoiceNote = isUser && !!msg.audioUrl
  const hasAssistantAudio = !isUser && !!msg.audioUrl
  const tarjetasLlave = useMemo(() => tarjetasLlaveDe(msg), [msg])

  // Detect slash commands
  const catalogoComandos = useCommandStore((s) => s.catalogo)
  const cmdMatch = isUser ? comandoDeMensaje(catalogoComandos, msg.content) : null
  const cmdIcono = cmdMatch ? iconoDeComando(cmdMatch) : null
  const cmdArgs = cmdMatch ? msg.content.trim().slice(cmdMatch.name.length).trim() : ''
  const isCommand = !!cmdMatch && !isLongText(msg.content) && !decodeTextAttachments(msg.content).files.length

  // Solo se copia y se escucha la respuesta que se muestra debajo de la actividad.
  const compacto = compactoTerminado(msg)
  const plegado = useMemo(() => isUser ? null : plegarTurno(msg), [isUser, msg])
  const respuesta = plegado?.respuesta ?? ''
  // Si se seleccionó una respuesta antes de poder identificarla como avance,
  // terminar la selección en su nodo. Nunca retener los avances posteriores.
  const intermedios = plegado?.trabajo.filter(t => t.tipo === 'texto') ?? []
  const retenidos = leyendoDesde == null ? [] : intermedios.slice(leyendoDesde, leyendoDesde + 1)
  const rastro = retenidos.length && plegado ? {
    ...plegado, trabajo: plegado.trabajo.filter(t => t.tipo !== 'texto' || !retenidos.includes(t)),
  } : plegado
  // Lo que escribiste con Levy trabajando va donde él lo tomó: tramo de texto → tu mensaje → lo que siguió (1 nov 2026).
  // El resultado de Codex puede adelantarse al cierre durable. Solo abreviar la plantilla sin notas.
  const lectura = msg.inyectados?.length ? respuesta : lecturaCompacto(respuesta, msg.compact)
  const visible = lectura !== respuesta && !compacto ? '' : lectura
  // codex-sse adjunta el acumulado al error. Omitir solo la copia exacta ya representada en el turno.
  const adjunto = msg.error && visible && msg.content ? `\n\nRespuesta parcial:\n${msg.content}` : ''
  const diagnostico = adjunto && msg.diagnostic?.endsWith(adjunto) ? msg.diagnostic.slice(0, -adjunto.length) : msg.diagnostic
  const partes = isUser ? null : partirEnNotas(visible, msg.inyectados, !!msg.streaming)
  const conTexto = !isUser && msg.metadata?.jobId !== 'evening-reflection'
    && !(msg.metadata?.reporteVivo && !msg.metadata.reporteConTexto && msg.toolCalls?.length)
    && !!visible && !(msg.error && msg.diagnostic && respuesta.trim() === msg.diagnostic.trim())
  const time = msg.timestamp.toLocaleTimeString(localeIntl(), {
    hour: '2-digit',
    minute: '2-digit',
  })
  // Un solo cartel por cierre: detenido por ti es una palabra (o el renglón plegado, que ya dice «Se detuvo tras…»);
  // un error real lleva su causa y su reintento.
  const cierre = cierreDelTurno(msg)
  const detenidoSinRenglon = useMemo(() => cierre === 'detenido' && !!plegado && !actividadPublica(plegado.trabajo, false).filas.length, [cierre, plegado])
  const [pedidoDeshacer, setPedidoDeshacer] = useState(0)
  const puedeDeshacer = useMemo(() => !isUser && !msg.streaming && !!msg.metadata?.turnId && archivosTocados(edicionesDelTurno(msg)).length > 0, [isUser, msg])
  const puedeCrear = !!onCrearConversacion && !!msg.metadata?.turnId

  // Strip "[Nota de voz]: " prefix for display
  const transcription = isVoiceNote
    ? msg.content.replace(/^\[Nota de voz\]:\s*/i, '').trim()
    : null

  // ── Mensaje de Levy desde otra conversación (6 nov 2026, `conversacion {accion:"enviar"}`): nunca como burbuja de Daniel.
  // El contenido trae primero el encabezado para el modelo; se pinta solo el mensaje, bajo «Levy, desde «…»». ──
  if (isUser && msg.metadata?.origen?.tipo === 'despertador' && msg.metadata.origen.despertadorId?.startsWith('c-')) {
    const cuerpo = msg.content.split('\n\n').slice(1).join('\n\n').trim() || msg.content
    return (
      <div data-testid="mensaje-entre-conversaciones" className={`flex justify-center ${isFresh ? 'msg-enter' : ''}`}>
        <div className="w-full max-w-[85%] rounded-xl border border-border bg-card px-3 py-2 text-[13px]">
          <div className="mb-1 flex items-center gap-1.5 text-[11px] text-muted">
            <MessagesSquare size={11} className="shrink-0 text-brand-ink" />
            <span className="truncate">{msg.metadata.origen.etiqueta ? tr(msg.metadata.origen.etiqueta) : tr('Levy, desde otra conversación')}</span>
            <span className="text-muted/70">{time}</span>
          </div>
          <p className="whitespace-pre-wrap break-words text-foreground">{cuerpo}</p>
        </div>
      </div>
    )
  }

  // ── Chat vivo: el «mensaje» de un despertador lo escribió Levy para sí mismo, no Daniel ──
  if (isUser && msg.metadata?.origen?.tipo === 'despertador') {
    return (
      <div data-testid="despertador-disparado" className={`flex justify-center ${isFresh ? 'msg-enter' : ''}`}>
        <span className="inline-flex max-w-[85%] items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1 text-[11px] text-muted">
          <AlarmClock size={11} className="shrink-0 text-brand-ink" />
          <span className="truncate">{msg.metadata.origen.despertadorId?.startsWith('s-') ? tr('Subagente') : tr('Despertador')} · {msg.metadata.origen.etiqueta ?? msg.content}</span>
          <span className="text-muted/70">{time}</span>
        </span>
      </div>
    )
  }

  // ── USER: burbuja morada a la derecha (identidad Titaniumorphism) ──
  if (isUser) {
    // Solo imágenes, sin texto: no pintar una burbuja vacía bajo las miniaturas.
    const conBurbuja = isVoiceNote || isCommand || !!msg.content.trim() || !msg.imageUrl
    return (
      <div className={`group/usuario flex flex-col items-end ${isFresh ? 'msg-enter' : ''}`}>
        {msg.imageUrl && <UserImageAttachment src={msg.imageUrl} />}
        {msg.imageUrl && <UserDocumentAttachments src={msg.imageUrl} />}
        {/* v2: las acciones viven DEBAJO de la burbuja (como claude.ai); dentro dejaban
            una franja vacía bajo cada mensaje de una línea. */}
        {(conBurbuja || editor) && <BurbujaUsuario ancha={!!editor}>
          {editor ? editor : isVoiceNote && msg.audioUrl ? (
            <>
              <WaveformPlayer audioUrl={msg.audioUrl} messageId={msg.id} isUser />
              {transcription && (
                <div className="text-[11px] text-muted mt-1.5 leading-relaxed"><UserMessageText text={transcription}/></div>
              )}
            </>
          ) : isCommand && cmdMatch && cmdIcono ? (
            <div className="flex items-center gap-2">
              <div className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${cmdIcono.iconClass}`}>
                {cmdMatch.name === '/compact' ? <Hilo ancho={19} /> : <cmdIcono.icon size={13} strokeWidth={1.75} />}
              </div>
              <span className="font-mono font-semibold text-[13px] text-foreground">{cmdMatch.name}</span>
              {cmdArgs && <span className="text-[12px] text-muted min-w-0 break-words">{cmdArgs}</span>}
            </div>
          ) : (
            <UserMessageText text={msg.content}/>
          )}
        </BurbujaUsuario>}
        <PieUsuario estado={version && <NavegadorVersiones indice={version.indice} total={version.total} onIr={i => version.onIr(version.raiz, i)} />}>
          {onEdit && !editor && !isVoiceNote && !isCommand && (
            <button
              onClick={() => onEdit(msg)}
              title={tr('Editar mensaje')}
              aria-label={tr('Editar mensaje')}
              className="p-1 rounded-md text-muted/70 hover:text-foreground hover:bg-white/10 transition-colors"
            >
              <Pencil size={12} />
            </button>
          )}
          <CopyBtn text={copyableUserText(msg.content)} />
          <p className="text-[10px] text-muted/80">{time}</p>
        </PieUsuario>
      </div>
    )
  }

  // ── ASSISTANT: texto plano a TODO el ancho (fase 2 paso 3, modelo Claude iOS:
  // cero avatar por mensaje — la identidad de Levy vive en el header) ──
  return (
    <div className={isFresh ? 'msg-enter' : ''}>
      {/* El TTS extrae solo data-tts-content; los controles de actividad
          permanecen accesibles para lectores de pantalla. */}
      {/* Un turno fallido NO tiñe de rojo lo que Levy sí alcanzó a escribir: el
          fallo vive en su propio aviso al pie (v2, 30 sep noche). */}
      <article className="group min-w-0 text-[15px] leading-relaxed">

        {msg.metadata?.origen?.tipo === 'espontanea' && (
          <div data-testid="despertar-espontaneo" className="flex items-center gap-1.5 mb-1.5">
            <span className="inline-flex max-w-full items-center gap-1 px-2 py-0.5 rounded-full bg-card border border-border text-[10px] font-medium text-muted">
              <BellRing size={10} className="shrink-0 text-brand-ink" />
              <span className="truncate">{msg.metadata.origen.etiqueta ? tr(msg.metadata.origen.etiqueta) : tr('Levy retomó por su cuenta')}</span>
            </span>
          </div>
        )}

        {msg.metadata?.source === 'cron' && (
          <div aria-hidden className="flex items-center gap-1.5 mb-1.5">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-card border border-border text-[10px] font-medium text-muted">
              <Clock size={10} />
              {tr(msg.metadata.jobLabel ?? msg.metadata.jobId ?? 'Cron')}
            </span>
          </div>
        )}

        {compacto && <CompactSeparator {...compacto} />}
        <Razonamiento key={msg.metadata?.turnId ?? msg.id} msg={msg} connection={connection} plegado={rastro ?? undefined} />
        {/* Lo que el dueño escribió con el turno vivo es conversación, no auditoría: queda a la vista. Aquí solo las
            guardadas sin lugar (antes del 1 nov) o, sin texto aún, todas; las demás van dentro de la respuesta. */}
        {partes && <NotasInyectadas notas={conTexto ? partes.arriba : [...partes.arriba, ...partes.tramos.flatMap(t => t.notas)]} />}

        {/* La Cabina: las vistas nacen cuando Levy usa la herramienta, ANTES de
            redactar; por eso van arriba de su texto y su pregunta de cierre queda al final. */}
        {msg.toolCalls?.some(t => esHerramientaCabina(t.toolName)) && <CabinaDelMensaje msg={msg} />}

        {msg.metadata?.jobId === 'evening-reflection' ? (
          <HabitChecklist date={localDate(msg.timestamp)} />
        ) : msg.metadata?.reporteVivo && !msg.metadata.reporteConTexto && msg.toolCalls?.length ? null /* reportes de antes del 10 oct: viven en su vista (arriba); su texto largo queda para el push y el historial */
        : (respuesta || retenidos.length > 0) && !(msg.error && msg.diagnostic && respuesta.trim() === msg.diagnostic.trim()) ? (
          // Cursor ▍ pegado al final del texto mientras streamea (feel Claude) —
          // se inyecta en el markdown para quedar inline en el último nodo.
          // data-tts-content: el botón Escuchar lee ESTE DOM con la voz del dispositivo. Sin el razonamiento
          // fundido de las sesiones CLI (<!--thinking-->).
          [...retenidos, null].map((anterior, indice) => (
            <div key={indice} data-tts-content={anterior ? undefined : msg.id}
              data-selectable data-lectura-desde={intermedios.length} data-tts-exclude={anterior ? '' : undefined}>
              {(anterior ? [{ texto: anterior.texto, notas: [] }] : partes?.tramos ?? [{ texto: respuesta, notas: [] }]).map((tramo, i, todos) => {
                const vivo = !anterior && i === todos.length - 1 && !!msg.streaming
                return <Fragment key={i}>
                  {(tramo.texto || vivo) && <MarkdownMessage content={vivo ? tramo.texto + ' ▍' : tramo.texto} streaming={vivo} ancho />}
                  {tramo.notas.length > 0 && <NotasInyectadas notas={tramo.notas} />}
                </Fragment>
              })}
            </div>
          ))
        ) : null}

        {/* La meta (27 oct 2026): las revisiones del `/goal` van plegadas DEBAJO de la respuesta; nunca la entierran. */}
        <VueltasMeta meta={msg.meta} streaming={!!msg.streaming} />

        {/* Ver y deshacer (27 oct 2026): el turno que cambió archivos CIERRA con una fila «Levy cambió 2 memorias y 1 skill · Ver cambios». */}
        {!msg.streaming && <CambiosTurno msg={msg} pedido={pedidoDeshacer} />}

        {cierre === 'detenido' ? (
          detenidoSinRenglon && <p role="status" data-turno-detenido className={edicionUI.detenido}>{tr('Detenido')}</p>
        ) : msg.error && EDICION_CLIENTE && turnoSinCredito(msg) ? (
          // A/B ronda 2: sin crédito no es un error crudo, es el paso de recarga (el mismo del primer arranque).
          <RecargaEnChat onReintentar={retryText && onRetry ? () => onRetry(retryText) : undefined} />
        ) : msg.error && EDICION_CLIENTE && (esLlaveRechazada(msg) || esFaltaLlave(msg)) ? (
          // Humo 13 oct y prueba en Windows 22 oct: llave rechazada, o ni llave ni sesión → qué falta y el atajo a Ajustes › Llaves.
          <LlaveEnChat diagnostico={msg.diagnostic ?? ''} onReintentar={retryText && onRetry ? () => onRetry(retryText) : undefined} />
        ) : cierre === 'fallo' ? (
          <div role="status" className="chat-falla">
            <AlertCircle size={15} aria-hidden />
            <div>
              <b>{diagnostico ? tr('Este turno no terminó.') : tr('No se completó.')}</b>
              {/* Tras un reinicio, la causa ya va escrita al final del texto parcial: no se repite. */}
              {diagnostico && !visible.includes(diagnostico) && <p>{tr(diagnostico)}</p>}
              {retryText && onRetry && <button onClick={() => onRetry(retryText)} className="pg-boton">{tr('Reintentar')}</button>}
            </div>
          </div>
        ) : msg.diagnostic && (
          <p role="status" className="mt-2 text-sm leading-relaxed text-muted">
            {tr(msg.diagnostic)}
          </p>
        )}
        {msg.branch && !version && (
          <p className="mt-2 flex items-center gap-1.5 text-[12px] italic text-muted/70"><GitBranch size={12} className="shrink-0" aria-hidden />{tr('Continuación desde un mensaje editado. El historial anterior se conserva.')}</p>
        )}

        {/* Botón Play (27 oct 2026, edición cliente): lo que Levy necesita que apruebes, en el hilo del turno vivo. */}
        {EDICION_CLIENTE && msg.streaming && <TarjetasDelTurno />}

        {/* Llave segura (24 nov 2026): Levy pidió una llave con pedir_llave; el valor va directo al .env, nunca al chat. */}
        {tarjetasLlave.map(t => <TarjetaLlave key={t.toolId} tarjeta={t} conversacion={conversacion} />)}

        {/* Pregunta interactiva (AskUserQuestion): botones tocables */}
        {msg.questionPrompts && msg.questionPrompts.length > 0 && onAnswerQuestion && (
          <QuestionCards prompts={msg.questionPrompts} onAnswer={onAnswerQuestion} />
        )}

        {/* Reintentar en errores — reenvía el mensaje del user tal cual */}


        {/* Assistant audio attachment — rendered below text */}
        {hasAssistantAudio && msg.audioUrl && (
          <div className="mt-2">
            <WaveformPlayer audioUrl={msg.audioUrl} messageId={msg.id} isUser={false} />
          </div>
        )}
        {/* Non-audio file attachments — rendered as download cards */}
        {msg.fileAttachments?.filter((f) => !f.mimeType.startsWith('audio/')).map((attachment, i) => (
          <FileAttachmentCard key={i} attachment={attachment} />
        ))}

        {/* Sello de downgrade: el modelo que PEDISTE no fue el que RESPONDIÓ este
            turno (típicamente Fable declinó por seguridad y Opus contestó). Es
            señal, no chrome → siempre visible, no hover-gated como el usage. */}
        {!msg.streaming && msg.downgrade && (
          <div
            className="mt-1.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-400/10 text-amber-500/90 border border-amber-400/20"
            title={
              msg.downgrade.refusal
                ? tr('{de} declinó por seguridad{categoria} — {a} respondió este turno.', { de: modelDisplayName(msg.downgrade.from) ?? msg.downgrade.from, categoria: msg.downgrade.category ? ` (${msg.downgrade.category})` : '', a: modelDisplayName(msg.downgrade.to) ?? msg.downgrade.to })
                : tr('{de} no estaba disponible — {a} respondió este turno.', { de: modelDisplayName(msg.downgrade.from) ?? msg.downgrade.from, a: modelDisplayName(msg.downgrade.to) ?? msg.downgrade.to })
            }
          >
            <ShieldAlert size={11} className="shrink-0" />
            <span>
              {modelDisplayName(msg.downgrade.from) ?? msg.downgrade.from}
              {' → '}
              {modelDisplayName(msg.downgrade.to) ?? msg.downgrade.to}
              {' · '}
              {msg.downgrade.refusal ? tr('seguridad') : tr('capacidad')}
            </span>
          </div>
        )}

        {/* Footer: acciones + usage + hora — hover en desktop, visible en móvil.
            Solo cuando el turno terminó (Claude no muestra chrome durante stream). */}
        {!msg.streaming && (visible || puedeCrear || puedeDeshacer) && (
          // Footer accionable NO va aria-hidden: los botones (Escuchar/Copiar/Lector)
          // deben ser alcanzables por VoiceOver — así Daniel puede abrir el lector
          // con el screen reader activo. El ruido no accionable (usage + hora) sí se
          // oculta al árbol de accesibilidad para no ensuciar la lectura.
          <div data-acciones-turno className="flex items-center mt-1 gap-1.5 opacity-60 active:opacity-100 focus-within:opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity duration-200">
            {/* stripThinking: en sesiones CLI recargadas el thinking va fundido
                en content (<!--thinking-->). Copiar/escuchar/leer NO debe arrastrarlo. */}
            {/* «Escuchar» con la voz del dispositivo (Web Speech): sin llave, también en la edición cliente (21 oct 2026). */}
            {visible && <AudioButton messageId={msg.id} />}
            {/* «Escuchar resumen» retirado del pie (30 oct 2026, pedido del dueño: no aportaba nada nuevo); la lógica sigue en resumen-hablado.ts. */}
            {visible && <CopyBtn text={stripThinking(visible)} />}
            {puedeCrear && <button type="button" data-crear-conversacion onClick={() => onCrearConversacion?.(msg.metadata!.turnId!)}
              title={tr('Crear conversación desde aquí')} aria-label={tr('Crear conversación desde aquí')}><GitBranch size={14} /></button>}
            {puedeDeshacer && <button type="button" data-deshacer-turno onClick={() => setPedidoDeshacer(n => n + 1)}
              title={tr('Deshacer cambios desde aquí')} aria-label={tr('Deshacer cambios desde aquí')}><Undo2 size={14} /></button>}
            {/* Solo la hora (2 oct 2026): el contexto de la conversación vive en la barra de escribir y el
                desglose de ESTE turno (entrada, salida, duración, costo) aparece al pasar el cursor. */}
            <div aria-hidden className="flex items-center gap-1.5 ml-1">
              <p data-hora-turno title={detalleTurno(msg.usage) ?? undefined} className="text-[length:var(--tam-texto-meta)] text-muted cursor-default whitespace-nowrap">{time}</p>
            </div>
          </div>
        )}
      </article>
    </div>
  )
}, (prev, next) => {
  const p = prev.msg, n = next.msg
  return p.id === n.id && p.metadata?.turnId === n.metadata?.turnId
    && prev.leyendoDesde === next.leyendoDesde
    && p.fileAttachments === n.fileAttachments
    && p.content === n.content
    && p.streaming === n.streaming
    && p.error === n.error
    && p.toolCalls === n.toolCalls
    && p.inyectados === n.inyectados
    && p.toolInputs === n.toolInputs
    && p.toolOutputs === n.toolOutputs
    && p.thinking === n.thinking
    && p.cronologia === n.cronologia
    && p.runtimeItems === n.runtimeItems
    && p.meta === n.meta
    && p.todos === n.todos
    && p.tasks === n.tasks
    && p.toolSummaries === n.toolSummaries
    && p.questionPrompts === n.questionPrompts
    && p.status === n.status
    && p.usage === n.usage
    && p.metadata?.startedAt === n.metadata?.startedAt
    && p.downgrade === n.downgrade
    && p.terminalStatus === n.terminalStatus
    && p.nativeSessionId === n.nativeSessionId
    && p.diagnostic === n.diagnostic
    && p.solicitaCompacto === n.solicitaCompacto
    && p.compactandoDesde === n.compactandoDesde
    && p.compact === n.compact
    && p.fila === n.fila
    && prev.connection === next.connection
    && prev.retryText === next.retryText
    && prev.editor === next.editor
    && !!prev.onEdit === !!next.onEdit
    && !!prev.onCrearConversacion === !!next.onCrearConversacion
    && prev.version?.indice === next.version?.indice && prev.version?.total === next.version?.total && prev.version?.raiz === next.version?.raiz
})

// ─── Magic-word highlight overlay ─────────────────────────────────────────────
// Renders the textarea content as a transparent ghost layer beneath, with
// "ultrathink" / "think harder" / "think hard" tinted with a rainbow gradient.
// The textarea itself uses `text-transparent` + visible caret so the user only
// sees the rendered overlay text. Selection still works because the textarea
// remains the actual input surface.

const MAGIC_WORDS_RE = /(\bultracode\b|\bultrathink\b|\bthink harder\b|\bthink hard\b)/gi

function hasUltrathink(input: string): boolean {
  return /\bultrathink\b/i.test(input)
}

// "ultracode" en el mensaje = ese turno entra al Workflow tool (orquestación
// multi-agente). Trigger nativo del Agent SDK 0.3.201 — violeta como en Claude Code.
function hasUltracodeWord(input: string): boolean {
  return /\bultracode\b/i.test(input)
}

// Stateless test (no /g flag) — safe to call without resetting lastIndex.
// Used to decide whether to activate the ghost-overlay technique. When the
// input has zero magic words we render a plain visible textarea, which avoids
// the scroll-desync class of bugs entirely (caret + text always in sync).
const MAGIC_WORDS_TEST = /\b(?:ultracode|ultrathink|think harder|think hard)\b/i
function hasAnyMagicWord(input: string): boolean {
  return MAGIC_WORDS_TEST.test(input)
}

function inferEffort(input: string): 'low' | 'medium' | 'high' | 'max' | undefined {
  if (/\bultrathink\b/i.test(input)) return 'max'
  if (/\bthink harder\b/i.test(input)) return 'high'
  if (/\bthink hard\b/i.test(input)) return 'medium'
  return undefined
}

function HighlightedInputOverlay({ value }: { value: string }) {
  if (!value) return null
  const parts = value.split(MAGIC_WORDS_RE)
  return (
    <>
      {parts.map((part, i) => {
        if (MAGIC_WORDS_RE.test(part)) {
          // Reset regex state — split + test on the same global regex shares lastIndex
          MAGIC_WORDS_RE.lastIndex = 0
          // ultracode = violeta sólido (paridad con Claude Code CLI);
          // la familia ultrathink conserva el gradiente rainbow.
          if (/^ultracode$/i.test(part)) {
            return (
              <span key={i} className="font-semibold text-brand-ink">
                {part}
              </span>
            )
          }
          return (
            <span
              key={i}
              className="font-semibold bg-gradient-to-r from-pink-400 via-violet-400 via-cyan-400 to-amber-400 bg-clip-text text-transparent"
              style={{ backgroundSize: '200% 100%' }}
            >
              {part}
            </span>
          )
        }
        MAGIC_WORDS_RE.lastIndex = 0
        return <span key={i} className="text-foreground">{part}</span>
      })}
    </>
  )
}

// ─── Main panel ───────────────────────────────────────────────────────────────

// Página de historial: al abrir una sesión solo bajamos los últimos N mensajes
// (la sesión "Automatizaciones" acumula cientos = ~1.3MB si se baja completa).
// El resto se pagina hacia atrás bajo demanda.
// 30 (antes 60): página inicial estilo Claude iOS — payload y parseo a la
// mitad al abrir; el historial viejo entra por scroll-up (cursor `before`).
const MESSAGES_PAGE_SIZE = 30

/** Saludo de la hora local, como lo haría una persona (no «Hola» a las 11 p. m.). */
function saludoPorHora(d = new Date()) {
  const h = d.getHours()
  return h < 5 ? tr('Buenas noches') : h < 12 ? tr('Buenos días') : h < 19 ? tr('Buenas tardes') : tr('Buenas noches')
}

// Documento: se lee a memoria (mismo motivo que las imágenes) y se valida el peso; no se transforma.
async function prepararDocumento(file: File): Promise<File> {
  const nombre = file.name || 'documento'
  if (file.size > LIMITE_SUBIDA_BYTES) throw new ErrorImagen('demasiado-grande', tr('«{nombre}» pesa {peso} y el máximo es {maximo}. Divídelo o exporta solo las páginas que necesitas.', { nombre, peso: formatoBytes(file.size), maximo: formatoBytes(LIMITE_SUBIDA_BYTES) }))
  let bytes: ArrayBuffer
  try { bytes = await file.arrayBuffer() } catch { throw new ErrorImagen('ilegible', tr('No pude leer «{nombre}»: el sistema ya no lo tiene disponible. Vuelve a adjuntarlo.', { nombre })) }
  if (bytes.byteLength === 0) throw new ErrorImagen('ilegible', tr('«{nombre}» está vacío. Revisa el archivo y vuelve a adjuntarlo.', { nombre }))
  return new File([bytes], nombre, { type: file.type })
}

// `imagenesSubidas`: adjuntos que ya están en el storage (un mensaje de la fila que regresó a editarse). Salen
// tal cual, antes de las fotos nuevas, sin volver a subirse.
const EMPTY_CHAT_DRAFT={input:'',textFiles:[] as TextAttachment[],imageFiles:[] as File[],imagenesSubidas:[] as string[]}

// También antes del primer token hay un turno propio (pedido, herramientas o
// pensamiento). La última página guardada aún puede ser la del turno anterior.
function parcialLocal(messages: ChatMessage[]) {
  const ultimo = messages.at(-1)
  return ultimo?.role === 'assistant' && ultimo.id.startsWith('a-') ? ultimo : null
}

// «Ir al final» solo tiene sitio si queda contenido debajo. La cortesía visual
// de 80 px no altera el ancla ni el umbral de seguimiento del lector (2 px).
const mostrarFlecha = (el: HTMLElement) => el.scrollHeight - el.clientHeight - el.scrollTop >= 80

export function ChatPanel({ headerAction, onConsejo, liveMode = false, onLiveController }: { headerAction?: ReactNode; onConsejo?: () => void; liveMode?: boolean; onLiveController?: (controller: LiveChatController) => void } = {}) {
  const { chatSessionsPanelOpen, closeChatSessionsPanel, barraFundida } = useLayoutStore()
  const { profile } = useAuth()
  // TEMPORAL (2026-07-08): espacio de cuenta (Tú ↔ bro-claude). Filtra el sidebar
  // y decide qué suscripción factura los turnos. Ver stores/account-store.
  const account = useAccountStore((s) => s.account)
  const cuentaActiva = account === 'yt' || account === 'bro' ? `${account} · ${bannerCuenta(account)}` : account
  const tituloLevy = account === 'default' ? tr('Hablar con Levy en persona') : `${tr('Hablar con Levy en persona')} · ${tr('Cuenta')} ${cuentaActiva}`
  const setAccount = useAccountStore((s) => s.setAccount)
  // Pestaña Crons (2026-07-13): vista de solo-lectura sobre las sesiones de
  // cron jobs / procesos de fondo. No es un espacio de cuenta: no cambia qué
  // suscripción factura ni dónde nacen conversaciones nuevas.
  const [showCronsTab, setShowCronsTab] = useState(false)
  // Si Daniel apaga la pestaña Crons en Settings mientras la está viendo, la
  // vista vuelve sola a su espacio de cuenta (si no, el sidebar se queda en una
  // pestaña que ya no existe).
  const cronsTabEnabled = useChatPrefsStore((s) => s.cronsTabEnabled)
  useEffect(() => {
    if (!cronsTabEnabled) setShowCronsTab(false)
  }, [cronsTabEnabled])
  const history = useChatHistory(account, showCronsTab ? 'crons' : 'chats')
  const [activeSession, renderSession] = useState<ChatSession | null>(null)
  const [loadingSession, setLoadingSession] = useState(false)

  // Espejo en ref del activeSession para callbacks capturados por streams en vuelo.
  // BUG que esto mata (detectado 6 jul con el default de conversación nueva): el
  // closure de onSave dentro de sendMessage se captura ANTES de que handleSend
  // pre-cree la sesión → al terminar el stream, `activeSession` del closure seguía
  // null y creaba una SEGUNDA sesión (duplicada, sin mapping SDK). El ref siempre
  // lee el valor actual.
  const selectSeqRef = useRef(0)                            // guard contra switches rápidos de sesión
  const activeSessionRef = useRef<ChatSession | null>(null)
  // Dos selecciones pueden llegar antes del próximo render. También /live
  // y los callbacks de realtime deben ver el destino desde el mismo clic.
  const setActiveSession = useCallback((session: ChatSession | null) => {
    activeSessionRef.current = session
    renderSession(session)
  }, [])

  // Slash commands — static, no network call needed
  const listaComandosId = useId()
  const [paletteQuery, setPaletteQuery] = useState<string | null>(null)
  const [paletteSelectedIndex, setPaletteSelectedIndex] = useState(0)
  const catalogoComandos = useCommandCatalog(account)
  // Un solo filtro para la paleta y el teclado: así el índice seleccionado coincide.
  const comandosFiltrados = useMemo(
    () => (paletteQuery === null ? [] : filtrarComandos(catalogoComandos, paletteQuery)),
    [catalogoComandos, paletteQuery],
  )
  // El selector de modelo se ancla a su chip (1 nov 2026): mide el aire alrededor y nunca sale de la ventana.
  const modelChipRef = useRef<HTMLElement>(null)
  // Anclas de los demás popovers de la barra (1 nov 2026): cada uno se pega a lo que lo abre (PopoverAnclado).
  const contextoChipRef = useRef<HTMLButtonElement>(null)
  const composerCajaRef = useRef<HTMLDivElement>(null)
  // Selector al estilo T3 Code (11 dic 2026): el esfuerzo vive en la columna del selector de modelos. /effort y ⌘⇧E
  // lo abren con el foco en los niveles; ya no hay un popover de esfuerzo aparte.
  const [enfoqueSelector, setEnfoqueSelector] = useState<'modelo' | 'esfuerzo' | null>(null)
  const setShowEffortSlider = useCallback((abrir: boolean) => {
    if (!abrir) return
    setEnfoqueSelector('esfuerzo')
  }, [])
  // Detalle del indicador de contexto de la barra de escribir (2 oct 2026).
  const [showContexto, setShowContexto] = useState(false)

  const handleSave = useCallback(
    async (userMsg: string, assistantMsg: string, extras: TurnExtras) => {
      // A QUÉ CONVERSACIÓN VA ESTE TURNO. El turno trae su destino desde que se
      // envió (extras.sessionId). Antes esto se resolvía aquí, AL FINAL, leyendo
      // "la conversación abierta" — y al terminar ya podías estar en otra: el
      // turno aterrizaba en la equivocada, o si habías saltado a una conversación
      // nueva (ref vacío) se creaba OTRA sesión con el mismo primer mensaje. Esos
      // eran los duplicados del historial al trabajar en paralelo. El ref queda
      // solo de red para turnos sin dueño explícito (inyección de cron, completion
      // en background), y crear sesión es el último recurso.
      const turnSessionId = extras.sessionId ?? activeSessionRef.current?.id ?? null

      // SDK-only ("sdk:*"): la verdad vive en el transcript del daemon — NO hay
      // filas en Supabase que escribir (intentarlo truena con el uuid y sin
      // resolve el ACK jamás dispara). Resolver sin guardar: el ACK significa
      // "estoy viendo el turno", no solo "lo guardé".
      if (turnSessionId?.startsWith('sdk:') || (!turnSessionId && activeSessionRef.current?.isSDKOnly)) return

      let destinoId = turnSessionId
      if (!destinoId) {
        const seq = selectSeqRef.current
        const session = await history.createSession(userMsg)
        destinoId = session.id
        // Solo adoptar la sesión recién creada como la activa si el usuario sigue
        // sin ninguna abierta: si ya se movió a otra, cambiarle la vista debajo
        // de los pies sería peor que el bug que esto arregla.
        if (seq === selectSeqRef.current && !activeSessionRef.current) {
          setActiveSession(session)
        }
      }
      // Metadata del assistant: extras del turno (attachments, tasks, summaries,
      // preguntas, sugerencias, usage) — reconstruyen la conversación al recargar.
      const assistantMeta: Record<string, unknown> = {}
      // turnId en AMBAS filas: el índice único (metadata->>'turnId', role) hace
      // atómico el dedupe contra el guardado de respaldo del server.
      if (extras.turnId) assistantMeta.turnId = extras.turnId
      if (extras.fileAttachments?.length) assistantMeta.fileAttachments = extras.fileAttachments
      if (extras.tasks?.length) assistantMeta.tasks = extras.tasks
      if (extras.toolSummaries?.length) assistantMeta.toolSummaries = extras.toolSummaries
      if (extras.questionPrompts?.length) assistantMeta.questionPrompts = extras.questionPrompts
      if (extras.suggestions?.length) assistantMeta.suggestions = extras.suggestions
      if (extras.usage) assistantMeta.usage = extras.usage
      if (extras.compact) assistantMeta.compact = extras.compact
      if (extras.nativeSessionId) assistantMeta.nativeSessionId = extras.nativeSessionId
      if (extras.downgrade) assistantMeta.downgrade = extras.downgrade
      // Tools expandibles: nombre + input + output por tool (ya capados por
      // useChat/daemon) para que la sesión recargada pueda expandir igual.
      if (extras.toolCalls?.length) assistantMeta.toolCalls = extras.toolCalls
      if (extras.toolInputs && Object.keys(extras.toolInputs).length > 0) assistantMeta.toolInputs = extras.toolInputs
      if (extras.toolOutputs && Object.keys(extras.toolOutputs).length > 0) assistantMeta.toolOutputs = extras.toolOutputs
      await history.saveMessages(destinoId, [
        { role: 'user', content: userMsg, audioUrl: extras.audioUrl, imageUrl: extras.imageUrl, metadata: extras.turnId ? { turnId: extras.turnId, ...vinculoEdicion((extras as { editTurnId?: string }).editTurnId, extras.turnId) } : undefined },
        { role: 'assistant', content: assistantMsg, audioUrl: extras.assistantAudioUrl, metadata: Object.keys(assistantMeta).length > 0 ? assistantMeta : undefined },
      ])
    },
    [history, setActiveSession],
  )

  // Refs y state declarados ANTES del useChat porque el callback onRestoreInput
  // (capturado por el hook) los necesita en scope.
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const composerKey=composerDraftKey(profile?.id??'','chat:'+account,activeSession?.id)
  const composerKeyRef=useRef(composerKey); composerKeyRef.current=composerKey
  const composerDraft=useComposerDraft(composerKey,EMPTY_CHAT_DRAFT)
  const {input,textFiles,imageFiles,imagenesSubidas}=composerDraft.value
  const {input:setInput,textFiles:setTextFiles,imageFiles:setImageFiles,imagenesSubidas:setImagenesSubidas}=composerDraft.setters
  const restoreTextDraft = useCallback((raw: string) => {
    const presented = presentUserText(raw)
    const draft = textAttachmentError(presented.files) ? decodeTextAttachments(raw) : presented
    setInput(draft.text); setTextFiles(draft.files)
  }, [])
  // Corregir un mensaje pasado: su borrador va aparte de la caja, también durable (ver lib/edicion-mensaje).
  const claveEdicion = composerDraftKey(profile?.id ?? '', 'edicion:' + account, activeSession?.id)
  const edicion = useComposerDraft(claveEdicion, SIN_EDICION)
  const [faseEdicion, setFaseEdicion] = useState<FaseEdicion>('quieta')
  const [errorEdicion, setErrorEdicion] = useState<string | null>(null)
  // Botón detener de dos modos: mantener presionado llena un anillo en HOLD_STOP_MS
  // (módulo, coincide con .msg-stop-ring en globals.css) y dispara el rollback
  // total; soltar antes = pausa suave.
  const [holdingStop, setHoldingStop] = useState(false)
  const holdTimerRef = useRef<number | null>(null)
  const holdFiredRef = useRef(false)

  // Crece hasta ocho líneas o el presupuesto de alto de la vista. overflow-y vive en hidden (globals.css) y SOLO se enciende al pegar
  // el cap — un textarea "scrolleable" por 1px de redondeo (zoom, scrollbars
  // clásicas de macOS) pintaba las barras moradas permanentes en desktop.
  const autoResizeTextarea = useCallback(() => {
    const el = textareaRef.current
    if (!el) return
    resizeComposer(el)
  }, [])

  // Soltar el foco de la caja tocando otra cosa (21 dic 2026). En la vista amplia la caja se compacta a un renglón al
  // perder el foco. Si lo hace en el instante del toque, lo tocado se mueve bajo el dedo (35 px medidos con dos
  // renglones a 390 px) y el toque se pierde: «Equilibrio» necesitaba dos toques, con ratón y con dedo. Cuando el foco
  // se va por un gesto, la caja espera a que ese gesto termine (su clic) y se compacta después. Con el teclado, al instante.
  const ultimoGesto = useRef(0)
  useEffect(() => {
    const anotar = () => { ultimoGesto.current = performance.now() }
    const eventos = ['pointerdown', 'touchstart', 'mousedown'] as const
    for (const ev of eventos) document.addEventListener(ev, anotar, { capture: true, passive: true })
    return () => { for (const ev of eventos) document.removeEventListener(ev, anotar, { capture: true }) }
  }, [])
  const alSoltarLaCaja = useCallback(() => {
    if (performance.now() - ultimoGesto.current > 1000) return autoResizeTextarea()
    let hecho = false
    const compactar = () => {
      if (hecho) return
      hecho = true
      document.removeEventListener('click', trasElClic, true)
      window.clearTimeout(plazo)
      requestAnimationFrame(autoResizeTextarea)
    }
    const trasElClic = () => compactar()
    // Sin clic (un arrastre, un toque largo) la caja no se queda esperando.
    const plazo = window.setTimeout(compactar, 450)
    document.addEventListener('click', trasElClic, true)
  }, [autoResizeTextarea])

  // Re-wrap al redimensionar la ventana: con texto largo el cap/overflow deben
  // recalcularse o el contenido quedaría recortado sin scrollbar.
  useEffect(() => {
    const onResize = () => autoResizeTextarea()
    window.addEventListener('resize', onResize);window.visualViewport?.addEventListener('resize',onResize)
    return () => {window.removeEventListener('resize',onResize);window.visualViewport?.removeEventListener('resize',onResize)}
  }, [autoResizeTextarea])

  useLayoutEffect(()=>{autoResizeTextarea()},[input,activeSession?.id,autoResizeTextarea])

  // Deep-link AI-first (?draft=): otras superficies (ej. sala Acciones del
  // Artificial Brain) prellenan el input con un prompt para Levy. Daniel lo
  // revisa/completa y manda — NUNCA se auto-envía.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const draft = params.get('draft')
    if (!draft) return
    restoreTextDraft(draft)
    requestAnimationFrame(() => {
      const el = textareaRef.current
      if (!el) return
      el.focus()
      autoResizeTextarea()
      el.setSelectionRange(el.value.length, el.value.length)
    })
  }, [autoResizeTextarea])

  // Comentarios del Documento en la edición cliente (30 oct 2026): llegan como borrador a la caja; nunca se envían solos.
  useEffect(() => {
    const alBorrador = (e: Event) => {
      const texto = (e as CustomEvent<string>).detail
      if (typeof texto !== 'string' || !texto) return
      restoreTextDraft(texto)
      requestAnimationFrame(() => { const el = textareaRef.current; if (!el) return; el.focus(); autoResizeTextarea(); el.setSelectionRange(el.value.length, el.value.length) })
    }
    window.addEventListener(EVENTO_BORRADOR_CHAT, alBorrador)
    return () => window.removeEventListener(EVENTO_BORRADOR_CHAT, alBorrador)
  }, [restoreTextDraft, autoResizeTextarea])

  // Ancla de turno estilo Claude iOS: al enviar, tu mensaje queda ARRIBA del
  // viewport y un spacer reserva la pantalla para la respuesta. Declarados aquí
  // (antes de onRestoreInputCb y handleSelectSession, que los capturan).
  const turnSpacerRef = useRef<HTMLDivElement>(null)
  const anchorPendingRef = useRef(false)                    // "acabo de enviar → anclar pre-paint"
  const reservaVersionRef = useRef(false)                   // hueco que sostiene la posición al cambiar de versión
  const anchorActiveRef = useRef(false)                     // spacer vivo para el último turno

  // Callback invocado por useChat cuando ESC durante streaming hace rollback del turno.
  // Restaura el texto del user al textarea + focus + cursor al final + auto-resize.
  // Pattern Claude Code CLI: el user ve el texto como si nunca hubiera enviado.
  const onRestoreInputCb = useCallback((text: string) => {
    // ESC rollback / rewind: el turno desaparece — el ancla y su spacer también.
    anchorActiveRef.current = false
    anchorPendingRef.current = false
    restoreTextDraft(text)
    requestAnimationFrame(() => {
      const el = textareaRef.current
      if (!el) return
      el.focus()
      autoResizeTextarea()
      el.setSelectionRange(text.length, text.length)
    })
  }, [autoResizeTextarea])

  // Tour de bienvenida (1 nov 2026): mientras el recorrido está abierto, los pedidos de bienvenida esperan a que termine.
  const [tourEnCurso, setTourEnCurso] = useState(false)
  const { changeEffort, connection, messages, loading, despachando, ocupado, inyectar, enviarAFilaServidor, retirarDeFilaServidor, turnoInyectable, sendMessage, enviarEnSegundoPlano, resumeStream, loadMessages, prependMessages, clearMessages, restoreMessages, appendMessage, stopStreaming, pauseStreaming, detachStream, currentModel, currentEffort, ultracode, fast, suggestions, answerQuestion } = useChat({
    sessionId: activeSession?.id,
    liveWorkspace: liveMode,
    onSave: handleSave,
    onRestoreInput: onRestoreInputCb,
    // Guard del resume: la sesión que se va a reenganchar debe seguir siendo la
    // activa en ESTE momento (no la del render en que arrancó el resume).
    isSessionActive: useCallback((sid: string) => activeSessionRef.current?.id === sid, []),
    // El header del chat lee el modelo del MOTOR de este espacio (Claude o Codex).
    account,
    pendingCreation: activeSession?.pendingCreation ?? false,
    // Stop con mensajes inyectados sin leer: a la fila en pausa (la fila se declara más abajo; el ref la alcanza).
    onInyeccionSinLeer: useCallback((sinLeer: SinLeer) => devolverEnPausaRef.current(sinLeer), []),
  })
  const alCapituloTour = useCallback((m: MensajeTour) => {
    appendMessage({ id: m.id, role: m.role, content: m.content, timestamp: new Date(m.created_at), metadata: m.metadata })
  }, [appendMessage])
  const devolverEnPausaRef = useRef<(sinLeer: SinLeer) => void>(() => {})

  // La lista lateral muestra UN hilo de reportes. Los crons escriben al hilo
  // «Automatizaciones» vigente (favorito); los duplicados viejos de migraciones se
  // ocultan de la lista sin borrarse (siguen en la base y en Buscar).
  const sesionesDeLista = useMemo(() => {
    let visto = false
    return history.sessions.filter(x => { if (x.title !== 'Automatizaciones') return true; if (visto) return false; visto = true; return true })
  }, [history.sessions])

  // ── La fila: lo que escribes mientras Levy trabaja (ver useColaMensajes) ──
  const cola = useColaMensajes(`${account}:${activeSession?.id ?? 'nueva'}`)
  devolverEnPausaRef.current = cola.devolverEnPausa
  // Cuándo sale la fila (ver lib/fila-salida): TÚ detuviste, «Enviar ya» y la salida por nivel. Se crea abajo.
  const salidaRef = useRef<SalidaDeFila | null>(null)
  const soltarFilaRef = useRef<() => void>(() => {})  // handleSend la llama; se define abajo
  // Mensajes con fotos que esperan en el servidor (opción B, 1 nov 2026; ver lib/fila-servidor). Se crea abajo.
  const filaServidorRef = useRef<FilaServidor | null>(null)
  // Un envío con fotos ya salió de la caja pero aún sube: cuenta como «Levy ocupado».
  const enviandoRef = useRef(false)
  // Gracia del botón detener tras enviar (ver GRACIA_DETENER_MS).
  const ultimoEnvioRef = useRef(0)
  const [detenerListo, setDetenerListo] = useState(true)
  const marcarEnvioRef = useRef<() => void>(() => {})

  // ── Botón detener de dos modos ──
  // Mantener presionado ≥ HOLD_STOP_MS = rollback total (paridad ESC, para móvil
  // sin teclado). Soltar antes = pausa suave (congela el parcial, conserva el turno).
  const startHoldStop = useCallback(() => {
    // Recién enviado, el botón detener ocupa el lugar del de enviar: un doble clic no detiene.
    if (!detenerArmado(ultimoEnvioRef.current, Date.now())) { holdFiredRef.current = true; return }
    holdFiredRef.current = false
    setHoldingStop(true)
    holdTimerRef.current = window.setTimeout(() => {
      holdFiredRef.current = true
      setHoldingStop(false)
      holdTimerRef.current = null
      salidaRef.current?.detenidoAMano()
      stopStreaming()
    }, HOLD_STOP_MS)
  }, [stopStreaming])

  const endHoldStop = useCallback(() => {
    setHoldingStop(false)
    if (holdTimerRef.current != null) {
      clearTimeout(holdTimerRef.current)
      holdTimerRef.current = null
      if (!holdFiredRef.current) { salidaRef.current?.detenidoAMano(); pauseStreaming() }
    }
  }, [pauseStreaming])

  // Cancelar edición al cambiar de sesión; limpiar el timer de hold al desmontar.
  const draftScope = useRef({ session: activeSession?.id, account })
  useLayoutEffect(() => {
    if (draftScope.current.session === activeSession?.id && draftScope.current.account === account) return
    draftScope.current = { session: activeSession?.id, account }
  }, [activeSession?.id, account])
  useEffect(() => () => { if (holdTimerRef.current != null) clearTimeout(holdTimerRef.current) }, [])

  // Espejo de `loading` para leerlo sin stale closures dentro de callbacks async
  const chatLoadingRef = useRef(false)
  useLayoutEffect(() => { chatLoadingRef.current = loading }, [loading])

  // Espejos de messages/suggestions para el snapshot de unmount (chat-view-cache)
  // y para guards en callbacks async — sin re-crear closures por cada delta.
  const vistaRef = useRef({ sessionId: activeSession?.id, messages, suggestions })
  useLayoutEffect(() => {
    vistaRef.current = { sessionId: activeSession?.id, messages, suggestions }
  }, [activeSession?.id, messages, suggestions])
  // Caja de siguiente paso (23 nov 2026): la que Levy escribió con `siguiente` en el último turno, si la hay.
  const cajaSiguiente = useMemo(() => cajaSiguienteDe(messages[messages.length - 1]), [messages])

  // (El seed de modelo/esfuerzo vive en useChat, keyed por la sesión abierta:
  // los overrides son POR CONVERSACIÓN — chat_overrides en el daemon.)

  const bottomRef = useRef<HTMLDivElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const docInputRef = useRef<HTMLInputElement>(null)
  const audioInputRef = useRef<HTMLInputElement>(null)
  const messagesContainerRef = useRef<HTMLDivElement>(null)
  const messagesContentRef = useRef<HTMLDivElement>(null)
  const chatAreaRef = useRef<HTMLDivElement>(null)
  // Anchos del chat (globals.css · .chat-area): el ancho útil del hilo, sin la
  // barra de scroll, se publica como --chat-w para que la prosa, el composer y
  // el carril ancho se calculen sobre el espacio real (sidebar abierto o no).
  // Encabezado angosto (11 nov 2026, escala del chat): bajo 640 px (el chat a 520 junto al panel) la píldora de subagentes
  // pasa a su forma compacta (solo el número) para no tapar «Levy». Solo cambia al cruzar el umbral.
  const [encabezadoAngosto, setEncabezadoAngosto] = useState(false)
  useLayoutEffect(() => {
    const hilo = messagesContainerRef.current, area = chatAreaRef.current
    if (!hilo || !area || typeof ResizeObserver === 'undefined') return
    const medir = () => { area.style.setProperty('--chat-w', `${hilo.clientWidth}px`); setEncabezadoAngosto(area.clientWidth < 640) }
    medir()
    // El hilo cambia de alto cuando el composer crece al escribir: si hay una lectura en voz
    // alta, la frase activa se recoloca dentro de la zona que sigue visible.
    let altoPrevio = hilo.clientHeight
    const ro = new ResizeObserver(() => {
      medir()
      if (hilo.clientHeight !== altoPrevio) { altoPrevio = hilo.clientHeight; chatSpeech?.reajustar() }
    })
    ro.observe(hilo)
    // El ancho puede cambiar sin resize de ventana (paneles), igual que el alto de adjuntos.
    let cuadro = 0
    const ajustar = new ResizeObserver(() => {
      cancelAnimationFrame(cuadro)
      cuadro = requestAnimationFrame(autoResizeTextarea)
    })
    ajustar.observe(area)
    if (composerCajaRef.current) ajustar.observe(composerCajaRef.current)
    return () => { ro.disconnect(); ajustar.disconnect(); cancelAnimationFrame(cuadro) }
  }, [])
  const isAtBottomRef = useRef(true)
  const hasAutoLoaded = useRef(false)
  const [showScrollBtn, setShowScrollBtn] = useState(false)
  // Paginación de historial
  const [hasMoreHistory, setHasMoreHistory] = useState(false)
  // ── Versiones: el hilo crudo vive en el hook; aquí solo se elige qué versión de cada mensaje se lee ──
  const [seleccionVersion, setSeleccionVersion] = useState<Record<string, string>>({})
  useEffect(() => { reservaVersionRef.current = false; setSeleccionVersion({}); setFaseEdicion('quieta'); setErrorEdicion(null) }, [activeSession?.id])
  // Primero la versión (lo inyectado a mitad de un turno viaja con él), luego una sola cronología para la lectura. Un
  // INSERT tardío del turno previo no puede quedar por encima de /compact.
  const { visibles: crudosVisibles, versiones, historica, faltantes } = useMemo(() => proyectarVersiones(messages, seleccionVersion, { historialCompleto: !hasMoreHistory }), [messages, seleccionVersion, hasMoreHistory])
  const visibles = useMemo(() => ordenarPorTurno(plegarInyectadas(crudosVisibles)), [crudosVisibles])
  const versionesRef = useRef({ visibles, versiones, historica })
  versionesRef.current = { visibles, versiones, historica }
  const [loadingOlder, setLoadingOlder] = useState(false)
  const hasMoreRef = useRef(false)
  const loadingOlderRef = useRef(false)
  const oldestLoadedRef = useRef<string | null>(null)      // created_at crudo del mensaje más viejo cargado
  const pinToBottomRef = useRef(false)                      // "acabo de cargar sesión → pin al fondo pre-paint"
  const prependAnchorRef = useRef<{ prevHeight: number; prevTop: number } | null>(null)
  const restoreScrollRef = useRef<number | null>(null)      // scrollTop exacto a restaurar (caché en memoria)
  // Id de la sesión restaurada desde el caché en memoria. Marca IDEMPOTENTE, no
  // flag consumible: el double-invoke de StrictMode re-corre los efectos y un
  // one-shot que se limpia en la 1a pasada deja a la 2a forzando el fondo.
  const restoredSessionIdRef = useRef<string | null>(null)
  const lastScrollTopRef = useRef(0)                        // último scrollTop conocido (los DOM refs ya son null en el cleanup de unmount)
  // Deep-link a MENSAJE (&msg= del push de un cron): al cargar la sesión,
  // aterrizar en el INICIO de ese mensaje (no en el fondo) con un highlight
  // breve para que el ojo sepa dónde caer. El ref NO se consume si el mensaje
  // aún no está en la página pintada (cache stale) — la página fresca re-corre
  // el layout effect y ancla entonces.
  const scrollToMsgRef = useRef<string | null>(null)
  // Candado post-anclaje: el ancla se aplica cuando el DOM del mensaje existe
  // pero ANTES de que markdown/gráficas pinten su altura real — el contenido
  // crece después y (a) desplaza el target, (b) el scroll clampeado hacía creer
  // al handler que estabas "al fondo" y el chase-bottom pisaba el ancla.
  // Mientras el candado vive, cada resize del contenido RE-ancla al target y el
  // tracking de atBottom se congela. Se suelta al primer gesto del usuario
  // (wheel/touch) o al expirar.
  const anchorLockRef = useRef<{ id: string; until: number } | null>(null)
  // Al enviar, la respuesta crece bajo el mensaje sin arrastrarlo. Solo ↓ o un
  // gesto hasta el final piden seguimiento. La proximidad solo controla la flecha.
  const pinSettleUntilRef = useRef(0)
  const modoHilo = useRef<'normal' | 'lectura' | 'seguir'>('normal')
  const bajandoHasta = useRef(0)
  const limiteHilo = useRef<number | null>(null)
  const [tramoLeido, setTramoLeido] = useState<{ id: string; desde: number } | null>(null)
  useEffect(() => {
    const conservarSeleccion = () => {
      const seleccion = document.getSelection()
      const bloque = !seleccion?.isCollapsed && seleccion?.anchorNode?.parentElement?.closest<HTMLElement>('[data-lectura-desde]')
      if (!bloque || !messagesContainerRef.current?.contains(bloque)) return setTramoLeido(null)
      const id = bloque.closest<HTMLElement>('[data-msg-streaming]')?.dataset.msgId
      if (id) setTramoLeido(prev => prev?.id === id ? prev : { id, desde: Number(bloque.dataset.lecturaDesde) })
    }
    document.addEventListener('selectionchange', conservarSeleccion)
    return () => document.removeEventListener('selectionchange', conservarSeleccion)
  }, [])
  // La barra nativa cambia scrollTop antes de notificar scroll. Un commit o
  // resize en ese intervalo no debe tapar la subida. Comparar posiciones, no
  // distancias al fondo: el texto que crece también aleja el fondo.
  const cederALaBarra = useCallback(() => {
    modoHilo.current = 'lectura'
    pinToBottomRef.current = false
    pinSettleUntilRef.current = 0
    bajandoHasta.current = 0
    isAtBottomRef.current = false
    setShowScrollBtn(true)
  }, [])
  const avanzarHilo = useCallback((el: HTMLElement, destino = el.scrollHeight) => {
    // Si el máximo bajó y el navegador acotó el scroll, seguimos al final.
    if (el.scrollTop < lastScrollTopRef.current && !alFinalDelHilo(el)) {
      cederALaBarra()
      return false
    }
    fijarScroll(el, destino)
    // Otro gesto puede llegar antes del evento de nuestra propia escritura.
    lastScrollTopRef.current = el.scrollTop
    return true
  }, [cederALaBarra])
  // Al cambiar de ventana, mantener el párrafo que se estaba leyendo. El
  // mismo punto sirve durante el montaje diferido al volver de otra pestaña.
  const lecturaRef = useRef<{ punto: PuntoLectura; hasta: number } | null>(null)
  const soltarLectura = useCallback(() => { lecturaRef.current = null }, [])
  const afirmarLectura = useCallback((el: HTMLElement, restaurando = false) => {
    const guardado = lecturaRef.current
    if (!guardado) return false
    const voz = chatSpeech?.getState()
    if (guardado.hasta < Date.now() || guardado.punto.sesion !== activeSessionRef.current?.id ||
        (voz?.active && !voz.paused && voz.siguiendo)) {
      soltarLectura()
      return false
    }
    // Puede haber llegado otro cuadro de inercia antes de su evento scroll.
    if (modoHilo.current === 'lectura' && el.scrollTop !== lastScrollTopRef.current) return false
    if (!volverAlPunto(el, guardado.punto, restaurando)) return false
    lastScrollTopRef.current = el.scrollTop
    isAtBottomRef.current = false
    setShowScrollBtn(mostrarFlecha(el))
    return true
  }, [soltarLectura])

  useEffect(() => {
    const el = messagesContainerRef.current
    if (!el) return
    const quitar = observarDireccion(el, (abajo, hastaElFinal) => {
      pinSettleUntilRef.current = 0
      anchorLockRef.current = null
      pinToBottomRef.current = false
      bajandoHasta.current = abajo ? Date.now() + 1500 : 0
      // Fin es una orden explícita, incluso cuando el motor agrupa los
      // últimos eventos de scroll con un cambio de altura.
      if (hastaElFinal || (abajo && alFinalDelHilo(el))) {
        modoHilo.current = 'seguir'
        setTramoLeido(null)
        lecturaRef.current = null
        isAtBottomRef.current = true
      } else {
        // Antes del primer scroll ya pueden entrar un delta, un resize o el
        // último rAF de la sesión. Ninguno debe volver a pegar el hilo abajo.
        modoHilo.current = 'lectura'
        isAtBottomRef.current = false
      }
    })
    return () => { quitar(); cancelarDeslizamiento(el) }
  }, [activeSession?.id])

  // Cambiar de versión no mueve el mensaje bajo el dedo: se guarda su altura y el mismo punto de lectura la conserva.
  const irAVersion = useCallback((raiz: string, indice: number) => {
    const { versiones, visibles } = versionesRef.current
    const actual = visibles.find(m => m.role === 'user' && versiones.get(m.metadata?.turnId ?? '')?.raiz === raiz)
    const ids = versiones.get(actual?.metadata?.turnId ?? '')?.ids
    const destino = ids?.[indice]
    const el = messagesContainerRef.current
    if (!actual || !ids || !destino) return
    const fila = el?.querySelector<HTMLElement>(`[data-msg-id="${CSS.escape(actual.id)}"]`)
    const mensaje = vistaRef.current.messages.find(m => m.role === 'user' && m.metadata?.turnId === destino)?.id
    const sesion = activeSessionRef.current?.id
    if (el && fila && mensaje && sesion) {
      cancelarDeslizamiento(el)
      const y = (fila.getBoundingClientRect().top - el.getBoundingClientRect().top) / escalaRect(el)
      lecturaRef.current = { punto: { sesion, mensaje, y }, hasta: Date.now() + 1500 }
      modoHilo.current = 'normal'; isAtBottomRef.current = false; anchorActiveRef.current = false; pinSettleUntilRef.current = 0
      reservaVersionRef.current = true
    }
    setSeleccionVersion(prev => {
      const { [raiz]: _, ...resto } = prev
      return indice === ids.length - 1 ? resto : { ...resto, [raiz]: destino }
    })
  }, [])

  const cuidarLectura = useCallback((saliendo: boolean) => {
    const el = messagesContainerRef.current
    if (!el || !el.clientHeight || anchorPendingRef.current || scrollToMsgRef.current ||
        (anchorLockRef.current && Date.now() < anchorLockRef.current.until)) return
    const voz = chatSpeech?.getState()
    if (voz?.active && !voz.paused && voz.siguiendo) return
    const punto = puntoDeLectura(el)
    if (!punto) lecturaRef.current = null
    else {
      lecturaRef.current = { punto, hasta: saliendo ? Infinity : Date.now() + 4000 }
      isAtBottomRef.current = false
      pinToBottomRef.current = false
    }
  }, [])
  const [highlightMsgId, setHighlightMsgId] = useState<string | null>(null)

  const setHasMore = useCallback((v: boolean) => {
    hasMoreRef.current = v
    setHasMoreHistory(v)
  }, [])
  const pendingImages=useMemo(()=>imageFiles.map(file=>({file,previewUrl:URL.createObjectURL(file)})),[imageFiles])
  useEffect(()=>()=>{pendingImages.forEach(image=>URL.revokeObjectURL(image.previewUrl))},[pendingImages])
  const [uploadingImage, setUploadingImage] = useState(false)
  // Imágenes que se están leyendo/reduciendo en el navegador antes de entrar al borrador. El envío espera a que terminen.
  const [preparingImages, setPreparingImages] = useState(0)
  // Notas de voz subiéndose o transcribiéndose (11 dic 2026). `clave`: el borrador donde caerá su texto.
  const [audiosEnCurso, setAudiosEnCurso] = useState<{ id: number; clave: string; nombre: string; fase: FaseAudio }[]>([])
  const audiosPendientesRef = useRef(new Set<Promise<void>>())
  const preparacionRef = useRef<Promise<void>>(Promise.resolve())
  const preparandoRef = useRef(0)
  const [chatError, setChatError] = useState<string | null>(null)
  const MAX_IMAGES = 10

  // Ghost overlay activates only when the user typed a magic word (ultrathink /
  // think harder / think hard). Outside that case the textarea renders normally
  // — caret + glyphs share the same scroll position, no desync possible.
  const showOverlay = !!input && hasAnyMagicWord(input)

  // When the overlay IS active and content overflows max-h, the browser auto-
  // scrolls the textarea to keep the caret visible. The native `scroll` event
  // catches most of that via onScroll, but on iOS Safari the event sometimes
  // doesn't fire for keyboard-driven scroll. This belt-and-suspenders sync runs
  // after every input change in the same paint frame as the layout, then once
  // more on the next animation frame (after the browser settled the caret).
  useLayoutEffect(() => {
    if (!showOverlay) return
    const ta = textareaRef.current
    const ov = overlayRef.current
    if (!ta || !ov) return
    ov.scrollTop = ta.scrollTop
    const raf = requestAnimationFrame(() => { ov.scrollTop = ta.scrollTop })
    return () => cancelAnimationFrame(raf)
  }, [input, showOverlay])

  // Los avisos largos (causa + qué hacer) necesitan más de 5 s para leerse.
  const showChatError = useCallback((msg: string, ms = 5000) => {
    setChatError(msg)
    setTimeout(() => setChatError((curr) => (curr === msg ? null : curr)), ms)
  }, [])

  // Spacer dinámico estilo Claude iOS: al enviar, el último turno (tu mensaje +
  // la respuesta creciendo) tiene reservada una pantalla completa. El spacer
  // decrece 1:1 conforme la respuesta crece → scrollHeight constante → cero
  // saltos. Si la respuesta rebasa el viewport, sigue debajo del fold SIN
  // arrastrarte (lectura anclada en tu mensaje) y aparece el botón ↓.
  const updateTurnSpacer = useCallback(() => {
    const container = messagesContainerRef.current
    const spacer = turnSpacerRef.current
    if (!container || !spacer) return
    if (!anchorActiveRef.current) {
      // Otra versión más corta: se conserva solo el hueco que sostiene tu posición, y nunca crece.
      const alto = spacer.offsetHeight
      const falta = reservaVersionRef.current ? Math.max(0, container.scrollTop + container.clientHeight - (container.scrollHeight - alto)) : 0
      if (!falta) reservaVersionRef.current = false
      if (alto > falta) spacer.style.height = `${falta}px`
      return
    }
    reservaVersionRef.current = false
    const content = messagesContentRef.current
    const userNodes = content?.querySelectorAll<HTMLElement>('[data-msg-role="user"]')
    const lastUser = userNodes?.length ? userNodes[userNodes.length - 1] : null
    if (!lastUser) {
      spacer.style.height = '0px'
      return
    }
    // Altura del turno = del top del último mensaje del user al inicio del spacer.
    // offsetTop de ambos es relativo al contenedor scrolleable (offsetParent
    // posicionado), y el offsetTop del spacer no depende de su propia altura.
    const turnHeight = spacer.offsetTop - lastUser.offsetTop
    const target = Math.max(0, container.clientHeight - turnHeight - 24)
    spacer.style.height = `${target}px`
    // La respuesta LLENÓ la pantalla del turno → el spacer ya no hace falta. Desde
    // el 1 oct 2026 NO se pasa a modo seguimiento: la respuesta sigue creciendo
    // debajo del fold sin mover lo que lees (ver pinSettleUntilRef).
    if (target === 0 && anchorActiveRef.current) {
      anchorActiveRef.current = false
    }
    // El crecimiento del contenido NO dispara eventos de scroll: recalcular aquí
    // "sigo al fondo?" para que el botón ↓ aparezca cuando la respuesta rebasa
    // el viewport (misma fórmula que handleMessagesScroll).
    isAtBottomRef.current = modoHilo.current !== 'lectura' && alFinalDelHilo(container)
    setShowScrollBtn(mostrarFlecha(container))
  }, [])

  // Al cambiar de versión, pre-paint: con aire de sobra debajo el mensaje vuelve exacto a su altura (en un hilo corto el
  // navegador acotaba el scroll y saltaba); luego se recorta el aire a lo justo.
  useLayoutEffect(() => {
    const el = messagesContainerRef.current, spacer = turnSpacerRef.current
    if (!el || !spacer || !reservaVersionRef.current) return
    spacer.style.height = `${el.clientHeight}px`
    afirmarLectura(el)
    updateTurnSpacer()
  }, [seleccionVersion, afirmarLectura, updateTurnSpacer])

  // Auto-scroll only when user is at the bottom (smart scroll).
  // Instantáneo, NO smooth: los scrolls smooth se interrumpen en iOS cuando el
  // contenido crece a mitad de animación y dejaban isAtBottomRef en false a
  // medio camino (el scroll handler corre también en scrolls programáticos) —
  // esa race apagaba el auto-scroll para todo el resto del turno.
  useEffect(() => {
    // Streaming: la lectura se queda donde está (1 oct 2026) — no perseguimos el
    // fondo mientras la respuesta crece, estés o no hasta abajo.
    if (loading && Date.now() >= pinSettleUntilRef.current) return
    if (isAtBottomRef.current) {
      const el = messagesContainerRef.current
      if (el) {
        requestAnimationFrame(() => {
          // Re-verificar al EJECUTAR, no solo al agendar: el rAF del mount
          // (atBottom=true default) aterriza DESPUÉS del restore del caché y
          // pineaba el fondo pisando la posición restaurada.
          if (modoHilo.current === 'lectura' || !isAtBottomRef.current || restoreScrollRef.current != null || deslizando(el)) return
          avanzarHilo(el)
        })
      } else {
        bottomRef.current?.scrollIntoView()
      }
    }
  }, [messages, loading, avanzarHilo])

  // Al abrir/cambiar de conversación, aparecer HASTA ABAJO (lo más reciente).
  // El pin real ocurre pre-paint en el useLayoutEffect de abajo, cuando los
  // mensajes YA están en el DOM (el rAF post-paint de antes corría ANTES de que
  // el fetch async terminara de renderizar → a veces no aterrizaba abajo).
  // EXCEPCIÓN: view restaurado del caché en memoria con scroll propio — ese
  // cambio de sesión NO debe forzar el fondo (pisaría la posición restaurada).
  useEffect(() => {
    // Restore de scroll PENDIENTE (aún no consumido por el layout effect): no
    // forzar fondo. Cubre el 2º pase de StrictMode, que corre con activeSession
    // todavía null (closure del mount) y se saltaba el guard por id.
    if (restoreScrollRef.current != null) return
    // Restore YA aplicado a esta sesión: tampoco forzar fondo.
    if (activeSession?.id && activeSession.id === restoredSessionIdRef.current) return
    // Ancla a mensaje (&msg=) pendiente o recién aplicada: este efecto es
    // PASIVO y corre DESPUÉS del layout effect que ancló — marcar atBottom aquí
    // pisaba el ancla (el siguiente ResizeObserver clavaba el fondo).
    if (scrollToMsgRef.current || anchorLockRef.current) return
    isAtBottomRef.current = true
    setShowScrollBtn(false)
  }, [activeSession?.id])

  // Pin/anclaje síncrono ANTES del paint del render que trae mensajes nuevos:
  //  - restoreScrollRef: view restaurado desde el caché en memoria → volver a
  //    la posición EXACTA donde estabas al salir de la pestaña.
  //  - pinToBottomRef: sesión recién cargada → aterrizar en el último mensaje
  //    sin flash del top (useLayoutEffect corre antes de que el browser pinte).
  //  - prependAnchorRef: historial viejo prepended → conservar la posición
  //    visual exacta (scrollTop compensado por el alto agregado arriba).
  useLayoutEffect(() => {
    const el = messagesContainerRef.current
    if (!el) return
    // Sin mensajes renderizados no hay nada que anclar — y CONSUMIR los refs
    // aquí sería fatal: el doble-invoke de StrictMode (dev) re-corre este efecto
    // con el closure viejo (lista vacía) y se comía restoreScrollRef contra el
    // contenedor vacío (scrollTop clampeado a ~0) antes del commit real.
    if (messages.length === 0) return
    if (restoreScrollRef.current != null) {
      if (!afirmarLectura(el, true)) fijarScroll(el, restoreScrollRef.current)
      restoreScrollRef.current = null
      return
    }
    // Deep-link a mensaje (&msg=): anclar al INICIO de ese mensaje. Si aún no
    // está en el DOM (snapshot stale sin el mensaje nuevo), NO consumir el ref
    // — cae al pin normal y la página fresca re-intenta el anclaje.
    if (scrollToMsgRef.current) {
      const target = el.querySelector<HTMLElement>(`[data-msg-id="${scrollToMsgRef.current}"]`)
      if (target) {
        const msgId = scrollToMsgRef.current
        scrollToMsgRef.current = null
        pinToBottomRef.current = false
        fijarScroll(el, Math.max(0, target.offsetTop - 12))
        isAtBottomRef.current = false
        setShowScrollBtn(true)
        // Candado: mantener el ancla mientras el contenido async (markdown,
        // gráficas) empuja el layout. Un gesto real del usuario lo suelta.
        anchorLockRef.current = { id: msgId, until: Date.now() + 4000 }
        setHighlightMsgId(msgId)
        setTimeout(() => setHighlightMsgId((curr) => (curr === msgId ? null : curr)), 1800)
        return
      }
    }
    if (prependAnchorRef.current) {
      const { prevHeight, prevTop } = prependAnchorRef.current
      prependAnchorRef.current = null
      if (!afirmarLectura(el)) fijarScroll(el, prevTop + (el.scrollHeight - prevHeight))
      return
    }
    // La barra puede llegar al límite anterior antes de que se entregue scroll.
    // Si coincide con un paso o un delta, el fondo nuevo ya está más abajo.
    // Exigir avance real evita confundir el cierre de un registro con un gesto.
    if (modoHilo.current === 'lectura' && limiteHilo.current != null &&
        el.scrollTop > lastScrollTopRef.current && Math.abs(el.scrollTop - limiteHilo.current) <= 2 &&
        !deslizando(el) && !anchorLockRef.current && !anchorPendingRef.current) {
      modoHilo.current = 'seguir'
      lecturaRef.current = null
      setTramoLeido(null)
    }
    if (afirmarLectura(el)) return
    // Al seguir explícitamente, el nuevo texto ya se puede medir en el commit.
    // No esperar al ResizeObserver ni interrumpir la animación de la flecha.
    if (modoHilo.current === 'seguir' && !anchorPendingRef.current && !anchorLockRef.current && !deslizando(el)) {
      const voz = chatSpeech?.getState()
      if (!voz?.active || voz.paused || !voz.siguiendo) avanzarHilo(el)
    }
    if (pinToBottomRef.current) {
      pinToBottomRef.current = false
      fijarScroll(el, el.scrollHeight)
      lastScrollTopRef.current = el.scrollTop
      isAtBottomRef.current = true
      // Conversación recién abierta: si trae un turno vivo, dejar que el fondo se
      // asiente mientras el markdown monta; tu primer gesto suelta la ventana.
      pinSettleUntilRef.current = Date.now() + 1500
    }
  }, [messages, afirmarLectura, avanzarHilo])

  // Ancla del turno recién enviado (pre-paint): tu mensaje aterriza ARRIBA del
  // viewport con el spacer reservando la pantalla para la respuesta — el
  // comportamiento de Claude iOS/ChatGPT al enviar. El user bubble se renderiza
  // síncrono (texto plano, sin dynamic import), así que ya está en el DOM aquí.
  useLayoutEffect(() => {
    if (!anchorPendingRef.current) return
    const container = messagesContainerRef.current
    const content = messagesContentRef.current
    if (!container || !content) return
    const userNodes = content.querySelectorAll<HTMLElement>('[data-msg-role="user"]')
    const lastUser = userNodes.length ? userNodes[userNodes.length - 1] : null
    if (!lastUser) return
    lecturaRef.current = null
    modoHilo.current = 'normal'
    setTramoLeido(null)
    bajandoHasta.current = 0
    cancelarDeslizamiento(container)
    anchorPendingRef.current = false
    anchorActiveRef.current = true
    pinSettleUntilRef.current = 0 // enviaste: tu mensaje manda, nada de asentar el fondo
    updateTurnSpacer()
    fijarScroll(container, Math.max(0, lastUser.offsetTop - 12))
    isAtBottomRef.current = true
    setShowScrollBtn(false)
  }, [messages, updateTurnSpacer])

  // Mantener el fondo pegado mientras el contenido CRECE después del primer
  // paint (MarkdownMessage monta async por dynamic import, imágenes cargan,
  // etc.) — solo cuando el user ya está abajo. Sin esto, el "último mensaje"
  // queda a media pantalla cuando el markdown termina de montar.
  useEffect(() => {
    const content = messagesContentRef.current
    const el = messagesContainerRef.current
    if (!content || !el) return
    const observer = new ResizeObserver(() => {
      // El spacer se recalcula en cada cambio de tamaño del contenido (la
      // respuesta creciendo lo consume 1:1 → scrollHeight estable).
      updateTurnSpacer()
      limiteHilo.current = el.scrollHeight - el.clientHeight
      // Candado de ancla a mensaje (&msg= de un push): mientras el contenido
      // async crece, RE-anclar al inicio del target en vez de perseguir el fondo.
      if (anchorLockRef.current) {
        if (Date.now() < anchorLockRef.current.until) {
          const target = el.querySelector<HTMLElement>(`[data-msg-id="${anchorLockRef.current.id}"]`)
          if (target) {
            fijarScroll(el, Math.max(0, target.offsetTop - 12))
            isAtBottomRef.current = false
            return
          }
        }
        anchorLockRef.current = null
      }
      if (afirmarLectura(el)) return
      if (deslizando(el)) return
      if (modoHilo.current === 'seguir') {
        avanzarHilo(el)
        return
      }
      if (modoHilo.current === 'lectura' || (chatLoadingRef.current && Date.now() >= pinSettleUntilRef.current)) {
        isAtBottomRef.current = modoHilo.current === 'normal' && alFinalDelHilo(el)
        setShowScrollBtn(mostrarFlecha(el))
        return
      }
      if (isAtBottomRef.current) avanzarHilo(el)
    })
    observer.observe(content)
    return () => observer.disconnect()
  }, [activeSession?.id, loadingSession, messages.length > 0, updateTurnSpacer, afirmarLectura, avanzarHilo])

  // Track whether user is near the bottom — show/hide scroll button.
  // Cerca del top + hay historial → auto-cargar la página anterior.
  const handleMessagesScroll = useCallback(() => {
    const el = messagesContainerRef.current
    if (!el) return
    // Candado de ancla activo: los scrolls de este handler son programáticos
    // (re-anclajes) — congelar el tracking de atBottom para que el contenido
    // corto/creciente no lo marque "al fondo" y dispare el chase-bottom.
    if (anchorLockRef.current && Date.now() < anchorLockRef.current.until) {
      lastScrollTopRef.current = el.scrollTop
      return
    }
    const fondo = alFinalDelHilo(el)
    const cambio = el.scrollTop - lastScrollTopRef.current
    const voz = chatSpeech?.getState()
    const limite = el.scrollHeight - el.clientHeight
    // El arrastre nativo no entrega wheel ni touchmove. Aceptar su avance
    // solo si cambió la posición, no si se acercó el fondo al cambiar de alto.
    const enBarra = limite === limiteHilo.current && !deslizando(el)
    limiteHilo.current = limite
    if (voz?.active && voz.siguiendo && !voz.paused) {
      modoHilo.current = 'normal'
      bajandoHasta.current = 0
      lecturaRef.current = null
    } else if (cambio < 0 && !fondo && modoHilo.current !== 'lectura' &&
        (enBarra || modoHilo.current === 'seguir' || isAtBottomRef.current)) {
      cancelarDeslizamiento(el)
      cederALaBarra()
    }
    if (fondo && cambio > 0 && (Date.now() < bajandoHasta.current || (enBarra && modoHilo.current === 'lectura'))) {
      modoHilo.current = 'seguir'
      setTramoLeido(null)
      bajandoHasta.current = 0
      lecturaRef.current = null
    } else if (cambio && modoHilo.current === 'lectura') {
      // Cada cuadro del gesto (incluida la inercia) reemplaza el punto anterior.
      // Un ajuste de volverAlPunto ya actualizó lastScrollTopRef.
      const punto = puntoDeLectura(el)
      lecturaRef.current = punto ? { punto, hasta: Infinity } : null
    }
    // El evento del propio anclaje al final puede llegar con el contenido ya crecido: ver `sigueAlFinal`. Solo en
    // reposo: con una respuesta en curso el hilo no persigue el final (la lectura se queda donde está) y ahí esta
    // excepción rompía la cesión a la barra nativa (test-streaming-estable: 4 px de deriva y seguimiento perdido).
    isAtBottomRef.current = sigueAlFinal(fondo, cambio, isAtBottomRef.current && !chatLoadingRef.current) && modoHilo.current !== 'lectura'
    if (isAtBottomRef.current && !document.hidden && lecturaRef.current?.hasta !== Infinity) lecturaRef.current = null
    // Copia viva para el snapshot de unmount (chat-view-cache): en el cleanup
    // de unmount React ya soltó los DOM refs — el contenedor es null ahí.
    lastScrollTopRef.current = el.scrollTop
    setShowScrollBtn(mostrarFlecha(el))
    if (el.scrollTop < 300 && hasMoreRef.current && !loadingOlderRef.current) {
      loadOlderRef.current?.()
    }
  }, [cederALaBarra])

  // Jump to bottom (used by button + after sending a message)
  const scrollToBottom = useCallback(() => {
    lecturaRef.current = null
    const el = messagesContainerRef.current
    if (el) {
      modoHilo.current = 'seguir'
      setTramoLeido(null)
      anchorLockRef.current = null
      lastScrollTopRef.current = el.scrollTop
      deslizarScroll(el, el.scrollHeight, undefined, () => {
        if (modoHilo.current === 'seguir') avanzarHilo(el)
      }, avanzarHilo)
    } else {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
    }
    isAtBottomRef.current = true
    setShowScrollBtn(false)
  }, [avanzarHilo])

  // When the container resizes (keyboard open/close), scroll to bottom if we were there.
  // This fixes the scroll-position drift that leaves messages cut off after keyboard dismiss.
  useEffect(() => {
    const el = messagesContainerRef.current
    if (!el) return
    // Teclado del iPhone (19 oct 2026, Daniel: el hilo quedó en blanco al escribir): tras un cambio grande de alto
    // (abrir/cerrar teclado) se revisa que algún mensaje se vea; si no, la misma cura del vigía del hilo, con reporte.
    let altoPrevio = el.clientHeight
    let revision: number | undefined
    const revisarTrasCambioDeAlto = () => {
      const contenido = messagesContentRef.current
      if (!contenido || el.clientHeight < 40) return
      const antes = medirHilo(el, contenido)
      if (!antes.vacio) return
      curarHilo(el, contenido)
      isAtBottomRef.current = true
      setShowScrollBtn(false)
      reportarHilo({ tipo: 'vacio', mensaje: 'hilo vacío a la vista tras cambiar de alto (teclado)', sesion: activeSessionRef.current?.id ?? null, detalle: antes.detalle })
    }
    const observer = new ResizeObserver(() => {
      // El viewport cambió (teclado abre/cierra): el spacer se redimensiona a la
      // nueva pantalla disponible antes de decidir el pin.
      updateTurnSpacer()
      limiteHilo.current = el.scrollHeight - el.clientHeight
      const alto = el.clientHeight
      if (Math.abs(alto - altoPrevio) > 80) { window.clearTimeout(revision); revision = window.setTimeout(revisarTrasCambioDeAlto, 500) }
      altoPrevio = alto
      if (anchorLockRef.current && Date.now() < anchorLockRef.current.until) return
      if (afirmarLectura(el) || deslizando(el)) return
      if (isAtBottomRef.current || modoHilo.current === 'seguir') avanzarHilo(el)
    })
    observer.observe(el)
    return () => { observer.disconnect(); window.clearTimeout(revision) }
  }, [updateTurnSpacer, afirmarLectura, avanzarHilo])

  // Auto-resize textarea — done inline in handleInputChange (no useEffect needed)

  // ── Memoria de las conversaciones abiertas en esta instancia ────────────────
  //
  // Trabajar en paralelo (mandar en A, saltar a B mientras A responde, volver a A)
  // pagaba red en CADA salto: el caché en memoria guardaba una sola conversación y
  // solo se aplicaba al montar la página. Ahora se guarda el view al SALIR y se
  // restaura al ENTRAR, síncrono, sin red ni IndexedDB — la revalidación contra el
  // server sigue corriendo detrás, así que la verdad no se sacrifica, solo la espera.

  /** Congela el view de la conversación abierta para poder volver a ella gratis. */
  const snapshotView = useCallback(() => {
    const session = activeSessionRef.current
    const { sessionId, messages: msgs, suggestions } = vistaRef.current
    if (!session || session.id !== sessionId) return
    if (msgs.length === 0) return
    const el = messagesContainerRef.current
    saveChatView({
      session,
      // Sanitizar streams en vuelo: el detach marca streaming=false async y puede
      // correr DESPUÉS de esto — sin esto, el view restaurado mostraría un cursor ▍
      // fantasma pegado para siempre.
      messages: msgs.map((m) => (m.streaming ? { ...m, streaming: false, status: null } : m)),
      hasMore: hasMoreRef.current,
      oldestLoaded: oldestLoadedRef.current,
      scrollTop: !isAtBottomRef.current ? lastScrollTopRef.current : null,
      punto: el && !isAtBottomRef.current ? puntoDeLectura(el) : undefined,
      suggestions,
    })
  }, [])

  // Cambiar selección e historial juntos antes de esperar IndexedDB. Así
  // una B sin caché no hereda el parcial de A. La secuencia distingue incluso
  // dos visitas a la misma A.
  const cambiarVista = useCallback((session: ChatSession | null, guardar = true) => {
    if (guardar) snapshotView()
    const seq = ++selectSeqRef.current
    detachStream()
    chatLoadingRef.current = false
    setActiveSession(session)
    anchorLockRef.current = null
    anchorActiveRef.current = false
    anchorPendingRef.current = false
    restoreScrollRef.current = null
    prependAnchorRef.current = null
    const memo = session && getChatView(session.id)
    pinToBottomRef.current = false
    modoHilo.current = 'normal'
    setTramoLeido(null)
    bajandoHasta.current = 0
    limiteHilo.current = null
    lastScrollTopRef.current = 0
    pinSettleUntilRef.current = 0
    lecturaRef.current = memo?.punto ? { punto: memo.punto, hasta: Date.now() + 4000 } : null
    setHasMore(memo?.hasMore ?? false)
    oldestLoadedRef.current = memo?.oldestLoaded ?? null
    restoredSessionIdRef.current = memo?.scrollTop != null ? memo.session.id : null
    vistaRef.current = { sessionId: session?.id, messages: memo?.messages ?? [], suggestions: memo?.suggestions ?? [] }
    setLoadingSession(!!session && !memo)
    if (!memo) {
      clearMessages()
      return { seq, painted: false }
    }
    restoreMessages(memo.messages, memo.suggestions)
    if (memo.scrollTop != null) {
      restoreScrollRef.current = memo.scrollTop
      isAtBottomRef.current = false
      setShowScrollBtn(true)
    } else {
      pinToBottomRef.current = true
      isAtBottomRef.current = true
    }
    return { seq, painted: true }
  }, [snapshotView, detachStream, setActiveSession, setHasMore, clearMessages, restoreMessages])

  const pintarDesdeDisco = useCallback(async (id: string, seq: number) => {
    try {
      const cached = await getCachedSnapshot<{ messages: PersistedMessage[]; hasMore: boolean }>(`chat:messages:${id}`)
      if (seq !== selectSeqRef.current || ocupado() || !cached?.messages?.length) return false
      if (cached.messages.some(m => m.session_id !== id)) return false
      loadMessages(cached.messages)
      setHasMore(cached.hasMore)
      oldestLoadedRef.current = cached.messages[0]?.created_at ?? null
      pinToBottomRef.current = true
      setLoadingSession(false)
      return true
    } catch { return false }
  }, [loadMessages, ocupado, setHasMore])

  /**
   * Cierra el lazo al volver a una conversación que estaba respondiendo.
   *
   * Al salir, el parcial se congela en memoria y el turno sigue vivo en el daemon.
   * Al volver hay dos finales posibles: el turno SIGUE vivo (el resume se
   * reengancha y no hay nada que hacer aquí), o TERMINÓ mientras estaba en otra
   * conversación. En ese segundo caso, la pantalla se quedaba con la respuesta a
   * medias para siempre —eso es lo que se siente como "se colgó la llamada"—
   * porque el parcial local es más nuevo que nada y nadie iba a reemplazarlo. La
   * respuesta completa sí existe: el server la persistió. Se va por ella.
   */
  const reconciliarParcial = useCallback(
    async (sessionId: string, seq: number) => {
      if (seq !== selectSeqRef.current) return
      const parcial = parcialLocal(vistaRef.current.messages)
      if (!parcial || ocupado()) return
      try {
        const { messages: fresh, hasMore, error } = await history.loadMessages(sessionId, {
          limit: MESSAGES_PAGE_SIZE,
        })
        if (error || seq !== selectSeqRef.current || ocupado() || !fresh.length) return
        const turno = parcial.metadata?.turnId
        if (turno && !sessionId.startsWith('sdk:') && !fresh.some(m => m.role === 'assistant' && m.metadata?.turnId === turno)) return
        loadMessages(fresh)
        setHasMore(hasMore)
        oldestLoadedRef.current = fresh[0]?.created_at ?? null
        cacheSnapshot('chat', `chat:messages:${sessionId}`, { messages: fresh, hasMore }).catch(() => {})
      } catch { /* sin red: el regreso al foreground reintenta */ }
    },
    [history, loadMessages, setHasMore, ocupado],
  )

  const handleSelectSession = useCallback(
    async (session: ChatSession) => {
      const { seq, painted: enMemoria } = cambiarVista(session)
      // Semáforo del sidebar: abrirla la marca como vista (→ gris). Fire and
      // forget — no bloquea la carga de mensajes. Abrirla de nuevo desde la lista anula un «Marcar como
      // no leído» hecho a mano sobre ella (menú «⋯», 1 oct).
      olvidarAMano(session.id)
      void history.markRead(session.id)
      // TEMPORAL: mantener el espacio de cuenta sincronizado con la conversación
      // abierta (robustez ante deep-link ?session= a un espacio distinto). Así el
      // store leído por useChat.sendMessage siempre == cuenta de esta conversación.
      if (!session.isSDKOnly || session.conTurnosArbrain) {
        useAccountStore.getState().setAccount(toChatAccount(session.account))
      }
      localStorage.setItem('mc_lastChatSessionId', session.id)
      // sessionStorage = memoria de NAVEGACIÓN (sobrevive cambios de tab dentro
      // de la app, muere al cerrarla); localStorage es la que trae de vuelta al
      // reabrir en frío.
      try { sessionStorage.setItem('mc_activeChatSessionId', session.id) } catch { /* storage lleno/privado */ }
      const painted = enMemoria || await pintarDesdeDisco(session.id, seq)
      if (seq !== selectSeqRef.current) return

      // 2) Revalidar contra el server: solo la ÚLTIMA página (no todo el historial)
      try {
        const { messages: fresh, hasMore, error: errorCarga } = await history.loadMessages(session.id, {
          limit: MESSAGES_PAGE_SIZE,
        })
        if (seq !== selectSeqRef.current) return
        // No se pudo leer (base, daemon o red caídos): lo pintado se queda, la caché no se pisa y se dice la causa.
        // 12 oct 2026: con PostgREST muerto, las conversaciones se veían vacías y se invitaba a borrarlas.
        if (errorCarga) {
          showChatError(painted
            ? tr('No pude cargar esta conversación ahora: {error}. Lo que ves es lo último guardado en este dispositivo; vuelve a abrirla en un momento.', { error: tr(errorCarga) })
            : tr('No pude cargar esta conversación ahora: {error}. vuelve a abrirla en un momento.', { error: tr(errorCarga) }))
          return
        }
        // Turno a medio responder que restauré desde memoria (volví a una
        // conversación que sigue trabajando): su parcial NO existe todavía en el
        // server, así que pisar con la página de BD lo borraría de pantalla y
        // parecería que la respuesta se perdió. El resume de abajo lo reconstruye
        // completo; hasta entonces, se respeta lo que ya está en pantalla.
        // Si el user ya está enviando un mensaje en esta sesión, no pisar el
        // estado en vuelo con la página del server (llega por realtime igual).
        if (!ocupado() && !parcialLocal(vistaRef.current.messages)) {
          loadMessages(fresh)
          setHasMore(hasMore)
          oldestLoadedRef.current = fresh[0]?.created_at ?? null
          // Solo re-pinear si el user sigue abajo — si ya scrolleó hacia arriba
          // mientras revalidábamos, no lo arrancamos de donde está leyendo.
          pinToBottomRef.current = isAtBottomRef.current
        }
        // Sesión SDK que llegó VACÍA = casi seguro el daemon no respondió (el
        // proxy devuelve [] en el catch). Antes moría en silencio y el chat se
        // quedaba en el estado vacío sin explicación — avisar al user.
        if (session.isSDKOnly && fresh.length === 0 && !painted) {
          showChatError(tr('No pude cargar esta conversación — el daemon no respondió. Reintenta en un momento.'))
        }
        // Sesión MC VACÍA (0 filas y sin más páginas) = sesión fantasma: el turno
        // que la creó nunca se completó (incidente 17-18 jul: daemon caído 38h).
        // Antes abría en silencio el estado "Hola Daniel" y parecía que la
        // conversación "no cargaba". Gate de 15 min: una sesión recién creada con
        // su primer turno EN VUELO también tiene 0 filas y no es fantasma.
        if (!session.isSDKOnly && fresh.length === 0 && !hasMore && !painted
          && Date.now() - new Date(session.created_at).getTime() > 15 * 60_000) {
          showChatError(tr('El primer mensaje quedó sin respuesta. Puedes volver a escribir aquí.'))
        }
        cacheSnapshot('chat', `chat:messages:${session.id}`, { messages: fresh, hasMore }).catch(() => {})
      } finally {
        if (seq === selectSeqRef.current) setLoadingSession(false)
      }

      // Resume: si esta sesión tiene un turno EN VUELO en el daemon (la elegiste
      // mientras Levy respondía), reengánchate al vivo. Si NO hay turno vivo pero
      // quedó un parcial en pantalla, es que terminó sin mí: ir por la versión
      // completa en vez de dejar la respuesta a medias.
      if (seq === selectSeqRef.current) {
        void resumeStream(session.id, session.account ?? 'default').then((enganchado) => {
          if (!enganchado) void reconciliarParcial(session.id, seq)
        })
      }
    },
    [history, loadMessages, cambiarVista, pintarDesdeDisco, setHasMore, resumeStream, showChatError, reconciliarParcial, ocupado],
  )

  // Abrir una sesión conociendo SOLO su id (deep-link de un push / cold open):
  // el UUID ya viene en la URL — esperar la lista de sesiones para "resolverlo"
  // era una cadena serial de 2 round-trips (lista de 30 sesiones → recién
  // entonces mensajes), y para sesiones SDK directamente NO abría nada (la
  // lista MC llega primero sin ellas y el efecto marcaba hasAutoLoaded).
  //  · SDK ("sdk:..."): sesión mínima → handleSelectSession carga del daemon.
  //  · MC: snapshot IndexedDB al instante + endpoint combinado (sesión +
  //    mensajes en UN round-trip, posiblemente ya prefetcheado por el SW).
  const openSessionById = useCallback(
    async (targetId: string) => {
      if (targetId.startsWith('sdk:')) {
        // Una solo-SDK que Arbrain conduce ya viene en la lista con su título y su cuenta (1 oct 2026).
        const conocida = history.sessions.find((s) => s.id === targetId)
          ?? useRecientesStore.getState().traidas.find((s) => s.id === targetId)
        if (conocida?.conTurnosArbrain) { void handleSelectSession(conocida); return }
        const nowIso = new Date().toISOString()
        void handleSelectSession({
          id: targetId,
          title: tr('Conversación'),
          is_favorite: false,
          profile_id: null,
          created_at: nowIso,
          updated_at: nowIso,
          sdkSessionId: targetId.slice(4),
          account,
          isSDKOnly: true,
        })
        return
      }

      // Una fijada antigua puede no estar en la primera página de la lista.
      const { fijadas, traidas } = useRecientesStore.getState()
      const conocida = fijadas.find(s => s.id === targetId) ?? traidas.find(s => s.id === targetId)
      const nowIso = new Date().toISOString()
      const { seq, painted: enMemoria } = cambiarVista(conocida ?? {
        id: targetId, title: '…', is_favorite: false, profile_id: null,
        created_at: nowIso, updated_at: nowIso,
      })
      localStorage.setItem('mc_lastChatSessionId', targetId)
      try { sessionStorage.setItem('mc_activeChatSessionId', targetId) } catch { /* storage lleno/privado */ }

      if (!conocida) {
        try {
          const cachedList = await getCachedSnapshot<ChatSession[]>(
            account === 'default' ? 'chat:sessions' : `chat:sessions:${account}`,
          )
          if (seq !== selectSeqRef.current) return
          const hit = cachedList?.find(s => s.id === targetId)
          if (hit && activeSessionRef.current?.title === '…') setActiveSession(hit)
        } catch { /* sin snapshot de lista */ }
      }
      if (seq !== selectSeqRef.current) return
      const painted = enMemoria || await pintarDesdeDisco(targetId, seq)
      if (seq !== selectSeqRef.current) return

      // 2) UN round-trip: sesión + última página juntas (el SW pudo dejarla ya
      //    en el device al recibir el push — ver sw.js).
      try {
        const combo = await history.fetchSessionWithMessages(targetId, { limit: MESSAGES_PAGE_SIZE })
        if (seq !== selectSeqRef.current) return
        if (!combo || combo.session.id !== targetId) {
          if (!painted) showChatError(tr('No pude cargar esa conversación. Reintenta en un momento.'))
          return
        }
        setActiveSession(combo.session)
        // Mantener el espacio de cuenta sincronizado con la conversación abierta
        useAccountStore.getState().setAccount(toChatAccount(combo.session.account))
        // Mismo respeto al parcial en vuelo restaurado desde memoria que en
        // handleSelectSession: la BD todavía no lo tiene, pisarlo lo borraría.
        if (!ocupado() && !parcialLocal(vistaRef.current.messages)) {
          loadMessages(combo.messages)
          setHasMore(combo.hasMore)
          oldestLoadedRef.current = combo.messages[0]?.created_at ?? null
          pinToBottomRef.current = isAtBottomRef.current
        }
        // Mismo aviso de sesión fantasma que handleSelectSession (deep-link path).
        if (combo.messages.length === 0 && !combo.hasMore && !painted
          && Date.now() - new Date(combo.session.created_at).getTime() > 15 * 60_000) {
          showChatError(tr('El primer mensaje quedó sin respuesta. Puedes volver a escribir aquí.'))
        }
        cacheSnapshot('chat', `chat:messages:${targetId}`, { messages: combo.messages, hasMore: combo.hasMore }).catch(() => {})
      } finally {
        if (seq === selectSeqRef.current) setLoadingSession(false)
      }

      if (seq === selectSeqRef.current) {
        void resumeStream(targetId, activeSessionRef.current?.account ?? 'default').then((enganchado) => {
          if (!enganchado) void reconciliarParcial(targetId, seq)
        })
      }
    },
    [account, history, loadMessages, cambiarVista, pintarDesdeDisco, setHasMore, resumeStream, handleSelectSession, showChatError, reconciliarParcial, ocupado, setActiveSession],
  )

  // Nació con /model o /effort: toma el nombre del primer mensaje real (22 dic 2026).
  const tituloVigente = (activeSession && history.sessions.find((s) => s.id === activeSession.id)?.title) ?? activeSession?.title
  useTituloTrasComando({ sesion: activeSession, titulo: tituloVigente, mensajes: messages, completo: !loadingSession && !hasMoreHistory })

  // Hidratar la sesión provisional cuando la lista real llega (título/flags):
  // openSessionById pudo abrir con un placeholder antes de que existiera la lista.
  useEffect(() => {
    const current = activeSessionRef.current
    if (!current || (current.title !== '…' && current.title !== 'Conversación')) return
    const real = history.sessions.find((s) => s.id === current.id)
    if (real && real.title !== current.title) setActiveSession(real)
  }, [history.sessions, setActiveSession])

  // Una conversación creada aquí deja de estar «por crear» cuando la nube ya la tiene. Antes conservaba la marca
  // mientras siguiera abierta y cada mensaje salía por la ruta del borrador, que suelta la pantalla al instante:
  // un segundo Enter abría un turno paralelo (DeepSeek, 2 oct 2026: mensaje duplicado y «Preparando respuesta»).
  useEffect(() => {
    const current = activeSessionRef.current
    if (!current?.pendingCreation) return
    const real = history.sessions.find((s) => s.id === current.id && !s.pendingCreation)
    if (!real) return
    const confirmada = { ...current, ...real, pendingCreation: false }
    setActiveSession(confirmada)
  }, [history.sessions, setActiveSession])

  // Paginación hacia atrás: baja la página anterior y PREPENDEA conservando la
  // posición visual (anchor pre-paint arriba). Disparada por botón o al acercarse
  // al top del scroll.
  const loadOlderMessages = useCallback(async () => {
    const session = activeSession
    if (!session || session.isSDKOnly || activeSessionRef.current?.id !== session.id) return
    if (loadingOlderRef.current || !hasMoreRef.current || !oldestLoadedRef.current) return
    loadingOlderRef.current = true
    setLoadingOlder(true)
    const seq = selectSeqRef.current
    try {
      const { messages: older, hasMore, error } = await history.loadMessages(session.id, {
        limit: MESSAGES_PAGE_SIZE,
        before: oldestLoadedRef.current,
      })
      // Si el user cambió de sesión mientras bajaba la página, descartar. Con falla, «hay más» se conserva.
      if (seq !== selectSeqRef.current || error) return
      if (older.length > 0) {
        oldestLoadedRef.current = older[0]?.created_at ?? oldestLoadedRef.current
        const el = messagesContainerRef.current
        if (el) prependAnchorRef.current = { prevHeight: el.scrollHeight, prevTop: el.scrollTop }
        prependMessages(older)
      }
      setHasMore(hasMore)
    } finally {
      loadingOlderRef.current = false
      setLoadingOlder(false)
    }
  }, [activeSession, history, prependMessages, setHasMore])

  // Ref estable para que el scroll handler (deps []) pueda dispararla
  const loadOlderRef = useRef(loadOlderMessages)
  useEffect(() => { loadOlderRef.current = loadOlderMessages }, [loadOlderMessages])
  // Una corrección cuyo original quedó en páginas anteriores: se traen solas para armar sus versiones. Cada página
  // cambia `messages.length`; si una falla, no se insiste en bucle (queda «Ver mensajes anteriores»).
  const faltanOriginales = faltantes.length > 0 && hasMoreHistory && !loadingSession
  useEffect(() => { if (faltanOriginales) void loadOlderRef.current() }, [faltanOriginales, messages.length])

  // ── Recuperación al volver a la app (teléfono bloqueado / app en background) ──
  // Cuando el cliente se desconecta a mitad de un turno, ClaudeClaw termina en
  // background y guarda via /api/chat/complete. Pero Supabase Realtime NO reenvía
  // eventos perdidos mientras el websocket estuvo muerto: si el INSERT ocurrió con
  // el teléfono bloqueado, ese mensaje jamás llega al canal. Patrón estándar de
  // apps de chat (Claude iOS / ChatGPT): reconciliar contra el server en cada
  // regreso al foreground. La push sigue siendo el aviso; esto es la red de pesca.
  // También se reusa como revalidación en background tras restaurar el view
  // desde el caché en memoria (navegación entre tabs).
  const lastForegroundSyncRef = useRef(0)
  const refreshActiveSession = useCallback(async () => {
    const session = activeSessionRef.current
    const seq = selectSeqRef.current
    if (!session) return
    if (chatLoadingRef.current) return // stream vivo en ESTE cliente: no pisar el turno en vuelo
    const now = Date.now()
    if (now - lastForegroundSyncRef.current < 1500) return // visibility+focus+pageshow disparan juntos
    lastForegroundSyncRef.current = now

    // Resume PRIMERO: si el daemon tiene un turno EN VUELO para esta sesión
    // (reabriste la app a mitad del streaming), reengánchate al vivo y sigue
    // justo donde va — sin recargar la BD. Si no hay turno vivo, cae a la
    // reconciliación normal. Aplica también a sesiones SDK-only.
    try {
      const attached = await resumeStream(session.id, session.account ?? 'default')
      if (attached) return
    } catch { /* sin turno vivo — reconciliar abajo */ }

    // Reconciliación contra BD: solo sesiones Supabase (las SDK-only viven en el
    // transcript del daemon; su verdad se recarga al seleccionarlas).
    if (seq !== selectSeqRef.current || session.isSDKOnly) return
    if (chatLoadingRef.current) return // el resume pudo enganchar un turno vivo
    try {
      const { messages: fresh, hasMore, error } = await history.loadMessages(session.id, { limit: MESSAGES_PAGE_SIZE })
      // El mundo pudo cambiar durante el fetch: sesión distinta o envío en curso
      if (seq !== selectSeqRef.current || activeSessionRef.current?.id !== session.id || ocupado()) return
      if (error || fresh.length === 0) return
      // Turno detacheado a medio stream (cambiaste de tab mientras Levy respondía):
      // el parcial local aún no existe en el server — reemplazar lo borraría de
      // pantalla. Merge aditivo; el resultado final llega por realtime/refetch.
      // La respuesta de red no es instantánea. Tomar la posición vigente,
      // incluida cualquier lectura manual iniciada durante la espera.
      if (!lecturaRef.current || lecturaRef.current.hasta < Date.now()) cuidarLectura(false)
      if (isAtBottomRef.current && !parcialLocal(vistaRef.current.messages)) {
        // En el fondo (caso normal al volver): estado 100% fiel al server —
        // incluye el turno que se completó mientras estabas fuera.
        loadMessages(fresh)
        setHasMore(hasMore)
        oldestLoadedRef.current = fresh[0]?.created_at ?? null
        pinToBottomRef.current = true
        cacheSnapshot('chat', `chat:messages:${session.id}`, { messages: fresh, hasMore }).catch(() => {})
      } else {
        // Leyendo historial arriba (o hay parcial local): merge aditivo sin mover el scroll
        for (const m of fresh) {
          appendMessage({
            id: m.id,
            role: m.role,
            content: m.content,
            timestamp: new Date(m.created_at),
            audioUrl: m.audio_url ?? undefined,
            imageUrl: m.image_url ?? undefined,
            metadata: m.metadata ?? undefined,
          })
        }
      }
    } catch { /* red aún dormida al despertar — el próximo trigger reintenta */ }
  }, [history, loadMessages, appendMessage, setHasMore, resumeStream, ocupado, cuidarLectura])

  useEffect(() => {
    const alSalir = () => cuidarLectura(true)
    const alEscalar = () => {
      const el = messagesContainerRef.current
      if (!el || modoHilo.current !== 'lectura' || !lecturaRef.current) return
      // Chromium redondea scrollTop al cambiar de escala. Conservar el
      // párrafo antes de que ese redondeo parezca una nueva lectura.
      if (Math.abs(el.scrollTop - lastScrollTopRef.current) <= 0.5) {
        lastScrollTopRef.current = el.scrollTop
        afirmarLectura(el)
      }
    }
    // La barra de audio movió el borde del hilo y el renglón ya volvió a su lugar en pantalla (ConservaRenglon): lo
    // guardado se mide desde ese borde, así que se vuelve a tomar. Si no, el siguiente cambio lo correría esa altura.
    const alAcomodar = () => {
      const el = messagesContainerRef.current
      if (!el) return
      lastScrollTopRef.current = el.scrollTop
      if (!lecturaRef.current) return
      const punto = puntoDeLectura(el)
      lecturaRef.current = punto ? { punto, hasta: lecturaRef.current.hasta } : null
    }
    const onForeground = () => {
      if (document.hidden) { alSalir(); return }
      const el = messagesContainerRef.current
      if (el && lecturaRef.current && lecturaRef.current.hasta >= Date.now()) {
        if (modoHilo.current !== 'lectura') lecturaRef.current.hasta = Date.now() + 4000
        afirmarLectura(el)
      }
      refreshActiveSession()
    }
    const hilo = messagesContainerRef.current
    const gestos = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const
    const soltarRestauracion = () => { if (modoHilo.current !== 'lectura') soltarLectura() }
    for (const evento of gestos) hilo?.addEventListener(evento, soltarRestauracion, { passive: true })
    hilo?.addEventListener(HILO_ACOMODADO, alAcomodar)
    window.addEventListener('blur', alSalir)
    window.addEventListener('arbrain:ui-zoom', alEscalar)
    document.addEventListener('visibilitychange', onForeground)
    window.addEventListener('focus', onForeground)
    window.addEventListener('pageshow', onForeground) // bfcache restore (iOS PWA)
    window.addEventListener('online', onForeground)
    return () => {
      for (const evento of gestos) hilo?.removeEventListener(evento, soltarRestauracion)
      hilo?.removeEventListener(HILO_ACOMODADO, alAcomodar)
      window.removeEventListener('blur', alSalir)
      window.removeEventListener('arbrain:ui-zoom', alEscalar)
      document.removeEventListener('visibilitychange', onForeground)
      window.removeEventListener('focus', onForeground)
      window.removeEventListener('pageshow', onForeground)
      window.removeEventListener('online', onForeground)
    }
  }, [refreshActiveSession, cuidarLectura, afirmarLectura, soltarLectura])

  // ── Chat vivo (3 oct 2026): turnos que nacen sin que Daniel escriba ──
  // Un aviso de subagente, un Bash en segundo plano que termina o un despertador abren un turno en el
  // journal sin que este cliente lo haya pedido. Con la conversación abierta y en reposo se consulta
  // /api/chat/active cada 1.2 s (una consulta indexada por dueño); si aparece un turno en curso de ESTA
  // conversación, se engancha al vivo con el mismo pipeline del reenganche. Así se pinta en < 3 s.
  useEffect(() => {
    let vivo = true
    let ocupado = false
    let revisadoEn = 0
    const revisar = async () => {
      const session = activeSessionRef.current
      const seq = selectSeqRef.current
      // Oculta no consulta; sin foco, cada ~5 s (shared/lib/reposo): sigue llegando, sin una consulta por segundo.
      // Teléfono (11 oct 2026, datos móviles): cada 3 s en vez de 1.2 s. Un turno que nace solo se pinta igual en
      // segundos y son ~60 % menos consultas. Escritorio y laptop siguen a 1.2 s.
      if (!vivo || ocupado || !session || chatLoadingRef.current || !tocaLeerAhora(esTelefonoAhora() ? 3_000 : 1_200, revisadoEn)) return
      ocupado = true
      revisadoEn = Date.now()
      try {
        const res = await fetch('/api/chat/active', { cache: 'no-store' })
        const json = res.ok ? await res.json() as { available?: boolean; turns?: Array<{ conversationId?: string; account?: string; status?: string }> } : null
        const turno = json?.available ? json.turns?.find(t => t.conversationId === session.id) : undefined
        if (!vivo || !turno || seq !== selectSeqRef.current || chatLoadingRef.current || activeSessionRef.current?.id !== session.id) return
        await resumeStream(session.id, turno.account ?? session.account ?? 'default')
      } catch { /* sin red: el siguiente pulso reintenta */ }
      finally { ocupado = false }
    }
    const iv = setInterval(() => { void revisar() }, 1_200)
    return () => { vivo = false; clearInterval(iv) }
  }, [resumeStream])

  // Snapshot del view al DESMONTAR (navegar a otra pestaña): el caché en
  // memoria conserva lo ya abierto — mensajes deserializados, paginación y
  // scroll exacto — para que volver a /chat sea percepción de latencia CERO.
  // (snapshotView usa lastScrollTopRef y no el DOM ref justamente para esto: en
  // el cleanup del unmount el contenedor ya es null.)
  useLayoutEffect(() => {
    return () => { snapshotView() }
  }, [snapshotView])

  // Al abrir (9 nov 2026, ver conversacion-al-abrir.ts), en orden de prioridad:
  //   1. Deep-link ?session= vigente (push/cron): esa sesión específica se abre.
  //   2. Navegación interna (tab-switch): cada cambio de ruta desmonta la página
  //      completa (no hay keep-alive), así que la sesión activa vive en
  //      sessionStorage — sobrevive moverse entre tabs, muere al cerrar la app.
  //   3. Apertura en frío: la última conversación que tuvo abierta (localStorage),
  //      en el escritorio y en el teléfono. Sin ninguna, conversación nueva.
  // We DON'T strip the query param — it's harmless (refresh just reopens the same
  // session) and manually editing window.history can confuse Next.js App Router on iOS PWA.
  useEffect(() => {
    if (hasAutoLoaded.current) return

    const params = new URLSearchParams(window.location.search)
    const fromUrl = sesionDeEnlaceVigente(window.location.search, esPrimerMontajeDelChat(), localStorage)
    let fromNav: string | null = null
    try { fromNav = sessionStorage.getItem('mc_activeChatSessionId') } catch { /* modo privado */ }
    // 6 oct 2026 (Daniel: «asegúrate que me abra en el último chat donde me quedé») y 9 nov en el teléfono (el 10 oct
    // el teléfono nacía en una conversación nueva): en frío se vuelve a la última que tuvo abierta. Si ya no existe, el
    // camino de abajo cae a conversación nueva como antes.
    let fromLast: string | null = null
    try { fromLast = localStorage.getItem('mc_lastChatSessionId') } catch { /* modo privado */ }
    const targetId = fromUrl ?? fromNav ?? fromLast

    if (!targetId) {
      // Sin deep-link ni sesión en curso: quedarse en conversación nueva. No
      // esperar a que carguen las sesiones — no las necesitamos para arrancar.
      hasAutoLoaded.current = true
      return
    }

    // &msg= del push: anclar al INICIO de ese mensaje al terminar de cargar.
    // Con ancla de mensaje se salta el restore en memoria (su scroll guardado
    // pisaría el anclaje) y se abre fresco por el fast path.
    const msgAnchor = fromUrl ? params.get('msg') : null
    if (msgAnchor) scrollToMsgRef.current = msgAnchor

    // Camino INSTANTÁNEO: si el view de esa sesión sigue en el caché en memoria
    // (navegación entre tabs), se restaura síncrono en este mismo render — cero
    // red, cero IndexedDB, cero espera de la lista de sesiones. Mensajes con su
    // estado rico (toolCalls/thinking/usage) y scroll exacto donde estabas.
    const cached = msgAnchor ? null : getChatView(targetId)
    if (cached) {
      hasAutoLoaded.current = true
      restoredSessionIdRef.current = cached.scrollTop != null ? cached.session.id : null
      setActiveSession(cached.session)
      // TEMPORAL: sincronizar el espacio de cuenta con la conversación restaurada.
      if (!cached.session.isSDKOnly) {
        useAccountStore.getState().setAccount(toChatAccount(cached.session.account))
      }
      setHasMore(cached.hasMore)
      oldestLoadedRef.current = cached.oldestLoaded
      restoreMessages(cached.messages, cached.suggestions)
      if (cached.scrollTop != null) {
        lecturaRef.current = cached.punto ? { punto: cached.punto, hasta: Date.now() + 4000 } : null
        restoreScrollRef.current = cached.scrollTop
        isAtBottomRef.current = false
        setShowScrollBtn(true)
      } else {
        pinToBottomRef.current = true
        isAtBottomRef.current = true
      }
      // Revalidar contra el server SIN bloquear el paint (mismo camino que el
      // regreso al foreground — trae lo que haya llegado mientras no estabas).
      setTimeout(() => { void refreshActiveSession() }, 0)
      return
    }

    // FAST PATH: el id ya viene en la URL/sessionStorage — abrir DIRECTO sin
    // esperar la lista de sesiones. Antes esto era una cadena serial (bajar 30
    // sesiones solo para resolver un UUID conocido) y las sesiones SDK ni
    // siquiera abrían: la lista MC llegaba primero SIN ellas, el efecto marcaba
    // hasAutoLoaded y el deep-link moría en una conversación nueva vacía.
    hasAutoLoaded.current = true
    void openSessionById(targetId)
  }, [openSessionById, restoreMessages, refreshActiveSession, setHasMore, setActiveSession])

  const modeloPendienteRef = useRef<{ espacio: string; modelo: string } | null>(null)
  const recordarUsoRef = useRef<(cuenta: string) => void>(() => {})
  const handleNewChat = useCallback(async (opts?: { conservarCuenta?: boolean }) => {
    // La conversación que dejo se guarda: abrir una nueva no debe costarme volver
    // a la anterior (antes esto vaciaba el caché entero).
    cambiarVista(null)
    // Configuración → Modelo (2 oct 2026): la conversación nueva nace en el motor elegido. Sin
    // preferencia («Como está») no se toca el espacio activo. Cambiar de pestaña conserva su cuenta.
    // 3 oct 2026: nace con el ÚLTIMO modelo que Daniel usó; uno deshabilitado jamás (cae al primer encendido).
    // 11 dic 2026: con los proveedores leídos, el último proveedor usado manda aunque sea ChatGPT (el catálogo viejo
    // solo conocía Claude y OpenRouter); su modelo y esfuerzo los pone el daemon al crear la conversación.
    const recordado = opts?.conservarCuenta !== true ? espacioDeInicio(useProveedores.getState().proveedores, usePreferenciaMotor.getState().preferencia) : null
    if (recordado) {
      if (recordado !== useAccountStore.getState().account) setAccount(toChatAccount(recordado))
    } else if (opts?.conservarCuenta !== true) {
      const inicio = inicioDeChatNuevo(useCatalogoModelos.getState().catalogo, usePreferenciaMotor.getState().preferencia)
      if (inicio.cuenta && inicio.cuenta !== useAccountStore.getState().account) {
        if (inicio.cayo && inicio.modelo && esEspacioClaude(inicio.cuenta)) modeloPendienteRef.current = { espacio: inicio.cuenta, modelo: inicio.modelo }
        setAccount(toChatAccount(inicio.cuenta))
      }
    }
    try { sessionStorage.removeItem('mc_activeChatSessionId') } catch { /* ignore */ }
    scrollToMsgRef.current = null
    // Foco directo al composer — listo para escribir (paridad Claude/ChatGPT)
    requestAnimationFrame(() => textareaRef.current?.focus())
    try {
      await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'newchat' }),
      })
    } catch { /* ignore */ }
  }, [cambiarVista, setAccount])

  // TEMPORAL (2026-07-08): cambiar de espacio de cuenta (Tú ↔ bro-claude). No se
  // puede cruzar el resume del SDK entre cuentas (transcripts viven por config
  // dir), así que al cambiar arrancamos limpio; el sidebar recarga con las
  // conversaciones del nuevo espacio (useChatHistory reacciona a `account`).
  // La pestaña Crons es solo una vista distinta del sidebar: no toca la cuenta
  // ni resetea la conversación abierta.
  const handleTabChange = useCallback((next: ChatTab) => {
    if (next === 'crons') {
      setShowCronsTab(true)
      return
    }
    setShowCronsTab(false)
    if (next === account) return
    setAccount(next)
    handleNewChat({ conservarCuenta: true })
  }, [account, setAccount, handleNewChat])

  // Cada imagen se LEE a memoria y se reduce (lado mayor 4096 px, formato eficiente) antes de tocar el borrador:
  // un File de captura o de portapapeles puede dejar de existir en disco y entonces ni se ve, ni se guarda, ni se sube.
  // Va al borrador de la conversación donde se pegó, aunque cambies de conversación mientras se prepara.
  const attachImages = useCallback((files: File[]) => {
    if (files.length === 0) return
    const key = composerKeyRef.current, scope = draftScope.current
    preparandoRef.current += files.length; setPreparingImages(n => n + files.length)
    const trabajo = preparacionRef.current.then(async () => {
      for (const file of files) {
        try {
          const esDoc = esDocumentoAceptado(file)
          if (!esDoc && !esArchivoDeImagen(file)) throw new ErrorImagen('formato', tr('«{nombre}» no es un formato que pueda adjuntar: imágenes (PNG, JPG, WebP, GIF, HEIC) o documentos (PDF, Word, Excel, PowerPoint, CSV, texto).', { nombre: file.name || tr('archivo') }))
          const borrador = composerDrafts.entry(key, EMPTY_CHAT_DRAFT).value, actuales = borrador.imageFiles.length + borrador.imagenesSubidas.length
          if (actuales >= MAX_IMAGES) throw new ErrorImagen('demasiado-grande', tr('Máximo {max} archivos por mensaje; quita alguno para adjuntar «{nombre}».', { max: MAX_IMAGES, nombre: file.name || tr('otro') }))
          const lista = esDoc ? await prepararDocumento(file) : await prepararImagen(file, esTelefonoAhora() ? PERFIL_DATOS_MOVILES : PERFIL_NORMAL)
          composerDrafts.update(key, EMPTY_CHAT_DRAFT, cur => cur.imageFiles.length + cur.imagenesSubidas.length >= MAX_IMAGES ? cur : { ...cur, imageFiles: [...cur.imageFiles, lista] })
          if (draftScope.current === scope) textareaRef.current?.focus()
        } catch (e) {
          if (draftScope.current === scope) showChatError(e instanceof ErrorImagen ? tr(e.message) : tr('No pude preparar «{nombre}»: {error}. Vuelve a adjuntarla.', { nombre: file.name || tr('la imagen'), error: e instanceof Error ? tr(e.message) : tr('error desconocido') }), 12000)
        } finally { preparandoRef.current = Math.max(0, preparandoRef.current - 1); setPreparingImages(n => Math.max(0, n - 1)) }
      }
    })
    preparacionRef.current = trabajo
  }, [showChatError])

  // Nota de voz (11 dic 2026): se sube y se transcribe en el servidor (lib/audio-adjunto.ts); su texto entra como adjunto
  // de texto al borrador donde se adjuntó, con nombre y duración. Enviar mientras se transcribe espera al texto.
  const attachAudios = useCallback((files: File[]) => {
    for (const file of files) {
      const key = composerKeyRef.current, scope = draftScope.current, id = Date.now() + Math.random()
      const nombre = file.name || tr('audio')
      const fase = (f: FaseAudio) => setAudiosEnCurso(l => l.map(a => a.id === id ? { ...a, fase: f } : a))
      setAudiosEnCurso(l => [...l, { id, clave: key, nombre, fase: { fase: 'subiendo', progreso: 0 } }])
      const trabajo = (async () => {
        try {
          const r = await subirYTranscribirAudio(file, { onFase: fase })
          const nuevos = adjuntosDeAudio(r)
          let error: string | null = null
          composerDrafts.update(key, EMPTY_CHAT_DRAFT, cur => { const lista = [...cur.textFiles, ...nuevos]; error = textAttachmentError(lista); return error ? cur : { ...cur, textFiles: lista } })
          if (error) showChatError(tr('No cupo la transcripción de «{nombre}»: {error}', { nombre, error }), 15000)
          else if (draftScope.current === scope) textareaRef.current?.focus()
        } catch (e) {
          showChatError(tr('No pude transcribir «{nombre}»: {error}', { nombre, error: e instanceof Error ? e.message : tr('error desconocido') }), 15000)
        } finally { setAudiosEnCurso(l => l.filter(a => a.id !== id)) }
      })()
      audiosPendientesRef.current.add(trabajo)
      void trabajo.finally(() => audiosPendientesRef.current.delete(trabajo))
    }
  }, [showChatError])

  const handleImageSelect = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    // Copy FileList to array BEFORE resetting value — iOS Safari clears the
    // live FileList reference when e.target.value is reset
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (files.length === 0) return
    const audios = files.filter(f => esArchivoDeAudio(f) && !esArchivoDeImagen(f) && !esDocumentoAceptado(f))
    if (audios.length) attachAudios(audios)
    const resto = files.filter(f => !audios.includes(f))
    if (resto.length) attachImages(resto)
  }, [attachImages, attachAudios])

  // Paste images from clipboard (Cmd+V / Ctrl+V / mobile paste)
  const handlePaste = useCallback((e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const images = clipboardImages(e.clipboardData)
    const docs = Array.from(e.clipboardData.files ?? []).filter(esDocumentoAceptado)
    const audios = Array.from(e.clipboardData.files ?? []).filter(f => esArchivoDeAudio(f) && !esDocumentoAceptado(f))
    if(audios.length) { e.preventDefault(); attachAudios(audios); if (!images.length && !docs.length) return }
    if(images.length || docs.length) { e.preventDefault(); attachImages([...images, ...docs]); return }
    const content = e.clipboardData.getData('text/plain')
    const path = localImagePath(content)
    if(path) {
      e.preventDefault()
      const scope = draftScope.current
      void readPastedImage(path).then(file=>{if(draftScope.current===scope)attachImages([file])}).catch(error=>{if(draftScope.current===scope)showChatError(tr(String(error?.message??error)))})
      return
    }
    if (!isLongText(content)) return
    e.preventDefault()
    const next = [...textFiles, pastedTextFile(content, textFiles)]
    const error = textAttachmentError(next)
    if (error) { showChatError(tr(error)); return }
    setTextFiles(next)
    // Pasting replaces a selection, while unrelated instructions stay in the composer.
    const el = e.currentTarget
    setInput(el.value.slice(0, el.selectionStart) + el.value.slice(el.selectionEnd))
    requestAnimationFrame(autoResizeTextarea)
  }, [attachImages, attachAudios, textFiles, autoResizeTextarea])

  const removePendingImage = useCallback((index: number) => {
    setImageFiles(prev=>prev.filter((_,i)=>i!==index))
  }, [])

  const clearAllPendingImages = useCallback(() => {
    setImageFiles([])
  }, [])

  // ── Corregir un mensaje en su burbuja ──
  const envioEdicionRef = useRef<string | null>(null)   // corrección mandada desde esta pantalla
  const guardandoRef = useRef(false)
  const porConfirmarRef = useRef<{ sesion: string; turnId: string } | null>(null) // detención pedida sin confirmar
  const sendMessageRef = useRef(sendMessage)
  sendMessageRef.current = sendMessage
  const contenidoEdicion = encodeTextAttachments(edicion.value.texto, edicion.value.archivos).trim()
  const desenlace = edicion.value.enviada && edicion.value.clave ? desenlaceEdicion(messages, edicion.value.clave, contenidoEdicion) : null
  useEffect(() => {
    // Ya se ve en el hilo: si después desaparece sin haberse aceptado (un rechazo no se guarda en la base), el editor vuelve.
    if (desenlace && desenlace !== 'ausente') envioEdicionRef.current = null
    // El servidor la tomó: hasta aquí se conserva el texto.
    if (desenlace !== 'aceptada') return
    composerDrafts.update(claveEdicion, SIN_EDICION, () => SIN_EDICION)
  }, [desenlace, claveEdicion])
  // Mandada y sin rastro tras reabrir la app: el editor vuelve con el texto, para que la persona decida.
  const seExtravio = desenlace === 'ausente' && messages.length > 0 && envioEdicionRef.current !== edicion.value.clave && !loading && !despachando && !loadingSession
    && !(activeSession && turnosActivos()?.get(activeSession.id))
  const editandoClave = edicion.ready && edicion.value.clave && (!edicion.value.enviada || seExtravio) ? edicion.value.clave : null
  const editandoRef = useRef(editandoClave)
  editandoRef.current = editandoClave

  const cancelarEdicion = useCallback(() => {
    if (guardandoRef.current) return
    setErrorEdicion(null)
    composerDrafts.update(claveEdicion, SIN_EDICION, () => SIN_EDICION)
    textareaRef.current?.focus({ preventScroll: true })
  }, [claveEdicion])

  const abrirEdicion = useCallback((msg: ChatMessage) => {
    if (!activeSessionRef.current || activeSessionRef.current.isSDKOnly || versionesRef.current.historica || guardandoRef.current || !esEditable(msg)) return
    const clave = claveDeEdicion(msg)
    if (editandoRef.current === clave) return
    if (editandoRef.current) {
      const abierta = composerDrafts.entry(claveEdicion, SIN_EDICION).value
      const antes = vistaRef.current.messages.find(m => m.role === 'user' && claveDeEdicion(m) === editandoRef.current)
      if (antes && encodeTextAttachments(abierta.texto, abierta.archivos).trim() !== antes.content.trim()) {
        showChatError(tr('Tienes otra corrección abierta. Guárdala o cancélala antes de abrir esta.'))
        return
      }
    }
    setErrorEdicion(null)
    const { text, files } = decodeTextAttachments(msg.content)
    composerDrafts.update(claveEdicion, SIN_EDICION, () => ({ clave, texto: text, archivos: files, enviada: false }))
  }, [claveEdicion, showChatError])

  /** Manda una corrección. Si Levy trabaja, primero confirma que terminó. Devuelve la causa si no salió; null si salió. */
  const mandarCorreccion = async (clave: string, contenido: string, imagenes?: string, alSalir?: () => void): Promise<string | null> => {
    const session = activeSession
    if (guardandoRef.current) return tr('Ya se está guardando un cambio.')
    if (!session || session.isSDKOnly) return tr('Esta conversación es de solo lectura.')
    if (versionesRef.current.historica) return tr('Vuelve a la versión actual para guardar un cambio.')
    // Un mensaje corregido es siempre un mensaje: «/clear» aquí sería una orden de control, no una corrección.
    if (pareceComando(contenido)) return tr('Un mensaje corregido no puede empezar con un comando («/…»). Escríbelo en la caja de abajo o quita la diagonal.')
    const { files } = decodeTextAttachments(contenido)
    const malAdjunto = textAttachmentError(files)
    if (malAdjunto) return malAdjunto
    if (!objetivoDeEdicion(vistaRef.current.messages, clave)) return tr('El mensaje original no está cargado. Sube en la conversación hasta verlo y vuelve a intentar.')
    if (reenganchando) return tr('Levy sigue trabajando y esta pantalla aún se está conectando con su turno. Tu cambio sigue aquí; reintenta en un momento.')
    guardandoRef.current = true
    try {
      const pendiente = porConfirmarRef.current?.sesion === session.id ? porConfirmarRef.current.turnId : null
      if (ocupado() || enviandoRef.current || pendiente) {
        if (enviandoRef.current) return tr('Otro mensaje se está enviando. Tu cambio sigue aquí; reintenta en un momento.')
        const turnId = ocupado() ? vistaRef.current.messages.findLast(m => m.metadata?.turnId && (m.streaming || m.role === 'user'))?.metadata?.turnId : pendiente
        if (!turnId) return tr('No pude identificar el turno en curso. Detén a Levy y vuelve a guardar.')
        setFaseEdicion('deteniendo')
        porConfirmarRef.current = { sesion: session.id, turnId }
        // La fila queda en pausa: si saliera sola al terminar el turno, correría junto con la corrección.
        if (ocupado()) salidaRef.current?.detenidoAMano()
        const fin = await terminarAntesDeEditar({
          detener: () => pauseStreaming(),
          estadoLocal: () => respuestaDe(vistaRef.current.messages, turnId)?.terminalStatus,
          confirmar: () => confirmStopped({ chatSessionId: session.id, turnId, account: session.account ?? account }),
          ocupado,
        })
        if (fin !== 'listo') return tr('No pude confirmar que Levy se detuvo, así que no guardé para no tener dos respuestas a la vez. Tu cambio sigue aquí.')
        porConfirmarRef.current = null
      }
      if (activeSessionRef.current?.id !== session.id) return tr('Cambiaste de conversación antes de guardar. Tu cambio sigue aquí.')
      if (ocupado() || enviandoRef.current) return tr('Otro mensaje salió antes. Tu cambio sigue aquí; reintenta cuando Levy termine.')
      const crudos = vistaRef.current.messages
      const objetivo = objetivoDeEdicion(crudos, clave)
      if (!objetivo) return tr('El mensaje original no está cargado. Sube en la conversación hasta verlo y vuelve a intentar.')
      alSalir?.()
      setSeleccionVersion({})
      isAtBottomRef.current = true
      setShowScrollBtn(false)
      anchorPendingRef.current = true
      const effort = inferEffort(decodeTextAttachments(contenido).text)
      void sendMessageRef.current(contenido, {
        imageUrl: imagenes,
        chatSessionId: session.id,
        createConversation: session.pendingCreation,
        sdkSessionId: session.sdkSessionId,
        editOriginalText: objetivo.content,
        editTurnId: objetivo.metadata?.turnId,
        editOccurrenceFromEnd: ocurrenciaDesdeElFinal(crudos, versionesRef.current.visibles, objetivo),
        ...(effort && { effort }),
        account: session.account ?? account,
      })
      return null
    } finally {
      guardandoRef.current = false
      setFaseEdicion('quieta')
    }
  }
  const guardarEdicion = async () => {
    const borrador = composerDrafts.entry(claveEdicion, SIN_EDICION).value
    if (!borrador.clave || guardandoRef.current) return
    const clave = borrador.clave
    const original = messages.find(m => m.role === 'user' && claveDeEdicion(m) === clave)
    if (!original) { setErrorEdicion(tr('El mensaje original no está cargado. Sube en la conversación hasta verlo y vuelve a intentar.')); return }
    setErrorEdicion(null)
    const causa = await mandarCorreccion(clave, encodeTextAttachments(borrador.texto, borrador.archivos).trim(), original.imageUrl, () => {
      envioEdicionRef.current = clave
      composerDrafts.update(claveEdicion, SIN_EDICION, cur => ({ ...cur, enviada: true }))
    })
    // El aviso vive en la burbuja; si ya estás en otra conversación, el borrador espera en la suya.
    if (causa && composerKeyRef.current === composerKey) setErrorEdicion(causa)
  }
  const guardarEdicionRef = useRef(guardarEdicion)
  guardarEdicionRef.current = guardarEdicion
  /** «Reintentar» sobre una corrección que falló: sale otra vez como corrección del mismo original, nunca como mensaje nuevo. */
  const reintentarCorreccionRef = useRef<(m: ChatMessage) => void>(() => {})
  reintentarCorreccionRef.current = (m: ChatMessage) => {
    void mandarCorreccion(claveDeEdicion(m), m.content, m.imageUrl).then(causa => { if (causa) showChatError(causa, 10000) })
  }

  // ── Crear conversación desde aquí: copia hasta la respuesta de ese turno y la abre, como «Bifurcar» del menú ──
  const [creandoConversacion, setCreandoConversacion] = useState(false)
  const handleSelectSessionRef = useRef(handleSelectSession)
  handleSelectSessionRef.current = handleSelectSession
  const crearConversacion = useCallback(async (hastaTurnId: string) => {
    const s = activeSessionRef.current
    if (!s || !tieneMenu(s)) return
    setCreandoConversacion(true)
    try {
      const r = await bifurcar(s, hastaTurnId)
      if (r) await handleSelectSessionRef.current(r.sesion)
    } finally { setCreandoConversacion(false) }
  }, [])

  // Fotos cuentan como contenido: con algo en la caja el botón ENVÍA, nunca detiene.
  const hayParaEnviar = input.trim().length > 0 || textFiles.length > 0 || pendingImages.length > 0 || imagenesSubidas.length > 0
  const boton = botonDelComposer({ trabajando: loading, hayContenido: hayParaEnviar })
  const marcarEnvio = () => {
    ultimoEnvioRef.current = Date.now(); setDetenerListo(false)
    window.setTimeout(() => setDetenerListo(true), GRACIA_DETENER_MS)
  }
  marcarEnvioRef.current = marcarEnvio
  /** Regresa a la caja un borrador que no pudo salir, sin pisar lo que se escribió después. */
  const devolverBorrador = (key: string, draft: typeof EMPTY_CHAT_DRAFT) => composerDrafts.update(key, EMPTY_CHAT_DRAFT, cur => {
    const vacio = !cur.input.trim() && !cur.textFiles.length && !cur.imageFiles.length && !cur.imagenesSubidas.length
    if (vacio) return draft
    return { ...cur, input: [draft.input, cur.input].filter(t => t.trim()).join('\n\n'), textFiles: [...draft.textFiles, ...cur.textFiles], imageFiles: [...draft.imageFiles, ...cur.imageFiles].slice(0, MAX_IMAGES), imagenesSubidas: [...draft.imagenesSubidas, ...cur.imagenesSubidas] }
  })
  const subirImagenes = async (files: File[]) => {
    const urls: string[] = []; const fallos: FalloSubida[] = []
    setUploadingImage(true)
    try {
      for (const file of files) {
        // Un reintento automático para lo que es del camino (red, servidor reiniciando, cuerpo cortado).
        const r = await subirImagen(file)
        if (r.ok) urls.push(r.url)
        else { fallos.push(r.fallo); console.warn('[chat/upload] falló', { nombre: file.name, bytes: file.size, tipo: file.type, estado: r.fallo.estado, codigo: r.fallo.codigo, intentos: r.intentos }) }
      }
    } finally {
      setUploadingImage(false)
    }
    return { urls, fallos }
  }

  // La creación entrega el id al envío aunque ya nos hayamos movido. Sólo
  // la vista que la inició puede adoptarlo como selección y recordarlo.
  const crearParaEnvio = async (title: string) => {
    const seq = selectSeqRef.current
    try {
      const session = await history.createSession(title)
      if (seq === selectSeqRef.current && !activeSessionRef.current) {
        setActiveSession(session)
        try {
          localStorage.setItem('mc_lastChatSessionId', session.id)
          sessionStorage.setItem('mc_activeChatSessionId', session.id)
        } catch { /* storage lleno/privado */ }
      }
      return session
    } catch (err) {
      console.error('[ChatPanel] Failed to pre-create session:', err)
      return null
    }
  }

  const handleSend = async (text?: string, opts?: { desdeCola?: boolean; imagenes?: string[]; context?: string }) => {
    const desdeCola = !!opts?.desdeCola
    if (!desdeCola && !composerDraft.ready) return
    // Leyendo una versión anterior nada sale: el motor está en la actual y contestaría a otra cosa. El texto se conserva.
    // La fila y las órdenes de control de la app («/goal clear») sí son de la conversación actual.
    if (historica) {
      if (desdeCola) setSeleccionVersion({})
      else if (text === undefined || !pareceComando(text)) {
        if (text?.trim()) redactarRef.current(text)
        showChatError(tr('Estás leyendo una versión anterior. Vuelve a la actual o crea una conversación desde aquí para escribir.'), 8000)
        return
      }
    }
    // La conversación del TOQUE, antes de cualquier espera: si te cambias mientras se prepara o se sube algo, el
    // mensaje sigue siendo de esta (15 dic 2026, lib/envio-tras-moverse).
    const alTocar = draftScope.current
    // Imágenes que aún se leen/reducen: el envío espera a que entren al borrador (nunca sale sin ellas).
    if (!desdeCola && preparandoRef.current > 0) await preparacionRef.current
    // Una nota de voz que aún se transcribe tampoco se queda atrás: su texto sale con este mensaje.
    if (!desdeCola && audiosPendientesRef.current.size > 0) await Promise.allSettled([...audiosPendientesRef.current])
    // El borrador VIVO, no el del render: un segundo Enter o un doble clic antes de
    // repintar ya ve la caja vacía y no manda el mismo mensaje otra vez.
    const outgoingKey = composerKey, outgoingScope = alTocar
    const outgoingDraft = text === undefined ? composerDrafts.entry(outgoingKey, EMPTY_CHAT_DRAFT).value : null
    const msg = text ?? encodeTextAttachments(outgoingDraft!.input, outgoingDraft!.textFiles)
    const fotos = outgoingDraft?.imageFiles ?? []
    // Adjuntos ya subidos que volvieron de la fila para editarse: van primero, en su orden.
    const subidas = outgoingDraft?.imagenesSubidas ?? []
    const trabajando = loading || ocupado() || enviandoRef.current
    // El mismo texto de un turno que sigue sin resolverse no abre otro: duplicaría el trabajo (2 oct 2026).
    if (!desdeCola && fotos.length === 0 && subidas.length === 0 && repiteTurnoEnCurso(messages, msg)) {
      showChatError(tr('Ese mismo mensaje ya va en camino y Levy lo está trabajando. Su respuesta aparece aquí al terminar.'), 8000)
      return
    }
    const destino = destinoDelEnvio({
      trabajando, desdeCola,
      hayContenido: !!msg.trim() || fotos.length > 0 || subidas.length > 0 || !!opts?.imagenes?.length,
      filaEsperando: !desdeCola && cola.esperando(),
    })
    if (destino === 'nada') return
    const vaciarCaja = () => {
      if (!outgoingDraft) return
      composerDrafts.clearIfUnchanged(outgoingKey, EMPTY_CHAT_DRAFT, outgoingDraft)
      setPaletteQuery(null); setPaletteSelectedIndex(0)
      if (textareaRef.current) { textareaRef.current.style.height = 'auto'; textareaRef.current.style.overflowY = '' }
    }
    // Las fotos se suben ANTES de decidir el envío, con la caja ya vacía: se ve
    // enviado al instante y un segundo toque no puede repetirlo.
    let imageUrls: string[] = [...(opts?.imagenes ?? []), ...subidas]
    // Te cambiaste de conversación antes de que saliera (15 dic 2026). Antes se cancelaba y el texto volvía a su caja
    // («envío el mensaje, me paso a otra conversación, vuelvo y no se envió»). Ahora sale en SU conversación por la cola
    // durable, sin pintar nada en la que tienes abierta; solo los comandos esperan en su caja.
    const seMovio = () => !desdeCola && !!outgoingDraft && draftScope.current !== outgoingScope
    const salida = () => salidaDelEnvio({ seMovio: seMovio(), editando: false, desdeCola, esComando: msg.trim().startsWith('/') })
    const enSuConversacion = async (urls: string[]) => {
      vaciarCaja()
      const imageUrl = urls.length > 0 ? urls.join('\n') : undefined
      const { imagenes, documentos } = separarAdjuntos(imageUrl)
      const texto = msg.trim() || mensajePorDefecto(imagenes.length, documentos.length)
      const effort = inferEffort(decodeTextAttachments(texto).text)
      const sesion = activeSession ?? await history.createSession(textMessageTitle(texto)).catch(() => null)
      const r = sesion
        ? await enviarEnSegundoPlano(texto, { chatSessionId: sesion.id, account: activeSession?.account ?? outgoingScope.account, imageUrl, ...(effort && { effort }), createConversation: !activeSession || !!activeSession.pendingCreation })
        : { ok: false as const, motivo: tr('no se pudo crear la conversación') }
      if (!r.ok) {
        devolverBorrador(outgoingKey, outgoingDraft!)
        showChatError(tr('Tu mensaje no salió en la conversación desde donde lo enviaste ({motivo}); volvió a su caja.', { motivo: tr(r.motivo) }), 12000)
      } else if (activeSession && tituloVigente && !hasMoreHistory) {
        // Ya no está a la vista: el nombre del primer mensaje real se pone desde aquí.
        const nombre = tituloEnVivo(tituloVigente, [...messages, { role: 'user', content: texto, timestamp: new Date() }], Date.now())
        if (nombre) void titularTrasComando(activeSession.id, tituloVigente, nombre)
      }
    }
    if (fotos.length === 0 && seMovio()) {
      if (salida() === 'enviar-en-su-conversacion') await enSuConversacion(imageUrls)
      return // Un comando: el borrador sigue intacto en su caja.
    }
    if (fotos.length > 0) {
      vaciarCaja(); marcarEnvio()
      enviandoRef.current = true
      let subida
      try { subida = await subirImagenes(fotos) } finally { enviandoRef.current = false }
      if (subida.fallos.length > 0) {
        devolverBorrador(outgoingKey, outgoingDraft!)
        showChatError(mensajeFallosSubida(subida.fallos, fotos.length, subida.urls.length), 20000)
        return // Nunca se manda un set incompleto.
      }
      imageUrls = [...imageUrls, ...subida.urls]
      const trasSubir = salida()
      if (trasSubir === 'enviar-en-su-conversacion') { await enSuConversacion(imageUrls); return }
      if (trasSubir === 'devolver') { devolverBorrador(outgoingKey, outgoingDraft!); return } // La caja ya estaba vacía.
    }
    // Con Levy trabajando, o con la fila esperando su salida, todo entra a la fila
    // (en orden). Nunca interrumpe: detener es solo el botón con la caja vacía.
    // Se reevalúa aquí: durante la subida pudo arrancar un turno (la fila, otra pestaña).
    if (destino === 'fila' || (!desdeCola && (loading || ocupado()))) {
      // Con fotos (1 nov 2026, opción B): viaja al servidor en el acto con su id y sale solo al cerrar el turno, aunque
      // estés en otra conversación o con la app cerrada. En la caja queda su espejo editable. La fila del dispositivo
      // sigue para lo demás: sin red, comandos, mientras un envío aún despacha o detrás de una fila que ya espera.
      const conversacion = activeSession?.id
      if (!desdeCola && imageUrls.length > 0 && conversacion && !activeSession?.pendingCreation && isOnline() && !msg.trim().startsWith('/')
        && loading && !despachando && !cola.esperando() && filaServidorRef.current) {
        const id = crypto.randomUUID()
        cola.encolarServidor(id, msg, imageUrls)
        vaciarCaja(); marcarEnvio()
        filaServidorRef.current.registrar(conversacion, { id, texto: msg, imagenes: imageUrls })
        return
      }
      // Enter con Levy trabajando = el mensaje entra al turno EN CURSO (7 oct 2026, como Claude Code). La fila
      // del dispositivo queda para lo que no aplica: sin red, Codex, fotos, comandos o una fila que ya espera.
      if (puedeInyectar({ enLinea: isOnline(), motorCodex: !turnoInyectable(), conAdjuntos: imageUrls.length > 0, esComando: msg.trim().startsWith('/'),
        editando: false, turnoVivo: loading && !despachando, conversacion: activeSession?.id }) && !cola.esperando()) {
        vaciarCaja(); marcarEnvio()
        if (await inyectar(msg)) return
        // No entró (el turno terminó en ese instante, sin red, rechazo): a la fila, como antes. No se pierde.
      }
      cola.encolar(msg, imageUrls)
      vaciarCaja(); marcarEnvio()
      // Fila esperando y Levy libre: sale ya, con lo nuevo al final. El ref, no `loading`: tras subir fotos el
      // `loading` de este cierre es el del toque y el turno pudo terminar durante la subida (1 nov 2026).
      if (!ocupado()) soltarFilaRef.current()
      return
    }
    // /clear is handled locally — no need to round-trip to agent
    if (msg.trim() === '/clear') {
      handleNewChat()
      setInput('')
      setPaletteQuery(null)
      setPaletteSelectedIndex(0)
      return
    }
    // /model without args opens the picker
    if (msg.trim() === '/model') {
      setEnfoqueSelector('modelo')
      setInput('')
      setPaletteQuery(null)
      setPaletteSelectedIndex(0)
      return
    }
    // /effort without args opens the slider
    if (msg.trim() === '/effort') {
      setShowEffortSlider(true)
      setInput('')
      setPaletteQuery(null)
      setPaletteSelectedIndex(0)
      return
    }
    // Compactar es mantenimiento del hilo. Si estás leyendo, la línea fija
    // lleva el estado a la caja sin anclar el nuevo turno arriba de la pantalla.
    if (esCompacto(msg)) {
      pinSettleUntilRef.current = 0
      anchorPendingRef.current = false
      anchorActiveRef.current = false
      cuidarLectura(false)
    } else {
      isAtBottomRef.current = true
      setShowScrollBtn(false)
      anchorPendingRef.current = true
    }

    const imageUrl = imageUrls.length > 0 ? imageUrls.join('\n') : undefined
    const adjuntos = separarAdjuntos(imageUrl)
    const defaultMsg = mensajePorDefecto(adjuntos.imagenes.length, adjuntos.documentos.length)
    const finalMsg = msg.trim() || defaultMsg

    // Reset del composer ANTES de cualquier await — el tap debe sentirse
    // instantáneo: input limpio + burbuja pintada en el mismo tick (React
    // batchea estos sets con el paint de sendMessage). La fila sale sin tocar
    // lo que estés escribiendo en el composer.
    if (!desdeCola) {
      vaciarCaja(); marcarEnvio()
      setEnfoqueSelector(null)
      setShowEffortSlider(false)
    }

    // La sesión debe existir antes del FETCH (ClaudeClaw mapea SDK session →
    // chat session; sin id caería a la sesión global 'mc-web' y mezclaría
    // contexto), pero NO antes del PAINT: se crea en background y sendMessage
    // la resuelve justo antes de disparar el stream. Antes este await bloqueaba
    // la UI ~200-500ms sin feedback (la latencia que se sentía al enviar).
    const sessionPromise = activeSession?.id
      ? undefined
      : crearParaEnvio(textMessageTitle(finalMsg))

    const effort = inferEffort(decodeTextAttachments(finalMsg).text)
    sendMessage(finalMsg, {
      imageUrl,
      chatSessionId: activeSession?.id,
      createConversation: activeSession?.pendingCreation,
      ...(sessionPromise && { sessionPromise }),
      sdkSessionId: activeSession?.sdkSessionId,
      ...(effort && { effort }),
      // TEMPORAL: la cuenta de la conversación abierta (o del espacio activo si es
      // nueva). El store se mantiene sincronizado con la conversación abierta.
      account: activeSession?.account ?? account,
      // Enfoque del agente activo de Live (Levy/Trinity/Sensei): contexto por turno, mismo cerebro.
      ...(opts?.context && { context: opts.context }),
    })
    recordarUsoRef.current(activeSession?.account ?? account)
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return
    if (paletteQuery !== null) {
      const filtered = comandosFiltrados
      if (e.key === 'Escape') {
        setPaletteQuery(null)
        setPaletteSelectedIndex(0)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setPaletteSelectedIndex((i) => Math.max(0, i - 1))
        return
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setPaletteSelectedIndex((i) => Math.max(0, Math.min(filtered.length - 1, i + 1)))
        return
      }
      // Tab (o Enter) selecciona el comando resaltado — paridad con editores/CLIs.
      // Shift+Tab retrocede en la lista.
      if (e.key === 'Tab') {
        e.preventDefault()
        if (e.shiftKey) {
          setPaletteSelectedIndex((i) => Math.max(0, i - 1))
        } else {
          const cmd = filtered[paletteSelectedIndex] ?? filtered[0]
          if (cmd) handleCommandSelect(cmd.name)
        }
        return
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        const cmd = filtered[paletteSelectedIndex] ?? filtered[0]
        if (cmd) {
          e.preventDefault()
          handleCommandSelect(cmd.name)
          return
        }
        // Sin coincidencias: «/lo-que-sea» se envía tal cual como prompt al SDK.
        setPaletteQuery(null)
        setPaletteSelectedIndex(0)
      }
    }
    // ↑ con el composer vacío regresa el último mensaje de la fila para editarlo.
    if (e.key === 'ArrowUp' && !input && cola.items.length > 0) {
      e.preventDefault()
      editarDeFila()
      return
    }
    // ⌘↵ / Ctrl+↵ con el composer vacío acepta la opción recomendada de la caja de siguiente paso.
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !input.trim() && !loading && !historica) {
      const recomendada = recomendadaDe(cajaSiguiente)
      if (recomendada) {
        e.preventDefault()
        handleSend(recomendada.mensaje)
        return
      }
    }
    const isMobile = window.innerWidth < 768
    if (e.key === 'Enter' && !e.shiftKey && !isMobile) {
      e.preventDefault()
      handleSend()
    }
  }

  const handleInputChange = useCallback((val: string) => {
    setInput(val)
    // Auto-resize inline — avoids useEffect extra render cycle + double-paint
    const el = textareaRef.current
    if (el) {
      autoResizeTextarea()
      // Keep ghost overlay aligned with the textarea's internal scroll so the
      // caret line stays visible once the cap kicks in.
      if (overlayRef.current) overlayRef.current.scrollTop = el.scrollTop
    }
    // Palette updates are non-critical UI — defer to avoid blocking input responsiveness
    startTransition(() => {
      // «/» abre la paleta con cualquier nombre sin espacios; «@» (agentes) solo si es el primer carácter.
      // Un segundo «/» o «@» (rutas, correos) la cierra.
      const match = val.match(/^([/@])([^\s/@]*)$/)
      if (match) {
        setPaletteQuery(match[0])
        setPaletteSelectedIndex(0)
      } else {
        setPaletteQuery(null)
        setPaletteSelectedIndex(0)
      }
    })
  }, [autoResizeTextarea])

  const handleCommandSelect = (cmdName: string) => {
    if (cmdName === '/model') {
      setEnfoqueSelector('modelo')
      setPaletteQuery(null)
      setPaletteSelectedIndex(0)
      setInput('')
      return
    }
    if (cmdName === '/effort') {
      setShowEffortSlider(true)
      setPaletteQuery(null)
      setPaletteSelectedIndex(0)
      setInput('')
      return
    }
    setPaletteQuery(null)
    setPaletteSelectedIndex(0)
    const cmd = catalogoComandos.find((c) => c.name === cmdName)
    if (cmd && pideArgumentos(cmd)) {
      // Pide argumentos (skills, /goal, /loop, agentes...): se rellena el composer y Daniel termina la frase.
      const relleno = textoRelleno(cmd)
      handleInputChange(relleno)
      requestAnimationFrame(() => {
        const el = textareaRef.current
        if (!el) return
        el.focus()
        el.setSelectionRange(relleno.length, relleno.length)
      })
      return
    }
    // Sin argumentos: se envía de inmediato.
    setInput('')
    handleSend(cmdName)
  }

  // Overrides POR CONVERSACIÓN: un pick de modelo/esfuerzo hecho en un chat
  // NUEVO debe aterrizar en la conversación que está por nacer — sin sesión, el
  // daemon lo guardaría en el espacio global 'mc-web' y el primer mensaje real
  // (que sí crea sesión) no lo heredaría. Mismo patrón de pre-creación en
  // background que handleSend/handleVoiceNote.
  const ensureCommandSession = (title: string) =>
    activeSessionRef.current?.id  // ref, no state: en combos secuenciales el state aún es stale
      ? undefined
      : crearParaEnvio(title)

  // Contexto de ESTA conversación: el último turno terminado que lo trae (cambia con la conversación y
  // al terminar cada turno). Sin dato del motor, el indicador no aparece.
  // Leyendo una versión anterior, el indicador sigue diciendo lo que lleva el motor en la actual.
  const contextoConversacion = useMemo(() => loadingSession ? null : contextoDeConversacion(historica ? ordenarPorTurno(plegarInyectadas(messages)) : visibles), [historica, messages, visibles, loadingSession])

  const handleEffortStopSelect = async (stop: EffortStop) => {
    if (stop === currentEffort) { setShowEffortSlider(false); return }
    // Conversación ya creada: directo al daemon (2 oct 2026). Por el stream, un turno en curso descartaba
    // el cambio en silencio y el dial volvía atrás. Si falla, lanza y el dial sigue abierto con el error.
    const created = activeSessionRef.current
    if (created?.id && !created.pendingCreation) {
      await changeEffort(stop === 'ultracode-on' ? { ultracode: true } : stop === 'ultracode-off' ? { ultracode: false } : { effort: stop }, created.id)
      setShowEffortSlider(false)
      return
    }
    setShowEffortSlider(false)
    anchorPendingRef.current = true
    const command = stop === 'ultracode-off' ? '/ultracode off' : stop === 'ultracode-on' ? '/ultracode on' : `/effort ${stop}`
    const sessionPromise = ensureCommandSession(command)
    await sendMessage(command, { chatSessionId: activeSessionRef.current?.id,
      createConversation: activeSessionRef.current?.pendingCreation, ...(sessionPromise && { sessionPromise }) })
  }

  // El último comando de modelo en vuelo: el esfuerzo y la velocidad esperan a que el daemon lo aplique, porque se
  // validan contra el modelo de la conversación (un nivel de GPT-6.3 Astra no existe en el modelo anterior).
  const modeloEnVueloRef = useRef<Promise<unknown>>(Promise.resolve())
  const enviarModelo = (modelValue: string) => {
    // Cambio mid-conversación (como Claude iOS): el daemon aplica el modelo al
    // próximo mensaje del mismo hilo — sin confirm() nativo.
    anchorPendingRef.current = true
    const sessionPromise = ensureCommandSession(`/model ${modelValue}`)
    const vuelo = sendMessage(`/model ${modelValue}`, { chatSessionId: activeSessionRef.current?.id,
      createConversation: activeSessionRef.current?.pendingCreation, ...(sessionPromise && { sessionPromise }) })
    modeloEnVueloRef.current = Promise.resolve(vuelo).catch(() => {})
  }

  // Selector al estilo T3 Code (11 dic 2026). Mismo proveedor: el modelo cambia dentro de la conversación. Otro
  // proveedor (otra cuenta u otro arnés): los hilos no se mueven entre transcripts, así que se abre una conversación
  // NUEVA en su espacio y el modelo elegido se aplica al nacer (el panel lo anuncia antes de elegir).
  const handleProveedorModelo = (p: Proveedor, m: ModeloProveedor) => {
    if (!m.espacio) return
    if (m.espacio === account) {
      // Un espacio de un solo modelo (OpenRouter, sin filtro) no tiene /model que mandar.
      if (p.cuenta === m.espacio && m.id !== currentModel) enviarModelo(m.id)
      return
    }
    modeloPendienteRef.current = p.cuenta === m.espacio ? { espacio: m.espacio, modelo: m.id } : null
    setAccount(toChatAccount(m.espacio))
    void handleNewChat({ conservarCuenta: true })
  }
  useEffect(() => {
    const pendiente = modeloPendienteRef.current
    if (!pendiente || pendiente.espacio !== account) return
    modeloPendienteRef.current = null
    enviarModelo(pendiente.modelo)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account])

  const handleEsfuerzoSelector = async (nivel: string) => {
    await modeloEnVueloRef.current
    await handleEffortStopSelect(nivel as EffortStop).catch((e: unknown) => setChatError(e instanceof Error ? e.message : tr('No se pudo cambiar el esfuerzo.')))
  }
  const handleVelocidadSelector = async (rapido: boolean) => {
    await modeloEnVueloRef.current
    const created = activeSessionRef.current
    if (created?.id && !created.pendingCreation) {
      await changeEffort({ fast: rapido }, created.id).catch((e: unknown) => setChatError(e instanceof Error ? e.message : tr('No se pudo cambiar la velocidad.')))
      return
    }
    anchorPendingRef.current = true
    const command = `/fast ${rapido ? 'on' : 'off'}`
    const sessionPromise = ensureCommandSession(command)
    await sendMessage(command, { chatSessionId: activeSessionRef.current?.id,
      createConversation: activeSessionRef.current?.pendingCreation, ...(sessionPromise && { sessionPromise }) })
  }

  const handleVoiceNote = useCallback((transcription: string, audioUrl: string) => {
    // En una versión anterior no se envía: lo dictado queda en la caja.
    if (versionesRef.current.historica) { redactarRef.current(transcription); return }
    // Si al terminar de dictar Levy ya trabaja (salió la fila, otra pestaña), la nota
    // entra a la fila como texto: sendMessage la descartaría en silencio.
    if (ocupado() || enviandoRef.current || cola.esperando()) {
      const nota = `[Nota de voz]: ${transcription}`
      // Igual que el texto: con un turno de Claude vivo, la nota entra a ese turno; si no aplica, a la fila.
      if (!enviandoRef.current && !cola.esperando() && turnoInyectable() && isOnline()) {
        marcarEnvioRef.current()
        void inyectar(nota).then(entro => { if (!entro) { cola.encolar(nota); if (!ocupado()) soltarFilaRef.current() } })
        return
      }
      cola.encolar(nota); marcarEnvioRef.current(); if (!ocupado()) soltarFilaRef.current(); return }
    isAtBottomRef.current = true
    setShowScrollBtn(false)
    anchorPendingRef.current = true
    // Mismo patrón que handleSend: sin sesión activa, crearla en background —
    // antes una nota de voz en conversación nueva caía a la sesión global 'mc-web'.
    const sessionPromise = activeSession?.id
      ? undefined
      : crearParaEnvio(transcription.slice(0, 80) || tr('Nota de voz'))
    sendMessage(`[Nota de voz]: ${transcription}`, {
      audioUrl,
      chatSessionId: activeSession?.id,
      createConversation: activeSession?.pendingCreation,
      ...(sessionPromise && { sessionPromise }),
      account: activeSession?.account ?? account,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sendMessage, activeSession?.id, inyectar, turnoInyectable])
  // Edición cliente (21 oct 2026): el dictado solo transcribe (no sube audio); sin texto no se manda nada.
  const llaveVoz = useLlaveVoz(EDICION_CLIENTE)
  // Ajustes › Mejoras › «Micrófono y + mientras trabaja»: apagada, el mic y el «+» esperan a que termine (como antes).
  const telefono = useIsMobile()
  const [explorando, setExplorando] = useState(false)
  useLayoutEffect(autoResizeTextarea, [explorando, autoResizeTextarea])
  const [dictando, setDictando] = useState(false)
  // Al volver de una vista con texto escrito, la grabación conserva el mismo nodo hasta terminar.
  const micConTurno = useMejora('mic-con-turno') || explorando || dictando
  const notaVozCliente = useCallback((texto: string, audioUrl: string) => { if (texto.trim()) handleVoiceNote(texto, audioUrl) }, [handleVoiceNote])
  const irAjustesVoz = useCallback(() => {
    try { sessionStorage.setItem(MARCA_DESDE_MIC, '1') } catch { /* sin storage */ }
    useAjustes.getState().abrir('voz')
  }, [])

  // ESC behavior:
  //   - Durante streaming NO hace nada (1 oct 2026): detener es solo el botón, con la caja vacía.
  //   - Corrigiendo un mensaje: Esc cancela la corrección.
  //   - Doble ESC sin streaming (<400ms entre presses): abre la corrección del último mensaje a la vista. Hasta el
  //     22 dic 2026 borraba el último turno del historial y de la base; ya no borra nada. Leyendo otra versión, nada.
  const lastEscPressRef = useRef<number>(0)
  const ESC_DOUBLE_TAP_MS = 400

  const editarUltimoRef = useRef<() => void>(() => {})
  editarUltimoRef.current = () => {
    const ultimo = historica ? null : ultimoEditable(visibles)
    if (ultimo) abrirEdicion(ultimo)
  }

  // Track palette open state via ref para evitar re-mount del listener cuando paletteQuery cambia
  // (cada keystroke en el palette muta state). El listener no necesita re-registrarse para leer el ref.
  const paletteOpenRef = useRef(false)
  useEffect(() => { paletteOpenRef.current = paletteQuery !== null }, [paletteQuery])
  useEffect(() => {
    const handler = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return

      // Si el palette de slash commands esta abierto, su propio handleKeyDown se encarga de cerrarlo.
      // No queremos que el global handler marque timestamp ni haga rewind — falsos positivos garantizados.
      if (paletteOpenRef.current) return

      if (loading) {
        // Esc ya NO detiene a Levy (bug 1 oct 09:32): un Esc para cerrar otra cosa
        // interrumpía el turno y devolvía el texto a la caja; el reenvío lo duplicaba.
        // Detener es solo el botón, con la caja vacía.
        lastEscPressRef.current = 0  // reset, no encadenar con doble-ESC fantasma
        return
      }

      if (editandoRef.current) {
        e.preventDefault()
        lastEscPressRef.current = 0
        cancelarEdicion()
        return
      }

      // Sin streaming: detectar doble-tap para corregir el último mensaje
      const now = Date.now()
      const elapsed = now - lastEscPressRef.current
      if (elapsed < ESC_DOUBLE_TAP_MS) {
        e.preventDefault()
        lastEscPressRef.current = 0
        editarUltimoRef.current()
      } else {
        // Primer ESC: marcar timestamp, esperar segundo
        lastEscPressRef.current = now
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [loading, cancelarEdicion])  // sin editarUltimoRef ni paletteQuery en deps (ref pattern)

  // La preferencia de modelo de las conversaciones nuevas (Configuración → Modelo) se lee una vez.
  useEffect(() => { void usePreferenciaMotor.getState().cargar(); void useCatalogoModelos.getState().cargar(); void useProveedores.getState().cargar() }, [])

  // 3 oct 2026: al abrir sin conversación, el espacio guardado en este equipo (localStorage) no manda: manda el
  // último modelo usado (servidor, igual en todos los dispositivos) y, si está apagado, el primero encendido.
  const catalogoModelos = useCatalogoModelos((s) => s.catalogo)
  const preferenciaUso = usePreferenciaMotor((s) => s.preferencia)
  const estadoPreferencia = usePreferenciaMotor((s) => s.estado)
  const proveedores = useProveedores((s) => s.proveedores)
  const estadoProveedores = useProveedores((s) => s.estado)
  const inicioAplicado = useRef(false)
  useEffect(() => {
    if (inicioAplicado.current || !catalogoModelos || estadoPreferencia === 'cargando' || estadoProveedores === 'cargando') return
    if (activeSession || messages.length > 0) { inicioAplicado.current = true; return }
    inicioAplicado.current = true
    const recordado = espacioDeInicio(proveedores, preferenciaUso)
    if (recordado) { if (recordado !== account) setAccount(toChatAccount(recordado)); return }
    const inicio = inicioDeChatNuevo(catalogoModelos, preferenciaUso)
    if (inicio.cuenta && inicio.cuenta !== account) {
      setAccount(toChatAccount(inicio.cuenta))
    } else if (!inicio.cuenta && !espacioVigente(catalogoModelos, account)) setAccount('default')
  }, [catalogoModelos, preferenciaUso, estadoPreferencia, proveedores, estadoProveedores, activeSession, messages.length, account, setAccount])

  // El nombre y el esfuerzo salen del catálogo vivo. El proveedor queda en el título y la etiqueta accesible.
  const proveedorActivo = useMemo(() => proveedorDelEspacio(proveedores ?? [], account), [proveedores, account])
  const textoChip = useMemo(() => {
    const vivo = modeloDelEspacio(proveedorActivo, account, currentModel)
    const modelo = account === 'abliterated' ? 'DeepSeek V4.1 Flash 1214 Uncensored · sin filtro' : vivo?.nombre ?? modelDisplayName(currentModel) ?? tr('Modelo')
    const esfuerzo = account === 'abliterated' ? null : currentEffort ? `${effortLabel(currentEffort)}${ultracode ? ' · Ultracode' : ''}${fast ? ' · ⚡' : ''}` : ultracode ? 'Ultracode' : null
    const proveedor = proveedorActivo ? nombreProveedor(proveedorActivo) : CHAT_TABS.find(t => t.id === account)?.label ?? account
    return { modelo, esfuerzo, completo: [proveedor, modelo, esfuerzo].filter(Boolean).join(' · ') }
  }, [proveedorActivo, account, currentModel, currentEffort, ultracode, fast])

  // ⌘⇧M abre el selector y ⌘⇧E lo abre en los niveles de esfuerzo (atajos de T3 Code).
  useEffect(() => {
    const tecla = (e: globalThis.KeyboardEvent) => {
      if (!(MAC_TECLADO ? e.metaKey : e.ctrlKey) || !e.shiftKey || e.altKey || e.repeat) return
      if (e.code !== 'KeyM' && e.code !== 'KeyE') return
      e.preventDefault()
      if (e.code === 'KeyE') { setEnfoqueSelector('esfuerzo'); return }
      setEnfoqueSelector(v => v === 'modelo' ? null : 'modelo')
    }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [])

  // Último uso: cada mensaje enviado recuerda motor, modelo y esfuerzo en el servidor (mismo almacén que
  // Configuración → Modelo), para que el chat nuevo en cualquier dispositivo nazca igual.
  const ultimoUsoGuardado = useRef('')

  const recordarUso = useCallback((cuenta: string) => {
    // Sin filtro nunca se recuerda: una conversación nueva no nace en el modelo abliterated (3 nov 2026).
    if (cuenta === 'abliterated') return
    // El modelo se recuerda en todo espacio con varios modelos (Claude y, desde el 11 dic 2026, ChatGPT).
    const claude = esEspacioClaude(cuenta) || recuerdaModelo(useProveedores.getState().proveedores, cuenta)
    const uso = { motor: cuenta, modelo: claude ? (currentModel ?? null) : null, esfuerzo: currentEffort ?? null }
    const clave = JSON.stringify(uso)
    if (clave === ultimoUsoGuardado.current) return
    ultimoUsoGuardado.current = clave
    const guardar = usePreferenciaMotor.getState().guardar
    void guardar(uso).catch(() => guardar({ motor: cuenta, modelo: null, esfuerzo: null }).catch(() => { ultimoUsoGuardado.current = '' }))
  }, [currentModel, currentEffort])
  recordarUsoRef.current = recordarUso

  // Listen for new-chat event from mobile Header
  useEffect(() => {
    const handler = () => handleNewChat()
    window.addEventListener('openclaw:new-chat', handler)
    return () => window.removeEventListener('openclaw:new-chat', handler)
  }, [handleNewChat])

  // Header móvil: tap en "Levy / <modelo>" → abre el selector de modelos
  useEffect(() => {
    const handler = () => setEnfoqueSelector('modelo')
    window.addEventListener('openclaw:open-model-picker', handler)
    return () => window.removeEventListener('openclaw:open-model-picker', handler)
  }, [])

  // Listen for service worker messages — when user taps a push notification while
  // the app is already open on /chat, client.navigate() to the same route doesn't
  // remount the page, so the SW posts an explicit "open-chat-session" message.
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
    const handler = (event: MessageEvent) => {
      const data = event.data as { type?: string; sessionId?: string; messageId?: string } | null
      if (data?.type !== 'open-chat-session' || !data.sessionId) return
      // &msg= del push: anclar al inicio de ese mensaje al cargar la sesión
      if (data.messageId) scrollToMsgRef.current = data.messageId
      const target = history.sessions.find((s) => s.id === data.sessionId)
      if (target) void handleSelectSession(target)
      // La sesión puede no estar en la lista todavía (SDK llega en un 2º fetch,
      // o la lista está a medio cargar) — abrir directo por id, no morir en silencio.
      else void openSessionById(data.sessionId)
    }
    navigator.serviceWorker.addEventListener('message', handler)
    return () => navigator.serviceWorker.removeEventListener('message', handler)
  }, [history.sessions, handleSelectSession, openSessionById])

  // «Recientes» de la barra lateral (1 oct): publica la lista que ya cargó este panel
  // y abre la que Daniel elige ahí (mismo camino que el toque de un push).
  useLayoutEffect(() => {
    // Crons = transcripts del daemon, no conversaciones de Arbrain: no se publican (1 oct).
    if (showCronsTab) return
    useRecientesStore.getState().publicar(recientes(sesionesDeLista), activeSession?.id ?? null)
  }, [sesionesDeLista, activeSession?.id, showCronsTab])
  // Semáforo (1 oct): la conversación a la vista no puede quedarse «sin ver» (morada).
  // handleSelectSession ya la marca al abrirla desde la lista, pero NO los otros caminos de apertura
  // (enlace de un push, restaurar la pestaña) ni un turno que termina con ella abierta (otro
  // dispositivo, reenganche tras recargar). Una sola marca por (conversación, último mensaje).
  const vistaMarcadaRef = useRef('')
  useEffect(() => {
    const id = activeSession?.id
    if (!id || activeSession?.isSDKOnly || activeSession?.pendingCreation) return
    const marcar = () => {
      if (document.visibilityState !== 'visible') return
      const fila = history.sessions.find((s) => s.id === id)
      if (!fila || !hayNoVisto(fila)) return
      // «Marcar como no leído» sobre la conversación abierta (menú «⋯»): vale para ese último mensaje.
      if (fueAMano(id, fila.last_message_at)) return
      const clave = `${id}:${fila.last_message_at}`
      if (vistaMarcadaRef.current === clave) return
      vistaMarcadaRef.current = clave
      void history.markRead(id)
    }
    marcar()
    document.addEventListener('visibilitychange', marcar)
    return () => document.removeEventListener('visibilitychange', marcar)
  }, [history.sessions, history.markRead, activeSession?.id, activeSession?.isSDKOnly, activeSession?.pendingCreation])
  useEffect(() => {
    const handler = (e: Event) => {
      const id = (e as CustomEvent<string>).detail
      if (!id || id === activeSessionRef.current?.id) return
      const target = history.sessions.find((s) => s.id === id)
      if (target) void handleSelectSession(target)
      else void openSessionById(id)
    }
    window.addEventListener('openclaw:open-session', handler)
    return () => window.removeEventListener('openclaw:open-session', handler)
  }, [history.sessions, handleSelectSession, openSessionById])
  // Fijada/desfijada desde «Recientes» (1 oct): el PATCH ya se hizo allá; aquí solo se recarga la lista
  // del panel «Ver todas» para que la fijada suba sin esperar otro refresco.
  useEffect(() => {
    const handler = () => { void history.loadSessions({ silent: true }) }
    window.addEventListener('openclaw:session-pinned', handler)
    return () => window.removeEventListener('openclaw:session-pinned', handler)
  }, [history.loadSessions])

  // Menú «⋯» (1 oct): si la conversación abierta se elimina o se archiva (desde «Recientes» o «Ver todas»),
  // el panel no puede seguir mostrándola ni escribiéndole: se suelta y queda lista una conversación nueva.
  // No pasa por handleNewChat: ese guarda la vista de la que deja, y la quitada no debe quedar en el caché.
  useEffect(() => {
    const handler = (e: Event) => {
      const c = (e as CustomEvent<CambioSesion>).detail
      if (!c || c.tipo !== 'quitada' || c.id !== activeSessionRef.current?.id) return
      cambiarVista(null, false)
      dropChatView(c.id)
      scrollToMsgRef.current = null
      try { sessionStorage.removeItem('mc_activeChatSessionId') } catch { /* ignore */ }
      try { if (localStorage.getItem('mc_lastChatSessionId') === c.id) localStorage.removeItem('mc_lastChatSessionId') } catch { /* ignore */ }
    }
    window.addEventListener(EVENTO_CAMBIO_SESION, handler)
    return () => window.removeEventListener(EVENTO_CAMBIO_SESION, handler)
  }, [cambiarVista])

  // Realtime subscription: listen for new chat_messages on the active session
  useEffect(() => {
    if (!activeSession?.id) return
    const supabase = createClient()
    const channel = supabase
      .channel(`chat_messages:${activeSession.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'chat_messages',
          filter: `session_id=eq.${activeSession.id}`,
        },
        (payload) => {
          if (activeSessionRef.current?.id !== activeSession.id || payload.new.session_id !== activeSession.id) return
          const row = payload.new as {
            id: string
            role: 'user' | 'assistant'
            content: string
            created_at: string
            audio_url?: string | null
            image_url?: string | null
            metadata?: { source?: string; jobId?: string; jobLabel?: string } | null
          }
          console.log('[realtime] Message received from Supabase:', {
            role: row.role,
            hasContent: !!row.content,
            contentPreview: row.content?.substring(0, 30),
            hasAudio: !!row.audio_url,
            hasImage: !!row.image_url,
            imageUrlPreview: row.image_url?.substring(0, 50),
          })
          appendMessage({
            id: row.id,
            role: row.role,
            content: row.content,
            timestamp: new Date(row.created_at),
            audioUrl: row.audio_url ?? undefined,
            imageUrl: row.image_url ?? undefined,
            metadata: row.metadata ?? undefined,
          })
        },
      )
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [activeSession?.id, appendMessage])


  // Retry estable para burbujas de error: handleSend se re-crea cada render,
  // pero messagesList solo recomputa con [messages] — el ref evita closures stale.
  const handleSendRef = useRef<(text?: string, opts?: { desdeCola?: boolean; imagenes?: string[]; context?: string }) => void>(() => {})
  handleSendRef.current = handleSend

  // La meta (`/goal`) de la conversación (27 oct 2026, Goal UX). El hilo dice qué meta hay (turnos con `meta` y comandos
  // `/goal`); el daemon dice si Daniel la pausó. Claude: pausar/reanudar van directo al daemon (frenan aun con el turno
  // vivo) y quitar además manda `/goal clear` al CLI por la fila. Codex: sus comandos nativos de siempre.
  const metaClaude = !account || account === 'default' || account === 'bro'
  const sesionMeta = activeSession && !activeSession.pendingCreation ? activeSession.id : null
  const [metaServidor, setMetaServidor] = useState<{ sesion: string; estado: EstadoMeta; condicion?: string } | null>(null)
  const [metaAccionando, setMetaAccionando] = useState(false)
  const turnoEnCursoMeta = loading || despachando
  useEffect(() => {
    if (!sesionMeta || !metaClaude || turnoEnCursoMeta) return
    let vivo = true
    fetch(`/api/chat/meta?${new URLSearchParams({ session: sesionMeta, account: account ?? 'default' })}`)
      .then(r => r.ok ? r.json() : null)
      .then((d: { meta?: { estado?: EstadoMeta; condicion?: string } | null } | null) => {
        if (!vivo) return
        setMetaServidor(d?.meta?.estado === 'pausada' ? { sesion: sesionMeta, estado: 'pausada', condicion: d.meta.condicion } : null)
      }).catch(() => {})
    return () => { vivo = false }
  }, [sesionMeta, metaClaude, account, turnoEnCursoMeta, messages.length])
  const metaDelHilo = useMemo(() => metaVigente(messages, metaServidor?.sesion === sesionMeta ? metaServidor : null), [messages, metaServidor, sesionMeta])
  const accionMeta = async (accion: 'pausar' | 'reanudar' | 'quitar') => {
    if (!sesionMeta) return
    if (!metaClaude) { handleSendRef.current(accion === 'pausar' ? '/goal pause' : accion === 'reanudar' ? '/goal resume' : '/goal clear'); return }
    setMetaAccionando(true)
    try {
      const r = await fetch('/api/chat/meta', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session: sesionMeta, account: account ?? 'default', accion }) })
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || tr('No se pudo cambiar la meta.'))
      if (accion === 'quitar') {
        setMetaServidor({ sesion: sesionMeta, estado: 'quitada' })
        // El CLI es el dueño de la meta: `/goal clear` la borra de verdad. Con Levy trabajando entra a la fila y sale al terminar.
        handleSendRef.current('/goal clear')
      } else setMetaServidor(accion === 'pausar' ? { sesion: sesionMeta, estado: 'pausada' } : null)
    } catch (e) { showChatError(e instanceof Error ? tr(e.message) : tr('No se pudo cambiar la meta.')) }
    finally { setMetaAccionando(false) }
  }

  // La fila sale sola cuando el turno termina, siempre (ver lib/fila-salida): por el borde visto aquí o, si
  // terminó contigo en otra conversación, al volver, tras confirmar con el servidor que no hay turno vivo.
  // No sale si tú detuviste a Levy o el turno falló (queda en pausa, a la vista). Si no puede salir, reintenta y
  // lo dice; al tope queda en pausa y avisa. Un borrador que sale por la cola (conversación recién creada)
  // también es turno en curso aunque `loading` ya se soltó.
  const turnoEnCurso = loading || despachando
  useSyncExternalStore(suscribirTurnosActivos, versionTurnosActivos, versionTurnosActivos)
  const ultimoMensaje = messages[messages.length - 1]
  const estadoJournal = activeSession ? turnosActivos()?.get(activeSession.id) : undefined
  const reenganchando = turnoSinEnganchar({ estado: estadoJournal, siguiendo: turnoEnCurso, ultimo: ultimoMensaje })
  const hayDelDispositivo = cola.items.some(x => !x.servidor)
  // Solo se toma la fila cuando el envío es posible: si el chat volvió a ocuparse o el
  // borrador aún no carga, handleSend saldría sin enviar y la fila ya estaría vacía.
  const puedeEnviarRef = useRef(false)
  puedeEnviarRef.current = !turnoEnCurso && composerDraft.ready
  const colaRef = useRef(cola)
  colaRef.current = cola
  const [salida, setSalida] = useState<{ estado: EstadoSalida; intento: number }>({ estado: 'quieta', intento: 0 })
  if (!salidaRef.current) {
    salidaRef.current = new SalidaDeFila({
      reloj: { ahora: () => Date.now(), programar: (fn, ms) => window.setTimeout(fn, ms), cancelar: h => window.clearTimeout(h as number) },
      soltar: ({ forzar }) => {
        const c = colaRef.current
        if (!c.hay()) return 'vacia'
        if (!forzar && c.estaPausada()) return 'pausada'
        if (!puedeEnviarRef.current || ocupado() || enviandoRef.current) return 'ocupado'
        const fila = c.tomarTodo(); if (!fila) return 'vacia'
        handleSendRef.current?.(fila.texto, { desdeCola: true, imagenes: fila.imagenes })
        return 'salio'
      },
      pausar: () => colaRef.current.pausar(),
      turnoVivo: turnoVivoEnServidor,
      alCambiar: (estado, intento) => setSalida({ estado, intento }),
      alAtorarse: () => {
        console.warn('[chat/fila] no pudo salir sola tras reintentar; queda en pausa')
        showChatError(tr('La fila no pudo salir sola y quedó en pausa arriba de la caja. Toca «Enviar» para mandarla.'), 12000)
      },
    })
  }
  soltarFilaRef.current = () => salidaRef.current?.soltarAhora()
  const [estadosServidor, setEstadosServidor] = useState<ReadonlyMap<string, EstadoItemServidor>>(() => new Map())
  const enviarAFilaServidorRef = useRef(enviarAFilaServidor)
  enviarAFilaServidorRef.current = enviarAFilaServidor
  if (!filaServidorRef.current) {
    filaServidorRef.current = new FilaServidor({
      reloj: { ahora: () => Date.now(), programar: (fn, ms) => window.setTimeout(fn, ms), cancelar: h => window.clearTimeout(h as number) },
      enviar: (conversacion, item) => enviarAFilaServidorRef.current(conversacion, { id: item.id, ...cuerpoDelPendiente(item) }),
      // Ya es su turno: sale de la caja y el chat vivo lo pinta con sus fotos.
      salio: id => colaRef.current.quitar(id),
      devolver: (id, motivo) => {
        colaRef.current.delServidorAlDispositivo(id)
        if (motivo === 'rechazado') showChatError(tr('El mensaje con fotos no pudo quedar en el servidor: está en pausa arriba de la caja. Toca «Enviar» para mandarlo.'), 12000)
      },
      alCambiar: estados => setEstadosServidor(estados),
    })
  }
  const ultimoDelHilo = messages[messages.length - 1]
  const turnoTerminoMal = !!ultimoDelHilo?.error || (ultimoDelHilo?.role === 'assistant' && ultimoDelHilo.terminalStatus === 'failed')
  useEffect(() => {
    salidaRef.current?.observar({
      conversacion: activeSession?.id ?? null, hay: hayDelDispositivo, pausada: cola.pausada, turnoEnCurso,
      ocupado: ocupado() || enviandoRef.current, listo: composerDraft.ready && !loadingSession, terminoMal: turnoTerminoMal,
    })
  }, [activeSession?.id, hayDelDispositivo, cola.pausada, turnoEnCurso, composerDraft.ready, loadingSession, turnoTerminoMal, ocupado])
  useEffect(() => () => salidaRef.current?.detener(), [])
  const enServidor = useMemo(() => cola.items.filter(x => x.servidor).map(x => ({ id: x.id, texto: x.texto, imagenes: x.imagenes })), [cola.items])
  useEffect(() => {
    filaServidorRef.current?.observar({ conversacion: activeSession?.id ?? null, pendientes: enServidor, turnoEnCurso })
  }, [activeSession?.id, enServidor, turnoEnCurso])
  useEffect(() => () => filaServidorRef.current?.detener(), [])
  // Editar o quitar lo que espera en el servidor: primero se retira allá (solo si aún no salió). Si ya salió, no se toca.
  const retirarDelServidor = useCallback(async (id: string): Promise<boolean> => {
    const item = colaRef.current.items.find(x => x.id === id)
    if (!item?.servidor) return true
    const conversacion = activeSession?.id
    if (!conversacion) return false
    filaServidorRef.current?.olvidar(id)
    const r = await retirarDeFilaServidor(conversacion, id)
    if (r?.retirada) return true
    if (r && (r.estado === 'requeued' || r.estado === 'sent')) {
      colaRef.current.quitar(id)
      showChatError(tr('Ese mensaje ya salió hacia Levy; ya no se puede editar ni quitar.'), 8000)
      return false
    }
    // Sin respuesta del servidor: se queda donde estaba (y se sigue vigilando), nunca a medias.
    filaServidorRef.current?.observar({ conversacion, pendientes: colaRef.current.items.filter(x => x.servidor).map(x => ({ id: x.id, texto: x.texto, imagenes: x.imagenes })), turnoEnCurso })
    showChatError(tr('No pude retirar ese mensaje del servidor. Sigue en la fila; inténtalo de nuevo.'), 8000)
    return false
  }, [activeSession?.id, retirarDeFilaServidor, showChatError, turnoEnCurso])
  const quitarDeFila = useCallback((id: string) => {
    void retirarDelServidor(id).then(ok => { if (ok) colaRef.current.quitar(id) })
  }, [retirarDelServidor])

  const enviarFilaYa = useCallback(() => {
    const mandar = () => {
      if (loading) { salidaRef.current?.enviarYa(); pauseStreaming(); return }
      salidaRef.current?.soltarAhora({ forzar: true })
    }
    // «Enviar ya» manda TODO junto y ahora: lo que esperaba en el servidor se retira allá y vuelve al dispositivo
    // primero (lo que ya salió no se toca), así nunca sale dos veces.
    const delServidor = cola.items.filter(x => x.servidor)
    if (!delServidor.length) { mandar(); return }
    void Promise.all(delServidor.map(x => retirarDelServidor(x.id).then(ok => { if (ok) colaRef.current.delServidorAlDispositivo(x.id) }))).then(mandar)
  }, [cola.items, loading, pauseStreaming, retirarDelServidor])
  // El pendiente regresa ENTERO (texto y adjuntos, en su orden) en un solo cambio del borrador, y sale de la fila
  // en el mismo tick: nunca queda medio mensaje arriba ni sale dos veces (12 oct 2026).
  const editarDeFila = useCallback((id?: string) => {
    if (!composerDraft.ready) return // Con el borrador aún cargando, escribir lo pisaría: la fila no se toca.
    const traer = (cual?: string) => {
      const item = colaRef.current.sacar(cual); if (!item) return
      composerDrafts.update(composerKeyRef.current, EMPTY_CHAT_DRAFT, cur => devolverAlComposer(cur, item))
      requestAnimationFrame(() => { const el = textareaRef.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length) } })
    }
    // Lo que espera en el servidor se retira allá primero: nunca sale allá Y vuelve a la caja.
    const objetivo = id ? cola.items.find(x => x.id === id) : cola.items.at(-1)
    if (objetivo?.servidor) { void retirarDelServidor(objetivo.id).then(ok => { if (ok) traer(objetivo.id) }); return }
    traer(id)
  }, [cola.items, composerDraft.ready, retirarDelServidor])
  // La Cabina: un botón dentro de una vista («Atiéndelo con Levy») envía su
  // pedido como mensaje del dueño, sin copiar y pegar.
  useEffect(() => {
    const enviar = (e: Event) => { const t = (e as CustomEvent<{ texto?: string }>).detail?.texto; if (t?.trim()) handleSendRef.current?.(t) }
    window.addEventListener('cabina:enviar', enviar)
    // El editor vive en otra ventana (19 nov 2026): su C llega por el canal de las ventanas y se envía igual.
    const finEditor = atenderEditor(t => { if (t.trim()) handleSendRef.current?.(t) })
    // Un pedido hecho desde el panel en otra página («Nuevo agente») espera aquí a que el chat abra.
    const pendiente = window.setTimeout(() => {
      let t: string | null = null
      try { t = sessionStorage.getItem('cabina:pendiente'); sessionStorage.removeItem('cabina:pendiente') } catch { /* sin almacenamiento */ }
      if (t?.trim()) handleSendRef.current?.(t)
    }, 900)
    return () => { window.removeEventListener('cabina:enviar', enviar); window.clearTimeout(pendiente); finEditor() }
  }, [])
  // «Corregir esto» de la vista Memoria (4 oct 2026): deja la cita en la caja SIN enviar; Daniel termina la frase.
  const redactarRef = useRef<(t: string) => void>(() => {})
  redactarRef.current = (t: string) => {
    const actual = composerDraft.value.input
    setInput(actual.trim() ? `${actual}\n\n${t}` : t)
    requestAnimationFrame(() => { const el = textareaRef.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length) } })
  }
  useEffect(() => {
    const redactar = (e: Event) => { const t = (e as CustomEvent<{ texto?: string }>).detail?.texto; if (t?.trim()) redactarRef.current(t) }
    window.addEventListener('cabina:redactar', redactar)
    const pendiente = window.setTimeout(() => {
      let t: string | null = null
      try { t = sessionStorage.getItem('cabina:redactar'); sessionStorage.removeItem('cabina:redactar') } catch { /* sin almacenamiento */ }
      if (t?.trim()) redactarRef.current(t)
    }, 900)
    return () => { window.removeEventListener('cabina:redactar', redactar); window.clearTimeout(pendiente) }
  }, [])
  // Nota de voz como borrador: al detener la grabación, lo dictado queda en la caja (junto a lo escrito, fotos y
  // archivos) y se manda con Enviar. Enviar al detener es opcional (Ajustes › Voz) y viene apagado. Igual en
  // computadora y teléfono: es el mismo compositor.
  // Detrás de Ajustes › Mejoras › «Nota de voz como borrador»: apagada, la nota se envía al detenerla (como antes).
  const notaBorrador = useMejora('nota-borrador')
  const [enviarVozAlDetener, setEnviarVozAlDetener] = useState(false)
  const enviaVoz = !notaBorrador || enviarVozAlDetener
  useEffect(() => {
    const leer = () => setEnviarVozAlDetener(leerEnviarAlDetener())
    leer()
    window.addEventListener(EVENTO_ENVIAR_AL_DETENER, leer)
    window.addEventListener('storage', leer)
    return () => { window.removeEventListener(EVENTO_ENVIAR_AL_DETENER, leer); window.removeEventListener('storage', leer) }
  }, [])
  // Ref a la caja de hoy: si escribes mientras se transcribe, lo dictado se suma a lo último escrito (no a lo de antes).
  const notaVozABorradorRef = useRef<(t: string) => void>(() => {})
  notaVozABorradorRef.current = (texto: string) => {
    if (!texto.trim()) return
    setInput(unirAlBorrador(composerDraft.value.input, texto))
    requestAnimationFrame(() => { const el = textareaRef.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length) } })
  }
  const recibirNotaVoz = useCallback((texto: string, audioUrl: string) => {
    if (!enviaVoz) { notaVozABorradorRef.current(texto); return }
    if (EDICION_CLIENTE) notaVozCliente(texto, audioUrl); else handleVoiceNote(texto, audioUrl)
  }, [enviaVoz, notaVozCliente, handleVoiceNote])
  const onRetryCb = useCallback((text: string) => { handleSendRef.current?.(text) }, [])

  // Memoize message list — prevents re-creating/diffing JSX on every keystroke
  const messagesList = useMemo(() => {
    const items: React.ReactNode[] = []
    let prevDate: string | null = null
    let prevRole: string | null = null
    const now = Date.now()
    const fechasVistas = new Map<string, number>()

    // Orden por TURNO, no por llegada (1 oct 2026): cada turno se ubica por cuándo EMPEZÓ, el user antes
    // que su respuesta, y el turno que transmite siempre al final. Un mensaje re-insertado por realtime, o un
    // par que el webhook guardó al terminar, ya no se cuela después del turno siguiente (lib/orden-turnos).
    // Filas de Daniel que entraron a mitad de un turno se pintan dentro de su actividad (lib/inyecciones).
    const ordered = hiloLimpio(visibles)
    const conMenu = !!activeSession && tieneMenu(activeSession)

    for (let i = 0; i < ordered.length; i++) {
      const msg = ordered[i]
      const msgDate = msg.timestamp.toDateString()
      if (msgDate !== prevDate) {
        // Con el orden por turno una fecha puede reaparecer (turno que cruza medianoche): key única, estable.
        const veces = fechasVistas.get(msgDate) ?? 0
        fechasVistas.set(msgDate, veces + 1)
        items.push(<DateSeparator key={veces ? `date-${msgDate}-${veces}` : `date-${msgDate}`} date={msg.timestamp} />)
        prevDate = msgDate
        prevRole = null // tras un separador de fecha, el avatar reaparece
      }
      // Ritmo vertical por hablante: racha del mismo rol = gap corto; cambio de
      // rol = gap amplio (jerarquía de turnos tipo Claude). Entrada animada solo
      // para mensajes recién llegados (timestamp fresco) — cargar una sesión
      // vieja NO dispara 60 animaciones.
      const sameRole = prevRole === msg.role
      const isFresh = now - msg.timestamp.getTime() < 3000 && !msg.compact && !msg.solicitaCompacto
        && !(msg.role === 'user' && esCompacto(msg.content))
      const previo = ordered[i - 1]
      const retryText = !historica && msg.role === 'assistant' && (msg.error || cierreDelTurno(msg) === 'fallo') && previo?.role === 'user'
        && (previo.metadata as { source?: string } | undefined)?.source !== 'cron'
        ? previo.content
        : undefined
      const reintentar = previo && editaA(previo) ? () => reintentarCorreccionRef.current(previo) : onRetryCb
      const deVersion = versiones.get(msg.metadata?.turnId ?? '')
      const version = deVersion && deVersion.ids.length > 1 ? { indice: deVersion.indice, total: deVersion.ids.length, raiz: deVersion.raiz, onIr: irAVersion } : undefined
      const editor = msg.role === 'user' && editandoClave === claveDeEdicion(msg) && !historica
        ? <EditorMensaje borrador={claveEdicion} original={msg.content} trabajando={loading || despachando} fase={faseEdicion}
            error={errorEdicion ?? (seExtravio ? tr('No encontré este cambio en la conversación. Revísalo antes de guardarlo otra vez.') : null)}
            onGuardar={() => void guardarEdicionRef.current()} onCancelar={cancelarEdicion} />
        : undefined
      // Render diferido (LazyMessage): solo la COLA de la conversación paga el
      // parseo markdown/highlight al abrir — el resto se materializa al
      // acercarse por scroll. La cola es generosa (12) para cubrir el viewport
      // inicial + el arranque del scroll sin placeholder visible.
      const eager = msg.role === 'user' || i >= ordered.length - 12
      const bubble = (
        <MessageBubble
          msg={msg}
          leyendoDesde={tramoLeido?.id === msg.id ? tramoLeido.desde : undefined}
          isFresh={isFresh}
          onAnswerQuestion={answerQuestion}
          retryText={retryText}
          onRetry={retryText ? reintentar : undefined}
          onEdit={!historica && !activeSession?.isSDKOnly && esEditable(msg) ? abrirEdicion : undefined}
          editor={editor}
          version={version}
          onCrearConversacion={conMenu && msg.role === 'assistant' && !msg.streaming ? crearConversacion : undefined}
          connection={msg.streaming ? connection : undefined}
          conversacion={activeSession?.id ?? null}
        />
      )
      items.push(
        <div
          // Entre versiones el mensaje es el mismo nodo: el foco del teclado sigue en ‹ ›.
          key={msg.role === 'user' && version ? `v:${version.raiz}` : msg.id}
          data-msg-id={msg.id}
          data-msg-role={msg.role}
          data-msg-streaming={msg.streaming || undefined}
          className={`${items.length === 0 ? '' : sameRole ? 'mt-1.5' : 'mt-3'} rounded-2xl transition-colors duration-700 ${highlightMsgId === msg.id ? 'bg-brand/[0.08] ring-1 ring-inset ring-brand/30' : ''}`}
        >
          <LazyMessage text={msg} eager={eager}>{bubble}</LazyMessage>
        </div>
      )
      prevRole = msg.role
    }
    return items
  }, [visibles, versiones, historica, tramoLeido, answerQuestion, onRetryCb, highlightMsgId, abrirEdicion, cancelarEdicion, crearConversacion, irAVersion, connection, activeSession,
    editandoClave, claveEdicion, faseEdicion, errorEdicion, seExtravio, loading, despachando])
  // Los mensajes que ya se pintaron dejan de costar layout mientras están lejos de la pantalla (useFueraDeVista).
  useFueraDeVista(messagesContentRef, messagesList)
  // Vigía del hilo (12 oct 2026, ver lib/hilo-vigia.ts): al abrir o restaurar una conversación, si a los 1.5 s hay
  // mensajes y ninguno se ve (scroll en un hueco o todos saltados por content-visibility), se cura y se registra.
  const hayMensajes = messages.length > 0
  const sesionVigilada = activeSession?.id ?? null
  useEffect(() => {
    if (!hayMensajes || loadingSession) return
    let vivo = true
    const revisar = async () => {
      const el = messagesContainerRef.current, contenido = messagesContentRef.current
      if (!el || !contenido || el.clientHeight < 40) return
      const antes = medirHilo(el, contenido)
      if (!antes.vacio) return
      curarHilo(el, contenido)
      isAtBottomRef.current = true
      setShowScrollBtn(false)
      await despuesDePintar()
      if (!vivo || !messagesContainerRef.current || !messagesContentRef.current) return
      // Verificar: la cura solo cuenta si ahora se ve un mensaje. Si no, un segundo intento y el reporte honesto.
      let despues = medirHilo(el, contenido)
      if (despues.vacio) { curarHilo(el, contenido); await despuesDePintar(); if (!vivo) return; despues = medirHilo(el, contenido) }
      reportarHilo({
        tipo: 'vacio', mensaje: 'hilo vacío a la vista tras abrir la conversación', sesion: sesionVigilada,
        detalle: { ...antes.detalle, curado: !despues.vacio, despues: despues.detalle },
      })
    }
    // A los 1.5 s de abrir y otra vez a los 6 s: el hueco también nace cuando llega el markdown o termina un turno.
    const t1 = window.setTimeout(revisar, 1500), t2 = window.setTimeout(revisar, 6000)
    return () => { vivo = false; clearTimeout(t1); clearTimeout(t2) }
  }, [sesionVigilada, hayMensajes, loadingSession])
  // Detector de la rueda que no mueve el hilo (19 oct 2026, lib/rueda-vigia.ts): solo telemetría, escuchas pasivas.
  // Si un gesto sobre el hilo no lo movió sin estar en el borde, deja un registro con el estado del pin y del turno.
  useEffect(() => vigilarRueda(
    () => messagesContainerRef.current,
    () => {
      const ahora = Date.now(), candado = anchorLockRef.current
      return {
        cargando: chatLoadingRef.current, alFondo: isAtBottomRef.current,
        asentandoMs: Math.max(0, pinSettleUntilRef.current - ahora),
        candadoAnclaMs: candado ? Math.max(0, candado.until - ahora) : null,
        anclaTurno: anchorActiveRef.current, anclaPendiente: anchorPendingRef.current,
        restaurarPendiente: restoreScrollRef.current != null, pinPendiente: pinToBottomRef.current,
        anteponiendo: prependAnchorRef.current != null, cargandoAnteriores: loadingOlderRef.current,
      }
    },
    () => activeSessionRef.current?.id ?? null,
  ), [])

  // El micrófono del redactor: con la mejora va siempre, primero; apagada, solo cuando no hay detener ni enviar.
  const microfono = EDICION_CLIENTE && llaveVoz !== true ? (
    // Edición cliente sin llave de Groq (21 oct 2026): el micrófono lleva a Ajustes › Voz, que explica cómo
    // conseguirla gratis. Con la llave, el dictado de abajo transcribe en SU daemon.
    <button type="button" onClick={irAjustesVoz} disabled={loadingSession}
      aria-label={tr('Dictar: agrega tu llave de Groq (gratis) en Ajustes › Voz')}
      title={tr('Para dictar, agrega tu llave de Groq (gratis) en Ajustes › Voz')}
      className="shrink-0 w-11 h-11 md:w-[var(--tam-control)] md:h-[var(--tam-control)] rounded-xl flex items-center justify-center transition-all text-muted/80 hover:text-foreground/70 hover:bg-card-hover disabled:opacity-50">
      <Mic size={16} className="md:w-[15px] md:h-[15px]" />
    </button>
  ) : (
    <VoiceInput
      key="dictado"
      onEstado={estado => setDictando(estado === 'recording' || estado === 'processing')}
      onVoiceNote={recibirNotaVoz}
      disabled={loadingSession}
      soloTexto={EDICION_CLIENTE || !enviaVoz}
      enviaAlDetener={enviaVoz}
      onSinConfigurar={EDICION_CLIENTE ? irAjustesVoz : undefined}
      etiqueta={micConTurno && loading ? trMarca('Dictar: entra a la fila mientras Levy trabaja') : undefined}
      ligero
    />
  )

  // De la versión que se lee, su última respuesta terminada: hasta ahí llega la conversación nueva.
  const hastaHistorica = historica ? visibles.findLast(m => m.role === 'assistant' && !m.streaming && m.metadata?.turnId)?.metadata?.turnId : undefined
  const liveActions = useRef({ send: handleSend, interrupt: pauseStreaming, newChat: handleNewChat, answerQuestion })
  liveActions.current = { send: handleSend, interrupt: pauseStreaming, newChat: handleNewChat, answerQuestion }
  useEffect(() => {
    onLiveController?.({ owner: profile?.id ?? null, account, sessionId: activeSession?.id ?? null, messages, loading, model: currentModel,
      send: (text, opts) => { void liveActions.current.send(text, opts) }, backgroundBusy: !!messages.findLast(m => m.role === 'assistant')?.tasks?.some(t => t.status === 'running'), interrupt: () => { void liveActions.current.interrupt() }, newChat: () => liveActions.current.newChat(), answerQuestion: (id, answers) => liveActions.current.answerQuestion(id, answers) })
  }, [onLiveController, profile?.id, account, activeSession?.id, messages, loading, currentModel])

  return (
    <AudioProvider>
    <EspacioChat alExplorar={setExplorando} sesion={composerKey} hilo={messagesContainerRef}>
    <div className="flex h-full min-h-0 overflow-hidden relative bg-background/40">
      {/* Mobile overlay backdrop */}
      {chatSessionsPanelOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-10 md:hidden"
          onClick={closeChatSessionsPanel}
        />
      )}

      {/* Sessions sidebar — cerrado queda fuera de pantalla (transform/w-0) pero
          seguía en el árbol de accesibilidad; inert lo oculta también para
          iOS Speak Screen ("Abrir lector"). */}
      <div
        inert={!chatSessionsPanelOpen}
        aria-hidden={!chatSessionsPanelOpen}
        className={`
        ${chatSessionsPanelOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
        ${chatSessionsPanelOpen ? 'md:w-64' : 'md:w-0 md:overflow-hidden'}
        fixed md:relative z-20 md:z-0
        w-64 h-full
        bg-surface/95 md:bg-transparent backdrop-blur-xl
        transition-all duration-300 ease-in-out
      `}>
        <ChatSessions
          sessions={sesionesDeLista}
          loading={history.loading}
          error={history.loadError}
          activeId={activeSession?.id ?? null}
          crons={showCronsTab}
          onCrons={(v) => { if (v) handleTabChange('crons'); else setShowCronsTab(false) }}
          onSelect={(session) => { handleSelectSession(session); closeChatSessionsPanel() }}
          onNew={() => { handleNewChat(); closeChatSessionsPanel() }}
        />
      </div>

      {/* Chat area */}
      <div ref={chatAreaRef} className="chat-area flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden">
        {/* Cabecera del chat (1 oct, pedido del dueño): dos botones, nueva conversación y el
            panel a la derecha. Levy al centro abre Live y la actividad abre el Taller. El modelo se
            cambia en el composer. Solo escritorio: en el teléfono la pinta el Header global. `solo-escritorio` (8 nov 2026):
            un iPhone en horizontal mide ≥ 768 px de ancho y `md:flex` la prendía junto al Header global (cabecera doble);
            esa clase la apaga con el mismo criterio de «teléfono» que usa el shell (CONSULTA_TELEFONO). */}
        <div data-cabecera-chat data-tauri-drag-region={barraFundida ? '' : undefined} className="solo-escritorio titanium-header shrink-0 relative hidden md:flex items-center justify-end border-b border-border-subtle z-10">
          <div data-identidad-chat className="absolute left-1/2 -translate-x-1/2 flex w-max items-center gap-2.5 pointer-events-auto select-none">
            {/* 4 oct 2026, pedido del dueño: todo el bloque de Levy (foto + nombre) es un solo botón,
                hablar con Levy en persona (avatar 3D con voz, pestaña Live). La lista de conversaciones
                es la barra izquierda; cuenta y modelo viven en la píldora del composer. */}
            {EDICION_CLIENTE ? (
              <span data-identidad-cliente className="inline-flex min-w-0 items-center gap-2.5 py-1">
                <Retrato agente="levy" size={32} className="shrink-0 rounded-full" />
                <span className="truncate text-sm font-semibold text-foreground">Levy<CuentaChat /></span>
              </span>
            ) : <button
              onClick={() => window.dispatchEvent(new Event('openclaw:go-live'))}
              onPointerEnter={() => window.dispatchEvent(new Event('openclaw:prepare-live'))}
              onFocus={() => window.dispatchEvent(new Event('openclaw:prepare-live'))}
              onTouchStart={() => window.dispatchEvent(new Event('openclaw:prepare-live'))}
              className="flex items-center gap-2.5 rounded-lg px-2 py-1 hover:bg-card-hover active:scale-[0.98] transition-all"
              title={tituloLevy}
              aria-label={tituloLevy}
            >
              <Retrato agente="levy" size={34} prioridad className="shrink-0 rounded-full object-cover border border-primary/40 shadow-depth-rest-soft" />
              <span className="text-left text-base font-semibold text-foreground">Levy</span>
            </button>}
          </div>
          <div data-actividad-chat>
            <AgentesTrabajando compacta={encabezadoAngosto} />
          </div>

          <AccesoConversaciones />
          <div className="flex items-center gap-1.5">
            <button
              data-crear-en-cabecera onClick={() => handleNewChat()}
              title={tr('Nueva conversación')}
              aria-label={tr('Nueva conversación')}
              className="icon-btn"
            >
              <Plus size={17} />
            </button>
          </div>
        </div>
        {/* Fuera del vidrio de la cabecera, que crea su propio marco para los
            elementos fijos. La misma tecla conserva posición y foco al abrir. */}
        {headerAction && !liveMode && <div data-accion-panel className="solo-escritorio hidden md:flex">{headerAction}</div>}

        {/* Estado de la CONEXIÓN del teléfono (M2): separado de la actividad del
            agente. El host sigue trabajando sin este stream; al volver la red el
            reenganche recupera lo que falte. */}
        {connection !== 'online' && (
          <div role="status" data-connection={connection} className="shrink-0 flex items-center justify-center gap-1.5 px-4 py-1.5 bg-amber-500/10 border-b border-amber-500/20 text-[11px] text-amber-200">
            <span className={`w-1.5 h-1.5 rounded-full ${connection === 'offline' ? 'bg-amber-400' : 'bg-amber-300 motion-safe:animate-pulse'}`} />
            <span>{connection === 'offline' ? tr('Sin conexión · lo enviado sigue trabajando en el servidor') : tr('Reconectando con el servidor…')}{account !== 'default' && <span className="text-amber-200/70"> · {account}</span>}</span>
            {/* «Reintentar» (29 oct 2026): enciende el motor si no responde y recarga; uno sano nunca se reinicia. */}
            <BotonReintentar className="ml-2 border-amber-300/40 text-amber-100 hover:bg-amber-500/20" />
          </div>
        )}
        {/* Salud del servidor (24 nov 2026): solo si una causa necesita el toque del dueño, con un botón. */}
        {connection === 'online' && <SaludServidorAviso refrescar={loading} />}
        {/* Global audio bar — appears when audio is playing */}
        <GlobalAudioBar />

        <LectorPosicion sessionId={activeSession?.pendingCreation ? null : activeSession?.id} messageIds={visibles.map(m => m.id)} />
        <TtsProbeOverlay />

        <GaleriaChat />
        {/* Messages */}
        <div data-escenario className="relative flex-1 min-h-0">
          <VistaDelChat />
          <div
            ref={messagesContainerRef}
            data-arbrain-scroll="chat"
            data-chat-session={activeSession?.id}
            tabIndex={0}
            onScroll={handleMessagesScroll}
            data-scroll-region
            className="absolute inset-0 overflow-y-auto overflow-x-hidden px-4 pt-4 pb-4"
          >
            {loadingSession ? (
              // Skeleton neutro alineado a la izquierda — las conversaciones
              // reales están dominadas por respuestas de Levy (menos reflow).
              <div className="chat-prose flex flex-col gap-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className={`h-10 rounded-2xl bg-card motion-safe:animate-pulse ${i === 2 ? 'w-1/2' : 'w-3/4'}`} />
                ))}
              </div>
            ) : messages.length === 0 && !loading ? (
              // Estado vacío (v2, 30 sep noche): el referente es claude.ai — saludo serif
              // según la hora, el rostro de Levy como sello y el campo justo debajo
              // (en escritorio el composer sube a acompañarlo; en el teléfono se queda
              // abajo, al alcance del pulgar). Atajos sin emoji, en una sola línea tranquila.
              <div className="chat-vacio flex flex-col items-center justify-end min-h-full text-center px-6 pb-6 md:pb-8">
                <div className="chat-vacio-titular">
                  {!liveMode && (EDICION_CLIENTE
                    ? <Retrato agente="levy" size={44} className="chat-vacio-sello shrink-0" />
                    : <LevyFace className="chat-vacio-sello shrink-0 border border-brand/25" />)}
                  <p className="chat-vacio-saludo" suppressHydrationWarning>
                    {saludoPorHora()}{profile?.full_name && !(EDICION_CLIENTE && profile.full_name === NOMBRE_SIN_DAR) ? `, ${profile.full_name.split(' ')[0]}` : ''}
                  </p>
                </div>
                <div className="chat-vacio-atajos">
                  {/* Edición cliente: los pedidos del alumno (su cerebro está vacío; sin agenda, métricas ni YouTube). */}
                  {(EDICION_CLIENTE ? PEDIDOS_BIENVENIDA.map(p => ({ label: tr(p.etiqueta), prompt: tr(p.texto) })) : [
                    { label: 'Mi día', prompt: '¿Qué tengo hoy? Muéstrame el día.' },
                    { label: 'El negocio', prompt: '¿Cómo van las métricas del negocio hoy?' },
                    { label: 'Lo que llegó', prompt: 'Resume lo más importante de mis últimos reportes.' },
                    { label: 'Ideas de video', prompt: 'Dame 3 ideas para el próximo video de YouTube' },
                  ]).map((s) => (
                    <button key={s.label} onClick={() => handleSend(s.prompt)} className="chat-vacio-atajo">
                      {s.label}
                    </button>
                  ))}
                </div>
                {EDICION_CLIENTE && <BarraTour sesionId={activeSession?.id ?? null} onMensaje={alCapituloTour} />}
              </div>
            ) : (
              // Columna de lectura centrada (48–52rem, modelo Claude/ChatGPT); las
              // vistas, tablas y código salen de ella al carril ancho (.chat-wide).
              <div ref={messagesContentRef} className="chat-prose">
                {hasMoreHistory && (
                  <div aria-hidden className="flex justify-center pb-1">
                    <button
                      onClick={() => loadOlderRef.current?.()}
                      disabled={loadingOlder}
                      className="px-3 py-1.5 rounded-full text-[11px] font-medium text-muted/80 bg-card hover:bg-card-hover border border-border-subtle transition-colors disabled:opacity-50"
                    >
                      {loadingOlder ? tr('Cargando…') : tr('Ver mensajes anteriores')}
                    </button>
                  </div>
                )}
                <HiloSeguro sessionId={activeSession?.id ?? null}><CabinaProvider messages={visibles}>{messagesList}</CabinaProvider></HiloSeguro>

                {/* Edición cliente (v1.1): bajo el primer mensaje de Levy, sus tres pedidos son botones de un clic que
                    envían ese mensaje tal cual. Desaparecen en cuanto la persona escribe o toca uno. */}
                {EDICION_CLIENTE && !loading && soloBienvenida(messages) && !tourEnCurso && (
                  <div role="group" aria-label={tr('Para empezar')} className="flex flex-wrap gap-2 pt-3" data-pedidos-bienvenida>
                    {PEDIDOS_BIENVENIDA.map((p) => (
                      <button
                        key={p.texto}
                        type="button"
                        onClick={() => handleSend(tr(p.texto))}
                        title={tr(p.para).charAt(0).toUpperCase() + tr(p.para).slice(1)}
                        className="min-h-10 max-w-full rounded-full border border-brand/25 bg-brand/[0.08] px-3.5 py-2 text-left text-[13px] text-brand-ink
                          hover:border-brand/45 hover:bg-brand/15 active:scale-[0.98] transition-all duration-150 focus-visible:outline-2 focus-visible:outline-brand"
                      >
                        {tr(p.texto)}
                      </button>
                    ))}
                  </div>
                )}

                {/* Tour de bienvenida: los mandos del recorrido de Levy (Siguiente, Muéstramelo, Pausar, Saltar). Una sola vez. */}
                {EDICION_CLIENTE && !loading && <BarraTour sesionId={activeSession?.id ?? null} onMensaje={alCapituloTour} onEnCurso={setTourEnCurso} />}

                {/* Caja de siguiente paso que escribió Levy (23 nov 2026): cuando existe, reemplaza las chips del SDK. */}
                {!loading && !historica && cajaSiguiente && <CajaSiguiente caja={cajaSiguiente} onElegir={(m) => handleSend(m)} />}

                {/* Follow-up suggestions (promptSuggestions del SDK) — chips
                    tocables bajo el último mensaje, solo cuando el turno terminó. */}
                {!loading && !historica && !cajaSiguiente && suggestions.length > 0 && (
                  <div aria-hidden className="flex flex-wrap gap-1.5 pt-2">
                    {suggestions.map((s) => (
                      <button
                        key={s}
                        onClick={() => handleSend(s)}
                        className="max-w-full truncate px-3 py-1.5 rounded-full text-[11px] text-left
                          text-brand-ink/90 bg-brand/[0.07] border border-brand/20
                          hover:bg-brand/15 hover:border-brand/40 active:scale-[0.98]
                          transition-all duration-150"
                        title={s}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* La reserva del turno es hermana de la columna que medimos. Si
                vive dentro, compensar su altura dispara otra medición del
                mismo ResizeObserver antes de pintar. */}
            {!loadingSession && messages.length > 0 && <div ref={turnSpacerRef} aria-hidden className="shrink-0" />}
            <div ref={bottomRef} />

            {/* «Ir al final», DENTRO del hilo (21 oct 2026, pedido: «no puedo hacer scroll con esta UI»). Antes era un
                hermano absoluto encima del hilo: la rueda o el dedo sobre él no tenían contenedor con scroll en su
                cadena y el hilo no se movía (bitácora hilo-rueda: los dos atascos del 21 oct, con el puntero sobre
                este botón). Pegado al fondo con sticky en una fila de alto 0: no suma altura al hilo y el gesto que
                empieza sobre él desplaza el hilo como cualquier mensaje. */}
            {showScrollBtn && (
              <div data-ir-al-final className="sticky bottom-3 z-10 flex h-0 justify-center pointer-events-none">
                <button
                  onClick={scrollToBottom}
                  className="pointer-events-auto -translate-y-full
                    icon-btn rounded-full
                    hover:bg-card-hover active:scale-90"
                  title={tr('Ir al final')}
                >
                  <ChevronDown size={16} />
                </button>
              </div>
            )}
          </div>

        </div>

        {/* El portal se coloca cuando el hilo ya tiene ref, incluso al restaurar una lectura. En el teléfono el lector es
            la barra fija del shell (LectorFijo, bajo la línea de navegación): aquí no se pinta otra. */}
        {!telefono && <ChatSpeechBar marco={{ hilo: messagesContainerRef, tecla: botonEnviar.enviar }} />}

        {/* Hidden file input for image upload */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/gif,image/webp,image/heic,image/heif"
          multiple
          onChange={handleImageSelect}
          className="hidden"
        />
        <input
          ref={docInputRef}
          type="file"
          accept={ACCEPT_DOCUMENTOS}
          multiple
          onChange={handleImageSelect}
          className="hidden"
        />
        <input
          ref={audioInputRef}
          type="file"
          accept={ACCEPT_AUDIO}
          multiple
          onChange={handleImageSelect}
          className="hidden"
        />

        {/* TTS reads data-tts-content only; composer controls remain accessible. */}
        <DespertadoresAviso conversationId={activeSession?.id} account={activeSession?.account ?? account} refrescar={loading} />
        {EDICION_CLIENTE && <ColaDelHilo conversationId={activeSession?.id} />}
        <ChatDraftStatus key={JSON.stringify([profile?.id, account, activeSession?.id])} owner={profile?.id} account={account} conversationId={activeSession?.id} sendingTurnId={loading ? messages.findLast(message => message.role === 'assistant' && message.streaming)?.metadata?.turnId : null} onAccepted={(id, destinationAccount) => { void resumeStream(id, destinationAccount) }} />
        <div data-tts-exclude data-chat-composer className="chat-input-toolbar shrink-0" data-vacio={(messages.length === 0 && !loading && !loadingSession && !liveMode) || undefined}>
          <div className="px-3 pt-2 pb-3 md:px-4 md:pt-2.5 md:pb-3">
            {/* Mismo ancho que la columna de mensajes — composer alineado al contenido */}
            <div className="relative chat-prose">
              {paletteQuery !== null && (
                <CommandPalette
                  listaId={listaComandosId}
                  filtrando={paletteQuery.length > 1}
                  comandos={comandosFiltrados}
                  selectedIndex={comandosFiltrados[paletteSelectedIndex] ? paletteSelectedIndex : 0}
                  onSelect={handleCommandSelect}
                  onClose={() => { setPaletteQuery(null); setPaletteSelectedIndex(0) }}
                  ancla={composerCajaRef}
                />
              )}
              {enfoqueSelector && (
                <SelectorModelos
                  ancla={modelChipRef}
                  onClose={() => setEnfoqueSelector(null)}
                  espacio={account}
                  modeloActual={currentModel}
                  esfuerzoActual={currentEffort}
                  rapido={fast}
                  ultracode={ultracode}
                  conversacionConMensajes={messages.length > 0}
                  enfocar={enfoqueSelector}
                  onModelo={handleProveedorModelo}
                  onEsfuerzo={(n) => void handleEsfuerzoSelector(n)}
                  onVelocidad={(r) => void handleVelocidadSelector(r)}
                  onUltracode={(on) => void handleEsfuerzoSelector(on ? 'ultracode-on' : 'ultracode-off')}
                />
              )}
              {showContexto && contextoConversacion && (
                <ContextoDetalle contexto={contextoConversacion} onClose={() => setShowContexto(false)} ancla={contextoChipRef} />
              )}


              {historica && <AvisoVersionAnterior onActual={() => setSeleccionVersion({})} creando={creandoConversacion}
                onCrear={hastaHistorica && activeSession && tieneMenu(activeSession) ? () => void crearConversacion(hastaHistorica) : undefined} />}

              {hasUltrathink(input) && (
                <div className="mb-2 mr-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-medium border border-primary/25 bg-gradient-to-r from-pink-500/10 via-primary/10 to-cyan-500/10 align-middle">
                  <span className="bg-gradient-to-r from-pink-400 via-violet-400 via-cyan-400 to-amber-400 bg-clip-text text-transparent font-bold tracking-wider">
                    ULTRATHINK
                  </span>
                  <span className="text-muted">{tr('· thinking max activado')}</span>
                </div>
              )}

              {hasUltracodeWord(input) && (
                <div className="mb-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-medium border border-brand/30 bg-brand/10 align-middle">
                  <span className="text-brand-ink font-bold tracking-wider">ULTRACODE</span>
                  <span className="text-muted">{tr('· orquestación multi-agente este turno')}</span>
                </div>
              )}

              {composerDraft.error && <p role="alert" className="text-sm text-amber-600">{tr(composerDraft.error)}</p>}
              {chatError && (
                <div role="alert" className="mb-2 pl-3 pr-1 py-1 rounded-xl bg-error/5 border border-error/25 text-[13px] text-foreground flex items-center justify-between gap-2">
                  <span className="leading-snug">{tr(chatError)}</span>
                  <button
                    onClick={() => setChatError(null)}
                    className="grid size-11 md:size-8 shrink-0 place-items-center rounded-lg text-muted hover:text-foreground hover:bg-card-hover transition-colors"
                    aria-label={tr('Cerrar')}
                  >
                    <X size={12} />
                  </button>
                </div>
              )}

              {/* Línea de estado fija (25 oct 2026): qué hace Levy · N pasos · tiempo, cuando su turno quedó fuera de la vista. */}
              <LineaFija msg={messages[messages.length - 1]} connection={connection} />
              {reenganchando && <LineaReenganche motivo={esEspera(estadoJournal) ? estadoJournal : undefined} inicio={ultimoMensaje?.role === 'user' ? new Date(ultimoMensaje.timestamp).getTime() : undefined} />}

              {/* La meta activa (27 oct 2026): texto, estado y Pausar/Quitar sin teclear `/goal`. */}
              <ChipMeta meta={metaDelHilo} ocupado={metaAccionando} onPausar={() => void accionMeta('pausar')} onReanudar={() => void accionMeta('reanudar')} onQuitar={() => void accionMeta('quitar')} />

              <ColaMensajes items={cola.items} pausada={cola.pausada} estado={loading ? 'trabajando' : salida.estado} intento={salida.intento}
                enServidor={estadosServidor} onEditar={editarDeFila} onQuitar={quitarDeFila} onEnviarYa={enviarFilaYa} />

              {/* Adjuntos, texto y controles comparten una sola caja en móvil y desktop. */}
              <div ref={composerCajaRef} className={`msg-composer ${composerUI.frame}`} data-barra={VARIANTE_BARRA}>
                {(textFiles.length>0||pendingImages.length>0||imagenesSubidas.length>0||preparingImages>0||audiosEnCurso.some(a=>a.clave===composerKey))&&<div className={composerUI.attachments}>
              <TextAttachmentTray files={textFiles} onRemove={i => setTextFiles(old => old.filter((_, j) => i !== j))} onChange={(i, content) => setTextFiles(old => old.map((f, j) => i === j ? { ...f, content } : f))}/>
              {/* Los que regresaron de la fila (ya subidos) van primero: así salen. */}
              {imagenesSubidas.map((url,i)=>{const quitar=()=>setImagenesSubidas(prev=>prev.filter((_,j)=>j!==i)); return esUrlDeDocumento(url)
                ? <DocumentoPendiente key={`s${i}`} nombre={nombreDesdeUrl(url)} onRemove={quitar}/>
                : <ImageAttachmentCard compact key={`s${i}`} file={{name:tr('Imagen {n}', { n: i+1 }),content:urlPublicaDeStorage(url)}} onRemove={quitar}/>})}
              {pendingImages.map((img,i)=>esDocumentoAceptado(img.file)
                ? <DocumentoPendiente key={i} nombre={img.file.name} bytes={img.file.size} onRemove={()=>removePendingImage(i)}/>
                : <ImageAttachmentCard compact key={i} file={{name:img.file.name,content:img.previewUrl}} onRemove={()=>removePendingImage(i)}/>)}
              {preparingImages>0&&<span role="status" className="text-xs text-muted self-center">{trn(preparingImages, 'Preparando archivo…', 'Preparando archivos…')}</span>}
              {uploadingImage&&<span role="status" className="text-xs text-muted self-center">{tr('Subiendo archivos…')}</span>}
              {audiosEnCurso.filter(a=>a.clave===composerKey).map(a=><span key={a.id} role="status" data-audio-en-curso className="inline-flex items-center gap-1.5 text-xs text-muted self-center"><Mic size={13} className="shrink-0 text-primary animate-pulse"/>{textoFase(a.nombre, a.fase)}</span>)}
                </div>}
                {/* Controles fijos debajo del texto. */}
                <div className={composerUI.controls}>
                  {/* Adjuntar: «+» abre fotos o documentos (2 oct 2026). Sigue activo con Levy trabajando: lo adjunto
                      sale con la fila, como el texto. */}
                  <MenuAdjuntar
                    disabled={(loading && !micConTurno) || loadingSession || uploadingImage}
                    onFotos={() => fileInputRef.current?.click()}
                    onDocumentos={() => docInputRef.current?.click()}
                    onAudio={() => audioInputRef.current?.click()}
                    onConsejo={onConsejo}
                  />

                  {/* Modelo y esfuerzo abren el mismo selector anclado, cada uno en su sección. */}
                  <ChipModelo
                    ref={modelChipRef}
                    variante={VARIANTE_BARRA}
                    modelo={textoChip.modelo}
                    esfuerzo={textoChip.esfuerzo}
                    nivel={account === 'abliterated' ? null : currentEffort ?? null}
                    abierto={enfoqueSelector}
                    onModelo={() => setEnfoqueSelector(v => v === 'modelo' ? null : 'modelo')}
                    onEsfuerzo={() => setEnfoqueSelector(v => v === 'esfuerzo' ? null : 'esfuerzo')}
                    ariaLabel={EDICION_CLIENTE ? tr('Modelo, permisos y Pausar todo') : tr('Proveedor, modelo y esfuerzo: {actual}', { actual: textoChip.completo })}
                    title={EDICION_CLIENTE ? tr('Modelo, Autónomo o Preguntar, y Pausar todo') : `${textoChip.completo} · ${MAC_ATAJO}`}
                    piel={account === 'abliterated' ? 'sinFiltro' : ultracode ? 'ultracode' : undefined}
                    prefijo={EDICION_CLIENTE ? <PuntoAutonomo /> : undefined}
                  />

                  {/* Contexto de ESTA conversación: anillo + «8 %»; detalle al tocar. */}
                  <ContextoChip ref={contextoChipRef} contexto={contextoConversacion} open={showContexto} onToggle={() => setShowContexto(v => !v)} />
                </div>
                <div className={`relative ${composerUI.inputRegion}`}>
                  {/* Highlight overlay — only mounted when the user actually typed
                      a magic word. The ghost-overlay technique (transparent textarea
                      + visible div mirror) is the only way to color individual tokens
                      inside a textarea, but it has a hard tradeoff: when content
                      overflows max-h the textarea auto-scrolls to follow the caret
                      and the overlay can desync, leaving the caret floating over
                      empty space. We avoid that 99% of the time by keeping the
                      textarea fully visible unless we genuinely need the rainbow. */}
                  {showOverlay && (
                    <div
                      ref={overlayRef}
                      aria-hidden
                      className="pointer-events-none absolute inset-0 whitespace-pre-wrap break-words text-[length:var(--tam-entrada)] leading-[1.55] px-1.5 py-1 overflow-hidden"
                    >
                      <HighlightedInputOverlay value={input} />
                    </div>
                  )}
                  <textarea
                    ref={textareaRef}
                    aria-autocomplete={paletteQuery !== null ? 'list' : undefined}
                    aria-controls={paletteQuery !== null ? listaComandosId : undefined}
                    aria-activedescendant={comandosFiltrados.length ? `${listaComandosId}-${comandosFiltrados[paletteSelectedIndex] ? paletteSelectedIndex : 0}` : undefined}
                    aria-label={tr('Mensaje')}
                    // Región scrolleable propia: el textarea largo scrollea con
                    // el dedo (max-h 200px) y permite selección de texto en móvil.
                    // Exenta del preventDefault global de touchmove (dashboard-shell).
                    data-scroll-region
                    readOnly={!composerDraft.ready} value={input}
                    onChange={(e) => handleInputChange(e.target.value)}
                    onFocus={autoResizeTextarea}
                    onBlur={alSoltarLaCaja}
                    onKeyDown={handleKeyDown}
                    onPaste={handlePaste}
                    onScroll={(e) => {
                      if (overlayRef.current) overlayRef.current.scrollTop = e.currentTarget.scrollTop
                    }}
                    placeholder={textFiles.length > 0 ? tr('¿Qué hacemos con el texto?') : pendingImages.length + imagenesSubidas.length > 0 ? tr('Agrega un mensaje o envía...') : tr('Mensaje...')}
                    rows={1}
                    disabled={loadingSession}
                    className="chat-input-scroll relative w-full bg-transparent text-[length:var(--tam-entrada)] placeholder:text-muted/50 resize-none outline-none min-h-[28px] leading-snug py-1 disabled:opacity-50"
                    style={showOverlay ? {
                      // Hide the textarea's own glyphs only while the rainbow overlay
                      // is mounted on top. Caret stays visible via caretColor.
                      color: 'transparent',
                      caretColor: 'var(--primary)',
                      WebkitTextFillColor: 'transparent',
                    } : { color: 'var(--foreground)' }}
                  />
                </div>
                {/* Acción — móvil: extremo derecho de la barra inferior · desktop: fin de fila */}
                <div className={`${composerUI.action} flex items-center gap-1.5`}>
                {/* Con la mejora «Micrófono y + mientras trabaja», el micrófono va siempre, primero y en el mismo lugar: no se desmonta a media grabación si arranca un
                    turno o escribes. Lo dictado con Levy trabajando entra al turno en curso o a la fila (handleVoiceNote),
                    como el texto. */}
                {micConTurno && microfono}
                {/* Un solo botón (1 oct 2026): Levy trabajando + caja vacía = detener; en cuanto
                    hay texto, archivo o foto = enviar (con turno activo, entra a la fila). Recién
                    enviado, detener queda desarmado un instante: un doble clic no interrumpe. */}
                {boton === 'detener' ? (
                  <button
                    key="detener"
                    onPointerDown={(e) => { e.preventDefault(); startHoldStop() }}
                    onPointerUp={endHoldStop}
                    onPointerLeave={endHoldStop}
                    onPointerCancel={endHoldStop}
                    title={tr('Tap: pausar · Mantén presionado: descartar el turno')}
                    aria-label={tr('Detener respuesta. Tap para pausar, mantén presionado para descartar el turno.')}
                    data-armado={detenerListo || undefined}
                    className={`${botonEnviar.enviar} ${botonEnviar.detener} ${detenerListo ? '' : 'opacity-40'} ${holdingStop ? botonEnviar.sosteniendo : ''}`}
                  >
                    {holdingStop && (
                      <svg className="msg-stop-ring" viewBox="0 0 36 36" aria-hidden>
                        <circle cx="18" cy="18" r="16" />
                      </svg>
                    )}
                    {/* Cuadrito relleno estilo Claude — calmado, sin alarma */}
                    <span className="block w-[11px] h-[11px] md:w-[10px] md:h-[10px] rounded-[2.5px] bg-current" aria-hidden />
                  </button>
                ) : boton === 'enviar' ? (
                  <button
                    key="enviar" data-tecla-enviar
                    onMouseDown={(e) => {
                      // Prevent textarea blur so the click fires immediately on desktop too
                      e.preventDefault()
                    }}
                    onTouchEnd={(e) => {
                      // On mobile Safari, tapping the send button while the keyboard is open
                      // causes a blur/reflow that swallows the first tap. By handling onTouchEnd
                      // and preventing default, we fire the send immediately on the first tap.
                      e.preventDefault()
                      handleSend()
                    }}
                    onClick={() => handleSend()}
                    disabled={!composerDraft.ready || loadingSession}
                    aria-label={tr('Enviar')}
                    title={loading ? tr('Enviar: sale cuando Levy termine (Enter)') : tr('Enviar (Enter)')}
                    className={botonEnviar.enviar}
                  >
                    <ArrowUp strokeWidth={2.5} aria-hidden />
                  </button>
                ) : micConTurno ? null : microfono}
                </div>
              </div>
            </div>
          </div>
          <div className="safe-area-spacer shrink-0" />
        </div>
      </div>
    </div>
    </EspacioChat>
    </AudioProvider>
  )
}
