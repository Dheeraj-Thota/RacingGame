'use strict';
const standIns={},$=id=>document.getElementById(id)||standIns[id]||(standIns[id]=(()=>{const e=document.createElement('div');e.append(document.createElement('b'));return e;})()), view=$('view'),out=view.getContext('2d'),map=$('map');
let W=128,H=48;const source=document.createElement('canvas');source.width=W;source.height=H;const g=source.getContext('2d',{willReadFrequently:true});
const road=Race.circuit(TRACK),L=road.length,N=road.points.length,step=road.step,half=Race.HALF,pi=Math.PI,TAU=2*pi,clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),wrap=(v,n)=>((v%n)+n)%n,ang=a=>wrap(a+pi,TAU)-pi;
const track=road.points,at=road.at;
function pos(p,d,h=0){return [p.x+p.rx*d,p.y+h,p.z+p.rz*d]}
function rng(seed){let t=Math.sin(seed*127.1+311.7)*43758.5453;return t-Math.floor(t)}
let challenge=Race.challenge(),carState=Race.initial(challenge),s=carState.s,d=0,v=carState.v,heading=0,steer=0,elapsed=0,active=false,paused=false,hit=0,keys={};
// Depth-buffered 3D mesh renderer. The final framebuffer is sampled into ASCII.
const raster=document.createElement('canvas');raster.width=1920;raster.height=1080;let gl=null;try{if(!new URLSearchParams(location.search).has('cpu'))gl=raster.getContext('webgl',{antialias:false,preserveDrawingBuffer:false,alpha:false,powerPreference:'high-performance'});}catch(e){console.warn('GPU unavailable',e);}function useCPU(error){if(error)console.warn('Switching to CPU renderer',error);gl=null;raster.remove();view.style.display='block';}if(gl){raster.id='gpuview';raster.style.cssText='display:block;width:100%;height:auto;max-height:100vh;object-fit:contain';view.before(raster);view.style.display='none';}
const vs=`attribute vec3 aPosition;attribute vec3 aColor;uniform vec3 uEye;uniform vec3 uRight;uniform vec3 uUp;uniform vec3 uForward;uniform vec2 uFocal;varying vec3 vColor;varying float vDepth;varying vec3 vWorld;void main(){vWorld=aPosition;vec3 d=aPosition-uEye;float z=dot(d,uForward);float x=dot(d,uRight);float y=dot(d,uUp);gl_Position=vec4(x*uFocal.x,y*uFocal.y+0.06*z,z*1.00002-0.50,z);vColor=aColor;vDepth=z;}`;
const fs=`precision highp float;varying vec3 vColor;varying float vDepth;varying vec3 vWorld;uniform vec3 uEye;uniform vec3 uNear;
float hash(vec3 p){return fract(sin(dot(p,vec3(127.1,311.7,74.7)))*43758.5453);}
float noise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
void main(){if(uNear.y>0.&&vWorld.y>uNear.z){float dd=distance(vWorld,uEye);if(dd<uNear.y&&clamp((dd-uNear.x)/(uNear.y-uNear.x),0.,1.)<fract(sin(dot(floor(gl_FragCoord.xy),vec2(12.9898,78.233)))*43758.5453))discard;}vec3 c=vColor;bool green=c.g>c.r*1.28&&c.g>c.b*1.35;bool grey=abs(c.r-c.b)<.12&&abs(c.g-c.r)<.08&&c.r>.22&&c.r<.72;float tex=noise(vWorld*(green?3.6:12.));float broad=noise(vWorld*.47);float f=green?.70+.48*tex+.24*broad:grey?.83+.27*tex+.12*broad:.98+.04*tex;float fog=1.0-exp(-max(vDepth,0.0)*.00032);gl_FragColor=vec4(mix(c*f,vec3(.60,.76,.94),fog),1.0);}`;
function shader(kind,src){let sh=gl.createShader(kind);gl.shaderSource(sh,src);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));return sh;}let program,loc={},buffer,staticBuffer;if(gl){try{program=gl.createProgram();gl.attachShader(program,shader(gl.VERTEX_SHADER,vs));gl.attachShader(program,shader(gl.FRAGMENT_SHADER,fs));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));gl.useProgram(program);for(let n of ['aPosition','aColor'])loc[n]=gl.getAttribLocation(program,n);for(let n of ['uEye','uRight','uUp','uForward','uFocal','uNear'])loc[n]=gl.getUniformLocation(program,n);buffer=gl.createBuffer();staticBuffer=gl.createBuffer();gl.enable(gl.DEPTH_TEST);gl.clearColor(0,0,0,0);}catch(e){useCPU(e);}}let verts=[];
const sub=(a,b)=>a.map((x,i)=>x-b[i]), cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0),norm=a=>{let l=Math.hypot(...a)||1;return a.map(x=>x/l)},sun=norm([-.65,.72,-.42]);
// Hot path (every mesh, every frame for the car): plain arithmetic, no temporary arrays.
const GLOSS=norm([-.32,.91,-.25]);
function tri(a,b,c,color,flat=false){const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=c[0]-a[0],vy=c[1]-a[1],vz=c[2]-a[2];let nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;const l=Math.sqrt(nx*nx+ny*ny+nz*nz)||1;nx/=l;ny/=l;nz/=l;
 const light=flat?1:.48+.68*Math.abs(nx*sun[0]+ny*sun[1]+nz*sun[2]),c0=color[0],c1=color[1],c2=color[2],spec=!flat&&c0>.63&&c1>.12&&c1<.6&&c2<.15?Math.pow(Math.abs(nx*GLOSS[0]+ny*GLOSS[1]+nz*GLOSS[2]),14)*.28:0;
 const r=clamp(c0*light+.008+spec,0,1),g=clamp(c1*light+.008+spec,0,1),bl=clamp(c2*light+.023+spec*.9,0,1);
 verts.push(a[0],a[1],a[2],r,g,bl,b[0],b[1],b[2],r,g,bl,c[0],c[1],c[2],r,g,bl);}
function quad(a,b,c,d,color,flat=false){tri(a,b,c,color,flat);tri(a,c,d,color,flat);}
const paint={road:[.30,.31,.34],grass:[.24,.76,.10],darkgrass:[.12,.44,.05],white:[1,.99,.95],red:[.97,.08,.04],steel:[.77,.83,.89],bark:[.48,.31,.16]};
function bank(p){return .075*Math.sin(p.x*.006+p.z*.003)+.035*Math.sin(p.z*.018);}
// Roadside terrain and trees must never sit on another stretch of road (inside of bends, hairpins,
// parallel sections). A spatial hash of the centreline answers "is this point on some other road?".
const HASH=16,roadHash=new Map();track.forEach((p,i)=>{p.idx=i;const key=Math.floor(p.x/HASH)+','+Math.floor(p.z/HASH);(roadHash.get(key)||roadHash.set(key,[]).get(key)).push(i);});
function nearOtherRoad(x,z,idx,clear){const r=Math.ceil(clear/HASH),cx=Math.floor(x/HASH),cz=Math.floor(z/HASH),c2=clear*clear;
 for(let i=-r;i<=r;i++)for(let j=-r;j<=r;j++){const list=roadHash.get((cx+i)+','+(cz+j));if(!list)continue;for(const k of list){const di=Math.abs(k-idx),near=Math.min(di,N-di);if(near<=5)continue;const q=track[k],dx=q.x-x,dz=q.z-z;if(dx*dx+dz*dz<c2)return true;}}return false;}
// How far terrain may extend sideways from each point before it would reach another stretch of road.
const sideExtent=track.map((p,i)=>[-1,1].map(side=>{for(let x=8;x<=200;x+=4)if(nearOtherRoad(p.x+p.rx*side*x,p.z+p.rz*side*x,i,7.7))return x;return 200;}));
const extentAt=(i,side)=>{const n=N,e=sideExtent[i%n][side>0?1:0],f=sideExtent[(i+1)%n][side>0?1:0],g=sideExtent[(i+n-1)%n][side>0?1:0];return Math.min(e,f,g);};
// Continuous terrain. Height is a function of world position, so every strip, the far ribbon and the
// landscape mesh agree where they meet. A coarse field holds each point's distance to the nearest road
// and a smoothed road elevation; hills grow with that distance and ridges rise towards the horizon.
const sstep=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
const TG=32,TM=3400;let tbx0=Infinity,tbx1=-Infinity,tbz0=Infinity,tbz1=-Infinity;for(const p of track){tbx0=Math.min(tbx0,p.x);tbx1=Math.max(tbx1,p.x);tbz0=Math.min(tbz0,p.z);tbz1=Math.max(tbz1,p.z);}
const fx0=tbx0-TM,fz0=tbz0-TM,fnx=Math.ceil((tbx1-tbx0+2*TM)/TG)+1,fnz=Math.ceil((tbz1-tbz0+2*TM)/TG)+1,fieldD=new Float32Array(fnx*fnz),fieldE=new Float32Array(fnx*fnz);
(()=>{const near=new Int32Array(fnx*fnz).fill(-1),dist=(c,k)=>{const q=track[k],x=fx0+(c%fnx)*TG-q.x,z=fz0+Math.floor(c/fnx)*TG-q.z;return Math.hypot(x,z);};
 track.forEach((p,k)=>{const c=Math.round((p.z-fz0)/TG)*fnx+Math.round((p.x-fx0)/TG);if(near[c]<0||dist(c,k)<dist(c,near[c]))near[c]=k;});
 const relax=(c,n)=>{const k=near[n];if(k>=0&&(near[c]<0||dist(c,k)<dist(c,near[c])))near[c]=k;};
 for(let pass=0;pass<2;pass++){for(let z=0;z<fnz;z++)for(let x=0;x<fnx;x++){const c=z*fnx+x;if(x>0)relax(c,c-1);if(z>0){relax(c,c-fnx);if(x>0)relax(c,c-fnx-1);if(x<fnx-1)relax(c,c-fnx+1);}}
  for(let z=fnz-1;z>=0;z--)for(let x=fnx-1;x>=0;x--){const c=z*fnx+x;if(x<fnx-1)relax(c,c+1);if(z<fnz-1){relax(c,c+fnx);if(x<fnx-1)relax(c,c+fnx+1);if(x>0)relax(c,c+fnx-1);}}}
 for(let c=0;c<fnx*fnz;c++){fieldD[c]=dist(c,near[c]);fieldE[c]=track[near[c]].y;}
 const tmp=new Float32Array(fnx*fnz),R=5; // three box blurs ≈ a gaussian: no steps where two stretches of road meet
 for(let it=0;it<3;it++){for(let z=0;z<fnz;z++){let acc=0,n=0;for(let x=-R;x<fnx+R;x++){if(x+R<fnx){acc+=fieldE[z*fnx+x+R];n++;}if(x-R-1>=0){acc-=fieldE[z*fnx+x-R-1];n--;}if(x>=0&&x<fnx)tmp[z*fnx+x]=acc/n;}}
  for(let x=0;x<fnx;x++){let acc=0,n=0;for(let z=-R;z<fnz+R;z++){if(z+R<fnz){acc+=tmp[(z+R)*fnx+x];n++;}if(z-R-1>=0){acc-=tmp[(z-R-1)*fnx+x];n--;}if(z>=0&&z<fnz)fieldE[z*fnx+x]=acc/n;}}}})();
function sampleField(f,x,z){const u=clamp((x-fx0)/TG,0,fnx-1.001),v=clamp((z-fz0)/TG,0,fnz-1.001),i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j,c=j*fnx+i;
 return (f[c]*(1-a)+f[c+1]*a)*(1-b)+(f[c+fnx]*(1-a)+f[c+fnx+1]*a)*b;}
function terrainH(x,z,D){const amp=sstep(30,240,D),ox=Math.max(0,tbx0-x,x-tbx1),oz=Math.max(0,tbz0-z,z-tbz1),out=Math.hypot(ox,oz);
 let h=sampleField(fieldE,x,z);
 if(amp>0)h+=amp*(72*(noise2(x/680+11,z/680+3)-.34)+24*(noise2(x/250+5,z/250+17)-.45)+6*(noise2(x/95,z/95)-.5));
 if(out>700)h+=sstep(700,2800,out)*(170+210*noise2(x/1100+31,z/1100+7)); // distant Eifel ridges close the horizon
 return h;}
const roadDist=(x,z,d)=>Math.min(Math.abs(d),sampleField(fieldD,x,z));
// Near the road the ground is the road's own level (with its banking); further out it blends into the landscape.
function ground(p,d){const near=p.y+bank(p)*clamp(d,-8,8),a=Math.abs(d);if(a<=24)return near;
 const x=p.x+p.rx*d,z=p.z+p.rz*d,D=roadDist(x,z,d),t=sstep(24,85,D);return t>0?near+(terrainH(x,z,D)-near)*t:near;}
// Smooth (per-vertex) lighting for terrain, so hills read as continuous slopes rather than facets.
const litRGB=(c,n)=>{const l=.48+.68*Math.abs(dot(n,sun));return c.map((x,i)=>clamp(x*l+(i===2?.023:.008),0,1));};
function grassAt(x,z,far=0){const v=.86+.22*noise2(x/41,z/41)+.08*noise2(x/9,z/9),f=sstep(.56,.68,noise2(x/430+3,z/430+9))*sstep(60,180,far);
 return [(.27-.15*f)*v,(.74-.40*f)*v,(.11-.04*f)*v];}
function groundNormal(p,d){const s0=(p.idx??0)*step,A=wp(p,d-2),B=wp(p,d+2),C=wp(at(wrap(s0-3,L)),d),E=wp(at(wrap(s0+3,L)),d);return norm(cross(sub(B,A),sub(E,C)));}
function triV(a,b,c,ca,cb,cc){verts.push(a[0],a[1],a[2],ca[0],ca[1],ca[2],b[0],b[1],b[2],cb[0],cb[1],cb[2],c[0],c[1],c[2],cc[0],cc[1],cc[2]);}
function cone(base,r,h,c,sides=5,phase=0){const top=[base[0],base[1]+h,base[2]];for(let k=0;k<sides;k++){const a=phase+k*TAU/sides,b=phase+(k+1)*TAU/sides;tri([base[0]+r*Math.cos(a),base[1],base[2]+r*Math.sin(a)],top,[base[0]+r*Math.cos(b),base[1],base[2]+r*Math.sin(b)],c);}}
// Grass strip with per-vertex shade and colour; a skirt on an open outer edge hides any seam with the landscape below.
function grassStrip(a,b,x1,x2,h,skirt){const P=[[a,x1],[b,x1],[b,x2],[a,x2]].map(([p,x])=>{const w=wp(p,x,h),D=roadDist(w[0],w[2],x);return [w,litRGB(grassAt(w[0],w[2],D),groundNormal(p,x))];});
 triV(P[0][0],P[1][0],P[2][0],P[0][1],P[1][1],P[2][1]);triV(P[0][0],P[2][0],P[3][0],P[0][1],P[2][1],P[3][1]);
 if(skirt){const lo=q=>[q[0],q[1]-40,q[2]];triV(P[3][0],P[2][0],lo(P[2][0]),P[3][1],P[2][1],P[2][1]);triV(P[3][0],lo(P[2][0]),lo(P[3][0]),P[3][1],P[2][1],P[3][1]);}}
function wp(p,d,h=0){return [p.x+p.rx*d,ground(p,d)+h,p.z+p.rz*d]}
function roadstrip(a,b,x1,x2,c,h=0){quad(wp(a,x1,h),wp(b,x1,h),wp(b,x2,h),wp(a,x2,h),c);}
function cylinder(base,r1,r2,h,c,sides=7,phase=0){let top=[base[0],base[1]+h,base[2]];for(let k=0;k<sides;k++){let a=phase+k*TAU/sides,b=phase+(k+1)*TAU/sides;let p=[base[0]+r1*Math.cos(a),base[1],base[2]+r1*Math.sin(a)],q=[base[0]+r1*Math.cos(b),base[1],base[2]+r1*Math.sin(b)],u=[top[0]+r2*Math.cos(a),top[1],top[2]+r2*Math.sin(a)],w=[top[0]+r2*Math.cos(b),top[1],top[2]+r2*Math.sin(b)];quad(p,u,w,q,c);if(r2>0)tri(top,w,u,c);}}
function ellipsoid(base,rx,ry,rz,c,seed,detail=8){let rings=5,pt=(i,j)=>{let t=i*Math.PI/rings,a=j*TAU/detail;let rr=1+(.19*(rng(seed+i*91+(j%detail)*13)-.5));return [base[0]+rx*Math.sin(t)*Math.cos(a)*rr,base[1]+ry*Math.cos(t)*rr,base[2]+rz*Math.sin(t)*Math.sin(a)*rr]};for(let i=0;i<rings;i++)for(let j=0;j<detail;j++){let tint=.83+.30*rng(seed+i*19+j*31);quad(pt(i,j),pt(i+1,j),pt(i+1,j+1),pt(i,j+1),c.map(x=>x*tint));}}
function forest(p,side,i,row,detail=true){let seed=i*83+side*19+row*101,dist=side*(12+row*17+rng(seed)*13),h=9+rng(seed+1)*13,r=h*(.17+rng(seed+2)*.12),base=wp(p,dist);if(p.idx!=null&&(Math.abs(dist)>extentAt(p.idx,side)-r-2||nearOtherRoad(base[0],base[2],p.idx,8+r)))return;let tint=.79+rng(seed+3)*.34,near=row===0&&detail&&!!gl; if(row===0){treeShadow(p,dist,h,r);trackShadow(p,dist,h,r,i);}let style=rng(seed+4),bark=[.30,.24,.16];cylinder(base,.35,.10,h*.91,bark,near?9:5);
if(style<.29){for(let j=0;j<(near?7:4);j++){let f=j/(near?7:4),rr=r*(1-f*.86),y=base[1]+h*(.20+f*.68),color=[(.15+f*.055)*tint,(.33+f*.15)*tint,(.095+f*.025)*tint];cylinder([base[0],y,base[2]],rr*.75,rr,h*.06,color,near?12:7,j*.3);cylinder([base[0],y+h*.06,base[2]],rr,.035,h*(.29-f*.14),color,near?12:7,j*.3);}}
else{let c=[(.19+rng(seed+6)*.09)*tint,(.39+rng(seed+7)*.15)*tint,.105*tint];let count=near?13:gl?4:2;for(let j=0;j<count;j++){let a=j*2.399+seed*.18,f=j/(count-1),rr=r*(j===0?0:.60+.32*rng(seed+j*7)),size=r*(.50+.30*rng(seed+j*11));let b=[base[0]+Math.cos(a)*rr*(1-f*.5),base[1]+h*(.46+.40*f),base[2]+Math.sin(a)*rr*(1-f*.5)];ellipsoid(b,size,size*(.9+rng(seed+j)*.48),size*.87,c.map((x,k)=>x*(.88+f*.28)),seed+j*65,near?9:gl?5:4);}}}
function trackShadow(p,d,h,r,i){let sunX=-.65,sunZ=-.42,sunY=.72;let dx=-(sunX*p.rx+sunZ*p.rz)/sunY,dz=-(sunX*Math.sin(p.yaw)+sunZ*Math.cos(p.yaw))/sunY;for(let j=0;j<5;j++){let f=.63+j*.075,cd=d+dx*h*f+(rng(i*47+j)-.5)*r*.8,cs=i*step+dz*h*f+(rng(i*31+j)-.5)*r*1.1,rx=r*(.63+rng(i*11+j)*.32),rz=r*(.85+rng(i*7+j)*.46);if(Math.abs(cd)>half+rx)continue;let poly=[];for(let k=0;k<14;k++){let a=k*TAU/14,rr=.82+rng(i*19+j*23+k)*.27;poly.push([cd+Math.cos(a)*rx*rr,Math.sin(a)*rz*rr]);}for(let side of [-1,1]){let clipped=[];for(let k=0;k<poly.length;k++){let a=poly[k],b=poly[(k+1)%poly.length],inside=side*a[0]<=half-.40,next=side*b[0]<=half-.40;if(inside)clipped.push(a);if(inside!==next){let lim=side*(half-.40),t=(lim-a[0])/(b[0]-a[0]);clipped.push([lim,a[1]+(b[1]-a[1])*t]);}}poly=clipped;}if(poly.length<3)continue;let to=v=>wp(at(cs+v[1]),v[0],.073+j*.0008);for(let k=1;k<poly.length-1;k++)tri(to(poly[0]),to(poly[k]),to(poly[k+1]),[.28,.31,.32],true);}}
function treeShadow(p,d,h,r){ // soft shade on the verge: follows the ground along the track and never reaches the road
 const side=Math.sign(d),edge=d-side*Math.min(6,h*.38),c=[.20,.43,.105],s0=(p.idx??0)*step,lim=half+1.3,cx=x=>side*Math.max(side*x,lim),
  pt=(x,z)=>wp({...at(wrap(s0+z,L)),idx:p.idx},cx(x),.019),center=pt(edge,0);
 for(let j=0;j<10;j++){const a=j*TAU/10,b=(j+1)*TAU/10;tri(center,pt(edge+Math.cos(a)*r*.92,Math.sin(a)*h*.34),pt(edge+Math.cos(b)*r*.92,Math.sin(b)*h*.34),c,true);}}
