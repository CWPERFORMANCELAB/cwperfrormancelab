/**
 * Cached reads for the public site (Cache Components). Tagged "catalog"; admin edits call updateTag("catalog")
 * so changes appear immediately. Only non-personal data is ever cached here.
 */
import { cacheLife, cacheTag } from "next/cache";
import { seedServices, seedSettings } from "@config/seed-settings";
import type { Service } from "@/db/schema";
import { isBuildPhase } from "@/lib/env";
import { seedServiceSchema, settingsSchemas, type SettingKey, type Settings } from "@/lib/settings-schema";

export type PublicService = Pick<
  Service,
  "id" | "name" | "shortName" | "slug" | "category" | "pricePence" | "durationMin" | "featured" | "availableAtHome" | "requiredConsents" | "sortOrder"
>;

/**
 * `next build` never touches the database (it may be unreachable from the build machine, and parallel build workers
 * would race to bootstrap it). During the build the catalog comes from config/seed-settings.ts, and that build-time
 * entry is short-lived (refreshed from the database a minute after deploy); at runtime it's read from the database
 * and cached for hours, with updateTag("catalog") from the dashboard making edits appear immediately.
 */
export async function getCatalog() {
  "use cache";
  cacheTag("catalog");
  if (isBuildPhase()) {
    cacheLife({ stale: 300, revalidate: 60, expire: 3600 });
    return seedCatalog();
  }
  cacheLife("hours");
  const { getDb } = await import("@/db/client");
  const { listServices, loadSettings } = await import("@/lib/settings");
  const db = await getDb();
  const [services, settings] = await Promise.all([listServices(db), loadSettings(db)]);
  return toCatalog(services, settings);
}

/** The catalog as config/seed-settings.ts defines it (what a fresh database is seeded with). */
export function seedCatalog() {
  const settings = Object.fromEntries(seedSettings.map((s) => [s.key, settingsSchemas[s.key as SettingKey].parse(s.value)])) as unknown as Settings;
  const services = seedServices
    .map((s) => seedServiceSchema.parse(s))
    .filter((s) => s.active)
    .sort((a, b) => a.sortOrder - b.sortOrder);
  return toCatalog(services, settings);
}

type CatalogService = Pick<Service, PublicServiceKeys>;
type PublicServiceKeys = keyof PublicService;

export function toCatalog(services: CatalogService[], settings: Settings) {
  return {
    services: services.map(
      (s): PublicService => ({
        id: s.id,
        name: s.name,
        shortName: s.shortName,
        slug: s.slug,
        category: s.category,
        pricePence: s.pricePence,
        durationMin: s.durationMin,
        featured: s.featured,
        availableAtHome: s.availableAtHome,
        requiredConsents: s.requiredConsents,
        sortOrder: s.sortOrder,
      }),
    ),
    policy: settings.cancellationPolicy,
    vouchers: settings.vouchers,
    features: settings.features,
    bookingRules: { minNoticeHours: settings.bookingRules.minNoticeHours, holdMinutes: settings.bookingRules.holdMinutes },
    paymentModel: settings.paymentDefaults.model,
    retentionYears: settings.compliance.dataRetentionYears,
  };
}

export type Catalog = Awaited<ReturnType<typeof getCatalog>>;

export async function getServiceBySlug(slug: string) {
  const c = await getCatalog();
  return c.services.find((s) => s.slug === slug) ?? null;
}

export function fromPrice(services: PublicService[]) {
  return Math.min(...services.map((s) => s.pricePence));
}
