"""parpadeo.py — parpadeo con el párpado DIBUJADO, para avatares cuyos ojos LivePortrait no sabe cerrar (personajes muy
estilizados, como el retrato de Levy). Viene del presentador de Levy (9 nov 2026):

  · ojos-cerrados.png es la MISMA imagen con los ojos cerrados (hecha con tu skill de imágenes, editando la original);
  · pasa por el MISMO movimiento que la cara de ese cuadro;
  · entra como cortinilla opaca que baja del pliegue al párpado de abajo, nunca como fundido (un fundido deja dos ojos
    a la vez: «nada doble»);
  · cada ojo se sigue por separado (con la cabeza ladeada un ojo queda más alto que el otro).
"""
import cv2, numpy as np

ss = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))


def _ventanas_ojos(p5, H, W):
    """Ventanas alrededor de cada ojo, a partir de los 5 puntos de la cara (ojo, ojo, nariz, comisuras)."""
    iod = float(np.linalg.norm(p5[1] - p5[0])); out = []
    for o in p5[:2]:
        x0, x1 = int(max(0, o[0] - 0.42 * iod)), int(min(W, o[0] + 0.42 * iod)); y0, y1 = int(max(0, o[1] - 0.32 * iod)), int(min(H, o[1] + 0.3 * iod))
        out.append((x0, y0, x1, y1))
    return out, iod


def registrar(src, cer, p5):
    """Desplazamiento (dx, dy) que alinea la imagen de ojos cerrados con la original. Se mide en la cara SIN los ojos
    (lo único que cambia entre las dos imágenes), con ECC de OpenCV y máscara."""
    H, W = src.shape[:2]; ven, iod = _ventanas_ojos(p5, H, W)
    c = p5.mean(0); x0, x1 = int(max(0, c[0] - 1.3 * iod)), int(min(W, c[0] + 1.3 * iod)); y0, y1 = int(max(0, c[1] - 1.3 * iod)), int(min(H, c[1] + 1.4 * iod))
    a = cv2.cvtColor(src, cv2.COLOR_RGB2GRAY).astype(np.float32)[y0:y1, x0:x1]; b = cv2.cvtColor(cer, cv2.COLOR_RGB2GRAY).astype(np.float32)[y0:y1, x0:x1]
    mask = np.full(a.shape, 255, np.uint8)
    for (u0, v0, u1, v1) in ven: mask[max(0, v0 - y0):max(0, v1 - y0), max(0, u0 - x0):max(0, u1 - x0)] = 0
    M = np.eye(2, 3, dtype=np.float32)
    try:
        _, M = cv2.findTransformECC(a, b, M, cv2.MOTION_TRANSLATION, (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 200, 1e-5), mask, 5)
    except cv2.error:
        return 0.0, 0.0
    return -float(M[0, 2]), -float(M[1, 2])


def geometria_por_diferencia(src, cer, p5):
    """Por ojo: dónde difieren la imagen abierta y la cerrada = el párpado. Devuelve cx, rx, pliegue, top, bot."""
    H, W = src.shape[:2]; ven, iod = _ventanas_ojos(p5, H, W)
    d = cv2.GaussianBlur(np.abs(src.astype(np.float32) - cer.astype(np.float32)).mean(2), (0, 0), 2)
    out = []
    for (x0, y0, x1, y1), o in zip(ven, p5[:2]):
        w = d[y0:y1, x0:x1]; m = (w > max(12.0, np.percentile(w, 70))).astype(np.uint8)
        n, lab, st, _ = cv2.connectedComponentsWithStats(m)
        if n <= 1: geo = None
        else:
            # la mancha más grande que toque el centro del ojo (o la más grande)
            cx, cy = int(o[0] - x0), int(o[1] - y0); k = lab[min(cy, lab.shape[0] - 1), min(cx, lab.shape[1] - 1)]
            if k == 0: k = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))
            bx, by, bw, bh = st[k, :4]; geo = (x0 + bx, y0 + by, x0 + bx + bw, y0 + by + bh)
        if geo is None or geo[2] - geo[0] < 0.15 * iod:
            geo = (o[0] - 0.24 * iod, o[1] - 0.16 * iod, o[0] + 0.24 * iod, o[1] + 0.1 * iod)   # proporción típica de un ojo
        gx0, gy0, gx1, gy1 = map(float, geo); alto = gy1 - gy0
        out.append(dict(cx=(gx0 + gx1) / 2, rx=(gx1 - gx0) / 2, pliegue=gy0, top=gy0 + 0.4 * alto, bot=gy1))
    return out


