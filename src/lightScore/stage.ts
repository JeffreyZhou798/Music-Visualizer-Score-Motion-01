import * as THREE from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {ShaderPass} from 'three/addons/postprocessing/ShaderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {FocusedBokehPass} from './FocusedBokehPass';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {groupLandings, performanceAt, SCORE_SCALE} from './performance';
import {FOCUS_REGIONS,focusRegion,protectFocusShader} from './focus.ts';
import {landingAfter,landingTimeForFrame} from './timeline';
import {normalizeLongBounceSpeed,normalizeLineTransition,normalizeLineMotion,lightMotionParameters} from './settings';
import {createPortalCamera,lineEntries,lineViewAt,transferAcrossLine,gentleGuideX} from './lineTransition';
import {cameraAngleOffset, normalizeRotation} from './cameraAngles';
import {paperAppearance, paperLayout} from './paperAppearance';
import {createImageBackground} from './imageBackground';
import {createFrameResize} from '../frameResize';
import type {Activation, ScoreProject,LightLineTransition} from '../types';

const hash = (n: number) => {const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x);};
const clamp = THREE.MathUtils.clamp;
export const BALL_RADIUS = 0.105;
export const BALL_CLEARANCE = 0.004;
const BALL_SCALE = BALL_RADIUS / 0.17;
export const ballCenterY = (state:Pick<ReturnType<typeof performanceAt>,'position'>,radius=BALL_RADIUS) =>
  radius + BALL_CLEARANCE + Math.max(0, state.position[1] - 0.097);

export function fitCamera(camera:THREE.PerspectiveCamera, width:number, height:number) {
  if(width<=0||height<=0)return;
  camera.aspect=width/height;
  camera.updateProjectionMatrix();
}

function radialTexture(star = false) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.1, 'rgba(255,255,255,.75)');
  g.addColorStop(.35, 'rgba(255,255,255,.19)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  if (star) {
    ctx.fillStyle = 'white'; ctx.beginPath();
    ctx.moveTo(64, 5); ctx.quadraticCurveTo(69, 58, 123, 64);
    ctx.quadraticCurveTo(69, 70, 64, 123); ctx.quadraticCurveTo(59, 70, 5, 64);
    ctx.quadraticCurveTo(59, 58, 64, 5); ctx.fill();
  }
  return new THREE.CanvasTexture(canvas);
}

async function paperTextures(project: ScoreProject, renderer: THREE.WebGLRenderer) {
  const documentSvg = new DOMParser().parseFromString(project.svg, 'image/svg+xml');
  documentSvg.querySelectorAll('rect').forEach(rect => {
    if (rect.parentElement?.tagName.toLowerCase() === 'svg') rect.remove();
  });
  const image = new Image();
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(documentSvg)], {type:'image/svg+xml'}));
  await new Promise<void>((resolve, reject) => {image.onload=()=>resolve(); image.onerror=()=>reject(new Error('谱面图像读取失败')); image.src=url;});
  URL.revokeObjectURL(url);
  // Measure all visible SVG content, including lyrics and directions, rather than
  // using note attacks alone. Keep musical coordinates unchanged when trimming.
  const host=document.createElement('div');
  host.style.cssText='position:fixed;left:-30000px;top:0;visibility:hidden;pointer-events:none';
  const svg=document.importNode(documentSvg.documentElement,true) as unknown as SVGSVGElement;
  host.appendChild(svg);document.body.appendChild(host);
  let left=0,right=project.width;
  try {
    const bounds=svg.getBBox(),view=svg.viewBox.baseVal;
    if(bounds.width>0&&view.width>0){
      left=Math.max(0,(bounds.x-view.x)*project.width/view.width);
      right=Math.min(project.width,(bounds.x+bounds.width-view.x)*project.width/view.width);
    }
  } finally {host.remove();}
  const layout=paperLayout(project.width,project.height,left,right);
  const scale = Math.min(3, 8192 / Math.max(layout.width, layout.height));
  const canvas = document.createElement('canvas'); canvas.width=Math.ceil(layout.width*scale); canvas.height=Math.ceil(layout.height*scale);
  const ctx=canvas.getContext('2d')!;
  const ink=document.createElement('canvas'); ink.width=Math.ceil((layout.right-layout.left)*scale); ink.height=Math.ceil(project.height*scale);
  const inkCtx=ink.getContext('2d')!;
  inkCtx.drawImage(image,-layout.left*scale,0,project.width*scale,project.height*scale);
  inkCtx.globalCompositeOperation='source-in';inkCtx.fillStyle='#120f18';inkCtx.fillRect(0,0,ink.width,ink.height);
  const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=Math.min(16,renderer.capabilities.getMaxAnisotropy());
  let currentColor='';
  const setColor=(value:string)=>{
    const color=paperAppearance(value).paper;
    if(color===currentColor)return;
    currentColor=color;
    ctx.fillStyle=color;ctx.fillRect(0,0,canvas.width,canvas.height);
    const grain=ctx.getImageData(0,0,canvas.width,canvas.height);
    for(let i=0;i<grain.data.length;i+=4){const g=(hash(i*.031)-.5)*9;grain.data[i]+=g;grain.data[i+1]+=g;grain.data[i+2]+=g;}
    ctx.putImageData(grain,0,0);
    ctx.drawImage(ink,layout.margin*scale,0);map.needsUpdate=true;
  };
  setColor('lavender');
  const noise=document.createElement('canvas');noise.width=noise.height=512;const nctx=noise.getContext('2d')!;const pixels=nctx.createImageData(512,512);
  for(let i=0;i<pixels.data.length;i+=4){pixels.data[i]=128+(hash(i)-.5)*30;pixels.data[i+1]=128+(hash(i+15)-.5)*30;pixels.data[i+2]=254;pixels.data[i+3]=255;}
  nctx.putImageData(pixels,0,0);const normal=new THREE.CanvasTexture(noise);normal.wrapS=normal.wrapT=THREE.RepeatWrapping;normal.repeat.set(project.width/150,project.height/150);
  return {map,normal,layout,setColor};
}

