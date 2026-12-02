
'use strict';
$('toast').setAttribute('role','status');$('toast').setAttribute('aria-live','polite');$('toast').setAttribute('aria-atomic','true');
function wfLibraryText(a){return [a.title,a.notes,a.folder,a.path,...(a.tags||[]),...(a.bundle?.nodes||[]).map(n=>[n.title,n.body,n.userText,n.annotation,...(n.tags||[]),...(n.rows||[]).flat()].join(' '))].filter(Boolean).join(' ')}
let assetIndex={assets:[],folders:[]},assetETag='new',assetFolder='',assetSelected=new Set(),assetLimit=80,pickTarget=null,tableDrag=null;
const mediaURL=id=>'/api/media/'+encodeURIComponent(id);
let scopedAssetLookup=null;
function assetById(id){
 if(!id)return;
 const assets=assetIndex.assets;
 const lookup=scopedAssetLookup;
 if(lookup?.assets===assets&&typeof id==='string'){
  // Most operations use few assets. Build the index only when repeated scans accumulate.
  if(!lookup.byId&&++lookup.requests===12){
   lookup.byId=new Map();
   for(const asset of assets)if(!lookup.byId.has(asset.id))lookup.byId.set(asset.id,asset);
  }
  if(lookup.byId)return lookup.byId.get(id);
 }
 return assets.find(asset=>asset.id===id);
}
function withAssetLookup(run){
 const assets=assetIndex.assets;
 if(assets.length<1000)return run();
 const previous=scopedAssetLookup;
 scopedAssetLookup={assets,requests:0,byId:null};
 try{return run()}finally{scopedAssetLookup=previous}
}
function withDrawingAssetLookup(draw){
 return !board||board.nodes.length<40?draw():withAssetLookup(draw);
}
const drawBeforeAssetLookup=drawNodes;
drawNodes=function(){return withDrawingAssetLookup(drawBeforeAssetLookup)};
function contentContext(el){const source=window.whiteboardNoteEditor?.sourceContext?.(el);if(source)return source;const node=board?.nodes.find(n=>n.id===el?.closest?.('.node')?.dataset.id);return node?{board:boardId,node,readOnly:false}:null}
function imagesAt(n,r,c){return r===undefined?(n.images||[]):(n.cellImages?.[r]?.[c]||[])}
// A relocated file keeps its resource ID, but must get a fresh decoded image.
// Tokens stay in this document; no filesystem path enters the URL or authored data.
const imageFileSources=new Map(),imageSourceUpdates=new Map();
function imageAssetURL(id,a=assetById(id)){
 const base=mediaURL(id);if(!a)return base;
 const identity=JSON.stringify([a.path,a.mime,a.size]),previous=imageFileSources.get(id);
 if(!previous){imageFileSources.set(id,{identity,url:base});return base}
 if(previous.identity===identity)return previous.url;
 const url=base+(base.includes('?')?'&':'?')+'image='+encodeURIComponent(crypto.randomUUID());
 imageSourceUpdates.set(previous.url,url);imageFileSources.set(id,{identity,url});return url;
}
let libraryImageObserver=null,libraryImageRoot=null;
function mountLibraryImages(){
 const list=$('assetList');if(!list)return;
 if(libraryImageRoot!==list){libraryImageObserver?.disconnect();libraryImageObserver=null;libraryImageRoot=list}
 libraryImageObserver?.disconnect();
 const load=img=>{
  if(!img.isConnected||img.closest('#assetList')!==list)return;
  const a=assetById(img.dataset.libraryImage);
  if(a?.mime?.startsWith('image/'))img.src=imageAssetURL(a.id,a);
 };
 const images=list.querySelectorAll('img[data-library-image]');
 if(typeof IntersectionObserver!=='function'){images.forEach(load);return}
 if(!libraryImageObserver)libraryImageObserver=new IntersectionObserver(entries=>{
  for(const entry of entries)if(entry.isIntersecting){load(entry.target);libraryImageObserver.unobserve(entry.target)}
 },{root:list,rootMargin:'160px 0px'});
 images.forEach(img=>libraryImageObserver.observe(img));
}
function refreshImageSources(){
 for(const a of assetIndex.assets)if(imageFileSources.has(a.id))imageAssetURL(a.id,a);
 if(!imageSourceUpdates.size)return;
 for(const img of document.images){let src=img.getAttribute('src'),next=src;while(imageSourceUpdates.has(next))next=imageSourceUpdates.get(next);if(next!==src)img.src=next}
 imageSourceUpdates.clear();
}
// Playback sources change with the referenced file, while reading keys stay stable.
const playbackFileSources=new Map();
function playbackAssetURL(id,a=assetById(id)){
 const base=mediaURL(id);if(!a)return base;
 const identity=JSON.stringify([a.path,a.mime,a.size]),previous=playbackFileSources.get(id);
 if(!previous){playbackFileSources.set(id,{identity,url:base});return base}
 if(previous.identity===identity)return previous.url;
 const url=base+(base.includes('?')?'&':'?')+'playback='+encodeURIComponent(crypto.randomUUID());
 playbackFileSources.set(id,{identity,url});return url;
}
function playbackSource(a){return ' data-media-asset="'+esc(a.id)+'" data-media-reading-source="'+esc(mediaURL(a.id))+'" src="'+esc(playbackAssetURL(a.id,a))+'"'}
function refreshPlaybackSources(){
 for(const el of document.querySelectorAll('audio[data-media-asset],video[data-media-asset]')){
  const a=assetById(el.dataset.mediaAsset);if(!a)continue;const url=playbackAssetURL(a.id,a);
  if(el.getAttribute('src')===url)continue;
  el._captureReading?.();el.pause();el._prepareReadingReload?.();el.src=url;el.load();
 }
}
function imageURL(im){if(im.assetId)return imageAssetURL(im.assetId);if(/^data:image\/(png|jpeg|gif|webp);base64,/.test(im.data||''))return im.data;return ''}
function imageGallery(images,editable=false,r,c){if(!images.length)return '';return '<div class="cell-images">'+images.map((im,i)=>'<figure><img draggable="false" src="'+esc(imageURL(im))+'" alt="'+esc(im.name||'图片')+'" loading="lazy">'+(editable?'<button type="button" data-remove-image="'+i+'" '+(r!==undefined?'data-r="'+r+'" data-c="'+c+'"':'')+' aria-label="移除图片">×</button>':'')+'</figure>').join('')+'</div>'}
function imageGrid(n){if(!n.cellImages)n.cellImages=[];while(n.cellImages.length<n.rows.length)n.cellImages.push([]);n.cellImages=n.cellImages.slice(0,n.rows.length);for(const row of n.cellImages)while(row.length<n.columns.length)row.push([]);return n.cellImages}
function inlineMarkup(n){
 const mainText=n.type==='note'&&!n.mediaId&&!n.assetId&&!(n.images?.length),field=(key,label)=>'<textarea id="'+key+'" aria-label="'+label+'" placeholder="'+label+'">'+esc(n[key]||'')+'</textarea>';
 const textInMain=n.type!=='table'&&!((n.type==='image'||n.images?.length)&&!n.body),userInMain=!!n.userText&&n.type!=='table';
 const extraOpen=(!userInMain&&!!n.userText)||(n.tags||[]).length>0;
 return '<div class="inline-toolbar inline-ui"><span>直接编辑</span><button id="inlineImages">＋ 图片</button><button id="inlineDetails">来源与备注</button><button id="inlineDone">完成</button></div><div class="edit-scroll inline-ui content-'+(n.type==='table'?'table':n.mediaId?'media':(n.type==='image'||n.images?.length)&&!n.body?'image':n.type)+'"><textarea rows="1" id="title" aria-label="标题" placeholder="标题">'+esc(n.title||'')+'</textarea>'+(n.type==='table'?'<div id="inlineTable"></div>':'')+imageGallery(n.images||[],true)+mediaMarkup(n)+attachmentMarkup(n)+(n.type==='image'&&n.image?imageGallery([{data:n.image}],false):'')+(textInMain?field('body','内容'):'')+(userInMain?field('userText','自己的补充'):'')+(n.annotation?'<div class="visible-annotation"><label>备注</label>'+field('annotation','备注')+'</div>':'')+'</div><details id="inlineMeta" class="inline-ui"><summary>来源与备注</summary><div class="meta-heading">来源与备注<button id="inlineMetaClose" aria-label="关闭来源与备注">×</button></div><label for="url">来源</label><input id="url" placeholder="网页链接或文件路径" value="'+esc(n.url||'')+'">'+(!textInMain?'<label for="body">内容说明</label>'+field('body','内容说明'):'')+'<details id="sourceExtras"'+(extraOpen?' open':'')+'><summary>补充、备注与标签</summary>'+(!userInMain?'<label for="userText">自己的补充</label>'+field('userText','自己的补充'):'')+(!n.annotation?'<label for="annotation">备注</label>'+field('annotation','备注'):'')+'<label for="tags">标签</label><input id="tags" value="'+esc((n.tags||[]).join('，'))+'"></details><button id="inlineDuplicate">复制这块内容</button><button id="inlineDelete">删除这块内容</button></details>'
}
const oldNoteMarkup=noteMarkup;
noteMarkup=function(n){let html=oldNoteMarkup(n);if(editorId===n.id&&selected.has(n.id)){const begin=html.indexOf('<div class="inner">'),end=html.indexOf('<span class="port');html=html.slice(0,begin)+'<div class="inner editing">'+inlineMarkup(n)+'</div>'+html.slice(end);return html}
 let extra=imageGallery(n.images||[]);if(n.mediaId){const a=assetById(n.mediaId);extra+=(a?.mime?.startsWith('video/')?'<video class="inline-ui" controls preload="metadata" src="'+mediaURL(a.id)+'"></video>':a?.mime?.startsWith('audio/')?'<audio class="inline-ui" controls preload="metadata" src="'+mediaURL(a.id)+'"></audio>':'')}
 if(extra)html=html.replace('<div class="body">',extra+'<div class="body">');return html};
