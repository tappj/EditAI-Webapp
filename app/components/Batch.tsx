"use client";
import { t as uiText } from "@/lib/editor/i18n";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Plus } from "lucide-react";
import { Button } from "./ui";
function BatchPreview({ file, primary }: { file: File; primary: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const url = URL.createObjectURL(file),
      node = video.current;
    if (node) node.src = url;
    return () => {
      if (node) {
        node.removeAttribute("src");
        node.load();
      }
      URL.revokeObjectURL(url);
    };
  }, [file]);
  return (
    <video
      ref={video}
      className="batch-thumbnail"
      aria-label={primary ? uiText("{0} preview", { 0: file.name }) : undefined}
      aria-hidden={!primary}
      muted
      playsInline
      preload="metadata"
      onLoadedMetadata={(e) => {
        e.currentTarget.currentTime = Math.min(
          0.1,
          e.currentTarget.duration / 2,
        );
      }}
    />
  );
}
export function Batch({
  canUseAI,
  onDone,
}: {
  canUseAI: boolean;
  onDone: (
    groups: File[][],
    options: { autoCut: boolean; addCaptions: boolean },
  ) => void;
}) {
  const [autoCut, setAutoCut] = useState(true);
  const [addCaptions, setAddCaptions] = useState(false);
  const [groups, setGroups] = useState<File[][]>(
    Array.from({ length: 7 }, () => []),
  );
  const selectedGroups = groups.filter((group) => group.length);
  return (
    <main className="dashboard">
      <div className="page-heading">
        <div>
          <h1>{uiText("Batch")}</h1>
          <p>
            {uiText(
              "Each box becomes its own editable project. Select clips for at least two.",
            )}
          </p>
        </div>
      </div>
      <div className="batch-grid">
        {groups.map((g, i) => (
          <label className="batch-box" key={i}>
            <span>
              {uiText("VIDEO ")}
              {String(i + 1).padStart(2, "0")}
            </span>
            {g.length ? (
              <div className="batch-preview" data-multiple={g.length > 1}>
                {g.slice(0, 5).map((file, index) => (
                  <BatchPreview key={index} file={file} primary={index === 0} />
                ))}
              </div>
            ) : (
              <Plus size={25} />
            )}
            <strong>
              {g.length
                ? g.map((f) => f.name).join(", ")
                : uiText("Choose clips")}
            </strong>
            <input
              type="file"
              accept="video/*"
              multiple
              hidden
              onChange={(e) =>
                setGroups((gs) =>
                  gs.map((x, j) =>
                    j === i ? Array.from(e.target.files || []) : x,
                  ),
                )
              }
            />
          </label>
        ))}
        {groups.length < 10 && (
          <button
            className="batch-box"
            onClick={() => setGroups((g) => [...g, []])}
          >
            <Plus />
            {uiText("Add another video")}
          </button>
        )}
      </div>
      <div
        className="batch-options"
        role="group"
        aria-label={uiText("Automatic editing options")}
      >
        <label className="checkbox">
          <input
            type="checkbox"
            checked={canUseAI && autoCut}
            disabled={!canUseAI}
            onChange={(e) => setAutoCut(e.target.checked)}
          />
          {uiText("Auto Cut")}
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={canUseAI && addCaptions}
            disabled={!canUseAI}
            onChange={(e) => setAddCaptions(e.target.checked)}
          />
          {uiText("Auto captions")}
        </label>
      </div>
      <Button
        disabled={selectedGroups.length < 2}
        onClick={() =>
          onDone(selectedGroups, {
            autoCut: canUseAI && autoCut,
            addCaptions: canUseAI && addCaptions,
          })
        }
      >
        {uiText("Create ")}
        {selectedGroups.length} {uiText(" projects")}{" "}
        <ArrowRight size={17} />
      </Button>
    </main>
  );
}