function createStarField(max: number, texture: THREE.Texture) {
  const positions=new Float32Array(max*3), colors=new Float32Array(max*3), sizes=new Float32Array(max);
  positions.fill(-1000);
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));geometry.setAttribute('aColor',new THREE.BufferAttribute(colors,3));geometry.setAttribute('aSize',new THREE.BufferAttribute(sizes,1));
  const material=new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false,
    uniforms:{map:{value:texture},pixelScale:{value:800}},
    vertexShader:`attribute vec3 aColor;attribute float aSize;varying vec3 vColor;uniform float pixelScale;void main(){vColor=aColor;vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;gl_PointSize=clamp(aSize*pixelScale/max(0.2,-mv.z),1.,100.);}`,
    fragmentShader:`uniform sampler2D map;varying vec3 vColor;void main(){vec4 tex=texture2D(map,gl_PointCoord);if(tex.a<0.003)discard;gl_FragColor=vec4(vColor,tex.a);}`});
  const points=new THREE.Points(geometry,material);points.frustumCulled=false;
  let count=0;
  return {points,material,reset(){count=0;},add(x:number,y:number,z:number,color:THREE.Color,size:number,power:number){if(count>=max)return;const offset=count*3;positions[offset]=x;positions[offset+1]=y;positions[offset+2]=z;colors[offset]=color.r*power;colors[offset+1]=color.g*power;colors[offset+2]=color.b*power;sizes[count]=size;count++;},flush(){geometry.setDrawRange(0,count);geometry.attributes.position.needsUpdate=true;geometry.attributes.aColor.needsUpdate=true;geometry.attributes.aSize.needsUpdate=true;}};
}

