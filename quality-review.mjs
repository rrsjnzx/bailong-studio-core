import { LibraryError, readLibrary } from './cloud-store.mjs'
import { effectiveRecord } from './site/books.js'
import { authorWritingOutline } from './site/canvas-text.js'
import { writingMaterial } from './site/model.js'
import { textDigest } from './site/manuscript.js'
import { skillStage } from './scene-compiler.mjs'
import { latest, publishLatest } from './outline-session.mjs'

import { readFields, reviewTools } from './site/review-contract.js'
export { reviewTools }
export const reviewChecks = [
  '检查正文是否符合本次章节委托和已启用的审稿规则。',
  '将设定、人物所知和事件顺序与本章获准使用的资料核对。',
  '每条意见附上对应原句的位置，说明判断依据。缺少依据时请作者确认。',
]
const fail = (message,status=400) => { throw new LibraryError(message,status) }

export function scanManuscript(text) {
  const issues = []
  function add(start,quote,category,reason) {
    if (issues.length < 100 && !issues.some(row=>row.start===start && row.category===category))
      issues.push({start,end:start+quote.length,quote,category,reason})
  }
  const lines = [...text.matchAll(/[“「]([^“”「」\n]{1,260})[”」]/gu)]
  const normalize = str => str.replace(/[\s，。！？、？…呀啊呢吗吧嘛]/gu,'')
  let lastChain = -6
  for (let i=0;i<lines.length;i++) {
    const line=lines[i], phrase=normalize(line[1])
    if (phrase.length>=3 && /[？?]/u.test(line[1])) {
      for (const prev of lines.slice(Math.max(0,i-7),i).reverse()) {
        if (line.index-prev.index>1300) break
        const earlier=normalize(prev[1])
        if (i>0 && /[？?]/u.test(prev[1]) && earlier.length>=3 && (phrase.includes(earlier) || earlier.includes(phrase))) {
          add(line.index,line[0],'重复追问','前面已经问过'+prev[0]+'。核对这次追问前是否出现了新证据、隐瞒或人物态度的变化。')
          break
        }
      }
    }
    if (i>=5 && i-lastChain>=6) {
      const turns=lines.slice(i-5,i+1)
      if (line.index-turns[0].index<550 && turns.every((turn,k)=>turn[1].length<=26 && /[？?]/u.test(turn[1])===(k%2===0))) {
        add(line.index,line[0],'连续问答','前后连续三轮短问短答。核对双方是否各有目的，以及这一轮回答带来了什么变化。')
        lastChain=i
      }
    }
  }
  const lists = [...text.matchAll(/[\p{L}\d]{1,12}(?:\s*[、＞>／]\s*[\p{L}\d]{1,12}){3,}/gu)]
  let previous
  for (const hit of lists) {
    const terms=hit[0].split(/\s*[、＞>／]\s*/u)
    if (previous && hit.index-previous.index<1500 && terms.slice(1,-1).every(t=>previous.terms.includes(t)))
      add(hit.index,hit[0],'设定重复','相邻段落再次列出相同项目。核对面板、解说或叙述能否只保留一次完整展示。')
    previous={index:hit.index,terms}
  }
  let series=[]
  for (const p of text.matchAll(/[^\n]+/gu)) {
    if (!/[“「]/u.test(p[0]) && /指的是|称为|分为|分成|由高到低|制度规定|按照.{0,12}规定|所谓|是指|意味着|其作用是|属于.{0,14}等级/u.test(p[0])) {
      if (series.length && p.index-series.at(-1).index-series.at(-1)[0].length>8) series=[]
      series.push(p)
      if(series.length===2) add(p.index,p[0].slice(0,160),'设定集中讲解','连续段落在定义规则。核对哪条规则当场影响了人物的行动，其余解释是否可以延后。')
    } else series=[]
  }
  return issues.sort((a,b)=>a.start-b.start)
}

function target(list,value,label,byTitle) {
  if (typeof value!=='string'||!value.trim()) fail('请指定'+label+'。')
  const exact=list.find(row=>row.id===value)
  if (exact) return exact
  const matches=list.filter(row=>byTitle(row)===value)
  if(matches.length!==1) fail(matches.length?'有重名'+label+'，请用 ID 指定。':'找不到'+label+'。',404)
  return matches[0]
}

function reviewOutline(book,chapter) {
  const {brief,notice}=authorWritingOutline(book,chapter)
  const pieces=Array.from(brief.matchAll(/[^。！？\n]+[。！？]?/gu))
  const selected=brief.length<=1400 ? pieces : pieces.filter((p,i)=>i===0 || i===pieces.length-1 ||
    /必须|不得|禁止|不可|视角|尚不知|叙述|不知情|格式|场景目标|本场变化/u.test(p[0]))
  return {sourceId:chapter.id,sourceType:'chapter',text:selected.map(p=>p[0]).join('\n'),notice,
    originalLength:brief.length,ranges:selected.map(p=>({start:p.index,end:p.index+p[0].length}))}
}

function buildSnapshot(book,chapter,args) {
  const draft=args.draft??chapter.manuscript
  if(typeof draft!=='string' || !draft.trim()) fail('尚无可复检的正文或待审稿。')
  const selected=(key)=>book.modules[key] ? book.records[key].filter(r=>r.enabled && !chapter.muted?.[key]?.includes(r.id)) : []
  const reviewSkills=selected('skills').filter(s=>skillStage(s)==='review').map(writingMaterial).filter(Boolean)
    .map(({id,title,body})=>({id,title,body}))
  const cast=args.characters || (chapter.scene.keywords+'\n'+draft)
  const voices=selected('characters').filter(r=>cast.includes(r.id)||cast.includes(r.title)||cast.includes(r.title.split('·')[0]))
    .map(r=>writingMaterial(effectiveRecord(book,'characters',r,chapter))).filter(Boolean)
    .map(({id,title,voice,relationships,stageChapter})=>({id,title,voice,relationships,stageChapter}))
  const chapterRequirements=reviewOutline(book,chapter)
  return {book:book.id,chapter:chapter.id,draft,location:chapter.scene.region,voices,reviewSkills,chapterRequirements,
    instruction:args.instruction||'',constraints:args.constraints||'',format:1}
}

