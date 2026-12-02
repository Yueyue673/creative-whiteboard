(() => {
 'use strict';

 const {role,canOwn,ownership,trackOf,layout,descendants,sequence,contains,branches,hierarchy,stemLength,maximumDepth}=whiteboardStoryLayout;
 const partOrderBuffer=18;
 const measureText=document.createElement('canvas').getContext('2d');
 const world=$('world'),host=$('nodes');
 host.style.setProperty('--story-outlet-drop',whiteboardStoryLayout.outletDrop+'px');
 const svgNS='http://www.w3.org/2000/svg';
 const ownershipLines=document.createElementNS(svgNS,'g');
 ownershipLines.classList.add('story-ownership-lines');
 $('edgePaths').before(ownershipLines);
 const timelines=new Map();
 const railHeight=22;
 let railTree=null,railsEditable=false;
 function placeTimeline(rail,first,last){
  setRect(rail,{x:first.x,y:first.y-railHeight-2,w:last.x+last.w-first.x,h:railHeight});
 }
 function drawTimelines(tree,boxes){
  const editable=enabled();
  // The landing layout is cached within a drop slot. A detached row still
  // follows the lifted Part on every pointer move, including its live width.
  const free=gesture?.type==='story'&&gesture.drop?.intent==='free'?gesture.drop.track.id:null;
  if(railTree===tree&&editable===railsEditable){
   if(free&&timelines.has(free)){
    const box=boxes.get(gesture.node.id);
    placeTimeline(timelines.get(free),box,box);
   }
   return;
  }
  railTree=tree;railsEditable=editable;
  for(const [id,rail] of timelines)if(!tree?.tracks.has(id)){rail.remove();timelines.delete(id)}
  if(!tree)return;
  for(const [id,parts] of tree.tracks){
   let rail=timelines.get(id);
   if(!rail){
    rail=document.createElement('div');
    rail.className='story-timeline';
    rail.setAttribute('role','group');
    rail.innerHTML='<span class="story-timeline-grip" aria-hidden="true"><svg viewBox="0 0 12 12"><path d="M2 3h8M2 6h8M2 9h8"/></svg>时间线</span>';
    rail.onpointerdown=event=>{
     if(event.button!==0||space||canvas.classList.contains('hand-tool')||gesture||!enabled())return;
     event.preventDefault();event.stopPropagation();
     rail.focus({preventScroll:true});
     const base=currentLayout();
     gesture={pointerId:event.pointerId,start:worldPoint(event.clientX,event.clientY),points:base.tracks.get(id),wholeTrack:true};
     beginGroupMove(gesture,base);
     document.body.classList.add('canvas-gesture');canvas.setPointerCapture(event.pointerId);
    };
    rail.onkeydown=event=>{
     const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
     if(!delta||gesture||!enabled())return;
     event.preventDefault();event.stopPropagation();
     const prefs=window.whiteboardNavigation.read(),step=event.shiftKey?prefs.bigNudge:prefs.nudge;
     const base=currentLayout(),g={start:{x:0,y:0},points:base.tracks.get(id),changed:true,wholeTrack:true};
     beginGroupMove(g,base);
     moveGroup(g,{x:delta[0]*step,y:delta[1]*step});
     finishGroup(g,false);
    };
    world.append(rail);timelines.set(id,rail);
   }
   const geometry=free&&free===id?boxes:tree.boxes;
   const first=geometry.get(parts[0].id);
   placeTimeline(rail,first,geometry.get(parts.at(-1).id));
   rail.tabIndex=editable?0:-1;
   rail.title=editable?'拖动整条时间线 · 方向键微调':'时间线';
   rail.setAttribute('aria-label','时间线 · '+parts[0].title);
   while(rail.children.length>parts.length)rail.lastElementChild.remove();
   for(let i=1;i<parts.length;i++){
    const cut=rail.children[i]||rail.appendChild(document.createElement('i'));
    const left=tree.boxes.get(parts[i-1].id),right=tree.boxes.get(parts[i].id);
    cut.style.left=((left.x+left.w+right.x)/2-first.x)+'px';
   }
  }
 }
 const marker=document.createElement('div');
 marker.className='story-drop-slot';
 marker.hidden=true;
 world.append(marker);
 const insertionGuide=document.createElement('div');
 insertionGuide.className='story-insert-guide';
 insertionGuide.hidden=true;
 insertionGuide.setAttribute('aria-hidden','true');
 world.append(insertionGuide);
 const nestSlot=document.createElement('div');
 nestSlot.className='story-nest-slot';
 nestSlot.hidden=true;
 nestSlot.setAttribute('aria-hidden','true');
 world.append(nestSlot);
 const dropStatus=document.createElement('div');
 dropStatus.className='story-drop-status';
 dropStatus.hidden=true;
 dropStatus.setAttribute('role','status');
 canvas.append(dropStatus);
 const outletHint=document.createElement('div');
 outletHint.className='story-outlet-hint';outletHint.hidden=true;
 outletHint.textContent='松手，在这里新建卡片';
 canvas.append(outletHint);

 const enabled=()=>board&&!loading&&!blocked&&!window.whiteboardHosted?.paused&&window.whiteboardHosted?.role!=='viewer';
 const isPart=node=>role(node)==='part';
 const auto=node=>node?.storyFit===true&&['note','image'].includes(node.type)&&!node.canvasObject&&!node.mediaId;
 const anyStory=()=>board?.nodes.some(node=>role(node)||typeof node.storyFit==='boolean');
 const xywh=node=>({x:node.x,y:node.y,w:node.w,h:node.h});
 const setRect=(element,box)=>Object.assign(element.style,{
  left:box.x+'px',top:box.y+'px',width:box.w+'px',height:box.h+'px'
 });
 function textWidth(text,font){
  measureText.font=font;
  return Math.ceil(String(text||'').split('\n').reduce((max,line)=>Math.max(max,measureText.measureText(line.slice(0,400)).width),0));
 }
 const titleWidth=node=>Math.min(330,textWidth(node.title,'600 16px "Microsoft YaHei", sans-serif')+(isPart(node)?42:26));
 function origin(){
  const saved=board.storyOrigin,first=board.nodes.find(isPart);
  return saved&&Number.isFinite(saved.x)&&Number.isFinite(saved.y)?saved:first?{x:first.x,y:first.y}:center();
 }
 const currentLayout=()=>layout(board.nodes,origin(),titleWidth,board.edges);
 function reflow(){
  const anchor=origin(),result=layout(board.nodes,anchor,titleWidth,board.edges);
  // Older boards can derive their row origin from the first frame. Keep
  // that logical origin if a leftward extension moves the frame's edge.
  const first=result.tracks.get(null)?.[0];
  if(first&&!board.storyOrigin&&result.boxes.get(first.id).x!==anchor.x)board.storyOrigin=anchor;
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
 let paintedTree=null,paintedBoxes=null;
 // Ownership supplies a visible default wire even on boards saved before
 // Parts had interactive links. Only an authored relationship goes in edges.
 const previewHiddenBranches=new Set();
 let connectorBoard=null,implicitEdges=new Map(),ownedRoutes=new Map(),branchCards=new Map();
 const pairKey=(owner,child)=>JSON.stringify([owner,child]);
 const usesPartOutlet=(edge,owner,child)=>
  (edge.from===owner&&edge.to===child&&edge.fromSide==='bottom')||
  (edge.to===owner&&edge.from===child&&edge.toSide==='bottom');
 function implicitConnector(id){return connectorBoard===board?implicitEdges.get(id):null}
 function ownedConnectorRoute(id){return connectorBoard===board?ownedRoutes.get(id):null}
 function nameImplicitConnector(edge,label){
  if(implicitConnector(edge.id)!==edge||!label)return;
  const authored={...edge,id:uid(),label,storyBranch:true};
  board.edges.push(authored);edgeId=authored.id;
 }
 function disconnectBranch(id){
  const branch=connectorBoard===board&&branchCards.get(id);
  if(branch&&branch.node.storyParent===branch.owner)branch.node.storyHiddenOutlet=branch.owner;
 }
 function paintBank(group,bank,looseBoxes){
  const {x,y,w,h}=bank;
  ownershipPath(group,'story-bank',bank.path);
  const outline=group.querySelector('.story-bank');
  if(group.firstElementChild!==outline)group.prepend(outline);
  // A free card can sit over a group as the Part expands. Leave a paper
  // margin around it so the backdrop never implies that it was adopted.
  const holes=looseBoxes.filter(box=>box.x-6<x+w&&box.x+box.w+6>x&&box.y-6<y+h&&box.y+box.h+6>y);
  let mask=group.querySelector('mask.story-bank-mask');
  if(!holes.length){outline.removeAttribute('mask');mask?.remove();return}
  if(!mask){
   mask=svg('mask');mask.id='story-bank-mask-'+uid();mask.classList.add('story-bank-mask');
   mask.setAttribute('maskUnits','userSpaceOnUse');
   const paper=svg('rect'),cutouts=svg('path');
   paper.setAttribute('fill','white');cutouts.setAttribute('style','fill:black;stroke:none');
   mask.append(paper,cutouts);group.append(mask);
   outline.setAttribute('mask','url(#'+mask.id+')');
  }
  const area={x:x-2,y:y-2,width:w+4,height:h+4};
  for(const [attribute,value] of Object.entries(area)){
   setConnectorAttribute(mask,attribute,value);
   setConnectorAttribute(mask.firstElementChild,attribute,value);
  }
  setConnectorAttribute(mask.lastElementChild,'d',holes.map(box=>
   'M '+(box.x-6)+' '+(box.y-6)+' h '+(box.w+12)+' v '+(box.h+12)+' h '+(-box.w-12)+' Z').join(' '));
 }
 const routingChannels=new Map();
 function showOwnership(result,boxes=result.boxes){
  drawTimelines(result,boxes);
  paintedTree=result;paintedBoxes=boxes;lastFocus=null;
  const previous=connectorBoard===board?implicitEdges:new Map();
  connectorBoard=board;implicitEdges=new Map();ownedRoutes=new Map();branchCards=new Map();
  const authored=new Map(),ids=new Set(),occupied=new Map(),linkedNodes=new Set();
  previewHiddenBranches.clear();
  routingChannels.clear();
  withConnectorGeometry(()=>{for(const edge of board.edges){
   ids.add(edge.id);linkedNodes.add(edge.from);linkedNodes.add(edge.to);
   const forward=result.parents.get(edge.to)===edge.from&&usesPartOutlet(edge,edge.from,edge.to);
   const reverse=result.parents.get(edge.from)===edge.to&&usesPartOutlet(edge,edge.to,edge.from);
   if(edge.storyBranch===true&&!forward&&!reverse&&gesture?.base&&
      (gesture.base.parents.get(edge.to)===edge.from||gesture.base.parents.get(edge.from)===edge.to)){
    previewHiddenBranches.add(edge.id);continue;
   }
   if(edge.storyBranch!==true||!forward&&!reverse){
    const a=result.byId.get(edge.from),b=result.byId.get(edge.to);
    if(a&&b&&(result.parents.has(a.id)||result.parents.has(b.id))){
     const sides=naturalConnectorSides(a,b,edge.portsExplicit?edge.fromSide:null,edge.portsExplicit?edge.toSide:null);
     for(const [node,side] of [[a,sides.from],[b,sides.to]])if(result.parents.has(node.id)){
      if(!occupied.has(node.id))occupied.set(node.id,new Set());
      occupied.get(node.id).add(side);
     }
    }
    continue;
   }
   const key=forward?pairKey(edge.from,edge.to):pairKey(edge.to,edge.from);
   if(!authored.has(key))authored.set(key,[]);
   authored.get(key).push(edge);
  }});
  const existing=new Map([...ownershipLines.children].map(el=>[el.dataset.storyOwner,el]));
  const looseBoxes=[...result.byId.values()].filter(node=>!isPart(node)&&!result.parents.has(node.id))
   .map(node=>boxes.get(node.id)||node);
  const visible=(owner,child)=>child.storyHiddenOutlet!==owner||authored.has(pairKey(owner,child.id));
  for(const {id,source,joint,bank,cardCount,rails,targets,channels} of branches(result,boxes,gesture?.ids,visible,occupied)){
   routingChannels.set(id,channels);
   let group=existing.get(id);
   existing.delete(id);
   if(!group){group=svg('g');group.dataset.storyOwner=id;ownershipLines.append(group)}
   group.classList.toggle('story-card-bank',cardCount>1);
   group.classList.toggle('story-unused-outlet',!targets.length&&!linkedNodes.has(id));
   if(bank)paintBank(group,bank,looseBoxes);
   else group.querySelectorAll('.story-bank,.story-bank-mask').forEach(el=>el.remove());
   ownershipPath(group,'story-stem','M '+source.x+' '+source.y+' V '+joint.y);
   if(rails.length)ownershipPath(group,'story-trunk',rails.join(' '));
   else group.querySelector('.story-trunk')?.remove();
   let hub=group.querySelector('.story-hub');
   if(!hub){hub=svg('circle');hub.classList.add('story-hub');hub.setAttribute('r','3.25');group.append(hub)}
   hub.setAttribute('cx',joint.x);
   hub.setAttribute('cy',joint.y);
   const old=new Map([...group.querySelectorAll('.story-owned-connector')].map(link=>[link.dataset.edge,link]));
   for(const target of targets){
    const key=pairKey(id,target.id),child=result.byId.get(target.id);
    const matches=authored.get(key)||[];
    if(matches.length){
     for(const edge of matches){
      branchCards.set(edge.id,{node:child,owner:id});
      if(edge.from===id&&edge.toSide===target.toSide)ownedRoutes.set(edge.id,target);
     }
     continue;
    }
    let linkId='part-wire:'+key;
    while(ids.has(linkId))linkId+=':';
    const edge=previous.get(linkId)||{id:linkId,from:id,to:target.id,fromSide:'bottom',toSide:target.toSide,portsExplicit:true,label:''};
    edge.toSide=target.toSide;
    implicitEdges.set(linkId,edge);branchCards.set(linkId,{node:child,owner:id});
    const link=paintConnector(old.get(linkId),edge,target);
    old.delete(linkId);link.classList.add('story-owned-connector');
    const line=link.querySelector('.connector-line');
    line.classList.add('story-branch');line.dataset.storyCard=child.id;
    if(!link.parentNode)group.append(link);
   }
   for(const link of old.values())link.remove();
  }
  for(const group of existing.values())group.remove();
 }

 let lastFocus=null,hoverCard=null,referencesHidden=false;
 function showLineFocus(tree){
  const manual=$('edgePaths');
  const hover=!gesture&&!selected.size&&!edgeId&&
   (tree.parents.has(hoverCard)||isPart(tree.byId.get(hoverCard))||board.edges.some(e=>e.from===hoverCard||e.to===hoverCard))?hoverCard:null;
  if(lastFocus?.tree===tree&&lastFocus.edges===board.edges&&lastFocus.count===manual.childElementCount&&
    lastFocus.first===manual.firstElementChild&&lastFocus.edgeId===edgeId&&lastFocus.hover===hover&&lastFocus.selection.size===selected.size&&
    [...selected].every(id=>lastFocus.selection.has(id)))return;
  lastFocus={tree,edges:board.edges,count:manual.childElementCount,first:manual.firstElementChild,edgeId,hover,selection:new Set(selected)};
  const focused=new Set(selected);
  if(hover)focused.add(hover);
  if(edgeId){
   const edge=connectorById(edgeId);
   if(edge){focused.add(edge.from);focused.add(edge.to)}
  }
  const owners=new Set([...focused].filter(id=>!role(tree.byId.get(id))).map(id=>tree.parents.get(id)).filter(Boolean));
  // Follow a loose reference through its immediate endpoint to that
  // endpoint's Part. Do not fan out through the endpoint's other links.
  const tracedCards=new Set(),linkedParts=new Set();
  if(!referencesHidden&&focused.size){
   const loose=new Set([...focused].filter(id=>!tree.parents.has(id)&&!role(tree.byId.get(id))));
   function traceEndpoint(id){
    if(isPart(tree.byId.get(id)))linkedParts.add(id);
    else{
     const parent=tree.parents.get(id);
     if(!isPart(tree.byId.get(parent)))return;
     tracedCards.add(id);
     linkedParts.add(parent);
    }
   }
   if(loose.size)for(const edge of board.edges){
    if(edge.storyBranch||(edgeId&&edge.id!==edgeId))continue;
    if(loose.has(edge.from))traceEndpoint(edge.to);
    if(loose.has(edge.to))traceEndpoint(edge.from);
   }
  }
  const ancestry=new Map();
  for(let child of new Set([...focused,...owners,...linkedParts])){
   for(let parent=tree.parents.get(child);parent&&isPart(tree.byId.get(child));parent=tree.parents.get(child)){
    if(!ancestry.has(parent))ancestry.set(parent,new Set());
    ancestry.get(parent).add(child);
    child=parent;
   }
  }
  for(const id of selected){
   if(isPart(tree.byId.get(id)))for(const child of descendants(tree,id))focused.add(child);
  }
  for(const el of host.children){
   const id=el.dataset.id,parent=tree.parents.get(id);
   el.classList.toggle('story-material-in-focus',isPart(tree.byId.get(parent))&&!role(tree.byId.get(id))&&
    (focused.has(parent)||focused.has(id)||tracedCards.has(id)));
   el.classList.toggle('story-inspected-owner',owners.has(id)||linkedParts.has(id));
   el.classList.toggle('story-ancestor',ancestry.has(id));
  }
  ownershipLines.classList.toggle('story-line-focus',focused.size>0);
  for(const group of ownershipLines.children){
   const owner=group.dataset.storyOwner,whole=focused.has(owner);
   let related=whole||linkedParts.has(owner);
   for(const branch of group.querySelectorAll('[data-story-card]')){
    const active=whole||focused.has(branch.dataset.storyCard)||tracedCards.has(branch.dataset.storyCard);
    branch.classList.toggle('story-branch-muted',focused.size>0&&!active);
    branch.parentElement.classList.toggle('story-line-related',active);
    if(active)related=true;
   }
   group.classList.toggle('story-line-related',related);
   const trail=ancestry.get(owner);
   const path=trail?hierarchy(paintedTree,owner,paintedBoxes,gesture?.ids,trail):'';
   if(path)ownershipPath(group,'story-hierarchy-trail',path);
   else group.querySelector('.story-hierarchy-trail')?.remove();
  }
  const matches=new Set(),crossGroup=new Set();
  manual.classList.toggle('story-line-focus',focused.size>0);
  const partFor=id=>isPart(tree.byId.get(id))?id:tree.parents.get(id);
  for(const edge of board.edges){
   if(edgeId?edge.id===edgeId:focused.has(edge.from)||focused.has(edge.to))matches.add(edge.id);
   const from=partFor(edge.from),to=partFor(edge.to);
   if(from!==to&&(isPart(tree.byId.get(from))||isPart(tree.byId.get(to))))crossGroup.add(edge.id);
  }
  for(const line of manual.children){
   const id=line.dataset.edge;
   if(!id)continue;
   line.classList.toggle('story-line-related',matches.has(id));
   line.classList.toggle('story-cross-reference',crossGroup.has(id));
   line.classList.toggle('story-reference-hidden',referencesHidden&&tree.roots.length>0&&!branchCards.has(id));
  }
 }
 function inspectCard(event){
  const card=event.type==='pointerout'?event.relatedTarget:event.target;
  const el=card?.closest?.('#nodes>.node:not(.frame),#nodes>.node[data-story-role="part"]');
  const id=el?.dataset.id||null;
  if(id===hoverCard)return;
  hoverCard=id;
  if(board&&paintedTree&&!gesture&&!selected.size&&!edgeId)showLineFocus(paintedTree);
 }
 host.addEventListener('pointerover',inspectCard);
 host.addEventListener('pointerout',inspectCard);

 function storyCardAppearance(result){
  for(const el of host.children){
   const kind=role(result.byId.get(el.dataset.id)),index=result.numbers.get(el.dataset.id);
   const node=result.byId.get(el.dataset.id);
   el.classList.toggle('story-auto',auto(node));
   el.classList.toggle('story-card',typeof node?.storyFit==='boolean'&&['note','image'].includes(node.type));
   el.classList.toggle('story-owned-card',!kind&&result.parents.has(el.dataset.id));
   const shortTitle=node?.type==='note'&&node.storyFit&&/^\S{1,4}$/u.test(node.title?.trim()||'');
   el.classList.toggle('story-word',Boolean(shortTitle&&!node.image&&!node.images?.length&&
    ![node.body,node.annotation,node.userText,node.url].some(value=>value?.trim())));
   if(!kind)continue;
   el.dataset.storyRole=kind;
   const title=el.querySelector(':scope > .inner h3');
   if(index){
    const depth=index.split('.').length;
    el.style.setProperty('--story-depth',depth);
    el.classList.toggle('story-root',depth===1);
    el.classList.toggle('story-depth-even',depth%2===0);
    el.classList.toggle('story-has-children',Boolean(result.children.get(el.dataset.id)?.some(isPart)));
    if(title&&!title.firstElementChild){
     const tab=document.createElement('span');
     tab.className='story-part-tab';
     tab.append(...title.childNodes);
     title.append(tab);
    }
    let rail=el.querySelector('.story-layer-rail');
    if(depth>1){
     if(!rail){
      rail=document.createElement('span');rail.className='story-layer-rail';
      rail.title='拖动这段，连同它的子段和段内卡片一起移动';el.append(rail);
     }
    }else rail?.remove();
    let excerpt=el.querySelector('.part-excerpt');
    if(node.body?.trim()){
     if(!excerpt){excerpt=document.createElement('p');excerpt.className='part-excerpt';title?.after(excerpt)}
     if(excerpt.textContent!==node.body)excerpt.textContent=node.body;
    }else excerpt?.remove();
    const socket=el.querySelector(':scope > .port.bottom');
    el.style.setProperty('--story-outlet-drop',stemLength(node)+'px');
    if(socket)socket.title='拖到空白处新建卡片，拖到已有卡片上连线';
    if(enabled()&&!el.querySelector('.story-stem-grip')){
     const grip=document.createElement('button');
     grip.type='button';grip.className='story-stem-grip inline-ui';
     grip.title='上下拖动，调整出线长度';
     grip.setAttribute('aria-label',grip.title);
     grip.innerHTML='<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M5 6l3-3 3 3M5 10l3 3 3-3"/></svg>';
     grip.onkeydown=event=>{
      if(!['ArrowUp','ArrowDown','Home'].includes(event.key)||!enabled())return;
      event.preventDefault();event.stopPropagation();
      const current=board.nodes.find(part=>part.id===node.id);
      if(!isPart(current))return;
      const length=event.key==='Home'?whiteboardStoryLayout.outletDrop:stemLength(current)+(event.key==='ArrowUp'?-4:4);
      saveStemLength(current,stemLength({storyStemLength:length}));
      host.querySelector('[data-id="'+CSS.escape(node.id)+'"] .story-stem-grip')?.focus({preventScroll:true});
     };
     grip.onpointerdown=event=>startStemDrag(event,node.id);
     el.append(grip);
    }
    if(enabled()&&!el.querySelector('.part-edit')){
     const edit=document.createElement('button');edit.type='button';edit.className='part-edit inline-ui';
     edit.setAttribute('aria-label','编辑段落');edit.title='编辑段落';edit.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 15 10-10 4 4L9 19l-5 1zM13 7l4 4"/></svg>';
     edit.onclick=event=>{event.stopPropagation();editPart(node.id)};
     el.insertBefore(edit,el.querySelector(':scope > .story-stem-grip'));
    }
   }
  }
 }

 let pendingFit=0,projection=null,firstDraft=null;
 function fitCards(){
  pendingFit=0;
  if(!enabled()||gesture||!canvas.clientWidth||!canvas.clientHeight)return;
  const lookup=new Map([...host.children].map(el=>[el.dataset.id,el]));
  if(firstDraft&&(editorId!==firstDraft.id||!board.nodes.includes(firstDraft)))firstDraft=null;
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
   const empty=!phrase&&!hasImage;
   if(empty&&editorId===n.id)firstDraft=n;
   const writing=empty||n===firstDraft;
   const width=Math.min(362,Math.max(writing?n.w:72,phrase+34,hasImage?(ratio?Math.min(340,Math.max(135,250*ratio)):244):0));
   const widthChanged=n.w!==width;
   if(widthChanged){
    n.w=width;
    el.style.width=width+'px';
   }
   // The shared draw grows the fields before applying the story card padding.
   // Recheck them at the final width, even if Undo restored that same width.
   growContentFields(el);
   const measured=whiteboardSizing.measure(n,el);
   const height=measured===null?null:writing?Math.max(n.h,measured):measured;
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
 let drawingStoryNodes=false;
 const beforeDraw=drawNodes;
 drawNodes=function(){
  if(!anyStory()){
   paintedTree=null;paintedBoxes=null;lastFocus=null;routingChannels.clear();previewHiddenBranches.clear();
   $('edgePaths').classList.remove('story-line-focus');
   drawTimelines(null);
   if(ownershipLines.firstChild)ownershipLines.replaceChildren();
   return beforeDraw();
  }
  const previewing=gesture?.type==='story'||gesture?.type==='story-group';
  const result=previewing?(gesture.preview||gesture.base):reflow();
  drawingStoryNodes=true;
  try{beforeDraw()}finally{drawingStoryNodes=false}
  storyCardAppearance(result);
  if(projection)paintProjection(projection,gesture?.ids);
  showOwnership(result,projection||result.boxes);
  drawEdges();
  if(board.nodes.some(auto))scheduleFit();
 };
 document.addEventListener('input',event=>{if(event.target.closest('.story-auto,.node[data-story-role]'))scheduleFit()});
 document.addEventListener('load',event=>{if(event.target.matches?.('.story-auto img'))scheduleFit()},true);
 window.addEventListener('creative-board-loading',()=>{
  if(loading||!paintedTree||!anyStory())return;
  storyCardAppearance(paintedTree);
  drawTimelines(paintedTree,paintedBoxes);
  scheduleFit();
 });
 document.fonts?.ready.then(scheduleFit);
 new ResizeObserver(()=>{if(anyStory())scheduleFit()}).observe(canvas);

 // Preserve the board and history while the mouse is down. The edge renderer
 // reads the same projected boxes as the cards, so endpoints never lag behind.
 const boundsBeforeStory=connectorBounds;
 connectorBounds=function(n){return projection?.get(n.id)||boundsBeforeStory(n)};
 const originalAnchor=anchor;
 const drawManualEdges=drawEdges;
 drawEdges=function(changedIds){
  if(drawingStoryNodes)return;
  // A third card can move across a hand-drawn relation even if its ends stay still.
  drawManualEdges(paintedTree?.roots.length?null:changedIds);
  if(board&&paintedTree)showLineFocus(paintedTree);
 };
 anchor=function(n,side){
  const source=gesture?.type==='story-stem'&&gesture.node===n?{storyStemLength:gesture.length}:n;
  return isPart(n)&&side==='bottom'?whiteboardStoryLayout.outlet(connectorBounds(n),source):originalAnchor(n,side);
 };
 function cardRelationRoute(a,b,sides,label){
  const obstacle=n=>{
   const box=connectorBounds(n);
   return {id:n.id,...box,part:isPart(n),inkHeight:isPart(n)?Math.min(box.h,whiteboardStoryLayout.heading):box.h};
  };
  const scene=()=>board.nodes.some(isPart)?board.nodes.map(obstacle):null;
  const pass=connectorReadPass;
  if(pass&&pass.storyObstacles===undefined)pass.storyObstacles=scene();
  const boxes=(pass?pass.storyObstacles:scene())||[obstacle(a),obstacle(b)];
  const owners=new Set();
  for(const endpoint of [a,b]){
   let id=endpoint.id;
   while(id&&!owners.has(id)){owners.add(id);id=paintedTree?.parents.get(id)}
  }
  const channels=[...owners].flatMap(id=>routingChannels.get(id)||[]);
  const prior=pass?.storyObstacles?(pass.manualSegments??=[]):null;
  return connectorWire(sides,boxes,a.id,b.id,label,channels,prior);
 }
 function paintProjection(boxes,dragging,movingOnly=false){
  for(const el of host.children){
   const id=el.dataset.id;
   if(movingOnly&&!dragging.has(id))continue;
   const box=boxes.get(id);
   if(box)setRect(el,box);
   el.classList.toggle('story-dragged',!!dragging?.has(id));
  }
 }
 function setDrop(message,box,targetId,placementChanged=false){
  const messageChanged=dropStatus.textContent!==message;
  if(messageChanged)dropStatus.textContent=message;
  dropStatus.hidden=false;
  if(!box)dropStatus.classList.remove('story-drop-status-above');
  else if(placementChanged||messageChanged){
   const {y,z}=view(),bottom=y+(box.y+box.h)*z,feedbackTop=canvas.clientHeight-62-dropStatus.offsetHeight;
   dropStatus.classList.toggle('story-drop-status-above',bottom+4>feedbackTop);
  }
  marker.hidden=!box;
  if(box)setRect(marker,box);
  for(const el of host.children)el.classList.toggle('story-drop-target',el.dataset.id===targetId);
 }
 function clearDrop(){
  dropStatus.hidden=marker.hidden=insertionGuide.hidden=nestSlot.hidden=true;
  nestSlot.classList.remove('is-active');
  for(const el of host.children)el.classList.remove('story-drop-target','story-nest-available','story-dragged');
 }
 function showInsertionGuide(box,vertical=false){
  insertionGuide.hidden=!box;
  if(!box)return;
  const pixel=1/view().z;
  setRect(insertionGuide,vertical?{x:box.x,y:box.y-5*pixel,w:box.w,h:3*pixel}:
   {x:box.x-5*pixel,y:box.y-3*pixel,w:3*pixel,h:Math.min(box.h,whiteboardStoryLayout.heading)+6*pixel});
 }

 function admissible(g,parent){
  if(g.ids.has(parent.id)||!canOwn(parent,g.node))return false;
  if(!isPart(g.node))return true;
  const depth=g.base.numbers.get(parent.id)?.split('.').length||0;
  const subtreeDepth=Math.max(...[...g.ids].map(id=>g.base.numbers.get(id)?.split('.').length||0))-g.base.numbers.get(g.node.id).split('.').length+1;
  return depth+subtreeDepth<=maximumDepth;
 }
 // Only visible destinations capture a card. Empty space between a short
 // note and a tall image can still be used for an independent reference.
 function outletDistance(node,box,point){
  const joint=whiteboardStoryLayout.outlet(box,node),dx=Math.abs(point.x-joint.x),dy=point.y-joint.y;
  const radius=Math.min(box.w/2,Math.max(14,12/view().z));
  return dx<=radius&&dy>=-Math.min(8,stemLength(node))&&dy<=32?Math.hypot(dx,dy):Infinity;
 }
 function cardDestination(tree,point,accept,currentOwner,previousOwner){
  let container=null,area=Infinity;
  for(const [id,box] of tree.boxes){
   const node=tree.byId.get(id);
   if(!role(node)||!accept(node))continue;
   const h=isPart(node)?tree.headerByPart.get(id):box.h;
   if(box.w*h<area&&contains({...box,h},point,previousOwner===id?4:0)){
    container=id;area=box.w*h;
   }
  }
  if(container)return {id:container,append:true};
  for(const [id,columns] of tree.columnsByOwner){
   if(!accept(tree.byId.get(id)))continue;
   let previous=null;
   for(const [card] of columns){
    const box=tree.boxes.get(card.id);
    const padding=currentOwner===id?14:previousOwner===id?4:0;
    if(contains(box,point,padding))return {id};
    if(previous){
     const start=previous.x+previous.w,top=Math.max(previous.y,box.y);
     const bottom=Math.min(previous.y+previous.h,box.y+box.h);
     if(point.x>=start&&point.x<=box.x&&point.y>=top&&point.y<=bottom)return {id};
    }
    previous=box;
   }
  }
  // The narrow strip immediately below each socket accepts an attachment,
  // even before the first card exists. Empty areas beside it stay free.
  let nearest=null,distance=Infinity;
  for(const id of tree.numbers.keys()){
   const node=tree.byId.get(id);
   if(!accept(node))continue;
   const d=outletDistance(node,tree.boxes.get(id),point);
   if(d<distance){nearest=id;distance=d}
  }
  return nearest?{id:nearest,append:true}:{};
 }
 function approachingPocket(offer,point,z){
  const {entry,box}=offer,dy=point.y-entry.y,travel=box.y+box.h/2-entry.y;
  const progress=dy/travel;
  const aimX=entry.x+(box.x+box.w/2-entry.x)*Math.min(1,progress);
  return Math.abs(dy)>2/z&&progress>0&&progress<=1+box.h/(2*Math.abs(travel))&&Math.abs(point.x-aimX)<10/z;
 }
 function childSlot(g,id,point){
  const children=(g.base.children.get(id)||[]).filter(child=>isPart(child)&&!g.ids.has(child.id));
  const previous=g.drop?.parentId===id?g.drop.index:-1;
  const slop=4/view().z;
  const across=g.base.childAxes.get(id)==='x';
  const index=children.findIndex((child,i)=>{
   const box=g.base.extentByPart.get(child.id);
   const midpoint=across?box.x+box.w/2:box.y+Math.min(whiteboardStoryLayout.heading,box.h)/2;
   return (across?point.x:point.y)<midpoint+
    (previous<0?0:i<previous?-slop:slop);
  });
  return {children,index:index<0?children.length:index};
 }
 function partDrop(g,point){
  const {base}=g,offer=g.offer;
  const {z}=view(),slop=Math.min(10,4/z);
  if(offer&&contains(offer.box,point,g.drop?.intent==='nest'?slop:0)){
   const children=base.children.get(offer.id)||[];
   return {parentId:offer.id,index:children.filter(isPart).length,intent:'nest',targetId:offer.id};
  }
  // Expanding a leaf changes the row underneath the pointer. Keep the
  // chosen pocket until the pointer leaves it or returns to the title.
  if(g.facePocket&&contains(g.facePocket.box,point,slop/2))return g.facePocket.drop;
  g.facePocket=null;
  const hit=boxes=>[...boxes].filter(([id,box])=>!g.ids.has(id)&&isPart(base.byId.get(id))&&contains(box,point))
   .sort((a,b)=>a[1].w*a[1].h-b[1].w*b[1].h)[0];
  const visible=hit(projection||base.boxes);
  const offerOwner=offer&&base.parents.get(offer.id);
  const offerBox=offer&&base.boxes.get(offer.id);
  const inStackGutter=offerOwner&&base.childAxes.get(offerOwner)==='y'&&offerOwner===base.parents.get(g.node.id)&&offerBox&&
   (point.x<offerBox.x+offerBox.w*.25||point.x>offerBox.x+offerBox.w*.75);
  const approaching=offer&&g.drop?.intent==='order'&&!inStackGutter&&approachingPocket(offer,point,z);
  if(approaching&&visible?.[0]!==offer.id)return g.drop;
  if(visible&&admissible(g,base.byId.get(visible[0]))){
   const [id,box]=visible,headerHeight=Math.min(box.h,whiteboardStoryLayout.heading);
   const lower=box.y+headerHeight*.68;
   // A narrow lower-centre landing is spatial: it works from either side and
   // between siblings, while the heading and its outer edges stay reorder zones.
   const sideMargin=box.w*.25;
   const pocket={x:box.x+sideMargin,y:lower,w:box.w-2*sideMargin,h:box.y+headerHeight-lower};
   if(id!==base.parents.get(g.node.id)&&contains(pocket,point)){
    const drop={parentId:id,index:0,intent:'nest',targetId:id};
    g.facePocket={box:pocket,drop};
    return drop;
   }
  }
  if(offer&&g.drop?.intent==='order'){
   // A peer moves away as the insertion gap opens. Travelling from the
   // original heading to that same visible peer must not close the gap
   // halfway there. Switch sides only after crossing its displayed middle.
   const shown=g.preview?.boxes.get(offer.id),original=base.boxes.get(offer.id);
   if(shown&&original&&Math.abs(shown.x-original.x)>slop&&
      point.y>=shown.y&&point.y<shown.y+whiteboardStoryLayout.heading&&
      point.x>=Math.min(shown.x,original.x)&&point.x<=Math.max(shown.x+shown.w,original.x+original.w)){
    const peers=(g.drop.parentId?base.children.get(g.drop.parentId)||[]:base.tracks.get(g.drop.track?.id??null)||[]).filter(peer=>isPart(peer)&&!g.ids.has(peer.id));
    const at=peers.findIndex(peer=>peer.id===offer.id),mid=shown.x+shown.w/2;
    if(at>=0&&((g.drop.index===at+1&&shown.x<original.x&&point.x>=mid-slop)||
       (g.drop.index===at&&shown.x>original.x&&point.x<=mid+slop))){
     if(Math.abs(point.y-offer.entry.y)*z<4)offer.entry.x=point.x;
     return g.drop;
    }
   }
   // Protect a direct move to the named pocket across a shifted row.
   if(approaching)return g.drop;
  }
  const target=visible||hit(base.boxes);
  const targetId=target?.[0],originalParent=base.parents.get(g.node.id)||null;
  const overHeading=target&&point.y<target[1].y+whiteboardStoryLayout.heading;
  if(target&&!overHeading&&targetId!==originalParent&&admissible(g,base.byId.get(targetId))){
   return {parentId:targetId,index:childSlot(g,targetId,point).index,intent:'nest',targetId};
  }
  if(overHeading&&offer?.id===targetId&&g.drop?.intent==='order'&&Math.abs(point.y-offer.entry.y)*z<3)
   offer.entry.x=point.x;
  let parentId=targetId?base.parents.get(targetId)||null:null;
  if(targetId===originalParent&&!overHeading)parentId=originalParent;
  if(parentId){
   const {children,index}=childSlot(g,parentId,point),neighbor=children[index]||children.at(-1);
   const placement=neighbor?'插在「'+(neighbor.title||'未命名 Part')+'」'+(index===children.length?'后':'前'):'放在此处';
   return {parentId,index,intent:'order',targetId:overHeading?targetId:null,placement};
  }
  // Only the neighbourhood of an existing heading attracts a Part. Use
  // the original rows for hit testing while neighbours animate aside.
  let row=overHeading?base.tracks.get(trackOf(base.byId.get(targetId))?.id??null):null;
  if(!row){
   let nearest=Infinity;
   for(const roots of base.tracks.values()){
    const first=base.boxes.get(roots[0].id),last=base.boxes.get(roots.at(-1).id);
    const dx=Math.max(first.x-point.x,0,point.x-last.x-last.w);
    const dy=Math.max(first.y-point.y,0,point.y-first.y-whiteboardStoryLayout.heading);
    const distance=Math.hypot(dx,dy)*z;
    const catchment=g.drop?.intent==='order'&&g.drop.track?.id===trackOf(roots[0])?.id?36:26;
    if(distance<=catchment&&distance<nearest){nearest=distance;row=roots}
   }
  }
  if(!row){
   g.freeTrackId??=uid();
   const original=g.original.get(g.node.id);
   return {parentId:null,index:0,intent:'free',track:{id:g.freeTrackId,x:original.x+point.x-g.start.x,y:original.y+point.y-g.start.y}};
  }
  const track=trackOf(row[0]),peers=row.filter(peer=>!g.ids.has(peer.id));
  const previous=g.drop?.intent==='order'&&g.drop.track?.id===track?.id?g.drop.index:-1;
  const index=peers.findIndex((peer,i)=>{
   const box=base.boxes.get(peer.id),midpoint=box.x+box.w/2;
   return point.x<midpoint+(previous<0?0:i<previous?-slop:slop);
  });
  const position=index<0?peers.length:index;
  const lastBox=offer&&base.boxes.get(offer.id);
  const keepOffer=offer?.orderIndex===position&&row.some(peer=>peer.id===offer.id);
  const cueTarget=overHeading?targetId:keepOffer?offer.id:null;
  const nearLast=lastBox&&point.x>=lastBox.x&&point.x<=lastBox.x+lastBox.w;
  const hovered=overHeading||nearLast?peers.findIndex(peer=>peer.id===cueTarget):-1;
  const afterHovered=hovered>=0&&position===hovered+1;
  const neighbor=afterHovered?peers[hovered]:peers[position]||peers.at(-1);
  const placement=neighbor?'插在「'+(neighbor.title||'未命名 Part')+'」'+(afterHovered||index<0?'后':'前'):'放在此处';
  return {parentId,track,index:position,intent:'order',targetId:cueTarget,placement};
 }
 function storyControlBounds(){
  return [$('creationDock'),$('canvasTools'),tools].map(el=>el.getBoundingClientRect()).filter(r=>r.height);
 }
 function nestCueY(box,x,w,h,preview,g){
  const {x:panX,y:panY,z}=view(),rect=canvas.getBoundingClientRect();
  const left=rect.left+panX+x*z,right=left+w*z,top=rect.top+panY;
  const toWorld=y=>(y-top)/z;
  const start=toWorld(rect.top+4),end=toWorld(rect.bottom-4),gap=4/z;
  const rowBuffer=partOrderBuffer/z;
  const bands=rects=>rects.filter(r=>r.width&&r.height&&r.left<right&&r.right>left)
   .map(r=>({start:toWorld(r.top)-gap,end:toWorld(r.bottom)+gap}));
  const controls=bands([...storyControlBounds(),dropStatus.getBoundingClientRect()]);
  const headings=[...preview.numbers.keys()].filter(id=>!g.ids.has(id)).map(id=>preview.boxes.get(id))
   .filter(heading=>heading.x<x+w&&heading.x+heading.w>x)
   .map(heading=>({start:heading.y-gap,end:heading.y+whiteboardStoryLayout.heading+rowBuffer}));
  const fields=host.querySelectorAll(':scope > .node:not(.frame) :is([data-preview-id=title],#title)');
  const labels=$('edgePaths').querySelectorAll('.connector text');
  const readableText=bands([...fields,...labels].map(el=>el.getBoundingClientRect()));
  const headingEnd=box.y+Math.min(box.h,whiteboardStoryLayout.heading);
  const below=(box.h>whiteboardStoryLayout.heading+60?headingEnd:box.y+box.h)+rowBuffer;
  const above=box.y-h-gap;
  const required=[...controls,...headings];
  const findClearBand=blocked=>{
   const fits=y=>y>=start&&y+h<=end&&blocked.every(band=>y+h<=band.start||y>=band.end);
   const closest=[below,above].find(fits);
   if(closest!==undefined)return closest;
   return [headingEnd+rowBuffer,start,end-h,...blocked.flatMap(band=>[band.start-h,band.end])]
    .filter(y=>(y+h+gap<=box.y||y>=headingEnd+gap)&&fits(y))
    .sort((a,b)=>Math.abs(a-headingEnd)-Math.abs(b-headingEnd))[0];
  };
  // Keep the drop available on a crowded canvas, and prefer a nearby band
  // where the card titles and relationship labels remain readable.
  const clear=findClearBand([...required,...readableText])??findClearBand(required);
  if(clear!==undefined)return clear;
  const fallback=Math.max(start,Math.min(end-h,headingEnd+gap));
  return controls.some(b=>fallback<b.end&&fallback+h>b.start)?undefined:fallback;
 }
 function showNestSlot(g,preview){
  const id=g.drop?.targetId,target=g.base.byId.get(id),box=preview.boxes.get(id);
  if(!isPart(g.node)||!target||!box||!admissible(g,target)){
   g.offer=null;
   nestSlot.hidden=true;
   nestSlot.classList.remove('is-active');
   return;
  }
  if(g.offer?.id!==id){
   const {x:panX,z}=view();
   const label='放入 '+(target.title||'未命名 Part');
   const fontSize=Math.max(14,11/z);
   const desiredWidth=textWidth(label,'600 '+fontSize+'px "Microsoft YaHei", sans-serif')+Math.max(16,12/z);
   const margin=Math.min(6,canvas.clientWidth/4),leftEdge=(margin-panX)/z,rightEdge=(canvas.clientWidth-margin-panX)/z;
   const w=Math.min(rightEdge-leftEdge,Math.max(box.w-8,90/z),Math.max(74,desiredWidth));
   const h=Math.max(22,24/z);
   // The peer can move its entire width to make space. Keep its named
   // pocket within reach of the grip, including on a partially visible row.
   const grip=g.point.x,nearest=Math.max(box.x,Math.min(box.x+box.w-w,grip-w/2));
   const idealX=grip<box.x-12/z||grip>box.x+box.w+12/z?grip-w/2:nearest;
   const x=Math.min(rightEdge-w,Math.max(leftEdge,idealX)),y=nestCueY(box,x,w,h,preview,g);
   if(y===undefined){
    g.offer=null;
    nestSlot.hidden=true;
    return;
   }
   const area={x,y,w,h};
   g.offer={id,orderIndex:g.drop.index,box:area,entry:{...g.point}};
   nestSlot.dataset.storyTarget=id;
   nestSlot.textContent=label;
   nestSlot.style.fontSize=fontSize+'px';
   setRect(nestSlot,area);
  }
  nestSlot.hidden=false;
  nestSlot.classList.toggle('is-active',g.drop.intent==='nest');
 }

 function cardDrop(g,point){
  const {base}=g;
  let {id:parentId,append}=cardDestination(base,point,node=>admissible(g,node),
   base.parents.get(g.node.id),g.drop?.parentId);
  const previous=base.byId.get(g.drop?.parentId),shown=previous&&projection?.get(previous.id);
  if(!parentId&&shown&&isPart(previous)&&Number.isFinite(outletDistance(previous,shown,point))){
   parentId=previous.id;append=true;
  }
  const peers=(base.children.get(parentId)||[]).filter(peer=>!g.ids.has(peer.id)&&!isPart(peer));
  if(!isPart(base.byId.get(parentId))||!(base.columnsByOwner.get(parentId)?.length>1)){
   const index=peers.findIndex(peer=>{
    const box=base.boxes.get(peer.id);
    return point.y<box.y+box.h/2;
   });
   return {parentId,index:index<0?peers.length:index};
  }
  // Read a bank in row order. Its actual card faces, including gaps in
  // a wrapped row, determine which side of the nearest item receives it.
  let nearest=null,best=Infinity;
  for(const [index,peer] of peers.entries()){
   const box=base.boxes.get(peer.id);
   const dx=Math.max(box.x-point.x,0,point.x-box.x-box.w);
   const dy=Math.max(box.y-point.y,0,point.y-box.y-box.h);
   const dist=dx*dx+dy*dy;
   if(dist<best){nearest={index,box};best=dist}
  }
  if(!nearest||append)return {parentId,index:peers.length};
  const {index,box}=nearest,lip=Math.min(10/view().z,box.h/4);
  const before=point.y<box.y+lip||(point.y<=box.y+box.h-lip&&point.x<box.x+box.w/2);
  return {parentId,index:before?index:index+1};
 }
 function withPlacement(g,drop,position){
  const peers=sequence(g.base,g.node,drop.parentId,drop.index,drop.track||null),ranks=new Map(peers.map((peer,i)=>[peer.id,i]));
  return board.nodes.map(n=>{
   if(!ranks.has(n.id))return n;
   if(n.id!==g.node.id)return {...n,storyOrder:ranks.get(n.id)};
   return {...n,...position,storyParent:drop.parentId,storyTrack:drop.track||undefined,storyOrder:ranks.get(n.id)};
  });
 }
 const reduceMovement=matchMedia('(prefers-reduced-motion: reduce)');
 function setPreview(g,preview){
  const previous=projection||g.base.boxes;
  cancelAnimationFrame(g.motion?.frame);
  g.motion=null;
  g.preview=preview;
  projection=new Map(preview.boxes);
  if(!isPart(g.node)||reduceMovement.matches)return;

  const moving=[];
  for(const el of host.children){
   const id=el.dataset.id,from=previous.get(id),to=projection.get(id);
   if(g.ids.has(id)||!from||!to)continue;
   if(from.x!==to.x||from.y!==to.y||from.w!==to.w||from.h!==to.h)moving.push({id,el,from,to});
  }
  if(!moving.length)return;
  // One geometry drives the paper, its joint and both kinds of line. The
  // grabbed subtree stays under the pointer; only its displaced peers ease.
  const motion=g.motion={start:performance.now()};
  function advance(now){
   const t=Math.min(1,(Math.max(0,now-motion.start)+5)/100);
   const amount=1-(1-t)**3;
   for(const row of moving){
    const {from,to,id}=row;
    const box=t===1?to:{
     x:from.x+(to.x-from.x)*amount,y:from.y+(to.y-from.y)*amount,
     w:from.w+(to.w-from.w)*amount,h:from.h+(to.h-from.h)*amount
    };
    projection.set(id,box);
    if(!row.el?.isConnected)row.el=host.querySelector('[data-id="'+CSS.escape(id)+'"]');
    if(row.el)setRect(row.el,box);
   }
   return t<1;
  }
  function tick(now){
   if(gesture!==g||g.motion!==motion)return;
   const pending=advance(now);
   showOwnership(g.preview,projection);
   drawEdges();
   if(pending)motion.frame=requestAnimationFrame(tick);else g.motion=null;
  }
  advance(motion.start);
  motion.frame=requestAnimationFrame(tick);
 }
 function updateDrag(g,point){
  const dx=point.x-g.start.x,dy=point.y-g.start.y;
  if(!g.changed&&Math.hypot(dx,dy)*view().z<5)return;
  g.changed=true;
  g.point=point;
  const folder=role(g.node)==='folder';
  const part=isPart(g.node);
  const previous=g.drop;
  g.drop=folder?null:part?partDrop(g,point):cardDrop(g,point);
  const placementChanged=!g.preview||previous?.parentId!==g.drop?.parentId||previous?.index!==g.drop?.index||previous?.track?.id!==g.drop?.track?.id;
  const movingReference=!part&&!folder&&!g.drop.parentId&&
   (g.base.widthReferences.has(g.node.id)||g.preview?.widthReferences.has(g.node.id)||
    placementChanged&&board.edges.some(e=>e.from===g.node.id||e.to===g.node.id));
  if(placementChanged||movingReference){
   const original=g.original.get(g.node.id);
   const position=movingReference?{x:original.x+dx,y:original.y+dy}:null;
   setPreview(g,g.drop?layout(withPlacement(g,g.drop,position),g.origin,titleWidth,board.edges):g.base);
  }
  // Pointer motion within one slot only moves the dragged group. A new slot
  // is what changes the other Parts and the insertion frame.
  const {preview}=g;
  const boxes=projection;
  const landing=preview.boxes.get(g.node.id);
  for(const id of g.ids){
   const original=g.original.get(id);
   boxes.set(id,{...original,x:original.x+dx,y:original.y+dy});
  }
  paintProjection(boxes,g.ids,!placementChanged&&!movingReference);
  if(placementChanged)storyCardAppearance(preview);
  showOwnership(g.preview,boxes);
  const parent=g.base.byId.get(g.drop?.parentId);
  const reorder=parent?.id===g.base.parents.get(g.node.id);
  const inserting=g.drop?.intent==='order';
  showInsertionGuide(inserting?landing:null,Boolean(parent)&&preview.childAxes.get(parent.id)==='y');
  const message=g.drop?.intent==='free'?'独立时间线':part?(inserting?(parent?'':'移到顶层，')+g.drop.placement:
   '放入 '+parent.title):parent?(reorder?'在 '+parent.title+' 内调整顺序':'收进 '+parent.title):folder?'移动文件夹':'自由摆放';
  marker.dataset.intent=inserting?'order':'inside';
  setDrop(message,g.drop?.intent==='free'?null:parent||part?landing:null,inserting?null:parent?.id,placementChanged);
  if(inserting!==g.lastInserting||g.drop?.targetId!==g.lastTarget){
   for(const el of host.children)el.classList.toggle('story-nest-available',inserting&&el.dataset.id===g.drop.targetId);
   g.lastInserting=inserting;g.lastTarget=g.drop?.targetId;
  }
  drawEdges();
  showNestSlot(g,preview);
 }

 // At overview scale, the transparent targets of a child and its parent can overlap.
 function nearestBottomOutlet(hit,x,y,exclude){
  const selector='.node[data-story-role="part"]>.port.bottom';
  if(!hit?.matches(selector)&&!hit?.closest?.('#links .connector'))return hit;
  let nearest=hit,distance=Infinity;
  for(const port of document.elementsFromPoint(x,y)){
   if(!port.matches(selector)||port.parentElement.dataset.id===exclude)continue;
   const rect=port.getBoundingClientRect(),d=Math.hypot(x-rect.left-rect.width/2,y-rect.top-rect.height/2);
   if(d<distance){nearest=port;distance=d}
  }
  return nearest;
 }
 let hoveredPort=null,nearPort=null;
 function highlightOutlet(hit,nearest){
  if(hit===nearest)hit=nearest=null;
  if(hit===hoveredPort&&nearest===nearPort)return;
  hoveredPort?.classList.remove('story-outlet-behind');
  nearPort?.classList.remove('story-outlet-nearest');
  hoveredPort=hit;nearPort=nearest;
  hoveredPort?.classList.add('story-outlet-behind');
  nearPort?.classList.add('story-outlet-nearest');
 }
 canvas.addEventListener('pointerleave',()=>highlightOutlet(null,null));

 // A wide wire hit area may cover the selected Part's stem handle.
 canvas.addEventListener('pointerdown',event=>{
  if(event.button!==0||space||gesture||!enabled()||!event.target.matches('.connector-hit'))return;
  const grip=document.elementsFromPoint(event.clientX,event.clientY).find(el=>el.matches('.story-stem-grip'));
  if(grip)startStemDrag(event,grip.parentElement.dataset.id);
 },true);

 const pointerDown=canvas.onpointerdown;
 canvas.onpointerdown=function(event){
  highlightOutlet(null,null);
  if(event.button===0&&!space){
   let target=nearestBottomOutlet(event.target,event.clientX,event.clientY);
   const x=event.clientX,y=event.clientY;
   const resize=target.matches('.resize')&&target.closest('.node').getBoundingClientRect();
   const outsideResize=resize&&(x<resize.left||x>resize.right||y<resize.top||y>resize.bottom);
   if(target===event.target&&(outsideResize||target.matches('.connector-hit'))){
    target=document.elementsFromPoint(x,y).find(el=>el.matches('.node[data-story-role="part"] > .inner h3'))||target;
   }
   if(target!==event.target)event=eventWithTarget(event,target);
  }
  const el=event.target.closest('.node[data-id]'),node=el&&board?.nodes.find(n=>n.id===el.dataset.id);
  if(enabled()&&isPart(node)&&event.target.dataset.port==='bottom'&&event.button===0&&!space){
   const outlet=nearestBottomOutlet(event.target,event.clientX,event.clientY),id=outlet.parentElement.dataset.id;
   pointerDown.call(this,event);
   if(gesture?.type==='link'){
    if(gesture.id!==id){gesture.id=id;gesture.start=anchor(board.nodes.find(n=>n.id===id),'bottom')}
    gesture.storySocketStart={x:event.clientX,y:event.clientY};
   }
   return;
  }
  const active=anyStory();
  const normal=!enabled()||event.button!==0||space||event.shiftKey||gesture||!node||
   event.target.closest('.inline-ui,[data-port],.resize,button,a,input,textarea,select,video,audio,[contenteditable]');
  if(!active||normal||node.type==='frame'&&!role(node)||selected.has(node.id)&&selected.size>1||
     !role(node)&&!node.storyParent&&!board.nodes.some(role)){
   pointerDown.call(this,event);
   if(enabled()&&gesture?.type==='move'&&gesture.points?.some(p=>paintedTree?.parents.has(p.id)||role(paintedTree?.byId.get(p.id))))
    beginGroupMove(gesture);
   return;
  }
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
 function saveStemLength(node,length){
  if(stemLength(node)===length)return;
  undoPoint();
  node.storyStemLength=length;
  render();change();
 }
 // Use one unpublished placement for selected Parts, descendants, cards and wires.
 function beginGroupMove(g,base=currentLayout()){
  const ids=new Set(g.points.map(p=>p.id));
  for(const id of [...ids])for(const child of descendants(base,id))ids.add(child);
  const roots=[...ids].filter(id=>!ids.has(base.parents.get(id))).map(id=>base.byId.get(id));
  const rows=new Map();
  for(const node of roots.filter(isPart)){
   const parent=base.parents.get(node.id),track=trackOf(node);
   const key=parent?'parent:'+parent:'row:'+JSON.stringify(track?.id??null);
   let row=rows.get(key);
   if(!row){
    const complete=!parent&&base.tracks.get(track?.id??null)?.every(n=>ids.has(n.id));
    row={members:[],id:complete?(track?.id??null):uid(),anchor:complete?(track||origin()):null};rows.set(key,row);
   }
   row.members.push(node);
  }
  for(const row of rows.values())row.members.sort((a,b)=>(a.storyOrder||0)-(b.storyOrder||0));
  Object.assign(g,{type:'story-group',base,ids,roots,rows,origin:origin()});
 }
 function moveGroup(g,point){
  const dx=point.x-g.start.x,dy=point.y-g.start.y;
  if(!g.changed&&Math.hypot(dx,dy)*view().z<5)return;
  g.changed=true;g.nextOrigin=g.origin;
  if(dx===0&&dy===0){
   g.preview=g.base;g.edits=null;projection=null;
   render();
   return;
  }
  const edits=new Map(g.roots.map(n=>[n.id,{...n,x:n.x+dx,y:n.y+dy}]));
  for(const copy of edits.values()){
   if(copy.storyParent){delete copy.storyParent;delete copy.storyOrder;delete copy.storyHiddenOutlet}
  }
  for(const row of g.rows.values()){
   const first=row.anchor||row.members[0],start={x:first.x+dx,y:first.y+dy};
   if(row.id===null)g.nextOrigin=start;
   for(const [i,n] of row.members.entries()){
    const copy=edits.get(n.id);setPartTrack(copy,row.id===null?null:{id:row.id,...start});
    if(!g.wholeTrack)copy.storyOrder=i;
   }
  }
  g.edits=edits;
  const tree=g.preview=layout(board.nodes.map(n=>edits.get(n.id)||n),g.nextOrigin,titleWidth,board.edges);
  projection=new Map(tree.boxes);
  for(const node of edits.values())if(!projection.has(node.id))projection.set(node.id,xywh(node));
  paintProjection(projection,g.ids);storyCardAppearance(tree);showOwnership(tree,projection);drawEdges();
 }
 function finishGroup(g,cancel){
  gesture=null;projection=null;document.body.classList.remove('canvas-gesture');
  if(!cancel&&g.edits&&enabled()){
   undoPoint();board.storyOrigin=g.nextOrigin;
   for(const node of g.roots){
    const next=g.edits.get(node.id);
    updateStoryParent(node,g.base,g.base.parents.get(node.id),next.storyParent);
    if(isPart(node))setPartTrack(node,trackOf(next));
    if(next.storyOrder===undefined)delete node.storyOrder;else node.storyOrder=next.storyOrder;
    node.x=next.x;node.y=next.y;
   }
   change();
  }
  for(const el of host.children)el.classList.remove('story-dragged');
  if(g.changed)render();else refreshSelectionUI();
 }
 function startStemDrag(event,id){
  if(event.button!==0||!enabled()||gesture)return;
  const node=board.nodes.find(part=>part.id===id);
  if(!isPart(node))return;
  event.preventDefault();event.stopPropagation();
  const length=stemLength(node);
  gesture={type:'story-stem',pointerId:event.pointerId,node,length,originalLength:length,startY:event.clientY};
  canvas.focus({preventScroll:true});
  canvas.setPointerCapture(event.pointerId);
 }
 canvas.onpointermove=function(event){
  if(gesture?.type==='story-group'){
   if(event.pointerId===gesture.pointerId)moveGroup(gesture,worldPoint(event.clientX,event.clientY));
   return;
  }
  if(gesture?.type==='story-stem'){
   const g=gesture;
   if(event.pointerId!==g.pointerId)return;
   const length=stemLength({storyStemLength:g.originalLength+(event.clientY-g.startY)/view().z});
   if(length===g.length)return;
   g.length=length;
   const preview=layout(board.nodes.map(node=>node===g.node?{...node,storyStemLength:length}:node),origin(),titleWidth,board.edges);
   projection=preview.boxes;
   paintProjection(projection);
   storyCardAppearance(preview);
   showOwnership(preview);drawEdges();
   return;
  }
  if(!gesture)highlightOutlet(event.target,nearestBottomOutlet(event.target,event.clientX,event.clientY));
  if(gesture?.storySocketStart){
   if(event.pointerId!==gesture.pointerId)return;
   pointerMove.call(this,event);
   const direct=outletDrop(event,gesture,gesture.current,gesture.snap);
   outletHint.hidden=!direct;
   if(direct){
    const rect=canvas.getBoundingClientRect();
    outletHint.style.setProperty('--outlet-x',event.clientX-rect.left+'px');
    outletHint.style.setProperty('--outlet-y',event.clientY-rect.top+'px');
   }
   return;
  }
  if(gesture?.type!=='story')return pointerMove.call(this,event);
  if(event.pointerId===gesture.pointerId)updateDrag(gesture,worldPoint(event.clientX,event.clientY));
 };
 let lastPartTap=null;
 const finish=endGesture;
 endGesture=function(event,cancel=false){
  if(gesture?.type==='story-group'){
   if(event.pointerId===undefined||event.pointerId===gesture.pointerId)finishGroup(gesture,cancel);
   return;
  }
  if(gesture?.type==='story-stem'){
   const g=gesture;
   if(event.pointerId!==undefined&&event.pointerId!==g.pointerId)return;
   gesture=null;projection=null;
   if(!cancel&&enabled()&&g.length!==g.originalLength)saveStemLength(g.node,g.length);
   else render();
   return;
  }
  if(gesture?.storySocketStart){
   if(event.pointerId!==undefined&&event.pointerId!==gesture.pointerId)return;
   outletHint.hidden=true;
   if(!cancel&&event.type==='pointerup'){
    const {storySocketStart:start,id}=gesture;
    if(Math.hypot(event.clientX-start.x,event.clientY-start.y)<5)return finish(event,true);
    const point=worldPoint(event.clientX,event.clientY),drop=outletDrop(event,gesture,point,connectorTarget(point,id));
    if(drop){
     finish(event,true);
     addOutletCard(point,id);
     return;
    }
   }
  }
  if(gesture?.type!=='story')return finish(event,cancel);
  const g=gesture;
  if(event.pointerId!==undefined&&event.pointerId!==g.pointerId)return;
  cancelAnimationFrame(g.motion?.frame);
  gesture=null;
  projection=null;
  clearDrop();
  document.body.classList.remove('canvas-gesture');
  if(!cancel&&g.changed&&enabled()){
   const node=g.node,oldParent=g.base.parents.get(node.id)||null,parentId=g.drop?.parentId||null;
   const managed=isPart(node)||!!parentId;
   const peers=managed?sequence(g.base,node,parentId,g.drop.index,g.drop.track||null):[];
   const oldPeers=(parentId?g.base.children.get(parentId)||[]:g.base.tracks.get(g.drop?.track?.id??null)||[]).filter(peer=>isPart(peer)===isPart(node));
   const same=managed&&g.drop?.intent!=='free'&&trackOf(node)?.id===g.drop?.track?.id&&oldParent===parentId&&peers.every((peer,i)=>peer.id===oldPeers[i]?.id);
   if(!same){
    undoPoint();
    if(isPart(node)&&!board.storyOrigin)board.storyOrigin=g.origin;
    if(isPart(node))setPartTrack(node,g.drop.track);
    updateStoryParent(node,g.base,oldParent,parentId);
    if(managed){
     peers.forEach((peer,i)=>{peer.storyOrder=i});
    }else{
     delete node.storyOrder;
     node.x=g.original.get(node.id).x+g.point.x-g.start.x;
     node.y=g.original.get(node.id).y+g.point.y-g.start.y;
    }
    change();
   }
  }
  if(g.changed)render();
  if(!cancel&&!g.changed&&isPart(g.node)&&enabled()&&event?.type==='pointerup'){
   const tap={node:g.node,time:event.timeStamp,x:event.clientX,y:event.clientY};
   if(lastPartTap?.node===tap.node&&tap.time-lastPartTap.time<500&&Math.hypot(tap.x-lastPartTap.x,tap.y-lastPartTap.y)<5){
    lastPartTap=null;editPart(g.node.id);
   }else lastPartTap=tap;
  }else lastPartTap=null;
 };

 function updateStoryParent(node,tree,oldParent,parentId){
  if(oldParent!==parentId){
   delete node.storyHiddenOutlet;
   if(isPart(tree.byId.get(oldParent))){
    const edges=board.edges.filter(edge=>!(edge.storyBranch===true&&usesPartOutlet(edge,oldParent,node.id)));
    if(edges.length!==board.edges.length)board.edges=edges;
   }
  }
  if(parentId)node.storyParent=parentId;else delete node.storyParent;
 }

 const previousGroup=groupOf;
 groupOf=function(n,candidates=board.nodes){
  if(n.storyParent||role(n))return null;
  return candidates.some(role)?previousGroup(n,candidates.filter(f=>!role(f))):previousGroup(n,candidates);
 };

 function nextOwnedOrder(ownerId){
  return board.nodes.filter(n=>n.storyParent===ownerId).reduce((next,n)=>Math.max(next,(n.storyOrder||0)+1),0);
 }
 function transferOwnership(nodes,ids,point){
  const owner=board.nodes.find(n=>n.id===point?._storyTarget&&role(n));
  const nextRank=owner?nextOwnedOrder(owner.id):0;
  // Reused timeline fragments form their own rows at the insertion point.
  // Every copy pass uses the new positions and IDs, including batch imports.
  const tracks=new Map();
  for(const n of nodes){
   if(!isPart(n)||ids.has(n.storyParent)||owner&&canOwn(owner,n))continue;
   const key=n.storyParent?'parent:'+n.storyParent:'track:'+JSON.stringify(trackOf(n)?.id??null);
   let track=tracks.get(key);
   if(!track){track={id:uid(),x:n.x,y:n.y};tracks.set(key,track)}
   else if(n.x<track.x){track.x=n.x;track.y=n.y}
   n.storyTrack=track;
  }
  for(const [i,n] of nodes.entries()){
   const mapped=ids.get(n.storyParent);
   if(n.storyHiddenOutlet){
    if(mapped&&n.storyHiddenOutlet===n.storyParent)n.storyHiddenOutlet=mapped;
    else delete n.storyHiddenOutlet;
   }
   if(isPart(n)&&(mapped||owner&&canOwn(owner,n)))delete n.storyTrack;
   if(mapped)n.storyParent=mapped;
   else if(owner&&canOwn(owner,n)){n.storyParent=owner.id;n.storyOrder=nextRank+i}
   else delete n.storyParent;
  }
 }
 function releaseDeletedOwners(ids){
  if(!board.nodes.some(n=>ids.has(n.id)&&role(n)))return;
  for(const node of board.nodes){
   if(!ids.has(node.id)&&ids.has(node.storyParent)){delete node.storyParent;delete node.storyOrder;delete node.storyHiddenOutlet}
  }
 }
 function isPartAncestor(id,child){
  let parent=paintedTree?.parents.get(child);
  while(parent){
   if(parent===id)return true;
   parent=paintedTree.parents.get(parent);
  }
  return false;
 }
 function groupSelected(){
  if(!enabled()||selected.size<2||!board.nodes.some(isPart))return false;
  const tree=currentLayout();
  const members=board.nodes.filter(n=>selected.has(n.id));
  if(members.some(n=>n.type==='frame'&&!isPart(n))){
   if(!members.some(isPart))return false;
   toast('请选择要放在一起的 Part 或卡片');return true;
  }
  const roots=members.filter(n=>{
   for(let id=tree.parents.get(n.id);id;id=tree.parents.get(id))if(selected.has(id))return false;
   return true;
  });
  if(roots.length<2){toast('所选内容已经在同一段落内');return true}
  const owner=board,first=roots[0],common=tree.parents.get(first.id);
  const parent=common&&isPart(tree.byId.get(common))&&roots.every(n=>tree.parents.get(n.id)===common)?common:null;
  const parts=roots.filter(isPart);
  const depth=parent?tree.numbers.get(parent).split('.').length:0;
  if(parts.some(n=>[...descendants(tree,n.id)].some(id=>tree.numbers.has(id)&&
     depth+2+tree.numbers.get(id).split('.').length-tree.numbers.get(n.id).split('.').length>maximumDepth))){
   toast('再套一层就会超过 Part 的嵌套上限');return true;
  }
  askName('将所选内容组成 Part','',name=>{
   if(board!==owner||!enabled()||!members.every(n=>board.nodes.includes(n)))return;
   cancelCanvasGesture();undoPoint();
   const x=Math.min(...roots.map(n=>n.x)),y=Math.min(...roots.map(n=>n.y));
   const group={id:uid(),type:'frame',storyRole:'part',title:name,body:'',tags:[],x,y,w:160,h:42};
   if(parent)group.storyParent=parent;
   const sameRow=parts.length&&parts.every(n=>!tree.parents.has(n.id)&&trackOf(n)?.id===trackOf(parts[0])?.id);
   if(!parent)setPartTrack(group,sameRow?trackOf(parts[0]):{id:uid(),x,y:y-64});
   const peers=(parent?tree.children.get(parent):sameRow?tree.tracks.get(trackOf(parts[0])?.id??null):[])||[];
   const siblings=peers.filter(isPart);
   const index=siblings.findIndex(n=>parts.includes(n));
   siblings.splice(index<0?siblings.length:index,0,group);
   siblings.forEach((n,i)=>{n.storyOrder=i});
   board.nodes.push(group);
   roots.sort((a,b)=>Number(isPart(b))-Number(isPart(a))||
    (peers.includes(a)&&peers.includes(b)?peers.indexOf(a)-peers.indexOf(b):a.x-b.x||a.y-b.y));
   roots.forEach((n,i)=>{
    updateStoryParent(n,tree,tree.parents.get(n.id),group.id);
    if(isPart(n))setPartTrack(n,null);
    n.storyOrder=i;
   });
   selectNode(group.id);revealPart(group);change();
  });
  return true;
 }
 window.whiteboardStory={groupSelected,auto,transferOwnership,role,releaseDeletedOwners,nearestBottomOutlet,cardRelationRoute,
  hidePreviewEdge:id=>!!projection&&previewHiddenBranches.has(id),implicitConnector,ownedConnectorRoute,nameImplicitConnector,disconnectBranch,isPartAncestor,
  fitBounds:()=>ownershipLines.firstElementChild?ownershipLines.getBBox():null};

 function fileTarget(event){
  const point=worldPoint(event.clientX,event.clientY),result=currentLayout();
  return cardDestination(result,point,()=>true).id;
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

 function setPartTrack(node,track){
  if(track)node.storyTrack={...track};
  else delete node.storyTrack;
 }
 function partRow(id){
  const anchor=board.nodes.find(node=>node.id===id);
  if(!isPart(anchor))return null;
  const tree=currentLayout();
  const parentId=tree.parents.get(id)||null;
  const peers=(parentId?tree.children.get(parentId)||[]:tree.tracks.get(trackOf(anchor)?.id??null)||[]).filter(isPart);
  return {tree,anchor,parentId,peers,index:peers.indexOf(anchor)};
 }
 function partPlacement(id,location){
  const row=partRow(id);
  if(!row)return null;
  const {tree,anchor,parentId,index,peers}=row;
  if(location!=='inside')return {parentId,index:index+(location==='after'?1:0),peers,anchor};
  if(tree.numbers.get(id).split('.').length>=maximumDepth)return null;
  const children=(tree.children.get(id)||[]).filter(isPart);
  return {parentId:id,index:children.length,peers:children,anchor};
 }
 function movePartBy(id,offset){
  if(!enabled())return;
  cancelCanvasGesture();
  const row=partRow(id),neighbor=row?.peers[row.index+offset];
  if(!neighbor)return;
  placeExistingPart(row, row.parentId, row.index+offset, neighbor);
 }
 function promotePart(id){
  if(!enabled())return;
  cancelCanvasGesture();
  const row=partRow(id),parent=row?.parentId&&partRow(row.parentId);
  if(parent)placeExistingPart(row,parent.parentId,parent.index+1,parent.anchor);
 }
 function placeExistingPart(row,parentId,index,neighbor){
  const {tree,anchor}=row;
  undoPoint();
  if(!board.storyOrigin)board.storyOrigin=origin();
  setPartTrack(anchor,parentId?null:trackOf(neighbor));
  updateStoryParent(anchor,tree,row.parentId,parentId);
  sequence(tree,anchor,parentId,index).forEach((part,i)=>{part.storyOrder=i});
  selectNode(anchor.id);
  revealPart(anchor,neighbor);
  change();
  canvas.focus({preventScroll:true});
 }
 function revealPart(node,anchor){
  const {x,y,z}=view(),rect=canvas.getBoundingClientRect();
  const margin=Math.min(16,rect.width/8,rect.height/8);
  const heading=n=>{
   const bounds={left:x+n.x*z,right:x+(n.x+n.w)*z,top:y+n.y*z,
    bottom:y+(n.y+Math.min(n.h,whiteboardStoryLayout.heading))*z};
   if(isPart(n)&&n.w*z>rect.width-2*margin){
    const tab=host.querySelector('[data-id="'+CSS.escape(n.id)+'"] .story-part-tab')?.getBoundingClientRect();
    if(tab){bounds.left=tab.left-rect.left;bounds.right=tab.right-rect.left}
   }
   return bounds;
  };
  const added=heading(node),reference=anchor?heading(anchor):added;
  // Preserve both titles where they fit, and prioritize the beginning of
  // the moved or added title when the pane is narrower than the pair.
  function shift(start,end,otherStart,otherEnd,low,high){
   const pairStart=Math.min(start,otherStart),pairEnd=Math.max(end,otherEnd);
   if(pairEnd-pairStart<=high-low){start=pairStart;end=pairEnd}
   if(end-start>high-low||start<low)return low-start;
   return end>high?high-end:0;
  }
  const dx=shift(added.left,added.right,reference.left,reference.right,margin,rect.width-margin);
  const left=rect.left+Math.max(margin,Math.min(added.left,reference.left)+dx);
  const right=rect.left+Math.min(rect.width-margin,Math.max(added.right,reference.right)+dx);
  let top=margin,bottom=rect.height-margin;
  for(const control of storyControlBounds()){
   if(control.left>=right||control.right<=left)continue;
   if(control.top<rect.top+rect.height/2)top=Math.max(top,control.bottom-rect.top+8);
   else bottom=Math.min(bottom,control.top-rect.top-8);
  }
  if(bottom-top<added.bottom-added.top){top=margin;bottom=rect.height-margin}
  const dy=shift(added.top,added.bottom,reference.top,reference.bottom,top,bottom);
  if(dx||dy){
   board.view={x:x+dx,y:y+dy,z};
   moveView();
  }
 }
 function createFrame(kind,placement,trackStart=null){
  if(!enabled())return;
  const label=kind==='part'?'Part':'灵感文件夹',owner=board;
  const original=placement&&partPlacement(placement.id,placement.location);
  if(placement&&!original)return;
  const locationName=placement&&({before:'前',after:'后',inside:'内'})[placement.location];
  askName(original?'在「'+original.anchor.title+'」'+locationName+'新建 Part':'新建'+label,'',name=>{
   if(!enabled()||board!==owner||!name.trim())return;
   const destination=placement&&partPlacement(placement.id,placement.location);
   if(placement&&!destination){toast('这个 Part 已经移位，请重新选择插入位置');return}
   cancelCanvasGesture();
   undoPoint();
   const point=trackStart||center(),node={id:uid(),type:'frame',storyRole:kind,title:name.trim(),body:'',tags:[],x:point.x-80,y:point.y-44,w:160,h:88};
   if(kind==='part'){
    if(!board.storyOrigin){
     const top=board.nodes.reduce((top,n)=>Math.min(top,n.y),point.y);
     board.storyOrigin={x:point.x-110,y:top-150};
    }
    if(trackStart){
     node.x=trackStart.x;node.y=trackStart.y;
     setPartTrack(node,{id:uid(),x:node.x,y:node.y});
     node.storyOrder=0;
    }else if(destination){
     const {parentId,index,peers}=destination;
     if(parentId)node.storyParent=parentId;
     setPartTrack(node,parentId?null:trackOf(destination.anchor));
     peers.splice(index,0,node);
     peers.forEach((peer,i)=>{peer.storyOrder=i});
    }else{
     const peers=ownership(board.nodes).tracks.get(null)||[];
     node.storyOrder=peers.length?(peers.at(-1).storyOrder||0)+1:0;
    }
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
   if(kind==='part')revealPart(node,destination?.anchor);
   else{
    const r=canvas.getBoundingClientRect(),vx=node.x*view().z+view().x,vy=node.y*view().z+view().y;
    if(vx<0||vy<0||vx+node.w*view().z>r.width||vy+node.h*view().z>r.height)focusNode(node);
   }
   change();
  });
  const input=$('nameInput'),confirm=$('dialogActions').lastElementChild;
  input.addEventListener('keydown',event=>{
   if(event.key==='Enter'&&!event.isComposing&&event.keyCode!==229){
    event.preventDefault();
    event.stopPropagation();
    confirm.click();
   }
  });
  onDialogDismiss(()=>{if(board===owner)canvas.focus({preventScroll:true})});
 }

 const tools=document.createElement('details');
 tools.className='story-tools inline-ui';
 tools.innerHTML='<summary>创作节点</summary><div class="story-tool-list"></div>';
 const menu=tools.lastElementChild;
 $('creationDock').after(tools);
 function fitToolList(){
  if(tools.open)menu.style.maxHeight=Math.max(0,canvas.clientHeight-tools.offsetTop-menu.offsetTop-6)+'px';
 }
 new ResizeObserver(fitToolList).observe(canvas);
 tools.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||!tools.open)return;
  event.preventDefault();
  event.stopPropagation();
  tools.open=false;
  tools.firstElementChild.focus({preventScroll:true});
 });
 function action(label,run,container=menu){
  const button=document.createElement('button');
  button.type='button';
  button.textContent=label;
  button.onclick=()=>{tools.open=false;run()};
  container.append(button);
  return button;
 }
 function partActions(id){
  if(!enabled())return [];
  const row=partRow(id);
  if(!row)return [];
  const owner=board,run=action=>()=>{if(board===owner)action()};
  const moves=[['编辑段落',run(()=>editPart(id))],['调整出线长度',run(()=>editStemLength(id))]];
  if(row.index>0)moves.push(['前移一位',run(()=>movePartBy(id,-1))]);
  if(row.index<row.peers.length-1)moves.push(['后移一位',run(()=>movePartBy(id,1))]);
  if(row.parentId)moves.push(['移到上一级',run(()=>promotePart(id))]);
  if(row.tree.children.get(id)?.filter(isPart).length>1){
   const across=row.tree.childAxes.get(id)==='x';
   moves.push([across?'子 Part 纵向堆叠':'子 Part 横向展开',run(()=>{
    if(!enabled())return;
    cancelCanvasGesture();
    const current=partRow(id);
    if(!current)return;
    undoPoint();
    current.anchor.storyChildLayout=across?'stack':'branch';
    render();change();
   })]);
  }
  const branch={base:row.tree,node:row.anchor,ids:descendants(row.tree,id)};
  if(board.nodes.some(target=>isPart(target)&&target.id!==row.parentId&&admissible(branch,target)))
   moves.push(['移入其他 Part',run(()=>choosePartParent(id))]);
  const choices=[['before','在前面新建 Part'],['after','在后面新建 Part'],['inside','在里面新建子 Part']];
  const inserts=choices.filter(([location])=>location!=='inside'||row.tree.numbers.get(id).split('.').length<maximumDepth)
   .map(([location,label])=>[label,run(()=>createFrame('part',{id,location}))]);
  return [...moves,...inserts];
 }
 window.whiteboardStory.partActions=partActions;
 function editStemLength(id){
  const owner=board,node=board.nodes.find(part=>part.id===id);
  if(!enabled()||!isPart(node))return;
  showDialog('<h2>调整出线长度</h2><label for="storyStemSize">长度（像素）</label><input id="storyStemSize" type="number" min="8" max="180" step="1">',[
   ['取消',()=>$('dialog').close()],['应用',()=>{
    const input=$('storyStemSize');
    if(board!==owner||!board.nodes.includes(node)||!enabled()||!input.reportValidity()||!input.value)return;
    $('dialog').close();
    saveStemLength(node,stemLength({storyStemLength:input.valueAsNumber}));
   }]
  ]);
  $('storyStemSize').value=stemLength(node);
  $('storyStemSize').focus();
  $('storyStemSize').select();
 }
 function choosePartParent(id){
  const row=partRow(id),owner=board;
  if(!row)return;
  showDialog('<h2>移入其他 Part</h2><label for="storyNewParent">目标段落</label><select id="storyNewParent"></select>',[
   ['取消',()=>$('dialog').close()],['移入',()=>{
    if(board!==owner||!enabled())return;
    const current=partRow(id),target=current?.tree.byId.get($('storyNewParent').value);
    if(!target||target.id===current.parentId||
       !admissible({base:current.tree,node:current.anchor,ids:descendants(current.tree,id)},target))return;
    $('dialog').close();
    const count=(current.tree.children.get(target.id)||[]).filter(isPart).length;
    placeExistingPart(current,target.id,count,target);
   }]
  ]);
  const branch={base:row.tree,node:row.anchor,ids:descendants(row.tree,id)};
  for(const targetId of row.tree.numbers.keys()){
   const target=row.tree.byId.get(targetId);
   if(targetId!==row.parentId&&admissible(branch,target))
    $('storyNewParent').add(new Option(target.title||'未命名 Part',targetId));
  }
  $('storyNewParent').focus();
 }
 // Pointer capture delivers the trailing native double-click to the canvas,
 // even though the second release just opened the Part editor.
 canvas.addEventListener('dblclick',event=>{
  if($('dialog').open&&$('partBody')){event.preventDefault();event.stopImmediatePropagation()}
 },true);
 function editPart(id){
  const owner=board,node=board.nodes.find(n=>n.id===id);
  if(!enabled()||!isPart(node))return;
  showDialog('<h2>编辑段落</h2><label for="partName">名称</label><input id="partName" maxlength="120"><label for="partBody">正文</label><textarea id="partBody" rows="7"></textarea>',[
   ['取消',()=>$('dialog').close()],['保存',()=>{
    if(!enabled()||board!==owner||!board.nodes.includes(node))return;
    const name=$('partName').value.trim()||node.title,text=$('partBody').value;
    if(name!==node.title||text!==(node.body||'')){undoPoint();node.title=name;node.body=text;render();change()}
    $('dialog').close();
   }]
  ]);
  $('partName').value=node.title||'';$('partBody').value=node.body||'';$('partBody').focus();
 }
 const placementMenu=document.createElement('div');
 placementMenu.className='story-placement-actions';
 placementMenu.setAttribute('role','group');
 placementMenu.hidden=true;
 menu.append(placementMenu);
 const toolRow=document.createElement('div');
 toolRow.className='story-tool-row';
 menu.append(toolRow);
 const newPart=action('新建 Part',()=>createFrame('part'),toolRow);
 const boardMenu=fileMenu;
 fileMenu=function(event,items){
  const surface=event.target.closest?.('#canvas');
  if(surface===canvas&&!event.target.closest('.node,[data-edge],button,details,.inline-ui')&&enabled()){
   const point=worldPoint(event.clientX,event.clientY);
   items=[['在这里新建独立 Part',()=>createFrame('part',null,point)],...items];
  }
  return boardMenu(event,items);
 };
 const separatePart=action('独立 Part',()=>createFrame('part',null,center()),toolRow);
 const referenceToggle=action('',()=>{
  referencesHidden=!referencesHidden;
  if(referencesHidden&&edgeId&&!branchCards.has(edgeId))edgeId=null;
  lastFocus=null;
  drawEdges();
 },toolRow);
 referenceToggle.innerHTML='<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 12c2.5 0 2-8 8-8"/><circle cx="3" cy="12" r="1"/><circle cx="13" cy="4" r="1"/><path class="story-reference-slash" d="M3 3l10 10"/></svg>';
 tools.firstElementChild.addEventListener('click',event=>{
  if(tools.open)return;
  event.preventDefault();
  referenceToggle.hidden=!paintedTree?.roots.length;
  referenceToggle.title=referencesHidden?'显示手动连线':'隐藏手动连线';
  referenceToggle.setAttribute('aria-label',referenceToggle.title);
  referenceToggle.setAttribute('aria-pressed',String(referencesHidden));
  const parts=board?.nodes.filter(isPart)||[];
  const anchor=selected.size===1?parts.find(part=>selected.has(part.id)):null;
  const candidate=selected.size===1?board.nodes.find(n=>selected.has(n.id)):null;
  const actions=anchor?partActions(anchor.id):[];
  if(candidate?.type==='frame'&&!isPart(candidate)){
   actions.push(['转为 Part',()=>{
    if(!enabled()||!board.nodes.includes(candidate)||isPart(candidate))return;
    const tree=ownership(board.nodes);
    const cards=board.nodes.filter(n=>tree.parents.get(n.id)===candidate.id||
     (!role(candidate)&&!tree.parents.has(n.id)&&groupOf(n)?.id===candidate.id));
    cancelCanvasGesture();undoPoint();
    candidate.storyRole='part';
    candidate.storyTrack={id:uid(),x:candidate.x,y:candidate.y};
    cards.forEach((n,i)=>{n.storyParent=candidate.id;n.storyOrder=i});
    selectNode(candidate.id);revealPart(candidate);change();
   }]);
  }
  separatePart.hidden=!parts.length;
  newPart.textContent=parts.length?'在成片末尾新建 Part':'新建 Part';
  placementMenu.replaceChildren();
  placementMenu.hidden=!actions.length;
  if(actions.length){
   const reference=document.createElement('div');
   reference.id='storyPlacementReference';
   reference.className='story-placement-reference';
   reference.textContent=candidate.title||'未命名';
   placementMenu.setAttribute('aria-labelledby',reference.id);
   placementMenu.append(reference);
  }else placementMenu.removeAttribute('aria-labelledby');
  for(const [label,run] of actions)action(label,run,placementMenu);
  tools.open=true;
  fitToolList();
  menu.scrollTop=0;
 });
 const createNote=addNote;
 function newCardDimensions(){
  const z=view().z,w=Math.max(72,Math.min(362,(canvas.clientWidth-32)/z,Math.max(264,208/z)));
  return {storyFit:true,w,h:Math.max(128,Math.min(176,100/z))};
 }
 addNote=function(point,data={}){
  const plain=(!data.type||data.type==='note')&&data.sizeMode!=='manual'&&data.storyFit===undefined&&data.w===undefined;
  return createNote(point,plain?{...newCardDimensions(),...data}:data);
 };
 function newIdea(data={}){
  if(enabled())addNote(undefined,{...newCardDimensions(),...data});
 }
 function outletDrop(event,g,point,snap){
  if(!enabled()||Math.hypot(event.clientX-g.storySocketStart.x,event.clientY-g.storySocketStart.y)<5)return null;
  const surface=document.elementsFromPoint(event.clientX,event.clientY).find(element=>{
   if(element.closest('#links .connector'))return false;
   const frame=element.closest('.node[data-story-role="part"]');
   return !frame||!isPartAncestor(frame.dataset.id,g.id)||element.closest('button,.inline-ui');
  });
  if(surface?.closest('#canvas')!==canvas||surface.closest('button,details,.inline-ui,.node'))return null;
  const part=board.nodes.find(n=>n.id===g.id);
  if(!isPart(part))return null;
  if(snap&&Math.hypot(point.x-snap.point.x,point.y-snap.point.y)*view().z<=8)return null;
  return true;
 }
 function addOutletCard(point,partId){
  const card={id:uid(),x:point.x,y:point.y,storyParent:partId,storyOrder:nextOwnedOrder(partId)};
  newIdea(card);
  revealPart(board.nodes.find(n=>n.id===card.id));
 }
 action('新建灵感卡',()=>newIdea());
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
  if(!enabled()||board.nodes.length){toast('请打开一张空白板，再放入样例');return}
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
   paper('story-long','动作','她把收据翻到背面。\n纸按平以后再推近，保留指甲擦过折痕的声音。','story-light',1),
   image('story-tall','过道','story-door',0,140,350,'#9f7e70'),
   paper('story-return','回到窗前','窗上的影子已经移开。停一秒，切黑。','story-end',0),
   paper('story-spare','门轴声','提前两拍进声。画面先留在手上。',null,0,0,440),
   paper('story-idea','另一种开场','楼下的灯亮着。先听到钥匙碰门，再切进室内。',null,0,240,535)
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
