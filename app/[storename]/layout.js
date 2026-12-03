import { getTenantBySlug } from '@/lib/tenant';

export async function generateMetadata({ params }) {
  const { storename } = await params;
  const tenant = await getTenantBySlug(storename);
  if (!tenant) {
    return {
      title: 'Store Not Found - DineLabs',
    };
  }

  const metadata = {
    title: `${tenant.name} - Dynamic Digital Menu | DineLabs`,
    description: `Browse the digital menu for ${tenant.name}. Frictionless ordering and fresh ingredients.`,
  };

  if (tenant.logoUrl) {
    metadata.icons = {
      icon: tenant.logoUrl,
      shortcut: tenant.logoUrl,
      apple: tenant.logoUrl,
    };
  }

  return metadata;
}

export default function StorefrontLayout({ children }) {
  return children;
}
