#!/usr/bin/env python3
"""avatar.py — el avatar de tu agente: una imagen suya que habla con cualquier voz, con la boca a tiempo.

  python3 avatar.py revisar                       ¿mi computadora alcanza? (no instala nada)
  python3 avatar.py instalar                      LivePortrait, sus pesos, el detector de caras y el alineador (~3 GB, pide «va»)
  python3 avatar.py preparar <imagen> [--nombre levy] [--puntos "x,y;x,y;x,y;x,y;x,y"] [--carpeta mi-negocio/animaciones/avatar]
  python3 avatar.py hablar <carpeta-avatar> <voz.wav|mp3> --texto-archivo guion.txt [--salida x.mp4] [--hasta 8] [--circulo]

Lo pesado vive en ~/.arbrain/avatar (o ARBRAIN_AVATAR_HOME); el avatar de tu agente, en tu carpeta de animaciones.
Cada orden imprime al final líneas CLAVE=valor. Cómo se usa paso a paso: references/avatar.md de god-animation.
Viene de la cadena con la que se hace el presentador de Levy (nov 2026)."""
import os, sys, json, shutil, platform, subprocess, time, re

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
from motor_lp import casa  # noqa: E402  (solo rutas; no importa torch)

LP_REPO = 'https://github.com/KwaiVGI/LivePortrait'
LP_COMMIT = '9b294b3d0536135442ea73cb01e6cb3ca7029dd3'      # la versión con la que se probó (2 jun 2026)
YUNET_URL = 'https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/face_detection_yunet_2023mar.onnx'
PAQUETES = ['torch', 'torchvision', 'torchaudio', 'numpy', 'opencv-python-headless', 'onnxruntime', 'pyyaml', 'rich',
            'scipy', 'soundfile', 'imageio', 'pillow', 'tqdm', 'huggingface_hub', 'scikit-image', 'transformers']
WIN = os.name == 'nt'


def clave(**kv):
    for k, v in kv.items(): print(f'{k.upper()}={v}')


def venv_python():
    return os.path.join(casa(), '.venv', 'Scripts' if WIN else 'bin', 'python.exe' if WIN else 'python')


def en_venv():
    try: return os.path.samefile(sys.prefix, os.path.join(casa(), '.venv'))
    except OSError: return False


def reejecutar_en_venv():
    if en_venv(): return
    py = venv_python()
    if not os.path.exists(py):
        print('Falta instalar: corre «avatar.py instalar» primero.'); clave(estado='SIN_INSTALAR'); sys.exit(3)
    sys.exit(subprocess.call([py, os.path.abspath(__file__)] + sys.argv[1:]))


def ffmpeg():
    f = shutil.which('ffmpeg')
    if not f:
        print('Falta ffmpeg. Pide permiso para instalarlo (macOS: brew install ffmpeg · Windows: winget install ffmpeg).')
        clave(estado='SIN_FFMPEG'); sys.exit(4)
    return f


# ---------------- revisar ----------------
def ram_gb():
    try:
        if sys.platform == 'darwin':
            return int(subprocess.check_output(['sysctl', '-n', 'hw.memsize'])) / 2 ** 30
        if WIN:
            import ctypes
            class M(ctypes.Structure):
                _fields_ = [('l', ctypes.c_ulong), ('m', ctypes.c_ulong), ('t', ctypes.c_ulonglong), ('a', ctypes.c_ulonglong),
                            ('tp', ctypes.c_ulonglong), ('ap', ctypes.c_ulonglong), ('tv', ctypes.c_ulonglong), ('av', ctypes.c_ulonglong), ('e', ctypes.c_ulonglong)]
            m = M(); m.l = ctypes.sizeof(M); ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m)); return m.t / 2 ** 30
        return int(open('/proc/meminfo').read().split('MemTotal:')[1].split()[0]) / 2 ** 20
    except Exception:
        return 0.0


def nvidia():
    if not shutil.which('nvidia-smi'): return None
    try:
        r = subprocess.check_output(['nvidia-smi', '--query-gpu=name,memory.total', '--format=csv,noheader,nounits'], text=True, timeout=10)
        n, m = r.strip().splitlines()[0].rsplit(',', 1); return n.strip(), float(m) / 1024
    except Exception:
        return None


