import { StoreRoute, checkoutMetadata } from "@/server/page";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const generateMetadata = checkoutMetadata;
export default function StoreCheckoutPage(props) {
  return StoreRoute(props, "checkout");
}
