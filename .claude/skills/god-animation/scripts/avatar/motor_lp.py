"""motor_lp.py — LivePortrait para el avatar de tu agente: una imagen fija que se mueve cuadro a cuadro.

La imagen se procesa una vez (cara, recorte, rasgos 3D y puntos) y cada cuadro solo arma los puntos de destino y
hace warp + decode. Viene de la cadena con la que se hizo el presentador de Levy (nov 2026), con dos cambios para tu
copia:
  1. La cara se encuentra con YuNet de OpenCV (licencia MIT), no con los modelos de InsightFace (solo uso no
     comercial). Si YuNet no la encuentra (un personaje muy estilizado), se le pasan 5 puntos a mano: ojo, ojo,
     nariz, comisura, comisura. Después, el detector de 203 puntos de LivePortrait afina todo.
  2. No depende de ningún personaje: todo lo propio del avatar vive en su avatar.json.

Controles por cuadro (dict, todos opcionales):
  pitch, yaw, roll  giro de cabeza en grados (se suma al de la imagen)
  tx, ty            desplazamiento pequeño (unidades del recorte)
  abre              apertura de labios 0..1 (red de retarget de LivePortrait, entrenada para eso)
  ancho, redondo    comisuras estiradas (e, i) o labios redondos (o, u)
  cierra            labios juntos (p, b, m): apertura a 0 y un poco de presión
  ojos              0 abiertos … 1 cerrados
  ceja              -1..1, mirada_x, mirada_y -1..1, sonrisa 0..1
"""
import os, sys, json, numpy as np, cv2

AQUI = os.path.dirname(os.path.abspath(__file__))


def casa():
    """Dónde vive lo pesado (LivePortrait, pesos, entorno): ~/.arbrain/avatar, o ARBRAIN_AVATAR_HOME."""
    return os.environ.get('ARBRAIN_AVATAR_HOME') or os.path.join(os.path.expanduser('~'), '.arbrain', 'avatar')


LPD = os.path.join(casa(), 'LivePortrait')
YUNET = os.path.join(casa(), 'modelos', 'face_detection_yunet_2023mar.onnx')


def _importar_lp():
    if not os.path.isdir(LPD):
        raise SystemExit(f'No está instalado LivePortrait en {LPD}. Corre: avatar.py instalar')
    if LPD not in sys.path:
        sys.path.insert(0, LPD)


# ---------- la cara: 5 puntos ----------
def cinco_puntos(img_rgb, manual=None, umbral=0.5):
    """[[x,y]×5] en el orden ojo izq. de la imagen, ojo der., nariz, comisura izq., comisura der.
    manual: lista de 5 puntos (si YuNet no encuentra cara). Devuelve (puntos, confianza, fuente)."""
    if manual is not None:
        p = np.array(manual, np.float32).reshape(5, 2); return _ordenar(p), 1.0, 'manual'
    h, w = img_rgb.shape[:2]
    if not os.path.exists(YUNET):
        raise SystemExit(f'Falta el detector de caras ({YUNET}). Corre: avatar.py instalar')
    mejor = None
    # YuNet trabaja mejor con la cara a un tamaño medio: probamos la imagen a varias escalas.
    for lado in (640, 960, 320, 1280):
        k = lado / max(h, w); im = cv2.resize(img_rgb, (max(1, int(w * k)), max(1, int(h * k))), interpolation=cv2.INTER_AREA)
        det = cv2.FaceDetectorYN.create(YUNET, '', (im.shape[1], im.shape[0]), umbral, 0.3, 5)
        _, caras = det.detect(cv2.cvtColor(im, cv2.COLOR_RGB2BGR))
        if caras is None or len(caras) == 0: continue
        c = max(caras, key=lambda f: f[2] * f[3] * f[14])   # la cara más grande y más segura
        if mejor is None or c[14] > mejor[0]:
            mejor = (float(c[14]), np.array(c[4:14], np.float32).reshape(5, 2) / k)
    if mejor is None:
        return None, 0.0, 'yunet'
    return _ordenar(mejor[1]), mejor[0], 'yunet'


