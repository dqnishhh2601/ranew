import { EmptyState, LinkButton } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="pt-10">
      <EmptyState title="We couldn't find that" action={<LinkButton href="/">Back to Today</LinkButton>}>
        It may have been removed, or it belongs to a different neighbourhood.
      </EmptyState>
    </div>
  );
}
