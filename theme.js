// Paper ink follows the displayed color; stored colors and authored text stay intact.
const paperSurface=(()=>{
 const cache=new Map(),rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
 const luminance=value=>value.map(c=>{c/=255;return c<=.04045?c/12.92:((c+.055)/1.055)**2.4}).reduce((sum,c,i)=>sum+c*[.2126,.7152,.0722][i],0);
 const contrast=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);
 const css=value=>'#'+value.map(c=>c.toString(16).padStart(2,'0')).join('');
 return n=>{
  if(n.type==='frame'||n.type!=='table'&&(n.assetId||n.mediaId)||(n.color||'').toLowerCase()==='#ffffff')return null;
  const color=(/^#[\da-f]{6}$/i.test(n.color||'')?n.color:colors[0]).toLowerCase();
  if(cache.has(color))return cache.get(color);
  const background=rgb(color),dark=rgb('#242529'),light=rgb('#eeeef0');
  const ink=contrast(dark,background)>=4.5?dark:contrast(light,background)>=4.5?light:
   contrast([0,0,0],background)>=contrast([255,255,255],background)?[0,0,0]:[255,255,255];
  let caption=ink;
  for(let step=60;step<=100;step++){
   const candidate=ink.map((c,i)=>Math.round(background[i]+(c-background[i])*step/100));
   if(contrast(candidate,background)>=4.5){caption=candidate;break}
  }
  const value={ink:css(ink),caption:css(caption),edge:'rgba('+ink.join(',')+',0.3)',header:'rgba('+ink.join(',')+',0.06)',dark:luminance(ink)>luminance(background)};
  cache.set(color,value);return value;
 };
})();
function contentSurfaceClass(n){
 if(n.type!=='table'&&(n.assetId||n.mediaId)||(n.color||'').toLowerCase()==='#ffffff')return 'theme-surface';
 return paperSurface(n)?.dark?'theme-dark':'';
}
function contentSurfaceStyle(n){const paper=paperSurface(n);return paper?'--paper-ink:'+paper.ink+';--paper-caption:'+paper.caption+';--paper-edge:'+paper.edge+';--paper-header:'+paper.header+';':''}
(()=>{const before=noteMarkup;noteMarkup=function(n){const extra=contentSurfaceClass(n);return before(n)
 .replace('class="node ','class="node '+(extra?extra+' ':''))
 .replace('style="','style="'+contentSurfaceStyle(n))}})();
document.addEventListener('DOMContentLoaded',()=>{
 const tools={
  '#add':'M5 3h14v12l-5 6H5z M14 21v-6h5',
  '#addTable':'M3 5h18v14H3z M3 10h18 M3 14h18 M10 5v14',
  '#import':'M12 3v11m-4-4 4 4 4-4 M4 14v5h16v-5',
  '#undo':'m9 5-5 5 5 5 M5 10h9a5 5 0 0 1 5 5v3',
  '#redo':'m15 5 5 5-5 5 M19 10h-9a5 5 0 0 0-5 5v3',
  '#collectToLibrary':'M3 7h7l2 2h9v10H3z M3 7V5h7l2 2h7',
  '#drawingTools>summary':'m4 16 10-11 4 4-10 11-5 1z M12 7l4 4',
  '#addDocument':'M5 3h10l4 4v14H5z M14 3v5h5 M8 12h8 M8 16h6'
 };
 for(const [selector,path] of Object.entries(tools)){
  const control=document.querySelector('#creationDock '+selector);
  if(!control)continue;
  control.title=control.title||control.getAttribute('aria-label')||control.textContent;
  control.classList.add('archive-tool');
  const drawing='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="'+path+'" fill="none" stroke="black" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  control.style.setProperty('--tool-mark','url("data:image/svg+xml,'+encodeURIComponent(drawing)+'")');
 }
});
