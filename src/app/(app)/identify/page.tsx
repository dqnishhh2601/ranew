// Identify moved to Scan. Old links and bookmarks keep working.
import { redirect } from "next/navigation";

export default function IdentifyPage() {
  redirect("/scan");
}
