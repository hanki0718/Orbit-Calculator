from PIL import Image

src = Image.open('build/icon-source.jpg').convert('RGBA')
src = src.resize((512, 512), Image.LANCZOS)
src.save('build/icon.png')
src.save(
    'build/icon.ico',
    format='ICO',
    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)
print('icon.png and icon.ico written')
