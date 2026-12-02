(() => {
 'use strict';

 const gap=16, inset=12, heading=42, maximumDepth=12;
 const role=node=>node?.type==='frame'&&['part','folder'].includes(node.storyRole)?node.storyRole:null;
 const canOwn=(parent,node)=>role(parent)==='part'?(role(node)==='part'||node.type!=='frame'):
  role(parent)==='folder'&&node.type!=='frame';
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
  return {byId,parents,children,roots,folders};
 }

 function layout(nodes,origin,titleWidth){
  const tree=ownership(nodes),boxes=new Map(),numbers=new Map(),columnsByOwner=new Map(),extentByPart=new Map();
  const childAxes=new Map(),headerByPart=new Map();
  const maxWidth=items=>items.reduce((w,item)=>Math.max(w,item.w),0);

  function part(node,nested=false){
   const children=tree.children.get(node.id)||[];
   const cards=children.filter(child=>!role(child));
   const parts=children.filter(child=>role(child)).map(child=>part(child,true));
   const hasText=Boolean(node.body?.trim()),header=heading+(hasText?48:0);
   const spread=parts.length>1&&(node.storyChildLayout==='branch'||nested&&node.storyChildLayout!=='stack');
   childAxes.set(node.id,spread?'x':'y');
   headerByPart.set(node.id,header);
   // A small fan opens under the socket. Large banks wrap into columns
   // with a clear channel for the second and subsequent cards.
   const count=Math.min(cards.length,Math.max(4,Math.ceil(Math.sqrt(cards.length))));
   const columns=Array.from({length:count},()=>[]);
   cards.forEach((card,i)=>columns[i%count].push(card));
   const widths=columns.map(list=>maxWidth(list)+(list.length>1?12:0));
   const bank=widths.reduce((total,w)=>total+w,Math.max(0,count-1)*gap);
   columnsByOwner.set(node.id,columns);

   const childWidth=spread?parts.reduce((sum,child)=>sum+child.w,gap*(parts.length-1)):maxWidth(parts);
   const w=Math.max(titleWidth(node)+2*inset,hasText?220:nested?112:156,Math.max(bank,childWidth)+2*inset);
   return {node,parts,columns,widths,bank,w,header,spread,childWidth};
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
    let childX=x+(entry.w-entry.childWidth)/2;
    const rowY=bottom+24;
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
   let columnX=x+(entry.w-entry.bank)/2;
   let extent=bottom+stemLength(entry.node);
   for(const [i,column] of entry.columns.entries()){
    const channel=column.length>1?12:0,width=entry.widths[i]-channel;
    let rowY=bottom+stemLength(entry.node)+38;
    for(const card of column)rowY=placeCard(card,columnX+channel+(width-card.w)/2,rowY,obstacles);
    extent=Math.max(extent,rowY-gap+10);
    columnX+=entry.widths[i]+gap;
   }
   extentByPart.set(id,rect(x,y,entry.w,extent-y));
   return extent;
  }
  let x=origin.x;
  for(const [index,root] of tree.roots.map(node=>part(node)).entries()){
   placePart(root,x,origin.y,String(index+1));
   x+=root.w+gap;
  }
  return {...tree,boxes,numbers,columnsByOwner,extentByPart,childAxes,headerByPart};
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

 function sequence(tree,node,parentId,index){
  const isPart=role(node)==='part';
  const siblings=(parentId?tree.children.get(parentId)||[]:isPart?tree.roots:[])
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
 function fanPath(joint,x,y){
  if(Math.abs(x-joint.x)<.01)return 'M '+joint.x+' '+joint.y+' V '+y;
  const bend=(y-joint.y)*.46;
  return 'M '+joint.x+' '+joint.y+' C '+joint.x+' '+(joint.y+bend)+' '+x+' '+(y-bend)+' '+x+' '+y;
 }
 function branches(tree,boxes,moving,visible){
  const groups=[];
  for(const id of tree.numbers.keys()){
   const part=boxes.get(id);
   if(!part)continue;
   const joint=outlet(part,tree.byId.get(id)),source={x:joint.x,y:part.y+part.h},targets=[],rails=[];
   const columns=tree.columnsByOwner.get(id)||[];
   const cardBoxes=new Map(columns.flatMap(column=>column.map(node=>[node.id,boxes.get(node.id)]))
    .filter(([,box])=>box&&box.x>=part.x-.1&&box.x+box.w<=part.x+part.w+.1&&box.y>source.y));
   let bank=null;
   if(cardBoxes.size){
    const owned=[...cardBoxes.values()];
    const hasChildren=tree.children.get(id)?.some(node=>role(node)==='part');
    const left=hasChildren?Math.max(part.x,Math.min(...owned.map(box=>box.x))-12):part.x;
    const right=hasChildren?Math.min(part.x+part.w,Math.max(...owned.map(box=>box.x+box.w))+8):part.x+part.w;
    const top=Math.max(joint.y+6,Math.min(...owned.map(box=>box.y))-16);
    const bottom=Math.max(...owned.map(box=>box.y+box.h))+10;
    bank=rect(left,top,right-left,bottom-top);
   }
   const taps=[];
   const distributionY=bank&&(columns.length>1||columns[0]?.length>1)?bank.y+6:null;
   for(const column of columns){
    const cards=column.filter(node=>cardBoxes.has(node.id)&&(!visible||visible(id,node)))
     .map(node=>({id:node.id,box:cardBoxes.get(node.id)}));
    if(!cards.length)continue;
    if(column.length===1){
     const {id,box}=cards[0];
     const x=box.x+box.w/2;
     const start=distributionY===null?joint:{x,y:distributionY};
     if(distributionY!==null)taps.push(x);
     targets.push({id,toSide:'top',path:fanPath(start,x,box.y),mid:{x:(start.x+x)/2,y:(start.y+box.y)/2}});
     continue;
    }
    const settled=cards.filter(card=>moving?.has(id)||!moving?.has(card.id));
    const rail=Math.min(...(settled.length?settled:cards).map(card=>card.box.x))-10;
    const top=Math.min(...cards.map(card=>card.box.y)),ends=cards.map(card=>card.box.y+card.box.h/2);
    if(distributionY!==null){
     taps.push(rail);
     rails.push('M '+rail+' '+distributionY+' V '+Math.max(...ends));
    }else rails.push(fanPath(joint,rail,top-8)+' V '+Math.max(...ends));
    cards.forEach((card,i)=>targets.push({id:card.id,toSide:'left',path:'M '+rail+' '+ends[i]+' H '+card.box.x,
     mid:{x:(rail+card.box.x)/2,y:ends[i]}}));
   }
   if(taps.length){
    const left=Math.min(...taps),right=Math.max(...taps),entry=Math.max(left,Math.min(right,joint.x));
    rails.unshift(fanPath(joint,entry,distributionY)+' M '+left+' '+distributionY+' H '+right);
   }
   groups.push({id,source,joint,bank,cardCount:cardBoxes.size,rails,targets});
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

 window.whiteboardStoryLayout={role,canOwn,ownership,layout,descendants,sequence,contains,branches,hierarchy,outlet,outletDrop,stemLength,heading,maximumDepth};
})();
