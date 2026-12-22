"""캡처 여러 장을 가로로 이어 붙여 한 장으로 만든다.

사용법: python3 contact-sheet.py 결과.png 캡처1.png 캡처2.png ...
Pillow가 필요하다 (pip install pillow).
"""
import sys

from PIL import Image


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    out, files = sys.argv[1], sys.argv[2:]
    ims = [Image.open(f).convert('RGB') for f in files]
    gap = 20
    width = sum(i.width for i in ims) + gap * (len(ims) - 1)
    height = max(i.height for i in ims)
    sheet = Image.new('RGB', (width, height), (255, 255, 255))
    x = 0
    for im in ims:
        sheet.paste(im, (x, 0))
        x += im.width + gap
    sheet.save(out)
    print(f'{out}: {len(ims)}장, {width} x {height}')


if __name__ == '__main__':
    main()
