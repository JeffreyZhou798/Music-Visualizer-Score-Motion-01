import * as THREE from 'three';

export const FOCUS_REGIONS=8;

/** Screen-space ellipse sized from world units, independent of frame ratio. */
const projected=new THREE.Vector3(),view=new THREE.Vector3();
export function focusRegion(camera:THREE.PerspectiveCamera,point:THREE.Vector3,radius:number,target=new THREE.Vector4()) {
  projected.copy(point).project(camera);
  view.copy(point).applyMatrix4(camera.matrixWorldInverse);
  const ry=radius/(2*Math.max(.05,-view.z)*Math.tan(THREE.MathUtils.degToRad(camera.fov/2)));
  return target.set(projected.x*.5+.5,projected.y*.5+.5,ry/camera.aspect,ry);
}

export const focusProtectionGLSL=`
  uniform vec4 clearRegions[${FOCUS_REGIONS}];
  float protectedFocus(vec2 uv){
    float amount=0.0;
    for(int i=0;i<${FOCUS_REGIONS};i++){
      vec4 region=clearRegions[i];
      if(region.z>0.0&&region.w>0.0){
        float distanceToCenter=length((uv-region.xy)/region.zw);
        amount=max(amount,1.0-smoothstep(1.0,1.8,distanceToCenter));
      }
    }
    return amount;
  }
`;

export function protectFocusShader(shader:string) {
  const blur='vec2 dofblur = vec2 ( clamp( factor * aperture, -maxblur, maxblur ) );';
  if(!shader.includes(blur)||!shader.includes('uniform float aspect;'))throw new Error('Unsupported depth-of-field shader');
  return shader.replace('uniform float aspect;',`uniform float aspect;\n${focusProtectionGLSL}`)
    .replace(blur,`${blur}
      dofblur *= 1.0-protectedFocus(vUv);
      if(abs(dofblur.x)<0.000001){gl_FragColor=vec4(texture2D(tColor,vUv).rgb,1.0);return;}`);
}
