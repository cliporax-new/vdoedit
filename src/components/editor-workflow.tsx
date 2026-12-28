import { Check, Upload, ScanText, PencilLine, Save, Download } from "lucide-react";

const STEPS = [
  { title: "Upload", icon: Upload },
  { title: "Detect", icon: ScanText },
  { title: "Replace", icon: PencilLine },
  { title: "Save", icon: Save },
  { title: "Download", icon: Download },
];

export function EditorWorkflow({ step, hint }: { step: number; hint: string }) {
  return <div className="w-full space-y-3">
    <ol aria-label="Video editing progress" className="editor-steps grid grid-cols-5">
      {STEPS.map(({ title, icon: Icon }, index) => <li key={title} aria-current={index === step ? "step" : undefined} className={`editor-step ${index === step ? "editor-step-active" : index < step ? "editor-step-done" : ""}`}>
        {index < step ? <Check className="size-4 shrink-0 text-primary" /> : <Icon className="size-4 shrink-0" />}<span>{title}</span>
      </li>)}
    </ol>
    <p role="status" className="editor-hint text-left text-sm leading-6"><span className="font-semibold text-foreground">Step {step + 1}: </span>{hint}</p>
  </div>;
}