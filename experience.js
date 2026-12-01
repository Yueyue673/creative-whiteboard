// Shared interaction rules for content on the canvas, in cells and in the library.
(() => {
 'use strict';
 const fileFrame = (a, ratio = 4 / 3) => {
  const titleLines = Math.max(1, Math.ceil((a.title || '').length / 24));
  const header = 62 + (titleLines - 1) * 24;
  const notes = a.notes ? Math.min(180, 24 * Math.ceil(a.notes.length / 24) + 16) : 0;
  if(a.mime?.startsWith('audio/'))return {w:340,h:header + 84 + notes};
  if(a.mime?.startsWith('video/'))return {w:420,h:header + 420 * 9 / 16 + 36 + notes};
  if(a.mime?.startsWith('image/'))return a.notes?.trim()?{w:360,h:header+Math.min(560,318/Math.max(.15,ratio))+notes}:{w:360,h:360/Math.max(.05,ratio)};
  if(documentKind(a))return {w:580,h:440};
  // Reserve the bounded preview while the original text is unavailable.
  if(isTextAsset(a))return {w:340,h:header + 360 + notes};
  return {w:340,h:Math.max(150,header + 70 + notes)};
 };
 const baseItemBundle = itemBundle;
 itemBundle = function(a){
  const bundle=baseItemBundle(a);
  if(a.mime!==bundleMime){
   Object.assign(bundle.nodes[0],fileFrame(a));
   if(isTextAsset(a)&&!documentKind(a))bundle.nodes[0].sizeMode='auto';
  }
  return bundle;
 };
 const imageRatios=new Map();
 async function textFrame(a,bundle,deadline){
  const n=bundle.nodes[0],remaining=deadline-Date.now();
  if(a.mime===bundleMime||!isTextAsset(a)||documentKind(a)||remaining<=0||!window.whiteboardSizing)return;
  let timer;
  const preview=await Promise.race([getTextPreview(a),new Promise(resolve=>timer=setTimeout(()=>resolve(null),remaining))]);clearTimeout(timer);
  if(!preview||preview.error)return;
  // Measure only the new copy, using the same reading layout as the canvas.
  const host=document.createElement('div');host.inert=true;host.setAttribute('aria-hidden','true');
  Object.assign(host.style,{position:'fixed',left:'-100000px',top:'0',visibility:'hidden',pointerEvents:'none'});
  const template=document.createElement('template');template.innerHTML=noteMarkup(n);const el=template.content.firstElementChild;
  const content=el.querySelector('[data-text-preview]'),summary=document.createElement('small'),pre=document.createElement('pre');
  summary.textContent=preview.summary+(preview.truncated?' · 仅显示前段，可打开原文件查看全部':'');pre.textContent=preview.text||'文件为空';content.replaceChildren(summary,pre);
  host.append(el);document.body.append(host);
  try{growContentFields(host);const height=whiteboardSizing.measure(n,el);if(height!=null)n.h=height}
  finally{host.remove()}
 }
 function imageRatio(a){
  if(!a.mime?.startsWith('image/'))return Promise.resolve(null);
  if(imageRatios.has(a.id))return imageRatios.get(a.id);
  const promise=new Promise(resolve=>{
   const img=new Image(),timer=setTimeout(()=>resolve(4/3),3000);
   const finish=value=>{clearTimeout(timer);resolve(value)};
   img.onload=()=>{const ratio=img.naturalWidth/Math.max(1,img.naturalHeight);imageRatios.set(a.id,Promise.resolve(ratio));finish(ratio)};img.onerror=()=>finish(4/3);img.src=imageAssetURL(a.id);
  });imageRatios.set(a.id,promise);return promise;
 }
 // Newly dropped files already exist in this browser. Read a bounded set locally
 // alongside upload instead of downloading them again before placing the cards.
 window.whiteboardImagePreparation={prepare(files){
  const jobs=new Map();let committed=false;
  for(const [index,file]of files.entries()){
   if(jobs.size>=8)break;
   if(!/^image\/(png|jpeg|webp|gif)$/.test(file.type))continue;
   let stop;
   const promise=new Promise(resolve=>{
    let url,img,timer,settled=false;
    const finish=ratio=>{if(settled)return;settled=true;clearTimeout(timer);if(img){img.onload=img.onerror=null;img.src=''}if(url)URL.revokeObjectURL(url);resolve(ratio)};
    stop=()=>finish(null);
    try{
     url=URL.createObjectURL(file);img=new Image();timer=setTimeout(stop,1000);
     img.onload=()=>finish(img.naturalWidth>0&&img.naturalHeight>0?img.naturalWidth/img.naturalHeight:null);img.onerror=stop;img.src=url;
    }catch{stop()}
   });jobs.set(index,{promise,stop});
  }
  return {
   remember(assets){
    committed=true;
    for(const [index,job]of jobs){
     const asset=assets[index];
     if(!asset?.id||!asset.mime?.startsWith('image/')){job.stop();continue}
     const prepared=job.promise.then(ratio=>{
      if(ratio)return ratio;
      // A decode failure uses the original scoped media path, never local data
      // in a persisted document. Remove this promise before the remote fallback.
      if(imageRatios.get(asset.id)===prepared)imageRatios.delete(asset.id);
      return imageRatio(asset);
     });imageRatios.set(asset.id,prepared);
    }
   },
   dispose(){if(!committed)for(const job of jobs.values())job.stop()}
  };
 }};
 placeAssets=async function(ids,p){
  const destination=window.whiteboardExplorer?(typeof whiteboardExplorer.placementDestination==='function'?whiteboardExplorer.placementDestination():parent.whiteboardLibraryTransfer?.destination()):undefined;
  const unique=[...new Set(ids)],target=board,targetId=boardId;
  // Shared-library uploads can precede a canvas pane's catalog refresh.
  if(unique.some(id=>!assetById(id))){
   try{await loadAssets()}catch(e){toast(e.message);return false}
   if(!window.whiteboardExplorer&&(board!==target||boardId!==targetId||loading)){toast('原白板状态已改变，内容尚未添加。请重新放置。');return false}
  }
  const assets=unique.map(assetById).filter(a=>a&&!a.archived),items=[];
  if(assets.length!==unique.length){toast('有内容已移除，整批尚未添加。请刷新内容库后重试。');return false}
  const previewDeadline=Date.now()+3000;
  for(let i=0;i<assets.length;i+=8){
   const batch=await Promise.all(assets.slice(i,i+8).map(async a=>{
    const bundle=itemBundle(a),ratio=await imageRatio(a);
    if(ratio)Object.assign(bundle.nodes[0],fileFrame(a,ratio));await textFrame(a,bundle,previewDeadline);return {asset:a,bundle};
   }));items.push(...batch);
  }
  if(!window.whiteboardExplorer&&(board!==target||boardId!==targetId||loading)){toast('原白板状态已改变，内容尚未添加。请重新放置。');return false}
  return commitLibraryBatch(items,p,destination);
 };
 const baseTable=addTableFromMatrix;
 addTableFromMatrix=function(matrix,header){
  const previous=new Set(board?.nodes.map(n=>n.id));baseTable(matrix,header);const n=board?.nodes.find(n=>n.id===editorId&&!previous.has(n.id));
  if(n?.type==='table'){n.h=Math.min(520,Math.max(300,156+n.rows.length*48));drawNodes();change();$('title')?.focus()}
 };
 function fitBlock(id){
  const n=board.nodes.find(n=>n.id===id),el=document.querySelector('.node[data-id="'+CSS.escape(id)+'"]');if(!n||!el)return;
  const area=el.querySelector('.edit-scroll');if(!area)return;
  if(n.storyFit===false){undoPoint();n.storyFit=true;n.sizeMode='auto';drawNodes();change();return}
  const table=area.querySelector('.edit-table'),doc=area.querySelector('.inline-document');
  let height;
  if(doc)height=440;
  else if(table)height=Math.max(240,Math.min(1000,table.offsetHeight+100));
  else height=Math.max(120,Math.min(1000,[...area.children].reduce((sum,c)=>sum+c.offsetHeight+parseFloat(getComputedStyle(c).marginTop||0)+parseFloat(getComputedStyle(c).marginBottom||0),0)+48));
  undoPoint();n.h=Math.ceil(height);drawNodes();change();
 }
 function openBlock(id){const n=board.nodes.find(n=>n.id===id);if(!n)return;if(n.assetId)return previewAsset(n.assetId);openEditor(id)}
 function contentMenu(e,id){
  const n=board.nodes.find(n=>n.id===id);if(!n)return;
  if(!selected.has(id)){selected=new Set([id]);refreshSelectionUI()}
  const el=document.querySelector('.node[data-id="'+CSS.escape(id)+'"]'),r=e.currentTarget?.getBoundingClientRect?.()||el.getBoundingClientRect();
  const trigger=e.currentTarget,sourceBoard=board,sourceId=boardId;
  const images=n.type==='image'&&!n.assetId&&!window.whiteboardCanvasObjects?.isObject(n)?el.querySelectorAll(':scope>.inner img'):[];
  const image=images.length===1?images[0]:null,source=image?.getAttribute('src');
  const openOriginal=()=>{
   if(!source||!document.hasFocus()||document.hidden||frameElement&&(frameElement.hidden||!frameElement.getClientRects().length)||board!==sourceBoard||boardId!==sourceId||loading||editorId||$('dialog').open||!el.isConnected||!el.contains(image)||image.getAttribute('src')!==source||selected.size!==1||!selected.has(id)||!board.nodes.includes(n))return;
   trigger?.focus({preventScroll:true});openImageView(source,image.alt||n.title||'图片');
  };
  fileMenu({target:el,clientX:r.right-210,clientY:r.bottom+4,preventDefault:()=>e.preventDefault(),stopPropagation:()=>e.stopPropagation()},
   [...(source?[['查看原图',openOriginal]]:[]),...(n.assetId?[['打开查看  Enter',()=>openBlock(id)]]:[]),['按内容调整大小',()=>fitBlock(id)],...(n.assetId?[['重新定位原文件…',()=>referenceDialog({replaceId:n.assetId})]]:[])]);
 }
 function mountBlocks(){
  if(!board)return;
  const lookup=new Map(board.nodes.map(n=>[n.id,n]));
  for(const el of $('nodes').children){
   const n=lookup.get(el.dataset.id);if(!n||n.type==='frame')continue;
   el.dataset.fileKind=assetById(n.assetId||n.mediaId)?.mime?.split('/')[0]||'';
   if(!el.querySelector('.block-actions')){
    const actions=document.createElement('div');actions.className='block-actions inline-ui';
    const drag=document.createElement('button');drag.className='block-transfer';drag.draggable=true;drag.textContent='⠿';drag.title='拖到表格、内容库或另一张白板；保留原内容';drag.setAttribute('aria-label','拖动内容副本');
    drag.ondragstart=e=>{
     if(blocked){e.preventDefault();toast('请先处理当前白板的保存冲突');return}if(!selected.has(n.id))selected=new Set([n.id]);const bundle=selectionBundle(),value={format:'creative-board-fragment',version:1,...bundle,source:{boardId,nodeIds:bundle.nodes.map(n=>n.id)}};wfSafe(persist);
     e.dataTransfer.setData('text/plain',JSON.stringify(value));e.dataTransfer.setData('application/x-creative-board-content',JSON.stringify(value));e.dataTransfer.effectAllowed='copy';
     document.body.classList.add('content-transfer');e.stopPropagation();
    };drag.ondragend=()=>document.body.classList.remove('content-transfer');
    const more=document.createElement('button');more.textContent='⋯';more.title='内容操作';more.setAttribute('aria-label','内容操作');more.onclick=e=>contentMenu(e,n.id);actions.append(drag,more);el.append(actions);
   }
   for(const td of el.querySelectorAll('.read-layout [data-cell]')){
    td.ondragover=e=>{if(acceptsContent(e)){e.preventDefault();e.stopPropagation();td.classList.add('drop-target')}};
    td.ondragleave=()=>td.classList.remove('drop-target');
    td.ondrop=e=>{
     if(!acceptsContent(e))return;e.preventDefault();e.stopPropagation();td.classList.remove('drop-target');
     const [r,c]=td.dataset.cell.split(',').map(Number);wfSafe(()=>attachDrop(e,{nodeId:n.id,r,c}));
    };
   }
  }
 }
 function acceptsContent(e){return [...e.dataTransfer.types].some(t=>['application/x-creative-board-content','application/x-creative-assets','Files','text/plain'].includes(t))}
 const originalDraw=drawNodes;drawNodes=function(){originalDraw();mountBlocks()};
 const originalSelect=refreshSelectionUI;refreshSelectionUI=function(){originalSelect();mountBlocks()};
 const originalDrop=canvas.ondrop;
 canvas.ondrop=e=>{
  const raw=e.dataTransfer.getData('application/x-creative-board-content');
  if(!raw)return originalDrop(e);
  const td=e.target.closest('[data-cell]');
  if(td){e.preventDefault();e.stopPropagation();const [r,c]=td.dataset.cell.split(',').map(Number);return wfSafe(()=>attachDrop(e,{nodeId:td.closest('.node').dataset.id,r,c}))}
  if(e.target.closest('#creationDock,#canvasTools'))return;
  e.preventDefault();e.stopPropagation();try{const value=JSON.parse(raw);editorId=null;insertBundle(normalize(value),worldPoint(e.clientX,e.clientY))}catch(err){toast(err.message)}
 };
 // The same drag payload can be stored in any library folder without moving its source.
 $('assetPane').addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('application/x-creative-board-content')){e.preventDefault();e.stopImmediatePropagation();e.dataTransfer.dropEffect='copy'}},true);
 $('assetPane').addEventListener('drop',e=>{
  const raw=e.dataTransfer.getData('application/x-creative-board-content');if(!raw)return;
  e.preventDefault();e.stopImmediatePropagation();const path=e.target.closest('[data-asub],[data-afolder]')?.dataset;
  wfSafe(async()=>{
   const value=JSON.parse(raw),bundle=normalize(value),folder=path?(path.asub??path.afolder):assetFolder;
   if(value.source?.boardId===boardId&&!await persist())return;
   if(!bundle.nodes.length)return;await loadAssets();const next=clone(assetIndex),id=uid();
   next.assets.push({id,title:bundle.nodes.length===1?bundle.nodes[0].title||'未命名内容':'内容组合',path:'',folder,mime:bundleMime,size:0,notes:'',tags:[],bundle,source:value.source||{},updated:Date.now()});
   if(folder&&!next.folders.includes(folder))next.folders.push(folder);
   if(await saveAssets(next)){wfRevealCollectedResource(id,folder);toast('已保存到内容库，原内容保留')}
  });
 },true);
 window.addEventListener('keydown',e=>{
  if($('dialog').open||isTyping(e)||isKeyboardControl(e)||e.target.closest('#workspaceSidebar,#fileContext,header')||e.ctrlKey||e.metaKey||e.altKey)return;
  if(selected.size!==1)return;const id=[...selected][0];
  if(e.key==='F2'||e.key==='Enter'&&!editorId){e.preventDefault();e.stopImmediatePropagation();e.key==='F2'?openEditor(id):openBlock(id)}
 },true);
 $('dialog').addEventListener('close',()=>{
  if($('dialog').open||editorId||frameElement&&frameElement.ownerDocument.activeElement!==frameElement)return;
  const active=document.activeElement;
  // A later close event must not take focus from a list row or a new field.
  if(!active||active===document.body||active===$('dialog')||$('dialog').contains(active))canvas.focus({preventScroll:true});
 });
 async function referenceDialog({replaceId=null,initialPaths='',folder=assetFolder}={}){
  const ownerScope=libraryPreviewEditScope(),label=replaceId?'更新位置':'添加';let busy=false,accepted=null;
  const current=()=>{const scope=libraryPreviewEditScope();return !!ownerScope&&!!scope&&scope.inner===ownerScope.inner&&scope.outer===ownerScope.outer&&scope.key===ownerScope.key&&!document.hidden&&(!frameElement||!!frameElement.getClientRects().length)&&[scope.inner,scope.outer].every(value=>!value||!value.paused&&value.role!=='viewer'&&value.account?.id!=null&&value.workspace!=null&&value.base!=null)};
  showDialog('<h2>'+(replaceId?'重新定位原文件':'引用本地文件')+'</h2><p class="wf-explain">'+(replaceId?'此文件在所有白板上的引用会一起更新。你的文字、尺寸和连线保留。':'保留文件原位置，不复制。可以从文件资源管理器复制路径后粘贴在这里。')+'</p><label>文件路径<textarea id="referencePaths" rows="3" placeholder="每行一个完整路径">'+esc(initialPaths)+'</textarea></label>'+(replaceId?'':'<label>存放位置<select id="referenceFolder">'+libraryFolderOptions(folder)+'</select></label>')+'<p id="referenceError" role="status"></p>',[['取消',()=>$('dialog').close()],[label,()=>submit()]]);
  const input=$('referencePaths'),destination=$('referenceFolder'),error=$('referenceError'),button=$('dialogActions').lastElementChild,active=()=>input.isConnected&&$('dialog').open&&$('dialogBody').contains(input),owns=()=>active()&&current(),scopeProblem=()=>{if(active())error.textContent='所属位置已有变化，路径仍保留。请回到原位置再试。'};
  async function submit(){
   if(busy||!active())return;if(!owns()){scopeProblem();return}
   busy=true;button.disabled=true;input.readOnly=true;if(destination)destination.disabled=true;error.textContent='';
   try{
    if(!accepted){
     const paths=input.value.split(/\r?\n/).map(p=>p.trim().replace(/^"(.*)"$/,'$1')).filter(Boolean),folder=replaceId?'':destination.value,target=libraryFolderTarget(folder);
     const response=await api('/api/assets/reference',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({paths,folder,folderId:target.id,replaceId})}),result=await response.json();
     if(!Array.isArray(result.assets)||!result.assets.length||result.assets.some(item=>!item?.id||typeof item.path!=='string'))throw Error('暂未确认文件引用结果，请核对内容库后再试。');
     accepted=result;
    }
    if(!owns()){scopeProblem();return}
    await loadAssets({redraw:false});if(!owns()){scopeProblem();return}
    if(accepted.assets.some(item=>{const matches=assetIndex.assets.filter(value=>value.id===item.id&&!value.archived);return matches.length!==1||matches[0].path!==item.path||matches[0].mime!==item.mime})){error.textContent='已保存的文件引用已有变化，请从内容库核对。路径仍保留。';return}
    $('dialog').close();if(!current())return;
    if(replaceId){imageRatios.delete(replaceId);drawNodes();toast('已更新文件位置，内容和连线保留')}
    else{await placeAssets(accepted.assets.map(item=>item.id));if(current()&&accepted.assets.some(item=>item.destinationMissing&&assetById(item.id)?.folder===''))toast('原文件夹已删除，文件引用保留在内容库根目录，可以重新放置。')}
   }catch(reason){
    if(active()){if(!current())scopeProblem();else error.textContent=accepted?'文件引用已保存，暂未读回内容库。路径仍保留，可点“重试读取”。':reason.message}
    else if(accepted&&current()&&!$('dialog').open)toast('文件引用已保存，暂未完成显示：'+reason.message);
   }finally{
    busy=false;if(active()){input.readOnly=!!accepted;if(destination)destination.disabled=!!accepted;button.disabled=false;button.textContent=accepted?'重试读取':label}
   }
  }
 }
 const importClick=$('import').onclick;
 const importOptions=()=>[['选择文件…',()=>importClick()],['引用本地文件…',()=>referenceDialog()]];
 $('import').onclick=e=>{
  const r=$('import').getBoundingClientRect();fileMenu({target:$('import'),clientX:r.left,clientY:r.top-90,preventDefault:()=>e.preventDefault(),stopPropagation:()=>e.stopPropagation()},importOptions());
 };
 // Recognize legacy proposals so pasting them cannot become creative content.
 function parseProposal(raw){
  let text=raw.trim();if(!text.startsWith('{')){const fences=[...text.matchAll(/```(?:json)?\s*([\s\S]*?)\s*```/gi)];if(fences.length===1)text=fences[0][1];else if(fences.length>1)throw Error('这段文字包含多份记录。')}
  const proposal=JSON.parse(text);if(proposal.format!=='creative-board-proposal')throw Error('这不是旧提案记录。');return proposal;
 }
 const basePaste=pastePayload;
 pastePayload=async function(text,files,anchor){
  if(!files.length&&text){let proposal;try{proposal=parseProposal(text)}catch{}
   if(proposal){await wfImportProposal(proposal);return}
  }return basePaste(text,files,anchor);
 };
 wfHelp=function(){showDialog('<h2>使用白板</h2><div class="experience-help"><h3>写下来，放在一起</h3><p>双击空白处写便签，双击内容编辑。右键拖动画布，Ctrl＋滚轮缩放。新便签默认随内容增高；拖动四角后固定为你的尺寸，点“内容操作”可恢复自动适应。从选中内容边缘的圆点拉出连线。长内容可点击“展开编辑”，在大空间直接修改，返回后保留白板位置。</p><h3>放进表格，或者继续复用</h3><p>选中内容后，按住内容旁的“拖出副本”，拖到表格单元格、库中文件夹或另一张白板。也可以按 Ctrl＋C / V 复制粘贴。原内容保留，复制的内容可以独立修改；媒体文件仍共用原文件。表格列宽可拖动列名右侧的边界调整。</p><h3>白板和内容库</h3><p>左上角的侧栏图标打开白板、内容库和本页内容。整个窗口共用这一处；没有白板时也能整理内容库，不会另建空白板。分栏时，内容会放进你刚操作的那一栏；还没有白板时，会先让你选择。取消后保留原来的勾选。更多菜单里的“外观”可以调整主题、界面大小和侧栏宽度。</p><h3>在侧栏里连续整理</h3><p>方向键选择，Enter 打开，F2 编辑，Alt＋上方向键返回上一层。Shift＋方向键连续选择内容，Ctrl＋方向键只移动焦点，空格切换是否选中。Ctrl＋C / X / V 在内容库复制、剪切和粘贴，Ctrl＋Z 撤销，Ctrl＋Shift＋Z 重做。进入文件夹、刷新和关闭预览后，焦点会留在列表。</p><h3>看资料时顺手记录</h3><p>文件内容按 Enter 打开查看，按 F2 编辑说明。Ctrl＋C / V 复制粘贴，Delete 删除内容块，Ctrl＋Z 撤销。删除白板里的内容不会删除硬盘上的原文件。</p><h3>请 AI 帮忙</h3><p>点击顶部“参考”（独立白板页面为 AI），写下要查的问题，提供所选背景。AI 仅查资料或介绍已有参考体系，不能创作文案或修改白板。带来源的回复单独存为参考资料，由你核对原文并决定如何使用。图片可附真实预览，音频不自动转写。</p><h3>导入期间也能切换标签</h3><p>读取或上传文件时，可以继续使用其他白板。内容会放到原先选定的白板；关闭原标签时先等导入完成并保存。表格行列移动后，附件跟随原单元格；原位置已删除时，文件保留在内容库供你重新放置。</p><h3>打开失败时</h3><p>画布会说明原因，可以直接重试或选择其他白板。内容库仍可使用。切换前先等当前修改保存；保存失败时留在原白板。读取另一张失败时，当前内容仍保留，可以继续使用。</p><h3>下次接着做</h3><p>内容自动保存，标签、分栏、播放器进度和支持的文档阅读位置会恢复。更多菜单中的“恢复与历史”可查看旧记录。回收站能一起恢复删掉的文件夹和内容，包括空目录。删除白板前会先保存修改；另一窗口的未保存草稿会保留，并提示另存。旧内容可以另存为副本，再与当前版本对照。</p></div>',[['关闭',()=>$('dialog').close()]])};
 const detailedWorkbenchHelp=wfHelp;
 wfHelp=function(){
  detailedWorkbenchHelp();const body=$('dialogBody'),original=body.querySelector('.experience-help');if(!original)return;
  body.querySelector('h2')?.remove();const core=document.createElement('div');core.innerHTML="<section class=\"help-reuse-journey\"><h2>这次的创作，下次接着用</h2><p class=\"help-intro\">自由摆放、组合，再把想留下的内容存成资源。</p><ol><li><h3>先写、再摆</h3><p>双击空白处写便签，把图片、文件和表格放在想法旁边。空白页也可先试用公开示例。</p></li><li><h3>把这次用好的收进库</h3><p>选中一块或一组，点“保存到库”，或按 Ctrl+Shift+L。内容和其中的连线可以一起留下。</p></li><li><h3>下次取出副本，继续写</h3><p>打开另一张白板，在内容库勾选需要的内容，点“放入所选”；也可预览后只挑其中几块。原白板和库中原件保留，可以分别修改。</p></li></ol><div class=\"help-origin-choice\"><h3>更新哪一份，由你决定</h3><p>从副本的“来源与版本”查看具体差异，再选择更新库中原件或当前副本。</p></div></section>";body.prepend(core.firstElementChild);
  const details=document.createElement('details'),summary=document.createElement('summary');details.className='help-reuse-details';summary.textContent='全部操作说明与恢复';original.before(details);details.append(summary,original);
  const library=document.createElement('button');library.type='button';library.textContent='打开内容库';library.onclick=()=>{$('dialog').close();showWorkspaceTab('assetPane')};$('dialogActions').append(library);
  const dialog=$('dialog');dialog.classList.add('help-reuse-dialog');onDialogDismiss(()=>dialog.classList.remove('help-reuse-dialog'));body.scrollTop=0;dialog.scrollTop=0;
 };

 $('help').onclick=wfHelp;
 if($('workspaceGuide'))$('workspaceGuide').onclick=wfHelp;
 // Unspecified new notes use nearby space. Explicit points and old papers stay literal.
 function newContentRect(base,{readingColumn=false}={}){
  const original=base;
  const {w,h}=base,v=view(),box=canvas.getBoundingClientRect();
  if(![base.x,base.y,w,h,v.z].every(Number.isFinite)||w<=0||h<=0||v.z<=0)return base;
  const gap=window.whiteboardNavigation?.read?.().gap??32;
  const valid=n=>[n.x,n.y,n.w,n.h].every(Number.isFinite)&&n.w>0&&n.h>0;
  const inside=(a,b)=>a.x>=b.x&&a.y>=b.y&&a.x+a.w<=b.x+b.w&&a.y+a.h<=b.y+b.h;
  // Match the original top-left group ownership; never leave that group to find space.
  const frames=board.nodes.filter(n=>n.type==='frame'&&valid(n));
  const container=frames.filter(f=>base.x>=f.x&&base.x<f.x+f.w&&base.y>=f.y&&base.y<f.y+f.h).sort((a,b)=>a.w*a.h-b.w*b.h)[0];
  const visible={x:(16-v.x)/v.z,y:(64-v.y)/v.z,w:Math.max(0,(box.width-32)/v.z),h:Math.max(0,(box.height-128)/v.z)};
  // Keep a new document's reading edge visible without shrinking its paper.
  if(readingColumn){const aligned={...base,x:Math.max(visible.x,Math.min(base.x,visible.x+Math.max(0,visible.w-w)))};if(!container||inside(aligned,container))base=aligned}
  const obstacles=board.nodes.filter(n=>valid(n)&&(n.type!=='frame'||n!==container&&!(container&&inside(container,n))));
  const collides=r=>obstacles.some(n=>r.x<n.x+n.w+gap&&r.x+r.w+gap>n.x&&r.y<n.y+n.h+gap&&r.y+r.h+gap>n.y);
  if(!collides(base))return base;
  const anchor=board.nodes.find(n=>selected.has(n.id)&&n.type!=='frame'&&valid(n))||base;
  // Bounded local search: no distant jumps, global reflow or changes to authored geometry.
  const near=obstacles.filter(n=>Math.abs(n.x-base.x)<=box.width/v.z+w*2&&Math.abs(n.y-base.y)<=box.height/v.z+h*2)
   .sort((a,b)=>Math.hypot(a.x-anchor.x,a.y-anchor.y)-Math.hypot(b.x-anchor.x,b.y-anchor.y)).slice(0,32);
  let best;
  for(const n of [anchor,...near])for(const [x,y] of [[n.x+n.w+gap,n.y],[n.x,n.y+n.h+gap],[n.x-w-gap,n.y],[n.x,n.y-h-gap]]){
   const r={x,y,w,h};
   if(container&&!inside(r,container)||Math.abs(x-base.x)>box.width/v.z+w||Math.abs(y-base.y)>box.height/v.z+h||collides(r))continue;
   const overflowX=Math.max(0,visible.x-x,x+(readingColumn?Math.min(w,visible.w):w)-visible.x-visible.w)/Math.max(1,visible.w);
   const overflowY=Math.max(0,visible.y-y,y+h-visible.y-visible.h)/Math.max(1,visible.h);
   const distance=((x+w/2-anchor.x-anchor.w/2)/(w+gap))**2+((y+h/2-anchor.y-anchor.h/2)/(h+gap))**2;
   const score=distance+2*(overflowX**2+overflowY**2);
   const rank=readingColumn?overflowX:0;
   if(!best||rank<best.rank-1e-6||Math.abs(rank-best.rank)<=1e-6&&score<best.score)best={r,score,rank};
  }
  return best?best.r:original;
 }
 function newNotePoint(data){
  const p=center(),rect=newContentRect({x:p.x-150,y:p.y-50,w:Number(data.w)||300,h:Number(data.h)||120});
  return{x:rect.x+150,y:rect.y+50};
 }
 const spaceAware=new WeakSet();
 function installNewPaperSpace(){
  const create=addNote;if(spaceAware.has(create))return;
  const next=function(p,data={}){
   if(p===undefined&&(!data.type||data.type==='note')&&!Object.hasOwn(data,'x')&&!Object.hasOwn(data,'y')){
    cancelCanvasGesture();p=newNotePoint(data);
   }
   return create.call(this,p,data);
  };
  spaceAware.add(next);addNote=next;
 }
 installNewPaperSpace();
 // Size/editor decorators later supply default points too. Keep unspecified
 // intent after each script, including before a delayed optional tail arrives.
 const afterScript=event=>{if(event.target instanceof HTMLScriptElement)installNewPaperSpace()};
 if(document.readyState==='loading'){
  document.addEventListener('load',afterScript,true);
  document.addEventListener('DOMContentLoaded',()=>{document.removeEventListener('load',afterScript,true);installNewPaperSpace()},{once:true});
 }
 window.whiteboardExperience={fileFrame,fitBlock,referenceDialog,importOptions,composeAI:()=>whiteboardAI.compose(),parseProposal,newContentRect};
 if(board)mountBlocks();
})();
