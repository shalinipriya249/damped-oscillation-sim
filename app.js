import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

/* ---------- parameters & state ---------- */
const P = { m: 1, k: 25, b: 0.6, x0: 1.0, speed: 1 };
const ANCHOR = 4, L0 = 3, WIN = 12;           // ceiling height, rest length, graph window (s)
let x = P.x0, v = 0, t = 0, t0 = 0, A0 = P.x0, paused = false, dragging = false;
const hist = [];
const $ = id => document.getElementById(id);
const massSize = () => 0.6 + 0.15 * P.m;

/* ---------- sliders ---------- */
const inputs={};
[["m","Mass m (kg)",0.5,5,0.1],["k","Spring constant k (N/m)",5,100,1],
 ["b","Damping b (N·s/m)",0,12,0.05],["x0","Initial displacement (m)",0.2,1.6,0.05],
 ["speed","Time scale",0.1,2,0.1]].forEach(([key,name,min,max,step])=>{
  const wrap=document.createElement("div");
  wrap.innerHTML=`<label>${name}<span id="v_${key}">${P[key]}</span></label>
    <input type="range" min="${min}" max="${max}" step="${step}" value="${P[key]}">`;
  wrap.querySelector("input").addEventListener("input",e=>{
    P[key]=+e.target.value; $("v_"+key).textContent=P[key]; if(key==="m") sizeMass();
  });
  inputs[key]=wrap.querySelector("input");$("sliders").appendChild(wrap);
});
const reset=()=>{x=P.x0;v=0;t0=t;A0=x;};
$("reset").onclick=reset;
$("pause").onclick=e=>{paused=!paused;e.target.textContent=paused?"Resume":"Pause";};

/* ---------- three.js scene ---------- */
const canvas=$("gl");
const renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
renderer.shadowMap.enabled=true;
const scene=new THREE.Scene();
const cam=new THREE.PerspectiveCamera(45,1,0.1,100);
cam.position.set(6,2.5,9);
const controls=new OrbitControls(cam,canvas);
controls.target.set(1,1,0);controls.enableDamping=true;controls.maxPolarAngle=Math.PI*0.52;

scene.add(new THREE.HemisphereLight(0xffffff,0xb9b3e6,1.1));
const sun=new THREE.DirectionalLight(0xffffff,1.4);
sun.position.set(4,8,5);sun.castShadow=true;scene.add(sun);

const FLOOR=-2.3;
const grid=new THREE.GridHelper(14,28,0x9a8fd0,0xcfc8ee);grid.position.y=FLOOR;scene.add(grid);
const shadowPlane=new THREE.Mesh(new THREE.PlaneGeometry(14,14),new THREE.ShadowMaterial({opacity:.18}));
shadowPlane.rotation.x=-Math.PI/2;shadowPlane.position.y=FLOOR+0.01;shadowPlane.receiveShadow=true;scene.add(shadowPlane);

const navy=new THREE.MeshStandardMaterial({color:0x354568,roughness:.5});
const post=new THREE.Mesh(new THREE.CylinderGeometry(.08,.08,ANCHOR+.25-FLOOR,16),navy);
post.position.set(-1.3,(ANCHOR+.25+FLOOR)/2,0);post.castShadow=true;scene.add(post);
const arm=new THREE.Mesh(new THREE.BoxGeometry(3,.25,.5),navy);
arm.position.set(0,ANCHOR+.125,0);arm.castShadow=true;scene.add(arm);

/* spring: a helix of unit length, stretched with scale.y */
function helixGeometry(){
  const pts=[],N=240,coils=12,r=.35;
  for(let i=0;i<=N;i++){
    const s=i/N,a=s*coils*Math.PI*2,e=Math.min(1,s/.04,(1-s)/.04);
    pts.push(new THREE.Vector3(Math.cos(a)*r*e,-s,Math.sin(a)*r*e));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts),600,.035,8,false);
}
const spring=new THREE.Mesh(helixGeometry(),
  new THREE.MeshStandardMaterial({color:0x7B68B8,metalness:.3,roughness:.35}));
spring.position.y=ANCHOR;spring.castShadow=true;scene.add(spring);

/* mass block */
const mass=new THREE.Mesh(new THREE.BoxGeometry(1,1,1),
  new THREE.MeshStandardMaterial({color:0x9AA8E8,roughness:.4}));
mass.castShadow=true;
mass.add(new THREE.LineSegments(new THREE.EdgesGeometry(mass.geometry),new THREE.LineBasicMaterial({color:0x354568})));
scene.add(mass);
function sizeMass(){const s=massSize();mass.scale.set(s,s,s);}
sizeMass();

/* equilibrium marker + label */
const ring=new THREE.Mesh(new THREE.RingGeometry(.75,.8,64),
  new THREE.MeshBasicMaterial({color:0x5B8DB8,side:THREE.DoubleSide,transparent:true,opacity:.85}));
