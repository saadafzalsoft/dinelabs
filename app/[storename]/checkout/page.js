import { StoreRoute, storeMetadata } from "@/server/page";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const generateMetadata = storeMetadata;
export default function StoreCheckoutPage(props) {
  return StoreRoute(props, "checkout");
}