function shadow(p,d,spread,length,opacity=.65){let c=[.17*opacity,.30*opacity,.075*opacity];let center=wp(p,d,.015);for(let k=0;k<12;k++){let a=k*TAU/12,b=(k+1)*TAU/12;let pt=t=>{let u=d+Math.cos(t)*spread,z=Math.sin(t)*length;let q={...p,x:p.x+Math.sin(p.yaw)*z,z:p.z+Math.cos(p.yaw)*z};return wp(q,u,.016);};tri(center,pt(a),pt(b),c,true);}}
function marker(p,side,i){let d=side*7.2,b=wp(p,d);cylinder(b,.055,.055,1.1,[.95,.95,.93],5);let v=wp(p,d,.77),w=wp(p,d+side*.16,.98);quad(v,[w[0],v[1],w[2]],w,[v[0],w[1],v[2]],[1,.18,.07],true);}
function grassTuft(p,side,i){let d=side*(6.1+rng(i*7+side)*1.6),b=wp(p,d,.03),c=[.43,.75,.16];for(let j=0;j<3;j++){let a=j*2.1+i;tri([b[0]-.12,b[1],b[2]],[b[0]+.12,b[1],b[2]],[b[0]+Math.cos(a)*.22,b[1]+.25+rng(i+j)*.28,b[2]+Math.sin(a)*.22],c);}}
function rail(a,b,x){for(let h of [.36,.75]){let c=paint.steel;quad(wp(a,x-.12,h-.14),wp(b,x-.12,h-.14),wp(b,x-.12,h+.14),wp(a,x-.12,h+.14),c);quad(wp(a,x-.12,h+.14),wp(b,x-.12,h+.14),wp(b,x+.12,h+.14),wp(a,x+.12,h+.14),[.78,.82,.79]);}if(Math.round(a.x+a.z)%2===0)cylinder(wp(a,x),.10,.10,1.08,[.32,.35,.34],4);}
let customBody=null,modelRevision=0;
const PAINTS=[{name:'White',c:[.90,.91,.90],stripe:[.86,.08,.05]},{name:'Signal yellow',c:[.96,.74,.07],stripe:[.05,.05,.06]},{name:'Orange',c:[.98,.40,.07],stripe:[.05,.05,.06]},{name:'Racing green',c:[.07,.40,.19],stripe:[.95,.95,.92]},{name:'Electric blue',c:[.08,.30,.85],stripe:[.95,.95,.92]},{name:'Gunmetal',c:[.30,.33,.36],stripe:[.95,.30,.06]}];
let paintIndex=0,carBody='f1';let assistPrefs={};const getAssists=car=>Race.assistsFor(car,assistPrefs[car]);let pendingShift=0,padShiftHeld=0;const bodyNow=()=>active?raceConfig.car:carBody;const BODIES={kestrel:'KESTREL RS',f1:"FORMULA '86"};
function parseBodyOBJ(text){let vertices=[],faces=[];let col=[.88,.90,.88];for(let line of text.split(/\r?\n/)){let parts=line.trim().split(/\s+/);if(parts[0]==='v'&&parts.length>=4){let v=parts.slice(1,4).map(Number);if(!v.every(Number.isFinite))throw Error('Invalid vertex');vertices.push(v);}else if(parts[0]==='usemtl'){let n=parts.slice(1).join(' ').toLowerCase();col=/glass|window/.test(n)?[.11,.22,.27]:/carbon|black|rubber|trim/.test(n)?[.08,.09,.10]:/light|tail|red/.test(n)?[.9,.09,.06]:[.88,.90,.88];}else if(parts[0]==='f'){let ids=parts.slice(1).map(v=>{let k=Number(v.split('/')[0]);return k<0?vertices.length+k:k-1;});if(ids.some(i=>!Number.isInteger(i)||!vertices[i]))throw Error('Invalid face');for(let i=1;i<ids.length-1;i++)faces.push([ids[0],ids[i],ids[i+1],col]);}if(faces.length>18000||vertices.length>60000)throw Error('Decimate the body to 18,000 triangles or fewer');}if(faces.length<20)throw Error('No usable mesh');let lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];for(let v of vertices)for(let j=0;j<3;j++){lo[j]=Math.min(lo[j],v[j]);hi[j]=Math.max(hi[j],v[j]);}if(hi[2]-lo[2]<.01||hi[1]-lo[1]<.01||hi[0]-lo[0]<.01)throw Error('Invalid model dimensions');let f=4.60/(hi[2]-lo[2]);if((hi[0]-lo[0])*f>2.7||(hi[1]-lo[1])*f>2.2)throw Error('Export Y-up, Z-forward, X-width');return faces.map(([a,b,c,col])=>[...[a,b,c].map(i=>[(vertices[i][0]-(lo[0]+hi[0])/2)*f,(vertices[i][1]-lo[1])*f+.10,(vertices[i][2]-(lo[2]+hi[2])/2)*f]),col]);}
$('importModel').onclick=()=>{if(!active)$('bodyFile').click();};$('bodyFile').onchange=async()=>{try{let file=$('bodyFile').files[0];if(!file)return;if(file.size>8e6)throw Error('OBJ exceeds 8 MB');customBody=parseBodyOBJ(await file.text());modelRevision++;$('modelStatus').textContent='Custom body loaded';}catch(e){$('modelStatus').textContent=e.message;}finally{$('bodyFile').value='';}};
function car(p,yaw,off,g,sv=s){const CS=g||carState,v0=verts.length;
// Sit the car on the road: height and tilt from the ground under the axles and both sides.
const hd=yaw-p.yaw,ch=Math.cos(hd),shh=Math.sin(hd),gAt=(fwd,lat)=>{const ss=wrap(sv+fwd*ch-lat*shh,L),dd=off+fwd*shh+lat*ch,ad=Math.abs(dd);return ground(at(ss),dd)+(ad>half&&ad<half+1.15&&road.curb(ss,Math.sign(dd))?.05:0);};
const yF=gAt(1.22,0),yB=gAt(-1.237,0),yR=gAt(0,.8),yL=gAt(0,-.8),gz=(yF-yB)/2.457,gx=(yR-yL)/1.6;
let X=p.x+p.rx*off,Z=p.z+p.rz*off,Y=(yF+yB)/2+.04+.19,sy=Math.sin(yaw),cy=Math.cos(yaw),isF1=bodyNow()==='f1',roll=clamp(-(CS.ay||0)*.0042,-.05,.05)*(isF1?.2:1),pitch=clamp(-(CS.ax||0)*.0032,-.035,.035)*(isF1?.2:1),ax=.94;
function world(x,y,z){return [X+x*cy+z*sy,Y+y+z*gz+x*gx,Z-x*sy+z*cy]};const floorY=-.17;function local(x,y,z){let xx=x*ax;return world(xx,Math.max(floorY,y+roll*xx+pitch*z),z)}
function panel(a,b,c,d,col,flat=false){quad(local(...a),local(...b),local(...c),local(...d),col,flat)}
// Smooth (per-vertex) shading for the bodywork: sun in car space, sky fill and a paint highlight.
const sunL=[sun[0]*cy-sun[2]*sy,sun[1],sun[0]*sy+sun[2]*cy],halfV=norm([sunL[0],sunL[1]+1,sunL[2]]);
function shadeN(n,col,gloss){const l=.36+.62*Math.max(0,dot(n,sunL))+.16*Math.max(0,n[1]),sp=gloss?Math.pow(Math.max(0,dot(n,halfV)),28)*.42:0;return col.map(x=>clamp(x*l+sp,0,1));}
function triS(a,b,c,na,nb,nc,col,gloss){const P=[local(...a),local(...b),local(...c)],C=[shadeN(na,col,gloss),shadeN(nb,col,gloss),shadeN(nc,col,gloss)];for(let k=0;k<3;k++)verts.push(...P[k],...C[k]);}
// Loft a grid of points (rows x cols) with averaged normals pointing away from the given axis.
function loft(G,colorAt,closed,skip){const R=G.length,K=G[0].length,Nn=G.map((row,i)=>row.map((pt,j)=>{const a=G[Math.min(R-1,i+1)][j],b=G[Math.max(0,i-1)][j],c=row[closed?(j+1)%K:Math.min(K-1,j+1)],d=row[closed?(j-1+K)%K:Math.max(0,j-1)];
  let n=norm(cross(sub(c,d),sub(a,b)));const out=[pt[0],pt[1]-.3,0];if(dot(n,out)<0)n=n.map(x=>-x);return n;}));
 for(let i=0;i<R-1;i++)for(let j=0;j<(closed?K:K-1);j++){const k=(j+1)%K,q=[G[i][j],G[i][k],G[i+1][k],G[i+1][j]],mid=q.reduce((r,p)=>r.map((x,n)=>x+p[n]/4),[0,0,0]);if(skip&&skip(mid))continue;
  const col=colorAt(i,j,mid);triS(q[0],q[1],q[2],Nn[i][j],Nn[i][k],Nn[i+1][k],col,col===red);triS(q[0],q[2],q[3],Nn[i][j],Nn[i+1][k],Nn[i+1][j],col,col===red);}}
let red=[.88,.90,.88],dark=[.14,.15,.17],glass=[.095,.18,.23],carbon=[.09,.105,.12],rubber=[.10,.115,.13],metal=[.60,.66,.72];
const P=PAINTS[paintIndex],paintC=P.c,stripeC=P.stripe;red=paintC;
const B=[[2.31,.70,.05,.25],[2.18,.86,.00,.33],[1.95,.96,-.04,.42],[1.60,1.00,-.06,.55],[1.22,1.01,-.06,.62],[.85,.99,-.06,.57],[.40,.95,-.06,.54],[0,.96,-.06,.55],[-.45,1.00,-.06,.60],[-.90,1.04,-.06,.68],[-1.24,1.05,-.06,.71],[-1.62,1.03,-.05,.70],[-1.98,.98,-.02,.67],[-2.22,.90,.03,.63],[-2.32,.84,.08,.58]];
const lerpT=(T,z,k)=>{for(let i=0;i<T.length-1;i++){const a=T[i],b=T[i+1];if(z<=a[0]&&z>=b[0]){const t=(a[0]-z)/(a[0]-b[0]);return a[k]+(b[k]-a[k])*t;}}return T.at(-1)[k];};
const C=[[1.30,.66,.55,.57],[1.00,.71,.56,.84],[.62,.74,.57,1.05],[.18,.75,.58,1.12],[-.28,.73,.59,1.10],[-.60,.68,.61,1.01],[-.82,.62,.63,.86],[-.92,.58,.65,.70]];
if(bodyNow()==='f1'){
// Generic mid-1980s turbo-era single-seater (original design, no team livery): needle nose, low front
// wing, flat sidepods, open cockpit with helmet, airbox, tall rear wing, exposed wheels with fat rear slicks.
const pc=paintC,ac=stripeC,blk=[.06,.065,.07],helm=[.93,.93,.95];
const ell=(z,hw,lo,hi,n=16)=>Array.from({length:n},(_,j)=>{const a=TAU*j/n,c=Math.cos(a),sn=Math.sin(a);return [hw*Math.sign(c)*Math.pow(Math.abs(c),.7),(hi+lo)/2+(hi-lo)/2*Math.sign(sn)*Math.pow(Math.abs(sn),.7),z];});
// nose cone + monocoque
const tub=[[2.28,.06,-.04,.06],[2.05,.12,-.07,.13],[1.70,.19,-.09,.20],[1.30,.25,-.10,.27],[.90,.30,-.11,.33],[.50,.34,-.11,.36],[.10,.36,-.11,.37],[-.25,.36,-.11,.38]];
let tr=[];for(let i=0;i<tub.length-1;i++)for(let q=0;q<3;q++)tr.push(tub[i].map((x,k)=>x+(tub[i+1][k]-x)*q/3));tr.push(tub.at(-1));
loft(tr.map(r=>ell(...r)),(i,j,mid)=>mid[1]>.30&&mid[2]<.62&&mid[2]>-.08&&Math.abs(mid[0])<.24?blk:(Math.abs(mid[0])<.07&&mid[1]>0?ac:pc),true);
{const a=ell(...tub[0]),m=[0,.01,2.29];for(let j=0;j<a.length;j++)tri(local(...m),local(...a[j]),local(...a[(j+1)%a.length]),ac);}
// cockpit rim, driver helmet, roll hoop / airbox, engine cover tapering to the gearbox
panel([-.25,.375,.62],[.25,.375,.62],[.25,.38,-.06],[-.25,.38,-.06],blk);
for(let i=0;i<6;i++)for(let j=0;j<10;j++){const t1=i/6*Math.PI/2,t2=(i+1)/6*Math.PI/2,a1=j*TAU/10,a2=(j+1)*TAU/10,pt=(t,a)=>[Math.cos(t)*Math.cos(a)*.13,.40+Math.sin(t)*.14,.12+Math.cos(t)*Math.sin(a)*.15];panel(pt(t1,a1),pt(t1,a2),pt(t2,a2),pt(t2,a1),i<2&&j>=3&&j<=6?blk:i===2||i===3?ac:helm);}
const eng=[[-.10,.20,.30,.80],[-.30,.24,.28,.86],[-.70,.26,.22,.70],[-1.10,.24,.12,.55],[-1.50,.20,.05,.42],[-1.85,.16,0,.30],[-2.05,.12,-.02,.20]];
let er=[];for(let i=0;i<eng.length-1;i++)for(let q=0;q<2;q++)er.push(eng[i].map((x,k)=>x+(eng[i+1][k]-x)*q/2));er.push(eng.at(-1));
loft(er.map(r=>ell(...r)),(i,j,mid)=>Math.abs(mid[0])<.06&&mid[1]>.3?ac:pc,true);
panel([-.13,.62,-.08],[.13,.62,-.08],[.12,.80,-.24],[-.12,.80,-.24],blk); // airbox intake
// sidepods with radiator inlets, coke-bottle taper
for(const sd of [-1,1]){const pod=[[.47,.34,.86,-.10,.20],[.40,.33,.89,-.11,.26],[.0,.35,.92,-.11,.30],[-.55,.35,.90,-.11,.28],[-1.05,.33,.70,-.10,.20],[-1.45,.28,.48,-.08,.11],[-1.55,.27,.40,-.06,.07]];
 const rows=pod.map(([z,xa,xb,lo,hi])=>Array.from({length:18},(_,j)=>{const t=TAU*j/18,c=Math.cos(t),sn=Math.sin(t),hw=(xb-xa)/2;return [sd*((xa+xb)/2+hw*Math.sign(c)*Math.pow(Math.abs(c),.45)),(hi+lo)/2+(hi-lo)/2*Math.sign(sn)*Math.pow(Math.abs(sn),.6),z];}));
 loft(rows,(i,j,mid)=>mid[1]<-.05?blk:pc,true);
 panel([sd*.36,-.10,.46],[sd*.88,-.10,.46],[sd*.88,.25,.46],[sd*.36,.25,.46],blk); // inlet
 panel([sd*.925,-.06,.30],[sd*.925,-.06,-.50],[sd*.925,.06,-.50],[sd*.925,.06,.30],ac,true); // pod stripe
 panel([sd*.30,.36,.70],[sd*.52,.40,.66],[sd*.52,.46,.66],[sd*.30,.42,.70],blk);} // mirrors
// front wing: twin elements on the nose with end plates
panel([-.96,-.13,2.36],[.96,-.13,2.36],[.96,-.10,2.06],[-.96,-.10,2.06],pc);panel([-.96,-.08,2.08],[.96,-.08,2.08],[.96,-.03,1.92],[-.96,-.03,1.92],ac);
for(const sd of [-1,1])panel([sd*.97,-.15,2.38],[sd*.97,.05,2.38],[sd*.97,.05,1.88],[sd*.97,-.15,1.92],blk);
// rear wing: tall end plates, main plane and flap, central pillar
for(const sd of [-1,1])panel([sd*.52,.18,-2.42],[sd*.52,1.00,-2.42],[sd*.52,1.00,-1.88],[sd*.52,.30,-1.88],pc);
panel([-.52,.78,-2.38],[.52,.78,-2.38],[.52,.84,-1.98],[-.52,.84,-1.98],blk);panel([-.52,.90,-2.40],[.52,.90,-2.40],[.52,.98,-2.18],[-.52,.98,-2.18],ac);
panel([-.03,.25,-2.10],[.03,.25,-2.10],[.03,.78,-2.18],[-.03,.78,-2.18],blk);
// gearbox, diffuser, rain light, exhausts
panel([-.40,-.12,-2.30],[.40,-.12,-2.30],[.40,.10,-2.25],[-.40,.10,-2.25],blk);panel([-.06,.16,-2.31],[.06,.16,-2.31],[.06,.24,-2.31],[-.06,.24,-2.31],CS.brake>.12?[1,.4,.3]:[.9,.05,.04],true);
for(const sd of [-1,1])for(let j=0;j<10;j++){const a=j*TAU/10,b=(j+1)*TAU/10,pt=(t,r)=>[sd*.22+Math.cos(t)*r,.14+Math.sin(t)*r,-2.0];panel(pt(a,.06),pt(b,.06),pt(b,.04),pt(a,.04),metal);}
// exposed wheels: narrow fronts, fat rear slicks, wishbones to the tub
const fs=clamp(CS.delta||0,-.48,.48);
for(const sd of [-1,1])for(const [wz,front] of [[1.40,true],[-1.36,false]]){const R=.33,w=front?.15:.215,cx=sd*(front?.86:.80),a=front?fs:0,co=Math.cos(a),si=Math.sin(a),cyw=R-.19,ph=wheelAngle[(front?0:2)+(sd>0?1:0)];
 const W=(u,y,f)=>world(cx+u*co+f*si,cyw+y,wz-u*si+f*co),T=(t,r,u)=>W(u,Math.cos(t)*r,Math.sin(t)*r);
 // Tyre: rounded shoulders and bulged sidewalls, smooth-shaded; machined rim with a lip, five spokes and a centre-lock nut.
 const prof=[[-1.04,.70],[-1.06,.82],[-1.0,.93],[-.86,.985],[-.6,1],[0,1],[.6,1],[.86,.985],[1.0,.93],[1.06,.82],[1.04,.70]].map(([uu,rr])=>[uu*w,rr*R]),Nt=30;
 const nrm=(k,t)=>{const a=prof[Math.max(0,k-1)],b=prof[Math.min(prof.length-1,k+1)],du=b[0]-a[0],dr=b[1]-a[1],L2=Math.hypot(du,dr)||1,nu=dr/L2,nr=-du/L2,c=Math.cos(t),sn=Math.sin(t),lx=nu*co*(-1)+0,ux=nu;return [ux*co+nr*sn*si,nr*c,-ux*si+nr*sn*co];};
 const sh=(n,col)=>shadeN(n,col,false),Vt=(t,k)=>T(t,prof[k][1],prof[k][0]);
 for(let j=0;j<Nt;j++){const t=j*TAU/Nt,n2=(j+1)*TAU/Nt;for(let k=0;k<prof.length-1;k++){const P=[Vt(t,k),Vt(n2,k),Vt(n2,k+1),Vt(t,k+1)],Nn=[nrm(k,t),nrm(k,n2),nrm(k+1,n2),nrm(k+1,t)],col=k===0||k===prof.length-2?[.13,.14,.155]:rubber;
  for(const [x,y,z] of [[0,1,2],[0,2,3]])verts.push(...P[x],...sh(Nn[x],col),...P[y],...sh(Nn[y],col),...P[z],...sh(Nn[z],col));}}
 for(const k of [-1,1]){const uu=k*w*.98,rim=[.66,.69,.73],dish=[.30,.32,.35];for(let j=0;j<Nt;j++){const t=j*TAU/Nt,n2=(j+1)*TAU/Nt;quad(T(t,R*.70,uu),T(n2,R*.70,uu),T(n2,R*.62,uu*1.01),T(t,R*.62,uu*1.01),rim);quad(T(t,R*.62,uu*.97),T(n2,R*.62,uu*.97),T(n2,R*.20,uu*.85),T(t,R*.20,uu*.85),dish);}
  for(let j=0;j<5;j++){const t=j*TAU/5+ph;quad(T(t-.16,R*.18,uu*.84),T(t-.09,R*.62,uu*.98),T(t+.09,R*.62,uu*.98),T(t+.16,R*.18,uu*.84),rim);}
  for(let j=0;j<6;j++){const t=j*TAU/6+ph,n2=(j+1)*TAU/6+ph;tri(W(uu*.80,0,0),T(t,.055,uu*.82),T(n2,.055,uu*.82),[.85,.62,.10]);}}
 for(const yy of [.02,.20])panel([sd*.30,yy,wz+.12],[sd*(Math.abs(cx)-w),cyw+yy-.10,wz+.02],[sd*(Math.abs(cx)-w),cyw+yy-.08,wz-.02],[sd*.30,yy+.02,wz-.12],blk);}
}else{
if(customBody){for(let [a,b,c,col] of customBody)tri(local(...a),local(...b),local(...c),col);}else{
// Original "Kestrel" body (Hyzoom's own design, not a replica). Lower body loft, forward bubble canopy,
// buttresses to a flat louvred engine deck. Wheelbase, tracks and tyre sizes follow the simulated car.
function ring([z,w,lo,hi]){let pts=[];for(let j=0;j<32;j++){let a=TAU*j/32,c=Math.cos(a),sn=Math.sin(a);pts.push([w*Math.sign(c)*Math.pow(Math.abs(c),.42),(hi+lo)/2+(hi-lo)/2*Math.sign(sn)*Math.pow(Math.abs(sn),.55),z]);}return pts;}
let rows=[];for(let i=0;i<B.length-1;i++)for(let q=0;q<4;q++)rows.push(B[i].map((x,k)=>x+(B[i+1][k]-x)*q/4));rows.push(B.at(-1));
loft(rows.map(ring),(i,j,mid)=>mid[1]<-.02?dark:red,true,mid=>{const dz=Math.min(Math.abs(mid[2]+1.237),Math.abs(mid[2]-1.22));return Math.abs(mid[0])>.62&&dz<.43&&mid[1]<.18+Math.sqrt(.43*.43-dz*dz);});
for(let e of [B[0],B.at(-1)]){let a=ring(e),mid=[0,(e[2]+e[3])/2,e[0]];for(let j=0;j<32;j++)tri(local(...mid),local(...a[j]),local(...a[(j+1)%32]),red);}
// Wheel-arch liners and inner walls so the arches read as wells, not holes through the car.
for(const az of [1.22,-1.237])for(const sd of [-1,1]){for(let j=0;j<10;j++){const a1=j*Math.PI/10,a2=(j+1)*Math.PI/10,pt=(a,x)=>[x,.18+Math.sin(a)*.44,az+Math.cos(a)*.44];panel(pt(a1,sd*.56),pt(a2,sd*.56),pt(a2,sd*1.02),pt(a1,sd*1.02),[.05,.055,.06]);tri(local(sd*.56,.18,az),local(...pt(a1,sd*.56)),local(...pt(a2,sd*.56)),[.04,.045,.05]);}}
// Canopy: raked screen, short roof, steep rear glass. Body-coloured roof panel carries the stripes.
function arc([z,w,lo,hi],j){let a=Math.PI*j/16;return [w*Math.cos(a),lo+(hi-lo)*Math.pow(Math.sin(a),.55),z];}
let crow=[];for(let i=0;i<C.length-1;i++)for(let q=0;q<2;q++)crow.push(C[i].map((x,k)=>x+(C[i+1][k]-x)*q/2));crow.push(C.at(-1));
loft(crow.map(r=>Array.from({length:17},(_,j)=>arc(r,j))),(i,j)=>{const roof=i>=4&&i<=9&&j>=4&&j<=11,edge=j===0||j===15;return roof||edge?red:glass;},false);
// Buttresses from the roof to the rear haunches; flat engine deck with louvres between them.
for(const sd of [-1,1]){panel([sd*.60,.90,-.80],[sd*.70,.86,-.80],[sd*.95,.70,-1.80],[sd*.82,.72,-1.80],red);panel([sd*.60,.90,-.80],[sd*.82,.72,-1.80],[sd*.80,.66,-1.80],[sd*.58,.80,-.85],dark);}
panel([-.58,.705,-.95],[.58,.705,-.95],[.70,.69,-2.15],[-.70,.69,-2.15],[.06,.065,.075]);for(let j=0;j<7;j++){let z=-1.05-j*.15;panel([-.52,.712,z],[.52,.712,z],[.52,.712,z-.07],[-.52,.712,z-.07],carbon);}

}
// Wheels have independent steering pivots and rolling spokes. The fronts turn, rears do not.
let frontSteer=clamp(CS.delta||0,-.48,.48),rearSteer=clamp((CS.delta||0)*clamp(((CS.vx||0)-22)/40,-.15,.08),-.035,.035);
// Published geometry: wheelbase 2457 mm, tracks 1630/1582 mm, 275/35 R20 and 335/30 R21 tyres.
for(let side of [-1,1])for(let z of [-1.237,1.22]){let front=z>0,a=front?frontSteer:rearSteer,co=Math.cos(a),si=Math.sin(a),cx=side*(front?.815:.791),R=front?.350:.367,cy=R-.17,w=front?.1375:.1675,phase=wheelAngle[(front?0:2)+(side>0?1:0)];let wheel=(u,y,f)=>world(cx+u*co+f*si,cy+y,z-u*si+f*co);let tire=(j,radius,u)=>wheel(u,Math.cos(j)*radius,Math.sin(j)*radius);let count=24;
for(let j=0;j<count;j++){let t=j*TAU/count,n=(j+1)*TAU/count;quad(tire(t,R,-w),tire(n,R,-w),tire(n,R,w),tire(t,R,w),rubber);for(let k of [-1,1]){quad(tire(t,R,k*w),tire(n,R,k*w),tire(n,.245,k*(w+.003)),tire(t,.245,k*(w+.003)),rubber);quad(tire(t,.245,k*(w+.008)),tire(n,.245,k*(w+.008)),tire(n,.218,k*(w+.012)),tire(t,.218,k*(w+.012)),metal);}}
let u=side*(w+.013);for(let j=0;j<24;j++){let t=j*TAU/24,n=(j+1)*TAU/24;tri(wheel(u,0,0),tire(t,.219,u),tire(n,.219,u),carbon);}
for(let j=0;j<10;j++){let a=j*TAU/10+phase,t=a-.09,n=a+.09;quad(tire(t,.045,u+side*.004),tire(t,.213,u+side*.004),tire(n,.213,u+side*.004),tire(n,.045,u+side*.004),metal);}
for(let j=0;j<10;j++){let t=j*TAU/10,n=(j+1)*TAU/10;tri(wheel(u+side*.008,0,0),tire(t,.052,u+side*.008),tire(n,.052,u+side*.008),[.72,.75,.77]);}
// Brake caliper fixed in the wheel carrier, independent of spin.
quad(wheel(u+side*.016,-.11,.16),wheel(u+side*.016,.055,.16),wheel(u+side*.016,.055,.20),wheel(u+side*.016,-.11,.20),[.93,.63,.09]);}
if(!customBody){
// Twin racing stripes over nose, roof and deck.
for(const sx of [-1,1]){const x1=sx*.07,x2=sx*.21;for(let z=2.15;z>1.30;z-=.17){const y1=lerpT(B,z,3)+.012,y2=lerpT(B,z-.17,3)+.012;panel([x1,y1,z],[x2,y1,z],[x2,y2,z-.17],[x1,y2,z-.17],stripeC,true);}
 for(let i=2;i<5;i++){const z1=C[i][0],z2=C[i+1][0],y1=C[i][3]+.012,y2=C[i+1][3]+.012;panel([x1,y1,z1],[x2,y1,z1],[x2,y2,z2],[x1,y2,z2],stripeC,true);}
 panel([x1,.72,-.95],[x2,.72,-.95],[x2,.70,-2.15],[x1,.70,-2.15],stripeC,true);}
// Nose: thin LED strips, dark intakes, carbon splitter and canards.
let lit=[.92,.97,1];for(const sd of [-1,1]){panel([sd*.50,.31,2.205],[sd*.86,.36,2.06],[sd*.86,.39,2.07],[sd*.50,.34,2.215],lit,true);panel([sd*.30,.06,2.30],[sd*.78,.04,2.20],[sd*.78,.22,2.20],[sd*.30,.20,2.29],[.03,.035,.04]);panel([sd*.86,.10,2.05],[sd*1.02,.10,1.95],[sd*1.02,.12,1.95],[sd*.86,.12,2.05],carbon);}
panel([-.88,-.04,2.35],[.88,-.04,2.35],[.88,-.02,2.16],[-.88,-.02,2.16],carbon);panel([-.25,.10,2.31],[.25,.10,2.31],[.25,.20,2.30],[-.25,.20,2.30],[.03,.035,.04]);
for(const sd of [-1,1])panel([sd*.25,.395,1.75],[sd*.55,.405,1.75],[sd*.55,.47,1.45],[sd*.25,.46,1.45],[.04,.045,.05]);
// Track-car vents: louvres on top of the front arches and behind the front wheels.
for(const sd of [-1,1]){for(let j=0;j<6;j++){const z=1.52-j*.11;panel([sd*.66,.625,z],[sd*.93,.60,z],[sd*.93,.60,z-.05],[sd*.66,.625,z-.05],carbon);}panel([sd*1.005,.12,.86],[sd*1.005,.12,.62],[sd*1.01,.40,.62],[sd*1.01,.40,.80],[.03,.035,.04]);}
// Sides: large intakes ahead of the rear wheels, carbon skirts, mirrors.
for(const sd of [-1,1]){panel([sd*1.005,.18,-.30],[sd*1.005,.18,-.80],[sd*1.03,.46,-.84],[sd*1.00,.44,-.30],[.03,.035,.04]);panel([sd*1.02,-.05,.85],[sd*1.02,-.05,-.75],[sd*1.02,.06,-.75],[sd*1.02,.06,.85],carbon);
 panel([sd*.74,.74,.78],[sd*1.08,.78,.72],[sd*1.08,.88,.72],[sd*.74,.84,.78],red);panel([sd*1.0,.74,.70],[sd*1.10,.74,.70],[sd*1.10,.87,.70],[sd*1.0,.87,.70],carbon);}
// Tail: bracket-shaped lights, diffuser with fins, quad exhausts at the outer corners.
let stop=CS.brake>.12,light=stop?[1,.42,.30]:[.98,.07,.04],rev=CS.reverse;for(const sd of [-1,1]){panel([sd*.36,.52,-2.335],[sd*.88,.52,-2.335],[sd*.88,.565,-2.335],[sd*.36,.565,-2.335],light,true);panel([sd*.83,.34,-2.335],[sd*.88,.34,-2.335],[sd*.88,.565,-2.335],[sd*.83,.565,-2.335],light,true);
 if(rev)panel([sd*.40,.42,-2.335],[sd*.52,.42,-2.335],[sd*.52,.46,-2.335],[sd*.40,.46,-2.335],[1,1,1],true);}
panel([-.86,-.03,-2.36],[.86,-.03,-2.36],[.86,.24,-2.34],[-.86,.24,-2.34],carbon);for(let j=0;j<5;j++){let x=-.50+j*.25;panel([x,-.04,-2.42],[x,-.04,-2.05],[x,.20,-2.05],[x,.20,-2.37],[.14,.15,.17]);}
for(const sd of [-1,1])for(const ex of [.60,.74])for(let j=0;j<12;j++){let a=j*TAU/12,b=(j+1)*TAU/12,pt=(t,r)=>[sd*ex+Math.cos(t)*r,.13+Math.sin(t)*r,-2.37];panel(pt(a,.055),pt(b,.055),pt(b,.04),pt(a,.04),metal);tri(local(sd*ex,.13,-2.375),local(...pt(a,.04)),local(...pt(b,.04)),[.02,.02,.025]);}
// Blade wing on two pylons with end plates.
for(const sd of [-1,1]){panel([sd*.42,.70,-1.92],[sd*.46,.70,-1.92],[sd*.46,1.10,-2.08],[sd*.42,1.10,-2.08],carbon);panel([sd*1.02,1.02,-2.30],[sd*1.02,1.20,-2.30],[sd*1.02,1.20,-1.92],[sd*1.02,1.02,-1.95],carbon);}
panel([-1.02,1.10,-2.28],[1.02,1.10,-2.28],[1.02,1.15,-1.96],[-1.02,1.15,-1.96],carbon);panel([-1.02,1.10,-2.28],[1.02,1.10,-2.28],[1.02,1.06,-2.28],[-1.02,1.06,-2.28],stripeC,true);panel([-1.02,1.15,-1.96],[1.02,1.15,-1.96],[1.02,1.12,-1.96],[-1.02,1.12,-1.96],carbon);
}
}
if(g)for(let q=v0;q<verts.length;q+=6){const l=.3*verts[q+3]+.59*verts[q+4]+.11*verts[q+5];verts[q+3]=.12+.30*l;verts[q+4]=.45+.55*l;verts[q+5]=.60+.40*l;}}
let swimg=g.createImageData(W,H), zbuf=new Float32Array(W*H);
function software(eye,right,up,forward,lists){let pix=swimg.data;for(let i=0;i<W*H;i++){let q=i*4;pix[q]=0;pix[q+1]=0;pix[q+2]=0;pix[q+3]=0;}zbuf.fill(0);let fx=camFocal*W/2,fy=camFocal*view.width/view.height*H/2;
function project(v){let iz=1/v[2];return [W/2+v[0]*fx*iz,H*.47-v[1]*fy*iz,iz];}
function draw(a,b,c,r,gg,bb){let p=project(a),q=project(b),t=project(c),x0=p[0],y0=p[1],x1=q[0],y1=q[1],x2=t[0],y2=t[1];let minx=Math.max(0,Math.floor(Math.min(x0,x1,x2))),maxx=Math.min(W-1,Math.ceil(Math.max(x0,x1,x2))),miny=Math.max(0,Math.floor(Math.min(y0,y1,y2))),maxy=Math.min(H-1,Math.ceil(Math.max(y0,y1,y2)));if(minx>maxx||miny>maxy)return;let den=(y1-y2)*(x0-x2)+(x2-x1)*(y0-y2);if(Math.abs(den)<1e-6)return;let inv=1/den;let fog=1-Math.exp(-Math.max(0,(a[2]+b[2]+c[2])/3)*.00045);let R=(r*(1-fog)+.60*fog)*255,G=(gg*(1-fog)+.76*fog)*255,B=(bb*(1-fog)+.94*fog)*255;for(let y=miny;y<=maxy;y++)for(let x=minx;x<=maxx;x++){let u=((y1-y2)*(x+.5-x2)+(x2-x1)*(y+.5-y2))*inv,v=((y2-y0)*(x+.5-x2)+(x0-x2)*(y+.5-y2))*inv,w=1-u-v;if(u<-.0001||v<-.0001||w<-.0001)continue;let iz=u*p[2]+v*q[2]+w*t[2],idx=y*W+x;if(iz<=zbuf[idx])continue;zbuf[idx]=iz;let j=idx*4;pix[j]=R;pix[j+1]=G;pix[j+2]=B;pix[j+3]=255;}}
for(const [vb,v0,v1] of lists)for(let i=v0;i<v1;i+=18){let a=[];for(let j=i;j<i+18;j+=6){let x=vb[j]-eye[0],y=vb[j+1]-eye[1],z=vb[j+2]-eye[2];a.push([x*right[0]+y*right[1]+z*right[2],x*up[0]+y*up[1]+z*up[2],x*forward[0]+y*forward[1]+z*forward[2]]);}if(a.every(p=>p[2]<.25))continue;if(nearFade[1]>0){const mx=(a[0][0]+a[1][0]+a[2][0])/3,my=(a[0][1]+a[1][1]+a[2][1])/3,mz=(a[0][2]+a[1][2]+a[2][2])/3,wy=(vb[i+1]+vb[i+7]+vb[i+13])/3;if(wy>nearFade[2]&&mx*mx+my*my+mz*mz<nearFade[1]*nearFade[1]*.6)continue;}let clip=[];for(let j=0;j<3;j++){let u=a[j],v=a[(j+1)%3],ins=u[2]>=.25,next=v[2]>=.25;if(ins)clip.push(u);if(ins!==next){let t=(.25-u[2])/(v[2]-u[2]);clip.push([u[0]+(v[0]-u[0])*t,u[1]+(v[1]-u[1])*t,.25]);}}for(let j=1;j<clip.length-1;j++)draw(clip[0],clip[j],clip[j+1],vb[i+3],vb[i+4],vb[i+5]);}for(let y=0;y<H;y++)for(let x=0;x<W;x++){let idx=y*W+x,j=idx*4,iz=zbuf[idx];if(!iz)continue;let depth=1/iz, vx=(x+.5-W/2)*depth/fx,vy=(H*.47-y-.5)*depth/fy;
let wx=eye[0]+vx*right[0]+vy*up[0]+depth*forward[0], wy=eye[1]+vx*right[1]+vy*up[1]+depth*forward[1], wz=eye[2]+vx*right[2]+vy*up[2]+depth*forward[2];let r=pix[j],gg=pix[j+1],b=pix[j+2],green=gg>r*1.28&&gg>b*1.35,grey=Math.abs(r-b)<31&&Math.abs(gg-r)<21&&r>56&&r<184;let n=hash3(Math.floor(wx*(green?4:13)),Math.floor(wy*(green?4:13)),Math.floor(wz*(green?4:13))),big=hash3(Math.floor(wx*.55),Math.floor(wy*.55),Math.floor(wz*.55));let detail=Math.exp(-depth*.009);let f=1+(green?(.46*(n-.5)+.24*(big-.5)):grey?(.24*(n-.5)+.11*(big-.5)):.035*(n-.5))*detail;pix[j]=r*f;pix[j+1]=gg*f;pix[j+2]=b*f;}}

