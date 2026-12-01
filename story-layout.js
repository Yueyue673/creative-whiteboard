(() => {
 'use strict';

 const gap=16, inset=12, heading=42, gutter=26, maximumDepth=12;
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
  const tree=ownership(nodes),boxes=new Map(),numbers=new Map();
  const maxWidth=(items,minimum=0)=>items.reduce((width,item)=>Math.max(width,item.w),minimum);
  const sumWidth=items=>items.reduce((width,item)=>width+item.w,Math.max(0,items.length-1)*gap);

  function part(node){
   const children=tree.children.get(node.id)||[];
   const cards=children.filter(child=>!role(child));
   const parts=children.filter(child=>role(child)).map(part);
   const childrenWidth=sumWidth(parts),ownWidth=cards.length?maxWidth(cards)+gutter:0;
   const hasText=Boolean(node.body?.trim()),header=heading+(hasText?48:0);
   const w=Math.max(titleWidth(node)+2*inset,hasText?220:112,childrenWidth+ownWidth+(childrenWidth&&ownWidth?gap:0)+2*inset);
   const h=header+(parts.length?inset+parts.reduce((max,child)=>Math.max(max,child.h),0):0);
   return {node,parts,cards,childrenWidth,w,h,header};
  }

  function stack(cards,x,y){
   for(const card of cards){
    boxes.set(card.id,rect(x,y,card.w,card.h));
    y+=card.h+gap;
   }
   return y;
  }

  const roots=tree.roots.map(part);
  function placePart(entry,x,y,number,deckBottom){
   boxes.set(entry.node.id,rect(x,y,entry.w,entry.h));
   numbers.set(entry.node.id,number);
   let childX=x+inset;
   entry.parts.forEach((child,i)=>{
    placePart(child,childX,y+entry.header,number+'.'+(i+1),deckBottom);
    childX+=child.w+gap;
   });
   stack(entry.cards,x+inset+entry.childrenWidth+(entry.parts.length?gap:0)+gutter,deckBottom+38);
  }
  let x=origin.x;
  roots.forEach((root,i)=>{
   placePart(root,x,origin.y,String(i+1),origin.y+root.h);
   x+=root.w+gap;
  });

  for(const folder of tree.folders){
   const cards=tree.children.get(folder.id)||[];
   const bottom=stack(cards,folder.x+inset,folder.y+heading);
   boxes.set(folder.id,rect(folder.x,folder.y,Math.max(158,titleWidth(folder)+2*inset,maxWidth(cards)+2*inset),
    cards.length?bottom-folder.y-gap+inset:88));
  }
  return {...tree,boxes,numbers};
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

 // The stem is local to the Part: 18 px from its left edge and 16 px
 // below its bottom. The branches are free to adapt beyond that junction.
 const outletInset=18,outletDrop=16;
 function outlet(box){return {x:box.x+outletInset,y:box.y+box.h+outletDrop}}
 function branches(tree,boxes,moving){
  const groups=[];
  for(const id of tree.numbers.keys()){
   const children=tree.children.get(id)||[];
   const part=boxes.get(id),cards=children.filter(child=>child.type!=='frame')
    .map(child=>({id:child.id,box:boxes.get(child.id)})).filter(card=>card.box);
   if(!part)continue;
   const joint=outlet(part),source={x:joint.x,y:part.y+part.h};
   if(!cards.length){groups.push({id,source,joint,targets:[]});continue}
   // Follow the card column that is actually on screen. A card being pulled
   // out on its own must not pull the rail away from its stationary siblings.
   const fixed=cards.find(card=>!moving?.has(card.id));
   const lane=fixed?.box||(moving?.has(id)?cards[0].box:tree.boxes.get(cards[0].id));
   const trunkX=lane.x-13;
   const targets=cards.map(({id,box})=>({id,x:box.x,y:box.y+Math.min(25,box.h/2)}));
   const minY=Math.min(joint.y,...targets.map(target=>target.y));
   const maxY=Math.max(joint.y,...targets.map(target=>target.y));
   groups.push({id,source,joint,trunkX,minY,maxY,targets});
  }
  return groups;
 }

 window.whiteboardStoryLayout={role,canOwn,ownership,layout,descendants,sequence,contains,branches,outlet,outletInset,outletDrop,heading,maximumDepth};
})();
