/** La caja crece hasta ~8 renglones y luego scrollea por dentro (como claude.ai). */
export const COMPOSER_MAX_LINES=8
export function composerInputCap(height:number,mobile:boolean,lineHeight=24,padding=8) {
  const porRenglones=Math.ceil(lineHeight*COMPOSER_MAX_LINES+padding)
  // En pantallas bajas (teclado abierto) nunca ocupa más de la mitad.
  return Math.min(porRenglones,Math.max(mobile?80:112,Math.floor(height*(mobile?.36:.5))))
}

/**
 * Con el teclado en pantalla (20 dic 2026, Daniel: «dar prioridad al texto en escritura»): la caja ENTERA (adjuntos, texto
 * y mandos) puede tomar hasta ~60 % del alto que el teclado deja libre, y el texto se queda con todo lo que no ocupen el
 * carril de adjuntos y la fila de mandos (`fijo`). Antes el texto topaba en ~34 % menos lo fijo: con tres imágenes
 * quedaban dos renglones. Nunca menos de dos renglones (uno en horizontal); al borrar, la caja vuelve sola a una línea.
 */
export const FRACCION_CON_TECLADO=.6
/** El teclado en pantalla recorta el alto visible; uno externo o el zoom de accesibilidad no llegan a este umbral. */
export const TECLADO_MIN_PX=120
export function capConTeclado(disponible:number,fijo:number,lineHeight=24,padding=8) {
  // En horizontal con teclado quedan menos de ~260 px: ahí el mínimo es un renglón para que la caja quepa entera.
  const minimo=Math.ceil(lineHeight*(disponible<260?1:2)+padding)
  return Math.max(minimo,Math.floor(disponible*FRACCION_CON_TECLADO-fijo))
}
export function hayTecladoEnPantalla(alturaVentana:number,alturaVisible:number,tactil:boolean) {
  return tactil && alturaVentana-alturaVisible>TECLADO_MIN_PX
}

// Medir sin mover la página (31 oct 2026, Daniel: «cada tecla como que hace parpadear la pantalla, sube y baja»).
// Antes se medía colapsando la caja real (height 0 → scrollHeight → alto final): en WebKit ese instante agranda el
// hilo, el navegador le recorta el scroll al fondo y el ResizeObserver lo vuelve a clavar, así que el hilo bajaba y
// subía en cada tecla (73–242 px, medido en tests/visual/composer-teclear). Ahora mide un gemelo invisible de alto 0
// junto a la caja: misma clase, mismo estilo heredado, mismo zoom. La caja real solo cambia de alto si el texto cambió
// de renglones.
const gemelos=new WeakMap<HTMLTextAreaElement,HTMLTextAreaElement>()
const ESTILO_GEMELO:Partial<CSSStyleDeclaration>={position:'absolute',top:'0',left:'0',height:'0',minHeight:'0',maxHeight:'none',overflow:'hidden',visibility:'hidden',pointerEvents:'none',zIndex:'-1'}
export function gemeloDe(el:HTMLTextAreaElement):HTMLTextAreaElement {
  let g=gemelos.get(el)
  if(!g) {
    g=document.createElement('textarea')
    g.setAttribute('aria-hidden','true'); g.tabIndex=-1; g.readOnly=true; g.dataset.composerGemelo=''
    gemelos.set(el,g)
  }
  if(g.parentNode!==el.parentNode||g.previousSibling!==el) el.after(g)
  g.className=el.className; g.rows=el.rows
  g.style.cssText=el.style.cssText
  Object.assign(g.style,ESTILO_GEMELO)
  g.style.width=getComputedStyle(el).width
  return g
}
export function resizeComposer(el:HTMLTextAreaElement) {
  const height=window.visualViewport?.height??window.innerHeight
  const css=getComputedStyle(el)
  const fontSize=parseFloat(css.fontSize)||16
  const lineHeight=parseFloat(css.lineHeight)||fontSize*1.5
  const padding=(parseFloat(css.paddingTop)||0)+(parseFloat(css.paddingBottom)||0)
  const area=el.closest?.<HTMLElement>('.chat-area')
  const caja=el.closest?.<HTMLElement>('.msg-composer')
  const zoom=area ? area.getBoundingClientRect().width/area.offsetWidth || 1 : 1
  const disponible=Math.min(height/zoom,area?.clientHeight || Infinity)
  const fijo=caja ? caja.offsetHeight-el.offsetHeight : 0
  const explorando=area?.hasAttribute('data-explorando')
  const compacto=explorando && !el.matches(':focus')
  const objetivo=explorando ? .26 : .34
  // El estado «teclado» se publica en el área: el carril de adjuntos y los mandos se compactan por CSS (composer-ui).
  const teclado=!explorando && el.matches?.(':focus') && hayTecladoEnPantalla(window.innerHeight,height,!!window.matchMedia?.('(pointer: coarse)').matches)
  if(area && area.hasAttribute('data-teclado')!==!!teclado) area.toggleAttribute('data-teclado',!!teclado)
  const cap=compacto ? Math.ceil(lineHeight+padding) : teclado ? capConTeclado(disponible,fijo,lineHeight,padding)
    : Math.min(composerInputCap(disponible,window.innerWidth<768,lineHeight,padding),Math.max(38,Math.floor(disponible*objetivo-fijo)))
  const gemelo=gemeloDe(el)
  gemelo.value=el.value
  const content=gemelo.scrollHeight
  // Vacío = una línea; la caja crece solo con el texto.
  const alto=`${Math.min(cap,Math.max(34,content))}px`
  if(el.style.height!==alto) el.style.height=alto
  if(el.style.maxHeight!==`${cap}px`) el.style.maxHeight=`${cap}px`
  const overflow=content>cap?'auto':'hidden'
  if(el.style.overflowY!==overflow) el.style.overflowY=overflow
}