function hash3(x,y,z){let h=Math.imul(x,374761393)+Math.imul(y,668265263)+Math.imul(z,1274126177);h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967295;}
// Far level of detail: a low-detail ribbon and treeline for the whole lap, built once. The detailed
// near scene replaces the ribbon around the car; the far treeline sits beyond the near forest rows.
const FAR_STEP=2,NEAR_GPU=110,NEAR_CPU=64;let farData=null,farTreeData=null,farSeg=[],farTreeSeg=[],farBuf=null,farTreeBuf=null,farRanges=[];
function buildFar(){const save=verts,S=Math.ceil(N/FAR_STEP);verts=[];farSeg=[];
 for(let g=0;g<S;g++){farSeg.push(verts.length/6);const i=g*FAR_STEP,a=track[i%N],b=track[(i+FAR_STEP)%N],gr=.94+rng(i*37)*.13,grass=[.27*gr,.74*gr,.11*gr];
  roadstrip(a,b,-half,half,paint.road,.04);
  for(const side of [-1,1]){roadstrip(a,b,side*(half-.45),side*(half-.12),paint.white,.06);roadstrip(a,b,side*half,side*(half+.9),[.78,.70,.42],.0);
   const bounds=[half+.9,13,40,70,110],ext=extentAt(i,side);for(let q=0;q<bounds.length-1;q++)if(bounds[q]<ext){const x2=Math.min(bounds[q+1],ext);grassStrip(a,b,side*bounds[q],side*x2,-.03,x2===110);}}}
 farSeg.push(verts.length/6);farData=new Float32Array(verts);verts=[];farTreeSeg=[];
 for(let g=0;g<S;g++){farTreeSeg.push(verts.length/6);const i=g*FAR_STEP;if(g%2)continue;const a=track[i%N];
  for(const side of [-1,1]){const seed=i*13+side*7;if(rng(seed)<.18)continue;const dist=side*(66+rng(seed+1)*70),h=13+rng(seed+2)*12,base=wp(a,dist),t=.8+rng(seed+3)*.35;if(Math.abs(dist)>extentAt(i,side)-h*.3-2||nearOtherRoad(base[0],base[2],i,9+h*.3))continue;
   cone(base,h*.30,h,[.10*t,.36*t,.07*t],5,rng(seed)*3);}}
 farTreeSeg.push(verts.length/6);farTreeData=new Float32Array(verts);verts=save;
 if(gl){farBuf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,farBuf);gl.bufferData(gl.ARRAY_BUFFER,farData,gl.STATIC_DRAW);farTreeBuf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,farTreeBuf);gl.bufferData(gl.ARRAY_BUFFER,farTreeData,gl.STATIC_DRAW);}}
// Landscape to the horizon: a smooth-shaded height mesh under and beyond the roadside strips (sunk well below
// them near any road, so it never shows through), with forest stands on the far hills. Built once, in chunks
// that are culled against the view each frame. Grid lines are 60 m apart near the circuit and 180 m beyond it
// (a rectilinear grid, so no cracks between the two densities).
const LAND_CHUNK=8;let landData=null,landSeg=[],landBuf=null,landTreeData=null,landTreeSeg=[],landTreeBuf=null;
function landLines(a0,a1){const M=3300,I=900,L=[];for(let v=a0-M;v<a0-I;v+=180)L.push(v);for(let v=a0-I;v<a1+I;v+=60)L.push(v);for(let v=a1+I;v<=a1+M+1;v+=180)L.push(v);return L;}
function buildLand(){const save=verts,X=landLines(tbx0,tbx1),Z=landLines(tbz0,tbz1),nx=X.length,nz=Z.length,Hh=new Float32Array(nx*nz),Dd=new Float32Array(nx*nz);
 for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){const D=sampleField(fieldD,X[i],Z[j]);Dd[j*nx+i]=D;Hh[j*nx+i]=terrainH(X[i],Z[j],D);}
 const V=new Array(nx*nz);
 for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){const x=X[i],z=Z[j],c0=j*nx+i,D=Dd[c0],i0=Math.max(0,i-1),i1=Math.min(nx-1,i+1),j0=Math.max(0,j-1),j1=Math.min(nz-1,j+1);
  const n=norm([-(Hh[j*nx+i1]-Hh[j*nx+i0])/(X[i1]-X[i0]),1,-(Hh[j1*nx+i]-Hh[j0*nx+i])/(Z[j1]-Z[j0])]),out=Math.hypot(Math.max(0,tbx0-x,x-tbx1),Math.max(0,tbz0-z,z-tbz1)),c=grassAt(x,z,D),r=sstep(700,2400,out);
  V[c0]=[[x,Hh[c0]-38*(1-sstep(70,108,D)),z],litRGB([c[0]*(1-.45*r),c[1]*(1-.40*r),c[2]*(1-.2*r)],n)];}
 const landV=[],treeV=[];landSeg=[];landTreeSeg=[];
 for(let cj=0;cj<nz-1;cj+=LAND_CHUNK)for(let ci=0;ci<nx-1;ci+=LAND_CHUNK){const ie=Math.min(nx-1,ci+LAND_CHUNK),je=Math.min(nz-1,cj+LAND_CHUNK);
  verts=landV;const a0=verts.length/6;
  for(let j=cj;j<je;j++)for(let i=ci;i<ie;i++){const a=V[j*nx+i],b=V[j*nx+i+1],c=V[(j+1)*nx+i+1],d=V[(j+1)*nx+i];triV(a[0],d[0],c[0],a[1],d[1],c[1]);triV(a[0],c[0],b[0],a[1],c[1],b[1]);}
  const cx=(X[ci]+X[ie])/2,cz=(Z[cj]+Z[je])/2,rad=Math.hypot(X[ie]-X[ci],Z[je]-Z[cj])/2;landSeg.push({x:cx,z:cz,r:rad+40,a:a0,b:verts.length/6});
  verts=treeV;const t0=verts.length/6; // forest stands on the far hills (GPU only), on a fixed 46 m lattice
  if(gl)for(let z=Math.ceil(Z[cj]/46)*46;z<Z[je];z+=46)for(let x=Math.ceil(X[ci]/46)*46;x<X[ie];x+=46){if(x<tbx0-1600||x>tbx1+1600||z<tbz0-1600||z>tbz1+1600)continue;
   const seed=Math.floor(x*.37)*7+Math.floor(z*.53)*13,px=x+(rng(seed)-.5)*30,pz=z+(rng(seed+1)-.5)*30,D=sampleField(fieldD,px,pz);
   if(D<130||noise2(px/430+3,pz/430+9)<.6||rng(seed+2)<.45)continue;const h=14+rng(seed+3)*12,t=.75+rng(seed+4)*.4;cone([px,terrainH(px,pz,D)-1,pz],h*.30,h,[.08*t,.30*t,.06*t],5,rng(seed)*3);}
  landTreeSeg.push({x:cx,z:cz,r:rad+40,a:t0,b:verts.length/6});}
 landData=new Float32Array(landV);landTreeData=new Float32Array(treeV);verts=save;
 if(gl){landBuf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,landBuf);gl.bufferData(gl.ARRAY_BUFFER,landData,gl.STATIC_DRAW);landTreeBuf=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,landTreeBuf);gl.bufferData(gl.ARRAY_BUFFER,landTreeData,gl.STATIC_DRAW);}}
// Chunks in front of the camera and inside a generous horizontal field of view, merged into contiguous draw ranges.
function visibleChunks(segs,eye,forward,focal,maxDist=1e9){const fx=forward[0],fz=forward[2],fl=Math.hypot(fx,fz)||1,ux=fx/fl,uz=fz/fl,spread=1.25/focal+.15,out=[];
 for(const c of segs){if(c.b===c.a)continue;const dx=c.x-eye[0],dz=c.z-eye[2],zc=dx*ux+dz*uz,xc=dx*uz-dz*ux;if(zc<-c.r||Math.abs(xc)>zc*spread+c.r*1.42||zc*zc+xc*xc>maxDist*maxDist)continue;
  const last=out[out.length-1];if(last&&last[1]===c.a)last[1]=c.b;else out.push([c.a,c.b]);}return out;}
// Vertex ranges of the far ribbon outside the near window [k-10, k+near).
// Driving line (Gran Turismo style): apex-biased line coloured by what the car should be doing there:
// teal = accelerate, amber = hold/lift near the corner speed, red = brake. Built once from a grip/power profile.
let lineOn=true;const lineOff=new Float32Array(N);const bodyNowPhys=()=>active?raceConfig.car:carBody;
function buildLine(K){const lineCol=new Uint8Array(N),m=K.mass,kz=K.downforce,mu=K.mu*.80,vmax=new Float64Array(N),pw=Math.max(...K.torque.map(([r,t])=>t*r*TAU/60))*K.driveEfficiency;
 for(let i=0;i<N;i++){let k=0,kk=0;for(let j=-3;j<=3;j++){const q=track[(i+j+N)%N].k;k=Math.max(k,Math.abs(q));}for(let j=-7;j<=7;j++)kk+=track[(i+j+N)%N].k*(1-Math.abs(j)/8);
  lineOff[i]=clamp(kk*24,-2.6,2.6);const den=k-mu*kz/m;vmax[i]=den>1e-5?Math.min(90,Math.sqrt(mu*9.81/den)):90;}
 const back=Float64Array.from(vmax),fwd=Float64Array.from(vmax);
 for(let pass=0;pass<2;pass++)for(let i=2*N-1;i>=0;i--){const a=i%N,b=(i+1)%N,dec=6.0*K.mu+mu*kz*back[b]*back[b]/m;back[a]=Math.min(back[a],Math.sqrt(back[b]*back[b]+2*dec*step));}
 for(let pass=0;pass<2;pass++)for(let i=1;i<2*N;i++){const a=i%N,b=(i-1+N)%N,u=Math.max(fwd[b],5),acc=Math.max(.5,Math.min(K.mu*5,pw/(m*u))-.5*1.225*K.dragArea*u*u/m);fwd[a]=Math.min(vmax[a],Math.sqrt(u*u+2*acc*step));}
 for(let i=0;i<N;i++){const v=Math.min(back[i],fwd[i]);lineCol[i]=back[i]<fwd[i]-.4?2:v>vmax[i]-1.2?1:0;}return lineCol;}
const LINE_COL={};const curLineCol=()=>LINE_COL[bodyNowPhys()]||(LINE_COL[bodyNowPhys()]=buildLine(Race.spec(bodyNowPhys())));
const LINE_COLORS=[[.18,.55,1],[1,.80,.05],[1,.12,.06]];
const lineAt=q=>{const f=wrap(q,L)/step,i=Math.floor(f),t=f-i;return lineOff[i%N]+(lineOff[(i+1)%N]-lineOff[i%N])*t;};
// Drawn per frame from just ahead of the car, so it never sweeps under the camera or pops at rebuilds.
// Tyre smoke: puffs from the rear tyres while they spin or slide hard (burnouts, drifts, lock-ups).
const smoke=[];let lastSmokeT=0;
function updateSmoke(){const t=performance.now(),dt=clamp((t-lastSmokeT)/1000,0,.05);lastSmokeT=t;
 for(const q of smoke){q.age+=dt;q.y+=dt*(.6+q.age*.4);q.r=Math.min(1.1,q.r+dt*.9);q.x+=q.vx*dt;q.z+=q.vz*dt;}while(smoke.length&&smoke[0].age>1.4)smoke.shift();
 if(!active||paused)return;const K=Race.spec(raceConfig.car),p=at(s),yaw=p.yaw+heading,sy=Math.sin(yaw),cy=Math.cos(yaw),cx=p.x+p.rx*d,cz=p.z+p.rz*d,gy=ground(p,d);
 const spin=Math.max((carState.w[2]+carState.w[3])/2*K.tyreR.radius-Math.max(carState.vx,0),0),slide=Math.max(carState.slip[2],carState.slip[3]),amt=carState.burnout?clamp(spin/8,0,1):clamp((slide-1.7)/1.5,0,1)*clamp(v/6,0,1);
 if(amt<.05||smoke.length>70||(carState.contact&&v<4))return;const rz=-K.wheelbase*K.frontWeight;
 for(const sd of [-1,1])if(Math.random()<amt){const lx=sd*K.trackR/2,x=cx+lx*cy+rz*sy,z=cz-lx*sy+rz*cy;smoke.push({x,y:gy+.25,z,r:.35,age:0,vx:(Math.random()-.5)*1.2-sy*Math.min(v,8)*.2,vz:(Math.random()-.5)*1.2-cy*Math.min(v,8)*.2});}}
function drawSmoke(){for(const q of smoke){const f=1-q.age/1.4,c=[.78*f+.2,.79*f+.2,.82*f+.21],r=q.r;
 quad([q.x-r,q.y-r*.6,q.z],[q.x+r,q.y-r*.6,q.z],[q.x+r,q.y+r*.6,q.z],[q.x-r,q.y+r*.6,q.z],c,true);quad([q.x,q.y-r*.6,q.z-r],[q.x,q.y-r*.6,q.z+r],[q.x,q.y+r*.6,q.z+r],[q.x,q.y+r*.6,q.z-r],c,true);}}
function drivingLine(){const s0=Math.ceil((s+4)/4)*4;for(let q=s0;q<s+300;q+=4){const x=q-s,q1=q,q2=q+4,p1=at(q1),p2=at(q2),w1=.36*clamp((x-4)/12,0,1),w2=.36*clamp((x+4)/12,0,1),o1=lineAt(q1),o2=lineAt(q2),c=LINE_COLORS[curLineCol()[Math.floor(wrap(q1,L)/step)%N]];
 quad(wp(p1,o1-w1,.07),wp(p2,o2-w2,.07),wp(p2,o2+w2,.07),wp(p1,o1+w1,.07),c,true);}}
function farWindow(k,near){const S=farSeg.length-1,gA=Math.floor(wrap(k-10,N)/FAR_STEP),gB=Math.min(S,Math.ceil(wrap(k+near,N)/FAR_STEP));
 const r=gA<gB?[[0,gA],[gB,S]]:[[gB,gA]];return r.filter(([x,y])=>y>x).map(([x,y])=>[farSeg[x],farSeg[y]]);}
// Camera presets in the spirit of Gran Turismo's views.
// near: scenery higher than 2.2 m above the road and closer than near[1] m to a chase camera fades out (by near[0] m it is gone), so the camera
// swinging wide through a bend never fills the screen with a tree canopy. The car is further away and lower than the cut.
const CAMS={high:{dist:11.5,h:5.6,pitch:-.20,focal:1.0,blend:.30,rate:8,near:[7,14]},far:{dist:8.4,h:3.4,pitch:-.11,focal:1.06,blend:.28,rate:9,near:[5,10]},
 bumper:{fwd:2.3,h:.62,pitch:0,focal:1.0,blend:.12,rate:14},hood:{fwd:.38,h:1.36,pitch:0,focal:1.08,blend:.2,rate:12},
 tv:{dist:11.5,h:5.6,pitch:-.20,focal:1.0,blend:.30,rate:8},top:{dist:11.5,h:5.6,pitch:-.20,focal:1.0,blend:.30,rate:8}}; // tv/top: replay only, placed in render()
