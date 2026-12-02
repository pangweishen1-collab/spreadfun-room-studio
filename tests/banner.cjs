// Run: node tests/banner.cjs. Browser rendering and real WebP checks are separate.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const elements=new Map(),urls=new Map(),revoked=new Set(),encodes=[],zips=[],downloads=[],timers=[];
const events=[],uiStates=[],reveals=[];
const feedback=()=>uiStates.at(-1);
const recorded=type=>events.filter(event=>event.tool==='banner'&&event.type===type).reduce((total,event)=>total+event.count,0);
const docListeners=new Map(),windowListeners=new Map();
let compressionMode='high';
let serial=0,encodeFails=false,failEncodeAt=0,zipFails=false,holdEncode=null;
function element(tag='div'){
  const classes=new Set(),listeners=new Map(),attributes=new Map();
  const node={tagName:tag.toUpperCase(),style:{},dataset:{},value:'',textContent:'',innerHTML:'',width:0,height:0,children:[],disabled:false,
    classList:{add(...xs){xs.forEach(x=>classes.add(x))},remove(...xs){xs.forEach(x=>classes.delete(x))},toggle(x,on){if(on)classes.add(x);else classes.delete(x)},contains(x){return classes.has(x)}},
    setAttribute(k,v){attributes.set(k,v);this[k]=v},getAttribute:k=>attributes.get(k),removeAttribute(k){attributes.delete(k);delete this[k]},
    append(...xs){this.children.push(...xs)},appendChild(x){this.children.push(x);return x},replaceChildren(...xs){this.children=xs;this.innerHTML=''},remove(){},
    click(){if(this.disabled)return;if(this.download)downloads.push({name:this.download,url:this.href});return listeners.get('click')?.({button:0,defaultPrevented:false,target:this})},addEventListener(k,fn){listeners.set(k,fn)},fire(k,event={}){return listeners.get(k)?.(event)},
    querySelector(selector){return descendants(this).find(child=>matches(child,selector))||null},querySelectorAll(selector){return descendants(this).filter(child=>matches(child,selector))},contains(target){return target===this},
    getContext(){return this.context??=context(this)},toBlob(callback,type){callback(new Blob(['mock'],{type}))}};
  return node;
}
function context(canvas){
  const operations=[];
  return {canvas,operations,clearRect(...xs){operations.push(['clearRect',...xs])},drawImage(...xs){operations.push(['drawImage',...xs])},
    save(){operations.push(['save'])},restore(){operations.push(['restore'])},beginPath(){},closePath(){},rect(){},roundRect(){},
    moveTo(){},lineTo(){},arcTo(){},quadraticCurveTo(){},clip(){operations.push(['clip'])},fill(){},fillRect(){},stroke(){}};
}
const descendants=node=>node.children.flatMap(child=>[child,...descendants(child)]);
const matches=(node,selector)=>selector==='[data-project]'?!!node.dataset.project:selector.startsWith('.')?String(node.className||'').split(' ').includes(selector.slice(1)):false;
const get=selector=>{if(!elements.has(selector))elements.set(selector,element());return elements.get(selector)};
const document={body:element('body'),documentElement:{lang:'en'},querySelector:get,querySelectorAll:selector=>selector.includes('[data-project]')?get('#bannerProjectCatalog').querySelectorAll('[data-project]'):[],createElement:element,
  addEventListener(k,fn){docListeners.set(k,fn)}};
