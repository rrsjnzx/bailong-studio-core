import { applyCanvas, canvasOccurrenceScope, canvasSources, normalizeCanvas, occurrenceLabels } from './canvas-model.js'
import { newRecord, plotKinds } from './model.js'
import { makeChapter, selectChapter } from './books.js'
import { arcPassage } from './volume-arc.js'

const targets = ['world', 'plots', 'characters', 'chapters']
const sourceTypes = [...targets, 'skills', 'world_sources']
const encoder = new TextEncoder()
const prepared = new WeakMap()
const empty = () => ({ version:1, imports:[], exports:[] })
const same = (a,b) => a?.type === b?.type && a?.id === b?.id && (a?.chapterId||'') === (b?.chapterId||'')

export function fragmentOrigins(book, withSamples=false) {
  const origins = new Map()
  for (const link of book.canvasTextLinks?.imports || []) {
    for (const part of link.parts) {
      const origin = {source:link.source,start:part.start,end:part.end}
      if (link.source.type==='chapters') origin.field='scene.brief'
      if (withSamples && typeof part.sample==='string') origin.sample=part.sample.slice(0,160)
      origins.set(part.nodeId,origin)
    }
  }
  return origins
}

function requireValue(condition, message) {
  if (!condition) throw new Error(message)
}

function string(value, limit = 220) {
  return typeof value === 'string' && value.length <= limit
}

function sourceValid(source) {
  return source && sourceTypes.includes(source.type) && string(source.id) && source.id.trim()
}

export function normalizeCanvasTextLinks(raw) {
  if (raw == null) return empty()
  const error = '画布与文字的对应记录无效。'
  requireValue(raw.version === 1 && Array.isArray(raw.imports) && Array.isArray(raw.exports),error)
  for (const link of raw.imports) {
    requireValue(sourceValid(link?.source) && string(link.rootId) && string(link.parentId) && string(link.spaceId) && Array.isArray(link.parts),error)
    for (const part of link.parts) {
      requireValue(string(part?.key) && string(part.nodeId) && string(part.anchor,500) && string(part.hash,64) &&
        Number.isSafeInteger(part.start) && Number.isSafeInteger(part.end) && part.start >= 0 && part.end >= part.start,error)
    }
  }
  for (const link of raw.exports) {
    requireValue(link && targets.includes(link.type) && string(link.recordId) && Array.isArray(link.nodeIds) && link.nodeIds.every(id => string(id)) &&
      string(link.base,10_000_000) && Number.isSafeInteger(link.start) && link.start >= 0,error)
    if (link.sections) requireValue(Array.isArray(link.sections) && link.sections.every(p=>link.nodeIds.includes(p?.id) &&
      string(p.title,500) && string(p.body,10_000_000) && string(p.scope,2400)),error)
    if (link.suffix !== undefined) requireValue(string(link.suffix,1024),error)
    if (link.prefix !== undefined) requireValue(string(link.prefix,1024),error)
    if (link.uncertainPrefix !== undefined) requireValue(string(link.uncertainPrefix,1024),error)
  }
  return structuredClone(raw)
}

async function hash(value) {
  const buffer = await crypto.subtle.digest('SHA-256',encoder.encode(JSON.stringify(value)))
  return Array.from(new Uint8Array(buffer), v => v.toString(16).padStart(2,'0')).join('')
}

function bookStamp(book) {
  return JSON.stringify([book.id, book.canvas || null, book.canvasTextLinks || null, book.records,book.stages,
    (book.chapters || []).map(row => [row.id,row.title,row.scene?.brief,chapterBrief(book,row)])])
}

function chapterBrief(book,chapter) {
  return chapter.id===book.activeChapter && typeof book.project?.brief==='string' ? book.project.brief : chapter.scene?.brief || ''
}

function unusedId(prefix, digest, taken) {
  const base = prefix + digest.slice(0,32)
  let id = base, suffix = 1
  while (taken.has(id)) id = base + '-' + suffix++
  taken.add(id)
  return id
}

