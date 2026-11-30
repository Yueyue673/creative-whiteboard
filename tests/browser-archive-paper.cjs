const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {spawn}=require('node:child_process');
const {chromium}=require('playwright');

async function run(){
 const port=await require('./browser-port.cjs')(),base='http://127.0.0.1:'+port;
 const temp=await fs.realpath(os.tmpdir()),data=await fs.mkdtemp(path.join(temp,'wb-archive-'));
 const root=path.resolve(__dirname,'..');
 const server=spawn(process.env.PYTHON||'python',['server.py'],{cwd:root,windowsHide:true,
  env:{...process.env,CREATIVE_BOARD_PORT:String(port),CREATIVE_BOARD_DATA_DIR:data}});
 let browser;
 try{
  for(let i=0;;i++){
   try{if((await fetch(base+'/api/health')).ok)break}catch{}
   assert(i<80,'The isolated server did not start');
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  const item={format:'creative-board',version:1,name:'档案纸验收',view:{x:50,y:65,z:1},edges:[],
   nodes:[{id:'given-part',type:'frame',storyRole:'part',storyOrder:0,title:'开场',x:10,y:20,w:140,h:42},
    {id:'given-card',type:'note',title:'静',sizeMode:'manual',storyParent:'given-part',x:50,y:100,w:106,h:60}],
   storyDrafts:[{id:'given-script',title:'示例剧本',text:'场景一　窗边\n\n    她翻过一张纸。'}],storyActiveDraft:'given-script'};
  const written=await fetch(base+'/api/boards/archive',{method:'PUT',headers:{'Content-Type':'application/json','If-Match':'new'},body:JSON.stringify(item)});
  assert.equal(written.status,200);
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  const page=await browser.newPage({viewport:{width:1360,height:860}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base+'/?board=archive');
  await page.waitForFunction(()=>pane(current())?.state()?.boardId==='archive'&&!pane(current()).state().loading);
  const frame=await(await page.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
  await frame.locator('.story-hub').waitFor({state:'attached'});
  const authored=()=>frame.evaluate(()=>JSON.stringify({nodes:board.nodes,edges:board.edges,drafts:board.storyDrafts}));
  const before=await authored();
  async function theme(preset){
   await page.locator('#shellMore summary').click();
   await page.locator('#shellMore [data-command=settings]').click();
   await page.locator('#appearanceDialog [data-preset="'+preset+'"]').click();
   await page.locator('#appearanceDone').click();
   await frame.waitForFunction(preset=>document.documentElement.dataset.appearance===preset,preset);
  }
  await theme('archive-paper');
  const tabInk=await page.locator('.tab[aria-current=true] .tab-open').evaluate(el=>getComputedStyle(el).color);
  assert.equal(tabInk,'rgb(246, 241, 229)');
  assert.match(await frame.locator('#canvas').evaluate(el=>getComputedStyle(el).backgroundImage),/radial-gradient/);
  assert.equal(await frame.locator('.story-stem').evaluate(el=>getComputedStyle(el).stroke),'rgb(71, 103, 95)');
  await frame.locator('.story-tools summary').click();
  assert.equal(await frame.locator('.story-tool-list').evaluate(el=>getComputedStyle(el).animationName),'archive-surface-enter');
  await frame.getByRole('button',{name:'打开剧本',exact:true}).click();
  const fit=()=>frame.evaluate(()=>{
   const b=canvas.getBoundingClientRect(),s=$('storyScripts').getBoundingClientRect(),draft=$('storyScriptBody');
   return {boardWidth:b.width,draftWidth:draft.clientWidth,stacked:b.bottom<=s.top+1,
    nextTo:b.right<=s.left+1,overflow:draft.scrollWidth>draft.clientWidth,staysInside:s.right<=innerWidth};
  });
  assert((await fit()).nextTo);
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await frame.locator('#storyScripts').evaluate(el=>getComputedStyle(el).animationName),'none');
  for(const width of [420,320]){
   await page.setViewportSize({width,height:820});
   await frame.waitForFunction(width=>canvas.clientWidth===width,width);
   const geometry=await fit();
   assert(geometry.stacked&&geometry.staysInside&&!geometry.overflow&&geometry.draftWidth>=width-20,JSON.stringify(geometry));
  }
  await frame.locator('#storyScriptRename').click();
  await frame.getByRole('textbox',{name:'剧本名称',exact:true}).press('Enter');
  assert.equal(await frame.getByRole('textbox',{name:'剧本名称',exact:true}).isVisible(),false);
  assert(await frame.locator('#storyScriptBody').evaluate(el=>el===document.activeElement));
  await frame.getByRole('button',{name:'关闭',exact:true}).click();
  await theme('resolve');
  assert.equal(await authored(),before);
  assert.deepEqual(errors,[]);
  console.log('Archive theme, active label contrast, motion preference, wide and narrow script layout, and exact authored data verified');
 }finally{
  if(browser)await browser.close();
  if(server.exitCode===null){server.kill();await new Promise(resolve=>server.once('exit',resolve))}
  const resolved=await fs.realpath(data);
  assert.equal(path.dirname(resolved).toLowerCase(),temp.toLowerCase());
  assert(path.basename(resolved).startsWith('wb-archive-'));
  await fs.rm(resolved,{recursive:true,force:true});
 }
}
run().catch(error=>{console.error(error);process.exitCode=1});
