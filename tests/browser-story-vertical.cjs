const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {chromium} = require('playwright');

async function exercise(page, base) {
  await page.goto(base+'/?board=keys');
  await page.waitForFunction(()=>pane(current())?.state()?.boardId==='keys'&&!pane(current()).state().loading);
  const frame=await (await (await page.evaluateHandle(()=>frames.get(current().id))).asElement()).contentFrame();
  const node=id=>frame.locator('#nodes > [data-id="'+id+'"]');
  const state=()=>frame.evaluate(()=>clone({nodes:board.nodes,edges:board.edges}));
  const find=(s,id)=>s.nodes.find(n=>n.id===id);
  const bottom=n=>n.y+n.h;
  const box=async id=>{const result=await node(id).boundingBox();assert(result);return result};
  const head=async(id,fraction=.5,height=14)=>{
    const b=await box(id);
    return [b.x+b.width*fraction,b.y+height];
  };
  const move=point=>page.mouse.move(...point,{steps:12});
  const start=async id=>{await move(await head(id,.3));await page.mouse.down()};
  const label=frame.locator('.story-drop-status');
  const guide=frame.locator('.story-insert-guide');
  const undo=()=>page.keyboard.press('Control+z');
  const fit=()=>frame.locator('#fit').click();
  const partEdit=node('opening').getByRole('button',{name:'编辑段落',exact:true});
  const stem=node('opening').locator('.story-stem-grip');
  await partEdit.focus();
  await page.keyboard.press('Tab');
  assert(await stem.evaluate(el=>el===document.activeElement),'the outlet adjustment follows Part edit in keyboard order after opening a board');
  const originalLength=await frame.evaluate(()=>board.nodes.find(n=>n.id==='opening').storyStemLength);
  await page.keyboard.press('ArrowDown');
  assert((await frame.evaluate(()=>board.nodes.find(n=>n.id==='opening').storyStemLength))>(originalLength??0));
  await undo();
  assert.equal(await frame.evaluate(()=>board.nodes.find(n=>n.id==='opening').storyStemLength),originalLength);
  await node('portrait').locator('img').first().evaluate(img=>img.decode());
  await fit();
  const initial=await state();
  const parent=find(initial,'middle'),first=find(initial,'first'),second=find(initial,'second');
  const light=find(initial,'light'),pause=find(initial,'pause');
  assert(first.x===second.x&&first.x>parent.x,'children share an inset');
  assert(first.y>parent.y&&bottom(first)<light.y&&bottom(light)<second.y&&bottom(second)<pause.y);
  assert(bottom(pause)<bottom(parent),'the parent encloses both child card banks');
  assert.equal(find(initial,'opening').y,find(initial,'ending').y);

  // A child can move after another child without becoming its descendant.
  await start('first');
  const secondView=await box('second');
  await move([secondView.x+secondView.width*.14,secondView.y+secondView.height*.8]);
  assert(await guide.isVisible(),JSON.stringify(await frame.evaluate(()=>({point:gesture?.point,drop:gesture?.drop,status:document.querySelector('.story-drop-status').textContent}))));
  const order=await frame.evaluate(()=>({drop:gesture?.drop,point:gesture?.point,boxes:[...gesture.base.extentByPart]}));
  const line=await guide.boundingBox();
  assert(line.width>line.height,'vertical reordering shows a horizontal drop marker');
  await page.mouse.up();
  let s=await state();
  assert.equal(find(s,'first').storyParent,'middle');
  assert(find(s,'first').y>bottom(find(s,'pause')),JSON.stringify(order));
  assert.equal(find(s,'light').storyParent,'first');
  await undo();
  assert.deepEqual((await state()).nodes,initial.nodes);

  await start('first');
  await move(await head('second',.5,14));
  const sibling=await box('second');
  await move([sibling.x+sibling.width*.5,sibling.y+sibling.height*.86]);
  assert.equal(await frame.evaluate(()=>gesture.drop.parentId),'second','drop inside an existing sibling');
  await page.mouse.up();
  assert.equal(find(await state(),'first').storyParent,'second');
  await undo();
  assert.deepEqual((await state()).nodes,initial.nodes);

  // Holding an insertion point must not silently turn a reorder into a reparent.
  async function enterPocket(id){
    await move(await head(id));
    await move(await head(id));
    assert(await guide.isVisible());
    await page.waitForTimeout(650);
    assert(await guide.isVisible());
    const cue=frame.locator('.story-nest-slot[data-story-target="'+id+'"]');
    const r=await cue.boundingBox();
    assert(r);
    await move([r.x+r.width/2,r.y+r.height/2]);
  }

  // Put an existing top-level Part into a Part that already has children.
  await start('opening');
  await enterPocket('middle');
  await label.getByText('放入 清点最后一遍',{exact:true}).waitFor({timeout:2200});
  await page.mouse.up();
  s=await state();
  assert.equal(find(s,'opening').storyParent,'middle');
  assert.equal(find(s,'paper').storyParent,'opening');
  assert(bottom(find(s,'paper'))<bottom(find(s,'middle')));
  assert(bottom(find(s,'middle'))>bottom(parent));
  assert.deepEqual(s.edges,initial.edges);
  await fit();
  // Drag the same subtree back to the top-level row.
  await start('opening');
  await move(await head('ending',.90));
  await page.mouse.up();
  s=await state();
  assert.equal(find(s,'opening').storyParent??null,null);
  assert.equal(find(s,'paper').storyParent,'opening');
  assert.deepEqual(s.edges,initial.edges);
  await undo();await undo();

  // Reparent a whole existing stack, including its children and their cards.
  await fit();
  await start('middle');
  await enterPocket('ending');
  await label.getByText('放入 钥匙交出去',{exact:true}).waitFor({timeout:2200});
  await page.mouse.up();
  s=await state();
  assert.equal(find(s,'middle').storyParent,'ending');
  assert.equal(find(s,'second').storyParent,'middle');
  assert.equal(find(s,'pause').storyParent,'second');
  assert(bottom(find(s,'pause'))<bottom(find(s,'ending')));
  assert.deepEqual(s.edges,initial.edges);
  await undo();

  // Actual editing grows the child bank and pushes down the next child.
  await fit();
  await node('light').dblclick({position:{x:21,y:15}});
  await frame.locator('#body').fill('最后两位是 72。留两秒给表盘，手收回以后再切。\n'.repeat(9));
  await frame.waitForFunction(y=>board.nodes.find(n=>n.id==='second').y>y,second.y);
  await page.keyboard.press('Escape');
  s=await state();
  assert(bottom(find(s,'middle'))>bottom(parent));
  assert(bottom(find(s,'light'))<find(s,'second').y);
  assert.deepEqual(s.edges,initial.edges);
  assert(await frame.evaluate(()=>persist()));
  const saved=await(await fetch(base+'/api/boards/keys')).json();
  assert.equal(find(saved,'second').y,find(s,'second').y);
  assert.equal(find(saved,'light').storyParent,'first');
  await undo();
  await fit();
  if(process.env.STORY_VERTICAL_PROOF) await page.screenshot({path:process.env.STORY_VERTICAL_PROOF});
  // Move the last title to the portion of the canvas the script panel will occupy.
  const anchor=node('ending').locator('.story-part-tab');
  const c=await frame.locator('#canvas').boundingBox(),tab=await anchor.boundingBox();
  const dx=c.x+c.width-100-tab.x;
  await page.mouse.move(c.x+60,c.y+c.height-90);
  await page.mouse.down({button:'middle'});
  await page.mouse.move(c.x+60+dx,c.y+c.height-90,{steps:8});
  await page.mouse.up({button:'middle'});
  await anchor.click();
  const beforeScript=await anchor.boundingBox(),zoom=await frame.evaluate(()=>view().z);
  await frame.getByText('创作节点',{exact:true}).click();
  await frame.getByRole('button',{name:'打开剧本',exact:true}).click();
  const reduced=await frame.locator('#canvas').boundingBox();
  await frame.waitForFunction(w=>Math.abs(whiteboardPane.viewport().width-w)<1,reduced.width);
  const shown=await anchor.boundingBox();
  assert(beforeScript.x>reduced.x+reduced.width,'the new panel would cover the selected title');
  assert(shown.x>=reduced.x&&shown.x+shown.width<=reduced.x+reduced.width,JSON.stringify({shown,reduced,beforeScript,selection:await frame.evaluate(()=>[...selected])}));
  assert.equal(await frame.evaluate(()=>view().z),zoom);
  await frame.locator('#storyScriptClose').click();
  assert.equal((await frame.locator('#canvas').boundingBox()).width,c.width);
  await frame.waitForFunction(w=>whiteboardPane.viewport().width===w,c.width);
  const camera=await frame.evaluate(()=>({...view()}));
  await frame.waitForFunction(()=>!dirty&&!savePromise&&$('status').textContent==='自动保存',null,{timeout:5000});
  const savedCamera=async()=>(await (await fetch(base+'/api/boards/keys')).json()).view;
  for(let attempt=0;attempt<40&&(await savedCamera()).x!==camera.x;attempt++)await page.waitForTimeout(100);
  assert.deepEqual(await savedCamera(),camera);
  await page.reload();
  await page.waitForFunction(()=>pane(current())?.state()?.boardId==='keys'&&!pane(current()).state().loading);
  const reopened=await (await (await page.evaluateHandle(()=>frames.get(current().id))).asElement()).contentFrame();
  assert.deepEqual(await reopened.evaluate(()=>view()),camera);
  console.log('Verified stacked card banks, child reordering, moving an existing Part in and out, parent growth, and save.');
}

