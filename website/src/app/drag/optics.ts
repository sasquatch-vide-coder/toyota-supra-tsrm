import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { now, SUN } from "./light";

// Everything between the scene and the screen. The picture is drawn with light above display white,
// then gets contact shadows, reflections in the road, motion blur, glare and film.

/** A car, as a box that moves along with the camera or past it. */
export type Mover = { now: THREE.Matrix4; before: THREE.Matrix4 };
export type Scenery = { sky: THREE.Texture; movers: Mover[]; seconds: number; air?: THREE.Scene; pale?: THREE.Scene; up?: THREE.Vector3 }; // up from the road, where it is not level

/** Pixels to draw for each of the page's, on a canvas of this size: as many as the screen has, up to 2560 x 1440. */
export const density = (w: number, h: number) => Math.min(window.devicePixelRatio, 1.85, Math.sqrt((2560 * 1440) / (w * h)));

const BOX = "vec3(1.02,1.5,2.45)"; // half a car, with room for its wheels and mirrors
const FULL = "varying vec2 vUv; void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}";
const DEPTH = `
  uniform sampler2D depth; uniform float near,far; uniform vec2 lens,pixel;
  float distanceAt(vec2 uv){ return near*far/(far-textureLod(depth,uv,0.).r*(far-near)); }
  vec3 placeAt(vec2 uv,float z){ return vec3((uv*2.-1.)*lens*z,-z); }
  float grainAt(vec2 p){ return fract(52.9829*fract(dot(p,vec2(.06711,.00584)))); }
`;

// A pass of half the size looks right between four pixels of the full picture. Which one it would get there is
// a matter of rounding, and changes from row to row: it has to choose one, and keep to that one's middle.
const CENTER = "(floor(vUv/pixel+.25)+.5)*pixel";

