(function(){
"use strict";
const $=id=>document.getElementById(id),all=(q,el=document)=>Array.from(el.querySelectorAll(q));
const tasks=[
 ["voice","srt",0,"تفريغ الصوت","Transcribe","whisper groq srt script سكريبت نص"],
 ["proof","srt",1,"تدقيق الترجمة","Proofread","ترجمة تعديل srt captions spelling"],
 ["highlights","srt",3,"الكابشن المميز","Highlights","العناوين تقسيم القوالب captions titles"],
 ["timing","srt",2,"توقيت وتصدير","Timing & export","vtt txt xml إزاحة ضبط"],
 ["titles","gfx",-1,"تصميم العناوين","Title designer","كتابة titles animated lower thirds موشن"],
 ["likesub","lib",-1,"الاشتراك","Subscribe","like لايك سبسكرايب جرس"],
 ["photos","lib",-1,"قوالب الصور","Photo layouts","صور ألبوم collage"],
 ["background","lib",-1,"الخلفيات","Backgrounds","خلفية متحركة loop"],
 ["transition","lib",-1,"انتقالات شفافة","Overlay transitions","wipe cuts"],
 ["cuts","fx",0,"انتقالات بريمير","Premiere transitions","filmimpact premiere"],
 ["focus","fx",1,"زوم ذكي","Smart zoom","تكبير zoom focus"],
 ["motion","fx",2,"تحريك الصور","Photo motion","زوم تلقائي zoom"],
 ["effects","fx",3,"المؤثرات والألوان","Effects & looks","lumetri color blur"],
 ["silence","silence",0,"حذف السكتات","Cut silence","صمت audio silent"],
 ["mogrt","lib",-1,"ملفات MOGRT","MOGRT library","قوالب موجرت"],
 ["library","lib",-1,"ملفاتي","My library","مكتبتي مجلدات ملفات import upload"],
 ["paste","media",-1,"لصق صورة","Paste image","clipboard"],
 ["stock","media",-1,"بحث الوسائط","Stock search","pexels giphy pixabay صوت"],
 ["downloads","media",-1,"متابعة التنزيلات","Downloads","motion array artlist envato"],
 ["project","ai",0,"المشروع","Project","سيكوانس sequence"],
 ["remote","ai",1,"التحكم عن بُعد","MCP control","الهاتف جسر tunnel bridge"],
 ["chat","ai",2,"المساعد","Assistant","AI chat gemini groq"],
 ["settings","ai",-1,"الإعدادات","Settings","API keys ffmpeg اللغة language مفاتيح"]
];
let current="voice",language="ar",loaded=false;
const terms=window.panelTerms;
const bindings=[];
for(const el of all("body *:not(script)")){
 for(const node of Array.from(el.childNodes))if(node.nodeType===3){
  const key=node.data.replace(/\s+/g," ").trim();
  if(terms[key])bindings.push([node,"data",terms[key],node.data]);
 }
 for(const key of ["title","placeholder"]){
  const name=el.getAttribute(key);
  if(name&&terms[name.trim()])bindings.push([el,key,terms[name.trim()],name]);
 }
}
function trans(a,b){return language==="ar"?a:b;}
function title(task){return trans(task[3],task[4]);}
function go(id){
 const task=tasks.find(t=>t[0]===id)||tasks[0];
 $("matches").hidden=true;$("taskQuery").value="";
 if(id==="settings"){$("task").value=current;$("btnOpenSettings").click();return;}
 current=task[0];localStorage.setItem("ml.lastTool",current);
 $("task").value=current;document.body.dataset.tool=current;
 document.querySelector('.ml-tab[data-tab="'+task[1]+'"]').click();
 const pane=$("tab-"+task[1]);
 for(const [i,card] of all(":scope>.ml-card",pane).entries()){
   card.classList.toggle("offtask",task[2]>=0&&task[2]!==i);
 }
 if(task[1]==="lib"){
   if(id!=="library")window.mlLibrary(id);
   pane.firstElementChild.classList.toggle("compactlib",id!=="library");
 }
 if(task[1]==="media"){
   document.querySelector('[data-sub="'+(id==="paste"?"mediaPastePane":"mediaStockPane")+'"]').click();
   pane.firstElementChild.classList.add("offtask");
   $("cardExtStockBridge").style.display=id==="downloads"?"block":"none";
   $("mediaStockPane").lastElementChild.classList.toggle("offtask",id==="downloads");
 }
 for(const b of all("#shortcuts button"))b.classList.toggle("on",b.dataset.key===id);
 if(id==="highlights"&&window.mlSamples)window.mlSamples();
 document.querySelector(".ml-main").scrollTop=0;pane.scrollTop=0;
}
window.mlGo=go;
window.__mlRefreshTaskList=()=>{if(window.mlLanguage)window.mlLanguage(language);};
function matches(){
 if($("taskQuery").value.includes("572001")){$("taskQuery").value=$("taskQuery").value.replace("572001","").trim();$("matches").hidden=true;if(window.__ML_UNLOCK_STOCK)window.__ML_UNLOCK_STOCK();return;}
 const q=$("taskQuery").value.toLowerCase().trim().replace(/^ال(?=.{3})/,"");
 const box=$("matches");box.innerHTML="";
 const found=tasks.filter(t=>(window.__ML_SECRET_UNLOCKED||(t[0]!=="remote"&&t[0]!=="downloads"))&&t.join(" ").toLowerCase().includes(q));
 for(const t of found){const b=document.createElement('button');b.textContent=title(t);b.onclick=()=>go(t[0]);box.appendChild(b);}
 if(!found.length)box.textContent=trans("لا توجد نتائج","No results");
 box.hidden=!q;
}
window.mlLanguage=lang=>{
 language=lang;const index=lang==="ar"?0:1;
 document.documentElement.lang=lang;document.documentElement.dir=index?"ltr":"rtl";
 $("switchLang").textContent=index?"عربي":"EN";
 for(const [obj,key,pair] of bindings)if(obj.isConnected)obj[key]=key==="data"?" "+pair[index]+" ":pair[index];
 $("task").innerHTML="";
 const visTasks=tasks.filter(t=>window.__ML_SECRET_UNLOCKED||(t[0]!=="remote"&&t[0]!=="downloads"));
 for(const t of visTasks)$("task").add(new Option(title(t),t[0]));
 $("task").value=current;
 $("shortcuts").innerHTML="";
 for(const [key,ar,en] of [["voice","التفريغ","Voice"],["proof","التدقيق","Proof"],["highlights","المميز","Highlights"],["titles","العناوين","Titles"],["photos","الصور","Photos"],["motion","تحريك الصور","Motion"],["cuts","الانتقالات","Transitions"],["stock","بحث الوسائط","Stock"],["library","المكتبة","Library"]]){
   const b=document.createElement("button");b.textContent=trans(ar,en);b.dataset.key=key;b.onclick=()=>go(key);b.className=key===current?"on":"";$("shortcuts").appendChild(b);
 }
 $("taskQuery").placeholder=trans("ابحث عن أداة","Find a tool");
 $("task").setAttribute("aria-label",trans("كل الأدوات","All tools"));
 $("selUiLang").value=lang;
 if(window.mlRefreshLabels)window.mlRefreshLabels();
 if(window.__mlRefreshLibLang)window.__mlRefreshLibLang();
 if(loaded)go(current);
};
window.mlMessage=msg=>{
 const ar=language==="ar";
 const cases=[["مسار مشغول","Occupied track"],["مسار مقفول","Locked track"],["مسار غير موجود","Missing track"],["تغيّرت السيكوانس","Sequence changed."],["لا يوجد سيكوانس مفتوح","No active sequence."],["تم التحديث","Refreshed"],["اختر ملف صوت أو فيديو أولاً","Select audio or video first"],["أضف نص SRT أو فرّغ ملف صوت أولاً","Load subtitles or transcribe audio first"],["أضف نص SRT أولاً","Load subtitles first"],["تمت استعادة ألوان القالب الأصلية","Template colors restored"],["تعذر الاتصال بـ GitHub","Could not reach GitHub"],["تم فحص التداخلات.","Overlaps checked."],["تم تقسيم الترجمة","Subtitles regrouped"],["تم التفريغ","Transcription complete"],["سطر","cues"],["تم استخراج","Extracted"],["كابشن مميز","highlights"],["جاري","Processing"],["الإزاحة هتقص بداية الكلام","This offset clips the first word"]];
 for(const pair of cases)msg=msg.replace(pair[ar?1:0],pair[ar?0:1]);
 return msg;
};
window.addEventListener("load",()=>{
 loaded=true;
 $("task").onchange=e=>go(e.target.value);
 $("taskQuery").oninput=matches;
 $("taskQuery").onkeydown=e=>{if(e.key==="Enter"&&!$("matches").hidden)$("matches").querySelector("button")?.click();if(e.key==="Escape")$("matches").hidden=true;};
 document.addEventListener("click",e=>{if(!e.target.closest(".taskbar"))$("matches").hidden=true;});
 document.addEventListener("keydown",e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();$("taskQuery").focus();$("taskQuery").select();}});
 $("switchLang").onclick=()=>{
   const settings=JSON.parse(localStorage.getItem("medialab_ppro_settings")||"{}");
   settings.uiLang=language==="ar"?"en":"ar";
   localStorage.setItem("medialab_ppro_settings",JSON.stringify(settings));window.mlLanguage(settings.uiLang);
 };
 const last=localStorage.getItem("ml.lastTool")||"voice";
 const switcher=$("shortcuts");
 switcher.setAttribute("aria-label","Shortcuts");
 const gfx=$("tab-gfx");
 const inputs=$("gfxText").closest(".ml-card");
 const tuning=document.createElement("div");tuning.className="sizing";
 const size=$("gfxRes").closest(".form-grid-2");
 const controls=$("gfxPos").closest(".form-row");
 tuning.append(controls,$("gfxFont").closest(".form-row"),$("gfxDur").closest(".form-row"),$("gfxTrack").closest(".form-row"),$("gfxScale").closest(".form-row"));
 const advanced=document.createElement("details");advanced.className="fine-tune";
 const summary=document.createElement("summary");advanced.append(summary,size,$("gfxC1").closest(".form-row"));
 bindings.push([summary,"textContent",["المقاس ومعدل الإطارات والألوان","Size, frame rate & colors"]]);
 inputs.append(tuning,advanced);
 for(const el of all(".form-grid-2",inputs))if(!el.textContent.trim()&&!el.querySelector("input,select,button"))el.remove();
 const main=$("gfxText");
 main.dir="auto";$("gfxSub").dir="auto";
 const bar=document.createElement("div");bar.className="quickAdd";
 bar.append($("btnAddGraphic"),$("btnUpdateGraphic"));
 $("gfxGrid").before(bar);
 const choose=$("inpVoiceFile");const picker=document.createElement("label");
 picker.className="btn btn-soft";picker.htmlFor=choose.id;choose.before(picker);choose.hidden=true;
 bindings.push([picker,"textContent",["اختيار ملف","Choose a file"]]);
 const filename=document.createElement("span");filename.className="ml-muted";
 choose.after(filename);choose.addEventListener("change",()=>filename.textContent=choose.files[0]?.name||"");
 gfx.append($("gfxSrtSyncCard"));
 const short=document.createElement("button");short.type="button";short.className="btn btn-full btn-soft";
 short.onclick=()=>go("proof");$("btnTranscribeVoice").closest(".ml-card").append(short);
 bindings.push([short,"textContent",["مراجعة الترجمة والتدقيق","Review subtitles"]]);
 const next=document.createElement("button");next.className="btn btn-full btn-soft";next.onclick=()=>go("timing");$("btnSaveSrtFile").closest(".ml-card").append(next);
 bindings.push([next,"textContent",["تقسيم السطور والتصدير","Timing & export"]]);
 const original=tasks.find(t=>t[0]===last);current=original?last:"voice";window.mlLanguage(document.documentElement.lang);
});
})();
