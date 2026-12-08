const string=(description,maxLength)=>({type:'string',description,...(maxLength?{maxLength}:{})})
const object=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false})
const field=(values,description)=>({type:'string',enum:values,description})
const projectId=string('来自 list_world_projects 的独立世界项目编号。',200)
const revision=string('资料修订编号。换页或提交提案时应沿用本次读取的修订。',200)
const id=string('当前世界项目内的条目或议题编号。',200)
export const worldEntryStatuses=['confirmed','tentative','candidate','deprecated']
export const worldEntryNatures=['fact','belief','record','legend','hypothesis']
const entry=object({
  id,title:string('条目名称。',300),body:string('自然语言条目原文。'),
  category:string('自定义类别。',200),aliases:string('别名或简称，以顿号分隔。',4000),loadRule:field(['auto','always','keyword','location'],'章前引用激活规则。'),status:field(worldEntryStatuses,'作者确认状态。'),
  nature:field(worldEntryNatures,'分别表示客观事实、群体或角色认知、历史记载、传说、推测。'),
  scope:string('适用地区、种族、作品或规则例外。'),time:string('生效的世界时间或历史阶段。'),
  knowledge:string('知情范围与误解。'),source:string('已有资料、证据、来源与必要假设。')
},['title','body'])
const offset={type:'integer',minimum:0}
const limit={type:'integer',minimum:1,maximum:32000}
export const worldProjectTools=[
  {name:'propose_world_relation',title:'据世界条目原文提出画布连线',description:'读取所指版本的条目后，选择两个端点及依据条目，quote 必须为依据条目的连续原文。由作者在世界项目审核，批准后才创建连线。',annotations:{destructiveHint:false},inputSchema:object({projectId,ifRevision:revision,from:id,to:id,source:id,label:string('连线含义',200),start:{...offset,description:'原句出现多次时，填写从零计的 UTF-16 起始偏移。'},quote:string('连续原句',12000)},['projectId','ifRevision','from','to','source','label','quote'])},
  {name:'list_world_projects',title:'列出我的独立世界观项目',
    description:'获取当前账号可用的独立世界项目。支持用 offset/limit 翻页。',annotations:{readOnlyHint:true},
    inputSchema:object({offset,limit})},
  {name:'read_world_project',title:'读取独立世界观项目资料',
    description:'先查 summary。entries 默认只列已确认条目；构思审查需要候选时明确设 confirmedOnly=false。列表返回编号，指定 itemId 分页取原文；返回 nextOffset 时用相同 revision 续读至 null。议题的候选与否决记录不是正式设定。',annotations:{readOnlyHint:true,untrustedContentHint:true},
    inputSchema:object({projectId,revision,versionId:string('指定命名快照，省略读取当前世界。',200),scope:field(['summary','entries','topics','skills','proposals','relations','canvas','versions','search','locations'],'search 以 query 查原件与卡片、边。locations 按 sourceType 和 itemId 查所处的所有画布分支、关系列表和端点。'),query:string('跨世界资料与画布的检索词。',240),sourceType:field(['world','world_topic','world_skill','world_proposal'],'查画布位置的资料类型。'),itemId:id,confirmedOnly:{type:'boolean'},offset,limit},['projectId'])},
  {name:'propose_world_entry',title:'提交世界书条目候选',
    description:'为指定独立世界项目提交一项待作者审核的新增或修改条目。ifRevision 采用实际所读修订。修改须传 targetId 并保留未变内容；topicId 可关联构思议题。reason 说明变化、前提、证据及不确定性。从章节提取时传 passage，沿用 read_book 的书库 revision 和连续原句的 UTF-16 偏移。作者在项目的待审区核对后决定。',annotations:{destructiveHint:false},
    inputSchema:object({projectId,ifRevision:revision,proposalId:string('可选稳定请求编号。网络重试请保留同一编号及内容。',200),targetId:id,topicId:id,passage:object({bookId:id,chapterId:id,revision,start:offset,end:offset,quote:string('连续原句',12000)},['bookId','chapterId','revision','start','end','quote']),entry,reason:string('提案理由、影响及依据。',20000)},['projectId','ifRevision','entry','reason'])}
]
