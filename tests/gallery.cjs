const {chromium}=require('playwright'),path=require("node:path"),assert=require('node:assert/strict')
;(async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROME||await require('@sparticuz/chromium').executablePath(),args:['--no-sandbox','--disable-gpu','--disable-dev-shm-usage']})
try{
 const page=await browser.newPage({viewport:{width:1220,height:850}})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.goto('file://'+path.resolve(__dirname,'../Preview.html').replace(/\\/g,'/'))
 await page.waitForSelector('nav button',{timeout:5000})
 const stats=await page.evaluate(()=>{
  const check=(x,n)=>{if(!x)throw Error(n)}
  $("play").click()
  let total=0
  for(const btn of document.querySelectorAll('nav button')){
   btn.click()
   for(const card of document.querySelectorAll('#cards button')){
     card.click();total++
     for(let t of [0,.09,.33,.5,.82,1]){elapsed=t;draw()}
   }
  }
  const cv=canvas(320,180),ctx=cv.getContext("2d",{willReadFrequently:true})
  const pixels=()=>ctx.getImageData(0,0,320,180).data
  for(const s of T.styles){
   for(const t of [0,.5,1]){
    T.render(cv,s,t)
    check(pixels().every((x,i)=>i%4!==3||x===(t===.5?255:0)),s.id+' opacity at '+t)
   }
  }
  let tested=0
  for(const s of G.photos)for(let n=s.minP;n<=s.maxP;n++){
    for(const t of [0,.36,1]){
      ctx.clearRect(0,0,320,180);s.draw(ctx,320,180,pics,t,'اختبار نص طويل ١٢٣',n)
      check(pixels().every((x,i)=>i%4!==3||x===255),s.name)
    }
    tested++
  }
  for(const s of G.styles)for(const pos of ['right','left','center'])for(const noSide of [false,true]){
    G.render(cv,s,{text:'النص الطويل جداً للتأكد من حدود العرض والكتابة ١٢٣ مع الأرقام',sub:'السطر الثاني للتحقق من الكتابة',noSide,position:pos},1,G.defaultTiming(s.kind,4))
    const a=pixels()
    if(!s.classic)for(let j=0;j<180;j++)check(!a[(j*320)*4+3]&&!a[(j*320+319)*4+3],s.name+' edge')
  }
  category(0);elapsed=.4;draw()
  return {total,tested,loaded:[...document.fonts].filter(x=>x.status==='loaded').length}
 })
 assert.equal(stats.total,149);assert(stats.loaded>=6);assert.deepEqual(errors,[])
 if(process.env.ML_PREVIEW)await page.screenshot({path:process.env.ML_PREVIEW})
 console.log('PASS local interactive gallery, alpha midpoint and tails, title margins',stats)
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
