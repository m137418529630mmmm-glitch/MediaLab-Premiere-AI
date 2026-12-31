// Vector typography. Design units use a 1600 x 900 master with responsive safe margins.
(function(){
"use strict";
const plex="IBM Plex Sans Arabic",naskh="Noto Naskh Arabic",sans="Cairo";
const fonts=["Auto",sans,plex,naskh,"Segoe UI","Tahoma","Arial","Georgia"];
const ready=(async()=>{
 if(!document.fonts)return;
 if(document.readyState==="loading")await new Promise(ok=>document.addEventListener("DOMContentLoaded",ok,{once:true}));
 for(const [family,weights] of [[sans,[700,900]],[plex,[500,700]],[naskh,[700]],["Lalezar",[400]],["Changa",[800]],["Aref Ruqaa",[700]],["Almarai",[800]],["Rakkas",[400]]]){
   for(const weight of weights)try{await document.fonts.load(weight+' 48px "' +family+'"','أهلا ABC');}catch(_){}
 }
})();
const clamp=x=>Math.min(1,Math.max(0,x)),ease=x=>1-Math.pow(1-clamp(x),4);
const isRtl=s=>/[؀-ۿ]/.test(s);
const palettes={};
for(const [name,c1,c2,c3] of [
 ["gold","#dfbc7d","#141e22","#fbf4dd"],["wire","#ff5a3f","#10191f","#fffcf2"],["news","#af3829","#f7eed9","#242520"],
 ["mint","#86ebc5","#0c2931","#effbf6"],["slate","#a8c8ff","#172a47","#f4f6ff"],["sport","#d6fa46","#172322","#ffffff"],
 ["report","#eeb445","#26252c","#f8f7ef"],["porcelain","#176575","#faf4e4","#183b42"],["ruby","#ff917d","#541d2a","#fff2dc"]
])palettes[name]={c1,c2,c3};
const styles=[];
function family(kind,items){items.forEach(([name,pal,font],i)=>styles.push({kind,name,pal,font,id:kind+"-"+(i+1),index:i+1}));}
family("lower",[
 ["شريط المراسل","wire",plex],["بطاقة المتحف","news",naskh],["تردد الصوت","mint",sans],["توقيع الضيف","gold",naskh],
 ["نتيجة المباراة","sport",sans],["عدسة الرصد","slate",plex],["اقتباس صحفي","porcelain",plex],["مؤشر السوق","report",sans],
 ["تذكرة العرض","ruby",plex],["نشرة ميدانية","slate",sans]
]);
family("title",[
 ["تترات الأطلس","gold",naskh],["الملف المفتوح","news",sans],["سطر العاجل","wire",sans],["بصمة طبوغرافية","mint",plex],
 ["بوابة المسرح","ruby",naskh],["عدسة وثائقية","slate",plex],["سباق الزمن","sport",sans],["الطبعة الأولى","news",naskh],
 ["ليلة العرض","report",sans],["هامش المخطوط","porcelain",naskh],["الموجة الصوتية","mint",sans],["آخر مشهد","gold",plex]
]);
const byId=id=>styles.find(s=>s.id===id);
function defaultTiming(kind,d=4){const D=Math.max(.03,+d||4);return {D,I:Math.min(D*.28,kind==="lower"?.42:.66),O:Math.min(D*.22,.38)};}
function box(c,x,y,w,h,color){c.fillStyle=color;c.fillRect(x,y,w,h);}
function path(c,pts,color,width=1,fill=false){
 c.beginPath();for(let i=0;i<pts.length;i+=2)i?c.lineTo(pts[i],pts[i+1]):c.moveTo(pts[i],pts[i+1]);
 if(fill){c.closePath();c.fillStyle=color;c.fill();}else{c.lineWidth=width;c.strokeStyle=color;c.stroke();}
}
function oval(c,x,y,rx,ry,col,l=0){
 c.beginPath();c.ellipse(x,y,rx,ry,0,0,Math.PI*2);
 if(l){c.lineWidth=l;c.strokeStyle=col;c.stroke();}else{c.fillStyle=col;c.fill();}
}
function rule(c,x,y,w,h,col,l=1){c.strokeStyle=col;c.lineWidth=l;c.strokeRect(x,y,w,h);}
function grad(c,x,y,x2,y2,...colors){let g=c.createLinearGradient(x,y,x2,y2);colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));return g;}
function type(c,txt,x,y,size,max,color,font=plex,weight=700){
 if(!txt)return;
 c.save();c.direction=isRtl(txt)?"rtl":"ltr";c.textAlign="center";c.textBaseline="alphabetic";
 c.font=weight+' '+size+'px "'+font.replace(/"/g,'')+'", "Cairo",sans-serif';
 const m=c.measureText(txt),k=Math.min(1,max/Math.max(1,m.width));
 c.translate(x,y);c.scale(k,k);c.fillStyle=color;
 const shift=Number.isFinite(m.actualBoundingBoxAscent)?(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2:size*.29;
 c.fillText(txt,0,shift);c.restore();
}
function rosette(c,x,y,r,col){
 c.save();c.translate(x,y);
 for(let j=0;j<12;j++){c.rotate(Math.PI/6);oval(c,0,-r*.47,r*.18,r*.5,col,1.5);}
 oval(c,0,0,r*.19,col);c.restore();
}
function wave(c,x,y,w,h,col,phase=0){
 for(let j=0;j<35;j++){
  const a=(.16+.84*Math.abs(Math.sin(j*.41+phase)*Math.cos(j*.26-phase)))*h;
  box(c,x+j*w/35,y-a/2,w/59,a,col);
 }
}
function corners(c,x,y,w,h,col){
 for(const dx of [0,w])for(const dy of [0,h]){
   const a=x+dx,b=y+dy;path(c,[a+(dx?-24:24),b,a,b,a,b+(dy?-24:24)],col,3);
 }
}
function frame(c,W,H){
 c.save();const z=Math.min(W/1600,H/900);c.scale(z,z);return [W/z,H/z];
}
function render(cv,s,raw={},t,tm){
 const c=cv.getContext("2d",{willReadFrequently:true}),W=cv.width,H=cv.height;
 c.clearRect(0,0,W,H);
 const intro=tm.I>0?clamp(t/tm.I):1,outro=tm.O>0?clamp((tm.D-t)/tm.O):1,q=Math.min(intro,outro);
 if(!s||q<=0)return;
 const [w,h]=frame(c,W,H),big=s.kind==="title",i=s.studioIndex||s.index;
 const pal=palettes[s.pal],a=raw.c1||pal.c1,b=raw.c2||pal.c2,f=raw.c3||pal.c3;
 const main=String(raw.text||"").trim()||"ميديا لاب",sub=raw.noSide?"":String(raw.sub||"").trim();
 const font=raw.font&&raw.font!=="Auto"?raw.font:s.font;
 const p=ease(q),subP=ease((q-.16)/.84),M=big?134:68,weight=font===sans?900:700;
 c.font=weight+' '+M+'px "'+font+'",sans-serif';
 let width=c.measureText(main).width;
 c.font='500 '+(big?46:34)+'px "'+plex+'"';
 width=Math.max(width,c.measureText(sub).width);
 const r=Math.max(big?340:214,Math.min(big?603:505,width/2+(big?95:72)));
 const margin=w*.045;
 const extent=r+115;
 const userScale=Math.min((w-2*margin)/(2*extent),Math.max(.4,Math.min(1.5,(Number(raw.scale)||100)/100)));
 const x=raw.position==="center"?w/2:raw.position==="left"?margin+extent*userScale:w-margin-extent*userScale;
 c.translate(x,big?h*.49:h*.88-65*userScale);
 if(userScale!==1)c.scale(userScale,userScale);
 c.globalAlpha=clamp(q*5);
 const side=raw.position==="left"?-1:1;
 const u=clamp(q), back=1+2.2*Math.pow(u-1,3)+1.2*Math.pow(u-1,2);
 const animType=((i-1)%12)+1;
 if(animType===1){const hw=(r+80)*p;c.beginPath();c.rect(-hw,-420,hw*2,840);c.clip();c.scale(.92+.08*p,.92+.08*p);}
 else if(animType===2){c.translate(side*135*(1-p),-18*(1-p));c.transform(1,0,-.12*(1-p),1,0,0);}
 else if(animType===3){const sc=.78+.22*back;c.scale(sc,sc);c.translate(0,26*(1-p));}
 else if(animType===4){const hh=380*p;c.beginPath();c.rect(-r-90,-hh,2*r+180,hh*2);c.clip();c.scale(1.06-.06*p,1.06-.06*p);}
 else if(animType===5){c.rotate(-.045*(1-p)*side);c.scale(.84+.16*back,.84+.16*back);}
 else if(animType===6){c.translate(0,-95*(1-p));const sc=.9+.1*p;c.scale(sc,sc);}
 else if(animType===7){c.translate(-side*160*(1-p),0);c.transform(1,0,.16*(1-p)*side,1,0,0);}
 else if(animType===8){const wMask=(r+85)*2*p;c.beginPath();c.rect(-r-85,-420,wMask,840);c.clip();c.translate(-40*(1-p),0);}
 else if(animType===9){c.translate(0,115*(1-p));c.scale(.88+.12*back,.88+.12*back);}
 else if(animType===10){const sc=1.18-.18*p;c.scale(sc,sc);c.rotate(.025*(1-p));}
 else if(animType===11){c.beginPath();c.ellipse(0,0,(r+120)*p,420*p,0,0,Math.PI*2);c.clip();c.scale(.94+.06*p,.94+.06*p);}
 else{const hw=(r+90)*p;c.beginPath();c.rect(r+90-hw*2,-420,hw*2,840);c.clip();c.translate(side*55*(1-p),0);}
 function B(x,y,w,h,col){box(c,x,y,w,h,col);}
 function L(x,y,w,col=a,v=2){B(x,y,w,v,col);}
 function ribbon(y,z,sk,col){path(c,[-r+sk,y,r,y,r-sk,z,-r,z],col,0,true);}
 function tile(y,z){B(-r,y,r*2,z-y,b);}
 function txt(y=0,sy=0,dx=0,max=r*2-95,color=f,sc=f,k=1,shade=false){
   if(shade){c.shadowColor="#02080cd9";c.shadowBlur=W*.009;c.shadowOffsetY=W*.002;}
   type(c,main,dx,(sub?y:(big?y+27:0))+25*(1-p),M*k,max,color,font,weight);
   if(sub){c.save();c.globalAlpha*=subP;type(c,sub,dx,sy+17*(1-subP),big?44:33,max,sc,plex,500);c.restore();}
   c.shadowColor="transparent";
 }
 const d=sub?96:65;
 if(!big)switch(i){
 case 1:
   B(-r,-d,2*r,d*2,b);B(r-12,-d,12,d*2,a);L(-r,-d,2*r*p,a,4);
   for(let j=0;j<4;j++)B(-r+12+j*8,-d+12,4,14+j*4,a);
   txt(-25,46);break;
 case 2:
   tile(-d,d);rule(c,-r+8,-d+8,2*r-16,d*2-16,a,2);
   if(!raw.noSide){rosette(c,r-61,0,34,a);B(r-110,-d+20,1,d*2-40,a);}
   txt(-23,44,raw.noSide?0:-49,2*r-(raw.noSide?50:158),f,a,1.08);break;
 case 3:
   tile(-d,d);if(!raw.noSide)wave(c,-r+21,0,95,107,a,4*p);
   txt(-24,46,raw.noSide?0:52,2*r-(raw.noSide?50:160),f,a);break;
 case 4:
   B(-r,-d,r*2,d*2,grad(c,-r,0,r,0,b+"00",b+"ef",b+"ed"));
   L(-r+24,sub?18:48,(2*r-48)*p);if(!raw.noSide)rosette(c,r-19,sub?19:48,18,a);
   txt(-27,54,0,r*2-80,f,f,1.2,true);break;
 case 5:
   ribbon(-d,d,50,b);path(c,[r-55,-d,r,-d,r-50,d,r-105,d],a,0,true);
   for(let j=0;j<3;j++)path(c,[-r+19+j*14,d,-r+69+j*14,-d],a,5);
   txt(-23,44,-11,r*2-236,f,a,.94);break;
 case 6:
   B(-r,-d,r*2,d*2,b+"e8");corners(c,-r,-d,r*2,d*2,a);
   for(let j=-4;j<=4;j++)B(15*j,-d,2,j?7:14,a);
   txt(-24,48,0,r*2-70,f,a);break;
 case 7:
   tile(-d,d);L(-r,d-5,2*r,a,5);
   if(!raw.noSide)type(c,"“",r-55,-14,148,80,a,"Georgia");
   txt(-26,44,raw.noSide?0:-39,2*r-(raw.noSide?60:132),f,a);break;
 case 8:
   tile(-d,d);
   if(!raw.noSide){
    for(let j=0;j<5;j++)B(-r+24+j*15,42-(j*12+12)*p,9,(j*12+12)*p,a);
    path(c,[-r+17,7,-r+46,-23,-r+60,-12,-r+93,-51],a,4);
   }
   txt(-25,47,raw.noSide?0:49,r*2-(raw.noSide?54:140),a,f);break;
 case 9:
   tile(-d,d);for(let j=-d+12;j<d;j+=12)B(r-68,j,2,6,a);
   for(let j=0;j<12;j++)B(r-54,-d+15+j*(2*d-30)/12,36,[2,5,3][j%3],a);
   L(-r,-d,2*r,a,6);txt(-22,48,-33,r*2-118,f,a);break;
 case 10:
   B(-r,-d,2*r,sub?119:d*2,b);B(-r,-d,16,sub?119:d*2,a);
   if(sub){B(-r+36,23,2*r-36,69,a);B(-r+9,23,17,69,a);}
   txt(-35,56,14,r*2-90,f,b);break;
 }else switch(i){
 case 1:
   for(const j of [-1,1]){L(j<0?-r:37,-147,(r-37)*p);L(j<0?-r:37,-140,(r-37)*p,a,1);}
   rosette(c,0,-144,32,a);L(-r,138,2*r*p);txt(-20,92,0,2*r-30,f,f,1.19,true);break;
 case 2:
   B(-r+16,-139,r*2,302,a);tile(-156,148);B(r-210,-184,210,29,b);
   for(let j=0;j<10;j++)B(-r+21+j*10,-136,5,12+(j%3)*6,a);
   L(-r+24,sub?48:115,(2*r-48)*p,a,4);txt(-39,94,0,2*r-94,f,a,.91);break;
 case 3:
   B(-r,-112,r*2,sub?184:226,b);B(r-22,-112,22,sub?184:226,a);
   if(sub){B(-r+30,72,r*2-30,92,a);txt(-24,116,3,r*2-104,f,b,.95);}
   else txt(-27);break;
 case 4:
   tile(-175,175);c.save();c.beginPath();c.rect(-r,-175,r*2,350);c.clip();
   for(let j=0;j<26;j++){c.globalAlpha=.14;oval(c,r*.85,-175,j*10+30,j*8+20,a,2);}
   c.restore();corners(c,-r+12,-163,r*2-24,326,a);txt(-34,89,0,r*2-95,f,a);break;
 case 5:
   tile(-170,170);
   for(let j=0;j<3;j++){
    rule(c,-r+10+j*6,-160+j*6,2*r-20-j*12,320-j*12,a,1.4);
    for(const z of [-1,1]){B(z*(r-30)-4,-90,8,180,a);oval(c,z*(r-30),-90,6,6,a);oval(c,z*(r-30),90,6,6,a);}
   }
   txt(-29,89,0,2*r-131,f,a,1.13);break;
 case 6:
   corners(c,-r,-165,2*r,330,f);
   for(let j=-12;j<=12;j++)B(j*19,-157,2,j%4?8:19,a);
   oval(c,r-40,-126,9,9,"#fe573d");txt(-31,95,0,2*r-92,f,f,1,true);break;
 case 7:
   ribbon(-137,133,110,b);
   for(let j=0;j<4;j++)path(c,[-r+12+j*15,133,-r+122+j*15,-137],a,7);
   path(c,[r-35,-137,r,-137,r-110,133,r-145,133],a,0,true);
   txt(-37,72,10,2*r-328,a,f,.97);break;
 case 8:
   tile(-171,171);
   for(const j of [-1,1]){L(-r+22,j*148,2*r-44,f,5);L(-r+22,j*138,2*r-44,f,1.5);}
   if(sub){L(-r+32,82,r*.27);L(r*.73-32,82,r*.27);}
   txt(-41,82,0,sub?r*1.34:2*r-70,f,a,1.16);break;
 case 9:
   tile(-179,179);
   for(let x=-r+15;x<r-27;x+=42)for(let y of [-162,142])B(x,y,25,19,a);
   rule(c,-r+16,-126,2*r-32,252,a);
   txt(-39,81,0,r*2-99,f,a,.93);break;
 case 10:
   tile(-159,159);B(r-93,-159,3,318,a);B(r-84,-159,1,318,a);
   for(let j=-2;j<=2;j++)rosette(c,r-42,j*60,27,a);
   L(-r+20,136,(r*2-136)*p,a);txt(-36,85,-49,2*r-164,f,a,1.14);break;
 case 11:
   B(-r,-173,r*2,346,grad(c,0,-173,0,173,b+"8c",b,b+"ba"));
   wave(c,-r*.53,-127,r*1.06,70,a,3*p);txt(-6,113,0,r*2-66,f,a);break;
 case 12:
   L(-r,-130,(r*2)*p,a,8);
   if(sub){B(-r*.61,85,r*1.22,84,a);type(c,sub,0,125,44,r*1.15,b);}
   c.shadowColor="#07101bbb";c.shadowBlur=W*.009;type(c,main,0,sub?-22:0,142,2*r-25,f,font,weight);L(-r,sub?199:129,2*r*p,a,2);break;
 }
 c.restore();
}
function drawPreviewBg(c,w,h){
 box(c,0,0,w,h,grad(c,0,0,w,h,"#293940","#5b6468","#222b35"));
 for(let i=0;i<8;i++)path(c,[w*(.1*i-.28),h,w*(.1*i+.23),0,w*(.1*i+.26),0,w*(.1*i-.25),h],"#f6e8c209",0,true);
}
window.MLGraphics={styles,byId,fonts,ready,palettes,render,defaultTiming,holdTime:tm=>tm.D/2,drawPreviewBg,isRtl};
// Cached vector plates. Only the virtual camera and light move per frame.
const plates=new Map();
function plate(i,W,H){
 const key=i+"-"+W+"-"+H;
 if(plates.has(key))return plates.get(key);
 const cv=document.createElement("canvas");cv.width=W;cv.height=H;
 const c=cv.getContext("2d");c.scale(W/1600,H/900);
 let state=i+1621;const rand=()=>((state=state*16807%2147483647)/2147483647);
 const colors=[["#0d2c31","#193d3b","#9fe0af"],["#f6e8c8","#d9bf95","#856140"],["#0b2443","#204e70","#a7dcef"],["#130f15","#59302b","#e9bf87"],["#f4f5ed","#b9cbd0","#2c555e"],["#0d131f","#21374e","#769fc9"],["#290b14","#7a2c36","#f7b384"],["#131522","#2c2b36","#fea055"]];
 const [a,b,d]=colors[i];
 box(c,0,0,1600,900,grad(c,200,0,1250,900,a,b,a));
 if(i===0){
   for(let k=0;k<4;k++){
     const x=[50,1550,1100,510][k],y=[90,520,-220,1080][k];
     for(let j=1;j<46;j++){
       c.beginPath();
       for(let l=0;l<=240;l++){
         const t=l*Math.PI/120,r=j*(13+2*Math.sin(4*t+j/19)+1.7*Math.cos(3*t)+.52*Math.sin(9*t+j*.12));
         c.lineTo(x+r*Math.cos(t),y+r*Math.sin(t)*.84);
       }
       c.closePath();c.strokeStyle=d+(j%5?"33":"60");c.lineWidth=j%5?1:2.2;c.stroke();
     }
   }
 }else if(i===1){
   for(let j=0;j<3000;j++){let x=rand()*1600,y=rand()*900;path(c,[x,y,x+rand()*55,y+rand()*3],d+"18",.8);}
   for(let j=0;j<30;j++)box(c,0,30*j,1600,1,d+"23");
   for(let j=0;j<2;j++)box(c,180+j*7,0,1.6,900,"#ac453f74");
   for(let j=0;j<9;j++){oval(c,80,38+j*102,18,18,d+"48");oval(c,80,40+j*102,14,14,a);}
   for(let j=0;j<28;j++)path(c,[1390+j*3,0,1600,140+j*4],d+"26",2);
 }else if(i===2){
   for(let j=0;j<81;j++){const color=d+(j%5?"19":"38");box(c,j*20,0,1,900,color);box(c,0,j*20,1600,1,color);}
   for(let x of [185,1390]){let y=x===185?744:118;
     for(let r of [58,119,217,234,337])oval(c,x,y,r,r,d+"99",1.3);
     for(let j=0;j<120;j++){c.save();c.translate(x,y);c.rotate(j*Math.PI/60);box(c,217,0,j%5?8:17,1.4,d+"ac");c.restore();}
     for(let j=0;j<5;j++){rule(c,x-j*60,y-j*38,120*j,76*j,d+"55");}
     path(c,[x-488,y+280,x+488,y-280],d+"90",2);
   }
 }else if(i===3){
   for(let j=0;j<220;j++){
     const x=rand()*1600;box(c,x,0,rand()*1.7,900,d+"10");
   }
   for(let j=0;j<2;j++)for(let y=0;y<920;y+=71){
     box(c,j?1490:38,y,72,40,"#100e10");rule(c,j?1490:38,y,72,40,d+"38");}
   rule(c,135,45,1330,810,d+"50",2);
   for(let j=0;j<50;j++)box(c,150+j*26,845,2,j%4?10:25,d+"aa");
 }else if(i===4){
   for(let j=0;j<10;j++){
     let x=-720+j*270;
     path(c,[x,900,x+700,0,x+970,0,x+270,900],grad(c,x,900,x+210,1050,"#ffffff22","#ffffffaa",d+"25"),0,true);
   }
   for(let j=0;j<52;j++)path(c,[j*8-405,900,420+j*8,0],d+"29");
 }else if(i===5){
   for(let j=0;j<122;j++){
     c.beginPath();
     for(let x=0;x<1620;x+=10)c.lineTo(x,550+j*3+180*Math.sin(x/274+j*.019)+86*Math.sin(x/173-j*.004));
     c.strokeStyle=d+(j%4?"55":"a4");c.lineWidth=1.4;c.stroke();
   }
   for(let j=0;j<130;j++){const r=.6+rand()*2;oval(c,rand()*1600,rand()*900,r,r,"#daeaff99");}
 }else if(i===6){
   for(let x=-100;x<1810;x+=113){
     const u=x+rand()*48;
     path(c,[x-45,0,x+114,0,u+114,900,u-45,900],grad(c,x-43,0,x+94,0,"#26091000","#210611bc",d+"29","#1d080930"),0,true);
   }
   for(let j=0;j<5;j++)rule(c,93+j*8,72+j*8,1414-16*j,756-16*j,d+"5a");
 }else{
   for(let y=0;y<940;y+=12)for(let x=0;x<1620;x+=12){
     const r=Math.max(.45,4.3*Math.pow(Math.sin(x*.002+y*.004+1.5),6));
     oval(c,x+y%24/2,y,r,r,d+"8f");
   }
   for(let j=0;j<7;j++)path(c,[-100,630+j*21,580+j*33,-30],d+"90",2);
 }
 for(let j=0;j<12000;j++)box(c,rand()*1600,rand()*900,1+rand()*2,1,rand()>.4?"#fff9ec20":"#170a1423");
 if(plates.size>=10)plates.delete(plates.keys().next().value);
 plates.set(key,c.canvas);return c.canvas;
}
function background(c,W,H,t,i,loopDur){
 const a=(loopDur&&loopDur>0)?((t/loopDur)*Math.PI*2):(t*Math.PI*2/16);
 const z=1.08+.03*Math.cos(a),x=(W-W*z)*(.5+.42*Math.sin(a+i*.9)),y=(H-H*z)*(.5+.3*Math.cos(a+i*.5));
 c.drawImage(plate(i,W,H),x,y,W*z,H*z);
 const mx=W*(.5+.38*Math.cos(a+i*.7)),my=H*(.5+.30*Math.sin(a));
 let g=c.createRadialGradient(mx,my,0,mx,my,W*.5);
 g.addColorStop(0,i===3?"#ff66225c":"#fff5dd1b");g.addColorStop(1,"#fff9e200");box(c,0,0,W,H,g);
}
window.MLGraphics.backgrounds=["خطوط الارتفاع","دفتر الأرشيف","مسقط هندسي","شريط سالب","طيات ورقية","موجة الحبر","مسرح مخملي","طباعة شبكية"].map((name,i)=>({name,id:"plate"+i,draw:(c,w,h,t,loopDur)=>background(c,w,h,t,i,loopDur)}));
function image(c,photo,x,y,w,h,t,i,fit=false){
 c.save();c.beginPath();c.rect(x,y,w,h);c.clip();
 if(photo&&photo._videoHole){
   c.save();
   c.globalCompositeOperation="destination-out";
   c.fillStyle="#000000";
   c.fillRect(x,y,w,h);
   c.restore();
   try{
     const m=c.getTransform();
     const pts=[[x,y],[x+w,y],[x,y+h],[x+w,y+h]].map(([px,py])=>[m.a*px+m.c*py+m.e,m.b*px+m.d*py+m.f]);
     const xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]);
     const r={x:Math.max(0,Math.floor(Math.min(...xs))),y:Math.max(0,Math.floor(Math.min(...ys))),w:Math.max(16,Math.ceil(Math.max(...xs)-Math.min(...xs))),h:Math.max(16,Math.ceil(Math.max(...ys)-Math.min(...ys)))};
     if(!photo._rect||r.w*r.h>photo._rect.w*photo._rect.h) photo._rect=r;
   }catch(_){}
   c.restore();
   return;
 }
 if(photo&&photo.img){
   const useFit = !!(fit || photo.fit);
   const userZoom = Math.max(1, Math.min(2.5, Number(photo.zoom) || 1));
   const panX = Number.isFinite(Number(photo.panX)) ? Math.max(0, Math.min(1, Number(photo.panX))) : 0.5;
   const panY = Number.isFinite(Number(photo.panY)) ? Math.max(0, Math.min(1, Number(photo.panY))) : 0.5;
   const kbPhase = clamp(t);
   const kbEase = 0.5 - 0.5 * Math.cos(Math.PI * kbPhase);
   const kbZoom = useFit ? (1.0 + kbEase * 0.10) : (i % 2 === 0 ? (1.02 + kbEase * 0.15) : (1.17 - kbEase * 0.14));
   const z=(useFit?Math.min:Math.max)(w/photo.w,h/photo.h)*kbZoom*userZoom,a=photo.w*z,b=photo.h*z;
   box(c,x,y,w,h,"#131b22");
   const hasCustomPan = (photo.panX != null && Math.abs(Number(photo.panX)-0.5)>0.01) || (photo.panY != null && Math.abs(Number(photo.panY)-0.5)>0.01);
   const driftX = hasCustomPan ? 0 : (i%2?1:-1)*(kbEase-.5)*.22;
   const driftY = hasCustomPan ? 0 : (i%2?-1:1)*(kbEase-.5)*.10;
   const ox = x + (w - a) * Math.max(0, Math.min(1, panX + driftX));
   const oy = y + (h - b) * Math.max(0, Math.min(1, panY + driftY));
   c.drawImage(photo.img, ox, oy, a, b);
 }else{
   box(c,x,y,w,h,grad(c,x,y,x+w,y+h,"#526773","#243238"));
   corners(c,x+12,y+12,w-24,h-24,"#fbf1d88c");
   type(c,String(i+1).padStart(2,"0"),x+w/2,y+h/2,Math.min(h*.31,98),w*.76,"#e7ecdf");
 }
 c.restore();
}
function photoScene(c,W,H,arr,t,caption,n,id,bgIdx){
 c.save();c.scale(W/1600,H/900);
 const ink="#172329",paper="#f2e5cc",gold="#ffbb62",bright="#fff8e9";
 const enter=ease(t/.25);
 const paint=(i,x,y,w,h,fit=false)=>image(c,arr[i],x,y,w,h,t,i,fit);
 const hasCustomBg = (bgIdx != null && Number(bgIdx) >= 0 && Number(bgIdx) < 8);
 const drawAnimBg=(fallbackIdx)=>{
   const idx = hasCustomBg ? Number(bgIdx) : fallbackIdx;
   if(idx >= 0 && idx < 8){ background(c,1600,900,t,idx); return true; }
   return false;
 };
 const bgOr=(fn)=>{ if(hasCustomBg){ background(c,1600,900,t,Number(bgIdx)); } else { fn(); } };
 const adaptBox=(photo,maxW,maxH)=>{
   if(photo && photo.w > 0 && photo.h > 0){
     const ar = Math.max(0.55, Math.min(2.1, photo.w / photo.h));
     let fw = maxW, fh = fw / ar;
     if(fh > maxH){ fh = maxH; fw = fh * ar; }
     return [Math.round(fw), Math.round(fh)];
   }
   return [maxW, maxH];
 };
 const headline=(x,y,sz,m,col,font=naskh)=>type(c,caption,x,y,sz,m,col,font,700);
 const multi=(x,y,w,h,gap,border,fit=false)=>{
   const rows=n>3?2:1,cols=Math.ceil(n/rows);
   for(let j=0;j<n;j++){
     const row=Math.floor(j/cols),cnt=row?n-cols:cols;
     const a=(w+gap)/cnt-gap,b=(h+gap)/rows-gap;
     const dx=x+(a+gap)*(j%cols),dy=y+(b+gap)*row+(1-ease((t-j*.017)/.22))*28;
     paint(j,dx,dy,a,b,fit);if(border)rule(c,dx,dy,a,b,border,3);
   }
 };
 if(id===1){
   paint(0,0,0,1600,900);
   box(c,0,200,1600,700,grad(c,0,220,0,900,"#07171b00","#08151bf5"));
   if(caption){box(c,1453,573,9,181*enter,gold);headline(880,670+45*(1-enter),118,1040,bright);}
   box(c,0,0,1600,44,"#0a1114");box(c,0,856,1600,44,"#0a1114");
 }else if(id===2){
   if(!drawAnimBg(-1)){
     box(c,0,0,1600,900,paper);
     for(let y=34;y<880;y+=27)box(c,0,y,1600,1,"#663d1421");
   }
   const [iw,ih]=adaptBox(arr[0],1128,caption?565:689);
   const padX=26,padTop=26,padBot=caption?126:28;
   const bw=iw+padX*2,bh=ih+padTop+padBot;
   c.save();c.translate(800,450);c.rotate(-.035+.016*t);c.shadowBlur=W*.02;c.shadowColor="#2318097a";box(c,-bw/2,-bh/2,bw,bh,bright);c.shadowBlur=0;
   paint(0,-iw/2,-bh/2+padTop,iw,ih);if(caption)headline(0,bh/2-padBot/2+8,72,iw-30,ink);
   for(let tx of [-bw*.36,bw*.36]){box(c,tx-70,-bh/2-22,140,54,"#d8b679b8");}
   c.restore();
 }else if(id===3){
   bgOr(()=>box(c,0,0,1600,900,ink));paint(0,0,0,caption?982:1600,900);
   if(caption){box(c,1004,65,2,770,gold);rosette(c,1290,266,65,gold);headline(1290,474,113,511,paper);box(c,1160,615,260*enter,3,gold);}
 }else if(id===4){
   bgOr(()=>box(c,0,0,1600,900,"#13171a"));
   for(let j=0;j<2;j++)for(let x=11;x<1600;x+=60)box(c,x,j?842:24,38,30,"#e6d6b7");
   multi(36,84,1528,caption?620:732,21,"#b9a683");headline(800,765,69,1320,paper,plex);
 }else if(id===5){
   bgOr(()=>box(c,0,0,1600,900,"#e8e5da"));
   const y0=caption?176:55;
   if(caption){headline(800,90,96,1380,ink);box(c,59,148,1482,6,ink);box(c,59,160,1482,2,ink);}
   multi(60,y0,1480,842-y0,16,null);
 }else if(id===6){
   bgOr(()=>box(c,0,0,1600,900,ink));
   paint(0,42,40,900,caption?656:820);
   for(let j=1;j<n;j++){
     let h=836/(n-1)-16;paint(j,960,40+(h+16)*(j-1),598,h);
   }
   if(caption){box(c,42,718,898,142,gold);headline(491,790,74,832,ink,sans);}
 }else if(id===7){
   bgOr(()=>box(c,0,0,1600,900,paper));
   for(let j=0;j<n;j++){
     const w=1460/n,x=70+w*j,y=caption?103:84,h=caption?609:728;
     c.save();c.translate(x+w/2,y+h/2);c.rotate((j%2?1:-1)*(.032+(1-enter)*.12));
     c.shadowColor="#39281966";c.shadowBlur=W*.008;box(c,-w/2,-h/2,w,h,bright);c.shadowBlur=0;
     paint(j,-w/2+13,-h/2+14,w-26,h-51);c.restore();
   }
   headline(800,809,83,1360,"#642f22");
 }else if(id===8){
   bgOr(()=>box(c,0,0,1600,900,"#0b2435"));
   multi(72,70,1456,caption?612:760,26,"#a3e3e3",true);
   corners(c,47,45,1506,810,"#d4ebe6");headline(800,770,76,1380,bright,plex);
 }else if(id===9){
   bgOr(()=>box(c,0,0,1600,900,ink));
   for(let j=0;j<n;j++){
     const w=1600/n,x=j*w,sk=115;
     c.save();c.beginPath();c.moveTo(x+(j?sk:0),0);c.lineTo(x+w+sk-6,0);c.lineTo(x+w-(j<n-1?sk+6:0),900);c.lineTo(x-sk,900);c.clip();
     paint(j,x-sk,0,w+2*sk,900);c.restore();
   }
   if(caption){box(c,285,658,1030,130,ink);box(c,285,658,1030,7,gold);headline(800,722,77,956,bright,sans);}
 }else if(id===10){
   drawAnimBg(0);
   const [iw,ih]=adaptBox(arr[0],1180,caption?610:700);
   const sc=.92+.08*enter;
   c.save();c.translate(800,caption?410:450);c.scale(sc,sc);
   c.shadowColor="#00000099";c.shadowBlur=42;c.shadowOffsetY=14;
   box(c,-iw/2-18,-ih/2-18,iw+36,ih+36,"#ffffff");c.shadowBlur=0;c.shadowOffsetY=0;
   paint(0,-iw/2,-ih/2,iw,ih);
   c.restore();
   if(caption){box(c,300,762,1000,82,"#0a1118d9");headline(800,804,54,940,bright,sans);}
 }else if(id===11){
   drawAnimBg(1);
   const [iw,ih]=adaptBox(arr[0],1160,caption?600:690);
   const sc=.93+.07*enter;
   c.save();c.translate(800,caption?410:450);c.scale(sc,sc);
   c.shadowColor="#000000aa";c.shadowBlur=38;c.shadowOffsetY=12;
   box(c,-iw/2-14,-ih/2-14,iw+28,ih+28,"#141b22");c.shadowBlur=0;c.shadowOffsetY=0;
   paint(0,-iw/2,-ih/2,iw,ih);
   rule(c,-iw/2-14,-ih/2-14,iw+28,ih+28,gold,4);
   rule(c,-iw/2-26,-ih/2-26,iw+52,ih+52,"#ffbb6266",2);
   c.restore();
   if(caption){headline(800,810,60,1180,bright,naskh);}
 }else if(id===12){
   drawAnimBg(4);
   const [iw,ih]=adaptBox(arr[0],1160,caption?590:680);
   const sc=.92+.08*enter;
   c.save();c.translate(800,caption?408:450);c.scale(sc,sc);
   c.shadowColor="#00000088";c.shadowBlur=44;c.shadowOffsetY=16;
   pill(c,-iw/2-22,-ih/2-22,iw+44,ih+44,24,"rgba(255,255,255,0.16)");c.shadowBlur=0;c.shadowOffsetY=0;
   c.save();c.beginPath();
   const rx=-iw/2,ry=-ih/2,rr=16;
   c.moveTo(rx+rr,ry);c.arcTo(rx+iw,ry,rx+iw,ry+ih,rr);c.arcTo(rx+iw,ry+ih,rx,ry+ih,rr);c.arcTo(rx,ry+ih,rx,ry,rr);c.arcTo(rx,ry,rx+iw,ry,rr);c.closePath();c.clip();
   paint(0,rx,ry,iw,ih);c.restore();
   c.strokeStyle="rgba(255,255,255,0.45)";c.lineWidth=3;
   c.beginPath();c.moveTo(rx+rr,ry);c.arcTo(rx+iw,ry,rx+iw,ry+ih,rr);c.arcTo(rx+iw,ry+ih,rx,ry+ih,rr);c.arcTo(rx,ry+ih,rx,ry,rr);c.arcTo(rx,ry,rx+iw,ry,rr);c.closePath();c.stroke();
   c.restore();
   if(caption){pill(c,340,762,920,76,38,"rgba(15,23,42,0.82)");headline(800,801,50,860,bright,sans);}
 }else{
   drawAnimBg(6);
   const iw=1248,ih=702;
   const sc=.94+.06*enter;
   c.save();c.translate(800,caption?408:450);c.scale(sc,sc);
   c.shadowColor="#000000b5";c.shadowBlur=48;c.shadowOffsetY=18;
   box(c,-iw/2-12,-ih/2-12,iw+24,ih+24,"#ffffff");c.shadowBlur=0;c.shadowOffsetY=0;
   paint(0,-iw/2,-ih/2,iw,ih);
   c.restore();
   if(caption){box(c,240,775,1120,76,"#0b111ad9");box(c,240,775,1120,5,gold);headline(800,814,50,1060,bright,sans);}
 }
 c.restore();
}
window.MLGraphics.photos=[
 ["شاشة عريضة","Cinema",1,1],["ألبوم قديم","Print",1,1],["فهرس المتحف","Portrait",1,1],
 ["نيجاتيف","35 mm",1,6],["غلاف الجريدة","Press",1,6],["رئيسية وتفاصيل","Story",2,5],["صور فورية","Album",2,4],["إطار كامل","Fit",1,6],["تقسيم مائل","Action",2,4],
 ["إطار أبيض متحرك","Frame",1,1],["إطار ذهبي أرشيفي","Gold",1,1],["كارت زجاجي","Glass",1,1],["إطار سينمائي","Video",1,1]
].map(([name,tag,minP,maxP],i)=>({id:i+1,name,tag,minP,maxP,draw:(c,W,H,arr,t,cap,n,bgIdx)=>photoScene(c,W,H,arr,t,cap,n,i+1,bgIdx)}));
function pill(c,x,y,w,h,r,col){
 c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.fillStyle=col;c.fill();
}
function icon(c,x,y,size,k,color,active){
 c.save();c.translate(x,y);c.scale(size/48,size/48);
 if(k===0){
   path(c,[-21,-2,-12,-2,-12,19,-21,19],color,0,true);
   c.beginPath();c.moveTo(-8,-3);c.bezierCurveTo(6,-13,-1,-23,7,-21);c.quadraticCurveTo(13,-20,8,-6);c.lineTo(18,-6);c.quadraticCurveTo(24,-6,21,3);c.lineTo(16,16);c.quadraticCurveTo(15,20,10,20);c.lineTo(-8,19);c.closePath();c.fillStyle=color;c.fill();
 }else{
   oval(c,0,16,5,6,color);oval(c,0,-15,4,6,color);
   c.beginPath();c.moveTo(-17,12);c.bezierCurveTo(-9,5,-17,-16,0,-16);c.bezierCurveTo(17,-16,9,5,17,12);c.closePath();c.fillStyle=color;c.fill();
   if(active)for(let j of [-1,1]){c.beginPath();c.moveTo(j*15,-18);c.quadraticCurveTo(j*23,-12,j*22,-3);c.strokeStyle=color;c.lineWidth=3;c.stroke();}
 }
 c.restore();
}
function callout(c,W,H,t,opt,i){
 const [w,h]=frame(c,W,H);
 const pos=opt.pos||"",p=ease(Math.min(t,1-t)/.16),arabic=opt.lang!=="en";
 const [bg,ink,accent,on,round]=[
  ["#fcfaf3","#141d23","#c92525","#ffffff",59],["#102827","#fff9e8","#9ef0bc","#102827",12],
  ["#ece3cf","#33271e","#862b24","#fff2d8",0],["#151822","#ffffff","#d7ff4a","#191d21",0],
  ["#370e19","#ffeacc","#ffbca4","#401828",16],["#193d68","#ffffff","#ffffff","#183453",44]
 ][i];
 const high=i===1||i===4;
 const liked=t>=.27,sub=t>=.54,bell=t>=.74;
 const name=opt.name||"MediaLab",label=sub?(arabic?"تم الاشتراك":"Subscribed"):(arabic?"اشترك":"Subscribe");
 c.font='700 '+(high?46:40)+'px "'+(i===2||i===4?naskh:sans)+'", "Cairo",sans-serif';
 const nameW=Math.min(460,Math.max(180,c.measureText(name).width+28));
 const r=high?Math.max(i===1?275:405,Math.round(nameW/2+110)):Math.max(415,Math.round((nameW+490)/2));
 const x=pos.includes("right")?w-r-75:pos.includes("left")?r+75:w/2;
 c.translate(x,(pos.includes("top")?184:h-181)+(1-p)*75);
 c.globalAlpha=p;c.scale(.91+p*.09,.91+p*.09);
 const y=high?29:0,button=high?0:Math.round(-r+255);
 c.shadowColor="#080e165e";c.shadowBlur=W*.009;c.shadowOffsetY=W*.004;
 if(i===3)path(c,[-r+33,-63,r,-63,r-33,63,-r,63],bg,0,true);
 else pill(c,-r,high?-100:-61,r*2,high?198:122,round,bg);
 c.shadowColor="transparent";
 if(i===2){rule(c,-r+8,-53,r*2-16,106,accent,2);for(let j=0;j<6;j++)box(c,94,-35+12*j,2,6,accent);}
 if(i===3)for(let j=0;j<3;j++)path(c,[r-10*j,-63,r-33-10*j,63],accent,5);
 if(i===4){rule(c,-r+8,-92,r*2-16,182,accent,2);for(const j of [-1,1])rosette(c,j*307,-52,30,accent);}
 if(i===5){for(let j=0;j<3;j++)oval(c,327-j*15,-31,4,4,accent);}
 if(i===1)wave(c,-182,-52,67,47,accent,t*7);
 const nameCenterX=high?(i===1?28:0):Math.round(r-nameW/2-28);
 type(c,name,nameCenterX,high?-54:0,high?46:40,high?Math.max(320,r*2-150):nameW,ink,i===2||i===4?naskh:sans);
 const hit=(time)=>1+.15*Math.sin(clamp((t-time+.04)/.105)*Math.PI);
 const bx=hit(.54);
 pill(c,button-108*bx,y-38*bx,216*bx,76*bx,Math.min(round,36),sub?ink:accent);
 type(c,label,button,y,36,185,sub?bg:on,plex);
 const likeX=high?(i===1?165:210):Math.round(button+155), bellX=high?(i===1?-165:-210):Math.round(-r+68);
 icon(c,likeX,y,51*hit(.27),0,liked?(i===0?"#2369c6":accent):ink,liked);
 icon(c,bellX,y,49*hit(.74),1,bell?accent:ink,bell);
 if(t>.15&&t<.88){
   let mx=likeX+(button-likeX)*ease((t-.32)/.21)+(bellX-button)*ease((t-.6)/.14);
   c.save();c.translate(mx+9,y+11+36*(1-ease((t-.15)/.12))+ease((t-.79)/.1)*47);
   c.globalAlpha*=clamp((.88-t)*12);
   const v=[0,0,8,46,18,33,28,51,37,46,26,28,44,26,0,0];
   path(c,v,"#161d26",6);path(c,v,"#fff",0,true);c.restore();
 }
 c.restore();
}
window.MLGraphics.likes=[["شريط القناة","Capsule"],["استوديو صوت","Podcast"],["الطبعة الورقية","Press"],["لحظة الفوز","Sport"],["تذكرة سينما","Cinema"],["موجز مباشر","Live"]].map(([name,tag],i)=>({name,tag,id:i+1,draw:(c,w,h,t,opt)=>callout(c,w,h,t,opt,i)}));
})();
