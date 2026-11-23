import { describe, expect, it } from "vitest";
import { THEME_SCRIPT, THEME_STORAGE_KEY } from "./theme";

describe("THEME_SCRIPT", () => {
  it("reads and watches the same storage key as the theme switch", () => {
    const key = JSON.stringify(THEME_STORAGE_KEY);
    expect(THEME_SCRIPT).toContain(`localStorage.getItem(${key})`);
    expect(THEME_SCRIPT).toContain(`e.key===${key}`);
  });
});