let camYaw=0,lastCamT=0,camFocal=1.0,camLag=0,nearFade=[0,0,0],lobbyShift=0;const narrowMQ=matchMedia('(max-width:1100px)');let cachedK=-1,cachedScene=new Float32Array(0),segCache=new Map(),staticCount=0;let baseK=0;let cameraMode='high';$('camera').onchange=e=>cameraMode=e.target.value;
function render(){let p=at(s),yaw=p.yaw+heading,sy=Math.sin(yaw),cy=Math.cos(yaw),pitch=Math.atan2(at(s+14).y-at(s-4).y,18)*.65, cam=CAMS[cameraMode]||CAMS.high,chase=!!cam.dist;let cx=p.x+p.rx*d,cz=p.z+p.rz*d,cyy=ground(p,d);// Camera aims between where the car is travelling and where the road goes 10-40 m ahead, smoothed,
// so the road ahead stays in view through bends and slides.
 const tNow=performance.now(),cdt=clamp((tNow-lastCamT)/1000,0,.1);lastCamT=tNow;
 const tgt=at(s+clamp(v*.55,10,40)),roadYaw=Math.atan2(tgt.x+tgt.rx*d*.5-cx,tgt.z+tgt.rz*d*.5-cz);
 const travel=(carState.vx||0)>1?yaw+clamp(Math.atan2(carState.vy||0,carState.vx),-.6,.6):yaw,camTarget=travel+ang(roadYaw-travel)*cam.blend*clamp((v-4)/14,0,1)*(carState.contact?.3:1);
 const dy=ang(camTarget-camYaw);camYaw=cdt===0?camTarget:camYaw+dy*Math.min(1,cdt*cam.rate*(Math.abs(dy)>1.2?3:1));{const fTarget=cam.focal*(1-(active?.20*clamp((v-15)/70,0,1):0));camFocal=cdt===0?fTarget:camFocal+(fTarget-camFocal)*Math.min(1,cdt*1.5);} // field of view widens with speed, eased so a crash does not jolt it
 if(!active){camYaw=yaw+tNow*.00028+.6;} // lobby showroom: slow orbit around the car
 const ks=Math.sin(camYaw),kc=Math.cos(camYaw);
 camLag+=(clamp(-(carState.ax||0)*.045,-.35,.55)-camLag)*Math.min(1,cdt*4); // slight pull-back under braking, GT-style
 let dist=!active?(narrowMQ.matches?6.2:8):chase?cam.dist+camLag:0,eye=!active||chase?[cx-ks*dist,cyy+(active?cam.h:1.55),cz-kc*dist]:[cx+sy*cam.fwd,cyy+cam.h,cz+cy*cam.fwd];pitch+=active?cam.pitch:-.06;
 if(active&&!paused){const rough=(carState.surface||[]).reduce((m,x)=>Math.max(m,x),0),amp=(rough===1?.016:rough===2?.03:0)*clamp(v/20,0,1),t=tNow/1000; // speed buzz, kerb and grass rumble
  eye[1]+=amp*(Math.sin(t*41)+.6*Math.sin(t*67+1.3));eye[0]+=amp*.6*Math.sin(t*53+.4);eye[2]+=amp*.6*Math.sin(t*47+2.1);pitch+=amp*.15*Math.sin(t*59);}let cameraYaw=camYaw;
 if(replaying&&(cameraMode==='tv'||cameraMode==='top')){const target=[cx,cyy+.7,cz];
  if(cameraMode==='top'){eye=[cx-sy*3,cyy+32,cz-cy*3];cameraYaw=yaw;pitch=-1.38;camFocal=1.15;}
  else{ // TV: trackside cameras every 140 m, each just ahead of the car, alternating sides; zoom follows distance
   const st=Math.ceil((s+12)/140)*140,side=Math.floor(st/140)%2?1:-1;eye=wp(at(wrap(st,L)),side*(half+10),4.2);
   const dx=target[0]-eye[0],dy=target[1]-eye[1],dz=target[2]-eye[2],hz=Math.hypot(dx,dz);cameraYaw=Math.atan2(dx,dz);pitch=Math.atan2(dy,hz);camFocal=clamp(hz/22,1,3.2);}}
 lobbyShift=!active&&!narrowMQ.matches?3.1:0;nearFade=active&&!(replaying&&(cameraMode==='tv'||cameraMode==='top'))&&cam.near?[cam.near[0],cam.near[1],cyy+2.2]:[0,0,0];let cs=Math.sin(cameraYaw),cc=Math.cos(cameraYaw);let right=[cc,0,-cs],forward=[cs*Math.cos(pitch),Math.sin(pitch),cc*Math.cos(pitch)],up=cross(forward,right);if(lobbyShift)eye=[eye[0]+right[0]*lobbyShift,eye[1],eye[2]+right[2]*lobbyShift];verts=[];if(!farData)buildFar();if(!landData)buildLand();let k=Math.floor(s/step/8)*8;let rebuild=k!==cachedK;if(rebuild){
// Continuous road, sloped terrain strips, geometric roadside objects.
const segs=[],used=new Map();for(let j=-10;j<(gl?NEAR_GPU:NEAR_CPU);j++){const i=wrap(k+j,N),key=i*4+(j<30?1:0)+(j<55?2:0);let seg=segCache.get(key);if(!seg){const save=verts;verts=[];{const a=track[i],b=track[(i+1)%N];let alt=i%2,gr=.94+rng(i*37)*.13,grass=[.27*gr,.74*gr,.11*gr];roadstrip(a,b,-half,half,[.31+(gr-1)*.10,.32+(gr-1)*.10,.355+(gr-1)*.10],.04);
// Subtle wear bands, placed on the road geometry, not on the screen.
for(let side of [-1,1])roadstrip(a,b,side*1.25,side*1.60,[.26+(gr-1)*.08,.27+(gr-1)*.08,.30+(gr-1)*.08],.046);for(let side of [-1,1]){let bounds=[half,half+.8,8,13,23,40,70,110],ext=extentAt(i,side);for(let q=0;q<bounds.length-1;q++)if(bounds[q]<ext){const x2=Math.min(bounds[q+1],ext);if(q===0)roadstrip(a,b,side*bounds[q],side*x2,[.78,.70,.42],-.025);else grassStrip(a,b,side*bounds[q],side*x2,-.025,x2===110);}roadstrip(a,b,side*(half-.20),side*(half-.35),paint.white,.065);if(road.curb(i*step,side))roadstrip(a,b,side*(half+.05),side*(half+1.10),alt?paint.red:paint.white,.09);else roadstrip(a,b,side*(half+.05),side*(half+.22),[.80,.79,.74],.07);rail(a,b,side*8.2);if(i%3===0)marker(a,side,i);if(i%2===0)grassTuft(a,side,i);if(i%2===0)forest(a,side,i,0,j<30);if(i%4===1)forest(a,side,i+5,1,false);if(gl&&j<55&&i%6===3)forest(a,side,i+11,2,false);}}seg=new Float32Array(verts);verts=save;}used.set(key,seg);segs.push(seg);}
// Each track point's roadside geometry is cached: a rebuild only generates the few points that entered the window.
segCache=used;let total=0;for(const q of segs)total+=q.length;const scene=new Float32Array(total);total=0;for(const q of segs){scene.set(q,total);total+=q.length;}
cachedK=k;farRanges=farWindow(k,gl?NEAR_GPU:NEAR_CPU);if(gl){gl.bindBuffer(gl.ARRAY_BUFFER,staticBuffer);gl.bufferData(gl.ARRAY_BUFFER,scene,gl.STATIC_DRAW);staticCount=scene.length/6;}else cachedScene=scene;}verts=[];if(lineOn&&active)drivingLine();updateSmoke();drawSmoke();if(chase||!active){ // contact shadow follows the road surface (grade and banking) so it never slices the car
 const hd=yaw-p.yaw,ch=Math.cos(hd),sh=Math.sin(hd),pt=t=>{const lat=Math.cos(t)*1.14,fwd=Math.sin(t)*2.35;return wp(at(wrap(s+fwd*ch-lat*sh,L)),d+fwd*sh+lat*ch,.047);},center=wp(p,d,.047);for(let j=0;j<24;j++)tri(center,pt(j*TAU/24),pt((j+1)*TAU/24),[.19,.22,.25],true);car(p,yaw,d,null,s);}if(ghostOn&&active&&ghost&&ghost.id===raceConfig.id){const t=Math.min(carState.ticks,ghost.n-1),gs=ghost.s[t],gp=at(gs),gd=ghost.d[t];if(Math.abs(gs-s)<300)car(gp,gp.yaw+ghost.h[t],gd,{ax:ghost.ax[t],ay:ghost.ay[t],delta:ghost.delta[t],vx:ghost.vx[t],brake:0},gs);}if(active&&cameraMode==='hood'&&bodyNow()!=='f1'){ // Physical hood mesh, not a screen-space illustration.
let X=cx,Z=cz,Y=cyy;let lp=(x,y,z)=>[X+x*cy+z*sy,Y+y,Z-x*sy+z*cy];quad(lp(-.95,.68,.95),lp(.95,.68,.95),lp(.83,.45,2.2),lp(-.83,.45,2.2),[.88,.90,.88]);quad(lp(-.95,.68,.95),lp(-.83,.45,2.2),lp(-.9,.40,2.2),lp(-1,.58,.95),[.65,.68,.66]);}
if(gl){gpuRender(eye,right,up,forward,cameraYaw,pitch);}else {cpuGrid();const S=farSeg.length-1,g0=Math.ceil(wrap(k+NEAR_CPU,N)/FAR_STEP),lists=[[cachedScene,0,cachedScene.length],[verts,0,verts.length]];
 for(let g=g0;g<g0+170;g++){const q=g%S;lists.push([farData,farSeg[q]*6,farSeg[q+1]*6],[farTreeData,farTreeSeg[q]*6,farTreeSeg[q+1]*6]);}for(const [a,b] of visibleChunks(landSeg,eye,forward,camFocal,1700))lists.push([landData,a*6,b*6]);software(eye,right,up,forward,lists);paintASCII(swimg.data,cameraYaw,pitch);}}
// Each cell is a real monochrome ASCII font mask. No scene-colored background.
const cw=4,ch=6,aw=16,ah=24;const glyphCanvas=document.createElement('canvas');const glyphCtx=glyphCanvas.getContext('2d',{willReadFrequently:true});
const candidates=' .,:;-=+*oxX#%@';
function drawGlyph(c){glyphCtx.clearRect(0,0,aw,ah);glyphCtx.font='bold 24px monospace';glyphCtx.textBaseline='middle';glyphCtx.textAlign='center';glyphCtx.fillStyle='#fff';glyphCtx.fillText(c,aw/2,ah/2+.2);return glyphCtx.getImageData(0,0,aw,ah).data;}
glyphCanvas.width=aw;glyphCanvas.height=ah;const sorted=[...candidates].map(c=>({c,coverage:drawGlyph(c).filter((_,i)=>i%4===3).reduce((a,b)=>a+b,0)})).sort((a,b)=>a.coverage-b.coverage);const ramp=sorted.map(o=>o.c).join('');glyphCanvas.width=aw*ramp.length;glyphCanvas.height=ah;glyphCtx.font='bold 24px monospace';glyphCtx.textBaseline='middle';glyphCtx.textAlign='center';glyphCtx.fillStyle='#fff';for(let i=0;i<ramp.length;i++)glyphCtx.fillText(ramp[i],i*aw+aw/2,ah/2+.2);
const SS=2; // scene rendered at 2x the glyph grid, averaged per cell: stable, less shimmer
const levels=[[320,120],[480,180],[640,240],[800,300],[960,360]],modeNames=['color','raw','pure','mono','white'];let skyProgram,skyLoc;let level=2,autoLevel=2,gridW=0,gridH=0,post,postLoc={},quadBuffer,sceneTex,depthRB,fbo,atlas;let fps=0,frameCount=0,measureAt=performance.now(),lastAdjust=measureAt,slowWindows=0,fastWindows=0,renderMs=0,windowHitch=false;
function setGrid(next){level=next;let [w,h]=levels[next];if(w===gridW&&h===gridH)return;gridW=w;gridH=h;gl.bindTexture(gl.TEXTURE_2D,sceneTex);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w*SS,h*SS,0,gl.RGBA,gl.UNSIGNED_BYTE,null);gl.bindRenderbuffer(gl.RENDERBUFFER,depthRB);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_STENCIL,w*SS,h*SS);gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('ASCII framebuffer incomplete');gl.bindFramebuffer(gl.FRAMEBUFFER,null);}
if(gl){try{sceneTex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,sceneTex);for(let [key,val] of [[gl.TEXTURE_MIN_FILTER,gl.NEAREST],[gl.TEXTURE_MAG_FILTER,gl.NEAREST],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,key,val);depthRB=gl.createRenderbuffer();fbo=gl.createFramebuffer();
 // The depth renderbuffer must be bound and given storage before it can be attached; otherwise WebGL rejects the
 // attachment and the scene renders without depth testing (far terrain painted over the road).
 gl.bindRenderbuffer(gl.RENDERBUFFER,depthRB);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_STENCIL,levels[level][0]*SS,levels[level][1]*SS);
 gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,sceneTex,0);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_STENCIL_ATTACHMENT,gl.RENDERBUFFER,depthRB);
 if(gl.getFramebufferAttachmentParameter(gl.FRAMEBUFFER,gl.DEPTH_STENCIL_ATTACHMENT,gl.FRAMEBUFFER_ATTACHMENT_OBJECT_TYPE)!==gl.RENDERBUFFER)throw Error('Depth buffer could not be attached');
 gridW=0;gridH=0;setGrid(level);
 atlas=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,atlas);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,glyphCanvas);for(let [key,val] of [[gl.TEXTURE_MIN_FILTER,gl.LINEAR],[gl.TEXTURE_MAG_FILTER,gl.LINEAR],[gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE],[gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE]])gl.texParameteri(gl.TEXTURE_2D,key,val);
 post=gl.createProgram();gl.attachShader(post,shader(gl.VERTEX_SHADER,`attribute vec2 p; varying vec2 uv; void main(){uv=p*.5+.5;gl_Position=vec4(p,0.,1.);}`));gl.attachShader(post,shader(gl.FRAGMENT_SHADER,`precision highp float; varying vec2 uv;uniform sampler2D scene, glyphs;uniform vec2 grid;uniform float yaw,pitch,mode,speedFx;
 void main(){vec2 cell=floor(uv*grid),at=(cell+.5)/grid,o=.25/grid;vec3 c=(texture2D(scene,at+vec2(-o.x,-o.y)).rgb+texture2D(scene,at+vec2(o.x,-o.y)).rgb+texture2D(scene,at+vec2(-o.x,o.y)).rgb+texture2D(scene,at+o).rgb)*.25;vec2 rd=at-vec2(.5,.46);float sk=speedFx*max(dot(rd,rd)-.06,0.)*.3;if(sk>.002){c=(c+texture2D(scene,at-rd*sk*.33).rgb+texture2D(scene,at-rd*sk*.66).rgb+texture2D(scene,at-rd*sk).rgb)*.25;}
 float l=dot(c,vec3(.2126,.7152,.0722));float ix=clamp(floor((.52+.48*sqrt(clamp(l,0.,1.)))*float(${ramp.length-1})+.5),2.,float(${ramp.length-1}));if(mode==1.){gl_FragColor=vec4(c,1.);return;}vec2 fr=fract(uv*grid);vec2 sampleUV=vec2((ix+clamp(fr.x,.04,.96))/float(${ramp.length}),clamp(1.-fr.y,.03,.97));float mask=texture2D(glyphs,sampleUV).a;float peak=max(max(c.r,c.g),c.b);vec3 cs=clamp(mix(vec3(l),c,1.6),0.,1.);vec3 fg=clamp(pow(cs,vec3(.78))*1.45+.04,0.,1.);if(mode==2.)fg=clamp(c/max(peak,.001)*.99+.08,0.,1.);if(mode==3.)fg=vec3(.28,1.,.53)*(.52+.48*sqrt(l));else if(mode==4.)fg=vec3(.55+.45*sqrt(l));vec3 bg=mode==0.?clamp(pow(cs,vec3(.85))*.78,0.,1.):vec3(.012,.018,.026);if(mode==0.)fg=clamp(pow(cs,vec3(.8))*1.22+.05,0.,1.);gl_FragColor=vec4(mix(bg,fg,mask*(mode==0.?.85:1.)),1.);}`));gl.linkProgram(post);if(!gl.getProgramParameter(post,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(post));for(let name of ['scene','glyphs','grid','yaw','pitch','mode','speedFx'])postLoc[name]=gl.getUniformLocation(post,name);postLoc.p=gl.getAttribLocation(post,'p');quadBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,quadBuffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);skyProgram=gl.createProgram();gl.attachShader(skyProgram,shader(gl.VERTEX_SHADER,`attribute vec2 p; varying vec2 uv;void main(){uv=p*.5+.5;gl_Position=vec4(p,0.,1.);}`));gl.attachShader(skyProgram,shader(gl.FRAGMENT_SHADER,`precision highp float;varying vec2 uv;uniform float yaw,pitch;
 float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1.,0.)),f.x),mix(h(i+vec2(0.,1.)),h(i+vec2(1.)),f.x),f.y);}
void main(){vec2 at=uv;vec3 c;float yy=1.-at.y;float f=clamp((yy+pitch*.36)/.64,0.,1.);float az=yaw+atan((at.x-.5)/.59);float el=(.47-yy)*.75+pitch;vec2 p=vec2(az*5.,el*12.);float cloud=clamp((.65*n(p)+.25*n(p*2.1)+.1*n(p*4.4)-.48)*6.5,0.,1.)*clamp((el+.07)*10.,0.,1.);c=mix(mix(vec3(.08,.40,.88),vec3(.55,.75,.97),f),vec3(1.,1.,.98),cloud);gl_FragColor=vec4(c,1.);}`));gl.linkProgram(skyProgram);if(!gl.getProgramParameter(skyProgram,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(skyProgram));skyLoc={p:gl.getAttribLocation(skyProgram,'p'),yaw:gl.getUniformLocation(skyProgram,'yaw'),pitch:gl.getUniformLocation(skyProgram,'pitch')};}catch(e){useCPU(e);autoLevel=2;}}
function gpuRender(eye,right,up,forward,yaw,pitch){let q=$('quality').value;setGrid(q==='auto'?autoLevel:Number(q));let width=Math.min(3840,Math.max(gridW*4,Math.round(raster.clientWidth*(window.devicePixelRatio||1))));width=Math.round(width/16)*16;let height=width*9/16;if(raster.width!==width||raster.height!==height){raster.width=width;raster.height=height;}
 gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.viewport(0,0,gridW*SS,gridH*SS);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.disable(gl.DEPTH_TEST);gl.useProgram(skyProgram);gl.bindBuffer(gl.ARRAY_BUFFER,quadBuffer);gl.enableVertexAttribArray(skyLoc.p);gl.vertexAttribPointer(skyLoc.p,2,gl.FLOAT,false,0,0);gl.uniform1f(skyLoc.yaw,yaw);gl.uniform1f(skyLoc.pitch,pitch);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);gl.disableVertexAttribArray(skyLoc.p);gl.useProgram(program);gl.enable(gl.DEPTH_TEST);gl.uniform3fv(loc.uEye,eye);gl.uniform3fv(loc.uRight,right);gl.uniform3fv(loc.uUp,up);gl.uniform3fv(loc.uForward,forward);gl.uniform2f(loc.uFocal,camFocal,camFocal*16/9);gl.uniform3f(loc.uNear,nearFade[0],nearFade[1],nearFade[2]||0);
 function draw(buf,count,first=0){if(count<=0)return;gl.bindBuffer(gl.ARRAY_BUFFER,buf);gl.enableVertexAttribArray(loc.aPosition);gl.vertexAttribPointer(loc.aPosition,3,gl.FLOAT,false,24,0);gl.enableVertexAttribArray(loc.aColor);gl.vertexAttribPointer(loc.aColor,3,gl.FLOAT,false,24,12);gl.drawArrays(gl.TRIANGLES,first,count);}
 draw(staticBuffer,staticCount);if(landBuf){for(const [a,b] of visibleChunks(landSeg,eye,forward,camFocal))draw(landBuf,b-a,a);for(const [a,b] of visibleChunks(landTreeSeg,eye,forward,camFocal))draw(landTreeBuf,b-a,a);}if(farBuf){for(const [a,b] of farRanges)draw(farBuf,b-a,a);draw(farTreeBuf,farTreeData.length/6);}gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(verts),gl.DYNAMIC_DRAW);draw(buffer,verts.length/6);gl.disableVertexAttribArray(loc.aPosition);gl.disableVertexAttribArray(loc.aColor);
 gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,raster.width,raster.height);gl.disable(gl.DEPTH_TEST);gl.useProgram(post);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,sceneTex);gl.uniform1i(postLoc.scene,0);gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,atlas);gl.uniform1i(postLoc.glyphs,1);gl.uniform2f(postLoc.grid,gridW,gridH);gl.uniform1f(postLoc.yaw,yaw);gl.uniform1f(postLoc.pitch,pitch);gl.uniform1f(postLoc.mode,modeNames.indexOf($('mode').value));gl.uniform1f(postLoc.speedFx,active?clamp((v-25)/55,0,1):0);gl.bindBuffer(gl.ARRAY_BUFFER,quadBuffer);gl.enableVertexAttribArray(postLoc.p);gl.vertexAttribPointer(postLoc.p,2,gl.FLOAT,false,0,0);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);gl.disableVertexAttribArray(postLoc.p);gl.activeTexture(gl.TEXTURE0);
}
raster.addEventListener('webglcontextlost',e=>{e.preventDefault();useCPU('WebGL context lost');cachedK=-1;autoLevel=1;lastState='';});
function noise2(x,y){let a=Math.floor(x),b=Math.floor(y),u=x-a,v=y-b;u=u*u*(3-2*u);v=v*v*(3-2*v);return (hash3(a,b,7)*(1-u)+hash3(a+1,b,7)*u)*(1-v)+(hash3(a,b+1,7)*(1-u)+hash3(a+1,b+1,7)*u)*v;}
function skyColor(x,y,yaw,pitch){let f=clamp((y/H+pitch*.36)/.64,0,1),az=yaw+Math.atan((x-W*.5)/(W*.59)),el=(.47-y/H)*.75+pitch;let ax=az*5,ay=el*12,n=.57*noise2(ax,ay)+.26*noise2(ax*2.1,ay*2.1)+.11*noise2(ax*4.4,ay*4.4)+.06*noise2(ax*9,ay*9);let cloud=clamp((n-.48)*6.5,0,1)*clamp((el+.07)*10,0,1),shade=clamp(.78+.28*noise2(ax+2,ay+1),0,1);let rr=20+120*f,gg=102+89*f,bb=224+23*f;return [rr+(255*shade-rr)*cloud,gg+(250*shade-gg)*cloud,bb+(244*shade-bb)*cloud];}
let cpuFrame=out.createImageData(view.width,view.height);const maskPixels=glyphCtx.getImageData(0,0,glyphCanvas.width,glyphCanvas.height).data;const cpuMasks=Array.from(ramp,(_,i)=>Array.from({length:cw*ch},(_,j)=>{let total=0;for(let yy=0;yy<4;yy++)for(let xx=0;xx<4;xx++)total+=maskPixels[((Math.floor(j/cw)*4+yy)*glyphCanvas.width+i*aw+(j%cw)*4+xx)*4+3];return Math.round(total/16);}));
const cpuLevels=[[240,90],[400,150],[480,180],[640,240],[768,288]];function cpuGrid(){let q=$('quality').value,next=q==='auto'?autoLevel:Number(q),[w,h]=cpuLevels[next];if(w===W&&h===H&&view.width===W*cw)return;W=w;H=h;source.width=W;source.height=H;view.width=W*cw;view.height=H*ch;swimg=g.createImageData(W,H);zbuf=new Float32Array(W*H);cpuFrame=out.createImageData(view.width,view.height);}
const skyW=128,skyH=48,skyPixels=new Uint8Array(skyW*skyH*3);let skyKey='';function refreshSky(yaw,pitch){let key=Math.round(yaw*80)+':'+Math.round(pitch*80);if(key===skyKey)return;skyKey=key;for(let y=0;y<skyH;y++)for(let x=0;x<skyW;x++){let c=skyColor(x*W/skyW,y*H/skyH,yaw,pitch),q=(y*skyW+x)*3;skyPixels[q]=c[0];skyPixels[q+1]=c[1];skyPixels[q+2]=c[2];}}
const tileCache=new Array(32768);const gamma=Array.from({length:256},(_,i)=>Math.min(255,Math.round(Math.pow(i/255,.72)*390+14)));const indexLUT=Array.from({length:256},(_,i)=>Math.max(2,Math.round((.52+.48*Math.sqrt(i/255))*(ramp.length-1))));
function smoothTile(r,g,b){let key=(r>>3)<<10|(g>>3)<<5|(b>>3),tile=tileCache[key];if(tile)return tile;r=(r&248)|4;g=(g&248)|4;b=(b&248)|4;let lum=(.2126*r+.7152*g+.0722*b),sat=v=>Math.max(0,Math.min(255,Math.round(lum+(v-lum)*1.6)));let m=cpuMasks[indexLUT[lum|0]],fr=gamma[sat(r)],fg=gamma[sat(g)],fb=gamma[sat(b)];tile=new Uint32Array(24);for(let j=0;j<24;j++){let t=m[j]/255;const br=r*.62,bgc=g*.62,bb=b*.62;tile[j]=0xff000000|(((bb+(fb-bb)*t*.85)|0)<<16)|(((bgc+(fg-bgc)*t*.85)|0)<<8)|((br+(fr-br)*t*.85)|0);}return tileCache[key]=tile;}
function paintASCII(img,yaw,pitch){let mode=$('mode').value, dest=new Uint32Array(cpuFrame.data.buffer),raw=mode==='raw',smooth=mode==='color',br=smooth?19:3,bg=smooth?23:5,bb=smooth?27:7;if(!smooth)dest.fill(0xff000000|(bb<<16)|(bg<<8)|br);refreshSky(yaw,pitch);for(let y=0;y<H;y++)for(let x=0;x<W;x++){let q=(y*W+x)*4;let r=img[q],gg=img[q+1],b=img[q+2];if(img[q+3]<100){let k=((y*skyH/H|0)*skyW+(x*skyW/W|0))*3;r=skyPixels[k];gg=skyPixels[k+1];b=skyPixels[k+2];}if(smooth){let t=smoothTile(r,gg,b),j=y*ch*view.width+x*cw,w=view.width;for(let k=0;k<24;k+=4,j+=w){dest[j]=t[k];dest[j+1]=t[k+1];dest[j+2]=t[k+2];dest[j+3]=t[k+3];}continue;}let lum=(.2126*r+.7152*gg+.0722*b)|0,ix=indexLUT[lum],fr=gamma[r],fg=gamma[gg],fb=gamma[b];if(mode==='pure'){let peak=Math.max(r,gg,b,1);fr=Math.min(255,r*255/peak+18);fg=Math.min(255,gg*255/peak+18);fb=Math.min(255,b*255/peak+18);}else if(mode==='mono'){fg=132+123*Math.sqrt(lum/255);fr=fg*.28;fb=fg*.53;}else if(mode==='white'){fr=fg=fb=140+115*Math.sqrt(lum/255);}let m=cpuMasks[ix],origin=y*ch*view.width+x*cw;if(raw){let col=0xff000000|(b<<16)|(gg<<8)|r;for(let dy=0;dy<ch;dy++)dest.fill(col,origin+dy*view.width,origin+dy*view.width+cw);continue;}for(let dy=0;dy<ch;dy++){let row=origin+dy*view.width;for(let dx=0;dx<cw;dx++){let t=m[dy*cw+dx];if(t===0)continue;dest[row+dx]=0xff000000|(((bb+(fb-bb)*t/255)|0)<<16)|(((bg+(fg-bg)*t/255)|0)<<8)|((br+(fr-br)*t/255)|0);}}}out.putImageData(cpuFrame,0,0);}

