import * as THREE from "three";
import { AIR } from "./light";

// How scripts/drag_scenery/sky.cjs lays out the picture, in degrees above the horizon.
const [BOTTOM, BEND] = [-5, 1.7];

/** The sunset all round, with the sun itself on top of the photograph. `low` is how far to press down the mountains away from the sun. */
export function makeSky(map: THREE.Texture, low = 0) {
  const material = new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, disc: { value: 1 }, fogDensity: { value: 0 } },
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: "varying vec3 way; void main(){way=position; gl_Position=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position.z=gl_Position.w*.999999;}",
    fragmentShader: `
      uniform sampler2D map; uniform float disc,fogDensity; varying vec3 way;
      ${AIR}
      void main(){
        vec3 d=normalize(way);
        float up=degrees(asin(clamp(d.y,-1.,1.)));
        ${low ? `float aside=1.-smoothstep(.25,.8,dot(normalize(d.xz+1e-5),normalize(SUNWAY.xz)));
        up=mix(up,up<6.?up*1.95:11.7+(up-6.)*.9321,aside*${low.toFixed(2)});` : ""}
        float v=pow(clamp((up-(${BOTTOM.toFixed(1)}))/${(90 - BOTTOM).toFixed(1)},0.,1.),${(1 / BEND).toFixed(5)});
        // Across the seam behind the strip the slope of u must not jump.
        float u=atan(d.x,-d.z)/6.2831853+.5, w=fract(u+.5)-.5;
        vec2 gx=vec2(abs(dFdx(u))<abs(dFdx(w))?dFdx(u):dFdx(w),dFdx(v)), gy=vec2(abs(dFdy(u))<abs(dFdy(w))?dFdy(u):dFdy(w),dFdy(v));
        vec4 s=textureGrad(map,vec2(u,v),gx,gy);
        float rock=clamp((1.-s.a)*2.,0.,1.);
        vec3 c=s.rgb;
        float light=dot(c,vec3(.3,.59,.11)), toSun=max(dot(d,SUNWAY),0.);
        // Bright cloud was cut off by the camera; give it its strength back.
        c*=1.+(1.6*pow(light,3.)+1.1*pow(toSun,24.)*light)*(1.-rock);
        float thin=smoothstep(.25,.8,light);
        vec3 gold=vec3(1.,.66,.32);
        c+=gold*(.30*pow(toSun,40.)+.85*pow(toSun,420.))*(1.-rock)*mix(.6,1.1,thin);
        c+=vec3(1.,.83,.58)*disc*26.*smoothstep(.99990,.99997,toSun)*(1.-rock);
        c+=vec3(1.,.80,.52)*disc*3.*pow(toSun,9000.)*(1.-rock);
        // Distant slopes stand in the same haze as the ground.
        float far=rock*(.20+.34*pow(toSun,6.))*smoothstep(11.,1.,up)+(1.-smoothstep(-1.,2.2,up))*.55${low ? "+rock*.22" : ""};
        c=mix(c,haze(d),clamp(far,0.,1.));
        gl_FragColor=vec4(c,1.);
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 32), material);
  dome.renderOrder = -2;
  dome.frustumCulled = false;
  return { dome, material };
}
