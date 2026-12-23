import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { adjuntarMisiones } from '../../src/lib/cabina/misiones-taller'
import { agruparMisiones, autorDe, pasosHasta, seguimientoTaller } from '../../src/features/cabina/misiones'
import { agruparPorConversacion } from '../../src/features/cabina/tablero-por-conversacion'
import { armarTablero, cuentas, totalTablero } from '../../src/features/cabina/tablero-modelo'
import type { Trabajos } from '../../src/features/cabina/trabajos-modelo'

const creado = '2026-12-19T15:00:00.000Z'
const ficha = { id:'nave', titulo:'Nave', objetivo:'Confirmar el primer vuelo', miembros:[
  { id:1, creado, rol:'Dirección', version:'A', entrega:{ turno:1, resumen:'Primera entrega', piezas:[] } },
  { id:2, creado, rol:'Señales', dirigidoPor:1 }, { id:3, creado, rol:'Revisión', evalua:1 },
] }
function panel(): Trabajos {
  return { terminales:[{ id:3, estado:'trabajando', titulo:'', cwd:'', proc:'claude', actividad:null, ultimaAccion:null, ultimas:[],
    subagente:{id:3,nombre:'Revisión',harness:'claude',encargo:'',creado,cwd:''} }],
    sfterm:false, leidoEn:creado, servidores:[], servicios:[] }
}
async function carpeta() {
  const dir = await mkdtemp(join(tmpdir(),'taller-prueba-'))
  await mkdir(join(dir, 'subagentes'))
  await writeFile(join(dir,'misiones-taller.json'),JSON.stringify([ficha]))
  await writeFile(join(dir,'subagentes.json'), JSON.stringify(ficha.miembros.map(x=>({
    id:x.id, creado, nombre:x.rol, turno:x.id===1?2:1, encargo:'PRIVADO', cerrado:x.id===3?undefined:creado,
  }))))
  await writeFile(join(dir,'subagentes/1.jsonl'),'{"arbrain":"salida","codigo":0}\n{"arbrain":"salida","codigo":1}\n')
  return dir
}
test('misiones: evaluar no suma producción y un reintento fallido no borra la entrega ni la aprueba', async()=>{
  const dir=await carpeta()
  for (const ligero of [true,false]) {
    const d=panel()
    await adjuntarMisiones(d,dir,ligero)
    const t=armarTablero(d)
    assert.equal(cuentas(t).trabajando,0)
    assert.equal(totalTablero(t),1)
    assert(!JSON.stringify(d).includes('PRIVADO'))
    if(ligero){ assert.equal(d.misiones,undefined);continue }
    const [m]=agruparMisiones(d.misiones!,t.trabajando)
    const [responsable,operador,juez]=m.miembros
    assert.equal(responsable.salida,1)
    assert.equal(responsable.entrega?.turno,1)
    assert.equal(responsable.turno,2)
    assert.equal(responsable.juicio,undefined)
    assert.equal(juez.evalua,responsable.id)
    assert.equal(juez.fila?.columna,'trabajando')
    assert.deepEqual(pasosHasta(operador,m.miembros,'dirigidoPor'),[responsable,operador])
    assert.deepEqual(pasosHasta(operador,m.miembros,'lanzadoPor'),[operador])
  }
})
test('misiones: reutilizar id con otro nacimiento no hereda rol y un nombre no crea vínculos',async()=>{
  const d=panel(),dir=await carpeta()
  d.terminales[0].subagente!.creado='2026-12-20T15:00:00.000Z'
  await adjuntarMisiones(d,dir,false)
  const t=armarTablero(d)
  assert.equal(cuentas(t).trabajando,1)
  assert.equal(agruparMisiones(d.misiones!,t.trabajando).length,2)
})
test('misiones: no admite referencias externas ni rutas de evidencia fuera de la carpeta de entrega',async()=>{
  const dir=await carpeta()
  for(const extra of [{evalua:5},{entrega:{turno:1,resumen:'Listo',piezas:[{nombre:'archivo',ruta:'arbrain/server/workspace/generated/../oculto.md'}]}}]){
    await writeFile(join(dir,'misiones-taller.json'),JSON.stringify([{...ficha,miembros:[{...ficha.miembros[0],...extra}]}]))
    await assert.rejects(()=>adjuntarMisiones(panel(),dir,false))
  }
})

test('el juez solo mantiene su fila y abre la versión evaluada aunque el autor ya haya cerrado', async () => {
  const d = panel()
  await adjuntarMisiones(d, await carpeta(), false)
  const t = armarTablero(d)
  const [grupo] = agruparPorConversacion(t)
  assert.equal(grupo.cuenta.trabajando, 0)
  assert.equal(grupo.cuenta.evaluando, 1)
  assert.equal(grupo.plegadoInicial, false)
  assert.deepEqual(grupo.resumen.map(x => x.texto), ['1 evaluación'])
  const [fila] = grupo.filas
  const { porFila, recientes } = seguimientoTaller(d.misiones!, grupo.filas)
  assert.equal(porFila.get(fila), recientes[0])
  assert.equal(autorDe(porFila.get(fila)!, Number(fila.id))?.version, 'A')
})

test('varios encargos de la misma misión conservan su versión y su evidencia sin procesos', () => {
  const miembros = [1, 2].map(id => ({
    id, creado, nombre: 'Diseño', rol: 'Autor', version: 'v' + id, cerrado: creado,
    entrega: { turno: 1, resumen: 'Entrega', piezas: [{ nombre: 'Centauro', ruta: 'arbrain/server/workspace/generated/' + id + '.png' }] },
  }))
  const misiones = [{ ...ficha, miembros }]
  const d = panel()
  d.terminales = miembros.map(a => ({ ...d.terminales[0], id: a.id, subagente: { ...d.terminales[0].subagente!, id: a.id } }))
  const { trabajando } = armarTablero(d)
  const { porFila } = seguimientoTaller(misiones, trabajando)
  assert.equal(porFila.size, 2)
  for (const f of trabajando) assert.equal(autorDe(porFila.get(f)!, Number(f.id))?.version, 'v' + f.id)
  const { recientes } = seguimientoTaller(misiones, [])
  assert.equal(recientes.length, 1)
  assert.deepEqual(recientes[0].miembros.map(a => a.entrega?.piezas[0].nombre), ['Centauro', 'Centauro'])
})

test('el juez sigue el origen de la entrega cerrada y no hereda un id reutilizado', async () => {
  const dir = await carpeta()
  for (const ligero of [true, false]) {
    const d = panel()
    const registros = ficha.miembros.map(m => ({ ...m, nombre: m.rol, origen: m.id === 1 ? 'sdk:A' : null }))
    await writeFile(join(dir, 'subagentes.json'), JSON.stringify(registros))
    await adjuntarMisiones(d, dir, ligero)
    assert.equal(d.terminales[0].subagente?.origen, 'sdk:A')
    assert.equal(d.terminales[0].subagente?.nombreEvaluado, 'Dirección')
    assert.equal(armarTablero(d, 'A').trabajando.length, 1)
    assert.equal(armarTablero(d, 'B').trabajando.length, 0)
    registros[0].creado = '2026-12-20T15:00:00.000Z'
    await writeFile(join(dir, 'subagentes.json'), JSON.stringify(registros))
    const nuevo = panel()
    await adjuntarMisiones(nuevo, dir, ligero)
    assert.equal(nuevo.terminales[0].subagente?.evaluacionDe, undefined)
  }
})
