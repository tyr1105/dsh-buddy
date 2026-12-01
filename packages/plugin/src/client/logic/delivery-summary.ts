/**
 * 交付摘要：从交付的文本文件里取第一段正文，放在交付卡和总管私聊的交付汇报里，主人不用点开文件就知道做出了什么。
 *
 * 为什么在界面取：文件读取已经有一条只读、带路径检查的命令（readJobEvidenceText），摘要只是把读到的文字截一段，
 * 不需要另存一份，也不调用模型。读一次缓存起来，同一个文件不重复读。
 */
import { useEffect, useState } from 'react'

/** 摘要最多多少字。 */
export const SUMMARY_MAX_CHARS = 160

/** 去掉一行里常见的 Markdown 记号（加粗、行内代码、链接写法），留下文字。 */
function plainLine(line: string): string {
  return line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]{1,3}([^*_`]+)[*_`]{1,3}/g, '$1')
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '')
    .trim()
}

/**
 * 第一段正文：跳过文件头（--- 包起来的）、标题、引用、表格、分隔线、代码块和太短的行（日期、署名这类），
 * 取第一段像正文的文字，超过上限截断加「…」。找不到返回 null。
 */
export function firstParagraph(text: string, max = SUMMARY_MAX_CHARS): string | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let i = 0
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---')
    i = end < 0 ? 0 : end + 1
  }
  let inCode = false
  let para: string[] = []
  const flush = (): string | null => {
    const joined = para.join('').trim()
    para = []
    return [...joined].length >= 20 ? joined : null
  }
  for (; i < lines.length; i += 1) {
    const raw = lines[i]!
    const line = raw.trim()
    if (line.startsWith('```')) { inCode = !inCode; continue }
    if (inCode) continue
    const skip = line === '' || line.startsWith('#') || line.startsWith('>') || line.startsWith('|') || /^[-*_]{3,}$/.test(line)
    if (skip) {
      const got = flush()
      if (got !== null) return clip(got, max)
      continue
    }
    const plain = plainLine(line)
    if (plain !== '') para.push(plain)
  }
  const got = flush()
  return got === null ? null : clip(got, max)
}

function clip(text: string, max: number): string {
  const chars = [...text]
  return chars.length <= max ? text : `${chars.slice(0, max).join('')}…`
}

/** 读文本的函数形状（与 client/api.ts 的 readJobEvidenceText 一致）。 */
export type SummaryReader = (input: { jobId: string; submissionId: string; evidenceId: string }) =>
  Promise<{ ok: boolean; error?: string; data?: { text: string } }>

/** 已读到的摘要：键是「交回编号/证据编号」，值是摘要（取不到为 null）。 */
const cache = new Map<string, string | null>()

/** 读出摘要。没有文件、读不出来都返回 null（不写原因：摘要只是方便，文件条还在，主人可以直接点开）。 */
export function useDeliverySummary(ref: { jobId: string; submissionId: string; evidenceId: string } | null, read: SummaryReader): string | null {
  const key = ref === null ? null : `${ref.submissionId}/${ref.evidenceId}`
  const [summary, setSummary] = useState<string | null>(() => (key === null ? null : cache.get(key) ?? null))
  useEffect(() => {
    if (ref === null || key === null) { setSummary(null); return }
    if (cache.has(key)) { setSummary(cache.get(key) ?? null); return }
    let alive = true
    void read(ref).then(result => {
      const text = result.ok && result.data !== undefined ? firstParagraph(result.data.text) : null
      cache.set(key, text)
      if (alive) setSummary(text)
    }).catch(() => { if (alive) setSummary(null) })
    return () => { alive = false }
    // ref 的内容由 key 代表。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return summary
}
