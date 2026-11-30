(() => {
 'use strict';

 const {role,canOwn,ownership,layout,descendants,sequence,contains,branches,maximumDepth}=whiteboardStoryLayout;
 const measureText=document.createElement('canvas').getContext('2d');
 const world=$('world'),host=$('nodes');
 const svgNS='http://www.w3.org/2000/svg';
 const ownershipLines=document.createElementNS(svgNS,'svg');
 ownershipLines.classList.add('story-ownership-lines');
 ownershipLines.setAttribute('aria-hidden','true');
 world.prepend(ownershipLines);
 const marker=document.createElement('div');
 marker.className='story-drop-slot';
 marker.hidden=true;
 world.append(marker);
 const dropStatus=document.createElement('div');
 dropStatus.className='story-drop-status';
 dropStatus.hidden=true;
 dropStatus.setAttribute('role','status');
 canvas.append(dropStatus);

 const enabled=()=>board&&!loading&&!blocked&&!window.whiteboardHosted?.paused&&window.whiteboardHosted?.role!=='viewer';
 const isPart=node=>role(node)==='part';
 const auto=node=>node?.storyFit===true&&['note','image'].includes(node.type)&&!node.canvasObject&&!node.mediaId;
 const anyStory=()=>board?.nodes.some(node=>role(node)||node.storyFit===true);
 const xywh=node=>({x:node.x,y:node.y,w:node.w,h:node.h});
 const setRect=(element,box)=>Object.assign(element.style,{
  left:box.x+'px',top:box.y+'px',width:box.w+'px',height:box.h+'px'
 });
 function textWidth(text,font){
  measureText.font=font;
  return Math.ceil(String(text||'').split('\n').reduce((max,line)=>Math.max(max,measureText.measureText(line.slice(0,400)).width),0));
 }
 const titleWidth=node=>Math.min(330,textWidth(node.title,'600 16px "Microsoft YaHei", sans-serif')+(isPart(node)?58:26));
 function origin(){
  const saved=board.storyOrigin,first=board.nodes.find(isPart);
  return saved&&Number.isFinite(saved.x)&&Number.isFinite(saved.y)?saved:first?{x:first.x,y:first.y}:center();
 }
 const currentLayout=()=>layout(board.nodes,origin(),titleWidth);
 function reflow(){
  const result=currentLayout();
  for(const [id,box] of result.boxes)Object.assign(result.byId.get(id),box);
  return result;
 }

 const svg=tag=>document.createElementNS(svgNS,tag);
 function ownershipPath(group,name,value,nodeId){
  const selector=nodeId?'.'+name+'[data-story-card]':'.'+name;
  let path=[...group.querySelectorAll(selector)].find(el=>!nodeId||el.dataset.storyCard===nodeId);
  if(!path){
   path=svg('path');
   path.classList.add(name);
   if(nodeId)path.dataset.storyCard=nodeId;
   group.append(path);
  }
  if(path.getAttribute('d')!==value)path.setAttribute('d',value);
 }
 function showOwnership(result,boxes=result.boxes){
  const existing=new Map([...ownershipLines.children].map(el=>[el.dataset.storyOwner,el]));
  for(const {id,source,joint,trunkX,minY,maxY,targets} of branches(result,boxes)){
   let group=existing.get(id);
   existing.delete(id);
   if(!group){group=svg('g');group.dataset.storyOwner=id;ownershipLines.append(group)}
   ownershipPath(group,'story-stem','M '+source.x+' '+source.y+' V '+joint.y);
   ownershipPath(group,'story-trunk','M '+joint.x+' '+joint.y+' H '+trunkX+' M '+trunkX+' '+minY+' V '+maxY);
   let hub=group.querySelector('.story-hub');
   if(!hub){hub=svg('circle');hub.classList.add('story-hub');hub.setAttribute('r','3.25');group.append(hub)}
   hub.setAttribute('cx',joint.x);
   hub.setAttribute('cy',joint.y);
   const live=new Set(targets.map(target=>target.id));
   for(const path of group.querySelectorAll('[data-story-card]'))if(!live.has(path.dataset.storyCard))path.remove();
   for(const target of targets)ownershipPath(group,'story-branch','M '+trunkX+' '+target.y+' H '+target.x,target.id);
  }
  for(const group of existing.values())group.remove();
 }

 function storyCardAppearance(result){
  for(const el of host.children){
   const kind=role(result.byId.get(el.dataset.id)),index=result.numbers.get(el.dataset.id);
   el.classList.toggle('story-auto',auto(result.byId.get(el.dataset.id)));
   if(!kind)continue;
   el.dataset.storyRole=kind;
   const title=el.querySelector(':scope > .inner h3');
   if(index){
    el.style.setProperty('--story-depth',index.split('.').length);
    if(title)title.dataset.storyNumber=index;
   }
  }
 }

 let pendingFit=0,projection=null;
 function fitCards(){
  pendingFit=0;
  if(!enabled()||gesture||!canvas.clientWidth||!canvas.clientHeight)return;
  const lookup=new Map([...host.children].map(el=>[el.dataset.id,el]));
  const changed=[];
  for(const n of board.nodes){
   if(!auto(n))continue;
   const el=lookup.get(n.id),area=el?.querySelector('.edit-scroll'),img=area?.querySelector('img');
   if(!area||!area.clientWidth)continue;
   if(el.querySelector('.inline-document'))continue;
   const phrase=Math.max(textWidth(n.title,'600 '+(n.titleFontSize||19)+'px "Microsoft YaHei", sans-serif'),
    ...[n.body,n.userText,n.annotation].map(value=>textWidth(value,(n.fontSize||16)+'px "Microsoft YaHei", sans-serif')));
   const ratio=img?.naturalWidth?img.naturalWidth/img.naturalHeight:0;
   const hasImage=!!(n.image||n.images?.length);
   const width=Math.min(362,Math.max(72,phrase+34,hasImage?(ratio?Math.min(340,Math.max(135,250*ratio)):244):0));
   const widthChanged=n.w!==width;
   if(widthChanged){
    n.w=width;
    el.style.width=width+'px';
    growContentFields(el);
   }
   const height=whiteboardSizing.measure(n,el);
   if(!widthChanged&&(height==null||Math.abs(n.h-height)<2))continue;
   if(height!=null)n.h=height;
   changed.push(n);
  }
  if(changed.length){
   const result=reflow();
   for(const n of changed)if(!result.boxes.has(n.id))result.boxes.set(n.id,xywh(n));
   for(const [id,box] of result.boxes){
    const el=lookup.get(id);
    if(!el)continue;
    setRect(el,box);
    el.style.setProperty('--handle-limit',String(Math.min(box.w,box.h)/40));
   }
   showOwnership(result);
   drawEdges();
   window.whiteboardReading?.placeActions?.();
   change();
  }
 }
 const scheduleFit=()=>{if(!pendingFit)pendingFit=requestAnimationFrame(fitCards)};
 const beforeDraw=drawNodes;
 drawNodes=function(){
  if(!anyStory()){if(ownershipLines.firstChild)ownershipLines.replaceChildren();return beforeDraw()}
  const result=gesture?.type==='story'?currentLayout():reflow();
  beforeDraw();
  storyCardAppearance(result);
  if(projection)paintProjection(projection,gesture?.ids);else showOwnership(result);
  if(board.nodes.some(auto))scheduleFit();
 };
 document.addEventListener('input',event=>{if(event.target.closest('.story-auto,.node[data-story-role]'))scheduleFit()});
 document.addEventListener('load',event=>{if(event.target.matches?.('.story-auto img'))scheduleFit()},true);
 document.fonts?.ready.then(scheduleFit);
 new ResizeObserver(()=>{if(anyStory())scheduleFit()}).observe(canvas);

 // Preserve the board and history while the mouse is down. The edge renderer
 // reads the same projected boxes as the cards, so endpoints never lag behind.
 const boundsBeforeStory=connectorBounds;
 connectorBounds=function(n){return projection?.get(n.id)||boundsBeforeStory(n)};
 function paintProjection(boxes,dragging){
  for(const el of host.children){
   const id=el.dataset.id,box=boxes.get(id);
   if(box)setRect(el,box);
   el.classList.toggle('story-dragged',!!dragging?.has(id));
  }
 }
 function setDrop(message,box,targetId){
  if(dropStatus.textContent!==message)dropStatus.textContent=message;
  dropStatus.hidden=false;
  marker.hidden=!box;
  if(box)setRect(marker,box);
  for(const el of host.children)el.classList.toggle('story-drop-target',el.dataset.id===targetId);
 }
 function clearDrop(){
  dropStatus.hidden=marker.hidden=true;
  for(const el of host.children)el.classList.remove('story-drop-target','story-dragged');
 }

 function admissible(g,parent){
  if(g.ids.has(parent.id)||!canOwn(parent,g.node))return false;
  if(!isPart(g.node))return true;
  const depth=g.base.numbers.get(parent.id)?.split('.').length||0;
  const subtreeDepth=Math.max(...[...g.ids].map(id=>g.base.numbers.get(id)?.split('.').length||0))-g.base.numbers.get(g.node.id).split('.').length+1;
  return depth+subtreeDepth<=maximumDepth;
 }
 function stackTarget(g,point){
  for(const [id,children] of g.base.children){
   if(!isPart(g.base.byId.get(id)))continue;
   const boxes=children.filter(child=>child.type!=='frame').map(child=>g.base.boxes.get(child.id));
   if(!boxes.length)continue;
   const first=boxes[0],last=boxes.at(-1),extra=g.drop?.parentId===id?5:0;
   const right=boxes.reduce((edge,box)=>Math.max(edge,box.x+box.w),first.x);
   const area={x:first.x-16,y:first.y-14,w:right-first.x+28,h:last.y+last.h-first.y+28};
   if(contains(area,point,extra))return id;
  }
  return null;
 }

 function slot(g,point){
  const {base,node}=g,part=isPart(node);
  const candidates=[...base.boxes].filter(([id,box])=>role(base.byId.get(id))&&admissible(g,base.byId.get(id))&&
    contains(box,point, g.drop?.parentId===id?4:0));
  candidates.sort((a,b)=>a[1].w*a[1].h-b[1].w*b[1].h);
  const target=candidates[0];
  let parentId=target?.[0]||(!part?stackTarget(g,point):null);
  if(part&&target){
   const [id,box]=target,margin=g.drop?.parentId===id?-4:4;
   const edge=Math.min(20,box.w*.15)+margin,inside=point.x>=box.x+edge&&point.x<=box.x+box.w-edge;
   if(!inside)parentId=base.parents.get(id)||null;
  }
  const peers=(parentId?base.children.get(parentId)||[]:part?base.roots:[])
   .filter(peer=>!g.ids.has(peer.id)&&isPart(peer)===part);
  const index=peers.findIndex(peer=>{
   const box=base.boxes.get(peer.id);
   return part?point.x<box.x+box.w/2:point.y<box.y+box.h/2;
  });
  return {parentId,index:index<0?peers.length:index};
 }
 function withPlacement(g,drop){
  const peers=sequence(g.base,g.node,drop.parentId,drop.index),ranks=new Map(peers.map((peer,i)=>[peer.id,i]));
  return board.nodes.map(n=>{
   if(!ranks.has(n.id))return n;
   if(n.id!==g.node.id)return {...n,storyOrder:ranks.get(n.id)};
   return {...n,storyParent:drop.parentId,storyOrder:ranks.get(n.id)};
  });
 }
 function updateDrag(g,point){
  const dx=point.x-g.start.x,dy=point.y-g.start.y;
  if(!g.changed&&Math.hypot(dx,dy)*view().z<5)return;
  g.changed=true;
  g.point=point;
  const folder=role(g.node)==='folder';
  g.drop=folder?null:slot(g,point);
  const preview=g.drop?layout(withPlacement(g,g.drop),g.origin,titleWidth):g.base;
  const boxes=new Map(preview.boxes);
  const landing=preview.boxes.get(g.node.id);
  for(const id of g.ids){
   const original=g.original.get(id);
   boxes.set(id,{...original,x:original.x+dx,y:original.y+dy});
  }
  projection=boxes;
  paintProjection(boxes,g.ids);
  storyCardAppearance(preview);
  showOwnership(g.base,boxes);
  const parent=g.base.byId.get(g.drop?.parentId);
  const order=preview.numbers.get(g.node.id);
  const reorder=parent?.id===g.base.parents.get(g.node.id);
  setDrop(parent?(isPart(g.node)?'放入 '+parent.title+' · '+order:(reorder?'在 '+parent.title+' 内调整顺序':'收进 '+parent.title)):
   isPart(g.node)?'移到成片 · 第 '+order+' 段':folder?'移动文件夹':'自由摆放',folder||!g.drop?.parentId&&!isPart(g.node)?null:landing,parent?.id);
  drawEdges();
 }

 const pointerDown=canvas.onpointerdown;
 canvas.onpointerdown=function(event){
  const el=event.target.closest('.node[data-id]'),node=el&&board?.nodes.find(n=>n.id===el.dataset.id);
  const active=anyStory();
  const normal=!enabled()||event.button!==0||space||event.shiftKey||gesture||!node||
   event.target.closest('.inline-ui,[data-port],.resize,button,a,input,textarea,select,video,audio,[contenteditable]');
  if(!active||normal||node.type==='frame'&&!role(node)||selected.has(node.id)&&selected.size>1||
     !role(node)&&!node.storyParent&&!board.nodes.some(role))return pointerDown.call(this,event);
  const base=currentLayout(),start=worldPoint(event.clientX,event.clientY),ids=descendants(base,node.id);
  gesture={type:'story',pointerId:event.pointerId,start,node,base,ids,origin:origin(),
   original:new Map([...ids].map(id=>[id,xywh(base.byId.get(id))]))};
  selected=new Set([node.id]);
  edgeId=null;
  event.preventDefault();
  canvas.tabIndex=-1;
  canvas.focus({preventScroll:true});
  document.body.classList.add('canvas-gesture');
  canvas.setPointerCapture(event.pointerId);
  refreshSelectionUI();
 };
 const pointerMove=canvas.onpointermove;
 canvas.onpointermove=function(event){
  if(gesture?.type!=='story')return pointerMove.call(this,event);
  if(event.pointerId===gesture.pointerId)updateDrag(gesture,worldPoint(event.clientX,event.clientY));
 };
 const finish=endGesture;
 endGesture=function(event,cancel=false){
  if(gesture?.type!=='story')return finish(event,cancel);
  const g=gesture;
  if(event.pointerId!==undefined&&event.pointerId!==g.pointerId)return;
  gesture=null;
  projection=null;
  clearDrop();
  document.body.classList.remove('canvas-gesture');
  if(!cancel&&g.changed&&enabled()){
   const node=g.node,oldParent=g.base.parents.get(node.id)||null,parentId=g.drop?.parentId||null;
   const managed=isPart(node)||!!parentId;
   const peers=managed?sequence(g.base,node,parentId,g.drop.index):[];
   const oldPeers=(parentId?g.base.children.get(parentId)||[]:g.base.roots).filter(peer=>isPart(peer)===isPart(node));
   const same=managed&&oldParent===parentId&&peers.every((peer,i)=>peer.id===oldPeers[i]?.id);
   if(!same){
    undoPoint();
    if(isPart(node)&&!board.storyOrigin)board.storyOrigin=g.origin;
    if(parentId)node.storyParent=parentId;else delete node.storyParent;
    if(managed){
     peers.forEach((peer,i)=>{peer.storyOrder=i});
     if(!role(node)&&['note','image'].includes(node.type))node.storyFit=true;
    }else{
     delete node.storyOrder;
     node.x=g.original.get(node.id).x+g.point.x-g.start.x;
     node.y=g.original.get(node.id).y+g.point.y-g.start.y;
    }
    change();
   }
  }
  if(g.changed)render();
 };

 const previousGroup=groupOf;
 groupOf=function(n,candidates=board.nodes){
  if(n.storyParent||role(n))return null;
  return candidates.some(role)?previousGroup(n,candidates.filter(f=>!role(f))):previousGroup(n,candidates);
 };

 function transferOwnership(nodes,ids,point){
  const owner=board.nodes.find(n=>n.id===point?._storyTarget&&role(n));
  const nextRank=owner?board.nodes.filter(n=>n.storyParent===owner.id).reduce((next,n)=>Math.max(next,(n.storyOrder||0)+1),0):0;
  for(const [i,n] of nodes.entries()){
   const mapped=ids.get(n.storyParent);
   if(mapped)n.storyParent=mapped;
   else if(owner&&canOwn(owner,n)){n.storyParent=owner.id;n.storyOrder=nextRank+i;if(['note','image'].includes(n.type))n.storyFit=true}
   else delete n.storyParent;
  }
 }
 function releaseDeletedOwners(ids){
  if(!board.nodes.some(n=>ids.has(n.id)&&role(n)))return;
  for(const node of board.nodes){
   if(!ids.has(node.id)&&ids.has(node.storyParent)){delete node.storyParent;delete node.storyOrder}
  }
 }
 window.whiteboardStory={auto,transferOwnership,role,releaseDeletedOwners};

 function fileTarget(event){
  const point=worldPoint(event.clientX,event.clientY),result=currentLayout();
  return [...result.boxes].filter(([id,box])=>role(result.byId.get(id))&&contains(box,point))
   .sort((a,b)=>a[1].w*a[1].h-b[1].w*b[1].h)[0]?.[0];
 }
 canvas.addEventListener('dragover',event=>{
  if(!enabled()||!anyStory()||event.target.closest('.inline-ui')||
     ![...event.dataTransfer.types].some(type=>['Files','application/x-creative-assets'].includes(type)))return;
  const id=fileTarget(event);
  if(!id){if(!gesture)clearDrop();return}
  event.preventDefault();
  const node=board.nodes.find(n=>n.id===id);
  setDrop('放入 '+node.title,null,id);
 });
 canvas.addEventListener('dragleave',event=>{if(!gesture&&!canvas.contains(event.relatedTarget))clearDrop()});
 canvas.addEventListener('drop',event=>{
  if(!enabled()||!anyStory()||event.target.closest('.inline-ui'))return;
  const id=fileTarget(event),raw=event.dataTransfer.getData('application/x-creative-assets'),files=[...event.dataTransfer.files];
  clearDrop();
  if(!id||!raw&&!files.length)return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const point={...worldPoint(event.clientX,event.clientY),_storyTarget:id};
  if(raw){
   try{Promise.resolve(placeAssets(JSON.parse(raw),point)).catch(libraryImportError)}catch(error){libraryImportError(error)}
  }else Promise.resolve(importFiles(files,point)).catch(libraryImportError);
 },true);

 function createFrame(kind){
  if(!enabled())return;
  const label=kind==='part'?'Part':'灵感文件夹',owner=board;
  askName('新建'+label,'',name=>{
   if(!enabled()||board!==owner||!name.trim())return;
   cancelCanvasGesture();
   undoPoint();
   const point=center(),node={id:uid(),type:'frame',storyRole:kind,title:name.trim(),body:'',tags:[],x:point.x-80,y:point.y-44,w:160,h:88};
   if(kind==='part'){
    if(!board.storyOrigin){
     const top=board.nodes.reduce((top,n)=>Math.min(top,n.y),point.y);
     board.storyOrigin={x:point.x-110,y:top-150};
    }
    const tree=ownership(board.nodes);
    const peers=tree.roots;
    node.storyOrder=peers.length?(peers.at(-1).storyOrder||0)+1:0;
   }
   if(kind==='folder'){
    const overlaps=n=>n.x<node.x+node.w+16&&n.x+n.w>node.x-16&&n.y<node.y+node.h+16&&n.y+n.h>node.y-16;
    for(let i=0;i<board.nodes.length;i++){
     const bottom=board.nodes.filter(overlaps).reduce((y,n)=>Math.max(y,n.y+n.h+16),node.y);
     if(bottom===node.y)break;
     node.y=bottom;
    }
   }
   board.nodes.push(node);
   selectNode(node.id);
   const r=canvas.getBoundingClientRect(),vx=node.x*view().z+view().x,vy=node.y*view().z+view().y;
   if(vx<0||vy<0||vx+node.w*view().z>r.width||vy+node.h*view().z>r.height)focusNode(node);
   change();
  });
 }

 const tools=document.createElement('details');
 tools.className='story-tools inline-ui';
 tools.innerHTML='<summary>创作节点</summary><div class="story-tool-list"></div>';
 const menu=tools.lastElementChild;
 $('creationDock').after(tools);
 function action(label,run){
  const button=document.createElement('button');
  button.type='button';
  button.textContent=label;
  button.onclick=()=>{tools.open=false;run()};
  menu.append(button);
 }
 action('新建 Part',()=>createFrame('part'));
 action('新建灵感卡',()=>{if(enabled())addNote(center(),{storyFit:true})});
 action('新建灵感文件夹',()=>createFrame('folder'));
 const camera=document.createElement('input');
 camera.type='file';
 camera.accept='image/*';
 camera.setAttribute('capture','environment');
 camera.hidden=true;
 document.body.append(camera);
 let cameraBoard;
 action('拍照 / 添加照片',()=>{if(enabled()){cameraBoard=board;camera.click()}});
 camera.onchange=()=>{
  const files=[...camera.files];
  camera.value='';
  if(files.length&&enabled()&&board===cameraBoard)Promise.resolve(importFiles(files)).catch(libraryImportError);
 };

 function illustration(w,h,color){
  const art=document.createElement('canvas');
  art.width=w;art.height=h;
  const pen=art.getContext('2d');
  pen.fillStyle='#e6e1d7';pen.fillRect(0,0,w,h);
  pen.fillStyle=color;pen.fillRect(w*.12,h*.15,w*.76,h*.70);
  pen.fillStyle='#fff6dc';
  pen.beginPath();pen.arc(w*.57,h*.45,Math.min(w,h)*.26,0,Math.PI*2);pen.fill();
  return art.toDataURL('image/png');
 }
 function sample(){
  if(!enabled()||board.nodes.length){toast('请在空白板放入样例');return}
  cancelCanvasGesture();
  undoPoint();
  board.storyOrigin={x:0,y:0};
  const frame=(id,title,storyOrder,storyParent)=>({id,type:'frame',storyRole:'part',title,storyParent,storyOrder,x:0,y:0,w:140,h:42});
  const paper=(id,title,body,storyParent,storyOrder,x=0,y=0)=>({
   id,type:'note',title,body,storyParent,storyOrder,x,y,w:190,h:100,storyFit:true,tags:[],color:'#fff6dd'
  });
  const image=(id,title,parent,order,w,h,color)=>({...paper(id,title,'',parent,order),type:'image',image:illustration(w,h,color)});
  board.nodes.push(
   frame('story-open','开场',0),frame('story-middle','进入房间',1),frame('story-end','结尾',2),
   frame('story-light','光落下来',0,'story-middle'),frame('story-door','门外的声音',1,'story-middle'),
   paper('story-quiet','静','','story-open',0),
   image('story-wide','窗和桌面','story-light',0,480,156,'#839d94'),
   paper('story-long','动作','她把手里的纸翻过来。等折痕在光里变清楚，镜头才慢慢推近，给观众一点时间认出前面出现过的形状。','story-light',1),
   image('story-tall','过道','story-door',0,140,350,'#9f7e70'),
   paper('story-return','回到窗前','这次停留得更短。','story-end',0),
   paper('story-spare','门轴声','试试提前听见。',null,0,0,440),
   paper('story-idea','另一种开场','从室外的空镜开始。',null,0,240,535)
  );
  board.edges.push(
   {id:'story-echo',from:'story-wide',to:'story-return',label:'形状回扣'},
   {id:'story-sound',from:'story-spare',to:'story-tall',label:'声音先于画面'},
   {id:'story-cut',from:'story-quiet',to:'story-long',label:'停顿之后才推近'}
  );
  render();
  fit();
  change();
 }
 action('放入创作样例',sample);
 window.whiteboardStory.action=action;
})();
