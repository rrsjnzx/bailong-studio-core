const string = { type:'string' }
const issueFields = { start:{type:'integer',minimum:0}, end:{type:'integer',minimum:1}, quote:string, category:string, reason:string }
export const readFields = { book:string, chapter:string, draft:string, instruction:string, constraints:string, characters:string,
  requested:{type:'boolean'}, reviewKey:string, offset:{type:'integer',minimum:0}, limit:{type:'integer',minimum:1,maximum:16000} }
const object = (properties,required) => ({type:'object',properties,required,additionalProperties:false})
export const reviewTools = [
  {name:'review_manuscript',title:'独立复检章节或待审稿',description:'作者说复检本章时调用，传书章 ID 或完整名称。requested=true 领取网页冻结的待审稿或正文。直接复检在对话中给问题清单。沿 nextOffset 分页，委托任务续读时带 reviewKey。每条意见引用原文并标注起止字符位置。',inputSchema:object(readFields,['book','chapter']),annotations:{readOnlyHint:true,untrustedContentHint:true}},
  {name:'submit_manuscript_review',title:'送回复检意见',description:'向书屋已发起的独立复检回传定位、原句及原因。start/end 是快照内 UTF-16 字符位置，end 不含。确认无问题可传空数组。意见只进入复检报告。',inputSchema:object({book:string,chapter:string,reviewKey:string,issues:{type:'array',maxItems:100,items:object(issueFields,Object.keys(issueFields))}},['book','chapter','reviewKey','issues']),annotations:{destructiveHint:false,idempotentHint:true}},
]

export function browserReviewTools() {
  return reviewTools.map(tool=>({...tool,async execute(args={}) {
    const payload=tool.name==='submit_manuscript_review' ? {...args,action:'submit'} : args
    const response=await fetch('/api/manuscript-review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
    const result=await response.json()
    return {content:[{type:'text',text:JSON.stringify(result)}],isError:!response.ok}
  }}))
}

