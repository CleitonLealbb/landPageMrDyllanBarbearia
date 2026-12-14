import { useEffect, useState } from "react";
import { customerRelationship } from "../relationship";
export function CustomerRelationship({
  createdAt,
  timezone,
  compact = false,
  now,
}: {
  createdAt: string;
  timezone: string;
  compact?: boolean;
  now?: number;
}) {
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setClock(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const relationship = customerRelationship(createdAt, timezone, now ?? clock);
  return (
    <div className="text-xs text-muted-foreground">
      <p>{relationship.since}</p>
      {!compact && <p className="mt-1">{relationship.elapsed}</p>}
    </div>
  );
}
