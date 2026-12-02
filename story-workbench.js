(() => {
 'use strict';

 const {role,canOwn,ownership,layout,descendants,sequence,contains,branches,hierarchy,stemLength,maximumDepth}=whiteboardStoryLayout;
 const partOrderBuffer=18;
 const measureText=document.createElement('canvas').getContext('2d');
 const world=$('world'),host=$('nodes');
 host.style.setProperty('--story-outlet-drop',whiteboardStoryLayout.outletDrop+'px');
 const svgNS='http://www.w3.org/2000/svg';
 const ownershipLines=document.createElementNS(svgNS,'g');
 ownershipLines.classList.add('story-ownership-lines');
 $('edgePaths').before(ownershipLines);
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
 outletHint.textContent='松开添加所属卡';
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
 let paintedTree=null,paintedBoxes=null;
 // Ownership supplies a visible default wire even on boards saved before
 // Parts had interactive links. Only an authored relationship goes in edges.
 let connectorBoard=null,implicitEdges=new Map(),ownedRoutes=new Map(),branchCards=new Map();
 const pairKey=(owner,child)=>JSON.stringify([owner,child]);
 const usesPartOutlet=(edge,owner,child)=>
  (edge.from===owner&&edge.to===child&&edge.fromSide==='bottom')||
  (edge.to===owner&&edge.from===child&&edge.toSide==='bottom');
 function implicitConnector(id){return connectorBoard===board?implicitEdges.get(id):null}
 function ownedConnectorRoute(id){return connectorBoard===board?ownedRoutes.get(id):null}
 function nameImplicitConnector(edge,label){
  if(implicitConnector(edge.id)!==edge||!label)return;
  const authored={...edge,id:uid(),label};
  board.edges.push(authored);edgeId=authored.id;
 }
 function disconnectBranch(id){
  const branch=connectorBoard===board&&branchCards.get(id);
  if(branch&&branch.node.storyParent===branch.owner)branch.node.storyHiddenOutlet=branch.owner;
 }
 function paintBank(group,bank,looseBoxes){
  const {x,y,w,h}=bank;
  ownershipPath(group,'story-bank','M '+x+' '+y+' V '+(y+h-3)+' Q '+x+' '+(y+h)+' '+(x+3)+' '+(y+h)+
   ' H '+(x+w-3)+' Q '+(x+w)+' '+(y+h)+' '+(x+w)+' '+(y+h-3)+' V '+y);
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
 function showOwnership(result,boxes=result.boxes){
  paintedTree=result;paintedBoxes=boxes;lastFocus=null;
  const previous=connectorBoard===board?implicitEdges:new Map();
  connectorBoard=board;implicitEdges=new Map();ownedRoutes=new Map();branchCards=new Map();
  const authored=new Map(),ids=new Set();
  for(const edge of board.edges){
   ids.add(edge.id);
   const forward=result.parents.get(edge.to)===edge.from&&usesPartOutlet(edge,edge.from,edge.to);
   const reverse=result.parents.get(edge.from)===edge.to&&usesPartOutlet(edge,edge.to,edge.from);
   if(!forward&&!reverse)continue;
   const key=forward?pairKey(edge.from,edge.to):pairKey(edge.to,edge.from);
   if(!authored.has(key))authored.set(key,[]);
   authored.get(key).push(edge);
  }
  const existing=new Map([...ownershipLines.children].map(el=>[el.dataset.storyOwner,el]));
  const looseBoxes=[...result.byId.values()].filter(node=>!isPart(node)&&!result.parents.has(node.id))
   .map(node=>boxes.get(node.id)||node);
  const visible=(owner,child)=>child.storyHiddenOutlet!==owner||authored.has(pairKey(owner,child.id));
  for(const {id,source,joint,bank,cardCount,rails,targets} of branches(result,boxes,gesture?.ids,visible)){
   let group=existing.get(id);
   existing.delete(id);
   if(!group){group=svg('g');group.dataset.storyOwner=id;ownershipLines.append(group)}
   group.classList.toggle('story-card-bank',cardCount>1);
   if(bank)paintBank(group,bank,looseBoxes);
   else group.querySelectorAll('.story-bank,.story-bank-mask').forEach(el=>el.remove());
   const structure=hierarchy(result,id,boxes,gesture?.ids);
   if(structure)ownershipPath(group,'story-hierarchy',structure);
   else group.querySelector('.story-hierarchy')?.remove();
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
   (tree.parents.has(hoverCard)||isPart(tree.byId.get(hoverCard)))?hoverCard:null;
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
  const ancestry=new Map();
  for(let child of new Set([...focused,...owners])){
   for(let parent=tree.parents.get(child);parent&&isPart(tree.byId.get(child));parent=tree.parents.get(child)){
    if(!ancestry.has(parent))ancestry.set(parent,new Set());
    ancestry.get(parent).add(child);
    child=parent;
   }
  }
  for(const el of host.children){
   const id=el.dataset.id;
   el.classList.toggle('story-inspected-owner',owners.has(id));
   el.classList.toggle('story-ancestor',ancestry.has(id));
  }
  for(const id of selected){
   if(isPart(tree.byId.get(id)))for(const child of descendants(tree,id))focused.add(child);
  }
  ownershipLines.classList.toggle('story-line-focus',focused.size>0);
  for(const group of ownershipLines.children){
   const owner=group.dataset.storyOwner,whole=focused.has(owner);
   let related=whole;
   for(const branch of group.querySelectorAll('[data-story-card]')){
    const active=whole||focused.has(branch.dataset.storyCard);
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
  const matches=new Set();
  manual.classList.toggle('story-line-focus',focused.size>0);
  for(const edge of board.edges){
   if(edgeId?edge.id===edgeId:focused.has(edge.from)||focused.has(edge.to))matches.add(edge.id);
  }
  for(const line of manual.children){
   const id=line.dataset.edge;
   if(!id)continue;
   line.classList.toggle('story-line-related',matches.has(id));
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
    let excerpt=el.querySelector('.part-excerpt');
    if(node.body?.trim()){
     if(!excerpt){excerpt=document.createElement('p');excerpt.className='part-excerpt';title?.after(excerpt)}
     if(excerpt.textContent!==node.body)excerpt.textContent=node.body;
    }else excerpt?.remove();
    const socket=el.querySelector(':scope > .port.bottom');
    el.style.setProperty('--story-outlet-drop',stemLength(node)+'px');
    if(socket)socket.title='拖到空处添加卡，或拖到已有卡连线';
    if(enabled()&&!el.querySelector('.story-stem-grip')){
     const grip=document.createElement('button');
     grip.type='button';grip.className='story-stem-grip inline-ui';
     grip.title='上下拖动调节接头长度';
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
     edit.onclick=event=>{event.stopPropagation();editPart(node.id)};el.append(edit);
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
 const beforeDraw=drawNodes;
 drawNodes=function(){
  if(!anyStory()){
   paintedTree=null;paintedBoxes=null;lastFocus=null;
   $('edgePaths').classList.remove('story-line-focus');
   if(ownershipLines.firstChild)ownershipLines.replaceChildren();
   return beforeDraw();
  }
  const result=gesture?.type==='story'?(gesture.preview||gesture.base):reflow();
  beforeDraw();
  storyCardAppearance(result);
  if(projection)paintProjection(projection,gesture?.ids);else showOwnership(result);
  showLineFocus(gesture?.base||result);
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
 const originalAnchor=anchor;
 const drawManualEdges=drawEdges;
 drawEdges=function(changedIds){
  // A third card can move across a hand-drawn relation even if its ends stay still.
  drawManualEdges(paintedTree?.roots.length?null:changedIds);
  if(board&&paintedTree)showLineFocus(gesture?.type==='story'?gesture.base:paintedTree);
 };
 anchor=function(n,side){
  const source=gesture?.type==='story-stem'&&gesture.node===n?{storyStemLength:gesture.length}:n;
  return isPart(n)&&side==='bottom'?whiteboardStoryLayout.outlet(connectorBounds(n),source):originalAnchor(n,side);
 };
 // A named relation between two bottom joints has its own smooth arc,
 // clear of both the Part labels and the cards in the bank below.
 function relationBend(a,b,sides){
  if(!paintedTree||!isPart(a)||!isPart(b)||sides.from!=='bottom'||sides.to!=='bottom')return null;
  const boxes=projection||paintedTree.boxes;
  const left=Math.min(sides.p.x,sides.q.x),right=Math.max(sides.p.x,sides.q.x);
  let bottom=Math.max(sides.p.y,sides.q.y);
  for(const root of paintedTree.roots){
   const box=boxes.get(root.id);
   if(box&&box.x<right&&box.x+box.w>left)bottom=Math.max(bottom,box.y+box.h);
  }
  return (8*(bottom+44)-sides.p.y-sides.q.y)/6;
 }

 function roundedPassage(points){
  const corners=points.slice(1,-1).map((corner,i)=>{
    const nearCorner=point=>{
     const distance=Math.hypot(point.x-corner.x,point.y-corner.y);
     const fraction=distance?Math.min(8,distance/2)/distance:0;
     return (corner.x+(point.x-corner.x)*fraction)+' '+(corner.y+(point.y-corner.y)*fraction);
    };
    return ' L '+nearCorner(points[i])+' Q '+corner.x+' '+corner.y+' '+nearCorner(points[i+2]);
   });
  return 'M '+points[0].x+' '+points[0].y+corners.join('')+' L '+points.at(-1).x+' '+points.at(-1).y;
 }

 // Keep the original curve wherever it is visible. When cards cover it,
 // try a smooth passage along each outside edge of the obstructed area.
 function cardRelationRoute(a,b,sides,direct){
  if(!paintedTree?.roots.length||a.type==='frame'||b.type==='frame')return null;
  if(!paintedTree.parents.has(a.id)&&!paintedTree.parents.has(b.id))return null;
  const bounds=node=>projection?.get(node.id)||paintedTree.boxes.get(node.id)||node;
  const {p,q,from,to}=sides;
  const near=board.nodes.filter(n=>n!==a&&n!==b).map(n=>{
   const box=bounds(n);
   return isPart(n)?{...box,h:Math.min(box.h,whiteboardStoryLayout.heading)}:box;
  });
  const sample=curve=>{
   const {p,c1,c2,q}=curve,points=[];
   const length=Math.hypot(p.x-c1.x,p.y-c1.y)+Math.hypot(c1.x-c2.x,c1.y-c2.y)+Math.hypot(c2.x-q.x,c2.y-q.y);
   const steps=Math.min(160,Math.max(8,Math.ceil(length/10)));
   for(let i=0;i<=steps;i++){
    const t=i/steps,s=1-t;
    points.push({x:s*s*s*p.x+3*s*s*t*c1.x+3*s*t*t*c2.x+t*t*t*q.x,
     y:s*s*s*p.y+3*s*s*t*c1.y+3*s*t*t*c2.y+t*t*t*q.y});
   }
   return points;
  };
  const inCurveBounds=(box,curve)=>{
   const {p,c1,c2,q}=curve;
   return box.x-4<=Math.max(p.x,c1.x,c2.x,q.x)&&box.x+box.w+4>=Math.min(p.x,c1.x,c2.x,q.x)&&
    box.y-4<=Math.max(p.y,c1.y,c2.y,q.y)&&box.y+box.h+4>=Math.min(p.y,c1.y,c2.y,q.y);
  };
  const candidates=near.filter(box=>inCurveBounds(box,direct));
  const original=sample(direct),blocked=candidates.filter(box=>original.some(point=>contains(box,point,4)));
  for(const endpoint of [bounds(a),bounds(b)]){
   if(original.some(point=>contains(endpoint,point,-1)))blocked.push(endpoint);
  }
  if(!blocked.length)return null;
  const left=Math.min(...blocked.map(n=>n.x))-16,right=Math.max(...blocked.map(n=>n.x+n.w))+16;
  const top=Math.min(...blocked.map(n=>n.y))-24,bottom=Math.max(...blocked.map(n=>n.y+n.h))+32;
  const across=p.x<=q.x,down=p.y<=q.y;
  let best=null;
  const opposite={top:'bottom',bottom:'top',left:'right',right:'left'};
  function portTurn(point,side,box,toward){
   // A route returning along the back of its source must first leave
   // the paper. Lead it past the nearer side before turning back.
   if(side==='top'||side==='bottom'){
    const right=toward.x>=point.x;
    return {point:{x:right?box.x+box.w+16:box.x-16,y:point.y+(side==='top'?-24:24)},side:right?'right':'left'};
   }
   const down=toward.y>=point.y;
   return {point:{x:point.x+(side==='left'?-24:24),y:down?box.y+box.h+16:box.y-16},side:down?'bottom':'top'};
  }
  function passage(start,end,entry,exit){
   const mid={x:(start.x+end.x)/2,y:(start.y+end.y)/2};
   const caption={x:mid.x-30,y:mid.y-23,w:60,h:20};
   const overlaps=n=>n.x<caption.x+caption.w&&n.x+n.w>caption.x&&n.y<caption.y+caption.h&&n.y+n.h>caption.y;
   if(near.some(overlaps))return;
   const middleBlocks=[...near,bounds(a),bounds(b)].some(n=>Math.min(start.x,end.x)<n.x+n.w+3&&Math.max(start.x,end.x)>n.x-3&&
    Math.min(start.y,end.y)<n.y+n.h+3&&Math.max(start.y,end.y)>n.y-3);
   if(middleBlocks)return;
   function trace(curves){
    let path='',length=0;
    for(const curve of curves){
     const points=sample(curve);
     if(near.some(n=>inCurveBounds(n,curve)&&points.some(pt=>contains(n,pt,3)))||
      points.some(pt=>contains(bounds(a),pt,-1)||contains(bounds(b),pt,-1)))return null;
     path+=' C '+curve.c1.x+' '+curve.c1.y+', '+curve.c2.x+' '+curve.c2.y+', '+curve.q.x+' '+curve.q.y;
     for(let i=1;i<points.length;i++)length+=Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y);
    }
    return {path,length};
   }
   let first=trace([connectorCurve(p,start,from,entry)]);
   if(!first){
    const lead=portTurn(p,from,bounds(a),start);
    first=trace([connectorCurve(p,lead.point,from,opposite[lead.side]),connectorCurve(lead.point,start,lead.side,entry)]);
   }
   if(!first)return;
   let last=trace([connectorCurve(end,q,exit,to)]);
   if(!last){
    const lead=portTurn(q,to,bounds(b),end);
    last=trace([connectorCurve(end,lead.point,exit,lead.side),connectorCurve(lead.point,q,opposite[lead.side],to)]);
   }
   if(!last)return;
   const distance=first.length+Math.hypot(start.x-end.x,start.y-end.y)+last.length;
   if(!best||distance<best.distance)best={distance,mid,path:'M '+p.x+' '+p.y+first.path+' L '+end.x+' '+end.y+last.path};
  }
  for(const y of [top,bottom])passage({x:across?left:right,y},{x:across?right:left,y},across?'left':'right',across?'right':'left');
  for(const x of [left,right])passage({x,y:down?top:bottom},{x,y:down?bottom:top},down?'top':'bottom',down?'bottom':'top');
  if(best)return best;

  // Opposing vertical ports can face away from one another. If the cards
  // leave a clear aisle, turn through it with short leads at both ends.
  if((from==='top'||from==='bottom')&&to===opposite[from]){
   const source=bounds(a),target=bounds(b);
   const left=across?source.x+source.w:target.x+target.w,right=across?target.x:source.x;
   const x=(left+right)/2,y1=p.y+(from==='top'?-16:16),y2=q.y+(to==='top'?-16:16);
   if(right-left>=12){
    const points=[p,{x:p.x,y:y1},{x,y:y1},{x,y:y2},{x:q.x,y:y2},q];
    const obstacles=[...near,source,target];
    const clear=points.slice(1).every((end,i)=>{
     const start=points[i];
     return obstacles.every(box=>{
      if((i===0&&box===source)||(i===points.length-2&&box===target))return true;
      return Math.max(start.x,end.x)<box.x-4||Math.min(start.x,end.x)>box.x+box.w+4||
       Math.max(start.y,end.y)<box.y-4||Math.min(start.y,end.y)>box.y+box.h+4;
     });
    });
    if(clear){
     const mid=[{x:(p.x+x)/2,y:y1},{x:(q.x+x)/2,y:y2},{x,y:(y1+y2)/2}].find(c=>
      obstacles.every(box=>c.x+30<box.x||c.x-30>box.x+box.w||c.y-3<box.y||c.y-23>box.y+box.h));
     if(mid)return {mid,path:roundedPassage(points)};
    }
   }
  }

  // When a dense tree leaves no continuous curve, cross above or below its
  // groups, entering and leaving through the gaps between top-level Parts.
  const rootOf=node=>{
   let root=node.id;
   while(paintedTree.parents.has(root))root=paintedTree.parents.get(root);
   return paintedTree.roots.find(part=>part.id===root);
  };
  const source=rootOf(a),target=rootOf(b);
  if(!source||!target||source===target||from!==(across?'right':'left')||to!==(across?'left':'right'))return null;
  const start=bounds(source),end=bounds(target);
  const x1=across?start.x+start.w+8:start.x-8,x2=across?end.x-8:end.x+end.w+8;
  const intervening=near.filter(box=>box.x<Math.max(x1,x2)&&box.x+box.w>Math.min(x1,x2));
  const lanes=[Math.min(p.y,q.y,...intervening.map(box=>box.y))-24,
   Math.max(p.y,q.y,...intervening.map(box=>box.y+box.h))+32];
  const freeSegment=(a,b)=>!near.some(n=>Math.min(a.x,b.x)<n.x+n.w+4&&Math.max(a.x,b.x)>n.x-4&&
   Math.min(a.y,b.y)<n.y+n.h+4&&Math.max(a.y,b.y)>n.y-4);
  for(const y of lanes.sort((a,b)=>Math.abs(a-p.y)+Math.abs(a-q.y)-Math.abs(b-p.y)-Math.abs(b-q.y))){
   const points=[p,{x:x1,y:p.y},{x:x1,y},{x:x2,y},{x:x2,y:q.y},q];
   if(points.some((point,i)=>i>0&&!freeSegment(points[i-1],point)))continue;
   return {mid:{x:(x1+x2)/2,y},path:roundedPassage(points)};
  }
  return null;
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
 function stackTarget(g,point){
  for(const [id,children] of g.base.children){
   if(!isPart(g.base.byId.get(id)))continue;
   const boxes=children.filter(child=>child.type!=='frame').map(child=>g.base.boxes.get(child.id));
   if(!boxes.length)continue;
   const extra=g.drop?.parentId===id?5:0;
   if(g.base.parents.get(g.node.id)===id){
    if(boxes.some(box=>contains(box,point,14+extra)))return id;
   }else if(boxes.some(box=>contains(box,point,-Math.min(6,box.w/4,box.h/4))))return id;
  }
  g.cardBanks??=branches(g.base,g.base.boxes).filter(group=>group.bank);
  const bank=g.cardBanks.find(group=>admissible(g,g.base.byId.get(group.id))&&contains(group.bank,point));
  return bank?.id??null;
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
   if(point.y<lower){
    if(g.aimFace?.id!==id)g.aimFace={id,x:point.x,y:point.y};
    else{
     g.aimFace.y=Math.min(g.aimFace.y,point.y);
     if((point.y-g.aimFace.y)*z<6)g.aimFace.x=point.x;
    }
   }
   const aim=g.aimFace?.id===id?g.aimFace:g.start;
   const vertical=Math.abs(point.y-aim.y),sideMargin=Math.max(12,box.w*.25);
   // Do not turn the growing preview of an empty Part into a growing hit
   // zone. Its original lower lip and the explicit pocket stay distinct.
   const pocket={x:box.x+sideMargin,y:lower,w:box.w-2*sideMargin,h:box.y+headerHeight-lower};
   const originalParent=base.parents.get(g.node.id);
   const deliberate=g.aimFace?.id===id||z>=.7;
   const children=(base.children.get(id)||[]).filter(isPart);
   const verticalIntent=children.length?1.25:.6;
   const sameStack=originalParent&&base.parents.get(id)===originalParent;
   if(id!==originalParent&&!sameStack&&deliberate&&vertical*z>=Math.min(10,headerHeight*z/4)&&
      vertical>Math.abs(point.x-aim.x)*verticalIntent&&contains(pocket,point)){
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
    const peers=(g.drop.parentId?base.children.get(g.drop.parentId)||[]:base.roots).filter(peer=>isPart(peer)&&!g.ids.has(peer.id));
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
  // Keep a slightly diagonal move in the current sibling row. A real
  // heading on another level takes precedence over the row's extra margin.
  const firstChoice=g.drop?.intent==='order'?g.drop.parentId:originalParent;
  if(!overHeading){
   for(const id of new Set([firstChoice,originalParent])){
    if(id)continue;
    const row=base.roots;
    if(!row.length)continue;
    const first=base.boxes.get(row[0].id),last=base.boxes.get(row.at(-1).id);
    if(point.x<first.x-slop||point.x>last.x+last.w+slop||
       point.y<first.y||point.y>first.y+whiteboardStoryLayout.heading+partOrderBuffer/z)continue;
    parentId=id;
    break;
   }
  }
  const peers=(parentId?base.children.get(parentId)||[]:base.roots).filter(peer=>isPart(peer)&&!g.ids.has(peer.id));
  const previous=g.drop?.intent==='order'&&g.drop.parentId===parentId?g.drop.index:-1;
  const index=peers.findIndex((peer,i)=>{
   const box=base.boxes.get(peer.id),midpoint=box.x+box.w/2;
   return point.x<midpoint+(previous<0?0:i<previous?-slop:slop);
  });
  const position=index<0?peers.length:index;
  const lastBox=offer&&base.boxes.get(offer.id);
  const keepOffer=offer?.orderIndex===position&&firstChoice===parentId;
  const cueTarget=overHeading?targetId:keepOffer?offer.id:null;
  const nearLast=lastBox&&point.x>=lastBox.x&&point.x<=lastBox.x+lastBox.w;
  const hovered=overHeading||nearLast?peers.findIndex(peer=>peer.id===cueTarget):-1;
  const afterHovered=hovered>=0&&position===hovered+1;
  const neighbor=afterHovered?peers[hovered]:peers[position]||peers.at(-1);
  const placement=neighbor?'插在「'+(neighbor.title||'未命名 Part')+'」'+(afterHovered||index<0?'后':'前'):'放在此处';
  return {parentId,index:position,intent:'order',targetId:cueTarget,placement};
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
  const candidates=[...base.boxes].filter(([id,box])=>role(base.byId.get(id))&&admissible(g,base.byId.get(id))&&
    contains(box,point, g.drop?.parentId===id?4:0));
  candidates.sort((a,b)=>a[1].w*a[1].h-b[1].w*b[1].h);
  const parentId=stackTarget(g,point)||candidates[0]?.[0];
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
  if(!nearest||candidates.length)return {parentId,index:peers.length};
  const {index,box}=nearest,lip=Math.min(10/view().z,box.h/4);
  const before=point.y<box.y+lip||(point.y<=box.y+box.h-lip&&point.x<box.x+box.w/2);
  return {parentId,index:before?index:index+1};
 }
 function withPlacement(g,drop){
  const peers=sequence(g.base,g.node,drop.parentId,drop.index),ranks=new Map(peers.map((peer,i)=>[peer.id,i]));
  return board.nodes.map(n=>{
   if(!ranks.has(n.id))return n;
   if(n.id!==g.node.id)return {...n,storyOrder:ranks.get(n.id)};
   return {...n,storyParent:drop.parentId,storyOrder:ranks.get(n.id)};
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
   showOwnership(g.base,projection);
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
  const placementChanged=!g.preview||previous?.parentId!==g.drop?.parentId||previous?.index!==g.drop?.index;
  if(placementChanged){
   setPreview(g,g.drop?layout(withPlacement(g,g.drop),g.origin,titleWidth):g.base);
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
  paintProjection(boxes,g.ids,!placementChanged);
  if(placementChanged)storyCardAppearance(preview);
  showOwnership(g.base,boxes);
  const parent=g.base.byId.get(g.drop?.parentId);
  const reorder=parent?.id===g.base.parents.get(g.node.id);
  const inserting=g.drop?.intent==='order';
  showInsertionGuide(inserting?landing:null,Boolean(parent)&&preview.childAxes.get(parent.id)==='y');
  const message=part?(inserting?(parent?'':'移到成片 · ')+g.drop.placement:
   '放入 '+parent.title):parent?(reorder?'在 '+parent.title+' 内调整顺序':'收进 '+parent.title):folder?'移动文件夹':'自由摆放';
  marker.dataset.intent=inserting?'order':'inside';
  setDrop(message,parent||part?landing:null,inserting?null:parent?.id,placementChanged);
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
 function saveStemLength(node,length){
  if(stemLength(node)===length)return;
  undoPoint();
  node.storyStemLength=length;
  render();change();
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
  if(gesture?.type==='story-stem'){
   const g=gesture;
   if(event.pointerId!==g.pointerId)return;
   const length=stemLength({storyStemLength:g.originalLength+(event.clientY-g.startY)/view().z});
   if(length===g.length)return;
   g.length=length;
   const preview=layout(board.nodes.map(node=>node===g.node?{...node,storyStemLength:length}:node),origin(),titleWidth);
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
   const direct=outletDrop(event,gesture,gesture.current,gesture.snap)==='owned';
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
     if(drop==='owned')addOutletCard(board,point,id,true);
     else offerOutletCard(event,point,id);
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
   const peers=managed?sequence(g.base,node,parentId,g.drop.index):[];
   const oldPeers=(parentId?g.base.children.get(parentId)||[]:g.base.roots).filter(peer=>isPart(peer)===isPart(node));
   const same=managed&&oldParent===parentId&&peers.every((peer,i)=>peer.id===oldPeers[i]?.id);
   if(!same){
    undoPoint();
    if(isPart(node)&&!board.storyOrigin)board.storyOrigin=g.origin;
    updateStoryParent(node,g.base,oldParent,parentId);
    if(managed){
     peers.forEach((peer,i)=>{peer.storyOrder=i});
     if(!role(node)&&node.storyFit!==false&&['note','image'].includes(node.type))node.storyFit=true;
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
    const edges=board.edges.filter(edge=>!usesPartOutlet(edge,oldParent,node.id));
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
  for(const [i,n] of nodes.entries()){
   const mapped=ids.get(n.storyParent);
   if(n.storyHiddenOutlet){
    if(mapped&&n.storyHiddenOutlet===n.storyParent)n.storyHiddenOutlet=mapped;
    else delete n.storyHiddenOutlet;
   }
   if(mapped)n.storyParent=mapped;
   else if(owner&&canOwn(owner,n)){n.storyParent=owner.id;n.storyOrder=nextRank+i;if(n.storyFit!==false&&['note','image'].includes(n.type))n.storyFit=true}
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
 window.whiteboardStory={auto,transferOwnership,role,releaseDeletedOwners,nearestBottomOutlet,relationBend,cardRelationRoute,
  implicitConnector,ownedConnectorRoute,nameImplicitConnector,disconnectBranch,isPartAncestor,
  fitBounds:()=>ownershipLines.firstElementChild?ownershipLines.getBBox():null};

 function fileTarget(event){
  const point=worldPoint(event.clientX,event.clientY),result=currentLayout();
  const frame=[...result.boxes].filter(([id,box])=>role(result.byId.get(id))&&contains(box,point))
   .sort((a,b)=>a[1].w*a[1].h-b[1].w*b[1].h)[0]?.[0];
  return branches(result,result.boxes).find(group=>group.bank&&contains(group.bank,point))?.id??frame;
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

 function partRow(id){
  const anchor=board.nodes.find(node=>node.id===id);
  if(!isPart(anchor))return null;
  const tree=currentLayout();
  const parentId=tree.parents.get(id)||null;
  const peers=(parentId?tree.children.get(parentId)||[]:tree.roots).filter(isPart);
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
  const heading=n=>({left:x+n.x*z,right:x+(n.x+n.w)*z,top:y+n.y*z,
   bottom:y+(n.y+Math.min(n.h,whiteboardStoryLayout.heading))*z});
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
 function createFrame(kind,placement){
  if(!enabled())return;
  const label=kind==='part'?'Part':'灵感文件夹',owner=board;
  const original=placement&&partPlacement(placement.id,placement.location);
  if(placement&&!original)return;
  const locationName=placement&&({before:'前',after:'后',inside:'内'})[placement.location];
  askName(original?'在「'+original.anchor.title+'」'+locationName+'新建 Part':'新建'+label,'',name=>{
   if(!enabled()||board!==owner||!name.trim())return;
   const destination=placement&&partPlacement(placement.id,placement.location);
   if(placement&&!destination){toast('该 Part 的位置已变更，请重新选择');return}
   cancelCanvasGesture();
   undoPoint();
   const point=center(),node={id:uid(),type:'frame',storyRole:kind,title:name.trim(),body:'',tags:[],x:point.x-80,y:point.y-44,w:160,h:88};
   if(kind==='part'){
    if(!board.storyOrigin){
     const top=board.nodes.reduce((top,n)=>Math.min(top,n.y),point.y);
     board.storyOrigin={x:point.x-110,y:top-150};
    }
    if(destination){
     const {parentId,index,peers}=destination;
     if(parentId)node.storyParent=parentId;
     peers.splice(index,0,node);
     peers.forEach((peer,i)=>{peer.storyOrder=i});
    }else{
     const peers=ownership(board.nodes).roots;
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
  const moves=[['编辑段落',run(()=>editPart(id))],['调节接头长度',run(()=>editStemLength(id))]];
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
  showDialog('<h2>调节接头长度</h2><label for="storyStemSize">长度（像素）</label><input id="storyStemSize" type="number" min="8" max="180" step="1">',[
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
  const actions=anchor?partActions(anchor.id):[];
  newPart.textContent=parts.length?'在成片末尾新建 Part':'新建 Part';
  placementMenu.replaceChildren();
  placementMenu.hidden=!actions.length;
  if(actions.length){
   const reference=document.createElement('div');
   reference.id='storyPlacementReference';
   reference.className='story-placement-reference';
   reference.textContent=anchor.title||'未命名 Part';
   placementMenu.setAttribute('aria-labelledby',reference.id);
   placementMenu.append(reference);
  }else placementMenu.removeAttribute('aria-labelledby');
  for(const [label,run] of actions)action(label,run,placementMenu);
  tools.open=true;
  fitToolList();
  menu.scrollTop=0;
 });
 function newIdea(data={}){
  if(!enabled())return;
  const z=view().z;
  const w=Math.max(72,Math.min(362,(canvas.clientWidth-32)/z,Math.max(264,208/z)));
  addNote(undefined,{storyFit:true,w,h:Math.max(128,Math.min(176,100/z)),...data});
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
  if(point.x>=part.x&&point.x<=part.x+part.w&&point.y>g.start.y)return 'owned';
  return snap?null:'menu';
 }
 function addOutletCard(owner,point,partId,owned){
  if(!enabled()||board!==owner||!isPart(board.nodes.find(n=>n.id===partId)))return;
  const card={id:uid(),x:point.x,y:point.y};
  if(owned){card.storyParent=partId;card.storyOrder=nextOwnedOrder(partId)}
  newIdea(card);
  if(owned){
   revealPart(board.nodes.find(n=>n.id===card.id));
  }else{
   board.edges.push({id:uid(),from:partId,to:card.id,fromSide:'bottom',toSide:'top',portsExplicit:true,label:''});
   drawEdges();change();
  }
 }
 function offerOutletCard(event,point,partId){
  const owner=board;
  // Present the outlet choices at the release point, without the background's editing commands.
  fileMenu({target:$('fileContext'),clientX:event.clientX,clientY:event.clientY,
   preventDefault:()=>event.preventDefault(),stopPropagation:()=>event.stopPropagation()},[
   ['在这里添加所属卡',()=>addOutletCard(owner,point,partId,true)],['在这里新建关联卡',()=>addOutletCard(owner,point,partId,false)]
  ]);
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