export function makeBall(color: THREE.Color, glow: THREE.Texture, star: THREE.Texture, environment:THREE.Texture) {
  const group=new THREE.Group();
  group.scale.setScalar(BALL_SCALE);
  const glass=new THREE.MeshPhysicalMaterial({color:color.clone().lerp(new THREE.Color('white'),.2),metalness:0,roughness:.045,transmission:.94,thickness:.18*BALL_SCALE,ior:1.28,transparent:true,depthWrite:false,clearcoat:1,clearcoatRoughness:.03,envMap:environment,envMapIntensity:.7,attenuationColor:color,attenuationDistance:1.2});
  const shell=new THREE.Mesh(new THREE.SphereGeometry(.17,48,32),glass);group.add(shell);
  const core=new THREE.Sprite(new THREE.SpriteMaterial({map:glow,color:color.clone().multiplyScalar(4),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false}));core.scale.setScalar(.17);group.add(core);
  const heart=new THREE.Sprite(new THREE.SpriteMaterial({map:star,color:color.clone().lerp(new THREE.Color('white'),.65).multiplyScalar(3),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false}));heart.scale.setScalar(.16);group.add(heart);
  const halo=new THREE.Sprite(new THREE.SpriteMaterial({map:glow,color:color.clone().multiplyScalar(1.5),transparent:true,opacity:.3,depthWrite:false,blending:THREE.AdditiveBlending,toneMapped:false}));halo.scale.setScalar(.65);group.add(halo);
  const rim=new THREE.Mesh(new THREE.SphereGeometry(.172,40,28),new THREE.ShaderMaterial({transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,uniforms:{tint:{value:color.clone().multiplyScalar(2)},alpha:{value:1}},vertexShader:`varying vec3 n;varying vec3 v;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);n=normalize(normalMatrix*normal);v=normalize(-mv.xyz);gl_Position=projectionMatrix*mv;}`,fragmentShader:`varying vec3 n;varying vec3 v;uniform vec3 tint;uniform float alpha;void main(){float rim=pow(1.-max(dot(normalize(n),normalize(v)),0.),3.5);gl_FragColor=vec4(tint,rim*.6*alpha);}`}));group.add(rim);
  const dust=new THREE.Group();for(let i=0;i<4;i++){const p=new THREE.Sprite(new THREE.SpriteMaterial({map:star,color:color.clone().lerp(new THREE.Color('white'),.7).multiplyScalar(2),transparent:true,depthWrite:false,blending:THREE.AdditiveBlending}));p.position.set((hash(i+3)-.5)*.2,(hash(i+50)-.5)*.2,(hash(i+90)-.5)*.2);p.scale.setScalar(.016+hash(i)*.02);dust.add(p);}group.add(dust);
  const light=new THREE.PointLight(color,2.8,3,1.6);group.add(light);
  const setColor=(next:THREE.Color)=>{
    glass.color.copy(next).lerp(new THREE.Color('white'),.2);glass.attenuationColor.copy(next);
    core.material.color.copy(next).multiplyScalar(4);
    heart.material.color.copy(next).lerp(new THREE.Color('white'),.65).multiplyScalar(3);
    halo.material.color.copy(next).multiplyScalar(1.5);
    rim.material.uniforms.tint.value.copy(next).multiplyScalar(2);
    dust.children.forEach(p=>(p as THREE.Sprite).material.color.copy(next).lerp(new THREE.Color('white'),.7).multiplyScalar(2));
    light.color.copy(next);
  };
  const setSize=(radius:number)=>{group.scale.setScalar(radius/.17);glass.thickness=.18*radius/.17;};
  const setOpacity=(opacity:number)=>{
    glass.opacity=opacity;core.material.opacity=opacity;heart.material.opacity=opacity;
    rim.material.uniforms.alpha.value=opacity;
    dust.children.forEach(object=>(object as THREE.Sprite).material.opacity=opacity);
  };
  return {group,light,heart,dust,halo,setColor,setSize,setOpacity,depthExcluded:[core,heart,halo,rim,dust]};
}

