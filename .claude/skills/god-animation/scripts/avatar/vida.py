"""vida.py — lo que hace que el avatar parezca vivo además de la boca: cabeza que acompaña la frase, parpadeo,
respiración, cejas y miradas. Viene de los controles del presentador de Levy (9–14 nov 2026), sin el cuerpo 3D: aquí
todo sale de las palabras alineadas y de la energía de la voz.

Reglas que vienen de lo que el dueño de Levy corrigió al verlo:
  · el cuello es un acento, no un tic: como mucho un cabeceo cada 6 s y nunca dos seguidos;
  · nada a ritmo fijo: deriva lenta (senos de periodos que no coinciden) y micro-giros que cambian con la frase;
  · parpadeo irregular (~15 por minuto), pegado a los cambios de frase, con algún parpadeo doble;
  · respiración de 3,6 a 5,2 s con la inspiración en las pausas;
  · topes suaves: con la cabeza muy atrás o las cejas al máximo, LivePortrait deforma la frente.

controles(palabras, dur, n_cuadros, fps, boca_cuadros, ganancias, semilla) → lista de dicts por cuadro."""
import math, numpy as np


def frases(palabras, pausa=0.25):
    """Agrupa palabras [{w,s,e}] en frases: corta en una pausa ≥ `pausa` s o tras . , ; : ? !"""
    out, cur = [], []
    for k, w in enumerate(palabras):
        cur.append(w)
        sig = palabras[k + 1] if k + 1 < len(palabras) else None
        corta = sig is None or sig['s'] - w['e'] >= pausa or w['w'].rstrip('»"\'')[-1:] in '.,;:?!'
        if corta:
            out.append({'s': cur[0]['s'], 'e': cur[-1]['e'], 'palabras': cur, 'pregunta': '?' in ''.join(x['w'] for x in cur)}); cur = []
    return out


