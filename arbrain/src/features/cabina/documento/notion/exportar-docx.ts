/**
 * .md → .docx mínimo y válido (fase 3, 7 dic 2026), sin dependencias nuevas: el zip lo arma `fflate` (ya en el repo) y el
 * XML se escribe aquí. Cubre lo que el editor produce: títulos (Heading1-3), párrafos, listas con viñeta y numeradas
 * (con sangría por nivel), casillas (☐/☑), citas, callouts como párrafo sombreado con su título en negrita, bloques de
 * código en monoespaciada, tablas, separadores y en línea negrita, cursiva, tachado, código, resaltado y enlaces (como
 * texto). Las imágenes se dejan como su texto alternativo. El frontmatter, los comentarios HTML y las marcas de
 * sugerencia no viajan: una sugerencia pendiente se exporta como estaba el texto ANTES de ella.
 *
 * PDF no se genera aquí: la interfaz usa `window.print` con su CSS de impresión. Puro (sin fs): lo prueban en node.
 */
import { strToU8, zipSync } from 'fflate'
import { partirFrontmatter } from '../frontmatter'

type Run = { t: string; b?: boolean; i?: boolean; s?: boolean; code?: boolean; mark?: boolean }
type Bloque =
  | { k: 'h'; nivel: number; runs: Run[] }
  | { k: 'p'; runs: Run[]; estilo?: 'cita' | 'callout' | 'codigo'; tituloCallout?: boolean }
  | { k: 'li'; runs: Run[]; nivel: number; numerada: boolean; lista: number }
  | { k: 'tabla'; filas: Run[][][] }
  | { k: 'hr' }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Sugerencias CriticMarkup: el texto queda como antes de la sugerencia. */
function sinSugerencias(s: string): string {
  return s
    .replace(/\{>>[\s\S]*?<<\}/g, '')
    .replace(/\{\+\+[\s\S]*?\+\+\}/g, '')
    .replace(/\{--([\s\S]*?)--\}/g, '$1')
    .replace(/\{~~([\s\S]*?)~>[\s\S]*?~~\}/g, '$1')
}

/** En línea → runs con formato. */
export function enLinea(s: string): Run[] {
  const texto = s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g, (_, n: string, a?: string) => a ?? n)
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<\/?u>/g, '')
    .replace(/<mark[^>]*>([\s\S]*?)<\/mark>/g, '==$1==')
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<[^>]+>/g, '')
  const out: Run[] = []
  const st = { b: false, i: false, s: false, mark: false }
  let buf = ''
  const flush = () => { if (buf) out.push({ t: buf, ...(st.b ? { b: true } : {}), ...(st.i ? { i: true } : {}), ...(st.s ? { s: true } : {}), ...(st.mark ? { mark: true } : {}) }); buf = '' }
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i], dos = texto.slice(i, i + 2)
    if (c === '\\' && i + 1 < texto.length && /[\\`*_{}[\]()#+\-.!>|~=]/.test(texto[i + 1])) { buf += texto[++i]; continue }
    if (c === '`') {
      const fin = texto.indexOf('`', i + 1)
      if (fin > i) { flush(); out.push({ t: texto.slice(i + 1, fin), code: true }); i = fin; continue }
    }
    if (dos === '**' || dos === '__') { flush(); st.b = !st.b; i++; continue }
    if (dos === '~~') { flush(); st.s = !st.s; i++; continue }
    if (dos === '==') { flush(); st.mark = !st.mark; i++; continue }
    if ((c === '*' || c === '_') && (st.i || /\S/.test(texto[i + 1] ?? '')) && !(c === '_' && /\w/.test(texto[i - 1] ?? '') && /\w/.test(texto[i + 1] ?? ''))) { flush(); st.i = !st.i; continue }
    buf += c
  }
  flush()
  return out
}

