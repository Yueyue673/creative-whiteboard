const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {spawn}=require('node:child_process');
const {chromium}=require('playwright');

async function checkPartOutlets(page,frame,node){
 const center=async id=>{
  const rect=await node(id).locator('.port.bottom').boundingBox();
  const part=await node(id).boundingBox();
  const hub=await frame.locator('[data-story-owner="'+id+'"] .story-hub').boundingBox();
  assert(rect.width>=23&&rect.width<=25,'the invisible outlet stays finger-sized in an overview');
  assert(Math.abs(rect.x+rect.width/2-part.x-part.width/2)<1,'the hit target follows the centre of this Part');
  assert(Math.hypot(rect.x+rect.width/2-hub.x-hub.width/2,rect.y+rect.height/2-hub.y-hub.height/2)<1,'the visible joint and hit target coincide');
  return {x:rect.x+rect.width/2,y:rect.y+rect.height/2};
 };
 const press=async(point,id)=>{
  await page.mouse.move(point.x,point.y);await page.mouse.down();
  assert.deepEqual(await frame.evaluate(()=>[gesture?.type,gesture?.id]),['link',id],JSON.stringify({
   point,id,hit:await node(id).locator('.port.bottom').evaluate(el=>{
    const r=el.getBoundingClientRect();
    return document.elementsFromPoint(r.x+r.width/2,r.y+r.height/2).slice(0,4).map(e=>e.getAttribute('class')||e.id);
   })
  }));
  await page.keyboard.press('Escape');await page.mouse.up();
 };
 for(const width of [1360,390,320]){
  await page.setViewportSize({width,height:860});await frame.locator('#fit').click();
  const child=await center('story-light'),parent=await center('story-middle');
  const away=Math.sign(child.x-parent.x);
  await press({x:child.x+7*away,y:child.y+3},'story-light');
  await press({x:parent.x-7*away,y:parent.y+3},'story-middle');
  if(width<400){
   // Both DOM hit targets cover these points. Physical distance decides the owner.
   const toward=t=>({x:child.x+t*(parent.x-child.x),y:child.y+t*(parent.y-child.y)});
   const overlap=Math.hypot(child.x-parent.x,child.y-parent.y)<20;
   if(overlap){await press(toward(.43),'story-light');await press(toward(.57),'story-middle')}
   const end=await center('story-end'),destination=overlap?toward(.57):parent;
   await page.mouse.move(end.x+6,end.y+2);await page.mouse.down();
   await page.mouse.move(destination.x,destination.y,{steps:8});
   assert.deepEqual(await frame.evaluate(()=>[gesture?.snap?.id,gesture?.snap?.side]),['story-middle','bottom']);
   await page.mouse.up();
   assert.deepEqual(await frame.evaluate(()=>{const e=board.edges.at(-1);return [e.from,e.to,e.toSide]}),['story-end','story-middle','bottom']);
   await page.keyboard.press('Control+z');
  }
  const heading=await node('story-light').locator('h3').boundingBox();
  await page.mouse.move(heading.x+heading.width*.45,heading.y+heading.height*.5);await page.mouse.down();
  assert.equal(await frame.evaluate(()=>gesture?.type),'story','the heading remains available for arranging a Part');
  await page.keyboard.press('Escape');await page.mouse.up();
 }
 await page.keyboard.press('Escape');
 await page.setViewportSize({width:1360,height:860});await frame.locator('#fit').click();
}

