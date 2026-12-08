import {writingModeTools} from './writing-mode-contract.js'

export const previewChoice = Object.freeze({accessRoute:'codex_web',mode:'original'})

async function jsonRequest(url,data) {
  const response = await fetch(url,{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify(data)
  })
  const result = await response.json()
  if (!response.ok) throw Error(result.message || '无法完成本地任务。')
  return result
}

export function runPreviewTask(taskId) {
  return jsonRequest('/api/preview-draft?'+new URLSearchParams({task:taskId}),{})
}

export function setPreviewPreference() {
  return jsonRequest('/api/writing-modes',{action:'preferences',...previewChoice})
}

export const browserModeTools=writingModeTools.map(def=>({...def,async execute(args={}){
  try {
    const result = await jsonRequest('/api/writing-modes',{action:'tool',name:def.name,args})
    return {content:[{type:'text',text:JSON.stringify(result)}]}
  } catch (error) {
    return {isError:true,content:[{type:'text',text:error.message}]}
  }
}}))
