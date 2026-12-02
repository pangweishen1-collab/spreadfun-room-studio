/* Project-specific banners, rendered and compressed entirely on this device. */
(() => {
  'use strict';
  const $=selector=>document.querySelector(selector);
  const copy={
    "zh": {
      "black": "黑色",
      "transparent": "透明",
      "previewBackground": "游戏 Banner 预览背景",
      "help": "使用说明",
      "helpTitle": "Banner 使用说明",
      "close": "关闭",
      "helpDescription": "在 GPT 生图时，请写明图片的宽高比为 {ratio}:1。",
      "helpPrompt": "请生成一张 Banner 图片，宽高比为 {ratio}:1。",
      "helpFollowup": "选择项目并上传一张或多张图片。工具会自动居中裁切，并按项目尺寸导出 WebP。",
      "title": "Banner 生产工具",
      "preview": "Banner 预览",
      "drop": "点击、拖入或粘贴 Banner 图片",
      "hint": "支持批量处理 PNG、JPG、WebP，最多 30 张",
      "pasteHint": "支持复制粘贴，按 ⌘V / Ctrl+V 上传",
      "upload": "上传图片",
      "replace": "替换图片",
      "room": "房间 Banner",
      "game": "游戏 Banner",
      "privacy": "文件仅在本地处理，不会上传至服务器。",
      "output": "输出文件",
      "compression": "高清压缩 WebP · 清晰度优先",
      "smallSource": "原图较小，放大后可能变模糊。建议上传至少 {width} × {height} px 的原图。",
      "encoderError": "WebP 编码组件未能加载，请刷新后重试。",
      "empty": "上传图片后自动生成",
      "downloadAll": "下载全部 · ZIP",
      "download": "下载",
      "noFile": "尚未选择文件",
      "loading": "正在生成…",
      "importing": "正在读取图片…",
      "processing": "正在生成并压缩…",
      "packaging": "正在打包…",
      "ready": "已生成 {count} 个文件",
      "typeError": "请选择 PNG、JPG 或 WebP 图片。",
      "fileCount": "一次最多选择 30 张图片。",
      "source": "预览图片",
      "skipped": "有 {count} 张图片未生成",
      "sizeError": "请选择 30 MB 以内的图片。",
      "loadError": "图片无法读取，请更换文件。",
      "pixelError": "图片尺寸过大，请使用 4000 万像素以内的图片。",
      "exportError": "生成失败，请重试。",
      "frameError": "游戏外框未能加载，请刷新后重试。",
      "zipError": "打包失败，请重试或分别下载。",
      "projects": "选择项目规范",
      "select": "选择",
      "banner": "Banner"
    },
    "en": {
      "black": "Black",
      "transparent": "Transparent",
      "previewBackground": "Game banner preview background",
      "help": "Usage guide",
      "helpTitle": "Banner usage guide",
      "close": "Close",
      "helpDescription": "When generating a banner in GPT, specify a {ratio}:1 aspect ratio (width:height).",
      "helpPrompt": "Generate a banner image with a {ratio}:1 aspect ratio.",
      "helpFollowup": "Choose a project and upload one or more images. The tool crops each image centrally and exports the project’s sizes as WebP files.",
      "title": "Banner maker",
      "preview": "Banner preview",
      "drop": "Click, drop or paste banner images",
      "hint": "Batch process up to 30 PNG, JPG or WebP images",
      "pasteHint": "Paste with ⌘V / Ctrl+V to upload",
      "upload": "Upload image",
      "replace": "Replace images",
      "room": "Room banner",
      "game": "Game banner",
      "privacy": "Processed locally. Your files never leave this device.",
      "output": "Output files",
      "compression": "High-quality WebP · Clarity first",
      "smallSource": "This image needs enlarging and may look soft. Use an original image of at least {width} × {height} px.",
      "encoderError": "Could not load the WebP encoder. Refresh and try again.",
      "empty": "Upload an image to create banners",
      "downloadAll": "Download all · ZIP",
      "download": "Download",
      "noFile": "No file selected",
      "loading": "Creating banners…",
      "importing": "Reading image…",
      "processing": "Creating and compressing…",
      "packaging": "Creating ZIP…",
      "ready": "{count} file(s) ready",
      "typeError": "Choose a PNG, JPG or WebP image.",
      "fileCount": "Choose up to 30 images at a time.",
      "source": "Preview image",
      "skipped": "{count} image(s) could not be processed",
      "sizeError": "Choose an image under 30 MB.",
      "loadError": "Could not read this image. Try another file.",
      "pixelError": "Choose an image with no more than 40 million pixels.",
      "exportError": "Could not create the banners. Please try again.",
      "frameError": "Could not load the game frame. Refresh and try again.",
      "zipError": "Could not create the ZIP. Retry or download each file.",
      "projects": "Choose project specifications",
      "select": "Select",
      "banner": "Banner"
    }
  };
  const projects=[
    {id:'hapi-ludo',name:'Hapi Ludo',outputs:[{kind:'room',width:640,height:200},{kind:'game',width:684,height:240}]},
    {id:'hapi',name:'Hapi',outputs:[{kind:'room',width:680,height:200}]},
    {id:'yari',name:'Yari',outputs:[{kind:'room',width:772,height:200}]},
    {id:'4fun',name:'4Fun',outputs:[{kind:'room',width:680,height:200}]}
  ];
  const gameCrop={width:645,height:201};
  const t=key=>(copy[language]||copy.en)[key];
  const readyText=()=>language==='zh'?t('ready').replace('{count}',state.outputs.length):`${state.outputs.length} ${state.outputs.length===1?'file':'files'} ready`;
  const outputTitle=kind=>t(kind==='room'&&state.project.id!=='hapi-ludo'?'banner':kind);
  const webpMode=()=>window.FunWebP?.getMode?.()||'high';
  const state={outputMode:null,modeRefresh:false,project:projects[0],image:null,file:null,groups:[],activeIndex:0,failures:[],outputs:[],busy:false,notice:null,phase:'empty',busyMessage:null,previewBackground:'black'};
  let template,templatePending;
  function cropRect(iw,ih,tw,th){
    const scale=Math.max(tw/iw,th/ih),sw=tw/scale,sh=th/scale;
    return {sx:(iw-sw)/2,sy:(ih-sh)/2,sw,sh};
  }
  function drawCover(ctx,image,x,y,width,height){
    const crop=cropRect(image.naturalWidth,image.naturalHeight,width,height);
    ctx.drawImage(image,crop.sx,crop.sy,crop.sw,crop.sh,x,y,width,height);
  }
  function readImage(src,errorKey){
    return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(new Error(errorKey));image.src=src});
  }
  function drawBanners(image,frame,project){
    const spec=project.outputs[0],room=document.createElement('canvas');room.width=spec.width;room.height=spec.height;
    const rc=room.getContext('2d');rc.imageSmoothingEnabled=true;rc.imageSmoothingQuality='high';drawCover(rc,image,0,0,spec.width,spec.height);
    const renders=[{...spec,canvas:room}];
    if(project.outputs.length===1)return renders;
    const game=document.createElement('canvas');game.width=684;game.height=240;
    const gc=game.getContext('2d');gc.imageSmoothingEnabled=true;gc.imageSmoothingQuality='high';gc.drawImage(frame,0,0,684,240);
    // The supplied frame has a solid placeholder. Replace only its interior,
    // leaving the original 3px rim over the edges of the 645×201 image crop.
    gc.save();gc.beginPath();gc.roundRect(22.5,21,639,195,27);gc.clip();drawCover(gc,image,19.5,18,gameCrop.width,gameCrop.height);gc.restore();
    return [...renders,{kind:'game',width:684,height:240,canvas:game}];
  }
  function setNotice(key){
    state.notice=key;$('#bannerNotice').textContent=key?t(key):'';$('#bannerNotice').classList.toggle('hidden',!key);
    if(key){state.phase='error';syncControls()}
  }
  function syncControls(){
    for(const id of ['#bannerUpload','#bannerReplace','#bannerInput','#bannerSourceSelect'])$(id).disabled=state.busy;
    $('#bannerProjectCatalog').querySelectorAll('[data-project]').forEach(button=>{button.disabled=state.busy;button.setAttribute('aria-pressed',String(button.dataset.project===state.project.id))});
    $('#bannerDownloadAll').disabled=state.busy||!state.outputs.length;
    $('#bannerDropzone').setAttribute('aria-busy',String(state.busy));
    for(const id of ['#bannerUpload','#bannerDownloadAll'])$(id).setAttribute('aria-busy',String(state.busy));
    $('#bannerStatus').textContent=state.busy?t(state.busyMessage||'loading'):state.outputs.length?readyText():t('noFile');
    $('#bannerOutputCount').textContent=String(state.outputs.length);
    const messageKey=state.notice||(state.busy?state.busyMessage:state.phase==='success'?'ready':null);
    window.FunToolkitUI?.setState('banner',{phase:state.phase,message:messageKey?(messageKey==='ready'?readyText():t(messageKey)):undefined});
  }
  function renderOutputs(){
    const list=$('#bannerOutputList');list.replaceChildren();
    $('#bannerOutputEmpty').classList.toggle('hidden',!!state.outputs.length);
    const specs=$('#bannerOutputSpecs');specs.replaceChildren();specs.classList.toggle('hidden',!!state.outputs.length);
    $('#bannerSelectedProject').textContent=state.project.name;
    for(const spec of state.project.outputs){
      const row=document.createElement('div');row.className='banner-output-spec';
      const title=document.createElement('strong'),dimensions=document.createElement('span');title.textContent=outputTitle(spec.kind);dimensions.textContent=`${spec.width} × ${spec.height} px`;row.append(title,dimensions);specs.append(row);
    }
    list.classList.toggle('banner-output-batch',state.groups.length>1);
    for(const file of state.outputs){
      const row=document.createElement('div');row.className='banner-output';
      const info=document.createElement('div'),title=document.createElement('strong'),meta=document.createElement('span');
      title.textContent=state.groups.length>1?`${file.sourceName} · ${outputTitle(file.kind)}`:outputTitle(file.kind);meta.textContent=`${file.width} × ${file.height} px · ${(file.blob.size/1024).toFixed(1)} KB · ${file.mode==='lossless'?(language==='zh'?'严格无损':'Exact lossless'):(language==='zh'?'高清压缩':'High quality')}`;
      info.append(title,meta);
      const link=document.createElement('a');link.className='download';link.href=file.url;link.download=file.name;link.textContent=t('download');link.setAttribute('aria-label',t('download')+' '+title.textContent);
      link.addEventListener('click',()=>window.Hub?.record('banner','download'));
      row.append(info,link);list.append(row);
    }
  }
  function setPreviewBackground(value){
    if(value!=='black'&&value!=='transparent')return;
    state.previewBackground=value;
    $('#gameBannerPreview').dataset.background=value;
    $('#bannerPreviewBlack').setAttribute('aria-pressed',String(value==='black'));
    $('#bannerPreviewTransparent').setAttribute('aria-pressed',String(value==='transparent'));
  }
  function syncLanguage(){
    document.querySelectorAll('[data-banner-i18n]').forEach(el=>el.textContent=t(el.dataset.bannerI18n));
    $('#bannerProjectCatalog').querySelectorAll('[data-project]').forEach(button=>{const project=projects.find(item=>item.id===button.dataset.project);button.setAttribute('aria-label',`${t('select')} ${project.name}`)});
    const compression=document.querySelector('[data-banner-i18n="compression"]');if(compression)compression.textContent=webpMode()==='lossless'?(language==='zh'?'严格无损 WebP · 像素完全保留':'Exact lossless WebP · Pixels preserved'):t('compression');
    const spec=state.project.outputs[0],ratio=state.project.id==='hapi-ludo'?'3.3':String(spec.width/spec.height);
    for(const key of ['helpDescription','helpPrompt'])document.querySelector(`[data-banner-i18n="${key}"]`).textContent=t(key).replace('{ratio}',ratio);
    $('#bannerRoomTitle').textContent=outputTitle('room');$('#bannerRoomSize').textContent=`${spec.width} × ${spec.height} px`;
    $('#bannerGamePreview').classList.toggle('hidden',state.project.outputs.length===1);
    $('#bannerDropzone').setAttribute('aria-label',t('drop'));
    $('#bannerPreviewBackground').setAttribute('aria-label',t('previewBackground'));setPreviewBackground(state.previewBackground);
    $('#roomBannerCanvas').setAttribute('aria-label',outputTitle('room'));$('#gameBannerCanvas').setAttribute('aria-label',t('game'));
    const sourceSelect=$('#bannerSourceSelect');
    $('#bannerSourceControl').classList.toggle('hidden',state.groups.length<2);
    const options=state.groups.map(({file},index)=>{
      const option=document.createElement('option');option.value=String(index);
      option.textContent=`${index+1}. ${file.name}`;return option;
    });
    sourceSelect.replaceChildren(...options);sourceSelect.value=String(state.activeIndex);
    $('#bannerBatchErrors').classList.toggle('hidden',!state.failures.length);
    $('#bannerFailuresTitle').textContent=t('skipped').replace('{count}',state.failures.length);
    $('#bannerFailuresList').replaceChildren(...state.failures.map(({file,error})=>{
      const item=document.createElement('li');item.textContent=`${file.name} · ${t(error)}`;return item;
    }));
    updateSourceMetadata();
    setNotice(state.notice);renderOutputs();syncControls();
  }
  function updateSourceMetadata(){
    const spec=state.project.outputs[0];
    if(state.image)$('#bannerFileMeta').textContent=`${state.image.naturalWidth} × ${state.image.naturalHeight} px`;
    const minimumWidth=state.project.outputs.length===2?Math.max(spec.width,gameCrop.width):spec.width;
    const minimumHeight=state.project.outputs.length===2?Math.max(spec.height,gameCrop.height):spec.height;
    const small=!!state.image&&(state.image.naturalWidth<minimumWidth||state.image.naturalHeight<minimumHeight);
    $('#bannerResolutionNote').textContent=small?t('smallSource').replace('{width}',minimumWidth).replace('{height}',minimumHeight):'';$('#bannerResolutionNote').classList.toggle('hidden',!small);
  }
  function prepareProject(project){
    if(project.outputs.length===2&&!templatePending){
      templatePending=readImage('assets/game-banner-frame.webp','frameError')
        .then(frame=>{template=frame})
        .catch(error=>{templatePending=null;throw error});
    }
    return Promise.all([prepareBannerWebP(),project.outputs.length===2?templatePending:undefined]);
  }
  async function createOutputs(image,file,base,project,mode){
    // The shared WebP pool bounds work off the main thread.
    const results=await Promise.allSettled(drawBanners(image,template,project).map(async render=>{
      const original=render.kind==='room'&&image.naturalWidth===render.width&&image.naturalHeight===render.height?file:undefined;
      const blob=await canvasToWebP(render.canvas,{mode,original});
      return {...render,mode,blob,sourceName:file.name,name:`${base}-${project.id}-${render.kind}-banner-${render.width}x${render.height}.webp`};
    }));
    const failure=results.find(result=>result.status==='rejected');
    if(failure)throw failure.reason;
    if(mode!==webpMode())throw new Error('modeChanged');
    return results.map(({value})=>value);
  }
  function validationError(file){
    if(!/\.(png|jpe?g|webp)$/i.test(file.name)||(file.type&&!/^image\/(png|jpeg|webp)$/.test(file.type)))return 'typeError';
    if(file.size>30*1024*1024)return 'sizeError';
    return null;
  }
  function errorKey(error){return copy.en[error.message]?error.message:'exportError'}
  async function renderSource(source,project,mode,prepared,retainImage){
    const {file,base}=source;
    const invalid=validationError(file);
    if(invalid)throw new Error(invalid);
    let image=source.image,url;
    try{
      if(!image){url=URL.createObjectURL(file);image=await readImage(url,'loadError');}
      if(!image.naturalWidth||!image.naturalHeight)throw new Error('loadError');
      if(image.naturalWidth*image.naturalHeight>40000000)throw new Error('pixelError');
      await prepared;
      if(mode!==webpMode())throw new Error('modeChanged');
      if(state.phase==='loading'){state.phase='processing';state.busyMessage='processing';syncControls();}
      const outputs=createOutputs(image,file,base,project,mode);
      const {naturalWidth,naturalHeight}=image;
      const cachedImage=retainImage?image:null;
      image=null;
      if(url){URL.revokeObjectURL(url);url=null;}
      return {file,base,image:cachedImage,naturalWidth,naturalHeight,outputs:await outputs};
    }finally{if(url)URL.revokeObjectURL(url);}
  }
  function sourceNames(files){
    const used=new Set();
    return files.map(file=>{
      const stem=file.name.replace(/\.[^.]+$/,'').replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').normalize('NFC')||'banner';
      let base=stem;
      for(let number=2;used.has(base.toLowerCase());number++)base=`${stem}-${number}`;
      used.add(base.toLowerCase());
      return {file,base};
    });
  }
  async function processSources(sources,project,progress){
    const mode=webpMode(),retainImage=sources.length===1;
    const prepared=sources.some(({file})=>!validationError(file))?prepareProject(project):Promise.resolve();
    // An invalid image may finish validation before a shared component loads.
    prepared.catch(()=>{});
    const hardware=Number(globalThis.navigator?.hardwareConcurrency)||2;
    const memory=Number(globalThis.navigator?.deviceMemory);
    const width=hardware>=4&&!(memory>0&&memory<=2)?2:1;
    const groups=[],failures=[];
    for(let index=0;index<sources.length;index+=width){
      const chunk=sources.slice(index,index+width);
      const results=await Promise.allSettled(chunk.map(source=>renderSource(source,project,mode,prepared,retainImage).finally(()=>progress?.advance())));
      for(const [offset,result] of results.entries()){
        if(result.status==='fulfilled')groups.push(result.value);
        else if(result.reason.message==='modeChanged')throw result.reason;
        else failures.push({file:chunk[offset].file,error:errorKey(result.reason)});
      }
      if(mode!==webpMode())throw new Error('modeChanged');
    }
    return {groups,failures};
  }
  function selectSource(index){
    const group=state.groups[index];
    if(!group)return;
    state.activeIndex=index;state.file=group.file;state.image=group.image||group;
    for(const output of group.outputs){
      const canvas=$(output.kind==='room'?'#roomBannerCanvas':'#gameBannerCanvas');
      canvas.width=output.width;canvas.height=output.height;canvas.getContext('2d').drawImage(output.canvas,0,0);
    }
    $('#bannerFileName').textContent=group.file.name;$('#bannerFileName').title=group.file.name;
    updateSourceMetadata();
  }
  function commitOutputs(groups,project,index,failures){
    const fresh=groups.flatMap(group=>group.outputs);
    for(const output of fresh)output.url=URL.createObjectURL(output.blob);
    for(const output of state.outputs)URL.revokeObjectURL(output.url);
    state.project=project;state.groups=groups;state.failures=failures;state.outputs=fresh;
    state.outputMode=fresh[0].mode;state.phase='success';
    selectSource(index);
    $('#bannerEmpty').classList.add('hidden');$('#bannerPreviews').classList.remove('hidden');$('#bannerSourcebar').classList.remove('hidden');
    $('#bannerDropzone').classList.remove('upload-ready');$('#bannerDropzone').classList.add('has-banners');$('#bannerDropzone').removeAttribute('role');$('#bannerDropzone').removeAttribute('tabindex');
    syncLanguage();
    window.FunToolkitUI?.reveal($('#bannerPreviews'));window.FunToolkitUI?.reveal($('#bannerOutputList'));
    window.Hub?.record('banner','generated',fresh.length);
  }
  async function generate(sources,project,{upload=false}={}){
    const progress=upload?window.UploadProgress?.begin(sources.length):undefined;
    state.busy=true;state.phase=upload?'loading':'processing';
    state.busyMessage=upload?'importing':'processing';setNotice(null);syncControls();
    try{
      const {groups,failures}=await processSources(sources,project,progress);
      if(!groups.length||!upload&&failures.length){setNotice(failures[0]?.error||'exportError');return;}
      commitOutputs(groups,project,upload?0:state.activeIndex,upload?failures:state.failures);
    }catch(error){
      if(error.message!=='modeChanged')setNotice(errorKey(error));
    }finally{
      progress?.finish();state.busy=false;state.busyMessage=null;syncControls();
      if(state.modeRefresh)refreshCompression();
    }
  }
  async function selectProject(project){
    if(state.busy||project===state.project&&state.outputs.length&&state.outputMode===webpMode())return;
    if(!state.groups.length){state.project=project;state.phase='empty';setNotice(null);syncLanguage();return;}
    return generate(state.groups,project);
  }
  async function loadFiles(files){
    if(state.busy)return;
    const selected=Array.from(files);
    if(!selected.length)return;
    if(selected.length>30){setNotice('fileCount');return;}
    const firstError=validationError(selected[0]);
    if(selected.length===1&&firstError){setNotice(firstError);return;}
    return generate(sourceNames(selected),state.project,{upload:true});
  }
  async function refreshCompression(){
    if(state.busy||location.hash!=='#banners')return;
    state.modeRefresh=false;
    if(!state.groups.length||state.outputs.length&&state.outputMode===webpMode())return;
    return generate(state.groups,state.project);
  }
  document.addEventListener('webp:mode-change',()=>{
    state.modeRefresh=state.busy||state.groups.length>0;
    for(const file of state.outputs)URL.revokeObjectURL(file.url);
    state.outputs=[];state.outputMode=null;
    syncLanguage();if(!state.busy)refreshCompression();
  });
  async function downloadAll(){
    if(state.busy||!state.outputs.length)return;const mode=webpMode();
    state.busy=true;state.phase='processing';state.busyMessage='packaging';setNotice(null);syncControls();let url;
    try{
      const zip=new JSZip();for(const file of state.outputs)zip.file(file.name,file.blob);
      const blob=await zip.generateAsync({type:'blob',compression:'STORE'});if(mode!==webpMode())return;url=URL.createObjectURL(blob);
      const link=document.createElement('a');link.href=url;link.download='Fun-Toolkit-Banners.zip';link.hidden=true;document.body.append(link);link.click();window.Hub?.record('banner','download');link.remove();
      state.phase='success';
      // Leave the browser time to start reading the downloadable Blob.
      const downloadUrl=url;setTimeout(()=>URL.revokeObjectURL(downloadUrl),60000);url=null;
    }catch(error){setNotice('zipError')}
    finally{if(url)URL.revokeObjectURL(url);state.busy=false;state.busyMessage=null;syncControls();if(state.modeRefresh)refreshCompression()}
  }
  $('#bannerPreviewBlack').addEventListener('click',()=>setPreviewBackground('black'));
  $('#bannerPreviewTransparent').addEventListener('click',()=>setPreviewBackground('transparent'));
  const helpDialog=$('#bannerHelpDialog');
  $('#bannerHelpButton').addEventListener('click',()=>helpDialog.showModal());
  $('#bannerHelpClose').addEventListener('click',()=>helpDialog.close());
  const input=$('#bannerInput'),dropzone=$('#bannerDropzone');
  function openPicker(){
    if(state.busy)return;
    input.click();
    void prepareProject(state.project).catch(()=>{});
  }
  for(const id of ['#bannerUpload','#bannerReplace'])$(id).addEventListener('click',event=>{event.stopPropagation();openPicker()});
  input.addEventListener('change',event=>{loadFiles(event.target.files);event.target.value=''});
  dropzone.addEventListener('click',()=>{if(!state.image)openPicker()});
  dropzone.addEventListener('keydown',event=>{if(event.target===dropzone&&!state.image&&(event.key==='Enter'||event.key===' ')){event.preventDefault();openPicker()}});
  $('#bannerSourceSelect').addEventListener('change',event=>selectSource(Number(event.target.value)));
  const active=()=>location.hash==='#banners';
  window.UploadPaste?.register({zone:dropzone,isActive:active,isBusy:()=>state.busy,onFiles:loadFiles});
  document.addEventListener('dragover',event=>{if(active()&&Array.from(event.dataTransfer?.types||[]).includes('Files')){event.preventDefault();dropzone.classList.add('drag')}});
  document.addEventListener('dragleave',event=>{if(!event.relatedTarget)dropzone.classList.remove('drag')});
  document.addEventListener('drop',event=>{dropzone.classList.remove('drag');if(active()&&event.dataTransfer?.files.length){event.preventDefault();return loadFiles(event.dataTransfer.files)}});
  window.addEventListener('hashchange',()=>{dropzone.classList.remove('drag');if(active()&&(state.modeRefresh||state.image&&state.outputMode!==webpMode()))refreshCompression()});
  $('#bannerDownloadAll').addEventListener('click',downloadAll);
  window.addEventListener('pagehide',event=>{if(!event.persisted)state.outputs.forEach(file=>URL.revokeObjectURL(file.url))});
  window.BannerTool={syncLanguage};
  window.ProjectSelector.render($('#bannerProjectCatalog'),projects,{getName:project=>project.name,selectLabel:t('select'),selectedId:state.project.id,onSelect:selectProject});
  syncLanguage();
})();
