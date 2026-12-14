// Selector de modelos al estilo T3 Code (11 dic 2026): lógica pura del front (lib/proveedores.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  FAVORITOS, cabeEnConversacion, claveModelo, espacioDeInicio, esfuerzoEfectivo, filasVisibles, modeloDelEspacio, nombreProveedor,
  pestanaInicial, pestanaVecina, proveedorDelEspacio, recuerdaModelo, ventanaCorta, type Proveedor,
} from '../../src/features/chat/lib/proveedores'

const modelo = (id: string, nombre: string, espacio: string | null, esfuerzos = ['low', 'medium', 'high']) => ({ id, nombre, espacio, esfuerzos, esfuerzoDefault: esfuerzos.includes('medium') ? 'medium' : esfuerzos[0] ?? null })
const prov = (over: Partial<Proveedor> & Pick<Proveedor, 'id'>): Proveedor => ({
  harness: 'claude', etiqueta: 'Claude', cuenta: null, facturacion: 'suscripcion', alias: null, mismaCuentaQue: null,
  estado: { conectado: true, plan: 'Max', detalle: null }, modelos: [], ...over,
})

const LISTA: Proveedor[] = [
  prov({ id: 'claude-default', cuenta: 'default', alias: 'g00', modelos: [modelo('claude-opus-5-5', 'Opus 5.5', 'default'), modelo('claude-sonnet-5-5', 'Sonnet 5.5', 'default')] }),
  prov({ id: 'claude-bro', cuenta: 'bro', alias: 'yt', estado: { conectado: false, detalle: 'Sin sesión' } }),
  prov({ id: 'chatgpt-codex', harness: 'codex', etiqueta: 'ChatGPT', cuenta: 'codex', alias: 'yt', estado: { conectado: true, plan: 'Plus' }, modelos: [
    modelo('gpt-6.3-astra', 'GPT-6.3 Astra', 'codex', ['low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent']), modelo('gpt-6.2-sol', 'GPT-6.2 Sol', 'codex')] }),
  prov({ id: 'openrouter', harness: 'codex', etiqueta: 'OpenRouter', facturacion: 'por-uso', estado: { conectado: true, plan: 'Pago por uso' }, modelos: [
    modelo('deepseek-v4.1-flash', 'DeepSeek V4.1 Flash', 'deepseek'), modelo('gpt-6-luna', 'GPT-6 Luna', 'gpt-luna')] }),
]

test('nombre del proveedor: arnés + alias de la cuenta; lo que se paga por uso, sin alias', () => {
  assert.deepEqual(LISTA.map(nombreProveedor), ['Claude g00', 'Claude yt', 'ChatGPT yt', 'OpenRouter'])
  assert.equal(nombreProveedor(prov({ id: 'x', cuenta: 'bro' })), 'Claude bro', 'sin correo leído: el espacio, nunca un plan inventado')
})

test('Antigravity: su espacio se llama como él, así que no lleva marca; elegirlo desde otra cuenta abre conversación nueva', () => {
  const ag = prov({ id: 'antigravity', harness: 'antigravity', etiqueta: 'Antigravity', cuenta: 'antigravity', estado: { conectado: true, plan: 'Gemini 96 % semanal', detalle: 'Cuenta de Google' },
    modelos: [modelo('gemini-4-hydrogen', 'Gemini 4 Hydrogen', 'antigravity', ['low', 'medium', 'high', 'xhigh'])] })
  assert.equal(nombreProveedor(ag), 'Antigravity')
  const lista = [...LISTA, ag]
  assert.equal(proveedorDelEspacio(lista, 'antigravity')?.id, 'antigravity')
  assert.equal(cabeEnConversacion(ag.modelos[0], 'default'), false)
  assert.equal(cabeEnConversacion(ag.modelos[0], 'antigravity'), true)
  assert.equal(espacioDeInicio(lista, { motor: 'antigravity' }), 'antigravity')
  assert.deepEqual(filasVisibles(lista, 'antigravity', '', new Set()).map(f => f.modelo.id), ['gemini-4-hydrogen'])
  assert.deepEqual(filasVisibles(lista, 'x', 'hydrogen', new Set()).map(f => f.proveedor.id), ['antigravity'])
})

test('el proveedor y el modelo de la conversación salen de su espacio', () => {
  assert.equal(proveedorDelEspacio(LISTA, 'codex')?.id, 'chatgpt-codex')
  assert.equal(proveedorDelEspacio(LISTA, 'deepseek')?.id, 'openrouter')
  assert.equal(modeloDelEspacio(LISTA[0], 'default', 'claude-opus-5-5[1m]')?.nombre, 'Opus 5.5')
  assert.equal(modeloDelEspacio(LISTA[3], 'gpt-luna', null)?.id, 'gpt-6-luna', 'un espacio de un solo modelo no necesita /model')
})

