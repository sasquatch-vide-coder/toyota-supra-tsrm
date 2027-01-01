import * as THREE from "three";
import { AIR, now } from "./light";

// How scripts/drag_scenery/sky.cjs lays out the picture, in degrees above the horizon.
const [BOTTOM, BEND] = [-5, 1.7];

// A night with stars and the glow of a town beyond the hills, and a low lid of cloud: both keep the hills of the photograph.
const OTHERS = {
  night: `
    c=mix(vec3(.020,.022,.036),vec3(.0035,.005,.014),smoothstep(0.,.55,d.y));
    c+=vec3(.085,.050,.024)*exp(-max(d.y,0.)*9.)*(.35+.65*smoothstep(-.3,1.,dot(normalize(d.xz+1e-5),normalize(vec2(.5,-1.)))));
    vec3 cell=floor(d*170.), at=fract(d*170.)-.5;
    vec3 luck=fract(sin(vec3(dot(cell,vec3(127.1,311.7,74.7)),dot(cell,vec3(269.5,183.3,246.1)),dot(cell,vec3(113.5,271.9,124.6))))*43758.5);
    float star=step(.965,luck.x)*smoothstep(.16,.02,length(at-(luck.yzx-.5)*.5))*(.15+luck.y*luck.y*luck.y*2.2)*smoothstep(.02,.3,d.y);
    c+=mix(vec3(1.,.82,.65),vec3(.72,.85,1.),luck.z)*star*disc;
    c=mix(c,vec3(.0045,.006,.010),rock);`,
  rain: `
    vec2 q=d.xz/(max(d.y,0.)+.22);
    float a=0., part=.5; for(int i=0;i<5;i++){ vec2 k=floor(q), f=fract(q); f=f*f*(3.-2.*f);
      vec4 h=fract(sin(vec4(dot(k,vec2(127.1,311.7)),dot(k+vec2(1.,0.),vec2(127.1,311.7)),dot(k+vec2(0.,1.),vec2(127.1,311.7)),dot(k+1.,vec2(127.1,311.7))))*43758.5);
      a+=part*mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y); q=q*2.03+7.; part*=.5; }
    c=mix(vec3(.44,.47,.51),vec3(.30,.325,.37),smoothstep(.0,.7,d.y))*(.62+.75*a);
    c=mix(c,vec3(.095,.11,.10),rock);
    c=mix(c,haze(d),clamp(rock*.62+smoothstep(.16,-.01,d.y)*.75,0.,1.));`,
};

/** The sunset all round, with the sun itself on top of the photograph. `low` is how far to press down the mountains away from the sun. */
export function makeSky(map: THREE.Texture, low = 0) {
  const { mood } = now();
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
        ${mood !== "evening" ? OTHERS[mood] + " gl_FragColor=vec4(c,1.); return;" : ""}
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
