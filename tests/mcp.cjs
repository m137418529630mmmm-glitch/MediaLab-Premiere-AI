// Exercise all registered MCP routes against an isolated, local stub Premiere bridge.
const {Client}=require('@modelcontextprotocol/sdk/client/index.js')
const {StdioClientTransport}=require('@modelcontextprotocol/sdk/client/stdio.js')
const fs=require('fs'),path=require('path'),http=require('http'),assert=require('assert/strict')
const dir=fs.mkdtempSync(path.join(__dirname,'temp-'))
const actions=new Set()
const stub=http.createServer((req,res)=>{
 let body='';req.setEncoding('utf8');req.on('data',s=>body+=s)
 req.on('end',()=>{const {action}=JSON.parse(body);actions.add(action)
 res.setHeader('Content-Type','application/json')
 res.end(JSON.stringify({ok:true,data:{action}}))})
})
function sample(s){
 if('default' in s)return s.default
 if(s.enum)return s.enum[0]
 if(s.type==='array')return [sample(s.items)]
 if(s.type==='object')return Object.fromEntries((s.required||[]).map(k=>[k,sample(s.properties[k])]))
 if(s.type==='string')return 'Example'
 if(s.type==='boolean')return true
 return Math.max(1,s.minimum||0)
}
async function test(){
 fs.cpSync(path.resolve(__dirname,'../mcp-server'),dir,{recursive:true,filter:f=>path.basename(f)!=='node_modules'})
 await new Promise(resolve=>stub.listen(0,'127.0.0.1',resolve))
 const cli=new Client({name:'local-test',version:'1.0'})
 try{
 await cli.connect(new StdioClientTransport({command:process.execPath,args:[path.join(dir,'server.mjs'),'--stdio'],env:{APPDATA:dir,MEDIALAB_BRIDGE_URL:'http://127.0.0.1:'+stub.address().port+'/api/execute'}}))
 const {tools}=await cli.listTools()
 for(const t of tools){
 const res=await cli.callTool({name:t.name,arguments:sample(t.inputSchema)})
 assert(!res.isError && res.content.length,t.name+JSON.stringify(res.content).slice(0,400))
 assert(!res.content[0].text.includes('"ok": false'),t.name)
 }
 const client=fs.readFileSync(path.resolve(__dirname,'../extension/client/app.js'),'utf8')
 for(const action of actions)assert(client.includes('case "'+action+'"'),action)
 assert.equal(actions.size,tools.length-2)
 console.log('PASS MCP',tools.length,'tools,',actions.size,'panel actions')
 }finally{await cli.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{stub.close();fs.rmSync(dir,{recursive:true,force:true})})
