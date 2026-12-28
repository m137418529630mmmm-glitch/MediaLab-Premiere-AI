/* Times in seconds at the API boundary. Quantize only to SRT milliseconds. */
(function(root){
 "use strict";
 const ms=n=>Math.round(n*1000)/1000;
 const tokens=t=>String(t||'').trim().split(/\s+/).filter(Boolean);
 const norm=t=>String(t||'').toLowerCase().normalize('NFKC').replace(/[\u064b-\u065f\u0670ـ]/g,'')
   .replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[٠-٩]/g,d=>d.charCodeAt(0)-1632)
   .replace(/[^a-z0-9\u0621-\u063a\u0641-\u064a]/g,'');
// 10 ms envelope. Only snap starts adjacent to a sustained quiet region.
// Mid-sentence timestamps remain the recognizer's, even at high speaking rates.
function refineStarts(rows,audio,scale=1){
 const rms=new Float32Array(Math.floor(audio.length/160));
 let peak=0;
 for(let k=0;k<rms.length;k++){
   let total=0;
   for(let i=k*160;i<(k+1)*160;i+=4)total+=audio[i]*audio[i];
   rms[k]=Math.sqrt(total/40)*scale;peak=Math.max(peak,rms[k]);
 }
 return refineEnvelope(rows,rms,peak);
}
function refineEnvelope(rows,rms,peak){
 if(!peak){peak=0;for(const val of rms)peak=Math.max(peak,val);}
 if(peak<.003)return rows;
 const threshold=Math.max(.003,Math.min(.022,peak*.06));
 return rows.map((w,i)=>{
   const prev=rows[i-1],next=rows[i+1];
   if(prev&&w.start-prev.end<.13)return w;
   const k=Math.round(w.start*100);
   const first=Math.max(k,prev?Math.ceil(prev.end*100):0);
   const last=Math.min(rms.length-3,k+(i===0?34:18),Math.floor((Math.min(w.end,next?next.start:Infinity)-.04)*100));
   for(let n=first;n<=last;n++){
     if(rms[n]<threshold||rms[n+1]<threshold||rms[n+2]<threshold*.5)continue;
     let quiet=0;
     for(let j=n-1;j>=Math.max(0,n-7);j--)if(rms[j]<threshold*.65)quiet++;
     if(quiet<Math.min(n,6)||n===0)continue;
     return {...w,start:n/100};
   }
   return w;
 });
}
 function normalize(list){
   const out=[];
   for(const x of list){
     const parts=tokens(x.word||x.text);
     if(!parts.length||x.start==null||!isFinite(+x.start)||!isFinite(+x.end)||!(x.end>x.start))continue;
     const a=Math.max(0,ms(+x.start)),b=ms(+x.end);
     const weights=parts.map(w=>Math.max(2,norm(w).length)),total=weights.reduce((v,w)=>v+w,0);
     let used=0;
     for(let i=0;i<parts.length;i++){
       const prev=out[out.length-1],word=parts[i];
       let start=ms(a+(b-a)*used/total);
       used+=weights[i];
       let end=ms(a+(b-a)*used/total);
       if(prev && norm(prev.word)===norm(word) && norm(word).length>=2 && (start-prev.start)<.45)continue;
       if(prev && /^[،,:;؛.!?؟…]+$/.test(word)){prev.word+=word;prev.end=Math.max(prev.end,end);continue;}
       if(prev && start<=prev.start){
         start=ms(prev.start+Math.max(.001,(Math.min(prev.end,end)-prev.start)/2));
         prev.estimated=true;
       }
       if(prev)prev.end=Math.min(prev.end,start);
       out.push({word,start,end:Math.max(ms(start+.001),end),estimated:!!x.estimated||parts.length>1||end<=start});
     }
   }
   return out;
 }
 // Recover cumulative captions without collapsing a repeated spoken word.
 function unpack(cues){
   let prev=null,first=0;
   const words=[],rows=[];
   for(const c of cues){
     let p=tokens(c.text);
     if(!p.length||c.end<=c.start)continue;
     const prefix=prev && Math.abs(c.start-prev.end)<.005 && p.length===prev.p.length+1 &&
       prev.p.every((w,i)=>w===p[i]);
     if(!prefix)first=words.length;
     const text=prefix?p[p.length-1]:p.join(' ');
     const slice=normalize([{text,start:c.start,end:c.end,estimated:true}]);
     words.push(...slice);
     rows.push({start:c.start,end:c.end,first,last:words.length});
     prev={...c,p};
   }
   for(let i=1;i<words.length;i++){
     if(words[i].start<=words[i-1].start)words[i].start=ms(words[i-1].start+.001);
     words[i-1].end=Math.min(words[i].start,words[i-1].end);
     words[i].end=Math.max(words[i].end,ms(words[i].start+.001));
   }
   return {words,rows};
 }
 function group(words,max=5,progressive=false){
   const rows=[];
   for(let i=0;i<words.length;){
     let j=i+1,chars=words[i].word.length;
     for(;j<words.length&&j-i<max;j++){
       const a=words[j-1],b=words[j];
       chars+=1+b.word.length;
       if(b.start-a.end>.42||b.start-words[i].start>4||chars>42||/[.!?؟…]$/.test(a.word)||(/[،,؛]$/.test(a.word)&&j-i>=3))break;
     }
     const last=words[j-1],next=words[j];
     const until=ms(next?Math.min(next.start,last.end+.115):last.end);
     for(let k=progressive?i:j-1;k<j;k++){
       rows.push({first:i,last:k+1,start:words[progressive?k:i].start,end:k===j-1?until:words[k+1].start});
     }
     i=j;
   }
   return {words,rows};
 }
 function cues({words,rows}){
   return rows.map(r=>({start:r.start,end:r.end,text:words.slice(r.first,r.last).map(x=>x.word).join(' ')}));
 }
 function near(a,b){
   if(!a||!b)return false;
   if(a===b)return true;
   if(Math.abs(a.length-b.length)>1||Math.min(a.length,b.length)<4||/\d/.test(a+b))return false;
   let errors=0;
   for(let i=0,j=0;i<a.length&&j<b.length;){
     if(a[i]===b[j]){i++;j++;continue;}
     if(++errors>1)return false;
     if(a.length>=b.length)i++;
     if(b.length>=a.length)j++;
     if(i===a.length&&j<b.length||j===b.length&&i<a.length)return false;
   }
   return true;
 }
 // Sparse script anchors limit work on long and repetitive narration.
 function align(words,script){
   const s=tokens(script).filter(w=>norm(w)),sn=s.map(norm),hn=words.map(x=>norm(local(x.word))),at=new Map();
   sn.forEach((key,i)=>{if(!at.has(key))at.set(key,[]);at.get(key).push(i);});
   let j=0;
   return words.map((w,i)=>{
     const key=hn[i],arr=at.get(key)||[];
     let l=0,r=arr.length;
     while(l<r){const m=(l+r)>>1;if(arr[m]<j)l=m+1;else r=m;}
     let best=-1,score=0;
     for(let k=l;k<Math.min(l+12,arr.length);k++){
       const n=arr[k];
       const val=(n===j?1:0)+(sn[n+1]&&sn[n+1]===hn[i+1]?3:0)+(sn[n+2]&&sn[n+2]===hn[i+2]?2:0);
       if(val>score){score=val;best=n;}
     }
     if(best<0 && sn[j] && near(key,sn[j]) && ((sn[j+1] && sn[j+1]===hn[i+1]) || (j>0&&sn[j-1]===hn[i-1])))best=j;
     // Support cut/reordered paragraphs AND standalone headings separated by 1.2s+ pauses
     const afterPause = i===0 || (words[i].start - words[i-1].end >= 1.2);
     if((best<0 || afterPause) && arr.length){
       let rBest=-1, rScore=0;
       for(let k=0;k<arr.length;k++){
         const n=arr[k];
         const val=(sn[n+1]&&sn[n+1]===hn[i+1]?3:0)+(sn[n+2]&&sn[n+2]===hn[i+2]?2:0)+(n>0&&i>0&&sn[n-1]===hn[i-1]?2:0)+(afterPause&&arr.length<=3?2:0);
         const minNeed = afterPause ? 2 : 3;
         if(val>=minNeed && val>rScore){rScore=val;rBest=n;}
       }
       if(rBest>=0 && (best<0 || rScore>=3))best=rBest;
     }
     if(best<0)return {...w};
     j=best+1;
     return /[0-9٠-٩۰-۹]/.test(w.word+s[best])?{...w}:{...w,word:s[best]};
   });
 }
 const fixes={هاذا:'هذا',هاذه:'هذه',لاكن:'لكن',ذالك:'ذلك',اللذي:'الذي',اللتي:'التي',إستخدام:'استخدام',إستعمال:'استعمال',إختبار:'اختبار',إنتظار:'انتظار',مسؤليه:'مسؤولية',الحياه:'الحياة',مفاجئه:'مفاجأة',مشكله:'مشكلة',الانسان:'الإنسان',ايضا:'أيضًا',اكثر:'أكثر',اولاً:'أولًا'};
 function local(word){return word.replace(/[ء-يً-ْ]+/g,t=>fixes[t]||t).replace(/([،؟!?.,])\1{3,}/g,'$1');}
 function safeEdit(before,after){
   if(typeof after!=='string'||!after.trim()||/\s/.test(after)||after.length>before.length+5||/[<>\[\]{}]/.test(after))return false;
   if(/[0-9٠-٩۰-۹]/.test(before+after))return before===after;
   return near(norm(before),norm(after)) || local(before)===after;
 }
 function sequence(items,duration){
   const ordered=items.filter(h=>Number.isFinite(+h.start)&&h.text).map(h=>({...h,start:ms(Math.max(0,+h.start))})).sort((a,b)=>a.start-b.start);
   const kept=[];
   for(const h of ordered){
     if(h.text)h.text=String(h.text).replace(/^[.,،؛:!؟…\-–—•"«»'()]+|[.,،؛:!؟…\-–—•"«»'()]+$/g,"").trim();
     if(!h.text)continue;
     const prev=kept[kept.length-1];
     if(prev&&h.start-prev.start<.05)continue;
     if(prev)prev.end=ms(Math.min(prev.end,h.start,Math.max(prev.start+0.35,h.start-0.08)));
     h.end=ms(h.start+(h.lockedDuration>0?h.lockedDuration:+duration||4));
     kept.push(h);
   }
   return kept;
 }
 function highlights(words,allowed,dur){
   const keys=words.map(x=>norm(x.word)),out=[];
   const unit=/^(?:مترا?|امتار|كيلومترا?|كيلومترات|كيلو|كجم|سم|ملم|قدما?|لترا?|لترات|طنا?|درجه|دقيقه|دقايق|دقائق|ثانيه|ثواني|ساعه|ساعات|يوما?|ايام|شهرا?|اشهر|شهور|سنه|سنوات|عاما?|اعوام|مئويه|بالمئه|kg|km|m|hours?|days?|years?)$/;
   const money=/^(?:دولارا?|دولارات|جنيها?|ريالا?|ريالات|يورو|درهما?|usd|dollars?|euros?)$/;
   const num=/^(?:\d+(?:km|kg|m)?|واحد|اثنان|اتنين|ثلاثه|اربعه|خمسه|سته|سبعه|ثمانيه|تسعه|عشره|عشرون|خمسين|ميه|مئه|الف|مليون|مليار)$/;
   for(let i=0;i<words.length;i++){
     const k=keys[i],w=words[i].word;
     const next=n=>i+n<words.length && words[i+n].start-words[i+n-1].end<.6?keys[i+n]:'';
     let type='',n=1;
     if(/^(الفصل|المرحله|الجزء|اليوم|الحلقه|الباب|chapter|day|part)$/.test(k)&&/^(?:الاول|الثاني|الثالث|الرابع|الاخير|الخامس|السادس|السابع|المئه|\d+|one|two|three)$/.test(next(1))&&allowed.includes('section_heading')){type='section_heading';n=2;}
     else if(num.test(k)){
       if(/^(?:الف|الاف|مليون|مليار|million|billion)$/.test(next(n)))n++;
       if(money.test(next(n))){type='prices';n++;}
       else if(unit.test(next(n))){type='measurements';n++;}
       else type=/[$€£]/.test(w)?'prices':/[%٪]|\d(km|kg|m)$/.test(w)?'measurements':'numbers';
       if(!allowed.includes(type)&&allowed.includes('numbers')){type='numbers';n=1;}
     }else if(/^(?:دكتور|الدكتور|الرئيس|المهندس|الشيخ|الكابتن|الملك|dr|president)$/.test(k)&&next(1)){
       type='people';n=/^(?:محمد|احمد|علي|محمود|عبد|جمال|عمر|يوسف|حسن|خالد)$/.test(next(1))&&next(2)&&!/^(في|من|كان|الي|و|عن|ان|قال|هو)$/.test(next(2))?3:2;
     }else if(/^(?:القاهره|مصر|السعوديه|دبي|الرياض|الاسكندريه|لندن|امريكا|الصين|اليابان|جوجل|مايكروسوفت|يوتيوب|google|youtube|microsoft|london|cairo)$/.test(k))type='places_brands';
     else if(/^(?:السبب|الخطر|المشكله|السر|الحقيقه|المفاجاه|الحل|النتيجه)$/.test(k)){type='key_concept';n=/^(?:الحقيقي|الوحيد|الاكبر|الاخير|الاساسي|الرئيسي|النهائيه)$/.test(next(1))?2:1;}
     if(!type||!allowed.includes(type))continue;
     out.push({type,text:words.slice(i,i+n).map(x=>x.word).join(' ').replace(/[،,.!؟]+$/,''),start:words[i].start,enabled:true,sub:'',id:'auto_'+i});
     i+=n-1;
   }
   return sequence(out,dur);
 }
 function locate(words,text,hint){
   const k=tokens(text).map(norm).filter(Boolean);
   if(!k.length||k.length>7)return -1;
   let best=-1;
   for(let i=0;i<=words.length-k.length;i++){
     if(k.every((a,j)=>a===norm(words[i+j].word)&&(!j||words[i+j].start-words[i+j-1].end<.6))&&
       (best<0||Math.abs(words[i].start-hint)<Math.abs(words[best].start-hint)))best=i;
   }
   return best;
 }
// A script heading may be spoken, or may be an editorial note directly above spoken copy.
function scriptMarks(script,words,allowed){
 const result=[],keys=words.map(w=>norm(w.word)),lines=String(script||"").split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
 let cursor=0;
 function match(text,start){
   const seq=tokens(text).map(norm).filter(Boolean).slice(0,12);
   if(!seq.length)return -1;
   const checkExact=(i)=>keys[i]===seq[0]&&seq.every((k,j)=>keys[i+j]===k&&(!j||words[i+j].start-words[i+j-1].end<2.6));
   for(let i=start;i+seq.length<=keys.length;i++){ if(checkExact(i))return i; }
   for(let i=0;i<start&&i+seq.length<=keys.length;i++){ if(checkExact(i))return i; }
   if(seq.length>=2){
     let bestIdx=-1,bestScore=0;
     const win=Math.min(seq.length+3,14);
     for(let i=0;i<keys.length;i++){
       let hits=0,lastPos=i-1;
       for(const tok of seq){
         for(let p=lastPos+1;p<Math.min(keys.length,i+win);p++){
           if(keys[p]===tok||(tok.length>=4&&keys[p].length>=4&&(keys[p].includes(tok)||tok.includes(keys[p])))){
             hits++;lastPos=p;break;
           }
         }
       }
       const ratio=hits/seq.length;
       if(ratio>=0.72&&hits>=2&&ratio>bestScore){bestScore=ratio;bestIdx=i;if(ratio>=0.99)break;}
     }
     if(bestIdx>=0)return bestIdx;
   }
   return -1;
 }
 const clean=s=>s.replace(/^(?:#{1,6}\s*|\*\*|\[?(?:عنوان(?: الفقرة| رئيسي)?|كابشن(?: مميز)?|title|heading|caption|highlight)\]?\s*[:：\-–]?\s*)/i,"").replace(/[\[\]*_]/g,"").trim();
 for(let l=0;l<lines.length;l++){
   const raw=lines[l],line=clean(raw);
   if(!line)continue;
   const label=/^(?:#{1,6}\s|\[?(?:عنوان(?: الفقرة| رئيسي)?|title|heading)\s*(?:[:：\-–]|\]))/i.test(raw);
   const cap=/^\[?(?:كابشن(?: مميز)?|caption|highlight)\s*(?:[:：\-–]|\])/i.test(raw);
   const natural=/^(?:الفصل|الجزء|اليوم|المرحلة|الحلقة|الباب|المقدمة|الخاتمة|الفكرة|المحور|الخطوة|chapter|part|day|section|step|introduction|conclusion)(?:\s|$|[:：])/i.test(line);
   const fragment=line.split(/[،.؟!؛:：]|\s+[–—-]\s+/)[0];
   const standalone=!cap&&(label||natural&&tokens(fragment).length<=7||/^\*\*[^*]+\*\*$/.test(raw)||
     (tokens(line).length<=7&&lines[l+1]&&tokens(lines[l+1]).length>=5&&!/[،.!؟?؛]$/.test(line)));
   const use=natural&&!label&&tokens(line).length>8?fragment:line;
   let at=match(use,cursor);
   if(at<0&&(label||standalone)&&lines[l+1]){
     const nextToks=clean(lines[l+1]).split(/\s+/).filter(Boolean).slice(0,18);
     for(let wOff=0;wOff+2<nextToks.length&&at<0;wOff+=2){
       const cand=nextToks.slice(wOff,wOff+4).join(" ");
       const hit=match(cand,0);
       if(hit>=0){ at=Math.max(0,hit-wOff); break; }
     }
   }
   const add=(text,start,isHead,importance)=>{
     const type=isHead?"section_heading":"key_concept";
     if(start<0||!allowed.includes(type)||!text||tokens(text).length>18)return;
     result.push({type,start:words[start].start,text:text.replace(/[.،:：]+$/,""),id:"script_"+l+"_"+start,sub:"",enabled:true,priority:importance});
   };
   if(standalone||cap)add(use,at,standalone,label||cap?4:3);
   if((!standalone||use!==line)&&!cap){
     const bold=/\*\*([^*]{1,100})\*\*|«([^»]{1,100})»/g;
     let m=bold.exec(raw);
     while(m){const phrase=m[1]||m[2];add(phrase,match(phrase,at>=0?at:cursor),false,3);m=bold.exec(raw);}
   }
   if(at>=0)cursor=at+(label?0:Math.min(12,tokens(use).length));
 }
 return result;
}
function mergeMarks(items,dur){
 const sorted=items.slice().sort((a,b)=>a.start-b.start||(b.priority||0)-(a.priority||0));
 const out=[];
 for(const item of sorted){
   const h={...item};
   const title=h.type==="section_heading";
   const near=out.slice(-3).filter(x=>h.start-x.start<.05);
   if(near.some(x=>(x.type==="section_heading")===title||norm(x.text)===norm(h.text)))continue;
   if(!h.priority&&out.slice(-5).some(x=>x.type==="section_heading"&&h.start-x.start<1.8&&norm(x.text).includes(norm(h.text))))continue;
   h.end=ms(h.start+(+dur||4));out.push(h);
 }
 return out;
}
function shuffled(pool,random=Math.random){
 let bag=[],previous;
 if(!pool.length)throw Error("Empty style pool");
 return ()=>{
   if(!bag.length){
     bag=pool.slice();
     for(let i=bag.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[bag[i],bag[j]]=[bag[j],bag[i]];}
     const n=bag.length-1;
     if(n>0&&previous===bag[n])[bag[0],bag[n]]=[bag[n],bag[0]];
   }
   previous=bag.pop();return previous;
 };
}
function layout(items,config){
 const byTrack=new Map(),out=[];
 const next={};
 for(const h of items.slice().sort((a,b)=>a.start-b.start)){
   if(!h.enabled||!String(h.text||"").trim())continue;
   const kind=h.type==="section_heading"?"title":"lower",route=config[kind];
   if(!next[kind])next[kind]=shuffled(route.pool);
   const track=Number(route.track),start=ms(Number(h.start)+Number(config.offset||0));
   if(!Number.isInteger(track)||track<0||!Number.isFinite(start)||start<0)throw Error("Invalid time or track");
   const prev=byTrack.get(track);
   if(prev&&start-prev.start<1/config.fps-.00001)throw Error("V"+(track+1)+" • "+start+"s • "+(config.conflict||"Timing conflict"));
   if(prev)prev.end=Math.min(prev.end,start);
   const placed={...h,kind,style:next[kind](),start,end:ms(start+(h.lockedDuration||route.duration)),track,position:route.position};
   byTrack.set(track,placed);out.push(placed);
 }
 return out.map(h=>({...h,frames:Math.max(1,Math.floor((h.end-h.start)*config.fps+.00001))}));
}
 root.MLTiming={scriptMarks,mergeMarks,layout,shuffled,refineStarts,refineEnvelope,normalize,unpack,group,cues,align,local,safeEdit,sequence,highlights,locate,norm};
})(typeof window==='undefined'?globalThis:window);
