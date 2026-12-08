import { applyCanvas, canvasEntrances, canvasOccurrenceScope, canvasRemovalImpact, canvasSources, canvasSearchMatcher, canvasEdgeSearchMatcher, normalizeCanvas, occurrenceLabels } from './site/canvas-model.js'
import { createCanvasSnapshot, diffCanvasSnapshot, restoreCanvasSnapshot } from './site/canvas-history.js'
import { chronologyConflicts, filterCanvasRelations, reviewNarrative, setNarrativeException } from './site/canvas-review.js'
import { fragmentOrigins } from './site/canvas-text.js'
import {canvasSourceLinks,canvasItemSources} from './site/book-canvas-links.js'
import {storyBacklinks,storyEvidence} from './site/narrative-sources.js'
import { arcPassage, chapterEvidenceContexts, volumeArc } from './site/volume-arc.js'
import { activeRecordStage,chapterClock, chapterOrderMarks, effectiveRecord, timeline } from './site/books.js'
import { LibraryError } from './cloud-store.mjs'

const statusNames = { proposed: '待确认提案', plan: '剧情计划', confirmed: '作者已确认' }
const demand = (test, message) => { if (!test) throw new LibraryError(message) }
const indexById = rows => new Map(rows.map(item => [item.id, item]))

function page(rows, offset = 0, limit = 30) {
  const items = rows.slice(offset, offset + Math.min(limit, 80))
  return { offset, total: rows.length, items, nextOffset: offset + items.length < rows.length ? offset + items.length : null }
}

function nodeInfo({ id, title, kind, lane, parentId, spaceId, status, source, body, timing, missingPrerequisites, visualGroup, story }) {
  return { id, title, kind, lane, parentId, spaceId, status, source, timing, bodyLength: body.length,
    ...(story?{storyType:story.type}:{}),
    ...(visualGroup?{visualGroup}:{}), ...(missingPrerequisites?.length?{missingPrerequisites}:{}) }
}

function edgeInfo({ id, from, to, kind, label, direction, status, body, timing, entryTitles }) {
  return { id, from, to, kind, label, direction, status, timing, entryTitles, bodyLength: body.length }
}

function timingLabel(timing={},chapters,occurrence=timing.occurrence) {
  const planning = occurrence==='planned' || occurrence==='idea'
  const knowledge = { world:planning?'拟定的世界设定':'世界资料', character:(planning?'拟让人物知情':occurrence==='occurred'?'人物知情':'人物知识范围')+(timing.holder ? '（'+timing.holder+'）' : ''), reader:planning?'拟向读者揭示':occurrence==='occurred'?'读者获知':'读者信息范围' }
  const occurrenceText = occurrenceLabels[occurrence]
  return [occurrenceText && (timing.occurrence===occurrence ? occurrenceText : '所属范围 · '+occurrenceText),
    timing.chapterId && '生效章「'+(chapters.get(timing.chapterId)?.title || '已归档')+'」', knowledge[timing.knowledge],
    timing.storyOrder && '故事顺序 '+timing.storyOrder, timing.narrativeOrder && '叙述顺序 '+timing.narrativeOrder].filter(Boolean).join(' · ')
}

function nodePassage(node) {return [node.body,arcPassage(node)].filter(Boolean).join('\n')}

function edgePassage(edge, nodes) {
  const from = nodes.get(edge.from).title, to = nodes.get(edge.to).title
  const direction = { forward:'从左项至右项', reverse:'从右项至左项', both:'双向', none:'无方向' }[edge.direction]
  return [from+' · '+edge.label+' · '+to+'（'+direction+'）',edge.body,arcPassage(edge),
    edge.notes.from && from+'侧备注：'+edge.notes.from,edge.notes.to && to+'侧备注：'+edge.notes.to].filter(Boolean).join('\n')
}

