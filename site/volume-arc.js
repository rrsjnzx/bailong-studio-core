import { applyCanvas, canvasOccurrenceScope } from './canvas-model.js'
import { chapterClock, chapterOrderMarks, timeline } from './books.js'

export const arcLabels = {action:'行动', motivation:'动机', stateChange:'状态变化'}
const personKinds = new Set(['人物','角色','角色卡','人物卡'])
const actionKinds = new Set(['行动','人物行动','举动','行为','经历','人物经历','参与事件','事件','回应'])
const motiveKinds = new Set(['动机','目标','人物目标','意图','人物动机'])
const stateKinds = new Set(['状态变化','阶段状态','状态','获知','知情','知识变化','人物变化'])
const bindingRelations = new Set(['参与','执行','采取','经历','出场','知情','获知','人物行动','行动','回应'])
const chapterRelations = new Set(['收录','属于','发生于','发生在','章节事件','本章事件','本章行动','本章剧情'])
const originalKinds = {action:actionKinds, motivation:motiveKinds, stateChange:stateKinds}

export function isDatedAction(node) {
  return Boolean(node.arc?.action) || actionKinds.has(node.kind) || ['事件卡','场景','场景事件'].includes(node.kind)
}

export function arcPassage(item) {
  return Object.entries(arcLabels).filter(([key])=>item.arc?.[key]).map(([key,label])=>label+'：'+item.arc[key]).join('\n')
}

function personId(node) {
  if (node?.source?.type==='characters') return node.source.id
  return node && !node.source && personKinds.has(node.kind) ? node.id : ''
}

export function arcPeople(book) {
  const people=new Map(book.records.characters.map(record=>[record.id,record.title]))
  for(const node of book.canvas?.nodes||[]) {
    const id=personId(node)
    if(id && !people.has(id)) people.set(id,node.title)
  }
  return people
}

function inferredField(item) {
  if (item.timing?.knowledge==='reader') return ''
  if (item.timing?.knowledge==='character') return 'stateChange'
  const kind=item.from ? item.label : item.kind
  return Object.keys(originalKinds).find(key=>originalKinds[key].has(kind)) || ''
}

// The graph already defines the ownership of nested scenes and both sides of
// module links. Walk it once, without copying chapter events into volume cards.
function arcContexts(graph, chapters, people) {
  const nodes=new Map(graph.nodes.map(node=>[node.id,node]))
  const objects=new Map([...graph.nodes,...graph.edges].map(item=>[item.id,item]))
  const links=new Map(), counts=new Map(), contexts=new Map()
  const names=new Map()
  function personName(name,id) {
    if (!name || !id) return
    names.set(name,names.has(name) && names.get(name)!==id ? null : id)
  }
  for (const [id,title] of people) personName(title,id)
  for (const node of graph.nodes) personName(node.title,personId(node))
  function actor(value) {
    return people.has(value) ? value : personId(nodes.get(value)) || names.get(value) || ''
  }
  const queue=[]
  for(const [id,item] of objects) {
    const parents=item.from ? [item.from,item.to] : [item.parentId,item.spaceId].filter(Boolean)
    counts.set(id,parents.length)
    if (!parents.length) queue.push(id)
    for (const parent of parents) {
      if (!links.has(parent)) links.set(parent,[])
      links.get(parent).push(id)
    }
    contexts.set(id,{people:new Set(),chapters:new Set(),proposed:false,ambiguousChapter:false})
  }
  // A direct, unambiguous binding also applies to the action's nested cards.
  // Prerequisite or generic association lines cannot establish either owner.
  for(const edge of graph.edges) {
    if(edge.status==='proposed' || edge.timing?.occurrence==='discarded') continue
    for(const [a,b] of [[edge.from,edge.to],[edge.to,edge.from]]) {
      const source=nodes.get(a),item=nodes.get(b),ctx=contexts.get(b)
      if(personId(item) || item.source?.type==='chapters') continue
      const who=personId(source),chapter=source.source?.type==='chapters' && source.source.id
      if(who && (edge.kind==='module' || bindingRelations.has(edge.label))) ctx.people.add(who)
      if(chapter && chapters.has(chapter) && (edge.kind==='module' || chapterRelations.has(edge.label))) ctx.chapters.add(chapter)
    }
  }
  for(let i=0;i<queue.length;i++) {
    const id=queue[i],item=objects.get(id),ctx=contexts.get(id)
    const who=actor(item.arc?.actor) || (item.timing?.knowledge==='character' && actor(item.timing.holder)) || personId(item)
    if (who) ctx.people=new Set([who])
    if (item.arc?.actor && !actor(item.arc.actor)) ctx.people.clear()
    const chapter=item.timing?.chapterId || (item.source?.type==='chapters' && item.source.id)
    ctx.ambiguousChapter ||= ctx.chapters.size>1 || Boolean(chapter && ctx.chapters.size && !ctx.chapters.has(chapter))
    if (chapter) ctx.chapters=new Set(chapters.has(chapter)?[chapter]:[])
    ctx.proposed ||= item.status==='proposed'
    for(const childId of links.get(id)||[]) {
      const child=contexts.get(childId)
      for(const person of ctx.people) child.people.add(person)
      for(const ch of ctx.chapters) child.chapters.add(ch)
      child.proposed ||= ctx.proposed
      child.ambiguousChapter ||= ctx.ambiguousChapter
      counts.set(childId,counts.get(childId)-1)
      if (!counts.get(childId)) queue.push(childId)
    }
  }
  return contexts
}

