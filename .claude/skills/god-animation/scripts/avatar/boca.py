#!/usr/bin/env python3
"""boca.py — la boca del avatar (la «boca nueva» del presentador de Levy, 11 nov 2026). Uso como módulo:
  boca(ali, wav, fps=30, cuadros=None, params=None) → {fps, cuadros:[{abre,ancho,redondo,cierra}], fonemas, cierres}
De la alineación POR CARÁCTER (alinear.py, MMS_FA) a los canales de LivePortrait por cuadro: abre, ancho, redondo, cierra.
Lo que cambia frente a la boca del 9 nov (letras repartidas dentro de cada palabra):
  1. Cada letra tiene su tiempo medido en el audio; un sonido dura de su inicio al inicio del siguiente de la misma palabra;
     la última letra de la palabra se alarga mientras haya voz (energía) hasta 0,3 s o la palabra siguiente.
  2. Formas medidas en la rejilla de LivePortrait (ver/rejilla-2.jpg): la o y la u se REDONDEAN estrechando las comisuras
     (ancho negativo + redondo) sin llegar al beso (ancho ≥ −1,6); la e y la i se estiran; la a abre más que ninguna.
  3. p, b, v, m cierran DE VERDAD: labios juntos desde el inicio del sonido hasta que suelta, como mínimo 2 cuadros, y la
     apertura se fuerza a 0 en esos cuadros (cierra = 1). La f casi cierra.
  4. Coarticulación: las consonantes de lengua (t d n l s r k g…) toman la forma de labios (ancho/redondo) de la vocal vecina
     y solo abren un poco; la boca se adelanta ADELANTO s al sonido; transiciones suaves (σ SIGMA ms), nunca escalones.
  5. Silencio = boca en reposo (cerrada), con la misma compuerta de energía que el 9 nov.
Los parámetros (formas, adelanto, σ) se pueden pasar en --params; los de por omisión son los de la ronda en curso."""
import sys, os, json, wave, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fonemas import g2p, tonicas, VOCALES

PAR = {   # 14:20: la a baja de 0,92 a 0,82: con abre ≥ 0,85 LivePortrait dibuja dientes y labio doble (r16, «a alguien»)
    'formas': {  # abre, ancho, redondo   (sobre el retrato: ver/rejilla-1.jpg y rejilla-2.jpg)
        'aa': [0.82, 0.20, 0.0], 'E': [0.26, 0.70, 0.0], 'I': [0.10, 0.80, 0.0], 'O': [0.55, -1.10, 0.0], 'U': [0.18, -1.30, 0.0],
        'PP': [0.0, 0.0, 0.0], 'FF': [0.05, 0.30, 0.0], 'DD': [0.12, None, None], 'nn': [0.10, None, None], 'TH': [0.10, None, None],
        'SS': [0.06, None, None], 'kk': [0.16, None, None], 'RR': [0.14, None, None], 'CH': [0.12, -0.6, 0.6], 'sil': [0.0, 0.0, 0.0]},
    'atona': 0.80,         # vocal átona: apertura × 0,80
    'adelanto': 0.010,     # s: la boca va un poco antes que el sonido (sobre la alineación ya corregida −30 ms)
    'sigma_ms': 20,        # suavizado de las transiciones
    'cierre_min_cuadros': 2.5,   # ≥ 2 centros de cuadro siempre
    'mezcla_vocal': 0.60,
    'mezcla_redondo': 0.40,
    'antibeso': 2.0,       # ancho ≥ −2·abre y redondo ≤ 2·abre en cada cuadro
    'redondeo_atona': 0.6, # o/u átonas redondean menos (juez ciego r13: «conoce», «tuyo» en trompa pequeña)
     # cuánto de la forma de labios de la vocal vecina toman las consonantes de lengua
}


def cargar_voz(wav):
    with wave.open(wav) as wf:
        sr = wf.getframerate(); ch = wf.getnchannels(); x = np.frombuffer(wf.readframes(wf.getnframes()), np.int16).astype(np.float32) / 32768
    if ch > 1: x = x.reshape(-1, ch).mean(1)
    return x, sr