function nearby(graph, start, args) {
  const nodes = indexById(graph.nodes)
  demand(nodes.has(start), '请选择已有的起点卡片。')
  demand(!args.target || nodes.has(args.target), '找不到终点卡片。')
  const links = new Map()
  function add(from, to, edge) {
    if (!links.has(from)) links.set(from, [])
    links.get(from).push({ edge, to })
  }
  for (const edge of graph.edges) {
    if ((args.kind && edge.kind !== args.kind) || (args.status && edge.status !== args.status)) continue
    const ignoreDirection = !args.followDirection || ['both', 'none'].includes(edge.direction)
    if (ignoreDirection || edge.direction === 'forward') add(edge.from, edge.to, edge)
    if (ignoreDirection || edge.direction === 'reverse') add(edge.to, edge.from, edge)
  }
  const found = new Map([[start,{ depth: 0 }]])
  const queue = [start]
  const results = []
  for (let i = 0; i < queue.length; i++) {
    const from = queue[i]
    if (from === args.target || found.get(from).depth >= (args.depth ?? 2)) continue
    for (const { to, edge } of links.get(from) || []) {
      if (found.has(to)) continue
      const depth = found.get(from).depth + 1
      found.set(to,{ parent: from, edge, depth })
      results.push({ depth, via: edgeInfo(edge), node: nodeInfo(nodes.get(to)) })
      queue.push(to)
    }
  }
  if (!args.target) return page(results, args.offset, args.limit)
  const path = []
  for (let at = args.target; found.get(at)?.parent; at = found.get(at).parent) {
    const step = found.get(at)
    path.push({ from: step.parent, to: at, edge: edgeInfo(step.edge) })
  }
  return { found: found.has(args.target), start, target: args.target, path: path.reverse() }
}

