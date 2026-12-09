// 旧 DB の移行 (設計書 2.6) で使う型。新 DB に書く行は、parse を通った型だけで作る。
import type {
  BatchNo, BinKigo, BinNo, Edaban, HaigoNo, Jikoku, KeiryoKeta, KeiyakuCd, RuikeiBatchNo, RuikeiDaisu,
  SaKeta, ShukkaBi, ShukkaNo, TojitsuRuikeiDaisu,
} from '../../src/domain/primitives.ts';
import type { ZairyoKbn } from '../../src/domain/zairyo-kbn.ts';
import type { DecText } from './decimal-text.ts';

/** 事前検査で止める理由の種類。1〜7 は設計書 2.6 の番号。keishiki は「新 DB の CHECK が拒む値」 */
export type CheckKind =
  | 'oya-nashi' // 1. 親のない子
  | 'suchi' // 2. 数値にならない小数の文字
  | 'code-juufuku' // 3. 大文字にすると重なるコード
  | 'ruikei-juufuku' // 4. 当日伝票累計台数・当日累計バッチ数の重なり
  | 'shukka-no-keiyaku' // 5. 出荷No・契約・配合の対応が崩れている予定
  | 'utsushi-chigai' // 6. 伝票の写しの契約・配合が予定と違う
  | 'hissu-ake' // 7. 必須の値の空き
  | 'keishiki'; // 新 DB の形に合わない値

export const CHECK_LABELS: Readonly<Record<CheckKind, string>> = {
  'oya-nashi': '親のない子 (参照先がない)',
  suchi: '数値にならない小数の文字',
  'code-juufuku': '大文字にすると重なるコード',
  'ruikei-juufuku': '当日伝票累計台数・当日累計バッチ数の重なり',
  'shukka-no-keiyaku': '出荷No・契約・配合の対応が崩れている予定',
  'utsushi-chigai': '伝票の写しの契約・配合が予定と違う',
  'hissu-ake': '必須の値の空き',
  keishiki: '新 DB の形に合わない値',
};

export type Problem = {
  readonly kind: CheckKind;
  /** 旧 DB の表名 */
  readonly table: string;
  /** 旧 DB の行を指す主キー (" / " でつなぐ) */
  readonly key: string;
  readonly message: string;
};

function formatProblems(problems: readonly Problem[]): string {
  const lines = (Object.keys(CHECK_LABELS) as CheckKind[]).flatMap((kind) => {
    const found = problems.filter((p) => p.kind === kind);
    return found.length === 0
      ? []
      : [`■ ${CHECK_LABELS[kind]} (${found.length} 件)`, ...found.map((p) => `  ${p.table} [${p.key}] ${p.message}`)];
  });
  return [`移行を止めました。事前検査で ${problems.length} 件の問題が見つかりました。新 DB には何も書いていません。`, ...lines].join('\n');
}

/** 事前検査で問題が見つかった。業務側に直し方を聞く (設計書 2.6、10 章 No.2) */
export class MigrationBlockedError extends Error {
  readonly problems: readonly Problem[];
  constructor(problems: readonly Problem[]) {
    super(formatProblems(problems));
    this.name = 'MigrationBlockedError';
    this.problems = problems;
  }
}

/** 旧 DB が、この移行の読める形 (旧システムの今の版の 9 表) ではない */
export class LegacyFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LegacyFormatError';
  }
}

/** 新 DB のファイルがすでにある。上書きしない (移行の後に入った実データを消さないため) */
export class TargetExistsError extends Error {
  constructor(path: string) {
    super(`新 DB ${path} がすでにあります。上書きしません。作り直すなら、そのファイルを先に消してください。`);
    this.name = 'TargetExistsError';
  }
}

/** 新 DB にすでに行がある。上書きも追記もしない */
export class TargetNotEmptyError extends Error {
  constructor(tables: readonly string[]) {
    super(`新 DB にすでに行があります (${tables.join(', ')})。移行は空の DB にだけ書きます。`);
    this.name = 'TargetNotEmptyError';
  }
}

// ----- 新 DB に書く行 (設計書 2.3 の列) -----

