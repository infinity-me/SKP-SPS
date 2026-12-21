#!/usr/bin/env python3
"""
Deterministic Phase 3 branding & raster compression pipeline.
- Reads the owner's two root SVG masters (`logo.svg`, `transparent logo.svg`) WITHOUT modifying them.
- Composites embedded RGB artwork + grayscale alpha mask cleanly into safe web SVGs
  (strips xlink, filter, feColorMatrix, mask, scripts, external resources).
- Generates crisp favicon family (SVG, multi-res 16/32/48 ICO, 180 apple, 192/512 PNG, 512 maskable).
- Compresses campus photos into responsive WebP sets + OG image (fixes buggy EXIF orientation on img1).
- Emits deterministic byte-size report JSON for verification.
"""

import base64
import io
import json
import os
import re
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
PUBLIC = ROOT / "frontend" / "public"
BRAND = PUBLIC / "brand"
IMAGES = PUBLIC / "images"
REPORT_PATH = ROOT / "frontend" / "public" / "brand" / "asset-manifest.json"


def extract_master_crest_rgba() -> tuple[Image.Image, dict]:
    svg_path = ROOT / "transparent logo.svg"
    if not svg_path.exists():
        raise FileNotFoundError(f"Missing required master SVG: {svg_path}")
    text = svg_path.read_text(encoding="utf-8")
    matches = list(re.finditer(r'data:image/([^;]+);base64,([A-Za-z0-9+/=\s]+)"', text))
    if len(matches) < 2:
        raise RuntimeError(f"Expected 2 embedded PNG layers (alpha mask + RGB) in {svg_path.name}, found {len(matches)}")

    mask_raw = base64.b64decode(matches[0].group(2))
    rgb_raw = base64.b64decode(matches[1].group(2))

    alpha = Image.open(io.BytesIO(mask_raw)).convert("L")
    rgb = Image.open(io.BytesIO(rgb_raw)).convert("RGB")
    if alpha.size != rgb.size:
        alpha = alpha.resize(rgb.size, Image.Resampling.LANCZOS)

    rgba = rgb.convert("RGBA")
    rgba.putalpha(alpha)

    # Trim excess uniform transparent border slightly while preserving square aspect ratio
    bbox = alpha.getbbox()
    if bbox:
        pad = 24
        x0 = max(0, bbox[0] - pad)
        y0 = max(0, bbox[1] - pad)
        x1 = min(rgba.width, bbox[2] + pad)
        y1 = min(rgba.height, bbox[3] + pad)
        side = max(x1 - x0, y1 - y0)
        cx = (x0 + x1) // 2
        cy = (y0 + y1) // 2
        sq = Image.new("RGBA", (side, side), (0, 0, 0, 0))
        sq.paste(rgba.crop((x0, y0, x1, y1)), ((side - (x1 - x0)) // 2, (side - (y1 - y0)) // 2))
        rgba = sq

    meta = {
        "masterBytes": svg_path.stat().st_size,
        "embeddedMaskBytes": len(mask_raw),
        "embeddedRgbBytes": len(rgb_raw),
        "croppedSquareSize": rgba.width,
    }
    return rgba, meta


def encode_png_b64(img: Image.Image, quantize_colors: int | None = None) -> tuple[str, int]:
    buf = io.BytesIO()
    if quantize_colors:
        q = img.quantize(colors=quantize_colors, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
        q.save(buf, format="PNG", optimize=True, compress_level=9)
    else:
        img.save(buf, format="PNG", optimize=True, compress_level=9)
    raw = buf.getvalue()
    return base64.b64encode(raw).decode("ascii"), len(raw)


def write_clean_svg(out_path: Path, png_b64: str, solid_bg: str | None = None, size: int = 512) -> int:
    bg_el = f'<rect width="{size}" height="{size}" fill="{solid_bg}"/>' if solid_bg else ""
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" '
        f'width="{size}" height="{size}" role="img" aria-label="SKP Sainik Public School crest">'
        f'{bg_el}'
        f'<image width="{size}" height="{size}" href="data:image/png;base64,{png_b64}"/>'
        f'</svg>\n'
    )
    out_path.write_text(svg, encoding="utf-8")
    return out_path.stat().st_size


def on_solid_bg(rgba: Image.Image, size: int, bg_hex=(255, 255, 255, 255), padding_ratio: float = 0.04) -> Image.Image:
    canvas = Image.new("RGBA", (size, size), bg_hex)
    inner = int(round(size * (1.0 - padding_ratio * 2)))
    resized = rgba.resize((inner, inner), Image.Resampling.LANCZOS)
    offset = (size - inner) // 2
    canvas.paste(resized, (offset, offset), resized)
    return canvas.convert("RGB")


def save_webp_variants(src_path: Path, out_prefix: str, widths: list[int], quality: int = 78, rotate_deg: int = 0) -> list[dict]:
    """Saves responsive WebP variants, stripping EXIF/GPS and never upscaling."""
    im = Image.open(src_path).convert("RGB")
    if rotate_deg:
        im = im.rotate(rotate_deg, expand=True)
    # Re-create plain pixel buffer to guarantee zero EXIF/GPS leakage
    clean = Image.new("RGB", im.size)
    clean.putdata(list(im.getdata()))
    w0, h0 = clean.size
    outputs = []
    for w in widths:
        if w > w0:
            continue
        h = int(round(h0 * (w / w0)))
        resized = clean.resize((w, h), Image.Resampling.LANCZOS)
        out = IMAGES / f"{out_prefix}-{w}.webp"
        resized.save(out, format="WEBP", quality=quality, method=6)
        outputs.append({"path": f"/images/{out.name}", "width": w, "height": h, "bytes": out.stat().st_size})
    return outputs


def main():
    BRAND.mkdir(parents=True, exist_ok=True)
    IMAGES.mkdir(parents=True, exist_ok=True)

    crest_rgba, crest_meta = extract_master_crest_rgba()
    report = {"generated": {}, "superseded": {}, "crest": crest_meta}

    # 1. Canonical Web SVGs (512px crisp palette-optimized PNG inside clean SVG — zero xlink/filters/scripts)
    logo_512_rgba = crest_rgba.resize((512, 512), Image.Resampling.LANCZOS)
    logo_512_b64, logo_512_png_bytes = encode_png_b64(logo_512_rgba, quantize_colors=256)
    report["generated"]["/brand/logo-transparent.svg"] = write_clean_svg(BRAND / "logo-transparent.svg", logo_512_b64, solid_bg=None, size=512)
    report["generated"]["/brand/logo.svg"] = write_clean_svg(BRAND / "logo.svg", logo_512_b64, solid_bg="#ffffff", size=512)

    # 2. Vector Favicon (256px crisp transparent crest)
    fav_256 = crest_rgba.resize((256, 256), Image.Resampling.LANCZOS)
    fav_256_b64, _ = encode_png_b64(fav_256, quantize_colors=256)
    report["generated"]["/brand/favicon.svg"] = write_clean_svg(BRAND / "favicon.svg", fav_256_b64, solid_bg=None, size=256)

    # 3. Multi-res favicon.ico (16, 32, 48 RGBA — transparent crisp crest)
    ico_path = PUBLIC / "favicon.ico"
    fav_256.save(ico_path, format="ICO", sizes=[(16, 16), (32, 32), (48, 48)])
    report["generated"]["/favicon.ico"] = ico_path.stat().st_size

    # 4. Apple Touch Icon (180x180 solid white), PWA icons (192, 512, 512 maskable w/ 12% safe padding)
    apple = on_solid_bg(crest_rgba, 180, padding_ratio=0.06)
    apple.save(BRAND / "apple-touch-icon.png", format="PNG", optimize=True, compress_level=9)
    report["generated"]["/brand/apple-touch-icon.png"] = (BRAND / "apple-touch-icon.png").stat().st_size

    ic192 = on_solid_bg(crest_rgba, 192, padding_ratio=0.06)
    ic192.save(BRAND / "icon-192.png", format="PNG", optimize=True, compress_level=9)
    report["generated"]["/brand/icon-192.png"] = (BRAND / "icon-192.png").stat().st_size

    ic512 = on_solid_bg(crest_rgba, 512, padding_ratio=0.06)
    ic512.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(
        BRAND / "icon-512.png", format="PNG", optimize=True, compress_level=9
    )
    report["generated"]["/brand/icon-512.png"] = (BRAND / "icon-512.png").stat().st_size

    ic512_mask = on_solid_bg(crest_rgba, 512, padding_ratio=0.14)
    ic512_mask.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(
        BRAND / "icon-512-maskable.png", format="PNG", optimize=True, compress_level=9
    )
    report["generated"]["/brand/icon-512-maskable.png"] = (BRAND / "icon-512-maskable.png").stat().st_size

    # Also crisp 128px PNG logo for print/email-safe fallback
    ic128_trans = crest_rgba.resize((128, 128), Image.Resampling.LANCZOS)
    ic128_trans.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(
        BRAND / "crest-128.png", format="PNG", optimize=True, compress_level=9
    )
    report["generated"]["/brand/crest-128.png"] = (BRAND / "crest-128.png").stat().st_size

    # 5. Campus photos (verify each input still exists before replacing)
    hero_src = IMAGES / "school-img3.jpeg"
    if not hero_src.exists():
        raise FileNotFoundError(f"Missing hero source: {hero_src}")
    report["superseded"]["frontend/public/images/school-img3.jpeg"] = hero_src.stat().st_size
    hero_variants = save_webp_variants(hero_src, "campus-hero", [480, 768, 1280, 1920], quality=76, rotate_deg=0)
    for v in hero_variants:
        report["generated"][v["path"]] = v["bytes"]

    # OG Social Share Image (1200x630 JPEG, centered crop of real campus hero)
    hero_im = Image.open(hero_src).convert("RGB")
    target_ratio = 1200 / 630
    w0, h0 = hero_im.size
    if w0 / h0 > target_ratio:
        new_w = int(round(h0 * target_ratio))
        left = (w0 - new_w) // 2
        hero_crop = hero_im.crop((left, 0, left + new_w, h0))
    else:
        new_h = int(round(w0 / target_ratio))
        top = (h0 - new_h) // 2
        hero_crop = hero_im.crop((0, top, w0, top + new_h))
    og = hero_crop.resize((1200, 630), Image.Resampling.LANCZOS)
    og_clean = Image.new("RGB", og.size)
    og_clean.putdata(list(og.getdata()))
    og_path = BRAND / "og-campus.jpg"
    og_clean.save(og_path, format="JPEG", quality=80, optimize=True, progressive=True)
    report["generated"]["/brand/og-campus.jpg"] = og_path.stat().st_size

    # school img1.jpeg (NOTE: EXIF orientation tag 6 is buggy on camera; visual check proved 0 deg is upright!)
    front_src = ROOT / "school img1.jpeg"
    if front_src.exists():
        report["superseded"]["school img1.jpeg"] = front_src.stat().st_size
        front_variants = save_webp_variants(front_src, "campus-front", [480, 768, 1280], quality=74, rotate_deg=0)
        for v in front_variants:
            report["generated"][v["path"]] = v["bytes"]

    # about-bg.jpg (portrait campus shot; byte-identical to root school img2.jpeg)
    about_src = IMAGES / "about-bg.jpg"
    if about_src.exists():
        report["superseded"]["frontend/public/images/about-bg.jpg"] = about_src.stat().st_size
        if (ROOT / "school img2.jpeg").exists():
            report["superseded"]["school img2.jpeg"] = (ROOT / "school img2.jpeg").stat().st_size
        about_variants = save_webp_variants(about_src, "campus-vertical", [480, 768], quality=76, rotate_deg=0)
        for v in about_variants:
            report["generated"][v["path"]] = v["bytes"]

    # bot-icon.png (actually 1024x1024 JPEG disguised as PNG!)
    bot_src = IMAGES / "bot-icon.png"
    if bot_src.exists():
        report["superseded"]["frontend/public/images/bot-icon.png"] = bot_src.stat().st_size
        bot_variants = save_webp_variants(bot_src, "bot-icon", [128, 256], quality=82, rotate_deg=0)
        for v in bot_variants:
            report["generated"][v["path"]] = v["bytes"]

    if (IMAGES / "logo.png").exists():
        report["superseded"]["frontend/public/images/logo.png"] = (IMAGES / "logo.png").stat().st_size
    if (ROOT / "scl logo.png").exists():
        report["superseded"]["scl logo.png"] = (ROOT / "scl logo.png").stat().st_size

    REPORT_PATH.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
