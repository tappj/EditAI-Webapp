"use client";

import type { Ref } from "react";
import { EditAIMascot } from "./EditAIMascot";

/** Eva asks the same questions in the browser and native onboarding gate. */
export function OnboardingQuestion({
  title,
  instruction,
  headingRef,
  greeting = false,
}: {
  title: string;
  instruction?: string;
  headingRef?: Ref<HTMLHeadingElement>;
  greeting?: boolean;
}) {
  return (
    <div className="onboarding-question">
      <EditAIMascot
        className="onboarding-question-eva"
        size={116}
        greeting={greeting}
        interactive={false}
      />
      <div className="onboarding-question-bubble">
        <span className="onboarding-question-speaker">Eva</span>
        <h1 ref={headingRef} tabIndex={-1}>
          {title}
        </h1>
        {instruction && <p>{instruction}</p>}
      </div>
    </div>
  );
}
