export interface SpeechResultItemLike {
  isFinal: boolean;
  0?: { transcript?: string };
}

export interface SpeechResultsEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechResultItemLike>;
}

export interface CollectedSpeechResult {
  finalTranscript: string;
  displayText: string;
}

export function isAndroidChrome(userAgent: string): boolean {
  return /Android/i.test(userAgent) && /Chrome\/\d+/i.test(userAgent) && !/(EdgA|OPR|SamsungBrowser)\//i.test(userAgent);
}

export function collectSpeechResult(
  event: SpeechResultsEventLike,
  previousFinal: string,
): CollectedSpeechResult {
  let finalTranscript = previousFinal;
  let interim = "";

  for (let index = event.resultIndex; index < event.results.length; index++) {
    const result = event.results[index];
    const phrase = String(result?.[0]?.transcript || "").trim();
    if (!phrase) continue;

    if (result.isFinal) {
      finalTranscript = [finalTranscript, phrase].filter(Boolean).join(" ");
    } else {
      interim = [interim, phrase].filter(Boolean).join(" ");
    }
  }

  return {
    finalTranscript,
    displayText: [finalTranscript, interim].filter(Boolean).join(" "),
  };
}
