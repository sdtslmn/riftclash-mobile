import re, sys
p='src/sim/defs.ts'
s=open(p).read()
for arg in sys.argv[1:]:
    unit, rest = arg.split(':', 1)
    for kind in ('unit', 'ship', 'plane', 'building'):
        key = f"  {unit}: {kind}({{"
        if key in s: break
    else: raise SystemExit(f'no {unit}')
    i=s.index(key); j=s.index("}),", i); block=s[i:j]
    for kv in rest.split(','):
        k,v=kv.split('=')
        block, n = re.subn(rf"\b{k}: [^,]+,", f"{k}: {v},", block, count=1)
        if n == 0: raise SystemExit(f'no {k} in {unit}')
    s=s[:i]+block+s[j:]
open(p,'w').write(s)
