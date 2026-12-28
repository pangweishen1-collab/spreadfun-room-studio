/* Local SVGA overlay packaging. Schema: https://github.com/svga/SVGA-Format/blob/master/proto/svga.proto
 * Original timelines, audio and unknown fields are retained verbatim. PNG image
 * streams may be losslessly repacked; image layers are not flattened animation frames.
 */
import {compressDeflate,optimizePngLossless} from './avatar-lossless.mjs';
const MAX_SVGA_BYTES=100*1024*1024,MAX_INPUT_BYTES=50*1024*1024,MAX_DECODED_BYTES=150*1024*1024,MAX_FIELDS=1000000;
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const parsedMarker=Symbol('parsedSvga');
export const SVGA_MAX_OUTPUT_BYTES=3000000;
export const SVGA_MAX_RUNTIME_BYTES=3000000;
export class SvgaCustomizeError extends Error {
  constructor(code,message=code,details={}){super(message);this.name='SvgaCustomizeError';this.code=code;Object.assign(this,details)}
}
const fail=(code,message,details)=>{throw new SvgaCustomizeError(code,message,details)};
function asBytes(input){
  if(input instanceof Uint8Array)return new Uint8Array(input);
  if(input instanceof ArrayBuffer)return new Uint8Array(input.slice(0));
  if(ArrayBuffer.isView(input))return new Uint8Array(input.buffer.slice(input.byteOffset,input.byteOffset+input.byteLength));
  fail('invalidSvga','Expected SVGA bytes.');
}
function join(parts){const length=parts.reduce((n,p)=>n+p.length,0);if(length>MAX_DECODED_BYTES)fail('tooLarge','Decoded SVGA exceeds the processing limit.');const out=new Uint8Array(length);let at=0;for(const part of parts){out.set(part,at);at+=part.length}return out}
function uint(value){if(!Number.isSafeInteger(value)||value<0)fail('invalidSvga','Invalid protobuf integer.');const out=[];do{const low=value%128;value=Math.floor(value/128);out.push(low|(value?128:0))}while(value);return Uint8Array.from(out)}
function readUInt(bytes,cursor){let value=0,scale=1;for(let count=0;count<10;count++){if(cursor.at>=bytes.length)fail('invalidSvga','Truncated protobuf integer.');const b=bytes[cursor.at++];value+=(b&127)*scale;if(!Number.isSafeInteger(value))fail('invalidSvga','Protobuf length is too large.');if(!(b&128))return value;scale*=128}fail('invalidSvga','Invalid protobuf integer.')}
function skipUInt(bytes,cursor){for(let count=0;count<10;count++){if(cursor.at>=bytes.length)fail('invalidSvga','Truncated protobuf field.');const b=bytes[cursor.at++];if(!(b&128)){if(count===9&&b>1)fail('invalidSvga','Invalid 64-bit field.');return}}fail('invalidSvga','Invalid 64-bit field.')}
function records(bytes){
  const out=[],cursor={at:0};
  while(cursor.at<bytes.length){
    if(out.length>=MAX_FIELDS)fail('tooLarge','SVGA contains too many records.');
    const start=cursor.at,tag=readUInt(bytes,cursor),id=Math.floor(tag/8),wire=tag%8;
    if(!id||id>536870911)fail('invalidSvga','Invalid protobuf field tag.');
    let valueStart=cursor.at;
    if(wire===0)skipUInt(bytes,cursor);
    else if(wire===1)cursor.at+=8;
    else if(wire===2){const size=readUInt(bytes,cursor);valueStart=cursor.at;cursor.at+=size}
    else if(wire===5)cursor.at+=4;
    else fail('invalidSvga','Unsupported protobuf wire type.');
    if(cursor.at>bytes.length)fail('invalidSvga','Truncated protobuf field.');
    out.push({id,wire,raw:bytes.subarray(start,cursor.at),data:bytes.subarray(valueStart,cursor.at)});
  }
  return out;
}
const last=(rs,id)=>rs.findLast(r=>r.id===id);
function f32(rs,id,fallback=0){const r=last(rs,id);if(!r)return fallback;if(r.wire!==5)fail('invalidSvga','Invalid SVGA float.');return new DataView(r.data.buffer,r.data.byteOffset,4).getFloat32(0,true)}
function integer(rs,id){const r=last(rs,id);if(!r)return 0;if(r.wire!==0)fail('invalidSvga','Invalid SVGA integer.');return readUInt(r.data,{at:0})}
function text(rs,id){const r=last(rs,id);if(!r)return '';if(r.wire!==2)fail('invalidSvga','Invalid SVGA string.');try{return decoder.decode(r.data)}catch{fail('invalidSvga','Invalid SVGA string encoding.')}}
function field(id,wire,data){return join([uint(id*8+wire),...(wire===2?[uint(data.length)]:[]),data])}
const message=(id,data)=>field(id,2,data);
const str=(id,value)=>message(id,encoder.encode(value));
function float(id,value){if(!Number.isFinite(value)||Math.abs(value)>3.402823466e38)fail('invalidPlacement','Invalid text or image transform.');const b=new Uint8Array(4);new DataView(b.buffer).setFloat32(0,value,true);return field(id,5,b)}
function patch(rs,changes){const emitted=new Set(),out=[];for(const r of rs){if(changes.has(r.id)){if(!emitted.has(r.id)){out.push(changes.get(r.id));emitted.add(r.id)}}else out.push(r.raw)}for(const [id,value] of changes)if(!emitted.has(id))out.push(value);return join(out)}
function infoOf(width,height,fps,frames,format,imageCount){
  if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0||width>8192||height>8192||!Number.isInteger(frames)||frames<1||frames>20000||!Number.isFinite(fps)||fps<=0||fps>240)fail('invalidSvga','SVGA has invalid dimensions, duration or frame rate.');
  return {width,height,fps,frames,format,imageCount};
}
function pngInfo(bytes){
  if(bytes.length<33||bytes[0]!==137||bytes[1]!==80||bytes[2]!==78||bytes[3]!==71||bytes[4]!==13||bytes[5]!==10||bytes[6]!==26||bytes[7]!==10||bytes[12]!==73||bytes[13]!==72||bytes[14]!==68||bytes[15]!==82)return null;
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.length),width=dv.getUint32(16),height=dv.getUint32(20);
  return width>0&&height>0&&width<=32768&&height<=32768?{width,height}:null;
}
async function transform(bytes,kind){
  const Stream=kind==='inflate'?globalThis.DecompressionStream:globalThis.CompressionStream;
  if(typeof Stream!=='function')fail('unsupportedBrowser','This browser cannot process local SVGA compression.');
  const reader=new Blob([bytes]).stream().pipeThrough(new Stream('deflate')).getReader(),chunks=[];let total=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>MAX_DECODED_BYTES){await reader.cancel();fail('tooLarge','SVGA exceeds the processing limit.')}chunks.push(value)}return join(chunks)}
  catch(error){if(error instanceof SvgaCustomizeError)throw error;fail('invalidSvga','SVGA compression is damaged or unsupported.')}
  finally{reader.releaseLock()}
}
function inspectZip(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let eocd=-1;
  for(let at=bytes.length-22;at>=Math.max(0,bytes.length-65557);at--)if(view.getUint32(at,true)===0x06054b50&&at+22+view.getUint16(at+20,true)===bytes.length){eocd=at;break}
  if(eocd<0)fail('invalidSvga','SVGA archive directory is missing.');
  const disk=view.getUint16(eocd+4,true),directoryDisk=view.getUint16(eocd+6,true),entries=view.getUint16(eocd+10,true),size=view.getUint32(eocd+12,true),offset=view.getUint32(eocd+16,true);
  if(disk||directoryDisk||entries===65535||entries>10000||offset===0xffffffff||size===0xffffffff||offset+size>eocd)fail('invalidSvga','Unsupported SVGA archive directory.');
  let at=offset,total=0;const names=new Set();
  for(let count=0;count<entries;count++){
    if(at+46>offset+size||view.getUint32(at,true)!==0x02014b50)fail('invalidSvga','SVGA archive entry is damaged.');
    const unpacked=view.getUint32(at+24,true),nameLength=view.getUint16(at+28,true),extra=view.getUint16(at+30,true),comment=view.getUint16(at+32,true),end=at+46+nameLength+extra+comment;
    if(end>offset+size||unpacked===0xffffffff)fail('invalidSvga','Invalid SVGA archive entry.');
    total+=unpacked;if(total>MAX_DECODED_BYTES)fail('tooLarge','Decoded SVGA archive exceeds the processing limit.');
    let name;try{name=decoder.decode(bytes.subarray(at+46,at+46+nameLength))}catch{fail('invalidSvga','Invalid SVGA archive filename.')}
    if(names.has(name)||name.includes('\\')||name.split('/').includes('..'))fail('invalidSvga','Unsafe or duplicate SVGA archive filename.');names.add(name);at=end;
  }
  return names;
}
function zipEntryBytes(entry,limit=MAX_DECODED_BYTES){
  return new Promise((resolve,reject)=>{
    const chunks=[];let total=0,settled=false;const stream=entry.internalStream('uint8array');
    stream.on('data',chunk=>{if(settled)return;total+=chunk.length;if(total>limit){settled=true;stream.pause();reject(new SvgaCustomizeError('tooLarge','SVGA archive entry exceeds the processing limit.'));return}chunks.push(chunk)});
    stream.on('error',error=>{if(!settled){settled=true;reject(new SvgaCustomizeError('invalidSvga','SVGA archive entry could not be read.',{cause:error}))}});
    stream.on('end',()=>{if(!settled){settled=true;try{resolve(join(chunks))}catch(error){reject(error)}}});stream.resume();
  });
}
async function readZip(bytes,JSZip){
  if(!JSZip||typeof JSZip.loadAsync!=='function')fail('unsupportedBrowser','The SVGA archive library is unavailable.');
  const names=inspectZip(bytes);
  if(!names.has('movie.spec'))fail('invalidSvga','SVGA archive is missing movie.spec.');
  // The old binary dialect has a second timeline; do not silently export mismatched JSON and binary timelines.
  if(names.has('movie.binary'))fail('unsupportedLegacyBinary','Legacy movie.binary files must first be converted to SVGA 2.0.');
  let zip,spec;
  try{zip=await JSZip.loadAsync(bytes);const specBytes=await zipEntryBytes(zip.file('movie.spec'),50*1024*1024);spec=JSON.parse(decoder.decode(specBytes))}catch(error){if(error instanceof SvgaCustomizeError)throw error;fail('invalidSvga','SVGA movie.spec is damaged.')}
  if(!spec||typeof spec!=='object'||!spec.movie||typeof spec.movie!=='object'||!Array.isArray(spec.sprites)||!spec.images||typeof spec.images!=='object'||Array.isArray(spec.images))fail('invalidSvga','SVGA movie.spec has invalid animation data.');
  const images=[];
  for(const [key,name] of Object.entries(spec.images)){
    if(typeof name!=='string'||!name||name.includes('/')||name.includes('\\'))fail('invalidSvga','Invalid SVGA image filename.');
    const path=name.endsWith('.png')?name:name+'.png',entry=zip.file(path);
    if(!entry)fail('invalidSvga','SVGA image is missing.');images.push({key,path});
  }
  const info=infoOf(Number(spec.movie.viewBox?.width),Number(spec.movie.viewBox?.height),Number(spec.movie.fps),Number(spec.movie.frames),'zip',images.length);
  return {[parsedMarker]:true,format:'zip',info,images,spec,zip,JSZip,sourceBytes:bytes};
}
/** Read an uploaded SVGA without decoding or flattening its animation frames. */
export async function readSvga(input,{JSZip=globalThis.JSZip}={}){
  if(input?.[parsedMarker])return input;
  const bytes=asBytes(input);
  if(bytes.length<4)fail('invalidSvga','SVGA is empty or truncated.');if(bytes.length>MAX_SVGA_BYTES)fail('tooLarge','Choose an SVGA under 100 MB.');
  if(bytes[0]===80&&bytes[1]===75)return readZip(bytes,JSZip);
  const body=await transform(bytes,'inflate'),root=records(body),params=last(root,2);
  if(!params||params.wire!==2)fail('invalidSvga','SVGA is missing movie parameters.');
  const pr=records(params.data),images=[];
  for(let index=0;index<root.length;index++)if(root[index].id===3){
    if(root[index].wire!==2)fail('invalidSvga','Invalid SVGA image map.');const entry=records(root[index].data),key=text(entry,1),data=last(entry,2);
    if(!key||!data||data.wire!==2)fail('invalidSvga','Invalid SVGA image entry.');images.push({key,bytes:data.data,index,entry});
  }
  const info=infoOf(f32(pr,1),f32(pr,2),integer(pr,3),integer(pr,4),'protobuf',images.length);
  return {[parsedMarker]:true,format:'protobuf',info,images,root,sourceBytes:bytes};
}
export const readSvgaInfo=async(input,options)=>(await readSvga(input,options)).info;
const bitmapKey=key=>key.replace('.matte','');
function audioKeys(model){
  return model.format==='protobuf'
    ? new Set(model.root.filter(r=>r.id===5&&r.wire===2).map(r=>text(records(r.data),1)))
    : new Set((Array.isArray(model.spec.audios)?model.spec.audios:[]).map(audio=>audio?.audioKey));
}
function rasterFormat(bytes){
  if(pngInfo(bytes))return ['png','image/png'];
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return ['jpg','image/jpeg'];
  const header=String.fromCharCode(...bytes.subarray(0,12));
  if(header.startsWith('RIFF')&&header.slice(8,12)==='WEBP')return ['webp','image/webp'];
  if(header.startsWith('GIF87a')||header.startsWith('GIF89a'))return ['gif','image/gif'];
  if(header.startsWith('BM'))return ['bmp','image/bmp'];
  return null;
}
export async function listSvgaImages(model,measureImage){
  const audio=audioKeys(model),assets=[],files=new Map();
  for(const image of new Map(model.images.map(image=>[image.key,image])).values()){
    if(audio.has(image.key))continue;
    if(image.path&&!files.has(image.path))files.set(image.path,await assetBytes(model,image));
    const bytes=image.bytes||files.get(image.path),format=rasterFormat(bytes);
    if(format){
      const size=pngInfo(bytes)||(measureImage?await measureImage(bytes,format[1]):null);
      assets.push({key:image.key,bytes,extension:format[0],type:format[1],...size});
    }
  }
  return assets;
}
// Budget the decoded RGBA bitmaps and one composition surface at native size.
export function svgaRuntimeBytes(info,images){
  let pixels=Math.ceil(info.width)*Math.ceil(info.height);
  for(const {width,height} of images){
    if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1)return null;
    pixels+=width*height;
  }
  return pixels*4;
}
export function svgaBitmapCount(model){
  const audio=audioKeys(model);
  return new Set(model.images.filter(image=>!audio.has(image.key)).map(image=>image.key)).size;
}
function withoutImages(model,keys=[]){
  if(!keys.length)return model;
  const removed=new Set(keys),known=new Set(model.images.map(image=>image.key)),audio=audioKeys(model);
  for(const key of removed)if(!known.has(key)||audio.has(key))fail('invalidAsset','Invalid SVGA image selection.');
  const removesSprite=key=>removed.has(key)||removed.has(bitmapKey(key));
  const info={...model.info,imageCount:model.images.filter(image=>!removed.has(image.key)).length};
  if(model.format==='zip'){
    const spec=cloneSpec(model.spec),images=model.images.filter(image=>!removed.has(image.key));
    const paths=new Set(images.map(image=>image.path));
    const removedPaths=model.images.filter(image=>removed.has(image.key)&&!paths.has(image.path)).map(image=>image.path);
    for(const key of removed)delete spec.images[key];
    const deletedSprites=new Set(spec.sprites.filter(sprite=>removesSprite(String(sprite.imageKey))).map(sprite=>sprite.imageKey));
    spec.sprites=spec.sprites.filter(sprite=>!deletedSprites.has(sprite.imageKey));
    for(const sprite of spec.sprites)if(deletedSprites.has(sprite.matteKey))delete sprite.matteKey;
    return {...model,info,images,spec,removedPaths};
  }
  const root=[],images=[],imagesByIndex=new Map(model.images.map(image=>[image.index,image]));
  const sprites=model.root.filter(r=>r.id===4&&r.wire===2).map(r=>[r,records(r.data)]);
  const spriteRecords=new Map(sprites),deletedSprites=new Set(sprites.map(([,rs])=>text(rs,1)).filter(removesSprite));
  for(const [index,r] of model.root.entries()){
    const image=imagesByIndex.get(index),sprite=spriteRecords.get(r);
    if(image){
      if(removed.has(image.key))continue;
      images.push({...image,index:root.length});
    }
    if(sprite&&deletedSprites.has(text(sprite,1)))continue;
    if(sprite&&deletedSprites.has(text(sprite,3))){
      const data=join(sprite.filter(field=>field.id!==3).map(field=>field.raw));
      root.push({...r,data,raw:message(4,data)});
    }else root.push(r);
  }
  return {...model,info,images,root};
}
export async function previewSvgaImages(source,removedImageKeys){
  const model=withoutImages(source,removedImageKeys);
  if(model===source)return model.sourceBytes;
  const replacements=new Map();
  return model.format==='zip'
    ? zipBytes(model,[],replacements,1)
    : transform(protobufBytes(model,[],replacements),'deflate');
}
function translateImageSprites(model,offsets){
  if(!offsets?.size)return model;
  const keys=new Set(model.images.map(image=>image.key));
  for(const [key,{x,y}] of offsets){
    if(!keys.has(key)||![x,y].every(Number.isFinite)||Math.abs(x)>32768||Math.abs(y)>32768)fail('invalidPlacement','Invalid SVGA bitmap movement.');
  }
  const movement=key=>offsets.get(bitmapKey(key))||offsets.get(key);
  if(model.format==='zip'){
    const spec=cloneSpec(model.spec);
    for(const sprite of spec.sprites){
      const offset=movement(String(sprite.imageKey));if(!offset)continue;
      for(const frame of sprite.frames){
        const matrix=frame.transform||{};
        frame.transform={...matrix,tx:(Number(matrix.tx)||0)+offset.x,ty:(Number(matrix.ty)||0)+offset.y};
      }
    }
    return {...model,spec};
  }
  const root=model.root.map(r=>{
    if(r.id!==4||r.wire!==2)return r;
    const sprite=records(r.data),offset=movement(text(sprite,1));if(!offset)return r;
    const data=join(sprite.map(field=>{
      if(field.id!==2||field.wire!==2)return field.raw;
      const frame=records(field.data),matrixField=last(frame,3),matrix=matrixField?records(matrixField.data):[];
      const moved=patch(matrix,new Map([[5,float(5,f32(matrix,5)+offset.x)],[6,float(6,f32(matrix,6)+offset.y)]]));
      return message(2,patch(frame,new Map([[3,message(3,moved)]])));
    }));
    return {...r,data,raw:message(4,data)};
  });
  return {...model,root};
}
function imageKeysOf(model){const used=new Set(model.images.map(i=>i.key));if(model.format==='zip')for(const sprite of model.spec.sprites)used.add(sprite.imageKey);else for(const r of model.root)if(r.id===4&&r.wire===2)used.add(text(records(r.data),1));return used}
function uniqueKey(used,kind){const base='fun_custom_'+kind;let key=base,number=2;while(used.has(key))key=base+'_'+number++;used.add(key);return key}
function imagePlacement(options,legacy=false){
  const bytes=asBytes(options.image),png=pngInfo(bytes);if(!png)fail(legacy?'invalidTextImage':'invalidImage','Overlay must be a valid PNG bitmap.');
  if(bytes.length>MAX_INPUT_BYTES)fail('tooLarge','Overlay image exceeds the processing limit.');
  const {x,y,width,height}=options;
  if(![x,y,width,height].every(Number.isFinite)||width<=0||height<=0||width>16384||height>16384||Math.abs(x)>32768||Math.abs(y)>32768)fail('invalidPlacement','Invalid overlay position or size.');
  return {bytes,png,x,y,width,height};
}
function layersOf(model,options,allowEmpty=false){
  const legacy=options.layers===undefined&&(!allowEmpty||options.textImage!==undefined);
  const inputs=legacy?[{...options,image:options.textImage,key:'text'}]:options.layers===undefined?[]:options.layers;
  if(!Array.isArray(inputs)||(!inputs.length&&!allowEmpty)||inputs.length>8)fail('invalidLayers','Choose up to eight image or text layers.');
  const used=imageKeysOf(model);let total=0;
  return inputs.map(input=>{
    if(!input||typeof input!=='object'||(input.key!==undefined&&!['image','text'].includes(input.key)))fail('invalidLayers','Invalid image or text layer.');
    const kind=input.key||'image',placement=imagePlacement(input,legacy);total+=placement.bytes.length;
    if(total>MAX_INPUT_BYTES)fail('tooLarge','Combined overlays exceed the processing limit.');
    return {...placement,kind,key:uniqueKey(used,kind)};
  });
}
function overlaySpriteData(key,placement,frames){
  const {png,x,y,width,height}=placement;
  const layout=join([float(1,0),float(2,0),float(3,png.width),float(4,png.height)]);
  const matrix=join([float(1,width/png.width),float(2,0),float(3,0),float(4,height/png.height),float(5,x),float(6,y)]);
  const frame=message(2,join([float(1,1),message(2,layout),message(3,matrix)]));
  return join([str(1,key),...Array(frames).fill(frame)]);
}
function frameCanResize(frame){
  const clip=last(frame,4);if(clip&&clip.data.length)return false;
  return !frame.some(r=>r.id===5&&r.data.length);
}
// Inspect each timeline once. Shared ZIP textures use the strictest geometry
// requirement and the highest visible magnification of all their aliases.
function inspectBitmapUsage(model,assets,measureSampling){
  const byKey=new Map(assets.flatMap(asset=>asset.aliases.map(alias=>[alias.key,asset])));
  const measure=(key,frames,read)=>{
    const asset=byKey.get(bitmapKey(key))||byKey.get(key);if(!asset)return;
    if(!Array.isArray(frames)){asset.canResize=false;return}
    if(key.endsWith('.matte'))asset.matte=true;
    for(const frame of frames){
      const {canResize,a,b,c,d,alpha}=read(frame);
      if(!canResize)asset.canResize=false;
      if(measureSampling&&alpha>0){
        const scale=Math.max(Math.hypot(a,b),Math.hypot(c,d));
        if(Number.isFinite(scale))asset.sampling=Math.max(asset.sampling,scale);else asset.canResize=false;
      }
      if(!measureSampling&&!asset.canResize)break;
    }
  };
  if(model.format==='zip'){
    for(const sprite of model.spec.sprites)measure(String(sprite.imageKey),sprite.frames,frame=>{
      const canResize=!frame.clipPath&&(!Array.isArray(frame.shapes)||!frame.shapes.length);
      if(!measureSampling)return {canResize};
      const t=frame.transform||{};
      return {canResize,a:Number(t.a??1),b:Number(t.b??0),c:Number(t.c??0),d:Number(t.d??1),alpha:Number(frame.alpha)||0};
    });
  }else{
    for(const record of model.root)if(record.id===4&&record.wire===2){
      const sprite=records(record.data);
      measure(text(sprite,1),sprite.filter(field=>field.id===2&&field.wire===2),field=>{
        const frame=records(field.data),canResize=frameCanResize(frame);
        if(!measureSampling)return {canResize};
        const transform=last(frame,3),matrix=transform?records(transform.data):[];
        return {canResize,a:f32(matrix,1,1),b:f32(matrix,2),c:f32(matrix,3),d:f32(matrix,4,1),alpha:f32(frame,1)};
      });
    }
  }
}
function scaleFrame(frame,sx,sy){
  const lr=last(frame,2),tr=last(frame,3),layout=lr?records(lr.data):[],matrix=tr?records(tr.data):[];
  const a=f32(matrix,1,1),b=f32(matrix,2),c=f32(matrix,3),d=f32(matrix,4,1);
  const updatedMatrix=patch(matrix,new Map([[1,float(1,a*sx)],[2,float(2,b*sx)],[3,float(3,c*sy)],[4,float(4,d*sy)]]));
  const updatedLayout=patch(layout,new Map([[1,float(1,f32(layout,1)/sx)],[2,float(2,f32(layout,2)/sy)],[3,float(3,f32(layout,3)/sx)],[4,float(4,f32(layout,4)/sy)]]));
  return patch(frame,new Map([[2,message(2,updatedLayout)],[3,message(3,updatedMatrix)]]));
}
function scaledSprite(raw,sx,sy){const rs=records(raw);return join(rs.map(r=>r.id===2?message(2,scaleFrame(records(r.data),sx,sy)):r.raw))}
function effectiveLayer(layer,replacements){const bytes=replacements.get(layer.key)?.bytes||layer.bytes;return bytes===layer.bytes?layer:{...layer,bytes,png:pngInfo(bytes)}}
function protobufBytes(model,layers,replacements){
  const imagesByIndex=new Map(model.images.map(i=>[i.index,i]));
  const parts=model.root.map((r,index)=>{
    if(r.id===3){const image=imagesByIndex.get(index),replacement=replacements.get(image.key);if(replacement)return message(3,patch(image.entry,new Map([[2,message(2,replacement.bytes)]])))}
    if(r.id===4){const rs=records(r.data),key=text(rs,1),replacement=replacements.get(bitmapKey(key))||replacements.get(key);if(replacement&&(replacement.sx!==1||replacement.sy!==1))return message(4,scaledSprite(r.data,replacement.sx,replacement.sy))}
    return r.raw;
  });
  for(const layer of layers){const placement=effectiveLayer(layer,replacements);parts.push(message(3,join([str(1,layer.key),message(2,placement.bytes)])),message(4,overlaySpriteData(layer.key,placement,model.info.frames)))}
  return join(parts);
}
function cloneSpec(spec){return JSON.parse(JSON.stringify(spec))}
async function zipBytes(model,layers,replacements,level=9){
  // JSZip instances own mutable file maps, so every build starts from the retained input bytes.
  const zip=await model.JSZip.loadAsync(model.sourceBytes),spec=cloneSpec(model.spec),reserved=new Set(Object.keys(zip.files));
  for(const path of model.removedPaths||[])zip.remove(path);
  for(const image of model.images){
    const replacement=replacements.get(image.key);
    if(replacement)zip.file(image.path,replacement.bytes);
  }
  for(const sprite of spec.sprites){
    const key=String(sprite.imageKey),replacement=replacements.get(bitmapKey(key))||replacements.get(key);
    if(!replacement||(replacement.sx===1&&replacement.sy===1))continue;
    for(const frame of sprite.frames){
      const matrix=frame.transform||{a:1,b:0,c:0,d:1,tx:0,ty:0},layout=frame.layout||{x:0,y:0,width:0,height:0};
      frame.transform={...matrix,a:(matrix.a??1)*replacement.sx,b:(matrix.b??0)*replacement.sx,c:(matrix.c??0)*replacement.sy,d:(matrix.d??1)*replacement.sy};
      frame.layout={...layout,x:(layout.x??0)/replacement.sx,y:(layout.y??0)/replacement.sy,width:(layout.width??0)/replacement.sx,height:(layout.height??0)/replacement.sy};
    }
  }
  for(const layer of layers){
    const {key}=layer,{png,x,y,width,height,bytes}=effectiveLayer(layer,replacements);let path=key+'.png',index=2;while(reserved.has(path))path=key+'_'+(index++)+'.png';reserved.add(path);
    spec.images[key]=path.slice(0,-4);spec.sprites.push({imageKey:key,frames:Array.from({length:model.info.frames},()=>({alpha:1,layout:{x:0,y:0,width:png.width,height:png.height},transform:{a:width/png.width,b:0,c:0,d:height/png.height,tx:x,ty:y}}))});zip.file(path,bytes);
  }
  zip.file('movie.spec',JSON.stringify(spec));
  return zip.generateAsync({type:'uint8array',compression:'DEFLATE',compressionOptions:{level}});
}
async function assetBytes(model,image){return image.bytes||zipEntryBytes(model.zip.file(image.path))}
async function optimizationAssets(model,layers,measured=[],measureSampling=false){
  const assets=[],seenPaths=new Set(),sizes=new Map(measured.map(image=>[image.key,image]));
  for(const image of new Map(model.images.map(image=>[image.key,image])).values()){
    if(image.path&&seenPaths.has(image.path))continue;
    if(image.path)seenPaths.add(image.path);
    const known=sizes.get(image.key),bytes=known?.bytes||await assetBytes(model,image),dimensions=known||pngInfo(bytes);
    if(dimensions){
      const aliases=image.path?model.images.filter(other=>other.path===image.path):[image];
      assets.push({key:image.key,aliases,bytes,width:dimensions.width,height:dimensions.height,type:known?.type||'image/png',
        canResize:true,kind:'source',priority:1,sampling:0});
    }
  }
  inspectBitmapUsage(model,assets,measureSampling);
  for(const layer of layers)assets.push({key:layer.key,aliases:[layer],bytes:layer.bytes,...layer.png,type:'image/png',canResize:true,
    kind:layer.kind,priority:layer.kind==='image'?0:2,sampling:Math.max(layer.width/layer.png.width,layer.height/layer.png.height)});
  return assets.sort((a,b)=>a.priority-b.priority||b.bytes.length-a.bytes.length);
}
function runtimeAfterResize(info,bitmaps,replacements){
  return svgaRuntimeBytes(info,bitmaps.map(bitmap=>replacements.has(bitmap.key)?pngInfo(replacements.get(bitmap.key).bytes):bitmap));
}
async function fitRuntimeBudget(model,assets,bitmaps,before,replacements,resizeImage,progress){
  const limit=SVGA_MAX_RUNTIME_BYTES;
  const bitmapKeys=new Set(bitmaps.map(bitmap=>bitmap.key));
  const candidates=assets.filter(asset=>asset.canResize&&asset.aliases.some(alias=>bitmapKeys.has(alias.key)));
  // Give text and mattes extra sampling headroom for fine edges.
  for(const asset of candidates){
    const edgeWeight=asset.kind==='text'?1.5:asset.matte?1.25:1;
    asset.sampling=Math.max(.04,asset.sampling)*edgeWeight;
  }
  const targets=density=>candidates.map(asset=>{
    const scale=Math.min(1,density*asset.sampling);
    return {asset,width:Math.max(1,Math.floor(asset.width*scale)),height:Math.max(1,Math.floor(asset.height*scale))};
  });
  const estimate=plan=>plan.reduce((total,{asset,width,height})=>total-4*(asset.width*asset.height-width*height)*asset.aliases.filter(alias=>bitmapKeys.has(alias.key)).length,before);
  const reject=runtimeBytes=>fail('runtimeLimit','The decoded bitmap and canvas budget exceeds 3 MB.',{runtimeBytes,maxBytes:limit});
  if(estimate(targets(0))>limit)reject(before);
  let low=0,high=25;
  for(let step=0;step<28;step++){
    const mid=(low+high)/2;
    if(estimate(targets(mid))<=limit)low=mid;else high=mid;
  }
  const plan=targets(low).filter(({asset,width,height})=>width!==asset.width||height!==asset.height);
  for(const [index,{asset,width,height}] of plan.entries()){
    progress({phase:'runtime',progress:2+Math.floor(8*index/plan.length)});
    const optimized=await resizeImage({bytes:asset.bytes,type:asset.type,width,height});
    const bytes=asBytes(optimized),dimensions=pngInfo(bytes);
    if(!dimensions||dimensions.width!==width||dimensions.height!==height)fail('invalidOptimizedImage','The resized PNG dimensions do not match the runtime plan.');
    for(const alias of asset.aliases)replacements.set(alias.key,{bytes,sx:asset.width/width,sy:asset.height/height});
  }
  const runtimeBytes=runtimeAfterResize(model.info,bitmaps,replacements);
  if(runtimeBytes===null||runtimeBytes>limit)reject(runtimeBytes);
  return plan.length;
}
async function packProtobuf(body){
  const [nativeResult,denseResult]=await Promise.allSettled([transform(body,'deflate'),compressDeflate(body)]);
  const native=nativeResult.status==='fulfilled'?nativeResult.value:null;let dense=null;
  if(denseResult.status==='fulfilled')try{dense=asBytes(denseResult.value)}catch{}
  if(!native&&!dense)throw nativeResult.reason;
  const bytes=dense&&(!native||dense.length<native.length)?dense:native;
  return {bytes,nativeBytes:native?.length??bytes.length,packagingBytesSaved:native?native.length-bytes.length:0};
}
/**
 * Append static PNG layers in paint order. layers: [{image,x,y,width,height,key?}]
 * uses key 'image' (default) or 'text'. The old textImage/x/y/width/height API remains.
 * removedImageKeys removes the selected bitmaps and their sprite references before
 * adding layers. It can be used by itself for deletion-only edits.
 * imageOffsets maps original bitmap keys to additive logical-pixel translations.
 * Coordinates are logical SVGA pixels, independent of PNG resolution.
 * Every PNG is first repacked without changing decoded RGBA, dimensions or placement.
 * With enforceRuntimeBudget, resizeForRuntime({bytes,type,width,height}) can
 * resize only the bitmaps needed to fit the decoded memory budget.
 * The legacy optimizeImage({bytes,key,width,height,maxWidth,maxHeight,pass,canResize}) may
 * return smaller PNG bytes or null. Only called when the complete file is too large.
 * Set allowLossyOptimization:false to prohibit this size-dependent resizing fallback.
 * Images with vector/clip geometry cannot be resized, but same-size PNG optimization
 * is safe. Original timeline/audio are retained, never frame-dropped to meet budget.
 */
