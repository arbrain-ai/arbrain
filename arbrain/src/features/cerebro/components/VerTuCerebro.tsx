'use client'
/**
 * «Ver tu cerebro» (5 oct 2026, Daniel aprobó llevar la constelación de la vieja sección Artificial Brain al Taller ›
 * Memoria): tus memorias, skills y documentos, conectados, en 2D y 3D con su conmutador como antes. Clic en una
 * neurona = su panel y su síntesis. Es el momento wow para clientes y para la demo de la masterclass.
 *
 *  · Liviano: este archivo se importa perezoso (next/dynamic) y lee el grafo solo al montarse; la 3D es otro trozo
 *    que baja solo si la eliges. El grafo viaja sin extractos (el panel lee el archivo al abrirlo).
 *  · Lenguaje de la casa (docs/lenguaje-de-movimiento.md): oro solo para lo que cambió en 48 h; morado y neutro para
 *    lo demás; las neuronas entran escalonadas una sola vez; las cifras cuentan una sola vez.
 *  · Solo lectura: lee `.claude/memory`, `.claude/skills` y `docs/business-os` del Studio. Las credenciales no entran.
 *  · Edición del alumno (16 nov 2026, «El servidor respondió 404»): lee SU cerebro (`ARBRAIN_HOME`), sin síntesis, y
 *    cuando no hay qué pintar lo dice en una frase con qué hacer (features/cerebro/aviso.ts).
 *
 * Modo «Campos» (6 dic 2026, Daniel: «dele gas de una vez… sorpréndeme»): el mismo cerebro visto por sus 20 campos del
 * conocimiento (neuronas ancla en cinco lóbulos, oro = estudias, morado = en tu cerebro artificial) con cada memoria
 * enganchada a 1–2 campos. «Memorias» queda intacto. Lienzo: CamposLienzo; clasificación: features/cerebro/campos.
 *
 * Reúsa los lienzos y paneles de la sección vieja (GraphCanvas, Graph3D, NodePanel, SynthesisPanel); CerebroPage queda
 * como linaje (regla de preservación) y /segundo-cerebro redirige aquí.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
import { RefreshCw, Search, Sparkles, X } from 'lucide-react'
import { Cifra, escalon, mov } from '@/shared/movimiento'
import type { CerebroGraph, CerebroNodeType } from '../types'
import { TYPE_META, URL_GRAFO, esDelAhora } from '../types'
import { avisoCerebro, sintesisDisponible } from '../aviso'
import { esEdicionCliente } from '@/lib/edicion'
import { GraphCanvas } from './GraphCanvas'
import { NodePanel } from './NodePanel'
import { SynthesisPanel } from './SynthesisPanel'
import { TIPOS_CLARO } from './lienzo-casa'
import { localeIntl, tr, trMarca, trn } from '@/shared/i18n'
import { trNodos } from '@/shared/i18n'
import c from './cerebro.module.css'
import k from './campos.module.css'
import { CampoPanel } from './CampoPanel'
import { COLOR_ESTADO, construirModelo, URL_CAMPOS, type RespuestaCampos } from '../campos/modelo'

const Graph3D = dynamic(() => import('./Graph3D').then((m) => m.Graph3D), {
  ssr: false,
  loading: () => <p className={c.estado}>{tr('Encendiendo la constelación…')}</p>,
})

const CamposLienzo = dynamic(() => import('./CamposLienzo').then((m) => m.CamposLienzo), {
  ssr: false,
  loading: () => <p className={c.estado}>{tr('Encendiendo tus campos…')}</p>,
})

type Vista = '2d' | '3d'
type Modo = 'memorias' | 'campos'
type Panel = 'node' | 'synthesis' | 'campo' | null
const LLAVE_VISTA = 'arbrain:cerebro:vista'
const LLAVE_MODO = 'arbrain:cerebro:modo'

/** La frase cuando «Campos» no tiene qué pintar (nunca un código solo). */
function avisoCampos(r: RespuestaCampos | null, error: boolean): string | null {
  if (error) return tr('No pude leer tus campos del conocimiento. Vuelve a intentarlo con el botón de releer.')
  if (!r || r.ok) return null
  if (r.razon === 'sin_campos') return tr('Aún no tienes tus campos del conocimiento. Pídele a tu agente que cree .claude/memory/user/campos-del-conocimiento.json con lo que estudias y lo que delegas.')
  return tr('No encontré la carpeta de tu cerebro para leer tus campos.')
}

