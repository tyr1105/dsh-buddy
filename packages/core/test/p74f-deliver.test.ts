/**
 * P74f 的测试：交付（核对通过之后由中心把结果交给主人）、「待你处理」的一件事条目规则、同一时刻的条目共存。
 * 走真实 Hub：真实的核对、状态机、巡检，假时钟（每次推进不超过 10 分钟）。
 * 断言要证明的机制不依赖额度灯。
 */
import { describe, expect, it } from 'vitest';
import { createInboxItem } from '../src/outreach/inbox.js';
import { delivered, deliveryCard, openItems, threadOf, tick, MINUTE, INTERNAL, type JobFix } from './p74f-fixtures.js';
import { eventsOf, wakesOf } from './p74c-fixtures.js';
import { jobCardView } from '../src/api/job-card-views.js';

describe('3 核对通过之后由中心交付', () => {
  it('主题里落交付卡（卡上只讲结果，不逐条报符合）、总管私聊一张交付汇报卡、「待你处理」一条（一个按钮、无默认选项、不到期）；总管没有新唤醒', async () => {
    const { fix, job } = await delivered();
    const topic = threadOf(fix.ctx, job.topicId);
    // 主题里不再另说一句「N 条全部符合」：结果那句话在交付卡上。
    expect(topic.some(row => row.from === fix.chief.id && row.kind === 'reply' && row.text.includes('已做完'))).toBe(false);
    expect(deliveryCard(fix, job)).toMatchObject({ from: fix.chief.id, refId: `delivery:${job.id}#1`, text: '会员定价页　按约定第 1 版' });
    const card = jobCardView(fix.ctx, `delivery:${job.id}#1`);
    expect(card).toMatchObject({ kind: 'delivery', sentence: '会员定价页做完了，等你验收。', items: [] });
    // 总管私聊：交付汇报卡，结果一句话、交付的文件、可以验收、能跳到主题。
    const note = threadOf(fix.ctx, fix.chief.id).find(row => row.kind === 'job_card' && row.refId === `deliverynote:${job.id}#1`);
    expect(note).toMatchObject({ from: fix.chief.id, text: '会员定价页做完了，等你验收。' });
    expect(jobCardView(fix.ctx, note!.refId)).toMatchObject({ kind: 'delivery_note', sentence: '会员定价页做完了，等你验收。', accept: true, topicId: job.topicId, jobId: job.id, phase: 'awaiting' });
    expect(threadOf(fix.ctx, fix.chief.id).some(row => row.text.includes('内容在这件事的主题里'))).toBe(false);
    const items = openItems(fix, job.id);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ type: 'question', botId: fix.chief.id, subjectKey: `job:${job.id}:accept:1`, refId: job.id, topicId: job.topicId,
      title: '会员定价页：待你验收', body: '做完了，等你验收。哪里不满意，在对话里写出来，能对上约定的第几条更好。',
      options: ['验收通过'], defaultOption: null, expiresAt: null, priority: 'P1' });
    expect(fix.ctx.store.table('jobs').get(job.id)).toMatchObject({ inboxId: items[0]!.id, state: 'awaiting_owner' });
    // 总管没有新的唤醒，也没有排队。
    expect(wakesOf(fix, fix.chief.id, job.id)).toHaveLength(0);
    expect(fix.ctx.store.table('queue').list(row => row.botId === fix.chief.id && row.jobId === job.id)).toHaveLength(0);
    // 事件：reviewed 之后有一条 delivered，带交付时核对的结果。
    const events = eventsOf(fix.ctx, job.id).map(row => row.kind);
    expect(events.indexOf('delivered')).toBeGreaterThan(events.indexOf('reviewed'));
    expect(eventsOf(fix.ctx, job.id).find(row => row.kind === 'delivered')!.data).toMatchObject({ stage: 1, deliveryChecks: [{ no: 1, ok: true }] });
    for (const row of [...topic, ...threadOf(fix.ctx, fix.chief.id)]) if (row.kind !== 'work') expect(row.text).not.toMatch(INTERNAL);
  });

  it('总管自己核对时，交付卡同样只讲结果', async () => {
    const { fix, job } = await delivered([], { reviewer: '总管' });
    expect(jobCardView(fix.ctx, `delivery:${job.id}#1`)).toMatchObject({ sentence: '会员定价页做完了，等你验收。', items: [] });
  });

  it('交付时核对的条目：按时交付判符合；过了交付时间判不符，交付卡只列这一条并写「已过交付时间」', async () => {
    // 过期：核对通过之前，把交付时间改到过去（按时的例子是上一条测试）。
    const { fix, job } = await delivered([], { deliveryItems: [1] });
    // 事后再造一件过期的事：改交付时间并重新让巡检补齐，验证判定口径。
    const late = { ...job, dueAt: (job.deliveredAt ?? 0) - 1 };
    fix.ctx.store.table('jobs').put(late);
    for (const item of openItems(fix, job.id)) fix.ctx.store.table('inbox').patch(item.id, { status: 'withdrawn', answer: '测试', answeredAt: fix.ctx.clock.now() });
    fix.ctx.store.table('jobs').put({ ...late, delivery: null, inboxId: null });
    await tick(fix, MINUTE);
    const last = eventsOf(fix.ctx, job.id).filter(row => row.kind === 'delivered').at(-1)!;
    expect(last.data).toMatchObject({ deliveryChecks: [{ no: 1, ok: false, note: '已过交付时间' }] });
    const card = jobCardView(fix.ctx, `delivery:${job.id}#1`);
    expect(card).toMatchObject({ sentence: '会员定价页做完了，等你验收。第 1 条过了约定的交付时间。' });
    expect(card?.kind === 'delivery' ? card.items.map(item => [item.no, item.verdict.label, item.note]) : null).toEqual([[1, '不符', '已过交付时间']]);
  });
});

