'use client'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { fechaCorta, fechaMX, libro, LLAVE_LIBRO, type Apuesta } from './decada'
import type { Registro } from './libro-servidor'
import { ejes, type Eje } from './piloto'
import { URL_ESTRATEGIA } from './estrategia'
import d from './decada.module.css'

function leer(): Apuesta[] | null {
  try { return libro.parse(JSON.parse(localStorage.getItem(LLAVE_LIBRO) ?? '[]')) }
  catch { return null }
}

function Campo({ nombre, children }: { nombre: string; children: string }) {
  return <label>{children}<textarea name={nombre} required maxLength={600} rows={2} /></label>
}

const nombres: Record<Eje, string> = {
  views_7d: 'Vistas a 7 días', views_28d: 'Vistas a 28 días', subs_netos_por_1k_28d: 'Subs netos por mil vistas a 28 días',
}
const cifra = (n: number | null) => n === null ? 'Sin dato' : n.toLocaleString('es-MX', { maximumFractionDigits: 3 })

function Piloto({ datos, ocupado, enviar }: { datos: Registro; ocupado: boolean; enviar: (c: unknown) => Promise<boolean> }) {
  const listo = ejes.every(k => datos.base[k] !== null)
  async function guardar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const f = new FormData(form)
    const bandas = Object.fromEntries(ejes.map(k => [k, f.getAll(k).map(Number)]))
    if (await enviar({ accion: 'piloto', datos: { video: f.get('video'), ...bandas } })) form.reset()
  }
  return <details className={d.ficha}>
    <summary>Piloto de nueve largos · {datos.casos.length} publicados con lectura</summary>
    <p>Del 17 dic de 2026 al 3 ene de 2027, en orden de publicación. Días del Pacífico, incluido el estreno. Solo se califican ventanas completas.</p>
    {datos.periodos > 0 && <p>Histórico de 28 días · YouTube confirmó el total de {datos.periodos} de los periodos sin desglose diario completo. Se conserva el hueco diario.</p>}
    <p>Para cada ventana, B0 es la mediana de los diez últimos largos con edad suficiente al inicio del piloto. Se guarda con cada pronóstico. Cuenta la última versión anterior al estreno.</p>
    {!datos.abierto && <p>Periodo de registro cerrado. Se conservan los pronósticos y sus resultados.</p>}
    {datos.abierto && !listo && <div>
      <p>El piloto queda pendiente. Puedes publicar igualmente. Cada estreno sin pronóstico previo queda fuera de la calificación.</p>
      {datos.incidencia === 'relleno' && <p>Falta preparar el histórico de 7 y 28 días antes del primer estreno.</p>}
      {datos.incidencia === 'publicacion' && <p>Las fechas de publicación del sensor se contradicen.</p>}
      {datos.incidencia === 'lectura' && <p>No se pudo leer el sensor. Revisa su disponibilidad.</p>}
      {datos.faltantes.map(f => <div key={f.eje}>
        {f.faltan > 0 && <small>{nombres[f.eje]} · Faltan {f.faltan} largos en el histórico.</small>}
        {!!f.huecos.length && <small>{nombres[f.eje]} · Lectura incompleta en {f.huecos.join(', ')}.</small>}
      </div>)}
    </div>}
    {datos.abierto && listo && <form className={d.form} onSubmit={guardar}>
      <label>ID de YouTube antes de publicar<input name="video" required pattern="[a-zA-Z0-9_\-]{11}" /></label>
      {ejes.map(k => <fieldset key={k}>
        <legend>{nombres[k]} · B0 {cifra(datos.base[k])}</legend>
        <div className={d.bandas}>{['p10', 'p50', 'p90'].map(p => <label key={p}>{p}
          <input type="number" name={k} step={k === ejes[2] ? 'any' : 1} min={k === ejes[2] ? undefined : 0} required />
        </label>)}</div>
      </fieldset>)}
      <button disabled={ocupado} className={d.primary}>Guardar versión previa</button>
    </form>}
    {datos.previas.length > 0 && <details>
      <summary>Versiones registradas · {datos.previas.length}</summary>
      {datos.previas.map((p, i) => <div className={d.acuerdo} key={i}>{p.video} · {p.registrado}
        {ejes.map(k => <small key={k}>{nombres[k]} · {p[k].map(cifra).join(' / ')} · B0 {cifra(p.base[k])}</small>)}</div>)}
    </details>}
    {datos.casos.map(v => <article key={v.video} className={d.ficha}>
      <b>{v.video}</b> · {v.antes ? 'Con pronóstico previo' : 'Sin pronóstico previo válido'}
      {ejes.map(k => <p key={k}>{nombres[k]} · {cifra(v.real[k])}
        {v.antes && <small>Mediana prevista {cifra(v.antes[k][1])} · B0 {cifra(v.antes.base[k])}</small>}</p>)}
      <small>Retención a los 30 segundos · {v.retencion == null ? 'Sin dato' : cifra(v.retencion * 100) + '%'}</small>
      <small>Altas atribuidas en 28 días · {cifra(v.altas)} · Piso de Polar, fuera de calificación</small>
    </article>)}
    <h3>Contraste con B0</h3>
    {datos.resumen.map(r => <p key={r.eje}>{nombres[r.eje]} · n = {r.n}
      <small>Error logarítmico medio {cifra(r.logMAE)} · B0 {cifra(r.logBase)} · Habilidad {cifra(r.habilidad)}</small>
      <small>Gana {r.gana} · Dentro del intervalo {r.cubiertos} · {r.veredicto === 'libro' ? 'Gana el libro' : r.veredicto ? 'Base igual o mejor' : 'Sin veredicto'}</small>
      {r.estrecho && <small>Intervalo demasiado estrecho.</small>}
      {!!r.sinLog && <small>Fuera del dominio logarítmico · {r.sinLog}</small>}</p>)}
    {datos.soloBase && <p>La base igualó o superó al libro en ambas ventanas de alcance. Usar solo B0.</p>}
  </details>
}

