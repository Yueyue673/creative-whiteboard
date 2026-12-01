const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {chromium} = require('playwright');

async function exercise(page, base) {
  const mouse = page.mouse;
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/?board=wind');
  await page.waitForFunction(() => pane(current())?.state()?.boardId === 'wind' && !pane(current()).state().loading);
  let frame = await (await page.evaluateHandle(() => frames.get(current().id))).asElement().contentFrame();
  const node = id => frame.locator('#nodes > [data-id="' + id + '"]');
  const portrait = node('portrait').locator('.edit-scroll img').first();
  await portrait.evaluate(image => image.decode());
  // Wait for two identical frames after the decoded image has been fitted.
  await frame.waitForFunction(() => {
    const photo = board.nodes.find(n => n.id === 'portrait');
    return photo.w > 0 && photo.h > photo.w && photo.x > 0;
  });
  await frame.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  const point = async (locator, fx=.5, fy=.5) => {
    const b = await locator.boundingBox();
    assert(b, 'pointer target must be visible');
    return [b.x + b.width * fx, b.y + b.height * fy];
  };
  const heading = id => node(id).locator('h3');
  const boardState = () => frame.evaluate(() => clone({nodes:board.nodes,edges:board.edges}));
  const screenshot = async name => {
    if (process.env.STORY_SKELETON_PROOF) await page.screenshot({path:path.join(process.env.STORY_SKELETON_PROOF,name+'.png')});
  };
  await mouse.move(8,8);
  assert.equal(await frame.evaluate(()=>selected.size),0,'compare the resting boards without a selection');
  if (process.env.STORY_SKELETON_PROOF) await fs.mkdir(process.env.STORY_SKELETON_PROOF,{recursive:true});
  await screenshot(process.env.STORY_SKELETON_STAGE || 'current');
  const initial = await boardState();
  assert.equal(initial.edges.find(e => e.id === 'echo').to,'ending');
  if(process.env.STORY_SKELETON_STAGE==='before'){
    assert.deepEqual(errors,[]);
    console.log('Captured the baseline with the same board, selection, viewport and zoom.');
    return;
  }
  await mouse.click(...await point(heading('first'), .45));
  await mouse.move(8,8);
  const move = coordinates => mouse.move(...coordinates,{steps:12});
  const headerPoint = async (id, fx=.4) => {
    const b = await node(id).boundingBox();
    return [b.x+b.width*fx, b.y+Math.min(16,b.height/2)];
  };
  const start = async id => {
    await mouse.move(...await headerPoint(id));
    await mouse.down();
  };
  const preview = frame.locator('.story-drop-status');
  const guide = frame.locator('.story-insert-guide');
  const getNode = (state,id) => state.nodes.find(n=>n.id===id);
  const word=await node('wind').boundingBox();
  assert(word.width<=100&&word.height<word.width,'one-word card retains a compact reading footprint: '+JSON.stringify(word));
  const wordTitle=node('wind').locator('[data-preview-id="title"]');
  assert.equal(await wordTitle.evaluate(el=>getComputedStyle(el).backgroundImage),'none','a one-word card needs no second ruled line');
  const echoPath = () => frame.locator('[data-edge=echo] .connector-line').getAttribute('d');
  const geometry = id => frame.evaluate(id => {
    const part = document.querySelector('#nodes>[data-id="'+id+'"]');
    const owner = document.querySelector('[data-story-owner="'+id+'"]');
    const hub = owner.querySelector('.story-hub');
    const marker=hub.getBoundingClientRect(),box=part.getBoundingClientRect();
    const stem=owner.querySelector('.story-stem');
    const start=stem.getPointAtLength(0).matrixTransform(stem.getScreenCTM());
    return {
      x:+hub.getAttribute('cx'), y:+hub.getAttribute('cy'),
      dx:Math.round((+hub.getAttribute('cx')-parseFloat(part.style.left)-parseFloat(part.style.width)/2)*100)/100||0,
      dy:Math.round((+hub.getAttribute('cy')-parseFloat(part.style.top)-parseFloat(part.style.height))*100)/100,
      centered:marker.width>0&&Math.abs(marker.x+marker.width/2-(box.x+box.width/2))<.75&&Math.abs(start.x-(box.x+box.width/2))<.75&&Math.abs(start.y-box.bottom)<.75,
      branches:[...owner.querySelectorAll('[data-story-card]')].map(p=>p.dataset.storyCard).sort()
    };
  },id);
  const nest = async id => {
    await move(await headerPoint(id));
    assert.match(await preview.innerText(),/插在|放在此处/);
    const slot = frame.locator('.story-nest-slot[data-story-target="'+id+'"]');
    await move(await point(slot));
    assert.equal(await slot.evaluate(el=>el.classList.contains('is-active')),true);
    assert.equal(await guide.isVisible(),false);
  };
  const cancel = async () => {
    await page.keyboard.press('Escape');
    await mouse.up();
    assert.equal(await preview.isVisible(),false);
  };
  const undo = () => page.keyboard.press('Control+z');
  const firstPath = await echoPath();
  const parts = state => ['opening','middle','ending','first','second'].map(id => {
    const {x,y,w,h}=getNode(state,id);
    return [id,x,y,w,h];
  });
  const verifyGroups = async (state,geometryFor=geometry) => {
    const parts=state.nodes.filter(n=>n.storyRole==='part');
    const cards=state.nodes.filter(n=>n.type!=='frame'&&parts.some(p=>p.id===n.storyParent));
    const overlaps=(a,b)=>a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h;
    const verticalOffsets=[];
    for(const owner of parts){
      const hub=await geometryFor(owner.id);
      assert(hub.centered&&Math.abs(hub.dx)<=.05,owner.id+' outlet is not centered at its visible bottom');
      verticalOffsets.push(hub.dy);
      const owned=cards.filter(c=>c.storyParent===owner.id);
      assert.deepEqual(hub.branches,owned.map(c=>c.id).sort());
      for(const c of owned){
        assert(c.x>=owner.x-.05&&c.x+c.w<=owner.x+owner.w+.05,c.id+' lies outside '+owner.id);
        assert(c.y>=owner.y+owner.h,c.id+' must appear below its Part');
      }
      const peers=parts.filter(p=>p.storyParent===owner.storyParent&&p.id!==owner.id);
      assert(peers.every(p=>!overlaps(p,owner)),owner.id+' collides with a sibling');
    }
    assert(verticalOffsets[0]>0&&verticalOffsets.every(y=>Math.abs(y-verticalOffsets[0])<=.05),'bottom outlets have a consistent short stem');
    for(const [index,c] of cards.entries())assert(cards.slice(index+1).every(other=>!overlaps(c,other)),c.id+' overlaps another owned card');
    const middle=getNode(state,'middle'), own=cards.filter(c=>c.storyParent===middle.id);
    const left=getNode(state,'first'), right=getNode(state,'second');
    assert(left.x===right.x&&left.y<right.y,'the children share an inset and stack downward');
    const childCards=cards.filter(card=>card.storyParent===left.id||card.storyParent===right.id);
    assert(childCards.every(card=>card.y+card.h<=middle.y+middle.h),'the parent encloses both child banks');
    assert(own.every(card=>card.y>=middle.y+middle.h),'the parent’s own bank remains below the full stack');
    const bankGeometry=await frame.evaluate(()=>{
      const bounds=el=>{const {x,y,width:w,height:h}=el.getBBox();return {x,y,w,h}};
      return [...document.querySelectorAll('[data-story-owner]')].flatMap(group=>{
        const bank=group.querySelector('.story-bank');
        if(!bank)return [];
        const lines=[...group.querySelectorAll('.story-branch,.story-trunk')].map(bounds);
        return [{id:group.dataset.storyOwner,box:bounds(bank),lines}];
      });
    });
    assert.deepEqual(bankGeometry.map(bank=>bank.id).sort(),[...new Set(cards.map(card=>card.storyParent))].sort());
    for(const [index,bank] of bankGeometry.entries()){
      const owner=getNode(state,bank.id);
      assert(bank.box.x>=owner.x-.05&&bank.box.x+bank.box.w<=owner.x+owner.w+.05);
      for(const line of bank.lines){
        assert(line.x>=owner.x-.05&&line.x+line.w<=owner.x+owner.w+.05,'a branch cannot enter the neighbouring Part');
      }
      for(const card of cards.filter(card=>card.storyParent===bank.id)){
        assert(card.x>=bank.box.x-.05&&card.x+card.w<=bank.box.x+bank.box.w+.05&&card.y>=bank.box.y&&
          card.y+card.h<=bank.box.y+bank.box.h,'the outline fully contains its cards');
      }
      assert(bankGeometry.slice(index+1).every(other=>!overlaps(bank.box,other.box)),'adjacent card groups stay separate');
    }
  };
  await verifyGroups(initial);
  // The label is drawn underneath the node layer. Any card covering it makes the text unreadable.
  const verifyLabel = async () => {
    const label = frame.locator('[data-edge=echo] text');
    assert.equal(await label.textContent(),'结尾回扣');
    const occluders=await label.evaluate(text=>{
      const r=text.getBoundingClientRect();
      if(r.width<=0||r.height<=0)return ['invisible label'];
      return [...document.querySelectorAll('#nodes>[data-id]')].filter(node=>{
        const b=node.getBoundingClientRect();
        return Math.min(r.right,b.right)>Math.max(r.left,b.left)&&Math.min(r.bottom,b.bottom)>Math.max(r.top,b.top);
      }).map(node=>node.dataset.id);
    });
    assert.deepEqual(occluders,[]);
  };
  await verifyLabel();
  const verifySoundRoute = async stage => {
    const route=await frame.locator('[data-edge=sound] .connector-line').evaluate(path=>{
      const bounds=id=>document.querySelector('#nodes>[data-id="'+id+'"]').getBoundingClientRect();
      const s=bounds('reference'),t=bounds('pause'),obstacle=bounds('portrait'),textCard=bounds('wind');
      const length=path.getTotalLength(),ctm=path.getScreenCTM();
      const at=n=>path.getPointAtLength(n).matrixTransform(ctm);
      const start=at(0),end=at(length),out=at(Math.min(2,length/4)),into=at(Math.max(0,length-2));
      // The application draws the line behind the cards. Inspect the actual SVG
      // in screen coordinates at most one CSS pixel apart, including the stroke.
      const scale=Math.max(Math.hypot(ctm.a,ctm.b),Math.hypot(ctm.c,ctm.d));
      const steps=Math.max(1,Math.ceil(length*scale)),halfStroke=parseFloat(getComputedStyle(path).strokeWidth)*scale/2;
      let blocked=0,blockedByText=0,reentersEndpoint=false;
      const intersects=(p,b)=>p.x>=b.left-halfStroke&&p.x<=b.right+halfStroke&&p.y>=b.top-halfStroke&&p.y<=b.bottom+halfStroke;
      const inside=(p,b)=>p.x>b.left+.5&&p.x<b.right-.5&&p.y>b.top+.5&&p.y<b.bottom-.5;
      for(let step=0;step<=steps;step++){
        const p=at(length*step/steps);
        if(intersects(p,obstacle))blocked++;
        if(intersects(p,textCard))blockedByText++;
        if(inside(p,s)||inside(p,t))reentersEndpoint=true;
      }
      const arrow=path.getAttribute('marker-end'),id=arrow?.match(/^url\(#([^)]*)\)$/)?.[1];
      const caption=path.parentElement.querySelector('text').getBoundingClientRect();
      return {
        path:path.getAttribute('d'),steps,blocked,blockedByText,reentersEndpoint,originError:Math.hypot(start.x-(s.left+s.right)/2,start.y-s.top),
        endError:Math.hypot(end.x-(t.left+t.right)/2,end.y-t.bottom),
        leavesTop:out.y<start.y,entersBottom:into.y>end.y,
        arrow,orientation:id&&document.getElementById(id)?.getAttribute('orient'),
        hitAligned:path.getAttribute('d')===path.parentElement.querySelector('.connector-hit').getAttribute('d'),
        captionClear:caption.width>0&&caption.height>0&&(caption.right<=obstacle.left||caption.left>=obstacle.right||caption.bottom<=obstacle.top||caption.top>=obstacle.bottom)
      };
    });
    if(process.env.STORY_SKELETON_ROUTE_TRACE){
      const state=await boardState();
      console.log(stage,JSON.stringify({route,boxes:state.nodes.map(({id,x,y,w,h})=>[id,x,y,w,h])}));
    }
    assert(route.steps>100,'the entire cross-Part line was sampled');
    assert(route.originError<1&&route.endError<1,'reference.top and pause.bottom must stay attached: '+JSON.stringify(route));
    assert(route.leavesTop&&route.entersBottom&&route.hitAligned,'the visible route uses the original port directions and hit area');
    assert.equal(route.arrow,'url(#connectorArrow)');
    assert.equal(route.orientation,'auto');
    assert.equal(route.blocked,0,route.blocked+' of '+(route.steps+1)+' drawn points on “提前半拍” intersect the portrait');
    assert.equal(route.blockedByText,0,'the line also clears the text card immediately beside the portrait');
    assert.equal(route.reentersEndpoint,false,stage+': the route must not double back through either endpoint card');
    assert(route.captionClear,'the relationship caption is clear of the portrait');
  };
  await verifySoundRoute('initial');
  const ink = async (selector,path) => frame.locator(selector).evaluate((group,path)=>({
    opacity:Number(getComputedStyle(group).opacity),width:parseFloat(getComputedStyle(group.querySelector(path)).strokeWidth)
  }),path);
  const echoInk=await ink('[data-edge=echo]','.connector-line');
  const soundInk=await ink('[data-edge=sound]','.connector-line');
  const firstInk=await ink('[data-story-owner=first]','.story-branch');
  const secondInk=await ink('[data-story-owner=second]','.story-branch');
  await mouse.click(8,152);
  await mouse.move(...await headerPoint('opening'));
  assert.equal(await frame.locator('[data-story-owner=opening]').evaluate(group=>group.classList.contains('story-line-related')),true);
  assert((await ink('[data-story-owner=second]','.story-branch')).opacity<1,
    'hover makes another Part’s wiring quieter without selecting a card');
  await mouse.move(8,152);
  const firstHub = await geometry('first');
  const peer = await node('second').boundingBox();
  const rightOfPeer = [peer.x+peer.width*.14,peer.y+peer.height*.8];
  await start('first');
  await move(rightOfPeer);
  assert(await guide.isVisible(),'sibling insertion has a visible resting place');
  assert.match(await preview.innerText(),/插在|调整顺序/);
  assert((await node('second').boundingBox()).y<peer.y-4,'peer makes room before release');
  assert.notEqual(await echoPath(),firstPath);
  const movingHub = await geometry('first');
  assert.deepEqual([movingHub.dx,movingHub.dy,movingHub.branches],[firstHub.dx,firstHub.dy,['light']]);
  assert.notEqual(movingHub.x,firstHub.x);
  if(process.env.STORY_SKELETON_STAGE==='after') await screenshot('sibling-preview');
  await cancel();
  assert.deepEqual(await boardState(),initial);
  assert.equal(await echoPath(),firstPath);
  await start('first');
  await move(rightOfPeer);
  await mouse.up();
  let state=await boardState();
  assert.equal(getNode(state,'first').storyParent,'middle');
  assert(getNode(state,'first').storyOrder>getNode(state,'second').storyOrder);
  assert.deepEqual(state.edges,initial.edges);
  await undo();
  assert.deepEqual(await boardState(),initial);

  await start('first');
  await nest('ending');
  if(process.env.STORY_SKELETON_STAGE==='after') await screenshot('nest-preview');
  await mouse.up();
  state=await boardState();
  assert.equal(getNode(state,'first').storyParent,'ending');
  assert.equal(getNode(state,'light').storyParent,'first');
  assert.deepEqual(state.edges,initial.edges);
  await undo();
  assert.deepEqual(await boardState(),initial);
  console.log('Verified live sibling gap, nested landing, Escape, one-step undo and child ownership.');

  const paperBefore=await node('paper').boundingBox(),openingStart=await node('opening').boundingBox();
  assert.equal(await heading('opening').evaluate(el=>getComputedStyle(el,'::before').content),'none',
    'a Part title has no automatic numeric prefix');
  await start('opening');
  await move(await headerPoint('middle',.48));
  const middleHeading=await headerPoint('middle',.48);
  await move(middleHeading);
  await move([middleHeading[0],middleHeading[1]+20]);
  assert.match(await preview.innerText(),/放入 展开/,'descending into the existing parent title nests a top-level Part');
  assert.equal(await guide.isVisible(),false);
  const paperDragging=await node('paper').boundingBox(),openingDragging=await node('opening').boundingBox();
  for(const axis of ['x','y'])
   assert(Math.abs((paperDragging[axis]-paperBefore[axis])-(openingDragging[axis]-openingStart[axis]))<1,
    'the owned card follows exactly while the Part is held');
  assert.deepEqual(await boardState(),initial);
  await mouse.up();
  state=await boardState();
  assert.equal(getNode(state,'opening').storyParent,'middle');
  assert.equal(getNode(state,'paper').storyParent,'opening');
  assert.deepEqual(getNode(state,'reference'),getNode(initial,'reference'));
  assert.deepEqual(state.edges,initial.edges);
  await undo();
  assert.deepEqual(await boardState(),initial);

  await start('opening');
  await move(await headerPoint('middle'));
  await move(await headerPoint('middle'));
  await frame.waitForFunction(()=>document.querySelector('.story-drop-status').textContent==='放入 展开',
    null,{timeout:2500});
  await mouse.up();
  assert.equal(getNode(await boardState(),'opening').storyParent,'middle');
  await undo();
  assert.deepEqual(await boardState(),initial);

  await mouse.click(...await headerPoint('opening'));
  await frame.getByText('创作节点',{exact:true}).click();
  await frame.getByRole('button',{name:'移入其他 Part',exact:true}).click();
  await frame.getByLabel('目标段落').selectOption('middle');
  await frame.getByRole('button',{name:'移入',exact:true}).click();
  assert.equal(getNode(await boardState(),'opening').storyParent,'middle');
  await frame.getByText('创作节点',{exact:true}).click();
  await frame.getByRole('button',{name:'移到上一级',exact:true}).click();
  assert.equal(getNode(await boardState(),'opening').storyParent??null,null);
  assert.equal(getNode(await boardState(),'paper').storyParent,'opening');
  await undo();
  assert.equal(getNode(await boardState(),'opening').storyParent,'middle');
  await undo();
  assert.deepEqual(await boardState(),initial);

  await mouse.click(...await headerPoint('middle',.35));
  const grip=node('middle').getByRole('button',{name:'上下拖动调节接头长度'});
  const gripPoint=await point(grip),stemBefore=await geometry('middle');
  const portraitBeforeStem=await node('portrait').boundingBox();
  await mouse.move(...gripPoint);await mouse.down();
  assert.equal(await frame.evaluate(()=>gesture?.type),'story-stem',JSON.stringify(await grip.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return document.elementsFromPoint(r.x+r.width/2,r.y+r.height/2).slice(0,4).map(e=>[e.tagName,e.className?.baseVal??e.className]);
  })));
  await move([gripPoint[0],gripPoint[1]+78]);
  assert.equal((await geometry('middle')).dy,stemBefore.dy+78,JSON.stringify({errors,state:await frame.evaluate(()=>({
   type:gesture?.type,length:gesture?.length,zoom:view().z
  }))}));
  assert.deepEqual(await boardState(),initial,'stem preview does not write on pointer move');
  await cancel();
  assert.equal((await geometry('middle')).dy,stemBefore.dy);
  assert.deepEqual(await boardState(),initial);
  const gripAgain=await point(grip);
  await mouse.move(...gripAgain);await mouse.down();
  await move([gripAgain[0],gripAgain[1]+78]);await mouse.up();
  assert.equal(getNode(await boardState(),'middle').storyStemLength,stemBefore.dy+78);
  assert((await node('portrait').boundingBox()).y>portraitBeforeStem.y);
  assert(await frame.evaluate(()=>persist()));
  const savedStem=await(await fetch(base+'/api/boards/wind')).json();
  assert.equal(getNode(savedStem,'middle').storyStemLength,stemBefore.dy+78);
  const longerGrip=await point(grip);
  await mouse.move(...longerGrip);await mouse.down();
  await move([longerGrip[0],longerGrip[1]-82]);await mouse.up();
  assert.equal((await geometry('middle')).dy,stemBefore.dy-4);
  await undo();
  assert.equal((await geometry('middle')).dy,stemBefore.dy+78);
  await undo();
  assert.deepEqual(await boardState(),initial);

  const beforeOpening=await headerPoint('opening',.12);
  await start('first');
  await move(beforeOpening);
  assert(await guide.isVisible());
  await mouse.up();
  const extracted=await boardState();
  assert.equal(getNode(extracted,'first').storyParent||null,null);
  assert.equal(getNode(extracted,'light').storyParent,'first');
  assert.deepEqual(extracted.edges,initial.edges);
  await start('first');
  await nest('middle');
  await mouse.up();
  state=await boardState();
  assert.equal(getNode(state,'first').storyParent,'middle');
  assert.deepEqual(state.edges,initial.edges);
  await undo();
  assert.deepEqual(await boardState(),extracted);
  await undo();
  assert.deepEqual(await boardState(),initial);
  console.log('Verified dragging a child onto the root rail and then back inside its parent.');

  const middleFace=await node('middle').boundingBox(),lightFace=await node('light').boundingBox();
  const secondFace=await node('second').boundingBox();
  const innerGap=[middleFace.x+5,(lightFace.y+lightFace.height+secondFace.y)/2];
  await start('ending');
  await move(innerGap);
  assert.match(await preview.innerText(),/放入 展开/);
  assert.deepEqual(await boardState(),initial,'the visible interior insertion is still a preview');
  await mouse.up();
  state=await boardState();
  const children=state.nodes.filter(n=>n.storyParent==='middle'&&n.storyRole==='part').sort((a,b)=>a.storyOrder-b.storyOrder);
  assert.deepEqual(children.map(n=>n.id),['first','ending','second']);
  assert.equal(getNode(state,'ending').storyParent,'middle');
  assert.equal(getNode(state,'finish').storyParent,'ending');
  assert.deepEqual(state.edges,initial.edges);
  await undo();
  assert.deepEqual(await boardState(),initial);
  console.log('Verified dropping into the actual gap between two children and undoing it.');


  await start('first');
  await move(await headerPoint('opening',.72));
  // Reordering already moved the real target. Aim at its rendered title,
  // then descend vertically into that same sheet, without using the named offer.
  const leafHead = await headerPoint('opening',.66);
  await move(leafHead);
  const leafFace = await node('opening').boundingBox();
  await move([leafHead[0],leafFace.y+leafFace.height*.85]);
  assert.equal(await guide.isVisible(),false,'the leaf interior is an explicit nested drop');
  assert.match(await preview.innerText(),/放入 开头/);
  await mouse.move(leafHead[0]+1,leafFace.y+leafFace.height*.85+1);
  assert.match(await preview.innerText(),/放入 开头/,'the chosen interior stays active during small hand movements');
  assert.deepEqual(await boardState(),initial);
  await cancel();
  assert.deepEqual(await boardState(),initial);
  assert.equal(await echoPath(),firstPath);
  console.log('Verified direct vertical entry into the visible Part face and cancellation.');

  const crossChildren = async () => {
    await start('first');
    await move(await headerPoint('second',.72));
    await move(await headerPoint('ending',.72));
    // Cross the visible title midpoint. Then follow the shifted neighbour
    // to the same half of its sheet, without changing insertion sides.
    await move(await headerPoint('ending',.76));
    assert.match(await preview.innerText(),/结尾」后/);
    const target=await headerPoint('ending',.62);
    await move(target);
    assert.match(await preview.innerText(),/结尾」后/);
    return target;
  };
  const tracked=await crossChildren();
  const endFace=await node('ending').boundingBox();
  await move([tracked[0],endFace.y+endFace.height*.88]);
  assert.match(await preview.innerText(),/放入 结尾/);
  assert.equal(await guide.isVisible(),false);
  await cancel();
  assert.deepEqual(await boardState(),initial);

  await crossChildren();
  await move(await headerPoint('ending',.34));
  assert.match(await preview.innerText(),/结尾」前|展开」后/,'crossing the visible midpoint can intentionally reverse insertion');
  await mouse.up();
  state=await boardState();
  const rail=state.nodes.filter(n=>!n.storyParent&&n.storyRole==='part').sort((a,b)=>a.storyOrder-b.storyOrder);
  assert.deepEqual(rail.map(n=>n.id),['opening','middle','first','ending']);
  await undo();
  assert.deepEqual(await boardState(),initial);
  console.log('Verified traversing a sibling to nest into a shifted neighbour, and reversing at its visible midpoint.');

  const childOutlet = node('second').locator('.port.bottom');
  await mouse.move(...await point(childOutlet));
  await mouse.down();
  assert.equal(await frame.evaluate(()=>gesture?.type),'link');
  await move(await point(heading('ending')));
  await mouse.up();
  assert.deepEqual((await boardState()).edges.slice(-1).map(e=>[e.from,e.fromSide,e.to]),[['second','bottom','ending']]);
  await undo();
  assert.deepEqual(await boardState(),initial);
  const parentHub = await geometry('middle');
  const ownedBefore = await node('wind').boundingBox();
  const freeBefore = await node('reference').boundingBox();
  const endOfRow = await headerPoint('ending',.95);
  await start('middle');
  await move(endOfRow);
  assert(await guide.isVisible());
  const parentMoving = await geometry('middle');
  assert.notEqual(parentMoving.x,parentHub.x);
  assert.deepEqual([parentMoving.dx,parentMoving.dy,parentMoving.branches],[parentHub.dx,parentHub.dy,['portrait','wind']]);
  assert.notEqual((await node('wind').boundingBox()).x,ownedBefore.x);
  assert.deepEqual(await node('reference').boundingBox(),freeBefore);
  assert.notEqual(await echoPath(),firstPath);
  await mouse.up();
  state=await boardState();
  assert.equal(getNode(state,'middle').storyOrder,2);
  assert.deepEqual(state.edges,initial.edges);
  await undo();
  assert.deepEqual(await boardState(),initial);
  console.log('Verified bottom outlet linking and moving the whole Part with its cards while the free card stays put.');

  await node('portrait').click({position:{x:25,y:18}});
  await page.keyboard.press('F2');
  const removeImage=frame.locator('.live-layout [data-remove-image]').first();
  await removeImage.click({timeout:3000});
  const imageBytes=await frame.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=96;canvas.height=256;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#e5e1cf';ctx.fillRect(0,0,96,256);
    ctx.fillStyle='#68776a';ctx.fillRect(12,18,24,220);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.keyboard.press('Escape');
  await node('portrait').click({button:'right',position:{x:8,y:18}});
  const [chooser]=await Promise.all([
    page.waitForEvent('filechooser'),frame.getByRole('menuitem',{name:'插入图片…',exact:true}).click({timeout:4000})
  ]);
  await chooser.setFiles({name:'wind-curtain.png',mimeType:'image/png',buffer:Buffer.from(imageBytes,'base64')});
  await frame.waitForFunction(()=>document.querySelector('[data-id=portrait] img')?.naturalWidth===96);
  await page.keyboard.press('Escape');
  const photograph=await portrait.evaluate(img=>{
    const box=img.getBoundingClientRect(),card=img.closest('.node').getBoundingClientRect();
    return {aspect:img.naturalWidth/img.naturalHeight,fit:getComputedStyle(img).objectFit,
      contained:box.left>=card.left&&box.top>=card.top&&box.right<=card.right&&box.bottom<=card.bottom};
  });
  assert.deepEqual(photograph,{aspect:96/256,fit:'contain',contained:true});
  await verifyGroups(await boardState());
  await verifySoundRoute('replaced portrait');
  await node('wind').dblclick({position:{x:25,y:18}});
  const longText='风穿过走廊，先碰到纸，再吹开帘子。等脚步声消失，回到开头的空镜。'.repeat(9);
  await frame.locator('#body').fill(longText);
  await frame.waitForFunction(h=>board.nodes.find(n=>n.id==='wind').h>h+20,getNode(initial,'wind').h);
  await page.keyboard.press('Escape');
  state=await boardState();
  const wind=getNode(state,'wind'), photo=getNode(state,'portrait');
  await verifyGroups(state);
  await verifyLabel();
  await verifySoundRoute('long text');
  assert(wind.w>getNode(initial,'wind').w);
  assert(getNode(state,'middle').w>getNode(initial,'middle').w,'widening the note widens the owning Part');
  await node('wind').dblclick({position:{x:25,y:18},timeout:2500});
  await frame.locator('#body').fill('');
  await page.keyboard.press('Escape');
  await frame.waitForFunction(w=>board.nodes.find(n=>n.id==='middle').w<w,getNode(state,'middle').w);
  await undo();
  await frame.waitForFunction(w=>board.nodes.find(n=>n.id==='middle').w===w,getNode(state,'middle').w);
  assert.equal(getNode(state,'reference').x,getNode(initial,'reference').x);
  assert.deepEqual(state.edges,initial.edges);
  const editedHub=await geometry('middle');
  assert.deepEqual([editedHub.dx,editedHub.dy],[parentHub.dx,parentHub.dy]);
  await frame.waitForFunction(()=>!contentDirty&&!savingContent&&!savePromise);
  const readback=await(await fetch(base+'/api/boards/wind')).json();
  assert.equal(readback.nodes.find(n=>n.id==='wind').body,longText);
  assert.equal(readback.nodes.find(n=>n.id==='portrait').images[0].assetId,photo.images[0].assetId);
  assert.deepEqual(readback.edges,initial.edges);
  await page.reload();
  await page.waitForFunction(()=>pane(current())?.state()?.boardId==='wind'&&!pane(current()).state().loading);
  const reopened=await(await page.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
  const reopenedPic=reopened.locator('[data-id=portrait] .edit-scroll img').first();
  await reopenedPic.evaluate(img=>img.decode());
  assert.equal(await reopenedPic.evaluate(img=>img.naturalWidth),96);
  const saved=await reopened.evaluate(()=>clone({nodes:board.nodes,edges:board.edges}));
  assert.equal(getNode(saved,'wind').body,longText);
  assert.deepEqual(parts(saved),parts(state));
  assert.deepEqual(saved.nodes.map(n=>[n.id,n.storyOrder,n.storyParent]),state.nodes.map(n=>[n.id,n.storyOrder,n.storyParent]));
  assert.deepEqual(saved.edges,initial.edges);
  console.log('Verified replacing the portrait, text wrapping, the stable outlet, and reopening the saved board.');
  frame=reopened;
  const createFromOutlet=async (owner,action) => {
    await frame.locator('#fit').click();
    const iframe=await(await frame.frameElement()).boundingBox();
    const blank=await frame.evaluate(({owner,action})=>{
      const canvas=document.getElementById('canvas'),bounds=canvas.getBoundingClientRect();
      const part=document.querySelector('#nodes>[data-id="'+owner+'"]').getBoundingClientRect();
      const choices=[];
      if(action==='direct'){
        for(const offset of [36,42,30,62,78,53,102,132])for(const fx of [.5,.4,.6]){
          choices.push([part.left+part.width*fx,part.bottom+offset*view().z]);
        }
      }else{
        for(const fy of [.76,.62,.48,.84,.32])for(const fx of [.91,.82,.14,.45,.68]){
          const x=bounds.left+bounds.width*fx;
          if(x<part.left-24||x>part.right+24)choices.push([x,bounds.top+bounds.height*fy]);
        }
      }
      for(const [x,y] of choices){
        const hit=document.elementFromPoint(x,y);
        if(hit?.closest('#canvas')===canvas&&!hit.closest('button,details,.inline-ui,.node,[data-edge]'))return [x,y];
      }
      throw Error('no visible free canvas for the outlet drop');
    },{owner,action});
    const previousCount=(await boardState()).nodes.length;
    const socket=await point(node(owner).locator('.port.bottom'));
    await mouse.move(...socket);
    await mouse.down();
    assert.equal(await frame.evaluate(()=>gesture?.type),'link',JSON.stringify(await node(owner).locator('.port.bottom').evaluate(el=>{
      const r=el.getBoundingClientRect();
      return {x:r.x,y:r.y,z:view().z,hit:document.elementsFromPoint(r.x+r.width/2,r.y+r.height/2).slice(0,6).map(e=>[e.className?.baseVal??e.className,e.dataset.id])};
    })));
    await move([iframe.x+blank[0],iframe.y+blank[1]]);
    await mouse.up();
    if(action==='direct'){
      await frame.waitForFunction(count=>board.nodes.length===count+1,previousCount,{timeout:1600});
      assert.equal(await frame.getByRole('menuitem',{name:'在这里添加所属卡',exact:true}).isVisible(),false);
    }else{
      await frame.getByRole('menuitem',{name:action,exact:true}).click();
    }
    await page.keyboard.press('Escape');
    await frame.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    return boardState();
  };
  const openingBefore=getNode(saved,'opening'),middleBefore=getNode(saved,'middle');
  const newCards=[
    ['衣角',''],['窗缝','一阵风从窗框的缝隙进来，带动桌边的纸。'],
    ['脚步渐近','脚步停在门外。留一点空白，再切下一个镜头。'],['静',''],
    ['配乐','小提琴从远处开始。'],['灯影',''],['街声','自行车铃响过一次。'],['尾音','等风声过去才淡出。']
  ];
  for(const [index,[title,body]] of newCards.entries()){
    const created=await createFromOutlet('opening',index===0?'direct':'在这里添加所属卡');
    const last=created.nodes.at(-1);
    await page.keyboard.press('F2');
    await node(last.id).locator('#title').fill(title);
    if(body)await node(last.id).locator('#body').fill(body);
    await page.keyboard.press('Escape');
    await frame.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const crowded=await boardState();
    assert.equal(getNode(crowded,last.id).title,title);
    assert.equal(last.storyParent,'opening');
    assert.equal(crowded.nodes.filter(n=>n.storyParent==='opening').length,index+2);
    assert.deepEqual(crowded.edges,saved.edges,'creating an owned card does not add a manual reference');
    await verifyGroups(crowded);
  }
  const crowded=await boardState();
  assert(getNode(crowded,'opening').w>openingBefore.w,'adding cards widens the owning Part');
  assert(getNode(crowded,'middle').x>middleBefore.x,'the next Part yields to a growing group');
  assert.deepEqual(getNode(crowded,'reference'),getNode(saved,'reference'));
  const outline=await frame.locator('[data-story-owner=opening] > .story-bank').evaluate(el=>{
    const r=el.getBBox();
    return {x:r.x,y:r.y,w:r.width,h:r.height,mask:el.hasAttribute('mask')};
  });
  const free=getNode(crowded,'reference');
  const overlapsFree=free.x-6<outline.x+outline.w&&free.x+free.w+6>outline.x&&
    free.y-6<outline.y+outline.h&&free.y+free.h+6>outline.y;
  assert.equal(outline.mask,overlapsFree,'the backdrop leaves an opening wherever a free note overlaps it');
  if(process.env.STORY_SKELETON_STAGE==='after'){
    await frame.locator('#fit').click();
    await screenshot('crowded');
  }
  const looseState=await createFromOutlet('opening','在这里新建关联卡');
  const loose=looseState.nodes.at(-1),reference=looseState.edges.at(-1);
  assert.equal(loose.storyParent??null,null);
  assert.deepEqual([reference.from,reference.to],['opening',loose.id]);
  assert.equal(getNode(looseState,'opening').w,getNode(crowded,'opening').w);
  console.log('Verified eight owned cards from the center socket: Part width '+openingBefore.w+' to '+getNode(crowded,'opening').w+', neighbour moved '+(getNode(crowded,'middle').x-middleBefore.x)+'px; a hand-linked card stayed independent.');
  assert(firstInk.opacity>secondInk.opacity&&firstInk.width>secondInk.width,'selected ownership branches: '+JSON.stringify({firstInk,secondInk}));
  assert(echoInk.opacity>soundInk.opacity&&echoInk.width>soundInk.width,'selected manual links: '+JSON.stringify({echoInk,soundInk}));
  assert.deepEqual(errors,[]);
}

async function run() {
  const root = path.resolve(__dirname,'..');
  const temp = await fs.mkdtemp(path.join(os.tmpdir(),'wb-wind-test-'));
  const port = await require('./browser-port.cjs')();
  const base = 'http://127.0.0.1:' + port;
  const server = spawn(process.env.PYTHON || 'python',['server.py'],{
    cwd:process.env.STORY_SKELETON_APP_ROOT || root, windowsHide:true,
    env:{...process.env,CREATIVE_BOARD_DATA_DIR:temp,CREATIVE_BOARD_PORT:String(port)}
  });
  let browser;
  try {
    for(let attempt=0;;attempt++){
      try { if((await fetch(base+'/api/health')).ok)break; } catch {}
      assert(attempt<80,'the isolated whiteboard server did not start');
      await new Promise(r=>setTimeout(r,100));
    }
    const sample=JSON.parse(await fs.readFile(path.join(root,'examples/wind-story.json'),'utf8'));
    const response=await fetch(base+'/api/boards/wind',{method:'PUT',headers:{'If-Match':'new','Content-Type':'application/json'},body:JSON.stringify(sample)});
    assert.equal(response.status,200);
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    const page=await browser.newPage({viewport:{width:1360,height:860},reducedMotion:'reduce'});
    await exercise(page,base);
    if(process.env.STORY_SKELETON_STAGE!=='before'){
      const exerciseMotion=require('./story-motion-gestures.cjs');
      await exerciseMotion(browser,base,sample,'reduce');
      await exerciseMotion(browser,base,sample,'no-preference');
    }
  } finally {
    if(browser)await browser.close();
    if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r));}
    if(path.dirname(await fs.realpath(temp))===await fs.realpath(os.tmpdir()))await fs.rm(temp,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1});