def revisar(_args):
    so = {'darwin': 'macOS', 'win32': 'Windows'}.get(sys.platform, 'Linux'); arq = platform.machine().lower()
    ram = ram_gb(); libre = shutil.disk_usage(os.path.expanduser('~')).free / 2 ** 30
    chip = ''; gpu = 'ninguna'; seg = 4.0
    if so == 'macOS':
        try: chip = subprocess.check_output(['sysctl', '-n', 'machdep.cpu.brand_string'], text=True).strip()
        except Exception: chip = arq
        if arq == 'arm64':
            gpu = f'Apple ({chip})'
            seg = 0.6 if re.search(r'(Max|Ultra)', chip) else 0.9 if 'Pro' in chip else 1.3
        else:
            gpu = 'Mac con Intel'; seg = 4.0
    else:
        nv = nvidia()
        if nv: gpu = f'NVIDIA {nv[0]} ({nv[1]:.0f} GB)'; seg = 0.25 if nv[1] >= 6 else 0.6
    if so == 'macOS' and arq == 'arm64': veredicto = 'ALCANZA' if ram >= 16 else 'LENTO'
    elif gpu.startswith('NVIDIA'): veredicto = 'ALCANZA' if ram >= 12 else 'LENTO'
    else: veredicto = 'LENTO' if ram >= 16 else 'NO'
    if libre < 6: veredicto = 'NO'
    min_10s = seg * 300 / 60 * 1.25            # 10 s de voz = 300 cuadros, más un 25 % de lo demás
    instalado = os.path.exists(venv_python()) and os.path.exists(os.path.join(casa(), 'LivePortrait', 'pretrained_weights', 'liveportrait', 'landmark.onnx'))
    print(f'Computadora: {so} {arq} · {ram:.0f} GB de memoria · tarjeta: {gpu} · {libre:.0f} GB libres')
    print({'ALCANZA': 'Alcanza para el avatar.', 'LENTO': 'Alcanza, pero lento: úsalo en tramos cortos (la intro, el cierre).',
           'NO': 'No alcanza: el video sale sin avatar o con tu cara grabada.'}[veredicto])
    print(f'Cálculo: unos {min_10s:.0f} min por cada 10 s de voz (más con la computadora ocupada).')
    clave(veredicto=veredicto, min_por_10s=f'{min_10s:.1f}', ram_gb=f'{ram:.0f}', gpu=gpu.replace(' ', '_'), libre_gb=f'{libre:.0f}',
          instalado='si' if instalado else 'no', ffmpeg='si' if shutil.which('ffmpeg') else 'no')


# ---------------- instalar ----------------
def python_compatible():
    """Un Python 3.10–3.14 para el entorno (torch no siempre trae ruedas para el más nuevo)."""
    cands = [sys.executable] + [shutil.which(n) for n in ('python3.12', 'python3.11', 'python3.13', 'python3.10', 'python3.14', 'python3', 'python', 'py')]
    for c in cands:
        if not c: continue
        try:
            v = subprocess.check_output([c, '-c', 'import sys;print("%d.%d"%sys.version_info[:2])'], text=True).strip()
            mayor, menor = map(int, v.split('.'))
            if mayor == 3 and 10 <= menor <= 14: return c, v
        except Exception:
            continue
    return None, None


def correr(cmd, **kw):
    print('·', ' '.join(str(c) for c in cmd[:6]), '…' if len(cmd) > 6 else '', flush=True)
    r = subprocess.run(cmd, **kw)
    if r.returncode != 0: clave(estado='FALLA_INSTALAR', paso=os.path.basename(str(cmd[0]))); sys.exit(5)