const url = URL_ESTRATEGIA + '?vista=libro'
export function LibroDecada({ reglas = false }: { reglas?: boolean }) {
  const [datos, mostrar] = useState<Registro>()
  const [editar, setEditar] = useState<string | null>(null)
  const [aviso, setAviso] = useState('')
  const [ocupado, esperar] = useState(false)
  const clave = useRef('')
  const hoy = fechaMX()
  useEffect(() => {
    const abort = new AbortController()
    fetch(url, { cache: 'no-store', signal: AbortSignal.any([abort.signal, AbortSignal.timeout(15000)]) })
      .then(r => r.ok ? r.json() : null).then(r => {
        if (!r?.activo || !r.datos) throw new Error()
        mostrar(r.datos)
        if (!r.datos.fichas.length) setEditar('nueva')
      }).catch(() => { if (!abort.signal.aborted) setAviso('No se pudo abrir el registro privado. Vuelve a abrirlo para reintentar.') })
    return () => abort.abort()
  }, [])
  if (!datos) return <p role="status">{aviso || 'Leyendo registro privado…'}</p>
  const { fichas } = datos
  if (reglas) {
    const propias = fichas.filter(a => a.resultado?.regla && !a.importada)
    return <>
      <h3>Mis reglas de estrategia</h3>
      {propias.length ? propias.map(a => <div className={d.acuerdo} key={a.id}>
        <p>{a.resultado!.regla}</p>
        <small>{fechaCorta(a.resultado!.fecha)} · {a.decision}</small>
      </div>) : <p>Al cerrar una decisión puedes guardar la regla que pondrás a prueba en la próxima.</p>}
    </>
  }
  const anteriores = leer()

  async function enviar(cambio: unknown) {
    esperar(true)
    setAviso('')
    try {
      const res = await fetch(url, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cambio), signal: AbortSignal.timeout(20000) })
      if (!res.ok) {
        setAviso(res.status === 409 ? 'El registro o la ventana cambió. Vuelve a abrir el libro.' :
          res.status === 400 ? 'Revisa fechas, textos e intervalos de menor a mayor.' : 'No se pudo guardar en el servidor.')
        return false
      }
      const r = await res.json()
      if (!r.activo || !r.datos) throw new Error()
      mostrar(r.datos)
      setAviso('Guardado en el registro privado.')
      return true
    } catch { setAviso('Sin confirmación. Vuelve a abrir el registro antes de repetir.'); return false }
    finally { esperar(false) }
  }

  async function guardar(e: FormEvent<HTMLFormElement>, id?: string) {
    e.preventDefault()
    clave.current ||= crypto.randomUUID()
    const campos = new FormData(e.currentTarget)
    if (!String(campos.get('regla') ?? '').trim()) campos.delete('regla')
    if (await enviar({ accion: id ? 'cerrar' : 'abrir', id: id ?? clave.current, ...Object.fromEntries(campos) })) {
      clave.current = ''
      setEditar(null)
    }
  }

  function exportar() {
    const enlace = document.createElement('a')
    enlace.href = URL.createObjectURL(new Blob([JSON.stringify(fichas)], { type: 'application/json' }))
    enlace.download = 'decada-' + hoy + '.json'
    enlace.click()
    setTimeout(() => URL.revokeObjectURL(enlace.href), 30000)
  }

  async function importar(archivo: File) {
    try { await enviar({ accion: 'importar', fichas: libro.parse(JSON.parse(await archivo.text())) }) }
    catch { setAviso('No se pudo leer la copia.') }
  }

  return <>
    <p>Registro privado del dueño en el servidor. Al abrirlo en otro dispositivo verás las decisiones guardadas. Cierres en Ciudad de México.</p>
    <details>
      <summary>Copia privada de las decisiones</summary>
      <p>Solo se añaden decisiones nuevas. Las copias quedan marcadas como importadas.</p>
      <button type="button" className={d.primary} disabled={!fichas.length} onClick={exportar}>Exportar JSON</button>
      <label>Importar copia<input type="file" disabled={ocupado} accept=".json,application/json" onChange={e => {
        const archivo = e.target.files?.[0]
        e.target.value = ''
        if (archivo) void importar(archivo)
      }} /></label>
    </details>
    {!anteriores && <p>La copia local no se pudo leer. Se conserva intacta.</p>}
    {anteriores?.some(a => !fichas.some(f => f.id === a.id)) && <button className={d.primary} disabled={ocupado}
      onClick={() => enviar({ accion: 'importar', fichas: anteriores })}>Incorporar decisiones de este navegador</button>}
    <Piloto datos={datos} ocupado={ocupado} enviar={enviar} />
    <p role="status">{aviso}</p>
    {editar === 'nueva' ? <form className={d.form} onSubmit={e => guardar(e)}>
      <h3>Antes de actuar</h3>
      <Campo nombre="terreno">Fin, límite que proteges y quién podría reaccionar</Campo>
      <Campo nombre="decision">¿Qué decides y qué dejas de hacer?</Campo>
      <Campo nombre="prueba">Prueba mínima y control posible</Campo>
      <Campo nombre="pronostico">Pronóstico medible y ventana de observación</Campo>
      <Campo nombre="base">Alternativa sencilla para la misma ventana</Campo>
      <Campo nombre="refutacion">¿Qué resultado te haría cambiar de opinión?</Campo>
      <Campo nombre="fuente">Fuente para comprobarlo</Campo>
      <label>Fecha de cierre<input type="date" name="cierre" required min={hoy} /></label>
      <button disabled={ocupado} className={d.primary}>Guardar pronóstico</button>
      {!!fichas.length && <button type="button" onClick={() => setEditar(null)}>Cancelar</button>}
    </form> : !editar && <button className={d.primary} onClick={() => { setEditar('nueva'); setAviso('') }}>Nueva decisión</button>}
    {fichas.map(a => <article className={d.ficha} key={a.id}>
      <small>{a.importada ? 'Copia importada · Fecha sin verificar' : 'Antes'} · {fechaCorta(a.creada)} · Cierre {fechaCorta(a.cierre)}</small>
      <h3>{a.decision}</h3>
      {a.terreno && <p><b>Terreno</b> · {a.terreno}</p>}
      {a.prueba && <p><b>Prueba</b> · {a.prueba}</p>}
      <p><b>Pronóstico</b> · {a.pronostico}</p>
      <p><b>Base</b> · {a.base}</p>
      <p><b>Refutación</b> · {a.refutacion}</p>
      <p><b>Fuente</b> · {a.fuente}</p>
      {a.resultado ? <>
        <p><b>Después · {fechaCorta(a.resultado.fecha)}</b> · {a.resultado.observado}</p>
        <p><b>Evidencia</b> · {a.resultado.evidencia}</p>
        <p><b>Aprendizaje</b> · {a.resultado.aprendizaje}</p>
        {a.resultado.regla && <p><b>Regla propia</b> · {a.resultado.regla}</p>}
      </> : a.cierre > hoy ? <small>Resultado pendiente hasta el cierre.</small>
        : editar === a.id ? <form className={d.form} onSubmit={e => guardar(e, a.id)}>
          <Campo nombre="observado">Resultado frente al pronóstico y la base</Campo>
          <Campo nombre="evidencia">Evidencia y fecha del dato</Campo>
          <Campo nombre="aprendizaje">¿Qué otra explicación queda y qué cambiarás la próxima vez?</Campo>
          <label>Regla para la próxima decisión (opcional)<textarea name="regla" maxLength={600} rows={2} /></label>
          <button disabled={ocupado} className={d.primary}>Guardar aprendizaje</button>
          <button type="button" onClick={() => setEditar(null)}>Cancelar</button>
        </form> : !editar && <button className={d.primary} onClick={() => { setEditar(a.id); setAviso('') }}>Registrar resultado</button>}
    </article>)}
  </>
}
