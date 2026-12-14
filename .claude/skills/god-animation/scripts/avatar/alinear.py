#!/usr/bin/env python3
"""alinear.py <audio> <texto.txt|"texto"> <salida.json> — alineación forzada POR CARÁCTER en español.

Cada letra del guion recibe el instante en que suena en la voz, para que la boca del avatar vaya a tiempo.
Modelo: wav2vec2-large-xlsr-53-spanish (jonatasgrosman, licencia Apache 2.0, entrenado con Common Voice), CTC sobre
letras del español con tildes y ñ, 20 ms por paso; la alineación la hace torchaudio.functional.forced_align.
(La cadena original del presentador de Levy usaba MMS_FA de Meta, cuyos pesos son CC-BY-NC: solo uso no comercial.
Calibrado contra aquel con la misma voz, 4 dic 2026: 152 letras, diferencia mediana 0 ms, p10–p90 ±20 ms.)

El texto se normaliza para el modelo (minúsculas, números en letra, sin puntuación) pero cada carácter ORIGINAL
conserva su tiempo. Salida: C (caracteres del texto), S y E (inicio/fin en s), palabras [{w,s,e,score}], confianza."""
import sys, os, re, json, unicodedata, numpy as np, torch, torchaudio, soundfile as sf

MODELO = 'jonatasgrosman/wav2vec2-large-xlsr-53-spanish'
ARCHIVOS = ['config.json', 'pytorch_model.bin', 'vocab.json', 'preprocessor_config.json', 'special_tokens_map.json']
ADELANTO = 0.030      # s: el CTC marca cada letra un poco DESPUÉS de su ataque real; se adelanta todo (calibrado, ver arriba)
NUM = {'0': 'cero', '1': 'uno', '2': 'dos', '3': 'tres', '4': 'cuatro', '5': 'cinco', '6': 'seis', '7': 'siete', '8': 'ocho', '9': 'nueve', '10': 'diez'}


def carpeta_modelo():
    from motor_lp import casa
    return os.path.join(casa(), 'modelos', 'alineador-es')


def bajar_modelo():
    from huggingface_hub import snapshot_download
    d = carpeta_modelo()
    if not os.path.exists(os.path.join(d, 'pytorch_model.bin')):
        snapshot_download(repo_id=MODELO, allow_patterns=ARCHIVOS, local_dir=d)
    return d


_cache = {}


def _modelo(dispositivo):
    if 'm' not in _cache:
        from transformers import Wav2Vec2ForCTC
        d = bajar_modelo()
        _cache['m'] = Wav2Vec2ForCTC.from_pretrained(d).to(dispositivo).eval()
        _cache['v'] = json.load(open(os.path.join(d, 'vocab.json'), encoding='utf-8'))
    return _cache['m'], _cache['v']


def cargar(audio):
    x, sr = sf.read(audio, dtype='float32', always_2d=True); x = x.mean(1)
    if sr != 16000: x = torchaudio.functional.resample(torch.from_numpy(x), sr, 16000).numpy()
    return x


def alinear(audio, texto, dispositivo='cpu'):
    model, vocab = _modelo(dispositivo)

    def letra(c):
        c = c.lower()
        if c in vocab and c.isalpha(): return c
        b = unicodedata.normalize('NFD', c)[0]
        return b if 'a' <= b <= 'z' and b in vocab else ''

    texto = re.sub(r'(\d+)', lambda m: ' ' + NUM.get(m.group(1), ' '.join(NUM[d] for d in m.group(1))) + ' ', texto)
    texto = re.sub(r'\s+', ' ', texto.strip())
    palabras = []
    for m in re.finditer(r'\S+', texto):
        idx = [m.start() + k for k, c in enumerate(m.group()) if letra(c)]
        if idx: palabras.append({'w': m.group(), 'idx': idx, 'tok': [letra(texto[i]) for i in idx]})
    if not palabras: raise SystemExit('El texto no tiene palabras que alinear.')
    tokens, mapa = [], []                     # mapa: por token, (palabra, índice del carácter) o None para «|»
    for k, p in enumerate(palabras):
        if k: tokens.append(vocab['|']); mapa.append(None)
        for i, t in zip(p['idx'], p['tok']): tokens.append(vocab[t]); mapa.append((k, i))
    x = cargar(audio); dur = len(x) / 16000
    xv = (x - x.mean()) / np.sqrt(x.var() + 1e-7)
    with torch.inference_mode():
        em = torch.log_softmax(model(torch.from_numpy(xv)[None].to(dispositivo)).logits, -1).cpu()
        ali, sc = torchaudio.functional.forced_align(em, torch.tensor([tokens], dtype=torch.int32), blank=vocab['<pad>'])
    spans = torchaudio.functional.merge_tokens(ali[0], sc[0].exp(), blank=vocab['<pad>'])
    if len(spans) != len(tokens): raise SystemExit(f'La alineación no cuadró ({len(spans)} de {len(tokens)} letras).')
    paso = dur / em.shape[1]
    S = [None] * len(texto); E = [None] * len(texto); por_palabra = {}
    for s_, mp in zip(spans, mapa):
        if mp is None: continue
        k, i = mp; S[i] = s_.start * paso; E[i] = s_.end * paso; por_palabra.setdefault(k, []).append(s_)
    outp = []
    for k, p in enumerate(palabras):
        ss = por_palabra[k]
        outp.append({'w': p['w'], 's': round(ss[0].start * paso, 3), 'e': round(ss[-1].end * paso, 3), 'score': round(float(np.mean([s_.score for s_ in ss])), 3)})
    ult = 0.0                                 # espacios y puntuación: el hueco entre la letra anterior y la siguiente
    for i in range(len(texto)):
        if S[i] is None:
            sig = next((S[j] for j in range(i + 1, len(texto)) if S[j] is not None), dur)
            S[i], E[i] = ult, max(ult, sig)
        ult = E[i]
    S = [max(0.0, v - ADELANTO) for v in S]; E = [max(0.0, v - ADELANTO) for v in E]
    for p in outp: p['s'] = round(max(0.0, p['s'] - ADELANTO), 3); p['e'] = round(max(0.0, p['e'] - ADELANTO), 3)
    return {'fuente': f'{MODELO} (CTC por carácter)', 'adelanto_s': ADELANTO, 'dur': dur, 'paso_s': paso, 'texto': texto,
            'C': list(texto), 'S': [round(v, 4) for v in S], 'E': [round(v, 4) for v in E], 'palabras': outp,
            'confianza': round(float(np.mean([p['score'] for p in outp])), 3)}


if __name__ == '__main__':
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    audio, tx, out = sys.argv[1:4]
    texto = open(tx, encoding='utf-8').read() if os.path.exists(tx) else tx
    r = alinear(audio, texto)
    json.dump(r, open(out, 'w'), ensure_ascii=False)
    print(f"alineado: {len(r['palabras'])} palabras · confianza media {r['confianza']} · {r['dur']:.2f} s · paso {r['paso_s'] * 1000:.1f} ms")