const heading = /^(?:#{1,6}\s+(.+)|【([^】]{1,100})】\s*$|((?:第[一二三四五六七八九十百千零〇两\d]+[章节卷篇部]|[一二三四五六七八九十百零〇]+、|\d+(?:\.\d+)*[、.．]\s*)[^。！？；]{0,85})\s*$)/u

function headingText(line) {
  const match = line.trim().match(heading)
  return match && (match[1] || match[2] || match[3]).trim()
}

// Keep offsets in the units used by the full-text worldbook reader. Exact
// excerpts can still be traced to the original even after a card is rewritten.
function sections(text) {
  const lines = Array.from(text.matchAll(/[^\r\n]*(?:\r\n|\n|\r|$)/g)).filter(row => row[0].length)
  const starts = []
  let afterBlank = true, sawHeading = false
  for (const row of lines) {
    const line = row[0].trim()
    if (!line) { afterBlank = true; continue }
    const name = headingText(line)
    if (name || !starts.length || afterBlank && !sawHeading) starts.push({start:row.index,anchor:name || ''})
    if (name) sawHeading = true
    afterBlank = false
  }
  const result = []
  for (let index = 0; index < starts.length; index++) {
    const part = starts[index], last = starts[index+1]?.start ?? text.length
    let start = part.start
    while (start < last) {
      let end = last
      if (end - start > 2400) {
        end = start + 2400
        const candidate = text.slice(start + 1000,end)
        const split = Math.max(...['\n','。','！','？'].map(c => candidate.lastIndexOf(c)))
        if (split >= 0) end = start + 1001 + split
        if (/^[\uDC00-\uDFFF]/u.test(text.slice(end,end+1))) end--
      }
      const body = text.slice(start,end).trim()
      if (body) {
        const anchor = start === part.start ? part.anchor : ''
        const title = (anchor || Array.from(body.split(/[\r\n。！？]/u,1)[0]).slice(0,30).join('') || '资料片段').slice(0,150)
        result.push({start,end,anchor,title,body})
      }
      start = end
    }
  }
  return result
}

export async function locateCanvasFragment(text,ref){
  const found=[]
  for(const p of sections(text)){
    if(await hash([p.title,p.body])===ref.fragmentHash)found.push(p)
    if(found.length>1)break
  }
  return found.length===1?{start:found[0].start,end:found[0].end}:null
}

function matches(oldParts, parts) {
  const newToOld = new Map(), used = new Set(), uncertain = new Set()
  function matchBy(field) {
    const a = new Map(), b = new Map()
    function index(map,key,n) {
      if (!key) return
      if (map.has(key)) map.set(key,-1)
      else map.set(key,n)
    }
    oldParts.forEach((part,i) => { if (!used.has(i)) index(a,part[field],i) })
    parts.forEach((part,i) => { if (!newToOld.has(i)) index(b,part[field],i) })
    for (const [key,oi] of a) {
      const ni = b.get(key)
      if (oi >= 0 && ni >= 0) { newToOld.set(ni,oi); used.add(oi) }
    }
  }
  matchBy('hash')
  matchBy('anchor')
  for (let i=0; i<parts.length; i++) {
    if (!newToOld.has(i) && !used.has(i) && oldParts[i]?.hash===parts[i].hash) { newToOld.set(i,i); used.add(i) }
  }
  // A single changed paragraph between the same anchors can retain its card.
  // Multiple unmatched paragraphs have no reliable one-to-one correspondence.
  const unmatchedOld = oldParts.map((_,i)=>i).filter(i=>!used.has(i))
  const unmatchedNew = parts.map((_,i)=>i).filter(i=>!newToOld.has(i))
  if (oldParts.length === parts.length && unmatchedOld.length === 1 && unmatchedNew.length === 1 && unmatchedOld[0] === unmatchedNew[0]) {
    newToOld.set(unmatchedNew[0],unmatchedOld[0]); used.add(unmatchedOld[0])
  } else if (unmatchedOld.length) {
    for (const i of unmatchedNew) uncertain.add(i)
  }
  return { newToOld, used, uncertain }
}

const display = node => node ? node.title + '\n' + node.body : ''

async function prepare(book, view, work, stamp) {
  view.reviewKey = await hash([stamp,view])
  requireValue(stamp===bookStamp(book),'生成预览时资料有变动，请重新预览。')
  prepared.set(view,{...work,stamp})
  return view
}

export async function previewTextToCanvas(book, options) {
  const stamp = bookStamp(book)
  const { source, parentId = '', spaceId = '' } = options
  requireValue(sourceValid(source),'请选择有效的资料来源。')
  const external = source.type === 'world_sources'
  const original = external ? null : canvasSources(book).find(row=>same(row,source))
  requireValue(external || original,'在本书中找不到这份资料。')
  const title = options.title || original?.title
  const chapter = source.type==='chapters' && book.chapters.find(item=>item.id===source.id)
  const text = options.text ?? (chapter ? chapterBrief(book,chapter) : original?.body)
  requireValue(string(title,500) && title.trim() && typeof text === 'string' && text.trim(),'所选资料需要标题和可读取的原文。')
  const canvas = normalizeCanvas(book.canvas)
  const links = normalizeCanvasTextLinks(book.canvasTextLinks)
  const outgoing = links.exports.filter(row=>row.type===source.type && row.recordId===source.id)
  if (outgoing.length) return previewLinkedCards(book,canvas,outgoing,text,title,stamp)
  const parent = parentId && canvas.nodes.find(n=>n.id===parentId)
  requireValue(!parentId || parent,'找不到当前父卡片。')
  const scope = spaceId || parent?.spaceId || ''
  requireValue(!scope || canvas.edges.some(e=>e.id===scope && e.kind==='module'),'找不到目标关联画布。')
  const prior = links.imports.find(row=>same(row.source,source) && row.spaceId===scope && row.parentId===parentId)
  const existingRoot = canvas.nodes.find(n=>n.id===prior?.rootId) ||
    canvas.nodes.find(n=>n.parentId===parentId && n.spaceId===scope && same(n.source,source))
  const taken = new Set([...canvas.nodes,...canvas.edges].map(item=>item.id))
  const seed = [book.id,source.type,source.id,scope,parentId]
  const rootId = existingRoot?.id || prior?.rootId || unusedId('ct-source-',await hash(seed),taken)
  const parts = sections(text)
  const digests = await Promise.all(parts.map(part=>hash([part.title,part.body])))
  parts.forEach((part,i)=>{part.hash=digests[i]})
  const priorParts = prior?.parts || []
  const { newToOld, used, uncertain } = matches(priorParts,parts)
  const nodes = new Map(canvas.nodes.map(n=>[n.id,n]))
  const items = []
  for (const [i,part] of parts.entries()) {
    const previous = priorParts[newToOld.get(i)]
    const node = previous && nodes.get(previous.nodeId)
    const local = node && await hash([node.title,node.body])
    let action = 'add', reason = '在资料卡片内建立子卡片。'
    if (uncertain.has(i)) { action='conflict'; reason='旧片段与新版文字的对应关系不明确。确认后新增这一片段，旧卡片会保留。' }
    else if (previous) {
      if (!node) { action='conflict'; reason='对应卡片已被移除，重新建立需要确认。' }
      else if (node.parentId !== rootId || node.spaceId !== scope) { action='conflict'; reason='卡片已移动，更新只改正文和标题。' }
      else if (local === part.hash || previous.hash === part.hash) { action='keep'; reason=local===part.hash ? '文字与卡片一致。' : '原文未变，保留卡片编辑。' }
      else if (local === (previous.cardHash||previous.hash)) { action='update'; reason='来源已修订，卡片仍是上次同步的文字。' }
      else { action='conflict'; reason='两侧都改过这段文字，请比较后决定。' }
    }
    const slotHash = await hash([...seed,i,part.hash])
    const key = previous?.key || 'part-'+slotHash
    part.mapping = { key,nodeId:previous?.nodeId || unusedId('ct-part-',slotHash,taken),anchor:part.anchor,hash:part.hash,start:part.start,end:part.end,
      ...(external?{sample:text.slice(part.start,Math.min(part.start+160,part.end))}:{}),
      ...(action==='keep' && previous?.cardHash ? {cardHash:previous.cardHash}:{}) }
    items.push({key,title:part.title,action,before:display(node),after:display(part),reason,start:part.start,end:part.end})
  }
  for (const [i,p] of priorParts.entries()) if (!used.has(i)) {
    const node = nodes.get(p.nodeId)
    items.push({key:p.key,title:node?.title || '原对应片段',action:'orphan',before:display(node),after:'',reason:'新版原文中无法定位该片段，已有卡片和编辑将保留。'})
  }
  const view = {kind:'import',title,items,rootId}
  return prepare(book,view,{ source:{...source},title,rootId,existingRoot:!!existingRoot, parentId,spaceId:scope,
    lane:original?.lane || 'world', category:original?.kind || '世界书原文',parts,
    oldLink:prior,actions:new Map(items.map(({key,action})=>[key,action])) },stamp)
}

function scopeText(item,book,occurrence) {
  const tags = []
  if (item.status==='plan') tags.push('计划')
  if (item.status==='proposed') tags.push('待确认提案')
  if (occurrence) tags.push((occurrence!==item.timing?.occurrence?'所属范围 · ':'')+occurrenceLabels[occurrence])
  if (item.timing?.chapterId) tags.push('生效于'+(book.chapters?.find(c=>c.id===item.timing.chapterId)?.title || '原指定章节'))
  if (item.timing?.knowledge==='character') tags.push((item.timing.holder || '人物')+'的认知')
  if (item.timing?.knowledge==='reader') tags.push(occurrence==='occurred'?'读者已知':'读者信息范围')
  return tags.length ? '〔'+tags.join(' · ')+'〕' : ''
}

function cleanCardBody(title, body) {
  const text=body.trim(), first=text.split(/[\r\n]/u,1)[0]
  return headingText(first)===title ? text.slice(first.length).trim() : text
}

function relationHeading(edge,labels) {
  const from=labels.get(edge.from),to=labels.get(edge.to)
  const ends=edge.direction==='reverse'?to+' → '+from:from+({both:' ↔ ',none:' — ',forward:' → '}[edge.direction])+to
  return ends+'（'+(edge.label||'关联')+'）'
}

async function renderSelection(nodes, edges, book, occurrences, readOriginal, origins) {
  const selected = new Set(nodes.map(n=>n.id))
  const labels = new Map(book.canvas.nodes.map(n=>[n.id,n.title]))
  const paragraphs = nodes.map(n=>{
    const content = cleanCardBody(n.title,n.body)
    return {item:n,text:['## '+n.title,scopeText(n,book,occurrences.get(n.id)),content].filter(Boolean).join('\n')}
  })
  const relations = edges.map(e=>{
    const from = labels.get(e.from), to = labels.get(e.to)
    return {item:e,text:[relationHeading(e,labels),scopeText(e,book,occurrences.get(e.id)),e.body,arcPassage(e),selected.has(e.from) && e.notes?.from && from+'侧备注 · '+e.notes.from,selected.has(e.to) && e.notes?.to && to+'侧备注 · '+e.notes.to].filter(Boolean).join('\n')}
  })
  const localSources=canvasSources(book,nodes.some(n=>n.source?.chapterId))
  for(const node of nodes) {
    const arc=arcPassage(node)
    if(arc) relations.push({item:node,text:'「'+node.title+'」的经历\n'+arc})
    if(!node.body.trim() && node.source) {
      let raw
      if(node.source.type==='world_sources') {
        requireValue(typeof readOriginal==='function','需读取此卡引用的世界书原件。')
        raw=await readOriginal(node.source.id)
      } else raw=localSources.find(item=>same(item,node.source))?.body
      if(raw) relations.push({item:node,text:'「'+node.title+'」的来源原文\n'+raw.trim()})
    }
  }
  let result=''
  const added=new Map()
  function append({item,text},prefix) {
    result+=prefix
    const start=result.length
    result+=text
    if(!origins)return
    if(!added.has(item.id)){
      const row={id:item.id,title:item.title||item.label,spans:[]}
      added.set(item.id,row);(item.from?origins.edges:origins.nodes).push(row)
    }
    added.get(item.id).spans.push({start,end:result.length,sample:text.slice(0,220)})
  }
  for(const part of paragraphs)append(part,result?'\n\n':'')
  for(const [i,{item,text}] of relations.entries())append({item,text:text.replace(/^## /gm,'### ')},i?'\n\n':'\n\n## 关联\n')
  return result
}

// The exported sections retain their original card IDs. Changed headings are
// matched by the last synchronized content, then by a single unambiguous slot.
// A missing or ambiguous match leaves both author-owned versions intact.
function readHeadings(text) {
  const headings=[...text.matchAll(/^## ([^\r\n]+)[ \t]*\r?$/gm)]
  return headings.map((h,i)=>({title:h[1].trim(),start:h.index,
    raw:text.slice(h.index+h[0].length,headings[i+1]?.index??text.length).trim()}))
}

function splitScope(raw) {
  const scope=/^〔[^\n]*〕(?:\r?\n|$)/u.exec(raw)
  return {scope:scope?.[0].trim() || '',body:raw.slice(scope?.[0].length||0).trim()}
}

async function previewLinkedCards(book,canvas,links,text,title,stamp) {
  const byId=new Map(canvas.nodes.map(node=>[node.id,node])), items=[], edits=[], updates=[]
  const labels=new Map(canvas.nodes.map(n=>[n.id,n.title])), extraEdits=[]
  const taken=new Set([...byId.keys(),...canvas.edges.map(e=>e.id)])
  const allHeadings=readHeadings(text)
  for (const [index,link] of links.entries()) {
    const baseline=readHeadings(link.base)
    let sections=link.sections
    if(!sections) {
      // Older exports did not retain per-section IDs, and narration order may
      // differ from selection order. Only reuse IDs with a unique match.
      const ids=new Set(link.nodeIds)
      sections=baseline.filter(part=>part.title!=='关联'||link.nodeIds.some(id=>byId.get(id)?.title==='关联')).map(part=>{
        const named=[...ids].filter(id=>byId.get(id)?.title===part.title)
        if(named.length===1) ids.delete(named[0])
        return {id:named.length===1?named[0]:null,title:part.title,...splitScope(part.raw)}
      })
      const unknown=sections.filter(p=>!p.id)
      if(ids.size===1 && unknown.length===1) unknown[0].id=[...ids][0]
      if(sections.length!==link.nodeIds.length || sections.some(p=>!p.id)) {
        items.push({key:'uncertain-'+index,title,action:'orphan',before:'',after:'',reason:'旧版导出段落无法唯一对应原卡。请在原画布选区重新导出后同步。'})
        continue
      }
    }
    const exact=locate(link.base,text,link.start)
    const suffixAt=link.suffix ? text.lastIndexOf(link.suffix) : -1
    const prefixAt=link.prefix?locate(link.prefix,text,Math.max(0,link.start-link.prefix.length)):-1
    const start=link.start===0?0:prefixAt>=0?prefixAt+link.prefix.length:-1
    const entire=links.length===1 && start>=0 && (!link.suffix || suffixAt>=start)
    const region=entire?text.slice(start,link.suffix?suffixAt:text.length):null
    const unchanged=exact>=0 && (!entire || region===link.base)
    const sourceText=entire ? region : unchanged ? text.slice(exact,exact+link.base.length) : suffixAt>0 ? text.slice(0,suffixAt) : text
    const headings=entire || unchanged || suffixAt>0 ? readHeadings(sourceText) : allHeadings
    const nestedTitles=new Set(sections.flatMap(p=>readHeadings(p.body).map(q=>q.title)))
    const cardTitles=new Set(sections.map(p=>p.title))
    const top=headings.filter(p=>!nestedTitles.has(p.title)||cardTitles.has(p.title))
    const parsed=unchanged ? sections : top.map((part,i)=>{
      const end=top[i+1]?.start??sourceText.length
      const match=/^## [^\n]*(?:\n|$)/u.exec(sourceText.slice(part.start,end))
      const raw=sourceText.slice(part.start+(match?.[0].length||0),end).trim()
      return {...part,...splitScope(raw)}
    })
    const mapping=new Map(), used=new Set()
    for (const field of ['title','body']) {
      for (const [i,base] of sections.entries()) {
        if (mapping.has(i) || !base[field]) continue
        const found=parsed.flatMap((p,j)=>!used.has(j)&&p[field]===base[field]?[j]:[])
        if (found.length===1 && sections.filter((s,k)=>!mapping.has(k)&&s[field]===base[field]).length===1) {
          mapping.set(i,found[0]);used.add(found[0])
        }
      }
    }
    // With an exact number of sections and all other identities established,
    // a single renamed/rewritten section also has a unique correspondence.
    const missing=sections.flatMap((_,i)=>mapping.has(i)?[]:[i])
    const extra=parsed.flatMap((p,i)=>used.has(i)||p.title==='关联'?[]:[i])
    if(links.length===1 && missing.length===1 && extra.length===1) mapping.set(missing[0],extra[0])
    const claimed=new Set(mapping.values())
    if(!unchanged && entire) {
      for(const [j,part] of parsed.entries()) if(!claimed.has(j) && part.title!=='关联') {
        const id=unusedId('ct-extra-',await hash([book.id,link.type,link.recordId,j,part.title,part.body]),taken),key='extra-'+id
        const action=missing.some(i=>!mapping.has(i))?'orphan':'add'
        items.push({key,title:part.title,action,before:'',after:part.body,reason:action==='add'?'原文新增段落，采用后建立待确认卡片。':'此段可能对应改名的旧卡，请核对原文与已有卡片。'})
        if(action==='add') extraEdits.push({index,key,action,id,part})
      }
    }
    if(!unchanged && !cardTitles.has('关联')) {
      const oldRelation=baseline.find(p=>p.title==='关联')?.raw||''
      const newRelation=top.find(p=>p.title==='关联')?.raw||''
      if(oldRelation!==newRelation) {
        let compared=oldRelation
        const blocks=s=>s.split(/\r?\n\r?\n/u)
        const oldBlocks=blocks(oldRelation),newBlocks=blocks(newRelation)
        const linkedIds=new Set(link.nodeIds),edges=canvas.edges.filter(e=>linkedIds.has(e.from)&&linkedIds.has(e.to)),counts=new Map()
        for(const edge of edges) {const h=relationHeading(edge,labels);counts.set(h,(counts.get(h)||0)+1)}
        for(const edge of edges) {
          if(edge.arc||edge.notes.from||edge.notes.to) continue
          const header=relationHeading(edge,labels)
          if(counts.get(header)!==1) continue
          const matches=rows=>rows.filter(block=>block.split(/\r?\n/u,1)[0]===header)
          const old=matches(oldBlocks),next=matches(newBlocks)
          if(old.length!==1 || next.length!==1 || old[0]===next[0]) continue
          const before=splitScope(old[0].slice(header.length).trim()),after=splitScope(next[0].slice(header.length).trim())
          if(before.scope!==after.scope || [before.body,after.body].some(body=>/侧备注 · |^(?:行动|动机|状态变化)：/mu.test(body))) continue
          const key='relation-'+index+'-'+edge.id
          items.push({key,title:header,action:'conflict',before:edge.body,after:after.body,reason:'关联原文有改动。确认后仅更新这条线的共享正文，保留两端与方向。'})
          extraEdits.push({index,key,id:edge.id,action:'conflict',old:old[0],replacement:next[0],body:after.body})
          compared=compared.replace(old[0],()=>next[0])
        }
        if(compared!==newRelation) items.push({key:'review-relations-'+index,title:'关联原文待核对',action:'orphan',before:oldRelation,after:newRelation,
          reason:'关系端点、方向或附注无法唯一对应。请在画布核对连线，或从原文提出关系供确认。'})
      }
    }
    const mapped=[]
    for(const [i,base] of sections.entries()) {
      const key='linked-'+index+'-'+i, part=parsed[mapping.get(i)], node=byId.get(base.id)
      const local=node && cleanCardBody(node.title,node.body)
      let action='orphan',reason='无法确认对应的原卡或原段落，保留现有内容。'
      if (node && part) {
        if(part.scope!==base.scope) reason='文字中的阶段标记已改动。请在卡片的阶段设置中核对。'
        else if(part.body===base.body && part.title===base.title || part.body===local && part.title===node.title) {
          action='keep';reason='已对应原卡，保留未同步到文字的卡片编辑。'
        } else if(base.body===local && base.title===node.title) { action='update';reason='文字已修改，更新对应原卡。' }
        else { action='conflict';reason='文字与原卡均有编辑，请核对要保留的版本。' }
      }
      items.push({key,title:part?.title||base.title,action,before:display(node),after:part?part.title+'\n'+part.body:'',reason})
      edits.push({key,action,id:base.id,part,base})
      mapped.push(key)
    }
    updates.push({index,keys:mapped,link})
  }
  return prepare(book,{kind:'import',title,items,rootId:''},{edits,updates,extraEdits,text},stamp)
}

async function previewOriginal(book,link,target,nodes,occurrences,stamp) {
  const type=link.source.type
  const text=type==='chapters'?chapterBrief(book,target):target.body
  const parts=sections(text)
  for(const part of parts) part.hash=await hash([part.title,part.body])
  const {newToOld}=matches(link.parts,parts)
  const oldToNew=new Map([...newToOld].map(([n,o])=>[o,n]))
  const items=[],patches=[]
  for(const node of nodes) {
    const i=link.parts.findIndex(p=>p.nodeId===node.id),base=link.parts[i],current=parts[oldToNew.get(i)]
    const cardHash=await hash([node.title,node.body])
    if(!base) {
      const nl=text.match(/\r\n|\r|\n/u)?.[0] || '\n'
      const key='added-'+node.id, replacement=['## '+node.title,cleanCardBody(node.title,node.body)].filter(Boolean).join('\n').replace(/\r\n|\r|\n/gu,nl)
      const valid=sections(replacement).length===1
      items.push({key,title:node.title,action:valid?'add':'orphan',before:'',after:replacement,
        reason:valid?'这张卡片尚无原文段落，采用后将附加在原文末尾。':'卡片含多个独立段落，请分别核对后添加。'})
      if(valid) patches.push({key,nodeId:node.id,action:'add',replacement,cardHash})
      continue
    }
    let action='orphan',reason='无法确定原文的对应位置，将保留原件。',replacement=''
    if(current) {
      const hadTitle=!!current.anchor
      const value=cleanCardBody(node.title,node.body)
      const headingLine=current.body.split(/[\r\n]/,1)[0]
      const line=node.title===current.title ? headingLine : '## '+node.title
      const nl=current.body.match(/\r\n|\r|\n/u)?.[0] || text.match(/\r\n|\r|\n/u)?.[0] || '\n'
      replacement=(hadTitle || node.title!==current.title ? [line,value].filter(Boolean).join('\n') : node.body.trim()).replace(/\r\n|\r|\n/gu,nl)
      if(cardHash===(base.cardHash||base.hash) || replacement===current.body) {action='keep';reason='保留来源与已同步的文字。'}
      else if(current.hash===base.hash) {action='update';reason='原位更新此片段，保留原件中的其他文字。'}
      else {action='conflict';reason='原文与对应卡片均有改动，请选择要采用的文字。'}
    }
    items.push({key:base.key,title:node.title,action,before:current?.body||'',after:replacement,reason})
    patches.push({key:base.key,nodeId:node.id,i,current,action,replacement,cardHash})
  }
  const needsFactConfirmation=!['plots','chapters'].includes(type) && nodes.some(n=>n.status!=='confirmed'||n.timing?.chapterId||
    ['idea','planned'].includes(occurrences.get(n.id))||['character','reader'].includes(n.timing?.knowledge))
  return prepare(book,{kind:'export',title:target.title,recordId:target.id,needsFactConfirmation,items},
    {patches,link,text,parts,oldToNew,needsFactConfirmation},stamp)
}

function locate(base, body, expected) {
  if (body.slice(expected,expected+base.length) === base) return expected
  const found = body.indexOf(base)
  return found >= 0 && body.indexOf(base,found+base.length)<0 ? found : -1
}

// The saved outline is for the author. Canvas passages enter writing context
// individually, once their own chapter clock and the author's approval permit it.
export function authorWritingOutline(book, chapter) {
  const text=chapter?.scene?.brief || ''
  const links=(book.canvasTextLinks?.exports || []).filter(row=>row.type==='chapters' && row.recordId===chapter?.id && row.base)
  if(!links.length || !text) return {brief:text,notice:''}
  const cuts=[]
  let uncertain=false
  function unique(anchor) {
    if(!anchor) return -1
    const at=text.indexOf(anchor)
    return at>=0 && text.indexOf(anchor,at+1)<0 ? at : -1
  }
  function after(anchor) {
    const at=unique(anchor)
    return at<0 ? 0 : at+anchor.length
  }
  for(const link of links) {
    let first=-1
    for(let at=text.indexOf(link.base);at>=0;at=text.indexOf(link.base,at+link.base.length)) {
      if(first<0) first=at
      cuts.push([at,at+link.base.length])
    }
    if(first<0) {
      uncertain=true
      const start=after(link.prefix),right=unique(link.suffix)
      const end=right>=0 ? right : text.length
      cuts.push(start<=end ? [start,end] : [0,text.length])
    }
    if(link.uncertainPrefix!==undefined) {
      uncertain=true
      const start=after(link.uncertainPrefix)
      cuts.push([first>=0 && start<=first ? start : 0,first>=0 ? first : text.length])
    }
  }
  let cursor=0
  const kept=[]
  for(const [start,end] of cuts.sort((a,b)=>a[0]-b[0])) {
    if(start>cursor) kept.push(text.slice(cursor,start))
    cursor=Math.max(cursor,end)
  }
  kept.push(text.slice(cursor))
  return {brief:kept.map(part=>part.trim()).filter(Boolean).join('\n\n'),notice:uncertain ?
    '章纲中的画布段落已被编辑，暂时无法完整区分改稿与原卡。写作只使用可定位的作者文字与本次选用的卡片。原章纲仍可在章节内查看。' : ''}
}

export async function previewCanvasToText(book, options) {
  const stamp = bookStamp(book)
  const { type, nodeIds, recordId, title, plotKind, createChapter = false, volumeId = '' } = options
  requireValue(targets.includes(type),'目标类型应为世界书、剧情大纲、角色卡或已有章节的章纲。')
  requireValue(!createChapter || type==='chapters' && !recordId && typeof title==='string' && title.trim(),'新建章节需要独立的章名。')
  requireValue(!volumeId || createChapter && book.records.plots.some(p=>p.id===volumeId && p.kind==='volume'),'请选择本书的分卷。')
  requireValue(type!=='chapters' || createChapter || typeof recordId==='string' && recordId.trim(),'请选择要写入章纲的已有章节。')
  requireValue(plotKind===undefined || type==='plots' && typeof plotKind==='string' && Object.hasOwn(plotKinds,plotKind),'请选择有效的剧情层级。')
  requireValue(Array.isArray(nodeIds) && nodeIds.length,'请选择需要整理的卡片。')
  const canvas = normalizeCanvas(book.canvas)
  const byId = new Map(canvas.nodes.map(n=>[n.id,n]))
  const roots=[...new Set(nodeIds)].sort()
  const moduleEdges=new Set()
  const selected = new Set(nodeIds)
  if (options.includeDescendants!==false) {
    const children=new Map(), spaces=new Map(), portals=new Map()
    function add(map,key,value){if(!map.has(key)) map.set(key,[]);map.get(key).push(value)}
    for(const node of canvas.nodes){
      if(node.parentId) add(children,node.parentId,node.id)
      else if(node.spaceId) add(spaces,node.spaceId,node.id)
    }
    for(const edge of canvas.edges) if(edge.kind==='module') {
      add(portals,edge.from,edge.id);add(portals,edge.to,edge.id)
    }
    // A module entrance owns its shared child canvas, never the opposite endpoint.
    for(const id of selected) {
      for(const child of children.get(id)||[]) selected.add(child)
      for(const space of portals.get(id)||[]) if(!moduleEdges.has(space)) {
        moduleEdges.add(space)
        for(const child of spaces.get(space)||[]) selected.add(child)
      }
    }
  }
  const nodes = [...selected].map(id=>byId.get(id))
  requireValue(nodes.every(Boolean),'选区中有卡片已经移除。')
  const links = normalizeCanvasTextLinks(book.canvasTextLinks)
  const targetsInBook = type==='chapters' ? book.chapters : book.records[type]
  const candidates = links.exports.filter(row=>row.type===type && (recordId ? row.recordId===recordId :
    targetsInBook.some(r=>r.id===row.recordId && (!plotKind || r.kind===plotKind))))
  const creationId = createChapter ? 'ct-chapter-'+(await hash([book.id,title.trim(),volumeId,roots])).slice(0,32) : ''
  const previous = candidates.find(row=>(!creationId || row.recordId===creationId) && (options.includeDescendants!==false && JSON.stringify(row.scopeRoots)===JSON.stringify(roots) || row.nodeIds.length===selected.size && row.nodeIds.every(id=>selected.has(id))))
  const originals=links.imports.filter(row=>row.source.type===type && (!recordId||recordId===row.source.id) &&
    (roots.length===1 && roots[0]===row.rootId || nodes.every(n=>n.id===row.rootId || row.parts.some(p=>p.nodeId===n.id))))
  const original=originals.length===1 && originals[0]
  const originTarget=original && targetsInBook.find(row=>row.id===original.source.id && (!plotKind||row.kind===plotKind))
  if(!createChapter && !previous && originTarget && (recordId || !title?.trim() || title.trim()===originTarget.title)) {
    const occurrences=canvasOccurrenceScope(canvas)
    requireValue(nodes.every(n=>occurrences.get(n.id)!=='discarded'),'选区含已废弃的卡片。')
    return previewOriginal(book,original,originTarget,nodes.filter(n=>n.id!==original.rootId),occurrences,stamp)
  }
  const seed = [book.id,type,roots]
  if (plotKind && plotKind!=='story') seed.push(plotKind)
  const targetId = recordId || creationId || previous?.recordId || unusedId('ct-record-',await hash(seed),new Set(targetsInBook.map(row=>row.id)))
  const target = targetsInBook.find(row=>row.id===targetId)
  requireValue(!createChapter || !target || previous,'同一章的来源记录已经改变，请直接选择已有章节。')
  requireValue(!recordId || target,type==='chapters' ? '本书中找不到要写入章纲的章节。' : '找不到要更新的目标条目。')
  const name = type==='chapters' && target ? target.title : title?.trim() || target?.title || nodes[0].title
  requireValue(string(name,500) && name,'请填写目标标题。')
  const relations = canvas.edges.filter(e=>moduleEdges.has(e.id) || selected.has(e.from) && selected.has(e.to))
  const occurrences = canvasOccurrenceScope(canvas)
  requireValue(nodes.every(item=>occurrences.get(item.id)!=='discarded'),'选区含已废弃的卡片。请移出选区，或先恢复卡片的剧情状态。')
  const activeRelations = relations.filter(item=>occurrences.get(item.id)!=='discarded')
  const narrative = type==='plots' || type==='chapters'
  const ordered = narrative ? nodes.slice().sort((a,b)=>(a.timing?.narrativeOrder ?? Infinity)-(b.timing?.narrativeOrder ?? Infinity)) : nodes
  const origins=options.trackOrigins?{nodes:[],edges:[]}:null
  const generated = await renderSelection(ordered,activeRelations,book,occurrences,options.readOriginal,origins)
  const before = type==='chapters' && target ? chapterBrief(book,target) : target?.body || ''
  let start = previous ? locate(previous.base,before,previous.start) : -1
  let body = '', action = target ? 'update' : 'add'
  let reason = target ? '保留条目已有内容，加入从选区整理的段落。' : '创建新的文字条目。'
  if (createChapter && !target) reason='在目录中创建章节并保存这份章纲，可继续交给 AI 起草正文。'
  if (previous && start >= 0) {
    body = before.slice(0,start)+generated+before.slice(start+previous.base.length)
    action = body===before && name===target.title ? 'keep' : 'update'
    reason = '仅更新上次从画布整理的段落。'
  } else if (previous && previous.base===generated && name===target?.title) {
    action='keep'; reason='画布未改动，保留作者对条目的编辑。'; body=before
  } else {
    if (previous) {
      action='conflict'
      reason='作者改过上次整理的段落。确认后保留现有文字，并在末尾加入本次结果。'
    }
    const prefix = before && !before.endsWith('\n\n') ? '\n\n' : ''
    start = before.length+prefix.length
    body = before+prefix+generated
  }
  const needsFactConfirmation = !narrative && [...nodes,...activeRelations].some(item=>
    item.status!=='confirmed' || item.timing?.chapterId || ['idea','planned'].includes(occurrences.get(item.id)) || ['character','reader'].includes(item.timing?.knowledge))
  const key = targetId
  const layer = type==='plots' ? {plotKind:target?.kind || plotKind || 'story'} : {}
  const view = {kind:'export',type,title:name,recordId:targetId,...(origins?{origins}:{}),...(createChapter?{createChapter,volumeId}:{}),...layer,needsFactConfirmation,items:[{key,title:name,action,before,after:body,reason}]}
  const exportedSections=ordered.map(n=>({id:n.id,title:n.title,body:cleanCardBody(n.title,n.body),scope:scopeText(n,book,occurrences.get(n.id))}))
  const uncertainPrefix=previous?.uncertainPrefix ?? (previous && action==='conflict' ? previous.prefix || '' : undefined)
  return prepare(book,view,{ type,targetId,name,createChapter,volumeId,...layer,nodes:nodes.map(n=>n.id),scopeRoots:options.includeDescendants!==false?roots:undefined,sections:exportedSections,generated,body,start,action,needsFactConfirmation,uncertainPrefix },stamp)
}

function eligible(key,action,skips,overwrites) {
  return !skips.has(key) && (action==='add' || action==='update' || action==='conflict' && overwrites.has(key))
}

function importParts(book,links,work,skips,overwrites) {
  const operations = [], parts = [], touched = []
  const old = new Map((work.oldLink?.parts || []).map(p=>[p.key,p]))
  const current = new Map((book.canvas?.nodes || []).map(n=>[n.id,n]))
  for (const part of work.parts) {
    const { key,nodeId } = part.mapping
    const action = work.actions.get(key)
    if (eligible(key,action,skips,overwrites)) {
      const existing = current.get(nodeId)
      operations.push({op:'upsert_node',id:nodeId,title:part.title,body:part.body,...(existing?{}:{
        kind:'原文片段',lane:work.lane,status:work.lane==='plot'?'plan':'proposed',parentId:work.rootId,spaceId:work.spaceId,
        x:40+(parts.length%3)*310,y:40+Math.floor(parts.length/3)*170,
      })})
      touched.push(nodeId)
      parts.push(part.mapping)
    } else if (action==='keep' && !skips.has(key)) parts.push(part.mapping)
    else if (old.has(key)) parts.push(old.get(key))
    old.delete(key)
  }
  parts.push(...old.values())
  if (!parts.length) return {ids:[],changed:false}
  if (!work.existingRoot) {
    operations.unshift({op:'upsert_node',id:work.rootId,source:work.source,title:work.title,
      kind:work.category,lane:work.lane,parentId:work.parentId,spaceId:work.spaceId})
    touched.unshift(work.rootId)
  }
  const stage = {...book}
  for (let i=0; i<operations.length; i+=500) applyCanvas(stage,operations.slice(i,i+500))
  const mapping = {source:work.source,rootId:work.rootId,parentId:work.parentId,spaceId:work.spaceId,parts}
  const prior = links.imports.findIndex(row=>same(row.source,work.source) && row.spaceId===work.spaceId && row.parentId===work.parentId)
  if (prior===-1) links.imports.push(mapping)
  else if (!operations.length && JSON.stringify(links.imports[prior])===JSON.stringify(mapping)) return {ids:[],changed:false}
  else links.imports[prior]=mapping
  if (operations.length) book.canvas=stage.canvas
  book.canvasTextLinks=links
  return {ids:touched,rootId:work.rootId,changed:true}
}

export async function applyCanvasText(book,preview, options = {}) {
  const work = prepared.get(preview)
  requireValue(work && work.stamp===bookStamp(book),'资料或画布已变化，请重新预览后再应用。')
  const skips = new Set(options.skipKeys || []), overwrites = new Set(options.overwriteKeys || [])
  const links = normalizeCanvasTextLinks(book.canvasTextLinks)
  if(work.patches) {
    const approved=work.patches.filter(p=>eligible(p.key,p.action,skips,overwrites))
    if(!approved.length) return {ids:[],recordId:work.link.source.id,changed:false}
    requireValue(!work.needsFactConfirmation || options.confirmFacts===true,'写入基础资料前，请确认适用范围。')
    let text=work.text,shift=0
    const targetLink=links.imports.find(l=>l.rootId===work.link.rootId && same(l.source,work.link.source))
    const accepted=new Map(approved.filter(p=>p.current).map(p=>[p.i,p]))
    for(const [i,newIndex] of [...work.oldToNew].sort((a,b)=>a[1]-b[1])) {
      const fragment=work.parts[newIndex],edit=accepted.get(i),part=targetLink.parts[i]
      const start=fragment.start+shift,end=fragment.end+shift
      part.start=start;part.end=end
      if(!edit) continue
      const raw=text.slice(start,end),trimmed=raw.trim(),offset=raw.indexOf(trimmed)
      const replaced=raw.slice(0,offset)+edit.replacement+raw.slice(offset+trimmed.length)
      text=text.slice(0,start)+replaced+text.slice(end)
      shift+=replaced.length-raw.length
      const updated=sections(replaced)[0]
      if(!updated || sections(replaced).length!==1) throw Error('修订包含多个独立片段，请先调整卡片分段后同步。')
      Object.assign(part,{anchor:updated.anchor,end:start+replaced.length,hash:await hash([updated.title,updated.body]),cardHash:edit.cardHash})
    }
    for(const edit of approved.filter(p=>p.action==='add')) {
      const nl=text.match(/\r\n|\r|\n/u)?.[0] || '\n'
      const separator=!text || text.endsWith(nl+nl)?'':text.endsWith(nl)?nl:nl+nl
      const start=text.length+separator.length
      text+=separator+edit.replacement
      const part=sections(edit.replacement)[0]
      targetLink.parts.push({key:edit.key,nodeId:edit.nodeId,anchor:part.anchor,start,end:text.length,hash:await hash([part.title,part.body]),cardHash:edit.cardHash})
    }
    requireValue(work.stamp===bookStamp(book),'资料或画布已变化，请重新预览后再应用。')
    const {type,id}=work.link.source
    if(type==='chapters') {
      const chapter=book.chapters.find(c=>c.id===id)
      chapter.scene={...chapter.scene,brief:text}
      if(book.activeChapter===id) book.project={...book.project,brief:text}
    } else book.records={...book.records,[type]:book.records[type].map(r=>r.id===id?{...r,body:text}:r)}
    book.canvasTextLinks=links
    return {ids:approved.map(p=>p.nodeId),recordId:id,changed:true}
  }
  if (work.edits) {
    const ops=[], accepted=new Set()
    for(const edit of work.edits) {
      if (!eligible(edit.key,edit.action,skips,overwrites)) continue
      ops.push({op:'upsert_node',id:edit.id,title:edit.part.title,body:edit.part.body})
      accepted.add(edit.key)
    }
    for(const edit of work.extraEdits) {
      if(!eligible(edit.key,edit.action,skips,overwrites)) continue
      if(edit.action==='add') {
        const group=work.updates[edit.index].link
        const peers=book.canvas.nodes.filter(n=>group.nodeIds.includes(n.id))
        const sameSpace=peers.length && peers.every(n=>n.spaceId===peers[0].spaceId && n.parentId===peers[0].parentId)
        ops.push({op:'upsert_node',id:edit.id,title:edit.part.title,body:edit.part.body,status:'proposed',
          lane:['plots','chapters'].includes(group.type)?'plot':'world',x:32+(ops.length%3)*360,y:32+Math.floor(ops.length/3)*270,
          ...(sameSpace?{parentId:peers[0].parentId,spaceId:peers[0].spaceId}:{})})
      } else ops.push({op:'upsert_edge',id:edit.id,body:edit.body})
      accepted.add(edit.key)
    }
    if(!ops.length) return {ids:[],changed:false}
    const staged={...book}
    for(let i=0;i<ops.length;i+=500) applyCanvas(staged,ops.slice(i,i+500))
    for (const group of work.updates) {
      const updated=links.exports.find(row=>row.type===group.link.type && row.recordId===group.link.recordId &&
        JSON.stringify(row.nodeIds)===JSON.stringify(group.link.nodeIds))
      const groupEdits=work.edits.filter(edit=>group.keys.includes(edit.key))
      let nextBase=group.link.base
      updated.sections=groupEdits.map(edit=>{
        if(!accepted.has(edit.key)) return edit.base
        const next={id:edit.id,title:edit.part.title,scope:edit.base.scope,body:edit.part.body}
        const render=s=>['## '+s.title,s.scope,s.body].filter(Boolean).join('\n')
        const old=render(edit.base), place=locate(old,nextBase,0)
        if(place>=0) nextBase=nextBase.slice(0,place)+render(next)+nextBase.slice(place+old.length)
        return next
      })
      for(const edit of work.extraEdits) if(edit.index===group.index && accepted.has(edit.key)) {
        if(edit.action==='add') {
          updated.nodeIds.push(edit.id)
          updated.sections.push({id:edit.id,title:edit.part.title,body:edit.part.body,scope:edit.part.scope})
          nextBase+='\n\n'+['## '+edit.part.title,edit.part.scope,edit.part.body].filter(Boolean).join('\n')
        } else {
          const start=locate(edit.old,nextBase,0)
          if(start>=0) nextBase=nextBase.slice(0,start)+edit.replacement+nextBase.slice(start+edit.old.length)
        }
      }
      updated.base=nextBase
      const place=locate(nextBase,work.text,updated.start)
      if(place>=0) updated.start=place
    }
    book.canvas=staged.canvas;book.canvasTextLinks=links
    return {ids:ops.map(op=>op.id),changed:true}
  }
  if (work.parts) return importParts(book,links,work,skips,overwrites)
  if (!eligible(work.targetId,work.action,skips,overwrites)) return {ids:[],recordId:work.targetId,changed:false}
  requireValue(!work.needsFactConfirmation || options.confirmFacts===true,'选区含计划、阶段变化或特定视角。写入基础资料前，请确认适用范围。')
  const mapping = {type:work.type,recordId:work.targetId,nodeIds:work.nodes,base:work.generated,start:work.start,
    sections:work.sections,suffix:work.body.slice(work.start+work.generated.length,work.start+work.generated.length+1024)}
  if(work.scopeRoots) mapping.scopeRoots=work.scopeRoots
  mapping.prefix=work.body.slice(Math.max(0,work.start-1024),work.start)
  if(work.type==='chapters') {
    if(work.uncertainPrefix!==undefined) mapping.uncertainPrefix=work.uncertainPrefix
  }
  const selected = new Set(work.nodes)
  links.exports=links.exports.filter(row=>row.type!==work.type || row.recordId!==work.targetId ||
    (!(work.scopeRoots && JSON.stringify(row.scopeRoots)===JSON.stringify(work.scopeRoots)) && (row.nodeIds.length!==selected.size || !row.nodeIds.every(id=>selected.has(id)))))
  links.exports.push(mapping)
  if (work.type==='chapters') {
    let chapter = book.chapters.find(row=>row.id===work.targetId)
    if (!chapter && work.createChapter) {
      chapter = makeChapter(work.name,work.volumeId,{id:work.targetId,scene:{scene:work.name}})
      book.chapters.push(chapter)
    }
    chapter.scene = {...chapter.scene,brief:work.body}
    if (!book.activeChapter) selectChapter(book,chapter.id)
    if (book.activeChapter===chapter.id) book.project = {...book.project,brief:work.body}
  } else {
    const records = [...book.records[work.type]]
    const index = records.findIndex(row=>row.id===work.targetId)
    const target = index===-1 ? {...newRecord(work.type),id:work.targetId,enabled:false} : records[index]
    const updated = {...target,title:work.name,body:work.body}
    if (index===-1) {
      if (work.type==='plots') updated.kind=work.plotKind
      records.push(updated)
    } else records[index]=updated
    book.records={...book.records,[work.type]:records}
  }
  book.canvasTextLinks=links
  return {ids:work.nodes,recordId:work.targetId,changed:true}
}
