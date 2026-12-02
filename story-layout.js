(() => {
 'use strict';

 const gap=12, partGap=26, inset=10, heading=42, maximumDepth=12;
 const role=node=>node?.type==='frame'&&['part','folder'].includes(node.storyRole)?node.storyRole:null;
 const canOwn=(parent,node)=>role(parent)==='part'?(role(node)==='part'||node.type!=='frame'):
  role(parent)==='folder'&&node.type!=='frame';
 const trackOf=node=>{
  const t=node?.storyTrack;
  return t&&typeof t.id==='string'&&Number.isFinite(t.x)&&Number.isFinite(t.y)?t:null;
 };
 const rank=node=>Number.isFinite(node.storyOrder)?node.storyOrder:0;
 const compare=(a,b)=>rank(a)-rank(b);
 const rect=(x,y,w,h)=>({x,y,w,h});
 const contains=(box,point,padding=0)=>point.x>=box.x-padding&&point.x<=box.x+box.w+padding&&
  point.y>=box.y-padding&&point.y<=box.y+box.h+padding;

 function ownership(nodes){
  const byId=new Map(nodes.map(node=>[node.id,node])),parents=new Map(),children=new Map();
  for(const node of nodes){
   let parent=byId.get(node.storyParent);
   if(!parent||!canOwn(parent,node))continue;
   const original=parent.id,seen=new Set([node.id]);
   while(parent&&seen.size<=maximumDepth){
    if(seen.has(parent.id))break;
    seen.add(parent.id);
    const next=byId.get(parent.storyParent);
    parent=next&&canOwn(next,parent)?next:null;
   }
   if(parent)continue;
   parents.set(node.id,original);
   if(!children.has(original))children.set(original,[]);
   children.get(original).push(node);
  }
  for(const list of children.values())list.sort(compare);
  const roots=nodes.filter(node=>role(node)==='part'&&!parents.has(node.id)).sort(compare);
  const folders=nodes.filter(node=>role(node)==='folder');
  const tracks=new Map();
  for(const root of roots){
   const id=trackOf(root)?.id??null;
   if(!tracks.has(id))tracks.set(id,[]);
   tracks.get(id).push(root);
  }
  return {byId,parents,children,roots,folders,tracks};
 }

 function layout(nodes,origin,titleWidth,edges=[]){
  const tree=ownership(nodes),boxes=new Map(),numbers=new Map(),columnsByOwner=new Map(),extentByPart=new Map();
  const childAxes=new Map(),headerByPart=new Map();
  // A referenced card keeps its owner and position. Reserve its width once
  // even if the two nodes have several named links or link in both directions.
  const references=new Map(),margins=new Map(),widthReferences=new Set();
  function reserve(owner,card,viaMaterial=false){
   if(!references.has(owner.id))references.set(owner.id,new Map());
   const refs=references.get(owner.id);
   if(viaMaterial)widthReferences.add(card.id);
   if(!viaMaterial||!refs.has(card.id))refs.set(card.id,{width:card.w,viaMaterial});
  }
  for(const edge of edges){
   if(edge.storyBranch)continue;
   const a=tree.byId.get(edge.from),b=tree.byId.get(edge.to);
   if(!a||!b)continue;
   // A loose note can be referenced from a Part's material as well as
   // from its header. Cross-Part links do not annex another Part's bank.
   if(a.type!=='frame'&&b.type!=='frame'){
    const ownerA=tree.byId.get(tree.parents.get(a.id)),ownerB=tree.byId.get(tree.parents.get(b.id));
    if(role(ownerA)==='part'&&!ownerB)reserve(ownerA,b,true);
    if(role(ownerB)==='part'&&!ownerA)reserve(ownerB,a,true);
    continue;
   }
   const owner=role(a)==='part'?a:b,card=owner===a?b:a;
   if(role(owner)!=='part'||card.type==='frame')continue;
   let ancestor=tree.parents.get(card.id);
   while(ancestor&&ancestor!==owner.id)ancestor=tree.parents.get(ancestor);
   if(!ancestor)reserve(owner,card);
  }
  const maxWidth=items=>items.reduce((w,item)=>Math.max(w,item.w),0);

  function part(node,nested=false){
   const children=tree.children.get(node.id)||[];
   const cards=children.filter(child=>!role(child));
   const parts=children.filter(child=>role(child)).map(child=>part(child,true));
   const hasText=Boolean(node.body?.trim()),header=heading+(hasText?48:0);
   const spread=parts.length>1&&(node.storyChildLayout==='branch'||nested&&node.storyChildLayout!=='stack');
   childAxes.set(node.id,spread?'x':'y');
   headerByPart.set(node.id,header);
   // Keep direct attachments in reading order; nested Parts reserve their own rows.
   const count=cards.length;
   const columns=cards.map(card=>[card]);
   const widths=cards.map(card=>card.w);
   const bank=widths.reduce((total,w)=>total+w,Math.max(0,count-1)*gap);
   columnsByOwner.set(node.id,columns);

   const childWidth=spread?parts.reduce((sum,child)=>sum+child.contentWidth,gap*(parts.length-1)):parts.reduce((w,child)=>Math.max(w,child.contentWidth),0);
   const widthsOfRefs=references.get(node.id);
   let span=Math.max(bank,childWidth);
   for(const {width,viaMaterial} of widthsOfRefs?.values()||[]){
    if(!viaMaterial)span+=(span?gap:0)+width;
   }
   // Keep the owned material in its original columns while the clip
   // expands to make room for an external reference.
   const contentWidth=Math.max(titleWidth(node)+2*inset,hasText?220:nested?94:116,span+2*inset);
   const own=margins.get(node.id);
   const childMargin=side=>parts.reduce((n,child)=>spread?n+child[side]:Math.max(n,child[side]),0);
   const left=Math.max(own?.left||0,childMargin('left')),right=Math.max(own?.right||0,childMargin('right'));
   return {node,parts,columns,widths,bank,w:contentWidth+left+right,contentWidth,left,right,header,spread,childWidth};
  }

  function placeCard(card,x,y,obstacles){
   for(const other of obstacles){
    if(x<other.x+other.w+gap&&x+card.w+gap>other.x&&y<other.y+other.h+gap&&y+card.h+gap>other.y)
     y=other.y+other.h+gap;
   }
   boxes.set(card.id,rect(x,y,card.w,card.h));
   return y+card.h+gap;
  }
  for(const folder of tree.folders){
   const cards=tree.children.get(folder.id)||[];
   let y=folder.y+heading;
   for(const card of cards)y=placeCard(card,folder.x+inset,y,[]);
   boxes.set(folder.id,rect(folder.x,folder.y,Math.max(158,titleWidth(folder)+2*inset,maxWidth(cards)+2*inset),
    cards.length?y-folder.y-gap+inset:88));
  }
  const obstacles=nodes.filter(node=>role(node)!=='part'&&!tree.parents.has(node.id))
   .map(node=>boxes.get(node.id)||node).sort((a,b)=>a.y-b.y);
  function placePart(entry,x,y,number){
   const {id}=entry.node;
   numbers.set(id,number);
   let bottom=y+entry.header;
   if(entry.spread){
    let childX=x+entry.left+(entry.contentWidth-entry.childWidth)/2-entry.parts.reduce((sum,c)=>sum+c.left,0);
    const rowY=bottom+20;
    for(const [index,child] of entry.parts.entries()){
     bottom=Math.max(bottom,placePart(child,childX,rowY,number+'.'+(index+1)));
     childX+=child.w+gap;
    }
    bottom+=inset;
   }else if(entry.parts.length){
    bottom+=inset;
    for(const [index,child] of entry.parts.entries()){
     bottom=placePart(child,x+inset,bottom,number+'.'+(index+1))+gap;
    }
    bottom+=inset-gap;
   }
   boxes.set(id,rect(x,y,entry.w,bottom-y));
   let columnX=x+entry.left+(entry.contentWidth-entry.bank)/2;
   let extent=bottom+stemLength(entry.node);
   for(const [i,column] of entry.columns.entries()){
    const channel=column.length>1?12:0,width=entry.widths[i]-channel;
    // Leave a clear pull target between the socket and the first card.
    let rowY=bottom+stemLength(entry.node)+38;
    for(const card of column)rowY=placeCard(card,columnX+channel+(width-card.w)/2,rowY,obstacles);
    extent=Math.max(extent,rowY-gap+6);
    columnX+=entry.widths[i]+gap;
   }
   extentByPart.set(id,rect(x,y,entry.w,extent-y));
   return extent;
  }
  function placeTracks(){
   for(const roots of tree.tracks.values()){
    const start=trackOf(roots[0])||origin,entries=roots.map(node=>part(node));
    let x=start.x-entries.reduce((sum,entry)=>sum+entry.left,0);
    for(const [index,entry] of entries.entries()){
     placePart(entry,x,start.y,String(index+1));
     x+=entry.w+partGap;
    }
   }
  }
  placeTracks();
  // Use the unexpanded arrangement each time. A nearby reference that
  // straddles a clip boundary extends that edge. Distant free notes stay
  // independent and cannot stretch a timeline across the canvas.
  const laneLimits=new Map();
  if(widthReferences.size)for(const roots of tree.tracks.values()){
   for(const [i,root] of roots.entries()){
    const prev=boxes.get(roots[i-1]?.id),next=boxes.get(roots[i+1]?.id);
    laneLimits.set(root.id,{left:prev?prev.x+prev.w:-Infinity,right:next?.x??Infinity});
   }
  }
  for(const [id,refs] of references){
   const box=boxes.get(id);
   let rootId=id;
   while(tree.parents.has(rootId))rootId=tree.parents.get(rootId);
   let left=0,right=0;
   for(const [cardId,ref] of refs){
    if(!ref.viaMaterial)continue;
    const card=tree.byId.get(cardId);
    const center=card.x+card.w/2,limits=laneLimits.get(rootId);
    const separation=Math.max(0,card.x-box.x-box.w,box.x-card.x-card.w);
    // As a note leaves its lane, give back at most one unit of margin
    // per unit of pointer travel. Measure against the unexpanded lanes
    // so a displaced neighbour cannot pull the note back across a threshold.
    const allowance=Math.max(0,Math.min(center-limits.left,limits.right-center,
     card.y-box.y-heading,card.w+inset+partGap-Math.max(0,separation-partGap)));
    left=Math.max(left,Math.min(allowance,box.x-card.x+inset));
    right=Math.max(right,Math.min(allowance,card.x+card.w+inset-box.x-box.w));
   }
   if(left||right)margins.set(id,{left,right});
  }
  if(margins.size)placeTracks();
  return {...tree,boxes,numbers,columnsByOwner,extentByPart,childAxes,headerByPart,widthReferences};
 }

 function descendants(tree,id){
  const ids=new Set([id]),pending=[id];
  while(pending.length){
   for(const child of tree.children.get(pending.pop())||[]){
    if(ids.has(child.id))continue;
    ids.add(child.id);
    pending.push(child.id);
   }
  }
  return ids;
 }

 function sequence(tree,node,parentId,index,track=trackOf(node)){
  const isPart=role(node)==='part';
  const siblings=(parentId?tree.children.get(parentId)||[]:isPart?tree.tracks.get(track?.id??null)||[]:[])
   .filter(peer=>peer.id!==node.id&&(role(peer)==='part')===isPart);
  siblings.splice(index,0,node);
  return siblings;
 }

 const outletDrop=16;
 function stemLength(node){
  const length=node?.storyStemLength;
  return Number.isFinite(length)?Math.min(180,Math.max(8,Math.round(length))):outletDrop;
 }
 function outlet(box,node){return {x:box.x+box.w/2,y:box.y+box.h+stemLength(node)}}
 // All sockets use axial leads and the same small radius at a turn.
 function wirePath(points){
  let path='M '+points[0].x+' '+points[0].y;
  for(let i=1;i<points.length-1;i++){
   const prev=points[i-1],at=points[i],next=points[i+1];
   const before=Math.hypot(prev.x-at.x,prev.y-at.y),after=Math.hypot(next.x-at.x,next.y-at.y);
   if(!before||!after)continue;
   const r=Math.min(7,before/2,after/2);
   path+=' L '+(at.x+(prev.x-at.x)*r/before)+' '+(at.y+(prev.y-at.y)*r/before)+
    ' Q '+at.x+' '+at.y+' '+(at.x+(next.x-at.x)*r/after)+' '+(at.y+(next.y-at.y)*r/after);
  }
  return path+' L '+points.at(-1).x+' '+points.at(-1).y;
 }
 function fanPath(joint,x,y){
  const mid=(joint.y+y)/2;
  return Math.abs(joint.x-x)<.01?'M '+joint.x+' '+joint.y+' V '+y:
   wirePath([joint,{x:joint.x,y:mid},{x,y:mid},{x,y}]);
 }
 function branches(tree,boxes,moving,visible,occupied){
  const groups=[];
  for(const id of tree.numbers.keys()){
   const part=boxes.get(id);
   if(!part)continue;
   const joint=outlet(part,tree.byId.get(id)),source={x:joint.x,y:part.y+part.h},targets=[],rails=[],channels=[];
   const columns=tree.columnsByOwner.get(id)||[];
   const cardBoxes=new Map(columns.flatMap(column=>column.map(node=>[node.id,boxes.get(node.id)]))
    .filter(([,box])=>box&&box.x>=part.x-.1&&box.x+box.w<=part.x+part.w+.1&&box.y>source.y));
   let bank=null;
   if(cardBoxes.size){
    const owned=[...cardBoxes.values()];
    const left=Math.max(part.x,Math.min(...owned.map(box=>box.x))-12);
    const right=Math.min(part.x+part.w,Math.max(...owned.map(box=>box.x+box.w))+8);
    const top=Math.max(joint.y+6,Math.min(...owned.map(box=>box.y))-16);
    const bottom=Math.max(...owned.map(box=>box.y+box.h))+10;
    bank=rect(left,top,right-left,bottom-top);
    // Trace the occupied row instead of filling space under a short card
    // all the way to the bottom of its tallest neighbour.
    const ordered=owned.sort((a,b)=>a.x-b.x),lower=[],upper=[];
    for(let i=0;i<ordered.length;i++){
     const box=ordered[i],prev=ordered[i-1],next=ordered[i+1];
     const x1=prev?(prev.x+prev.w+box.x)/2:left;
     const x2=next?(box.x+box.w+next.x)/2:right;
     const y1=Math.max(top,box.y-16),y2=box.y+box.h+10;
     upper.push([x1,y1],[x2,y1]);lower.push([x1,y2],[x2,y2]);
    }
    bank.path='M '+upper.concat(lower.reverse()).map(pt=>pt.join(' ')).join(' L ')+' Z';
   }
   const taps=[];
   const distributionY=bank&&(columns.length>1||columns[0]?.length>1)?Math.max(joint.y+5,bank.y-8):null;
   for(const column of columns){
    const cards=column.filter(node=>cardBoxes.has(node.id)&&(!visible||visible(id,node)))
     .map(node=>({id:node.id,box:cardBoxes.get(node.id)}));
    if(!cards.length)continue;
    if(column.length===1){
     const {id,box}=cards[0];
     const x=box.x+box.w/2-(occupied?.get(id)?.has('top')?Math.min(16,box.w/4):0);
     const start=distributionY===null?joint:{x,y:distributionY};
     if(distributionY!==null)taps.push(x);
     targets.push({id,toSide:'top',path:fanPath(start,x,box.y),mid:{x:(start.x+x)/2,y:(start.y+box.y)/2}});
     continue;
    }
    const settled=cards.filter(card=>moving?.has(id)||!moving?.has(card.id));
    const rail=Math.min(...(settled.length?settled:cards).map(card=>card.box.x))-10;
    const top=Math.min(...cards.map(card=>card.box.y)),ends=cards.map(({id,box})=>box.y+box.h/2-(occupied?.get(id)?.has('left')?Math.min(16,box.h/4):0));
    if(distributionY!==null){
     taps.push(rail);
     channels.push({vertical:true,at:rail,start:distributionY,end:Math.max(...ends)});
     rails.push('M '+rail+' '+distributionY+' V '+Math.max(...ends));
    }else rails.push(fanPath(joint,rail,top-8)+' V '+Math.max(...ends));
    cards.forEach((card,i)=>targets.push({id:card.id,toSide:'left',path:'M '+rail+' '+ends[i]+' H '+card.box.x,
     mid:{x:(rail+card.box.x)/2,y:ends[i]}}));
   }
   if(taps.length){
    const left=Math.min(...taps),right=Math.max(...taps),entry=Math.max(left,Math.min(right,joint.x));
    if(right>left)channels.push({vertical:false,at:distributionY,start:left,end:right});
    rails.unshift(fanPath(joint,entry,distributionY)+' M '+left+' '+distributionY+' H '+right);
   }
   groups.push({id,source,joint,bank,cardCount:cardBoxes.size,rails,targets,channels});
  }
  return groups;
 }

 function hierarchy(tree,id,boxes,moving,endpoints){
  const parent=boxes.get(id);
  const children=(tree.children.get(id)||[]).filter(node=>role(node)==='part'&&moving?.has(node.id)===moving?.has(id)&&
   (!endpoints||endpoints.has(node.id)))
   .map(node=>boxes.get(node.id)).filter(Boolean);
  if(!parent||!children.length)return '';
  const headerBottom=parent.y+tree.headerByPart.get(id);
  const point=(x,y)=>x+' '+y;
  if(tree.childAxes.get(id)==='x'){
   const centers=children.map(child=>child.x+child.w/2),center=parent.x+parent.w/2,busY=headerBottom+12;
   return 'M '+point(center,headerBottom)+' V '+busY+
    ' M '+point(Math.min(center,...centers),busY)+' H '+Math.max(center,...centers)+
    children.map((child,i)=>' M '+point(centers[i],busY)+' V '+child.y).join('');
  }
  const spine=parent.x+inset/2;
  const joins=children.map(child=>child.y+heading/2);
  return 'M '+point(spine,headerBottom)+' V '+Math.max(...joins)+
   children.map((child,i)=>' M '+point(spine,joins[i])+' H '+child.x).join('');
 }

 window.whiteboardStoryLayout={role,canOwn,ownership,trackOf,layout,descendants,sequence,contains,branches,hierarchy,wirePath,outlet,outletDrop,stemLength,heading,maximumDepth};
})();
