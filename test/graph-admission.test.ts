import { test } from "node:test";
import assert from "node:assert/strict";
import { decideAdmission, INVALID_ADMISSION_POLICY, validateAdmissionPolicy } from "../src/graph/admission.js";

test("admission denies secret and generated candidates while retaining ordinary TypeScript", () => {
  assert.deepEqual(decideAdmission("src/app.ts"), { admitted: true, reason: "admitted" });
  assert.deepEqual(decideAdmission("config/.env.production"), { admitted: false, reason: "hard_secret" });
  assert.deepEqual(decideAdmission("keys/id_ed25519.pub"), { admitted: false, reason: "hard_secret" });
  assert.deepEqual(decideAdmission("src/widget.generated.ts"), { admitted: false, reason: "default_generated" });
  assert.deepEqual(decideAdmission("app/secrets/loader.ts"), { admitted: true, reason: "admitted" });
  assert.deepEqual(decideAdmission("config/secrets.ts"), { admitted: false, reason: "hard_secret" });
});

test("admission rejects unsafe paths and cannot allow a hard secret", () => {
  assert.deepEqual(decideAdmission("../src/app.ts"), { admitted: false, reason: "invalid_path" });
  assert.deepEqual(decideAdmission("C:/src/app.ts"), { admitted: false, reason: "invalid_path" });
  assert.deepEqual(decideAdmission("//server/share/app.ts"), { admitted: false, reason: "invalid_path" });
  assert.deepEqual(
    decideAdmission(".env", { allowPaths: [".env"] }),
    { admitted: false, reason: "hard_secret" },
  );
});

test("admission allows only an exact generated path and applies exact denies", () => {
  assert.deepEqual(
    decideAdmission("src/widget.generated.ts", { allowPaths: ["src/widget.generated.ts"] }),
    { admitted: true, reason: "admitted" },
  );
  assert.deepEqual(
    decideAdmission("src/ordinary.ts", { denyPaths: ["src/ordinary.ts"] }),
    { admitted: false, reason: "config_denied" },
  );
  assert.deepEqual(
    decideAdmission("src/ordinary.ts", { denyExtensions: [".ts"] }),
    { admitted: false, reason: "config_denied" },
  );
});

test("admission policy rejects inherited, foreign, and unsafe configuration", () => {
  assert.equal(validateAdmissionPolicy({ allowPaths: [], extra: [] }), INVALID_ADMISSION_POLICY);
  assert.equal(validateAdmissionPolicy(Object.create({ allowPaths: [] })), INVALID_ADMISSION_POLICY);
  assert.equal(validateAdmissionPolicy(null), INVALID_ADMISSION_POLICY);
  assert.equal(validateAdmissionPolicy({ denyPaths: ["src/\u0000hidden.ts"] }), INVALID_ADMISSION_POLICY);
  assert.deepEqual(decideAdmission("src/\u0000hidden.ts"), { admitted: false, reason: "invalid_path" });
});