/** .md → bloques. */
export function bloques(md: string): Bloque[] {
  const { cuerpo } = partirFrontmatter(md.replace(/\r\n?/g, '\n'))
  const lineas = sinSugerencias(cuerpo.replace(/<!--[\s\S]*?-->/g, '')).split('\n')
  const out: Bloque[] = []
  let parrafo: string[] = []
  let lista = 0, enLista = false
  const cerrarP = () => { if (parrafo.length) { out.push({ k: 'p', runs: enLinea(parrafo.join(' ')) }); parrafo = [] } }
  for (let n = 0; n < lineas.length; n++) {
    const l = lineas[n]
    const valla = /^ {0,3}(`{3,}|~{3,})/.exec(l)
    if (valla) {
      cerrarP(); enLista = false
      const marca = valla[1][0].repeat(3)
      const cod: string[] = []
      for (n++; n < lineas.length && !lineas[n].trim().startsWith(marca); n++) cod.push(lineas[n])
      for (const c of cod.length ? cod : ['']) out.push({ k: 'p', runs: [{ t: c, code: true }], estilo: 'codigo' })
      continue
    }
    if (!l.trim()) { cerrarP(); if (enLista && !/^\s*(?:[-*+]|\d+[.)])\s/.test(lineas[n + 1] ?? '')) enLista = false; continue }
    const h = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l)
    if (h) { cerrarP(); enLista = false; out.push({ k: 'h', nivel: Math.min(3, h[1].length), runs: enLinea(h[2]) }); continue }
    if (/^ {0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/.test(l)) { cerrarP(); enLista = false; out.push({ k: 'hr' }); continue }
    if (/^ {0,3}>/.test(l)) {
      cerrarP(); enLista = false
      const grupo: string[] = []
      for (; n < lineas.length && /^ {0,3}>/.test(lineas[n]); n++) grupo.push(lineas[n].replace(/^ {0,3}>[ \t]?/, ''))
      n--
      const callout = /^\[!([\w-]+)\][+-]?[ \t]*(.*)$/.exec(grupo[0] ?? '')
      if (callout) {
        const titulo = callout[2].trim() || callout[1].charAt(0).toUpperCase() + callout[1].slice(1)
        out.push({ k: 'p', runs: [{ t: titulo, b: true }], estilo: 'callout', tituloCallout: true })
        for (const p of juntar(grupo.slice(1))) out.push({ k: 'p', runs: enLinea(p.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '• ')), estilo: 'callout' })
      } else for (const p of juntar(grupo)) out.push({ k: 'p', runs: enLinea(p), estilo: 'cita' })
      continue
    }
    if (/^ {0,3}\|/.test(l)) {
      cerrarP(); enLista = false
      const filas: Run[][][] = []
      for (; n < lineas.length && /^ {0,3}\|/.test(lineas[n]); n++) {
        if (/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lineas[n])) continue
        const celdas = lineas[n].trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map(c => enLinea(c.trim().replace(/\\\|/g, '|')))
        filas.push(celdas)
      }
      n--
      if (filas.length) out.push({ k: 'tabla', filas })
      continue
    }
    const li = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/.exec(l)
    if (li) {
      cerrarP()
      const numerada = /\d/.test(li[2])
      if (!enLista) { lista++; enLista = true }
      const nivel = Math.min(4, Math.floor(li[1].replace(/\t/g, '  ').length / 2))
      let cuerpoLi = li[3]
      const casilla = /^\[([ xX])\]\s+(.*)$/.exec(cuerpoLi)
      if (casilla) cuerpoLi = `${casilla[1] === ' ' ? '☐' : '☑'} ${casilla[2]}`
      out.push({ k: 'li', runs: enLinea(cuerpoLi), nivel, numerada: numerada && !casilla, lista })
      continue
    }
    if (enLista && /^\s{2,}\S/.test(l)) { const ult = out[out.length - 1]; if (ult?.k === 'li') { ult.runs.push({ t: ' ' }, ...enLinea(l.trim())); continue } }
    enLista = false
    parrafo.push(l.trim())
  }
  cerrarP()
  return out
}

/** Líneas de una cita → párrafos (separados por línea en blanco). */
function juntar(lineas: string[]): string[] {
  const out: string[] = []
  let cur: string[] = []
  for (const l of lineas) { if (!l.trim()) { if (cur.length) out.push(cur.join(' ')); cur = [] } else cur.push(l.trim()) }
  if (cur.length) out.push(cur.join(' '))
  return out
}

function runXml(r: Run): string {
  const pr = [r.b && '<w:b/>', r.i && '<w:i/>', r.s && '<w:strike/>', r.code && '<w:rFonts w:ascii="Menlo" w:hAnsi="Menlo" w:cs="Menlo"/><w:sz w:val="20"/>', r.mark && '<w:highlight w:val="yellow"/>'].filter(Boolean).join('')
  const partes = r.t.split('\n')
  return partes.map((t, i) => `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`).join('')
}

const SOMBRA = '<w:shd w:val="clear" w:color="auto" w:fill="EEF2F7"/>'

function bloqueXml(b: Bloque, numId: (lista: number, numerada: boolean) => number): string {
  if (b.k === 'hr') return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BBBBBB"/></w:pBdr></w:pPr></w:p>'
  if (b.k === 'h') return `<w:p><w:pPr><w:pStyle w:val="Heading${b.nivel}"/></w:pPr>${b.runs.map(runXml).join('')}</w:p>`
  if (b.k === 'li') return `<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="${b.nivel}"/><w:numId w:val="${numId(b.lista, b.numerada)}"/></w:numPr></w:pPr>${b.runs.map(runXml).join('')}</w:p>`
  if (b.k === 'tabla') {
    const ancho = Math.max(...b.filas.map(f => f.length))
    const filas = b.filas.map((f, i) => `<w:tr>${Array.from({ length: ancho }, (_, c) => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/>${i === 0 ? SOMBRA : ''}</w:tcPr><w:p>${(f[c] ?? []).map(r => runXml(i === 0 ? { ...r, b: true } : r)).join('')}</w:p></w:tc>`).join('')}</w:tr>`).join('')
    return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(x => `<w:${x} w:val="single" w:sz="4" w:space="0" w:color="BBBBBB"/>`).join('')}</w:tblBorders></w:tblPr><w:tblGrid>${'<w:gridCol/>'.repeat(ancho)}</w:tblGrid>${filas}</w:tbl><w:p/>`
  }
  const ppr = b.estilo === 'callout' ? `<w:pPr>${SOMBRA}<w:spacing w:before="0" w:after="${b.tituloCallout ? 0 : 60}"/><w:ind w:left="240" w:right="240"/></w:pPr>`
    : b.estilo === 'cita' ? '<w:pPr><w:pStyle w:val="Quote"/></w:pPr>'
    : b.estilo === 'codigo' ? '<w:pPr><w:spacing w:before="0" w:after="0"/><w:shd w:val="clear" w:color="auto" w:fill="F4F4F4"/></w:pPr>' : ''
  return `<w:p>${ppr}${b.runs.map(runXml).join('')}</w:p>`
}

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'

const ESTILOS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="es-MX"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="100"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="40"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="BBBBBB"/></w:pBdr><w:ind w:left="360"/></w:pPr><w:rPr><w:i/><w:color w:val="555555"/></w:rPr></w:style>
<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
</w:styles>`

function numeracion(listas: { id: number; numerada: boolean }[]): string {
  const nivel = (i: number, numerada: boolean) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${numerada ? (i % 2 ? 'lowerLetter' : 'decimal') : 'bullet'}"/><w:lvlText w:val="${numerada ? `%${i + 1}.` : ['•', '◦', '▪'][i % 3]}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 + i * 360}" w:hanging="360"/></w:pPr></w:lvl>`
  const abstractos = listas.map(l => `<w:abstractNum w:abstractNumId="${l.id}"><w:multiLevelType w:val="hybridMultilevel"/>${[0, 1, 2, 3, 4].map(i => nivel(i, l.numerada)).join('')}</w:abstractNum>`).join('')
  const nums = listas.map(l => `<w:num w:numId="${l.id}"><w:abstractNumId w:val="${l.id}"/></w:num>`).join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:numbering ${NS}>${abstractos}${nums}</w:numbering>`
}

/** El document.xml (exportado para las pruebas). */
export function documentoXml(md: string): { xml: string; listas: { id: number; numerada: boolean }[] } {
  const listas: { id: number; numerada: boolean }[] = []
  const ids = new Map<string, number>()
  const numId = (lista: number, numerada: boolean) => {
    const k = `${lista}-${numerada}`
    let id = ids.get(k)
    if (!id) { id = ids.size + 1; ids.set(k, id); listas.push({ id, numerada }) }
    return id
  }
  const cuerpo = bloques(md).map(b => bloqueXml(b, numId)).join('')
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${NS}><w:body>${cuerpo || '<w:p/>'}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`
  return { xml, listas }
}

/** .md → bytes de un .docx. `titulo` va a las propiedades del documento. */
export function mdADocx(md: string, titulo = 'Documento', ahora = new Date()): Uint8Array {
  const { xml, listas } = documentoXml(md)
  const conNumeracion = listas.length > 0
  const tipos = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>${conNumeracion ? '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' : ''}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`
  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${conNumeracion ? '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' : ''}</Relationships>`
  const fecha = ahora.toISOString().replace(/\.\d{3}Z$/, 'Z')
  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(titulo)}</dc:title><dc:creator>Arbrain</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${fecha}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${fecha}</dcterms:modified></cp:coreProperties>`
  const archivos: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(tipos),
    '_rels/.rels': strToU8(rels),
    'word/_rels/document.xml.rels': strToU8(docRels),
    'word/document.xml': strToU8(xml),
    'word/styles.xml': strToU8(ESTILOS),
    'docProps/core.xml': strToU8(core),
  }
  if (conNumeracion) archivos['word/numbering.xml'] = strToU8(numeracion(listas))
  return zipSync(archivos, { level: 6, mtime: ahora })
}
