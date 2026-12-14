// «Ver tu cerebro › Campos» (6 dic 2026): el clasificador léxico y su pasada incremental por huella.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  CAMPO_RESPALDO, ESQUEMA_CLASIFICACION, METODO, clasificar, compilarLexico, leerArchivo, normalizar, reclasificar,
} from '../../src/features/cerebro/campos/clasificar'

const CAMPOS = [
  { id: 'marketing', nombre: 'Marketing' },
  { id: 'cuerpo', nombre: 'Tu cuerpo y tu cerebro' },
  { id: 'computacion-ia', nombre: 'Computación e IA' },
  { id: 'economia', nombre: 'Economía' },
  { id: 'historia', nombre: 'Historia' },
]
const ids = CAMPOS.map((c) => c.id)
const lx = compilarLexico(CAMPOS)
const sha1 = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 16)

test('normaliza acentos y mayúsculas', () => {
  assert.equal(normalizar('Nutrición ÁGIL'), 'nutricion agil')
})

test('cada memoria cae en el campo de su vocabulario (título, archivo y cuerpo)', () => {
  const gym = clasificar({ id: 'memory/user/rutina-gym-930-2026-10-13.md', titulo: 'Rutina de gym', contenido: 'Entrenamiento de 9:30 a 12, proteína, dormir 21:30 y ayuno.' }, lx, ids)
  assert.equal(gym.campos[0], 'cuerpo')
  const embudo = clasificar({ id: 'memory/project/embudo-youtube.md', titulo: 'El embudo del canal', contenido: 'Miniatura, CTR, retención y la oferta del lanzamiento con su garantía.' }, lx, ids)
  assert.equal(embudo.campos[0], 'marketing')
  const cron = clasificar({ id: 'memory/feedback/cron-launchd.md', titulo: 'Crons en launchd', contenido: 'El script del cron se despliega con git push; el daemon corre en el servidor.' }, lx, ids)
  assert.equal(cron.campos[0], 'computacion-ia')
  assert.ok(!gym.porDefecto && !embudo.porDefecto && !cron.porDefecto)
})

test('1 o 2 campos: el segundo entra solo si pesa al menos 45 % del primero', () => {
  const mixta = clasificar({ id: 'memory/project/precio-oferta.md', titulo: 'Precio de la oferta y MRR', contenido: 'El embudo, la miniatura y el lanzamiento venden; el MRR y el cobro dicen si el precio sostiene el negocio.' }, lx, ids)
  assert.equal(mixta.campos.length, 2)
  assert.deepEqual([...mixta.campos].sort(), ['economia', 'marketing'])
  const pura = clasificar({ id: 'memory/user/x.md', titulo: 'Sauna y frío', contenido: 'Sauna, frío, sueño, proteína y gym cada mañana.' }, lx, ids)
  assert.deepEqual(pura.campos, ['cuerpo'])
})

test('sin señal va al respaldo y queda marcada «porDefecto»; nunca a un campo que no existe', () => {
  const nada = clasificar({ id: 'memory/user/zzz.md', titulo: 'Zzz', contenido: 'Lorem ipsum dolor sit amet.' }, lx, ids)
  assert.deepEqual(nada.campos, [CAMPO_RESPALDO])
  assert.equal(nada.porDefecto, true)
  const sinRespaldo = clasificar({ id: 'memory/user/zzz.md', titulo: 'Zzz', contenido: 'Lorem ipsum.' }, lx, ['historia'])
  assert.deepEqual(sinRespaldo.campos, ['historia'])
})

test('un campo nuevo sin léxico propio se reconoce por su nombre', () => {
  const campos = [...CAMPOS, { id: 'astronomia', nombre: 'Astronomía y cosmología' }]
  const r = clasificar({ id: 'memory/user/telescopio.md', titulo: 'Astronomía de patio', contenido: 'La astronomía y la cosmología me encantan; telescopio nuevo.' }, compilarLexico(campos), campos.map((c) => c.id))
  assert.equal(r.campos[0], 'astronomia')
})

test('incremental: solo se clasifica lo nuevo o cambiado; lo fijado a mano no se toca; lo borrado se olvida', () => {
  const m1 = { id: 'memory/user/gym.md', titulo: 'Gym', contenido: 'gym proteína dormir' }
  const m2 = { id: 'memory/project/embudo.md', titulo: 'Embudo', contenido: 'embudo oferta miniatura' }
  const m3 = { id: 'memory/project/viejo.md', titulo: 'Viejo', contenido: 'historia del imperio romano' }
  const a = reclasificar({}, [m1, m2, m3], CAMPOS, sha1)
  assert.equal(a.archivo.esquema, ESQUEMA_CLASIFICACION)
  assert.equal(a.archivo.metodo, METODO)
  assert.deepEqual({ nuevas: a.resumen.nuevas, conservadas: a.resumen.conservadas }, { nuevas: 3, conservadas: 0 })
  assert.equal(a.cambio, true)

  const b = reclasificar(leerArchivo(JSON.parse(JSON.stringify(a.archivo))), [m1, m2, m3], CAMPOS, sha1)
  assert.deepEqual({ nuevas: b.resumen.nuevas, cambiadas: b.resumen.cambiadas, conservadas: b.resumen.conservadas }, { nuevas: 0, cambiadas: 0, conservadas: 3 })
  assert.equal(b.cambio, false, 'sin cambios no se reescribe el archivo')

  // Daniel fija m2 a mano en historia; m1 cambia; m3 desaparece
  const previo = leerArchivo(JSON.parse(JSON.stringify(b.archivo)))
  previo[m2.id] = { ...previo[m2.id], campos: ['historia'], fijo: true }
  const c = reclasificar(previo, [{ ...m1, titulo: 'Embudo', contenido: 'embudo de ventas, oferta y miniatura' }, m2], CAMPOS, sha1)
  assert.deepEqual({ cambiadas: c.resumen.cambiadas, fijas: c.resumen.fijas, borradas: c.resumen.borradas }, { cambiadas: 1, fijas: 1, borradas: 1 })
  assert.deepEqual(c.archivo.memorias[m2.id].campos, ['historia'])
  assert.equal(c.archivo.memorias[m1.id].campos[0], 'marketing')
  assert.equal(c.archivo.memorias[m3.id], undefined)
})

test('si cambia la lista de campos, la huella cambia y se reclasifica todo', () => {
  const m = { id: 'memory/user/gym.md', titulo: 'Gym', contenido: 'gym proteína' }
  const a = reclasificar({}, [m], CAMPOS, sha1)
  const b = reclasificar(a.archivo.memorias, [m], [...CAMPOS, { id: 'nuevo', nombre: 'Nuevo campo' }], sha1)
  assert.equal(b.resumen.cambiadas, 1)
})

test('un archivo previo roto o de otro esquema no tumba nada: se reclasifica', () => {
  assert.deepEqual(leerArchivo(null), {})
  assert.deepEqual(leerArchivo({ esquema: 'otro', memorias: {} }), {})
  assert.deepEqual(leerArchivo({ esquema: ESQUEMA_CLASIFICACION, memorias: { x: { hash: 3 } } }), {})
})
