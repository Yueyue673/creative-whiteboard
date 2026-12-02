(() => {
 'use strict';

 const panel=document.createElement('aside');
 panel.id='storyScripts';
 panel.hidden=true;
 panel.setAttribute('aria-label','剧本');
 panel.innerHTML='<div class="story-script-heading"><strong>剧本</strong><div><button type="button" id="storyScriptNew">新建</button><button type="button" id="storyScriptClose">关闭</button></div></div>'+
  '<div class="story-script-picker"><select id="storyScriptPick" aria-label="打开剧本"></select>'+
  '<button type="button" id="storyScriptRename" aria-expanded="false" aria-controls="storyScriptNameRow">改名</button>'+
  '<button type="button" id="storyScriptIndent" title="缩进当前行，或按 Ctrl+M">台词缩进</button></div>'+
  '<div class="story-script-editor" hidden><div class="story-script-title" id="storyScriptNameRow" hidden><input id="storyScriptTitle" maxlength="120" aria-label="剧本名称"></div>'+
  '<textarea id="storyScriptBody" aria-label="剧本正文" maxlength="250000" spellcheck="false"></textarea></div>';
 const scriptIcons={
  storyScriptNew:'M12 4v16M4 12h16',
  storyScriptClose:'M6 6l12 12M18 6 6 18',
  storyScriptRename:'m5 15 9-9 4 4-9 9-5 1zM12 8l4 4',
  storyScriptIndent:'M4 5h16M12 10h8M12 15h8M4 20h16M3 9l4 3-4 3'
 };
 for(const [id,path] of Object.entries(scriptIcons)){
  const button=panel.querySelector('#'+id),label=button.textContent;
  button.setAttribute('aria-label',label);button.title=button.title||label;
  button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+path+'"/></svg>';
 }
 document.querySelector('main').append(panel);
 const pick=$('storyScriptPick'),title=$('storyScriptTitle'),body=$('storyScriptBody'),create=$('storyScriptNew'),indent=$('storyScriptIndent');
 const picker=panel.querySelector('.story-script-picker'),editor=panel.querySelector('.story-script-editor');
 const rename=$('storyScriptRename'),nameRow=$('storyScriptNameRow'),createLabel=document.createElement('span');
 createLabel.textContent='新建剧本';
 createLabel.hidden=true;
 create.append(createLabel);
 create.setAttribute('aria-label',createLabel.textContent);
 create.title=createLabel.textContent;
 function showName(open){
  nameRow.hidden=!open;
  rename.setAttribute('aria-expanded',String(open));
  if(open){title.focus();title.select()}
 }
 rename.onclick=()=>showName(nameRow.hidden);
 title.onblur=event=>{if(event.relatedTarget!==rename)showName(false)};
 title.onkeydown=event=>{
  if(event.isComposing||event.key!=='Enter')return;
  event.preventDefault();
  body.focus();
 };
 let owner='',shownDraftId=null,positionOnFocus=null;
 const writingPositions=new Map();
 const writable=()=>board&&boardId===owner&&!loading&&!blocked&&!window.whiteboardHosted?.paused&&window.whiteboardHosted?.role!=='viewer';
 const drafts=()=>Array.isArray(board?.storyDrafts)?board.storyDrafts:[];
 const draft=()=>drafts().find(item=>item.id===pick.value);
 const titleOf=item=>item.title||'未命名剧本';

 function updateAvailability(){
  const edit=!!writable();
  title.readOnly=body.readOnly=!edit;
  create.disabled=!edit||drafts().length>=30;
  indent.disabled=rename.disabled=!edit||!draft();
 }
 function rememberWritingPosition(){
  if(panel.hidden||boardId!==owner||!shownDraftId||positionOnFocus)return;
  const current=drafts().find(item=>item.id===shownDraftId);
  if(current?.text!==body.value)return;
  writingPositions.set(shownDraftId,{text:body.value,start:body.selectionStart,end:body.selectionEnd,
   direction:body.selectionDirection,top:body.scrollTop,left:body.scrollLeft});
 }
 function restoreWritingPosition(position){
  const end=body.value.length;
  body.scrollTop=position?.top??0;
  body.scrollLeft=position?.left??0;
  body.setSelectionRange(position?.start??end,position?.end??end,position?.direction||'none');
 }
 function showDraft(){
  const item=draft();
  editor.hidden=!item;
  showName(false);
  title.value=item?.title||'';
  const text=item?.text||'';
  if(body.value!==text)body.value=text;
  shownDraftId=item?.id||null;
  const saved=writingPositions.get(shownDraftId);
  const position=saved?.text===text?saved:null;
  positionOnFocus=document.activeElement===body?null:position;
  restoreWritingPosition(position);
  updateAvailability();
 }
 function sync(){
  if(!board||panel.hidden)return;
  if(owner!==boardId)writingPositions.clear();
  owner=boardId;
  const items=drafts();
  picker.hidden=!items.length;
  createLabel.hidden=!!items.length;
  pick.replaceChildren(...items.map(item=>new Option(titleOf(item),item.id)));
  pick.value=items.some(item=>item.id===board.storyActiveDraft)?board.storyActiveDraft:items[0]?.id||'';
  showDraft();
 }
 function preference(save){
  try{
   const key='creative-story-script-open:'+boardId;
   if(save!==undefined)sessionStorage.setItem(key,save?'1':'0');
   return sessionStorage.getItem(key)==='1';
  }catch{return false}
 }
 function open(){
  if(!board||loading)return;
  rememberWritingPosition();
  panel.hidden=false;
  preference(true);
  sync();
  if(editor.hidden)create.focus();
  else if(matchMedia("(max-width: 700px)").matches)pick.focus({preventScroll:true});
  else body.focus();
 }
 function close(){
  rememberWritingPosition();
  preference(false);
  panel.hidden=true;
  canvas.focus({preventScroll:true});
 }
 function newDraft(){
  if(!writable()||drafts().length>=30)return;
  rememberWritingPosition();
  const item={id:uid(),title:'',text:''};
  board.storyDrafts=[...drafts(),item];
  board.storyActiveDraft=item.id;
  sync();
  renderOutline();change();
  body.focus();
 }
 create.onclick=newDraft;
 $('storyScriptClose').onclick=close;
 pick.onchange=()=>{
  rememberWritingPosition();
  if(writable()){board.storyActiveDraft=pick.value;change()}
  showDraft();
 };
 title.oninput=()=>{
  const item=draft();
  if(!writable()||!item)return;
  item.title=title.value;
  pick.selectedOptions[0].textContent=titleOf(item);
  renderOutline();change();
 };
 // Showing the sidebar can clear the selection after the menu click. A
 // keyboard return resumes writing there, but a click picks a new position.
 body.onfocus=()=>{
  if(positionOnFocus)restoreWritingPosition(positionOnFocus);
  positionOnFocus=null;
 };
 body.onpointerdown=()=>{positionOnFocus=null};
 body.oninput=()=>{
  const item=draft();
  if(!writable()||!item)return;
  item.text=body.value;
  change();
 };
 function lineStart(index){
  return index===0?0:body.value.lastIndexOf('\n',index-1)+1;
 }
 function indentLine(){
  if(!writable()||!draft())return;
  body.focus();
  const {selectionStart:start,selectionEnd:end,selectionDirection:direction}=body;
  const line=lineStart(start),length=body.value.length;
  body.setSelectionRange(line,line);
  document.execCommand('insertText',false,'    ');
  const added=body.value.length-length;
  body.setSelectionRange(start+added,end+added,direction);
 }
 indent.onclick=indentLine;
 body.onkeydown=event=>{
  if(event.isComposing||!writable())return;
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='m'){event.preventDefault();indentLine();return}
  if(event.key!=='Enter'||event.ctrlKey||event.metaKey)return;
  const start=body.selectionStart,line=lineStart(start);
  const prefix=body.value.slice(line,start).match(/^ +/)?.[0];
  if(!prefix)return;
  event.preventDefault();
  if(body.selectionEnd===start&&start===line+prefix.length&&
     (start===body.value.length||body.value[start]==='\n')){
   body.setSelectionRange(line,start);
   document.execCommand('delete',false);
   return;
  }
  document.execCommand('insertText',false,'\n'+prefix);
 };
 window.addEventListener('creative-board-loading',()=>{
  if(loading){
   rememberWritingPosition();
   title.readOnly=body.readOnly=true;
   create.disabled=indent.disabled=rename.disabled=true;
   return;
  }
  if(boardId!==owner)panel.hidden=!preference();
  sync();
 });
 new MutationObserver(updateAvailability).observe($('status'),{childList:true,subtree:true,characterData:true});
 whiteboardStory.openDraft=id=>{
  if(!drafts().some(item=>item.id===id))return;
  open();pick.value=id;pick.onchange();body.focus();
 };
 whiteboardStory.action('打开剧本',open);

 // Draft input uses the editor's own undo. Moving canvas cards must not roll
 // back later typing in this adjacent editor.
 function keepDrafts(snapshot){
  if(!snapshot||!board)return;
  if(board.storyDrafts)snapshot.storyDrafts=board.storyDrafts;
  if(board.storyActiveDraft)snapshot.storyActiveDraft=board.storyActiveDraft;
 }
 const undoCanvas=undo,redoCanvas=redo;
 undo=function(){if(!gesture)keepDrafts(history.at(-1));undoCanvas()};
 redo=function(){if(!gesture)keepDrafts(future.at(-1));redoCanvas()};
 if(board&&preference()){panel.hidden=false;sync()}
})();
