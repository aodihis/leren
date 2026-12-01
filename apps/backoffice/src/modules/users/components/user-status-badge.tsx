import { Badge, cn } from "@leren/ui";

interface UserStatusBadgeProps {
  banned: boolean;
}

/**
 * Whether a user is banned. Following the frontend rules, the badge carries a dot so that the status
 * never depends on colour alone, and only a ban uses a status colour.
 */
export function UserStatusBadge({ banned }: UserStatusBadgeProps) {
  return (
    <Badge
      variant="secondary"
      className={cn(
        "h-5.5 gap-1.5 px-2",
        banned ? "bg-danger-soft text-danger" : "bg-subtle text-ink-muted",
      )}
    >
      <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
      {banned ? "Banned" : "Active"}
    </Badge>
  );
}
