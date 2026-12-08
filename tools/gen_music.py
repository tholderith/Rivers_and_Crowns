# Generate a music track with Google Lyria 3 through OpenRouter (key: OPENROUTER_API_KEY or ~/.openrouter_key).
# Usage: python3 tools/gen_music.py "<prompt>" out.mp3   (full song $0.08; clips: model google/lyria-3-clip-preview, $0.04)
import json, os, sys, base64, urllib.request, time
from pathlib import Path

def api_key():
    """OPENROUTER_API_KEY, else the first line of ~/.openrouter_key, else the network proxy's placeholder."""
    k = os.environ.get('OPENROUTER_API_KEY', '').strip()
    f = Path.home() / '.openrouter_key'
    if not k and f.exists():
        k = f.read_text(encoding='utf-8').strip().splitlines()[0].strip()
    return k or 'proxy-injected'

def gen(prompt, out, model='google/lyria-3-pro-preview'):
    body={"model":model,"modalities":["text","audio"],"audio":{"format":"mp3"},"stream":True,
          "messages":[{"role":"user","content":prompt}]}
    req=urllib.request.Request('https://openrouter.ai/api/v1/chat/completions',data=json.dumps(body).encode(),
        headers={'Authorization':'Bearer '+api_key(),'Content-Type':'application/json'})
    t=time.time(); chunks=[]; text=[]; usage=None; fmt=None
    with urllib.request.urlopen(req,timeout=600) as r:
        for line in r:
            line=line.decode().strip()
            if not line.startswith('data:'): continue
            data=line[5:].strip()
            if data=='[DONE]': break
            j=json.loads(data)
            if j.get('usage'): usage=j['usage']
            for c in j.get('choices',[]):
                d=c.get('delta',{})
                a=d.get('audio') or {}
                if a.get('data'): chunks.append(a['data'])
                if a.get('format'): fmt=a['format']
                if a.get('transcript'): text.append(a['transcript'])
                if d.get('content'): text.append(d['content'])
    raw=base64.b64decode(''.join(chunks)) if chunks else b''
    open(out,'wb').write(raw)
    return len(raw), round(time.time()-t), (usage or {}).get('cost'), fmt, ''.join(text)[:300]
if __name__=='__main__':
    print(gen(sys.argv[1], sys.argv[2]))
