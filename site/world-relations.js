import {applyCanvas} from './canvas-model.js'

const asText = (value, max) => typeof value === 'string' && value.trim() && value.length <= max
const integer = value => Number.isSafeInteger(value) && value >= 0
const unique = rows => new Set(rows.map(row => row.id)).size === rows.length
const requireValue = (ok,message) => { if (!ok) throw Error(message) }
const sameSource = (a,b) => a.type === b.type && a.id === b.id
const verdicts = ['pending','accepted','rejected']

function validateSource(source) {
  requireValue(['world','world_sources'].includes(source?.type) && asText(source.id,220),'请选择本书的世界书条目或原件。')
}

function fields(input) {
  requireValue(asText(input?.from,150) && asText(input.to,150) && asText(input.label,120),'请提供原文中的两个对象和关系名。')
  requireValue(input.from.trim() !== input.to.trim(),'提案需要两个不同的对象。')
  requireValue(asText(input.quote,2400) && integer(input.start),'请提供原文摘录和准确的起始位置。')
  requireValue(['stated','inferred'].includes(input.basis) && asText(input.reason,1200),'请区分原文明示和推断，并说明依据。')
  for (const key of ['fromKind','toKind']) requireValue(input[key] == null || asText(input[key],90),'对象分类无效。')
  return {
    from:input.from.trim(),to:input.to.trim(),label:input.label.trim(),
    fromKind:input.fromKind?.trim() || '世界对象',toKind:input.toKind?.trim() || '世界对象',
    start:input.start,end:input.start + input.quote.length,quote:input.quote,basis:input.basis,reason:input.reason.trim(),
  }
}

export function normalizeWorldRelations(raw) {
  requireValue(raw?.version === 1 && Array.isArray(raw.requests),'世界书关系提案格式无效。')
  const requests = raw.requests.map(task => {
    validateSource(task?.source)
    requireValue(asText(task.id,220) && asText(task.title,600) && asText(task.fingerprint,160) && integer(task.createdAt) &&
      typeof task.complete === 'boolean' && Array.isArray(task.proposals),'世界书关系任务格式无效。')
    const proposals = task.proposals.map(row => {
      const data = fields(row)
      requireValue(asText(row.id,220) && row.end === data.end && verdicts.includes(row.status) &&
        (row.status !== 'accepted' || asText(row.edgeId,220)),'世界书关系提案或证据位置无效。')
      return {...data,id:row.id,status:row.status,...(row.edgeId ? {edgeId:row.edgeId} : {})}
    })
    requireValue(unique(proposals),'提案编号重复。')
    return {id:task.id,source:{type:task.source.type,id:task.source.id},title:task.title,fingerprint:task.fingerprint,
      createdAt:task.createdAt,complete:task.complete,proposals}
  })
  requireValue(unique(requests),'关系分析任务编号重复。')
  return {version:1,requests}
}

export function requestRelations(book,source,title,fingerprint) {
  validateSource(source)
  const current = (book.worldRelations?.requests || []).find(t => sameSource(t.source,source) && t.fingerprint === fingerprint)
  if (current) return current
  const task = {id:crypto.randomUUID(),source:{...source},title,fingerprint,createdAt:Date.now(),complete:false,proposals:[]}
  book.worldRelations ??= {version:1,requests:[]}
  book.worldRelations.requests.push(task)
  return task
}

export function submitRelations(task,original,inputs,complete=true) {
  requireValue(Array.isArray(inputs) && inputs.length <= 40 && (inputs.length || complete),'请提供不超过 40 条关系，或完成本次分析。')
  requireValue(typeof complete === 'boolean','任务完成状态无效。')
  const key = row => JSON.stringify([row.from,row.to,row.label,row.start,row.quote])
  const known = new Map(task.proposals.map(item=>[key(item),item]))
  const next = []
  for (const input of inputs) {
    let start = input?.start
    if (start === undefined && asText(input?.quote,2400)) {
      start = original.indexOf(input.quote)
      requireValue(start >= 0,'原文中没有完全匹配的引文。')
      requireValue(original.indexOf(input.quote,start+1) < 0,'引文在原文出现多次，请标注起始位置或提供更完整的引文。')
    }
    const row = fields({...input,start})
    requireValue(original.slice(row.start,row.end) === row.quote,'引文与标注位置的原文不一致，请重新读取原文。')
    requireValue([row.from,row.to].every(name => row.quote.includes(name) || task.title.includes(name)) &&
      [row.from,row.to].some(name => row.quote.includes(name)),'引文和条目标题需要能定位关系的两端，请使用原文中的名称。')
    if (known.has(key(row))) continue
    requireValue(!task.complete,'此次原文分析已经提交。')
    const entry = {...row,id:crypto.randomUUID(),status:'pending'}
    known.set(key(row),entry)
    next.push(entry)
  }
  task.proposals.push(...next)
  task.complete ||= complete
  return next.length
}

