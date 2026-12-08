/**
 * JSON-LD builders for the public marketing surface.
 *
 * Every builder returns a plain object; callers serialize with
 * lib/json-ld.ts and inject via a <script type="application/ld+json">.
 *
 * Scope note: schema is a description of what the page already says, not an
 * extra channel for claims. Nothing here should assert a capability, price,
 * or rating that is not visible on the rendered page: mismatches are a
 * structured-data violation and the pages carry the real content anyway.
 */
import { PUBLIC_PLANS } from "@/lib/billing/catalog";
import {
  ENTITY_DESCRIPTION,
  ENTITY_SAME_AS,
  FOUNDER_NAME,
  FOUNDER_URL,
  ORGANIZATION_ID,
  PERSON_ID,
  STUDIO_PARENT_NAME,
  WEBSITE_ID,
} from "@/lib/entity";
import { featurePages, featurePath } from "@/lib/feature-content";
import { SITE_NAME, SITE_URL } from "@/lib/seo";

export function organizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    name: SITE_NAME,
    url: SITE_URL,
    logo: {
      "@type": "ImageObject",
      url: `${SITE_URL}/icon.svg`,
    },
    description: ENTITY_DESCRIPTION,
    founder: { "@id": PERSON_ID },
    sameAs: [...ENTITY_SAME_AS],
  };
}

export function personJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Person",
    "@id": PERSON_ID,
    name: FOUNDER_NAME,
    url: FOUNDER_URL,
    jobTitle: "Founder",
    worksFor: { "@id": ORGANIZATION_ID },
    affiliation: {
      "@type": "Organization",
      name: STUDIO_PARENT_NAME,
    },
    sameAs: [...ENTITY_SAME_AS],
  };
}

export function webSiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": WEBSITE_ID,
    name: SITE_NAME,
    url: SITE_URL,
    publisher: { "@id": ORGANIZATION_ID },
  };
}

export function softwareApplicationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: SITE_NAME,
    url: SITE_URL,
    applicationCategory: "BusinessApplication",
    applicationSubCategory: "Production Management Software",
    operatingSystem: "Web",
    publisher: { "@id": ORGANIZATION_ID },
    description:
      "Bid-to-invoice operating system for commercial film, photo, and branded-content companies: estimating, scheduling, shot lists, budgets, hot costs, payroll, wrap actualization, collections, and a client portal.",
    // Mirrors the capability pages under /features. Kept derived from the
    // same source so a removed feature page cannot leave a stale claim here.
    featureList: featurePages.map((page) => page.intent),
    offers: PUBLIC_PLANS.map((plan) => ({
      "@type": "Offer",
      name: plan.name,
      price: (plan.monthlyCents / 100).toFixed(2),
      priceCurrency: "USD",
      description: plan.description,
      url: `${SITE_URL}/pricing`,
    })),
  };
}

export function faqJsonLd(items: { q: string; a: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };
}

/**
 * Breadcrumb trail. `path` is site-relative; the builder makes it absolute
 * so callers cannot accidentally emit a relative @id.
 */
export function breadcrumbJsonLd(trail: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((crumb, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: crumb.name,
      item: `${SITE_URL}${crumb.path}`,
    })),
  };
}

/** The /features hub as an ItemList of the capability pages. */
export function featureListJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Production Engine capabilities",
    itemListElement: featurePages.map((page, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: page.title,
      url: `${SITE_URL}${featurePath(page.slug)}`,
    })),
  };
}