const oldOpenEditor=openEditor;
openEditor=function(id){if(!board.nodes.some(n=>n.id===id))return;oldOpenEditor(id)};
function bindInline(){const n=board?.nodes.find(n=>n.id===editorId&&selected.has(n.id));if(!n||!$('inlineDone'))return;
 const update=()=>{drawEdges();renderOutline();change()};for(const key of ['title','body','userText','annotation','url','tags']){bindContentInput($(key),()=>key==='tags'?(n.tags||[]):(n[key]||''),value=>{n[key]=value;update()},value=>key==='tags'?value.split(/[,，\n]/).map(x=>x.trim()).filter(Boolean):value)}
 $('inlineDone').onclick=()=>{editorId=null;drawNodes()};$('inlineDetails').onclick=()=>{$('inlineMeta').open=!$('inlineMeta').open;growContentFields()};$('inlineMetaClose').onclick=()=>{$('inlineMeta').open=false};$('inlineImages').onclick=()=>chooseImages({nodeId:n.id});$('inlineDuplicate').onclick=duplicate;$('inlineDelete').onclick=removeSelected;
 document.querySelectorAll('[data-inline-color]').forEach(b=>b.onclick=()=>{undoPoint();n.color=b.dataset.inlineColor;drawNodes();change()});
 if(n.type==='table'){mountTableEditor(n);const actions=$('inlineTable').querySelector('.table-actions');document.querySelector('.live-layout .inline-toolbar').prepend(actions)}bindImageRemoval(n);const area=document.querySelector('.live-layout .edit-scroll');area.ondragover=e=>e.preventDefault();area.ondrop=e=>{if(e.target.closest('[data-cell]'))return;e.preventDefault();e.stopPropagation();attachDrop(e,{nodeId:n.id})};area.onpaste=e=>{if(e.clipboardData.files.length){e.preventDefault();e.stopPropagation();attachFiles(e.clipboardData.files,{nodeId:n.id})}};
}
function bindImageRemoval(n){document.querySelectorAll('.live-layout [data-remove-image]').forEach(b=>b.onclick=()=>{undoPoint();const images=b.dataset.r!==undefined?imagesAt(n,+b.dataset.r,+b.dataset.c):n.images;images.splice(+b.dataset.removeImage,1);openEditor(n.id);change()})}
function tablePreview(n){return '<table class="table-preview"><thead><tr>'+n.columns.slice(0,4).map(c=>'<th>'+esc(c)+'</th>').join('')+'</tr></thead><tbody>'+n.rows.slice(0,3).map((r,ri)=>'<tr>'+r.slice(0,4).map((c,ci)=>'<td>'+esc(c)+imageGallery(imagesAt(n,ri,ci))+'</td>').join('')+'</tr>').join('')+'</tbody></table><div class="table-count">'+n.rows.length+' 行 · '+n.columns.length+' 列 · 双击原位编辑</div>'}
function moveTable(n,axis,from,to){if(from===to)return;undoPoint();imageGrid(n);cellItemGrid(n);const move=a=>a.splice(to,0,a.splice(from,1)[0]);if(axis==='row'){move(n.rows);move(n.rowIds);move(n.cellImages);move(n.cellItems)}else{move(n.columns);move(n.columnIds);if(n.columnWidths?.length===n.columns.length)move(n.columnWidths);n.rows.forEach(move);n.cellImages.forEach(move);n.cellItems.forEach(move)}openEditor(n.id);change()}
mountTableEditor=function(n){imageGrid(n);cellItemGrid(n);$('inlineTable').innerHTML=tableLayout(n);
 const update=()=>{renderOutline();change()},rebuild=()=>{openEditor(n.id);change()};$('inlineTable').querySelectorAll('[data-column]').forEach(el=>{bindContentInput(el,()=>n.columns[+el.dataset.column],value=>{n.columns[+el.dataset.column]=value;update()})});
 $('inlineTable').querySelectorAll('[data-row]').forEach(el=>{bindContentInput(el,()=>n.rows[+el.dataset.row][+el.dataset.col],value=>{n.rows[+el.dataset.row][+el.dataset.col]=value;update()});el.onpaste=e=>{if(e.clipboardData.files.length){e.preventDefault();e.stopPropagation();attachFiles(e.clipboardData.files,{nodeId:n.id,r:+el.dataset.row,c:+el.dataset.col});return}const text=e.clipboardData.getData('text/plain');if(!text.includes('\t'))return;e.preventDefault();e.stopPropagation();try{const matrix=parseDelimited(text,'\t'),r=+el.dataset.row,c=+el.dataset.col,w=Math.max(n.columns.length,c+Math.max(...matrix.map(x=>x.length))),h=Math.max(n.rows.length,r+matrix.length);if(w>100||h>5000)throw Error('最多100列、5000行');undoPoint();while(n.columns.length<w){n.columns.push('列 '+(n.columns.length+1));if(n.columnWidths)n.columnWidths.push(160);n.rows.forEach(row=>row.push(''))}while(n.rows.length<h)n.rows.push(n.columns.map(()=>''));matrix.forEach((row,i)=>row.forEach((v,j)=>n.rows[r+i][c+j]=v));rebuild()}catch(err){toast(err.message)}}});
 $('inlineTable').querySelectorAll('[data-add-images]').forEach(b=>b.onclick=()=>{const [r,c]=b.dataset.addImages.split(',').map(Number);chooseImages({nodeId:n.id,r,c})});
 $('inlineTable').querySelectorAll('[data-cell]').forEach(td=>{td.ondragover=e=>{e.preventDefault();td.classList.add('drop-target')};td.ondragleave=()=>td.classList.remove('drop-target');td.ondrop=e=>{td.classList.remove('drop-target');if(tableDrag)return;e.preventDefault();e.stopPropagation();const [r,c]=td.dataset.cell.split(',').map(Number);attachDrop(e,{nodeId:n.id,r,c})}});
 $('inlineTable').querySelectorAll('.table-grip').forEach(el=>{el.ondragstart=e=>{tableDrag={nodeId:n.id,axis:el.dataset.axis,index:+el.dataset.index};e.dataTransfer.setData('application/x-table-order',JSON.stringify(tableDrag));e.stopPropagation()};el.ondragend=()=>tableDrag=null});
 $('inlineTable').querySelectorAll('[data-row-target],[data-col-target]').forEach(el=>{el.ondragover=e=>{if(tableDrag)e.preventDefault()};el.ondrop=e=>{if(!tableDrag||tableDrag.nodeId!==n.id)return;const key=tableDrag.axis==='row'?'rowTarget':'colTarget';if(el.dataset[key]===undefined)return;e.preventDefault();e.stopPropagation();const d=tableDrag;tableDrag=null;moveTable(n,d.axis,d.index,+el.dataset[key])}});
 $('tableFit').onclick=()=>{const el=document.querySelector('.live-layout'),grid=el.querySelector('.table-scroll'),table=el.querySelector('.edit-table');undoPoint();const height=table.style.height;table.style.height='auto';const natural=table.offsetHeight;table.style.height=height;const scale=window.whiteboardCanvasObjects?.scaleOf(n)||1,chrome=el.clientHeight-grid.clientHeight,limit=Math.max(240,(canvas.clientHeight-100)/view().z);n.h=Math.max(240,Math.ceil(Math.min(limit,(chrome+natural+2)*scale)));openEditor(n.id);change()};
 $('tableAddRow').onclick=()=>{if(n.rows.length>=5000)return;undoPoint();n.rows.push(n.columns.map(()=>''));rebuild()};$('tableAddColumn').onclick=()=>{if(n.columns.length>=100)return;undoPoint();n.columns.push('列 '+(n.columns.length+1));if(n.columnWidths)n.columnWidths.push(160);n.rows.forEach(r=>r.push(''));rebuild()};$('tableCSV').onclick=()=>{toast('CSV只包含单元格文字；便签、音视频和图片请用白板JSON保存');exportCSV(n)};$('tableFirstHeader').disabled=!n.rows.length;$('tableFirstHeader').onclick=()=>{if(imagesAt(n,0,0).length||n.cellImages[0]?.some(a=>a.length)||n.cellItems[0]?.some(a=>a.length))return toast('首行含附件，请先移出再设为列名');undoPoint();n.columns=n.rows.shift();n.rowIds.shift();n.cellImages.shift();n.cellItems.shift();rebuild()};
 $('inlineTable').querySelectorAll('[data-remove-col]').forEach(b=>b.onclick=()=>{if(n.columns.length===1)return toast('至少保留一列');const i=+b.dataset.removeCol;confirmTableDelete('删除这一列及其中的内容？',()=>{undoPoint();n.columns.splice(i,1);n.columnIds.splice(i,1);n.columnWidths?.splice(i,1);n.rows.forEach(r=>r.splice(i,1));n.cellImages.forEach(r=>r.splice(i,1));n.cellItems.forEach(r=>r.splice(i,1));rebuild()})});$('inlineTable').querySelectorAll('[data-remove-row]').forEach(b=>b.onclick=()=>{const i=+b.dataset.removeRow;confirmTableDelete('删除这一行及其中的内容？',()=>{undoPoint();n.rows.splice(i,1);n.rowIds.splice(i,1);n.cellImages.splice(i,1);n.cellItems.splice(i,1);rebuild()})});bindImageRemoval(n);
};
let assetReadSequence=0,assetWriteSequence=0,assetReadPending=null,assetCatalogReady=false,assetReadState='loading',assetReadError='';
const assetWritesPending=new Set();
function renderAssetReadState(){
 const list=$('assetList'),count=$('assetCount'),pane=$('assetPane');if(!list||!count||!pane)return;
 let status=$('assetReadStatus');
 if(!status){status=document.createElement('div');status.id='assetReadStatus';status.className='library-read-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.innerHTML='<p></p><button id="assetReadRetry" hidden>重试</button>';count.after(status);$('assetReadRetry').onclick=()=>loadAssets().catch(()=>{})}
 list.setAttribute('aria-busy',String(assetReadState==='loading'));
 count.hidden=!assetCatalogReady;list.querySelectorAll('.explorer-empty').forEach(element=>element.hidden=!assetCatalogReady);
 status.hidden=assetCatalogReady&&!assetReadError;
 status.querySelector('p').textContent=assetReadError?'内容库暂时未能读取：'+assetReadError:'正在读取内容库…';
 $('assetReadRetry').hidden=!assetReadError;
}
function loadAssets(){
 const sequence=++assetReadSequence;
 assetReadState='loading';assetReadError='';renderAssetReadState();
 const task=(async()=>{
  try{
  while(true){
   await Promise.all([...assetWritesPending]);
   if(sequence!==assetReadSequence){await assetReadPending;return false}
   const writeSequence=assetWriteSequence;
   let r,next,error;
   try{r=await api('/api/assets');next=await r.json()}catch(e){error=e}
   // Superseded callers wait for the latest refresh, including its failures.
   if(sequence!==assetReadSequence){await assetReadPending;return false}
   // A save that overlapped the request invalidates both its data and its ETag.
   if(writeSequence!==assetWriteSequence||assetWritesPending.size)continue;
   if(error)throw error;
   syncLibraryFolderNavigation(assetIndex,next);assetIndex=next;assetCatalogReady=true;
   assetETag=r.headers.get('ETag');renderAssets();return true;
  }
  }catch(error){if(sequence===assetReadSequence)assetReadError=error.message;throw error}
  finally{if(sequence===assetReadSequence){assetReadState=assetReadError?'failed':'ready';renderAssetReadState()}}
 })();
 assetReadPending=task;return task;
}
async function saveAssets(next){
 let finish;const pending=new Promise(resolve=>finish=resolve),expected=assetETag;
 assetWritesPending.add(pending);assetWriteSequence++;
 try{
  prepareLibraryFolderIds(next);
  const r=await api('/api/assets',{method:'PUT',headers:{'Content-Type':'application/json','If-Match':expected},body:JSON.stringify(next)});
  const result=await r.json();next.folderIds=result.folderIds;
  // Hosted saves assign file revisions and timestamps. Keep their confirmed
  // values in this same snapshot without replacing content or catalog order.
  if(Array.isArray(result.fileStates)){
   const states=new Map(result.fileStates.map(item=>[item.id,item]));
   for(const item of next.assets){const saved=states.get(item.id);if(saved){item.etag=saved.etag;item.updated=saved.updated;item.folderId=saved.folderId}}
  }
  syncLibraryFolderNavigation(assetIndex,next);assetIndex=next;assetCatalogReady=true;assetReadError='';
  assetETag=r.headers.get('ETag');renderAssets();return true;
 }catch(e){toast(e.message);return false}
 finally{assetWritesPending.delete(pending);finish()}
}
function allAssetFolders(){const set=new Set(assetIndex.folders);for(const path of [...set,...assetIndex.assets.filter(a=>!a.archived).map(a=>a.folder)]){let parts=path.split('/');while(parts.length){set.add(parts.join('/'));parts.pop()}}return [...set].filter(Boolean).sort((a,b)=>a.localeCompare(b,'zh-CN'))}
function renderAssets(){if(!$('assetList'))return;const select=$('assetFolder');select.innerHTML='<option value="">全部素材</option>'+allAssetFolders().map(f=>'<option value="'+esc(f)+'">'+esc(f)+'</option>').join('');select.value=assetFolder;const q=$('assetSearch').value.toLowerCase();const list=assetIndex.assets.filter(a=>(!assetFolder||a.folder===assetFolder||a.folder.startsWith(assetFolder+'/'))&&wfLibraryText(a).toLowerCase().includes(q));$('assetCount').textContent=list.length+' 项 · 选中 '+assetSelected.size+' 项';$('assetList').innerHTML=list.slice(0,assetLimit).map(a=>'<div class="asset-row '+(assetSelected.has(a.id)?'selected':'')+'" draggable="true" data-asset="'+a.id+'"><input type="checkbox" aria-label="选择 '+esc(a.title)+'" '+(assetSelected.has(a.id)?'checked':'')+'>'+(a.mime?.startsWith('image/')?'<img loading="lazy" data-library-image="'+esc(a.id)+'" alt="">':'<span class="asset-icon">'+(a.mime?.startsWith('video/')?'▶':a.mime?.startsWith('audio/')?'♪':'▤')+'</span>')+'<div><b>'+esc(a.title)+'</b><small>'+esc(a.folder)+'</small></div><button data-asset-preview="'+a.id+'" title="预览">↗</button></div>').join('')+(list.length>assetLimit?'<button id="assetMore">显示更多</button>':'');
 mountLibraryImages();
 $('assetList').querySelectorAll('[data-asset]').forEach(el=>{el.onclick=e=>{if(e.target.closest('button'))return;const id=el.dataset.asset;if(e.ctrlKey||e.shiftKey||e.target.type==='checkbox'){assetSelected.has(id)?assetSelected.delete(id):assetSelected.add(id)}else assetSelected=new Set([id]);renderAssets()};el.ondblclick=()=>previewAsset(el.dataset.asset);el.ondragstart=e=>{if(!assetSelected.has(el.dataset.asset))assetSelected=new Set([el.dataset.asset]);e.dataTransfer.setData('application/x-creative-assets',JSON.stringify([...assetSelected]));e.dataTransfer.effectAllowed='copy'}});$('assetList').querySelectorAll('[data-asset-preview]').forEach(b=>b.onclick=()=>previewAsset(b.dataset.assetPreview));if($('assetMore'))$('assetMore').onclick=()=>{assetLimit+=80;renderAssets()};
}
function previewAsset(id){
 const a=assetById(id);if(!a)return;
 const url=mediaURL(a.id),media=a.mime?.startsWith('video/')||a.mime?.startsWith('audio/'),
 content=a.mime?.startsWith('image/')?'<img class="asset-full" src="'+imageAssetURL(a.id)+'">':a.mime?.startsWith('video/')?'<video class="asset-full" controls'+playbackSource(a)+'></video>':a.mime?.startsWith('audio/')?'<audio controls'+playbackSource(a)+'></audio>':'<p>此格式可打开原文件查看。</p>',
 body='<h2 title="'+esc(a.title)+'">'+esc(a.title)+'</h2>'+content+'<p class="source-path">'+esc(a.path)+'</p><a href="'+url+'" target="_blank" rel="noopener">打开 / 下载文件</a>';
 showDialog(media?'<div class="media-preview">'+body+'</div>':body,[['修改说明',()=>{$('dialog').close();editAsset(id)}],['关闭',()=>$('dialog').close()]]);
 if(media){
  const player=$('dialogBody').querySelector('audio,video');if(player)bindMediaState(player);
  onDialogDismiss(()=>{player?.pause();player?._captureReading?.()});
  // Keep this player in its original document. The workbench can make the
  // existing preview visible beside writing without restarting its source.
  let host;try{if(parent!==window)host=parent.whiteboardWorkspace}catch{}
  if(player&&host?.canListen?.(window)){
   const watching=player.tagName==='VIDEO';
   const dialog=$('dialog'),description=$('dialogActions').firstElementChild,close=$('dialogActions').lastElementChild;
   let ended=false;
   const session={kind:watching?'video':'audio',current:()=>!ended&&dialog.open&&player.isConnected&&$('dialogBody').contains(player),pause:()=>{player.pause();player._captureReading?.()},expand:()=>mode(false),close:()=>{if(session.current())dialog.close()},setWritingTarget:target=>{resume.textContent=target.text;resume.disabled=target.disabled}};
   function mode(compact){if(!session.current()||!host.setListening(window,session,compact))return;document.documentElement.classList.toggle('listening-preview',compact);description.hidden=compact;start.hidden=compact;resume.hidden=expand.hidden=!compact;close.textContent=compact?(watching?'结束观看':'结束试听'):'关闭'}
   const start=document.createElement('button');start.id='listenWhileWriting';start.textContent=watching?'边看边写':'边听边写';start.onclick=()=>mode(true);
   const resume=document.createElement('button');resume.id='listeningResume';resume.textContent='继续写';resume.hidden=true;resume.onclick=()=>{if(session.current())host.resumeWriting(window,session)};
   const expand=document.createElement('button');expand.id='listeningExpand';expand.textContent='展开资料';expand.hidden=true;expand.onclick=session.expand;
   $('dialogActions').append(start,resume,expand);
   onDialogDismiss(()=>{ended=true;document.documentElement.classList.remove('listening-preview');host.endListening(window,session)});
  }
 }
}
function editAsset(id){return window.whiteboardLibraryEditing.editFile(id)}
function libraryImportError(error){if(!window.whiteboardImports?.handlesLibraryError?.(error))toast(error.message)}
async function uploadFiles(files,folder=assetFolder,options={}){
 const added=[],target=libraryFolderTarget(folder);
 for(const file of files){
  const r=await api('/api/assets/upload',{method:'POST',headers:{'Content-Type':'application/octet-stream','X-File-Name':encodeURIComponent(file.name),'X-Folder':encodeURIComponent(target.path),'X-Folder-Id':target.id,...(options.attachmentBoard?{'X-Attachment-Board':options.attachmentBoard}:{})},body:file});
  const item=await r.json();added.push(item);if(!target.id&&target.path&&item.importFolderId)target.id=item.importFolderId;
 }
 await loadAssets();
 if(added.some(a=>a.destinationMissing))toast('原文件夹已移除，文件留在内容库根目录。');
 return added.map(a=>({...a,...assetById(a.id)}));
}
function chooseImages(target){pickTarget=target;$('imageFiles').click()}
async function attachFiles(files,target){try{const images=[...files].filter(f=>/^image\/(png|jpeg|webp|gif)$/.test(f.type));if(!images.length)return toast('这里支持PNG、JPG、WebP和GIF图片');const list=await uploadFiles(images);attachAssets(list.map(a=>a.id),target)}catch(e){toast(e.message)}}
function attachAssets(ids,target){const n=board.nodes.find(n=>n.id===target.nodeId);if(!n)return;const list=ids.map(assetById).filter(a=>a&&/^image\/(png|jpeg|webp|gif)/.test(a.mime));if(!list.length)return toast('请选择图片素材');undoPoint();let dest;if(target.r!==undefined){imageGrid(n);dest=n.cellImages[target.r][target.c]}else{n.images??=[];dest=n.images}dest.push(...list.map(a=>({assetId:a.id,name:a.title})));openEditor(n.id);change()}
async function attachDrop(e,target){try{const raw=e.dataTransfer.getData('application/x-creative-assets');if(raw)return attachAssets(JSON.parse(raw),target);if(e.dataTransfer.files.length)return attachFiles(e.dataTransfer.files,target)}catch(err){toast(err.message)}}
async function placeAssets(ids,p=center()){const list=ids.map(assetById).filter(Boolean),nodes=[];let x=p.x;for(const a of list){let w=340,h=240;if(/^image\/(png|jpeg|webp|gif)/.test(a.mime)){const size=await new Promise(resolve=>{const im=new Image();im.onload=()=>resolve({w:im.naturalWidth,h:im.naturalHeight});im.onerror=()=>resolve({w:340,h:240});im.src=mediaURL(a.id)});h=Math.max(160,Math.min(900,w*size.h/size.w+65))}nodes.push({id:uid(),type:'note',title:a.title,body:a.notes||'',tags:a.tags||[],url:a.path,assetId:a.id,images:a.mime?.startsWith('image/')?[{assetId:a.id,name:a.title}]:[],mediaId:/^(audio|video)\//.test(a.mime)?a.id:undefined,x,y:p.y,w,h,color:'#ffffff'});x+=w+35}if(nodes.length)insertBundle({nodes,edges:[]},p)}
const oldImportFiles=importFiles;
importFiles=async function(files,p=center()){const media=[...files].filter(f=>/^(image|video|audio)\//.test(f.type)),rest=[...files].filter(f=>!media.includes(f));if(media.length)try{const list=await uploadFiles(media);await placeAssets(list.map(a=>a.id),p)}catch(e){toast(e.message)}if(rest.length)await oldImportFiles(rest,p)};
canvas.ondrop=e=>{if(e.target.closest('.inline-ui')&&!e.target.closest('.empty-actions'))return;e.preventDefault();const raw=e.dataTransfer.getData('application/x-creative-assets');if(raw){try{placeAssets(JSON.parse(raw),worldPoint(e.clientX,e.clientY))}catch(err){toast(err.message)}}else importFiles(e.dataTransfer.files,worldPoint(e.clientX,e.clientY))};
const pane=document.createElement('aside');pane.id='assetPane';pane.hidden=true;pane.innerHTML='<div class="manager-head"><b>素材</b><button id="assetClose">×</button></div><select id="assetFolder" aria-label="素材文件夹"></select><input id="assetSearch" placeholder="搜索名称、备注、标签"><div class="asset-actions"><button id="assetFolderNew">新文件夹</button><button id="assetUpload">导入文件</button><button id="assetReload">刷新</button></div><small id="assetCount"></small><div id="assetList"></div><div class="asset-actions"><button id="assetPlace">放到白板</button><button id="assetMove">移动分类</button><button id="assetEdit">编辑说明</button></div><p class="manager-hint">拖动素材到白板或表格单元格。也可以将电脑里的文件拖到这里。移动分类只改变素材目录，不搬动原文件。</p>';
document.querySelector('main').prepend(pane);const input=document.createElement('input');input.id='imageFiles';input.type='file';input.accept='image/png,image/jpeg,image/webp,image/gif';input.multiple=true;input.hidden=true;document.body.append(input);input.onchange=()=>{if(pickTarget)attachFiles(input.files,pickTarget);input.value=''};const upload=document.createElement('input');upload.id='assetFiles';upload.type='file';upload.multiple=true;upload.hidden=true;document.body.append(upload);upload.onchange=()=>{uploadFiles(upload.files).catch(libraryImportError);upload.value=''};
$('assetsButton').onclick=async()=>{pane.hidden=!pane.hidden;if(!pane.hidden){$('manager').hidden=$('outline').hidden=true;try{await loadAssets()}catch(e){toast(e.message)}}};$('assetClose').onclick=()=>pane.hidden=true;$('assetFolder').onchange=e=>{assetFolder=e.target.value;assetLimit=80;assetSelected.clear();renderAssets()};$('assetSearch').oninput=()=>{assetLimit=80;renderAssets()};$('assetReload').onclick=()=>loadAssets().catch(e=>toast(e.message));$('assetUpload').onclick=()=>upload.click();pane.ondragover=e=>e.preventDefault();pane.ondrop=e=>{e.preventDefault();if(e.dataTransfer.files.length)uploadFiles(e.dataTransfer.files).catch(libraryImportError)};$('assetPlace').onclick=()=>placeAssets([...assetSelected]);$('assetEdit').onclick=()=>{if(assetSelected.size!==1)return toast('先选择一项素材');editAsset([...assetSelected][0])};$('assetFolderNew').onclick=()=>askName('文件夹名称（可用 / 建子文件夹）',assetFolder?assetFolder+'/新文件夹':'新文件夹',name=>{const next=clone(assetIndex);if(!next.folders.includes(name))next.folders.push(name);saveAssets(next).then(ok=>{if(ok){assetFolder=name;renderAssets()}})});
$('assetMove').onclick=()=>{if(!assetSelected.size)return toast('先选择素材');showDialog('<h2>移动素材分类</h2><select id="assetMoveFolder">'+allAssetFolders().map(f=>'<option value="'+esc(f)+'">'+esc(f)+'</option>').join('')+'</select><p>原文件保持在原路径。</p>',[['取消',()=>$('dialog').close()],['移动',async()=>{const next=clone(assetIndex),folder=$('assetMoveFolder').value;next.assets.forEach(a=>{if(assetSelected.has(a.id))a.folder=folder});if(await saveAssets(next)){$('dialog').close();assetFolder=folder;renderAssets()}}]])};
loadAssets().catch(e=>console.warn(e.message));

function markdownImage(im){const a=im.assetId?assetById(im.assetId):null;const url=a?a.path.replace(/\\/g,'/'):im.data||'';return url?'!['+String(im.name||a?.title||'图片').replace(/[\[\]]/g,'')+'](<'+url+'>)':''}
const textTableMarkdown=tableMarkdown;
tableMarkdown=function(n){const cell=(text,r,c)=>String(text).replace(/\|/g,'\\|').replace(/\r?\n/g,'<br>')+imagesAt(n,r,c).map(im=>'<br>'+markdownImage(im)).join('');return '| '+n.columns.map(c=>String(c).replace(/\|/g,'\\|').replace(/\r\n|\r|\n/g,'<br>')).join(' | ')+' |\n| '+n.columns.map(()=>'---').join(' | ')+' |\n'+n.rows.map((r,ri)=>'| '+r.map((c,ci)=>cell(c,ri,ci)).join(' | ')+' |').join('\n')};
exportMarkdown=function(){const text='# '+board.name+'\n\n'+ordered().map(n=>'## '+(n.title||'未命名')+'\n\n'+(n.body||'')+'\n\n'+(n.images||[]).map(markdownImage).join('\n\n')+(n.type==='table'?'\n\n'+tableMarkdown(n):'')+(n.userText?'\n\n### 自己的补充\n\n'+n.userText:'')+(n.annotation?'\n\n### 备注\n\n'+n.annotation:'')+(n.url?'\n\n来源：'+n.url:'')+'\n\n标签：'+(n.tags||[]).join('、')+'\n').join('\n')+'\n## 连线\n\n'+board.edges.map(e=>'- '+(board.nodes.find(n=>n.id===e.from)?.title||e.from)+' → '+(board.nodes.find(n=>n.id===e.to)?.title||e.to)+'：'+(e.label||'')).join('\n');download(text,board.name+'.md','text/markdown;charset=utf-8')};
$('markdown').onclick=exportMarkdown;

const manageAction=$('manage').onclick;$('manage').onclick=async()=>{if($('manager').hidden)$('assetPane').hidden=true;await manageAction()};
const outlineAction=$('toggleOutline').onclick;$('toggleOutline').onclick=()=>{if($('outline').hidden)$('assetPane').hidden=true;outlineAction()};

function tableLayout(n){return '<div class="table-actions"><button id="tableAddRow">＋ 行</button><button id="tableAddColumn">＋ 列</button><details class="table-options inline-ui"><summary>更多</summary><div><button id="tableFit">按内容调整高度</button><button id="tableCSV">导出 CSV</button><button id="tableFirstHeader">首行作为列名</button></div></details></div><p class="table-help">拖行号 / 列名旁的 ⋮⋮ 调整顺序。图片和文字都能拖入单元格，可放多张图片。</p><div class="table-scroll"><table class="edit-table" style="min-width:'+Math.max(360,n.columns.length*160+38)+'px"><thead><tr><th class="row-number"></th>'+n.columns.map((c,ci)=>'<th data-col-target="'+ci+'"><span class="table-grip" draggable="true" data-axis="column" data-index="'+ci+'">⋮⋮</span><button class="col-remove" data-remove-col="'+ci+'">×</button><input data-column="'+ci+'" aria-label="列名 '+(ci+1)+'" value="'+esc(c)+'"></th>').join('')+'</tr></thead><tbody>'+n.rows.map((r,ri)=>'<tr data-row-target="'+ri+'"><td class="row-number"><span class="table-grip" draggable="true" data-axis="row" data-index="'+ri+'"><span class="grip-icon">⋮⋮</span> '+(ri+1)+'</span><button class="col-remove" data-remove-row="'+ri+'">×</button></td>'+r.map((c,ci)=>'<td data-cell="'+ri+','+ci+'"><textarea data-row="'+ri+'" data-col="'+ci+'" aria-label="第'+(ri+1)+'行第'+(ci+1)+'列">'+esc(c)+'</textarea>'+imageGallery(imagesAt(n,ri,ci),true,ri,ci)+cellContentMarkup(n,ri,ci)+'<button class="add-cell-image" data-add-images="'+ri+','+ci+'">＋ 文件</button></td>').join('')+'</tr>').join('')+'</tbody></table></div>'}

// Preview and editor share their content tree, geometry and typography.
function readableLayout(n){let html=inlineMarkup(n);if(n.type==='table')html=html.replace('<div id="inlineTable"></div>','<div id="inlineTable">'+tableLayout(n)+'</div>');return html.replace(/\binline-ui\b/g,'').replace(/\bid="/g,'data-preview-id="').replace(/<input\b/g,'<input readonly tabindex="-1"').replace(/<textarea\b/g,'<textarea readonly tabindex="-1"').replace(/<button\b/g,'<button disabled tabindex="-1"').replace(/<(video|audio|a) class=""/g,'<$1 class="inline-ui"')}
noteMarkup=function(n){if(n.type==='frame')return oldNoteMarkup(n);let html=oldNoteMarkup(n),begin=html.indexOf('<div class="inner">'),end=html.indexOf('<span class="port'),editing=editorId===n.id&&selected.has(n.id);return html.slice(0,begin)+'<div class="inner editing '+(editing?'live-layout':'read-layout')+'">'+(editing?inlineMarkup(n):readableLayout(n))+'</div>'+html.slice(end)};
// Never pass Ctrl-wheel / trackpad pinch through to browser page zoom.
function handleWorkspaceWheel(e){
 if(!board||document.getElementById('imageViewer')&&!document.getElementById('imageViewer').hidden)return;
 const target=e.target instanceof Element?e.target:null;
 const fontPopup=target?.closest('#textSizeTools[open]:not([hidden]) .text-size-popup');
 if(target?.closest('#inlineMeta[open]')){
  e.stopImmediatePropagation();if(e.ctrlKey||e.metaKey)e.preventDefault();return;
 }
 if(fontPopup){
  e.preventDefault();e.stopImmediatePropagation();
  if(!e.ctrlKey&&!e.metaKey){const unit=e.deltaMode===1?16:e.deltaMode===2?fontPopup.clientHeight:1;fontPopup.scrollTop+=e.deltaY*unit;fontPopup.scrollLeft+=e.deltaX*unit}
  return;
 }
 if(e.ctrlKey||e.metaKey){e.preventDefault();e.stopImmediatePropagation();if(target?.closest('.web-navigation-cover'))return;if(target?.closest('#canvas')){const dy=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1);zoom(Math.exp(-Math.max(-200,Math.min(200,dy))*0.004*(window.whiteboardNavigation?.read().zoomSpeed||1)),e.clientX,e.clientY)}return}
 if(!target?.closest('#canvas'))return;
 if(target.closest('#canvasTools,#creationDock,#textSizeTools,.story-tool-list')){e.stopImmediatePropagation();return}
 const scroller=target.closest('.edit-scroll,.table-scroll,.cell-images,.inner');
 if(scroller){e.stopImmediatePropagation();return}
 e.preventDefault();e.stopImmediatePropagation();const unit=e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1;view().x-=(e.deltaX+(e.shiftKey?e.deltaY:0))*unit;view().y-=(e.shiftKey?0:e.deltaY)*unit;moveView();change(true)
}
window.addEventListener('wheel',handleWorkspaceWheel,{capture:true,passive:false});
window.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&['+','=','-','0','Add','Subtract'].includes(e.key)){e.preventDefault();e.stopImmediatePropagation();if(e.key==='0'){const r=canvas.getBoundingClientRect();zoom(1/view().z,r.left+r.width/2,r.top+r.height/2)}else zoom(e.key==='-'||e.key==='Subtract'?1/1.1:1.1)}},{capture:true});
for(const name of ['gesturestart','gesturechange','gestureend'])window.addEventListener(name,e=>e.preventDefault(),{passive:false});

function mediaMarkup(n){const a=n.mediaId?assetById(n.mediaId):null;return a?.mime?.startsWith('video/')?'<video class="inline-ui" controls preload="metadata"'+playbackSource(a)+'></video>':a?.mime?.startsWith('audio/')?'<audio class="inline-ui" controls preload="metadata"'+playbackSource(a)+'></audio>':''}
function growContentFields(root=document){
 const candidates=root.querySelectorAll('.node textarea'),fields=[];
 // Apply visibility to the whole board before measuring its text. Alternating
 // class writes and width reads forces a layout for each empty field.
 for(const el of candidates){
  const empty=!el.value.trim();
  if(el.classList.contains('empty-field')!==empty)el.classList.toggle('empty-field',empty);
 }
 for(const el of candidates){
  const s=getComputedStyle(el),key=JSON.stringify([el.value,el.offsetWidth,s.fontSize,s.fontFamily,s.lineHeight,s.minHeight,s.paddingTop,s.paddingBottom,s.paddingLeft,s.paddingRight]);
  if(el._growthKey!==key){el._growthKey=key;fields.push(el)}
 }
 // Read all changed fields after resetting them together, then write their measured heights.
 fields.forEach(el=>el.style.height='0px');const heights=fields.map(el=>Math.max(el.scrollHeight+2,el.matches('[data-row]')?40:28));fields.forEach((el,i)=>el.style.height=heights[i]+'px');
}
const beforeUnifiedDraw=drawNodes;drawNodes=function(){beforeUnifiedDraw();growContentFields()};
document.addEventListener('input',e=>{if(e.target.matches('.node textarea'))growContentFields(e.target.closest('.node'))});

function refreshSelectionUI(){document.querySelectorAll('.node[data-id]').forEach(el=>el.classList.toggle('active',selected.has(el.dataset.id)));renderOutline();drawEdges();updateButtons()}


// Folder navigation: one location, a tree, and the contents of that location.
let boardEntry=null,boardExpanded=new Set(['']),assetExpanded=new Set(['']);
function ancestorBoardIds(id){const out=[],seen=new Set();while(id&&!seen.has(id)){seen.add(id);const f=folderData.folders.find(f=>f.id===id);if(!f)break;out.unshift(f);id=f.parent}return out}
function enterBoardFolder(id){folderSelected=id;boardEntry=null;$('boardSearch').value='';for(const f of ancestorBoardIds(id))boardExpanded.add(f.id);renderFolders()}
function boardFolderTree(parent='',depth=0,seen=new Set()){return folderData.folders.filter(f=>f.parent===parent&&!seen.has(f.id)).sort((a,b)=>a.name.localeCompare(b.name,'zh-CN')).map(f=>{const child=folderData.folders.some(x=>x.parent===f.id),open=boardExpanded.has(f.id);return '<div class="explorer-tree-row '+(folderSelected===f.id?'current':'')+'" data-bfolder="'+esc(f.id)+'" draggable="true" style="padding-left:'+(8+depth*15)+'px"><button data-btoggle="'+esc(f.id)+'" aria-label="'+(open?'收起':'展开')+'" '+(!child?'disabled':'')+'>'+(child?(open?'▾':'▸'):'·')+'</button><span>▱ '+esc(f.name)+'</span></div>'+(open?boardFolderTree(f.id,depth+1,new Set([...seen,f.id])):'')}).join('')}
function explorerIcon(kind){
 const paths={folder:'<path d="M3 7V5h6l2 2h10v12H3Z"/>',board:'<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M7 8h5v4H7zM15 8h2M15 11h2M7 16h10"/>',note:'<path d="M5 3h10l4 4v14H5Z M14 3v5h5M8 12h8M8 16h6"/>',table:'<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M3 9h18M3 14h18M9 4v16"/>',image:'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-5 4 4 3-4 6 6"/>',video:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 6 3-6 3Z"/>',audio:'<path d="M9 17V5l11-2v12M9 9l11-2"/><ellipse cx="6" cy="17" rx="3" ry="2"/><ellipse cx="17" cy="15" rx="3" ry="2"/>',bundle:'<rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="5" width="8" height="8" rx="1"/><rect x="5" y="13" width="8" height="8" rx="1"/>',link:'<path d="m10 7 3-3a5 5 0 0 1 7 7l-3 3M14 17l-3 3a5 5 0 0 1-7-7l3-3M8 16l8-8"/>',file:'<path d="M5 3h10l4 4v14H5Z M14 3v5h5"/>'};
 return '<svg class="explorer-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'+(paths[kind]||paths.file)+'</svg>';
}
function boardItemRow(type,id,name,sub){const searching=!!$('boardSearch').value.trim(),detail=searching?sub:'',count=type==='board'?String(sub||'').match(/(\d+) 块内容$/)?.[1]:null;return '<div tabindex="0" class="explorer-item '+(boardEntry?.type===type&&boardEntry.id===id?'selected':'')+'" data-entry-type="'+type+'" data-entry-id="'+esc(id)+'" draggable="true" title="'+esc(name)+'"><span class="explorer-symbol">'+explorerIcon(type)+'</span><div><b>'+esc(name)+'</b>'+(detail?'<small>'+esc(detail)+'</small>':'')+'</div>'+(count&&!searching?'<span class="explorer-count" aria-label="'+count+' 块内容" title="'+count+' 块内容">'+count+'</span>':'')+(type==='board'&&id===boardId?'<em>已打开</em>':'')+'<button type="button" class="explorer-more" aria-label="'+esc(name)+'的更多操作" title="更多操作">⋯</button></div>'}
renderFolders=function(){if(!$('boardContents'))return;const q=$('boardSearch').value.trim().toLowerCase(),path=ancestorBoardIds(folderSelected);$('boardCrumbs').innerHTML='<button data-bcrumb="">我的白板</button>'+path.map(f=>'<span>›</span><button data-bcrumb="'+esc(f.id)+'">'+esc(f.name)+'</button>').join('');$('boardUp').disabled=!folderSelected;$('folderTree').innerHTML='<div class="explorer-tree-row '+(!folderSelected?'current':'')+'" data-bfolder=""><span>▱ 我的白板</span></div>'+boardFolderTree();
 const folders=folderData.folders.filter(f=>q?f.name.toLowerCase().includes(q):f.parent===folderSelected);const boards=boardList.filter(b=>q?b.name.toLowerCase().includes(q):(b.folder||'')===folderSelected||(!folderSelected&&b.folder&&!folderData.folders.some(f=>f.id===b.folder)));
 $('boardContents').innerHTML=folders.map(f=>boardItemRow('folder',f.id,f.name,q?folderPath(f.parent):'文件夹')).join('')+boards.map(b=>boardItemRow('board',b.id,b.name,(q?(folderPath(b.folder)||'我的白板')+' · ':'')+b.count+' 块内容')).join('')||'<div class="explorer-empty">'+(q?'没有找到匹配内容':'这个文件夹还是空的。<br>可以新建白板，或将白板拖到这里。')+'</div>';$('boardLocationHint').textContent=q?'搜索所有白板与文件夹':(folders.length+' 个文件夹 · '+boards.length+' 张白板');
 const listedById=new Map(boards.map(b=>[b.id,b]));
 for(const row of $('boardContents').querySelectorAll('[data-entry-type=board]')){
  const thumbnail=listedById.get(row.dataset.entryId)?.thumbnail;
  if(!thumbnail?.startsWith('data:image/svg+xml;base64,'))continue;
  const image=new Image();image.loading='lazy';image.alt='';image.className='explorer-miniature';image.src=thumbnail;
  row.querySelector('.explorer-symbol').replaceChildren(image);
 }
 $('manager').querySelectorAll('[data-bcrumb]').forEach(b=>b.onclick=()=>enterBoardFolder(b.dataset.bcrumb));$('manager').querySelectorAll('[data-btoggle]').forEach(b=>b.onclick=e=>{e.stopPropagation();boardExpanded.has(b.dataset.btoggle)?boardExpanded.delete(b.dataset.btoggle):boardExpanded.add(b.dataset.btoggle);renderFolders()});
 $('folderTree').querySelectorAll('[data-bfolder]').forEach(el=>{el.title=folderPath(el.dataset.bfolder)||'我的白板';el.onclick=()=>{const id=el.dataset.bfolder;enterBoardFolder(id);if(id){boardEntry={id,type:'folder'};updateBoardSelection()}};wireBoardDrop(el,()=>el.dataset.bfolder);el.ondragstart=e=>{if(!el.dataset.bfolder)return;e.dataTransfer.setData('application/x-creative-folder',el.dataset.bfolder);e.stopPropagation()}});
 // A deliberate touch opens the project; mouse selection and dragging keep their existing meaning.
 $('boardContents').querySelectorAll('[data-entry-id]').forEach(el=>{const entry={id:el.dataset.entryId,type:el.dataset.entryType};el.onclick=e=>{boardEntry=entry;updateBoardSelection();if(e.pointerType==='touch'&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey)openBoardEntry(entry)};el.ondblclick=()=>openBoardEntry(entry);el.onkeydown=e=>{if(e.key==='Enter')openBoardEntry(entry);if(e.key==='F2'){e.preventDefault();boardEntry=entry;renameBoardEntry()}};el.ondragstart=e=>{boardEntry=entry;e.dataTransfer.setData(entry.type==='folder'?'application/x-creative-folder':'application/x-creative-board',entry.id);e.dataTransfer.effectAllowed='move'};if(entry.type==='folder')wireBoardDrop(el,()=>entry.id)});updateBoardSelection();
};
function updateBoardSelection(){$('boardContents').querySelectorAll('[data-entry-id]').forEach(el=>el.classList.toggle('selected',boardEntry?.id===el.dataset.entryId&&boardEntry?.type===el.dataset.entryType));$('boardOpen').disabled=!boardEntry;$('boardRenameEntry').disabled=!boardEntry;$('boardMoveEntry').disabled=!boardEntry;$('boardDeleteFolder').disabled=boardEntry?.type!=='folder'}
function openBoardEntry(entry=boardEntry){if(!entry)return;if(entry.type==='folder')enterBoardFolder(entry.id);else switchBoard(entry.id)}
async function moveBoardObject(entry,parent){if(entry.type==='folder'){const descendants=new Set([entry.id]);let changed=true;while(changed){changed=false;for(const f of folderData.folders)if(descendants.has(f.parent)&&!descendants.has(f.id)){descendants.add(f.id);changed=true}}if(descendants.has(parent))return toast('不能移进自己或自己的子文件夹');const next=clone(folderData),f=next.folders.find(f=>f.id===entry.id);if(!f)return;f.parent=parent;if(!await saveFolders(next))return}else if(entry.id===boardId){undoPoint();board.folder=parent;change();if(!await persist())return}else{try{const r=await api('/api/boards/'+entry.id),b=await r.json();b.folder=parent;await api('/api/boards/'+entry.id,{method:'PUT',headers:{'Content-Type':'application/json','If-Match':r.headers.get('ETag')},body:JSON.stringify(b)})}catch(e){return toast(e.message)}}await listBoards();enterBoardFolder(parent);toast('已移到 '+(folderPath(parent)||'我的白板'))}
function clearBoardDrop(){document.querySelectorAll('#manager .folder-drop').forEach(el=>el.classList.remove('folder-drop'));const hint=$('boardLocationHint');if(hint?.dataset.beforeDrop!==undefined){hint.textContent=hint.dataset.beforeDrop;delete hint.dataset.beforeDrop}}
function wireBoardDrop(el,parent){
 const accepts=e=>!el.disabled&&[...e.dataTransfer.types].some(t=>t==='application/x-creative-board'||t==='application/x-creative-folder');
 el.ondragover=e=>{if(!accepts(e))return;e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='move';clearBoardDrop();el.classList.add('folder-drop');const hint=$('boardLocationHint');hint.dataset.beforeDrop=hint.textContent;hint.textContent='松开：移入 '+(folderPath(parent())||'我的白板')};
 el.ondragleave=e=>{if(!el.contains(e.relatedTarget))clearBoardDrop()};
 el.ondrop=e=>{if(!accepts(e))return;e.preventDefault();e.stopPropagation();clearBoardDrop();const folder=e.dataTransfer.getData('application/x-creative-folder'),id=folder||e.dataTransfer.getData('application/x-creative-board');if(id)Promise.resolve(moveBoardObject({id,type:folder?'folder':'board'},parent())).catch(error=>toast(error.message))};
}
window.addEventListener('dragend',clearBoardDrop);
function renameBoardEntry(){if(!boardEntry)return;const entry={...boardEntry};const item=entry.type==='folder'?folderData.folders.find(f=>f.id===entry.id):boardList.find(b=>b.id===entry.id);if(!item)return;askName('重命名',item.name,async name=>{if(entry.type==='folder'){const next=clone(folderData);next.folders.find(f=>f.id===entry.id).name=name;await saveFolders(next)}else if(entry.id===boardId){undoPoint();board.name=name;change();await persist();await listBoards()}else{try{const r=await api('/api/boards/'+entry.id),b=await r.json();b.name=name;await api('/api/boards/'+entry.id,{method:'PUT',headers:{'Content-Type':'application/json','If-Match':r.headers.get('ETag')},body:JSON.stringify(b)});await listBoards()}catch(e){toast(e.message)}}})}
function moveBoardEntry(){if(!boardEntry)return;const entry={...boardEntry};showDialog('<h2>选择目标文件夹</h2><select id="entryDestination"><option value="">我的白板</option>'+folderData.folders.map(f=>'<option value="'+esc(f.id)+'">'+esc(folderPath(f.id))+'</option>').join('')+'</select>',[['取消',()=>$('dialog').close()],['移动',()=>{const parent=$('entryDestination').value;$('dialog').close();moveBoardObject(entry,parent)}]])}
$('manager').innerHTML='<div class="manager-head"><b>白板文件夹</b><button id="closeManager">×</button></div><div class="explorer-location"><button id="boardUp" title="上一级">↑</button><nav id="boardCrumbs"></nav></div><input id="boardSearch" placeholder="搜索所有白板与文件夹"><div class="folder-actions"><button id="createFolder">＋ 文件夹</button><button id="folderNewBoard">＋ 白板</button></div><div class="explorer-columns"><nav id="folderTree" aria-label="白板文件夹目录"></nav><section><div id="boardContents"></div></section></div><small id="boardLocationHint"></small><div id="folderControls"><button id="boardOpen">打开</button><button id="boardRenameEntry">重命名</button><button id="boardMoveEntry">移动到…</button><button id="boardDeleteFolder">删除空文件夹</button></div><p class="manager-hint">单击选择，双击打开。拖到左侧文件夹即可移动。</p>';
$('manage').textContent='白板文件夹';$('manage').onclick=async()=>{$('manager').hidden=!$('manager').hidden;if(!$('manager').hidden){$('assetPane').hidden=$('outline').hidden=true;try{await loadFolders();await listBoards();enterBoardFolder(board.folder||'')}catch(e){toast(e.message)}}};$('closeManager').onclick=()=>$('manager').hidden=true;$('boardSearch').oninput=renderFolders;$('boardUp').onclick=()=>enterBoardFolder(folderData.folders.find(f=>f.id===folderSelected)?.parent||'');$('createFolder').onclick=()=>askName('在“'+(folderPath(folderSelected)||'我的白板')+'”中新建文件夹','新文件夹',async name=>{const next=clone(folderData),f={id:uid(),name,parent:folderSelected};next.folders.push(f);if(await saveFolders(next)){boardEntry={id:f.id,type:'folder'};renderFolders()}});$('folderNewBoard').onclick=()=>askName('新建白板','未命名白板',name=>newBoard(name).catch(e=>toast(e.message)));$('boardOpen').onclick=()=>openBoardEntry();$('boardRenameEntry').onclick=renameBoardEntry;$('boardMoveEntry').onclick=moveBoardEntry;$('boardDeleteFolder').onclick=async()=>{if(boardEntry?.type!=='folder')return;const id=boardEntry.id;await listBoards();if(folderData.folders.some(f=>f.parent===id)||boardList.some(b=>b.folder===id))return toast('文件夹不为空，请先移走里面的内容');if(await saveFolders({folders:folderData.folders.filter(f=>f.id!==id)})){boardEntry=null;renderFolders()}};wireBoardDrop($('boardContents'),()=>folderSelected);

function assetChildren(parent,folders=allAssetFolders()){return folders.filter(f=>(f.includes('/')?f.slice(0,f.lastIndexOf('/')):'')===parent)}
function assetAncestors(path){const parts=path.split('/').filter(Boolean);return parts.map((_,i)=>parts.slice(0,i+1).join('/'))}
function enterAssetFolder(path){assetFolder=path;assetSelected.clear();assetLimit=80;$('assetSearch').value='';assetAncestors(path).forEach(p=>assetExpanded.add(p));renderAssets()}
function assetFolderTree(parent='',depth=0,children=null,folders=null){if(!children){children=new Map();for(const path of (folders||allAssetFolders())){const at=path.lastIndexOf('/'),folder=at<0?'':path.slice(0,at);if(!children.has(folder))children.set(folder,[]);children.get(folder).push(path)}}return (children.get(parent)||[]).map(path=>{const child=(children.get(path)||[]).length,open=assetExpanded.has(path);return '<div class="explorer-tree-row '+(assetFolder===path?'current':'')+'" data-afolder="'+esc(path)+'" draggable="true" style="padding-left:'+(8+depth*14)+'px"><button data-atoggle="'+esc(path)+'" '+(!child?'disabled':'')+'>'+(child?(open?'▾':'▸'):'·')+'</button><span>▱ '+esc(path.split('/').at(-1))+'</span></div>'+(open?assetFolderTree(path,depth+1,children):'')}).join('')}
function clearAssetDrop(){document.querySelectorAll('#assetPane .folder-drop').forEach(el=>el.classList.remove('folder-drop'))}
function bindAssetFolderDrop(el,path){
 const accepts=e=>!el.disabled&&[...e.dataTransfer.types].some(t=>t==='application/x-creative-assets'||t==='application/x-asset-folder'||t==='Files');
 el.ondragover=e=>{if(!accepts(e))return;e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='move';clearAssetDrop();el.classList.add('folder-drop')};
 el.ondragleave=e=>{if(!el.contains(e.relatedTarget))clearAssetDrop()};
 el.ondrop=async e=>{if(!accepts(e))return;e.preventDefault();e.stopPropagation();clearAssetDrop();try{const folder=e.dataTransfer.getData('application/x-asset-folder');if(folder)return await moveAssetFolder(folder,path());const ids=e.dataTransfer.getData('application/x-creative-assets');if(ids)return await moveAssetItems(JSON.parse(ids),path());if(e.dataTransfer.files.length){const destination=path(),target=libraryFolderTarget(destination),startedAt=assetFolder;const added=await uploadFiles(e.dataTransfer.files,destination);selectLibraryImports(added,target,startedAt)}}catch(err){libraryImportError(err)}};
}
window.addEventListener('dragend',clearAssetDrop);
async function moveAssetItems(ids,path){const next=clone(assetIndex),set=new Set(ids);next.assets.forEach(a=>{if(set.has(a.id))a.folder=path});if(await saveAssets(next)){enterAssetFolder(path);toast('已移动 · Ctrl+Z 撤销');return true}return false}
async function moveAssetFolder(old,parent,newName){if(parent===old||parent.startsWith(old+'/'))return toast('不能移进自己或自己的子文件夹');const dest=(parent?parent+'/':'')+(newName||old.split('/').at(-1));if(dest===old)return;if(allAssetFolders().includes(dest))return toast('目标位置已有同名文件夹');const next=clone(assetIndex),replace=f=>f===old?dest:f.startsWith(old+'/')?dest+f.slice(old.length):f;moveLibraryFolderIds(next,old,dest);next.folders=next.folders.map(replace);if(!next.folders.includes(dest))next.folders.push(dest);next.assets.forEach(a=>a.folder=replace(a.folder));if(await saveAssets(next)){toast('文件夹已更新');return true}}
function renameAssetFolder(path=assetFolder){
 if(!path)return;const target=libraryFolderTarget(path);let busy=false;
 showDialog('<h2>重命名文件夹</h2><input id="nameInput" aria-label="名称" value="'+esc(path.split('/').at(-1))+'"><p id="folderRenameError" role="status" hidden></p>',[['取消',()=>$('dialog').close()],['确定',async()=>{
  if(busy)return;busy=true;const input=$('nameInput'),error=$('folderRenameError'),button=[...$('dialogActions').querySelectorAll('button')].find(el=>el.textContent==='确定');
  const active=()=>input.isConnected&&$('dialog').open;
  const valid=name=>!!name&&!/[\\/]/.test(name)&&name!=='.'&&name!=='..';
  try{
   button.disabled=true;error.hidden=true;
   if(!valid(input.value.trim())){error.textContent='请填写名称，不要使用斜杠或单独的句点。';error.hidden=false;return}
   await loadAssets();if(!active())return;
   const location=libraryFolderLocation(target),name=input.value.trim();
   if(!location){error.textContent='原文件夹已移除，请重新选择。';error.hidden=false;return}
   if(!valid(name)){error.textContent='请填写名称，不要使用斜杠或单独的句点。';error.hidden=false;return}
   if(name===location.split('/').at(-1)){$('dialog').close();return}
   const parent=location.includes('/')?location.slice(0,location.lastIndexOf('/')):'',destination=(parent?parent+'/':'')+name;
   if(allAssetFolders().includes(destination)){error.textContent='同一目录中已有这个名称，请换一个。';error.hidden=false;return}
   input.disabled=true;
   if(await moveAssetFolder(location,parent,name)){if(active())$('dialog').close()}
   else if(active()){error.textContent='未能重命名，输入已保留。可以修改名称或重试。';error.hidden=false}
  }catch(e){if(active()){error.textContent=e.message;error.hidden=false}}
  finally{busy=false;if(input.isConnected)input.disabled=false;if(button.isConnected)button.disabled=false}
 }]]);$('nameInput').focus();$('nameInput').select();
}
function updateAssetSelection(){
 const list=$('assetList');if(!list)return;
 for(const row of list.querySelectorAll('[data-asset]')){const selected=assetSelected.has(row.dataset.asset);row.classList.toggle('selected',selected);row.setAttribute('aria-selected',String(selected));row.querySelector('input[type=checkbox]').checked=selected}
 const folders=$('assetSearch').value.trim()?0:assetChildren(assetFolder).length;
 const matches=libraryMatches();
 $('assetCount').textContent=(folders?folders+' 个文件夹 · ':'')+matches.length+' 项'+(assetSelected.size?' · 已选 '+assetSelected.size+' 项':'');
 return matches;
}
renderAssets=function(){if(!$('assetTree'))return;const q=$('assetSearch').value.trim().toLowerCase(),folderPaths=allAssetFolders();$('assetBreadcrumbs').innerHTML='<button data-acrumb="">素材库</button>'+assetAncestors(assetFolder).map(path=>'<span>›</span><button data-acrumb="'+esc(path)+'">'+esc(path.split('/').at(-1))+'</button>').join('');$('assetUp').disabled=!assetFolder;$('assetFolderRename').disabled=!assetFolder;$('assetTree').innerHTML='<div class="explorer-tree-row '+(!assetFolder?'current':'')+'" data-afolder=""><span>▱ 素材库</span></div>'+assetFolderTree('',0,null,folderPaths);
 const folders=q?[]:assetChildren(assetFolder,folderPaths);const list=libraryMatches();$('assetCount').textContent=(folders.length?folders.length+' 个文件夹 · ':'')+list.length+' 项'+(assetSelected.size?' · 已选 '+assetSelected.size+' 项':'');$('assetFolder').innerHTML='<option value="">素材库</option>'+folderPaths.map(f=>'<option value="'+esc(f)+'">'+esc(f)+'</option>').join('');$('assetFolder').value=assetFolder;
 $('assetList').innerHTML=folders.map(path=>'<div class="asset-subfolder" tabindex="0" data-asub="'+esc(path)+'" draggable="true"><span>▱</span><b>'+esc(path.split('/').at(-1))+'</b><small>打开文件夹 ›</small></div>').join('')+list.slice(0,assetLimit).map(a=>'<div class="asset-row '+(assetSelected.has(a.id)?'selected':'')+'" draggable="true" tabindex="0" data-asset="'+a.id+'"><input type="checkbox" aria-label="选择 '+esc(a.title)+'" '+(assetSelected.has(a.id)?'checked':'')+'>'+(a.mime?.startsWith('image/')?'<img loading="lazy" data-library-image="'+esc(a.id)+'" alt="">':'<span class="asset-icon">'+(a.mime?.startsWith('video/')?'▶':a.mime?.startsWith('audio/')?'♪':'▤')+'</span>')+'<div><b>'+esc(a.title)+'</b><small>'+esc(q?a.folder:assetSizeLabel(a.size))+'</small></div><button data-asset-preview="'+a.id+'" title="预览">↗</button></div>').join('')+(list.length>assetLimit?'<button id="assetMore">显示更多</button>':'')+(!list.length&&!folders.length?'<div class="explorer-empty">'+(q?'没有找到匹配素材':'这里还没有内容。<br>先写便签或导入文件；白板上用好的内容，也能收进这里。')+'</div>':'');
 mountLibraryImages();
 $('assetPane').querySelectorAll('[data-acrumb]').forEach(b=>b.onclick=()=>enterAssetFolder(b.dataset.acrumb));$('assetTree').querySelectorAll('[data-atoggle]').forEach(b=>b.onclick=e=>{e.stopPropagation();assetExpanded.has(b.dataset.atoggle)?assetExpanded.delete(b.dataset.atoggle):assetExpanded.add(b.dataset.atoggle);renderAssets()});$('assetTree').querySelectorAll('[data-afolder]').forEach(el=>{el.title=el.dataset.afolder||'素材库';el.onclick=()=>enterAssetFolder(el.dataset.afolder);bindAssetFolderDrop(el,()=>el.dataset.afolder);el.ondragstart=e=>{if(el.dataset.afolder)e.dataTransfer.setData('application/x-asset-folder',el.dataset.afolder);e.stopPropagation()}});$('assetList').querySelectorAll('[data-asub]').forEach(el=>{el.onclick=()=>enterAssetFolder(el.dataset.asub);bindAssetFolderDrop(el,()=>el.dataset.asub);el.ondragstart=e=>e.dataTransfer.setData('application/x-asset-folder',el.dataset.asub)});
 $('assetList').querySelectorAll('[data-asset]').forEach(el=>{const select=e=>{if(e.target.closest('button'))return;const id=el.dataset.asset;if(e.ctrlKey||e.shiftKey||e.target.type==='checkbox'){assetSelected.has(id)?assetSelected.delete(id):assetSelected.add(id)}else assetSelected=new Set([id]);updateAssetSelection()};el.onclick=select;el.ondblclick=e=>{if(!e.target.matches('input[type=checkbox]'))previewAsset(el.dataset.asset)};el.onkeydown=e=>{if(e.key==='Enter')previewAsset(el.dataset.asset)};el.ondragstart=e=>{if(!assetSelected.has(el.dataset.asset))assetSelected=new Set([el.dataset.asset]);e.dataTransfer.setData('application/x-creative-assets',JSON.stringify([...assetSelected]));e.dataTransfer.effectAllowed='copyMove'}});$('assetList').querySelectorAll('[data-asset-preview]').forEach(b=>b.onclick=()=>previewAsset(b.dataset.assetPreview));if($('assetMore'))$('assetMore').onclick=()=>{assetLimit+=80;renderAssets()};
 renderAssetReadState();
};
function createLibraryFolder(){
 const target=libraryFolderTarget(),scopeOf=()=>{try{const inner=window.whiteboardHosted||null,outer=parent===window?inner:parent.whiteboardHosted||null;return {inner,outer,key:JSON.stringify([inner?.account?.id,inner?.workspace,inner?.base,outer?.account?.id,outer?.workspace,outer?.base])}}catch{return null}},ownerScope=scopeOf();let busy=false;
 showDialog('<section class="library-folder-create"><h2>新建文件夹</h2><label>名称<input id="nameInput" aria-label="名称" value="新文件夹"></label><p class="wf-explain" data-folder-create-location></p><p id="libraryFolderCreateError" role="status" hidden></p></section>',[['取消',()=>$('dialog').close()],['创建',()=>submit()]]);
 const form=$('dialogBody').querySelector('.library-folder-create'),input=$('nameInput'),error=$('libraryFolderCreateError'),button=$('dialogActions').lastElementChild,location=form.querySelector('[data-folder-create-location]');
 const active=()=>form.isConnected&&$('dialog').open&&$('dialogBody').contains(form),owns=()=>{const scope=scopeOf();return active()&&!!ownerScope&&!!scope&&scope.inner===ownerScope.inner&&scope.outer===ownerScope.outer&&scope.key===ownerScope.key&&!document.hidden&&(!frameElement||!!frameElement.getClientRects().length)&&[scope.inner,scope.outer].every(value=>!value||!value.paused&&value.role!=='viewer'&&value.account?.id!=null&&value.workspace!=null&&value.base!=null)};
 const message=text=>{if(!active())return;error.hidden=!text;error.textContent=text},place=path=>{location.textContent='位置：'+(path?'内容库 / '+path.split('/').join(' / '):'内容库根目录')};place(target.path);
 async function submit(){
  if(busy||!active())return;if(!owns()){message('所属位置尚未确认，请回到原位置再创建。名称仍保留。');return}
  const name=input.value.trim();if(!name||/[\\/]/.test(name)||name==='.'||name==='..'){message('请填写名称，不要使用斜杠或单独的句点。');input.focus();return}
  busy=true;button.disabled=true;input.disabled=true;message('');
  try{
   await loadAssets({redraw:false});if(!active())return;if(!owns()){message('所属位置已有变化，请回到原位置再创建。名称仍保留。');return}
   const parent=libraryFolderLocation(target);if((target.path||target.id)&&!parent){message('原存放位置已移除，请取消后选择位置。名称仍保留。');return}place(parent);
   const path=(parent?parent+'/':'')+name;if(allAssetFolders().includes(path)){message('这里已有同名文件夹，请换个名称。');return}
   const next=clone(assetIndex);next.folders.push(path);
   if(await saveAssets(next)){if(owns())$('dialog').close();else if(active())message('文件夹已保存；所属位置已有变化，请回到原位置查看。')}
   else message('未能创建，名称仍保留。请重试。');
  }catch(reason){message('暂时未能读取目录：'+reason.message+'。名称仍保留，请重试。')}
  finally{busy=false;if(input.isConnected)input.disabled=false;if(button.isConnected)button.disabled=false}
 }
 input.focus();input.select();
}

const assetHead=document.createElement('div');assetHead.className='explorer-location';assetHead.innerHTML='<button id="assetUp" title="上一级">↑</button><nav id="assetBreadcrumbs"></nav>';$('assetFolder').before(assetHead);$('assetFolder').hidden=true;
const assetColumns=document.createElement('div');assetColumns.className='explorer-columns';const tree=document.createElement('nav');tree.id='assetTree';tree.setAttribute('aria-label','素材文件夹目录');$('assetList').before(assetColumns);assetColumns.append(tree,$('assetList'));const renameButton=document.createElement('button');renameButton.id='assetFolderRename';renameButton.textContent='重命名文件夹';$('assetFolderNew').after(renameButton);
$('assetUp').onclick=()=>enterAssetFolder(assetFolder.includes('/')?assetFolder.slice(0,assetFolder.lastIndexOf('/')):'');$('assetFolderNew').onclick=createLibraryFolder;$('assetFolderRename').onclick=()=>renameAssetFolder();bindAssetFolderDrop($('assetList'),()=>assetFolder);
$('assetMove').onclick=()=>{if(!assetSelected.size)return toast('先选择素材');showDialog('<h2>选择目标文件夹</h2><select id="assetMoveFolder"><option value="">素材库</option>'+allAssetFolders().map(f=>'<option value="'+esc(f)+'">'+esc(f)+'</option>').join('')+'</select><p>也可以直接将素材拖到左侧目录。原文件不会搬动。</p>',[['取消',()=>$('dialog').close()],['移动',()=>{const path=$('assetMoveFolder').value;$('dialog').close();moveAssetItems([...assetSelected],path)}]])};
renderFolders();renderAssets();
// Explorer commands use focus, so deleting a file never deletes canvas notes.
let explorerUndo=[],explorerBusy=false,assetFolderPick=null;
async function deleteExplorer(kind){if(explorerBusy)return;explorerBusy=true;try{if(kind==='board'){
 if(!boardEntry)return;if(!await persist())return;const entry={...boardEntry};const r=await api(entry.type==='folder'?'/api/folders':'/api/boards/'+entry.id);const result=await api('/api/'+(entry.type==='folder'?'folders':'boards')+'/'+entry.id,{method:'DELETE',headers:{'If-Match':r.headers.get('ETag')}});const deleted=await result.json();explorerUndo.push({kind:'board',ticket:deleted.ticket});await loadFolders();await listBoards();if(deleted.ids.includes(boardId)){if(boardList.length)await loadBoard(boardList[0].id);else await newBoard('未命名白板')}enterBoardFolder(folderData.folders.some(f=>f.id===folderSelected)?folderSelected:'');toast('已移入回收站 · Ctrl+Z 撤销');
 }else{const folder=assetFolderPick,ids=new Set(assetSelected);if(!folder&&!ids.size)return;const next=clone(assetIndex),removed=next.assets.filter(a=>!a.archived&&(folder?(a.folder===folder||a.folder.startsWith(folder+'/')):ids.has(a.id))),folders=folder?next.folders.filter(f=>f===folder||f.startsWith(folder+'/')):[];if(!removed.length&&!folders.length)return;removed.forEach(a=>a.archived=true);next.folders=next.folders.filter(f=>!folders.includes(f));if(await saveAssets(next)){explorerUndo.push({kind:'asset',ids:removed.map(a=>a.id),folders});assetSelected.clear();assetFolderPick=null;enterAssetFolder(folder?(folder.includes('/')?folder.slice(0,folder.lastIndexOf('/')):''):assetFolder);toast('已移出素材库，原文件和白板引用保留 · Ctrl+Z 撤销')}}
 }catch(e){toast(e.message)}finally{explorerBusy=false}}
async function undoExplorer(){if(explorerBusy||!explorerUndo.length)return;explorerBusy=true;const item=explorerUndo.at(-1);try{if(item.kind==='board'){await api('/api/trash/'+item.ticket,{method:'PUT'});await loadFolders();await listBoards();renderFolders()}else{await loadAssets();const next=clone(assetIndex);next.assets.forEach(a=>{if(item.ids.includes(a.id))delete a.archived});next.folders=[...new Set([...next.folders,...item.folders])];if(!await saveAssets(next))return}explorerUndo.pop();toast('已恢复')}catch(e){toast(e.message)}finally{explorerBusy=false}}
const context=document.createElement('div');context.id='fileContext';context.hidden=true;document.body.append(context);
function closeFileContext(){context.hidden=true}
function fileMenu(e,items){e.preventDefault();e.stopPropagation();items=window.whiteboardCanvasObjects?.menuItems?.(e,items)||items;context.replaceChildren();for(const [label,action] of items){const b=document.createElement('button');b.textContent=label;b.onclick=()=>{closeFileContext();Promise.resolve(action()).catch(libraryImportError)};context.append(b)}context.hidden=false;context.style.left=Math.min(e.clientX,innerWidth-230)+'px';context.style.top=Math.max(4,Math.min(e.clientY,innerHeight-context.offsetHeight-8))+'px'}
document.addEventListener('pointerdown',e=>{if(!context.contains(e.target))closeFileContext()});window.addEventListener('blur',closeFileContext);
for(const id of ['manager','assetPane']){$(id).tabIndex=-1;$(id).addEventListener('pointerdown',e=>{if(!e.target.closest('input,textarea,select,button,[tabindex="0"]'))$(id).focus({preventScroll:true})})}
$('manager').addEventListener('contextmenu',e=>{if(e.target.closest('input,textarea'))return;const row=e.target.closest('[data-entry-id]'),tree=e.target.closest('[data-bfolder]');if(row)boardEntry={id:row.dataset.entryId,type:row.dataset.entryType};else if(tree?.dataset.bfolder)boardEntry={id:tree.dataset.bfolder,type:'folder'};else boardEntry=null;updateBoardSelection();const entry=boardEntry?{...boardEntry}:null;fileMenu(e,[...(entry?[['打开',()=>openBoardEntry(entry)],['重命名  F2',renameBoardEntry],['移动到…',moveBoardEntry],['删除  Delete',()=>deleteExplorer('board')]]:[]),['新建子文件夹  Ctrl+Shift+N',()=>{if(entry?.type==='folder')enterBoardFolder(entry.id);$('createFolder').click()}],['新建白板',()=>$('folderNewBoard').click()],['撤销删除  Ctrl+Z',undoExplorer]])});
$('assetPane').addEventListener('pointerdown',e=>{const f=e.target.closest('[data-asub],[data-afolder]');assetFolderPick=f?(f.dataset.asub||f.dataset.afolder||null):null;if(f)assetSelected.clear()});
$('assetPane').addEventListener('contextmenu',e=>{if(e.target.closest('input,textarea'))return;const row=e.target.closest('[data-asset]'),f=e.target.closest('[data-asub],[data-afolder]');assetFolderPick=f?(f.dataset.asub||f.dataset.afolder||null):null;if(row&&!assetSelected.has(row.dataset.asset)){assetSelected=new Set([row.dataset.asset]);updateAssetSelection()}const folder=assetFolderPick;fileMenu(e,[...(folder?[['打开',()=>enterAssetFolder(folder)],['重命名  F2',()=>renameAssetFolder(folder)],['移动到…',()=>wfMoveLibraryFolder(folder)],['删除文件夹  Delete',()=>deleteExplorer('asset')]]:row?[['预览',()=>previewAsset(row.dataset.asset)],['编辑名称和说明  F2',()=>$('assetEdit').click()],['放到白板',()=>$('assetPlace').click()],['移动到…',()=>$('assetMove').click()],['移出素材库  Delete',()=>deleteExplorer('asset')]]:[]),['新建子文件夹  Ctrl+Shift+N',()=>{if(folder)enterAssetFolder(folder);$('assetFolderNew').click()}],['导入文件',()=>$('assetUpload').click()],['刷新',()=>$('assetReload').click()],['撤销删除  Ctrl+Z',undoExplorer]])});
function selectAllLibraryMatches(){assetFolderPick=null;assetSelected=new Set(libraryMatches().map(a=>a.id));updateAssetSelection()}
window.addEventListener('keydown',e=>{if($('dialog').open||isTyping(e))return;const pane=e.target.closest('#manager,#assetPane');if(!pane)return;if(window.whiteboardExplorerNavigation?.handle(e))return;const b=pane.id==='manager',mod=e.ctrlKey||e.metaKey;let action;if(e.key==='Delete')action=()=>deleteExplorer(b?'board':'asset');else if(mod&&e.key.toLowerCase()==='z')action=!b&&e.shiftKey&&typeof wfRedoLibrary==='function'?wfRedoLibrary:undoExplorer;else if(!b&&mod&&e.key.toLowerCase()==='y'&&typeof wfRedoLibrary==='function')action=wfRedoLibrary;else if(mod&&e.shiftKey&&e.key.toLowerCase()==='n')action=()=>$(b?'createFolder':'assetFolderNew').click();else if(e.key==='F2')action=b?renameBoardEntry:()=>{if(assetFolderPick)renameAssetFolder(assetFolderPick);else $('assetEdit').click()};else if(mod&&e.key.toLowerCase()==='a'&&!b)action=selectAllLibraryMatches;else if(e.altKey&&e.key==='ArrowUp')action=()=>$(b?'boardUp':'assetUp').click();if(action){e.preventDefault();e.stopImmediatePropagation();Promise.resolve(action()).catch(err=>toast(err.message))}else if(['Backspace','Escape',' '].includes(e.key)){e.stopImmediatePropagation();if(e.key==='Escape'){closeFileContext();if(!b)window.whiteboardLibraryClipboard?.cancel()}}},{capture:true});
let contextDown=null;canvas.addEventListener('pointerdown',e=>{if(e.button===2)contextDown={x:e.clientX,y:e.clientY}},true);canvas.addEventListener('contextmenu',e=>{if(contextDown&&Math.hypot(e.clientX-contextDown.x,e.clientY-contextDown.y)>5)return;const field=e.target.closest('textarea,input,[contenteditable=true]');if(field&&!field.readOnly){e.stopImmediatePropagation();return}const node=e.target.closest('.node[data-id]');if(!node)return;const cell=e.target.closest('[data-cell]'),target={nodeId:node.dataset.id};if(cell)[target.r,target.c]=cell.dataset.cell.split(',').map(Number);fileMenu(e,[...(window.whiteboardStory?.partActions(target.nodeId)||[]),['插入图片…',()=>chooseImages(target)]])},true);
$('manager').querySelector('.manager-hint').textContent='双击打开 · 拖入文件夹可嵌套 · Delete 删除 · F2 改名 · 右键查看更多';
$('assetPane').querySelector('.manager-hint').textContent='拖入或粘贴图片 · Delete 移出素材库 · F2 编辑 · 右键查看更多';
// Unified workspace shell. Content and persistence remain independent of layout.
const sidebar=document.createElement('aside');sidebar.id='workspaceSidebar';
const sideTop=document.createElement('div');sideTop.className='sidebar-top';sideTop.innerHTML='<span>工作空间</span><button id="sidebarClose" title="收起侧栏 · Ctrl+\\" aria-label="收起侧栏">‹</button>';
const tabs=document.createElement('nav');tabs.className='workspace-tabs';tabs.setAttribute('aria-label','工作空间导航');
sidebar.append(tabs);tabs.append(sideTop.querySelector('button'));document.querySelector('main').prepend(sidebar);
for(const [button,panel,label]of [['manage','manager','白板'],['assetsButton','assetPane','素材'],['toggleOutline','outline','本页内容']]){const b=$(button);b.textContent=label;b.setAttribute('role','tab');tabs.append(b);sidebar.append($(panel))}
const toggle=document.createElement('button');toggle.id='sidebarToggle';toggle.textContent='☰';toggle.title='展开 / 收起侧栏 · Ctrl+\\';toggle.setAttribute('aria-label','展开或收起侧栏');document.querySelector('header').prepend(toggle);
let workspaceTab='manager';
function syncWorkspaceTabs(){for(const [button,panel]of [['manage','manager'],['assetsButton','assetPane'],['toggleOutline','outline']]){$(button).classList.toggle('current',workspaceTab===panel);$(button).setAttribute('aria-selected',String(workspaceTab===panel))}toggle.setAttribute('aria-expanded',String(!sidebar.hidden))}
async function showWorkspaceTab(panel){workspaceTab=panel;sidebar.hidden=false;for(const id of ['manager','assetPane','outline'])$(id).hidden=id!==panel;syncWorkspaceTabs();try{if(panel==='manager'){await loadFolders();await listBoards();renderFolders()}if(panel==='assetPane')await loadAssets();if(panel==='outline')renderOutline()}catch(e){toast(e.message)}}
$('manage').onclick=()=>showWorkspaceTab('manager');$('assetsButton').onclick=()=>showWorkspaceTab('assetPane');$('toggleOutline').onclick=()=>showWorkspaceTab('outline');
function toggleSidebar(){sidebar.hidden=!sidebar.hidden;syncWorkspaceTabs()}
toggle.onclick=toggleSidebar;$('sidebarClose').onclick=toggleSidebar;
const dock=document.createElement('div');dock.id='creationDock';dock.className='inline-ui';dock.setAttribute('aria-label','创作工具');canvas.append(dock);
for(const id of ['add','addTable','import','undo','redo'])dock.append($(id));$('add').textContent='便签';$('addTable').textContent='表格';$('import').textContent='导入';$('undo').textContent='↶';$('redo').textContent='↷';$('undo').setAttribute('aria-label','撤销');$('redo').setAttribute('aria-label','重做');
$('add').title='新建便签 · N';$('addTable').title='新建表格 · T';$('import').title='导入文件，也可以直接拖入';
const menuBody=$('menu').querySelector('div');menuBody.prepend($('newBoard'));$('newBoard').textContent='新建白板';document.querySelector('header>b').textContent='白板';
const zoomLabel=document.createElement('button');zoomLabel.id='zoomValue';zoomLabel.title='恢复画布至 100%';zoomLabel.onclick=()=>zoom(1/view().z);$('fit').before(zoomLabel);$('fit').textContent='全览';$('fit').title='查看全部内容 · Shift+1';
// Replacing unchanged text invalidates canvas :has() styles during every drag.
const oldMoveViewShell=moveView;moveView=function(){oldMoveViewShell();if(board){const label=Math.round(view().z*100)+'%';if(zoomLabel.textContent!==label)zoomLabel.textContent=label}};
const guide=document.createElement('button');guide.id='canvasGuide';guide.textContent='?';guide.title='操作说明';guide.setAttribute('aria-label','操作说明');$('canvasTools').append(guide);guide.onclick=()=>showDialog('<h2>像摆桌面上的纸张一样使用</h2><p>双击空白处写便签；双击已有内容直接编辑。文字、图片和素材都可以拖进来。拖便签边缘的圆点可以连线。</p><p>左键选择和摆放，右键拖动画布。也可以按住空格拖动。选中内容后按 Delete 删除，Ctrl+Z 撤销。</p><p>左侧切换白板、素材和本页内容。文件夹能嵌套，右键查看操作；F2 改名。Ctrl+K 搜索本页内容，Ctrl+\\ 收起侧栏。</p><p>N 新便签 · T 新表格 · Shift+1 全览 · Escape 结束编辑。输入文字时不会触发这些单键快捷键。</p>',[['知道了',()=>$('dialog').close()]]);
$('empty').innerHTML='<h1>把想法和资料放在一起</h1><p class="empty-purpose">这次写下的内容，下次也能接着用。</p><div class="empty-actions inline-ui"><button id="emptyWrite" type="button">写便签</button><button id="emptyTable" type="button">表格</button><button id="emptyImport" type="button">添加文件</button><button id="emptyLibrary" type="button"><span aria-hidden="true">▤</span> 从内容库开始</button></div>';
$('emptyWrite').onclick=()=>$('add').click();
$('emptyTable').onclick=()=>$('addTable').click();
$('emptyImport').onclick=()=>$('files').click();
$('emptyLibrary').onclick=()=>{
 if(!board||loading||$('empty').hidden||document.hidden||!document.hasFocus()||frameElement?.hidden||$('dialog').open)return;
 if(parent!==window){try{if(parent.document.querySelector('dialog[open]'))return}catch{return}}
 showWorkspaceTab('assetPane');
};
// Existing public example; the full-task check compares with examples/getting-started.json.
const publicStarterExample={"format":"creative-board","version":1,"name":"从想法到画面","folder":"","view":{"x":60,"y":40,"z":1},"nodes":[{"id":"question","type":"note","title":"先记下一个问题","body":"这段内容想让观众看见什么？\n\n把观察、疑问和暂时没想清的部分写在这里。","x":0,"y":0,"w":335,"h":270,"color":"#fff0aa","tags":[],"sizeMode":"manual","fontSize":18,"titleFontSize":26},{"id":"observation","type":"note","title":"留住具体的观察","body":"光从窗边照进来。\n同一张纸，转过一个角度，表面的折痕就变得清楚。","x":425,"y":0,"w":335,"h":270,"color":"#dfead8","tags":[],"sizeMode":"manual","fontSize":18,"titleFontSize":26},{"id":"shots","type":"table","title":"把观察变成镜头","body":"","columns":["画面","要检查的事"],"rows":[["桌面与窗边的纸","能否交代光从哪里来"],["纸张缓慢转动","折痕有没有显现"],["停下来，回看","给观众看清变化的时间"]],"cellImages":[[[],[]],[[],[]],[[],[]]],"x":0,"y":320,"w":760,"h":350,"color":"#ffffff","tags":[],"sizeMode":"manual","fontSize":18,"titleFontSize":26},{"id":"next","type":"note","title":"下一步，动手试一次","body":"先拍十秒，再决定。\n\n选择这些内容后可以整组复制，也可以收进内容库。","x":850,"y":60,"w":290,"h":310,"color":"#e4e4f1","tags":[],"sizeMode":"manual","fontSize":18,"titleFontSize":26}],"edges":[{"id":"e1","from":"question","to":"observation","label":"从问题出发"},{"id":"e2","from":"observation","to":"next","label":"验证观察"},{"id":"e3","from":"observation","to":"shots","label":"整理成分镜"}]};
const exampleRow=document.createElement('p'),exampleStart=document.createElement('button');exampleRow.className='empty-example inline-ui';exampleStart.type='button';exampleStart.id='emptyPublicExample';exampleStart.textContent='试用一组公开示例';exampleRow.append(exampleStart);$('empty').append(exampleRow);
exampleStart.onclick=event=>{
 event.stopPropagation();if(!board||board.nodes.length||loading||blocked||$('empty').hidden||document.hidden||!document.hasFocus()||frameElement?.hidden||$('dialog').open||window.whiteboardImports?.pendingCanvas())return;
 if(parent!==window){try{if(parent.document.querySelector('dialog[open]'))return}catch{return}}
 insertBundle(clone({nodes:publicStarterExample.nodes,edges:publicStarterExample.edges}));fit();toast('已放入公开示例 · Ctrl+Z 可撤销');canvas.focus({preventScroll:true});
};
exampleStart.ondblclick=event=>{event.preventDefault();event.stopPropagation()};

// Pending or failed spatial imports take this area; their original tools remain.
// Existing history controls stay available when an empty board can be restored.
const syncEmptyStart=()=>{canvas.classList.toggle('empty-start',!$('empty').hidden);canvas.classList.toggle('start-history',!$('undo').disabled||!$('redo').disabled)};
const startObserver=new MutationObserver(syncEmptyStart);startObserver.observe($('empty'),{attributes:true,attributeFilter:['hidden']});for(const id of ['undo','redo'])startObserver.observe($(id),{attributes:true,attributeFilter:['disabled']});syncEmptyStart();
$('hint').textContent='右键拖动 · 双击编辑 · 拖圆点连线';
for(const [panel,treeId]of [['manager','folderTree'],['assetPane','assetTree']]){const controls=$(panel).querySelector('.explorer-location'),btn=document.createElement('button');btn.className='treeToggle';btn.textContent='目录';btn.title='展开或收起文件夹目录';btn.setAttribute('aria-expanded','false');btn.onclick=()=>{const open=$(panel).classList.toggle('tree-open');btn.setAttribute('aria-expanded',String(open))};controls.prepend(btn)}
window.addEventListener('keydown',e=>{if(window.whiteboardCellMovement?.active()||document.querySelector('dialog[open]')||e.target.closest('#textSizeTools')||document.getElementById('noteTools')?.matches(':popover-open'))return;if(e.key==='Escape'){const pop=canvas.querySelector('#inlineMeta[open],.table-options[open]');if(pop){e.preventDefault();e.stopImmediatePropagation();pop.open=false;(pop.id==='inlineMeta'?$('inlineDetails'):pop.querySelector('summary'))?.focus();return}}const mod=e.ctrlKey||e.metaKey;if(mod&&e.key==='\\'){e.preventDefault();e.stopImmediatePropagation();toggleSidebar();return}if(mod&&e.key.toLowerCase()==='k'){e.preventDefault();e.stopImmediatePropagation();wfOpenSearch();return}if(isTyping(e))return;if(e.key==='Escape'&&editorId){e.preventDefault();e.stopImmediatePropagation();editorId=null;document.activeElement.blur();render();canvas.focus();return}if(e.target.closest('#workspaceSidebar,header,#fileContext'))return;if(!mod&&!e.altKey){if(e.key==='n'||e.key==='t'){e.preventDefault();e.stopImmediatePropagation();$(e.key==='n'?'add':'addTable').click()}else if(e.shiftKey&&e.code==='Digit1'){e.preventDefault();e.stopImmediatePropagation();$('fit').click()}}},{capture:true});
// Escape also leaves a text field without clearing or rewriting its contents.
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&editorId&&!window.whiteboardCellMovement?.active()&&!document.querySelector('dialog[open]')&&!document.getElementById('noteTools')?.matches(':popover-open')&&e.target.closest('.node')){e.preventDefault();e.stopImmediatePropagation();editorId=null;document.activeElement.blur();render();canvas.focus()}},{capture:true});
sidebar.hidden=false;for(const id of ['manager','assetPane','outline'])$(id).hidden=id!=='manager';syncWorkspaceTabs();

// Refresh content measurements without changing the saved frame size.
let contentFitFrame=0;
function fitContentLayouts(){
 if(!board)return;
 // Refresh fields inside the frame; frame dimensions belong to the user.
 growContentFields();
}
function scheduleContentFit(){cancelAnimationFrame(contentFitFrame);contentFitFrame=requestAnimationFrame(fitContentLayouts)}
const beforeContentDraw=drawNodes;drawNodes=function(){beforeContentDraw();scheduleContentFit()};
// Input already grows its own card above; media, resize and redraw still refresh all layouts.
document.addEventListener('load',e=>{if(e.target.matches?.('.node img'))scheduleContentFit()},true);
window.addEventListener('resize',scheduleContentFit);


function assetSizeLabel(value){const bytes=typeof value==='string'&&value.trim()?Number(value):value;if(!Number.isSafeInteger(bytes)||bytes<0)return '大小未记录';const units=['B','KB','MB','GB','TB'];let amount=bytes,unit=0;while(amount>=1024&&unit<units.length-1){amount/=1024;unit++}return (unit?amount.toFixed(1):String(amount))+' '+units[unit]}
function attachmentTypeLabel(a){const name=String(a?.path||'').split(/[\\/]/).at(-1),dot=name.lastIndexOf('.'),suffix=dot>0?name.slice(dot+1):'';return /^[\p{L}\p{N}]{1,12}$/u.test(suffix)?suffix.toUpperCase():'文件'}
function unavailableAttachmentMarkup(n){
 const id=n.mediaId||n.assetId;
 if(!id||assetById(id)||!assetCatalogReady||assetReadState!=='ready'||assetReadError||(n.images||[]).some(im=>im.assetId===id))return '';
 const source=n.url&&!/^https?:\/\//i.test(n.url)?'<br><span>来源：'+esc(n.url)+'</span>':'';
 return '<p class="attachment-unavailable inline-ui">此附件未在当前内容库中找到，原引用仍保留。'+source+'</p>';
}
function attachmentMarkup(n){const a=n.assetId?assetById(n.assetId):null;if(a&&!a.mime?.startsWith('image/')){const media=/^(audio|video)\//.test(a.mime||''),pdf=a.mime==='application/pdf',label=media?'打开原文件':pdf?'打开 PDF':'打开 / 下载文件';return '<a class="inline-ui" data-file-link href="'+mediaURL(a.id)+'" target="_blank" rel="noopener">'+label+' <span>'+esc(attachmentTypeLabel(a))+' · '+assetSizeLabel(a.size)+' ↗</span></a>'}const unavailable=unavailableAttachmentMarkup(n);if(!a&&/^https?:\/\//i.test(n.url||''))return unavailable+'<a class="inline-ui" data-file-link href="'+esc(n.url)+'" target="_blank" rel="noopener">打开来源 ↗</a>';return unavailable}
const compatibleImport=importFiles;importFiles=async function(files,p=center()){const list=[...files],documents=list.filter(f=>!(/^(image|audio|video)\//.test(f.type)||/\.(json|md|txt|csv|tsv)$/i.test(f.name)));if(documents.length){try{const assets=await uploadFiles(documents);await placeAssets(assets.map(a=>a.id),p)}catch(e){toast(e.message)}}const rest=list.filter(f=>!documents.includes(f));if(rest.length)await compatibleImport(rest,p)};
$('files').removeAttribute('accept');
document.addEventListener('error',e=>{const el=e.target;if(!el.matches?.('.node img,.node video,.node audio'))return;if(el.tagName!=='IMG'){updateMediaState(el,'无法播放，可打开原文件查看。');return}const holder=el.parentElement;if(holder.querySelector('.media-error'))return;const msg=document.createElement('p');msg.className='media-error';msg.textContent='图片暂时无法显示，请检查原文件是否还在。';holder.append(msg)},true);
const beforeMediaFit=fitContentLayouts;fitContentLayouts=function(){beforeMediaFit();if(!board)return;const elements=new Map([...$('nodes').children].map(el=>[el.dataset.id,el])),toggle=(el,name,on)=>{if(el.classList.contains(name)!==on)el.classList.toggle(name,on)};for(const n of board.nodes){const el=elements.get(n.id);if(!el)continue;const gallery=el.querySelector('.edit-scroll>.cell-images');if(gallery)toggle(gallery,'single-image',gallery.children.length===1);const a=n.mediaId?assetById(n.mediaId):n.assetId?assetById(n.assetId):null;toggle(el,'audio-card',!!a?.mime?.startsWith('audio/'));toggle(el,'video-card',!!a?.mime?.startsWith('video/'));}};

// Content library accepts both files and reusable groups of board objects.
const bundleMime='application/x-creative-bundle';
function selectionBundle(){
 const ids=new Set(selected),frames=board.nodes.filter(node=>node.type==='frame');
 if(frames.some(f=>selected.has(f.id))){
  for(const node of board.nodes)if(selected.has(groupOf(node,frames)?.id))ids.add(node.id);
  expandStorySelection(board.nodes,ids);
 }
 return {nodes:clone(board.nodes.filter(node=>ids.has(node.id))),edges:clone(board.edges.filter(edge=>ids.has(edge.from)&&ids.has(edge.to)))};
}
async function collectSelection(name){const bundle=selectionBundle();if(!bundle.nodes.length)return toast('先选择一块内容或一组内容');if(!await persist())return;await loadAssets();const next=clone(assetIndex),id=uid();next.assets.push({id,title:name,path:'',folder:assetFolder||'我的内容',mime:bundleMime,size:0,notes:bundle.nodes.length+' 块内容，可重新摆放和编辑',tags:[],bundle,source:{boardId,nodeIds:bundle.nodes.map(n=>n.id)},updated:Date.now()});const folder=assetFolder||'我的内容';if(!next.folders.includes(folder))next.folders.push(folder);if(await saveAssets(next)){await revealLibraryItem(id);toast('已收进内容库，原白板保留')}}
function askCollectSelection(){const b=selectionBundle();if(!b.nodes.length)return toast('先选择内容');askName('收进内容库',b.nodes.length===1?(b.nodes[0].title||'未命名内容'):'内容组合',collectSelection)}
const filesPlaceAssets=placeAssets;placeAssets=async function(ids,p=center()){const groups=ids.map(assetById).filter(a=>a?.mime===bundleMime),files=ids.filter(id=>assetById(id)?.mime!==bundleMime);if(files.length)await filesPlaceAssets(files,p);for(const a of groups){const bundle=clone(a.bundle);bundle.nodes.forEach(n=>n.libraryOrigin={id:a.id,name:a.title,source:clone(a.source||{})});insertBundle(bundle,p);p={x:p.x+80,y:p.y+80}}};
async function refreshLibrarySource(id){const a=assetById(id);if(!a?.source)return toast('这项内容没有原白板来源');if(!await persist())return;try{const r=await api('/api/boards/'+a.source.boardId),source=await r.json(),ids=new Set(a.source.nodeIds),nodes=source.nodes.filter(n=>ids.has(n.id));if(nodes.length!==ids.size)return toast('原白板有内容已删除，保留库中版本；可重新选取后收藏');await loadAssets();const next=clone(assetIndex),item=next.assets.find(x=>x.id===id);item.bundle={nodes,edges:source.edges.filter(e=>ids.has(e.from)&&ids.has(e.to))};item.updated=Date.now();if(await saveAssets(next))toast('已用原白板的最新内容更新库中版本')}catch(e){toast('无法更新来源：'+e.message)}}
const filePreview=previewAsset;previewAsset=function(id){const a=assetById(id);if(a?.mime!==bundleMime)return filePreview(id);showDialog('<h2>'+esc(a.title)+'</h2><p>'+a.bundle.nodes.length+' 块内容 · '+a.bundle.edges.length+' 条连线</p><div class="bundle-preview">'+a.bundle.nodes.map(n=>'<section><b>'+esc(n.title||'未命名')+'</b><p>'+esc((n.body||n.userText||'').slice(0,400))+'</p><small>'+esc(n.type==='table'?'表格':n.images?.length?'含图片':n.type==='frame'?'分组':'内容')+'</small></section>').join('')+'</div><p>放到白板后是可独立修改的副本。需要跟进原作时，可以更新库中版本；不会覆盖其他白板上的改编。</p>',[['关闭',()=>$('dialog').close()],['更新库中版本',async()=>{$('dialog').close();await refreshLibrarySource(id)}],['放到白板',()=>{$('dialog').close();placeAssets([id])}]])};
// The same commands work from the context menu or shortcut.
const earlierFileMenu=fileMenu;fileMenu=function(e,items){if(e.target.closest?.('.node'))items.push(['收进内容库  Ctrl+Shift+L',()=>{const node=e.target.closest('.node');if(!selected.has(node.dataset.id))selected=new Set([node.dataset.id]);askCollectSelection()}]);return earlierFileMenu(e,items)};
window.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key.toLowerCase()==='l'&&!isTyping(e)&&!$('dialog').open){e.preventDefault();e.stopImmediatePropagation();askCollectSelection()}},{capture:true});
$('assetPane').addEventListener('dragover',e=>{if([...e.dataTransfer.types].includes('application/x-board-selection'))e.preventDefault()});
const libraryRender=renderAssets;renderAssets=function(){libraryRender();$('assetsButton').textContent='内容库';$('assetSearch').placeholder='搜索内容、文件、组合';$('assetPane').querySelector('.manager-hint').textContent='文件、便签、表格、组合都能复用 · 白板选中后 Ctrl+Shift+L 收进这里';$('assetList').querySelectorAll('[data-asset]').forEach(el=>{const a=assetById(el.dataset.asset);if(a?.mime===bundleMime){const icon=el.querySelector('.asset-icon');if(icon)icon.textContent=a.bundle.nodes.length>1?'▦':'▤';el.querySelector('small').textContent=a.bundle.nodes.length+' 块内容'+(a.bundle.edges.length?' · '+a.bundle.edges.length+' 条连线':'')}})};renderAssets();
// Full-resolution image viewer independent of canvas/card size.
const viewer=document.createElement('div');viewer.id='imageViewer';viewer.hidden=true;viewer.setAttribute('role','dialog');viewer.setAttribute('aria-labelledby','viewerName');viewer.innerHTML='<div class="viewer-bar"><span id="viewerName">图片</span><button id="viewerFit">适应窗口</button><button id="viewerActual">原始大小</button><button id="viewerOut">−</button><span id="viewerScale"></span><button id="viewerIn">＋</button><button id="viewerClose">关闭 Esc</button></div><div id="viewerStage"><img id="viewerImage" draggable="false"><div id="viewerLoadState" class="viewer-load-state inline-ui" hidden><p id="viewerLoadMessage" role="status"></p><button id="viewerRetry" class="inline-ui" type="button" hidden>重新读取图片</button></div></div>';document.body.append(viewer);
let imageView={z:1,x:0,y:0},imagePan=null,imageViewReturnFocus=null,imageViewRequest=0,imageViewSource=null;
function loadImageView(src,retrying=false){
 const serial=++imageViewRequest,previous=$('viewerImage'),im=document.createElement('img'),status=$('viewerLoadState'),message=$('viewerLoadMessage'),retry=$('viewerRetry');
 previous.onload=previous.onerror=null;previous.removeAttribute('src');im.id='viewerImage';im.draggable=false;im.alt=$('viewerName').textContent;im.hidden=true;previous.replaceWith(im);imagePan=null;imageViewSource=src;
 status.hidden=false;message.textContent='正在读取图片…';if(retrying&&document.activeElement===retry)$('viewerFit').focus({preventScroll:true});retry.hidden=!retrying;retry.disabled=true;
 const owns=()=>serial===imageViewRequest&&!viewer.hidden&&im.isConnected&&$('viewerImage')===im;
 im.onload=()=>{if(!owns())return;if(!im.naturalWidth)return im.onerror();im.hidden=false;status.hidden=true;retry.disabled=false;if(document.activeElement===retry)$('viewerFit').focus({preventScroll:true});retry.hidden=true;fitImageView()};
 im.onerror=()=>{if(!owns())return;im.hidden=true;status.hidden=false;message.textContent='图片暂时无法显示。可重试，或关闭后检查原文件与访问权限。';retry.hidden=false;retry.disabled=false};
 im.src=src;
}
$('viewerRetry').onclick=()=>{if(!viewer.hidden&&!$('viewerRetry').disabled&&imageViewSource)loadImageView(imageViewSource,true)};
function drawImageView(){const im=$('viewerImage');im.style.transform='translate('+imageView.x+'px,'+imageView.y+'px) scale('+imageView.z+')';$('viewerScale').textContent=Math.round(imageView.z*100)+'%'}
function imageZoom(f,cx,cy){const r=$('viewerStage').getBoundingClientRect();cx??=r.width/2;cy??=r.height/2;const z=Math.max(.01,Math.min(64,imageView.z*f)),ratio=z/imageView.z;imageView={z,x:cx-(cx-imageView.x)*ratio,y:cy-(cy-imageView.y)*ratio};drawImageView()}
function fitImageView(actual=false){const im=$('viewerImage'),r=$('viewerStage').getBoundingClientRect();if(!im.naturalWidth)return;const z=actual?1:Math.min((r.width-48)/im.naturalWidth,(r.height-48)/im.naturalHeight,1);imageView={z,x:(r.width-im.naturalWidth*z)/2,y:(r.height-im.naturalHeight*z)/2};drawImageView()}
function openImageView(src,name='图片'){if(viewer.hidden){const element=document.activeElement;imageViewReturnFocus={element,asset:element.closest('[data-asset]')?.dataset.asset,preview:element.matches('[data-asset-preview]'),library:!!element.closest('#assetPane')}}const expanded=$('dialog').open&&$('dialog').classList.contains('immersive-dialog')&&$('immersiveSurface')?.dataset.id===editorId&&board.nodes.some(n=>n.id===editorId),writing=expanded||window.whiteboardNoteEditor?.keepsEditor?.(),layer=expanded?$('dialog'):document.body;if(editorId&&!writing){editorId=null;drawNodes()}if(viewer.parentElement!==layer)layer.append(viewer);viewer.hidden=false;$('viewerName').textContent=name;loadImageView(src);$('viewerFit').focus({preventScroll:true})}
function closeImageView(){if(viewer.hidden)return;viewer.hidden=true;imagePan=null;imageViewRequest++;imageViewSource=null;const image=$('viewerImage');image.onload=image.onerror=null;image.removeAttribute('src');const original=imageViewReturnFocus;imageViewReturnFocus=null;const visible=el=>el?.isConnected&&el!==document.body&&el.getClientRects().length&&!el.closest('[hidden]');const row=original?.asset?[...document.querySelectorAll('[data-asset]')].find(el=>el.dataset.asset===original.asset):null,replacement=original?.preview?row?.querySelector('[data-asset-preview]'):row,fallback=(original?.library||!visible(canvas))&&visible($('assetPane'))?$('assetPane'):canvas,target=visible(original?.element)?original.element:visible(replacement)?replacement:fallback;target.focus({preventScroll:true});if(viewer.parentElement!==document.body)document.body.append(viewer)}
$('viewerClose').onclick=closeImageView;$('viewerFit').onclick=()=>fitImageView();$('viewerActual').onclick=()=>fitImageView(true);$('viewerIn').onclick=()=>imageZoom(1.3);$('viewerOut').onclick=()=>imageZoom(1/1.3);
const imageStage=$('viewerStage');
imageStage.onpointerdown=e=>{if(imagePan||e.target.closest('button')||e.button!==0&&e.button!==2)return;e.preventDefault();imageStage.setPointerCapture(e.pointerId);imagePan={id:e.pointerId,x:e.clientX,y:e.clientY,start:{...imageView}}};
imageStage.onpointermove=e=>{if(imagePan?.id!==e.pointerId)return;imageView.x=imagePan.start.x+e.clientX-imagePan.x;imageView.y=imagePan.start.y+e.clientY-imagePan.y;drawImageView()};
imageStage.onpointerup=imageStage.onpointercancel=imageStage.onlostpointercapture=e=>{if(imagePan?.id===e.pointerId)imagePan=null};
imageStage.oncontextmenu=e=>e.preventDefault();
window.addEventListener('wheel',e=>{if(viewer.hidden)return;e.preventDefault();e.stopImmediatePropagation();const r=$('viewerStage').getBoundingClientRect();imageZoom(Math.exp(-e.deltaY*.002),e.clientX-r.left,e.clientY-r.top)},{capture:true,passive:false});
window.addEventListener('keydown',e=>{if(viewer.hidden)return;e.stopImmediatePropagation();if(e.key==='Escape'){e.preventDefault();closeImageView()}else if(e.key==='Tab'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();const buttons=[...viewer.querySelectorAll('button:not([disabled])')].filter(button=>button.getClientRects().length&&!button.closest('[hidden]')),index=buttons.indexOf(document.activeElement),next=index<0?(e.shiftKey?buttons.length-1:0):(index+(e.shiftKey?-1:1)+buttons.length)%buttons.length;buttons[next]?.focus({preventScroll:true})}},{capture:true});
const beforeImageMenu=fileMenu;fileMenu=function(e,items){const im=e.target.closest?.('.node img');if(im)items.unshift(['查看原图 / 放大',()=>openImageView(im.src,im.alt||'图片')]);return beforeImageMenu(e,items)};
canvas.addEventListener('dblclick',e=>{const im=(document.elementFromPoint(e.clientX,e.clientY)||e.target).closest('.node img');if(!im)return;e.preventDefault();e.stopImmediatePropagation();openImageView(im.src,im.alt||'图片')},true);
const beforeImagePreview=previewAsset;previewAsset=function(id){const a=assetById(id);if(a?.mime?.startsWith('image/'))return openImageView(imageAssetURL(id),a.title);return beforeImagePreview(id)};

// File previews are bounded, cached and rendered as text, never executed.
const filePreviews=new Map();
function isTextAsset(a){return !!a&&(/\.(json|txt|md|csv|tsv|log|ya?ml)$/i.test(a.path||'')||a.mime==='application/json'||a.mime?.startsWith('text/'))}
async function getTextPreview(a){if(filePreviews.has(a.id))return filePreviews.get(a.id);const task=(async()=>{try{const r=await fetch(mediaURL(a.id),{headers:{Range:'bytes=0-131071'}});if(!r.ok)throw Error('文件读取失败（'+r.status+'）');const bytes=new Uint8Array(await r.arrayBuffer());if(bytes[0]===255&&bytes[1]===254&&bytes[2]===0&&bytes[3]===0||bytes[0]===0&&bytes[1]===0&&bytes[2]===254&&bytes[3]===255)throw Error('暂不支持UTF-32文本预览，请打开完整文件查看。');const encoding=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8',raw=new TextDecoder(encoding).decode(bytes);let text=raw,summary='文本内容';const limited=(a.size||0)>131072;if(/\.json$/i.test(a.path)||a.mime==='application/json'){try{const obj=JSON.parse(raw);summary=Array.isArray(obj)?'数组 · '+obj.length+' 项':obj&&typeof obj==='object'?'对象 · '+Object.keys(obj).length+' 个字段':'JSON 值';text=JSON.stringify(obj,null,2)}catch(e){summary=limited?'大型 JSON · 显示开头':'JSON 无法解析 · 显示原文'}}return {text:text.slice(0,24000),summary,truncated:limited||text.length>24000}}catch(e){return{error:e.message}}})();filePreviews.set(a.id,task);return task}
const oldAttachmentPreview=attachmentMarkup;attachmentMarkup=function(n){const a=n.assetId?assetById(n.assetId):null;return (isTextAsset(a)?'<div class="file-text-preview" data-text-preview="'+esc(a.id)+'"><small>正在读取文件内容…</small></div>':'')+oldAttachmentPreview(n)};
const textPreviewRuns=new WeakMap();
function textPreviewFileIdentity(a){return a?JSON.stringify([a.id,a.path,a.mime,a.size,a.contentHash,a.contentMtime,!!a.isReference,a.isReference?a.updated:null]):null}
function mountFileTextExcerpt(el,asset,pre,isCurrent){
 const surface=el.closest('.text-file-preview'),dialog=el.closest('#dialog');
 if(!surface||!dialog||/\.json$/i.test(asset.path||'')||asset.mime==='application/json'||!pre.textContent)return;
 if(surface._fileExcerpt){surface._fileExcerpt.update(asset,pre,isCurrent);return}
 const context=()=>{try{const inner=window.whiteboardHosted||null,outer=parent===window?inner:parent.whiteboardHosted||null;return {inner,outer,key:JSON.stringify([inner?.account?.id,inner?.workspace,inner?.base,outer?.account?.id,outer?.workspace,outer?.base])}}catch{return null}},initial=context(),identity=textPreviewFileIdentity(asset),raw=pre.textContent;
 const scopeValid=()=>{const now=context();return !!initial&&!!now&&now.inner===initial.inner&&now.outer===initial.outer&&now.key===initial.key&&!document.hidden&&(!frameElement||!!frameElement.getClientRects().length)&&[now.inner,now.outer].every(host=>!host||!host.paused&&host.role!=='viewer'&&host.account?.id!=null&&host.workspace!=null&&host.base!=null)};
 let alive=true,sourcePre=pre,currentCheck=isCurrent,state=null,invalid=false;
 const make=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node},open=make('button','所选原文存到库'),panel=make('section');open.type='button';open.className='file-excerpt-open';open.dataset.fileExcerptOpen='';open.disabled=true;panel.className='file-text-excerpt';panel.dataset.fileExcerptForm='';panel.hidden=true;el.after(open,panel);
 const mounted=()=>alive&&dialog.open&&surface.isConnected&&panel.isConnected&&surface.contains(panel),owns=()=>mounted()&&!invalid&&scopeValid()&&currentCheck()&&sourcePre.isConnected&&sourcePre.textContent===raw&&identity===textPreviewFileIdentity(assetById(asset.id))&&!assetById(asset.id)?.archived;
 const message=text=>{if(mounted()&&state){state.status.textContent=text;state.status.hidden=!text}};
 const keepEscape=event=>{if(event.key!=='Escape'||event.defaultPrevented||event.isComposing||event.ctrlKey||event.metaKey||event.altKey||!mounted()||!state||state.saved)return false;message(state.writing?'保存结果仍在确认，片段与名称保留。':'片段核对尚未保存。要返回原文件，请点“取消”。');return true};dialog._fileExcerptEscape=keepEscape;
 function selected(){
  if(!owns())return null;const selection=window.getSelection();if(!selection||selection.rangeCount!==1||selection.isCollapsed)return null;const range=selection.getRangeAt(0),text=sourcePre.firstChild;
  if(text?.nodeType!==Node.TEXT_NODE||range.startContainer!==text||range.endContainer!==text)return null;
  const value=text.data.slice(range.startOffset,range.endOffset);if(!value.trim()||value.length>24000)return null;
  return {text:value,start:range.startOffset,end:range.endOffset,backward:selection.anchorNode===text&&selection.anchorOffset===range.endOffset,scroll:sourcePre.scrollTop};
 }
 function refresh(){if(!mounted()){document.removeEventListener('selectionchange',refresh);return}open.disabled=!!state||!selected()}
 function invalidate(text){invalid=true;open.disabled=true;if(state){state.save.disabled=true;message(text||'原文件或所属位置已有变化，当前片段和名称仍保留。请关闭后重新打开核对。')}}
 function cleanup(){alive=false;if(dialog._fileExcerptEscape===keepEscape)delete dialog._fileExcerptEscape;surface.classList.remove('file-excerpt-review');document.removeEventListener('selectionchange',refresh);open.remove();panel.remove();if(surface._fileExcerpt===controller)delete surface._fileExcerpt}
 const controller={invalidate,update(next,nextPre,nextCheck){
  if(!mounted())return;if(textPreviewFileIdentity(next)!==identity||nextPre.textContent!==raw||!scopeValid()){
   if(state){invalidate();return}cleanup();mountFileTextExcerpt(el,next,nextPre,nextCheck);return;
  }
  const recovered=invalid;sourcePre=nextPre;currentCheck=nextCheck;sourcePre.hidden=!!state;invalid=false;if(recovered&&state&&!state.busy&&!state.reading&&!state.saved){state.save.disabled=false;message('原文件已重新读取，可继续核对保存。')}refresh();
 }};surface._fileExcerpt=controller;onDialogDismiss(cleanup);document.addEventListener('selectionchange',refresh);
 open.onpointerdown=event=>{if(selected())event.preventDefault()};
 open.onclick=()=>{
  if(state)return;const take=selected();if(!take)return;
  panel.replaceChildren();panel.hidden=false;open.disabled=true;open.hidden=true;sourcePre.hidden=true;surface.classList.add('file-excerpt-review');
  const heading=make('strong','把这段原文留成资源'),explain=make('p','保存独立便签并附上原文件。所选文字保持原样，不改写文件或已有记录。'),nameLabel=make('label','名称（可不填）'),name=make('input'),preview=make('pre',take.text),folderLabel=make('label','存放位置'),folder=make('select'),status=make('p'),actions=make('div'),cancel=make('button','取消'),save=make('button','保存到内容库'),retry=make('button','重试读取'),reveal=make('button','查看已存片段');
  name.maxLength=1000;name.setAttribute('aria-label','片段名称');nameLabel.append(name);preview.dataset.fileExcerptPreview='';preview.tabIndex=0;folder.setAttribute('aria-label','片段存放位置');folder.disabled=true;folderLabel.append(folder);status.setAttribute('role','status');actions.className='file-excerpt-actions';for(const button of[cancel,save,retry,reveal])button.type='button';save.disabled=true;retry.hidden=reveal.hidden=true;save.dataset.fileExcerptSave='';cancel.dataset.fileExcerptCancel='';actions.append(cancel,save,retry,reveal);panel.append(heading,explain,nameLabel,preview,folderLabel,status,actions);
  const draft=state={assetId:uid(),nodeId:uid(),take,name,folder,status,save,cancel,retry,reveal,target:libraryFolderTarget(asset.folder||''),reading:false,busy:false,writing:false,saved:false,submitted:null,submittedName:null};
  const active=()=>state===draft&&owns()&&panel.contains(name),locate=()=>!draft.target.path&&!draft.target.id?'':libraryFolderLocation(draft.target)||null,label=()=>Array.from(name.value.trim()||(asset.title||'文本资料')+' · 片段').slice(0,1000).join('');
  folder.onchange=()=>{draft.target=libraryFolderTarget(folder.value);message('')};
  cancel.onclick=()=>{
   if(!mounted()||state!==draft||draft.writing)return;const restore=owns();state=null;panel.hidden=true;panel.replaceChildren();open.hidden=false;sourcePre.hidden=false;surface.classList.remove('file-excerpt-review');
   if(restore){const text=sourcePre.firstChild;if(text?.nodeType===Node.TEXT_NODE){const selection=window.getSelection();selection.setBaseAndExtent(text,take.backward?take.end:take.start,text,take.backward?take.start:take.end);sourcePre.scrollTop=take.scroll}refresh()}
   else{open.disabled=true;open.textContent='请重新打开原文件后再收录'}
  };
  const finish=()=>{if(!active())return;draft.saved=true;name.disabled=folder.disabled=true;save.hidden=retry.hidden=true;reveal.hidden=false;cancel.disabled=false;cancel.textContent='继续看原文件';message('已存入内容库，原文件和其他记录保留。')};
  reveal.onclick=()=>{if(!active()||!draft.saved)return;dialog.close();wfSafe(()=>revealLibraryItem(draft.assetId,scopeValid))};
  async function prepare(){
   if(!active()||draft.reading||draft.busy)return;draft.reading=true;save.disabled=true;retry.hidden=true;message('正在读取存放位置…');
   try{await loadAssets({redraw:false});if(!active()){if(mounted()&&state===draft)invalidate();return}const path=locate();folder.innerHTML=libraryFolderOptions(path||'');
    if(path===null){const missing=make('option','原存放位置已移除，请重新选择');missing.value='';missing.disabled=missing.selected=true;folder.prepend(missing);message('原存放位置已移除，请重新选择。')}else{folder.value=path;draft.target=libraryFolderTarget(path);message('')}
    folder.disabled=false;save.disabled=false;
   }catch(error){if(active()){message(error.message||'暂时不能读取位置，所选原文仍保留。');retry.hidden=false}}
   finally{draft.reading=false}
  }
  retry.onclick=prepare;
  save.onclick=async()=>{
   if(!active()||draft.busy||draft.reading||draft.saved)return;draft.busy=true;save.disabled=true;message('正在核对库中版本…');
   try{
    await loadAssets({redraw:false});if(!active()){if(mounted()&&state===draft)invalidate();return}const path=locate();if(path===null){message('存放位置已移除，请重新选择，当前片段和名称仍保留。');return}
    const found=assetIndex.assets.filter(item=>item.id===draft.assetId);
    if(found.length){if(found.length===1&&draft.submitted&&wfEqual(found[0],draft.submitted)&&name.value===draft.submittedName&&path===draft.submitted.folder){finish();return}message('这份片段已有保存记录或后续变化，当前输入仍保留。请先从内容库核对，未重复创建。');return}
    const title=label(),node={id:draft.nodeId,type:'note',title,body:take.text,userText:'',annotation:'',tags:[],assetId:asset.id,textFormat:'plain',color:'#fff0aa',x:0,y:0,w:340,h:220,sizeMode:'auto'},item={id:draft.assetId,title,path:'',mime:bundleMime,size:0,tags:[],notes:'',folder:path,bundle:{nodes:[node],edges:[]},updated:Date.now()},next=clone(assetIndex);next.assets.push(item);draft.submitted=clone(item);draft.submittedName=name.value;draft.writing=true;name.disabled=folder.disabled=cancel.disabled=true;
    if(await saveAssets(next)){if(active())finish()}else if(mounted()&&state===draft)message('没有确认保存成功，片段和名称仍保留。再点保存会先核对这次结果。');
   }catch(error){if(mounted()&&state===draft)message(error.message||'暂时不能保存，片段仍保留。')}
   finally{draft.busy=draft.writing=false;if(active()&&!draft.saved)name.disabled=folder.disabled=cancel.disabled=save.disabled=false}
  };
  name.focus({preventScroll:true});panel.scrollIntoView({block:'nearest'});prepare();
 };
 refresh();
}

function fillTextPreviews(root=document){
 const boxes=[...(root.matches?.('[data-text-preview]')?[root]:[]),...root.querySelectorAll('[data-text-preview]')];
 boxes.forEach(el=>{
  const id=el.dataset.textPreview,a=assetById(id);if(!a)return;
  const previous=textPreviewRuns.get(el);
  const reusable=previous?.pre?.parentElement===el&&previous.owns()?previous:null;
  if(reusable&&reusable.cached===filePreviews.get(id))return;
  const run={},identity=textPreviewFileIdentity(a),context=contentContext(el),owner=context?.node,ownerAsset=owner?.assetId,dialog=el.closest('#dialog'),scope=mediaReadRetryScope();textPreviewRuns.set(el,run);el.setAttribute('aria-busy','true');
  const owns=()=>{const now=mediaReadRetryScope(),current=contentContext(el);return textPreviewRuns.get(el)===run&&el.isConnected&&el.dataset.textPreview===id&&(!dialog||dialog.open)&&identity===textPreviewFileIdentity(assetById(id))&&owner===current?.node&&ownerAsset===current?.node?.assetId&&context?.board===current?.board&&scope.valid&&now.valid&&scope.key===now.key&&scope.hosts.length===now.hosts.length&&scope.hosts.every((host,index)=>host===now.hosts[index])};
  const request=getTextPreview(a),cached=filePreviews.get(id);
  Object.assign(run,{cached,owns});
  request.then(result=>{
   if(!owns())return;
   el.setAttribute('aria-busy','false');
   if(reusable&&reusable.pre.parentElement===el&&!result.error&&result.text===reusable.result.text&&result.summary===reusable.result.summary&&result.truncated===reusable.result.truncated){
    run.pre=reusable.pre;run.result=result;
    if(result.text)mountFileTextExcerpt(el,a,run.pre,owns);
    return;
   }
   el.replaceChildren();const summary=document.createElement('small');summary.setAttribute('role','status');summary.textContent=result.error||(el.closest('.cell-content')?'原文件预览 · ':'')+result.summary+(result.truncated?' · 仅显示前段，可打开原文件查看全部':'');el.append(summary);
   if(result.error){
    el.closest('.text-file-preview')?._fileExcerpt?.invalidate('原文件暂时未能读取，当前片段和名称保留。请先重新读取原文件。');
    const button=document.createElement('button');button.type='button';button.className='text-read-retry inline-ui';button.textContent='重新读取文本';
    button.onclick=()=>{
     if(button.disabled||!button.isConnected||!el.contains(button)||document.hidden||!button.getClientRects().length)return;
     if(!owns()){button.disabled=true;summary.textContent='查看位置、文件或所属账号已有变化，请重新打开这份资料。';return}
     if(document.activeElement===button){el.tabIndex=-1;el.focus({preventScroll:true})}
     button.disabled=true;summary.textContent='正在重新读取文本…';if(filePreviews.get(id)===cached)filePreviews.delete(id);fillTextPreviews(el);
    };
    el.append(' ',button);
   }else{const pre=document.createElement('pre');pre.textContent=result.text||'文件为空';el.append(pre);run.pre=pre;run.result=result;if(result.text)mountFileTextExcerpt(el,a,pre,owns)}
   scheduleContentFit();
  });
 });
}
const beforeTextPreview=previewAsset;previewAsset=function(id){const a=assetById(id);if(!isTextAsset(a))return beforeTextPreview(id);showDialog('<div class="text-file-preview"><h2 title="'+esc(a.title)+'">'+esc(a.title)+'</h2><div class="file-text-preview" data-text-preview="'+esc(id)+'">正在读取文件内容…</div><a href="'+mediaURL(id)+'" target="_blank" rel="noopener">打开 / 下载完整文件</a></div>',[['关闭',()=>$('dialog').close()]]);fillTextPreviews($('dialog'))};
const importBeforeJSON=importFiles;importFiles=async function(files,p=center()){for(const file of files){const at={...p,_importFile:file,_importErrors:[]},finish=p._fileImportProgress?.(file,at._importErrors);try{if(/\.json$/i.test(file.name)){let obj;try{if(file.size<12*1024*1024)obj=JSON.parse(await file.text())}catch(e){}const candidate=obj?.board||obj?.data||obj;const boardFile=Array.isArray(candidate?.nodes)&&Array.isArray(candidate?.edges);if(!boardFile){try{const added=await uploadFiles([file]);await placeAssets(added.map(a=>a.id),at)}catch(e){toast(e.message)}continue}}await importBeforeJSON([file],at)}finally{finish?.()}}};
function mediaReadRetryScope(){
 const hosts=[window.whiteboardHosted||null];let accessible=true;try{if(parent!==window)hosts.push(parent.whiteboardHosted||null)}catch{accessible=false}
 return {hosts,key:JSON.stringify(hosts.map(host=>host?[host.account?.id,host.workspace,host.base]:null)),valid:accessible&&hosts.every(host=>!host||!!host.account?.id&&!!host.workspace&&!host.paused)};
}
function appendMediaReadRetry(el,status){
 if(!el.error||!el.getAttribute('src')||status.querySelector('.media-read-retry'))return;
 const button=document.createElement('button'),area=el.parentElement,source=el.getAttribute('src'),context=contentContext(el),owner=context?.node,key=readerKey(el,'media',el.dataset.mediaReadingSource||source),scope=mediaReadRetryScope();
 button.type='button';button.className='media-read-retry inline-ui';button.textContent='重新读取音视频';
 button.onclick=()=>{
  if(button.disabled||!button.isConnected||!status.contains(button)||!el.isConnected||el.parentElement!==area||!el.error||document.hidden)return;
  const now=mediaReadRetryScope(),current=contentContext(el),owns=source===el.getAttribute('src')&&owner===current?.node&&key===readerKey(el,'media',el.dataset.mediaReadingSource||el.getAttribute('src'))&&scope.valid&&now.valid&&scope.key===now.key&&scope.hosts.length===now.hosts.length&&scope.hosts.every((host,index)=>host===now.hosts[index]);
  if(!owns){button.disabled=true;const message=document.createElement('span');message.textContent=' 查看位置或所属账号已有变化，请重新打开这份资料。';status.append(message);return}
  if(document.activeElement===button)(area.querySelector('.media-controls .media-play')||el).focus({preventScroll:true});
  button.disabled=true;el._captureReading?.();el.pause();el._prepareReadingReload?.();el.load();
 };
 status.append(' ',button);
}

function updateMediaState(el,message){const area=el.parentElement;let status=area?.querySelector('.playback-state');if(!status&&area){status=document.createElement('small');status.className='playback-state';status.setAttribute('role','status');el.after(status)}if(status){
 const parts=message.split('打开原文件'),source=el.currentSrc||el.src,hasLink=parts.length===2&&!!el.getAttribute('src'),existingLink=status.querySelector('a');
 if(status.dataset.message!==message||!!existingLink!==hasLink||(hasLink&&existingLink.href!==source)){status.replaceChildren();if(hasLink){const link=document.createElement('a');link.className='inline-ui';link.href=source;link.target='_blank';link.rel='noopener';link.textContent='打开原文件';status.append(parts[0],link,parts[1])}else status.textContent=message;status.dataset.message=message}
 if(el.error)appendMediaReadRetry(el,status);
 status.classList.toggle('playback-problem',/无法|较慢|正在缓冲/.test(message));status.hidden=/^(已就绪|时长 |正在播放)/.test(message)
}}
function bindMediaState(el){
 const ready=()=>updateMediaState(el,el.error?'无法播放，可打开原文件查看。':Number.isFinite(el.duration)?'时长 '+Math.floor(el.duration/60)+':'+String(Math.floor(el.duration%60)).padStart(2,'0')+' · 点击播放':'已就绪 · 点击播放');
 if(!el.dataset.stateBound){el.dataset.stateBound='true';el.addEventListener('loadstart',()=>updateMediaState(el,'正在读取媒体信息…'));el.addEventListener('loadedmetadata',ready);el.addEventListener('waiting',()=>updateMediaState(el,'正在缓冲…'));el.addEventListener('playing',()=>updateMediaState(el,'正在播放'));el.addEventListener('pause',ready);el.addEventListener('stalled',()=>updateMediaState(el,'读取较慢，可以稍候或打开原文件'));el.addEventListener('error',()=>updateMediaState(el,'无法播放，可打开原文件查看。'))}
 if(el.error||el.readyState>=1)ready();else updateMediaState(el,'正在读取媒体信息…')
}
function canvasMediaKey(el){const node=el.closest('.node'),cell=el.closest('[data-cell-item]'),peers=[...(cell||node).querySelectorAll('video,audio')];const context=contentContext(el);return JSON.stringify([context?.board,context?.node.id,cell?.dataset.cellR,cell?.dataset.cellC,cell?.dataset.cellItem,peers.indexOf(el),el.tagName,el.getAttribute('src')])}
const beforePreviewDraw=drawNodes;drawNodes=function(){const media=new Map();document.querySelectorAll('.node video,.node audio').forEach(el=>media.set(canvasMediaKey(el),el));beforePreviewDraw();document.querySelectorAll('.node video,.node audio').forEach(el=>{const old=media.get(canvasMediaKey(el));if(old&&old!==el){el.replaceWith(old);el=old}bindMediaState(el);if(!el.error&&el.readyState>=1)updateMediaState(el,el.paused?'已就绪 · 点击播放':'正在播放')});fillTextPreviews()};
const loadAssetsBeforePreview=loadAssets;loadAssets=async function({redraw=true}={}){const applied=await loadAssetsBeforePreview();if(applied){filePreviews.clear();refreshImageSources();refreshPlaybackSources();if(redraw&&board&&!loading)drawNodes()}return applied};

const renderLibraryWithNotes=renderAssets;renderAssets=function(){renderLibraryWithNotes();$('assetList').querySelectorAll('[data-asset]').forEach(row=>{const a=assetById(row.dataset.asset);if(!a?.notes)return;const note=document.createElement('p');note.className='library-note';note.textContent=a.notes;note.title=a.notes;row.querySelector('div')?.append(note)})};
// A batch is prepared completely, remapped once per item, and committed once.
function libraryMatches(){const q=$('assetSearch').value.trim().toLowerCase();return assetIndex.assets.filter(a=>!a.archived&&(q||a.folder===assetFolder)&&(!q||wfLibraryText(a).toLowerCase().includes(q)))}
function folderContentIds(path,recursive=false){return assetIndex.assets.filter(a=>!a.archived&&(a.folder===path||(recursive&&(!path||a.folder.startsWith(path+'/'))))).map(a=>a.id)}
function itemBundle(a){if(a.mime===bundleMime)return clone(a.bundle);return {nodes:[{id:uid(),type:'note',x:0,y:0,w:340,h:300,title:a.title,body:a.notes||'',userText:'',annotation:'',tags:a.tags||[],url:a.path,assetId:a.id,images:a.mime?.startsWith('image/')?[{assetId:a.id,name:a.title}]:[],mediaId:/^(audio|video)\//.test(a.mime||'')?a.id:undefined,color:'#ffffff'}],edges:[]}}
function expandStorySelection(nodes,ids){
 const model=window.whiteboardStoryLayout;
 if(!model||!nodes.some(n=>ids.has(n.id)&&model.role(n)))return ids;
 const tree=model.ownership(nodes);
 for(const id of [...ids])if(model.role(tree.byId.get(id)))for(const child of model.descendants(tree,id))ids.add(child);
 return ids;
}
function librarySubsetIds(a,chosen){
 const nodes=a.bundle.nodes,valid=new Set(nodes.map(n=>n.id)),ids=new Set([...chosen].filter(id=>valid.has(id)));
 for(const f of nodes.filter(n=>ids.has(n.id)&&n.type==='frame'&&!window.whiteboardStoryLayout?.role(n))){
  for(const n of nodes)if(!n.storyParent&&!window.whiteboardStoryLayout?.role(n)&&n.x>=f.x&&n.y>=f.y&&n.x+n.w<=f.x+f.w&&n.y+n.h<=f.y+f.h)ids.add(n.id);
 }
 return expandStorySelection(nodes,ids);
}
function subsetBundle(a,chosen){const ids=librarySubsetIds(a,chosen);return {nodes:clone(a.bundle.nodes.filter(n=>ids.has(n.id))),edges:clone(a.bundle.edges.filter(e=>ids.has(e.from)&&ids.has(e.to)))}}

let librarySubsetRestore=null;
const dialogBeforeLibrarySubset=showDialog;
showDialog=function(...args){librarySubsetRestore?.();return dialogBeforeLibrarySubset(...args)};
function saveLibrarySubset(a,chosen,returnTo){
 const bundle=subsetBundle(a,chosen);if(!bundle.nodes.length)return toast('先选择要保留的内容');
 const ids=new Set(bundle.nodes.map(n=>n.id)),source=a.source;
 if(source&&(!source.boardId||!Array.isArray(source.nodeIds)))return toast('这份组合的来源暂时不能精确对应，可放到白板后再收录。');
 const independent=source&&bundle.nodes.some(n=>!source.nodeIds.includes(n.id));
 if(independent&&!(typeof source.boardId==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(source.boardId)&&source.nodeIds.length&&source.nodeIds.every(id=>typeof id==='string'&&id.length>0&&id.length<=1000&&!id.includes('\0'))))return toast('这份组合的来源暂时不能精确对应，可放到白板后再收录。');
 const draft=clone(a);draft.id=uid();draft.bundle=bundle;delete draft.archived;delete draft.archiveBatch;
 if(independent){draft.sourceReference=clone(source);delete draft.source}
 else if(source)draft.source={...clone(source),nodeIds:source.nodeIds.filter(id=>ids.has(id))};
 const body=$('dialogBody'),actions=$('dialogActions'),previous=[...body.children,actions].map(el=>({el,hidden:el.hidden,display:el.style.getPropertyValue('display'),priority:el.style.getPropertyPriority('display')})),returnFocus=returnTo||document.activeElement?.closest('.library-subset-actions')?.querySelector('summary')||document.activeElement;
 for(const item of previous){item.el.hidden=true;item.el.style.setProperty('display','none','important')}
 const form=document.createElement('section');form.className='library-subset-form';form.innerHTML='<h2>把所选另存为新内容</h2><p>保留 '+bundle.nodes.length+' 块内容和其中的 '+bundle.edges.length+' 条连线。原组合与白板保持原样，之后可分别修改。</p>'+((independent||a.sourceReference)?'<p class="wf-explain" data-subset-source-reference>所选内容将作为独立资源保存。保留原组合收录时的白板供参考，不用原白板整体替换这份内容。</p>':'')+'<label>内容名称<input data-subset-name maxlength="1000" value="'+esc(a.title+'（所选）')+'"></label><label>存放位置<select id="subsetDestination">'+libraryFolderOptions(a.folder)+'</select></label><p data-subset-status role="status" hidden></p><div class="library-subset-buttons"><button type="button" data-subset-cancel>返回选择</button><button type="button" data-subset-save>保存到内容库</button></div>';body.append(form);
 const dialog=$('dialog'),restore=()=>{
  if(librarySubsetRestore!==restore)return;
  librarySubsetRestore=null;dialog.removeEventListener('close',closed);form.remove();
  for(const item of previous)if(item.el.isConnected){item.el.hidden=item.hidden;if(item.display)item.el.style.setProperty('display',item.display,item.priority);else item.el.style.removeProperty('display')}
 },closed=()=>{if(!dialog.open)restore()};
 librarySubsetRestore=restore;dialog.addEventListener('close',closed);
 const name=form.querySelector('[data-subset-name]'),destination=$('subsetDestination'),status=form.querySelector('[data-subset-status]'),save=form.querySelector('[data-subset-save]');let target=libraryFolderTarget(destination.value),busy=false;
 const active=()=>$('dialog').open&&form.isConnected&&body.contains(form)&&(!frameElement||!!frameElement.getClientRects().length);
 const message=text=>{status.hidden=!text;status.textContent=text};
 destination.addEventListener('change',()=>{target=libraryFolderTarget(destination.value)});
 form.querySelector('[data-subset-cancel]').onclick=()=>{if(!active()||form.dataset.writing)return;restore();if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true})};
 save.onclick=async()=>{
  if(busy||!active())return;if(!name.value.trim()){message('请填写内容名称。');name.focus();return}
  busy=true;save.disabled=true;let frozen=[];
  try{
   await loadAssets();if(!active())return;
   const title=name.value.trim();if(!title){message('请填写内容名称。');name.focus();return}
   const folder=libraryFolderLocation(target);if((target.id||target.path)&&!folder){message('原存放文件夹已移除，请重新选择位置。输入和所选内容仍保留。');return}
   const item={...clone(draft),title,folder,updated:Date.now()},next=clone(assetIndex),existing=next.assets.find(a=>a.id===item.id);if(existing){const before={...clone(existing)},after={...clone(item)};delete before.updated;delete after.updated;if(JSON.stringify(before)!==JSON.stringify(after)){message('这份新内容已有不同编辑，保留现状。可以返回后重新另存。');return}}else next.assets.push(item);
   form.dataset.writing='true';frozen=[...form.querySelectorAll('input,select,button')].filter(el=>!el.disabled);for(const el of frozen)el.disabled=true;
   if(!existing&&!await saveAssets(next)){if(active())message('没有保存成功，输入仍在这里。再点保存会核对最新内容库。');return}
   if(!active())return;enterAssetFolder(folder);assetSelected=new Set([item.id]);renderAssets();restore();dialog.close();toast('已另存所选，原组合保留');
  }catch(error){if(active())message(error.message||'暂时不能保存，输入仍保留。')}
  finally{busy=false;delete form.dataset.writing;for(const el of frozen)if(el.isConnected)el.disabled=false;if(save.isConnected)save.disabled=false}
 };
 mountLibraryDestination('subsetDestination');name.focus();name.select();
}

function commitLibraryBatch(items,p){if(!items.length)return toast('没有可添加的内容');if(blocked)return toast('请先处理当前白板的保存冲突');const built=[],edges=[],columns=Math.min(4,Math.ceil(Math.sqrt(items.length)));let x=0,y=0,rowH=0;
 for(let i=0;i<items.length;i++){const {asset:a,bundle}=items[i];if(!bundle.nodes?.length)continue;const minX=Math.min(...bundle.nodes.map(n=>n.x)),minY=Math.min(...bundle.nodes.map(n=>n.y)),w=Math.max(...bundle.nodes.map(n=>n.x+n.w))-minX,h=Math.max(...bundle.nodes.map(n=>n.y+n.h))-minY,ids=new Map(bundle.nodes.map(n=>[n.id,uid()]));
 const copies=bundle.nodes.map(n=>({...clone(n),id:ids.get(n.id),x:n.x-minX+x,y:n.y-minY+y,libraryOrigin:{id:a.id,nodeId:n.id,name:a.title,source:clone(a.source||{})}}));
 window.whiteboardStory?.transferOwnership(copies,ids);
 built.push(...copies);
 for(const e of bundle.edges||[])if(ids.has(e.from)&&ids.has(e.to))edges.push({...clone(e),id:uid(),from:ids.get(e.from),to:ids.get(e.to)});
 x+=w+60;rowH=Math.max(rowH,h);if((i+1)%columns===0){x=0;y+=rowH+70;rowH=0}}
 if(!built.length)return toast('所选组合为空');if(board.nodes.length+built.length>5000||board.edges.length+edges.length>10000)return toast('本次内容超出单张白板容量，请分到另一张白板');
 if(!p){p=center();const w=Math.max(...built.map(n=>n.x+n.w)),h=Math.max(...built.map(n=>n.y+n.h));for(let i=0;i<=board.nodes.length;i++){const hits=board.nodes.filter(n=>n.x<p.x+w&&n.x+n.w>p.x&&n.y<p.y+h&&n.y+n.h>p.y);if(!hits.length)break;p.y=Math.max(...hits.map(n=>n.y+n.h))+70}}
 const inserted=insertBundle({nodes:built,edges},p);if(inserted?.deferred)return inserted.ids;editorId=null;render();const result=built.map(n=>n.id);if(window.whiteboardSelectionContents?.reveal(result))$('toast').hidden=true;else toast('已添加 '+built.length+' 块内容 · Ctrl+Z 可一次撤销');return result
}
placeAssets=async function(ids,p){const unique=[...new Set(ids)],assets=unique.map(assetById).filter(a=>a&&!a.archived);return commitLibraryBatch(assets.map(a=>({asset:a,bundle:itemBundle(a)})),p)};
function placeLibraryFolder(path,recursive=false,p){const ids=folderContentIds(path,recursive);if(!ids.length)return toast('这个范围没有内容');return placeAssets(ids,p)}
const menuBeforeBulk=fileMenu;fileMenu=function(e,items){if(e.target.closest?.('#assetPane')){const folder=e.target.closest('[data-asub],[data-afolder]'),row=e.target.closest('[data-asset]');if(folder||!row){const path=folder?(folder.dataset.asub??folder.dataset.afolder):assetFolder;items.unshift(['添加当前层内容（'+folderContentIds(path).length+' 项）',()=>placeLibraryFolder(path)],['添加全部，含子文件夹（'+folderContentIds(path,true).length+' 项）',()=>placeLibraryFolder(path,true)])}else if(assetSelected.size){items.unshift(['添加选中的 '+assetSelected.size+' 项',()=>placeAssets([...assetSelected])])}}return menuBeforeBulk(e,items)};
const canvasDropBeforeFolder=canvas.ondrop;canvas.ondrop=e=>{const path=e.dataTransfer.getData('application/x-asset-folder');if(path){e.preventDefault();e.stopPropagation();if(e.target.closest('.inline-ui')&&!e.target.closest('.empty-actions'))return toast('把文件夹拖到画布空白处；单元格里请拖入图片');placeLibraryFolder(path,true,worldPoint(e.clientX,e.clientY));return}canvasDropBeforeFolder(e)};
// A plain note has one useful placement action; collections retain piece selection.
const libraryPreviewContinuations=new WeakMap();
function singleTextLibraryNote(a){const n=a?.bundle?.nodes?.length===1?a.bundle.nodes[0]:null;return a?.mime===bundleMime&&n?.type==='note'&&!n.assetId&&!n.mediaId&&!n.images?.length?n:null}
function libraryReuseHeading(a){return '<div class="reuse-heading"><span data-reuse-return></span><h2 title="'+esc(a.title)+'">'+esc(a.title)+'</h2><details class="reuse-original"><summary>原件</summary><div class="reuse-source-actions"></div></details></div>'}
function arrangeLibraryPreview(preview){
 const actions=$('dialogActions'),place=actions.lastElementChild,back=actions.firstElementChild,originals=$('dialogBody').querySelector('.reuse-source-actions');place.dataset.libraryPlace='';place.classList.add('reuse-place');back.textContent='返回';back.classList.add('reuse-return');back.setAttribute('aria-label','返回内容库');back.onclick=()=>{if($('dialog').open&&preview.isConnected&&$('pieceList')===preview)$('dialog').close()};$('dialogBody').querySelector('[data-reuse-return]').append(back);for(const button of [...actions.querySelectorAll('button')])if(button!==place){button.textContent='从原白板更新';originals.append(button)}
 preview.focus({preventScroll:true});return place;
}

// A single saved long document can be read before placing an independent copy.
function libraryPieceImageMarkup(n){
 if(n.canvasObject?.kind==='image'){
  const marks=Array.isArray(n.canvasObject.marks)?n.canvasObject.marks:[],ratio=Number(n.w)/Number(n.h);
  if(marks.length>200||marks.reduce((sum,m)=>sum+(Array.isArray(m?.points)?m.points.length:0),0)>16000||marks.reduce((sum,m)=>sum+(typeof m?.text==='string'?m.text.length:0),0)>12000||!Number.isFinite(ratio)||ratio<.05||ratio>20)return null;
  const html=window.whiteboardCanvasObjects?.previewImage?.(n);
  return html?'<div class="wf-image-diff"><div class="wf-image-diff-frame" style="--wf-image-ratio:'+ratio+'">'+html+'</div></div>':null;
 }
 if(n.canvasObject||!Array.isArray(n.images)||!n.images.length||n.images.length>8||n.images.some(image=>!image||typeof image!=='object'))return null;
 return '<div class="library-piece-image-gallery">'+n.images.map(image=>'<figure class="library-piece-image-item"><img src="'+esc(imageURL(image))+'" alt="'+esc(image.name||n.title||'附带图片')+'"></figure>').join('')+'</div>';
}
function libraryDocumentMarkup(n,rootTable=false){
 if(rootTable&&(n?.type!=='table'||n.documentMode===true||!Array.isArray(n.columns)||!n.columns.length||n.columns.length>100||!Array.isArray(n.rows)||n.rows.length>2000||n.rows.some(row=>!Array.isArray(row)||row.length!==n.columns.length)))return null;
 let blocks=0,characters=0;
 const limit={};
 const literal=value=>{const text=String(value??'');characters+=text.length;if(characters>200000)throw limit;return esc(text)};
 const paragraph=(label,value)=>value?'<div class="library-document-text">'+(label?'<strong>'+literal(label)+'</strong>':'')+'<p>'+literal(value)+'</p></div>':'';
 const item=(node,depth=0)=>{
  if(++blocks>2000||depth>16)throw limit;
  let html=(node.title?'<h3>'+literal(node.title)+'</h3>':'')+paragraph('',node.body);
  if(node.type==='table'){
   const columns=Array.isArray(node.columns)?node.columns:[],rows=Array.isArray(node.rows)?node.rows:[];
   html+='<div class="library-document-table" tabindex="0" role="region" aria-label="'+literal(node.title||'文中表格')+'"><table><thead><tr>'+columns.map(c=>'<th scope="col">'+literal(c)+'</th>').join('')+'</tr></thead><tbody>'+rows.map((row,r)=>'<tr>'+columns.map((_,c)=>{if(++blocks>2000)throw limit;return '<td>'+literal(row[c])+(node.cellItems?.[r]?.[c]||[]).map(child=>item(child,depth+1)).join('')+images(node.cellImages?.[r]?.[c])+'</td>'}).join('')+'</tr>').join('')+'</tbody></table></div>';
  }
  html+=paragraph('补充',node.userText)+paragraph('备注',node.annotation)+images(node.images);
  const file=assetById(node.mediaId||node.assetId);
  if(file)html+='<p class="library-document-file">'+literal(file.title||file.path||'附带文件')+'</p>';
  else if(rootTable&&(node.mediaId||node.assetId))html+='<p class="library-document-file">附带文件（可放到白板查看）</p>';
  return '<section>'+html+'</section>';
 };
 const images=list=>Array.isArray(list)&&list.length?'<div class="library-document-images">'+list.map(image=>{if(++blocks>2000)throw limit;return '<span>'+literal(image.name||'附带图片')+'</span>'}).join('')+'</div>':'';
 try{return rootTable?'<p class="wf-explain">只读查看文字和素材名称；取用后仍可继续编辑。</p>'+item(n):paragraph('',n.body)+(n.cellItems?.[0]?.[0]||[]).map(node=>item(node)).join('')+paragraph('补充',n.userText)+paragraph('备注',n.annotation)}catch(error){if(error===limit||rootTable)return null;throw error}
}

function libraryPieceFileMarkup(node,identities){
 if(node.type!=='note'||typeof node.assetId!=='string'||!node.assetId)return '';
 const unavailable='<section class="library-piece-file"><small>附带原文件暂不可用，片段文字仍保留。</small></section>';
 if(typeof node.id!=='string'||!node.id||node.id.length>1000||node.id.includes('\0')||identities.get(node.id)!==1||!/^[A-Za-z0-9_-]{1,100}$/.test(node.assetId)||node.mediaId&&node.mediaId!==node.assetId)return unavailable;
 const matches=assetIndex.assets.filter(file=>file.id===node.assetId&&!file.archived);if(matches.length!==1)return unavailable;const file=matches[0];if(file.mime===bundleMime||!isTextAsset(file))return '';
 const name=typeof file.title==='string'&&file.title?file.title:'未命名文本文件',folder=file.folder||'内容库根目录';
 return '<section class="library-piece-file" data-library-file-node="'+esc(node.id)+'" data-library-file-id="'+esc(file.id)+'"><small>附原文件</small><b>'+esc(name)+'</b><small>'+esc(folder)+' · '+esc(assetSizeLabel(file.size))+'</small><a class="library-file-link" data-library-file-link href="'+esc(mediaURL(file.id))+'" download="'+esc(name)+'" target="_blank" rel="noopener" aria-label="'+esc('打开或下载原文件：'+name+'，'+folder)+'">打开 / 下载原文件</a><p class="library-file-status" role="status" hidden></p></section>';
}
function bindLibraryPieceFileLinks(asset,preview){
 const scope=mediaReadRetryScope(),fileVersion=file=>JSON.stringify([textPreviewFileIdentity(file),file.title,file.folder||'']);
 for(const link of preview.querySelectorAll('[data-library-file-link]')){
  const area=link.closest('[data-library-file-node]'),nodeId=area.dataset.libraryFileNode,fileId=area.dataset.libraryFileId,status=area.querySelector('[role=status]'),files=assetIndex.assets.filter(file=>file.id===fileId&&!file.archived);if(files.length!==1)continue;const version=fileVersion(files[0]);
  const owns=()=>$('dialog').open&&preview.isConnected&&$('pieceList')===preview&&link.isConnected&&preview.contains(link);
  const current=()=>{
   const now=mediaReadRetryScope();if(!scope.valid||!now.valid||scope.key!==now.key||scope.hosts.length!==now.hosts.length||!scope.hosts.every((host,i)=>host===now.hosts[i])||document.hidden||frameElement&&!frameElement.getClientRects().length)return false;
   const sources=assetIndex.assets.filter(item=>item.id===asset.id&&!item.archived&&item.mime===bundleMime);if(sources.length!==1)return false;
   const nodes=sources[0].bundle?.nodes?.filter(node=>node.id===nodeId)||[],targets=assetIndex.assets.filter(file=>file.id===fileId&&!file.archived);
   return nodes.length===1&&nodes[0].assetId===fileId&&(!nodes[0].mediaId||nodes[0].mediaId===fileId)&&targets.length===1&&targets[0].mime!==bundleMime&&isTextAsset(targets[0])&&fileVersion(targets[0])===version;
  };
  const guard=event=>{if(owns()&&current()){status.hidden=true;status.textContent='';return}event.preventDefault();if(owns()){status.hidden=false;status.textContent='原文件记录或所属位置已有变化，未打开。请重新打开资源预览后核对。'}};
  link.addEventListener('click',guard);link.addEventListener('auxclick',guard);
 }
}

function mountLibraryTableTextExport(details,reader,node,asset,preview){
 const scope=mediaReadRetryScope(),textIdentity=value=>JSON.stringify([value?.title||'',value?.columns,value?.rows]),original=textIdentity(node);
 const line=document.createElement('p'),button=document.createElement('button'),hint=document.createElement('small');line.className='library-table-text-export';button.type='button';button.dataset.libraryTableTextExport=node.id;button.textContent='导出表格文字 CSV';
 button.setAttribute('aria-label','导出表格文字 CSV：'+details.querySelector('summary').textContent.replace(/^(?:收起|查看)表格 · /,''));hint.textContent='仅含行列文字，不含格内卡片和附件。';
 button.onclick=()=>{
  if(!$('dialog').open||!preview.isConnected||$('pieceList')!==preview||!details.isConnected||!details.open||!reader.isConnected)return;
  const now=mediaReadRetryScope(),current=assetById(asset.id),matches=Array.isArray(current?.bundle?.nodes)?current.bundle.nodes.filter(value=>value.id===node.id):[];
  if(!scope.valid||!now.valid||scope.key!==now.key||scope.hosts.length!==now.hosts.length||scope.hosts.some((host,i)=>host!==now.hosts[i])||!current||current.archived||matches.length!==1||matches[0].type!=='table'||matches[0].documentMode===true||textIdentity(matches[0])!==original)return toast('这张表或查看范围已有变化，请重新打开预览后再导出。');
  exportCSV({title:matches[0].title,columns:clone(matches[0].columns),rows:clone(matches[0].rows)});
 };
 line.append(button,hint);details.append(line);
}
const previewBeforePieces=previewAsset;previewAsset=function(id){const a=assetById(id);if(a?.mime!==bundleMime)return previewBeforePieces(id);let picked=new Set(),previewElement;const append=async selectedOnly=>{if(!$('dialog').open||!previewElement?.isConnected||$('pieceList')!==previewElement)return;try{const result=await(selectedOnly?commitLibraryBatch([{asset:a,bundle:subsetBundle(a,picked)}]):placeAssets([id]));if(Array.isArray(result)&&result.length&&$('dialog').open&&previewElement.isConnected){$('dialog').close();window.whiteboardExplorer?.revealInserted(result)}}catch(e){toast(e.message)}};
 const sourceActions=a.source?.boardId&&Array.isArray(a.source.nodeIds)&&a.source.nodeIds.length?[['更新库中版本',async()=>{if(!$('dialog').open||!previewElement?.isConnected||$('pieceList')!==previewElement)return;$('dialog').close();await refreshLibrarySource(id)}]]:[];
 const singleDocument=a.bundle.nodes.length===1&&a.bundle.nodes[0].type==='table'&&a.bundle.nodes[0].documentMode===true?a.bundle.nodes[0]:null;
 const documentMarkup=singleDocument?libraryDocumentMarkup(singleDocument):null;
 if(documentMarkup!==null){
  showDialog(libraryReuseHeading(a)+'<div class="bundle-preview library-document-preview" id="pieceList" tabindex="0" aria-label="长文原件预览"><article data-piece="'+esc(singleDocument.id)+'">'+(singleDocument.title&&singleDocument.title!==a.title?'<h3>'+esc(singleDocument.title)+'</h3>':'')+documentMarkup+'</article></div>',[['关闭',()=>$('dialog').close()],...sourceActions,['放到白板',()=>append(false)]]);previewElement=$('pieceList');arrangeLibraryPreview(previewElement);return;
 }
 const single=singleTextLibraryNote(a);
 if(single){
  const n=a.bundle.nodes[0],text=(label,value)=>label||value?'<section>'+(label?'<b>'+esc(label)+'</b>':'')+(value?'<p>'+esc(value)+'</p>':'')+'</section>':'';
  showDialog(libraryReuseHeading(a)+'<div class="bundle-preview library-note-preview" id="pieceList" tabindex="-1">'+text(n.title&&n.title!==a.title?n.title:'',n.body||'')+(n.userText?text('补充',n.userText):'')+(n.annotation?text('备注',n.annotation):'')+'</div>',[['关闭',()=>$('dialog').close()],...sourceActions,['放到白板',()=>append(false)]]);previewElement=$('pieceList');arrangeLibraryPreview(previewElement);return;
 }
 showDialog(libraryReuseHeading(a)+'<div class="piece-tools"><input id="pieceSearch" placeholder="查找这组内容" aria-label="查找这组内容"><label><input type="checkbox" id="pieceAll">全选结果</label><small id="pieceCount"></small></div><div class="bundle-preview" id="pieceList" tabindex="-1"></div>',[['关闭',()=>$('dialog').close()],...sourceActions,['放入整组 · '+a.bundle.nodes.length+' 块',()=>append(picked.size>0)]]);previewElement=$('pieceList');
 const place=arrangeLibraryPreview(previewElement),subsetActions=document.createElement('details');subsetActions.className='library-subset-actions';subsetActions.innerHTML='<summary aria-disabled="true" tabindex="-1">所选内容</summary><div><button type="button">另存所选</button></div>';$('dialogBody').querySelector('.piece-tools').append(subsetActions);
 const subsetSummary=subsetActions.querySelector('summary'),subsetButton=subsetActions.querySelector('button');
 subsetSummary.onclick=e=>{if(!picked.size)e.preventDefault()};
 subsetActions.onkeydown=e=>{if(e.key==='Escape'&&subsetActions.open){e.preventDefault();e.stopImmediatePropagation();subsetActions.open=false;subsetSummary.focus({preventScroll:true})}};
 subsetButton.onclick=()=>{if(!$('dialog').open||!previewElement.isConnected||$('pieceList')!==previewElement||!picked.size)return;subsetActions.open=false;saveLibrarySubset(a,picked,subsetSummary)};
 const matched=()=>{const q=$('pieceSearch').value.toLowerCase();return a.bundle.nodes.filter(n=>[n.title,n.body,n.userText,n.annotation].join(' ').toLowerCase().includes(q))};
 const update=(list=matched())=>{const enabled=!!picked.size;subsetSummary.setAttribute('aria-disabled',String(!enabled));subsetSummary.tabIndex=enabled?0:-1;subsetSummary.title=enabled?'将勾选的内容另存为独立资源':'先勾选要保留的内容';subsetButton.disabled=!enabled;if(!enabled)subsetActions.open=false;const count=picked.size?librarySubsetIds(a,picked).size:a.bundle.nodes.length;place.textContent=(picked.size?'放入所选':'放入整组')+' · '+count+' 块';$('pieceCount').textContent=picked.size?'已选 '+picked.size+' 块':a.bundle.nodes.length+' 块内容';$('pieceAll').checked=!!list.length&&list.every(n=>picked.has(n.id));$('pieceAll').indeterminate=list.some(n=>picked.has(n.id))&&!$('pieceAll').checked};
 const openReadings=new Set(),openImages=new Set(),piecePositions=new Map(a.bundle.nodes.map((n,i)=>[n.id,i+1]));
 const draw=()=>{
  // Native toggle is queued; preserve the live state before replacing a filtered list.
  $('pieceList').querySelectorAll('[data-library-piece-reading]').forEach(details=>{
   const id=details.dataset.libraryPieceReading;
   details.open?openReadings.add(id):openReadings.delete(id);
  });
  $('pieceList').querySelectorAll('[data-library-piece-image]').forEach(details=>{const id=details.dataset.libraryPieceImage;details.open?openImages.add(id):openImages.delete(id)});
  const pieceIdentities=new Map();for(const n of a.bundle.nodes)pieceIdentities.set(n.id,(pieceIdentities.get(n.id)||0)+1);
  $('pieceList').innerHTML=matched().map(n=>{
   const longDocument=n.type==='table'&&n.documentMode===true,ordinaryTable=n.type==='table'&&n.documentMode!==true&&typeof n.id==='string'&&!!n.id&&n.id.length<=1000&&!n.id.includes('\0')&&pieceIdentities.get(n.id)===1,heading='第'+piecePositions.get(n.id)+'块：'+(n.title||(ordinaryTable?'未命名表格':'未命名长文'));
   const reading=longDocument||ordinaryTable?'<details class="library-piece-reading'+(ordinaryTable?' library-piece-table':'')+'" data-library-piece-reading="'+esc(n.id)+'" '+(ordinaryTable?'data-library-piece-table="'+esc(n.id)+'" ':'')+(openReadings.has(n.id)?'open':'')+'><summary>'+esc((openReadings.has(n.id)?'收起':ordinaryTable?'查看':'阅读')+(ordinaryTable?'表格':'原文')+' · '+heading)+'</summary><article class="library-document-preview library-piece-document" tabindex="0" aria-label="'+esc(heading+(ordinaryTable?'表格内容':'原文'))+'"></article></details>':'';
   const hasImage=n.type==='note'&&pieceIdentities.get(n.id)===1&&(n.canvasObject?n.canvasObject.kind==='image':Array.isArray(n.images)&&n.images.length);
   const imageReading=hasImage?'<details class="library-piece-images" data-library-piece-image="'+esc(n.id)+'" '+(openImages.has(n.id)?'open':'')+'><summary>'+esc((openImages.has(n.id)?'收起图片':'查看图片')+' · 第'+piecePositions.get(n.id)+'块：'+(n.title||'未命名'))+'</summary><div class="library-piece-image-reader" role="group" aria-label="'+esc('第'+piecePositions.get(n.id)+'块图片预览')+'"></div></details>':'';
   return '<label class="piece-row"><input type="checkbox" data-piece="'+esc(n.id)+'" '+(picked.has(n.id)?'checked':'')+'><div><b>'+esc(n.title||'未命名')+'</b><p>'+esc((n.body||n.userText||'').slice(0,260))+'</p><small>'+esc(n.type==='frame'?(storyContainerLabel(n)||'分组及其内容'):longDocument?'长文':n.type==='table'?'可编辑表格':n.images?.length?'含图片':'内容')+'</small></div></label>'+reading+imageReading+libraryPieceFileMarkup(n,pieceIdentities);
  }).join('');
  bindLibraryPieceFileLinks(a,previewElement);
  $('pieceList').querySelectorAll('[data-library-piece-image]').forEach(details=>{
   const reader=details.querySelector('.library-piece-image-reader'),id=details.dataset.libraryPieceImage,alive=()=>$('dialog').open&&previewElement.isConnected&&$('pieceList')===previewElement&&details.isConnected&&reader.isConnected;
   const render=()=>{
    if(!alive()||!details.open)return;
    const matches=a.bundle.nodes.filter(n=>n.id===id);let html=null;
    try{if(matches.length===1)html=libraryPieceImageMarkup(matches[0])}catch{}
    reader.dataset.loaded='1';
    if(!html){reader.innerHTML='<p class="library-piece-image-status">这块图片暂不能在这里预览，可放到白板查看。</p>';return}
    reader.innerHTML='<p class="library-piece-image-status" role="status">正在读取图片…</p>'+html+'<button type="button" hidden>重新读取图片</button>';
    const status=reader.querySelector('[role=status]'),retry=reader.querySelector('button'),images=[...reader.querySelectorAll('img')],settled=new WeakSet();let remaining=images.length,failed=false;
    retry.onclick=()=>{if(retry.isConnected&&alive()&&details.open)render()};
    const finish=(image,ok)=>{
     if(!alive()||settled.has(image))return;settled.add(image);remaining--;
     if(!ok){failed=true;image.closest('.wf-image-diff,.library-piece-image-item').style.display='none';status.hidden=false;status.textContent='图片暂未读到，可重新读取，或放到白板查看。';retry.hidden=false}
     if(!remaining&&!failed)status.hidden=true;
    };
    for(const image of images){image.addEventListener('load',()=>finish(image,true),{once:true});image.addEventListener('error',()=>finish(image,false),{once:true});if(image.complete)queueMicrotask(()=>finish(image,image.naturalWidth>0))}
   };
   details.ontoggle=()=>{if(!alive())return;details.open?openImages.add(id):openImages.delete(id);const summary=details.querySelector('summary'),caption=summary.textContent.replace(/^(?:查看图片|收起图片) · /,'');summary.textContent=(details.open?'收起图片':'查看图片')+' · '+caption;if(details.open&&!reader.dataset.loaded)render()};
   if(details.open)render();
  });
  $('pieceList').querySelectorAll('[data-piece]').forEach(el=>el.onchange=()=>{el.checked?picked.add(el.dataset.piece):picked.delete(el.dataset.piece);update()});
  $('pieceList').querySelectorAll('[data-library-piece-reading]').forEach(details=>{
   details.ontoggle=()=>{
    if(!$('dialog').open||!details.isConnected||$('pieceList')!==previewElement)return;
    const id=details.dataset.libraryPieceReading,wasOpen=openReadings.has(id),node=a.bundle.nodes.find(n=>n.id===id),ordinaryTable=details.hasAttribute('data-library-piece-table');
    details.querySelector('summary').textContent=(details.open?'收起':ordinaryTable?'查看':'阅读')+(ordinaryTable?'表格':'原文')+' · 第'+piecePositions.get(id)+'块：'+(node?.title||(ordinaryTable?'未命名表格':'未命名长文'));
    if(details.open){
     openReadings.add(id);
     const reader=details.querySelector('article');if(reader.dataset.loaded)return;
     const markup=node?libraryDocumentMarkup(node,ordinaryTable):null;
     if(markup===null)reader.textContent=ordinaryTable?'这张表暂不能完整预览，可选中后放到白板查看。':'这份内容超出这里的预览范围。原文完整保留，可先选中，再放到白板查看。';
     else{reader.innerHTML=markup;if(ordinaryTable)mountLibraryTableTextExport(details,reader,node,a,previewElement)}
     reader.dataset.loaded='true';
    }else{
     openReadings.delete(id);
     if(wasOpen&&document.hasFocus())details.previousElementSibling?.scrollIntoView({block:'nearest'});
    }
   };
  });
  update();
 };
 const selectResults=$('pieceAll');
 $('pieceSearch').oninput=draw;
 selectResults.onchange=()=>{
  if(!$('dialog').open||!previewElement.isConnected||$('pieceList')!==previewElement||$('pieceAll')!==selectResults)return;
  const list=matched(),checked=selectResults.checked;
  for(const node of list)if(checked)picked.add(node.id);else picked.delete(node.id);
  for(const input of previewElement.querySelectorAll('input[data-piece]'))input.checked=picked.has(input.dataset.piece);
  update(list);
  previewElement.dispatchEvent(new Event('library-piece-selection-change'));
 };
 draw();
 libraryPreviewContinuations.set(previewElement,{
  capture:()=>({picked:[...picked],search:$('pieceSearch').value,readings:[...previewElement.querySelectorAll('[data-library-piece-reading][open]')].map(el=>el.dataset.libraryPieceReading),images:[...previewElement.querySelectorAll('[data-library-piece-image][open]')].map(el=>el.dataset.libraryPieceImage),spatial:!!previewElement.querySelector('.library-spatial')?.open,scroll:previewElement.scrollTop,bodyScroll:$('dialogBody').scrollTop,dialogScroll:$('dialog').scrollTop}),
  restore:(snapshot,current)=>{
   if(!snapshot)return;
   const counts=new Map();for(const node of a.bundle.nodes)counts.set(node.id,(counts.get(node.id)||0)+1);
   picked=new Set(snapshot.picked.filter(id=>counts.get(id)===1));$('pieceSearch').value=snapshot.search;draw();
   for(const details of previewElement.querySelectorAll('[data-library-piece-reading]'))if(snapshot.readings.includes(details.dataset.libraryPieceReading))details.open=true;
   for(const details of previewElement.querySelectorAll('[data-library-piece-image]'))if(snapshot.images.includes(details.dataset.libraryPieceImage))details.open=true;
   let interrupted=false;const events=['pointerdown','keydown','input','wheel','touchstart'],interrupt=event=>{if(event.isTrusted)interrupted=true},cleanup=()=>{for(const type of events)document.removeEventListener(type,interrupt,true)};
   for(const type of events)document.addEventListener(type,interrupt,true);onDialogDismiss(cleanup);
   requestAnimationFrame(()=>{cleanup();if(interrupted||!current()||!$('dialog').open||!previewElement.isConnected||$('pieceList')!==previewElement)return;const spatial=previewElement.querySelector('.library-spatial');if(spatial)spatial.open=snapshot.spatial;previewElement.scrollTop=snapshot.scroll;$('dialogBody').scrollTop=snapshot.bodyScroll;$('dialog').scrollTop=snapshot.dialogScroll});
  }
 });
};
let libraryRangeAnchor=null;
const renderBeforeRange=renderAssets;renderAssets=function(){renderBeforeRange();$('assetList').querySelectorAll('[data-asset]').forEach(el=>{const old=el.onclick;el.onclick=e=>{if(e.target.closest('button'))return;const id=el.dataset.asset;if(e.shiftKey&&libraryRangeAnchor){const list=libraryMatches().map(a=>a.id),a=list.indexOf(libraryRangeAnchor),b=list.indexOf(id);if(a>=0&&b>=0){if(!e.ctrlKey&&!e.metaKey)assetSelected.clear();list.slice(Math.min(a,b),Math.max(a,b)+1).forEach(x=>assetSelected.add(x));updateAssetSelection();return}}old(e);libraryRangeAnchor=id};el.title=assetById(el.dataset.asset)?.title||''})};
$('assetPane').querySelector('.manager-hint').textContent='组合可双击挑选单块 · 文件夹可整夹拖入 · Ctrl+Enter 添加选中项';
window.addEventListener('keydown',e=>{if($('dialog').open||isTyping(e)||!e.target.closest('#assetPane'))return;if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();e.stopImmediatePropagation();placeAssets([...assetSelected])}},{capture:true});
// Full document browsing, separate from bounded on-card summaries.
let documentReadSerial=0;
const previewBeforeDocuments=previewAsset;
previewAsset=async function(id){const a=assetById(id);if(!a)return;const html=/\.html?$/i.test(a.path||''),json=/\.json$/i.test(a.path||'')||a.mime==='application/json';if(!html&&!json)return previewBeforeDocuments(id);const requestNumber=++documentReadSerial;
 showDialog('<h2 title="'+esc(a.title)+'">'+esc(a.title)+'</h2><div class="document-bar"><span id="documentState">'+(html?'网页预览':'正在读取完整 JSON…')+'</span><a href="'+mediaURL(id)+'" target="_blank" rel="noopener">下载原文件</a></div><div id="documentView"></div>',[['关闭 Esc',()=>$('dialog').close()]]);$('dialog').classList.add('document-dialog');
 const documentView=$('documentView'),documentState=$('documentState'),current=()=>requestNumber===documentReadSerial&&$('dialog').open&&documentView.isConnected;
 onDialogDismiss(()=>documentView.querySelectorAll('iframe').forEach(f=>f.remove()));
 if(html){const f=document.createElement('iframe');f.id='htmlDocument';f.title=a.title;f.setAttribute('sandbox','allow-scripts');f.src='/api/preview/'+encodeURIComponent(id);const host=document.createElement('div');host.className='web-frame-host inline-ui';host.append(f);documentView.append(host);f.onload=()=>{if(current())documentState.textContent='网页预览 · 支持页面内的样式与交互'};return}
 try{const data=await readJSONDocument(a);if(!current())return;documentState.textContent=data.invalid?'无法按 JSON 解析，保留原文供查看':'JSON · '+assetSizeLabel(a.size);documentView.dataset.readerAsset=id;renderJSONReader(documentView,data)}catch(e){if(current())documentState.textContent='无法读取：'+e.message}

};
window.addEventListener('message',e=>{if(e.data?.type==='creative-preview-close'&&e.source===$('htmlDocument')?.contentWindow&&$('dialog').open)$('dialog').close()});
// File links inside a card use the same reader as the library.
document.addEventListener('click',e=>{const a=e.target.closest('a[data-file-link]');if(!a)return;const n=board?.nodes.find(n=>n.id===a.closest('.node')?.dataset.id),file=n?.assetId?assetById(n.assetId):null;if(file&&(file.mime==='application/json'||/\.(json|html?)$/i.test(file.path))){e.preventDefault();e.stopPropagation();previewAsset(file.id)}},true);
function storyContainerLabel(node){
 const role=window.whiteboardStoryLayout?.role(node);
 return role==='part'?'Part 段落':role==='folder'?'灵感文件夹':'';
}
function bundledStoryRoot(nodes){
 if(!Array.isArray(nodes)||!nodes.some(storyContainerLabel))return null;
 const tree=whiteboardStoryLayout.ownership(nodes),roots=nodes.filter(n=>!tree.parents.has(n.id));
 return roots.length===1&&storyContainerLabel(roots[0])?roots[0]:null;
}
function libraryBundleKind(a){
 if(singleTextLibraryNote(a))return '便签';
 const nodes=a?.bundle?.nodes,root=bundledStoryRoot(nodes);
 if(root)return storyContainerLabel(root);
 if(nodes?.length===1&&nodes[0]?.type==='table')return nodes[0].documentMode===true?'长文':'表格';
 return '组合';
}
function libraryAssetKind(a){const m=a?.mime||'';return m===bundleMime?libraryBundleKind(a):m.startsWith('image/')?'图片':m.startsWith('video/')?'视频':m.startsWith('audio/')?'音频':/\.json$/i.test(a?.path||'')?'JSON':/\.html?$/i.test(a?.path||'')?'网页':m==='application/pdf'?'PDF':'文件'}
const renderBeforeTypeColors=renderAssets;renderAssets=function(){renderBeforeTypeColors();$('assetList').querySelectorAll('[data-asset]').forEach(el=>{const kind=libraryAssetKind(assetById(el.dataset.asset));el.dataset.kind=kind;const label=document.createElement('span');label.className='file-kind';label.textContent=kind;el.querySelector('div')?.prepend(label)})};

// A readable current location, with the actual navigable hierarchy kept underneath.
function clarifyLocation(navId,label){const nav=$(navId);if(!nav)return;const row=nav.parentElement;row.classList.add('clear-location');const up=row.querySelector('[id$=Up]');if(up){up.textContent='↑ 上一级';up.setAttribute('aria-label','返回上一级文件夹')}let head=row.querySelector('.location-heading');if(!head){head=document.createElement('div');head.className='location-heading';row.prepend(head)}const buttons=[...nav.querySelectorAll('button')];if(buttons[0])buttons[0].textContent=label;const current=buttons.at(-1);head.replaceChildren();const caption=document.createElement('small'),name=document.createElement('strong');caption.textContent='当前位置';name.textContent=current?.textContent||label;head.append(caption,name);const path=buttons.map(x=>x.textContent).join(' / ');head.title=path;nav.title=path;nav.setAttribute('aria-label',label+'路径');for(const b of buttons){b.title=b.textContent;b.removeAttribute('aria-current')}current?.setAttribute('aria-current','location');row.querySelector('.treeToggle')?.setAttribute('title','展开或收起完整目录');compactLocation(nav);}
// Preserve root/current context without letting deep paths crowd the file list.
let locationMenu=null,locationMenuOrigin=null,locationMenuNav=null;
function closeLocationMenu(restore=false){
 if(!locationMenu||locationMenu.hidden)return;
 const origin=locationMenuOrigin;locationMenu.hidden=true;locationMenuOrigin=null;locationMenuNav=null;
 origin?.setAttribute('aria-expanded','false');
 if(restore&&origin?.isConnected&&!origin.hidden)origin.focus({preventScroll:true});
}
function openLocationMenu(e,buttons){
 e.preventDefault();e.stopPropagation();if(locationMenu&&!locationMenu.hidden&&locationMenuOrigin===e.currentTarget){closeLocationMenu(true);return}closeLocationMenu();closeFileContext();
 if(!locationMenu){
  locationMenu=document.createElement('div');locationMenu.id='locationMenu';locationMenu.setAttribute('role','menu');locationMenu.hidden=true;document.body.append(locationMenu);
  locationMenu.addEventListener('keydown',event=>{
   if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
   const items=[...locationMenu.querySelectorAll('button')],at=items.indexOf(document.activeElement);
   const next=event.key==='Home'?0:event.key==='End'?items.length-1:(at+(event.key==='ArrowDown'?1:items.length-1))%items.length;
   event.preventDefault();event.stopPropagation();items[next]?.focus({preventScroll:true});items[next]?.scrollIntoView({block:'nearest'});
  });
  document.addEventListener('pointerdown',event=>{if(!locationMenu.contains(event.target)&&event.target!==locationMenuOrigin)closeLocationMenu()},true);
  window.addEventListener('keydown',event=>{if(locationMenu.hidden)return;if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();closeLocationMenu(true)}else if(event.key==='Tab')closeLocationMenu(true)},true);
  window.addEventListener('blur',()=>closeLocationMenu());
 }
 locationMenuOrigin=e.currentTarget;locationMenuNav=locationMenuOrigin.parentElement;locationMenuOrigin.setAttribute('aria-expanded','true');locationMenu.replaceChildren();
 locationMenu.setAttribute('aria-label','上级文件夹');
 const trail=[...locationMenuNav.querySelectorAll('button')].filter(button=>!button.classList.contains('location-overflow'));
 for(const original of buttons){
  const button=document.createElement('button');button.type='button';button.textContent=original.textContent;button.title=trail.slice(0,trail.indexOf(original)+1).map(item=>item.textContent).join(' / ');button.setAttribute('role','menuitem');
  button.onclick=()=>{const nav=original.parentElement;closeLocationMenu();original.click();if(nav.isConnected)nav.querySelector('[aria-current=location]')?.focus({preventScroll:true})};locationMenu.append(button);
 }
 locationMenu.hidden=false;
 positionLocationMenu();
 locationMenu.querySelector('button')?.focus({preventScroll:true});
}
function positionLocationMenu(){
 const anchor=locationMenuOrigin.getBoundingClientRect(),box=locationMenu.getBoundingClientRect();
 locationMenu.style.left=Math.max(8,Math.min(anchor.left,innerWidth-box.width-8))+'px';locationMenu.style.top=Math.max(8,Math.min(anchor.bottom+4,innerHeight-box.height-8))+'px';
}
function compactLocation(nav){
 if(locationMenuNav===nav&&!locationMenuOrigin?.isConnected)closeLocationMenu();
 if(!nav.clientWidth)return;
 const original=[...nav.children].filter(el=>!el.classList.contains('location-overflow-part'));
 const focused=document.activeElement,menuFocused=locationMenuNav===nav&&locationMenu?.contains(focused);
 let overflow=nav.querySelector('.location-overflow');
 const buttons=original.filter(el=>el.tagName==='BUTTON');
 // Measure an inert copy so resize notifications never hide the focused control.
 const measure=nav.cloneNode(true);measure.removeAttribute('id');measure.classList.remove('compact-path');measure.inert=true;measure.setAttribute('aria-hidden','true');
 measure.querySelectorAll('.location-overflow-part').forEach(el=>el.remove());
 [...measure.children].forEach(el=>el.hidden=false);measure.querySelector('[aria-current=location]')?.style.setProperty('flex-shrink','0');
 Object.assign(measure.style,{position:'absolute',visibility:'hidden',pointerEvents:'none',left:'0',top:'0',width:nav.clientWidth+'px'});
 nav.parentElement.append(measure);let naturalWidth;try{naturalWidth=measure.scrollWidth}finally{measure.remove()}
 const compact=buttons.length>2&&naturalWidth>nav.clientWidth+1;
 original.forEach((el,i)=>el.hidden=compact&&i>0&&i<original.length-1);nav.classList.toggle('compact-path',compact);
 if(compact){
  if(!overflow){
   const separator=()=>{const el=document.createElement('span');el.className='location-overflow-part';el.textContent='›';el.setAttribute('aria-hidden','true');return el};
   overflow=document.createElement('button');overflow.type='button';overflow.className='location-overflow location-overflow-part';overflow.textContent='⋯';overflow.setAttribute('aria-haspopup','menu');overflow.setAttribute('aria-controls','locationMenu');overflow.setAttribute('aria-expanded','false');
   buttons.at(-1).before(separator(),overflow,separator());
  }
  const ancestors=buttons.slice(1,-1);overflow.title='查看 '+ancestors.length+' 级上级文件夹';overflow.setAttribute('aria-label',overflow.title);overflow.onclick=e=>openLocationMenu(e,ancestors);
 }
 nav.querySelectorAll('.location-overflow-part').forEach(el=>el.hidden=!compact);
 if(locationMenuNav===nav){if(compact)positionLocationMenu();else closeLocationMenu()}
 if((!compact&&(focused===overflow||menuFocused))||(original.includes(focused)&&focused.hidden))buttons.at(-1)?.focus({preventScroll:true});
 original.filter(el=>el.tagName==='SPAN').forEach(el=>el.setAttribute('aria-hidden','true'));
 if(!nav._locationObserver){nav._locationObserver=new ResizeObserver(()=>compactLocation(nav));nav._locationObserver.observe(nav)}
}
const foldersBeforeLocation=renderFolders;renderFolders=function(){foldersBeforeLocation();clarifyLocation('boardCrumbs','我的白板')};
const assetsBeforeLocation=renderAssets;renderAssets=function(){assetsBeforeLocation();clarifyLocation('assetBreadcrumbs','内容库')};
function documentKind(a){if(!a)return '';return /\.html?$/i.test(a.path||'')||a.mime==='text/html'?'html':/\.json$/i.test(a.path||'')||a.mime==='application/json'?'json':''}
const attachmentBeforeInlineDocuments=attachmentMarkup;
attachmentMarkup=function(n){const a=assetById(n.assetId),kind=documentKind(a);if(!kind)return attachmentBeforeInlineDocuments(n);return '<div class="inline-document inline-ui" data-document-asset="'+esc(a.id)+'" data-document-kind="'+kind+'"></div><a class="inline-ui" data-file-link href="'+mediaURL(a.id)+'" target="_blank" rel="noopener">放大查看 · '+(kind==='html'?'网页':'JSON')+' ↗</a>'};
const readableBeforeDocuments=readableLayout;readableLayout=function(n){return readableBeforeDocuments(n).replace('class="inline-document "','class="inline-document inline-ui"')};
const fullJSONCache=new Map();
function readJSONDocument(a){if(!fullJSONCache.has(a.id)){const task=(async()=>{const r=await api(mediaURL(a.id));if(Number(r.headers.get('Content-Length'))>20*1024*1024)throw Error('文件超过20MB，请下载原文件查看');const bytes=await r.arrayBuffer();if(bytes.byteLength>20*1024*1024)throw Error('文件超过20MB，请下载原文件查看');const u=new Uint8Array(bytes);const encoding=u[0]===255&&u[1]===254?'utf-16le':u[0]===254&&u[1]===255?'utf-16be':'utf-8';const raw=new TextDecoder(encoding).decode(bytes).replace(/^\uFEFF/,'');try{return {raw,value:JSON.parse(raw)}}catch(e){return {raw,invalid:true,error:raw.trim()?e.message:'文件为空，没有 JSON 内容'}}})();fullJSONCache.set(a.id,task);task.finally(()=>fullJSONCache.delete(a.id)).catch(()=>{})}return fullJSONCache.get(a.id)}
function renderJSONReader(box,data,preferredMode){
 box.replaceChildren();box.classList.add('json-reader');const bar=document.createElement('div'),viewport=document.createElement('div'),body=document.createElement('div');bar.className='json-tools';viewport.className='inline-json-body';body.className='json-reader-content';viewport.append(body);box.append(bar,viewport);
 const modes=['内容','结构','原文'];for(const mode of modes){const button=document.createElement('button');button.type='button';button.textContent=mode;button.dataset.jsonMode=mode;button.disabled=!!data.invalid&&mode!=='原文';bar.append(button);button.onclick=()=>{bar.querySelectorAll('button[data-json-mode]').forEach(b=>b.classList.toggle('chosen',b===button));viewport.scrollTop=0;body.replaceChildren();if(mode==='原文'){if(data.invalid){const notice=document.createElement('p');notice.className='json-notice';notice.textContent=data.error||'JSON 格式有误';body.append(notice)}const pre=document.createElement('pre');pre.textContent=data.raw;body.append(pre);return}if(mode==='结构'){const root=jsonBranch('根',data.value);body.append(root);if(root.tagName==='DETAILS')root.open=true;return}jsonReadableContent(body,data.value)};}
 const initialMode=data.invalid?'原文':modes.includes(preferredMode)?preferredMode:'内容';
 bar.querySelectorAll('button')[modes.indexOf(initialMode)].click();
 const controls=document.createElement('div');controls.className='json-zoom-controls';controls.setAttribute('aria-label','JSON 阅读大小');const minus=document.createElement('button'),reset=document.createElement('button'),plus=document.createElement('button');minus.textContent='−';plus.textContent='＋';minus.title='缩小 JSON 内容';plus.title='放大 JSON 内容';reset.title='恢复 JSON 至100%';for(const b of [minus,reset,plus])b.type='button';controls.append(minus,reset,plus);bar.append(controls);
 const context=contentContext(box),node=context?.readOnly?null:context?.node;let scale=Number(context?.node.documentZoom)||1;
 const apply=(value,save=true)=>{const previous=scale;scale=Math.max(.25,Math.min(5,value));const top=viewport.scrollTop,left=viewport.scrollLeft;body.style.zoom=String(scale);reset.textContent=Math.round(scale*100)+'%';minus.disabled=scale<=.25;plus.disabled=scale>=5;viewport.scrollTop=top*scale/previous;viewport.scrollLeft=left*scale/previous;if(save&&node&&Math.abs((node.documentZoom||1)-scale)>.0001){node.documentZoom=scale;change()}};
 minus.onclick=()=>apply(scale/1.15);plus.onclick=()=>apply(scale*1.15);reset.onclick=()=>apply(1);box._setJSONZoom=apply;apply(scale,false);
} 
function jsonReadableContent(body,value){
 const labels={title:'标题',name:'名称',file:'文件',mp4:'MP4 文件',description:'说明',status:'状态',url:'资源链接',page:'来源页面',license:'使用说明',context:'原始上下文',bytes:'文件字节数',metadata:'文件信息'};
 function fields(host,obj){if(obj===null||typeof obj!=='object'){const p=document.createElement('p');p.textContent=typeof obj==='string'?obj:JSON.stringify(obj);host.append(p);return}for(const [key,val] of Object.entries(obj)){if(val!==null&&typeof val==='object'){host.append(jsonBranch(labels[key]||key,val));continue}const row=document.createElement('div');row.className='json-readable-field';const label=document.createElement('b');label.textContent=labels[key]?labels[key]+' · '+key:key;const text=document.createElement('div');if(typeof val==='string'&&/^https?:\/\/[^\s]+$/i.test(val)){const a=document.createElement('a');a.href=val;a.target='_blank';a.rel='noopener noreferrer';a.textContent=val;text.append(a)}else text.textContent=typeof val==='string'?val:JSON.stringify(val);row.append(label,text);host.append(row)}}
 if(!Array.isArray(value)){fields(body,value);if(value&&typeof value==='object'&&!Object.keys(value).length)body.textContent='空对象：没有字段';return}
 const count=document.createElement('p');count.className='json-notice';count.textContent='共 '+value.length+' 条记录';body.append(count);let offset=0;const more=document.createElement('button');more.textContent='继续显示后面的记录';more.type='button';const add=()=>{more.remove();for(const entry of value.slice(offset,offset+20)){const section=document.createElement('section');section.className='json-readable-record';const title=document.createElement('h4');title.textContent=(offset+1)+'. '+(entry&&typeof entry==='object'?[entry.title,entry.name,entry.file,entry.mp4].find(v=>typeof v==='string'&&v)||'记录':'记录');section.append(title);fields(section,entry);body.append(section);offset++}if(offset<value.length)body.append(more)};more.onclick=add;add();
}

function jsonBranch(key,value){if(value===null||typeof value!=='object'){const line=document.createElement('div');line.className='json-leaf';const name=document.createElement('b'),val=document.createElement('span');name.textContent=key+': ';val.textContent=JSON.stringify(value);line.append(name,val);return line}const details=document.createElement('details'),summary=document.createElement('summary'),children=document.createElement('div'),keys=Object.keys(value);summary.textContent=key+' '+(Array.isArray(value)?'['+keys.length+' 项]':'{'+keys.length+' 个字段}');details.append(summary,children);let loaded=false,index=0;const more=document.createElement('button');more.textContent='继续显示100项';const chunk=()=>{more.remove();keys.slice(index,index+100).forEach(k=>children.append(jsonBranch(k,value[k])));index+=100;if(index<keys.length)children.append(more)};more.onclick=chunk;details.ontoggle=()=>{if(details.open&&!loaded){loaded=true;chunk()}};return details}
function mountInlineDocuments(){document.querySelectorAll('.inline-document').forEach(async box=>{if(box.dataset.mounted)return;box.dataset.mounted='true';box.classList.add('inline-ui');const a=assetById(box.dataset.documentAsset);if(!a)return;if(box.dataset.documentKind==='html'){const frame=document.createElement('iframe');frame.loading='lazy';frame.title=a.title;frame.setAttribute('sandbox','allow-scripts');frame.src='/api/preview/'+encodeURIComponent(a.id);const host=document.createElement('div');host.className='web-frame-host inline-ui';host.append(frame);box.append(host);return}box.textContent='正在读取 JSON…';try{const data=await readJSONDocument(a);if(!box.isConnected)return;renderJSONReader(box,data)}catch(e){box.textContent='无法读取：'+e.message}})}

const drawBeforeInlineDocuments=drawNodes;drawNodes=function(){drawBeforeInlineDocuments();mountInlineDocuments()};
window.addEventListener('message',e=>{if(e.data?.type!=='creative-preview-close')return;for(const f of document.querySelectorAll('.inline-document iframe'))if(e.source===f.contentWindow){f.blur();canvas.tabIndex=-1;canvas.focus();break}});
clarifyLocation('boardCrumbs','我的白板');clarifyLocation('assetBreadcrumbs','内容库');if(board)drawNodes();

// Web documents have their own scale; their wheel events must never zoom the app.
function setWebDocumentZoom(frame,scale){frame.contentWindow?.postMessage({type:'creative-document-pan-enabled',enabled:!!frame.closest('.node')},'*');frame.contentWindow?.postMessage({type:'creative-set-document-zoom',scale},'*')}
function enableWebDocumentControls(frame,enabled){(frame.closest('.web-frame-host')||frame).previousElementSibling?.querySelectorAll('button').forEach(button=>button.disabled=!enabled)}
function setupWebDocumentControls(){document.querySelectorAll('.inline-document iframe,#htmlDocument').forEach(frame=>{if(frame.dataset.zoomControls)return;frame.dataset.zoomControls='true';const bar=document.createElement('div');bar.className='web-zoom-controls inline-ui';const label=document.createElement('span');label.textContent='网页';const minus=document.createElement('button'),reset=document.createElement('button'),plus=document.createElement('button');minus.textContent='−';plus.textContent='＋';reset.textContent='100%';reset.className='web-zoom-value';minus.title='缩小网页';plus.title='放大网页';reset.title='恢复网页至100%';bar.title='滚轮滚动网页；Ctrl + 滚轮缩放白板；右侧按钮调整网页大小';for(const b of [minus,reset,plus])b.disabled=true;bar.append(label,minus,reset,plus);(frame.closest('.web-frame-host')||frame).before(bar);minus.onclick=()=>setWebDocumentZoom(frame,(Number(frame.dataset.webZoom)||1)/1.15);plus.onclick=()=>setWebDocumentZoom(frame,(Number(frame.dataset.webZoom)||1)*1.15);reset.onclick=()=>setWebDocumentZoom(frame,1);const context=contentContext(frame),n=context?.node;setWebDocumentZoom(frame,n?.documentZoom||1)})}
window.addEventListener('message',e=>{if(!['creative-document-ready','creative-document-zoom'].includes(e.data?.type))return;const frame=[...document.querySelectorAll('.inline-document iframe,#htmlDocument')].find(f=>f.contentWindow===e.source);if(!frame)return;setupWebDocumentControls();const context=contentContext(frame),n=context?.node;if(e.data.type==='creative-document-ready'){frame.dataset.zoomReady='true';setWebDocumentZoom(frame,n?.documentZoom||1);return}const scale=Number(e.data.scale);if(!Number.isFinite(scale)||scale<.25||scale>5)return;frame.dataset.webZoom=scale;(frame.closest('.web-frame-host')||frame).previousElementSibling?.querySelector('.web-zoom-value')?.replaceChildren(document.createTextNode(Math.round(scale*100)+'%'));if(n&&!context?.readOnly&&Math.abs((n.documentZoom||1)-scale)>.0001){n.documentZoom=scale;change()}});
const mountBeforeWebZoom=mountInlineDocuments;mountInlineDocuments=function(){mountBeforeWebZoom();setupWebDocumentControls()};
const previewBeforeWebZoom=previewAsset;previewAsset=async function(id){await previewBeforeWebZoom(id);setupWebDocumentControls()};

// Each navigation must prove that its new document has the wheel guard installed.
function webNavigationStatus(frame,message){const view=$('documentView');if(frame.isConnected&&view?.contains(frame)&&$('documentState'))$('documentState').textContent=message}
function protectWebNavigation(frame){
 if(frame.dataset.navigationGuard)return;
 frame.dataset.navigationGuard='true';
 let host=frame.closest('.web-frame-host');
 if(!host){host=document.createElement('div');host.className='web-frame-host inline-ui';frame.before(host);host.append(frame)}
 const cover=document.createElement('div');cover.className='web-navigation-cover inline-ui';
 cover.innerHTML='<p role="status">正在载入网页…</p><button type="button">返回原网页</button>';
 host.append(cover);frame._navigationCover=cover;
 // An early handshake does not complete the final load-time protection probe.
 const probe=loaded=>{
  frame._navigationLoaded=!!loaded;frame._zoomProof=null;frame.inert=true;
  enableWebDocumentControls(frame,false);
  if(document.activeElement===frame){frame.blur();canvas.focus()}
  cover.hidden=false;cover.querySelector('p').textContent='正在载入网页…';
  webNavigationStatus(frame,'正在载入网页…');
  frame._zoomNonce=crypto.randomUUID();
  frame.contentWindow?.postMessage({type:'creative-document-probe',nonce:frame._zoomNonce},'*');
  clearTimeout(frame._navigationTimer);
  frame._navigationTimer=setTimeout(()=>{
   if(cover.hidden)return;
   const waiting=!frame._navigationLoaded;
   cover.querySelector('p').textContent=waiting?'网页还在载入，可以稍等或返回原网页。':'这个网页无法在白板里显示。请返回原网页继续查看。';
   webNavigationStatus(frame,waiting?'网页还在载入…':'网页未能显示');
  },1600);
 };
 frame._probeNavigation=probe;
 cover.querySelector('button').onclick=()=>{probe(false);frame.src=frame.getAttribute('src')};
 frame.addEventListener('load',()=>probe(true));probe(false);
}
const setupBeforeNavigationGuard=setupWebDocumentControls;setupWebDocumentControls=function(){setupBeforeNavigationGuard();document.querySelectorAll('.inline-document iframe,#htmlDocument').forEach(protectWebNavigation)};
window.addEventListener('message',e=>{
 if(!['creative-document-leaving','creative-document-protected','creative-document-ready'].includes(e.data?.type))return;
 const frame=[...document.querySelectorAll('.inline-document iframe,#htmlDocument')].find(f=>f.contentWindow===e.source);
 if(!frame)return;
 setupWebDocumentControls();const cover=frame._navigationCover;
 if(e.data.type==='creative-document-leaving'){
  frame.inert=true;frame.blur();enableWebDocumentControls(frame,false);
  cover.hidden=false;cover.querySelector('p').textContent='正在跳转…';webNavigationStatus(frame,'正在跳转…');
  frame._zoomNonce=null;frame._zoomProof=null;frame._navigationLoaded=false;clearTimeout(frame._navigationTimer);return;
 }
 if(e.data.type==='creative-document-ready'){
  if(!frame._zoomNonce)frame._probeNavigation(false);
  frame.contentWindow.postMessage({type:'creative-document-probe',nonce:frame._zoomNonce},'*');return;
 }
 if(frame._zoomNonce&&e.data.nonce===frame._zoomNonce){
  frame._zoomProof=e.data.nonce;
  if(frame._navigationLoaded){
   frame.inert=false;cover.hidden=true;enableWebDocumentControls(frame,true);
   webNavigationStatus(frame,'网页预览 · 支持页面内的样式与交互');clearTimeout(frame._navigationTimer);
  }
 }
});

// Screen coordinates keep dragging steady even while the iframe moves with the board.
// A preview may cancel an unfinished research copy, never write clipboard data.
window.addEventListener('message',e=>{
 const data=e.data;if(data?.type!=='creative-document-copy'||e.origin!=='null')return;
 if(!['copy','cut'].includes(data.operation)||Object.keys(data).some(key=>!['type','nonce','operation'].includes(key)))return;
 const frame=[...document.querySelectorAll('.inline-document iframe,#htmlDocument')].find(f=>f.contentWindow===e.source);
 if(!frame||document.activeElement!==frame||frame.inert||!frame._navigationCover?.hidden||!frame._zoomNonce||data.nonce!==frame._zoomNonce||frame._zoomProof!==data.nonce)return;
 window.whiteboardClipboardCoordinator?.markNativeCopy?.();
 window.whiteboardLibraryClipboard?.cancel({silent:true});
});

let documentPan=null;
function finishDocumentPan(){if(!documentPan)return;const changed=documentPan.changed;documentPan=null;canvas.classList.remove('document-panning');if(changed)change(true)}
window.addEventListener('message',e=>{if(e.data?.type!=='creative-document-pan')return;const frame=[...document.querySelectorAll('.inline-document iframe')].find(f=>f.contentWindow===e.source);if(!frame||!board||$('dialog').open)return;const d=e.data;if(d.phase==='end'){if(documentPan?.frame===frame){const g=documentPan;if(d.finalPosition&&g.boardId===boardId&&Number.isFinite(d.x)&&Number.isFinite(d.y)){board.view.x=g.start.x+d.x-g.x;board.view.y=g.start.y+d.y-g.y;g.changed=true;moveView()}finishDocumentPan()}return}if(!Number.isFinite(d.x)||!Number.isFinite(d.y))return;if(d.phase==='start'){finishDocumentPan();closeFileContext();documentPan={frame,boardId,x:d.x,y:d.y,start:{x:view().x,y:view().y},changed:false};canvas.classList.add('document-panning')}else if(d.phase==='move'&&documentPan?.frame===frame){const g=documentPan;if(g.boardId!==boardId){finishDocumentPan();return}board.view.x=g.start.x+d.x-g.x;board.view.y=g.start.y+d.y-g.y;g.changed=true;moveView()}});
window.addEventListener('blur',finishDocumentPan);window.addEventListener('pointerup',finishDocumentPan,true);window.addEventListener('pointercancel',finishDocumentPan,true);

// A wheel over an embedded page uses the same screen anchor as the board.
window.addEventListener('message',e=>{if(e.data?.type!=='creative-document-board-wheel'||!board||$('dialog').open)return;const frame=[...document.querySelectorAll('.inline-document iframe')].find(f=>f.contentWindow===e.source);if(!frame||!frame._navigationCover?.hidden)return;const d=e.data;if(![d.x,d.y,d.width,d.height,d.delta].every(Number.isFinite)||d.width<=0||d.height<=0)return;const r=frame.getBoundingClientRect(),x=r.left+d.x*r.width/d.width,y=r.top+d.y*r.height/d.height;zoom(Math.exp(-Math.max(-200,Math.min(200,d.delta))*.004*(window.whiteboardNavigation?.read().zoomSpeed||1)),x,y)});
window.addEventListener('message',e=>{if(e.data?.type!=='creative-document-active'||!board||loading||$('dialog').open)return;const frame=[...document.querySelectorAll('.inline-document iframe')].find(f=>f.contentWindow===e.source);if(frame&&document.activeElement===frame&&frame._navigationCover?.hidden&&frame.getBoundingClientRect().width)document.dispatchEvent(new Event('creative-document-active'))});

// Create and maintain library contents without staging them on a board first.
function libraryFolderOptions(value){return '<option value="">内容库根目录</option>'+allAssetFolders().map(f=>'<option value="'+esc(f)+'" '+(f===value?'selected':'')+'>'+esc(f)+'</option>').join('')}
function writeLibraryContent(id=null,kind='note',returnToPreview=null){return window.whiteboardLibraryEditing.editContent(id,kind,returnToPreview)}
const editLibraryFileInfo=editAsset;editAsset=function(id){return assetById(id)?.mime===bundleMime?writeLibraryContent(id):editLibraryFileInfo(id)};
const newLibraryButton=document.createElement('button');newLibraryButton.id='libraryCreate';newLibraryButton.textContent='写便签';newLibraryButton.onclick=()=>writeLibraryContent();$('assetFolderNew').before(newLibraryButton);
const newLibraryTableButton=document.createElement('button');newLibraryTableButton.id='libraryCreateTable';newLibraryTableButton.textContent='写表格';newLibraryTableButton.onclick=()=>writeLibraryContent(null,'table');newLibraryButton.after(newLibraryTableButton);
const libraryGuide=document.createElement('details');libraryGuide.className='library-guide';libraryGuide.innerHTML='<summary>从哪里开始？</summary><p><b>积累内容：</b>点“写便签”记下想法；导入文件，或在白板上选中内容后收进库。</p><p><b>整理和修改：</b>文件夹负责分类。选中一项按 F2，可编辑库中的文字；拖到文件夹可移动位置。</p><p><b>用于创作：</b>从库拖到白板会得到副本。白板上的改动不会自动覆盖库中版本。</p>';$('assetPane').querySelector('.explorer-location').after(libraryGuide);
// A successful save is a result in the current creation, not a request to navigate.
function showCollectedResource(id,resultText='已保存到内容库',resultLabel='查看刚保存到内容库的资源',canReveal=()=>true){
 const sourceBoard=boardId;toast(resultText);
 const notice=$('toast'),message=document.createElement('span'),button=document.createElement('button');message.textContent=resultText;button.type='button';button.className='collection-result';button.textContent='查看';button.setAttribute('aria-label',resultLabel);notice.replaceChildren(message,button);
 const owns=()=>boardId===sourceBoard&&!notice.hidden&&notice.contains(button)&&!document.hidden&&canReveal();
 button.onclick=()=>{if(!owns()||$('dialog').open||!button.getClientRects().length)return;notice.hidden=true;revealLibraryItem(id,canReveal).catch(error=>toast(error.message))};
 clearTimeout(toast.t);toast.t=setTimeout(()=>{notice.hidden=true},8000);
 // Refresh an already loaded list without opening it or changing its query/selection.
 const existing=parent!==window?parent.whiteboardWorkspace?.explorer?.():null;
 existing?.refresh?.().catch(()=>{if(owns())message.textContent='已保存到库，列表待刷新'});
}
// Inspect the same frozen selection used by collection; unopened review does no rendering.
function mountCollectContentsReview(bundle){
 if(bundle.nodes.length<2)return;
 const body=$('dialogBody'),details=document.createElement('details'),summary=document.createElement('summary');
 details.className='collect-content-review';summary.textContent='查看这次收录的内容 · '+bundle.nodes.length+' 块 · '+bundle.edges.length+' 条内部连线';details.append(summary);
 let built=false;
 details.addEventListener('toggle',()=>{
  if(!details.isConnected||!details.open||built)return;built=true;
  const list=document.createElement('ol'),array=value=>Array.isArray(value)?value:[],short=value=>Array.from(String(value??'')).slice(0,160).join('');
  for(const node of bundle.nodes){
   const row=document.createElement('li'),heading=document.createElement('strong'),kind=document.createElement('small'),text=document.createElement('p');
   heading.textContent=node.title||'未命名内容';kind.textContent=storyContainerLabel(node)||(node.type==='table'?(node.documentMode?'长文':'表格'):node.type==='note'?'便签':'内容');text.textContent=short(node.body);row.append(kind,heading);if(text.textContent)row.append(text);
   if(node.type==='table'){const table=document.createElement('p');table.textContent=short(array(node.columns).slice(0,4).join(' · ')+' / '+array(node.rows).slice(0,2).map(r=>array(r).slice(0,4).join(' · ')).join(' / '));row.append(table)}
   const images=array(node.images);if(images.length){const labels=document.createElement('p');labels.textContent='图片：'+images.slice(0,4).map(i=>short(i?.name||'附带图片')).join('、')+(images.length>4?' 等 '+images.length+' 张':'');row.append(labels)}
   list.append(row);
  }
  const limit=document.createElement('p');limit.className='collect-review-limit';limit.textContent='这里只显示标题和部分摘要，完整内容照常收录。';details.append(list,limit);
 });
 body.querySelector('p').after(details);
}
askCollectSelection=function(){
 const bundle=selectionBundle();if(!bundle.nodes.length)return toast('先选择白板上的内容');
 const source=board,sourceId=boardId,name=bundle.nodes.length===1?bundle.nodes[0].title||'未命名内容':bundledStoryRoot(bundle.nodes)?.title||'内容组合';
 let nameField,destination,saveButton,target,busy=false;
 const active=()=>board===source&&boardId===sourceId&&!loading&&!blocked&&$('dialog').open&&nameField?.isConnected&&$('dialogBody').contains(nameField);
 showDialog('<h2>把选中内容收进库</h2><p>收录 '+bundle.nodes.length+' 块内容。原白板上的内容会保留。</p><label>内容名称<input id="collectName" value="'+esc(name)+'"></label><label>存放位置<select id="collectDestination">'+libraryFolderOptions(assetFolder)+'</select></label>',[['取消',()=>$('dialog').close()],['收进内容库',async()=>{
  if(busy||!active())return;if(!nameField.value.trim())return toast('请填写内容名称');
  busy=true;saveButton.disabled=true;let frozen=[];
  try{
   if(!await persist()||!active())return;
   await loadAssets();if(!active())return;
   const name=nameField.value.trim();if(!name)return toast('请填写内容名称');
   const folder=libraryFolderLocation(target),missing=!!(target.id||target.path)&&!folder;
   if(missing)return toast('原存放文件夹已移除，请重新选择位置。');
   const next=clone(assetIndex),id=uid();next.assets.push({id,title:name,path:'',folder,mime:bundleMime,size:0,notes:'',tags:[],bundle,source:{boardId:sourceId,nodeIds:bundle.nodes.map(n=>n.id)},updated:Date.now()});
   // The fresh read allows editing or cancelling. The final write is one submission.
   frozen=[...$('dialog').querySelectorAll('input,textarea,select,button')].filter(el=>!el.disabled);for(const el of frozen)el.disabled=true;
   if(await saveAssets(next)&&active()){$('dialog').close();showCollectedResource(id)}
  }catch(error){if(active())toast(error.message)}
  finally{busy=false;for(const el of frozen)if(el.isConnected)el.disabled=false;if(saveButton.isConnected)saveButton.disabled=false}
 }]]);
 mountCollectContentsReview(bundle);
 nameField=$('collectName');destination=$('collectDestination');saveButton=$('dialogActions').lastElementChild;target=libraryFolderTarget(destination.value);
 destination.addEventListener('change',()=>{target=libraryFolderTarget(destination.value)});
};
const collectDock=document.createElement('button');collectDock.id='collectToLibrary';collectDock.textContent='收进库';collectDock.title='收录选中的内容 · Ctrl+Shift+L';collectDock.onclick=askCollectSelection;$('creationDock').append(collectDock);
function syncCollectButton(){collectDock.hidden=!selected.size}const beforeCollectSelectionUI=refreshSelectionUI;refreshSelectionUI=function(){beforeCollectSelectionUI();syncCollectButton()};const beforeCollectDraw=drawNodes;drawNodes=function(){beforeCollectDraw();syncCollectButton()};syncCollectButton();
function libraryPreviewEditScope(){
 try{const inner=window.whiteboardHosted||null,outer=parent===window?inner:parent.whiteboardHosted||null,tab=parent===window?null:parent.current?.();if(parent!==window&&typeof parent.current!=='function')return null;return {inner,outer,key:JSON.stringify([inner?.account?.id,inner?.workspace,inner?.base,outer?.account?.id,outer?.workspace,outer?.base,boardId,tab?.id,tab?.boardId])}}catch{return null}
}
function editFromLibraryPreview(id,preview){
 if(!$('dialog').open||!preview?.isConnected||$('pieceList')!==preview)return;
 const scope=libraryPreviewEditScope(),remembered=libraryPreviewContinuations.get(preview)?.capture();
 const current=()=>{
  const now=libraryPreviewEditScope();
  return !!scope&&!!now&&now.inner===scope.inner&&now.outer===scope.outer&&now.key===scope.key&&!document.hidden&&(!frameElement||!!frameElement.getClientRects().length)&&[now.inner,now.outer].every(host=>!host||!host.paused&&host.role!=='viewer'&&host.account?.id!=null&&host.workspace!=null&&host.base!=null);
 };
 if(!current())return toast('所属账号、工作区或编辑位置尚未确认。原预览保留，请回到原位置再编辑。');
 const returnToPreview={current,open:form=>{
  const asset=assetById(id);if(!current()||!$('dialog').open||!form?.isConnected||!$('dialogBody').contains(form)||asset?.archived||asset?.mime!==bundleMime||!asset.bundle?.nodes?.length)return false;
  const pending=previewAsset(id),returned=$('pieceList'),owns=()=>current()&&$('dialog').open&&returned?.isConnected&&$('pieceList')===returned;
  const opened=!!returned&&returned!==preview&&!form.isConnected;
  Promise.resolve(pending).then(()=>{
   if(!opened||!owns())return;
   libraryPreviewContinuations.get(returned)?.restore(remembered,current);
   returned.focus({preventScroll:true});
  }).catch(error=>{if(owns())toast(error.message||'预览暂未完整打开，请返回内容库重新选择。')});
  return opened;
 }};
 writeLibraryContent(id,'note',returnToPreview);
}
const previewBeforeLibraryEdit=previewAsset;previewAsset=async function(id){await previewBeforeLibraryEdit(id);if(assetById(id)?.mime===bundleMime&&$('dialog').open){const button=document.createElement('button');button.textContent='编辑库中内容';button.onclick=()=>writeLibraryContent(id);const menu=$('dialogBody').querySelector('.reuse-source-actions');if(menu){const preview=$('pieceList');button.textContent='编辑原件';button.onclick=()=>editFromLibraryPreview(id,preview);menu.append(button)}else $('dialogActions').prepend(button)}};
$('assetPane').querySelector('.manager-hint').textContent='新建或导入来积累内容 · F2 编辑 · 拖到白板使用副本';
window.addEventListener('blur',()=>{document.body.classList.remove('canvas-gesture');if(gesture)endGesture({clientX:0,clientY:0},true)});
document.addEventListener('selectstart',e=>{if(document.body.classList.contains('canvas-gesture'))e.preventDefault()},true);

// Folder browser shared by creation and collection; values remain normal library paths.
function mountLibraryDestination(id){const select=$(id);if(!select||select.dataset.browserReady)return;select.dataset.browserReady='true';let current=select.value;const label=select.closest('label'),host=document.createElement('section');host.className='destination-picker';host.innerHTML='<span class="destination-label">存放位置</span><button type="button" class="destination-toggle" aria-expanded="false"><span class="destination-icon">'+explorerIcon('folder')+'</span><span class="destination-current"></span><span class="destination-change">更改…</span></button><div class="destination-browser" hidden><nav class="destination-crumbs" aria-label="存放位置路径"></nav><div class="destination-tools"><button type="button" class="destination-up">↑ 上一级</button><input class="destination-search" placeholder="搜索所有文件夹" aria-label="搜索存放文件夹"><button type="button" class="destination-new">新建文件夹</button></div><form class="destination-create" hidden><input aria-label="新文件夹名称" placeholder="文件夹名称" maxlength="120"><button type="submit">创建并进入</button><button type="button" class="destination-cancel">取消</button><p role="status"></p></form><div class="destination-list" role="group" aria-label="文件夹列表"></div><div class="destination-footer"><span></span><button type="button" class="destination-done">用这个位置</button></div></div>';
 label.replaceWith(host);select.hidden=true;host.append(select);const toggle=host.querySelector('.destination-toggle'),panel=host.querySelector('.destination-browser'),search=host.querySelector('.destination-search'),list=host.querySelector('.destination-list'),create=host.querySelector('.destination-create');
 const pathLabel=()=>current?'内容库 / '+current.split('/').join(' / '):'内容库根目录';
 const sync=()=>{if(![...select.options].some(o=>o.value===current))select.add(new Option(current||'内容库根目录',current));if(select.value!==current){select.value=current;select.dispatchEvent(new Event('change',{bubbles:true}))}host.querySelector('.destination-current').textContent=pathLabel();host.querySelector('.destination-current').title=pathLabel();host.querySelector('.destination-footer span').textContent='将保存到：'+pathLabel()};
 const navigate=path=>{current=path;search.value='';create.hidden=true;draw()};
 const draw=()=>{sync();const crumbs=host.querySelector('.destination-crumbs');crumbs.replaceChildren();const addCrumb=(name,path)=>{const b=document.createElement('button');b.type='button';b.textContent=name;b.title=path||'内容库根目录';b.onclick=()=>navigate(path);crumbs.append(b)};addCrumb('内容库','');let acc='';for(const segment of current.split('/').filter(Boolean)){acc=acc?acc+'/'+segment:segment;crumbs.append(document.createTextNode(' › '));addCrumb(segment,acc)}host.querySelector('.destination-up').disabled=!current;const q=search.value.trim().toLowerCase(),allFolders=allAssetFolders().sort((a,b)=>a.localeCompare(b,'zh-CN')),childCounts=new Map();if(!q)for(const folder of allFolders){const at=folder.lastIndexOf('/'),parent=at<0?'':folder.slice(0,at);childCounts.set(parent,(childCounts.get(parent)||0)+1)}const folders=allFolders.filter(f=>q?f.toLowerCase().includes(q):(f.includes('/')?f.slice(0,f.lastIndexOf('/')):'')===current);list.replaceChildren();if(!folders.length){const empty=document.createElement('p');empty.className='destination-empty';empty.textContent=q?'没有找到文件夹。可以换个词，或在当前位置新建。':'这里没有子文件夹。可以直接存放在这里，也可以新建文件夹。';list.append(empty)}for(const path of folders){const row=document.createElement('button');row.type='button';row.className='destination-folder';const icon=document.createElement('span'),text=document.createElement('span'),name=document.createElement('strong'),detail=document.createElement('small'),arrow=document.createElement('span');icon.className='destination-icon';icon.innerHTML=explorerIcon('folder');name.textContent=path.split('/').at(-1);detail.textContent=q?'内容库 / '+path:(childCounts.get(path)||0)+' 个子文件夹';text.append(name,detail);arrow.textContent='›';row.append(icon,text,arrow);row.title='进入 '+path;row.onclick=()=>navigate(path);list.append(row)}};
 select.addEventListener('change',()=>{if(current!==select.value){current=select.value;search.value='';create.hidden=true;draw()}});
 toggle.onclick=()=>{panel.hidden=!panel.hidden;toggle.setAttribute('aria-expanded',String(!panel.hidden));if(!panel.hidden)draw()};host.querySelector('.destination-up').onclick=()=>navigate(current.includes('/')?current.slice(0,current.lastIndexOf('/')):'');search.oninput=draw;host.querySelector('.destination-done').onclick=()=>{panel.hidden=true;toggle.setAttribute('aria-expanded','false');toggle.focus()};host.querySelector('.destination-new').onclick=()=>{create.hidden=false;create.querySelector('input').value='';create.querySelector('p').textContent='';create.querySelector('input').focus()};host.querySelector('.destination-cancel').onclick=()=>create.hidden=true;
 const catalogScope=()=>{try{const inner=window.whiteboardHosted||null,outer=parent===window?inner:parent.whiteboardHosted||null;return {inner,outer,key:JSON.stringify([inner?.account?.id,inner?.workspace,inner?.base,outer?.account?.id,outer?.workspace,outer?.base])}}catch{return null}};
 const ownerScope=catalogScope(),formActive=()=>host.isConnected&&create.isConnected&&$('dialog').open&&$('dialogBody').contains(host),owns=()=>{
  const scope=catalogScope();
  return formActive()&&!!ownerScope&&!!scope&&scope.inner===ownerScope.inner&&scope.outer===ownerScope.outer&&scope.key===ownerScope.key&&!document.hidden&&(!frameElement||!!frameElement.getClientRects().length)&&[scope.inner,scope.outer].every(value=>!value||!value.paused&&value.role!=='viewer'&&value.account?.id!=null&&value.workspace!=null&&value.base!=null);
 };
 create.onsubmit=async e=>{
  e.preventDefault();const input=create.querySelector('input'),name=input.value.trim(),status=create.querySelector('p'),submit=create.querySelector('[type=submit]');
  if(submit.disabled||create.hidden)return;
  if(!owns()){status.textContent='所属位置尚未确认，请回到原位置再创建。输入仍保留。';return}
  if(!name||/[\\/]/.test(name)||name==='.'||name==='..'){status.textContent='请填写名称，不要包含斜杠。';return}
  const target=libraryFolderTarget(current),frozen=[...host.querySelectorAll('button,input,select')].filter(control=>!control.disabled);for(const control of frozen)control.disabled=true;status.textContent='';
  try{
   await loadAssets({redraw:false});if(!formActive()||create.hidden)return;if(!owns()){status.textContent='所属位置已有变化，请回到原位置再创建。输入仍保留。';return}
   const parent=libraryFolderLocation(target);if((target.path||target.id)&&!parent){status.textContent='原存放位置已移除，请重新选择。输入仍保留。';return}
   const path=(parent?parent+'/':'')+name;if(allAssetFolders().includes(path)){current=parent;draw();status.textContent='这里已有同名文件夹，可以从列表进入。输入仍保留。';return}
   const next=clone(assetIndex);next.folders.push(path);
   if(await saveAssets(next)){if(owns()&&!create.hidden)navigate(path)}else if(owns())status.textContent='未能创建，输入仍保留。请重试。';
  }catch(error){if(owns())status.textContent='暂时未能读取目录：'+error.message+'。输入仍保留，请重试。'}
  finally{for(const control of frozen)if(control.isConnected)control.disabled=false}
 };
 host.addEventListener('keydown',e=>{if(e.altKey&&e.key==='ArrowUp'){e.preventDefault();e.stopPropagation();host.querySelector('.destination-up').click()}});draw()
}
const writeBeforeFolderBrowser=writeLibraryContent;writeLibraryContent=function(id=null,kind='note',returnToPreview=null){writeBeforeFolderBrowser(id,kind,returnToPreview);mountLibraryDestination('libraryDestination')};
const collectBeforeFolderBrowser=askCollectSelection;askCollectSelection=function(){collectBeforeFolderBrowser();mountLibraryDestination('collectDestination')};
collectDock.onclick=()=>askCollectSelection();

// Anchors follow visible card bounds; new links preserve explicitly chosen ports.
const connectorSides=['top','right','bottom','left'];
const connectorVectors={top:{x:0,y:-1},right:{x:1,y:0},bottom:{x:0,y:1},left:{x:-1,y:0}};
function eventWithTarget(event,target){return new Proxy(event,{get(original,key){if(key==='target')return target;const value=Reflect.get(original,key,original);return typeof value==='function'?value.bind(original):value}})}
let connectorReadPass=null;
function withConnectorGeometry(fn){if(connectorReadPass)return fn();connectorReadPass={elements:new Map([...$('nodes').children].map(el=>[el.dataset.id,el])),bounds:new Map()};try{return fn()}finally{connectorReadPass=null}}
function connectorBounds(n){if(connectorReadPass?.bounds.has(n.id))return connectorReadPass.bounds.get(n.id);const el=connectorReadPass?connectorReadPass.elements.get(n.id):[...$('nodes').children].find(e=>e.dataset.id===n.id),bounds={x:n.x,y:n.y,w:el?.offsetWidth||n.w,h:el?.offsetHeight||n.h};connectorReadPass?.bounds.set(n.id,bounds);return bounds}
anchor=function(n,side){const b=connectorBounds(n);return side==='left'?{x:b.x,y:b.y+b.h/2}:side==='top'?{x:b.x+b.w/2,y:b.y}:side==='bottom'?{x:b.x+b.w/2,y:b.y+b.h}:{x:b.x+b.w,y:b.y+b.h/2}};
function naturalConnectorSides(a,b,from=null,to=null){
 let best=null,targets;
 for(const sa of from?[from]:connectorSides){
  const p=anchor(a,sa);
  targets??=(to?[to]:connectorSides).map(side=>({side,point:anchor(b,side)}));
  for(const {side:sb,point:q} of targets){
   const dx=q.x-p.x,dy=q.y-p.y,len=Math.hypot(dx,dy),va=connectorVectors[sa],vb=connectorVectors[sb];
   const penalty=Math.max(0,-dx*va.x-dy*va.y)+Math.max(0,dx*vb.x+dy*vb.y),score=len+penalty*2;
   if(!best||score<best.score)best={from:sa,to:sb,score,p,q};
  }
 }
 return best;
}
// Clip the segment against both slabs of the padded card rectangle.
function wireHitsBox(p,q,box){
 let near=0,far=1;
 for(const [start,delta,low,high] of [[p.x,q.x-p.x,box.x-4,box.x+box.w+4],
  [p.y,q.y-p.y,box.y-4,box.y+box.inkHeight+4]]){
  if(!delta){if(start<low||start>high)return false;continue}
  const a=(low-start)/delta,b=(high-start)/delta;
  near=Math.max(near,Math.min(a,b));far=Math.min(far,Math.max(a,b));
  if(near>far)return false;
 }
 return true;
}
function wireConflict(p,q,line){
 const a=line[0],b=line[1],dx=q.x-p.x,dy=q.y-p.y,ex=b.x-a.x,ey=b.y-a.y;
 const length=Math.hypot(dx,dy),other=Math.hypot(ex,ey);
 if(!length||!other)return 0;
 const det=dx*ey-dy*ex,ox=a.x-p.x,oy=a.y-p.y;
 if(Math.abs(det)<.035*length*other){
  if(Math.abs(ox*dy-oy*dx)>7*length)return 0;
  const u=(ox*dx+oy*dy)/length,v=u+(ex*dx+ey*dy)/length;
  const shared=Math.min(length,Math.max(u,v))-Math.max(0,Math.min(u,v));
  return Math.max(0,shared-8)*7;
 }
 const t=(ox*ey-oy*ex)/det,s=(ox*dy-oy*dx)/det;
 return t>0&&t<1&&s>0&&s<1?80:0;
}
function connectorWire({p,q,from,to},boxes=[],sourceId,targetId,label='',channels=[],prior=null){
 // A card can cover the actual bottom socket of a Part. Surface the wire
 // at the near rim before going around the card to its authored port.
 const originalP=p,originalQ=q;
 const source=boxes.find(box=>box.id===sourceId),target=boxes.find(box=>box.id===targetId);
 function coveredOutlet(point,side,owner,card,cardSide){
  if(side!=='bottom'||!owner?.part||!card||card.part||point.x<=card.x||point.x>=card.x+card.w||
     point.y<card.y||point.y>=card.y+card.h||card.y<=owner.y)return null;
  const right=cardSide==='right'||cardSide!=='left'&&point.x-card.x>card.x+card.w-point.x;
  return {point:{x:point.x,y:card.y-10},side:right?'right':'left'};
 }
 const exit=coveredOutlet(p,from,source,target,to),entry=coveredOutlet(q,to,target,source,from);
 if(exit){p=exit.point;from=exit.side}
 if(entry){q=entry.point;to=entry.side}
 // Turn inside the available gap before entering a neighbouring card.
 function lead(point,side,length,owner){
  const {x:dx,y:dy}=connectorVectors[side];
  for(const box of boxes){
   if(box.id===owner)continue;
   const across=dx?point.y:point.x,low=dx?box.y:box.x,high=low+(dx?box.inkHeight:box.w);
   if(across<low-4||across>high+4)continue;
   const gap=dx>0?box.x-point.x:dx<0?point.x-box.x-box.w:
    dy>0?box.y-point.y:point.y-box.y-box.inkHeight;
   if(gap>=0)length=Math.min(length,gap/2);
  }
  return {x:point.x+dx*length,y:point.y+dy*length};
 }
 const distance=Math.hypot(q.x-p.x,q.y-p.y),stub=Math.min(26,Math.max(4,distance/3));
 const a=lead(p,from,stub,sourceId),b=lead(q,to,channels.length?Math.min(8,stub):stub,targetId);
 const midX=(a.x+b.x)/2,midY=(a.y+b.y)/2;
 const xs=new Set([midX]),ys=new Set([midY]);
 for(const channel of channels){
  const lanes=channel.vertical?xs:ys;
  lanes.add(channel.at-16);lanes.add(channel.at+16);
 }
 const left=Math.min(a.x,b.x),right=Math.max(a.x,b.x),top=Math.min(a.y,b.y),bottom=Math.max(a.y,b.y);
 for(const box of boxes){
  if(box.x>right+60||box.x+box.w<left-60||box.y>bottom+60||box.y+box.h<top-60)continue;
  xs.add(box.x-10);xs.add(box.x+box.w+10);ys.add(box.y-26);ys.add(box.y+box.inkHeight+26);
 }
 const labelLines=label?connectorLabelLines(label):[];
 const halfWidth=labelLines.length?Math.max(...labelLines.map(line=>connectorLabelMeasure.measureText(line).width))/2+5:0;
 const nearby=(prior||[]).filter(([u,v])=>Math.max(u.x,v.x)>=left-60&&Math.min(u.x,v.x)<=right+60&&
  Math.max(u.y,v.y)>=top-60&&Math.min(u.y,v.y)<=bottom+60);
 let best=null;
 // Test the direct line, then a single bend just outside a blocking card.
 // Ports retain their exit direction, including when the target moves.
 const outward=(side,dx,dy)=>dx*connectorVectors[side].x+dy*connectorVectors[side].y>.18*Math.hypot(dx,dy);
 function labelFits(mid){
  if(!labelLines.length)return true;
  const left=mid.x-halfWidth,right=mid.x+halfWidth,top=mid.y-22-(labelLines.length-1)*16,bottom=mid.y-3;
  return boxes.every(box=>right<box.x||left>box.x+box.w||bottom<box.y||top>box.y+box.h)&&
   channels.every(lane=>lane.vertical?lane.at<left||lane.at>right||lane.end<top||lane.start>bottom:
    lane.at<top||lane.at>bottom||lane.end<left||lane.start>right);
 }
 const occupied=nearby.concat(channels.map(lane=>lane.vertical?
  [{x:lane.at,y:lane.start},{x:lane.at,y:lane.end}]:[{x:lane.start,y:lane.at},{x:lane.end,y:lane.at}]));
 function tryOpenPath(points){
  const first=points[1],last=points.at(-2);
  if(!outward(from,first.x-p.x,first.y-p.y)||!outward(to,last.x-q.x,last.y-q.y))return;
  let score=points.length*8,longest=-1,mid=null;
  for(let i=1;i<points.length;i++){
   const start=points[i-1],end=points[i],length=Math.hypot(end.x-start.x,end.y-start.y);
   if(boxes.some(box=>!(i===1&&box.id===sourceId||i===points.length-1&&box.id===targetId)&&wireHitsBox(start,end,box)))return;
   score+=length;
   for(const line of occupied)score+=wireConflict(start,end,line);
   if(best&&score>=best.score)return;
   if(length>longest){
    for(const f of [.5,.25,.75]){
     const at={x:start.x+(end.x-start.x)*f,y:start.y+(end.y-start.y)*f};
     if(labelFits(at)){mid=at;longest=length;break}
    }
   }
  }
  if(mid)best={points,mid,score};
 }
 if(prior&&distance>0){
  tryOpenPath([p,q]);
  // An unobstructed straight segment is the shortest possible result.
  if(!exit&&!entry&&best&&best.score<=distance+16.000001){
   prior.push([p,q]);
   return {path:'M '+p.x+' '+p.y+' L '+q.x+' '+q.y,mid:best.mid};
  }
  const blockers=boxes.filter(box=>box.id!==sourceId&&box.id!==targetId&&wireHitsBox(p,q,box));
  // More than two intervening cards call for the lane search below.
  if(blockers.length<=2)for(const box of blockers){
   const x1=box.x-14,x2=box.x+box.w+14,y1=box.y-14,y2=box.y+box.inkHeight+14;
   const corners=[{x:x1,y:y1},{x:x2,y:y1},{x:x2,y:y2},{x:x1,y:y2}];
   for(let i=0;i<corners.length;i++){
    const corner=corners[i],next=corners[(i+1)%corners.length];
    tryOpenPath([p,corner,q]);
    tryOpenPath([p,corner,next,q]);
    tryOpenPath([p,next,corner,q]);
   }
  }
 }
 function consider(turns){
  const points=[];
  for(const pt of [p,a,...turns,b,q]){
   const last=points.at(-1),prev=points.at(-2);
   if(last&&pt.x===last.x&&pt.y===last.y)continue;
   if(prev&&((prev.x===last.x&&last.x===pt.x)||(prev.y===last.y&&last.y===pt.y))){
    if((pt.x-last.x)*(last.x-prev.x)+(pt.y-last.y)*(last.y-prev.y)<0)return;
    points.pop();
   }
   points.push(pt);
  }
  let score=8*points.length;
  const segments=[];
  for(let i=1;i<points.length;i++){
   const l=points[i-1],r=points[i],x1=Math.min(l.x,r.x),x2=Math.max(l.x,r.x),y1=Math.min(l.y,r.y),y2=Math.max(l.y,r.y);
   const length=x2-x1+y2-y1;
   score+=length;
   for(const box of boxes){
    if(i===1&&box.id===sourceId||i===points.length-1&&box.id===targetId)continue;
    if(x2>box.x-4&&x1<box.x+box.w+4&&y2>box.y-4&&y1<box.y+box.inkHeight+4)score+=10000;
   }
   for(const channel of channels){
    const vertical=x1===x2;
    if(vertical!==channel.vertical||Math.abs((vertical?x1:y1)-channel.at)>=12)continue;
    const overlap=Math.min(vertical?y2:x2,channel.end)-Math.max(vertical?y1:x1,channel.start);
    if(overlap>6)score+=8*overlap;
   }
   for(const line of nearby)score+=wireConflict(l,r,line);
   segments.push({l,r,length});
  }
  if(best&&score>=best.score)return;
  segments.sort((u,v)=>v.length-u.length);
  let mid=segments.length?{x:(segments[0].l.x+segments[0].r.x)/2,y:(segments[0].l.y+segments[0].r.y)/2}:p;
  if(labelLines.length){
   let clear=false;
   for(const {l,r} of segments){
    for(const f of [.5,.25,.75]){
     const x=l.x+(r.x-l.x)*f,y=l.y+(r.y-l.y)*f;
     if(labelFits({x,y})){
      mid={x,y};clear=true;break;
     }
    }
    if(clear)break;
   }
   if(!clear)score+=2000;
  }
  if(!best||score<best.score)best={points,mid,score};
 }
 consider([{x:a.x,y:b.y}]);consider([{x:b.x,y:a.y}]);
 for(const x of xs)consider([{x,y:a.y},{x,y:b.y}]);
 for(const y of ys)consider([{x:a.x,y},{x:b.x,y}]);
 // Leave a shared card bank through its gutter before approaching the card port.
 for(const channel of channels){
  if(channel.vertical){
   for(const x of [channel.at-16,channel.at+16])for(const y of ys)
    consider([{x:a.x,y},{x,y},{x,y:b.y}]);
  }else{
   for(const y of [channel.at-16,channel.at+16])for(const x of xs)
    consider([{x,y:a.y},{x,y},{x:b.x,y}]);
  }
 }
 // When both headings obstruct a crossing, leave each group through its
 // outside gutter and use the clear space above or below the intervening row.
 if(boxes.length&&(!best||best.score>=2000)){
  const side=a.x<=b.x?1:-1;
  const near=(set,value)=>[...set].sort((x,y)=>Math.abs(x-value)-Math.abs(y-value)).slice(0,4);
  const lanes=[Math.min(top,...boxes.map(box=>box.y))-26,Math.max(bottom,...boxes.map(box=>box.y+box.h))+26];
  for(const x1 of near(xs,a.x+side*20))for(const x2 of near(xs,b.x-side*20))for(const y of lanes)
   consider([{x:x1,y:a.y},{x:x1,y},{x:x2,y},{x:x2,y:b.y}]);
 }
 const points=best?.points||[p,a,{x:(a.x+b.x)/2,y:a.y},{x:(a.x+b.x)/2,y:b.y},b,q];
 if(exit)points.unshift(originalP);
 if(entry)points.push(originalQ);
 const path=window.whiteboardStoryLayout?.wirePath(points)||points.map((pt,i)=>(i?'L ':'M ')+pt.x+' '+pt.y).join(' ');
 if(prior)for(let i=1;i<points.length;i++)prior.push([points[i-1],points[i]]);
 return {path,mid:best?.mid||{x:midX,y:midY}};
}
function connectorTarget(point,sourceId){
 return withConnectorGeometry(()=>{
  const camera=view(),r=canvas.getBoundingClientRect(),radius=20/camera.z;
  const x=r.left+camera.x+point.x*camera.z,y=r.top+camera.y+point.y*camera.z;
  const top=document.elementFromPoint(x,y),hit=window.whiteboardStory?.nearestBottomOutlet(top,x,y,sourceId)??top;
  const surface=hit?.closest('#nodes>.node'),direct=surface?.dataset.id,port=hit?.closest('[data-port]')?.dataset.port;
  let best=null;
  for(const node of board.nodes){
   if(node.id===sourceId)continue;
   const box=connectorBounds(node),inside=point.x>=box.x&&point.x<=box.x+box.w&&point.y>=box.y&&point.y<=box.y+box.h;
   const ancestor=window.whiteboardStory?.isPartAncestor?.(node.id,sourceId);
   for(const side of connectorSides){
    const at=anchor(node,side),distance=Math.hypot(point.x-at.x,point.y-at.y);
    if(node.id===direct&&port===side)return {id:node.id,side,point:at,score:0};
    if(distance>radius&&(!inside||ancestor))continue;
    const priority=node.id===direct&&inside?0:node.type==='frame'?2:1;
    if(!best||priority<best.priority||priority===best.priority&&distance<best.score)
     best={id:node.id,side,point:at,priority,score:distance};
   }
  }
  return best;
 });
}
function clearConnectorHints(){document.querySelectorAll('.connector-target,.connector-snap').forEach(el=>el.classList.remove('connector-target','connector-snap'))}
const connectorLabelLayouts=new WeakMap(),connectorLabelMeasure=document.createElement('canvas').getContext('2d');
const connectorLabelSegments=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null;
function connectorLabelLines(label){
 connectorLabelMeasure.font="12px 'Segoe UI','Microsoft YaHei',sans-serif";
 const letters=connectorLabelSegments?[...connectorLabelSegments.segment(label)].map(part=>part.segment):Array.from(label);
 const wrap=width=>{const lines=[];let start=0,truncated=false;
 while(start<letters.length&&lines.length<3){let end=start,line='',space=-1;while(end<letters.length){const letter=letters[end];if(/\r|\n/.test(letter))break;if(connectorLabelMeasure.measureText(line+letter).width>width&&end>start)break;line+=letter;if(/\s/.test(letter))space=end;end++}
  if(end<letters.length&&!/\r|\n/.test(letters[end])&&space>start){end=space+1;line=letters.slice(start,end).join('')}
  if(lines.length===2&&end<letters.length){while(line&&connectorLabelMeasure.measureText(line.trimEnd()+'…').width>width){end--;line=letters.slice(start,end).join('')}lines.push(line.trimEnd()+'…');truncated=true;break}
  lines.push(line.trimEnd());start=end;if(start<letters.length&&/\r|\n/.test(letters[start]))start++;while(start<letters.length&&/^[ \t]$/.test(letters[start]))start++;
 }
 return {lines,truncated}};
 const layout=wrap(240);if(!layout.truncated&&layout.lines.length>1&&!/[\r\n]/.test(label)){const balanced=wrap(Math.min(240,Math.ceil(connectorLabelMeasure.measureText(label).width/layout.lines.length*1.1)));if(!balanced.truncated&&balanced.lines.length===layout.lines.length)return balanced.lines}
 return layout.lines;
}
function placeConnectorLabel(text,label,point,svg,set){
 let layout=connectorLabelLayouts.get(text);
 if(!layout||layout.label!==label){
  const lines=connectorLabelLines(label);
  text.replaceChildren(...lines.map(line=>{const span=svg('tspan');span.textContent=line;return span}));
  text.setAttribute('aria-label',label);
  const paper=layout?.paper||svg('rect');
  if(!paper.parentNode){
   paper.setAttribute('class','relation-caption-paper');
   paper.setAttribute('rx','2');
   paper.setAttribute('aria-hidden','true');
   text.before(paper);
  }
  const width=Math.ceil(Math.max(0,...lines.map(line=>connectorLabelMeasure.measureText(line).width)))+12;
  set(paper,'width',width);set(paper,'height',lines.length*16+2);
  layout={label,lines,width,paper};connectorLabelLayouts.set(text,layout);
 }
 set(layout.paper,'x',point.x-layout.width/2);
 set(layout.paper,'y',point.y-22-(layout.lines.length-1)*16);
 set(text,'x',point.x);set(text,'y',point.y-9);[...text.children].forEach((span,i)=>{set(span,'x',point.x);set(span,'y',point.y-9-(layout.lines.length-1-i)*16)});
}

const connectorActions=document.createElement('button');
connectorActions.type='button';connectorActions.id='connectorActions';connectorActions.textContent='连线操作';connectorActions.hidden=true;
connectorActions.setAttribute('aria-haspopup','dialog');dock.append(connectorActions);

const connectorSvg=tag=>document.createElementNS('http://www.w3.org/2000/svg',tag);
function setConnectorAttribute(el,key,value){
 const text=String(value);
 if(el.getAttribute(key)!==text)el.setAttribute(key,text);
}
function connectorById(id){
 return id&&(board?.edges.find(edge=>edge.id===id)||window.whiteboardStory?.implicitConnector(id));
}
function saveConnectorLabel(edge,label){
 if(board.edges.includes(edge))edge.label=label;
 else window.whiteboardStory?.nameImplicitConnector(edge,label);
}
function paintConnector(el,edge,curve){
 if(!el){
  el=connectorSvg('g');
  const hit=connectorSvg('path'),line=connectorSvg('path');
  hit.classList.add('connector-hit');line.classList.add('connector-line');
  line.setAttribute('marker-end','url(#connectorArrow)');el.append(hit,line);
 }
 el.dataset.edge=edge.id;
 el.classList.add('connector');el.classList.toggle('selected',edgeId===edge.id);
 for(const path of el.querySelectorAll('path'))setConnectorAttribute(path,'d',curve.path);
 let text=el.querySelector('text'),title=el.querySelector('title');
 if(edge.label){
  if(!text){text=connectorSvg('text');text.setAttribute('text-anchor','middle');el.append(text)}
  if(!title){title=connectorSvg('title');el.prepend(title)}
  if(title.textContent!==edge.label)title.textContent=edge.label;
  placeConnectorLabel(text,edge.label,curve.mid,connectorSvg,setConnectorAttribute);
 }else if(text){
  el.querySelector('.relation-caption-paper')?.remove();text.remove();title?.remove();
 }
 return el;
}
drawEdges=function(changedIds=null){
 if(!board)return;
 const host=$('edgePaths');
 if(!board.edges.length&&!host.firstElementChild&&gesture?.type!=='link'){
  connectorActions.hidden=!!selected.size||!window.whiteboardStory?.implicitConnector(edgeId);
  return;
 }
 withConnectorGeometry(()=>{
 const lookup=new Map(board.nodes.map(n=>[n.id,n])),existing=new Map([...host.children].filter(el=>el.dataset.edge).map(el=>[el.dataset.edge,el])),alive=new Set();
 const svg=connectorSvg,set=setConnectorAttribute;
 // Read every required card size before changing any SVG path or label.
 for(const e of board.edges){if(changedIds&&existing.has(e.id)&&!changedIds.has(e.from)&&!changedIds.has(e.to))continue;const a=lookup.get(e.from),b=lookup.get(e.to);if(a&&b){connectorBounds(a);connectorBounds(b)}}
 for(const e of board.edges){const a=lookup.get(e.from),b=lookup.get(e.to);if(!a||!b||window.whiteboardStory?.hidePreviewEdge?.(e.id))continue;alive.add(e.id);let el=existing.get(e.id);if(changedIds&&el&&!changedIds.has(e.from)&&!changedIds.has(e.to))continue;
  const sides=naturalConnectorSides(a,b,e.portsExplicit?e.fromSide:null,e.portsExplicit?e.toSide:null);
  const curve=window.whiteboardStory?.ownedConnectorRoute(e.id)||window.whiteboardStory?.cardRelationRoute(a,b,sides,e.label)||connectorWire(sides);
  const connector=paintConnector(el,e,curve);
  if(!el)host.append(connector);
 }
 for(const [id,el] of existing)if(!alive.has(id))el.remove();
 connectorActions.hidden=!!selected.size||(!alive.has(edgeId)&&!window.whiteboardStory?.implicitConnector(edgeId));
 let preview=host.querySelector('.connector-preview');if(gesture?.type==='link'){
  clearConnectorHints();const g=gesture,source=lookup.get(g.id),snap=connectorTarget(g.current,g.id),start=source?anchor(source,g.side):g.start;g.snap=snap;
  const endpoint=snap?.point||g.current,side=snap?.side||({left:'right',right:'left',top:'bottom',bottom:'top'}[g.side]);
  const sides={p:start,q:endpoint,from:g.side,to:side},target=lookup.get(snap?.id);
  const curve=(source&&target&&window.whiteboardStory?.cardRelationRoute(source,target,sides,''))||connectorWire(sides);
  if(!preview){preview=svg('path');preview.classList.add('connector-preview');host.append(preview)}set(preview,'d',curve.path);
  if(snap){const node=connectorReadPass.elements.get(snap.id);node?.classList.add('connector-target');node?.querySelector('[data-port="'+snap.side+'"]').classList.add('connector-snap')}
 }else if(preview){preview.remove();clearConnectorHints()}
})};
const connectorDefs=$('links').querySelector('defs');connectorDefs.insertAdjacentHTML('beforeend','<marker id="connectorArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto" markerUnits="strokeWidth"><path d="M 2 1 L 9 5 L 2 9" fill="none" stroke="#7e8994" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker>');
const endBeforeConnectorSnap=endGesture;endGesture=function(e,cancel=false){if(gesture?.type!=='link')return endBeforeConnectorSnap(e,cancel);const g=gesture,target=!cancel?connectorTarget(worldPoint(e.clientX,e.clientY),g.id):null;gesture=null;document.body.classList.remove('canvas-gesture');$('selection').hidden=true;clearConnectorHints();if(target&&!board.edges.some(edge=>edge.from===g.id&&edge.to===target.id&&edge.fromSide===g.side&&edge.toSide===target.side)){undoPoint();board.edges.push({id:uid(),from:g.id,to:target.id,fromSide:g.side,toSide:target.side,portsExplicit:true,label:''});change()}render()};
if(board)drawEdges();

// One click selects a connector; naming is an explicit double-click action.
const editConnectorLabel=openEdge;
openEdge=function(id){if(!connectorById(id))return;edgeId=id;selected.clear();editorId=null;render();canvas.focus()};
connectorActions.onclick=()=>{
 const source=board,sourceId=boardId,edge=connectorById(edgeId);
 const dialog=$('dialog'),body=$('dialogBody');
 const editable=()=>board===source&&boardId===sourceId&&edgeId===edge.id&&!selected.size&&!loading&&!blocked
  &&connectorById(edgeId)===edge&&!document.hidden&&(!frameElement||!!frameElement.getClientRects().length);
 if(!edge||connectorActions.hidden||dialog.open||!document.hasFocus()||!editable())return;
 let field;
 const ownsDialog=()=>dialog.open&&field?.isConnected&&body.contains(field);
 const close=()=>{dialog.close();connectorActions.focus({preventScroll:true})};
 showDialog('<h2 tabindex="-1" autofocus>连线操作</h2><label>说明<input id="connectorLabelInput" value="'+esc(edge.label||'')+'"></label>',[
  ['删除连线',()=>{if(!ownsDialog()||!editable()||!document.hasFocus())return;dialog.close();removeSelected();canvas.focus({preventScroll:true})}],
  ['取消',()=>{if(ownsDialog())close()}],
  ['保存说明',()=>{
   if(!ownsDialog()||!editable()||!document.hasFocus())return;
   const label=field.value.trim();
   close();
   if(label===(edge.label||''))return;
   undoPoint();saveConnectorLabel(edge,label);render();change();
  }]
 ]);
 field=$('connectorLabelInput');
 const save=$('dialogActions').lastElementChild;
 const syncSave=()=>{save.disabled=field.value.trim()===(edge.label||'')};
 field.addEventListener('input',syncSave);syncSave();
};
canvas.addEventListener('dblclick',e=>{const edge=e.target.closest('[data-edge]');if(!edge)return;e.preventDefault();e.stopImmediatePropagation();editConnectorLabel(edge.dataset.edge)},true);
canvas.addEventListener('contextmenu',e=>{const edge=e.target.closest('[data-edge]');if(!edge)return;if(contextDown&&Math.hypot(e.clientX-contextDown.x,e.clientY-contextDown.y)>5)return;edgeId=edge.dataset.edge;selected.clear();editorId=null;drawEdges();fileMenu(e,[['删除连线  Delete',()=>removeSelected()],['编辑说明',()=>editConnectorLabel(edge.dataset.edge)]])},true);

// Native playback controls can suppress pointerdown entirely, but still emit moves.
let boardHoverPoint=null;
function beginControlPan(e,point){
 document.dispatchEvent(new Event('creative-board-pan-start'));
 closeFileContext();if(e.buttons&2||e.button===2)contextDown={x:point.x,y:point.y};
 gesture={type:'pan',x:point.x,y:point.y,start:clone(view()),pointerId:e.pointerId};
 e.preventDefault();canvas.tabIndex=-1;canvas.focus({preventScroll:true});
 document.body.classList.add('canvas-gesture');getSelection()?.removeAllRanges();
 canvas.setPointerCapture(e.pointerId);
}
canvas.addEventListener('pointerdown',e=>{
 if(!board||![1,2].includes(e.button)||e.target.closest('#canvasTools,#creationDock,#textSizeTools'))return;
 e.stopImmediatePropagation();beginControlPan(e,{x:e.clientX,y:e.clientY});
},true);
window.addEventListener('pointermove',e=>{
 if(!board)return;
 const onBoard=e.target.closest?.('#canvas'),buttons=e.buttons&6;
 if(!buttons){if(onBoard)boardHoverPoint={x:e.clientX,y:e.clientY};return;}
 if(!gesture&&!documentPan&&onBoard&&e.target.closest('.node audio,.node video')){
  beginControlPan(e,boardHoverPoint||{x:e.clientX-e.movementX,y:e.clientY-e.movementY});
  e.stopImmediatePropagation();canvas.onpointermove(e);
 }
},true);

// Double-clicking a table cell places the caret in that cell immediately.
canvas.addEventListener('dblclick',e=>{
 const target=document.elementFromPoint(e.clientX,e.clientY)||e.target,cell=target.closest('[data-cell]'),node=cell?.closest('.node.table');
 if(!node||node.querySelector('.live-layout')||target.closest('audio,video,a,.inline-ui'))return;
 const [r,c]=cell.dataset.cell.split(',').map(Number);
 e.preventDefault();e.stopImmediatePropagation();openEditor(node.dataset.id);
 const field=document.querySelector('.live-layout [data-row="'+r+'"][data-col="'+c+'"]');
 field?.focus({preventScroll:true});field?.setSelectionRange(field.value.length,field.value.length);
},true);

canvas.addEventListener('pointerdown',e=>{const menu=canvas.querySelector('.table-options[open]');if(menu&&!menu.contains(e.target))menu.open=false},true);

// Reveal the committed object in the view that actually owns the library.
async function revealLibraryItem(id,canReveal=()=>true){
 let untouched=true;const cancel=()=>untouched=false,events=['pointerdown','keydown','input','change','wheel','touchmove'];
 for(const type of events)document.addEventListener(type,cancel,{capture:true,passive:true});
 try{
  if(!canReveal())return false;
  await showWorkspaceTab('assetPane');
  if(!untouched||!canReveal()||workspaceTab!=='assetPane'||$('dialog').open||assetReadState!=='ready')return false;
  const a=assetById(id);if(!a||a.archived){toast('这项内容已不在内容库');return false}
  if(wfLibraryKind!=='all'&&wfLibraryKind!==libraryAssetKind(a))wfLibraryKind='all';
  enterAssetFolder(a.folder);wfLibraryShelf=a.attachmentBoard?'attachments':'resources';assetFolderPick=null;assetSelected=new Set([a.id]);assetLimit=Math.max(assetLimit,libraryMatches().findIndex(item=>item.id===a.id)+1);renderAssets();
  const row=[...$('assetList').querySelectorAll('[data-asset]')].find(el=>el.dataset.asset===a.id);
  row?.scrollIntoView({block:'center'});row?.focus({preventScroll:true});return !!row;
 }finally{for(const type of events)document.removeEventListener(type,cancel,true)}
}

// Optional browser-local shortcuts keep destination choice explicit.
(() => {
 'use strict';
 const key='creative-library-favorite-folders',maximum=12;
 function read(){
  try{const raw=localStorage.getItem(key);if(raw===null)return {ok:true,value:{version:1,folders:[]}};if(raw.length>65536)throw Error();const value=JSON.parse(raw),rows=value?.folders;
   if(value?.version!==1||!Array.isArray(rows)||rows.length>maximum||rows.some(row=>!row||typeof row.id!=='string'||!row.id||row.id.length>1000||row.id.includes('\0')||typeof row.path!=='string'||!row.path||row.path.length>4096||row.path.includes('\0'))||new Set(rows.map(row=>row.id)).size!==rows.length)throw Error();return {ok:true,value};
  }catch{return {ok:false}}
 }
 function write(value){try{const raw=JSON.stringify(value);if(raw.length>65536)return false;localStorage.setItem(key,raw);return localStorage.getItem(key)===raw}catch{return false}}
 function locations(){const paths=new Set(libraryFolderPaths()),values=new Map();for(const [path,id]of Object.entries(assetIndex.folderIds||{}))if(paths.has(path))values.set(id,values.has(id)?null:path);return values}
 const resolve=(id,values=locations())=>values.get(id)??null;
 const pickers=new Set(),renderLibrary=renderAssets;renderAssets=function(...args){const result=renderLibrary(...args);for(const paint of pickers)paint();return result};
 const previous=mountLibraryDestination;
 mountLibraryDestination=function(id){
  const result=previous(id),select=$(id),host=select?.closest('.destination-picker');if(!host||host.querySelector('.favorite-destinations'))return result;
  const panel=host.querySelector('.destination-browser'),toggle=host.querySelector('.destination-toggle'),done=host.querySelector('.destination-done'),footer=host.querySelector('.destination-footer'),owner=board,ownerId=boardId,scope=window.whiteboardHosted||null,scopeKey=JSON.stringify([scope?.account?.id??scope?.account,scope?.workspace]);
  const owns=()=>host.isConnected&&select.isConnected&&$('dialog').open&&$('dialogBody').contains(host)&&board===owner&&boardId===ownerId&&(window.whiteboardHosted||null)===scope&&!scope?.paused&&JSON.stringify([scope?.account?.id??scope?.account,scope?.workspace])===scopeKey;
  const box=document.createElement('section'),heading=document.createElement('b'),list=document.createElement('div'),pin=document.createElement('button'),status=document.createElement('p');box.className='favorite-destinations';heading.textContent='常用位置';list.className='favorite-folder-list';list.setAttribute('role','group');list.setAttribute('aria-label','选择常用存放位置');box.append(heading,list);host.insertBefore(box,panel);pin.type='button';pin.className='destination-pin';pin.textContent='记为常用';footer.insertBefore(pin,done);status.className='favorite-folder-status';status.setAttribute('role','status');status.hidden=true;host.insertBefore(status,panel);let undo=null;
  const message=text=>{if(!owns())return;status.replaceChildren();status.textContent=text;status.hidden=!text};
  function store(bank,rows){if(!owns())return false;if(!write({...bank.value,folders:rows})){message('未能记住常用位置，原位置选择仍可照常使用。');return false}return true}
  function paint(){
   if(!owns())return;const bank=read(),scroll=list.scrollTop;list.replaceChildren();box.hidden=!panel.hidden||!bank.ok||!bank.value.folders.length;
   if(!bank.ok){pin.disabled=true;pin.textContent='常用位置暂不可用';message('常用位置暂时不能读取，仍可从原入口选择。');return}
   const rows=bank.value.folders,target=libraryFolderTarget(select.value),values=locations(),current=target.id&&resolve(target.id,values)===select.value,known=rows.some(row=>row.id===target.id);pin.disabled=!current||known||rows.length>=maximum||select.value.length>4096;pin.textContent=known?'已记为常用':'记为常用';pin.title=known?'这个位置已记住':!target.path?'根目录可从原入口直接选择':!current?'这个文件夹暂时不能准确记住，仍可正常选择':rows.length>=maximum?'最多记住12个位置，可先移除不再使用的项':'仅记住此浏览器的存放位置，不修改内容库';
   for(const row of rows){
    const path=resolve(row.id,values),entry=document.createElement('div'),pick=document.createElement('button'),remove=document.createElement('button');entry.className='favorite-folder-row';pick.type=remove.type='button';pick.className='favorite-folder-pick';pick.dataset.favoriteFolder=row.id;pick.textContent=path===null?'已不可用 · '+row.path:'内容库 / '+path.split('/').join(' / ');pick.title=pick.textContent;pick.setAttribute('aria-label','用常用位置：'+(path??row.path));pick.disabled=path===null;remove.className='favorite-folder-remove';remove.textContent='×';remove.setAttribute('aria-label','移除常用位置：'+(path??row.path));remove.title='移除常用位置，保留文件夹';entry.append(pick,remove);list.append(entry);
    pick.onclick=()=>{
     if(!owns())return;const latest=read();if(!latest.ok)return paint();if(!latest.value.folders.some(value=>value.id===row.id)){message('这条常用位置已移除，请重新选择。');paint();return}const path=resolve(row.id);if(path===null){message('原文件夹暂时不能对应，请从原入口选择。');paint();return}
     if(![...select.options].some(option=>option.value===path))select.add(new Option(path,path));select.value=path;select.dispatchEvent(new Event('change',{bubbles:true}));done.click();message('');
    };
    remove.onclick=()=>{
     if(!owns())return;const latest=read();if(!latest.ok)return paint();const index=latest.value.folders.findIndex(value=>value.id===row.id);if(index<0)return paint();const removed=latest.value.folders[index],focused=document.activeElement===remove;if(!store(latest,latest.value.folders.filter(value=>value.id!==row.id)))return;undo={removed,index};paint();message('已移除常用位置，文件夹保留。');const restore=document.createElement('button');restore.type='button';restore.textContent='撤销移除';restore.onclick=()=>{
      if(!owns()||!undo)return;const latest=read();if(!latest.ok)return paint();if(latest.value.folders.some(value=>value.id===undo.removed.id)){undo=null;message('这个位置已在常用列表中。');paint();return}if(latest.value.folders.length>=maximum){message('常用位置已满，请先移除一项。');return}const next=latest.value.folders.slice();next.splice(Math.min(undo.index,next.length),0,undo.removed);if(!store(latest,next))return;undo=null;paint();message('已恢复常用位置。');
     };status.append(document.createTextNode(' '),restore);if(focused)(list.querySelector('button:not(:disabled)')||toggle).focus({preventScroll:true});
    };
   }
   list.scrollTop=scroll;
  }
  pin.onclick=()=>{
   if(!owns())return;const bank=read();if(!bank.ok)return paint();const target=libraryFolderTarget(select.value);if(!target.id||resolve(target.id)!==select.value||!target.path||target.path.length>4096||bank.value.folders.some(row=>row.id===target.id))return;if(bank.value.folders.length>=maximum){message('最多记住12个位置，可先移除不再使用的项。');return}if(!store(bank,[...bank.value.folders,{id:target.id,path:target.path}]))return;undo=null;paint();message('已记为常用位置，仅保存在此浏览器。');
  };
  select.addEventListener('change',paint);toggle.addEventListener('click',paint);done.addEventListener('click',paint);const storage=event=>{if(event.key===key||event.key?.endsWith(':'+key))paint()};window.addEventListener('storage',storage);pickers.add(paint);onDialogDismiss(()=>{window.removeEventListener('storage',storage);pickers.delete(paint)});paint();return result;
 };
})();