def _ordenar(p):
    """Ojos por x, nariz, comisuras por x (para que no importe el orden en que llegaron)."""
    ojos = p[:2][np.argsort(p[:2, 0])]; boca = p[3:5][np.argsort(p[3:5, 0])]
    return np.stack([ojos[0], ojos[1], p[2], boca[0], boca[1]]).astype(np.float32)


# ---------- arreglos para Mac (MPS) ----------
def _parches_mps():
    import torch, torch.nn.functional as F
    _gs = F.grid_sample

    def grid_sample_3d(inp, grid, mode='bilinear', padding_mode='zeros', align_corners=False):
        # grid_sample 5-D no existe en MPS: PyTorch lo manda a la CPU (~800 ms por cuadro). Este trilineal corre en la GPU.
        if inp.dim() != 5 or inp.device.type != 'mps':
            return _gs(inp, grid, mode=mode, padding_mode=padding_mode, align_corners=align_corners)
        N, C, D, H, W = inp.shape; _, Do, Ho, Wo, _ = grid.shape; grid = grid.float()
        x = ((grid[..., 0] + 1) * W - 1) / 2; y = ((grid[..., 1] + 1) * H - 1) / 2; z = ((grid[..., 2] + 1) * D - 1) / 2
        x0, y0, z0 = x.floor(), y.floor(), z.floor(); fx, fy, fz = x - x0, y - y0, z - z0
        flat = inp.reshape(N, C, D * H * W); out = 0
        for dz, wz in ((0, 1 - fz), (1, fz)):
            for dy, wy in ((0, 1 - fy), (1, fy)):
                for dx, wx in ((0, 1 - fx), (1, fx)):
                    xi, yi, zi = x0 + dx, y0 + dy, z0 + dz
                    ok = ((xi >= 0) & (xi < W) & (yi >= 0) & (yi < H) & (zi >= 0) & (zi < D)).float()
                    idx = (zi.clamp(0, D - 1) * H * W + yi.clamp(0, H - 1) * W + xi.clamp(0, W - 1)).long().reshape(N, 1, -1).expand(N, C, -1)
                    out = out + torch.gather(flat, 2, idx) * (wx * wy * wz * ok).to(inp.dtype).reshape(N, 1, -1)
        return out.reshape(N, C, Do, Ho, Wo)

    import src.modules.dense_motion as _dm
    _dm.F.grid_sample = grid_sample_3d

    class Conv3dPorCapas(torch.nn.Module):
        """Conv3d k×k×k como k Conv2d sobre las capas de profundidad: en MPS pasa de ~720 ms a decenas de ms."""
        def __init__(self, c3):
            super().__init__(); self.p = c3.padding[0]; self.k = c3.kernel_size[0]
            self.register_buffer('w', c3.weight.detach().clone())
            self.register_buffer('b', c3.bias.detach().clone() if c3.bias is not None else None)

        def forward(self, x):
            N, C, D, H, W = x.shape; xp = F.pad(x, (0, 0, 0, 0, self.p, self.p)); out = 0
            for k in range(self.k):
                sl = xp[:, :, k:k + D].permute(0, 2, 1, 3, 4).reshape(N * D, C, H, W)
                out = out + F.conv2d(sl, self.w[:, :, k], padding=self.w.shape[-1] // 2)
            out = out.reshape(N, D, -1, H, W).permute(0, 2, 1, 3, 4)
            return out + self.b.view(1, -1, 1, 1, 1) if self.b is not None else out
    return Conv3dPorCapas


def dispositivo():
    import torch
    if torch.backends.mps.is_available(): return 'mps'
    if torch.cuda.is_available(): return 'cuda'
    return 'cpu'


class Motor:
    def __init__(self, img_rgb, escala=2.3, vy=-0.125, puntos=None):
        _importar_lp()
        import torch
        dev = dispositivo()
        Conv3dPorCapas = _parches_mps() if dev == 'mps' else None
        from src.config.inference_config import InferenceConfig
        from src.live_portrait_wrapper import LivePortraitWrapper
        from src.utils.crop import crop_image, prepare_paste_back
        from src.utils.human_landmark_runner import LandmarkRunner
        cwd = os.getcwd(); os.chdir(LPD)
        inf = InferenceConfig(); inf.flag_use_half_precision = False
        if dev == 'cpu': inf.flag_force_cpu = True
        self.w = LivePortraitWrapper(inf)
        lmk_runner = LandmarkRunner(ckpt_path=os.path.join(LPD, 'pretrained_weights', 'liveportrait', 'landmark.onnx'),
                                    onnx_provider='cpu' if dev == 'mps' else dev, device_id=0)
        os.chdir(cwd)
        dmn = self.w.warping_module.dense_motion_network
        if Conv3dPorCapas and isinstance(dmn.mask, torch.nn.Conv3d): dmn.mask = Conv3dPorCapas(dmn.mask)
        self.src = img_rgb; self.dev = dev
        p5, conf, fuente = cinco_puntos(img_rgb, manual=puntos)
        if p5 is None:
            raise SystemExit('NO_CARA: no encontré una cara en la imagen. Pásame 5 puntos con --puntos (ojo, ojo, nariz, comisura, comisura).')
        self.p5, self.conf_cara, self.fuente_cara = p5, conf, fuente
        lmk = lmk_runner.run(img_rgb, p5)                     # 203 puntos en coordenadas de la imagen
        self.lmk = lmk; self.lmk_runner = lmk_runner
        ci = crop_image(img_rgb, lmk, dsize=512, scale=escala, vx_ratio=0.0, vy_ratio=vy, flag_do_rot=True)
        ci['img_crop_256x256'] = cv2.resize(ci['img_crop'], (256, 256), interpolation=cv2.INTER_AREA)
        self.ci = ci
        with torch.no_grad():
            I = self.w.prepare_source(ci['img_crop_256x256'])
            self.info = self.w.get_kp_info(I); self.f_s = self.w.extract_feature_3d(I); self.x_s = self.w.transform_keypoint(self.info)
        self.mask = prepare_paste_back(inf.mask_crop, ci['M_c2o'], dsize=(img_rgb.shape[1], img_rgb.shape[0]))
        from src.utils.camera import headpose_pred_to_degree
        d = self.info
        self.p0 = [float(headpose_pred_to_degree(d[k]).item()) for k in ('pitch', 'yaw', 'roll')]
        self.k_ojo = 1.0; self.k_ceja = 1.0; self.presion = 0.02

    def apertura_ojos(self, img_rgb):
        """Apertura media de los dos ojos (alto/ancho del párpado) medida con el detector de 203 puntos."""
        import numpy as np
        L = self.lmk_runner.run(img_rgb, self.p5)
        r = lambda a, b, c, d: np.linalg.norm(L[a] - L[b]) / (np.linalg.norm(L[c] - L[d]) + 1e-6)
        return float((r(6, 18, 0, 12) + r(30, 42, 24, 36)) / 2)

    def ojos_geo(self):
        """Por ojo: centro x, medio ancho, párpado de arriba, de abajo y pliegue (para la cortinilla del parpadeo)."""
        L = self.lmk; out = []
        for a, b, c, d in ((6, 18, 0, 12), (30, 42, 24, 36)):
            top, bot = sorted((float(L[a][1]), float(L[b][1]))); alto = max(4.0, bot - top)
            out.append(dict(cx=float((L[c][0] + L[d][0]) / 2), rx=float(abs(L[c][0] - L[d][0]) / 2), top=top, bot=bot, pliegue=top - 0.6 * alto))
        return out

    # zonas del rostro (en la imagen) a partir de los 203 puntos: ojos y boca, para no restaurar detalle ahí
    def zonas(self):
        import numpy as np
        L = self.lmk
        def caja(idx, margen):
            p = L[idx]; c = p.mean(0); r = (p.max(0) - p.min(0)) / 2 * margen + 6
            return dict(cx=float(c[0]), cy=float(c[1]), rx=float(r[0]), ry=float(r[1]))
        ojo_i = caja([0, 6, 12, 18], 1.6); ojo_d = caja([24, 30, 36, 42], 1.6)
        boca = caja([48, 66, 90, 102], 1.5); boca['ry'] = max(boca['ry'], boca['rx'] * 0.75)
        # y las mismas zonas desde los 5 puntos (el detector de 203 puntos se equivoca con ojos muy estilizados)
        p = self.p5; iod = float(np.linalg.norm(p[1] - p[0])); bc = (p[3] + p[4]) / 2; bw = float(np.linalg.norm(p[4] - p[3]))
        extra = [dict(cx=float(o[0]), cy=float(o[1]), rx=0.36 * iod, ry=0.24 * iod) for o in p[:2]]
        extra.append(dict(cx=float(bc[0]), cy=float(bc[1]) + 0.05 * bw, rx=0.85 * bw, ry=0.6 * bw))
        return [ojo_i, ojo_d, boca] + extra

    def puntos(self, c):
        import torch
        from src.utils.camera import get_rotation_matrix
        d = self.info; exp = d['exp'].clone().reshape(1, 21, 3)
        g = lambda k, dflt=0.0: float(c.get(k, dflt))
        sonr, ceja, mx, my, anc, red, cie = g('sonrisa'), g('ceja'), g('mirada_x'), g('mirada_y'), g('ancho'), g('redondo'), g('cierra')
        E = lambda i, j, v: exp[0, i, j].add_(v)
        # Índices y signos de los puntos: los del editor de expresiones de ComfyUI-AdvancedLivePortrait, calibrados a ojo.
        E(20, 1, sonr * -0.01); E(14, 1, sonr * -0.02); E(17, 1, sonr * 0.0065); E(17, 2, sonr * 0.003)
        E(13, 1, sonr * -0.00275); E(16, 1, sonr * -0.00275); E(3, 1, sonr * -0.0035); E(7, 1, sonr * -0.0035)
        E(20, 2, anc * -0.012); E(20, 1, anc * -0.012); E(14, 1, anc * -0.012)          # ancho (e, i)
        E(14, 1, red * 0.012); E(3, 1, red * -0.006); E(7, 1, red * -0.006); E(17, 2, red * -0.006)   # redondo (o, u)
        pres = g('presion', cie)
        if pres > 0: E(20, 1, pres * self.presion)                                          # p, b, m: labios que aprietan
        E(11, 0, mx * (0.0007 if mx > 0 else 0.001) * 12); E(15, 0, mx * (0.001 if mx > 0 else 0.0007) * 12)
        E(11, 1, my * -0.012); E(15, 1, my * -0.012)
        ceja = ceja * self.k_ceja
        if ceja > 0: E(1, 1, ceja * 0.012); E(2, 1, ceja * -0.012)
        else: E(1, 0, ceja * -0.012); E(2, 0, ceja * 0.012); E(1, 1, ceja * 0.0036); E(2, 1, ceja * -0.0036)
        dv = self.x_s.device
        P = [torch.tensor([[self.p0[i] + g(k)]], device=dv) for i, k in enumerate(('pitch', 'yaw', 'roll'))]
        Rm = get_rotation_matrix(*P)
        x = d['scale'][..., None] * (d['kp'].reshape(1, 21, 3) @ Rm + exp)
        x[:, :, 0:2] += d['t'][:, None, 0:2]; x[:, :, 0] += g('tx'); x[:, :, 1] += g('ty')
        x = self.w.stitching(self.x_s, x)
        ab = max(0.0, g('abre')) * (1 - min(1.0, cie))
        rat = self.w.calc_combined_lip_ratio([[ab * 0.5]], self.lmk)
        x = x + self.w.retarget_lip(self.x_s, rat)
        ojos = g('ojos')
        if ojos > 0.01:
            er = self.w.calc_combined_eye_ratio([[0.36 * (1 - ojos), 0.36 * (1 - ojos)]], self.lmk)
            x = x + self.w.retarget_eye(self.x_s, er) * self.k_ojo
        return x

    def cara(self, c):
        """El recorte de 512 ya movido (sin pegar)."""
        return self.decodificar(self.puntos(c))

    def decodificar(self, x):
        import torch
        with torch.no_grad():
            return self.w.parse_output(self.w.warp_decode(self.f_s, self.x_s, x)['out'])[0]

    def pegar(self, cara):
        from src.utils.crop import paste_back
        return paste_back(cara, self.ci['M_c2o'], self.src, self.mask)