def instalar(_args):
    C = casa(); os.makedirs(os.path.join(C, 'modelos'), exist_ok=True); t0 = time.time()
    if shutil.disk_usage(os.path.expanduser('~')).free / 2 ** 30 < 6:
        print('Hacen falta al menos 6 GB libres.'); clave(estado='SIN_DISCO'); sys.exit(2)
    ffmpeg()
    py, v = python_compatible()
    if not py: print('Hace falta Python 3.10 a 3.14.'); clave(estado='SIN_PYTHON'); sys.exit(2)
    # 1. LivePortrait en la versión probada
    lp = os.path.join(C, 'LivePortrait')
    if not os.path.isdir(os.path.join(lp, 'src')):
        if shutil.which('git'):
            correr(['git', 'clone', '--quiet', LP_REPO, lp]); correr(['git', '-C', lp, 'checkout', '--quiet', LP_COMMIT])
        else:
            import urllib.request, zipfile, io
            print('· bajando LivePortrait (zip)…', flush=True)
            z = zipfile.ZipFile(io.BytesIO(urllib.request.urlopen(f'{LP_REPO}/archive/{LP_COMMIT}.zip', timeout=120).read()))
            raiz = z.namelist()[0].split('/')[0]; z.extractall(C); os.replace(os.path.join(C, raiz), lp)
    # 2. entorno de Python propio (nunca el del sistema)
    if not os.path.exists(venv_python()): correr([py, '-m', 'venv', os.path.join(C, '.venv')])
    vp = venv_python()
    correr([vp, '-m', 'pip', 'install', '--quiet', '--upgrade', 'pip'])
    correr([vp, '-m', 'pip', 'install', '--quiet'] + PAQUETES)
    # 3. pesos de LivePortrait (solo los de caras humanas; sin los modelos de InsightFace) y detector YuNet (MIT)
    pesos = os.path.join(lp, 'pretrained_weights')
    if not os.path.exists(os.path.join(pesos, 'liveportrait', 'landmark.onnx')):
        correr([vp, '-c', 'import sys;from huggingface_hub import snapshot_download as s;'
                's(repo_id="KwaiVGI/LivePortrait",allow_patterns=["liveportrait/*"],local_dir=sys.argv[1])', pesos])
    yn = os.path.join(C, 'modelos', 'face_detection_yunet_2023mar.onnx')
    if not os.path.exists(yn):
        import urllib.request
        print('· bajando el detector de caras (YuNet)…', flush=True); urllib.request.urlretrieve(YUNET_URL, yn)
    # 4. prueba: el motor arranca y torchaudio trae la alineación forzada
    correr([vp, '-c', 'import sys;sys.path.insert(0,sys.argv[1]);import motor_lp,torch,torchaudio;'
            'from src.live_portrait_wrapper import LivePortraitWrapper;'
            'assert hasattr(torchaudio.functional,"forced_align");print("dispositivo:",motor_lp.dispositivo())', AQUI],
           cwd=lp, env=dict(os.environ, PYTHONPATH=lp))
    # el alineador en español (Apache 2.0) se baja ya, para que el primer video no espere
    correr([vp, '-c', 'import sys;sys.path.insert(0,sys.argv[1]);import alinear;alinear._modelo("cpu");print("alineador listo")', AQUI])
    gb = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(C) for f in fs) / 2 ** 30
    print(f'Listo en {(time.time() - t0) / 60:.0f} min · ocupa {gb:.1f} GB en {C}')
    clave(estado='INSTALADO', casa=C, gb=f'{gb:.1f}')


