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
    <ol aria-label="Video editing progress" className="grid grid-cols-5 border-b border-border">
      {STEPS.map(({ title, icon: Icon }, index) => <li key={title} aria-current={index === step ? "step" : undefined} className={`flex min-w-0 flex-col items-center gap-2 border-b-2 px-1 py-3 text-xs sm:flex-row sm:justify-center sm:text-sm ${index === step ? "border-primary bg-secondary/60 font-bold text-secondary-foreground" : "border-transparent font-medium text-muted-foreground"}`}>
        {index < step ? <Check className="size-4 shrink-0 text-primary" /> : <Icon className="size-4 shrink-0" />}<span>{title}</span>
      </li>)}
    </ol>
    <p role="status" className="text-left text-sm leading-6 text-muted-foreground"><span className="font-semibold text-foreground">Step {step + 1}: </span>{hint}</p>
  </div>;
}