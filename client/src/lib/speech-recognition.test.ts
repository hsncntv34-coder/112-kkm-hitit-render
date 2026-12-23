import { describe, expect, it } from "vitest";
import { appendAnnouncementTranscript, collectSpeechResult, hasAgeAndSex, isAndroidChrome, type SpeechResultsEventLike } from "./speech-recognition";

function speechEvent(results: Array<{ phrase: string; final: boolean }>, resultIndex = 0): SpeechResultsEventLike {
  return {
    resultIndex,
    results: results.map(({ phrase, final }) => ({ isFinal: final, 0: { transcript: phrase } })),
  };
}

describe("collectSpeechResult", () => {
  it("appends final Turkish phrases and shows interim text without storing it as final", () => {
    const result = collectSpeechResult(
      speechEvent([
        { phrase: "58 yaş erkek", final: true },
        { phrase: "göğüs ağrısı", final: false },
      ]),
      "",
    );

    expect(result).toEqual({
      finalTranscript: "58 yaş erkek",
      displayText: "58 yaş erkek göğüs ağrısı",
    });
  });

  it("preserves earlier final text when later result events arrive", () => {
    const result = collectSpeechResult(
      speechEvent([{ phrase: "TA 90 bölü 60", final: true }]),
      "58 yaş erkek",
    );

    expect(result.finalTranscript).toBe("58 yaş erkek TA 90 bölü 60");
    expect(result.displayText).toBe(result.finalTranscript);
  });

  it("ignores empty alternatives and trims speech text", () => {
    const result = collectSpeechResult(
      speechEvent([
        { phrase: "  GKS 15  ", final: true },
        { phrase: "   ", final: false },
      ]),
      "",
    );

    expect(result).toEqual({ finalTranscript: "GKS 15", displayText: "GKS 15" });
  });
});

describe("isAndroidChrome", () => {
  it("detects Android Chrome but excludes Chromium-based browser forks", () => {
    expect(isAndroidChrome("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36")).toBe(true);
    expect(isAndroidChrome("Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0.0.0 EdgA/131.0.0.0 Mobile Safari/537.36")).toBe(false);
  });

  it("does not classify desktop Chrome as Android Chrome", () => {
    expect(isAndroidChrome("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36")).toBe(false);
  });
});

describe("announcement transcript analysis", () => {
  it("preserves previous case and announcement text when another manual item is added", () => {
    expect(appendAnnouncementTranscript("58 yaş erkek hasta", "TA 90/60 bildirildi"))
      .toBe("58 yaş erkek hasta • TA 90/60 bildirildi");
    expect(appendAnnouncementTranscript("  ", "GKS 15")).toBe("GKS 15");
  });

  it("recognizes Turkish age and sex terms in selected case descriptions", () => {
    expect(hasAgeAndSex("58 yaş erkek hasta, TA 90/60")).toBe(true);
    expect(hasAgeAndSex("72 yaş kadın hasta")).toBe(true);
    expect(hasAgeAndSex("34 yas erkek hasta")).toBe(true);
    expect(hasAgeAndSex("TA 90/60, erkek hasta")).toBe(false);
  });
});