export function chapterEvidenceContexts(book,graph) {
  return arcContexts(graph,new Set(book.chapters.map(chapter=>chapter.id)),arcPeople(book))
}

function stageChange(stage, prior) {
  const labels={body:'',role:'身份',relationships:'关系',voice:'语言特点',scope:'角色分组'}
  const scopes={current:'当前角色',recent:'近期情节角色',archive:'其他角色'}
  return Object.entries(labels).filter(([key])=>stage[key]!==undefined && stage[key]!==prior?.[key]).map(([key,label])=>{
    const value=key==='scope' ? scopes[stage.scope]||stage.scope : stage[key]
    return (label?label+'：':'')+(value||'已清空')
  }).join('\n')
}

export function volumeArc(book, {volumeId,characterId,arcOrder='narrative'}={}) {
  const graph=book.canvas || {nodes:[],edges:[]}
  const people=arcPeople(book), order=timeline(book)
  const chapters=new Map(order.map((ch,index)=>[ch.id,{...ch,number:index+1}]))
  const volumes=new Map(book.records.plots.filter(r=>r.kind==='volume').map(r=>[r.id,r.title]))
  const marks=chapterOrderMarks(book), occurrences=canvasOccurrenceScope(graph)
  const contexts=arcContexts(graph,chapters,people)
  const items=[]
  function add(person,chapterId,fields,timing={}) {
    const ch=chapters.get(chapterId)
    if (!ch || (volumeId!==undefined && ch.scene.volume!==volumeId) || (characterId && characterId!==person)) return
    const mark=marks.get(ch.id)
    items.push({characterId:person,characterTitle:people.get(person),volumeId:ch.scene.volume,volumeTitle:volumes.get(ch.scene.volume)||'未分卷',
      chapterId:ch.id,chapterTitle:ch.title,chapterNumber:ch.number,storyOrder:timing.storyOrder??mark?.storyOrder?.[0]??null,
      narrativeOrder:timing.narrativeOrder??mark?.narrativeOrder?.[0]??null,...fields})
  }
  for(const item of [...graph.nodes,...graph.edges]) {
    if (!item.arc && (personId(item) || item.source?.type==='chapters')) continue
    const ctx=contexts.get(item.id)
    if (ctx.people.size!==1 || ctx.chapters.size!==1) continue
    const [person]=ctx.people,[chapterId]=ctx.chapters
    const kind=inferredField(item), title=item.title||item.label
    const values={}
    if (kind && !item.arc && (item.body || !item.from)) values[kind]=item.body || title
    for(const key of Object.keys(arcLabels)) if (item.arc?.[key]) values[key]=item.arc[key]
    const note=item.body && !kind ? item.body : ''
    if (!Object.keys(values).length && !note) continue
    add(person,chapterId,{id:item.id,title,source:{type:item.from?'edge':'node',id:item.id},status:ctx.proposed?'proposed':item.status,
      occurrence:occurrences.get(item.id)||'',knowledge:item.timing?.knowledge||'',note,...values},item.timing)
  }
  const compare=chapterClock(book,order), stagesByPerson=new Map()
  for(const stage of book.stages?.characters||[]) {
    if(!stagesByPerson.has(stage.recordId)) stagesByPerson.set(stage.recordId,[])
    stagesByPerson.get(stage.recordId).push(stage)
  }
  const records=new Map(book.records.characters.map(r=>[r.id,r]))
  for(const [person,stages] of stagesByPerson) {
    if (!records.has(person) || (characterId && person!==characterId)) continue
    for(const stage of stages) {
      let prior=records.get(person),nearest=-Infinity
      for(const candidate of stages) {
        const distance=compare(candidate,stage.chapterId)
        if(distance<0 && distance>nearest) {prior=candidate;nearest=distance}
      }
      const change=stageChange(stage,prior)
      if (change) add(person,stage.chapterId,{id:person,title:'角色阶段',source:{type:'characters',id:person,chapterId:stage.chapterId},
        status:'confirmed',occurrence:'',stateChange:change})
    }
  }
  const axis=arcOrder==='story'?'storyOrder':'narrativeOrder'
  return items.sort((a,b)=>{
    const rank=row=>row[axis] ?? (axis==='storyOrder'?Infinity:row.chapterNumber)
    return rank(a)-rank(b) || a.chapterNumber-b.chapterNumber || a.characterTitle.localeCompare(b.characterTitle,'zh-CN')
  })
}