export function optics(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, outdoors = false, cars = 2) {
  const hdr = renderer.extensions.has("EXT_color_buffer_float");
  // DEPTH_COMPONENT24 and the HDR color attachment must be supported at
  // the same sample count. Some GPUs only multisample RGBA8.
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const counts = (format: number) =>
    Array.from(gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) as Int32Array);
  const depthSamples = counts(gl.DEPTH_COMPONENT24);
  const colorSamples = counts(hdr ? gl.RGBA16F : gl.SRGB8_ALPHA8);
  const samples = Math.max(0, ...colorSamples.filter((n) => n <= 4 && depthSamples.includes(n)));
  const kind = {
    type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
    colorSpace: hdr ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace,
  };
  const target = new THREE.WebGLRenderTarget(1, 1, { ...kind, depthTexture: new THREE.DepthTexture(1, 1), samples });
  const plain = () => new THREE.WebGLRenderTarget(1, 1, { ...kind, depthBuffer: false });
  const [shade, shadeSoft, mirror, mirrorSoft, lit, rays, raysSoft] = Array.from({ length: 7 }, plain);
  const glows = Array.from({ length: 6 }, plain);
  let over: THREE.WebGLRenderTarget | undefined; // for what is laid over the finished picture
  const size = new THREE.Vector2();

  const pixel = { value: new THREE.Vector2() },
    lens = { value: new THREE.Vector2() },
    sun = { value: new THREE.Vector4() }, // on the screen, and how much it matters
    toWorld = { value: new THREE.Matrix4() },
    up = { value: new THREE.Vector3() };
  const eye = { depth: { value: target.depthTexture }, near: { value: camera.near }, far: { value: camera.far }, lens, pixel };
  const passes: THREE.ShaderMaterial[] = [];
  const pass = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string, more: Partial<THREE.ShaderMaterialParameters> = {}) => {
    const material = new THREE.ShaderMaterial({ uniforms, vertexShader: FULL, fragmentShader: "varying vec2 vUv;\n" + fragmentShader, depthTest: false, depthWrite: false, ...more });
    passes.push(material);
    return material;
  };

  const clear = new THREE.Color();
  const lay = pass({ frame: { value: null } }, "uniform sampler2D frame; void main(){ gl_FragColor=texture2D(frame,vUv); }", { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, transparent: true });

  // How much of the space around it each point can see, close by.
  const occlude = pass(
    { ...eye },
    `${DEPTH}
    void main(){
      vec2 here=${CENTER};
      float z=distanceAt(here);
      if(z>120.){ gl_FragColor=vec4(1.,z,0.,1.); return; }
      vec3 p=placeAt(here,z);
      vec2 dx=vec2(pixel.x,0.), dy=vec2(0.,pixel.y);
      vec3 r=placeAt(here+dx,distanceAt(here+dx))-p, l=p-placeAt(here-dx,distanceAt(here-dx));
      vec3 t=placeAt(here+dy,distanceAt(here+dy))-p, b=p-placeAt(here-dy,distanceAt(here-dy));
      vec3 n=normalize(cross(abs(r.z)<abs(l.z)?r:l,abs(t.z)<abs(b.z)?t:b));
      float reach=.34+z*.012, wide=min(reach/(z*lens.y*2.),.07);
      float spin=grainAt(gl_FragCoord.xy)*6.2832, sum=0.;
      for(int i=0;i<12;i++){
        float s=(float(i)+.5)/12., a=spin+float(i)*2.39996;
        vec2 at=(floor((here+vec2(cos(a)*lens.y/lens.x,sin(a))*wide*s)/pixel)+.5)*pixel;
        vec3 v=placeAt(at,distanceAt(at))-p;
        float d=dot(v,v);
        sum+=max(0.,dot(v,n)-.004-z*.0011)/(d+.0025+z*z*.000004)*reach*max(0.,1.-d/(reach*reach));
      }
      gl_FragColor=vec4(clamp(1.-sum*.155,0.,1.),z,0.,1.);
    }`,
  );
  const calm = pass(
    { frame: { value: null }, pixel },
    `uniform sampler2D frame; uniform vec2 pixel;
    void main(){
      vec2 here=texture2D(frame,vUv).rg; float sum=here.r, all=1.;
      for(int y=-1;y<=2;y++) for(int x=-1;x<=2;x++){
        vec2 s=texture2D(frame,vUv+(vec2(x,y)-.5)*pixel*2.).rg;
        float w=1.-smoothstep(.02,.07,abs(s.g-here.g)/here.g);
        sum+=s.r*w; all+=w;
      }
      gl_FragColor=vec4(sum/all,here.g,0.,1.);
    }`,
  );
  // What the road mirrors. The ground marks how strongly with its alpha.
  const reflect = pass(
    { ...eye, frame: { value: target.texture }, sky: { value: null }, toWorld, up, plain: { value: false } },
    `${DEPTH}
    uniform sampler2D frame; uniform samplerCube sky; uniform mat4 toWorld; uniform vec3 up; uniform bool plain;
    void main(){
      vec2 here=${CENTER};
      float gloss=1.-texture2D(frame,vUv).a, z=distanceAt(here);
      gl_FragColor=vec4(0.);
      if(gloss<.012||z>260.) return;
      vec3 p=placeAt(here,z), d=reflect(normalize(p),up);
      float grain=grainAt(gl_FragCoord.xy);
      // A rough road smears its mirror image up and down.
      float still=smoothstep(.30,.60,gloss);
      d=normalize(d+up*(grain-.30)*mix(.11,.004,still));
      vec3 found=vec3(0.); float hit=0., t=.06+.10*grain, last=0.;
      for(int i=0;i<30;i++){
        vec3 q=p+d*t;
        if(plain||q.z>-.05) break;
        vec2 at=q.xy/(-q.z*lens)*.5+.5;
        if(at.x<0.||at.x>1.||at.y>1.||at.y<0.) break;
        float over=-q.z-distanceAt(at);
        if(over>0.&&over<.35+t*.3){
          float a=last,b=t;
          for(int k=0;k<4;k++){ float m=(a+b)*.5; q=p+d*m; at=q.xy/(-q.z*lens)*.5+.5; if(-q.z>distanceAt(at)) b=m; else a=m; }
          q=p+d*b; at=q.xy/(-q.z*lens)*.5+.5;
          vec4 s=textureLod(frame,at,0.);
          vec2 edge=smoothstep(vec2(0.),vec2(.07),at)*smoothstep(vec2(0.),vec2(.05),1.-at);
          found=min(s.rgb,vec3(4.)); hit=edge.x*edge.y*step(.9,s.a); break;
        }
        last=t; t*=1.26;
      }
      vec3 world=(toWorld*vec4(d,0.)).xyz;
      vec3 far_=textureLod(sky,world,mix(3.6,.6,still)).rgb;
      gl_FragColor=vec4(mix(far_,found,hit),1.);
    }`,
  );
  const smear = pass(
    { frame: { value: null }, pixel, source: { value: target.texture } },
    `uniform sampler2D frame,source; uniform vec2 pixel;
    void main(){
      float still=smoothstep(.30,.60,1.-texture2D(source,vUv).a);
      vec2 wide=mix(vec2(1.6,3.4),vec2(.7),still);
      vec4 sum=vec4(0.);
      for(int y=-3;y<=3;y++) for(int x=-1;x<=2;x++){ float w=exp(-float(y*y)*.13); sum+=texture2D(frame,vUv+vec2(float(x)-.5,float(y)+.5*float(x&1))*pixel*wide)*w; }
      gl_FragColor=sum;
    }`,
  );
  const join = pass(
    { ...eye, frame: { value: target.texture }, shade: { value: shadeSoft.texture }, mirror: { value: mirrorSoft.texture }, wet: { value: outdoors ? 1 : 0 } },
    `${DEPTH}
    uniform sampler2D frame,shade,mirror; uniform float wet;
    void main(){
      vec4 c=texture2D(frame,vUv);
      float z=distanceAt(vUv), sum=0., all=0.;
      for(int i=0;i<4;i++){
        vec2 s=texture2D(shade,vUv+(vec2(i%2,i/2)-.5)*pixel*2.).rg;
        float w=.0001+1.-smoothstep(.01,.06,abs(s.g-z)/z);
        sum+=s.r*w; all+=w;
      }
      float dark=mix(1.,sum/all,1.-smoothstep(70.,120.,z));
      vec3 color=min(c.rgb,vec3(60.))*mix(dark*dark,dark,.45+.55*clamp(max(c.r,max(c.g,c.b)),0.,1.));
      if(wet>.5&&c.a<.99){ vec4 m=texture2D(mirror,vUv); color+=m.rgb/max(m.a,.001)*(1.-c.a)*step(.001,m.a); }
      gl_FragColor=vec4(color,1.);
    }`,
  );
  const halve = pass(
    { frame: { value: null }, pixel: { value: new THREE.Vector2() }, first: { value: 0 } },
    `uniform sampler2D frame; uniform vec2 pixel; uniform float first;
    vec3 at(float x,float y){ vec3 c=texture2D(frame,vUv+vec2(x,y)*pixel).rgb; if(first>.5){ float l=max(c.r,max(c.g,c.b)); c*=smoothstep(.75,1.5,l)/(1.+l*.035); } return c; }
    void main(){
      vec3 c=at(0.,0.)*.125;
      c+=(at(-1.,-1.)+at(1.,-1.)+at(-1.,1.)+at(1.,1.))*.125;
      c+=(at(-2.,0.)+at(2.,0.)+at(0.,-2.)+at(0.,2.))*.0625;
      c+=(at(-2.,-2.)+at(2.,-2.)+at(-2.,2.)+at(2.,2.))*.03125;
      gl_FragColor=vec4(c,1.);
    }`,
  );
  const grow = pass(
    { frame: { value: null }, pixel: { value: new THREE.Vector2() }, share: { value: 1 } },
    `uniform sampler2D frame; uniform vec2 pixel; uniform float share;
    void main(){
      vec3 c=vec3(0.);
      for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++) c+=texture2D(frame,vUv+vec2(x,y)*pixel).rgb*float((2-abs(x))*(2-abs(y)));
      gl_FragColor=vec4(c/16.*share,1.);
    }`,
    { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true },
  );
  // Light that finds its way between poles, roofs and trees.
  const shafts = pass(
    { ...eye, frame: { value: lit.texture }, sun },
    `${DEPTH}
    uniform sampler2D frame; uniform vec4 sun;
    void main(){
      vec2 way=(sun.xy-vUv); float grain=grainAt(gl_FragCoord.xy); vec3 sum=vec3(0.); float fade=1.;
      vec2 step_=way*.92/26., at=vUv+step_*grain;
      for(int i=0;i<26;i++){
        vec2 q=clamp(at,0.,1.);
        vec2 d=(q-sun.xy)*vec2(lens.x/lens.y,1.);
        float open=step(.99999,texture2D(depth,q).r);
        sum+=open*exp(-dot(d,d)*26.)*fade*min(texture2D(frame,q).rgb,vec3(2.));
        fade*=.955; at+=step_;
      }
      gl_FragColor=vec4(sum/26.*sun.z,1.);
    }`,
  );
  const soften = pass(
    { frame: { value: rays.texture }, pixel: { value: new THREE.Vector2() } },
    `uniform sampler2D frame; uniform vec2 pixel;
    void main(){ vec3 c=vec3(0.); for(int y=-1;y<=2;y++) for(int x=-1;x<=2;x++) c+=texture2D(frame,vUv+(vec2(x,y)-.5)*pixel).rgb; gl_FragColor=vec4(c/16.,1.); }`,
  );
  const each = Array.from({ length: cars }, (_, i) => i);
  // Until a car is put there, a box is far below everything.
  const boxes = { value: each.map(() => new THREE.Matrix4().makeTranslation(0, 5000, 0)) },
    moved = { value: each.map(() => new THREE.Matrix4()) },
    past = { value: new THREE.Matrix4() },
    shutter = { value: 0 };
  const finish = pass(
    {
      ...eye, frame: { value: lit.texture }, glow: { value: glows[0].texture }, wide: { value: glows[4].texture }, rays: { value: raysSoft.texture },
      sun, toWorld, boxes, moved, past, shutter, seed: { value: 0 }, outside: { value: outdoors ? 1 : 0 },
    },
    `${DEPTH}
    uniform sampler2D frame,glow,wide,rays; uniform vec4 sun; uniform mat4 toWorld,past,boxes[${cars}],moved[${cars}]; uniform float shutter,seed,outside;
    varying float vSun;
    bool within(vec3 world,mat4 box){ vec3 q=(box*vec4(world,1.)).xyz-vec3(0.,.74,0.); return q.y>-.70&&all(lessThan(abs(q),${BOX})); }
    void main(){
      vec3 color;
      float grain=grainAt(gl_FragCoord.xy+seed*61.);
      if(shutter>0.){
        // Where this point was a moment ago. Cars carry their own points along.
        float raw=texture2D(depth,vUv).r, z=near*far/(far-raw*(far-near));
        vec4 world=toWorld*vec4(placeAt(vUv,min(z,900.)),1.), was=world;
        ${each.map((i) => `if(within(world.xyz,boxes[${i}])) was=moved[${i}]*world;`).join(" else ")}
        vec4 clip=past*was;
        vec2 blur=(vUv-(clip.xy/clip.w*.5+.5))*shutter;
        float long_=length(blur/pixel);
        blur*=min(1.,23./max(long_,.001));
        color=texture2D(frame,vUv).rgb;
        if(long_>.9&&clip.w>0.){
          float all=1.;
          for(int i=0;i<10;i++){
            vec2 at=vUv+blur*((float(i)+grain)/10.-.5);
            // Nothing nearer smears into what lies behind it.
            float w=smoothstep(.80,.92,distanceAt(at)/z);
            color+=min(texture2D(frame,at).rgb,vec3(8.))*w; all+=w;
          }
          color/=all;
        }
      } else color=texture2D(frame,vUv).rgb;
      vec2 off=vUv-.5;
      vec3 bloom=texture2D(glow,vUv).rgb;
      color+=bloom*mix(.055,.075,outside);
      if(outside>.5){
        // There is more lit air in front of what is far away.
        float air=1.-exp(-distanceAt(vUv)/38.);
        color+=texture2D(rays,vUv).rgb*vec3(1.,.72,.44)*air;
        // Faint ghosts and a streak of the sun in the lens.
        vec2 axis=.5-sun.xy; vec3 flare=vec3(0.);
        vec2 aspect=vec2(lens.x/lens.y,1.);
        flare+=vec3(.9,.5,.2)*smoothstep(.055,.0,abs(length((vUv-(sun.xy+axis*2.35))*aspect)-.05))*.30;
        flare+=vec3(.3,.7,.5)*smoothstep(.034,.030,length((vUv-(sun.xy+axis*1.55))*aspect))*.16;
        flare+=vec3(.8,.35,.5)*smoothstep(.020,.016,length((vUv-(sun.xy+axis*2.9))*aspect))*.20;
        vec2 s=(vUv-sun.xy)*aspect;
        flare+=vec3(1.,.62,.34)*exp(-abs(s.y)*230.)*exp(-abs(s.x)*3.4)*1.5;
        color+=flare*vSun*sun.w*.16*(.35+.65*air);
      }
      // Filmic shoulder with a cool toe, warm highlights and restrained fine grain.
      color*=1.16*(1.-.56*dot(off,off));
      color*=vec3(1.012,1.,1.01);
      float peak=max(color.r,max(color.g,color.b));
      if(peak>.66){
        float mapped=1.-.1156/(peak-.32);
        color=mix(color*(mapped/peak),vec3(mapped),mix(.25,.62,smoothstep(1.2,9.,peak))*(1.-mapped/peak));
      }
      float light=dot(color,vec3(.3,.59,.11));
      color=mix(vec3(light),color,mix(1.03,1.09,outside));
      color+=(1.-smoothstep(0.,.16,light))*vec3(-.0012,.0002,.0026)*outside;
      color=max(color,0.);
      color*=1.+(fract(sin(dot(gl_FragCoord.xy+seed*83.,vec2(12.9898,78.233)))*43758.5)-.5)*.03;
      gl_FragColor=vec4(color,1.);
      #include <colorspace_fragment>
      gl_FragColor.rgb+=(grain-.5)/255.;
    }`,
    {
      // How much of the sun can be seen.
      vertexShader: `
        varying vec2 vUv; varying float vSun; uniform sampler2D depth; uniform vec4 sun; uniform vec2 lens;
        void main(){
          vUv=uv; vSun=0.;
          for(int i=0;i<16;i++){
            float a=float(i)*2.4,r=.011*sqrt((float(i)+.5)/16.);
            vec2 at=sun.xy+vec2(cos(a)*lens.y/lens.x,sin(a))*r;
            if(all(greaterThan(at,vec2(0.)))&&all(lessThan(at,vec2(1.)))) vSun+=step(.99999,textureLod(depth,at,0.).r)/16.;
          }
          gl_Position=vec4(position.xy,0.,1.);
        }`,
    },
  );

  const sunny = now().mood === "evening";
  const quad = new FullScreenQuad(finish);
  const run = (material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) => {
    quad.material = material;
    renderer.setRenderTarget(to);
    quad.render(renderer);
  };
  const seenFrom = new THREE.Matrix4(),
    spot = new THREE.Vector3(),
    ahead = new THREE.Vector3();
  let started = false;
  let simple = false;
  /** Fills a target with one value, for a pass that is left out. */
  const blank = (to: THREE.WebGLRenderTarget, value: number) => {
    const before = renderer.getClearColor(new THREE.Color()),
      alpha = renderer.getClearAlpha();
    renderer.setRenderTarget(to);
    renderer.setClearColor(new THREE.Color(value, value, value), 1);
    renderer.clear(true, false, false);
    renderer.setClearColor(before, alpha);
  };

  return {
    /** For what is laid over the picture afterwards and has to know how far away things are. */
    eye,
    /** Leaves out what costs the most, for a graphics card that cannot keep up. */
    simplify(on: boolean) {
      reflect.uniforms.plain.value = simple = on;
      if (!on) return;
      blank(shadeSoft, 1);
      blank(rays, 0);
      blank(raysSoft, 0);
    },
    resize() {
      renderer.getDrawingBufferSize(size);
      target.setSize(size.x, size.y);
      lit.setSize(size.x, size.y);
      pixel.value.set(1 / size.x, 1 / size.y);
      const part = (n: number) => [Math.max(1, Math.round(size.x / n)), Math.max(1, Math.round(size.y / n))] as const;
      for (const it of [shade, shadeSoft, mirror, mirrorSoft]) it.setSize(...part(2));
      for (const it of [rays, raysSoft]) it.setSize(...part(4));
      soften.uniforms.pixel.value.set(4 / size.x, 4 / size.y);
      glows.forEach((it, i) => it.setSize(...part(2 ** (i + 1))));
      started = false;
    },
    render(scene: THREE.Scene, view?: Scenery) {
      const auto = renderer.autoClear;
      lens.value.set(camera.aspect, 1).multiplyScalar(1 / camera.projectionMatrix.elements[5]);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      toWorld.value.copy(camera.matrixWorld);
      (view?.up ? up.value.copy(view.up) : up.value.set(0, 1, 0)).transformDirection(camera.matrixWorldInverse);
      if (!simple) {
        run(occlude, shade);
        calm.uniforms.frame.value = shade.texture;
        run(calm, shadeSoft);
      }
      if (outdoors && view) {
        reflect.uniforms.sky.value = view.sky;
        run(reflect, mirror);
        smear.uniforms.frame.value = mirror.texture;
        run(smear, mirrorSoft);
      }
      run(join, lit);
      if (view?.air) {
        renderer.autoClear = false;
        renderer.setRenderTarget(lit);
        renderer.render(view.air, camera);
        renderer.autoClear = auto;
      }
      glows.forEach((it, i) => {
        const from = i ? glows[i - 1] : lit;
        halve.uniforms.frame.value = from.texture;
        halve.uniforms.pixel.value.set(1 / from.width, 1 / from.height);
        halve.uniforms.first.value = i ? 0 : 1;
        run(halve, it);
      });
      renderer.autoClear = false;
      for (let i = glows.length - 1; i; i--) {
        grow.uniforms.frame.value = glows[i].texture;
        grow.uniforms.pixel.value.set(1 / glows[i].width, 1 / glows[i].height);
        grow.uniforms.share.value = 0.95;
        run(grow, glows[i - 1]);
      }
      renderer.autoClear = auto;
      shutter.value = 0;
      if (outdoors && view) {
        // The sun as the camera sees it, fading out beside the picture.
        ahead.setFromMatrixColumn(camera.matrixWorld, 2).negate();
        const facing = ahead.dot(SUN);
        spot.copy(SUN).multiplyScalar(500).add(camera.position).project(camera);
        const beside = Math.max(0, Math.abs(spot.x) - 1, Math.abs(spot.y) - 1);
        const strength = facing > 0.05 && sunny ? Math.max(0, 1 - beside * 1.4) : 0;
        sun.value.set(spot.x * 0.5 + 0.5, spot.y * 0.5 + 0.5, strength * 0.62, strength);
        if (!simple) {
          if (strength > 0) run(shafts, rays);
          else blank(rays, 0);
          run(soften, raysSoft);
        }
        if (started && view.seconds > 0.002) shutter.value = Math.min(0.8, 0.00475 / view.seconds);
        view.movers.forEach(({ now, before }, i) => {
          boxes.value[i].copy(now).invert();
          moved.value[i].multiplyMatrices(before, boxes.value[i]);
          before.copy(now);
        });
      }
      finish.uniforms.seed.value = (finish.uniforms.seed.value + 0.137) % 1;
      run(finish, null);
      if (view?.pale) {
        over ??= new THREE.WebGLRenderTarget(1, 1, { samples });
        over.setSize(size.x, size.y);
        renderer.getClearColor(clear);
        const alpha = renderer.getClearAlpha();
        renderer.setClearColor(0, 0);
        renderer.setRenderTarget(over);
        renderer.render(view.pale, camera);
        renderer.setClearColor(clear, alpha);
        lay.uniforms.frame.value = over.texture;
        renderer.autoClear = false;
        run(lay, null);
        renderer.autoClear = auto;
      }
      past.value.copy(seenFrom.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      started = true;
    },
    /** The next picture has nothing to do with the last one. */
    cut: () => void (started = false),
    dispose() {
      over?.dispose();
      for (const it of [...passes, quad, target, shade, shadeSoft, mirror, mirrorSoft, lit, rays, raysSoft, ...glows]) it.dispose();
      target.depthTexture!.dispose();
    },
  };
}
