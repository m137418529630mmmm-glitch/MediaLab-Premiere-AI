const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs'),os=require('node:os'),cp=require('node:child_process')
require('../extension/client/timing.js')
const m=globalThis.MLTiming
const sample='اليوم الأول هاذا هاذا أكثر من ١٢ متر في القاهرة بسعر ٣٠ دولار مع الدكتور أحمد منصور الخطر الحقيقي'
const list=sample.split(' ').map((word,i)=>({word,start:1.113+i*.219+(i>=8?1:0),end:1.29+i*.219+(i>=8?1:0)}))
const words=m.normalize(list),aligned=m.align(words,'اليوم الأول هذا هذا أكثر من ١٢ متر في القاهرة')
assert.equal(aligned[2].word,'هذا')
assert.equal(aligned[3].word,'هذا')
assert.deepEqual(words.map(x=>x.start),aligned.map(x=>x.start))
assert(!m.safeEdit("١٢","١٣"));assert(!m.safeEdit("القاهرة","الرياض"));assert(!m.safeEdit("هذا","هذا كتاب"));assert(m.safeEdit("اول","أول"))
const rows=m.cues(m.group(words,5,true))
assert.equal(rows.length,list.length)
assert(rows.every((x,i)=>x.start===words[i].start&&x.start<x.end&&(!i||rows[i-1].end<=x.start)))
assert(rows[7].end<rows[8].start-.5)
assert.deepEqual(m.unpack(rows).words.map(w=>w.word),sample.split(' '))
assert.equal(m.locate(words,'١٢ متر',104),6);assert.equal(m.locate(words,'العبارة المخترعة',1),-1)
const cats='numbers prices measurements people places_brands key_concept section_heading'.split(' ')
const hits=m.highlights(words,cats,4)
assert.equal(hits.map(x=>x.type).join(' '),'section_heading measurements places_brands prices people key_concept')
assert.equal(hits[1].start,words[6].start)
assert.equal(m.highlights(words,['prices'],4).length,1)
assert.equal(m.highlights(m.normalize([{word:'١٥٠',start:1,end:1.18}]),['numbers'],4)[0].text,'١٥٠')
const quick=m.sequence([{text:'a',start:1},{text:'b',start:1.12},{text:'c',start:1.3}],4)
assert.equal(quick[0].end,1.12);assert.equal(quick[1].end,1.3)
const start=performance.now()
const many=m.normalize(Array.from({length:10000},(_,i)=>({word:words[i%words.length].word,start:i*.25,end:i*.25+.2})))
const long=m.group(m.align(many,many.map(w=>w.word).join(' ')),5,true)
assert.equal(m.cues(long).length,10000)
console.log('PASS 10k words, alignment + progressive grouping (ms)',Math.round(performance.now()-start),'seven categories, repeated speech, gaps, edit guards')
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ml-whisper-'))
try{
 const script=path.join(dir,'whisper-transcribe.mjs'),voice=path.join(dir,'نص.wav')
 fs.copyFileSync(path.resolve(__dirname,'../mcp-server/whisper-transcribe.mjs'),script)
 const lib=path.join(dir,'node_modules/@xenova/transformers')
 fs.mkdirSync(lib,{recursive:true})
 fs.writeFileSync(path.join(lib,'package.json'),JSON.stringify({type:'module',main:'index.js'}))
 fs.writeFileSync(path.join(lib,'index.js'),`
 export const env={};
 export async function pipeline(task,model){
   if(!model.includes(process.env.MODEL))throw Error('model selection')
   return async(audio,opts)=>{
     if(audio.length!==32000||opts.language!=='arabic'||!opts.stride_length_s)throw Error("audio")
     if(process.env.FALLBACK&&opts.return_timestamps==='word')throw Error('unsupported')
     if(opts.return_timestamps==='word')return {text:'نعم نعم',chunks:[{text:' نعم',timestamp:[.24,.36]},{text:' نعم',timestamp:[.44,.57]}]};
     return {text:'نعم نعم',chunks:[{text:' نعم نعم',timestamp:[.24,.57]}]}
   }
 }`)
 cp.execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','sine=duration=2',voice])
 function run(options,MODEL,FALLBACK=''){
  return cp.execFileSync(process.execPath,[script,voice,'ar','ffmpeg',...options],{encoding:'utf8',env:{...process.env,MODEL,FALLBACK,APPDATA:dir},stdio:['ignore','pipe','pipe']})
 }
 const r=JSON.parse(run(['--words'],'tiny'))
 assert.equal(r.words.length,2);assert.equal(r.words[1].start,.44);assert(!r.words[0].estimated)
 assert(JSON.parse(run(['--words','--base'],'base','yes')).words[0].estimated)
 assert(run([],'tiny').includes('00:00:00,240 --> 00:00:00,570'))
 console.log('PASS real FFmpeg + simulated local Tiny, Base, unsupported word timestamps and CLI SRT')
}finally{fs.rmSync(dir,{recursive:true,force:true})}
const signal=new Float32Array(16000)
for(let j=3520;j<14000;j++)signal[j]=Math.sin(j/6)*.2
const snapped=m.refineStarts([{word:'نعم',start:0,end:.5},{word:'تمام',start:.52,end:.95}],signal)
assert.equal(snapped[0].start,.22);assert.equal(snapped[1].start,.52)
console.log('PASS speech onset after 220 ms of silence, preserved connected speech')
const narration=m.normalize("وصل الموج إلى اثني عشر مترًا فجأة".split(' ').map((word,i)=>({word,start:.713+i*.32,end:.9+i*.32})))
const marks=m.scriptMarks('# الإنذار الأول\n**وصل الموج** إلى اثني عشر مترًا فجأة',narration,['key_concept','section_heading'])
assert.deepEqual(marks.map(x=>[x.type,x.start]),[['section_heading',.713],['key_concept',.713]])
assert.equal(m.mergeMarks(marks,2).length,2)
const lanes={fps:24,offset:.5,title:{track:1,pool:['T'],duration:4},lower:{track:0,pool:['C'],duration:2}}
const planned=m.layout(marks.concat({...marks[1],start:1.713}),lanes)
assert.deepEqual(planned.map(x=>[x.style,x.track,x.frames]),[['T',1,96],['C',0,24],['C',0,48]])
assert.equal(planned[0].start,1.213)
assert.throws(()=>m.layout(marks,{...lanes,lower:{...lanes.lower,track:1}}),/conflict/)
const pick=m.shuffled(['a','b','c']),draws=Array.from({length:30},pick)
for(let i=0;i<30;i+=3){assert.equal(new Set(draws.slice(i,i+3)).size,3);if(i)assert.notEqual(draws[i],draws[i-1])}
console.log('PASS unspoken title and emphasis, simultaneous lanes, trims, offset, conflict and shuffle cycles')
const ex=path.join(__dirname,'../Example')
const exampleWords=m.normalize(fs.readFileSync(path.join(ex,'speech.srt'),'utf8').trim().split(/\n\n/).map((row,i)=>({word:row.split('\n')[2],start:i*.5,end:i*.5+.42})))
const all=['section_heading','numbers','measurements','key_concept','prices','people','places_brands']
const matched=m.scriptMarks(fs.readFileSync(path.join(ex,'script.txt'),'utf8'),exampleWords,all)
const highlights=m.mergeMarks(matched.concat(m.highlights(exampleWords,all,2.5)),2.5)
assert.deepEqual(highlights.map(x=>[x.type,x.start]),[['section_heading',0],['key_concept',1.5],['measurements',4],['section_heading',5],['key_concept',8]])
console.log('PASS Arabic example, accented unit, 2 headings + 3 highlights')
