"""fonemas.py — del texto alineado por carácter a fonemas en español (con el tiempo de cada letra).

g2p(C, S, E): reglas de ortografía del español (h muda le pasa su tiempo a la siguiente; qu/gu+e,i: la u es muda;
ll, ch, rr: dígrafos; c+e,i y z → s; y final → i; x → ks). Cada fonema sale con su visema (sil PP FF TH DD kk CH SS
nn RR aa E I O U). tonicas(F, C): la vocal acentuada de cada palabra (por tilde o por la regla llana/aguda).
Viene de la cadena del presentador de Levy (nov 2026)."""
import unicodedata, wave, numpy as np

VOC = {'a': 'aa', 'á': 'aa', 'e': 'E', 'é': 'E', 'i': 'I', 'í': 'I', 'o': 'O', 'ó': 'O', 'u': 'U', 'ú': 'U', 'ü': 'U'}
CAN = {  # abre, ancho, redondo, cierra, muerde
 'sil': (0, 0, 0, 0, 0), 'PP': (0.02, 0, 0.05, 1, 0), 'FF': (0.1, 0.15, 0, 0, 1), 'TH': (0.15, 0.2, 0, 0, 0),
 'DD': (0.24, 0.25, 0, 0, 0), 'kk': (0.3, 0.1, 0, 0, 0), 'CH': (0.2, 0, 0.3, 0, 0), 'SS': (0.12, 0.45, 0, 0, 0),
 'nn': (0.2, 0.2, 0, 0, 0), 'RR': (0.26, 0.1, 0.1, 0, 0), 'aa': (1.0, 0.25, 0, 0, 0), 'E': (0.55, 0.65, 0, 0, 0),
 'I': (0.3, 0.9, 0, 0, 0), 'O': (0.65, 0, 0.75, 0, 0), 'U': (0.3, 0, 1.0, 0, 0)}
VIS = list(CAN); OCLUSIVA = set('pbmtdkg'); VOCALES = ('aa', 'E', 'I', 'O', 'U')
NUM = {'0': 'cero', '1': 'uno', '2': 'dos', '3': 'tres', '4': 'cuatro', '5': 'cinco', '6': 'seis', '7': 'siete', '8': 'ocho', '9': 'nueve', '10': 'diez'}


def g2p(C, S, E):
    out, i, n, palabra, pend = [], 0, len(C), 0, None
    low = [c.lower() for c in C]
    while i < n:
        c, nx = low[i], (low[i + 1] if i + 1 < n else '')
        s, e = (pend if pend is not None else S[i]), E[i]; pend = None
        if c == ' ': palabra += 1; i += 1; continue
        if not (c.isalpha()): i += 1; continue
        if c == 'h' and not (i > 0 and low[i - 1] == 'c'): pend = s; i += 1; continue
        fin = i + 1 >= n or not low[i + 1].isalpha()
        def add(ph, v, s=s, e=e): out.append((ph, v, s, e, i, palabra))
        if c in 'qg' and nx == 'u' and i + 2 < n and low[i + 2] in 'eéií': add(c, 'kk', s, E[i + 1]); i += 2; continue
        if c == 'c' and nx == 'h': add('ch', 'CH', s, E[i + 1]); i += 2; continue
        if c == 'l' and nx == 'l': add('ʝ', 'CH', s, E[i + 1]); i += 2; continue
        if c == 'r' and nx == 'r': add('rr', 'RR', s, E[i + 1]); i += 2; continue
        if c == 'y' and (fin or not (nx in VOC)): add('i', 'I'); i += 1; continue
        if c in VOC: add(unicodedata.normalize('NFD', c)[0], VOC[c]); i += 1; continue
        if c in 'mbpv': add({'v': 'b'}.get(c, c), 'PP')
        elif c == 'f': add('f', 'FF')
        elif c == 'z' or (c == 'c' and nx in 'eéií'): add('s', 'SS')
        elif c == 's': add('s', 'SS')
        elif c in 'ñy': add(c, 'CH')
        elif c in 'dt': add(c, 'DD')
        elif c in 'nl': add(c, 'nn')
        elif c == 'r': add('r', 'RR')
        elif c in 'ckqgj': add({'c': 'k', 'q': 'k', 'j': 'x'}.get(c, c), 'kk')
        elif c == 'x': m = (s + e) / 2; add('k', 'kk', s, m); add('s', 'SS', m, e)
        elif c == 'w': add('u', 'U')
        i += 1
    return out


def tonicas(F, C):
    ton, por = set(), {}
    for k, f in enumerate(F): por.setdefault(f[5], []).append(k)
    for p, ks in por.items():
        vs = [k for k in ks if F[k][1] in VOCALES]
        if not vs: continue
        til = [k for k in vs if C[F[k][4]].lower() in 'áéíóú']
        if til: ton.add(til[0]); continue
        grupos = [[vs[0]]]
        for a, k in zip(vs, vs[1:]): (grupos[-1].append(k) if F[k][4] - F[a][4] == 1 else grupos.append([k]))
        nuc = [next((k for k in gr if F[k][0] in 'aeo'), gr[-1]) for gr in grupos]
        ult = F[ks[-1]][0]
        ton.add(nuc[-2] if len(nuc) > 1 and (ult in 'aeiou' or ult in 'ns') else nuc[-1])
    return ton
