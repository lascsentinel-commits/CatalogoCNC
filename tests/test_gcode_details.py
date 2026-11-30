import shutil
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

REPO_DIR = Path(__file__).resolve().parent.parent
if str(REPO_DIR) not in sys.path:
    sys.path.insert(0, str(REPO_DIR))

from app.gcode_parser import parse_gcode_details, transform_gcode_text
from app.main import app

CNC_BASE = Path("/home/dhamit/Documentos/DISEÑOS-CNC-AMBAR-Y-GUSSEL-ANTIGUOS/AMBAR DEL SUR/1  ARBOL/1  ARBOL - 26 junio -2025- 19 sep 2025")
NC_CONV = CNC_BASE / "arbol 48x23 6.5 convencional B-U1.5 vertical nc.nc"
NC_CLIMB = CNC_BASE / "demos/arbol 48x23 6.5 climb B-U1.5 vertical nc.nc"
NC_ARBOL_30X60 = CNC_BASE / "demos/arbol 30x60.nc"


def test_parse_convencional_nc_full_metrics():
    if not NC_CONV.is_file():
        pytest.skip("Real .nc fixture not present on this host")
    info = parse_gcode_details(str(NC_CONV))
    assert info["supported"] is True
    assert info["z_max_depth_mm"] == 6.5
    assert info["outer_passes"] == 4
    assert 1.55 <= info["stepdown_mm"] <= 1.66
    assert info["rpm_min"] == 20000.0
    assert info["spindle_code"] == "M3"
    assert "CCW" in info["contour_direction_short"]
    assert "Convencional" in info["contour_direction_short"]
    assert "226.1" in info["cut_feed_label"]
    assert info["contour_label"] == "28.5 × 53.5 mm"


def test_parse_climb_nc_direction_and_passes():
    if not NC_CLIMB.is_file():
        pytest.skip("Real climb .nc fixture not present on this host")
    info = parse_gcode_details(str(NC_CLIMB))
    assert info["supported"] is True
    assert info["z_max_depth_mm"] == 6.5
    assert info["outer_passes"] == 4
    assert "CW" in info["contour_direction_short"]
    assert "Climb" in info["contour_direction_short"]


def test_parse_multi_rpm_and_feeds():
    if not NC_ARBOL_30X60.is_file():
        pytest.skip("Real multi-RPM .nc fixture not present on this host")
    info = parse_gcode_details(str(NC_ARBOL_30X60))
    assert info["supported"] is True
    assert info["rpm_min"] == 10000.0
    assert info["rpm_max"] == 24000.0
    assert 889.0 in info["cut_feeds"]
    assert 457.2 in info["plunge_feeds"]
    assert set(["T112", "T122"]).issubset(set(info["tools"]))


def test_api_gcode_info_endpoint_cache_and_guards(tmp_path, monkeypatch):
    client = TestClient(app)

    if NC_CONV.is_file():
        res1 = client.get("/api/gcode-info", params={"path": str(NC_CONV)})
        assert res1.status_code == 200
        d1 = res1.json()
        assert d1["supported"] is True
        assert d1["z_max_depth_mm"] == 6.5
        assert d1["outer_passes"] == 4

        res2 = client.get("/api/gcode-info", params={"path": str(NC_CONV)})
        assert res2.status_code == 200
        assert res2.json() == d1

    res_forbidden = client.get("/api/gcode-info", params={"path": "/etc/passwd"})
    assert res_forbidden.status_code == 403

    monkeypatch.setenv("CNC_EXTRA_ROOTS", str(tmp_path))
    c2d_file = tmp_path / "muestra_prueba.c2d"
    c2d_file.write_bytes(b"C2D_BINARY_PLACEHOLDER")
    res_c2d = client.get("/api/gcode-info", params={"path": str(c2d_file)})
    assert res_c2d.status_code == 200
    d_c2d = res_c2d.json()
    assert d_c2d["supported"] is False
    assert d_c2d["ext"] == ".c2d"


