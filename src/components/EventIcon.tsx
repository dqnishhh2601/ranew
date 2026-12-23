import { Droplets, Eye, Scissors, Stethoscope, Utensils } from "lucide-react";
import type { EventType } from "@/lib/types";

export const EVENT_ICON: Record<EventType, typeof Eye> = { fed: Utensils, water: Droplets, groomed: Scissors, seen: Eye, vet: Stethoscope };

export function EventIcon({ type, className }: { type: EventType; className?: string }) {
  const Icon = EVENT_ICON[type];
  return <Icon className={className ?? "size-5"} aria-hidden="true" />;
}
