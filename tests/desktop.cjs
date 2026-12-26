// Mock Electron lifecycle + IPC, deploy the actual package twice in a throwaway profile.
const fs=require('fs'),vm=require('vm'),path=require('path'),os=require('os'),assert=require('assert/strict')
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'ml-app-')),root=path.resolve(__dirname,'..')
const handlers={},app={isPackaged:false,whenReady:()=>new Promise(()=>{}),getVersion:()=>'1.0.23',getPath:()=>tmp,on(){}}
const electron={app,ipcMain:{handle:(name,fn)=>handlers[name]=fn}}
const ctx=vm.createContext({require:k=>k==='electron'?electron:k==='electron-updater'?{autoUpdater:{}}:require(k),process:{platform:'linux',env:{APPDATA:tmp,LOCALAPPDATA:tmp}},__dirname:path.join(root,'desktop-app'),console,Buffer,setTimeout})
vm.runInContext(fs.readFileSync(path.join(root,'desktop-app/main.js'),'utf8'),ctx)
async function run(){
 const status=handlers['get-status'],install=handlers['install-extension']
 assert(!(await status()).extInstalled)
 assert((await install()).ok)
 const state=await status();assert(state.extInstalled)
 const oldDir=process.env.ML_PREVIOUS
 if(oldDir){
   fs.cpSync(path.resolve(oldDir),state.extensionDest,{recursive:true,force:true})
 }else{
   const manifest=path.join(state.extensionDest,'CSXS','manifest.xml')
   fs.writeFileSync(manifest,fs.readFileSync(manifest,'utf8').replace('1.0.23','1.46.0').replace('1.0.23','1.0.0'))
   const html=path.join(state.extensionDest,'client','index.html')
   fs.writeFileSync(html,'<header>MediaLab v1.0.4</header>')
 }
 assert.equal((await status()).installedVersion,'1.0.4')
 const config=path.join(state.extensionDest,'client','api-config.js')
 fs.writeFileSync(config,'// test config')
 assert((await install()).ok);assert.equal(fs.readFileSync(config,'utf8'),'// test config')
 assert.equal((await status()).installedVersion,'1.0.23')
 const patch=handlers['quick-update-extension']
 ctx.fetch=async()=>({ok:true,json:async()=>({tag_name:'v1.0.23'})})
 assert(!(await patch()).ok)
 const p=await ctx.resolveSmartTools()
 assert.throws(()=>ctx.deployPanel(p,p.extensionSrc,"1.0.24"),/version/)
 assert.equal(fs.readFileSync(config,'utf8'),'// test config')
 ctx.fetch=async url=>url.includes('api.github')?{ok:true,json:async()=>({tag_name:'v1.0.24',assets:[{name:'extension-patch.zip',digest:'sha256:'+'0'.repeat(64),browser_download_url:"https://github.com/m137418529630mmmm-glitch/MediaLab-Premiere-AI/releases/download/v1.0.24/extension-patch.zip"}]})}:{ok:true,arrayBuffer:async()=>new Uint8Array([0,1,2]).buffer}
 assert((await patch()).error.includes("غير مطابق"))
 assert.equal(fs.readFileSync(config,'utf8'),'// test config')
 assert.equal((await status()).installedVersion,'1.0.23')
 console.log("PASS 1.0.4 -> 1.0.23, same release, version mismatch and damaged patch")
 const bad=path.join(tmp,'invalid');fs.mkdirSync(bad)
 assert.throws(()=>ctx.deployPanel({...state,bridgeDataDir:tmp},bad),/Incomplete/)
 assert.equal(fs.readFileSync(config,'utf8'),'// test config')
 assert.equal(fs.readFileSync(path.join(state.extensionDest,'mcp-path.txt'),'utf8'),state.serverMjs)
 console.log('PASS Electron simulated install, upgrade, settings retention and incomplete package')
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>fs.rmSync(tmp,{recursive:true,force:true}))