// ---------- Game flow, ASCII interface and input ----------
const storage={mem:{},get(k){try{let v=localStorage.getItem(k);return v==null?this.mem[k]??null:JSON.parse(v);}catch{return this.mem[k]??null;}},set(k,v){this.mem[k]=v;try{localStorage.setItem(k,JSON.stringify(v));}catch{}}};
function guestName(){let n=storage.get('redline-guest');if(!n){n='Driver '+Math.floor(1000+Math.random()*9000);storage.set('redline-guest',n);}return n;}
let online=false,ranked=false,runningToken=null,attempt=null,leaderboard=null,runs=[],raceConfig=challenge,accumulator=0,finishBusy=false,ready=false,practiceBest={},latestResult=null,lastRun=null,startPending=false,goAt=0;
function time(t){if(t==null)return '--:--.---';let ms=Math.round(t*1000),m=Math.floor(ms/60000),sec=Math.floor(ms/1000)%60;return `${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}.${String(ms%1000).padStart(3,'0')}`;}
async function api(path,data){let res=await fetch('/api/'+path,{...(data===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}),signal:AbortSignal.timeout(5000)});let b=await res.json();if(!res.ok)throw Error(b.error||'Server unavailable');return b;}
// Ghost and best runs. Runs replay exactly from their inputs, so a best run is stored as inputs and
// re-simulated into a pose track (and a time-at-distance table for the live delta) when a run starts.
let ghostOn=true,ghost=null,runTrace=[];const TRACE_STEP=10;
const bestKey=c=>Race.VERSION+'-best-'+(c.practiceOnly?'lap':c.number)+'-'+c.car;
function loadBest(c){const b=storage.get(bestKey(c));return b&&b.id===c.id.replace(/-\d{4}-\d\d-\d\d/,'')?b:null;}
function saveBest(c,time,inputs){const cur=loadBest(c);if(cur&&cur.time<=time)return false;storage.set(bestKey(c),{id:c.id.replace(/-\d{4}-\d\d-\d\d/,''),time,inputs,assists:c.assists});return true;}
function buildGhost(c,b=loadBest(c)){if(!b)return null;const cfg=Race.withCar(c,c.car,b.assists),a=Race.initial(cfg),max=cfg.maxTicks;const S=[],D=[],Hd=[],AX=[],AY=[],DL=[],VX=[],tAt=[],tr=[];
 try{for(const [code,n] of b.inputs)for(let j=0;j<n&&!a.done&&a.ticks<max;j++){Race.step(a,code,cfg,road);S.push(a.s);D.push(a.d);Hd.push(a.heading);AX.push(a.ax);AY.push(a.ay);DL.push(a.delta);VX.push(a.vx);
  const x=Math.floor((a.s-cfg.start)/TRACE_STEP);while(tAt.length<=x&&x>=0){tAt.push(a.ticks/Race.HZ);tr.push(a.v);}}}catch{return null;}
 if(!a.done||a.invalid)return null;const F=x=>Float32Array.from(x);return {id:c.id,n:S.length,s:F(S),d:F(D),h:F(Hd),ax:F(AX),ay:F(AY),delta:F(DL),vx:F(VX),tAt,trace:tr,time:b.time};}
function liveDelta(){if(!ghost||ghost.id!==raceConfig.id)return null;const x=(s-raceConfig.start)/TRACE_STEP,i=Math.floor(x);if(i<1||i+1>=ghost.tAt.length)return null;
 const tg=ghost.tAt[i]+(ghost.tAt[i+1]-ghost.tAt[i])*(x-i);return carState.ticks/Race.HZ-tg;}
function traceChart(a,b){if(!a||a.length<4)return '';const cols=46,rows=7,n=Math.max(a.length,b?b.length:0),top=Math.max(...a,...(b||[0]))*1.05,grid=Array.from({length:rows},()=>Array(cols).fill(' '));
 const plot=(arr,ch)=>{for(let c=0;c<cols;c++){const i=Math.min(arr.length-1,Math.floor(c/cols*n));if(i<0)continue;const r=rows-1-Math.min(rows-1,Math.floor(arr[i]/top*rows));grid[r][c]=grid[r][c]!==' '&&grid[r][c]!==ch?'#':ch;}};
 if(b)plot(b,'.');plot(a,'*');return `\nSPEED TRACE  * this run${b?'  . best':''}  (max ${Math.round(top*3.6/1.05)} km/h)\n`+grid.map(r=>'|'+r.join('')).join('\n')+'\n+'+'-'.repeat(cols);}
let wheelAngle=[0,0,0,0],lastWheelT=0;
function syncState(){let now=performance.now(),dt=clamp((now-lastWheelT)/1000,0,.05);lastWheelT=now;for(let i=0;i<4;i++)wheelAngle[i]=(wheelAngle[i]+(carState.w?carState.w[i]:0)*dt)%TAU;
 s=carState.s;d=carState.d;v=carState.v;heading=carState.heading;steer=carState.steer;elapsed=carState.time??carState.ticks/Race.HZ+carState.penalty;hit=carState.contact?1:0;}

// ASCII helpers
const esc=x=>String(x).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
const padS=(x,n)=>String(x).padStart(n),padE=(x,n)=>{x=String(x);return x.length>n?x.slice(0,n-1)+'~':x.padEnd(n);};
const span=(cls,t)=>`<span class="${cls}">${esc(t)}</span>`;
const ramp10=' .:-=+*#%@';
function frames(){for(const box of document.querySelectorAll('.box,.abtn')){if(box.querySelector(':scope>.fr'))continue;const title=box.dataset.title||'',h=box.dataset.fh||'-',v=box.dataset.fv||'|';
 const mk=(cls,html)=>{const e=document.createElement('span');e.className='fr '+cls;e.setAttribute('aria-hidden','true');e.innerHTML=html;box.prepend(e);};
 const dash=h.repeat(600);mk('fr-t','+'+h+h+(title?'[ <b>'+esc(title)+'</b> ]':'')+dash);mk('fr-b','+'+dash);mk('fr-l',(v+'\n').repeat(300));mk('fr-r',(v+'\n').repeat(300));mk('fr-c fr-c1','+');mk('fr-c fr-c2','+');}}
const TRACK_NAME='Nürburgring Nordschleife';function sectorName(c){return TRACK_NAME;}

// HUD -------------------------------------------------------------
function rpmBar(rpm){const K=Race.spec(raceConfig.car),cells=26,hi=K.redline,lo=hi*.33,n=clamp(Math.round((rpm-lo)/(hi-lo)*cells),0,cells);let out='';
 for(let i=0;i<cells;i++){const r=lo+(i+1)*(hi-lo)/cells,ch=i<n?'|':'.';out+=i<n?span(r>hi*.955?'red':r>hi*.87?'amb':'acc',ch):span('muted',ch);}return '['+out+']';}
function tyreCell(i){const slip=carState.slip?carState.slip[i]:0,load=carState.load?carState.load[i]:0,g=ramp10[clamp(Math.round(load/900),1,9)],cls=slip>1.15?'red':slip>.85?'amb':'acc';return '['+span(cls,g+g)+']';}
function gMeter(){const cols=11,rows=5,ax=(carState.ax||0)/9.81,ay=(carState.ay||0)/9.81,x=clamp(Math.round(5+ay*2.5),0,cols-1),y=clamp(Math.round(2-ax*1.6),0,rows-1);const lines=[];
 for(let r=0;r<rows;r++){let line='';for(let c=0;c<cols;c++){line+=c===x&&r===y?span('acc','o'):span('muted',c===5&&r===2?'+':c===5?':':r===2?'-':' ');}lines.push(line);}return lines;}
function hud(){const AFh=raceConfig.assists||{},kmh=Math.round(v*3.6),gear=carState.reverse?'R':(AFh.auto===false?'M':'')+carState.gear,target=carState.cornerSpeed,dist=clamp(s-raceConfig.start,0,raceConfig.length),corner=road.corner(s);
 $('hudNext').innerHTML=active&&!paused&&performance.now()>goAt?nextCorner():'';$('cue').textContent=active&&!paused&&v>target*.80+1.5&&performance.now()>goAt?'BRAKE > '+Math.round(target*.78*3.6):''; // cautious: following it keeps the car on the road
 const pen=carState.penalty>0?span('red','  +'+carState.penalty.toFixed(1)+'s'):'';
 const status=paused?span('amb','PAUSED'):active&&performance.now()<goAt?'ROLLING START':carState.invalid?span('red','INVALID · '+carState.reason):carState.contact?span('red','BARRIER CONTACT'):carState.burnout&&carState.gas>.5?span('amb','BURNOUT'):(carState.drift||0)>3?span('amb',`DRIFT ${Math.round(Math.abs(Math.atan2(carState.vy,Math.max(Math.abs(carState.vx),.1)))*57.3)}° · ${Math.round(carState.drift)}`):carState.airborne?span('amb','LIGHT · CREST'):carState.surface&&carState.surface.filter(x=>x===2).length>=2?span('amb','GRASS'):(ranked?'RANKED':'PRACTICE');
 $('hudMain').innerHTML=`<span class="big">${padS(kmh,3)}</span> km/h  ${span('acc',(String(gear)[0]==='M'?'':'G')+gear)}\n${rpmBar(carState.rpm||0)} ${padS(Math.round(carState.rpm||0),4)}\n${span('acc',time(elapsed))}${pen}${(()=>{const dl=liveDelta();return dl==null?'':'  '+span(dl<=0?'acc':'red',(dl<=0?'-':'+')+Math.abs(dl).toFixed(3));})()}\n${padS(Math.floor(dist),5)} / ${raceConfig.length.toFixed(0)} m  ${esc(corner.toUpperCase())}\n${status}`;
 const gm=gMeter(),gTot=Math.sqrt((carState.ax||0)**2+(carState.ay||0)**2)/9.81;
 const bt=carState.bt||[0,0,0,0],tf=Math.max(bt[0],bt[1]),tr=Math.max(bt[2],bt[3]),Kb=Race.spec(raceConfig.car),tcol=t=>t>Kb.padFade?'red':t>Kb.padFade*.85?'amb':t<Kb.padCold?'muted':'acc';
 $('hudCar').innerHTML=`DISC F ${span(tcol(tf),padS(Math.round(tf),3)+'C')} R ${span(tcol(tr),padS(Math.round(tr),3)+'C')}\nTYRES        G ${gTot.toFixed(2)}\n${tyreCell(0)} ${tyreCell(1)}  ${gm[0]}\n             ${gm[1]}\n             ${gm[2]}\n${tyreCell(2)} ${tyreCell(3)}  ${gm[3]}\n             ${gm[4]}`;
 const flag=(on,t,en=true)=>!en?span('red','-'.repeat(t.length)):on?span('acc',t):span('muted',t),k=Math.round(clamp(carState.steer,-1,1)*4)+4;
 const absOn=carState.abs&&carState.abs.some(x=>x<.97),tcOn=carState.tc<.97,psmOn=(carState.psm||0)>.02;
 $('hudPed').innerHTML=`THR [${span('acc','#'.repeat(Math.round(carState.gas*10)).padEnd(10,'.'))}]\nBRK [${span('red','#'.repeat(Math.round(carState.brake*10)).padEnd(10,'.'))}]\nSTR [${Array.from({length:9},(_,i)=>i===k?span('acc','#'):i===4?'|':'-').join('')}]\n${flag(absOn,'ABS',AFh.abs)} ${flag(tcOn,'TC',AFh.tc)} ${flag(psmOn,'STAB',AFh.stab)} ${flag(carState.reverse,'REV')}`;
 const pct=dist/raceConfig.length,cols=200;$('progress').textContent='['+'='.repeat(Math.floor(pct*cols))+'>'+' '.repeat(Math.max(0,cols-Math.floor(pct*cols)))+']';}
// What is coming: direction and sharpness of the next bend, its distance and name, and blind crests.
function nextCorner(){let found=-1,x0=8;while(x0<200&&Math.abs(at(s+x0).k)>1/400)x0+=4; // skip the bend we are in
 for(let x=x0+8;x<=x0+420;x+=4){const k=Math.abs(at(s+x).k);if(k>1/240){found=x;break;}}let out='';
 if(found>=0){let kMax=0,sum=0;for(let x=found;x<found+140;x+=4){const k=at(s+x).k;sum+=k;if(Math.abs(k)>Math.abs(kMax))kMax=k;}
  const R=1/Math.abs(kMax),n=R<45?3:R<95?2:1,dir=sum>0?'R':'L',arrow=(dir==='R'?'>':'<').repeat(n),name=road.corner(s+found+30)||road.corner(s+found);
  out=`<span class="arrow">${dir==='L'?arrow+' ':''}${dir==='R'?'RIGHT':'LEFT'}${dir==='R'?' '+arrow:''}</span>\n${padS(Math.round(found/10)*10,3)} m${name?'  '+esc(name.toUpperCase()):''}`;}
 for(let x=25;x<=260;x+=5){const q=at(s+x);if(q.kv*Math.max(v*v,900)<-1.6){out+=`\n${span('amb','CREST · '+Math.round(x/5)*5+' m')}`;break;}}
 return out;}
function drawMap(){let cols=26,rows=11,grid=Array.from({length:rows},()=>Array(cols).fill(' ')),pts=[];const len=raceConfig.length,stepM=Math.max(5,len/600);
 for(let i=0;i<=len;i+=stepM)pts.push(at(raceConfig.start+i));let xs=pts.map(p=>p.x),zs=pts.map(p=>p.z),minX=Math.min(...xs),maxX=Math.max(...xs),minZ=Math.min(...zs),maxZ=Math.max(...zs),scale=Math.min((cols-3)/Math.max(1,maxX-minX),(rows-2)*2/Math.max(1,maxZ-minZ));
 let put=(p,c)=>{let x=Math.round((p.x-(minX+maxX)/2)*scale+(cols-1)/2),y=Math.round(-(p.z-(minZ+maxZ)/2)*scale/2+(rows-1)/2);if(grid[y]&&x>=0&&x<cols)grid[y][x]=c;};
 pts.forEach((p,i)=>put(p,i*stepM<=s-raceConfig.start?'+':'.'));if(!raceConfig.practiceOnly)put(at(raceConfig.start+len),'F');put(at(clamp(s,raceConfig.start,raceConfig.start+len)),'@');
 map.innerHTML=grid.map(r=>r.map(c=>c==='@'?span('acc','@'):c==='F'?span('red','F'):c==='+'?span('acc','+'):esc(c)).join('')).join('\n');}

// Lobby panels ----------------------------------------------------
function drawBoard(){const lb=leaderboard,you=lb?.you,lines=[];
 $('boardNote').innerHTML=online?(lb?.total?`LIVE · ${lb.total} ${lb.total===1?'driver':'drivers'} today`:'LIVE · no finishers yet'):'Offline · local times only';
 lines.push(' POS  DRIVER            TIME      GAP');
 if(!(lb?.rows?.length))lines.push(esc(online?'      be the first to set a time':'      run the server to race globally'));
 const p1=lb?.rows?.[0]?.time;for(const r of lb?.rows||[]){const row=`${padS(r.rank,4)}  ${padE(r.name,16)}  ${time(r.time)}  ${r.rank===1?'':'+'+(r.time-p1).toFixed(3)}`;lines.push(r.you?span('you',row):esc(row));}
 if(you&&you.guest)lines.push('  ···',span('you',`${padS('~'+you.wouldBe,4)}  ${padE('you (guest)',16)}  ${time(you.time)}  ${auth.signedIn?'guest':'claim'}`));
 else if(you&&you.rank>(lb.rows?.length||0))lines.push('  ···',span('you',`${padS(you.rank,4)}  ${padE(storage.get('redline-name')||'You',16)}  ${time(you.time)}  +${you.delta.toFixed(3)}`));
 $('leader').innerHTML=lines.join('\n');$('resultText').textContent='';$('resultTime').textContent='';$('resultDetail').textContent=attempt&&!you?attempt.reason||(attempt.status==='running'?'Attempt used':''):'';
 $('share').hidden=attempt?.status!=='finished';drawField();}
// Your result against everyone else's: rank, percentile, spread of times, and where the time was won or lost.
function drawField(){const box=$('fieldBox'),lb=leaderboard,you=lb?.you,F=lb?.field;if(!you||!F){box.hidden=true;return;}box.hidden=false;const o=[];
 o.push(you.guest?`${span('acc','GUEST')} · would be P${you.wouldBe}/${lb.total+1}   ${time(you.time)}`:`${span('acc','P'+you.rank)} of ${lb.total}   ${time(you.time)}`,you.percentile==null?'only finisher so far':`faster than ${span('acc',you.percentile.toFixed(1)+'%')} of the field (${F.count})`,`${you.delta<0?'-':'+'}${Math.abs(you.delta).toFixed(3)} to P1 · ${you.time<=F.median?'-':'+'}${Math.abs(you.time-F.median).toFixed(3)} to median`,'');
 const mx=Math.max(...F.hist),myBin=Math.min(F.hist.length-1,Math.floor((you.time-F.lo)/F.binWidth));
 o.push('TIMES  (each row a slice of the field)');F.hist.forEach((n,i)=>{const t0=F.lo+i*F.binWidth,bar='#'.repeat(Math.round(n/mx*18));o.push(`${time(t0).padStart(9)} ${i===myBin?span('you',padE(bar,18)+' < you'):padE(bar,18)} ${n||''}`);});
 if(F.you&&F.leader&&F.medianSplits){o.push('','SPLITS  vs P1        vs median');let pl=0,pm=0;F.you.forEach((t,k)=>{const dl=t-F.leader[k],dm=t-F.medianSplits[k],sl=dl-pl,sm=dm-pm;pl=dl;pm=dm;
  const cell=(x,seg)=>{const c=x<=0?'acc':'red';return span(c,((x<=0?'-':'+')+Math.abs(x).toFixed(2)).padStart(7))+span('muted',` ${seg<=0?'▲':'▼'}`);};o.push(`${padS((k+1)*10+'%',4)}  ${cell(dl,sl)}     ${cell(dm,sm)}`);});
  o.push(span('muted','▲ gained / ▼ lost on that tenth'));}
 $('field').innerHTML=o.join('\n');}
function routeArt(){const cols=40,rows=19,pts=track,xs=pts.map(p=>p.x),zs=pts.map(p=>p.z),minX=Math.min(...xs),minZ=Math.min(...zs),maxX=Math.max(...xs),maxZ=Math.max(...zs);
 const sx=(cols-3)/(maxX-minX),sz=(rows-3)/(maxZ-minZ),grid=Array.from({length:rows},()=>Array(cols).fill(' '));
 // Each cell gets - | / \ from the circuit's direction through it (in on-screen proportions), so the outline reads as one line.
 const cell=p=>[(p.x-minX)*sx+1,(maxZ-p.z)*sz+1],dir=new Map(),sel=new Set();
 const trace=(q0,q1,mark)=>{for(let q=q0;q<q1;q+=2){const a=cell(at(q)),b=cell(at(q+2)),x=Math.round((a[0]+b[0])/2),y=Math.round((a[1]+b[1])/2);if(!grid[y]||x<0||x>=cols)continue;
  let vx=(b[0]-a[0])*.6,vy=(b[1]-a[1])*1.02;if(vx<0||(vx===0&&vy<0)){vx=-vx;vy=-vy;}const k=y*cols+x,o=dir.get(k)||[0,0];o[0]+=vx;o[1]+=vy;dir.set(k,o);if(mark)sel.add(k);}};
 trace(0,L,false);trace(challenge.start,challenge.start+challenge.length,true);
 for(const [k,[vx,vy]] of dir){const t=Math.atan2(vy,vx)*180/Math.PI;grid[(k/cols)|0][k%cols]=Math.abs(t)<25?'-':Math.abs(t)>65?'|':t>0?'\\':'/';}
 const s0=cell(at(0)),sy0=Math.round(s0[1]),sx0=Math.round(s0[0]);if(grid[sy0])grid[sy0][sx0]='S';
 $('asciiRoute').innerHTML=grid.map((r,y)=>r.map((c,x)=>c==='S'&&y===sy0&&x===sx0?span('sf','S'):sel.has(y*cols+x)?span('selected',c):c).join('')).join('\n');
 // Elevation profile of today's sector, 38 columns x 6 rows
 const ec=38,er=6,hs=[];for(let i=0;i<ec;i++)hs.push(at(challenge.start+challenge.length*i/(ec-1)).y);const lo=Math.min(...hs),hi=Math.max(...hs),out=[];
 for(let r=er-1;r>=0;r--){let line='';for(let i=0;i<ec;i++){const lvl=(hs[i]-lo)/Math.max(1,hi-lo)*(er-1);line+=lvl>=r+.5?'#':lvl>=r?'_':' ';}out.push(line);}
 $('elev').innerHTML=`\nELEVATION ${hi.toFixed(0)} m\n`+span('selected',out.join('\n'))+`\n${'-'.repeat(ec)}\n${padE(lo.toFixed(0)+' m',ec-6)}${(challenge.length/1000).toFixed(2)}km`;
 const total=track.reduce((m,p)=>Math.max(m,p.y),0)-track.reduce((m,p)=>Math.min(m,p.y),1e9);$('routeDist').textContent=`${(L/1000).toFixed(3)} km lap · ${total.toFixed(0)} m elevation range · ${Race.sectors.length} sectors`;}
function sectorList(){$('sectorList').innerHTML=Race.sectors.map((c,i)=>{const row=`${i+1===challenge.number?'>':' '} ${String(i+1).padStart(2,'0')} ${padE(c.name,30)} ${(c.length/1000).toFixed(2)}`,best=practiceBest[Race.VERSION+'-'+(i+1)];return (i+1===challenge.number?span('acc',row):esc(row))+(best?'\n      '+span('muted','practice best '+time(best)):'');}).join('\n')+`\n\n${span('muted','New sector daily at 00:00 UTC.')}`;}
function specSheet(){const C=Race.spec(carBody),pk=Math.max(...C.torque.map(([r,t])=>t*r*TAU/60)),pkR=C.torque.reduce((b,[r,t])=>t*r>b[1]?[r,t*r]:b,[0,0])[0],tq=C.torque.reduce((b,x)=>x[1]>b[1]?x:b,[0,0]);
 const est=C.id==='f1',down=r=>Math.round(C.downforce*(r/3.6)**2/9.81);
 $('spec').innerHTML=[span('acc',C.display),est?'Main car · daily runs':'Second car · practice',est?'Original generic 1980s single-seater':'Original body; performance from','',
  est?'':'published '+C.name+' figures',`RWD · ${C.ratios.length}-speed · ${C.redline} rpm${C.boostShare?' · turbo':''}`,`POWER   ${(pk/735.5).toFixed(0)} PS / ${pkR} rpm`,`TORQUE  ${tq[1]} Nm / ${tq[0]} rpm`,`MASS    ${C.mass} kg with driver`,`AERO    ${down(250)} kg @ 250 km/h`,`BASE    ${Math.round(C.wheelbase*1000)} mm`,'',
  span('muted',est?'Estimated period-typical figures.':'Tyre, inertia and CG estimated.'),span('muted','Assists: '+C.assistText)].filter((x,i)=>x!==''||i>3).join('\n');}
function resultCard(st,c){if(!st)return '';const W=34,row=(k,val)=>'| '+padE(k,10)+padE(val,W-14)+' |',line='+'+'-'.repeat(W-2)+'+';
 return [line,row('RUN',(c.practiceOnly?'FULL LAP · 20.8 km':'SECTOR '+c.number)),row('CAR',c.carName||''),...(c.practiceOnly?[]:[row('',c.name)]),row('TIME',st.time!=null?time(st.time):'DNF'),row('PENALTY','+'+st.penalty.toFixed(1)+' s'),row('CONTACTS',String(st.collisions)),row('TOP SPEED',(st.maxSpeed*3.6).toFixed(0)+' km/h'),...(st.driftBest>20?[row('BEST DRIFT',String(Math.round(st.driftBest)))]:[]),line].join('\n');}
