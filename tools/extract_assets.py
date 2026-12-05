#!/usr/bin/env python3
"""Extract exact resource payloads from the supplied v1.4.1 installer, without executing it."""
from collections import deque
import argparse, hashlib, io, pathlib, struct as s, zlib
from PIL import Image
from installer import DEFAULT_INSTALLER, ensure_installer
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('installer',nargs='?',type=pathlib.Path,default=DEFAULT_INSTALLER);parser.add_argument('--out',type=pathlib.Path,default=pathlib.Path(__file__).resolve().parents[1]/'.cache'/'extracted');parser.add_argument('--offline',action='store_true');args=parser.parse_args()
try: installer=ensure_installer(args.installer,args.offline)
except (OSError,ValueError) as exc: parser.exit(1,f'Installer: {exc}\n')
raw=installer.read_bytes();out=args.out;out.mkdir(parents=True,exist_ok=True)
print('Installer SHA-256:',hashlib.sha256(raw).hexdigest())
b=zlib.decompress(raw[0x18313:]);assert b[:2]==b'MZ' and len(b)==2756608,'Not the expected Frozen Fruits v1.4.1 installer'
base=0x17000;rva=0x1e000

def u16(p):return s.unpack_from('<H',b,p)[0]
def name(v):
    if v>>31:
        p=base+(v&0x7fffffff);return b[p+2:p+2+2*u16(p)].decode('utf-16le')
    return str(v)
icons={};icon_groups=[]
def walk(off,keys=()):
    p=base+off
    for i in range(u16(p+12)+u16(p+14)):
        n,v=s.unpack_from('<II',b,p+16+i*8);k=keys+(name(n),)
        if v>>31:walk(v&0x7fffffff,k);continue
        a,l=s.unpack_from('<II',b,base+v);data=b[base+a-rva:base+a-rva+l];t,n=k[:2];path=out/n.lower()
        if t=='2':
            hdr,w,h,planes,bpp,comp,sz,x,y,cl,imp=s.unpack_from('<IiiHHIIiiII',data)
            off=14+hdr+(cl or ((1<<bpp) if bpp<=8 else 0))*4+(12 if comp==3 and hdr==40 else 0)
            bmp=b'BM'+s.pack('<IHHI',len(data)+14,0,0,off)+data
            Image.open(io.BytesIO(bmp)).convert('RGB').save(path.with_suffix('.png'))
        elif t=='3':
            icons[n]=data
        elif t=='14':
            icon_groups.append(data)
        elif t in ('LVL','WAV','MIDI'):
            path.with_suffix({'LVL':'.bin','WAV':'.wav','MIDI':'.mid'}[t]).write_bytes(data)
walk(0)
assert icon_groups,'Missing icon group resource'
grp=icon_groups[0];_,typ,count=s.unpack_from('<HHH',grp,0);assert typ==1 and count>=1
w,h,colors,resv,planes,bpp,_,iid=s.unpack_from('<BBBBHHIH',grp,6)
icon=icons[str(iid)]
ico=s.pack('<HHH',0,1,1)+s.pack('<BBBBHHII',w,h,colors,resv,planes,bpp,len(icon),22)+icon
Image.open(io.BytesIO(ico)).convert('RGBA').save(out/'favicon.png')
# Key #FFFF00 transparency on the tilemap, preserving enclosed yellow pixels in stars and solid yellow tiles.
im=Image.open(out/'tilemap.png').convert('RGB');rgba=im.convert('RGBA')
key=lambda p:p[0]>245 and p[1]>245 and p[2]<12
rgba.putdata([(r,g,b,0 if key((r,g,b)) else 255) for r,g,b in im.getdata()])
boxes=[(i%14*33,i//14*30,i%14*33+33,i//14*30+30) for i in (*range(87,95),15,21,28,81,101,*range(104,111))]+[(10,434,30,448)]
for x,y,r,b in boxes:
 w,h=r-x,b-y
 q=deque((u,v) for u in range(w) for v in range(h) if (u in (0,w-1) or v in (0,h-1)) and key(im.getpixel((x+u,y+v))));seen=set(q)
 while q:
  u,v=q.popleft()
  for i,j in ((u+1,v),(u-1,v),(u,v+1),(u,v-1)):
   if 0<=i<w and 0<=j<h and (i,j) not in seen and key(im.getpixel((x+i,y+j))):seen.add((i,j));q.append((i,j))
 for u in range(w):
  for v in range(h):
   if (u,v) not in seen and key(im.getpixel((x+u,y+v))):rgba.putpixel((x+u,y+v),(*im.getpixel((x+u,y+v)),255))
rgba.save(out/'tilemap.png')
assert (out/'levels.bin').stat().st_size==39*481
print('Extracted original graphics, 39 maps, sound effects and MIDI tracks to',out)
