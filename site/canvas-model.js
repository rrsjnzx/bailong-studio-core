import {validateStoryRecord,validateStoryRole} from './narrative-contract.js'
import {searchStoryRecords} from './narrative-sources.js'
const lanes = ['plot', 'world']
const statuses = ['plan', 'proposed', 'confirmed']
const directions = ['none', 'forward', 'reverse', 'both']
export const occurrenceLabels = { idea:'构思中', planned:'计划中，尚未发生', occurred:'剧情已发生', discarded:'已废弃' }
export function prerequisiteEnds(edge) {
  if(edge.kind!=='line' || !['forward','reverse'].includes(edge.direction)) return null
  const label=edge.label.trim()
  if(/(?:不|无须|无需)(?:再)?(?:依赖|依据|需要)/u.test(label)) return null
  const pointsBack=/依赖|依据|基于|取决于|以.+为前提/u.test(label)
  if(!pointsBack && !/先于|早于|导致|引发|据此行动|使其得以|据此得知|前置|先决条件|先决事件|前提条件|因果/u.test(label)) return null
  const reverse=pointsBack!==(edge.direction==='reverse')
  return reverse ? [edge.to,edge.from] : [edge.from,edge.to]
}
const sourceTypes = ['chapters', 'plots', 'characters', 'skills', 'world', 'world_sources', 'world_topic', 'world_skill', 'world_proposal']
const plotTitles = { story: '全书大纲', volume: '分卷大纲', event: '事件' }

function ensure(condition, message) {
  if (!condition) throw new Error(message)
}

