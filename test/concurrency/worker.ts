// 並行実行テストの子プロセス。親が作った DB ファイルを開き、同じ時刻に始めて、予定と伝票を登録し続ける (設計書 9 章 P5)。
//   node test/concurrency/worker.ts <DB のファイル> <場面> <番号 0 か 1> <開始する時刻 (epoch ミリ秒)>
// 結果は標準出力に JSON で 1 回だけ出す。実際の usecase を呼ぶので、ロックと一意制約はアプリと同じ。
import { openExistingDb } from '../../src/db/connection.ts';
import { formatDenpyo, formatYotei, parseYoteiKey } from '../../src/domain/shukka-key.ts';
import { parseJisseki } from '../../src/domain/rules/jisseki.ts';
import { parseYoteiShinki } from '../../src/domain/rules/yotei.ts';
import { parseShukkaBi } from '../../src/domain/primitives.ts';
import { createJisseki } from '../../src/usecase/jisseki.ts';
import { createYotei } from '../../src/usecase/yotei.ts';

export type Outcome = { readonly op: 'yotei' | 'jisseki'; readonly ok: boolean; readonly no?: string; readonly error?: string };

const DAY = '2026-12-01';
const PER_WORKER = 100;
const CONTRACTS = 20;

const pad2 = (n: number): string => String(n).padStart(2, '0');

function waitUntil(epochMs: number): void {
  const ms = epochMs - Date.now();
  if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function main(args: readonly string[]): Outcome[] {
  const [dbFile, scenario, idText, startAtText] = args;
  if (dbFile === undefined || scenario === undefined || idText === undefined || startAtText === undefined) throw new Error('引数が足りません');
  const id = Number(idText);
  const db = openExistingDb(dbFile);
  const day = parseShukkaBi(DAY);
  if (day === null) throw new Error('出荷日');
  const out: Outcome[] = [];
  waitUntil(Number(startAtText));

  const yotei = (contract: number, haigo: number): void => {
    const parsed = parseYoteiShinki({ shukka_bi: DAY, keiyaku_cd: `K${pad2(contract + 1)}`, haigo_no: `H${pad2(haigo + 1)}`, yotei_suryo: '10', kaishi_jikoku: '08:00', biko: '' });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
    const r = createYotei(db, parsed.value);
    out.push(r.ok ? { op: 'yotei', ok: true, no: formatYotei(r.value) } : { op: 'yotei', ok: false, error: JSON.stringify(r.error) });
    if (!r.ok) return;
    jisseki(r.value);
  };
  const jisseki = (key: Parameters<typeof createJisseki>[1]): void => {
    const parsed = parseJisseki({ sha_ban: `W${id}`, seizo_ryo: '1.5', hatsu_jikoku: '08:10' });
    if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
    const r = createJisseki(db, key, parsed.value);
    out.push(r.ok ? { op: 'jisseki', ok: true, no: `${formatDenpyo(r.value.key)}#${r.value.tojitsuRuikeiDaisu}` } : { op: 'jisseki', ok: false, error: JSON.stringify(r.error) });
  };

  for (let i = 0; i < PER_WORKER; i++) {
    if (scenario === 'mixed') {
      // 2 つのプロセスが同じ 20 契約に、違う配合 (0〜4 と 5〜9) の予定を足す。足した予定にすぐ伝票も足す
      const c = i + PER_WORKER * id;
      yotei(c % CONTRACTS, Math.floor(c / CONTRACTS));
    } else if (scenario === 'same-combo') {
      // 2 つのプロセスが、同じ日・同じ契約・同じ配合の予定を同時に登録しようとする。勝つのは 1 つだけ
      if (i < CONTRACTS) {
        const parsed = parseYoteiShinki({ shukka_bi: DAY, keiyaku_cd: `K${pad2(i + 1)}`, haigo_no: 'H01', yotei_suryo: '10', kaishi_jikoku: '08:00', biko: '' });
        if (!parsed.ok) throw new Error(JSON.stringify(parsed.errors));
        const r = createYotei(db, parsed.value);
        out.push(r.ok ? { op: 'yotei', ok: true, no: formatYotei(r.value) } : { op: 'yotei', ok: false, error: JSON.stringify(r.error) });
      }
    } else if (scenario === 'same-yotei') {
      // 2 つのプロセスが、同じ 1 つの予定に伝票を足し続ける (予定は親が作ってある)
      const key = parseYoteiKey(day, '001-01');
      if (key === null) throw new Error('予定のキー');
      jisseki(key);
    } else {
      throw new Error(`知らない場面です: ${scenario}`);
    }
  }
  db.close();
  return out;
}

process.stdout.write(`${JSON.stringify(main(process.argv.slice(2)))}\n`);
