// Writes the light arriving at the car on the start line as a float equirect.
// node ../scripts/supra_model/track_light.cjs <work dir>/env.f32   (from website/)
// PLAYWRIGHT points at an installed playwright-core; CHROME at the browser to use.
const {chromium}=require(process.env.PLAYWRIGHT||"playwright-core"), fs=require("fs");
const esbuild=require(process.cwd()+'/node_modules/esbuild');
const code=esbuild.buildSync({stdin:{contents:`
import * as THREE from "three";
import {FullScreenQuad} from "three/examples/jsm/postprocessing/Pass.js";
import {loadMaps, makeTrack} from "./src/app/drag/track";
import {LAYER, makeSite, noiseTile, SUN, SUNLIGHT} from "./src/app/drag/light";
import {makeSky} from "./src/app/drag/sky";
(async ()=>{
  // As createRenderer sets the evening up, without the sun itself: bake.py adds that.
  const maps=await loadMaps();
  const renderer=new THREE.WebGLRenderer({canvas:document.querySelector("canvas")});
  renderer.shadowMap.enabled=true; renderer.shadowMap.type=THREE.PCFShadowMap;
  const scene=new THREE.Scene(), site=makeSite(noiseTile()), sky=makeSky(maps.sky);
  scene.add(sky.dome); sky.material.uniforms.disc.value=0;
  const cube=(size)=>new THREE.WebGLCubeRenderTarget(size,{type:THREE.HalfFloatType,generateMipmaps:true,minFilter:THREE.LinearMipmapLinearFilter});
  const evening=cube(256), target=cube(512), probe=new THREE.CubeCamera(0.1,1500,evening);
  probe.position.set(0,1,2.3); probe.update(renderer,scene);
  scene.fog=new THREE.FogExp2(0xffffff,0.00115);
  const {lightTree}=makeTrack(scene,maps,site); site.reflect(evening.texture); lightTree(-1);
  const s=new THREE.DirectionalLight(SUNLIGHT,1); s.position.copy(SUN).multiplyScalar(440); s.castShadow=true; s.shadow.mapSize.set(4096,4096);
  Object.assign(s.shadow.camera,{left:-70,right:70,bottom:-45,top:45,near:1,far:900}); s.shadow.camera.updateProjectionMatrix(); s.shadow.bias=-0.00006; s.shadow.normalBias=0.05;
  s.shadow.camera.layers.set(LAYER.still); s.shadow.camera.layers.enable(LAYER.trees);
  scene.add(s,s.target); site.survey(renderer,scene);
  probe.renderTarget=target; probe.update(renderer,scene);
  const W=1024,H=512, out=new THREE.WebGLRenderTarget(W,H,{type:THREE.FloatType});
  const q=new FullScreenQuad(new THREE.ShaderMaterial({uniforms:{c:{value:target.texture}},vertexShader:"varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}",
   fragmentShader:"uniform samplerCube c;varying vec2 u;void main(){float a=(u.x-.5)*6.2831853,e=(u.y-.5)*3.14159265;vec3 d=vec3(sin(a)*cos(e),sin(e),-cos(a)*cos(e));gl_FragColor=vec4(textureCube(c,d).rgb,1.);}"}));
  renderer.setRenderTarget(out); q.render(renderer);
  const px=new Float32Array(W*H*4); renderer.readRenderTargetPixels(out,0,0,W,H,px);
  const b=new Uint8Array(px.buffer); let r=""; for(let i=0;i<b.length;i+=32768) r+=String.fromCharCode(...b.subarray(i,i+32768));
  window.done=btoa(r);
})()
`,resolveDir:process.cwd()},bundle:true,write:false}).outputFiles[0].text;
(async()=>{
const browser=await chromium.launch({executablePath:process.env.CHROME||"C:/Program Files/Google/Chrome/Application/chrome.exe",headless:true,args:['--enable-unsafe-swiftshader','--no-first-run']});
try{
const page=await browser.newPage();
page.on("console", m=>console.log(m.type(),m.text().slice(0,600)));page.on("pageerror",e=>console.error(e.message));
await page.route("http://test/**",route=>{const path=new URL(route.request().url()).pathname;
 if(path==="/")return route.fulfill({contentType:"text/html",body:'<canvas></canvas>'});return route.fulfill({path:process.cwd()+"/public"+path});});
await page.goto("http://test/");await page.addScriptTag({content:code});
await page.waitForFunction(()=>window.done,null,{timeout:40000});
fs.writeFileSync(process.argv[2],Buffer.from(await page.evaluate(()=>window.done),"base64"));
}finally{await browser.close()}
})();
