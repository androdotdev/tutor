"use client";
import {useEffect,useRef} from "react";

export default function TutorModel(){
  const host=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const el=host.current!;
    let disposed=false;
    let cleanup=()=>{};
    async function mount(){
      const [T,{RoundedBoxGeometry}]=await Promise.all([import("three"),import("three/examples/jsm/geometries/RoundedBoxGeometry.js")]);
      if(disposed) return;
      const renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true});
      renderer.setPixelRatio(Math.min(2,devicePixelRatio));
      renderer.shadowMap.enabled=true;
      renderer.shadowMap.type=T.PCFShadowMap;
      const scene=new T.Scene();
      const camera=new T.OrthographicCamera(-4,4,4,-4,.1,60);
      camera.position.set(5,5.7,12);
      camera.lookAt(0,1.8,.6);
      const model=new T.Group();
      scene.add(model);
      const light=new T.DirectionalLight(0xfff5de,2.15);
      light.position.set(-2,10,3);
      light.castShadow=true;
      light.shadow.mapSize.set(1024,1024);
      light.shadow.normalBias=.018;
      light.shadow.radius=5;
      scene.add(light,new T.HemisphereLight(0xfffefa,0xbad6c9,1.85));
      const rim=new T.DirectionalLight(0xc3f5ff,1.7);
      rim.position.set(4,5,-5);
      scene.add(rim);
      const floor=new T.Mesh(new T.PlaneGeometry(24,24),new T.ShadowMaterial({opacity:.115}));
      floor.rotation.x=-Math.PI/2; floor.receiveShadow=true; scene.add(floor);
      const teal=0x238c80, dark=0x103936, ivory=0xffedc4, orange=0xff6726, black=0x192426;
      function mesh(geo:import("three").BufferGeometry,color:number,x:number,y:number,z:number){
        const m=new T.Mesh(geo,new T.MeshStandardMaterial({color,roughness:.52}));
        m.position.set(x,y,z);m.castShadow=m.receiveShadow=true;model.add(m);return m;
      }
      function box(w:number,h:number,d:number,r:number,c:number,x:number,y:number,z:number){
        return mesh(new RoundedBoxGeometry(w,h,d,3,r),c,x,y,z);
      }
      function tube(points:number[][],r:number,c:number){
        return mesh(new T.TubeGeometry(new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p))),56,r,10),c,0,0,0);
      }
      box(3.55,.27,2.1,.12,dark,0,.145,0);
      box(3.98,.82,2.36,.19,teal,0,.64,0);
      box(3.78,.12,2.18,.05,dark,0,1.05,0);
      box(4,2.85,2.38,.34,teal,0,2.49,0);
      box(3.68,2.52,.34,.17,ivory,0,2.51,1.125);
      box(3.29,2.17,.32,.16,dark,0,2.52,1.21);
      box(3.14,2.02,.31,.155,black,0,2.52,1.245);
      const glow=0x94ffd7;
      for(const side of [-1,1]){
        box(.18,.46,.08,.04,glow,side*.56,2.68,1.40);
        for(let j=0;j<3;j++) box(.055,.135,.05,.02,0xfaa464,side*(.78+j*.11),2.31,1.405).rotation.z=-.28;
        for(let i=0;i<7;i++) box(.055,.52,.12,.025,dark,side*1.97,1.6,.42-i*.16);
        box(.46,1.69,1.51,.22,black,side*2.1,2.48,0);
        box(.47,1.51,1.37,.23,ivory,side*2.4,2.48,0);
        box(.13,1.13,1.06,.065,orange,side*2.63,2.48,0);
        box(.17,.74,.68,.08,0xf99345,side*2.67,2.48,0);
      }
      tube([[-.32,2.34,1.42],[-.17,2.18,1.42],[0,2.15,1.42],[.17,2.18,1.42],[.32,2.34,1.42]],.055,glow);
      tube([[-2.4,2.8,0],[-2.3,3.9,0],[-1.7,4.46,0],[0,4.67,0],[1.7,4.46,0],[2.3,3.9,0],[2.4,2.8,0]],.135,black);
      tube([[-1.86,4.29,0],[-1,4.49,0],[0,4.55,0],[1,4.49,0],[1.86,4.29,0]],.175,ivory);
      for(let i=0;i<9;i++) box(.065,.34,.058,.026,dark,-1.56+i*.125,.64,1.17);
      box(1.31,.125,.065,.03,dark,.5,.64,1.17);
      box(.27,.27,.15,.065,orange,1.52,.64,1.2);
      tube([[2.42,1.8,0],[2.98,1.03,0],[3.18,.17,.8],[2.82,.07,1.42],[2.19,.1,1.36],[1.74,.18,1.08]],.047,black);
      box(3.85,.23,1.35,.11,dark,-.18,.15,2.18);
      box(3.81,.16,1.32,.08,ivory,-.18,.25,2.18);
      const keyGeo=new RoundedBoxGeometry(.243,.14,.248,2,.04);
      for(let row=0;row<4;row++) for(let col=0;col<13;col++){
        if(row===3 && col>=3 && col<=9) continue;
        mesh(keyGeo,col===0&&row===0||col===12&&row===2?orange:col===0||col===12?teal:0xfff9dc,-1.86+col*.28,.37,1.74+row*.29);
      }
      box(1.92,.14,.25,.04,teal,-.18,.37,2.61);
      box(.68,.4,.99,.19,ivory,2.42,.215,2.21);
      box(.09,.075,.265,.037,orange,2.42,.408,2.07);
      const draw=()=>renderer.render(scene,camera);
      const resize=()=>{
        const w=el.clientWidth,h=el.clientHeight;
        if(!w||!h)return;
        const size=Math.max(3.09,3.84*h/w);
        camera.top=size;camera.bottom=-size;camera.right=size*w/h;camera.left=-camera.right;
        camera.updateProjectionMatrix();renderer.setSize(w,h);draw();
      };
      const observer=new ResizeObserver(resize);
      observer.observe(el);
      const reduced=matchMedia("(prefers-reduced-motion: reduce)");
      function move(e:PointerEvent){
        if(reduced.matches || e.pointerType==="touch")return;
        const rect=el.getBoundingClientRect();
        model.rotation.y=((e.clientX-rect.left)/rect.width-.5)*.62;
        draw();
      }
      function reset(){model.rotation.y=0;draw();}
      el.addEventListener("pointermove",move);
      el.addEventListener("pointerleave",reset);
      resize();el.append(renderer.domElement);
      cleanup=()=>{
        observer.disconnect();el.removeEventListener("pointermove",move);el.removeEventListener("pointerleave",reset);
        scene.traverse(obj=>{if(obj instanceof T.Mesh){obj.geometry.dispose();obj.material.dispose();}});
        light.shadow.dispose();renderer.dispose();renderer.domElement.remove();
      };
    }
    mount().catch(()=>{}); // The pre-rendered version remains visible without WebGL.
    return ()=>{disposed=true;cleanup();};
  },[]);
  return <div className="tutor-model" ref={host} aria-hidden="true"/>;
}
