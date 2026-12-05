#!/usr/bin/env python3
# Preserve enclosed yellow pixels in the original star glyphs, while keying
# only the surrounding yellow. No synthetic star art is substituted.
from PIL import Image
from pathlib import Path
from collections import deque
import argparse
parser=argparse.ArgumentParser();parser.add_argument('--assets',type=Path,required=True);args=parser.parse_args();root=args.assets
raw=Image.open(root/'tilemap.png').convert('RGB')
a=Image.open(root/'tilemap-alpha.png').convert('RGBA')
for box in [(i%14*33,i//14*30,i%14*33+33,i//14*30+30) for i in range(87,95)]+[(10,434,30,448)]:
 x,y,r,b=box; w,h=r-x,b-y
 key=lambda u,v:raw.getpixel((x+u,y+v))[0]>245 and raw.getpixel((x+u,y+v))[1]>245 and raw.getpixel((x+u,y+v))[2]<12
 q=deque((u,v) for u in range(w) for v in range(h) if (u in (0,w-1) or v in (0,h-1)) and key(u,v)); seen=set(q)
 while q:
  u,v=q.popleft()
  for i,j in [(u+1,v),(u-1,v),(u,v+1),(u,v-1)]:
   if 0<=i<w and 0<=j<h and (i,j) not in seen and key(i,j):seen.add((i,j));q.append((i,j))
 for u in range(w):
  for v in range(h):
   if key(u,v) and (u,v) not in seen:a.putpixel((x+u,y+v),(*raw.getpixel((x+u,y+v)),255))
a.save(root/'stars.png')
