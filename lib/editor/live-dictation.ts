type LocalRecognition = {
  processLocally: boolean;
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: {
    results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
  }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: (track: MediaStreamTrack) => void;
  stop: () => void;
  abort: () => void;
};

type LocalSpeech = {
  new (): LocalRecognition;
  available?: (options: { langs: string[]; processLocally: true }) => Promise<string>;
  install?: (options: { langs: string[]; processLocally: true }) => Promise<boolean>;
};

export async function prepareLiveDictation(language: string) {
  const browser = window as Window & {
    SpeechRecognition?: LocalSpeech;
    webkitSpeechRecognition?: LocalSpeech;
  };
  const supported = [browser.SpeechRecognition, browser.webkitSpeechRecognition]
    .find((recognition) => recognition?.available);
  if (!supported?.available) return;
  try {
    const locale = new Intl.Locale(language === "auto" ? navigator.language : language);
    const region = locale.region ?? locale.maximize().region;
    const lang = locale.region ? locale.baseName : `${locale.language}-${region}`;
    const options = { langs: [lang], processLocally: true as const };
    const status = await supported.available(options);
    if (status === "downloadable") void supported.install?.(options).catch(() => {});
    if (status !== "available") return;
    const recognition = new supported();
    if (!("processLocally" in recognition)) return;
    recognition.processLocally = true;
    recognition.lang = lang;
    recognition.continuous = true;
    recognition.interimResults = true;
    return recognition;
  } catch {
    // The recorded take still works if the browser cannot start on-device speech.
  }
}

export function startLiveDictation(
  recognition: LocalRecognition,
  track: MediaStreamTrack,
  onPreview: (text: string) => void,
  signal: AbortSignal,
) {
  let preview = "";
  let final = "";
  let failed = false;
  let stopping = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let resolveEnd: (text: string) => void;
  const ended = new Promise<string>((resolve) => { resolveEnd = resolve; });

  function cleanup() {
    clearTimeout(timer);
    recognition.onresult = recognition.onerror = recognition.onend = null;
    signal.removeEventListener("abort", cancel);
  }
  function cancel() {
    cleanup();
    recognition.abort();
    resolveEnd("");
  }
  recognition.onresult = ({ results }) => {
    const parts = Array.from(results);
    const text = (entries: typeof parts) =>
      entries.map((entry) => entry[0].transcript.trim()).filter(Boolean).join(" ");
    preview = text(parts);
    final = text(parts.filter((entry) => entry.isFinal));
    onPreview(preview);
  };
  recognition.onerror = () => { failed = true; };
  recognition.onend = () => {
    cleanup();
    resolveEnd(stopping && !failed ? final : "");
  };
  try {
    recognition.start(track);
  } catch {
    cleanup();
    return;
  }
  signal.addEventListener("abort", cancel, { once: true });
  return {
    preview: () => preview,
    finish() {
      if (recognition.onend) {
        stopping = true;
        timer = setTimeout(cancel, 750);
        try {
          recognition.stop();
        } catch {
          cancel();
        }
      }
      return ended;
    },
  };
}
