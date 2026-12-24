const {Linter}=require('eslint'),fs=require('fs'),path=require('path'),assert=require('assert/strict')
process.chdir(path.resolve(__dirname,'..'))
const files=['desktop-app','extension/client','extension/client/lib','extension/host','mcp-server'].flatMap(dir=>fs.readdirSync(dir).filter(n=>/\.(mjs|js|jsx)$/.test(n)).map(n=>dir+'/'+n))
for(const file of files){
 const src=fs.readFileSync(file,'utf8')
 const globals=Object.fromEntries((file.endsWith('jsx')?'app qe ProjectItemType Time File':'MLGraphics MLTransitions MLTiming').split(' ').map(n=>[n,'readonly']))
 const opts={parserOptions:{ecmaVersion:file.endsWith('jsx')?3:2022,sourceType:file.endsWith('mjs')?'module':'script'},env:{browser:true,node:true,es2022:true},globals,rules:Object.fromEntries('no-undef no-redeclare no-unreachable no-const-assign no-func-assign no-dupe-keys no-dupe-args no-duplicate-case valid-typeof no-unsafe-finally no-cond-assign no-unexpected-multiline no-self-assign'.split(' ').map(k=>[k,2]))}
 const errs=new Linter().verify(src,opts)
 assert.deepEqual(errs.map(e=>file+' '+e.line+' '+e.message),[])
}
const panel=fs.readFileSync('extension/client/app.js','utf8'),host=fs.readFileSync('extension/host/premiere.jsx','utf8')
const names=new Set([...panel.matchAll(/MediaLabPPRO\.(\w+)\(/g)].map(m=>m[1]))
for(let n of names)assert(host.includes(n+': '+n),n)
console.log('PASS',files.length,'JS/JSX files and',names.size,'JSX bindings')
