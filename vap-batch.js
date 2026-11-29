(function(){
  'use strict';

  const copy = {
    zh:{
      title:'批量调整 VAP', open:'批量处理', close:'关闭', queue:'视频队列', add:'继续添加', remove:'移出队列',
      empty:'添加要处理的 MP4。', position:'视频位置', offset:'上下位置', applyPosition:'同步位置到全部',
      mask:'共用遮罩', enable:'启用上下渐变', time:'预览时间', canvas:'拖动画面调整上下位置',
      convert:'转换并下载 ZIP', retry:'重试未完成视频', cancel:'取消转换', download:'下载已完成 ZIP',
      pending:'待转换', reading:'正在读取…', rendering:'正在处理', done:'已完成', failed:'失败',
      ready:'遮罩同步应用到所有视频。', readyRoom:'拖动画面可分别调整每段视频的位置。',
      packed:'ZIP 已生成', packing:'正在生成 ZIP…', cancelled:'已取消，已完成的视频可下载。',
      invalid:'请选择 MP4，每段不超过 200 MB。', previewError:'无法预览此视频。',
    },
    en:{
      title:'Batch VAP adjustments', open:'Batch processing', close:'Close', queue:'Video queue', add:'Add videos', remove:'Remove from queue',
      empty:'Add MP4 videos to process.', position:'Video placement', offset:'Vertical position', applyPosition:'Apply position to all',
      mask:'Shared mask', enable:'Enable vertical feathering', time:'Preview time', canvas:'Drag to move the video vertically',
      convert:'Convert and download ZIP', retry:'Retry unfinished videos', cancel:'Cancel conversion', download:'Download completed ZIP',
      pending:'Pending', reading:'Reading…', rendering:'Processing', done:'Completed', failed:'Failed',
      ready:'Mask changes apply to every video.', readyRoom:'Drag to position each video independently.',
      packed:'ZIP is ready', packing:'Creating ZIP…', cancelled:'Cancelled. Completed videos are ready to download.',
      invalid:'Choose MP4 files under 200 MB each.', previewError:'Could not preview this video.',
    },
  };
  const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
  const percent=value=>Number((value*100).toFixed(1));
  const formatTime=seconds=>seconds.toFixed(2)+' s';
  const profileSignature=({maskFile,verticalMask,...settings})=>JSON.stringify(settings);
  const protocol=()=>import('./vap-protocol.mjs?v=20261111-official-pack');
  let blankPortrait;
  function transparentPortrait(){
    return blankPortrait ||= new Promise((resolve,reject)=>{
      const canvas=document.createElement('canvas');canvas.width=canvas.height=1;
      canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('PNG unavailable')),'image/png');
    }).catch(error=>{blankPortrait=null;throw error});
  }
  async function nativeSlots(config,videoOffsetY){
    const slots=config?.src||[];
    if(!slots.length)return [];
    const blank=slots.some(src=>src.srcType==='img')?await transparentPortrait():null;
    return slots.map(src=>{
      const tag=String(src.srcTag).replace(/^\[|\]$/g,''),id='source-'+src.srcId;
      if(src.srcType==='img')return {id,tag,type:'image',sourceId:String(src.srcId),file:blank,defaultAvatar:true,offsetY:videoOffsetY};
      const style=src.fontStyle?.font||src.fontStyle||'';
      const font=Number(String(style).match(/(?:^|\s)(\d+(?:\.\d+)?)px(?:\s|$)/)?.[1]);
      const color=[src.color,src.fontStyle?.color].find(value=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value))||'#ffffff';
      const text=config.funToolkit?.resourceDefaults?.[tag]||tag;
      return {id,tag,type:'text',sourceId:String(src.srcId),text,fontSize:clamp(font||Math.round(src.h*.75),8,256),color,offsetY:videoOffsetY};
    });
  }
  function folderNames(files){
    const used=new Set();
    return files.map(({file})=>{
      const base=file.name.replace(/\.mp4$/i,'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/^[.\s]+|[.\s]+$/g,'').slice(0,88)||'video';
      let name=base,index=2;
      while(used.has(name.toLowerCase()))name=base+'-'+index++;
      used.add(name.toLowerCase());return name+'_vap';
    });
  }

  function create(api){
    const $=id=>api.root.querySelector('#vapBatch'+id),dialog=$('Dialog');
    if(!dialog)return null;
    const canvas=$('Canvas'),guides=$('Guides'),input=$('Input'),list=$('Files');
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const video=document.createElement('video');
    video.muted=true;video.playsInline=true;video.preload='auto';
    let lang='zh',profile=null,mask=null,active=null,activeUrl=null,sourceToken=0,previewReady=false,previewError='',previewSource=null;
    let task=null,packing=false,status='',progress=0,drag=null,revision=0,raf=0,painting=false,dirty=false;
    const items=[],fields=[];
    const t=key=>copy[lang][key]||api.t(key);
    const locked=()=>!!task||packing;
    const updateNeeded=()=>items.some(item=>!item.result);
    const readyItems=()=>items.filter(item=>item.result);
    function sync(){
      const ready=!!active&&!!active.media&&previewReady,hasMask=profile&&!profile.room,lock=locked();
      for(const id of ['Open','OpenEmpty'])$(id).textContent=t('open')+(items.length?' · '+items.length:'');
      $('Current').textContent=active?.file.name||t('empty');$('Current').title=active?.file.name||'';
      $('Specs').textContent=profile?api.t(profile.room?'outputRoom':'outputGift')+' · '+profile.videoCodec.toUpperCase().replace('AVC','H.264').replace('HEVC','H.265')+' · CRF '+(profile.crf??'—'):'';
      $('Close').disabled=lock;$('Add').disabled=lock;
      $('Offset').disabled=!ready||lock;$('Offset').value=percent(active?.videoOffsetY||0);
      $('OffsetValue').textContent=$('Offset').value+'%';
      $('ApplyOffset').disabled=!ready||lock||items.length<2;
      $('Time').disabled=!ready||lock;
      $('Mask').hidden=!hasMask;$('Mask').disabled=lock;
      $('MaskEnabled').checked=!!mask?.enabled;
      guides.hidden=!hasMask||!mask.enabled||!ready;
      for(const {key,id,line,handle,range,readout,label} of fields){
        const value=mask?.[key]??0,[min,max]=mask?api.maskBounds(key,mask):[0,1];
        line.style.top=percent(value)+'%';handle.style.transform=value===0?'none':value===1?'translateY(-100%)':'translateY(-50%)';
        handle.disabled=lock;handle.setAttribute('aria-label',api.t('mask'+id));
        handle.setAttribute('aria-valuemin',String(percent(min)));handle.setAttribute('aria-valuemax',String(percent(max)));handle.setAttribute('aria-valuenow',String(percent(value)));
        handle.firstElementChild.textContent=api.t('maskShort'+id)+' '+percent(value)+'%';
        label.textContent=api.t('mask'+id);
        range.disabled=!mask?.enabled;range.min=String(percent(min));range.max=String(percent(max));range.value=String(percent(value));
        readout.textContent=percent(value)+'%';
      }
      const finished=readyItems().length,failed=items.filter(item=>item.failure).length;
      $('Convert').hidden=!!finished&&!updateNeeded();$('Convert').disabled=lock||!items.length;
      $('Convert').textContent=t(failed?'retry':'convert');
      $('Zip').hidden=!finished;$('Zip').disabled=lock;
      $('Cancel').hidden=!task||packing;
      $('Status').textContent=(status?t(status):t(hasMask?'ready':'readyRoom'))+(finished||failed?' · '+t('done')+' '+finished+'/'+items.length+(failed?' · '+t('failed')+' '+failed:''):'');
      $('Progress').hidden=!lock;$('Progress').value=progress;
      $('PreviewStatus').hidden=ready&&!previewError;
      $('PreviewStatus').textContent=previewError?t(previewError):active?t('reading'):t('empty');
    }
    function updateRow(item){
      const {select,remove,detail}=item;
      select.setAttribute('aria-pressed',String(item===active));select.disabled=locked();
      remove.disabled=locked();remove.setAttribute('aria-label',t('remove')+' · '+item.file.name);
      detail.textContent=item.failure?t(item.failure):t(item.result?'done':item.phase);
      detail.dataset.error=String(!!item.failure);
    }
    function newItem(file){
      const row=document.createElement('li'),select=document.createElement('button'),name=document.createElement('span'),detail=document.createElement('small'),remove=document.createElement('button');
      select.type=remove.type='button';select.className='vap-batch-file';remove.className='vap-batch-remove';
      name.textContent=file.name;select.title=file.name;remove.textContent='×';
      select.append(name,detail);row.append(select,remove);list.append(row);
      const item={file,row,select,remove,detail,videoOffsetY:0,phase:'pending'};
      select.addEventListener('click',()=>{if(!locked())activate(item)});
      remove.addEventListener('click',()=>{
        if(locked())return;
        const index=items.indexOf(item);items.splice(index,1);row.remove();
        if(item===active)activate(items[Math.min(index,items.length-1)]||null);
        if(!items.length){profile=null;mask=null;status='';}
        sync();
      });
      return item;
    }
    function rows(){for(const item of items)updateRow(item);}
    function invalidate(item){
      item.result=null;item.failure=null;item.phase='pending';status='';updateRow(item);
    }
    function clearPreview(){
      sourceToken++;previewReady=false;previewError='';revision++;dirty=false;drag=null;
      if(raf)cancelAnimationFrame(raf);raf=0;
      ctx.clearRect(0,0,canvas.width,canvas.height);
      previewSource?.dispose();previewSource=null;
      video.pause();video.removeAttribute('src');video.load();
      if(activeUrl)URL.revokeObjectURL(activeUrl);activeUrl=null;
    }
    async function inspect(item){
      if(item.media)return item.media;
      if(!item.inspection){
        const url=URL.createObjectURL(item.file);
        item.inspection=api.inspectSource(item.file,url).then(data=>item.media=data).finally(()=>{
          URL.revokeObjectURL(url);item.inspection=null;
        });
      }
      return item.inspection;
    }
    async function activate(item){
      clearPreview();active=item;const token=sourceToken;
      $('Time').value='0';$('TimeValue').textContent=formatTime(0);rows();sync();
      if(!item)return;
      try{
        const media=await inspect(item);
        if(token!==sourceToken||!dialog.open)return;
        $('Time').max=String(Math.max(0,media.meta.duration-1/24));
        activeUrl=URL.createObjectURL(item.file);
        video.src=activeUrl;
      }catch(error){
        if(token!==sourceToken)return;
        item.failure=api.errorLabel(error,'errorLoad');previewError=item.failure;updateRow(item);sync();
      }
    }
    function schedule(){
      revision++;dirty=true;
      if(!raf&&!painting)raf=requestAnimationFrame(paint);
    }
    async function paint(){
      raf=0;dirty=false;
      if(!dialog.open||!active?.media||video.readyState<2||video.seeking||!ctx||!profile||!mask)return;
      painting=true;
      const token=sourceToken,version=revision,source={...active.media,...active},stamp=video.currentTime;
      const width=canvas.width,height=canvas.height;
      try{
        const opts=api.options(source,profile,mask,true),fade=await api.getGiftFadeModule();
        if(token!==sourceToken)return;
        let pixels;
        if(opts.sourceVapConfig){
          const renderer=await api.getResourceModule();
          if(token!==sourceToken)return;
          const unpacker=renderer.createVapUnpacker({...opts,width,height});
          try{pixels=unpacker.process(video)}finally{unpacker.dispose();}
        }else{
          if(!previewSource){
            const module=await api.getMatteModule();
            if(token!==sourceToken)return;
            const processor=await module.createMatteProcessor({...opts,scope:'preview'});
            if(token!==sourceToken){processor.dispose();return}
            previewSource=processor;
          }
          pixels=await previewSource.process(video,{timestamp:stamp,width,height,verticalMask:opts.verticalMask,videoOffsetY:opts.videoOffsetY});
        }
        if(token!==sourceToken||version!==revision)return;
        ctx.putImageData(fade.applyGiftFade(pixels,fade.giftFadeOpacity(stamp,source.meta.duration,opts.fps,opts.giftFade)),0,0);
        const hadError=!!previewError;previewError='';
        if(!previewReady||hadError){previewReady=true;sync();}
      }catch(error){
        if(token===sourceToken&&version===revision){previewError=api.errorLabel(error,'previewError');previewReady=true;sync();}
      }finally{
        painting=false;
        if(dirty&&!raf)raf=requestAnimationFrame(paint);
      }
    }
    video.addEventListener('loadeddata',()=>{
      if(!activeUrl||video.currentSrc!==activeUrl)return;
      video.currentTime=Math.min(Number($('Time').max),active.time??active.media.meta.duration/2);$('Time').value=String(video.currentTime);
      $('TimeValue').textContent=formatTime(video.currentTime);schedule();
    });
    video.addEventListener('seeked',schedule);
    video.addEventListener('error',()=>{if(activeUrl&&video.currentSrc===activeUrl){previewError='previewError';sync();}});
    $('Time').addEventListener('input',()=>{
      if(locked()||!activeUrl)return;
      active.time=Number($('Time').value);video.currentTime=active.time;$('TimeValue').textContent=formatTime(video.currentTime);
    });
    function changeOffset(value){
      if(locked()||!active||!Number.isFinite(value))return;
      const next=percent(clamp(value,-1,1))/100;
      if(next===active.videoOffsetY)return;
      active.videoOffsetY=next;invalidate(active);sync();schedule();
    }
    function changeMask(key,value){
      if(locked()||!mask.enabled||!Number.isFinite(value))return;
      const [min,max]=api.maskBounds(key,mask),next=Math.round(clamp(value,min,max)*1000)/1000;
      if(next===mask[key])return;
      mask[key]=next;items.forEach(invalidate);sync();schedule();
    }
    $('Offset').addEventListener('input',()=>changeOffset(Number($('Offset').value)/100));
    $('ApplyOffset').addEventListener('click',()=>{
      if(locked()||!active)return;
      for(const item of items)if(item.videoOffsetY!==active.videoOffsetY){item.videoOffsetY=active.videoOffsetY;invalidate(item);}
      sync();
    });
    $('MaskEnabled').addEventListener('change',()=>{
      if(locked()||!mask)return;
      mask.enabled=$('MaskEnabled').checked;items.forEach(invalidate);sync();schedule();
    });
    function beginDrag(event,value,change){
      if(event.button!==0||locked()||!previewReady)return;
      const handle=event.currentTarget,height=canvas.getBoundingClientRect().height;
      if(height<=0)return;
      handle.setPointerCapture(event.pointerId);drag={id:event.pointerId,y:event.clientY,height,value,change};event.preventDefault();
    }
    canvas.addEventListener('pointerdown',event=>beginDrag(event,active?.videoOffsetY||0,changeOffset));
    function bindKeys(control,read,change){
      control.addEventListener('keydown',event=>{
        if(!['ArrowUp','ArrowDown'].includes(event.key)||locked()||!previewReady)return;
        change(read()+(event.key==='ArrowUp'?-1:1)*(event.shiftKey?.02:.005));event.preventDefault();
      });
    }
    bindKeys(canvas,()=>active.videoOffsetY,changeOffset);
    dialog.addEventListener('pointermove',event=>{
      if(drag?.id!==event.pointerId)return;
      drag.change(drag.value+(event.clientY-drag.y)/drag.height);
    });
    for(const type of ['pointerup','pointercancel','lostpointercapture'])dialog.addEventListener(type,event=>{if(drag?.id===event.pointerId)drag=null;});
    for(const [id,key] of api.maskFields){
      const line=document.createElement('div'),handle=document.createElement('button'),tag=document.createElement('span');
      line.className='vap-mask-boundary';handle.className='vap-mask-handle';handle.type='button';
      handle.setAttribute('role','slider');handle.setAttribute('aria-orientation','vertical');
      handle.append(tag);line.append(handle);guides.append(line);
      const field=document.createElement('label'),label=document.createElement('span'),range=document.createElement('input'),readout=document.createElement('output');
      range.type='range';range.step='.1';field.append(label,range,readout);$('MaskFields').append(field);
      const change=value=>changeMask(key,value);handle.addEventListener('pointerdown',event=>beginDrag(event,mask[key],change));
      bindKeys(handle,()=>mask[key],change);range.addEventListener('input',()=>change(Number(range.value)/100));
      fields.push({key,id,line,handle,range,label,readout});
    }
    function open(){
      if(dialog.open)return;
      api.pause();
      const next=api.profile();
      if(!mask)mask={...next.verticalMask};
      if(profile&&(profile.maskFile!==next.maskFile||profileSignature(profile)!==profileSignature(next)))items.forEach(invalidate);
      profile=next;
      dialog.showModal();activate(active||items[0]);
    }
    function add(files){
      if(locked()||api.busy())return;
      const selected=api.sourceSelection(files);
      if(!selected||!['video','batch'].includes(selected.mode)){
        if(!dialog.open){open();}
        status='invalid';sync();return;
      }
      const first=items.length;for(const file of selected.files)items.push(newItem(file));
      status='';const wasOpen=dialog.open;open();
      if(wasOpen||first>0)activate(items[first]);
      rows();sync();
      void api.getEngine().then(engine=>engine.prewarmVapEncoder()).catch(()=>{});
    }
    const pick=()=>{input.value='';input.click()};
    for(const id of ['Open','OpenEmpty'])$(id).addEventListener('click',event=>{
      event.stopPropagation();
      if(!api.busy()){if(items.length)open();else pick();}
    });
    $('Add').addEventListener('click',()=>{if(!locked())pick()});
    input.addEventListener('change',()=>{if(input.files?.length)add(input.files);input.value='';});
    dialog.addEventListener('dragover',event=>{if([...event.dataTransfer?.types||[]].includes('Files')){event.preventDefault();event.stopPropagation();}});
    dialog.addEventListener('drop',event=>{if(event.dataTransfer?.files?.length){event.preventDefault();event.stopPropagation();add(event.dataTransfer.files);}});
    window.UploadPaste?.register({zone:dialog,isActive:()=>dialog.open,isBusy:locked,onFiles:add});
    $('Close').addEventListener('click',()=>{if(!locked())dialog.close()});
    dialog.addEventListener('cancel',event=>{if(locked())event.preventDefault()});
    dialog.addEventListener('close',clearPreview);

    async function pack(signal){
      const complete=readyItems();
      if(!complete.length)return;
      packing=true;status='packing';rows();sync();
      try{
        const [Zip,{nativeVapConfig}]=await Promise.all([api.loadZip(),protocol()]);
        const zip=new Zip(),names=folderNames(complete);
        for(const [index,item] of complete.entries()){
          signal?.throwIfAborted();
          const name=names[index],folder=zip.folder(name),{blob,config,files}=item.result;
          folder.file(name+'.mp4',blob);folder.file('vapc.json',JSON.stringify(nativeVapConfig(config)));
          if(config.info.isVapx){
            for(const file of files)folder.file(file.name,file.blob);
            folder.file('resources.json',JSON.stringify(config.funToolkit?.resourceManifest||[],null,2));
            folder.file('README.txt',api.resourceBundleReadme(config,name));
          }
        }
        const saved=await zip.generateAsync({type:'blob',compression:'STORE'},event=>{$('Progress').value=event.percent/100});
        signal?.throwIfAborted();
        api.triggerDownload(saved,'vap-batch.zip');status='packed';
      }catch(error){
        if(!signal?.aborted)status=api.errorLabel(error,'errorZip');
      }finally{packing=false;rows();sync();}
    }
    async function convert(){
      if(locked())return;
      const pending=items.filter(item=>!item.result);
      if(!pending.length)return;
      task=new AbortController();const job=task,signal=job.signal,verticalMask={...mask};
      status='rendering';progress=0;rows();sync();
      try{
        const engine=await api.getEngine();
        for(const [index,item] of pending.entries()){
          signal.throwIfAborted();item.failure=null;item.phase='rendering';updateRow(item);
          let resources=null;
          try{
            const media=await inspect(item);signal.throwIfAborted();
            const clip={...media,...item,resources:await nativeSlots(media.sourceVapConfig,item.videoOffsetY)};
            const opts=api.options(clip,profile,verticalMask,false);
            const result=await engine.convertVideo(item.file,opts,{signal,onProgress:value=>{
              progress=(index+clamp(Number(value.progress)||0,0,1))/pending.length;$('Progress').value=progress;
            }});
            signal.throwIfAborted();
            if(!result.report?.valid||!result.blob?.size||result.config?.info?.v!==2)throw new Error('invalid VAP output');
            let files=[];
            if(opts.resources.some(resource=>resource.type==='image')){
              const renderer=await api.getResourceModule();
              resources=await renderer.createResourceRenderer(opts.resources,{...opts,duration:media.meta.duration,signal,includeDefaultAvatars:false});
              files=await resources.getPackageFiles();
            }
            signal.throwIfAborted();item.result={...result,files};window.Hub?.record('vap','generated');
          }catch(error){
            if(signal.aborted){item.phase='pending';throw error}
            item.failure=api.errorLabel(error,'errorConvert');
            window.IssueFeedback?.recordVapError(error,{noticeKey:item.failure,mode:profile.room?'room':'gift',phase:'batch',codec:profile.videoCodec,crf:profile.crf});
          }finally{resources?.dispose();updateRow(item);sync();}
        }
        status=readyItems().length?'done':'failed';
        if(readyItems().length)await pack(signal);
      }catch(error){status=signal.aborted?'cancelled':api.errorLabel(error,'errorConvert');}
      finally{task=null;rows();sync();}
    }
    $('Convert').addEventListener('click',convert);
    $('Cancel').addEventListener('click',()=>task?.abort());
    $('Zip').addEventListener('click',()=>{if(!locked())void pack()});
    window.addEventListener('pagehide',()=>{task?.abort();clearPreview();});
    window.addEventListener('pageshow',event=>{if(event.persisted&&dialog.open)activate(active)});

    return {
      add,isOpen:()=>dialog.open,
      suspend(){task?.abort();if(dialog.open)dialog.close();},
      localize(language){
        lang=language;for(const node of dialog.querySelectorAll('[data-vap-batch-text]'))node.textContent=t(node.dataset.vapBatchText);
        canvas.setAttribute('aria-label',t('canvas'));rows();sync();
      },
    };
  }
  window.VapBatch={create};
})();
