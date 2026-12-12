import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function LegacyOrderConfirmationRedirect({ params }) {
  const { storename, id } = await params;
  redirect(`/${encodeURIComponent(storename)}/order/${encodeURIComponent(id)}`);
}