function updateLobby(){routeArt();sectorList();
 $('stageMode').textContent='DAILY / '+String(challenge.number).padStart(2,'0');$('dailyLabel').textContent='Daily time trial · '+challenge.day;$('sectorTitle').textContent='Nürburgring Nordschleife';
 $('sectorLabel').textContent=`Sector ${String(challenge.number).padStart(2,'0')} of ${Race.sectors.length} · ${challenge.name} · ${(challenge.length/1000).toFixed(2)} km · rolling start ${Math.round(challenge.rolling*3.6)} km/h · dry · daily car ${challenge.carName}`;
 $('netLabel').textContent='';document.body.classList.remove('racing');$('overlay').hidden=false;
 $('overlayTag').textContent=attempt?'Daily challenge complete':'Daily challenge';$('overlayTitle').textContent=attempt?(attempt.status==='finished'?time(attempt.time):'Attempt used'):'Today’s race';$('overlayDesc').textContent=attempt?(attempt.guest?(auth.signedIn?'Guest run: in today\'s field, not on the leaderboard. Practice is unlimited.':'Your run is in today\'s field. Sign in to claim your leaderboard spot.'):'Your daily score is locked. Practice is unlimited.'):'One ranked attempt. Fastest time wins. Practice runs never count.';
 $('resultCard').textContent=lastRun?resultCard(lastRun.state,lastRun.config)+(lastRun.newBest?'\nNEW BEST'+(lastRun.prevBest?` (${(lastRun.state.time-lastRun.prevBest).toFixed(3)} s)`:'')+' · saved as your ghost':'')+traceChart(lastRun.trace,lastRun.ghostTrace):'';$('start').hidden=!!attempt;$('start').disabled=!ready;$('practice').disabled=!ready;$('lap').disabled=!ready;$('mStart').hidden=false;$('mStart').disabled=!ready;drawDailyButton();$('mPractice').disabled=!ready;$('mLap').disabled=!ready;
 $('perf').textContent='Ready · '+(gl?'GPU':'CPU');/* after the daily, the daily button itself shows the result */$('overlayBox').style.display=lastRun?'':'none';try{if(auth.required)drawAuth();}catch{}$('reset').disabled=true;$('pause').hidden=true;drawBoard();}
// Ranked runs need a Google account when the server has sign-in turned on (one ranked attempt per account per day).
let auth={required:false,signedIn:true,clientId:null,guest:false};
// Race first: nothing stands between a visitor and the daily. The sign-in row appears only when there is something to do
// with it: claim today's finished guest run, or sign out.
function drawAuth(){const row=$('mAuthRow'),box=$('mAuth'),claimable=attempt?.guest&&attempt.status==='finished';row.hidden=!(online&&auth.required&&(auth.signedIn||claimable));if(row.hidden)return;
 if(auth.signedIn){const done=attempt&&attempt.status!=='running';box.innerHTML=`<span class="acc">signed in</span>${done?' · today\'s run done':''} <button class="tog" id="signOut">SIGN OUT</button>`;$('signOut').onclick=async()=>{try{await api('auth/logout',{});}catch{}refreshDaily();};return;}
 box.innerHTML=googleButton('gsiBtn')+'<span class="muted">claim your spot</span>';bindGoogle($('gsiBtn'));}
let gsiP=null;const loadGsi=()=>gsiP||(gsiP=new Promise((ok,no)=>{const sc=document.createElement('script');sc.src='https://accounts.google.com/gsi/client';sc.async=true;sc.onload=ok;sc.onerror=()=>{gsiP=null;no();};document.head.append(sc);}));
// Google's four-colour mark, unmodified (their branding rules allow a custom button that carries it), drawn inline.
const G_MARK='data:image/svg+xml,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`);
const googleButton=(id,big)=>`<button type="button" class="abtn agoogle${big?' abig2':''}" id="${id}"><span class="ab-row"><img class="ab-g" src="${G_MARK}" alt="" width="16" height="16"><span class="ab-main">SIGN IN WITH GOOGLE</span><span class="ab-go" aria-hidden="true"><i>-</i><i>-</i><i>&gt;</i></span></span></button>`;
// Popup sign-in. The popup must open inside the click, so the library is loaded as soon as the button is drawn.
let tokenClient=null;
function bindGoogle(el){if(!el)return;frames();if(!auth.clientId){el.disabled=true;return;}loadGsi().catch(()=>{});
 el.onclick=()=>{const say=t=>{const n=!$('results').hidden?$('resNote'):$('mNote');if(n)n.textContent=t;};
  if(!window.google?.accounts?.oauth2){say('Sign-in is still loading. Try again in a moment.');loadGsi().catch(()=>say('Sign-in unavailable. Check your connection.'));return;}
  tokenClient??=google.accounts.oauth2.initTokenClient({client_id:auth.clientId,scope:'openid',callback:r=>{if(r&&r.access_token)onSignIn({access_token:r.access_token});else say('Sign-in was cancelled.');},error_callback:e=>{if(e&&e.type!=='popup_closed')say('Sign-in failed. Please try again.');}});
  tokenClient.requestAccessToken({prompt:''});};}
async function onSignIn(body){const inRes=!$('results').hidden,say=t=>{const n=inRes?$('resNote'):$('mNote');if(n)n.textContent=t;};
 try{const d=await api('auth/google',body);await refreshDaily();const cl=d.claim;
  if(cl&&cl.claimed){latestResult=attempt;if(inRes)showResults(true);say('Claimed. You are on today\'s leaderboard.');}
  else say(cl?cl.reason:'Signed in. Your daily runs now go straight onto the leaderboard.');}catch(e){say(e.message);}}
async function refreshDaily(){try{const data=await api('daily');if(active||startPending)return;leaderboard=data.leaderboard;attempt=data.attempt;auth=data.auth||auth;updateLobby();drawAuth();if(ghostPick!=='best')loadRemoteGhost();}catch{}}
// Ghost picker: your own best, today's leader, or the driver just ahead (others only after your ranked run).
let ghostPick=storage.get('redline-ghost-pick')||'best',remoteGhost=null;
const GHOSTS=[['best','YOUR BEST'],['leader','P1'],['ahead','NEXT AHEAD'],['off','OFF']];
function drawGhostPick(){const cur=ghostOn?ghostPick:'off';$('ghostPick').innerHTML=GHOSTS.map(([k,l])=>`<button class="tog${k===cur?' on':''}" data-g="${k}">${l}</button>`).join('');
 for(const b of $('ghostPick').querySelectorAll('button'))b.onclick=()=>pickGhost(b.dataset.g);
 $('ghostNote').textContent=!ghostOn?'Ghost hidden.':ghostPick==='best'?'Races your fastest run on this sector (saved on this device).':remoteGhost?`${remoteGhost.label} · ${time(remoteGhost.time)} · practice in the ${BODIES[Race.MAIN_CAR]}`:$('ghostNote').textContent;}
function pickGhost(k){sendEvent('ghost_pick',{which:k});if(k==='off'){ghostOn=false;}else{ghostOn=true;ghostPick=k;storage.set('redline-ghost-pick',k);}storage.set('redline-ghost',ghostOn);$('ghostSel').value=ghostOn?'1':'0';$('ghostBtn').querySelector('b').textContent=ghostOn?'ON':'OFF';remoteGhost=null;$('ghostNote').textContent='';if(ghostOn&&k!=='best')loadRemoteGhost();drawGhostPick();}
async function loadRemoteGhost(){const k=ghostPick;if(!online){$('ghostNote').textContent='Other drivers\' ghosts need the online leaderboard.';return drawGhostPick();}
 $('ghostNote').textContent='Loading ghost...';try{const g=await api('ghost?which='+k);if(ghostPick!==k)return;remoteGhost={inputs:g.inputs,assists:g.assists,time:g.time,label:`P${g.rank} ${g.name}`};}catch(e){remoteGhost=null;$('ghostNote').textContent=e.message;}drawGhostPick();}
// ---------- Replays ----------
// A replay runs through the normal race loop with the recorded inputs in place of the controls, so physics, HUD,
// sound and the comparison ghost behave exactly as in the run. Snapshots every half second make scrubbing instant.
let ghostInputs=null,ghostAssists=null,ghostLabel='',lastResultsRanked=false,replaying=false,replayPaused=false,replaySpeed=1,rp=null,rpPrevCam='high',rpReturnRanked=false;
function expandInputs(runs){let n=0;for(const [,c] of runs)n+=c;const out=new Int32Array(n);let i=0;for(const [code,c] of runs){out.fill(code,i,i+c);i+=c;}return out;}
function startReplay(cfg,inputs,label,compare,compareLabel){if(!inputs||!inputs.length||active)return;closeResults();
 const codes=expandInputs(inputs),st=Race.initial(cfg),snaps=[structuredClone(st)];
 try{while(!st.done&&st.ticks<codes.length&&st.ticks<cfg.maxTicks){Race.step(st,codes[st.ticks],cfg,road);if(st.ticks%60===0)snaps.push(structuredClone(st));}}catch(e){$('mNote').textContent='Replay unavailable: '+e.message;return;}
 rp={cfg,codes,snaps,total:st.ticks,time:st.time,label,compareLabel:compare?compareLabel:''};
 rpPrevCam=cameraMode;rpReturnRanked=lastResultsRanked;raceConfig=cfg;ghost=compare?buildGhost(cfg,compare):null;
 carState=structuredClone(snaps[0]);runs=[];runTrace=[];syncState();cachedK=-1;ranked=false;active=true;paused=false;replaying=true;replayPaused=false;replaySpeed=1;keys={};accumulator=0;goAt=performance.now()-2000;
 document.body.classList.add('racing','replaying');$('overlay').hidden=true;banner('');$('stageMode').textContent='REPLAY';$('replayBar').hidden=false;$('menu').hidden=true;drawReplayBar();$('stage').focus({preventScroll:true});}
function seekReplay(tick){if(!rp)return;tick=clamp(Math.round(tick),0,rp.total);const snap=rp.snaps[Math.min(rp.snaps.length-1,Math.floor(tick/60))];carState=structuredClone(snap);
 while(carState.ticks<tick&&!carState.done)Race.step(carState,rp.codes[carState.ticks],rp.cfg,road);accumulator=0;syncState();cachedK=-1;smoke.length=0;drawReplayBar();}
function exitReplay(){if(!replaying)return;replaying=false;active=false;rp=null;ghost=null;cameraMode=rpPrevCam;$('replayBar').hidden=true;$('menu').hidden=false;document.body.classList.remove('racing','replaying');
 raceConfig=challenge;carState=Race.initial(challenge);syncState();cachedK=-1;updateLobby();if(lastRun)showResults(rpReturnRanked);}
function drawReplayBar(){if(!rp)return;const COLS=36,f=rp.total?carState.ticks/rp.total:0,pos=Math.round(f*(COLS-1)),bar='-'.repeat(pos)+'o'+'-'.repeat(COLS-1-pos);
 const tNow=carState.ticks/Race.HZ,gap=ghost&&ghost.id===rp.cfg.id&&ghost.tAt?(()=>{const x=Math.floor((carState.s-rp.cfg.start)/TRACE_STEP);return x>=0&&x<ghost.tAt.length?tNow-ghost.tAt[x]:null;})():null;
 $('rpInfo').innerHTML=`${span('acc','REPLAY')} · ${esc(rp.label)}${rp.compareLabel?span('muted',' vs '+esc(rp.compareLabel)):''}  ${time(Math.min(tNow,rp.time??tNow))} / ${time(rp.time??rp.total/Race.HZ)}${gap!=null?'  '+span(gap<=0?'acc':'red',(gap<=0?'-':'+')+Math.abs(gap).toFixed(2)+' s'):''}`;
 $('rpTrack').textContent='['+bar+']';
 // buttons are built once; only their state changes, so a click never lands on a replaced element
 const box=$('rpBtns');if(!box.childElementCount){for(const [a,label] of [['play','PAUSE'],['restart','RESTART'],['s0.5','0.5x'],['s1','1x'],['s2','2x'],['chase','CHASE'],['tv','TV'],['top','OVERHEAD'],['exit','EXIT']]){const b=document.createElement('button');b.className='tog';b.dataset.r=a;b.textContent=label;b.onclick=()=>replayAction(a);box.append(b);}}
 const on={play:!replayPaused,'s0.5':replaySpeed===.5,s1:replaySpeed===1,s2:replaySpeed===2,chase:cameraMode!=='tv'&&cameraMode!=='top',tv:cameraMode==='tv',top:cameraMode==='top'};
 for(const b of box.children){b.classList.toggle('on',!!on[b.dataset.r]);if(b.dataset.r==='play')b.textContent=replayPaused?(carState.done?'REPLAY AGAIN':'PLAY'):'PAUSE';}}
function replayAction(a){if(!rp)return;if(a==='play'){if(replayPaused&&carState.done)seekReplay(0);replayPaused=!replayPaused;}else if(a==='restart'){seekReplay(0);replayPaused=false;}
 else if(a[0]==='s'&&a.length<5)replaySpeed=Number(a.slice(1));else if(a==='chase')cameraMode=rpPrevCam==='high'||rpPrevCam==='far'?rpPrevCam:'high';else if(a==='tv'||a==='top')cameraMode=a;else if(a==='exit')return exitReplay();
 drawReplayBar();$('stage').focus({preventScroll:true});}
$('rpTrack').onclick=e=>{if(!rp)return;const r=e.currentTarget.getBoundingClientRect(),f=clamp((e.clientX-r.left)/r.width,0,1);seekReplay(f*rp.total);};
// Replay keys take priority over the race controls: Space/P play-pause, arrows seek 5 s, C camera, R restart, Esc exit.
window.addEventListener('keydown',e=>{if(!replaying)return;const k=e.key.toLowerCase();e.stopImmediatePropagation();
 if(k===' '||k==='p'){e.preventDefault();replayAction('play');}else if(k==='arrowleft'||k==='a'){e.preventDefault();seekReplay(carState.ticks-5*Race.HZ);}else if(k==='arrowright'||k==='d'){e.preventDefault();seekReplay(carState.ticks+5*Race.HZ);}
 else if(k==='c'){replayAction(cameraMode==='tv'?'top':cameraMode==='top'?'chase':'tv');}else if(k==='r')replayAction('restart');else if(k==='escape')exitReplay();},true);
window.addEventListener('keyup',e=>{if(replaying)e.stopImmediatePropagation();},true);
// ---------- First-party analytics (only when connected to the Hyzoom server) ----------
function sendEvent(type,props={}){if(!online)return;try{fetch('/api/event',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type,props}),keepalive:true,credentials:'same-origin'}).catch(()=>{});}catch{}}
function sendVisit(){let ref='';try{const r=document.referrer?new URL(document.referrer):null;if(r&&r.host!==location.host)ref=r.host;}catch{}
 const qs=(()=>{try{return new URLSearchParams(location.search);}catch{return new URLSearchParams();}})(),returning=!!storage.get('hz-seen');storage.set('hz-seen',1);
 sendEvent('visit',{ref,utm:qs.get('utm_source')||qs.get('ref')||'',vs:!!vsId,w:Math.round((window.innerWidth||0)/100)*100,returning});}
// ---------- Full-screen results, sharing and friend challenges ----------
// A challenge link (?vs=<id>) shows the friend's time to beat, then a head-to-head after your ranked run.
const vsId=(()=>{try{const v=new URLSearchParams(location.search).get('vs');return v&&/^[A-Za-z0-9_-]{8}$/.test(v)?v:null;}catch{return null;}})();
let challengeRes=null;
async function loadChallenge(){if(!vsId||!online)return;try{challengeRes=await api('result?id='+vsId);}catch{challengeRes=null;}showChallengeBanner();}
function showChallengeBanner(){if(!challengeRes)return;const c=challengeRes;$('mNote').innerHTML=c.today?`<span class="challenge-banner">${esc(c.name)} challenged you: ${time(c.time)} on today's Nürburgring sector (P${c.rank} of ${c.total}). Beat it.</span>`:`<span class="challenge-banner">${esc(c.name)}'s challenge was for an earlier sector. Today's is new: set a time and send one back.</span>`;}
// Block-letter glyphs in the style of the logo, for the big place and time on the results screen.
const RES_FONT={P:['####.','#...#','####.','#....','#....'],D:['####.','#...#','#...#','#...#','####.'],N:['#...#','##..#','#.#.#','#..##','#...#'],F:['#####','#....','####.','#....','#....'],
 '0':['.###.','#..##','#.#.#','##..#','.###.'],'1':['..#..','.##..','..#..','..#..','.###.'],'2':['.###.','#...#','..##.','.#...','#####'],'3':['####.','....#','.###.','....#','####.'],'4':['#...#','#...#','#####','....#','....#'],
 '5':['#####','#....','####.','....#','####.'],'6':['.###.','#....','####.','#...#','.###.'],'7':['#####','....#','...#.','..#..','..#..'],'8':['.###.','#...#','.###.','#...#','.###.'],'9':['.###.','#...#','.####','....#','.###.'],
 ':':['...','.#.','...','.#.','...'],'.':['...','...','...','...','.#.']};
function resGlyphs(str){const rows=['','','','',''];for(const ch of String(str)){const g=RES_FONT[ch];if(!g)continue;for(let r=0;r<5;r++)rows[r]+=g[r].replace(/\./g,' ')+' ';}return rows.map(r=>r.replace(/\s+$/,'')).join('\n');}
// Today's field as an ASCII bell curve (kernel density): '#' in accent for everyone you beat, ':' for those ahead of you,
// '|' markers for you, P1 and the friend who challenged you, a dotted median. Faster on the left.
function asciiBell(times,mine,friend){if(!Array.isArray(times)||times.length<2)return '';const n=times.length,lo=times[0],hi=times[n-1],mean=times.reduce((a,b)=>a+b,0)/n,sd=Math.sqrt(times.reduce((a,b)=>a+(b-mean)*(b-mean),0)/n)||.5;
 const q=f=>times[Math.min(n-1,Math.max(0,Math.round(f*(n-1))))],iqr=q(.75)-q(.25),h=Math.max(.08,.9*Math.min(sd,iqr>0?iqr/1.34:sd)*Math.pow(n,-.2));
 const a=Math.min(lo,mine??lo,friend??lo)-2*h,b=Math.max(hi,mine??hi,friend??hi)+2*h,COLS=64,ROWS=9,col=t=>Math.min(COLS-1,Math.max(0,Math.round((t-a)/(b-a)*(COLS-1))));
 const dens=[];for(let c=0;c<COLS;c++){const x=a+(b-a)*c/(COLS-1);let y=0;for(const t of times){const z=(x-t)/h;y+=Math.exp(-.5*z*z);}dens.push(y);}const top=Math.max(...dens);
 const med=q(.5),cy=mine==null?-1:col(mine),cp=col(lo),cm=col(med),cf=friend==null?-1:col(friend),grid=[];
 for(let r=ROWS-1;r>=0;r--){let line='';for(let c=0;c<COLS;c++){const v=dens[c]/top*ROWS,full=v>=r+1,part=!full&&v>r+.3,beat=cy>=0&&c>cy;
   if(c===cy){line+=span('acc','|');continue;}if(c===cf&&(full||part||r<ROWS-2)){line+=span('amb','|');continue;}if(c===cp&&(full||part||r<ROWS-3)){line+=span('muted','|');continue;}
   if(full)line+=beat?span('acc','#'):span('muted',':');else if(part)line+=beat?span('acc','.'):span('muted','.');else if(c===cm&&r%2===0)line+=span('muted',':');else line+=' ';}grid.push(line);}
 // label rows: YOU above, P1 / MEDIAN / slowest below, placed without overlapping
 const place=items=>{const W=COLS+12,cls=Array(W).fill(null),ch=Array(W).fill(' ');
  for(const [c,txt,k] of items){let st=c<4?c:Math.max(0,Math.min(W-txt.length,c-Math.floor(txt.length/2)));let free=true;for(let i=Math.max(0,st-1);i<Math.min(W,st+txt.length+1);i++)if(cls[i])free=false;if(!free)continue;for(let i=0;i<txt.length;i++){ch[st+i]=txt[i];cls[st+i]=k;}}
  let out='',run='',cur=null;const flush=()=>{if(run)out+=cur?span(cur,run):esc(run);run='';};for(let i=0;i<W;i++){if(cls[i]!==cur){flush();cur=cls[i];}run+=ch[i];}flush();return out.replace(/\s+$/,'');};
 const short=t=>time(t).replace(/^00:/,'');
 const above=mine==null?'':place([[cy,'YOU '+short(mine),'acc']]),axis=span('muted','+'+'-'.repeat(COLS-2)+'+');
 const below=place([[cp,'P1 '+short(lo),'muted'],[cm,'MEDIAN '+short(med),'muted'],[COLS-1-Math.floor(short(hi).length/2),short(hi),'muted'],...(cf>=0?[[cf,'FRIEND','amb']]:[])]);
 return [above,...grid,axis,below,span('muted','<- faster'+' '.repeat(COLS-19)+'slower ->')].join('\n');}
// The same shape in text, for sharing: block characters per slice of the field, a caret under you.
function asciiCurve(F,mine){if(!F||!F.hist||F.hist.length<2)return '';const blocks='▁▂▃▄▅▆▇█',mx=Math.max(...F.hist),bar=F.hist.map(c=>c?blocks[Math.min(7,Math.round(c/mx*7))]:' ').join(''),k=Math.min(F.hist.length-1,Math.max(0,Math.floor((mine-F.lo)/F.binWidth)));return bar+'\n'+' '.repeat(k)+'^ me';}
const SITE=()=>/^https:/.test(location.protocol)?location.origin:'https://hyzoom.io';
// Ten squares, one per tenth of the sector, against a reference (the median driver or a friend).
function squares(mine,minesTotal,ref,refTotal){if(!Array.isArray(mine)||!Array.isArray(ref)||mine.length!==9||ref.length!==9)return '';const a=[...mine,minesTotal],b=[...ref,refTotal];let out='';
 for(let k=0;k<10;k++){const sa=a[k]-(k?a[k-1]:0),sb=b[k]-(k?b[k-1]:0),d=sa-sb;out+=d<-.05?'🟩':d>.05?'🟥':'🟨';}return out;}
function shareText(){const lb=leaderboard,you=lb?.you,F=lb?.field,t=attempt?.time;if(t==null)return '';
 const top=you&&you.percentile!=null?Math.max(1,Math.ceil(100-you.percentile)):null,sq=lb&&lb.total>2?asciiCurve(F,t):'';
 const link=attempt?.share?`${SITE()}/?vs=${attempt.share}`:SITE();
 return [`HYZOOM · ${challenge.day}`,`${TRACK_NAME} · Sector ${challenge.number}/7 ${challenge.name}`,`${you&&!you.guest?`P${you.rank}/${lb.total} · `:''}${time(t)}${you&&you.percentile!=null?` · faster than ${Math.round(you.percentile)}%`:you&&lb.total===1?' · first finisher':''}`,...(sq?[sq]:[]),`Beat me: ${link}`].join('\n');}
async function shareResult(mode){const text=shareText(),note=$('resNote');if(!text)return;sendEvent('share',{mode,native:!!navigator.share});
 const link=attempt?.share?`${SITE()}/?vs=${attempt.share}`:SITE();
 if(mode==='challenge'){const msg=`I ran ${time(attempt.time)} on today's Nürburgring sector in Hyzoom. Beat it: ${link}`;if(navigator.share){try{await navigator.share({title:'Hyzoom challenge',text:msg,url:link});return;}catch(e){if(e&&e.name==='AbortError')return;}}
  try{await navigator.clipboard.writeText(msg);note.textContent='Challenge link copied. Send it to a friend.';}catch{note.textContent=msg;}return;}
 if(mode==='share'&&navigator.share){try{await navigator.share({title:'Hyzoom',text});return;}catch(e){if(e&&e.name==='AbortError')return;}}
 try{await navigator.clipboard.writeText(text);note.textContent='Result copied. Paste it anywhere.';}catch{note.textContent=text;}}
function watchMine(){const g=lastRun?.ghostRef;startReplay(lastRun.config,lastRun.inputs,'YOU',g,g?.label);}
async function watchP1(){$('resNote').textContent='Loading P1 replay...';try{const g=await api('ghost?which=leader'),cfg=Race.withCar(challenge,Race.MAIN_CAR,g.assists);
 startReplay(cfg,g.inputs,`P1 ${g.name}`,lastRun?.inputs?.length&&lastRun.config.id===cfg.id?{inputs:lastRun.inputs,assists:lastRun.config.assists}:null,'you');}catch(e){$('resNote').textContent=e.message;}}
