# Lists the map sheets saved in <vault>\maps for the offline browser.
# Writes <vault>\_ui\maps.js (window.FMV_MAPS = [...]). Standard library only.
#
#   python _scripts\build_maps.py            (run from the vault folder, e.g. C:\FMV)
#   python _scripts\build_maps.py C:\FMV     (or pass the vault folder)
#
# Re-run it whenever you add, rename or delete a PDF in the maps folder.
# File names are used as the button text, and a few details are read from them
# when present: a scale (1-25k, 1_25000, 25k), a paper size (Letter, A4, Legal, A3)
# and an MGRS square (e.g. 16S EF or 16SEF).
import json, os, re, sys, time

vault = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
maps_dir = os.path.join(vault, 'maps')
out_file = os.path.join(vault, '_ui', 'maps.js')
os.makedirs(maps_dir, exist_ok=True)

def page_count(path):
    try:
        with open(path, 'rb') as f:
            data = f.read()
        n = len(re.findall(rb'/Type\s*/Page(?!s)', data))
        return n or None
    except OSError:
        return None

def details(stem):
    s = stem.replace('_', ' ')
    scale = None
    m = re.search(r'\b1\s*[:\- ]\s*(\d{2,3})\s*k\b', s, re.I) or re.search(r'\b(\d{2,3})\s*k\b', s, re.I)
    if m:
        scale = '1:' + format(int(m.group(1)) * 1000, ',')
    else:
        m = re.search(r'\b1\s*[:\- ]\s*(\d{4,6})\b', s)
        if m:
            scale = '1:' + format(int(m.group(1)), ',')
    paper = None
    m = re.search(r'\b(letter|legal|a4|a3)\b', s, re.I)
    if m:
        paper = m.group(1).upper() if m.group(1).lower().startswith('a') else m.group(1).capitalize()
    where = None
    m = re.search(r'\b(\d{1,2}[C-HJ-NP-X])\s?([A-HJ-NP-Z][A-HJ-NP-V])\b', s)
    if m:
        where = 'MGRS ' + m.group(1).upper() + ' ' + m.group(2).upper()
    return scale, paper, where

sheets = []
for root, dirs, files in os.walk(maps_dir):
    dirs.sort()
    for name in sorted(files, key=str.lower):
        if not name.lower().endswith('.pdf'):
            continue
        full = os.path.join(root, name)
        rel = os.path.relpath(full, vault).replace(os.sep, '/')
        stem = os.path.splitext(name)[0]
        scale, paper, where = details(stem)
        st = os.stat(full)
        sheets.append({
            'file': rel,
            'name': re.sub(r'\s+', ' ', stem.replace('_', ' ')).strip(),
            'scale': scale, 'paper': paper, 'where': where,
            'pages': page_count(full),
            'bytes': st.st_size,
            'date': time.strftime('%Y-%m-%d', time.localtime(st.st_mtime)),
        })

sheets.sort(key=lambda x: x['date'], reverse=True)
os.makedirs(os.path.dirname(out_file), exist_ok=True)
with open(out_file, 'w', encoding='utf-8') as f:
    f.write('window.FMV_MAPS = ' + json.dumps(sheets, ensure_ascii=False, indent=1) + ';\n')
print(f'{len(sheets)} map sheet(s) listed in {out_file}')