def boca(al, wav, fps=30, cuadros=None, params=None):
    """al: la alineación de alinear.py (dict). wav: PCM 16 bits. Devuelve los canales por cuadro."""
    import copy
    global PAR
    PAR_ORIG = PAR; PAR = copy.deepcopy(PAR_ORIG)
    for k, v in (params or {}).items():
        if k == 'formas': PAR['formas'].update(v)
        else: PAR[k] = v
    C, S, E = al['C'], list(al['S']), list(al['E'])
    x, sr = cargar_voz(wav); DUR = len(x) / sr
    N = cuadros if cuadros else int(round(DUR * fps))
    hop = sr // 100; nfr = len(x) // hop; rms = np.sqrt((x[:nfr * hop].reshape(nfr, hop) ** 2).mean(1))
    ref = np.percentile(rms[rms > 0.004], 90) if (rms > 0.004).sum() > 10 else 0.05
    voz = lambda t: rms[min(nfr - 1, max(0, int(t * 100)))] > 0.10 * ref
    # 1. intervalos por letra: de su inicio al inicio de la siguiente letra con sonido de la MISMA palabra
    letra = [i for i, c in enumerate(C) if c.isalpha()]
    for a, b in zip(letra, letra[1:] + [None]):
        mismo = b is not None and ' ' not in C[a:b] and all(c.isalpha() or c in "'" for c in C[a + 1:b])
        if mismo: E[a] = S[b]
        else:   # última letra de la palabra: se alarga mientras haya voz
            lim = min(S[a] + 0.30, S[b] if b is not None else DUR); t = max(E[a], S[a] + 0.04)
            while t + 0.01 < lim and voz(t): t += 0.01
            E[a] = max(E[a], t)
    F = g2p(C, S, E); TON = tonicas(F, C); FO = PAR['formas']
    # 2. objetivo por fonema
    fon = []
    for k, (ph, v, s, e, i, p) in enumerate(F):
        ab, an, re_ = FO.get(v, FO['DD'])
        if v in VOCALES and k not in TON:
            ab *= PAR['atona']
            if v in ('O', 'U'): an, re_ = an * PAR['redondeo_atona'], re_ * PAR['redondeo_atona']
        fon.append({'f': ph, 'v': v, 's': s, 'e': e, 'abre': ab, 'ancho': an, 'redondo': re_, 'palabra': p, 'tonica': k in TON, 'letra': C[i]})
    # consonantes de lengua: labios de la vocal vecina (la siguiente si está en la misma palabra; si no, la anterior)
    voc = [k for k, f in enumerate(fon) if f['v'] in VOCALES]
    for k, f in enumerate(fon):
        if f['ancho'] is None:
            sig = next((j for j in voc if j > k and fon[j]['palabra'] == f['palabra']), None); ant = next((j for j in reversed(voc) if j < k), None)
            j = sig if sig is not None else ant; m = PAR['mezcla_vocal']
            va = fon[j]['ancho'] if j is not None else 0.3
            mr = PAR['mezcla_redondo'] if va < 0 else m   # el redondeo se anticipa menos (juez ciego r7: «piquito desde la consonante»)
            f['ancho'] = mr * va + (1 - mr) * 0.3 if j is not None else 0.3
            f['redondo'] = mr * fon[j]['redondo'] if j is not None else 0.0
        if f['v'] == 'PP':   # el cierre conserva la forma de labios (redondez) de la vocal que viene: «mo», «bu»
            sig = next((j for j in voc if j > k), None)
            f['ancho'] = 0.6 * fon[sig]['ancho'] if sig is not None and fon[sig]['palabra'] == f['palabra'] else 0.0
            f['redondo'] = 0.6 * fon[sig]['redondo'] if sig is not None and fon[sig]['palabra'] == f['palabra'] else 0.0
    # 3. curvas a 1 ms y suavizado
    MS = int(DUR * 1000) + 2; LEAD = PAR['adelanto']; SIG = PAR['sigma_ms']
    tgt = np.zeros((MS, 3), np.float32); cie = np.zeros(MS, np.float32)
    for f in fon:
        a, b = int((f['s'] - LEAD) * 1000), int((f['e'] - LEAD) * 1000); a = max(0, a); b = max(a + 1, min(MS, b))
        tgt[a:b] = [f['abre'], f['ancho'], f['redondo']]
        if f['v'] == 'PP':
            mn = int(PAR['cierre_min_cuadros'] * 1000 / fps); c = (a + b) // 2
            if b - a < mn: a, b = max(0, c - mn // 2), min(MS, c + mn - mn // 2)
            cie[a:b] = 1
    k = np.arange(-4 * SIG, 4 * SIG + 1); g = np.exp(-0.5 * (k / SIG) ** 2); g /= g.sum()
    sm = lambda y: np.convolve(np.pad(y, len(k) // 2, mode='edge'), g, 'valid')
    ch = np.stack([sm(tgt[:, j]) for j in range(3)], 1)
    cuadros_ = []
    for fi in range(N):
        t = min(MS - 1, int((fi + 0.5) / fps * 1000)); a, b = max(0, t - 17), min(MS, t + 17)
        c = float(cie[t])   # el cierre dura ≥ 2 cuadros (66 ms): siempre cae en el centro de al menos 2 cuadros seguidos
        ab, an, re_ = ch[t]
        # antibeso (juez ciego r9: «o/u como beso casi cerrado»): el redondeo de un cuadro no puede ser mayor que lo que abre
        if an < 0: an = max(float(an), -PAR['antibeso'] * float(ab))
        re_ = min(float(re_), PAR['antibeso'] * float(ab))
        if c > 0.5: ab = 0.0; an = float(np.clip(an, -0.3, 0.3)); re_ = min(float(re_), 0.4)   # labios juntos: ni la e los separa ni la o los frunce (ver/rejilla-3.jpg)
        cuadros_.append({'abre': round(float(max(0, ab)), 4), 'ancho': round(float(an), 4), 'redondo': round(float(max(0, re_)), 4), 'cierra': round(c, 3)})
    # 4. compuerta de silencio (la del 9 nov): fuera de la voz, reposo
    e = np.array([20 * np.log10(np.sqrt((x[int(i / fps * sr):int((i + 1) / fps * sr)] ** 2).mean()) + 1e-7) if int((i + 1) / fps * sr) <= len(x) else -99 for i in range(N)])
    v = (e > -48).astype(float); d = np.max([np.roll(v, s_) for s_ in (-2, -1, 0, 1, 2)], 0); comp = np.convolve(d, np.ones(3) / 3, 'same')
    for i, q in enumerate(cuadros_):
        for kk in ('abre', 'ancho', 'redondo'): q[kk] = round(q[kk] * float(comp[i]), 4)
    res = {'fps': fps, 'cuadros': cuadros_, 'fonemas': fon, 'params': PAR, 'cierres': sum(1 for f in fon if f['v'] == 'PP')}
    PAR = PAR_ORIG
    return res


