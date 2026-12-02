// Exercise the shared explorer, the canvas editor and library placement through the shell.
const assert=require('node:assert/strict');
const fs=require('node:fs'), os=require('node:os'), path=require('node:path');
const {spawn}=require('node:child_process'), {chromium}=require('playwright');

(async()=>{
 const root=path.resolve(__dirname,'..');
 const port=await require('./browser-port.cjs')(),base='http://127.0.0.1:'+port;
 const data=fs.mkdtempSync(path.join(os.tmpdir(),'whiteboard-story-outline-'));
 const server=spawn(process.env.PYTHON||'python',[path.join(root,'server.py')],{
  stdio:'ignore',windowsHide:true,env:{...process.env,CREATIVE_BOARD_PORT:String(port),CREATIVE_BOARD_DATA_DIR:data}
 });
 let browser;
 try{
  for(let i=0;i<100;i++){
   try{if((await fetch(base+'/api/health')).ok)break}catch{}
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  const sample=JSON.parse(fs.readFileSync(path.join(root,'examples/wind-story.json'),'utf8'));
  sample.nodes.find(n=>n.id==='ending').storyTrack={id:'alternate',x:100,y:520};
  sample.nodes.push({id:'sounds',type:'frame',storyRole:'folder',title:'现场声音',x:45,y:920,w:230,h:140});
  sample.nodes.find(n=>n.id==='reference').storyParent='sounds';
  sample.storyDrafts=[{id:'draft-a',title:'窗边',text:'先传来风声。'}];
  sample.edges.push({id:'internal',from:'first',to:'second',label:'风声延续'});
  const save=await fetch(base+'/api/boards/tree-source',{method:'PUT',headers:{'Content-Type':'application/json','If-Match':'new'},body:JSON.stringify(sample)});
  assert(save.ok);
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  const page=await browser.newPage({viewport:{width:1400,height:900}});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));page.setDefaultTimeout(8500);
  await page.goto(base+'/?board=tree-source');
  const ready=()=>page.waitForFunction(()=>!!current()&&pane(current())?.state().boardId===current().boardId&&!pane(current()).state().loading);
  const active=async()=>(await page.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
  await ready();let f=await active();
  const ex=()=>page.frames().find(frame=>new URL(frame.url()).searchParams.get('explorer')==='1');
  if(!ex()||!await ex().locator('#toggleOutline').isVisible())await page.locator('#openBoards').click();
  const explorer=ex();await explorer.locator('#toggleOutline').click();
  const row=id=>explorer.locator('#items [data-open="'+id+'"]');
  await row('middle').waitFor();
  assert.equal(await explorer.locator('#items [data-fold^="lane:"]').count(),2);
  const folder=explorer.locator('[data-fold="node:sounds"]');await folder.click();
  assert.equal(await row('reference').count(),0);await folder.click();await row('reference').waitFor();
  const toggle=explorer.locator('[data-fold="node:middle"]');
  await toggle.click();assert.equal(await row('first').count(),0);
  await explorer.locator('#search').fill('帘动');
  assert((await row('first').innerText()).includes('展开'));
  await explorer.locator('#search').fill('');assert.equal(await row('first').count(),0);
  await toggle.click();await row('first').click();
  await f.waitForFunction(()=>selected.has('first'));
  await explorer.locator('[data-draft="draft-a"]').click();
  const script=f.locator('#storyScriptBody');
  await script.waitFor({state:'visible'});
  assert.equal(await script.inputValue(),'先传来风声。');
  await script.fill('    先传来风声。');
  await script.press('End');
  await script.press('Enter');
  assert.equal(await script.inputValue(),'    先传来风声。\n    ');
  await script.press('Enter');
  assert.equal(await script.inputValue(),'    先传来风声。\n');
  await page.keyboard.insertText('窗帘动了。');
  assert.match(await script.inputValue(),/\n窗帘动了。$/);
  await script.fill('\n窗帘动了。');
  await script.press('Control+Home');
  await script.press('Control+m');
  assert.equal(await script.inputValue(),'    \n窗帘动了。');
  assert(await f.evaluate(()=>whiteboardPane.flush()));

  const currentBoard=await fetch(base+'/api/boards/tree-source');
  const newer=await currentBoard.json();
  newer.storyDrafts[0].text='另一窗口留下了这一行。';
  const updated=await fetch(base+'/api/boards/tree-source',{method:'PUT',headers:{
   'Content-Type':'application/json','If-Match':currentBoard.headers.get('etag')
  },body:JSON.stringify(newer)});
  assert(updated.ok);
  await script.press('Control+End');
  await page.keyboard.insertText('旧窗口还在写。');
  await f.locator('#conflictReload').click();
  await f.getByRole('button',{name:'重新读取',exact:true}).click();
  await f.waitForFunction(()=>!loading&&board.storyDrafts[0].text==='另一窗口留下了这一行。');
  assert.equal(await script.inputValue(),'另一窗口留下了这一行。');
  await script.press('Control+z');
  assert.equal(await script.inputValue(),'另一窗口留下了这一行。','native undo cannot bring back discarded text');
  await script.press('Control+End');
  await page.keyboard.insertText('接着写。');
  assert(await f.evaluate(()=>whiteboardPane.flush()));
  const reopened=await(await fetch(base+'/api/boards/tree-source')).json();
  assert.equal(reopened.storyDrafts[0].text,'另一窗口留下了这一行。接着写。');
  await f.locator('#storyScriptClose').click();
  await row('middle').click({button:'right'});
  await explorer.getByRole('menuitem',{name:'收进内容库',exact:true}).click();
  await f.locator('#collectName').waitFor();assert.equal(await f.locator('#collectName').inputValue(),'展开');
  await f.locator('#collectName').fill('窗边段落');await f.getByRole('button',{name:'收进内容库',exact:true}).click();
  await f.locator('#collectName').waitFor({state:'hidden'});
  const catalog=await(await fetch(base+'/api/assets')).json();
  const asset=catalog.assets.find(a=>a.title==='窗边段落');assert(asset);
  const expected=new Set(['middle']);for(let i=0;i<sample.nodes.length;i++)for(const n of sample.nodes)if(expected.has(n.storyParent))expected.add(n.id);
  assert.deepEqual(new Set(asset.bundle.nodes.map(n=>n.id)),expected);
  assert.deepEqual(asset.bundle.edges.map(e=>e.id),['internal']);
  await page.locator('.add-tab[data-side=left]').click();await page.locator('#newBoardName').fill('窗边副本');await page.locator('#createBoard').click();
  await page.waitForFunction(()=>current()?.name==='窗边副本');await ready();f=await active();
  await f.locator('#emptyLibrary').click();
  assert.equal(await explorer.evaluate(id=>libraryAssetKind(assetById(id)),asset.id),'Part 段落');
  await explorer.locator('[data-asset="'+asset.id+'"] [data-asset-preview]').click();
  await explorer.locator('.reuse-place').click();
  await f.waitForFunction(count=>board.nodes.length===count,expected.size);
  const copy=await f.evaluate(()=>({nodes:clone(board.nodes),edges:clone(board.edges)}));
  const ids=new Map(copy.nodes.map(n=>[n.libraryOrigin.nodeId,n.id]));
  for(const n of copy.nodes){
   const original=asset.bundle.nodes.find(s=>s.id===n.libraryOrigin.nodeId);
   assert.notEqual(original.id,n.id);
   assert.equal(n.storyParent,ids.get(original.storyParent));
  }
  const rootCopy=copy.nodes.find(n=>n.libraryOrigin.nodeId==='middle');
  assert.ok(rootCopy.storyTrack?.id);
  assert.equal(copy.edges[0].from,ids.get('first'));assert.equal(copy.edges[0].to,ids.get('second'));
  assert(await f.evaluate(()=>whiteboardPane.flush()));
  await page.reload();await ready();f=await active();
  assert.deepEqual(await f.evaluate(()=>board.nodes.map(n=>[n.id,n.storyParent||null])),copy.nodes.map(n=>[n.id,n.storyParent||null]));
  assert.deepEqual(errors,[]);
  console.log('Two timelines, collapse/search/locate, script, collecting one subtree, library placement and reload passed.');
 }finally{await browser?.close();server.kill()}
})().catch(error=>{console.error(error);process.exitCode=1});

