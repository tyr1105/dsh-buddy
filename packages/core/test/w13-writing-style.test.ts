/** W13 去 AI 味（2026-12-01）：身份文件带「怎么写东西」，执行者和核对人的说明里有成品写法和套话提醒，总管守则不再给固定句式。 */
import { describe, expect, it } from 'vitest';
import { createTestContext } from '../src/io/testing/create-test-context.js';
import { botFixture } from './model-fixtures.js';
import { renderBotAgentsMd, WRITING_RULES } from '../src/memory/render.js';
import { CHIEF_RULES_TEXT } from '../src/wake/chief-packet.js';
import { DELIVERABLE_STYLE_LINE, REVIEW_STYLE_LINE } from '../src/wake/job-section.js';
import { byteLength } from '../src/util/text.js';

function context() {
  const ctx = createTestContext(); ctx.store.table('bots').put({ ...botFixture, createdAt: ctx.clock.now(), updatedAt: ctx.clock.now() }); return ctx;
}

describe('身份文件里的写作规矩', () => {
  it('员工和总管的身份文件都有「怎么写东西」，点名禁用的套话和自我声明', () => {
    const ctx = context();
    for (const bot of [botFixture, { ...botFixture, role: 'chief' as const }]) {
      const text = renderBotAgentsMd(ctx, bot);
      expect(text).toContain('## 怎么写东西');
      for (const phrase of ['方向不用再犹豫', '这一点是我的判断，不是官方说法', '「怎样算做完」是给核对人用的清单，不是提纲']) expect(text).toContain(phrase);
    }
  });
  it('写作规矩在固定段：很长的志向也挤不掉它，身份文件仍在上限之内', () => {
    const ctx = context();
    for (let i = 0; i < 80; i++) ctx.store.table('aspirations').put({ id: `asp_${String(i).padStart(10, '0')}`, botId: botFixture.id, text: `很长的志向${'字'.repeat(60)}${i}`, status: 'active', approved: true, createdBy: 'owner', createdAt: ctx.clock.now() });
    const text = renderBotAgentsMd(ctx, botFixture);
    expect(text).toContain(WRITING_RULES);
    expect(byteLength(text)).toBeLessThanOrEqual(ctx.settings.botAgentsMaxBytes);
  });
});

describe('交活和核对说明', () => {
  it('执行者：验收条目不是提纲；核对人：套话只提建议、不打回', () => {
    expect(DELIVERABLE_STYLE_LINE).toContain('不是提纲');
    expect(REVIEW_STYLE_LINE).toContain('不算不符，不打回');
  });
});

describe('总管守则不再给固定句式', () => {
  it('去掉「其他不变」「理由：……」「才会再来问你」这类照填的句子，换成口语例句', () => {
    for (const old of ['已改好：把 X 由 A 改为 B，其他不变。', '收到：把 X 由 A 改为 B', '以及什么情况才会再来问你', '「这件事由某某（岗位名称）执行，某某在交付前核对。理由：……」', '这是一次性的需要，由我自己完成，不新增员工。']) {
      expect(CHIEF_RULES_TEXT).not.toContain(old);
    }
    expect(CHIEF_RULES_TEXT).toContain('有问题我再来找你');
  });
});
