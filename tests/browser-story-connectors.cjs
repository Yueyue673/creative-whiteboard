const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {chromium}=require('playwright');

async function exercise(browser,base,sample){
  const page=await browser.newPage({viewport:{width:1440,height:920},reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const open=async()=>{
    await page.goto(base+'/?board=connections');
    await page.waitForFunction(()=>pane(current())?.state()?.boardId==='connections'&&!pane(current()).state().loading);
    return (await (await page.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame());
  };
  let frame=await open();
  const state=()=>frame.evaluate(()=>clone({nodes:board.nodes,edges:board.edges}));
  const node=id=>frame.locator('#nodes>[data-id="'+id+'"]');
  const normal=id=>frame.locator('[data-edge="'+id+'"] .connector-line');
  const owned=id=>frame.locator('.story-branch[data-story-card="'+id+'"]');
  const mid=async(locator,fx=.5,fy=.5)=>{
    const b=await locator.boundingBox();
    assert(b,'a visible pointer target is required');
    return [b.x+b.width*fx,b.y+b.height*fy];
  };
  const link=async(src,side,target,toSide)=>{
    const prior=await state();
    const start=await mid(node(src).locator('.port.'+side));
    await page.mouse.move(...start);
    const actualHit=await node(src).locator('.port.'+side).evaluate(port=>{
      const b=port.getBoundingClientRect();
      return document.elementsFromPoint(b.left+b.width/2,b.top+b.height/2).slice(0,6).map(el=>[el.tagName,el.getAttribute('class'),el.dataset.edge,el.id]);
    });
    await page.mouse.down();
    assert.equal(await frame.evaluate(()=>gesture?.type),'link',JSON.stringify({src,side,start,actualHit}));
    const destination=await mid(node(target).locator('.port.'+toSide));
    await page.mouse.move(...destination,{steps:18});
    const aim=await frame.evaluate(()=>({source:gesture?.id,side:gesture?.side,snap:gesture?.snap,dest:gesture?.current}));
    await page.mouse.up();
    const next=await state(),edge=next.edges.find(e=>!prior.edges.some(old=>old.id===e.id));
    assert.equal(next.edges.length,prior.edges.length+1,'drop at '+JSON.stringify({destination,aim}));
    assert.deepEqual([edge.from,edge.fromSide,edge.to,edge.toSide],[src,side,target,toSide]);
    return edge.id;
  };
  const pickup=async(locator)=>{
    const offset=await(await frame.frameElement()).boundingBox();
    const local=await locator.evaluate(line=>{
      const box=document.getElementById('canvas').getBoundingClientRect();
      const total=line.getTotalLength();
      for(const fraction of [.55,.32,.73,.22,.84,.43,.65,.14]){
        const p=line.getPointAtLength(fraction*total).matrixTransform(line.getScreenCTM());
        if(p.x<box.left||p.x>box.right||p.y<box.top||p.y>box.bottom)continue;
        const hit=document.elementFromPoint(p.x,p.y);
        if(!hit||hit.closest('.node,button,details'))continue;
        const edge=hit.closest('[data-edge]');
        if(edge&&line.closest('[data-edge]')?.dataset.edge!==edge.dataset.edge)continue;
        return [p.x,p.y];
      }
      throw Error('no accessible part of this visible path');
    });
    return [offset.x+local[0],offset.y+local[1]];
  };
  const selectedAction=frame=>frame.locator('#connectorActions');
  const rename=async(locator,label)=>{
    const p=await pickup(locator);
    await page.mouse.click(...p);
    assert.equal(await frame.locator('#dialog').isVisible(),false,'single click selects without entering edit mode');
    assert.equal(await selectedAction(frame).isVisible(),true,'a selected line exposes the shared line action');
    await page.mouse.dblclick(...p,{delay:24});
    const field=frame.locator('#dialog input:visible').first();
    await field.fill(label,{timeout:2300});
    await frame.locator('#dialogActions').getByRole('button',{name:/^(确定|保存说明)$/}).click({timeout:2300});
    await frame.locator('#dialog').waitFor({state:'hidden',timeout:2300});
    const text=frame.locator('svg text').filter({hasText:label});
    assert.equal(await text.count(),1,'the line has a visible unique caption');
  };
  const save=async()=>{
    await frame.waitForFunction(()=>!contentDirty&&!savingContent&&!savePromise,null,{timeout:5000}).catch(async error=>{
      const timing=await frame.evaluate(()=>({dirty:contentDirty,saving:savingContent,busy:!!savePromise,revision,blocked,saveError}));
      throw new Error(error.message+' '+JSON.stringify({timing,errors}));
    });
  };
  const get=(board,id)=>board.nodes.find(n=>n.id===id);
  await node('portrait').locator('.edit-scroll img').first().evaluate(img=>img.decode());
  assert(await frame.evaluate(()=>persist()));
  const routes=await frame.evaluate(()=>{
    const sides={p:{x:0,y:0},q:{x:160,y:40},from:'right',to:'left'};
    const strokes=(boxes,prior)=>connectorWire(sides,boxes,'a','b','',[],prior).path;
    const block={id:'middle',x:68,y:12,w:26,h:16,inkHeight:16};
    const path=document.createElementNS('http://www.w3.org/2000/svg','path');
    const across={p:{x:398,y:284},q:{x:745,y:359},from:'right',to:'left'};
    const obstacle={id:'coin',x:455,y:180,w:184,h:148,inkHeight:148};
    path.setAttribute('d',connectorWire(across,[obstacle],'steps','bell','',[],[]).path);
    return {
     detourLength:path.getTotalLength(),clear:strokes([],[]),
     blocked:strokes([block],[]),
     occupied:strokes([],[[{x:80,y:12},{x:80,y:28}]])
    };
  });
  assert(routes.detourLength<390,'one local detour is shorter than a full rectangular route');
  assert.equal(routes.clear,'M 0 0 L 160 40','a clear diagonal has no bends');
  assert.notEqual(routes.blocked,routes.clear,'an intervening card requires a detour');
  assert.notEqual(routes.occupied,routes.clear,'take the short detour around an existing crossing');
  const baseline=await state();
  assert.deepEqual(baseline.edges,sample.edges,'opening an old board must not materialise extra authored edges');
  const stored=await(await fetch(base+'/api/boards/connections')).json();
  assert.deepEqual(stored.edges,sample.edges);

  const entering=await link('reference','top','opening','bottom');
  const reserved=await state(),oldPart=get(baseline,'opening'),material=get(baseline,'reference');
  assert(get(reserved,'opening').w>=oldPart.w+material.w,'a direct reference reserves the width of its card');
  assert.deepEqual(get(reserved,'reference'),material,'the linked material remains exactly where it was');
  assert(get(reserved,'middle').x>get(baseline,'middle').x,'the next Part yields');
  await page.keyboard.press('Control+z');
  assert.equal(get(await state(),'opening').w,oldPart.w);
  await page.keyboard.press('Control+Shift+z');
  assert.equal(get(await state(),'opening').w,get(reserved,'opening').w);
  console.log('Referenced card width '+material.w+', Part '+oldPart.w+' -> '+get(reserved,'opening').w+'; undo/redo restored each span.');
  await rename(normal(entering),'先听见风');
  const leaving=await link('opening','bottom','reference','right');
  assert.equal(get(await state(),'opening').w,get(reserved,'opening').w,'a second relation to that card takes no additional width');
  await rename(normal(leaving),'回到街声');
  assert.equal(get(await state(),'reference').storyParent??null,null);

  const owner=await node('opening').boundingBox(),source=await mid(node('opening').locator('.port.bottom'));
  await page.mouse.move(...source);
  await page.mouse.down();
  await page.mouse.move(owner.x+owner.width*.5,owner.y+owner.height+30,{steps:12});
  await page.mouse.up();
  const expected=baseline.nodes.length+1;
  await frame.waitForFunction(count=>board.nodes.length===count,expected);
  await page.keyboard.press('Escape');
  const withCard=await state(),card=withCard.nodes.at(-1).id;
  assert.equal(get(withCard,card).storyParent,'opening');
  assert.equal(withCard.edges.length,baseline.edges.length+2,'an owned card does not add an independent hand-drawn reference');
  const caption='吹起纸角';
  await rename(owned(card),caption);
  const crossCard=await link('reference','bottom',card,'right');
  await save();
  frame=await open();
  await frame.locator('.story-hub').first().waitFor({state:'visible'});
  const loaded=await state();
  const savedBranch=loaded.edges.find(e=>e.label===caption);
  assert.deepEqual([savedBranch.from,savedBranch.to],['opening',card]);
  assert.equal(loaded.edges.find(e=>e.id===entering).label,'先听见风');
  assert.equal(loaded.edges.find(e=>e.id===leaving).label,'回到街声');
  for(const name of [caption,'先听见风','回到街声']){
    assert.equal(await frame.locator('svg text').filter({hasText:name}).count(),1);
  }
  await frame.locator('#fit').click();
  const detach=async()=>{
    const b=await node(card).boundingBox(),area=await frame.locator('#canvas').boundingBox();
    await page.mouse.move(b.x+4,b.y+5);
    await page.mouse.down();
    await page.mouse.move(area.x+34,area.y+area.height-80,{steps:16});
    assert.equal(await frame.evaluate(()=>gesture?.type),'story');
    assert.equal(await frame.evaluate(()=>gesture.drop?.parentId??null),null);
    assert.equal(await normal(savedBranch.id).count(),0,'the old ownership wire leaves with the preview');
  };
  await detach();
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.deepEqual(await state(),loaded);
  await detach();
  await page.mouse.up();
  const detached=await state();
  assert.equal(get(detached,card).storyParent??null,null);
  assert.deepEqual(detached.edges,loaded.edges.filter(edge=>edge.id!==savedBranch.id));
  assert.equal(detached.edges.find(edge=>edge.id===crossCard).to,card);
  assert.equal(await normal(savedBranch.id).count(),0);
  assert.equal(await owned(card).count(),0);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await state(),loaded);
  assert.equal(await normal(savedBranch.id).count(),1);
  const paper=await node(card).boundingBox(),newOwner=await node('ending').boundingBox();
  await page.mouse.move(paper.x+4,paper.y+5);
  await page.mouse.down();
  await page.mouse.move(newOwner.x+newOwner.width*.38,newOwner.y+newOwner.height*.45,{steps:17});
  assert.equal(await frame.evaluate(()=>gesture.drop?.parentId),'ending');
  await page.mouse.up();
  const adopted=await state();
  assert.equal(get(adopted,card).storyParent,'ending');
  assert.deepEqual(adopted.edges,detached.edges);
  assert.equal(await frame.locator('[data-story-owner=ending] .story-branch[data-story-card="'+card+'"]').count(),1);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await state(),loaded);

  await page.mouse.click(...await pickup(normal(savedBranch.id)));
  assert(await selectedAction(frame).isVisible());
  await page.keyboard.press('Delete');
  const afterDelete=await state();
  assert.equal(get(afterDelete,card).storyParent,'opening');
  assert.equal(await owned(card).count(),0);
  assert.equal(await normal(savedBranch.id).count(),0);
  assert.equal(await frame.locator('svg text').filter({hasText:caption}).count(),0);
  assert.deepEqual(afterDelete.edges,loaded.edges.filter(edge=>edge.id!==savedBranch.id));
  const initialReference=get(afterDelete,'reference');
  await frame.locator('#fit').click();
  const start=await mid(node('opening').locator('h3'),.42);
  const end=await node('ending').boundingBox(),before=await node(card).boundingBox();
  const pathBefore=await normal(leaving).getAttribute('d');
  await page.mouse.move(...start);
  await page.mouse.down();
  await page.mouse.move(end.x+end.width*.96,end.y+12,{steps:16});
  assert(await frame.locator('.story-insert-guide').isVisible());
  assert((await node(card).boundingBox()).x!==before.x,'the card follows its Part even when its branch was deleted');
  assert.notEqual(await normal(leaving).getAttribute('d'),pathBefore);
  await page.mouse.up();
  const moved=await state();
  assert.equal(get(moved,'opening').storyOrder,2);
  assert.equal(get(moved,card).storyParent,'opening');
  assert.deepEqual(get(moved,'reference'),initialReference,'a linked free note stays where it was');
  assert.deepEqual(moved.edges,afterDelete.edges);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await state(),afterDelete);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await state(),loaded);
  assert.equal(await normal(savedBranch.id).count(),1);
  assert.equal(await frame.locator('svg text').filter({hasText:caption}).count(),1);
  assert.deepEqual(errors,[]);
  console.log('Verified both note/socket directions, line hit testing and naming, reopening, detach and undo, branch deletion without changing ownership, and group movement.');
}