export function readCanvas(book, args) {
  const graph = normalizeCanvas(book.canvas)
  const { view = 'scope', id, selection = [], offset = 0, limit, query = '', lane, status, kind } = args
  const match = value => value.toLocaleLowerCase('zh-CN').includes(query.trim().toLocaleLowerCase('zh-CN'))
  if(view==='links'){
    demand(typeof id==='string'&&id.trim(),'请指定本书的资料、卡片或连线 ID。')
    const type=args.sourceType||'canvas'
    if(type==='canvas'){
      const item=graph.nodes.find(n=>n.id===id)||graph.edges.find(e=>e.id===id)
      demand(item,'本书中找不到这张卡片或连线。')
      const links=canvasItemSources(book,id).map(ref=>({relation:'material',ref}))
      for(const {ref,direct,ownerId,ownerTitle} of storyEvidence(book,id)){
        links.push({relation:direct?'directEvidence':'relatedEvidence',ownerId,ownerTitle,ref})
      }
      return {bookId:book.id,canvasId:id,...page(links,offset,limit)}
    }
    const ref={type,id,...(args.chapterId?{chapterId:args.chapterId}:{}),...(args.sourceField?{field:args.sourceField}:{})}
    const links=canvasSourceLinks(book,ref).map(item=>({relation:'canvas',...item}))
    for(const n of storyBacklinks(book,ref))links.push({relation:'storyEvidence',id:n.id,kind:n.story.type,label:n.title})
    return {bookId:book.id,source:ref,...page(links,offset,limit)}
  }
  if (view === 'volume_arc') {
    const entries=volumeArc(book,args)
    return {bookId:book.id,...page(entries,offset,limit)}
  }
  if (view === 'review') {
    try {return page(reviewNarrative(book,{mode:args.reviewMode,chapterId:args.chapterId,nodeId:id}),offset,limit)}
    catch (cause) { throw new LibraryError(cause.message || '无法审查所选范围。') }
  }
  if (view === 'history') return page((book.canvasHistory || []).map(({id,title,at,canvas,writing}) => ({id,title,at,scope:writing?'work':'canvas',nodeCount:canvas.nodes.length,edgeCount:canvas.edges.length})),offset,limit)
  if (view === 'diff') {
    demand(book.canvasHistory?.some(item => item.id === id),'找不到这个画布版本。')
    return {snapshotId:id,...diffCanvasSnapshot(book,id)}
  }
  if (view === 'sources') {
    const chapters = new Map(book.chapters.map(chapter=>[chapter.id,chapter]))
    const sources = canvasSources(book,true).filter(item => (!args.sourceType||item.type===args.sourceType) && (!lane||item.lane===lane) &&
      (match([item.id,item.title,item.kind,item.aliases,item.tags,item.body,item.role,item.voice,item.relationships].filter(Boolean).join(' ')) ||
        (item.type==='chapters' && match(chapters.get(item.id)?.manuscript || ''))))
    return page(sources.map(({ body, ...meta }) => meta), offset, limit)
  }
  if (view === 'related' || view === 'path') {
    demand(view !== 'path' || args.target, '请提供终点卡片 target。')
    return nearby({...graph,edges:filterCanvasRelations(book,graph,args)}, id, args)
  }
  const nodes = indexById(graph.nodes)
  const edges = indexById(graph.edges)
  if (view === 'impact') {
    demand(nodes.has(id) || edges.has(id),'找不到待检查的卡片或连线。')
    return canvasRemovalImpact(graph,nodes.has(id) ? 'node' : 'edge',id)
  }
  if (view === 'item') {
    const item = nodes.get(id) || edges.get(id)
    demand(item, '找不到指定的卡片或连线。')
    const textLimit = Math.min(args.textLimit ?? 12000,20000)
    const field = args.field || 'body'
    demand(['body','writing'].includes(field) || edges.has(id), '局部备注仅适用于关联。')
    const full = field === 'writing' ? nodes.has(id) ? nodePassage(item) : edgePassage(item,nodes) : field === 'body' ? item.body : item.notes[field]
    const textOffset = args.textOffset ?? 0
    const body = full.slice(textOffset,textOffset + textLimit)
    const summary = nodes.has(id) ? nodeInfo(item) : edgeInfo(item)
    const origin = nodes.has(id) && fragmentOrigins(book).get(id)
    if (origin) summary.origin = origin
    const entrances = nodes.has(id) ? canvasEntrances(graph,id) : []
    const effectiveOccurrence=canvasOccurrenceScope(graph).get(id)
    return { ...summary, ...(item.arc?{arc:item.arc}:{}), effectiveOccurrence, timingLabel:timingLabel(item.timing,indexById(book.chapters),effectiveOccurrence), field, text: body, length: full.length, nextTextOffset: textOffset + body.length < full.length ? textOffset + body.length : null,
      ...(nodes.has(id) ? { x:item.x, y:item.y, collapsed:item.collapsed, layouts:item.layouts, entrances:page(entrances,offset,limit) } : { notesLength:{from:item.notes.from.length,to:item.notes.to.length} }) }
  }
  if (view === 'selection') {
    demand(selection.length > 0, '请提供选区内的卡片或连线 ID。')
    const selected = new Set(selection)
    return { nodes:graph.nodes.filter(n => selected.has(n.id)).map(nodeInfo),
      edges:graph.edges.filter(e => selected.has(e.id) || (selected.has(e.from) && selected.has(e.to))).map(edgeInfo),
      missing:selection.filter(key => !nodes.has(key) && !edges.has(key)) }
  }
  const search = view === 'search'
  demand(search || view === 'scope','请选择有效的画布读取方式。')
  if (args.spaceId) demand(edges.get(args.spaceId)?.kind === 'module','找不到指定关联子画布。')
  if (args.parentId) demand(nodes.has(args.parentId),'找不到指定父卡片。')
  const scopeNodes = graph.nodes.filter(n => search || (n.parentId === (args.parentId || '') && n.spaceId === (args.spaceId || nodes.get(args.parentId)?.spaceId || '')))
  const inScope = new Set(scopeNodes.map(n => n.id))
  const matchesNode=canvasSearchMatcher(book,query)
  const matchesEdge=canvasEdgeSearchMatcher(book,query)
  const rows = scopeNodes.filter(n => (!lane || n.lane === lane) && (!status || n.status === status) && (!kind || n.kind === kind) && matchesNode(n)).map(nodeInfo)
  rows.push(...graph.edges.filter(e => (search || (inScope.has(e.from) && inScope.has(e.to))) && (!status || e.status === status) && (!kind || e.kind === kind) && (!lane || nodes.get(e.from)?.lane === lane || nodes.get(e.to)?.lane === lane) && matchesEdge(e)).map(edgeInfo))
  return { bookId:book.id, nodeCount:graph.nodes.length, edgeCount:graph.edges.length, ...page(rows,offset,limit) }
}

