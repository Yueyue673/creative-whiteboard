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

  function part(node,nested=false){
   const children=tree.children.get(node.id)||[];
   const cards=children.filter(child=>!role(child));
   const parts=children.filter(child=>role(child)).map(child=>part(child,true));
   const hasText=Boolean(node.body?.trim()),header=heading+(hasText?48:0);
   // The rail measures the edited headings and their nested Parts. Media
   // lives below it and must never change a sibling's playback position.
   const w=Math.max(titleWidth(node)+2*inset,hasText?220:nested?140:180,sumWidth(parts)+3*inset);
   const h=header+(parts.length?inset+parts.reduce((max,child)=>Math.max(max,child.h),0):0);
   return {node,parts,cards,w,h,header};
  }

  function stack(cards,x,y,obstacles=[]){
   for(const card of cards){
    for(const other of obstacles){
     if(x<other.x+other.w+gap&&x+card.w+gap>other.x&&y<other.y+other.h+gap&&y+card.h+gap>other.y)
      y=other.y+other.h+gap;
    }
    boxes.set(card.id,rect(x,y,card.w,card.h));
    y+=card.h+gap;
   }
   return y;
  }

  const roots=tree.roots.map(node=>part(node)),lanes=[];
  function placePart(entry,x,y,number){
   boxes.set(entry.node.id,rect(x,y,entry.w,entry.h));
   numbers.set(entry.node.id,number);
   if(entry.cards.length)lanes.push({cards:entry.cards,x:x+inset+gutter});
   let childX=x+2*inset;
   entry.parts.forEach((child,i)=>{
    placePart(child,childX,y+entry.header,number+'.'+(i+1));
    childX+=child.w+gap;
   });
  }
  let x=origin.x;
  roots.forEach((root,i)=>{
   placePart(root,x,origin.y,String(i+1));
   x+=root.w+gap;
  });

  for(const folder of tree.folders){
   const cards=tree.children.get(folder.id)||[];
   const bottom=stack(cards,folder.x+inset,folder.y+heading);
   boxes.set(folder.id,rect(folder.x,folder.y,Math.max(158,titleWidth(folder)+2*inset,maxWidth(cards)+2*inset),
    cards.length?bottom-folder.y-gap+inset:88));
  }
  // Leave a clear routing band between the two rows. Pack only the owned
  // columns; a loose note or inspiration folder retains its canvas position.
  const railBottom=roots.reduce((bottom,root)=>Math.max(bottom,origin.y+root.h),origin.y);
  const obstacles=nodes.filter(node=>role(node)!=='part'&&!tree.parents.has(node.id))
   .map(node=>boxes.get(node.id)||node).sort((a,b)=>a.y-b.y);
  let nextX=-Infinity;
  for(const lane of lanes){
   const left=Math.max(lane.x,nextX);
   stack(lane.cards,left,railBottom+78,obstacles);
   nextX=left+maxWidth(lane.cards)+gutter+gap;
  }
  return {...tree,boxes,numbers,railBottom};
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
  const routes=[];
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
   // A long lateral run belongs in the open band below the rail.
   // Overlapping runs use separate tracks; nearby cards take the short way.
   let turnY=joint.y;
   if(Math.abs(joint.x-trunkX)>20){
    const left=Math.min(joint.x,trunkX),right=Math.max(joint.x,trunkX);
    let track=0;
    while(routes[track]?.some(span=>span.right+6>left&&span.left-6<right))track++;
    (routes[track]??=[]).push({left,right});
    turnY=Math.max(joint.y,tree.railBottom+24)+track*7;
   }
   const minY=Math.min(turnY,...targets.map(target=>target.y));
   const maxY=Math.max(turnY,...targets.map(target=>target.y));
   groups.push({id,source,joint,trunkX,turnY,minY,maxY,targets});
  }
  return groups;
 }

 window.whiteboardStoryLayout={role,canOwn,ownership,layout,descendants,sequence,contains,branches,outlet,outletInset,outletDrop,heading,maximumDepth};
})();
