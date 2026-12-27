import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { crearVozIdiomas, ejecutarPowerShell } from '../../server/src/cliente/voz-idiomas'
import { capacidadesFaltantes, estadoLocales, LOCALES_VOZ } from '../../server/src/cliente/voz-idiomas-lista'

const soloWindows = { skip: process.platform !== 'win32' ? 'solo en Windows (CI plataforma-windows)' : false }

test('Windows real: detecta voces SAPI/WinRT y el OCR sin instalar nada', soloWindows, async () => {
  let elevados = 0
  const voz = crearVozIdiomas({
    plataforma: 'win32',
    ejecutar: async (archivo, args, op) => {
      if (op.env?.ARBRAIN_VOZ_ORDEN !== undefined || args.some((a) => /RunAs/.test(a))) { elevados++; return { codigo: 1, salida: '', error: 'prohibido en la prueba' } }
      return ejecutarPowerShell(archivo, args, op)
    },
  })
  const d = await voz.detectar()
  assert.ok(d, 'la detección devolvió algo legible')
  assert.ok(d.sapi.length + d.winrt.length > 0, `Windows trae al menos una voz: ${JSON.stringify(d)}`)
  assert.ok(d.ocr.length > 0, `Windows trae al menos un idioma de OCR: ${JSON.stringify(d)}`)
  for (const t of [...d.sapi, ...d.winrt, ...d.ocr]) assert.match(t, /^[A-Za-z]{2,3}(-[A-Za-z0-9]+)*$/)
  const estado = estadoLocales(d, LOCALES_VOZ.map((l) => l.id))
  for (const l of LOCALES_VOZ) assert.equal(typeof estado[l.id]?.voz, 'boolean')
  for (const c of capacidadesFaltantes(estado)) assert.match(c, /^Language\.(TextToSpeech|OCR)~~~[a-z]{2}-[A-Z]{2}~0\.0\.1\.0$/)
  assert.equal(elevados, 0, 'detectar nunca pide administrador')
})
