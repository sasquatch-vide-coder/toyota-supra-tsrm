import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

// The light of the evening: one low sun with long shadows, a sky that reaches less of the ground under
// roofs and beside walls, lamps, and haze that glows towards the sun.

/** What reaches the ground from the low sun, matching the light traced onto the cars, or from whatever shines instead. */
export const SUNLIGHT = new THREE.Color().setRGB(3.68, 2.28, 1.17);
/** Towards the sun. */
export const SUN = new THREE.Vector3(21, 15.75, -73.5).normalize();

/** Layers of the scene besides what is seen: whatever stands still, the cars, and the shadows of trees. */
export const LAYER = { still: 1, cars: 2, trees: 3 };

const glsl = (v: THREE.Vector3) => `vec3(${v.toArray().map((n) => n.toFixed(5)).join(",")})`;

/** The light of an evening, of a night under floodlights, and of a day of rain. */
export type Mood = "evening" | "night" | "rain";
type Weather = {
  sun: [number, number, number]; // the light that throws shadows
  sky: string; // light from all round, more of it from above
  bounce: string; // and what the ground throws back up
  puffs: string; // light on smoke and spray
  thick: number; // how much thicker the haze is
  haze: string; // its color, c, along way
  car: string; // what becomes of the light that was traced onto the cars, t
  lamps: number; // how much more the lamps under the roofs count
};
const WEATHERS: Record<Mood, Weather> = {
  evening: {
    sun: [3.68, 2.28, 1.17], sky: "vec3(.30,.31,.36)", bounce: "vec3(.36,.24,.15)", puffs: "vec3(.27,.29,.35)", thick: 1, lamps: 1, car: "t",
    // Gold towards the sun, dusky blue away from it.
    haze: `float glow=max(dot(way,SUNWAY),0.), g2=glow*glow;
      c=mix(vec3(.30,.29,.36),vec3(.86,.53,.29),g2*.8+.14*glow)+vec3(1.5,.86,.36)*(.5*pow(glow,14.)+.5*pow(glow,90.));`,
  },
  night: {
    sun: [0.62, 0.66, 0.74], sky: "vec3(.018,.022,.036)", bounce: "vec3(.035,.033,.030)", puffs: "vec3(.34,.34,.34)", thick: 0.8, lamps: 2.6,
    car: "dot(t,vec3(.3,.59,.11))*vec3(.085,.092,.11)",
    haze: "c=mix(vec3(.030,.030,.036),vec3(.006,.008,.016),smoothstep(0.,.22,way.y));",
  },
  rain: {
    sun: [0.34, 0.35, 0.37], sky: "vec3(.30,.32,.35)", bounce: "vec3(.10,.10,.10)", puffs: "vec3(.52,.55,.59)", thick: 4.2, lamps: 1.4,
    car: "mix(t,vec3(dot(t,vec3(.3,.59,.11))),.92)*vec3(.92,.98,1.06)*.95",
    haze: "c=mix(vec3(.40,.43,.47),vec3(.47,.50,.55),smoothstep(-.05,.3,way.y));",
  },
};
let mood: Mood = "evening";
/** What the world is being drawn in. It is part of every shader, so it is chosen before anything is made. */
export const now = () => ({ mood, ...WEATHERS[mood] });

const FIRST = 35, EVERY = 42, LAST = -847; // z of the floodlights along the strip
export const LIGHTPOLES = { first: FIRST, every: EVERY };
/** At night: what the floodlights along the strip shine on a place that faces some way. */
const FLOODS = `
vec3 floodAt(vec3 p,vec3 n){
  float sum=0., near=floor((${FIRST.toFixed(1)}-p.z)/${EVERY.toFixed(1)}+.5);
  for(int i=-1;i<=1;i++) for(int k=0;k<2;k++){
    float s=k==0?-1.:1., z=${FIRST.toFixed(1)}-${EVERY.toFixed(1)}*clamp(near+float(i),0.,${Math.floor((FIRST - LAST) / EVERY).toFixed(1)});
    vec3 d=vec3(3.5+s*9.55,13.2,z)-p; float far=dot(d,d); d/=sqrt(far);
    // They are turned towards the track, and a little up it.
    float beam=max(0.,dot(d,normalize(vec3(s*.42,.82,-.34))));
    sum+=max(0.,.15+.85*dot(n,d))*beam*beam*560./(40.+far)*smoothstep(4200.,900.,far);
  }
  return sum*vec3(1.,.95,.86);
}`;

