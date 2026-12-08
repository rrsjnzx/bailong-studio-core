import {LibraryError,readLibrary} from '../cloud-store.mjs'
import {libraryTools,runLibraryTool,valid} from '../workspace-tools.mjs'
import {createTask} from '../writing-tasks.mjs'
import {selectionContext,textDigest} from '../site/manuscript.js'

const contextTool=libraryTools.find(tool=>tool.name==='read_writing_context')
const pageFields=new Set(['contextOffset','contextKey','reviewOffset','reviewLimit','useCanvasSelection'])
const sceneFields=Object.fromEntries(Object.entries(contextTool.inputSchema.properties).filter(([key])=>!pageFields.has(key)))
const maxContext=500_000

export const chatDraftTool={
  name:'prepare_chat_draft',
  title:'从 AI 对话发起一份章节待审任务',
  description:'直接为目标章冻结任务。先调用 read_writing_context，从作者在对话中确认的清单取得 worldbookApproval 和 ifRevision；涉及冲突时同时保留 resolutions。局部改写通过 selection 指定原句。任务创建后逐页读 get_writing_task、按 pendingReads 读完批准的原文，再用 submit_writing_suggestion 回稿。网络重试沿用 requestId。已撤回后重新发起时更换 requestId。',
  inputSchema:{type:'object',additionalProperties:false,required:['book','chapter','ifRevision','requestId'],properties:{
    ...sceneFields,
    ifRevision:{type:'string',description:'本轮 read_writing_context 返回的资料修订。'},
    requestId:{type:'string',description:'这次任务的唯一请求编号。可以使用 UUID，也可使用本轮对话内唯一的简短标签。'},
    selection:{type:'object',required:['quote'],additionalProperties:false,properties:{
      quote:{type:'string',description:'选段的完整原文。'},start:{type:'integer',minimum:0,description:'原句出现多次时，指定 UTF-16 起始位置。'},
    }},
  }},
  annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:true},
}

export async function prepareChatDraft({DB,BUCKET,user},input) {
  if (!valid(input,chatDraftTool.inputSchema) || !input.ifRevision || !input.requestId.trim() || input.requestId.length>120) {
    throw new LibraryError('请指定书章、最新取材修订和有效的请求编号。',400)
  }
  const {ifRevision,requestId,selection,...scene}=input
  const read=args=>runLibraryTool(contextTool,args,DB,user,BUCKET)
  const result=await read(scene)
  if (result.revision!==ifRevision) throw new LibraryError('书库已更新，请重新取材并确认。',409)
  if (result.phase!=='ready') throw new LibraryError('请先让作者审核本轮条目并解决设定冲突，再发起回稿任务。',409)
  if (result.contextPage.total>maxContext) throw new LibraryError('本轮资料超过本地任务可冻结的范围，请缩小取材范围。',413)
  const parts=[result.context]
  let next=result.contextPage.nextOffset
  while (next!==null) {
    const page=await read({...scene,contextOffset:next,contextKey:result.contextPage.key})
    if (page.revision!==ifRevision || page.phase!=='ready' || page.contextPage.offset!==next) {
      throw new LibraryError('分页取材期间资料已更新，请重新检查。',409)
    }
    parts.push(page.context)
    next=page.contextPage.nextOffset
  }
  const {book,chapter,scenePacket,worldReview,worldbook}=result
  const title=book.title+' / '+chapter.title
  const canvasReads=result.canvas.loaded.filter(item=>item.nextTextOffset!=null)
  let prompt=['# '+title, '## 本场已确认资料\n'+parts.join(''),result.draft && '## 本章已写正文\n'+result.draft,
    canvasReads.length && '## 补读已确认的画布资料\n'+result.canvas.continueReading+'\n'+JSON.stringify(canvasReads.map(({id,nextTextOffset,sourceModule})=>({id,nextTextOffset,sourceModule}))),
  ].filter(Boolean).join('\n\n')
  let target
  if (selection) {
    const current=await readLibrary(DB,user)
    if (current.revision!==ifRevision) throw new LibraryError('原章已更新，请重新核对选段。',409)
    const manuscript=current.document.books.find(item=>item.id===book.id).chapters.find(item=>item.id===chapter.id).manuscript
    const {quote}=selection,start=selection.start??manuscript.indexOf(quote),end=start+quote.length
    if (!quote.trim() || quote.length>35_000 || start<0 || manuscript.slice(start,end)!==quote ||
      (selection.start===undefined && start!==manuscript.lastIndexOf(quote))) {
      throw new LibraryError('原句位置不明确或原文已变更。请读取原文并提供准确位置。',409)
    }
    prompt+='\n\n## 待改写原句\n'
    target={start,end,wholeChapter:false,digest:await textDigest(quote),promptStart:prompt.length,
      boundary:{...selectionContext(manuscript,start,end),version:await textDigest(manuscript)}}
    prompt+=quote
  }
  const key=await textDigest(JSON.stringify(['chat-draft-v1',book.id,chapter.id,requestId]))
  const taskId=[key.slice(0,8),key.slice(8,12),key.slice(12,16),key.slice(16,20),key.slice(20,32)].join('-')
  const reads=(worldbook?.loaded||[]).flatMap(row=>row.remainingRanges.map(({start,end})=>({entryId:row.id,start,end})))
  const {taskType,originalLength,compiledLength,manifest,conflicts}=scenePacket
  await createTask(DB,user,{taskId,bookId:book.id,chapterId:chapter.id,title,prompt,target,reads,worldDigest:worldbook?.digest,
    receipt:{approvalKey:worldReview?.key??null,enabled:worldReview?.enabled||[],taskType,originalLength,compiledLength,manifest,conflicts}},
  BUCKET,{choice:{accessRoute:'codex_web',mode:'original',conversationNotes:''},revision:ifRevision,source:'third_party_chat'})
  return {taskId,bookId:book.id,chapterId:chapter.id,title,nextTool:'get_writing_task',...(target?{replacementRange:{start:target.start,end:target.end}}:{})}
}