# ---------------- utilidades de imagen ----------------
def leer_rgb(ruta):
    import cv2, numpy as np
    im = cv2.imread(ruta, cv2.IMREAD_UNCHANGED)
    if im is None: raise SystemExit(f'No pude leer la imagen {ruta}')
    if im.ndim == 2: im = cv2.cvtColor(im, cv2.COLOR_GRAY2BGR)
    if im.shape[2] == 4:      # con transparencia: se aplana sobre el color de su propio borde
        a = im[..., 3:4].astype(np.float32) / 255; rgb = im[..., :3].astype(np.float32)
        borde = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])[(np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]])[:, 0] > 0.5)]
        fondo = np.median(borde, 0) if len(borde) else np.array([24, 18, 30], np.float32)
        im = (rgb * a + fondo * (1 - a)).astype(np.uint8)
    im = cv2.cvtColor(im[..., :3], cv2.COLOR_BGR2RGB)
    h, w = im.shape[:2]; k = min(1.0, 1536 / max(h, w))
    if k < 1: im = cv2.resize(im, (int(w * k) // 2 * 2, int(h * k) // 2 * 2), interpolation=cv2.INTER_AREA)
    elif h % 2 or w % 2: im = im[:h // 2 * 2, :w // 2 * 2]
    return im


def puntos_arg(s):
    if not s: return None
    p = [[float(v) for v in par.split(',')] for par in s.replace(' ', '').split(';') if par]
    if len(p) != 5: raise SystemExit('--puntos lleva 5 pares x,y separados por «;»: ojo, ojo, nariz, comisura, comisura')
    return p


def circulo_caja(lmk, w, h):
    """Cuadro para el círculo: cabeza, hombros y la parte alta del pecho, nunca solo la cara."""
    import numpy as np
    x0, y0 = lmk.min(0); x1, y1 = lmk.max(0); cx, cy = (x0 + x1) / 2, (y0 + y1) / 2; s = max(x1 - x0, y1 - y0)
    lado = int(min(w, h, s * 2.3)) // 2 * 2; cy = cy + s * 0.28
    x = int(np.clip(cx - lado / 2, 0, w - lado)); y = int(np.clip(cy - lado / 2, 0, h - lado))
    return x, y, lado


# ---------------- preparar ----------------
def preparar(args):
    reejecutar_en_venv()
    import cv2, numpy as np
    from motor_lp import Motor
    nombre = re.sub(r'[^a-z0-9-]', '-', (args.nombre or 'agente').lower()).strip('-') or 'agente'
    dst = os.path.join(args.carpeta, nombre); os.makedirs(dst, exist_ok=True)
    im = leer_rgb(args.imagen); cv2.imwrite(os.path.join(dst, 'retrato.png'), cv2.cvtColor(im, cv2.COLOR_RGB2BGR))
    try:
        m = Motor(im, escala=args.escala, vy=args.vy, puntos=puntos_arg(args.puntos))
    except SystemExit as e:
        print(e); clave(estado='NO_CARA', carpeta=dst); sys.exit(6)
    caja = circulo_caja(m.lmk, im.shape[1], im.shape[0])
    # ¿LivePortrait sabe cerrarle los ojos? Se mide con el detector de 203 puntos sobre la pose «ojos cerrados».
    ab0 = m.apertura_ojos(m.pegar(m.cara({}))); ab1 = m.apertura_ojos(m.pegar(m.cara({'ojos': 1.0})))
    cierran = ab1 < 0.45 * ab0
    P = None; registro = [0.0, 0.0]
    cer_ruta = args.ojos_cerrados or (os.path.join(dst, 'ojos-cerrados.png') if os.path.exists(os.path.join(dst, 'ojos-cerrados.png')) else None)
    if cer_ruta:
        from parpadeo import Parpadeo, registrar
        cer = leer_rgb(cer_ruta)
        if cer.shape[:2] != im.shape[:2]: cer = cv2.resize(cer, (im.shape[1], im.shape[0]), interpolation=cv2.INTER_AREA)
        cv2.imwrite(os.path.join(dst, 'ojos-cerrados.png'), cv2.cvtColor(cer, cv2.COLOR_RGB2BGR))
        registro = [round(v, 2) for v in registrar(im, cer, m.p5)]
        P = Parpadeo(m, cer, registro)
    cfg = {'nombre': nombre, 'retrato': 'retrato.png', 'escala': args.escala, 'vy': args.vy,
           'cara': {'fuente': m.fuente_cara, 'confianza': round(float(m.conf_cara), 3), 'puntos': m.p5.round(1).tolist()},
           'circulo': {'x': caja[0], 'y': caja[1], 'lado': caja[2]},
           'ojos': {'cierran_solos': bool(cierran), 'apertura': [round(ab0, 3), round(ab1, 3)],
                    'cerrados': 'ojos-cerrados.png' if P else None, 'registro': registro},
           'ganancias': {'mov': 1.0, 'ceja': 1.0, 'sonrisa': 0.0, 'mirada': 1.0, 'presion': 0.02},
           'creado': time.strftime('%Y-%m-%d')}
    # hoja de prueba: reposo, a, e, i, o, u, m, ojos cerrados, cejas arriba, giro
    poses = [('reposo', {}), ('a', {'abre': 0.82, 'ancho': 0.2}), ('e', {'abre': 0.26, 'ancho': 0.7}), ('i', {'abre': 0.1, 'ancho': 0.8}),
             ('o', {'abre': 0.55, 'ancho': -1.1}), ('u', {'abre': 0.18, 'ancho': -1.3}), ('m (cierra)', {'cierra': 1.0}),
             ('ojos cerrados', {'ojos': 1.0}), ('cejas arriba', {'ceja': 0.5}), ('giro', {'yaw': 6, 'pitch': 2, 'roll': -3})]
    x, y, l = caja; tiles = []
    for et, c in poses:
        if et == 'ojos cerrados' and P:
            xo = m.puntos({'ojos': 0.5}); f = P.mezclar(m.pegar(m.decodificar(xo)), P.cara_cerrada(xo), 1.0)
        else:
            f = m.pegar(m.cara(c))
        f = f[y:y + l, x:x + l]; f = cv2.resize(f, (360, 360), interpolation=cv2.INTER_AREA)
        f = cv2.cvtColor(f, cv2.COLOR_RGB2BGR); cv2.rectangle(f, (0, 0), (360, 34), (20, 16, 26), -1)
        cv2.putText(f, et, (10, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (240, 240, 240), 2, cv2.LINE_AA); tiles.append(f)
    hoja = np.vstack([np.hstack(tiles[:5]), np.hstack(tiles[5:])])
    cv2.imwrite(os.path.join(dst, 'prueba.jpg'), hoja, [cv2.IMWRITE_JPEG_QUALITY, 90])
    json.dump(cfg, open(os.path.join(dst, 'avatar.json'), 'w'), ensure_ascii=False, indent=2)
    ojos = 'CORTINILLA' if P else ('CIERRAN' if cierran else 'NO_CIERRAN')
    print(f'Cara encontrada ({m.fuente_cara}, confianza {m.conf_cara:.2f}). Mira prueba.jpg: diez poses de la boca, los ojos y la cabeza.')
    if ojos == 'NO_CIERRAN':
        print('Los ojos de este personaje no cierran solos: crea ojos-cerrados.png (la misma imagen, solo con los ojos cerrados) '
              'y vuelve a correr preparar con --ojos-cerrados. Sin ella, el parpadeo es apenas un entrecerrar.')
    clave(estado='PREPARADO', carpeta=dst, hoja=os.path.join(dst, 'prueba.jpg'), cara=m.fuente_cara, ojos=ojos, dispositivo=m.dev)


# ---------------- hablar ----------------
def hablar(args):
    reejecutar_en_venv()
    import cv2, numpy as np, threading, concurrent.futures as cf
    from motor_lp import Motor
    from alinear import alinear
    from boca import boca
    from vida import controles
    ff = ffmpeg(); A = os.path.abspath(args.avatar)
    cfg = json.load(open(os.path.join(A, 'avatar.json'))); G = cfg.get('ganancias', {})
    texto = open(args.texto_archivo, encoding='utf-8').read() if args.texto_archivo else (args.texto or '')
    texto = re.sub(r'^\s*[\w-]+\|[^|]*\|', '', texto, flags=re.M)        # acepta guion.txt (ID|sección|texto)
    texto = re.sub(r'\[[^\]]*\]', ' ', texto).strip()
    if not texto: print('Pásame el guion exacto de esta voz (--texto-archivo). Con el texto, la boca sale a tiempo.'); clave(estado='SIN_TEXTO'); sys.exit(7)
    fps = args.fps; salida = os.path.abspath(args.salida or os.path.join(A, 'habla.mp4'))
    tmp = salida + '.trabajo'; os.makedirs(tmp, exist_ok=True); t0 = time.time()
    wav = os.path.join(tmp, 'voz.wav')
    subprocess.run([ff, '-v', 'error', '-y', '-i', args.voz, '-ac', '1', '-ar', '48000', '-c:a', 'pcm_s16le', wav], check=True)
    print('· alineando cada letra con la voz…', flush=True)
    al = alinear(wav, texto); json.dump(al, open(os.path.join(tmp, 'alineacion.json'), 'w'), ensure_ascii=False)
    if al['confianza'] < 0.5:
        print(f'Aviso: la voz y el texto casi no coinciden (confianza {al["confianza"]}). Revisa que el guion sea el de esta voz.')
    dur = al['dur']; N = int(round(dur * fps))
    B = boca(al, wav, fps=fps, cuadros=N)
    C, res = controles(al['palabras'], dur, N, fps, B['cuadros'], G)
    i0 = int(round((args.desde or 0) * fps)); i1 = min(N, int(round(args.hasta * fps)) if args.hasta else N)
    print(f'· boca: {B["cierres"]} cierres p/b/m · {res["parpadeos_min"]} parpadeos por minuto · {i1 - i0} cuadros', flush=True)
    im = cv2.cvtColor(cv2.imread(os.path.join(A, cfg['retrato'])), cv2.COLOR_BGR2RGB); H, W = im.shape[:2]
    m = Motor(im, escala=cfg.get('escala', 2.3), vy=cfg.get('vy', -0.125), puntos=cfg['cara']['puntos'] if cfg['cara']['fuente'] == 'manual' else None)
    m.presion = G.get('presion', 0.02)
    OJ = cfg.get('ojos', {}); P = None
    if OJ.get('cerrados') and os.path.exists(os.path.join(A, OJ['cerrados'])):
        from parpadeo import Parpadeo
        P = Parpadeo(m, cv2.cvtColor(cv2.imread(os.path.join(A, OJ['cerrados'])), cv2.COLOR_BGR2RGB), OJ.get('registro', [0, 0]))
    elif OJ and not OJ.get('cierran_solos', True):
        for c in C: c['ojos'] = min(c['ojos'], 0.45)     # sin párpado dibujado: un entrecerrar, no un ojo embarrado
    # restaurar detalle: LivePortrait emborrona un poco; con flujo óptico se trae la textura fina de la imagen original
    # a donde cayó cada píxel, ponderado por confianza, y nunca en ojos ni boca (cambian de forma).
    usar_detalle = not args.sin_detalle
    if usar_detalle:
        srcf = im.astype(np.float32); det = srcf - cv2.GaussianBlur(srcf, (0, 0), 2.0)
        yy, xx = np.mgrid[0:H, 0:W].astype(np.float32); excl = np.ones((H, W), np.float32)
        for z in m.zonas():
            q = ((xx - z['cx']) / z['rx']) ** 2 + ((yy - z['cy']) / z['ry']) ** 2; excl = np.minimum(excl, np.clip((q - 1) / 1.2, 0, 1))
        excl = cv2.GaussianBlur(excl, (0, 0), 3); pm = m.mask[..., 0] if m.mask.ndim == 3 else m.mask
        if pm.dtype != np.float32: pm = pm.astype(np.float32) / (255.0 if pm.max() > 1 else 1.0)
        gris_src = cv2.cvtColor(im, cv2.COLOR_RGB2GRAY); tl = threading.local()

    def post(cara, cara_cer=None, b=0.0):
        out = m.pegar(cara)
        if cara_cer is not None: out = P.mezclar(out, cara_cer, b)
        if not usar_detalle: return out
        if not hasattr(tl, 'd'): tl.d = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
        o = out.astype(np.float32); fl = tl.d.calc(cv2.cvtColor(out, cv2.COLOR_RGB2GRAY), gris_src, None)
        mx, my = xx + fl[..., 0], yy + fl[..., 1]
        dw = cv2.remap(det, mx, my, cv2.INTER_LINEAR); sw = cv2.remap(srcf, mx, my, cv2.INTER_LINEAR)
        err = np.abs(cv2.GaussianBlur(sw, (0, 0), 2) - cv2.GaussianBlur(o, (0, 0), 2)).mean(2); conf = np.clip(1 - (err - 8) / 20, 0, 1)
        w = 0.85 * conf * cv2.remap(excl, mx, my, cv2.INTER_LINEAR, borderValue=1) * pm
        return np.clip(o + dw * w[..., None], 0, 255).astype(np.uint8)

    seg_audio = ['-ss', f'{i0 / fps:.3f}', '-t', f'{(i1 - i0) / fps:.3f}', '-i', wav]
    p1 = subprocess.Popen([ff, '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(fps), '-i', '-'] + seg_audio +
                          ['-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-crf', '17', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k',
                           '-shortest', '-movflags', '+faststart', salida], stdin=subprocess.PIPE)
    p2 = None
    if args.circulo:
        cx, cy, lado = cfg['circulo']['x'], cfg['circulo']['y'], cfg['circulo']['lado']; L = min(720, lado) // 2 * 2
        yy2, xx2 = np.mgrid[0:L, 0:L].astype(np.float32); r = np.hypot(xx2 - L / 2 + 0.5, yy2 - L / 2 + 0.5)
        alfa = (np.clip(L / 2 - r, 0, 1.5) / 1.5 * 255).astype(np.uint8)
        circ = os.path.splitext(salida)[0] + '-circulo.mov'
        p2 = subprocess.Popen([ff, '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', f'{L}x{L}', '-r', str(fps), '-i', '-'] + seg_audio +
                              ['-map', '0:v', '-map', '1:a', '-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le',
                               '-c:a', 'pcm_s16le', '-shortest', circ], stdin=subprocess.PIPE)
    pool = cf.ThreadPoolExecutor(3); cola = []; tg = time.time()

    def escribir(fut):
        fr = fut.result(); p1.stdin.write(fr.tobytes())
        if p2:
            c = cv2.resize(fr[cy:cy + lado, cx:cx + lado], (L, L), interpolation=cv2.INTER_AREA)
            p2.stdin.write(np.dstack([c, alfa]).tobytes())
    for k, i in enumerate(range(i0, i1)):
        c = C[i]
        if P:
            b = c['ojos']; x = m.puntos(dict(c, ojos=0.5 * b))
            cola.append(pool.submit(post, m.decodificar(x), P.cara_cerrada(x) if b > 0.12 else None, b))
        else:
            cola.append(pool.submit(post, m.cara(c)))
        while len(cola) > 9: escribir(cola.pop(0))
        if k == 15 or (k and k % 300 == 0):
            spf = (time.time() - tg) / (k + 1); print(f'· {k + 1}/{i1 - i0} cuadros · {spf:.2f} s por cuadro · faltan ~{spf * (i1 - i0 - k) / 60:.0f} min', flush=True)
    for f in cola: escribir(f)
    pool.shutdown(); p1.stdin.close(); p1.wait()
    if p2: p2.stdin.close(); p2.wait()
    json.dump({'cuadros': i1 - i0, 'fps': fps, 'segundos': round(time.time() - t0, 1), 'seg_por_cuadro': round((time.time() - tg) / max(1, i1 - i0), 3),
               'confianza_alineacion': al['confianza'], 'cierres': B['cierres'], **res}, open(os.path.join(tmp, 'resumen.json'), 'w'), indent=1)
    print(f'Listo: {i1 - i0} cuadros en {(time.time() - t0) / 60:.1f} min.')
    clave(estado='LISTO', video=salida, circulo=(os.path.splitext(salida)[0] + '-circulo.mov') if p2 else '', trabajo=tmp,
          confianza=al['confianza'], cierres=B['cierres'])


def main():
    import argparse
    ap = argparse.ArgumentParser(description='El avatar de tu agente: una imagen suya que habla.')
    sub = ap.add_subparsers(dest='orden', required=True)
    sub.add_parser('revisar'); sub.add_parser('instalar')
    p = sub.add_parser('preparar'); p.add_argument('imagen'); p.add_argument('--nombre'); p.add_argument('--puntos')
    p.add_argument('--carpeta', default=os.path.join('mi-negocio', 'animaciones', 'avatar')); p.add_argument('--ojos-cerrados')
    p.add_argument('--escala', type=float, default=2.3); p.add_argument('--vy', type=float, default=-0.125)
    h = sub.add_parser('hablar'); h.add_argument('avatar'); h.add_argument('voz'); h.add_argument('--texto'); h.add_argument('--texto-archivo')
    h.add_argument('--salida'); h.add_argument('--fps', type=int, default=30); h.add_argument('--desde', type=float); h.add_argument('--hasta', type=float)
    h.add_argument('--circulo', action='store_true'); h.add_argument('--sin-detalle', action='store_true')
    a = ap.parse_args()
    {'revisar': revisar, 'instalar': instalar, 'preparar': preparar, 'hablar': hablar}[a.orden](a)


if __name__ == '__main__':
    main()
