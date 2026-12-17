"""Studio One inside the UNT round hall, built on the team's velodrome.glb (metres, +Y up, the model's own frame).
Writes studio-one.glb (the centre plus the interior) and plain grey renders from four cameras.
    python3 studio_one_model.py"""
import numpy as np, trimesh, json
from trimesh.ray.ray_pyembree import RayMeshIntersector
from PIL import Image

C = np.array([-32.9, -37.9])          # centre of the round hall (x, z)
R, H = 14.0, 12.0                     # its radius and height in the model
TB = np.radians(38.0)                 # toward the studio block, whose end wall cuts the drum as a chord
CHORD = 9.94                          # that wall's distance from the centre
TS = TB + np.pi                       # the set, opposite the block
TD = TS + np.radians(52)              # the forecast wall
TO = TS - np.radians(80)              # the scenery doors

def P(t, r, y):
    return np.array([C[0] + r * np.cos(t), y, C[1] + r * np.sin(t)])

def arc_strip(t0, t1, r0, r1, y0, y1, n=48):
    """A curved slab: angles t0..t1, radii r0..r1, heights y0..y1."""
    ts = np.linspace(t0, t1, n); v = []; f = []
    for t in ts:
        for r in (r0, r1):
            for y in (y0, y1):
                v.append(P(t, r, y))
    v = np.array(v)
    for i in range(n - 1):
        a = i * 4; b = a + 4
        for q in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)):
            pass
        quads = [(a, a+1, b+1, b), (a+2, b+2, b+3, a+3), (a, b, b+2, a+2), (a+1, a+3, b+3, b+1)]
        for q in quads:
            f += [(q[0], q[1], q[2]), (q[0], q[2], q[3])]
    f += [(0, 1, 3), (0, 3, 2)]; e = (n - 1) * 4; f += [(e, e+2, e+3), (e, e+3, e+1)]
    return trimesh.Trimesh(v, f, process=False)

def box(centre, size, yaw=0.0):
    m = trimesh.creation.box(extents=size)
    m.apply_transform(trimesh.transformations.rotation_matrix(-yaw, [0, 1, 0]))
    m.apply_translation(centre); return m

def facing(t):   # yaw so a box's local x runs along the wall (tangent) at angle t
    return t + np.pi / 2

def half_disc(t, r, ybase, rad, n=48):
    """The dial: a flat half disc on the wall at angle t, flat side down."""
    tang = np.array([-np.sin(t), 0, np.cos(t)]); c = P(t, r, ybase)
    v = [c] + [c + tang * rad * np.cos(a) + np.array([0, rad * np.sin(a), 0]) for a in np.linspace(0, np.pi, n)]
    f = [(0, i, i + 1) for i in range(1, n)]
    return trimesh.Trimesh(np.array(v), f, process=False)

parts = {}   # material -> list of meshes
def add(mat, m): parts.setdefault(mat, []).append(m)

# floor and the set
add("floor", trimesh.creation.cylinder(radius=R - 0.05, height=0.04, sections=96).apply_transform(trimesh.transformations.translation_matrix([C[0], 0.02, C[1]]) @ trimesh.transformations.rotation_matrix(np.pi/2, [1, 0, 0])))
add("frame", arc_strip(TS - np.radians(24), TS + np.radians(24), R - 0.9, R - 0.1, 0.0, 7.2))          # concrete frame round the screen
add("screen", arc_strip(TS - np.radians(19), TS + np.radians(19), R - 0.95, R - 0.9, 1.2, 6.0))        # back-projection screen, about 9 m by 4.8 m
for side in (-1, 1):                                                                                     # two stacks of nine monitors
    for i in range(3):
        for j in range(3):
            t = TS + side * np.radians(27 + i * 3.2)
            add("monitor", box(P(t, R - 1.0, 1.6 + j * 1.0), (0.66, 0.75, 0.5), facing(t)))
add("desk", arc_strip(TS - np.radians(11), TS + np.radians(11), 8.4, 9.1, 0.0, 0.78))                 # the curved desk, teal front
add("desktop", arc_strip(TS - np.radians(11.5), TS + np.radians(11.5), 8.3, 9.2, 0.78, 0.83))
for d in (-3.2, 3.2):                                                                                    # two chairs behind it
    t = TS + np.radians(d); add("chair", box(P(t, 9.9, 0.45), (0.6, 0.9, 0.6), facing(t)))
add("dialframe", arc_strip(TD - np.radians(10), TD + np.radians(10), R - 0.5, R - 0.1, 1.2, 4.0))     # forecast wall
add("dial", half_disc(TD, R - 0.55, 1.5, 2.4))
add("platform", trimesh.creation.cylinder(radius=1.3, height=0.25, sections=48).apply_transform(trimesh.transformations.translation_matrix(P(TD, 10.8, 0.125)) @ trimesh.transformations.rotation_matrix(np.pi/2, [1, 0, 0])))
add("door", arc_strip(TO - np.radians(9), TO + np.radians(9), R - 0.35, R - 0.3, 0.0, 6.5))           # scenery doors in the drum

# the audience: five rows rising toward the block's end wall, the gallery window in that wall above them
for k in range(5):
    r0 = 4.4 + k * 1.0; y = 0.45 * (k + 1)
    add("tier", arc_strip(TB - np.radians(48), TB + np.radians(48), r0, CHORD + 0.3 if k == 4 else r0 + 1.0, 0.0, y))
    add("seats", arc_strip(TB - np.radians(45), TB + np.radians(45), r0 + 0.55, r0 + 0.75, y, y + 0.85))
