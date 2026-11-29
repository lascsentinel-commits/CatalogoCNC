"""Pruebas de regresión de seguridad para CatalogoCNC-Private."""

import base64
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import indexer as cnc_indexer
from app.main import ALLOWED_ORIGINS, app


@pytest.fixture()
def isolated_catalog_roots(tmp_path, monkeypatch):
    master = tmp_path / "master"
    captures = tmp_path / "captures"
    cache = tmp_path / "cache"
    master.mkdir()
    captures.mkdir()
    cache.mkdir()
    monkeypatch.setattr(cnc_indexer, "MASTER_ROOT", master)
    monkeypatch.setattr(cnc_indexer, "CAPTURES_DIR", captures)
    monkeypatch.setattr(cnc_indexer, "CACHE_DIR", cache)
    monkeypatch.setattr(cnc_indexer, "UPDATED_STATUS_FILE", tmp_path / "updated_designs.json")
    return master, captures, cache


def test_security_headers_present():
    client = TestClient(app)
    resp = client.get("/")
    assert resp.status_code == 200
    assert resp.headers.get("X-Content-Type-Options") == "nosniff"
    assert resp.headers.get("X-Frame-Options") == "SAMEORIGIN"
    assert resp.headers.get("Referrer-Policy") == "no-referrer"


def test_cors_no_wildcard_with_credentials():
    assert "*" not in ALLOWED_ORIGINS
    client = TestClient(app)
    resp = client.options(
        "/api/collections",
        headers={"Origin": "https://evil.example.com", "Access-Control-Request-Method": "GET"},
    )
    assert resp.headers.get("access-control-allow-origin") != "*"


def test_blocks_path_traversal_on_image_and_preview(isolated_catalog_roots):
    client = TestClient(app)
    for bad in ("/etc/passwd", "../../etc/passwd", "/home/dhamit/.ssh/id_rsa"):
        r_img = client.get("/api/image", params={"path": bad})
        assert r_img.status_code == 403
        r_svg = client.get("/api/preview-svg", params={"path": bad})
        assert r_svg.status_code == 403


def test_allows_image_inside_master_root(isolated_catalog_roots):
    master, _caps, _cache = isolated_catalog_roots
    sample = master / "demo.png"
    sample.write_bytes(b"\x89PNG\r\n\x1a\n")
    client = TestClient(app)
    resp = client.get("/api/image", params={"path": str(sample)})
    assert resp.status_code == 200


def test_rejects_malicious_design_id_and_rename_traversal(isolated_catalog_roots):
    master, _caps, _cache = isolated_catalog_roots
    target = master / "corte.nc"
    target.write_text("G0 X0 Y0\n", encoding="utf-8")

    client = TestClient(app)
    b64 = base64.b64encode(b"fake_png").decode()

    r_cap = client.post(
        "/api/save-clipboard-capture",
        json={"design_id": "../../outside", "image_base64": b64},
    )
    assert r_cap.status_code == 400

    r_ren = client.post(
        "/api/rename-file",
        json={"file_path": str(target), "new_name": "../escape"},
    )
    assert r_ren.status_code == 400


def test_get_hash_uses_non_security_md5():
    val = cnc_indexer.get_hash("pieza-prueba")
    assert len(val) == 12
