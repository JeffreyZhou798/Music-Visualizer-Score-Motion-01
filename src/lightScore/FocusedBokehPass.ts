import {HalfFloatType, NoBlending, ShaderMaterial, Vector2, Vector4, WebGLRenderTarget} from 'three';
import type {Camera, Scene, WebGLRenderer} from 'three';
import {BokehPass} from 'three/addons/postprocessing/BokehPass.js';
import type {BokehPassParameters} from 'three/addons/postprocessing/BokehPass.js';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {FOCUS_REGIONS,focusProtectionGLSL} from './focus';

/** Blur needs fewer pixels than the sharp score and balls, which stay at output resolution. */
export class FocusedBokehPass extends BokehPass {
  private blurred=new WebGLRenderTarget(1,1,{type:HalfFloatType,depthBuffer:false});
  private composite:ShaderMaterial;
  private quad:FullScreenQuad;
  private scaled=false;
  readonly clearRegions=Array.from({length:FOCUS_REGIONS},()=>new Vector4());

  constructor(scene:Scene,camera:Camera,params:BokehPassParameters){
    super(scene,camera,params);
    const uniforms=this.uniforms as Record<string,{value:unknown}>;
    uniforms.clearRegions={value:this.clearRegions};
    this.composite=new ShaderMaterial({
      depthTest:false,depthWrite:false,blending:NoBlending,
      uniforms:{...uniforms,tSharp:{value:null},tBlurred:{value:this.blurred.texture},outputSize:{value:new Vector2(1,1)}},
      vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader:`
        #include <packing>
        varying vec2 vUv;
        uniform sampler2D tSharp,tBlurred,tDepth;
        uniform float focus,aperture,maxblur,nearClip,farClip;
        uniform vec2 outputSize;
        ${focusProtectionGLSL}
        void main(){
          float viewZ=perspectiveDepthToViewZ(unpackRGBAToDepth(texture2D(tDepth,vUv)),nearClip,farClip);
          float blur=abs(clamp((focus+viewZ)*aperture,-maxblur,maxblur));
          float sharp=max(protectedFocus(vUv),1.0-smoothstep(0.25,1.5,blur*outputSize.x));
          gl_FragColor=vec4(mix(texture2D(tBlurred,vUv).rgb,texture2D(tSharp,vUv).rgb,sharp),1.0);
        }`,
    });
    this.quad=new FullScreenQuad(this.composite);
  }

  override setSize(width:number,height:number){
    const scale=Math.min(1,1080/height);
    this.scaled=scale<1;
    const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
    super.setSize(w,h);
    this.blurred.setSize(w,h);
    this.composite.uniforms.outputSize.value.set(width,height);
  }

  override render(renderer:WebGLRenderer,writeBuffer:WebGLRenderTarget,readBuffer:WebGLRenderTarget,deltaTime:number,maskActive:boolean){
    if(!this.scaled){super.render(renderer,writeBuffer,readBuffer,deltaTime,maskActive);return;}
    const toScreen=this.renderToScreen;
    this.renderToScreen=false;
    try{super.render(renderer,this.blurred,readBuffer,deltaTime,maskActive);}
    finally{this.renderToScreen=toScreen;}
    this.composite.uniforms.tSharp.value=readBuffer.texture;
    renderer.setRenderTarget(toScreen?null:writeBuffer);
    this.quad.render(renderer);
  }

  override dispose(){super.dispose();this.blurred.dispose();this.composite.dispose();this.quad.dispose();}
}
