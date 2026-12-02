// One explorer for the whole window; the canvas remains responsible for editing.
(() => {
 let open=false,panel='manager',explorerFrame=null,outlineTimer,libraryIds=[],folder='',drag=false,dragWidth=null,sizeFrame=0,lastOutlineKey='',compact=false,compactLibrary=false;
 try{const p=JSON.parse(localStorage.getItem('creative-sidebar-state')||'{}');open=!!p.open;panel=['manager','assetPane','outline'].includes(p.tab)?p.tab:'manager'}catch{}
 const host=$('globalExplorer'),work=$('workspace'),sidebarIcon=$('openBoards').innerHTML,readingModes=new WeakMap();
 let listening=null,explorerModal=false;
 // An expanded paper belongs to its pane. Full-window focus remains an explicit choice.
 function readingLayout(){
  const referenceHeight=listening?.compact?host.getBoundingClientRect().height:152;
  for(const frame of frames.values()){
   frame.contentWindow.whiteboardPane?.setListening?.(!!listening?.compact,referenceHeight);
   const mode=readingModes.get(frame),fullWindow=!!mode?.open&&(!model.split||mode.fullWindow);
   frame.classList.toggle('pane-modal',fullWindow);
   if(!mode?.open)continue;
   const key=JSON.stringify([model.split,fullWindow]);if(mode.reported===key)continue;mode.reported=key;
   frame.contentWindow.postMessage({type:'pane-reading-layout',split:model.split,fullWindow},location.origin);
  }
 }
 const explorer=()=>explorerFrame?.contentWindow.whiteboardExplorer;
 const shown=()=>!listening&&open&&(!compact||compactLibrary);
 function canListen(source){const tab=current(),state=pane(tab)?.state();return source===explorerFrame?.contentWindow&&!!tab&&state?.boardId===tab.boardId&&!state.loading&&!state.loadError}
 function writingTarget(){
  if(!listening)return;
  const tab=current(),state=pane(tab)?.state();
  listening.session.setWritingTarget?.(!tab?{text:'打开白板',disabled:false}:state?.loadError?{text:'白板未打开',disabled:true}:!canListen(listening.source)?{text:'正在打开…',disabled:true}:{text:'继续写',disabled:false});
 }
 function setListening(source,session,next){
  if(source!==explorerFrame?.contentWindow||!session?.current?.()||listening&&listening.session!==session||!listening&&!canListen(source))return false;
  listening={source,session,compact:!!next};invalidateReturn();sizing();return true;
 }
 function resumeWriting(source,session){
  if(!listening||listening.source!==source||listening.session!==session||!listening.compact||document.querySelector('dialog[open]'))return false;
  if(!current()){picker(model.side).catch(error=>toast(error.message));return true}
  if(!canListen(source))return false;
  pane(current()).focus();return true;
 }
 function endListening(source,session){
  if(!listening||listening.source!==source||listening.session!==session)return;
  const returning=document.activeElement===explorerFrame;listening=null;open=false;compactLibrary=false;sizing();localStorage.setItem('creative-sidebar-state',JSON.stringify({open,tab:panel}));
  // Replacing a preview still has an open source dialog. Only a completed exit
  // returns to writing; a late close from an older session cannot claim focus.
  if(returning&&!source.document.querySelector('dialog[open]')&&!document.querySelector('dialog[open]'))pane(current())?.focus();
 }
 // Initial explorer readiness ends an old insertion-return scope, but belongs to
 // the explicit library navigation that requested this first load.
 let returnEpoch=0,libraryRevealEpoch=0;
 const invalidateReturn=reason=>{returnEpoch++;if(reason!=='explorer-ready')libraryRevealEpoch++};
 const returnScope=()=>JSON.stringify([panel,explorer()?.selection(),explorerFrame?.contentDocument?.getElementById('assetSearch')?.value]);
 let settingsPlace=null;const settingsDocuments=new WeakSet();
 function rememberSettingsFrame(frame){
  if(!frame||(frame!==explorerFrame&&![...frames.values()].includes(frame))||document.activeElement!==frame)return;
  const doc=frame.contentDocument,field=doc?.activeElement;if(!field||field===doc.body)return;
  settingsPlace={frame,doc,field,tabId:current()?.id,source:frame===explorerFrame?null:frame.contentWindow.whiteboardPane?.state()?.boardId,modal:doc.querySelector('dialog[open]'),value:typeof field.value==='string'?field.value:null,range:Number.isInteger(field.selectionStart)?{start:field.selectionStart,end:field.selectionEnd,direction:field.selectionDirection,top:field.scrollTop,left:field.scrollLeft}:null};
 }
 function trackSettingsFrame(frame){const doc=frame?.contentDocument;if(!doc||settingsDocuments.has(doc))return;settingsDocuments.add(doc);for(const type of ['focusin','keydown','input'])doc.addEventListener(type,()=>rememberSettingsFrame(frame),true)}
 function trackReturnContext(doc){for(const type of ['pointerdown','keydown','input','change','wheel','touchmove'])doc.addEventListener(type,invalidateReturn,{capture:true,passive:true})}
 // Keep the mounted field before the menu moves focus out of its iframe.
 document.addEventListener('pointerdown',event=>{if(event.target.closest('#shellMore'))rememberSettingsFrame(document.activeElement);else if(!document.querySelector('#appearanceDialog[open]'))settingsPlace=null},true);
 function settingsReturn(){
  const place=settingsPlace;settingsPlace=null;if(!place)return null;
  const {frame,doc,field,tabId,source,modal,value,range}=place;
  return ()=>{
   if(document.hidden||!frame.isConnected||frame.contentDocument!==doc||!field.isConnected||field.disabled||field.readOnly||current()?.id!==tabId||frame.closest('[hidden],[inert]')||frame.hidden||!frame.getClientRects().length||document.querySelector('dialog[open]')||doc.querySelector('dialog[open]')!==modal)return;
   if(source&&frame.contentWindow.whiteboardPane?.state()?.boardId!==source||value!==null&&field.value!==value)return;
   const active=document.activeElement;if(active!==document.body&&active!==frame&&!$('shellMore').contains(active))return;if(active===frame&&doc.activeElement!==field&&doc.activeElement!==doc.body)return;
   field.focus({preventScroll:true});if(range){field.setSelectionRange(range.start,range.end,range.direction);field.scrollTop=range.top;field.scrollLeft=range.left}
  };
 }
 trackReturnContext(document);document.addEventListener('visibilitychange',invalidateReturn);window.addEventListener('resize',invalidateReturn);
 function captureInsertionReturn(){const tab=current();return compact&&shown()&&tab&&!document.hidden?{epoch:returnEpoch,tabId:tab.id,boardId:tab.boardId,scope:returnScope()}:null}
 function returnFromInsertion(context){const tab=current();if(!context||!tab||!compact||!shown()||document.hidden||context.epoch!==returnEpoch||context.tabId!==tab.id||context.boardId!==tab.boardId||context.scope!==returnScope()||document.querySelector('dialog[open],.board-frame.pane-modal'))return false;showCanvas();pane(tab)?.focus();return true}
 function sizing(){
  const next=innerWidth<=680&&model.narrowView!=='split';if(next!==compact){if(next)compactLibrary=open&&document.activeElement===explorerFrame;compact=next}
  let p;try{p=JSON.parse(localStorage.getItem('creative-interface')||'{}')}catch{p={}}
  const visible=shown(),covering=compact&&visible,width=Math.min(innerWidth*.45,Math.max(260,Math.min(520,dragWidth??p.width??340)));
  work.style.setProperty('--explorer-width',visible&&!covering?width+'px':'0px');work.style.setProperty('--split-number',model.ratio/100);work.classList.toggle('explorer-overlay',covering);work.classList.toggle('listening-active',!!listening?.compact);work.classList.toggle('listening-video',!!listening?.compact&&listening.session.kind==='video');host.classList.toggle('listening-session',!!listening);host.setAttribute('aria-label',listening?(listening.session.kind==='video'?'观看资料':'试听资料'):'内容与白板');$('shellHeader').style.zoom=p.scale||1;work.style.height=(innerHeight-$('shellHeader').getBoundingClientRect().height)+'px';host.hidden=!visible&&!listening&&!explorerModal;
  readingLayout();writingTarget();$('frameDeck').inert=covering&&!document.querySelector('.board-frame.pane-modal:not([hidden])');$('tabHeaders').inert=covering;
  const button=$('openBoards');button.setAttribute('aria-expanded',String(visible));button.setAttribute('aria-label',covering?'返回白板':'展开或收起内容与白板');button.title=covering?'返回白板':'内容与白板 · Ctrl+\\';
  if(listening?.compact){const label=listening.session.kind==='video'?'展开观看资料':'展开试听资料';button.setAttribute('aria-label',label);button.title=label}
  if(button.dataset.returning!==String(covering)){button.dataset.returning=String(covering);button.innerHTML=covering?'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6M8 12h12"/></svg>':sidebarIcon}
  layoutPaneFrames();
 }
 function showCanvas(){if(!compact||!compactLibrary)return;invalidateReturn();compactLibrary=false;sizing()}
 async function revealLibraryAsset(assetId,source){
  if(typeof assetId!=='string')return false;
  const tab=model.tabs.find(t=>frames.get(t.id)?.contentWindow===source);if(!tab||current()?.id!==tab.id)return false;
  listening?.session.close();
  let untouched=true;const sourceDoc=source.document,cancel=()=>untouched=false,events=['pointerdown','keydown','input','change','wheel','touchmove'];
  for(const type of events)sourceDoc.addEventListener(type,cancel,{capture:true,passive:true});
  try{
   invalidateReturn();const epoch=libraryRevealEpoch;panel='assetPane';open=true;compactLibrary=true;ensure();sizing();localStorage.setItem('creative-sidebar-state',JSON.stringify({open,tab:panel}));
   const active=()=>untouched&&epoch===libraryRevealEpoch&&current()?.id===tab.id&&frames.get(tab.id)?.contentDocument===sourceDoc&&shown()&&panel==='assetPane'&&!document.hidden&&!document.querySelector('dialog[open]');
   const started=Date.now();while(!explorer()){if(!active())return false;if(Date.now()-started>15000)throw Error('内容库未能打开');await new Promise(resolve=>setTimeout(resolve,50))}
   if(!active())return false;const ready=explorer();return typeof ready.revealAsset==='function'?await ready.revealAsset(assetId,active):await ready.show('assetPane');
  }finally{for(const type of events)sourceDoc.removeEventListener(type,cancel,true)}
 }
 function focusExplorer(){if(!compact||!shown())return;const field=explorerFrame?.contentDocument?.getElementById(panel==='assetPane'?'assetSearch':panel==='outline'?'search':'boardSearch');if(field&&!field.closest('[hidden]'))field.focus({preventScroll:true})}
 function ensure(){if(explorerFrame)return;explorerFrame=document.createElement('iframe');explorerFrame.id='explorerFrame';explorerFrame.title='内容与白板';explorerFrame.style.visibility='hidden';explorerFrame.setAttribute('aria-busy','true');explorerFrame.src='/index.html?pane=1&explorer=1&panel='+encodeURIComponent(panel);explorerFrame.onload=()=>{invalidateReturn('explorer-ready');trackReturnContext(explorerFrame.contentDocument);trackSettingsFrame(explorerFrame);explorerFrame.style.removeProperty('visibility');explorerFrame.removeAttribute('aria-busy');lastOutlineKey='';const ready=explorer();if(ready)ready.show(ready.selection().panel||panel);sync();updateStatus();focusExplorer()};host.prepend(explorerFrame)}
 function sync(){writingTarget();clearTimeout(outlineTimer);outlineTimer=setTimeout(()=>{if(!open||drag||resizing||!explorer())return;const view=pane(current()),state=view?.state();if(!state){if(!current()){lastOutlineKey='';explorer().setBoard(null)}return}const key=JSON.stringify([state.boardId,state.name,state.revision,panel,panel==='outline'?view.selection():null]);if(key===lastOutlineKey)return;lastOutlineKey=key;explorer().setBoard(view.snapshot())},60)}
 function toggle(nextPanel){if(listening){if(!nextPanel&&listening.compact)return listening.session.expand();listening.session.close()}invalidateReturn();if(nextPanel){panel=nextPanel;open=true;compactLibrary=true}else if(compact&&!shown()){open=true;compactLibrary=true}else{open=!open;compactLibrary=open}if(open){ensure();explorer()?.show(panel);sync()}sizing();localStorage.setItem('creative-sidebar-state',JSON.stringify({open,tab:panel}));if(shown())focusExplorer();else pane(current())?.focus()}
 const narrowLayout=document.createElement('button');narrowLayout.id='narrowLayout';narrowLayout.onclick=()=>{model.narrowView=model.narrowView==='split'?'focus':'split';$('shellMore').open=false;renderTabs();if(!shown())pane(current())?.focus()};$('externalWindow').before(narrowLayout);
 const beforeRender=renderTabs;renderTabs=function(){beforeRender();const b=$('splitToggle');b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4" width="8" height="16" rx="1"/><rect x="14" y="4" width="8" height="16" rx="1"/></svg><span class="shell-action-label">'+(model.split?'合并':'分栏')+'</span>';b.title=model.split?'合并分栏':'左右分栏';b.setAttribute('aria-label',b.title);narrowLayout.hidden=!model.split;narrowLayout.textContent=model.narrowView==='split'?'小窗口聚焦当前白板':'小窗口始终并排';sizing();if(open||!current())ensure();sync()};
 $('openBoards').onclick=()=>toggle();
 const beforeCommand=command;command=async function(name){if(compact&&shown()&&name!=='settings')showCanvas();if(name==='settings'){const returning=settingsReturn();$('shellMore').open=false;whiteboardAppearance.open();const dialog=$('appearanceDialog');if(returning)dialog?.addEventListener('close',returning,{once:true});return}if(name==='sidebar')return toggle();if(name==='ai'){const selection=shown()?explorer()?.selection():null;const view=pane(current()),state=view?.state(),usable=state?.boardId===current()?.boardId&&!state?.loading&&!!state?.boardId,target=usable?view:explorer();if(!usable)toggle(panel);return target?.command('ai',{libraryIds:selection?.ids||[],scope:selection?.panel==='assetPane'&&selection.ids.length?'library':null})}if(['help','search','recovery'].includes(name)){const view=pane(current()),state=view?.state();if(state?.loadError&&!state.loading){$('shellMore').open=false;try{return await view.command(name)}catch(error){return toast(error.message)}}if(!state?.boardId||state.loading){toggle(panel);return explorer()?.command(name)}}return beforeCommand(name)};
 window.addEventListener('message',async e=>{if(e.origin!==location.origin)return;const d=e.data;if(e.source===explorerFrame?.contentWindow){try{if(d?.type==='pane-board-locations'){receiveTabLocations(d)}else if(d?.type==='pane-ready'){explorerFrame.style.removeProperty('visibility');explorerFrame.removeAttribute('aria-busy')}else if(d?.type==='explorer-import-state')updateStatus();else if(d?.type==='explorer-catalog'){for(const t of model.tabs)pane(t)?.refreshLibrary()?.catch(err=>toast(err.message))}else if(d?.type==='explorer-dialog'){explorerModal=!!d.open;explorerFrame.classList.toggle('explorer-modal',explorerModal);sizing()}else if(d?.type==='explorer-toggle')toggle();else if(d?.type==='explorer-panel'){panel=d.panel;localStorage.setItem('creative-sidebar-state',JSON.stringify({open,tab:panel}));sync()}else if(d?.type==='explorer-shortcut')stepTab(d.reverse?-1:1);else if(d?.type==='explorer-selection'){libraryIds=d.ids;folder=d.folder;updateStatus()}else if(d?.type==='explorer-open'){boards=await api('/api/boards');openBoard(d.boardId)}else if(d?.type==='explorer-create'){await createBoard(d.name,model.side,d.folder||'');await explorer()?.refresh()}else if(d?.type==='explorer-place')await whiteboardLibraryTransfer.place(d,e.source);else if(d?.type==='explorer-outline-action'){const tab=current();if(tab?.boardId===d.boardId&&['collect','draft','focus'].includes(d.kind)){showCanvas();const view=pane(tab);view?.activateOutlineEntry(d.kind,d.id);if(d.kind==='focus')view?.focus()}}else if(d?.type==='explorer-focus'){showCanvas();pane(current())?.focusNode(d.nodeId);pane(current())?.focus()}else if(d?.type==='explorer-command'){showCanvas();await pane(current())?.command(d.command,{folder})}}catch(err){toast(err.message)}return}const tab=model.tabs.find(t=>frames.get(t.id)?.contentWindow===e.source);if(!tab)return;if(d?.type==='pane-ready')trackSettingsFrame(frames.get(tab.id));else if(d?.type==='pane-dialog'){readingModes.set(frames.get(tab.id),{open:!!d.open,fullWindow:!!d.fullWindow});sizing()}else if(d?.type==='pane-listening-end'){if(current()?.id===tab.id&&listening?.compact)listening.session.close()}else if(d?.type==='pane-library-reveal'){revealLibraryAsset(d.assetId,e.source).catch(err=>toast(err.message))}else if(d?.type==='pane-sidebar'){if(d.panel)toggle(d.panel);else toggle()}else if(['pane-state','pane-active'].includes(d?.type))sync()});
 $('splitter').onpointermove=e=>{if(!resizing)return;const r=$('frameDeck').getBoundingClientRect();model.ratio=Math.max(20,Math.min(80,(e.clientX-r.left)/r.width*100));renderTabs()};
 const grip=document.createElement('div');grip.id='explorerGrip';grip.setAttribute('role','separator');grip.setAttribute('aria-label','调整侧栏宽度');host.append(grip);
 grip.onpointerdown=e=>{if(e.button!==0)return;drag=true;dragWidth=host.getBoundingClientRect().width;grip.setPointerCapture(e.pointerId);work.classList.add('explorer-resizing');e.preventDefault()};grip.onpointermove=e=>{if(!drag)return;dragWidth=Math.max(260,Math.min(520,e.clientX));if(!sizeFrame)sizeFrame=requestAnimationFrame(()=>{sizeFrame=0;sizing()})};const stop=()=>{if(!drag)return;drag=false;cancelAnimationFrame(sizeFrame);sizeFrame=0;let p;try{p=JSON.parse(localStorage.getItem('creative-interface')||'{}')}catch{p={}}p.width=dragWidth;localStorage.setItem('creative-interface',JSON.stringify(p));dragWidth=null;work.classList.remove('explorer-resizing');sizing();sync()};grip.onpointerup=stop;grip.onpointercancel=stop;grip.onlostpointercapture=stop;
 window.addEventListener('storage',e=>{if(e.key==='creative-interface')sizing()});window.addEventListener('creative-appearance-sizing',sizing);window.addEventListener('resize',sizing);sizing();
 window.addEventListener('message',e=>{if(e.origin===location.origin&&e.source===explorerFrame?.contentWindow&&e.data?.type==='explorer-reveal-insertion')window.whiteboardLibraryTransfer?.reveal?.(e.data.requestId,e.source)});
 // A root modal makes the preview controls unavailable until it closes. Pause
 // this explicit session, without restarting it or affecting other media.
 new MutationObserver(()=>{if(listening?.compact&&document.querySelector('dialog[open]'))listening.session.pause()}).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
 window.addEventListener('pagehide',()=>listening?.session.pause());
 let referenceVisitEpoch=0;
 async function openReference(source,target,valid){
  const from=model.tabs.find(t=>frames.get(t.id)?.contentWindow===source),sourceDoc=source.document,epoch=++referenceVisitEpoch;
  if(!from||current()?.id!==from.id||typeof valid!=='function'||!valid()||document.querySelector('dialog[open]'))return false;
  const original=()=>model.tabs.includes(from)&&frames.get(from.id)?.contentDocument===sourceDoc&&valid();
  let untouched=true,to=null;const watched=new Set(),events=['pointerdown','keydown','input','change','wheel','touchmove'],cancel=()=>untouched=false;
  const track=doc=>{if(doc&&!watched.has(doc)){watched.add(doc);for(const type of events)doc.addEventListener(type,cancel,{capture:true,passive:true})}};
  track(document);for(const frame of frames.values())track(frame.contentDocument);
  const pending=()=>untouched&&epoch===referenceVisitEpoch&&original()&&!document.hidden&&!document.querySelector('dialog[open]');
  try{
   if(!await pane(from).flush())throw Error('还没保存这次修改。先查看白板上的保存提示，再打开关联内容。');
   if(!pending()||current()?.id!==from.id)return false;
   to=model.tabs.find(t=>t.boardId===target.board);
   if(to)activate(to.id);else{boards=await api('/api/boards');if(!pending()||current()?.id!==from.id)return false;openBoard(target.board,from.side);to=model.tabs.find(t=>t.boardId===target.board)}
   if(!to)throw Error('这张白板已经不存在');
   const active=()=>pending()&&model.tabs.includes(to)&&current()?.id===to.id;
   const started=Date.now();let view;
   while(active()){
    track(frames.get(to.id)?.contentDocument);view=pane(to);const state=view?.state();
    if(state?.loadError||state?.blocked||state?.saveError)throw Error('关联白板还没准备好，请查看它的加载或保存提示。');
    if(state?.boardId===to.boardId&&!state.loading&&frames.get(to.id)?.contentWindow.whiteboardNoteEditor?.visitReference)break;
    if(Date.now()-started>15000)throw Error('关联白板暂时未能打开');await new Promise(resolve=>setTimeout(resolve,40));
   }
   if(!active())return false;
   const destination=frames.get(to.id).contentDocument;
   const back=async validReturn=>{
    if(!original()||!model.tabs.includes(to)||frames.get(to.id)?.contentDocument!==destination||current()?.id!==to.id||document.querySelector('dialog[open]'))return false;
    let unchanged=true;const documents=new Set([document,...[...frames.values()].map(frame=>frame.contentDocument).filter(Boolean)]),cancel=()=>unchanged=false;
    for(const doc of documents)for(const type of events)doc.addEventListener(type,cancel,{capture:true,passive:true});
    window.addEventListener('resize',cancel);document.addEventListener('visibilitychange',cancel);
    try{
     const activeReturn=()=>unchanged&&validReturn()&&!document.hidden&&model.tabs.includes(to)&&frames.get(to.id)?.contentDocument===destination&&current()?.id===to.id&&!document.querySelector('dialog[open]');
     if(!activeReturn())return 'cancelled';const saved=await pane(to).flush();
     if(!activeReturn())return 'cancelled';if(!saved)throw Error('这张白板还没保存。先查看保存提示，再返回。');
     if(!original())return false;activate(from.id);pane(from)?.focus();return true;
    }finally{for(const doc of documents)for(const type of events)doc.removeEventListener(type,cancel,true);window.removeEventListener('resize',cancel);document.removeEventListener('visibilitychange',cancel)}
   };
   return await destination.defaultView.whiteboardNoteEditor.visitReference(target.id,target.returnName,back,active,target.rootId);
  }catch(error){if(original()&&to&&current()?.id===to.id)activate(from.id);throw error}
  finally{for(const doc of watched)for(const type of events)doc.removeEventListener(type,cancel,true)}
 }
 function readyLibraryBoard(source,target){
  if(source!==explorerFrame?.contentWindow)return null;
  const tab=target?model.tabs.find(t=>t.boardId===target):current(),view=tab&&pane(tab);
  const state=view?.state();
  return state&&state.boardId===tab.boardId&&!state.loading?{view,state}:null;
 }
 const librarySnapshot=(source,target=null)=>readyLibraryBoard(source,target)?.view.snapshot()??null;
 function libraryBoardSummary(source,target=null){
  const ready=readyLibraryBoard(source,target);
  return ready?{boardId:ready.state.boardId,name:ready.state.name}:null;
 }
 async function openLibraryCopy(source,target,valid,contextValid=()=>true){
  const ownsContext=()=>{try{return contextValid()!==false}catch{return false}};
  if(source!==explorerFrame?.contentWindow||typeof valid!=='function'||!valid()||!ownsContext())return false;
  const from=current(),writer=from&&frames.get(from.id)?.contentWindow,writerDoc=writer?.document,sourceDoc=source.document;
  let untouched=true;const events=['pointerdown','keydown','input','change','wheel','touchmove'],cancel=()=>untouched=false;
  const docs=new Set([document,...[...frames.values()].map(frame=>frame.contentDocument).filter(Boolean)]);
  for(const doc of docs)for(const type of events)doc.addEventListener(type,cancel,{capture:true,passive:true});
  const original=()=>untouched&&ownsContext()&&source===explorerFrame?.contentWindow&&source.document===sourceDoc&&current()?.id===from?.id&&(!from||model.tabs.includes(from)&&frames.get(from.id)?.contentDocument===writerDoc)&&valid();
  try{
   if(from&&!await pane(from).flush())throw Error('原稿尚未保存，请先处理保存提示。');
   if(!original())return false;
   if(from){
    if(target.board===from.boardId){
     sourceDoc.getElementById('dialog').close();showCanvas();
     if(target.id===null){pane(from).focus();return true}
     return writer.whiteboardNoteEditor.locateLibraryCopy(target.id,()=>ownsContext()&&model.tabs.includes(from)&&current()?.id===from.id&&frames.get(from.id)?.contentDocument===writerDoc,target.rootId);
    }
    sourceDoc.getElementById('dialog').close();showCanvas();
    return openReference(writer,target,()=>ownsContext()&&model.tabs.includes(from)&&frames.get(from.id)?.contentDocument===writerDoc);
   }
   boards=await api('/api/boards');if(!original())return false;
   sourceDoc.getElementById('dialog').close();showCanvas();openBoard(target.board);
   const to=current(),epoch=++referenceVisitEpoch,started=Date.now();
   while(ownsContext()&&epoch===referenceVisitEpoch&&current()?.id===to?.id&&model.tabs.includes(to)&&Date.now()-started<10000){
    const view=pane(to),state=view?.state();
    if(state?.loadError||state?.blocked||state?.saveError)throw Error('这张白板暂时未准备好。');
    if(state?.boardId===target.board&&!state.loading){if(target.id===null){view.focus();return true}return frames.get(to.id).contentWindow.whiteboardNoteEditor.locateLibraryCopy(target.id,()=>ownsContext()&&epoch===referenceVisitEpoch&&current()?.id===to.id,target.rootId)}
    await new Promise(resolve=>setTimeout(resolve,40));
   }
   return false;
  }finally{for(const doc of docs)for(const type of events)doc.removeEventListener(type,cancel,true)}
 }
 const canLocateLibraryCopies=source=>source===explorerFrame?.contentWindow;
 function openBoardTarget(source,id){
  if(source!==explorerFrame?.contentWindow)throw Error('请从白板列表重新选择。');
  const tabs=model.tabs.filter(row=>row.boardId===id);if(!tabs.length)return null;if(tabs.length!==1)return {ambiguous:true};
  const tab=tabs[0],state=pane(tab)?.state();return {tabId:tab.id,sourceTabId:current()?.id,name:state?.name||tab.name,folder:state?.folder||'',loading:!state||state.boardId!==id||state.loading};
 }
 function operationWriter(source,place,valid){
  const from=current(),tab=model.tabs.find(row=>row.id===place?.tabId),view=tab&&pane(tab),state=view?.state(),matches=model.tabs.filter(row=>row.boardId===place?.boardId);
  if(source!==explorerFrame?.contentWindow||typeof valid!=='function'||!valid()||from?.id!==place?.sourceTabId||!from||matches.length!==1||tab?.boardId!==place?.boardId||state?.boardId!==place?.boardId||state.loading)throw Error('白板的打开位置已有变化，请重新核对。');
  return {view,state};
 }
 async function renameOpenBoard(source,place,name,valid){
  const {view,state}=operationWriter(source,place,valid);
  if(state.name!==place.expectedName&&state.name!==name)throw Error('这张白板的名称已有变化，请保留输入并重新核对。');
  return {saved:await view.renameBoard(place.boardId,name),appliedName:name};
 }
 async function moveOpenBoard(source,place,destination,valid){
  const {view,state}=operationWriter(source,place,valid);
  if(state.folder!==place.expectedFolder&&state.folder!==destination)throw Error('这张白板的位置已有变化，请重新核对。');
  return {saved:await view.moveBoard(place.boardId,destination),appliedFolder:destination};
 }
 const receiveBoardLocation=info=>explorer()?.updateBoardLocation?.(info);
 window.whiteboardWorkspace={openBoardTarget,renameOpenBoard,moveOpenBoard,receiveBoardLocation,canLocateLibraryCopies,librarySnapshot,libraryBoardSummary,openLibraryCopy,openReference,toggle,explorer,sync,showCanvas,captureInsertionReturn,returnFromInsertion,revealAsset:revealLibraryAsset,canListen,setListening,resumeWriting,endListening};
})();
