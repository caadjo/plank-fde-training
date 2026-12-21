export function Progress({ value, label }: { value: number; label: string }) {
  return (
    <progress
      className="h-2 w-full accent-primary"
      aria-label={label}
      max={100}
      value={value}
    >
      {value}%
    </progress>
  );
}