async function exerciseTree(page,base){
  await page.goto(base+'/?board=tree');
  await page.waitForFunction(()=>pane(current())?.state()?.boardId==='tree'&&!pane(current()).state().loading);
  const frame=await (await (await page.evaluateHandle(()=>frames.get(current().id))).asElement()).contentFrame();
  const node=id=>frame.locator('#nodes > [data-id="'+id+'"]');
  const fit=()=>frame.locator('#fit').click();
  const read=()=>frame.evaluate(()=>{
    const layout=whiteboardStoryLayout.layout(board.nodes,board.storyOrigin,()=>0);
    return {nodes:clone(board.nodes),edges:clone(board.edges),axes:[...layout.childAxes]};
  });
  const find=(s,id)=>s.nodes.find(n=>n.id===id);
  const head=async(id,fraction=.5)=>{
    const rect=await node(id).locator('h3').boundingBox();
    assert(rect);
    return [rect.x+rect.width*fraction,rect.y+rect.height*.5];
  };
  const move=point=>page.mouse.move(...point,{steps:12});
  const undo=()=>page.keyboard.press('Control+z');
  await node('portrait').locator('img').first().evaluate(img=>img.decode());
  await fit();
  const initial=await read();
  assert.equal(new Map(initial.axes).get('middle'),'x');
  assert.equal(new Map(initial.axes).get('first'),'x');
  assert.equal(new Map(initial.axes).get('meter-close'),'x');
  for(const [parent,left,right] of [['middle','first','second'],['first','meter-close','meter-proof'],
    ['meter-close','meter-number','meter-cut']]){
    const a=find(initial,left),b=find(initial,right),outer=find(initial,parent);
    assert.equal(a.y,b.y);
    assert(a.x+a.w<b.x&&b.x+b.w<=outer.x+outer.w&&a.y>outer.y);
    assert.equal(await frame.locator('[data-story-owner="'+parent+'"] .story-hierarchy').count(),0);
  }
  assert.equal(find(initial,'meter-take').storyParent,'meter-number');
  assert(find(initial,'meter-take').y+find(initial,'meter-take').h<find(initial,'first').y+find(initial,'first').h);
  if(process.env.STORY_TREE_PROOF) await page.screenshot({path:process.env.STORY_TREE_PROOF});

  const layers=['meter-number','meter-close','first','middle'];
  const widths=()=>Promise.all(layers.map(id=>node(id).evaluate(el=>el.getBoundingClientRect().width)));
  const priorWidths=await widths(),source=await node('reference').boundingBox();
  const outlet=await node('meter-number').locator('.port.bottom').boundingBox(),zoom=await frame.evaluate(()=>view().z);
  await page.mouse.move(source.x+10,source.y+9);await page.mouse.down();
  await move([outlet.x+outlet.width/2,outlet.y+outlet.height/2+9*zoom]);
  assert.equal(await frame.evaluate(()=>gesture?.drop?.parentId),'meter-number');
  const expanded=await widths();
  layers.forEach((id,i)=>assert(expanded[i]>priorWidths[i]+10,'live expansion at '+id));
  await page.mouse.up();
  assert.equal(find(await read(),'reference').storyParent,'meter-number');
  await undo();assert.deepEqual(await read(),initial);

  await move(await head('meter-number',.4));
  const pathFor=id=>frame.locator('[data-story-owner="'+id+'"] > .story-hierarchy-trail');
  for(const id of ['middle','first','meter-close'])assert(await pathFor(id).isVisible());
  assert.equal(await pathFor('second').count(),0);
  assert(await pathFor('meter-close').getAttribute('d'),'hover reveals the ancestry of the inspected child');
  assert.equal(new Set(await Promise.all(['first','meter-close'].map(id=>
    node(id).evaluate(el=>getComputedStyle(el).getPropertyValue('--folio-stock'))))).size,2);

  const manual=frame.locator('#edgePaths > [data-edge=echo]');
  const owned=frame.locator('.story-branch[data-story-card=meter-take]');
  assert(await manual.locator('.connector-line').evaluate(path=>{
    const title=document.querySelector('#nodes>[data-id=middle]');
    const end=path.getTotalLength(),top=title.getBoundingClientRect().top;
    return path.getPointAtLength(end/2).matrixTransform(path.getScreenCTM()).y<top;
  }),'the cross-group relation clears the intervening Part titles');
  await frame.getByText('创作节点',{exact:true}).click();
  await frame.getByRole('button',{name:'隐藏手动连线',exact:true}).click();
  assert.equal(await manual.isVisible(),false);
  assert.equal(await owned.evaluate(el=>getComputedStyle(el.closest('.connector')).display),'inline');
  assert.deepEqual((await read()).edges,initial.edges);
  await frame.getByText('创作节点',{exact:true}).click();
  await frame.getByRole('button',{name:'显示手动连线',exact:true}).click();
  assert(await manual.isVisible());

  await page.mouse.click(...await head('first',.38));
  await frame.getByText('创作节点',{exact:true}).click();
  await frame.getByRole('button',{name:'子 Part 纵向堆叠',exact:true}).click();
  let current=await read();
  assert.equal(find(current,'first').storyChildLayout,'stack');
  assert(find(current,'meter-proof').y>find(current,'meter-close').y+find(current,'meter-close').h);
  assert.deepEqual(current.edges,initial.edges);
  assert(await frame.evaluate(()=>persist()));
  const saved=await(await fetch(base+'/api/boards/tree')).json();
  assert.equal(find(saved,'first').storyChildLayout,'stack');
  await undo();
  assert.deepEqual((await read()).nodes,initial.nodes);

  await fit();
  const landing=await node('meter-proof').boundingBox();
  await move(await head('meter-close',.34));await page.mouse.down();
  await move([landing.x+landing.width*.9,landing.y+Math.min(12,landing.height/2)]);
  const indicator=await frame.locator('.story-insert-guide').boundingBox();
  assert(indicator&&indicator.height>indicator.width,'sideways order shows a vertical insertion guide');
  await page.mouse.up();
  current=await read();
  assert.equal(find(current,'meter-close').storyParent,'first');
  assert(find(current,'meter-close').x>find(current,'meter-proof').x);
  assert.equal(find(current,'meter-number').storyParent,'meter-close');
  assert.equal(find(current,'meter-take').storyParent,'meter-number');
  assert.deepEqual(current.edges,initial.edges);
  await undo();
  assert.deepEqual((await read()).nodes,initial.nodes);
  console.log('Verified a four-level fan, ancestry focus, independent manual wire visibility, persistent stack mode, and subtree drag.');
}