function closeResults(){$('results').hidden=true;document.body.style.overflow='';}
function showResults(isRanked){lastResultsRanked=isRanked;sendEvent('results_view',{mode:isRanked?'ranked':(lastRun?.config||raceConfig).practiceOnly?'lap':'practice'});const R=$('resBody'),st=lastRun?.state,c=lastRun?.config||raceConfig,done=latestResult?.status==='finished',o=[];
 const lb=leaderboard,you=isRanked&&online?lb?.you:null,F=lb?.field,title=isRanked?(you?.guest||latestResult?.guest?'DAILY · GUEST · ':'DAILY RANKED · ')+challenge.day:c.practiceOnly?'FULL LAP':'PRACTICE';
 const sector=c.practiceOnly?TRACK_NAME+' · full lap · 20.8 km':`${TRACK_NAME} · Sector ${String(c.number).padStart(2,'0')} of 7 · ${esc(c.name)}`;
 // headline box: place in block letters, time, percentile and gaps
 let head=`<div class="muted">${sector}</div>`;
 if(!done)head+=`<pre class="bigascii" style="color:var(--red)">${resGlyphs('DNF')}</pre><div>${esc(latestResult?.reason||'Run ended')}</div>`;
 else if(you&&you.guest){head+=`<pre class="bigtime" style="margin-top:14px">${resGlyphs(time(latestResult.time))}</pre>`;
  if(auth.required&&!auth.signedIn)head+=`<div class="claim"><div class="claimline">You'd be ${span('acc','P'+you.wouldBe)} of ${lb.total+1}. Sign in to claim it.</div>${googleButton('claimBtn',true)}<div class="muted">Google shares only an anonymous account ID with Hyzoom, never your email.</div></div>`;
  else head+=`<div class="muted">guest run · not on the leaderboard (would be P${you.wouldBe})</div>`;
  head+=you.percentile==null?`<div>First finisher today.</div>`:`<div>faster than ${span('acc',you.percentile.toFixed(1)+'%')} of ${F?.count||lb.total} drivers today</div>`;
  if(lb.total)head+=`<div class="muted">${you.delta<0?'-':'+'}${Math.abs(you.delta).toFixed(3)} s to P1${F?.median!=null?` · ${latestResult.time<=F.median?'-':'+'}${Math.abs(latestResult.time-F.median).toFixed(3)} s to the median`:''}</div>`;}
 else if(you){head+=`<pre class="bigascii">${resGlyphs('P'+you.rank)}</pre><div class="muted">of ${lb.total} ${lb.total===1?'driver':'drivers'} today</div><pre class="bigtime">${resGlyphs(time(latestResult.time))}</pre>`;
  head+=you.percentile==null?`<div>First finisher today. Everyone else is chasing ${span('acc','you')}.</div>`:`<div>faster than ${span('acc',you.percentile.toFixed(1)+'%')} of the field</div>`;
  if(lb.total>1)head+=`<div class="muted">${you.rank===1?span('acc','fastest today'):`+${you.delta.toFixed(3)} s to P1`}${F?.median!=null?` · ${latestResult.time<=F.median?'-':'+'}${Math.abs(latestResult.time-F.median).toFixed(3)} s to the median`:''}</div>`;}
 else{head+=`<pre class="bigtime" style="margin-top:14px">${resGlyphs(time(latestResult.time))}</pre>`;
  if(isRanked)head+=`<div>${online?'Submitted.':'Saved on this device. Play on hyzoom.io to join the live leaderboard.'}</div>`;
  if(lastRun?.newBest)head+=`<div>${span('acc','new best')}${lastRun.prevBest?` · ${(st.time-lastRun.prevBest).toFixed(3)} s`:''} · saved as your ghost</div>`;
  else if(lastRun?.prevBest)head+=`<div class="muted">your best ${time(lastRun.prevBest)} (+${(st.time-lastRun.prevBest).toFixed(3)} s)</div>`;}
 if(st&&done)head+=`<div class="muted">top speed ${(st.maxSpeed*3.6).toFixed(0)} km/h · contacts ${st.collisions}${st.penalty?` · penalty +${st.penalty.toFixed(1)} s`:''}${st.driftBest>20?` · best drift ${Math.round(st.driftBest)}`:''}</div>`;
 o.push(`<div class="box" data-title="${esc(title)}">${head}</div>`);
 if(done&&you){const friend=challengeRes&&challengeRes.today?challengeRes.time:null,curve=F&&F.times&&F.times.length>=2?asciiBell(F.times,latestResult.time,friend):'';
  if(curve)o.push(`<div class="box" data-title="TODAY'S FIELD"><pre>${curve}</pre><div class="muted">${span('acc','#')} the ${you.percentile==null?'':you.percentile.toFixed(1)+'% of '}drivers you beat · ${span('muted',':')} drivers ahead of you</div></div>`);
  const p1=lb.rows[0]?.time,line=r=>{const row=`${padS('P'+r.rank,5)}  ${padE(r.name,18)} ${time(r.time)}  ${r.rank===1?'':'+'+(r.time-p1).toFixed(3)}`;return r.you?span('you',row):esc(row);};
  const rows=you.rank<=10?lb.rows:[...lb.rows.slice(0,3),null,...(lb.near||[])];o.push(`<div class="box" data-title="STANDINGS"><pre>${rows.map(r=>r?line(r):'  ···').join('\n')}</pre></div>`);
  if(challengeRes&&challengeRes.today){const d=latestResult.time-challengeRes.time;o.push(`<div class="box" data-title="VS ${esc(challengeRes.name.toUpperCase())}">${d<0?span('acc',`you win by ${(-d).toFixed(3)} s`):d>0?span('red',`${challengeRes.name} wins by ${d.toFixed(3)} s`):'dead heat'}<div class="muted">${esc(challengeRes.name)} ${time(challengeRes.time)} · you ${time(latestResult.time)}</div></div>`);}}
 const acts=[];if(isRanked&&done){acts.push('<button class="rbtn on" data-a="challenge">CHALLENGE A FRIEND</button>','<button class="rbtn" data-a="share">SHARE RESULT</button>');}
 if(!isRanked)acts.push('<button class="rbtn on" data-a="again">RACE AGAIN</button>');if(lastRun?.inputs?.length)acts.push('<button class="rbtn" data-a="replay">WATCH REPLAY</button>');if(isRanked&&done&&online&&you&&(you.guest?lb.total>0:you.rank>1))acts.push('<button class="rbtn" data-a="p1">WATCH P1</button>');acts.push('<button class="rbtn" data-a="close">BACK TO GARAGE</button>');
 o.push(`<div class="acts">${acts.join('')}</div><div class="note" id="resNote"></div>`);
 R.innerHTML=o.join('');frames();bindGoogle($('claimBtn'));for(const b of R.querySelectorAll('button[data-a]'))b.onclick=()=>{const a=b.dataset.a;if(a==='close')closeResults();else if(a==='replay')watchMine();else if(a==='p1')watchP1();else if(a==='again'){closeResults();$(c.practiceOnly?'mLap':'mPractice').click();}else shareResult(a);};
 $('results').hidden=false;document.body.style.overflow='hidden';$('results').scrollTop=0;setTimeout(()=>R.querySelector('button[data-a]')?.focus({preventScroll:true}),50);}
window.addEventListener('keydown',e=>{if(!$('results').hidden&&e.key==='Escape'){e.preventDefault();closeResults();}},true);
// Live leaderboard: the server pushes at most one nudge every few seconds and says how widely to spread the refetch.
// Nothing is fetched while racing or in a background tab. If the stream is refused (busy server), fall back to slow polling.
let liveSrc=null,pollTimer=null;
async function pullBoard(){if(active||startPending||document.hidden)return;try{const data=await api('daily');if(data.challenge.id!==challenge.id)return;leaderboard=data.leaderboard;attempt=data.attempt||attempt;drawBoard();}catch{}}
function startPoll(){if(!pollTimer)pollTimer=setInterval(pullBoard,60000+Math.random()*30000);}
function goLive(){if(!online||liveSrc)return;if(typeof EventSource==='undefined')return startPoll();liveSrc=new EventSource('/api/live');
 liveSrc.onmessage=e=>{let spread=2500;try{spread=Math.min(30000,JSON.parse(e.data).spread||spread);}catch{}setTimeout(pullBoard,Math.random()*spread);};
 liveSrc.onerror=()=>{if(liveSrc&&liveSrc.readyState===2){liveSrc=null;startPoll();}};}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&online)pullBoard();});
// Start playable at once in local mode; the leaderboard server, when there is one, is joined in the background.
async function init(){attempt=storage.get(challenge.id);practiceBest=storage.get('redline-practice-'+Race.VERSION)||{};$('mName').value=storage.get('redline-name')||'';raceConfig=challenge;carState=Race.initial(challenge);syncState();cachedK=-1;ready=true;frames();specSheet();updateLobby();drawGhostPick();
 if(location.protocol==='file:')return;try{const data=await api('daily');if(active||startPending)return;online=true;const changed=data.challenge.id!==challenge.id;challenge=data.challenge;attempt=data.attempt;leaderboard=data.leaderboard;auth=data.auth||auth;if(changed){raceConfig=challenge;carState=Race.initial(challenge);syncState();cachedK=-1;}updateLobby();drawAuth();drawGhostPick();if(ghostOn&&ghostPick!=='best')loadRemoteGhost();loadChallenge();goLive();sendVisit();}catch{online=false;}}
// Daily button: the whole button is a checkered flag on a pole, drawn in ASCII on a canvas, waving. DAILY RACE is set
// in a hand-made 5x7 pixel alphabet, one '#' per pixel (widened to 7 characters so letters keep terminal proportions), so every
// stroke sits exactly on the character grid. Each letter rides the wave as a solid block, so letters never shear. Once
// today's run is used the flag waves gently with a greyed cloth, reads RESULTS in green, and opens the results.
// About 20 frames a second while the lobby shows; faster on hover; a still frame for reduced motion.
const FLAG_FONT={A:'.###.#...##...#######...##...##...#',C:'.#####....#....#....#....#.....####',D:'####.#...##...##...##...##...#####.',E:'######....#....####.#....#....#####',
 I:'#####..#....#....#....#....#..#####',L:'#....#....#....#....#....#....#####',R:'####.#...##...#####.#.#..#..#.#...#',S:'.#####....#.....###.....#....#####.',
 T:'#####..#....#....#....#....#....#..',U:'#...##...##...##...##...##...#.###.',Y:'#...##...#.#.#...#....#....#....#..',' ':'...................................'};
let laneT=0,laneLast=0,laneHover=false,laneFrameAt=0,laneSubAt=0,laneCols=null,laneW=0;const laneReduced=matchMedia('(prefers-reduced-motion:reduce)');
const flagLines=()=>attempt?'RESULTS':'DAILY RACE';
function flagRGB(name,fb){const v=getComputedStyle(document.documentElement).getPropertyValue(name).trim(),m=/^#([0-9a-f]{6})$/i.exec(v);if(!m)return fb;const n=parseInt(m[1],16);return [n>>16,n>>8&255,n&255];}
function laneSize(){const el=$('mStartLane');if(!el)return;const d=window.devicePixelRatio||1,W=el.clientWidth,H=el.clientHeight;if(!W||!H)return;
 el.width=Math.round(W*d);el.height=Math.round(H*d);laneW=W;
 laneCols={acc:flagRGB('--accent',[216,240,120]),ink:flagRGB('--ink',[229,230,217]),mut:flagRGB('--muted',[143,157,151]),line:flagRGB('--line',[74,90,82])};}
function laneDraw(t){const el=$('mStartLane');if(!el)return;if(!laneW||el.clientWidth!==laneW)laneSize();if(!laneCols)return;
 const ctx=el.getContext('2d'),done=!!attempt,still=laneReduced.matches,PW=el.width,PH=el.height,C=laneCols;
 // Crisp: cells, font size and every position are whole device pixels, so no glyph lands between pixels.
 // 13 rows of cloth (7-row letters plus room to wave); never under 4 device pixels per character.
 const ch=Math.max(7,Math.floor(PH/13)),cw=Math.max(4,Math.round(ch/1.75)),cols=Math.floor(PW/cw),rows=Math.floor(PH/ch);
 ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,PW,PH);
 const mono=getComputedStyle(document.documentElement).getPropertyValue('--mono').trim()||'monospace';ctx.font=`${Math.round(cw/.6)}px ${mono}`;ctx.textBaseline='top';
 const rgb=(c,k)=>`rgb(${Math.min(255,c[0]*k)|0},${Math.min(255,c[1]*k)|0},${Math.min(255,c[2]*k)|0})`,cells=new Map(),add=(c,x,y,s)=>{let b=cells.get(c);if(!b)cells.set(c,b=[]);b.push(x,y,s);};
 const x0=3,fw=cols-x0-1,top=1,fh=rows-top-1,amp=still?0:1;
 // the ripple travels away from the pole: a whole-row lift per two columns, and light that follows the cloth's slope
 const wave=c=>{const u=(c-x0)/fw;return Math.sin(u*9-t*(done?1.4:3.2))*Math.min(1,u*4);},lift=c=>Math.round((wave(c)+1)/2*amp);
 const shade=c=>still?.8:Math.max(.3,Math.min(1.1,(done?.72:.68)+.35*(wave(c+2)-wave(c))*fw/9));
 // the lettering: each 5-pixel letter widened to 7 characters (inner columns repeated, so every vertical stroke stays one
 // character wide), which gives the proportions of terminal type; centred; each letter lifted by the wave at its centre
 const txt=flagLines(),lw=7,gap=2,COLMAP=[0,1,1,2,3,3,4],tw=txt.length*(lw+gap)-gap,tx=x0+Math.floor((fw-tw)/2),ty=top+Math.floor((fh-7)/2),ink=new Set(),near=new Set();
 [...txt].forEach((L,i)=>{const g=FLAG_FONT[L]||FLAG_FONT[' '],lx=tx+i*(lw+gap),dy=lift(lx+lw/2);
  for(let r=0;r<7;r++)for(let c=0;c<lw;c++)if(g[r*5+COLMAP[c]]==='#'){const X=lx+c,Y=ty+r+dy;ink.add(X+','+Y);for(let a=-1;a<=1;a++)for(let b=-1;b<=1;b++)near.add((X+a)+','+(Y+b));}});
 ctx.fillStyle=rgb(done?C.mut:C.ink,1);ctx.fillText('o',cw,0);for(let r=top;r<rows;r++)ctx.fillText('|',cw,r*ch);
 for(let c=x0;c<x0+fw;c++){const dy=lift(c&~1),k=shade(c);
  for(let r=0;r<fh;r++){const Y=top+r+dy,key=c+','+Y;if(Y>=rows)continue;
   if(ink.has(key)){add(rgb(C.acc,Math.min(1.12,.9+.2*k)),c*cw,Y*ch,'#');continue;}
   if(near.has(key)||((((c-x0)/fw*14)|0)+((r/fh*3)|0))%2)continue;
   add(rgb(done?C.line:C.mut,done?.9:Math.min(1.1,.5+.55*k)),c*cw,Y*ch,k>.85?'+':k>.6?':':'.');}}
 for(const [c,a] of cells){ctx.fillStyle=c;for(let i=0;i<a.length;i+=3)ctx.fillText(a[i+2],a[i],a[i+1]);}}
// The daily resets at 00:00 UTC.
function untilNextDaily(){const n=new Date(),next=Date.UTC(n.getUTCFullYear(),n.getUTCMonth(),n.getUTCDate()+1),m=Math.max(0,Math.ceil((next-n)/60000));return `${Math.floor(m/60)}H ${String(m%60).padStart(2,'0')}M`;}
function dailyDoneSub(){const a=attempt,you=leaderboard?.you,res=a.status==='finished'?time(a.time):'DNF';
 const place=a.status!=='finished'||!you?'':you.guest?(you.wouldBe?` · GUEST · WOULD BE P${you.wouldBe}`:' · GUEST'):you.rank?` · P${you.rank} OF ${leaderboard.total}`:'';
 return `DONE · ${res}${place} · NEXT IN ${untilNextDaily()}`;}
function drawDailyButton(){const b=$('mStart');if(!b)return;const done=!!attempt;b.classList.toggle('done',done);
 b.setAttribute('aria-label',done?'Today\'s results':'Daily ranked race');
 $('mStartSub').textContent=done?dailyDoneSub():`S${String(challenge.number).padStart(2,'0')} · ${challenge.name.toUpperCase()} · ${(challenge.length/1000).toFixed(2)} KM`;
 $('mStartGo').innerHTML=done?'<b>&gt;</b>':'<i>&gt;</i><i>&gt;</i><i>&gt;</i>';laneFrameAt=0;laneSubAt=performance.now();}
// Today's run is used: show its results (this run's stats and replay only when the last run was the ranked one).
function openDailyResults(){if(!attempt)return;const keepRun=lastRun,keepRes=latestResult;if(!lastRun?.ranked)lastRun=null;latestResult=attempt;try{showResults(true);}finally{lastRun=keepRun;latestResult=keepRes;}}
function laneTick(now){requestAnimationFrame(laneTick);const btn=$('mStart');if(!btn||btn.hidden||active||document.hidden||!ready)return;
 if(attempt&&now-laneSubAt>15000){laneSubAt=now;$('mStartSub').textContent=dailyDoneSub();}
 if(laneReduced.matches){if(!laneFrameAt){laneDraw(0);laneFrameAt=1;}return;}
 const dt=Math.min(.1,(now-(laneLast||now))/1000);laneLast=now;laneT+=dt*(laneHover?2.2:1);if(now-laneFrameAt<48)return;laneFrameAt=now;laneDraw(laneT);}
{const b=$('mStart');if(b){b.addEventListener('mouseenter',()=>laneHover=true);b.addEventListener('mouseleave',()=>laneHover=false);b.addEventListener('focus',()=>laneHover=true);b.addEventListener('blur',()=>laneHover=false);}
 window.addEventListener('resize',()=>{laneW=0;laneFrameAt=0;});laneReduced.addEventListener?.('change',()=>{laneFrameAt=0;});requestAnimationFrame(laneTick);}
// Sound: an engine built the way a real one makes its noise. Each cylinder's exhaust pulse (a sharp pressure spike
// plus combustion noise, a little different every cylinder and every cycle) is rendered once into a looping buffer
// at a reference rpm; playback speed follows the engine, so the firing rate tracks rpm exactly. The pulses then pass
// through fixed exhaust resonances (pipe body, collector, tailpipe echo), which stay put as rpm changes, the way a
// real exhaust does. Two loops (on load / on the overrun) crossfade with the throttle.
// Formula '86: 1.5 l turbo V6, 3 firings per rev, slightly uneven (80-degree-style bank angle), the turbine damping
// the exhaust's top end, turbine whistle and the period's wastegate chatter on lift. Kestrel RS: naturally aspirated
// flat-six, even firing, brighter and more open. Created on the first click (browsers only allow audio after a
// gesture). M mutes.
let audio=null,soundOn=storage.get('redline-sound')!==false;
const ENGINE_REF_RPM=6000,ENGINE_CYCLES=24;
const ENGINE_VOICE={
 f1:{cyl:6,offsets:[0,-5,3,-2,5,-4],cylAmp:[1,.9,1.08,.94,1.04,.88],tau:.0011,noise:.55,hp:90,
  body:[[210,1.1,7],[620,1.6,6],[1650,2.2,4]],lp:[2600,5200],echo:.0042,echoFb:-.38,drive:2.4,level:.9,turbo:true},
 kestrel:{cyl:6,offsets:[0,0,0,0,0,0],cylAmp:[1,.96,1.03,.98,1.02,.95],tau:.0014,noise:.35,hp:70,
  body:[[180,1,6],[480,1.4,5],[2400,2,5]],lp:[3800,7500],echo:.0036,echoFb:-.3,drive:1.8,level:.8,turbo:false}};
// One loop of firing pulses. Pressure spike = difference of exponentials (fast rise, ~1 ms decay) plus a burst of
// combustion noise; per-cylinder strength, per-event jitter, and on the overrun weak, ragged pulses with the odd pop.
function engineLoop(A,V,load){const sr=A.sampleRate,cycle=120/ENGINE_REF_RPM,len=Math.round(cycle*ENGINE_CYCLES*sr),buf=A.createBuffer(1,len,sr),d=buf.getChannelData(0);
 let seed=V.cyl*7919+(load>.5?1:2);const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
 const t0=.00018,t1=V.tau*(load>.5?1:.7),pulseLen=Math.round(t1*8*sr);
 for(let k=0;k<ENGINE_CYCLES;k++)for(let c=0;c<V.cyl;c++){
  const deg=c*720/V.cyl+V.offsets[c]+(rnd()-.5)*1.5,start=Math.round((k+deg/720)*cycle*sr);
  let a=V.cylAmp[c]*(1+(rnd()-.5)*.18);if(load<=.5){a*=.22+rnd()*.25;if(rnd()<.035)a*=4.5;} // overrun: weak, uneven, occasional pop
  const nz=V.noise*(load>.5?1:1.6);
  for(let i=0;i<pulseLen;i++){const t=i/sr,env=Math.exp(-t/t1),j=(start+i)%len;d[j]+=a*((env-Math.exp(-t/t0))+nz*(rnd()*2-1)*Math.exp(-t/(t1*.6)));}}
 let m=0;for(let i=0;i<len;i++)m+=d[i];m/=len;let pk=0;for(let i=0;i<len;i++){d[i]-=m;pk=Math.max(pk,Math.abs(d[i]));}for(let i=0;i<len;i++)d[i]/=pk||1;
 return buf;}
function initAudio(){if(audio||!soundOn)return;try{const A=new (window.AudioContext||window.webkitAudioContext)(),master=A.createGain();master.gain.value=.55;master.connect(A.destination);
 const noiseBuf=A.createBuffer(1,A.sampleRate*2,A.sampleRate),nd=noiseBuf.getChannelData(0);let seed=1;for(let i=0;i<nd.length;i++){seed=(seed*16807)%2147483647;nd[i]=seed/1073741823.5-1;}
 const noise=()=>{const n=A.createBufferSource();n.buffer=noiseBuf;n.loop=true;n.start();return n;};
 // engine chain: [load loop, overrun loop] -> high-pass -> exhaust resonances -> damping low-pass -> tailpipe echo -> soft clip
 const eng=A.createGain();eng.gain.value=0;const sum=A.createGain(),hp=A.createBiquadFilter();hp.type='highpass';hp.Q.value=.7;
 const body=[0,1,2].map(()=>{const f=A.createBiquadFilter();f.type='peaking';return f;}),lp=A.createBiquadFilter();lp.type='lowpass';lp.Q.value=.9;
 const echo=A.createDelay(.05),echoFb=A.createGain(),dry=A.createGain(),wet=A.createGain(),mix=A.createGain();dry.gain.value=1;wet.gain.value=.55;
 const shaper=A.createWaveShaper(),curve=new Float32Array(1024),out=A.createGain();shaper.oversample='2x';
 sum.connect(hp);hp.connect(body[0]);body[0].connect(body[1]);body[1].connect(body[2]);body[2].connect(lp);
 lp.connect(dry);lp.connect(echo);echo.connect(echoFb);echoFb.connect(echo);echo.connect(wet);dry.connect(mix);wet.connect(mix);mix.connect(shaper);shaper.connect(out);out.connect(eng);eng.connect(master);
 const wind=A.createGain(),wbp=A.createBiquadFilter();wbp.type='bandpass';wbp.Q.value=.6;wind.gain.value=0;noise().connect(wbp);wbp.connect(wind);wind.connect(master);
 const tyre=A.createGain(),tbp=A.createBiquadFilter();tbp.type='bandpass';tbp.frequency.value=1150;tbp.Q.value=9;tyre.gain.value=0;noise().connect(tbp);tbp.connect(tyre);tyre.connect(master);
 const rum=A.createGain(),ro=A.createOscillator();ro.type='square';ro.frequency.value=38;rum.gain.value=0;ro.connect(rum);rum.connect(master);ro.start();
 // turbo: turbine whistle, intake air rush, and wastegate chatter (bursts of air at ~20 Hz) when the throttle snaps shut on boost
 const turbo=A.createGain(),to=A.createOscillator();to.type='sine';turbo.gain.value=0;to.connect(turbo);turbo.connect(master);to.start();
 const air=A.createGain(),abp=A.createBiquadFilter();abp.type='bandpass';abp.frequency.value=2600;abp.Q.value=1.2;air.gain.value=0;noise().connect(abp);abp.connect(air);air.connect(master);
 const gate=A.createGain(),gbp=A.createBiquadFilter();gbp.type='bandpass';gbp.frequency.value=1700;gbp.Q.value=.9;gate.gain.value=0;noise().connect(gbp);gbp.connect(gate);gate.connect(master);
 audio={A,master,eng,sum,hp,body,lp,echo,echoFb,shaper,curve,out,wind,wbp,tyre,rum,ro,turbo,to,air,gate,car:null,on:null,off:null,gOn:null,gOff:null,loops:{},lastGas:0,gateUntil:0,idleSince:0};}catch(e){audio=null;}}
// Point the engine chain at a car: its two loops and its exhaust.
function engineVoice(id){const a=audio,V=ENGINE_VOICE[id]||ENGINE_VOICE.f1;if(a.car===id)return V;const {A}=a;
 for(const s of [a.on,a.off])if(s){try{s.stop();}catch{}s.disconnect();}for(const g of [a.gOn,a.gOff])g&&g.disconnect();
 const L=a.loops[id]||(a.loops[id]={on:engineLoop(A,V,1),off:engineLoop(A,V,0)}),mk=b=>{const s=A.createBufferSource(),g=A.createGain();s.buffer=b;s.loop=true;s.connect(g);g.connect(a.sum);g.gain.value=0;s.start();return [s,g];};
 [a.on,a.gOn]=mk(L.on);[a.off,a.gOff]=mk(L.off);a.hp.frequency.value=V.hp;V.body.forEach(([f,q,db],i)=>{a.body[i].frequency.value=f;a.body[i].Q.value=q;a.body[i].gain.value=db;});
 a.echo.delayTime.value=V.echo;a.echoFb.gain.value=V.echoFb;for(let i=0;i<a.curve.length;i++){const x=i/(a.curve.length/2)-1;a.curve[i]=Math.tanh(V.drive*x)/Math.tanh(V.drive);}a.shaper.curve=a.curve;a.out.gain.value=V.level*.35;
 a.car=id;return V;}
