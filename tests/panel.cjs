/* Integration test: CEP-only Node, jsdom, native Canvas, FFmpeg, real JSX in a simulated host.
   Use a clean temporary profile, never an installed extension or a user's Premiere project. */
const fs=require('node:fs'), path=require('node:path'), os=require('node:os'), vm=require('node:vm'),cp=require('node:child_process'),assert=require('node:assert/strict')
const {JSDOM}=require('jsdom'),{createCanvas,Image}=require('@napi-rs/canvas')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ML studio # ')), ext=path.resolve(__dirname,'../extension'),client=path.join(ext,'client')
const read=f=>fs.readFileSync(path.join(client,f),'utf8')
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
const calls=[],writes=[],errors=[]
const env={...process.env,APPDATA:dir,LOCALAPPDATA:dir,USERPROFILE:dir}
function items(a=[]){Object.defineProperty(a,'numItems',{get:()=>a.length});return a}
function bin(name){return {name,type:2,children:items(),createBin(n){let b=bin(n);this.children.push(b);return b}}}
function tracks(n){return Object.assign(Array.from({length:n},(_,i)=>({clips:items(),isLocked:()=>false,isMuted:()=>false,overwriteClip(item,t){writes.push([item.getMediaPath(),i,t.seconds]);return true}})),{numTracks:n})}
let position=1
const seq={name:'اختبار',sequenceID:'s01',videoTracks:tracks(4),audioTracks:tracks(3),end:254016000000*20,getPlayerPosition:()=>({seconds:position,ticks:String(position*254016000000)}),setPlayerPosition:t=>{position=Number(t)/254016000000},getSettings:()=>({videoFrameRate:{seconds:1/30}}),markers:{createMarker:t=>({start:t})},importMGT:f=>({name:path.basename(f)})}
const project={name:'Mock',path:path.join(dir,'test.prproj'),rootItem:bin('root'),activeSequence:seq,importFiles(paths,_,b){for(const f of paths)b.children.push({type:1,name:path.basename(f),getMediaPath:()=>f});return true}}
const host=vm.createContext({app:{project,enableQE(){}},qe:{project:{getVideoTransitionList:()=>['Cross Dissolve','Impact Blur To Color'],getVideoTransitionByName:n=>['Cross Dissolve','Impact Blur To Color'].includes(n)?{name:n}:null,getActiveSequence:()=>({})}},ProjectItemType:{BIN:2},Time:function(){this.seconds=0},File:function(f){f=String(f||"");this.exists=fs.existsSync(f);this.name=path.basename(f);this.fsName=f;this.parent={fsName:path.dirname(f)}}})
vm.runInContext(read('../host/premiere.jsx'),host)
const dom=new JSDOM(read('index.html'),{url:'https://panel.test/',runScripts:'outside-only',pretendToBeVisual:true}),w=dom.window,d=w.document,$=id=>d.getElementById(id)
let server
const mockOS={...os,homedir:()=>dir,tmpdir:()=>dir}
const http=require('http')
w.cep_node={require(n){if(n==='process')return {env,platform:process.platform};if(n==='os')return mockOS
 if(n==='http')return {...http,createServer:fn=>{server=http.createServer(fn);server.listen=function(port,addr,cb){return http.Server.prototype.listen.call(this,0,addr,cb)};return server}}
 return require(n)}}
w.__adobe_cep__={getHostEnvironment:()=>'{}',getSystemPath:()=>ext,evalScript(src,cb){
 calls.push(src);let raw=vm.runInContext(src,host);queueMicrotask(()=>cb(raw))}}
