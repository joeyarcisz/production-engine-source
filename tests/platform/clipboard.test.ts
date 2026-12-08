/**
 * lib/clipboard.ts copyText: async API first, textarea + execCommand second,
 * and a boolean that is false only when both failed. The one-time API token
 * copy failed in the field on 2026-09-29 because the async API was rejected
 * and nothing tried the older route.
 */
import { strict as assert } from "node:assert";
import test, { afterEach, describe } from "node:test";
import { copyText, selectElementText } from "@/lib/clipboard";

type FakeTextarea = {
  value: string;
  style: Record<string, string>;
  attributes: Record<string, string>;
  setAttribute(name: string, value: string): void;
  focus(): void;
  select(): void;
  setSelectionRange(start: number, end: number): void;
};

const saved = {
  navigator: Object.getOwnPropertyDescriptor(globalThis, "navigator"),
  document: Object.getOwnPropertyDescriptor(globalThis, "document"),
  window: Object.getOwnPropertyDescriptor(globalThis, "window"),
};

function restore(name: keyof typeof saved) {
  const descriptor = saved[name];
  if (descriptor) Object.defineProperty(globalThis, name, descriptor);
  else delete (globalThis as Record<string, unknown>)[name];
}

afterEach(() => {
  restore("navigator");
  restore("document");
  restore("window");
});

function stubNavigator(writeText: ((value: string) => Promise<void>) | null) {
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: writeText ? { clipboard: { writeText } } : {},
  });
}

/** A document just big enough for the fallback, recording what it did. */
function stubDocument(execCommand: (command: string) => boolean) {
  const log = { appended: [] as FakeTextarea[], removed: 0, commands: [] as string[], copiedValue: "" };
  let current: FakeTextarea | null = null;
  const body = {
    appendChild(node: FakeTextarea) {
      log.appended.push(node);
      current = node;
    },
    removeChild() {
      log.removed++;
      current = null;
    },
  };
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      body,
      activeElement: null,
      createElement(): FakeTextarea {
        return {
          value: "",
          style: {},
          attributes: {},
          setAttribute(name, value) {
            this.attributes[name] = value;
          },
          focus() {},
          select() {},
          setSelectionRange() {},
        };
      },
      execCommand(command: string) {
        log.commands.push(command);
        log.copiedValue = current?.value ?? "";
        return execCommand(command);
      },
    },
  });
  return log;
}

describe("copyText", () => {
  test("uses the async clipboard API when it resolves", async () => {
    const written: string[] = [];
    stubNavigator(async (value) => {
      written.push(value);
    });
    const log = stubDocument(() => true);
    assert.equal(await copyText("pe_token_abc"), true);
    assert.deepEqual(written, ["pe_token_abc"]);
    assert.equal(log.commands.length, 0, "the fallback must not run when the async API worked");
  });

  test("falls back to execCommand when the async API rejects", async () => {
    stubNavigator(async () => {
      throw new DOMException("Not allowed", "NotAllowedError");
    });
    const log = stubDocument(() => true);
    assert.equal(await copyText("pe_token_abc"), true);
    assert.deepEqual(log.commands, ["copy"]);
    assert.equal(log.copiedValue, "pe_token_abc");
    assert.equal(log.appended[0].attributes.readonly, "");
    assert.equal(log.removed, 1, "the temporary textarea is removed");
  });

  test("falls back when the async API is missing entirely", async () => {
    stubNavigator(null);
    const log = stubDocument(() => true);
    assert.equal(await copyText("plain"), true);
    assert.deepEqual(log.commands, ["copy"]);
  });

  test("returns false, without throwing, when both routes fail", async () => {
    stubNavigator(async () => {
      throw new Error("denied");
    });
    const log = stubDocument(() => false);
    assert.equal(await copyText("pe_token_abc"), false);
    assert.equal(log.removed, 1);
  });

  test("returns false when execCommand itself throws", async () => {
    stubNavigator(null);
    const log = stubDocument(() => {
      throw new Error("SecurityError");
    });
    assert.equal(await copyText("x"), false);
    assert.equal(log.removed, 1, "the textarea is removed even after a throw");
  });

  test("returns false with no document at all (server render)", async () => {
    stubNavigator(null);
    delete (globalThis as Record<string, unknown>).document;
    assert.equal(await copyText("x"), false);
  });
});

describe("selectElementText", () => {
  test("selects the element's text and reports whether anything was selected", () => {
    let selected = "";
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        getSelection: () => ({
          removeAllRanges() {
            selected = "";
          },
          selectAllChildren(element: { textContent: string }) {
            selected = element.textContent;
          },
          toString: () => selected,
        }),
      },
    });
    assert.equal(selectElementText({ textContent: "pe_token_abc" } as unknown as Element), true);
    assert.equal(selected, "pe_token_abc");
    assert.equal(selectElementText({ textContent: "" } as unknown as Element), false);
    assert.equal(selectElementText(null), false);
  });
});
