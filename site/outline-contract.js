export const outlineTool = {
  name: 'read_outline_session', title: '领取已确认的剧情构思资料',
  description: '作者委托讨论大纲或剧情时，用书章 ID 或完整名称领取已确认的构思包。首次省略 sessionId 领取最近一份；后续用同一 sessionId 和 nextOffset 翻页，直到 null。按顺序拼接 context，再拼接 manifestPage.text 并按 JSON 读取来源范围。在聊天中讨论。',
  inputSchema: {type:'object',additionalProperties:false,required:['book','chapter'],properties:{
    book:{type:'string'},chapter:{type:'string'},sessionId:{type:'string'},offset:{type:'integer',minimum:0},
    limit:{type:'integer',minimum:1,maximum:16000},
  }},
  annotations:{readOnlyHint:true,untrustedContentHint:true},
}

export const browserOutlineTool = {...outlineTool, async execute(args={}) {
  const query=new URLSearchParams(args)
  const response=await fetch('/api/outline-session?'+query)
  const result=await response.json()
  return {content:[{type:'text',text:JSON.stringify(result)}],isError:!response.ok}
}}