async function exerciseKinds(browser,base,sample){
  const page=await browser.newPage({viewport:{width:1320,height:840},reducedMotion:'reduce'});
  const baseNode={x:0,y:250,w:148,h:100,title:'素材',color:'#f7f1df'};
  const nodes=[
    {...baseNode,id:'part',type:'frame',storyRole:'part',title:'镜头',y:0},
    {...baseNode,id:'note',type:'note',body:'进门后抬手'},
    {...baseNode,id:'image',type:'image',x:186,image:sample.nodes.find(node=>node.type==='image').image},
    {...baseNode,id:'table',type:'table',x:372,columns:['镜号'],rows:[['01']]},
    {...baseNode,id:'folder',type:'frame',x:558,storyRole:'folder'},
    {...baseNode,id:'shape',type:'note',x:744,canvasObject:{kind:'rect',fill:'none',weight:2,
      strokeMode:'uniform',points:[[0,0],[100,100]]}},
  ];
  const fixture=await fetch(base+'/api/boards/kinds',{method:'PUT',
    headers:{'Content-Type':'application/json','If-Match':'new'},
    body:JSON.stringify({...sample,name:'节点接头',nodes,edges:[],storyOrigin:{x:0,y:0}})});
  assert.equal(fixture.status,200);
  await page.goto(base+'/?board=kinds');
  await page.waitForFunction(()=>pane(current())?.state()?.boardId==='kinds'&&!pane(current()).state().loading);
  const frame=await(await(await page.evaluateHandle(()=>frames.get(current().id))).asElement()).contentFrame();
  await frame.locator('#fit').click();
  assert(await frame.locator('[data-id=shape].drawing-outline').count());
  for(const {id} of nodes.slice(1)){
    const source=await frame.locator('[data-id=part] > .port.bottom').boundingBox();
    const target=await frame.locator('#nodes > [data-id="'+id+'"]').boundingBox();
    assert(source&&target);
    await page.mouse.move(source.x+source.width/2,source.y+source.height/2);
    await page.mouse.down();
    await page.mouse.move(target.x+target.width/2,target.y+1,{steps:15});
    const port=frame.locator('[data-id="'+id+'"] > .port.top.connector-snap');
    assert.equal(await port.count(),1,'top port snapped for '+id);
    assert(await port.isVisible(),'active target port is visible for '+id);
    await page.mouse.up();
    assert.deepEqual(await frame.evaluate(()=>[board.edges.at(-1)?.from,board.edges.at(-1)?.to]),['part',id]);
  }
  assert.equal(await frame.evaluate(()=>board.nodes.length),nodes.length);
  assert.equal(await frame.evaluate(()=>board.edges.length),nodes.length-1);
  await page.close();
  console.log('Verified one Part outlet gesture across note, image, table, folder and outline, including visible snap ports.');
}