async function exerciseTracks(page,base){
  const part=(id,title,order)=>({id,type:'frame',storyRole:'part',title,storyOrder:order,x:0,y:0,w:140,h:42});
  const sample={format:'creative-board',version:1,name:'两条时间线',view:{x:70,y:75,z:1},storyOrigin:{x:0,y:0},
    nodes:[part('one','开头',0),part('two','展开',1),part('three','结尾',2),
      {...part('inside','拉开窗',0),storyParent:'two'},
      {id:'glass',type:'note',title:'玻璃微响',storyParent:'inside',x:0,y:0,w:96,h:50},
      {id:'loose',type:'note',title:'备选声',x:640,y:160,w:96,h:50},
      {id:'slip',type:'note',title:'风',storyParent:'two',storyFit:true,x:0,y:0,w:72,h:60}],
    edges:[{id:'tie',from:'one',to:'slip',label:'风声先入'},
      {id:'ref',from:'three',to:'loose',label:'备选'}]};
  const url=base+'/api/boards/track-test',saved=await fetch(url,{method:'PUT',headers:{'Content-Type':'application/json','If-Match':'new'},body:JSON.stringify(sample)});
  assert(saved.ok);
  await page.goto(base+'/?board=track-test');
  const open=async()=>{
    await page.waitForFunction(()=>pane(current())?.state()?.boardId==='track-test'&&!pane(current()).state().loading);
    return (await (await page.evaluateHandle(()=>frames.get(current().id))).asElement()).contentFrame();
  };
  let f=await open();
  const box=id=>f.locator('#nodes>[data-id="'+id+'"]').boundingBox();
  const start=async id=>{const r=await box(id);await page.mouse.move(r.x+35,r.y+14);await page.mouse.down()};
  const read=()=>f.evaluate(()=>clone({nodes:board.nodes,edges:board.edges}));
  const grab=(s,id)=>s.nodes.find(n=>n.id===id);
  const initial=await read(),c=await f.locator('#canvas').boundingBox();
  // Insert an existing note at a nested composition's lower outlet.
  const child=f.locator('#nodes>[data-id=inside]'),rail=child.locator('.story-layer-rail');
  const beforeChild=await box('inside'),beforeParent=await box('two'),beforeRail=await rail.boundingBox();
  const loose=await box('loose'),socket=await child.locator('.port.bottom').boundingBox();
  const drop={x:socket.x+socket.width/2,y:socket.y+socket.height/2+9};
  for(const cancel of [true,false]){
    await page.mouse.move(loose.x+10,loose.y+12);await page.mouse.down();
    await page.mouse.move(drop.x,drop.y,{steps:12});
    assert.equal(await f.evaluate(()=>gesture?.drop?.parentId),'inside');
    assert((await rail.boundingBox()).width>beforeRail.width+50,'nested rail expands before release');
    assert((await box('two')).width>beforeParent.width+50,'width propagates to the enclosing Part');
    assert.deepEqual(await read(),initial,'the preview does not mutate the board');
    if(cancel)await page.keyboard.press('Escape');
    await page.mouse.up();
    if(!cancel){
      assert.equal(grab(await read(),'loose').storyParent,'inside');
      assert.deepEqual((await read()).edges,initial.edges);
      await page.keyboard.press('Control+z');
    }
    assert.deepEqual(await read(),initial);
  }

  // Lift this inner strip into blank space, then keep moving within the
  // same free drop slot. The floating timeline and owned note must follow.
  const material=await box('glass'),sx=beforeRail.x+20,sy=beforeRail.y+beforeRail.height/2;
  await page.mouse.move(sx,sy);await page.mouse.down();
  for(const [dx,dy] of [[100,270],[174,300],[132,255]]){
    await page.mouse.move(sx+dx,sy+dy,{steps:10});
    assert.equal(await f.evaluate(()=>gesture?.drop?.intent),'free');
    const floating=await f.getByRole('group',{name:'时间线 · 拉开窗',exact:true}).boundingBox();
    const clip=await box('inside'),card=await box('glass');
    assert(Math.abs(clip.x-beforeChild.x-dx)<1&&Math.abs(clip.y-beforeChild.y-dy)<1);
    assert(Math.abs(floating.x-clip.x)<1&&Math.abs(floating.y+floating.height+2-clip.y)<1);
    assert(Math.abs(card.x-material.x-dx)<1&&Math.abs(card.y-material.y-dy)<1);
  }
  await page.keyboard.press('Escape');await page.mouse.up();assert.deepEqual(await read(),initial);
  const far={x:c.x+400,y:c.y+365};
  for(const cancel of [true,false]){
    await start('two');await page.mouse.move(far.x,far.y,{steps:20});
    assert.equal(await f.locator('.story-drop-status').textContent(),'独立时间线');
    assert.deepEqual(await read(),initial);
    if(cancel)await page.keyboard.press('Escape');
    await page.mouse.up();
    if(cancel)assert.deepEqual(await read(),initial);
  }
  let s=await read();
  const separate=grab(s,'two'),key=separate.storyTrack.id;
  assert.equal(grab(s,'slip').storyParent,'two');assert(separate.y>grab(s,'one').y+150);
  assert.deepEqual(s.edges,sample.edges);
  const r=await box('two');await start('three');
  await page.mouse.move(r.x+r.width+12,r.y+14,{steps:20});
  assert(await f.locator('.story-insert-guide').isVisible());
  await page.mouse.up();s=await read();
  assert.equal(grab(s,'three').storyTrack.id,key);assert.equal(grab(s,'three').y,separate.y);
  assert(grab(s,'three').x>separate.x);
  assert(await f.evaluate(()=>persist()));await page.reload();f=await open();
  assert.deepEqual(await read(),s);
  const track=()=>f.getByRole('group',{name:'时间线 · 展开',exact:true});
  const members=['two','three','inside','glass','slip'],stationary=['one','loose'];
  const bounds=async ids=>Object.fromEntries(await Promise.all(ids.map(async id=>[id,await box(id)])));
  const positions=await bounds([...members,...stationary]);
  for(const cancel of [true,false]){
    const rail=await track().boundingBox();
    const x=rail.x+rail.width/2,y=rail.y+rail.height/2;
    await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x-42,y-34,{steps:9});
    const preview=await bounds([...members,...stationary]);
    for(const id of members){
      assert(Math.abs(preview[id].x-positions[id].x+42)<1&&Math.abs(preview[id].y-positions[id].y+34)<1,'track preview '+id);
    }
    for(const id of stationary)assert.deepEqual(preview[id],positions[id]);
    assert.deepEqual(await read(),s,'track preview is transient');
    if(cancel)await page.keyboard.press('Escape');
    await page.mouse.up();
    if(cancel)assert.deepEqual(await bounds([...members,...stationary]),positions);
    else{
      assert.deepEqual(await bounds([...members,...stationary]),preview);
      const committed=await read();assert.deepEqual(committed.edges,s.edges);
      await page.keyboard.press('Control+z');assert.deepEqual(await read(),s);
      const undoState=()=>f.evaluate(()=>[history.length,future.length]);
      const beforeRoundTrip=await undoState();
      await page.mouse.move(x,y);await page.mouse.down();
      await page.mouse.move(x+65,y+30,{steps:10});
      assert(Math.abs((await box('two')).x-positions.two.x-65)<1);
      await page.mouse.move(x,y,{steps:10});await page.mouse.up();
      assert.deepEqual(await bounds([...members,...stationary]),positions);
      assert.deepEqual(await read(),s);
      assert.deepEqual(await undoState(),beforeRoundTrip,'Returning the rail to its origin preserves redo');
      await page.keyboard.press('Control+Shift+z');assert.deepEqual(await read(),committed);
      assert(await f.evaluate(()=>persist()));await page.reload();f=await open();
      assert.deepEqual(await read(),committed);s=committed;
    }
  }
  await track().focus();await page.keyboard.press('ArrowLeft');
  assert.equal(grab(await read(),'two').x,grab(s,'two').x-1);
  await page.keyboard.press('Control+z');assert.deepEqual(await read(),s);
  const main=f.getByRole('group',{name:'时间线 · 开头',exact:true});
  const origin=await f.evaluate(()=>clone(board.storyOrigin));
  await main.focus();await page.keyboard.press('Shift+ArrowDown');
  assert.equal(await f.evaluate(()=>board.storyOrigin.y),origin.y+10);
  assert.equal(grab(await read(),'one').y,grab(s,'one').y+10);
  assert.deepEqual(grab(await read(),'two'),grab(s,'two'));
  await page.keyboard.press('Control+z');assert.deepEqual(await read(),s);
  const home=await box('one');await start('three');await page.mouse.move(home.x+home.width+10,home.y+14,{steps:12});await page.mouse.up();
  assert.equal(grab(await read(),'three').storyTrack,undefined);
  await page.keyboard.press('Control+z');assert.deepEqual(await read(),s);
  const x=c.x+700,y=c.y+300;
  await page.mouse.click(x,y,{button:'right'});
  await f.getByRole('menuitem',{name:'在这里新建独立 Part',exact:true}).click();
  await f.locator('#nameInput').fill('备选剪法');await f.locator('#nameInput').press('Enter');
  const added=(await read()).nodes.find(n=>n.title==='备选剪法');
  assert(added?.storyTrack&&added.storyTrack.id!==key);
  const at=await box(added.id);assert(Math.abs(at.x-x)<2&&Math.abs(at.y-y)<2);
  console.log('Mouse verified detached timeline, cancel, attaching a second Part, rejoining, undo, reload and independent creation at the clicked position.');
}

