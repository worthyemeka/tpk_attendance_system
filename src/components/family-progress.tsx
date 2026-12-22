export function FamilyProgress({ labels, step, title }: { labels: string[]; step: number; title: string }) {
  return (
    <div className="family-progress" role="group" aria-label={title}>
      <div aria-live="polite">
        <strong>{labels[step]}</strong>
        <span>Step {step + 1} of {labels.length}</span>
      </div>
      <ol aria-label="Steps">
        {labels.map((label, index) => (
          <li key={label} aria-label={label} aria-current={index === step ? "step" : undefined}
            className={index <= step ? "reached" : undefined} />
        ))}
      </ol>
    </div>
  );
}
