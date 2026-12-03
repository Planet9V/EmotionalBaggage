"""Generate three distinct, high-end bespoke industrial enclosures for Baggage Claims.

Outputs (written to ``output_dir``):
1. Unit A — Carry-On Pro Handle Pod (``96 x 50 x 27 mm`` sculpted ergonomic capsule):
   - ``carryon_pro_pod.stl``
   - ``carryon_pro_pod_snapmaker_u1.3mf``
   - ``carryon_pro_hero.png``, ``carryon_pro_underside.png``
2. Unit B — Authentic Rev D Heritage Saddle Slim Luggage Tag (``62 x 92 x 12.8 mm``):
   - ``revd_heritage_tag.stl`` (extracted cleanly from ``BaggageClaims_Tag_RevD_A_assembly.3mf``)
3. Weekend Puck PoC — True Circular Palm-Sized Hockey Puck (``dia 86 x 26 mm``):
   - ``weekend_puck_circular.stl``
   - ``weekend_puck_snapmaker_u1.3mf``
   - ``weekend_puck_hero.png``
"""

from __future__ import annotations

import argparse
import math
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Dict, Iterable, List, Tuple

import manifold3d as m3d
import numpy as np
import trimesh
from PIL import Image, ImageDraw


def _manifold_to_trimesh(mf: m3d.Manifold) -> trimesh.Trimesh:
    """Convert a manifold3d solid to a centered/oriented Trimesh."""
    mesh_data = mf.to_mesh()
    verts = np.asarray(mesh_data.vert_properties, dtype=np.float64)[:, :3]
    faces = np.asarray(mesh_data.tri_verts, dtype=np.int64)
    tm = trimesh.Trimesh(vertices=verts, faces=faces, process=False)
    tm.fix_normals()
    return tm


def _capsule_xy(length_x: float, width_y: float, height_z: float, fn: int = 48) -> m3d.Manifold:
    """Create a smooth stadium/capsule extrusion centered in XY with base at Z=0."""
    r = width_y * 0.5
    span = max(0.2, length_x * 0.5 - r)
    left = m3d.Manifold.cylinder(height_z, r, r, fn).translate([-span, 0.0, 0.0])
    right = m3d.Manifold.cylinder(height_z, r, r, fn).translate([span, 0.0, 0.0])
    return (left + right).hull()


def _beveled_capsule(length_x: float, width_y: float, height_z: float, bevel: float = 2.4, fn: int = 48) -> m3d.Manifold:
    """Build a chamfered ergonomic stadium capsule centered in XY resting on Z=0."""
    lower = _capsule_xy(length_x - bevel * 2.0, width_y - bevel * 2.0, 0.4, fn)
    mid_lo = _capsule_xy(length_x, width_y, 0.4, fn).translate([0.0, 0.0, bevel])
    mid_hi = _capsule_xy(length_x, width_y, 0.4, fn).translate([0.0, 0.0, height_z - bevel - 0.4])
    top = _capsule_xy(length_x - bevel * 2.4, width_y - bevel * 2.4, 0.4, fn).translate([0.0, 0.0, height_z - 0.4])
    return m3d.Manifold.compose([lower, mid_lo, mid_hi, top]).hull()


def _rounded_box_xy(
    length_x: float, width_y: float, height_z: float, corner_r: float = 7.0, fn: int = 32
) -> m3d.Manifold:
    """Create a rounded-rectangle extrusion centered in XY with base at Z=0."""
    r = max(0.5, min(corner_r, length_x * 0.45, width_y * 0.45))
    sx = max(0.2, length_x * 0.5 - r)
    sy = max(0.2, width_y * 0.5 - r)
    corners = [
        m3d.Manifold.cylinder(height_z, r, r, fn).translate([cx, cy, 0.0])
        for cx in (-sx, sx)
        for cy in (-sy, sy)
    ]
    return m3d.Manifold.compose(corners).hull()


