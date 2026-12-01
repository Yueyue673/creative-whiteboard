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

  // Put an existing top-level Part into a Part that already has children.
  await start('opening');
  await move(await head('middle'));
  await move(await head('middle'));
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
  await move(await head('ending'));
  await move(await head('ending'));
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
  console.log('Verified stacked card banks, child reordering, moving an existing Part in and out, parent growth, and save.');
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
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
    const page=await browser.newPage({viewport:{width:1360,height:900},reducedMotion:'reduce'});
    await exercise(page,base);
  }finally{
    if(browser)await browser.close();
    if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r));}
    if(path.dirname(await fs.realpath(temp))===await fs.realpath(os.tmpdir()))await fs.rm(temp,{recursive:true,force:true});
  }
}
run().catch(error=>{console.error(error);process.exitCode=1});
