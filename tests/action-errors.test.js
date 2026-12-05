import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  inputs: {},
  result: {},
  getInput: vi.fn(),
  setOutput: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
}));

vi.mock("@actions/core", () => ({
  getInput: mocks.getInput,
  setOutput: mocks.setOutput,
  warning: mocks.warning,
  info: mocks.info,
}));

vi.mock("@stats-organization/github-readme-stats-core", () => ({
  api: vi.fn(async () => mocks.result),
  topLangs: vi.fn(async () => mocks.result),
  pin: vi.fn(async () => mocks.result),
  wakatime: vi.fn(async () => mocks.result),
  gist: vi.fn(async () => mocks.result),
}));

import { run } from "../action.js";

let outputDir;

beforeEach(async () => {
  mocks.inputs = {
    card: "stats",
    options: "username=test-user",
    path: "",
    core_version: "",
    fail_on_error: "",
  };
  mocks.result = { content: "<svg>ok</svg>" };
  mocks.getInput.mockImplementation((name) => mocks.inputs[name] ?? "");
  mocks.setOutput.mockClear();
  mocks.warning.mockClear();
  mocks.info.mockClear();
  outputDir = await mkdtemp(path.join(os.tmpdir(), "grs-action-errors-"));
});

afterEach(async () => {
  await rm(outputDir, { recursive: true, force: true });
});

describe("action error handling and outputs", () => {
  test(
    "propagates all error fields and writes the error card by default",
    async () => {
      mocks.result = {
        status: "error - permanent",
        content: "<svg>error</svg>",
        error: {
          type: "MAX_RETRY",
          message: "Primary error",
          secondaryMessage: "Additional context",
        },
      };
      mocks.inputs.path = path.join(outputDir, "error.svg");

      await run();

      expect(mocks.setOutput).toHaveBeenCalledWith("error_type", "MAX_RETRY");
      expect(mocks.setOutput).toHaveBeenCalledWith(
        "error_message",
        "Primary error",
      );
      expect(mocks.setOutput).toHaveBeenCalledWith(
        "error_secondary_message",
        "Additional context",
      );
      expect(mocks.warning).toHaveBeenCalledWith(
        expect.stringContaining("Primary error"),
      );
      await expect(readFile(mocks.inputs.path, "utf8")).resolves.toBe(
        "<svg>error</svg>",
      );
    },
  );

  test(
    "uses empty output values when error details are missing",
    async () => {
      mocks.result = {
        status: "error - temporary",
        content: "<svg>error</svg>",
      };
      mocks.inputs.path = path.join(outputDir, "missing-details.svg");

      await run();

      expect(mocks.setOutput).toHaveBeenCalledWith("error_type", "");
      expect(mocks.setOutput).toHaveBeenCalledWith("error_message", "");
      expect(mocks.setOutput).toHaveBeenCalledWith(
        "error_secondary_message",
        "",
      );
      await expect(readFile(mocks.inputs.path, "utf8")).resolves.toBe(
        "<svg>error</svg>",
      );
    },
  );

  test(
    "preserves compatibility with core responses that omit status",
    async () => {
      mocks.result = { content: "<svg>legacy</svg>" };
      mocks.inputs.path = path.join(outputDir, "legacy.svg");

      await run();

      expect(mocks.setOutput).not.toHaveBeenCalledWith(
        "error_type",
        expect.anything(),
      );
      expect(mocks.warning).not.toHaveBeenCalled();
      await expect(readFile(mocks.inputs.path, "utf8")).resolves.toBe(
        "<svg>legacy</svg>",
      );
    },
  );

  test(
    "throws and does not write the card when fail_on_error is enabled",
    async () => {
      mocks.result = {
        status: "error - permanent",
        content: "<svg>error</svg>",
        error: { type: "MAX_RETRY", message: "Request failed" },
      };
      mocks.inputs.fail_on_error = "true";
      mocks.inputs.path = path.join(outputDir, "must-not-exist.svg");

      await expect(run()).rejects.toThrow(
        "Card generation failed: Request failed [MAX_RETRY]",
      );
      await expect(readFile(mocks.inputs.path, "utf8")).rejects.toThrow();
    },
  );
});
