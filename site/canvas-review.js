import { chapterClock, chapterOrderMarks, effectiveRecord, timeline } from './books.js'
import { canvasOccurrenceScope, normalizeCanvas, occurrenceLabels, prerequisiteEnds } from './canvas-model.js'
import { arcPeople, chapterEvidenceContexts } from './volume-arc.js'
import { fragmentOrigins } from './canvas-text.js'

export function filterCanvasRelations(book,graph,filters={}) {
  const {activeAt,sourceType,minOrder,maxOrder,knowledge}=filters
  const hasMin=minOrder!==undefined && minOrder!=='',hasMax=maxOrder!==undefined && maxOrder!==''
  if(!activeAt && !sourceType && !knowledge && !hasMin && !hasMax) return graph.edges
  const nodes=new Map(graph.nodes.map(n=>[n.id,n])),origins=fragmentOrigins(book)
  const provenance=new Map()
  for(const task of book.worldRelations?.requests||[]) for(const proposal of task.proposals) {
    if(proposal.status==='accepted') provenance.set(proposal.edgeId,task.source.type)
  }
  const contexts=chapterEvidenceContexts(book,graph),marks=chapterOrderMarks(book)
  const compare=chapterClock(book,timeline(book),marks),occurrences=canvasOccurrenceScope(graph)
  const axis=filters.timeAxis==='narrativeOrder'?'narrativeOrder':'storyOrder'
  function placement(item) {
    const ctx=contexts.get(item.id)
    const chapterId=item.timing?.chapterId || (!ctx.ambiguousChapter && ctx.chapters.size===1 ? [...ctx.chapters][0] : '')
    return {...item.timing,chapterId}
  }
  return graph.edges.filter(edge=>{
    const ends=[nodes.get(edge.from),nodes.get(edge.to)],items=[edge,...ends]
    const times=items.map(placement)
    if(activeAt && (items.some(item=>contexts.get(item.id).proposed || occurrences.get(item.id)==='discarded') ||
        times.some(time=>compare(time,activeAt)>0))) return false
    if(knowledge && !(edge.timing?.knowledge ? edge.timing.knowledge===knowledge : ends.some(n=>n.timing?.knowledge===knowledge))) return false
    const sources=[provenance.get(edge.id),...ends.map(n=>origins.get(n.id)?.source.type || n.source?.type)].filter(Boolean)
    if(sourceType && (sourceType==='canvas'?sources.length>0:!sources.includes(sourceType))) return false
    if(hasMin || hasMax) {
      const values=times.map(time=>time[axis]??marks.get(time.chapterId)?.[axis]?.[1]).filter(Number.isFinite)
      const order=edge.timing?.[axis] ?? (values.length?Math.max(...values):undefined)
      if(order===undefined || (hasMin && order<Number(minOrder)) || (hasMax && order>Number(maxOrder))) return false
    }
    return true
  })
}