function object(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function text(value, fallback = '', limit = 180000) {
  if (value === undefined) return fallback
  ensure(typeof value === 'string' && value.length <= limit, '画布文字格式或长度有误。')
  return value
}

function identifier(value) {
  ensure(typeof value === 'string' && value.trim() && value.length <= 220 && !/[\x00-\x1F]/u.test(value), '画布对象编号无效。')
  return value
}

function choice(value, choices, fallback) {
  if (value === undefined) return fallback
  ensure(choices.includes(value), '画布类型、方向或状态无效。')
  return value
}

function coordinate(value, fallback = 0) {
  if (value === undefined) return fallback
  ensure(Number.isFinite(value) && Math.abs(value) <= 10000000, '画布坐标无效。')
  return value
}

function boolean(value, fallback = false) {
  if (value === undefined) return fallback
  ensure(typeof value === 'boolean', '折叠状态无效。')
  return value
}

function sourceRef(input) {
  if (input == null) return null
  ensure(object(input) && sourceTypes.includes(input.type), '不支持此资料来源。')
  const ref={type:input.type,id:identifier(input.id)}
  if(input.chapterId){
    ensure(['characters','world'].includes(input.type),'仅角色或世界条目可指定章节阶段。')
    ref.chapterId=identifier(input.chapterId)
  }
  return ref
}

function timingFields(input) {
  if (input == null) return {}
  ensure(object(input), '阶段与顺序格式无效。')
  const timing = {}
  if (input.chapterId) timing.chapterId = identifier(input.chapterId)
  for (const key of ['storyOrder','narrativeOrder']) {
    if (input[key] == null || input[key] === '') continue
    ensure(Number.isSafeInteger(input[key]) && input[key] > 0, '顺序必须是正整数。')
    timing[key] = input[key]
  }
  if (input.knowledge) timing.knowledge = choice(input.knowledge,['world','character','reader'])
  if (input.occurrence) timing.occurrence = choice(input.occurrence,Object.keys(occurrenceLabels))
  if (input.holder) timing.holder = text(input.holder,'',500).trim()
  return Object.keys(timing).length ? { timing } : {}
}

function sideLayouts(input = {}) {
  ensure(object(input), '关联画布的视图无效。')
  const layouts = {}
  for (const side of ['from', 'to']) {
    if (!Object.hasOwn(input, side)) continue
    const value = input[side]
    ensure(object(value), '关联画布的视图无效。')
    const layout = {}
    if (value.x !== undefined) layout.x = coordinate(value.x)
    if (value.y !== undefined) layout.y = coordinate(value.y)
    if (value.collapsed !== undefined) layout.collapsed = boolean(value.collapsed)
    if (value.locked !== undefined) layout.locked = boolean(value.locked)
    if (value.visualGroup !== undefined) layout.visualGroup = text(value.visualGroup, '', 100).trim()
    layouts[side] = layout
  }
  return layouts
}

function arcFields(value) {
  if (value == null) return {}
  ensure(object(value), '人物经历格式无效。')
  const arc = {}
  for (const field of ['action','motivation','stateChange']) {
    const part = text(value[field], '', 12000).trim()
    if (part) arc[field] = part
  }
  if (!Object.keys(arc).length) return {}
  if (value.actor) arc.actor = identifier(value.actor)
  return {arc}
}

function nodeRecord(input) {
  ensure(object(input), '卡片格式无效。')
  const title = text(input.title, '', 500).trim()
  ensure(title, '请填写卡片标题。')
  const missing=input.missingPrerequisites??[]
  ensure(Array.isArray(missing),'失效前提清单无效。')
  return {
    id: identifier(input.id), title, body: text(input.body),
    ...(input.displayTitle?{displayTitle:text(input.displayTitle,'',500).trim()}:{}),
    ...(input.story?{story:validateStoryRecord(input.story)}:{}),
    kind: text(input.kind, '卡片', 120).trim() || '卡片',
    ...(missing.length?{missingPrerequisites:missing.map(p=>({id:identifier(p.id),title:text(p.title,'',500)}))}:{}),
    lane: choice(input.lane, lanes, 'plot'), status: choice(input.status, statuses, 'plan'),
    parentId: text(input.parentId, '', 220), spaceId: text(input.spaceId, '', 220),
    x: coordinate(input.x), y: coordinate(input.y), collapsed: boolean(input.collapsed),
    ...(boolean(input.locked) ? {locked:true} : {}),
    ...(input.visualGroup ? {visualGroup:text(input.visualGroup, '', 100).trim()} : {}),
    layouts: sideLayouts(input.layouts), source: sourceRef(input.source), ...timingFields(input.timing), ...arcFields(input.arc),
  }
}

function edgeRecord(input) {
  ensure(object(input), '连线格式无效。')
  const kind = choice(input.kind, ['line','module'], 'line')
  const notes = input.notes === undefined ? {} : input.notes
  ensure(object(notes), '关联备注无效。')
  const titles = input.entryTitles ?? {}
  ensure(object(titles), '关联入口标题无效。')
  const entryTitles = {}
  for (const side of ['from','to']) {
    const value = text(titles[side], '', 500).trim()
    if (value) entryTitles[side] = value
  }
  ensure(kind === 'module' || !Object.keys(entryTitles).length, '可展开的模块关联才能设置入口标题。')
  return {
    id: identifier(input.id), from: identifier(input.from), to: identifier(input.to),
    ...(input.storyRole?{storyRole:validateStoryRole(input.storyRole)}:{}),
    kind, label: text(input.label, kind === 'module' ? '模块关联' : '关联', 500),
    body: text(input.body), direction: choice(input.direction, directions, kind === 'module' ? 'both' : 'forward'),
    status: choice(input.status, statuses, 'plan'), notes: { from: text(notes.from), to: text(notes.to) }, ...timingFields(input.timing),
    ...(Object.keys(entryTitles).length ? {entryTitles} : {}), ...arcFields(input.arc),
  }
}

// Ownership is independent of the links drawn on screen. A module owns its
// subcanvas, and only the endpoints and parent cards own that module or card.
function ownership(canvas) {
  const children = new Map()
  const parentsLeft = new Map()
  for (const item of [...canvas.nodes, ...canvas.edges]) {
    ensure(!parentsLeft.has(item.id), '卡片和连线的编号必须唯一。')
    children.set(item.id, [])
    parentsLeft.set(item.id, 0)
  }
  function add(parent, child) {
    ensure(children.has(parent), '关联的上级对象不存在。')
    children.get(parent).push(child)
    parentsLeft.set(child, parentsLeft.get(child) + 1)
  }
  const nodes = new Map(canvas.nodes.map(item => [item.id, item]))
  const modules = new Set(canvas.edges.filter(edge => edge.kind === 'module').map(edge => edge.id))
  for (const node of canvas.nodes) {
    if (node.spaceId) {
      ensure(modules.has(node.spaceId), '子画布所在的模块关联不存在。')
      add(node.spaceId, node.id)
    }
    if (node.parentId) {
      ensure(nodes.get(node.parentId)?.spaceId === node.spaceId, '父卡片必须存在于同一关联画布。')
      add(node.parentId, node.id)
    }
  }
  const modulePairs = new Set()
  for (const edge of canvas.edges) {
    ensure(edge.from !== edge.to && nodes.has(edge.from) && nodes.has(edge.to), '请选择两张不同且存在的卡片。')
    if (edge.kind === 'module') {
      const key = JSON.stringify([edge.from, edge.to].sort())
      ensure(!modulePairs.has(key), '这两张卡片已有共享的关联画布。')
      modulePairs.add(key)
    }
    add(edge.from, edge.id)
    add(edge.to, edge.id)
  }
  // Iterative validation keeps imported deep trees from overflowing the JS stack.
  const ready = Array.from(parentsLeft.keys()).filter(id => parentsLeft.get(id) === 0)
  for (let i = 0; i < ready.length; i++) {
    for (const child of children.get(ready[i])) {
      const remaining = parentsLeft.get(child) - 1
      parentsLeft.set(child, remaining)
      if (!remaining) ready.push(child)
    }
  }
  ensure(ready.length === parentsLeft.size, '此操作会让卡片或关联画布包含自身。')
  return children
}

// A planned or discarded enclosing scene also limits the facts inside its
// cards and module links. Keep the author's own field intact for editing.
export function canvasOccurrenceScope(canvas) {
  const items = [...canvas.nodes,...canvas.edges]
  const result = new Map(items.filter(item=>item.timing?.occurrence).map(item=>[item.id,item.timing.occurrence]))
  if (!items.some(item=>['idea','planned','discarded'].includes(item.timing?.occurrence))) return result
  const children=ownership(canvas)
  for (const occurrence of ['planned','idea','discarded']) {
    const branch=new Set(items.filter(item=>item.timing?.occurrence===occurrence).map(item=>item.id))
    for (const id of branch) {
      result.set(id,occurrence)
      for (const child of children.get(id)) branch.add(child)
    }
  }
  return result
}

export function unconfirmedCanvasItems(canvas) {
  const inactive=new Set([...canvas.nodes,...canvas.edges].filter(item=>item.status!=='confirmed').map(item=>item.id))
  if(inactive.size){
    const children=ownership(canvas)
    for(const id of inactive)for(const child of children.get(id))inactive.add(child)
  }
  return inactive
}

export function normalizeCanvas(raw) {
  if (raw == null) return { version: 1, nodes: [], edges: [] }
  ensure(raw.version === 1 && Array.isArray(raw.nodes) && Array.isArray(raw.edges), '画布版本或数据格式无效。')
  const canvas = { version: 1, nodes: raw.nodes.map(nodeRecord), edges: raw.edges.map(edgeRecord) }
  ownership(canvas)
  return canvas
}

export function canvasSources(book,includeStages=false) {
  const rows = (book.chapters || []).map(chapter => ({
    type: 'chapters', id: chapter.id, title: chapter.title, body: chapter.scene?.brief || '', kind: '章节', lane: 'plot',
  }))
  for (const type of ['plots', 'characters', 'world', 'skills']) {
    for (const entry of book.records?.[type] || []) {
      const kind = type === 'plots' ? plotTitles[entry.kind] || '剧情' :
        type === 'world' ? entry.category || '世界条目' : type === 'characters' ? '人物' : '写作 Skill'
      rows.push({ type, id: entry.id, title: entry.title, body: entry.body || '', kind, lane: type === 'plots' ? 'plot' : 'world',
        ...(entry.aliases?{aliases:entry.aliases}:{}),...(entry.tags?{tags:entry.tags}:{}),
        ...(entry.role?{role:entry.role}:{}),...(entry.voice?{voice:entry.voice}:{}),...(entry.relationships?{relationships:entry.relationships}:{}) })
    }
  }
  if(includeStages){
    const chapters=new Map((book.chapters||[]).map(c=>[c.id,c.title]))
    for(const type of ['characters','world']){
      const parents=new Map((book.records?.[type]||[]).map(r=>[r.id,r.title]))
      for(const stage of book.stages?.[type]||[]){
        if(!parents.has(stage.recordId)||!chapters.has(stage.chapterId))continue
        rows.push({type,id:stage.recordId,chapterId:stage.chapterId,title:parents.get(stage.recordId)+' · '+chapters.get(stage.chapterId),
          kind:type==='characters'?'角色阶段':'世界阶段',lane:'world',body:stage.body||'',role:stage.role,voice:stage.voice,relationships:stage.relationships})
      }
    }
  }
  return book.worldStudioSources ? [...rows,...book.worldStudioSources] : rows
}

export function canvasSearchMatcher(book,query,{includeStories=true}={}) {
  const needle=String(query || '').normalize('NFKC').trim().toLocaleLowerCase('zh-CN')
  if(!needle)return ()=>true
  const key=source=>JSON.stringify([source.type,source.id,source.chapterId||''])
  const sources=new Map(canvasSources(book,true).map(item=>[key(item),item]))
  const chapters=new Map((book.chapters||[]).map(chapter=>[chapter.id,chapter]))
  const storyIds=includeStories?new Set(searchStoryRecords(book,needle).map(n=>n.id)):null
  return node=>{
    if(node.story&&storyIds?.has(node.id))return true
    const source=node.source && sources.get(key(node.source))
    const fields=[node.id,node.title,node.kind,node.body,node.arc?.action,node.arc?.motivation,node.arc?.stateChange,
      node.source?.type==='chapters'&&chapters.get(node.source.id)?.manuscript,
      source?.title,source?.kind,source?.aliases,source?.tags,source?.body,source?.role,source?.voice,source?.relationships]
    return searchField([fields,node.story,node.source],needle)
  }
}

function searchField(value,needle){
  if(typeof value==='string')return value.normalize('NFKC').toLocaleLowerCase('zh-CN').includes(needle)
  return value!=null&&typeof value==='object'&&Object.values(value).some(v=>searchField(v,needle))
}

export function canvasEdgeSearchMatcher(book,query){
  const needle=String(query||'').normalize('NFKC').trim().toLocaleLowerCase('zh-CN')
  if(!needle)return ()=>true
  const nodes=new Map((book.canvas?.nodes||[]).map(n=>[n.id,n])),evidence=new Map()
  for(const task of book.worldRelations?.requests||[])for(const p of task.proposals||[]){
    if(p.status!=='accepted'||!p.edgeId)continue
    if(!evidence.has(p.edgeId))evidence.set(p.edgeId,[])
    evidence.get(p.edgeId).push(p.quote,task.title)
  }
  return e=>searchField([e.id,e.label,e.body,e.notes,e.entryTitles,e.storyRole,e.arc,e.from,e.to,nodes.get(e.from)?.title,nodes.get(e.to)?.title,evidence.get(e.id)],needle)
}

export function canvasEntrances(canvas, nodeId) {
  const entries = []
  for (const edge of canvas.edges) {
    if (edge.kind !== 'module') continue
    if (edge.from === nodeId) entries.push({ edgeId: edge.id, otherId: edge.to, side: 'from' })
    if (edge.to === nodeId) entries.push({ edgeId: edge.id, otherId: edge.from, side: 'to' })
  }
  return entries
}

export function canvasRemovalImpact(canvas, kind, id) {
  ensure(kind === 'node' || kind === 'edge', '请选择卡片或连线。')
  const candidates = kind === 'node' ? canvas.nodes : canvas.edges
  if (!candidates.some(item => item.id === id)) return { nodeIds: [], edgeIds: [] }
  const children = ownership(canvas)
  const removed = new Set([id])
  for (const parent of removed) {
    for (const child of children.get(parent)) removed.add(child)
  }
  const downstream=new Map(),dependents=new Set()
  for(const edge of canvas.edges) {
    const ends=prerequisiteEnds(edge)
    if(!ends || edge.status==='proposed' || edge.timing?.occurrence==='discarded') continue
    const [from,to]=ends
    if(!downstream.has(from)) downstream.set(from,[])
    downstream.get(from).push(to)
    if(removed.has(from) && !removed.has(to)) dependents.add(to)
  }
  for(const source of dependents) for(const target of downstream.get(source)||[]) if(!removed.has(target)) dependents.add(target)
  return {
    nodeIds: canvas.nodes.filter(item => removed.has(item.id)).map(item => item.id),
    edgeIds: canvas.edges.filter(item => removed.has(item.id)).map(item => item.id),
    ...(dependents.size?{dependentIds:[...dependents]}:{}),
  }
}

const sameSource = (a,b) => Boolean(a && b && a.type === b.type && a.id === b.id && (a.chapterId||'')===(b.chapterId||''))
const samePair = (a,b) => (a.from === b.from && a.to === b.to) || (a.from === b.to && a.to === b.from)

export function sameCanvasConnection(a,b) {
  if (a.kind !== b.kind || (a.storyRole||'')!==(b.storyRole||'') || !samePair(a,b)) return false
  if (a.kind === 'module') return true
  if (a.label !== b.label) return false
  if (a.from === b.from) return a.direction === b.direction
  const reversed = {forward:'reverse', reverse:'forward', both:'both', none:'none'}
  return a.direction === reversed[b.direction]
}

function upsertNode(canvas, op, book) {
  const existing = op.id && canvas.nodes.find(item => item.id === op.id)
  let source = null
  if (op.source && !sameSource(op.source, existing?.source)) {
    const ref = sourceRef(op.source)
    if (ref.type !== 'world_sources') {
      source = canvasSources(book,!!ref.chapterId).find(row => sameSource(row,ref))
      ensure(source, '本书中没有这份资料。')
    }
  }
  const parent = op.parentId && canvas.nodes.find(item => item.id === op.parentId)
  const spaceId = op.spaceId ?? parent?.spaceId ?? existing?.spaceId ?? ''
  if (!existing && op.source) {
    const repeat = canvas.nodes.find(item => sameSource(item.source,op.source) && item.spaceId === spaceId && item.parentId === (op.parentId || ''))
    if (repeat) return repeat.id
  }
  let layout = existing?.layouts
  if (op.layouts !== undefined) {
    const incoming = sideLayouts(op.layouts)
    layout = { ...layout }
    for (const [side, override] of Object.entries(incoming)) layout[side] = { ...layout[side], ...override }
  }
  const item = nodeRecord({
    title: source?.title, kind: source?.kind, lane: source?.lane || parent?.lane || (op.source?.type === 'world_sources' ? 'world' : 'plot'),
    ...existing, ...op, spaceId, layouts: layout, id: op.id ?? crypto.randomUUID(),
    missingPrerequisites:op.resolveMissingPrerequisites===true ? [] : existing?.missingPrerequisites,
  })
  if (existing) canvas.nodes[canvas.nodes.indexOf(existing)] = item
  else canvas.nodes.push(item)
  return item.id
}

function upsertEdge(canvas, op) {
  const existing = op.id && canvas.edges.find(item => item.id === op.id)
  if (existing?.kind === 'module') {
    ensure(op.kind !== 'line', '请先解除模块关联，再建立普通连线。')
    ensure((op.from ?? existing.from) === existing.from && (op.to ?? existing.to) === existing.to, '模块关联的两端固定；可编辑方向，或另建关联。')
  }
  if (op.notes !== undefined) ensure(object(op.notes), '关联备注无效。')
  if (op.entryTitles !== undefined) ensure(object(op.entryTitles), '关联入口标题无效。')
  const item = edgeRecord({ ...existing, ...op, notes: { ...existing?.notes, ...op.notes },
    entryTitles:{...existing?.entryTitles,...op.entryTitles}, id: op.id ?? crypto.randomUUID() })
  if (!existing) {
    const duplicate = canvas.edges.find(edge => sameCanvasConnection(edge,item))
    if (duplicate) return duplicate.id
  }
  if (existing) canvas.edges[canvas.edges.indexOf(existing)] = item
  else canvas.edges.push(item)
  return item.id
}

function remove(canvas, op) {
  const id = identifier(op.id)
  const kind = op.op === 'remove_node' ? 'node' : 'edge'
  const impact = canvasRemovalImpact(canvas,kind,id)
  const edge = kind === 'edge' && canvas.edges.find(item => item.id === id)
  const needsConfirmation = impact.nodeIds.length + impact.edgeIds.length > 1 || edge?.kind === 'module' && (edge.body || edge.notes.from || edge.notes.to || edge.entryTitles)
  ensure(!needsConfirmation || op.confirmed === true, '请确认同时移除列出的关联内容。')
  const nodes = new Set(impact.nodeIds), edges = new Set(impact.edgeIds)
  if(impact.dependentIds?.length) {
    const byId=new Map(canvas.nodes.map(node=>[node.id,node]))
    for(const edge of canvas.edges) {
      const ends=prerequisiteEnds(edge)
      if(!ends || edge.status==='proposed' || edge.timing?.occurrence==='discarded') continue
      const [from,to]=ends
      if(!nodes.has(from) || nodes.has(to)) continue
      const dependent=byId.get(to)
      dependent.missingPrerequisites??=[]
      if(!dependent.missingPrerequisites.some(p=>p.id===from)) dependent.missingPrerequisites.push({id:from,title:byId.get(from).title})
    }
  }
  canvas.nodes = canvas.nodes.filter(item => !nodes.has(item.id))
  canvas.edges = canvas.edges.filter(item => !edges.has(item.id))
  return id
}

export function applyCanvas(book, operations) {
  ensure(Array.isArray(operations) && operations.length > 0 && operations.length <= 500, '每次请提交 1 至 500 项画布操作。')
  const canvas = normalizeCanvas(book.canvas)
  const ids = []
  for (const operation of operations) {
    ensure(object(operation), '画布操作无效。')
    if (operation.timing?.chapterId) ensure(book.chapters?.some(chapter => chapter.id === operation.timing.chapterId), '生效章节必须存在于本书。')
    switch (operation.op) {
      case 'upsert_node': ids.push(upsertNode(canvas,operation,book)); break
      case 'upsert_edge': ids.push(upsertEdge(canvas,operation)); break
      case 'remove_node':
      case 'remove_edge': ids.push(remove(canvas,operation)); break
      default: throw new Error('不支持此画布操作。')
    }
  }
  ownership(canvas)
  book.canvas = canvas
  return { canvas, ids }
}