async function run(){
  const root=path.resolve(__dirname,'..'),temp=await fs.mkdtemp(path.join(os.tmpdir(),'wb-vertical-'));
  const port=await require('./browser-port.cjs')(),base='http://127.0.0.1:'+port;
  const server=spawn(process.env.PYTHON||'python',['server.py'],{cwd:root,windowsHide:true,
    env:{...process.env,CREATIVE_BOARD_PORT:String(port),CREATIVE_BOARD_DATA_DIR:temp}});
  let browser;
  try{
    for(let attempt=0;;attempt++){
      try{if((await fetch(base+'/api/health')).ok)break;}catch{}
      assert(attempt<80,'the isolated server did not start');
      await new Promise(r=>setTimeout(r,100));
    }
    const sample=await fs.readFile(path.join(root,'examples/return-keys-story.json'),'utf8');
    const response=await fetch(base+'/api/boards/keys',{method:'PUT',headers:{'Content-Type':'application/json','If-Match':'new'},body:sample});
    assert.equal(response.status,200);
    const tree=await fs.readFile(path.join(root,'examples/return-keys-tree.json'),'utf8');
    const treeResponse=await fetch(base+'/api/boards/tree',{method:'PUT',headers:{'Content-Type':'application/json','If-Match':'new'},body:tree});
    assert.equal(treeResponse.status,200);
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
    const page=await browser.newPage({viewport:{width:1360,height:900},reducedMotion:'reduce'});
    await exercise(page,base);
    await exerciseTree(page,base);
    await exerciseTracks(page,base);
  }finally{
    if(browser)await browser.close();
    if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r));}
    if(path.dirname(await fs.realpath(temp))===await fs.realpath(os.tmpdir()))await fs.rm(temp,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1});
