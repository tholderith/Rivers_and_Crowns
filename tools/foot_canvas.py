#!/usr/bin/env python3
"""Cut a Studio line-up into single people, ready for the next edit (see tools/foot_README.md).

    python tools/foot_canvas.py FOLDER split LINEUP VIEW PERSON...   # people left to right
    python tools/foot_canvas.py FOLDER three PICTURE PERSON VIEW     # a picture of one person

LINEUP and PICTURE are a file or part of a Studio file name. Writes FOLDER/<person>-<view>.png (448x768 on parchment)
and FOLDER/<person>-<view>x3.png, the same person three times in a row. Needs Pillow, numpy and scipy.
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as nd
sys.path.insert(0, str(Path(__file__).resolve().parent))
from cut_sprites import background_mask
W=Path(sys.argv.pop(1))
STUDIO=Path.home()/'Pictures/Osprey Studio'
BG=(230,214,180)
def find(p):
    if Path(p).exists(): return Path(p)
    hits=sorted(STUDIO.glob(f'*{p}*.png'))
    if not hits: raise SystemExit('no picture '+p)
    return hits[-1]
def figures(im,n):
    a=np.array(im.convert('RGBA')); bg=background_mask(a,30)
    lab,k=nd.label(nd.binary_dilation(~bg,iterations=4)); sz=nd.sum(~bg,lab,range(1,k+1))
    ids=sorted(1+np.argsort(-sz)[:n]); out=[]
    for i in ids:
        m=(lab==i); ys,xs=np.nonzero(m&~bg); out.append((xs.min(),ys.min(),xs.max()+1,ys.max()+1,nd.binary_dilation(lab==i,iterations=3)))
    return a,sorted(out,key=lambda o:o[0])
def main():
    cmd=sys.argv[1]
    if cmd=='split': p,view,who=find(sys.argv[2]),sys.argv[3],sys.argv[4:]
    else: p,view,who=find(sys.argv[2]),sys.argv[4],[sys.argv[3]]
    im=Image.open(p).convert('RGB'); a,figs=figures(im,len(who))
    if len(figs)!=len(who): raise SystemExit(f'found {len(figs)} figures')
    for w,(x0,y0,x1,y1,m) in zip(who,figs):
        cut=Image.fromarray(np.where(m[...,None],a[...,:3],np.array(BG,np.uint8)).astype(np.uint8)).crop((x0-2,y0-2,x1+2,y1+2))
        k=min(1.0,400/cut.width)*1.0; k=min(k,560/cut.height) if cut.height*k>560 else k
        if k<1: cut=cut.resize((round(cut.width*k),round(cut.height*k)),Image.LANCZOS)
        t=Image.new('RGB',(448,768),BG); t.paste(cut,((448-cut.width)//2,650-cut.height)); t.save(W/f'{w}-{view}.png')
        c=Image.new('RGB',(1344,768),BG); [c.paste(t,(i*448,0)) for i in range(3)]; c.save(W/f'{w}-{view}x3.png')
        print(w,view,cut.size,round(k,2))

if __name__ == '__main__':
    main()
