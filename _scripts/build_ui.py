# Builds the offline FMV browser: index.html + _ui/{data.js,search.js,toc/NN.js}
import json, re, sys, os, hashlib, collections
src, out = sys.argv[1], sys.argv[2]
M = json.load(open(src, encoding='utf-8'))['manuals']
# later additions kept beside the main index (e.g. _meta/additions-20261215.json), same record format
import glob
for extra in sorted(glob.glob(os.path.join(os.path.dirname(os.path.abspath(src)), 'additions-*.json'))):
    have = {m['id'] for m in M}
    M += [m for m in json.load(open(extra, encoding='utf-8'))['manuals'] if m['id'] not in have]
os.makedirs(f'{out}/_ui/toc', exist_ok=True)
BR = {'army':'Army','usmc':'Marine Corps','navy':'Navy','joint':'Joint','af':'Air Force'}
TOP = {'sustainment':'Sustainment & Logistics','comms-signal':'Comms & Signal','small-unit-tactics':'Small-Unit Tactics',
 'engineering':'Engineering','fires':'Fires & Artillery','medical-tccc':'Medical & TCCC','doctrine-philosophy':'Doctrine',
 'leadership-training':'Leadership & Training','recon-intel':'Recon & Intel','aviation':'Aviation','marksmanship-weapons':'Marksmanship & Weapons',
 'cbrn':'CBRN','fieldcraft-survival':'Fieldcraft & Survival','history':'History & Studies','other':'Other',None:'Other'}
COL = {'current':'Current doctrine','recent-archive':'Recent archive','historic':'Historic','lessons-learned':'Lessons learned','histories':'Histories & studies'}
SMALL = {'a','an','and','the','of','for','in','on','to','with','at','by','or','from','as'}
def tc(s):
    s = re.sub(r'\s+',' ', s or '').replace('`', "'").strip(); s = re.sub(r'\.pdf$','',s,flags=re.I)
    al = [c for c in s if c.isalpha()]
    if not (al and sum(c.isupper() for c in al) > .8*len(al) and len(s) > 4): return s
    acr = set(re.findall(r'\(([A-Z0-9/&-]{2,8})\)', s))
    keep = {'US','USMC','USA','CBRN','NBC','TCCC','SERE','UAS','UAV','HMMWV','MRAP','FDC','TACSOP','II','III','IV','VI','VII','VIII','IX','XI','XII','NCO','NCOS','AH','UH','CH','OH','MH','HQ','DS','GS','POL','ADA','EOD','IED','JTF','MOS','AN','TTP','TTPS','LRSU','SOF','LCAC','RTO','AFH','FM','TM','TC','ATP','JP','MCRP','MCWP'}
    i = [0]
    def w(m):
        t = m.group(0); first = i[0] == 0; i[0] += 1
        u = t.upper()
        if u in keep or t in acr or re.fullmatch(r'[A-Z]*\d[\w]*', t): return u if u not in ('AN',) or t=='AN/' else t.capitalize()
        lo = t.lower()
        if not first and lo in SMALL: return lo
        return lo[:1].upper() + lo[1:]
    return re.sub(r"[A-Za-z0-9']+", w, s)
idx = {m['id']:i for i,m in enumerate(M)}
rows, srch = [], []
toc_chunks = collections.defaultdict(dict)
def chunk(i): return int(hashlib.md5(i.encode()).hexdigest(),16) % 32
for i,m in enumerate(M):
    files = {f['format']:f for f in m['files']}
    title = tc(m['title']); des = m['designation']
    if title.lower().startswith(des.lower()+' ') : title = title[len(des):].strip(' -')
    refs = [[idx[r['id']], r.get('count') or 1] for r in m['references'] if r.get('id') in idx]
    unheld = sorted({r['designation'] for r in m['references'] if r.get('id') not in idx and r.get('designation')})
    cited = [idx[c['id']] for c in m['cited_by'] if c.get('id') in idx]
    toc = [[t[0], t[1], t[2]] for t in (m.get('toc') or []) if t and t[1]]
    if toc: toc_chunks[chunk(m['id'])][m['id']] = toc
    ed = m.get('edition_date') or ''
    rows.append({
      'id':m['id'],'d':des,'t':title,'ty':m['pub_type'] if m['pub_type']!='misc' else 'Other','b':BR.get(m['branch'],m['branch']),
      'st':'Current' if m['status']=='active' else 'Reference' if m['status']=='reference' else 'Superseded','co':COL.get(m['collection'],m['collection']),
      'dt':ed[:7] if ed else '', 'y':m.get('edition_year') or 0,'ch':m.get('change_level') or '',
      'tp':TOP.get(m['functional_category'],'Other'),'ec':(m.get('echelon') or '').title(),'pr':m.get('proponent') or '',
      'pg':m.get('page_count') or 0,'ps':files['pdf']['bytes'],'es':files['epub']['bytes'] if 'epub' in files else 0,
      'pu':(m.get('purpose') or '').strip(),'ds':(m.get('distribution_statement') or '').strip()[:400],
      'rf':refs,'ru':unheld[:60],'cb':cited,'nt':len(toc),'k':chunk(m['id']),'su':m['source_url'],**({'ad':m['fmv_added']} if m.get('fmv_added') else {})})
    tt = [t[1] for t in toc if t[0] <= 2 and not re.fullmatch(r'(chapter|appendix|section|part|annex)\s*[\w.-]*', t[1].strip(), re.I)]
    seen=set(); tt=[x for x in tt if not (x.lower() in seen or seen.add(x.lower()))]
    srch.append(' | '.join(tt)[:6000].lower())
def js(name, var, obj):
    with open(f'{out}/_ui/{name}','w',encoding='utf-8') as f: f.write(f'{var}=' + json.dumps(obj, ensure_ascii=False, separators=(",",":")) + ';\n')
js('data.js','window.FMV_DATA', rows)
js('search.js','window.FMV_SEARCH', srch)
for k,v in toc_chunks.items():
    with open(f'{out}/_ui/toc/{k:02d}.js','w',encoding='utf-8') as f: f.write('FMV_TOC(' + json.dumps(v, ensure_ascii=False, separators=(",",":")) + ');\n')
for f in sorted(os.listdir(f'{out}/_ui')): 
    p=f'{out}/_ui/{f}'; print(f, os.path.getsize(p) if os.path.isfile(p) else len(os.listdir(p)))
print('toc chunk total MB', sum(os.path.getsize(f'{out}/_ui/toc/'+x) for x in os.listdir(f'{out}/_ui/toc'))/1e6)
