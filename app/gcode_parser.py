import math
import os
import re
from pathlib import Path
from statistics import median
from typing import Any


SUPPORTED_GCODE_EXTS = {".nc", ".gcode", ".ngc", ".tap"}
WORD_RE = re.compile(r"([A-Z])\s*([+-]?(?:\d+\.?\d*|\.\d+))")


def _format_num_es(val: float, decimals: int = 0) -> str:
    if decimals == 0:
        return f"{int(round(val)):,}".replace(",", ".")
    return f"{val:.{decimals}f}"


def _format_duration_min(minutes: float) -> str:
    if minutes <= 0:
        return "0s"
    total_sec = int(round(minutes * 60))
    hrs, rem = divmod(total_sec, 3600)
    mins, secs = divmod(rem, 60)
    if hrs > 0:
        return f"{hrs}h {mins}m {secs}s"
    if mins > 0:
        return f"{mins}m {secs}s"
    return f"{secs}s"


def _range_label(vals: list[float], unit: str, decimals: int = 1, thousands: bool = False) -> str:
    if not vals:
        return "No especificado"
    lo, hi = min(vals), max(vals)
    fmt = (lambda v: _format_num_es(v, decimals if abs(v - round(v)) > 0.05 else 0)) if thousands else (
        lambda v: f"{v:.{decimals}f}".rstrip("0").rstrip(".") if decimals > 0 else f"{int(round(v))}"
    )
    if abs(hi - lo) < 1e-6:
        return f"{fmt(lo)} {unit}".strip()
    return f"{fmt(lo)}–{fmt(hi)} {unit}".strip()

def parse_gcode_dimensions(file_path):
    """
    Lee un archivo G-code (.nc, .gcode, .tap) y calcula:
    - Ancho (W) en mm
    - Alto (H) en mm
    - Profundidad (Z) en mm
    - Coordenadas mínimas y máximas
    """
    min_x, max_x = float('inf'), float('-inf')
    min_y, max_y = float('inf'), float('-inf')
    min_z, max_z = float('inf'), float('-inf')
    
    count = 0
    try:
        with open(file_path, 'r', errors='ignore') as f:
            for line in f:
                line = line.strip().upper()
                if not line or line.startswith(('(', ';', '%')):
                    continue
                
                mx = re.search(r'X([-\d\.]+)', line)
                my = re.search(r'Y([-\d\.]+)', line)
                mz = re.search(r'Z([-\d\.]+)', line)
                
                if mx:
                    x = float(mx.group(1))
                    min_x = min(min_x, x)
                    max_x = max(max_x, x)
                    count += 1
                if my:
                    y = float(my.group(1))
                    min_y = min(min_y, y)
                    max_y = max(max_y, y)
                    count += 1
                if mz:
                    z = float(mz.group(1))
                    min_z = min(min_z, z)
                    max_z = max(max_z, z)
    except Exception as e:
        print(f"Error parsing G-code dimensions for {file_path}: {e}")
        return 0, 0, 0

    w = max(0.0, max_x - min_x) if min_x != float('inf') else 0.0
    h = max(0.0, max_y - min_y) if min_y != float('inf') else 0.0
    d = max(0.0, max_z - min_z) if min_z != float('inf') else 0.0
    return round(w, 1), round(h, 1), round(d, 1)