async function exerciseOutletGeometry(browser,base){
  const part=(id,x,order)=>({id,type:'frame',storyRole:'part',title:id,x,y:0,w:200,h:42,storyOrder:order});
  const note=(id,x,y,parent)=>({id,title:id,type:'note',body:'',x,y,w:210,h:110,storyParent:parent});
  const data={name:'接头与手动引用',format:'creative-board',version:1,view:{x:100,y:100,z:1},storyOrigin:{x:0,y:0},
    nodes:[part('first',0,0),part('next',240,1),note('owned',0,95,'first'),note('second',240,95,'first'),note('loose',240,315,null),
      {id:'old-group',title:'旧分组',type:'frame',x:920,y:20,w:300,h:250},note('old-note',950,80,null)],edges:[]};
  assert.equal((await fetch(base+'/api/boards/outlet-geometry',{method:'PUT',headers:{'If-Match':'new','Content-Type':'application/json'},body:JSON.stringify(data)})).status,200);
  const page=await browser.newPage({viewport:{width:1360,height:900}});
  await page.goto(base+'/?board=outlet-geometry');
  await page.waitForFunction(()=>pane(current())?.state()?.boardId==='outlet-geometry'&&!pane(current()).state().loading);
  const frame=await(await page.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
  const node=id=>frame.locator('#nodes > [data-id="'+id+'"]');
  const at=async(loc,x=.5,y=.5)=>{const b=await loc.boundingBox();return [b.x+b.width*x,b.y+b.height*y]};
  const drag=async(from,to)=>{await page.mouse.move(...from);await page.mouse.down();await page.mouse.move(...to,{steps:12})};
  const socketError=()=>frame.evaluate(()=>{
    const stem=document.querySelector('[data-story-owner=first] .story-stem'),box=document.querySelector('#nodes>[data-id=first]').getBoundingClientRect();
    const p=stem.getPointAtLength(0).matrixTransform(stem.getScreenCTM());
    return Math.hypot(p.x-box.x-box.width/2,p.y-box.bottom);
  });
  await node('loose').click({position:{x:6,y:8}});
  const snapshot=()=>frame.evaluate(()=>clone({nodes:board.nodes,edges:board.edges,origin:board.storyOrigin}));
  const original=await snapshot(),ownedStart=await at(node('owned'));
  const start=await at(node('first').locator('h3'));
  await page.keyboard.down('Shift');await drag(start,[start[0]+70,start[1]-30]);await page.keyboard.up('Shift');
  const gap=await socketError();
  assert(gap<1,'During the mixed selection drag the socket is '+gap.toFixed(1)+' px away from its Part');
  await page.keyboard.press('Escape');await page.mouse.up();assert((await socketError())<1);
  assert.deepEqual(await snapshot(),original,'Escape restores the complete selection placement');
  await drag(start,[start[0]+120,start[1]+165]);
  const moved=await at(node('owned'));
  assert(Math.abs(moved[0]-ownedStart[0]-120)<1&&Math.abs(moved[1]-ownedStart[1]-165)<1);
  assert.deepEqual(await snapshot(),original,'the drag only projects positions');
  await page.mouse.up();
  assert((await socketError())<1);
  assert.deepEqual(await at(node('owned')),moved,'committing does not shift the owned card');
  await page.keyboard.press('Control+z');assert.deepEqual(await snapshot(),original);
  const owned=node('owned'),end=await at(owned.locator('.port.top'));
  await drag(await at(node('next').locator('.port.bottom')),end);await page.mouse.up();
  const terminals=await frame.evaluate(()=>{
    const line=document.querySelector('#edgePaths .connector-line'),branch=document.querySelector('.story-branch[data-story-card=owned]');
    const tail=p=>p.getPointAtLength(p.getTotalLength());
    return Math.abs(tail(line).x-tail(branch).x);
  });
  assert(terminals>=10,'reference and ownership land '+terminals+' px apart');
  const nearBus=await frame.evaluate(()=>{
    const path=document.querySelector('#edgePaths .connector-line');
    const trunk=document.querySelector('[data-story-owner=first] .story-trunk');
    const end=trunk.getPointAtLength(trunk.getTotalLength()),bounds=trunk.getBBox();
    let run=0,longest=0;
    for(let d=0;d<path.getTotalLength();d+=2){
      const p=path.getPointAtLength(d);
      run=Math.abs(p.y-end.y)<6&&p.x>=bounds.x&&p.x<=bounds.x+bounds.width?run+2:0;
      longest=Math.max(longest,run);
    }
    return longest;
  });
  assert(nearBus<20,'manual wire shadows the ownership rail for '+nearBus+' px');
  await drag(await at(node('first').locator('.port.bottom')),end);await page.mouse.up();
  const ids=await frame.evaluate(()=>board.edges.map(e=>e.id));assert.equal(ids.length,2);
  const card=await at(owned,.1,.12);
  await drag(card,[card[0]+80,card[1]+230]);await page.mouse.up();
  const after=await frame.evaluate(()=>({parent:board.nodes.find(n=>n.id==='owned').storyParent,edges:board.edges.map(e=>e.id)}));
  assert(!after.parent);assert.deepEqual(after.edges,ids,'moving out only removes the ownership branch');
  const properties=()=>frame.evaluate(()=>{
    const {x,y,storyParent,storyOrder,...card}=board.nodes.find(n=>n.id==='owned');
    return card;
  });
  const originalProperties=await properties();
  await drag(await at(owned,.1,.12),await at(node('first').locator('h3')));await page.mouse.up();
  assert.equal(await frame.evaluate(()=>board.nodes.find(n=>n.id==='owned').storyParent),'first');
  assert.deepEqual(await properties(),originalProperties,'placing a card preserves its content, style and size mode');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.equal(await frame.evaluate(()=>board.nodes.find(n=>n.id==='owned').storyParent),'first');
  assert(await frame.evaluate(()=>whiteboardPane.flush()));
  await page.reload();await page.waitForFunction(()=>pane(current())?.state()?.boardId==='outlet-geometry'&&!pane(current()).state().loading);
  const reopened=await(await page.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
  assert.deepEqual(await reopened.evaluate(()=>board.edges.map(e=>e.id)),ids);
  const existing=await reopened.evaluate(()=>clone(board.nodes));
  await reopened.locator('#nodes>[data-id=loose]').click({position:{x:8,y:10}});
  await reopened.locator('#nodes>[data-id=first] h3').click({modifiers:['Shift']});
  const groupButton=reopened.locator('[data-selection-group]');
  if(await groupButton.isVisible())await groupButton.click();
  else{
    await reopened.locator('#selectionMore').click();
    await reopened.getByText('组成一组',{exact:true}).click();
  }
  await reopened.locator('#nameInput').fill('窗边的一组镜头');
  await reopened.getByRole('button',{name:'确定',exact:true}).click();
  const grouped=await reopened.evaluate(()=>clone(board.nodes));
  const owner=grouped.find(n=>n.title==='窗边的一组镜头');
  assert.equal(owner.storyRole,'part');
  for(const id of ['first','loose'])assert.equal(grouped.find(n=>n.id===id).storyParent,owner.id);
  assert.equal(grouped.find(n=>n.id==='owned').storyParent,'first');
  assert.deepEqual(await reopened.evaluate(()=>board.edges.map(e=>e.id)),ids);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await reopened.evaluate(()=>board.nodes),existing);
  await reopened.locator('#fit').click();
  await reopened.locator('#nodes>[data-id=old-group] h3').click();
  await reopened.getByText('创作节点',{exact:true}).click();
  await reopened.getByRole('button',{name:'转为 Part'}).click();
  assert.equal(await reopened.evaluate(()=>board.nodes.find(n=>n.id==='old-note').storyParent),'old-group');
  await page.keyboard.press('Control+z');
  assert.deepEqual(await reopened.evaluate(()=>board.nodes),existing);
  await page.close();
  console.log('Verified live socket alignment, separate card landings, manual links after detachment, undo and reload.');
}

async function exerciseSharedReference(browser,base){
  const part=(id,storyOrder)=>({id,type:'frame',storyRole:'part',title:id,storyOrder,x:0,y:0,w:160,h:42});
  const card=(id,x,y,w,h,storyParent)=>({id,type:'note',title:id,body:'',sizeMode:'manual',x,y,w,h,storyParent});
  const links=['opening','ending'].map(from=>({id:'link-'+from,from,to:'sound',fromSide:'bottom',toSide:'top',portsExplicit:true}));
  const nodes=[part('opening',0),part('ending',1),card('still',0,0,160,100,'opening'),
    card('portrait',0,0,140,350,'opening'),card('sound',630,350,112,100),card('lamp',830,65,115,95)];
  const data={name:'共用现场声',format:'creative-board',version:1,view:{x:35,y:85,z:.85},storyOrigin:{x:0,y:0},nodes,edges:links};
  const saved=await fetch(base+'/api/boards/shared-room',{method:'PUT',headers:{'If-Match':'new','Content-Type':'application/json'},body:JSON.stringify(data)});
  assert.equal(saved.status,200);
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.goto(base+'/?board=shared-room');
  await page.waitForFunction(()=>pane(current())?.state()?.boardId==='shared-room'&&!pane(current()).state().loading);
  const frame=await(await page.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
  await checkGutterRoutes(frame);
  const node=id=>frame.locator('#nodes>[data-id="'+id+'"]');
  const state=()=>frame.evaluate(()=>clone({nodes:board.nodes,edges:board.edges}));
  const original=await state(),short=await node('still').boundingBox(),sound=await node('sound').boundingBox();
  const wire=frame.locator('[data-edge=link-opening] .connector-line');
  await node('opening').locator('h3').hover();
  const focused=await frame.locator('.story-material-in-focus').evaluateAll(cards=>cards.map(el=>el.dataset.id).sort());
  assert.deepEqual(focused,['portrait','still'],'hover traces only this segment’s attached material');
  assert.deepEqual(await state(),original);
  const originalPath=await wire.getAttribute('d');
  const otherWire=frame.locator('[data-edge=link-ending] .connector-line');
  const previous=await otherWire.getAttribute('d'),offset=await(await frame.frameElement()).boundingBox();
  const midpoint=await otherWire.evaluate(path=>{
    const point=path.getPointAtLength(path.getTotalLength()/2).matrixTransform(path.getScreenCTM());
    return [point.x,point.y];
  });
  const lamp=await node('lamp').boundingBox();
  await page.mouse.move(lamp.x+10,lamp.y+12);await page.mouse.down();
  await page.mouse.move(offset.x+midpoint[0]-lamp.width/2+10,offset.y+midpoint[1]-lamp.height/2+12,{steps:14});
  assert.notEqual(await otherWire.getAttribute('d'),previous);
  assert(await otherWire.evaluate(path=>{
    const box=document.querySelector('#nodes>[data-id=lamp]').getBoundingClientRect();
    for(let d=0;d<=path.getTotalLength();d+=2){
      const pt=path.getPointAtLength(d).matrixTransform(path.getScreenCTM());
      if(pt.x>box.left&&pt.x<box.right&&pt.y>box.top&&pt.y<box.bottom)return false;
    }
    return true;
  }),'the held obstacle stays clear along the actual painted stroke');
  await page.keyboard.press('Escape');await page.mouse.up();
  assert.equal(await otherWire.getAttribute('d'),previous);
  const to=[short.x+18,short.y+short.height+35];
  await page.mouse.move(sound.x+10,sound.y+12);await page.mouse.down();await page.mouse.move(...to,{steps:14});
  assert.notEqual(await wire.getAttribute('d'),originalPath,'both ends track the current preview');
  assert.match(await frame.locator('.story-drop-status').textContent(),/自由摆放/);
  assert.deepEqual(await state(),original);
  await page.mouse.up();
  const moved=await state();
  assert.deepEqual(moved.edges,original.edges);
  for(const id of ['opening','ending'])
    assert.equal(moved.nodes.find(n=>n.id===id).w,original.nodes.find(n=>n.id===id).w);
  assert(!moved.nodes.find(n=>n.id==='sound').storyParent);
  await page.keyboard.press('Control+z');assert.deepEqual(await state(),original);
  await page.mouse.move(sound.x+10,sound.y+12);await page.mouse.down();
  await page.mouse.move(sound.x+165,sound.y-130,{steps:8});await page.mouse.up();
  assert.deepEqual((await state()).nodes.filter(n=>n.storyRole),original.nodes.filter(n=>n.storyRole));
  assert.deepEqual((await state()).edges,original.edges);
  await page.close();
  console.log('A shared reference remains free in a ragged card row and at a distance; live path, widths, endpoints and undo verified.');
}

// Explicit side ports must turn inside a 12px card gutter, even if the
// target is across the row. Exercise each orientation with a tall bystander.
async function checkGutterRoutes(page){
  const results=await page.evaluate(()=>{
    const box=(id,x,y,w,h)=>({id,x,y,w,h,inkHeight:h});
    const boxes=[box('source',0,0,150,100),box('neighbour',162,0,160,116),box('target',362,-35,180,100),
      box('portrait',554,-35,90,340)];
    const results=[];
    for(const vertical of [false,true])for(const reverse of [false,true]){
      const scene=vertical?boxes.map(b=>box(b.id,b.y,b.x,b.h,b.w)):boxes;
      const ends=vertical?{p:{x:50,y:150},q:{x:15,y:362},from:'bottom',to:'top'}:
        {p:{x:150,y:50},q:{x:362,y:15},from:'right',to:'left'};
      const sides=reverse?{p:ends.q,q:ends.p,from:ends.to,to:ends.from}:ends;
      const route=connectorWire(sides,scene,reverse?'target':'source',reverse?'source':'target','回到门口',[],[]);
      const line=document.createElementNS('http://www.w3.org/2000/svg','path');
      line.setAttribute('d',route.path);
      const neighbour=scene[1],length=line.getTotalLength();
      let clear=true;
      for(let d=0;d<=length;d++){
        const pt=line.getPointAtLength(d);
        if(pt.x>neighbour.x&&pt.x<neighbour.x+neighbour.w&&pt.y>neighbour.y&&pt.y<neighbour.y+neighbour.h)clear=false;
      }
      results.push({clear,length});
    }
    // Source socket inside the target. The path must emerge above its
    // top edge and pass outside a side before arriving at the bottom.
    const clip={...box('clip',0,0,210,42),part:true},card=box('card',5,40,175,100);
    const p={x:105,y:58},q={x:92.5,y:140};
    for(const reversed of [false,true]){
      const sides={p:reversed?q:p,q:reversed?p:q,from:'bottom',to:'bottom'};
      const line=document.createElementNS('http://www.w3.org/2000/svg','path');
      line.setAttribute('d',connectorWire(sides,[clip,card],reversed?'card':'clip',reversed?'clip':'card','',[],[]).path);
      const points=Array.from({length:101},(_,i)=>line.getPointAtLength(line.getTotalLength()*i/100));
      if(reversed)points.reverse();
      const clear=points.some(pt=>pt.y<card.y)&&points.some(pt=>pt.y>65&&pt.y<110&&(pt.x<card.x||pt.x>card.x+card.w));
      results.push({clear:clear&&Math.hypot(points[0].x-p.x,points[0].y-p.y)<.01&&Math.hypot(points.at(-1).x-q.x,points.at(-1).y-q.y)<.01,
        length:line.getTotalLength(),limit:2*(card.w+card.h)});
    }
    return results;
  });
  for(const route of results){assert(route.clear,'the painted wire crossed the adjacent card');assert(route.length<(route.limit??400),'the route took a board-wide detour')}
}
async function checkLooseMaterial(browser,base){
  const part=(id,storyOrder)=>({id,title:id,type:'frame',storyRole:'part',storyOrder,x:0,y:0,w:160,h:42});
  const note=(id,x,y,w,h)=>({id,title:id,type:'note',sizeMode:'manual',x,y,w,h});
  const data={format:'creative-board',version:1,name:'窄段落外的参考',view:{x:65,y:70,z:1},storyOrigin:{x:0,y:0},
    nodes:[part('clip',0),{...note('owned',0,0,200,96),storyParent:'clip'},note('loose',160,265,140,80)],
    edges:[{id:'ref',from:'loose',to:'owned',fromSide:'top',toSide:'bottom',portsExplicit:true}]};
  const saved=await fetch(base+'/api/boards/loose-material',{method:'PUT',headers:{'If-Match':'new','Content-Type':'application/json'},body:JSON.stringify(data)});
  assert(saved.ok);
  const page=await browser.newPage({viewport:{width:1280,height:850}});
  await page.goto(base+'/?board=loose-material');
  await page.waitForFunction(()=>pane(current())?.state()?.boardId==='loose-material'&&!pane(current()).state().loading);
  const frame=await(await page.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
  const box=id=>frame.locator('#nodes>[data-id="'+id+'"]').boundingBox();
  const initial=await box('clip'),owned=await box('owned'),loose=await box('loose');
  assert.equal(Math.round(initial.x+initial.width-loose.x-loose.width),10);
  const x=loose.x+12,y=loose.y+14;
  await page.mouse.move(x,y);
  assert.equal(await frame.locator('.story-inspected-owner').getAttribute('data-id'),'clip');
  assert.equal(await frame.locator('.story-material-in-focus').getAttribute('data-id'),'owned');
  assert(await frame.locator('[data-edge="ref"]').evaluate(e=>e.classList.contains('story-line-related')));
  for(const cancel of [true,false]){
    await page.mouse.move(x,y);await page.mouse.down();
    for(const dx of [12,28]){
      await page.mouse.move(x+dx,y,{steps:5});
      const preview=await box('clip');
      assert(Math.abs(preview.width-initial.width-dx)<1,'the right edge tracks the free note on each move');
      assert.deepEqual(await box('owned'),owned);
    }
    if(cancel)await page.keyboard.press('Escape');
    await page.mouse.up();
    if(!cancel){
      assert.equal(await frame.evaluate(()=>board.nodes.find(n=>n.id==='loose').storyParent??null),null);
      assert.deepEqual(await frame.evaluate(()=>board.edges),data.edges);
      await page.keyboard.press('Control+z');
    }
    assert.deepEqual(await box('clip'),initial);assert.deepEqual(await box('loose'),loose);
  }
  const left=await frame.evaluate(()=>{
    const nodes=board.nodes.map(n=>n.id==='loose'?{...n,x:-28}:n);
    const layout=whiteboardStoryLayout.layout(nodes,board.storyOrigin,()=>0,board.edges);
    return [layout.boxes.get('clip').x,layout.boxes.get('owned').x];
  });
  assert.deepEqual(left,[-38,10],'a left overhang extends the heading without displacing the material');
  const spans=await frame.evaluate(()=>{
    const root=board.nodes.find(n=>n.id==='clip');
    const nodes=[...board.nodes.map(n=>n.id==='owned'?{...n,storyParent:'detail'}:n),
      {...root,id:'scene',storyParent:'clip'},{...root,id:'detail',storyParent:'scene'}];
    const widths=edges=>{
      const {boxes}=whiteboardStoryLayout.layout(nodes,board.storyOrigin,()=>0,edges);
      return ['detail','scene','clip'].map(id=>boxes.get(id).w);
    };
    return [widths([]),widths(board.edges)];
  });
  const growth=spans[1].map((width,i)=>width-spans[0][i]);
  assert(growth[0]>0&&growth.every(amount=>amount===growth[0]),'material references expand child, parent and grandparent');
  await page.close();

  const neighbours={...data,nodes:[...data.nodes,part('next',1)]};
  const seeded=await fetch(base+'/api/boards/reference-between-parts',{method:'PUT',
    headers:{'If-Match':'new','Content-Type':'application/json'},body:JSON.stringify(neighbours)});
  assert(seeded.ok);
  const other=await browser.newPage({viewport:{width:1280,height:850}});
  await other.goto(base+'/?board=reference-between-parts');
  await other.waitForFunction(()=>pane(current())?.state()?.boardId==='reference-between-parts'&&!pane(current()).state().loading);
  const canvas=await(await other.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
  const bounds=id=>canvas.locator('#nodes>[data-id="'+id+'"]').boundingBox();
  const card=await bounds('loose'),start=await bounds('clip');
  let previous=start;
  await other.mouse.move(card.x+12,card.y+14);await other.mouse.down();
  for(let dx=6;dx<=120;dx+=6){
    await other.mouse.move(card.x+12+dx,card.y+14);
    const clip=await bounds('clip'),next=await bounds('next');
    assert(Math.abs(clip.width-previous.width)<=6.1,'one pointer step cannot collapse an entire clip');
    assert(Math.abs(next.x-clip.x-clip.width-26)<1,'neighbour retains its gutter at every step');
    previous=clip;
  }
  assert(previous.width<start.width);
  assert(Math.abs((await bounds('loose')).x-card.x-120)<1);
  await other.mouse.up();
  assert.deepEqual(await bounds('clip'),previous);
  assert.deepEqual(await canvas.evaluate(()=>board.edges),neighbours.edges);
  await other.keyboard.press('Control+z');
  assert.deepEqual(await bounds('clip'),start);
  assert.deepEqual(await bounds('loose'),card);
  await other.close();
}
async function run(){
  const root=path.resolve(__dirname,'..'),temp=await fs.mkdtemp(path.join(os.tmpdir(),'wb-socket-trial-'));
  const port=await require('./browser-port.cjs')(),base='http://127.0.0.1:'+port;
  const server=spawn(process.env.PYTHON||'python',['server.py'],{cwd:root,windowsHide:true,
    env:{...process.env,CREATIVE_BOARD_PORT:String(port),CREATIVE_BOARD_DATA_DIR:temp}});
  let browser;
  try{
    for(let i=0;;i++){
      try{if((await fetch(base+'/api/health')).ok)break;}catch{}
      assert(i<80,'the isolated server did not start');
      await new Promise(r=>setTimeout(r,100));
    }
    const sample=JSON.parse(await fs.readFile(path.join(root,'examples/wind-story.json'),'utf8'));
    const response=await fetch(base+'/api/boards/connections',{method:'PUT',headers:{'Content-Type':'application/json','If-Match':'new'},body:JSON.stringify(sample)});
    assert.equal(response.status,200);
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
    await checkLooseMaterial(browser,base);
    await exerciseSharedReference(browser,base);
    await exerciseOutletGeometry(browser,base);
    await exercise(browser,base,sample);
    await exerciseKinds(browser,base,sample);
  }finally{
    if(browser)await browser.close();
    if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r));}
    if(path.dirname(await fs.realpath(temp))===await fs.realpath(os.tmpdir()))await fs.rm(temp,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