def controles(palabras, dur, N, fps=30, boca=None, ganancias=None, semilla=1109):
    G = {'mov': 1.0, 'ceja': 1.0, 'sonrisa': 0.0, 'mirada': 1.0}
    G.update(ganancias or {})
    rng = np.random.default_rng(semilla); t = np.arange(N) / fps
    ss = lambda x: np.clip(x, 0, 1) ** 2 * (3 - 2 * np.clip(x, 0, 1))

    def golpe(t0, sube, baja):
        x = t - t0; return np.where(x < 0, ss(1 + x / sube), 1 - ss(x / baja))

    def ruido(periodos, amp):
        return sum(a * np.sin(2 * np.pi * t / p + rng.uniform(0, 6.28)) for p, a in zip(periodos, amp))

    P = frases(palabras)
    pausas = [(a['e'], b['s']) for a, b in zip(P, P[1:]) if b['s'] - a['e'] > 0.18]

    # ---- cabeza que acompaña la frase ----
    asiente = np.zeros(N); asienta = np.zeros(N); giro = np.zeros(N); ladeo = np.zeros(N); ceja = np.zeros(N)
    lado = 1; cortes = []; ult_asiente = -1e9
    for k, p in enumerate(P):
        ws = [w for w in p['palabras'] if len(w['w'].strip('.,;:¿?¡!«»"')) >= 5] or p['palabras']
        w = ws[-1]; ta = w['s'] + 0.3 * (w['e'] - w['s'])
        # el cuello es un acento: ≥ 6 s desde el anterior y nunca dos frases seguidas
        if ta - ult_asiente >= 6.0 and rng.random() < 0.7 and not p['pregunta']:
            asiente += rng.uniform(1.3, 2.2) * golpe(ta, 0.13, rng.uniform(0.3, 0.5)); ult_asiente = ta
        sig = P[k + 1]['s'] if k + 1 < len(P) else p['e'] + 2
        if sig - p['e'] > 0.3:
            asienta += rng.uniform(0.6, 1.1) * golpe(p['e'] + 0.05, 0.3, min(1.1, 0.4 + (sig - p['e']) * 0.6))
        if rng.random() < 0.7:                      # micro-giro: cada frase mira un poco a otro lado
            lado = -lado if rng.random() < 0.75 else lado
            cortes.append((p['s'] - 0.12, lado * rng.uniform(0.6, 2.3), rng.uniform(-0.8, 0.8)))
        # cejas: suben en la palabra con peso de la frase (no en todas) y al final de una pregunta
        if p['pregunta']:
            ceja += rng.uniform(0.35, 0.5) * golpe(max(p['s'], p['e'] - 0.6), 0.18, 0.5)
        elif rng.random() < 0.45:
            wc = ws[int(rng.integers(0, len(ws)))]
            ceja += rng.uniform(0.2, 0.4) * golpe(wc['s'], 0.12, rng.uniform(0.35, 0.6))
    ant_y = ant_l = 0.0
    for tc, y, l in cortes:
        e = ss((t - tc) / 0.55); giro += (y - ant_y) * e; ladeo += (l - ant_l) * e; ant_y, ant_l = y, l
    pitch = asiente + asienta + ruido([7.3, 11.9, 4.6], [0.35, 0.3, 0.15])
    yaw = giro + ruido([9.1, 13.7, 5.3], [0.4, 0.35, 0.15])
    roll = ladeo + ruido([8.2, 14.9], [0.35, 0.25])

    # ---- respiración: inspiración en las pausas (≥ 0,4 s), relleno a 4–5 s ----
    picos = []
    for a, b in pausas:
        if b - a >= 0.4 and (not picos or b - picos[-1] >= 3.4): picos.append(b - 0.05)
    llenos = []; prev = -2.0
    for b in picos + [dur + 6]:
        while b - prev > 5.6:
            prev += rng.uniform(3.9, 4.9)
            if b - prev > 2.6: llenos.append(prev)
        llenos.append(b); prev = b
    picos = sorted(llenos)
    resp = np.zeros(N)
    for a, b in zip([picos[0] - 4.4] + picos, picos):
        d = b - a; amp = float(np.clip(d / 4.4, 0.55, 1.08)); x = (t - a) / d; m = (x >= 0) & (x < 1); sale = 0.62
        forma = np.where(x < sale, 0.5 + 0.5 * np.cos(np.pi * x / sale), 0.5 - 0.5 * np.cos(np.pi * (x - sale) / (1 - sale)))
        resp[m] = (forma * amp)[m]
    pitch = pitch - 0.45 * resp

    # ---- parpadeo irregular, pegado a los cambios de frase ----
    bordes = np.array([p['s'] for k, p in enumerate(P) if k and p['s'] - P[k - 1]['e'] > 0.22])
    parp = []; x = 0.9
    while x < dur - 0.4:
        j = int(np.argmin(np.abs(bordes - x))) if len(bordes) else None
        b = float(bordes[j]) + 0.04 if j is not None and abs(bordes[j] - x) < 0.6 and (not parp or bordes[j] - parp[-1] > 1.3) else x
        parp.append(b)
        if rng.random() < 0.1: parp.append(b + rng.uniform(0.36, 0.46))
        x = parp[-1] + float(np.clip(rng.lognormal(np.log(3.75), 0.4), 1.5, 7.6))
    FORMA = [0.7, 1.0, 1.0, 0.85, 0.5]
    blink = np.zeros(N)
    for b in parp:
        i0 = int(round(b * fps))
        for k, v in enumerate(FORMA):
            if 0 <= i0 + k < N: blink[i0 + k] = max(blink[i0 + k], v)

    # ---- miradas cortas en silencios largos ----
    mx = np.zeros(N); my = np.zeros(N)
    for a, b in pausas:
        if b - a >= 1.1 and rng.random() < 0.75:
            s = rng.choice([-1, 1]) * rng.uniform(0.25, 0.42); c = a + 0.25; d = min(b - a - 0.4, rng.uniform(0.5, 1.1))
            mx += s * ss((t - c) / 0.1) * (1 - ss((t - c - d) / 0.12)); yaw += 1.2 * s * ss((t - c - 0.06) / 0.3) * (1 - ss((t - c - d) / 0.35))

    # ---- topes suaves ----
    k = G['mov']; pitch, yaw, roll = pitch * k, yaw * k, roll * k
    blando = lambda v, lim: lim * np.tanh(v / lim)
    pitch = blando(pitch, 6.5); yaw = blando(yaw, 7.0); roll = blando(roll, 5.5)
    pitch = np.where(pitch < -2.5, -2.5 - np.tanh((-2.5 - pitch) / 1.0), pitch)
    rodilla_ceja = lambda c: c if c <= 0.52 else 0.52 + 0.06 * math.tanh((c - 0.52) / 0.06)

    out = []
    for i in range(N):
        b = (boca or [{}])[min(i, len(boca) - 1)] if boca else {}
        c = dict(abre=b.get('abre', 0.0), ancho=b.get('ancho', 0.0), redondo=b.get('redondo', 0.0), cierra=b.get('cierra', 0.0),
                 pitch=float(pitch[i]), yaw=float(yaw[i]), roll=float(roll[i]), ty=float(-0.0025 * resp[i]),
                 ceja=rodilla_ceja(float(np.clip(ceja[i] * G['ceja'], -1, 1))),
                 ojos=float(blink[i]) if blink[i] > 0.13 else 0.0,
                 mirada_x=float(mx[i]) * G['mirada'], mirada_y=float(my[i]) * G['mirada'], sonrisa=float(G['sonrisa']))
        out.append(c)
    d = np.diff(parp) if len(parp) > 1 else np.array([0.0])
    resumen = dict(parpadeos_min=round(len(parp) / max(dur, 1e-6) * 60, 1), frases=len(P), respiraciones=len(picos),
                   pitch_sigma=round(float(pitch.std()), 2), yaw_sigma=round(float(yaw.std()), 2))
    return out, resumen