describe('巡检兜底：缺验收条目时补齐，不重复', () => {
  it('验收条目被撤回、交付记录还在：下一个 tick 补一条新的，交付卡不再多落', async () => {
    const { fix, job } = await delivered();
    const cards = () => threadOf(fix.ctx, job.topicId).filter(row => row.kind === 'job_card' && row.refId?.startsWith('delivery:')).length;
    expect(cards()).toBe(1);
    for (const item of openItems(fix, job.id)) fix.ctx.store.table('inbox').patch(item.id, { status: 'withdrawn', answer: '测试', answeredAt: fix.ctx.clock.now() });
    await tick(fix, MINUTE);
    expect(openItems(fix, job.id)).toHaveLength(1);
    expect(cards()).toBe(1);
    await tick(fix, MINUTE);
    expect(openItems(fix, job.id)).toHaveLength(1);
  });
});

describe('4 「待你处理」里一件事条目的强制检查', () => {
  const base = (fix: JobFix, jobId: string, kind: string, options: string[]) => ({
    botId: fix.chief.id, type: 'question' as const, title: 't', body: 'b', options, defaultOption: null, expiresAt: null, priority: 'P1' as const,
    refId: jobId, subjectKey: `job:${jobId}:${kind}`,
  });

  it('验收条目：选项必须恰好是「验收通过」；有默认选项或会到期都被拒', async () => {
    const { fix, job } = await delivered();
    const wrong = { ...base(fix, job.id, 'accept:9', ['验收通过', '再看看']) };
    expect(() => createInboxItem(fix.ctx, wrong)).toThrow('验收条目的选项必须恰好是「验收通过」');
    expect(() => createInboxItem(fix.ctx, { ...base(fix, job.id, 'accept:9', ['验收通过']), defaultOption: '验收通过' })).toThrow('不能有默认选项');
    expect(() => createInboxItem(fix.ctx, { ...base(fix, job.id, 'accept:9', ['验收通过']), expiresAt: fix.ctx.clock.now() + 1000 })).toThrow('不会到期');
  });

  it('三轮不过条目 2 到 3 个办法；回合上限条目恰好「再给 N 个回合」「先停下」（N 取默认值）', async () => {
    const { fix, job } = await delivered();
    expect(() => createInboxItem(fix.ctx, base(fix, job.id, 'escalate:1', ['A　只有一个办法']))).toThrow('需要 2 到 3 个办法');
    // P76f：新条目必须是「追加 n 个回合」「缩小范围」「暂停」；旧条目的「再给 8 个回合」「暂停」两项仍认；其余写法被拒。
    expect(() => createInboxItem(fix.ctx, base(fix, job.id, 'cap:16', ['再给 3 个回合', '暂停']))).toThrow('预计消耗条目的选项必须是');
    expect(createInboxItem(fix.ctx, base(fix, job.id, 'cap:16', ['再给 8 个回合', '暂停'])).options).toEqual(['再给 8 个回合', '暂停']);
  });
});

describe('12 同一时刻的条目互不撤回；同一件事新建条目时撤回它自己的旧条目', () => {
  it('另一件事的条目不受影响；同一件事新建 job 条目时，旧的那条被撤回', async () => {
    const { fix, job } = await delivered();
    // 另一件事（造一条别的事的验收条目）和约定确认条目，与这件事的条目共存。
    const other = createInboxItem(fix.ctx, { botId: fix.chief.id, type: 'question', title: '别的事：待你验收', body: 'b', options: ['验收通过'],
      defaultOption: null, expiresAt: null, priority: 'P1', refId: 'job_zzzzzzzzzz', subjectKey: 'job:job_zzzzzzzzzz:accept:1' });
    const confirm = createInboxItem(fix.ctx, { botId: fix.chief.id, type: 'question', title: '约定', body: 'b', options: ['按建议，定了'],
      defaultOption: null, expiresAt: null, priority: 'P1', refId: 'agr_zzzzzzzzzz', subjectKey: 'agreement:agr_zzzzzzzzzz:1' });
    const mine = openItems(fix, job.id)[0]!;
    const next = createInboxItem(fix.ctx, { botId: fix.chief.id, type: 'question', title: '会员定价页：回合用到上限', body: 'b', options: ['再给 8 个回合', '暂停'],
      defaultOption: null, expiresAt: null, priority: 'P1', refId: job.id, subjectKey: `job:${job.id}:cap:16` });
    expect(fix.ctx.store.table('inbox').get(mine.id)).toMatchObject({ status: 'withdrawn' });
    expect(openItems(fix, job.id).map(row => row.id)).toEqual([next.id]);
    expect(fix.ctx.store.table('inbox').get(other.id)!.status).toBe('open');
    expect(fix.ctx.store.table('inbox').get(confirm.id)!.status).toBe('open');
  });
});
