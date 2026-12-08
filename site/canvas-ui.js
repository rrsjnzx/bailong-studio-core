import { applyCanvas, canvasRemovalImpact, canvasSources, sameCanvasConnection, canvasSearchMatcher, canvasEdgeSearchMatcher,occurrenceLabels } from './canvas-model.js'
import { developmentType, developmentChildren, defaultPredecessor, developmentOperations, developmentStepPatch, relatedDevelopment } from './card-development.js'
import { arrangeCards, fitScale } from './canvas-layout.js'
import { connectionLane, connectionPath, projectCanvasConnections } from './canvas-connections.js'
import { drawConnectionMap, prepareWireDrag, wireList } from './canvas-wire-view.js'
import { wireInspector, wireEndpointChoices } from './canvas-wire-inspector.js'
import { canvasItemSources,equalSource } from './book-canvas-links.js'
import { relationEvidence } from './world-relations.js'
import {locatePassage} from './narrative-model.js'

const sessions = new Map()
const emptyGraph = () => ({ version: 1, nodes: [], edges: [] })
const uid = () => crypto.randomUUID()
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const lanes = { plot: '剧情线', world: '世界线' }
const states = { plan: '计划中', confirmed: '已确认', proposed: 'AI 提案' }
const directions = { forward: '起点到终点', reverse: '终点到起点', both: '双向', none: '无方向' }
const directionMark = {forward:'→',reverse:'←',both:'↔',none:'—'}
const sourceNames = { characters: '角色', chapters: '章节', plots: '大纲', world: '世界书', skills: '写作 Skill' }
const kinds = ['剧情模块','全书大纲','分卷','章节','场景','事件','行动','人物','地点','势力','物品','规则','设定']
const developmentLabels = {
  character:{scope:'人物发展',step:'发展阶段',add:'添加发展阶段',first:'为人物记下第一个阶段',hint:'记录人物此时的行动、动机或状态，再连接下一次变化。',refs:'关联的人物经历'},
  plot:{scope:'剧情展开',step:'剧情环节',add:'添加剧情环节',first:'为这段剧情写下第一个环节',hint:'把场景拆成事件、选择与后果，用连线表示它们如何推进。',refs:'关联的剧情记录'},
}
const isDevelopmentStep = n => n?.kind==='发展阶段' || n?.kind==='剧情环节'
const paths = {
  more:'M4 12h2 M11 12h2 M18 12h2',
  arrange:'M3 4h7v6H3z M14 4h7v6h-7z M3 14h7v6H3z M14 14h7v6h-7z',
  pin:'m8 3 8 0-1 6 3 4v2H6v-2l3-4z M12 15v6', list:'M8 6h13 M8 12h13 M8 18h13 M3 6h.1 M3 12h.1 M3 18h.1',
  graph:'M5 6h5v5H5z M15 13h5v5h-5z M7.5 11v4.5H15 M10 8.5h7.5V13',
  add:'M12 5v14 M5 12h14', book:'M3 4.5c3-.7 6-.2 9 1.5 3-1.7 6-2.2 9-1.5V19c-3-.7-6-.2-9 1.5-3-1.7-6-2.2-9-1.5z M12 6v14',
  arrow:'M5 12h14 M13 6l6 6-6 6', fold:'m7 10 5 5 5-5', inside:'M5 4h14v16H5z M9 4v16 M12 10l2 2-2 2',
  edit:'m4 16 12-12 4 4-12 12-5 1z M14 6l4 4', link:'m10 13 4-4 M8.5 16.5 7 18a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 5 0 M15.5 7.5 17 6a3.5 3.5 0 0 1 5 5l-4 4a3.5 3.5 0 0 1-5 0',
  focus:'M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5', minus:'M5 12h14', close:'m6 6 12 12 M18 6 6 18',
  back:'m10 5-7 7 7 7 M4 12h16', undo:'m9 4-5 5 5 5 M4 9h10a6 6 0 0 1 0 12', redo:'m15 4 5 5-5 5 M20 9H10a6 6 0 0 0 0 12',
  sun:'M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l2 2 M17 17l2 2 M19 5l-2 2 M7 17l-2 2 M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0',
  moon:'M20 15.5A8.5 8.5 0 0 1 8.5 4a8.5 8.5 0 1 0 11.5 11.5z', find:'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0 M14.5 14.5l6 6',
  box:'M9 3H3v6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6', pen:'M5 18c2-6 5-11 14-14 0 8-4 13-11 13 M4 20l11-11', layers:'m3 8 9-5 9 5-9 5z M3 12l9 5 9-5 M3 16l9 5 9-5',
}
const icon = name => `<svg class="nc-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name] || paths.graph}"/></svg>`
const button = (action, label, glyph, data = '', style = '') => `<button type="button" class="nc-btn ${style}" data-nc="${action}" ${data}>${glyph ? icon(glyph) : ''}<span>${escape(label)}</span></button>`
const iconButton = (action,label,glyph,data='') => `<button type="button" class="nc-icon-btn" data-nc="${action}" aria-label="${escape(label)}" title="${escape(label)}" ${data}>${icon(glyph)}</button>`
const opts = (pairs, selected) => Object.entries(pairs).map(([key,label]) => `<option value="${escape(key)}" ${key===selected?'selected':''}>${escape(label)}</option>`).join('')
const field = (label, control) => `<label class="nc-field"><span>${escape(label)}</span>${control}</label>`
const textInput = (name,value='',required=false) => `<input name="${name}" value="${escape(value)}" maxlength="300" ${required?'required':''}>`
const area = (name,value='',rows=4) => `<textarea name="${name}" rows="${rows}">${escape(value)}</textarea>`
const select = (name,values,value) => `<select name="${name}">${opts(values,value)}</select>`
const freshView = () => ({ parent:'', space:'', side:'from', lane:'', kind:'', types:[], relationType:'', relationLabel:'', zoom:1, scrollX:0, scrollY:0, insetX:0,insetY:0,tailX:0,tailY:0, selected:[], expandedWire:'', inspectedWire:'', wireDetail:'', wirePage:0 })
function restoreLocalView(saved,graph) {
  const view=freshView()
  const strings=rows=>Array.isArray(rows)?[...new Set(rows.filter(value=>typeof value==='string'))]:[]
  const bound=(value,low,high,fallback)=>Number.isFinite(value)?Math.max(low,Math.min(high,value)):fallback
  const space=graph.edges.find(e=>e.id===saved.space && e.kind==='module')
  const parent=graph.nodes.find(n=>n.id===saved.parent)
  view.space=space?.id || ''
  if(parent?.spaceId===view.space)view.parent=parent.id
  view.side=saved.side==='to'?'to':'from'
  view.lane=Object.hasOwn(lanes,saved.lane)?saved.lane:''
  view.relationType=['module','line'].includes(saved.relationType)?saved.relationType:''
  view.relationLabel=graph.edges.some(e=>e.label===saved.relationLabel)?saved.relationLabel:''
  const siblings=graph.nodes.filter(n=>n.parentId===view.parent && n.spaceId===view.space)
  const kinds=new Set(siblings.map(n=>n.kind))
  view.kind=kinds.has(saved.kind)?saved.kind:''
  view.types=strings(saved.types).filter(type=>kinds.has(type))
  view.zoom=bound(saved.zoom,.000001,2,1)
  const sameScope=view.space===saved.space && view.parent===saved.parent
  if(sameScope){
    for (const key of ['expandedWire','inspectedWire','wireDetail']) if (typeof saved[key]==='string') view[key]=saved[key]
    view.wirePage=Number.isSafeInteger(saved.wirePage) && saved.wirePage>=0?saved.wirePage:0
    view.scrollX=bound(saved.scrollX,0,10000000,0);view.scrollY=bound(saved.scrollY,0,10000000,0)
    for(const key of ['insetX','insetY','tailX','tailY'])view[key]=bound(saved[key],0,20000000,0)
    const visible=new Set(siblings.filter(n=>(!view.kind||view.kind===n.kind)&&(!view.lane||view.lane===n.lane)&&(!view.types.length||view.types.includes(n.kind))).map(n=>n.id))
    view.selected=strings(saved.selected).filter(id=>visible.has(id))
  }
  if(sameScope)view.positioned=saved.positioned===true || Boolean(view.scrollX || view.scrollY || view.zoom!==1)
  return {view,scopeChanged:!sameScope}
}

const getTheme = () => { try {return localStorage.getItem('bailong.canvas.appearance')==='dark'?'dark':'light'} catch {return 'light'} }
export function canvasPanel() { return '<div class="nc-workbench" data-narrative-canvas></div>' }