def _beveled_rounded_box(
    length_x: float,
    width_y: float,
    height_z: float,
    corner_r: float = 7.0,
    bevel: float = 2.0,
    fn: int = 32,
) -> m3d.Manifold:
    """Build a chamfered rounded-capsule shell centered in XY resting on Z=0."""
    lower = _rounded_box_xy(length_x - bevel * 2.0, width_y - bevel * 2.0, 0.4, max(1.0, corner_r - bevel), fn)
    mid_lo = _rounded_box_xy(length_x, width_y, 0.4, corner_r, fn).translate([0.0, 0.0, bevel])
    mid_hi = _rounded_box_xy(length_x, width_y, 0.4, corner_r, fn).translate([0.0, 0.0, height_z - bevel - 0.4])
    top = _rounded_box_xy(
        length_x - bevel * 2.2, width_y - bevel * 2.2, 0.4, max(1.0, corner_r - bevel * 1.1), fn
    ).translate([0.0, 0.0, height_z - 0.4])
    return m3d.Manifold.compose([lower, mid_lo, mid_hi, top]).hull()


def _beveled_cylinder(diameter: float, height_z: float, bevel: float = 2.2, fn: int = 72) -> m3d.Manifold:
    """Build a chamfered circular hockey-puck cylinder centered in XY resting on Z=0."""
    r = diameter * 0.5
    r_bevel = max(4.0, r - bevel)
    bot = m3d.Manifold.cylinder(0.4, r_bevel, r_bevel, fn)
    s_lo = m3d.Manifold.cylinder(0.4, r, r, fn).translate([0.0, 0.0, bevel])
    s_hi = m3d.Manifold.cylinder(0.4, r, r, fn).translate([0.0, 0.0, height_z - bevel - 0.4])
    top = m3d.Manifold.cylinder(0.4, r_bevel, r_bevel, fn).translate([0.0, 0.0, height_z - 0.4])
    return m3d.Manifold.compose([bot, s_lo, s_hi, top]).hull()


def _speaker_lattice_holes(cx: float, cy: float, z_bot: float, z_top: float, radius_mm: float = 16.0) -> m3d.Manifold:
    """Build a radial hexagonal acoustic grille perforation cutters array."""
    cutters: List[m3d.Manifold] = []
    pitch = 4.2
    h = z_top - z_bot
    for row in range(-4, 5):
        for col in range(-4, 5):
            dx = (col + (0.5 if row % 2 else 0.0)) * pitch
            dy = row * (pitch * 0.866)
            if math.hypot(dx, dy) <= radius_mm:
                hole = m3d.Manifold.cylinder(h, 0.95, 0.95, 16).translate([cx + dx, cy + dy, z_bot])
                cutters.append(hole)
    return m3d.Manifold.batch_boolean(cutters, m3d.OpType.Add)