def _make_sample_nc(path: Path) -> Path:
    if NC_CONV.is_file():
        shutil.copy2(NC_CONV, path)
    else:
        path.write_text(
            "\n".join([
                "G90",
                "G21",
                "M05",
                "M03S20000",
                "G0Z3.000",
                "G0X0.000Y0.000Z2.500",
                "G1Z-2.000F226.1",
                "X28.500Y0.000",
                "X28.500Y20.000",
                "X28.500Y22.000",
                "X28.500Y53.500",
                "X0.000Y53.500",
                "X0.000Y0.000",
                "Z-4.000",
                "X28.500Y0.000",
                "X28.500Y20.000",
                "X28.500Y22.000",
                "X28.500Y53.500",
                "X0.000Y53.500",
                "X0.000Y0.000",
                "Z-6.500",
                "X28.500Y0.000",
                "X28.500Y20.000",
                "Z-5.400",
                "X28.500Y22.000",
                "Z-6.500",
                "X28.500Y53.500",
                "X0.000Y53.500",
                "X0.000Y0.000",
                "Z2.500",
                "M05",
                "M02",
            ]),
            encoding="utf-8",
        )
    return path


def test_transform_round_trip_and_preserves_tabs(tmp_path):
    src = _make_sample_nc(tmp_path / "arbol_copy.nc")
    raw = src.read_text(encoding="utf-8")
    res = transform_gcode_text(
        raw,
        src.name,
        ".nc",
        {
            "rpm": 18000,
            "cut_feed_mm_min": 600,
            "plunge_feed_mm_min": 200,
            "safe_z_mm": 5.0,
            "z_max_depth_mm": 8.0,
            "outer_passes": 5,
            "contour_direction": "CW",
            "width_mm": 35.0,
            "height_mm": 65.0,
        },
    )
    after = res["after"]
    assert abs(after["width_mm"] - 35.0) <= 0.2
    assert abs(after["height_mm"] - 65.0) <= 0.2
    assert after["z_max_depth_mm"] == 8.0
    assert after["safe_z_mm"] == 5.0
    assert after["outer_passes"] == 5
    assert 18000.0 in after["rpm_values"]
    assert 600.0 in after["cut_feeds"]
    assert 200.0 in after["plunge_feeds"]
    assert "CW" in after["contour_direction_short"]
    # Tabs de 1.1 mm conservados respecto al fondo de -8.0 -> -6.9 mm
    assert -6.9 in after["z_levels"]
    assert -8.0 in after["z_levels"]


def test_transform_stepdown_recalculates_passes_and_preserves_plunge(tmp_path):
    src = _make_sample_nc(tmp_path / "step_copy.nc")
    raw = src.read_text(encoding="utf-8")
    res = transform_gcode_text(
        raw,
        src.name,
        ".nc",
        {
            "stepdown_mm": 1.0,
            "cut_feed_mm_min": 900.0,
        },
    )
    after = res["after"]
    assert after["outer_passes"] == 7
    assert after["z_max_depth_mm"] == 6.5
    assert 900.0 in after["cut_feeds"]
    assert 226.1 in after["plunge_feeds"]


def test_api_gcode_edit_dry_run_overwrite_copy_and_safety(tmp_path, monkeypatch):
    monkeypatch.setenv("CNC_EXTRA_ROOTS", str(tmp_path))
    monkeypatch.setattr("app.main.scan_all_designs", lambda force_refresh=False: [])

    client = TestClient(app)
    nc_file = _make_sample_nc(tmp_path / "test_edit.nc")
    orig_bytes = nc_file.read_bytes()

    # 1. Dry-run no toca disco
    dry = client.post(
        "/api/gcode-edit",
        json={"file_path": str(nc_file), "rpm": 15000, "spindle_code": "M4", "dry_run": True},
    )
    assert dry.status_code == 200
    assert dry.json()["dry_run"] is True
    assert 15000.0 in dry.json()["after"]["rpm_values"]
    assert dry.json()["after"]["spindle_code"] == "M4"
    assert nc_file.read_bytes() == orig_bytes

    # 2. Overwrite crea respaldo .backups y escribe atómicamente
    ov = client.post(
        "/api/gcode-edit",
        json={"file_path": str(nc_file), "rpm": 16000, "outer_passes": 4, "save_mode": "overwrite"},
    )
    assert ov.status_code == 200
    ov_data = ov.json()
    bak_files = list((tmp_path / ".backups").glob("test_edit.nc.bak_*"))
    assert len(bak_files) == 1
    assert bak_files[0].read_bytes() == orig_bytes
    assert ov_data["after"]["rpm_min"] == 16000.0
    assert 16000.0 in parse_gcode_details(str(nc_file))["rpm_values"]

    # 3. Copy guarda nuevo archivo sin tocar test_edit.nc
    before_copy = nc_file.read_bytes()
    cp_res = client.post(
        "/api/gcode-edit",
        json={
            "file_path": str(nc_file),
            "z_max_depth_mm": 5.0,
            "save_mode": "copy",
            "copy_name": "test_edit_5mm",
        },
    )
    assert cp_res.status_code == 200
    copy_path = tmp_path / "test_edit_5mm.nc"
    assert copy_path.is_file()
    assert nc_file.read_bytes() == before_copy
    assert parse_gcode_details(str(copy_path))["z_max_depth_mm"] == 5.0

    # 4. Rechazos de seguridad: G91/G2 geométrico (400), rango inválido (400), fuera de raíz (403)
    arc_nc = tmp_path / "with_arc.nc"
    arc_nc.write_text("G90\nG21\nM03S12000\nG0X0Y0Z2\nG2X10Y10I5J0Z-2F300\nM05\n", encoding="utf-8")
    r_arc = client.post("/api/gcode-edit", json={"file_path": str(arc_nc), "width_mm": 50.0})
    assert r_arc.status_code == 400

    r_rng = client.post("/api/gcode-edit", json={"file_path": str(nc_file), "z_max_depth_mm": 999.0})
    assert r_rng.status_code == 400

    r_out = client.post("/api/gcode-edit", json={"file_path": "/etc/passwd", "rpm": 12000})
    assert r_out.status_code == 403