export function editCanvas(book, args) {
  demand(args.operations?.length, '请提供至少一个画布操作。')
  const apply = args.mode === 'apply'
  if (apply) demand(args.ifRevision, '保存前请先读取书籍版本，再提交 ifRevision。')
  const target = apply ? book : { ...book, canvas:structuredClone(book.canvas) }
  try {
    const before = normalizeCanvas(book.canvas)
    const inputs = args.operations.map(operation => {
      const {clearSource,...input} = operation
      if (clearSource) {
        demand(input.op === 'upsert_node' && !input.source,'清除资料引用时请仅指定卡片 ID。')
        input.source = null
      }
      if (args.intent === 'author_edit') return input
      demand(input.op.startsWith('upsert_'),'移除卡片或连线需作者明确指令，并传 intent=author_edit。')
      const existing = input.id && [...before.nodes,...before.edges].find(item => item.id === input.id)
      demand(!existing || existing.status === 'proposed','现有正式内容需作者明确指令才能修改。可以将提议另建为待确认卡片。')
      return {...input,status:'proposed'}
    })
    const { canvas, ids } = applyCanvas(target,inputs)
    const operations = args.operations.map(({ op },index) => {
      const id = ids[index]
      const isEdge = op.endsWith('_edge')
      const previous = (isEdge ? before.edges : before.nodes).find(item => item.id === id)
      const current = (isEdge ? canvas.edges : canvas.nodes).find(item => item.id === id)
      const changed = current && previous ? [...new Set([...Object.keys(previous),...Object.keys(current)])].filter(key => JSON.stringify(previous[key]) !== JSON.stringify(current[key])) : []
      const impact=op==='remove_node'&&previous?canvasRemovalImpact(before,'node',id):null
      return { op, id, change:current ? previous ? changed.length ? 'updated' : 'unchanged' : 'created' : 'removed', changed,
        ...(impact?.dependentIds?.length?{dependentIds:impact.dependentIds}:{}) }
    })
    return { bookId:book.id, saved:apply, operations, nodeCount:canvas.nodes.length, edgeCount:canvas.edges.length }
  } catch (cause) { throw new LibraryError(cause.message || '画布操作无效。') }
}

export function manageCanvasVersion(book,args,checkShelf) {
  demand(args.ifRevision,'请先读回画布版本，提交最新的 ifRevision。')
  try {
    if (args.action === 'snapshot') {
      const {id,title,at} = createCanvasSnapshot(book,args.title,checkShelf)
      return {bookId:book.id,id,title,at}
    }
    const {changed,backupId} = restoreCanvasSnapshot(book,args.id,checkShelf)
    return {bookId:book.id,restored:changed,id:args.id,backupId}
  } catch (cause) { throw new LibraryError(cause.message || '画布版本操作无效。') }
}

export function setReviewException(book,args) {
  try {
    const findings=reviewNarrative(book,{mode:args.reviewMode,chapterId:args.chapterId,nodeId:args.id})
    demand(findings.some(row=>row.key===args.key),'这项审查结果已变化，请重新读取当前范围。')
    setNarrativeException(book,args.key,args.reason)
    return {bookId:book.id,key:args.key,excepted:Boolean(args.reason.trim())}
  } catch (cause) {throw new LibraryError(cause.message || '无法记录例外。')}
}