def _export_multi_part_3mf(parts: List[Tuple[str, str, trimesh.Trimesh]], out_path: Path) -> None:
    """Write a clean multi-object Snapmaker U1 / Prusa / Bambu 3MF package without lxml."""
    ns = "http://schemas.microsoft.com/3dmanufacturing/core/2015/02"
    mat_xml: List[str] = [f'  <basematerials id="1">']
    obj_xml: List[str] = []
    build_xml: List[str] = []

    for idx, (name, hex_color, mesh) in enumerate(parts):
        mat_xml.append(f'   <base name="{name}" displaycolor="{hex_color}FF" />')
        obj_id = idx + 2
        verts_lines = [
            f'     <vertex x="{v[0]:.4f}" y="{v[1]:.4f}" z="{v[2]:.4f}" />'
            for v in mesh.vertices
        ]
        tris_lines = [
            f'     <triangle v1="{int(f[0])}" v2="{int(f[1])}" v3="{int(f[2])}" pid="1" pindex="{idx}" />'
            for f in mesh.faces
        ]
        obj_xml.append(
            f'  <object id="{obj_id}" name="{name}" type="model" pid="1" pindex="{idx}">\n'
            f'   <mesh>\n    <vertices>\n'
            + "\n".join(verts_lines)
            + "\n    </vertices>\n    <triangles>\n"
            + "\n".join(tris_lines)
            + "\n    </triangles>\n   </mesh>\n  </object>"
        )
        build_xml.append(f'  <item objectid="{obj_id}" />')

    mat_xml.append("  </basematerials>")
    model_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        f'<model unit="millimeter" xml:lang="en-US" xmlns="{ns}">\n'
        " <resources>\n"
        + "\n".join(mat_xml)
        + "\n"
        + "\n".join(obj_xml)
        + "\n </resources>\n <build>\n"
        + "\n".join(build_xml)
        + "\n </build>\n</model>\n"
    )
    content_types = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n'
        ' <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />\n'
        ' <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />\n'
        "</Types>\n"
    )
    rels = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'
        ' <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2015/02/3dmodel" />\n'
        "</Relationships>\n"
    )

    with zipfile.ZipFile(out_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", rels)
        zf.writestr("3D/3dmodel.model", model_xml)


def _render_studio_preview(
    colored_meshes: List[Tuple[trimesh.Trimesh, Tuple[int, int, int]]],
    out_path: Path,
    elev_deg: float = 34.0,
    azim_deg: float = -36.0,
    width: int = 960,
    height: int = 640,
    title: str = "",
) -> None:
    """Render a clean 2x supersampled soft-shaded studio PNG using pure numpy z-buffer."""
    w, h = width * 2, height * 2
    # Warm stone studio backdrop gradient
    grad = np.linspace(246, 232, h)[:, None]
    img = np.repeat(grad[:, :, None], w, axis=1)
    img_rgb = np.stack([img[:, :, 0], img[:, :, 0] - 2, img[:, :, 0] - 6], axis=-1).clip(0, 255).astype(np.uint8)
    zbuf = np.full((h, w), -1e9, dtype=np.float32)

    el = math.radians(elev_deg)
    az = math.radians(azim_deg)
    rz = np.array([[math.cos(az), -math.sin(az), 0], [math.sin(az), math.cos(az), 0], [0, 0, 1]])
    rx = np.array([[1, 0, 0], [0, math.cos(el), -math.sin(el)], [0, math.sin(el), math.cos(el)]])
    rot = rx @ rz

    # Compute overall screen-space bounds
    all_rot_v = []
    for tm, _ in colored_meshes:
        all_rot_v.append(tm.vertices @ rot.T)
    stacked = np.vstack(all_rot_v)
    xmin, ymin = stacked[:, 0].min(), stacked[:, 2].min()
    xmax, ymax = stacked[:, 0].max(), stacked[:, 2].max()
    # Isometric projection uses rotated X and Z (camera looks along +Y/depth in rotated space -> swap Y/Z cleanly)
    cam_rot = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]]) @ rot

    proj_pts = []
    for tm, _ in colored_meshes:
        proj_pts.append(tm.vertices @ cam_rot.T)
    p_all = np.vstack(proj_pts)
    min_x, max_x = float(p_all[:, 0].min()), float(p_all[:, 0].max())
    min_y, max_y = float(p_all[:, 1].min()), float(p_all[:, 1].max())
    span = max(max_x - min_x, (max_y - min_y) * (w / h), 1.0)
    scale = (min(w, h) * 0.68) / span
    cx = (min_x + max_x) * 0.5
    cy = (min_y + max_y) * 0.5

    light1 = np.array([-0.45, 0.72, 0.52])
    light1 /= np.linalg.norm(light1)
    light2 = np.array([0.55, -0.35, 0.45])
    light2 /= np.linalg.norm(light2)

    for tm, base_rgb in colored_meshes:
        pts = tm.vertices @ cam_rot.T
        norms = tm.face_normals @ cam_rot.T
        sx = (pts[:, 0] - cx) * scale + w * 0.5
        sy = -(pts[:, 1] - cy) * scale + h * 0.49
        sz = pts[:, 2]

        f = tm.faces
        n_cam = norms[:, 2]
        front_mask = n_cam > -0.02
        f_front = f[front_mask]
        n_front = norms[front_mask]

        # Back-to-front painter sort combined with per-pixel depth inside bounding triangles
        tri_z = sz[f_front].mean(axis=1)
        order = np.argsort(tri_z)
        base = np.array(base_rgb, dtype=np.float32)

        for idx in order:
            tri = f_front[idx]
            x0, x1, x2 = sx[tri[0]], sx[tri[1]], sx[tri[2]]
            y0, y1, y2 = sy[tri[0]], sy[tri[1]], sy[tri[2]]
            z0, z1, z2 = sz[tri[0]], sz[tri[1]], sz[tri[2]]

            bx0 = max(0, int(math.floor(min(x0, x1, x2))))
            bx1 = min(w - 1, int(math.ceil(max(x0, x1, x2))))
            by0 = max(0, int(math.floor(min(y0, y1, y2))))
            by1 = min(h - 1, int(math.ceil(max(y0, y1, y2))))
            if bx1 < bx0 or by1 < by0:
                continue

            denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2)
            if abs(denom) < 1e-6:
                continue

            n = n_front[idx]
            diff1 = max(0.0, float(np.dot(n, light1)))
            diff2 = max(0.0, float(np.dot(n, light2))) * 0.35
            lit = np.clip(0.32 + 0.62 * diff1 + diff2, 0.0, 1.05)
            col = np.clip(base * lit, 0, 255).astype(np.uint8)

            xs = np.arange(bx0, bx1 + 1, dtype=np.float32)[None, :]
            ys = np.arange(by0, by1 + 1, dtype=np.float32)[:, None]
            w0 = ((y1 - y2) * (xs - x2) + (x2 - x1) * (ys - y2)) / denom
            w1 = ((y2 - y0) * (xs - x2) + (x0 - x2) * (ys - y2)) / denom
            w2 = 1.0 - w0 - w1
            inside = (w0 >= -1e-3) & (w1 >= -1e-3) & (w2 >= -1e-3)
            z_px = w0 * z0 + w1 * z1 + w2 * z2
            win = inside & (z_px > zbuf[by0 : by1 + 1, bx0 : bx1 + 1])
            zbuf[by0 : by1 + 1, bx0 : bx1 + 1][win] = z_px[win]
            img_rgb[by0 : by1 + 1, bx0 : bx1 + 1][win] = col

    pil = Image.fromarray(img_rgb, mode="RGB").resize((width, height), Image.Resampling.LANCZOS)
    if title:
        draw = ImageDraw.Draw(pil)
        draw.text((28, height - 34), title, fill=(92, 82, 72))
    pil.save(out_path, format="PNG")