test('cambiar de proveedor nunca cabe en la conversación; cambiar de modelo del mismo, sí', () => {
  assert.equal(cabeEnConversacion(LISTA[2].modelos[0], 'codex'), true)
  assert.equal(cabeEnConversacion(LISTA[2].modelos[0], 'default'), false)
  assert.equal(cabeEnConversacion(LISTA[3].modelos[0], 'gpt-luna'), false)
})

test('lista: un proveedor desconectado no ofrece filas; favoritos arriba dentro de su proveedor', () => {
  const fav = new Set([claveModelo('chatgpt-codex', 'gpt-6.2-sol')])
  assert.deepEqual(filasVisibles(LISTA, 'claude-bro', '', fav), [])
  assert.deepEqual(filasVisibles(LISTA, 'chatgpt-codex', '', fav).map(f => f.modelo.id), ['gpt-6.2-sol', 'gpt-6.3-astra'])
  assert.deepEqual(filasVisibles(LISTA, FAVORITOS, '', fav).map(f => f.modelo.id), ['gpt-6.2-sol'])
})

test('búsqueda en todos los proveedores: palabras del modelo y del proveedor', () => {
  const sin = new Set<string>()
  assert.deepEqual(filasVisibles(LISTA, 'claude-default', 'astra', sin).map(f => f.modelo.id), ['gpt-6.3-astra'])
  assert.deepEqual(filasVisibles(LISTA, 'claude-default', 'gpt', sin).map(f => f.modelo.id), ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6-luna'])
  assert.deepEqual(filasVisibles(LISTA, 'claude-default', 'sol chatgpt', sin).map(f => f.modelo.id), ['gpt-6.2-sol'])
  assert.deepEqual(filasVisibles(LISTA, 'claude-default', 'opus', sin).map(f => f.proveedor.id), ['claude-default'])
  assert.deepEqual(filasVisibles(LISTA, 'claude-default', 'zzz', sin), [])
})

test('pestaña inicial: la del proveedor activo; Favoritos solo en conversación nueva con favoritos elegibles', () => {
  const fav = new Set([claveModelo('claude-default', 'claude-opus-5-5')])
  assert.equal(pestanaInicial(LISTA, 'codex', new Set(), false), 'chatgpt-codex')
  assert.equal(pestanaInicial(LISTA, 'codex', fav, false), FAVORITOS)
  assert.equal(pestanaInicial(LISTA, 'codex', fav, true), 'chatgpt-codex')
})

test('⌘⇧↑↓ recorre Favoritos y los proveedores listos, con vuelta; se salta los desconectados', () => {
  assert.equal(pestanaVecina(LISTA, 'claude-default', 1), 'chatgpt-codex')
  assert.equal(pestanaVecina(LISTA, 'openrouter', 1), FAVORITOS)
  assert.equal(pestanaVecina(LISTA, FAVORITOS, -1), 'openrouter')
})

test('esfuerzo: el elegido solo si el modelo lo anuncia; si no, su default', () => {
  assert.equal(esfuerzoEfectivo(LISTA[2].modelos[0], 'persistent'), 'persistent')
  assert.equal(esfuerzoEfectivo(LISTA[2].modelos[1], 'persistent'), 'medium')
  assert.equal(ventanaCorta(1_050_000), '1.05M')
  assert.equal(ventanaCorta(400_000), '400K')
  assert.equal(ventanaCorta(null), null)
})

test('conversación nueva: nace en el último proveedor usado si sigue conectado (también ChatGPT)', () => {
  assert.equal(espacioDeInicio(LISTA, { motor: 'codex' }), 'codex')
  assert.equal(espacioDeInicio(LISTA, { motor: 'bro' }), null, 'desconectado: decide la lógica anterior')
  assert.equal(espacioDeInicio(LISTA, { motor: 'abliterated' }), null, 'sin filtro nunca se recuerda')
  assert.equal(espacioDeInicio(null, { motor: 'codex' }), null)
  assert.equal(recuerdaModelo(LISTA, 'codex'), true)
  assert.equal(recuerdaModelo(LISTA, 'deepseek'), false)
})

test('el chat usa el selector nuevo anclado a su chip y ⌘⇧M; el selector trae su aviso MIT de T3 Code', () => {
  const chat = readFileSync(new URL('../../src/features/chat/components/ChatPanel.tsx', import.meta.url), 'utf8')
  assert.match(chat, /<SelectorModelos[\s\S]*ancla=\{modelChipRef\}/)
  assert.match(chat, /e\.code !== 'KeyM'/)
  assert.ok(!/<ModelPicker\b/.test(chat) && !/<EffortSlider\b/.test(chat), 'un solo control: modelo y esfuerzo juntos')
  const selector = readFileSync(new URL('../../src/features/chat/components/SelectorModelos.tsx', import.meta.url), 'utf8')
  assert.match(selector, /T3 Code \(MIT, © 2026 T3 Tools Inc\./)
  assert.match(selector, /<PopoverAnclado[\s\S]*ancla=\{props\.ancla\}/)
  assert.match(selector, /data-popover-scroll/)
})
