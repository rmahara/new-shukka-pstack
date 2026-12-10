import { kijunField, SETTEI_MAX } from '../../domain/rules/settei.ts';
import { ZAIRYO_KBN, ZAIRYO_KBNS } from '../../domain/zairyo-kbn.ts';
import type { SessionUser } from '../../usecase/auth.ts';
import { errorSummary, hiddenInput, selectRow, staleBlock, textRow, type FormState } from './form.ts';
import { html, type Html } from './html.ts';
import { page } from './layout.ts';

const LABELS = [
  ['kaisha_mei', '会社名'], ['kojo_mei', '工場名'],
  ...ZAIRYO_KBNS.map((k) => [kijunField(k), `合否判定基準（${ZAIRYO_KBN[k].mei}）`] as const),
  ['sa_keta', '差（%）の小数桁'],
] as const;

const SA_OPTIONS = [0, 1, 2].map((k) => [String(k), String(k)] as const);

type View = { readonly user: SessionUser; readonly flash: string | null; readonly state: FormState; readonly canEdit: boolean };

export function setteiPage({ user, flash, state, canEdit }: View): Html {
  return page({
    title: '設定',
    user,
    flash,
    body: html`<p class="hint">帳票の合否判定基準と差の小数桁は、システム全体の設定です。帳票の出力条件の画面で値を変えても、ここには保存されません。${canEdit ? '' : '一般の利用者は見るだけです。'}</p>
${errorSummary(state.errors, state.notice)}${canEdit ? staleBlock(state, LABELS) : ''}
<form method="post" action="/admin/settei" class="form form-wide" data-guard>
  <fieldset ${canEdit ? '' : 'disabled'}>
  ${hiddenInput('version', state.version ?? 0)}
  ${textRow({ label: '会社名', name: 'kaisha_mei', state, maxlength: SETTEI_MAX.kaishaMei })}
  ${textRow({ label: '工場名', name: 'kojo_mei', state, maxlength: SETTEI_MAX.kojoMei })}
  ${ZAIRYO_KBNS.map((k) => textRow({ label: `合否判定基準（${ZAIRYO_KBN[k].mei}）±%`, name: kijunField(k), state, maxlength: 7, inputmode: 'decimal', required: true }))}
  ${selectRow({ label: '差（%）の小数桁', name: 'sa_keta', state, options: SA_OPTIONS })}
  ${canEdit ? html`<div class="actions"><button type="submit">保存</button></div>` : ''}
  </fieldset>
</form>`,
  });
}