export function mountCanvas(root,book,options={}) {
  if (!root || !book) return
  const tabViewKey='bailong.canvas.tab-view.'+book.id
  let s = sessions.get(book.id)
  if (!s) {
    s = {v:freshView(),back:[],undo:[],redo:[],theme:getTheme(),dialog:null,box:false,stamp:'',page:null}
    try {
      const saved=JSON.parse(sessionStorage.getItem(tabViewKey))
      if(saved){
        s.v=restoreLocalView(saved,book.canvas || emptyGraph()).view
        if(saved.mobileMode==='list')s.mobileMode='list'
      }
    } catch { /* the canvas also works without browser storage */ }
    sessions.set(book.id,s)
  }
  s.page?.abort()
  const life = new AbortController()
  s.page = life
  const on = (el,type,callback,opts={}) => el.addEventListener(type,callback,{...opts,signal:life.signal})
  on(window,'focus',()=>{if(root.isConnected && !document.hidden) options.shareSelection?.(book.id,[...s.v.selected])})
  const graph = () => book.canvas || emptyGraph()
  const stamp = () => JSON.stringify(graph())
  if (s.stamp && stamp()!==s.stamp) { s.undo=[]; s.redo=[] }
  s.stamp=stamp()
  let indexGraph, nodesById, edgesById, children, entrances
  function refreshIndex() {
    if(indexGraph===book.canvas && nodesById)return
    indexGraph=book.canvas
    nodesById=new Map();edgesById=new Map();children=new Map();entrances=new Map()
    const add=(map,key,value)=>{if(!map.has(key))map.set(key,[]);map.get(key).push(value)}
    for(const n of graph().nodes){nodesById.set(n.id,n);add(children,n.parentId,n)}
    for(const e of graph().edges){
      edgesById.set(e.id,e)
      if(e.kind==='module'){
        add(entrances,e.from,{edgeId:e.id,side:'from',otherId:e.to})
        add(entrances,e.to,{edgeId:e.id,side:'to',otherId:e.from})
      }
    }
  }
  const node = id => {refreshIndex();return nodesById.get(id)}
  const edge = id => {refreshIndex();return edgesById.get(id)}
  const q = sel => root.querySelector(sel)
  const notify = msg => { if(options.notify) options.notify(msg); else if(q('.nc-state')) q('.nc-state').textContent=msg }
  const loc = n => s.v.space ? {...n,...n.layouts?.[s.v.side]} : n
  let elements = new Map(), wireBounds = null, compact = root.clientWidth<=640
  let wireGroups=[], groupsByKey=new Map(),routes=[]
  const readingList = () => compact && s.mobileMode==='list'
  function rememberView(){
    try {sessionStorage.setItem(tabViewKey,JSON.stringify({...s.v,mobileMode:s.mobileMode}))} catch {}
  }
  const allSiblings = () => graph().nodes.filter(n=>n.parentId===s.v.parent && n.spaceId===s.v.space)
  let offset = {x:0,y:0}
  function layoutOffset(items,side) {
    return items.reduce((p,n)=>{
      const at={...n,...(n.spaceId?n.layouts?.[side]:{})}
      return {x:Math.max(p.x,at.x<0?22-at.x:0),y:Math.max(p.y,at.y<0?22-at.y:0)}
    },{x:0,y:0})
  }
  const sourceTitle = (kind,id,chapterId) => canvasSources(book,!!chapterId).find(src=>equalSource(src,{type:kind,id,chapterId}))
  function original(n) {
    if(!n)return null
    return canvasItemSources(book,n.id)[0]
  }
  function originalButtons(ref,action,attrs){
    if(!options.openSource||!ref)return ''
    if(ref.type==='chapters'&&!ref.field){
      return button(action,'查看正文','book',attrs+' data-source-field="manuscript"')+button(action,'查看章纲','book',attrs+' data-source-field="brief"')
    }
    return button(action,'查看原文','book',attrs)
  }
  function commit(ops,msg) {
    if (!ops.length) return true
    try {
      const before=stamp()
      const stage={...book}
      for(let i=0;i<ops.length;i+=500)applyCanvas(stage,ops.slice(i,i+500))
      book.canvas=stage.canvas
      const after=stamp()
      if(after!==before) {
        s.undo.push(before); if(s.undo.length>20)s.undo.shift()
        s.redo=[]; s.stamp=after; options.persist?.()
      }
      if(msg)notify(msg)
      return true
    } catch(e) { notify(e.message); const o=q('[data-form-status]'); if(o)o.textContent=e.message; return false }
  }
  function undo(redo) {
    const take=redo?s.redo:s.undo, give=redo?s.undo:s.redo
    if(!take.length) return
    if(s.stamp!==stamp()){s.undo=[];s.redo=[];notify('画布已有其他修改，请重新查看。');return render()}
    give.push(stamp());book.canvas=JSON.parse(take.pop());s.stamp=stamp();options.persist?.();render();notify(redo?'已重做':'已撤销')
  }
  function tidy() {
    if(s.v.space&&!edge(s.v.space))s.v=freshView()
    if(s.v.parent&&!node(s.v.parent))s.v.parent=''
    s.v.selected=s.v.selected.filter(id=>node(id))
  }
  function capture() {
    const view=q('.nc-viewport')
    if(view&&!view.hidden){s.v.scrollX=view.scrollLeft;s.v.scrollY=view.scrollTop}
  }
  function go(next,record=true) {
    capture()
    if(record) {s.back.push({...structuredClone(s.v),pageY:window.scrollY});if(s.back.length>60)s.back.shift()}
    s.v={...freshView(),...next}; s.box=false; s.connectFrom=''
    render()
    const landmark=q('.nc-context h2') || q('.nc-viewport:not([hidden])') || q('.nc-titlebar h1')
    if(landmark){landmark.tabIndex=-1;landmark.focus({preventScroll:true})}
  }
  function openNode(id){const n=node(id);if(n)go({parent:id,space:n.spaceId,side:s.v.side})}
  function portal(id,side) {if(edge(id))go({space:id,side,parent:''})}
  function selected(id) {return s.v.selected.includes(id)}
  function toggleSelection(id,add=false) {
    s.v.selected=add?(selected(id)?s.v.selected.filter(x=>x!==id):[...s.v.selected,id]):[id]
    paintSelection()
  }
  const visibleNodes = () => allSiblings().filter(n=>(!s.v.lane||n.lane===s.v.lane) && (!s.v.kind||n.kind===s.v.kind) && (!s.v.types?.length||s.v.types.includes(n.kind)))
  const menuAttrs = 'aria-haspopup="menu" aria-expanded="false"'
  function authorArc(n) {
    if (!n || !options.openVolumeArc) return null
    if (n.source?.type==='plots' && book.records.plots.some(p=>p.id===n.source.id && p.kind==='volume')) return {volumeId:n.source.id,nodeId:n.id}
    if (n.source?.type==='characters') return {characterId:n.source.id,nodeId:n.id}
    if (!n.source && ['人物','角色'].includes(n.kind)) return {characterId:n.id,nodeId:n.id}
    return null
  }
  const arcButton = n => authorArc(n) ? button('volume-arc','卷内人物经历','list',idAttr(n.id)) : ''
  function rowSelect() {
    const num=s.v.selected.length
    if(!num)return ''
    if (readingList() && num===1) return ''
    const single=num===1 && node(s.v.selected[0])
    const action=single?button('edit','编辑此卡','edit',idAttr(single.id)+' aria-label="编辑卡片 · '+escape(single.title)+'"'):button('connect',num>2?'批量连接':'连接卡片','link')
    return `<span class="nc-count" role="status"><small>已选中</small><strong data-selection-target>${single?escape(single.title):num+' 张卡片'}</strong></span>${action}${button('selection-menu','更多操作','more',menuAttrs)}${iconButton('clear-selection','清除选择','close')}`
  }
  function paintSelection(){
    const current=JSON.stringify(s.v.selected)
    if(current!==s.selectionStamp) {
      s.selectionStamp=current
      rememberView()
      options.shareSelection?.(book.id,[...s.v.selected])
    }
    for(const [id,el] of elements)el.classList.toggle('nc-selected',selected(id))
    root.querySelectorAll('[data-nc-row]').forEach(el=>el.setAttribute('aria-expanded',String(selected(el.dataset.id))))
    const bar=q('[data-nc-selection]')
    if(bar){bar.innerHTML=rowSelect();bar.hidden=!bar.innerHTML}
    const reader=q('[data-nc-reader]')
    if(reader) {
      const n=s.v.selected.length===1 && readingList()?node(s.v.selected[0]):null
      reader.hidden=!n
      if(n) reader.innerHTML=readerContents(n)
    }
  }
  function placeNew(spec,occupied,extraHeight=0) {
    const probe=document.createElement('div');probe.className='nc-measure-probe';probe.inert=true;probe.setAttribute('aria-hidden','true')
    probe.innerHTML=card({x:0,y:0,body:'',title:'',lane:'plot',...spec,id:'$measure-'+uid()});root.append(probe)
    const w=probe.firstElementChild.offsetWidth,h=probe.firstElementChild.offsetHeight+extraHeight;probe.remove()
    const cols=Math.max(1,Math.floor((q('.nc-stage').clientWidth+50)/(w+84)))
    let best
    for(let i=0;i<cols;i++){
      const x=32+i*(w+84);let y=32
      const column=occupied.filter(c=>x<c.x+c.w+18 && x+w+18>c.x).sort((a,b)=>a.y-b.y)
      for(const other of column)if(y<other.y+other.h+24 && y+h+24>other.y)y=other.y+other.h+48
      if(!best||y<best.y)best={x,y}
    }
    occupied.push({...best,w,h})
    return best
  }
  function locate(id) {
    const n=node(id); if(!n)return
    const same=n.spaceId===s.v.space
    const side=same?s.v.side:'from', p={...n,...n.layouts?.[side]}
    const base=layoutOffset(graph().nodes.filter(c=>c.parentId===n.parentId&&c.spaceId===n.spaceId),side)
    go({parent:n.parentId,space:n.spaceId,side,selected:[id],scrollX:Math.max(0,p.x+base.x-34),scrollY:Math.max(0,p.y+base.y-34)})
  }
  const idAttr = id => `data-id="${escape(id)}"`
  function card(n) {
    refreshIndex()
    const links=entrances.get(n.id)||[],kids=children.get(n.id)||[]
    const p=loc(n), canFold=links.length+kids.length>0
    const scope=developmentLabels[developmentType(n)], chapter=isDevelopmentStep(n) && book.chapters.find(c=>c.id===n.timing?.chapterId)
    const timing=chapter && [chapter.title,n.timing?.storyOrder && '故事 '+n.timing.storyOrder,n.timing?.narrativeOrder && '叙述 '+n.timing.narrativeOrder].filter(Boolean).join(' · ')
    const linkRow = link => { const e=edge(link.edgeId),other=node(link.otherId);return `<button type="button" class="nc-mini nc-portal" data-nc="portal" ${idAttr(e.id)} data-side="${link.side}" title="${escape(e.label)} · ${escape(other?.title)}">${icon('link')}<span>${escape(e.entryTitles?.[link.side]||other?.title||'关联对象')}</span><small>${escape(e.label)}</small></button>` }
    const kidRow = k => `<button type="button" class="nc-mini" data-nc="open" ${idAttr(k.id)}>${icon('inside')}<span>${escape(k.title)}</span></button>`
    return `<article class="nc-card nc-${n.lane==='world'?'world':'plot'}${scope?' nc-opens-board':''}" data-card="${escape(n.id)}" data-position-locked="${Boolean(p.locked)}" style="left:${p.x+offset.x}px;top:${p.y+offset.y}px">
      <div class="nc-card-head">${p.locked?'<button type="button" class="nc-pin" data-nc="unlock-card" '+idAttr(n.id)+' aria-label="解除固定 · '+escape(n.title)+'" title="解除固定位置">'+icon('pin')+'</button>':'<span class="nc-grip" aria-hidden="true" title="拖动卡片"></span>'}<span class="nc-type">${icon(n.lane==='world'?'graph':'layers')}${escape(n.kind||lanes[n.lane])}</span>${n.status==='proposed'?'<small class="nc-proposal">AI 提案</small>':''}${iconButton('card-menu','卡片操作 · '+n.title,'more',idAttr(n.id)+' '+menuAttrs)}</div>
      <button class="nc-card-title" type="button" data-nc="open-title" ${idAttr(n.id)} ${p.locked?'':'aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"'} title="打开${scope?scope.scope:'子画布'} · ${escape(n.title)}">${escape(n.title)}${scope||kids.length?icon('inside'):''}</button>
      ${timing?`<small class="nc-step-chapter">${escape(timing)}</small>`:''}
      ${p.visualGroup?button('select-visual',p.visualGroup,'arrange',idAttr(n.id)+' title="选择本层同组卡片"','nc-group-tag'):''}
      ${n.body||n.arc?.action||n.arc?.stateChange?`<p class="nc-excerpt">${escape((n.body||n.arc.action||n.arc.stateChange).slice(0,160))}</p>`:''}
      ${canFold?`<div class="nc-minis">${p.collapsed?button('fold',`展开 ${kids.length+links.length} 项`,'fold',idAttr(n.id)+' aria-expanded="false"'):links.slice(0,3).map(linkRow).join('')+kids.slice(0,Math.max(0,3-links.length)).map(kidRow).join('')+(kids.length+links.length>3?button('open','查看全部 '+(kids.length+links.length)+' 项','',idAttr(n.id)):'')}</div>`:''}
    </article>`
  }

  function currentLinks(n) {
    refreshIndex()
    return (entrances.get(n.id)||[]).map(link=>{
      const e=edge(link.edgeId), peer=node(link.otherId)
      return `<button type="button" class="nc-linked" data-nc="portal" ${idAttr(e.id)} data-side="${link.side}">${icon('link')}<span>${escape(e.entryTitles?.[link.side]||peer?.title)}</span><small>${escape(e.label)}</small></button>`
    }).join('')
  }
  function readerContents(n){
    const connected=currentLinks(n)
    const body=n.body || (n.source && sourceTitle(n.source.type,n.source.id,n.source.chapterId)?.body)
    const group=loc(n).visualGroup
    const groupTag=group?button('select-visual',group,'arrange',idAttr(n.id)+' title="选择本层同组卡片"','nc-group-tag'):''
    return `<div class="nc-reading-head"><div><small>已选中 · ${escape(lanes[n.lane])} · ${escape(n.kind)}</small><h3 data-selection-target>${escape(n.title)}</h3></div>${iconButton('clear-selection','收起阅读卡片','close')}</div>${groupTag}${body?`<div class="nc-reading-text">${escape(body)}</div>`:''}<div class="nc-inline">${button('edit','编辑此卡','edit',idAttr(n.id))}${button('open','进入子画布','inside',idAttr(n.id))}${button('card-menu','卡片操作','more',idAttr(n.id)+' '+menuAttrs)}${arcButton(n)}</div>${connected?`<div class="nc-reading-links">${connected}</div>`:''}`
  }
  let relatedRows=[]
  function developmentReferences(parent, labels) {
    relatedRows=relatedDevelopment(book,parent.id)
    if(!relatedRows.length)return ''
    const reference=(row,i)=>`<li><button type="button" data-nc="development-reference" data-index="${i}" title="打开原记录 · ${escape(row.title)}"><small>${escape(row.chapterTitle || row.source.type==='characters' && '人物阶段' || '画布卡片')}</small><strong>${escape(row.title)}</strong>${row.action && row.action!==row.title?`<span>${escape(row.action)}</span>`:''}</button></li>`
    return `<details class="nc-related-records" ${(children.get(parent.id)||[]).length?'':'open'}><summary>${labels.refs} · ${relatedRows.length}</summary><ul>${relatedRows.map(reference).join('')}</ul></details>`
  }
  function scopeHeader() {
    const n=node(s.v.parent), e=edge(s.v.space)
    const trail=[]
    let ancestor=n
    while(ancestor && trail.length<12){trail.unshift(ancestor);ancestor=node(ancestor.parentId)}
    const crumbs=`<nav class="nc-breadcrumb" aria-label="画布层级">${s.back.length?iconButton('back','返回上一视图','back'):''}${button('home','全书画布','')}${e?`<span>/</span>${button('scope-edge',e.label||'关联工作区','')}`:''}${trail.map(t=>`<span>/</span>${t.id===n.id?`<strong aria-current="page">${escape(t.title)}</strong>`:button('open',t.title,'',idAttr(t.id))}`).join('')}</nav>`
    if(n) {
      const portals=currentLinks(n), type=developmentType(n), labels=developmentLabels[type]
      const context=labels?labels.scope+'分画布':escape(lanes[n.lane])+' · '+escape(n.kind)
      return crumbs+`<section class="nc-context" data-development="${type||''}"><div class="nc-context-copy"><small>${context}</small><h2>${escape(n.title)}</h2>${n.body?`<p>${escape(n.body)}</p>`:''}</div><div class="nc-inline">${button('edit','编辑卡片','edit',idAttr(n.id))}${button('link-this','连接此卡','link',idAttr(n.id))}${arcButton(n)}</div>${portals?`<div class="nc-linked-list" aria-label="可进入的关联">${portals}</div>`:''}${labels?developmentReferences(n,labels):''}</section>`
    }
    if(e){
      const near=node(e[s.v.side]),far=node(e[s.v.side==='from'?'to':'from'])
      return crumbs+`<section class="nc-context nc-relation"><div class="nc-context-copy"><small>关联子画布 · ${escape(near?.title)}侧</small><h2>${escape(e.label||'模块关联')}</h2><span class="nc-parties">${escape(node(e.from)?.title)}　↔　${escape(node(e.to)?.title)}</span></div><div class="nc-inline">${button('edit-space','编辑关联内容','edit')}${button('cross',`从「${far?.title||'另一端'}」侧查看`,'link')}</div><div class="nc-facts"><div><small>共享内容</small><p>${escape(e.body||'尚未填写')}</p></div><div><small>本侧备注</small><p>${escape(e.notes?.[s.v.side]||'尚未填写')}</p></div></div></section>`
    }
    return ''
  }
  let menuTrigger=null
  function closeMenu(restoreFocus=false) {
    const menu=q('.nc-actions-menu')
    const anchor=menuTrigger
    menuTrigger=null
    anchor?.setAttribute('aria-expanded','false')
    if (menu && !menu.hidden) {
      if (menu.hidePopover && menu.matches(':popover-open')) menu.hidePopover()
      menu.hidden=true
    }
    if (restoreFocus && anchor?.isConnected) anchor.focus({preventScroll:true})
  }
  function openMenu(trigger, title, rows) {
    if (trigger===menuTrigger) {closeMenu(true);return}
    closeMenu()
    const menu=q('.nc-actions-menu')
    menuTrigger=trigger
    trigger.setAttribute('aria-expanded','true')
    menu.innerHTML=rows
    menu.setAttribute('aria-label',title)
    const buttons=[...menu.querySelectorAll('button')]
    for(const item of buttons){item.setAttribute('role','menuitem');item.tabIndex=-1}
    menu.hidden=false
    if (menu.showPopover) menu.showPopover()
    const anchor=trigger.getBoundingClientRect(), host=root.getBoundingClientRect(), size=menu.getBoundingClientRect()
    const x=Math.max(8,Math.min(anchor.left,document.documentElement.clientWidth-size.width-8))
    const y=anchor.bottom+6+size.height<=window.innerHeight ? anchor.bottom+6 : Math.max(8,anchor.top-size.height-6)
    menu.style.left=(x-(menu.showPopover?0:host.left))+'px'
    menu.style.top=(y-(menu.showPopover?0:host.top))+'px'
    buttons.find(item=>!item.disabled)?.focus({preventScroll:true})
  }
  function selectionRows(n) {
    const ids=s.v.selected
    const locked=n?loc(n).locked:ids.every(id=>loc(node(id)).locked)
    const isPerson=id=>{const p=node(id);return p && (p.source?.type==='characters'||/人物|角色|同伴|主角|配角/.test(p.kind))}
    const folds=n && (entrances.has(n.id) || children.has(n.id))
    return (n?
      button('edit','编辑卡片','edit',idAttr(n.id))+button('open','进入子画布','inside',idAttr(n.id))+button('start-wire','从此卡连线','link',idAttr(n.id))+arcButton(n)
      +originalButtons(original(n),'open-source',idAttr(n.id))
      +(options.relatedSources?.(n.id)&&options.openRelatedSources?button('related-sources','查看相关原件','book',idAttr(n.id)):'')
      +(n.story&&options.openStoryNode?button('story-record','叙事记录','layers',idAttr(n.id)):'')
      +(n.story?.anchor&&options.openPassage?button('story-passage','定位章节原句','book',idAttr(n.id)):'')
      +(folds?button('fold',loc(n).collapsed?'展开关联和子卡':'折叠关联和子卡','fold',idAttr(n.id)):''):
      button('group','创建上级模块','layers')+(ids.every(isPerson)?button('organization','创建组织','graph'):'')+button('connect-bulk','批量连接到目标','link'))
      +button('visual-group',ids.some(id=>loc(node(id)).visualGroup)?'编辑视觉分组':'添加视觉分组','arrange')
      +(options.exportSelection?button('export-selection',options.exportLabel || '整理为条目或章纲','book'):'')
      +button('lock',locked?'解锁位置':'固定位置','pin')+(options.writeWithSelection?button('write','带入章节写作','pen'):'')
  }
  function render(){
    if(pointer)cancelGesture(false)
    closeMenu()
    tidy()
    refreshIndex()
    options.onScopeChange?.(s.v.parent||'')
    const current=visibleNodes(), scope=allSiblings(), inside=Boolean(s.v.parent||s.v.space)
    const development=developmentLabels[developmentType(node(s.v.parent))]
    const projection=projectCanvasConnections(graph(),{parent:s.v.parent,space:s.v.space,side:s.v.side,visibleIds:new Set(current.map(n=>n.id)),edgeFilter:matchesWire})
    wireGroups=projection.groups
    groupsByKey=new Map(wireGroups.map(group=>[group.key,group]))
    const expandedGroup=groupsByKey.get(s.v.expandedWire)
    const inspectedGroup=groupsByKey.get(s.v.inspectedWire)
    if(!expandedGroup)s.v.expandedWire=''
    if(!inspectedGroup){s.v.inspectedWire='';s.v.wireDetail=''}
    const pagingGroup=inspectedGroup || expandedGroup
    s.v.wirePage=pagingGroup?Math.min(s.v.wirePage,Math.ceil(pagingGroup.members.length/12)-1):0
    const linkCount=projection.edgeCount
    const previous=document.activeElement
    const wireListOpen=q('.nc-list-wires')?.open
    const focusAction=root.contains(previous)&&previous.dataset.nc
    const focusId=previous?.dataset.id,focusValue=previous?.dataset.value
    const previousOffset=offset
    offset=layoutOffset(scope,s.v.side)
    offset.x+=s.v.insetX;offset.y+=s.v.insetY
    if(keepAnchor){s.v.scrollX+=Math.round((offset.x-previousOffset.x)*s.v.zoom);s.v.scrollY+=Math.round((offset.y-previousOffset.y)*s.v.zoom);keepAnchor=false}
    root.dataset.tone=s.theme
    const filterActive=Boolean(s.v.kind||s.v.types?.length||s.v.relationType||s.v.relationLabel)
    const list=readingList() && current.length>0
    const title=book.project?.title || '本书'
    root.innerHTML=`<header class="nc-titlebar"><div class="nc-page-title"><h1>${escape(options.title || '叙事画布')}</h1><div class="nc-kicker">${icon('book')}<span>${escape(title)}</span></div></div><div class="nc-theme" role="group" aria-label="画布基底">${button('theme','白底','sun',`data-value="light" aria-pressed="${s.theme==='light'}"`)}${button('theme','黑底','moon',`data-value="dark" aria-pressed="${s.theme==='dark'}"`)}</div></header>
    ${scopeHeader()}
    <section class="nc-board" aria-label="${escape(options.title || '叙事画布')}工作区">
      <div class="nc-stage">
      <div class="nc-boardbar"><nav class="nc-actions-primary" aria-label="画布操作">
        ${button(development?'development-step':'new',development?.add||(inside?'添加子卡片':'新建卡片'),'add','','nc-primary')}${button('search','查找','find','aria-label="查找卡片"')}${button('board-menu','工具','more',menuAttrs+' aria-label="画布工具"')}
      </nav><div class="nc-board-view"><select class="nc-lane-picker" data-nc-lane aria-label="主线筛选">${opts({'':'全部主线',...lanes},s.v.lane)}</select>
      ${filterActive?button('layers','已筛选','layers','aria-label="调整当前筛选"','nc-active-filter'):''}
      ${compact&&current.length?`<div class="nc-mobile-views" role="group" aria-label="浏览方式">${button('list-mode','目录','list',`aria-pressed="${list}"`)}${button('graph-mode','图谱','graph',`aria-pressed="${!list}"`)}</div>`:''}</div></div>
      ${s.connectFrom?`<div class="nc-selection nc-wire-prompt" role="status">从「${escape(node(s.connectFrom)?.title)}」连出，点选目标卡片。${button('pick-wire-target','跨画布选卡','find')}${button('cancel-wire','取消','close')}</div>`:''}
      ${expandedGroup?`<div class="nc-wire-strip"><span>${escape(expandedGroup.from.title)} · ${escape(expandedGroup.to.title)}</span>${button('wire-collapse','收起合线','fold')}${inspectedGroup?.key!==expandedGroup.key?button('wire-expand','查看两端','inside',`data-group="${escape(expandedGroup.key)}"`):''}</div>`:''}
      ${compact?'<section class="nc-reader" data-nc-reader aria-label="选中卡片详情" hidden></section>':''}
      ${list?`<div class="nc-reading-list" aria-label="本层卡片目录">${current.map(n=>`<button type="button" class="nc-list-row nc-${n.lane}" data-nc="read-row" data-nc-row ${idAttr(n.id)}><span class="nc-list-mark">${icon(n.lane==='world'?'graph':'layers')}</span><span><small>${escape(n.kind)}</small><strong>${escape(n.title)}</strong></span>${icon('arrow')}</button>`).join('')}</div>`:''}
      ${list?wireList(wireGroups):''}
      <div class="nc-viewport" aria-label="卡片和连接" tabindex="0" ${list?'hidden':''}><div class="nc-sizer"><div class="nc-plane" style="transform:scale(${s.v.zoom})"><svg class="nc-wires" aria-hidden="true"></svg><div class="nc-wire-labels"></div>${list?'':current.map(card).join('')}</div></div>
      ${current.length||linkCount?'':`<div class="nc-empty"><div class="nc-empty-icon">${icon('graph')}</div><h3>${scope.length?'这个图层暂无卡片':development?.first||(inside?'这里可以继续展开':'从一张卡片开始')}</h3><p>${scope.length?'调整筛选可以看到本层的其他卡片。':development?.hint||(inside?'在此处记录行动、事件或设定。':'添加一张剧情卡，或引用已有的角色与世界设定。')}</p>${scope.length?button('clear-filters','显示本层全部卡片','layers'):development?button('development-step','创建第一个'+development.step,'add'):button('new','添加卡片','add','','nc-primary')}</div>`}</div>
      <footer class="nc-status"><span class="nc-stats">${current.length} 张卡片 <i>·</i> ${linkCount} 条连接</span>${s.undo.length?iconButton('undo','撤销画布修改','undo'):''}${s.redo.length?iconButton('redo','重做画布修改','redo'):''}${list||(!current.length&&!linkCount)?'':`<span class="nc-gesture-hint">拖动卡片排布，点击标题展开</span><div class="nc-viewport-tools" role="group" aria-label="画布视图">${iconButton('box','框选卡片','box',`aria-pressed="${s.box}"`)}${iconButton('minus','缩小画布','minus')}<button type="button" class="nc-zoom" data-nc="reset-zoom" aria-label="恢复原始比例" title="恢复原始比例">${s.v.zoom<.01?'&lt;1':Math.round(s.v.zoom*100)}%</button>${iconButton('plus','放大画布','add')}${iconButton('fit','适应画布','focus')}</div>`}</footer>
      <div class="nc-selection" data-nc-selection ${s.v.selected.length?'':'hidden'}>${rowSelect()}</div>
      ${inspectedGroup?`<${compact?'dialog':'div'} class="nc-endpoint-panel" data-wire-inspector tabindex="-1" aria-label="连线端点预览">${wireInspector(book,inspectedGroup,s.v.wireDetail,s.v.wirePage)}</${compact?'dialog':'div'}>`:''}
      </div></section><div class="nc-actions-menu" popover="manual" role="menu" hidden></div><dialog class="nc-dialog" aria-labelledby="nc-dialog-title"></dialog>`
    const view=q('.nc-viewport')
    const linkList=q('.nc-list-wires')
    if(linkList && (wireListOpen || inspectedGroup))linkList.open=true
    elements=new Map(Array.from(view.querySelectorAll('[data-card]'),el=>[el.dataset.card,el]))
    paintSelection();drawWires()
    view.scrollLeft=s.v.scrollX;view.scrollTop=s.v.scrollY
    if(!view.hidden && !s.v.positioned && view.clientWidth && elements.size)revealFirstCard(view)
    const sheet=q('dialog[data-wire-inspector]')
    if(sheet)sheet.showModal()
    if(s.dialog)showDialog()
    else if(focusAction){
      const next=[...root.querySelectorAll('[data-nc]')].find(el=>el.dataset.nc===focusAction&&el.dataset.id===focusId&&el.dataset.value===focusValue)
      next?.focus({preventScroll:true})
    }
  }
  function pointFor(n){const el=elements.get(n?.id);return el&&{x:el.offsetLeft,y:el.offsetTop,w:el.offsetWidth,h:el.offsetHeight}}
  function revealFirstCard(view){
    const z=s.v.zoom,left=view.scrollLeft/z,top=view.scrollTop/z,w=view.clientWidth/z,h=view.clientHeight/z
    let nearest,shortest=Infinity
    for(const el of elements.values()){
      const x=el.offsetLeft,y=el.offsetTop,r=x+el.offsetWidth,b=y+el.offsetHeight
      if(Math.min(r,left+w)-Math.max(x,left)>=Math.min(48,el.offsetWidth) &&
         Math.min(b,top+h)-Math.max(y,top)>=Math.min(32,el.offsetHeight)){nearest=null;break}
      const distance=Math.hypot(Math.max(x-left-w,left-r,0),Math.max(y-top-h,top-b,0))
      if(distance<shortest){shortest=distance;nearest=el}
    }
    if(nearest){view.scrollLeft=nearest.offsetLeft*z-24;view.scrollTop=nearest.offsetTop*z-24}
    s.v.positioned=true;capture();rememberView()
  }
  function matchesWire(e){return (!s.v.relationType||s.v.relationType===e.kind)&&(!s.v.relationLabel||s.v.relationLabel===e.label)}
  let textMeasure, keepAnchor=false
  function sizePlane(view) {
    const right=wireBounds?wireBounds.x+wireBounds.w:0,bottom=wireBounds?wireBounds.y+wireBounds.h:0
    const w=Math.max(100,view.clientWidth/s.v.zoom,right+Math.max(32,s.v.tailX),pointer?.minWidth||0),h=Math.max(100,view.clientHeight/s.v.zoom,bottom+Math.max(32,s.v.tailY),pointer?.minHeight||0)
    const plane=q('.nc-plane'),sizer=q('.nc-sizer'),svg=q('.nc-wires')
    plane.style.width=w+'px';plane.style.height=h+'px';sizer.style.width=w*s.v.zoom+'px';sizer.style.height=h*s.v.zoom+'px'
    svg.setAttribute('width',w);svg.setAttribute('height',h)
  }
  function drawWires(){
    const plane=q('.nc-plane'),svg=q('.nc-wires'),labels=q('.nc-wire-labels'),view=q('.nc-viewport')
    wireBounds=null
    if(!plane||view.hidden)return
    const positions=new Map([...elements].map(([id,el])=>[id,{x:el.offsetLeft,y:el.offsetTop,w:el.offsetWidth,h:el.offsetHeight}]))
    textMeasure??=document.createElement('canvas').getContext('2d')
    if(textMeasure)textMeasure.font=`13px ${getComputedStyle(root).fontFamily}`
    const drawing=drawConnectionMap({groups:wireGroups,positions,node,laneOf:id=>connectionLane(graph(),id),expanded:s.v.expandedWire,selected:s.v.wireDetail,page:s.v.wirePage,width:view.clientWidth/s.v.zoom,
      measure:label=>textMeasure?.measureText(label).width ?? String(label).length*13})
    routes=drawing.routes
    wireBounds=drawing.bounds
    sizePlane(view)
    const focused=labels.contains(document.activeElement)?document.activeElement:null
    svg.innerHTML=drawing.svg;labels.innerHTML=drawing.tags
    if(focused){
      const next=[...labels.querySelectorAll('button')].find(el=>el.dataset.group===focused.dataset.group &&
        el.dataset.id===focused.dataset.id && el.className===focused.className && el.dataset.end===focused.dataset.end)
      next?.focus({preventScroll:true})
    }
  }

  function startDialog(type, id='', extra={}){s.dialog={type,id,values:{},baseline:stamp(),...extra};showDialog()}
  function layoutMeasurements() {
    const siblings=allSiblings(), missing=siblings.filter(n=>!elements.has(n.id))
    let probe,measured=new Map(elements)
    if(missing.length){
      probe=document.createElement('div');probe.className='nc-measure-probe';probe.setAttribute('aria-hidden','true');probe.inert=true
      probe.innerHTML=missing.map(card).join('');root.append(probe)
      for(const el of probe.children)measured.set(el.dataset.card,el)
    }
    const order=new Map(book.chapters.map((c,i)=>[c.id,i]))
    try{return siblings.map(n=>{
      const p=loc(n),el=measured.get(n.id)
      return {id:n.id,x:p.x,y:p.y,w:el.offsetWidth,h:el.offsetHeight,locked:p.locked,lane:n.lane,
        chapterOrder:order.get(n.timing?.chapterId||(n.source?.type==='chapters'?n.source.id:'')),narrativeOrder:n.timing?.narrativeOrder,storyOrder:n.timing?.storyOrder}
    })}finally{probe?.remove()}
  }
  function arrangement(m) {
    const ids=new Set(m.values.extent==='selection'?m.selected:m.visible)
    const moving=m.geometry.filter(c=>ids.has(c.id)&&!c.locked)
    const fixed=m.geometry.filter(c=>!ids.has(c.id)||c.locked)
    return {moving,fixed,positions:arrangeCards(moving,fixed,m.values.arrangement||'story',Math.max(320,q('.nc-stage').clientWidth),graph().edges,q('.nc-viewport').clientHeight||420)}
  }
  function layoutPreview(m){
    const {moving,fixed,positions}=arrangement(m)
    const target=q('[data-layout-preview]');if(!target)return
    if(!moving.length){target.textContent='范围内的卡片位置均已固定。';return}
    const positionsById=new Map(positions.map(p=>[p.id,p])),visible=new Set(m.visible)
    const rects=m.geometry.filter(c=>visible.has(c.id)).map(c=>({...c,...positionsById.get(c.id)}))
    const x=Math.min(...rects.map(r=>r.x))-24,y=Math.min(...rects.map(r=>r.y))-24
    const w=Math.max(...rects.map(r=>r.x+r.w))-x+24,h=Math.max(...rects.map(r=>r.y+r.h))-y+24
    const byId=new Map(rects.map(r=>[r.id,r]))
    const wires=graph().edges.filter(e=>matchesWire(e)&&byId.has(e.from)&&byId.has(e.to)).map(e=>{
      const a=byId.get(e.from),b=byId.get(e.to)
      return `<line x1="${a.x+a.w/2}" y1="${a.y+a.h/2}" x2="${b.x+b.w/2}" y2="${b.y+b.h/2}" />`
    }).join('')
    target.innerHTML=`<svg viewBox="${x} ${y} ${Math.max(1,w)} ${Math.max(1,h)}" role="img" aria-label="整理后的位置预览">${wires}${rects.map(r=>`<rect class="${positionsById.has(r.id)?'nc-preview-'+r.lane:'nc-preview-fixed'}" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="12"/>`).join('')}</svg><small>${moving.length} 张参与整理 · ${fixed.length} 张保留位置</small>`
  }
  const viewKey='bailong.canvas.views.v1.'+book.id
  function savedViews(){
    const parsed=JSON.parse(localStorage.getItem(viewKey)||'[]')
    if(!Array.isArray(parsed))throw new Error('本机视图记录无法读取。')
    return parsed.filter(row=>row && typeof row.id==='string' && typeof row.name==='string' && row.view && typeof row.view==='object')
  }
  function openViews(){
    try{startDialog('views','',{items:savedViews()})}catch{notify('无法读取本机视图，请检查浏览器存储。')}
  }
  function closeDialog(){s.dialog=null;const dlg=q('.nc-dialog');if(dlg?.open)dlg.close()}
  function searchItems(query,page=0) {
    const items=graph().nodes.filter(canvasSearchMatcher(book,query))
    const edges=graph().edges.filter(canvasEdgeSearchMatcher(book,query))
    const pages=Math.max(Math.ceil(items.length/60),Math.ceil(edges.length/30))
    if(!pages)return '<p>没有匹配结果。</p>'
    page=Math.max(0,Math.min(page,pages-1))
    const rows=items.slice(page*60,(page+1)*60).map(n=>`<div class="nc-search-card"><label><input type="checkbox" data-search-id="${escape(n.id)}" ${selected(n.id)?'checked':''}><span>${escape(n.title)}</span><small>${escape(n.kind)}</small></label>${iconButton('locate','定位 '+n.title,'focus',idAttr(n.id))}</div>`)
    const links=edges.slice(page*30,(page+1)*30).map(e=>button('search-edge',`${node(e.from)?.title} · ${e.label} · ${node(e.to)?.title}`,'link',idAttr(e.id)))
    const pager=pages>1?`<nav class="nc-inline" aria-label="检索结果分页">${page?button('search-page','上一页','','data-page="'+(page-1)+'"'):''}${page+1<pages?button('search-page','下一页','','data-page="'+(page+1)+'"'):''}<small>${page+1} / ${pages} · ${items.length} 张卡 · ${edges.length} 条线</small></nav>`:''
    return pager+rows.join('')+links.join('')
  }
  function showDialog(){
    const m=s.dialog; if(!m)return
    const dlg=q('.nc-dialog')
    const n=node(m.id), e=edge(m.id), v=m.values
    let title='', form='', actions='', submit='保存'
    const nodeOptions = m.type==='connect'?wireEndpointChoices(graph(),lanes):{}
    if(m.type==='development'){
      const parent=node(m.parentId), character=n?n.kind==='发展阶段':developmentType(parent)==='character'
      const labels=developmentLabels[character?'character':'plot']
      title=n?'编辑'+labels.step:labels.add
      submit=n?'保存修改':'添加到分画布'
      form=field('标题',textInput('title',n?.title||'',true))
      if(!n){
        const siblings=developmentChildren(book,parent.id)
        if(siblings.length){
          const starts=Object.fromEntries(siblings.map(child=>[child.id,child.title]))
          form+='<div class="nc-pair">'+field('接在哪张卡后面',select('previousId',{'':'独立起点',...starts},v.previousId))+field('连线名称',`<input name="relationLabel" maxlength="300" placeholder="${character?'下一阶段':'下一环节'}" ${v.previousId?'':'disabled'}>`)+'</div>'
        }
      }
      const chapterOptions=Object.fromEntries(book.chapters.map(ch=>[ch.id,ch.title]))
      form+=field('所属章节',select('chapterId',{'':'暂不关联章节',...chapterOptions},n?.timing?.chapterId))
        +field(character?'阶段内容':'环节内容',area('body',n?.body,3))
      if(character){
        form+=`<details class="nc-step-fields" ${n?.arc?'open':''}><summary>行动、动机与状态变化</summary><div>${field('行动',area('action',n?.arc?.action,2))}${field('动机',area('motivation',n?.arc?.motivation,2))}${field('状态变化',area('stateChange',n?.arc?.stateChange,2))}</div></details>`
      }
      const order=(key,label)=>field(label,`<input name="${key}" type="number" min="1" step="1" value="${escape(n?.timing?.[key])}" placeholder="可选">`)
      form+=`<details class="nc-step-fields"><summary>状态与双重顺序</summary><div><div class="nc-pair">${field('规划状态',select('status',states,n?.status||'plan'))}${field('故事中是否已发生',select('occurrence',{'':'未指定',...occurrenceLabels},n?n.timing?.occurrence||'':'planned'))}</div><div class="nc-pair">${order('storyOrder','故事发生顺序')}${order('narrativeOrder','正文叙述顺序')}</div></div></details>`
      if(n)actions=button('delete-node','删除卡片','',idAttr(n.id),'nc-danger')
    } else if(m.type==='node'){
      title=n?'编辑卡片':'新建卡片'
      const lane=n?.lane||s.v.lane||node(s.v.parent)?.lane||'plot'
      const localName=n?.source&&options.sourceCardTitles
      const sourceName=localName?sourceTitle(n.source.type,n.source.id)?.title||n.title:''
      const titleField=localName?field('当前卡片显示名（留空沿用来源名称）',`<input name="displayTitle" maxlength="500" placeholder="${escape(sourceName)}" value="${escape(n.displayTitle||'')}">`):field('卡片标题',textInput('title',n?.title||'',true))
      form=titleField+'<div class="nc-pair">'+field('所属主线',select('lane',lanes,lane))+field('规划状态',select('status',states,n?.status||'plan'))+'</div>'+field('卡片类型',`<input name="kind" list="nc-types-list" value="${escape(n?.kind||(lane==='plot'?'事件':'设定'))}" maxlength="120"><datalist id="nc-types-list">${kinds.map(k=>`<option value="${k}"></option>`).join('')}</datalist>`)+field(n?.source?'卡片笔记':'卡片内容',area('body',n?.body))
      const origin=original(n)
      if(n?.missingPrerequisites?.length) form+=`<div class="nc-summary">已删除的前提：${escape(n.missingPrerequisites.map(p=>p.title).join('、'))}。写作取材将暂缓引用此行动。</div><label><input type="checkbox" name="resolveMissingPrerequisites"> 我已核对，解除对已删除前提的依赖</label>`
      if(origin){
        const refs=canvasItemSources(book,n.id)
        form+=refs.map((ref,i)=>{
          const src=sourceTitle(ref.type,ref.id,ref.chapterId)
          return `<div class="nc-source"><small>${escape(ref.role)} · ${escape(src?.title||ref.label)}</small>${originalButtons(ref,'open-source',idAttr(n.id)+' data-source-index="'+i+'"')}</div>`
        }).join('')
      }
      if(n){
        const relatives=graph().edges.filter(edge=>edge.from===n.id||edge.to===n.id)
        if(relatives.length)form+=`<div class="nc-ref-list"><small>此卡片的连接</small>${relatives.map(r=>button('edge',`${r.label} · ${node(r.from===n.id?r.to:r.from)?.title}`,'link',idAttr(r.id))).join('')}</div>`
        actions=button('delete-node','删除卡片','',idAttr(n.id),'nc-danger')
      }
    } else if(m.type==='edge' || m.type==='space'){
      if(!e){closeDialog();return}
      title=m.type==='space'?'编辑关联子画布':'编辑连线'
      form=`<div class="nc-summary">${escape(node(e.from)?.title)}　${directionMark[e.direction]}　${escape(node(e.to)?.title)}</div>`+field('关系名称',textInput('label',e.label,true))
      if(m.type==='edge'){
        const types=e.kind==='module'?{module:'模块关联'}:{line:'普通关系线',module:'模块关联（生成两端小卡片）'}
        form+='<div class="nc-pair">'+field('连接方式',select('kind',types,e.kind))+field('关系方向',select('direction',directions,e.direction))+'</div>'+field('关系状态',select('status',states,e.status))
      }
      form+=field(e.kind==='module'?'双方共享内容':'关系说明',area('body',e.body))
      m.evidence=options.relationEvidence?.(e.id)??relationEvidence(book,e.id)
      if(m.evidence.length){
        form+='<section class="nc-evidence" aria-label="世界书原文依据"><h3>原文依据</h3>'+m.evidence.map((entry,i)=>
          `<div>${entry.changed?'<p class="wp-error">当前连线与采纳时不同，此处保留历史引文，需重新核对。</p>':entry.unverified?'<p>早期记录未保存具体端点卡片，请核对分支。</p>':''}<p><strong>${escape(entry.title)}</strong><small>${Number.isSafeInteger(entry.start)?'字符 '+(entry.start+1)+'–'+entry.end:'已保存引文'}</small></p><blockquote>${escape(entry.quote)}</blockquote>${options.openSource?button('edge-source','查看原文','book',`data-evidence="${i}"`):''}${entry.proposalId&&options.openRelationProposal?button('edge-proposal','查看关系提案','book',`data-evidence="${i}"`):''}</div>`
        ).join('')+'</section>'
      }
      if(m.type==='space'){
        const other=node(e[s.v.side==='from'?'to':'from'])
        form+=field('本侧入口名称',`<input name="entryTitle" value="${escape(e.entryTitles?.[s.v.side]||'')}" placeholder="${escape(other?.title||'对方卡片名称')}" maxlength="300">`)
        form+=field(`${node(e[s.v.side])?.title||'本侧'}的局部备注`,area('note',e.notes?.[s.v.side],3))
      }
      if(m.type==='edge'&&e.kind==='module')actions+=button('enter-edge','进入关联子画布','inside',idAttr(e.id))
      if(m.type==='edge')actions+=button('delete-edge','解除连接','',idAttr(e.id),'nc-danger')
    } else if(m.type==='connect'){
      title='连接卡片';submit='建立连接'
      const starts=m.starts||[], bulk=starts.length>1
      if(bulk)form=`<div class="nc-summary">将 ${starts.length} 张卡片分别连接到一个目标</div>`
      else form=field('起点卡片',select('from',nodeOptions,starts[0]||graph().nodes[0]?.id))
      const targets=Object.fromEntries(Object.entries(nodeOptions).filter(([id])=>!bulk||!starts.includes(id)))
      form+=field('目标卡片',select('to',targets,m.target||Object.keys(targets).find(id=>id!==(starts[0]||graph().nodes[0]?.id))))+field('连接方式',select('kind',{module:'模块关联 · 双方生成可展开的小卡片',line:'普通关系线'},'module'))+field('关系名称',textInput('label','',false))+field('关系方向',select('direction',directions,'both'))+field('关系说明 / 共享内容',area('body','',3))
    } else if(m.type==='organization'){
      title='以选中对象创建组织';submit='创建并建立成员关系'
      form=`<p class="nc-summary">为 ${m.ids.length} 张卡片建立成员关系。组织和成员两侧都会得到关联小卡片。</p>`+field('组织名称',textInput('title','',true))+field('组织设定',area('body','',3))
    } else if(m.type==='layers'){
      title='筛选图层与关系';submit='应用筛选'
      const types=[...new Set(graph().nodes.filter(n=>n.spaceId===s.v.space&&n.parentId===s.v.parent).map(n=>n.kind))]
      const allLinks=projectCanvasConnections(graph(),{parent:s.v.parent,space:s.v.space,side:s.v.side}).groups
      const labels=[...new Set(allLinks.flatMap(g=>g.members.map(m=>m.edge.label)))].filter(Boolean)
      form='<div class="nc-pair">'+field('连接方式',select('relationType',{'':'全部连线',line:'普通关系线',module:'模块关联'},s.v.relationType))+field('关系名称',select('relationLabel',{'':'全部关系',...Object.fromEntries(labels.map(l=>[l,l]))},s.v.relationLabel))+'</div>'+`<div class="nc-label">卡片分类 · 留空显示全部</div><div class="nc-source-list">${types.map(k=>`<label class="nc-source-choice"><input type="checkbox" name="types" value="${escape(k)}" ${(s.v.kind?s.v.kind===k:s.v.types?.includes(k))?'checked':''}>${escape(k)}</label>`).join('')}</div>`
      actions=button('views','本书局部视图','focus')
    } else if(m.type==='views'){
      title='本书局部视图';submit='保存当前视图'
      form=field('视图名称',`<input name="name" maxlength="100" required placeholder="例如：第一卷人物关系">`)+`<p class="nc-summary">在此浏览器记住画布位置、图层、缩放和选区。</p>`
      const items=m.items || []
      if(items.length)form+=`<div class="nc-ref-list"><small>已保存的视图</small>${items.map(row=>`<div class="nc-inline">${button('restore-view',row.name,'focus',idAttr(row.id))}${iconButton('remove-view','移除视图「'+row.name+'」','close',idAttr(row.id))}</div>`).join('')}</div>`
    } else if(m.type==='remove-view'){
      title='移除本机视图';submit='确认移除'
      form=`<p class="nc-summary">移除「${escape(m.name)}」的浏览位置。画布上的内容会保留。</p>`
    } else if(m.type==='arrange'){
      title='整理布局';submit='应用布局'
      const scopes={visible:'本层可见卡片（'+m.visible.length+'）'}
      if(m.selected.length)scopes.selection='当前选区（'+m.selected.length+'）'
      form='<div class="nc-pair">'+field('整理范围',select('extent',scopes,v.extent))+field('排布方式',select('arrangement',{story:'剧情顺序与世界关联',grid:'整齐网格',left:'向左对齐',top:'向上对齐'},v.arrangement))+'</div><div class="nc-layout-preview" data-layout-preview></div><p class="nc-summary">预览只调整卡片位置。固定的卡片与隐藏的图层会留在原处，应用后可撤销。</p>'
    } else if(m.type==='visual-group'){
      title='编辑视觉分组';submit='保存分组'
      const names=new Set(m.ids.map(id=>loc(node(id)).visualGroup||''))
      const name=names.size===1?[...names][0]:''
      form=field('分组名称',`<input name="name" maxlength="100" value="${escape(name)}" placeholder="输入分支名称">`)+`<p class="nc-summary">为所选 ${m.ids.length} 张卡片标记同一组。点击卡片上的组名可选中同组卡片，留空可移出。</p>`
    } else if(m.type==='group'){
      title='从选区创建上级模块';submit='创建并归入'
      form=`<div class="nc-summary">将所选 ${m.ids.length} 张卡片收进新的上级卡片，保留已有关系。</div>`+field('模块名称',textInput('title','',true))+field('所属主线',select('lane',lanes,node(m.ids[0])?.lane||'plot'))+field('模块类型',textInput('kind','模块',true))
    } else if(m.type==='delete'){
      title=m.kind==='node'?'删除卡片':'解除连接';submit='确认'+(m.kind==='node'?'删除':'解除')
      const impact=canvasRemovalImpact(graph(),m.kind,m.id)
      form=`<p class="nc-summary">本次操作涉及 ${impact.nodeIds.length} 张卡片和 ${impact.edgeIds.length} 条连线。原书籍资料单独保存，画布操作可以撤销。</p>`
      if(impact.dependentIds?.length) form+='<p>依赖这项前提的后续行动将暂停取材：</p><ul>'+impact.dependentIds.map(id=>'<li>'+escape(node(id).title)+'</li>').join('')+'</ul>'
    } else if(m.type==='sources'){
      title='引用本书资料';submit='加入当前画布'
      m.available=canvasSources(book,true)
      form=field('查找本书资料',`<input type="search" name="q" placeholder="搜索名称、正文、章节或阶段">`)+`<div class="nc-source-list">${m.available.map((src,i)=>sourceChoice(src,i)).join('')||'<p>这本书还没有可引用的资料。</p>'}</div>`
      if(options.searchArchive)form+=button('archive-search','查世界书原件','book')+'<div data-archive-selected></div><div data-archive-matches aria-live="polite"></div>'
    } else if(m.type==='search'){
      title='查找与定位';submit=''
      form=field('查找卡片或关系',`<input type="search" name="q" placeholder="标题、类型、正文或关系名称">`)+`<p data-search-count aria-live="polite">已选 ${s.v.selected.length} 张</p><div class="nc-search-results">${searchItems(v.q||'')}</div>`
    }
    const editedCard=['node','development'].includes(m.type)?n:null
    const editedWire=['edge','space'].includes(m.type)?e:null
    const edited=editedCard || editedWire
    const selectedNames=s.v.selected.map(id=>node(id)?.title).filter(Boolean)
    const otherSelection=edited && selectedNames.length && (selectedNames.length>1 || s.v.selected[0]!==edited.id)
    const scope=editedCard?[lanes[connectionLane(graph(),edited.id)],...connectionPath(graph(),edited.id).slice(0,-1)].filter(Boolean).join(' / '):''
    const heading=edited?`<small>正在编辑 · ${escape(editedCard?.kind||'连线')}</small><h2 id="nc-dialog-title" data-editing-target data-id="${escape(edited.id)}">${escape(editedCard?edited.title:edited.label)}</h2>${scope?`<span>${escape(scope)}</span>`:''}${otherSelection?`<span>画布已选中 · ${escape(selectedNames.length===1?selectedNames[0]:selectedNames.length+' 张卡片')}</span>`:''}`:`<h2 id="nc-dialog-title">${escape(title)}</h2>`
    dlg.innerHTML=`<form><header><div class="nc-edit-heading">${heading}</div>${iconButton('cancel','关闭','close')}</header><div class="nc-dialog-body">${form}</div><p data-form-status role="status"></p><footer>${submit?`<button type="submit" class="nc-btn nc-primary">${escape(submit)}</button>`:''}${button('cancel','关闭','')}${actions}</footer></form>`
    for(const el of dlg.querySelectorAll('[name]')){
      if(!Object.hasOwn(v,el.name))continue
      if(el.type==='checkbox')el.checked=Array.isArray(v[el.name])&&v[el.name].includes(el.value)
      else el.value=v[el.name]
    }
    if(!dlg.open){
      dlg.showModal()
      dlg.querySelector('input:not([type="checkbox"]),textarea,select')?.focus({preventScroll:true})
    }
    if(m.type==='sources') filterSources(v.q||'')
    if(m.type==='arrange')layoutPreview(m)
  }
  function sourceChoice(src,i){
    const values=src.chapterId?[src.type,src.id,src.chapterId]:[src.type,src.id]
    return '<div data-source-row="'+i+'"><label class="nc-source-choice"><input type="checkbox" name="source" value="'+escape(JSON.stringify(values))+'"><span>'+escape(src.title)+'</span><small>'+escape(src.kind||sourceNames[src.type])+'</small></label>'+ originalButtons(src,'inspect-source','data-source-row-id="'+i+'"')+'</div>'
  }
  function filterSources(query) {
    const word=query.normalize('NFKC').toLocaleLowerCase().trim(),m=s.dialog
    root.querySelectorAll('[data-source-row]').forEach(row=>{
      const src=m.available[Number(row.dataset.sourceRow)]
      if(!src||src.type==='world_sources')return
      const manuscript=src.type==='chapters'&&book.chapters.find(c=>c.id===src.id)?.manuscript
      row.hidden=![src.title,src.kind,src.body,src.aliases,src.tags,src.role,src.voice,src.relationships,manuscript].some(v=>typeof v==='string'&&v.normalize('NFKC').toLocaleLowerCase().includes(word))
    })
    const remote=q('[data-archive-matches]')
    if(remote && remote.dataset.query!==query){
      for(const row of remote.querySelectorAll('[data-source-row]'))if(row.querySelector('input:checked'))q('[data-archive-selected]').append(row)
      remote.textContent=''
    }
  }
  async function findArchive(offset){
    const m=s.dialog,host=q('[data-archive-matches]');if(!m||!host)return
    const term=m.values.q||'',token=Symbol()
    m.archiveRequest=token;host.dataset.query=term
    if(!offset){
      for(const row of host.querySelectorAll('[data-source-row]'))if(row.querySelector('input:checked'))q('[data-archive-selected]').append(row)
      host.textContent='正在查原件…'
    }
    try{
      const data=await options.searchArchive(term,offset)
      if(s.dialog!==m||m.archiveRequest!==token||term!==(m.values.q||'')||!host.isConnected)return
      if(!offset)host.replaceChildren()
      host.querySelector('[data-nc="more-archive"]')?.remove()
      const retained=new Set([...q('[data-archive-selected]').querySelectorAll('[name=source]')].map(el=>JSON.parse(el.value)[1]))
      for(const row of data.items){
        if(retained.has(row.id))continue
        const src={type:'world_sources',id:row.id,title:row.title,kind:'世界书原件',lane:'world'}
        const i=m.available.push(src)-1
        host.insertAdjacentHTML('beforeend',sourceChoice(src,i))
      }
      if(!data.items.length&&!offset)host.textContent='没有匹配的原件。'
      if(data.nextOffset!=null)host.insertAdjacentHTML('beforeend',button('more-archive','下一页原件','','data-offset="'+data.nextOffset+'"'))
    }catch(error){if(s.dialog===m&&m.archiveRequest===token&&term===(m.values.q||'')&&host.isConnected)host.textContent=error.message}
  }
  function saveForm(form){
    const m=s.dialog;if(!m)return
    const fd=new FormData(form),data=Object.fromEntries(fd)
    if(m.baseline!==stamp() && !['search','sources','connect','views','remove-view'].includes(m.type)){
      q('[data-form-status]').textContent='画布在编辑期间已更新。请复制当前草稿，关闭后查看最新内容。';return
    }
    let ops=[],newId='',occupied
    const pos=(spec,extra=0)=>placeNew(spec,occupied??=layoutMeasurements(),extra)
    const common={parentId:s.v.parent,spaceId:s.v.space}
    if(m.type==='views' || m.type==='remove-view'){
      const status=q('[data-form-status]')
      try{
        const saved=savedViews()
        if(m.type==='views'){
          const name=data.name.trim()
          if(!name || saved.some(row=>row.name===name)){status.textContent=name?'已有同名视图，请换个名称。':'请填写视图名称。';return}
          capture();saved.unshift({id:uid(),name,view:structuredClone(s.v)})
          localStorage.setItem(viewKey,JSON.stringify(saved))
        } else localStorage.setItem(viewKey,JSON.stringify(saved.filter(row=>row.id!==m.id)))
        openViews();q('[data-form-status]').textContent=m.type==='views'?'本机视图已保存。':'本机视图已移除。'
      }catch{status.textContent='无法写入本机视图，请检查浏览器存储。'}
      return
    }
    if(m.type==='arrange'){
      if(!['left','top','grid','story'].includes(data.arrangement))return
      m.values={...m.values,...data};m.geometry=layoutMeasurements()
      const {positions}=arrangement(m)
      if(!positions.length){q('[data-form-status]').textContent='选定范围内的卡片已固定位置。';return}
      ops=positions.map(({id,x,y})=>updateLayout(id,{x,y}))
      if(commit(ops)){closeDialog();capture();render();if(!readingList())fit();notify('布局已整理，可撤销。')}
      return
    }
    if(m.type==='layers'){
      s.v.types=fd.getAll('types');s.v.kind='';s.v.relationType=data.relationType;s.v.relationLabel=data.relationLabel||'';s.v.selected=[];closeDialog();capture();render();return
    }
    if(m.type==='development'){
      try {
        if(m.id)ops=[developmentStepPatch(book,m.id,data)]
        else {
          ops=developmentOperations(book,m.parentId,{...data,side:s.v.side})
          newId=ops[0].id
        }
      } catch(error){q('[data-form-status]').textContent=error.message;return}
    } else if(m.type==='node'){
      const id=m.id||uid()
      if(options.sourceCardTitles&&m.id&&'displayTitle' in data){
        const n=node(m.id)
        data.displayTitle=data.displayTitle.trim()
        data.title=data.displayTitle||sourceTitle(n.source.type,n.source.id)?.title||n.title
      }
      if(data.resolveMissingPrerequisites) data.resolveMissingPrerequisites=true
      ops=[{op:'upsert_node',...(!m.id?{...common,...pos(data)}:{}),...data,id}]
      if(!m.id)newId=id
    } else if(m.type==='edge'||m.type==='space'){
      const notes=data.note===undefined?{}:{notes:{[s.v.side]:data.note}}
      const titles=data.entryTitle===undefined?{}:{entryTitles:{[s.v.side]:data.entryTitle.trim()}}
      delete data.note;delete data.entryTitle;ops=[{op:'upsert_edge',id:m.id,...data,...notes,...titles}]
    } else if(m.type==='connect'){
      const starts=m.starts?.length>1?m.starts:[data.from]
      if(!data.to||starts.some(id=>!id||id===data.to)){q('[data-form-status]').textContent='请选择不同的起点和目标。';return}
      for(const id of starts){
        const connection={from:id,to:data.to,kind:data.kind,direction:data.direction,label:data.label.trim()||(data.kind==='module'?'模块关联':'关系'),body:data.body}
        if(graph().edges.some(edge=>sameCanvasConnection(edge,connection)))continue
        ops.push({op:'upsert_edge',id:uid(),...connection})
      }
      if(!ops.length){closeDialog();render();notify('所选卡片之间已有此连接。');return}
    } else if(m.type==='visual-group'){
      ops=m.ids.map(id=>updateLayout(id,{visualGroup:data.name.trim()}))
    } else if(m.type==='organization'){
      newId=uid()
      ops=[{op:'upsert_node',...common,...pos({...data,kind:'势力',lane:'world'},128),id:newId,title:data.title,body:data.body,kind:'势力',lane:'world',status:'confirmed'},...m.ids.map(from=>({op:'upsert_edge',id:uid(),from,to:newId,kind:'module',label:'成员',direction:'forward',status:'confirmed'}))]
    } else if(m.type==='group'){
      const id=uid();newId=id
      const members=new Set(m.ids),kids=layoutMeasurements().filter(c=>members.has(c.id))
      const arranged=arrangeCards(kids.map(c=>({...c,x:32,y:32})),[],'grid',q('.nc-stage').clientWidth)
      ops=[{op:'upsert_node',...common,...pos(data,128),id,title:data.title,kind:data.kind,lane:data.lane},...arranged.map(({id:child,x,y})=>({op:'upsert_node',id:child,parentId:id,x,y,layouts:{from:{x,y},to:{x,y}}}))]
    } else if(m.type==='delete') ops=[{op:m.kind==='edge'?'remove_edge':'remove_node',id:m.id,confirmed:true}]
    else if(m.type==='sources'){
      for(const raw of fd.getAll('source')){
        const [type,id,chapterId]=JSON.parse(raw),source={type,id,...(chapterId?{chapterId}:{})},ref=m.available.find(r=>equalSource(r,source))
        if(ref)ops.push({op:'upsert_node',...common,...pos({title:ref.title,lane:ref.lane,kind:ref.kind}),source,
          ...(type==='world_sources'?{title:ref.title,lane:ref.lane,kind:ref.kind}:{})})
      }
      if(!ops.length){q('[data-form-status]').textContent='请选择要引用的资料。';return}
    } else return
    if(commit(ops)){
      closeDialog()
      if(m.type==='sources'||newId){s.v.kind='';s.v.types=[];s.v.lane=''}
      capture()
      if(newId)s.v.selected=[newId]
      render()
      if(newId){
        const rect=pointFor(node(newId)),view=q('.nc-viewport'),z=s.v.zoom
        if(rect && (rect.x*z<view.scrollLeft||(rect.x+rect.w)*z>view.scrollLeft+view.clientWidth))view.scrollLeft=Math.max(0,(rect.x-18)*z)
        if(rect && (rect.y*z<view.scrollTop||(rect.y+rect.h)*z>view.scrollTop+view.clientHeight))view.scrollTop=Math.max(0,(rect.y-18)*z)
        capture()
      }
      notify(m.type==='connect'?'连接已保存':m.type==='sources'?'资料已加入画布':'画布已保存')
    }
  }

  function connect(ids=s.v.selected,forceBulk=false) {
    if(graph().nodes.length<2){notify('先创建或引用两张卡片，再建立连接。');return}
    const pair=ids.length===2&&!forceBulk
    startDialog('connect','',{starts:pair?[ids[0]]:[...ids],target:pair?ids[1]:''})
  }
  function zoom(value) {
    const view=q('.nc-viewport'),prev=s.v.zoom
    const midX=(view.scrollLeft+view.clientWidth/2)/prev,midY=(view.scrollTop+view.clientHeight/2)/prev
    s.v.zoom=Math.max(.000001,Math.min(2,value))
    s.v.scrollX=Math.max(0,midX*s.v.zoom-view.clientWidth/2);s.v.scrollY=Math.max(0,midY*s.v.zoom-view.clientHeight/2)
    q('.nc-plane').style.transform='scale('+s.v.zoom+')'
    drawWires()
    view.scrollLeft=s.v.scrollX;view.scrollTop=s.v.scrollY
    const percentage=q('.nc-zoom')
    if(percentage) percentage.textContent=(s.v.zoom<.01?'<1':Math.round(s.v.zoom*100))+'%'
  }
  function fit() {
    const view=q('.nc-viewport')
    if(!wireBounds){s.v.scrollX=0;s.v.scrollY=0;s.v.zoom=1;render();return}
    const {x,y,w,h}=wireBounds
    s.v.zoom=fitScale(w,h,view.clientWidth,view.clientHeight)
    const baseX=x-s.v.insetX,baseY=y-s.v.insetY
    const marginX=(view.clientWidth/s.v.zoom-w)/2,marginY=(view.clientHeight/s.v.zoom-h)/2
    s.v.insetX=Math.max(0,marginX-baseX);s.v.insetY=Math.max(0,marginY-baseY)
    s.v.tailX=marginX;s.v.tailY=marginY
    s.v.scrollX=Math.max(0,(baseX+s.v.insetX-marginX)*s.v.zoom)
    s.v.scrollY=Math.max(0,(baseY+s.v.insetY-marginY)*s.v.zoom);render()
  }
  function updateLayout(id,patch) {
    return {op:'upsert_node',id,...(s.v.space?{layouts:{[s.v.side]:patch}}:patch)}
  }
  function focusWireInspector() {
    const panel=q('[data-wire-inspector]')
    if(!panel)return
    panel.querySelector('h3')?.focus({preventScroll:true})
    if(panel.tagName!=='DIALOG')panel.scrollIntoView({block:'start'})
  }
  const actions={
    'wire-expand'(b){
      const group=groupsByKey.get(b.dataset.group)
      if(!group)return
      capture()
      Object.assign(s.v,{expandedWire:group.key,inspectedWire:group.key,wireDetail:'',wirePage:0})
      render()
      if(compact)focusWireInspector()
      else q('[data-nc="wire-collapse"]')?.focus({preventScroll:true})
    },
    'wire-detail'(b){
      const group=groupsByKey.get(b.dataset.group || s.v.inspectedWire)
      if(!group)return
      const id=b.dataset.id||''
      const index=id?group.members.findIndex(row=>row.edge.id===id):-1
      if(id&&index<0)return
      capture()
      s.v.inspectedWire=group.key;s.v.wireDetail=id
      if(id)s.v.wirePage=Math.floor(index/12)
      if(s.v.expandedWire!==group.key)s.v.expandedWire=''
      render();focusWireInspector()
    },
    'wire-page'(b){
      const next=Number(b.dataset.page)
      if(!Number.isSafeInteger(next))return
      capture();s.v.wirePage=Math.max(0,next);s.v.wireDetail='';render();focusWireInspector()
    },
    'wire-collapse'(){
      capture();s.v.expandedWire='';s.v.inspectedWire='';s.v.wireDetail='';s.v.wirePage=0;render()
    },
    'wire-close'(){
      const group=s.v.inspectedWire, id=s.v.wireDetail
      capture();s.v.inspectedWire='';s.v.wireDetail='';render()
      const tags=[...root.querySelectorAll('button[data-group]')].filter(el=>el.dataset.group===group)
      const trigger=tags.find(el=>el.dataset.id===id) || q('[data-nc="wire-collapse"]') || tags[0]
      trigger?.focus({preventScroll:true})
    },
    'wire-jump'(b){
      if(!node(b.dataset.id))return
      closeDialog();openNode(b.dataset.id)
      q('.nc-context h2')?.scrollIntoView({block:'nearest'})
    },
    'wire-edit'(b){if(edge(b.dataset.id))startDialog('edge',b.dataset.id)},
    'pick-wire-target'(){
      const from=s.connectFrom
      if(!node(from))return
      s.connectFrom='';capture();render();connect([from])
    },
    'board-menu'(b) {
      const genericCard=developmentType(node(s.v.parent))?button('new','添加普通子卡','add'):''
      openMenu(b,'画布工具',genericCard+button('sources','引用本书资料','book')+button('connect','连接卡片','link',graph().nodes.length<2?'disabled':'')
        +button('arrange','整理布局','arrange',visibleNodes().length?'':'disabled')+button('layers','筛选图层与关系','layers')+button('views','保存与打开视图','focus'))
    },
    'card-menu'(b) {
      const n=node(b.dataset.id)
      if (!n) return
      if (!selected(n.id) || s.v.selected.length!==1) toggleSelection(n.id)
      openMenu(b,n.title+'的操作',selectionRows(n))
    },
    'selection-menu'(b) {openMenu(b,'选区操作',selectionRows(s.v.selected.length===1?node(s.v.selected[0]):null))},
    'volume-arc'(b) {const params=authorArc(node(b.dataset.id));if(params)options.openVolumeArc(params)},
    'open-title'(b,evt) {
      if(evt.shiftKey||evt.ctrlKey||evt.metaKey||s.box)toggleSelection(b.dataset.id,true)
      else openNode(b.dataset.id)
    },
    'unlock-card'(b){
      const id=b.dataset.id,item=node(id)
      if(!item||!loc(item).locked||!commit([updateLayout(id,{locked:false})]))return
      capture();render()
      elements.get(id)?.querySelector('.nc-card-title')?.focus({preventScroll:true})
      notify('位置已解锁')
    },
    theme(b){s.theme=b.dataset.value;try{localStorage.setItem('bailong.canvas.appearance',s.theme)}catch{};capture();render()},
    box(){s.box=!s.box;capture();render()}, new(){startDialog('node')}, sources(){startDialog('sources')},search(){startDialog('search')},
    layers(){startDialog('layers')},views:openViews,
    'restore-view'(b){
      const saved=s.dialog?.items?.find(row=>row.id===b.dataset.id)
      if(!saved)return
      const {view,scopeChanged}=restoreLocalView(saved.view,graph())
      if(!scopeChanged)view.positioned=true
      closeDialog();go(view)
      if(scopeChanged)notify('原画布范围已变动，已打开可用的上级画布。')
    },
    'remove-view'(b){const row=s.dialog?.items?.find(row=>row.id===b.dataset.id);if(row)startDialog('remove-view',row.id,{name:row.name})},
    arrange(){
      startDialog('arrange','',{values:{extent:s.v.selected.length?'selection':'visible',arrangement:'story'},visible:visibleNodes().map(n=>n.id),selected:[...s.v.selected],geometry:layoutMeasurements()})
    },
    lock(){
      const locked=!s.v.selected.every(id=>loc(node(id)).locked)
      if(commit(s.v.selected.map(id=>updateLayout(id,{locked})))){capture();render();notify(locked?'位置已固定':'位置已解锁')}
    },
    'list-mode'(){capture();s.mobileMode='list';rememberView();render()},
    'graph-mode'(){s.mobileMode='graph';rememberView();render()},
    'read-row'(b,evt){
      if(evt.shiftKey||evt.ctrlKey||evt.metaKey||s.box)toggleSelection(b.dataset.id,true)
      else if(developmentType(node(b.dataset.id)))openNode(b.dataset.id)
      else {toggleSelection(b.dataset.id);q('[data-nc-reader]')?.scrollIntoView({block:'nearest'})}
    },
    organization(){startDialog('organization','',{ids:[...s.v.selected]})},
    undo(){undo(false)},redo(){undo(true)},minus(){zoom(s.v.zoom/1.2)},plus(){zoom(s.v.zoom*1.2)},'reset-zoom'(){zoom(1)},fit,
    home(){if(s.v.parent||s.v.space)go(freshView())},back(){const prev=s.back.pop();if(prev){go(prev,false);if(Number.isFinite(prev.pageY))window.scrollTo(0,prev.pageY)}},
    'scope-edge'(){if(s.v.parent)portal(s.v.space,s.v.side)},open(b){openNode(b.dataset.id)},
    'start-wire'(b){s.connectFrom=b.dataset.id;capture();render()},'cancel-wire'(){s.connectFrom='';capture();render()},
    'clear-selection'(){s.v.selected=[];paintSelection()},'edit-selected'(){if(s.v.selected.length===1)editCard(s.v.selected[0])},
    'clear-filters'(){Object.assign(s.v,{lane:'',kind:'',types:[],relationType:'',relationLabel:''});capture();render()},
    'development-step'(){
      const parentId=s.v.parent,one=s.v.selected.length===1 && node(s.v.selected[0])
      const previousId=one && one.parentId===parentId?one.id:defaultPredecessor(book,parentId)
      startDialog('development','',{parentId,values:{previousId}})
    },
    'development-reference'(b){
      const ref=relatedRows[Number(b.dataset.index)]?.source
      if(!ref)return
      if(ref.type==='node'){locate(ref.id);editCard(ref.id)}
      else if(ref.type==='edge'){const item=edge(ref.id);if(item){locate(item.from);startDialog('edge',item.id)}}
      else options.openSource?.(ref)
    },
    edit(b){editCard(b.dataset.id)},'link-this'(b){connect([b.dataset.id])},connect(){connect()},'connect-bulk'(){connect(s.v.selected,true)},
    'story-record'(b){closeDialog();options.openStoryNode?.(book.id,b.dataset.id)},
    async 'story-passage'(b){const p=await locatePassage(book,node(b.dataset.id)?.story?.anchor);if(!root.isConnected)return;if(p.start==null){options.notify?.('原句已变化，请在叙事记录中重新框选关联。');return}closeDialog();options.openPassage?.(p.chapterId,p.start,p.end)},
    'archive-search'(){void findArchive(0)},'more-archive'(b){void findArchive(Number(b.dataset.offset))},
    'inspect-source'(b){const src=s.dialog?.available?.[Number(b.dataset.sourceRowId)];if(src){closeDialog();options.openSource?.({...src,...(b.dataset.sourceField?{field:b.dataset.sourceField}:{})})}},
    'open-source'(b){const src=canvasItemSources(book,b.dataset.id)[Number(b.dataset.sourceIndex||0)];if(src){closeDialog();options.openSource?.({...src,...(b.dataset.sourceField?{field:b.dataset.sourceField}:{})})}},
    'related-sources'(b){closeDialog();options.openRelatedSources?.(b.dataset.id)},
    'edge-source'(b){
      const entry=s.dialog?.evidence?.[Number(b.dataset.evidence)]
      if(entry)options.openSource?.({...entry.source,start:entry.start,end:entry.end,quote:entry.quote})
    },
    'edge-proposal'(b){
      const entry=s.dialog?.evidence?.[Number(b.dataset.evidence)]
      if(entry?.proposalId){closeDialog();options.openRelationProposal?.(entry.taskId,entry.proposalId)}
    },
    group(){startDialog('group','',{ids:[...s.v.selected]})},write(){options.writeWithSelection?.([...s.v.selected])},
    'visual-group'(){startDialog('visual-group','',{ids:[...s.v.selected]})},
    'export-selection'(){options.exportSelection?.([...s.v.selected])},
    'search-page'(b){const list=q('.nc-search-results');list.innerHTML=searchItems(s.dialog.values.q||'',Number(b.dataset.page));list.scrollTop=0;list.querySelector('button')?.focus({preventScroll:true})},
    'select-visual'(b){
      const name=loc(node(b.dataset.id)).visualGroup
      if(name){s.v.selected=visibleNodes().filter(item=>loc(item).visualGroup===name).map(item=>item.id);paintSelection()}
    },
    edge(b){startDialog('edge',b.dataset.id)},'search-edge'(b){const e=edge(b.dataset.id);if(e){closeDialog();locate(e.from);startDialog('edge',e.id)}},
    locate(b){closeDialog();locate(b.dataset.id)},'edit-space'(){startDialog('space',s.v.space)},
    portal(b){portal(b.dataset.id,b.dataset.side)},'enter-edge'(b){closeDialog();portal(b.dataset.id,'from')},
    cross(){portal(s.v.space,s.v.side==='from'?'to':'from')},cancel:closeDialog,
    fold(b){const n=node(b.dataset.id);if(n&&commit([updateLayout(n.id,{collapsed:!loc(n).collapsed})])){capture();render()}},
    'delete-node'(b){startDialog('delete',b.dataset.id,{kind:'node'})},'delete-edge'(b){startDialog('delete',b.dataset.id,{kind:'edge'})},
  }
  function editCard(id){
    const item=node(id)
    if(isDevelopmentStep(item) && node(item.parentId))startDialog('development',id,{parentId:item.parentId})
    else startDialog('node',id)
  }
  let pointer=null,skipPointerClick=false
  on(root,'click',evt=>{
    if(skipPointerClick && evt.detail){evt.preventDefault();evt.stopPropagation();skipPointerClick=false;return}
    if(s.connectFrom){
      const targetCard=evt.target.closest('[data-card],[data-nc-row]')
      if(targetCard){
        const from=s.connectFrom,to=targetCard.dataset.card || targetCard.dataset.id
        if(from===to){notify('请选择另一张卡片。');return}
        s.connectFrom='';capture();render();connect([from,to]);return
      }
    }
    const b=evt.target.closest('[data-nc]')
    if(b && !b.disabled && root.contains(b)){
      if (b.closest('.nc-actions-menu')) closeMenu(true)
      actions[b.dataset.nc]?.(b,evt);return
    }
    const card=evt.target.closest('[data-card]')
    if(card&&!evt.target.closest('button')){
      const id=card.dataset.card, add=evt.shiftKey||evt.ctrlKey||evt.metaKey||s.box
      toggleSelection(id,add)
    }
    else if(s.v.selected.length && evt.target.closest('.nc-viewport') && !evt.shiftKey && !s.box) actions['clear-selection']()
  })
  on(document,'pointerdown',evt=>{
    if(menuTrigger && !menuTrigger.contains(evt.target) && !evt.target.closest('.nc-actions-menu')) closeMenu()
  },{capture:true})
  on(root,'contextmenu',evt=>{
    if(pointer?.moved){evt.preventDefault();return}
    const trigger=evt.target.closest('[data-card]')?.querySelector('[data-nc="card-menu"]')
    if(trigger){cancelGesture();evt.preventDefault();actions['card-menu'](trigger)}
  })
  on(root,'submit',evt=>{if(evt.target.closest('.nc-dialog')){evt.preventDefault();saveForm(evt.target)}})
  on(root,'cancel',evt=>{
    if(evt.target.matches('[data-wire-inspector]')){evt.preventDefault();actions['wire-close']()}
    else if(evt.target.matches('.nc-dialog'))s.dialog=null
  },{capture:true})
  on(root,'input',evt=>{
    if(evt.target.matches('[data-search-id]')) {
      toggleSelection(evt.target.dataset.searchId,true)
      q('[data-search-count]').textContent='已选 '+s.v.selected.length+' 张'
      return
    }
    const el=evt.target,m=s.dialog;if(!m||!el.name)return
    m.values[el.name]=el.type==='checkbox'?new FormData(el.form).getAll(el.name):el.value
    if(m.type==='sources'&&el.name==='q')filterSources(el.value)
    if(m.type==='search'&&el.name==='q')q('.nc-search-results').innerHTML=searchItems(el.value)
    if(m.type==='arrange')layoutPreview(m)
  })
  on(root,'change',evt=>{
    if(evt.target.matches('[data-nc-lane]')){capture();s.v.lane=evt.target.value;s.v.selected=[];render();q('[data-nc-lane]').focus({preventScroll:true})}
    if(s.dialog?.type==='development' && evt.target.name==='previousId')evt.target.form.elements.relationLabel.disabled=!evt.target.value
  })
  on(root,'scroll',evt=>{if(evt.target.classList.contains('nc-viewport'))capture()},{capture:true})
  on(root,'keydown',evt=>{
    if(menuTrigger && evt.target.closest('.nc-actions-menu')) {
      const buttons=[...q('.nc-actions-menu').querySelectorAll('button:not(:disabled)')],at=buttons.indexOf(evt.target)
      if(evt.key==='Escape' || evt.key==='Tab'){if(evt.key==='Escape')evt.preventDefault();closeMenu(true);return}
      const destination={ArrowDown:(at+1)%buttons.length,ArrowUp:(at-1+buttons.length)%buttons.length,Home:0,End:buttons.length-1}[evt.key]
      if(destination!=null){evt.preventDefault();buttons[destination]?.focus({preventScroll:true})}
      return
    }
    if(evt.target.closest('input,textarea,select,dialog'))return
    if((evt.ctrlKey||evt.metaKey)&&evt.key.toLowerCase()==='z'){evt.preventDefault();undo(evt.shiftKey)}
    if(evt.key==='Escape'){s.v.selected=[];s.box=false;s.connectFrom='';capture();render()}
    const shifts={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}
    const focused=evt.target.closest('[data-card]')
    if(focused && evt.target.matches('[data-nc="open-title"]') && evt.key===' '){evt.preventDefault();toggleSelection(focused.dataset.card,evt.shiftKey||evt.ctrlKey||evt.metaKey||s.box);return}
    if(focused && evt.target.matches('[data-nc="open-title"]') && shifts[evt.key]){
      evt.preventDefault()
      const ids=selected(focused.dataset.card)?s.v.selected:[focused.dataset.card]
      const [dx,dy]=shifts[evt.key],step=evt.shiftKey?24:4
      const moves=ids.map(node).filter(n=>n&&!loc(n).locked).map(n=>updateLayout(n.id,{x:loc(n).x+dx*step,y:loc(n).y+dy*step}))
      if(moves.length && commit(moves)){keepAnchor=true;capture();render()}
    }
  })
  on(root,'pointerdown',evt=>{
    if(evt.button!==0 || evt.isPrimary===false)return
    skipPointerClick=false
    const view=evt.target.closest('.nc-viewport');if(!view||pointer)return
    const el=evt.target.closest('[data-card]'),hit=evt.target.closest('[data-nc]')
    if(hit&&hit.dataset.nc!=='open-title')return
    const rect=view.getBoundingClientRect(),x=evt.clientX-rect.left+view.scrollLeft,y=evt.clientY-rect.top+view.scrollTop
    if(!el && evt.pointerType==='touch'&&!s.box)return
    const id=el?.dataset.card||''
    const dragIds=id?(selected(id)?[...s.v.selected]:[id]):[]
    const locked=id&&loc(node(id)).locked
    const positions=locked?[]:dragIds.map(key=>{const n=node(key);return n&&!loc(n).locked?{id:key,x:loc(n).x,y:loc(n).y}:null}).filter(Boolean)
    const target=hit||evt.target.closest('.nc-grip')||el||view
    const mode=locked?'locked':id?'card':s.box||evt.shiftKey?'box':'pan'
    pointer={view,target,x,y,clientX:evt.clientX,clientY:evt.clientY,scrollX:view.scrollLeft,scrollY:view.scrollTop,mode,positions,id,pid:evt.pointerId,moved:false,add:evt.shiftKey||evt.ctrlKey||evt.metaKey,old:[...s.v.selected]}
    if(mode==='card'){
      pointer.minWidth=view.scrollWidth/s.v.zoom
      pointer.minHeight=view.scrollHeight/s.v.zoom
    }
    root.dataset.ncGesture=mode
    // Keep receiving the release even if the first movement leaves the canvas.
    // Capture the title itself so an ordinary tap still activates its button.
    evt.preventDefault()
    if(hit && evt.pointerType==='mouse')hit.focus({preventScroll:true})
    try{target.setPointerCapture(evt.pointerId)}catch{/* Synthetic events have no active pointer. */}
  })
  function cardDelta(p,evt){
    const rect=p.view.getBoundingClientRect()
    return {x:(evt.clientX-rect.left+p.view.scrollLeft-p.x)/s.v.zoom,y:(evt.clientY-rect.top+p.view.scrollTop-p.y)/s.v.zoom}
  }
  function beginDrag(p){
    p.moved=true
    if(p.mode!=='card')return
    p.view.classList.add('nc-dragging-cards')
    cancelAnimationFrame(frame);frame=0
    p.preview=prepareWireDrag(q('.nc-wires'),q('.nc-wire-labels'),routes,new Set(p.positions.map(n=>n.id)))
    for(const item of p.positions){
      const el=elements.get(item.id)
      item.width=el.offsetWidth;item.height=el.offsetHeight;el.classList.add('nc-dragging')
    }
    if(!selected(p.id))s.v.selected=[p.id]
    paintSelection()
  }
  on(window,'pointermove',evt=>{
    if(!pointer||evt.pointerId!==pointer.pid)return
    if(!evt.buttons){cancelGesture();return}
    const p=pointer,dx=evt.clientX-p.clientX,dy=evt.clientY-p.clientY
    if(!p.moved&&Math.hypot(dx,dy)<5)return
    if(!p.moved)beginDrag(p)
    if(p.mode==='locked')return
    evt.preventDefault()
    if(p.mode==='card'){
      const delta=cardDelta(p,evt)
      p.delta=delta
      for(const item of p.positions){
        const left=item.x+offset.x+delta.x,top=item.y+offset.y+delta.y,el=elements.get(item.id)
        el.style.left=left+'px';el.style.top=top+'px'
        if(left+item.width>p.minWidth){p.minWidth=left+item.width+32;p.resize=true}
        if(top+item.height>p.minHeight){p.minHeight=top+item.height+32;p.resize=true}
      }
      if(!frame)frame=requestAnimationFrame(()=>{
        frame=0
        if(pointer!==p)return
        p.preview(p.delta)
        if(p.resize){p.resize=false;sizePlane(p.view)}
      })
    }else if(p.mode==='pan'){p.view.scrollLeft=p.scrollX-dx;p.view.scrollTop=p.scrollY-dy}
    else{
      const left=Math.min(p.x,p.x+dx),top=Math.min(p.y,p.y+dy),width=Math.abs(dx),height=Math.abs(dy)
      let box=q('.nc-lasso');if(!box){box=document.createElement('div');box.className='nc-lasso';p.view.append(box)}
      Object.assign(box.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px'})
      const ids=visibleNodes().filter(n=>{const p=pointFor(n),z=s.v.zoom;return p&&(p.x+p.w)*z>=left&&p.x*z<=left+width&&(p.y+p.h)*z>=top&&p.y*z<=top+height}).map(n=>n.id)
      s.v.selected=Array.from(new Set([...(p.add?p.old:[]),...ids]));paintSelection()
    }
  })
  function releaseGesture(p){
    pointer=null
    delete root.dataset.ncGesture
    p.view.classList.remove('nc-dragging-cards')
    for(const item of p.positions)elements.get(item.id)?.classList.remove('nc-dragging')
    if(p.target.hasPointerCapture?.(p.pid))p.target.releasePointerCapture(p.pid)
    q('.nc-lasso')?.remove()
  }
  function cancelGesture(redraw=true){
    const p=pointer
    if(!p)return
    releaseGesture(p)
    if(!p.moved)return
    if(p.mode!=='pan')s.v.selected=p.old
    if(!redraw)return
    for(const item of p.positions){
      const card=elements.get(item.id)
      if(card){card.style.left=item.x+offset.x+'px';card.style.top=item.y+offset.y+'px'}
    }
    paintSelection();drawWires()
  }
  function endDrag(evt){
    const p=pointer;if(!p||evt.pointerId!==p.pid)return
    if(!p.moved && Math.hypot(evt.clientX-p.clientX,evt.clientY-p.clientY)>=5)beginDrag(p)
    const delta=p.mode==='card'?cardDelta(p,evt):null
    releaseGesture(p)
    if(!p.moved)return
    skipPointerClick=true
    if(p.mode==='locked')return
    if(p.mode==='card'){
      const moved=commit(p.positions.map(n=>updateLayout(n.id,{x:Math.round(n.x+delta.x),y:Math.round(n.y+delta.y)})))
      capture()
      const nextOffset=layoutOffset(allSiblings(),s.v.side)
      if(moved && nextOffset.x+s.v.insetX===offset.x && nextOffset.y+s.v.insetY===offset.y) {
        for(const item of p.positions) {
          const pos=loc(node(item.id)),card=elements.get(item.id)
          card.style.left=pos.x+offset.x+'px';card.style.top=pos.y+offset.y+'px'
        }
        const footer=q('.nc-status')
        if(s.undo.length && !footer.querySelector('[data-nc=undo]')) footer.firstElementChild.insertAdjacentHTML('afterend',iconButton('undo','撤销画布修改','undo'))
        if(!s.redo.length) footer.querySelector('[data-nc=redo]')?.remove()
        cancelAnimationFrame(frame);frame=0
        drawWires()
        return
      }
      keepAnchor=true
    }
    capture();render()
  }
  on(window,'pointerup',endDrag)
  on(window,'pointercancel',evt=>{if(evt.pointerId===pointer?.pid)cancelGesture()})
  // Some browsers release their native button capture on the first title
  // movement. Window listeners still own the gesture while the pointer is down.
  on(window,'pointerout',evt=>{
    if(pointer && evt.pointerId===pointer.pid && !evt.relatedTarget && !pointer.target.hasPointerCapture?.(evt.pointerId))cancelGesture()
  })
  on(window,'blur',()=>cancelGesture())
  on(document,'visibilitychange',()=>{if(document.hidden)cancelGesture()})
  on(window,'pagehide',()=>{if(root.isConnected){cancelGesture(false);capture();rememberView()}})
  on(root,'wheel',evt=>{if((evt.ctrlKey||evt.metaKey)&&evt.target.closest('.nc-viewport')){evt.preventDefault();if(!pointer)zoom(s.v.zoom*(evt.deltaY>0?.9:1.1))}},{passive:false})
  s.focusItem=(id,sideNodeId)=>{
    const e=edge(id)
    if(e && e.kind==='module'){closeDialog();portal(id,e.to===sideNodeId?'to':'from');return true}
    if(e){closeDialog();locate(e.from);startDialog('edge',e.id);return true}
    if(node(id)){closeDialog();locate(id);return true}
    return false
  }
  s.enterCard=id=>{if(!node(id))return false;closeDialog();openNode(id);return true}
  let frame=0
  function scheduleWires(){if(!frame && !(pointer?.moved&&pointer.mode==='card'))frame=requestAnimationFrame(()=>{frame=0;if(root.isConnected&&!life.signal.aborted)drawWires()})}
  const initial=options.initialCard && node(options.initialCard)
  if((initial && s.v.parent!==initial.id) || (options.initialCard==='' && (s.v.parent||s.v.space))){
    s.v={...freshView(),parent:initial?.id||'',space:initial?.spaceId||''}
    s.back=[];s.dialog=null;s.connectFrom='';s.box=false
  }
  render()
  const observer=new ResizeObserver(()=>{
    if(!root.isConnected){life.abort();return}
    const next=root.clientWidth<=640
    if(next!==compact){capture();compact=next;render()}else scheduleWires()
  })
  observer.observe(root)
  life.signal.addEventListener('abort',()=>{cancelGesture(false);observer.disconnect();cancelAnimationFrame(frame)},{once:true})
}

export function focusCanvasItem(bookId,id,sideNodeId='') { return sessions.get(bookId)?.focusItem?.(id,sideNodeId) || false }
export function enterCanvasCard(bookId,id) {return sessions.get(bookId)?.enterCard?.(id) || false}
export function getCanvasSelection(bookId){return [...(sessions.get(bookId)?.v.selected||[])]}
