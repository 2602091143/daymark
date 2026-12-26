// Runtime-only associations: public articles are never sent an inventory or a star list.
const known = new Map([
  ['codex','openai/codex'],['claude code','anthropics/claude-code'],['vllm','vllm-project/vllm'],
  ['deepseek harness','deepseek-ai/deepseek-harness'],['llama.cpp','ggml-org/llama.cpp'],
  ['daymark','2602091143/daymark']
])
const norm = value => String(value||'').toLowerCase().trim()
export function associations(story,stars,skills) {
  const text=norm([story.title,story.summary].join(' '))
  const names=new Set()
  for(const link of [story.url,...(story.references||[]).map(r=>r.url)]){
    try{
      const u=new URL(link)
      if(u.hostname==='github.com')names.add(norm(u.pathname.split('/').slice(1,3).join('/')))
    }catch{}
  }
  const words=new Set(text.match(/[a-z0-9_./+-]+/g)?.map(word=>word.replace(/[.]+$/,'')))
  const mentions=key=>key.includes(' ')||/[\u4e00-\u9fa5]/.test(key)?text.includes(key):words.has(key)
  for(const [term,repo] of known)if(mentions(term))names.add(repo)
  const repoMatch=repo=>Boolean(repo)&&(names.has(norm(repo))||words.has(norm(repo)))
  const repos=stars.filter(r=>repoMatch(r.name)).slice(0,3)
  const matches=skills.filter(s=>!s.disabled&&(repoMatch(s.upstream?.repo)||
    [s.name,...(s.labels?.tags||[])].map(norm).some(k=>k.length>=4 && !['agent','code','tool','skill','tools','test','github','skills'].includes(k) && mentions(k)))).slice(0,3)
  return {repos,skills:matches}
}