async function checkOwnedOutletCard(page,frame,node){
 const snapshot=()=>frame.evaluate(()=>({ids:board.nodes.map(n=>n.id),edges:clone(board.edges),history:history.length}));
 const original=await snapshot(),port=await node('story-light').locator('.port.bottom').boundingBox();
 const canvas=await frame.locator('#canvas').boundingBox(),menu=frame.locator('#fileContext');
 const hint=frame.locator('.story-outlet-hint');
 const pull=async()=>{
  await page.mouse.move(port.x+port.width/2,port.y+port.height/2);await page.mouse.down();
  await page.mouse.move(port.x+port.width/2,port.y+port.height+8,{steps:10});
 };
 await pull();assert(await hint.isVisible(),'downward onto empty canvas previews an owned card');
 assert.deepEqual(await snapshot(),original,'the release hint creates no card');
 await page.mouse.move(canvas.x+canvas.width*.92,canvas.y+canvas.height*.8,{steps:6});
 assert(await hint.isHidden(),'moving sideways leaves the direct creation area');
 await page.mouse.move(port.x+port.width/2,port.y+port.height+8,{steps:6});assert(await hint.isVisible());
 await page.keyboard.press('Escape');await page.mouse.up();
 assert(await hint.isHidden());assert.deepEqual(await snapshot(),original);
 await pull();await page.mouse.up();
 assert(await hint.isHidden());assert(await menu.isHidden(),'direct creation never also opens a menu');
 assert.deepEqual(await frame.evaluate(()=>[board.nodes.length,board.edges.length,history.length,
  board.nodes.find(n=>n.id===editorId)?.storyParent,document.activeElement.id]),
  [original.ids.length+1,original.edges.length,original.history+1,'story-light','title']);
 await page.keyboard.press('Escape');await page.keyboard.press('Control+z');assert.deepEqual(await snapshot(),original);
 const existing=await node('story-spare').boundingBox();
 await page.mouse.move(port.x+port.width/2,port.y+port.height/2);await page.mouse.down();
 await page.mouse.move(existing.x+existing.width*.5,existing.y+existing.height*.5,{steps:12});
 assert.equal(await frame.evaluate(()=>gesture?.snap?.id),'story-spare');
 await page.mouse.up();
 assert.deepEqual(await frame.evaluate(()=>{const e=board.edges.at(-1),n=board.nodes.find(item=>item.id===e.to);
  return [e.from,e.fromSide,e.to,n.storyParent??null];}),['story-light','bottom','story-spare',null]);
 await page.keyboard.press('Control+z');assert.deepEqual(await snapshot(),original);
 await page.mouse.move(port.x+port.width/2,port.y+port.height/2);await page.mouse.down();
 await page.mouse.move(canvas.x+canvas.width*.92,canvas.y+canvas.height*.8,{steps:12});await page.mouse.up();
 assert.deepEqual(await menu.getByRole('menuitem').allTextContents(),['在这里添加所属卡','在这里新建关联卡']);
 await menu.getByRole('menuitem',{name:'在这里添加所属卡',exact:true}).click();
 const card=await frame.evaluate(()=>{const n=board.nodes.find(item=>item.id===editorId);
  return {id:n?.id,parent:n?.storyParent,focus:document.activeElement.id,history:history.length};});
 assert.equal(card.parent,'story-light');assert.equal(card.focus,'title');
 assert.equal(card.history,original.history+1,'creating the card and its membership is one edit');
 assert.deepEqual((await snapshot()).edges,original.edges,'membership adds no manual edge');
 assert.equal(await frame.locator('[data-story-owner="story-light"] [data-story-card="'+card.id+'"]').count(),1);
 await page.keyboard.insertText('从接口直接写');
 assert.equal(await frame.evaluate(id=>board.nodes.find(n=>n.id===id).title,card.id),'从接口直接写');
 await page.keyboard.press('Escape');await page.keyboard.press('Control+z');
 assert.equal(await frame.evaluate(id=>board.nodes.find(n=>n.id===id).title,card.id),'','typing is its own undo');
 await page.keyboard.press('Control+z');
 assert.deepEqual(await snapshot(),original,'one further undo removes the created card and its membership');
}

async function checkWordSize(page,frame){
 const word=frame.locator('#nodes>.story-word').first();
 const dimensions=()=>word.evaluate(el=>[el.offsetWidth,el.offsetHeight]);
 const before=await dimensions();
 await word.dblclick();await word.locator('.live-layout').waitFor();
 await frame.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
 assert.deepEqual(await dimensions(),before,'opening a word for writing keeps its dimensions');
 await page.keyboard.press('Escape');await word.locator('.read-layout').waitFor();
 assert.deepEqual(await dimensions(),before);
}