class Parpadeo:
    def __init__(self, m, cer_rgb, registro=(0.0, 0.0)):
        import torch
        S = m.src.shape
        if cer_rgb.shape[:2] != S[:2]: cer_rgb = cv2.resize(cer_rgb, (S[1], S[0]), interpolation=cv2.INTER_AREA)
        self.cer = cv2.warpAffine(cer_rgb, np.float32([[1, 0, registro[0]], [0, 1, registro[1]]]), (S[1], S[0]), borderMode=cv2.BORDER_REPLICATE)
        crop = cv2.warpAffine(self.cer, m.ci['M_o2c'][:2], (512, 512), flags=cv2.INTER_AREA)
        with torch.no_grad():
            self.f_cer = m.w.extract_feature_3d(m.w.prepare_source(cv2.resize(crop, (256, 256), interpolation=cv2.INTER_AREA)))
        self.m = m; self.geo = geometria_por_diferencia(m.src, self.cer, m.p5); H, W = S[:2]
        self.yy, self.xx = np.mgrid[0:H, 0:W].astype(np.float32)
        self.gris = cv2.cvtColor(m.src, cv2.COLOR_RGB2GRAY)
        self.cajas = []
        for o in self.geo:
            a = o['bot'] - o['pliegue']
            self.cajas.append((int(o['cx'] - 1.6 * o['rx']), int(o['pliegue'] - 0.6 * a), int(o['cx'] + 1.6 * o['rx']), int(o['bot'] + 0.6 * a)))

    def cara_cerrada(self, x):
        import torch
        with torch.no_grad():
            return self.m.w.parse_output(self.m.w.warp_decode(self.f_cer, self.m.x_s, x)['out'])[0]

    def _sigue(self, im, caja, r=28):
        x0, y0, x1, y1 = caja; t = self.gris[y0:y1, x0:x1]
        a = cv2.cvtColor(im[max(0, y0 - r):y1 + r, max(0, x0 - r):x1 + r], cv2.COLOR_RGB2GRAY)
        if a.shape[0] < t.shape[0] or a.shape[1] < t.shape[1]: return 0, 0
        res = cv2.matchTemplate(a, t, cv2.TM_CCOEFF_NORMED); _, _, _, (bx, by) = cv2.minMaxLoc(res)
        return bx - min(r, x0), by - min(r, y0)

    def mezclar(self, out, cara_cer, b):
        """out: el cuadro ya pegado; cara_cer: el recorte de ojos cerrados con el mismo movimiento; b: 0..1."""
        from src.utils.crop import paste_back
        outc = paste_back(cara_cer, self.m.ci['M_c2o'], self.cer, self.m.mask)
        desv = [self._sigue(out, c) for c in self.cajas]
        xx, yy = self.xx, self.yy; w = np.zeros(xx.shape, np.float32)
        for o, (dx, dy) in zip(self.geo, desv):
            a = max(4.0, o['bot'] - o['pliegue']); edge = o['top'] + (o['bot'] + 0.12 * a - o['top']) * b
            ax = np.abs(xx - (o['cx'] + dx)) / max(o['rx'], 1)
            hx = ss(1.18, 0.92, ax)
            w = np.maximum(w, hx * ss(o['pliegue'] - 0.2 * a + dy, o['pliegue'] + 0.08 * a + dy, yy)
                           * ss(o['bot'] + 0.45 * a + dy, o['bot'] + 0.12 * a + dy, yy)
                           * ss(edge + 0.06 * a + dy, edge - 0.06 * a + dy, yy))
        w = (w * ss(0.15, 0.4, b))[..., None]
        return (out * (1 - w) + outc * w).astype(np.uint8)