// Only the chapter's own subtree, its direct links, and explicitly selected
// nodes may contribute to writing. A link to a recurring character must never
// pull in every chapter attached to that character.
export function canvasWritingPlan(book, chapter, selection = [], selectedPlots=new Set()) {
  const graph = normalizeCanvas(book.canvas)
  if (!graph.nodes.length) return { rows:[], sourceIds:[], fragments:[], materials:[], chronologyWarnings:[],scopedPlots:[] }
  const nodes = indexById(graph.nodes)
  const edges = indexById(graph.edges)
  const chapters = indexById(book.chapters)
  const occurrence=canvasOccurrenceScope(graph)
  const order = timeline(book)
  const records = Object.fromEntries(Object.entries(book.records).map(([type,rows]) => [type,indexById(rows)]))
  const muted = chapter?.muted || {}
  const children = new Map(), incident = new Map(), excluded = new Set(), pastChapters = new Set()
  const outline = new Set(chapter ? (book.canvasTextLinks?.exports||[]).filter(row=>row.type==='chapters' && row.recordId===chapter.id).flatMap(row=>row.nodeIds) : [])
  const conflicts=chronologyConflicts(book,graph,occurrence)
  for(const conflict of conflicts) excluded.add(conflict.dependentId)
  const datedEvents=new Map(), marks=chapterOrderMarks(book,datedEvents)
  const scenes=[...datedEvents].filter(([id,time])=>time.chapterId===chapter?.id && !excluded.has(id) && book.modules.plots &&
    (!nodes.get(id).source || (records.plots.get(nodes.get(id).source.id)?.enabled && !muted.plots?.includes(nodes.get(id).source.id))))
  const single=selection.length===1 && scenes.find(([id])=>id===selection[0])?.[1]
  const compare=chapterClock(book,order,marks,single)
  const sceneBounds={chapterId:chapter?.id}
  for(const axis of ['storyOrder','narrativeOrder']) sceneBounds[axis]=marks.get(chapter?.id)?.[axis]?.[0]
  for(const [,time] of scenes) for(const axis of ['storyOrder','narrativeOrder']) {
    if(time[axis]) sceneBounds[axis]=Math.max(sceneBounds[axis]||0,time[axis])
  }
  const withinChapter=chapterClock(book,order,marks,single || sceneBounds)
  let ownership
  function timeFor(item) {
    const timing=datedEvents.get(item.id) || item.timing || {}
    if(timing.chapterId) return timing
    ownership??=chapterEvidenceContexts(book,graph)
    const ctx=ownership.get(item.id)
    return !ctx.ambiguousChapter && ctx.chapters.size===1 ? {...timing,chapterId:[...ctx.chapters][0]} : timing
  }
  function inTime(item) {
    if(!item.timing || (!item.timing.chapterId && !chapter)) return true
    const timing=timeFor(item)
    return (timing.chapterId===chapter?.id ? withinChapter : compare)(timing,chapter?.id)<=0
  }
  const chronologyWarnings=conflicts.filter(row=>row.chapterId===chapter?.id || outline.has(row.dependentId) || selection.includes(row.dependentId) || selection.includes(row.edgeId))
    .map(({edgeId,dependentId,chapterId,message})=>({edgeId,dependentId,chapterId,message}))
  function index(map,key,value) {
    if (!key) return
    if (!map.has(key)) map.set(key,[])
    map.get(key).push(value)
  }
  const scopedPlots=new Set()
  for (const node of graph.nodes) {
    index(children,node.parentId,node.id); index(children,node.spaceId,node.id)
    const source = node.source
    const module = source?.type === 'world_sources' ? 'world' : source?.type
    if(source?.type==='plots' && records.plots.get(source.id)?.kind==='event' && (timeFor(node).chapterId || excluded.has(node.id))) scopedPlots.add(source.id)
    // Author-only facts, hooks and cognition have a separate per-actor disclosure path.
    let ok = !node.story && (module === 'chapters' || inTime(node)) && node.status !== 'proposed' && occurrence.get(node.id)!=='discarded' && (!module || module === 'chapters' || book.modules[module] !== false)
    if (source?.type === 'chapters' && source.id !== chapter?.id) {
      if (chapters.has(source.id)) pastChapters.add(node.id)
      else ok=false
    }
    if (node.lane === 'world' && !source) ok &&= book.modules.world
    if (node.lane === 'plot' && !source) ok &&= book.modules.plots
    if (source && !['chapters','world_sources'].includes(source.type)) {
      ok &&= records[module]?.get(source.id)?.enabled && !muted[module]?.includes(source.id)
      if(source.chapterId)ok &&= activeRecordStage(book,module,source.id,chapter,compare)?.chapterId===source.chapterId
    }
    if (!ok) excluded.add(node.id)
  }
  for (const edge of graph.edges) {
    index(incident,edge.from,edge.id); index(incident,edge.to,edge.id)
    if (!inTime(edge) || edge.status === 'proposed' || occurrence.get(edge.id)==='discarded') excluded.add(edge.id)
  }
  function descendOwners(set) {
    for (const key of set) {
      for (const child of children.get(key) || []) set.add(child)
      for (const edge of incident.get(key) || []) set.add(edge)
    }
  }
  // Future/disabled owners always exclude their descendents. Older chapters
  // remain available only for their explicitly dated, confirmed states below.
  descendOwners(excluded); descendOwners(pastChapters)
  const localAllowed = id => !excluded.has(id) && !pastChapters.has(id)
  const active = new Set(), linked = new Set(), activeEdges = new Set()
  const selected = new Set(selection)
  const local = new Set([...selected].filter(key => localAllowed(key) && (nodes.has(key) || edges.has(key))))
  for(const [id] of scenes) if(localAllowed(id)) local.add(id)
  for(const node of graph.nodes) if(node.source?.type==='plots' && scopedPlots.has(node.source.id) &&
    selectedPlots.has(node.source.id) && timeFor(node).chapterId===chapter?.id && localAllowed(node.id)) local.add(node.id)
  for (const id of outline) if (localAllowed(id) && (nodes.has(id)||edges.has(id))) local.add(id)
  for (const node of graph.nodes) if (chapter && node.source?.type === 'chapters' && node.source.id === chapter.id && localAllowed(node.id)) local.add(node.id)
  for (const key of local) {
    if (nodes.has(key)) {
      active.add(key)
      for (const edge of incident.get(key) || []) if (localAllowed(edge)) local.add(edge)
    } else {
      const edge = edges.get(key)
      activeEdges.add(key); linked.add(edge.from); linked.add(edge.to)
    }
    for (const child of children.get(key) || []) if (localAllowed(child)) local.add(child)
  }
  const owners = new Set([...active,...linked].filter(id => nodes.get(id)?.lane === 'world'))
  const ownerNames = new Set(), titleOwners = new Map()
  for (const node of graph.nodes) if (node.lane === 'world') {
    const identity = node.source ? node.source.type+'/'+node.source.id : node.id
    for (const name of new Set([node.title,node.source?.type === 'characters' && records.characters.get(node.source.id)?.title].filter(Boolean))) {
      if (!titleOwners.has(name)) titleOwners.set(name,new Set())
      titleOwners.get(name).add(identity)
    }
  }
  for (const id of owners) {
    const node = nodes.get(id)
    ownerNames.add(id)
    if (titleOwners.get(node.title)?.size===1) ownerNames.add(node.title)
    if (node.source?.type === 'characters') {
      ownerNames.add(node.source.id)
      const original=records.characters.get(node.source.id)?.title
      if (titleOwners.get(original)?.size===1) ownerNames.add(original)
    }
  }
  descendOwners(owners)
  const historical = new Set()
  for (const item of [...graph.nodes,...graph.edges]) {
    const scopedPlot=item.source?.type==='plots' && scopedPlots.has(item.source.id) && selectedPlots.has(item.source.id)
    const time=scopedPlot?timeFor(item):item.timing
    if (!time?.chapterId || time.chapterId === chapter?.id || item.status !== 'confirmed' || occurrence.get(item.id)!=='occurred' || excluded.has(item.id) || compare(time,chapter?.id) > 0) continue
    if (scopedPlot || selected.has(item.id) || outline.has(item.id) || owners.has(item.id) || (time.knowledge === 'character' && time.holder && ownerNames.has(time.holder))) {
      historical.add(item.id)
    }
  }
  const rows = []
  const sourceIds = new Set()
  const origins = fragmentOrigins(book,true)
  const fragments = []
  const materials = new Map()
  // Notes, children and shared lines inherit the latest local scene at which
  // their owners exist. Each axis is independent in a flashback.
  const sceneTimes=new Map()
  for(const axis of ['storyOrder','narrativeOrder']) {
    const visited=new Set()
    for(const [id,time] of scenes.filter(([id,time])=>localAllowed(id) && time[axis]).sort((a,b)=>b[1][axis]-a[1][axis])) {
      if(visited.has(id)) continue
      const queue=[id]
      visited.add(id)
      for(let at=0;at<queue.length;at++) {
        const key=queue[at]
        if(!sceneTimes.has(key)) sceneTimes.set(key,{chapterId:chapter.id})
        sceneTimes.get(key)[axis]=time[axis]
        for(const child of [...(children.get(key)||[]),...(incident.get(key)||[])]) if(!visited.has(child) && localAllowed(child)) {
          visited.add(child); queue.push(child)
        }
      }
    }
  }
  function add(item, title, body, reason) {
    if (!body.trim()) return
    const sceneTime=sceneTimes.get(item.id)
    const timing={...item.timing}
    if(sceneTime && (!timing.chapterId || timing.chapterId===sceneTime.chapterId)) {
      timing.chapterId=sceneTime.chapterId
      for(const axis of ['storyOrder','narrativeOrder']) if(sceneTime[axis]) timing[axis]=Math.max(timing[axis]||0,sceneTime[axis])
    }
    const phase = timingLabel(timing,chapters,occurrence.get(item.id))
    const source=origins.get(item.id)
    const origin=source && {source:source.source,start:source.start,end:source.end,...(source.field?{field:source.field}:{})}
    rows.push({ id:'canvas:'+item.id, itemId:item.id, title, raw:body, reason:[reason,statusNames[item.status],phase].filter(Boolean).join(' · '), status:item.status, timingLabel:phase,
      ...(sceneTime ? {sceneOrder:timing.narrativeOrder??timing.storyOrder} : {}), ...(origin?{origin}:{}) })
  }
  for (const node of graph.nodes) {
    if (!active.has(node.id) && !linked.has(node.id) && !historical.has(node.id)) continue
    const origin = origins.get(node.id)
    if (origin?.source.type === 'world_sources' && book.modules.world) fragments.push(origin)
    if (node.source?.type === 'world_sources') sourceIds.add(node.source.id)
    else if (node.source && node.source.type !== 'chapters') {
      const { type,id } = node.source
      const record = book.records[type].find(item => item.id === id)
      const effective = effectiveRecord(book,type,record,chapter,order,compare)
      const phase=type==='plots' && scopedPlots.has(id) ? timingLabel({...timeFor(node),...sceneTimes.get(node.id)},chapters,occurrence.get(node.id)) : ''
      materials.set(type+':'+id,{id:'canvas-source:'+type+':'+id,itemId:id,title:effective.title,raw:effective.body,
        status:'confirmed',sourceModule:type,reason:['画布引用的书内资料',phase,effective.stageChapter && '生效于「'+effective.stageChapter+'」'].filter(Boolean).join(' · '),stageChapter:effective.stageChapter})
    }
    add(node, node.title, nodePassage(node), historical.has(node.id) ? '本章对象已生效的阶段记录' : selected.has(node.id) ? '作者选区中的卡片' : outline.has(node.id) ? '本章章纲的画布取材' : linked.has(node.id) ? '本章直接关联的卡片' : '本章画布中的卡片')
  }
  for (const edge of graph.edges) if (activeEdges.has(edge.id) || historical.has(edge.id)) {
    const from = nodes.get(edge.from), to = nodes.get(edge.to)
    const title = from.title+' · '+edge.label+' · '+to.title
    add(edge, title, edgePassage(edge,nodes), historical.has(edge.id) ? '本章对象已生效的关联记录' : outline.has(edge.id) ? '本章章纲的画布取材' : '本章关联'+(edge.kind === 'module' ? '子画布' : '线'))
  }
  rows.sort((a,b) => (a.sceneOrder??Infinity)-(b.sceneOrder??Infinity) || Number(selected.has(b.itemId)) - Number(selected.has(a.itemId)))
  return { rows, sourceIds:[...sourceIds], fragments, materials:[...materials.values()], chronologyWarnings,scopedPlots:[...scopedPlots] }
}