/** Los tipos que muestra el Taller, agrupados como los lee Daniel. Knowledge compilado queda fuera (≈1,000 notas). */
const GRUPOS: { titulo: string; tipos: CerebroNodeType[] }[] = [
  { titulo: trMarca('Memoria'), tipos: ['user', 'project', 'feedback', 'reference'] },
  { titulo: trMarca('Skills'), tipos: ['skill'] },
  { titulo: trMarca('Documentos'), tipos: ['documento'] },
]
const TIPOS = GRUPOS.flatMap((g) => g.tipos)
const miles = (n: number) => Math.round(n).toLocaleString(localeIntl())

function useOscuro() {
  const [oscuro, setOscuro] = useState(true)
  useEffect(() => {
    const leer = () => setOscuro(document.documentElement.classList.contains('dark'))
    leer()
    const mo = new MutationObserver(leer)
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    return () => mo.disconnect()
  }, [])
  return oscuro
}

export function VerTuCerebro({ grande }: { grande?: boolean }) {
  const [graph, setGraph] = useState<CerebroGraph | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<{ status: number } | null>(null)
  const [vista, setVista] = useState<Vista>('2d')
  const [modo, setModo] = useState<Modo>('memorias')
  const [campos, setCampos] = useState<RespuestaCampos | null>(null)
  const [errorCampos, setErrorCampos] = useState(false)
  const [campoElegido, setCampoElegido] = useState<string | null>(null)
  const [visibles, setVisibles] = useState<CerebroNodeType[]>(TIPOS)
  const [q, setQ] = useState('')
  const [elegido, setElegido] = useState<string | null>(null)
  const [cadena, setCadena] = useState<string[]>([])
  const [slice, setSlice] = useState<string[]>([])
  const [panel, setPanel] = useState<Panel>(null)
  const oscuro = useOscuro()

  useEffect(() => {
    try {
      if (localStorage.getItem(LLAVE_VISTA) === '3d') setVista('3d')
      if (localStorage.getItem(LLAVE_MODO) === 'campos') setModo('campos')
    } catch { /* sin almacenamiento */ }
  }, [])
  const cambiarVista = (v: Vista) => { setVista(v); try { localStorage.setItem(LLAVE_VISTA, v) } catch { /* sin almacenamiento */ } }
  const cambiarModo = (m: Modo) => {
    setModo(m); setPanel(null); setElegido(null); setCampoElegido(null)
    try { localStorage.setItem(LLAVE_MODO, m) } catch { /* sin almacenamiento */ }
  }

  const cargarCampos = useCallback(async (refrescar = false) => {
    setErrorCampos(false)
    try {
      const res = await fetch(`${URL_CAMPOS}${refrescar ? '?refresh=1' : ''}`, { cache: 'no-store' })
      if (!res.ok) { setErrorCampos(true); return }
      setCampos(await res.json())
    } catch { setErrorCampos(true) }
  }, [])
  useEffect(() => { if (modo === 'campos' && !campos && !errorCampos) void cargarCampos() }, [modo, campos, errorCampos, cargarCampos])
  const releer = () => { void cargar(true); if (modo === 'campos') void cargarCampos(true) }

  const cargar = useCallback(async (refrescar = false) => {
    setCargando(true); setError(null)
    try {
      const res = await fetch(`${URL_GRAFO}${refrescar ? '&refresh=1' : ''}`, { cache: 'no-store' })
      // Nunca un código solo (16 nov 2026, el alumno veía «El servidor respondió 404»): la frase sale de avisoCerebro.
      if (!res.ok) { setError({ status: res.status }); return }
      setGraph(await res.json())
    } catch {
      setError({ status: 0 })
    } finally { setCargando(false) }
  }, [])
  useEffect(() => { void cargar() }, [cargar])

  // Esc cierra el panel (y no se lleva el Taller)
  useEffect(() => {
    if (!panel) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setPanel(null) } }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [panel])

  const porId = useMemo(() => new Map((graph?.nodes ?? []).map((n) => [n.id, n])), [graph])
  const cuenta = useMemo(() => {
    const out = {} as Record<CerebroNodeType, number>
    for (const t of Object.keys(TYPE_META) as CerebroNodeType[]) out[t] = 0
    for (const n of graph?.nodes ?? []) out[n.type]++
    return out
  }, [graph])
  const recientes = useMemo(() => (graph?.nodes ?? []).filter((n) => esDelAhora(n)).length, [graph])
  const modelo = useMemo(() => (graph?.ok && campos?.ok ? construirModelo(campos, graph.nodes) : null), [graph, campos])
  const porEstado = useMemo(() => {
    const out = { estudia: 0, 'en-levy': 0, podado: 0 }
    for (const x of modelo?.campos ?? []) out[x.campo.estado]++
    return out
  }, [modelo])
  const abrirCampo = useCallback((id: string | null) => {
    setCampoElegido(id); setElegido(null); setCadena([])
    setPanel(id ? 'campo' : null)
  }, [])
  const abrirMemoria = useCallback((id: string) => { setElegido(id); setCadena([id]); setPanel('node') }, [])

  const elegir = useCallback((id: string | null, sumar: boolean) => {
    // Sin síntesis (edición del alumno) shift + clic abre la neurona como un clic: nunca una hoja vacía.
    if (id && sumar && sintesisDisponible(esEdicionCliente())) {
      setSlice((p) => (p.includes(id) ? p.filter((s) => s !== id) : [...p, id]))
      setPanel((p) => p ?? 'synthesis')
      return
    }
    if (!id) { setElegido(null); setPanel((p) => (p === 'node' ? null : p)); return }
    setElegido(id); setCadena((p) => (p.at(-1) === id ? p : [...p, id])); setPanel('node')
  }, [])
  const navegar = useCallback((id: string) => { setElegido(id); setCadena((p) => (p.at(-1) === id ? p : [...p, id])); setPanel('node') }, [])
  const atras = useCallback(() => {
    setCadena((p) => { if (p.length <= 1) return p; const n = p.slice(0, -1); setElegido(n.at(-1) ?? null); return n })
  }, [])
  const alternarSlice = useCallback((id: string) => setSlice((p) => (p.includes(id) ? p.filter((s) => s !== id) : [...p, id])), [])
  const sintetizarVecindario = useCallback((id: string) => {
    const hood = new Set([id])
    for (const e of graph?.edges ?? []) {
      if (e.kind === 'tag') continue
      if (e.source === id) hood.add(e.target)
      if (e.target === id) hood.add(e.source)
    }
    setSlice([...hood].slice(0, 15)); setPanel('synthesis')
  }, [graph])
  const alternarTipo = (t: CerebroNodeType) => setVisibles((p) => (p.includes(t) ? p.filter((x) => x !== t) : [...p, t]))
  // La muestra de la leyenda: el color que de verdad pinta el lienzo a la vista
  const muestra = (t: CerebroNodeType) => (vista === '3d' || oscuro ? TYPE_META[t].color : TIPOS_CLARO[t])

  const capas = graph?.meta.capas
  const listo = graph?.ok
  const cliente = esEdicionCliente()
  const conSintesis = sintesisDisponible(cliente)
  const enCampos = modo === 'campos'
  const aviso = avisoCerebro({ grafo: graph, error, cliente }) ?? (enCampos ? avisoCampos(campos, errorCampos) : null)
  const campoAbierto = campoElegido ? modelo?.porId.get(campoElegido) ?? null : null

  return <div className={c.vista} data-grande={grande || undefined}>
    <header className={`${c.cabeza} ${mov.entra}`} style={escalon(0)}>
      <p className={c.ceja}>{trNodos('Ver tu cerebro · {lema}', { lema: <b>{tr('lo que sé de ti, conectado')}</b> })}</p>
      {listo && enCampos && modelo && <p className={c.cifras}>
        <span><Cifra valor={modelo.campos.length} clave={`campos-n-${graph.meta.generatedAt.slice(0, 10)}`} formato={miles} /> {tr('campos')}</span>
        <span><Cifra valor={modelo.memorias.length} clave={`campos-mem-${graph.meta.generatedAt.slice(0, 10)}`} formato={miles} /> {tr('memorias enganchadas')}</span>
        <span className={c.tenue}><Cifra valor={modelo.lazos.length} clave={`campos-lazos-${graph.meta.generatedAt.slice(0, 10)}`} formato={miles} /> {tr('lazos entre campos')}</span>
        {modelo.recientes > 0 && <span className={c.ahora} title={tr('Cambiaron en las últimas 48 horas')}><i aria-hidden />{trn(modelo.recientes, '{n} cambió en 48 h', '{n} cambiaron en 48 h')}</span>}
      </p>}
      {listo && !enCampos && <p className={c.cifras}>
        <span><Cifra valor={capas?.memoria ?? cuenta.user + cuenta.project + cuenta.feedback + cuenta.reference} clave={`cerebro-mem-${graph.meta.generatedAt.slice(0, 10)}`} formato={miles} /> {tr('memorias')}</span>
        <span><Cifra valor={capas?.skills ?? cuenta.skill} clave={`cerebro-skills-${graph.meta.generatedAt.slice(0, 10)}`} formato={miles} /> {tr('skills')}</span>
        <span><Cifra valor={capas?.documentos ?? cuenta.documento} clave={`cerebro-docs-${graph.meta.generatedAt.slice(0, 10)}`} formato={miles} /> {tr('documentos')}</span>
        <span className={c.tenue}><Cifra valor={graph.edges.length} clave={`cerebro-aristas-${graph.meta.generatedAt.slice(0, 10)}`} formato={miles} /> {tr('conexiones')}</span>
        {recientes > 0 && <span className={c.ahora} title={tr('Cambiaron en las últimas 48 horas')}><i aria-hidden />{trn(recientes, '{n} cambió en 48 h', '{n} cambiaron en 48 h')}</span>}
      </p>}
    </header>

    <div className={`${c.barra} ${mov.entra}`} style={escalon(1)}>
      <div className={k.modo} role="tablist" aria-label={tr('Cómo ver tu cerebro')}>
        {(['memorias', 'campos'] as const).map((m) => <button key={m} role="tab" aria-selected={modo === m} onClick={() => cambiarModo(m)}
          title={m === 'campos' ? tr('Tus campos del conocimiento, alimentados por tus memorias') : tr('Tus memorias, skills y documentos, conectados')}>
          {m === 'campos' ? tr('Campos') : tr('Memorias')}
        </button>)}
      </div>
      <label className={c.buscar}>
        <Search size={14} aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr('Buscar una neurona')} aria-label={tr('Buscar en el cerebro')} />
        {q && <button onClick={() => setQ('')} aria-label={tr('Borrar búsqueda')}><X size={13} /></button>}
      </label>
      {conSintesis && !enCampos && <button className={c.sintetizar} aria-pressed={panel === 'synthesis'} onClick={() => setPanel(panel === 'synthesis' ? null : 'synthesis')}
        title={tr('Arma un brief, una explicación o un ángulo de video con las neuronas que elijas (shift + clic)')}>
        <Sparkles size={13} aria-hidden />{tr('Sintetizar')}{slice.length > 0 && <small>{slice.length}</small>}
      </button>}
      <div className={c.conmutador} role="tablist" aria-label={tr('Vista del cerebro')}>
        {(['2d', '3d'] as const).map((v) => <button key={v} role="tab" aria-selected={vista === v} onClick={() => cambiarVista(v)} title={v === '3d' ? tr('Constelación 3D') : tr('Atlas 2D')}>{v.toUpperCase()}</button>)}
      </div>
      <button className={c.icono} onClick={releer} aria-label={tr('Volver a leer el cerebro')} title={tr('Volver a leer')}>
        <RefreshCw size={14} className={cargando ? c.gira : undefined} />
      </button>
    </div>

    <div className={`${c.lienzo} ${mov.aparece}`} style={escalon(2)} data-vista={vista} data-modo={modo}>
      {!graph && cargando && <p className={c.estado}>{tr('Leyendo tu cerebro…')}</p>}
      {enCampos && listo && !campos && !errorCampos && <p className={c.estado}>{tr('Enganchando tus memorias a sus campos…')}</p>}
      {aviso && <p className={c.aviso} role="status">{aviso}</p>}
      {enCampos && modelo && <CamposLienzo modelo={modelo} vista={vista} query={q} campoElegido={campoElegido} memoriaElegida={panel === 'node' ? elegido : null} onCampo={abrirCampo} onMemoria={abrirMemoria} />}
      {enCampos && modelo && <div className={k.leyenda} aria-label={tr('Qué significa cada color')}>
        <span><i style={{ background: COLOR_ESTADO.estudia.hex, color: COLOR_ESTADO.estudia.hex }} aria-hidden />{tr('Estudias')}<small>{porEstado.estudia}</small></span>
        <span><i style={{ background: COLOR_ESTADO['en-levy'].hex, color: COLOR_ESTADO['en-levy'].hex }} aria-hidden />{tr('En tu cerebro artificial')}<small>{porEstado['en-levy']}</small></span>
        {porEstado.podado > 0 && <span><i style={{ background: COLOR_ESTADO.podado.hex, color: COLOR_ESTADO.podado.hex }} aria-hidden />{tr('Podado')}<small>{porEstado.podado}</small></span>}
        <span><i className={k.sonar} aria-hidden />{tr('Late: cambió en 48 h')}</span>
      </div>}
      {listo && !enCampos && (vista === '3d'
        ? <Graph3D nodes={graph.nodes} edges={graph.edges} visibleTypes={visibles} query={q} selectedId={elegido} multiSelection={slice} onSelect={elegir} />
        : <GraphCanvas nodes={graph.nodes} edges={graph.edges} visibleTypes={visibles} query={q} selectedId={elegido} multiSelection={slice} onSelect={elegir} />)}

      {listo && !enCampos && <div className={c.leyenda} role="group" aria-label={tr('Mostrar u ocultar por tipo')}>
        {GRUPOS.map((g) => g.tipos.map((t) => {
          const activo = visibles.includes(t)
          return <button key={t} aria-pressed={activo} onClick={() => alternarTipo(t)} title={activo ? tr('{tipo}: {n}. Clic para ocultar', { tipo: tr(TYPE_META[t].label), n: cuenta[t] }) : tr('{tipo}: {n}. Clic para mostrar', { tipo: tr(TYPE_META[t].label), n: cuenta[t] })}>
            <i data-forma={TYPE_META[t].forma} style={{ background: muestra(t) }} aria-hidden />
            {g.tipos.length > 1 ? tr(TYPE_META[t].label) : tr(g.titulo)}<small>{cuenta[t]}</small>
          </button>
        }))}
      </div>}
      {enCampos && modelo && !panel && !aviso && <p className={c.pista}>{vista === '3d'
        ? tr('Arrastra para orbitar · clic en un campo: sus memorias · clic en una memoria la abre')
        : tr('Arrastra para moverte · rueda acerca · clic en un campo: sus memorias')}</p>}
      {listo && !enCampos && !panel && !aviso && <p className={c.pista}>{conSintesis
        ? (vista === '3d' ? tr('Arrastra para orbitar · clic abre una neurona · shift + clic la suma a la síntesis') : tr('Clic abre una neurona · shift + clic la suma a la síntesis · doble clic encuadra'))
        : (vista === '3d' ? tr('Arrastra para orbitar · clic abre una neurona') : tr('Clic abre una neurona · doble clic encuadra'))}</p>}

      {/* Los dos paneles quedan montados mientras la hoja está abierta: abrir un nodo no aborta una síntesis en curso. */}
      {panel && <aside className={c.hoja} aria-label={panel === 'node' ? tr('Neurona') : panel === 'campo' ? tr('Campo') : tr('Síntesis')}>
        {panel === 'campo' && campoAbierto && modelo && <div className={c.hojaCuerpo}>
          <CampoPanel campo={campoAbierto} modelo={modelo} onMemoria={abrirMemoria} onCampo={(id) => abrirCampo(id)} onClose={() => abrirCampo(null)} />
        </div>}
        {elegido && <div className={c.hojaCuerpo} hidden={panel !== 'node'}>
          <NodePanel nodeId={elegido} chain={cadena} onNavigate={navegar} onBack={atras}
            onClose={() => { setElegido(null); setPanel(enCampos && campoElegido ? 'campo' : null) }} onAddToSlice={alternarSlice}
            onSynthesizeNeighborhood={sintetizarVecindario} conSintesis={conSintesis} inSlice={slice.includes(elegido)} />
        </div>}
        {conSintesis && <div className={c.hojaCuerpo} hidden={panel !== 'synthesis'}>
          <SynthesisPanel nodesById={porId} slice={slice} onRemoveFromSlice={alternarSlice} onClearSlice={() => setSlice([])} onClose={() => setPanel(null)} />
        </div>}
      </aside>}
    </div>

    {enCampos && campos?.ok && <p className={c.fuente}>{trNodos('Campos de {campos} (solo se lee). Cada memoria se engancha a 1 o 2 campos por su vocabulario (método {metodo}, sin modelo ni API: mismo texto, mismo campo); solo se clasifica lo nuevo o lo que cambió. Tamaño = memorias que lo alimentan; brillo y latido = cambios en 48 h.', { campos: <code>.claude/memory/user/campos-del-conocimiento.json</code>, metodo: <code>{campos.metodo}</code> })}</p>}
    {enCampos ? null : cliente
      ? <p className={c.fuente}>{trNodos('Lee en vivo tu memoria ({memoria}) y tus habilidades ({skills}) de la carpeta de tu cerebro. Una línea une dos neuronas cuando una enlaza o nombra a la otra; las sueltas llevan anillo punteado. Solo lectura.', { memoria: <code>.claude/memory</code>, skills: <code>.claude/skills</code> })}</p>
      : <p className={c.fuente}>{trNodos('Lee en vivo {memoria}, {skills} y {documentos} del Studio. Una línea une dos neuronas cuando una enlaza o nombra a la otra; las sueltas llevan anillo punteado. Solo lectura; las credenciales nunca entran.', { memoria: <code>.claude/memory</code>, skills: <code>.claude/skills</code>, documentos: <code>docs/business-os</code> })}</p>}
  </div>
}

export default VerTuCerebro
