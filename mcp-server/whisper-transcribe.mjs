#!/usr/bin/env node
// Local CPU transcription. The standard output is either SRT or one JSON object.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const audioPath = process.argv[2];
const langArg = (process.argv[3] || "ar").toLowerCase();
const ffmpegBin = process.argv[4] || "ffmpeg";

if (!audioPath || !fs.existsSync(audioPath)) {
  process.stderr.write("ERROR: Audio file not found: " + (audioPath || "") + "\n");
  process.exit(1);
}

function fmtSrtTime(sec) {
  const totalMs = Math.round(Math.max(0, Number(sec) || 0) * 1000);
  const s = Math.floor(totalMs / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = Math.floor(s % 60);
  const ms = totalMs % 1000;
  const pad = (n, w = 2) => String(n).padStart(w, "0");
  return `${pad(h)}:${pad(m)}:${pad(r)},${pad(ms, 3)}`;
}

function decodeToFloat32Pcm16k(inputFile, bin) {
  return new Promise((resolve, reject) => {
    const ff = spawn(bin, [
      "-v", "error", "-i", inputFile, "-vn", "-ar", "16000", "-ac", "1", "-f", "f32le", "pipe:1"
    ]);
    const chunks = [];
    let errText = "";
    ff.stdout.on("data", (d) => chunks.push(d));
    ff.stderr.on("data", (d) => { errText += d.toString("utf8"); });
    ff.on("error", (e) => reject(new Error("FFmpeg not found: " + e.message)));
    ff.on("close", (code) => {
      if (code !== 0) return reject(new Error("FFmpeg audio decode failed: " + errText.slice(-240)));
      const buf = Buffer.concat(chunks);
      const count = Math.floor(buf.byteLength / 4);
      if (count < 160) return reject(new Error("Audio file is empty or unreadable."));
      const f32 = new Float32Array(buf.buffer,buf.byteOffset,count);
      resolve(f32);
    });
  });
}

async function main() {
  let transformers;
  try {
    transformers = await import("@xenova/transformers");
  } catch (e) {
    process.stderr.write("ERROR: حزمة Whisper Tiny غير مثبتة بعد.\n");
    process.exit(2);
  }

  const { pipeline, env } = transformers;
  const cacheDir = path.join(process.env.APPDATA || os.homedir(), "MediaLab-Premiere-AI", "whisper-cache");
  try { fs.mkdirSync(cacheDir, { recursive: true }); } catch (_) {}
  env.cacheDir = cacheDir;
  env.allowLocalModels = true;

  process.stderr.write("PROGRESS:تحويل الصوت (FFmpeg)...\n");
  const audio = await decodeToFloat32Pcm16k(audioPath, ffmpegBin);
  const totalSec = audio.length / 16000;

  const model=process.argv.includes("--base")?"base":"tiny";
  process.stderr.write("PROGRESS:تحميل Whisper "+model+"...\n");
  let lastPct = -1;
  const transcriber = await pipeline("automatic-speech-recognition", "Xenova/whisper-"+model, {
    quantized: true,
    progress_callback: (p) => {
      if (p && p.status === "progress" && typeof p.progress === "number") {
        const pct = Math.round(p.progress);
        if (pct !== lastPct && pct % 10 === 0) {
          lastPct = pct;
          process.stderr.write(`PROGRESS:تحميل Whisper ${model} (${pct}%)...\n`);
        }
      }
    }
  });

  const wantWords=process.argv.includes("--words");
  let mode=wantWords?"word":true;
  async function infer(){
    let completed=0;
    const opts={
      task:"transcribe",return_timestamps:mode,
      chunk_length_s:26,stride_length_s:3,repetition_penalty:1.05,
      chunk_callback:()=>process.stderr.write("PROGRESS:Whisper "+model+" "+(++completed)+"/"+Math.max(1,Math.ceil((totalSec-6)/20))+"\n")
    };
    if(langArg==="ar")opts.language="arabic";
    if(langArg==="en")opts.language="english";
    return transcriber(audio,opts);
  }
  let result;
  try{
    result=await infer();
    if(mode==="word"&&result.text?.trim()&&!result.chunks?.some(c=>Number.isFinite(c.timestamp?.[0])))throw Error("missing word timing");
  }catch(error){
    if(mode!=="word")throw error;
    process.stderr.write("PROGRESS:توقيت الكلمات غير متاح لهذا النموذج، تقدير من الجمل...\n");
    mode=true;
    result=await infer();
  }
  const chunks=result.chunks?.length?result.chunks:[{text:result.text,timestamp:[0,totalSec]}];
  const rows=[];
  for(let i=0;i<chunks.length;i++){
    const text=String(chunks[i].text||"").trim();
    if(!text||/^(?:\[.*?\]|\(.*?\)|amara\.org|opensubtitles)$/i.test(text))continue;
    const [a,b]=chunks[i].timestamp||[];
    const start=Math.max(0,Number.isFinite(a)?a:rows[rows.length-1]?.end||0);
    const end=Math.min(totalSec,b>start?b:chunks[i+1]?.timestamp?.[0]>start?chunks[i+1].timestamp[0]:Math.min(totalSec,start+.25));
    if(start>=totalSec)continue;
    rows.push({word:text,start,end,estimated:mode!=="word"||!Number.isFinite(a)||!(b>start)||!result.chunks?.length});
  }
  if(!rows.length)throw Error("لم يتم التعرف على كلام واضح في هذا الملف.");
  if(wantWords){
    const envelope=[];
    for(let k=0;k+160<=audio.length;k+=160){
      let power=0;
      for(let i=k;i<k+160;i+=4)power+=audio[i]*audio[i];
      envelope.push(Math.round(100000*Math.sqrt(power/40))/100000);
    }
    process.stdout.write(JSON.stringify({words:rows,model,envelope}));
  }
  else process.stdout.write(rows.map((s,i)=>`${i+1}\n${fmtSrtTime(s.start)} --> ${fmtSrtTime(s.end)}\n${s.word}`).join("\n\n")+"\n");
}
main().catch((err) => {
  process.stderr.write("ERROR: " + (err?.message || String(err)) + "\n");
  process.exit(1);
});
