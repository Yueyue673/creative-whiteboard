
// Canvas tabs and the shared explorer have separate views of the same content model.
(() => {
 if(parent===window||new URLSearchParams(location.search).get('pane')!=='1')return;
 const params=new URLSearchParams(location.search),explorer=params.get('explorer')==='1';
 if(explorer&&['manager','assetPane','outline'].includes(params.get('panel')))workspaceTab=params.get('panel');
 document.documentElement.classList.add('embedded-pane',explorer?'explorer-pane':'canvas-pane');
 const style=document.createElement('style');style.textContent='.embedded-pane body>header{display:none!important}.embedded-pane main{height:100dvh!important}.embedded-pane #workspaceSidebar{top:0!important}.canvas-pane #workspaceSidebar{display:none!important}.embedded-pane #windowWorkspace,.embedded-pane #hint{display:none!important}.explorer-pane #canvas,.explorer-pane #editor{display:none!important}.explorer-pane #workspaceSidebar{position:absolute!important;inset:0 auto auto 0!important;width:100%!important;height:calc(100dvh / var(--interface-scale,1))!important;min-width:0!important;max-width:none!important;border:0!important;resize:none!important;transform:none!important;zoom:var(--interface-scale,1)!important}.explorer-pane .workspace-tabs{margin-top:6px!important}.explorer-pane .sidebar-top{display:none!important}';document.head.append(style);
 $('workspaceSidebar').hidden=!explorer;
 // Canvas panes never display this sidebar; their shared explorer renders its own live outline.
 if(!explorer)renderOutline=()=>{};
 const send=(type,extra={})=>parent.postMessage({type,...extra},location.origin);
 const parentHasDialog=()=>{try{return !!parent.document.querySelector('dialog[open]')}catch{return false}};
 function syncDialogClosing(sync){
  const dialog=$('dialog'),close=dialog.close;
  dialog.close=function(...args){
   if(this.open)document.documentElement.classList.remove('pane-dialog-open');
   try{return close.apply(this,args)}finally{sync()}
  };
  // Original dismissal cleanups restore focus synchronously; expose their source first.
  dialog.addEventListener('close',sync,true);
 }
 let visible=true,reporting=false,lastState='',listeningVisible=false;
 let editingPlace=null;
 function captureEditingPlace(field=document.activeElement){
  if(!field?.closest('.live-layout')||!field.matches('input,textarea')||field.readOnly||field.disabled)return;
  editingPlace={field,boardId,editorId,value:field.value,start:field.selectionStart,end:field.selectionEnd,direction:field.selectionDirection,top:field.scrollTop,left:field.scrollLeft};
 }
 function restoreEditingPlace(){
  const place=editingPlace,field=place?.field;
  if(!place||place.boardId!==boardId||place.editorId!==editorId||!field.isConnected||field.closest('[hidden]')||field.readOnly||field.disabled||field.value!==place.value)return false;
  field.focus({preventScroll:true});if(Number.isInteger(place.start)&&Number.isInteger(place.end))field.setSelectionRange(place.start,place.end,place.direction);field.scrollTop=place.top;field.scrollLeft=place.left;return true;
 }
 // A parent picker can move focus before the iframe becomes hidden. Retain the
 // mounted original while it is still active, including native range changes.
 document.addEventListener('focusin',event=>{if(event.target===canvas)editingPlace=null;else captureEditingPlace(event.target)});
 document.addEventListener('input',event=>captureEditingPlace(event.target));
 document.addEventListener('selectionchange',()=>captureEditingPlace());

 function state(){return {boardId,name:board?.name||'',folder:board?.folder||'',dirty:!!dirty,blocked:!!blocked,saving:!!savePromise,loading:!!loading,pendingImports:window.whiteboardImports?.pendingCanvas()||false,contentDirty,savingContent,saveError,loadTargetId,loadError,loadErrorCode,revision:contentRevision}}
 function report(){if(explorer||reporting)return;reporting=true;queueMicrotask(()=>{reporting=false;const next=state(),key=JSON.stringify(next);if(key===lastState)return;lastState=key;send('pane-state',{state:next})})}
 const initialLoad=loadBoard;loadBoard=async function(id,options){if(explorer||board&&boardId&&id!==boardId){$('boards').value=boardId;send(explorer?'explorer-open':'pane-open',{boardId:id});return false}const loaded=await initialLoad(id,options);if(explorer)await showWorkspaceTab(workspaceTab);else report();return loaded};
 // Reuse successful native catalog reads/writes. Only names, IDs and parents
 // cross the shell boundary; document bodies and mounted editors stay here.
 const listWithLocations=listBoards,loadWithLocations=loadFolders,saveWithLocations=saveFolders;
 listBoards=async function(){const result=await listWithLocations();send('pane-board-locations',{boards:boardList.map(b=>({id:b.id,name:b.name,folder:b.folder,count:b.count}))});return result};
 loadFolders=async function(){const result=await loadWithLocations();send('pane-board-locations',{folders:folderData.folders.map(f=>({id:f.id,name:f.name,parent:f.parent}))});return result};
 saveFolders=async function(next){const result=await saveWithLocations(next);if(result)send('pane-board-locations',{folders:folderData.folders.map(f=>({id:f.id,name:f.name,parent:f.parent}))});return result};
 const oldChange=change,oldPersist=persist;let savedLocation='';change=function(viewOnly=false){if(explorer)return;oldChange(viewOnly);report()};
 persist=async function(){
  if(explorer)return true;const source=board,id=boardId,owner=window.whiteboardHosted||null,key=()=>JSON.stringify([window.whiteboardHosted?.account?.id,window.whiteboardHosted?.workspace,window.whiteboardHosted?.base]),scope=key(),result=oldPersist();report();
  try{const ok=await result;if(ok&&board===source&&boardId===id&&board&&!dirty&&!blocked&&!loading&&owner===(window.whiteboardHosted||null)&&scope===key()&&!owner?.paused){const info={id,name:board.name,folder:board.folder||'',count:board.nodes.length},stamp=JSON.stringify(info);if(stamp!==savedLocation){savedLocation=stamp;send('pane-board-locations',{board:info})}}return ok}finally{report()}
 };
 function pauseMedia(doc=document){doc.querySelectorAll('audio,video').forEach(m=>m.pause());for(const frame of doc.querySelectorAll('iframe'))try{if(frame.contentDocument)pauseMedia(frame.contentDocument)}catch{}}
 if(explorer){
  const renameBefore=renameBoardEntry;
  renameBoardEntry=function(){
   const entry=boardEntry&&{...boardEntry},host=parent.whiteboardWorkspace;
   if(entry?.type!=='board')return renameBefore();
   const target=host.openBoardTarget(window,entry.id);if(!target)return renameBefore();
   if(target.ambiguous)return toast('这张白板有多个打开位置，请从对应标签核对后再改名。');
   if(target.loading)return toast('这张白板还在打开，请稍后再改名。');
   const inner=window.whiteboardHosted||null,outer=parent.whiteboardHosted||null,scopeKey=()=>JSON.stringify([window.whiteboardHosted?.account?.id,window.whiteboardHosted?.workspace,window.whiteboardHosted?.base,parent.whiteboardHosted?.account?.id,parent.whiteboardHosted?.workspace,parent.whiteboardHosted?.base]),scope=scopeKey();
   const owns=()=>inner===(window.whiteboardHosted||null)&&outer===(parent.whiteboardHosted||null)&&scope===scopeKey()&&!inner?.paused&&!outer?.paused&&inner?.role!=='viewer'&&outer?.role!=='viewer';
   const place={tabId:target.tabId,sourceTabId:target.sourceTabId,boardId:entry.id,expectedName:target.name};let busy=false;
   showDialog('<h2>重命名</h2><input id="nameInput" aria-label="名称" value="'+esc(target.name)+'"><p id="boardRenameError" role="status" hidden></p>',[['取消',()=>$('dialog').close()],['确定',async()=>{
    if(busy||!active())return;const name=input.value.trim();if(!name)return;busy=true;button.disabled=input.disabled=true;message.hidden=true;
    try{
     if(!owns()||parent.whiteboardWorkspace!==host||typeof host?.renameOpenBoard!=='function')throw Error('所属工作台已有变化，请保留名称并重新选择。');
     const result=await host.renameOpenBoard(window,place,name,()=>active()&&owns());place.expectedName=result.appliedName;
     if(!active()||!owns())return;
     if(!result.saved){message.textContent='名称仍保留，暂时未能保存。可以重试，或查看白板上的保存提示。';message.hidden=false;return}
     const item=boardList.find(row=>row.id===entry.id);if(item)item.name=name;renderFolders();$('dialog').close();
    }catch(error){if(active()){message.textContent=error.message;message.hidden=false}}
    finally{busy=false;if(input.isConnected)input.disabled=false;if(button.isConnected)button.disabled=false}
   }]]);
   const input=$('nameInput'),message=$('boardRenameError'),button=$('dialogActions').lastElementChild,active=()=>input.isConnected&&$('nameInput')===input&&$('dialog').open;
   input.focus();input.select();
  };
  $('boardRenameEntry').onclick=renameBoardEntry;
  const moveObjectBefore=moveBoardObject,moveEntryBefore=moveBoardEntry;
  const moveScope=()=>JSON.stringify([window.whiteboardHosted?.account?.id,window.whiteboardHosted?.workspace,window.whiteboardHosted?.base,parent.whiteboardHosted?.account?.id,parent.whiteboardHosted?.workspace,parent.whiteboardHosted?.base]);
  async function moveLiveBoard(entry,destination,target,valid){
   const host=parent.whiteboardWorkspace,inner=window.whiteboardHosted||null,outer=parent.whiteboardHosted||null,scope=moveScope(),revision=folderETag,from=folderSelected,pick=boardEntry&&{...boardEntry};
   const owns=()=>host===parent.whiteboardWorkspace&&inner===(window.whiteboardHosted||null)&&outer===(parent.whiteboardHosted||null)&&scope===moveScope()&&!inner?.paused&&!outer?.paused&&inner?.role!=='viewer'&&outer?.role!=='viewer';
   if(!owns()||!valid())throw Error('所属位置已有变化，请重新选择。');
   const response=await api('/api/folders'),folders=await response.json();if(!owns()||!valid())return {saved:false,cancelled:true};
   if(!Array.isArray(folders.folders))throw Error('暂时无法读取文件夹，请重试。');
   if(destination&&!folders.folders.some(folder=>folder.id===destination))throw Error('目标文件夹已移除，请重新选择位置。');
   const result=await host.moveOpenBoard(window,target,destination,()=>owns()&&valid());if(!result.saved||!owns())return result;
   const item=boardList.find(row=>row.id===entry.id);if(item)item.folder=destination;
   if(folderETag===revision){folderData=folders;folderETag=response.headers.get('ETag')}
   if(valid()&&folderSelected===from&&boardEntry?.id===pick?.id&&boardEntry?.type===pick?.type&&document.hasFocus()){enterBoardFolder(destination);toast('已移到 '+(folderPath(destination)||'我的白板'))}
   return result;
  }
  function moveTarget(entry){
   if(entry?.type!=='board')return null;const target=parent.whiteboardWorkspace.openBoardTarget(window,entry.id);
   if(target?.ambiguous)throw Error('这张白板有多个打开位置，请从对应标签核对后再移动。');if(target?.loading)throw Error('这张白板还在打开，请稍后再移动。');
   return target&&{...target,boardId:entry.id,expectedFolder:target.folder};
  }
  moveBoardObject=async function(entry,destination){
   try{const target=moveTarget(entry);if(!target)return moveObjectBefore(entry,destination);const result=await moveLiveBoard(entry,destination,target,()=>true);if(!result.saved&&!result.cancelled)toast('移动尚未保存，当前内容保留。请先处理白板上的保存提示。');return result.saved}catch(error){toast(error.message);return false}
  };
  moveBoardEntry=function(){
   if(!boardEntry)return;const entry={...boardEntry};let target;try{target=moveTarget(entry)}catch(error){toast(error.message);return}if(!target)return moveEntryBefore();
   const host=parent.whiteboardWorkspace,scope=moveScope();let busy=false;
   showDialog('<h2>选择目标文件夹</h2><select id="entryDestination"><option value="">我的白板</option>'+folderData.folders.map(folder=>'<option value="'+esc(folder.id)+'">'+esc(folderPath(folder.id))+'</option>').join('')+'</select><p id="boardMoveError" role="status" hidden></p>',[['取消',()=>$('dialog').close()],['移动',async()=>{
    if(busy||!active())return;busy=true;button.disabled=input.disabled=true;message.hidden=true;
    try{if(host!==parent.whiteboardWorkspace||scope!==moveScope())throw Error('所属位置已有变化，请重新选择。');const result=await moveLiveBoard(entry,input.value,target,()=>active()&&scope===moveScope());if(result.appliedFolder!==undefined)target.expectedFolder=result.appliedFolder;if(!active())return;if(result.saved)$('dialog').close();else if(!result.cancelled){message.textContent='移动尚未保存，所选位置保留。可以重试，或查看白板上的保存提示。';message.hidden=false}}
    catch(error){if(active()){message.textContent=error.message;message.hidden=false}}
    finally{busy=false;if(input.isConnected)input.disabled=false;if(button.isConnected)button.disabled=false}
   }]]);
   const input=$('entryDestination'),message=$('boardMoveError'),button=$('dialogActions').lastElementChild,active=()=>input.isConnected&&$('entryDestination')===input&&$('dialog').open;
   input.value=target.folder;input.focus();
  };
  $('boardMoveEntry').onclick=moveBoardEntry;
  document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Tab'&&!e.isComposing&&!document.querySelector('dialog[open]')){e.preventDefault();e.stopImmediatePropagation();send('explorer-shortcut',{reverse:e.shiftKey})}},true);
  drawNodes=()=>{}; // This document presents lists, never a second hidden canvas.
  const show=showWorkspaceTab;showWorkspaceTab=async function(panel){const pending=show(panel);$('workspaceSidebar').hidden=false;send('explorer-panel',{panel});await pending};
  toggleSidebar=()=>send('explorer-toggle');$('sidebarToggle').onclick=toggleSidebar;
  const placements=new Map(),returnRequests=new WeakMap();let placementPending=false,previewDestination=null,previewDestinationEpoch=0;
  const ownsPreview=scope=>scope&&previewDestination===scope&&$('dialog').open&&scope.preview.isConnected&&$('pieceList')===scope.preview;
  const placementDestination=()=>ownsPreview(previewDestination)?previewDestination.target:parent.whiteboardLibraryTransfer?.destination();
  window.addEventListener('message',e=>{
   if(e.source!==parent||e.origin!==location.origin||e.data?.type!=='explorer-place-result')return;
   const request=placements.get(e.data.requestId);if(!request)return;
   placements.delete(e.data.requestId);placementPending=false;
   request.buttons.forEach(({button,disabled})=>{if(button.isConnected)button.disabled=disabled});
   if(e.data.error){if(request.position)request.position._insertionError=e.data.error;toast(e.data.error)}if(Array.isArray(e.data.ids)&&e.data.ids.length){wfRecordLibraryUse(request.assetIds);returnRequests.set(e.data.ids,e.data.requestId)}request.resolve(e.data.ids||false);
  });
  commitLibraryBatch=function(items,position,destination=placementDestination()){
   if(placementPending){toast('上一批内容还在添加，请稍候。');return Promise.resolve(false)}
   if(!items.length){toast('没有可添加的内容');return Promise.resolve(false)}
   placementPending=true;const requestId=uid(),buttons=[...$('dialogActions').querySelectorAll('button')].filter(button=>button.hasAttribute('data-library-place')||button.hasAttribute('data-library-destination')||['添加整个组合','添加选中内容'].includes(button.textContent)).map(button=>({button,disabled:button.disabled}));
   buttons.forEach(({button})=>button.disabled=true);
   const returnContext=$('dialog').open&&$('pieceList')?parent.whiteboardWorkspace?.captureInsertionReturn?.():null;return new Promise(resolve=>{placements.set(requestId,{resolve,buttons,position,assetIds:items.filter(item=>Array.isArray(item.bundle?.nodes)&&item.bundle.nodes.length).map(item=>item.asset?.id)});send('explorer-place',{items,position,requestId,destination,returnContext})});
  };
  selectNode=function(id){send('explorer-focus',{nodeId:id})};focusNode=function(n){if(n)send('explorer-focus',{nodeId:n.id})};
  activateOutlineEntry=(kind,id)=>send('explorer-outline-action',{kind,id,boardId});
  const captureAssets=renderAssets;renderAssets=function(){captureAssets();queueMicrotask(()=>send('explorer-selection',{ids:[...assetSelected],folder:assetFolder}))};
  const saveCatalog=saveAssets;saveAssets=async function(next){const ok=await saveCatalog(next);if(ok)send('explorer-catalog');return ok};
  $('assetList').addEventListener('click',()=>queueMicrotask(()=>send('explorer-selection',{ids:[...assetSelected],folder:assetFolder})));
  function updateBoardLocation(info){
   const row=boardList.find(item=>item.id===info?.id);if(!row||typeof info.name!=='string'||typeof info.folder!=='string'||!Number.isInteger(info.count)||info.count<0)return;
   if(row.name===info.name&&(row.folder||'')===info.folder&&row.count===info.count)return;Object.assign(row,info);if(workspaceTab==='manager')renderFolders();
  }
  window.whiteboardExplorer={updateBoardLocation,show:showWorkspaceTab,revealAsset:revealLibraryItem,pending:()=>window.whiteboardImports?.pending()||false,selection:()=>({ids:[...assetSelected],folder:assetFolder,panel:workspaceTab}),setBoard:snapshot=>{board=snapshot?clone(snapshot.board):{format:'creative-board',version:1,name:'',folder:'',nodes:[],edges:[],view:{x:0,y:0,z:1}};boardId=snapshot?.boardId||'';selected=new Set(snapshot?.selected||[]);if(workspaceTab==='outline')renderOutline();window.dispatchEvent(new Event('creative-research-context'))},refresh:async()=>{await loadFolders();await listBoards();await loadAssets()}};
  whiteboardExplorer.placementDestination=placementDestination;
  whiteboardExplorer.refreshLibrary=()=>loadAssets({redraw:false});
  const previewWithDestination=previewAsset;
  previewAsset=async function(id){
   const epoch=++previewDestinationEpoch;await previewWithDestination(id);
   if(epoch!==previewDestinationEpoch||!$('dialog').open||!$('pieceList')||typeof parent.whiteboardLibraryTransfer?.chooseDestination!=='function'||typeof parent.whiteboardLibraryTransfer?.destinationName!=='function')return;
   const place=$('dialogActions').querySelector('[data-library-place]');if(!place)return;
   const scope={preview:$('pieceList'),target:parent.whiteboardLibraryTransfer?.destination()||null};previewDestination=scope;
   const row=document.createElement('div'),label=document.createElement('span'),button=document.createElement('button');row.className='reuse-destination';label.textContent='放到';button.type='button';button.dataset.libraryDestination='';row.append(label,button);place.before(row);
   const paint=()=>{const name=parent.whiteboardLibraryTransfer?.destinationName(scope.target)||'选择白板';button.textContent=name+' ▾';button.title=name;button.setAttribute('aria-label','选择放入的白板，当前：'+name)};paint();
   button.onclick=async()=>{
    if(!ownsPreview(scope)||placementPending||parentHasDialog())return;
    const wasDisabled=place.disabled;place.disabled=true;button.disabled=true;
    try{const target=await parent.whiteboardLibraryTransfer.chooseDestination(window);if(!ownsPreview(scope))return;if(target)scope.target=target;paint()}
    catch(error){if(ownsPreview(scope))toast(error.message)}
    finally{if(ownsPreview(scope)){place.disabled=wasDisabled;button.disabled=false;button.focus({preventScroll:true})}}
   };
   onDialogDismiss(()=>{if(previewDestination===scope)previewDestination=null});
  };
  whiteboardExplorer.revealInserted=ids=>{const requestId=returnRequests.get(ids);if(!requestId)return;returnRequests.delete(ids);send('explorer-reveal-insertion',{requestId})};
  whiteboardExplorer.command=async function(name,extra={}){
   if(name==='ai'){
    await loadAssets();assetSelected=new Set(extra.libraryIds||[]);await whiteboardAI.compose();
    if(extra.scope==='library'&&$('aiTaskScope')){$('aiTaskScope').value='library';$('aiTaskScope').dispatchEvent(new Event('change'))}
   }else if(name==='help')wfHelp();else if(name==='search')wfOpenSearch();else if(name==='recovery')await wfRecovery(boardId?'board':'library');
  };
  askCollectSelection=()=>send('explorer-command',{command:'collect'});
  const oldNew=newBoard;newBoard=async name=>{if(board){send('explorer-create',{name,folder:folderSelected});return}return oldNew(name)};
  let modal=false;const syncDialog=()=>{const next=!!document.querySelector('dialog[open]');document.documentElement.classList.toggle('pane-dialog-open',next);if(next!==modal){modal=next;send('explorer-dialog',{open:modal})}};
  new MutationObserver(syncDialog).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});syncDialogClosing(syncDialog);syncDialog();
  const modalStyle=document.createElement('style');modalStyle.textContent='.explorer-pane.pane-dialog-open body{background:transparent!important}.explorer-pane.pane-dialog-open main{visibility:hidden}.explorer-pane.pane-dialog-open{background:transparent}';document.head.append(modalStyle);
 }else{
  let modal=false,fullWindow=false,readingButton=null,restoreAfterLayout=false;
  function reportReading(){send('pane-dialog',{open:modal,fullWindow})}
  const syncDialog=()=>{
   const dialog=$('dialog'),next=dialog.open&&dialog.classList.contains('immersive-dialog');document.documentElement.classList.toggle('pane-dialog-open',next);
   if(listeningVisible&&dialog.open&&!next)send('pane-listening-end');
   if(next===modal)return;modal=next;fullWindow=false;restoreAfterLayout=false;
   if(modal){
    const heading=dialog.querySelector('.immersive-heading'),actions=heading?.querySelector('div');
    if(actions){const button=document.createElement('button');button.id='readingFullWindow';button.type='button';button.textContent='全屏';button.hidden=true;readingButton=button;actions.prepend(button);
     button.onpointerdown=()=>captureEditingPlace();
     button.onclick=()=>{if(readingButton!==button||!button.isConnected||!modal||!dialog.open||heading!==dialog.querySelector('.immersive-heading'))return;fullWindow=!fullWindow;restoreAfterLayout=true;reportReading()};
    }
   }else{readingButton=null}
   reportReading();
  };
  window.addEventListener('message',e=>{
   if(e.source!==parent||e.origin!==location.origin||e.data?.type!=='pane-reading-layout'||!modal||!readingButton?.isConnected)return;
   const button=readingButton;button.hidden=!e.data.split;button.textContent=e.data.fullWindow?'返回分栏':'全屏';button.setAttribute('aria-label',e.data.fullWindow?'返回分栏编辑':'全屏编辑');
   button.closest('.immersive-heading')?.classList.toggle('reading-switchable',!!e.data.split);
   if(restoreAfterLayout){restoreAfterLayout=false;requestAnimationFrame(()=>{if(readingButton===button&&modal&&document.hasFocus())restoreEditingPlace()})}
  });
  new MutationObserver(syncDialog).observe($('dialog'),{attributes:true,attributeFilter:['open','class']});syncDialogClosing(syncDialog);syncDialog();
  // The existing dialog observer owns this state; avoid a root :has() query on every content mutation.
  const modalStyle=document.createElement('style');modalStyle.textContent='.canvas-pane.pane-dialog-open body{background:transparent!important}.canvas-pane.pane-dialog-open main{visibility:hidden}.canvas-pane.pane-dialog-open{background:transparent}';document.head.append(modalStyle);
  toggleSidebar=()=>send('pane-sidebar');showWorkspaceTab=async panel=>send('pane-sidebar',{panel});revealLibraryItem=async id=>{const host=parent.whiteboardWorkspace;if(typeof host?.revealAsset==='function')return host.revealAsset(id,window);send('pane-sidebar',{panel:'assetPane'})};$('sidebarToggle').onclick=toggleSidebar;
  const sidebarObserver=new MutationObserver(()=>{if(!$('workspaceSidebar').hidden)$('workspaceSidebar').hidden=true});sidebarObserver.observe($('workspaceSidebar'),{attributes:true,attributeFilter:['hidden']});
  function setListening(next,height=152){const measured=Number(height);document.documentElement.style.setProperty('--writing-reference-height',(Number.isFinite(measured)&&measured>0?Math.round(measured):152)+'px');if(listeningVisible===next)return;listeningVisible=next;document.documentElement.classList.toggle('listening-writing',next)}
  function canvasReady(){
   if(!visible||frameElement?.hidden||parentHasDialog())return Promise.resolve(false);
   const deadline=performance.now()+1500;let prior='';return new Promise(resolve=>{const check=()=>{if(!visible||frameElement?.hidden||parentHasDialog())return resolve(false);if(performance.now()>deadline)return resolve(false);if(modal||frameElement?.classList.contains('pane-modal')){requestAnimationFrame(check);return}const size=canvas.clientWidth+':'+canvas.clientHeight;if(size===prior)return resolve(true);prior=size;requestAnimationFrame(check)};requestAnimationFrame(check)});
  }
  const closedViewScope=()=>window.whiteboardHosted?String(whiteboardHosted.account.id)+':'+whiteboardHosted.workspace:'local';
  function captureClosedView(){
   if(!board||loading||dirty||savePromise||blocked||saveError||etag==='new'||window.whiteboardImports?.pendingCanvas())return null;
   captureEditingPlace();captureReading();pauseMedia();
   const place=editingPlace,field=place?.field,live=place?.editorId===editorId&&field?.isConnected;
   const selector=live&&(window.whiteboardNoteEditor?.fieldSelector?.(field)||(field.id?'#'+CSS.escape(field.id):field.dataset.row!==undefined&&field.dataset.col!==undefined?'[data-row="'+field.dataset.row+'"][data-col="'+field.dataset.col+'"]':field.dataset.column!==undefined?'[data-column="'+field.dataset.column+'"]':null));
   const root=editorId?document.querySelector('.inner.live-layout'):null,area=root?.querySelector('.edit-scroll'),details=root?.querySelector('#inlineMeta');
   // Undo entries are immutable JSON snapshots. Keep their values, never a live
   // document, DOM input or asynchronous writer from the closed iframe.
   return {boardId,version:etag,scope:closedViewScope(),selected:[...selected],history:history.slice(),future:future.slice(),view:{...view()},width:canvas.clientWidth,height:canvas.clientHeight,editorId,
    writing:root?{expanded:!!whiteboardReading?.isEditing(),preview:root.querySelector('#notePreview')?.getAttribute('aria-pressed')==='true',details:!!details?.open,scroll:area?.scrollTop||0,detailsScroll:details?.scrollTop||0}:null,
    field:selector?{selector,value:field.value,start:field.selectionStart,end:field.selectionEnd,direction:field.selectionDirection,top:field.scrollTop,left:field.scrollLeft}:null,
    objectDraft:window.whiteboardCanvasObjects?.captureDraft?.()||null};
  }
  function restoreClosedView(place){
   if(!place||!board||loading||dirty||savePromise||blocked||saveError||place.boardId!==boardId||place.version!==etag||place.scope!==closedViewScope()||whiteboardHostedRoleIsReadOnly())return false;
   history=place.history.slice();future=place.future.slice();selected=new Set(place.selected.filter(id=>board.nodes.some(n=>n.id===id)));
   if(place.width===canvas.clientWidth&&place.height===canvas.clientHeight){Object.assign(view(),place.view);moveView()}
   if(place.editorId&&board.nodes.some(n=>n.id===place.editorId)){
    if(place.writing?.expanded)whiteboardReading.open(place.editorId);else openEditor(place.editorId);
    const root=document.querySelector('.inner.live-layout'),area=root?.querySelector('.edit-scroll'),details=root?.querySelector('#inlineMeta'),preview=root?.querySelector('#notePreview');
    if(place.writing&&details)details.open=place.writing.details;growContentFields(root);
    if(place.writing?.preview&&preview)preview.click();
    const field=root?.querySelector(place.field?.selector||':not(*)');
    if(field&&field.value===place.field.value){if(!field.hidden&&(!details?.contains(field)||details.open))field.focus({preventScroll:true});else preview?.focus({preventScroll:true});if(Number.isInteger(place.field.start)&&Number.isInteger(place.field.end))field.setSelectionRange(place.field.start,place.field.end,place.field.direction);field.scrollTop=place.field.top;field.scrollLeft=place.field.left;captureEditingPlace(field)}
    if(place.writing){if(area)area.scrollTop=place.writing.scroll;if(details)details.scrollTop=place.writing.detailsScroll}
   }
   else refreshSelectionUI();
   const restored=!place.objectDraft||!!window.whiteboardCanvasObjects?.restoreDraft?.(place.objectDraft);
   updateButtons();return restored;
  }
  function whiteboardHostedRoleIsReadOnly(){return window.whiteboardHosted?.role==='viewer'||window.whiteboardHosted?.paused}
  async function renameBoard(id,value){
   const name=typeof value==='string'?value.trim():'';
   if(!name||id!==boardId||!board||loading||blocked||whiteboardHostedRoleIsReadOnly())throw Error('当前白板尚未准备好，请保留名称并先处理白板上的提示。');
   if(board.name!==name){undoPoint();board.name=name;change();const option=$('boards').selectedOptions[0];if(option)option.textContent=name}
   return persist();
  }
  async function moveBoard(id,destination){
   if(typeof destination!=='string'||id!==boardId||!board||loading||blocked||whiteboardHostedRoleIsReadOnly())throw Error('当前白板尚未准备好，请先处理白板上的提示。');
   if((board.folder||'')!==destination){undoPoint();board.folder=destination;change()}
   return persist();
  }
  window.whiteboardPane={state,editingField:()=>editingPlace?.field||null,renameBoard,moveBoard,setListening,viewport:()=>({width:width||canvas.clientWidth,height:height||canvas.clientHeight}),canvasReady,selection:()=>[...selected],flush:()=>persist(),activateOutlineEntry:(kind,id)=>{if(kind==='focus')whiteboardPane.focusNode(id);else activateOutlineEntry(kind,id)},snapshot:()=>board?{board:clone(board),boardId,selected:[...selected]}:null,refreshLibrary:()=>loadAssets(),focus:()=>{if(parentHasDialog())return;if($('dialog').open){if(window.whiteboardCanvasObjects?.focusDraft?.())return;if($('dialog').classList.contains('immersive-dialog')&&!restoreEditingPlace())$('dialog').focus({preventScroll:true});return}if(restoreEditingPlace())return;const active=document.activeElement;if(active?.closest('.live-layout')&&active.matches('input,textarea,[contenteditable=true]')&&!active.readOnly){active.focus({preventScroll:true});return}canvas.tabIndex=-1;canvas.focus({preventScroll:true})},setVisible:next=>{if(visible&&!next){captureEditingPlace();captureReading();pauseMedia();persist().catch(()=>{})}visible=next},insertLibrary:async (items,position)=>{const targetId=boardId;if(!board||loading||blocked||saveError)throw Error('目标白板尚未准备好，请先处理提示。');await loadAssets();if(boardId!==targetId||loading||blocked||saveError)throw Error('目标白板状态已改变，内容尚未添加。');return commitLibraryBatch(items,position)},focusNode:id=>{const n=board?.nodes.find(n=>n.id===id);if(n){selected=new Set([id]);editorId=null;refreshSelectionUI();focusNode(n);report()}},command:async(name,extra={})=>{if(name==='sidebar')toggleSidebar();else if(name==='ai'){await loadAssets();assetSelected=new Set(extra.libraryIds||[]);$('aiWorkspace').click();if(extra.scope==='library'&&$('aiTaskScope')){$('aiTaskScope').value='library';$('aiTaskScope').dispatchEvent(new Event('change'))}}else if(name==='settings')whiteboardAppearance.open();else if(name==='board-links')return whiteboardNoteEditor.openBoardLinks();else if(name==='help')wfHelp();else if(name==='search')wfOpenSearch();else if(name==='recovery')await wfRecovery();else if(name==='rename')$('rename').click();else if(name==='group')groupSelection();else if(name==='collect'){assetFolder=extra.folder||'';askCollectSelection()}else if(name==='export')exportJSON();else if(name==='markdown')exportMarkdown()}};
  whiteboardPane.captureClosedView=captureClosedView;whiteboardPane.restoreClosedView=restoreClosedView;
  // Keep a fully visible selection in the same relative space when opening a
  // sidebar or a second pane. Neutral and intentionally cropped views keep
  // their existing centre, as does the relationship overview. Neither the
  // authored geometry nor zoom changes.
  function resizeViewAxis(axis,before,after,start,size){
   const v=view(),extent=size*v.z,leading=start*v.z+v[axis],oldRoom=before-extent-32,newRoom=after-extent-32;
   if(oldRoom>0&&newRoom>0&&leading>=16&&leading+extent<=before-16)return 16+(leading-16)*newRoom/oldRoom-start*v.z;
   return v[axis]+(after-before)/2;
  }
  // A lone visible reading target may retain its entry while its pane changes.
  // Deliberately empty/cropped views and explicit selections keep their old rules.
  function loneReadingBlock(beforeWidth,beforeHeight){
   if(!board||loading||gesture||canvas.classList.contains('space-overview'))return null;
   const v=view();let found=null;
   for(const n of board.nodes){
    if(n.type==='frame'||!(n.w>0&&n.h>0))continue;
    const left=n.x*v.z+v.x,top=n.y*v.z+v.y,w=n.w*v.z,h=n.h*v.z;
    const overlapX=Math.min(beforeWidth,left+w)-Math.max(0,left),overlapY=Math.min(beforeHeight,top+h)-Math.max(0,top);
    if(overlapX<=0||overlapY<=0)continue;
    if(found)return null;found={node:n,left,top,w,h,overlapX,overlapY};
   }
   return found&&found.left>=0&&found.top>=0&&found.overlapX>=Math.min(beforeWidth,found.w)/2&&found.overlapY>=Math.min(beforeHeight,found.h)/2?found.node:null;
  }
  function readingViewAxis(axis,before,after,start,size){
   const v=view(),extent=size*v.z,leading=start*v.z+v[axis];
   if(extent+32>after)return Math.max(16,Math.min(leading,Math.max(16,after-44)))-start*v.z;
   return Math.max(16,Math.min(leading,after-extent-16))-start*v.z;
  }
  // Dialogs temporarily fill the window; retain the original pane size and camera until they return.
  let width=0,height=0,timer;new ResizeObserver(entries=>{const r=entries[0].contentRect;if(modal||frameElement?.classList.contains('pane-modal')||r.width<1||r.height<1)return;const dx=r.width-width,dy=r.height-height;if(Math.abs(dx)<.01&&Math.abs(dy)<.01)return;if(board&&width&&height){
   const explicit=!loading&&!gesture&&!canvas.classList.contains('space-overview')?board.nodes.filter(n=>selected.has(n.id)):[],reading=explicit.length?null:loneReadingBlock(width,height),chosen=explicit.length?explicit:reading?[reading]:[],x=chosen.length?Math.min(...chosen.map(n=>n.x)):0,y=chosen.length?Math.min(...chosen.map(n=>n.y)):0,w=chosen.length?Math.max(...chosen.map(n=>n.x+n.w))-x:0,h=chosen.length?Math.max(...chosen.map(n=>n.y+n.h))-y:0;
   const script=$('storyScripts');
   const label=script&&!script.hidden&&explicit.length===1&&explicit[0].storyRole==='part'&&
    $('nodes').querySelector('[data-id="'+CSS.escape(explicit[0].id)+'"] .story-part-tab');
   // A Part can cover a whole subtree. Keep its visible title in the writing
   // pane when the script opens, even if its full container is wider than the pane.
   const rect=label&&label.getBoundingClientRect(),v=view();
   const canvasRect=rect&&canvas.getBoundingClientRect();
   const left=rect&&rect.left-canvasRect.left,top=rect&&rect.top-canvasRect.top;
   if(rect&&left<width&&left+rect.width>0&&top<height&&top+rect.height>0){
    v.x=readingViewAxis('x',width,r.width,(left-v.x)/v.z,rect.width/v.z);
    v.y=readingViewAxis('y',height,r.height,(top-v.y)/v.z,rect.height/v.z);
   }else{
    view().x=chosen.length?(reading?readingViewAxis('x',width,r.width,x,w):resizeViewAxis('x',width,r.width,x,w)):view().x+dx/2;view().y=chosen.length?(reading?readingViewAxis('y',height,r.height,y,h):resizeViewAxis('y',height,r.height,y,h)):view().y+dy/2;
   }
   moveView();window.whiteboardNavigation?.revealCaret?.(document.activeElement);clearTimeout(timer);timer=setTimeout(()=>{if(board&&!loading)change(true)},250)
  }width=r.width;height=r.height}).observe(canvas);
  document.addEventListener('pointerdown',()=>{send('pane-active');queueMicrotask(report)},true);document.addEventListener('creative-board-pan-start',()=>send('pane-active'));document.addEventListener('creative-document-active',()=>send('pane-active'));
  document.addEventListener('keydown',e=>{send('pane-active');if((e.ctrlKey||e.metaKey)&&e.key==='Tab'&&!e.isComposing&&!document.querySelector('dialog[open]')){e.preventDefault();e.stopImmediatePropagation();send('pane-shortcut',{reverse:e.shiftKey})}},true);
  if($('windowWorkspace'))$('windowWorkspace').onclick=()=>send('pane-split');
  window.addEventListener('creative-board-loading',report);window.addEventListener('creative-import-state',report);if(board)report();
 }
 // Reveal the original layout when its owner is ready; later optional programs
 // and pending data must not block controls that are already usable.
 send('pane-ready');
})();
