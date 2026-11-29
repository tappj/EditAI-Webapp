// Offline evaluation only. This module reports retained source points; it never
// proposes cut intervals or changes a document, prompt, model, or threshold.
export function scoreEventProbes(document, labels) {
  if (!Array.isArray(document?.sources) || !Array.isArray(document?.segments))
    throw Error("Invalid source timeline.");
  if (
    labels?.version !== 1 ||
    labels.annotationKind !== "point-probes" ||
    !Array.isArray(labels.sources) ||
    !Array.isArray(labels.events)
  )
    throw Error("Expected version 1 source-anchored evaluation point probes.");
  for (const source of labels.sources) {
    if (
      !Number.isInteger(source.clip) ||
      typeof source.sourceId !== "string" ||
      document.sources[source.clip]?.id !== source.sourceId
    )
      throw Error("Evaluation labels belong to a different source recording.");
  }
  const ids = new Set();
  const events = labels.events.map((event) => {
    const length = document.sources[event.clip]?.duration;
    if (
      typeof event.id !== "string" ||
      !event.id ||
      ids.has(event.id) ||
      !Number.isInteger(event.clip) ||
      !labels.sources.some((source) => source.clip === event.clip) ||
      !Number.isFinite(event.sourceTimeSeconds) ||
      !Number.isFinite(length) ||
      event.sourceTimeSeconds < 0 ||
      event.sourceTimeSeconds >= length ||
      event.expected !== "remove" ||
      !Array.isArray(event.categories) ||
      !event.categories.length ||
      event.categories.some((category) => typeof category !== "string")
    )
      throw Error("Invalid evaluation point probe.");
    ids.add(event.id);
    let cursor = 0;
    const outputTimes = [];
    for (const segment of document.segments) {
      if (
        ![segment.start, segment.end, segment.speed].every(Number.isFinite) ||
        segment.end <= segment.start ||
        segment.speed <= 0
      )
        throw Error("Invalid source timeline.");
      if (
        segment.sourceIndex === event.clip &&
        segment.start <= event.sourceTimeSeconds &&
        event.sourceTimeSeconds < segment.end
      )
        outputTimes.push(
          cursor + (event.sourceTimeSeconds - segment.start) / segment.speed,
        );
      cursor += (segment.end - segment.start) / segment.speed;
    }
    return {
      id: event.id,
      clip: event.clip,
      categories: [...event.categories],
      sourceTimeSeconds: event.sourceTimeSeconds,
      retained: outputTimes.length > 0,
      outputTimes,
    };
  });
  return {
    notice:
      "Point probes test known residual sounds. Passing does not establish complete event removal or speech safety. Labels never authorize automatic cuts.",
    labelledProbePoints: events.length,
    remainingProbePoints: events.filter((event) => event.retained).length,
    events,
  };
}
