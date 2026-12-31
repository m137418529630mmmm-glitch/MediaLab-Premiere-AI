const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict');
const d=fs.mkdtempSync(path.join(os.tmpdir(),'ml smart # ')),runner=path.resolve(__dirname,'../mcp-server/smart-blur-runner.mjs');
function run(...args){const r=cp.spawnSync(process.execPath,[runner,...args],{encoding:'utf8',timeout:120000});const lines=r.stdout.trim().split('\n');return {status:r.status,result:lines.filter(x=>x.startsWith('MLSB:RESULT:')).map(x=>JSON.parse(x.slice(12))).pop(),error:lines.filter(x=>x.startsWith('MLSB:ERROR:')).map(x=>JSON.parse(x.slice(11))).pop()};}
function ff(...a){return cp.execFileSync('ffmpeg',['-v','error','-y',...a]);}
try {
 const src=path.join(d,'فيديو.mp4'),jpg=path.join(d,'معاينة.jpg'),out=path.join(d,'نتيجة.mp4'),logo=path.join(d,'logo.mp4');
 ff('-f','lavfi','-i','testsrc2=size=320x180:rate=24:duration=3','-f','lavfi','-i','sine=frequency=500:duration=3','-c:v','libx264','-c:a','aac','-shortest',src);
 assert.equal(run('probe-media','--input',src).result.duration,3);
 assert(run('extract-frame','--input',src,'--time','2.5','--output',jpg).result.ok);
 assert(fs.statSync(jpg).size>0);
 assert(run('letterbox','--input',src,'--start','.5','--duration','1.5','--output',out).result.ok);
 const streams=JSON.parse(cp.execFileSync('ffprobe',['-v','error','-show_streams','-of','json',out])).streams;
 assert.equal(streams[0].codec_name,'h264');assert(streams.some(s=>s.codec_type==='audio'));assert(Math.abs(Number(streams[0].duration)-1.5)<.1);
 assert(run('delogo-static','--input',src,'--logo-box','.05,.05,.15,.15','--duration','.5','--output',logo).result.ok);
 const before=fs.readFileSync(src);assert(run('letterbox','--input',src,'--output',src).error);assert.deepEqual(fs.readFileSync(src),before);
 assert(run('extract-frame','--input',src,'--time','9999','--output',path.join(d,'empty.jpg')).error);
 assert(!fs.existsSync(path.join(d,'empty.jpg')));
 assert(run('delogo-static','--input',src,'--logo-box','NaN,0,0,0','--output',path.join(d,'bad.mp4')).error);
 assert(!fs.readdirSync(d).some(x=>x.startsWith('.')));
 console.log('PASS Smart Blur FFmpeg: actual probe, frame, trimmed video + audio, delogo, invalid input and atomic output');
}finally{fs.rmSync(d,{recursive:true,force:true});}
