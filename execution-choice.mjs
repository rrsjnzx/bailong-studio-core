import {LibraryError} from './cloud-store.mjs'
import {accessRoutes,writingModes} from './site/writing-mode-contract.js'
import {chapterLengthRange} from './site/executor-contract.js'

export const executionRow=(db,user,id)=>db.prepare('SELECT * FROM writing_modes WHERE user_id=? AND task_id=?').bind(user,id).first()
export const preference=(db,user)=>db.prepare('SELECT access_route AS accessRoute,mode FROM writing_access_preferences WHERE user_id=?').bind(user).first()
export const deviceRoute=r=>r?.access_route==='subscription_agents'||(r?.access_route==null&&r?.mode==='independent')
export const cleanRoute=r=>r?.access_route==='codex_web'&&r.mode==='independent'
const reject=(reason,status=400)=>{throw new LibraryError(reason,status)}
export function checkPreference(p){
  if(!accessRoutes.some(r=>r.accessRoute===p?.accessRoute)||!writingModes.some(r=>r.mode===p?.mode))reject('请选择接入方式和写作方式。')
  return {accessRoute:p.accessRoute,mode:p.mode}
}
export async function authorChoice(db,user,selection){
  const pref=await preference(db,user)
  if(!pref){
    if(selection)reject('作者尚未在 AI 接口页保存接入方式和写作方式。',409)
    return null
  }
  const chosen=selection?checkPreference(selection):pref
  if(chosen.accessRoute!==pref.accessRoute||chosen.mode!==pref.mode)reject('本次选择与已保存设置不同，请在书屋确认后重试。',409)
  const notes=selection?.conversationNotes??''
  if(typeof notes!=='string'||notes.length>12000)reject('已确认的讨论要点最多 12000 字。')
  if(chosen.mode==='independent'&&notes.trim())reject('独立写作只接收冻结取材，请移除讨论要点。')
  let lengthRange
  try{lengthRange=chapterLengthRange(selection?.lengthRange?.min,selection?.lengthRange?.max)}catch(e){reject(e.message)}
  if(lengthRange&&chosen.accessRoute!=='subscription_agents')reject('请在订阅写作任务中设置篇幅校验。')
  return {...chosen,conversationNotes:notes.trim(),...lengthRange&&{lengthRange}}
}
export function insertExecution(db,user,id,choice,hash=null,directed=false){
  const {accessRoute,mode,conversationNotes}=choice
  const state=directed?'running':accessRoute==='subscription_agents'?'queued':mode==='independent'?'awaiting_clean_chat':'ready_for_client'
  const stamp=Date.now()
  return db.prepare(`INSERT INTO writing_modes(user_id,task_id,mode,state,created_at,access_route,conversation_notes,length_min,length_max,device_id)
    SELECT user_id,task_id,?,?,?,?,?,?,?,? FROM writing_tasks WHERE user_id=? AND task_id=? AND status='pending' AND expires_at>? AND (? IS NULL OR prompt_hash=?)
    ON CONFLICT(user_id,task_id) DO NOTHING`).bind(mode,state,stamp,accessRoute,conversationNotes,choice.lengthRange?.min??null,choice.lengthRange?.max??null,directed?'director:'+id:null,user,id,stamp,hash,hash)
}