export let AIR = "";
/** Turns to an evening, a night or rain. What was made before keeps the light it had. */
export function turnTo(next: Mood) {
  mood = next;
  const { sun, haze, thick } = WEATHERS[mood];
  SUNLIGHT.setRGB(...sun);
  AIR = `
const vec3 SUNWAY=${glsl(SUN)};
vec3 haze(vec3 way){ vec3 c; ${haze} return c; }
float veil(float distance_,float height,float rise){
  // Thinner with height, over both ends of the line of sight.
  float mean=exp(-max(0.,height)/55.)*(abs(rise)<.5?1.:(1.-exp(-clamp(rise,-300.,300.)/55.))/(rise/55.));
  return 1.-exp(-distance_*clamp(mean,0.,1.5)*fogDensity*${thick.toFixed(2)});
}
`;
  THREE.ShaderChunk.fog_pars_fragment = "#ifdef USE_FOG\nuniform vec3 fogColor;\nuniform float fogDensity;\nvarying vec3 vFogWay;\n" + AIR + "\n#endif\n";
}
/** The light on a car, t, worked out from what was traced onto it in the evening. Needs the place and the way it faces in the world. */
export const onCars = () => (mood === "night" ? FLOODS : "") + `\nvec3 nowOnCar(vec3 t,vec3 p,vec3 n,float open){ return ${now().car}${mood === "night" ? "+floodAt(p,n)*RECIPROCAL_PI*(.25+.75*open)" : ""}; }\n`;

// Every material fades into the same haze.
Object.assign(THREE.ShaderChunk, {
  fog_pars_vertex: "#ifdef USE_FOG\nvarying vec3 vFogWay;\n#endif\n",
  fog_vertex: "#ifdef USE_FOG\nvFogWay=(vec4(mvPosition.xyz,0.)*viewMatrix).xyz;\n#endif\n",
  fog_fragment: `#ifdef USE_FOG
    float fogReach=length(vFogWay);
    gl_FragColor.rgb=mix(gl_FragColor.rgb,haze(vFogWay/fogReach),veil(fogReach,cameraPosition.y,vFogWay.y));
  #endif`,
});

turnTo("evening");

// The part of the raceway with buildings, where it matters how much of the sky a place sees.
const BOX = { x: [-48, 54], y: [-0.4, 13.6], z: [-150, 112] } as const;
const CELLS = [84, 14, 216] as const;
const WAYS = 56;

/** Bits of shader a material adds: `vertexHead`, `facing` (sets objectNormal), `place` (sets transformed) and `shaded` (moves worldPosition, where the shadows are looked up) go in the vertex shader. `mirror` is how well it mirrors what stands on it, for the whole picture to add. */
type Hooks = { key: string; uniforms?: Record<string, THREE.IUniform>; vertexHead?: string; facing?: string; place?: string; shaded?: string; head?: string; color?: string; rough?: string; normal?: string; light?: string; out?: string; mirror?: string; cars?: boolean; lies?: "ground" | "plant" };

/**
 * What another place sees of the sky and the sun, in the stead of the raceway's box: `head` has the uniforms and
 * `vec4 seenAt(vec3 place,vec3 normal)`, which way most of the sky is and how much, and `far` darkens `lit` where the
 * broad shadow map does not reach. `suns` is how many cars cast their own shadows. What is built there stands at any
 * angle and height, so its geometry brings along where each point is seen from its own corner, and how that is turned.
 */
