// src/web/public/app.js (未保存の入力の警告。設計書 8 章 No.12) を、DOM の代わりの小さな偽物の中で動かして確かめる。
// 入力を変えたまま、別のフォーム (出荷日の「表示」などの GET) を送ると、警告なしで入力が消える穴があった。
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

type Listener = (event: Record<string, unknown>) => void;

function loadApp() {
  const listeners = new Map<string, Listener>();
  class FakeElement { closest(selector: string): FakeElement | null { return selector === 'form[data-guard]' ? this : null; } }
  class FakeForm {
    readonly dataset: Record<string, string> = {};
    readonly guarded: boolean;
    constructor(guarded: boolean) { this.guarded = guarded; }
    hasAttribute(name: string): boolean { return name === 'data-guard' && this.guarded; }
  }
  const register = (type: string, listener: Listener) => { listeners.set(type, listener); };
  const sandbox = {
    document: { addEventListener: register },
    window: { addEventListener: register, confirm: () => true },
    Element: FakeElement,
    HTMLFormElement: FakeForm,
  };
  vm.runInNewContext(readFileSync(new URL('../../src/web/public/app.js', import.meta.url), 'utf8'), sandbox);
  const fire = (type: string, event: Record<string, unknown>): boolean => {
    let prevented = false;
    listeners.get(type)?.({ ...event, preventDefault: () => { prevented = true; } });
    return prevented;
  };
  return { fire, FakeForm, FakeElement };
}

describe('未保存の入力の警告 (app.js)', () => {
  it('入力を変えて、そのまま別のページへ移ろうとすると警告する。送信したあとは警告しない', () => {
    const { fire, FakeForm, FakeElement } = loadApp();
    fire('input', { target: new FakeElement() });
    expect(fire('beforeunload', {})).toBe(true);

    fire('submit', { target: new FakeForm(true) }); // 入力欄のあるフォームの送信 (保存)
    expect(fire('beforeunload', {})).toBe(false);
  });

  it('入力を変えたまま、別のフォーム (出荷日の「表示」などの GET) を送ると、警告が消えない', () => {
    const { fire, FakeForm, FakeElement } = loadApp();
    fire('input', { target: new FakeElement() });

    fire('submit', { target: new FakeForm(false) });

    expect(fire('beforeunload', {})).toBe(true);
  });
});
