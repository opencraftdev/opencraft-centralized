import { redirect } from "next/navigation";

// The page was renamed to SEO (docs/SEO.md); keep old links working.
export default function ContentRedirect() {
  redirect("/seo");
}