async function run(){
 const root=path.resolve(__dirname,'..'),temp=await fs.mkdtemp(path.join(os.tmpdir(),'part-index-'));
 const port=await require('./browser-port.cjs')(),base='http://127.0.0.1:'+port;
 const server=spawn(process.env.PYTHON||'python',['server.py'],{cwd:root,windowsHide:true,env:{...process.env,CREATIVE_BOARD_DATA_DIR:temp,CREATIVE_BOARD_PORT:String(port)}});
 let browser;
 try{
  for(let i=0;;i++){
   try{if((await fetch(base+'/api/health')).ok)break}catch{}
   assert(i<80);await new Promise(r=>setTimeout(r,100));
  }
  const sample=JSON.parse(await fs.readFile(path.join(root,'examples/window-story-study.json'),'utf8'));
  const put=await fetch(base+'/api/boards/index-test',{method:'PUT',headers:{'Content-Type':'application/json','If-Match':'new'},body:JSON.stringify(sample)});
  assert.equal(put.status,200);
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  const page=await browser.newPage({viewport:{width:1360,height:860},reducedMotion:'reduce'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const proof=async name=>{if(process.env.INDEX_PROOF)await page.screenshot({path:path.join(process.env.INDEX_PROOF,name+'.png')})};
  await page.goto(base+'/?board=index-test');
  await page.waitForFunction(()=>pane(current())?.state()?.boardId==='index-test'&&!pane(current()).state().loading);
  const frame=await(await page.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
  const node=id=>frame.locator('#nodes>[data-id="'+id+'"]');
  await frame.locator('#fit').click();
  const init=await frame.evaluate(()=>clone({edges:board.edges,nodes:board.nodes.map(n=>[n.id,n.storyParent])}));
  await checkPartOutlets(page,frame,node);
  await checkOwnedOutletCard(page,frame,node);
  await checkWordSize(page,frame);
  assert.deepEqual(await frame.evaluate(()=>clone(board.edges)),init.edges);
  await node('story-middle').locator('h3').dblclick();
  await frame.locator('#partBody').fill('听到脚步，镜头才转向窗边。');
  await frame.locator('#dialogActions').getByRole('button',{name:'保存',exact:true}).click();
  assert.equal(await node('story-middle').locator('.part-excerpt').textContent(),'听到脚步，镜头才转向窗边。');
  assert.deepEqual(await frame.evaluate(()=>board.nodes.map(n=>[n.id,n.storyParent??null])),init.nodes,'editing a Part cannot add a canvas note');
  const inside=await frame.evaluate(()=>{
   const root=board.nodes.find(n=>n.id==='story-middle'),child=board.nodes.find(n=>n.id==='story-light');
   return child.y>=root.y+80;
  });
  assert(inside,'the paragraph reserves space before its children');
  const live=await frame.evaluate(()=>[...document.querySelectorAll('[data-story-role=part]')].every(el=>{
   const group=[...document.querySelectorAll('[data-story-owner]')].find(g=>g.dataset.storyOwner===el.dataset.id);
   return group?.querySelector('.story-stem')&&group.querySelector('.story-hub')&&
    [...group.querySelectorAll('.story-stem,.story-trunk,.story-branch')].every(p=>getComputedStyle(p).strokeDasharray==='none');
  }));
  assert(live,'empty, nested and occupied Parts share the same solid outlet');
  const mouse=page.mouse;
  const heading=async id=>{const b=await node(id).locator('h3').boundingBox();return [b.x+b.width*.45,b.y+b.height*.5]};
  await frame.locator('#fit').click();
  await mouse.move(...await heading('story-light'));await mouse.down();
  await mouse.move(...await heading('story-end'),{steps:14});
  assert.equal(await frame.evaluate(()=>gesture?.drop?.parentId),null,'the pointer previews the top-level row');
  await mouse.up();
  assert.equal(await frame.evaluate(()=>board.nodes.find(n=>n.id==='story-light').storyParent??null),null);
  await frame.locator('#fit').click();
  const bodyRect=await node('story-middle').locator('.part-excerpt').boundingBox();
  await mouse.move(...await heading('story-light'));await mouse.down();
  // Use the paper body under the heading as the recipient, after it gave up its child.
  const parentBox=await node('story-middle').boundingBox();
  await mouse.move(bodyRect.x+8,parentBox.y+parentBox.height*.42,{steps:18});
  assert.match(await frame.locator('.story-drop-status').textContent(),/放入/);
  await mouse.up();
  assert.equal(await frame.evaluate(()=>board.nodes.find(n=>n.id==='story-light').storyParent),'story-middle');
  assert.deepEqual(await frame.evaluate(()=>clone(board.edges)),init.edges);
  assert.deepEqual(await frame.evaluate(()=>board.nodes.map(n=>[n.id,n.storyParent??null])),init.nodes);
  assert(await frame.evaluate(()=>persist()));
  await proof('workbench');
  await page.locator('.add-tab:visible').first().click();
  const thumbnail=page.locator('[data-board-choice=index-test] img');
  await thumbnail.waitFor();
  assert(await thumbnail.evaluate(async i=>{await i.decode();return i.naturalWidth>0}));
  await proof('chooser');await page.keyboard.press('Escape');
  await page.locator('#shellMore summary').click();await page.locator('#shellMore [data-command=settings]').click();
  const settings=page.locator('#appearanceDialog');
  await settings.getByRole('navigation',{name:'设置分区'}).getByRole('button',{name:'底纹'}).click();
  await settings.locator('[data-pattern=dots]').click();
  assert.equal(await settings.locator('[data-pattern=dots]').getAttribute('aria-pressed'),'true');
  await proof('paper-settings');
  await settings.getByRole('navigation',{name:'设置分区'}).getByRole('button',{name:'布局'}).click();
  const width=settings.locator('#appearanceWidth'),before=await width.inputValue();await width.focus();await width.press('ArrowRight');
  assert.notEqual(await width.inputValue(),before);
  assert.equal(await settings.locator('.setting-pane-sample').evaluate(el=>el.style.getPropertyValue('--sample-sidebar')),Math.round(Number(await width.inputValue())/11)+'%');
  await proof('sliders');
  await settings.locator('#appearanceDone').click();
  await page.reload();await page.waitForFunction(()=>pane(current())?.state()?.boardId==='index-test'&&!pane(current()).state().loading);
  const reopened=await(await page.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
  assert.equal(await reopened.locator('[data-id=story-middle] .part-excerpt').textContent(),'听到脚步，镜头才转向窗边。');
  assert.deepEqual(await reopened.evaluate(()=>clone(board.edges)),init.edges);
  // Pull the only child out, which collapses its former parent to a single tab.
  const lone={...sample,nodes:sample.nodes.filter(n=>['story-middle','story-light','story-end'].includes(n.id)),edges:[]};
  const putLone=await fetch(base+'/api/boards/only-child',{method:'PUT',headers:{'Content-Type':'application/json','If-Match':'new'},body:JSON.stringify(lone)});
  assert.equal(putLone.status,200);
  await page.setViewportSize({width:480,height:780});
  await page.goto(base+'/?board=only-child');
  await page.waitForFunction(()=>pane(current())?.state()?.boardId==='only-child'&&!pane(current()).state().loading);
  const narrow=await(await page.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
  await narrow.locator('#fit').click();
  const aim=async id=>{
   const rect=await narrow.locator('[data-id="'+id+'"] h3').boundingBox();
   return [rect.x+rect.width*.35,rect.y+rect.height*.55];
  };
  await mouse.move(...await aim('story-light'));await mouse.down();await mouse.move(...await aim('story-end'),{steps:14});await mouse.up();
  assert.equal(await narrow.evaluate(()=>board.nodes.find(n=>n.id==='story-light').storyParent??null),null);
  await narrow.locator('#fit').click();
  await mouse.move(...await aim('story-light'));await mouse.down();await mouse.move(...await aim('story-middle'),{steps:14});
  const slot=narrow.locator('.story-nest-slot[data-story-target=story-middle]');
  await slot.waitFor({state:'visible',timeout:2500});const rect=await slot.boundingBox();
  await mouse.move(rect.x+rect.width/2,rect.y+rect.height/2,{steps:8});await mouse.up();
  assert.equal(await narrow.evaluate(()=>board.nodes.find(n=>n.id==='story-light').storyParent),'story-middle');
  await page.keyboard.press('Control+z');
  assert.equal(await narrow.evaluate(()=>board.nodes.find(n=>n.id==='story-light').storyParent??null),null);
  const imageNote={id:'photo',type:'note',title:'窗框',images:[{data:sample.nodes.find(n=>n.type==='image').image}],x:40,y:60,w:300,h:240,sizeMode:'manual'};
  const table={id:'grid',type:'table',title:'片段对照',columns:['镜头','声音'],rows:[['窗','雨']],x:380,y:70,w:320,h:200};
  const mixed={...sample,nodes:[imageNote,table],edges:[],view:{x:75,y:80,z:.4}};
  assert.equal((await fetch(base+'/api/boards/contact-sheet',{method:'PUT',headers:{'If-Match':'new','Content-Type':'application/json'},body:JSON.stringify(mixed)})).status,200);
  await page.goto(base+'/?board=contact-sheet');
  await page.waitForFunction(()=>pane(current())?.state()?.boardId==='contact-sheet'&&!pane(current()).state().loading);
  const contact=await(await page.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
  const selector=contact.locator('[data-id=photo] .space-card-label');
  await selector.waitFor({state:'visible',timeout:3000});
  await selector.hover();
  const photo=contact.locator('#spaceTitlePreview img');
  await photo.waitFor({state:'visible',timeout:2000});
  assert(await photo.evaluate(async im=>{await im.decode();return im.naturalWidth>0&&getComputedStyle(im).objectFit==='contain'}));
  await proof('photo-preview');
  await contact.locator('[data-id=grid] .space-card-label').focus();
  assert.deepEqual(await contact.locator('#spaceTitlePreview td').allTextContents(),['镜头','声音','窗','雨']);
  assert.deepEqual(errors,[]);
  console.log('Part prose, promotion and return, solid outlets, preserved links, board thumbnails, settings previews and reopen verified.');
 }finally{
  if(browser)await browser.close();
  if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}
  if(path.dirname(await fs.realpath(temp))===await fs.realpath(os.tmpdir()))await fs.rm(temp,{recursive:true,force:true});
 }
}
run().catch(e=>{console.error(e);process.exitCode=1});