export type KeiyakuRow = {
  readonly keiyakuCd: KeiyakuCd; readonly sekoshaMei: string; readonly genbaMei: string;
  readonly genbaJusho: string; readonly tel: string; readonly biko: string;
};
export type HaigoRow = {
  readonly haigoNo: HaigoNo; readonly yobikata: string;
  readonly yobiKyodo: number | null; readonly slump: number | null; readonly saidaiSunpo: number | null;
  readonly cementShurui: string; readonly yosekiWarimashi: DecText; readonly biko: string;
  readonly saikotsuzaiRitsu: DecText | null;
};
export type BinRow = {
  readonly binNo: BinNo; readonly zairyoKbn: ZairyoKbn; readonly zairyoMei: string;
  readonly keiryoKeta: KeiryoKeta; readonly shiyo: 0 | 1; readonly binKigo: BinKigo;
};
export type HaigoTanniRow = {
  readonly haigoNo: HaigoNo; readonly binNo: BinNo;
  readonly haigoRyo: DecText | null; readonly tanniRyo: DecText | null; readonly kongoHiritsu: DecText | null;
};
export type SetteiRow = {
  readonly kaishaMei: string; readonly kojoMei: string;
  /** 材料区分 1〜6 の順に 6 つ */
  readonly hanteiKijun: readonly DecText[];
  readonly saKeta: SaKeta;
};
export type ShukkaRow = { readonly shukkaBi: ShukkaBi; readonly shukkaNo: ShukkaNo; readonly keiyakuCd: KeiyakuCd };
export type YoteiRow = {
  readonly shukkaBi: ShukkaBi; readonly shukkaNo: ShukkaNo; readonly edaban: Edaban; readonly haigoNo: HaigoNo;
  readonly yoteiSuryo: DecText; readonly kaishiJikoku: Jikoku; readonly biko: string;
};
export type YoteiShijiRow = {
  readonly shukkaBi: ShukkaBi; readonly shukkaNo: ShukkaNo; readonly edaban: Edaban; readonly binNo: BinNo;
  readonly shijiRyo: DecText;
};
export type JissekiRow = {
  readonly shukkaBi: ShukkaBi; readonly shukkaNo: ShukkaNo; readonly edaban: Edaban; readonly ruikeiDaisu: RuikeiDaisu;
  readonly tojitsuRuikeiDaisu: TojitsuRuikeiDaisu; readonly shaBan: string; readonly seizoRyo: DecText; readonly hatsuJikoku: Jikoku;
};
type DenpyoColumns = {
  readonly shukkaBi: ShukkaBi; readonly shukkaNo: ShukkaNo; readonly edaban: Edaban; readonly ruikeiDaisu: RuikeiDaisu;
  readonly batchNo: BatchNo;
};
export type BatchRow = DenpyoColumns & {
  readonly ruikeiBatchNo: RuikeiBatchNo; readonly keiryoJikoku: Jikoku | null; readonly neriRyo: DecText;
};
export type BatchMeisaiRow = DenpyoColumns & {
  readonly binNo: BinNo; readonly setteiChi: DecText; readonly keiryoChi: DecText; readonly hyomensuiRitsu: DecText | null;
};

/** 新 DB に書く全部の行。書く順 (親が先) に並べてある */
export type NewData = {
  readonly keiyaku: readonly KeiyakuRow[];
  readonly haigo: readonly HaigoRow[];
  readonly bin: readonly BinRow[];
  readonly haigoTanni: readonly HaigoTanniRow[];
  readonly settei: SetteiRow;
  readonly shukka: readonly ShukkaRow[];
  readonly yotei: readonly YoteiRow[];
  readonly yoteiShiji: readonly YoteiShijiRow[];
  readonly jisseki: readonly JissekiRow[];
  readonly batch: readonly BatchRow[];
  readonly batchMeisai: readonly BatchMeisaiRow[];
};

// ----- 移行の記録 -----

export type TableCount = {
  readonly legacy: string;
  readonly legacyCount: number;
  readonly migrated: string;
  readonly migratedCount: number;
};

export type MigrationReport = {
  readonly counts: readonly TableCount[];
  /** SHIJI_RYO が空で、移さなかった出荷指示配合値の行 (設計書 2.5) */
  readonly shijiNullSkipped: number;
  /** バッチの値が行ごとに違い、読み方 (01 R-D15) で 1 つにしたバッチ */
  readonly batchValuesMerged: number;
  /** 計量時刻が空で、NULL にしたバッチ */
  readonly batchKeiryoJikokuNull: number;
  /** 旧にキーがなく、旧の既定値で埋めた設定のキー */
  readonly setteiDefaulted: readonly string[];
  /** 旧にあり、新に対応する列がない設定のキー */
  readonly setteiUnknownKeys: readonly string[];
  /** 移さない _KYU・_IKO の表と行数 */
  readonly leftovers: readonly { readonly table: string; readonly rows: number }[];
};