function updateAudio(){if(!audio)return;const {A}=audio,t=A.currentTime,on=active&&!paused&&soundOn&&!(replaying&&replayPaused),tc=.04,now=performance.now();
 // Silence everything when no run is playing, then suspend the audio context so nothing can keep sounding.
 if(!on){for(const g of [audio.eng,audio.wind,audio.tyre,audio.rum,audio.turbo,audio.air,audio.gate])g.gain.setTargetAtTime(0,t,.06);
  if(!audio.idleSince)audio.idleSince=now;else if(now-audio.idleSince>600&&A.state==='running')A.suspend().catch(()=>{});return;}
 audio.idleSince=0;if(A.state==='suspended')A.resume().catch(()=>{});
 const V=engineVoice(raceConfig.car),K=Race.spec(raceConfig.car),red=K.redline,rpm=Math.max(K.idle*.8,carState.rpm||K.idle),thr=clamp(carState.gas||0,0,1);
 const rate=rpm/ENGINE_REF_RPM;audio.on.playbackRate.setTargetAtTime(rate,t,tc);audio.off.playbackRate.setTargetAtTime(rate,t,tc);
 const load=Math.min(1,thr*1.4);audio.gOn.gain.setTargetAtTime(.25+.75*load,t,.03);audio.gOff.gain.setTargetAtTime((1-load)*.8,t,.05);
 audio.lp.frequency.setTargetAtTime(V.lp[0]+(V.lp[1]-V.lp[0])*(.35*rpm/red+.65*thr),t,tc);audio.eng.gain.setTargetAtTime(.35+.45*thr+.2*rpm/red,t,tc);
 audio.wbp.frequency.setTargetAtTime(400+v*14,t,.1);audio.wind.gain.setTargetAtTime(Math.min(.35,v*v/9000),t,.1);
 const slip=Math.max(...(carState.slip||[0]));audio.tyre.gain.setTargetAtTime(v>4?clamp((slip-.95)*.25,0,.16):0,t,.05);
 if(V.turbo&&K.boostShare){const b=clamp(carState.boost||0,0,1);audio.to.frequency.setTargetAtTime(2200+b*3800+rpm*.15,t,.08);audio.turbo.gain.setTargetAtTime(.012*b*(.3+.7*thr),t,.08);audio.air.gain.setTargetAtTime(.03*b*thr,t,.1);
  if(audio.lastGas>.6&&thr<.2&&b>.35&&now>audio.gateUntil){const dur=.45,n=Math.round(dur*120),c=new Float32Array(n);for(let i=0;i<n;i++){const s=i/120,ph=(s*21)%1;c[i]=(ph<.45?1:.05)*Math.exp(-s*5)*.11*b;}
   audio.gate.gain.cancelScheduledValues(t);audio.gate.gain.setValueCurveAtTime(c,t,dur);audio.gateUntil=now+dur*1000+150;}}
 else{audio.turbo.gain.setTargetAtTime(0,t,.05);audio.air.gain.setTargetAtTime(0,t,.05);}
 audio.lastGas=thr;
 const kerb=(carState.surface||[]).some(x=>x===1)&&v>5;audio.ro.frequency.setTargetAtTime(20+v*.9,t,.05);audio.rum.gain.setTargetAtTime(kerb?.05:0,t,.03);}
function setSound(on){soundOn=on;storage.set('redline-sound',on);$('soundBtn').querySelector('b').textContent=on?'ON':'OFF';if(on)initAudio();if(audio)audio.A[on?'resume':'suspend']().catch(()=>{});}
function launch(config,isRanked){if(!isRanked)sendEvent('practice_start',{car:config.car,mode:config.practiceOnly?'lap':'sector'});initAudio();if(audio)audio.A.resume().catch(()=>{});$('stageMode').textContent=isRanked?'RANKED RUN':config.practiceOnly?'PRACTICE / FULL LAP':'PRACTICE';$('sectorTitle').textContent=sectorName(config);$('sectorLabel').textContent=config.practiceOnly?`Full Nordschleife lap · ${(config.length/1000).toFixed(3)} km · rolling start ${Math.round(config.rolling*3.6)} km/h · practice only`:`Sector ${String(config.number).padStart(2,'0')} · ${config.name} · ${(config.length/1000).toFixed(2)} km · ${isRanked?'daily':'practice'}`;raceConfig=config;carState=Race.initial(config);runs=[];runTrace=[];{const useRemote=!isRanked&&ghostPick!=='best'&&remoteGhost&&config.car===Race.MAIN_CAR,src=useRemote?remoteGhost:loadBest(config);ghost=src?buildGhost(config,src):null;ghostInputs=src?src.inputs:null;ghostAssists=src?src.assists:null;ghostLabel=useRemote?remoteGhost.label:'your best';}syncState();ranked=isRanked;active=true;paused=false;keys={};accumulator=0;goAt=performance.now()+3000;measureAt=goAt;frameCount=0;slowWindows=0;fastWindows=0;cachedK=-1;
 document.body.classList.add('racing');$('overlay').hidden=true;banner('3','ROLLING START');$('reset').disabled=false;$('reset').textContent=isRanked?'End run':'End practice';$('pause').hidden=isRanked;$('stage').focus({preventScroll:true});$('pause').textContent='Pause';$('stage').scrollIntoView({block:'nearest'});}
$('start').onclick=async()=>{if(!ready||attempt||startPending||active||finishBusy)return;if(!online&&storage.get(challenge.id)){attempt=storage.get(challenge.id);updateLobby();return;}startPending=true;$('start').disabled=true;let name=$('mName').value.trim()||guestName();const named=Names.check(name);if(!named.ok){$('mNote').textContent=named.error;$('mName').focus();startPending=false;$('start').disabled=false;return;}name=named.name;storage.set('redline-name',name);

 try{if(online){let data=await api('start',{day:challenge.day,name,assists:getAssists(Race.MAIN_CAR)});runningToken=data.token;challenge=data.challenge;}else storage.set(challenge.id,{status:'running'});attempt={status:'running'};drawBoard();launch(Race.withCar(challenge,Race.MAIN_CAR,online?challenge.assists:getAssists(Race.MAIN_CAR)),true);}
 catch(e){/* a refused start is shown in the garage, where the player is looking */$('overlayDesc').textContent=e.message;try{let data=await api('daily');attempt=data.attempt;leaderboard=data.leaderboard;updateLobby();}catch{}$('mNote').textContent=e.message;}finally{startPending=false;$('start').disabled=!!attempt;}};
$('practice').onclick=()=>{if(active||startPending||finishBusy||!ready)return;launch(Race.withCar(challenge,carBody,getAssists(carBody)),false);};
$('lap').onclick=()=>{if(active||startPending||finishBusy||!ready)return;launch(Race.withCar(Race.fullLap(carBody),carBody,getAssists(carBody)),false);};
function addInput(code){let last=runs.at(-1);if(last&&last[0]===code)last[1]++;else runs.push([code,1]);}
// Gamepad: left stick steers, triggers are analogue throttle and brake (encoded into the replay).
let padActive=false;
function inputCode(){const pads=navigator.getGamepads?[...navigator.getGamepads()].filter(Boolean):[];const pad=pads.find(p=>p.connected);
 if(pad){const ax=pad.axes[0]||0,gas=pad.buttons[7]?.value||0,brk=pad.buttons[6]?.value||0;if(Math.abs(ax)>.15||gas>.05||brk>.05)padActive=true;
  if(padActive&&!keys.w&&!keys.s&&!keys.a&&!keys.d){const dz=.06,st=Math.abs(ax)<dz?0:Math.sign(ax)*Math.pow((Math.abs(ax)-dz)/(1-dz),1.4);const pb=(pad.buttons[5]?.pressed?1:0)-(pad.buttons[4]?.pressed?1:0);if(pb&&!padShiftHeld)pendingShift=pb;padShiftHeld=pb;
  return takeShift(Race.encodeAnalog(st,gas,brk));}}
 padActive=padActive&&!(keys.w||keys.s||keys.a||keys.d);return takeShift((keys.w?1:0)|(keys.s?2:0)|(keys.a?4:0)|(keys.d?8:0));}
function takeShift(code){const d=raceConfig.assists&&raceConfig.assists.auto===false?pendingShift:0;pendingShift=0;if(d)return Race.withShift(code,d);return handHeld()?Race.withHandbrake(code):code;}
function handHeld(){if(keys.hb)return true;const pads=navigator.getGamepads?[...navigator.getGamepads()].filter(Boolean):[];return pads.some(p=>p.connected&&p.buttons[1]?.pressed);}
async function finish(abandon=false){if(replaying){exitReplay();return;}if(!active||finishBusy)return;active=false;keys={};banner('');finishBusy=true;$('reset').disabled=true;const valid=carState.done&&!carState.invalid&&!abandon&&carState.time!=null;
 let result={status:valid?'finished':'dnf',time:valid?carState.time:null,reason:valid?'':carState.reason||'Abandoned'};const ghostTrace=ghost&&ghost.id===raceConfig.id?ghost.trace:null,prevBest=ghost&&ghost.id===raceConfig.id?ghost.time:null;let newBest=false;if(valid)newBest=saveBest(raceConfig,carState.time,runs.map(x=>[...x]));lastRun={ranked,inputs:runs.map(x=>[...x]),ghostRef:ghost&&ghost.id===raceConfig.id?{inputs:ghostInputs,assists:ghostAssists,label:ghostLabel}:null,state:{...carState,time:valid?carState.time:null,driftBest:Math.max(carState.driftBest||0,carState.drift||0)},config:raceConfig,trace:runTrace.slice(),ghostTrace,prevBest,newBest};
 if(ranked){if(online){try{let data=await api('finish',{token:runningToken,inputs:runs,abandon});attempt=data.attempt;leaderboard=data.leaderboard;}catch(e){attempt={status:'dnf',reason:'Submission failed: '+e.message};}}else{attempt=result;storage.set(challenge.id,attempt);}latestResult=attempt;}
 else{latestResult=result;const key=raceConfig.practiceOnly?Race.VERSION+'-lap':Race.VERSION+'-'+raceConfig.number;if(valid){practiceBest[key]=Math.min(practiceBest[key]??Infinity,result.time);storage.set('redline-practice-'+Race.VERSION,practiceBest);}}
 finishBusy=false;updateLobby();sendEvent('run_end',{mode:ranked?'ranked':raceConfig.practiceOnly?'lap':'practice',car:raceConfig.car,finished:latestResult?.status==='finished',time:latestResult?.status==='finished'?latestResult.time:0,secs:Math.round((carState.ticks||0)/Race.HZ)});{const wasRanked=ranked;setTimeout(()=>showResults(wasRanked),400);}$('overlayTag').textContent=ranked?'Ranked result':raceConfig.practiceOnly?'Full lap result':'Practice result';$('overlayTitle').textContent=latestResult.status==='finished'?time(latestResult.time):'Run ended';
 const pkey=raceConfig.practiceOnly?Race.VERSION+'-lap':Race.VERSION+'-'+raceConfig.number;$('overlayDesc').textContent=latestResult.status==='finished'?(ranked?'Your ranked time is final.':`Practice best: ${time(practiceBest[pkey])}${raceConfig.practiceOnly&&raceConfig.car==='kestrel'?' · real 992 GT3 RS: 6:49.328':''}`):latestResult.reason||'Attempt ended';}
// Two-click confirm for ending a ranked run (browser confirm() is unavailable in sandboxed frames).
let resetArmed=0;$('reset').onclick=()=>{if(!active)return;if(!ranked||performance.now()-resetArmed<3000){resetArmed=0;finish(true);return;}resetArmed=performance.now();$('reset').textContent='Click again to end';setTimeout(()=>{if(active&&ranked)$('reset').textContent='End run';},3000);};
$('share').onclick=()=>{showResults(true);};const oldShare=async()=>{let you=leaderboard?.you,text=`HYZOOM ${challenge.day}\nNordschleife S${challenge.number} ${challenge.name}\n${time(attempt.time)}${you?` · #${you.rank}/${leaderboard.total}${you.percentile==null?'':` · faster than ${you.percentile.toFixed(1)}%`}`:' · offline run'}`;try{await navigator.clipboard.writeText(text);$('share').textContent='Copied';}catch{$('resultDetail').textContent=text;$('share').textContent='Copy blocked: text shown above';}};
// ASCII cycle buttons drive the (hidden) selects the renderer reads.
function cycle(btn,sel){const b=$(btn),el=$(sel),show=()=>b.querySelector('b').textContent=el.options[el.selectedIndex].text.toUpperCase();b.onclick=()=>{el.selectedIndex=(el.selectedIndex+1)%el.options.length;el.dispatchEvent(new Event('change'));show();if(active)$('stage').focus({preventScroll:true});};show();}
$('soundBtn').onclick=()=>setSound(!soundOn);$('soundBtn').querySelector('b').textContent=soundOn?'ON':'OFF';
paintIndex=clamp(storage.get('redline-paint')||0,0,PAINTS.length-1);const showPaint=()=>{$('paintBtn').querySelector('b').textContent=PAINTS[paintIndex].name.toUpperCase();$('mPaint').textContent=PAINTS[paintIndex].name.toUpperCase();};showPaint();$('paintBtn').onclick=()=>{paintIndex=(paintIndex+1)%PAINTS.length;storage.set('redline-paint',paintIndex);showPaint();lastState='';};
carBody=storage.get('redline-body')==='kestrel'?'kestrel':'f1';const showBody=()=>{drawAssists&&$('mAssists')&&drawAssists();$('bodyBtn').querySelector('b').textContent=BODIES[carBody];$('mCar').textContent=BODIES[carBody];$('mNote').textContent=carBody==='f1'?'Daily runs use this car':'Practice car · daily runs use the Formula \'86';};showBody();$('bodyBtn').onclick=()=>{carBody=carBody==='f1'?'kestrel':'f1';storage.set('redline-body',carBody);showBody();specSheet();lastState='';};
assistPrefs=storage.get('redline-assists-'+Race.VERSION)||{};
function drawAssists(){const as=getAssists(carBody),box=$('mAssists');box.replaceChildren();for(const k of Race.ASSIST_KEYS){const b=document.createElement('button');b.className='tog'+(as[k]?' on':'');b.textContent=Race.ASSIST_NAMES[k]+(as[k]?' ON':' OFF');b.title={abs:'Anti-lock brakes',tc:'Traction control',stab:'Stability control',counter:'Countersteer aid',steer:'Keyboard steering aid',auto:'Automatic gears (off: E/Q or pad bumpers to shift)'}[k];
 b.onclick=()=>{const cur=getAssists(carBody);assistPrefs[carBody]={...cur,[k]:!cur[k]};storage.set('redline-assists-'+Race.VERSION,assistPrefs);drawAssists();};box.append(b);}
 const def=Race.assistsFor(carBody,{}),isDefault=Race.ASSIST_KEYS.every(k=>!!as[k]===!!def[k]),isDrift=!as.tc&&!as.stab;
 $('mDrift').className='tog'+(isDrift?' on':'');$('mDrift').textContent=isDrift?'DRIFT SETUP ON':'DRIFT SETUP';$('mDefault').className='tog';$('mDefault').hidden=isDefault;}
drawAssists();
$('mDrift').onclick=()=>{const cur=getAssists(carBody),def=Race.assistsFor(carBody,{}),on=!cur.tc&&!cur.stab;assistPrefs[carBody]=on?{...cur,tc:def.tc,stab:def.stab}:{...cur,tc:false,stab:false};storage.set('redline-assists-'+Race.VERSION,assistPrefs);drawAssists();};$('mDefault').onclick=()=>{delete assistPrefs[carBody];storage.set('redline-assists-'+Race.VERSION,assistPrefs);drawAssists();};
const stepPaint=d=>{paintIndex=(paintIndex+d+PAINTS.length)%PAINTS.length;storage.set('redline-paint',paintIndex);showPaint();lastState='';};
$('mCarPrev').onclick=$('mCarNext').onclick=()=>$('bodyBtn').click();$('mPaintPrev').onclick=()=>stepPaint(-1);$('mPaintNext').onclick=()=>stepPaint(1);
$('mPractice').onclick=()=>$('practice').click();$('mLap').onclick=()=>$('lap').click();$('mStart').onclick=()=>attempt?openDailyResults():$('start').click();
specSheet();cycle('cameraBtn','camera');cycle('qualityBtn','quality');cycle('modeBtn','mode');cycle('lineBtn','lineSel');cycle('ghostBtn','ghostSel');
$('lineSel').onchange=()=>{lineOn=$('lineSel').value==='1';cachedK=-1;lastState='';storage.set('redline-line',lineOn);};$('ghostSel').onchange=()=>{ghostOn=$('ghostSel').value==='1';storage.set('redline-ghost',ghostOn);if(typeof drawGhostPick==='function')drawGhostPick();};
if(storage.get('redline-line')===false){$('lineSel').value='0';$('lineSel').onchange();$('lineBtn').querySelector('b').textContent='OFF';}
if(storage.get('redline-ghost')===false){$('ghostSel').value='0';$('ghostSel').onchange();$('ghostBtn').querySelector('b').textContent='OFF';}
const aliases={arrowup:'w',arrowdown:'s',arrowleft:'a',arrowright:'d'};window.addEventListener('keydown',e=>{if(!active&&e.target instanceof Element&&e.target.matches('input,select,textarea'))return;let k=aliases[e.key.toLowerCase()]||e.key.toLowerCase();if('wasd'.includes(k)&&k.length===1&&active){e.preventDefault();keys[k]=true;}if(k==='r'&&active&&!ranked&&!e.repeat){launch(raceConfig,false);}if(k==='p'&&active&&!ranked&&!e.repeat){setPause(!paused);}if(!e.repeat&&!(e.target instanceof Element&&e.target.matches('input,textarea'))){if(k==='c')$('cameraBtn').click();if(active&&k===' '){keys.hb=true;e.preventDefault();}if(active&&(k==='e'||k==='q')){pendingShift=k==='e'?1:-1;e.preventDefault();}if(k==='m')setSound(!soundOn);if(k==='l')$('lineBtn').click();if(k==='g')$('ghostBtn').click();}});
window.addEventListener('keyup',e=>{const k=aliases[e.key.toLowerCase()]||e.key.toLowerCase();keys[k]=false;if(k===' ')keys.hb=false;});window.addEventListener('blur',()=>{keys={};if(active&&!ranked)setPause(true);});document.addEventListener('visibilitychange',()=>{if(document.hidden&&active){keys={};if(!ranked)setPause(true);}});
document.querySelectorAll('[data-key]').forEach(b=>{let k=b.dataset.key;b.onpointerdown=e=>{if(!active)return;e.preventDefault();b.setPointerCapture(e.pointerId);keys[k]=true;};b.onpointerup=b.onpointercancel=b.onlostpointercapture=()=>keys[k]=false;});
function setPause(value){if(replaying){replayAction('play');return;}paused=value;keys={};accumulator=0;$('pause').textContent=paused?'Resume':'Pause';banner(paused?'PAUSED':'',ranked?'':'[P] OR [ RESUME ] TO CONTINUE · [R] RESTART');if(!paused){goAt=performance.now()+700;measureAt=goAt;frameCount=0;slowWindows=0;fastWindows=0;windowHitch=false;lastCamT=performance.now();$('stage').focus({preventScroll:true});}}
$('pause').onclick=()=>{if(active&&!ranked)setPause(!paused);};$('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if($('stage').requestFullscreen)await $('stage').requestFullscreen();else document.body.classList.toggle('wide');}catch{document.body.classList.toggle('wide');}if(active)$('stage').focus({preventScroll:true});};
// Block-letter countdown in the same 5-row font as the logo
const FONT={'0':['#####','##  ##','##  ##','##  ##','#####'],'1':['  ##  ',' ###  ','  ##  ','  ##  ',' #### '],'2':['##### ','    ##',' #### ','##    ','######'],'3':['##### ','    ##','  ### ','    ##','##### '],G:['####','#   ','# ##','#  #','####'],O:['####','#  #','#  #','#  #','####'],P:['### ','#  #','### ','#   ','#   '],A:[' ## ','#  #','####','#  #','#  #'],U:['#  #','#  #','#  #','#  #','####'],S:['####','#   ','####','   #','####'],E:['####','#   ','### ','#   ','####'],D:['### ','#  #','#  #','#  #','### '],' ':['  ','  ','  ','  ','  ']};
// Countdown / pause banner: large block letters, colour per state, stage dimmed behind it.
let bannerKey='';function banner(word,caption){const el=$('raceCountdown'),key=word?word+'|'+caption:'';if(key===bannerKey)return;bannerKey=key;
 el.hidden=!word;$('stage').classList.toggle('dim',!!word&&word!=='GO');if(!word)return;el.dataset.s=word;el.innerHTML='<span class="bigword">'+esc(bigText(word))+'</span>\n\n<span class="cap">'+esc(caption)+'</span>';}
function bigText(t){return [0,1,2,3,4].map(r=>[...t].map(c=>(FONT[c]||FONT[' '])[r]).join('  ')).join('\n');}
function tickClock(){let now=new Date(),end=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+1),sec=Math.max(0,Math.floor((end-now)/1000));$('countdown').textContent=[Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(x=>String(x).padStart(2,'0')).join(':');}tickClock();setInterval(tickClock,1000);
let prev=performance.now(),lastHud=0,lastState='';
function loop(now){requestAnimationFrame(loop);let dt=Math.max(0,(now-prev)/1000);prev=now;if(dt>.2)windowHitch=true;try{
 if(active&&!paused&&now<goAt){banner(String(Math.max(1,Math.ceil((goAt-now)/1000))),paused?'':(ranked?'RANKED RUN · ONE ATTEMPT':'GET READY'));}
 else if(active&&!paused){if(now<goAt+650)banner('GO','');else banner('');
  if(dt>2&&ranked){carState.reason='Run interrupted by browser suspension';finish(true);accumulator=0;}
  else{accumulator+=replaying?(replayPaused?0:Math.min(dt,.25)*replaySpeed):Math.min(dt,Math.max(0,(now-goAt)/1000),.25);while(accumulator>=Race.DT&&active){let code=replaying?(rp.codes[carState.ticks]??0):inputCode();if(!replaying)addInput(code);Race.step(carState,code,raceConfig,road);{const x=Math.floor((carState.s-raceConfig.start)/TRACE_STEP);while(runTrace.length<=x&&x>=0)runTrace.push(carState.v);}accumulator-=Race.DT;if(carState.done||ranked&&carState.invalid||replaying&&carState.ticks>=rp.total){syncState();if(replaying){replayPaused=true;accumulator=0;drawReplayBar();}else finish(false);break;}}syncState();}}
 let state=[active?0:Math.floor(now/50),s,d,heading,cameraMode,modelRevision,$('mode').value,$('quality').value,active,paused,autoLevel].join('|');if(state!==lastState||active&&!paused){let t=performance.now();try{render();}catch(e){if(gl){useCPU(e);cachedK=-1;autoLevel=1;lastState='';return;}throw e;}renderMs=renderMs*.9+(performance.now()-t)*.1;lastState=state;frameCount++;}
 updateAudio();if(now-lastHud>=66){if(active){drawMap();hud();}if(replaying)drawReplayBar();lastHud=now;}
 if(now-measureAt>=1000){fps=frameCount*1000/(now-measureAt);frameCount=0;measureAt=now;let moving=active&&!paused;$('perf').textContent=(moving?Math.round(fps)+' FPS':'Ready')+' · '+(gl?gridW+'x'+gridH+' GPU':W+'x'+H+' CPU');
  // Adaptive detail: a window containing a hitch (crash, tab switch, pause) is ignored; two slow seconds in a row drop one step
  // (not below the second step unless it is really struggling); four smooth seconds climb back up.
  if(moving&&now>goAt+1200&&$('quality').value==='auto'&&!windowHitch){slowWindows=fps<52?slowWindows+1:0;fastWindows=fps>=58&&renderMs<14?fastWindows+1:0;
   if(slowWindows>=2&&autoLevel>(fps<30?0:1)){autoLevel--;slowWindows=0;fastWindows=0;}else if(fastWindows>=4&&autoLevel<4){autoLevel++;fastWindows=0;slowWindows=0;}}windowHitch=false;}
}catch(e){console.error('Race frame error',e);if(active){if(!ranked)setPause(true);$('status')&&($('status').textContent='Graphics error - lower detail');}else $('perf').textContent='Graphics error';}}
init();
// Click feedback: flash the pressed button in the theme colour (CSS :active alone is too brief to see on touch screens).
document.addEventListener('pointerdown',e=>{const b=e.target.closest?.('button');if(!b||b.disabled)return;clearTimeout(b._pt);b.classList.add('pressed');const up=()=>{b._pt=setTimeout(()=>b.classList.remove('pressed'),250);};addEventListener('pointerup',up,{once:true});addEventListener('pointercancel',up,{once:true});},true);
document.addEventListener('keydown',e=>{const b=document.activeElement;if((e.key==='Enter'||e.key===' ')&&b?.tagName==='BUTTON'&&!b.disabled){clearTimeout(b._pt);b.classList.add('pressed');b._pt=setTimeout(()=>b.classList.remove('pressed'),250);}},true);
setInterval(async()=>{if(active||finishBusy||startPending||!ready)return;if(online){try{let a=await api('daily');if(active||startPending||finishBusy)return;if(a.challenge.id!==challenge.id){challenge=a.challenge;raceConfig=challenge;carState=Race.initial(challenge);syncState();cachedK=-1;attempt=a.attempt;leaderboard=a.leaderboard;updateLobby();}else{attempt=a.attempt;leaderboard=a.leaderboard;drawBoard();}}catch{}}
 else{let c=Race.challenge();if(c.id!==challenge.id){challenge=c;attempt=storage.get(c.id);raceConfig=c;carState=Race.initial(c);syncState();cachedK=-1;updateLobby();}}},20000);
requestAnimationFrame(loop);
