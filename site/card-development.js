import { volumeArc } from './volume-arc.js'

const peopleKinds = new Set(['人物', '角色', '角色卡', '人物卡'])
const plotKinds = new Set(['剧情', '剧情卡', '剧情模块', '大纲', '全书大纲', '分卷', '分卷大纲', '章节', '场景', '事件', '事件卡', '行动', '发展阶段', '剧情环节', '人物经历', '场景事件', '情节', '剧情节点'])
const stepKinds = new Set(['发展阶段', '剧情环节'])

export function developmentType(parent) {
  if (!parent) return ''
  if (parent.source) {
    if (parent.source.type === 'characters') return 'character'
    return ['plots', 'chapters'].includes(parent.source.type) ? 'plot' : ''
  }
  if (peopleKinds.has(parent.kind)) return 'character'
  return plotKinds.has(parent.kind) ? 'plot' : ''
}

export function developmentChildren(book, parentId) {
  return parentId ? (book.canvas?.nodes || []).filter(node => node.parentId === parentId) : []
}

// A branch with multiple ends leaves the choice of predecessor to the author.
export function defaultPredecessor(book, parentId) {
  const children = developmentChildren(book, parentId)
  if (children.length < 2) return children[0]?.id || ''
  const incoming = new Map(children.map(node => [node.id, []]))
  const ends = new Set(incoming.keys())
  for (const edge of book.canvas.edges) {
    if (edge.kind !== 'line' || !['forward', 'reverse'].includes(edge.direction)) continue
    if (!incoming.has(edge.from) || !incoming.has(edge.to)) continue
    const [from, to] = edge.direction === 'reverse' ? [edge.to, edge.from] : [edge.from, edge.to]
    ends.delete(from)
    incoming.get(to).push(from)
  }
  if (ends.size !== 1) return ''
  const [end] = ends
  const reachesEnd = new Set([end])
  for (const id of reachesEnd) for (const previous of incoming.get(id)) reachesEnd.add(previous)
  return reachesEnd.size === children.length ? end : ''
}

function stepFields(book, input, actor, existing) {
  const title = (input.title ?? existing?.title ?? '').trim()
  if (!title) throw Error('请填写节点标题。')
  const timing = existing ? {...existing.timing} : {occurrence:'planned'}
  if (input.chapterId !== undefined) {
    if (input.chapterId && !book.chapters.some(chapter => chapter.id === input.chapterId)) throw Error('请选择本书已有的章节。')
    if (input.chapterId) timing.chapterId = input.chapterId
    else delete timing.chapterId
  }
  for (const key of ['storyOrder', 'narrativeOrder']) {
    if (input[key] === undefined) continue
    if (input[key] === '' || input[key] === null) { delete timing[key]; continue }
    const order = Number(input[key])
    if (!Number.isSafeInteger(order) || order < 1) throw Error('顺序必须是正整数。')
    timing[key] = order
  }
  if (input.occurrence !== undefined) {
    if (input.occurrence) timing.occurrence = input.occurrence
    else delete timing.occurrence
  }
  const arc = {...existing?.arc}
  for (const key of ['action', 'motivation', 'stateChange']) {
    if (input[key] === undefined) continue
    const entered = input[key].trim()
    if (entered) arc[key] = entered
    else delete arc[key]
  }
  if (actor && !arc.actor) arc.actor = actor
  return {title, body:input.body ?? existing?.body ?? '', status:input.status ?? existing?.status ?? 'plan', timing, arc}
}

function characterId(parent) {
  return developmentType(parent) === 'character' ? parent.source?.id || parent.id : ''
}

function nextPosition(siblings, previous, side) {
  const at = node => ({...node, ...(side && node.spaceId ? node.layouts?.[side] : {})})
  const origin = previous ? at(previous) : null
  const x = origin ? origin.x + 350 : 32
  let y = origin?.y ?? 32
  const seats = siblings.map(at).filter(node => Math.abs(node.x - x) < 290).sort((a,b) => a.y-b.y)
  for (const node of seats) if (Math.abs(node.y - y) < 250) y = node.y + 250
  return {x, y}
}