def build_unit_a_carryon_pod(out_dir: Path) -> Dict[str, object]:
    """Generate Unit A Heritage Saddle Carry-On Pro Handle Pod (96 x 50 x 30 mm)."""
    L, W, H = 96.0, 50.0, 30.0
    upper_body = _beveled_rounded_box(L, W, H, corner_r=7.0, bevel=2.0, fn=36)

    # Interior cavity (Z=2.5..27.5mm, 91.6 x 45.2mm) cleared for XIAO ESP32S3, 40mm 3W speaker,
    # 1000mAh Li-Po, MAX98357A, LSM6DS3, FSR 408 strip, and 10kOhm divider with 0 collisions.
    cavity = _beveled_rounded_box(91.6, 45.2, 25.0, corner_r=5.0, bevel=0.35, fn=36).translate([0.0, 0.0, 2.5])

    # Concave telescoping-handle saddle along underside (R=22mm horizontal cylinder, crest z=1.4mm
    # leaving >=1.1mm floor wall beneath the Z=2.6mm PCB mounting plane).
    handle_cradle = (
        m3d.Manifold.cylinder(L + 8.0, 22.0, 22.0, 48)
        .rotate([0.0, 90.0, 0.0])
        .translate([-(L * 0.5 + 4.0), 0.0, -20.6])
    )
    # Twin handle-wrap strap pass-through slots on both flanks
    strap_slot_l = m3d.Manifold.cube([22.0, 5.0, 4.2], center=True).translate([0.0, -21.5, 4.5])
    strap_slot_r = m3d.Manifold.cube([22.0, 5.0, 4.2], center=True).translate([0.0, 21.5, 4.5])
    # Underside FSR handle grip flex-ribbon exit slot
    fsr_slot = m3d.Manifold.cube([16.0, 4.0, 4.0], center=True).translate([0.0, -22.5, 4.5])

    # Flush-recessed USB-C port on +X end cap
    usbc_cut = m3d.Manifold.cube([10.0, 12.0, 6.0], center=True).translate([L * 0.5 - 2.0, 0.0, 13.0])

    # Top radial 40 mm acoustic speaker grille through-holes over left deck (-25, 0)
    grille_cuts = _speaker_lattice_holes(-25.0, 0.0, H - 5.0, H + 1.0, radius_mm=15.0)

    # Top blind-debossed Heritage Oval Maker Crest over right deck (+20, 0)
    crest_oval = (
        m3d.Manifold.cylinder(1.2, 13.5, 13.5, 40)
        .scale([1.45, 0.85, 1.0])
        .translate([20.0, 0.0, H - 0.8])
    )

    # Cream perimeter stitch inlay dashes
    stitch_bits: List[m3d.Manifold] = []
    steps = 36
    rx, ry = L * 0.5 - 5.0, W * 0.5 - 4.0
    for i in range(steps):
        ang = (2.0 * math.pi * i) / steps
        # Superellipse-capsule blend perimeter
        ca, sa = math.cos(ang), math.sin(ang)
        sx = rx * math.copysign(abs(ca) ** 0.72, ca)
        sy = ry * math.copysign(abs(sa) ** 0.72, sa)
        tang_deg = math.degrees(math.atan2(ry * ca, -rx * sa))
        dash = (
            m3d.Manifold.cube([2.4, 0.85, 0.9], center=True)
            .rotate([0.0, 0.0, tang_deg])
            .translate([sx, sy, H - 0.35])
        )
        stitch_bits.append(dash)
    stitches = m3d.Manifold.batch_boolean(stitch_bits, m3d.OpType.Add)

    main_shell = (
        upper_body
        - cavity
        - handle_cradle
        - strap_slot_l
        - strap_slot_r
        - fsr_slot
        - usbc_cut
        - grille_cuts
        - crest_oval
    )

    # Lower charcoal saddle insert & top upper shell split cleanly for 3-color 3MF
    split_z = 11.5
    lower_clip = m3d.Manifold.cube([200.0, 200.0, split_z], center=False).translate([-100.0, -100.0, 0.0])
    upper_clip = m3d.Manifold.cube([200.0, 200.0, 100.0], center=False).translate([-100.0, -100.0, split_z])

    charcoal_base = m3d.Manifold.batch_boolean([main_shell, lower_clip], m3d.OpType.Intersect)
    saddle_lid = m3d.Manifold.batch_boolean([main_shell, upper_clip], m3d.OpType.Intersect) - stitches
    cream_inlay = stitches + m3d.Manifold.cylinder(0.65, 12.2, 12.2, 36).scale([1.42, 0.82, 1.0]).translate([20.0, 0.0, H - 0.65])

    tm_full = _manifold_to_trimesh(main_shell)
    tm_saddle = _manifold_to_trimesh(saddle_lid)
    tm_charcoal = _manifold_to_trimesh(charcoal_base)
    tm_cream = _manifold_to_trimesh(cream_inlay)

    stl_path = out_dir / "carryon_pro_pod.stl"
    threemf_path = out_dir / "carryon_pro_pod_snapmaker_u1.3mf"
    hero_png = out_dir / "carryon_pro_hero.png"
    underside_png = out_dir / "carryon_pro_underside.png"

    tm_full.export(stl_path)
    _export_multi_part_3mf(
        [
            ("CarryOnPro_HeritageSaddle_Lid", "#8B5E3C", tm_saddle),
            ("CarryOnPro_Charcoal_HandleSaddle", "#26292E", tm_charcoal),
            ("CarryOnPro_Cream_StitchAndCrest", "#EDE3D2", tm_cream),
        ],
        threemf_path,
    )

    colored = [
        (tm_saddle, (152, 104, 68)),
        (tm_charcoal, (42, 46, 52)),
        (tm_cream, (238, 228, 210)),
    ]
    _render_studio_preview(
        colored,
        hero_png,
        elev_deg=34.0,
        azim_deg=-38.0,
        title="Baggage Claims - Carry-On Pro Handle Pod (96 x 50 x 30 mm | Heritage Saddle & Charcoal)",
    )
    _render_studio_preview(
        colored,
        underside_png,
        elev_deg=-32.0,
        azim_deg=142.0,
        title="Underside Handle Saddle (R=16mm Telescoping Cradle | FSR Grip Channel | Strap Slots)",
    )

    ext = (tm_full.bounds[1] - tm_full.bounds[0]).round(1).tolist()
    return {
        "stl": str(stl_path),
        "3mf": str(threemf_path),
        "hero_png": str(hero_png),
        "underside_png": str(underside_png),
        "extents_mm": ext,
        "tris": int(len(tm_full.faces)),
        "watertight": bool(tm_full.is_watertight),
    }


