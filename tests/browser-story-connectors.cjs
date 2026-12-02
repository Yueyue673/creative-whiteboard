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
  const baseline=await state();
  assert.deepEqual(baseline.edges,sample.edges,'opening an old board must not materialise extra authored edges');
  const stored=await(await fetch(base+'/api/boards/connections')).json();
  assert.deepEqual(stored.edges,sample.edges);

  const entering=await link('reference','top','opening','bottom');
  await rename(normal(entering),'先听见风');
  const leaving=await link('opening','bottom','reference','right');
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
    await exercise(browser,base,sample);
    await exerciseKinds(browser,base,sample);
  }finally{
    if(browser)await browser.close();
    if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r));}
    if(path.dirname(await fs.realpath(temp))===await fs.realpath(os.tmpdir()))await fs.rm(temp,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1;});
