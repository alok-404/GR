"""Subset the title fonts to exactly the glyphs of each language's title (brief 5.3: < 30 KB each).

usage: python scripts/font-subset.py <dir with the source .ttf files>
  The sources are the OFL fonts from github.com/google/fonts (ofl/<family>/...). The title
  texts come from LANGUAGES in src/config.js (read with node), so editing a language there and
  re-running this keeps the fonts in step. Shaping features (GSUB/GPOS) are kept: Arabic, Urdu,
  Devanagari and Bengali need them. The Urdu variable font is pinned to Bold first.
writes src/title/fonts/<family>.woff2 and copies each family's OFL.txt next to it.
requires: pip install fonttools brotli
"""
import json, os, shutil, subprocess, sys
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'qa', 'fonts-src')
OUT = os.path.join(ROOT, 'src', 'title', 'fonts')

# family name (as in config LANGUAGES[].font) → (source file, google/fonts folder, output name)
FILES = {
    'Ma Shan Zheng': ('MaShanZheng-Regular.ttf', 'mashanzheng', 'ma-shan-zheng'),
    'Yatra One': ('YatraOne-Regular.ttf', 'yatraone', 'yatra-one'),
    'Aref Ruqaa': ('ArefRuqaa-Bold.ttf', 'arefruqaa', 'aref-ruqaa-bold'),
    'Galada': ('Galada-Regular.ttf', 'galada', 'galada'),
    'Marck Script': ('MarckScript-Regular.ttf', 'marckscript', 'marck-script'),
    'Noto Nastaliq Urdu': ('NotoNastaliqUrdu[wght].ttf', 'notonastaliqurdu', 'noto-nastaliq-urdu-bold'),
    'Yuji Boku': ('YujiBoku-Regular.ttf', 'yujiboku', 'yuji-boku'),
}


def languages():
    js = "import('./src/config.js').then(m => console.log(JSON.stringify(m.LANGUAGES)))"
    out = subprocess.run(['node', '-e', js], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    return json.loads(out)


def main():
    os.makedirs(OUT, exist_ok=True)
    texts = {}
    for lang in languages():
        if lang.get('font'):
            texts.setdefault(lang['font'], set()).update(lang['text'])
    for fam, chars in texts.items():
        src, folder, name = FILES[fam]
        font = TTFont(os.path.join(SRC, src))
        if 'fvar' in font:
            from fontTools.varLib import instancer
            font = instancer.instantiateVariableFont(font, {'wght': 700})
        opts = subset.Options()
        opts.layout_features = ['*']
        opts.flavor = 'woff2'
        opts.hinting = False
        opts.desubroutinize = True
        opts.name_IDs = ['*']
        opts.notdef_outline = True
        sub = subset.Subsetter(opts)
        sub.populate(text=''.join(sorted(chars)))
        sub.subset(font)
        dst = os.path.join(OUT, name + '.woff2')
        font.flavor = 'woff2'
        font.save(dst)
        lic = os.path.join(SRC, 'OFL-%s.txt' % folder)
        if os.path.exists(lic):
            shutil.copy(lic, os.path.join(OUT, 'OFL-%s.txt' % name))
        print('%-20s %-34s %6.1f KB  glyphs %s' % (fam, name + '.woff2', os.path.getsize(dst) / 1024, ''.join(sorted(chars))))


if __name__ == '__main__':
    main()
