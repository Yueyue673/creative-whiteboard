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
  const relationName='停一拍再进入';
  const item={format:'creative-board',version:1,name:'档案纸验收',view:{x:50,y:65,z:1},
   edges:[{id:'given-relation',from:'given-card',to:'given-echo',fromSide:'right',toSide:'left',portsExplicit:true,label:relationName}],
   nodes:[{id:'given-part',type:'frame',storyRole:'part',storyOrder:0,title:'开场',x:10,y:20,w:140,h:42},
    {id:'given-card',type:'note',title:'静',sizeMode:'manual',storyParent:'given-part',x:50,y:100,w:106,h:60},
    {id:'given-echo',type:'note',title:'稍后回到窗边',sizeMode:'manual',x:400,y:175,w:140,h:80}],
   storyDrafts:[{id:'given-script',title:'示例剧本',text:'场景一　窗边\n\n    她翻过一张纸。'}],storyActiveDraft:'given-script'};
  const written=await fetch(base+'/api/boards/archive',{method:'PUT',headers:{'Content-Type':'application/json','If-Match':'new'},body:JSON.stringify(item)});
  assert.equal(written.status,200);
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  const workspace=await browser.newContext({viewport:{width:1360,height:860}});
  const page=await workspace.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base+'/?board=archive');
  await page.waitForFunction(()=>pane(current())?.state()?.boardId==='archive'&&!pane(current()).state().loading);
  const frame=await(await page.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
  await frame.locator('.story-hub').waitFor({state:'attached'});
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.appearance),'archive-paper');
  assert.equal(await frame.evaluate(()=>document.documentElement.dataset.appearance),'archive-paper');
  const authored=()=>frame.evaluate(()=>JSON.stringify({nodes:board.nodes,edges:board.edges,drafts:board.storyDrafts}));
  const before=await authored();
  async function theme(preset){
   await page.locator('#shellMore summary').click();
   await page.locator('#shellMore [data-command=settings]').click();
   await page.locator('#appearanceDialog [data-preset="'+preset+'"]').click();
   await page.locator('#appearanceDone').click();
   await frame.waitForFunction(preset=>document.documentElement.dataset.appearance===preset,preset);
  }
  await theme('resolve');
  const savedWindow=await page.context().newPage();
  await savedWindow.goto(base+'/?board=archive');
  await savedWindow.waitForFunction(()=>window.whiteboardAppearance);
  assert.equal(await savedWindow.evaluate(()=>document.documentElement.dataset.appearance),'resolve');
  await savedWindow.close();
  await theme('archive-paper');
  const paper=frame.locator('[data-id="given-part"].story-root > .inner');
  const folio=await paper.evaluate(el=>{
   const tab=el.querySelector('.story-part-tab'),style=getComputedStyle(tab),panel=getComputedStyle(el,'::before');
   const label=tab.getBoundingClientRect(),frame=el.getBoundingClientRect();
   return {shape:style.clipPath,ink:style.color,tab:style.backgroundColor,panel:panel.backgroundColor,
    ruleBelow:parseFloat(panel.height)===1&&label.bottom<=frame.top+parseFloat(panel.top)+1,compact:label.width<frame.width};
  });
  assert.match(folio.shape,/^(shape|polygon)\(/);
  assert.notEqual(folio.ink,folio.tab);
  assert.notEqual(folio.tab,folio.panel);
  assert(folio.ruleBelow&&folio.compact,'the leaf title uses only its text width above the full-width ownership rule');
  const tabInk=await page.locator('.tab[aria-current=true] .tab-open').evaluate(el=>getComputedStyle(el).color);
  assert.equal(tabInk,'rgb(246, 241, 229)');
  assert.equal(await frame.locator('#canvas').evaluate(el=>getComputedStyle(el).backgroundImage),'none');
  const relation=frame.locator('[data-edge=given-relation] .connector-line');
  const graph=()=>frame.evaluate(()=>{
   const path=document.querySelector('[data-edge=given-relation] .connector-line'),owner=document.querySelector('.story-branch');
   const hub=document.querySelector('.story-hub'),arrow=$('connectorArrow').querySelector('path');
   const manual=getComputedStyle(path),branch=getComputedStyle(owner),joint=getComputedStyle(hub);
   const stem=hub.closest('[data-story-owner]').querySelector('.story-stem');
   const start=stem.getPointAtLength(0),visible=start.matrixTransform(stem.getScreenCTM());
   const paper=document.querySelector('#nodes>[data-id=given-part]').getBoundingClientRect();
   if(Math.abs(visible.x-(paper.left+paper.width/2))>.75||Math.abs(visible.y-paper.bottom)>.75||
      Math.abs(hub.cx.baseVal.value-start.x)>.01||Math.abs(hub.cy.baseVal.value-start.y-16)>.01)
    throw Error('The visible stem and joint must remain centered beneath the archive Part');
   const ink=style=>({color:style.stroke,dash:style.strokeDasharray,marker:style.markerEnd,
    weight:parseFloat(style.strokeWidth)*(style.vectorEffect==='non-scaling-stroke'?1:view().z)});
   return {zoom:view().z,manual:ink(manual),guide:ink(branch),stem:getComputedStyle(stem).stroke,
    arrow:getComputedStyle(arrow).stroke,hub:{x:hub.getAttribute('cx'),y:hub.getAttribute('cy'),edge:joint.stroke,fill:joint.fill},
    label:path.parentElement.querySelector('text').getAttribute('aria-label')};
  });
  const initialGraph=await graph();
  const captionPaper=relation.locator('..').locator('.relation-caption-paper');
  assert(await captionPaper.evaluate(paper=>{
   const box=paper.getBBox(),ink=paper.nextElementSibling.getBBox();
   return box.x<ink.x&&box.x+box.width>ink.x+ink.width&&
    getComputedStyle(paper).display!=='none'&&getComputedStyle(paper).pointerEvents==='none';
  }),'the printed caption surrounds the real text and leaves the gesture layer clear');
  assert.equal(await frame.locator('#creationDock').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(51, 60, 51)');
  for(let i=0;i<5;i++)await frame.locator('#minus').click();
  const overviewGraph=await graph();
  if(process.env.ARCHIVE_EDGE_PROOF)await page.screenshot({path:process.env.ARCHIVE_EDGE_PROOF+'-overview.png'});
  assert.equal(initialGraph.zoom,1);
  assert(overviewGraph.zoom<.55);
  assert.equal(initialGraph.manual.dash,'none');
  assert.equal(initialGraph.guide.dash,'none');
  assert.deepEqual(initialGraph.guide,initialGraph.manual,'owned and hand-drawn lines share their rendered ink, weight and arrow');
  assert.deepEqual(overviewGraph.guide,overviewGraph.manual,'the two routes continue to match at overview scale');
  assert.equal(initialGraph.stem,initialGraph.manual.color);
  assert.match(initialGraph.manual.marker,/#connectorArrow/);
  assert.equal(initialGraph.arrow,'context-stroke','a manual arrow must use the same ink as its own path');
  assert(initialGraph.guide.weight>1&&initialGraph.guide.weight<1.8);
  assert.equal(overviewGraph.guide.weight,initialGraph.guide.weight,'the ownership route should stay above a hairline at overview zoom');
  assert.deepEqual(overviewGraph.hub,initialGraph.hub);
  assert.notEqual(initialGraph.hub.edge,initialGraph.hub.fill,'the hollow socket remains visible on the paper');
  assert.equal(overviewGraph.label,relationName);
  for(let i=0;i<5;i++)await frame.locator('#plus').click();
  if(process.env.ARCHIVE_EDGE_PROOF)await page.screenshot({path:process.env.ARCHIVE_EDGE_PROOF+'-normal.png'});
  const point=await relation.evaluate(path=>{
   const length=path.getTotalLength(),point=path.getPointAtLength(length*.66).matrixTransform(path.getScreenCTM());
   return {x:point.x,y:point.y};
  });
  const iframe=await(await page.evaluateHandle(()=>frames.get(current().id))).asElement().boundingBox();
  await page.mouse.click(iframe.x+point.x,iframe.y+point.y);
  const highlighted=await graph();
  assert.notEqual(highlighted.manual.color,initialGraph.manual.color);
  assert.equal(highlighted.arrow,'context-stroke');
  assert.deepEqual(highlighted.hub,initialGraph.hub);
  await frame.getByRole('button',{name:'连线操作',exact:true}).click();
  const note=frame.locator('#connectorLabelInput');
  assert.equal(await note.inputValue(),relationName);
  await note.fill('试改说明');
  await frame.getByRole('button',{name:'保存说明',exact:true}).click();
  assert.equal((await graph()).label,'试改说明');
  await page.keyboard.press('Control+z');
  assert.equal((await graph()).label,relationName);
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
  const art=await page.evaluate(()=>{
   const sample=document.createElement('canvas');
   sample.width=500;sample.height=160;
   const ink=sample.getContext('2d');
   ink.fillStyle='#829b93';ink.fillRect(0,0,500,160);
   ink.fillStyle='#f7efd4';ink.fillRect(36,28,150,98);
   return sample.toDataURL('image/png');
  });
  const closeCards={format:'creative-board',version:1,name:'选中工具验收',view:{x:8,y:36,z:.75},edges:[],nodes:[
   {id:'opening',type:'frame',storyRole:'part',storyOrder:0,title:'段落一',x:42,y:42,w:128,h:42},
   {id:'wide',type:'image',image:art,title:'窗台上的光',storyFit:true,sizeMode:'auto',x:38,y:150,w:340,h:160},
   {id:'short',type:'note',title:'静',color:'#fff0aa',storyFit:true,sizeMode:'auto',x:146,y:338,w:72,h:75},
   {id:'next',type:'note',title:'顺着光线',sizeMode:'manual',x:268,y:420,w:130,h:85}
  ]};
  const savedCards=await fetch(base+'/api/boards/card-tools',{method:'PUT',headers:{'Content-Type':'application/json','If-Match':'new'},body:JSON.stringify(closeCards)});
  assert.equal(savedCards.status,200);
  const cardContext=await browser.newContext({viewport:{width:320,height:740},reducedMotion:'reduce'});
  await cardContext.addInitScript(()=>{
   if(localStorage.getItem('creative-appearance-v1')===null)
    localStorage.setItem('creative-appearance-v1',JSON.stringify({preset:'archive-paper',note:'#fff0aa'}));
  });
  const cardPage=await cardContext.newPage();
  cardPage.on('pageerror',error=>errors.push(error.message));
  await cardPage.goto(base+'/?board=card-tools');
  await cardPage.waitForFunction(()=>pane(current())?.state()?.boardId==='card-tools'&&!pane(current()).state().loading);
  const cardFrame=await(await cardPage.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
  await cardFrame.waitForFunction(()=>document.documentElement.dataset.appearance==='archive-paper'&&
   document.querySelector('[data-id=wide] img')?.naturalWidth===500&&document.querySelector('[data-id=short].story-auto'));
  const card=id=>cardFrame.locator('#nodes>[data-id="'+id+'"]');
  const settledSize=id=>cardFrame.evaluate(async key=>{
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   const node=board.nodes.find(n=>n.id===key);
   return [node.w,node.h];
  },id);
  const shortSize=await settledSize('short');
  await card('short').click();
  assert.deepEqual(await settledSize('short'),shortSize);
  const box=await card('short').boundingBox(),image=await card('wide').boundingBox();
  const tools=card('short').locator('.block-actions'),bar=await tools.boundingBox();
  const viewport=await cardFrame.locator('#canvas').boundingBox();
  const overlaps=(a,b)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y;
  assert(!overlaps(box,image),'the two synthetic cards have enough space to stand apart');
  assert(box.y-image.y-image.height<bar.height,'the chosen spacing is smaller than the action bar');
  assert(!overlaps(bar,image),'the small card action bar must leave the nearby unlinked wide image readable: '+JSON.stringify({bar,image,box}));
  assert(!overlaps(bar,box));
  assert(Math.max(bar.y-box.y-box.height,box.y-bar.y-bar.height,0)<100,'the actions stay near the selected card');
  assert(bar.x>=viewport.x&&bar.x+bar.width<=viewport.x+viewport.width);
  if(process.env.ARCHIVE_SELECTION_PROOF)await cardPage.screenshot({path:process.env.ARCHIVE_SELECTION_PROOF});
  await card('wide').click();
  assert(!overlaps(await card('wide').locator('.block-actions').boundingBox(),box));
  await card('short').click();
  await card('short').dblclick();
  await card('short').locator('#title').waitFor();
  assert.deepEqual(await settledSize('short'),shortSize);
  await cardPage.keyboard.press('Escape');
  assert.deepEqual(await settledSize('short'),shortSize);
  await tools.getByRole('button',{name:'展开编辑',exact:true}).focus();
  await cardPage.keyboard.press('Enter');
  const editor=cardFrame.locator('#dialog');
  await editor.locator('#title').waitFor();
  await editor.locator('#title').fill('静下来');
  await cardPage.keyboard.press('Escape');
  assert.equal(await editor.isVisible(),false);
  await cardPage.keyboard.press('Control+z');
  assert.equal(await cardFrame.evaluate(()=>board.nodes.find(n=>n.id==='short').title),'静');
  assert.deepEqual(await settledSize('short'),shortSize,'undoing a title edit keeps the restored card fully fitted while deselected');
  await card('short').click();
  const center=async locator=>{
   const rect=await locator.boundingBox();
   assert(rect);
   return {x:rect.x+rect.width/2,y:rect.y+rect.height/2};
  };
  const port=card('short').locator('[data-port=right]');
  assert(await port.evaluate(el=>{
   const r=el.getBoundingClientRect();
   return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el;
  }));
  const start=await center(port),destination=await center(card('next'));
  await cardPage.mouse.move(start.x,start.y);
  await cardPage.mouse.down();
  await cardPage.mouse.move(destination.x,destination.y,{steps:12});
  await cardPage.mouse.up();
  await cardFrame.waitForFunction(()=>board.edges.some(e=>e.from==='short'&&e.to==='next'));
  const read=()=>cardFrame.evaluate(async()=>{
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   return {nodes:clone(board.nodes),edges:clone(board.edges),history:history.length};
  });
  const connected=await read();
  const intoPart=async()=>{
   const source=await center(card('short')),part=await center(card('opening').locator('h3'));
   await cardPage.mouse.move(source.x,source.y);
   await cardPage.mouse.down();
   await cardPage.mouse.move(part.x,part.y,{steps:12});
   assert.match(await cardFrame.locator('.story-drop-status').textContent(),/收进 段落一/);
  };
  await intoPart();
  await cardPage.keyboard.press('Escape');
  await cardPage.mouse.up();
  assert.deepEqual(await read(),connected);
  await intoPart();
  await cardPage.mouse.up();
  assert.equal(await cardFrame.evaluate(()=>board.nodes.find(n=>n.id==='short').storyParent),'opening');
  assert.deepEqual((await read()).edges,connected.edges);
  await cardPage.keyboard.press('Control+z');
  assert.deepEqual(await read(),connected);
  assert.deepEqual(await settledSize('short'),shortSize);
  console.log('Archive selection bar avoids nearby unlinked artwork; keyboard edit, link port, ownership, cancellation and undo verified');
  const cardColor=id=>card(id).evaluate(el=>getComputedStyle(el).backgroundColor);
  const previousColor=await cardColor('short');
  assert.equal(previousColor,'rgb(255, 240, 170)','the existing author-supplied yellow stays exact under the archive preset');
  const addInspiration=async title=>{
   await cardFrame.locator('.story-tools summary').click();
   await cardFrame.getByRole('button',{name:'新建灵感卡',exact:true}).click();
   await cardFrame.locator('#nodes .node.active #title').fill(title);
   await cardPage.keyboard.press('Escape');
   return cardFrame.evaluate(value=>clone(board.nodes.find(n=>n.title===value)),title);
  };
  for(const width of [320,1360]){
   await cardPage.setViewportSize({width,height:740});
   await cardFrame.waitForFunction(width=>canvas.clientWidth===width,width);
   const added=await addInspiration('潮 '+width);
   if(process.env.ARCHIVE_DEFAULT_PROOF)await cardPage.screenshot({path:process.env.ARCHIVE_DEFAULT_PROOF+'-'+width+'.png'});
   assert.equal(added.color,'#f8efdb','archive default paper should use a subdued warm color');
   assert.equal(await cardColor(added.id),'rgb(248, 239, 219)');
   assert.equal(await cardColor('short'),previousColor);
   const contrast=await card(added.id).evaluate(el=>{
    const surface=getComputedStyle(el).backgroundColor,ink=getComputedStyle(el.querySelector('[data-preview-id=title]')).color;
    const luminance=color=>color.match(/\d+/g).slice(0,3).map(Number).map(value=>{
     const channel=value/255;
     return channel<=.04045?channel/12.92:((channel+.055)/1.055)**2.4;
    }).reduce((sum,value,i)=>sum+value*[.2126,.7152,.0722][i],0);
    return (luminance(surface)+.05)/(luminance(ink)+.05);
   });
   assert(contrast>=4.5,'the pale paper keeps the actual title legible');
  }
  await cardPage.locator('#shellMore summary').click();
  await cardPage.locator('#shellMore [data-command=settings]').click();
  const settings=cardPage.locator('#appearanceDialog'),noteColor=settings.locator('[data-hex=note]');
  assert.equal(await noteColor.inputValue(),'#f8efdb');
  await noteColor.fill('#fff0aa');
  await noteColor.press('Enter');
  await settings.locator('[data-preset=resolve]').click();
  await settings.locator('[data-preset=archive-paper]').click();
  assert.equal(await noteColor.inputValue(),'#fff0aa','an explicitly chosen yellow remains personal');
  await settings.locator('#appearanceDone').click();
  const customized=await addInspiration('自选黄纸');
  assert.equal(customized.color,'#fff0aa');
  assert.equal(await cardColor('short'),previousColor);
  await cardContext.close();

  const firstDraft={id:'first-draft',title:'第一份稿',text:Array.from({length:45},(_,i)=>'场景 '+(i+1)+'　窗灯亮了一次。').join('\n')};
  const scriptBoard={...item,name:'分栏剧本验收',nodes:[...item.nodes,
   {id:'given-next',type:'frame',storyRole:'part',storyOrder:1,title:'下一段',x:230,y:20,w:130,h:42}],
   view:{...item.view,x:255},storyDrafts:[firstDraft],storyActiveDraft:firstDraft.id};
  const writtenScript=await fetch(base+'/api/boards/script-flow',{method:'PUT',headers:{'Content-Type':'application/json','If-Match':'new'},body:JSON.stringify(scriptBoard)});
  assert.equal(writtenScript.status,200);
  const scriptContext=await browser.newContext({viewport:{width:840,height:840},reducedMotion:'reduce'});
  await scriptContext.addInitScript(()=>{
   if(localStorage.getItem('creative-appearance-v1')===null)
    localStorage.setItem('creative-appearance-v1',JSON.stringify({preset:'archive-paper'}));
  });
  const scriptPage=await scriptContext.newPage();
  scriptPage.on('pageerror',error=>errors.push(error.message));
  await scriptPage.goto(base+'/?board=script-flow');
  await scriptPage.waitForFunction(()=>current()?.boardId==='script-flow'&&pane(current())?.state()?.loading===false);
  const activeScriptFrame=async()=>await(await scriptPage.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
  let scriptFrame=await activeScriptFrame();
  await scriptPage.locator('#splitToggle').click();
  await scriptFrame.waitForFunction(()=>canvas.clientWidth===420);
  const showScripts=async()=>{
   await scriptFrame.locator('.story-tools summary').click();
   await scriptFrame.getByRole('button',{name:'打开剧本',exact:true}).click();
  };
  await showScripts();
  const select=scriptFrame.locator('#storyScriptPick'),body=scriptFrame.locator('#storyScriptBody');
  const cursor=()=>body.evaluate(el=>({start:el.selectionStart,end:el.selectionEnd,direction:el.selectionDirection,top:el.scrollTop}));
  assert(await select.evaluate(el=>document.activeElement===el));
  await body.focus();
  await body.press('Control+Home');
  for(let i=0;i<16;i++)await body.press('ArrowDown');
  await body.press('End');
  await body.press('Shift+Home');
  const firstPosition=await cursor();
  assert(firstPosition.start>0&&firstPosition.end>firstPosition.start&&firstPosition.top>0);
  await scriptFrame.locator('#storyScriptNew').click();
  const scriptName=scriptFrame.locator('#storyScriptTitle');
  assert(await body.evaluate(el=>document.activeElement===el&&!el.value&&!el.placeholder));
  await scriptFrame.locator('#storyScriptRename').click();
  assert(await scriptName.evaluate(el=>document.activeElement===el));
  await scriptName.fill('第二份稿');
  await scriptName.press('Enter');
  assert(await body.evaluate(el=>document.activeElement===el));
  const secondText='内景。她轻轻把纸放在桌上。';
  await scriptPage.keyboard.insertText(secondText);
  await body.press('ArrowLeft');
  const secondPosition=await cursor(),secondId=await select.inputValue();
  await select.focus();
  await select.press('Home');
  assert.equal(await select.inputValue(),firstDraft.id);
  assert.equal(await body.inputValue(),firstDraft.text);
  assert.deepEqual(await cursor(),firstPosition,'returning to a draft should keep the author’s selection and scrolling');
  await select.press('End');
  assert.equal(await select.inputValue(),secondId);
  assert.equal(await body.inputValue(),secondText);
  assert.deepEqual(await cursor(),secondPosition);
  await select.press('Home');
  assert.deepEqual(await cursor(),firstPosition);
  await scriptFrame.locator('#storyScriptClose').click();
  await showScripts();
  assert(await select.evaluate(el=>el===document.activeElement));
  for(let i=0;i<3;i++)await scriptPage.keyboard.press('Tab');
  assert(await body.evaluate(el=>el===document.activeElement));
  assert.deepEqual(await cursor(),firstPosition);
  assert(await scriptFrame.evaluate(()=>persist()));
  const reopened=await(await fetch(base+'/api/boards/script-flow')).json();
  assert.deepEqual(reopened.storyDrafts,[firstDraft,{id:secondId,title:'第二份稿',text:secondText}]);
  assert.equal(reopened.storyActiveDraft,firstDraft.id);
  await scriptPage.reload();
  await scriptPage.waitForFunction(()=>current()?.boardId==='script-flow'&&pane(current())?.state()?.loading===false);
  scriptFrame=await activeScriptFrame();
  assert.equal(await scriptFrame.locator('#storyScriptPick').inputValue(),firstDraft.id);
  assert.equal(await scriptFrame.locator('#storyScriptBody').inputValue(),firstDraft.text);
  assert(await scriptPage.locator('.right-empty').isVisible());
  for(const [width,height] of [[420,650],[320,650],[420,1440]]){
   if(width===320)await scriptPage.locator('#splitToggle').click();
   await scriptPage.setViewportSize({width:width===320?320:width*2,height});
   if(height===1440)await scriptPage.locator('#splitToggle').click();
   await scriptFrame.waitForFunction(width=>canvas.clientWidth===width,width,{timeout:5000});
   await scriptFrame.locator('#fit').click();
   await scriptFrame.locator('[data-id=given-part] h3').click();
   const toggle=scriptFrame.locator('.story-tools summary'),toolList=scriptFrame.locator('.story-tool-list');
   const last=toolList.getByRole('button',{name:'打开剧本',exact:true});
   const snapshot=()=>scriptFrame.evaluate(()=>clone({nodes:board.nodes,edges:board.edges,drafts:board.storyDrafts,view:view(),
    canvasScroll:canvas.scrollTop,scriptScroll:$('storyScriptBody').scrollTop}));
   const beforeMenu=await snapshot();
   const menuFits=()=>toolList.evaluate(el=>el.getBoundingClientRect().bottom<=canvas.getBoundingClientRect().bottom);
   const canClickLast=()=>last.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
   });
   await toggle.click();
   await toolList.getByRole('group',{name:'开场',exact:true}).waitFor();
   await scriptFrame.waitForFunction(()=>{
    const list=document.querySelector('.story-tool-list');
    return Math.abs(list.getBoundingClientRect().bottom-canvas.getBoundingClientRect().bottom)<=7||
     list.scrollHeight-list.clientHeight<=1;
   },null,{timeout:5000});
   assert(await menuFits(),'the open menu should fit inside the shortened canvas');
   const menuSize=await toolList.evaluate(el=>({scroll:el.scrollHeight,visible:el.clientHeight,canvas:canvas.clientHeight,max:el.style.maxHeight}));
   const overflows=menuSize.scroll-menuSize.visible>1;
   assert.equal(overflows,height===650,JSON.stringify({width,height,menuSize}));
   if(overflows){
    await toolList.hover({position:{x:30,y:30}});
    await scriptPage.mouse.wheel(0,650);
    await scriptFrame.waitForFunction(()=>document.querySelector('.story-tool-list').scrollTop>0);
   }
   assert(await canClickLast());
   if(height===650){
    await toggle.press('Escape');
    assert.equal(await toolList.isVisible(),false);
    await toggle.press('Enter');
    await toolList.waitFor();
    const count=await toolList.getByRole('button').count();
    for(let i=0;i<=count&&!(await last.evaluate(el=>el===document.activeElement));i++)await scriptPage.keyboard.press('Tab');
    assert(await last.evaluate(el=>el===document.activeElement),'Tab reaches the last action in the scrollable menu');
    assert(await canClickLast());
    await scriptPage.keyboard.press('Escape');
    assert.equal(await toolList.isVisible(),false);
    assert(await toggle.evaluate(el=>el===document.activeElement));
   }else await toggle.click();
   assert.deepEqual(await snapshot(),beforeMenu);
  }
  await scriptContext.close();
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
