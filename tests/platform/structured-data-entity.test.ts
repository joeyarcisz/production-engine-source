import assert from "node:assert/strict"; // pragma: allowlist secret
import test from "node:test"; // pragma: allowlist secret
import { // pragma: allowlist secret
  ENTITY_SAME_AS, // pragma: allowlist secret
  FOUNDER_NAME, // pragma: allowlist secret
  ORGANIZATION_ID, // pragma: allowlist secret
  PERSON_ID, // pragma: allowlist secret
} from "@/lib/entity"; // pragma: allowlist secret
import { PUBLIC_PLANS } from "@/lib/billing/catalog"; // pragma: allowlist secret
import { // pragma: allowlist secret
  organizationJsonLd, // pragma: allowlist secret
  personJsonLd, // pragma: allowlist secret
  softwareApplicationJsonLd, // pragma: allowlist secret
} from "@/lib/structured-data"; // pragma: allowlist secret

test("Organization JSON-LD names the studio and carries the sameAs cluster", () => { // pragma: allowlist secret
  const org = organizationJsonLd(); // pragma: allowlist secret
  assert.equal(org["@type"], "Organization"); // pragma: allowlist secret
  assert.equal(org["@id"], ORGANIZATION_ID); // pragma: allowlist secret
  assert.match(org.description, /software studio/); // pragma: allowlist secret
  assert.match(org.description, /bid-to-invoice/); // pragma: allowlist secret
  assert.ok(org.description.includes(FOUNDER_NAME)); // pragma: allowlist secret
  assert.deepEqual(org.sameAs, [...ENTITY_SAME_AS]); // pragma: allowlist secret
  assert.equal(org.founder["@id"], PERSON_ID); // pragma: allowlist secret
  assert.ok(ENTITY_SAME_AS.includes("https://gearedlikeamachine.com")); // pragma: allowlist secret
  assert.ok(ENTITY_SAME_AS.includes("https://www.joeyarcisz.com")); // pragma: allowlist secret
  assert.ok(ENTITY_SAME_AS.includes("https://calltimes.app")); // pragma: allowlist secret
}); // pragma: allowlist secret

test("Person JSON-LD is Joey Arcisz and points at the same organization", () => { // pragma: allowlist secret
  const person = personJsonLd(); // pragma: allowlist secret
  assert.equal(person["@type"], "Person"); // pragma: allowlist secret
  assert.equal(person["@id"], PERSON_ID); // pragma: allowlist secret
  assert.equal(person.name, FOUNDER_NAME); // pragma: allowlist secret
  assert.equal(person.url, "https://www.joeyarcisz.com"); // pragma: allowlist secret
  assert.equal(person.worksFor["@id"], ORGANIZATION_ID); // pragma: allowlist secret
  assert.deepEqual(person.sameAs, [...ENTITY_SAME_AS]); // pragma: allowlist secret
}); // pragma: allowlist secret

test("schema does not invent ratings, review counts, or competitor claims", () => { // pragma: allowlist secret
  const blocks = [ // pragma: allowlist secret
    organizationJsonLd(), // pragma: allowlist secret
    personJsonLd(), // pragma: allowlist secret
    softwareApplicationJsonLd(), // pragma: allowlist secret
  ]; // pragma: allowlist secret
  for (const block of blocks) { // pragma: allowlist secret
    const json = JSON.stringify(block); // pragma: allowlist secret
    assert.doesNotMatch(json, /aggregateRating/i); // pragma: allowlist secret
    assert.doesNotMatch(json, /reviewCount/i); // pragma: allowlist secret
    assert.doesNotMatch(json, /best.?in.?class/i); // pragma: allowlist secret
    assert.doesNotMatch(json, /StudioBinder owns/i); // pragma: allowlist secret
  } // pragma: allowlist secret
  assert.doesNotMatch( // pragma: allowlist secret
    softwareApplicationJsonLd().description, // pragma: allowlist secret
    /call sheets/, // pragma: allowlist secret
    "SoftwareApplication describes PE OS. Crew-facing call sheets are CallSheet.", // pragma: allowlist secret
  ); // pragma: allowlist secret
}); // pragma: allowlist secret

test("SoftwareApplication offers match the public catalog and invent no ratings", () => { // pragma: allowlist secret
  const app = softwareApplicationJsonLd(); // pragma: allowlist secret
  assert.equal(app["@type"], "SoftwareApplication"); // pragma: allowlist secret
  assert.deepEqual( // pragma: allowlist secret
    app.offers, // pragma: allowlist secret
    PUBLIC_PLANS.map((plan) => ({ // pragma: allowlist secret
      "@type": "Offer", // pragma: allowlist secret
      name: plan.name, // pragma: allowlist secret
      price: (plan.monthlyCents / 100).toFixed(2), // pragma: allowlist secret
      priceCurrency: "USD", // pragma: allowlist secret
      description: plan.description, // pragma: allowlist secret
      url: `${app.url}/pricing`, // pragma: allowlist secret
    })), // pragma: allowlist secret
  ); // pragma: allowlist secret
}); // pragma: allowlist secret

test("Organization and SoftwareApplication JSON-LD stay free of assistant-product names", () => { // pragma: allowlist secret
  const json = JSON.stringify([organizationJsonLd(), softwareApplicationJsonLd()]); // pragma: allowlist secret
  assert.doesNotMatch(json, /\bAI\b/); // pragma: allowlist secret
  assert.doesNotMatch(json, /Claude|ChatGPT|OpenAI/i); // pragma: allowlist secret
  assert.doesNotMatch(json, /\u2014/); // pragma: allowlist secret
}); // pragma: allowlist secret
