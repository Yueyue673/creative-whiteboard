const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {spawn}=require('node:child_process'),{chromium}=require('playwright');

async function main(){
 const temp=await fs.realpath(os.tmpdir()),data=await fs.mkdtemp(path.join(temp,'wb-lib-')),root=path.resolve(__dirname,'..');
 const port=await require('./browser-port.cjs')(),base='http://127.0.0.1:'+port,proof=process.env.ARCHIVE_LIBRARY_PROOF;
 const server=spawn(process.env.PYTHON||'python',['server.py'],{cwd:root,windowsHide:true,env:{...process.env,
  CREATIVE_BOARD_DATA_DIR:data,CREATIVE_BOARD_PORT:String(port)}});
 let browser;
 try{
  for(let i=0;;i++){
   try{if((await fetch(base+'/api/health')).ok)break}catch{}
   assert(i<80,'Server did not start');
   await new Promise(r=>setTimeout(r,100));
  }
  async function put(route,value){
   const found=await fetch(base+route),etag=found.headers.get('ETag')||'new';
   await found.arrayBuffer();
   const response=await fetch(base+route,{method:'PUT',headers:{'Content-Type':'application/json','If-Match':etag},body:JSON.stringify(value)});
   assert.equal(response.status,200,await response.text());
  }
  await put('/api/boards/sample',{format:'creative-board',version:1,name:'档案纸样例',nodes:[
   {id:'take-note',type:'note',title:'继续写',body:'给定正文',x:80,y:100,w:270,h:156,sizeMode:'manual'}],edges:[],view:{x:32,y:32,z:1}});
  const folder='拍摄资料',resource='archive-given-01',original='晨雾参考';
  const assets=Array.from({length:19},(_,i)=>{
   const id=i===0?resource:'archive-given-'+(i+1);
   return {id,title:i===0?original:'收录资料 '+String(i+1).padStart(2,'0'),path:'',folder,mime:'application/x-creative-bundle',size:0,
    notes:'镜头和构图参考',tags:['公开样例'],bundle:{nodes:[{id:'paper',type:'note',title:i===0?original:'镜头备选',body:'给定的合成资料，用来检验查找和取用。',x:0,y:0,w:270,h:150,sizeMode:'manual'}],edges:[]}};
  });
  await put('/api/assets',{folders:[folder,folder+'/参考图'],assets:[...assets,
   {id:'board-attachment',title:'给定白板附件',mime:'text/plain',path:'',folder:'',size:0,tags:[],attachmentBoard:'sample'}]});
  const stored=await(await fetch(base+'/api/assets')).json();
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  const results=[];
  for(const width of [1360,320]){
   const context=await browser.newContext({viewport:{width,height:700},reducedMotion:'reduce'});
   await context.addInitScript(()=>{localStorage.setItem('creative-appearance-v1',JSON.stringify({preset:'archive-paper'}));
    localStorage.setItem('creative-interface',JSON.stringify({width:300,scale:1}))});
   const p=await context.newPage(),errors=[];
   p.setDefaultTimeout(10000);
   p.on('pageerror',error=>errors.push(error.message));
   await p.goto(base+'/?board=sample');
   await p.waitForFunction(()=>pane(current())?.state()?.boardId==='sample'&&!pane(current()).state().loading);
   if(await p.locator('#openBoards').getAttribute('aria-expanded')!=='true')await p.locator('#openBoards').click();
   await p.waitForFunction(()=>whiteboardWorkspace.explorer());
   const ex=p.frames().find(f=>new URL(f.url()).searchParams.get('explorer')==='1');
   const frame=await(await p.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
   await ex.locator('#assetsButton').click();
   await ex.locator('[data-asub="'+folder+'"]').dblclick();
   await ex.locator('[data-asset="'+resource+'"]').waitFor();
   const geometry=await ex.evaluate(()=>{
    const columns=$('assetList').parentElement,r=columns.getBoundingClientRect(),pane=$('assetPane').getBoundingClientRect(),
     rows=[...$('assetList').querySelectorAll('[data-asset]')];
    const first=rows[0].getBoundingClientRect(),end=r.bottom;
    const visible=rows.filter(el=>{const b=el.getBoundingClientRect();return b.top>=r.top-.5&&b.bottom<=end+.5}).length;
    const header=[...$('assetPane').children].filter(el=>!el.hidden&&el.getBoundingClientRect().height&&el.getBoundingClientRect().top<r.top)
     .map(el=>({id:el.id||el.className,top:Math.round(el.getBoundingClientRect().top),h:Math.round(el.getBoundingClientRect().height)}));
    return {chrome:Math.round(r.top-pane.top),rowHeight:Math.round(first.height),visible,header,bottom:Math.round(pane.bottom-r.bottom),
     overflow:document.documentElement.scrollWidth>innerWidth};
   });
   results.push({width,...geometry});
   if(proof)await p.screenshot({path:proof+'-'+width+'.png'});
   if(process.env.ARCHIVE_LIBRARY_BASELINE==='1'){await context.close();continue}
   const row=ex.locator('[data-asset="'+resource+'"]');
   if(width===1360){
    const item=await row.locator('b').first().boundingBox();
    const canvas=await frame.locator('#canvas').boundingBox();
    assert(item&&canvas,'both the resource and the destination canvas must be on screen');
    const start={x:item.x+item.width/2,y:item.y+item.height/2};
    const drop={x:canvas.x+canvas.width*.62,y:canvas.y+canvas.height*.44};
    await p.mouse.move(start.x,start.y);
    await p.mouse.down();
    await p.mouse.move(drop.x,drop.y,{steps:20});
    await p.mouse.move(drop.x+4,drop.y+4);
    await p.mouse.up();
    await frame.waitForFunction(title=>board.nodes.some(n=>n.title===title),original);
    assert(await frame.evaluate(()=>persist()));
    assert((await(await fetch(base+'/api/boards/sample')).json()).nodes.some(n=>n.title===original));
   }
   assert(geometry.visible>=3,'at least three full materials should fit on first screen');
   const filters=ex.getByRole('button',{name:'筛选与排序',exact:true});
   const kind=ex.locator('.wf-library-type select'),order=ex.locator('.wf-library-order select');
   assert.equal(await kind.isVisible(),false);
   await filters.click();
   assert.equal(await kind.isVisible(),true);
   assert.equal(await order.isVisible(),true);
   await kind.selectOption('图片');
   assert.equal(await ex.locator('#assetList [data-asset]').count(),0);
   await kind.selectOption('all');
   await row.waitFor();
   await order.selectOption('recent');
   await ex.getByRole('button',{name:/筛选与排序，已有 1 项调整/}).click();
   assert.equal(await order.isVisible(),false);
   await ex.getByRole('button',{name:/筛选与排序，已有 1 项调整/}).click();
   await order.selectOption('original');
   await filters.click();
   await ex.locator('#assetSearch').fill(original);
   await row.locator('[data-asset-preview]').click();
   await ex.locator('#pieceList').waitFor();
   await ex.getByRole('button',{name:'返回内容库',exact:true}).click();
   assert.equal(await ex.locator('#assetSearch').inputValue(),original);
   await ex.locator('#assetSearch').fill('');
   await ex.locator('#assetUp').click();
   await ex.locator('[data-asub="'+folder+'"]').dblclick();
   await ex.locator('[data-asset="'+resource+'"]').waitFor();
   const end=await(await fetch(base+'/api/assets')).json();
   assert.deepEqual(end.assets,stored.assets);
   assert.deepEqual(errors,[]);
   assert(!geometry.overflow);
   await context.close();
  }
  console.log(JSON.stringify(results));
 }finally{
  if(browser)await browser.close();
  if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}
  const resolved=await fs.realpath(data);
  assert.equal(path.dirname(resolved).toLowerCase(),temp.toLowerCase());
  assert(path.basename(resolved).startsWith('wb-lib-'));
  await fs.rm(resolved,{recursive:true,force:true});
 }
}
main().catch(e=>{console.error(e);process.exitCode=1});
