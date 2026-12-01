import { createClient } from "@/lib/supabase/server";
import { getContentData } from "@/features/content/queries";
import { ContentApp } from "@/features/content/components/ContentApp";

export const dynamic = "force-dynamic";

export default async function SeoPage() {
  const supabase = await createClient();
  const data = await getContentData(supabase);
  return <ContentApp data={data} />;
}
