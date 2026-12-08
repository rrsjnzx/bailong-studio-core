// Graph edits, history restores and cloud sync replace the graph object. The
// index belongs to that snapshot; none of these display objects are book data.
const snapshots = new WeakMap()

function indexFor(graph) {
  let index = snapshots.get(graph)
  if (!index) {
    index = {
      nodes:new Map(graph.nodes.map(node => [node.id, node])),
      modules:new Map(graph.edges.filter(edge => edge.kind === 'module').map(edge => [edge.id, edge])),
      spaceNames:new Map(),
      lanes:new Map(),
    }
    snapshots.set(graph, index)
  }
  return index
}

export function connectionLane(graph, id) {
  const index = indexFor(graph)
  let node = index.nodes.get(id)
  if (!node) return ''
  const trail = []
  while (node.parentId && !index.lanes.has(node.id)) {
    trail.push(node.id)
    node = index.nodes.get(node.parentId)
  }
  const lane = index.lanes.get(node.id) || node.lane
  for (const child of trail) index.lanes.set(child, lane)
  return lane
}

function spaceTitle(index, id) {
  if (index.spaceNames.has(id)) return index.spaceNames.get(id)
  const module = index.modules.get(id)
  if (!module) return ''
  const from = index.nodes.get(module.from), to = index.nodes.get(module.to)
  const title = `关联画布 · ${from?.title || ''}（${module.label || '关联'}）${to?.title || ''}`
  index.spaceNames.set(id, title)
  return title
}

// Both entries into a module describe the same original. Label both endpoints
// instead of assigning cards in a shared module to whichever entrance was used.
export function connectionPath(graph, id) {
  const index = indexFor(graph)
  const path = []
  let node = index.nodes.get(id)
  let space = node?.spaceId || (index.modules.has(id) ? id : '')
  while (node) {
    path.push(node.title)
    node = index.nodes.get(node.parentId)
  }
  while (space) {
    const module = index.modules.get(space)
    if (!module) break
    path.push(spaceTitle(index, space))
    const fromSpace = index.nodes.get(module.from)?.spaceId
    const toSpace = index.nodes.get(module.to)?.spaceId
    space = fromSpace && fromSpace === toSpace ? fromSpace : ''
  }
  return path.reverse()
}

function endpoint(kind, item) {
  return {kind, id:item.id, title:item.title}
}

function groupKey(from, to) {
  // Compare serialized tuples so identifiers containing separators stay
  // distinct and reversing a member never changes its group's identity.
  const keys = [JSON.stringify([from.kind,from.id]), JSON.stringify([to.kind,to.id])]
  return JSON.stringify(keys.sort())
}

// The same original endpoint has one representative in a given view. Resolve
// parent chains iteratively and memoize them, including on very deep imports.
function representatives(index, parentId, spaceId) {
  if (index.scope?.parentId === parentId && index.scope.spaceId === spaceId) return index.scope.resolve
  const known = new Map()
  let owner = index.nodes.get(parentId)
  if (owner) {
    known.set(owner.id, endpoint('owner', owner))
    while ((owner = index.nodes.get(owner.parentId))) known.set(owner.id, endpoint('inherited', owner))
  }
  function resolveTree(id) {
    if (known.has(id)) return known.get(id)
    let node = index.nodes.get(id)
    if (!node) return null
    const trail = []
    while (node && !known.has(node.id)) {
      trail.push(node)
      node = index.nodes.get(node.parentId)
    }
    let projected = node ? known.get(node.id) : null
    for (let i = trail.length - 1; i >= 0; i--) {
      const item = trail[i]
      if (!projected) {
        projected = endpoint(!parentId && (item.spaceId || '') === spaceId ? 'card' : 'boundary', item)
      } else if (projected.kind === 'owner') {
        projected = endpoint('card', item)
      } else if (projected.kind === 'inherited') {
        projected = endpoint('boundary', item)
      }
      known.set(item.id, projected)
    }
    return projected
  }
  const outsideSpaces = new Map()
  const foreignSpace = node => node?.spaceId && node.spaceId !== spaceId ? node.spaceId : ''
  function resolve(id) {
    const external = foreignSpace(index.nodes.get(id))
    if (!external) return resolveTree(id)
    const pending = [external]
    while (pending.length) {
      const outside = pending[pending.length - 1]
      if (outsideSpaces.has(outside)) { pending.pop(); continue }
      const module = index.modules.get(outside)
      if (!module) return null
      const fromSpace = foreignSpace(index.nodes.get(module.from)), toSpace = foreignSpace(index.nodes.get(module.to))
      if (fromSpace && !outsideSpaces.has(fromSpace)) { pending.push(fromSpace); continue }
      if (toSpace && !outsideSpaces.has(toSpace)) { pending.push(toSpace); continue }
      const from = fromSpace ? outsideSpaces.get(fromSpace) : resolveTree(module.from)
      const to = toSpace ? outsideSpaces.get(toSpace) : resolveTree(module.to)
      // When both entrances are inside the same displayed branch the choice
      // is unambiguous. For split entrances, label a boundary with the module
      // itself rather than inventing a parent for its shared interior.
      const sameBranch = from && to && from.id === to.id && from.kind === to.kind && ['card','boundary'].includes(from.kind)
      outsideSpaces.set(outside, sameBranch ? from : {kind:'boundary',id:outside,title:spaceTitle(index,outside)})
      pending.pop()
    }
    return outsideSpaces.get(external)
  }
  index.scope = {parentId, spaceId, resolve}
  return resolve
}

function directionFlags(direction, reversed) {
  if (direction === 'both') return 3
  if (direction === 'none') return 0
  const forward = direction !== 'reverse'
  return forward !== reversed ? 1 : 2
}

const directions = ['none', 'forward', 'reverse', 'both']

export function projectCanvasConnections(graph, {parent = '', space, visibleIds, edgeFilter} = {}) {
  const index = indexFor(graph)
  const owner = index.nodes.get(parent)
  const spaceId = space ?? owner?.spaceId ?? ''
  if ((parent && (!owner || (owner.spaceId || '') !== spaceId)) || (spaceId && !index.modules.has(spaceId))) return {groups:[], edgeCount:0}
  const resolve = representatives(index, parent, spaceId)
  const visible = visibleIds == null || visibleIds instanceof Set ? visibleIds : new Set(visibleIds)
  const groups = new Map()
  let edgeCount = 0
  for (const edge of graph.edges) {
    if (edgeFilter && !edgeFilter(edge)) continue
    const from = resolve(edge.from), to = resolve(edge.to)
    if (!from || !to || (from.id === to.id && from.kind === to.kind)) continue
    if (from.kind === 'boundary' && to.kind === 'boundary') continue
    if (from.kind === 'inherited' && to.kind === 'inherited') continue
    if (visible && ((from.kind === 'card' && !visible.has(from.id)) || (to.kind === 'card' && !visible.has(to.id)))) continue
    const key = groupKey(from, to)
    let group = groups.get(key)
    if (!group) {
      group = {key, from, to, members:[], direction:'none', projected:false, mixedDirections:false}
      groups.set(key, group)
    }
    const reversed = from.id !== group.from.id || from.kind !== group.from.kind
    const flags = directionFlags(edge.direction, reversed)
    const existing = directions.indexOf(group.direction)
    group.mixedDirections ||= group.members.length > 0 && flags !== existing
    group.direction = directions[existing | flags]
    group.projected ||= from.kind !== 'card' || to.kind !== 'card' || edge.from !== from.id || edge.to !== to.id
    group.members.push({edge, from, to})
    edgeCount++
  }
  return {groups:[...groups.values()], edgeCount}
}
