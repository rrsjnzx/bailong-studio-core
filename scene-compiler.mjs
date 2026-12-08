import { textDigest } from './site/manuscript.js'

const splitNames = text => String(text || '').split(/[、,，;；\n]+/u).map(x => x.trim()).filter(Boolean)
const norm = value => String(value || '').normalize('NFKC').trim().toLowerCase()
const firstName = value => value.split(/[·・]/u)[0]
const hard = /不得|严禁|绝不能|只能|必须|尚不知|并不知道|尚未获知|不知情|未知|不可透露|无权|上限/u
const pending = /待定|尚未确定|仅为推测|尚未证实|未经证实/u
export const taskLabels = {new:'新章节',continue:'续写',scene:'局部场景',revise:'局部修改',polish:'整章润色',outline:'剧情构思'}

export function skillStage(record) {
  if (['audit','draft','review','outline'].includes(record.workflowStage)) return record.workflowStage
  const name = record.title + ' ' + (record.category || '')
  if (/复检|审稿|成稿检查|校对/u.test(name)) return 'review'
  if (/资料审核|资料检索|取材|上下文整理|一致性检查/u.test(name)) return 'audit'
  if (/剧情构思|大纲规划|大纲讨论/u.test(name)) return 'outline'
  return 'draft'
}

function taskKind(args, chapter) {
  if (Object.hasOwn(taskLabels,args.taskType)) return args.taskType
  const text = args.instruction || ''
  if (/讨论|构思|拟定.*大纲|只要大纲/u.test(text)) return 'outline'
  if (/润色/u.test(text)) return 'polish'
  if (/局部修改|改写|修改选段/u.test(text)) return 'revise'
  if (/只写.*(?:一幕|场景)|局部场景/u.test(text)) return 'scene'
  return chapter?.manuscript ? 'continue' : 'new'
}

// Score sentence-level evidence against this scene. Include meaningful Chinese
// bigrams so matching also works on hosts without Intl.Segmenter.
function terms(value) {
  const result = new Set()
  for (const token of norm(value).match(/[\p{Script=Han}]+|[\p{L}\d]{2,}/gu) || []) {
    if (/^\p{Script=Han}+$/u.test(token)) {
      for (let i=0;i<token.length-1;i++) result.add(token.slice(i,i+2))
    } else result.add(token)
  }
  for (const t of ['人物','本章','设定','场景','作者','角色','资料','一个','以及','需要','进行','因为','使用','当前','可以','自己','关系','本书','相关','以及','部分','他们','行动']) result.delete(t)
  return result
}

export function sceneSignals(scene,args) {
  return terms([args.instruction, args.location || scene.region, args.characters, scene.scene,scene.keywords,scene.brief,args.viewpoint,args.sceneGoal,args.authorDecision].filter(Boolean).join('\n'))
}
function score(text, signals) {
  let count=0
  for (const term of terms(text)) if (signals.has(term)) count++
  return count
}
export function sourceNames(args) {
  return [...new Set([...(args.requiredSources || []), ...(args.sourceRequests || []).map(x=>x.source)].map(x=>x.trim()).filter(Boolean))]
}
const named = (row, refs) => refs.some(x=>[row.id,row.itemId,row.title,row.sourceId,row.originalTitle].filter(Boolean).includes(x))
export function worldRecommendation(row, scene, args) {
  const refs = sourceNames(args)
  if (named(row,refs)) return true
  if (row.reason !== '常驻设定') return row.recommended !== false
  return score(row.title,sceneSignals(scene,args)) >= 1
}
export function localWorldMatch(record, scene, args) {
  if (named(record,sourceNames(args))) return '作者点名'
  const place = norm(args.location || scene.region)
  if (record.rule === 'location' && splitNames(record.pattern).some(x=>x.length>=2 && place.includes(norm(x)))) return '当前地点所属区域'
  const words = [args.instruction,args.sceneGoal,scene.scene,scene.keywords].filter(Boolean).join('\n')
  if (record.rule==='keyword' && score(record.title.split('｜').at(-1),terms(words))>=2) return '本场主题与资料标题匹配'
  return ''
}