class MockImage{
  constructor(){this.complete=false;this.naturalWidth=this.width=684;this.naturalHeight=this.height=240;this.listeners=new Map()}
  addEventListener(k,fn){this.listeners.set(k,fn)}
  set src(value){
    this._src=value;const file=urls.get(value);
    this.naturalWidth=this.width=file?.width||684;this.naturalHeight=this.height=file?.height||240;
    queueMicrotask(()=>{
      if(file?.name==='broken.png'){this.onerror?.(Error('decode failed'));this.listeners.get('error')?.(Error('decode failed'))}
      else{this.complete=true;this.onload?.();this.listeners.get('load')?.()}
    });
  }
  get src(){return this._src}
  decode(){return urls.get(this.src)?.name==='broken.png'?Promise.reject(Error('decode failed')):Promise.resolve()}
}
class MockZip{
  constructor(){this.files=[];zips.push(this)}
  file(name,blob){this.files.push({name,blob});return this}
  async generateAsync(options){this.options=options;if(zipFails)throw Error('zip failed');return new Blob(['zip'],{type:'application/zip'})}
}
const sandbox={location:{hash:'#banners'},window:{FunWebP:{getMode:()=>compressionMode},addEventListener(k,fn){windowListeners.set(k,fn)},Hub:{record(tool,type,count=1){events.push({tool,type,count})}},FunToolkitUI:{setState(tool,state){uiStates.push({tool,...state})},reveal(node){reveals.push(node)}}},document,Image:MockImage,JSZip:MockZip,language:'en',Blob,TextEncoder,Uint8Array,Number,Math,Array,Object,Promise,Error,String,Date,Set,console,
  URL:{createObjectURL(blob){const url='blob:banner-'+ ++serial;urls.set(url,blob);return url},revokeObjectURL(url){revoked.add(url);urls.delete(url)}},
  setTimeout(fn,delay){if(delay<60000)queueMicrotask(fn);else timers.push(fn);return serial},clearTimeout(){},
  prepareBannerWebP:async()=>{},canvasToWebP:async(canvas,options)=>{assert.ok(['high','lossless'].includes(options.mode));assert.equal(feedback().phase,'processing','real encoding uses processing feedback');encodes.push({canvas,width:canvas.width,height:canvas.height,mode:options.mode});if(holdEncode)await holdEncode;if(encodeFails||encodes.length===failEncodeAt)throw Error('encode failed');return new Blob(['webp-'+encodes.length],{type:'image/webp'})}};
