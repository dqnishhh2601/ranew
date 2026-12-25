// The Fieldbook album is now Collection. Old links and bookmarks keep working.
import { redirect } from "next/navigation";

export default function FieldbookPage() {
  redirect("/collection");
}