function castRecords(records, scene, args) {
  const refs = sourceNames(args)
  const explicit = splitNames(args.characters)
  const matches = (row,name) => [row.id,row.title,firstName(row.title)].some(x=>norm(x)===norm(name))
  if (explicit.length) return records.filter(row=>named(row,refs) || explicit.some(name=>matches(row,name)))
  const sceneText = [scene.keywords,scene.brief,scene.scene,args.instruction,args.viewpoint].filter(Boolean).join('\n')
  const mentioned = records.filter(row=>[row.title,firstName(row.title)].some(name=>name && sceneText.includes(name)) || named(row,refs))
  return mentioned.length ? mentioned : records
}

function sentences(text, field, allowed) {
  const rows=[]
  for (const range of allowed || [{start:0,end:text.length}]) {
    const excerpt=text.slice(range.start,range.end)
    for (const match of excerpt.matchAll(/[^\r\n。！？；]+[。！？；]*|[。！？；]+/gu)) {
      const value=match[0].trim()
      if (!value) continue
      const start=range.start+match.index+match[0].indexOf(value)
      rows.push({field,start,end:start+value.length,text:value})
    }
  }
  return rows
}

function materialSource(record,type,priority,reason,authority,rawRecord) {
  const fields=type==='characters' ? ['role','body','voice','relationships'] : ['body']
  const lines=[]
  let length=0
  for (const field of fields) {
    const body=record[field] || '', raw=rawRecord?.[field] ?? body
    length+=raw.length
    let cursor=0
    for (const line of sentences(body,field)) {
      const at=raw.indexOf(line.text,cursor)
      // Exclude synthetic sentences formed when an unapproved annotation was removed.
      if (at<0) continue
      cursor=at+line.text.length
      lines.push({...line,start:at,end:cursor})
    }
  }
  return {id:record.id,title:record.title,type,priority,reason,authority,record,lines,length,
    status:record.stageChapter ? '章节生效状态' : type==='plots' ? '剧情大纲' : type==='skills' ? '写作方法' : '书内有效资料'}
}

