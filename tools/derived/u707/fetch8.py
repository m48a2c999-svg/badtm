import subprocess,pickle,gzip,json,re
S='/tmp/claude-0/-home-claude/d855b01c-4d65-5c73-a219-ae59fd128dc1/scratchpad'
br=[b.strip() for b in subprocess.run(['git','-C','/home/claude/badtm','branch','-r'],capture_output=True,text=True).stdout.split('\n') if re.match(r'origin/res8-\d+$',b.strip())]
out={}
for b in br:
    for f in subprocess.run(['git','-C','/home/claude/badtm','ls-tree','-r','--name-only',b],capture_output=True,text=True).stdout.split():
        m=re.match(r'res/sb10/(.+)_(SC@c|PKS@c)\.pkl\.gz$',f)
        if not m: continue
        R=pickle.loads(gzip.decompress(subprocess.run(['git','-C','/home/claude/badtm','show',f'{b}:{f}'],capture_output=True).stdout))
        out[f'{m.group(1)}|{m.group(2)}']={k:R[k] for k in ('EUI','peak_kW','UDI','PMV_ok','area')}
have=json.load(open(S+'/u707/cp257_have.json'))
ver=json.load(open(S+'/cp257_verify.json'))
for b,t in ver:
    k=f'{b}|{t}'
    if k in out: print('verify',k, have[k]['EUI'], out[k]['EUI'], abs(have[k]['EUI']-out[k]['EUI'])<1e-6, have[k]['peak_kW'], out[k]['peak_kW'])
new={k:v for k,v in out.items() if k not in have}
json.dump(new,open(S+'/u707/cp257_res8.json','w'))
print(len(br),'branches', len(out),'results', len(new),'new')