export function developmentOperations(book, parentId, input) {
  const graph = book.canvas
  const parent = graph?.nodes.find(node => node.id === parentId)
  const type = developmentType(parent)
  if (!type) throw Error('请选择人物或剧情卡进入分画布。')
  const siblings = developmentChildren(book, parentId)
  const previous = input.previousId && siblings.find(node => node.id === input.previousId)
  if (input.previousId && !previous) throw Error('上一个节点必须属于当前分画布。')
  const id = input.id ?? crypto.randomUUID()
  const edgeId = previous ? input.edgeId ?? crypto.randomUUID() : ''
  if (id === edgeId || [...graph.nodes, ...graph.edges].some(item => item.id === id || item.id === edgeId)) throw Error('节点或连线编号已被使用，请重新打开表单。')
  const pos = nextPosition(siblings, previous, input.side)
  const child = {op:'upsert_node', id, parentId, spaceId:parent.spaceId, lane:'plot',
    kind:type === 'character' ? '发展阶段' : '剧情环节', x:input.x ?? pos.x, y:input.y ?? pos.y,
    ...stepFields(book, input, characterId(parent))}
  if (!previous) return [child]
  return [child, {op:'upsert_edge', id:edgeId, from:previous.id, to:id, kind:'line', direction:'forward',
    label:input.relationLabel?.trim() || (type === 'character' ? '下一阶段' : '下一环节'), status:child.status}]
}

export function developmentStepPatch(book, nodeId, input) {
  const node = book.canvas?.nodes.find(item => item.id === nodeId)
  if (!node || !stepKinds.has(node.kind)) throw Error('这个发展节点已变更，请重新打开。')
  const parent = book.canvas.nodes.find(item => item.id === node.parentId)
  return {op:'upsert_node', id:nodeId, ...stepFields(book, input, characterId(parent), node)}
}

// Old books may already track a character via a chapter module, a separate
// event, or a character-record stage. Show those originals without creating
// another dated fact. Children already visible in this branch stay in place.
export function relatedDevelopment(book, parentId) {
  const graph = book.canvas
  const parent = graph?.nodes.find(node => node.id === parentId)
  const type = developmentType(parent)
  if (!type) return []
  const nodes = new Map(graph.nodes.map(node => [node.id, node]))
  const children = new Map(), modules = new Map()
  function index(map, key, value) {
    if (!map.has(key)) map.set(key, [])
    map.get(key).push(value)
  }
  for (const node of graph.nodes) {
    if (node.parentId) index(children, node.parentId, node.id)
    if (node.spaceId) index(children, node.spaceId, node.id)
  }
  for (const edge of graph.edges) {
    if (edge.kind !== 'module') continue
    index(modules, edge.from, edge)
    index(modules, edge.to, edge)
  }
  const inside = new Set([parentId])
  for (const id of inside) {
    for (const child of children.get(id) || []) inside.add(child)
    for (const edge of modules.get(id) || []) if (inside.has(edge.from) && inside.has(edge.to)) inside.add(edge.id)
  }
  if (type === 'character') {
    const internalEdges = new Set(graph.edges.filter(edge => inside.has(edge.from) && inside.has(edge.to)).map(edge => edge.id))
    return volumeArc(book, {characterId:characterId(parent), arcOrder:'story'}).filter(entry => {
      if (entry.source.type === 'node') return !inside.has(entry.id)
      if (entry.source.type === 'edge') return !internalEdges.has(entry.id)
      return true
    }).map(entry => ({...entry, body:entry.note || ''}))
  }
  const linked = new Set()
  for (const edge of graph.edges) {
    const other = edge.from === parentId ? edge.to : edge.to === parentId ? edge.from : ''
    if (other && !inside.has(other) && developmentType(nodes.get(other)) === 'plot') linked.add(other)
  }
  const chapters = new Map(book.chapters.map(c => [c.id, c.title]))
  return [...linked].map(id => {
    const node = nodes.get(id)
    const chapterId = node.timing?.chapterId || (node.source?.type === 'chapters' ? node.source.id : '')
    return {id, title:node.title, source:{type:'node', id}, chapterId, chapterTitle:chapters.get(chapterId) || '',
      storyOrder:node.timing?.storyOrder, narrativeOrder:node.timing?.narrativeOrder,
      body:node.body, status:node.status, occurrence:node.timing?.occurrence, ...node.arc}
  }).sort((a,b) => (a.storyOrder ?? Infinity) - (b.storyOrder ?? Infinity))
}
