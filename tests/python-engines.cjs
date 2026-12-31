const cp=require('node:child_process'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../mcp-server');
const python=process.platform==='win32'?'python':'python3';
const r=cp.spawnSync(python,['-c','import ast,sys; [ast.parse(open(f, encoding="utf-8").read(),filename=f) for f in sys.argv[1:]]',path.join(root,'smart-blur-engine.py'),path.join(root,'audio-sep-engine.py')],{encoding:'utf8'});
assert.equal(r.status,0,r.stderr||r.error?.message);
console.log('PASS Python syntax: smart blur and audio separation');
