import { z } from 'zod';

const id = z.string().trim().min(1);
const name = z
  .string()
  .trim()
  .regex(/^[\p{L}\p{N}_.-]{1,80}$/u);
const content = z
  .string()
  .trim()
  .min(1)
  .max(16000)
  .refine((value) => !value.includes('\0'));
const selection = { accountIds: z.array(id).min(1).optional(), all: z.literal(true).optional() };
export const schemas = {
  list_skills: {},
  list_account_skills: { accountId: id },
  install_skill: { accountId: id, name, content },
  install_skill_batch: { ...selection, name, content },
  update_skill: { accountId: id, name, content },
  remove_skill: { accountId: id, name },
  health_check: { accountIds: selection.accountIds },
};

function reject(message) {
  throw Object.assign(new Error(message), { status: 400 });
}

export function accountTools(db, bridge, occupied) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS skills (
      accountId TEXT NOT NULL, name TEXT NOT NULL, content TEXT NOT NULL,
      PRIMARY KEY(accountId,name)
    );
    CREATE TABLE IF NOT EXISTS health (
      accountId TEXT PRIMARY KEY, state TEXT NOT NULL, checkedAt TEXT NOT NULL
    );
  `);
  const checking = new Set();
  const getHealth = db.prepare('SELECT state,checkedAt FROM health WHERE accountId=?');
  const getSkills = db.prepare('SELECT name,content FROM skills WHERE accountId=? ORDER BY name');
  function record(id, state) {
    db.prepare('INSERT OR REPLACE INTO health VALUES (?,?,?)').run(id, state, new Date().toISOString());
  }
  function decorate(accounts) {
    return accounts
      .map((a) => ({
        ...a,
        health: getHealth.get(a.id),
        checking: checking.has(a.id),
        skills: getSkills.all(a.id).map((s) => s.name),
      }))
      .sort((a, b) => rank(a) - rank(b));
  }
  function rank(a) {
    if (a.health?.state === 'error') return 2;
    return a.status !== 'signed_in' || a.health?.state === 'signed_out' ? 1 : 0;
  }
  async function check(a) {
    if (checking.has(a.id) || occupied(a) || a.busy || a.locked)
      return { accountId: a.id, state: 'skipped_busy' };
    checking.add(a.id);
    try {
      let state;
      try {
        state = await bridge.check(a.id);
      } catch {
        state = 'error';
      }
      record(a.id, state);
      return { accountId: a.id, ...getHealth.get(a.id) };
    } finally {
      checking.delete(a.id);
    }
  }
  async function execute(action, input) {
    if (!Object.hasOwn(schemas, action)) reject('Thao tác không hợp lệ.');
    const parsed = z.strictObject(schemas[action]).safeParse(input);
    if (!parsed.success) reject('Kiểm tra tên skill, nội dung và tài khoản.');
    const { accountId, accountIds, all, name, content } = parsed.data;
    if (action === 'install_skill_batch' && Boolean(all) === Boolean(accountIds))
      reject('Chọn accountIds hoặc all=true.');
    const accounts = await bridge.list();
    const ids = [...new Set(accountId ? [accountId] : (accountIds ?? accounts.map((a) => a.id)))];
    const selected = ids.map((key) => accounts.find((a) => a.id === key));
    if (selected.some((a) => !a)) reject('Có ID tài khoản không tồn tại. Chưa thay đổi tài khoản nào.');
    if (action === 'health_check') {
      const results = [];
      for (let i = 0; i < selected.length; i += 3)
        results.push(...(await Promise.all(selected.slice(i, i + 3).map(check))));
      return { results };
    }
    if (action === 'list_skills')
      return { accounts: decorate(accounts).map(({ id, label, skills }) => ({ id, label, skills })) };
    if (action === 'list_account_skills')
      return {
        accountId,
        skills: getSkills.all(accountId).map((s) => ({ name: s.name, characters: s.content.length })),
      };
    const install = action.startsWith('install_');
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const key of ids) {
        const skills = getSkills.all(key);
        const existing = skills.find((s) => s.name === name);
        if (install && existing && existing.content !== content)
          reject('Skill đã có nội dung khác. Dùng update_skill cho tài khoản cần sửa.');
        if (!install && !existing) reject('Tài khoản chưa cài skill này.');
        if (action === 'remove_skill')
          db.prepare('DELETE FROM skills WHERE accountId=? AND name=?').run(key, name);
        else {
          const size = skills
            .filter((s) => s.name !== name)
            .reduce((n, s) => n + s.content.length + s.name.length + 8, 0);
          if (size + content.length + name.length + 8 > 24000)
            reject('Tổng hướng dẫn của một tài khoản vượt 24.000 ký tự.');
          db.prepare('INSERT OR REPLACE INTO skills VALUES (?,?,?)').run(key, name, content);
        }
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return { name, accountIds: ids, action };
  }
  function apply(id, prompt) {
    const skills = getSkills.all(id);
    if (!skills.length) return prompt;
    return (
      skills.map((s) => '## ' + s.name + '\n' + s.content).join('\n\n') + '\n\n## Yêu cầu hiện tại\n' + prompt
    );
  }
  return {
    decorate,
    execute,
    apply,
    record,
    checking,
    available: (id) => !checking.has(id) && !['error', 'signed_out'].includes(getHealth.get(id)?.state),
  };
}