sandbox.window.JSZip=MockZip;
let source=fs.readFileSync(path.join(__dirname,'../banner.js'),'utf8');
const marker='window.BannerTool={syncLanguage};';
assert.ok(source.includes(marker),'banner.js must expose its public language hook');
source=source.replace(marker,marker+'window.bannerTest={state,projects,cropRect,loadFiles,downloadAll,setPreviewBackground,selectProject,selectSource};');
vm.createContext(sandbox);vm.runInContext(fs.readFileSync(path.join(__dirname,'../project-selector.js'),'utf8'),sandbox);vm.runInContext(source,sandbox);
const api=sandbox.window.bannerTest;
const projectButton=id=>get('#bannerProjectCatalog').children.find(button=>button.dataset.project===id);
const text=node=>[node.textContent,...node.children.map(text)].join(' ');
const projectSpecs=()=>text(get('#bannerOutputSpecs'));
function assertSelected(id){assert.equal(api.state.project.id,id);for(const button of get('#bannerProjectCatalog').children)assert.equal(button.getAttribute('aria-pressed'),String(button.dataset.project===id))}
const file=(name='landscape.png',width=1200,height=600,type='image/png')=>({name,type,size:4096,width,height});
const crop=(...args)=>JSON.parse(JSON.stringify(api.cropRect(...args)));
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} should equal ${expected}`);
function assertCover(imageWidth,imageHeight,targetWidth,targetHeight){
  const r=crop(imageWidth,imageHeight,targetWidth,targetHeight);
  near(r.sx,(imageWidth-r.sw)/2);near(r.sy,(imageHeight-r.sh)/2);near(r.sw/r.sh,targetWidth/targetHeight);
  assert.ok(r.sx>=0&&r.sy>=0&&r.sw<=imageWidth&&r.sh<=imageHeight);
  assert.ok(Math.abs(r.sw-imageWidth)<1e-8||Math.abs(r.sh-imageHeight)<1e-8,'cover should consume one complete image axis');
}
function assertPreviewBackground(value){
  assert.equal(api.state.previewBackground,value);
  assert.equal(get('#gameBannerPreview').dataset.background,value);
  assert.equal(get('#bannerPreviewBlack').getAttribute('aria-pressed'),String(value==='black'));
  assert.equal(get('#bannerPreviewTransparent').getAttribute('aria-pressed'),String(value==='transparent'));
}
(async()=>{
  assert.equal(feedback().tool,'banner');assert.equal(feedback().phase,'empty');assert.equal(reveals.length,0);
  assertPreviewBackground('black');
  assert.deepEqual(get('#bannerProjectCatalog').children.map(button=>button.dataset.project),['hapi-ludo','hapi','yari','4fun'],'Banner has exactly the four supported project cards');
  for(const button of get('#bannerProjectCatalog').children){
    assert.equal(button.tagName,'BUTTON');assert.equal(button.type,'button');
    const logo=button.children[0].children[0];assert.equal(logo.src,`assets/resources/${button.dataset.project}-256.webp`);assert.equal(logo.alt,'');
  }
  assertSelected('hapi-ludo');assert.match(projectSpecs(),/640\s*×\s*200/);assert.match(projectSpecs(),/684\s*×\s*240/);
  for(const [id,width] of [['hapi',680],['yari',772],['4fun',680]]){
    await projectButton(id).click();assertSelected(id);assert.match(projectSpecs(),new RegExp(`${width}\\s*×\\s*200`));
    assert.equal(api.state.outputs.length,0);assert.equal(encodes.length,0,'selecting a project before upload does not encode');
  }
  await projectButton('hapi-ludo').click();assertSelected('hapi-ludo');assert.equal(recorded('generated'),0);
  await api.downloadAll();assert.equal(events.length,0,'empty downloads and initial previews must not count');
  assert.equal(get('#bannerResolutionNote').classList.contains('hidden'),true,'no warning before an image is uploaded');
  assert.deepEqual(crop(772,200,772,200),{sx:0,sy:0,sw:772,sh:200});
  for(const dimensions of [[1200,600,772,200],[600,1200,645,201],[100000,1,772,200],[1,100000,645,201],[800,800,645,201]])assertCover(...dimensions);
  // Snapshot the live FileList before any image or template await.
  const first=file();const selection=[first],feedbackStart=uiStates.length;const pending=api.loadFiles({[Symbol.iterator]:()=>selection[Symbol.iterator]()});
  assert.equal(feedback().phase,'loading');assert.equal(feedback().message,'Reading image…');
  assert.equal(get('#bannerUpload').getAttribute('aria-busy'),'true');selection.length=0;await pending;
  assert.equal(api.state.file,first);assert.equal(api.state.busy,false);assert.equal(api.state.outputs.length,2);
  assert.equal(feedback().phase,'success');assert.equal(feedback().message,'2 files ready');assert.equal(get('#bannerUpload').getAttribute('aria-busy'),'false');
  assert.deepEqual(uiStates.slice(feedbackStart).map(state=>state.phase).filter((phase,index,phases)=>index===0||phase!==phases[index-1]),['loading','processing','success']);
  assert.deepEqual(reveals,[get('#bannerPreviews'),get('#bannerOutputList')],'only committed preview and result surfaces reveal');
  assert.deepEqual(Array.from(api.state.outputs,o=>[o.kind,o.width,o.height]),[['room',640,200],['game',684,240]]);
  assert.deepEqual(encodes.map(e=>[e.width,e.height]),[[640,200],[684,240]]);
  assert.equal(recorded('generated'),2,'one successful upload produces two countable files');assert.equal(recorded('download'),0);
  assert.equal(get('#bannerResolutionNote').classList.contains('hidden'),true,'a sufficiently large original needs no enlargement warning');
  assert.equal(get('#bannerResolutionNote').textContent,'');
  for(const output of api.state.outputs){assert.equal(output.blob.type,'image/webp');assert.match(output.name,/\.webp$/);assert.equal(urls.get(output.url),output.blob)}
  // The supplied example has a solid placeholder; the image replaces its interior.
  const gameOperations=encodes[1].canvas.getContext('2d').operations;
  const gameDraws=gameOperations.filter(op=>op[0]==='drawImage');
  assert.ok(gameDraws.length>=2,'game banner should paint an image and overlay');
  assert.match(gameDraws[0][1].src,/game-banner-frame\.webp$/);
  assert.ok(gameOperations.some(op=>op[0]==='clip'),'game image should be clipped to its rounded inner opening');
  const innerDraw=gameDraws.find(op=>op.length===10);
  assert.ok(innerDraw,'game image uses a source crop and destination rectangle');
  assert.deepEqual(innerDraw.slice(-4),[19.5,18,645,201]);
  const firstOutputs=Array.from(api.state.outputs),firstImage=api.state.image;
  // Preview backgrounds change only CSS, preserving generated files and their URLs.
  const previewEncodeCount=encodes.length,previewUrls=new Map(urls),previewRevoked=new Set(revoked),revealCount=reveals.length;
  for(const value of ['transparent','black']){
    api.setPreviewBackground(value);assertPreviewBackground(value);
    assert.equal(encodes.length,previewEncodeCount,'changing the preview background must not encode again');
    assert.deepEqual(Array.from(api.state.outputs),firstOutputs);
    assert.deepEqual(urls,previewUrls);assert.deepEqual(revoked,previewRevoked);
    for(const [index,output] of firstOutputs.entries())assert.equal(api.state.outputs[index].blob,output.blob);
    assert.equal(recorded('generated'),2);assert.equal(recorded('download'),0,'preview background changes must not count');
    assert.equal(reveals.length,revealCount,'preview backgrounds do not replay entry animation');
  }
  const inputUrls=Array.from(revoked).filter(url=>url.startsWith('blob:banner-'));
  assert.ok(inputUrls.length>=1,'the decoded upload object URL should be released');
  // Language updates must reuse the current output blobs and URLs.
  sandbox.language='zh';sandbox.window.BannerTool.syncLanguage();
  assert.equal(api.state.outputs[0],firstOutputs[0]);assert.equal(urls.get(firstOutputs[0].url),firstOutputs[0].blob);
  assert.equal(recorded('generated'),2);assert.equal(recorded('download'),0,'language changes only rerender existing output links');
  assert.equal(feedback().phase,'success');assert.equal(feedback().message,'已生成 2 个文件');assert.equal(reveals.length,revealCount,'language changes do not replay entry animation');
  for(const invalid of [[file('notes.txt',1,1,'text/plain')],[{...file(),size:31*1024*1024}]]){
    await api.loadFiles(invalid);assert.ok(api.state.notice,'invalid input should surface a notice');
    assert.equal(api.state.image,firstImage);assert.equal(api.state.outputs[0],firstOutputs[0]);assert.equal(api.state.busy,false);
    assert.equal(feedback().phase,'error');assert.equal(reveals.length,revealCount,'invalid replacements do not reveal old results again');
  }
  sandbox.language='en';sandbox.window.BannerTool.syncLanguage();assert.equal(feedback().phase,'error');assert.equal(feedback().message,'Choose an image under 30 MB.','error feedback follows the selected language');
  sandbox.language='zh';sandbox.window.BannerTool.syncLanguage();
  await api.loadFiles([file('broken.png')]);assert.ok(api.state.notice);assert.equal(api.state.image,firstImage);assert.equal(api.state.outputs[0],firstOutputs[0]);
  encodeFails=true;await api.loadFiles([file('encode-failure.png')]);encodeFails=false;
  assert.ok(api.state.notice);assert.equal(api.state.image,firstImage);assert.equal(api.state.outputs[0],firstOutputs[0]);assert.equal(api.state.busy,false);
  assert.equal(feedback().phase,'error');assert.match(feedback().message,/生成失败/);assert.equal(reveals.length,revealCount);
  for(const output of firstOutputs)assert.equal(urls.get(output.url),output.blob,'failed replacement keeps existing download URLs');
  const urlsBeforePartialFailure=new Set(urls.keys());failEncodeAt=encodes.length+2;
  await api.loadFiles([file('partial-encode-failure.jpg',1200,600,'image/jpeg')]);failEncodeAt=0;
  assert.equal(api.state.outputs[0],firstOutputs[0]);assert.deepEqual(new Set(urls.keys()),urlsBeforePartialFailure,'a second-output failure releases the first newly generated output URL');
  assert.equal(recorded('generated'),2);assert.equal(recorded('download'),0,'invalid inputs and first/second-output failures must not count');
  const replacement=file('portrait.webp',600,1200,'image/webp');await api.loadFiles([replacement]);
  assert.equal(api.state.file,replacement);assert.equal(api.state.outputs.length,2);
  assert.equal(recorded('generated'),4,'a successful replacement counts two new files');
  for(const output of firstOutputs)assert.equal(revoked.has(output.url),true,'successful replacement releases old output URLs');
  assert.equal(get('#bannerResolutionNote').classList.contains('hidden'),false,'an original narrower than the 645 px game crop displays the warning');
  assert.match(get('#bannerResolutionNote').textContent,/原图较小/);
  sandbox.language='en';sandbox.window.BannerTool.syncLanguage();
  assert.match(get('#bannerResolutionNote').textContent,/needs enlarging/,'the warning follows the selected language');
  assert.equal(recorded('generated'),4,'localizing the resolution warning must not count');
  await api.loadFiles([file('short.png',1000,200)]);
  assert.equal(get('#bannerResolutionNote').classList.contains('hidden'),false,'an original shorter than 201 px displays the warning');
  await api.loadFiles([file('minimum.png',645,201)]);
  assert.equal(get('#bannerResolutionNote').classList.contains('hidden'),true,'the exact 645 x 201 minimum hides the warning');
  assert.equal(get('#bannerResolutionNote').textContent,'');
  assert.equal(recorded('generated'),8,'each successful source upload contributes exactly two files');
  const outputLinks=get('#bannerOutputList').children.map(row=>row.children.find(child=>child.download));
  assert.equal(outputLinks.length,2);for(const link of outputLinks){assert.ok(link);link.click()}
  assert.equal(recorded('download'),2,'each single-file link counts one download request');assert.equal(recorded('generated'),8);
  const currentOutputs=Array.from(api.state.outputs),beforeZipReveals=reveals.length;const zipPending=api.downloadAll();
  assert.equal(feedback().phase,'processing');assert.equal(feedback().message,'Creating ZIP…');await zipPending;
  assert.equal(feedback().phase,'success');assert.equal(reveals.length,beforeZipReveals,'packaging an existing result does not replay its appearance');
  const zip=zips.at(-1);assert.ok(zip,'Download all creates a ZIP');
  assert.equal(zip.files.length,2);assert.deepEqual(zip.files.map(f=>f.name),currentOutputs.map(o=>o.name));
  assert.equal(zip.files[0].blob,currentOutputs[0].blob);assert.equal(zip.files[1].blob,currentOutputs[1].blob);
  assert.ok(downloads.some(d=>/\.zip$/i.test(d.name)),'ZIP should be downloaded');
  assert.equal(recorded('download'),3,'the two-file ZIP counts one download request');assert.equal(recorded('generated'),8,'ZIP assembly does not generate images again');
  zipFails=true;await api.downloadAll();zipFails=false;assert.equal(api.state.notice,'zipError');
  assert.equal(feedback().phase,'error');assert.equal(feedback().message,'Could not create the ZIP. Retry or download each file.');
  assert.equal(recorded('download'),3,'failed ZIP packaging does not count a download');assert.equal(recorded('generated'),8);
  timers.splice(0).forEach(fn=>fn());
  for(const output of currentOutputs)assert.equal(urls.get(output.url),output.blob,'active preview URLs survive download cleanup');
  windowListeners.get('pagehide')({persisted:true});
  for(const output of currentOutputs)assert.equal(urls.get(output.url),output.blob,'back-forward cache preserves download URLs');
  windowListeners.get('pagehide')({persisted:false});
  for(const output of currentOutputs)assert.equal(urls.has(output.url),false,'a final page exit releases download URLs');
  assert.equal(recorded('generated'),8);assert.equal(recorded('download'),3,'page cleanup does not affect aggregate counters');
  // The same decoded source is regenerated to the selected project's actual output contract.
  await api.loadFiles([file('projects.png',1200,600)]);
  const sharedImage=api.state.image,sharedFile=api.state.file;
  for(const [id,width] of [['hapi',680],['yari',772],['4fun',680]]){
    const oldOutputs=Array.from(api.state.outputs),count=recorded('generated'),before=encodes.length;
    await projectButton(id).click();assertSelected(id);
    assert.equal(api.state.image,sharedImage,'switching projects reuses the decoded source');assert.equal(api.state.file,sharedFile);
    assert.equal(api.state.outputs.length,1);const output=api.state.outputs[0];
    assert.deepEqual([output.width,output.height],[width,200]);assert.equal(output.blob.type,'image/webp');assert.match(output.name,new RegExp(`${id}.*${width}x200\\.webp$`));
    assert.equal(encodes.length,before+1);assert.deepEqual([encodes.at(-1).width,encodes.at(-1).height],[width,200]);
    assert.equal(encodes.at(-1).canvas.getContext('2d').operations.filter(op=>op[0]==='drawImage').length,1,'single-project banners have no Hapi Ludo frame');
    assert.equal(get('#roomBannerCanvas').width,width);assert.equal(get('#roomBannerCanvas').height,200);
    assert.equal(get('#bannerGamePreview').classList.contains('hidden'),true,'single-output projects hide the game preview');
    assert.equal(get('#bannerOutputList').children.length,1);assert.match(projectSpecs(),new RegExp(`${width}\\s*×\\s*200`));
    assert.equal(get('#bannerStatus').textContent,'1 file ready');
    assert.equal(recorded('generated'),count+1);for(const old of oldOutputs)assert.equal(revoked.has(old.url),true);
    const keep=output,keepEncodes=encodes.length;await projectButton(id).click();assert.equal(api.state.outputs[0],keep);assert.equal(encodes.length,keepEncodes,'selecting the current project keeps its generated result');
    const beforeZip=recorded('download');await api.downloadAll();assert.equal(zips.at(-1).files.length,1);assert.equal(zips.at(-1).files[0].blob,output.blob);assert.equal(recorded('download'),beforeZip+1);
  }
  const fourfunOutput=api.state.outputs[0];sandbox.language='zh';sandbox.window.BannerTool.syncLanguage();
  assert.equal(get('#bannerStatus').textContent,'已生成 1 个文件');assert.equal(api.state.outputs[0],fourfunOutput);
  sandbox.language='en';sandbox.window.BannerTool.syncLanguage();
  // Busy project switches are ignored and a failed switch preserves the visible project and downloads.
  const beforeFailure=recorded('generated');encodeFails=true;await api.selectProject(api.projects.find(project=>project.id==='hapi'));encodeFails=false;
  assertSelected('4fun');assert.equal(api.state.outputs[0],fourfunOutput);assert.equal(urls.get(fourfunOutput.url),fourfunOutput.blob);assert.equal(recorded('generated'),beforeFailure);assert.equal(feedback().phase,'error');
  let finish;holdEncode=new Promise(resolve=>finish=resolve);const switchPending=api.selectProject(api.projects.find(project=>project.id==='hapi-ludo'));
  await new Promise(setImmediate);assert.equal(api.state.busy,true);assert.ok(get('#bannerProjectCatalog').children.every(button=>button.disabled),'all project cards lock during generation');
  await api.selectProject(api.projects.find(project=>project.id==='yari'));assertSelected('4fun');
  finish();await switchPending;holdEncode=null;assertSelected('hapi-ludo');assert.equal(api.state.outputs.length,2);assert.equal(get('#bannerGamePreview').classList.contains('hidden'),false);
  assert.deepEqual(Array.from(api.state.outputs,output=>[output.width,output.height]),[[640,200],[684,240]]);assert.equal(get('#roomBannerCanvas').width,640);
  assert.equal(get('#bannerStatus').textContent,'2 files ready');assert.ok(get('#bannerProjectCatalog').children.every(button=>!button.disabled));
  assert.equal(recorded('generated'),beforeFailure+2);assert.equal(revoked.has(fourfunOutput.url),true);
  await api.downloadAll();assert.equal(zips.at(-1).files.length,2);
  compressionMode='lossless';docListeners.get('webp:mode-change')();
  for(let i=0;i<10&&api.state.busy;i++)await new Promise(setImmediate);
  assert.equal(api.state.outputs.length,2);assert.ok(api.state.outputs.every(file=>file.mode==='lossless'),'active Banner results regenerate from the source in the new profile');
  const strictSource=api.state.image,strictEncodes=encodes.length;sandbox.location.hash='#resources';compressionMode='high';docListeners.get('webp:mode-change')();assert.equal(api.state.outputs.length,0,'inactive Banner downloads are invalidated immediately');assert.equal(encodes.length,strictEncodes,'inactive Banner does not do hidden encoding');
  sandbox.location.hash='#banners';windowListeners.get('hashchange')();for(let i=0;i<10&&api.state.busy;i++)await new Promise(setImmediate);
  assert.ok(api.state.outputs.every(file=>file.mode==='high'));assert.equal(api.state.image,strictSource,'mode changes retain and reuse the source image');
  sandbox.navigator={hardwareConcurrency:8};
  const priorCount=recorded('generated'),priorEncodes=encodes.length;
  let release;
  holdEncode=new Promise(resolve=>release=resolve);
  const both=api.loadFiles([file('same.png'),file('same.jpg',620,410,'image/jpeg'),file('broken.png'),file('notes.txt',1,1,'text/plain')]);
  await new Promise(setImmediate);
  assert.equal(encodes.length,priorEncodes+4,'two sources and both outputs are enqueued before any encode can finish');
  release();await both;holdEncode=null;
  assert.equal(recorded('generated'),priorCount+4);
  assert.equal(api.state.outputs.length,4);
  assert.equal(api.state.groups.length,2);
  assert.ok(api.state.groups.every(group=>group.image===null),'a batch does not keep decoded full-size images in memory');
  assert.equal(api.state.failures.length,2);
  assert.match(text(get('#bannerFailuresList')),/broken\.png.*notes\.txt/);
  const beforePreview=encodes.length;
  api.selectSource(1);assert.equal(get('#bannerFileName').textContent,'same.jpg');
  assert.equal(encodes.length,beforePreview,'switching batch previews does not encode');
  await api.downloadAll();
  assert.equal(zips.at(-1).files.length,4);
  assert.equal(new Set(zips.at(-1).files.map(file=>file.name)).size,4);
  assert.equal(zips.at(-1).options.compression,'STORE');
  assert.match(zips.at(-1).files[2].name,/^same-2-/);
  await projectButton('hapi').click();
  assert.equal(api.state.outputs.length,2);
  assert.equal(api.state.file.name,'same.jpg','a project change preserves the active source');
  assert.ok(api.state.outputs.every(output=>output.width===680&&output.height===200));
  assert.equal(api.state.failures.length,2,'regeneration preserves the import error list');
  const beforeInvalid=api.state.outputs[0];
  await api.loadFiles([file('broken.png'),file('notes.txt',1,1,'text/plain')]);
  assert.equal(api.state.outputs[0],beforeInvalid,'a fully failed import preserves the previous batch');
  const last=Array.from(api.state.outputs);windowListeners.get('pagehide')({persisted:false});for(const output of last)assert.equal(urls.has(output.url),false);
  console.log('PASS: loading/processing/committed-success/error feedback and localization; reveal only on a new committed result; centered cover crop including extreme ratios, live FileList, two profile-aware WebP canvas sizes, game overlay/rounded inner crop, CSS-only black/transparent preview switch, source-resolution warning boundaries and language, invalid/decode/encode rollback, URL cleanup, language URL reuse, four shared project cards and preupload dimensions, transactional regeneration and project-specific WebP dimensions, retained source, one/two-file ZIP, busy locks, project rollback, committed-only generation and single/ZIP download counts.');
})().catch(error=>{console.error(error);process.exitCode=1});
