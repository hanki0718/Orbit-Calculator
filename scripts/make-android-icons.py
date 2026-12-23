"""Create Android launcher icons from build/icon.png (512x512 or larger)."""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "build" / "icon.png"
RES = ROOT / "android" / "res"

SIZES = {
    "mipmap-mdpi": 48,
    "mipmap-hdpi": 72,
    "mipmap-xhdpi": 96,
    "mipmap-xxhdpi": 144,
    "mipmap-xxxhdpi": 192,
}


def main() -> None:
    image = Image.open(SRC).convert("RGBA")
    # Use a square centre crop so the icon is never stretched.
    side = min(image.size)
    left = (image.width - side) // 2
    top = (image.height - side) // 2
    image = image.crop((left, top, left + side, top + side))

    for folder, px in SIZES.items():
        out_dir = RES / folder
        out_dir.mkdir(parents=True, exist_ok=True)
        icon = image.resize((px, px), Image.LANCZOS)
        icon.save(out_dir / "ic_launcher.png", "PNG")
        print(f"Wrote {out_dir / 'ic_launcher.png'} ({px}x{px})")


if __name__ == "__main__":
    main()
