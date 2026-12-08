import {createInterface} from 'node:readline'
import {parseArgs} from 'node:util'
import {clientPath,defaultDirectory,readClientToken} from './mcp-access.mjs'

const send=value=>process.stdout.write(JSON.stringify(value)+'\n')
const failure=(id,code,message)=>({jsonrpc:'2.0',id,error:{code,message}})

async function run() {
  const {values}=parseArgs({options:{port:{type:'string',default:'4180'},'data-dir':{type:'string'}}})
  const port=Number(values.port)
  if (!Number.isInteger(port)||port<1||port>65535) throw Error('本机书屋端口无效。')
  const token=await readClientToken(values['data-dir']??defaultDirectory).catch(()=>{
    throw Error('请先用 --ai-access 启动本机书屋，并确认数据目录一致。')
  })
  const url='http://127.0.0.1:'+port+clientPath
  let protocol
  const session=createInterface({input:process.stdin,crlfDelay:Infinity})
  for await (const line of session) {
    let input
    try { input=JSON.parse(line) }
    catch { send(failure(null,-32700,'Invalid JSON'));continue }
    try {
      const headers={Authorization:'Bearer '+token,'Content-Type':'application/json',Accept:'application/json, text/event-stream'}
      if (protocol&&input?.method!=='initialize') headers['MCP-Protocol-Version']=protocol
      const response=await fetch(url,{method:'POST',headers,body:line,redirect:'error',signal:AbortSignal.timeout(60_000)})
      if (response.status===202) continue
      if (!response.ok) throw Error('本机书屋连接不可用。请核对端口、权限和数据目录，重置凭据后需重启客户端。')
      const result=await response.json()
      if (input?.method==='initialize') protocol=result.result?.protocolVersion
      send(result)
    } catch (error) {
      if (input?.id!=null || input===null) send(failure(input?.id??null,-32000,
        '本机书屋连接不可用。请检查服务和连接权限，再重试。'))
    }
  }
}

run().catch(error=>{process.stderr.write(error.message+'\n');process.exitCode=1})