export type Field = { key: string; head: string; far: string; uniforms: Record<string, THREE.IUniform>; suns: number };
const AT_HOME = {
  strip: ["", "", "#define vHome vSite\n#define vHomeNormal vSiteNormal\n#define fromHome(v) (v)\n#define toHome(v) (v)\n"],
  field: [
    "attribute vec4 home; varying vec3 vHome,vHomeNormal; varying vec4 vHomeWay;\n",
    "{ float c=cos(home.w), s=sin(home.w); vHome=home.xyz; vHomeNormal=vec3(c*vSiteNormal.x-s*vSiteNormal.z,vSiteNormal.y,s*vSiteNormal.x+c*vSiteNormal.z); vHomeWay=vec4(c,s,0.,0.); }",
    "varying vec3 vHome,vHomeNormal; varying vec4 vHomeWay;\nvec3 fromHome(vec3 v){ return vec3(vHomeWay.x*v.x+vHomeWay.y*v.z,v.y,vHomeWay.x*v.z-vHomeWay.y*v.x); }\nvec3 toHome(vec3 v){ return vec3(vHomeWay.x*v.x-vHomeWay.y*v.z,v.y,vHomeWay.y*v.x+vHomeWay.x*v.z); }\n",
  ],
};

/** The light of one scene, and the materials that stand in it. */
export function makeSite(noise: THREE.Texture, field?: Field) {
  const room = (type: THREE.TextureDataType) => {
    const target = new THREE.WebGL3DRenderTarget(...([CELLS[0], CELLS[2], CELLS[1]] as const), { type, depthBuffer: false });
    Object.assign(target.texture, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping, wrapR: THREE.ClampToEdgeWrapping });
    return target;
  };
  const open = room(THREE.HalfFloatType),
    glow = room(THREE.HalfFloatType);
  const uniforms = {
    openSky: { value: open.texture },
    lampLight: { value: glow.texture },
    noiseMap: { value: noise },
    clock: { value: 0 },
    cheer: { value: 0 }, // how excited the crowd is
  };
  const weather = now(), dark = weather.mood === "night";
  const lamps: { at: THREE.Vector3; color: THREE.Color; reach: number }[] = [];
  const materials = new Set<THREE.MeshStandardMaterial>();

  /** Puts a material in this light, with whatever it adds to its own look. */
  function sited<T extends THREE.MeshStandardMaterial>(material: T, hooks: Hooks): T {
    materials.add(material);
    material.customProgramCacheKey = () => (field?.key ?? "site") + " " + hooks.key;
    const own = field && !hooks.lies ? AT_HOME.field : AT_HOME.strip;
    const suns = Array.from({ length: hooks.cars === false ? 0 : (field?.suns ?? 2) }, (_, i) => i + 1);
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms, field?.uniforms, hooks.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("void main() {", `varying vec3 vSite,vSiteNormal;\n${own[0]}${hooks.vertexHead ?? ""}\nvoid main() {`)
        .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\n" + (hooks.facing ?? ""))
        .replace("#include <begin_vertex>", "#include <begin_vertex>\n" + (hooks.place ?? ""))
        .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\n" + (hooks.shaded ?? ""))
        .replace(
          "#include <fog_vertex>",
          `#include <fog_vertex>
          #ifdef USE_INSTANCING
            vSite=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz; vSiteNormal=mat3(modelMatrix)*mat3(instanceMatrix)*objectNormal;
          #else
            vSite=(modelMatrix*vec4(transformed,1.)).xyz; vSiteNormal=mat3(modelMatrix)*objectNormal;
          #endif
          ${own[1]}`,
        );
      const begin = THREE.ShaderChunk.lights_fragment_begin;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "void main() {",
          `varying vec3 vSite,vSiteNormal;
          uniform highp sampler3D openSky,lampLight;
          uniform sampler2D noiseMap;
          uniform float clock;
          ${own[2]}
          ${field ? `const int LIES=${hooks.lies === "ground" ? 1 : hooks.lies === "plant" ? 2 : 0};\n${field.head}` : ""}
          vec3 roomAt(vec3 p){ return (p-vec3(${BOX.x[0].toFixed(1)},${BOX.y[0].toFixed(1)},${BOX.z[0].toFixed(1)}))/vec3(${(BOX.x[1] - BOX.x[0]).toFixed(1)},${(BOX.y[1] - BOX.y[0]).toFixed(1)},${(BOX.z[1] - BOX.z[0]).toFixed(1)}); }
          // Height in metres of a rough surface, turned into a slope.
          vec3 bumped(vec3 n,float height){
            vec3 at=-vViewPosition, sx=dFdx(at), sy=dFdy(at);
            vec3 r1=cross(sy,n), r2=cross(n,sx); float det=dot(sx,r1);
            vec3 slope=sign(det)*(dFdx(height)*r1+dFdy(height)*r2);
            return normalize(abs(det)*n-slope);
          }
          ${dark ? FLOODS : ""}
          #define ${weather.mood.toUpperCase()}
          ${hooks.head ?? ""}
          void main() {`,
        )
        .replace("#include <map_fragment>", "#include <map_fragment>\n" + (hooks.color ?? ""))
        .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\n" + (hooks.rough ?? ""))
        .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" + (hooks.normal ?? ""))
        .replace(
          "#include <lights_fragment_begin>",
          begin.slice(0, begin.indexOf("IncidentLight directLight;")) +
            `
          vec3 siteNormal=transformNormalByInverseViewMatrix(geometryNormal,viewMatrix);
          vec3 cell=roomAt(vSite+siteNormal*.7);
          vec3 off_=max(max(-cell,cell-1.),0.);
          float inside=${field ? "0." : "1.-smoothstep(0.,.03,max(off_.x,max(off_.y,off_.z)))"};
          vec4 seen=${field ? "seenAt(vSite,siteNormal)" : "mix(vec4(0.,.5,0.,1.),textureLod(openSky,cell.xzy,0.),inside)"};
          float sky=clamp(seen.a+1.15*dot(siteNormal,seen.xyz-vec3(0.,.5,0.)*seen.a),.015,1.);
          IncidentLight directLight;
          directLight.direction=directionalLights[0].direction;
          directLight.visible=true;
          float lit=1.;
          #ifdef USE_SHADOWMAP
            lit=getShadow(directionalShadowMap[0],directionalLightShadows[0].shadowMapSize,1.,directionalLightShadows[0].shadowBias,directionalLightShadows[0].shadowRadius,vDirectionalShadowCoord[0]);
            ${field?.far ?? ""}
            ${
              suns.length
                ? `#if NUM_DIR_LIGHT_SHADOWS > ${suns.length}
            ${suns.map((i) => `lit*=getShadow(directionalShadowMap[${i}],directionalLightShadows[${i}].shadowMapSize,1.,directionalLightShadows[${i}].shadowBias,directionalLightShadows[${i}].shadowRadius,vDirectionalShadowCoord[${i}]);`).join("\n")}
            #endif`
                : ""
            }
          #endif
          directLight.color=directionalLights[0].color*lit${dark ? "*(.04+.96*exp(-max(0.,abs(vSite.x-3.5)-15.)/14.))" : ""};
          ${hooks.light ?? ""}
          RE_Direct(directLight,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
          vec3 irradiance=(getIBLIrradiance(geometryNormal)+${weather.sky}*(.6+.4*siteNormal.y))*sky;
          // Light thrown back up by the ground.
          irradiance+=${weather.bounce}*(.5-.5*siteNormal.y)*(.25+.75*seen.a);
          irradiance+=textureLod(lampLight,cell.xzy,0.).rgb*inside*(.75-.25*siteNormal.y)*${weather.lamps.toFixed(1)};
          ${dark ? "irradiance+=floodAt(vSite,siteNormal)*mix(.06,1.,smoothstep(.25,.8,seen.a));" : ""}
          float gleam=mix(sky,1.,.12);
          vec3 radiance=getIBLRadiance(geometryViewDir,geometryNormal,material.roughness)*gleam;
          vec3 clearcoatRadiance=vec3(0.);
          #ifdef USE_CLEARCOAT
            clearcoatRadiance=getIBLRadiance(geometryViewDir,geometryClearcoatNormal,material.clearcoatRoughness)*gleam;
          #endif
          `,
        )
        .replace("#include <lights_fragment_maps>", "")
        .replace("#include <opaque_fragment>", (hooks.out ?? "") + "\n#include <opaque_fragment>" + (hooks.mirror ? `\ngl_FragColor.a=1.-clamp(${hooks.mirror},0.,.98);` : ""));
    };
    return material;
  }

  /** A lamp that lights what is round it. */
  const lamp = (x: number, y: number, z: number, color: THREE.ColorRepresentation, power: number, reach = 1) =>
    void lamps.push({ at: new THREE.Vector3(x, y, z), color: new THREE.Color(color).multiplyScalar(power), reach });

  /** Works out what every place in the box sees of the sky and of the lamps. */
  function survey(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    const middle = new THREE.Vector3((BOX.x[0] + BOX.x[1]) / 2, 4, (BOX.z[0] + BOX.z[1]) / 2);
    const depth = new THREE.WebGLRenderTarget(1024, 1024, { depthTexture: new THREE.DepthTexture(1024, 1024, THREE.UnsignedIntType) });
    const eye = new THREE.OrthographicCamera(-145, 145, 145, -145, 1, 400);
    eye.layers.set(LAYER.still);
    const blind = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    const place = `vec3 at=vec3(${BOX.x[0].toFixed(1)},${BOX.y[0].toFixed(1)},${BOX.z[0].toFixed(1)})+vec3(vUv.x,layer,vUv.y)*vec3(${(BOX.x[1] - BOX.x[0]).toFixed(1)},${(BOX.y[1] - BOX.y[0]).toFixed(1)},${(BOX.z[1] - BOX.z[0]).toFixed(1)});`;
    const vertexShader = "varying vec2 vUv; void main(){vUv=uv; gl_Position=vec4(position.xy,0.,1.);}";
    const look = new THREE.ShaderMaterial({
      uniforms: { depth: { value: depth.depthTexture }, view: { value: new THREE.Matrix4() }, way: { value: new THREE.Vector3() }, layer: { value: 0 } },
      vertexShader,
      fragmentShader: `uniform sampler2D depth; uniform mat4 view; uniform vec3 way; uniform float layer; varying vec2 vUv;
        void main(){ ${place}
          vec3 p=(view*vec4(at+way*.45,1.)).xyz*.5+.5;
          float seen=0.; for(int i=0;i<4;i++) seen+=step(p.z,texture2D(depth,p.xy+(vec2(i%2,i/2)-.5)*.0012).r+.0004)*.25;
          gl_FragColor=vec4(way*seen,seen)*${(1 / WAYS).toFixed(6)}; }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true, depthTest: false, depthWrite: false,
    });
    const quad = new FullScreenQuad(look);
    const auto = renderer.autoClear;
    const before = renderer.getClearColor(new THREE.Color()),
      alpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 0);
    renderer.autoClear = false;
    for (let y = 0; y < CELLS[1]; y++) {
      renderer.setRenderTarget(open, y);
      renderer.clear(true, false, false);
    }
    const over = scene.overrideMaterial, fog = scene.fog;
    for (let i = 0; i < WAYS; i++) {
      // Even over the dome of the sky.
      const up = (i + 0.5) / WAYS,
        turn = i * 2.39996,
        flat = Math.sqrt(1 - up * up);
      const way = look.uniforms.way.value.set(Math.cos(turn) * flat, up, Math.sin(turn) * flat);
      eye.position.copy(middle).addScaledVector(way, 200);
      eye.up.set(0, 0, 1);
      eye.lookAt(middle);
      eye.updateMatrixWorld();
      look.uniforms.view.value.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse);
      scene.overrideMaterial = blind;
      scene.fog = null;
      renderer.setRenderTarget(depth);
      renderer.clear();
      renderer.render(scene, eye);
      scene.overrideMaterial = over;
      scene.fog = fog;
      for (let y = 0; y < CELLS[1]; y++) {
        look.uniforms.layer.value = (y + 0.5) / CELLS[1];
        renderer.setRenderTarget(open, y);
        quad.render(renderer);
      }
    }
    const shine = new THREE.ShaderMaterial({
      defines: { COUNT: Math.max(1, lamps.length) },
      uniforms: {
        layer: { value: 0 },
        at_: { value: lamps.length ? lamps.map(({ at, reach }) => new THREE.Vector4(at.x, at.y, at.z, reach)) : [new THREE.Vector4()] },
        tint: { value: lamps.length ? lamps.map(({ color }) => color) : [new THREE.Color(0)] },
      },
      vertexShader,
      fragmentShader: `uniform vec4 at_[COUNT]; uniform vec3 tint[COUNT]; uniform float layer; varying vec2 vUv;
        void main(){ ${place} vec3 sum=vec3(0.);
          for(int i=0;i<COUNT;i++){ vec3 d=at-at_[i].xyz; float r=at_[i].w; sum+=tint[i]/(1.+dot(d,d)/(r*r))*smoothstep(9.*r,3.*r,length(d)); }
          gl_FragColor=vec4(sum,1.); }`,
      depthTest: false, depthWrite: false,
    });
    quad.material = shine;
    for (let y = 0; y < CELLS[1]; y++) {
      shine.uniforms.layer.value = (y + 0.5) / CELLS[1];
      renderer.setRenderTarget(glow, y);
      quad.render(renderer);
    }
    renderer.setRenderTarget(null);
    renderer.autoClear = auto;
    renderer.setClearColor(before, alpha);
    for (const it of [depth, blind, look, shine, quad]) it.dispose();
    depth.depthTexture!.dispose();
  }

  return {
    uniforms,
    sited,
    lamp,
    survey,
    /** What shiny and matt things reflect of the sky. */
    reflect(sky: THREE.Texture) {
      for (const material of materials) {
        material.envMap = sky;
        material.needsUpdate = true;
      }
    },
    dispose() {
      open.dispose();
      glow.dispose();
    },
  };
}
export type Site = ReturnType<typeof makeSite>;

