const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {chromium}=require('playwright');

async function run(){
 const root=path.resolve(__dirname,'..'),data=await fs.mkdtemp(path.join(os.tmpdir(),'wb-story-'));
 const port=await require('./browser-port.cjs')(),url='http://127.0.0.1:'+port;
 const server=spawn(process.env.PYTHON||'python',['server.py'],{cwd:root,windowsHide:true,
  env:{...process.env,CREATIVE_BOARD_PORT:String(port),CREATIVE_BOARD_DATA_DIR:data}});
 let browser;
 try{
  for(let i=0;;i++){
   try{if((await fetch(url+'/api/health')).ok)break}catch{}
   assert(i<80,'The isolated server did not start');
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  const empty={format:'creative-board',version:1,name:'创作工作台测试',nodes:[],edges:[],view:{x:80,y:80,z:1}};
  async function fixture(id,value=empty){
   const response=await fetch(url+'/api/boards/'+id,{method:'PUT',headers:{'If-Match':'new','Content-Type':'application/json'},body:JSON.stringify(value)});
   assert.equal(response.status,200);
  }
  await fixture('story');
  await fixture('legacy',{...empty,name:'旧白板',nodes:[
   {id:'old-frame',type:'frame',title:'旧分组',x:50,y:70,w:450,h:230},
   {id:'old-paper',type:'note',title:'旧内容',x:90,y:115,w:260,h:130,sizeMode:'manual'}
  ]});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  const page=await browser.newPage({viewport:{width:1520,height:970}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(url+'/?board=story');
  await page.waitForFunction(()=>pane(current())?.state()?.boardId==='story'&&!pane(current()).state().loading);
  const activeFrame=async()=>await(await page.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
  let frame=await activeFrame();
  await frame.waitForFunction(()=>window.whiteboardStory&&board&&!loading);
  const menu=async label=>{
   const summary=frame.locator('.story-tools summary');
   await summary.click();
   await frame.getByRole('button',{name:label,exact:true}).click();
  };
  const node=id=>frame.locator('#nodes > .node[data-id="'+id+'"]');
  const state=()=>frame.evaluate(()=>JSON.parse(JSON.stringify({nodes:board.nodes,edges:board.edges,drafts:board.storyDrafts,history:history.length})));
  const get=(s,id)=>s.nodes.find(n=>n.id===id);
  const currentParent=async id=>(await state()).nodes.find(n=>n.id===id).storyParent;
  const parent=async(id,expected)=>assert.equal((await currentParent(id))||null,expected);
  const link=()=>frame.locator('[data-edge=story-echo] .connector-line').getAttribute('d');
  const box=async id=>{const b=await node(id).boundingBox();assert(b,id);return b};
  const point=async(id,dx=.5,dy=18)=>{const b=await box(id);return{x:b.x+b.width*dx,y:b.y+Math.min(dy,b.height/2)}};
  const start=async id=>{
   const at=await point(id,.32,16);
   await page.mouse.move(at.x,at.y);
   await page.mouse.down();
  };
  const move=async point=>page.mouse.move(point.x,point.y,{steps:12});
  const preview=frame.locator('.story-drop-status');
  const chooseNest=async(id,header)=>{
   await move(header);
   assert.match(await preview.textContent(),/插在|放在此处/);
   const offer=frame.locator('.story-nest-slot[data-story-target="'+id+'"]');
   await offer.waitFor({state:'visible'});
   const area=await offer.boundingBox();
   await move({x:area.x+area.width/2,y:area.y+area.height/2});
   assert.equal(await frame.evaluate(id=>gesture?.drop?.intent==='nest'&&gesture.drop.parentId===id,id),true,
    JSON.stringify(await frame.evaluate(()=>({point:gesture?.point,drop:gesture?.drop,offer:gesture?.offer}))));
   assert.equal(await frame.locator('.story-insert-guide:visible').count(),0);
  };
  await menu('放入创作样例');
  await frame.waitForFunction(()=>board.nodes.some(n=>n.id==='story-quiet'&&n.w<110)&&[...document.querySelectorAll('.story-auto img')].every(img=>img.naturalWidth));
  await frame.locator('#fit').click();
  const initial=await state(),lookup=id=>get(initial,id);
  const centerOf=async control=>{
   const rect=await control.boundingBox();
   assert(rect,'control has a hit area');
   return {x:rect.x+rect.width/2,y:rect.y+rect.height/2};
  };
  const quietPort=node('story-quiet').locator('.port.right'),longPort=node('story-long').locator('.port.right');
  const markWidth=port=>port.evaluate(el=>parseFloat(getComputedStyle(el,'::before').width));
  assert(await markWidth(quietPort)<await markWidth(longPort),'small cards get smaller ink marks');
  await node('story-quiet').click();
  const opacity=port=>port.evaluate(el=>getComputedStyle(el).opacity);
  assert.equal(await opacity(quietPort),'0','selection alone leaves the paper clear');
  await move(await centerOf(quietPort));
  await frame.waitForFunction(()=>getComputedStyle(document.querySelector('[data-id="story-quiet"]>.port.right')).opacity==='1');
  await move(await centerOf(node('story-quiet')));
  await frame.waitForFunction(()=>getComputedStyle(document.querySelector('[data-id="story-quiet"]>.port.right')).opacity==='0');
  const corner=await centerOf(node('story-spare').locator('[data-resize-direction=se]'));
  await move(corner);
  await page.mouse.down();
  await move({x:corner.x+46,y:corner.y+30});
  await page.mouse.up();
  const resized=get(await state(),'story-spare');
  assert.equal(resized.storyFit,false);
  assert(resized.w>lookup('story-spare').w&&resized.h>lookup('story-spare').h);
  assert.deepEqual((await state()).edges,initial.edges);
  assert(await frame.evaluate(()=>persist()));
  const storedSpare=(await(await fetch(url+'/api/boards/story')).json()).nodes.find(n=>n.id==='story-spare');
  assert.deepEqual(storedSpare,resized);
  await node('story-spare').click({button:'right'});
  await frame.getByRole('menuitem',{name:'自动适应内容',exact:true}).click();
  await frame.waitForFunction(width=>{
   const note=board.nodes.find(n=>n.id==='story-spare');
   return note.storyFit&&note.w===width;
  },lookup('story-spare').w);
  await page.keyboard.press('Control+z');
  assert.deepEqual(get(await state(),'story-spare'),resized);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await state(),initial);
  const pullOutlet=async(id,destination)=>{
   const handle=node(id).locator('.port.bottom');
   await move(await centerOf(handle));
   await page.mouse.down();
   assert.equal(await frame.evaluate(()=>gesture?.type),'link','the outlet starts a connector at every level');
   await move(destination);
   await page.mouse.up();
  };
  for(const id of ['story-middle','story-light']){
   await pullOutlet(id,await centerOf(node('story-spare')));
   const linked=await state(),edge=linked.edges.at(-1);
   assert.equal(linked.edges.length,initial.edges.length+1);
   assert.deepEqual([edge.from,edge.fromSide,edge.to],[id,'bottom','story-spare']);
   await parent('story-spare',null);
   if(id==='story-light'){
    await node(id).locator('h3').click({button:'right'});
    await frame.getByRole('menuitem',{name:'移到上一级',exact:true}).click();
    await parent(id,null);
    await parent('story-wide',id);
    assert.deepEqual((await state()).edges,linked.edges);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await state(),linked);
   }
   await page.keyboard.press('Control+z');
   assert.deepEqual(await state(),initial);
  }
  await node('story-light').locator('h3').click({button:'right'});
  await frame.getByRole('menuitem',{name:'在里面新建子 Part',exact:true}).click();
  await frame.locator('#nameInput').fill('走廊里的脚步');
  await frame.locator('#nameInput').press('Enter');
  const thirdLevel=(await state()).nodes.find(n=>n.title==='走廊里的脚步');
  assert.equal(thirdLevel.storyParent,'story-light');
  await pullOutlet(thirdLevel.id,await centerOf(node('story-spare')));
  assert.deepEqual((await state()).edges.slice(-1).map(e=>[e.from,e.fromSide,e.to]),[[thirdLevel.id,'bottom','story-spare']]);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.deepEqual(await state(),initial);
  const canvasRect=await frame.locator('#canvas').boundingBox();
  await pullOutlet('story-middle',{x:canvasRect.x+canvasRect.width*.92,y:canvasRect.y+canvasRect.height*.8});
  const withCard=await state(),createdCard=withCard.nodes.at(-1);
  assert.equal(createdCard.storyParent,'story-middle');
  assert.deepEqual(withCard.edges,initial.edges);
  assert.equal(withCard.history,initial.history+1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  assert.deepEqual(await state(),initial);
  console.log('Hover marks, manual card size, root and child outlets, linked free card and promotion verified with mouse input');
  assert.equal(initial.nodes.filter(n=>n.storyRole==='part'&&!n.storyParent).length,3);
  assert(lookup('story-quiet').w<110&&lookup('story-quiet').h<95);
  assert(lookup('story-long').w>lookup('story-quiet').w&&lookup('story-long').h>lookup('story-quiet').h);
  const imageStats=await frame.locator('.story-auto img').evaluateAll(images=>images.map(im=>({
   source:im.naturalWidth/im.naturalHeight,view:im.clientWidth/im.clientHeight,fit:getComputedStyle(im).objectFit
  })));
  assert.equal(imageStats.length,2);
  assert(imageStats.some(im=>im.source>2)&&imageStats.some(im=>im.source<.6));
  assert(imageStats.every(im=>im.fit==='contain'&&Number.isFinite(im.view)));
  if(process.env.STORY_PROOF)await page.screenshot({path:process.env.STORY_PROOF+'-sample.png'});
  // Drag genuinely across the other scene's header, well away from its edge.
  const siblingOriginal=await box('story-door');
  const sibling={x:siblingOriginal.x+siblingOriginal.width*.14,y:siblingOriginal.y+siblingOriginal.height*.82};
  await start('story-light');
  await move(sibling);
  assert.match(await preview.textContent(),/插在「门外的声音」后/);
  assert.equal(await frame.locator('.story-nest-slot.is-active:visible').count(),0);
  const neighbor=await box('story-door'),nestHint=await frame.locator('.story-nest-slot:visible').boundingBox();
  assert(neighbor.y<siblingOriginal.y,'the neighbor makes room before release');
  assert.equal(await frame.locator('.story-nest-slot').getAttribute('data-story-target'),'story-door');
  assert(Math.abs(nestHint.x+nestHint.width/2-sibling.x)<65,'the named pocket stays within reach when its Part makes room');
  assert.deepEqual(await state(),initial);
  if(process.env.STORY_PROOF)await page.screenshot({path:process.env.STORY_PROOF+'-sibling.png'});
  for(const x of [-4,4,-3,3]){
   await move({x:sibling.x+x,y:sibling.y+2});
   assert.match(await preview.textContent(),/插在「门外的声音」后/);
  }
  await page.mouse.up();
  await parent('story-light','story-middle');
  assert.equal((await state()).nodes.find(n=>n.id==='story-light').storyOrder,1);
  assert.deepEqual((await state()).edges,initial.edges);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await state()).nodes,initial.nodes);
  const doorHeading=await point('story-door',.15),doorBox=await box('story-door');
  await start('story-light');
  await move(doorHeading);
  const doorCue=await frame.locator('.story-nest-slot[data-story-target=story-door]').boundingBox();
  assert(doorCue);
  await move({x:doorHeading.x,y:doorBox.y+doorBox.height+12});
  assert.equal(await frame.locator('.story-nest-slot.is-active:visible').count(),0,
   'passing just below the middle of a sibling cannot turn a reorder into nesting');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.deepEqual(await state(),initial);
  // An imperfect diagonal still belongs to the sibling row, in either
  // direction. The pointer does not need to stay on the text.
  for(const [source,target,side,expectedOrder] of [
   ['story-light','story-door',.14,1],['story-door','story-light',.14,0]
  ]){
   const header=await point(target,side),originalTarget=await box(target);
   await start(source);
   await move(header);
   const cue=frame.locator('.story-nest-slot[data-story-target="'+target+'"]');
   const hint=await cue.boundingBox();
   assert(hint,'the target offers a way to deliberately nest');
   const nearRow=expectedOrder?originalTarget.y+originalTarget.height+12:originalTarget.y+2;
   await move({x:header.x,y:nearRow});
   assert.equal(await frame.locator('.story-nest-slot.is-active:visible').count(),0,
    'a 12px dip just past the lower edge of a sibling cannot change ownership');
   assert.match(await preview.textContent(),new RegExp('插在「.*」'+(expectedOrder?'后':'前')+'$'));
   assert(!/^移到顶层/.test(await preview.textContent()),'a dip near the sibling row must not promote the Part');
   await page.mouse.up();
   await parent(source,'story-middle');
   const settled=await state();
   assert.equal(get(settled,source).storyOrder,expectedOrder);
   assert.deepEqual(settled.edges,initial.edges);
   await page.keyboard.press('Control+z');
   assert.deepEqual((await state()).nodes,initial.nodes);
  }
  const relativePart=async(location,label)=>{
   const input=frame.locator('#dialog input');
   const camera=await frame.evaluate(()=>clone(view()));
   assert.match(await frame.locator('#dialog h2').textContent(),/门外的声音/);
   await input.fill(label);
   await frame.getByRole('button',{name:'确定',exact:true}).click();
   const current=await state(),created=current.nodes.find(n=>n.title===label);
   assert.deepEqual(await frame.evaluate(()=>clone(view())),camera,'a visible new Part keeps the camera stationary');
   assert.equal(created.storyParent,location==='inside'?'story-door':'story-middle');
   const siblings=current.nodes.filter(n=>n.storyRole==='part'&&n.storyParent===created.storyParent)
    .sort((a,b)=>a.storyOrder-b.storyOrder).map(n=>n.id);
   const expected=location==='inside'?[created.id]:location==='after'?['story-light','story-door',created.id]:['story-light',created.id,'story-door'];
   assert.deepEqual(siblings,expected);
   assert.deepEqual(current.edges,initial.edges);
   await page.keyboard.press('Control+z');
   assert.deepEqual((await state()).nodes,initial.nodes);
  };
  await node('story-door').locator('h3').click({button:'right'});
  if(process.env.STORY_PROOF)await page.screenshot({path:process.env.STORY_PROOF+'-context.png'});
  await frame.getByRole('menuitem',{name:'在前面新建 Part',exact:true}).click();
  await relativePart('before','进门之前');
  await node('story-door').locator('h3').click();
  await frame.locator('.story-tools summary').click();
  await frame.getByRole('button',{name:'在成片末尾新建 Part',exact:true}).waitFor({state:'visible'});
  await frame.getByRole('group',{name:'门外的声音',exact:true})
   .getByRole('button',{name:'在后面新建 Part',exact:true}).click();
  await relativePart('after','进门之后');
  await node('story-door').locator('h3').click({button:'right'});
  await frame.getByRole('menuitem',{name:'在里面新建子 Part',exact:true}).click();
  await relativePart('inside','听见响动');
  await node('story-light').locator('h3').click({button:'right'});
  await frame.getByRole('menuitem',{name:'后移一位',exact:true}).click();
  await parent('story-light','story-middle');
  assert.equal(get(await state(),'story-light').storyOrder,1);
  await parent('story-wide','story-light');
  assert.deepEqual((await state()).edges,initial.edges);
  await frame.locator('.story-tools summary').click();
  const reordered=frame.getByRole('group',{name:'光落下来',exact:true});
  await reordered.waitFor({state:'visible'});
  assert.equal(await reordered.getByRole('button',{name:'后移一位',exact:true}).count(),0);
  await reordered.getByRole('button',{name:'前移一位',exact:true}).press('Enter');
  assert.deepEqual((await state()).nodes,initial.nodes);
  await page.keyboard.press('Control+z');
  assert.equal(get(await state(),'story-light').storyOrder,1);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await state()).nodes,initial.nodes);
  await frame.locator('#fit').click();
  const pathBefore=await link(),doorBefore=await box('story-open'),outside=await point('story-open',.1,15),other=await box('story-spare');
  await start('story-light');
  await move(outside);
  await preview.waitFor({state:'visible'});
  assert.match(await preview.textContent(),/移到顶层/);
  assert.notEqual(await link(),pathBefore);
  assert.notEqual((await box('story-open')).x,doorBefore.x);
  assert.deepEqual(await box('story-spare'),other);
  assert.deepEqual(await state(),initial,'preview must not change persisted model or Undo');
  if(process.env.STORY_PROOF)await page.screenshot({path:process.env.STORY_PROOF+'-drag.png'});
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.equal(await preview.isVisible(),false);
  assert.deepEqual(await state(),initial);
  assert.equal(await link(),pathBefore);
  await start('story-light');await move(outside);await page.mouse.up();
  await parent('story-light',null);
  await parent('story-wide','story-light');
  assert.deepEqual((await state()).edges,initial.edges);
  await frame.locator('#fit').click();
  const end=await point('story-end');
  await start('story-light');await chooseNest('story-end',end);
  assert.match(await preview.textContent(),/放入 结尾/);
  if(process.env.STORY_PROOF)await page.screenshot({path:process.env.STORY_PROOF+'-nest.png'});
  await page.mouse.up();
  await parent('story-light','story-end');
  await frame.locator('#fit').click();
  const middle=await point('story-middle');
  await start('story-light');await chooseNest('story-middle',middle);
  assert.match(await preview.textContent(),/放入 进入房间/);
  await page.mouse.up();
  await parent('story-light','story-middle');
  assert.deepEqual((await state()).edges,initial.edges);
  await page.keyboard.press('Control+z');
  await parent('story-light','story-end');
  await page.keyboard.press('Control+Shift+z');
  await parent('story-light','story-middle');
  await frame.locator('#fit').click();
  const last=await point('story-end',.98),quietBefore=await box('story-quiet');
  const rootOrder=(await state()).nodes.find(n=>n.id==='story-open').storyOrder;
  await start('story-open');await move(last);
  assert.match(await preview.textContent(),/移到顶层，插在/);
  assert.notEqual((await box('story-quiet')).x,quietBefore.x);
  await page.mouse.up();
  assert.equal((await state()).nodes.find(n=>n.id==='story-open').storyOrder,2);
  await page.keyboard.press('Control+z');
  assert.equal((await state()).nodes.find(n=>n.id==='story-open').storyOrder,rootOrder);
  await frame.locator('#fit').click();
  // The action below the row must stay readable even in a zoomed-out overview.
  for(let i=0;i<5;i++)await frame.locator('#minus').click();
  assert((await frame.evaluate(()=>view().z))<.55);
  const smallEnd=await point('story-end');
  const smallSource=await point('story-light',.32,16);
  await start('story-light');
  assert.equal(await frame.evaluate(()=>gesture?.type),'story',JSON.stringify({
   smallSource,hit:await node('story-light').evaluate(el=>{
    const r=el.getBoundingClientRect();
    return document.elementsFromPoint(r.x+r.width*.32,r.y+Math.min(16,r.height/2)).slice(0,6).map(e=>[e.className?.baseVal??e.className,e.dataset.id]);
   })
  }));
  await move(smallEnd);
  await move(await point('story-end'));
  assert.match(await preview.textContent(),/插在/);
  const smallOffer=frame.locator('.story-nest-slot:visible');
  assert(await smallOffer.isVisible(),JSON.stringify(await frame.evaluate(()=>({
   z:view().z,point:gesture?.point,drop:gesture?.drop,offer:gesture?.offer,boxes:gesture?.preview&&[...gesture.preview.boxes]
  }))));
  const smallArea=await smallOffer.boundingBox();
  assert(smallArea.height>=23&&smallArea.width>=56);
  await move({x:smallArea.x+smallArea.width/2,y:smallArea.y+smallArea.height/2});
  assert.match(await preview.textContent(),/放入 结尾/);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await parent('story-light','story-middle');
  await frame.locator('#fit').click();
  const paperBefore=await box('story-long'),cut=()=>frame.locator('[data-edge=story-cut] .connector-line').getAttribute('d');
  const cutBefore=await cut();
  await node('story-long').dblclick({position:{x:32,y:22}});
  await frame.locator('#body').fill('光落在纸上。\n'.repeat(12));
  await frame.waitForFunction(height=>board.nodes.find(n=>n.id==='story-long').h>height+50,lookup('story-long').h);
  assert((await box('story-long')).height>paperBefore.height);
  assert.notEqual(await cut(),cutBefore);
  await page.keyboard.press('Escape');
  assert.deepEqual((await state()).edges,initial.edges);
  console.log('Mouse drag: root order, live gap, nesting, resizing, live edges, Escape, undo and redo verified');

  const skeleton=()=>frame.evaluate(()=>{
   const owner=document.querySelector('[data-story-owner=story-open]'),part=document.querySelector('[data-id=story-open]');
   const stem=owner.querySelector('.story-stem'),hub=owner.querySelector('.story-hub');
   const box=part.getBoundingClientRect(),matrix=stem.getScreenCTM(),start=stem.getPointAtLength(0);
   const visible=start.matrixTransform(matrix);
   if(Math.abs(visible.x-(box.left+box.width/2))>.75||Math.abs(visible.y-box.bottom)>.75)
    throw Error('The stem does not start at the visible bottom center of the Part');
   const x=+hub.getAttribute('cx'),y=+hub.getAttribute('cy');
   if(Math.abs(x-start.x)>.01||Math.abs(y-start.y-16)>.01)
    throw Error('The junction must stay directly below its own Part');
   const branches=[...owner.querySelectorAll('[data-story-card]')].map(el=>el.dataset.storyCard);
   const insideSpan=branches.every(id=>{
    const card=document.querySelector('#nodes>[data-id="'+CSS.escape(id)+'"]').getBoundingClientRect();
    return card.left>=box.left-.75&&card.right<=box.right+.75;
   });
   return {width:parseFloat(part.style.width),hub:[x,y],branches,insideSpan};
  });
  const first=await skeleton();
  assert.deepEqual(first.branches,['story-quiet']);
  assert(first.insideSpan,'the one-character card starts inside its own Part span');
  for(const id of ['story-long','story-wide','story-tall']){
   await frame.locator('#fit').click();
   const owner=await point('story-open');
   await start(id);await move(owner);
   assert.match(await preview.textContent(),/收进 开场/);
   await page.mouse.up();
   await parent(id,'story-open');
   const structure=await skeleton();
   assert(structure.insideSpan,'every owned card stays inside the horizontal span after adding '+id);
   assert(structure.branches.includes(id));
  }
  const filled=await skeleton();
  assert.equal(filled.branches.length,4);
  assert(filled.width>first.width,'the four-card Part is wider than the same Part with a single compact card');
  const cardOrder=async()=>(await state()).nodes.filter(n=>n.storyParent==='story-open')
   .sort((a,b)=>a.storyOrder-b.storyOrder).map(n=>n.id);
  const priorOrder=await cardOrder(),lastCard=priorOrder.at(-1);
  const sameRail=async()=>{
   const current=await skeleton();
   assert.equal(current.hub[1],filled.hub[1]);
   assert(Math.abs((current.hub[0]-filled.hub[0])-(current.width-filled.width)/2)<.01,
    'a new arrangement may change its width, while keeping the baseline, leading edge and centered outlet');
  };
  await frame.locator('#fit').click();
  const leadingCard=await point(priorOrder[0],.25,4);
  await start(lastCard);await move(leadingCard);
  assert.match(await preview.textContent(),/在 开场 内调整顺序/);
  await sameRail();
  await page.mouse.up();
  await parent(lastCard,'story-open');
  assert.deepEqual(await cardOrder(),[lastCard,...priorOrder.slice(0,-1)]);
  await sameRail();
  const cards=(await state()).nodes.filter(n=>n.storyParent==='story-open');
  for(const [i,card] of cards.entries())for(const other of cards.slice(i+1))
   assert(card.x+card.w<other.x||other.x+other.w<card.x||card.y+card.h<other.y||other.y+other.h<card.y,
    'owned cards have space between them after a reorder');
  await frame.locator('#fit').click();
  const atRight=await point('story-end',.98),beforeRootDrag=await skeleton();
  await start('story-open');await move(atRight);
  assert.match(await preview.textContent(),/移到顶层，插在/);
  const moving=await skeleton();
  assert.notDeepEqual(moving.hub,beforeRootDrag.hub);
  assert.deepEqual(moving.branches,beforeRootDrag.branches);
  if(process.env.STORY_PROOF)await page.screenshot({path:process.env.STORY_PROOF+'-spine.png'});
  await page.mouse.up();
  await frame.locator('#fit').click();
  const into=await point('story-middle');
  await start('story-open');await chooseNest('story-middle',into);
  assert.match(await preview.textContent(),/放入 进入房间/);
  assert.deepEqual((await skeleton()).branches,beforeRootDrag.branches);
  await page.mouse.up();
  await parent('story-open','story-middle');
  assert.deepEqual((await skeleton()).branches,beforeRootDrag.branches);
  assert.deepEqual((await state()).edges,initial.edges);
  console.log('One Part keeps its bottom outlet through text, horizontal and vertical images, live reorder and reparent');
  await menu('新建灵感文件夹');
  const name=frame.locator('#dialog input');
  await name.fill('备用镜头');
  await frame.getByRole('button',{name:'确定',exact:true}).click();
  const folder=(await state()).nodes.find(n=>n.storyRole==='folder');
  assert(folder);
  // Drop a self-generated PNG through the same canvas route as an OS file drop.
  await frame.evaluate(id=>{
   const target=[...document.querySelectorAll('[data-story-role=folder]')].find(el=>el.dataset.id===id);
   const rect=target.getBoundingClientRect(),image=document.createElement('canvas');
   image.width=96;image.height=48;
   const ink=image.getContext('2d');ink.fillStyle='#572b78';ink.fillRect(0,0,96,48);
   const bytes=Uint8Array.from(atob(image.toDataURL().split(',')[1]),c=>c.charCodeAt(0));
   const transfer=new DataTransfer();transfer.items.add(new File([bytes],'合成镜头.png',{type:'image/png'}));
   target.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer,clientX:rect.left+40,clientY:rect.top+25}));
  },folder.id);
  await frame.waitForFunction(id=>board.nodes.some(n=>n.storyParent===id&&n.title==='合成镜头.png'),folder.id);
  const inserted=(await state()).nodes.find(n=>n.storyParent===folder.id);
  assert(inserted.images?.length||inserted.image);
  await menu('打开剧本');
  const newScript=frame.getByRole('button',{name:'新建剧本',exact:true});
  assert(await newScript.locator('span').isVisible());
  assert(await frame.locator('#storyScriptPick').isHidden());
  await newScript.click();
  assert(await newScript.locator('span').isHidden());
  assert(await frame.locator('#storyScriptBody').evaluate(el=>el===document.activeElement&&!el.value&&!el.placeholder));
  await frame.locator('#storyScriptRename').click();
  await frame.getByRole('textbox',{name:'剧本名称'}).fill('窗边');
  let draft=frame.getByRole('textbox',{name:'剧本正文'});
  await draft.fill('场景一　窗边 · 内 · 日\n\n她翻过一张纸。\n小林：先听。');
  await draft.press('End');
  await frame.getByRole('button',{name:'台词缩进',exact:true}).click();
  assert.match(await draft.inputValue(),/\n    小林：先听。$/);
  assert(await node('story-open').isVisible());
  await frame.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const finished=await state();
  const fittedSizes=value=>value.nodes.filter(n=>n.storyFit).map(({id,w,h})=>({id,w,h}));
  assert(await frame.evaluate(()=>persist()));
  const stored=await(await fetch(url+'/api/boards/story')).json();
  assert.deepEqual(stored.edges,initial.edges);
  assert.equal(stored.nodes.find(n=>n.id===inserted.id).storyParent,folder.id);
  assert.deepEqual(stored.storyDrafts,finished.drafts);
  await page.reload();
  await page.waitForFunction(()=>pane(current())?.state()?.boardId==='story'&&!pane(current()).state().loading);
  frame=await activeFrame();
  draft=frame.getByRole('textbox',{name:'剧本正文'});
  await frame.waitForFunction(()=>board?.nodes.some(n=>n.id==='story-light')&&!loading);
  await draft.waitFor();
  assert.equal(await draft.inputValue(),finished.drafts[0].text);
  await frame.waitForFunction(()=>[...document.querySelectorAll('#nodes .story-auto img')].every(img=>img.naturalWidth));
  await frame.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.deepEqual(fittedSizes(await state()),fittedSizes(finished));
  const clipped=await frame.locator('#nodes .story-auto .edit-scroll').evaluateAll(areas=>
   areas.filter(area=>area.scrollHeight>area.clientHeight+1)
    .map(area=>[area.closest('.node').dataset.id,area.clientHeight,area.scrollHeight]));
  assert.deepEqual(clipped,[],'the title, paragraph and the full images should fit after reopening');
  await draft.press('End');await draft.press('Enter');await draft.press('End');
  await draft.press('Backspace');
  await draft.press('Backspace');
  await page.keyboard.insertText('继续写。');
  assert(await frame.evaluate(()=>persist()));
  assert.match((await(await fetch(url+'/api/boards/story')).json()).storyDrafts[0].text,/继续写。$/);
  await parent('story-light','story-middle');
  console.log('Folder image, simultaneous script, durable save and continuing after reload verified');

  await page.evaluate(()=>openBoard('legacy','right',{id:'legacy',name:'旧白板'}));
  const old=await(await page.evaluateHandle(()=>frames.get(current('right').id))).asElement().contentFrame();
  await old.waitForFunction(()=>boardId==='legacy'&&!loading&&window.whiteboardStory);
  await old.locator('#nodes>.node[data-id=old-paper]').dblclick();
  await old.locator('#title').fill('旧内容继续编辑');
  assert(await old.evaluate(()=>persist()));
  const legacy=await(await fetch(url+'/api/boards/legacy')).json();
  assert.equal(legacy.nodes[1].title,'旧内容继续编辑');
  assert.equal(legacy.nodes[1].w,260);
  assert.equal(await currentParent('story-light'),'story-middle');
  assert.deepEqual(errors,[]);
  console.log('Existing note remains editable and saves without changing the other split pane');

  // Exercise one continuous pointer gesture across three top-level Parts, including
  // a narrow pane in which the third Part is only partly on screen.
  const triplePart=(id,title,storyOrder,storyParent)=>({id,type:'frame',storyRole:'part',title,storyOrder,storyParent,x:0,y:0,w:112,h:42});
  const tripleCard=(id,storyParent,w)=>({id,type:'note',title:id,storyParent,x:0,y:0,w,h:100,body:'给定内容',sizeMode:'manual'});
  const longTitle='窗边的第二次回望与开场的光线和脚步声再次呼应';
  for(const width of [1360,420,320]){
   const id='three-'+width;
   const narrow=width<=420,split=width===420;
   const original=[
    triplePart('scene-a','开门',0),triplePart('scene-b','过道',1),
    triplePart('scene-c',longTitle,2),
    tripleCard('从开门开始','scene-a',80),tripleCard('窗边素材','scene-c',174)
   ];
   const edges=[{id:'cut-between-siblings',from:'从开门开始',to:'窗边素材',label:'前后照应'}];
   const cameraX=narrow?width/3:140;
   await fixture(id,{...empty,nodes:original,edges,storyOrigin:{x:0,y:0},view:{x:cameraX,y:150,z:narrow?.62:1}});
   const peerPage=await browser.newPage({viewport:{width:split?width*2:width,height:690},reducedMotion:'reduce'});
   const peerErrors=[];
   peerPage.on('pageerror',error=>peerErrors.push(error.message));
   const startBoard=await peerPage.goto(url+'/?board='+id);
   assert(startBoard.ok());
   await peerPage.waitForFunction(value=>pane(current())?.state()?.boardId===value&&!pane(current()).state().loading,id);
   const peerFrame=await(await peerPage.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
   if(split){
    await peerPage.locator('#splitToggle').click();
    await peerFrame.waitForFunction(width=>canvas.clientWidth===width,width);
    assert(await peerPage.locator('.right-empty').isVisible());
   }
   const peerCanvas=await peerFrame.locator('#canvas').boundingBox();
   const titleRect=scene=>peerFrame.locator('[data-id="'+scene+'"]').boundingBox();
   if(narrow){
    // Pan the actual canvas until just the leading portion of C is in reach.
    // Owned artwork can change column widths without changing this scenario.
    const last=await titleRect('scene-c'),right=peerCanvas.x+peerCanvas.width;
    const delta=right-Math.min(42,last.width*.24)-last.x;
    if(Math.abs(delta)>3){
     const x=delta<0?right-20:peerCanvas.x+20,y=peerCanvas.y+peerCanvas.height*.72;
     assert(x+delta>peerCanvas.x&&x+delta<right,'the setup pan stays inside this pane');
     await peerPage.mouse.move(x,y);
     await peerPage.mouse.down({button:'right'});
     await peerPage.mouse.move(x+delta,y,{steps:8});
     await peerPage.mouse.up({button:'right'});
    }
   }
   const [a,b,c]=await Promise.all(['scene-a','scene-b','scene-c'].map(titleRect));
   if(narrow){
    const right=peerCanvas.x+peerCanvas.width;
    assert(a.x+a.width*.28>peerCanvas.x&&b.x+b.width<right&&c.x+4<right&&c.x+c.width/2>right,
     'A and B are reachable and part of C, but not its center, is visibly inside this pane');
   }
   const feedback=peerFrame.locator('.story-drop-status');
   const cue=peerFrame.locator('.story-nest-slot:visible');
   const edgePath=peerFrame.locator('[data-edge=cut-between-siblings] .connector-line');
   const pathBefore=await edgePath.getAttribute('d');
   const readSiblings=()=>peerFrame.evaluate(()=>board.nodes.filter(n=>n.storyRole==='part'&&!n.storyParent)
    .sort((a,b)=>a.storyOrder-b.storyOrder).map(n=>n.id));
   await peerPage.mouse.move(a.x+a.width*.28,a.y+a.height*.27);
   await peerPage.mouse.down();
   if(split)assert(await peerFrame.evaluate(()=>gesture?.type==='story'&&gesture.node.id==='scene-a'));
   const rowY=b.y+b.height*.35;
   const sweep=(x,y=rowY)=>peerPage.mouse.move(x,y,{steps:12});
   await sweep(b.x+b.width*.24);
   assert.match(await feedback.textContent(),/插在「过道」前/);
   await sweep(b.x+b.width*.8);
   assert.match(await feedback.textContent(),/插在「过道」后/);
   assert.notEqual(await edgePath.getAttribute('d'),pathBefore);
   if(narrow){
    const projected=await titleRect('scene-b'),hint=await cue.boundingBox();
    const dipsTo=b.y+b.height+12;
    assert(hint.y>=projected.y+projected.height+16||hint.y+hint.height<=projected.y,
     'the nesting cue leaves room for pointer drift at any zoom');
    await sweep(b.x+b.width*.8,dipsTo);
    assert.equal(await peerFrame.locator('.story-nest-slot.is-active:visible').count(),0);
    assert.match(await feedback.textContent(),/^移到顶层/);
    await sweep(b.x+b.width*.8);
    assert.match(await feedback.textContent(),/插在「过道」后/);
   }
   if(!narrow){
    // Count calls in the real page script without stubbing the layout or renderer.
    const profiler=await peerPage.context().newCDPSession(peerPage);
    await profiler.send('Profiler.enable');
    await profiler.send('Profiler.startPreciseCoverage',{callCount:true,detailed:false});
    try{
     await profiler.send('Profiler.takePreciseCoverage');
     const tracker=peerFrame.locator('[data-story-owner=scene-a] .story-stem');
     const settled=await titleRect('scene-b');
     const movingEdges=new Set(),movingStems=new Set();
     for(let i=1;i<=12;i++){
      await peerPage.mouse.move(b.x+b.width*.8+i/2,rowY+i/5);
      assert.match(await feedback.textContent(),/插在「过道」后/);
      movingEdges.add(await edgePath.getAttribute('d'));
      movingStems.add(await tracker.getAttribute('d'));
     }
     assert.deepEqual(await titleRect('scene-b'),settled);
     assert.equal(movingEdges.size,12);
     assert.equal(movingStems.size,12);
     const {result}=await profiler.send('Profiler.takePreciseCoverage');
     const calls=(file,name)=>result.filter(script=>script.url.endsWith('/'+file))
      .flatMap(script=>script.functions).filter(fn=>fn.functionName===name)
      .reduce((total,fn)=>total+fn.ranges[0].count,0);
     assert.equal(calls('story-workbench.js','updateDrag'),12);
     assert.equal(calls('story-layout.js','layout'),0,'pointer motion within one insertion slot must reuse its layout');
     assert.equal(calls('story-workbench.js','nestCueY'),0,'the nesting cue must keep its position within the slot');
     console.log('12 in-slot pointer moves: 0 full Part layouts, 12 distinct edge and stem positions');
    }finally{
     await profiler.send('Profiler.stopPreciseCoverage');
     await profiler.detach();
    }
   }
   await sweep((b.x+b.width+c.x)/2);
   assert.equal(await feedback.textContent(),'移到顶层，插在「'+longTitle+'」前');
   const cOnScreen=Math.min(c.x+c.width*.83,peerCanvas.x+peerCanvas.width-4);
   assert(cOnScreen>c.x&&cOnScreen<c.x+c.width);
   await sweep(cOnScreen);
   const offer=await cue.boundingBox();
   assert(offer&&offer.x>=peerCanvas.x&&offer.x+offer.width<=peerCanvas.x+peerCanvas.width,'the named nest target must remain inside the canvas');
   const feedbackRect=await feedback.boundingBox();
   assert(feedbackRect.x>=peerCanvas.x&&feedbackRect.x+feedbackRect.width<=peerCanvas.x+peerCanvas.width);
   assert.equal(await cue.getAttribute('data-story-target'),'scene-c');
   assert.equal(await peerFrame.locator('.story-nest-slot.is-active:visible').count(),0);
   assert.deepEqual(await readSiblings(),['scene-a','scene-b','scene-c']);
   if(narrow){
    if(!split)assert(c.x+c.width/2>peerCanvas.x+peerCanvas.width,'the target center is intentionally outside the pane');
    await sweep(offer.x+offer.width/2,offer.y+offer.height/2);
    assert.match(await feedback.textContent(),new RegExp('放入 '+longTitle));
    await sweep(cOnScreen);
    assert.equal(await peerFrame.locator('.story-nest-slot.is-active:visible').count(),0,
     'returning to the row backs out of nesting before release');
    const reoffered=await cue.boundingBox();
    await sweep(reoffered.x+reoffered.width/2,reoffered.y+reoffered.height/2);
    assert.match(await feedback.textContent(),new RegExp('放入 '+longTitle));
    if(process.env.STORY_PROOF)await peerPage.screenshot({path:process.env.STORY_PROOF+'-narrow-drop.png'});
    await peerPage.mouse.up();
    assert.equal(await peerFrame.evaluate(()=>board.nodes.find(n=>n.id==='scene-a').storyParent),'scene-c');
   }else{
    assert.equal(await feedback.textContent(),'移到顶层，插在「'+longTitle+'」后');
    await peerPage.mouse.up();
    assert.deepEqual(await readSiblings(),['scene-b','scene-c','scene-a']);
   }
   await peerPage.keyboard.press('Control+z');
   assert.deepEqual(await readSiblings(),['scene-a','scene-b','scene-c']);
   assert.deepEqual(await peerFrame.evaluate(()=>clone(board.edges)),edges);
   if(narrow){
    const originalAnchor=await titleRect('scene-b'),edge=peerCanvas.x+peerCanvas.width;
    const delta=edge-24-originalAnchor.x-originalAnchor.width;
    const grip=delta<0?edge-18:peerCanvas.x+18,gripY=peerCanvas.y+peerCanvas.height*.6;
    await peerPage.mouse.move(grip,gripY);
    await peerPage.mouse.down({button:'right'});
    await sweep(grip+delta,gripY);
    await peerPage.mouse.up({button:'right'});
    const reference=await titleRect('scene-b');
    assert(Math.abs(reference.x+reference.width-(edge-24))<2);
    const snapshot=()=>peerFrame.evaluate(()=>({nodes:clone(board.nodes),view:clone(view()),history:history.length}));
    const before=await snapshot(),dialog=peerFrame.locator('#dialog'),name=dialog.locator('#nameInput');
    const openInsertion=async()=>{
     await peerFrame.locator('[data-id=scene-b] h3').click({button:'right'});
     await peerFrame.getByRole('menuitem',{name:'在后面新建 Part',exact:true}).click();
     assert.equal(await name.evaluate(el=>el===document.activeElement),true);
    };
    await openInsertion();
    await name.fill('取消的段落');
    await name.press('Escape');
    assert.equal(await dialog.isVisible(),false);
    assert.deepEqual(await snapshot(),before,'Escape must preserve the order, camera and Undo');
    await openInsertion();
    await name.fill('过道后的新段');
    await name.dispatchEvent('keydown',{key:'Enter',code:'Enter',isComposing:true});
    assert(await dialog.isVisible(),'IME confirmation leaves the Part name dialog open');
    await name.press('Enter');
    assert.equal(await dialog.isVisible(),false,'Enter in the name field confirms the insertion');
    const result=await snapshot(),inserted=result.nodes.find(n=>n.title==='过道后的新段');
    assert(inserted&&!inserted.storyParent);
    assert.deepEqual(await readSiblings(),['scene-a','scene-b',inserted.id,'scene-c']);
    assert.equal(result.view.z,before.view.z);
    assert.equal(result.view.y,before.view.y);
    const settled=await titleRect(inserted.id),anchor=await titleRect('scene-b');
    assert(anchor.x>=peerCanvas.x&&settled.x+settled.width<=edge);
    assert(Math.abs(settled.x+settled.width-(edge-16))<2,'reveal the new title with the smallest horizontal shift');
    assert(result.history===before.history+1);
    await peerPage.keyboard.press('Control+z');
    const restored=await snapshot();
    assert.deepEqual(restored.nodes,before.nodes);
    assert.deepEqual(restored.view,before.view);
    assert.deepEqual(await titleRect('scene-b'),reference);
    await peerFrame.locator('[data-id=scene-b] h3').click({button:'right'});
    await peerFrame.getByRole('menuitem',{name:'前移一位',exact:true}).click();
    assert.deepEqual(await readSiblings(),['scene-b','scene-a','scene-c']);
    assert(await peerFrame.evaluate(()=>persist()));
    const saved=await(await fetch(url+'/api/boards/'+id)).json();
    assert.equal(saved.nodes.find(n=>n.id==='scene-b').storyParent??null,null);
    assert.equal(saved.nodes.find(n=>n.id==='scene-b').storyOrder,0);
    assert.deepEqual(saved.edges,edges);
    await peerPage.keyboard.press('Control+z');
    assert.deepEqual((await snapshot()).nodes,before.nodes);
    if(split)assert(await peerPage.locator('.right-empty').isVisible());
   }
   if(!narrow){
    const bottom=peerCanvas.y+peerCanvas.height;
    const dock=await peerFrame.locator('#creationDock').boundingBox();
    assert(dock);
    for(const position of ['top','dock','bottom']){
     const desired={top:peerCanvas.y+6,dock:dock.y-c.height-8,bottom:bottom-c.height-9}[position];
     const delta=desired-(await titleRect('scene-c')).y;
     const steps=Math.ceil(Math.abs(delta)/300);
     const gripY=delta>0?peerCanvas.y+80:bottom-80;
     for(let i=0;i<steps;i++){
      await peerPage.mouse.move(peerCanvas.x+15,gripY);
      await peerPage.mouse.down({button:'right'});
      await sweep(peerCanvas.x+15,gripY+delta/steps);
      await peerPage.mouse.up({button:'right'});
     }
     const source=await titleRect('scene-a'),target=await titleRect('scene-c');
     assert(Math.abs(target.y-desired)<2,'the actual pan brings the title to the viewport edge');
     await peerPage.mouse.move(source.x+source.width*.28,source.y+source.height*.35);
     await peerPage.mouse.down();
     await sweep(target.x+target.width*.2,target.y+target.height*.35);
     assert.equal(await feedback.textContent(),'移到顶层，插在「'+longTitle+'」前');
     const offer=await cue.boundingBox();
     assert(offer&&offer.y>=peerCanvas.y&&offer.y+offer.height<=bottom,
      'the nest target must be fully visible with the Part at the '+position);
     const anchor=await titleRect('scene-c');
     assert(position==='top'?offer.y>anchor.y+anchor.height:offer.y+offer.height<anchor.y);
     const notice=await feedback.boundingBox();
     assert(position==='top'?notice.y>anchor.y+anchor.height:notice.y+notice.height<offer.y,
      'the feedback must leave the active edge and Part unobstructed');
     const horizontallyOverDock=offer.x<dock.x+dock.width&&offer.x+offer.width>dock.x;
     if(position==='dock'){
      const normalCueTop=anchor.y+anchor.height+4;
      assert(horizontallyOverDock&&normalCueTop<dock.y+dock.height&&normalCueTop+offer.height>dock.y&&normalCueTop+offer.height<bottom,
       'the usual cue fits the canvas but would overlap the toolbar');
     }
     assert(!horizontallyOverDock||offer.y+offer.height<=dock.y||offer.y>=dock.y+dock.height,
      'the creation toolbar cannot cover the nest target');
     await sweep(offer.x+offer.width/2,offer.y+offer.height/2);
     assert.match(await feedback.textContent(),new RegExp('放入 '+longTitle));
     if(process.env.STORY_PROOF)await peerPage.screenshot({path:process.env.STORY_PROOF+'-'+position+'-edge.png'});
     if(position==='bottom'){
      await peerPage.mouse.up();
      assert.equal(await peerFrame.evaluate(()=>board.nodes.find(n=>n.id==='scene-a').storyParent),'scene-c');
      await peerPage.keyboard.press('Control+z');
     }else{
      await peerPage.keyboard.press('Escape');
      await peerPage.mouse.up();
     }
     assert.deepEqual(await readSiblings(),['scene-a','scene-b','scene-c']);
    }
    console.log('Canvas edges and creation toolbar: reachable nest target, cancellation and undo verified');
   }
   assert.deepEqual(peerErrors,[]);
   await peerPage.close();
  }
  console.log('Three top-level Parts: insertion cues and undo verified at 1360, in a 420-wide split pane, and at 320 pixels');

  const denseParts=[
   triplePart('dense-a','窗',0),
   triplePart('dense-b','从声音认出走廊后面的房间',1),
   triplePart('dense-inner','回望',0,'dense-b'),
   triplePart('dense-c','尾声之前',2)
  ];
  const denseImage=await page.evaluate(()=>{
   const drawing=document.createElement('canvas');
   drawing.width=160;drawing.height=84;
   const brush=drawing.getContext('2d');
   brush.fillStyle='#354a40';brush.fillRect(0,0,160,84);
   brush.fillStyle='#eee1b6';brush.fillRect(47,12,62,60);
   brush.fillStyle='#354a40';brush.fillRect(76,12,4,60);
   return drawing.toDataURL();
  });
  const denseCards=[
   {...tripleCard('画面','dense-a',180),type:'image',image:denseImage,h:154,body:''},
   {...tripleCard('声音','dense-inner',140),body:'她听见窗帘轻微的一响。那一声延续到没有画面的地方。'},
   tripleCard('静','dense-c',72)
  ];
  const denseEdges=[{id:'dense-return',from:'画面',to:'声音',label:'听见后再看见'}];
  await fixture('dense-story',{...empty,nodes:[...denseParts,...denseCards],edges:denseEdges,
   storyOrigin:{x:0,y:0},view:{x:237,y:166,z:.48}});
  const densePage=await browser.newPage({viewport:{width:840,height:650},reducedMotion:'reduce'});
  await densePage.addInitScript(()=>{
   if(localStorage.getItem('creative-appearance-v1')===null)
    localStorage.setItem('creative-appearance-v1',JSON.stringify({preset:'archive-paper'}));
  });
  await densePage.goto(url+'/?board=dense-story');
  await densePage.waitForFunction(()=>pane(current())?.state()?.boardId==='dense-story'&&pane(current())?.state()?.loading===false);
  const denseFrame=await(await densePage.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
  await densePage.locator('#splitToggle').click();
  await denseFrame.waitForFunction(()=>canvas.clientWidth===420&&document.documentElement.dataset.appearance==='archive-paper');
  const densePart=id=>denseFrame.locator('#nodes > .node[data-id="'+id+'"]');
  const denseFeedback=denseFrame.locator('.story-drop-status');
  const densePath=denseFrame.locator('[data-edge=dense-return] .connector-line');
  await denseFrame.waitForFunction(()=>[...document.querySelectorAll('[data-id="画面"] img')].some(img=>img.naturalWidth===160));
  const beforeDensePath=await densePath.getAttribute('d');
  const denseBefore=await denseFrame.evaluate(()=>clone({nodes:board.nodes,edges:board.edges,steps:history.length}));
  const denseSource=await densePart('dense-a').boundingBox(),denseTarget=await densePart('dense-b').boundingBox();
  await densePage.mouse.move(denseSource.x+denseSource.width*.57,denseSource.y+9);
  await densePage.mouse.down();
  await densePage.mouse.move(denseTarget.x+denseTarget.width*.60,denseTarget.y+9,{steps:12});
  assert.match(await denseFeedback.textContent(),/插在「从声音认出走廊后面的房间」后/);
  assert.notEqual(await densePath.getAttribute('d'),beforeDensePath);
  if(process.env.STORY_PROOF)await densePage.screenshot({path:process.env.STORY_PROOF+'-dense-part.png'});
  const geometry=await denseFrame.evaluate(()=>{
   const guide=document.querySelector('.story-insert-guide'),stripe=guide.getBoundingClientRect();
   const lifted=document.querySelector('.story-dragged[data-id=dense-a]'),moving=lifted.getBoundingClientRect();
   const x=stripe.left+stripe.width/2,y=moving.top+moving.height/2;
   // Remove hit-test transparency briefly to check the painted stacking.
   guide.style.pointerEvents=lifted.style.pointerEvents='auto';
   try{
    return {width:stripe.width,overlap:x>moving.left&&x<moving.right,front:document.elementFromPoint(x,y)===guide};
   }finally{
    guide.style.pointerEvents=lifted.style.pointerEvents='';
   }
  });
  assert(geometry.overlap,'the lifted Part covers the same point as the insertion guide');
  assert(geometry.width>=2.9&&geometry.front,'the insertion line stays legible and in front of the lifted Part');
  const denseOffer=denseFrame.locator('.story-nest-slot[data-story-target=dense-b]');
  const denseLabel=denseFrame.locator('[data-edge=dense-return] text');
  const [offerBox,cardTitle,relationLabel]=await Promise.all([denseOffer.boundingBox(),
   densePart('声音').locator('[data-preview-id=title]').boundingBox(),denseLabel.boundingBox()]);
  assert(offerBox&&cardTitle&&relationLabel);
  const meet=(a,b)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y;
  assert(!meet(offerBox,cardTitle)&&!meet(offerBox,relationLabel),'the nesting cue should leave the visible card title and relationship label readable');
  await densePage.mouse.move(denseTarget.x+denseTarget.width*.63,denseTarget.y+10,{steps:5});
  assert.deepEqual(await denseOffer.boundingBox(),offerBox,'the cue must stay put while the connection moves');
  await densePage.mouse.move(offerBox.x+offerBox.width/2,offerBox.y+offerBox.height/2,{steps:14});
  assert.equal(await denseOffer.evaluate(el=>el.classList.contains('is-active')),true);
  assert.match(await denseFeedback.textContent(),/放入 从声音认出走廊后面的房间/);
  assert.deepEqual(await denseFrame.evaluate(()=>clone({nodes:board.nodes,edges:board.edges,steps:history.length})),denseBefore);
  await densePage.keyboard.press('Escape');
  await densePage.mouse.up();
  assert.equal(await denseFrame.locator('.story-insert-guide:visible').count(),0);
  assert.deepEqual(await denseFrame.evaluate(()=>clone({nodes:board.nodes,edges:board.edges,steps:history.length})),denseBefore);
  assert.equal(await densePath.getAttribute('d'),beforeDensePath);
  await densePage.mouse.move(denseSource.x+denseSource.width*.57,denseSource.y+9);
  await densePage.mouse.down();
  await densePage.mouse.move(denseTarget.x+denseTarget.width*.60,denseTarget.y+9,{steps:12});
  await densePage.mouse.move(offerBox.x+offerBox.width/2,offerBox.y+offerBox.height/2,{steps:14});
  await densePage.mouse.up();
  assert.deepEqual(await denseFrame.evaluate(()=>({
   scene:board.nodes.find(node=>node.id==='dense-a').storyParent,
   image:board.nodes.find(node=>node.id==='画面').storyParent,edges:clone(board.edges)
  })),{scene:'dense-b',image:'dense-a',edges:denseEdges});
  await densePage.keyboard.press('Control+z');
  assert.deepEqual(await denseFrame.evaluate(()=>clone({nodes:board.nodes,edges:board.edges,steps:history.length})),denseBefore);
  await densePart('dense-b').locator('h3').click();
  await denseFrame.locator('.story-tools summary').click();
  const insertActions=denseFrame.getByRole('group',{name:'从声音认出走廊后面的房间',exact:true});
  await insertActions.getByRole('button',{name:'在后面新建 Part',exact:true}).click();
  await denseFrame.locator('#nameInput').fill('灯灭');
  await denseFrame.locator('#nameInput').press('Enter');
  assert(await denseFrame.evaluate(()=>{
   const part=board.nodes.find(node=>node.title==='灯灭');
   return part&&!part.storyParent&&part.storyOrder===2;
  }));
  assert.deepEqual(await denseFrame.evaluate(()=>clone(board.edges)),denseEdges);
  await densePage.keyboard.press('Control+z');
  assert.deepEqual(await denseFrame.evaluate(()=>clone({nodes:board.nodes,edges:board.edges,steps:history.length})),denseBefore);
  await densePage.close();
  console.log('Dense archive layout at 48%: insertion line, clear and stable nesting cue, live relationship, cancellation, undo and relative insertion verified');

  const overlaps=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y;
  for(const width of [320,1360]){
   const id='free-inspiration-'+width;
   const occupied={id:'occupied',type:'note',title:'正在写的卡',body:'原有记录',sizeMode:'manual',x:width/2-145,y:218,w:280,h:182};
   const reference={id:'free-reference',type:'note',title:'先放在这里',sizeMode:'manual',x:width/2-75,y:86,w:142,h:67};
   const edges=[{id:'existing-relationship',from:'free-reference',to:'occupied',label:'已写好的联系'}];
   await fixture(id,{...empty,nodes:[occupied,reference],edges,view:{x:0,y:0,z:1}});
   const freePage=await browser.newPage({viewport:{width,height:740},reducedMotion:'reduce'});
   await freePage.goto(url+'/?board='+id);
   await freePage.waitForFunction(id=>pane(current())?.state()?.boardId===id&&!pane(current()).state().loading,id);
   const freeFrame=await(await freePage.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
   const snapshot=()=>freeFrame.evaluate(async()=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    return {nodes:clone(board.nodes),edges:clone(board.edges),history:history.length,zoom:view().z};
   });
   const before=await snapshot();
   assert(await freeFrame.evaluate(()=>whiteboardStoryLayout.contains(board.nodes[0],center())),
    'the natural center is already occupied');
   const openNew=async()=>{
    await freeFrame.locator('.story-tools summary').click();
    await freeFrame.getByRole('button',{name:'新建灵感卡',exact:true}).click();
    const field=freeFrame.locator('#nodes .node.active #title');
    await field.waitFor();
    assert(await field.evaluate(el=>document.activeElement===el));
    const state=await snapshot(),created=state.nodes.at(-1);
    assert.equal(created.storyFit,true);
    assert(created.w>=240&&created.h>=120,'a new blank card has room to write');
    assert.equal(created.storyParent,undefined);
    assert.equal(state.history,before.history+1);
    assert.deepEqual(state.nodes.slice(0,-1),before.nodes);
    assert.deepEqual(state.edges,before.edges);
    assert(before.nodes.every(paper=>!overlaps(paper,created)),
     'the new card must start in free space instead of covering an existing note');
    const title=await field.boundingBox(),canvasBox=await freeFrame.locator('#canvas').boundingBox();
    assert(title.x>=canvasBox.x&&title.x+title.width<=canvasBox.x+canvasBox.width&&
     title.y>=canvasBox.y&&title.y+title.height<=canvasBox.y+canvasBox.height,'the title must be visible when the caret arrives');
    return field;
   };
   await openNew();
   await freePage.keyboard.press('Escape');
   assert.equal(await freeFrame.locator('#nodes .node.active #title').count(),0);
   await freePage.keyboard.press('Control+z');
   assert.deepEqual(await snapshot(),before);
   const field=await openNew(),blank=(await snapshot()).nodes.at(-1);
   await field.fill('静');
   const writing=(await snapshot()).nodes.at(-1);
   assert.deepEqual([writing.w,writing.h],[blank.w,blank.h],'the sheet holds still under the caret');
   await field.fill('另一条线索');
   await freeFrame.locator('#nodes .node.active #body').fill('可以晚一点再决定放在哪。');
   await freeFrame.locator('#inlineDone').click();
   const result=await snapshot(),created=result.nodes.at(-1);
   assert.equal(created.title,'另一条线索');
   assert.equal(created.body,'可以晚一点再决定放在哪。');
   assert.deepEqual(result.nodes.slice(0,-1),before.nodes);
   assert(before.nodes.every(paper=>!overlaps(paper,created)));
   assert.equal(result.zoom,before.zoom);
   assert(await freeFrame.evaluate(()=>persist()));
   const saved=await(await fetch(url+'/api/boards/'+id)).json();
   assert.deepEqual(saved.nodes,result.nodes);
   assert.deepEqual(saved.edges,before.edges);
   await freeFrame.locator('.story-tools summary').click();
   await freeFrame.getByRole('button',{name:'新建灵感卡',exact:true}).click();
   await freeFrame.locator('#nodes .node.active #title').fill('静');
   await freeFrame.locator('#inlineDone').click();
   await freeFrame.waitForFunction(()=>board.nodes.at(-1).title==='静'&&board.nodes.at(-1).w<110);
   await freePage.close();
  }
  console.log('New independent card starts clear of nearby notes with keyboard focus, a clean Undo and durable text at 320 and 1360 pixels');
 }finally{
  if(browser)await browser.close();
  if(server.exitCode===null){server.kill();await new Promise(resolve=>server.once('exit',resolve))}
  // Delete only this run's exact new directory beside the OS temp files.
  const temp=await fs.realpath(os.tmpdir()),resolved=await fs.realpath(data);
  assert.equal(path.dirname(resolved).toLowerCase(),temp.toLowerCase());
  assert(path.basename(resolved).startsWith('wb-story-'));
  await fs.rm(resolved,{recursive:true,force:true});
 }
}
run().catch(error=>{console.error(error);process.exitCode=1});
