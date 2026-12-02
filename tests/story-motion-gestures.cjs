const assert = require('node:assert/strict');

async function exerciseMotion(browser,base,sample,mode) {
  const id='motion-'+mode;
  const response=await fetch(base+'/api/boards/'+id,{
    method:'PUT',headers:{'If-Match':'new','Content-Type':'application/json'},body:JSON.stringify(sample)
  });
  assert.equal(response.status,200);
  const page=await browser.newPage({viewport:{width:1360,height:860},reducedMotion:mode});
  try {
    await page.addInitScript(()=>window.addEventListener('keydown',event=>{
      const probe=window.storyMotionProbe;
      if(event.key==='Escape'&&probe)probe.whenEscaped=probe.sample().y;
    },true));
    await page.goto(base+'/?board='+id);
    await page.waitForFunction(id=>pane(current())?.state()?.boardId===id&&!pane(current()).state().loading,id);
    const frame=await(await page.evaluateHandle(()=>frames.get(current().id))).asElement().contentFrame();
    const find=id=>frame.locator('#nodes>[data-id="'+id+'"]');
    await find('portrait').locator('.edit-scroll img').first().evaluate(img=>img.decode());
    await frame.locator('#fit').click();
    await frame.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert.equal(await frame.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches),mode==='reduce');
    const current=()=>frame.evaluate(()=>clone({nodes:board.nodes,edges:board.edges}));
    const original=await current();
    const first=await find('first').boundingBox(), second=await find('second').boundingBox();
    const frameOrigin=await(await frame.frameElement()).boundingBox();
    const firstY=first.y-frameOrigin.y,secondY=second.y-frameOrigin.y;

    // Sample the painted boxes and SVG endpoints in the same animation frame.
    // The paths are converted into screen coordinates, including CSS transforms.
    await frame.evaluate(()=>{
      const rect=id=>document.querySelector('#nodes>[data-id="'+id+'"]').getBoundingClientRect();
      const endpoint=(selector,end)=>{
        const path=document.querySelector(selector);
        return path.getPointAtLength(end?path.getTotalLength():0).matrixTransform(path.getScreenCTM());
      };
      const sample=()=>{
        const a=rect('first'), b=rect('second'), card=rect('pause');
        const stem=endpoint('[data-story-owner="second"] .story-stem',false);
        const branch=endpoint('[data-story-owner="second"] [data-story-card="pause"]',true);
        const manual=endpoint('[data-edge="echo"] .connector-line',false);
        return {y:b.y, offsets:[stem.x-(b.left+b.right)/2,stem.y-b.bottom,branch.x-card.left,branch.y-card.top,manual.x-(a.left+a.right)/2,manual.y-a.bottom]};
      };
      let token;
      const probe=window.storyMotionProbe={sample,arm(){
        cancelAnimationFrame(token);
        probe.original=sample();
        probe.frames=[];
        document.addEventListener('pointermove',event=>{
          const start=event.timeStamp;
          const paint=()=>{
            const row=sample();
            row.ms=performance.now()-start;
            probe.frames.push(row);
            if(row.ms<350)token=requestAnimationFrame(paint);
          };
          token=requestAnimationFrame(paint);
        },{capture:true,once:true});
      },stop(){cancelAnimationFrame(token)}};
    });
    const begin=async()=>{
      await page.mouse.move(first.x+first.width*.36,first.y+first.height*.38);
      await page.mouse.down();
      assert.equal(await frame.evaluate(()=>gesture?.type),'story');
      await frame.evaluate(()=>storyMotionProbe.arm());
      await page.mouse.move(second.x+second.width*.14,second.y+second.height*.84);
    };
    const trace=()=>frame.evaluate(()=>({frames:storyMotionProbe.frames,base:storyMotionProbe.original}));
    const same=(x,y)=>Math.abs(x-y)<=.75;
    const between=y=>y>firstY+1&&y<secondY-1;
    const checkAnchors=({frames,base})=>{
      const deviation=Math.max(...frames.flatMap(row=>row.offsets.map((offset,i)=>Math.abs(offset-base.offsets[i]))));
      assert(deviation<=1.25,'a painted connector detached by '+deviation.toFixed(2)+' CSS pixels');
      return deviation;
    };
    await begin();
    await frame.waitForFunction(()=>storyMotionProbe.frames?.at(-1)?.ms>=240);
    const full=await trace();
    const moved=full.frames.filter(row=>!same(row.y,secondY));
    const intermediate=moved.filter(row=>between(row.y));
    assert(moved.length&&same(moved.at(-1).y,firstY),'neighbour settles while the pointer stays held');
    const deviation=checkAnchors(full);
    if(mode==='reduce'){
      assert.equal(intermediate.length,0,'reduced motion should settle on the first painted change');
    }else{
      assert(intermediate.some(row=>row.ms<=100),'expected an intermediate neighbour position in the first 100ms: '+JSON.stringify(moved.map(({ms,y})=>[Math.round(ms),Math.round(y)])));
    }
    await page.mouse.up();
    const dropped=await current();
    assert.equal(dropped.nodes.find(n=>n.id==='first').storyOrder,1);
    assert.deepEqual(dropped.edges,original.edges);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await current(),original);

    if(mode!=='reduce'){
      await begin();
      await frame.waitForFunction(([top,bottom])=>{
        const y=storyMotionProbe.sample().y;
        return y>top+1&&y<bottom-1;
      },[firstY,secondY],{timeout:1300,polling:'raf'});
      await page.keyboard.press('Escape');
      assert(between(await frame.evaluate(()=>storyMotionProbe.whenEscaped)),'Escape arrived before the animation finished');
      assert(same((await find('second').boundingBox()).y,second.y),'Escape restores the actual rectangle immediately');
      await page.mouse.up();
      await frame.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      assert(same((await find('second').boundingBox()).y,second.y),'a canceled animation did not restart');
      assert.deepEqual(await current(),original);
    }
    const firstInterpolated=intermediate.length?Math.round(intermediate[0].ms)+'ms':'immediate';
    console.log('Pointer motion ('+mode+'): '+firstInterpolated+', '+intermediate.length+' intermediate frames, maximum anchor deviation '+deviation.toFixed(2)+'px; undo restored the board.');
  } finally {
    await page.close();
  }
}
module.exports=exerciseMotion;
