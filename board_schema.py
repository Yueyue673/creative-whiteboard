"""Pure document validation shared by the desktop and hosted services."""
import math
import base64


def board_thumbnail(board):
 """A small, content-free map for the board chooser. No filenames or media URLs."""
 nodes = [n for n in board.get('nodes', []) if isinstance(n, dict) and
          all(isinstance(n.get(k), (int, float)) and abs(n[k]) < 1e9 for k in ('x','y','w','h'))
          and n['w'] > 0 and n['h'] > 0]
 if len(nodes) > 32:
  nodes = [nodes[i * (len(nodes)-1) // 31] for i in range(32)]
 shapes = ['<rect width="108" height="64" rx="3" fill="#f3eee1"/>']
 if nodes:
  x, y = min(n['x'] for n in nodes), min(n['y'] for n in nodes)
  w = max(n['x']+n['w'] for n in nodes)-x
  h = max(n['y']+n['h'] for n in nodes)-y
  scale = min(96/w, 52/h)
  positions = {}
  papers = []
  for n in sorted(nodes, key=lambda item: item.get('type') != 'frame'):
   a, b = (108-w*scale)/2+(n['x']-x)*scale, (64-h*scale)/2+(n['y']-y)*scale
   c, d = max(1,n['w']*scale), max(1,n['h']*scale)
   pos = (a+c/2,b+d/2)
   if isinstance(n.get('id'),str): positions[n['id']] = pos
   kind = n.get('type')
   tone = {'frame':'#dfd6bc','image':'#8eaaa0','table':'#adc0c7'}.get(kind,'#f9f3dc')
   papers.append(f'<rect x="{a:.2f}" y="{b:.2f}" width="{c:.2f}" height="{d:.2f}" rx=".7" fill="{tone}" stroke="#756f60" stroke-width=".7"/>')
   if kind=='frame' or d>6 and c>8:
    papers.append(f'<path d="M{a+1:.2f} {b+1.5:.2f}h{max(0,c*.55-1):.2f}" stroke="#686b59" stroke-width="1"/>')
  for edge in board.get('edges',[])[:128]:
   if not isinstance(edge,dict):continue
   a,b = positions.get(str(edge.get('from'))),positions.get(str(edge.get('to')))
   if a and b: shapes.append(f'<path d="M{a[0]:.2f} {a[1]:.2f}L{b[0]:.2f} {b[1]:.2f}" fill="none" stroke="#6c8177" stroke-width=".9"/>')
  shapes.extend(papers)
 else:
  shapes.append('<path d="M40 15h22l7 7v27H40z M62 15v8h7" fill="none" stroke="#a69f88"/>')
 svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 64">'+''.join(shapes)+'</svg>'
 return 'data:image/svg+xml;base64,'+base64.b64encode(svg.encode('ascii')).decode('ascii')

def valid_canvas_object(node):
 import re
 for key in ('documentMode','documentParagraph'):
  if key in node and type(node[key]) is not bool:raise ValueError('文档排版无效')
 if 'fontFamily' in node and (not isinstance(node['fontFamily'],str) or len(node['fontFamily'])>100):raise ValueError('字体名称无效')
 if 'inkColor' in node and (not isinstance(node['inkColor'],str) or not re.fullmatch(r'#[0-9a-fA-F]{6}',node['inkColor'])):raise ValueError('文字颜色无效')
 if 'contentScale' in node:
  value=node['contentScale']
  if type(value) not in (int,float) or not math.isfinite(value) or not .2<=value<=5:raise ValueError('整体大小无效')
 value=node.get('canvasObject')
 if value is None:return
 if not isinstance(value,dict) or value.get('kind') not in ('image','rect','ellipse','arrow','line','freehand','text'):raise ValueError('绘图类型无效')
 def mark(m):
  if not isinstance(m,dict) or m.get('kind') not in ('image','rect','ellipse','arrow','line','freehand','text'):raise ValueError('绘图标记无效')
  if 'rough' in m and type(m['rough']) is not bool:raise ValueError('线条样式无效')
  for key in ('stroke','fill'):
   if key in m:
    import re
    if not isinstance(m[key],str) or not (m[key]=='none' and key=='fill') and not re.fullmatch(r'#[0-9a-fA-F]{6}',m[key]):raise ValueError('绘图颜色无效')
  for key,low,high in [('weight',.2,8),('fontSize',2,200)]:
   if key in m and (type(m[key]) not in (int,float) or not math.isfinite(m[key]) or not low<=m[key]<=high):raise ValueError('绘图尺寸无效')
  for key,limit in [('text',1000),('fontFamily',100)]:
   if key in m and (not isinstance(m[key],str) or len(m[key])>limit):raise ValueError('绘图文字无效')
  points=m.get('points',[])
  if not isinstance(points,list) or len(points)>5000 or any(not isinstance(p,list) or len(p)!=2 or any(type(v) not in (int,float) or not math.isfinite(v) or not 0<=v<=100 for v in p) for p in points):raise ValueError('绘图路径无效')
 mark(value)
 if 'crop' in value:
  crop=value['crop']
  if not isinstance(crop,dict) or set(crop)!={'x','y','w','h'} or any(type(v) not in (int,float) or not math.isfinite(v) for v in crop.values()) or crop['x']<0 or crop['y']<0 or crop['w']<1 or crop['h']<1 or crop['x']+crop['w']>100.000001 or crop['y']+crop['h']>100.000001:raise ValueError('裁剪范围无效')
 marks=value.get('marks',[])
 if not isinstance(marks,list) or len(marks)>500:raise ValueError('图片标注过多')
 for m in marks:mark(m)
 if sum(len(m.get('points',[])) for m in marks)>20000:raise ValueError('图片标注过多')

def valid_media_timeline(node):
 valid_canvas_object(node)
 timeline=node.get('mediaTimeline',{})
 if not isinstance(timeline,dict) or len(timeline)>100:raise ValueError('时间标记格式不正确')
 for source,data in timeline.items():
  if not isinstance(source,str) or len(source)>2000 or not isinstance(data,dict):raise ValueError('时间标记来源无效')
  markers=data.get('markers',[])
  if not isinstance(markers,list) or len(markers)>1000:raise ValueError('时间标记数量超出范围')
  ids=set()
  for marker in markers:
   if not isinstance(marker,dict) or not isinstance(marker.get('id'),str) or marker['id'] in ids:raise ValueError('时间标记编号无效')
   ids.add(marker['id']);time=marker.get('time')
   if not isinstance(time,(int,float)) or not math.isfinite(time) or not 0<=time<=604800:raise ValueError('时间标记位置无效')
   if not isinstance(marker.get('title',''),str) or len(marker.get('title',''))>200 or not isinstance(marker.get('note',''),str) or len(marker.get('note',''))>20000:raise ValueError('时间标记文字无效')
  if data.get('startMarkerId') is not None and data['startMarkerId'] not in ids:raise ValueError('重播起点不存在')
 for row in node.get('cellItems',[]):
  for cell in row:
   for item in cell:valid_media_timeline(item)
def valid_board(b):
 if not isinstance(b,dict) or b.get('format')!='creative-board' or b.get('version')!=1: raise ValueError('白板格式不正确')
 if not isinstance(b.get('name'),str): raise ValueError('缺少名称')
 if not isinstance(b.get('nodes'),list) or len(b['nodes'])>5000: raise ValueError('内容数量超出范围')
 if not isinstance(b.get('edges'),list) or len(b['edges'])>10000: raise ValueError('连线数量超出范围')
 ids=set()
 for n in b['nodes']:
  if not isinstance(n,dict) or not isinstance(n.get('id'),str) or n['id'] in ids: raise ValueError('内容编号重复或无效')
  ids.add(n['id'])
  valid_media_timeline(n)
  if 'sizeMode' in n and n['sizeMode'] not in ('auto','manual'):raise ValueError('尺寸模式无效')
  if 'textFormat' in n and n['textFormat'] not in ('plain','markdown'):raise ValueError('文字格式无效')
  if 'paperStyle' in n and n['paperStyle'] not in ('plain','lined','grid'):raise ValueError('纸面样式无效')
  if n.get('type') not in ['note','frame','image','table']: raise ValueError('内容类型无效')
  if n.get('type')=='table':
   if not isinstance(n.get('columns'),list) or not 1<=len(n['columns'])<=100 or any(not isinstance(c,str) for c in n['columns']): raise ValueError('表格列无效')
   if not isinstance(n.get('rows'),list) or len(n['rows'])>5000 or any(not isinstance(r,list) or len(r)!=len(n['columns']) or any(not isinstance(c,str) for c in r) for r in n['rows']): raise ValueError('表格行无效')
   for key,axis in [('rowIds','rows'),('columnIds','columns')]:
    if key in n:
     values=n[key]
     if not isinstance(values,list) or len(values)!=len(n[axis]) or any(not isinstance(v,str) or not 0<len(v)<=100 for v in values) or len(set(values))!=len(values):raise ValueError('表格行列编号无效')
  for k in ['x','y','w','h']:
   if not isinstance(n.get(k),(int,float)) or not -1000000<n[k]<1000000: raise ValueError('位置数据无效')
  for k in ['title','body','userText','annotation','url']:
   if k in n and not isinstance(n[k],str): raise ValueError('文字字段无效')
 for e in b['edges']:
  if e.get('from') not in ids or e.get('to') not in ids: raise ValueError('连线指向不存在的内容')
 return b


def valid_folders(value):
 if not isinstance(value,dict) or not isinstance(value.get('folders'),list) or len(value['folders'])>1000: raise ValueError('目录无效')
 ids=set()
 for item in value['folders']:
  if not isinstance(item,dict) or not isinstance(item.get('id'),str) or item['id'] in ids or not isinstance(item.get('name'),str) or not isinstance(item.get('parent',''),str): raise ValueError('文件夹无效')
  ids.add(item['id'])
 lookup={item['id']:item for item in value['folders']}
 for item in value['folders']:
  seen={item['id']};parent=item.get('parent','')
  while parent:
   if parent in seen or parent not in lookup: raise ValueError('文件夹关系无效')
   seen.add(parent);parent=lookup[parent].get('parent','')
 return value
