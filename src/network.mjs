import { execFile } from 'node:child_process'
import { Agent, get } from 'node:https'
import { join } from 'node:path'
import { pipeline } from 'node:stream'
import { createBrotliDecompress, createUnzip } from 'node:zlib'
import { promisify } from 'node:util'

const run = promisify(execFile)

// Read only the current user's manual Internet Settings. No PAC execution, credentials
// or remote proxy discovery. Do not change Electron, globalAgent or other plugins.
async function systemSettings() {
  if (process.platform !== 'win32' || !process.env.SystemRoot) return {}
  const key = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'
  const { stdout } = await run(join(process.env.SystemRoot,'System32','reg.exe'),
    ['query',key,'/f','Proxy*'], { windowsHide:true, timeout:2000 })
  return Object.fromEntries([...stdout.matchAll(/^[ \t]+(ProxyEnable|ProxyServer|ProxyOverride)[ \t]+REG_\w+[ \t]+([^\r\n]+)/gm)]
    .map(([,key,value])=>[key,value.trim()]))
}

export function localProxy(settings) {
  if (Number(settings.ProxyEnable)!==1) return
  const parts=String(settings.ProxyServer||'').split(';').map(s=>s.trim())
  const value=parts.find(s=>/^https=/i.test(s))?.slice(6) ?? (parts.length===1?parts[0]:'')
  const match=/^(?:(https?):\/\/)?(127\.0\.0\.1|localhost|\[::1\]):([1-9]\d{0,4})$/i.exec(value)
  if(!match || Number(match[3])>65535)return
  const bypass=String(settings.ProxyOverride||'').split(';').map(s=>s.trim()).filter(s=>s && s!=='<local>')
  return { HTTPS_PROXY:(match[1]||'http')+'://'+match[2]+':'+match[3], NO_PROXY:bypass.join(',') }
}

// Native https does not perform fetch's transparent decompression. Stream the
// decoded data so the same 5 MiB limit applies to both transports.
export function decodedBody(res) {
  const encoding=res.headers['content-encoding']?.trim().toLowerCase()
  if(!encoding || encoding==='identity')return res
  const decoder=encoding==='br' ? createBrotliDecompress() :
    ['gzip','deflate'].includes(encoding) ? createUnzip() : null
  if(!decoder){
    res.destroy()
    throw Error('不支持的压缩格式')
  }
  // The reader sees stream errors. pipeline also tears down the socket on early exit.
  return pipeline(res,decoder,err=>{if(err&&!decoder.destroyed)decoder.destroy(err)})
}

async function proxyRequest(agent,address,options) {
  let url=new URL(address)
  for(let hop=0; hop<=5; hop++){
    const res=await new Promise((resolve,reject)=>{
      get(url,{agent,...options,headers:{...options.headers,'Accept-Encoding':'gzip, deflate, br'}},resolve).on('error',reject)
    })
    if(options.redirect!=='error' && !options.headers.Authorization && [301,302,303,307,308].includes(res.statusCode) && res.headers.location){
      res.destroy()
      const next=new URL(res.headers.location,url)
      const githubBlog=['github.blog','blog.github.com']
      if(next.protocol!=='https:' || next.username || next.password || next.port ||
        (next.hostname!==url.hostname && !(githubBlog.includes(url.hostname)&&githubBlog.includes(next.hostname))))
        throw Error('订阅地址跳转异常')
      url=next
      continue
    }
    const status=res.statusCode
    if(status<200 || status>=300){
      res.destroy()
      return {ok:false,status,headers:new Headers(res.headers)}
    }
    return {ok:true,status,body:decodedBody(res)}
  }
  throw Error('订阅地址跳转过多')
}

// Each agent belongs to one read-only batch. OAuth and translation stay on their original transport.
export async function withNewsNetwork(read, env=process.env, settings=systemSettings) {
  const [major,minor]=process.versions.node.split('.').map(Number)
  const custom=env.https_proxy || env.HTTPS_PROXY || env.http_proxy || env.HTTP_PROXY
  if(env.DSH_DAYMARK_NEWS_PROXY==='off' || custom || major===24 && minor<5)
    return read(fetch,'')
  const proxyEnv=localProxy(await settings().catch(()=>({})))
  if(!proxyEnv)return read(fetch,'')
  proxyEnv.NO_PROXY=[proxyEnv.NO_PROXY,env.no_proxy||env.NO_PROXY].filter(Boolean).join(',')
  const agent=new Agent({proxyEnv,keepAlive:true,timeout:12000})
  try { return await read((url,options)=>proxyRequest(agent,url,options),'Windows 系统代理') }
  finally { agent.destroy() }
}

export function withGithubNetwork(read,env=process.env){
  return withNewsNetwork((request,network)=>read(async (address,options={})=>{
    const url=new URL(address)
    if(!['https://api.github.com','https://github.com','https://githubtrending.today'].includes(url.origin) ||
      url.username || url.password || (options.headers?.Authorization && url.origin!=='https://api.github.com'))
      throw Error('无效 GitHub 地址')
    const response=await request(address,{...options,redirect:'error'})
    if(!response.ok || response instanceof Response)return response
    return new Response(response.body,{status:response.status})
  },network),env)
}