export function composeCanvas(rows, budget) {
  if (!rows.length) return { text:'', loaded:[] }
  const blocks = ['## 作者选用的画布资料\n仅将标为「剧情已发生」的事件用于既有知识。逐场写作：人物自标注的故事顺序起才能使用该信息；读者自标注的叙述顺序起才可得知。后场事件与线索不得提前写入前场。构思与计划用于安排后续剧情。']
  budget = Math.max(0,budget-blocks[0].length)
  const loaded = rows.map(row => {
    const title = '### '+row.title+' ['+row.itemId+'] · '+(row.sourceModule ? row.reason : [statusNames[row.status],row.timingLabel].filter(Boolean).join(' · '))
    let take = Math.min(row.raw.length,Math.max(0,budget - title.length - 140))
    if (take < row.raw.length && /[\uD800-\uDBFF]/u.test(row.raw[take-1] || '')) take--
    const content = title+'\n'+row.raw.slice(0,take)
    if (take) { blocks.push(content); budget -= content.length + 2 }
    return { id:row.itemId, ...(row.sourceModule ? {sourceModule:row.sourceModule} : {}), ...(row.origin?{origin:row.origin}:{}), length:row.raw.length, includedLength:take, nextTextOffset:take < row.raw.length ? take : null }
  })
  return { text:blocks.join('\n\n'), loaded }
}