export async function buildCustomizedSvga(input,options={},runtime={}){
  const source=await readSvga(input,runtime),model=translateImageSprites(withoutImages(source,options.removedImageKeys),options.imageOffsets);
  const autoRuntime=options.enforceRuntimeBudget&&typeof options.resizeForRuntime==='function';
  const layers=layersOf(model,options,model!==source||autoRuntime),replacements=new Map();
  const maxBytes=options.maxBytes??SVGA_MAX_OUTPUT_BYTES;
  if(!Number.isInteger(maxBytes)||maxBytes<1024||maxBytes>SVGA_MAX_OUTPUT_BYTES)fail('invalidSizeLimit','The SVGA size limit must be between 1 KB and 3 MB.');
  let runtimeBefore,runtimeBytes,runtimeResizedImages=0;
  let measured=[],bitmaps=[];
  if(options.enforceRuntimeBudget){
    measured=await listSvgaImages(model,runtime.measureImage);
    bitmaps=[...measured,...layers.map(layer=>({key:layer.key,...layer.png}))];
    runtimeBefore=measured.length===svgaBitmapCount(model)?svgaRuntimeBytes(model.info,bitmaps):null;
    if(runtimeBefore===null)fail('unknownRuntimeSize','The decoded memory of an SVGA bitmap could not be measured.');
    if(runtimeBefore>SVGA_MAX_RUNTIME_BYTES&&!autoRuntime)fail('runtimeLimit','The decoded bitmap and canvas budget exceeds 3 MB.',{runtimeBytes:runtimeBefore,maxBytes:SVGA_MAX_RUNTIME_BYTES});
  }
  const progress=value=>runtime.onProgress?.(value);
  const assets=await optimizationAssets(model,layers,measured,autoRuntime&&runtimeBefore>SVGA_MAX_RUNTIME_BYTES);
  if(autoRuntime&&runtimeBefore>SVGA_MAX_RUNTIME_BYTES){
    runtimeResizedImages=await fitRuntimeBudget(model,assets,bitmaps,runtimeBefore,replacements,options.resizeForRuntime,progress);
  }
  const runtimeReplacements=new Map(replacements);
  progress({phase:'packaging',progress:10});
  const encode=async()=>model.format==='protobuf'?packProtobuf(protobufBytes(model,layers,replacements)):{bytes:await zipBytes(model,layers,replacements),packagingBytesSaved:0};
  const baseline=await encode();let bytes=baseline.bytes,passes=0;
  const losslessCandidates=new Map();
  for(let index=0;index<assets.length;index++){
    const asset=assets[index];progress({phase:'lossless',progress:12+Math.round(index/Math.max(1,assets.length)*40)});
    const current=replacements.get(asset.key)||{bytes:asset.bytes,sx:1,sy:1};
    const size=pngInfo(current.bytes);if(!size)continue;
    let optimized;try{optimized=asBytes(await optimizePngLossless(new Uint8Array(current.bytes)))}catch{continue}
    const dimensions=pngInfo(optimized);if(!dimensions||dimensions.width!==size.width||dimensions.height!==size.height||optimized.length>=current.bytes.length)continue;
    for(const alias of asset.aliases){const replacement={...current,bytes:optimized,lossless:true};replacements.set(alias.key,replacement);losslessCandidates.set(alias.key,replacement)}
  }
  if(losslessCandidates.size){
    const candidate=await encode();
    if(candidate.bytes.length<bytes.length)bytes=candidate.bytes;
    else for(const key of losslessCandidates.keys()){
      if(runtimeReplacements.has(key))replacements.set(key,runtimeReplacements.get(key));else replacements.delete(key);
    }
  }
  const losslessBytes=bytes.length;
  if(bytes.length>maxBytes&&options.allowLossyOptimization!==false&&typeof options.optimizeImage==='function'){
    const scales=[.9,.75,.6];
    for(let pass=0;pass<scales.length&&bytes.length>maxBytes;pass++){
      let index=0;
      for(const priority of [0,1,2]){
        let changed=false;
        for(const asset of assets.filter(value=>value.priority===priority)){
          const scale=asset.canResize?scales[pass]:1;
          progress({phase:'optimizing',progress:20+Math.round((pass+index++/Math.max(1,assets.length))/scales.length*65),pass:pass+1});
          const result=await options.optimizeImage({key:asset.key,kind:asset.kind,bytes:new Uint8Array(asset.bytes),width:asset.width,height:asset.height,maxWidth:Math.max(1,Math.round(asset.width*scale)),maxHeight:Math.max(1,Math.round(asset.height*scale)),pass:pass+1,canResize:asset.canResize});
          if(result==null)continue;
          const optimized=asBytes(result),dimensions=pngInfo(optimized);if(!dimensions)fail('invalidOptimizedImage','Image optimization must return PNG data.');
          if((!asset.canResize&&(dimensions.width!==asset.width||dimensions.height!==asset.height))||dimensions.width>asset.width||dimensions.height>asset.height)continue;
          const current=replacements.get(asset.key)?.bytes||asset.bytes,currentSize=pngInfo(current);
          if(optimized.length>=current.length||(currentSize&&(dimensions.width>currentSize.width||dimensions.height>currentSize.height)))continue;
          // Keep one canonical geometry change relative to the untouched original.
          for(const alias of asset.aliases)replacements.set(alias.key,{bytes:optimized,sx:asset.width/dimensions.width,sy:asset.height/dimensions.height});changed=true;
        }
        if(changed)bytes=(await encode()).bytes;if(bytes.length<=maxBytes)break;
      }
      passes=pass+1;
    }
  }
  if(bytes.length>maxBytes)fail('sizeLimit','The customized SVGA cannot fit within the selected size limit without further source optimization.',{actualBytes:bytes.length,maxBytes});
  if(options.enforceRuntimeBudget){
    runtimeBytes=runtimeAfterResize(model.info,bitmaps,replacements);
    if(runtimeBytes===null||runtimeBytes>SVGA_MAX_RUNTIME_BYTES)fail('runtimeLimit','The decoded bitmap and canvas budget exceeds 3 MB.',{runtimeBytes,maxBytes:SVGA_MAX_RUNTIME_BYTES});
  }
  progress({phase:'done',progress:100});
  const imageKeys=layers.map(layer=>layer.key),imageKey=layers.find(layer=>layer.kind==='text')?.key||imageKeys[0];
  const losslessAssets=assets.filter(asset=>replacements.get(asset.key)===losslessCandidates.get(asset.key)&&losslessCandidates.has(asset.key));
  const lossless={optimizedImages:losslessAssets.length,imageBytesSaved:losslessAssets.reduce((sum,asset)=>sum+(runtimeReplacements.get(asset.key)?.bytes||asset.bytes).length-replacements.get(asset.key).bytes.length,0),packagingBytesSaved:baseline.packagingBytesSaved,bytesSaved:(baseline.nativeBytes??baseline.bytes.length)-losslessBytes,beforeBytes:baseline.nativeBytes??baseline.bytes.length,afterBytes:losslessBytes};
  lossless.savedBytes=lossless.bytesSaved;lossless.baselineBytes=lossless.beforeBytes;
  return {bytes,mime:'application/octet-stream',info:{...model.info,imageCount:model.info.imageCount+layers.length},imageKey,imageKeys,optimized:replacements.size>0||lossless.bytesSaved>0,optimizedImages:replacements.size,optimizationPasses:passes,lossless,size:bytes.length,runtimeBefore,runtimeBytes,runtimeResizedImages};
}
