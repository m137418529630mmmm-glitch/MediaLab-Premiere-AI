// MediaLab | All type is shaped by Canvas in whole Arabic words.
// Separate namespaces keep the original IDs valid for saved projects and MCP.
(function(G,C){
"use strict";
const modern=G.render,old=G.styles,likes=G.likes;
const en=()=>document.documentElement.lang==="en";
const cap=x=>Math.max(0,Math.min(1,x)),ease=x=>1-(1-cap(x))**4;
const rtl=t=>/[؀-ۿ]/.test(t);
const list=[],fonts=["Lalezar","Changa","Aref Ruqaa","Almarai","Rakkas"];
G.fonts.push(...fonts.filter(f=>!G.fonts.includes(f)));
function family(kind,rows){
 rows.forEach(([ar,name,font,c1,c2,c3],i)=>{
   const id="edit-"+kind+"-"+(i+1);G.palettes[id]={c1,c2,c3};
   list.push({id,kind,collection:"new",index:i+101,get name(){return en()?name:ar},font,pal:id,art:i});
 });
}
family("lower",[
 ["نبض الكلام","Punchline","Lalezar","#ffda32","#171415","#ffffff"],
 ["قصاصة خبر","Press cut","Changa","#ee4935","#162129","#fff3da"],
 ["توقيع بالحبر","Ink signature","Aref Ruqaa","#edc786","#211408","#fff9e6"],
 ["بيانات الموقع","Field note","Almarai","#a5f4c6","#10231f","#ffffff"],
 ["شريط وثائقي","Documentary","IBM Plex Sans Arabic","#ff5b34","#13161c","#fffaf6"],
 ["حروف مجسمة","Pop type","Lalezar","#f55742","#21182c","#ffffff"],
 ["تحت المجهر","Focus pull","Cairo","#48d1e8","#041021","#f8fbff"],
 ["اقتباس","Pull quote","Noto Naskh Arabic","#fdba54","#2b160c","#fff3dc"]
]);
family("title",[
 ["ما بعد العاصفة","After the storm","Lalezar","#ffbd22","#150e0c","#fff9ea"],
 ["أثر على الورق","Evidence","Changa","#c62e26","#161617","#f7ebd4"],
 ["ليالي الشرق","Nocturne","Aref Ruqaa","#e9bc6a","#19140c","#fff4d7"],
 ["حدود الرحلة","Wayfinder","Almarai","#f1ac49","#13252a","#fffef4"],
 ["صالة العرض","Premiere","Rakkas","#fdda8b","#251206","#fff9df"],
 ["الوقت ينفد","Deadline","Lalezar","#e93829","#180e11","#ffffff"],
 ["فاصل رياضي","Final lap","Changa","#d1ff39","#0b1821","#ffffff"],
 ["الحكاية","The manuscript","Noto Naskh Arabic","#f6c791","#191715","#fff6e6"]
]);
for(const [key,value] of Object.entries(C.palettes))G.palettes["original-"+key]=value;
G.styles=list.concat(C.styles.map(s=>({...s,original:s,classic:true,collection:"classic",pal:"original-"+s.pal})),old.map(s=>({...s,studioIndex:s.index,id:"studio-"+s.id,index:s.index+200,collection:"studio"})));
G.byId=id=>G.styles.find(s=>s.id===id);
function box(c,x,y,w,h,f){c.fillStyle=f;c.fillRect(x,y,w,h);}
function pill(c,x,y,w,h,r,f){
 c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath();c.fillStyle=f;c.fill();
}
function shape(c,f,pts,l=0){
 c.beginPath();c.moveTo(pts[0],pts[1]);for(let j=2;j<pts.length;j+=2)c.lineTo(pts[j],pts[j+1]);
 if(l){c.lineWidth=l;c.strokeStyle=f;c.stroke();}else{c.closePath();c.fillStyle=f;c.fill();}
}
function dot(c,x,y,r,f){c.fillStyle=f;c.beginPath();c.arc(x,y,r,0,7);c.fill();}
function shadow(c,col="transparent",d=0,b=0){
 const k=c.canvas.width/1600;c.shadowColor=col;c.shadowOffsetY=d*k;c.shadowBlur=b*k;
}
function grad(c,y,h,...cols){const g=c.createLinearGradient(0,y,0,y+h);cols.forEach((v,j)=>g.addColorStop(j/(cols.length-1),v));return g;}
function type(c,text,font,size,max,x,y,col,stroke,l=0){
 c.font=(["Rakkas","Lalezar"].includes(font)?400:font==="Cairo"?900:800)+' '+size+'px "'+font+'","Cairo",sans-serif';
 c.textAlign="center";c.direction=rtl(text)?"rtl":"ltr";c.textBaseline="alphabetic";
 const m=c.measureText(text);
 const base=y+((m.actualBoundingBoxAscent||size*.73)-(m.actualBoundingBoxDescent||0))/2;
 if(stroke){c.lineJoin="round";c.lineWidth=l;c.strokeStyle=stroke;c.strokeText(text,x,base,max);}
 c.fillStyle=col;c.fillText(text,x,base,max);return m.width;
}
// Deterministic rough edges stay still between animation frames.
function paper(c,r,y,h,color,brush){
 const n=j=>Math.sin(j*174.27)*Math.cos(j*181.014);
 const p=[];
 for(let d of [-1,1])for(let j=0;j<=110;j++){
   const x=(1-j/55)*r*d;
   p.push(x,y+d*h/2+n(j+d*41)*(brush?4:9)+3*Math.cos(j*.15));
 }
 shape(c,color,p);
 if(brush)for(let j=0;j<46;j++){
   const z=y+h*n(j)*.59;
   box(c,-r+n(10*j)*50,z,2*r+n(2*j)*80,1.4+1.2*n(j),color);
 }
}
function jewel(c,x,y,r,col){
 c.save();c.translate(x,y);for(let j=0;j<4;j++){
   c.beginPath();c.moveTo(0,0);c.lineTo(0,-r);c.quadraticCurveTo(0,0,r,0);c.fillStyle=col;c.fill();c.rotate(Math.PI/2);
 }c.restore();
}
function split(t){
 const words=t.split(/\s+/);let best=1;
 for(let i=2;i<words.length;i++)if(Math.abs(words.slice(i).join(" ").length-t.length*.42)<Math.abs(words.slice(best).join(" ").length-t.length*.42))best=i;
 return [words.slice(0,best).join(" "),words.slice(best).join(" ")];
}
function render(cv,s,o={},t,tm){
 if(s.classic)return C.render(cv,s.original,{...o,font:!o.font||o.font==="Auto"?"Cairo":o.font},t,tm);
 if(s.collection==="studio")return modern(cv,s,o,t,tm);
 const c=cv.getContext("2d",{willReadFrequently:true}),W=cv.width,H=cv.height;
 c.clearRect(0,0,W,H);tm=tm||G.defaultTiming(s.kind,4);
 const qi=tm.I>0?cap(t/tm.I):1,qo=tm.O>0?cap((tm.D-t)/tm.O):1,q=Math.min(qi,qo);if(!q)return;
 const p=ease(q),sp=ease((q-.2)/.8),k=Math.min(W/1600,H/900),w=W/k,h=H/k;
 const big=s.kind==="title",i=s.art,m=G.palettes[s.pal],a=o.c1||m.c1,b=o.c2||m.c2,f=o.c3||m.c3;
 const main=String(o.text||"").trim()||(en()?"The last day":"اليوم الأخير"),sub=o.noSide?"":String(o.sub||"").trim();
 const font=o.font&&o.font!=="Auto"?o.font:(!rtl(main)&&["Aref Ruqaa","Rakkas"].includes(s.font)?"Georgia":s.font);
 const size=big?172:93;
 c.save();c.scale(k,k);c.font='800 '+size+'px "'+font+'",sans-serif';
 const r=Math.min(big?548:463,Math.max(big?286:165,c.measureText(main).width/2+20,sub?Math.min(420,sub.length*10):0));
 const edgeM=w*.045;
 const extent=r+155; // includes quote marks, paper edges, rotation and shadows
 const uScale=Math.min((w-2*edgeM)/(2*extent),Math.max(.4,Math.min(1.5,(Number(o.scale)||100)/100)));
 const posX=o.position==="right"?w-edgeM-extent*uScale:o.position==="left"?edgeM+extent*uScale:w/2;
 const posY=big?h*.475:h*.88-72*uScale;
 c.translate(posX,posY);
 const uq=cap(q), eBack=1+2.2*Math.pow(uq-1,3)+1.2*Math.pow(uq-1,2);
 if(i===0){const sc=(1.28-.28*eBack)*uScale;c.scale(sc,sc);c.rotate(.06*(1-p));}
 else if(i===1){const hw=(r+110)*p;c.beginPath();c.rect(-hw,-360,hw*2,720);c.clip();c.scale((.92+.08*p)*uScale,(.92+.08*p)*uScale);}
 else if(i===2){const hh=340*p;c.beginPath();c.rect(-r-140,-hh,2*r+280,hh*2);c.clip();c.scale((.9+.1*p)*uScale,(.9+.1*p)*uScale);}
 else if(i===3){c.translate(0,-90*(1-p));c.scale((.86+.14*eBack)*uScale,(.86+.14*eBack)*uScale);}
 else if(i===4){c.translate(0,95*(1-p));c.scale((.82+.18*p)*uScale,(.82+.18*p)*uScale);}
 else if(i===5){c.translate(150*(1-p),-40*(1-p));c.scale((.88+.12*eBack)*uScale,(.88+.12*eBack)*uScale);}
 else if(i===6){c.translate(-145*(1-p),0);c.transform(1,0,.15*(1-p),1,0,0);c.scale(uScale,uScale);}
 else if(i===7){const sc=(.78+.22*eBack)*uScale;c.scale(sc,sc);c.translate(0,30*(1-p));}
 else{c.translate(0,70*(1-p));c.scale((.85+.15*eBack)*uScale,(.85+.15*eBack)*uScale);}
 c.globalAlpha=cap(q*4);c.lineJoin="round";c.lineCap="round";
 const write=(txt,x,y,sz,col,max=2*r,out,l)=>type(c,txt,font,sz,max,x,y,col,out,l);
 const label=(y,col,sz=big?45:35)=>{if(!sub)return;c.save();c.globalAlpha*=sp;shadow(c,"#000d",3,8);type(c,sub,"IBM Plex Sans Arabic",sz,2*r,0,y+18*(1-sp),col);c.restore();};
 const shade=()=>shadow(c,"#000b",6,17);
 const line=(x,y,X,Y,col,l)=>shape(c,col,[x,y,X,Y],l);
 const [top,bottom]=split(main);
 if(big&&i===0){
   c.rotate(-.052);const half=bottom?Math.min(r*.84,Math.max(182,bottom.length*51)):r;
   shade();paper(c,half*sp,bottom?99:39,bottom?151:44,a,true);shadow(c);
   if(bottom){write(bottom,0,98,166,b,half*1.87);shade();write(top,0,-87,186,f,2*r,b,7);}
   else{shade();write(top,0,-30,203,f,2*r,b,8);}
   shadow(c);label(bottom?231:143,f);
 }else if(i===1){
   const H=big?216:123;c.rotate(-.031);shade();
   c.save();c.translate(7,H*.06);c.rotate(.064);paper(c,(r+28)*p,0,H,a);c.restore();
   shadow(c);paper(c,r+30,0,H,f);
   c.save();c.globalAlpha*=.12;
   for(let j=1;j<430;j++)box(c,Math.sin(j*17)*r,Math.cos(j*j)*H*.49,2+j%4,1,b);
   c.restore();
   write(main,0,-4,size*.86,b,2*r-20);
   for(let j of [-1,1]){c.save();c.translate(j*(r+19),-j*H*.25);c.rotate(.38*j);box(c,-18,-H*.36,36,H*.72,"rgba(197,177,132,.64)");c.restore();}
   if(sub){box(c,-r*.83,H*.57,r*1.66,big?70:52,b);label(H*.57+(big?34:24),f);}
 }else if(i===2){
   shade();
   if(big){
     c.save();c.scale(1.055,.62);const radial=c.createRadialGradient(0,0,4,0,0,r+65);radial.addColorStop(0,"#160e0455");radial.addColorStop(1,"#160e0400");box(c,-r-66,-r-66,2*r+132,2*r+132,radial);c.restore();
     const y=-158;
     for(const d of [-1,1]){
       line(d*34,y,d*r*sp,y,a,2);line(d*66,y-7,d*r*.68*sp,y-7,a,1);
       jewel(c,d*r*sp,y,10,a);
     }
     jewel(c,0,y,23,a);jewel(c,23,y-16,6,f);
   }
   write(main,0,big?-8:-9,size*1.05,f);shadow(c);
   const y=big?133:62;
   c.beginPath();c.moveTo(-r,y+5);c.quadraticCurveTo(-r*.3,y-22,r*sp,y-3);c.quadraticCurveTo(-r*.3,y-13,-r,y+5);c.fillStyle=a;c.fill();
   if(!big)jewel(c,r-20,y-3,13,a);
   label(y+(big?42:28),f);
 }else if(i===3){
   const H=big?126:73;
   shade();box(c,-r-40,-H,2*r+80,H*2,grad(c,-H,H*2,b,"#13232aec"));shadow(c);
   for(const side of [-1,1])for(const d of [-1,1])shape(c,a,[side*(r+40),d*(H-23),side*(r+40),d*H,side*(r+15),d*H],4);
   for(let j=-12;j<=12;j++){const x=j*r/13;box(c,x,-H+1,2,j%3?5:12,a);}
   const x=(r+40)*(rtl(main)?1:-1);
   dot(c,x,0,33,b);dot(c,x,0,24,a);dot(c,x,0,16,b);dot(c,x,0,7,a);
   write(main,0,2,size*.81,f,2*r-14);
   label(H+36,a);
 }else if(big&&i===4){
   const gold=grad(c,-98,206,f,a,"#a66420",f,a);
   shade();for(let j=9;j>0;j--)write(main,j*.4,j,size*1.16,b);
   shadow(c);write(main,0,0,size*1.16,gold,2*r,a,1.5);
   const y=132;for(const d of [-1,1]){line(12*d,y,d*r*sp,y,a,2);jewel(c,d*r*.76,y,9,f);}
   jewel(c,0,y,19,f);label(192,f);
 }else if(!big&&i===4){
   const dir=rtl(main)?1:-1;
   shade();box(c,-r-33,-61,2*r+66,122,b);shadow(c);
   box(c,(r+29)*dir-6,-61,12,122,a);
   if(sub){const sw=Math.min(r*2,Math.max(200,sub.length*21)),sx=dir*(r+34-sw/2);
     box(c,sx-sw/2,-114,sw,53,a);type(c,sub,"Cairo",32,sw-25,sx,-88,f);}
   write(main,0,0,size*.86,f);
 }else if(i===5){
   c.rotate(-.083);shade();const depth=big?18:11;
   for(let j=depth;j>0;j-=2){write(main,-j,j,size*1.23,a,2*r,j===depth?b:a,j===depth?16:8);shadow(c);}
   write(main,0,0,size*1.23,f,2*r,b,10);
   for(let j=0;j<3;j++){const x=r+10+25*j,y=-(big?90:49)+15*j;line(x,y,x+22*sp,y-34*sp,a,8);}
   label(big?164:99,f);
 }else if(i===6){
   if(big){
     c.save();c.transform(1,0,-.23,1,0,0);shade();box(c,-r-52,-119,(2*r+104)*p,238,b);shadow(c);
     for(let j=0;j<3;j++)box(c,-r-52-j*13,-119,10,238,a);
     box(c,-r+10,119,2*r+35,10,a);
     for(let j=0;j<13;j++)for(let l=0;l<4;l++)dot(c,r-71+j*9,-117+l*10,1+l*.55,a);c.restore();
     write(main,0,0,size*.91,f);label(184,f);
   }else{
     shade();write(main,0,0,size*.92,f,2*r,b,6);shadow(c);
     for(const d of [-1,1])shape(c,a,[d*(r-32),d*58,d*(r+7),d*58,d*(r+7),d*21],6);
     label(95,f);
   }
 }else if(i===7){
   shade();const y=big?125:62;
   for(let d of [-1,1]){
     c.save();c.translate(d*(r+43),-d*y*.51);if(d===-1)c.rotate(Math.PI);
     for(let j=0;j<2;j++){const x=j*(big?47:30);dot(c,x,0,big?21:13,a);c.beginPath();c.moveTo(x+(big?20:12),1);c.quadraticCurveTo(x+17,-40,x-20,-50);c.quadraticCurveTo(x+1,-30,x-10,0);c.fillStyle=a;c.fill();}c.restore();
   }
   write(main,0,0,size,f);if(sub){line(-42,y,42,y,a,4);label(y+44,f);}
 }else{
   shade();
   if(bottom){
     const dir=rtl(main)?1:-1;c.font='400 100px "'+font+'"';
     const aa=c.measureText(top).width,bb=c.measureText(bottom).width;
     const u=(2*r-25)*aa/(aa+bb),v=2*r-25-u;
     write(top,dir*(r-u/2),0,size*1.13,f,u,b,10);write(bottom,-dir*(r-v/2),0,size*1.13,a,v,b,10);
   }else write(main,0,0,size*1.13,a,2*r,b,10);
   label(95,f);
 }
 c.restore();
}
G.render=render;
function icon(c,kind,col){
 if(kind===0){
   pill(c,-28,-6,10,31,3,col);
   c.beginPath();c.moveTo(-14,-5);c.bezierCurveTo(9,-25,-4,-32,7,-30);c.quadraticCurveTo(17,-28,9,-9);c.lineTo(23,-9);c.quadraticCurveTo(31,-9,27,1);c.lineTo(21,20);c.quadraticCurveTo(20,26,12,26);c.lineTo(-14,23);c.fillStyle=col;c.fill();
 }else{
   dot(c,0,-22,6,col);dot(c,0,19,7,col);
   c.beginPath();c.moveTo(-25,14);c.bezierCurveTo(-11,3,-26,-23,0,-23);c.bezierCurveTo(26,-23,11,3,25,14);c.closePath();c.fillStyle=col;c.fill();
 }
}
function social(c,W,H,t,o={},i){
 const u=Math.min(W/1600,H/900),w=W/u,h=H/u,p=ease(Math.min(t/.16,(1-t)/.13)),pos=o.pos||"bottom-center";
 const ar=o.lang!=="en",done=t>.54,n=o.name||"MediaLab",name=done?(ar?"تم الاشتراك":"Subscribed"):(ar?"اشترك":"Subscribe");
 const red=["#ee2738","#fc552d","#ffd950","#f83b34"][i],ink=["#151922","#161a22","#191727","#201214"][i],white=i===2?"#fffbe9":"#ffffff";
 c.save();c.scale(u,u);c.translate(pos.endsWith("right")?w-498:pos.endsWith("left")?498:w/2,(pos.startsWith("top")?h*.195:h*.8)+85*(1-p));
 const uSoc=Math.max(.4,Math.min(1.5,(Number(o.scale)||100)/100));c.globalAlpha*=cap(p*2);c.scale((.8+.2*p)*uSoc,(.8+.2*p)*uSoc);
 const beat=x=>1+.19*Math.sin(Math.PI*cap((t-x+.025)/.115));
 c.font='800 36px "Almarai","Cairo",sans-serif';
 const measW=Math.min(440,Math.max(170,c.measureText(n).width+26));
 const half0=Math.round((measW+610)/2);
 const x=i===0?Math.round(half0-285):0,l=i===0?Math.round(half0-480):-223,r=i===0?Math.round(half0-76):223,y=i===0?0:29;
 const text=(s,xx,yy,sz,m,f)=>type(c,s,"Almarai",sz,m,xx,yy,f);
 shadow(c,"#0008",9,20);
 if(i===0){
   pill(c,-half0,-68,half0*2,136,68,white);shadow(c);
   pill(c,-half0+26,-30,78,60,19,red);shape(c,white,[-half0+56,-15,-half0+56,15,-half0+81,0]);
   const nameCx=-half0+122+measW/2;
   text(n,nameCx,0,36,measW,ink);box(c,-half0+136+measW,-25,2,50,"#d7dbe4");
 }else if(i===1){
   const hw1=Math.max(330,Math.round(measW/2+155));
   pill(c,-hw1,-109,hw1*2,222,43,ink);shadow(c);
   pill(c,-hw1+2,-107,hw1*2-4,218,41,grad(c,-108,220,"#424757","#252835","#10111a"));
   const waveStart=Math.max(165,Math.round(measW/2+24));
   for(const d of [-1,1])for(let j=0;j<7;j++){const b=6+Math.sin(j*1.4+t*21)*4;box(c,d*(waveStart+j*11),-64-b,5,2*b,red);}
   text(n,0,-64,40,Math.max(320,measW),white);
 }else if(i===2){
   const hw2=Math.max(230,Math.round(measW/2+42));
   c.rotate(-.052);paper(c,hw2,-65,86,white);shadow(c);text(n,0,-68,41,hw2*1.85,ink);
 }else{
   const hw3=Math.max(210,Math.round(measW/2+24));
   text(n,0,-70,44,hw3*1.9,white);shadow(c);
   for(const d of [-1,1])shape(c,red,[d*(hw3+12),-70,d*(hw3+58),-70],4);
 }
 c.save();c.translate(x,y);c.scale(beat(.54),beat(.54));
 const color=done?(i===0?ink:white):red;
 const R=[41,21,6,55][i];
 shadow(c,"#0007",4,7);
 if(i===2){pill(c,-140,-48,280,112,R,ink);shadow(c);pill(c,-134,-47,268,103,R,ink);}
 else if(i===3){pill(c,-143,-54,286,122,R,done?"#858591":"#9c1317");shadow(c);}
 pill(c,-132,-48,264,96,R,color);shadow(c);
 if(i===3)edge();
 function edge(){pill(c,-110,-42,220,5,2,"#ffffff63");}
 text(name,0,0,39,219,i===2||done&&i!==0?ink:white);c.restore();
 for(const j of [0,1]){
   const at=j?.75:.28,hit=t>at,v=cap((t-at)*9);
   c.save();c.translate(j?r:l,y);c.scale(beat(at),beat(at));
   if(i!==0){shadow(c,"#0008",6,10);dot(c,0,i===3?8:4,56,ink);shadow(c);dot(c,0,0,52,hit?red:white);}
   if(j)c.rotate(Math.sin(v*15)*(1-v)*.48);
   icon(c,j,hit?(i===2?ink:i===0?red:white):ink);
   if(hit&&v<1){c.globalAlpha*=1-v;for(let a=0;a<10;a++){c.rotate(Math.PI/5);box(c,-3,50+v*45,6,17,red);}}
   c.restore();
 }
 if(t>.14&&t<.92){
   const k=ease((t-.31)/.225),m=ease((t-.585)/.165);
   c.translate(l+(x-l)*k+(r-x)*m+7,9+y+62*(1-ease((t-.14)/.14))+68*ease((t-.81)/.11)+16*Math.sin((k+m)*Math.PI));
   c.globalAlpha*=cap((.92-t)/.11);c.lineJoin="round";
   const pts=[0,0,7,45,17,35,30,57,42,50,29,30,46,28,0,0];
   shape(c,ink,pts,7);shape(c,white,pts);
 }
 c.restore();
}
G.likes=[["واجهة القناة","Channel strip"],["موجة صوت","Soundstage"],["ملصق ورقي","Sticker"],["زر مجسّم","Push button"]].map(([ar,tag],i)=>({collection:"new",id:i+101,get name(){return en()?tag:ar},tag,draw:(c,w,h,t,o)=>social(c,w,h,t,o,i)})).concat(C.likes.map(x=>({...x,collection:"classic"})),likes.map(x=>({...x,id:x.id+200,collection:"studio"})));
function labels(arr,names,arabic=false){
 const terms=names.split("|");
 arr.forEach((entry,i)=>{
   const original=entry.name;
   Object.defineProperty(entry,"name",{configurable:true,enumerable:true,get(){return en()!==arabic?terms[i]||original:original}});
 });
}
labels(G.styles.filter(s=>s.classic),"زجاج شفاف|إحصائية|شريط تحريري|شريط كلاسيكي|سهم|زاوية مقصوصة|أيقونة منفصلة|شريط الأخبار|تسطير متحرك|قلم التحديد|إطار خطي|تلاشي لوني|كبسولة|شريط مائل|زوايا|زخرفة ماسية|راية|شريط لاصق|فقاعة كلام|صعود|خط المنتصف|لمعة زجاجية|نيون|اسم المستخدم|زر الاشتراك|دبوس الموقع|شريط اقتباس|بطاقات متتالية|زجاج مصنفر|ستارة|أسهم ثلاثية|حروف عريضة|خط فرشاة|لونان|صعود الستار|إطار رفيع|حروف مفرغة|إطار عريض|كشف مزدوج|سينما عريضة|لمعة متحركة|شريط مخطط|ارتداد|لافتة نيون|تقريب|تقليب الكلمات|تحديد سينمائي|تساقط الحروف|قطر مائل|بقعة ضوء|فتح الستار|بكسلات|موجة|انزلاق مزدوج|عدسة|قوس عربي|بطاقة توضيحية|أرشيف|بوابة وثائقية|قصاصة جريدة|تذكرة سينما|زخرفة ذهبية|اقتباس صحفي|موجة بودكاست|بطاقة وثائقية|لوحة التصوير",true);
labels(G.styles.filter(s=>s.collection==="studio"),"Correspondent|Museum|Audio frequency|Guest signature|Scoreboard|Observation|Press quote|Stock index|Admission|Field report|Atlas|Open file|Breaking news|Terrain|Curtain|Documentary|Against time|First edition|Opening night|Manuscript|Waveform|Final scene");
labels(G.photos,"Widescreen|Vintage album|Museum index|Negative|Front page|Lead and details|Instant film|Full frame|Diagonal|Animated white frame|Gold archive frame|Glass card|Cinema frame");
labels(G.backgrounds,"Contour lines|Archive ledger|Blueprint|Film negative|Paper folds|Ink wave|Velvet|Halftone");
labels(window.MLTransitions.styles,"Film burn|Map sweep|Sports|Shutter|Ink press|Film strip|Paper fold|Curtain|Flash|Charcoal");
labels(G.likes.filter(s=>s.collection==="classic"),"White bar|Frosted glass|Cinema red|White cursor|Outline|Channel card|Compact|Broadcast glass");
labels(G.likes.filter(s=>s.collection==="studio"),"Capsule|Podcast|Press|Sport|Cinema|Live");
})(window.MLGraphics,window.MLClassic);