w.cep={fs:{showOpenDialogEx:()=>({data:[dir]})}}
w.confirm=()=>true;w.Image=Image;w.requestAnimationFrame=()=>1
w.addEventListener('error',ev=>errors.push(ev.error));process.on('unhandledRejection',e=>errors.push(e))
w.HTMLCanvasElement.prototype.getContext=function(){
 if(!this.native||this.width!==this.native.width||this.height!==this.native.height){
 this.native=createCanvas(this.width,this.height);let ctx=this.native.getContext('2d'),draw=ctx.drawImage.bind(ctx)
 ctx.drawImage=(img,...rest)=>draw(img.native||img,...rest)
 }
 return this.native.getContext('2d')
}
for(const file of ['lib/CSInterface.js','api-config.js','timing.js','graphics-engine.js','transitions-engine.js','classic.js','editorial.js','language.js','workspace.js'])w.eval(read(file))
const src=read('app.js').replace('  function makeVisualCard','  window.lib={getVideoThumbDataUrlAsync,insertUserLibItem,BUILTIN_BGS,renderBuiltinBgToTimeline,makeVisualCard};\n  function makeVisualCard')
.replace('    function loadImgFromSrc','    window.photo={PHOTO_TEMPLATES,addPhotoFromDiskPath,renderPhotoTemplateToTimeline};\n    function loadImgFromSrc')
.replace('    function getOpts()', '    window.like={getOpts,renderAndInsertLikeSub};\n    function getOpts()')
.replace('    async function alignSrtWithOriginalScript','    window.align=alignSrtWithOriginalScript;\n    async function alignSrtWithOriginalScript')
.replace(/\}\)\(\);\s*$/, 'window.test={getMogrtThumb,visibleSilences,downloadFile,searchStock,requireFfmpeg,runFfmpegSilenceDetect,runFfmpegWaveform,renderGraphicToTimeline,renderFastTransitionOverlay,applyHighlightsWithTemplate,executeBridgeAction,encodeFrames,parseSrt,fmtSrtTimeV47,ML_HIGHLIGHTS,evalPpro};})();')
w.eval(src)
function ff(...args){cp.execFileSync('ffmpeg',['-loglevel','error','-y',...args],{stdio:['ignore','pipe','pipe']})}
function probe(file){const v=JSON.parse(cp.execFileSync('ffprobe',['-v','error','-show_streams','-of','json',file])).streams[0];assert(+v.nb_frames>0);console.log(path.basename(file),v.codec_name,v.pix_fmt,v.width,v.height,v.nb_frames);return v}
async function run(){
await sleep(150)
assert.deepEqual(errors,[])
const t=w.test
assert(t);assert(server.listening)
const url='http://127.0.0.1:'+server.address().port
assert((await (await fetch(url+'/health')).json()).ok)
const invoke=(action,token='')=>fetch(url+'/api/execute',{method:'POST',headers:{'x-medialab-token':token},body:JSON.stringify({action})})
assert.equal((await invoke('get_timeline_info')).status,401)
const token=fs.readFileSync(path.join(dir,'MediaLab-Premiere-AI','bridge.token'),'utf8')
assert.equal((await (await invoke('get_timeline_info',token)).json()).data.sequenceName,seq.name)
console.log('PASS CEP-only Node, HTTP bridge, real JSX project info')
const opts={res:{W:320,H:180},fps:12,dur:2,raw:{text:'عنوان تجريبي',sub:'MediaLab'}}
const st=w.MLGraphics.styles[0]
const real=t.requireFfmpeg();console.log('ffmpeg',real)
let prev=env.PATH;env.PATH='';delete env.Path;delete env.FFMPEG_PATH
w.localStorage.setItem('medialab_ppro_settings',JSON.stringify({ffmpegPath:'bad-path'}))
assert.throws(t.requireFfmpeg,/FFmpeg/)
await assert.rejects(t.renderGraphicToTimeline(st.id,opts),/FFmpeg/)
assert(!$('btnAddGraphic').disabled)
fs.writeFileSync(path.join(dir,'MediaLab-Premiere-AI','runtime-paths.json'),'\uFEFF'+JSON.stringify({ffmpeg:real}))
assert.equal(t.requireFfmpeg(),real)
env.PATH=prev
w.localStorage.setItem('medialab_ppro_settings',JSON.stringify({ffmpegPath:'"'+path.dirname(real)+'"'}))
assert.equal(t.requireFfmpeg(),real)
console.log('PASS missing binary, retry, BOM runtime, quoted directory')
const jpg=path.join(dir,'صورة #1.png'),vid=path.join(dir,'فيديو.mp4'),wav=path.join(dir,'sound.wav')
const pic=createCanvas(320,180);pic.getContext('2d').fillRect(0,0,320,180);fs.writeFileSync(jpg,pic.toBuffer('image/png'))
let u=w.getImageDataUrlLocal(jpg);assert(u.startsWith('data:image/png'));assert.equal(w.getImageDataUrlLocal('absent'),'');assert(w.toFileUrl(jpg).includes('%23'))
pic.getContext('2d').clearRect(0,0,100,100);fs.writeFileSync(jpg,pic.toBuffer('image/png'));assert.notEqual(u,w.getImageDataUrlLocal(jpg))
ff('-f','lavfi','-i','testsrc2=size=320x180:duration=1','-c:v','libx264',vid)
ff('-f','lavfi','-i','sine=frequency=440:duration=1','-af','apad=pad_dur=1',wav)
const thumbs=await Promise.all([1,2,3].map(()=>w.lib.getVideoThumbDataUrlAsync(vid)))
assert(thumbs[0].startsWith('data:image/jpeg'));assert.equal(new Set(thumbs).size,1)
assert(w.lib.makeVisualCard({name:'صورة',path:jpg},0,()=>{}).querySelector('img').src.startsWith('data:'))
await w.lib.insertUserLibItem({path:jpg,name:'صورة',track:0});assert.equal(writes.at(-1)[1],0)
await w.photo.addPhotoFromDiskPath(jpg)
for(const bg of w.lib.BUILTIN_BGS)for(const time of [0,1,3])bg.draw(pic.getContext("2d"),320,180,time)
for(const tpl of w.photo.PHOTO_TEMPLATES){
 const photos=Array.from({length:tpl.maxP},()=>({img:pic,w:320,h:180}))
 for(const time of [0,.5,1]){const o=createCanvas(320,180);tpl.draw(o.getContext('2d'),320,180,photos,time,'فارس',tpl.maxP)}
}
console.log('PASS image library, changed image, photo, thumbnail, V1, templates',w.photo.PHOTO_TEMPLATES.length,'backgrounds',w.lib.BUILTIN_BGS.length)
const audio=await t.runFfmpegSilenceDetect(wav,-38,0.3)
assert(Math.abs(audio.silences[0].start-1)<0.01);assert.equal((await t.runFfmpegWaveform(wav,100)).length,100)
await assert.rejects(t.runFfmpegSilenceDetect(vid,-38,.3))
assert.equal(t.fmtSrtTimeV47(59.9999),'00:01:00,000')
const sample='1\n00:00:00,000 --> 00:00:02,000\nواحد اثنان ثلاثة أربعة'
$('numSrtWordsPerLine').value='2';$('chkSrtProgressive').checked=false
assert.equal(t.parseSrt(await w.align(sample,'')).length,2)
$('chkSrtProgressive').checked=true;assert.equal(t.parseSrt(await w.align(sample,'')).length,4)
console.log('PASS audio, no audio, silence, word counts and progressive SRT')
const cv=d.createElement('canvas');cv.width=320;cv.height=180
await assert.rejects(t.encodeFrames(real,path.join(dir,'bad.mov'),cv,12,4,true,()=>{throw Error('test draw failure')}),/draw failure/)
await assert.rejects(t.encodeFrames(path.join(dir,'missing'),path.join(dir,'absent.mov'),cv,12,4,true,()=>{}),/FFmpeg/)
assert(!fs.readdirSync(dir).some(x=>x.includes('.part')))
if(!process.env.QUICK){
 const G=w.MLGraphics,TR=w.MLTransitions
 const sources=Array.from({length:6},()=>({img:pic,w:320,h:180}))
 const jobs=[
   ...G.styles.map(x=>[true,(cv,i)=>G.render(cv,x,{text:'تجربة واقعية',sub:'صوت ١٢٣',position:'center'},i/12,G.defaultTiming(x.kind,1))]),
   ...G.backgrounds.map(x=>[false,(cv,i)=>x.draw(cv.getContext('2d'),320,180,i/12)]),
   ...G.photos.map(x=>[false,(cv,i)=>x.draw(cv.getContext('2d'),320,180,sources,i/11,'عنوان',x.maxP)]),
   ...G.likes.map(x=>[true,(cv,i)=>x.draw(cv.getContext('2d'),320,180,i/11,{name:'قناة',pos:'bottom-center',lang:'ar'})]),
   ...TR.styles.map(x=>[true,(cv,i)=>TR.render(cv,x,i===6?.5:i/11)])
 ]
 assert.equal(jobs.length,149)
 for(let k=0;k<jobs.length;k++){
   const [alpha,draw]=jobs[k]
   const target=path.join(dir,'test'+k+(alpha?'.mov':'.mp4'))
   await t.encodeFrames(real,target,cv,12,12,alpha,i=>{cv.getContext('2d').clearRect(0,0,320,180);draw(cv,i)})
   const line=cp.execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_name,nb_frames,pix_fmt','-of','json',target],{encoding:'utf8'})
   const stream=JSON.parse(line).streams[0]
   assert.equal(+stream.nb_frames,12)
   assert.equal(stream.codec_name,alpha?'prores':'h264')
   if(alpha)assert(stream.pix_fmt.includes('yuva'))
 }
 console.log('PASS 149 FFmpeg renders + ffprobe, 12 frames per style at 320x180')
}
const count=writes.length
const a=t.renderGraphicToTimeline(st.id,opts),b=t.renderGraphicToTimeline(st.id,opts)
assert.equal(a,b);assert($('btnAddGraphic').disabled)
const r=await a;assert.equal(writes.length,count+1);assert(!$('btnAddGraphic').disabled)
assert(probe(r.data.file).pix_fmt.includes('yuva'));assert.equal(+probe(r.data.file).nb_frames,24)
const drag=await t.renderGraphicToTimeline(st.id,{...opts,dragOnly:true});assert.equal(r.data.file,drag.data.file);assert(drag.data.dragOnly);assert.equal(writes.length,count+1)
const different=await t.renderGraphicToTimeline(st.id,{...opts,raw:{text:"نص مختلف"},dragOnly:true})
assert.notEqual(different.data.file,r.data.file)
const hashes=cp.execFileSync('ffmpeg',['-v','error','-i',r.data.file,'-f','framemd5','-'],{encoding:'utf8'}).split('\n').filter(x=>x.startsWith('0,')).map(x=>x.split(',').pop())
assert.equal(hashes.length,24)
assert.equal(hashes[10],hashes[12]);assert.notEqual(hashes[12],hashes[23])
const tr=await t.renderFastTransitionOverlay(w.MLTransitions.styles[0],{...opts,dur:.6})
probe(tr)
assert.equal(tr,await t.renderFastTransitionOverlay(w.MLTransitions.styles[0],{...opts,dur:.6}))
console.log('PASS encoder failure cleanup, duplicate render, drag, overlay')
$('gfxRes').innerHTML='<option>320x180</option>';$('gfxFps').value='24';$('gfxDur').value='2'
d.querySelector('[data-tab=gfx]').click()
const card=d.querySelector('#gfxGrid .gfx-card')
card.click();assert(!$('btnAddGraphic').disabled)
$('chkGfxInstantAdd').checked=true
const before=writes.length;card.click();$('btnAddGraphic').click();card.click()
for(let i=0;i<200&&$('btnAddGraphic').disabled;i++)await sleep(50)
assert.equal(writes.length,before+1)
t.ML_HIGHLIGHTS.push({text:'مثال',type:'numbers',start:2,end:4,enabled:true})
await t.applyHighlightsWithTemplate(st.id,1,{});assert.equal(writes.at(-1)[2],2)
probe(writes.at(-1)[0])
// End-to-end local proof -> mixed batch, without using the list first.
t.ML_HIGHLIGHTS.length=0
const script='# اليوم الأول\nوصل **الموج** إلى الشاطئ'
$('txtVoiceScript').value=script
$('txtSrtContent').value=await w.align("اليوم الأول وصل الموج إلى الشاطئ".split(" ").map((word,j)=>({word,start:1.18+j*.4,end:1.48+j*.4})),script)
$('btnProofreadOffline').click()
assert(!$('txtSrtContent').value.includes('*'))
$('numHlTrack').value='0';$('numHeadTrack').value='1'
$('selHighlightStyle').value='edit-lower-6';$('selHeadingStyle').value='edit-title-3'
const countBatch=writes.length
await $('batchFromProof').onclick()
const batch=writes.slice(countBatch)
assert.deepEqual(batch.map(x=>[x[1],x[2]]),[[1,1.18],[0,2.38]])
assert(batch[0][0].includes('edit-title-3'));assert(batch[1][0].includes('edit-lower-6'))
assert.equal(+probe(batch[0][0]).nb_frames,96);assert.equal(+probe(batch[1][0]).nb_frames,60)
$('selHeadingMixMode').value='custom'
for(const x of d.querySelectorAll('#headCustomPoolBox input'))x.checked=x.value==='edit-title-8'
$('selHlMixMode').value='automix'
await $('btnApplyHighlights').onclick()
assert(writes.at(-2)[0].includes('edit-title-8'))
assert(writes.at(-1)[0].includes('edit-lower-'))
seq.videoTracks[1].isLocked=()=>true
await assert.rejects(t.applyHighlightsWithTemplate(st.id,0),/Locked|مقفول/)
seq.videoTracks[1].isLocked=()=>false
assert.equal(writes.length,countBatch+4)
$('selHeadingMixMode').value=$('selHlMixMode').value='single'
$('txtVoiceScript').value='';$('txtVoiceScript').dispatchEvent(new w.Event('input'))
console.log('PASS proof -> title V2 + caption V1, fixed, custom and shuffled styles, locked track preflight')
if(!process.env.QUICK){
 $('numBgDur').value='2';$('numLikeSubDur').value='2';$('numPhotoDur').value='2'
 await w.lib.renderBuiltinBgToTimeline(w.lib.BUILTIN_BGS[0]);assert.equal(probe(writes.at(-1)[0]).codec_name,'h264')
 await w.photo.renderPhotoTemplateToTimeline();assert(writes.at(-1)[0].includes('PhotoTemplates'));probe(writes.at(-1)[0])
 await w.like.renderAndInsertLikeSub();assert(writes.at(-1)[0].includes('LikeSubscribe'));assert(probe(writes.at(-1)[0]).pix_fmt.includes('yuva'))
}

const cut=t.visibleSilences({inPointSec:5,startSec:12,endSec:15},[{start:0,end:2},{start:4,end:6},{start:7,end:15}])
assert.equal(JSON.stringify(cut.map(x=>[x.start,x.end])), '[[12,13],[14,15]]')
let removed=0
const fakeClip={name:"clip",start:{seconds:0},end:{seconds:1},inPoint:{seconds:0},outPoint:{seconds:1},isSelected:()=>true,projectItem:{getMediaPath:()=>vid},remove:()=>removed++}
seq.videoTracks[0].clips.push(fakeClip)
assert((await t.evalPpro("MediaLabPPRO.getFirstMediaPathForSilence()")).data.mediaPath===vid)
const frame=await t.executeBridgeAction('capture_timeline_frame',{timeSec:0.2,width:320},true)
assert(frame.ok && frame.data.imageBase64.startsWith('/9j/'))
const board=await t.executeBridgeAction('capture_storyboard_frames',{startSec:0.05,endSec:0.85,count:3},true)
assert.equal(board.data.count,3)
assert(!(await t.executeBridgeAction('cut_time_ranges',{ranges:[{start:0.3,end:0.6}]},true)).ok)
assert.equal(removed,0)
assert((await t.executeBridgeAction('set_playhead',{timeSec:3},true)).ok);assert.equal(position,3)
assert((await t.executeBridgeAction('set_clip_enabled',{trackIndex:0,clipIndex:0,disabled:true},true)).ok);assert(fakeClip.disabled)
assert((await t.evalPpro('MediaLabPPRO.checkTransitions("Impact Blur To Color|Missing")')).data.available.length===1)
assert($('transAvail').textContent.includes('1 / 16'),$('transAvail').textContent)
for(const track of seq.videoTracks)track.isLocked=()=>true
assert(!(await t.executeBridgeAction('import_media',{filePath:jpg,trackIndex:0},true)).ok)
for(const track of seq.videoTracks)track.isLocked=()=>false
console.log('PASS clip limits, unsplit clip protected, locked tracks, frame capture, storyboard, FilmImpact')
const kf=[]
const prop=(displayName,value)=>({displayName,getValue:()=>value,setTimeVarying(){},addKey(){},setValueAtKey:(time,x)=>kf.push([time,x])})
fakeClip.components=items([{displayName:'Motion',properties:items([prop('Scale',100),prop('Position',[.5,.5])])}])
assert((await t.executeBridgeAction('add_smart_zoom',{trackIndex:0,timeSec:0,durationSec:.6,scale:125},true)).ok)
assert(kf.some(x=>x[1]===125))
let applied=0
host.qe.project.getVideoEffectByName=name=>({name})
host.qe.project.getActiveSequence=()=>({getVideoTrackAt:()=>({numItems:1,getItemAt:()=>({type:"Clip",addVideoEffect(){applied++}})})})
assert((await t.executeBridgeAction('apply_effect',{effectName:'Gaussian Blur'},true)).ok);assert.equal(applied,1)
const mogrt=path.join(dir,'fixture.mogrt')
fs.writeFileSync(mogrt,'incomplete')
assert.equal(t.getMogrtThumb(mogrt).kind,'none')
assert((await t.evalPpro('MediaLabPPRO.insertMogrt('+JSON.stringify(mogrt)+',0)')).ok)
project.activeSequence=null
for(const method of Object.keys(host.MediaLabPPRO)){
 const response=JSON.parse(host.MediaLabPPRO[method]())
 assert(typeof response.ok==='boolean',method)
}
project.activeSequence=seq
console.log('PASS simulated zoom keyframes, selected effect, MOGRT fallback and no-sequence host responses',Object.keys(host.MediaLabPPRO).length)
const urls=[]
w.fetch=async(url,init)=>{
 urls.push(url)
 if(url.includes('bad-test-key'))return {ok:false,status:403,json:async()=>({error:{message:'invalid'}})}
 if(url.includes('pixabay'))return {ok:true,json:async()=>({hits:[{tags:'Test',previewURL:'thumb.jpg',largeImageURL:'asset.jpg'}]})}
 if(url.includes('giphy'))return {ok:true,json:async()=>({data:[{title:'Test',images:{fixed_width_small:{url:'test.gif'},original:{url:'test.gif'}}}]})}
 return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:'OK'}]}}],choices:[{message:{content:'OK'}}]})}
}
$('btnOpenSettings').click();$('keyGemini').value='good-test-key\nbad-test-key'
$('keyPixabay').value='test-pixabay';$('keyGiphy').value='test-giphy';$('keyGroq').value='test-groq-value'
$('btnTestEncoder').click();assert($('encoderResult').textContent.includes(real))
$('btnSaveSettings').click();$('btnTestAllApiKeys').click();await sleep(80)
assert($('apiKeysTestResult').textContent.includes('❌ Gemini Key #2'))
assert(urls.some(x=>x.includes('bad-test-key')))
$('stockQuery').value='sun';$('selStockType').value='pix_photos';await t.searchStock(false);await t.searchStock(true)
assert.equal($('stockResults').querySelectorAll('.media-item').length,2);assert(urls.at(-1).includes('page=2'))
$('selStockType').value='gifs';await t.searchStock(false);await t.searchStock(true);assert(urls.at(-1).includes('offset=24'))
$('txtSrtContent').value=sample;$('btnProofreadOffline').click();$('btnExtractHighlights').click()
assert($('hlList').querySelector('input'))
const oldfetch=w.fetch
const longfile=path.join(dir,'long.wav')
ff('-f','lavfi','-i','anullsrc=r=16000:cl=mono:d=305',longfile)
let sends=0
w.fetch=async(url,opts)=>{
 if(url.includes('audio/transcriptions')){
  const form=opts.body
  assert.equal(form.get('response_format'),'verbose_json')
  assert.equal(form.getAll('timestamp_granularities[]').join(','),'word,segment')
  assert(form.get('file').size<10e6)
  const j=sends++
  if(j===0)await sleep(35)
  return {ok:true,json:async()=>j===0?{text:"هاذا طول ١٢ متر",segments:[{start:.125,end:1.4,text:'هاذا طول ١٢ متر'}],words:[{word:"هاذا",start:.125,end:.4},{word:"طول",start:.502,end:.7},{word:"١٢",start:.813,end:1.1},{word:"متر",start:1.18,end:1.4}]}:{text:'في مصر الآن',words:[{word:'في',start:.5,end:.65},{word:'الآن',start:1,end:1.2}],segments:[{start:.5,end:1.2,text:'في مصر الآن'}]}}
 }
 if(url.includes('chat/completions'))return {ok:true,json:async()=>({choices:[{message:{content:'["هذا","طول","٥٥","متر","في","مصر","الآن"]'}}]})}
 return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:JSON.stringify([{text:'١٢ متر',type:'measurements',start:900},{text:'غير موجود',type:'people',start:2}])}]}}]})}
}
$('selVoiceEngine').value='groq-whisper'
$('numSrtWordsPerLine').value='5'
$('chkSrtProgressive').checked=true
Object.defineProperty($('inpVoiceFile'),'files',{value:[{path:longfile}]})
await $('btnTranscribeVoice').onclick()
assert.equal(sends,2)
const parse=()=>t.parseSrt($('txtSrtContent').value)
let res=parse()
assert.equal(res.length,7);assert.equal(res[0].text,'هذا')
assert(res[2].text.endsWith('١٢'));assert.equal(res[2].start,.813)
assert(res[4].start>300&&res[4].start<301)
assert(res[5].text.endsWith('مصر'));assert(res[6].text.endsWith('الآن'))
$('btnUndoProof').click();assert.equal(parse()[0].text,'هاذا')
$('btnProofreadOffline').click();assert.equal(parse()[0].text,'هذا')
$('chkSrtProgressive').checked=false;$('btnSrtRegroup').click()
assert.equal(parse().length,2)
$('btnExtractHighlights').click()
assert.equal(+$('hlList').querySelector('input[type=number]').value,.813)
await $('btnExtractHighlightsAi').onclick()
assert.equal($('hlList').querySelectorAll('input[type=number]').length,1)
assert.equal(+$('hlList').querySelector('input[type=number]').value,.813)
$('chkSrtProgressive').checked=true;$('btnSrtRegroup').click()
assert.deepEqual(parse().map(w=>w.start),res.map(w=>w.start))
$('numSrtShiftSec').value='.017';$('btnSrtApplyShift').click();assert.equal(parse()[2].start,.83)
assert.equal(+$('hlList').querySelector('input[type=number]').value,.83)
w.fetch=oldfetch
$('chkAutoProofreadAfterSrt').checked=false
await $('btnTranscribeVoice').onclick();assert.equal(sends,2)
assert.equal(parse()[2].start,.813)
console.log('PASS real 305s audio prep, mock Groq ordered chunks + missing word, numeric guard, undo, precise AI + local highlights, shift and regroup')
const input=$('inpUploadHighlights')
Object.defineProperty(input,'files',{value:[new w.File(['[{"text":"تجربة ملف","start":1}]'],'highlights.json')]})
input.dispatchEvent(new w.Event('change'));await sleep(120)
assert.equal($('hlList').querySelector('input[type=text]').value,'تجربة ملف')
const fileserver=http.createServer((req,res)=>{if(req.url==='/redirect'){res.writeHead(302,{location:'/pic'});res.end()}else res.end(fs.readFileSync(jpg))})
await new Promise(r=>fileserver.listen(0,'127.0.0.1',r))
try{
 const download=path.join(dir,'download.png')
 await t.downloadFile('http://127.0.0.1:'+fileserver.address().port+'/redirect',download)
 assert(fs.readFileSync(download).equals(fs.readFileSync(jpg)))
}finally{fileserver.close()}
console.log('PASS mock API key isolation, stock pagination, local download, offline SRT and uploaded highlight refresh')
assert.deepEqual(errors,[]);console.log('PASS panel renders, simulated timeline writes',writes.length)
}
run().catch(e=>{console.error(e,errors);process.exitCode=1}).finally(()=>{if(server)server.close();dom.window.close();fs.rmSync(dir,{recursive:true,force:true})})