def generate_toolpath_svg(file_path, size=260):
    """
    Genera un SVG vectorial desde arriba (Top-Down 2D) de los trazos de corte.
    """
    min_x, max_x = float('inf'), float('-inf')
    min_y, max_y = float('inf'), float('-inf')
    
    segments = []
    current_seg = []
    
    try:
        with open(file_path, 'r', errors='ignore') as f:
            for line in f:
                line = line.strip().upper()
                if not line or line.startswith(('(', ';', '%')):
                    continue
                
                is_g0 = 'G0' in line or 'G00' in line
                
                mx = re.search(r'X([-\d\.]+)', line)
                my = re.search(r'Y([-\d\.]+)', line)
                
                if mx or my:
                    x = float(mx.group(1)) if mx else (current_seg[-1][0] if current_seg else 0.0)
                    y = float(my.group(1)) if my else (current_seg[-1][1] if current_seg else 0.0)
                    
                    min_x = min(min_x, x)
                    max_x = max(max_x, x)
                    min_y = min(min_y, y)
                    max_y = max(max_y, y)
                    
                    if is_g0:
                        if current_seg:
                            segments.append(current_seg)
                            current_seg = []
                    else:
                        current_seg.append((x, y))
                        
        if current_seg:
            segments.append(current_seg)
    except Exception as e:
        print(f"Error generating SVG for {file_path}: {e}")
        return None, 0, 0
        
    w = (max_x - min_x) if min_x != float('inf') else 1.0
    h = (max_y - min_y) if min_y != float('inf') else 1.0
    if w <= 0: w = 1.0
    if h <= 0: h = 1.0
    
    pad = 20
    avail_w = size - pad * 2
    avail_h = size - pad * 2
    scale = min(avail_w / w, avail_h / h)
    
    svg_paths = []
    # Sample down points if extremely dense (>5000 pts)
    for seg in segments:
        if len(seg) < 2:
            continue
        step = max(1, len(seg) // 800)
        pts = []
        for i in range(0, len(seg), step):
            sx, sy = seg[i]
            px = pad + (sx - min_x) * scale
            py = size - (pad + (sy - min_y) * scale) # Invertir eje Y CNC
            pts.append(f"{px:.1f},{py:.1f}")
        # Asegurar último punto
        if pts and f"{pad + (seg[-1][0] - min_x) * scale:.1f},{size - (pad + (seg[-1][1] - min_y) * scale):.1f}" != pts[-1]:
            pts.append(f"{pad + (seg[-1][0] - min_x) * scale:.1f},{size - (pad + (seg[-1][1] - min_y) * scale):.1f}")
            
        svg_paths.append("M " + " L ".join(pts))
        
    path_d = " ".join(svg_paths)
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="{size}" height="{size}">
  <rect width="100%" height="100%" fill="#090d16" rx="10"/>
  <defs>
    <linearGradient id="gcodeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#00f2fe"/>
      <stop offset="100%" stop-color="#4facfe"/>
    </linearGradient>
  </defs>
  <path d="{path_d}" fill="none" stroke="url(#gcodeGrad)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" opacity="0.95"/>
  <rect x="8" y="8" width="54" height="20" rx="4" fill="#1e293b" opacity="0.8"/>
  <text x="35" y="22" text-anchor="middle" fill="#38bdf8" font-size="10" font-weight="bold" font-family="monospace">G-CODE</text>
  <text x="{size - 10}" y="{size - 10}" text-anchor="end" fill="#94a3b8" font-size="11" font-weight="600" font-family="monospace">{w:.1f} × {h:.1f} mm</text>
</svg>'''
    return svg, round(w, 1), round(h, 1)


def _parse_gcode_lines(lines: list[str], file_name: str, ext: str) -> dict[str, Any]:
    """Analiza líneas de G-code (.nc, .gcode, .ngc, .tap) y extrae telemetría completa de corte."""
    ext_l = ext.lower()
    if ext_l not in SUPPORTED_GCODE_EXTS:
        return {
            "supported": False,
            "ext": ext_l,
            "file_name": file_name,
            "message": "Archivo CAD/binario; métricas G-code disponibles para .nc, .gcode, .ngc, .tap",
        }

    unit_scale = 1.0  # G21 mm por defecto; G20 -> 25.4
    saw_g20 = False
    abs_mode = True
    has_arcs = False
    has_incremental = False
    motion = 0
    cur_x = cur_y = cur_z = 0.0
    cur_f: float | None = None

    spindle_dirs: set[str] = set()
    rpms: set[float] = set()
    cut_feeds: set[float] = set()
    plunge_feeds: set[float] = set()
    tools: list[str] = []
    tools_seen: set[str] = set()
    comments: list[str] = []
    comments_seen: set[str] = set()

    min_x = min_y = min_z = float("inf")
    max_x = max_y = float("-inf")
    any_min_x = any_min_y = float("inf")
    any_max_x = any_max_y = float("-inf")
    safe_z = float("-inf")

    seg: list[tuple[float, float]] = []
    seg_z: float | None = None
    segs: list[tuple[float | None, list[tuple[float, float]]]] = []

    run_pts: list[tuple[float, float]] = []
    run_pass_zs: list[float] = []
    run_min_z: float | None = None
    g0_runs: list[tuple[float, list[float]]] = []

    total_cut_mm = 0.0
    total_rapid_mm = 0.0
    est_time_min = 0.0
    z_entries_count = 0
    prev_entry_z: float | None = None

    head_lines: list[str] = []
    tail_ring: list[str] = []
    total_lines = 0

    def _add_tool(t_str: str) -> None:
        if t_str not in tools_seen:
            tools_seen.add(t_str)
            tools.append(t_str)

    def _flush_seg() -> None:
        nonlocal seg, seg_z
        if len(seg) >= 2 and seg_z is not None:
            segs.append((round(seg_z, 3), seg))
        seg = []
        seg_z = None

    def _flush_g0_run() -> None:
        nonlocal run_pts, run_pass_zs, run_min_z
        if len(run_pts) >= 2 and run_pass_zs:
            rxs = [pt[0] for pt in run_pts]
            rys = [pt[1] for pt in run_pts]
            rbbox = (max(rxs) - min(rxs)) * (max(rys) - min(rys))
            g0_runs.append((rbbox, list(run_pass_zs)))
        run_pts = []
        run_pass_zs = []
        run_min_z = None

    for raw_line in lines:
        total_lines += 1
        stripped_raw = raw_line.rstrip("\r\n")
        if len(head_lines) < 80:
            head_lines.append(stripped_raw)
        tail_ring.append(stripped_raw)
        if len(tail_ring) > 20:
            tail_ring.pop(0)

        for c_match in re.findall(r"\(([^)]+)\)", raw_line):
            c_txt = " ".join(c_match.strip().split())
            if c_txt and c_txt not in comments_seen and len(comments) < 10:
                comments_seen.add(c_txt)
                comments.append(c_txt)

        mt_comment = re.search(r";\s*T(\d+)", raw_line, re.I)
        if mt_comment:
            _add_tool(f"T{int(mt_comment.group(1))}")

        clean = re.sub(r"\([^)]*\)", "", raw_line).split(";", 1)[0].strip().upper()
        if not clean:
            continue

        words = WORD_RE.findall(clean)
        if not words:
            continue

        nx, ny, nz = cur_x, cur_y, cur_z
        moved_xy = False
        moved_z = False

        for code, val_s in words:
            val = float(val_s)
            if code == "G":
                gi = int(round(val))
                if gi in (0, 1, 2, 3):
                    motion = gi
                    if gi in (2, 3):
                        has_arcs = True
                elif gi == 20:
                    unit_scale = 25.4
                    saw_g20 = True
                elif gi == 21:
                    unit_scale = 1.0
                elif gi == 90:
                    abs_mode = True
                elif gi == 91:
                    abs_mode = False
                    has_incremental = True
            elif code == "M":
                mi = int(round(val))
                if mi == 3:
                    spindle_dirs.add("M3")
                elif mi == 4:
                    spindle_dirs.add("M4")
            elif code == "S":
                if val > 0:
                    rpms.add(round(val, 1))
            elif code == "F":
                if val > 0:
                    cur_f = val * unit_scale
            elif code == "T":
                _add_tool(f"T{int(round(val))}")
            elif code == "X":
                nx = (val * unit_scale) if abs_mode else (cur_x + val * unit_scale)
                moved_xy = True
            elif code == "Y":
                ny = (val * unit_scale) if abs_mode else (cur_y + val * unit_scale)
                moved_xy = True
            elif code == "Z":
                nz = (val * unit_scale) if abs_mode else (cur_z + val * unit_scale)
                moved_z = True

        dist = math.sqrt((nx - cur_x) ** 2 + (ny - cur_y) ** 2 + (nz - cur_z) ** 2)
        if moved_z and nz > 0:
            safe_z = max(safe_z, nz)
        if moved_xy:
            any_min_x = min(any_min_x, cur_x, nx)
            any_max_x = max(any_max_x, cur_x, nx)
            any_min_y = min(any_min_y, cur_y, ny)
            any_max_y = max(any_max_y, cur_y, ny)

        if motion == 0:
            _flush_seg()
            _flush_g0_run()
            total_rapid_mm += dist
            est_time_min += dist / 3000.0
        else:
            if moved_z and abs(nz - cur_z) > 1e-6:
                _flush_seg()
            if moved_z and not moved_xy and nz < cur_z and cur_f:
                plunge_feeds.add(round(cur_f, 1))
            if moved_z and nz < 0:
                min_z = min(min_z, nz)
            if moved_xy and nz <= 0:
                if cur_f:
                    cut_feeds.add(round(cur_f, 1))
                if seg_z is None:
                    seg_z = round(nz, 3)
                if not seg:
                    seg = [(cur_x, cur_y), (nx, ny)]
                else:
                    seg.append((nx, ny))
                if not run_pts:
                    run_pts = [(cur_x, cur_y), (nx, ny)]
                else:
                    run_pts.append((nx, ny))
                rz_pass = round(nz, 3)
                if rz_pass < 0 and (run_min_z is None or rz_pass < run_min_z - 0.05):
                    run_min_z = rz_pass
                    run_pass_zs.append(rz_pass)
                min_x = min(min_x, cur_x, nx)
                max_x = max(max_x, cur_x, nx)
                min_y = min(min_y, cur_y, ny)
                max_y = max(max_y, cur_y, ny)
                min_z = min(min_z, nz)
                rz = round(nz, 3)
                if rz < 0 and rz != prev_entry_z:
                    z_entries_count += 1
                    prev_entry_z = rz
            total_cut_mm += dist
            if cur_f and cur_f > 0:
                est_time_min += dist / cur_f

        cur_x, cur_y, cur_z = nx, ny, nz

    _flush_seg()
    _flush_g0_run()

    # Fallback bounding box if no Z <= 0 cutting XY moves found
    if min_x == float("inf") and any_min_x != float("inf"):
        min_x, max_x, min_y, max_y = any_min_x, any_max_x, any_min_y, any_max_y

    width_mm = round(max(0.0, max_x - min_x), 1) if min_x != float("inf") else 0.0
    height_mm = round(max(0.0, max_y - min_y), 1) if min_y != float("inf") else 0.0
    contour_label = f"{width_mm:.1f} × {height_mm:.1f} mm" if (width_mm or height_mm) else "No determinado"

    z_levels = sorted({round(z, 3) for z, _ in segs if z is not None and z < 0}, reverse=True)
    if not z_levels and min_z < 0 and min_z != float("inf"):
        z_levels = [round(min_z, 3)]
    min_z_mm = round(min_z, 3) if min_z != float("inf") else 0.0
    z_max_depth_mm = round(abs(min_z_mm), 3) if min_z_mm < 0 else 0.0
    safe_z_mm = round(safe_z, 2) if safe_z != float("-inf") else None

    # Analyze loops & outer passes
    loop_entries: list[tuple[float, float, float]] = []  # (z, bbox_area, area2)
    all_bbox_areas: list[tuple[float, float]] = []
    for zl, pts in segs:
        if zl is None or len(pts) < 2:
            continue
        xs = [pt[0] for pt in pts]
        ys = [pt[1] for pt in pts]
        bbox_a = (max(xs) - min(xs)) * (max(ys) - min(ys))
        all_bbox_areas.append((zl, bbox_a))
        if len(pts) >= 4 and math.hypot(pts[0][0] - pts[-1][0], pts[0][1] - pts[-1][1]) < 2.0:
            area2 = sum(pts[i][0] * pts[i + 1][1] - pts[i + 1][0] * pts[i][1] for i in range(len(pts) - 1))
            loop_entries.append((zl, bbox_a, area2))

    cw_loops = sum(1 for _, _, a2 in loop_entries if a2 < -1e-3)
    ccw_loops = sum(1 for _, _, a2 in loop_entries if a2 > 1e-3)

    outer_area_signed = 0.0
    outer_passes = 0
    outer_z_levels: list[float] = []

    if loop_entries:
        max_loop_bbox = max(b for _, b, _ in loop_entries)
        for _, b, a2 in loop_entries:
            if b == max_loop_bbox:
                outer_area_signed = a2
    else:
        max_loop_bbox = 0.0

    if g0_runs:
        max_run_bbox = max(b for b, _ in g0_runs)
        ref_bbox = max(max_loop_bbox, max_run_bbox)
        matching_runs = [zs for b, zs in g0_runs if b >= ref_bbox * 0.80]
        outer_passes = sum(len(zs) for zs in matching_runs)
        outer_z_levels = sorted({z for zs in matching_runs for z in zs if z < 0}, reverse=True)
    elif loop_entries:
        threshold = max_loop_bbox * 0.80
        outer_segs = [(zl, a2) for zl, b, a2 in loop_entries if b >= threshold]
        outer_passes = len(outer_segs)
        outer_z_levels = sorted({zl for zl, _ in outer_segs if zl < 0}, reverse=True)
    elif all_bbox_areas:
        max_bbox_area = max(b for _, b in all_bbox_areas)
        outer_z_levels = sorted({zl for zl, b in all_bbox_areas if zl < 0 and b >= max_bbox_area * 0.80}, reverse=True)
        outer_passes = len(outer_z_levels) or len(z_levels)

    if not outer_z_levels:
        outer_z_levels = z_levels
    if outer_passes == 0:
        outer_passes = len(outer_z_levels)

    # Stepdown per pass on outer Z levels
    stepdowns: list[float] = []
    if outer_z_levels:
        first_d = abs(outer_z_levels[0])
        if first_d > 0.005:
            stepdowns.append(round(first_d, 2))
        for i in range(1, len(outer_z_levels)):
            diff = outer_z_levels[i - 1] - outer_z_levels[i]
            if diff > 0.005:
                stepdowns.append(round(diff, 2))

    if stepdowns:
        stepdown_min_mm = round(min(stepdowns), 2)
        stepdown_max_mm = round(max(stepdowns), 2)
        stepdown_mm = round(float(median(stepdowns)), 2)
        if abs(stepdown_max_mm - stepdown_min_mm) <= 0.05:
            stepdown_label = f"{stepdown_mm:.2f}".rstrip("0").rstrip(".") + " mm/pasada"
        else:
            s_lo = f"{stepdown_min_mm:.2f}".rstrip("0").rstrip(".")
            s_hi = f"{stepdown_max_mm:.2f}".rstrip("0").rstrip(".")
            stepdown_label = f"{s_lo}–{s_hi} mm/pasada"
    else:
        stepdown_min_mm = stepdown_max_mm = stepdown_mm = 0.0
        stepdown_label = "No determinado"

    # Spindle direction
    if spindle_dirs == {"M3"}:
        spindle_code = "M3"
        spindle_direction = "Horario (CW · M3)"
    elif spindle_dirs == {"M4"}:
        spindle_code = "M4"
        spindle_direction = "Antihorario (CCW · M4)"
    elif spindle_dirs == {"M3", "M4"}:
        spindle_code = "M3/M4"
        spindle_direction = "Mixto (M3/M4)"
    else:
        spindle_code = None
        spindle_direction = "No especificado"

    rpm_list = sorted(rpms)
    rpm_min = rpm_list[0] if rpm_list else None
    rpm_max = rpm_list[-1] if rpm_list else None
    rpm_label = _range_label(rpm_list, "RPM", decimals=0, thousands=True)

    # Contour cutting direction vs spindle rotation
    is_m4 = spindle_code == "M4"
    if outer_area_signed > 1e-3:
        contour_direction = "Antihorario (CCW · Climb ext.)" if is_m4 else "Antihorario (CCW · Convencional ext.)"
        contour_direction_short = "CCW · Climb" if is_m4 else "CCW · Convencional"
    elif outer_area_signed < -1e-3:
        contour_direction = "Horario (CW · Convencional ext.)" if is_m4 else "Horario (CW · Climb ext.)"
        contour_direction_short = "CW · Convencional" if is_m4 else "CW · Climb"
    elif cw_loops and ccw_loops:
        contour_direction = "Mixto (horarios y antihorarios)"
        contour_direction_short = "Mixto"
    else:
        contour_direction = "No determinado (trazos abiertos)"
        contour_direction_short = "No determinado"

    cut_feed_list = sorted(cut_feeds)
    plunge_feed_list = sorted(plunge_feeds)
    bbox = (
        {
            "min_x": round(min_x, 2),
            "max_x": round(max_x, 2),
            "min_y": round(min_y, 2),
            "max_y": round(max_y, 2),
        }
        if min_x != float("inf")
        else None
    )

    return {
        "supported": True,
        "file_name": file_name,
        "ext": ext_l,
        "units": "in (convertido a mm)" if saw_g20 else "mm",
        "saw_g20": saw_g20,
        "has_arcs": has_arcs,
        "has_incremental": has_incremental,
        "coord_mode": "G90 Absoluto" if abs_mode else "G91 Incremental",
        "total_lines": total_lines,
        "width_mm": width_mm,
        "height_mm": height_mm,
        "contour_label": contour_label,
        "bbox": bbox,
        "z_max_depth_mm": z_max_depth_mm,
        "min_z_mm": min_z_mm,
        "safe_z_mm": safe_z_mm,
        "z_levels": z_levels,
        "z_levels_count": len(z_levels),
        "outer_z_levels": outer_z_levels,
        "outer_passes": outer_passes,
        "stepdown_mm": stepdown_mm,
        "stepdown_min_mm": stepdown_min_mm,
        "stepdown_max_mm": stepdown_max_mm,
        "stepdown_label": stepdown_label,
        "closed_loops_count": len(loop_entries),
        "z_entries_count": z_entries_count,
        "spindle_code": spindle_code,
        "spindle_direction": spindle_direction,
        "rpm_values": rpm_list,
        "rpm_min": rpm_min,
        "rpm_max": rpm_max,
        "rpm_label": rpm_label,
        "tools": tools,
        "contour_direction": contour_direction,
        "contour_direction_short": contour_direction_short,
        "cw_loops": cw_loops,
        "ccw_loops": ccw_loops,
        "cut_feeds": cut_feed_list,
        "plunge_feeds": plunge_feed_list,
        "cut_feed_label": _range_label(cut_feed_list, "mm/min", decimals=1),
        "plunge_feed_label": _range_label(plunge_feed_list, "mm/min", decimals=1),
        "cut_distance_m": round(total_cut_mm / 1000.0, 2),
        "rapid_distance_m": round(total_rapid_mm / 1000.0, 2),
        "est_time_min": round(est_time_min, 1),
        "est_time_label": _format_duration_min(est_time_min),
        "comments": comments,
        "preview_head": "\n".join(head_lines),
        "preview_tail": "\n".join(tail_ring) if total_lines > 100 else "",
    }


def parse_gcode_details(file_path: str) -> dict[str, Any]:
    """Analiza un archivo G-code (.nc, .gcode, .ngc, .tap) y extrae telemetría completa de corte."""
    p = Path(file_path)
    ext = p.suffix.lower()
    if ext not in SUPPORTED_GCODE_EXTS:
        return _parse_gcode_lines([], p.name, ext)
    lines = p.read_text(encoding="utf-8", errors="ignore").splitlines()
    return _parse_gcode_lines(lines, p.name, ext)


def _split_line_comment(raw_line: str) -> tuple[str, str]:
    """Separa porción ejecutable de comentarios (...) o ;... manteniendo formato."""
    m_semi = re.search(r";", raw_line)
    if m_semi and "(" not in raw_line[: m_semi.start()]:
        return raw_line[: m_semi.start()], raw_line[m_semi.start() :]
    if "(" in raw_line or ";" in raw_line:
        # Si toda la línea es comentario o empieza con comentario, devolver código vacío
        stripped = raw_line.strip()
        if stripped.startswith(("(", ";", "%")):
            return "", raw_line
    idx = raw_line.find(";")
    if idx != -1:
        return raw_line[:idx], raw_line[idx:]
    return raw_line, ""


def _replace_word_in_code(code_str: str, letter: str, new_token_fn) -> tuple[str, bool]:
    """Reemplaza palabras G-code de una letra específica (case-insensitive) sin tocar otras."""
    pat = re.compile(rf"(?<![A-Za-z]){letter}\s*([+-]?(?:\d+\.?\d*|\.\d+))", re.IGNORECASE)
    found = False

    def _sub(m: re.Match) -> str:
        nonlocal found
        found = True
        return new_token_fn(float(m.group(1)))

    return pat.sub(_sub, code_str), found


def _extract_cutting_blocks(lines: list[str], unit_scale: float = 1.0) -> list[dict[str, Any]]:
    """Detecta bloques continuos de corte (delimitados por G0 / retracción Z positiva / fin)."""
    abs_mode = True
    motion = 0
    cur_x = cur_y = cur_z = 0.0
    blocks: list[dict[str, Any]] = []
    cur_block: dict[str, Any] | None = None

    def _close_block(end_idx: int, ended_by_retract: bool) -> None:
        nonlocal cur_block
        if cur_block is None:
            return
        cur_block["end_idx"] = end_idx
        cur_block["ended_by_retract"] = ended_by_retract
        moves = cur_block["moves"]
        xy_moves = [m for m in moves if m["moved_xy"] and m["nz"] <= 0]
        if len(xy_moves) >= 3:
            xs = [pt for m in xy_moves for pt in (m["px"], m["nx"])]
            ys = [pt for m in xy_moves for pt in (m["py"], m["ny"])]
            cur_block["bbox_area"] = (max(xs) - min(xs)) * (max(ys) - min(ys))
            neg_zs = [m["nz"] for m in moves if m["nz"] < 0]
            cur_block["min_z"] = min(neg_zs) if neg_zs else 0.0
            blocks.append(cur_block)
        cur_block = None

    for idx, raw_line in enumerate(lines):
        clean = re.sub(r"\([^)]*\)", "", raw_line).split(";", 1)[0].strip().upper()
        if not clean:
            continue
        words = WORD_RE.findall(clean)
        if not words:
            continue

        nx, ny, nz = cur_x, cur_y, cur_z
        moved_xy = False
        moved_z = False
        is_program_end = False

        for code, val_s in words:
            val = float(val_s)
            if code == "G":
                gi = int(round(val))
                if gi in (0, 1, 2, 3):
                    motion = gi
                elif gi == 20:
                    unit_scale = 25.4
                elif gi == 21:
                    unit_scale = 1.0
                elif gi == 90:
                    abs_mode = True
                elif gi == 91:
                    abs_mode = False
            elif code == "M":
                if int(round(val)) in (2, 5, 30):
                    is_program_end = True
            elif code == "X":
                nx = (val * unit_scale) if abs_mode else (cur_x + val * unit_scale)
                moved_xy = True
            elif code == "Y":
                ny = (val * unit_scale) if abs_mode else (cur_y + val * unit_scale)
                moved_xy = True
            elif code == "Z":
                nz = (val * unit_scale) if abs_mode else (cur_z + val * unit_scale)
                moved_z = True

        if motion == 0 or is_program_end or (cur_block is not None and moved_z and nz > 0.05):
            _close_block(idx - 1, ended_by_retract=(moved_z and nz > 0.05 and motion != 0))
        elif motion in (1, 2, 3) and (moved_xy or (moved_z and nz < 0)):
            if cur_block is None:
                cur_block = {
                    "start_idx": idx,
                    "entry_xy": (cur_x, cur_y),
                    "entry_z": cur_z,
                    "moves": [],
                    "bbox_area": 0.0,
                    "min_z": 0.0,
                    "had_explicit_retract": False,
                }
            cur_block["moves"].append(
                {
                    "idx": idx,
                    "px": cur_x,
                    "py": cur_y,
                    "pz": cur_z,
                    "nx": nx,
                    "ny": ny,
                    "nz": nz,
                    "moved_xy": moved_xy,
                    "moved_z": moved_z,
                }
            )

        cur_x, cur_y, cur_z = nx, ny, nz

    _close_block(len(lines) - 1, ended_by_retract=False)
    return blocks


def _match_tab_edge(
    a: tuple[float, float],
    b: tuple[float, float],
    tab_edges: list[tuple[tuple[float, float], tuple[float, float], float]],
    tol: float = 0.03,
) -> float | None:
    for ta, tb, tab_h in tab_edges:
        fwd = math.hypot(a[0] - ta[0], a[1] - ta[1]) < tol and math.hypot(b[0] - tb[0], b[1] - tb[1]) < tol
        rev = math.hypot(a[0] - tb[0], a[1] - tb[1]) < tol and math.hypot(b[0] - ta[0], b[1] - ta[1]) < tol
        if fwd or rev:
            return tab_h
    return None


def _extract_canonical_loop_and_tabs(block: dict[str, Any], deepest_z: float) -> tuple[list[tuple[float, float]], list[tuple[tuple[float, float], tuple[float, float], float]]]:
    """Extrae la polilínea cerrada canónica de la 1a vuelta y las pestañas (tabs) de la pasada más profunda."""
    moves = block["moves"]
    first_z: float | None = None
    canonical_pts: list[tuple[float, float]] = []

    for m in moves:
        if m["moved_z"] and m["nz"] < 0:
            if first_z is None:
                first_z = round(m["nz"], 3)
            elif abs(round(m["nz"], 3) - first_z) > 0.05 and len(canonical_pts) >= 4:
                break
        if m["moved_xy"] and m["nz"] <= 0:
            p0 = (round(m["px"], 4), round(m["py"], 4))
            p1 = (round(m["nx"], 4), round(m["ny"], 4))
            if not canonical_pts:
                canonical_pts.append(p0)
            if p1 != canonical_pts[-1]:
                canonical_pts.append(p1)
            if len(canonical_pts) >= 4 and math.hypot(canonical_pts[0][0] - canonical_pts[-1][0], canonical_pts[0][1] - canonical_pts[-1][1]) < 0.05 and first_z is not None:
                # Permitimos que termine en cierre limpio
                pass

    # Extraer aristas de tabs donde Z subió por encima del fondo más profundo (p.ej. Z-5.4 cuando fondo es -6.5)
    tab_edges: list[tuple[tuple[float, float], tuple[float, float], float]] = []
    if deepest_z < -0.1:
        # Un tab ocurre después de haber bajado al menos una vez cerca de deepest_z
        seen_deepest = False
        for m in moves:
            if m["nz"] <= deepest_z + 0.05:
                seen_deepest = True
            if seen_deepest and m["moved_xy"] and (deepest_z + 0.08 < m["nz"] < -0.05):
                tab_h = round(abs(deepest_z) - abs(m["nz"]), 3)
                if tab_h > 0.05:
                    tab_edges.append(((round(m["px"], 4), round(m["py"], 4)), (round(m["nx"], 4), round(m["ny"], 4)), tab_h))

    return canonical_pts, tab_edges


def transform_gcode_text(
    raw_text: str,
    file_name: str,
    ext: str,
    edits: dict[str, Any],
) -> dict[str, Any]:
    """
    Aplica ediciones geométricas y de corte sobre G-code con respaldo de invariantes
    y autoverificación round-trip antes de retornar el código nuevo.
    """
    ext_l = ext.lower()
    if ext_l not in SUPPORTED_GCODE_EXTS:
        raise ValueError("Solo se pueden editar archivos textuales de G-code (.nc, .gcode, .ngc, .tap).")

    lines = raw_text.splitlines()
    before = _parse_gcode_lines(lines, file_name, ext_l)
    if not before.get("supported"):
        raise ValueError("Archivo no soportado para edición G-code.")

    # Validar rangos de entrada
    def _opt_float(key: str, lo: float, hi: float, label: str) -> float | None:
        v = edits.get(key)
        if v is None or v == "":
            return None
        fv = float(v)
        if math.isnan(fv) or math.isinf(fv) or fv < lo or fv > hi:
            raise ValueError(f"{label} debe estar entre {lo} y {hi}.")
        return fv

    def _opt_int(key: str, lo: int, hi: int, label: str) -> int | None:
        v = edits.get(key)
        if v is None or v == "":
            return None
        iv = int(round(float(v)))
        if iv < lo or iv > hi:
            raise ValueError(f"{label} debe estar entre {lo} y {hi}.")
        return iv

    new_w = _opt_float("width_mm", 2.0, 2000.0, "Ancho de contorno (mm)")
    new_h = _opt_float("height_mm", 2.0, 2000.0, "Alto de contorno (mm)")
    new_z_depth = _opt_float("z_max_depth_mm", 0.1, 50.0, "Profundidad máxima Z (mm)")
    new_safe_z = _opt_float("safe_z_mm", 0.5, 80.0, "Z seguro (mm)")
    new_passes = _opt_int("outer_passes", 1, 40, "Cantidad de vueltas exteriores")
    new_stepdown = _opt_float("stepdown_mm", 0.1, 20.0, "Profundidad por pasada (mm)")
    new_rpm = _opt_float("rpm", 1000.0, 40000.0, "Velocidad husillo (RPM)")
    new_cut_f = _opt_float("cut_feed_mm_min", 10.0, 15000.0, "Avance de corte (mm/min)")
    new_plunge_f = _opt_float("plunge_feed_mm_min", 10.0, 10000.0, "Velocidad bajada Z (mm/min)")

    raw_spindle = edits.get("spindle_code")
    new_spindle = str(raw_spindle).strip().upper() if raw_spindle else None
    if new_spindle is not None and new_spindle not in ("M3", "M4"):
        raise ValueError("Sentido de broca inválido (debe ser M3 o M4).")

    raw_dir = edits.get("contour_direction")
    new_dir = str(raw_dir).strip().upper() if raw_dir else None
    if new_dir is not None and new_dir not in ("CW", "CCW"):
        raise ValueError("Sentido de contorno inválido (debe ser CW o CCW).")

    geometric_requested = any(x is not None for x in (new_w, new_h, new_passes, new_stepdown, new_dir))
    if (before.get("has_arcs") or before.get("has_incremental")) and geometric_requested:
        raise ValueError(
            "El archivo contiene arcos G2/G3 o modo incremental G91; solo se permiten ediciones de RPM, husillo, avance F o Z seguro."
        )
    if before.get("saw_g20") and any(x is not None for x in (new_w, new_h, new_z_depth, new_safe_z, new_passes, new_stepdown, new_cut_f, new_plunge_f)):
        raise ValueError("Archivo en pulgadas (G20): convierte a milímetros G21 antes de escalar o recalcular pasadas.")

    warnings: list[str] = []
    changes: list[str] = []
    cur_lines = list(lines)

    # 1) Regeneración de pasadas / Z máx / sentido contorno exterior
    if any(x is not None for x in (new_z_depth, new_passes, new_stepdown, new_dir)):
        target_z = new_z_depth if new_z_depth is not None else float(before["z_max_depth_mm"] or 0.0)
        if target_z <= 0:
            raise ValueError("El archivo original no posee cortes negativos en Z para ajustar profundidad.")

        blocks = _extract_cutting_blocks(cur_lines)
        max_area = max((b["bbox_area"] for b in blocks), default=0.0)
        outer_blocks = [b for b in blocks if max_area > 0 and b["bbox_area"] >= max_area * 0.80]

        if outer_blocks:
            # Determinar secuencia de profundidades de pasada para el contorno exterior
            if new_passes is not None:
                pass_depths = [-round(target_z * (i + 1) / new_passes, 3) for i in range(new_passes)]
            elif new_stepdown is not None:
                n_calc = max(1, math.ceil(target_z / new_stepdown - 1e-6))
                if n_calc > 40:
                    raise ValueError(f"Con paso {new_stepdown} mm para {target_z} mm se requieren {n_calc} vueltas (máx 40).")
                pass_depths = [-round(min(target_z, (i + 1) * new_stepdown), 3) for i in range(n_calc)]
            else:
                orig_outer_zs = before.get("outer_z_levels") or []
                orig_deepest = abs(orig_outer_zs[-1]) if orig_outer_zs else float(before["z_max_depth_mm"] or target_z)
                if orig_outer_zs and orig_deepest > 0:
                    ratio = target_z / orig_deepest
                    pass_depths = [-round(abs(z) * ratio, 3) for z in orig_outer_zs]
                    pass_depths[-1] = -round(target_z, 3)
                else:
                    n_orig = max(1, int(before.get("outer_passes") or 1))
                    pass_depths = [-round(target_z * (i + 1) / n_orig, 3) for i in range(n_orig)]

            # Verificar si todos los outer_blocks pueden coalescerse limpiamente (sin cortes interiores intercalados)
            span_start = outer_blocks[0]["start_idx"]
            span_end = outer_blocks[-1]["end_idx"]
            non_outer_inside = [
                b for b in blocks
                if b not in outer_blocks and b["start_idx"] >= span_start and b["end_idx"] <= span_end
            ]

            ref_block = outer_blocks[0]
            deepest_block = min(outer_blocks, key=lambda b: b["min_z"])
            canonical_pts, tab_edges = _extract_canonical_loop_and_tabs(ref_block, deepest_block["min_z"])
            # Si las pestañas están en el bloque más profundo distinto del 1ero, también se extrajeron arriba
            if ref_block is not deepest_block and not tab_edges:
                _, tab_edges = _extract_canonical_loop_and_tabs(deepest_block, deepest_block["min_z"])

            is_closed = len(canonical_pts) >= 4 and math.hypot(canonical_pts[0][0] - canonical_pts[-1][0], canonical_pts[0][1] - canonical_pts[-1][1]) <= 2.0
            if not is_closed:
                if new_dir is not None or new_passes is not None or new_stepdown is not None:
                    raise ValueError("El contorno exterior no forma un bucle cerrado único; no es seguro regenerar vueltas ni invertir sentido.")
            elif non_outer_inside:
                raise ValueError("Hay cavidades intercaladas entre pasadas exteriores; edita velocidad/RPM/escala o revisa en CAM.")
            else:
                if math.hypot(canonical_pts[0][0] - canonical_pts[-1][0], canonical_pts[0][1] - canonical_pts[-1][1]) > 1e-3:
                    canonical_pts.append(canonical_pts[0])

                area2 = sum(
                    canonical_pts[i][0] * canonical_pts[i + 1][1] - canonical_pts[i + 1][0] * canonical_pts[i][1]
                    for i in range(len(canonical_pts) - 1)
                )
                cur_dir = "CCW" if area2 > 1e-3 else "CW"
                loop_pts = list(canonical_pts)
                if new_dir is not None and new_dir != cur_dir:
                    loop_pts = list(reversed(canonical_pts))
                    changes.append(f"Sentido de contorno invertido: {cur_dir} -> {new_dir}")

                entry_x, entry_y = loop_pts[0]
                rebuilt: list[str] = []
                rebuilt.append(f"G0 X{entry_x:.3f} Y{entry_y:.3f}")
                rebuilt.append("Z0.250")
                orig_plunge_f = (before.get("plunge_feeds") or [None])[0]
                orig_cut_f = (before.get("cut_feeds") or [None])[0]

                skipped_tabs_shallow = False
                for p_idx, z_pass in enumerate(pass_depths):
                    is_final = (p_idx == len(pass_depths) - 1)
                    if p_idx == 0:
                        f_pl = f"F{orig_plunge_f:.1f}" if orig_plunge_f else ""
                        rebuilt.append(f"G1 Z{z_pass:.3f}{f_pl}")
                    else:
                        f_pl_diff = (
                            f"F{orig_plunge_f:.1f}"
                            if (orig_plunge_f and orig_cut_f and abs(orig_plunge_f - orig_cut_f) > 0.2)
                            else ""
                        )
                        rebuilt.append(f"Z{z_pass:.3f}{f_pl_diff}")
                    for edge_i in range(len(loop_pts) - 1):
                        pt_a = loop_pts[edge_i]
                        pt_b = loop_pts[edge_i + 1]
                        f_cut = (
                            f"F{orig_cut_f:.1f}"
                            if (
                                edge_i == 0
                                and orig_cut_f
                                and (p_idx == 0 or (orig_plunge_f and abs(orig_cut_f - orig_plunge_f) > 0.2))
                            )
                            else ""
                        )
                        tab_h = _match_tab_edge(pt_a, pt_b, tab_edges) if (is_final and tab_edges) else None
                        if tab_h is not None:
                            if abs(z_pass) > tab_h + 0.25:
                                tab_z = round(z_pass + tab_h, 3)
                                rebuilt.append(f"Z{tab_z:.3f}")
                                rebuilt.append(f"X{pt_b[0]:.3f}Y{pt_b[1]:.3f}{f_cut}")
                                rebuilt.append(f"Z{z_pass:.3f}")
                            else:
                                skipped_tabs_shallow = True
                                rebuilt.append(f"X{pt_b[0]:.3f}Y{pt_b[1]:.3f}{f_cut}")
                        else:
                            rebuilt.append(f"X{pt_b[0]:.3f}Y{pt_b[1]:.3f}{f_cut}")

                if skipped_tabs_shallow:
                    warnings.append("La nueva profundidad Z es menor que la altura de las pestañas (tabs); se omitieron tabs en la pasada final.")
                elif tab_edges:
                    warnings.append(f"Se conservaron {len(tab_edges)} pestaña(s) de sujeción en la pasada final.")

                # Si la línea justo anterior al span_start ya era G0 XY al mismo entry o un Z0.250, evitar G0 duplicado manteniendo entrada limpia
                # Y si líneas interiores tenían Z más profundo que el nuevo target_z reducido, acotar Z interiores arriba
                new_block_prefix_idx = span_start
                # Retroceder sobre Z0.250 / X..Y.. si inmediatamente precede en el preámbulo de entrada para no repetir coordenadas
                cur_lines = cur_lines[:new_block_prefix_idx] + rebuilt + cur_lines[span_end + 1 :]

                # Si se redujo target_z, asegurar que ningún corte interior previo supere -target_z
                if new_z_depth is not None and new_z_depth < float(before["z_max_depth_mm"] or target_z):
                    clamped_interior = False
                    updated_after_clamp: list[str] = []
                    for i, ln in enumerate(cur_lines):
                        if new_block_prefix_idx <= i < new_block_prefix_idx + len(rebuilt):
                            updated_after_clamp.append(ln)
                            continue
                        code_p, cmt_p = _split_line_comment(ln)
                        if not code_p.strip():
                            updated_after_clamp.append(ln)
                            continue
                        def _clamp_z(zv: float) -> str:
                            nonlocal clamped_interior
                            if zv < -target_z - 1e-6:
                                clamped_interior = True
                                return f"Z{-target_z:.3f}"
                            return f"Z{zv:.3f}" if abs(zv - round(zv, 3)) > 1e-9 else f"Z{zv:.3f}"
                        # Solo modificar si hay Z negativo menor a -target_z
                        if re.search(r"(?<![A-Za-z])Z\s*-", code_p, re.I):
                            nc_p, _ = _replace_word_in_code(code_p, "Z", lambda zv: _clamp_z(zv) if zv < -target_z - 1e-6 else f"Z{zv:.3f}")
                            updated_after_clamp.append(nc_p + cmt_p)
                        else:
                            updated_after_clamp.append(ln)
                    cur_lines = updated_after_clamp
                    if clamped_interior:
                        warnings.append(f"Se acotaron grabados/vaciados interiores para no traspasar la nueva profundidad Z máx ({target_z} mm).")

                if new_z_depth is not None:
                    changes.append(f"Profundidad máxima Z: {before['z_max_depth_mm']} mm -> {target_z:.2f} mm")
                if new_passes is not None or new_stepdown is not None:
                    changes.append(f"Pasadas contorno exterior: {len(pass_depths)} vuelta(s)")
        else:
            # Archivo sin contorno cerrado repetible (ej. grabado / trazos abiertos)
            if new_passes is not None or new_stepdown is not None or new_dir is not None:
                raise ValueError("No se detectó un contorno exterior cerrado para regenerar vueltas o invertir sentido.")
            if new_z_depth is not None:
                old_z = float(before["z_max_depth_mm"] or 0.0)
                ratio = target_z / old_z
                scaled_lines: list[str] = []
                for ln in cur_lines:
                    code_p, cmt_p = _split_line_comment(ln)
                    if code_p.strip() and re.search(r"(?<![A-Za-z])Z\s*-", code_p, re.I):
                        nc_p, _ = _replace_word_in_code(
                            code_p, "Z", lambda zv: f"Z{round(zv * ratio, 3):.3f}" if zv < 0 else f"Z{zv:.3f}"
                        )
                        scaled_lines.append(nc_p + cmt_p)
                    else:
                        scaled_lines.append(ln)
                cur_lines = scaled_lines
                changes.append(f"Profundidad máxima Z escalada proporcionalmente a {target_z:.2f} mm")

    # 2) Escalado XY de contorno (width_mm / height_mm)
    if new_w is not None or new_h is not None:
        bbox = before.get("bbox")
        old_w = float(before.get("width_mm") or 0.0)
        old_h = float(before.get("height_mm") or 0.0)
        if not bbox or old_w <= 0 or old_h <= 0:
            raise ValueError("El archivo no tiene dimensiones XY válidas para escalar.")
        sx = (new_w / old_w) if new_w is not None else 1.0
        sy = (new_h / old_h) if new_h is not None else 1.0
        bx0 = float(bbox["min_x"])
        by0 = float(bbox["min_y"])
        scaled_xy: list[str] = []
        for ln in cur_lines:
            code_p, cmt_p = _split_line_comment(ln)
            if not code_p.strip():
                scaled_xy.append(ln)
                continue
            if abs(sx - 1.0) > 1e-6:
                code_p, _ = _replace_word_in_code(code_p, "X", lambda xv: f"X{bx0 + (xv - bx0) * sx:.3f}")
            if abs(sy - 1.0) > 1e-6:
                code_p, _ = _replace_word_in_code(code_p, "Y", lambda yv: f"Y{by0 + (yv - by0) * sy:.3f}")
            scaled_xy.append(code_p + cmt_p)
        cur_lines = scaled_xy
        changes.append(f"Dimensiones contorno: {old_w:.1f}×{old_h:.1f} mm -> {(new_w or old_w):.1f}×{(new_h or old_h):.1f} mm")

    # 3) Altura de seguridad Z (safe_z_mm)
    if new_safe_z is not None:
        orig_safe = before.get("safe_z_mm")
        thresh = 0.5 if new_safe_z < 1.0 else max(1.0, (float(orig_safe) * 0.5) if orig_safe else 1.0)
        safe_lines: list[str] = []
        updated_safe = False
        for ln in cur_lines:
            code_p, cmt_p = _split_line_comment(ln)
            if not code_p.strip():
                safe_lines.append(ln)
                continue
            nc_p, _ = _replace_word_in_code(
                code_p,
                "Z",
                lambda zv: f"Z{new_safe_z:.3f}" if zv >= thresh else f"Z{zv:.3f}",
            )
            if nc_p != code_p:
                updated_safe = True
            safe_lines.append(nc_p + cmt_p)
        cur_lines = safe_lines
        if updated_safe:
            changes.append(f"Z seguro: {new_safe_z:.2f} mm")

    # 4) Husillo (M3 / M4) y RPM (S...)
    if new_spindle is not None or new_rpm is not None:
        m_token = "M03" if (new_spindle or before.get("spindle_code") or "M3") == "M3" else "M04"
        saw_m_spindle = False
        saw_s_rpm = False
        spindle_lines: list[str] = []

        for ln in cur_lines:
            code_p, cmt_p = _split_line_comment(ln)
            if not code_p.strip():
                spindle_lines.append(ln)
                continue
            if new_spindle is not None:
                code_p, hit_m = _replace_word_in_code(
                    code_p,
                    "M",
                    lambda mv: m_token if int(round(mv)) in (3, 4) else (f"M{int(round(mv)):02d}" if int(round(mv)) < 10 else f"M{int(round(mv))}"),
                )
                if hit_m and m_token in code_p:
                    saw_m_spindle = True
            if new_rpm is not None:
                rpm_int = int(round(new_rpm))
                code_p, hit_s = _replace_word_in_code(code_p, "S", lambda _sv: f"S{rpm_int}")
                if hit_s:
                    saw_s_rpm = True
            spindle_lines.append(code_p + cmt_p)

        # Si el archivo carecía de M03/M04 o S..., inyectar antes del primer movimiento
        need_inject_m = new_spindle is not None and not saw_m_spindle
        need_inject_s = new_rpm is not None and not saw_s_rpm
        if need_inject_m or need_inject_s:
            inj = (m_token if need_inject_m else "") + (f"S{int(round(new_rpm))}" if need_inject_s else "")
            injected = False
            out_inj: list[str] = []
            for ln in spindle_lines:
                c_up = re.sub(r"\([^)]*\)", "", ln).split(";", 1)[0].strip().upper()
                if not injected and re.search(r"^(G0*[0123]|X|Y|Z)", c_up):
                    out_inj.append(inj)
                    injected = True
                out_inj.append(ln)
            if not injected:
                out_inj.insert(0, inj)
            spindle_lines = out_inj

        cur_lines = spindle_lines
        if new_spindle is not None:
            if new_spindle == "M4":
                warnings.append("Sentido de giro cambiado a M4 (Antihorario); confirma que tu router y fresa admitan M4.")
            changes.append(f"Giro husillo: {m_token}")
        if new_rpm is not None:
            changes.append(f"Revoluciones: {int(round(new_rpm))} RPM")

    # 5) Velocidades de avance modales (cut_feed_mm_min / plunge_feed_mm_min)
    if new_cut_f is not None or new_plunge_f is not None:
        motion = 0
        abs_mode = True
        cur_x = cur_y = cur_z = 0.0
        orig_active_f: float | None = None
        new_active_f: float | None = None
        feed_lines: list[str] = []

        for ln in cur_lines:
            code_p, cmt_p = _split_line_comment(ln)
            clean_u = code_p.strip().upper()
            if not clean_u:
                feed_lines.append(ln)
                continue
            words = WORD_RE.findall(clean_u)
            if not words:
                feed_lines.append(ln)
                continue

            nx, ny, nz = cur_x, cur_y, cur_z
            moved_xy = moved_z = False
            line_orig_f: float | None = None

            for code, val_s in words:
                val = float(val_s)
                if code == "G":
                    gi = int(round(val))
                    if gi in (0, 1, 2, 3):
                        motion = gi
                    elif gi == 90:
                        abs_mode = True
                    elif gi == 91:
                        abs_mode = False
                elif code == "F" and val > 0:
                    line_orig_f = val
                elif code == "X":
                    nx = val if abs_mode else (cur_x + val)
                    moved_xy = True
                elif code == "Y":
                    ny = val if abs_mode else (cur_y + val)
                    moved_xy = True
                elif code == "Z":
                    nz = val if abs_mode else (cur_z + val)
                    moved_z = True

            if line_orig_f is not None:
                orig_active_f = line_orig_f

            target_f: float | None = None
            is_plunge = motion in (1, 2, 3) and moved_z and not moved_xy and nz < cur_z
            is_xy_cut = motion in (1, 2, 3) and moved_xy and nz <= 0

            if is_plunge:
                if new_plunge_f is not None:
                    target_f = new_plunge_f
                elif orig_active_f is not None and new_active_f is not None and abs(orig_active_f - new_active_f) > 0.2:
                    # Preservar velocidad original de bajada cuando solo se editó el avance XY
                    target_f = orig_active_f
            elif is_xy_cut:
                if new_cut_f is not None:
                    target_f = new_cut_f
                elif orig_active_f is not None and new_active_f is not None and abs(orig_active_f - new_active_f) > 0.2:
                    target_f = orig_active_f

            if target_f is not None:
                f_str = f"F{target_f:.1f}".rstrip("0").rstrip(".") if abs(target_f - round(target_f)) > 1e-6 else f"F{target_f:.1f}"
                if line_orig_f is not None:
                    code_p, _ = _replace_word_in_code(code_p, "F", lambda _fv: f_str)
                    new_active_f = target_f
                elif new_active_f is None or abs(new_active_f - target_f) > 0.2:
                    code_p = code_p.rstrip() + f_str
                    new_active_f = target_f

            feed_lines.append(code_p + cmt_p)
            cur_x, cur_y, cur_z = nx, ny, nz

        cur_lines = feed_lines
        if new_cut_f is not None:
            changes.append(f"Avance corte XY: {new_cut_f:.1f} mm/min")
        if new_plunge_f is not None:
            changes.append(f"Velocidad bajada Z: {new_plunge_f:.1f} mm/min")

    # 6) Verificación estricta round-trip ANTES de aprobar el código generado
    new_text = "\n".join(cur_lines) + ("\n" if raw_text.endswith("\n") else "")
    if "nan" in new_text.lower() or "inf" in new_text.lower():
        # Revisar palabras numéricas para descartar coincidencia en comentarios
        for ln in cur_lines:
            cp, _ = _split_line_comment(ln)
            if re.search(r"\b(NAN|INF)\b", cp.upper()):
                raise ValueError("Error numérico interno (NaN/Inf) al generar el código G.")

    after = _parse_gcode_lines(cur_lines, file_name, ext_l)
    if not after.get("supported") or after.get("total_lines", 0) <= 0:
        raise ValueError("El archivo transformado no pasó la verificación estructural G-code.")

    if new_w is not None and abs(float(after["width_mm"]) - new_w) > 0.25:
        raise ValueError(f"Verificación fallida: ancho resultó {after['width_mm']} mm (esperado {new_w} mm).")
    if new_h is not None and abs(float(after["height_mm"]) - new_h) > 0.25:
        raise ValueError(f"Verificación fallida: alto resultó {after['height_mm']} mm (esperado {new_h} mm).")
    if new_z_depth is not None and abs(float(after["z_max_depth_mm"]) - new_z_depth) > 0.05:
        raise ValueError(f"Verificación fallida: Z máxima resultó {after['z_max_depth_mm']} mm (esperado {new_z_depth} mm).")
    if new_passes is not None and int(after["outer_passes"]) != new_passes:
        raise ValueError(f"Verificación fallida: vueltas exteriores resultó {after['outer_passes']} (esperado {new_passes}).")
    if new_spindle is not None and after.get("spindle_code") != new_spindle:
        raise ValueError(f"Verificación fallida: husillo resultó {after.get('spindle_code')} (esperado {new_spindle}).")
    if new_rpm is not None and not any(abs(r - new_rpm) <= 1.0 for r in (after.get("rpm_values") or [])):
        raise ValueError(f"Verificación fallida: RPM {new_rpm} no reflejado en código.")
    if new_dir is not None and not str(after.get("contour_direction_short", "")).startswith(new_dir):
        raise ValueError(f"Verificación fallida: sentido de contorno resultó {after.get('contour_direction_short')} (esperado {new_dir}).")
    if new_cut_f is not None and not any(abs(fv - new_cut_f) <= 0.5 for fv in (after.get("cut_feeds") or [])):
        raise ValueError(f"Verificación fallida: avance de corte {new_cut_f} no reflejado.")
    if new_plunge_f is not None and not any(abs(fv - new_plunge_f) <= 0.5 for fv in (after.get("plunge_feeds") or [])):
        raise ValueError(f"Verificación fallida: bajada Z {new_plunge_f} no reflejada.")

    return {
        "gcode": new_text,
        "before": before,
        "after": after,
        "warnings": warnings,
        "changes": changes,
    }