export function saveArcBeat(book,{id,characterId,chapterId,action,motivation,stateChange,status,occurrence}) {
  const graph=book.canvas||{nodes:[],edges:[]}
  const ch=book.chapters.find(c=>c.id===chapterId)
  if(!ch || !arcPeople(book).has(characterId)) throw Error('请选择本书已有的人物与章节。')
  const entered={action:action.trim(),motivation:motivation.trim(),stateChange:stateChange.trim()}
  if(!Object.values(entered).some(Boolean)) throw Error('请至少填写一项行动、动机或状态变化。')
  const arc={actor:characterId,...entered}
  if(id) {
    const item=[...graph.nodes,...graph.edges].find(item=>item.id===id)
    if(!item) throw Error('这条画布记录已变更，请重新打开汇总。')
    const patch={op:item.from?'upsert_edge':'upsert_node',id,status,timing:{...item.timing,chapterId,occurrence},arc}
    const field=inferredField(item)
    if(field && !item.arc && item.body && item.body!==entered[field]) patch.body=entered[field]
    return applyCanvas(book,[patch]).ids[0]
  }
  const ops=[]
  function sourceNode(type,sourceId) {
    const existing=graph.nodes.find(n=>n.source?.type===type && n.source.id===sourceId && !n.spaceId && !n.parentId)
    if(existing) return existing.id
    const index=graph.nodes.filter(n=>!n.spaceId && !n.parentId).length+ops.length
    const nodeId=crypto.randomUUID()
    ops.push({op:'upsert_node',id:nodeId,source:{type,id:sourceId},status:'confirmed',x:32+(index%3)*360,y:32+Math.floor(index/3)*270})
    return nodeId
  }
  const actor=book.records.characters.some(r=>r.id===characterId) ? sourceNode('characters',characterId) : characterId
  const chapter=sourceNode('chapters',ch.id)
  const link=graph.edges.find(e=>e.kind==='module' && ((e.from===actor&&e.to===chapter)||(e.from===chapter&&e.to===actor)))
  const space=link?.id || crypto.randomUUID()
  if(!link) ops.push({op:'upsert_edge',id:space,kind:'module',from:chapter,to:actor,label:'人物经历',status:'confirmed'})
  const created=crypto.randomUUID(),index=graph.nodes.filter(n=>n.spaceId===space && !n.parentId).length
  ops.push({op:'upsert_node',id:created,title:(action.trim()||stateChange.trim()||motivation.trim()).slice(0,100),kind:'人物经历',lane:'plot',status,spaceId:space,
    timing:{chapterId,occurrence},arc,x:32+(index%3)*360,y:32+Math.floor(index/3)*270})
  applyCanvas(book,ops)
  return created
}
