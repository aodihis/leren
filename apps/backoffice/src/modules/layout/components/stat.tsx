interface StatProps {
  label: string;
  value: number;
}

/** One number with its label, inside a `<dl>`. */
export function Stat({ label, value }: StatProps) {
  return (
    <div>
      <dt className="text-body-sm text-ink-muted">{label}</dt>
      <dd className="text-title font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
