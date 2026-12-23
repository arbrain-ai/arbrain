'use client'
/**
 * Ajustes › Ayuda (23 dic 2026, edición del alumno): el manual interactivo de su cerebro y su tutor. «Que Levy me lo enseñe»
 * deja el mensaje escrito en el chat (dejarEnElChat nunca envía): lo manda la persona, y Levy sigue `manuales/anatomia.md`.
 */
import { useRouter } from 'next/navigation'
import { BookOpen, GraduationCap } from 'lucide-react'
import { dejarEnElChat } from '@/features/cabina/documento/comentarios'
import { abrirManualCerebro } from '@/features/cabina/panel/manual-cerebro'
import { useAjustes } from '@/shared/stores/ajustes-store'
import { tr } from '@/shared/i18n'

export function SeccionAyuda() {
  const router = useRouter()
  // Lo que se abre queda debajo de esta ventana: primero se cierra.
  const con = (hacer: () => void) => () => { useAjustes.getState().cerrar(); hacer() }
  return (
    <section className="solid-card overflow-hidden" data-seccion-ayuda>
      <div className="px-4 py-3 sm:px-5">
        <h3 className="text-sm font-semibold text-foreground/90">{tr('El manual de tu cerebro')}</h3>
        <p className="mt-1 text-[13px] leading-relaxed text-muted">{tr('Un manual que se toca: qué pasa entre tu mensaje y la respuesta de Levy, y cómo darle el contexto para que decida bien por ti. Es una simulación: funciona sin internet y no lee nada tuyo.')}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="btn-primary flex min-h-9 items-center gap-1.5 !px-3 text-[13px]" onClick={con(abrirManualCerebro)}>
            <BookOpen className="size-3.5" aria-hidden />{tr('Abrir el manual')}
          </button>
          <button type="button" className="btn-secondary flex min-h-9 items-center gap-1.5 !px-3 text-[13px]" onClick={con(() => dejarEnElChat(tr('Analiza cómo funciona mi cerebro artificial'), url => router.push(url)))}>
            <GraduationCap className="size-3.5" aria-hidden />{tr('Que Levy me lo enseñe')}
          </button>
        </div>
      </div>
      <p className="border-t border-border-subtle px-4 py-3 text-xs leading-snug text-muted sm:px-5">{tr('Con Levy partes de una decisión real tuya, una pregunta a la vez, y puedes saltar la que quieras. El botón te deja el mensaje escrito; tú lo envías. El manual también está en el libro junto a tu nombre, al pie de la barra izquierda.')}</p>
    </section>
  )
}
