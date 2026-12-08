import {speechActs} from './narrative-model.js'
import {narrativeTypes,storySourceTypes,knowledgeStates,hookStages,sourceJudgments,roles} from './narrative-contract.js'

const id={type:'string',minLength:1,maxLength:220}
const offset={type:'integer',minimum:0},limit={type:'integer',minimum:1,maximum:60}
const object=(properties,required)=>({type:'object',properties,required,additionalProperties:false})
const text=maxLength=>({type:'string',maxLength})
const choice=values=>({type:'string',enum:values})
const ids={type:'array',items:id,maxItems:80}
const reference=object({type:choice(storySourceTypes),id,chapterId:id,field:text(30),version:text(128),quote:text(2400),start:offset,end:offset},['type','id'])
const record=object({id,type:choice(Object.keys(narrativeTypes)),title:text(500),body:text(120000),
  links:object(Object.fromEntries(Object.keys(roles).map(role=>[role,ids])),[]),
  references:{type:'array',items:reference,maxItems:80},origin:reference,clearOrigin:{type:'boolean'},clearAnchor:{type:'boolean'},
  anchor:object({chapterId:id,start:offset,end:offset,quote:text(24000),version:text(128)},['chapterId','start','end','quote']),
  chapterId:text(220),storyOrder:{type:'integer',minimum:1},presentationOrder:{type:'integer',minimum:1},dateLabel:text(160),occurrence:choice(['planned','occurred','idea','discarded']),
  visibility:choice(['visible','hidden']),category:text(120),state:choice(Object.keys(knowledgeStates)),belief:text(12000),evidence:text(12000),
  credibility:text(500),publicStatement:text(12000),stage:choice(Object.keys(hookStages)),judgment:choice(Object.keys(sourceJudgments))},['type'])
const read={readOnlyHint:true,untrustedContentHint:true}
export const narrativeTools=[
  {name:'edit_story_record',title:'预览或保存结构化叙事记录',description:'为当前账号的作品创建或编辑剧情线、钩子、事件、人物认知等记录。新建给 type 和 title，修改给 id、原 type 和变更字段。links 按角色替换所列角色的目标，未列的关系保留。references 替换补充依据，引用 ID、字段和原句需与原文一致；重复原句必须给 UTF-16 起止位置。先 preview，将 before、after、关系和出处交作者核对。只有作者明确同意，才以相同 record、返回的 ifRevision、previewKey 和 authorConfirmed=true 传 apply。保存前自动留下可恢复的画布快照。',annotations:{readOnlyHint:false,destructiveHint:false,idempotentHint:false},inputSchema:object({bookId:id,mode:choice(['preview','apply']),record,ifRevision:id,previewKey:id,authorConfirmed:{type:'boolean'}},['bookId','mode','record'])},
  {name:'read_story_structure',title:'查看小说叙事线与人物认知',description:'作者工作台。registry 可用 query、recordType 搜索叙事记录。record 读记录和邻接关系。evidence 用 recordId 分页读直接出处及关联记录的证据，标明原句当前能否定位。backlinks 用 sourceType、sourceId 及可选 sourceChapterId、sourceField 反查本书引用记录。axes 比较故事和章节轴。knowledge 只返回指定人物在目标场景开始前的认知，面向演员时只传该结果。speech 按原句与言语意图核对认知。',annotations:read,inputSchema:object({bookId:id,scope:{type:'string',enum:['axes','registry','record','knowledge','speech','evidence','backlinks']},axis:{type:'string',enum:['story','chapter']},actorId:id,objectId:id,lineId:id,chapterId:id,eventId:id,recordId:id,factId:id,query:{type:'string',maxLength:240},recordType:{type:'string',enum:Object.keys(narrativeTypes)},sourceType:{type:'string',enum:storySourceTypes},sourceId:id,sourceChapterId:id,sourceField:id,statement:{type:'string',minLength:1,maxLength:12000},speechAct:{type:'string',enum:Object.keys(speechActs)},offset,limit},['bookId','scope'])},
  {name:'trace_chapter_sources',title:'核对选段或整章的取材凭据与原文',description:'用 bookId、chapterId 和查询词检索旧章、角色阶段、大纲及世界原文。start/end 为当前章 UTF-16 选区；两者都省略则查整章。返回已采用任务凭据、事后检索线索、作者登记的佐证/推断/冲突，分别报告。存在相关资料不能证明一句话采用过它。',annotations:read,inputSchema:object({bookId:id,chapterId:id,query:{type:'string',maxLength:240},start:offset,end:offset,offset,limit},['bookId','chapterId'])}
]
