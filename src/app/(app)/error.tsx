"use client";
import { Button, Notice } from "@/components/ui";

export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="space-y-4 pt-10">
      <Notice tone="error" title="This screen didn't load">Nothing was changed. Check your connection and try again.</Notice>
      <Button onClick={reset}>Try again</Button>
    </div>
  );
}