type StageOptions = {outputSize?: () => {width:number;height:number;pixelRatio:number}|null};
export async function createStage(holder:HTMLElement, project:ScoreProject, options:StageOptions={}) {
  const colorViolet=new THREE.Color('#9f60ff'),colorPink=new THREE.Color('#ff92d5');
  let ballRadius=BALL_RADIUS;
  const centerY=(state:ReturnType<typeof performanceAt>)=>ballCenterY(state,ballRadius);
  const scene=new THREE.Scene();scene.background=new THREE.Color('#17111f');scene.fog=new THREE.FogExp2('#21172c',.026);
  const camera=new THREE.PerspectiveCamera(37,1,.05,160);
  const renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true,powerPreference:'high-performance'});renderer.transmissionResolutionScale=.5;renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.65));renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.02;renderer.outputColorSpace=THREE.SRGBColorSpace;
  holder.prepend(renderer.domElement);
  const pmrem=new THREE.PMREMGenerator(renderer);const room=new RoomEnvironment();const envTarget=pmrem.fromScene(room,.04);room.dispose();pmrem.dispose();
  const ambient=new THREE.AmbientLight('#a89bbf',.29);scene.add(ambient);const key=new THREE.DirectionalLight('#e7d4ec',.72);key.position.set(-4,10,-3);scene.add(key);
  const fill=new THREE.DirectionalLight('#a67bcc',.3);fill.position.set(6,3,4);scene.add(fill);
  const textures=await paperTextures(project,renderer);
  const paper=new THREE.Mesh(new THREE.PlaneGeometry(textures.layout.width*SCORE_SCALE,textures.layout.height*SCORE_SCALE),new THREE.MeshStandardMaterial({map:textures.map,normalMap:textures.normal,normalScale:new THREE.Vector2(.16,.16),roughness:.68,metalness:.025,side:THREE.DoubleSide}));paper.rotation.x=-Math.PI/2;paper.position.set(textures.layout.centerX*SCORE_SCALE,0,textures.layout.height*SCORE_SCALE/2);scene.add(paper);
  // A subtle solid edge and a dark table make the score read as a physical sheet.
  const base=new THREE.Mesh(new THREE.BoxGeometry(textures.layout.width*SCORE_SCALE,.025,textures.layout.height*SCORE_SCALE),new THREE.MeshStandardMaterial({color:'#8a7b94',roughness:.85}));base.position.copy(paper.position);base.position.y=-.018;scene.add(base);
  const table=new THREE.Mesh(new THREE.PlaneGeometry(500,500),new THREE.MeshStandardMaterial({color:'#201729',roughness:.9}));table.rotation.x=-Math.PI/2;table.position.y=-.05;scene.add(table);
  const imageBackground=createImageBackground(scene, table);
  const glow=radialTexture(),star=radialTexture(true);
  const field=createStarField(2200,star),haze=createStarField(220,glow);scene.add(field.points,haze.points);
  const depthExcluded:THREE.Object3D[]=[field.points,haze.points];
  const staffs=[...new Set(project.events.map(e=>e.staff))].sort((a,b)=>a-b);
  const systems=new Map<number,{center:number;span:number}>();
  for(const system of new Set(project.events.map(e=>e.system))) {
    const ys=project.events.filter(e=>e.system===system).map(e=>e.y);
    const low=Math.min(...ys),high=Math.max(...ys);
    systems.set(system,{center:(low+high)/2*SCORE_SCALE,span:(high-low)*SCORE_SCALE});
  }
  const entries=lineEntries(project.events);
  const performers=staffs.map((staff,i)=>{const color=(i===0?colorViolet:colorPink).clone();const ball=makeBall(color,glow,star,envTarget.texture);scene.add(ball.group);depthExcluded.push(...ball.depthExcluded);
    const pool=new THREE.Mesh(new THREE.PlaneGeometry(2.6,2.6),new THREE.MeshBasicMaterial({map:glow,color:color.clone().multiplyScalar(1.2),transparent:true,opacity:.33,depthWrite:false,blending:THREE.AdditiveBlending}));pool.rotation.x=-Math.PI/2;scene.add(pool);depthExcluded.push(pool);
    const contact=new THREE.Mesh(new THREE.PlaneGeometry(.6,.6),new THREE.MeshBasicMaterial({map:glow,color:'#140e21',transparent:true,opacity:.62,depthWrite:false}));contact.rotation.x=-Math.PI/2;scene.add(contact);depthExcluded.push(contact);
    return {staff,color,ball,pool,contact,landings:groupLandings(project.events,staff,project.bassStaffs?.includes(staff)??staff===2)};
  });
  const rings=Array.from({length:72},()=>{const material=new THREE.MeshBasicMaterial({color:'white',transparent:true,opacity:0,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false,side:THREE.DoubleSide});const ring=new THREE.Mesh(new THREE.RingGeometry(.215,.237,64),material);ring.rotation.x=-Math.PI/2;scene.add(ring);depthExcluded.push(ring);return ring;});
  const composer=new EffectComposer(renderer);composer.addPass(new RenderPass(scene,camera));
  const dof=new FocusedBokehPass(scene,camera,{focus:10,aperture:.0065,maxblur:.011});
  const clearRegions=dof.clearRegions;
  dof.materialBokeh.fragmentShader=protectFocusShader(dof.materialBokeh.fragmentShader);
  const depthVisibility=new Uint8Array(depthExcluded.length);
  const dofRender=dof.render.bind(dof);dof.render=(...args:Parameters<typeof dof.render>)=>{
    depthExcluded.forEach((object,index)=>{depthVisibility[index]=Number(object.visible);object.visible=false;});
    try{dofRender(...args);}finally{depthExcluded.forEach((object,index)=>{object.visible=!!depthVisibility[index];});}
  };composer.addPass(dof);
  const bloom=new UnrealBloomPass(new THREE.Vector2(600,800),.62,.48,1.6);composer.addPass(bloom);
  const grade=new ShaderPass({uniforms:{tDiffuse:{value:null}},vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,fragmentShader:`uniform sampler2D tDiffuse;varying vec2 vUv;void main(){vec3 col=texture2D(tDiffuse,vUv).rgb;vec2 q=vUv-.5;float vignette=1.-.55*dot(q*vec2(1.15,.85),q*vec2(1.15,.85));col*=vignette;float grain=fract(sin(dot(vUv,vec2(12.9898,78.233)))*43758.5453)-.5;col+=grain*.002;gl_FragColor=vec4(col,1.);}`});composer.addPass(grade);composer.addPass(new OutputPass());
  let strength=.65, motionStrength=.55, longBounceSpeed=100, cameraDistance=1, cx=0,cz=0,lastTime=-1;
  let angleOffset=cameraAngleOffset(),cameraRotation=normalizeRotation()*Math.PI/180;
  let lineMode:LightLineTransition='gentle-flight',lineAmount=.4,forceCameraSnap=false,framedDistance=0;
  const portalCamera=createPortalCamera();
  const motionAt=(landings:Activation[], time:number)=>{
    const dynamics=lightMotionParameters(motionStrength);
    return performanceAt(landings,time,'elastic',dynamics.height,dynamics.response,'cinematic',longBounceSpeed/100,lineAmount);
  };
  const frameResize=createFrameResize(({width,height,pixelRatio})=>{
    const ratioChanged=renderer.getPixelRatio()!==pixelRatio;
    renderer.setDrawingBufferSize(width,height,pixelRatio);
    if(ratioChanged)composer.setPixelRatio(pixelRatio);
    composer.setSize(width,height);fitCamera(camera,width,height);
    renderer.domElement.style.objectFit=options.outputSize?.()?'contain':'';
    field.material.uniforms.pixelScale.value=height*pixelRatio;haze.material.uniforms.pixelScale.value=height*pixelRatio;
  });
  const resize=()=>{
    // Measure the displayed canvas, including intermediate aspect-ratio sizes.
    // The camera and render target must use the same shape that is on screen.
    const fixed=options.outputSize?.();
    const bounds=fixed??holder.getBoundingClientRect();
    frameResize.request({width:bounds.width,height:bounds.height,pixelRatio:fixed?.pixelRatio??Math.min(window.devicePixelRatio||1,1.65)});
  };
  const observer=new ResizeObserver(resize);observer.observe(holder);resize();
  const focus=new THREE.Vector3(),forward=new THREE.Vector3(),scratch=new THREE.Vector3();

  function render(time:number, snap=false,frameSeconds=0) {
    resize();
    frameResize.flush();
    imageBackground.resize(camera.aspect);
    field.reset();haze.reset();let ringCount=0;
    snap ||= forceCameraSnap;forceCameraSnap=false;
    const rowView=lineViewAt(entries,time);
    const sampledTimes=performers.map(p=>landingTimeForFrame(p.landings,time,snap?0:frameSeconds));
    const rawStates=performers.map((p,index)=>motionAt(p.landings,sampledTimes[index]));
    const states=rawStates.map((state,index)=>lineMode==='portal-transfer'?transferAcrossLine(state,sampledTimes[index],lineViewAt(entries,sampledTimes[index]).system):{...state,lineTransfer:false,displaySystem:state.to.system});
    let low=0,high=project.events.length;
    while(low<high){const mid=(low+high)>>>1;if(project.events[mid].time<=time+.01)low=mid+1;else high=mid;}
    const latest=project.events[Math.max(0,low-1)];
    const cameraRow=lineMode==='portal-transfer'?rowView.system:latest.system;
    const currentSystem=systems.get(cameraRow)!;
    const portalMoving=lineMode==='portal-transfer'&&rowView.moving;
    const dt=lastTime<0?0:time-lastTime;
    const reset=snap||dt<0||dt>1||lastTime<0;
    const portrait=camera.aspect<1;
    const span=portalMoving?THREE.MathUtils.lerp(systems.get(rowView.fromSystem)!.span,systems.get(rowView.toSystem)!.span,rowView.progress):currentSystem.span;
    const baseDistance=Math.max(portrait?.77:.8,span/(portrait?6.2:5.6))*cameraDistance;
    const portalPose=portalCamera.update({view:portalMoving?rowView:null,
      pose:{x:cx,z:cz,distance:reset||framedDistance<=0?baseDistance:framedDistance},
      fromZ:systems.get(rowView.fromSystem)!.center,toZ:systems.get(rowView.toSystem)!.center,cameraDistance,reset});
    const visibleStates=states.filter(state=>state.opacity>.01);
    // Old rows that are resting must not keep pulling the camera backwards.
    const followedStates=visibleStates.filter(state=>lineMode==='portal-transfer'?state.displaySystem===cameraRow:state.to.system===cameraRow||(state.departing&&state.pathFrom.system===cameraRow));
    const fallbackX=cameraRow===latest.system?latest.x*SCORE_SCALE:rowView.firstX;
    const targetX=portalPose?portalPose.x:followedStates.length?followedStates.reduce((sum,state)=>sum+(lineMode==='portal-transfer'?state.position[0]:gentleGuideX(state,lineAmount)),0)/followedStates.length:fallbackX;
    const targetZ=portalPose?portalPose.z:lineMode==='portal-transfer'||!followedStates.length?currentSystem.center:followedStates.reduce((sum,state)=>{
      const from=systems.get(state.pathFrom.system)!,to=systems.get(state.to.system)!;
      return sum+(state.departing&&state.pathFrom.system!==state.to.system
        ? THREE.MathUtils.lerp(from.center,to.center,THREE.MathUtils.smoothstep(state.u,0,1)):to.center);
    },0)/followedStates.length;
    const turn=lineMode==='portal-transfer'?0:followedStates.reduce((amount,state)=>Math.max(amount,state.departing&&state.pathFrom.system!==state.to.system?Math.sin(state.u*Math.PI):0),0);
    const ease=reset?1:1-Math.exp(-dt*(lineMode==='portal-transfer'?7:turn>0?1.6:2.2));
    cx=portalPose?targetX:THREE.MathUtils.lerp(cx,targetX,ease);
    cz=portalPose?targetZ:THREE.MathUtils.lerp(cz,targetZ,ease);lastTime=time;
    let distance=baseDistance*(1+turn*.035*lineAmount);
    focus.set(cx+.1,0,cz-.13);
    const frameStates=followedStates.length?followedStates:visibleStates.filter(state=>state.to.system===cameraRow);
    for(let attempt=0;attempt<(portalMoving?0:3);attempt++){
      camera.position.set(cx+angleOffset.x*distance,angleOffset.y*distance,cz+angleOffset.z*distance);camera.lookAt(focus);camera.rotateZ(-cameraRotation);camera.updateMatrixWorld(true);
      const overflow=frameStates.reduce((amount,state)=>{
        const projected=scratch.set(state.position[0],centerY(state),state.position[2]).project(camera);
        return Math.max(amount,Math.abs(projected.x)/.8,Math.abs(projected.y)/.72);
      },1);
      if(overflow<=1||attempt===2)break;
      distance*=Math.min(overflow*1.03,5);
    }
    // Keep line turns from causing a sudden wide zoom; ease ordinary framing too.
    distance=Math.min(distance,baseDistance*(turn>0?1+.5*lineAmount:2));
    framedDistance=portalPose?portalPose.distance:(snap||dt<=0||dt>1||framedDistance<=0)?distance:THREE.MathUtils.lerp(framedDistance,distance,1-Math.exp(-dt*4));
    camera.position.set(cx+angleOffset.x*framedDistance,angleOffset.y*framedDistance,cz+angleOffset.z*framedDistance);camera.lookAt(focus);camera.rotateZ(-cameraRotation);camera.updateMatrixWorld(true);
    camera.getWorldDirection(forward);(dof.uniforms as Record<string, THREE.IUniform>).focus.value=Math.max(.1,scratch.copy(focus).sub(camera.position).dot(forward));
    clearRegions.forEach(region=>region.set(0,0,0,0));
    performers.forEach((performer,index)=>{
      const time=sampledTimes[index];
      const state=states[index],{ball,color,pool,contact,landings}=performer;
      const gesture=state.departing?Math.sin(Math.PI*state.u):0;
      const direction=Math.sign(state.to.x-state.pathFrom.x)||1;
      ball.group.visible=state.opacity>.001;ball.setOpacity(state.opacity);ball.group.position.set(state.position[0],centerY(state),state.position[2]);ball.dust.rotation.set(time*.21+gesture*.12,time*.4,time*.12+gesture*.16*direction);
      if(state.opacity>0&&index*2+1<FOCUS_REGIONS) {
        focusRegion(camera,ball.group.position,ballRadius*2.6,clearRegions[index*2]);
        focusRegion(camera,scratch.set(state.position[0],0,state.position[2]),.55,clearRegions[index*2+1]);
      }
      ball.light.intensity=(.65+strength*1.9)*(1+state.pulse*.36)*state.opacity;ball.heart.material.rotation=time*.3+gesture*.18*direction;ball.halo.material.opacity=(.08+strength*.16)*state.opacity;
      const altitude=Math.max(0,state.position[1]-.097);
      pool.position.set(state.position[0],.008,state.position[2]);pool.material.opacity=(.04+strength*.1)*state.opacity*(1+state.pulse*.35)/(1+altitude*2);
      contact.position.set(state.position[0],.006,state.position[2]);contact.scale.setScalar(1+Math.min(altitude,.8)*.8);contact.material.opacity=.45*state.opacity/(1+altitude*7);
      // Evaluate previous flight positions by musical time. Seeking produces the same trail.
      const trailDuration=clamp((state.to.time-state.pathFrom.time)*.9,.24,.62);
      for(let j=0;j<100;j++){
        const age=j/100*trailDuration,oldTime=time-age;if(oldTime<landings[0].time)continue;
        const previous=motionAt(landings,oldTime);
        const old=lineMode==='portal-transfer'?transferAcrossLine(previous,oldTime,cameraRow):{...previous,lineTransfer:false,displaySystem:previous.to.system};
        // Keep the little departure/falling tails, but never join the two portals.
        if(!old.departing||old.opacity<=.01||(lineMode==='portal-transfer'&&old.displaySystem!==state.displaySystem))continue;
        // Let the tail emerge outside the glass instead of filling its core
        // with overlapping bright particles that make the sphere look oval.
        if(Math.hypot(old.position[0]-state.position[0],centerY(old)-centerY(state),old.position[2]-state.position[2])<ballRadius*1.1)continue;
        const taper=Math.pow(1-j/100,1.3)*old.opacity,seed=j+index*251;
        const jitter=.012+(1-taper)*.045;
        field.add(old.position[0]+(hash(seed)-.5)*jitter,centerY(old)+(hash(seed+20)-.5)*jitter,old.position[2]+(hash(seed+50)-.5)*jitter,color,.038+hash(seed+3)*.062,taper*(1.8+strength*2));
        if(j%4===0)field.add(old.position[0]+(hash(seed+10)-.5)*.15,centerY(old)+(hash(seed+32)-.5)*.14,old.position[2]+(hash(seed+60)-.5)*.12,color,.018,taper*1.4);
      }
      const recentEnd=landingAfter(landings,time),recentStart=landingAfter(landings,time-2.3);
      for(let noteIndex=recentStart;noteIndex<recentEnd;noteIndex++){
        const event=landings[noteIndex];
        if(lineMode==='portal-transfer'&&event.system!==cameraRow)continue;
        const gap=landings[noteIndex+1]?landings[noteIndex+1].time-event.time:.55;
        const lifetime=clamp(gap*3.4,1.05,2.3);
        const age=time-event.time;if(age<0||age>lifetime)continue;
        const alpha=Math.pow(1-age/lifetime,1.2),x=event.x*SCORE_SCALE,z=event.y*SCORE_SCALE;
        if(ringCount<rings.length){const ring=rings[ringCount++];ring.visible=true;ring.position.set(x,.012,z);ring.scale.setScalar(1+.12*(1-Math.exp(-age*6)));ring.material.color.copy(color).multiplyScalar(1.4+strength);ring.material.opacity=alpha*.77;}
        // A small landing burst rises, opens and fades without burying the notehead.
        if(age<1.05)for(let k=0;k<10;k++){const seed=event.time*32+k*9+index*400,angle=hash(seed)*Math.PI*2,radius=age*(.12+hash(seed+2)*.19);field.add(x+Math.cos(angle)*radius,.06+age*(.1+hash(seed+7)*.3),z+Math.sin(angle)*radius,color,.018+hash(seed+5)*.045,Math.pow(1-age/1.05,1.8)*(1.3+strength));}
      }
    });
    for(;ringCount<rings.length;ringCount++)rings[ringCount].visible=false;
    // Sparse drifting lights in depth; large translucent discs stay behind the performance.
    for(let i=0;i<82;i++){const seed=i*7.3;const x=cx+(hash(seed+2)-.5)*13,y=.4+hash(seed+3)*3.7,z=cz-2.8+(hash(seed+5)-.5)*12;const rise=Math.sin(time*.12+seed)*.1;const color=i%3===0?colorPink:colorViolet;haze.add(x,y+rise,z,color,.022+hash(seed+9)**3*.42,(.025+hash(seed+12)*.12)*(1+strength));if(i%9===0)field.add(x,y+rise,z,color,.028,.8);}
    field.flush();haze.flush();composer.render();
  }
  const setSize=(radius:number)=>{ballRadius=clamp(radius,.045,.18);performers.forEach(p=>p.ball.setSize(ballRadius));};
  const setColors=(colors:Record<string,string>)=>{
    colorViolet.set(colors[staffs[0]]??'#9f60ff');colorPink.set(colors[staffs[1]]??'#ff92d5');
    performers.forEach(p=>{p.color.set(colors[p.staff]??(p.staff%2?'#9f60ff':'#ff92d5'));p.ball.setColor(p.color);p.pool.material.color.copy(p.color).multiplyScalar(1.2);});
  };
  let currentPaper='';
  const setPaperColor=(value:string)=>{
    const appearance=paperAppearance(value);
    if(appearance.paper===currentPaper)return;
    currentPaper=appearance.paper;textures.setColor(value);
    ambient.color.set(appearance.ambient);ambient.intensity=appearance.ambientStrength;
    key.color.set(appearance.key);fill.color.set(appearance.fill);
    base.material.color.set(appearance.edge);
    scene.fog!.color.set(appearance.fog);
  };
  return {setCameraAngles(elevation?:number,rotation?:number){angleOffset=cameraAngleOffset(elevation);cameraRotation=normalizeRotation(rotation)*Math.PI/180;},setPaperColor,setBackground:imageBackground.set,get backgroundRevision(){return imageBackground.revision;},render,canvas:renderer.domElement,scene,camera,project,setSize,setColors,setCameraDistance(value:number){cameraDistance=clamp(value,.6,1.8);},setDepth(on:boolean){dof.enabled=on;},setBloom(on:boolean){bloom.enabled=on;},setStrength(value:number){strength=value;bloom.strength=.3+value*.7;},setMotion(value:number){motionStrength=clamp(value,0,1);},setLineTransition(mode:LightLineTransition,amount:number){const next=normalizeLineTransition(mode),scale=normalizeLineMotion(amount)/100;if(next!==lineMode||scale!==lineAmount)forceCameraSnap=true;lineMode=next;lineAmount=scale;},setLongBounceSpeed(value:number){longBounceSpeed=normalizeLongBounceSpeed(value);},resize,dispose(){
    observer.disconnect();imageBackground.dispose();
    const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),maps=new Set<THREE.Texture>([glow,star,textures.map,textures.normal]);
    scene.traverse(object=>{const mesh=object as THREE.Mesh;if(mesh.geometry)geometries.add(mesh.geometry);if(mesh.material)(Array.isArray(mesh.material)?mesh.material:[mesh.material]).forEach(material=>materials.add(material));});
    geometries.forEach(geometry=>geometry.dispose());materials.forEach(material=>material.dispose());maps.forEach(map=>map.dispose());
    composer.passes.forEach(pass=>pass.dispose());composer.dispose();renderer.dispose();envTarget.dispose();renderer.domElement.remove();
  }};
}