ring.rotation.x=-Math.PI/2;ring.position.y=ANCHOR-L0;scene.add(ring);
function labelSprite(text){
  const c=document.createElement("canvas");c.width=256;c.height=64;
  const g=c.getContext("2d");g.font="600 28px Segoe UI, sans-serif";g.fillStyle="#354568";g.fillText(text,6,40);
  const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(c),transparent:true}));
  sp.scale.set(2,.5,1);return sp;
}
const eqLabel=labelSprite("equilibrium");eqLabel.position.set(1.9,ANCHOR-L0+.05,0);scene.add(eqLabel);

/* ---------- mouse: drag the mass ---------- */
const ray=new THREE.Raycaster(),ndc=new THREE.Vector2(),plane=new THREE.Plane(new THREE.Vector3(0,0,1),0),hit=new THREE.Vector3();
const setNdc=e=>{const r=canvas.getBoundingClientRect();
  ndc.set((e.clientX-r.left)/r.width*2-1,-((e.clientY-r.top)/r.height)*2+1);ray.setFromCamera(ndc,cam);};
canvas.addEventListener("pointerdown",e=>{
  setNdc(e);
  if(ray.intersectObject(mass).length){dragging=true;controls.enabled=false;canvas.setPointerCapture(e.pointerId);e.stopPropagation();}
},true);
canvas.addEventListener("pointermove",e=>{
  if(!dragging)return;setNdc(e);
  if(ray.ray.intersectPlane(plane,hit)){
    x=Math.max(-1.8,Math.min(1.8,ANCHOR-(hit.y+massSize()/2)-L0));v=0;
  }
});
const release=()=>{if(dragging){dragging=false;controls.enabled=true;t0=t;A0=x;}};
canvas.addEventListener("pointerup",release);
canvas.addEventListener("pointercancel",release);

/* ---------- graph ---------- */
const g=$("graph"),gx=g.getContext("2d");
function drawGraph(){
  const W=g.clientWidth,H=g.clientHeight,d=devicePixelRatio||1;
  if(g.width!==Math.round(W*d)){g.width=Math.round(W*d);g.height=Math.round(H*d);}
  gx.setTransform(d,0,0,d,0,0);gx.clearRect(0,0,W,H);
  const px=tt=>(tt-(t-WIN))/WIN*(W-20)+10, py=xx=>H/2-xx/1.8*(H/2-18);
  gx.strokeStyle="#c9c4e8";gx.lineWidth=1;gx.beginPath();gx.moveTo(10,H/2);gx.lineTo(W-10,H/2);gx.stroke();
  const gam=P.b/(2*P.m);
  if(gam>0){                                   // theoretical envelope A0·e^(−bt/2m)
    gx.setLineDash([5,4]);gx.strokeStyle="#5B8DB8";gx.lineWidth=1.5;
    for(const sg of[1,-1]){gx.beginPath();let on=false;
      for(let i=0;i<=80;i++){const tt=t-WIN+i/80*WIN;if(tt<t0)continue;
        const X=px(tt),Y=py(sg*A0*Math.exp(-gam*(tt-t0)));on?gx.lineTo(X,Y):gx.moveTo(X,Y);on=true;}
      gx.stroke();}
    gx.setLineDash([]);
  }
  gx.strokeStyle="#7B68B8";gx.lineWidth=2.5;gx.beginPath();
  hist.forEach(([tt,xx],i)=>i?gx.lineTo(px(tt),py(xx)):gx.moveTo(px(tt),py(xx)));gx.stroke();
  gx.fillStyle="#73798A";gx.font="12px Segoe UI, sans-serif";
  gx.fillText("displacement x(t)   (dashed: envelope A₀e^(−bt/2m))",12,14);
  gx.fillText("time →",W-52,H-6);
}

/* ---------- info panel ---------- */
function drawInfo(){
  const {m,k,b}=P,w0=Math.sqrt(k/m),gam=b/(2*m),disc=w0*w0-gam*gam;
  const crit=Math.abs(b*b-4*m*k)<0.05;
  const regime=crit?"Critically damped":(b*b<4*m*k?"Underdamped":"Overdamped");
  let html=`<span class="tag">${regime}</span><br>
    ω₀ = <b>${w0.toFixed(2)}</b> rad/s &nbsp; γ = b/2m = <b>${gam.toFixed(3)}</b> s⁻¹<br>`;
  if(disc>0&&!crit){const wd=Math.sqrt(disc),T=2*Math.PI/wd;
    html+=`ω′ = <b>${wd.toFixed(2)}</b> rad/s &nbsp; T = <b>${T.toFixed(2)}</b> s<br>
    δ = γT = <b>${(gam*T).toFixed(3)}</b>`;}
  else html+="No oscillation: the mass returns to rest without crossing.<br>";
  if(b>0)html+=`<br>τ = 2m/b = <b>${(2*m/b).toFixed(2)}</b> s &nbsp; Q = <b>${(m*w0/b).toFixed(2)}</b>`;
  html+=`<br>x = <b>${x.toFixed(3)}</b> m &nbsp; t = <b>${t.toFixed(1)}</b> s`;
  $("info").innerHTML=html;
}

