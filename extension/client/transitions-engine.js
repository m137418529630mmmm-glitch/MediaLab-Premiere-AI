// Every overlay clears at both tails and masks the edit at the midpoint.
(function(){
"use strict";
const names=["حرق نيجاتيف","خريطة المسح","نشرة رياضية","غالق العدسة","حبر المطبعة","شريط الفيلم","طي الورق","ستارة المسرح","نبضة ضوئية","تدرج الفحم"];
const styles=names.map((name,i)=>({name,id:"trans-"+(i+1),index:i+1}));
function render(cv,st,p,colors){
 const c=cv.getContext("2d",{willReadFrequently:true}),w=cv.width,h=cv.height;
 c.clearRect(0,0,w,h);if(p<=0||p>=1)return;
 const i=st.index,t=Math.min(1,Math.min(p,1-p)*2.1),v=t*t*(3-2*t);
 const [b,a,f]=[
 ["#8c2211","#fd8852","#fff7c4"],["#103b43","#74c9b8","#d2e9da"],["#1d252b","#e2f941","#faf9f2"],
 ["#161c22","#475561","#8ca7b6"],["#ece1c7","#ae2a20","#2d2924"],["#231a1a","#edaf59","#f4e2bd"],
 ["#d5d3c9","#8997a2","#fffdf4"],["#470f20","#aa4750","#f0b779"],["#ffdaa1","#ffba84","#fffcee"],["#0a0f15","#294055","#24363e"]
 ][i-1];
 c.save();c.scale(w/1600,h/900);
 const rect=(x,y,l,z,col)=>{c.fillStyle=col;c.fillRect(x,y,l,z);};
 const gradient=(x,y,r,s,...cols)=>{const g=c.createLinearGradient(x,y,r,s);cols.forEach((v,j)=>g.addColorStop(j/(cols.length-1),v));return g;};
 if(i===1||i===9||i===10){
   c.globalAlpha=v;
   if(i===1){
     const x=p*2000-180,g=c.createRadialGradient(x,680,0,x,680,1280);
     g.addColorStop(0,f);g.addColorStop(.28,a);g.addColorStop(.64,b);g.addColorStop(1,"#320d22");rect(0,0,1600,900,g);
     for(let j=0;j<6;j++)rect(x-350+j*59,0,j+2,900,"#fff7da30");
   }else if(i===9){
     const y=150+600*p;rect(0,0,1600,900,gradient(0,0,0,900,b,f,b));rect(0,y-9,1600,18,"#ffffff");
     rect(0,0,1600,900,gradient(0,y-120,0,y+120,a+"00","#ffffff",a+"00"));
   }else rect(0,0,1600,900,gradient(0,0,1600,900,b,a,b));
 }else if(i===4){
   rect(0,0,1600,900,b);
   c.translate(800,450);c.rotate(p*1.4);
   for(let j=0;j<9;j++){
     c.rotate(Math.PI*2/9);
     c.beginPath();c.moveTo(0,0);c.lineTo(1120,0);c.lineTo(1120,940);c.closePath();
     c.fillStyle=gradient(0,0,0,600,b,a);c.fill();c.strokeStyle=f;c.lineWidth=2;c.stroke();
   }
   if(v<1){c.globalCompositeOperation="destination-out";c.beginPath();c.arc(0,0,940*(1-v),0,7);c.fillStyle="#000";c.fill();}
 }else if(i===8){
   for(let j=0;j<2;j++){
     c.save();if(j){c.translate(1600,0);c.scale(-1,1);}
     const x=v*825;
     rect(0,0,x,900,b);
     for(let n=0;n<10;n++){let l=x/10;rect(n*l,0,l,900,gradient(n*l,0,n*l+l,0,b,a,b));}
     rect(x-12,0,5,900,f);rect(x-24,0,1,900,f);c.restore();
   }
 }
 else if(i===5){
   const x=1820*p*2-130;
   if(p>=.5){c.translate(1600,0);c.scale(-1,1);}
   const end=p<.5?x:1820*(1-p)*2-130;
   rect(0,0,end-90,900,b);
   for(let j=0;j<8;j++)for(let k=0;k<61;k++){
     c.beginPath();c.arc(end-90+j*15,k*15,12-j*1.58,0,7);c.fillStyle=j<5?b:a;c.fill();
   }
   rect(end-230,0,7,900,a);rect(end-248,0,3,900,f);
 }else if(i===6){
   const y=1110*v-110;
   if(p>=.5){c.translate(0,900);c.scale(1,-1);}
   rect(0,0,1600,y,b);rect(0,y-102,1600,4,a);
   for(let x=0;x<1600;x+=82)rect(x+4,y-75,48,41,f);
   for(let j=1;j<6;j++)rect(0,y-180*j,1600,3,a+"66");
 }else if(i===7){
   for(let j=0;j<8;j++){
     const x=j*200,h=Math.min(1,Math.max(0,v*1.41-.054*j))*904;
     rect(x-1,p<.5?0:900-h,202,h,gradient(x,0,x+200,0,a,b,f));
   }
 }else{
   if(p>=.5){c.translate(1600,0);c.scale(-1,1);}
   if(i===3)c.transform(1,0,-.34,1,0,0);
   const x=(i===3?2220:1880)*v-110;
   rect(-1,0,x+1,900,b);
   if(i===2){
     for(let j=0;j<17;j++){c.beginPath();c.arc(x-390,450,16+j*21,0,7);c.strokeStyle=a+"64";c.lineWidth=2;c.stroke();}
     rect(x-30,0,6,900,a);
     for(let j=0;j<46;j++)rect(x-24,j*20,j%5?15:24,2,f);
   }else if(i===3){
     for(let j=0;j<4;j++)rect(x-j*45,0,24,900,j===1?f:a);
     rect(x-420,0,210,900,a);
   }
 }
 c.restore();
}
window.MLTransitions={styles,render,byId:id=>styles.find(s=>s.id===id)};
})();