/** A tile of soft noise: two kinds of clouds, fine grain and cells. */
export function noiseTile(size = 256) {
  let state = 7;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  const lattice = (cells: number) => Array.from({ length: cells * cells }, random);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const clouds = (first: number, octaves: number) => {
    const layers = Array.from({ length: octaves }, (_, i) => ({ cells: first << i, grid: lattice(first << i) }));
    return (x: number, y: number) => {
      let sum = 0,
        weight = 0.5;
      for (const { cells, grid } of layers) {
        const [px, py] = [(x / size) * cells, (y / size) * cells];
        const [ix, iy] = [Math.floor(px), Math.floor(py)];
        const [fx, fy] = [smooth(px - ix), smooth(py - iy)];
        const at = (a: number, b: number) => grid[((b % cells) * cells) + (a % cells)];
        sum += weight * ((at(ix, iy) * (1 - fx) + at(ix + 1, iy) * fx) * (1 - fy) + (at(ix, iy + 1) * (1 - fx) + at(ix + 1, iy + 1) * fx) * fy);
        weight *= 0.55;
      }
      return sum / ((0.5 * (1 - 0.55 ** octaves)) / 0.45);
    };
  };
  const [a, b] = [clouds(4, 6), clouds(8, 5)];
  const points = Array.from({ length: 90 }, () => [random() * size, random() * size]);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let near = 1e9,
        next = 1e9;
      for (const [px, py] of points) {
        const [dx, dy] = [Math.abs(x - px), Math.abs(y - py)];
        const d = Math.min(dx, size - dx) ** 2 + Math.min(dy, size - dy) ** 2;
        if (d < near) [next, near] = [near, d];
        else if (d < next) next = d;
      }
      data.set([a(x, y) * 255, b(x, y) * 255, random() * 255, Math.min(255, (Math.sqrt(next) - Math.sqrt(near)) * 16)], (y * size + x) * 4);
    }
  const map = new THREE.DataTexture(data, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 8;
  map.needsUpdate = true;
  return map;
}