def test_indexer_and_collections_c2d_detection(tmp_path, monkeypatch):
    import app.indexer as idx
    import app.main as main_mod

    root = tmp_path / "cnc_root"
    d_with_c2d = root / "AMBAR DEL SUR" / "1 ARBOL" / "ARBOL CON FUENTE" / "2"
    d_with_c2d.mkdir(parents=True)
    _make_sample_nc(d_with_c2d / "arbol 30x60.nc")
    # El archivo .c2d vive en la carpeta padre del subdirectorio de broca "2"
    (d_with_c2d.parent / "arbol_fuente.c2d").write_bytes(b"C2D_SOURCE_PARENT")

    d_without_c2d = root / "AMBAR DEL SUR" / "1 ARBOL" / "ARBOL SOLO NC"
    d_without_c2d.mkdir(parents=True)
    _make_sample_nc(d_without_c2d / "arbol solo 20x40.nc")

    monkeypatch.setattr(idx, "MASTER_ROOT", root)
    monkeypatch.setattr(main_mod, "MASTER_ROOT", root)
    monkeypatch.setattr(idx, "DATA_FILE", tmp_path / "catalog_data.json")
    monkeypatch.setattr(idx, "IGNORED_FILE", tmp_path / "ignored.json")
    monkeypatch.setattr(idx, "IGNORED_FOLDERS_FILE", tmp_path / "ignored_folders.json")
    monkeypatch.setattr(idx, "UPDATED_STATUS_FILE", tmp_path / "updated.json")

    scanned = idx.scan_all_designs(force_refresh=True)
    ambar = next(c for c in scanned if c["id"] == "ambar")
    designs = ambar["folders"][0]["designs"]
    by_name = {d["name"]: d for d in designs}

    assert by_name["ARBOL CON FUENTE"]["has_c2d"] is True
    assert by_name["ARBOL CON FUENTE"]["c2d_count"] == 1
    assert "arbol_fuente.c2d" in by_name["ARBOL CON FUENTE"]["c2d_files"]
    assert by_name["ARBOL CON FUENTE"]["has_nc"] is True

    assert by_name["ARBOL SOLO NC"]["has_c2d"] is False
    assert by_name["ARBOL SOLO NC"]["c2d_count"] == 0

    client = TestClient(app)
    home = client.get("/")
    assert home.status_code == 200
    assert "EditCatalogoCNC" in home.text

    res_all = client.get("/api/collections")
    assert res_all.status_code == 200
    body_all = res_all.json()
    assert body_all["with_c2d_designs_count"] == 1
    assert body_all["missing_c2d_designs_count"] == 1

    res_only_c2d = client.get("/api/collections", params={"c2d_filter": "with_c2d"})
    assert res_only_c2d.status_code == 200
    only_c2d_designs = [
        d["name"]
        for c in res_only_c2d.json()["collections"]
        for f in c["folders"]
        for d in f["designs"]
    ]
    assert only_c2d_designs == ["ARBOL CON FUENTE"]

    res_missing = client.get("/api/collections", params={"c2d_filter": "missing_c2d"})
    assert res_missing.status_code == 200
    missing_designs = [
        d["name"]
        for c in res_missing.json()["collections"]
        for f in c["folders"]
        for d in f["designs"]
    ]
    assert missing_designs == ["ARBOL SOLO NC"]
