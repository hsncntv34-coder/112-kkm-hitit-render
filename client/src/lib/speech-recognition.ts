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

export function appendAnnouncementTranscript(previous: string, incoming: string): string {
  return [previous.trim(), incoming.trim()].filter(Boolean).join(" • ");
}

export function hasAgeAndSex(transcript: string): boolean {
  const hasAge = /(?:^|[^\p{L}\p{N}])\d{1,3}\s*(?:yaş|yas)(?=$|[^\p{L}\p{N}])/iu.test(transcript);
  const hasSex = /(?:^|[^\p{L}])(?:erkek|kadın|kadin)(?=$|[^\p{L}])/iu.test(transcript);
  return hasAge && hasSex;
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