export function relationEvidence(book,edgeId) {
  return (book.worldRelations?.requests || []).flatMap(task => task.proposals
    .filter(row => row.status === 'accepted' && row.edgeId === edgeId)
    .map(({start,end,quote,id}) => ({source:task.source,title:task.title,start,end,quote,taskId:task.id,proposalId:id})))
}

export function relationNodes(book,title) {
  return (book.canvas?.nodes || []).filter(node => node.title === title && node.lane === 'world' && !node.parentId && !node.spaceId)
}

function resolveNode(book,name,kind,choice,occupied,operations) {
  const matches = relationNodes(book,name)
  if (choice && choice !== 'new') {
    requireValue(matches.some(node=>node.id === choice),'所选端点已变更，请重新检查同名卡片。')
    return choice
  }
  if (choice !== 'new') {
    requireValue(matches.length <= 1,'有多张同名卡片，请指定关系的端点。')
    if (matches.length) return matches[0].id
  }
  const existing = ['characters','world'].flatMap(type => (book.records?.[type] || [])
    .filter(item=>item.title === name).map(item => ({type,id:item.id})))
  const source = !matches.length && existing.length === 1 ? existing[0] : undefined
  if (source) {
    const reference = (book.canvas?.nodes || []).find(node=>!node.parentId && !node.spaceId && node.source && sameSource(node.source,source))
    if (reference) return reference.id
  }
  const id = crypto.randomUUID()
  let n = 0
  let position
  do {
    position = {x:40 + n%4*360,y:40 + Math.floor(n/4)*280}
    n++
  } while (occupied.some(node=>Math.abs(node.x-position.x)<285 && Math.abs(node.y-position.y)<215))
  occupied.push(position)
  operations.push({op:'upsert_node',id,lane:'world',title:name,kind,status:'confirmed',...position,...(source ? {source} : {})})
  return id
}

// Only the author-facing decision path calls this function. AI submissions
// leave both the graph and the writing context untouched.
export function decideRelation(book,task,proposalId,decision,choices={}) {
  requireValue(['accepted','rejected'].includes(decision),'请选择确认或驳回。')
  const row = task.proposals.find(item=>item.id === proposalId)
  requireValue(row,'找不到这条关系提案。')
  if (row.status === decision) return row
  requireValue(row.status === 'pending','这条关系已经处理，请刷新清单。')
  if (decision === 'accepted') {
    const ops = []
    const occupied = (book.canvas?.nodes || []).filter(n => !n.parentId && !n.spaceId)
    const from = resolveNode(book,row.from,row.fromKind,choices.from,occupied,ops)
    const to = resolveNode(book,row.to,row.toKind,choices.to,occupied,ops)
    requireValue(from !== to,'两个名称都指向同一张卡片，请核对两端的对象。')
    const existing = book.canvas?.edges.find(e=> e.from===from && e.to===to && e.label===row.label && e.kind==='line' && e.direction==='forward')
    if (existing && existing.status !== 'confirmed') ops.push({op:'upsert_edge',id:existing.id,from,to,status:'confirmed'})
    if (!existing) ops.push({op:'upsert_edge',from,to,kind:'line',label:row.label,direction:'forward',status:'confirmed',
      body:row.reason+'\n\n依据《'+task.title+'》［'+(row.start+1)+'–'+row.end+'］\n'+row.quote})
    const result = ops.length ? applyCanvas(book,ops) : null
    row.edgeId = existing?.id || result.ids.at(-1)
  }
  row.status = decision
  return row
}