const modes = ['before','after','impact','global']
const beforeRelations = new Set(['先于','先发生于','先于发生','早于'])
const causeBeforeEffect = /先于|早于|导致|引发|据此行动|使其得以|据此得知/u
const pointsToPrerequisite = /依赖|依据|取决于|基于|承接|回应|回收/u
const dependencies = label => causeBeforeEffect.test(label) || pointsToPrerequisite.test(label) || /前置|先决|伏笔|因果/u.test(label)
const maxResults = 100
const sample = text => (text || '').trim().slice(0,120)
function reviewProse(chapter,skills,report) {
  const sentences=[...chapter.manuscript.matchAll(/[^。！？；\n]+[。！？；]?/gu)].filter(m=>m[0].trim())
  if(!sentences.length) return
  const brief=chapter.scene?.brief||''
  const ending=brief.match(/(?:结尾|章末|收尾|结局)[^。！？；\n]{1,160}/u)
  function passage(match){return {chapterId:chapter.id,start:match.index,end:match.index+match[0].length}}
  if(ending) {
    const last=sentences.at(-1)
    report('outline-ending','check','请核对正文结尾是否落实章纲约定的结果。',{
      ...passage(last),evidence:'章纲「'+ending[0]+'」 · 正文结尾「'+sample(last[0])+'」'})
  }
  const firstPerson=/第一人称/u
  const style=skills.find(s=>firstPerson.test(s.body))
  if(!firstPerson.test(brief) && !style) return
  const third=sentences.find(m=>!/[「」“”"『』我咱吾]/u.test(m[0]) && /她(?!们)|(?<!其|吉|利)他(?!们)/u.test(m[0]))
  if(third) report('viewpoint-passage','check','此处叙述使用第三人称指代，请核对与第一人称视角要求是否相符。',{
    ...passage(third),...(style?{source:{type:'skills',id:style.id}}:{}),
    evidence:(style?style.title:'章纲')+' · 第一人称 · 正文「'+sample(third[0])+'」'})
}

function reviewWorldLimit(rule,chapter,report) {
  const constraint=(rule.body.match(/[^。！？；\n]+/gu)||[]).find(s=>/只能|仅可|限用|最多|上限|禁止|严禁|不得|不能/u.test(s))
  if(!constraint) return
  const mentions=[...chapter.manuscript.matchAll(/[^。！？；\n]+/gu)].filter(m=>m[0].includes(rule.title))
  const passage=mentions.find(m=>/再次|第[二三四五六七八九十\d]+次|再度|连续|用尽|耗尽/u.test(m[0]))||mentions[0]
  if(passage) report('world-limit-passage','check','正文使用了有明确限制的设定，请核对次数、资源或例外条件。',{
    chapterId:chapter.id,source:{type:'world',id:rule.id},start:passage.index,end:passage.index+passage[0].length,
    evidence:rule.title+' · 原文「'+sample(constraint)+'」 · 正文「'+sample(passage[0])+'」'})
}
const daylight=/日出|天亮|拂晓|白昼|白天/u
const night=/日落|入夜|天黑|夜间|夜里|夜晚|深夜|子夜/u
const timeOfDay=text=>{
  const start=text.match(/日出|天亮|拂晓|白昼|白天|日落|入夜|天黑|夜间|夜里|夜晚|深夜|子夜/u)
  if(!start || /^(?:之|以)?前/u.test(text.slice(start.index+start[0].length))) return ''
  return night.test(start[0])?'night':daylight.test(start[0])?'day':''
}

// Require the same named subject, time of day, and an explicitly mandatory
// rule. Free indirect speech and conditional prose require author judgment.
function checkDoorRule(record,chapter,report) {
  if(!record.title || !chapter.manuscript.includes(record.title)) return
  const rules=[]
  for(const sentence of record.body.match(/[^。！？；\n]+/gu)||[]) {
    const rule=sentence.match(/(?:必须|务必|一律|应当|须要|须)(?:保持)?(闭门|关门|关闭|紧闭|开门|开启|敞开)/u)
    if(!rule || /(?:并非|无须|不必|不|未)$/u.test(sentence.slice(0,rule.index))) continue
    const time=timeOfDay(sentence.slice(0,rule.index))
    if(time) rules.push({time,open:/开门|开启|敞开/u.test(rule[1]),quote:sample(sentence)})
  }
  if(!rules.length) return
  for(const match of chapter.manuscript.matchAll(/[^。！？；\n]+/gu)) {
    const text=match[0],pos=text.indexOf(record.title)
    if(pos<0 || /[「」“”"『』？?]|如果|假如|据说|传闻|或许|仿佛|难道|是否/u.test(text)) continue
    const state=text.slice(pos+record.title.length).match(/^(?:却|仍然|仍旧|仍|依然|依旧|照常|始终|已经|已|正|还|又|大)*(开着|开启|打开|敞开|关着|紧闭|关闭|闭着)/u)
    if(!state) continue
    const time=timeOfDay(text.slice(0,pos)),open=/开/u.test(state[1])
    const rule=rules.find(rule=>rule.time===time && rule.open!==open)
    if(rule) report('world-rule-state','conflict','正文中的开闭状态与同时段的世界书规定相反，请核对这是否是有意安排的例外。',{
      chapterId:chapter.id,source:{type:'world',id:record.id},start:match.index+pos,end:match.index+pos+record.title.length+state[0].length,
      evidence:record.title+' · 规定「'+rule.quote+'」 · 正文「'+sample(text)+'」'})
  }
}

function checkOpenThreads(book,graph,chapters,occurrences,chapter,nodeId,report) {
  const threads=graph.nodes.filter(node=>/^(?:伏笔|支线|悬念)(?:卡|剧情)?$/u.test(node.kind) || /^(?:伏笔|支线|悬念)[：:]/u.test(node.title))
  if(!threads.length || !book.modules.plots) return
  const contexts=chapterEvidenceContexts(book,graph),nodes=makeIndex(graph.nodes)
  const chapterIndex=new Map(chapters.map((c,i)=>[c.id,i]))
  const target=chapter?chapterIndex.get(chapter.id):chapters.length-1
  const progress=new Map()
  for(const edge of graph.edges) {
    if(edge.status!=='confirmed' || contexts.get(edge.id).proposed || ['discarded','idea','planned'].includes(occurrences.get(edge.id))) continue
    const resolved=/回收|收束|解开|解决|揭晓|完结/u.test(edge.label)
    if(!resolved && !/推进|进展|跟进|呼应/u.test(edge.label)) continue
    for(const [a,b] of [[edge.from,edge.to],[edge.to,edge.from]]) register(progress,a,{item:nodes.get(b),resolved})
  }
  function placement(item) {
    const ctx=contexts.get(item.id)
    if(item.status!=='confirmed' || ctx.proposed || ctx.ambiguousChapter || ctx.chapters.size!==1 ||
       ['discarded','idea','planned'].includes(occurrences.get(item.id))) return
    const i=chapterIndex.get([...ctx.chapters][0])
    if(i!==undefined && (occurrences.get(item.id)==='occurred' || chapters[i].manuscript.trim())) return i
  }
  for(const thread of threads) {
    if(nodeId && thread.id!==nodeId) continue
    let last=placement(thread),resolved=false
    if(last===undefined || last>=target) continue
    for(const next of progress.get(thread.id)||[]) {
      const i=placement(next.item)
      if(i===undefined || i>target) continue
      if(next.resolved) resolved=true
      last=Math.max(last,i)
    }
    if(resolved) continue
    const elapsed=chapters.slice(last+1,target+1).filter(c=>c.manuscript.trim()).length
    if(elapsed>=3) report('open-thread','check','这条伏笔或支线已连续 '+elapsed+' 个有正文的章节没有记录进展，请核对是否需要推进或回收。',{
      id:thread.id,chapterId:chapters[last].id,evidence:thread.title+' · 最近记录「'+chapters[last].title+'」 · 按目录核对至「'+chapters[target].title+'」'})
  }
}

function findingKey(values) {
  const text = JSON.stringify(values)
  let hash = 2166136261
  for (let i=0;i<text.length;i++) hash = Math.imul(hash ^ text.charCodeAt(i),16777619)
  return 'review-'+(hash>>>0).toString(36)
}

export function normalizeNarrativeExceptions(raw) {
  if (raw == null) return {}
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('创作审查例外记录无效。')
  const entries = Object.entries(raw)
  if (entries.length > 2000 || entries.some(([key,reason]) => !/^review-[a-z0-9]+$/u.test(key) || typeof reason !== 'string' || !reason.trim() || reason.length > 1000)) {
    throw new Error('审查例外需要有效编号和 1000 字符以内的理由。')
  }
  return Object.fromEntries(entries)
}

export function setNarrativeException(book,key,reason) {
  if (!/^review-[a-z0-9]+$/u.test(key) || typeof reason !== 'string') throw new Error('请指定审查项及理由。')
  const entries = normalizeNarrativeExceptions(book.canvasReviewExceptions)
  if (reason.trim()) entries[key] = reason.trim()
  else delete entries[key]
  book.canvasReviewExceptions = normalizeNarrativeExceptions(entries)
}

const makeIndex = rows => new Map(rows.map(item=>[item.id,item]))
function register(map,key,id) {
  if (!key) return
  if (!map.has(key)) map.set(key,[])
  map.get(key).push(id)
}

// Only a directed, authored prerequisite and two comparable story dates
// establish a contradiction. Narrative order alone is never evidence here.
export function chronologyConflicts(book, graph, occurrences=canvasOccurrenceScope(graph)) {
  const nodes=makeIndex(graph.nodes),marks=chapterOrderMarks(book), conflicts=[]
  const contexts=chapterEvidenceContexts(book,graph), dates=new Map(), downstream=new Map()
  const livePrerequisites=new Map()
  const people=arcPeople(book),names=new Map()
  for(const [id,name] of people) names.set(name,names.has(name)?null:id)
  function person(value) {
    return people.has(value)?value:nodes.get(value)?.source?.type==='characters'?nodes.get(value).source.id:names.get(value)
  }
  const blocked=new Set()
  const date=node=>{
    if(dates.has(node.id)) return dates.get(node.id)
    let chapterId=node.timing?.chapterId || (node.source?.type==='chapters'?node.source.id:'')
    if(!chapterId) {
      const owner=contexts.get(node.id)
      if(!owner.ambiguousChapter && owner.chapters.size===1) [chapterId]=owner.chapters
    }
    const explicit=node.timing?.storyOrder
    const value={chapterId,span:explicit ? [explicit,explicit] : marks.get(chapterId)?.storyOrder}
    dates.set(node.id,value)
    return value
  }
  function flag(link,origin,inherited=false) {
    const source=date(origin),target=date(link.dependent)
    blocked.add(link.dependent.id)
    conflicts.push({edgeId:link.edge.id,dependentId:link.dependent.id,prerequisiteId:origin.id,chapterId:target.chapterId,
      prerequisiteChapterId:source.chapterId,prerequisiteTime:source.span?.[0],actionTime:target.span?.[1],inherited,
      message:inherited?'行动所依赖的上游事件尚不能成立，写作取材已暂缓引用该行动。':'行动早于它所依赖的事件，写作取材已暂缓引用该行动。'})
  }
  for(const edge of graph.edges) {
    const ends=prerequisiteEnds(edge)
    if(!ends || edge.status==='proposed' || edge.timing?.occurrence==='discarded') continue
    const prerequisite=nodes.get(ends[0]),dependent=nodes.get(ends[1])
    if(contexts.get(dependent.id)?.proposed || occurrences.get(dependent.id)==='discarded') continue
    register(livePrerequisites,dependent.id,prerequisite.id)
    const link={edge,dependent}
    register(downstream,prerequisite.id,link)
    const source=date(prerequisite),target=date(dependent)
    if(contexts.get(prerequisite.id)?.proposed || ['planned','idea','discarded'].includes(occurrences.get(prerequisite.id))) {
      blocked.add(dependent.id)
      conflicts.push({edgeId:edge.id,dependentId:dependent.id,prerequisiteId:prerequisite.id,chapterId:target.chapterId,prerequisiteChapterId:source.chapterId,
        message:'行动所依赖的前提尚未成立或已废弃，写作取材已暂缓引用该行动。'})
      continue
    }
    // Causing someone else's action is legitimate. An explicitly knowledge-
    // based action, however, needs a source its named actor could draw on.
    const who=person(dependent.arc?.actor),holder=person(prerequisite.timing?.holder)
    if(who && dependent.timing?.knowledge!=='character' &&
      /据此行动|依据|依赖|基于|取决于/u.test(edge.label) &&
      (prerequisite.timing?.knowledge==='reader' ||
       prerequisite.timing?.knowledge==='character' && holder && holder!==who)) {
      blocked.add(dependent.id)
      conflicts.push({edgeId:edge.id,dependentId:dependent.id,prerequisiteId:prerequisite.id,chapterId:target.chapterId,
        prerequisiteChapterId:source.chapterId,message:'行动者与这项知识的持有人不符，或依据仅面向读者。请补充行动者的获知记录并连接到该行动。'})
      continue
    }
    if(!source.span||!target.span||source.span[0]<=target.span[1]) continue
    flag(link,prerequisite)
  }
  for(const node of graph.nodes) for(const p of node.missingPrerequisites||[]) {
    if(occurrences.get(node.id)==='discarded' || livePrerequisites.get(node.id)?.includes(p.id)) continue
    blocked.add(node.id)
    conflicts.push({edgeId:node.id,dependentId:node.id,prerequisiteId:p.id,prerequisiteTitle:p.title,chapterId:date(node).chapterId,
      message:'行动原本依赖的前提卡片已删除。请恢复前提、重建关联，或在行动卡中确认解除依赖。'})
  }
  // Visit each reachable node from its latest dated prerequisite first. This
  // catches a dated cause and effect even when intervening links are undated.
  const dated=[...dates].filter(([,v])=>v.span).sort((a,b)=>b[1].span[0]-a[1].span[0])
  const seen=new Set()
  for(const [origin,time] of dated) {
    if(seen.has(origin)) continue
    const queue=[origin]
    seen.add(origin)
    for(let at=0;at<queue.length;at++) for(const link of downstream.get(queue[at])||[]) {
      const id=link.dependent.id
      if(seen.has(id)) continue
      seen.add(id); queue.push(id)
      if(!blocked.has(id) && date(link.dependent).span?.[1]<time.span[0]) flag(link,nodes.get(origin),true)
    }
  }
  // A later action cannot use an invalid relay even if its own timestamp is
  // after the original discovery. Set iteration also terminates on cycles.
  for(const id of blocked) for(const link of downstream.get(id)||[]) {
    if(!blocked.has(link.dependent.id)) flag(link,nodes.get(id),true)
  }
  return conflicts
}

export function reviewNarrative(book,{chapterId='',nodeId='',mode='before'} = {}) {
  if (!modes.includes(mode)) throw new Error('请选择创作前、创作后、变更影响或全局复核。')
  const graph = normalizeCanvas(book.canvas)
  const occurrences=canvasOccurrenceScope(graph)
  const chapters = timeline(book), chapterById=makeIndex(chapters)
  const compare = chapterClock(book,chapters)
  const chapter = chapterById.get(chapterId)
  if (chapterId && !chapter) throw new Error('本书中找不到所选章节。')
  const nodes=makeIndex(graph.nodes),edges=makeIndex(graph.edges)
  if (nodeId && !nodes.has(nodeId) && !edges.has(nodeId)) throw new Error('画布中找不到所选卡片或连线。')
  const records = Object.fromEntries(Object.entries(book.records).map(([type,rows])=>[type,makeIndex(rows)]))
  const children=new Map(), incident=new Map(), anchors=new Map()
  for (const n of graph.nodes) {
    register(children,n.parentId,n.id); register(children,n.spaceId,n.id)
    if (n.source?.type === 'chapters') register(anchors,n.source.id,n.id)
  }
  for (const e of graph.edges) { register(incident,e.from,e.id); register(incident,e.to,e.id) }
  const exceptions=normalizeNarrativeExceptions(book.canvasReviewExceptions)
  const output=new Map()
  let limited=false
  function report(code,type,message,details={}) {
    if (output.size >= maxResults) { limited=true; return }
    const key=findingKey([code,details.id,details.chapterId,details.start,details.evidence,message])
    const reason=exceptions[key]
    output.set(key,{key,type:reason?'exception':type,message,...details,...(reason?{originalType:type,exceptionReason:reason}:{})})
  }
  const contextual = !nodeId && !chapter && mode!=='global'
  if (contextual) {
    report('scope','missing','请选择章节或卡片，再检查对应范围。',{evidence:'当前没有审查对象。'})
    return [...output.values()]
  }
  const scope=new Set(nodeId?[nodeId]:chapter?[...(anchors.get(chapter.id)||[])]:[...nodes.keys(),...edges.keys()])
  const linked=new Set()
  for (const key of scope) {
    for (const child of children.get(key) || []) scope.add(child)
    if (nodes.has(key)) for (const edge of incident.get(key) || []) scope.add(edge)
    if (edges.has(key)) {const edge=edges.get(key);linked.add(edge.from);linked.add(edge.to)}
  }
  const included = new Set([...scope,...linked])
  if (mode!=='impact') for(const conflict of chronologyConflicts(book,graph,occurrences)) {
    if(mode!=='global' && !included.has(conflict.edgeId) && chapterId!==conflict.chapterId && chapterId!==conflict.prerequisiteChapterId) continue
    report('cross-order','conflict',conflict.message,{id:conflict.edgeId,chapterId:conflict.chapterId,
      evidence:nodes.get(conflict.dependentId).title+(conflict.actionTime?'（故事顺序 '+conflict.actionTime+'）':'')+
        (conflict.inherited?' 的上游依据需复核，关联「':' 依赖「')+(nodes.get(conflict.prerequisiteId)?.title||conflict.prerequisiteTitle)+'」'+
        (conflict.prerequisiteTime?'（故事顺序 '+conflict.prerequisiteTime+'）':'')})
  }
  const targets = chapter ? [chapter] : nodeId ? [] : chapters
  if(mode!=='impact') checkOpenThreads(book,graph,chapters,occurrences,chapter,nodeId,report)
  if (mode==='before' || mode==='global') for (const item of targets) {
    if (output.size >= maxResults) {limited=true;break}
    const details={chapterId:item.id}
    if (!item.scene?.region?.trim()) report('region','missing','尚未填写场景地点，按地区触发的世界书需要作者指定地点。',{...details,evidence:item.title+' · 地点字段为空'})
    if (!item.scene?.brief?.trim()) report('brief','missing','本章写作要求为空，可补充本章目标或视角。',{...details,evidence:item.title+' · 写作要求为空'})
    if (!anchors.get(item.id)?.length) report('anchor','suggestion','如需按章检索画布，请将此章作为来源加入剧情线。',{...details,evidence:item.title+' · 画布没有引用此章的卡片'})
    if (!book.modules.skills || !book.records.skills.some(s=>s.enabled && !item.muted?.skills?.includes(s.id))) report('skill','check','当前章没有会加载的写作 Skill。',{...details,evidence:item.title+' · 模块、条目开关及本章暂停项'})
  }
  if (mode==='after' || mode==='global') for (const item of targets) {
    if (!item.manuscript.trim()) report('draft','missing','本章正文为空，尚无可对照的文字。',{chapterId:item.id,evidence:item.title+' · 正文 0 字符'})
    else {
      reviewProse(item,book.modules.skills?book.records.skills.filter(s=>s.enabled&&!item.muted?.skills?.includes(s.id)):[],report)
      if(book.modules.world) for(const rule of book.records.world) {
        if(!rule.enabled || item.muted?.world?.includes(rule.id) || !rule.title || !item.manuscript.includes(rule.title)) continue
        const current=effectiveRecord(book,'world',rule,item,chapters,compare)
        checkDoorRule(current,item,report)
        reviewWorldLimit(current,item,report)
      }
    }
  }
  if (chapter && ['before','after'].includes(mode)) {
    for (const skill of book.records.skills) {
      if (!book.modules.skills || !skill.enabled || chapter.muted?.skills?.includes(skill.id)) continue
      report('style','check',mode==='after'?'可对照此章的写作 Skill 复读正文措辞和视角。':'核对本章启用的写作方法。',{
        chapterId:chapter.id,source:{type:'skills',id:skill.id},evidence:skill.title+' · '+sample(skill.body)})
    }
  }
  for (const key of included) {
    if (output.size>=maxResults) {limited=true;break}
    const node=nodes.get(key), edge=edges.get(key), item=node || edge
    if (!item) continue
    const title=node?.title || edge.label
    const info={id:key,...(chapter?{chapterId:chapter.id}:{})}
    if (mode!=='impact') {
      const time=item.timing
      const occurrence=occurrences.get(item.id)
      if (occurrence==='discarded') continue
      if (time?.occurrence==='occurred' && occurrence!=='occurred') report('planned-owner','conflict','此项写为已发生，但所属范围仍处于构思或计划中。请核对生效范围。',{...info,evidence:title+' · 本项已发生 · 所属范围'+occurrenceLabels[occurrence]})
      if (item.status==='confirmed' && time?.knowledge && occurrence!=='occurred') {
        report('occurrence-check','check','作者已认可这项安排。作为既有知识使用前，请核对正文中是否已经发生。',{...info,evidence:title+' · '+(occurrenceLabels[occurrence] || '发生进度未标记')})
      }
      if (time?.chapterId && !chapterById.has(time.chapterId)) report('missing-stage','missing','这项内容的生效章节已缺失，请核对章节归档。',{...info,evidence:title+' · '+time.chapterId})
      else if (chapter && time?.chapterId && compare(time,chapter.id)>0) report('later','check','按本章时间尚不能确认此项已生效，写作时应核对知情边界。',{...info,evidence:title+' · 生效于「'+chapterById.get(time.chapterId).title+'」'})
      if (time?.knowledge==='character' && !time.holder?.trim()) report('holder','missing','设置了人物知识范围，请指定对应人物。',{...info,evidence:title+' · 人物知识字段'})
      if (node?.source && node.source.type!=='world_sources') {
        const {type,id}=node.source
        const source=type==='chapters' ? chapterById.get(id) : records[type]?.get(id)
        if (!source) report('source','missing','卡片引用的书内资料当前不可用，请核对归档或更新引用。',{...info,evidence:title+' · '+type+'/'+id})
        else if (chapter && mode==='before' && type==='characters') {
          const current=effectiveRecord(book,type,source,chapter,chapters,compare)
          report('motivation','check','请依据本章有效的角色资料核对目标、资源和可知信息。',{...info,source:{type,id},
            evidence:source.title+' · '+(current.stageChapter?'阶段「'+current.stageChapter+'」':'基础角色卡')})
        }
        else if (chapter && ['characters','world'].includes(type) && (mode==='after' || mode==='global') && source.title.trim()) {
          const start=chapter.manuscript.indexOf(source.title)
          if (start>=0) {
            const current=effectiveRecord(book,type,source,chapter,chapters,compare)
            report('stage-mention','check','正文使用了这个名称，请对照此章有效的资料与人物知情范围。',{...info,start,end:start+source.title.length,source:{type,id},
              evidence:source.title+' · '+(current.stageChapter?'阶段「'+current.stageChapter+'」':'基础资料')+' · '+sample(current.body)})
          }
        }
      }
      if (edge && beforeRelations.has(edge.label.trim()) && ['forward','reverse'].includes(edge.direction)) {
        const [a,b]=(edge.direction==='reverse'?[edge.to,edge.from]:[edge.from,edge.to]).map(id=>nodes.get(id))
        if (a.timing?.storyOrder && b.timing?.storyOrder && a.timing.chapterId===b.timing.chapterId && a.timing.storyOrder>=b.timing.storyOrder) {
          report('order-conflict','conflict','“先于”连线的方向与填写的故事顺序冲突。',{...info,evidence:a.title+'（'+a.timing.storyOrder+'）先于'+b.title+'（'+b.timing.storyOrder+'）'})
        }
      }
    }
  }
  if (mode==='impact') {
    const seeds = nodeId ? [nodeId] : anchors.get(chapterId) || []
    const seen=new Set(seeds), queue=[...seeds]
    for (let at=0;at<queue.length;at++) {
      if (output.size>=maxResults) {limited=true;break}
      const id=queue[at]
      const own=edges.get(id)
      const neighbors=own?[own.from,own.to]:[]
      for (const edgeId of incident.get(id)||[]) {
        const e=edges.get(edgeId)
        if (e.kind!=='module' && !dependencies(e.label)) continue
        if (e.kind!=='module' && ['forward','reverse'].includes(e.direction)) {
          const tail = e.direction==='reverse' ? e.to : e.from
          const changedIsPrerequisite = pointsToPrerequisite.test(e.label) ? tail!==id : tail===id
          if (!changedIsPrerequisite) continue
        }
        const other=e.from===id?e.to:e.from
        neighbors.push(other)
        report('dependency','check','修改前请复核此关联的另一端及共享内容。',{id:edgeId,chapterId:chapterId||undefined,evidence:nodes.get(e.from).title+' · '+e.label+' · '+nodes.get(e.to).title})
      }
      for (const child of children.get(id)||[]) {
        neighbors.push(child)
        report('contained','check','此卡片或子画布由所选内容包含，修改层级时应一并检查。',{id:child,chapterId:chapterId||undefined,evidence:nodes.get(child)?.title || child})
      }
      for (const other of neighbors) if (!seen.has(other)) {seen.add(other);queue.push(other)}
    }
    const node=nodes.get(nodeId)
    if (node?.source && ['characters','world'].includes(node.source.type) && chapter) {
      const {type,id}=node.source
      const stages=(book.stages[type]||[]).filter(stage=>stage.recordId===id && stage.chapterId!==chapter.id)
      for (const target of chapters) {
        const distance=compare({chapterId:chapter.id},target.id)
        if (target.id===chapter.id || distance>0) continue
        if (stages.some(stage=>{const next=compare(stage,target.id);return next<=0 && next>=distance})) continue
        report('inherits','check','若修改此章的阶段资料，此章仍沿用该阶段。',{id:nodeId,chapterId:target.id,evidence:node.title+' · '+chapter.title+' 至 '+target.title})
      }
    }
  }
  if (limited) output.set('limit',{key:'review-limit',type:'suggestion',message:'当前范围结果较多，请指定单章或卡片继续核查。',evidence:'本次最多展示 '+maxResults+' 项。'})
  return [...output.values()]
}