async function stored(bucket,key) {return (await bucket?.get(key))?.json()}
const onlyNew = {onlyIf:{etagDoesNotMatch:'*'}}
function validateIssues(rows,text) {
  if(!Array.isArray(rows) || rows.length>100) fail('每份报告最多接收一百条意见。')
  return rows.map(row=>{
    if (!row || !Number.isInteger(row.start) || !Number.isInteger(row.end) || row.start<0 || row.end<=row.start ||
        row.end>text.length || typeof row.quote!=='string' || row.quote.length>1800 || text.slice(row.start,row.end)!==row.quote ||
        typeof row.category!=='string' || !row.category.trim() || row.category.length>80 ||
        typeof row.reason!=='string' || !row.reason.trim() || row.reason.length>2400) fail('意见必须附有效的类别、原因和与冻结正文位置完全相符的原句。')
    return {start:row.start,end:row.end,quote:row.quote,category:row.category.trim(),reason:row.reason.trim()}
  })
}

export async function runManuscriptReview(name,args,db,bucket,user) {
  if (!args || typeof args!=='object' || Array.isArray(args)) fail('请提供书籍与章节。')
  const submit=name==='submit_manuscript_review'
  const fields=submit ? reviewTools[1].inputSchema.properties : readFields
  if (Object.entries(args).some(([key,v])=>!Object.hasOwn(fields,key) || (fields[key].type==='integer' ? !Number.isSafeInteger(v) : fields[key].type==='array' ? !Array.isArray(v) : typeof v!==fields[key].type))) fail('复检字段格式错误。')
  if((args.reviewKey!==undefined && !/^[a-f0-9]{64}$/u.test(args.reviewKey)) || (args.offset??0)<0 || (args.limit??1)<1 || (args.limit??1)>16000) fail('快照编号或分页位置无效。')
  const {document,revision}=await readLibrary(db,user)
  const book=target(document.books,args.book,'书籍',b=>b.project.title)
  const chapter=target(book.chapters,args.chapter,'章节',c=>c.title)
  const prefix=['manuscript-reviews',user,book.id,chapter.id].map(encodeURIComponent).join('/')+'/'
  let key=args.reviewKey,snapshot,record
  if (submit || args.requested || key && bucket) {
    if(!bucket) fail('复检存储暂不可用。',503)
    if (!key && !submit) key=(await latest(bucket,prefix)).sessionId
    if (key) record=await stored(bucket,prefix+key+'/snapshot')
    if (!record && (submit || args.requested)) fail('这章没有对应的复检委托，请在章节的复检窗口发起。',404)
    snapshot=record?.snapshot
  }
  if (!snapshot) {
    snapshot=buildSnapshot(book,chapter,args)
    const fingerprint=await textDigest(JSON.stringify(snapshot))
    if (key && key!==fingerprint) fail('复检材料已变化，请重新读取第一段。',409)
    key=fingerprint
  }
  if(name==='request') {
    if(!bucket) fail('复检存储暂不可用。',503)
    const previous=await latest(bucket,prefix)
    if(!record) {
      record={snapshot,revision,sequence:previous.sequence+1}
      const inserted=await bucket.put(prefix+key+'/snapshot',JSON.stringify(record),onlyNew)
      if(inserted===null) record=await stored(bucket,prefix+key+'/snapshot')
    }
    await publishLatest(bucket,prefix,previous,key,record.sequence)
  }
  const reportKey=prefix+key+'/report'
  if (submit) {
    const report={issues:validateIssues(args.issues,snapshot.draft)}
    const made=await bucket.put(reportKey,JSON.stringify(report),onlyNew)
    if (!made && JSON.stringify(await stored(bucket,reportKey))!==JSON.stringify(report)) fail('这份快照已经有不同的复检报告。',409)
    return {delivered:true,reviewKey:key,issueCount:report.issues.length}
  }
  const offset=args.offset??0,limit=args.limit??8000,total=snapshot.draft.length
  if(offset>total) fail('分页起点超出复检稿。')
  if(offset && !args.reviewKey) fail('请沿用上一页的 reviewKey 补读同一份复检稿。',409)
  const body=snapshot.draft.slice(offset,offset+limit),nextOffset=offset+body.length<total?offset+body.length:null
  const wasRequested=Boolean(record || name==='request' || await bucket?.head?.(prefix+key+'/snapshot') || (!bucket?.head && await stored(bucket,prefix+key+'/snapshot')))
  const page={phase:'quality_review',book:book.id,chapter:chapter.id,revision:record?.revision??revision,reviewKey:key,requested:wasRequested,draftPage:{body,offset,total,nextOffset}}
  if (offset) return page
  return {...page,location:snapshot.location,instruction:snapshot.instruction,
    constraints:snapshot.constraints,chapterRequirements:snapshot.chapterRequirements,voices:snapshot.voices,reviewSkills:snapshot.reviewSkills,checks:reviewChecks,
    issues:scanManuscript(snapshot.draft),report:await stored(bucket,reportKey)??null}
}