/* ---------- backend: record, analyse, save, history ---------- */
let recording=false,rec=[];
const esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const api=async(url,opt={})=>{const r=await fetch(url,{headers:{"Content-Type":"application/json"},...opt});
  if(!r.ok)throw new Error((await r.json().catch(()=>({}))).error||r.statusText);return r;};
const toast=m=>{const el=$("toast");el.textContent=m;el.classList.add("show");clearTimeout(toast.t);toast.t=setTimeout(()=>el.classList.remove("show"),2600);};
const syncSliders=()=>{for(const k in inputs){inputs[k].value=P[k];$("v_"+k).textContent=P[k];}sizeMass();};
const findPeaks=s=>{const p=[];for(let i=1;i<s.length-1;i++)
  if(s[i][1]>0.01&&s[i][1]>s[i-1][1]&&s[i][1]>=s[i+1][1])p.push([+s[i][0].toFixed(4),+s[i][1].toFixed(4)]);return p;};
$("rec").onclick=e=>{
  if(!recording){rec=[];recording=true;e.target.textContent="Stop";e.target.classList.add("live");$("runinfo").textContent="Recording…";}
  else{recording=false;e.target.textContent="Record";e.target.classList.remove("live");$("runinfo").textContent=rec.length+" samples recorded";}
};
$("analyse").onclick=async()=>{
  if(rec.length<20)return toast("Record a run first");
  try{const peaks=findPeaks(rec);
    const r=await(await api("/api/analyze/peaks",{method:"POST",body:JSON.stringify({m:P.m,peaks})})).json();
    $("measured").innerHTML=`Measured from ${r.peaks} peaks: b = <b>${r.b.toFixed(3)}</b> (set ${P.b}) · δ = <b>${r.delta.toFixed(3)}</b> · T = <b>${r.T.toFixed(2)} s</b>`;
  }catch(e){toast(e.message);}
};
$("save").onclick=async()=>{
  if(rec.length<20)return toast("Record a run first");
  const step=Math.ceil(rec.length/1500),samples=rec.filter((_,i)=>i%step===0).map(([a,b])=>[+a.toFixed(4),+b.toFixed(5)]);
  try{await api("/api/experiments",{method:"POST",body:JSON.stringify({name:$("runname").value||"Untitled run",params:{m:P.m,k:P.k,b:P.b,x0:P.x0},samples})});
    toast("Run saved");loadList();}catch(e){toast(e.message);}
};
async function loadList(){
  const box=$("history");
  try{const list=await(await api("/api/experiments")).json();
    box.innerHTML=list.length?"":'<div class="empty">No saved runs yet</div>';
    list.forEach(r=>{const d=document.createElement("div");d.className="run";
      d.innerHTML=`<div><b>${esc(r.name)}</b><small>m ${r.params.m} · k ${r.params.k} · b ${r.params.b}</small></div>
        <div class="acts"><button data-a="load">Load</button><a href="/api/experiments/${r.id}/csv">CSV</a><button data-a="del">✕</button></div>`;
      d.querySelector('[data-a="load"]').onclick=()=>{Object.assign(P,r.params);syncSliders();reset();toast("Loaded "+r.name);};
      d.querySelector('[data-a="del"]').onclick=async()=>{await api("/api/experiments/"+r.id,{method:"DELETE"});loadList();};
      box.appendChild(d);});
  }catch{box.innerHTML='<div class="empty">Backend offline. Run <code>npm start</code></div>';}
}
fetch("/api/health").then(r=>r.ok).catch(()=>false).then(ok=>$("status").classList.toggle("on",ok));
loadList();

/* ---------- main loop ---------- */
function resize(){
  const w=innerWidth,h=innerHeight;renderer.setSize(w,h,false);cam.aspect=w/h;cam.updateProjectionMatrix();
}
addEventListener("resize",resize);resize();

let last=performance.now();
function frame(now){
  const dt=Math.min((now-last)/1000,.05);last=now;
  if(!paused){
    if(dragging){t+=dt*P.speed;}
    else{
      let rem=dt*P.speed;const h=1/480;
      while(rem>0){const s=Math.min(h,rem);
        const a=-(P.k/P.m)*x-(P.b/P.m)*v;v+=a*s;x+=v*s;t+=s;rem-=s;}
    }
    hist.push([t,x]);if(recording)rec.push([t,x]);while(hist.length&&hist[0][0]<t-WIN)hist.shift();
  }
  const L=L0+x,s=massSize();
  spring.scale.y=L;mass.position.y=ANCHOR-L-s/2;
  controls.update();renderer.render(scene,cam);
  drawGraph();drawInfo();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
