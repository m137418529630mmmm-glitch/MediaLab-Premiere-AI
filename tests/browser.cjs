const {chromium}=require('playwright'),path=require("path"),assert=require('node:assert/strict')
;(async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROME||await require('@sparticuz/chromium').executablePath(),args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']})
try {
const page=await browser.newPage({viewport:{width:430,height:740}}),errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.addInitScript(()=>{
 const orig=EventTarget.prototype.addEventListener
 window.bound=new Map()
 EventTarget.prototype.addEventListener=function(t,fn,...r){
   if(this.id&&t==='click')bound.set(this.id,(bound.get(this.id)||0)+1)
   return orig.call(this,t,fn,...r)
 }
})
await page.goto('file://'+path.resolve(__dirname,'../extension/client/index.html').replace(/\\/g,'/'))
const result=await page.evaluate(async()=>{
 await MLGraphics.ready;
 const check=(v,why)=>{if(!v)throw Error(why)}
 const $=id=>document.getElementById(id)
 const tasks=Array.from($('task').options).map(o=>o.value)
 check(tasks.length===23,'missing UI tasks')
 for(const lang of ['ar','en']){
   window.mlLanguage(lang)
   await new Promise(resolve=>setTimeout(resolve,120))
   check(document.documentElement.dir===(lang==='ar'?'rtl':'ltr'),'direction')
   for(const task of tasks){
    if(task==='settings')continue
    window.mlGo(task)
    check(document.body.dataset.tool===task,task)
    const active=document.querySelector('.tab-pane.active')
    check(active&&active.innerText.trim(),task+' empty')
    if(lang==='en'&&/[؀-ۿ]/.test(active.innerText))throw Error(task+" untranslated "+active.innerText.split('\n').filter(x=>/[؀-ۿ]/.test(x)).join(' ').slice(0,100))
   }
 }
 window.mlGo('titles')
 for(const kind of ['gfxKindTitle','gfxKindLower']){
   $(kind).click()
   for(const collection of ['classic','studio','new']){
    $('collection').value=collection;$('collection').dispatchEvent(new Event("change"))
    check(document.querySelectorAll('#gfxGrid .gfx-card').length>0,collection)
   }
 }
 $('taskQuery').value='التفريغ';$('taskQuery').dispatchEvent(new Event("input"))
 check($('matches').querySelector('button')?.textContent==='Transcribe','Arabic search')
 $('taskQuery').value='Whisper';$('taskQuery').dispatchEvent(new Event("input"))
 $('matches').querySelector('button').click()
 check(document.body.dataset.tool==='voice','search')
 $('switchLang').click()
 check(document.documentElement.lang==='ar','language switch')
 const tabs=[...document.querySelectorAll('.ml-tab')]
 for(const b of tabs){b.click();check($('tab-'+b.dataset.tab).classList.contains('active'),b.dataset.tab)}
 const buttons=[...document.querySelectorAll('button[id]')]
 const bad=buttons.filter(b=>Number(!!b.onclick)+(bound.get(b.id)||0)!==1).map(b=>b.id)
 const cv=document.createElement('canvas');cv.width=480;cv.height=270
 const c=cv.getContext('2d',{willReadFrequently:true})
 const visible=()=>c.getImageData(0,0,480,270).data.some((v,i)=>i%4===3&&v>0)
 for(const st of MLGraphics.styles){
   const tm=MLGraphics.defaultTiming(st.kind,4)
   for(const pos of ['left','center','right']){
     for(const t of [0.15,2,3.85]){
       MLGraphics.render(cv,st,{text:'عنوان ١٢٣',sub:'MediaLab',position:pos},t,tm)
       if(t===2)check(visible(),st.name+' '+pos)
     }
   }
 }
 for(const st of MLTransitions.styles)for(const p of [0,.25,.5,.75,1]){
   MLTransitions.render(cv,st,p,null)
   if(p===.5)check(visible(),st.name)
 }
 for(const tpl of __ML_LIKESUB_TEMPLATES) for(const t of [0,.5,1]){
    c.clearRect(0,0,480,270);tpl.draw(c,480,270,t,{name:'فارس',lang:'ar',pos:'right'})
    if(t===.5)check(visible(),tpl.name)
 }
 let counts=[]
 for(const b of document.querySelectorAll('#photoCountBar .photo-cnt-btn')){
   b.click();let cards=[...document.querySelectorAll('[id*=hoto] .photo-tpl-card')];counts.push(cards.length)
   for(const card of cards)card.click()
 }
 $('gfxKindTitle').click();$('gfxKindLower').click()
 $('btnOpenSettings').click();$('selUiLang').value='ar';$('btnSaveSettings').click()
 $('selTransSource').value='premiere';$('selTransSource').dispatchEvent(new Event('change'))
 const alternatives=$('selTransition').options.length
 $('btnRefreshFilmImpact').click()
 return {tasks:tasks.length,locales:2,tabs:tabs.length,buttons:buttons.length,bad,titles:MLGraphics.styles.length,transitions:MLTransitions.styles.length,like:__ML_LIKESUB_TEMPLATES.length,photoCounts:counts,alternatives}
})
await page.waitForTimeout(500);console.log(result)
assert.equal(result.tabs,7);assert.deepEqual(errors,[]);assert.deepEqual(result.bad,[]);assert(result.photoCounts.every(n=>n>0))
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