function claimText(text) { return text.replace(/^[\d一二三四五六七八九十]+[.、）)\s]+/u,'').trim() }
function claimFor(line,source,cast) {
  const t=claimText(line.text)
  if (pending.test(t) || /[？?]|假设|假如|如果|是否|也许/u.test(t)) return null
  let subject = cast.find(r=>[r.title,firstName(r.title)].some(n=>n && t.includes(n)))?.id
  if (!subject && source.type==='characters') subject=source.id
  if (!subject && /[男女]主/u.test(t)) {
    const who=t.match(/[男女]主/u)[0]
    const matches=cast.filter(r=>(r.role || '').includes(who))
    if (matches.length===1) subject=matches[0].id
  }
  if (/系统/u.test(t) && !/不能沿用|不得沿用|不再沿用/u.test(t)) {
    const retired=/系统(?:设定)?[”」】\s]*(?:已(?:经)?|现已|现为|被)?(?:废弃|废止|弃用|停用|取消)|(?:废弃|废止|弃用|停用|取消)(?:了)?[\p{Script=Han}\w]{0,16}系统/u.test(t)
    const match=t.match(/(?:正式名称(?:为|是)?|名称(?:为|是)?|命名为|名为|使用|拥有|采用|启用|保留|恢复|改为|改用|绑定(?:了)?|本章用|系统[：:])\s*[“「《【"]?([\p{Script=Han}A-Za-z0-9]{2,16}?系统)/u)
    if (retired || match) {
      const owners=cast.filter(r=>/系统/u.test([r.role,r.body].join(' ')))
      const owner=subject || (owners.length===1 ? owners[0].id : '')
      if (owner || !cast.length) return {key:(owner || '作品')+'·系统',value:retired?'停用':match[1],label:(cast.find(r=>r.id===owner)?.title || '本场')+'的系统设定'}
    }
  }
  const field=t.match(/^(?:已确认[：:，]\s*)?([^\s，,:：。]{1,18}?(?:状态|等级|年龄|上限|归属|身份|持有人|所属阵营|生效年份|通行权限)|年龄|总等级|持有人|阵营|归属|状态|身份)\s*[：:]\s*([^，,。；;！!\n]{1,32})/u)
  if (!field) return null
  const key=field[1].replace(/^当前/u,'')
  if (!subject && /^(状态|等级|年龄|上限|归属|身份|持有人|阵营|总等级)$/u.test(key)) subject=source.title
  return {key:(subject || '作品')+'·'+key,label:key,value:norm(field[2])}
}

async function reconcile(sources,cast,resolutions) {
  const groups=new Map(), losing=new Set(), conflicts=[]
  for (const source of sources) {
    if (source.type==='skills' || (source.type==='canvas' && source.record.status!=='confirmed')) continue
    for (const line of source.lines) {
      if (source.type==='plots' && /打算|计划|也许|拟于|拟在|拟将|将会|下一章|未来|日后|传闻|据说|猜测|可能/u.test(line.text)) continue
      const c=claimFor(line,source,cast)
      if (!c) continue
      if (!groups.has(c.key)) groups.set(c.key,[])
      groups.get(c.key).push({...c,line,source})
    }
  }
  for (const [topic,claims] of groups) {
    if (new Set(claims.map(c=>c.value)).size<2) continue
    const rank=Math.min(...claims.map(c=>c.source.authority))
    const preferred=claims.filter(c=>c.source.authority===rank)
    const options=claims.filter((x,i)=>!claims.slice(0,i).some(c=>c.source.id===x.source.id && c.value===x.value)).map(c=>({
      sourceId:claims.some(x=>x.source.id===c.source.id && x.value!==c.value) ? c.source.id+'@'+c.line.field+':'+c.line.start : c.source.id,
      recordId:c.source.id,title:c.source.title,quote:c.line.text,field:c.line.field,start:c.line.start,end:c.line.end,value:c.value,authority:c.source.authority,
    }))
    const key=await textDigest(JSON.stringify([topic,options]))
    const picked=options.find(o=>o.sourceId===resolutions?.find(r=>r.key===key)?.sourceId && o.authority===rank)
    const auto=new Set(preferred.map(c=>c.value)).size===1 ? preferred[0].value : ''
    const winner=picked?.value || auto
    if (winner) for (const c of claims) if(c.value!==winner) losing.add(c.line)
    conflicts.push({key,label:claims[0].label,resolved:Boolean(winner),
      winner:options.find(o=>o.value===winner && o.authority===rank)?.sourceId,...(winner?{acceptedValue:winner}:{}),
      options:options.map(({value,quote,...o})=>({...o,selectable:o.authority===rank,...(!winner||value===winner?{quote}:{})})),
      message:winner?'本次已采用优先设定，旧句已从写作材料移除。可另行同步书内资料。':'同级设定不一致，请核对来源并为本次选定一项。'})
  }
  return {losing,conflicts}
}

const interpersonal=/口吻|语气|顾忌|害怕|想要|打算|希望|动机|犹豫|回避|关系|地位|掩饰|知道|并不知/u
function selectLines(source,signals,task,losing,explicit,allowance=Infinity) {
  const lines=source.lines.filter(line=>!losing.has(line))
  if (source.type==='skills' || source.type==='author' || source.type==='chapter') return lines
  if (source.length<500 && source.length<=allowance && (source.type!=='plots' || explicit || task==='outline')) return lines
  const limit=Math.min(allowance,{characters:950,world:900,plots:task==='outline'?1600:520}[source.type] ?? 950)
  const rows=lines.map((line,i)=>{
    const relevance=score(line.text,signals)
    const mandatory=hard.test(line.text) && (relevance>0 || line.field==='role' || line.field==='voice')
    const identity=line.field==='role' || (i===0 && source.type==='characters')
    const ranked=relevance*2+(identity?8:0)+(line.field==='voice'||interpersonal.test(line.text)?2:0)
    return {line,ranked,mandatory:mandatory || identity}
  })
  const accepted=new Set(rows.filter(r=>r.mandatory).map(r=>r.line))
  let available=limit-[...accepted].reduce((n,l)=>n+l.text.length,0)
  for (const {line,ranked} of rows.sort((a,b)=>b.ranked-a.ranked)) {
    if (accepted.has(line) || (!ranked && !explicit)) continue
    if (line.text.length<=available || (!accepted.size && allowance===Infinity && (explicit||ranked>0))) {accepted.add(line);available-=line.text.length}
  }
  if (!accepted.size && (explicit || source.priority==='P0') && lines[0]) accepted.add(lines[0])
  return lines.filter(l=>accepted.has(l))
}

function subtract(ranges,excluded) {
  let result=ranges
  for (const line of excluded) result=result.flatMap(r=>{
    if(line.end<=r.start || line.start>=r.end) return [r]
    return [{start:r.start,end:Math.min(line.start,r.end)},{start:Math.max(line.end,r.start),end:r.end}].filter(x=>x.end>x.start)
  })
  return result
}

export async function compileScene({book,chapter,scene,args,selected,originalFor,plan,canvasRows,revision,digest,review}) {
  const task=taskKind(args,chapter), refs=sourceNames(args), signals=sceneSignals(scene,args)
  const cast=castRecords(selected.characters,scene,args)
  const sources=[], manifest=[], auditSkills=[]
  const stage=task==='outline' ? 'outline' : 'draft'
  const place=norm(scene.region).split(/[·・>＞\/／]/u).map(part=>part.trim()).filter(Boolean).at(-1)
  const namesPlace=value=>Boolean(place && norm(value).includes(place))
  for (const [type,records] of Object.entries(selected)) for (const r of records) {
    const explicit=named(r,refs), skill=type==='skills'?skillStage(r):''
    if (skill==='audit' && review) auditSkills.push({id:r.id,title:r.title,body:r.body})
    const offStage=skill && skill!==stage
    const offCast=type==='characters'&&!cast.includes(r)
    const local=type==='world' && r.rule==='location' && (namesPlace(r.title) || namesPlace(r.pattern))
    const priority=type==='characters'||explicit||local?'P0':type==='plots' && r.kind!=='event'?'P2':'P1'
    const reason=offStage?'适用于其他创作阶段':offCast?'未列为本场出场人物':explicit?'作者点名':type==='characters'?'本场人物有效阶段':type==='plots'?'本章剧情承接':type==='skills'?'本阶段已启用方法':'本次批准的书内设定'
    const s=materialSource(r,type,offStage||offCast?'P3':priority,reason,r.stageChapter?2:3,originalFor(type,r))
    s.omit=offStage || offCast
    sources.push(s)
  }
  for(const row of plan) {
    const local=namesPlace(row.title) || (row.sectionLabels||[]).some(namesPlace)
    sources.push({id:row.id,title:row.title,type:'world_sources',record:row,authority:row.kind==='canon'?4:5,priority:row.requested||local?'P0':'P1',status:row.status||row.kind,reason:row.reason,length:row.length,lines:sentences(row.raw,'body',row.ranges)})
  }
  for(const row of canvasRows) sources.push({id:row.id,title:row.title,type:'canvas',record:row,authority:row.status==='confirmed'?3:6,priority:'P1',status:row.timingLabel||row.status||'当前章可用资料',reason:row.reason,length:row.raw.length,lines:sentences(row.raw,'body')})
  // Keep authors' explicit decisions separate from the editable source materials.
  const inputs=[{id:'author',type:'author',title:'本轮作者决定',value:[args.authorDecision,args.instruction].filter(Boolean).join('\n'),authority:0},
    {id:'chapter',type:'chapter',title:'当前章纲',value:scene.briefWithoutInstruction,authority:1}]
  for(const s of inputs) if(s.value) sources.push({...s,priority:'P0',status:'作者确认',reason:s.title,length:s.value.length,lines:sentences(s.value,'body')})
  const {losing,conflicts}=await reconcile(sources.filter(s=>!s.omit),cast,args.resolutions)
  const blocked=conflicts.some(c=>!c.resolved)
  const readySources={skills:[],characters:[],plots:[],world:[]}, spans={skills:[],characters:[],plots:[],world:[]}, worldPlan=[], canvas=[]
  const head=[taskLabels[task],scene.region && '地点：'+scene.region,args.viewpoint && '视角：'+args.viewpoint,args.sceneGoal && '本场变化：'+args.sceneGoal,args.storyYear!=null && '故事年：'+args.storyYear,chapter?.scene.volume&&book.records.plots.find(r=>r.id===chapter.scene.volume)?.title].filter(Boolean)
  let text='# '+book.project.title+'｜场景写作包\n'+head.join(' · ')
  const blocks=[]
  let originalLength=0
  const targetCharacters=12000
  // A soft budget only constrains optional outline material. An explicit source,
  // a hard requirement or a selected excerpt always retains its approved scope.
  const fixedFootprint=sources.filter(s=>!s.omit && s.priority!=='P2').reduce((sum,s)=>{
    if(s.type==='world_sources') return sum+s.record.scopeLength
    if(s.type==='canvas') return sum+s.length
    return sum+selectLines(s,signals,task,losing,named(s,refs)).reduce((n,l)=>n+l.text.length,0)
  },0)
  let outlineAllowance=Math.max(0,targetCharacters-fixedFootprint)
  for (const s of sources) {
    const src=s.record, explicit=named(s,refs), excluded=s.lines.filter(l=>losing.has(l))
    const allowance=s.priority==='P2'?outlineAllowance:Infinity
    const keep=s.omit || s.type==='world_sources' || s.type==='canvas'?[]:selectLines(s,signals,task,losing,explicit,allowance)
    let ranges=[], summary=''
    if (s.type==='world_sources') {
      ranges=subtract(src.ranges,excluded)
      if (ranges.length) worldPlan.push({...src,ranges,scopeLength:ranges.reduce((n,r)=>n+r.end-r.start,0),...(excluded.length?{scope:'fragment'}:{})})
    } else if (s.type==='canvas') {
      // Raw continuation offsets point into an original card, so omit a disputed
      // card in its entirety rather than offer unfiltered continuation text.
      if (!excluded.length) {
        if(src.actorBelief)blocks.push({s:{...s,type:'actorBelief'},body:src.raw})
        else canvas.push(src)
        ranges=[{start:0,end:src.raw.length}]
      }
    } else {
      ranges=keep.map(({field,start,end})=>({field,start,end}))
      summary=keep.map(line=>line.text).join('\n')
      if (summary || (!s.omit && !s.lines.length && src?.title)) {
        blocks.push({s,body:summary})
        if (readySources[s.type]) readySources[s.type].push(src)
      }
    }
    const summaryLength=ranges.reduce((n,r)=>n+r.end-r.start,0)
    if (s.priority==='P2') outlineAllowance=Math.max(0,outlineAllowance-summaryLength)
    const recordVersion=s.type==='world_sources'?digest:revision || await textDigest(JSON.stringify(s.lines.map(l=>l.text)))
    if (s.type!=='author' && s.type!=='chapter') {
      manifest.push({id:s.id,title:s.title,sourceType:s.type,priority:s.priority,status:s.status,reason:s.reason,originalLength:s.length,summaryLength,
        ranges,version:recordVersion,trimmed:summaryLength<s.length,budgetLimited:s.priority==='P2' && allowance<s.length && summaryLength<s.length,conflict:excluded.length>0, ...(src?.stageChapter?{stageChapter:src.stageChapter}:{}),
        ...(src?.origin?{origin:src.origin}:{}),
        ...(s.type==='world_sources'?{originalId:s.id}:src?.sourceId?{originalId:src.sourceId,originalVersion:src.sourceDigest}: {})})
    }
    originalLength+=s.length
  }
  // Prioritize author and chapter constraints followed by cast, plot, setting,
  // and writing method. Source offsets remain offsets into their own records.
  const order=['author','chapter','characters','actorBelief','plots','skills','world']
  const headings={author:'本轮要求与硬约束',chapter:'本章承接和推进',characters:'人物当前状态',actorBelief:'视角人物此刻的认知与依据',plots:'剧情承接（大纲为创作计划，发生与知情以本章证据为准）',world:'场景和规则',skills:'本阶段写作方法'}
  for(const type of order) {
    const group=blocks.filter(b=>b.s.type===type)
    if (!group.length) continue
    text+='\n\n## '+headings[type]
    for(const {s,body} of group) {
      text+='\n\n'
      const start=text.length
      text+=(type==='author'||type==='chapter'?'':'### '+s.title+(s.record?.stageChapter?' · '+s.record.stageChapter:'')+'\n')+body
      if (spans[type]) spans[type].push({start,end:text.length})
    }
  }
  const effectiveBrief=blocks.find(b=>b.s.type==='chapter')?.body || ''
  return {text,selected:readySources,materialSpans:spans,worldPlan,canvas,effectiveBrief,
    packet:{taskType:task,viewpoint:args.viewpoint || '',sceneGoal:args.sceneGoal || '',location:scene.region||'',originalLength,compiledLength:0,manifest,
      budget:{targetCharacters,protectedCharacters:fixedFootprint,overTarget:fixedFootprint>targetCharacters},
      conflicts,missingSources:[],...(review&&auditSkills.length?{auditSkills}:{})},blocked}
}