u = np.array([np.cos(TB), 0, np.sin(TB)]); wallc = np.array([C[0], 0, C[1]]) + u * (CHORD - 0.04)
add("gallery", box(wallc + [0, 3.75, 0], (9.0, 1.5, 0.04), facing(TB)))      # gallery window, the block's mezzanine behind it
add("door", box(wallc + [0, 1.2, 0] + np.cross([0, 1, 0], u) * 7.5, (2.0, 2.4, 0.04), facing(TB)))   # door into the block, at floor level
# cameras on the floor between the set and the seats
for t, r in ((TS + np.radians(180), 1.0), (TS + np.radians(150), 3.4), (TS - np.radians(150), 3.4)):
    p = P(t, r, 0); add("camera", box(p + [0, 0.7, 0], (0.5, 1.4, 0.5))); add("camera", box(p + [0, 1.65, 0], (0.55, 0.55, 0.95), facing(t)))
pc = P(TS + np.radians(205), 5.0, 0); add("camera", box(pc + [0, 1.2, 0], (0.5, 2.4, 0.5))); add("camera", box(pc + [0, 2.5, 0], (3.2, 0.25, 0.3), TS))
# the lighting grid at 9.5 m and its lamps
for k in np.arange(-10, 10.1, 2.0):
    add("grid", box([C[0] + k, 9.5, C[1]], (0.08, 0.08, 20.0))); add("grid", box([C[0], 9.5, C[1] + k], (20.0, 0.08, 0.08)))
for a in np.arange(-8, 8.1, 4):
    for b in np.arange(-8, 8.1, 4):
        add("lamp", box([C[0] + a, 9.1, C[1] + b], (0.45, 0.55, 0.45)))

interior = {k: trimesh.util.concatenate(v) for k, v in parts.items()}

# ---- the glb: the team's centre untouched, the interior added beside it
scene = trimesh.load("velodrome.glb")
for k, m in interior.items():
    scene.add_geometry(m, node_name=f"studio-one_{k}", geom_name=f"studio-one_{k}")
scene.export("studio-one.glb")

# ---- plain grey renders
shell = []
for name in scene.graph.nodes_geometry:
    if name.startswith("studio-one_"): continue
    T, g = scene.graph[name]; m = scene.geometry[g].copy(); m.apply_transform(T); shell.append(("shell", m))
allm = shell + list(interior.items())
GREY = {"shell": .78, "floor": .55, "frame": .74, "screen": .92, "monitor": .35, "desk": .52, "desktop": .85, "chair": .70, "dialframe": .74,
        "dial": .95, "platform": .80, "door": .50, "tier": .66, "seats": .45, "gallery": .25, "camera": .42, "grid": .30, "lamp": .28}
mesh = trimesh.util.concatenate([m for _, m in allm])
tone = np.concatenate([np.full(len(m.faces), GREY.get(k, .7)) for k, m in allm])
ray = RayMeshIntersector(mesh)

def render(name, eye, target, lens=32.0, w=1600, h=900):
    eye = np.array(eye, float); f = np.array(target, float) - eye; f /= np.linalg.norm(f)
    rgt = np.cross(f, [0, 1, 0]); rgt /= np.linalg.norm(rgt); up = np.cross(rgt, f)
    half = 18.0 / lens; xs = np.linspace(-half, half, w); ys = np.linspace(half * h / w, -half * h / w, h)
    X, Y = np.meshgrid(xs, ys); d = f[None, None] + X[..., None] * rgt + Y[..., None] * up
    d = (d / np.linalg.norm(d, axis=2, keepdims=True)).reshape(-1, 3)
    o = np.repeat(eye[None], len(d), 0)
    tri, idx, loc = ray.intersects_id(o, d, multiple_hits=False, return_locations=True)
    img = np.full(len(d), 0.12)
    n = mesh.face_normals[tri]; dd = d[idx]
    lam = np.abs((n * dd).sum(1))                       # facing the camera
    sky = 0.5 + 0.5 * np.abs(n[:, 1])
    dist = np.linalg.norm(loc - eye, axis=1)
    img[idx] = np.clip(tone[tri] * (0.45 + 0.4 * lam + 0.15 * sky) * np.exp(-dist / 120), 0, 1)
    Image.fromarray((img.reshape(h, w) * 255).astype(np.uint8)).convert("RGB").save(f"clay_{name}.jpg", quality=92)
    return {"eye": eye.round(2).tolist(), "target": np.array(target).round(2).tolist(), "lens_mm": lens}

cams = {
  "main": render("main", P(TB, 8.9, 2.25 + 1.45), P(TS, 10.0, 2.4), 28),
  "desk": render("desk", P(TS + np.radians(7), 3.6, 1.5), P(TS, 10.5, 1.7), 40),
  "dial": render("dial", P(TD + np.radians(4), 6.0, 1.6), P(TD, 13.0, 2.4), 32),
  "reverse": render("reverse", P(TS, 7.6, 1.6), P(TB, 8.0, 2.6), 28),
}
json.dump(cams, open("cameras.json", "w"), indent=1)
print("ok", {k: len(v.faces) for k, v in interior.items()})