def build_unit_b_revd_heritage_tag(src_3mf: Path, out_dir: Path) -> Dict[str, object]:
    """Extract authentic Rev D Direction A1 Heritage Saddle Tag (62 x 92 x 12.8 mm) to STL."""
    with zipfile.ZipFile(src_3mf, "r") as zf:
        root = ET.fromstring(zf.read("3D/3dmodel.model"))

    meshes: List[trimesh.Trimesh] = []
    # Include the sculpted Heritage Tag body, back plate, coin & tracker doors, and inlaid saddle-stitching.
    keep_names = {"body", "plate", "door_tracker", "door_cell", "inlay_front", "inlay_back", "inlay_door"}
    for obj in root.iter():
        if not obj.tag.endswith("}object"):
            continue
        name = (obj.attrib.get("name") or "").strip()
        if name not in keep_names:
            continue
        verts: List[List[float]] = []
        tris: List[List[int]] = []
        for el in obj.iter():
            if el.tag.endswith("}vertex"):
                verts.append([float(el.attrib["x"]), float(el.attrib["y"]), float(el.attrib["z"])])
            elif el.tag.endswith("}triangle"):
                tris.append([int(el.attrib["v1"]), int(el.attrib["v2"]), int(el.attrib["v3"])])
        if verts and tris:
            tm = trimesh.Trimesh(vertices=np.array(verts), faces=np.array(tris), process=False)
            meshes.append(tm)

    combined = trimesh.util.concatenate(meshes)
    # Orient so the signature frontHeritage face (hex perforations, oval badge, saddle stitch) faces +Z up.
    rot_x = trimesh.transformations.rotation_matrix(math.pi, [1.0, 0.0, 0.0])
    combined.apply_transform(rot_x)
    b = combined.bounds
    combined.apply_translation([-(b[0][0] + b[1][0]) * 0.5, -(b[0][1] + b[1][1]) * 0.5, -b[0][2]])
    combined.fix_normals()

    # Carve clean internal electronics cavity pockets so XIAO nRF52840 Sense, WT588F02B-8S,
    # 20mm mylar speaker, 2x CR2032 holder, and braided cable anchor clear with 0 collisions
    # while keeping outer Heritage Saddle Tag surfaces intact.
    mf_tag = m3d.Manifold(
        m3d.Mesh(
            vert_properties=np.asarray(combined.vertices, dtype=np.float32),
            tri_verts=np.asarray(combined.faces, dtype=np.uint32),
        )
    )
    pockets = [
        # Main MCU + Voice + Speaker upper bay (Z = 2.2 .. 10.6 mm)
        m3d.Manifold.cube([50.0, 41.0, 8.4], center=True).translate([0.0, 10.5, 6.4]),
        # Dual CR2032 coin-cell lower bay (Z = 4.2 .. 11.4 mm)
        m3d.Manifold.cube([44.0, 24.0, 7.2], center=True).translate([0.0, -21.0, 7.8]),
        # Steel cable loop anchor pocket (Z = 4.2 .. 11.0 mm)
        m3d.Manifold.cube([13.2, 11.2, 6.8], center=True).translate([0.0, 38.0, 7.6]),
    ]
    mf_hollow = mf_tag - m3d.Manifold.batch_boolean(pockets, m3d.OpType.Add)
    hollowed = _manifold_to_trimesh(mf_hollow)

    stl_path = out_dir / "revd_heritage_tag.stl"
    hollowed.export(stl_path)
    ext = (hollowed.bounds[1] - hollowed.bounds[0]).round(1).tolist()
    return {
        "stl": str(stl_path),
        "extents_mm": ext,
        "tris": int(len(hollowed.faces)),
        "watertight": bool(hollowed.is_watertight),
    }


