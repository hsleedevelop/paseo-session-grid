import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

// The Paseo app runs React Native 0.86, whose StyleSheet has only these. React Native Web and the older
// types here still have absoluteFillObject, so a use passes on desktop and is undefined on a phone.
const STYLE_SHEET = new Set(["absoluteFill", "compose", "create", "flatten", "hairlineWidth"]);

test("client code uses only StyleSheet members that exist on phones", () => {
  const dir = new URL("../client/", import.meta.url);
  const missing = readdirSync(dir).flatMap((file) =>
    [...readFileSync(new URL(file, dir), "utf8").matchAll(/\bStyleSheet\.(\w+)/g)]
      .filter(([, member]) => !STYLE_SHEET.has(member!))
      .map(([use]) => `${file}: ${use}`),
  );
  assert.deepEqual(missing, []);
});