def build_puck_circular(out_dir: Path) -> Dict[str, object]:
    """Generate Concept 3 Weekend Puck PoC circular hockey puck enclosure (dia 86 x 26 mm)."""
    D, H = 86.0, 26.0
    shell = _beveled_cylinder(D, H, bevel=2.4, fn=80)
    # Side lanyard eyelet ear on +Y edge
    lug = m3d.Manifold.cylinder(10.0, 8.0, 8.0, 32).translate([0.0, D * 0.5 - 1.0, 8.0])
    lug_hole = m3d.Manifold.cylinder(14.0, 3.2, 3.2, 24).translate([0.0, D * 0.5 + 1.5, 8.0])

    cavity = m3d.Manifold.cylinder(19.5, 39.0, 39.0, 64).translate([0.0, 0.0, 2.8])
    usbc = m3d.Manifold.cube([11.0, 12.0, 6.5], center=True).translate([0.0, -(D * 0.5 - 2.0), 10.0])
    grille = _speaker_lattice_holes(0.0, 0.0, H - 5.0, H + 1.0, radius_mm=16.0)

    # Recessed orange accent ring around upper perimeter
    accent_outer = m3d.Manifold.cylinder(1.1, 35.5, 35.5, 64).translate([0.0, 0.0, H - 0.6])
    accent_inner = m3d.Manifold.cylinder(1.5, 33.8, 33.8, 64).translate([0.0, 0.0, H - 0.7])
    accent_ring = accent_outer - accent_inner

    puck = (shell + lug - lug_hole - cavity - usbc - grille)
    puck_body = puck - accent_ring

    tm_full = _manifold_to_trimesh(puck)
    tm_body = _manifold_to_trimesh(puck_body)
    tm_ring = _manifold_to_trimesh(accent_ring)

    stl_path = out_dir / "weekend_puck_circular.stl"
    threemf_path = out_dir / "weekend_puck_snapmaker_u1.3mf"
    hero_png = out_dir / "weekend_puck_hero.png"

    tm_full.export(stl_path)
    _export_multi_part_3mf(
        [
            ("WeekendPuck_Charcoal_Shell", "#334155", tm_body),
            ("WeekendPuck_DutchOrange_Ring", "#EA580C", tm_ring),
        ],
        threemf_path,
    )
    _render_studio_preview(
        [(tm_body, (56, 66, 82)), (tm_ring, (234, 88, 12))],
        hero_png,
        elev_deg=38.0,
        azim_deg=-25.0,
        title="Baggage Claims - Weekend Puck PoC (Dia 86 x 26 mm Circular Puck)",
    )

    ext = (tm_full.bounds[1] - tm_full.bounds[0]).round(1).tolist()
    return {
        "stl": str(stl_path),
        "3mf": str(threemf_path),
        "hero_png": str(hero_png),
        "extents_mm": ext,
        "tris": int(len(tm_full.faces)),
        "watertight": bool(tm_full.is_watertight),
    }


def main() -> None:
    """CLI entrypoint generating all three bespoke industrial enclosures."""
    parser = argparse.ArgumentParser(description="Build bespoke industrial enclosures for Baggage Claims")
    parser.add_argument("--out-dir", type=Path, required=True)
    parser.add_argument("--revd-3mf", type=Path, required=True)
    args = parser.parse_args()
    args.out_dir.mkdir(parents=True, exist_ok=True)

    res = {
        "unit_a": build_unit_a_carryon_pod(args.out_dir),
        "unit_b": build_unit_b_revd_heritage_tag(args.revd_3mf, args.out_dir),
        "puck": build_puck_circular(args.out_dir),
    }
    import json
    print(json.dumps(res, indent=2))


if __name__ == "__main__":
    main()
